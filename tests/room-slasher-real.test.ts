import { afterEach, expect, test } from 'vitest'
import { openStage, until, wait, type Sitter, type StageOptions } from './room-stage'

// The axe game in two real browser pages, one of them a phone, over real sockets and the real rooms program. The rules are
// tested without a picture in room-slasher.test.ts. PICTURES=C:/folder keeps the screens next to each other.

type G = { ctx: any }
let stage: Awaited<ReturnType<typeof openStage>> | null = null
afterEach(async () => { await stage?.close(); stage = null })
async function sit(o: StageOptions) {
  stage = await openStage({ game: 'slasher', view: { width: 1280, height: 720 }, ...o })
  const all = await Promise.all([stage.sit({ bot: false }), stage.sit({ bot: false, phone: { width: 390, height: 844 } })])
  expect(await until(async () => (await Promise.all(all.map((c) => c.look(() => (globalThis as unknown as G).ctx?.room.playing)))).every(Boolean), 60_000), 'they never came together').toBe(true)
  // After the countdown, when everybody has seen everybody.
  expect(await until(async () => (await Promise.all(all.map((c) => c.look(() => { const { ctx } = globalThis as unknown as G; return ctx.time.now > 1 && ctx.room.seats.every((s: any) => s.player) })))).every(Boolean), 15_000)).toBe(true)
  return all as [Sitter, Sitter]
}
const picture = async (all: Sitter[], name: string) => { if (process.env.PICTURES) await Promise.all(all.map((c, i) => c.tab.screenshot({ path: `${process.env.PICTURES}/${name}-${i}.png` }))) }
const stand = (c: Sitter, x: number, z: number, yaw: number) => c.look(([x, z, yaw]: number[]) => { (globalThis as unknown as G).ctx.player.teleport({ x, y: 0.02, z }, yaw) }, [x, z, yaw])
const me = (c: Sitter) => c.look(() => { const { ctx } = globalThis as unknown as G; return { dead: ctx.player.dead as boolean, health: ctx.player.health as number, out: ctx.room.me.out as boolean, near: document.querySelector('.cg-say')?.textContent ?? '' } })
const fine = async (all: Sitter[]) => { for (const c of all) { expect(c.problems).toEqual([]); expect((await c.get()).errors).toEqual([]) } }

test('two people at 150 ms: the axe of one beats the other, and both screens and the program say so', async () => {
  const all = await sit({ kind: 'last', most: 2, ping: 150, minutes: 2 }), [a, b] = all
  await stand(a, 0, 88, 0); await stand(b, 0, 90.4, Math.PI); await wait(900)
  const size = a.tab.viewportSize()!; await a.tab.mouse.click(size.width / 2, size.height / 2)
  for (let i = 0; i < 90 && !(await me(b)).out; i++) {
    await a.look(() => { const { ctx } = globalThis as unknown as G, p = ctx.player, o = ctx.room.seats.find((s: any) => !s.me).player.position; p.yaw = Math.atan2(o.x - p.position.x, o.z - p.position.z) })
    await a.tab.mouse.down(); await wait(60); await a.tab.mouse.up(); await wait(240)
    if (i === 6) await picture(all, 'duel')
  }
  expect((await me(b)).out, 'nobody fell').toBe(true)
  expect(await until(async () => (await a.get()).results.length > 0 && (await b.get()).results.length > 0, 20_000)).toBe(true)
  await picture(all, 'duel-end')
  const [one, two] = [await a.get(), await b.get()]
  expect(one.results[0]!.score).toBe(100); expect(two.results[0]!.score).toBe(0)
  expect(await until(async () => Boolean(stage!.ask(one.asks[0]!.match)?.receipt), 10_000)).toBe(true)
  // done: when he was beaten.
  const { receipt } = stage!.ask(one.asks[0]!.match)!
  expect(receipt!.seats.find((s) => s.seat === one.seat)!.done).toBeNull(); expect(receipt!.seats.find((s) => s.seat === two.seat)!.done).not.toBeNull()
  await fine(all)
}, 120_000)

test('a friend on a phone falls, and is helped up with the key', async () => {
  // Only the two of them, so no computer can be quicker. The click gives the game the keys, and is a blow into the air.
  const all = await sit({ kind: 'team', most: 2, ping: 100, dials: { enemyDamage: 0.2 } }), [a, b] = all
  await a.tab.mouse.click(300, 200); await wait(1200)
  await b.look(() => { const { ctx } = globalThis as unknown as G; ctx.player.hurt(9999, { always: true }) })
  expect(await until(async () => (await me(b)).dead, 5000)).toBe(true)
  const at = await a.look(() => { const s = (globalThis as unknown as G).ctx.room.seats.find((s: any) => !s.me && !s.bot); return [s.player.position.x, s.player.position.z] as number[] })
  await stand(a, at[0]! + 1, at[1]!, 0)
  expect(await until(async () => /Stay with .+ hold E/.test((await me(a)).near), 3000), 'nobody says how to help').toBe(true)
  await a.tab.keyboard.down('e'); await wait(900); await picture(all, 'help')
  expect(await until(async () => !(await me(b)).dead, 6000), 'he still lies there').toBe(true)
  await a.tab.keyboard.up('e'); expect((await me(b)).health).toBeGreaterThan(20)
  await wait(700); await picture(all, 'help-up'); await fine(all)
}, 120_000)
