import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { ENGINE_FILES, type GameLook, type TemplateId } from '../../types'
import { get, kvGet, kvSet, run } from '../db'

// What is known about each finished game that a coin can start from: whether these very files were built and opened in a
// browser, and what came of it. The worker finds that out (health.ts), and every process reads it here.

/** opened: built, opened and played. built: no browser on this machine, so nobody has opened it. failed: it is not offered. */
export interface BaseState { hash: string; state: 'opened' | 'built' | 'failed'; why?: string; at: number }

const KEY = (id: string) => `base:${id}`
const LOOK_AGAIN_MS = 30_000
const hashes = new Map<string, { hash: string; at: number }>()

function filesIn(dir: string, at = ''): string[] {
  return readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(dir, `${at}${e.name}/`) : [`${at}${e.name}`])).sort()
}

const engines = new Map<string, { at: number; hash: string }>()
function engineHash(look: GameLook): string {
  const file = path.resolve(process.cwd(), 'public/engine/v1', ENGINE_FILES[look])
  const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs
  if (at === undefined) return 'none'
  const known = engines.get(file)
  if (known?.at === at) return known.hash
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
  engines.set(file, { at, hash })
  return hash
}

/** The files of a base and the engine it runs on. The same files have the same hash on every machine. */
export function baseHash(dir: string, look: GameLook, fresh = false): string {
  const known = hashes.get(dir)
  if (known && !fresh && Date.now() - known.at < LOOK_AGAIN_MS) return known.hash
  const h = createHash('sha256').update(engineHash(look))
  for (const f of filesIn(dir)) h.update(`\0${f}\0`).update(readFileSync(path.join(dir, f)))
  const hash = h.digest('hex')
  hashes.set(dir, { hash, at: Date.now() })
  return hash
}
export const filesChanged = (dir: string) => hashes.delete(dir)

export const baseState = (id: string) => kvGet<BaseState>(KEY(id)) ?? null
export const noteBase = (id: TemplateId, s: Omit<BaseState, 'at'>) => kvSet(KEY(id), { ...s, at: Date.now() })
/** For a base that did not build in the middle of a launch. The worker checks it again within a minute. */
export const lookAgain = (id: string) => { if (get('SELECT 1 FROM kv WHERE key = ?', KEY(id))) run('DELETE FROM kv WHERE key = ?', KEY(id)) }

/** Why these files cannot start a game, when somebody has tried and it did not work. A new version of them gets a new chance. */
export function failedBefore(id: TemplateId, dir: string, look: GameLook): string | null {
  const known = baseState(id)
  return known?.state === 'failed' && known.hash === baseHash(dir, look) ? known.why ?? 'It did not run.' : null
}
