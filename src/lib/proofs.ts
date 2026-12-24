import type { Seal } from './bridge'
import type { ToldRun } from './tape-tell'

// Was a run played while its time went by, and not worked out before? Everything here only decides: nothing reads the
// database. The steps between page and server are in fair-wire.ts, why they are as they are in docs/FAIR-PLAY.md.
//
// The page hands in a seal every 20 seconds. What is sealed cannot be changed any more, and the number that comes back
// goes into all chance from there on. So somebody who works a run out in advance knows only what comes before the next
// number, and has only the time until the next seal is due. All limits here say how much more than that he can get.

/** Milliseconds. every: between two seals. some: how much later than that one can be, because of a slow frame. */
export const PROOF = {
  every: 20_000, some: 5000,
  /** What a slow connection explains: 15 seconds, and 2% for clocks that drift. */
  late: 15_000, part: 0.02,
  /** What a broken connection explains, on top of that. Only a few times a day: check.ts counts them. */
  lost: 45_000,
  /** So much can the time in a seal differ from the one on the tape. Nobody gains anything by it, and it must never look like a lie. */
  off: 500,
  /** A clock cannot go faster than ours by more than this. */
  early: 5000,
  /** Our server gives another number only this long after the last one, or somebody could ask until he likes one. */
  luck: 10_000,
} as const

/** A seal as our server got it. at: our clock. luck: the number we answered, if any. */
export interface Row extends Omit<Seal, 'sum'> { at: number; luck: number | null }

/** How far the seals of a run were behind, in milliseconds, and how far ahead of our clock. given: when we gave the seed. */
export function behind(given: number, rows: readonly Row[]): { late: number; early: number } {
  let rest = 0, late = 0, early = 0, last: Pick<Row, 'at' | 't' | 'steps' | 'why'> = { at: given, t: 0, steps: 0, why: 'time' }
  for (const r of rows) {
    const stood = r.steps === last.steps, took = r.t - last.t
    // The game was stopped, and a phone that sleeps stops its clock as well. That is no time to play, so it is not missing.
    if (stood && last.why === 'pause') rest += Math.max(0, r.at - last.at - took)
    const real = r.at - given - rest, off = real - r.t, drift = Math.max(0, real) * PROOF.part
    // A seal that covers too much says as little as one that is late.
    late = Math.max(late, off - drift + (stood ? 0 : Math.max(0, took - PROOF.every - PROOF.some)))
    early = Math.max(early, -off - drift)
    last = r
  }
  return { late, early }
}

/** How long somebody played on without a number that was on its way, in milliseconds. After every pause that adds up. */
export function without(rows: readonly Row[], run: Pick<ToldRun, 'luck' | 'end' | 'seedAt'>): number {
  const stops = rows.flatMap((r, i) => (r.why === 'pause' && rows[i + 1]?.steps === r.steps ? [[r.t, rows[i + 1]!.t] as const] : []))
  const played = (a: number, b: number) => Math.max(0, b - a - stops.reduce((n, [from, to]) => n + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0))
  let most = 0, stopped = 0
  for (const r of rows) {
    if (r.luck === null) continue
    const got = run.luck.find((l) => l.n === r.n), ms = played(r.t, (got ? got.at : run.end) - run.seedAt)
    if (r.why === 'resume') stopped += ms; else most = Math.max(most, ms)
  }
  return Math.max(most, stopped)
}

/** Why the seals and numbers on a tape are not those that we saw, or null. sums: of the pieces of the tape, the last one up to the end of the run. */
export function notOurs(rows: readonly (Row & { sum: string })[], run: ToldRun, sums: readonly string[]): string | null {
  if (rows.length !== run.seals.length + 1) return `The tape has ${run.seals.length + 1} pieces, and ${rows.length} were handed in while it was played.`
  for (const [i, r] of rows.entries()) {
    const s = run.seals[i] ?? { at: run.end, steps: Math.round(run.seconds * 60) }
    if (r.sum !== sums[i]) return `Piece ${i + 1} of the tape is not the one that was handed in while it was played.`
    if (r.steps !== s.steps || Math.abs(r.t - (s.at - run.seedAt)) > PROOF.off) return `Piece ${i + 1} of the tape ends at another moment than it said while it was played.`
  }
  let n = 0
  for (const l of run.luck) {
    if (l.n <= n || rows[l.n - 1]?.luck !== l.v) return 'The tape has a number for its luck that we did not give.'
    if (l.at < (run.seals[l.n - 1]?.at ?? Infinity)) return 'The tape has a number for its luck before it can have been there.'
    n = l.n
  }
  return null
}

export type Kind = 'none' | 'clock' | 'lie'
/** ok: it was played in real time. slept: only when a broken connection is forgiven. */
export interface Proved { ok: boolean; slept: boolean; kind?: Kind; why?: string }

const seconds = (ms: number) => `${Math.round(ms / 1000)} seconds`
/** What the times say. off: from behind() and without(). */
export function verdict(late: number, early: number): Proved {
  if (early > PROOF.early) return { ok: false, slept: false, kind: 'clock', why: `Its clock went ${seconds(early)} faster than ours.` }
  if (late <= PROOF.late) return { ok: true, slept: false }
  if (late <= PROOF.late + PROOF.lost) return { ok: true, slept: true }
  return { ok: false, slept: false, kind: 'clock', why: `What was played reached us up to ${seconds(late)} late. A connection that was gone looks the same.` }
}
