import { besideOf, byCalendar, isShort, lengthOf, LONG_EVENT, NOTHING, PAYMENTS_A_DAY, payHours, paysCoins, type Prize, prizesOf, RULE_WORTH, rulesTake, SHORT, type Sum, type Taken, type Unpaid, winnersAnHour } from '../limits'
import { COUNTS, ROOM_WAYS, type Counts } from '../rooms'
import { SPLITS, type Contest, type CupInput, type ScoreRow, type SplitId, type Treasury } from '../types'
import { ranking, standings, teams, type Place } from './boards'
import { chain, ChainError } from './chain'
import { clockOff } from './clock'
import { addEvent, all, get, run, tx, type GameRow, type MoveRow, type RoundRow } from './db'
import { roomsAt } from './env'
import { badClaims, doubtful, isLater, laterGone, laterPaid, moreDoubts, notBought, writeDoubts, writeRuleDoubts, type BadClaim, type Doubtful } from './fair/doubts'
import { notePaidHolding, underCap } from './fair/hold'
import { claimsProved, isProved, judged, lookAt, provedYet, stillProved } from './fair/places'
import { isKnown, noteHeld } from './fair/runs'
import { logError } from './http'
import { pots } from './ledger'
import { cannotWin, COIN_UNIT, economyOf, gameById, payoutsOn, prizesOpen, settingsOf, utcDay } from './lookup'
import { DAY, HOUR, MINUTE, oneAtATime, SECOND } from './rate'
import { compareBooks } from './reconcile'
import { roundId } from './schema'
import { payoutsHeld } from './stops'
import { atLeastZero, buyCoins, DUST, free, lamportsOf, least, letGo, MIN_PRIZE, paymentsOf, percentOf, potOf, settleMove, shortage, wholeCoins } from './treasury'

// Rounds: ten minutes to four weeks of a contest, an event, and a day or some hours of coins from rules. What counts is copied into the
// round when it starts, so nothing a creator saves later changes what players were promised.
//
//   waiting -> running -> paying -> done
//
// "paying" is entered in one step with the winners and the money, before a single coin moves. From there every
// step can be repeated: buy coins for the SOL, write down who gets what, and treasury.ts sends it.
//
// A round that is over stays "running" until its paid places are proved: every winner of runs alone was played again on our
// side and came out the same, see fair/places.ts. Nothing is set aside in that time, and it takes some minutes at most.

const WEEK = 7 * DAY
/** Monday 00:00 UTC. The first day of 1970 was a Thursday. */
export const utcWeek = (ts: number) => Math.floor((ts - 4 * DAY) / WEEK) * WEEK + 4 * DAY

export type EventRules = Omit<CupInput, 'startsAt' | 'endsAt'>
export const rulesOf = <T extends Contest | EventRules>(r: RoundRow) => JSON.parse(r.rules) as T

export interface Winner {
  wallet: string; rank: number
  /** Their part of the prize is this much of all weights together. */
  weight: string
  /** Of that, base units for winning matches. Only for coins from rules. */
  won?: string
  /** The lists they won it on. Left out: only the one of runs alone, like everything from before there were matches. */
  by?: Counts[]
}
/** not: ids of the coins from rules that this payment has left out, because their runs did not come out the same. */
export interface Plan { since: number; to: Winner[]; not?: number[] }

/** A run that ends in the last moment of a round is written down a little later, so nobody is counted before that. */
export const COUNTED_AFTER = 10 * SECOND

// ---- Start -----------------------------------------------------------------

/** What "everything this game can do" is right now. */
function countsNow(row: GameRow): Counts[] {
  const way = (roomsAt() && settingsOf(row).together?.way) || 'alone'
  return ['alone', ...(way === 'both' ? ROOM_WAYS : way === 'alone' ? [] : [way])]
}
/**
 * Where a round counts is fixed when it begins, so switching matches on or off changes no promise. Without a word about it a
 * round is for runs alone, like all from before there were matches.
 */
function promised<T extends Contest | EventRules>(row: GameRow, rules: T): T {
  const counts = rules.counts ?? countsNow(row)
  return rules.counts || counts.length === 1 ? rules : { ...rules, counts }
}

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
  const from = Math.max(last?.ends_at ?? 0, whole ? Math.max(period, beganAt(row)) : last ? now - COUNTED_AFTER : now)
  const to = (whole ? period : from) + length
  run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, capped, beside, created_at) VALUES(?,?,'contest',?,?,'running',?,?,1,?,?)`,
    `${row.id}-c-${c.id}-${minuteOf(from)}`, row.id, c.id, JSON.stringify(promised(row, c)), from, to, beside, now)
  return to
}

/** What an event sets aside: its share of the savings, as if what was paid later for older events since it was announced was still there. */
export const partOfSavings = (saved: Sum, gone: Sum, share: number): Sum => ({ quote: least(saved.quote, percentOf(saved.quote + gone.quote, share)), coin: least(saved.coin, percentOf(saved.coin + gone.coin, share)) })

/** Contests of the first day begin with the first version that the AI has built, and not in the past. */
const beganAt = (row: GameRow) => Math.max(row.launched_at ?? 0, row.prizes_at ?? 0)

/**
 * Opens the rounds of today and of this week, and starts events that are due. Cheap when there is nothing to do.
 * Before the first version of a game is out it does nothing.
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
  if (seen?.status !== 'live' || !prizesOpen(seen) || (!behind(seen) && due().length === 0) || clockOff()) return
  tx(() => {
    const row = gameById(gameId)!
    if ((row.opened_day ?? 0) > lastDay) row.opened_day = null
    if ((row.opened_week ?? 0) > lastWeek) row.opened_week = null
    if (behind(row)) {
      const { treasury, rules } = economyOf(row)
      const beside = besideOf({ rules, treasury })
      let next = Infinity
      // None of them begins before its time, unless the clock was wrong. A match has money of its own set aside, and matches.ts gives that back.
      run(`DELETE FROM rounds WHERE game_id = ? AND kind NOT IN ('event','match') AND status = 'running' AND starts_at > ?`, gameId, now + HOUR)
      for (const c of treasury.contests) {
        const length = lengthOf(c)
        if (length !== DAY && length !== WEEK) { next = Math.min(next, openNext(row, c, now, beside)); continue }
        const [opened, period] = length === DAY ? [row.opened_day, today] : [row.opened_week, week]
        // One that was added in the middle of a round starts with the next one, and one that ran for longer before ends first.
        if ((opened ?? 0) >= period || get(`SELECT 1 FROM rounds WHERE game_id = ? AND contest_id = ? AND kind = 'contest' AND status = 'running' AND ends_at > ?`, gameId, c.id, now)) continue
        run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, capped, beside, created_at) VALUES(?,?,'contest',?,?,'running',?,?,1,?,?)`,
          roundId(gameId, c.id, period), gameId, c.id, JSON.stringify(promised(row, c)), Math.max(period, beganAt(row)), period + length, beside, now)
      }
      if (paysCoins(rules)) {
        const pay = openRuleDay(gameId, now, treasury.rulePay)
        if (payHours(treasury.rulePay) < 24) next = Math.min(next, pay.ends_at)
      }
      run('UPDATE games SET opened_day = ?, opened_week = ?, next_round = ? WHERE id = ?', today, week, Number.isFinite(next) ? next : null, gameId)
    }
    for (const r of due()) {
      const rules = promised(row, rulesOf<EventRules>(r)), { name, share } = rules
      const { quote, coin } = partOfSavings(free(gameId, 'events'), laterGone(gameId, 'events', r.created_at), share)
      run(`UPDATE rounds SET status = 'running', quote = ?, coin = ?, rules = ? WHERE id = ?`, String(quote), String(coin), JSON.stringify(rules), r.id)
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
/** So many places of a list are looked at when there are several. More people than that change little about what each list gets. */
const ENOUGH = 500, ENOUGH_TEAMS = 50

/** Those of them who hold enough, all asked at the same moment. Who does not is remembered: somebody else has their place now, and that run may still have to be proved. */
async function holding(row: GameRow, wallets: string[], need: bigint): Promise<string[]> {
  if (need === 0n) return wallets
  const held = await Promise.all(wallets.map((w) => chain().coinBalance(w, row.mint!))), now = Date.now()
  return wallets.filter((w, i) => { const has = held[i]! >= need; if (!has) noteHeld(row.id, w, held[i]!, now); return has })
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
    `SELECT wallet FROM rewards WHERE status <> 'back' AND round IN (SELECT id FROM rounds WHERE game_id = ? AND contest_id = ? AND ends_at < ? AND status = 'done' ORDER BY ends_at DESC LIMIT ?)`,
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

/** Can play, but not win: the creator, the treasury itself, whoever sits this round out, and whoever was paid for it later already. */
export const barred = (row: GameRow, r: RoundRow): Set<string> =>
  new Set([...cannotWin(row), ...resting(r, r.kind === 'contest' ? rulesOf<Contest>(r).sitOut : 0), ...laterPaid(r)])

export const boardOf = (r: RoundRow) => {
  const { measure, boosts, minScore } = rulesOf<Contest | EventRules>(r)
  return { from: r.starts_at, to: r.ends_at, measure, boosts, minScore, round: r.id, ...(r.kind === 'event' ? { event: r.id } : {}) }
}

/** on: whose runs stand on it. team: a place is a whole team. */
export interface List {
  on: Counts; places: Place[]; team: boolean
  /** How many people on it count when the prize is divided between the lists. Left out: everybody on it. */
  crowd?: () => string[]
}
/**
 * The boards of a round, best first and each with somebody on it. Runs alone, teams and matches against others are never on
 * one: a match is over in minutes and a run alone may have no end, so only one of them would ever win. out: whoever cannot win.
 * proved: only places with a run that came out the same on our side. That is for the payment. The pages show everybody who can
 * still have a place, and while a round goes on that is nearly everybody.
 */
function listsOf(row: GameRow, r: RoundRow, limit: number, out: ReadonlySet<string> = barred(row, r), proved = false): List[] {
  const { measure, counts } = rulesOf<Contest | EventRules>(r), board = boardOf(r)
  // An event that is due and not opened yet, because the worker is a moment late.
  const where = counts ?? (r.status === 'waiting' ? countsNow(row) : ['alone'])
  return COUNTS.filter((c) => (measure === 'beaten' ? c === 'versus' : where.includes(c))).map((c): List => {
    const team = c === 'team' && measure !== 'total', only = { ...board, counts: [c] }
    if (c === 'alone' && judged(r)) {
      const list = standings(row, only, limit + out.size).filter((s) => !out.has(s.who.wallet))
      return { on: c, team, places: (proved ? list.filter((s) => isProved(r, s)) : list).slice(0, limit).map((s) => ({ who: [s.who], of: 1 })), crowd: () => crowdOf(row, r, only, out) }
    }
    const places = team ? teams(row, board, limit + out.size) : ranking(row, only, limit + out.size).map((s) => ({ who: [s], of: 1 }))
    return { on: c, team, places: places.map((p) => ({ ...p, who: p.who.filter((s) => !out.has(s.wallet)) })).filter((p) => p.who.length).slice(0, limit) }
  }).filter((l) => l.places.length)
}
/** The players with runs alone that count when a prize is divided: those we know, and those whose run came out the same. Many new wallets with made-up scores would move the prize away from teams and matches otherwise. */
function crowdOf(row: GameRow, r: RoundRow, board: Parameters<typeof standings>[1], out: ReadonlySet<string>): string[] {
  const who: string[] = []
  for (const s of standings(row, board, MAX_CHECKED)) {
    if (who.length >= ENOUGH) break
    if (!out.has(s.who.wallet) && (isProved(r, s) || isKnown(row.id, s.who.wallet, s.run ?? { id: '' }))) who.push(s.who.wallet)
  }
  return who
}
const walletsOf = (lists: List[]) => [...new Set(lists.flatMap((l) => l.places.flatMap((p) => p.who.map((s) => s.wallet))))]

/** Places for each list by how many people are on it. At least one each, and in total no more than there are, unless there are more lists than places. */
function placesFor(winners: number, people: number[]): number[] {
  const all = people.reduce((n, p) => n + p, 0), order = people.map((_, i) => i).sort((a, b) => people[b]! - people[a]!)
  const n = people.map((p) => Math.max(1, Math.floor((winners * p) / all)))
  const left = () => winners - n.reduce((a, b) => a + b, 0)
  for (const i of order) if (left() > 0) n[i]!++
  while (left() < 0 && n[order[0]!]! > 1) n[order[0]!]!--
  return n
}

/** won: how much of a prize is theirs. The rest stays in the pot: the parts of places nobody took, and of people in a team who cannot win. */
export interface Podium { to: Winner[]; won: (n: bigint) => bigint }
const WHOLE = 10n ** 18n
/** Written down with a winner only when matches have a part in it, see Winner. */
const onLists = (by: Counts[]) => (by.length === 1 && by[0] === 'alone' ? {} : { by })
/**
 * Who wins and what they share. With several lists each has a part of the prize, by how many people are on it, and a player
 * who is good on two of them gets both. In a team everybody gets the same. can: who holds enough.
 */
export function podium(r: RoundRow, lists: List[], can: (wallet: string) => boolean = () => true): Podium {
  const { measure, split, winners } = rulesOf<Contest | EventRules>(r)
  let able = lists.map((l) => ({ ...l, places: l.places.map((p) => ({ who: p.who.map((s) => s.wallet).filter(can), of: p.of })).filter((p) => p.who.length) })).filter((l) => l.places.length)
  const single = () => able.length === 1 && !able[0]!.team && measure !== 'beaten'
  let people: number[] = []
  if (!single()) {
    people = able.map((l) => (l.crowd ? new Set(l.crowd().filter(can)) : new Set(l.places.flatMap((p) => p.who))).size)
    // Nobody on it whom we know, and nobody with a run that came out the same: as long as it is like that it gets no part.
    able = able.filter((_, i) => people[i]! > 0)
    people = people.filter((n) => n > 0)
  }
  if (!able.length) return { to: [], won: (n) => n }
  if (single()) {
    const best = able[0]!.places.slice(0, winners), w = weights(split, best.length)
    return { to: best.map((p, i) => ({ wallet: p.who[0]!, rank: i + 1, weight: String(w[i]), ...onLists([able[0]!.on]) })), won: (n) => n }
  }
  const all = people.reduce((n, p) => n + p, 0), room = placesFor(winners, people)
  const to = new Map<string, { rank: number; weight: bigint; by: Counts[] }>()
  able.forEach((l, i) => {
    const got = new Set<string>(), best: { who: string[]; of: number }[] = []
    for (const p of l.places) {
      // Whoever is in two teams that win has the better place, and only that. The first team always fits.
      const who = p.who.filter((w) => !got.has(w))
      if (!who.length) continue
      if (got.size && got.size + who.length > room[i]!) break
      best.push({ who, of: p.of })
      for (const w of who) got.add(w)
    }
    // Two friends in an empty game would share the whole prize for having beaten each other, so there a place that is free keeps its part.
    const w = weights(split, measure === 'beaten' ? Math.max(room[i]!, best.length) : best.length), sum = w.reduce((a, b) => a + b, 0n)
    best.forEach((p, n) => {
      const weight = (WHOLE * BigInt(people[i]!) * w[n]!) / (BigInt(all) * sum * BigInt(p.of))
      for (const wallet of p.who) { const had = to.get(wallet); to.set(wallet, { rank: Math.min(had?.rank ?? n + 1, n + 1), weight: weight + (had?.weight ?? 0n), by: [...(had?.by ?? []), l.on] }) }
    })
  })
  const part = [...to.values()].reduce((n, x) => n + x.weight, 0n)
  return { to: [...to].map(([wallet, x]) => ({ wallet, rank: x.rank, weight: String(x.weight), ...onLists(x.by) })).sort((a, b) => Number(BigInt(b.weight) - BigInt(a.weight)) || a.rank - b.rank), won: (n) => (n * part) / WHOLE }
}

/** The board of a round without those who cannot win. What they hold is only looked up when the round is paid. With several lists whoever gets the most now is first, then the others by their places. */
export function boardView(row: GameRow, r: RoundRow, limit: number): { board: ScoreRow[]; /** How many lists have somebody on them. */ lists: number } {
  const lists = listsOf(row, r, limit)
  if (lists.length <= 1 && !lists[0]?.team) return { board: lists.flatMap((l) => l.places.map((p) => p.who[0]!)), lists: lists.length }
  const rows = new Map<string, ScoreRow>()
  const seen = lists.flatMap((l) => l.places.flatMap((p, i) => p.who.map((s) => ({ s, i })))).sort((a, b) => a.i - b.i || b.s.score - a.s.score)
  for (const { s } of seen) if (!rows.has(s.wallet)) rows.set(s.wallet, s)
  const first = podium(r, lists).to.map((w) => w.wallet)
  return { board: [...new Set([...first, ...rows.keys()])].slice(0, limit).map((w) => rows.get(w)!), lists: lists.length }
}
/** What each winner of a round would get of this prize, as its board says now. taken: it is only the part that was won, see wonNow(). */
export function sharesNow(row: GameRow, r: RoundRow, prize: bigint, taken = false): { wallet: string; rank: number; coin: bigint }[] {
  const { to, won } = podium(r, listsOf(row, r, ENOUGH)), sum = sumOf(to), all = taken ? prize : won(prize)
  return to.map((w) => ({ wallet: w.wallet, rank: w.rank, coin: (all * BigInt(w.weight)) / sum }))
}
/** What a round that is over takes out of its pot: less than its prize when places stayed free. */
export const wonNow = (row: GameRow, r: RoundRow, prize: Sum): Sum => { const { won } = podium(r, listsOf(row, r, ENOUGH)); return { quote: won(prize.quote), coin: won(prize.coin) } }

/** With this few players a round is easy to have to oneself. Whoever wins one has beaten somebody. */
export const needsCrowd = (r: RoundRow) => isShortRound(r) || (r.kind === 'event' && r.ends_at - r.starts_at < LONG_EVENT)
/** The creator and the treasury are nobody's competition. Those who sit out were there too. */
const rivals = (row: GameRow, r: RoundRow, limit: number, proved = false) => listsOf(row, r, limit, cannotWin(row), proved)
/** Players of a round who were in a match with others, as many as a round needs at least. The rooms program has judged them. */
export const playersOfMatches = (row: GameRow, r: RoundRow): string[] => ((rulesOf<Contest | EventRules>(r).counts ?? ['alone']).some((c) => c !== 'alone') ? walletsOf(rivals(row, r, SHORT.players + 2).filter((l) => l.on !== 'alone')) : [])
/** When only teams can win, one of them alone has beaten nobody. */
const onlyTeams = (lists: List[]) => lists.every((l) => l.team)
const twoTeams = (lists: List[], can: (wallet: string) => boolean = () => true) => {
  const all = lists.flatMap((l) => l.places.map((p) => p.who.map((s) => s.wallet).filter(can))).filter((who) => who.length)
  return all.some((a, i) => all.slice(i + 1).some((b) => !b.some((w) => a.includes(w))))
}
/** How many players a round has that needs a few of them, counted a little further than that. Undefined when it needs none. When only teams can win and there are not two of them, it is never enough. */
export function rivalsNow(row: GameRow, r: RoundRow): number | undefined {
  if (!needsCrowd(r)) return undefined
  let there = rivals(row, r, SHORT.players + 2)
  if (onlyTeams(there)) there = rivals(row, r, ENOUGH_TEAMS)
  const n = walletsOf(there).length
  return onlyTeams(there) && !twoTeams(there) ? Math.min(n, SHORT.players - 1) : n
}
/** How many players win this round, as far as its board says. What they hold is only looked up when it is paid, so it can become fewer. */
export function winnersNow(row: GameRow, r: RoundRow): number {
  if ((rivalsNow(row, r) ?? SHORT.players) < SHORT.players) return 0
  return podium(r, listsOf(row, r, ENOUGH)).to.length
}

/** Who wins, the lists they won it on, and who of these holds enough. */
interface Won extends Podium { lists: List[]; can: (wallet: string) => boolean }
/** The best players with a proved run who hold enough right now. */
async function winnersOf(row: GameRow, r: RoundRow): Promise<Won> {
  const { minHold, winners } = rulesOf<Contest | EventRules>(r)
  const need = BigInt(minHold) * COIN_UNIT
  const lists = listsOf(row, r, MAX_CHECKED, undefined, true)
  if (lists.length > 1 || lists[0]?.team) return winnersOfLists(row, r, lists, need)
  const board = walletsOf(lists)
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
  const best = new Set(to.slice(0, winners)), can = (w: string) => best.has(w)
  return { ...podium(r, lists, can), lists, can }
}
/** The same with several lists, or with teams. How many people are on each decides what it gets, so more of them are asked. */
async function winnersOfLists(row: GameRow, r: RoundRow, all: List[], need: bigint): Promise<Won> {
  const lists = all.map((l) => { const crowd = l.crowd?.(); return { ...l, places: l.places.slice(0, ENOUGH), ...(crowd && { crowd: () => crowd }) } })
  const able = new Set(await holdingAll(row, [...new Set([...walletsOf(lists), ...lists.flatMap((l) => l.crowd?.() ?? [])])], need)), can = (w: string) => able.has(w)
  for (let again = 0; again < 5; again++) {
    const best = podium(r, lists, can), mine = best.to.map((w) => w.wallet), still = new Set(await holding(row, mine, need))
    if (still.size === mine.length) return { ...best, lists, can }
    for (const w of mine) if (!still.has(w)) able.delete(w)
  }
  // Somebody moves one stack of coins around while we look. Whoever did not have it goes without.
  return { ...podium(r, lists, can), lists, can }
}
async function holdingAll(row: GameRow, wallets: string[], need: bigint): Promise<string[]> {
  const have: string[] = []
  for (let at = 0; at < wallets.length; at += AT_ONCE) have.push(...await holding(row, wallets.slice(at, at + AT_ONCE), need))
  return have
}

/** How many players of a round could win and have shown it, counted up to `enough`. When only teams can win, there must be two of them without a player in both. */
async function crowd(row: GameRow, r: RoundRow, enough: number): Promise<number> {
  const need = BigInt(rulesOf<Contest | EventRules>(r).minHold) * COIN_UNIT
  const lists = rivals(row, r, MAX_CHECKED, true), board = walletsOf(lists)
  if (onlyTeams(lists)) {
    const able = await holdingAll(row, walletsOf(lists.map((l) => ({ ...l, places: l.places.slice(0, ENOUGH_TEAMS) }))), need)
    // All at the same moment, as below.
    const still = new Set(await holding(row, able, need))
    return twoTeams(lists, (w) => still.has(w)) ? still.size : 0
  }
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

/** In front of the run in the `ref` of a hit for winning a match. */
export const WON = 'won:'

/** Everybody who earned coins from rules in that time and still holds enough. In a random order, so nobody can send one stack of coins ahead of the count. bad: coins of runs that did not come out the same. They are not paid here. */
async function claimantsOf(row: GameRow, r: RoundRow, bad: BadClaim[]): Promise<Winner[]> {
  const need = BigInt((JSON.parse(r.rules) as Treasury['rulePay']).minHold) * COIN_UNIT
  const claims = new Map<string, bigint>(), wins = new Map<string, bigint>(), not = new Set(bad.flatMap((b) => b.hits)), had = laterPaid(r)
  for (const h of all<{ id: number; wallet: string; coin: string; win: number }>(`SELECT id, wallet, coin, ref LIKE '${WON}%' win FROM rule_hits WHERE game_id = ? AND day = ? AND status = 'counted' AND coin <> '0' ORDER BY id`, row.id, r.starts_at)) {
    if (not.has(h.id)) continue
    claims.set(h.wallet, (claims.get(h.wallet) ?? 0n) + BigInt(h.coin))
    if (h.win) wins.set(h.wallet, (wins.get(h.wallet) ?? 0n) + BigInt(h.coin))
  }
  const queue = [...claims.keys()].filter((w) => !cannotWin(row).has(w) && !had.includes(w)).map((w) => ({ w, at: Math.random() })).sort((a, b) => a.at - b.at).map((x) => x.w)
  const to: Winner[] = []
  for (let i = 0; i < queue.length; i += AT_ONCE) {
    for (const wallet of await holding(row, queue.slice(i, i + AT_ONCE), need)) to.push({ wallet, rank: 0, weight: String(claims.get(wallet)!), ...(wins.has(wallet) ? { won: String(wins.get(wallet)) } : {}) })
  }
  return to
}

// ---- What can leave the prize pot in 24 hours ------------------------------------

/** A match is over in minutes, so its prize counts with the short contests. */
const isShortRound = (r: Pick<RoundRow, 'kind' | 'rules'>) => r.kind === 'match' || (r.kind === 'contest' && isShort(rulesOf<Contest>(r as RoundRow)))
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
  const since = Math.min(...open.map((r) => r.starts_at)), some = open.length ? laterGone(gameId, 'prizes', since) : NOTHING.all, any = some.quote > 0n || some.coin > 0n
  const unpaid = open.map((r): Unpaid => {
    const { every, step, share } = JSON.parse(r.rules) as Contest
    return { every, step, share, endsAt: r.ends_at, capped: r.capped === 1, beside: r.beside, ...(any && { gone: laterGone(gameId, 'prizes', r.starts_at) }), passed: isShort({ every, step }) ? passedBefore(gameId, r.contest_id!, r.starts_at, before) : 0 }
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
export function rulesPart(gameId: string, r: Pick<RoundRow, 'rules' | 'starts_at' | 'ends_at' | 'capped'>, pot: Sum, { rounds, before }: { rounds?: ContestRound[]; before?: Settled } = {}): Sum {
  const ahead = [...contestPrizes(gameId, pot, { rounds, before }).values()].map((p) => ({ r: p.r, prize: p }))
  return rulesTake(JSON.parse(r.rules) as Treasury['rulePay'], pot, r.capped ? taken(gameId, r.ends_at, before) : NOTHING, { last: lastOfDay(r), capped: r.capped === 1, end: r.ends_at, ahead, gone: laterGone(gameId, 'prizes', r.starts_at) })
}
/** What rules pay with that part: what was earned and no more, so only what is missing is bought, with a little room for the price. A few coins can cost less than the smallest purchase that makes sense, and the rest of those stays in the pot. */
export function forEarned(row: GameRow, part: Sum, earned: bigint): Sum {
  const coin = least(part.coin, earned)
  return { coin, quote: least(part.quote, costOf(row, earned - coin)) }
}
/** SOL that surely buys so many coins, and never less than the smallest purchase. */
export function costOf(row: GameRow, coin: bigint): bigint {
  const cost = BigInt(Math.ceil((Number(coin) / Number(COIN_UNIT)) * row.price_quote * 1e9 * 1.1))
  return cost === 0n || cost > DUST ? cost : DUST
}

/** Of the coins for wins one player gets a fifth of what rules can pay at most. Whoever wins every match in a small game would take the whole day otherwise. */
const beyond = (w: Winner, reach: bigint) => { const won = BigInt(w.won ?? 0); return won > reach / 5n ? won - reach / 5n : 0n }
/** No claim counts for more than all rules together can pay that day. Otherwise one giant promise would leave nothing of everybody else's. */
function withinReach(to: Winner[], pot: { quote: bigint; coin: bigint }, price: number): Winner[] {
  const reach = pot.coin + (price > 0 ? BigInt(Math.floor(Number(pot.quote) / 1e9 / price)) * COIN_UNIT : 0n)
  return reach > 0n ? to.map((w) => ({ ...w, weight: String(least(BigInt(w.weight) - beyond(w, reach), reach)) })) : to
}

// ---- End ---------------------------------------------------------------------

const sumOf = (to: Winner[]) => to.reduce((n, w) => n + BigInt(w.weight), 0n)
const WAIT_FOR_COINS = 2 * HOUR

/** A contest of ten minutes would fill the list of what happened in a game all by itself. Its winners stand in the results anyway. */
const said = (gameId: string) => get(`SELECT 1 FROM events WHERE game_id = ? AND type = 'round' AND ts > ? ORDER BY id DESC LIMIT 1`, gameId, Date.now() - HOUR) !== undefined

export function finished(row: GameRow, r: RoundRow, text: string | null) {
  // Whatever is left of what was set aside is free again.
  run(`UPDATE rounds SET status = 'done', quote = '0', coin = '0' WHERE id = ?`, r.id)
  if (r.kind === 'rules' && !isLater(r)) run(`UPDATE rule_hits SET status = 'closed' WHERE game_id = ? AND day = ? AND status = 'counted' AND coin <> '0'`, row.id, r.starts_at)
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

/** Fixes who wins and what they share. Returns the round as it is now, null when nobody won, or 'waits' when somebody has to be proved first. */
async function settleWinners(row: GameRow, r: RoundRow): Promise<RoundRow | null | 'waits'> {
  const bad = r.kind === 'rules' ? badClaims(row, r) : [], is = r.kind === 'rules' ? null : await winnersOf(row, r)
  let { to, won }: Podium = is ?? { to: await claimantsOf(row, r, bad), won: (n) => n }
  const short = isShortRound(r)
  // One team can have winners enough and nobody to beat.
  const few = () => to.length < SHORT.players || onlyTeams(rivals(row, r, 1, true))
  const there = needsCrowd(r) && few() ? await crowd(row, r, SHORT.players) : SHORT.players, lonely = there < SHORT.players
  // Somebody has sold their coins, and whoever has the place now has not shown a run yet.
  if (is && !lookAt(row, r).ready) return 'waits'
  if (lonely) to = []
  // Who would have won with a run that did not come out the same. Nothing is set aside for them.
  const others: { list: Doubtful[]; more: number } = is ? await doubtful(row, r) : { list: [], more: 0 }
  const holds = new Set(bad.length ? await holdingAll(row, bad.map((b) => b.wallet), BigInt((JSON.parse(r.rules) as Treasury['rulePay']).minHold) * COIN_UNIT) : [])
  const lack = to.length || others.list.length || bad.length ? await shortage(row) : NOTHING.all
  await notePaidHolding(row, r, to)
  const next = tx((): RoundRow | null | 'waits' => {
    // Another worker may have been here in the meantime: one that was asleep does not know yet that a new one took over.
    if (statusOf(r) !== 'running') return null
    // Or it has found that one of these runs is a copy.
    if (is && judged(r) && to.some((w) => (w.by ?? ['alone']).includes('alone') && !stillProved(r, w.wallet))) return 'waits'
    /** All that this round could pay now. */
    const whole = (): Sum => {
      if (r.kind === 'event') return { quote: atLeastZero(BigInt(r.quote) - lack.quote), coin: atLeastZero(BigInt(r.coin) - lack.coin) }
      const inPot = free(row.id, 'prizes'), pot = { quote: inPot.quote - lack.quote, coin: inPot.coin - lack.coin }, rounds = upTo(unpaidRounds(row.id), r)
      return r.kind === 'contest' ? contestPrizes(row.id, pot, { rounds }).get(r.id)! : rulesPart(row.id, r, pot, { rounds })
    }
    // Coins of runs that did not come out the same are not owed any more, also not by the next payment.
    for (const id of bad.flatMap((b) => b.hits)) run(`UPDATE rule_hits SET status = 'closed' WHERE id = ? AND status = 'counted'`, id)
    const all = others.list.length || bad.length ? whole() : null, claims = sumOf(to), paid = settle(bad.flatMap((b) => b.hits))
    if (all && is) writeDoubts(row, r, others.list, { ...is, there, whole: all, paid })
    if (all && bad.length) writeRuleDoubts(row, r, bad.map((b) => ({ ...b, holds: holds.has(b.wallet) })), { whole: all, claims })
    if (others.more) moreDoubts(r, others.more)
    return paid
  })
  return next

  /** not: coins from rules that are left out. */
  function settle(not: number[]): RoundRow | null {
    if (to.length === 0) {
      const why = others.list.length ? 'We could not confirm the runs that would have won, and a person looks at them' : lonely ? `It had fewer than ${SHORT.players} players who could win` : 'Nobody won'
      if (short) passOn(r)
      else finished(row, r, r.kind === 'event' ? `The event “${rulesOf<EventRules>(r).name}” is over. ${why}, so its prize goes back into the savings for events.` : null)
      return null
    }
    let quote = won(BigInt(r.quote) - lack.quote)
    let coin = won(BigInt(r.coin) - lack.coin)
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
      const whole = r.kind === 'contest' ? contestPrizes(row.id, pot, { rounds }).get(r.id)! : rulesPart(row.id, r, pot, { rounds })
      const most = { quote: won(whole.quote), coin: won(whole.coin) }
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
    ;({ to, quote, coin } = underCap(row, r, to, { quote, coin }))
    if (!to.length) {
      if (short) passOn(r)
      else finished(row, r, `${titleOf(r)}: no winner held coins of this game from their run to the end, so the prize stays in its pot.`)
      return null
    }
    const next: RoundRow = { ...r, status: 'paying', quote: String(quote > 0n ? quote : 0n), coin: String(coin > 0n ? coin : 0n), plan: JSON.stringify({ since: Date.now(), to, ...(not.length && { not }) } satisfies Plan) }
    run(`UPDATE rounds SET status = 'paying', quote = ?1, coin = ?2, took_quote = ?1, took_coin = ?2, settled_at = ?3, plan = ?4 WHERE id = ?5`, next.quote, next.coin, Date.now(), next.plan, r.id)
    return next
  }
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
  if (!isLater(r) && BigInt(r.coin) < MIN_PRIZE && BigInt(r.quote) >= DUST) addEvent(row.id, 'warn', 'round', `The coins for “${titleOf(r)}” could not be bought, so the money stays in its pot.`)
}

export const titleOf = (r: RoundRow) => (r.kind === 'rules' ? `Coins from rules${isLater(r) ? ', paid later' : ''}` : r.kind === 'match' ? 'A match with others' : rulesOf<Contest | EventRules>(r).name)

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
    const sum = sumOf(to), later = isLater(r)
    // In a payment that comes later the weight is what this player would have got then.
    const prize = r.kind === 'rules' || r.kind === 'match' || later ? least(BigInt(r.coin), sum) : BigInt(r.coin)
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
    if (later) {
      // Nothing could be bought for it, so it is as if nobody had pressed anything.
      if (paid === 0) notBought(r)
      return finished(row, r, paid === 0 ? null : `${titleOf(r)}: ${coins} for a run that a person of this site has looked at.`)
    }
    finished(row, r, paid === 0 ? (r.kind === 'event' ? `The event “${titleOf(r)}” is over. There was no prize to pay out.` : null)
      : r.kind === 'rules' ? `Rules paid ${coins} to ${paid === 1 ? 'one player' : `${paid} players`}.`
        : `${titleOf(r)}: ${paid === 1 ? 'the winner gets' : `the ${paid} best players share`} ${coins}.`)
  })
}

/** The prize of a match has the id of the match in its name. */
export const prizeRound = (match: string) => `m-${match}`
/**
 * The prize of a match goes back into the pot, and nobody has used up anything. One that was paid after the copy was made from
 * which this database came back stays as it is: it is written down with its winner, whatever is known about the match.
 */
export function releaseMatch(match: string): void {
  tx(() => {
    const id = prizeRound(match)
    run(`UPDATE rounds SET status = 'done', quote = '0', coin = '0', took_quote = '0', took_coin = '0', settled_at = NULL WHERE id = ? AND kind = 'match' AND status = 'running'`, id)
    run(`DELETE FROM prize_seats WHERE match_id = ?1 AND NOT EXISTS (SELECT 1 FROM rewards w WHERE w.game_id = prize_seats.game_id AND w.round = ?2) AND NOT EXISTS (SELECT 1 FROM rounds WHERE id = ?2 AND status = 'paying')`, match, id)
  })
}

/** Live games in which a round starts, ends or waits for its coins. Short, whatever the number of games and of old rounds. */
export function dueGames(now = Date.now()): GameRow[] {
  if (!payoutsOn() || clockOff()) return []
  // While payouts are stopped, new rounds still start. Everything else waits, and must not be asked about every two seconds.
  return all<GameRow>(`SELECT * FROM games WHERE status = 'live' AND prizes_at IS NOT NULL AND config IS NULL AND id IN (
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
    AND NOT EXISTS (SELECT 1 FROM fair_doubts x WHERE x.round_id = rounds.id)
    AND NOT EXISTS (SELECT 1 FROM rewards x WHERE x.game_id = rounds.game_id AND x.round = rounds.id) AND NOT EXISTS (SELECT 1 FROM moves x WHERE x.game_id = rounds.game_id AND x.round_id = rounds.id)
    AND ends_at < (SELECT MAX(x.ends_at) FROM rounds x WHERE x.game_id = rounds.game_id AND x.contest_id IS rounds.contest_id AND x.kind = rounds.kind)
    ORDER BY ends_at LIMIT 10000)`, DAY, now - 2 * DAY).changes

/** So many rounds of one contest that wait are looked at in one pass. */
const LOOKED_AT = 5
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
    // Matches have nothing to do with each other: one that cannot be paid now holds up no other one.
    const list = over(), kindOf = (r: RoundRow) => r.contest_id ?? (r.kind === 'match' ? r.id : r.kind)
    if (list.length === 0) return
    let trouble: unknown
    // Who sits out the next round of a contest depends on the one before it, and coins from rules move on to the next payment.
    const stuck = new Set<string>()
    /** Whether the places that pay are proved. This pass comes every two seconds, so a round that waits asks nothing of Solana. */
    const ready = async (r: RoundRow) => r.status === 'paying' || r.kind === 'match' || (r.kind === 'rules' ? claimsProved(row, r) : provedYet(row, r))
    // A few of each contest are enough. After payouts were stopped there can be hundreds, and those behind wait for the first one anyway.
    const seen = new Map<string, number>()
    let some = false
    for (const r of list) {
      const n = seen.get(kindOf(r)) ?? 0
      seen.set(kindOf(r), n + 1)
      if (r.status === 'running' && n >= LOOKED_AT) continue
      if (await ready(r)) some ||= !stuck.has(kindOf(r)); else stuck.add(kindOf(r))
    }
    if (!some) return
    stuck.clear()
    // It may turn out that one of them was paid already.
    await compareBooks(gameId)
    for (const r of over()) {
      // Somebody has stopped payouts in the meantime, or the clock has jumped.
      if (payoutsHeld() || clockOff()) break
      if (stuck.has(kindOf(r)) && !isLater(r)) continue
      // The rooms program should have said long ago how it ended. A match has no board, so nobody can have won it here.
      if (r.kind === 'match' && r.status === 'running') { releaseMatch(r.id.slice(prizeRound('').length)); continue }
      try {
        const now = r.status === 'paying' ? r : (await ready(r)) ? await settleWinners(row, r) : 'waits'
        if (now === 'waits') { stuck.add(kindOf(r)); continue }
        if (!now) continue
        if (BigInt(now.quote) > 0n) await buyPrize(row, now)
        bookRound(row, get<RoundRow>('SELECT * FROM rounds WHERE id = ?', r.id)!)
      } catch (e) {
        trouble ??= e
        stuck.add(kindOf(r))
      }
    }
    if (trouble) throw trouble
  })
}
