import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './planerace-kit'

// The plane race without a picture: the real course over the real land, the real air and rules. How it flies, and what a race is.

let S: any, R: any
beforeAll(async () => { S = await stage(); R = S.sky() })
const D = 1 / 60
const heard = (g: any, k: string) => g.heard.filter((h: any) => h[0] === k)
/** Flown by the brain of the computers. */
const skilled = () => { const who = { ...S.character(new S.Rng(5), 0, 0.92, R.length, 4), slips: [] }; return (e: any, r: any) => { if (r.t >= 0) S.drive(e.craft, r.plan, who, r.cars.map((x: any) => x.craft)) } }
/** One plane that is told what to do for some seconds. */
function run(c: any, air: any, seconds: number, press: number[] | ((t: number) => number[]), look?: () => void) { for (let k = 0; k < seconds / D; k++) { air.now += D; const p = typeof press === 'function' ? press(k * D) : press; c.command(...p); c.tick(D); look?.() } }
const plane = (dials = {}, free = false) => { const air = { now: 0 }, c = S.plane(R, dials, S.world(), air); c.free = free; return { air, c } }
const high = (c: any, y = 900) => c.put(0, y, 0, 0, 95)

describe('the course', () => {
  test('eighteen gates that a plane fits through, their feet on the ground or in the sea, never closer than nineteen metres to the land', () => {
    expect(R.gates).toHaveLength(18); expect(R.length).toBeGreaterThan(6300); expect(R.length).toBeLessThan(6800)
    for (const g of R.gates) { expect(g.half * 2).toBeGreaterThan(26); const y = R.ys[Math.round(g.s / R.step) % R.count]; expect(y).toBeGreaterThan(g.low); expect(y).toBeLessThan(g.high) }
    for (let i = 0; i < R.count; i++) expect(R.ys[i] - R.floor(R.xs[i], R.zs[i])).toBeGreaterThan(18.5)
  })
})

describe('the plane', () => {
  test('right is right, up is up, and it comes out level by itself', () => {
    const { air, c } = plane({}, true); high(c); let y = c.yaw; run(c, air, 1.5, [1, 0, 1, 0]); expect(Math.atan2(Math.sin(c.yaw - y), Math.cos(c.yaw - y))).toBeLessThan(-0.3); run(c, air, 2, [1, 0, 0, 0]); expect(Math.abs(c.fly.bank)).toBeLessThan(0.15)
    high(c); y = c.position.y; run(c, air, 1.5, [1, 0, 0, 1]); expect(c.position.y).toBeGreaterThan(y + 15); high(c); run(c, air, 1.5, [1, 0, 0, -1]); expect(c.position.y).toBeLessThan(y - 10)
  })
  test('360 to 460 km/h with full power, slower when one slows down, faster in a dive', () => {
    const { air, c } = plane({}, true); high(c, 300); run(c, air, 25, [1, 0, 0, 0]); const flat = c.fly.speed; expect(flat * 3.6).toBeGreaterThan(360); expect(flat * 3.6).toBeLessThan(460); run(c, air, 4, [1, 1, 0, 0]); expect(c.fly.speed).toBeLessThan(flat - 12); expect(c.fly.speed).toBeGreaterThan(45)
  })
  test('a roll goes once around and ends level, and only one at a time', () => {
    const { air, c } = plane({}, true); high(c, 400); let over = false; expect(c.roll(1)).toBe(true); expect(c.roll(1)).toBe(false); run(c, air, 3.2, [1, 0, 0, 0], () => { if (Math.abs(c.fly.bank) > 2.8) over = true }); expect(over).toBe(true); expect(c.rolls).toBe(0); expect(Math.abs(c.fly.bank)).toBeLessThan(0.3); expect(c.position.y).toBeGreaterThan(330)
  })
  test('whatever is pressed, only good numbers come out, and nobody gets below the ground or out of the world', () => {
    for (const free of [true, false]) {
      const { air, c } = plane({}, free), rng = new S.Rng(11), odd = [NaN, Infinity, -Infinity, undefined, 1e9, -7, 'x', null], h = [1, 0, 0, 0]; if (free) high(c, 200); else { c.guide = S.plan(R, 'plane', c.tune); c.reset(500, 0, 95) }
      for (let k = 0; k < 60 * 200; k++) { if (rng.chance(0.02)) h[1] = rng.chance(0.25) ? 1 : 0; if (rng.chance(0.05)) h[2] = rng.range(-1, 1); if (rng.chance(0.05)) h[3] = rng.range(-1, 1); if (rng.chance(0.003)) c.roll(rng.chance(0.5) ? 1 : -1)
        air.now += D; if (rng.chance(0.01)) c.command(rng.pick(odd), rng.pick(odd), rng.pick(odd), rng.pick(odd)); else c.command(...h); c.tick(D); const p = c.position; if (!S.good(c)) throw new Error(`step ${k}`); if (p.y < R.floor(p.x, p.z) - 0.6) throw new Error(`below the ground in step ${k}`); if (Math.hypot(p.x, p.z) > S.SKY.wide + S.SKY.soft + 900) throw new Error(`out of the world in step ${k}`); if (p.y > S.SKY.high + 700) throw new Error(`in space in step ${k}`) }
    }
  }, 60_000)
  test('it takes off from the road by itself, sooner when one pulls, and stays in the air', () => {
    const go = (pull: number) => { const ctx = S.world(), air = { now: 0 }, c = S.plane(R, {}, ctx, air), f = S.createFree(ctx, { course: R }); f.add(c, { n: 0, me: true, name: 'You' }); let off = 0, low = 99, t = 0; for (; t < 25; t += D) { air.now += D; ctx.time.now += D; f.command(1, 0, 0, off ? 0 : pull); c.tick(D); f.step(D); if (!c.wheels) { off ||= t; low = Math.min(low, c.fly.height) } } return { off, low, high: c.fly.height, dark: f.dark } }
    const a = go(1), b = go(0); expect(a.off).toBeGreaterThan(5); expect(a.off).toBeLessThan(10); expect(b.off).toBeGreaterThan(a.off); expect(b.off).toBeLessThan(14); for (const x of [a, b]) { expect(x.low).toBeGreaterThan(0.6); expect(x.high).toBeGreaterThan(12); expect(x.dark).toBe(0) }
  })
})

describe.each(['easy', 'normal', 'hard'])('a whole race of eight, %s', (level) => {
  test('everybody comes home through all gates, places and times fit together, nobody touches the ground', () => {
    const g = S.field(R, { level, seed: 7 }), { race } = g, ms: number[] = []; let low = 99
    for (let k = 0; k < 60 * 400 && !race.over; k++) { const t = performance.now(); g.step(); ms.push(performance.now() - t); for (const e of race.cars) low = Math.min(low, e.craft.fly.height) }
    const rows = race.results; expect(rows.map((r: any) => r.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(rows.every((r: any) => !r.about && !r.out && r.laps.length === 3)).toBe(true)
    for (let i = 1; i < 8; i++) expect(rows[i].time).toBeGreaterThanOrEqual(rows[i - 1].time)
    for (const e of race.cars) expect(heard(g, 'gate').filter((h: any) => h[2] === e)).toHaveLength(54)
    expect(heard(g, 'miss').length).toBeLessThan(8); expect(heard(g, 'pole').length).toBeLessThan(12); expect(heard(g, 'knock')).toHaveLength(0); expect(low).toBeGreaterThan(4); expect(heard(g, 'over')).toHaveLength(1); expect(heard(g, 'place').length).toBeGreaterThan(8)
    ms.sort((a, b) => a - b); expect(ms[Math.floor(ms.length * 0.95)]).toBeLessThan(2.5); expect(rows[0].time).toBeGreaterThan(0.98 * 3 * race.plan.time)
  }, 60_000)
})

test('a flying start: in formation to the line, nobody touches another one, and green comes for all at once', () => {
  const g = S.field(R, { me: true }), { race } = g; let near = 999, k = 0
  for (; race.state !== 'race' && k < 900; k++) { g.step((_e: any, r: any) => r.command(0, 1, 1, -1)); for (let i = 0; i < 8; i++) for (let j = 0; j < i; j++) near = Math.min(near, race.cars[i].craft.position.distanceTo(race.cars[j].craft.position)) }
  expect(race.state).toBe('race'); expect(k * D).toBeGreaterThan(3.5); expect(k * D).toBeLessThan(6); expect(near).toBeGreaterThan(8); expect(heard(g, 'green')).toHaveLength(1)
  // Whatever he pressed before: his plane is where it belongs, as fast as the others.
  const c = race.own.craft; expect(Math.abs(c.spot.side)).toBeLessThan(20); expect(c.fly.speed).toBeGreaterThan(80); expect(Math.abs(c.fly.bank)).toBeLessThan(1.4)
})

test('the same seed is the same race, byte for byte, and another seed another one', () => {
  const go = (seed: number) => { const g = S.field(R, { me: true, seed }), h = createHash('sha256'), b = new Float64Array(8), p = S.novice(new S.Rng(9)); g.run(70, (e: any, r: any) => r.command(...p(e)), () => { for (const { craft: c } of g.race.cars) { b.set([c.position.x, c.position.y, c.position.z, c.velocity.x, c.q.y, c.w.y, c.steer, c.rpm]); h.update(b) } }); return h.digest('hex') }
  const a = go(3); expect(go(3)).toBe(a); expect(go(4)).not.toBe(a)
}, 60_000)

describe('keys that do what one expects', () => {
  test('up stops when the key is let go, and down answers as fast as up', () => {
    const { air, c } = plane({}, true); high(c, 400); const y = c.position.y; run(c, air, 1, [1, 0, 0, 1]); const up = c.fly.climb; run(c, air, 1.8, [1, 0, 0, 0]); expect(Math.abs(c.fly.climb)).toBeLessThan(0.05); expect(c.position.y - y).toBeLessThan(55)
    high(c, 400); run(c, air, 1, [1, 0, 0, -1]); expect(-c.fly.climb).toBeGreaterThan(up * 0.6)
  })
  test('in a race no height that a key can ask for misses a gate, and it comes back to the course', () => {
    for (const pull of [1, -1]) {
      const g = S.field(R, { n: 1, me: true, laps: 1 }), { race } = g, c = race.own.craft, p = S.novice(new S.Rng(1)), over = () => c.position.y - R.ys[Math.round(c.spot.s / R.step) % R.count]; let most = 0
      g.run(30, (e: any, r: any) => { const k = p(e); k[3] = r.t > 0 ? pull : 0; r.command(...k); if (r.t > 0) most = Math.max(most, Math.abs(over())) }); expect(most).toBeGreaterThan(4); expect(most).toBeLessThan(14); expect(heard(g, 'miss')).toEqual([])
      g.run(4, (e: any, r: any) => r.command(...p(e))); expect(Math.abs(over())).toBeLessThan(5)
    }
  }, 30_000)
  test('it leans over in one movement, and flies straight on when nobody touches it', () => {
    const { air, c } = plane({}, true); high(c, 400); let was = 0, most = 0; run(c, air, 2, (t) => [1, 0, t < 1 ? 1 : 0, 0], () => { most = Math.max(most, Math.abs(c.fly.bank - was) / D); was = c.fly.bank }); expect(most).toBeLessThan(4.6); expect(Math.abs(c.fly.bank)).toBeLessThan(0.05)
  })
  test('taking over from the formation it goes on leaning as it was', () => {
    const g = S.field(R, { n: 1, me: true, laps: 1 }), c = g.race.own.craft, look: number[] = []; g.run(6, (_e: any, r: any) => r.command(1, 0, 0, 0), () => { if (Math.abs(g.race.t) < 1) look.push(c.fly.bank) }); expect(look.length).toBeGreaterThan(100); expect(Math.max(...look.slice(1).map((b, i) => Math.abs(b - look[i]!) / D))).toBeLessThan(1)
  })
})

describe('people', () => {
  test.each([['new', {}], ['clumsy', { late: 20, sloppy: 1.7 }]])('somebody %s comes home and misses few gates', (_n, o) => {
    for (const seed of [1, 2, 3]) { const p = S.novice(new S.Rng(seed), o), g = S.field(R, { me: true, level: 'easy', laps: 1, seed }); g.run(200, (e: any, r: any) => r.command(...p(e))); expect(g.race.own.time).toBeGreaterThan(53); expect(g.race.own.time).toBeLessThan(90); expect(heard(g, 'miss').filter((h: any) => h[2].me).length).toBeLessThan(7) }
  }, 60_000)
  test('who touches nothing is last: the help does not fly the race', () => {
    const g = S.field(R, { me: true, laps: 1 }); g.run(260, (_e: any, r: any) => r.command(1, 0, 0, 0)); expect(g.race.own.place).toBe(8); expect(heard(g, 'miss').filter((h: any) => h[2].me).length).toBeGreaterThan(8)
  }, 30_000)
})

describe('the gates', () => {
  test('one missed gate slows the engine, two in a row bring him back to the course', () => {
    const g = S.field(R, { n: 1, me: true, laps: 1 }), { race } = g; let weak = 0; const fly = skilled(); g.run(8, fly)
    // High above the gates, along the course.
    g.run(20, (e: any, r: any) => { e.craft.position.y = Math.max(e.craft.position.y, 110); fly(e, r) }, () => { weak = Math.max(weak, race.own.craft.weak) })
    expect(heard(g, 'miss').map((h: any) => h[4]).slice(0, 2)).toEqual([1, 2]); expect(heard(g, 'back').length).toBeGreaterThan(0); expect(weak).toBeGreaterThan(1); expect(race.own.time).toBe(0)
  })
  test('high above a gate is no gate', () => {
    const g = S.field(R, { n: 1, me: true, laps: 1 }), { race } = g; g.run(6); const c = race.own.craft, k = c.gate, G = R.gates[k]; c.reset(G.s - 150, 0, 95); c.position.y = G.high + 40; c.pose(); g.run(3); expect(heard(g, 'miss').some((h: any) => h[3] === k)).toBe(true)
  })
  test('a short cut across the bay counts for nothing', () => {
    const g = S.field(R, { n: 1, me: true, laps: 1 }), { race } = g, p = S.novice(new S.Rng(2)); g.run(12, (e: any, r: any) => r.command(...p(e))); const c = race.own.craft, gate = c.gate
    c.reset(R.length * 0.45, 0, 95); c.ghost = 0; g.run(5); expect(c.gate).toBeLessThanOrEqual(gate + 1); expect(c.spot.s).toBeLessThan(R.length * 0.3); expect(heard(g, 'back').length).toBeGreaterThan(0)
  })
  test('into the ground: it goes on from the course, and costs him time', () => {
    const g = S.field(R, { n: 1, me: true, laps: 1 }), { race } = g; race.own.craft.help(false); g.run(9); g.run(6, (_e: any, r: any) => r.command(1, 0, 0, -1)); expect(heard(g, 'knock').length).toBeGreaterThan(0); expect(heard(g, 'back').length).toBeGreaterThan(0); g.run(2, (_e: any, r: any) => r.command(1, 0, 0, 0.2)); expect(S.good(race.own.craft)).toBe(true)
  })
  test('a time that cannot be is not believed', () => {
    const g = S.field(R, { n: 2, laps: 1 }), [a] = g.race.cars; g.run(20); expect(g.ctx.room.arrived(a.seat, 15)).toBe(false); g.run(200); expect(g.ctx.room.arrived(a.seat, a.time)).toBe(true); expect(g.ctx.room.arrived(a.seat, 30)).toBe(false)
  }, 30_000)
})
