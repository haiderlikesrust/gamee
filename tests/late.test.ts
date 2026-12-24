import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Post, stoodStill } from '../src/components/game/late'
import { ApiFailure } from '../src/lib/client'

// The end of a run on a bad connection.

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })
const offline = () => new ApiFailure('Offline', 0, 'offline')

test('the score of a run waits for the connection, and says how long it waited', async () => {
  const p = new Post(), late: number[] = [], waits = vi.fn()
  let up = false
  const sent = p.send(async (ms) => { late.push(ms); if (!up) throw offline(); return ms }, { onWait: waits })
  await vi.advanceTimersByTimeAsync(20_000)
  up = true
  await vi.advanceTimersByTimeAsync(15_000)
  expect(await sent).toBe(late.at(-1))
  expect(late.slice(0, 5)).toEqual([0, 1000, 3000, 7000, 15_000])
  expect(late.at(-1)).toBe(30_000)
  expect(waits).toHaveBeenCalledTimes(1)
})

test('an answer is an answer, also a bad one, and after ten minutes it stops', async () => {
  const p = new Post(), no = vi.fn(async () => { throw new ApiFailure('Gone', 404) })
  await expect(p.send(no)).rejects.toThrow('Gone')
  expect(no).toHaveBeenCalledTimes(1)
  const ever = p.send(async () => { throw offline() }).catch((e: Error) => e.message)
  await vi.advanceTimersByTimeAsync(11 * 60_000)
  expect(await ever).toBe('Offline')
})

test('whoever starts the next run sends the last one first', async () => {
  const p = new Post(), order: string[] = []
  let up = false
  void p.send(async () => { if (!up) throw offline(); order.push('end') })
  await vi.advanceTimersByTimeAsync(4000)
  expect(await p.hurry()).toBe(false)
  up = true
  expect(await p.hurry()).toBe(true)
  order.push('start')
  expect(order).toEqual(['end', 'start'])
  expect(await p.hurry()).toBe(true)
})

test('and does not wait for a request that hangs', async () => {
  const p = new Post()
  void p.send(() => new Promise(() => {}))
  const first = p.hurry()
  await vi.advanceTimersByTimeAsync(6000)
  expect(await first).toBe(false)
})

test('a clock that stood still', () => {
  const lost = stoodStill()
  vi.advanceTimersByTime(60_000)
  expect(lost()).toBe(0)
  vi.setSystemTime(Date.now() + 300_000)
  expect(lost()).toBe(300_000)
})
