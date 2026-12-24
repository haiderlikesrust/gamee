import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Ctx } from '../games/engine/types'
import { openStage, until, wait, type Sitter } from './room-stage'

// The racer in two real browser pages, over real sockets and the real rooms program, with 60 ms there and back.
// tests/room-race.test.ts plays the same with many connections and more people, but nothing is drawn there.

type W = { ctx: Ctx; rec: number[][]; id: number }
let stage: Awaited<ReturnType<typeof openStage>>
beforeAll(async () => { stage = await openStage({ dials: { laps: 1 }, ping: 60 }) }, 60_000)
afterAll(() => stage?.close())

/** For every picture: the clock of the match, and where each kart is drawn. */
const record = (c: Sitter) => c.look(() => {
  const g = globalThis as unknown as W; g.rec = []
  const draw = () => { if (g.ctx.room.playing) g.rec.push([performance.now(), g.ctx.time.now, ...g.ctx.room.seats.flatMap((s) => { const p = (s.player as unknown as { model: { object: { position: { x: number; z: number } } } }).model.object.position; return [p.x, p.z] })]); g.id = requestAnimationFrame(draw) }
  draw()
})
const recorded = (c: Sitter) => c.look(() => { const g = globalThis as unknown as W; cancelAnimationFrame(g.id); return g.rec })
const at = (l: number[], q: number) => l.toSorted((a, b) => a - b)[Math.floor(l.length * q)]!
const clock = (c: Sitter) => c.look(() => { const { room } = (globalThis as unknown as W).ctx; return room.playing ? room.clock() : -1 })
const metres = (c: Sitter) => c.look(() => (globalThis as unknown as W).ctx.room.seats.map((s) => (s.player as unknown as { total: number }).total))

test('two people race: alike from the start, smooth, with the same places, again and again, and it goes on without the host', async () => {
  const [a, b] = await Promise.all([stage.sit(), stage.sit()])
  expect(await until(async () => await clock(a) > 0.3 && await clock(b) > 0.3, 40_000)).toBe(true)
  const start = [await a.prove(), await b.prove()]
  expect(start[0]!.begun).toBe(start[1]!.begun)
  await record(a); await record(b)
  await wait(15_000)
  const [ra, rb] = [await recorded(a), await recorded(b)], seats = [(await a.get()).seat, (await b.get()).seat]
  // The same kart at the same moment of the match, drawn on both screens.
  let k = 0
  const off: number[] = []
  for (const x of ra) { while (k < rb.length - 1 && rb[k]![1]! < x[1]!) k++; const y = rb[k]!; if (Math.abs(y[1]! - x[1]!) < 0.02) for (const n of seats) off.push(Math.hypot(x[2 + n * 2]! - y[2 + n * 2]!, x[3 + n * 2]! - y[3 + n * 2]!)) }
  expect(off.length).toBeGreaterThan(200)
  expect(at(off, 0.5)).toBeLessThan(1)
  expect(at(off, 0.95)).toBeLessThan(3)
  // The other one moves as evenly as I do. How even that is depends on the pictures this computer draws.
  for (const [rec, own, other] of [[ra, seats[0]!, seats[1]!], [rb, seats[1]!, seats[0]!]] as const) {
    const jumps = (n: number) => { const out: number[] = []; let v: number[] | null = null; for (let i = 1; i < rec.length; i++) { const p = rec[i]!, q = rec[i - 1]!, dt = (p[0]! - q[0]!) / 1000, w = [(p[2 + n * 2]! - q[2 + n * 2]!) / dt, (p[3 + n * 2]! - q[3 + n * 2]!) / dt]; if (v) out.push(Math.hypot(w[0]! - v[0]!, w[1]! - v[1]!)); v = w } return out }
    expect(at(jumps(other), 0.5)).toBeLessThan(at(jumps(own), 0.5) * 2 + 1)
    expect(at(jumps(other), 0.95)).toBeLessThan(at(jumps(own), 0.95) * 2 + 2)
  }

  expect(await until(async () => (await a.get()).results.length > 0 && (await b.get()).results.length > 0, 90_000)).toBe(true)
  await wait(3500)
  const [one, two] = [await a.get(), await b.get()], { receipt } = stage.ask(one.asks[0]!.match)!
  expect(one.results[0]!.says).toEqual(two.results[0]!.says)
  expect(one.results[0]!.says!.filter((p) => p > 0).toSorted()).toEqual([1, 2])
  expect(receipt!.seats.map((s) => [s.says, s.score])).toEqual([one, two].toSorted((x, y) => x.seat - y.seat).map((x) => [x.results[0]!.says, x.results[0]!.score]))
  // All places and both buttons are on the screen at once. Computers have a line only when they were ahead of both, three at most: on a coin page, on a phone held sideways, and upright.
  for (const size of [{ width: 960, height: 540 }, { width: 740, height: 360 }, { width: 375, height: 620 }]) {
    await a.tab.setViewportSize(size)
    const [cut, lines, buttons] = await a.look(() => { const c = document.querySelector('.cg-room .cg-card')!; return [c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1, c.querySelectorAll('li').length, c.querySelectorAll('button').length] as const })
    expect([cut, buttons]).toEqual([false, 2]); expect(lines).toBeGreaterThanOrEqual(2); expect(lines).toBeLessThanOrEqual(5)
  }
  await a.tab.setViewportSize({ width: 960, height: 540 })

  expect(await until(async () => (await a.get()).match === 2 && await clock(a) > 3 && await clock(b) > 3, 40_000)).toBe(true)
  const again = [await a.prove(), await b.prove()]
  expect(again.map((p) => p.match)).toEqual([2, 2])
  expect(again[0]!.begun).toBe(again[1]!.begun)
  expect(again[0]!.begun).not.toBe(start[0]!.begun)

  // The host closes his tab. The other one leads now, and everybody drives on.
  await wait(3000)
  const [host, rest] = one.info!.host === one.seat ? [a, b] : [b, a], left = (await host.get()).seat
  await host.close()
  await wait(3000)
  const before = await metres(rest)
  await wait(4000)
  const after = await metres(rest), now = await rest.get()
  expect(now.info!.host).toBe(now.seat)
  after.forEach((m, n) => expect(m - before[n]!, `seat ${n}`).toBeGreaterThan(15))
  expect(await rest.look((n) => (globalThis as unknown as W).ctx.room.seats[n]!.bot, left)).toBe(true)

  for (const c of [a, b]) expect(c.problems).toEqual([])
  expect([one.errors, two.errors, now.errors]).toEqual([[], [], []])
}, 240_000)
