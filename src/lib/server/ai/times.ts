import { AsyncLocalStorage } from 'node:async_hooks'
import { run } from '../db'

// Where the minutes of a build go: one row for every request to the model and for every part of a test, next to what the
// build has cost. Only for us: npm run times shows it. It never holds a word of a prompt or of a reply.

/**
 * ask: one request to the model. bundle: our check of the code, and putting it together. wait: until a browser was free.
 * play, alone, twice: the three parts of a playtest. second: the longer look for the second game of a mix. rooms: playing together.
 */
export type Timed = 'ask' | 'bundle' | 'wait' | 'play' | 'alone' | 'twice' | 'second' | 'rooms'
const clock = new AsyncLocalStorage<{ job: string; game: string }>()

/** Everything that fn does belongs to this job. */
export const onClock = <T>(job: string, game: string, fn: () => T): T => clock.run({ job, game }, fn)

/** Outside of a job nothing is written down. A log must never stop a build, so nothing here throws. */
export function noteTime(what: Timed, ms: number, info: Record<string, unknown> = {}): void {
  const c = clock.getStore()
  if (!c) return
  try {
    run('INSERT INTO job_times(job_id, game_id, what, ms, info, at) VALUES(?,?,?,?,?,?)', c.job, c.game, what, Math.round(ms), JSON.stringify(info), Date.now() - Math.round(ms))
  } catch (e) { console.error(`[times] ${(e as Error).message}`) }
}

export async function timed<T>(what: Timed, fn: () => Promise<T>, info?: (r: T) => Record<string, unknown>): Promise<T> {
  const began = Date.now()
  try {
    const r = await fn()
    noteTime(what, Date.now() - began, info?.(r))
    return r
  } catch (e) {
    noteTime(what, Date.now() - began, { error: (e as Error).message.split('\n')[0]!.slice(0, 120) })
    throw e
  }
}
