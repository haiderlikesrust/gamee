import { expect, test, vi } from 'vitest'

vi.mock('@ploot/engine', () => ({ RECIPES: [], blockHerd: () => ({ spawn: () => ({ kind: 'mossback', dead: false, distance: () => 5, position: { copy: () => {} } }) }) }))
// @ts-expect-error the games are plain JavaScript
const { createNights } = await import('../games/templates/blocks/nights.js')
// @ts-expect-error the games are plain JavaScript
const { POINTS } = await import('../games/templates/blocks/points.js')

const LAST = 7
/** Lives through the days without doing anything, until the run ends. */
function wait(days: number, allBeacons: boolean) {
  const nothing = () => {}, moments: string[] = [], ends: string[] = []
  const sky: Record<string, unknown> & { day: number; hour: number; onDay?: () => void; onNight?: () => void } = { day: 1, hour: 8, still: null, late: false, night: false }
  const ctx = {
    num: (k: string) => ({ nights: LAST, dayMinutes: 3, nightMinutes: 2.6 } as Record<string, number>)[k] ?? 1,
    hud: { banner: nothing, toast: nothing }, audio: { music: nothing, play: nothing }, fx: { shake: nothing }, room: {}, player: { dead: false, position: { x: 0, z: 0 } }, mobs: { list: [] },
    moment: (key: string, n: number) => { moments.push(`${key} ${n}`) }, run: { end: (o: { title: string }) => ends.push(o.title) }, time: { after: nothing },
  }
  const points = { total: 0, tally: { nights: 0, beaten: 0 }, add(n: number) { this.total += n; return n } }
  createNights(ctx, { sky, world: { spawnSpots: () => [{ x: 9, z: 9 }] } }, { drops: {}, beacons: { all: allBeacons }, points })
  for (let d = 1; d <= days && !ends.length; d++) { sky.day = d; sky.hour = 19; sky.onNight!(); sky.day = d + 1; sky.hour = 6; sky.onDay!() }
  return { points, moments, ends }
}
const whole = POINTS.night * (LAST * (LAST + 1)) / 2

test('with all beacons lit and the beast alive, waiting for more mornings pays nothing', () => {
  const short = wait(LAST, true), long = wait(60, true)
  expect(short.points.total).toBe(whole)
  expect(long.points.total).toBe(whole)
  expect(long.points.tally.nights).toBe(LAST)
  expect(long.moments.filter((m) => m.startsWith('morning'))).toHaveLength(LAST)
  // The fight itself goes on.
  expect(long.ends).toEqual([])
})
test('without all beacons the run ends after the last night, and every night of it has paid', () => {
  const r = wait(60, false)
  expect(r.ends).toEqual(['You lasted all the nights'])
  expect(r.points.total).toBe(whole)
})
