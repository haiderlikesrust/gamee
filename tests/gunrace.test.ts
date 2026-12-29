import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { build } from 'esbuild'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { bundle } from '../src/lib/server/ai/policy'
import { manifestSchema } from '../src/lib/types'

// The armed race: the race of motorsport as it is, and guns on top. Here the real rules drive on the real road, without a picture.
const root = fileURLToPath(new URL('..', import.meta.url)), at = (id: string, f = '') => path.join(root, 'games/templates', id, f), D = 1 / 60, tmp = mkdtempSync(path.join(tmpdir(), 'gunrace-'))
let s: any, road: any
beforeAll(async () => {
  const file = path.join(tmp, 'stage.mjs'), contents = "export * from './motorsport-stage.js'\nexport { createGuns, FILL, GUN } from '../games/templates/gunrace/cargun.js'\nexport { createHunt, HUNT, PAY } from '../games/templates/gunrace/hunt.js'"
  await build({ stdin: { contents, resolveDir: path.join(root, 'tests') }, bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'error', define: { TESTER: 'false' }, alias: { '@ploot/engine': path.join(root, 'games/engine/index.ts') } })
  s = await import(/* @vite-ignore */ pathToFileURL(file).href); s.useLand(inflateRawSync(readFileSync(path.join(root, 'public/game-assets/real/race/land.bin')))); road = s.road()
}, 60_000)
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const manifest = manifestSchema.parse(JSON.parse(readFileSync(at('gunrace', 'manifest.json'), 'utf8')))
/** A race in which the own car drives by itself and holds the trigger when() somebody is marked. */
function armed(o: { n?: number; laps?: number; seed?: number; level?: string; hunt?: object; when?: (h: any) => boolean } = {}) {
  const f = s.field(road, { n: o.n ?? 8, me: true, laps: o.laps ?? 1, seed: o.seed ?? 1, level: o.level }), h = s.createHunt(f.ctx, f.race, o.hunt), heard: any[] = [], mind = s.character(new s.Rng(5), 0, 0.97, road.length, 9), out = [0, 0, 0, 0]
  for (const k of ['shot', 'hit', 'out', 'beaten', 'in', 'full']) h.on(k, (...a: any[]) => heard.push([k, f.race.t, ...a]))
  const when = o.when ?? ((x: any) => !!x.mark)
  return { ...f, h, heard, step() { f.step((e: any, race: any) => { s.drive(e.craft, race.plan, mind, race.cars.map((q: any) => q.craft), out); e.craft.command(...out) }); h.update(D, when(h)) }, go(seconds: number, stop?: () => boolean) { for (let i = 0; i < seconds / D && !f.race.over; i++) { this.step(); if (stop?.()) return true } return false } }
}
/** Puts a car on the middle of the road, m metres after the start of the course, and lets it stand. */
const put = (c: any, m: number, side = 0) => { const p = road.point(m, side, new s.THREE.Vector3()), i = Math.round(m / road.step) % road.count, a = road.point(m + 2, side, new s.THREE.Vector3()); c.position.copy(p); c.forward.copy(a.sub(p).normalize()); c.spot.i = i; c.spot.s = m; c.velocity.set(0, 0, 0) }

test('everything but main.js, the texts and the guns is the race of motorsport, byte by byte', () => {
  const js = (id: string) => readdirSync(at(id)).filter((f) => f.endsWith('.js')).sort(), old = js('motorsport')
  expect(js('gunrace').filter((f) => !old.includes(f))).toEqual(['cargun.js', 'hunt.js', 'sight.js']); expect(old).toHaveLength(20)
  for (const f of old) if (f !== 'main.js') expect(readFileSync(at('gunrace', f)).equals(readFileSync(at('motorsport', f))), f).toBe(true)
})

test('it builds, it is for one player, and every dial and moment is really used', async () => {
  const b = await bundle(at('gunrace')); expect('errors' in b ? b.errors : []).toEqual([])
  expect(manifest).not.toHaveProperty('match'); expect(manifest.rooms).toEqual([]); expect(manifest.scoring.together).toBeUndefined()
  const main = readFileSync(at('gunrace', 'main.js'), 'utf8'); for (const d of ['gunPower', 'rounds', 'shootBack', 'laps', 'rivals']) { expect(manifest.dials!.map((x) => x.key)).toContain(d); expect(main).toContain(`ctx.num('${d}')`) }
  for (const k of ['enemy-beaten', 'chain-four']) { expect(manifest.moments!.map((x) => x.key)).toContain(k); expect(main).toContain(`ctx.moment('${k}'`) }
})

describe('the guns', () => {
  test('hit what is in front of the nose, not what is beside, behind or too far', () => {
    const f = s.field(road, { n: 2, me: true }), g = s.createGuns(f.ctx, f.race, {}), [me, he] = f.race.own === f.race.cars[0] ? f.race.cars : [f.race.cars[1], f.race.cars[0]], see = (m: number, side = 0) => { put(me.craft, 400); put(he.craft, 400 + m, side); return g.aim(me, [he]) === he }
    expect([see(10), see(40), see(100)]).toEqual([true, true, true]); expect([see(-12), see(140), see(8, 5), see(12, -5)]).toEqual([false, false, false, false])
  })
  test('take less the further it is, twice as much at double strength', () => {
    const f = s.field(road, { n: 2, me: true }), g = s.createGuns(f.ctx, f.race, {}), two = s.createGuns(f.ctx, f.race, { power: 2 })
    expect(g.damage(10)).toBe(s.GUN.damage); expect(g.damage(80)).toBeLessThan(s.GUN.damage); expect(g.damage(120)).toBeCloseTo(s.GUN.damage * s.GUN.weak); expect(two.damage(60)).toBeCloseTo(2 * g.damage(60))
  })
  test('do not shoot through the land where the road turns', () => {
    // Along the whole lap: whoever is marked has the straight line to him between the edges of the road.
    const f = s.field(road, { n: 2, me: true }), g = s.createGuns(f.ctx, f.race, {}), [a, b] = f.race.cars, spot = { i: -1 } as any; let free = 0, shut = 0
    for (let m = 0; m < road.length - 200; m += 40) { put(a.craft, m); put(b.craft, m + 100); if (!g.clear(a.craft, b.craft)) { shut++; continue } free++
      for (let k = 0.1; k < 0.95; k += 0.1) { const x = a.craft.position.x + (b.craft.position.x - a.craft.position.x) * k, z = a.craft.position.z + (b.craft.position.z - a.craft.position.z) * k; spot.i = a.craft.spot.i; road.at(x, z, spot); expect(Math.abs(spot.side)).toBeLessThan((spot.side > 0 ? road.faceL : road.faceR)[spot.i] + 1.5) } }
    expect(free).toBeGreaterThan(40); expect(shut).toBeGreaterThan(10)
  })
  test('fire eleven a second, run empty, and are full again four times a lap', () => {
    const r = armed({ n: 1, hunt: { rounds: 40 }, when: () => true }); r.go(18); const first = r.heard.filter(([k]: any) => k === 'shot'); expect(first).toHaveLength(40); expect(first[39][1] - first[0][1]).toBeCloseTo(39 / 11, 1); expect(r.h.left).toBe(0)
    r.go(200); expect(r.heard.filter(([k]: any) => k === 'full')).toHaveLength(4); expect(r.race.own.time).toBeGreaterThan(0); expect(r.h.total).toBe(0)
  })
})

describe('who is hit', () => {
  test('nobody shoots before the grid is away', () => { const r = armed({ when: () => true, hunt: { back: 2 } }); r.go(12); expect(r.race.t).toBeGreaterThan(8); for (const [, t] of r.heard) expect(t).toBeGreaterThanOrEqual(s.HUNT.free) })
  test('a rival with no armour left spins out, comes back on the road after a moment, and drives home', () => {
    const r = armed(); expect(r.go(60, () => r.heard.some(([k]: any) => k === 'beaten'))).toBe(true)
    const [, t, e] = r.heard.find(([k]: any) => k === 'beaten')!, speed = e.craft.speed; expect(r.h.out(e)).toBeGreaterThan(2.4); expect(Math.abs(e.craft.w.y)).toBeGreaterThan(1.5); expect(r.h.total).toBe(120)
    r.go(1.5); expect(e.craft.speed).toBeLessThan(speed * 0.75); r.go(1.6); const [, back] = r.heard.find(([k, , x]: any) => k === 'in' && x === e)!; expect(back - t).toBeCloseTo(s.HUNT.out, 1); expect(r.h.armour(e)).toBe(1); expect(Math.abs(e.craft.spot.side)).toBeLessThan(6)
    r.go(260); expect(e.time).toBeGreaterThan(0)
  })
  test('the same for the player: out, dark, back on the road, and the race goes on', () => {
    // Rivals are too soft for that, so their guns are made stronger.
    const r = armed({ hunt: { back: 2, power: 8 }, when: () => false }), e = r.race.own; expect(r.go(200, () => r.h.out(e) > 0)).toBe(true)
    r.go(2.4); expect(r.h.out(e)).toBeGreaterThan(0); r.go(1.2); expect(r.h.out(e)).toBe(0); expect(r.h.armour(e)).toBeGreaterThan(0.9); r.go(1); expect(Math.abs(e.craft.spot.side)).toBeLessThan(8); const way = e.way; r.go(6); expect(e.way).toBeGreaterThan(way + 40)
    r.go(300); expect(e.time).toBeGreaterThan(0); expect(r.h.beaten).toBe(0)
  })
  test('armour mends itself when nobody shoots for a while', () => {
    let on = true; const r = armed({ when: (h) => on && !!h.mark }); r.go(40, () => r.heard.filter(([k]: any) => k === 'hit').length >= 5); on = false; const e = r.heard.find(([k]: any) => k === 'hit')![2]; expect(r.h.armour(e)).toBeLessThan(0.9); r.go(9); expect(r.h.armour(e)).toBe(1); expect(e.craft.body).toBe(1)
  })
  test('rivals shoot back softly at 1, harder at 2, never at 0', () => {
    const lost = (back: number) => { let n = 0; for (const seed of [1, 2, 3]) { const r = armed({ hunt: { back }, when: () => false, seed }); r.go(200); n += r.heard.filter(([k, , e]: any) => k === 'hit' && e === r.race.own).length } return n }, all = [lost(0), lost(1), lost(2)]
    expect(all[0]).toBe(0); expect(all[1]).toBeGreaterThan(5); expect(all[2]).toBeGreaterThan(all[1]!)
  }, 60_000)
})

describe('what it is worth', () => {
  test('the player that only drives and holds the trigger beats a rival within a minute', () => { for (const seed of [1, 2, 3]) { const r = armed({ seed }); expect(r.go(60, () => r.h.beaten > 0)).toBe(true) } }, 30_000)
  test('the same car pays once in eight seconds, and a lap pays twelve times at most', () => {
    // Guns that beat somebody with every hit.
    const r = armed({ laps: 2, hunt: { power: 30, rounds: 99999 } }), at = new Map(); r.go(400); const got = r.heard.filter(([k]: any) => k === 'beaten'); expect(got.length).toBeGreaterThan(24)
    for (const [, t, e, , n] of got) if (n > 0) { if (at.has(e)) expect(t - at.get(e)).toBeGreaterThanOrEqual(s.PAY.again - 0.02); at.set(e, t); expect(n).toBeLessThanOrEqual(240) }
    expect(got.filter(([, , , , n]: any) => n > 0).length).toBeLessThanOrEqual(24); expect(r.h.total).toBe(got.reduce((q: number, [, , , , n]: any) => q + n, 0))
    // Never more than the manifest allows, wherever somebody stops, also with the best place in the group and with a perfect drive on top.
    const { maxPerSecond } = manifest.scoring; let sum = 0; for (const [, t, , , n] of got) { sum += n; expect(1.5 * (sum / t + 57)).toBeLessThan(maxPerSecond) }
  }, 30_000)
  test('the most points of the longest race fit under the limit of a run', () => {
    const laps = manifest.dials!.find((d) => d.key === 'laps')!.max, { PAY } = s, most = PAY.lap * PAY.beat * (1 + PAY.more * (PAY.most - 1)); expect(most).toBe(2880); expect(1.5 * laps * (8716 + most)).toBeLessThanOrEqual(manifest.scoring.maxPerRun)
  })
  test('the same drive and the same shots give the same points and the same race', () => {
    const say = () => { const r = armed({ seed: 4 }); r.go(100); return JSON.stringify([r.h.total, r.h.beaten, r.h.left, r.race.cars.map((e: any) => [e.craft.position.x, e.craft.position.z, r.h.armour(e)]), r.heard.map(([k, t]: any) => [k, t])]) }
    const first = say(); expect(first.length).toBeGreaterThan(2000); expect(say()).toBe(first)
  }, 30_000)
  test('guns that nobody uses change nothing about the race', () => {
    const bare = s.field(road, { n: 8, me: true, laps: 1, seed: 6 }), r = armed({ seed: 6, hunt: { back: 0 }, when: () => false }), mind = s.character(new s.Rng(5), 0, 0.97, road.length, 9), out = [0, 0, 0, 0]
    for (let i = 0; i < 60 * 40; i++) { bare.step((e: any, race: any) => { s.drive(e.craft, race.plan, mind, race.cars.map((q: any) => q.craft), out); e.craft.command(...out) }); r.step() }
    expect(r.race.cars.map((e: any) => e.craft.position.toArray())).toEqual(bare.race.cars.map((e: any) => e.craft.position.toArray()))
  }, 30_000)
})
