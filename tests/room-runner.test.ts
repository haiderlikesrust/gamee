import { describe, expect, test } from 'vitest'
import { LIMITS } from '../src/lib/rooms'
import { table, type Chair } from './room-kit'

// The climb with others: the real game, the real engine and the real rooms program, each player with his own window and his
// own connection. Everybody lays the islands on his own screen, so they have to be the same ones everywhere.

const at = (c: Chair, n: number) => { const s = c.room.seats.find((x) => x.n === n); return s?.player && !s.gone && !s.out ? s.player : null }
const far = (c: Chair, n: number) => at(c, n)?.position.z ?? null
const middle = (l: number[]) => l.toSorted((a, b) => a - b)[Math.floor(l.length / 2)] ?? 0
/** The same person on two screens, for every seat: metres between them. */
const apart = (a: Chair, b: Chair) => a.room.seats.flatMap((s) => { const x = at(a, s.n), y = at(b, s.n); return x && y ? [x.position.distanceTo(y.position)] : [] })
const end = (c: Chair) => (c.page!.text('.cg-room .cg-folk'))

describe('a race over the islands', () => {
  test.each([[50, 0], [150, 0.03]])('at %i ms with %f lost everybody has the same islands and the same places', async (ping, loss) => {
    const t = await table('runner', { seed: ping, kind: 'race', wire: { ping, loss } }), all = await t.match(3), [a, b, c] = all as [Chair, Chair, Chair]
    for (const x of all) x.prove()
    await t.run(300)
    expect(new Set(all.map((x) => x.proofs[0]!.begun)).size).toBe(1)
    // Computers fill up to six, and all begin side by side on the home island.
    expect(all.map((x) => x.room.seats.length)).toEqual([6, 6, 6])
    for (const s of a.room.seats) { const p = at(a, s.n)!.position; expect(Math.hypot(p.x, p.z)).toBeLessThan(7) }
    const off: number[] = [], from = a.room.seats.filter((s) => s.bot).map((s) => s.n)
    while (!all.some((x) => x.overs.length)) {
      await t.run(3000)
      if (all.some((x) => x.overs.length)) break
      off.push(...apart(a, b), ...apart(b, c))
      expect(a.ctx.time.now).toBeLessThan(200)
    }
    expect(middle(off)).toBeLessThan(ping < 100 ? 2 : 3.5)
    // Computers get along as well, and none of them hangs somewhere.
    for (const n of from) expect(far(a, n)!, `computer ${n}`).toBeGreaterThan(200)
    await t.run(1500)
    expect(all.map((x) => x.overs.map((o) => o.why))).toEqual([['done'], ['done'], ['done']])
    const says = all.map((x) => x.results[0]!.says!)
    expect(says[1]).toEqual(says[0]); expect(says[2]).toEqual(says[0])
    expect(says[0]!.slice(0, 3).every((p) => p >= 1 && p <= 3)).toBe(true)
    expect(end(a).match(/\d:\d\d\.\d/g)!.length).toBeGreaterThanOrEqual(3)
    for (const x of all) { expect(x.proofs.at(-1)!.refused).toBe(0); expect(x.up.most).toBeLessThan(LIMITS.rate[x.host ? 'host' : 'person'] * 0.9) }
    // The next one is another course.
    expect(await t.until(() => all.every((x) => x.info!.match === 2 && x.room.playing && x.room.clock() > 1), 40_000)).toBe(true)
    for (const x of all) x.prove()
    await t.run(300)
    expect(new Set(all.map((x) => x.proofs.at(-1)!.begun)).size).toBe(1)
    expect(a.proofs.at(-1)!.begun).not.toBe(a.proofs[0]!.begun)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('nobody is out in a race: somebody who only falls is still in it, and the race ends for him too', async () => {
    const t = await table('runner', { seed: 3, kind: 'race' }), [a, b] = await t.match(2) as [Chair, Chair]
    let falls = 0
    while (!a.overs.length && a.ctx.time.now < 200) {
      await t.run(4000)
      // He is thrown into the air beside the islands again and again.
      if (b.room.playing && !b.ctx.player!.dead) { b.ctx.player!.position.x += 30; falls++ }
      expect(b.ctx.player!.dead).toBe(false)
    }
    expect(falls).toBeGreaterThan(8)
    // The other one is through the gate, and he has had his 45 seconds more.
    expect(a.overs[0]!.why).toBe('time')
    await t.run(1000)
    expect(a.results[0]!.says!.slice(0, 2)).toEqual([1, 2])
    expect(b.results[0]!.says).toEqual(a.results[0]!.says)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('the way that is left is right from the start and only gets shorter', async () => {
    const t = await table('runner', { seed: 11, kind: 'race' }), [a] = await t.match(2) as [Chair, Chair], left = () => Number(/(\d+) m/.exec(a.page!.text('.cg-wave'))?.[1] ?? NaN)
    await t.run(300)
    let was = left()
    expect(was).toBeGreaterThan(380)
    while (!a.overs.length && was > 15) { await t.run(1000); const now = left(); expect(now).toBeLessThan(was + 12); was = now }
    expect(was).toBeLessThanOrEqual(15)
    t.close()
  }, 60_000)

  test('nobody is believed about himself: whoever says that he has arrived without coming along the way is not first', async () => {
    const t = await table('runner', { seed: 12, kind: 'race' }), [a, b, c] = await t.match(3) as [Chair, Chair, Chair]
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
    const t = await table('runner', { seed: 4, kind: 'race', wire: { ping: 120, loss: 0.01 } }), all = await t.match(3)
    await t.run(15_000)
    const host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host), bots = rest[0]!.room.seats.filter((s) => s.bot).map((s) => s.n), before = bots.map((n) => far(rest[0]!, n)!), his = far(rest[0]!, host.seat)!
    host.leave()
    await t.run(2500)
    bots.forEach((n, i) => { expect(far(rest[0]!, n)!, `computer ${n}`).toBeGreaterThan(before[i]! - 25); expect(far(rest[0]!, n)!).toBeLessThan(before[i]! + 45) })
    await t.run(12_000)
    // A computer goes on for him, from where he was.
    expect(rest.every((c) => c.room.seats.find((s) => s.n === host.seat)!.bot)).toBe(true)
    for (const n of [...bots, host.seat]) expect(far(rest[0]!, n)!, `computer ${n}`).toBeGreaterThan((n === host.seat ? his : before[bots.indexOf(n)]!) + 15)
    expect(middle(apart(rest[0]!, rest[1]!))).toBeLessThan(4)
    expect(await t.until(() => rest.every((c) => c.results.length > 0), 150_000)).toBe(true)
    expect(rest[0]!.results[0]!.says).toEqual(rest[1]!.results[0]!.says)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('somebody who comes late goes on where the computer was that played for him', async () => {
    const t = await table('runner', { seed: 5, kind: 'race', wire: { ping: 60 } }), all = await t.match(2)
    await t.run(24_000)
    const late = await t.sit()
    expect(await t.until(() => late.room.playing && late.info!.people.find((p) => p.seat === late.seat)?.state === 'playing', 8000)).toBe(true)
    await t.run(2500)
    expect(far(late, late.seat)!).toBeGreaterThan(50)
    expect(Math.abs(far(late, late.seat)! - far(all[0]!, late.seat)!)).toBeLessThan(8)
    expect(late.ctx.player!.grounded || late.ctx.player!.position.y > 2).toBe(true)
    const was = far(late, late.seat)!
    await t.run(15_000)
    // The islands before him are there, or he could not get on.
    expect(far(late, late.seat)!).toBeGreaterThan(was + 40)
    expect(middle(apart(late, all[0]!))).toBeLessThan(2.5)
    expect(await t.until(() => all.every((c) => c.results.length > 0), 150_000)).toBe(true)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)
})

describe('the last one above the storm', () => {
  test('it has the same height for all, somebody who is out sees the others, and it ends', async () => {
    const t = await table('runner', { seed: 6, kind: 'last' }), all = await t.match(3), [a, b, c] = all as [Chair, Chair, Chair]
    await t.run(8000)
    // One gives up: he watches from now on, and the islands follow those he watches.
    b.ctx.player!.hurt(1000, { always: true })
    await t.run(20_000)
    expect(b.ctx.player!.dead).toBe(true)
    expect(a.room.seats.find((s) => s.n === b.seat)!.out).toBe(true)
    const seen = b.room.watched!
    expect(seen).toBeTruthy()
    expect(b.ctx.camera.position.distanceTo(seen.player!.position)).toBeLessThan(12)
    // There is ground under the one he sees.
    await t.run(12_000)
    const p = b.room.watched!.player!.position
    expect(b.ctx.physics.raycast(p.clone().setY(p.y + 2), p.clone().set(0, -1, 0), 40)).toBeTruthy()
    expect(await t.until(() => all.every((x) => x.results.length > 0), 200_000)).toBe(true)
    expect(a.ctx.time.now).toBeLessThan(200)
    // Everybody has said of himself when it was over for him, and that is what the program goes by.
    await t.run(2000)
    const outs = t.bench.ask(a.asks[0]!.match)!.receipt!.seats.map((s) => [s.seat, s.done!] as const), of = (x: Chair) => outs.find(([n]) => n === x.seat)![1]
    expect(of(b)).toBeLessThan(of(a)); expect(of(b)).toBeLessThan(of(c))
    expect(end(b)).toMatch(/3.*\(you\)/)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('a creator who wants two minutes gets about two minutes, however fast his explorer runs', async () => {
    const took: number[] = []
    for (const runSpeed of [6, 10]) {
      const t = await table('runner', { seed: 7, kind: 'last', minutes: 2, dials: { runSpeed } }), all = await t.match(2)
      expect(await t.until(() => all.every((x) => x.overs.length > 0), 260_000)).toBe(true)
      took.push(all[0]!.ctx.time.now)
      expect(all[0]!.overs[0]!.why).toBe('last')
      expect(t.errors()).toEqual([])
      t.close()
    }
    for (const s of took) { expect(s).toBeGreaterThan(50); expect(s).toBeLessThan(165) }
  }, 120_000)
})

describe('the most points', () => {
  test('a fall costs no life, and the points of the computers are the same on every screen', async () => {
    const t = await table('runner', { seed: 8, kind: 'fight', minutes: 1 }), all = await t.match(2), [a, b] = all as [Chair, Chair]
    await t.run(20_000)
    b.ctx.player!.position.x += 40
    await t.run(6000)
    expect(b.ctx.player!.dead).toBe(false); expect(b.ctx.player!.health).toBe(b.ctx.player!.maxHealth)
    expect(await t.until(() => all.every((x) => x.results.length > 0), 90_000)).toBe(true)
    expect(a.ctx.time.now).toBeLessThan(66)
    expect(a.results[0]!.says).toEqual(b.results[0]!.says)
    const bots = (c: Chair) => c.room.seats.filter((s) => s.bot).map((s) => s.score)
    expect(bots(a).length).toBe(4); expect(bots(a).every((x) => x > 50)).toBe(true); expect(bots(b)).toEqual(bots(a))
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)
})
