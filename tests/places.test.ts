import { expect, test } from 'vitest'
import { createPlaces, errand, PlaceGone, STEP_MS, type Held, type Rank, type Spot } from '../src/lib/server/ai/places'

// The line for the browsers that test games.

const world = (most = 1) => {
  const here: Spot & { most: number } = { name: 'here', most, taken: 0 }, there: (Spot & { most: number })[] = []
  const clock = { now: 0 }, line = createPlaces<Spot>(() => [...there, here], () => clock.now), log: string[] = []
  /** Asks for a place and writes down who gets one. */
  const ask = (name: string, rank: Rank, gives = false, wants: Parameters<typeof line.take>[0] = {}) => {
    const it = { held: undefined as Held | undefined, gone: '', free: () => it.held!.free() }
    void errand(rank, () => line.take(wants), gives).then((h) => { it.held = h; log.push(name) }, (e: Error) => { it.gone = e.name })
    return it
  }
  return { here, there, clock, line, log, ask }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

test('a first version comes before everything that waits, and whoever has the same rank in the order they came', async () => {
  const w = world(), busy = w.ask('busy', 'build')
  const all = [w.ask('calm', 'calm'), w.ask('check', 'check'), w.ask('build 1', 'build'), w.ask('build 2', 'build'), w.ask('now', 'now'), w.ask('first 1', 'first'), w.ask('first 2', 'first')]
  await tick()
  expect(w.line.waiting()).toEqual({ first: 2, now: 1, build: 2, check: 1, calm: 1 })
  busy.free()
  for (const who of [6, 5].map((i) => all[i]!).reverse().concat([4, 2, 3, 1, 0].map((i) => all[i]!))) { await tick(); who.free() }
  await tick()
  expect(w.log).toEqual(['busy', 'first 1', 'first 2', 'now', 'build 1', 'build 2', 'check', 'calm'])
  expect(w.line.busy()).toBe(0)
})

test('whoever has waited long moves up, but never before a first version', async () => {
  const w = world(), busy = w.ask('busy', 'build')
  const calm = w.ask('calm', 'calm')
  w.clock.now = 4 * STEP_MS
  const now = w.ask('now', 'now'), first = w.ask('first', 'first')
  for (const who of [busy, first, calm, now]) { await tick(); who.free() }
  expect(w.log).toEqual(['busy', 'first', 'calm', 'now'])
})

test('work that can wait gives its browser away for a first version, once for each of them', async () => {
  const w = world(2), a = w.ask('check a', 'check', true), b = w.ask('check b', 'check', true)
  await tick()
  w.ask('build', 'build')
  await tick()
  expect([a, b].map((x) => x.held!.gave.aborted)).toEqual([false, false])
  const first = w.ask('first', 'first')
  await tick()
  expect([a, b].filter((x) => x.held!.gave.aborted)).toHaveLength(1)
  w.line.next()
  expect([a, b].filter((x) => x.held!.gave.aborted)).toHaveLength(1);
  [a, b].find((x) => x.held!.gave.aborted)!.free()
  await tick()
  expect(first.held).toBeTruthy()
  expect(w.log).toEqual(['check a', 'check b', 'first'])
})

test('a build never gives its browser away', async () => {
  const w = world(), build = w.ask('build', 'build')
  await tick()
  w.ask('first', 'first')
  await tick()
  expect(build.held!.gave.aborted).toBe(false)
})

test('a test program that comes up is used at once, and one that is wanted by name and goes away is said to be gone', async () => {
  const w = world(), away = { name: 'http://t:1', away: true, most: 2, taken: 0 }
  w.ask('one', 'build'); w.ask('two', 'build')
  await tick()
  expect(w.log).toEqual(['one'])
  w.there.push(away)
  w.line.next()
  await tick()
  expect(w.log).toEqual(['one', 'two'])
  expect(away.taken).toBe(1)
  w.ask('again there', 'build', false, { at: 'http://t:1' })
  await tick()
  expect(away.taken).toBe(2)
  const third = w.ask('and again', 'build', false, { at: 'http://t:1' })
  w.there.length = 0
  w.line.next()
  await tick()
  expect(third.gone).toBe(PlaceGone.name)
})

test('what needs files of this process waits for its own browser, also when that one is there for nothing else', async () => {
  const w = world(0)
  w.there.push({ name: 'http://t:1', away: true, most: 1, taken: 0 })
  const own = w.ask('own', 'calm', false, { own: true }), other = w.ask('other', 'build')
  await tick()
  expect(own.held!.spot.name).toBe('here')
  expect(other.held!.spot.name).toBe('http://t:1')
})

test('whoever stops waiting leaves the line', async () => {
  const w = world(), busy = w.ask('busy', 'build'), stop = new AbortController(), gone = w.ask('gone', 'first', false, { signal: stop.signal })
  await tick()
  stop.abort()
  await tick()
  expect(gone.gone).toBe('Error')
  expect(w.line.waiting().first).toBe(0)
  busy.free()
  busy.free()
  expect(w.here.taken).toBe(0)
})
