import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { ENGINE_FILES, type GameLook, type TemplateId } from '../../types'
import { get, kvGet, kvSet, run } from '../db'
import type { SameTest } from './same'

// What is known about each finished game that a coin can start from: whether these very files were built and opened in a
// browser, and what came of it. The worker finds that out (health.ts), and every process reads it here.

/** opened: built, opened and played. built: no browser on this machine, so nobody has opened it. failed: it is not offered. */
export interface BaseState {
  hash: string; state: 'opened' | 'built' | 'failed'; why?: string; at: number
  /** This machine has a reason of its own, which counts more than the list of games that were played before the release. */
  own?: true
  /** Whether a run of it comes out the same twice. */
  again?: SameTest
}

const KEY = (id: string) => `base:${id}`
const LOOK_AGAIN_MS = 30_000
const hashes = new Map<string, { hash: string; at: number }>()

/** Sorted by the numbers of the letters, which no language and no system changes. */
function filesIn(dir: string, at = ''): string[] {
  return readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(dir, `${at}${e.name}/`) : [`${at}${e.name}`])).sort()
}

const engines = new Map<string, { at: number; hash: string }>()
/** Changes with what is in the engine of this look. */
export function engineHash(look: GameLook): string {
  const file = path.resolve(process.cwd(), 'public/engine/v1', ENGINE_FILES[look])
  const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs
  if (at === undefined) return 'none'
  const known = engines.get(file)
  if (known?.at === at) return known.hash
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
  engines.set(file, { at, hash })
  return hash
}

const TEXT = /\.(js|json|md)$/
/** An editor on Windows can leave other line ends than the ones that git gives to everybody else. No game notices them. */
const bytesOf = (file: string) => { const b = readFileSync(file); return TEXT.test(file) && b.includes('\r\n') ? Buffer.from(b.toString('latin1').replaceAll('\r\n', '\n'), 'latin1') : b }

/** The files of a base and the engine it runs on. The same files have the same hash on every machine. */
export function baseHash(dir: string, look: GameLook, fresh = false): string {
  const known = hashes.get(dir)
  if (known && !fresh && Date.now() - known.at < LOOK_AGAIN_MS) return known.hash
  const h = createHash('sha256').update(engineHash(look))
  for (const f of filesIn(dir)) h.update(`\0${f}\0`).update(bytesOf(path.join(dir, f)))
  const hash = h.digest('hex')
  hashes.set(dir, { hash, at: Date.now() })
  return hash
}

/**
 * The bases that were played before the release on a computer with a graphics card, by the hash of their files and engine.
 * "npm run templates:prove" writes the file, and tests/proven.test.ts fails when it is out of date. A base whose hash fits
 * counts as opened on every machine: a small server without a graphics card has nothing to find out about it.
 */
export const PROVEN_FILE = 'games/proven.json'
let proven: { at: number; hashes: Record<string, string> } = { at: -1, hashes: {} }
export function provenHash(id: string): string | null {
  const file = path.resolve(process.cwd(), PROVEN_FILE), at = statSync(/* turbopackIgnore: true */ file, { throwIfNoEntry: false })?.mtimeMs ?? 0
  if (at !== proven.at) {
    let hashes: Record<string, string> = {}
    // A list that cannot be read proves nothing. The worker tries the games by itself then.
    if (at) try { hashes = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, 'utf8')) as Record<string, string> } catch { /* As above. */ }
    proven = { at, hashes }
  }
  return typeof proven.hashes?.[id] === 'string' ? proven.hashes[id] : null
}

export const filesChanged = (dir: string) => hashes.delete(dir)

export const baseState = (id: string) => kvGet<BaseState>(KEY(id)) ?? null
export const noteBase = (id: TemplateId, s: Omit<BaseState, 'at'>) => kvSet(KEY(id), { ...s, at: Date.now() })
/** A game made from this base, as it was made, has failed its check. The worker plays the base itself then, whatever the list says. */
export function doubtBase(id: TemplateId, dir: string, look: GameLook, why: string) {
  const hash = baseHash(dir, look), known = baseState(id)
  // Once for the same files. What the worker finds then stands.
  if (known?.hash !== hash || !known.own) noteBase(id, { hash, state: 'built', why: why.slice(0, 300), own: true })
}
/** For a base that did not build in the middle of a launch. The worker checks it again within a minute. */
export const lookAgain = (id: string) => { if (get('SELECT 1 FROM kv WHERE key = ?', KEY(id))) run('DELETE FROM kv WHERE key = ?', KEY(id)) }

/** Why these files cannot start a game, when somebody has tried and it did not work. A new version of them gets a new chance. */
export function failedBefore(id: TemplateId, dir: string, look: GameLook): string | null {
  const known = baseState(id)
  return known?.state === 'failed' && known.hash === baseHash(dir, look) && (known.own || known.hash !== provenHash(id)) ? known.why ?? 'It did not run.' : null
}

/** So long a base that nobody has tried waits for the worker. After that a clean build has to do: a slow machine must keep nobody from launching. */
const TRY_MS = 10 * 60_000
const unseen = new Map<string, number>()
const WANTED = 'base.wanted'
/** The base somebody wants to launch with. The worker tries it before the others. */
export const wantedBase = () => kvGet<string>(WANTED) ?? null

/** Whether the worker is still to try these very files. False when nobody would ever try them, because no worker runs. */
export function untried(id: TemplateId, dir: string, look: GameLook): boolean {
  const hash = baseHash(dir, look)
  if (baseState(id)?.hash === hash || hash === provenHash(id)) return false
  if ((kvGet<{ until: number }>('worker.lease')?.until ?? 0) < Date.now()) return false
  if (!unseen.has(hash)) unseen.set(hash, Date.now())
  if (Date.now() - unseen.get(hash)! > TRY_MS) return false
  if (wantedBase() !== id) kvSet(WANTED, id)
  return true
}
