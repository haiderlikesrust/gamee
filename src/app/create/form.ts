import { coins, parseUnits } from '@/lib/client'
import {
  COIN_SUPPLY, EFFECTS, GAMES_SHOW_SPOTS, NO_SPOTS_YET, QUOTE_DECIMALS, SPOT_LINES, UNLOCKS, draftSchema, spotTitleProblem,
  type Draft, type Item, type PluginId, type Plugins, type PluginState, type PublicConfig, type Tier,
} from '@/lib/types'

/** The page has two steps. The address bar says which one is open, so back, forward and reload all work. */
export type Step = 'coin' | 'game'

export interface Form extends Draft {
  /** SOL as typed. Empty means no dev buy. */
  firstBuy: string
}

/** The parts we suggest from the prompt. Once the creator changes one by hand, we leave it alone. */
export type Part = 'tiers' | 'items' | 'rewards'
export type Touched = Partial<Record<Part, true>>
/** Every row of step 2 that opens. */
export type RowId = Part | 'plugins'

export interface Saved { form: Form; touched: Touched }

const KEY = 'coinop:draft'
export const MIN_PROMPT = 8

// What the page shows until there is a prompt to work from.
const TIERS: Tier[] = [
  { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [] } },
  { id: 'regular', name: 'Regular', minHold: 500_000, perks: { scoreMultiplier: 1.1, extraLives: 0, discount: 5, unlocks: [] } },
  { id: 'veteran', name: 'Veteran', minHold: 5_000_000, perks: { scoreMultiplier: 1.25, extraLives: 1, discount: 10, unlocks: [] } },
]
const ITEMS: Item[] = [
  { id: 'extra-life', name: 'Extra life', description: 'One more try in your next run.', price: 25_000, kind: 'consumable', effect: { key: 'lives', value: 1 } },
  { id: 'heavy-hit', name: 'Heavy hit', description: 'You do 25% more damage.', price: 250_000, kind: 'unlock', effect: { key: 'damage', value: 1.25 } },
]

export function blankForm(name = '', symbol = ''): Form {
  return {
    name, symbol, logo: '', description: '', links: {}, firstBuy: '',
    prompt: '', builder: 'claude', higgsfield: false, plugins: {},
    economy: { tiers: structuredClone(TIERS), items: structuredClone(ITEMS), rewards: { enabled: true, dailyTreasuryPercent: 3, winners: 10, minHoldToWin: 10_000 } },
  }
}

export function loadSaved(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    // A damaged draft is dropped rather than half restored.
    if (!s?.form || typeof s.form.logo !== 'string' || typeof s.form.prompt !== 'string' || !Array.isArray(s.form.economy?.tiers) || !Array.isArray(s.form.economy.items) || !s.form.economy.rewards) return null
    return { form: { ...blankForm(), ...s.form }, touched: s.touched ?? {} }
  } catch {
    return null
  }
}
export function saveDraft(s: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode: the draft just does not survive a reload */ }
}
export function clearSaved() {
  try { localStorage.removeItem(KEY) } catch { /* nothing to clear */ }
}

// ---- Ids ------------------------------------------------------------------

const slugify = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28)

export const newId = () => `new-${Math.random().toString(36).slice(2, 8)}`

/** Game code reads these ids, so rows added by hand get readable ones just before launch. */
function finalIds<T extends { id: string; name: string }>(rows: T[]): T[] {
  const taken = new Set(rows.filter((r) => !r.id.startsWith('new-')).map((r) => r.id))
  return rows.map((r) => {
    if (!r.id.startsWith('new-')) return r
    const base = slugify(r.name) || 'extra'
    let id = base
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
    taken.add(id)
    return { ...r, id }
  })
}

// ---- The dev buy ----------------------------------------------------------

export interface BuyEstimate { usd: number; coins: number; /** 0 to 1 of the supply. */ share: number; /** The most SOL the curve can take. */ maxSol: number }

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

export type Problems = Record<string, string>

const between = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max
const wholeCoins = (v: number, min: number) => Number.isInteger(v) && between(v, min, COIN_SUPPLY)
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

/** What a creator can do with a plugin, or null while that is not known yet. */
export function pluginState(config: PublicConfig | undefined, id: PluginId): PluginState | null {
  if (!config) return null
  return GAMES_SHOW_SPOTS ? config.plugins[id] : { mode: 'off', why: NO_SPOTS_YET }
}

/** What this site can do right now. The rest stays in the draft, so it is still there when a plugin comes back. */
export function usablePlugins(plugins: Plugins | undefined, config: PublicConfig | undefined): Plugins {
  const can = (id: PluginId) => (pluginState(config, id)?.mode ?? 'off') !== 'off'
  const packs = plugins?.['collector-crypt']
  if (!packs || !can('collector-crypt')) return {}
  return { 'collector-crypt': packs, ...(plugins.jupiter && can('jupiter') && { jupiter: {} }) }
}

/** Players read the title inside the game. The server asks the same question again. */
function titleProblem(title: string): string | null {
  if (!between(title.trim().length, 1, 24)) return 'Give it a title of up to 24 characters.'
  const [name] = borrowedNames(title)
  return name ? `“${name}” belongs to someone else. Use your own words.` : spotTitleProblem(title)
}

/** What is wrong with the pack spots. Also used while typing. */
export function spotProblems(plugins: Plugins | undefined): Problems {
  const p: Problems = {}
  for (const s of plugins?.['collector-crypt']?.spots ?? []) {
    const at = `plugins.${s.id}`
    const title = titleProblem(s.title)
    if (title) p[`${at}.title`] = title
    // From a draft that was written when this was still free text.
    if (s.line && !(SPOT_LINES as readonly string[]).includes(s.line)) p[`${at}.line`] = 'Pick one of these lines.'
    if (!s.pack) p[`${at}.pack`] = 'Pick a pack.'
  }
  return p
}

/** The same for step 2. */
export function checkGame(form: Form, config: PublicConfig | undefined): Problems {
  const p: Problems = {}
  const { tiers, items, rewards } = form.economy
  if (form.prompt.trim().length < MIN_PROMPT) p.prompt = 'Say a little more about the game.'

  tiers.forEach((t, i) => {
    const at = `tiers.${t.id}`
    if (!between(t.name.trim().length, 1, 24)) p[`${at}.name`] = 'Name this tier, up to 24 characters.'
    const before = tiers[i - 1]
    if (!wholeCoins(t.minHold, 0)) p[`${at}.minHold`] = 'Enter a whole number of coins, up to the full supply.'
    else if (before && t.minHold <= before.minHold) p[`${at}.minHold`] = `Must be more than ${before.name || 'the tier above'}.`
    if (!between(t.perks.scoreMultiplier, 1, 3)) p[`${at}.score`] = 'Between 1 and 3.'
    if (!Number.isInteger(t.perks.extraLives) || !between(t.perks.extraLives, 0, 5)) p[`${at}.lives`] = 'Between 0 and 5.'
    if (!Number.isInteger(t.perks.discount) || !between(t.perks.discount, 0, 90)) p[`${at}.discount`] = 'Between 0 and 90.'
  })
  items.forEach((x) => {
    const at = `items.${x.id}`
    if (!between(x.name.trim().length, 1, 40)) p[`${at}.name`] = 'Name this item, up to 40 characters.'
    if (!wholeCoins(x.price, 1)) p[`${at}.price`] = 'Enter a whole number of coins, 1 or more.'
    if (x.description.length > 140) p[`${at}.description`] = 'Keep it under 140 characters.'
    const effect = effectOf(x)
    if (!effect) p[`${at}.effect`] = 'Pick what this item does.'
    else if (!between(x.effect.value, effect.min, effect.max)) p[`${at}.value`] = `${effect.min} to ${effect.max}.`
  })
  if (rewards.enabled) {
    if (!between(rewards.dailyTreasuryPercent, 0, 10)) p['rewards.percent'] = 'Between 0 and 10.'
    if (!Number.isInteger(rewards.winners) || !between(rewards.winners, 1, 50)) p['rewards.winners'] = 'Between 1 and 50.'
    if (!wholeCoins(rewards.minHoldToWin, 0)) p['rewards.minHold'] = 'Enter a whole number of coins.'
  }
  return { ...p, ...spotProblems(usablePlugins(form.plugins, config)) }
}

export interface Ready { draft: Draft; firstBuy: bigint }

/** Call after both checks pass. Throws a sentence for the creator if the draft still does not hold up. */
export function finish(form: Form, config: PublicConfig): Ready {
  const { firstBuy, ...rest } = form
  const parsed = draftSchema.safeParse({
    ...rest,
    higgsfield: form.higgsfield && config.higgsfield,
    plugins: usablePlugins(form.plugins, config),
    // The kind follows the effect. An older draft can still hold a wrong one, and the server would refuse it.
    economy: { ...form.economy, tiers: finalIds(form.economy.tiers), items: finalIds(form.economy.items.map((x) => ({ ...x, kind: effectOf(x)?.kind ?? x.kind }))) },
  })
  if (!parsed.success) throw new Error(`${parsed.error.issues[0]?.message ?? 'Something in the form is not valid'}. Change it and launch again.`)
  return { draft: parsed.data, firstBuy: parseUnits(firstBuy || '0', QUOTE_DECIMALS) ?? 0n }
}

// ---- Names that belong to somebody else -----------------------------------

const KNOWN = [
  'call of duty', 'cod', 'warzone', 'battlefield', 'counter[- ]?strike', 'csgo', 'valorant', 'overwatch', 'apex legends', 'fortnite', 'pubg', 'halo', 'half[- ]?life',
  'god of war', 'gow', 'kratos', 'dark souls', 'elden ring', 'bloodborne', 'sekiro', 'assassin\'?s creed', 'witcher', 'skyrim', 'diablo', 'warcraft', 'zelda', 'final fantasy', 'hollow knight',
  'mario', 'luigi', 'bowser', 'sonic the hedgehog', 'need for speed', 'gran turismo', 'forza', 'rocket league', 'grand theft auto', 'gta', 'red dead', 'cyberpunk 2077', 'tomb raider',
  'subway surfers', 'temple run', 'flappy bird', 'angry birds', 'minecraft', 'roblox', 'pac-?man', 'tetris', 'donkey kong', 'kirby', 'metroid', 'pok[eé]mon', 'pikachu', 'among us', 'league of legends',
  'nintendo', 'playstation', 'xbox', 'disney', 'marvel', 'spider-?man', 'batman', 'superman', 'star wars', 'harry potter', 'lego', 'naruto', 'dragon ?ball', 'one piece',
  'tesla', 'ferrari', 'nike', 'coca[- ]?cola', 'mcdonald\'?s', 'chatgpt', 'openai',
]
const KNOWN_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${KNOWN.join('|')})(?![\\p{L}\\p{N}])`, 'giu')

/** Well known names in these texts, as the creator typed them. */
export function borrowedNames(...texts: string[]): string[] {
  const found = new Map<string, string>()
  for (const text of texts) for (const m of text.matchAll(KNOWN_RE)) found.set(m[0].toLowerCase(), found.get(m[0].toLowerCase()) ?? m[0])
  return [...found.values()].slice(0, 3)
}

// ---- Words ----------------------------------------------------------------

type Effect = (typeof EFFECTS)[keyof typeof EFFECTS]
export const effectOf = (item: Item): Effect | undefined => (EFFECTS as Record<string, Effect>)[item.effect.key]

const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

export function perkText(t: Tier): string {
  const { scoreMultiplier: s, extraLives: l, discount: d, unlocks } = t.perks
  const parts = [
    s > 1 && `${s}x score`,
    l > 0 && `${l} extra ${l === 1 ? 'life' : 'lives'}`,
    d > 0 && `${d}% off in the shop`,
    unlocks.includes('gold') && UNLOCKS.gold.toLowerCase(),
  ].filter(Boolean)
  if (!parts.length) return t.minHold > 0 ? 'No perks yet' : 'Plays the whole game'
  const text = parts.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** One readable sentence per part, for the closed rows. */
export function partText(part: Part, form: Form): string {
  const { tiers, items, rewards } = form.economy
  if (part === 'tiers') {
    const paid = tiers.slice(1)
    if (!paid.length) return 'Everyone plays the same. Holding the coin gives nothing extra.'
    return `${listed(paid.map((t) => t.name || 'a tier without a name'))}. Perks start at ${coins(paid[0]!.minHold || 0)} coins.`
  }
  if (part === 'items') {
    if (!items.length) return 'Nothing for sale.'
    const names = items.map((x) => x.name || 'an item without a name')
    const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names
    return `${listed(shown)}. From ${coins(Math.min(...items.map((x) => x.price || 0)))} coins.`
  }
  if (!rewards.enabled) return 'Off. Nothing is paid out.'
  return `${rewards.dailyTreasuryPercent || 0}% of the treasury goes to the ${rewards.winners === 1 ? 'best player' : `${rewards.winners || 0} best players`} every day.`
}

/** The same for the plugins. */
export function pluginText(form: Form, config: PublicConfig | undefined): string {
  const { 'collector-crypt': packs, jupiter } = usablePlugins(form.plugins, config)
  const state = pluginState(config, 'collector-crypt')
  if (!packs) return state?.mode !== 'off' ? 'Off. Players can open card packs in your game if you want.' : GAMES_SHOW_SPOTS ? 'None can be used on this site right now.' : NO_SPOTS_YET
  const n = packs.spots.length
  return `Card packs in ${n} ${n === 1 ? 'spot' : 'spots'}${jupiter ? ', with a swap to USDC' : ''}.${state?.mode === 'demo' ? ' Demo cards only.' : ''}`
}
