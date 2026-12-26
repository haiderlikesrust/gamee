import { appendFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import type { SharedBall } from '../games/engine/ball'
import { createArena } from '../games/templates/carball/arena.js'
import { goalsFormat } from './ball-games'
import { alone, build, table, trace, until, type Chair } from './room-kit'

// Cars, one ball and two goals: a whole cup alone, and matches of several people with lines like people have them.

const balls = (ctx: Chair['ctx']) => (ctx.room as unknown as { balls: SharedBall[] }).balls
const ball = (c: Chair) => balls(c.ctx)[0]!
const goals = (c: Chair) => ball(c).score!.list.map((g) => `${g.side}`).join('')
const note = (...a: unknown[]) => { if (process.env.MEASURE) appendFileSync(process.env.MEASURE, `${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`) }
const part = (l: readonly number[], q: number) => (l.length ? l.toSorted((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))]! : 0)
const params = (p: Record<string, number>) => ({ manifest: (m: Record<string, unknown>) => ({ ...m, params: { ...(m.params as object), ...p } }) })
const side = (n: number, minutes = 2) => ({ ...goalsFormat(n), time: { minutes, up: 'best' } }) as never

describe('alone', () => {
  test('a cup comes out the same twice and ends with a result', async () => {
    const built = await build('carball', params({ matches: 2, matchMinutes: 1 })), out: string[] = []
    for (let i = 0; i < 2; i++) {
      const g = await alone(built, { seed: 4 }), { ctx } = g
      await g.run(60_000); const half = `${ctx.run.score} ${balls(ctx)[0]!.position.toArray().map((x) => x.toFixed(4))}`
      await g.run(160_000)
      const end = g.said.find((m) => m.t === 'runEnd')
      expect(g.errors).toEqual([]); expect(end, 'the run ends').toBeTruthy()
      out.push(`${half} ${JSON.stringify(end)}`); if (!i) note('alone', trace(ctx), end)
    }
    expect(out[0]).toBe(out[1])
  }, 120_000)

  test('nobody is stuck, nobody leaves the arena, and the ball is moved all the time', async () => {
    const g = await alone(await build('carball', params({ matches: 1, matchMinutes: 3 })), { seed: 9 }), { ctx } = g, at = new Map<unknown, { x: number; z: number; still: number }>()
    await g.run(3000)
    // Whoever hits the ball hears it.
    let heard = 0; const { audio } = ctx, play = audio.play.bind(audio); audio.play = ((name: string, o: never) => { if (name === 'ball-hit') heard++; return play(name, o) }) as never
    let worst = 0, touches = 0, last = -1, looks = 0, hidden = 0, nearest = 99; const arena = createArena(1), n = { x: 0, y: 0, z: 0 }
    // Behind the nets of a goal there is some room: they are thin, and everybody sees through them.
    const nets = (x: number, y: number, z: number) => Math.abs(z) > arena.HL && Math.abs(x) < arena.GW + 2.2 && Math.abs(z) < arena.HL + arena.GD + 2 && y > 0 && y < arena.GH + 3.5
    for (let i = 0; i < 1500 && ctx.run.active; i++) {
      await g.run(100)
      // No wall between the picture and your own car, also not when it turns around a goal post.
      const { camera, player } = ctx as unknown as Record<'camera' | 'player', { position: { x: number; y: number; z: number } }>
      if (balls(ctx)[0]!.score!.phase === 'play') { looks++; const [p, q] = [camera.position, player.position]; nearest = Math.min(nearest, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)); if ([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].some((i) => { const k = i / 10, at = { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k }; return !nets(at.x, at.y, at.z) && arena.walls(at, n) < -0.1 })) hidden++ }
      const b = balls(ctx)[0]!, t = b.line.touches.at(-1); if (t && t.k !== last) { last = t.k; touches++ }
      expect(Math.abs(b.position.x)).toBeLessThan(62); expect(Math.abs(b.position.z)).toBeLessThan(104); expect(b.position.y).toBeLessThan(30)
      for (const c of ctx.vehicles) {
        expect([c.position.x, c.position.y, c.position.z].every(Number.isFinite)).toBe(true); expect(Math.abs(c.position.x)).toBeLessThan(62); expect(Math.abs(c.position.z)).toBeLessThan(104)
        const w = at.get(c) ?? { x: c.position.x, z: c.position.z, still: 0 }; if (b.score!.phase !== 'play' || Math.hypot(w.x - c.position.x, w.z - c.position.z) > 1.5) { w.x = c.position.x; w.z = c.position.z; w.still = 0 } else worst = Math.max(worst, ++w.still); at.set(c, w)
      }
    }
    note('stuck at most', worst / 10, 'touches', touches, 'looks', looks, 'behind a wall', hidden)
    expect(looks).toBeGreaterThan(500); expect(hidden / looks).toBeLessThan(0.01)
    // And it is never in the car, also not when both of them are in a goal.
    expect(nearest).toBeGreaterThan(3)
    expect(worst).toBeLessThan(80); expect(touches).toBeGreaterThan(35)
    expect(heard).toBeGreaterThan(touches / 2)
    expect(g.errors).toEqual([])
  }, 120_000)
})

test.each([
  ['in a corner', 57, 2.3, 87], ['in the round part of the wall', 50, 2.3, 80], ['beside a goal', -17, 2.3, -87.6], ['on the bar', 0, 11.2, 90], ['on the bar at the post', -13.6, 11.2, -90],
  ['under the roof', 40, 23.6, 70], ['behind a goal', 0, 3, 104], ['far outside', 90, 5, 120], ['under the floor', 10, -6, 10],
])('a ball that lies %s is free again soon', async (_, x, y, z) => {
  const g = await alone(await build('carball', params({ matches: 1, matchMinutes: 3 })), { seed: 3 }); await g.run(8000)
  const b = balls(g.ctx)[0]!; await until(g.time, () => b.score!.phase === 'play', 10_000)
  b.place([x, y, z], 0); let free = false
  for (let i = 0; i < 200 && !free; i++) { await g.run(100); const p = b.position; free = b.score!.phase !== 'play' || (Math.hypot(p.x - x, p.z - z) > 9 && Math.abs(p.x) < 60 && Math.abs(p.z) < 101 && p.y > 0) }
  expect(free).toBe(true); expect(g.errors).toEqual([])
}, 60_000)

test('alone, the jump button ends the replay of a goal, and nothing else does', async () => {
  const g = await alone(await build('carball', params({ matches: 1, matchMinutes: 3 })), { seed: 3 }); await g.run(8000)
  const score = balls(g.ctx)[0]!.score!
  const after = async (skip: boolean) => { await until(g.time, () => score.phase === 'play', 10_000); balls(g.ctx)[0]!.place([0, 3, 96], 0); await until(g.time, () => score.phase === 'goal', 3000); const at = g.time.now(); await g.run(2000); if (skip) score.goOn(); await until(g.time, () => score.phase !== 'goal', 20_000); return g.time.now() - at }
  const long = await after(false), short = await after(true)
  expect(short).toBeLessThan(2600); expect(long).toBeGreaterThan(short + 1500)
}, 60_000)

describe.each([{ ping: 50, size: 1 }, { ping: 150, size: 1 }, { ping: 100, size: 2 }])('two people at $ping ms, $size a side', ({ ping, size }) => {
  test('the same ball, the same goals and the same end on both screens', async () => {
    const t = await table('carball', { seed: 5, wire: { ping, jitter: 0.2 }, formats: [side(size)] }), all = await t.match(2), apart: number[] = [], cars: number[] = []
    // Everybody stands in the same place on both screens from the first moment on. The check of a build asks for it.
    for (const c of all) c.prove(); await t.run(200); expect(new Set(all.map((c) => c.proofs[0]!.begun)).size).toBe(1)
    for (let i = 0; i < 1000 && !all.every((c) => c.results.length); i++) {
      await t.run(100)
      const [a, b] = all.map((c) => (c.made && c.results.length === 0 ? ball(c) : null)); if (!a || !b || a.held || b.held) continue
      apart.push(a.position.distanceTo(b.position))
      const [p, q] = all.map((c) => c.ctx.vehicles.find((v) => (v as unknown as { seat: { n: number } }).seat.n === all[0]!.seat)); if (p && q) cars.push(p.position.distanceTo(q.position))
    }
    note(ping, size, 'ball apart', part(apart, 0.5).toFixed(3), part(apart, 0.9).toFixed(2), part(apart, 0.99).toFixed(2), 'car apart', part(cars, 0.5).toFixed(2), part(cars, 0.9).toFixed(2), 'goals', goals(all[0]!), 'bytes', all[0]!.up.most, all[0]!.down.most)
    expect(await t.until(() => all.every((c) => c.results.length > 0), 180_000)).toBe(true)
    expect(goals(all[0]!)).toBe(goals(all[1]!))
    expect(new Set(all.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
    expect(part(apart, 0.5)).toBeLessThan(0.1); expect(part(apart, 0.9)).toBeLessThan(1)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)
})

// A creator who only says "against each other" has shaped no format. Then everybody was a side of his own, and a game with two goals knows two.
// At a kick-off both hit the ball within a few steps, and nobody has heard of the other one yet. It once shot off at 300 km/h here
// and was thrown back a moment later, at every kick-off.
test.each([{ ping: 50, seed: 1 }, { ping: 100, seed: 2 }, { ping: 150, seed: 3 }])('two who meet at the ball, at $ping ms: it does not shoot off and come back', async ({ ping, seed }) => {
  const t = await table('carball', { seed, wire: { ping, jitter: 0.2 }, formats: [side(1)] }), all = await t.match(2)
  await t.until(() => all.every((c) => ball(c).line.touches.length > 0), 15_000)
  let most = 0, leap = 0; const was = all.map(() => null as null | { x: number; y: number; z: number })
  for (let i = 0; i < 90; i++) {
    await t.run(17)
    all.forEach((c, n) => { const b = ball(c), p = (b.mesh ?? b).position, o = was[n]; most = Math.max(most, b.speed); if (o) leap = Math.max(leap, Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z)); was[n] = { x: p.x, y: p.y, z: p.z } })
  }
  const [a, b] = all.map((c) => ball(c).line), k = Math.min(a!.now, b!.now) - 40, x = a!.state(k), y = b!.state(k)
  note('duel', ping, 'fastest', most.toFixed(1), 'farthest in one picture', leap.toFixed(2))
  expect(most).toBeGreaterThan(8); expect(most).toBeLessThan(62); expect(leap).toBeLessThan(2.2)
  expect(Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!)).toBeLessThan(0.05)
  t.close()
}, 60_000)

test('without a format there are two sides of four from the start, and the match has an end', async () => {
  const t = await table('carball', { seed: 6, wire: { ping: 80, jitter: 0.2 }, minutes: 1 }), all = await t.match(2)
  for (const c of all) c.prove(); await t.run(200); expect(new Set(all.map((c) => c.proofs[0]!.begun)).size).toBe(1)
  for (const c of all) {
    const cars = c.ctx.vehicles as unknown as { seat: { n: number; side: number }; position: { x: number; y: number; z: number } }[]
    expect(cars.map((v) => v.seat.side).toSorted()).toEqual([0, 0, 0, 0, 1, 1, 1, 1])
    for (const v of cars) { expect([v.position.x, v.position.y, v.position.z].every(Number.isFinite)).toBe(true); expect(Math.sign(v.position.z)).toBe(v.seat.side ? 1 : -1) }
  }
  expect(await t.until(() => all.every((c) => c.results.length > 0), 240_000)).toBe(true)
  expect(goals(all[0]!)).toBe(goals(all[1]!)); expect(new Set(all.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('four people, computers in the empty places, and the host leaves: the match goes on to its end', async () => {
  const t = await table('carball', { seed: 9, wire: { ping: 90, jitter: 0.2, loss: 0.01 }, formats: [side(4)] }), all = await t.match(4)
  await t.run(30_000)
  for (const c of all) expect(c.ctx.vehicles).toHaveLength(8)
  const host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host)
  host.close()
  expect(await t.until(() => rest.every((c) => c.results.length > 0), 240_000)).toBe(true)
  note('four', rest.map(goals), rest[0]!.results[0], 'bytes', rest[0]!.up.most, rest[0]!.down.most)
  expect(rest.filter((c) => c.host)).toHaveLength(1)
  expect(new Set(rest.map(goals)).size).toBe(1)
  expect(new Set(rest.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
  expect(t.errors()).toEqual([])
  t.close()
}, 180_000)

test('a person who only stands there stops nobody: the computer on his side goes for the ball', async () => {
  const t = await table('carball', { seed: 3, wire: { ping: 60 }, formats: [side(2)] }), all = await t.match(2, { bot: false })
  const moved = () => Math.hypot(ball(all[0]!).position.x, ball(all[0]!).position.z) > 3
  await t.run(4000); expect(all.map((c) => c.ctx.vehicles.length)).toEqual([4, 4])
  expect(await t.until(moved, 15_000), 'nobody goes for the ball').toBe(true)
  await t.run(20_000)
  expect(goals(all[0]!)).toBe(goals(all[1]!)); expect(t.errors()).toEqual([])
  t.close()
}, 60_000)
