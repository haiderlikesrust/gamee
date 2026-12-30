import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './boatrace-kit'

// The boat race without a picture: the real course, waves, hulls and rules. How it drives, and what a race is.

let S: any
beforeAll(async () => { S = await stage() })
const D = 1 / 60
const heard = (g: any, k: string) => g.heard.filter((h: any) => h[0] === k)
const computer = () => { const u = [0, 0, 0, 0]; return (e: any, r: any) => r.command(...S.drive(e.craft, r.plan, e.who, r.cars.map((x: any) => x.craft), u)) }
/** One boat that is told what to do for some seconds. */
function run(c: any, sea: any, seconds: number, press: number[] | ((t: number) => number[]), look?: () => void) { for (let k = 0; k < seconds / D; k++) { sea.now += D; const p = typeof press === 'function' ? press(k * D) : press; c.command(...p); c.tick(D); look?.() } }
const boat = (dials = {}, waves = 0.4) => { const R = S.road(0), sea = S.createSea(R, waves), c = S.boat(R, dials, S.world(), sea); return { R, sea, c } }

describe('the boat', () => {
  test('80 km/h in less than three seconds, 165 to 200 at the top, and it stops within reason', () => {
    const { R, sea, c } = boat({ assist: 0 }); c.reset(R.length - 100, 0, 0); let t = 0; while (c.speed < 80 / 3.6 && t < 9) { run(c, sea, D, [1, 0, 0, 0]); t += D } expect(t).toBeGreaterThan(1.8); expect(t).toBeLessThan(3)
    const flat = boat({ assist: 0 }, 0.2); let top = 0; flat.c.course = Object.assign(Object.create(flat.R), { touch: () => false }); flat.c.home = () => {}; flat.c.reset(0, 0, 40); run(flat.c, flat.sea, 14, [1, 0, 0, 0], () => { top = Math.max(top, flat.c.speed * 3.6) }); expect(top).toBeGreaterThan(165); expect(top).toBeLessThan(200)
    c.reset(100, 0, 45); run(c, sea, 1, [0, 1, 0, 0]); expect(c.speed).toBeLessThan(39); c.reset(100, 0, 0); c.ghost = 0; run(c, sea, 3, [0, 1, 0, 0]); expect(c.speed).toBeLessThan(-2); expect(c.gear).toBe(-1)
  })
  test('right is right, forwards and backwards, and Space turns harder', () => {
    const turned = (extra: number) => { const { sea, c } = boat({ assist: 0 }); c.reset(100, 0, 38); const from = c.yaw; run(c, sea, 1.2, [1, 0, 1, extra]); return { by: Math.atan2(Math.sin(c.yaw - from), Math.cos(c.yaw - from)), v: c.speed } }
    const a = turned(0), b = turned(1); expect(a.by).toBeLessThan(-0.15); expect(b.by / Math.max(b.v, 1)).toBeLessThan(a.by / a.v); expect(b.v).toBeLessThan(a.v)
  })
  test('it lies on the water that is drawn, flies off a rough one and never sinks', () => {
    for (const waves of [0.2, 0.5]) { const { sea, c } = boat({ assist: 0 }, waves); c.reset(200, 0, 40); let low = 9, air = 0; run(c, sea, 12, () => [1, 0, S.aim(c, 0, 50), 0], () => { low = Math.min(low, c.position.y - sea.height(c.position.x, c.position.z)); air = Math.max(air, c.air) }); expect(low).toBeGreaterThan(-1.2); if (waves > 0.4) expect(air).toBeGreaterThan(0.05) }
  })
  test('whatever is pressed, only good numbers come out, and nobody gets onto land', () => {
    const { R, sea, c } = boat(), rng = new S.Rng(11), odd = [NaN, Infinity, -Infinity, undefined, 1e9, -7, 'x', null], h = [1, 0, 0, 0]; c.guide = S.plan(R, 'boat', c.tune); c.reset(500, 0, 40)
    for (let k = 0; k < 60 * 240; k++) { if (rng.chance(0.06)) h[0] = rng.next(); if (rng.chance(0.04)) h[1] = rng.chance(0.25) ? 1 : 0; if (rng.chance(0.08)) h[2] = rng.range(-1, 1); if (rng.chance(0.02)) h[3] = rng.chance(0.3) ? 1 : 0
      sea.now += D; if (rng.chance(0.01)) c.command(rng.pick(odd), rng.pick(odd), rng.pick(odd), rng.pick(odd)); else c.command(...h); c.tick(D); if (!S.good(c)) throw new Error(`step ${k}`); if (R.ground(c.position.x, c.position.z) > 0) throw new Error(`on land in step ${k}`) }
  }, 60_000)
  test('two boats that touch at full speed go on, nobody is thrown', () => {
    for (const [dx, dz, vx, dv] of [[3.6, 0, 1, 0], [4.2, 3, 5, 0], [3.4, 11, 3, 4], [0.4, 14.5, 0, 12]] as const) {
      const { R, sea, c: a } = boat(), b = S.boat(R, {}, S.world(), sea), u = [0, 0, 0, 0], P = S.plan(R, 'boat', a.tune), who = [2, -2].map((line) => ({ ...S.character(new S.Rng(3), 0, 0.9, R.length), slips: [], line })); let hard = 0, high = 0
      a.reset(300, 2, 45); b.reset(300 + dz, 2 - dx, 45 - dv); a.ghost = b.ghost = 0; a.velocity.x -= Math.cos(a.yaw) * vx; a.velocity.z += Math.sin(a.yaw) * vx
      for (let k = 0; k < 240; k++) { sea.now += D; [a, b].forEach((c, i) => { S.drive(c, P, who[i], [], u); c.command(...u); c.tick(D) }); hard = Math.max(hard, S.touch(a, b, true, true)); high = Math.max(high, a.position.y, b.position.y) }
      expect(hard).toBeGreaterThan(0.3); expect(high).toBeLessThan(3.5); expect(Math.min(a.speed, b.speed)).toBeGreaterThan(25); for (const c of [a, b]) expect(Math.abs(c.hull.roll)).toBeLessThan(0.7)
    }
  }, 30_000)
  test('away from the shore and the rocks within twelve seconds, whatever it faces', () => {
    const { R, sea, c } = boat(), rng = new S.Rng(21), P = S.plan(R, 'boat', c.tune), u = [0, 0, 0, 0]
    for (let n = 0; n < 60; n++) {
      const s = rng.range(0, R.length), who = S.character(new S.Rng(n), 0, 0.92, R.length); c.reset(s, rng.range(-19, 19), 0); c.ghost = 0; const y = rng.range(-3.14, 3.14); c.q.setFromAxisAngle({ x: 0, y: 1, z: 0 }, y); c.yaw = y; let t = 0
      for (; t < 20; t += D) { S.drive(c, P, who, [], u); run(c, sea, D, u); const o = c.spot; if (c.velocity.x * Math.sin(o.yaw) + c.velocity.z * Math.cos(o.yaw) > 10) break }
      expect(t, `start ${n}`).toBeLessThan(12)
    }
  }, 60_000)
})

test('grid and lights: nobody moves before green, and holding the power early costs nothing', () => {
  const g = S.field(S.road(0), { me: true }), { race } = g, at = race.cars.map((e: any) => e.craft.position.clone())
  expect(race.cars.map((e: any) => e.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(race.own.place).toBe(6)
  for (let k = 0; k < 179; k++) { g.step((_e: any, r: any) => r.command(1, 0, 0, 0)); expect(race.state).toBe('lights') }
  race.cars.forEach((e: any, i: number) => expect(Math.hypot(e.craft.position.x - at[i].x, e.craft.position.z - at[i].z)).toBeLessThan(0.6)); expect(race.own.craft.rpm).toBeGreaterThan(0.6); expect(race.lights).toBe(5)
  g.step(); g.step(); expect(race.state).toBe('race'); expect(heard(g, 'green')).toHaveLength(1); for (let k = 0; k < 120; k++) g.step(computer()); for (const e of race.cars) expect(e.craft.speed).toBeGreaterThan(8)
  // Eight boats of 14 metres have room between them, and so has the camera.
  for (let i = 0; i < 8; i++) for (let j = 0; j < i; j++) expect(at[i].distanceTo(at[j])).toBeGreaterThan(18)
})

describe.each(['easy', 'normal', 'hard'])('a whole race of eight, %s', (level) => {
  test('everybody comes home, all buoys in order, places and times fit together', () => {
    const R = S.road(0), g = S.field(R, { level, seed: 7 }), { race } = g, w = race.cars.map(() => ({ off: 0, air: 0, slam: 0, steps: 0, fast: 0 })), ms: number[] = []
    for (let k = 0; k < 60 * 400 && !race.over; k++) { const t = performance.now(); g.step(); ms.push(performance.now() - t); race.cars.forEach((e: any, i: number) => S.watch(e, w[i])) }
    const rows = race.results; expect(rows.map((r: any) => r.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(rows.every((r: any) => !r.about && !r.out && r.laps.length === 3)).toBe(true)
    for (let i = 1; i < 8; i++) expect(rows[i].time).toBeGreaterThanOrEqual(rows[i - 1].time)
    for (const e of race.cars) { const gates = heard(g, 'gate').filter((h: any) => h[2] === e).map((h: any) => h[3]); expect(gates).toHaveLength(42); if (!e.misses) expect(gates).toEqual(Array.from({ length: 42 }, (_, i) => i % 14)) }
    expect(heard(g, 'miss').length).toBeLessThan(10); expect(heard(g, 'back').length).toBeLessThan(6); expect(heard(g, 'over')).toHaveLength(1); expect(heard(g, 'place').length).toBeGreaterThan(8)
    ms.sort((a, b) => a - b); expect(ms[Math.floor(ms.length * 0.95)]).toBeLessThan(2.5); expect(rows[0].time).toBeGreaterThan(0.95 * 3 * race.plan.time)
  }, 60_000)
})

test('the same seed is the same race, byte for byte, and another seed another one', () => {
  const go = (seed: number) => { const g = S.field(S.road(0), { me: true, seed }), h = createHash('sha256'), b = new Float64Array(8), p = S.novice(new S.Rng(9)); g.run(80, (e: any, r: any) => r.command(...p(e)), () => { for (const { craft: c } of g.race.cars) { b.set([c.position.x, c.position.y, c.position.z, c.velocity.x, c.q.y, c.w.y, c.steer, c.rpm]); h.update(b) } }); return h.digest('hex') }
  const a = go(3); expect(go(3)).toBe(a); expect(go(4)).not.toBe(a)
}, 60_000)

describe('people', () => {
  test.each([['new', {}], ['clumsy', { late: 20, sloppy: 1.7 }], ['never slows down', { brakes: 0 }]])('somebody %s comes home and misses few buoys', (_n, o) => {
    for (const seed of [1, 2]) { const p = S.novice(new S.Rng(seed), o), g = S.field(S.road(0), { me: true, level: 'easy', laps: 1, seed }); g.run(200, (e: any, r: any) => r.command(...p(e))); expect(g.race.own.time).toBeGreaterThan(70); expect(g.race.own.time).toBeLessThan(115); expect(heard(g, 'miss').filter((h: any) => h[2].me).length).toBeLessThan(6) }
  }, 60_000)
  test('who only holds the power is last: the help does not drive', () => {
    const g = S.field(S.road(0), { me: true, laps: 1 }); g.run(260, (_e: any, r: any) => r.command(1, 0, 0, 0)); expect(g.race.own.place).toBe(8); expect(heard(g, 'miss').length).toBeGreaterThan(5)
  }, 30_000)
  test('a good one wins, a better one is faster, and the help costs him little', () => {
    const go = (skill: number, assist: number) => { const who = { ...S.character(new S.Rng(1), 0, skill, 3118), slips: [] }, u = [0, 0, 0, 0], g = S.field(S.road(0), { n: 1, me: true, laps: 1, dials: { assist } }); g.run(200, (e: any, r: any) => r.command(...S.drive(e.craft, r.plan, who, [], u))); return g.race.own.time }
    expect(Math.abs(go(0.92, 1) - go(0.92, 0))).toBeLessThan(2.5); expect(go(1, 1)).toBeLessThan(go(0.85, 1) - 5)
  }, 60_000)
})

describe('the buoys', () => {
  test('one missed pair slows the engines, two in a row bring him back between the last ones', () => {
    const R = S.road(0), g = S.field(R, { n: 1, me: true, laps: 1, dials: { assist: 0 } }), { race } = g; let slow = 9
    // Beside the course all the time.
    g.run(45, (e: any, r: any) => r.command(1, 0, r.t < 0 ? 0 : S.aim(e.craft, r.t < 4 ? 0 : 26, 55), 0), () => { if (race.own.craft.weak > 0) slow = Math.min(slow, race.own.craft.weak) })
    expect(heard(g, 'miss').map((h: any) => h[4]).slice(0, 2)).toEqual([1, 2]); expect(heard(g, 'back').length).toBeGreaterThan(0); expect(slow).toBeLessThan(9); expect(race.own.time).toBe(0)
  })
  test('a short cut across the bay counts for nothing', () => {
    const R = S.road(0), g = S.field(R, { n: 1, me: true, laps: 1 }), { race } = g; g.run(12, computer()); const c = race.own.craft, gate = c.gate
    c.reset(R.length * 0.45, 0, 40); c.ghost = 0; g.run(1, computer()); g.run(3, computer()); expect(c.gate).toBeLessThanOrEqual(gate + 1); expect(c.spot.s).toBeLessThan(R.length * 0.3); expect(heard(g, 'back')).toHaveLength(1)
  })
  test('the wrong way is seen and counts for nothing', () => {
    const g = S.field(S.road(0), { n: 1, me: true, laps: 1 }), { race } = g; g.run(14, (_e: any, r: any) => r.command(0, 1, 0, 0)); expect(race.wrong).toBe(true); expect(race.own.way).toBeLessThan(-20); expect(heard(g, 'gate')).toHaveLength(0)
    expect(race.back()).toBe(true); g.run(4, computer()); expect(race.wrong).toBe(false); g.run(200, computer()); expect(race.own.time).toBeGreaterThan(70)
  }, 30_000)
  test('a time that cannot be is not believed', () => {
    const g = S.field(S.road(0), { n: 2, laps: 1 }), [a] = g.race.cars; g.run(20); expect(g.ctx.room.arrived(a.seat, 15)).toBe(false); g.run(200); expect(g.ctx.room.arrived(a.seat, a.time)).toBe(true); expect(g.ctx.room.arrived(a.seat, 50)).toBe(false)
  }, 30_000)
  test('time runs out only for whoever is the last one', () => {
    const g = S.field(S.road(0), { n: 4, me: true, laps: 1, level: 'hard' }), { race } = g; g.run(300, (_e: any, r: any) => r.command(0.06, 0, 0, 0)); expect(race.over).toBe(true); expect(race.own.time).toBe(0); expect(race.results[3]).toMatchObject({ me: true, out: true, time: null })
  }, 30_000)
})
