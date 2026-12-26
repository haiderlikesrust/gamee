import { describe, expect, test } from 'vitest'
import { LIMITS } from '../src/lib/rooms'
import { table, type Chair, type Source } from './room-kit'

// room.inStep: a game that every screen counts for itself, and only orders travel. A small one with everything that can go
// wrong: things that walk on a road and hurt each other, dice in every step, and people who order all the time.

const GAME: Source = {
  manifest: {
    engine: 1, template: 'fps', look: 'soft', title: 'Road', tagline: 'A small game for tests.', controls: [{ keys: 'Mouse', action: 'Send' }],
    scoring: { label: 'Score', maxPerSecond: 500, maxPerRun: 100_000 },
    theme: { primary: '#e8553f', secondary: '#fff0da', accent: '#35e0d0', sky: '#6c97dc', ground: '#a9a44a', fog: '#ffc79a', time: 'day', weather: 'clear' },
    params: {}, dials: [], moments: [], rooms: [{ way: 'team', most: 4, line: 'Up to {n} play together.', bots: false }],
  },
  main: `import { defineGame } from '@ploot/engine'
import manifest from './manifest.json'
let road, world, sum, sent, wait, here, puffs
export const log = { trail: new Map(), world: null }
const save = () => ({ sum, sent, here: [...here], walkers: road.walkers.map((w) => [w.data.id, w.data.by, ...w.state]) })
export default defineGame({
  manifest, log,
  setup(ctx) { ctx.world.ground({ size: 90 }); road = ctx.path([[-20, 0, -10], [0, 0, 8], [20, 0, -10]], { width: 3 }) },
  startRun(ctx) {
    const { room, rng, run } = ctx
    sum = sent = 0; wait = 0; here = room.seats.map((s) => s.n); log.trail.clear(); puffs = 0
    const send = (by, id) => road.send(id % 3 ? 'grunt' : 'runner', { side: rng.range(-1, 1), health: 40 + rng.range(0, 60), data: { by, id }, onEnd: () => { sum += 1.25 }, onDeath: () => { sum += 0.1; run.add(10); ctx.fx.dust([0, 0, 0], 1); puffs++ } })
    world = log.world = room.inStep({
      paths: [road], save,
      orders: {
        send: (d, by) => { if (typeof d === 'number') for (let i = 0; i < Math.min(3, d); i++) send(by.n, ++sent) },
        slow: (d, by) => { for (const w of road.walkers) if (w.data.by !== by.n) w.slow(0.5, 1 + rng.next()) },
        joined: (_, by) => { here.push(by.n) }, left: (_, by) => { here = here.filter((n) => n !== by.n) },
      },
      step(dt) {
        if (room.together) road.walk(dt)
        // One of them loses health in every step, and the dice say who.
        const w = road.walkers[Math.floor(rng.next() * road.walkers.length)]; if (w) w.hurt(3 * Math.sin(w.distance) ** 2)
        if (room.together && world.at % 60 === 0) log.trail.set(world.at, JSON.stringify(save()))
      },
      load(d) { ({ sum, sent, here } = d); for (const w of [...road.walkers]) w.remove(); for (const [id, by, ...state] of d.walkers) road.send(id % 3 ? 'grunt' : 'runner', { side: 0, data: { by, id }, onEnd: () => { sum += 1.25 }, onDeath: () => { sum += 0.1; run.add(10) } }).state = state },
    })
  },
  update(dt, ctx) { world.run() },
  bot(ctx) { if (ctx.time.now < wait) return; wait = ctx.time.now + 0.2 + Math.random(); if (Math.random() < 0.7) world.order('send', 1 + Math.floor(Math.random() * 3)); else world.order('slow') },
})`,
}
type Inside = { trail: Map<number, string>; world: { at: number; waits: boolean; off: number; lag: number } }
const inside = (c: Chair) => (c.made!.game as unknown as { log: Inside }).log
/** Seconds of the game that both screens have written down, and those that are not the same. */
function same(a: Chair, b: Chair) { const x = inside(a).trail, y = inside(b).trail, both = [...x.keys()].filter((k) => y.has(k)); return { both: both.length, off: both.filter((k) => x.get(k) !== y.get(k)) } }
const alike = (all: Chair[], least: number) => { for (const c of all.slice(1)) { const s = same(all[0]!, c); expect(s.off).toEqual([]); expect(s.both).toBeGreaterThan(least) } }

describe.each([{ ping: 50, loss: 0 }, { ping: 150, loss: 0.03 }, { ping: 300, loss: 0.05 }])('in step at $ping ms with $loss lost', (wire) => {
  test('every screen counts the same, to the last digit', async () => {
    const t = await table(GAME, { seed: wire.ping, wire }), all = await t.match(3)
    await t.run(40_000)
    alike(all, 32)
    for (const c of all) {
      expect(inside(c).world.off).toBe(0)
      // An order counts soon: the way to the program and back, and a little.
      expect(inside(c).world.lag / 60).toBeLessThan(wire.loss ? 0.61 : 0.2)
      expect(c.ctx.time.now - inside(c).world.at / 60).toBeLessThan(wire.loss ? 1.2 : 0.25)
      c.prove(); expect(c.up.most).toBeLessThan(LIMITS.rate.person)
    }
    await t.run(300)
    for (const c of all) expect(c.proofs.at(-1)!.refused).toBe(0)
    expect(all[0]!.ctx.run.score).toBeGreaterThan(0)
    expect(t.errors()).toEqual([]); t.close()
  }, 60_000)
})

describe('who comes and goes', () => {
  test('somebody who comes late, a page that is loaded again, a cut, a hidden window and a host who leaves', async () => {
    const wire = { ping: 120, loss: 0.02 }, t = await table(GAME, { seed: 5, wire }), all = await t.match(2), [a, b] = all as [Chair, Chair]
    await t.run(20_000)
    const c = await t.sit()
    expect(await t.until(() => c.room.playing && !inside(c).world.waits, 8000)).toBe(true)
    await t.run(15_000); alike([a, b], 25); alike([a, c], 8)
    b.cut(2500); await t.run(12_000); alike([a, b], 35)
    c.hide(true); await t.run(4000); c.hide(false); await t.run(8000); alike([a, c], 20)
    b.reload(); await t.until(() => b.ready && b.room.playing, 10_000); await t.run(12_000); alike([a, b], 5)
    // Whoever has made the others the same is gone.
    const host = [a, b, c].find((x) => x.host)!, rest = [a, b, c].filter((x) => x !== host)
    host.leave(); await t.run(12_000); alike(rest, 8)
    const d = await t.sit()
    expect(await t.until(() => d.room.playing && !inside(d).world.waits, 8000)).toBe(true)
    await t.run(8000); alike([rest[0]!, d], 5); alike(rest, 15)
    for (const x of [...rest, d]) expect(inside(x).world.off).toBe(0)
    expect(t.errors()).toEqual([]); t.close()
  }, 90_000)

  test('a screen that has gone its own way is put right', async () => {
    const t = await table(GAME, { seed: 8, wire: { ping: 100 } }), all = await t.match(2), guest = all.find((c) => !c.host)!, host = all.find((c) => c.host)!
    await t.run(5000)
    const { game } = inside(guest).world as unknown as { game: { save(): { walkers: unknown[] } } }
    expect(game.save().walkers.length).toBeGreaterThan(1)
    // Something in his browser has counted wrong.
    const w = (guest.ctx.scene, (inside(guest).world as unknown as { game: { paths: { walkers: { health: number }[] }[] } }).game.paths[0]!.walkers[0]!); w.health += 7
    await t.run(14_000)
    expect(inside(guest).world.off).toBe(1); expect(inside(host).world.off).toBe(0)
    await t.run(20_000)
    const x = inside(host).trail, y = inside(guest).trail, last = [...x.keys()].filter((k) => y.has(k)).slice(-12)
    expect(last.filter((k) => x.get(k) !== y.get(k))).toEqual([])
    expect(inside(guest).world.off).toBe(1)
    expect(t.errors()).toEqual([]); t.close()
  }, 60_000)

  test('three screens decide by most of them, so a host who changes his own game changes only his', async () => {
    const t = await table(GAME, { seed: 14, wire: { ping: 80 } }), all = await t.match(3), host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host)
    await t.run(5000)
    const his = inside(host).world as unknown as { game: { paths: { walkers: { health: number }[] }[] } }
    his.game.paths[0]!.walkers[0]!.health += 500
    await t.run(16_000)
    // The others go on as if nothing had been, and his own screen is put right.
    alike(rest, 15); for (const c of rest) expect(inside(c).world.off).toBe(0)
    expect(inside(host).world.off).toBe(1)
    const from = inside(host).world.at; await t.run(9000)
    const x = inside(host).trail, y = inside(rest[0]!).trail, last = [...x.keys()].filter((k) => k > from && y.has(k))
    expect(last.length).toBeGreaterThan(6); expect(last.filter((k) => x.get(k) !== y.get(k))).toEqual([])
    expect(t.errors()).toEqual([]); t.close()
  }, 60_000)

  test('somebody who asks for the whole game all the time keeps nobody busy', async () => {
    const t = await table(GAME, { seed: 15, wire: { ping: 60 } }), all = await t.match(2), host = all.find((c) => c.host)!, guest = all.find((c) => !c.host)!
    await t.run(8000)
    const before = host.up.bytes, w = inside(guest).world as unknown as { wire: { tell(f: (w: any) => void): void } }
    for (let i = 0; i < 100; i++) { w.wire.tell((x) => x.u8(1)); await t.run(100) }
    const size = JSON.stringify((inside(host).world as unknown as { game: { save(): unknown } }).game.save()).length
    expect(host.up.bytes - before).toBeLessThan(size * 6)
    await t.run(12_000); alike(all, 20); for (const c of all) expect(inside(c).world.off).toBe(0)
    expect(t.errors()).toEqual([]); t.close()
  }, 60_000)

  test('what a changed browser sends does no harm', async () => {
    const t = await table(GAME, { seed: 9, wire: { ping: 60 } }), all = await t.match(2)
    await t.run(3000)
    const w = inside(all[1]!).world as unknown as { wire: { tell(f: (w: any) => void, to?: number): void }; order(n: string, d?: unknown): void }
    for (const f of [(x: any) => x.u8(0).word('constructor').value(3), (x: any) => x.u8(0).word('send').value({ a: [1, 2, 'x'] }), (x: any) => x.u8(0).word('send').value(null), (x: any) => x.u8(3).u32(600).u32(7), (x: any) => x.u8(4).u32(1).u8(0).u8(1).u16(3).raw(new Uint8Array([99, 98, 97])), (x: any) => x.u8(2), (x: any) => x.u8(77)]) { w.wire.tell(f); await t.run(300) }
    expect(() => w.order('nothing')).toThrow('no order')
    await t.run(20_000); alike(all, 18)
    for (const c of all) expect(inside(c).world.off).toBe(0)
    expect(t.errors()).toEqual([]); t.close()
  }, 60_000)
})
