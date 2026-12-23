import {
  economySchema, EFFECTS, MILESTONES, POT_IDS, UNLOCKS,
  type Contest, type ContestView, type DialView, type Economy, type EffectKey, type Group, type Item, type Moment, type Perks, type PotId, type Rule, type Settings, type Tier, type Then, type Treasury, type When,
} from './types'

// The rulebook in words and defaults, shared by the pages, the server and the AI prompt.
// See docs/CREATOR-RULES.md. Every sentence a player reads about a rule comes from here.

// ---- Where a game starts ------------------------------------------------------

/** What a game starts with: nothing is decided for the creator, and the treasury saves everything. */
export const blankEconomy = (): Economy => economySchema.parse({
  items: [],
  tiers: [{ id: 'everyone', name: 'Everyone', minHold: 0, perks: {} }],
  treasury: { fees: { prizes: 0, events: 100, build: 0, burn: 0 }, shop: { prizes: 0, events: 100, burn: 0 }, contests: [] },
})

interface OldRewards { enabled?: boolean; dailyTreasuryPercent?: number; winners?: number; minHoldToWin?: number }

/** Reads a stored economy, also one from before there was a rulebook. An old game goes on exactly as it was. */
export function readEconomy(stored: unknown): Economy {
  const e = (typeof stored === 'string' ? JSON.parse(stored) : stored) as { treasury?: unknown; rewards?: OldRewards }
  if (e.treasury) return economySchema.parse(e)
  const { rewards: r, ...rest } = e
  const paying = !!r?.enabled && (r.dailyTreasuryPercent ?? 0) > 0
  const to = paying ? 'prizes' : 'events'
  const { items, tiers } = blankEconomy()
  return economySchema.parse({
    items, tiers, ...rest,
    treasury: {
      fees: { prizes: 0, events: 0, build: 0, burn: 0, [to]: 100 },
      shop: { prizes: 0, events: 0, burn: 0, [to]: 100 },
      contests: paying ? [{
        id: OLD_CONTEST, name: 'Best of the day', every: 'day', share: Math.min(Math.max(r!.dailyTreasuryPercent!, 0.5), 20),
        winners: r!.winners ?? 10, minHold: r!.minHoldToWin ?? 10_000,
        // They were ranked with their boosts, so they stay that way until the creator changes it.
        boosts: true,
      }] : [],
    },
  })
}
/** The contest that the old daily rewards became. */
export const OLD_CONTEST = 'daily'

/** However many coin rules a game has: one player gets coins from them this often a day at most. */
export const COIN_RULES_A_DAY = 5

export interface TreasuryPlan { id: string; name: string; text: string; treasury: Treasury }

const contest = (c: Partial<Contest> & Pick<Contest, 'id' | 'name' | 'every' | 'share'>) => c
const plan = (id: string, name: string, text: string, treasury: object): TreasuryPlan => ({ id, name, text, treasury: economySchema.shape.treasury.parse(treasury) })
/** Ideas for the treasury. A page shows one before it uses it, and never fills it in by itself. */
export const TREASURY_PLANS: TreasuryPlan[] = [
  plan('players', 'For the players', 'Most of it pays the ten best players of every day. The rest is saved for events.', {
    fees: { prizes: 70, events: 30, build: 0, burn: 0 }, shop: { prizes: 70, events: 30, burn: 0 },
    contests: [contest({ id: 'day', name: 'Best of the day', every: 'day', share: 10 })],
  }),
  plan('build', 'Build first', 'All trading fees pay the AI, so the game grows as fast as it can. What the shop earns goes to the best of the week.', {
    fees: { prizes: 0, events: 0, build: 100, burn: 0 }, shop: { prizes: 100, events: 0, burn: 0 },
    contests: [contest({ id: 'week', name: 'Best of the week', every: 'week', share: 30 })],
  }),
  plan('events', 'Big events', 'Everything is saved until you plan an event. Nothing is paid out before that.', {
    fees: { prizes: 0, events: 100, build: 0, burn: 0 }, shop: { prizes: 0, events: 100, burn: 0 }, contests: [],
  }),
  plan('mix', 'A bit of everything', 'Prizes every week, a saving for events, some money for the AI, and some coins taken out of the supply for good.', {
    fees: { prizes: 40, events: 20, build: 30, burn: 10 }, shop: { prizes: 50, events: 20, burn: 30 },
    contests: [contest({ id: 'week', name: 'Best of the week', every: 'week', share: 25, winners: 20 })],
  }),
]

// ---- Small words ---------------------------------------------------------------

/** What the sentences need to know about a game. A GameDetail fits. */
export interface Terms { symbol: string; economy: Pick<Economy, 'items' | 'tiers' | 'groups'>; moments: Moment[] }

const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
const many = (n: number, one: string, more = `${one}s`) => `${num(n)} ${n === 1 ? one : more}`
export const listed = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const lower = (s: string) => (/^(?:[A-Z][a-z]|A )/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)
/** The creator's own words, so that they fit into a sentence. */
const said = (text: string) => lower(text.trim().replace(/[.!?,;:\s]+$/, ''))
const quoted = (text: string) => `“${text}”`
const lasting = (seconds: number) => (seconds >= 60 && seconds % 60 === 0 ? many(seconds / 60, 'minute') : many(seconds, 'second'))
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`
const itemName = (items: Item[], id: string) => items.find((i) => i.id === id)?.name ?? 'an item that is gone'
/** 1.25 becomes "25% more", 2 becomes "double". */
const more = (times: number, what: string) => (times === 2 ? `double ${what}` : times === 3 ? `triple ${what}` : `${num(Math.round((times - 1) * 100))}% more ${what}`)

/** "Veteran" becomes "Veterans". A name that is not a kind of person becomes "players in Gold". */
function crowd(name: string) {
  if (/[^s]s$/i.test(name)) return name
  return /(?:er|or|an|ist|ant|ent|eer|ain|ion|ero|end|ing|oss|ade|ight|okie|pro|ord|unt|lot|ief|ard|ute|ice|ack|ate)$/i.test(name) && !/(?:silver|copper|amber|order|iron|thunder|power|titan|diamond|legion)$/i.test(name)
    ? `${name}${/(?:ss|sh|ch|x)$/i.test(name) ? 'es' : 's'}` : `players in ${name}`
}

// ---- Rules -----------------------------------------------------------------------

/** "When a boss is beaten" */
export function describeWhen(w: When, g: Terms): string {
  switch (w.on) {
    case 'moment': {
      const label = said(g.moments.find((m) => m.key === w.key)?.label ?? w.key.replaceAll('-', ' '))
      return w.nth > 1 ? `Every ${ordinal(w.nth)} time in a run that ${label}` : `When ${label}`
    }
    case 'start': return 'When a run starts'
    case 'end': return 'When a run ends'
    case 'score': return `When a run reaches ${many(w.points, 'point')}`
    case 'seconds': return `When a run has lasted ${lasting(w.seconds)}`
    case 'streak': return `When somebody has played ${w.days} days in a row`
    case 'buy': return `When somebody buys ${w.item ? itemName(g.economy.items, w.item) : 'something in the shop'}`
    case 'pack': return 'When somebody opens a card pack'
    case 'words': return `When ${said(w.text).replace(/^(?:when|whenever|if|every time|each time)\s+/i, '')}`
  }
}

/** "Veterans and above" */
export function describeWho(who: Rule['who'], g: Terms): string {
  const tiers = g.economy.tiers
  const at = tiers.findIndex((t) => t.id === who.tier)
  const tier = at > 0 ? `${crowd(tiers[at]!.name)}${at < tiers.length - 1 ? ' and above' : ''}` : null
  const group = who.group ? crowd(g.economy.groups.find((x) => x.id === who.group)?.name ?? 'a group that is gone') : null
  if (tier && group) return `${tier} who are also ${group.startsWith('players in ') ? group.slice(8) : group}`
  return tier ?? group ?? 'everyone'
}

const SKY = { dawn: 'the sun comes up', day: 'it turns to day', dusk: 'the sun goes down', night: 'it turns to night' } as const
const AIR = { clear: 'the sky clears', fog: 'fog comes in', rain: 'it starts to rain', snow: 'it starts to snow', embers: 'embers fill the air' } as const

/** What a player gets, or what happens. get: it fits behind "Veterans get". */
export function describeThen(t: Then, g: Terms): { get: boolean; text: string } {
  const get = (text: string) => ({ get: true, text })
  switch (t.do) {
    case 'points': return get(many(t.points, 'point'))
    case 'score': return get(`${more(t.times, 'score')} for ${lasting(t.seconds)}`)
    case 'life': return get(t.lives === 1 ? 'an extra life' : `${t.lives} extra lives`)
    case 'heal': return get(t.percent === 100 ? 'full health' : `${t.percent}% of their health back`)
    case 'boost': return get(`${more(t.times, t.what)} for ${lasting(t.seconds)}`)
    case 'item': return get(`${itemName(g.economy.items, t.item)} for free`)
    case 'badge': return get(`the badge ${quoted(t.name)}`)
    // Never without "up to": all coin rules together have a limit per day.
    case 'coins': return get(`up to ${num(t.coins)} ${g.symbol}`)
    case 'pack': return get('an offer to open a card pack')
    case 'say': return { get: false, text: `the game says ${quoted(t.text)}` }
    case 'look': return { get: false, text: listed([...(t.time ? [SKY[t.time]] : []), ...(t.weather ? [AIR[t.weather]] : [])]) || 'nothing changes' }
    case 'words': return { get: false, text: said(t.text) }
  }
}

/** "once a day". Empty when it goes without saying. */
export function describeLimit(r: Pick<Rule, 'limit' | 'when'>): string {
  const { times, per } = r.limit
  if (per === 'run' && ['start', 'end', 'streak', 'buy', 'pack'].includes(r.when.on)) return ''
  if (per === 'ever') return times === 1 ? 'only once' : `up to ${times} times in all`
  return times === 1 ? `once a ${per}` : `up to ${times} times a ${per}`
}

/** "When a boss is beaten, Veterans get up to 500 MOSS, once a day." */
export function describeRule(r: Rule, g: Terms): string {
  const who = describeWho(r.who, g)
  const does = r.then.map((t) => describeThen(t, g))
  const gets = does.filter((d) => d.get).map((d) => d.text)
  const rest = does.filter((d) => !d.get).map((d) => d.text)
  const happens = [...(gets.length ? [`${who} ${who === 'everyone' ? 'gets' : 'get'} ${listed(gets)}`] : []), ...rest]
  const limit = describeLimit(r)
  return `${describeWhen(r.when, g)}, ${gets.length || who === 'everyone' ? '' : `for ${who}, `}${listed(happens)}${limit ? `, ${limit}` : ''}.`
}

// ---- Players ----------------------------------------------------------------------

/** "20% more score, an extra life and 10% off in the shop" */
export function describePerks(p: Perks, g: Pick<Terms, 'economy'>): string {
  return listed([
    ...(p.scoreMultiplier > 1 ? [more(p.scoreMultiplier, 'score')] : []),
    ...(p.extraLives ? [p.extraLives === 1 ? 'an extra life' : `${p.extraLives} extra lives`] : []),
    ...(p.discount ? [`${p.discount}% off in the shop`] : []),
    ...p.unlocks.map((u) => `the ${lower((UNLOCKS as Record<string, string>)[u] ?? u.replaceAll('-', ' '))}`),
    ...(p.items.length ? [`${listed(p.items.map((i) => itemName(g.economy.items, i)))} for free`] : []),
  ]) || 'no perks'
}

export const describeTier = (t: Tier, g: Terms) => `${t.name}: ${t.minHold ? `hold ${num(t.minHold)} ${g.symbol}` : 'open to everyone'}. ${upper(describePerks(t.perks, g))}.`

/** Who belongs to a group. picked: how many wallets were picked by hand. Players see the number, never which. */
export function describeGroup({ who: w }: Pick<Group, 'who'>, g: Terms, picked?: number): string {
  switch (w.kind) {
    case 'days': return `Players who played on ${w.days} different days in the last 30`
    case 'spent': return `Players who spent ${num(w.coins)} ${g.symbol} in the shop`
    case 'early': return `The first ${num(w.first)} players who finished a run`
    case 'won': return w.times === 1 ? 'Players who won a contest or an event here' : `Players who won ${w.times} contests or events here`
    case 'holds': return `Players who hold ${num(w.coins)} coins of ${w.game.split('-').map(upper).join(' ')}`
    case 'wallets': return `${many(picked ?? w.wallets.length, 'player')} picked by the creator`
  }
}

export function describeItem(i: Item, g: Terms): string {
  const day = (ts: number) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const e = EFFECTS[i.effect.key as EffectKey]
  const more = listed([
    ...(i.stock ? [`${num(i.stock)} in all`] : []),
    ...(i.from ? [`from ${day(i.from)}`] : []),
    ...(i.until ? [`until ${day(i.until)}`] : []),
    ...(i.tier ? [`only for ${describeWho({ tier: i.tier }, g)}`] : []),
  ])
  return `${i.usd ? `$${i.usd.toFixed(2)} in ${g.symbol}` : `${num(i.price)} ${g.symbol}`}${more ? `, ${more}` : ''}. ${e ? `${e.label}${i.kind === 'consumable' ? ' for one run' : ''}.` : ''}`.trim()
}

// ---- The treasury -------------------------------------------------------------------

const GOES: Record<PotId, string> = {
  prizes: 'to prizes', events: 'into the savings for events', build: 'to the AI that builds the game', burn: 'into taking coins out of the supply for good',
}

/** "70% of the trading fees go to prizes and 30% into the savings for events." */
export function describeSplit(parts: Partial<Record<PotId, number>>, of: 'fees' | 'shop'): string {
  const from = of === 'fees' ? 'the trading fees' : 'the coins from the shop'
  const to = POT_IDS.filter((p) => parts[p]).sort((a, b) => parts[b]! - parts[a]!)
  if (to.length === 1) return `All of ${from} go ${GOES[to[0]!]}.`
  return `${to.map((p, i) => `${parts[p]}% ${i ? '' : `of ${from} go `}${GOES[p]}`).reduce((a, b, i) => `${a}${i === to.length - 1 ? ' and ' : ', '}${b}`)}.`
}

/** The rules of a contest or an event in a few sentences. Its name is not in them. */
export function describeContest(c: Omit<Contest, 'every' | 'id'> & { every: ContestView['every'] }, symbol: string): string {
  const when = { day: 'Every day', week: 'Every week', event: '' }[c.every]
  const pot = `${num(c.share)}% of the ${c.every === 'event' ? 'event' : 'prize'} pot`
  const who = c.winners === 1 ? `the best player gets ${pot}` : `the ${c.winners} best players share ${pot}`
  return [
    `${when ? `${when} ${who}` : upper(who)}.`,
    c.measure === 'total' ? 'All runs of a player are added up.' : 'The best run of each player counts.',
    ...(c.winners === 1 ? [] : [{ ladder: 'First place gets the most.', steep: 'Every place gets half of the one above.', even: 'Everybody gets the same.' }[c.split]]),
    c.boosts ? 'Score boosts from tiers, groups and items count.' : 'Score boosts from tiers, groups and items do not count.',
    ...(c.minScore ? [`Only a score of ${num(c.minScore)} or more can win.`] : []),
    ...(c.minHold ? [`Winners must hold ${num(c.minHold)} ${symbol}.`] : []),
    ...(c.sitOut ? [`A winner sits out the next ${c.sitOut === 1 ? '' : `${c.sitOut} `}${c.every === 'week' ? 'week' : 'day'}${c.sitOut === 1 ? '' : 's'}.`] : []),
  ].join(' ')
}

/** What all coin rules together may pay. Null when nothing is paid. */
export function describeRulePay(t: Treasury, symbol: string): string | null {
  if (!t.rulePay.share) return null
  return `Rules pay ${num(t.rulePay.share)}% of the prize pot a day at most, over all players. If they add up to more, everybody gets the same fraction. ${t.rulePay.minHold ? `A player must hold ${num(t.rulePay.minHold)} ${symbol}.` : 'No holding is needed.'}`
}

// ---- What changed ----------------------------------------------------------------------

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Goes through two lists by id and says what is new, gone or different. */
function compare<T extends { id: string }>(before: T[], after: T[], said: { added: (x: T) => string; removed: (x: T) => string; changed: (x: T, old: T) => string[] }): string[] {
  const old = new Map(before.map((x) => [x.id, x]))
  const left = new Set(after.map((x) => x.id))
  return [
    ...before.filter((x) => !left.has(x.id)).map(said.removed),
    ...after.flatMap((x) => {
      const o = old.get(x.id)
      return !o ? [said.added(x)] : same(o, x) ? [] : said.changed(x, o)
    }),
  ]
}

/** Every difference between two economies as a sentence. The texts may name things that are gone, so both sides are needed. */
export function diffEconomy(before: Economy, after: Economy, g: Pick<Terms, 'symbol' | 'moments'>): string[] {
  const was: Terms = { ...g, economy: before }
  const now: Terms = { ...g, economy: after }
  const out: string[] = []
  if (!same(before.treasury.fees, after.treasury.fees)) out.push(`New plan for what comes in from now on: ${lower(describeSplit(after.treasury.fees, 'fees'))}`)
  if (!same(before.treasury.shop, after.treasury.shop)) out.push(`New plan for what comes in from now on: ${lower(describeSplit(after.treasury.shop, 'shop'))}`)
  out.push(...compare(before.treasury.contests, after.treasury.contests, {
    added: (c) => `New contest, ${quoted(c.name)}, from the next round. ${describeContest(c, g.symbol)}`,
    removed: (c) => `The contest ${quoted(c.name)} ends after its current round.`,
    changed: (c, o) => (same({ ...o, name: '' }, { ...c, name: '' }) ? [`The contest ${quoted(o.name)} is now called ${quoted(c.name)}.`] : [`The contest ${quoted(c.name)} changes from its next round. ${describeContest(c, g.symbol)}`]),
  }))
  if (!same(before.treasury.rulePay, after.treasury.rulePay)) out.push(describeRulePay(after.treasury, g.symbol) ?? 'Rules no longer pay coins.')
  out.push(...compare(before.rules, after.rules, {
    added: (r) => `New rule${r.on ? '' : ', still switched off'}: ${describeRule(r, now)}`,
    removed: (r) => `Rule removed: ${describeRule(r, was)}`,
    changed: (r, o) => (same({ ...o, on: r.on }, r) ? [`Rule switched ${r.on ? 'on' : 'off'}: ${describeRule(r, now)}`] : [`Rule changed: ${describeRule(r, now)}`]),
  }))
  out.push(...compare(before.tiers, after.tiers, {
    added: (t) => `New tier. ${describeTier(t, now)}`,
    removed: (t) => `The tier ${t.name} is gone.`,
    changed: (t, o) => (same({ ...o, name: '' }, { ...t, name: '' }) ? [`The tier ${o.name} is now called ${t.name}.`] : [`Tier changed. ${describeTier(t, now)}`]),
  }))
  // The wallets of a hand-picked group are nobody else's business, so only their number is ever said.
  const group = (x: Group) => `${x.name}: ${lower(describeGroup(x, now))}. They get ${describePerks(x.perks, now)}.`
  out.push(...compare(before.groups, after.groups, {
    added: (x) => `New group. ${group(x)}`,
    removed: (x) => `The group ${x.name} is gone.`,
    changed: (x) => [`Group changed. ${group(x)}`],
  }))
  out.push(...compare(before.items, after.items, {
    added: (i) => `New in the shop: ${i.name}, for ${describeItem(i, now)}`,
    removed: (i) => `${i.name} is no longer in the shop.`,
    changed: (i, o) => {
      const [a, b] = [describeItem(o, was), describeItem(i, now)]
      return a !== b || o.effect.value !== i.effect.value ? [`${o.name === i.name ? i.name : `${o.name} is now called ${i.name} and`} costs ${b}`] : o.name !== i.name ? [`${o.name} is now called ${i.name}.`] : [`${i.name} has a new description.`]
    },
  }))
  return out
}

const CLOCK = { dawn: 'dawn', day: 'daytime', dusk: 'dusk', night: 'night' } as const

/** Wishes and the "never" list are notes to the AI, so players only hear that they changed. */
export function diffSettings(before: Settings, after: Settings, dials: DialView[]): string[] {
  const out: string[] = []
  for (const d of dials) {
    const [a, b] = [before.dials[d.key] ?? d.start, after.dials[d.key] ?? d.start]
    if (a !== b) out.push(`${d.label} is now ${num(b)}, ${b === d.start ? 'as the game had it at first' : `it was ${num(a)}`}.`)
  }
  if (before.look.time !== after.look.time) out.push(after.look.time ? `It is always ${CLOCK[after.look.time]} in the game now.` : 'The time of day is up to the game again.')
  if (before.look.weather !== after.look.weather) out.push(after.look.weather ? `The weather is always ${after.look.weather === 'embers' ? 'flying embers' : after.look.weather} now.` : 'The weather is up to the game again.')
  if (before.minutes !== after.minutes) out.push(after.minutes ? `A run ends after ${after.minutes} minutes now.` : 'A run has no time limit any more.')
  if (before.news !== after.news) out.push(after.news ? `News from the creator: ${after.news}` : 'The creator took the news down.')
  for (const m of MILESTONES) if ((before.wishes[m.id] ?? '') !== (after.wishes[m.id] ?? '')) out.push(after.wishes[m.id] ? `The AI has a new wish from the creator for the step “${m.name}”.` : `The wish for the step “${m.name}” is gone.`)
  if (before.never !== after.never) out.push(after.never ? 'The creator changed the list of things the AI must never build.' : 'The list of things the AI must never build is empty now.')
  return out
}
