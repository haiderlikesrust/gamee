import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './bikerace-kit'

// The race of motorbikes around the coast: grid, lights, gates, laps, places, falls, the riding help, the finish.

let S: any
beforeAll(async () => { S = await stage() })
const D = 1 / 60
const heard = (g: any, k: string, who?: any) => g.heard.filter((h: any) => h[0] === k && (!who || h[2] === who))
const computer = () => { const u = [0, 0, 0, 0]; return (e: any, r: any) => r.command(...S.drive(e.craft, r.plan, e.who, r.cars.map((x: any) => x.craft), u), true) }
const keys = (seed: number, o = {}) => { const p = S.novice(new S.Rng(seed), o); return (e: any, r: any) => (r.t < 0 ? r.command(0, 0, 0, 0) : r.command(...p(e))) }

test('grid and lights: nobody moves before green, five lamps, green after three seconds', () => {
  const g = S.field(S.road(0), { me: true }), { race } = g, at = race.cars.map((e: any) => e.craft.position.clone())
  expect(race.cars.map((e: any) => e.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(race.own.place).toBe(6)
  for (let k = 0; k < 179; k++) { g.step((_e: any, r: any) => r.command(1, 0, 1, 0)); expect(race.state).toBe('lights') }
  race.cars.forEach((e: any, i: number) => expect(e.craft.position.distanceTo(at[i])).toBeLessThan(0.1)); expect(race.lights).toBe(5)
  g.step(); g.step(); expect(race.state).toBe('race'); expect(race.lights).toBe(0); expect(heard(g, 'light').map((h: any) => h[2])).toEqual([1, 2, 3, 4, 5]); expect(heard(g, 'green')).toHaveLength(1); expect(heard(g, 'green')[0][1]).toBeCloseTo(3, 1)
  for (let k = 0; k < 120; k++) g.step(computer()); for (const e of race.cars) expect(e.craft.speed).toBeGreaterThan(8)
})

describe.each(['easy', 'normal', 'hard'])('a whole race of eight, %s', (level) => {
  test('everybody comes home, all gates in order, falls are rare, nobody gets through a rail', () => {
    const R = S.road(0), g = S.field(R, { level, seed: 7 }), { race } = g, w: any[] = [], ms: number[] = []; let through = -99
    for (let k = 0; k < 60 * 500 && !race.over; k++) {
      const t = performance.now(); g.step(); ms.push(performance.now() - t)
      race.cars.forEach((e: any, i: number) => { const { spot: o } = e.craft; w[i] = S.watch(e, w[i]); through = Math.max(through, o.side - R.faceL[Math.max(0, o.i)], -o.side - R.faceR[Math.max(0, o.i)]); if (k % 60 === 0) expect(S.good(e.craft)).toBe(true) })
    }
    const rows = race.results; expect(rows.map((r: any) => r.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(rows.every((r: any) => !r.about && !r.out && r.laps.length === 2)).toBe(true)
    for (const r of rows) { expect(r.laps[0] + r.laps[1]).toBeCloseTo(r.time, 6); expect(r.best).toBe(Math.min(...r.laps)) }
    for (const e of race.cars) expect(heard(g, 'gate', e).map((h: any) => h[3])).toEqual(Array.from({ length: 48 }, (_, i) => i % 24))
    expect(through).toBeLessThan(0); expect(heard(g, 'fall').length).toBeLessThan(9); expect(heard(g, 'place').length).toBeGreaterThan(8); expect(Math.max(...w.map((x) => x.lean))).toBeGreaterThan(40)
    ms.sort((a, b) => a - b); expect(ms[Math.floor(ms.length * 0.95)]).toBeLessThan(2); expect(rows[0].time).toBeGreaterThan(0.985 * 2 * race.plan.time)
  }, 60_000)
})

test('the same seed is the same race, byte for byte, and another seed another one', () => {
  const run = (seed: number) => { const g = S.field(S.road(0), { me: true, seed }), h = createHash('sha256'), b = new Float64Array(8); g.run(100, keys(9), () => { for (const { craft: c } of g.race.cars) { b.set([c.position.x, c.position.y, c.position.z, c.velocity.x, c.q.y, c.q.z, c.steer, c.ride.lean]); h.update(b) } }); return h.digest('hex') }
  const a = run(3); expect(run(3)).toBe(a); expect(run(4)).not.toBe(a)
}, 60_000)

test('somebody new with four keys comes home, hardly falls, and is not alone at the end', () => {
  for (const seed of [1, 2, 3]) { const g = S.field(S.road(0), { me: true, level: 'easy', seed }); g.run(500, keys(seed + 4)); const me = g.race.own; expect(me.time).toBeGreaterThan(240); expect(me.time).toBeLessThan(345); expect(heard(g, 'fall', me).length).toBeLessThan(4) }
}, 60_000)

test('who only holds the power stays on the road, comes last on Normal, and one who rides well can win', () => {
  const g = S.field(S.road(0), { me: true, seed: 1 }); g.run(500, (_e: any, r: any) => r.command(1, 0, 0, 0)); expect(g.race.own.time).toBeGreaterThan(0); expect(g.race.own.place).toBe(8); expect(heard(g, 'fall', g.race.own)).toEqual([])
  const h = S.field(S.road(0), { me: true, seed: 1 }); h.race.own.who = S.character(new S.Rng(5), 0, 0.97, h.race.course.length, 3); h.run(500, computer()); expect(h.race.own.place).toBe(1)
}, 60_000)

test('a fall: the bike lies there, the sector is not clean, and he is back on the road within four seconds, slow and untouchable', () => {
  const g = S.field(S.road(0), { n: 1, me: true }), { race } = g, me = race.own, c = me.craft; g.run(16, computer()); expect(c.speed).toBeGreaterThan(40)
  c.ride.crash('low'); g.step(computer()); expect(c.fall).toBeGreaterThan(0); expect(heard(g, 'fall', me)).toHaveLength(1); const at = race.t, way = me.way; let up = 0
  g.run(6, computer(), () => { if (!up && !c.fall) { up = race.t - at; expect(c.ghost).toBeGreaterThan(0); expect(c.speed).toBeLessThan(35); expect(Math.abs(c.spot.side)).toBeLessThan(c.course.half(c.spot.s)) } }); expect(up).toBeGreaterThan(1.5); expect(up).toBeLessThan(4)
  expect(me.way).toBeGreaterThan(way); g.run(60, computer()); expect(heard(g, 'sector').some((h: any) => h[5] === false)).toBe(true); expect(heard(g, 'fall', me)).toHaveLength(1)
}, 30_000)

test('into the rail at any angle: it never lets a bike or its rider through', () => {
  const R = S.road(0)
  for (const [k, turn] of [0.12, 0.35, 0.7, 1.2, 1.57].entries()) for (const side of [-1, 1]) {
    const c = S.bike(R), s = 700 + 900 * k; c.reset(s, 0, 55); c.enabled = true; c.auto = true; c.ride.way += side * turn; c.ride.yaw += side * turn; c.velocity.applyAxisAngle(new S.THREE.Vector3(0, 1, 0), side * turn)
    for (let n = 0; n < 60 * 3; n++) { c.command?.(1, 0, 0, 0); c.tick(D); const i = Math.max(0, c.spot.i); expect(c.spot.side).toBeLessThan(R.faceL[i]); expect(-c.spot.side).toBeLessThan(R.faceR[i]); expect(S.good(c)).toBe(true) }
  }
})

test('bikes that touch are pushed apart, and hardly ever fall from it', () => {
  let knocks = 0, falls = 0; for (let seed = 1; seed <= 4; seed++) { const g = S.field(S.road(0), { level: 'hard', seed }); g.run(45); knocks += heard(g, 'knock').length; falls += heard(g, 'fall').length } expect(knocks).toBeGreaterThan(3); expect(falls).toBeLessThan(knocks * 0.5 + 1)
}, 60_000)

test('Back stands him on the road again, and time runs out only for the last one', () => {
  const g = S.field(S.road(0), { n: 4, me: true, laps: 1, level: 'hard' }), { race } = g; g.run(5, computer()); expect(race.back()).toBe(true); expect(race.back()).toBe(false); g.run(4, computer()); expect(race.own.craft.speed).toBeGreaterThan(5)
  g.run(400, (_e: any, r: any) => r.command(0, 1, 0, 0)); expect(race.over).toBe(true); expect(race.own.time).toBe(0); expect(heard(g, 'late')[0][2]).toBeCloseTo(45, 0); const me = race.results[3]; expect([me.me, me.out, me.time]).toEqual([true, true, null])
}, 30_000)

test('a time that cannot be is not believed, and the manifest asks for less than the best lap there is', async () => {
  const { default: m } = await import('../games/templates/bikerace/manifest.json'), g = S.field(S.road(0), { n: 2, laps: 1 }), [a] = g.race.cars; g.run(20); expect(g.ctx.room.arrived(a.seat, 15)).toBe(false); expect(g.ctx.room.arrived(a.seat, 125)).toBe(false); g.run(300); expect(g.ctx.room.arrived(a.seat, a.time)).toBe(true); expect(g.ctx.room.arrived(a.seat, 60)).toBe(false)
  expect(m.match.least.seconds).toBeLessThan(0.95 * g.race.plan.time); expect(m.match.least.seconds).toBeGreaterThan(0.9 * g.race.plan.time)
}, 30_000)
