import { mostShare } from '@/lib/limits'
import { LEAST_HOLD } from '@/lib/rooms'
import { signLine, signLineProblem } from '@/lib/signs'
import { launchEventProblems, type PlannedCup } from './lengths'
import { COIN_SUPPLY, economySchema, EFFECTS, settingsSchema, type DialView, type Economy, type EffectKey, type Settings } from '@/lib/types'

// What is wrong with a rulebook, one sentence per field. The schema decides, this says it in plain words.
// A key names the field: "items.<id>.price", "rules.<id>.when", "dials.<key>", "news".

export type Problems = Record<string, string>
export type Chapter = 'money' | 'rules' | 'players' | 'together' | 'shop' | 'feel' | 'notes' | 'packs'

export interface Book { economy: Economy; settings: Settings; /** Planned together with the coin. Only before the launch. */ events?: PlannedCup[] }

const CHAPTER: Record<string, Chapter> = {
  fees: 'money', spent: 'money', contests: 'money', events: 'money', matchPrize: 'money', buybacks: 'money', together: 'together', rulePay: 'rules', rules: 'rules', tiers: 'players', groups: 'players', items: 'shop',
  dials: 'feel', news: 'feel', signs: 'feel', wishes: 'notes', never: 'notes', packs: 'packs',
}
export const chapterOf = (key: string): Chapter => CHAPTER[key.split('.')[0]!] ?? 'rules'
/** The row a problem is in, for example the id of an item. */
export const rowOf = (key: string): string | null => key.split('.')[1] ?? null

const COINS = 'Enter a whole number of coins, up to the full supply.'
const from = (min: number, max: number) => `Between ${min.toLocaleString('en-US')} and ${max.toLocaleString('en-US')}.`

/** By the last name in the path. "list.name" goes before "name". */
const SAYS: Record<string, string> = {
  'buybacks.every': 'Enter a whole number.', 'items.name': 'Name this item, up to 40 characters.', 'tiers.name': 'Name this step, up to 24 characters.', 'groups.name': 'Name this group, up to 24 characters.', 'contests.name': 'Name this contest, up to 32 characters.',
  'rules.name': 'Name the badge, up to 24 characters.',
  description: 'Keep it under 140 characters.', price: 'Enter a whole number of coins, 1 or more.', usd: 'Enter an amount from $0.01 to $1,000.', stock: 'Enter a whole number, 1 or more.',
  from: 'Pick a day and a time.', until: 'Pick a day and a time.', minHold: COINS, minScore: 'Enter a whole number, or 0 for no limit.',
  scoreMultiplier: 'Between 0% and 200% more score.', extraLives: from(0, 5), discount: from(0, 90), winners: from(1, 50), sitOut: from(0, 7),
  coins: 'Enter a whole number of coins, 1 or more.', days: from(2, 60), 'groups.days': from(2, 30), first: from(10, 10_000), times: 'That is outside the range.', 'groups.times': from(1, 20), game: 'Pick a game.', wallets: 'Paste at least one Solana wallet address, up to 50.',
  step: 'Say how long a round is.', 'rules.step': 'Say how long that is.', 'rules.first': 'From 10 minutes to 30 days after the launch.', points: 'Enter a whole number, 1 or more.', seconds: 'Enter a number of seconds inside the range.', nth: from(1, 100), lives: from(1, 3), percent: from(10, 100), text: 'Write it in a few words.',
  news: 'Keep it under 140 characters.', never: 'Keep it under 300 characters.', wishes: 'Keep it under 400 characters.', signs: 'Make it a little shorter.',
}

type Path = readonly PropertyKey[]

/** Turns a position into the field it stands for. Everything about one half of a rule belongs to that half. */
function keyOf(path: Path, e: Economy): string {
  const [part, second, ...rest] = path
  if (part === 'treasury') {
    if (second === 'contests') return typeof rest[0] === 'number' ? `contests.${e.treasury.contests[rest[0]]?.id}.${String(rest[1] ?? 'name')}` : 'contests'
    if (second === 'buybacks') return typeof rest[0] === 'number' ? `buybacks.${e.treasury.buybacks?.[rest[0]]?.id}.${String(rest[1] ?? 'every')}` : 'buybacks'
    return second === 'shop' ? 'spent' : second === 'fees' ? 'fees' : [second, ...rest].map(String).join('.')
  }
  if (typeof second !== 'number') return String(part)
  const row = (e[part as 'items' | 'tiers' | 'groups' | 'rules'] as { id: string }[] | undefined)?.[second]
  if (part === 'rules') return `rules.${row?.id}.${String(rest[0] ?? 'then')}`
  const last = rest.filter((x) => typeof x === 'string').at(-1)
  return `${String(part)}.${row?.id}.${String(last ?? 'name')}`
}

/** A ladder is sorted by what its steps cost, however they were typed. */
export const inSteps = (e: Economy): Economy => ({ ...e, tiers: e.tiers.toSorted((a, b) => (Number.isFinite(a.minHold) ? a.minHold : Infinity) - (Number.isFinite(b.minHold) ? b.minHold : Infinity)) })

const full = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`)

export function problemsOf({ economy: typed, settings, events }: Book, dials: DialView[] = []): Problems {
  const economy = inSteps(typed)
  const out: Problems = {}
  const add = (key: string, text: string) => { out[key] ??= full(text) }
  for (const issue of economySchema.safeParse(economy).error?.issues ?? []) {
    const key = keyOf(issue.path, economy)
    const list = key.split('.')[0]!, field = issue.path.filter((x) => typeof x === 'string').at(-1) ?? ''
    if (list === 'contests' && field === 'share') {
      const c = economy.treasury.contests.find((x) => key.split('.')[1] === x.id)
      add(key, `Between 0.5% and ${c ? mostShare(c) : 20}%.`)
    } else if (field === 'value') {
      const fx = EFFECTS[economy.items.find((i) => key.split('.')[1] === i.id)?.effect.key as EffectKey]
      add(key, fx ? from(fx.min, fx.max) : 'Pick what this item does.')
    } else if (issue.code === 'custom') add(key, issue.message)
    else if (list === 'rulePay' && field === 'share') add(key, from(0, 20))
    else if (list === 'matchPrize') add(key, field === 'share' ? 'Between 0.5% and 5%.' : `At least ${LEAST_HOLD.toLocaleString('en-US')} coins, so that nobody can win over wallets that cost nothing.`)
    else add(key, SAYS[`${list}.${field}`] ?? SAYS[field] ?? 'This does not work yet. Change it.')
  }
  for (const i of economy.items) {
    const fx = EFFECTS[i.effect.key as EffectKey]
    if (!fx) add(`items.${i.id}.effect`, 'Pick what this item does.')
    else if (!(i.effect.value >= fx.min && i.effect.value <= fx.max)) add(`items.${i.id}.value`, from(fx.min, fx.max))
  }
  for (const c of economy.treasury.contests) if (c.minHold > COIN_SUPPLY) add(`contests.${c.id}.minHold`, COINS)
  for (const [key, text] of Object.entries(launchEventProblems(events ?? []))) add(key, text)
  for (const issue of settingsSchema.safeParse(settings).error?.issues ?? []) {
    const [part, second] = issue.path
    add(second === undefined ? String(part) : `${String(part)}.${String(second)}`, SAYS[String(part)] ?? issue.message)
  }
  const sign = signLineProblem(signLine(settings))
  if (sign) add('signs.line', sign)
  for (const d of dials) {
    const v = settings.dials[d.key]
    if (v !== undefined && !(v >= d.min && v <= d.max)) add(`dials.${d.key}`, from(d.min, d.max))
  }
  return inOrder(out)
}

const ORDER: Chapter[] = ['money', 'rules', 'players', 'together', 'shop', 'feel', 'notes', 'packs']
/** In the order of the page, so the first one is the topmost. */
const inOrder = (p: Problems): Problems => Object.fromEntries(Object.entries(p).toSorted(([a], [b]) => ORDER.indexOf(chapterOf(a)) - ORDER.indexOf(chapterOf(b))))

/** The field with a line that players read and that says one of these words. */
export function fieldWith(words: string[], { economy: e, settings, events = [] }: Book): string | null {
  const says = (text: string) => words.some((w) => text.toLowerCase().includes(w.toLowerCase()))
  const rule = e.rules.find((r) => r.then.some((t) => (t.do === 'say' && says(t.text)) || (t.do === 'badge' && says(t.name))))
  const event = events.find((x) => says(x.name) || says(x.line)), item = e.items.find((i) => says(i.name) || says(i.description)), contest = e.treasury.contests.find((c) => says(c.name))
  return says(settings.news) ? 'news' : says(signLine(settings)) ? 'signs.line' : contest ? `contests.${contest.id}.name` : event ? `events.${event.id}.${says(event.name) ? 'name' : 'line'}`
    : item ? `items.${item.id}.${says(item.name) ? 'name' : 'description'}` : rule ? `rules.${rule.id}.then` : null
}

/**
 * The server reads every line a player will see, and says no in a sentence that quotes the line.
 * This finds the field with that line, so the sentence can stand where the mistake is.
 */
export function refusedField(message: string, { economy: e, events = [] }: Book): string | null {
  if (/^The news does not work/.test(message)) return 'news'
  if (/^The line on your signs does not work/.test(message)) return 'signs.line'
  // Events of the launch are refused with their name in front.
  const event = events.find((x) => message.startsWith(`“${x.name.trim()}”: `))
  if (event) return `events.${event.id}.${/ last /.test(message) ? 'lasts' : 'after'}`
  const line = /“([\s\S]+?)” does not work/.exec(message)?.[1] ?? /^"([\s\S]+?)" belongs to/.exec(message)?.[1] ?? /buying "([\s\S]+?)" right/.exec(message)?.[1] ?? /^The group "([\s\S]+?)" is for/.exec(message)?.[1]
  if (!line) return null
  const planned = /^The (?:name of the event|line) “/.test(message) && events.find((x) => x.name.trim() === line || x.line.trim() === line)
  if (planned) return `events.${planned.id}.${planned.name.trim() === line ? 'name' : 'line'}`
  const item = e.items.find((i) => i.name === line)
  if (item && /item|description|belongs to|buying/.test(message)) return `items.${item.id}.${/^The description/.test(message) ? 'description' : 'name'}`
  const tier = e.tiers.find((t) => t.name === line)
  if (tier && /tier/.test(message)) return `tiers.${tier.id}.name`
  const group = e.groups.find((g) => g.name === line)
  if (group && /group/.test(message)) return `groups.${group.id}.${/holders of a coin/.test(message) ? 'game' : 'name'}`
  const contest = e.treasury.contests.find((c) => c.name === line)
  if (contest && /contest/.test(message)) return `contests.${contest.id}.name`
  const when = e.rules.find((r) => r.when.on === 'words' && r.when.text === line)
  if (when) return `rules.${when.id}.when`
  const then = e.rules.find((r) => r.then.some((t) => ('text' in t && t.text === line) || ('name' in t && t.name === line)))
  return then ? `rules.${then.id}.then` : null
}
