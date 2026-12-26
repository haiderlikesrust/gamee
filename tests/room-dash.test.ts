import { describe, expect, test } from 'vitest'
import { LIMITS } from '../src/lib/rooms'
import { table, type Chair } from './room-kit'

// The lanes with others: the real game, the real engine and the real rooms program, each player with his own window and his
// own connection. Everybody lays the roofs on his own screen, so they have to be the same ones everywhere.

const at = (c: Chair, n: number) => { const s = c.room.seats.find((x) => x.n === n); return s?.player && !s.gone && !s.out ? s.player : null }
const far = (c: Chair, n: number) => at(c, n)?.position.z ?? null
const middle = (l: number[]) => l.toSorted((a, b) => a - b)[Math.floor(l.length / 2)] ?? 0
/** The same person on two screens, for every seat: metres between them. They run up to 25 m a second. */
const apart = (a: Chair, b: Chair) => a.room.seats.flatMap((s) => { const x = at(a, s.n), y = at(b, s.n); return x && y ? [x.position.distanceTo(y.position)] : [] })
const end = (c: Chair) => c.page!.text('.cg-room .cg-folk')

describe('a race over the roofs', () => {
  test.each([[50, 0], [150, 0.03]])('at %i ms with %f lost everybody has the same roofs and the same places', async (ping, loss) => {
    const t = await table('dash', { seed: ping, kind: 'race', wire: { ping, loss } }), all = await t.match(3), [a, b, c] = all as [Chair, Chair, Chair]
    for (const x of all) x.prove()
    await t.run(300)
    expect(new Set(all.map((x) => x.proofs[0]!.begun)).size).toBe(1)
    // Computers fill up to six, and all begin close together on the first roof, nobody in somebody else.
    expect(all.map((x) => x.room.seats.length)).toEqual([6, 6, 6])
    const starts = a.room.seats.map((s) => at(a, s.n)!.position.clone())
    for (const p of starts) { expect(Math.abs(p.x)).toBeLessThan(4); expect(Math.abs(p.z)).toBeLessThan(9) }
    starts.forEach((p, i) => starts.slice(i + 1).forEach((q) => expect(p.distanceTo(q)).toBeGreaterThan(1)))
    const off: number[] = [], bots = a.room.seats.filter((s) => s.bot).map((s) => s.n)
    while (!all.some((x) => x.overs.length)) {
      await t.run(3000)
      if (all.some((x) => x.overs.length)) break
      off.push(...apart(a, b), ...apart(b, c))
      expect(a.ctx.time.now).toBeLessThan(140)
    }
    expect(middle(off)).toBeLessThan(ping < 100 ? 3 : 6)
    for (const n of bots) expect(far(a, n)!, `computer ${n}`).toBeGreaterThan(900)
    await t.run(1500)
    expect(all.map((x) => x.overs.map((o) => o.why))).toEqual([['done'], ['done'], ['done']])
    const says = all.map((x) => x.results[0]!.says!)
    expect(says[1]).toEqual(says[0]); expect(says[2]).toEqual(says[0])
    expect(end(a).match(/\d:\d\d\.\d/g)!.length).toBeGreaterThanOrEqual(3)
    for (const x of all) { expect(x.proofs.at(-1)!.refused).toBe(0); expect(x.up.most).toBeLessThan(LIMITS.rate[x.host ? 'host' : 'person'] * 0.9) }
    // The next one runs over other roofs.
    expect(await t.until(() => all.every((x) => x.info!.match === 2 && x.room.playing && x.room.clock() > 1), 40_000)).toBe(true)
    for (const x of all) x.prove()
    await t.run(300)
    expect(new Set(all.map((x) => x.proofs.at(-1)!.begun)).size).toBe(1)
    expect(a.proofs.at(-1)!.begun).not.toBe(a.proofs[0]!.begun)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('whoever the drone catches or who falls goes on after a moment, and the race ends for him too', async () => {
    const t = await table('dash', { seed: 3, kind: 'race' }), [a, b] = await t.match(2) as [Chair, Chair], me = b.ctx.player as any
    let held = 0
    while (!a.overs.length && a.ctx.time.now < 200) {
      await t.run(4000)
      // The drone has him again and again.
      if (b.room.playing && !me.home && !me.down) { me.over = 'caught'; me.beaten(); held++; expect(me.down).toBe(true); await t.run(400); expect((a.room.seats.find((s) => s.n === b.seat)!.player as any).pose.raise).toBe(3) }
      expect(me.dead).toBe(false)
    }
    expect(held).toBeGreaterThan(8)
    expect(a.overs[0]!.why).toBe('time')
    await t.run(1000)
    expect(a.results[0]!.says!.slice(0, 2)).toEqual([1, 2])
    expect(b.results[0]!.says).toEqual(a.results[0]!.says)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('the way that is left is right from the start and only gets shorter', async () => {
    const t = await table('dash', { seed: 11, kind: 'race' }), [a] = await t.match(2) as [Chair, Chair], left = () => Number(/(\d+) m/.exec(a.page!.text('.cg-wave'))?.[1] ?? NaN)
    await t.run(300)
    let was = left()
    expect(was).toBeGreaterThan(1000)
    while (!a.overs.length && was > 30) { await t.run(1000); const now = left(); expect(now).toBeLessThan(was + 12); was = now }
    expect(was).toBeLessThanOrEqual(30)
    t.close()
  }, 60_000)

  test('twelve fuses make a runner faster, and only for a moment', async () => {
    const t = await table('dash', { seed: 9, kind: 'race' }), [a] = await t.match(2) as [Chair, Chair], me = a.ctx.player as any
    let most = 0, least = 9
    for (let i = 0; i < 80; i++) { await t.run(250); most = Math.max(most, me.rush); least = Math.min(least, me.rush) }
    expect(most).toBeGreaterThan(1.15); expect(most).toBeLessThan(1.45); expect(least).toBeLessThan(1.06)
    t.close()
  }, 60_000)

  test('nobody is believed about himself: whoever says that he has arrived without coming along the way is not first', async () => {
    const t = await table('dash', { seed: 12, kind: 'race' }), [a, b, c] = await t.match(3) as [Chair, Chair, Chair]
    await t.run(6000)
    // A changed browser: through the goal after six seconds, with a time and points of its own choice.
    const x = b.ctx as any
    x.room.send('home', 5.5, { now: true }); x.run.add(900_000); x.run.end({ time: 5.5 })
    await t.run(1500)
    for (const o of [a, c]) expect(o.page!.text('.cg-toasts')).not.toContain('has finished')
    expect(a.overs).toEqual([])
    expect(await t.until(() => [a, c].every((o) => o.results.length > 0), 150_000)).toBe(true)
    for (const o of [a, c]) { const says = o.results[0]!.says!; expect(says[b.seat]).toBe(3); expect([says[a.seat], says[c.seat]]).toContain(1) }
    t.close()
  }, 120_000)

  test('the one who leads the match leaves: somebody else goes on with the computers where they are', async () => {
    const t = await table('dash', { seed: 4, kind: 'race', wire: { ping: 120, loss: 0.01 } }), all = await t.match(3)
    await t.run(15_000)
    const host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host), bots = rest[0]!.room.seats.filter((s) => s.bot).map((s) => s.n), before = bots.map((n) => far(rest[0]!, n)!), his = far(rest[0]!, host.seat)!
    host.leave()
    await t.run(2500)
    bots.forEach((n, i) => { expect(far(rest[0]!, n)!, `computer ${n}`).toBeGreaterThan(before[i]! - 10); expect(far(rest[0]!, n)!).toBeLessThan(before[i]! + 60) })
    await t.run(12_000)
    // A computer goes on for him, from where he was.
    expect(rest.every((c) => c.room.seats.find((s) => s.n === host.seat)!.bot)).toBe(true)
    for (const n of [...bots, host.seat]) expect(far(rest[0]!, n)!, `computer ${n}`).toBeGreaterThan((n === host.seat ? his : before[bots.indexOf(n)]!) + 100)
    expect(middle(apart(rest[0]!, rest[1]!))).toBeLessThan(6)
    expect(await t.until(() => rest.every((c) => c.results.length > 0), 150_000)).toBe(true)
    expect(rest[0]!.results[0]!.says).toEqual(rest[1]!.results[0]!.says)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('somebody who comes late goes on where the computer was that played for him', async () => {
    const t = await table('dash', { seed: 5, kind: 'race', wire: { ping: 60 } }), all = await t.match(2)
    await t.run(24_000)
    const late = await t.sit()
    expect(await t.until(() => late.room.playing && late.info!.people.find((p) => p.seat === late.seat)?.state === 'playing', 8000)).toBe(true)
    await t.run(2500)
    expect(far(late, late.seat)!).toBeGreaterThan(150)
    expect(Math.abs(far(late, late.seat)! - far(all[0]!, late.seat)!)).toBeLessThan(12)
    const was = far(late, late.seat)!
    await t.run(15_000)
    // The roofs before him are there, or he could not get on.
    expect(far(late, late.seat)!).toBeGreaterThan(was + 180)
    expect(middle(apart(late, all[0]!))).toBeLessThan(4)
    expect(await t.until(() => all.every((c) => c.results.length > 0), 150_000)).toBe(true)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)
})

describe('the last one the drone gets', () => {
  test('somebody who is out sees the others and the roofs below them, and it ends', async () => {
    const t = await table('dash', { seed: 6, kind: 'last' }), all = await t.match(3), [a, b, c] = all as [Chair, Chair, Chair]
    await t.run(8000)
    b.ctx.player!.hurt(1000, { always: true })
    await t.run(20_000)
    expect(b.ctx.player!.dead).toBe(true)
    expect(a.room.seats.find((s) => s.n === b.seat)!.out).toBe(true)
    // The view is with the one he watches, and the course there is laid.
    for (let i = 0; i < 5; i++) {
      await t.run(3000)
      const p = b.room.watched!.player!.position
      expect(Math.abs(b.ctx.camera.position.z - p.z)).toBeLessThan(12)
      expect(b.ctx.camera.position.z).toBeGreaterThan(300)
    }
    expect(await t.until(() => all.every((x) => x.results.length > 0), 200_000)).toBe(true)
    // Without a mistake it takes about 160 seconds, and never goes on for ever.
    expect(a.ctx.time.now).toBeLessThan(185)
    await t.run(2000)
    const outs = t.bench.ask(a.asks[0]!.match)!.receipt!.seats.map((s) => [s.seat, s.done!] as const), of = (x: Chair) => outs.find(([n]) => n === x.seat)![1]
    expect(of(b)).toBeLessThan(of(a)); expect(of(b)).toBeLessThan(of(c))
    expect(end(b)).toMatch(/\(you\)/)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('a creator who wants a minute gets about a minute', async () => {
    const t = await table('dash', { seed: 7, kind: 'last', minutes: 1 }), all = await t.match(2)
    expect(await t.until(() => all.every((x) => x.overs.length > 0), 120_000)).toBe(true)
    expect(all[0]!.overs[0]!.why).toBe('last')
    expect(all[0]!.ctx.time.now).toBeGreaterThan(30); expect(all[0]!.ctx.time.now).toBeLessThan(75)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)
})

describe('the most points', () => {
  test('nobody is out, everybody begins with the same goals, and the computers have the same points everywhere', async () => {
    const t = await table('dash', { seed: 8, kind: 'fight', minutes: 1 }), all = await t.match(2), [a, b] = all as [Chair, Chair], me = b.ctx.player as any
    await t.run(20_000)
    me.over = 'caught'; me.beaten()
    await t.run(6000)
    expect(me.dead).toBe(false); expect(me.down).toBe(false)
    expect(await t.until(() => all.every((x) => x.results.length > 0), 90_000)).toBe(true)
    expect(a.ctx.time.now).toBeLessThan(66)
    expect(a.results[0]!.says).toEqual(b.results[0]!.says)
    const bots = (c: Chair) => c.room.seats.filter((s) => s.bot).map((s) => s.score)
    expect(bots(a).length).toBe(4); expect(bots(a).every((x) => x > 500)).toBe(true); expect(bots(b)).toEqual(bots(a))
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)
})
