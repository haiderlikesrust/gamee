import { all, get, run } from '../db'
import { COPY, type FairRun } from './runs'

// Whether two runs were played by the same hands. Everybody in a round used to have the same courses, and in some games every
// course is nearly the same, so one tape could win for many wallets. The earlier run keeps its place. When the later one was
// paid already, because the tape of the earlier one came last, it is the earlier one that falls out.

/** When somebody pressed something in a run, in hundredths of a second. Enough to see that two runs are one. moves: hardly anything was pressed, so these are the seconds with movement. */
export type Acts = number[] | { moves: number[] }

/**
 * Part of the presses of the run with fewer of them that the other one has too, or somebody could add some that do nothing.
 * Both are lists of times, in order. Who presses ten times a second is always near a press of somebody else, so there only
 * moments that are closer count. by: so much later the second one began to count.
 */
export function alikeActs(a: readonly number[], b: readonly number[], most: number = COPY.near, by = 0): number {
  if (a.length < COPY.acts || b.length < COPY.acts) return 0
  const gap = Math.min(...[a, b].map((l) => (l.at(-1)! - l[0]!) / (l.length - 1))), near = Math.min(most, gap * COPY.ofGap)
  let same = 0
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const d = a[i]! - b[j]! - by
    if (Math.abs(d) <= near) { same++; i++; j++ } else if (d < 0) i++; else j++
  }
  return same / Math.min(a.length, b.length)
}
/** Whether the same hands played both. */
export function isCopy(a: Acts, b: Acts): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return alikeActs(a, b) >= COPY.part
  // A mouse that never rests begins to move at the start of every second. So only the very same moments say something.
  return !Array.isArray(a) && !Array.isArray(b) && alikeActs(a.moves, b.moves, 0) >= COPY.part
}
/** Before a run was played again nobody knows when exactly it began, and a press on the title may stand in front. So its first presses are laid on the first ones of the other run, and a short piece says whether it is worth looking at all of it. */
const FIRST = 4, PIECE = 120
function isCopyShifted(a: Acts, b: Acts): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return isCopy(a, b)
  for (let i = 0; i < FIRST; i++) for (let j = 0; j < (i ? 1 : FIRST); j++) {
    const x = a.slice(i), y = b.slice(j), by = (x[0] ?? 0) - (y[0] ?? 0)
    if (alikeActs(x.slice(0, PIECE), y.slice(0, PIECE), COPY.near, by) >= COPY.part && alikeActs(x, y, COPY.near, by) >= COPY.part) return true
  }
  return false
}

/** How many other runs are compared with one. Only those that were played again have their presses here. */
const COMPARED = 400
/** Those that were read lately. In a flood the same ones are asked for again and again. */
const lists = new Map<string, Acts>()
function actsOf(id: string, checkedAt: number): Acts {
  const key = `${id}/${checkedAt}`, known = lists.get(key)
  if (known) return known
  if (lists.size > 2000) lists.clear()
  const acts = JSON.parse(get<{ acts: string | null }>('SELECT acts FROM fair_runs WHERE run_id = ?', id)?.acts ?? '[]') as Acts
  lists.set(key, acts)
  return acts
}
interface Other { run_id: string; wallet: string; at: number; checked_at: number }
type Mine = Pick<FairRun, 'run_id' | 'game_id' | 'wallet' | 'of'>
/** Runs of others in this game, those of the same round first. */
const others = (f: Mine) => all<Other>(
  `SELECT f.run_id, f.wallet, r.ended_at at, COALESCE(f.checked_at, 0) checked_at FROM fair_runs f JOIN runs r ON r.id = f.run_id WHERE f.game_id = ? AND f.wallet <> ? AND f.acts IS NOT NULL ORDER BY COALESCE(f.of = ?, 0) DESC, r.ended_at DESC LIMIT ?`, f.game_id, f.wallet, f.of, COMPARED)
const endOf = (runId: string) => get<{ at: number }>('SELECT ended_at at FROM runs WHERE id = ?', runId)!.at
const isLaterRun = (o: Other, at: number, f: Mine) => o.at > at || (o.at === at && o.run_id > f.run_id)

/** Why this run is one that somebody else has played, or null. rough: it was not played again yet, so only its tape is known. */
export function copyOf(f: Mine, mine: Acts, rough = false): string | null {
  const at = endOf(f.run_id)
  for (const o of others(f)) {
    const later = isLaterRun(o, at, f)
    if ((rough ? isCopyShifted : isCopy)(mine, actsOf(o.run_id, o.checked_at)) && (!later || wentOut(o.run_id))) return `Its presses came at the same moments as in ${later ? 'a later run, that was paid already,' : 'an earlier run'} of ${o.wallet.slice(0, 4)}...${o.wallet.slice(-4)}.`
  }
  return null
}
/** Later runs that are copies of this one, and that nobody was paid for, take no place any more. */
export function laterCopies(f: Mine, mine: Acts): void {
  const at = endOf(f.run_id)
  for (const o of others(f)) {
    if (!isLaterRun(o, at, f) || !isCopy(mine, actsOf(o.run_id, o.checked_at)) || wentOut(o.run_id)) continue
    run(`UPDATE fair_runs SET out = 'copy', why = ? WHERE run_id = ? AND out IS NULL`, `Its presses came at the same moments as in an earlier run of ${f.wallet.slice(0, 4)}...${f.wallet.slice(-4)}.`, o.run_id)
  }
}
/** Whether somebody was paid for this run, or is written down as a winner with it. */
const wentOut = (runId: string) => get(`SELECT 1 FROM fair_prizes p, json_each(p.runs) j WHERE p.game_id = (SELECT game_id FROM runs WHERE id = ?1) AND p.state IN ('ok','pay') AND j.value = ?1 LIMIT 1`, runId) !== undefined
