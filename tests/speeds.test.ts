import { expect, test, vi } from 'vitest'
import { speedOf, type Speed } from '../src/lib/server/ai/speeds'

// How fast a starting game runs is measured once for many new coins, but never against one of them.

const speed = (average: number): Speed => ({ fps: { average, low: average }, cost: 100 / average })
const says = (s: Speed) => vi.fn(async () => s)
const HOUR = 3_600_000

test('many coins that begin from the same game measure it once an hour, and one place says nothing about another', async () => {
  const one = says(speed(12))
  expect(await Promise.all(['a', 'b', 'c'].map((job) => speedOf('racer here', job, false, one, 0)))).toEqual([speed(12), speed(12), speed(12)])
  expect(one).toHaveBeenCalledTimes(1)
  await speedOf('racer there', 'a', false, one, 0)
  expect(one).toHaveBeenCalledTimes(2)
  const later = says(speed(9))
  expect(await speedOf('racer here', 'd', false, later, HOUR)).toEqual(speed(9))
})

test('a build that looks slow is only judged by what was measured for itself, and that once', async () => {
  await speedOf('fps here', 'a', false, says(speed(40)), 0)
  const mine = says(speed(11))
  expect(await speedOf('fps here', 'b', true, mine, 1000)).toEqual(speed(11))
  expect(await speedOf('fps here', 'b', true, mine, 2 * HOUR)).toEqual(speed(11))
  expect(mine).toHaveBeenCalledTimes(1)
})

test('when it could not be measured, whoever waited for it tries by himself, and so does the next one', async () => {
  const fails = vi.fn(async (): Promise<Speed> => { await new Promise((r) => setTimeout(r, 10)); throw new Error('Stopped') }), good = says(speed(20))
  const [a, b] = await Promise.all([speedOf('dash here', 'a', false, fails, 0), speedOf('dash here', 'b', false, good, 0)])
  expect([a, b]).toEqual([null, speed(20)])
  expect(await speedOf('dash here', 'a', false, good, 1)).toEqual(speed(20))
  expect(good).toHaveBeenCalledTimes(1)
})
