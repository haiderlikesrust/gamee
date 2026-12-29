import * as THREE from 'three'
import { clamp, smooth } from '../../engine/math'
import { loadTexture } from '../../engine/materials'
import { hint } from '../../engine/plain'
import type { Ctx } from '../../engine/types'
import type { RealRenderer } from '../lens'
import { sunMap } from '../shadows'
import { sharedUniforms, tileSet, useRenderer } from '../surface'
import { Terrain, type LandHole } from '../terrain'
import { strata, STRATA_GLSL } from './rock'
import { HARD, LandKind, TUNNEL } from './strip'
import type { Coast, CoastData } from './types'

// The land of the race: 3 km of coast that scripts/coast baked once, drawn with
// the tiles of terrain.ts but with a skin of its own: beds of rock that dip one
// way through all of it, soil that thins toward the edges, scrub, scree and
// beach. Around it 12 km of mountains to look at.

export * from './strip'

/** Metres per unit in far.bin, and places a side. One place is 48 m. */
export const FAR_UNIT = 0.05
const FAR = 256, FAR_HALF = 6144, FAR_CELL = 48, N = 1024, HALF = 1536, CELL = 3, HOME = '/game-assets/real/race/'

const unpack = async (name: string) => {
  const r = await fetch(HOME + name); if (!r.ok || !r.body) throw new Error(`The coast is missing its file ${name}`)
  return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
}
/** Heights as differences to their neighbours, low bytes first, then high bytes. */
export function unpackHeights(b: Uint8Array, n: number): Int16Array {
  const m = n * n, a = new Int16Array(m)
  for (let k = 0; k < m; k++) { const z = b[k]! | (b[k + m]! << 8), i = k % n, l = i ? a[k - 1]! : 0, u = k >= n ? a[k - n]! : 0; a[k] = (i && k >= n ? l + u - a[k - n - 1]! : i ? l : u) + ((z >>> 1) ^ -(z & 1)) }
  return a
}
/** Kinds, depth of the soil, metres to the strip: three tables in one file. */
export function unpackBytes(b: Uint8Array, n: number): Uint8Array[] {
  for (let k = 0; k < b.length; k++) if (k % n) b[k] = (b[k]! + b[k - 1]!) & 255
  return Array.from({ length: b.length / (n * n) }, (_, p) => b.subarray(p * n * n, (p + 1) * n * n))
}

let files: Promise<{ data: CoastData; soil: Uint8Array; rim: Uint8Array }> | null = null
const load = () => (files ??= Promise.all([unpack('land.bin'), unpack('kinds.bin'), unpack('far.bin')]).then(([a, b, c]) => {
  const [kinds, soil, rim] = unpackBytes(b, N) as [Uint8Array, Uint8Array, Uint8Array]
  return { data: { size: 3072, cells: 1024, heights: unpackHeights(a, N), unit: 0.02, kinds, far: unpackHeights(c, FAR) } as CoastData, soil, rim }
}).catch((e: unknown) => { files = null; throw e }))

/** Only the numbers of the land, without building anything: enough for roadCourse(). For a run that our side plays again. */
export const coastData = async (): Promise<CoastData> => (await load()).data

/** The land with what other parts of the race want to know about it. */
export class CoastLand implements Coast {
  readonly object = new THREE.Group(); readonly terrain: Terrain; readonly sun: THREE.DataTexture
  /** 1: the land under the strip of the road is not drawn. 0 for a place where no strip is built. */ readonly cut = { value: 1 }
  private readonly lie: THREE.DataArrayTexture; private readonly far: THREE.Mesh; private readonly farSun: THREE.DataTexture; private readonly farHeights: Float32Array; private readonly sag: Float32Array; private readonly trash: { dispose(): void }[] = []

  constructor(private readonly ctx: Ctx, readonly data: CoastData, private readonly soils: Uint8Array, private readonly rims: Uint8Array, holes: readonly LandHole[]) {
    const { heights, unit, kinds } = data
    const t = (this.terrain = new Terrain(ctx, { size: 3072, table: { heights, unit }, look: 'dry', water: 0, horizon: false, bounds: false, scaleLevels: true, holes, view: 9000 }))
    // Narrow ridges need finer tiles for longer than round hills do.
    const levels = (t as unknown as { levels: { reach: number }[] }).levels; for (const [i, r] of [[1, 560], [2, 1500]] as const) if (levels[i]) levels[i]!.reach = r
    ctx.camera.far = Math.max(ctx.camera.far, 10_000); ctx.camera.updateProjectionMatrix()
    // Two pictures in one: lie of the land, soil, rim of the strip; then loose stones (0) to beach (1), tended ground, wood, open sky.
    const n2 = N * N, px = new Uint8Array(n2 * 12), h = (i: number, j: number) => heights[(j < 0 ? 0 : j > N - 1 ? N - 1 : j) * N + (i < 0 ? 0 : i > N - 1 ? N - 1 : i)]!, sky = openSky(heights)
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
      const sx = ((h(i - 1, j) - h(i + 1, j)) * unit) / (2 * CELL), sz = ((h(i, j - 1) - h(i, j + 1)) * unit) / (2 * CELL), l = 1 / Math.hypot(sx, 1, sz), kind = kinds[k]!, o = k * 4, p = (k + n2) * 4
      px[o] = Math.round((sx * l * 0.5 + 0.5) * 255); px[o + 1] = Math.round((sz * l * 0.5 + 0.5) * 255); px[o + 2] = soils[k]!; px[o + 3] = rims[k]!
      px[p] = kind === LandKind.sand ? 255 : kind === LandKind.scree ? 0 : 128; px[p + 1] = kind === LandKind.town || kind === LandKind.terrace ? 255 : 0; px[p + 2] = kind === LandKind.wood ? 255 : 0; px[p + 3] = sky[k]!
    }
    const lie = (this.lie = new THREE.DataArrayTexture(px, N, N, 3)); lie.minFilter = THREE.LinearMipmapLinearFilter; lie.magFilter = THREE.LinearFilter; lie.generateMipmaps = true; lie.anisotropy = 4; lie.needsUpdate = true
    const beds = new THREE.DataTexture(Uint8Array.from(HARD, (v) => v * 255), HARD.length, 1, THREE.RedFormat); beds.wrapS = THREE.RepeatWrapping; beds.minFilter = THREE.LinearMipmapLinearFilter; beds.magFilter = THREE.LinearFilter; beds.generateMipmaps = true; beds.needsUpdate = true
    this.sun = new THREE.DataTexture(new Float32Array(n2), N, N, THREE.RedFormat, THREE.FloatType)
    this.sag = coarseSag(heights, unit)
    this.farHeights = Float32Array.from(data.far, (v) => v * FAR_UNIT); this.farSun = new THREE.DataTexture(new Float32Array(FAR * FAR), FAR, FAR, THREE.RedFormat, THREE.FloatType)
    const skin = this.skin(t, lie, beds, holes), distant = this.distant(beds)
    t.object.traverse((o) => { if (/^land\d$/.test(o.name)) (o as THREE.Mesh).material = skin })
    this.far = new THREE.Mesh(farMesh(this.farHeights), distant); this.far.frustumCulled = false; this.far.userData.noBounce = true; this.far.renderOrder = 7; this.far.name = 'farland'
    this.object.name = 'coast'; this.object.add(this.far); ctx.scene.add(this.object); this.trash.push(lie, beds, this.sun, this.farSun, skin, distant, this.far.geometry)
    this.bakeSun(ctx.sky ? (ctx.sky as unknown as { sunDirection: THREE.Vector3 }).sunDirection : new THREE.Vector3(-0.863, 0.208, -0.46))
  }

  height(x: number, z: number) { return this.terrain.height(x, z) }
  private cell(x: number, z: number) { return clamp(Math.round((z + HALF) / CELL), 0, N - 1) * N + clamp(Math.round((x + HALF) / CELL), 0, N - 1) }
  /** One of LandKind. */
  kind(x: number, z: number) { return this.data.kinds[this.cell(x, z)]! }
  /** Metres of water, 0 on land. */
  depth(x: number, z: number) { return Math.max(0, -this.height(x, z)) }
  /** 0 is bare rock, 1 deep soil. */
  soil(x: number, z: number) { return this.soils[this.cell(x, z)]! / 255 }
  /** Metres to the rim of the strip, + inside it. Never more than 16. */
  strip(x: number, z: number) { return (this.rims[this.cell(x, z)]! - 128) / 8 }

  /** Draws the land lower, for ground under rock that is built. Only the picture: height() and the wheels know nothing of it. */
  sink(by: (x: number, z: number) => number, x0: number, z0: number, x1: number, z1: number) {
    const t = this.terrain.heights, w = t.image.width, a = (t.image.data = Float32Array.from(t.image.data as unknown as Float32Array)) as unknown as Float32Array, i0 = Math.max(0, Math.floor((x0 + HALF) / CELL)), i1 = Math.min(w - 1, Math.ceil((x1 + HALF) / CELL)), j1 = Math.min(w - 1, Math.ceil((z1 + HALF) / CELL))
    for (let j = Math.max(0, Math.floor((z0 + HALF) / CELL)); j <= j1; j++) for (let i = i0; i <= i1; i++) a[j * w + i]! -= by(i * CELL - HALF, j * CELL - HALF)
    t.needsUpdate = true
  }

  /** Steep land right behind built rock lies this many metres (0 to 2) farther from the eye when it is asked what covers what. Its corners are 3 m apart, so it stood out through the joints. */
  yield(by: (x: number, z: number) => number, x0: number, z0: number, x1: number, z1: number) {
    const a = this.lie.image.data as unknown as Uint8Array, i0 = Math.max(0, Math.floor((x0 + HALF) / CELL)), i1 = Math.min(N - 1, Math.ceil((x1 + HALF) / CELL)), j1 = Math.min(N - 1, Math.ceil((z1 + HALF) / CELL))
    for (let j = Math.max(0, Math.floor((z0 + HALF) / CELL)); j <= j1; j++) for (let i = i0; i <= i1; i++) a[(j * N + i + N * N * 2) * 4] = Math.round(clamp(by(i * CELL - HALF, j * CELL - HALF) / 2) * 255)
    this.lie.needsUpdate = true
  }

  /** Trodden ways: earth and stones show along these lines, x and z in turns. */
  tread(lines: readonly (readonly (readonly [number, number])[])[]) {
    const d = this.lie.image.data as unknown as Uint8Array
    for (const l of lines) for (let i = 1; i < l.length; i++) { const [ax, az] = l[i - 1]!, [bx, bz] = l[i]!, n = Math.ceil(Math.hypot(bx - ax, bz - az)); for (let k = 0; k < n; k++) { const o = this.cell(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n) * 4 + 2; d[o] = Math.min(d[o]!, 92) } }
    this.lie.needsUpdate = true
  }

  /** Works out the shade of the land for another place of the sun. About 40 ms. */
  bakeSun(direction: THREE.Vector3) {
    const { data } = this
    sunMap(data.heights, { n: N, size: 3072, unit: data.unit, to: direction, out: this.sun.image.data as unknown as Float32Array }); this.clean(direction); { const low = this.sun.image.data as unknown as Float32Array; for (let k = 0; k < low.length; k++) if (low[k]! < data.heights[k]! * data.unit - 1.5) low[k]! -= this.sag[k]! } this.sun.needsUpdate = true
    sunMap(this.farHeights, { n: FAR, size: FAR_HALF * 2, to: direction, out: this.farSun.image.data as unknown as Float32Array }); this.farSun.needsUpdate = true
    const shadow = (this.ctx.renderer as unknown as RealRenderer).shadow; if (shadow) shadow.sunMap = { map: this.sun, size: 3072 }
  }

  /** A lone corner in the shade would be a dark hole in a lit cliff, because the shade is stretched over the steep ground. Only shade that is wide enough stays on slopes toward the sun. */
  private clean(to: THREE.Vector3) {
    const h = this.data.heights, u = this.data.unit, low = this.sun.image.data as unknown as Float32Array, W = N + 1, sum = new Int32Array(W * W)
    for (let j = 0, k = 0; j < N; j++) for (let i = 0, r = 0; i < N; i++, k++) { r += low[k]! > h[k]! * u - 1.5 ? 1 : 0; sum[(j + 1) * W + i + 1] = sum[j * W + i + 1]! + r }
    for (let j = 3; j < N - 4; j++) for (let i = 3; i < N - 4; i++) {
      const k = j * N + i, own = h[k]! * u; if (low[k]! <= own - 1.5) continue
      if (sum[(j + 4) * W + i + 4]! - sum[(j - 3) * W + i + 4]! - sum[(j + 4) * W + i - 3]! + sum[(j - 3) * W + i - 3]! > 26) continue
      const x = ((h[k - 1]! - h[k + 1]!) * u) / 6, z = ((h[k - N]! - h[k + N]!) * u) / 6; if ((x * to.x + to.y + z * to.z) / Math.hypot(x, 1, z) > 0.18) low[k] = own - 1.6
    }
  }

  private skin(t: Terrain, lie: THREE.Texture, beds: THREE.Texture, holes: readonly LandHole[]) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.95 }), sets = (['grass', 'dirt-stony'] as const).map((n) => tileSet(n)), skin = strata(), inner = t as unknown as { u: { uEye: THREE.IUniform }; steps: THREE.Vector4 }, head = holes.length ? `#define HOLES ${holes.length}\n` : ''
    m.onBeforeCompile = (s, r) => {
      useRenderer(r)
      Object.assign(s.uniforms, sharedUniforms({ value: new THREE.Vector4() }), inner.u, { tHeight: { value: t.heights }, tLand: { value: lie }, tBeds: { value: beds }, tStrC: skin.c, tStrM: skin.m, tGloom: t.lieOfLand.tGloom, uGrid: { value: new THREE.Vector4(-HALF, -HALF, CELL, N) }, uSteps: { value: inner.steps }, uCut: this.cut })
      if (holes.length) Object.assign(s.uniforms, { uHoleAt: { value: holes.map((q) => new THREE.Vector4(q.at[0], q.at[1], q.at[2], q.yaw)) }, uHoleHalf: { value: holes.map((q) => new THREE.Vector3(...q.half)) } })
      sets.forEach((q, i) => { s.uniforms[`tC${i}`] = q.color; s.uniforms[`tM${i}`] = q.map; s.uniforms[`uS${i}`] = q.slope })
      s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', VERT_POS).replace('#include <project_vertex>', VERT_BACK)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', head + PARS).replace('#include <color_fragment>', COLOR + PLAIN).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);').replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{ vec3 a = reflectedLight.indirectDiffuse, b = reflectedLight.indirectSpecular; reflectedLight.indirectDiffuse = mix(a, dot(a, vec3(.3, .6, .1)) * vec3(1.09, .99, .91), .55); reflectedLight.indirectSpecular = mix(b, dot(b, vec3(.3, .6, .1)) * vec3(1.05, 1., .93), .5); }\nreflectedLight.indirectDiffuse *= gA; reflectedLight.indirectSpecular *= gA * gA;\n#if NUM_SUN_LIGHTS > 0\n// The same warm light from the ground as on the cliffs (cliffs.ts), or bare rock of the land would stand between them like a dark patch.\n{ vec3 sd = (vec4(sunLights[0].direction, 0.) * viewMatrix).xyz; float turned = 1. - max(0., dot(gN, sd)); reflectedLight.indirectDiffuse += gRockShare * sunLights[0].color * vec3(1., .86, .7) * diffuseColor.rgb * (.075 * turned * smoothstep(1., .2, abs(gN.y)) * gA); }\n#endif')
    }
    m.customProgramCacheKey = () => `realcoast${head}`
    return m
  }

  private distant(beds: THREE.Texture) {
    const m = new THREE.MeshStandardMaterial({ roughness: 1 }), map = loadTexture(`${HOME}far.webp`, { repeat: false, color: false })
    m.onBeforeCompile = (s, r) => {
      useRenderer(r)
      Object.assign(s.uniforms, { tFar: { value: map }, tBeds: { value: beds }, tFarSun: { value: this.farSun }, uEye: (this.terrain as unknown as { u: { uEye: THREE.IUniform } }).u.uEye, tMacro: sharedUniforms({ value: new THREE.Vector4() }).tMacro })
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying highp vec3 vLand;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = position;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', FAR_PARS).replace('#include <color_fragment>', FAR_COLOR).replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);').replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\nreflectedLight.directDiffuse *= gSun; reflectedLight.directSpecular *= 0.;').replace('#include <fog_fragment>', '#include <fog_fragment>\n#ifdef USE_FOG\ngl_FragColor.rgb = mix(gl_FragColor.rgb, rlHaze(normalize(vRlRay)), .42 * smoothstep(1400., 6500., length(vRlRay)));\n#endif')
    }
    m.customProgramCacheKey = () => 'realcoastfar'
    return m
  }
  dispose() { this.object.removeFromParent(); this.terrain.dispose(); for (const t of this.trash) t.dispose(); const shadow = (this.ctx.renderer as unknown as RealRenderer).shadow; if (shadow?.sunMap?.map === this.sun) shadow.sunMap = null }
}

/** Loads the coast and puts it into the scene. Every kind of race stands on the same land. mouths: where the tunnel opens, see tunnelMouths(). */
export async function loadCoast(ctx: Ctx, o: { parts: 'road' | 'boat' | 'air'; mouths?: readonly LandHole[] }): Promise<CoastLand> {
  const { data, soil, rim } = await load()
  return new CoastLand(ctx, data, soil, rim, o.mouths ?? [])
}

/** The two boxes of land that a tunnel opens. point: place and heading of the road at a metre of it. */
export function tunnelMouths(point: (s: number) => { x: number; y: number; z: number; yaw: number }): LandHole[] {
  return TUNNEL.map((s, i) => { const p = point(s + (i ? -2.5 : 2.5)); return { at: [p.x, p.y + 3, p.z], yaw: p.yaw, half: [6.6, 4.8, 5.5] } })
}

/** How far the coarser tiles are drawn below the true land, in metres at every corner. Without it a cliff seen from afar would lie in its own shade. */
function coarseSag(h: Int16Array, unit: number): Float32Array {
  const out = new Float32Array(N * N)
  for (let s = 2; s <= 8; s *= 2) for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    const a = Math.min(i - (i % s), N - 1 - s), b = Math.min(j - (j % s), N - 1 - s), u = Math.min(1, (i - a) / s), v = Math.min(1, (j - b) / s), p = b * N + a, h00 = h[p]!, h11 = h[p + s * N + s]!
    const y = u > v ? h00 + (h[p + s]! - h00) * u + (h11 - h[p + s]!) * v : h00 + (h[p + s * N]! - h00) * v + (h11 - h[p + s * N]!) * u, d = (h[k]! - y) * unit
    if (d > out[k]!) out[k] = Math.min(d, 14)
  }
  return out
}

/** Share of the sky that hollows see, 255 is all of it: two sizes of neighbourhood against the place itself. */
function openSky(h: Int16Array): Uint8Array {
  const out = new Uint8Array(N * N), sum = new Float64Array((N + 1) * (N + 1))
  for (let j = 0; j < N; j++) { let r = 0; for (let i = 0; i < N; i++) { r += h[j * N + i]!; sum[(j + 1) * (N + 1) + i + 1] = sum[j * (N + 1) + i + 1]! + r } }
  const mean = (i: number, j: number, r: number) => { const a = Math.max(0, i - r), b = Math.min(N, i + r + 1), c = Math.max(0, j - r), d = Math.min(N, j + r + 1); return (sum[d * (N + 1) + b]! - sum[c * (N + 1) + b]! - sum[d * (N + 1) + a]! + sum[c * (N + 1) + a]!) / ((b - a) * (d - c)) }
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) { const y = h[k]!, deep = ((mean(i, j, 2) - y) * 0.02) / 5 + ((mean(i, j, 9) - y) * 0.02) / 48; out[k] = Math.round(255 * clamp(0.9 - deep, 0.5, 1)) }
  return out
}

/** Triangles only where the mountains need them: halves of halves, from the shape's own error (right-angled, so without cracks). */
function farMesh(h: Float32Array): THREE.BufferGeometry {
  const S = 257, at = (i: number, j: number) => h[Math.min(FAR - 1, j) * FAR + Math.min(FAR - 1, i)]!, err = new Float32Array(S * S), M = S - 1, count = M * M * 2 - 2, parents = count - M * M
  const corners = (id: number) => { let i = id + 2, ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0; if (i & 1) { bx = by = cx = M } else { ax = ay = cy = M } while ((i >>= 1) > 1) { const mx = (ax + bx) >> 1, my = (ay + by) >> 1; if (i & 1) { bx = ax; by = ay; ax = cx; ay = cy } else { ax = bx; ay = by; bx = cx; by = cy } cx = mx; cy = my } return [ax, ay, bx, by] as const }
  for (let id = count - 1; id >= 0; id--) {
    const [ax, ay, bx, by] = corners(id), mx = (ax + bx) >> 1, my = (ay + by) >> 1, cx = mx + my - ay, cy = my + ax - mx, k = my * S + mx
    // Farther away an error may be bigger; under the sea and inside the played land nothing matters.
    const x = mx * FAR_CELL - FAR_HALF, z = my * FAR_CELL - FAR_HALF, off = Math.abs((at(ax, ay) + at(bx, by)) / 2 - at(mx, my)), wet = Math.max(at(ax, ay), at(bx, by), at(mx, my)) < -4 || Math.max(Math.abs(x), Math.abs(z)) < HALF - 100
    err[k] = Math.max(err[k]!, wet ? 0 : ((off * 2400) / Math.max(1400, Math.hypot(x, z))) * (Math.max(Math.abs(x), Math.abs(z)) < HALF + 150 ? 4 : 1))
    if (id < parents) err[k] = Math.max(err[k]!, err[((ay + cy) >> 1) * S + ((ax + cx) >> 1)]!, err[((by + cy) >> 1) * S + ((bx + cx) >> 1)]!)
  }
  const pos: number[] = [], idx: number[] = [], known = new Int32Array(S * S).fill(-1)
  const put = (i: number, j: number) => { const k = j * S + i; if (known[k]! < 0) { known[k] = pos.length / 3; const x = i * FAR_CELL - FAR_HALF, z = j * FAR_CELL - FAR_HALF, in_ = HALF - Math.max(Math.abs(x), Math.abs(z)); pos.push(x, at(i, j) - (in_ > 0 ? 2 + in_ * 0.12 : 0), z) } return known[k]! }
  const walk = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
    const mx = (ax + bx) >> 1, my = (ay + by) >> 1
    if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && err[my * S + mx]! > 7.5) { walk(cx, cy, ax, ay, mx, my); walk(bx, by, cx, cy, mx, my); return }
    const far = (i: number) => Math.abs(i * FAR_CELL - FAR_HALF); if ([[ax, ay], [bx, by], [cx, cy]].every(([i, j]) => Math.max(far(i!), far(j!)) < HALF - 40) || Math.max(at(ax, ay), at(bx, by), at(cx, cy)) < -4) return
    idx.push(put(ax, ay), put(bx, by), put(cx, cy))
  }
  walk(0, 0, M, M, M, 0); walk(M, M, 0, 0, 0, M)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx)
  // The picture holds the finer lie of the land. These only serve as a direction for the shader.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  return g
}

// ---- Shaders ----------------------------------------------------------------

const VERT = /* glsl */ `
#include <common>
attribute vec3 iTile; uniform highp sampler2D tHeight; uniform highp sampler2DArray tLand; uniform vec4 uGrid, uSteps; uniform vec3 uEye; varying highp vec3 vLand;
float landAt(ivec2 p){ int n = int(uGrid.w); return texelFetch(tHeight, clamp(p, ivec2(0), ivec2(n)), 0).r; }`
const VERT_POS = /* glsl */ `
vec3 transformed; float behind;
{
  int l = int(iTile.z + .5), s = 1 << l; ivec2 g = ivec2(iTile.xy + position.xz + .5), o = (g / s) & 1;
  vec2 at = uGrid.xy + vec2(g) * uGrid.z; float h = landAt(g), c = h;
  if (o.x + o.y > 0) { ivec2 e = o * s; c = (landAt(g - e) + landAt(g + e)) * .5; }
  float far = l == 0 ? uSteps.x : l == 1 ? uSteps.y : l == 2 ? uSteps.z : 1e9, k = smoothstep(far * .72, far * .98, distance(at, uEye.xz));
  transformed = vec3(at.x, mix(h, c, k) - position.y * uGrid.z * float(s) * 1.2, at.y); vLand = transformed; behind = texelFetch(tLand, ivec3(clamp(g, ivec2(0), ivec2(int(uGrid.w) - 1)), 2), 0).r * 2.;
}`
const VERT_BACK = /* glsl */ `
#include <project_vertex>
if (behind > 0.) { vec4 b = projectionMatrix * vec4(mvPosition.xyz * (1. + behind / max(length(mvPosition.xyz), .5)), 1.); if (b.w > .1 && gl_Position.w > .1) gl_Position.z = b.z / b.w * gl_Position.w; }`
/** The rock, near and far. Same numbers as bedding() in strip.ts. */
export const ROCK = /* glsl */ `
uniform sampler2D tBeds;
float bedding(vec3 p){ return p.y + .245 * p.z - .075 * p.x + 13. * sin(p.x * .0031 + p.z * .0017) + 5. * sin(p.z * .0113 - p.x * .0067 + 1.3); }
/** Colour of a bed: grey and pale where it is hard, brown and darker where it is soft. */
vec3 bedTone(float hard, float stain){ return mix(mix(vec3(.2, .168, .13), vec3(.29, .266, .232), smoothstep(.1, .85, hard)), vec3(.285, .195, .125), stain); }`
/** Bushes seen from afar: round heads in a loose crowd. xy slope, z height 0 to 1, w which one. */
const HEADS = /* glsl */ `
vec3 rnd3(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
vec4 heads(vec2 q, float size, float full){
  vec2 c = q / size, i = floor(c); vec4 o = vec4(0.); float px = max(fwidth(c.x), fwidth(c.y));
  for (int b = -1; b < 2; b++) for (int a = -1; a < 2; a++) {
    vec3 r = rnd3(i + vec2(a, b)); if (r.z > full) continue;
    vec2 d = c - i - vec2(a, b) - .15 - r.xy * .7; float R = .34 + .4 * fract(r.z * 7.3), l = length(d) / R, h = (1. - l * l) * (.6 + .4 * r.x);
    if (h > o.z) o = vec4(d / R, h, r.y);
  }
  o.xyz *= smoothstep(1.1, .3, px); return o;
}`
/** Straw, bits of twig and dry leaves that lie about, up close. straw, leaf: share of the places that have one. a: cover. */
export const LITTER = /* glsl */ `
vec4 litter(vec2 q, float px, float straw, float leaf){
  vec4 o = vec4(0.);
  for (int l = 0; l < 3; l++) {
    bool wide = l == 2; float size = wide ? .13 : .07, g = float(l) * 1.1; vec2 z = mat2(cos(g), sin(g), -sin(g), cos(g)) * q / size, i = mod(floor(z), 289.), f = fract(z) - .5;
    vec4 h = fract(sin(vec4(dot(i, vec2(12.9898, 78.233)), dot(i, vec2(39.425, 11.135)), dot(i, vec2(73.156, 52.235)), dot(i, vec2(27.17, 61.7))) + g) * 43758.5453); if (h.x > (wide ? leaf : straw)) continue;
    float a = h.y * 6.283, n = fract(h.x * 91.7 + h.y); f -= (h.zw - .5) * .35; vec2 p = vec2(f.x * cos(a) + f.y * sin(a), f.y * cos(a) - f.x * sin(a)) * size; float len = wide ? .013 + .012 * n : .011 + .015 * n; p.y += p.x * p.x * (h.z - .5) * (wide ? 14. : 26.); float t = p.x / len, w = wide ? (.0045 + .003 * h.w) * max(0., 1. - t * t) : .0009 + .0008 * h.w;
    float on = clamp((w - abs(p.y)) / px + .5, 0., 1.) * clamp((1. - abs(t)) * len / px + .5, 0., 1.) * min(1., 2.5 * w / px); vec3 c = wide ? mix(vec3(.17, .085, .038), vec3(.27, .19, .075), n) * (.75 + .4 * step(0., p.y)) : mix(vec3(.4, .31, .17), vec3(.17, .115, .065), n); o = mix(o, vec4(c, 1.), on);
  }
  return o;
}`
/** Layers of ground, shared with cliffs.ts. */
export const PLY = /* glsl */ `
struct Ply { vec3 c; vec2 s; float r, h, ao; };
Ply ply(sampler2D tc, sampler2D tm, float slope, vec2 uv, vec2 ux, vec2 uy, float dist, float pick){
  Ply p; float i = floor(pick), f = smoothstep(.35, .65, fract(pick)); vec2 oa = fract(vec2(i * .371, i * .713)), ob = fract(vec2(i + 1.) * vec2(.371, .713)); vec4 a, b;
  if (f <= 0.) { a = textureGrad(tc, uv + oa, ux, uy); b = textureGrad(tm, uv + oa, ux, uy); }
  else if (f >= 1.) { a = textureGrad(tc, uv + ob, ux, uy); b = textureGrad(tm, uv + ob, ux, uy); }
  else { a = mix(textureGrad(tc, uv + oa, ux, uy), textureGrad(tc, uv + ob, ux, uy), f); b = mix(textureGrad(tm, uv + oa, ux, uy), textureGrad(tm, uv + ob, ux, uy), f); }
  float w = smoothstep(18., 90., dist); if (w > 0.) { vec4 c = textureGrad(tc, uv.yx * .19 + .3, ux.yx * .19, uy.yx * .19); a.rgb = mix(a.rgb, c.rgb, w * .7); }
  p.c = a.rgb; p.ao = a.a; p.s = (b.xy * 2. - 1.) * slope * (1. - w * .5); p.r = b.z; p.h = b.w; return p;
}
vec3 toned(sampler2D tc, vec3 c, vec3 want, float keep){ vec3 mean = textureLod(tc, vec2(.5), 12.).rgb; float l = dot(c, vec3(.3, .6, .1)) / max(dot(mean, vec3(.3, .6, .1)), .01); return mix(want * l, c * want / max(mean, vec3(.01)), keep); }
${STRATA_GLSL}`
const PARS = /* glsl */ `
#include <common>
varying highp vec3 vLand; uniform vec3 uEye; uniform highp sampler2DArray tLand;
uniform sampler2D tC0, tC1, tM0, tM1, tMacro, tGloom; uniform float uS0, uS1, uCut; uniform vec4 uGrid, uReal;
#ifdef HOLES
uniform vec4 uHoleAt[HOLES]; uniform vec3 uHoleHalf[HOLES];
#endif
vec3 gN; float gR, gA, gRockShare; ${ROCK} ${PLY} ${LITTER} ${HEADS}`
const COLOR = /* glsl */ `
{
  vec2 q = vLand.xz, dx = dFdx(q), dy = dFdy(q), at = (q - uGrid.xy) / (uGrid.z * uGrid.w) + .5 / uGrid.w; float dist = distance(vLand, uEye), yx = dFdx(vLand.y), yy = dFdy(vLand.y);
  if (uCut > .5 && textureLod(tLand, vec3(at, 0.), 0.).a > .513) discard;
#ifdef HOLES
  for (int i = 0; i < HOLES; i++) { vec3 h = vLand - uHoleAt[i].xyz; float c = cos(uHoleAt[i].w), s = sin(uHoleAt[i].w); h.xz = vec2(c * h.x - s * h.z, s * h.x + c * h.z); if (abs(h.x) < uHoleHalf[i].x && abs(h.y) < uHoleHalf[i].y && abs(h.z) < uHoleHalf[i].z) discard; }
#endif
  vec4 lie = texture(tLand, vec3(at, 0.)), on = texture(tLand, vec3(at, 1.));
  vec3 N = vec3(lie.x * 2. - 1.004, 0., lie.y * 2. - 1.004); N.y = sqrt(max(.03, 1. - dot(N.xz, N.xz)));
  vec4 m1 = texture2D(tMacro, mat2(.829, .559, -.559, .829) * q / 67.), m2 = mix(texture2D(tMacro, mat2(.921, -.39, .39, .921) * q / 11.3 + .3), vec4(.5), smoothstep(90., 420., dist) * .7), m3 = texture2D(tMacro, mat2(.454, .891, -.891, .454) * q / 331. + .6), m4 = texture2D(tMacro, q.yx / 31. + .1);
  float steep = 1. - N.y, n = m1.g * .4 + m2.g * .35 + m4.r * .25 - .5, wet = uReal.x, y = vLand.y;
  // Soil thins out toward the edge in tongues, and stones look through it long before the rock is bare.
  float deep = lie.z + n * .6 - steep * .22, wRock = max(smoothstep(.36, .16, deep), smoothstep(.4, .55, steep + n * .14)), wStone = smoothstep(.54, .3, deep + (m2.r - .5) * .3) * (1. - wRock);
  float wSand = smoothstep(.25, .6, on.x * 2. - 1. + n * .5) * smoothstep(4.2, 2.2, y + n * 2.) * (1. - smoothstep(.12, .3, steep)), wLoose = smoothstep(.3, .65, 1. - on.x * 2. + n * .6) * (1. - wSand);
  // At the foot of the cliffs the sea keeps the rock bare.
  float spray = smoothstep(9., 2.5, y + n * 7.); wRock = max(wRock, spray * (1. - wSand)) * (1. - wLoose * .85) * (1. - wSand); wStone = max(max(wStone, wLoose), on.y * .4) * (1. - wSand); 
  float pick = (m1.r + m3.g) * 2.4, wFlat = (1. - wRock) * (1. - wStone) * (1. - wSand), wGrit = max(wStone * (1. - wRock), wSand);
  Ply a; a.c = vec3(0.); a.s = vec2(0.); a.r = a.h = a.ao = 0.; float sum = 0.; vec3 side = vec3(0.);
  #define LAY(W, TC, TM, S, SIZE, WANT, KEEP) if (W > .01) { vec2 z = q / SIZE; Ply p = ply(TC, TM, S, z, dx / SIZE, dy / SIZE, dist, pick); float k = pow(W * (.12 + p.h * p.h), 1.6); a.c += toned(TC, p.c, WANT, KEEP) * k; a.s += p.s * k; a.r += p.r * k; a.ao += p.ao * k; sum += k; }
  float lush = clamp(m3.r * .8 + m1.r * .4 - .3 + (lie.z - .6) * .9 - on.w * .15, 0., 1.), c0 = bedding(vLand), hardW = max(fwidth(c0), .02), stain = smoothstep(.56, .8, m1.a * .5 + m3.b * .5) * .55;
  // Beds: a wide look at the pile and a finer one inside it.
  vec4 streak = texture2D(tMacro, vec2(dot(q, vec2(.73, .69)) / 23., y / 160.)); float c1 = c0 + (m2.g - .5) * 1.1 + (streak.r - .5) * 1.4, hard = texture2D(tBeds, vec2(c1 / 256., .5)).r, fine = texture2D(tBeds, vec2(c1 / 41., .5)).r, up = texture2D(tBeds, vec2((c1 + .55) / 256., .5)).r - hard, up2 = texture2D(tBeds, vec2((c1 + .12) / 41., .5)).r - fine;
  vec3 stone = bedTone(hard * .7 + fine * .3, stain);
  LAY(wFlat, tC0, tM0, uS0, 2.7, mix(vec3(.2, .158, .082), vec3(.088, .094, .043), lush) * (.8 + m2.b * .4), .62)
  LAY(wGrit, tC1, tM1, uS1, mix(2.3, 3.4, wLoose), mix(mix(stone * vec3(.86, .82, .76), vec3(.33, .26, .175), wSand), stone * .92, wLoose) * (.82 + m2.b * .36), .5)
  if (wRock > .01) {
    vec3 w = abs(N); w.y *= .62; w = pow(w, vec3(4.)); w /= w.x + w.y + w.z; float z = 14.; Ply p; p.c = vec3(0.); p.r = p.h = p.ao = 0.; vec3 t = vec3(0.);
    // The picture lies along the beds.
    float v = c0 / z; vec2 vd = vec2(dFdx(c0), dFdy(c0)) / z;
    if (w.x > .05) { Ply b = strataPly(vec2(q.y / z, v), vec2(dx.y / z, vd.x), vec2(dy.y / z, vd.y), dist, pick); p.c += b.c * w.x; p.r += b.r * w.x; p.h += b.h * w.x; p.ao += b.ao * w.x; t += vec3(0., b.s.y, b.s.x) * w.x; }
    if (w.z > .05) { Ply b = strataPly(vec2(q.x / z, v), vec2(dx.x / z, vd.x), vec2(dy.x / z, vd.y), dist, pick + 3.); p.c += b.c * w.z; p.r += b.r * w.z; p.h += b.h * w.z; p.ao += b.ao * w.z; t += vec3(b.s.x, b.s.y, 0.) * w.z; }
    if (w.y > .05) { Ply b = ply(tC1, tM1, uS1, q / 3.1, dx / 3.1, dy / 3.1, dist, pick); b.c = b.c * .55; p.c += b.c * w.y; p.r += b.r * w.y; p.h += b.h * w.y; p.ao += b.ao * w.y; t += vec3(b.s.x, 0., b.s.y) * w.y; }
    // Hard beds stand out a little and throw a dark line on the soft ones below.
    float show = smoothstep(.06, .3, steep), crack = smoothstep(.62, .78, texture2D(tMacro, vec2(dot(q, vec2(.71, -.7)) / 9., y / 55.) + .4).g) * show * smoothstep(300., 60., dist);
    t.y -= (up * 3.4 + up2 * 1.5) * show; float under = clamp(up * 2.6 + up2 * .9, 0., .45) * show + crack * .35;
    vec3 want = stone * (.76 + m1.b * .3 + m4.g * .18) * mix(1., .62, smoothstep(.6, .85, streak.g) * show) * (1. - under);
    // Lichen and dust above, then the pale band of salt, then the dark wet foot.
    want = mix(want, want * vec3(.84, .86, .74), smoothstep(8., 30., y) * m2.a * .6); want = mix(want, vec3(.3, .275, .235), smoothstep(6., 3.2, y + n * 3.) * .45); want *= mix(1., .3, smoothstep(2.1, .9, y + n * 1.6));
    float k = pow(wRock * (.2 + p.h * p.h), 1.6); a.c += strataTone(p.c, want, .5) * k; a.r += p.r * k; a.ao += p.ao * k; side += t * k; sum += k;
  }
  gRockShare = wRock; sum = max(sum, 1e-5); a.c /= sum; a.s /= sum; a.r /= sum; a.ao /= sum; side /= sum; a.s *= mix(1., .42, max(wFlat, wSand)); // Pressed down by wind and rain: at full height the photo looks like tanned hide.
  gN = normalize(N - vec3(a.s.x, 0., a.s.y) * .8 - side * .85); gA = on.w * mix(.75, 1., a.ao); gR = mix(.8, 1., a.r);
  vec3 c = a.c * mix(.66, 1.04, a.ao) * (.86 + m1.b * .28);
  // What withered here: pale straw, bare crumbs of earth between, and small stones.
  if (dist < 45.) { float close1 = smoothstep(45., 12., dist), px = max(length(dx), length(dy)); vec4 b1 = textureGrad(tM1, q / 1.05 + .2, dx / 1.05, dy / 1.05), b0 = textureGrad(tC1, q / 1.05 + .2, dx / 1.05, dy / 1.05); float open1 = smoothstep(.42, .62, b1.w * .55 + m2.a * .5 + (m1.r - .5) * .3) * (1. - wRock) * wFlat * close1; c = mix(c, toned(tC1, b0.rgb, vec3(.21, .168, .112), .5), open1 * .85); gN = normalize(mix(gN, normalize(N - vec3(b1.x * 2. - 1., 0., b1.y * 2. - 1.) * uS1 * .7), open1));
    if (dist < 20.) { vec4 l = litter(q, px, .55 * wFlat + .1, .1 * wFlat + .02); l.a *= (1. - wRock) * smoothstep(20., 11., dist); c = mix(c, l.rgb, l.a); } }
  // Scrub and woods beyond the plants that really stand there.
  float bushes = smoothstep(45., 130., dist) * (1. - wSand) * smoothstep(1.5, 5., y - n * 4.) * (1. - uReal.z);
  if (bushes > .01) {
    float wood = smoothstep(.35, .8, on.z + (m4.r - .5) * .5), full = clamp(smoothstep(.02, .42, lie.z + n * .55) * (.42 + smoothstep(.3, .58, m3.a * .45 + m1.r * .3 + m4.b * .25) * .55) + wood * .75, .05 + .3 * smoothstep(.42, .7, m4.b * .5 + m1.a * .5), .97) * (1. - wLoose * .7) * smoothstep(.74, .46, steep);
    full *= 1. - on.y * .8;
    vec2 qb = q + (m2.rg - .5) * 1.6 + (texture2D(tMacro, q / 3.7).rg - .5) * 1.1; vec4 b = heads(qb, mix(1.9, 4.6, wood), full), b2 = heads(qb.yx * 1.13 + 7., mix(1.1, 2.9, wood), full * .8); if (b2.z * .7 > b.z) b = vec4(b2.yx, b2.z * .7, b2.w); float far = smoothstep(500., 1500., dist), cover = max(smoothstep(.0, .16, b.z), full * full * far * .8) * bushes; float sun = smoothstep(0., .9, b.z);
    vec3 leaf = mix(mix(vec3(.052, .06, .026), vec3(.105, .098, .045), b.w * .7 + m1.g * .4 - .1), vec3(.034, .046, .021) * (.7 + b.w * .8), wood);
    c = mix(c * (1. - bushes * full * .25), leaf * mix(.78, 1.2, max(sun, far * .6)), cover); gN = normalize(mix(gN, normalize(N + vec3(b.x, .25, b.y) * .62 * (1. - far * .5)), cover * .85)); gR = mix(gR, 1., cover); gA *= mix(1., mix(.72, 1., max(sun, far * .5)), cover);
  }
  c *= 1. - wet * .42; gR = mix(gR, .55, wet * .6);
  float white = uReal.z; if (white > .01) { float s = smoothstep(.08, .4, (white - .5) * 1.1 + (N.y - .8) * 1.2 + (m1.b - .5) * 1.7 + n * .5); c = mix(c, vec3(.53, .57, .62) * (.8 + m2.g * .2), s); gR = mix(gR, .82, s); }
  diffuseColor.rgb = c * (1. - texture2D(tGloom, at).r * .72);
}`
/** Without a graphics card, see engine/plain.ts. */
const PLAIN = /*@__PURE__*/ hint(`
  vec2 at = (vLand.xz - uGrid.xy) / (uGrid.z * uGrid.w); if (uCut > .5 && textureLod(tLand, vec3(at, 0.), 0.).a > .513) discard; vec4 lie = texture(tLand, vec3(at, 0.)), on = texture(tLand, vec3(at, 1.)); vec2 tip = lie.xy * 2. - 1.004; float up = sqrt(max(.03, 1. - dot(tip, tip)));
  diffuseColor.rgb = mix(mix(mix(vec3(.27, .235, .19), vec3(.13, .12, .06), smoothstep(.25, .5, lie.z)), vec3(.05, .06, .03), smoothstep(.6, .9, on.z)), vec3(.33, .27, .185), max(0., on.x * 2. - 1.)) * up;`)

const FAR_PARS = /* glsl */ `
#include <common>
varying highp vec3 vLand; uniform sampler2D tFar, tMacro; uniform highp sampler2D tFarSun; vec3 gN; float gSun; uniform vec3 uEye; ${ROCK} ${HEADS}
float farPart(vec2 u, float k){ return texture2D(tFar, vec2(u.x, 1. - (clamp(u.y, .001, .999) + k) / 3.)).r; }
float farLow(ivec2 p){ return texelFetch(tFarSun, clamp(p, ivec2(0), ivec2(255)), 0).r; }`
const FAR_COLOR = /* glsl */ `
{
  vec2 q = vLand.xz, u = (q + 6144.) / 12288. + .5 / 1024.; gN = vec3(farPart(u, 0.) * 2. - 1.004, 0., farPart(u, 1.) * 2. - 1.004); gN.y = sqrt(max(.05, 1. - dot(gN.xz, gN.xz)));
  float bare = farPart(u, 2.); vec4 m1 = texture2D(tMacro, q / 410.), m2 = texture2D(tMacro, q.yx / 97.);
  float away = distance(vLand, uEye), beds = smoothstep(2600., 500., away); beds *= beds; vec4 wide = texture2D(tMacro, q / 1730. + .2), bend = texture2D(tMacro, q.yx / 560. + .7);
  // No bed runs on for more than a few hundred metres before scree or a fold hides it.
  float hard = mix(.42 + (wide.g - .5) * .5, texture2D(tBeds, vec2((bedding(vLand) + (bend.r - .5) * 46.) / 256., .5)).r, beds * smoothstep(.38, .62, bend.g * .7 + m1.g * .3)); vec3 rock = bedTone(hard, smoothstep(.5, .8, m1.a) * .4) * (.8 + m2.g * .4);
  vec3 scrub = mix(vec3(.055, .061, .028), vec3(.15, .125, .064), smoothstep(.25, .75, bare * .7 + m1.r * .35 + (m2.b - .5) * .35)), sand = vec3(.3, .24, .165);
  float near = smoothstep(1700., 500., distance(vLand, uEye)); vec4 m3 = texture2D(tMacro, q / 23.); float open = smoothstep(.46, .74, bare + (wide.r - .5) * .5 + (m2.r - .5) * .35 + (m3.g - .5) * .5 * near);
  if (near > .01) {
    float fine = texture2D(tBeds, vec2((bedding(vLand) + m3.r * 1.4) / 41., .5)).r; rock *= mix(1., (.62 + fine * .5) * (.8 + m3.b * .4), near); vec4 b = heads(q + (m3.rg - .5) * 3., 5., .75);
    scrub = mix(scrub, mix(vec3(.13, .115, .06), vec3(.045, .053, .023) * (.8 + b.w * .7), smoothstep(0., .15, b.z)), near); gN = normalize(gN + vec3(b.x, 0., b.y) * .4 * near * (1. - open) + vec3(m3.a - .5, 0., m3.b - .5) * near * .5);
  }
  diffuseColor.rgb = mix(scrub, rock, open); diffuseColor.rgb = mix(diffuseColor.rgb, sand * .8, smoothstep(5., 1., vLand.y));
  gN = normalize(gN + vec3(m2.r - .5, 0., m2.b - .5) * .35);
  vec2 g = (q + 6144.) / 48.; ivec2 a = ivec2(floor(g)); vec2 f = fract(g); float low = mix(mix(farLow(a), farLow(a + ivec2(1, 0)), f.x), mix(farLow(a + ivec2(0, 1)), farLow(a + ivec2(1, 1)), f.x), f.y); gSun = smoothstep(-9., 9., vLand.y - low);
}`
