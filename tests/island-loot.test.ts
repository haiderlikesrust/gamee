import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { templateFromWords } from '@/lib/server/ai/plan'
import { alone, build } from './room-kit'

// What lies on the island and where, counted over many matches, and which descriptions lead there.

const dir = path.resolve(import.meta.dirname, '../games/templates/royale').replaceAll('\\', '/')
const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'))
/** The island of the template with nobody on it. */
const EMPTY = { manifest, main: `import { defineGame } from '@ploot/engine'
import { prepare } from '${dir}/guns.js'
import { buildIsland } from '${dir}/island.js'
import { deal, spotsOf } from '${dir}/loot.js'
import { PLACES, SIZE } from '${dir}/land.js'
import { GUNS } from '${dir}/guns.js'
import manifest from './manifest.json'
export default defineGame({ manifest, log: { deal, spotsOf, PLACES, SIZE, GUNS, island: null }, async setup(ctx) { prepare(ctx); this.log.island = await buildIsland(ctx) }, startRun() {}, update() {} })` }

test('every place has guns within reach, the good ones lie where it is dangerous, and a start decides all of it', async () => {
  const g = await alone(await build(EMPTY as never), { seed: 1, bot: false }), ctx = g.ctx as any, { deal, spotsOf, PLACES, SIZE, GUNS, island } = (g as any).game?.log ?? (ctx.game ?? {}).log ?? {}
  expect(g.errors).toEqual([]); expect(island).toBeTruthy()
  const spots = spotsOf(island), rng = ctx.rng
  expect(SIZE).toBeGreaterThanOrEqual(400); expect(SIZE).toBeLessThanOrEqual(600)
  expect(spotsOf(island)).toEqual(spots)
  const at = (seed: number) => { const own = Object.create(ctx, { rng: { value: new rng.constructor(seed) } }); return deal(own, spots, manifest.params.loot) as any[] }
  expect(JSON.stringify(at(3))).toBe(JSON.stringify(at(3))); expect(JSON.stringify(at(3))).not.toBe(JSON.stringify(at(4)))
  const best = new Map<string, number>(), all = new Map<string, number>(); let least = 99
  for (let seed = 1; seed <= 40; seed++) {
    const things = at(seed), guns = things.filter((t) => GUNS[t.what])
    for (const p of PLACES) {
      const here = guns.filter((t) => Math.hypot(t.x - p.at[0], t.z - p.at[1]) < p.radius + 6)
      least = Math.min(least, here.length); all.set(p.id, (all.get(p.id) ?? 0) + here.length); best.set(p.id, (best.get(p.id) ?? 0) + here.filter((t) => t.grade === 2).length)
      expect(here.some((t) => t.free), `no gun a computer can reach at ${p.name}, start ${seed}`).toBe(true)
    }
    expect(guns.length).toBeGreaterThan(40); expect(things.every((t) => Number.isFinite(t.x + t.y + t.z))).toBe(true)
  }
  const share = (id: string) => best.get(id)! / all.get(id)!, ranked = [...PLACES].sort((a: any, b: any) => b.worth - a.worth).map((p: any) => p.id)
  if (process.env.SHOW) process.stderr.write(`${JSON.stringify(ranked.map((id) => [id, all.get(id)! / 40, share(id)]))}, at least ${least} guns at a place\n`)
  expect(least).toBeGreaterThanOrEqual(2)
  expect(share(ranked[0]!)).toBeGreaterThan(share(ranked.at(-1)!) * 1.4)
  g.page.close()
}, 60_000)

test('descriptions of a battle royale lead to the island, a shooter stays a shooter', () => {
  const kind = (t: string) => { const w = templateFromWords(t); return w.clear ? w.template : `${w.template}?` }
  for (const t of ['battle royale', 'fortnite', 'warzone', 'pubg', 'last one standing on an island', 'parachute onto an island, search houses, be the last one alive', 'squad battle royale for 24 players', 'the ring closes and only one is left']) expect([t, kind(t)]).toEqual([t, 'royale'])
  for (const t of ['a shooter where the last one wins', 'zombie shooter on an island', 'free for all shooter', 'team deathmatch in a village']) expect([t, kind(t).replace('?', '')]).toEqual([t, 'fps'])
})

test('the same things stand in the way on a phone, a computer and our server, or a run could not be played again', async () => {
  const lands: string[] = []
  for (const quality of [0, 1, 2]) {
    const g = await alone(await build({ manifest, main: EMPTY.main.replace('async setup(ctx) {', `async setup(ctx) { ctx.renderer.quality = ${quality};`) } as never), { seed: 1, bot: false }), { ways } = (g as any).game.log.island, { colliders } = (g.ctx as any).physics
    expect(g.errors).toEqual([])
    lands.push(JSON.stringify([...colliders].map((c: any) => [c.kind, c.pos.x, c.pos.y, c.pos.z, c.radius, c.hx, c.hz, c.height, c.tag])) + ways.ground.join('')); g.page.close()
  }
  expect(lands[0]!.length).toBeGreaterThan(100_000)
  expect(lands[1] === lands[0]).toBe(true); expect(lands[2] === lands[0]).toBe(true)
}, 90_000)
