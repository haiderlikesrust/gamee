import { createHash } from 'node:crypto'
import { SIGNS } from '../../fair'
import { ROUND_LINES as LINES, RUN_LINES, WENT, type PrizeBack } from '../../fair-wire'
import { isShort, laterTake, SHORT, type Sum } from '../../limits'
import type { Contest, Treasury } from '../../types'
import { standings, type Place, type Standing } from '../boards'
import { chain } from '../chain'
import { all, get, kvGet, kvSet, run, tx, type GameRow, type RoundRow } from '../db'
import { tradeFees } from '../fees'
import { fail } from '../http'
import { COIN_UNIT, economyOf, gameById, worthUsd } from '../lookup'
import { DAY, HOUR, MINUTE, oneAtATime } from '../rate'
import { barred, contestPrizes, costOf, forEarned, partOfSavings, podium, rulesOf, rulesPart, taken, tooLittle, type EventRules, type List, type Plan, type Podium } from '../rounds'
import { nameOfPrize } from '../rulebook'
import { payoutsHeld } from '../stops'
import { DUST, free, least, MIN_PRIZE, potOf, shortage } from '../treasury'
import { capPart } from './hold'
import { isProved, judged } from './places'
import { aloneIn, isKnown, noteHeld, wantRun, type FairRun } from './runs'
import { fairSince } from './seeds'

// Runs that would have won and were not paid, because they did not come out the same on our side, had no tape, or came so
// many at once that we did not get to them. Somebody else has the place, and no coins are set aside for them. The owner sees
// each with what it would have won. "Pay" is a new payment out of the same pot: a small round of its own that goes the way
// every prize goes, and that takes only what is left after everybody else. Nobody is called a cheater, also not in here:
// about three honest runs in a hundred come out differently.
//
//   open -> paid    the owner said yes, and a round "<game>-p-<id>" pays it
//   open -> no      the owner said no
//   open -> over    nobody decided in thirty days
//
// Nothing here writes the ledger and nothing here sends anything.

export type Why = NonNullable<FairRun['out']> | 'late'
export interface Doubt {
  id: string; game_id: string; round_id: string; wallet: string; kind: 'place' | 'rules'; pot: 'prizes' | 'events'; version_n: number | null; place: number; runs: string; score: number | null; ours: number | null
  quote: string; coin: string; coins_then: string; whole: string | null; got: string; why: Why; reasons: string; notes: string; came: 'same' | 'other' | null
  state: 'open' | 'paid' | 'no' | 'over'; at: number; decided_at: number | null; decided_by: string | null
}

/** The same again after a restore, so paying it a second time would be the same payment and not another one. */
export const doubtId = (roundId: string, wallet: string) => createHash('sha256').update(roundId + wallet).digest('hex').slice(0, 16)
/** contest_id of the rounds that pay later. They are nobody's next round and no round of the rules. */
export const PAID_LATER = 'later!'
export const isLater = (r: Pick<RoundRow, 'contest_id'>) => r.contest_id === PAID_LATER
const LATER_ROUND = /^-(e-)?p-([0-9a-f]{16})$/
/** Events have "-e-" in front of everything, because after a restore the pot of a payment is read from its id. */
const roundOf = (d: Pick<Doubt, 'id' | 'game_id' | 'pot'>) => `${d.game_id}-${d.pot === 'events' ? 'e-' : ''}p-${d.id}`
export const laterRound = (gameId: string, roundId: string): { event: boolean; doubt: string } | null => {
  const m = roundId.startsWith(gameId) ? LATER_ROUND.exec(roundId.slice(gameId.length)) : null
  return m ? { event: m[1] !== undefined, doubt: m[2]! } : null
}
export const doubtOf = (id: string) => get<Doubt>('SELECT * FROM fair_doubts WHERE id = ?', id)

/** The database came back from a copy at some time. Only then can somebody have been paid later for a round that is still open here. */
const restored = () => kvGet('books.report') !== undefined
const hasPayment = (gameId: string, id: string) => get('SELECT 1 FROM rewards WHERE id IN (?,?)', `${gameId}-p-${id}-1`, `${gameId}-e-p-${id}-1`) !== undefined
/** Who has been paid later for this round already. They cannot win it a second time. */
export function laterPaid(r: Pick<RoundRow, 'id' | 'game_id'>): string[] {
  if (!restored()) return []
  return all<{ wallet: string }>(`SELECT DISTINCT w.wallet FROM rounds x JOIN rewards w ON w.game_id = x.game_id AND w.round = x.id WHERE x.game_id = ? AND x.contest_id = '${PAID_LATER}'`, r.game_id).map((x) => x.wallet).filter((w) => hasPayment(r.game_id, doubtId(r.id, w)))
}

// ---- Who would have won ---------------------------------------------------------------------

const FAR = 5000

export interface Doubtful { wallet: string; score: Place['who'][number]; runs: string[]; why: Why; since: number }
const whyOf = (r: RoundRow, id: string): Why | null => get<{ why: Why | null }>(`SELECT COALESCE(f.out, CASE WHEN l.run_id IS NOT NULL THEN 'late' END) why FROM fair_runs f LEFT JOIN fair_late l ON l.round_id = ? AND l.run_id = f.run_id WHERE f.run_id = ?`, r.id, id)?.why ?? null
/** The runs that would bring this wallet its place if all of them counted, and why the first of them does not. */
function wouldBe(r: RoundRow, s: Standing): Pick<Doubtful, 'runs' | 'why'> | null {
  if (s.run) { const why = whyOf(r, s.run.id); return why && { runs: [s.run.id], why } }
  const runs = all<{ id: string }>(`SELECT f.run_id id FROM fair_runs f JOIN runs x ON x.id = f.run_id WHERE f.game_id = ? AND f.wallet = ? AND x.accepted = 1 AND x.ended_at >= ? AND x.ended_at < ?
    AND (f.out IS NOT NULL OR EXISTS (SELECT 1 FROM fair_late l WHERE l.round_id = ? AND l.run_id = f.run_id)) ORDER BY x.score DESC LIMIT 40`, r.game_id, s.who.wallet, r.starts_at, r.ends_at, r.id).map((x) => x.id)
  return runs.length ? { runs, why: whyOf(r, runs[0]!)! } : null
}
const taped = (runId: string) => get('SELECT 1 FROM fair_runs f JOIN fair_tapes t ON t.visit = f.visit AND t.nth = f.nth WHERE f.run_id = ?', runId) !== undefined

/**
 * Whoever would have a paid place if their run had come out the same, best first, and only those who hold enough at this
 * moment. When there are too many, players we know come first, then those with a tape, then one wallet of each connection in
 * turn. more: how many are not in it.
 */
export async function doubtful(row: GameRow, r: RoundRow): Promise<{ list: Doubtful[]; more: number }> {
  const board = judged(r) ? aloneIn(r) : null
  if (!board) return { list: [], more: 0 }
  const { winners, minHold, holdCap } = rulesOf<Contest | EventRules>(r), out = barred(row, r)
  const counting = new Map(standings(row, board, FAR).map((s) => [s.who.wallet, s]))
  const found: Doubtful[] = []
  let places = 0
  for (const s of standings(row, { ...board, round: undefined, runs: 'all' }, FAR)) {
    const { wallet, score } = s.who, now = counting.get(wallet)
    if (out.has(wallet)) continue
    if (now?.who.score === score) { if (isProved(r, now) && ++places >= winners) break; continue }
    const is = wouldBe(r, s)
    if (is) found.push({ wallet, score: s.who, ...is, since: get<{ at: number }>('SELECT MIN(started_at) at FROM runs WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(is.runs))!.at })
  }
  const seats = new Map<string, number>(), rank = new Map<string, number>()
  if (found.length > LINES) for (const d of found) {
    const from = get<{ visitor: string | null }>('SELECT s.visitor FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = ?', d.runs[0]!)?.visitor ?? d.wallet, nth = seats.get(from) ?? 0
    seats.set(from, nth + 1)
    rank.set(d.wallet, (Number(!isKnown(row.id, d.wallet, { id: d.runs[0]! })) * 2 + Number(!taped(d.runs[0]!))) * FAR + nth)
  }
  const list = (found.length > LINES ? found.toSorted((a, b) => rank.get(a.wallet)! - rank.get(b.wallet)!) : found).slice(0, LINES), more = found.length - list.length
  if (!minHold && !holdCap) return { list, more }
  const need = BigInt(minHold) * COIN_UNIT, holds = new Set<string>()
  for (let i = 0; i < list.length; i += 25) {
    const some = list.slice(i, i + 25), held = await Promise.all(some.map((d) => chain().coinBalance(d.wallet, row.mint!))), now = Date.now()
    some.forEach((d, n) => { noteHeld(row.id, d.wallet, held[n]!, now); if (held[n]! >= need) holds.add(d.wallet) })
  }
  return { list: list.filter((d) => holds.has(d.wallet)), more }
}
export const moreDoubts = (r: RoundRow, n: number) => void run('UPDATE fair_rounds SET more = more + ? WHERE round_id = ?', n, r.id)

/** The lists of a round with one wallet put back where its run would stand. */
function withHim(lists: List[], d: Doubtful): List[] {
  const place: Place = { who: [d.score], of: 1 }, had = lists.find((l) => l.on === 'alone')
  const behind = (p: Place) => p.who[0]!.score < d.score.score || (p.who[0]!.score === d.score.score && p.who[0]!.ts > d.score.ts)
  const rest = (had?.places ?? []).filter((p) => p.who[0]!.wallet !== d.wallet), at = rest.findIndex(behind), crowd = had?.crowd?.() ?? []
  const alone: List = { on: 'alone', team: false, places: at < 0 ? [...rest, place] : rest.toSpliced(at, 0, place), crowd: () => [...crowd, d.wallet] }
  return had ? lists.map((l) => (l === had ? alone : l)) : [alone, ...lists]
}

/** What is left of SOL and coins when the SOL is turned into coins, at the price of now. Without the fee for that, like everything a page shows. */
export const inCoins = (row: GameRow, { quote, coin }: Sum): bigint => {
  const sol = quote >= DUST ? (quote * BigInt(10_000 - tradeFees().totalBps)) / 10_000n : 0n
  return coin + (row.price_quote > 0 ? BigInt(Math.floor(Number(sol) / 1e9 / row.price_quote)) * COIN_UNIT : 0n)
}

interface Settled { lists: List[]; can: (wallet: string) => boolean; /** Players who could win and have shown it, as far as a round needs some. */ there: number; /** All that this round could pay. */ whole: Sum; paid: RoundRow | null }
/** Writes down who would have won how much. Call it in the transaction that settles the round. */
export function writeDoubts(row: GameRow, r: RoundRow, list: Doubtful[], { lists, can, there, whole, paid }: Settled): void {
  const short = r.kind === 'contest' && isShort(rulesOf<Contest>(r)), to = paid ? (JSON.parse(paid.plan!) as Plan).to : [], sum = to.reduce((n, w) => n + BigInt(w.weight), 0n)
  // The people on a list are asked for again and again here, and they do not change.
  const onList = new Set(lists.filter((l) => l.on === 'alone').flatMap((l) => l.places.map((p) => p.who[0]!.wallet)))
  // Too few people to win against, and a round passes its prize on. Runs that a game or we are at fault for can be the people that were missing.
  const crowd = new Set(list.filter((d) => !onList.has(d.wallet) && (d.why === 'other' || d.why === 'late' || d.why === 'lost')).map((d) => d.wallet))
  const total = inCoins(row, whole), fixed = lists.map((l) => { const crowd = l.crowd?.(); return { ...l, places: l.places.filter((p) => p.who.some((s) => can(s.wallet))), ...(crowd && { crowd: () => crowd }) } })
  for (const d of list) {
    if (there + crowd.size + Number(!onList.has(d.wallet) && !crowd.has(d.wallet)) < SHORT.players) continue
    const is: Podium = podium(r, withHim(fixed, d), (w) => w === d.wallet || can(w)), mine = is.to.find((w) => w.wallet === d.wallet)
    const all: Sum = { quote: is.won(whole.quote), coin: is.won(whole.coin) }
    if (!mine || (short && tooLittle(row, all, is.to.length))) continue
    const weights = is.to.reduce((n, w) => n + BigInt(w.weight), 0n), cut = (n: bigint) => (n * BigInt(mine.weight)) / weights
    const part = capPart(row, r, d.wallet, d.since, { quote: cut(all.quote), coin: cut(all.coin) })
    // With another run they may have a place all the same, and only what is missing is in question.
    const got = to.find((w) => w.wallet === d.wallet), has = (n: bigint) => (got && sum ? (n * BigInt(got.weight)) / sum : 0n)
    const quote = part.quote - has(BigInt(paid?.took_quote ?? paid?.quote ?? 0)), coin = part.coin - has(BigInt(paid?.took_coin ?? paid?.coin ?? 0))
    write(row, r, { wallet: d.wallet, kind: 'place', place: mine.rank, runs: d.runs, why: d.why, reasons: reasonsOf(d.runs, d.why), whole: total, money: { quote: quote > 0n ? quote : 0n, coin: coin > 0n ? coin : 0n } })
  }
}

interface Line { wallet: string; kind: Doubt['kind']; place: number; runs: string[]; why: Why; reasons: string[]; money: Sum; /** Never more than this many coins. */ most?: bigint; /** What the round could pay to all, in coins. */ whole?: bigint }
function write(row: GameRow, r: Pick<RoundRow, 'id' | 'kind'>, l: Line, now = Date.now()): void {
  const then = inCoins(row, l.money), coins = l.most !== undefined ? least(then, l.most) : then
  if (coins < MIN_PRIZE) return
  const id = doubtId(r.id, l.wallet), first = l.runs[0], old = doubtOf(id)
  if (old) {
    // Coins from rules of one payment: some were left out when it was settled, and now the rest is as well.
    if (old.state === 'open') run('UPDATE fair_doubts SET quote = ?, coin = ?, coins_then = ?, runs = ?, reasons = ? WHERE id = ?', String(BigInt(old.quote) + l.money.quote), String(BigInt(old.coin) + l.money.coin), String(BigInt(old.coins_then) + coins),
      JSON.stringify([...new Set([...JSON.parse(old.runs) as string[], ...l.runs])]), JSON.stringify([...new Set([...JSON.parse(old.reasons) as string[], ...l.reasons])]), id)
    return
  }
  const of = first ? get<{ score: number | null; ours: number | null; version_n: number }>('SELECT r.score, f.ours, s.version_n FROM runs r JOIN sessions s ON s.id = r.session_id LEFT JOIN fair_runs f ON f.run_id = r.id WHERE r.id = ?', first) : undefined
  // After a restore it can have been paid already, and then nobody has to look again.
  const paid = hasPayment(row.id, id)
  run(`INSERT INTO fair_doubts(id, game_id, round_id, wallet, kind, pot, version_n, place, runs, score, ours, quote, coin, coins_then, whole, why, reasons, notes, state, at, decided_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, row.id, r.id, l.wallet, l.kind, potOf(r), of?.version_n ?? row.version_n, l.place, JSON.stringify(l.runs), l.kind === 'place' ? of?.score ?? null : null, of?.ours ?? null, String(l.money.quote), String(l.money.coin), String(coins), l.whole === undefined ? null : String(l.whole),
    l.why, JSON.stringify(l.reasons), JSON.stringify(notesOn(row.id, r.id, l.wallet, now)), paid ? 'paid' : 'open', now, paid ? now : null)
  // Whatever we do not know yet is still played when the machine has nothing else to do.
  for (const run_id of l.runs) if (get('SELECT 1 FROM fair_runs WHERE run_id = ? AND asked = 0', run_id)) wantRun(row, { run_id, wallet: l.wallet }, now)
}

const times = (n: number, one: string, more: string) => (n === 1 ? one : more.replace('#', n.toLocaleString('en-US')))
/** For the owner, in sentences. */
const WHY: Record<Why, [one: string, more: string]> = {
  other: ['Played again on our side, the run gave another score.', '# of its runs gave another score when we played them again.'],
  none: ['There is no tape of this run, so it could not be played again.', 'There are no tapes of # of its runs, so they could not be played again.'],
  lost: ['We had the tape of this run and lost it.', 'We had the tapes of # of its runs and lost them.'],
  late: ['We did not get to this run in time.', 'We did not get to # of its runs in time.'],
  clock: ['The time on its tape and the time on our clock do not fit.', 'The time on the tapes of # of its runs does not fit our clock.'],
  lie: ['Its tape does not fit what we know about this run.', 'The tapes of # of its runs do not fit what we know about them.'],
  copy: ['Its presses came at the same moments as in another run.', 'The presses of # of its runs came at the same moments as in other runs.'],
}
function reasonsOf(runs: string[], first: Why): string[] {
  const by = new Map<Why, string[]>()
  for (const [i, id] of runs.entries()) {
    const f = get<{ out: FairRun['out']; why: string | null }>('SELECT out, why FROM fair_runs WHERE run_id = ?', id), why: Why = i === 0 ? first : f?.out ?? 'late'
    by.set(why, [...(by.get(why) ?? []), f?.why ?? ''])
  }
  return [...by].map(([why, said]) => (said.length === 1 && said[0] ? said[0] : times(said.length, ...WHY[why])))
}

/** Things worth knowing that hold nothing up. */
function notesOn(gameId: string, roundId: string, wallet: string, now: number): string[] {
  const out: string[] = [], first = get<{ at: number | null }>('SELECT MIN(started_at) at FROM sessions WHERE wallet = ?', wallet)?.at
  if (first && now - first < SIGNS.newMs) out.push(`This wallet was new: it came here for the first time ${now - first < 2 * HOUR ? times(Math.max(1, Math.round((now - first) / MINUTE)), 'one minute', '# minutes') : `${Math.round((now - first) / HOUR)} hours`} before this round was settled.`)
  // The mark of a connection changes every day, so only visits of the same day can be compared.
  const same = all<{ wallet: string }>(`SELECT DISTINCT b.wallet FROM sessions a JOIN sessions b ON b.visitor = a.visitor AND b.wallet <> a.wallet WHERE a.wallet = ?1 AND a.game_id = ?2 AND a.visitor IS NOT NULL
    AND (EXISTS (SELECT 1 FROM fair_doubts d WHERE d.round_id = ?3 AND d.wallet = b.wallet) OR EXISTS (SELECT 1 FROM rewards w WHERE w.game_id = ?2 AND w.round = ?3 AND w.wallet = b.wallet)) LIMIT 5`, wallet, gameId, roundId).length
  if (same) out.push(times(same, 'Another player on this list or with a prize of this round uses the same connection.', '# other players on this list or with a prize of this round use the same connection.'))
  return out
}

// ---- Coins from rules -------------------------------------------------------------------------

/** What a game that does not come out the same does by itself, without anybody cheating. */
export const RULE_GONE = 'A rule that paid coins did not come true when we played the run again.'
/** Coins that rules gave in runs that did not come out the same. hits: ids of rule_hits. */
export interface BadClaim { wallet: string; hits: number[]; coin: bigint; runs: string[]; why: Why; reasons: string[] }

/** The game itself says when this rule comes true. The others are counted here and need no witness. */
export function reported(gameId: string, ruleId: string): boolean {
  const row = gameById(gameId), on = row && economyOf(row).rules.find((r) => r.id === ruleId)?.when.on
  return on !== undefined && !['end', 'streak', 'buy', 'pack', 'won'].includes(on)
}

/** Which coins of one payment of rules are not paid. Every run that was picked is known by now, see claimsProved(). */
export function badClaims(row: GameRow, r: RoundRow): BadClaim[] {
  const hits = all<{ id: number; wallet: string; ref: string; rule_id: string; coin: string; out: FairRun['out']; again: FairRun['again']; rules: string | null; late: string | null }>(
    `SELECT h.id, h.wallet, h.ref, h.rule_id, h.coin, f.out, f.again, f.rules, l.run_id late FROM rule_hits h JOIN fair_runs f ON f.run_id = h.ref LEFT JOIN fair_late l ON l.round_id = ? AND l.run_id = f.run_id
     WHERE h.game_id = ? AND h.day = ? AND h.status = 'counted' AND h.coin <> '0' ORDER BY h.id`, r.id, row.id, r.starts_at)
  // Only some runs are picked, so after a changed or a missing tape nobody believes those that were not.
  const burnt = new Set(all<{ wallet: string }>(`SELECT DISTINCT f.wallet FROM fair_runs f JOIN runs x ON x.id = f.run_id WHERE f.game_id = ? AND f.out IN ('lie','none') AND x.ended_at >= ? AND x.ended_at < ?`, row.id, r.starts_at, r.ends_at).map((x) => x.wallet))
  const by = new Map<string, BadClaim & { said: Map<string, Why> }>(), seen = new Map<string, number>()
  for (const h of hits) {
    const n = (seen.get(`${h.ref}/${h.rule_id}`) ?? 0) + 1, came = h.again === 'same' && h.rules !== null ? (JSON.parse(h.rules) as Record<string, number>)[h.rule_id] ?? 0 : Infinity
    seen.set(`${h.ref}/${h.rule_id}`, n)
    const gone = came < n && reported(row.id, h.rule_id), why: Why | null = h.out ?? (h.late ? 'late' : gone ? 'other' : burnt.has(h.wallet) && h.again !== 'same' ? 'none' : null)
    if (!why) continue
    const b = by.get(h.wallet) ?? { wallet: h.wallet, hits: [], coin: 0n, runs: [], why, reasons: [], said: new Map<string, Why>() }
    b.hits.push(h.id); b.coin += BigInt(h.coin)
    if (gone && !h.out && !h.late) { if (!b.reasons.includes(RULE_GONE)) b.reasons.push(RULE_GONE) } else b.said.set(h.ref, why)
    if (!b.runs.includes(h.ref)) b.runs.push(h.ref)
    by.set(h.wallet, b)
  }
  return [...by.values()].map(({ said, ...b }) => ({ ...b, runs: b.runs.slice(-40), reasons: [...b.reasons, ...(said.size ? reasonsOf([...said.keys()], [...said.values()][0]!) : [])] }))
}
/** claims: what everybody else is paid for. When all of it is more than the pot can pay, everybody gets the same part, also here. */
export function writeRuleDoubts(row: GameRow, r: RoundRow, bad: (BadClaim & { holds: boolean })[], { whole, claims }: { whole: Sum; claims: bigint }): void {
  const reach = inCoins(row, whole), sum = bad.reduce((n, b) => n + b.coin, claims), able = bad.filter((b) => b.holds && b.wallet !== row.creator && b.wallet !== row.treasury)
  const some = able.toSorted((a, b) => Number(b.coin - a.coin)).slice(0, LINES)
  for (const b of some) {
    const coins = sum > reach && sum > 0n ? (b.coin * reach) / sum : b.coin
    write(row, r, { wallet: b.wallet, kind: 'rules', place: 0, runs: b.runs, why: b.why, reasons: b.reasons, money: forEarned(row, whole, coins), most: coins })
  }
  if (able.length > some.length) { run('INSERT OR IGNORE INTO fair_rounds(round_id, game_id, seen_at) VALUES(?,?,?)', r.id, row.id, Date.now()); moreDoubts(r, able.length - some.length) }
}

// ---- What comes out after all -------------------------------------------------------------------

/** A visit was played again. Whoever waits for the owner with one of its runs has something that speaks for them now, or against. */
export function noteCame(gameId: string, wallet: string): void {
  for (const d of all<Doubt>(`SELECT * FROM fair_doubts WHERE game_id = ? AND wallet = ? AND state = 'open'`, gameId, wallet)) {
    const runs = (JSON.parse(d.runs) as string[]).map((id) => get<Pick<FairRun, 'run_id' | 'again' | 'out' | 'ours' | 'rules'>>('SELECT run_id, again, out, ours, rules FROM fair_runs WHERE run_id = ?', id))
    if (runs.some((f) => f && f.again === null)) continue
    const fine = runs.every((f) => f && f.again === 'same' && f.out === null) && (d.kind === 'place' || !lacks(d, runs.map((f) => f!)))
    run('UPDATE fair_doubts SET came = ?, ours = ? WHERE id = ?', fine ? 'same' : 'other', runs[0]?.ours ?? null, d.id)
  }
}
/** Whether a rule that gave coins did not come true in one of them. */
const lacks = (d: Doubt, runs: Pick<FairRun, 'run_id' | 'rules'>[]) => runs.some((f) => {
  const came = JSON.parse(f.rules ?? '{}') as Record<string, number>
  return all<{ rule_id: string; n: number }>(`SELECT rule_id, COUNT(*) n FROM rule_hits WHERE game_id = ? AND ref = ? AND coin <> '0' AND status IN ('counted','closed') GROUP BY rule_id`, d.game_id, f.run_id).some((h) => reported(d.game_id, h.rule_id) && (came[h.rule_id] ?? 0) < h.n)
})

// ---- Paying later ---------------------------------------------------------------------------------

/** What was paid later out of a pot since a moment. Whoever plays for a part of it since then is promised the same part as if it was still there. */
export function laterGone(gameId: string, pot: Doubt['pot'], since: number): Sum {
  return all<{ quote: string; coin: string }>(`SELECT took_quote quote, took_coin coin FROM rounds WHERE game_id = ? AND settled_at >= ? AND contest_id = '${PAID_LATER}' AND (kind = 'event') = ?`, gameId, since, pot === 'events' ? 1 : 0)
    .reduce((n, x): Sum => ({ quote: n.quote + BigInt(x.quote), coin: n.coin + BigInt(x.coin) }), { quote: 0n, coin: 0n })
}

/** What one line asks for: at most what it would have got, at the price of today. ask: so many coins of that, when it shares with others. */
const wantOf = (row: GameRow, d: Doubt, ask = BigInt(d.coins_then)): Sum => {
  const then = BigInt(d.coins_then), part = (n: string) => (then > 0n ? (BigInt(n) * ask) / then : 0n)
  return forEarned(row, { quote: part(d.quote), coin: part(d.coin) }, ask)
}
/**
 * What the pot can pay later at this moment, for one line of a game after the other: at most what it asks for, and only what
 * nobody else was promised. lack: how much less the wallet holds than the books say.
 */
export function potNow(row: GameRow, of: Doubt['pot'], lack: Sum = { quote: 0n, coin: 0n }, now = Date.now()): (d: Doubt, want?: Sum) => Sum {
  const inPot = free(row.id, of), pot: Sum = { quote: least0(inPot.quote - lack.quote), coin: least0(inPot.coin - lack.coin) }
  if (of === 'events') {
    // Events that were announced get their parts one after the other when they begin.
    const left = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'event' AND status = 'waiting' ORDER BY starts_at`, row.id).reduce((n, e): Sum => {
      const part = partOfSavings(n, laterGone(row.id, 'events', e.created_at), rulesOf<EventRules>(e).share)
      return { quote: n.quote - part.quote, coin: n.coin - part.coin }
    }, pot)
    return (d, want = wantOf(row, d)) => ({ quote: least(want.quote, left.quote), coin: least(want.coin, left.coin) })
  }
  const ahead = [...contestPrizes(row.id, pot).values()].map((p) => ({ r: p.r, prize: p }))
  // Coins from rules that add up right now are promised too, up to all that rules can pay with their next payment.
  const kept = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'rules' AND status = 'running'`, row.id).reduce((n, x): Sum => { const p = rulesPart(row.id, x, pot); return { quote: n.quote + p.quote, coin: n.coin + p.coin } }, { quote: 0n, coin: 0n })
  const past = taken(row.id, now)
  return (d, want = wantOf(row, d)) => {
    const r = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', d.round_id)
    const take = (ask: Sum) => laterTake(ask, pot, past, {
      end: now, ahead, kept, short: r?.kind === 'contest' && isShort(rulesOf<Contest>(r)),
      ...(d.kind === 'rules' && { rules: r ? (JSON.parse(r.rules) as Treasury['rulePay']).share : economyOf(row).treasury.rulePay.share }),
    })
    // The pot may hold coins by now where it had SOL then, or the other way round. What one of them cannot pay the other can.
    const first = take(want), coin = want.coin - first.coin, quote = want.quote - first.quote
    if (coin > 0n) return take({ coin: want.coin, quote: want.quote + costOf(row, coin) })
    return quote > 0n ? take({ quote: want.quote, coin: want.coin + inCoins(row, { quote, coin: 0n }) }) : first
  }
}
/**
 * How many coins each of these lines asks for. Every line says what its player would have got with only them back in, so of
 * a game that never comes out the same several can ask for the same first prize. All that is paid later for one round is
 * together at most what that round could pay, and those that are paid with one press share it.
 */
export function asksOf(lines: Doubt[]): Map<string, bigint> {
  const out = new Map<string, bigint>(), rounds = new Map<string, Doubt[]>()
  for (const d of lines) { const some = rounds.get(d.round_id); if (some) some.push(d); else rounds.set(d.round_id, [d]) }
  for (const [round, some] of rounds) {
    const whole = some[0]!.whole === null ? null : BigInt(some[0]!.whole), used = all<{ got: string }>('SELECT got FROM fair_doubts WHERE round_id = ?', round).reduce((n, x) => n + BigInt(x.got), 0n)
    const sum = some.reduce((n, d) => n + BigInt(d.coins_then), 0n), left = whole === null ? sum : least0(whole - used)
    for (const d of some) out.set(d.id, sum > left ? (BigInt(d.coins_then) * left) / sum : BigInt(d.coins_then))
  }
  return out
}
const least0 = (n: bigint) => (n > 0n ? n : 0n)
/** Whether that is enough to send: a whole coin, or SOL enough to buy some. */
export const enough = (m: Sum) => m.coin >= MIN_PRIZE || m.quote >= DUST

export const STOPPED = 'Payouts are stopped right now, so nothing can be paid. Let them go on first.'
/**
 * The owner has said yes. Each gets a round of its own that is over already, with one winner and the money set aside, and the
 * worker does the rest within seconds: it buys the coins, books the prize and sends it, with every wall that is on that way.
 * Those that the pot cannot pay stay on the list. With several at once that is also true for those it could only pay in part,
 * because the owner has not seen how much that would be. by: the wallet of the owner. Answers how many were paid and how many not.
 */
export async function payDoubts(ids: string[], by: string): Promise<{ paid: number; left: number }> {
  if (payoutsHeld()) fail(409, 'payouts_stopped', STOPPED)
  const games = new Map<string, string[]>()
  for (const d of ids.flatMap((id) => doubtOf(id) ?? [])) games.set(d.game_id, [...(games.get(d.game_id) ?? []), d.id])
  let paid = 0
  for (const [gameId, mine] of games) {
    await oneAtATime(`treasury:${gameId}`, async () => {
      const row = gameById(gameId)
      if (row?.status !== 'live' || !row.mint) return
      const lack = await shortage(row), asks = asksOf(mine.flatMap((id) => { const d = doubtOf(id); return d?.state === 'open' ? [d] : [] }))
      // One transaction for each, because the worker is another program and may settle a round at the same moment.
      for (const [id, ask] of asks) if (tx(() => payOne(row, id, ask, lack, by, ids.length > 1))) paid++
    })
  }
  return { paid, left: ids.length - paid }
}
function payOne(row: GameRow, id: string, ask: bigint, lack: Sum, by: string, whole: boolean): boolean {
  const now = Date.now(), d = doubtOf(id)
  if (d?.state !== 'open' || payoutsHeld() || hasPayment(row.id, id)) return false
  const { got } = get<{ got: number }>('SELECT COALESCE(SUM(CAST(got AS INTEGER)), 0) got FROM fair_doubts WHERE round_id = ?', d.round_id)!
  // Another press may have paid somebody else of the same round in this moment.
  if (d.whole !== null && BigInt(got) + ask > BigInt(d.whole)) return false
  const want = wantOf(row, d, ask), money = potNow(row, d.pot, lack, now)(d, want)
  // A hundredth less is the price that moved.
  if (!enough(money) || (whole && inCoins(row, money) * 100n < least(ask, inCoins(row, want)) * 99n)) return false
  const r = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', d.round_id), kind = d.pot === 'events' ? 'event' : d.kind === 'rules' ? 'rules' : 'contest'
  const old = r ? JSON.parse(r.rules) as Record<string, unknown> : { name: 'Contest', every: 'day' }
  const to: Plan = { since: now, to: [{ wallet: d.wallet, rank: d.place, weight: String(ask) }] }
  run(`INSERT INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, quote, coin, took_quote, took_coin, plan, capped, settled_at, created_at) VALUES(?1,?2,?3,'${PAID_LATER}',?4,'paying',?5,?5,?6,?7,?6,?7,?8,1,?5,?5)`,
    roundOf(d), row.id, kind, JSON.stringify(kind === 'rules' ? old : { ...old, name: `${String(old.name)}, paid later` }), now, String(money.quote), String(money.coin), JSON.stringify(to))
  run(`UPDATE fair_doubts SET state = 'paid', decided_at = ?, decided_by = ?, got = ? WHERE id = ?`, now, by, String(least(ask, inCoins(row, money))), id)
  return true
}
/** Its coins could not be bought, so it is on the list again as if nobody had pressed anything. */
export function notBought(r: RoundRow): void {
  const id = laterRound(r.game_id, r.id)?.doubt
  if (!id) return
  run(`UPDATE fair_doubts SET state = 'open', decided_at = NULL, decided_by = NULL, got = '0' WHERE id = ?`, id)
  run('UPDATE moves SET round_id = NULL WHERE round_id = ?', r.id)
  run('DELETE FROM rounds WHERE id = ?', r.id)
}
/** A payment of this kind was found on the chain. Without its line, because this database is older, the line is written when the round is settled again. */
export const laterOnChain = (gameId: string, roundId: string, at: number): void => { const is = laterRound(gameId, roundId); if (is) run(`UPDATE fair_doubts SET state = 'paid', decided_at = COALESCE(decided_at, ?) WHERE id = ? AND state <> 'paid'`, at, is.doubt) }
/** For the check before a payment: only the owner makes these rounds, and only for a line that says so. */
export const mayPayLater = (gameId: string, roundId: string): boolean => { const is = laterRound(gameId, roundId); return is !== null && doubtOf(is.doubt)?.state === 'paid' }

/** The owner has said no. False when it was decided already. */
export const closeDoubt = (id: string, by: string, now = Date.now()): boolean => run(`UPDATE fair_doubts SET state = 'no', decided_at = ?, decided_by = ? WHERE id = ? AND state = 'open'`, now, by, id).changes === 1

/** How long somebody can look at a run. */
export const LOOK_DAYS = 30

/** A prize that was booked and set aside goes back into its pot, and gets a line like all others. For prizes from before there were lines, and for one of which something turned out in its last second. */
export function putBack(w: { id: string; game_id: string; round: string; wallet: string; rank: number; coin: string }, runs: string[], reasons: string[], now = Date.now()): void {
  tx(() => {
    const row = gameById(w.game_id), r = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', w.round)
    if (!row || run(`UPDATE rewards SET status = 'back' WHERE id = ? AND status = 'pending'`, w.id).changes !== 1) return
    run(`UPDATE fair_prizes SET state = 'back', decided_at = ? WHERE reward_id = ?`, now, w.id)
    const first = runs[0] && get<{ out: FairRun['out']; again: FairRun['again'] }>('SELECT out, again FROM fair_runs WHERE run_id = ?', runs[0])
    const why: Why = (first && (first.out ?? (first.again === null ? 'none' : null))) || (runs.length ? 'other' : 'none')
    write(row, r ?? { id: w.round, kind: 'contest' }, { wallet: w.wallet, kind: w.rank === 0 ? 'rules' : 'place', place: w.rank, runs, why, reasons, money: { quote: 0n, coin: BigInt(w.coin) } }, now)
  })
}
/** Prizes that waited for the owner when a place could still be held. Their coins are free now, and the owner finds each of them on the list. */
function migrateHeld(now: number): void {
  for (const w of all<{ id: string; game_id: string; round: string; wallet: string; rank: number; coin: string; runs: string; reasons: string }>(
    `SELECT w.id, w.game_id, w.round, w.wallet, w.rank, w.coin, p.runs, p.reasons FROM fair_prizes p JOIN rewards w ON w.id = p.reward_id WHERE p.state = 'hand' AND w.status = 'pending'`)) putBack(w, JSON.parse(w.runs) as string[], JSON.parse(w.reasons) as string[], now)
}
const STOOD = 'fair.stood'
/** The worker calls it every minute. Lines that nobody decided about in time are closed. */
export function endDoubts(now = Date.now()): number {
  // Also remembers since when runs can be checked, or forgets it when that is switched off.
  fairSince(now)
  migrateHeld(now)
  // Nobody can say yes while payouts stand still, so after that there is at least one more day for it.
  if (payoutsHeld()) { kvSet(STOOD, now); return 0 }
  if (now - (kvGet<number>(STOOD) ?? 0) < DAY) return 0
  return run(`UPDATE fair_doubts SET state = 'over', decided_at = ? WHERE state = 'open' AND at <= ?`, now, now - LOOK_DAYS * DAY).changes as number
}

// ---- What players read ------------------------------------------------------------------------------

const LINE_OF: Record<Why, keyof typeof RUN_LINES> = { other: 'other', none: 'none', late: 'late', clock: 'clock', lost: 'lost', lie: 'fits', copy: 'copy' }
/** Nothing went wrong with its recording: we could not follow the run while it was played. */
const unseen = (d: Pick<Doubt, 'runs'>) => get(`SELECT 1 FROM fair_runs WHERE run_id = ? AND out = 'none' AND why IS NOT NULL`, (JSON.parse(d.runs) as string[])[0] ?? '') !== undefined
export const textOfDoubt = (d: Pick<Doubt, 'place' | 'round_id'>): string => nameOfPrize(get<RoundRow>('SELECT * FROM rounds WHERE id = ?', d.round_id), d.place)
/** What happened to runs of a player that would have won, over the last thirty days. */
export function doubtsOf(row: GameRow, wallet: string, now = Date.now()): PrizeBack[] {
  return all<Doubt>(`SELECT * FROM fair_doubts WHERE game_id = ? AND wallet = ? AND COALESCE(decided_at, at) > ? ORDER BY at DESC LIMIT 20`, row.id, wallet, now - LOOK_DAYS * DAY).map((d): PrizeBack => {
    const paid = d.state === 'paid' ? get<{ coin: string; status: string }>('SELECT coin, status FROM rewards WHERE id = ?', `${roundOf(d)}-1`) : undefined, coins = Number(BigInt(paid?.coin ?? d.coins_then) / COIN_UNIT)
    const amount = `${coins.toLocaleString('en-US')} ${row.symbol}`
    const line = d.state === 'paid' ? (paid?.status === 'paid' ? RUN_LINES.sent : RUN_LINES.paid) : d.state === 'no' ? RUN_LINES.no : d.state === 'over' ? RUN_LINES.over : d.came === 'same' ? RUN_LINES.same : RUN_LINES[d.why === 'none' && unseen(d) ? 'clock' : LINE_OF[d.why]]
    const went = d.kind === 'rules' ? WENT.rules : get('SELECT 1 FROM rewards WHERE game_id = ? AND round = ? LIMIT 1', d.game_id, d.round_id) ? WENT.on : WENT.stayed
    return { text: textOfDoubt(d), coins, at: d.decided_at ?? d.at, state: d.state, line: line.replace('{amount}', amount).replace('{went}', went) }
  })
}
/** How many runs of a round a person still looks at, for everybody who reads its results. */
export const lookedAt = (roundId: string): number => get<{ n: number }>(`SELECT (SELECT COUNT(*) FROM fair_doubts WHERE round_id = ?1 AND state = 'open') n`, roundId)!.n

