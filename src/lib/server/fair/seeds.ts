import { createHash, randomInt } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import type { StartFair } from '../../fair-wire'
import { ENGINE_FILES, type GameLook } from '../../types'
import { get, kvGet, kvSet, run } from '../db'
import { dataPath, env } from '../env'

// Where chance starts in every run, and which engine a player has. Both have to be known before a run can be played again.

export const fairOn = () => env().FAIR_PLAY === 'on'

const SINCE = 'fair.since'
/** From when on this site knows how runs were played. Rounds that began before are paid as they were promised, without a check. */
export function fairSince(now = Date.now()): number {
  if (!fairOn()) {
    // Switched on again it starts anew: nobody has a tape of what was played in between.
    if (kvGet<number>(SINCE) !== undefined) run('DELETE FROM kv WHERE key = ?', SINCE)
    return Infinity
  }
  const since = kvGet<number>(SINCE)
  if (since !== undefined) return since
  kvSet(SINCE, now)
  return now
}

// ---- Seeds ----------------------------------------------------------------------------

export interface FairSession { session_id: string; game_id: string; setup: string; engine: string }
export const sessionOfPlay = (id: string) => get<FairSession>('SELECT session_id, game_id, setup, engine FROM fair_sessions WHERE session_id = ?', id)
/** A seed as it was given. run_id: the run that began with it. said: what its seals said, once they are gone. */
export interface FairSeed { id: number; game_id: string; session_id: string; wallet: string; seed: number; place: string; at: number; run_id: string | null; said: string | null }
export const seedOfRun = (runId: string) => get<FairSeed>('SELECT * FROM fair_seeds WHERE run_id = ?', runId)

/**
 * A seed for one run, when somebody has pressed Play. It is chance, nobody has seen it before, and from here on its time counts:
 * see proofs.ts. Whoever asks again for the same run, because the answer got lost, gets the same one with the same time.
 */
export function giveSeed(sessionId: string, wallet: string, place: Pick<StartFair, 'visit' | 'nth'>, now = Date.now()): number | undefined {
  const s = fairOn() ? sessionOfPlay(sessionId) : undefined
  if (!s) return undefined
  const where = `${place.visit}/${place.nth}`, open = get<{ seed: number }>('SELECT seed FROM fair_seeds WHERE session_id = ? AND place = ? AND run_id IS NULL', sessionId, where)
  if (open) return open.seed
  const seed = randomInt(1, 0xffffffff)
  run('INSERT INTO fair_seeds(game_id, session_id, wallet, seed, place, at) VALUES(?,?,?,?,?,?)', s.game_id, sessionId, wallet, seed, where, now)
  return seed
}

/**
 * The run that has begun takes its seed. False: we did not give it here, or another run has it already, or this wallet asked for
 * another one since then. Or somebody could collect a hundred, look at all of them and begin with the best.
 */
export function takeSeed(sessionId: string, seed: number | null, runId: string): boolean {
  if (seed === null) return false
  if (run(`UPDATE fair_seeds SET run_id = ? WHERE session_id = ? AND seed = ? AND run_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM fair_seeds n WHERE n.game_id = fair_seeds.game_id AND n.wallet = fair_seeds.wallet AND n.id > fair_seeds.id)`, runId, sessionId, seed).changes) return true
  // A page that was open when seeds were still given before a run. Its session is gone a day later.
  return get(`SELECT 1 FROM fair_sessions s, json_each(s.seeds) j WHERE s.session_id = ? AND j.value ->> 'seed' = ? AND s.created_at < ?
    AND NOT EXISTS (SELECT 1 FROM fair_runs f JOIN runs r ON r.id = f.run_id WHERE r.session_id = s.session_id AND f.seed = ?)`, sessionId, seed, proofsSince(), seed) !== undefined
}

const PROOFS = 'fair.proofs'
/** From when on every run needs a seed of its own and seals. A page that was open then still has the program of before for a while. */
export function proofsSince(now = Date.now()): number {
  const since = kvGet<number>(PROOFS)
  if (since !== undefined) return since
  kvSet(PROOFS, now)
  return now
}

// ---- Engines --------------------------------------------------------------------------

const publicEngine = (look: GameLook) => path.join(/* turbopackIgnore: true */ process.cwd(), 'public', 'engine', 'v1', ENGINE_FILES[look])
/** Laid out like public/engine, so that a stage can serve it from there. */
export const engineDir = (hash: string) => dataPath('engines', hash)
const seen = new Map<string, { mark: string; hash: string }>()

/**
 * What the engine of a look is right now, by its content. A copy is kept beside the tapes: the site may get a new engine
 * while a contest is on, and a run can only be played again with the one it was played with.
 */
export function engineNow(look: GameLook): string {
  const file = publicEngine(look), at = statSync(/* turbopackIgnore: true */ file, { throwIfNoEntry: false })
  if (!at) return ''
  const mark = `${at.mtimeMs}/${at.size}`, known = seen.get(look)
  let hash = known?.mark === mark ? known.hash : ''
  if (!hash) {
    hash = createHash('sha256').update(readFileSync(/* turbopackIgnore: true */ file)).digest('hex').slice(0, 32)
    seen.set(look, { mark, hash })
  }
  const copy = path.join(engineDir(hash), 'v1', ENGINE_FILES[look])
  if (existsSync(/* turbopackIgnore: true */ copy)) return hash
  try {
    mkdirSync(path.dirname(copy), { recursive: true })
    const half = `${copy}.${process.pid}`
    copyFileSync(/* turbopackIgnore: true */ file, half)
    // The website and the worker may do this at the same time. Both have the same bytes.
    try { renameSync(half, copy) } catch (e) { rmSync(half, { force: true }); if (!existsSync(/* turbopackIgnore: true */ copy)) throw e }
  } catch (e) {
    // Nobody has to wait for their game because a disk is full. Their prize is looked at by hand then.
    console.error(`[fair] the engine was not copied: ${(e as Error).message}`)
  }
  return hash
}

/** The folder with this engine, or null when it is gone. Then its copy is made again if it is still the one of the site. */
export function engineFolder(hash: string, look: GameLook): string | null {
  const there = () => existsSync(/* turbopackIgnore: true */ path.join(engineDir(hash), 'v1', ENGINE_FILES[look]))
  return hash && (there() || (engineNow(look) === hash && there())) ? engineDir(hash) : null
}
