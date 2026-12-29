import { beforeAll, expect, test } from 'vitest'
import { stage } from './motorsport-kit'

// What a strict driver found wrong with the first race and must not come back: a race without steering, cars that are gone
// after the first bend, smoke at every tap, an engine that falls asleep at the start. The real rules, without a picture.

let S: any
beforeAll(async () => { S = await stage() })
type Press = (craft: any, T: number, race: any) => number[]
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Somebody with a keyboard: looks a little ahead, reacts late, presses whole keys, and does not know the lines. */
function clumsy(rnd: () => number, late = 0.26, every = 0.13, ahead = 0.75, slack = 0.05): Press {
  const m: any = { q: [], next: 0, dream: 0, keys: [1, 0, 0] }
  return (c, T) => {
    const k = c.course, L = k.length, v = Math.max(0, c.speed), A = (m.A ??= c.position.clone()), s = (((c.spot.s + 6 + v * ahead) % L) + L) % L; k.point(s, 0, A)
    const e = angle(Math.atan2(A.x - c.position.x, A.z - c.position.z) - c.yaw); let pace = 99
    for (let d = 0; d < 20 + v * 2.2; d += 6) { const i = Math.floor((((c.spot.s + d) % L) + L) % L / k.step) % k.count, can = Math.sqrt(11 / Math.max(Math.abs(k.bends[i]), 1e-4)); pace = Math.min(pace, Math.sqrt(can * can + 18 * d)) }
    m.q.push([T, e, v, pace]); while (m.q.length > 1 && m.q[1][0] <= T - late) m.q.shift()
    if (T < m.next) return m.keys
    m.next = T + every * (0.6 + 0.8 * rnd()); const [, e1, v1, p1] = m.q[0]; if (rnd() < 0.012) m.dream = T + 0.7; if (T < m.dream) return m.keys
    return (m.keys = [v1 > p1 + 1 ? 0 : 1, v1 > p1 + 4 ? 1 : 0, (e1 < -slack ? 1 : 0) - (e1 > slack ? 1 : 0)])
  }
}
function drive(press: Press, { level = 'normal', seed = 1, laps = 2 } = {}) {
  const g = S.field(S.road(0), { me: true, level, seed, laps, dials: { assist: 1 } }), revs: number[] = []; let near = 0, all = 0, puffs = 0, was = false
  g.run(500, (e: any, r: any) => { const k = r.t < -1 ? [0, 0, 0] : press(e.craft, r.t + 10, r); r.command(k[0], k[1], k[2], 0) }, () => {
    const e = g.race.own, c = e.craft, t = g.race.t; if (t < 0 || e.time) return
    all++; if (g.race.cars.some((q: any) => q !== e && q.craft.position.distanceTo(c.position) < 60)) near++; if (t > 0.2 && t < 2) revs.push(c.rpm)
    const smoke = Math.max(...c.smoke) > 0.02; if (Math.abs(c.spot.bend) < 0.004 && t > 5 && c.speed > 15) { if (smoke && !was) puffs++; was = smoke }
  })
  return { own: g.race.own, race: g.race, near: near / all, puffs, revs: Math.min(...revs) }
}

test('who only holds the gas is last, and far slower than somebody who steers badly', () => {
  const gas = drive(() => [1, 0, 0]), man = drive(clumsy(((r) => () => r.next())(new S.Rng(78))))
  expect(gas.own.place).toBe(8); expect(man.own.place).toBeLessThan(8); expect(gas.own.time - man.own.time).toBeGreaterThan(35)
  // Company for most of the race, few clouds, and an engine that is awake.
  expect(man.near).toBeGreaterThan(0.5); expect(man.puffs).toBeLessThan(60); expect(man.revs).toBeGreaterThan(0.6)
}, 120_000)

test('tapping the keys costs a little speed, not the race', () => {
  const run = (tap: boolean) => { const R = S.road(0), c = S.car(R, { assist: 1 }); c.guide = S.plan(R, 'car', c.tune); c.reset(3300, 0, 55); let k = 0; for (; k < 60 * 4; k++) { c.command(1, 0, tap && k % 24 < 7 ? (k % 48 < 24 ? 1 : -1) : 0, 0); c.tick(1 / 60) } return c.speed }
  const flat = run(false), taps = run(true); expect(taps / flat).toBeGreaterThan(0.88); expect(taps).toBeLessThanOrEqual(flat + 0.5)
})

test('put back on the road it is dark first, and he starts slowly enough to steer', () => {
  const g = S.field(S.road(0), { me: true, level: 'normal', seed: 1, laps: 1, dials: { assist: 1 } }); let asked = false, dark = 0, after = 0, back = false
  g.run(40, (_: any, r: any) => { r.command(1, 0, 0, 0); if (!asked && r.t > 25) { asked = true; r.back() } }, () => { const was = g.race.own.craft.ghost > 0; if (asked && !back) dark = Math.max(dark, g.race.dark); if (asked && was && !back) { back = true; after = g.race.own.craft.speed } })
  expect(back).toBe(true); expect(dark).toBeGreaterThan(0.9); expect(after).toBeLessThan(28.5)
}, 60_000)
