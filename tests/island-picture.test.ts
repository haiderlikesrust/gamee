import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { alone, build } from './room-kit'

// What the island draws: enough, but never less than what can be seen. Nobody is on it, and the camera is ours.

const dir = path.resolve(import.meta.dirname, '../games/templates/royale').replaceAll('\\', '/')
const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'))
const EMPTY = { manifest, main: `import { defineGame, THREE } from '@ploot/engine'
import { prepare } from '${dir}/guns.js'
import { buildIsland } from '${dir}/island.js'
import { prepareLoot, spotsOf } from '${dir}/loot.js'
import { HOUSES } from '${dir}/land.js'
import manifest from './manifest.json'
export default defineGame({ manifest, log: { spotsOf, THREE, HOUSES, island: null }, async setup(ctx) { prepare(ctx); this.log.island = await buildIsland(ctx); prepareLoot(ctx) }, startRun() {}, update() {} })` }
const visit = async () => {
  const g = await alone(await build(EMPTY as never), { seed: 1, bot: false }), ctx = g.ctx as any, { island, spotsOf, THREE, HOUSES } = (g as any).game.log
  const part = (name: string) => ctx.scene.children.find((c: any) => c.name === name), woods = part('woods'), grass = part('foliage'), hooks = [woods, grass].map((o) => o.children.at(-1))
  /** Stands somewhere, so high over the land, and looks so far around and up. */
  const look = (x: number, z: number, high: number, turn: number, up = 0) => { const c = ctx.camera, y = Math.max(0, island.height(x, z)) + high; c.position.set(x, y, z); c.lookAt(x + Math.sin(turn) * 9, y + up * 9, z + Math.cos(turn) * 9); c.updateMatrixWorld(true); for (const h of hooks) h.updateMatrixWorld(true) }
  expect(g.errors).toEqual([])
  return { g, ctx, island, spotsOf, THREE, HOUSES, woods, grass, look }
}
/** The trees a mesh draws now, by where they stand. */
const drawn = (x: any) => { const l = new Set<string>(), a = x.instanceMatrix.array; for (let i = 0; i < x.count; i++) l.add(`${a[i * 16 + 12].toFixed(2)} ${a[i * 16 + 14].toFixed(2)}`); return l }

test('trunks and branches are solid from outside, not seen through to their far side', async () => {
  const { g, woods } = await visit(); let looked = 0
  for (const x of woods.children) {
    // Leaves are cards that show both sides.
    if (!x.geometry || !x.name || x.name.includes('shadow') || x.material.side !== 0) continue
    const { position: p, normal: n } = x.geometry.attributes, idx = x.geometry.index; let out = 0, all = 0
    for (let i = 0; i < idx.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => idx.getX(i + k)) as [number, number, number], u = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a)] as const, v = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a), p.getZ(c) - p.getZ(a)] as const
      const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const; if (Math.hypot(...f) < 1e-9) continue
      all++; if (f[0] * (n.getX(a) + n.getX(b) + n.getX(c)) + f[1] * (n.getY(a) + n.getY(b) + n.getY(c)) + f[2] * (n.getZ(a) + n.getZ(b) + n.getZ(c)) > 0) out++
    }
    looked++; expect(out / all, x.name).toBeGreaterThan(0.97)
  }
  expect(looked).toBeGreaterThan(5); g.page.close()
}, 60_000)

test('no tree and no shadow of a tree is missing, however the head turns, and the maps near the eye draw only what is in them', async () => {
  const { g, ctx, woods, look, THREE } = await visit(), trees = woods.children.filter((x: any) => x.geometry && / simple$|^(oak|birch|bush|timber|pine)$/.test(x.name)), shades = woods.children.filter((x: any) => / shadow$/.test(x.name)); let saw = 0, less = 0, thrown = 0
  for (const [x, z] of [[60, -60], [-20, -70], [70, 60]] as const) for (let a = 0; a < 6.3; a += 0.5) {
    // Just below the step at which the lists are made again.
    look(x + 5, z, 1.66, a); look(x, z, 1.66, a); look(x, z, 1.66, a + 0.065)
    const m = new THREE.Matrix4().multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse.copy(ctx.camera.matrixWorld).invert()), sees = new THREE.Frustum().setFromProjectionMatrix(m), now = trees.map((t: any) => drawn(t))
    // Look all around: whatever is found then and stands in the picture had to be in the lists already.
    const all = trees.map(() => new Set<string>()); for (let k = 0; k < 8; k++) { look(x, z, 1.66, a + 0.065 + k * 0.785); trees.forEach((t: any, i: number) => { for (const s of drawn(t)) all[i]!.add(s) }) }
    all.forEach((l: Set<string>, i: number) => { for (const s of l) { const [tx, tz] = s.split(' ').map(Number) as [number, number]; if (sees.containsPoint(new THREE.Vector3(tx, ctx.camera.position.y, tz))) { saw++; expect(now[i].has(s), `${trees[i].name} at ${s}, looking ${a.toFixed(1)}`).toBe(true) } } })
    look(x + 5, z, 1.66, a); look(x, z, 1.66, a)
    // The maps lie as the sun shines, squares around a point ahead.
    const e = ctx.camera.matrixWorld.elements, ahead = new THREE.Vector3(-e[8], -e[9], -e[10]), sun = new THREE.Vector3().copy(ctx.sky.sunDirection)
    for (const reach of [8, 30, 115]) {
      const r = reach * 0.8, at = ctx.camera.position.clone().addScaledVector(ahead, reach * 0.55), cam = new THREE.OrthographicCamera(-r, r, r, -r, 1, 500); cam.position.copy(at).addScaledVector(sun, 200); cam.lookAt(at); cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert()
      const pv = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
      for (const t of shades) {
        const most = t.count; if (!most) continue
        t.onBeforeShadow(null, t, ctx.camera, cam, t.geometry, t.customDepthMaterial, null); const kept = t.count; thrown += kept; less += most - kept
        for (let i = kept; i < most; i++) { const o = i * 16, tm = t.instanceMatrix.array, c = new THREE.Vector3(tm[o + 12], tm[o + 13] + 2, tm[o + 14]).applyMatrix4(pv); expect(Math.abs(c.x) < 1 && Math.abs(c.y) < 1, `the shadow of ${t.name} is cut off at ${reach} m`).toBe(false) }
        t.count = most
      }
    }
  }
  expect(saw).toBeGreaterThan(200); expect(thrown).toBeGreaterThan(200); expect(less).toBeGreaterThan(200); g.page.close()
}, 90_000)

test('grass grows where he looks and costs nothing from the air', async () => {
  const { g, grass, look } = await visit(), layers = grass.children.filter((x: any) => x.geometry), count = () => layers.reduce((n: number, x: any) => n + (x.visible ? (x.geometry.instanceCount * x.geometry.index.count) / 3 : 0), 0)
  look(2, 101, 1.66, 1); const near = count(), plots = layers.map((x: any) => new Set(Array.from({ length: x.geometry.instanceCount / x.geometry.getAttribute('iPlot').meshPerAttribute }, (_, i) => [0, 1, 2].map((k) => x.geometry.getAttribute('iPlot').array[i * 3 + k]).join())))
  expect(near).toBeGreaterThan(20_000); expect(near).toBeLessThan(260_000)
  // Every plot stands in the list once, or its tufts were drawn twice.
  layers.forEach((x: any, i: number) => expect(plots[i]!.size).toBe(x.geometry.instanceCount / x.geometry.getAttribute('iPlot').meshPerAttribute))
  look(2, 101, 60, 1, -0.5); expect(count()).toBe(0); g.page.close()
}, 60_000)

test('things lie on the floor and not in it, without a column of light over them', async () => {
  const { g, ctx, island, spotsOf } = await visit(), spots = spotsOf(island) as { x: number; y: number; z: number }[]
  expect(spots.length).toBeGreaterThan(150)
  for (const s of spots) { const floor = ctx.physics.groundAt(s.x, s.z, s.y + 0.6); if (Math.abs(floor - s.y) < 0.4) expect(Math.abs(floor - s.y), `at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`).toBeLessThan(0.05) }
  const loot = ctx.scene.children.filter((c: any) => c.name.startsWith('loot')); expect(loot.length).toBeGreaterThan(10)
  // Only the short flash over the grass adds light.
  expect(loot.filter((c: any) => c.material?.blending === 2).map((c: any) => c.name)).toEqual(['loot star']); g.page.close()
}, 60_000)

test('what lies in the wood and on the beach is only a picture, and never inside a house', async () => {
  const { g, ctx, woods, look, HOUSES } = await visit(), lying = woods.children.filter((c: any) => c.name.startsWith('litter '))
  expect(lying.map((x: any) => x.name.split(' ')[1]).sort()).toEqual(['log', 'stone', 'stump', 'twig'])
  const seen = new Set<string>()
  for (const [, hx, hz, turn, w, d] of HOUSES as [string, number, number, number, number, number][]) {
    look(hx, hz, 1.7, 0); woods.children.forEach((c: any) => c.onBeforeRender?.call(c)); ctx.scene.updateMatrixWorld()
    for (const x of lying) for (const at of drawn(x)) {
      seen.add(x.name); const [px, pz] = at.split(' ').map(Number) as [number, number], s = Math.sin(turn), c = Math.cos(turn), a = Math.abs((px - hx) * c - (pz - hz) * s), b = Math.abs((px - hx) * s + (pz - hz) * c)
      expect(a < w / 2 && b < d / 2, `${x.name} in the house at ${hx}, ${hz}`).toBe(false)
    }
  }
  expect(seen.size).toBe(4); g.page.close()
}, 60_000)

test('litter, furrows and paint change nothing that decides a match', async () => {
  const state = async (more: boolean) => {
    const main = `import { building, defineGame, forest, terrain } from '@ploot/engine'
import manifest from './manifest.json'
export default defineGame({ manifest, setup(ctx) {
  const land = terrain(ctx, { size: 200, seed: 4, hills: 8 }); ${more ? "land.plough([{ at: [40, 0], size: [20, 20] }]); land.clear((x, z) => (Math.hypot(x, z) < 20 ? 0.5 : 0));" : ''}
  building(ctx, { style: 'oldtown', at: [0, land.height(0, 0), 0], seed: 7, damage: 0.12${more ? ", tint: '#b5a17b'" : ''} })
  forest(ctx, { terrain: land, count: 200, seed: 5${more ? ', litter: true' : ''} })
}, startRun() {}, update() {} })`
    const g = await alone(await build({ manifest, main } as never), { seed: 1, bot: false }), c = g.ctx as any; expect(g.errors).toEqual([])
    const solids = [...c.physics.colliders].map((q: any) => [q.kind, q.tag, q.solid, q.pos.x, q.pos.y, q.pos.z, q.hx, q.hz, q.height, q.radius, q.turn].join(' ')), land: number[] = []
    for (let x = -90; x < 91; x += 9) for (let z = -90; z < 91; z += 9) land.push(c.physics.fieldAt(x, z))
    const out = { solids, land, dice: c.rng.s }; g.page.close(); return out
  }
  const plain = await state(false); expect(plain.solids.length).toBeGreaterThan(50); expect(await state(true)).toEqual(plain)
}, 60_000)

test('the tar of a yard closes up to the straight end of a road', async () => {
  const main = `import { defineGame, terrain } from '@ploot/engine'
import manifest from './manifest.json'
export default defineGame({ manifest, setup(ctx) { terrain(ctx, { size: 200, seed: 4, hills: 0, roads: [{ points: [[0, 0], [60, 0]], width: 8 }, { points: [[-12, 0], [12, 0]], width: 20, lines: false }] }) }, startRun() {}, update() {} })`
  const g = await alone(await build({ manifest, main } as never), { seed: 1, bot: false }); let before = 0, on = 0
  // The fourth number is how far it is to an older road. Under zero there is no tar of the yard.
  ;(g.ctx as any).scene.traverse((o: any) => { const a = o.geometry?.getAttribute?.('aRoad'), p = a && o.geometry.getAttribute('position'); if (!a) return; for (let i = 0; i < a.count; i++) if (Math.abs(p.getZ(i)) < 3 && a.getW(i) < 9) { const x = p.getX(i); if (x < -0.5 && x > -3) { before++; expect(a.getW(i)).toBeGreaterThan(0) } else if (x > 1) { on++; expect(a.getW(i)).toBeLessThan(0) } } })
  expect(g.errors).toEqual([]); expect(before).toBeGreaterThan(0); expect(on).toBeGreaterThan(0); g.page.close()
}, 60_000)

test('no two painted neighbours of a kind look the same', async () => {
  const { g, HOUSES } = await visit(), code = readFileSync(`${dir}/island.js`, 'utf8'), from = code.indexOf('const PAINT = {'), body = code.slice(from, code.indexOf('\n}\n', from) + 2), at = code.indexOf('  const painted = []'), rule = code.slice(at, code.indexOf('  const houses = HOUSES.map', at))
  const paint = new Function(`${body}; ${rule}; return paint`)() as (h: unknown[], i: number) => string | undefined, all = (HOUSES as [string, number, number][]).map((h, i) => ({ style: h[0], x: h[1], z: h[2], c: paint(h, i) }))
  expect(new Set(all.map((h) => h.c)).size).toBeGreaterThan(12)
  for (const a of all) for (const b of all) if (a !== b && a.c && a.style === b.style && Math.hypot(a.x - b.x, a.z - b.z) < 25) expect(a.c, `${a.style} at ${a.x}, ${a.z} and ${b.x}, ${b.z}`).not.toBe(b.c)
  g.page.close()
}, 60_000)

test('a yard is worn soil and not a hole, and the ground shows no streaks of rain', async () => {
  const main = `import { defineGame, terrain, THREE } from '@ploot/engine'
import manifest from './manifest.json'
export default defineGame({ manifest, log: { THREE }, setup(ctx) { terrain(ctx, { size: 200, seed: 4, hills: 0, roads: [{ points: [[-60, 40], [60, 40]], width: 8 }, { points: [[-40, 0], [40, 0]], width: 20, lines: false }] }) }, startRun() {}, update() {} })`
  const g = await alone(await build({ manifest, main } as never), { seed: 1, bot: false }), { THREE } = (g as any).game.log, seen = new Map<string, any>(); expect(g.errors).toEqual([])
  ;(g.ctx as any).scene.traverse((o: any) => {
    const m = o.material; if (!m?.onBeforeCompile || !o.geometry) return
    const s = { uniforms: {} as Record<string, { value: any }>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader }; m.onBeforeCompile(s, { domElement: { addEventListener() {} } })
    if (o.geometry.getAttribute('aRoad')) seen.set(s.fragmentShader.includes('#define YARD') ? 'yard' : 'road', s); else if (s.uniforms.tLie) seen.set('land', s)
  })
  expect([...seen.keys()].sort()).toEqual(['land', 'road', 'yard'])
  // The third channel of the noise runs in streaks, for rain on walls. It is mixed from the others before anything reads it.
  for (const [name, s] of seen) for (const m of ['m1', 'm2', 'm3']) { const first = s.fragmentShader.search(new RegExp(`\\b${m}\\.b\\b`)); if (first >= 0) expect(s.fragmentShader.slice(first, first + 20), `${name} ${m}`).toMatch(/^m\d\.b = mix\(m\d\.a/) }
  // Land lies low under the thick tar of a road, and hardly lower under the worn tar of a yard, or its holes were pits.
  const { value: lie } = seen.get('land').uniforms.tLie, { value: grid } = seen.get('land').uniforms.uGrid, n = lie.image.width, low = (x: number, z: number) => lie.image.data[(Math.round((z - grid.y) / grid.z) * n + Math.round((x - grid.x) / grid.z)) * 4 + 3]
  expect(low(0, 40)).toBeGreaterThan(200); expect(low(0, 0)).toBeGreaterThan(20); expect(low(0, 0)).toBeLessThan(90); g.page.close()
}, 60_000)

test('the rim of a gun at his feet or behind him never covers the screen', async () => {
  const { g, ctx, THREE } = await visit(), rims = ctx.scene.children.filter((c: any) => c.material?.customProgramCacheKey?.() === 'loot-rim'); expect(rims.length).toBeGreaterThan(5)
  const s = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader }; rims[0].material.onBeforeCompile(s, null)
  // How far a point is pushed back: by its distance from the eye, which is zero beside him and under zero behind him.
  const push = /mvPosition\.xyz \*= ([^;]*away[^;]*);/.exec(s.vertexShader)![1]!, by = new Function('away', 'max', `return ${push}`) as (away: number, max: typeof Math.max) => number
  for (let away = -4; away < 4; away += 0.01) { const f = by(away, Math.max); expect(f, `${away.toFixed(2)} m before him`).toBeGreaterThan(1); expect(f).toBeLessThan(1.2) }
  g.page.close()
}, 60_000)
