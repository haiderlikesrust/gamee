import { createHmac } from 'node:crypto'
import { get, run } from './db'
import { HttpError } from './http'
import { sessionSecret } from './secret'

export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

let nextSweep = 0

/** Counters of a minute or less. MOST: with more than this, those that began first are forgotten. */
interface Count { count: number; reset: number }
const counts = ((globalThis as unknown as { __plootCounts?: Map<string, Count> }).__plootCounts ??= new Map()), MOST = 200_000
let nextTidy = 0
/**
 * Every question of every open page counts here. Written to the disk, that was the largest part of what a full site had to
 * do. A minute is over soon, so nothing is lost with a restart, and two processes that each count for themselves are fine.
 */
function hitHere(key: string, max: number, windowMs: number, now: number): number {
  if (now >= nextTidy || nextTidy > now + 2 * MINUTE) {
    nextTidy = now + MINUTE
    for (const [k, c] of counts) if (c.reset <= now || c.reset > now + 2 * MINUTE) counts.delete(k)
  }
  let c = counts.get(key)
  if (!c || c.reset <= now || c.reset > now + windowMs + MINUTE) {
    counts.delete(key)
    if (counts.size >= MOST) counts.delete(counts.keys().next().value!)
    counts.set(key, c = { count: 0, reset: now + windowMs })
  }
  c.count++
  return c.count > max ? c.reset - now : 0
}

/**
 * Fixed window counter. Returns how long to wait, or 0. Up to a minute it is kept in memory. Longer ones hold back what costs
 * money or fills the disk, so they are in the database, for every process and after a restart. Keys can hold an address, so
 * only their hash is stored.
 */
export function hit(key: string, max: number, windowMs: number, now = Date.now()): number {
  if (windowMs <= MINUTE) return hitHere(key, max, windowMs, now)
  if (now >= nextSweep) {
    nextSweep = now + 10 * MINUTE
    run('DELETE FROM rate_limits WHERE reset_at <= ?', now)
    run('DELETE FROM nonces WHERE expires_at <= ?', now)
  }
  // An end that lies further away than the window was written while the clock was wrong.
  const over = `reset_at <= ?3 OR reset_at > ?2 + ${MINUTE}`
  const row = get<{ count: number; reset_at: number }>(
    `INSERT INTO rate_limits(key, count, reset_at) VALUES(?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN ${over} THEN 1 ELSE count + 1 END,
       reset_at = CASE WHEN ${over} THEN ?2 ELSE reset_at END
     RETURNING count, reset_at`, createHmac('sha256', sessionSecret()).update(key).digest('base64url'), now + windowMs, now)!
  return row.count > max ? row.reset_at - now : 0
}

function wait(ms: number) {
  const s = Math.ceil(ms / SECOND)
  if (s < 60) return s === 1 ? '1 second' : `${s} seconds`
  const m = Math.ceil(s / 60)
  if (m < 90) return m === 1 ? '1 minute' : `${m} minutes`
  return `${Math.ceil(m / 60)} hours`
}

export function limit(key: string, max: number, windowMs: number, what = 'That is too many requests.') {
  const left = hit(key, max, windowMs)
  if (left > 0) throw new HttpError(429, 'rate_limited', `${what} Try again in ${wait(left)}.`, { 'Retry-After': String(Math.ceil(left / SECOND)) })
}

const holder = globalThis as unknown as { __plootLocks?: Map<string, Promise<unknown>> }
const locks = (holder.__plootLocks ??= new Map())

/** Runs work for the same key one after the other. Two clicks on one button must not settle twice. */
export async function oneAtATime<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const before = locks.get(key) ?? Promise.resolve()
  const mine = before.then(fn, fn)
  const settled = mine.then(() => {}, () => {})
  locks.set(key, settled)
  try {
    return await mine
  } finally {
    if (locks.get(key) === settled) locks.delete(key)
  }
}
