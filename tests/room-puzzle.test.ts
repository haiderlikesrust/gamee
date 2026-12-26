import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { KNOWN, settle } from '../src/lib/match'
import { table, type Chair } from './room-kit'

// The gem table with others, on the real rooms program with bad connections. What matters: all have the same trays, all
// count the same points for everybody, and nobody can say that he has more than his swaps have brought.

/** The board on which every screen counts, without pictures. */
interface Played { k: number; n: number; now: { tray: number }; grid: { gem: ({ kind: string; shape: number } | null)[]; ice: number[]; columns: { next(): number }[]; moves(): [number, number][] }; play(a: number, b: number, t: number): object | null }
const BOARD = '../games/templates/puzzle/board.js'
const sheet = JSON.parse(readFileSync(path.join(import.meta.dirname, '../games/templates/puzzle/manifest.json'), 'utf8')) as { params: Record<string, unknown> }
/** A chain that still falls on the own screen, and the order it fills. The others have counted it already. */
const LAST = 10_000
const scores = (c: Chair) => Object.fromEntries(c.ctx.room.seats.map((s) => [s.n, s.score]))
const gameOf = (c: Chair) => (c.made!.inside as { game: { match: { place: number; scores: { rows: { n: number }[]; line(n: number): { shown: number } } } } }).game
const of = (c: Chair, seat: number) => c.ctx.room.seats.find((s) => s.n === seat)?.score ?? -1
/** Everybody has the same picture of the whole table, as soon as what is on its way has arrived. */
const same = async (t: Awaited<ReturnType<typeof table>>, all: Chair[]) => { const said = await t.agree(scores, all, 4000); expect(Array.isArray(said), JSON.stringify(said)).toBe(false); return said as Record<number, number> }

test.each([[50, 0], [150, 0.01], [300, 0.03]])('three people and a computer at %i ms: everybody counts the same for everybody', async (ping, loss) => {
  const t = await table('puzzle', { seed: 7, minutes: 1, wire: { ping, loss } }), all = await t.match(3)
  await t.run(40_000)
  const said = await same(t, all)
  expect(Object.keys(said)).toHaveLength(4)
  // The test player swaps the same on the same tray, so all three have the same stones after it as well.
  expect(said[0]).toBeGreaterThan(5000); expect(said[1]).toBe(said[0]); expect(said[2]).toBe(said[0]); expect(said[3]).toBeGreaterThan(500)
  for (const c of all) c.prove()
  await t.run(400)
  expect(new Set(all.map((c) => c.proofs.at(-1)!.begun)).size).toBe(1); expect(all.every((c) => c.proofs.at(-1)!.refused === 0)).toBe(true)
  expect(await t.until(() => all.every((c) => c.results.length > 0), 60_000)).toBe(true)
  // All vote for the same places, and the points on the own screen are the counted ones.
  const [first] = all[0]!.results
  for (const c of all) { expect(c.results[0]!.says).toEqual(first!.says); expect(c.results[0]!.score).toBe(of(c, c.seat)) }
  // The papers behind the table of the places say the same as it does.
  await t.run(4000)
  for (const c of all) { const { scores: paper, place } = gameOf(c).match; expect(Object.fromEntries(paper.rows.map((r) => [r.n, paper.line(r.n).shown]))).toEqual(scores(c)); expect(place).toBe(c.results[0]!.says![c.seat]) }
  expect(all[0]!.overs[0]!.why).toMatch(/time|host/)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('twenty times with other dice: eight people who all play differently get the same trays and the same stones after them', async () => {
  const { Board } = await import(BOARD) as { Board: new (seed: number, params: Record<string, unknown>) => Played }
  const { params } = sheet, first = new Set<string>()
  for (let game = 0; game < 20; game++) {
    const seed = 1 + game * 7_654_321, trays: string[] = [], came = new Map<string, number>()
    let drawn = 0, twice = 0
    for (let who = 0; who < 8; who++) {
      let s = seed + who * 977 + 1
      const luck = (n: number) => { s = (s * 16807) % 2147483647; return s % n }, b = new Board(seed, params)
      for (let t = 1, seen: unknown = null; b.k < 90; t += 9) {
        if (b.grid !== seen) {
          seen = b.grid
          const laid = `${b.now.tray} ${b.grid.gem.map((g) => (g ? `${g.kind[0]}${g.shape}` : '-')).join(' ')} ${b.grid.ice.join('')}`
          expect(trays[b.n] ??= laid).toBe(laid)
          // Whatever comes down in a column, in the order in which it comes.
          b.grid.columns.forEach((dice, c) => { const real = dice.next.bind(dice); let k = 0; dice.next = () => { const x = real(), at = `${b.n} ${c} ${k++}`; if (came.has(at)) twice++; expect(came.get(at) ?? x).toBe(x); came.set(at, x); drawn++; return x } })
        }
        const all = b.grid.moves(), [x, y] = all[luck(all.length)]!
        expect(b.play(x, y, t)).not.toBeNull()
      }
    }
    // They have really played differently, and still most stones were ones that somebody else had as well.
    expect(trays.length).toBeGreaterThan(2); expect(drawn).toBeGreaterThan(3000); expect(twice).toBeGreaterThan(drawn / 2)
    first.add(trays[0]!)
  }
  expect(first.size).toBe(20)
})

test('whoever comes late begins with nothing, sees what all others have, and nobody waits for him', async () => {
  const t = await table('puzzle', { seed: 3, minutes: 3, wire: { ping: 120, loss: 0.01 } }), all = await t.match(2)
  await t.run(45_000)
  const before = of(all[0]!, 0), c = await t.sit({ bot: false })
  expect(await t.until(() => c.ready && c.room.playing, 20_000)).toBe(true)
  await t.run(3000)
  const everybody = [...all, c], said = await same(t, everybody)
  expect(said[c.seat]).toBe(0); expect(said[0]).toBeGreaterThanOrEqual(before)
  // He sits where a computer has played, and that one has kept nothing here.
  await t.run(20_000)
  expect((await same(t, everybody))[0]).toBeGreaterThan(said[0]!)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('a page that is loaded again goes on at the same tray with the same points', async () => {
  const t = await table('puzzle', { seed: 5, minutes: 3, wire: { ping: 80 } }), [a, b] = await t.match(2)
  await t.run(40_000)
  const had = (await same(t, [a!, b!]))[b!.seat]!
  b!.reload()
  await t.run(1000)
  expect(await t.until(() => b!.ready && b!.room.playing, 20_000)).toBe(true)
  await t.run(4000)
  const now = await same(t, [a!, b!])
  expect(now[b!.seat]).toBeGreaterThanOrEqual(had)
  expect(b!.ctx.run.score).toBeGreaterThanOrEqual(had)
  await t.run(15_000)
  expect((await same(t, [a!, b!]))[b!.seat]).toBeGreaterThan(now[b!.seat]!)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test.each([2500, 8000, 20_000, 45_000])('a connection that is gone for %i ms costs little, and afterwards all agree again', async (gone) => {
  const t = await table('puzzle', { seed: 11, minutes: 4, wire: { ping: 80 } }), [a, b] = await t.match(2)
  await t.run(30_000)
  const had = (await same(t, [a!, b!]))[b!.seat]!
  b!.cut(gone)
  await t.run(gone + 12_000)
  const now = await same(t, [a!, b!])
  expect(now[b!.seat]).toBeGreaterThan(had)
  await t.run(10_000)
  const later = await same(t, [a!, b!])
  expect(later[b!.seat]).toBeGreaterThan(now[b!.seat]!)
  // What he sees on his own tray is what the others count, but for the last chain and what he did before he saw that nobody hears him.
  expect(Math.abs(b!.ctx.run.score - later[b!.seat]!)).toBeLessThan(LAST)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('somebody who looks at another tab for a while counts all others right when he is back', async () => {
  const t = await table('puzzle', { seed: 13, minutes: 3, wire: { ping: 80 } }), [a, b] = await t.match(2)
  await t.run(20_000); b!.hide(true)
  await t.run(25_000); b!.hide(false)
  await t.run(6000)
  const now = await same(t, [a!, b!])
  await t.run(12_000)
  const later = await same(t, [a!, b!])
  expect(later[b!.seat]).toBeGreaterThan(now[b!.seat]!); expect(later[a!.seat]).toBeGreaterThan(now[a!.seat]!)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('the first host leaves: a computer goes on in his place, and the match goes on to its end', async () => {
  const t = await table('puzzle', { seed: 9, minutes: 1, wire: { ping: 100 } }), [a, b, c] = await t.match(3)
  await t.run(15_000)
  const host = [a!, b!, c!].find((x) => x.host)!, rest = [a!, b!, c!].filter((x) => x !== host), seat = host.seat, had = of(rest[0]!, seat)
  host.leave()
  await t.run(30_000)
  const said = await same(t, rest)
  expect(said[seat]).toBeGreaterThan(had); expect(rest.some((x) => x.host)).toBe(true); expect(rest[0]!.ctx.room.seats.find((s) => s.n === seat)!.bot).toBe(true)
  expect(await t.until(() => rest.every((x) => x.results.length > 0), 60_000)).toBe(true)
  expect(rest[0]!.results[0]!.says).toEqual(rest[1]!.results[0]!.says)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('a changed browser gets nothing for swaps that were not possible, too fast, from the future, or for points it only claims', async () => {
  const t = await table('puzzle', { seed: 21, minutes: 1, wire: { ping: 60 } }), [a, b, liar] = await t.match(3, (i) => ({ bot: i < 2 })), all = [a!, b!, liar!]
  await t.run(3000)
  const { room } = liar!
  const now = () => Math.round(liar!.ctx.time.now * 10)
  // Points without a swap. The engine says such a number about itself, and nobody asks it here.
  liar!.ctx.run.add(900_000)
  await t.run(6000)
  expect(of(a!, liar!.seat)).toBe(0); expect(of(liar!, liar!.seat)).toBe(0)
  // Swaps that do nothing, that leave the tray, or that are no swaps.
  for (const m of [0, 1, 2, 3, 31, 28, 250, 255]) room.send('cut', [0, m, now()])
  for (const odd of [null, [], [0], ['a', 1, 2], [0, 1.5, 3], [0, -4, 3], [0, 5000, 3], { k: 1 }]) room.send('cut', odd as never)
  await t.run(2000)
  // Every swap there is, all at once. At most one can count, because the stones have to lie still first.
  const calm = of(a!, liar!.seat)
  for (let k = 0; k < 3; k++) for (let m = 0; m < 256; m++) if (m % 2 === k % 2) room.send('cut', [k, m, now()])
  await t.run(20_000)
  const burst = of(a!, liar!.seat) - calm
  expect(burst).toBeLessThan(9000)
  // From a time that has not come yet.
  for (let k = 0; k < 6; k++) for (let m = 0; m < 32; m++) room.send('cut', [k, m, now() + 400 + k * 30])
  await t.run(6000)
  await same(t, all)
  // As the one in front, for himself.
  expect(of(a!, a!.seat)).toBeGreaterThan(of(a!, liar!.seat))
  expect(await t.until(() => a!.results.length > 0 && b!.results.length > 0, 60_000)).toBe(true)
  expect(a!.results[0]!.says![liar!.seat]).toBeGreaterThan(a!.results[0]!.says![a!.seat]!)
  t.close()
}, 120_000)

test('in twos the points of a side count together', async () => {
  const { format } = settle({ ...KNOWN['free-for-all'], known: undefined, name: 'In twos', sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'most', of: 'points' }, fill: 4 }, 8)
  const t = await table('puzzle', { seed: 4, minutes: 1, formats: [{ ...format, time: { ...format.time, minutes: 1 } }], wire: { ping: 60 } }), all = await t.match(2)
  await t.run(30_000)
  await same(t, all)
  const { room } = all[0]!.ctx, sides = [...new Set(room.seats.map((s) => s.side))]
  expect(sides).toHaveLength(2); expect(room.seats).toHaveLength(4)
  // The paper shows what the sides have. The engine does not write it over the tray once more.
  for (const c of all) expect(c.page!.text('.cg-room')).not.toMatch(/(Red|Blue) \d/)
  expect(await t.until(() => all.every((c) => c.results.length > 0), 60_000)).toBe(true)
  const sum = (side: number) => room.seats.reduce((n, s) => n + (s.side === side ? s.score : 0), 0), says = all[0]!.results[0]!.says!, best = sides.toSorted((x, y) => sum(y) - sum(x))[0]
  for (const s of room.seats) if (!s.bot) expect(says[s.n], `${s.n} on ${s.side}`).toBe(s.side === best ? 1 : 2)
  expect(all[1]!.results[0]!.says).toEqual(says)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)
