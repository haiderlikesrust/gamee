import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './motorsport-kit'

// How the car of the coast race drives, on the real road and land, without a picture. LAPS=1000 for the long proof.

let S: any
beforeAll(async () => { S = await stage() })
const D = 1 / 60
/** Pedals and wheel for one race without others: what came of it. */
function alone(press: (e: any, race: any) => number[], { assist = 1, laps = 1, seconds = 500, seed = 0 } = {}) {
  const g = S.field(S.road(seed), { n: 1, me: true, laps, dials: { assist } }), w = { off: 0, all: 0, wide: 0, steps: 0, fast: 0 }
  g.run(seconds, (e: any, r: any) => r.command(...press(e, r)), () => S.watch(g.race.own, w))
  return { own: g.race.own, g, w, n: (k: string) => g.heard.filter((h: any) => h[0] === k).length }
}

test('the computers stay on the road, lap after lap', () => {
  const most = Number(process.env.LAPS ?? 24); let laps = 0, off = 0, backs = 0, rails = 0
  for (let n = 0; laps < most; n++) {
    const g = S.field(S.road(n % 5), { n: 1, laps: 4, seed: n + 1, skill: [0.74, 0.8, 0.86, 0.92, 0.96, 0.99][n % 6] }), e = g.race.cars[0], w = { off: 0, all: 0, wide: 0, steps: 0, fast: 0 }
    g.run(1000, null, () => S.watch(e, w)); expect(e.time).toBeGreaterThan(400); expect(e.laps).toHaveLength(4); laps += 4; off += w.off
    backs += g.heard.filter((h: any) => h[0] === 'back').length; rails += g.heard.filter((h: any) => h[0] === 'knock').length
  }
  expect({ off, backs, rails }).toEqual({ off: 0, backs: 0, rails: 0 })
}, 600_000)

describe('help for people', () => {
  test.each([['clumsy', {}, 12], ['never touches the brakes', { brakes: 0 }, 20], ['very clumsy and slow to react', { sloppy: 1.8, late: 16 }, 60]])('somebody new gets round without spinning: %s', (_name, o, off) => {
    for (const seed of [1, 2]) {
      const p = S.novice(new S.Rng(seed), o), r = alone((e) => p(e), { laps: 2 })
      expect(r.own.time).toBeGreaterThan(230); expect(r.own.time).toBeLessThan(300); expect(r.w.wide).toBeLessThan(30); expect(r.w.off).toBeLessThan(off); expect(r.n('back')).toBeLessThan(5)
    }
  }, 60_000)
  test('it does not drive for him: without steering he scrapes along the rails and is slow', () => {
    const r = alone(() => [1, 0, 0, 0]); expect(r.own.time).toBeGreaterThan(138); expect(r.w.off).toBeGreaterThan(30)
  }, 30_000)
  test('a good driver loses nothing by it, and a better one is faster', () => {
    const lap = (skill: number, assist: number) => { const who = { ...S.character(new S.Rng(1), 0, skill, 6363), slips: [] }, u = [0, 0, 0, 0]; const r = alone((e, race) => S.drive(e.craft, race.plan, who, [], u), { assist }); expect(r.w.off).toBe(0); return r.own.time }
    expect(Math.abs(lap(0.92, 1) - lap(0.92, 0))).toBeLessThan(1); expect(lap(0.97, 1)).toBeLessThan(lap(0.85, 1) - 8)
  }, 60_000)
  test('it can be switched at any moment, for one car only, and the switch travels', () => {
    const R = S.road(0), a = S.car(R), b = S.car(R); a.help(false); expect([a.helped, b.helped]).toEqual([false, true]); b.flags = a.flags; expect(b.helped).toBe(false)
  })
})

test('whatever is pressed, only good numbers come out and nobody leaves the road for good', () => {
  const R = S.road(2), rng = new S.Rng(11), odd = [NaN, Infinity, -Infinity, undefined, 1e9, -7, 'x', null], cars = [1, 0].map((assist) => S.car(R, { assist })), P = S.plan(R, 'car', cars[0].tune)
  let far = 0, low = 0; cars.forEach((c, i) => { c.guide = P; c.reset(500 + i * 9, 0, 40) })
  const held = cars.map(() => [1, 0, 0, 0])
  for (let k = 0; k < 60 * 240; k++) {
    cars.forEach((c, i) => { const h = held[i]!; if (rng.chance(0.06)) h[0] = rng.next(); if (rng.chance(0.04)) h[1] = rng.chance(0.25) ? 1 : 0; if (rng.chance(0.08)) h[2] = rng.range(-1, 1); if (rng.chance(0.02)) h[3] = rng.chance(0.3) ? 1 : 0
      if (rng.chance(0.01)) c.command(rng.pick(odd), rng.pick(odd), rng.pick(odd), rng.pick(odd)); else c.command(...h); c.tick(D); if (!S.good(c)) throw new Error(`step ${k}`); far = Math.max(far, Math.abs(c.spot.side)); low = Math.min(low, c.position.y - c.spot.y) })
    S.touch(cars[0], cars[1], true, true)
  }
  expect(far).toBeLessThan(9.6); expect(low).toBeGreaterThan(-0.2)
}, 60_000)

test('two cars that touch at 250 km/h go on, nobody is thrown', () => {
  const R = S.road(0)
  for (const [dx, dz, vx, dv] of [[2.4, 0, 1, 0], [2.6, 0.6, 3, 0], [2.2, 3.1, 2, 4], [0.3, 5.4, 0, 12]] as const) {
    const [a, b] = [S.car(R), S.car(R)], P = S.plan(R, 'car', a.tune), who = [1.5, -1.2].map((line) => ({ ...S.character(new S.Rng(3), 0, 0.9, R.length), slips: [], line })), u = [0, 0, 0, 0]; let hard = 0, wide = 0, high = 0
    a.reset(5600, 1.2, 69.4); b.reset(5600 + dz, 1.2 - dx, 69.4 - dv); a.ghost = b.ghost = 0; a.velocity.x -= Math.cos(a.yaw) * vx; a.velocity.z += Math.sin(a.yaw) * vx
    for (let k = 0; k < 240; k++) { for (const [i, c] of [a, b].entries()) { S.drive(c, P, who[i], [], u); c.command(...u) } a.tick(D); b.tick(D); hard = Math.max(hard, S.touch(a, b, true, true)); wide = Math.max(wide, Math.abs(S.slide(a)), Math.abs(S.slide(b))); high = Math.max(high, a.position.y - a.spot.y, b.position.y - b.spot.y) }
    expect(hard).toBeGreaterThan(0.3); expect(wide * 57.3).toBeLessThan(14); expect(high).toBeLessThan(0.6); expect(Math.max(Math.abs(S.slide(a)), Math.abs(S.slide(b))) * 57.3).toBeLessThan(4)
  }
}, 30_000)

test('away from the rails within four seconds, whatever it faces', () => {
  const R = S.road(0), rng = new S.Rng(21), P = S.plan(R, 'car', S.tune('car')), c = S.car(R), u = [0, 0, 0, 0]
  for (let n = 0; n < 200; n++) {
    const s = rng.range(0, R.length), left = rng.sign(), who = S.character(new S.Rng(n), 0, 0.92, R.length), face = (left > 0 ? R.faceL : R.faceR)[Math.floor(s / R.step)]; c.reset(s, left * (face - 0.9), 0); c.ghost = 0
    const y = c.yaw + rng.range(-Math.PI, Math.PI); c.q.setFromAxisAngle({ x: 0, y: 1, z: 0 }, y); c.yaw = y; const from = c.spot.s; let t = 0
    for (; t < 9; t += D) { if (n % 2) { S.drive(c, P, who, [], u); c.command(...u) } else c.command(1, 0, 0); c.tick(D); const o = c.spot, along = c.velocity.x * Math.sin(o.yaw) + c.velocity.z * Math.cos(o.yaw); if (along > 4 || Math.abs(o.s - from) > 5 || (!(n % 2) && Math.abs(c.speed) > 4)) break }
    expect(t, `start ${n}`).toBeLessThan(4)
  }
}, 60_000)
