import { afterEach, expect, test } from 'vitest'
import { openStage, until, wait, type Sitter, type StageOptions } from './room-stage'

// The block world in two real browser pages, one of them a phone, over real sockets and the real rooms program. The rules are
// tested without a picture in room-blocks.test.ts. PICTURES=C:/folder keeps the screens next to each other.

type G = { ctx: any }
let stage: Awaited<ReturnType<typeof openStage>> | null = null
afterEach(async () => { await stage?.close(); stage = null })
async function sit(o: StageOptions) {
  stage = await openStage({ game: 'blocks', view: { width: 1280, height: 720 }, ...o })
  const all = await Promise.all([stage.sit({ bot: false }), stage.sit({ bot: false, phone: { width: 390, height: 844 } })])
  expect(await until(async () => (await Promise.all(all.map((c) => c.look(() => (globalThis as unknown as G).ctx?.room.playing)))).every(Boolean), 90_000), 'they never came together').toBe(true)
  expect(await until(async () => (await Promise.all(all.map((c) => c.look(() => { const { ctx } = globalThis as unknown as G; return ctx.time.now > 1.2 && ctx.room.seats.every((s: any) => s.player) })))).every(Boolean), 20_000)).toBe(true)
  return all as [Sitter, Sitter]
}
const picture = async (all: Sitter[], name: string) => { if (process.env.PICTURES) await Promise.all(all.map((c, i) => c.tab.screenshot({ path: `${process.env.PICTURES}/${name}-${i}.png` }))) }
/** He stands here and looks at a point. */
const stand = (c: Sitter, at: number[], to: number[]) => c.look(([x, y, z, u, v, w]: number[]) => { const p = (globalThis as unknown as G).ctx.player; p.teleport({ x, y, z }, 0); const dx = u! - x!, dz = w! - z!; p.yaw = Math.atan2(dx, dz); p.pitch = Math.atan2(v! - y! - 1.6, Math.hypot(dx, dz)) }, [...at, ...to])
const hash = (c: Sitter) => c.look(() => (globalThis as unknown as G).ctx.navGrid.w.link.hash as number)
const same = (all: Sitter[]) => until(async () => (await hash(all[0]!)) === (await hash(all[1]!)), 10_000)
const fine = async (all: Sitter[]) => { for (const c of all) { expect(c.problems).toEqual([]); expect((await c.get()).errors).toEqual([]) } }

test('one builds a chest and puts something in, a friend on a phone digs beside it, and both have the same land', async () => {
  const all = await sit({ kind: 'team', ping: 150, params: { nightCreatures: 0, animals: 0 } }), [a, b] = all
  // A chest on the ground two blocks in front of the first one, put there by the game's own hand.
  const spot = await a.look(() => {
    const { ctx } = globalThis as unknown as G, w = ctx.navGrid.w, p = ctx.player.position, bag = w.link.chests.o.bag
    bag.add('cobble', 24); bag.add('copper', 5); bag.add('torch', 3)
    for (let k = 0; k < 16; k++) { const s = (k / 16) * Math.PI * 2, t = w.top(p.x + Math.sin(s) * 2.6, p.z + Math.cos(s) * 2.6), c = w.cellAt({ x: t.x, y: t.y + 0.2, z: t.z }); if (Math.abs(t.y - p.y) < 0.6 && !w.solid(...c) && w.link.puts(...c, 'chest')) { const m = w.center(...c); return [p.x, p.y, p.z, m.x, m.y, m.z] as number[] } }
    return null
  })
  expect(spot, 'no room for a chest').not.toBeNull()
  await stand(a, spot!.slice(0, 3), spot!.slice(3)); await wait(900)
  await a.tab.mouse.click(640, 360); await wait(500); await a.tab.keyboard.press('e')
  expect(await until(() => a.look(() => !!document.querySelector('.two.chest')), 4000), 'the chest does not open').toBe(true)
  await a.frame().locator('.two.chest .own .slot:not(.none)').first().click(); await wait(500); await picture(all, 'chest')
  const inside = (c: Sitter) => c.look(() => (globalThis as unknown as G).ctx.navGrid.w.link.chests.all.join() as string)
  expect(await until(async () => /cobble 24/.test(await inside(b)), 4000), 'the friend does not see it').toBe(true)
  await a.tab.keyboard.press('e'); await wait(300)
  // The friend opens it on his phone and takes it out.
  await stand(b, [2 * spot![3]! - spot![0]!, spot![1]!, 2 * spot![5]! - spot![2]!], spot!.slice(3)); await wait(700)
  await b.frame().locator('.cg-pad', { hasText: 'Use' }).tap()
  expect(await until(() => b.look(() => !!document.querySelector('.two.chest')), 4000), 'it does not open on a phone').toBe(true)
  await wait(400); await picture(all, 'chest-phone')
  await b.frame().locator('.two.chest section:first-child .slot:not(.none)').first().tap(); await wait(700)
  expect(await b.look(() => (globalThis as unknown as G).ctx.navGrid.w.link.chests.o.bag.count('cobble') as number)).toBe(24); expect(await inside(a)).not.toContain('cobble')
  await b.frame().locator('.cg-head .icon').first().tap(); await wait(300)
  expect(await same(all), 'two worlds').toBe(true); await fine(all)
}, 180_000)

test('two people at 150 ms: a sword beats somebody, he comes back while his heart shines, and without it he is out', async () => {
  const all = await sit({ kind: 'last', most: 2, ping: 150, minutes: 2, params: { duelSeats: 2 } }), [a, b] = all
  expect(await until(() => a.look(() => (globalThis as unknown as G).ctx.time.now > 31), 60_000)).toBe(true)
  const at = (c: Sitter) => c.look(() => (globalThis as unknown as G).ctx.player.position.toArray() as number[]), me = (c: Sitter) => c.look(() => { const { ctx } = globalThis as unknown as G; return { dead: ctx.player.dead as boolean, out: ctx.room.me.out as boolean } })
  await a.tab.mouse.click(640, 360)
  const fight = async () => {
    const o = await at(b); await stand(a, [o[0]! + 1.6, o[1]! + 0.1, o[2]!], [o[0]!, o[1]! + 1, o[2]!]); await a.tab.keyboard.press('2')
    // Every blow knocks him back, so whoever fights has to walk after him.
    for (let i = 0; i < 60 && !(await me(b)).dead; i++) { const far = await a.look(() => { const { ctx } = globalThis as unknown as G, p = ctx.player, q = ctx.room.seats.find((s: any) => !s.me).player.position; p.yaw = Math.atan2(q.x - p.position.x, q.z - p.position.z); p.pitch = -0.15; return Math.hypot(q.x - p.position.x, q.z - p.position.z) > 2.2 }); if (far) await a.tab.keyboard.down('w'); await a.tab.mouse.down(); await wait(260); await a.tab.mouse.up(); await a.tab.keyboard.up('w'); await wait(120); if (i === 2) await picture(all, 'swords') }
    expect((await me(b)).dead, 'nobody fell').toBe(true)
  }
  await fight(); await wait(500); await picture(all, 'beaten'); expect((await me(b)).out).toBe(false)
  expect(await until(async () => !(await me(b)).dead, 9000), 'he does not come back').toBe(true)
  // The heart of the other one, blow by blow.
  await a.look(() => { const { ctx } = globalThis as unknown as G, side = ctx.room.seats.find((s: any) => !s.me).side, k = [...new Set(ctx.room.seats.map((s: any) => s.side))].sort((x: any, y: any) => x - y).indexOf(side), w = ctx.navGrid.w, [W, , D] = w.size, ids = [0, 1, 2].map((i) => w.blocks.id(`heart_${i}`)), o = ctx.room.seats.find((s: any) => !s.me).player.position; let best: any = null, near = 1e9
    w.raw.cells.forEach((id: number, i: number) => { if (!ids.includes(id)) return; const m = w.center(i % W, Math.floor(i / (W * D)), Math.floor(i / W) % D), d = m.distanceTo(o); if (d < near) { near = d; best = m.clone() } })
    ctx.player.teleport({ x: best.x + 1.9, y: best.y, z: best.z }, -Math.PI / 2); let n = 0; const t = setInterval(() => { if (++n > 26) clearInterval(t); ctx.room.send('crack', [k, 20], { brief: true }) }, 460) })
  await wait(2500); await picture(all, 'heart')
  expect(await until(() => b.look(() => (globalThis as unknown as G).ctx.room.me && !/Your heart: /.test(document.body.innerText) && /heart is broken/i.test(document.body.innerText)), 20_000), 'the heart holds').toBe(true)
  await fight()
  expect(await until(async () => (await a.get()).results.length > 0 && (await b.get()).results.length > 0, 20_000), 'it does not end').toBe(true)
  await wait(1500); await picture(all, 'duel-end')
  const one = await a.get(); expect(await until(async () => Boolean(stage!.ask(one.asks[0]!.match)?.receipt), 10_000)).toBe(true)
  const { receipt } = stage!.ask(one.asks[0]!.match)!, two = await b.get()
  expect(receipt!.seats.find((s) => s.seat === one.seat)!.done).toBeNull(); expect(receipt!.seats.find((s) => s.seat === two.seat)!.done).not.toBeNull()
  await fine(all)
}, 240_000)
