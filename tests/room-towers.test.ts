import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { cannotSay } from '../src/lib/server/ai/ask/can'
import { saidTogether } from '../src/lib/server/ai/plan-together'
import { unwired } from '../src/lib/server/ai/wiring'
import { LIMITS } from '../src/lib/rooms'
import { table, type Chair } from './room-kit'

// Tower defence with others: up to four hold one valley. Every screen plays the whole valley for itself and only orders
// travel (ctx.room.inStep), so the proof is simple: at the same step every screen has the same gate, every tower with
// everything about it and every foe at the same place, to the last digit.

type Camp = { n: number; here: boolean; supplies: number; stopped: number; me: boolean; rests: boolean }
type Cell = { c: number; r: number; x: number; z: number; blocked: boolean }
type Tower = { id: number; owner: Camp; cell: Cell; step: number; branch: string | null; type: { id: string } }
interface Steps { at: number; waits: boolean; off: number; lag: number; order(n: string, d?: unknown): void; game: { step(dt: number): void; save(): unknown } }
interface G {
  gate: number; gateMax: number; supplies: number; over: boolean; won: boolean; fallen: number
  board: { cells: Cell[] }; army: { count: number }
  waves: { n: number; held: number; crew: number; callable: boolean; fighting: boolean }
  posts: { list: Tower[]; camps: Camp[]; mine: Camp }
  crew: { world: Steps; size: number; waits: boolean }
}
/** What the game keeps for itself: its crew is what ctx.room.inStep was given. */
const seen = new WeakMap<object, G>()
const g = (c: Chair) => { const now = (c.room as unknown as { steps: { game: { g: G } } | null }).steps?.game.g; if (now) seen.set(c.made!, now); return seen.get(c.made!)! }
const world = (c: Chair) => g(c).crew.world

/** Writes the whole valley down once a second of the game. */
const trails = new WeakMap<object, Map<number, string>>()
function trail(c: Chair) {
  const w = world(c), had = trails.get(w)
  if (had) return had
  const log = new Map<number, string>(), { game } = w, step = game.step.bind(game)
  game.step = (dt) => { step(dt); if (w.at % 60 === 0) log.set(w.at, JSON.stringify(game.save())) }
  trails.set(w, log)
  return log
}
function alike(all: Chair[], least: number) {
  const [first, ...rest] = all.map(trail)
  for (const x of rest) {
    const both = [...first!.keys()].filter((k) => x.has(k)), off = both.filter((k) => x.get(k) !== first!.get(k))
    if (off.length) expect(JSON.parse(x.get(off[0]!)!), `step ${off[0]}`).toEqual(JSON.parse(first!.get(off[0]!)!))
    expect(both.length).toBeGreaterThanOrEqual(least)
  }
  for (const c of all) expect(world(c).off).toBe(0)
}
const free = (c: Chair) => g(c).board.cells.filter((x) => !x.blocked)

describe('ten waves with a bad connection', () => {
  test.each([{ people: 2, wire: { ping: 150, loss: 0.03 } }, { people: 4, wire: { ping: 150, loss: 0.03 } }])('$people people see the same valley', async ({ people, wire }) => {
    const t = await table('towers', { seed: 40 + people, wire }), all = await t.match(people)
    for (const c of all) trail(c)
    const held = await t.until(() => all.every((c) => g(c).waves.n >= 11 || g(c).over), 900_000), a = g(all[0]!)
    expect(held).toBe(true); expect(a.waves.held).toBeGreaterThanOrEqual(10)
    alike(all, 200)
    for (const c of all) { expect(c.up.most).toBeLessThan(LIMITS.rate.person); expect(new Set(g(c).posts.list.map((x) => x.owner.n)).size).toBe(people) }
    expect(t.errors()).toEqual([]); t.close()
  }, 600_000)
})

describe('two people and one valley', () => {
  test('a place that both want belongs to one, and the other keeps his supplies', async () => {
    const t = await table('towers', { seed: 3, wire: { ping: 120, loss: 0.02 } }), all = await t.match(2, { bot: false }), [a, b] = all as [Chair, Chair]
    for (const c of all) trail(c)
    await t.run(1500)
    const before = all.map((c) => g(c).supplies), cell = free(a)[40]!
    for (const c of all) (g(c) as unknown as { build(id: string, x: Cell): void }).build('bolt', g(c).board.cells.find((x) => x.c === cell.c && x.r === cell.r)!)
    await t.run(2500)
    const [x, y] = all.map((c) => g(c).posts.list) as [Tower[], Tower[]]
    expect(x).toHaveLength(1); expect(y).toHaveLength(1); expect(x[0]!.owner.n).toBe(y[0]!.owner.n)
    const got = all.map((c, i) => before[i]! - g(c).supplies)
    expect(got.filter((p) => p === 0)).toHaveLength(1); expect(got.filter((p) => p > 0)).toHaveLength(1)
    // Only his owner can improve or sell it, whatever the browser of somebody else sends.
    const owner = all.find((c) => g(c).posts.mine.n === x[0]!.owner.n)!, other = all.find((c) => c !== owner)!
    world(other).order('sell', [x[0]!.id]); world(other).order('improve', [x[0]!.id, 'a']); await t.run(1500)
    expect(g(a).posts.list).toHaveLength(1); expect(g(a).posts.list[0]!.step).toBe(0)
    // Supplies for a friend.
    const has = all.map((c) => g(c).supplies)
    world(other).order('give', [g(owner).posts.mine.n]); await t.run(1500)
    expect(all.map((c, i) => g(c).supplies - has[i]!)).toEqual(all.map((c) => (c === owner ? 50 : -50)))
    alike(all, 5); expect(t.errors()).toEqual([]); t.close(); void b
  }, 120_000)

  test('what a changed browser sends does no harm', async () => {
    const t = await table('towers', { seed: 6, wire: { ping: 60 } }), all = await t.match(2, { bot: false }), [a, b] = all as [Chair, Chair]
    for (const c of all) trail(c)
    await t.run(1500)
    const w = world(b), had = g(a).posts.mine.supplies, spot = free(a)[3]!, road = g(a).board.cells.find((x) => x.blocked)!
    for (const [n, d] of [['build', ['nothing', spot.c, spot.r]], ['build', ['bolt', -1, 4000]], ['build', ['bolt', 0.5, 'x']], ['build', ['bolt', road.c, road.r]], ['build', null], ['build', { a: 1 }], ['improve', [77, 'a']], ['improve', [1, 'constructor']], ['sell', ['x']], ['rock', ['x', {}]], ['rock', [1e30, -1e30]], ['call', [99]], ['give', [77]], ['give', [b.seat]], ['give', ['a']], ['gift', [1, 1]], ['gift', ['a', 'constructor']], ['shop', ['x', null, []]], ['shop', [1e9, 1e9, 1e9]], ['boost', [1e9, -5]], ['heal', [1e9]]] as const) { w.order(n, d); await t.run(260) }
    await t.run(3000); alike(all, 5)
    expect(g(a).posts.list).toEqual([]); expect(g(a).posts.mine.supplies).toBe(had)
    const his = g(a).posts.camps.find((c) => c.n === g(b).posts.mine.n) as Camp & { perks: { damage: number; speed: number }; boost: { damage: number; speed: number } }
    expect(his.perks).toEqual({ damage: 1, speed: 1 }); expect(his.boost).toEqual({ damage: 2, speed: 1 }); expect(g(a).gateMax).toBe(g(b).gateMax)
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)
})

describe('who comes and goes', () => {
  test('somebody who does nothing does not count, and counts again as soon as he moves', async () => {
    const t = await table('towers', { seed: 31, wire: { ping: 80 } }), all = await t.match(2, (i) => ({ bot: i === 0 })), [a, b] = all as [Chair, Chair]
    trail(a); trail(b)
    const his = () => g(a).posts.camps.find((c) => c.n === b.seat)!
    await t.run(15_000); expect(g(a).crew.size).toBe(2); expect(his().rests).toBe(false)
    await t.run(20_000); expect(his().rests).toBe(true); expect(g(a).crew.size).toBe(1); expect(g(b).posts.mine.rests).toBe(true)
    const wave = g(a).waves.n; await t.until(() => g(a).waves.n > wave, 90_000); expect(g(a).waves.crew).toBe(1)
    // Nothing counts for him while he is away.
    const score = b.ctx.run.score; await t.run(20_000); expect(b.ctx.run.score).toBe(score); expect(a.ctx.run.score).toBeGreaterThan(score)
    // He only looks at a place, and orders nothing.
    const cell = g(b).board.cells.find((x) => !x.blocked)!; b.ctx.pointer.tapAt({ x: cell.x, y: 0, z: cell.z }); await t.run(1500); expect(his().rests).toBe(false); expect(g(a).crew.size).toBe(2)
    await t.run(20_000); expect(b.ctx.run.score).toBeGreaterThan(score)
    alike(all, 60); expect(t.errors()).toEqual([]); t.close()
  }, 300_000)

  test('giving everything away and coming again brings no supplies', async () => {
    const t = await table('towers', { seed: 33, wire: { ping: 60 } }), all = await t.match(2, (i) => ({ bot: i === 0 })), [a, b] = all as [Chair, Chair], sum: number[] = []
    const of = (n: number) => g(a).posts.camps.find((c) => c.n === n)!, worth = () => [a.seat, b.seat].reduce((s, n) => s + of(n).supplies + g(a).posts.list.reduce((k, p) => k + (p.owner === of(n) ? (p as unknown as { spent: number }).spent : 0), 0), 0)
    await t.until(() => g(a).waves.n >= 5, 300_000)
    for (let i = 0; i < 3; i++) {
      while (g(b).supplies >= 50) { world(b).order('give', [a.seat]); await t.run(500) }
      const had = worth(), fallen = g(a).fallen
      b.reload(); expect(await t.until(() => b.ready && b.room.playing && !g(b).crew.waits, 15_000)).toBe(true); await t.run(1000)
      sum.push(worth() - had - (g(a).fallen - fallen) * 40)
    }
    // Once a new beginning, and then nothing.
    expect(sum[0]).toBeLessThan(400); expect(sum[1]).toBeLessThan(150); expect(sum[2]).toBeLessThan(150)
    expect(t.errors()).toEqual([]); t.close()
  }, 400_000)

  test('late, loaded again, a cut, and the host leaves: the same valley for everybody, and his towers stay', async () => {
    const t = await table('towers', { seed: 12, wire: { ping: 120, loss: 0.02 } }), [a, b] = await t.match(2) as [Chair, Chair]
    trail(a); trail(b)
    await t.until(() => g(a).waves.n >= 4, 300_000)
    // Somebody who builds nothing by himself.
    const c = await t.sit({ bot: false })
    expect(await t.until(() => c.room.playing && !g(c).crew.waits, 9000)).toBe(true); trail(c)
    // Fair supplies: what he has is near what the others are worth.
    const worth = (x: Camp) => x.supplies + g(a).posts.list.reduce((s, p) => s + (p.owner === x ? (p as unknown as { spent: number }).spent : 0), 0), of = (n: number) => g(a).posts.camps.find((x) => x.n === n)!
    const mean = (worth(of(a.seat)) + worth(of(b.seat))) / 2
    expect(worth(of(c.seat)) / mean).toBeGreaterThan(0.7); expect(worth(of(c.seat)) / mean).toBeLessThan(1.05)
    expect(g(c).posts.list.length).toBeGreaterThan(5)
    await t.run(20_000); alike([a, b, c], 12)
    b.cut(2500); await t.run(15_000); alike([a, b], 60)
    const his = b.seat, towers = g(a).posts.list.filter((x) => x.owner.n === his).length
    b.reload(); await t.until(() => b.ready && b.room.playing && !g(b).crew.waits, 15_000); trail(b); await t.run(12_000); alike([a, b], 6)
    expect(towers).toBeGreaterThan(2); expect(g(b).posts.list.filter((x) => x.owner.n === b.seat).length).toBeGreaterThanOrEqual(b.seat === his ? towers : 0)
    const host = [a, b, c].find((x) => x.host)!, rest = [a, b, c].filter((x) => x !== host), n = host.seat
    const stood = g(rest[0]!).posts.list.filter((x) => x.owner.n === n).map((x) => x.id)
    host.leave(); await t.run(12_000); alike(rest, 10)
    const now = g(rest[0]!).posts
    expect(now.camps.find((x) => x.n === n)!.here).toBe(false); expect(stood.every((id) => now.list.some((x) => x.id === id))).toBe(true)
    // Whoever goes on with a tower of his owns it from then on.
    const left = now.list.find((x) => x.owner.n === n && x.step < 3)
    expect(rest).toContain(c); expect(left).toBeDefined()
    if (left) {
      const who = c, before = left.step, post = () => g(who).posts.list.find((x) => x.id === left.id)!
      for (let i = 0; i < 40 && post().owner.n === n && !g(who).over; i++) { world(who).order('improve', [left.id, left.branch ?? 'a']); await t.run(1500) }
      expect(post().step).toBe(before + 1); expect(post().owner.n).toBe(who.seat)
    }
    alike(rest, 10)
    expect(t.errors()).toEqual([]); t.close()
  }, 600_000)
})

test('a game with walkers on a road may be played together only in step', () => {
  const m = { ...JSON.parse(readFileSync('games/templates/towers/manifest.json', 'utf8')), dials: [], moments: [], packs: [] }
  expect(unwired(m, 'ctx.path([]); ctx.room.shared("x", f)')).toEqual([expect.stringContaining('cannot see ctx.path yet')])
  expect(unwired(m, 'ctx.path([]); ctx.room.inStep({})')).toEqual([])
  expect(unwired(m, 'ctx.balls(); ctx.room.inStep({})')).toEqual([expect.stringContaining('cannot see ctx.balls yet')])
})

describe('what creators write', () => {
  const m = JSON.parse(readFileSync('games/templates/towers/manifest.json', 'utf8'))
  test.each(['tower defence with friends', 'co-op tower defense for 4 players against robots', 'two players hold the castle together', 'Turmverteidigung zusammen mit Freunden spielen'])('%s', (p) => {
    expect(saidTogether(p, m.rooms, m.match)?.parts[0]).toMatchObject({ take: 'together', together: { way: 'team' } }); expect(cannotSay(p, undefined, m.rooms)).toBeNull()
  })
  test('against each other is said to be impossible', () => { expect(saidTogether('2v2 tower defence', m.rooms, m.match)).toMatchObject({ parts: [], not: [{ why: 'kind' }] }) })
})

describe('the end', () => {
  test('everybody sees the same end and the match is over for all', async () => {
    const t = await table('towers', { seed: 21, wire: { ping: 100, loss: 0.02 } }), all = await t.match(2, { bot: false })
    for (const c of all) trail(c)
    expect(await t.until(() => all.every((c) => c.overs.length > 0), 900_000)).toBe(true)
    expect(all.map((c) => g(c).gate)).toEqual([0, 0]); expect(new Set(all.map((c) => g(c).waves.held)).size).toBe(1)
    alike(all, 60)
    // The next match begins from the start: a whole gate, no towers, and the same valley for everybody again.
    expect(await t.until(() => all.every((c) => c.room.playing && c.room.clock() > 0 && !g(c).over && world(c).at > 60), 60_000)).toBe(true)
    expect(g(all[0]!)).toMatchObject({ gate: 100, supplies: 240 }); expect(g(all[0]!).posts.camps).toHaveLength(2)
    for (const c of all) trail(c)
    await t.run(20_000); alike(all, 15)
    expect(t.errors()).toEqual([]); t.close()
  }, 600_000)
})
