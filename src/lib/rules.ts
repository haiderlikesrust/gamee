import {
  economySchema, EFFECTS, KEPT_ACTIONS, MILESTONES, POT_IDS, UNLOCKS,
  type Buyback, type BuybackSaid, type Contest, type ContestView, type DialView, type Economy, type EffectKey, type Group, type Item, type Moment, type Perks, type Plugins, type PotId, type Rule, type Settings, type Tier, type Then, type Treasury, type When, type Without,
} from './types'
import { formatsOf, linesOf, type MatchFormat, type MatchSettings, type Plays } from './match'
import { COUNTS, KIND_NAMES, waysOf, type Counts, type ManifestRoom, type MatchPrize, type RoomKind, type Together } from './rooms'
import { HOLD } from './fair'
import { likeTrades } from './split'
import { byCalendar, everyText, isShort, KEPT_A_DAY, lasting as span, LONG_EVENT, lengthOf, limitWindow, paidAtOnce, payHours, POT_A_DAY, SHORT, winnersAnHour } from './limits'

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
export const COIN_RULES_A_DAY = KEPT_A_DAY
/** A run has to last this long before a rule in it can pay coins. */
export const COIN_RUN_SECONDS = 30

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
    fees: { prizes: 0, events: 100, build: 0, burn: 0 }, shop: { prizes: 0, events: 100, burn: 0 }, contests: [], own: true,
  }),
  plan('mix', 'A bit of everything', 'Prizes every week, a saving for events, some money for the AI, and some coins taken out of the supply for good.', {
    fees: { prizes: 40, events: 20, build: 30, burn: 10 }, shop: { prizes: 50, events: 20, burn: 30 },
    contests: [contest({ id: 'week', name: 'Best of the week', every: 'week', share: 25, winners: 20 })],
  }),
]

/** What the treasury does when nobody has decided anything: half for the players, half for buybacks. */
const BY_ITSELF = { prizes: 50, burn: 50 } as const
const saved = (t: Treasury) => ({ fees: t.fees.events === 100, shop: t.shop.events === 100 })
/** The creator's own contests, and those of the description that are not among them, as far as the limits allow. */
const withAsked = (mine: Contest[], asked: readonly Contest[]) => asked.reduce<Contest[]>((all, c, i) => {
  const next = [...all, { ...c, id: `said-${i + 1}` }]
  return all.some((x) => lengthOf(x) === lengthOf(c)) || next.length > 4 || winnersAnHour(next) > SHORT.winnersAnHour ? all : next
}, mine)
/** Nobody has said where the money goes. "Save all of it" is a decision too, and then own is set. */
export const undecided = (t: Treasury) => !t.own && saved(t).fees
/**
 * A new game never starts with a treasury that does nothing. What the creator has decided stays, and the rest runs by itself:
 * half buys coins back, and half goes to whatever prizes there are. Without any, the best players of every day get them.
 * said: what the description says about buybacks. asked: the contests it asks for. The creator wrote it, so it counts like this until they change it.
 */
export function runsByItself(e: Economy, planned = false, said?: Pick<BuybackSaid, 'percent' | 'buybacks' | 'rule'> | null, asked: readonly Contest[] = []): Economy {
  const t = e.treasury, open = { fees: undecided(t), shop: !t.own && saved(t).shop }
  if (!open.fees && !open.shop) return e
  let { fees, contests } = t, { rules } = e, { buybacks } = t
  if (open.fees) {
    const burn = said?.percent ?? BY_ITSELF.burn, rest = 100 - burn
    if (rest) contests = withAsked(contests, asked)
    const pays = contests.length > 0 || !!t.matchPrize || e.rules.some((r) => r.on && r.then.some((x) => x.do === 'coins'))
    if (!pays && !planned && rest) contests = [economySchema.shape.treasury.shape.contests.element.parse(contest({ id: 'day', name: 'Best of the day', every: 'day', share: 10 }))]
    const events = !planned ? 0 : pays ? Math.round(rest * 0.4) : rest
    fees = { build: 0, burn, prizes: rest - events, events }
    if (said) {
      const mine = buybacks ?? [], more = said.buybacks.filter((b) => !mine.some((x) => x.on === b.on)).map((b) => ({ ...b, id: `said-${b.on}` }))
      if (more.length) buybacks = [...mine, ...more].slice(0, 4)
      if (said.rule && rules.length < 20 && !rules.some((r) => sameRule(r, said.rule!))) rules = [said.rule, ...rules]
    }
  }
  return { ...e, rules, treasury: { ...t, fees, shop: open.shop ? likeTrades(fees) : t.shop, contests, ...(buybacks && { buybacks }) } }
}
/** The same thing at the same moment. Its number and its limit do not matter. */
export const sameRule = (a: Rule, b: Rule) => JSON.stringify([a.when, a.then]) === JSON.stringify([b.when, b.then])

// ---- Buybacks -------------------------------------------------------------------

const BOUGHT_ON: Record<Exclude<Buyback['on'], 'minutes'>, (n: string, one: boolean, symbol: string) => string> = {
  volume: (n) => `every $${n} traded`, cap: (n) => `every time the market cap has grown by another $${n}`,
  runs: (n, one) => (one ? 'after every run' : `every ${n} runs`), matches: (n, one) => (one ? 'after every match' : `every ${n} matches`),
  players: (n, one) => (one ? 'with every new player' : `every ${n} new players`), spent: (n, _, symbol) => `every ${n} ${symbol} spent in the shop`,
}
/** "every hour", "every $500 traded". */
export const buybackWhen = (b: Pick<Buyback, 'on' | 'every'>, symbol: string) => (b.on === 'minutes' ? `every ${span(b.every * 60_000).replace(/^an? /, '')}` : BOUGHT_ON[b.on](num(b.every), b.every === 1, symbol))
const usedPart = (share: number) => (share === 100 ? 'all of the buyback money' : `${share}% of the buyback money`)
/** "Every hour, all of the buyback money buys GOW, which is then burned." */
export const describeBuyback = (b: Pick<Buyback, 'on' | 'every' | 'share'>, symbol: string) => `${upper(buybackWhen(b, symbol))}, ${usedPart(b.share)} buys ${symbol}, which is then burned.`
export const buybackRules = (e: Pick<Economy, 'rules'>) => e.rules.filter((r) => r.on && r.then.some((t) => t.do === 'buyback'))
export const buybackAlone = (symbol: string) => `Buybacks run by themselves: every hour, what has come in for them buys ${symbol}, which is then burned.`
/** How the money for buybacks is used, in sentences. Empty when nothing is set aside and nothing asks for it. */
export function describeBuybacks(e: Pick<Economy, 'treasury' | 'rules'>, symbol: string): string[] {
  const { fees, shop, buybacks = [] } = e.treasury, money = fees.burn > 0 || shop.burn > 0
  if (buybacks.length) return buybacks.map((b) => describeBuyback(b, symbol))
  return !money || buybackRules(e).length ? [] : [buybackAlone(symbol)]
}
/** "28 of 100 matches", "in about 20 minutes". done: how much of every has happened. enough: there is money for it now. */
export function buybackLeft({ on, every, done, enough }: { on: Buyback['on'] | 'rule'; every: number; done: number; enough: boolean }, symbol: string): string {
  if (done >= every) return enough ? 'In a few minutes' : 'Waiting until there is enough money for a buyback'
  if (on === 'minutes') return `In about ${span(Math.max(Math.ceil(every - done), 1) * 60_000)}`
  const far = `${on === 'volume' || on === 'cap' ? '$' : ''}${num(Math.floor(done))} of ${on === 'volume' || on === 'cap' ? '$' : ''}${num(every)}`
  return `${far} ${{ volume: 'traded', cap: 'more market cap', runs: 'runs', matches: 'matches', players: 'new players', spent: `${symbol} spent`, rule: 'times' }[on]}`
}
/** Somebody asks for buybacks and gives them no money. */
export const buybackLacks = (e: Pick<Economy, 'treasury' | 'rules'>) => e.treasury.fees.burn === 0 && e.treasury.shop.burn === 0 && (!!e.treasury.buybacks?.length || buybackRules(e).length > 0)
/** Whatever number a creator picks. */
export const BUYBACK_RULE = 'At most one buyback every 10 minutes, and never so big that buying right before it and selling right after it pays off. What is left waits for the next one.'

// ---- Small words ---------------------------------------------------------------

/** What the sentences need to know about a game. A GameDetail fits. */
export interface Terms { symbol: string; economy: Pick<Economy, 'items' | 'tiers' | 'groups'>; moments: Moment[]; /** What a rule cannot change in this game. */ without?: readonly Without[] }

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

/** "When a boss is beaten". With a limit of once a run, "every 5th time in a run" is the 5th time. */
export function describeWhen(w: When, g: Terms, limit?: Rule['limit']): string {
  switch (w.on) {
    case 'moment': {
      const label = said(g.moments.find((m) => m.key === w.key)?.label ?? w.key.replaceAll('-', ' '))
      return w.nth > 1 ? `${limit?.per === 'run' && limit.times === 1 ? 'The' : 'Every'} ${ordinal(w.nth)} time in a run that ${label}` : `When ${label}`
    }
    case 'start': return 'When a run starts'
    case 'end': return 'When a run ends'
    case 'won': return w.first === 1 ? 'When somebody wins a match against others' : `When somebody comes in among the first ${w.first === 2 ? 'two' : 'three'} of a match against others`
    case 'score': return `When a run reaches ${many(w.points, 'point')}`
    case 'seconds': return `When a run has lasted ${lasting(w.seconds)}`
    case 'streak': return `When somebody has played ${w.days} days in a row`
    case 'buy': return `When somebody buys ${w.item ? itemName(g.economy.items, w.item) : 'something in the shop'}`
    case 'pack': return 'When somebody opens a card pack'
    case 'words': {
      const text = said(w.text).replace(/^(?:when|whenever|if|every time|each time)\s+/i, '')
      // "For every cleared line" and "for a perfect dance", but "when every lamp is lit" and "when a ghost dies".
      const part = text.replace(/\s(?:with|without|under|over|of|in|for|from)\s.*$/i, '')
      const thing = /^(?:every|each|cada|chaque|jede[rsn]?|ogni|har)\s(?!\d+\s(?:second|minute|hour))/i.test(text) ? !/\s(?:is|are|was|were|gets?|goes|dies|falls)(?:\s|$)/i.test(text) : /^an?(?:\s[a-z]+){1,3}$/i.test(part) && !/(?<!s)s$|\s(?:is|are|was)\s|ed$|\s[a-z]+(?<!s)s\s/i.test(part)
      return `${thing ? 'For' : 'When'} ${text}`
    }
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
    case 'buyback': return { get: false, text: `${t.each > 1 ? `every ${ordinal(t.each)} time, all players together, ` : ''}${usedPart(t.share)} buys ${g.symbol}, which is then burned` }
    case 'pack': return get('an offer to open a card pack')
    case 'say': return { get: false, text: `the game says ${quoted(t.text)}` }
    case 'look': return { get: false, text: listed([...(t.time ? [SKY[t.time]] : []), ...(t.weather ? [AIR[t.weather]] : [])]) || 'nothing changes' }
    case 'words': return { get: false, text: said(t.text) }
  }
}

/** Why something means nothing in a game, in the words of the pages. */
export const NOT_IN_GAME: Record<Without, string> = {
  time: 'This game has no time of day.', weather: 'This game has no weather.',
  life: 'Players have no lives in this game.', heal: 'Players have no health in this game.',
  damage: 'Damage means nothing in this game.', speed: 'Nothing gets faster in this game.',
}
/** The part of a "then" that this game does not have. Null when it works. */
export function notInGame(t: Then, without: readonly Without[] = []): Without | null {
  const parts: string[] = t.do === 'look' ? [...(t.time ? ['time'] : []), ...(t.weather ? ['weather'] : [])] : [t.do === 'boost' ? t.what : t.do]
  return without.find((w) => parts.includes(w)) ?? null
}
/** The first such part of a whole rule. */
export const ruleNotInGame = (r: Pick<Rule, 'then'>, without?: readonly Without[]): Without | null => r.then.map((t) => notInGame(t, without)).find((w) => w !== null) ?? null

/** "once a day". Empty when it goes without saying. */
export function describeLimit(r: Pick<Rule, 'limit' | 'when'> & Partial<Pick<Rule, 'then'>>): string {
  const { times, per } = r.limit
  const window = limitWindow(r.limit)
  if (window) {
    // Not "once a day": that begins anew at midnight.
    const stretch = window === 86_400_000 ? '24 hours' : span(window), one = /^an? /.test(stretch)
    const often = times === 1 ? (one ? `once ${stretch}` : `once every ${stretch}`) : `up to ${times} times ${one ? stretch : `in ${stretch}`}`
    // Otherwise "once an hour" would promise 24 a day.
    return r.then?.some((t) => (KEPT_ACTIONS as readonly string[]).includes(t.do)) ? `${often} and ${KEPT_A_DAY} times a day at most` : often
  }
  if (per === 'run' && ['start', 'end', 'won', 'streak', 'buy', 'pack'].includes(r.when.on)) return ''
  if (per === 'ever') return times === 1 ? 'only once' : `up to ${times} times in all`
  return times === 1 ? `once a ${per}` : `up to ${times} times a ${per}`
}

/** "14 January, 15:00 UTC", or just the day when it is midnight. */
const moment = (ts: number) => {
  const d = new Date(ts), day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  return ts % 86_400_000 === 0 ? day : `${day}, ${d.toISOString().slice(11, 16)} UTC`
}
/** "In the first hour after the launch". Null when a rule is always open. */
export const describeTime = ({ time }: Pick<Rule, 'time'>): string | null =>
  listed([...(time?.first ? [`in the first ${span(time.first * 60_000).replace(/^an? /, '')} after the launch`] : []), ...(time?.until ? [`until ${moment(time.until)}`] : [])]) || null

// ---- Playing together ---------------------------------------------------------------

const WHERE = { alone: 'alone', team: 'as a team', versus: 'against others' } as const
/** Which runs count, as the end of a sentence: "as a team", "with others". Empty: nothing is limited. */
export function whereWords(counts: readonly Counts[] | undefined): string {
  if (!counts || counts.length === COUNTS.length) return ''
  return counts.length === 2 && !counts.includes('alone') ? 'with others' : counts.map((c) => WHERE[c]).join(' or ')
}
/** Which matches or runs a contest counts, and how its prize is divided. together: people can play this game together. */
function describeCounts(counts: readonly Counts[] | undefined, together: boolean): string[] {
  const lists = 'have a list each, and the prize is divided by how many people played each way.'
  if (!counts || counts.length === COUNTS.length) return together ? [`Runs alone and matches with others ${lists}`] : []
  if (counts.length === 1) return [{ alone: 'Only runs alone count.', team: 'Only matches as a team count. A team shares its prize equally.', versus: 'Only matches against others count.' }[counts[0]!]]
  return counts.includes('alone') ? [`Runs alone and matches ${counts.includes('team') ? 'as a team' : 'against others'} ${lists}`] : [`Only matches with others count. Matches as a team and against each other ${lists}`]
}

/** What the winner of a match gets, in full. */
export const describeMatchPrize = (p: MatchPrize, symbol: string) =>
  `Whoever wins a match against others gets up to ${num(p.share)}% of the prize pot. That is for a match with 8 people who can win. With fewer people it is less.${p.places && p.places.length > 1 ? ` The first ${p.places.length === 2 ? 'two' : 'three'} places share it: ${listed(p.places.map((n) => `${n}%`))}.` : ''} To win it, a player must hold ${num(p.minHold)} ${symbol}.`

/** "Up to 8 people can play against each other, last one standing." rooms: what the game can do right now. */
export function describeTogether(t: Together | undefined, rooms: readonly ManifestRoom[]): string {
  if (!t || t.way === 'alone') return 'The game is for one player.'
  const { ways, waits } = waysOf(t, rooms, 'works')
  const how = (w: { way: 'team' | 'versus'; as: RoomKind | null }) => (w.way === 'team' ? 'as a team' : `against each other${w.as ? `, ${lower(KIND_NAMES[w.as])}` : ''}`)
  const parts = ways.map((w) => `Up to ${w.most} people can play ${w.way === 'team' ? 'together as a team' : how(w)}.`)
  return [...parts, ...waits.map((w) => `Playing ${how(w)} waits until the game can do it.`)].join(' ')
}

/** "When a boss is beaten, Veterans get up to 500 MOSS, once a day." */
export function describeRule(r: Rule, g: Terms): string {
  // Not "everyone gets": that would read as if all players were paid when one of them beats the boss.
  const all = !r.who.tier && !r.who.group, who = all ? 'the player' : describeWho(r.who, g)
  const does = r.then.map((t) => describeThen(t, g))
  const gets = does.filter((d) => d.get).map((d) => d.text)
  const rest = does.filter((d) => !d.get).map((d) => d.text)
  const happens = [...(gets.length ? [`${who} ${all ? 'gets' : 'get'} ${listed(gets)}`] : []), ...rest]
  const limit = describeLimit(r)
  // The winner of a match is known by itself, so nothing more is said there.
  const time = describeTime(r), when = describeWhen(r.when, g, r.limit), where = r.when.on === 'won' ? '' : whereWords(r.counts), only = where && ` Only ${where}.`
  // A count of all players together is the beginning of the sentence, or nobody knows whose hundredth time it is.
  const [first] = r.then, begin = time ? `${upper(time)}, every` : 'Every'
  if (r.then.length === 1 && first!.do === 'buyback' && first!.each > 1 && when.startsWith('When '))
    return `${begin} ${num(first!.each)} times ${when.slice(5)}, counted over ${all ? 'all players' : who}, ${usedPart(first!.share)} buys ${g.symbol}, which is then burned.${limit ? ` Each player counts ${limit}.` : ''}${only}`
  return `${time ? `${upper(time)}, ${when.charAt(0).toLowerCase()}${when.slice(1)}` : when}, ${gets.length || all ? '' : `for ${who}, `}${listed(happens)}${limit ? `, ${limit}` : ''}.${only}`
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
    case 'holds': return `Players who hold ${num(w.coins)} coins of ${w.name ?? w.game.split('-').map(upper).join(' ')}`
    case 'wallets': return `${many(picked ?? w.wallets.length, 'player')} picked by the creator`
  }
}

export function describeItem(i: Item, g: Terms): string {
  const e = EFFECTS[i.effect.key as EffectKey]
  const more = listed([
    ...(i.stock ? [`${num(i.stock)} in all`] : []),
    ...(i.from ? [`from ${moment(i.from)}`] : []),
    ...(i.until ? [`until ${moment(i.until)}`] : []),
    ...(i.tier ? [`only for ${describeWho({ tier: i.tier }, g)}`] : []),
  ])
  return `${i.usd ? `$${i.usd.toFixed(2)} in ${g.symbol}` : `${num(i.price)} ${g.symbol}`}${more ? `, ${more}` : ''}. ${e ? `${e.label}${i.kind === 'consumable' ? ' for one run' : ''}.` : ''}`.trim()
}

// ---- The treasury -------------------------------------------------------------------

const GOES: Record<PotId, string> = {
  prizes: 'to prizes', events: 'into the savings for events', build: 'to the AI that builds the game', burn: 'into buybacks, which take coins out of the supply for good',
}

/** "70% of the treasury’s fees go to prizes and 30% into the savings for events." Only the treasury’s part of a fee is divided like this, never all of it. */
export function describeSplit(parts: Partial<Record<PotId, number>>, of: 'fees' | 'shop'): string {
  const from = of === 'fees' ? 'the treasury’s fees' : 'the coins from the shop'
  const to = POT_IDS.filter((p) => parts[p]).sort((a, b) => parts[b]! - parts[a]!)
  if (to.length === 1) return `All of ${from} go ${GOES[to[0]!]}.`
  return `${to.map((p, i) => `${parts[p]}% ${i ? '' : `of ${from} go `}${GOES[p]}`).reduce((a, b, i) => `${a}${i === to.length - 1 ? ' and ' : ', '}${b}`)}.`
}

/** The rules of a contest or an event in a few sentences. Its name is not in them. */
export function describeContest(c: Omit<Contest, 'every' | 'id'> & { every: ContestView['every']; /** Of an event: its times, or how many minutes it lasts. */ startsAt?: number; endsAt?: number; lasts?: number }, symbol: string, together = false): string {
  const rhythm = c.every === 'event' ? null : { every: c.every, step: c.step }
  const when = rhythm ? upper(everyText(rhythm)) : ''
  // "Sits out the next day" is clear. "The next 30 minutes" would be wrong after a round that nobody was counted in.
  const [round, short] = [rhythm && lengthOf(rhythm) === 86_400_000 ? 'day' : rhythm && lengthOf(rhythm) === 604_800_000 ? 'week' : c.every === 'event' ? 'day' : 'round', rhythm !== null && isShort(rhythm)]
  const pot = `${num(c.share)}% of the ${c.every === 'event' ? 'event' : 'prize'} pot`
  const who = c.winners === 1 ? `the best player gets ${pot}` : `the ${c.winners} best players share ${pot}`
  return [
    `${when ? `${when} ${who}` : upper(who)}.`,
    c.measure === 'beaten' ? 'Every other player somebody beats in a match is one point. The same person counts once a day.' : c.measure === 'total' ? 'All runs of a player are added up.' : 'The best run of each player counts.',
    ...(c.measure === 'beaten' ? [] : describeCounts(c.counts, together)),
    ...(c.winners === 1 ? [] : [{ ladder: 'First place gets the most.', steep: 'Every place gets half of the one above.', even: 'Everybody gets the same.' }[c.split]]),
    c.boosts ? 'Score boosts from tiers, groups and items count, but never those of wallets the creator picked by hand.' : 'Score boosts from tiers, groups and items do not count.',
    ...(c.minScore ? [`Only a score of ${num(c.minScore)} or more can win.`] : []),
    ...(c.minHold ? [`Winners must hold ${num(c.minHold)} ${symbol}.`] : []),
    ...(c.holdCap ? [CAP_RULE] : []),
    ...(c.sitOut ? [`A winner sits out the next ${c.sitOut === 1 ? '' : `${c.sitOut} `}${round}${c.sitOut === 1 ? '' : 's'}.`] : []),
    ...(short ? [SHORT_RULE, PASSES_ON] : []),
    ...(c.every === 'event' && (c.lasts !== undefined ? c.lasts * 60_000 : (c.endsAt ?? Infinity) - (c.startsAt ?? 0)) < LONG_EVENT ? [`With fewer than ${SHORT.players} players who could win, the prize goes back into the savings for events.`] : []),
  ].join(' ')
}

/** What a creator can switch on for a contest or an event. ContestView.holdLine says it with the numbers of the moment. */
export const CAP_RULE = `A prize is at most ${HOLD.times} times what the winner holds.`
/** What keeps many short rounds from emptying a treasury, in one sentence. */
export const SHORT_RULE = `All contests shorter than a day together pay ${SHORT.aDay}% of the prize pot in 24 hours at most.`
export const PASSES_ON = `With fewer than ${SHORT.players} players, or too little for every winner, a round passes its prize on to the next one.`
/** For everything a game pays, whatever its creator sets up. */
export const POT_RULE = `Contests and rules never pay more than ${POT_A_DAY}% of the prize pot in 24 hours, and events never more than ${POT_A_DAY}% of their savings.`

/** For the creator: how fast a short contest uses up what can be paid in 24 hours. Null for contests of a day and longer. */
export function describePace(c: Pick<Contest, 'every' | 'step' | 'share'>): string | null {
  if (!isShort(c)) return null
  const [length, rounds] = [lengthOf(c), Math.floor(86_400_000 / lengthOf(c))]
  // Every round pays its share of what is left, so the pot has given x% after log(1 - x) / log(1 - share) rounds.
  const full = Math.ceil(Math.log(1 - SHORT.aDay / 100) / Math.log(1 - c.share / 100))
  return full >= rounds ? `${num(rounds)} rounds a day. The limit of ${SHORT.aDay}% in 24 hours is not reached at ${num(c.share)}% a round.`
    : `${num(rounds)} rounds a day. At ${num(c.share)}% a round, the limit of ${SHORT.aDay}% in 24 hours is reached after about ${full} rounds, which is ${span(Math.round((full * length) / 600_000) * 600_000)}. After that a round pays from what comes in new.`
}

/** When a contest that is saved now starts. */
export const startsText = (c: Pick<Contest, 'every' | 'step'>) => (byCalendar(c) ? (lengthOf(c) % 604_800_000 === 0 ? 'It starts next Monday at 00:00 UTC.' : 'It starts at 00:00 UTC.') : 'It starts as soon as it is saved.')

/** What a player should know about the prize of a round of minutes or hours that is running. passed: rounds in a row that passed theirs on. */
export function describePrize(state: 'pays' | 'limit' | 'little', passed: number, held: 'short' | 'pot' | null = null): string | null {
  const limit = held === 'pot' ? `All contests and rules together pay ${POT_A_DAY}% of the prize pot in 24 hours at most` : `Short contests pay ${SHORT.aDay}% of the prize pot in 24 hours at most`
  if (state === 'limit') return `${limit}, and that is used up. What comes in now fills the next prizes.`
  if (state === 'little') return 'The prize pot is still small. Rounds pass their prize on until it is worth sending.'
  if (held) return `${limit}. This round gets what is left of that.`
  return passed ? `${passed === 1 ? 'The last round' : `The last ${passed} rounds`} passed the prize on, so this one is bigger.` : null
}

/** What all coin rules together may pay. Null when nothing is paid. */
export function describeRulePay(t: Treasury, symbol: string): string | null {
  if (!t.rulePay.share) return null
  const hours = payHours(t.rulePay)
  const most = hours === 24 ? `Rules pay ${num(t.rulePay.share)}% of the prize pot a day at most, over all players.`
    : `Coins from rules are paid ${everyText({ every: 'hour', step: hours })}, ${num(t.rulePay.share)}% of the prize pot in 24 hours at most, over all players, and ${num(paidAtOnce(t.rulePay))}% at one time.`
  return `${most} If they add up to more, everybody gets the same fraction. ${t.rulePay.minHold ? `A player must hold ${num(t.rulePay.minHold)} ${symbol}.` : 'No holding is needed.'}`
}

/** What becomes different about it. ends: when the payment ends that runs now. It keeps its plan, only a higher holding and the end of all of it count at once. */
function diffRulePay(before: Treasury, after: Treasury, symbol: string, ends?: number): string[] {
  const [a, b] = [before.rulePay, after.rulePay], line = describeRulePay(after, symbol)
  if (same(a, b)) return []
  if (!line) return ['Rules no longer pay coins.']
  if (ends === undefined) return [line]
  const later = a.share !== b.share || payHours(a) !== payHours(b) || b.minHold < a.minHold
  return [
    ...(b.minHold > a.minHold ? [`To be paid by rules, a player must hold ${num(b.minHold)} ${symbol} from now on.`] : []),
    ...(later ? [`From the next payment, at ${new Date(ends).toISOString().slice(11, 16)} UTC: ${line}`] : []),
  ]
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

/** Every difference between two economies as a sentence. The texts may name things that are gone, so both sides are needed. payEnds: when the payment of coins from rules ends that runs now. */
export function diffEconomy(before: Economy, after: Economy, g: Pick<Terms, 'symbol' | 'moments'> & { payEnds?: number; /** People can play this game together. */ together?: boolean }): string[] {
  const was: Terms = { ...g, economy: before }
  const now: Terms = { ...g, economy: after }
  const out: string[] = []
  if (!same(before.treasury.fees, after.treasury.fees)) out.push(`New plan for what comes in from now on: ${lower(describeSplit(after.treasury.fees, 'fees'))}`)
  if (!same(before.treasury.shop, after.treasury.shop)) out.push(`New plan for what comes in from now on: ${lower(describeSplit(after.treasury.shop, 'shop'))}`)
  out.push(...compare(before.treasury.contests, after.treasury.contests, {
    // One that does not wait for midnight is on as soon as it is saved.
    added: (c) => `New contest, ${quoted(c.name)}, ${byCalendar(c) ? 'from the next round' : 'from now on'}. ${describeContest(c, g.symbol, g.together)}`,
    removed: (c) => `The contest ${quoted(c.name)} ends after its current round.`,
    changed: (c, o) => (same({ ...o, name: '' }, { ...c, name: '' }) ? [`The contest ${quoted(o.name)} is now called ${quoted(c.name)}.`] : [`The contest ${quoted(c.name)} changes from its next round. ${describeContest(c, g.symbol, g.together)}`]),
  }))
  const [had, has] = [before.treasury.matchPrize, after.treasury.matchPrize]
  if (!same(had, has)) out.push(has ? `${had ? 'The prize for winning a match changes from the next match' : 'New, from the next match'}. ${describeMatchPrize(has, g.symbol)}` : 'The winner of a match no longer gets a part of the prize pot.')
  const bought = [before.treasury, after.treasury].map((t) => t.buybacks ?? []) as [Buyback[], Buyback[]]
  out.push(...compare(bought[0], bought[1], {
    added: (b) => `New: ${lower(describeBuyback(b, g.symbol))}`,
    removed: (b) => `No more buybacks ${buybackWhen(b, g.symbol)}.`,
    changed: (b) => [`Buybacks changed: ${lower(describeBuyback(b, g.symbol))}`],
  }))
  if (bought[0].length && !bought[1].length) out.push(...describeBuybacks(after, g.symbol))
  if (buybackLacks(after) && !buybackLacks(before)) out.push('Nothing more is set aside for buybacks. They end when the money that is there is used.')
  out.push(...diffRulePay(before.treasury, after.treasury, g.symbol, g.payEnds))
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

/** What became different about card packs. The names of packs change, so they are left out. */
export function diffPlugins(before: Plugins, after: Plugins): string[] {
  const [a, b] = [before['collector-crypt'], after['collector-crypt']]
  if (!b) return a ? ['Card packs are off.'] : []
  return [
    ...(a ? [] : ['Card packs are on.']),
    ...(b.packs.join() !== (a?.packs ?? []).join() ? [b.packs.length ? 'The creator chose which packs are offered.' : 'The cheapest pack is offered.'] : []),
    ...(!before.jupiter !== !after.jupiter ? [after.jupiter ? 'Players can pay for packs with SOL.' : 'Players need USDC to open a pack.'] : []),
    ...(b.idea.trim() !== (a?.idea ?? '').trim() ? ['The AI has new words from the creator about where packs belong.'] : []),
  ]
}

/** Wishes and the "never" list are notes to the AI, so players only hear that they changed. rooms: how people can play the game together. */
/** The ways to play a creator has shaped, one sentence each: "“Duos”: Sides of 2 (duos), up to 24 people. ..." */
export function describeFormats(m: MatchSettings, made: Plays): string[] {
  const { formats, waits } = formatsOf({ match: m }, made, 'works'), say = (f: MatchFormat) => `“${f.name}”: ${linesOf(f).join(' ')}`
  return [...formats.map((v) => say(v.format)), ...waits.map((f) => `${say(f)} It waits until the game can do it.`)]
}

export function diffSettings(before: Settings, after: Settings, dials: DialView[], made: Plays = { rooms: [] }): string[] {
  const out: string[] = [], { rooms } = made
  const [was, is] = [describeTogether(before.together, rooms), describeTogether(after.together, rooms)]
  if (before.match || after.match) {
    const [old, now] = [before, after].map((s) => (s.match ? describeFormats(s.match, made) : [])) as [string[], string[]]
    out.push(...now.filter((x) => !old.includes(x)).map((x) => `New way to play from the next match, ${x}`))
    const gone = (before.match?.formats ?? []).filter((f) => !after.match?.formats.some((x) => x.id === f.id)).map((f) => `“${f.name}”`)
    if (gone.length) out.push(`${gone.join(', ')} cannot be played any more.`)
    if (!after.match) out.push(after.together && after.together.way !== 'alone' ? `From the next match: ${lower(is)}` : 'The game is for one player again.')
  } else if (was !== is) out.push(after.together && after.together.way !== 'alone' ? `From the next match: ${lower(is)}` : 'The game is for one player again.')
  if (before.chat !== after.chat && after.together && after.together.way !== 'alone') out.push(after.chat === false ? 'People in a lobby cannot write to each other any more.' : 'People in a lobby can write to each other now.')
  for (const d of dials) {
    const [a, b] = [before.dials[d.key] ?? d.start, after.dials[d.key] ?? d.start]
    if (a !== b) out.push(`${d.label} is now ${num(b)}, ${b === d.start ? 'as the game had it at first' : `it was ${num(a)}`}.`)
  }
  if (before.look.time !== after.look.time) out.push(after.look.time ? `It is always ${CLOCK[after.look.time]} in the game now.` : 'The time of day is up to the game again.')
  if (before.look.weather !== after.look.weather) out.push(after.look.weather ? `The weather is always ${after.look.weather === 'embers' ? 'flying embers' : after.look.weather} now.` : 'The weather is up to the game again.')
  if (before.minutes !== after.minutes) out.push(after.minutes ? `A run ends after ${after.minutes} minutes now.` : 'A run has no time limit any more.')
  const [had, has] = [before, after].map((s) => ({ on: s.signs?.on !== false, line: s.signs?.line ?? '' })) as [{ on: boolean; line: string }, { on: boolean; line: string }]
  if (had.on !== has.on) out.push(has.on ? 'The coin is on posters, flags and boards in the game.' : 'The coin is not on posters, flags and boards in the game any more.')
  else if (has.on && had.line !== has.line) out.push(has.line ? `The signs in the game say “${has.line}” now.` : 'The line on the signs in the game is gone.')
  if (before.news !== after.news) out.push(after.news ? `News from the creator: ${after.news}` : 'The creator took the news down.')
  for (const m of MILESTONES) if ((before.wishes[m.id] ?? '') !== (after.wishes[m.id] ?? '')) out.push(after.wishes[m.id] ? `The AI has a new wish from the creator for the step “${m.name}”.` : `The wish for the step “${m.name}” is gone.`)
  if ((before.signs?.wish ?? '') !== (after.signs?.wish ?? '')) out.push(after.signs?.wish ? 'The AI has a new wish from the creator for the signs with the coin.' : 'The wish for the signs with the coin is gone.')
  if (before.never !== after.never) out.push(after.never ? 'The creator changed the list of things the AI must never build.' : 'The list of things the AI must never build is empty now.')
  return out
}
