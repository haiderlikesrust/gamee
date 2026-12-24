import { afterEach, expect, test } from 'vitest'
import { openStage, until, wait, type Sitter, type StageOptions } from './room-stage'

// The shooter in two and in four real browser pages, over real sockets and the real rooms program. The rules are
// tested without a picture in room-shooter*.test.ts. PICTURES=C:/folder keeps the screens next to each other.

type G = { ctx: any }
let stage: Awaited<ReturnType<typeof openStage>> | null = null
afterEach(async () => { await stage?.close(); stage = null })
async function sit(n: number, o: StageOptions, bot = true) {
  stage = await openStage({ game: 'fps', ...o })
  const t = Date.now(), all = await Promise.all(Array.from({ length: n }, () => stage!.sit({ bot })))
  expect(await until(async () => (await Promise.all(all.map((c) => c.look(() => (globalThis as unknown as G).ctx?.room.playing)))).every(Boolean), 60_000), 'they never came together').toBe(true)
  return { all, took: Date.now() - t }
}
const picture = async (all: Sitter[], name: string) => { if (process.env.PICTURES) await Promise.all(all.map((c, i) => c.tab.screenshot({ path: `${process.env.PICTURES}/${name}-${i}.png` }))) }
const seats = (c: Sitter) => c.look(() => (globalThis as unknown as G).ctx.room.seats.map((s: any) => ({ n: s.n, bot: s.bot, out: s.out, me: s.me, here: s.player !== null, x: s.player?.position.x ?? 0, z: s.player?.position.z ?? 0 })) as { n: number; bot: boolean; out: boolean; me: boolean; here: boolean; x: number; z: number }[])
const stand = (c: Sitter, x: number, z: number, yaw: number) => c.look(([x, z, yaw]: number[]) => { const { ctx } = globalThis as unknown as G; ctx.player.teleport({ x, y: ctx.physics.groundAt(x, z, 1.4) + 0.02, z }, yaw) }, [x, z, yaw])
const fine = async (all: Sitter[]) => { for (const c of all) { expect(c.problems).toEqual([]); expect((await c.get()).errors).toEqual([]) } }

test('two people at 150 ms: one beats the other with the mouse, and both screens and the program say so', async () => {
  const { all, took } = await sit(2, { kind: 'last', most: 2, ping: 150, minutes: 2 }, false), [a, b] = all as [Sitter, Sitter]
  expect(took).toBeLessThan(15_000)
  expect(await seats(a)).toHaveLength(2)
  await wait(3500); await stand(a, 0.8, 44, Math.PI); await stand(b, 0.8, 36, 0); await wait(900)
  const size = a.tab.viewportSize()!; await a.tab.mouse.click(size.width / 2, size.height / 2); await picture(all, 'duel')
  // At the chest of the soldier on his own screen, one press for each shot of the pistol.
  const out = async () => (await seats(a)).some((s) => s.out)
  for (let i = 0; i < 20 && !await out(); i++) {
    await a.look(() => { const { ctx } = globalThis as unknown as G, p = ctx.player, o = ctx.room.seats.find((s: any) => !s.me).player.position, dx = o.x - p.eye.x, dz = o.z - p.eye.z; p.yaw = Math.atan2(dx, dz); p.pitch = Math.atan2(o.y + 1.2 - p.eye.y, Math.hypot(dx, dz)) })
    await a.tab.mouse.down(); await wait(60); await a.tab.mouse.up(); await wait(220)
  }
  expect(await until(async () => (await seats(b)).some((s) => s.out && s.me) && await out(), 3000), 'nobody fell').toBe(true)
  await wait(400); await picture(all, 'duel-end')
  expect(await until(async () => (await a.get()).results.length > 0 && (await b.get()).results.length > 0, 20_000)).toBe(true)
  const [one, two] = [await a.get(), await b.get()]
  expect(one.results[0]!.score).toBe(100); expect(two.results[0]!.score).toBe(0)
  expect(await until(async () => Boolean(stage!.ask(one.asks[0]!.match)?.receipt), 10_000)).toBe(true)
  // done: when he was beaten.
  const { receipt } = stage!.ask(one.asks[0]!.match)!
  expect(receipt!.seats.find((s) => s.seat === one.seat)!.done).toBeNull(); expect(receipt!.seats.find((s) => s.seat === two.seat)!.done).not.toBeNull()
  await fine(all)
}, 120_000)

test('four people and four computers: the same soldiers at the same places, and one is left at most', async () => {
  const { all, took } = await sit(4, { kind: 'last', ping: 80, minutes: 2, view: { width: 800, height: 450 } })
  expect(took).toBeLessThan(25_000)
  // Four games in one computer: a soldier who runs 6 m in a second may be 4 m behind on another screen.
  let looks = 0, far = 0
  for (let i = 0; i < 40 && !(await all[0]!.get()).results.length; i++) {
    const [first, ...rest] = await Promise.all(all.map((c) => seats(c).catch(() => [])))
    if (i % 4 === 0) await picture(all, `four${i / 4}`)
    for (const other of rest) for (const s of first!) { const o = other.find((x) => x.n === s.n); if (!o?.here || !s.here || s.out || o.out) continue; looks++; if (Math.hypot(o.x - s.x, o.z - s.z) > 4) far++ }
    if (first!.length) { expect(first).toHaveLength(8); expect(first!.filter((s) => s.bot)).toHaveLength(4) }
    await wait(1500)
  }
  expect(looks).toBeGreaterThan(20); expect(far / looks).toBeLessThan(0.05)
  expect(await until(async () => (await Promise.all(all.map((c) => c.get()))).every((g) => g.results.length > 0), 150_000)).toBe(true)
  await picture(all, 'four-end')
  const id = (await all[0]!.get()).asks[0]!.match
  expect(await until(async () => Boolean(stage!.ask(id)?.receipt), 10_000)).toBe(true)
  expect(stage!.ask(id)!.receipt!.seats.filter((s) => s.done === null).length).toBeLessThanOrEqual(1)
  for (const c of all) expect((await c.get()).perf!.fps).toBeGreaterThan(30)
  await fine(all)
}, 240_000)

test('two as a team: the same men on both screens', async () => {
  const { all } = await sit(2, { kind: 'team', ping: 80 }), men = (c: Sitter) => c.look(() => (globalThis as unknown as G).ctx.mobs.list.filter((m: any) => !m.dead).map((m: any) => m.net).sort() as number[])
  let seen = 0
  for (let i = 0; i < 12; i++) {
    await wait(2500); const [x, y] = await Promise.all(all.map(men)); seen = Math.max(seen, x!.length)
    expect(x!.filter((n) => !y!.includes(n)).length + y!.filter((n) => !x!.includes(n)).length).toBeLessThanOrEqual(2)
    if (i % 4 === 3) await picture(all, `team${i}`)
  }
  expect(seen).toBeGreaterThan(2); await fine(all)
}, 120_000)
