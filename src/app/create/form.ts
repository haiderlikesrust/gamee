import { drop, finalEconomy, fromOldDraft, isBlank, knownDials, load, reviveEvents, reviveSettings, save } from '@/components/rules/draft'
import type { PlannedCup } from '@/components/rules/lengths'
import { revivePlugins, usablePlugins } from '@/components/rules/plugins'
import { problemsOf, type Problems } from '@/components/rules/problems'
import type { Suggested } from '@/components/rules/suggest'
import { cannotPlay } from '@/components/together/words'
import { parseUnits } from '@/lib/client'
import type { ManifestRoom } from '@/lib/rooms'
import { blankEconomy } from '@/lib/rules'
import { COIN_SUPPLY, QUOTE_DECIMALS, TEMPLATE_IDS, draftSchema, settingsSchema, type DialView, type Draft, type PublicConfig, type TemplateId } from '@/lib/types'

/** The page has three steps. The address bar says which one is open, so back, forward and reload all work. */
export const STEPS = ['coin', 'game', 'rules'] as const
export type Step = (typeof STEPS)[number]

export interface Form extends Draft {
  /** SOL as typed. Empty means no dev buy. */
  firstBuy: string
  /** What stood in the description until an idea from the home page took its place. */
  before?: string
  events: PlannedCup[]
}

export interface Saved {
  form: Form
  /** What came from our suggestions, so that it can be taken out again in one press. */
  suggested: Suggested
  /** The creator decided about card packs. Until then the prompt decides. */
  packsSet: boolean
}

const KEY = 'ploot:draft'
export const MIN_PROMPT = 8
/** The server takes that much of a description. */
export const MAX_PROMPT = 2000
/** What counts of a description, up to its last whole word, and what is too much. */
export function promptParts(text: string): { used: string; rest: string } {
  const all = text.trim()
  if (all.length <= MAX_PROMPT) return { used: all, rest: '' }
  const cut = all.slice(0, MAX_PROMPT + 1), word = cut.slice(0, cut.search(/\s\S*$/))
  const used = (word.length > MAX_PROMPT * 0.9 ? word : cut.slice(0, MAX_PROMPT)).trim()
  return { used, rest: all.slice(used.length).trim() }
}

/** Nothing is decided for anybody: no shop, no tiers, no rules, and the treasury saves what comes in. */
export function blankForm(name = '', symbol = '', start?: TemplateId): Form {
  return { name, symbol, start, logo: '', description: '', links: {}, firstBuy: '', prompt: '', builder: 'claude', higgsfield: false, plugins: {}, economy: blankEconomy(), settings: settingsSchema.parse({}), events: [] }
}

/** A sentence from the home page becomes the description. What was there is kept, and of several the longest, because it was the most work. */
export function withIdea(form: Form, idea: string): Form {
  const had = form.prompt.trim()
  if (had === idea) return form
  return { ...form, prompt: idea, before: [had, form.before ?? ''].sort((a, b) => b.length - a.length)[0] || undefined }
}

/** Reads what this browser remembers, also from before there was a rulebook. */
export function readSaved(raw: unknown): Saved | null {
  const s = raw as { form?: Partial<Form>; touched?: Partial<Record<string, unknown>>; suggested?: Suggested; packsSet?: boolean } | null
  if (!s?.form || typeof s.form !== 'object') return null
  const f = s.form
  const blank = blankForm()
  const text = (k: 'name' | 'symbol' | 'logo' | 'description' | 'prompt' | 'firstBuy') => (typeof f[k] === 'string' ? f[k] : '')
  const old = !!s.touched
  const plugins = revivePlugins(f.plugins)
  return {
    form: {
      ...blank, name: text('name'), symbol: text('symbol'), logo: text('logo'), description: text('description'), prompt: text('prompt'), firstBuy: text('firstBuy'),
      links: f.links && typeof f.links === 'object' ? f.links : {}, builder: f.builder === 'chatgpt' ? 'chatgpt' : 'claude', higgsfield: f.higgsfield === true,
      start: TEMPLATE_IDS.find((t) => t === f.start), before: typeof f.before === 'string' ? f.before : undefined,
      economy: fromOldDraft(f.economy, s.touched ?? {}), settings: reviveSettings(f.settings), plugins, events: reviveEvents(f.events),
    },
    suggested: s.suggested ?? {},
    packsSet: old ? !!plugins['collector-crypt'] : s.packsSet === true,
  }
}
export const loadSaved = () => readSaved(load(KEY))
export const saveDraft = (s: Saved) => save(KEY, s)
export const clearSaved = () => drop(KEY)

export const hasRules = (f: Form) => !isBlank(f) || f.events.length > 0

// ---- The dev buy ----------------------------------------------------------

interface BuyEstimate { usd: number; coins: number; /** 0 to 1 of the supply. */ share: number; /** The most SOL the curve can take. */ maxSol: number }

/**
 * What a buy gets in the launch transaction, where nobody has traded yet. Same curve as the launch:
 * one constant liquidity range from the start cap to the bonding cap, with the whole supply split
 * between the curve and the pool it becomes. Prices are in units of the start price.
 */
export function estimateBuy(lamports: bigint, c: PublicConfig): BuyEstimate {
  const end = Math.sqrt(c.bondCapUsd / c.startCapUsd)
  const liquidity = COIN_SUPPLY / (1 - 1 / end + (end - 1) / (end * end))
  const kept = 1 - c.fees.totalBps / 10_000
  const startPrice = c.startCapUsd / COIN_SUPPLY
  const usd = (Number(lamports) / 10 ** QUOTE_DECIMALS) * c.solUsd
  const at = Math.min(1 + (usd * kept) / startPrice / liquidity, end)
  const got = liquidity * (1 - 1 / at)
  return { usd, coins: got, share: got / COIN_SUPPLY, maxSol: (liquidity * (end - 1) * startPrice) / c.solUsd / kept }
}

// ---- Checks ---------------------------------------------------------------

const asUrl = (text: string) => URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)

/** A handle or a link to one of the given sites, as the server accepts them. */
function isProfile(text: string, hosts: string[]) {
  if (/^@?[A-Za-z0-9_]{1,32}$/.test(text)) return true
  const url = asUrl(text)
  return !!url && hosts.includes(url.hostname.replace(/^www\./, '')) && url.pathname.length > 1
}
function isWebsite(text: string) {
  const url = asUrl(text)
  return !!url && (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.') && !url.username
}

/** Every problem of step 1 at once, keyed by field, in the order they appear on the page. */
export function checkCoin(form: Form, config: PublicConfig | undefined): Problems {
  const p: Problems = {}
  const name = form.name.trim()
  if (name.length < 2) p.name = 'Give it a name of 2 to 32 characters.'
  // Solana counts bytes, and accents or emoji take several.
  else if (new TextEncoder().encode(name).length > 32) p.name = 'Too long for Solana. Shorten it, or use fewer accents and emoji.'
  if (!/^[A-Z0-9]{2,10}$/.test(form.symbol)) p.symbol = 'Use 2 to 10 letters or numbers.'
  if (!form.logo) p.logo = 'Add a logo. It is the picture of your coin in wallets.'
  if (form.description.trim().length > 500) p.description = 'Keep it under 500 characters.'

  const { x, telegram, website } = form.links
  if (x?.trim() && !isProfile(x.trim(), ['x.com', 'twitter.com'])) p.x = 'Use a link like x.com/yourname.'
  if (telegram?.trim() && !isProfile(telegram.trim(), ['t.me', 'telegram.me'])) p.telegram = 'Use a link like t.me/yourgroup.'
  if (website?.trim() && !isWebsite(website.trim())) p.website = 'Use a link like yourgame.com.'

  if (form.firstBuy.trim()) {
    const buy = parseUnits(form.firstBuy, QUOTE_DECIMALS)
    const max = buy && config ? estimateBuy(buy, config).maxSol : Infinity
    if (buy === null) p.firstBuy = 'Enter an amount of SOL, like 0.5.'
    else if (Number(buy) / 10 ** QUOTE_DECIMALS > max) p.firstBuy = `Enter ${(Math.floor(max * 10) / 10).toFixed(1)} SOL or less. That already buys every coin on the curve.`
  }
  return p
}

/** The same for the game: the prompt, and whether people can play it the way that was chosen. rooms: left out as long as nobody knows what it starts from. */
export const checkGame = (form: Form, rooms?: readonly ManifestRoom[]): Problems => ({
  ...(form.prompt.trim().length < MIN_PROMPT && { prompt: 'Say a little more about the game.' }),
  ...(rooms && cannotPlay(form.settings.together, rooms) && { together: 'The game it starts from cannot be played like that. Choose again.' }),
})
export const checkRules = (form: Form, dials: DialView[]): Problems => problemsOf(form, dials)

export interface Ready { draft: Draft; firstBuy: bigint }

/** A site without matches takes nothing about them. A draft can still have it, from before. */
function withoutMatches({ settings: { together: _way, ...settings }, economy }: Pick<Form, 'settings' | 'economy'>): Pick<Form, 'settings' | 'economy'> {
  const { matchPrize: _prize, contests, ...treasury } = economy.treasury
  const counts = (x: { counts?: readonly string[] }) => !x.counts || x.counts.includes('alone')
  const alone = <T extends { counts?: unknown }>({ counts: _counts, ...x }: T) => x as T
  return {
    settings, economy: { ...economy, rules: economy.rules.filter((r) => r.when.on !== 'won' && counts(r)).map(alone), treasury: { ...treasury, contests: contests.filter((c) => c.measure !== 'beaten' && counts(c)).map(alone) } },
  }
}

/** Call after all checks pass. Throws a sentence for the creator if the draft still does not hold up. */
export function finish(typed: Form, config: PublicConfig, dials: DialView[], rooms?: readonly ManifestRoom[]): Ready {
  const form = config.together ? typed : { ...typed, ...withoutMatches(typed) }
  if (config.together && rooms && cannotPlay(form.settings.together, rooms)) throw new Error('The game it starts from cannot be played together like that. Go back to your game and choose again.')
  const { firstBuy, ...rest } = form
  const parsed = draftSchema.safeParse({
    ...rest,
    prompt: promptParts(form.prompt).used,
    higgsfield: form.higgsfield && config.higgsfield,
    plugins: usablePlugins(form.plugins, config),
    settings: knownDials(form.settings, dials),
    // A twist can come from before the prompt was changed to another kind of game.
    events: form.events.map((e) => ({ ...e, twist: { ...e.twist, dials: Object.fromEntries(Object.entries(e.twist.dials).filter(([k]) => dials.some((d) => d.key === k))) } })),
    economy: finalEconomy(form.economy),
  })
  if (!parsed.success) throw new Error(`${parsed.error.issues[0]?.message ?? 'Something in the form is not valid'}. Change it and launch again.`)
  return { draft: parsed.data, firstBuy: parseUnits(firstBuy || '0', QUOTE_DECIMALS) ?? 0n }
}
