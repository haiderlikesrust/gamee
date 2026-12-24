import { OFF_LINES } from '../../fair-wire'
import { SHORT } from '../../limits'
import type { Contest } from '../../types'
import { standings, type Standing } from '../boards'
import { chain } from '../chain'
import { all, get, kvGet, run, tx, type GameRow, type RoundRow } from '../db'
import { cannotWin } from '../lookup'
import { DAY, HOUR, MINUTE, SECOND } from '../rate'
import { barred, needsCrowd, playersOfMatches, rulesOf, type EventRules } from '../rounds'
import { queueTrouble } from './check'
import { aloneIn, carrying, heldBy, heldOver, isKnown, LATER, noteHeld, REMEMBERED, TAPE_WAIT, wantedFor } from './runs'
import { fairOn, fairSince } from './seeds'

// A place that pays belongs to a run that came out the same on our side. So a round that is over is not settled before all
// of its paid places are proved. No coins are set aside in this time, and nobody who has nothing to show stands in the way:
//
//   - A run that cannot win gets fair_runs.out, and from then on it stands on no board. Whoever is behind it moves up, and
//     its wallet falls back to its next best run.
//   - What is open above the last paid place is asked for and played again at once, see check.ts.
//   - What we do not get to in time gets a line in fair_late and has no place in this round.
//
// Whoever would have won without that gets a line in fair_doubts, and a person looks at it, see doubts.ts.
// A match with others is judged by the rooms program. It is on lists of its own and counts as proved here.

/**
 * How long a round waits after its end, by a clock that only goes on while payouts run and the machine works. new: players we
 * know nothing about. known: see isKnown(). least: before that much work of the machine nobody is cut, unless `most` is over.
 * broken: a machine that could do nothing for so long counts as if the time was up.
 */
export const PATIENCE = { new: 4 * MINUTE, known: 10 * MINUTE, least: 45 * SECOND, most: { new: 15 * MINUTE, known: 30 * MINUTE }, broken: 2 * HOUR } as const
/** Two passes that lie further apart count as this much, so a time in which nobody looked is not taken from anybody. */
const PASS = 5 * SECOND
/** Far down the list, because runs with nothing to show cost nothing. */
const FAR = 5000

/** Whether the places of this round have to be proved. Not in one that began before runs were played again. */
export const judged = (r: Pick<RoundRow, 'kind' | 'starts_at'>) => fairOn() && (r.kind === 'contest' || r.kind === 'event') && r.starts_at >= fairSince()

// ---- Who has shown what -----------------------------------------------------------------

/** What is still missing for the place of a wallet: its runs that did not come out yet. Null: it can never be proved. */
function missing(r: RoundRow, s: Standing): string[] | null {
  if (s.run) return s.run.old ? null : s.run.same ? [] : [s.run.id]
  const runs = carrying(r, s.who.wallet), same = new Set(all<{ id: string }>(`SELECT run_id id FROM fair_runs WHERE game_id = ? AND wallet = ? AND again = 'same' AND out IS NULL`, r.game_id, s.who.wallet).map((x) => x.id))
  return runs.length ? runs.filter((id) => !same.has(id)) : null
}
/** Whether all runs behind the place of this wallet came out the same. */
export const isProved = (r: RoundRow, s: Standing) => missing(r, s)?.length === 0
/** The same for a wallet in the moment in which it is written down as a winner. */
export function stillProved(r: RoundRow, wallet: string): boolean {
  const runs = carrying(r, wallet, true)
  return runs.length > 0 && runs.every((id) => get(`SELECT 1 FROM fair_runs WHERE run_id = ? AND again = 'same' AND out IS NULL`, id) !== undefined)
}

interface Open { wallet: string; runs: string[]; known: boolean }
/** open: whose runs have to come out before this round can be paid. poor: they stand above the last place, and as far as we know they hold too little to win. */
export interface Look { ready: boolean; open: Open[]; poor: string[] }

/** Goes down the list of runs alone until enough places are proved, and enough players where a round needs a few of them. Changes nothing. */
export function lookAt(row: GameRow, r: RoundRow): Look {
  const board = judged(r) ? aloneIn(r) : null, open: Open[] = [], poor: string[] = []
  if (!board) return { ready: true, open, poor }
  const { winners, minHold } = rulesOf<Contest | EventRules>(r), rest = barred(row, r)
  // Those who sit this round out cannot win it, but they are somebody whom the winners have beaten.
  const there = new Set(needsCrowd(r) ? playersOfMatches(row, r) : []), people = needsCrowd(r) ? SHORT.players : 0, never = cannotWin(row)
  let places = 0
  for (const s of standings(row, board, FAR)) {
    const { wallet } = s.who, rests = rest.has(wallet)
    if (places >= winners && there.size >= people) break
    if (never.has(wallet) || (rests && there.size >= people)) continue
    const left = missing(r, s)
    if (!left) continue
    if (minHold && heldBy(row.id, wallet) < minHold) { poor.push(wallet); continue }
    if (left.length) { open.push({ wallet, runs: left, known: isKnown(row.id, wallet, s.run ?? { id: left[0]! }) }); continue }
    there.add(wallet)
    if (!rests) places++
  }
  return { ready: open.length === 0, open, poor }
}

// ---- The clock of a round ------------------------------------------------------------------

export interface Clock { round_id: string; seen_at: number; waited_ms: number; machine_ms: number; broken_ms: number; more: number }
export const clockOf = (roundId: string) => get<Clock>('SELECT * FROM fair_rounds WHERE round_id = ?', roundId)
/** Lets the clock go on. first: nobody has looked at this round since it was over. */
export function tick(r: Pick<RoundRow, 'id' | 'game_id'>, now: number): Clock & { first: boolean } {
  const first = run('INSERT OR IGNORE INTO fair_rounds(round_id, game_id, seen_at) VALUES(?,?,?)', r.id, r.game_id, now).changes === 1
  const c = clockOf(r.id)!, gone = Math.min(Math.max(0, now - c.seen_at), PASS), broken = queueTrouble() !== null
  // Another worker that looked in the same moment has counted this time already.
  if (!first && now !== c.seen_at) run(`UPDATE fair_rounds SET seen_at = ?, waited_ms = waited_ms + ?, broken_ms = broken_ms + ? WHERE round_id = ? AND seen_at = ?`, now, broken ? 0 : gone, broken ? gone : 0, r.id, c.seen_at)
  return { ...clockOf(r.id)!, first }
}
/** Adds what the machine did for the rounds of a game that are over and have this run in them. */
export const worked = (gameId: string, endedAt: number, ms: number) => void run(`UPDATE fair_rounds SET machine_ms = machine_ms + ? WHERE game_id = ? AND round_id IN (SELECT id FROM rounds WHERE game_id = ? AND status = 'running' AND starts_at <= ? AND ends_at > ?)`,
  Math.round(ms), gameId, gameId, endedAt, endedAt)
export function timeUp(c: Clock, known: boolean): boolean {
  const k = known ? 'known' : 'new'
  return c.broken_ms >= PATIENCE.broken || c.waited_ms >= PATIENCE.most[k] || (c.waited_ms >= PATIENCE[k] && c.machine_ms >= PATIENCE.least)
}

// ---- One pass over a round that is over -----------------------------------------------------

/** After a restore the tapes of the last hours are missing, and that is our fault and nobody else's. */
const restoredSince = (at: number) => (kvGet<{ foundAt: number }>('books.report')?.foundAt ?? 0) > at
/** The tapes of this run are not all here. lost: one of them was. */
function tapeGone(runId: string): 'none' | 'lost' | null {
  const f = get<{ visit: string | null; nth: number | null; ended_at: number | null }>('SELECT f.visit, f.nth, r.ended_at FROM fair_runs f JOIN runs r ON r.id = f.run_id WHERE f.run_id = ?', runId)
  if (!f) return null
  if (f.visit === null) return 'none'
  if (get<{ n: number }>('SELECT COUNT(*) n FROM fair_tapes WHERE visit = ? AND nth <= ?', f.visit, f.nth)!.n === f.nth) return null
  const had = get('SELECT 1 FROM fair_runs f WHERE f.visit = ? AND f.nth <= ? AND f.had = 1 AND NOT EXISTS (SELECT 1 FROM fair_tapes t WHERE t.visit = f.visit AND t.nth = f.nth)', f.visit, f.nth)
  return had || restoredSince(f.ended_at ?? 0) ? 'lost' : 'none'
}
/** Takes a run off all boards because its tape did not come. When it still comes, the run is back on them. */
export function markMissing(runId: string): boolean {
  const is = tapeGone(runId)
  return is !== null && run('UPDATE fair_runs SET out = ? WHERE run_id = ? AND out IS NULL AND again IS NULL', is, runId).changes === 1
}

/** Asks for these runs at once, before all others. A tape that nobody wanted so far may still be in an open page, so its time begins now. */
function ask(row: GameRow, ids: string[], now: number) {
  for (const id of ids) run('UPDATE fair_runs SET asked = 1, asked_at = COALESCE(asked_at, ?1), due_at = 0 WHERE run_id = ?2 AND (asked = 0 OR due_at IS NOT 0)', now, id)
}
/** Whatever of this wallet did not come out in time has no place in this round. It is still played again when there is nothing else to do. */
function cutLate(row: GameRow, r: RoundRow, wallets: string[], now: number) {
  for (const w of wallets) {
    for (const f of all<{ run_id: string }>(`SELECT f.run_id FROM fair_runs f JOIN runs x ON x.id = f.run_id WHERE f.game_id = ? AND f.wallet = ? AND x.accepted = 1 AND x.ended_at >= ? AND x.ended_at < ? AND f.again IS NULL AND f.out IS NULL`,
      row.id, w, r.starts_at, r.ends_at)) setLate(row, r, f.run_id, w, now)
  }
}
function setLate(row: GameRow, r: RoundRow, runId: string, wallet: string, now: number) {
  run('INSERT OR IGNORE INTO fair_late(round_id, run_id, game_id, at) VALUES(?,?,?,?)', r.id, runId, row.id, now)
  // Another round may still want it in its own time.
  run('UPDATE fair_runs SET due_at = ? WHERE run_id = ? AND asked = 1', wantedFor(row, { run_id: runId, wallet }, now)?.due ?? LATER, runId)
}
/** Holds what the clock and the missing tapes decide about runs that are open. Answers whether anything changed. one: only these runs, and not all of their wallets. */
function decideOpen(row: GameRow, r: RoundRow, open: Open[], c: Clock, now: number, one = false): boolean {
  let changed = false
  // Pages ask once a minute whether a tape is wanted. That is the time they get, from when we wanted it and from when we were there to take it.
  if (c.waited_ms >= TAPE_WAIT) {
    for (const id of open.flatMap((o) => o.runs)) if ((get<{ at: number | null }>('SELECT asked_at at FROM fair_runs WHERE run_id = ?', id)?.at ?? now) + TAPE_WAIT <= now && markMissing(id)) changed = true
  }
  const late = open.filter((o) => timeUp(c, o.known))
  if (one) for (const o of late) for (const id of o.runs) setLate(row, r, id, o.wallet, now)
  else cutLate(row, r, late.map((o) => o.wallet), now)
  return changed || late.length > 0
}

/** Most wallets whose coins are looked up when a round is over. */
const ASKED = 200, AT_ONCE = 25
/** What we know of these wallets can be old: somebody has bought coins since, or sent the same coin on to the next wallet. Those with the most coins as far as we know come first, so hundreds with one coin each keep nobody from being asked. */
async function lookUp(row: GameRow, wallets: string[]) {
  const them = [...new Set(wallets)], has = new Map(them.length > ASKED ? them.map((w) => [w, heldOver(row.id, w).last]) : []), list = them.sort((a, b) => (has.get(b) ?? 0) - (has.get(a) ?? 0)).slice(0, ASKED)
  for (let i = 0; i < list.length; i += AT_ONCE) {
    const some = list.slice(i, i + AT_ONCE), held = await Promise.all(some.map((w) => chain().coinBalance(w, row.mint!))), now = Date.now()
    some.forEach((w, n) => noteHeld(row.id, w, held[n]!, now))
  }
}

/**
 * Whether a round that is over can be settled now. If not, what it waits for is asked for and first in the line. Called every
 * two seconds, so it asks Solana only once, in the first pass, and only about those who are not proved yet.
 */
export async function provedYet(row: GameRow, r: RoundRow, now = Date.now()): Promise<boolean> {
  if (!judged(r) || !aloneIn(r)) return true
  const c = tick(r, now)
  let is = lookAt(row, r)
  if (c.first && (is.poor.length || is.open.length)) {
    const { minHold } = rulesOf<Contest | EventRules>(r)
    await lookUp(row, [...is.poor, ...is.open.filter((o) => minHold || o.known).map((o) => o.wallet)])
    is = lookAt(row, r)
  }
  // Whoever falls out makes room for the next one, who may have to be asked for as well.
  for (let again = 0; !is.ready && again < 10; again++) {
    const changed = tx(() => { ask(row, is.open.flatMap((o) => o.runs), now); return decideOpen(row, r, is.open, c, now) })
    if (!changed) return false
    is = lookAt(row, r)
  }
  return is.ready
}
/** The same for coins from rules: every run that was picked when it ended has to be played again before anything of that payment goes out. */
export function claimsProved(row: GameRow, r: RoundRow, now = Date.now()): boolean {
  if (!fairOn()) return true
  const open = () => all<{ run_id: string; wallet: string }>(`SELECT DISTINCT f.run_id, f.wallet FROM rule_hits h JOIN fair_runs f ON f.run_id = h.ref WHERE h.game_id = ? AND h.day = ? AND h.status = 'counted' AND h.coin <> '0'
    AND f.asked = 1 AND f.again IS NULL AND f.out IS NULL AND NOT EXISTS (SELECT 1 FROM fair_late l WHERE l.round_id = ? AND l.run_id = f.run_id)`, row.id, r.starts_at, r.id).map((f): Open => ({ wallet: f.wallet, runs: [f.run_id], known: isKnown(row.id, f.wallet, { id: f.run_id }) }))
  let left = open()
  if (!left.length) return true
  const c = tick(r, now)
  tx(() => { ask(row, left.flatMap((o) => o.runs), now); decideOpen(row, r, left, c, now, true) })
  left = open()
  return left.length === 0
}
/** Until when a round that waits is settled at the latest, as far as anybody can say now. For pages. */
export function waitsUntil(r: Pick<RoundRow, 'id' | 'ends_at'>, now: number): number {
  const c = clockOf(r.id)
  return now + Math.max(0, PATIENCE.known - (c?.waited_ms ?? 0))
}

/**
 * The best run of a player that has fallen off the boards of a round that is not settled yet, when nothing better of them
 * stands there. Without a word they would only see that their score is gone.
 */
export function offBoards(gameId: string, wallet: string): { score: number; line: string } | null {
  const since = get<{ at: number | null }>(`SELECT MIN(starts_at) at FROM rounds WHERE game_id = ? AND status = 'running' AND kind IN ('contest','event')`, gameId)?.at
  if (!since || !fairOn()) return null
  const best = (where: string) => get<{ score: number; out: string; why: string | null }>(`SELECT r.score, f.out, f.why FROM fair_runs f JOIN runs r ON r.id = f.run_id WHERE f.game_id = ? AND f.wallet = ? AND r.accepted = 1 AND r.ended_at >= ? AND f.out ${where} ORDER BY r.score DESC LIMIT 1`, gameId, wallet, since)
  const off = best('IS NOT NULL')
  return off && off.score > (best('IS NULL')?.score ?? 0) ? { score: off.score, line: OFF_LINES[off.out === 'clock' || (off.out === 'none' && off.why) ? 'clock' : off.out === 'none' || off.out === 'lost' ? 'none' : off.out === 'other' ? 'other' : 'fits'] } : null
}

/** Lines of rounds that were settled long ago. Late runs stay as long as somebody may look at them. */
export function forgetPlaces(now = Date.now()) {
  run(`DELETE FROM fair_late WHERE at < ? AND NOT EXISTS (SELECT 1 FROM rounds r WHERE r.id = fair_late.round_id AND r.status = 'running')`, now - REMEMBERED - DAY)
  run(`DELETE FROM fair_rounds WHERE seen_at < ? AND NOT EXISTS (SELECT 1 FROM rounds r WHERE r.id = fair_rounds.round_id AND r.status = 'running')`, now - REMEMBERED - DAY)
}
