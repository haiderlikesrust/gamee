import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { beforeAll, expect, test } from 'vitest'
import { Physics } from '../games/engine/physics'
import { alone, build } from './room-kit'

// Nothing to walk through, nothing that stands in a wall: the ground under the houses, the ways through their doors, the
// rocks around them, the water under the ship, and that all of it leaves a match the same on every quality.

const dir = path.resolve(import.meta.dirname, '../games/templates/royale').replaceAll('\\', '/')
const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'))
const EMPTY = { manifest, main: `import { defineGame } from '@ploot/engine'
import { prepare } from '${dir}/guns.js'
import { buildIsland } from '${dir}/island.js'
import { HOUSES } from '${dir}/land.js'
import manifest from './manifest.json'
export default defineGame({ manifest, log: { HOUSES, island: null }, async setup(ctx) { prepare(ctx); this.log.island = await buildIsland(ctx) }, startRun() {}, update() {} })` }
type House = [string, number, number, number, number, number]
let ph: any, HOUSES: House[]
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
/** A place in the frame of a house, a metres along its front and b metres deep. */
const at = ([, x, z, turn]: House, a: number, b: number) => [x + a * Math.cos(turn) + b * Math.sin(turn), z - a * Math.sin(turn) + b * Math.cos(turn)] as const

beforeAll(async () => {
  const g = await alone(await build(EMPTY as never), { seed: 1, bot: false })
  expect(g.errors).toEqual([]); ph = (g.ctx as any).physics; HOUSES = (g as any).game.log.HOUSES
}, 90_000)

test('the land lies level under every house: none comes through a floor and no corner hangs in the air', () => {
  const bad: string[] = []
  HOUSES.forEach((h, i) => {
    const [style, x, z, , W, D] = h, floor = ph.fieldAt(x, z) + 0.04; let top = -9, low = 9
    for (let a = -W / 2 + 0.2; a < W / 2; a += 0.3) for (let b = -D / 2 + 0.2; b < D / 2; b += 0.3) top = Math.max(top, ph.fieldAt(...at(h, a, b)) - floor)
    for (const a of [-1, 1]) for (const b of [-1, 1]) low = Math.min(low, ph.fieldAt(...at(h, (a * W) / 2, (b * D) / 2)) - floor)
    if (top > 0.05 || low < -0.3) bad.push(`house ${i} ${style} at ${x}, ${z}: land ${top.toFixed(2)} over the floor, lowest corner ${low.toFixed(2)}`)
  })
  expect(HOUSES.length).toBeGreaterThan(30); expect(bad).toEqual([])
})

test('every door lets a body through in three lanes from both sides, and is no step too high', () => {
  // The step before a door is the only thing 0.1 m high and 0.45 m deep.
  const steps = [...ph.colliders].filter((c: any) => c.kind === 'box' && c.tag === 'concrete' && Math.abs(c.height - 0.1) < 1e-6 && Math.min(c.hx, c.hz) > 0.22 && Math.min(c.hx, c.hz) < 0.23), bad: string[] = []
  expect(steps.length).toBeGreaterThanOrEqual(62)
  for (const c of steps as any[]) {
    const nx = Math.sin(c.turn), nz = Math.cos(c.turn), wide = c.hx * 2 - 0.5
    for (const s of [1, -1]) for (const o of [-1, 0, 1]) {
      const k = o * Math.max(0, wide / 2 - 0.45), px = c.pos.x + nz * k, pz = c.pos.z - nx * k, from = [px + nx * s * 1.7, pz + nz * s * 1.7], to = [px - nx * s * 1.7, pz - nz * s * 1.7]
      const p = V(from[0]!, Math.max(ph.groundAt(from[0], from[1], c.minY + 0.9, 0.3), ph.fieldAt(from[0], from[1])), from[1]!), v = V(0, 0, 0); let on = true, vy = 0, left = 9
      for (let t = 0; t < 150 && left > 0.25; t++) { const dx = to[0]! - p.x, dz = to[1]! - p.z; left = Math.hypot(dx, dz); v.set((dx / left) * 4.6, on ? -0.4 : vy, (dz / left) * 4.6); on = ph.moveCharacter(p, v, 1 / 60, { radius: 0.38, height: 1.8, grounded: on }).grounded; vy = on ? 0 : vy - 1 / 3 }
      if (left > 0.5) bad.push(`door at ${c.pos.x.toFixed(1)}, ${c.pos.z.toFixed(1)}, side ${s}, lane ${o}: stops ${left.toFixed(2)} m before`)
    }
  }
  expect(bad).toEqual([])
}, 60_000)

test('no rock lies in a house, and the ship and the outer half of the pier have water under them', () => {
  const rocks = ([...ph.colliders] as any[]).filter((c) => c.tag === 'rock')
  expect(rocks.length).toBeGreaterThan(80)
  for (const c of rocks) for (const h of HOUSES) { const s = Math.sin(h[3]), k = Math.cos(h[3]), dx = c.pos.x - h[1], dz = c.pos.z - h[2]; expect(Math.max(Math.abs(dx * k - dz * s) - h[4] / 2, Math.abs(dx * s + dz * k) - h[5] / 2), `rock at ${c.pos.x}, ${c.pos.z}`).toBeGreaterThan(0.4) }
  for (let x = 204.1; x <= 235.1; x += 0.5) for (let z = 21.9; z <= 29.1; z += 0.4) expect(ph.fieldAt(x, z), `under the ship at ${x}, ${z}`).toBeLessThan(-1.9)
  for (let x = 217.6; x <= 240; x += 0.5) expect(ph.fieldAt(x, 18), `under the pier at ${x}`).toBeLessThan(-1.9)
})

test('a roof made of thin ramps lets shots and balls pass below it, a solid one does not', () => {
  const own = new Physics(), thin = own.add({ kind: 'ramp', size: [4, 2, 4], at: [0, 3, 0], thick: 0.2 } as never) as any, solid = own.add({ kind: 'ramp', size: [4, 2, 4], at: [20, 3, 0] } as never) as any
  const up = (x: number) => own.raycast(V(x, 0, 1), V(0, 1, 0), 20)!, down = (x: number) => own.raycast(V(x, 9, 1), V(0, -1, 0), 20)!
  // Halfway between the middle and the high end the slope lies at 4.5.
  expect(up(20).distance).toBeCloseTo(3, 2); expect(up(0).distance).toBeCloseTo(4.3, 2)
  expect(down(20).distance).toBeCloseTo(4.5, 2); expect(down(0).distance).toBeCloseTo(4.5, 2)
  const free = (x: number) => !own.sphereContact(V(x, 3.6, 1), 0.2); expect(free(0)).toBe(true); expect(free(20)).toBe(false)
  expect(own.sphereContact(V(0, 4.55, 1), 0.2)).toBe(true); expect(thin.thick).toBe(0.2); expect(solid.thick).toBe(0)
})

test('the same start gives all 24 the same places, health and points on the lowest and the highest quality', async () => {
  const runs: string[][] = []
  for (const quality of [0, 2]) {
    const built = await build('royale'), [first, name] = /await (\w+)\.loading\("Getting everybody ready"/.exec(built.code)!
    expect(built.code.split(first)).toHaveLength(2)
    const g = await alone({ ...built, code: built.code.replace(first, `${name}.renderer.quality = ${quality}; ${first}`) }, { seed: 4, bot: true }), c = g.ctx as any, all: string[] = []
    await g.run(1500); expect(c.room.seats).toHaveLength(24)
    for (let i = 0; i < 90 && c.run.active; i++) {
      await g.run(2000)
      expect(c.renderer.quality).toBe(quality)
      const n = (x: number) => Math.round((x ?? 0) * 1000), bodies = ([...c.physics.colliders] as any[]).filter((q) => q.kind === 'capsule')
      all.push(JSON.stringify([bodies.map((q) => [q.tag, n(q.pos.x), n(q.pos.y), n(q.pos.z)]), c.mobs.list.map((m: any) => n(m.health)), n(c.player.health), n(c.player.position.x), n(c.player.position.y), n(c.player.position.z), n(c.run.score), c.room.seats.map((s: any) => [n(s.score), !!s.out])]))
    }
    expect(g.errors).toEqual([]); if (process.env.SHOW) console.log(quality, all.length * 2, 's', all.at(-1)!.slice(0, 900)); runs.push(all); g.page.close()
  }
  expect(runs[0]!.length).toBeGreaterThan(20); expect(runs[1]).toEqual(runs[0])
}, 600_000)

test('whoever stands on furniture with his head at the ceiling is not thrown through the wall', () => {
  const tops = ([...ph.colliders] as any[]).filter((c) => c.kind === 'box' && c.tag === 'wood' && c.solid && c.height > 0.7 && c.height < 2.2 && HOUSES.some((h) => Math.hypot(h[1] - c.pos.x, h[2] - c.pos.z) < Math.max(h[4], h[5]) * 0.6)), bad: string[] = [], p = V(0, 0, 0), v = V(0, 0, 0)
  let low = 0
  for (const c of tops) for (let k = 0; k < 8; k++) {
    p.set(c.pos.x, c.minY + c.height, c.pos.z); let on = true
    // Only where somebody can stand: nothing solid from his shins to his chest.
    if ([0.4, 0.9, 1.2].some((h) => ph.overlap(V(p.x, p.y + h, p.z), 0.36, ['world', 'prop']).some((o: any) => o.solid && o !== c))) continue
    if (ph.overlap(V(p.x, p.y + 1.7, p.z), 0.2, ['world']).some((o: any) => o.solid)) low++
    for (let i = 0; i < 8; i++) { const x = p.x, z = p.z; v.set(Math.sin(k * 0.785) * 4.6, on ? -0.4 : v.y - 0.33, Math.cos(k * 0.785) * 4.6); on = ph.moveCharacter(p, v, 1 / 60, { radius: 0.38, height: 1.8, grounded: on }).grounded; const d = Math.hypot(p.x - x, p.z - z); if (d > 0.5) { bad.push(`${d.toFixed(2)} m in one step from ${x.toFixed(2)}, ${z.toFixed(2)}`); break } }
  }
  expect(low).toBeGreaterThan(0); expect(bad).toEqual([])
})
