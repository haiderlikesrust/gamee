import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Physics } from '../games/engine/physics'
import { RealRenderer } from '../games/engine-real/lens'
import { share } from '../games/engine-real/light'
import { CascadeShadow, extras, MoverShadows, sunMap } from '../games/engine-real/shadows'
import { crowns, DEEP_WOOD, plant, TREE_SIZE, type Plant, type WoodsView } from '../games/engine-real/trees'

// The small hooks of the engine that hunting asked for. What they look like is in pictures, what they count is here.

const eyeAt = (x: number, y: number, z: number, to: [number, number, number], fov = 45) => { const c = new THREE.PerspectiveCamera(fov, 16 / 9, 0.2, 3200); c.position.set(x, y, z); c.lookAt(...to); c.updateMatrixWorld(true); return c }

describe('cut-out leaves and the lens', () => {
  it('write one share of sunlight, whatever they cover of a dot', () => {
    const leaf = new THREE.MeshStandardMaterial({ alphaToCoverage: true }), bark = new THREE.MeshStandardMaterial(), glass = new THREE.MeshStandardMaterial({ transparent: true }), all = new THREE.Group()
    for (const m of [leaf, bark, glass]) all.add(new THREE.Mesh(new THREE.BoxGeometry(), m))
    share(all); expect(leaf.blending).toBe(THREE.CustomBlending); expect(leaf.blendAlpha).toBe(0.45); expect(leaf.blendSrc).toBe(THREE.OneFactor); expect(leaf.blendDst).toBe(THREE.ZeroFactor); expect(leaf.blendSrcAlpha).toBe(THREE.ConstantAlphaFactor); expect(leaf.blendDstAlpha).toBe(THREE.ZeroFactor)
    expect(bark.blending).toBe(THREE.NormalBlending); expect(glass.blending).toBe(THREE.NormalBlending)
    share(leaf, 0.6); expect(leaf.blendAlpha).toBe(0.6)
  })
})

describe('the finest shadow map', () => {
  const world = (view: THREE.PerspectiveCamera) => { const sun = new THREE.DirectionalLight(), shadow = new CascadeShadow(); sun.position.set(50, 40, 20); sun.updateMatrixWorld(); shadow.mapSize.set(1536, 1536); const draw = () => { shadow.plan(sun, view); shadow.updateMatrices(sun, view) }; return { sun, shadow, draw } }
  const inside = (s: CascadeShadow, i: number, p: THREE.Vector3) => { const q = p.clone().applyMatrix4(s.matrices[i]!), x = q.x * 3 - [1, 0, 2][i]!; return Math.min(x, 1 - x, q.y, 1 - q.y) > 0.02 && q.z > 0 && q.z < 1 }
  it('stays in front of the camera until somebody asks', () => {
    const view = eyeAt(0, 1.6, 0, [0, 1.6, 50]), a = world(view); a.draw(); expect(a.shadow.focus).toBeNull(); expect(a.shadow._cascadeData[0]!.w).toBeGreaterThan(0.008); expect(inside(a.shadow, 0, new THREE.Vector3(0, 1, 4))).toBe(true); expect(inside(a.shadow, 0, new THREE.Vector3(0, 1, 38))).toBe(false)
    // As sky.ts sets it.
    const s = a.shadow; for (const [q, far] of [60, 85, 115].entries()) { s.quality = q; expect([...s.reach]).toEqual([8, 30, far]) }
  })
  it('lies round the animal while somebody looks through a glass, and the middle one covers it and the way there', () => {
    for (const far of [18, 38, 90]) {
      const view = eyeAt(0, 1.6, 0, [0, 1, far], 13), { shadow, draw } = world(view), at = new THREE.Vector3(0, 1, far); shadow.focus = { at, radius: 2.6 }; draw()
      expect(shadow._cascadeData[0]!.w).toBeLessThan(0.0035)
      for (const [x, y, z] of [[0, 0, 0], [2, 0, 0], [0, 1.3, 0], [0, 0, -2]] as const) { const p = at.clone().add(new THREE.Vector3(x, y, z)); for (const i of [0, 1, 2]) expect(inside(shadow, i, p), `${far} m, map ${i}`).toBe(true) }
      for (const z of [6, far * 0.5]) expect(inside(shadow, 1, new THREE.Vector3(0, 1, z))).toBe(true)
    }
  })
  it('goes there and back in one picture, and holds still while the glass comes up', () => {
    const view = eyeAt(0, 1.6, 0, [0, 1, 38]), { shadow, draw } = world(view), at = new THREE.Vector3(0, 1, 38); draw(); draw(); draw()
    const before = shadow.matrices.map((m) => m.clone()); shadow.focus = { at, radius: 2.6 }; draw(); expect(inside(shadow, 1, at)).toBe(true)
    const sizes = new Set<number>(); for (let fov = 45; fov >= 13; fov -= 2) { view.fov = fov; view.updateProjectionMatrix(); draw(); sizes.add(shadow._cascadeData[1]!.w) } expect(sizes.size).toBeLessThan(6)
    shadow.focus = null; view.fov = 45; view.updateProjectionMatrix(); draw(); for (let i = 0; i < 4; i++) draw()
    shadow.matrices.forEach((m, i) => m.elements.forEach((e, k) => expect(e).toBeCloseTo(before[i]!.elements[k]!, 6)))
  })
})

describe('shadows of animals', () => {
  it('go into the maps in every picture and are wiped where the animal stretched to', () => {
    const log: string[] = [], r = { shadowMap: { autoUpdate: false, needsUpdate: false, render(_l: unknown, scene: THREE.Object3D) { if (!this.autoUpdate && !this.needsUpdate) return; log.push(scene.children.filter((o) => o.visible && o.name).map((o) => o.name).join('+') || 'nothing'); this.needsUpdate = false } }, autoClear: true, clear() {}, getRenderTarget: () => null, setRenderTarget() {}, render() { log.push('copy') } }
    const sun = new THREE.DirectionalLight(), shadow = new CascadeShadow(), scene = new THREE.Scene(), eye = eyeAt(0, 2, 8, [0, 1, 0]), tree = new THREE.Mesh(new THREE.BoxGeometry()), stag = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 1.6))
    sun.position.set(50, 80, 20); sun.shadow = shadow as never; shadow.mapSize.set(256, 256); tree.name = 'tree'; stag.name = 'stag'; tree.castShadow = stag.castShadow = true; stag.userData.ball = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.9); scene.add(sun, sun.target, tree, stag); scene.updateMatrixWorld(true)
    const m = new MoverShadows(r as never, () => ({ sun, shadow }) as never), maps = r.shadowMap as unknown as { render(l: unknown, s: unknown, c: unknown): void; needsUpdate: boolean }; m.eye = eye; shadow.movers.push(stag)
    const asked: number[] = [], place = shadow.place.bind(shadow); shadow.place = (i, b) => { asked.push(b.radius); return place(i, b) }
    const picture = (due: boolean) => { log.length = 0; if (due) { shadow.plan(sun, eye); shadow.updateMatrices(sun as never) } maps.needsUpdate = due; maps.render([sun], scene, eye); return [...log] }
    expect(picture(true)).toEqual(['tree', 'copy', 'stag']); stag.position.x += 0.3; expect(picture(false)).toEqual(['copy', 'stag']); expect(asked.every((q) => q > 1.89 && q < 1.91)).toBe(true); expect(stag.visible).toBe(true)
  })
})

describe('trees of a deep wood', () => {
  // Pictures never arrive here.
  vi.stubGlobal('document', { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }) })
  type Inside = { darks: { n: number; meshes: THREE.InstancedMesh[] }[]; batches: { n: number; meshes: THREE.InstancedMesh[] }[][]; plants: Plant[]; near: number; mid: number; pics: { ready: boolean }; frame(): void; object: THREE.Group }
  const list: Plant[] = Array.from({ length: 900 }, (_, i) => ({ kind: (['pine', 'oak', 'birch', 'bush'] as const)[i % 4]!, x: ((i * 37.7) % 240) - 120, z: ((i * 91.3) % 240) - 120, size: 0.8 + (i % 5) * 0.1 }))
  const sunAt = new THREE.Vector3(0.7, 0.5, 0.5).normalize()
  const wood = (o: WoodsView, camera: THREE.PerspectiveCamera, plants = list, extra: object = {}) => {
    const ctx = { scene: new THREE.Scene(), camera, sky: { sunDirection: sunAt.clone() }, physics: new Physics(), renderer: { quality: 2, three: null, ...extra } }, w = plant(ctx as never, plants, { solid: false, ground: () => 0, ...o }) as unknown as Inside
    w.pics.ready = true; w.frame(); return { w, ctx }
  }
  /** Places of all models and of all shadows, as one text each. */
  const drawn = (w: Inside) => { const s = new Set<string>(); for (const pair of [...w.batches, w.darks]) pair.forEach((b) => { const a = b.meshes[0]!.instanceMatrix.array; for (let i = 0; i < b.n; i++) s.add(`${a[i * 16 + 12]!.toFixed(2)},${a[i * 16 + 14]!.toFixed(2)}`) }); return s }
  const name = (p: Plant) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`
  it('are drawn as always without any of it', () => {
    const { w } = wood({}, eyeAt(0, 1.6, 0, [0, 1.6, 10])); expect([w.near, w.mid]).toEqual([24, 68])
    const s = drawn(w); for (const p of list) if (p.kind !== 'bush' && Math.hypot(p.x, p.z) < 66 && Math.abs(p.x) < p.z * 0.7) expect(s.has(name(p))).toBe(true)
    w.object.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) expect(m.blending).toBe(THREE.NormalBlending) }); expect(extras.key).toBe('')
  })
  it('are all there when they or their shadow are in the picture, and most of the others are not', () => {
    const v = new THREE.Vector3(), one: Plant[] = list.filter((p) => p.kind !== 'bush')
    for (const [to, fov] of [[[0, 1.6, 10], 45], [[-8, 4, 3], 60], [[5, 0, -9], 13]] as const) {
      const cam = eyeAt(3, 1.6, -4, [to[0] + 3, to[1], to[2] - 4], fov), { w } = wood({ inView: true, shadowReach: 60 }, cam, one), s = drawn(w), seen = (x: number, y: number, z: number) => { v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse); if (v.z > -0.3) return false; v.applyMatrix4(cam.projectionMatrix); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 }
      let must = 0
      for (const p of one) {
        if (Math.hypot(p.x - 3, p.z + 4) > 64) continue
        const H = TREE_SIZE[p.kind].height * p.size! * 0.88, R = TREE_SIZE[p.kind].spread * p.size! * 0.85; let hit = false
        for (let h = 0; h <= H && !hit; h += H / 8) for (const [dx, dz] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]] as const) { const t = h / sunAt.y; if (seen(p.x + dx, h, p.z + dz) || seen(p.x + dx - sunAt.x * t, 0, p.z + dz - sunAt.z * t)) { hit = true; break } }
        if (hit) { must++; expect(s.has(name(p)), `${p.kind} ${name(p)}`).toBe(true) }
      }
      expect(must).toBeGreaterThan(5); expect(s.size).toBeLessThan(one.length * 0.45)
    }
  })
  it('follow a turn at once and leave a view that rests alone', () => {
    const cam = eyeAt(0, 1.6, 0, [0, 1.6, 10]), { w } = wood({ inView: true }, cam), ahead = drawn(w), sent = () => w.batches[0]![1]!.meshes[0]!.instanceMatrix.version, was = sent(); w.frame(); w.frame(); expect(sent()).toBe(was)
    // The game turns the camera, three.js works its place out only later.
    cam.lookAt(0, 1.6, -10); w.frame(); const behind = drawn(w); expect(sent()).toBeGreaterThan(was); expect([...behind].filter((x) => ahead.has(x)).length).toBeLessThan(ahead.size * 0.5)
  })
  it('take their ranges from the quality and the angle of view', () => {
    const cam = eyeAt(0, 1.6, 0, [0, 1.6, 10]), { w, ctx } = wood({ inView: true, ranges: DEEP_WOOD.ranges!, shadowReach: DEEP_WOOD.shadowReach! }, cam); expect([w.near, w.mid]).toEqual([12, 45])
    cam.fov = 13; cam.updateProjectionMatrix(); w.frame(); expect([w.near, w.mid]).toEqual([12, 95]); ctx.renderer.quality = 0; w.frame(); expect([w.near, w.mid]).toEqual([6, 95]); cam.fov = 45; cam.updateProjectionMatrix(); w.frame(); expect([w.near, w.mid]).toEqual([6, 22])
    const t = wood({ ranges: [[5, 20], [7, 30], [9, 40]] }, eyeAt(0, 1.6, 0, [0, 1.6, 10])); expect([t.w.near, t.w.mid]).toEqual([9, 40])
  })
  it('need fewer trees beside the glass the shorter shadows may reach', () => {
    const n = [4, () => 16, 60].map((shadowReach) => drawn(wood({ inView: true, shadowReach }, eyeAt(0, 1.6, 0, [0, 1.6, 10], 13)).w).size); expect(n[0]!).toBeLessThan(n[1]!); expect(n[1]!).toBeLessThan(n[2]!)
  })
  it('throw a shade far away: dark inside the wood, light in a clearing and on the side of the sun', () => {
    const block: Plant[] = []; for (let x = -30; x <= 30; x += 5) for (let z = -30; z <= 30; z += 5) if (Math.hypot(x, z) > 14) block.push({ kind: 'pine', x, z })
    const n = 96, size = 144, high = crowns(block, { n, size, ground: () => 2 }), cell = size / n, at = (t: Float32Array, x: number, z: number) => t[Math.round((z + size / 2) / cell) * n + Math.round((x + size / 2) / cell)]!
    expect(at(high, 60, 60)).toBe(2); expect(at(high, 25, 25)).toBeGreaterThan(12)
    const low = sunMap(high, { n, size, to: new THREE.Vector3(1, 1, 0).normalize() })
    // Two metres over the ground: in the wood, in front of it towards the sun, behind it.
    expect(at(low, -23, 22)).toBeGreaterThan(4); expect(at(low, 42, 0)).toBeLessThan(4); expect(at(low, -39, 20)).toBeGreaterThan(4); expect(at(low, -60, 0)).toBeLessThan(4)
  })
  it('hands the shade to the sun, moves it with the ranges and takes it back', () => {
    const shadow = new CascadeShadow(), cam = eyeAt(0, 1.6, 0, [0, 1.6, 10]), { w } = wood({ ...DEEP_WOOD, share: false }, cam, list, { shadow }), far = extras.uniforms.uRlDeep.value
    expect(shadow.sunMap).not.toBeNull(); expect(extras.key).toMatch(/^sunmap\b/); expect(far.x).toBe(45); expect(far.y).toBeGreaterThan(0); cam.fov = 9; cam.updateProjectionMatrix(); w.frame(); expect(far.x).toBe(95)
    ;(w as unknown as { dispose(): void }).dispose(); expect(shadow.sunMap).toBeNull()
    // The limit for highlights comes along with the shade, so that nothing is built twice. The next picture of the lens gives it back.
    expect(extras.key).toBe('glint'); extras.ask('RL_GLINT', false); expect(extras.key).toBe('')
  })
})

describe('clear air in a glass', () => {
  const picture = (glass?: number) => {
    const haze = new THREE.Vector4(1, 0, 40, 0.97), seen = { haze: 0, contrast: 0 }, camera = eyeAt(0, 1, 0, [0, 1, 5]), value = () => new Proxy({}, { get: (t: Record<string, unknown>, k: string) => (t[k] ??= { value: { set() {}, copy() {} } }) })
    const film = { uniforms: value() as Record<string, { value: number }> }, r = Object.assign(Object.create(RealRenderer.prototype), { post: { contrast: 0.1, ...(glass === undefined ? {} : { glass }) }, grade: { contrast: 0.05, saturation: 1, shade: [1, 1, 1], light: [1, 1, 1] }, sky: { haze: { uRlAir: { value: haze } }, shadow: { plan() {}, movers: [] }, sun: {} }, short: null, quality: 0, shadowIn: 0, ache: 0, clock: 0, movers: null, eye: new THREE.Vector3(), hurting: () => 0, main: {}, ldr: { width: 1, height: 1 }, chain: [{}], eyes: [{}], m: { film, print: { uniforms: value(), userData: {} } },
      three: { info: { reset() {}, render: {} }, shadowMap: {}, setRenderTarget() {}, render() { seen.haze = haze.x } }, probes: { frame() {} }, ensureLight() {}, ask() {}, expose() {}, draw() {} })
    r.render(new THREE.Scene(), camera, 0); seen.contrast = film.uniforms.uContrast!.value; expect(haze.x).toBe(1); return seen
  }
  it('is as always at 0, and takes most of the haze away at 1', () => {
    expect(picture()).toEqual({ haze: 1, contrast: picture(0).contrast }); const c = picture(1); expect(c.haze).toBeCloseTo(0.3); expect(c.contrast - picture().contrast).toBeCloseTo(0.12); expect(picture(0.5).haze).toBeCloseTo(0.65)
  })
})

describe('the hunt that nobody sees', () => {
  // Our server plays every run again without a picture. What main.js calls there and unseen.js does not have breaks every run at its first step.
  const read = (f: string) => readFileSync(new URL(`../games/templates/hunt/${f}`, import.meta.url), 'utf8'), main = read('main.js'), stand = read('unseen.js')
  const inner = (name: string) => { const at = stand.indexOf(`${name}: {`); let i = stand.indexOf('{', at), deep = 0; const from = i; do { deep += stand[i] === '{' ? 1 : stand[i] === '}' ? -1 : 0; i++ } while (deep && i < stand.length); return at < 0 ? '' : stand.slice(from, i) }
  it('has a stand-in for everything that main.js calls in the scene and in the sound', () => {
    const calls = [...main.matchAll(/\bscene\.(\w+)\.(\w+)\(/g)].map((m) => [m[1]!, m[2]!]).concat([...main.matchAll(/\bsound\.(\w+)\(/g)].map((m) => ['sound', m[1]!])).filter(([a]) => a !== 'land')
    expect(calls.length).toBeGreaterThan(20); expect([...new Set(calls.filter(([a, b]) => !new RegExp(`\\b${b}: `).test(inner(a!))).map((c) => c.join('.')))]).toEqual([])
    for (const [, a] of main.matchAll(/\bscene\.(\w+)\.\w+ = (?!\()/g)) expect(inner(a!), a).not.toBe('')
  })
})

it('the warning before an attack is not hidden in the glass', () => {
  const css = readFileSync('games/templates/hunt/hud.js', 'utf8'), hidden = [...css.matchAll(/([^{}]*)\{visibility:hidden\}/g)].flatMap((m) => m[1]!.split(',')).filter((s) => s.includes('.glass'))
  expect(hidden.length).toBeGreaterThan(0); expect(hidden.some((s) => s.includes('hu-note'))).toBe(false)
})
