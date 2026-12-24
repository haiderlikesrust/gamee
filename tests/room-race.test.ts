import { describe, expect, test } from 'vitest'
import { LIMITS, TIMES } from '../src/lib/rooms'
import { table, type Chair } from './room-kit'

// The racer with others: the real game, the real engine and the real rooms program, each player with his own window and
// his own connection.

const LINES = [50, 150, 300].flatMap((ping) => [0, 0.03].map((loss) => ({ ping, loss })))
/** Where a kart stands on this screen, or null when nobody drives it. */
const at = (c: Chair, n: number) => { const s = c.room.seats.find((x) => x.n === n); return s?.player && !s.gone ? s.player : null }
/** How far a kart has come, in metres of road. */
const metres = (c: Chair, n: number) => (at(c, n) as unknown as { total: number } | null)?.total ?? null
const middle = (l: number[]) => l.toSorted((a, b) => a - b)[Math.floor(l.length / 2)]!

/** The same kart on two screens, for every seat: metres between them. */
function apart(a: Chair, b: Chair) {
  const out: number[] = []
  for (let n = 0; n < 8; n++) { const x = at(a, n), y = at(b, n); if (x && y && !(x as any).falling && !(y as any).falling) out.push(x.position.distanceTo(y.position)) }
  return out
}

describe.each(LINES)('a race at $ping ms with $loss lost', ({ ping, loss }) => {
  test('starts alike, stays alike, and everybody agrees on the places', async () => {
    const t = await table('racer', { seed: ping + loss * 1000, wire: { ping, loss }, dials: { laps: 1 } }), all = await t.match(3), [a, b] = all as [Chair, Chair, Chair]
    for (const c of all) c.prove()
    await t.run(300)
    expect(new Set(all.map((c) => c.proofs[0]!.begun)).size).toBe(1)
    expect(all.map((c) => c.room.seats.length)).toEqual([8, 8, 8])
    expect(new Set(all.map((c) => c.room.seats.map((s) => s.name).join())).size).toBe(1)
    const far: number[] = []
    while (!all.some((c) => c.overs.length)) {
      await t.run(5000)
      if (all.some((c) => c.overs.length)) break
      far.push(...apart(a, b), ...apart(b, all[2]!))
      for (let n = 0; n < 8; n++) { const m = all.map((c) => metres(c, n)!); expect(Math.max(...m) - Math.min(...m), `seat ${n} at ${a.ctx.time.now}`).toBeLessThan(25) }
      expect(a.ctx.time.now).toBeLessThan(200)
    }
    // Half of all karts are within a metre and a half on two screens, at 33 metres a second.
    expect(middle(far)).toBeLessThan(ping < 300 ? 1.5 : 3)
    await t.run(TIMES.results)
    expect(all.map((c) => c.overs.map((o) => o.why))).toEqual([['done'], ['done'], ['done']])
    const says = all.map((c) => c.results[0]!.says!)
    expect(says[1]).toEqual(says[0]); expect(says[2]).toEqual(says[0])
    expect(says[0]!.filter((p) => p > 0).toSorted()).toEqual([1, 2, 3])
    // Everybody reads the same list: names, places and times, also of the one who ended it.
    const lists = all.map((c) => c.page!.text('.cg-room .cg-folk').replace(' (you)', ''))
    expect(lists[1]).toBe(lists[0]); expect(lists[2]).toBe(lists[0])
    // The time is what counts in a race, so it is what stands there.
    expect(lists[0]!.match(/\d:\d\d\.\d/g)).toHaveLength(3)
    // What the program tells the site is the same.
    const { receipt } = t.bench.ask(a.asks[0]!.match)!
    expect(receipt!.seats.map((s) => s.says)).toEqual(says)
    // The next one begins on its own.
    expect(await t.until(() => all.every((c) => c.info!.match === 2 && c.room.playing && c.room.clock() > 2), 40_000)).toBe(true)
    for (const c of all) c.prove()
    await t.run(300)
    expect(new Set(all.map((c) => c.proofs.at(-1)!.begun)).size).toBe(1)
    expect(all[0]!.proofs.at(-1)!.begun).not.toBe(all[0]!.proofs[0]!.begun)
    // Nothing was thrown away because it was too much, and nobody comes near the limits.
    for (const c of all) { expect(c.proofs.at(-1)!.refused).toBe(0); expect(c.up.most).toBeLessThan(LIMITS.rate[c.host ? 'host' : 'person'] * 0.9) }
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)
})

describe('people come and go in a race', () => {
  test('the host leaves: the race goes on, and somebody else drives his kart and the computers', async () => {
    const t = await table('racer', { seed: 11, wire: { ping: 150, loss: 0.01 }, dials: { laps: 2 } }), all = await t.match(3)
    await t.run(12_000)
    const host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host)
    const before = rest.map((c) => Array.from({ length: 8 }, (_, n) => metres(c, n)!))
    host.leave()
    await t.run(6000)
    expect(rest.filter((c) => c.host)).toHaveLength(1)
    rest.forEach((c, i) => { for (let n = 0; n < 8; n++) expect(metres(c, n)! - before[i]![n]!, `seat ${n}`).toBeGreaterThan(40) })
    expect(rest.every((c) => c.room.seats.find((s) => s.n === host.seat)!.bot)).toBe(true)
    expect(middle(apart(rest[0]!, rest[1]!))).toBeLessThan(2)
    expect(await t.until(() => rest.every((c) => c.overs.length > 0), 120_000)).toBe(true)
    await t.run(1000)
    expect(rest[0]!.results[0]!.says).toEqual(rest[1]!.results[0]!.says)
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('somebody who comes 15 s late takes over a computer at its place, and has the same race', async () => {
    const t = await table('racer', { seed: 12, wire: { ping: 50 }, dials: { laps: 3 } }), all = await t.match(2)
    await t.run(15_000)
    const late = await t.sit()
    expect(await t.until(() => late.room.playing && late.info!.people.find((p) => p.seat === late.seat)?.state === 'playing', 8000)).toBe(true)
    await t.run(3000)
    expect(late.seat).toBe(2)
    expect(all.every((c) => c.room.seats.find((s) => s.n === 2)!.there)).toBe(true)
    // He did not start behind everybody: he drives where the computer was.
    expect(metres(late, 2)!).toBeGreaterThan(200)
    expect(Math.abs(metres(late, 2)! - metres(all[0]!, 2)!)).toBeLessThan(25)
    expect(middle(apart(late, all[0]!))).toBeLessThan(2)
    expect(late.ctx.time.now).toBeCloseTo(all[0]!.ctx.time.now, 0)
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('a cable that is pulled for eight seconds costs nobody the race', async () => {
    const t = await table('racer', { seed: 13, wire: { ping: 50 }, dials: { laps: 2 } }), [a, b] = await t.match(2) as [Chair, Chair]
    await t.run(8000)
    b.cut(8000, 3000)
    await t.run(12_000)
    expect(b.connected).toBe(true)
    expect(b.room.playing).toBe(true)
    await t.run(3000)
    expect(middle(apart(a, b))).toBeLessThan(2)
    expect(await t.until(() => [a, b].every((c) => c.overs.length > 0), 120_000)).toBe(true)
    await t.run(1000)
    expect(a.results[0]!.says).toEqual(b.results[0]!.says)
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('eight people fit, and nobody is left without a kart', async () => {
    const t = await table('racer', { seed: 14, wire: { ping: 80, loss: 0.01 }, dials: { laps: 1 } }), all = await t.match(8)
    await t.run(15_000)
    expect(new Set(all.map((c) => c.seat)).size).toBe(8)
    expect(all.every((c) => c.room.seats.every((s) => !s.bot))).toBe(true)
    expect(middle(apart(all[0]!, all[7]!))).toBeLessThan(1.5)
    for (const c of all) expect(c.up.most).toBeLessThan(LIMITS.rate.person * 0.9)
    expect(await t.until(() => all.every((c) => c.results.length > 0), 120_000)).toBe(true)
    expect(new Set(all.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
    expect(t.errors()).toEqual([])
    t.close()
  }, 90_000)
})
