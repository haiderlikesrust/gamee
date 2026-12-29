import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './motorsport-kit'

// The rules of a race around the coast: grid, lights, gates, laps, places, wrong way, finish, the clock for the others.

let S: any
beforeAll(async () => { S = await stage() })
const D = 1 / 60
const heard = (g: any, k: string) => g.heard.filter((h: any) => h[0] === k)
const computer = () => { const u = [0, 0, 0, 0]; return (e: any, r: any) => r.command(...S.drive(e.craft, r.plan, e.who, r.cars.map((x: any) => x.craft), u)) }

test('grid and lights: nobody moves before green, five lamps, green after three seconds', () => {
  const g = S.field(S.road(0), { me: true }), { race } = g, at = race.cars.map((e: any) => e.craft.position.clone())
  expect(race.cars.map((e: any) => e.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(race.own.place).toBe(6)
  for (let k = 0; k < 179; k++) { g.step((_e: any, r: any) => r.command(1, 0, 1, 0)); expect(race.state).toBe('lights') }
  race.cars.forEach((e: any, i: number) => expect(e.craft.position.distanceTo(at[i])).toBeLessThan(0.05)); expect(race.own.craft.rpm).toBeGreaterThan(0.6); expect(race.lights).toBe(5)
  g.step(); g.step(); expect(race.state).toBe('race'); expect(race.lights).toBe(0); expect(heard(g, 'light').map((h: any) => h[2])).toEqual([1, 2, 3, 4, 5]); expect(heard(g, 'green')).toHaveLength(1); expect(heard(g, 'green')[0][1]).toBeCloseTo(3, 1)
  for (let k = 0; k < 120; k++) g.step(computer()); for (const e of race.cars) expect(e.craft.speed).toBeGreaterThan(8)
})
test.each([[-1, false], [-0.1, true], [0.2, true], [0.6, false]])('gas %d s from green: perfect start %s', (when, sharp) => {
  const g = S.field(S.road(0), { n: 1, me: true }); g.run(8, (_e: any, r: any) => r.command(r.t >= when ? 1 : 0, 0, 0, 0)); expect(heard(g, 'start').map((h: any) => h[3])).toEqual([sharp])
})

describe.each(['easy', 'normal', 'hard'])('a whole race of eight, %s', (level) => {
  test('everybody comes home, all gates in order, places and times fit together', () => {
    const R = S.road(0), g = S.field(R, { level, seed: 7 }), { race } = g, w = race.cars.map(() => ({ off: 0, all: 0, wide: 0, steps: 0, fast: 0 })), ms: number[] = []
    for (let k = 0; k < 60 * 500 && !race.over; k++) { const t = performance.now(); g.step(); ms.push(performance.now() - t); race.cars.forEach((e: any, i: number) => S.watch(e, w[i])) }
    const rows = race.results; expect(rows.map((r: any) => r.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(rows.every((r: any) => !r.about && !r.out && r.laps.length === 2)).toBe(true)
    for (let i = 1; i < 8; i++) expect(rows[i].time).toBeGreaterThanOrEqual(rows[i - 1].time)
    for (const r of rows) { expect(r.laps[0] + r.laps[1]).toBeCloseTo(r.time, 6); expect(r.best).toBe(Math.min(...r.laps)) }
    for (const e of race.cars) expect(heard(g, 'gate').filter((h: any) => h[2] === e).map((h: any) => h[3])).toEqual(Array.from({ length: 48 }, (_, i) => i % 24))
    expect(heard(g, 'back')).toHaveLength(0); expect(w.reduce((s: number, x: any) => s + x.off, 0)).toBeLessThan(5); expect(Math.max(...w.map((x: any) => x.wide))).toBeLessThan(30); expect(heard(g, 'over')).toHaveLength(1); expect(heard(g, 'place').length).toBeGreaterThan(8)
    // Eight cars with rules, contact and computers. Most of a step at 60 a second belongs to the picture.
    ms.sort((a, b) => a - b); expect(ms[Math.floor(ms.length * 0.95)]).toBeLessThan(2)
    expect(rows[0].time).toBeGreaterThan(0.92 * 2 * race.plan.time)
  }, 60_000)
})

test('the same seed is the same race, byte for byte, and another seed another one', () => {
  const run = (seed: number) => { const g = S.field(S.road(0), { me: true, seed }), h = createHash('sha256'), b = new Float64Array(8), p = S.novice(new S.Rng(9)); g.run(100, (e: any, r: any) => r.command(...p(e)), () => { for (const { craft: c } of g.race.cars) { b.set([c.position.x, c.position.y, c.position.z, c.velocity.x, c.q.y, c.w.y, c.steer, c.rpm]); h.update(b) } }); return h.digest('hex') }
  const a = run(3); expect(run(3)).toBe(a); expect(run(4)).not.toBe(a)
}, 60_000)

test('contact in the first bends: they rub, nobody spins or ends beside the road', () => {
  let rubs = 0
  for (let seed = 1; seed <= 5; seed++) { const g = S.field(S.road(0), { level: 'hard', seed }), w = g.race.cars.map(() => ({ off: 0, all: 0, wide: 0, steps: 0, fast: 0 })); g.run(45, null, () => g.race.cars.forEach((e: any, i: number) => S.watch(e, w[i]))); rubs += heard(g, 'knock').length; expect(Math.max(...w.map((x: any) => x.wide))).toBeLessThan(20); expect(Math.max(...w.map((x: any) => x.all))).toBeLessThan(1.5); expect(heard(g, 'back')).toHaveLength(0) }
  expect(rubs).toBeGreaterThan(5)
}, 60_000)

test('somebody new among computers comes home, also when he sleeps at the start', () => {
  for (const wait of [0, 20]) { const g = S.field(S.road(0), { me: true, level: 'easy', seed: 2 }), p = S.novice(new S.Rng(2)); g.run(600, (e: any, r: any) => r.command(...(r.t < wait ? [0, 0, 0, 0] : p(e)))); expect(g.race.own.time).toBeGreaterThan(200); expect(g.race.results.every((r: any) => r.time > 200)).toBe(true) }
}, 60_000)

test('the wrong way is seen, counts for nothing, and Back turns the car round', () => {
  const g = S.field(S.road(0), { n: 1, me: true, laps: 1 }), { race } = g
  g.run(8, (_e: any, r: any) => r.command(0, 1, 0, 0)); expect(race.wrong).toBe(true); expect(race.lost).toBe(true); expect(race.own.way).toBeLessThan(-20); expect(heard(g, 'gate')).toHaveLength(0); expect(race.own.lap).toBe(1)
  expect(race.back()).toBe(true); expect(race.back()).toBe(false); g.run(4, computer()); expect(race.wrong).toBe(false); expect(race.own.craft.speed).toBeGreaterThan(5)
  g.run(300, computer()); expect(race.own.time).toBeGreaterThan(120)
}, 30_000)

test('time runs out only for whoever is the last one, and he sees it coming', () => {
  const g = S.field(S.road(0), { n: 4, me: true, laps: 1, level: 'hard' }), { race } = g; g.run(400, (_e: any, r: any) => r.command(0.12, 0, 0, 0))
  expect(race.over).toBe(true); expect(race.own.time).toBe(0); expect(heard(g, 'late')[0][2]).toBeCloseTo(45, 0); const me = race.results[3]; expect([me.me, me.out, me.time]).toEqual([true, true, null]); expect(race.state).toBe('done')
}, 30_000)

test('after the finish the car rolls on by itself, and what the others still need is worked out', () => {
  const g = S.field(S.road(0), { me: true, laps: 1, level: 'easy' }), { race } = g; race.own.who.skill = 0.99
  for (let k = 0; k < 60 * 300 && !race.own.time; k++) g.step(computer()); const rows = race.results; expect(rows).toHaveLength(8); expect(rows.some((r: any) => r.about)).toBe(true); for (let i = 1; i < 8; i++) expect(rows[i].time).toBeGreaterThanOrEqual(rows[i - 1].time)
  const w = { off: 0, all: 0, wide: 0, steps: 0, fast: 0 }; for (let k = 0; k < 600; k++) { g.step((_e: any, r: any) => r.command(1, 0, 1, 1)); S.watch(race.own, w) } expect(race.state).toBe('done'); expect(race.own.craft.speed).toBeGreaterThan(10); expect(race.own.craft.speed).toBeLessThan(50); expect(w.off).toBe(0)
}, 60_000)

test('a time that cannot be is not believed', () => {
  const g = S.field(S.road(0), { n: 2, laps: 1 }), [a] = g.race.cars; g.run(20); expect(g.ctx.room.arrived(a.seat, 15)).toBe(false); expect(g.ctx.room.arrived(a.seat, 125)).toBe(false); g.run(300); expect(g.ctx.room.arrived(a.seat, a.time)).toBe(true); expect(g.ctx.room.arrived(a.seat, 60)).toBe(false)
}, 30_000)
