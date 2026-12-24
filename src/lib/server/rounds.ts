import { besideOf, byCalendar, isShort, lengthOf, LONG_EVENT, NOTHING, PAYMENTS_A_DAY, payHours, paysCoins, type Prize, prizesOf, RULE_WORTH, rulesTake, SHORT, type Sum, type Taken, type Unpaid, winnersAnHour } from '../limits'
import { SPLITS, type Contest, type CupInput, type ScoreRow, type SplitId, type Treasury } from '../types'
import { ranking } from './boards'
import { chain, ChainError } from './chain'
import { clockOff } from './clock'
import { addEvent, all, get, run, tx, type GameRow, type MoveRow, type RoundRow } from './db'
import { logError } from './http'
import { pots } from './ledger'
import { COIN_UNIT, economyOf, gameById, payoutsOn, utcDay } from './lookup'
import { DAY, HOUR, MINUTE, oneAtATime, SECOND } from './rate'
import { compareBooks } from './reconcile'
import { roundId } from './schema'
import { payoutsHeld } from './stops'
import { buyCoins, DUST, free, lamportsOf, least, letGo, MIN_PRIZE, paymentsOf, percentOf, potOf, settleMove, shortage, wholeCoins } from './treasury'

// Rounds: ten minutes to four weeks of a contest, an event, and a day or some hours of coins from rules. What counts is copied into the
// round when it starts, so nothing a creator saves later changes what players were promised.
//
//   waiting -> running -> paying -> done
//
// "paying" is entered in one step with the winners and the money, before a single coin moves. From there every
// step can be repeated: buy coins for the SOL, write down who gets what, and treasury.ts sends it.

const WEEK = 7 * DAY
/** Monday 00:00 UTC. The first day of 1970 was a Thursday. */
export const utcWeek = (ts: number) => Math.floor((ts - 4 * DAY) / WEEK) * WEEK + 4 * DAY

export type EventRules = Omit<CupInput, 'startsAt' | 'endsAt'>
export const rulesOf = <T extends Contest | EventRules>(r: RoundRow) => JSON.parse(r.rules) as T

interface Winner { wallet: string; rank: number; /** Their part of the prize is this much of all weights together. */ weight: string }
export interface Plan { since: number; to: Winner[] }

/** A run that ends in the last moment of a round is written down a little later, so nobody is counted before that. */
export const COUNTED_AFTER = 10 * SECOND

// ---- Start -----------------------------------------------------------------

/** Never more than this many rounds of contests at once in a game, however often its creator swaps them. */
const AT_A_TIME = 8
/** "2027-01-13T1430". Rounds of one contest are at least ten minutes apart. */
export const minuteOf = (ts: number) => new Date(ts).toISOString().slice(0, 16).replace(':', '')

/**
 * Starts the next round of a contest that is not one day or one week long, if it is time for that. Answers when to look again.
 * A round begins where the last one ended, so no run falls between two of them. When that is longer ago, nobody has played
 * since then, or the contest was not there. Then it begins now: a round that began in the past would count runs from before
 * anybody knew of it, and could be over in a minute.
 */
function openNext(row: GameRow, c: Contest, now: number, beside: number): number {
  const length = lengthOf(c), whole = byCalendar(c)
  const last = get<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND contest_id = ? AND kind = 'contest' AND starts_at <= ? ORDER BY ends_at DESC LIMIT 1`, row.id, c.id, now)
  if (last && last.ends_at > now) return last.ends_at
  // One of whole days or weeks that is not there yet when they begin waits for the next ones. Only the launch does not wait.
  const [opened, period, unit] = length % WEEK === 0 ? [row.opened_week, utcWeek(now), WEEK] : [row.opened_day, utcDay(now), DAY]
  if (whole && (opened ?? 0) >= period) return period + unit
  const on = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND status = 'running' AND kind = 'contest' AND ends_at > ?`, row.id, now)
  // Somebody who swaps contests all the time gets no more rounds and winners out of it.
  if (on.length >= AT_A_TIME || winnersAnHour([...on.map((r) => rulesOf<Contest>(r)), c]) > SHORT.winnersAnHour) return Math.min(...on.map((r) => r.ends_at), now + HOUR)
  // A run is written down a little after it ended, so the last seconds are always in it.
  const from = Math.max(last?.ends_at ?? 0, whole ? Math.max(period, row.launched_at ?? 0) : last ? now - COUNTED_AFTER : now)
  const to = (whole ? period : from) + length
  run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, capped, beside, created_at) VALUES(?,?,'contest',?,?,'running',?,?,1,?,?)`,
    `${row.id}-c-${c.id}-${minuteOf(from)}`, row.id, c.id, JSON.stringify(c), from, to, beside, now)
  return to
}

/**
 * Opens the rounds of today and of this week, and starts events that are due. Cheap when there is nothing to do.
 * The worker calls it, and so does everything that has to happen in the right round: a run that ends, a new plan.
 */
export function openRounds(gameId: string, now = Date.now()): void {
  const [today, week] = [utcDay(now), utcWeek(now)]
  // While payouts are held up, the books may still be put right, so nothing is set aside by them. An event that is due plays by the clock anyway.
  const due = () => payoutsHeld() ? [] : all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'event' AND status = 'waiting' AND starts_at <= ? ORDER BY starts_at`, gameId, now)
  // A day that has not come yet was written down while the clock was wrong, so it says nothing. An hour is for a caller who started before midnight.
  const [lastDay, lastWeek] = [utcDay(now + HOUR), utcWeek(now + HOUR)]
  const behind = (row: GameRow) => (row.opened_day ?? 0) < today || row.opened_day! > lastDay || (row.opened_week ?? 0) < week || row.opened_week! > lastWeek || (row.next_round !== null && row.next_round <= now)
  const seen = gameById(gameId)
  if (seen?.status !== 'live' || !payoutsOn() || (!behind(seen) && due().length === 0) || clockOff()) return
  tx(() => {
    const row = gameById(gameId)!
    if ((row.opened_day ?? 0) > lastDay) row.opened_day = null
    if ((row.opened_week ?? 0) > lastWeek) row.opened_week = null
    if (behind(row)) {
      const { treasury, rules } = economyOf(row)
      const beside = besideOf({ rules, treasury })
      let next = Infinity
      // None of them begins before its time, unless the clock was wrong.
      run(`DELETE FROM rounds WHERE game_id = ? AND kind <> 'event' AND status = 'running' AND starts_at > ?`, gameId, now + HOUR)
      for (const c of treasury.contests) {
        const length = lengthOf(c)
        if (length !== DAY && length !== WEEK) { next = Math.min(next, openNext(row, c, now, beside)); continue }
        const [opened, period] = length === DAY ? [row.opened_day, today] : [row.opened_week, week]
        // One that was added in the middle of a round starts with the next one, and one that ran for longer before ends first.
        if ((opened ?? 0) >= period || get(`SELECT 1 FROM rounds WHERE game_id = ? AND contest_id = ? AND kind = 'contest' AND status = 'running' AND ends_at > ?`, gameId, c.id, now)) continue
        run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, capped, beside, created_at) VALUES(?,?,'contest',?,?,'running',?,?,1,?,?)`,
          roundId(gameId, c.id, period), gameId, c.id, JSON.stringify(c), Math.max(period, row.launched_at ?? 0), period + length, beside, now)
      }
      if (paysCoins(rules)) {
        const pay = openRuleDay(gameId, now, treasury.rulePay)
        if (payHours(treasury.rulePay) < 24) next = Math.min(next, pay.ends_at)
      }
      run('UPDATE games SET opened_day = ?, opened_week = ?, next_round = ? WHERE id = ?', today, week, Number.isFinite(next) ? next : null, gameId)
    }
    for (const r of due()) {
      const { name, share } = rulesOf<EventRules>(r)
      const saved = free(gameId, 'events')
      const [quote, coin] = [percentOf(saved.quote, share), percentOf(saved.coin, share)]
      run(`UPDATE rounds SET status = 'running', quote = ?, coin = ? WHERE id = ?`, String(quote), String(coin), r.id)
      addEvent(gameId, 'good', 'round', `The event “${name}” has started. ${quote >= DUST || coin >= MIN_PRIZE ? 'Its prize is set aside.' : 'The savings for events are empty, so it has no prize.'}`)
    }
  })
}

export type RuleRound = Pick<RoundRow, 'starts_at' | 'ends_at' | 'rules' | 'capped' | 'status'> & { id: string | null }
/**
 * The round in which coins from rules add up right now: a day, or as many hours as the creator chose. What rules may pay is
 * fixed when it starts, or by the first claim of a game that had no such rule yet. Its start is the `day` of its hits.
 * id: null while nobody has written it down.
 */
export function ruleRound(gameId: string, now: number, pay: Treasury['rulePay']): RuleRound {
  const last = get<RuleRound>(`SELECT id, starts_at, ends_at, rules, capped, status FROM rounds WHERE game_id = ? AND contest_id IS NULL AND kind = 'rules' AND starts_at <= ? ORDER BY ends_at DESC LIMIT 1`, gameId, now)
  if (last && last.ends_at > now) return last
  const length = payHours(pay) * HOUR, day = utcDay(now)
  const from = day + Math.floor((now - day) / length) * length
  // After a change from hours to days, the day only has the part that was not paid yet.
  return { id: null, starts_at: Math.max(from, last?.ends_at ?? 0), ends_at: from + length, rules: JSON.stringify(pay), capped: 1, status: 'running' }
}
/** The same, written down. */
export function openRuleDay(gameId: string, now: number, pay: Treasury['rulePay']): RuleRound {
  const r = ruleRound(gameId, now, pay)
  if (r.id) return r
  const id = `${gameId}-r-${r.ends_at - r.starts_at === DAY ? new Date(r.starts_at).toISOString().slice(0, 10) : minuteOf(r.starts_at)}`
  run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, rules, status, starts_at, ends_at, capped, created_at) VALUES(?,?,'rules',?,'running',?,?,1,?)`, id, gameId, r.rules, r.starts_at, r.ends_at, Date.now())
  return { ...r, id }
}
/** Nothing is paid after it that day. */
const lastOfDay = (r: Pick<RoundRow, 'ends_at' | 'rules'>) => payHours(JSON.parse(r.rules) as Treasury['rulePay']) === 24 || r.ends_at % DAY === 0

/** The event that runs right now. By the clock, so nobody depends on how fast the worker is. */
export const activeEvent = (gameId: string, now = Date.now()) =>
  get<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'event' AND status IN ('waiting','running') AND starts_at <= ? AND ends_at > ?`, gameId, now, now)

// ---- Who wins ----------------------------------------------------------------

/** How far down the board to look for wallets that still hold enough. Far, because empty wallets with high scores cost nothing. */
const MAX_CHECKED = 5000
const AT_ONCE = 25

/** Those of them who hold enough, all asked at the same moment. */
async function holding(row: GameRow, wallets: string[], need: bigint): Promise<string[]> {
  if (need === 0n) return wallets
  const held = await Promise.all(wallets.map((w) => chain().coinBalance(w, row.mint!)))
  return wallets.filter((_, i) => held[i]! >= need)
}

/** What each place weighs against the others. */
function weights(split: SplitId, places: number): bigint[] {
  const at: Record<SplitId, (i: number) => bigint> = { ladder: (i) => 1_000_000_000n / BigInt(i + 1), steep: (i) => 1n << BigInt(places - 1 - i), even: () => 1n }
  return Array.from({ length: places }, (_, i) => at[split in SPLITS ? split : 'ladder'](i))
}

/** Cuts a prize by weight, exact to the base unit. What rounding leaves over stays in the treasury. */
export function splitPot(pot: bigint, winners: number, split: SplitId = 'ladder'): bigint[] {
  if (pot <= 0n || winners < 1) return []
  const w = weights(split, winners)
  const sum = w.reduce((a, b) => a + b, 0n)
  return w.map((x) => (pot * x) / sum)
}

/** The winners of the last rounds of this contest, who sit this one out. */
function resting(r: RoundRow, rounds: number): Set<string> {
  if (!rounds) return new Set()
  return new Set(all<{ wallet: string }>(
    `SELECT wallet FROM rewards WHERE round IN (SELECT id FROM rounds WHERE game_id = ? AND contest_id = ? AND ends_at < ? AND status = 'done' ORDER BY ends_at DESC LIMIT ?)`,
    r.game_id, r.contest_id, r.ends_at, rounds).map((x) => x.wallet))
}

/** The contests that a wallet sits out right now, and when the first round starts that it can win again. */
export function restsOf(row: GameRow, wallet: string, now = Date.now()): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'contest' AND status = 'running' AND ends_at > ?`, row.id, now)) {
    const c = rulesOf<Contest>(r)
    if (!c.sitOut || !resting(r, c.sitOut).has(wallet)) continue
    // Its last win is that many rounds ago, so the rest is that much shorter.
    let past = 0
    while (past + 1 < c.sitOut && !resting(r, past + 1).has(wallet)) past++
    out[c.id] = r.ends_at + (c.sitOut - 1 - past) * lengthOf(c)
  }
  return out
}

/** Can play, but not win: the creator, the treasury itself, and whoever sits this round out. */
export const barred = (row: GameRow, r: RoundRow): Set<string> =>
  new Set([row.creator, row.treasury, ...resting(r, r.kind === 'contest' ? rulesOf<Contest>(r).sitOut : 0)])

export const boardOf = (r: RoundRow) => {
  const { measure, boosts, minScore } = rulesOf<Contest | EventRules>(r)
  return { from: r.starts_at, to: r.ends_at, measure, boosts, minScore, ...(r.kind === 'event' ? { event: r.id } : {}) }
}

/** The board of a round without those who cannot win. What they hold is only looked up when the round is paid. */
export function bestOf(row: GameRow, r: RoundRow, limit: number): ScoreRow[] {
  const out = barred(row, r)
  return ranking(row, boardOf(r), limit + out.size).filter((s) => !out.has(s.wallet)).slice(0, limit)
}

/** With this few players a round is easy to have to oneself. Whoever wins one has beaten somebody. */
const needsCrowd = (r: RoundRow) => isShortRound(r) || (r.kind === 'event' && r.ends_at - r.starts_at < LONG_EVENT)
/** The creator and the treasury are nobody's competition. Those who sit out were there too. */
const rivals = (row: GameRow, board: ScoreRow[]) => board.map((s) => s.wallet).filter((w) => w !== row.creator && w !== row.treasury)
/** How many players a round has that needs a few of them, counted a little further than that. Undefined when it needs none. */
export const rivalsNow = (row: GameRow, r: RoundRow) => (needsCrowd(r) ? rivals(row, ranking(row, boardOf(r), SHORT.players + 2)).length : undefined)
/** How many players win this round, as far as its board says. What they hold is only looked up when it is paid, so it can become fewer. */
export function winnersNow(row: GameRow, r: RoundRow): number {
  if ((rivalsNow(row, r) ?? SHORT.players) < SHORT.players) return 0
  return bestOf(row, r, rulesOf<Contest | EventRules>(r).winners).length
}

/** The best players who hold enough right now. */
async function winnersOf(row: GameRow, r: RoundRow): Promise<Winner[]> {
  const { minHold, winners, split } = rulesOf<Contest | EventRules>(r)
  const need = BigInt(minHold) * COIN_UNIT
  const out = barred(row, r)
  const board = ranking(row, boardOf(r), MAX_CHECKED).map((s) => s.wallet).filter((w) => !out.has(w))
  let to: string[] = []
  // One stack of coins can travel from wallet to wallet while the board is read. So whoever would win is asked once
  // more, all at the same moment, and those who have passed the coins on make room for the next ones.
  for (let at = 0, again = 0; again < 5; again++) {
    for (; to.length < winners && at < board.length; at += AT_ONCE) to.push(...await holding(row, board.slice(at, at + AT_ONCE), need))
    const best = to.slice(0, winners)
    const still = new Set(await holding(row, best, need))
    if (still.size === best.length) break
    to = to.filter((w, i) => i >= winners || still.has(w))
  }
  const best = to.slice(0, winners)
  const w = weights(split, best.length)
  return best.map((wallet, i) => ({ wallet, rank: i + 1, weight: String(w[i]) }))
}

/** How many players of a round could win, counted up to `enough`. */
async function crowd(row: GameRow, r: RoundRow, enough: number): Promise<number> {
  const need = BigInt(rulesOf<Contest | EventRules>(r).minHold) * COIN_UNIT
  const board = rivals(row, ranking(row, boardOf(r), MAX_CHECKED))
  let there: string[] = []
  // Like the winners, all of them are asked once more at the same moment, or one stack of coins could be three players.
  for (let at = 0, again = 0; again < 5; again++) {
    for (; there.length < enough && at < board.length; at += AT_ONCE) there.push(...await holding(row, board.slice(at, at + AT_ONCE), need))
    const still = await holding(row, there, need)
    if (still.length === there.length || still.length >= enough) return still.length
    there = still
  }
  return 0
}

/** Everybody who earned coins from rules in that time and still holds enough. In a random order, so nobody can send one stack of coins ahead of the count. */
async function claimantsOf(row: GameRow, r: RoundRow): Promise<Winner[]> {
  const need = BigInt((JSON.parse(r.rules) as Treasury['rulePay']).minHold) * COIN_UNIT
  const claims = new Map<string, bigint>()
  for (const h of all<{ wallet: string; coin: string }>(`SELECT wallet, coin FROM rule_hits WHERE game_id = ? AND day = ? AND status = 'counted' AND coin <> '0' ORDER BY id`, row.id, r.starts_at)) {
    claims.set(h.wallet, (claims.get(h.wallet) ?? 0n) + BigInt(h.coin))
  }
  const queue = [...claims.keys()].filter((w) => w !== row.creator && w !== row.treasury).map((w) => ({ w, at: Math.random() })).sort((a, b) => a.at - b.at).map((x) => x.w)
  const to: Winner[] = []
  for (let i = 0; i < queue.length; i += AT_ONCE) {
    for (const wallet of await holding(row, queue.slice(i, i + AT_ONCE), need)) to.push({ wallet, rank: 0, weight: String(claims.get(wallet)!) })
  }
  return to
}

// ---- What can leave the prize pot in 24 hours ------------------------------------

const isShortRound = (r: Pick<RoundRow, 'kind' | 'rules'>) => r.kind === 'contest' && isShort(rulesOf<Contest>(r as RoundRow))
/** What a round has taken out of the prize pot. */
export interface Took extends Sum { ends: number; settled: number; short: boolean; rules: boolean }
/**
 * Rounds that are over and that nobody has settled yet, as if that had just happened. earn.ts works it out for the pages,
 * because their money is in the pot and does not belong to the rounds of today. last: how the newest one of each contest went.
 */
export interface Settled { ids: Set<string>; took: Took[]; last: Map<string, { ends: number; passed: number }> }

const sum = (rows: Sum[]): Sum => rows.reduce((n, r) => ({ quote: n.quote + r.quote, coin: n.coin + r.coin }), { quote: 0n, coin: 0n })

/**
 * What rounds have taken out of the prize pot in the 24 hours up to `end`. A daily contest that is settled a second earlier
 * than yesterday must not lose its prize for that, so rounds count by when they ended: a day before the end of a round begins
 * the day in which it counts. Short ones also count by when they were settled: after a worker was away, two days of them do
 * not leave the pot in one minute.
 */
export function taken(gameId: string, end: number, before?: Settled): Taken {
  const now = Date.now(), since = Math.min(end, now) - DAY
  const rows = all<RoundRow>(`SELECT kind, rules, ends_at, settled_at, took_quote, took_coin FROM rounds WHERE game_id = ? AND kind <> 'event' AND settled_at > ?`, gameId, since)
    .map((r): Took => ({ quote: BigInt(r.took_quote), coin: BigInt(r.took_coin), ends: r.ends_at, settled: r.settled_at!, short: isShortRound(r), rules: r.kind === 'rules' }))
  if (before) rows.push(...before.took)
  const by = rows.filter((r) => r.ends > end - DAY)
  return { all: sum(by), rules: sum(by.filter((r) => r.rules)), short: sum(rows.filter((r) => r.short && (r.ends > end - DAY || r.settled > now - DAY))) }
}

type ContestRound = Pick<RoundRow, 'id' | 'contest_id' | 'rules' | 'starts_at' | 'ends_at' | 'capped' | 'beside'>
/** The rounds of contests whose winners are not fixed yet, whoever began first in front. */
export const unpaidRounds = (gameId: string) => all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'contest' AND status = 'running' ORDER BY starts_at, ends_at, created_at, id`, gameId)
/**
 * Those that had begun when this one was over. Usually these are all there are. After payouts were stopped, or the worker was
 * away, there can be hundreds of later ones, and what is paid now does not wait for them.
 */
export const upTo = <T extends Pick<RoundRow, 'starts_at'>>(rounds: T[], r: Pick<RoundRow, 'ends_at'>) => rounds.filter((x) => x.starts_at <= r.ends_at + COUNTED_AFTER)

/**
 * What rounds of contests would pay if they ended with this in the pot, by the id of the round. They all share one pot and
 * its limits, so the order matters. The pages show the same numbers that are paid. later: contests that have not begun yet.
 */
export function contestPrizes(gameId: string, pot: Sum, { rounds = unpaidRounds(gameId), later = [], before }: { rounds?: ContestRound[]; later?: ContestRound[]; before?: Settled } = {}): Map<string, Prize & { r: Unpaid }> {
  const open = [...rounds.filter((r) => !before?.ids.has(r.id)), ...later]
  const unpaid = open.map((r): Unpaid => {
    const { every, step, share } = JSON.parse(r.rules) as Contest
    return { every, step, share, endsAt: r.ends_at, capped: r.capped === 1, beside: r.beside, passed: isShort({ every, step }) ? passedBefore(gameId, r.contest_id!, r.starts_at, before) : 0 }
  })
  const prizes = prizesOf(unpaid, pot, (end) => taken(gameId, end, before))
  return new Map(open.map((r, i) => [r.id, { ...prizes[i]!, r: unpaid[i]! }]))
}

/** How many rounds in a row before this one passed their prize on. */
export function passedBefore(gameId: string, contestId: string, start: number, before?: Settled): number {
  const newest = before?.last.get(contestId)
  if (newest && newest.ends <= start) return newest.passed
  const last = get<{ passed: number; status: string }>(`SELECT passed, status FROM rounds WHERE game_id = ? AND contest_id = ? AND ends_at <= ? ORDER BY ends_at DESC LIMIT 1`, gameId, contestId, start)
  return last?.status === 'done' ? last.passed : 0
}

/** What one payment of coins from rules can take out of this pot. */
export function rulesPart(gameId: string, r: Pick<RoundRow, 'rules' | 'ends_at' | 'capped'>, pot: Sum, { rounds, before }: { rounds?: ContestRound[]; before?: Settled } = {}): Sum {
  const ahead = [...contestPrizes(gameId, pot, { rounds, before }).values()].map((p) => ({ r: p.r, prize: p }))
  return rulesTake(JSON.parse(r.rules) as Treasury['rulePay'], pot, r.capped ? taken(gameId, r.ends_at, before) : NOTHING, { last: lastOfDay(r), capped: r.capped === 1, end: r.ends_at, ahead })
}
/** What rules pay with that part: what was earned and no more, so only what is missing is bought, with a little room for the price. A few coins can cost less than the smallest purchase that makes sense, and the rest of those stays in the pot. */
export function forEarned(row: GameRow, part: Sum, earned: bigint): Sum {
  const coin = least(part.coin, earned)
  const cost = BigInt(Math.ceil((Number(earned - coin) / Number(COIN_UNIT)) * row.price_quote * 1e9 * 1.1))
  return { coin, quote: cost === 0n ? 0n : least(part.quote, cost > DUST ? cost : DUST) }
}

/** No claim counts for more than all rules together can pay that day. Otherwise one giant promise would leave nothing of everybody else's. */
function withinReach(to: Winner[], pot: { quote: bigint; coin: bigint }, price: number): Winner[] {
  const reach = pot.coin + (price > 0 ? BigInt(Math.floor(Number(pot.quote) / 1e9 / price)) * COIN_UNIT : 0n)
  return reach > 0n ? to.map((w) => ({ ...w, weight: String(least(BigInt(w.weight), reach)) })) : to
}

// ---- End ---------------------------------------------------------------------

const sumOf = (to: Winner[]) => to.reduce((n, w) => n + BigInt(w.weight), 0n)
const WAIT_FOR_COINS = 2 * HOUR

/** A contest of ten minutes would fill the list of what happened in a game all by itself. Its winners stand in the results anyway. */
const said = (gameId: string) => get(`SELECT 1 FROM events WHERE game_id = ? AND type = 'round' AND ts > ? ORDER BY id DESC LIMIT 1`, gameId, Date.now() - HOUR) !== undefined

export function finished(row: GameRow, r: RoundRow, text: string | null) {
  // Whatever is left of what was set aside is free again.
  run(`UPDATE rounds SET status = 'done', quote = '0', coin = '0' WHERE id = ?`, r.id)
  if (r.kind === 'rules') run(`UPDATE rule_hits SET status = 'closed' WHERE game_id = ? AND day = ? AND status = 'counted' AND coin <> '0'`, row.id, r.starts_at)
  if (text && !(isShortRound(r) && said(row.id))) addEvent(row.id, 'good', 'round', text)
}

const worth = (row: GameRow, m: Sum) => Number(m.quote) + lamportsOf(row, m.coin)
/** Too little to send to every winner, so a short round passes it on. */
export const tooLittle = (row: GameRow, prize: Sum, winners: number) => worth(row, prize) < Number(SHORT.worth) * winners

/** Ends a round that pays nothing, and lets the next one of the contest have its prize. */
function passOn(r: RoundRow) {
  run(`UPDATE rounds SET status = 'done', quote = '0', coin = '0', passed = ? WHERE id = ?`, passedBefore(r.game_id, r.contest_id!, r.starts_at) + 1, r.id)
}

/** Coins from rules that are too little to send yet wait for the next payment of the same day. False when there is none. */
function carryOver(row: GameRow, r: RoundRow, who: Winner[]): boolean {
  if (!who.length) return true
  const now = Date.now(), pay = economyOf(row).treasury.rulePay
  // Only to a payment with the same promise. After midnight they would count as coins of the new day.
  if (utcDay(now) !== utcDay(r.starts_at) || JSON.stringify(pay) !== r.rules) return false
  const next = openRuleDay(row.id, now, pay)
  if (next.rules !== r.rules) return false
  for (const { wallet } of who) run(`UPDATE rule_hits SET day = ? WHERE game_id = ? AND wallet = ? AND day = ? AND status = 'counted' AND coin <> '0'`, next.starts_at, row.id, wallet, r.starts_at)
  return true
}

/**
 * How many players one payment of coins from rules can go to. The other half of what a game may send is for later payments
 * of the day, and the last one always has room for a thousand, so what is owed never grows without an end.
 */
function roomFor(gameId: string, last: boolean): number {
  const free = PAYMENTS_A_DAY - paymentsOf(gameId, true)
  return last ? Math.max(free, PAYMENTS_A_DAY / 2) : Math.max(Math.floor(free / 2), 0)
}

const statusOf = (r: RoundRow) => get<{ status: RoundRow['status'] }>('SELECT status FROM rounds WHERE id = ?', r.id)?.status

/** Fixes who wins and what they share. Returns the round as it is now, or null when nobody won. */
async function settleWinners(row: GameRow, r: RoundRow): Promise<RoundRow | null> {
  let to = r.kind === 'rules' ? await claimantsOf(row, r) : await winnersOf(row, r)
  const short = isShortRound(r)
  const lonely = needsCrowd(r) && to.length < SHORT.players && (await crowd(row, r, SHORT.players)) < SHORT.players
  if (lonely) to = []
  const lack = to.length ? await shortage(row) : NOTHING.all
  return tx(() => {
    // Another worker may have been here in the meantime: one that was asleep does not know yet that a new one took over.
    if (statusOf(r) !== 'running') return null
    if (to.length === 0) {
      if (short) passOn(r)
      else finished(row, r, r.kind === 'event' ? `The event “${rulesOf<EventRules>(r).name}” is over. ${lonely ? `It had fewer than ${SHORT.players} players who could win` : 'Nobody won'}, so its prize goes back into the savings for events.` : null)
      return null
    }
    let quote = BigInt(r.quote) - lack.quote
    let coin = BigInt(r.coin) - lack.coin
    if (r.kind !== 'event') {
      const inPot = free(row.id, 'prizes')
      const pot = { quote: inPot.quote - lack.quote, coin: inPot.coin - lack.coin }
      const last = r.kind !== 'rules' || lastOfDay(r)
      if (r.kind === 'rules') {
        const room = roomFor(row.id, last), rest = to.length > room ? (to.sort((a, b) => Number(BigInt(b.weight) - BigInt(a.weight)))).splice(room) : []
        // Whoever is left out has a bigger claim next time. At the end of a day there is no next time, so everybody hears it.
        if (rest.length && (last || !carryOver(row, r, rest))) addEvent(row.id, 'warn', 'round', `Rules pay the ${to.length.toLocaleString('en-US')} players who earned the most this time. ${rest.length.toLocaleString('en-US')} more earned something, but we cannot send that many payments.`)
        if (!to.length) { finished(row, r, null); return null }
      }
      const rounds = upTo(unpaidRounds(row.id), r)
      const most = r.kind === 'contest' ? contestPrizes(row.id, pot, { rounds }).get(r.id)! : rulesPart(row.id, r, pot, { rounds })
      ;({ quote, coin } = most)
      if (short && tooLittle(row, most, to.length)) { passOn(r); return null }
      if (!last) {
        // First whoever has too little on their own, then everybody when the limit leaves too little for all of them.
        const small = to.filter((w) => lamportsOf(row, BigInt(w.weight)) < RULE_WORTH)
        if (carryOver(row, r, small)) to = to.filter((w) => !small.includes(w))
        if (Math.min(worth(row, most), lamportsOf(row, sumOf(to))) < RULE_WORTH * to.length && carryOver(row, r, to)) to = []
        if (!to.length) { finished(row, r, null); return null }
      }
      if (r.kind === 'rules') {
        to = withinReach(to, { quote, coin }, row.price_quote)
        ;({ quote, coin } = forEarned(row, { quote, coin }, sumOf(to)))
      }
    }
    const next: RoundRow = { ...r, status: 'paying', quote: String(quote > 0n ? quote : 0n), coin: String(coin > 0n ? coin : 0n), plan: JSON.stringify({ since: Date.now(), to } satisfies Plan) }
    run(`UPDATE rounds SET status = 'paying', quote = ?1, coin = ?2, took_quote = ?1, took_coin = ?2, settled_at = ?3, plan = ?4 WHERE id = ?5`, next.quote, next.coin, Date.now(), next.plan, r.id)
    return next
  })
}

/** Turns the round's SOL into coins. What the price cannot take stays in the pot. */
async function buyPrize(row: GameRow, { id }: RoundRow): Promise<void> {
  // Its purchase may have been found on the chain and booked since the caller read the round.
  const r = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', id)!
  if (r.status !== 'paying' || BigInt(r.quote) === 0n) return
  const open = get<MoveRow>('SELECT * FROM moves WHERE round_id = ?', r.id)
  const { since } = JSON.parse(r.plan!) as Plan
  let bought = false
  try {
    bought = open && !letGo(row, open) ? await settleMove(row, open) : await buyCoins(row, potOf(r), least(BigInt(r.quote), pots(row.id)[potOf(r)].quote), r.id)
  } catch (e) {
    // Unknown, so try again on the next pass. After a while the winners get the coins that are already there.
    if (Date.now() - since < WAIT_FOR_COINS || (e instanceof ChainError && e.code === 'payouts_stopped')) throw e
    logError(`coins for ${r.id}`, e)
    // It is still settled later, and then its coins stay in the pot.
    run('UPDATE moves SET round_id = NULL WHERE round_id = ?', r.id)
  }
  if (bought) return
  // It stays in the pot, so it does not count as paid out either.
  if (run(`UPDATE rounds SET quote = '0', took_quote = '0' WHERE id = ? AND status = 'paying' AND quote <> '0'`, r.id).changes !== 1) return
  if (BigInt(r.coin) < MIN_PRIZE && BigInt(r.quote) >= DUST) addEvent(row.id, 'warn', 'round', `The coins for “${titleOf(r)}” could not be bought, so the money stays in its pot.`)
}

export const titleOf = (r: RoundRow) => (r.kind === 'rules' ? 'Coins from rules' : rulesOf<Contest | EventRules>(r).name)

/** A place in a round that nobody was ever paid for. The id of a prize goes to the chain with it, so none is used twice. */
export function freePlace(gameId: string, round: string): string {
  let n = get<{ n: number | null }>('SELECT MAX(CAST(SUBSTR(id, ?) AS INTEGER)) n FROM rewards WHERE game_id = ? AND round = ?', round.length + 2, gameId, round)!.n ?? 0
  do n++; while (get(`SELECT 1 FROM ledger WHERE kind = 'reward' AND ref = ?`, `${round}-${n}`))
  return `${round}-${n}`
}
/** Whether somebody else has this place, or was paid for it. That happens when a round ended twice, before and after a restore. */
const placeTaken = (id: string, wallet: string) => get(`SELECT 1 FROM rewards WHERE id = ?1 AND wallet <> ?2 UNION ALL SELECT 1 FROM ledger WHERE kind = 'reward' AND ref = ?1`, id, wallet) !== undefined

/** Writes down what everybody gets. From here on it is owed. Who is written down already stays as they are. */
export function bookRound(row: GameRow, r: RoundRow) {
  tx(() => {
    if (statusOf(r) !== 'paying') return
    const { to } = JSON.parse(r.plan!) as Plan
    const sum = sumOf(to)
    const prize = r.kind === 'rules' ? least(BigInt(r.coin), sum) : BigInt(r.coin)
    let paid = 0
    let total = 0n
    to.forEach((w, i) => {
      const coin = (prize * BigInt(w.weight)) / sum
      if (coin < MIN_PRIZE) return
      const place = `${r.id}-${i + 1}`
      run('INSERT OR IGNORE INTO rewards(id, game_id, round, pot, wallet, rank, coin, created_at) VALUES(?,?,?,?,?,?,?,?)', placeTaken(place, w.wallet) ? freePlace(row.id, r.id) : place, row.id, r.id, potOf(r), w.wallet, w.rank, String(coin), Date.now())
      paid++
      total += coin
    })
    const coins = `${wholeCoins(total)} ${row.symbol}`
    finished(row, r, paid === 0 ? (r.kind === 'event' ? `The event “${titleOf(r)}” is over. There was no prize to pay out.` : null)
      : r.kind === 'rules' ? `Rules paid ${coins} to ${paid === 1 ? 'one player' : `${paid} players`}.`
        : `${titleOf(r)}: ${paid === 1 ? 'the winner gets' : `the ${paid} best players share`} ${coins}.`)
  })
}

/** Live games in which a round starts, ends or waits for its coins. Short, whatever the number of games and of old rounds. */
export function dueGames(now = Date.now()): GameRow[] {
  if (!payoutsOn() || clockOff()) return []
  // While payouts are stopped, new rounds still start. Everything else waits, and must not be asked about every two seconds.
  return all<GameRow>(`SELECT * FROM games WHERE status = 'live' AND id IN (
    SELECT game_id FROM rounds WHERE status <> 'done' AND status = 'paying'
    ${payoutsHeld() ? '' : `UNION SELECT game_id FROM rounds WHERE status <> 'done' AND status = 'running' AND ends_at <= ?1
    UNION SELECT game_id FROM rounds WHERE status <> 'done' AND status = 'waiting' AND starts_at <= ?2`}
    UNION SELECT id FROM games WHERE next_round <= ?2
    UNION SELECT id FROM games WHERE status = 'live' AND (opened_day IS NULL OR opened_day < ?3 OR opened_day > ?5 OR opened_week IS NULL OR opened_week < ?4 OR opened_week > ?6))`,
    now - COUNTED_AFTER, now, utcDay(now), utcWeek(now), utcDay(now + HOUR), utcWeek(now + HOUR))
}

/**
 * Contests of ten minutes make a row 144 times a day, also in a game nobody plays. Those that paid nothing are of no use once
 * nobody sits out because of them. The newest one of each contest stays, because the next one starts where it ended.
 */
export const forgetRounds = (now = Date.now()) => run(`DELETE FROM rounds WHERE id IN (SELECT id FROM rounds WHERE status = 'done' AND settled_at IS NULL AND ends_at < ?2 AND kind <> 'event' AND capped = 1
    AND ends_at - starts_at < ?1 AND ends_at < ?2 - 8 * (ends_at - starts_at)
    AND NOT EXISTS (SELECT 1 FROM rewards x WHERE x.game_id = rounds.game_id AND x.round = rounds.id) AND NOT EXISTS (SELECT 1 FROM moves x WHERE x.game_id = rounds.game_id AND x.round_id = rounds.id)
    AND ends_at < (SELECT MAX(x.ends_at) FROM rounds x WHERE x.game_id = rounds.game_id AND x.contest_id IS rounds.contest_id AND x.kind = rounds.kind)
    ORDER BY ends_at LIMIT 10000)`, DAY, now - 2 * DAY).changes

/** Ends every round of a game that is over and books its prizes. Call it as often as you like: a round is paid once. */
export async function finishRounds(gameId: string): Promise<void> {
  if (!payoutsOn() || clockOff()) return
  return oneAtATime(`treasury:${gameId}`, async () => {
    openRounds(gameId)
    const row = gameById(gameId)
    if (row?.status !== 'live' || !row.mint) return
    if (payoutsHeld()) {
      // The two hours a round waits for its coins start again when payouts go on, so nobody gets less because of the wait.
      run(`UPDATE rounds SET plan = json_set(plan, '$.since', ?1) WHERE game_id = ?2 AND status = 'paying' AND json_extract(plan, '$.since') < ?1 - ?3`, Date.now(), gameId, MINUTE)
      return
    }
    // Rounds that already have their winners come first, because their money is set aside.
    const over = () => all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND status IN ('paying','running') AND (status = 'paying' OR ends_at <= ?) ORDER BY status = 'running', ends_at, created_at, id`, gameId, Date.now() - COUNTED_AFTER)
    if (over().length === 0) return
    // It may turn out that one of them was paid already.
    await compareBooks(gameId)
    let trouble: unknown
    const stuck = new Set<string | null>()
    for (const r of over()) {
      // Somebody has stopped payouts in the meantime, or the clock has jumped.
      if (payoutsHeld() || clockOff()) break
      // Who sits out the next round of a contest depends on this one.
      if (r.contest_id && stuck.has(r.contest_id)) continue
      try {
        const now = r.status === 'paying' ? r : await settleWinners(row, r)
        if (!now) continue
        if (BigInt(now.quote) > 0n) await buyPrize(row, now)
        bookRound(row, get<RoundRow>('SELECT * FROM rounds WHERE id = ?', r.id)!)
      } catch (e) {
        trouble ??= e
        stuck.add(r.contest_id)
      }
    }
    if (trouble) throw trouble
  })
}
