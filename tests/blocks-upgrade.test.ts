import { expect, test } from 'vitest'
import { alone, build, table, type Built, type Chair, type TableOptions } from './room-kit'

// The upgraded block game: what earns points and what does not, the wolf and the animals of the players, alone and in a
// team, and a land in which a hall has no place.

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const params = (p: Record<string, unknown>) => ((m) => ({ ...m, params: { ...(m.params as object), ...p } })) as NonNullable<TableOptions['manifest']>
/** The parts of the running game lie at ctx.peek. The kit builds a game once, so a table with the same numbers has them too. */
async function game(p: Record<string, unknown>, more = (code: string) => code): Promise<Built> {
  const built = await build('blocks', { manifest: params(p) })
  if (!built.code.includes('.peek = ')) built.code = more(built.code.replace(/(\w+)\.boat = boating\((\w+),/, (all, g, ctx) => `${ctx}.peek = ${g}; ${all}`))
  return built
}
const EMPTY = { nightCreatures: 0, nightGrowth: 0, caveCreatures: 0 }
async function solo(p: Record<string, unknown>, seed = 2, more?: (code: string) => string) {
  const a = await alone(await game(p, more), { seed, bot: false })
  await a.run(300)
  if (!a.started()) { [...(a.page.doc as Any).querySelectorAll('button')].find((b: Any) => /Play|Start/.test(b.textContent)).click(); await a.run(700) }
  const ctx = a.ctx as Any, g = ctx.peek
  return { a, ctx, g, p: ctx.player, moments: spy(ctx) }
}
function spy(ctx: Any) { const said: string[] = [], was = ctx.moment; ctx.moment = (id: string, ...r: unknown[]) => { said.push(id); return was.call(ctx, id, ...r) }; return said }
const living = (ctx: Any, kind: string) => ctx.mobs.list.filter((m: Any) => m.kind === kind && !m.dead) as Any[]
const near = (g: Any, x: number, z: number) => g.land.world.top(g.land.start.at.x + x, g.land.start.at.z + z).clone()
const lay = (c: Chair) => (c.ctx as Any).peek

test('a night pays up to the last one and never again', async () => {
  const { a, ctx, g, moments } = await solo({ ...EMPTY, animals: 0, nights: 3 }), { nights, land, points } = g, paid: number[] = [], add = points.add
  // What the game asks for, before the limits of the manifest.
  points.add = (n: number, ...r: unknown[]) => { paid[paid.length - 1]! += n; return add(n, ...r) }
  for (let n = 1; n <= 5; n++) { land.sky.day = n + 1; land.sky.hour = 7; paid.push(0); land.sky.onDay() }
  expect(nights.last).toBe(3)
  expect(paid.slice(0, 3).every((n) => n > 0)).toBe(true); expect(paid[2]).toBe(paid[0]! * 3); expect(paid.slice(3)).toEqual([0, 0])
  expect(moments.filter((m) => m === 'morning')).toHaveLength(3); expect(g.points.tally.nights).toBe(3)
  expect(a.errors).toEqual([]); a.page.close()
}, 60_000)

test('a kill of the wolf earns nothing, a guard counts once, animals are no fight', async () => {
  const { a, ctx, g, moments } = await solo({ ...EMPTY, animals: 0 }), { herd, guards } = g.nights
  const kill = (kind: string, cause?: string) => { const was = ctx.run.score, m = herd.spawn(kind, near(g, 9, 9)); m.hurt(1e6, { from: ctx.player.position, ...(cause && { cause }) }); expect(m.dead).toBe(true); return ctx.run.score - was }
  expect(kill('trudger')).toBeGreaterThan(0); expect(kill('woolly')).toBe(0)
  expect(moments.filter((m) => m === 'creature')).toHaveLength(1)
  const beaten = g.points.tally.beaten
  expect(kill('trudger', 'wolf')).toBe(0); expect(kill('briar', 'wolf')).toBe(0)
  expect(g.points.tally.beaten).toBe(beaten); expect(moments.filter((m) => m === 'creature')).toHaveLength(1)
  expect(guards.cleared).toBe(1)
  expect(kill('kiln')).toBe(250); expect(kill('kiln')).toBe(0); expect(kill('briar')).toBe(0)
  expect(guards.cleared).toBe(3); expect(g.points.tally.beaten).toBe(beaten + 1)
  expect(a.errors).toEqual([]); a.page.close()
}, 60_000)

test('the wolf stands in the way of nobody, is tamed with meat, gets tired and wakes again', async () => {
  const { a, ctx, g, p } = await solo({ ...EMPTY, animals: 8 }), { herd } = g.nights, { animals, bag } = g
  await a.run(4000)
  const [wolf] = living(ctx, 'wolf')
  expect(wolf).toBeTruthy()
  for (const m of ctx.mobs.list) if (m !== wolf) m.remove()
  const face = () => { p.teleport(near(g, 0, 0), 0); wolf.position.copy(p.position); wolf.position.z += 1.8 }
  face()
  expect(herd.ahead(3.3, 0.7)).toBeNull(); expect(g.hero.foe()).toBeNull()
  bag.load(bag.slots.map(() => null)); expect(animals.use()).toBe(false); expect(animals.tame).toBe(false)
  bag.add('meat', 1); bag.hold('meat'); expect(animals.prompt()).toBe('Tame with meat'); expect(animals.use()).toBe(true); expect(animals.tame).toBe(true)
  await a.run(500); face(); expect(animals.use()).toBe(false); expect(animals.prompt()).toBeNull()
  // It bites, is bitten back and lies down, so it does not fight for ever.
  let lies = 0
  const start = ctx.run.score
  for (let i = 0; i < 160 && !lies; i++) {
    if (!living(ctx, 'lurker').length) herd.spawn('lurker', near(g, 3, 3), { health: 400 })
    const foe = living(ctx, 'lurker')[0]
    if (foe && foe.distance(p.position) > 6) foe.position.copy(near(g, 3, 3))
    p.health = p.maxHealth; p.safe = 5; await a.run(500); if (wolf.data.tired) lies = i
  }
  expect(lies).toBeGreaterThan(3); expect(ctx.run.score).toBe(start)
  for (const m of living(ctx, 'lurker')) m.remove()
  await a.run(42_000)
  expect(wolf.data.tired).toBe(false)
  expect(a.errors).toEqual([]); a.page.close()
}, 60_000)

test('the wolf leaves the beast alone until somebody hits it himself, and never bites last', async () => {
  const { a, ctx, g, p } = await solo({ ...EMPTY, animals: 3 })
  g.animals.tame = true; await a.run(4000)
  const beast = g.nights.herd.spawn('mossback', near(g, 6, 6)), wolf = living(ctx, 'wolf')[0], full = beast.health
  const stay = async (hit: boolean) => { for (let i = 0; i < 20 && !beast.dead; i++) { p.health = p.maxHealth; p.safe = 5; if (hit) beast.data.struck = beast.age; beast.position.copy(p.position); beast.position.x += 3; if (i % 6 === 0) { wolf.position.copy(beast.position); wolf.position.z += 2 } await a.run(500) } }
  await stay(false); expect(beast.health).toBe(full)
  await stay(true); expect(beast.health).toBeLessThan(full)
  beast.health = 1; await stay(true); expect(beast.dead).toBe(false)
  expect(a.errors).toEqual([]); a.page.close()
}, 60_000)

test('the wolf comes along: far away and below the ground', async () => {
  const { a, ctx, g, p } = await solo({ ...EMPTY, animals: 3 }), { world } = g.land
  g.animals.tame = true; await a.run(4000)
  const wolf = living(ctx, 'wolf')[0]
  p.teleport(near(g, 40, 10), 0); await a.run(6000)
  expect(wolf.distance(p.position)).toBeLessThan(9)
  // A room of its own, deep in the stone.
  const [x, , z] = world.cellAt(p.position)
  for (let i = -4; i <= 4; i++) for (let k = -4; k <= 4; k++) { world.set(x + i, 5, z + k, 'stone'); for (let v = 6; v < 9; v++) world.set(x + i, v, z + k, null) }
  p.teleport(world.center(x, 6, z).setY(world.origin.y + 6), 0); await a.run(6000)
  expect(Math.abs(wolf.position.y - p.position.y)).toBeLessThan(2); expect(wolf.distance(p.position)).toBeLessThan(7)
  // It dies, and is back beside him.
  wolf.hurt(1e6, { silent: true }); await a.run(36_000)
  const back = living(ctx, 'wolf')
  expect(back).toHaveLength(1); expect(back[0].distance(p.position)).toBeLessThan(7)
  expect(a.errors).toEqual([]); a.page.close()
}, 60_000)

test('bred animals stay when he walks away, come back, and go through a save', async () => {
  const { a, ctx, g, p } = await solo({ ...EMPTY, animals: 8 }), { animals, bag, nights } = g, home = near(g, 0, 0)
  await a.run(1000)
  for (const m of [...ctx.mobs.list]) m.remove()
  p.teleport(home, 0); bag.load(bag.slots.map(() => null))
  const pair = [0, 1].map((i) => nights.herd.spawn('woolly', near(g, i * 1.5, 2), { seed: 5 + i }))
  bag.add('wheat', 4); bag.hold('wheat')
  p.yaw = Math.atan2(pair[0].position.x - p.position.x, pair[0].position.z - p.position.z)
  expect(animals.prompt()).toBe('Feed a pair'); expect(animals.use()).toBe(true); expect(bag.count('wheat')).toBe(2)
  await a.run(500)
  expect(animals.flock()).toHaveLength(3); expect(animals.flock().filter((r: Any) => r[5] < 5)).toHaveLength(1)
  p.teleport(near(g, 66, 40), 0); await a.run(8000)
  expect(ctx.mobs.list.filter((m: Any) => m.data.own && !m.dead)).toHaveLength(0); expect(animals.flock()).toHaveLength(3)
  const list = JSON.parse(JSON.stringify(animals.flock()))
  p.teleport(home, 0); await a.run(8000)
  expect(ctx.mobs.list.filter((m: Any) => m.data.own && !m.dead)).toHaveLength(3)
  expect(a.errors).toEqual([]); a.page.close()

  const b = await solo({ ...EMPTY, animals: 8 })
  b.g.animals.takeFlock([...list, ['wolf', 0, 0, 0, 1, 1], ['woolly', NaN, 0, 0, 1, 1], 'x'])
  await b.a.run(3000)
  expect(b.g.animals.flock().map((r: Any) => r[0])).toEqual(list.map((r: Any) => r[0]))
  expect(b.ctx.mobs.list.filter((m: Any) => m.data.own && !m.dead)).toHaveLength(3)
  expect(b.a.errors).toEqual([]); b.a.page.close()
}, 60_000)

test('a yard full of animals leaves the night its creatures', async () => {
  const { a, ctx, g, p } = await solo({ animals: 8, nightCreatures: 6, caveCreatures: 0, nightGrowth: 0 })
  g.animals.takeFlock(Array.from({ length: 12 }, (_, i) => { const at = near(g, (i % 4) - 2, 3 + Math.floor(i / 4)); return ['woolly', at.x, at.y, at.z, i + 1, 50] }))
  await a.run(3000)
  g.land.sky.hour = 20
  let most = 0
  for (let i = 0; i < 40; i++) { p.health = p.maxHealth; p.safe = 5; await a.run(1000); most = Math.max(most, g.nights.herd.many('night')) }
  expect(most).toBeGreaterThanOrEqual(5)
  expect(ctx.mobs.list.filter((m: Any) => m.data.own && !m.dead)).toHaveLength(12)
  expect(a.errors).toEqual([]); a.page.close()
}, 60_000)

test('a hall without a place is left out', async () => {
  let hit = false
  const { a, g } = await solo({ ...EMPTY, animals: 0, beaconCost: 1.01 }, 2, (code) => code.replace(/HALLS\w*\.map\(\(h\w*, n\w*\) =>/, (all) => { hit = true; return `(delete sites.desert, 1) && ${all}` }))
  expect(hit).toBe(true)
  expect(g.land.halls.map((h: Any) => [h.id, h.n])).toEqual([['forest', 0], ['snow', 2]])
  await a.run(2000)
  expect(a.errors).toEqual([]); a.page.close()
}, 60_000)

test('in a team a guest breeds animals, tames the wolf, and gets his food back when nobody answers', async () => {
  const p = { ...EMPTY, animals: 8 }
  await game(p)
  const t = await table('blocks', { kind: 'team', manifest: params(p), seed: 3, wire: { ping: 120, loss: 0.02 } }), all = await t.match(2, { bot: false }) as [Chair, Chair]
  await t.run(4000)
  const host = all.find((c) => c.host)!, guest = all.find((c) => !c.host)!, g = lay(guest), h = lay(host), me = (guest.ctx as Any).player, own = (c: Chair) => (c.ctx as Any).mobs.list.filter((m: Any) => m.data.own && !m.dead) as Any[]
  const empty = (c: Chair) => lay(c).bag.load(lay(c).bag.slots.map(() => null))
  empty(guest); g.bag.add('meat', 1); g.bag.hold('meat')
  const wolf = living(guest.ctx, 'wolf')[0], look = (m: Any) => { me.teleport({ x: m.position.x, y: m.position.y, z: m.position.z - 1.7 }, 0) }
  look(wolf); expect(g.animals.use()).toBe(true); await t.run(1500)
  expect(all.map((c) => lay(c).animals.tame)).toEqual([true, true])
  // The wolf goes with whoever has tamed it, not with the nearest.
  me.teleport(near(g, 26, 6), 0); await t.run(9000)
  expect(living(host.ctx, 'wolf')[0].distance((host.ctx as Any).room.folk.find((q: Any) => q !== (host.ctx as Any).player).position)).toBeLessThan(9)
  // The pair stands in front of the guest.
  for (const i of [0, 1]) h.nights.herd.spawn('woolly', near(h, 26 + i, 9), { seed: 9 + i })
  await t.run(700)
  g.bag.add('wheat', 4); g.bag.hold('wheat')
  const sheep = () => living(guest.ctx, 'woolly').filter((m: Any) => m.distance(near(g, 26, 9)) < 6)
  expect(sheep().length).toBeGreaterThanOrEqual(2)
  look(sheep()[0]); expect(g.animals.use()).toBe(true); expect(g.bag.count('wheat')).toBe(2)
  await t.run(2500)
  expect(all.map((c) => lay(c).animals.flock().length)).toEqual([3, 3]); expect(all.map((c) => own(c).length)).toEqual([3, 3]); expect(g.bag.count('wheat')).toBe(2)
  // The rest after a birth holds for everybody, and costs no food.
  look(own(guest).find((m) => m.data.seed !== 101)); g.bag.hold('wheat'); expect(g.animals.use()).toBe(true); expect(g.bag.count('wheat')).toBe(2)
  await t.run(17_000)
  own(host).forEach((m, i) => { m.position.copy(near(h, 26 + i, 9)); m.data.rest = 9 }); await t.run(700)
  // The host no longer answers. After a while the food is back.
  h.animals.update = () => {}
  look(own(guest).find((m) => m.data.seed !== 101)); g.bag.hold('wheat')
  expect(g.animals.use()).toBe(true); expect(g.bag.count('wheat')).toBe(0)
  await t.run(7500); expect(g.bag.count('wheat')).toBe(2)
  expect(t.errors()).toEqual([])
  t.close()
}, 60_000)

test('behind the wolf an animal is fed and a block is placed, and the wolf gives way', async () => {
  const { a, ctx, g, p } = await solo({ ...EMPTY, animals: 8 }), { world } = g.land, { animals, bag } = g
  await a.run(4000)
  const [wolf] = living(ctx, 'wolf')
  for (const m of [...ctx.mobs.list]) if (m !== wolf) m.remove()
  const face = () => { p.teleport(near(g, 0, 0), 0); wolf.position.copy(p.position); wolf.position.z += 1.4 }
  for (const i of [0, 1]) g.nights.herd.spawn('woolly', near(g, i * 0.8, 2.6), { seed: 3 + i })
  bag.load(bag.slots.map(() => null)); bag.add('wheat', 2); bag.hold('wheat')
  for (const tame of [false, true]) { animals.tame = tame; face(); expect(animals.prompt()).toBe('Feed a pair') }
  expect(animals.use()).toBe(true); expect(bag.count('wheat')).toBe(0)
  // A block right where it stands.
  face()
  const [x, y, z] = world.cellAt({ x: wolf.position.x, y: wolf.position.y + 0.2, z: wolf.position.z })
  expect(world.taken(x, y, z)).toBe(false)
  world.set(x, y, z, 'cobble'); world.set(x, y + 1, z, 'cobble'); await a.run(600)
  expect(world.cellAt({ x: wolf.position.x, y: wolf.position.y + 0.2, z: wolf.position.z })).not.toEqual([x, y, z])
  expect(a.errors).toEqual([]); a.page.close()
}, 60_000)

test('the boat changes the pace only while he rows', async () => {
  const { a, ctx, g, p } = await solo({ ...EMPTY, animals: 0 }), { world } = g.land, [x, y, z] = world.cellAt(p.position)
  // The pace that a role of a match gives.
  p.speedScale = 1.3; await a.run(300); expect(p.speedScale).toBe(1.3)
  for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) { for (let v = 0; v < 4; v++) world.set(x + i, y + v, z + k, null); world.set(x + i, y - 1, z + k, 'water') }
  g.bag.add('boat', 1); g.bag.hold('boat'); p.teleport(world.center(x, y - 1, z), 0)
  expect(g.boat.use(true)).toBe(true); await a.run(100)
  expect(g.boat.riding).toBe(true); expect(p.speedScale).toBeCloseTo(1.3 * ctx.num('rowSpeed') / ctx.num('walkSpeed'), 6)
  expect(g.boat.use(false)).toBe(false); expect(g.boat.use(true)).toBe(true); await a.run(100)
  expect(g.boat.riding).toBe(false); expect(p.speedScale).toBe(1.3)
  expect(a.errors).toEqual([]); a.page.close()
}, 60_000)

test('the chance of the picture never gets into the run', async () => {
  // Our side plays a run again without drawing it. What is only seen and heard then takes other numbers.
  const built = await build('blocks', { manifest: params({ startHour: 17.4, animals: 10 }) })
  const play = async (other: boolean) => {
    let hits = 0
    const code = built.code.replace(/\bdice\(\) \{\s*return /, (q) => { hits++; return `${q}4242; return ` }).replace('random: Math.random,', (q) => { hits++; return other ? 'random: ((f) => () => 1 - f())(Math.random),' : q })
    expect(hits).toBe(2)
    const a = await alone({ ...built, code }, { seed: 11 }), ctx = a.ctx as Any, g = a.game as Any, step = g.update, rows: string[] = []
    g.update = (...r: Any[]) => { step.apply(g, r); if (Math.round(ctx.time.now * 60) % 60 === 0) rows.push(JSON.stringify([ctx.run.score, ctx.player.position.toArray(), ctx.player.health, ctx.mobs.list.map((m: Any) => [m.kind, m.position.toArray(), m.health])])) }
    a.page.post({ t: 'seed', seed: 777 }); await a.run(75_000)
    expect(a.errors).toEqual([]); a.page.close()
    return rows
  }
  const one = await play(false), two = await play(true)
  expect(one.length).toBeGreaterThan(60); expect(two.findIndex((r, i) => r !== one[i])).toBe(-1)
}, 60_000)
