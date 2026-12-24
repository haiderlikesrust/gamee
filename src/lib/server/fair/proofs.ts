import { createHash, randomInt } from 'node:crypto'
import type { Seal } from '../../bridge'
import { behind, notOurs, PROOF, verdict, without, type Proved, type Row } from '../../proofs'
import type { ToldRun } from '../../tape-tell'
import { all, get, kvGet, kvSet, run, tx } from '../db'
import { fail } from '../http'
import { DAY, HOUR, MINUTE, SECOND } from '../rate'
import { fairOn, proofsSince, seedOfRun, type FairSeed } from './seeds'

// Was a run played while its time went by? The page hands in a seal of the tape every 20 seconds and gets a fresh number for
// it. What that is good for stands in proofs.ts of src/lib, and what a player notices of it in docs/FAIR-PLAY.md.

export type { Proved } from '../../proofs'
type Kept = Row & { sum: string }
/** What stays of a run when its seals are deleted. kept: what a tape that still comes is compared with, see fold(). */
type Said = Proved & { kept?: { rows: [at: number, t: number, steps: number, why: Seal['why'], luck: number | null][]; sums: string } }
const digest = (sums: readonly string[]) => createHash('sha256').update(sums.join()).digest('hex')
const sealsOf = (seedId: number) => all<Kept>('SELECT n, at, t, steps, why, sum, luck FROM fair_seals WHERE seed_id = ? ORDER BY n', seedId)

/** Takes one seal of a run that goes on, or of its end. The same one twice gives the same answer. */
export function takeSeal(gameId: string, sessionId: string, seed: number, s: Seal, now = Date.now()): { luck: number | null } {
  return tx(() => {
    const of = get<FairSeed>('SELECT * FROM fair_seeds WHERE session_id = ? AND seed = ? AND game_id = ?', sessionId, seed, gameId)
    if (!of || of.said !== null) fail(404, 'no_run', 'We do not know this run.')
    const last = get<{ n: number; why: string }>('SELECT n, why FROM fair_seals WHERE seed_id = ? ORDER BY n DESC LIMIT 1', of.id)
    if (last && s.n <= last.n) {
      const had = get<Kept>('SELECT * FROM fair_seals WHERE seed_id = ? AND n = ?', of.id, s.n)
      return had?.sum === s.sum ? { luck: had.luck } : fail(409, 'have_it', 'Another part of this run is here already.')
    }
    if (last?.why === 'end' || s.n !== (last?.n ?? 0) + 1) fail(409, 'order', 'A part of this run is missing.')
    // Not when the game stops: then somebody would have all the time there is to think about what the number brings.
    const before = get<{ at: number | null }>('SELECT MAX(at) at FROM fair_seals WHERE seed_id = ? AND luck IS NOT NULL', of.id)?.at ?? of.at
    const luck = (s.why === 'time' || s.why === 'resume') && now - before >= PROOF.luck ? randomInt(0, 2 ** 32) : null
    run('INSERT INTO fair_seals(seed_id, n, at, t, steps, why, sum, luck) VALUES(?,?,?,?,?,?,?,?)', of.id, s.n, now, s.t, s.steps, s.why, s.sum, luck)
    return { luck }
  })
}


/** Runs from before are judged as they were. */
const isOld = (r: { started_at: number; opened_at: number }) => r.opened_at < proofsSince() && r.started_at < proofsSince() + HOUR

/**
 * Whether this run was played in real time, as far as we know. Without \`told\` only the times are looked at, and that costs next to
 * nothing. With it also whether the tape is the one that was sealed. raw: the tape it stands on, unpacked: the whole visit, or the
 * piece of this run. Null: nobody asked for seals then. The last seal comes with the end of a run or some seconds later.
 */
export function proved(runId: string, told?: { run: ToldRun; raw: Uint8Array }): Proved | null {
  const of = seedOfRun(runId)
  if (!of) {
    const r = get<{ started_at: number; opened_at: number }>('SELECT r.started_at, s.started_at opened_at FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = ?', runId)
    return r && isOld(r) ? null : { ok: false, slept: false, kind: 'none', why: 'It began without a seed of ours, for example because there was no connection.' }
  }
  if (of.said === null) return look(of, sealsOf(of.id), told)
  const { kept, ...said } = JSON.parse(of.said) as Said
  if (!told || !said.ok) return said
  // Without that somebody could hand in anything in time, and think of a run for it days later.
  if (!kept) return { ok: false, slept: false, kind: 'none', why: 'Its tape came so late that nothing is left to compare it with.' }
  return look(of, kept.rows.map(([at, t, steps, why, luck], i) => ({ n: i + 1, at: of.at + at, t, steps, why, luck, sum: '' })), told, kept.sums)
}
/** whole: the sum over the sums of all pieces, when that is all we have of them. */
function look(of: FairSeed, rows: Kept[], told?: { run: ToldRun; raw: Uint8Array }, whole?: string): Proved {
  if (rows.at(-1)?.why !== 'end') return { ok: false, slept: false, kind: 'none', why: rows.length ? 'Its end was never handed in while it was played.' : 'Nothing of it was handed in while it was played.' }
  // While our own server was gone nothing could be handed in. That is our time and no broken connection of a player.
  const { late: all, early } = behind(of.at, rows), away = awayIn(of.at, rows.at(-1)!.at), late = Math.max(0, all - away)
  if (!told) return verdict(late, early)
  const { run: r, raw } = told, lie = (why: string): Proved => ({ ok: false, slept: false, kind: 'lie', why })
  if (r.seed !== of.seed) return lie('It does not begin with the seed we gave.')
  // The piece alone begins at 0, and in the tape of a visit there are others before it.
  const [from, to] = r.bytes, base = raw.length === to - from ? from : 0, ends = [...r.seals.map((s) => s.to), to]
  const sums = ends.map((e, i) => createHash('sha256').update(raw.subarray((ends[i - 1] ?? from) - base, e - base)).digest('hex'))
  if (whole !== undefined) { if (digest(sums) !== whole) return lie('Its tape is not the one that was handed in while it was played.'); rows = rows.map((x, i) => ({ ...x, sum: sums[i]! })) }
  const wrong = notOurs(rows, r, sums)
  return wrong ? lie(wrong) : verdict(Math.max(late, without(rows, r) - away), early)
}

// ---- When we were gone ourselves ----

/** The site writes down this often that it is there. Every new version of it starts the site anew, in the middle of the runs of others. */
export const BEAT = 5 * SECOND
const ALIVE = 'fair.alive', AWAY = 'fair.away'
/** No run gets more than this out of it. */
const MOST_AWAY = 5 * MINUTE
type Gone = [from: number, to: number]
/** Called by the site, and by nobody else. When the last time is too long ago, nobody could reach it in between. */
export function stillHere(now = Date.now()): void {
  const last = kvGet<number>(ALIVE)
  if (last && now - last > 2 * BEAT) kvSet(AWAY, [...(kvGet<Gone[]>(AWAY) ?? []).filter(([, to]) => to > now - REMEMBER), [last, now]].slice(-500))
  kvSet(ALIVE, now)
}
/** How long the site was gone between two moments, in milliseconds. */
export function awayIn(from: number, to: number): number {
  return Math.min(MOST_AWAY, (kvGet<Gone[]>(AWAY) ?? []).reduce((n, [a, b]) => n + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0))
}

/** The last seal goes its own way, so it can come after the end of its run and after the tape. Until then nothing is said about it. */
export const SEAL_WAIT = MINUTE
/** Whether the last seal of this run may still be on its way. */
export function sealing(runId: string, now = Date.now()): boolean {
  return get(`SELECT 1 FROM runs r WHERE r.id = ? AND ${SEALING}`, runId, now - SEAL_WAIT) !== undefined
}
/** The same for a query that has the run as r. It needs the time before which it is too late. */
export const SEALING = `(r.ended_at > ? AND EXISTS (SELECT 1 FROM fair_seeds s WHERE s.run_id = r.id AND s.said IS NULL AND NOT EXISTS (SELECT 1 FROM fair_seals x WHERE x.seed_id = s.id AND x.why = 'end')))`

/** Seals are only needed until their run is checked. After that a run that can still win keeps the short of them. */
const STAY = 2 * DAY
/** A contest goes on for up to four weeks, and a run of its first day can come onto a paid place on its last one. */
const fold = (of: FairSeed): Said => {
  const rows = sealsOf(of.id), said = look(of, rows)
  const counts = said.ok && get(`SELECT 1 FROM runs x JOIN rounds r ON r.game_id = x.game_id AND r.starts_at <= x.ended_at AND r.ends_at > x.ended_at WHERE x.id = ? AND x.accepted = 1 AND r.kind IN ('contest','event') AND r.status IN ('waiting','running','paying') LIMIT 1`, of.run_id)
  return counts ? { ...said, kept: { rows: rows.map((r) => [r.at - of.at, r.t, r.steps, r.why, r.luck]), sums: digest(rows.map((r) => r.sum)) } } : said
}
/** And what they said as long as anything about a run can still be decided: the longest round, a payment that waits, and some room. */
const REMEMBER = 45 * DAY
/** Deletes what nobody needs any more. The worker calls it every few minutes, with the tapes. */
export function tidyProofs(now = Date.now()): number {
  if (!fairOn()) return 0
  run('DELETE FROM fair_seeds WHERE run_id IS NULL AND at < ?', now - HOUR)
  run('DELETE FROM fair_seeds WHERE at < ?', now - REMEMBER)
  const old = all<FairSeed>(`SELECT s.* FROM fair_seeds s WHERE s.at < ? AND s.said IS NULL AND s.run_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM fair_runs f WHERE f.run_id = s.run_id AND f.asked = 1 AND f.again IS NULL) ORDER BY s.at LIMIT 5000`, now - STAY)
  tx(() => {
    for (const s of old) {
      run('UPDATE fair_seeds SET said = ? WHERE id = ?', JSON.stringify(fold(s)), s.id)
      run('DELETE FROM fair_seals WHERE seed_id = ?', s.id)
    }
  })
  return old.length
}
