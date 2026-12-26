import { describe, expect, test } from 'vitest'
import { fits, settle, type ManifestMatch } from '../src/lib/match'
import manifest from '../games/templates/blocks/manifest.json'
import { alone, build, table, trace, type Chair, type TableOptions } from './room-kit'

// The block world with many players: one land for all, dug and built by everybody on a slow wire, and the match of the
// hearts. Its own test player plays the long parts. What has to be exact is done by hand.

const params = (p: Record<string, unknown>) => new Function('m', `return { ...m, params: { ...m.params, ...${JSON.stringify(p)} } }`) as NonNullable<TableOptions['manifest']>
const of = (c: Chair) => c.ctx as any
const world = (c: Chair) => of(c).navGrid.w
const share = (c: Chair) => world(c).link
const bag = (c: Chair) => share(c).chests.o.bag
/** Everybody has the same world, once what is on its way has arrived. */
const hash = (c: Chair) => share(c).hash
const same = (c: Chair) => `${share(c).hash} ${share(c).chests.all}`
const beasts = (c: Chair) => of(c).mobs.list.filter((m: any) => !m.dead && !m.seat) as any[]
const WIRE = { ping: 150, loss: 0.03 }
const by = { bot: false }
/** A free place on the ground some blocks away from somebody, with floor: the cell in which something can stand. */
function free(c: Chair, dx: number, dz: number): [number, number, number] {
  const w = world(c), p = of(c).player.position, top = w.top(p.x + dx, p.z + dz)
  return w.cellAt({ x: top.x, y: top.y + 0.2, z: top.z })
}
/** A free cell within his reach, also when he stands deep in the mine. */
function beside(c: Chair): [number, number, number] {
  const w = world(c), [x, y, z] = w.cellAt(of(c).player.position.clone().setY(of(c).player.position.y + 0.2))
  for (const up of [0, 1, -1, 2]) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [2, 0], [0, 2], [-2, 0], [0, -2]] as const) if (!w.get(x + a, y + up, z + b) && w.solid(x + a, y + up - 1, z + b)) return [x + a, y + up, z + b]
  throw new Error('no room beside him')
}
/** He stands here, on every screen. */
const stand = (c: Chair, x: number, y: number, z: number) => of(c).player.teleport({ x, y, z }, 0)

describe('together in one world', () => {
  test('two people dig, build and light the first beacon, and have the same world', async () => {
    const t = await table('blocks', { kind: 'team', manifest: params({ beaconCost: 0.4 }), seed: 2, wire: WIRE }), all = await t.match(2) as [Chair, Chair]
    const h0 = hash(all[0])
    for (let i = 0; i < 30 && all.some((c) => of(c).run.score < 1000) && !t.errors().length; i++) await t.run(10_000)
    expect(t.errors()).toEqual([])
    // A beacon pays everybody at least half of it.
    for (const c of all) expect(of(c).run.score).toBeGreaterThan(400)
    const last = await t.agree(hash, all, 8000)
    expect(typeof last, 'two worlds').toBe('number'); expect(last).not.toBe(h0)
    t.close()
  }, 300_000)

  test('two take the same block, two build in the same place, two reach for the same thing: one has it, and nothing is there twice', async () => {
    const t = await table('blocks', { kind: 'team', manifest: params({ animals: 0, nightCreatures: 0, caveCreatures: 0 }), seed: 3, wire: WIRE }), all = await t.match(2, by) as [Chair, Chair], [a, b] = all
    const at = of(a).player.position.clone(); stand(b, at.x + 0.6, at.y, at.z); await t.run(1500)
    const count = (id: string) => all.map((c) => bag(c).count(id) as number), sum = (id: string) => count(id).reduce((x, y) => x + y, 0)
    for (const c of all) bag(c).add('cobble', 10)
    // In the same place.
    const cell = free(a, 2, 1)
    for (const c of all) { expect(share(c).puts(...cell, 'cobble')).toBe(true); bag(c).take('cobble', 1) }
    expect(all.map((c) => world(c).get(...cell)), 'felt at once').toEqual(['cobble', 'cobble'])
    await t.run(2500)
    expect(sum('cobble')).toBe(19); expect(all.map((c) => world(c).get(...cell))).toEqual(['cobble', 'cobble'])
    // The same block, with a pick in the hand of both.
    for (const c of all) { world(c).tool = 'stone_pick'; expect(share(c).breaks(...cell)).toBe('cobble') }
    expect(all.map((c) => world(c).get(...cell))).toEqual([null, null])
    await t.run(1200)
    for (const c of all) { const p = world(c).center(...cell); stand(c, p.x, p.y, p.z) }
    await t.run(6000)
    expect(sum('cobble'), 'the block is there twice or lost').toBe(20)
    // Into a chest, and out of it.
    const box = free(a, -2, 1); share(a).puts(...box, 'chest'); await t.run(1000)
    const i = world(a).index(...box), item = share(a).chests.names.of('cobble')
    const mine = bag(a).count('cobble'); bag(a).take('cobble', mine); of(a).room.send('chest-put', [i, item, mine, 0]); await t.run(1000)
    expect(share(b).chests.all[0]).toContain(`cobble ${mine}`)
    for (const c of all) of(c).room.send('chest-take', [i, 0, item])
    await t.run(1500)
    // Whoever was first has the whole stack, the other one nothing of it.
    expect(sum('cobble')).toBe(20); expect([[mine, 20 - mine], [0, 20]]).toContainEqual(count('cobble')); expect(all.map((c) => share(c).chests.all[0]).join(), 'empty for both').not.toContain('cobble')
    expect(await t.agree(same, all, 4000)).toEqual(expect.any(String)); expect(all.map((c) => share(c).waiting)).toEqual([0, 0])
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)

  test('one digs a chest away while the other one puts something in: nothing is there twice, and nothing is gone', async () => {
    const t = await table('blocks', { kind: 'team', manifest: params({ animals: 0, nightCreatures: 0, caveCreatures: 0 }), seed: 3, wire: WIRE }), all = await t.match(2, by) as [Chair, Chair], [a, b] = all
    const at = of(a).player.position.clone(); stand(b, at.x + 0.6, at.y, at.z); await t.run(1200)
    const iron = () => all.reduce((n, c) => n + bag(c).count('iron'), 0), item = share(a).chests.names.of('iron')
    for (let k = 0; k < 3; k++) {
      const box = free(a, 2, 1 + k); share(a).puts(...box, 'chest'); await t.run(900)
      bag(a).add('iron', 5); bag(a).take('iron', 5)
      // Both in the same moment, once this one first and once the other one.
      const puts = () => of(a).room.send('chest-put', [world(a).index(...box), item, 5, 0]), digs = () => { world(b).tool = 'stone_axe'; share(b).breaks(...box) }
      if (k % 2) { puts(); await t.run(60); digs() } else { digs(); await t.run(60); puts() }
      await t.run(1500)
      const c = world(a).center(...box); for (const x of all) stand(x, c.x, c.y, c.z)
      await t.run(5000); expect(iron(), `round ${k}`).toBe(5 * (k + 1))
    }
    // Things that lie there have the same number for everybody, or the next one who bends down takes something else.
    expect(share(a).chests.o.drops.last).toBe(share(b).chests.o.drops.last)
    expect(await t.agree(same, all, 4000)).toEqual(expect.any(String)); expect(t.errors()).toEqual([]); t.close()
  }, 60_000)

  test('somebody digs the ground away under a friend: he falls, on both screens', async () => {
    const t = await table('blocks', { kind: 'team', manifest: params({ animals: 0, nightCreatures: 0, caveCreatures: 0 }), seed: 3, wire: WIRE }), [a, b] = await t.match(2, by) as [Chair, Chair]
    await t.run(1500)
    const w = world(a), p = of(a).player.position, y0 = p.y, [x, y, z] = w.cellAt({ x: p.x, y: p.y - 0.4, z: p.z })
    stand(b, p.x + 2, p.y, p.z); await t.run(800)
    for (let k = 0; k < 3; k++) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) share(b).breaks(x + i, y - k, z + j)
    await t.run(2500)
    expect(y0 - of(a).player.position.y).toBeGreaterThan(2.5); expect(Math.abs(of(a).player.position.y - of(b).room.seats[a.seat].player.position.y)).toBeLessThan(0.3)
    expect(await t.agree(hash, [a, b], 6000)).toEqual(expect.any(Number)); expect(t.errors()).toEqual([]); t.close()
  }, 60_000)

  test('a changed browser cannot blow up the land, and nonsense from it breaks nothing', async () => {
    const t = await table('blocks', { kind: 'team', manifest: params({ animals: 0, nightCreatures: 0, caveCreatures: 0 }), seed: 3, wire: { ping: 60 } }), all = await t.match(3, by) as Chair[], bad = all.find((c) => !c.host)!, rest = all.filter((c) => c !== bad)
    await t.run(1500)
    const w = world(bad), p = of(bad).player.position, solid = (c: Chair) => world(c).raw.cells.reduce((n: number, id: number) => n + (id ? 1 : 0), 0) as number, n0 = solid(rest[0]!), send = (a: unknown) => of(bad).room.send('cell', a, { brief: true })
    send([3, w.index(...w.cellAt(p)), 0, 0, 100_000]); for (let i = 0; i < 20; i++) send([3, w.index(...w.cellAt({ x: p.x + 3 * (i % 5), y: p.y - 3, z: p.z })), 0, 0, 120])
    for (const x of [null, 7, 'x', [], [3], [1, -5, 0, 1, 0], [0, 1e9, 1, 0, 0], [1, 5, 0, 250, 9]]) { send(x); for (const name of ['bring', 'chest-put', 'chest-take', 'chest-open', 'toss', 'grab', 'looks', 'wake']) of(bad).room.send(name, x) }
    await t.run(3000)
    expect(n0 - solid(rest[0]!), 'a crater').toBeLessThan(2500)
    expect(typeof await t.agree(hash, rest, 6000)).toBe('number'); expect(t.errors()).toEqual([]); t.close()
  }, 60_000)

  test('the host goes while they fight the beast, somebody comes, and they still win', async () => {
    const t = await table('blocks', { kind: 'team', manifest: params({ animals: 0, nightCreatures: 0, caveCreatures: 0, beastHealth: 900 }), seed: 3, wire: { ping: 100, loss: 0.02 } }), all = await t.match(3, by) as Chair[]
    const beast = (c: Chair) => beasts(c).find((m) => m.kind === 'mossback')
    await t.run(1500); for (let k = 0; k < 4; k++) of(all[0]!).room.send('bring', [k, 900, 900]); await t.run(4000)
    // Once in the moment in which the old beacon wakes, and once in the middle of the fight.
    of(all[0]!).room.send('wake', 1); await t.run(1000); const first = all.find((c) => c.host)!; first.leave()
    const rest = all.filter((c) => c !== first)
    expect(await t.until(() => rest.every((c) => beast(c)), 30_000), 'no beast').toBe(true)
    for (let i = 0; i < 4; i++) { beast(rest[0]!).hurt(100, {}); await t.run(500) }
    await t.run(1000); const left = beast(rest[0]!).health; expect(left).toBeLessThan(beast(rest[0]!).maxHealth - 300)
    const late = await t.sit(by) as Chair; await t.until(() => late.room.playing && late.room.clock() > 0, 20_000); await t.run(1500)
    expect(of(late).player.maxHealth, 'the fires have not made him stronger').toBe(of(rest[0]!).player.maxHealth)
    const second = rest.find((c) => c.host)!; second.leave(); await t.run(4000)
    const now = [...rest.filter((c) => c !== second), late]
    for (const c of now) expect(beast(c)?.health, 'the beast has rested').toBeLessThanOrEqual(left)
    for (let i = 0; i < 60 && !now[0]!.overs.length; i++) { beast(now[i % 2]!)?.hurt(140, {}); await t.run(500) }
    expect(await t.until(() => now.every((c) => c.overs.length === 1), 20_000), 'it did not end').toBe(true)
    // Beating it pays everybody the same, not only the last blow. Who came late has missed his half of the four fires, 5,000.
    expect(Math.abs(of(now[0]!).run.score - of(now[1]!).run.score)).toBeLessThan(5500); for (const c of now) expect(of(c).run.score).toBeGreaterThan(9000)
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)

  test('nobody digs far away from where he stands', async () => {
    const t = await table('blocks', { kind: 'team', seed: 3, wire: { ping: 60 } }), all = await t.match(2, by) as [Chair, Chair], a = all.find((c) => !c.host)!, b = all.find((c) => c.host)!
    await t.run(4000)
    const far = free(a, 34, 0), name = world(b).get(far[0], far[1] - 1, far[2])
    share(a).breaks(far[0], far[1] - 1, far[2]); await t.run(1500)
    expect(world(b).get(far[0], far[1] - 1, far[2])).toBe(name)
    // And his own screen is put right.
    await t.run(6000); expect(await t.agree(hash, all, 4000)).toEqual(expect.any(Number)); t.close()
  }, 60_000)

  test('somebody comes late and gets the changed world, then the host leaves, and it goes on', async () => {
    const t = await table('blocks', { kind: 'team', seed: 5, wire: WIRE }), all = await t.match(2) as Chair[]
    await t.run(40_000)
    const box = beside(all[0]!); share(all[0]!).puts(...box, 'chest'); await t.run(800)
    const item = share(all[0]!).chests.names.of('plank'); of(all[0]!).room.send('chest-put', [world(all[0]!).index(...box), item, 7, 0])
    const late = await t.sit(by) as Chair
    await t.until(() => late.room.playing && late.room.clock() > 0, 20_000); await t.run(1000)
    expect(late.down.bytes, 'a world is more than one parcel').toBeLessThan(130_000)
    const three = [...all, late], first = await t.agree(same, three, 10_000)
    expect(typeof first, JSON.stringify(first).slice(0, 300)).toBe('string'); expect(first).toContain('plank 7')
    // Who comes on a later day has the same clock.
    const host = three.find((c) => c.host)!, rest = three.filter((c) => c !== host)
    host.leave(); await t.run(25_000)
    expect(rest.filter((c) => c.host)).toHaveLength(1); expect(typeof await t.agree(same, rest, 10_000)).toBe('string')
    expect(Math.abs(beasts(rest[0]!).length - beasts(rest[1]!).length)).toBeLessThan(3)
    expect(t.errors()).toEqual([]); t.close()
  }, 240_000)

  test('a beacon takes what everybody brings, pays by what somebody brought, and wants more when there are more', async () => {
    const need: number[] = []
    for (const people of [2, 6]) {
      const t = await table('blocks', { kind: 'team', manifest: params({ animals: 0, nightCreatures: 0, caveCreatures: 0 }), seed: 3, wire: { ping: 80 } }), all = await t.match(people, by) as Chair[]
      await t.run(1500)
      // The forest takes stone and coal. What is too much goes back into the bag.
      const [a, b] = all as [Chair, Chair], had = bag(b).count('cobble')
      of(a).room.send('bring', [0, 4, 0]); await t.run(600); of(b).room.send('bring', [0, 900, 900]); await t.run(3000)
      need.push(900 - (bag(b).count('cobble') - had) + 4)
      for (const c of all) expect(of(c).run.score, 'somebody got nothing').toBeGreaterThan(400)
      expect(of(b).run.score).toBeGreaterThan(of(a).run.score); if (all[2]) expect(of(a).run.score).toBeGreaterThan(of(all[2]).run.score)
      expect(t.errors()).toEqual([]); t.close()
    }
    expect(need[0]).toBeGreaterThan(10); expect(need[1]! / need[0]!).toBeGreaterThan(1.7); expect(need[1]! / need[0]!).toBeLessThan(2.5)
  }, 120_000)

  test('whoever falls is at the camp after five seconds, and a third of his ore lies where he fell', async () => {
    const t = await table('blocks', { kind: 'team', manifest: params({ animals: 0, nightCreatures: 0, caveCreatures: 0 }), seed: 3, wire: WIRE }), all = await t.match(2, by) as [Chair, Chair], [a, b] = all
    await t.run(1500)
    const camp = of(a).player.position.clone(), far = world(a).top(camp.x + 14, camp.z + 3)
    stand(a, far.x, far.y, far.z); bag(a).add('iron', 9); await t.run(1200)
    of(a).player.hurt(9999, { always: true }); await t.run(1000)
    expect(of(a).player.dead).toBe(true); expect(of(b).room.seats[a.seat].player.dead).toBe(true); expect(all.map((c) => c.overs.length)).toEqual([0, 0])
    await t.run(6000)
    expect(of(a).player.dead).toBe(false); expect(of(a).player.position.distanceTo(camp)).toBeLessThan(6); expect(bag(a).count('iron')).toBe(6)
    // A friend can bring it.
    const lies = share(b).chests.o.drops.list.find((d: any) => d.name === 'iron').mesh.position; stand(b, lies.x, lies.y + 0.1, lies.z); await t.run(4000)
    expect(bag(b).count('iron')).toBe(3); expect(t.errors()).toEqual([]); t.close()
  }, 60_000)

  test('all beacons burn, the beast comes for all, and when it falls everybody has won', async () => {
    const t = await table('blocks', { kind: 'team', manifest: params({ animals: 0, nightCreatures: 0, caveCreatures: 0, beastHealth: 600 }), seed: 3, wire: { ping: 100 } }), all = await t.match(3, by) as Chair[]
    await t.run(1000)
    for (let k = 0; k < 4; k++) { of(all[k % 3]!).room.send('bring', [k, 900, 900]); await t.run(1500) }
    of(all[1]!).room.send('wake', 1)
    const beast = (c: Chair) => beasts(c).find((m) => m.kind === 'mossback')
    expect(await t.until(() => all.every((c) => beast(c)), 30_000), 'no beast').toBe(true)
    expect(beast(all[0]!).maxHealth, 'three people fight it').toBeGreaterThan(1000)
    for (let i = 0; i < 60 && !all[0]!.overs.length; i++) { const c = all[i % 3]!, m = beast(c); if (m) m.hurt(140, {}); await t.run(500) }
    expect(await t.until(() => all.every((c) => c.overs.length === 1), 20_000), 'it did not end').toBe(true)
    for (const c of all) expect(of(c).run.score).toBeGreaterThan(3000)
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)

  test('build in peace with friends: every block, one world, no creatures and no points', async () => {
    const t = await table('blocks', { kind: 'team', manifest: params({ crewPeace: 1 }), seed: 3, wire: WIRE }), all = await t.match(2, by) as Chair[]
    await t.run(1000)
    all.forEach((c, k) => { for (let i = 0; i < 6; i++) { const [x, y, z] = free(c, 2, 2 + k); share(c).puts(x, y + i, z, 'brick') } })
    await t.run(2000)
    const late = await t.sit(by) as Chair
    await t.until(() => late.room.playing && late.room.clock() > 0, 20_000)
    expect(typeof await t.agree(hash, [...all, late], 8000)).toBe('number')
    // Here people dig eight times as fast as in the game, and nothing of it may come back.
    const tower = Array.from({ length: 30 }, (_, i) => { const [x, y, z] = free(all[0]!, 3, 0); return [x, y + (i % 6), z + Math.floor(i / 6)] as const })
    for (const c of tower) { share(all[0]!).puts(...c, 'wool'); await t.run(130) }
    await t.run(1000); for (const c of tower) { share(all[0]!).breaks(...c); await t.run(70) }
    await t.run(800); expect(tower.filter((c) => world(all[1]!).get(...c) !== null), 'wool that was not believed').toEqual([])
    let bricks = 0; for (const id of world(late).raw.cells) if (id === world(late).blocks.id('brick')) bricks++
    expect(bricks).toBeGreaterThanOrEqual(6)
    for (const c of [...all, late]) { expect(beasts(c)).toHaveLength(0); expect(of(c).run.score).toBe(0) }
    of(all[0]!).player.hurt(9999, { always: true }); await t.run(500); expect(of(all[0]!).player.dead).toBe(false)
    expect(t.errors()).toEqual([]); t.close()
  }, 90_000)
})

describe('against each other', () => {
  /** Where the hearts are, by looking: the cells of every heart that shines. */
  const hearts = (c: Chair) => { const w = world(c), out: string[] = [], n = [0, 1, 2].map((i) => w.blocks.id(`heart_${i}`)), [W, , D] = w.size; w.raw.cells.forEach((id: number, i: number) => { if (n.includes(id)) out.push([i % W, Math.floor(i / (W * D)), Math.floor(i / W) % D].join()) }); return out }
  const cellOf = (s: string) => s.split(',').map(Number) as [number, number, number]
  /** The heart next to where he came in. */
  const nearest = (c: Chair) => { const w = world(c), p = of(c).player.position; return hearts(c).sort((a, b) => w.center(...cellOf(a)).distanceTo(p) - w.center(...cellOf(b)).distanceTo(p))[0]! }
  /** The number of each heart in the words of the game, by its side. */
  const order = (c: Chair) => [...new Set(of(c).room.seats.map((s: any) => s.side))].sort((a: any, b: any) => a - b) as number[]

  test('two people and four computers build, break hearts, and one is the last', async () => {
    const t = await table('blocks', { kind: 'last', seed: 2, wire: WIRE }), all = await t.match(2) as [Chair, Chair]
    expect(of(all[0]).room.seats).toHaveLength(6); expect(hearts(all[0])).toHaveLength(6)
    for (let i = 0; i < 70 && !all[0].overs.length && !t.errors().length; i++) { await t.run(5000); if (i === 3) expect(await t.agree(hash, all, 5000), 'two worlds while they build').toEqual(expect.any(Number)) }
    expect(t.errors()).toEqual([]); expect(all.map((c) => c.overs.length)).toEqual([1, 1])
    expect(all[0].results[0]!.says).toEqual(all[1].results[0]!.says); t.close()
  }, 300_000)

  test('eight people have eight hearts, a wall between them, and the same end', async () => {
    const t = await table('blocks', { kind: 'last', seed: 7, minutes: 3, wire: { ping: 90 } }), all = await t.match(8) as Chair[]
    expect(hearts(all[0]!)).toHaveLength(8)
    for (let i = 0; i < 50 && !all[0]!.overs.length && !t.errors().length; i++) await t.run(5000)
    expect(t.errors()).toEqual([]); expect(all.every((c) => c.overs.length === 1)).toBe(true)
    expect(new Set(all.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1); t.close()
  }, 400_000)

  test('behind the wall nothing counts. When it falls a heart breaks, and only then somebody is out for good', async () => {
    const t = await table('blocks', { kind: 'last', manifest: params({ duelSeats: 2 }), seed: 4, wire: { ping: 80 } }), all = await t.match(2, by) as [Chair, Chair], [a, b] = all
    await t.run(1500)
    const home = of(b).player.position.clone(), own = nearest(a), other = nearest(b), k = order(a).indexOf(of(b).room.me.side), w = world(a)
    expect(own).not.toBe(other)
    const goes = () => { const p = w.center(...cellOf(other)); stand(a, p.x + 2, p.y, p.z) }, blow = async (n: number) => { for (let i = 0; i < n; i++) { of(a).room.send('crack', [k, 20], { brief: true }); await t.run(450) } }
    // The wall holds him, and a blow says nothing.
    goes(); await t.run(700); expect(of(a).player.position.distanceTo(w.center(...cellOf(own)))).toBeLessThan(12)
    await blow(3); expect(hearts(b)).toContain(other)
    await t.until(() => of(a).time.now > 52, 60_000)
    // Beaten with a heart: back on his own land.
    of(b).player.hurt(9999, { always: true }); await t.run(1500); expect(of(b).player.dead).toBe(true); expect(of(b).room.me.out).toBe(false)
    await t.run(5500); expect(of(b).player.dead).toBe(false); expect(of(b).player.position.distanceTo(home)).toBeLessThan(4)
    // Without one he is out.
    goes(); await t.run(700); await blow(22)
    expect(hearts(a)).toEqual([own]); expect(hearts(b)).toEqual([own]); expect(of(a).run.score).toBeGreaterThanOrEqual(1500)
    of(b).player.hurt(9999, { always: true }); await t.run(4000)
    expect(all.map((c) => c.overs[0]?.why)).toEqual(['last', 'last']); expect(all.map((c) => of(c).room.me.out)).toEqual([false, true])
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)

  test('a shell holds as long as it is whole, and only so much goes with one blow', async () => {
    const t = await table('blocks', { kind: 'last', manifest: params({ duelSeats: 2 }), seed: 4, wire: { ping: 80 } }), all = await t.match(2, by) as [Chair, Chair], [a, b] = all
    await t.run(1500)
    const [x, y, z] = cellOf(nearest(b)), k = order(a).indexOf(of(b).room.me.side), w = world(a), name = () => all.map((c) => world(c).get(x, y, z))
    for (const [i, j, l] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]] as const) share(b).puts(x + i, y + j, z + l, 'cobble')
    await t.until(() => of(a).time.now > 52, 70_000)
    const p = w.center(x, y, z); stand(a, p.x + 2.4, p.y, p.z); await t.run(700)
    const blow = async (n: number, of_ = 20) => { for (let i = 0; i < n; i++) { of(a).room.send('crack', [k, of_], { brief: true }); await t.run(450) } }
    await blow(8); expect(name(), 'through the wall').toEqual(['heart_0', 'heart_0'])
    of(a).room.send('cell', [3, w.index(x, y, z), 0, 0, 50], { brief: true }); await t.run(500); expect(world(b).get(x + 1, y, z), 'blown open').toBe('cobble')
    w.tool = 'stone_pick'; share(a).breaks(x + 1, y, z); await blow(3, 900); expect(name()).toEqual(['heart_0', 'heart_0'])
    await blow(9); expect(name()).toEqual(['heart_1', 'heart_1'])
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)

  test('whoever leaves takes his heart with him, and the others go on', async () => {
    const t = await table('blocks', { kind: 'last', manifest: params({ duelSeats: 2 }), minutes: 3, seed: 4, wire: { ping: 80 } }), all = await t.match(3, by) as [Chair, Chair, Chair], [a, b, c] = all
    await t.run(1500); const own = nearest(b); expect(hearts(a)).toHaveLength(3)
    b.leave(); await t.run(6000)
    for (const x of [a, c]) { expect(hearts(x)).toHaveLength(2); expect(hearts(x)).not.toContain(own); expect(x.overs).toEqual([]) }
    expect(t.errors()).toEqual([]); t.close()
  }, 60_000)

  test('whoever keeps quiet about his broken heart does not win with it', async () => {
    const t = await table('blocks', { kind: 'last', manifest: params({ duelSeats: 2 }), minutes: 3, seed: 4, wire: { ping: 80 } }), all = await t.match(3, by) as Chair[], [a, b, c] = all as [Chair, Chair, Chair]
    await t.run(1500)
    const other = nearest(b), k = order(a).indexOf(of(b).room.me.side), w = world(a), { room } = of(b), send = room.send.bind(room)
    room.send = (what: string, ...rest: unknown[]) => { if (what !== 'heart') send(what, ...rest) }
    await t.until(() => of(a).time.now > 45, 60_000)
    const p = w.center(...cellOf(other)); stand(a, p.x + 2, p.y, p.z); stand(c, p.x - 2, p.y, p.z); await t.run(700)
    for (let i = 0; i < 30; i++) { of(a).room.send('crack', [k, 20], { brief: true }); await t.run(450) }
    expect(hearts(a), 'he has said it after all').toContain(other)
    await t.run(8000)
    // The others beat each other, so he is the only one who stands.
    await t.until(() => all.every((x) => x.overs.length > 0), 200_000)
    // In "last" this says whom somebody cannot have beaten: more than half of the others deny him, so the program gives him no win.
    for (const x of [a, c]) expect(x.results[0]!.says![b.seat], 'they believe him').toBe(0)
    t.close()
  }, 200_000)

  test('two of one side with a broken heart: a friend helps up whoever falls, and with both down they are out', async () => {
    const f = settle({ sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'last' }, beaten: { then: 'out', help: true }, people: { least: 2, most: 4 }, fill: 0, time: { minutes: 3, up: 'best' } }).format
    expect(fits(f, manifest.match as ManifestMatch)).toMatchObject({ can: 'now' })
    const t = await table('blocks', { formats: [f], seed: 3, wire: { ping: 80 } }), all = await t.match(4, by) as Chair[], [a] = all as [Chair]
    await t.run(1500)
    const [b, c] = all.filter((x) => of(x).room.me.side !== of(a).room.me.side) as [Chair, Chair], side = of(b).room.me.side, k = order(a).indexOf(side), other = nearest(b), w = world(a)
    await t.until(() => of(a).time.now > 33, 60_000)
    // With a heart he comes back by himself, and nobody has to help.
    of(b).player.hurt(9999, { always: true }); await t.run(7000); expect(of(b).player.dead).toBe(false)
    const p = w.center(...cellOf(other)); stand(a, p.x + 2, p.y, p.z); await t.run(700)
    for (let i = 0; i < 22; i++) { of(a).room.send('crack', [k, 20], { brief: true }); await t.run(450) }
    expect(hearts(b)).toHaveLength(1)
    of(b).player.hurt(9999, { always: true }); await t.run(1500); expect(of(b).player.dead).toBe(true); expect(of(b).room.me.out).toBe(false)
    const lies = of(c).room.seats.find((s: any) => s.n === b.seat); await t.run(6000); expect(of(b).player.dead, 'he came back without a heart').toBe(true)
    stand(c, lies.player.position.x + 0.8, lies.player.position.y + 0.1, lies.player.position.z)
    for (let i = 0; i < 90 && of(b).player.dead; i++) { of(c).room.helps(of(c).room.me, lies, 0.1); await t.run(50) }
    expect(of(b).player.dead, 'nobody helps him').toBe(false)
    of(b).player.hurt(9999, { always: true }); await t.run(1000); of(c).player.hurt(9999, { always: true }); await t.run(4000)
    expect(all.map((x) => x.overs[0]?.why)).toEqual(['last', 'last', 'last', 'last']); expect([a, b, c].map((x) => of(x).room.me.out)).toEqual([false, true, true])
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)

  test('a creator can shape it: two against two around one heart each, best of three', async () => {
    const f = settle({ sides: { as: 'equal', of: 2 }, goal: { is: 'last' }, rounds: { of: 3, win: 'best', swap: false }, people: { least: 2, most: 4 }, time: { minutes: 2, up: 'best' } }).format
    expect(fits(f, manifest.match as ManifestMatch)).toMatchObject({ can: 'now' })
    const t = await table('blocks', { formats: [f], seed: 3, wire: { ping: 80 } }), all = await t.match(4) as Chair[]
    expect(hearts(all[0]!)).toHaveLength(2)
    for (let i = 0; i < 120 && !all[0]!.overs.length && !t.errors().length; i++) await t.run(5000)
    expect(t.errors()).toEqual([]); expect(all.every((c) => c.overs.length === 1)).toBe(true)
    expect(new Set(all.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1); t.close()
  }, 400_000)
})

describe('alone', () => {
  test('the match of hearts against computers, when the creator wants it, and the same run twice', async () => {
    const built = await build('blocks', { manifest: params({ aloneMatch: 1, matchMinutes: 3 }) }), seen: string[] = []
    for (let k = 0; k < 2; k++) {
      const one = await alone(built, { seed: 5 })
      await one.run(70_000); seen.push(trace(one.ctx))
      if (!k) { await one.run(150_000); expect(one.said.some((m) => m.t === 'runEnd'), 'it has no end').toBe(true) }
      expect(one.errors).toEqual([]); one.page.close()
    }
    expect(seen[1]).toBe(seen[0])
  }, 240_000)
})
