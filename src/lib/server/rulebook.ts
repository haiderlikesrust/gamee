import { gameRule, type GameRule } from '../bridge'
import { COIN_RULES_A_DAY, describeThen, describeWhen, describeWho, listed, type Terms } from '../rules'
import type { Coming, Economy, Rule, RuleHit } from '../types'
import { waitingRules } from './ai/wiring'
import { all, get, run, tx, type GameRow, type RoundRow, type RuleHitRow } from './db'
import { fail } from './http'
import { COIN_UNIT, economyOf, gameById, liveManifest, payoutsOn, utcDay } from './lookup'
import { standingOf, type Standing } from './players'
import { DAY, MINUTE, SECOND } from './rate'
import { openRuleDay, titleOf } from './rounds'

// The rules on the server's side. A game runs in the player's browser and can claim anything, so a report only
// starts something here: the rule, the player, the run and every limit are looked up again, and what was earned
// is given when the run has been accepted. See docs/CREATOR-RULES.md, "Where a rule runs".

/** Coins from rules need a run that was really played, not one that was opened to claim something. */
const LONG_ENOUGH = 30 * SECOND

export const termsOf = (row: GameRow, economy = economyOf(row)): Terms => ({ symbol: row.symbol, economy, moments: liveManifest(row)?.moments ?? [] })

type Kept = RuleHit['given'][number]
const keptBy = (r: Rule, economy: Economy): Kept[] => r.then.flatMap((t): Kept[] =>
  t.do === 'item' ? economy.items.filter((i) => i.id === t.item).map((i) => ({ do: 'item' as const, item: i.id, name: i.name }))
    : t.do === 'badge' || t.do === 'coins' ? [t] : [])

// ---- Which rules a player has ------------------------------------------------------

const isFor = (r: Rule, who: Standing, economy: Economy) =>
  (!r.who.tier || who.balance >= (economy.tiers.find((t) => t.id === r.who.tier)?.minHold ?? Infinity)) && (!r.who.group || who.groups.some((g) => g.id === r.who.group))

/** The creator and the treasury can play, but never get coins. */
const mayEarn = (row: GameRow, wallet: string) => wallet !== row.creator && wallet !== row.treasury

/** How often a rule can still count for this player. Runs that are still going are not in it, because they may not count. */
function leftOf(gameId: string, wallet: string, r: Rule, status = `status IN ('counted','closed')`): number {
  if (r.limit.per === 'run') return r.limit.times
  const { n } = get<{ n: number }>(`SELECT COUNT(*) n FROM rule_hits WHERE game_id = ? AND wallet = ? AND rule_id = ? AND ${status} AND day >= ?`,
    gameId, wallet, r.id, r.limit.per === 'day' ? utcDay(Date.now()) : 0)!
  return Math.max(r.limit.times - n, 0)
}
const HELD = `status <> 'void'`

/** Rules that are switched on, built, and open to this player. */
function openTo(row: GameRow, who: Standing, economy: Economy): Rule[] {
  const waiting = new Set(waitingRules(row, economy, liveManifest(row)))
  return economy.rules.filter((r) => r.on && !waiting.has(r.id) && isFor(r, who, economy))
}

/** What a game is told: the rules that can still count, and how often. */
export function rulesLeft(row: GameRow, wallet: string, who: Standing, economy = economyOf(row)): Record<string, number> {
  const useless = (r: Rule) => r.then.every((t) => t.do === 'coins') && (!mayEarn(row, wallet) || !economy.treasury.rulePay.share || !payoutsOn())
  return Object.fromEntries(openTo(row, who, economy).filter((r) => !useless(r)).map((r) => [r.id, leftOf(row.id, wallet, r)] as const).filter(([, n]) => n > 0))
}

/** open: anybody can have it, so its points are part of the plain score. */
export type RunRule = GameRule & { open: boolean }
/** The rules that can raise the score of a run that starts now. Stored with it, because the creator may change them while it is going. */
export function scoringRules(row: GameRow, wallet: string | null, who: Standing, economy = economyOf(row)): RunRule[] {
  const left = wallet ? rulesLeft(row, wallet, who, economy) : {}
  return openTo(row, who, economy).filter((r) => (!wallet || left[r.id]) && r.then.some((t) => t.do === 'points' || t.do === 'score'))
    .map((r) => ({ ...gameRule(r, left[r.id]), open: !r.who.tier && !r.who.group }))
}

// ---- When a rule comes true ----------------------------------------------------------

const countedCoins = (gameId: string, wallet: string, day: number) =>
  get<{ n: number }>(`SELECT COUNT(*) n FROM rule_hits WHERE game_id = ? AND wallet = ? AND day = ? AND coin <> '0' AND ${HELD}`, gameId, wallet, day)!.n
const TODAY_IS_DONE = `You have had coins from rules ${COIN_RULES_A_DAY} times today. There can be more tomorrow.`

/** Takes coins out that this player cannot have, and says why. */
function withoutBarred(row: GameRow, wallet: string, who: Standing, economy: Economy, kept: Kept[]): { kept: Kept[]; note: string | null } {
  if (!kept.some((k) => k.do === 'coins')) return { kept, note: null }
  const { share, minHold } = economy.treasury.rulePay
  const no = (note: string | null) => ({ kept: kept.filter((k) => k.do !== 'coins'), note })
  if (!share || !payoutsOn()) return no(null)
  if (!mayEarn(row, wallet)) return no('The creator of a game gets no coins from its rules.')
  if (who.balance < minHold) return no(`Hold ${minHold.toLocaleString('en-US')} ${row.symbol} to get coins from rules.`)
  return countedCoins(row.id, wallet, utcDay(Date.now())) >= COIN_RULES_A_DAY ? no(TODAY_IS_DONE) : { kept, note: null }
}

const coinsIn = (kept: Kept[]) => kept.reduce((n, k) => n + (k.do === 'coins' ? k.coins : 0), 0)

/** Writes down that a rule came true. Nothing is given yet. */
function note(row: GameRow, r: Rule, wallet: string, ref: string, kept: Kept[], economy: Economy): RuleHitRow {
  return get<RuleHitRow>(
    `INSERT INTO rule_hits(game_id, rule_id, wallet, ref, status, gives, coin, text, day, created_at) VALUES(?,?,?,?,'waiting',?,?,?,?,?) RETURNING *`,
    row.id, r.id, wallet, ref, JSON.stringify(kept), String(BigInt(coinsIn(kept)) * COIN_UNIT), describeWhen(r.when, termsOf(row, economy)), utcDay(Date.now()), Date.now())!
}

/** Gives what a hit is worth. Coins are only promised: they are paid when the day is over, see rounds.ts. */
function give(row: GameRow, h: RuleHitRow, noCoins: string | null): RuleHit {
  let kept = JSON.parse(h.gives) as Kept[]
  const day = utcDay(Date.now())
  let why: string | null = null
  if (h.coin !== '0') {
    // The run may have ended on another day than the one it was reported on.
    why = noCoins ?? (day !== h.day && countedCoins(row.id, h.wallet, day) >= COIN_RULES_A_DAY ? TODAY_IS_DONE : null)
    if (why) kept = kept.filter((k) => k.do !== 'coins')
    else openRuleDay(row.id, day, economyOf(row).treasury.rulePay)
  }
  run(`UPDATE rule_hits SET status = 'counted', day = ?, coin = ?, gives = ? WHERE id = ?`, day, why ? '0' : h.coin, JSON.stringify(kept), h.id)
  for (const k of kept) if (k.do !== 'coins') run('INSERT INTO gifts(game_id, wallet, kind, what, hit_id, created_at) VALUES(?,?,?,?,?,?)', row.id, h.wallet, k.do, k.do === 'item' ? k.item : k.name, h.id, Date.now())
  return { rule: h.rule_id, given: kept, note: why }
}

export interface OpenRun { id: string; wallet: string; startedAt: number; /** The highest score this run can have by now. */ reach: number }

/**
 * A game says that a rule came true. What it gives waits for the end of the run, and the player hears that.
 * Without anything to say or to give the list is empty, because an honest page reports now and then what is used up.
 */
export function reportRule(row: GameRow, r: OpenRun, ruleId: string, who: Standing): RuleHit[] {
  return tx(() => {
    const economy = economyOf(row)
    const rule = economy.rules.find((x) => x.id === ruleId && x.on)
    if (!rule) fail(404, 'no_rule', 'The creator has changed this rule.')
    if (!gameRule(rule).report) fail(400, 'not_reported', 'A game cannot report this rule.')
    if (waitingRules(row, economy, liveManifest(row)).includes(rule.id)) fail(409, 'not_built', 'The AI has not built this rule yet.')
    if (!isFor(rule, who, economy)) return [{ rule: rule.id, given: [], note: `This one is only for ${describeWho(rule.who, termsOf(row, economy))}.` }]
    const early = rule.when.on === 'seconds' ? Date.now() - r.startedAt + 2 * SECOND < rule.when.seconds * SECOND : rule.when.on === 'score' && r.reach < rule.when.points
    if (early) fail(409, 'too_early', 'That cannot have happened yet.')
    if (leftOf(row.id, r.wallet, rule, HELD) < 1) return []
    const all = keptBy(rule, economy)
    const { kept, note: why } = withoutBarred(row, r.wallet, who, economy, all)
    // A rule that would only have paid coins stays open, so it can still count later today.
    if (all.length > 0 && kept.length === 0 && rule.then.length === all.length) return why ? [{ rule: rule.id, given: [], note: why }] : []
    note(row, rule, r.wallet, r.id, kept, economy)
    const got = kept.map((k) => describeThen(k, termsOf(row, economy)).text)
    return got.length || why ? [{ rule: rule.id, given: [], note: got.length ? `Finish this run to get ${listed(got)}.` : why }] : []
  })
}

/** The run is over: gives what its rules promised, or drops it when the run does not count. */
export function settleHits(row: GameRow, runId: string, accepted: boolean, lasted: number): RuleHit[] {
  const waiting = all<RuleHitRow>(`SELECT * FROM rule_hits WHERE ref = ? AND status = 'waiting' ORDER BY id`, runId)
  if (!accepted) {
    dropHits('ref = ?', runId)
    return []
  }
  return waiting.map((h) => give(row, h, lasted < LONG_ENOUGH ? `A run has to last ${LONG_ENOUGH / SECOND} seconds before it can pay coins.` : null)).filter((h) => h.given.length > 0 || h.note)
}

/** Nothing is given for a run that was left or replaced. One wallet plays one run at a time in a game. */
export const dropHits = (where: string, ...args: string[]) => void run(`UPDATE rule_hits SET status = 'void' WHERE status = 'waiting' AND ${where}`, ...args)

// ---- What the server sees for itself -----------------------------------------------------

export type Seen = { on: 'end'; run: string; lasted: number } | { on: 'streak'; days: number; lasted: number } | { on: 'buy'; item: string; purchase: string } | { on: 'pack'; order: string }

/** Carries out the rules for something that is certain. Repeating it for the same event changes nothing. */
export function noticed(row: GameRow, wallet: string, who: Standing, what: Seen): RuleHit[] {
  const economy = economyOf(row)
  const matches = (r: Rule) => r.when.on === what.on
    && (r.when.on !== 'streak' || (what.on === 'streak' && what.days > 0 && what.days % r.when.days === 0))
    && (r.when.on !== 'buy' || !r.when.item || (what.on === 'buy' && what.item === r.when.item))
  if (!economy.rules.some((r) => r.on && matches(r))) return []
  // One streak a day, however many runs the day has.
  const ref = what.on === 'end' ? what.run : what.on === 'buy' ? `buy:${what.purchase}` : what.on === 'pack' ? `pack:${what.order}` : `streak:${utcDay(Date.now())}`
  return tx(() => openTo(row, who, economy).filter(matches).flatMap((r) => {
    if (get('SELECT 1 FROM rule_hits WHERE ref = ? AND rule_id = ? AND wallet = ? AND game_id = ?', ref, r.id, wallet, row.id)) return []
    if (leftOf(row.id, wallet, r, HELD) < 1) return []
    const { kept, note: why } = withoutBarred(row, wallet, who, economy, keptBy(r, economy))
    // The game does the rest by itself, and nothing has to be counted.
    if (!kept.length && r.limit.per === 'run') return why ? [{ rule: r.id, given: [], note: why }] : []
    const short = 'lasted' in what && what.lasted < LONG_ENOUGH
    const hit = give(row, note(row, r, wallet, ref, kept, economy), short ? `A run has to last ${LONG_ENOUGH / SECOND} seconds before it can pay coins.` : null)
    return [{ ...hit, note: hit.note ?? why }]
  }))
}

const watches = (row: GameRow, on: Rule['when']['on']) => economyOf(row).rules.some((r) => r.on && r.when.on === on)

/** After a purchase has been recorded. */
export async function noticePurchase(row: GameRow, wallet: string, item: string, purchase: string): Promise<RuleHit[]> {
  if (!watches(row, 'buy')) return []
  return noticed(row, wallet, await standingOf(row, wallet), { on: 'buy', item, purchase })
}

const looked = new Set<string>()
/** Packs that were opened a moment ago. The page asks for the one it shows, and the worker opens some by itself. */
export async function noticePacks(order?: string): Promise<void> {
  const fresh = all<{ id: string; game_id: string; wallet: string }>(
    `SELECT id, game_id, wallet FROM plugin_orders WHERE status = 'opened' AND updated_at > ? AND json_extract(result, '$.openedAt') > ?${order ? ' AND id = ?' : ''}`,
    Date.now() - 10 * MINUTE, Date.now() - 10 * MINUTE, ...(order ? [order] : [])).filter((o) => !looked.has(o.id))
  for (const o of fresh) {
    const row = gameById(o.game_id)
    if (row && watches(row, 'pack')) noticed(row, o.wallet, await standingOf(row, o.wallet), { on: 'pack', order: o.id })
    if (looked.size > 5000) looked.clear()
    looked.add(o.id)
  }
}

// ---- What is on its way --------------------------------------------------------------------

/** Coins a player will get: prizes that are booked, and what rules promised today. */
export function comingTo(row: GameRow, wallet: string): Coming[] {
  const whole = (coin: string) => Number(BigInt(coin) / COIN_UNIT)
  const now = Date.now()
  return [
    ...all<{ coin: string; rank: number; round: string }>(`SELECT coin, rank, round FROM rewards WHERE game_id = ? AND wallet = ? AND status = 'pending' ORDER BY created_at`, row.id, wallet).map((r): Coming => {
      const round = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', r.round)
      return { text: r.rank === 0 ? 'Coins from rules' : `${round ? titleOf(round) : 'Best of the day'}, place ${r.rank}`, coins: whole(r.coin), upTo: false, at: now }
    }),
    ...all<RuleHitRow>(`SELECT * FROM rule_hits WHERE game_id = ? AND wallet = ? AND status IN ('waiting','counted') AND coin <> '0' ORDER BY id`, row.id, wallet)
      .map((h): Coming => ({ text: h.text, coins: whole(h.coin), upTo: true, at: h.day + DAY })),
  ]
}
