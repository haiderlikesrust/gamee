import { appendFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import type { SharedBall } from '../games/engine/ball'
import { FIELD, goalsFormat } from './ball-games'
import { alone, build, table, trace, type Chair } from './room-kit'

// One ball for everybody (games/engine/ball.ts) in a whole match: the real engine, the real rooms program, and lines like
// people have them. ping is to the program and back, so it is also the way from one player to the other.

interface Log { goals: [number, number | null, number | null][]; over: number | null; kicks: number; hits: number; sure: number; whistles: number; part: string }
const game = (c: { made?: Chair['made'] }) => c.made!.game as unknown as { ball: SharedBall; log: Log; cars: any[] }
const note = (...a: unknown[]) => { if (process.env.MEASURE) appendFileSync(process.env.MEASURE, `${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`) }
const part = (l: readonly number[], q: number) => (l.length ? l.toSorted((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))]! : 0)
const apart = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)

/** Watches two screens for so long: metres between the ball here and there, now and 0.7 s ago. */
async function watch(t: Awaited<ReturnType<typeof table>>, a: Chair, b: Chair, seconds: number) {
  const now: number[] = [], then: number[] = [], own = new Map<string, { c: Chair; o: Chair; k: number; v: number[]; at: number }>(), hits = { all: 0, free: 0, stood: 0, same: 0 }
  for (let i = 0; i < seconds * 20; i++) {
    await t.run(50)
    const x = game(a).ball, y = game(b).ball
    if (!x || !y || x.held || y.held || a.overs.length) continue
    now.push(x.position.distanceTo(y.position))
    // What somebody felt when he hit it, and what became of that hit on both screens.
    for (const [c, o] of [[a, b], [b, a]] as const) for (const h of game(c).ball.line.touches) if (h.seat === c.seat && Math.hypot(h.v[0]! - h.u[0]!, h.v[1]! - h.u[1]!, h.v[2]! - h.u[2]!) > 4) { const id = `${c.seat} ${h.k}`; if (!own.has(id)) own.set(id, { c, o, k: h.k, v: [...h.v], at: i }) }
    for (const [id, h] of own) if (i - h.at === 20) { const [p, q] = [h.c, h.o].map((s) => { const l = game(s).ball.line; return l.has(h.k + 1) ? l.state(h.k + 1).slice(3, 6) : null }); if (p && q) { hits.all++; if (!game(h.c).ball.line.touches.some((x) => x !== undefined && Math.abs(x.k - h.k) < 20 && (x.k !== h.k || x.seat !== h.c.seat))) { hits.free++; if (apart([...p], h.v) < 3) hits.stood++ } if (apart([...p], [...q]) < 1) hits.same++ } own.set(id, { ...h, at: -1000 }) }
    const k = Math.min(x.line.now, y.line.now) - 42
    if (x.line.has(k) && y.line.has(k) && !x.line.held(k)) then.push(apart(x.line.state(k), y.line.state(k)))
  }
  return { now, then, hits }
}

describe('alone', () => {
  test('a match against computers comes out the same twice, with goals, halves and an end', async () => {
    const b = await build(FIELD as never), out: string[] = []
    let log: Log | null = null
    for (let i = 0; i < 2; i++) { const g = await alone(b, { seed: 5 }); await g.run(260_000); log = (g.game as unknown as { done: Log[] }).done[0] ?? null; expect(g.errors).toEqual([]); out.push(trace(g.ctx) + JSON.stringify(log)) }
    note('alone', log)
    expect(out[0]).toBe(out[1])
    expect(log!.whistles).toBeGreaterThan(0)
    expect(log!.goals.length).toBeGreaterThan(0)
  }, 120_000)
})

describe.each([{ ping: 50, loss: 0 }, { ping: 100, loss: 0 }, { ping: 150, loss: 0 }, { ping: 150, loss: 0.03 }])('two people at $ping ms with $loss lost', ({ ping, loss }) => {
  test('the ball is in the same place, nothing jumps, and every goal is the same goal', async () => {
    const t = await table(FIELD as never, { seed: 3, wire: { ping, loss, jitter: 0.2 }, formats: [goalsFormat(1) as never] }), all = await t.match(2), { now, then, hits } = await watch(t, all[0]!, all[1]!, 150)
    note(ping, loss, 'now', part(now, 0.5).toFixed(3), part(now, 0.9).toFixed(3), part(now, 0.99).toFixed(2), 'settled', part(then, 0.9).toFixed(3), part(then, 0.99).toFixed(3), 'hits', hits)
    for (const c of all) note('  ', game(c).log, game(c).ball.seen, 'bytes', c.up.most, 'again', game(c).ball.line.again)
    // With nobody else at the ball a hit is what it felt like. Two at once share it, and both screens agree about that too.
    expect(hits.free).toBeGreaterThan(1); expect(hits.stood / hits.free).toBeGreaterThan(0.9); expect(hits.same / hits.all).toBeGreaterThan(0.9)
    expect(part(now, 0.5)).toBeLessThan(0.05)
    expect(part(now, 0.9)).toBeLessThan(0.5)
    expect(part(then, 0.99)).toBeLessThan(0.5)
    // With lost packets a word can come more than 0.4 s late. Then the hit does not count, for nobody.
    for (const c of all) expect(game(c).ball.seen.refused).toBeLessThan(loss ? 12 : 1)
    expect(await t.agree((c) => game(c).log.goals.map((g) => g.join()).join(' '), all, 3000)).toBeTypeOf('string')
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)
})

test('four people and four computers: the same goals on every screen, and one end with one winner', async () => {
  const f = { ...goalsFormat(4), time: { minutes: 2, up: 'best' } }
  const t = await table(FIELD as never, { seed: 11, wire: { ping: 90, loss: 0.01, jitter: 0.2 }, formats: [f as never] }), all = await t.match(4)
  expect(await t.until(() => all.every((c) => c.results.length > 0), 300_000)).toBe(true)
  for (const c of all) note('four', game(c).log, game(c).ball.seen, c.results[0], c.overs[0], 'bytes', c.up.most, c.down.most)
  const goals = all.map((c) => JSON.stringify(game(c).log.goals.map((g) => g[0])))
  expect(new Set(goals).size).toBe(1)
  expect(new Set(all.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('the host leaves in the middle: the ball flies on, and the score stays', async () => {
  const t = await table(FIELD as never, { seed: 21, wire: { ping: 100, jitter: 0.2 }, formats: [goalsFormat(2) as never] }), all = await t.match(3)
  await t.run(20_000)
  const host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host), steps: number[] = []
  await t.until(() => { const b = game(rest[0]!).ball; return !b.held && b.speed > 6 }, 20_000)
  const goals = game(rest[0]!).log.goals.length
  host.close()
  let was = rest.map((c) => game(c).ball.position.clone())
  for (let i = 0; i < 300; i++) { await t.run(17); rest.forEach((c, n) => { const b = game(c).ball; if (!b.held) steps.push(b.position.distanceTo(was[n]!)); was[n] = b.position.clone() }) }
  const { now } = await watch(t, rest[0]!, rest[1]!, 20)
  note('host leaves', 'largest step', Math.max(...steps).toFixed(2), 'apart', part(now, 0.5).toFixed(3), part(now, 0.95).toFixed(3))
  expect(rest.filter((c) => c.host)).toHaveLength(1)
  expect(Math.max(...steps)).toBeLessThan(4)
  expect(part(now, 0.5)).toBeLessThan(0.1)
  expect(game(rest[0]!).log.goals.length).toBeGreaterThanOrEqual(goals)
  expect(await t.agree((c) => game(c).log.goals.map((g) => g[0]).join(), rest, 3000)).toBeTypeOf('string')
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('somebody who comes late has the ball, the score and the clock of the others', async () => {
  const t = await table(FIELD as never, { seed: 31, wire: { ping: 80 }, formats: [goalsFormat(2) as never] }), all = await t.match(2)
  await t.run(70_000)
  const late = await t.sit()
  expect(await t.until(() => late.room.playing, 8000)).toBe(true)
  await t.run(3000)
  const { now } = await watch(t, all[0]!, late, 15)
  note('late', part(now, 0.5).toFixed(3), part(now, 0.95).toFixed(3), game(late).log, game(all[0]!).log)
  expect(part(now, 0.5)).toBeLessThan(0.1)
  expect(game(late).log.goals.map((g) => g[0])).toEqual(game(all[0]!).log.goals.map((g) => g[0]))
  expect(Math.abs(game(late).ball.score!.clock - game(all[0]!).ball.score!.clock)).toBeLessThan(0.3)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

describe('a changed browser', () => {
  /** One against one without driving, so that only the changed browser does something. */
  const four = async () => { const t = await table(FIELD as never, { seed: 43, wire: { ping: 80 }, formats: [goalsFormat(2) as never] }), all = await t.match(4, { bot: false }); await t.until(() => all.every((c) => game(c).ball && !game(c).ball.held), 20_000); await t.run(300); return { t, all, of: (n: number) => all.filter((c) => c.room.me.side === n) } }
  const pair = async () => { const t = await table(FIELD as never, { seed: 41, wire: { ping: 80 }, formats: [goalsFormat(1) as never] }), all = await t.match(2, { bot: false }); await t.until(() => all.every((c) => game(c).ball && !game(c).ball.held), 20_000); await t.run(300); const side = (n: number) => all.find((c) => c.room.me.side === n)!; return { t, all, side } }
  const goalsOf = (c: Chair) => game(c).ball.score!

  test('nobody can give himself a goal, only the side that takes it can', async () => {
    const { t, all, side } = await pair(), a = side(0), b = side(1), ball = game(a).ball
    const g = { play: goalsOf(a).play, side: 1, k: ball.line.now - 10, is: 1, by: a.seat, assist: 255, at: ball.position.clone().set(0, 2, 42), speed: 30 }
    a.room.tellGoal(a.room.me, 0, g)
    await t.run(1500)
    for (const c of all) expect(goalsOf(c).of(0)).toBe(0)
    // Whoever says it against himself while the ball lies in the middle has given a goal away. All see the same score, but nobody has
    // scored it, and the other one does not count it for his win.
    b.room.tellGoal(b.room.me, 0, { ...g, k: ball.line.now - 10 })
    await t.run(1500)
    for (const c of all) expect(goalsOf(c).of(0)).toBe(1)
    expect(goalsOf(a).list[0]!.by).toBe(null)
    expect(goalsOf(a).worth(0)).toBe(0)
    t.close()
  }, 60_000)

  test('somebody who gives goals to the other side is told so by all others, and the goal is taken back', async () => {
    const { t, all, of } = await four(), [traitor, friend] = of(1), [rival] = of(0), ball = game(traitor!).ball
    traitor!.room.tellGoal(traitor!.room.me, 0, { play: goalsOf(traitor!).play, side: 1, k: ball.line.now - 10, is: 1, by: rival!.seat, assist: 255, at: ball.position.clone().set(0, 2, 42), speed: 30 })
    await t.run(8000)
    for (const c of all) { expect(goalsOf(c).of(0)).toBe(0); expect(goalsOf(c).worth(0)).toBe(0); expect(goalsOf(c).play).toBe(2) }
    // The same hint by one of them alone changes nothing about a real goal: see the next one.
    void friend; t.close()
  }, 60_000)

  test('one screen that has the ball somewhere else has the same score as the others, and a friend can say what he cannot', async () => {
    const { t, all, of } = await four(), [blind, sees] = of(1), shot = game(of(0)[0]!)
    // His picture of the ball stands still in the middle, so he is sure that it was no goal.
    const { line } = game(blind!).ball, go = line.go.bind(line); let cut = false
    line.go = (k: number) => { const r = go(k); if (cut) { line.p.set(0, 2, 0); line.v.set(0, 0, 0); for (let i = line.now - 60; i <= line.now; i++) if (line.has(i)) (line as any).ring.set([0, 2, 0, 0, 0, 0, 0, 0, 0], (((i % 256) + 256) % 256) * 9) } return r }
    const car = shot.cars.find((c: any) => c.driven); car.teleport({ x: 0, y: 0, z: -3.5 }, 0)
    await t.run(300); cut = true
    shot.ball.kick([0, 2, 40])
    await t.run(4000); cut = false; await t.run(6000)
    note('blind', all.map((c) => [...goalsOf(c).goals].join(' ')), all.map((c) => goalsOf(c).play))
    expect(new Set(all.map((c) => `${goalsOf(c).of(0)} ${goalsOf(c).of(1)} ${goalsOf(c).play}`)).size).toBe(1)
    expect(goalsOf(sees!).of(0)).toBeGreaterThan(0)
    t.close()
  }, 60_000)

  test('nobody hits the ball from the other end, harder than anybody can, or somewhere else', async () => {
    const { t, side } = await pair(), a = side(0), b = side(1), { line } = game(a).ball, p = line.p.toArray()
    for (const bad of [{ v: [0, 5, 50] }, { v: [0, 5, 400] }, { p: [0, 2, 38], v: [0, 0, 30] }]) { a.room.tellBall(a.seat, (w: any) => { w.u8(0).u32(line.now); for (const l of [bad.p ?? p, [0, 0, 0], bad.v, [0, 0, 0]]) w.f32(l[0]).f32(l[1]).f32(l[2]) }); await t.run(400) }
    expect(game(b).ball.seen.refused).toBe(3)
    expect(Math.hypot(game(b).ball.position.x, game(b).ball.position.z)).toBeLessThan(1)
    t.close()
  }, 60_000)

  test('whoever stands beside the ball cannot shoot it without driving into it', async () => {
    const { t, side } = await pair(), a = side(0), b = side(1), car = game(a).cars.find((c: any) => c.driven)
    car.teleport({ x: 0, y: 0, z: -4 }, 0); await t.run(1500)
    const { line } = game(a).ball, p = line.p.toArray(), was = game(b).ball.seen.refused
    for (let i = 0; i < 10; i++) { a.room.tellBall(a.seat, (w: any) => { w.u8(0).u32(line.now); for (const l of [p, [0, 0, -60], [0, 2, 40], [0, 0, 0]]) w.f32(l[0]).f32(l[1]).f32(l[2]) }); await t.run(100) }
    await t.run(500)
    expect(game(b).ball.seen.refused - was).toBe(10)
    expect(Math.hypot(game(b).ball.position.x, game(b).ball.position.z)).toBeLessThan(1.5)
    t.close()
  }, 60_000)

  test('the host cannot carry the ball into the goal of the others', async () => {
    const { t, all, side } = await pair(), host = all.find((c) => c.host)!, other = all.find((c) => c !== host)!, ball = game(host).ball as any, theirs = other.room.me.side, z = theirs === 0 ? -1 : 1
    let way = 0
    await t.run(2500)
    ball.pack = (w: any) => { way = Math.min(43, way + 0.9); w.u8(1).u32(ball.line.now - 36); for (const x of [0, 2, z * way, 0, 0, z * 20, 0, 0, 0]) w.f32(x) }
    await t.run(6000)
    note('host carries', game(other).ball.seen, game(other).log)
    expect(goalsOf(other).of(host.room.me.side)).toBe(0)
    void side; t.close()
  }, 60_000)

  test('whoever does not want to have taken a goal wins nothing by it', async () => {
    const { t, all, side } = await pair(), a = side(0), b = side(1)
    ;(goalsOf(b) as any).taker = () => null
    // The ball rolls into the goal of side 1, on every screen the same way: a real hit by side 0 next to it.
    const car = game(a).cars.find((c: any) => c.driven)
    car.teleport({ x: 0, y: 0, z: -3.5 }, 0)
    await t.run(300)
    game(a).ball.kick([0, 2, 40])
    await t.run(9000)
    note('refused', game(a).log, [...goalsOf(a).refused], [...goalsOf(b).refused], goalsOf(a).worth(0), goalsOf(b).worth(0))
    expect(goalsOf(a).of(0)).toBe(0)
    expect(goalsOf(a).worth(0)).toBe(1)
    expect(goalsOf(b).worth(0)).toBe(0)
    void all; t.close()
  }, 60_000)
})
