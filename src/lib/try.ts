import { gamePlayer, gameRule } from './bridge'
import { describeLimit, describeWhen } from './rules'
import type { RoomWayView } from './rooms'
import type { GamePlayer, Item, Moment, PlaySettings, Rule, Tier } from './types'
import type { Starter } from './server/starters'

// The practice coins of /try/<kind>. They show what a coin does inside a game: a shop, holder tiers and something to
// earn. They are only numbers in this one tab: worth nothing, never saved, and nobody can buy or sell them.

/** Stands wherever a game shows its ticker, so every price in it says what it is. Longer than any real ticker reads: games cut at 12. */
export const PRACTICE = 'PRACTICE'

export interface TryGame extends Starter {
  /** Where the game's frame starts. */
  src: string
  /** The game's own background colour. */
  behind: string
  items: Item[]
  tiers: Tier[]
  moments: Moment[]
  /** What earns practice coins in it. */
  rules: Rule[]
  /** The number of this build, as in the facts of a room. See tryRoomFrame() in try-rooms.ts. */
  version: number
  /** The ways to play it with others, the first one for whoever does not choose. null: only alone, because it has none or nobody can be connected right now. */
  together: RoomWayView[] | null
  /** The game's own line about the first of them, from its manifest: "Up to 8 drivers in one race." null: there is none. */
  meet: string | null
  /** How its creator has set the game. Only for a version of a real coin. */
  setup?: PlaySettings
}

/** What most people reach in their first minute or two, the best one first. Every game names its own moments. */
const SOON = [/^(?:wave|court|camp|lap|tray|goal|round|level|floor|hole|puzzle|night|day|position|house)-(?:cleared|reached|finished|beaten|done|won|taken)$/, /^(?:ore|goal)$/, /^(?:enemy|creature|foe)(?:-beaten)?$/, /^animal-taken$/]

/**
 * The coin rule we would suggest for this game, made for a short visit: for something early instead of the final boss,
 * and three times a run instead of once a day. Somebody who never earns anything here has not seen what a coin does.
 */
export const suggestedRules = (rules: Rule[], moments: Moment[] = []): Rule[] => {
  const soon = SOON.flatMap((re) => moments.filter((m) => re.test(m.key)))[0]
  return rules.filter((r) => r.then.some((t) => t.do === 'coins')).slice(0, 1).map((r): Rule => (soon
    ? { ...r, when: { on: 'moment', key: soon.key, nth: 1 }, limit: { times: 3, per: 'run' } }
    : { ...r, when: { on: 'seconds', seconds: 60 }, limit: { times: 1, per: 'run' } }))
}

const paid = (r: Rule) => r.then.reduce((n, t) => n + (t.do === 'coins' ? t.coins : 0), 0)

/** "When a wave is cleared, you get 5,000 PRACTICE" */
export const earnWhen = (r: Rule, moments: Moment[]) =>
  `${describeWhen(r.when, { symbol: PRACTICE, economy: { items: [], tiers: [], groups: [] }, moments })}, you get ${paid(r).toLocaleString('en-US')} ${PRACTICE}`
/** The same with ", up to 3 times a run." */
export const earnLine = (r: Rule, moments: Moment[]) => `${earnWhen(r, moments)}, ${describeLimit(r)}.`

export interface Purse { balance: number; inventory: Record<string, number> }

/** The highest tier this many coins reach. The same as for a real coin, so spending can cost a tier here too. */
export const tierOf = (tiers: Tier[], balance: number): Tier => tiers.findLast((t) => t.minHold <= balance) ?? tiers[0]!

const TO_SPEND = 1_000_000
/** Enough to be in this tier with something to spend, and never so much that it is the next one. */
export function fillFor(tiers: Tier[], id: string): number {
  const at = Math.max(tiers.findIndex((t) => t.id === id), 0), next = tiers[at + 1]
  return Math.min(tiers[at]!.minHold + TO_SPEND, next ? Math.floor(next.minHold * 0.8) : Infinity)
}

/** The first tier above "Everyone", so that a visitor sees one from the start. */
export const firstPurse = (tiers: Tier[]): Purse => ({ balance: fillFor(tiers, (tiers[1] ?? tiers[0]!).id), inventory: {} })

export const playerOf = (p: Purse, tiers: Tier[]): GamePlayer => gamePlayer({ balance: p.balance, tier: tierOf(tiers, p.balance), groups: [], badges: [], inventory: p.inventory })

/** The price the game shows, see price() in the engine's coin.ts. */
export const priceFor = (item: Item, tier: Tier) => Math.max(1, Math.ceil((item.price * (100 - tier.perks.discount)) / 100))

/** What buying it does, or a sentence about why it does not. */
export function buy(p: Purse, id: string, { items, tiers }: Pick<TryGame, 'items' | 'tiers'>): { purse: Purse } | { no: string } {
  const item = items.find((i) => i.id === id)
  if (!item) return { no: 'That item is not in this shop.' }
  const has = p.inventory[id] ?? 0
  if (has && item.kind !== 'consumable') return { no: `You already have ${item.name}.` }
  const price = priceFor(item, tierOf(tiers, p.balance))
  if (price > p.balance) return { no: `That takes ${price.toLocaleString('en-US')} ${PRACTICE}. Press "Get more ${PRACTICE}" to fill up. It costs nothing.` }
  return { purse: { balance: p.balance - price, inventory: { ...p.inventory, [id]: has + 1 } } }
}

/** One consumable was used in a run. */
export function use(p: Purse, id: string, items: Item[]): Purse {
  const has = p.inventory[id] ?? 0
  return has && items.find((i) => i.id === id)?.kind === 'consumable' ? { ...p, inventory: { ...p.inventory, [id]: has - 1 } } : p
}

/** What a rule pays the times-th time it comes true in a run. */
export function earned(rules: Rule[], ruleId: string, times: number): number {
  const r = rules.find((x) => x.id === ruleId)
  return r && times <= r.limit.times ? paid(r) : 0
}

export const gameRules = (rules: Rule[]) => rules.map((r) => gameRule(r))
