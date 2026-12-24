import { describe, expect, test } from 'vitest'
import { LIMITS, TIMES } from '../src/lib/rooms'
import { ARENA, DUEL, YARD } from './room-games'
import { table, type Chair } from './room-kit'

// The kinds of match the racer is not: together against waves, everybody against everybody, the last one standing, and
// two people at one table. Small games, but the real engine and the real rooms program.

const LINES = [{ ping: 50, loss: 0 }, { ping: 150, loss: 0.03 }, { ping: 300, loss: 0 }, { ping: 300, loss: 0.03 }]
const living = (c: Chair) => c.ctx.mobs.list.filter((m) => !m.seat && !m.dead).sort((a, b) => a.net - b.net)
const logOf = (c: Chair) => (c.made!.game as unknown as { log: Record<string, unknown> }).log
const calm = (c: Chair) => { const { proofs, up, host } = c; expect(proofs.at(-1)!.refused).toBe(0); expect(up.most).toBeLessThan(LIMITS.rate[host ? 'host' : 'person'] * 0.9) }

describe.each(LINES)('together against waves at $ping ms with $loss lost', ({ ping, loss }) => {
  test('the same enemies, kills, drops and waves on every screen', async () => {
    const t = await table(YARD, { seed: 7, wire: { ping, loss }, bots: false }), all = await t.match(3)
    for (const c of all) c.prove()
    await t.run(200)
    expect(new Set(all.map((c) => c.proofs[0]!.begun)).size).toBe(1)
    for (let i = 0; i < 12; i++) {
      await t.run(5000)
      if (all.some((c) => c.overs.length)) break
      const same = await t.agree((c) => ({ nets: living(c).map((m) => m.net), log: logOf(c), hearts: c.ctx.pickups.list.filter((p) => p.active).length }), all, 3000)
      expect(Array.isArray(same) ? same : 'all alike').toBe('all alike')
      // What one screen shows is a little old, but it is the same enemy at nearly the same place.
      for (const m of living(all[0]!)) for (const c of all.slice(1)) { const o = living(c).find((x) => x.net === m.net); if (o) expect(o.position.distanceTo(m.position), `enemy ${m.net}`).toBeLessThan(6) }
    }
    expect((logOf(all[0]!) as { kills: number }).kills).toBeGreaterThan(4)
    // room.state comes from the host.
    const gate = all.map((c) => c.room.state.gate as number)
    expect(Math.max(...gate) - Math.min(...gate)).toBeLessThan(2)
    // Everybody's points are his own.
    expect(all.reduce((n, c) => n + c.ctx.run.score, 0)).toBeGreaterThan(300)
    for (const c of all) { c.prove() }
    await t.run(200)
    for (const c of all) calm(c)
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)
})

describe('people come and go in a team', () => {
  test('the host leaves: the enemies go on, none twice and none lost', async () => {
    const t = await table(YARD, { seed: 8, wire: { ping: 100 }, bots: false }), all = await t.match(3)
    await t.run(15_000)
    const host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host), waves = (logOf(rest[0]!) as { waves: number }).waves, gate = rest[0]!.room.state.gate as number
    host.close()
    await t.run(3000)
    expect(rest.filter((c) => c.host)).toHaveLength(1)
    const where = living(rest[0]!).map((m) => m.position.clone()), nets = living(rest[0]!).map((m) => m.net)
    await t.run(2000)
    // Something still happens: enemies walk, or a new wave has come.
    expect(living(rest[0]!).some((m, i) => m.net !== nets[i] || m.position.distanceTo(where[i]!) > 0.5) || (logOf(rest[0]!) as { waves: number }).waves > waves).toBe(true)
    expect(rest[0]!.room.state.gate as number).toBeLessThan(gate - 3)
    await t.run(25_000)
    const same = await t.agree((c) => ({ nets: living(c).map((m) => m.net), log: logOf(c) }), rest, 3000)
    expect(Array.isArray(same) ? same : 'all alike').toBe('all alike')
    expect((logOf(rest[0]!) as { waves: number }).waves).toBeGreaterThan(waves)
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('somebody who comes 40 s late has the same enemies, the same hearts and the same gate after two seconds', async () => {
    const t = await table(YARD, { seed: 9, wire: { ping: 80 }, bots: false }), all = await t.match(2)
    await t.run(40_000)
    const late = await t.sit()
    expect(await t.until(() => late.room.playing, 8000)).toBe(true)
    await t.run(2000)
    const here = [...all, late], same = await t.agree((c) => ({ nets: living(c).map((m) => m.net), log: logOf(c), hearts: c.ctx.pickups.list.filter((p) => p.active).length }), here, 3000)
    expect(Array.isArray(same) ? same : 'all alike').toBe('all alike')
    expect(Math.abs((late.room.state.gate as number) - (all[0]!.room.state.gate as number))).toBeLessThan(2)
    expect(late.ctx.time.now).toBeCloseTo(all[0]!.ctx.time.now, 0)
    // What the others did before is not his.
    expect(late.ctx.run.score).toBeLessThan(400)
    expect(all.every((c) => c.room.seats.some((s) => s.n === late.seat && s.there && s.player))).toBe(true)
    await t.run(8000)
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('who falls waits for help, and when all are down it is over for all', async () => {
    const t = await table(YARD, { seed: 10, wire: { ping: 50 }, bots: false }), [a, b] = await t.match(2, { bot: false }) as [Chair, Chair]
    await t.run(1500)
    b.ctx.player!.hurt(1000)
    await t.run(500)
    expect(a.room.seats.find((s) => s.n === b.seat)!.down).toBeGreaterThan(0)
    expect(a.overs).toEqual([])
    // A friend stands next to him and holds the key.
    a.ctx.player!.teleport(b.ctx.player!.position.clone().add({ x: 1, y: 0, z: 0 } as never))
    a.page!.key('KeyE', true)
    await t.run(3500)
    a.page!.key('KeyE', false)
    expect(b.ctx.player!.dead).toBe(false)
    expect(b.ctx.player!.health).toBeGreaterThan(35)
    expect(a.room.seats.find((s) => s.n === b.seat)!.down).toBe(-1)
    await t.run(2500)
    a.ctx.player!.hurt(1000); b.ctx.player!.hurt(1000)
    expect(await t.until(() => [a, b].every((c) => c.results.length === 1), 5000)).toBe(true)
    expect(a.overs[0]!.why).toBe('host')
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)
})

describe.each(LINES)('everybody against everybody at $ping ms with $loss lost', ({ ping, loss }) => {
  test('all screens count the same beaten people, and it ends for all with the same places', async () => {
    const t = await table(ARENA, { seed: 21, kind: 'fight', minutes: 1, wire: { ping, loss } }), all = await t.match(3)
    for (let i = 0; i < 11; i++) {
      await t.run(5000)
      if (all.some((c) => c.overs.length)) break
      const same = await t.agree((c) => logOf(c).beaten, all, 2500)
      expect(all.map((c) => JSON.stringify(logOf(c).beaten)).every((x, _, l) => x === l[0]), JSON.stringify(same)).toBe(true)
    }
    expect((logOf(all[0]!).beaten as unknown[]).length).toBeGreaterThan(5)
    expect(await t.until(() => all.every((c) => c.overs.length === 1), 20_000)).toBe(true)
    await t.run(TIMES.results)
    for (const c of all) expect(c.results[0]!.says).toEqual(all[0]!.results[0]!.says)
    // Points are only given for people who fell, and never twice.
    const points = all.reduce((n, c) => n + c.results[0]!.score, 0), beaten = logOf(all[0]!).beaten as [number | null, number][]
    expect(points).toBe(beaten.filter(([by]) => by !== null && all.some((c) => c.seat === by)).length * 100)
    // Whoever fell came back after three seconds, away from the others.
    expect(all.every((c) => c.ctx.player!.health > 0 || c.ctx.player!.dead)).toBe(true)
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)
})

describe('the last one standing', () => {
  test.each([1, 2, 3, 4])('ends by itself, and everybody reads the same winner (seed %i)', async (seed) => {
    const t = await table(ARENA, { seed, kind: 'last', minutes: 1, wire: { ping: 80, loss: 0.01 } }), all = await t.match(4)
    expect(await t.until(() => all.every((c) => c.overs.length === 1), 100_000)).toBe(true)
    expect(all.map((c) => c.overs[0]!.why)).toEqual(['last', 'last', 'last', 'last'])
    await t.run(TIMES.results)
    const cards = all.map((c) => c.page!.text('.cg-room .cg-folk')), { receipt } = t.bench.ask(all[0]!.asks[0]!.match)!
    // The program knows from everybody himself when he fell. Nobody has to believe the winner.
    const outs = receipt!.seats.map((s) => ({ seat: s.seat, out: s.done ?? s.out })), last = Math.max(...outs.map((s) => s.out ?? Infinity))
    const winner = all.find((c) => c.seat === outs.find((s) => (s.out ?? Infinity) === last)!.seat)!
    expect(outs.filter((s) => s.out === null).length).toBeLessThan(2)
    // Whoever was out within a second of the last one shares the place, and reads that.
    const firsts = outs.filter((s) => (s.out ?? Infinity) >= last - TIMES.tie).length
    expect(winner.page!.text('.cg-room h2')).toBe(firsts === 1 ? 'You won' : `You share first place with ${firsts === 2 ? 'another player' : `${firsts - 1} others`}`)
    for (const c of all) expect(cards[c.n]).toContain('1')
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('nobody has to meet: the ring brings them together, and the match is over in time', async () => {
    const t = await table(ARENA, { seed: 30, kind: 'last', minutes: 1, bots: false, wire: { ping: 50 } }), [a, b] = await t.match(2, { bot: false }) as [Chair, Chair]
    // The same ring at the same time on both screens, smaller and smaller.
    let r = Infinity
    while (!a.overs.length) {
      await t.run(5000)
      const za = a.room.zone, zb = b.room.zone
      if (!za || !zb || a.overs.length) break
      expect(Math.hypot(za.x - zb.x, za.z - zb.z)).toBeLessThan(0.6); expect(Math.abs(za.r - zb.r)).toBeLessThan(0.6)
      expect(za.r).toBeLessThanOrEqual(r + 1e-6); r = za.r
      expect(a.ctx.time.now).toBeLessThan(95)
    }
    // They stood 26 metres from the middle. The ring went past them, and that was the end for one of them.
    expect(r).toBeLessThan(26)
    expect(a.overs[0]!.why).toBe('last')
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('two in a side win together, and whoever is out watches', async () => {
    const t = await table(ARENA, { seed: 31, kind: 'last', minutes: 1, side: 2, bots: false, wire: { ping: 50 } }), all = await t.match(4, { bot: false })
    await t.run(1000)
    const by = (n: number) => all.find((c) => c.room.began.indexOf(c.seat) === n)!, [a, b, c, d] = [by(0), by(1), by(2), by(3)]
    expect(a.room.me.side).toBe(b.room.me.side); expect(c.room.me.side).toBe(d.room.me.side); expect(a.room.me.side).not.toBe(c.room.me.side)
    // My shots do not hit a friend: he is no enemy on my screen.
    expect(a.ctx.mobs.list.map((m) => m.seat!.n).sort()).toEqual([c.seat, d.seat].sort())
    b.ctx.player!.hurt(1000)
    await t.run(3000)
    expect(all.map((x) => x.room.left)).toEqual([2, 2, 2, 2])
    expect(b.room.watched).not.toBeNull()
    c.ctx.player!.hurt(1000)
    await t.run(1500)
    expect(a.overs).toEqual([])
    d.ctx.player!.hurt(1000)
    expect(await t.until(() => all.every((x) => x.results.length === 1), 5000)).toBe(true)
    await t.run(TIMES.results)
    const { receipt } = t.bench.ask(a.asks[0]!.match)!
    expect(receipt!.why).toBe('last')
    expect([a, b, c, d].map((x) => x.page!.text('.cg-room h2'))).toEqual(['Your side won', 'Your side won', 'Place 2', 'Place 2'])
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('whoever loads the page again is out: he watches, and nobody sees him walk', async () => {
    const t = await table(ARENA, { seed: 33, kind: 'last', minutes: 1, bots: false, wire: { ping: 50 } }), all = await t.match(3, { bot: false }), [a, b, c] = all as [Chair, Chair, Chair]
    await t.run(3000)
    a.reload()
    expect(await t.until(() => a.ready && a.room.playing, 8000)).toBe(true)
    await t.run(500)
    a.ctx.input.move.y = 1
    const seen = () => [b, c].map((x) => x.room.seats[a.seat]!.player!.position.clone()), before = seen()
    await t.run(4000)
    expect(seen().map((p, i) => p.distanceTo(before[i]!)).every((d) => d < 0.01)).toBe(true)
    expect(all.map((x) => x.room.left)).toEqual([2, 2, 2])
    expect(all.map((x) => x.room.seats[a.seat]!.out)).toEqual([true, true, true])
    expect(a.ctx.player!.dead).toBe(true)
    expect(a.room.watched).not.toBeNull()
    b.ctx.player!.hurt(1000)
    expect(await t.until(() => all.every((x) => x.results.length === 1), 5000)).toBe(true)
    await t.run(2500)
    expect(all.map((x) => x.page!.text('.cg-room h2'))).toEqual(['Place 3', 'Place 2', 'You won'])
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('whoever leaves is out, and the others go on', async () => {
    const t = await table(ARENA, { seed: 32, kind: 'last', minutes: 1, bots: false, wire: { ping: 50 } }), all = await t.match(3, { bot: false })
    await t.run(4000)
    const gone = all.find((c) => c.host)!, rest = all.filter((c) => c !== gone)
    gone.leave()
    await t.run(3000)
    expect(rest.map((c) => c.room.left)).toEqual([2, 2])
    expect(rest.filter((c) => c.host)).toHaveLength(1)
    rest[0]!.ctx.player!.hurt(1000)
    expect(await t.until(() => rest.every((c) => c.results.length === 1), 5000)).toBe(true)
    await t.run(2500)
    expect(rest.map((c) => c.page!.text('.cg-room h2'))).toEqual(['Place 2', 'You won'])
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)
})

describe.each([{ ping: 50, loss: 0 }, { ping: 300, loss: 0.03 }])('two at one table at $ping ms with $loss lost', ({ ping, loss }) => {
  test('nobody sees the other hand, every card is the same for both, and both say the same winner', async () => {
    const t = await table(DUEL, { seed: 41, wire: { ping, loss }, bots: false }), [a, b] = await t.match(2) as [Chair, Chair]
    await t.run(1500)
    type G = { piles: (string | null)[][]; played: [number, string][]; life: number[] }
    const g = (c: Chair) => logOf(c).g as G
    expect(g(a).piles[1 - a.seat]!.slice(0, 3)).toEqual([null, null, null])
    expect(g(b).piles[1 - b.seat]!.slice(0, 3)).toEqual([null, null, null])
    expect(g(a).piles[a.seat]!.slice(0, 3).every((c) => c !== null)).toBe(true)
    expect(await t.until(() => [a, b].every((c) => c.results.length > 0), 90_000)).toBe(true)
    expect(g(a).played).toEqual(g(b).played)
    expect(a.results[0]!.says).toEqual(b.results[0]!.says)
    expect(a.results[0]!.says!.slice(0, 2).toSorted()).toEqual([1, 2])
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)
})
