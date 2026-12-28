import * as THREE from 'three'
import { clamp, fbm, lerp, noise, Rng, smooth, TAU, toColor, type ColorLike, type Vec3 } from '../engine/math'
import { loadTexture } from '../engine/materials'
import { hint } from '../engine/plain'
import type { Collider } from '../engine/physics'
import type { Ctx } from '../engine/types'
import { sharedUniforms, tileSet, useRenderer, type TileName } from './surface'
import { landTouch } from './touch'

// Land of a kilometre and more. The heights sit in one table that the physics
// reads and that the graphics card bends flat tiles with, so walking, driving
// and drawing always agree. Near tiles are fine, far ones coarse, and each
// vertex slides into the coarser shape before the change, so nothing pops.

export type LandLook = 'temperate' | 'dry' | 'desert' | 'winter'
export type XZ = readonly [number, number]
export interface RoadOptions {
  /** Corners of the road in order, x and z. The road runs through them in a smooth curve. */ points: readonly XZ[]
  /** Metres. Default 7 for asphalt, 3.4 for a track. */ width?: number
  /** Default asphalt. */ kind?: 'asphalt' | 'track'
  closed?: boolean
  /** Painted lines. Default true on asphalt. */ lines?: boolean
}
export interface TerrainOptions {
  /** Side of the square world in metres. Default 1200. */ size?: number
  /** Another number, another landscape. */ seed?: number
  /** Height of the hills in metres. Default 26. 0 is flat. */ hills?: number
  /** Your own land: metres above zero at x, z. Replaces the hills. */ height?: (x: number, z: number) => number
  look?: LandLook
  roads?: readonly RoadOptions[]
  /** Level places for a village, a base or a start line. Height: default the land there. */ flats?: readonly { at: XZ; radius: number; height?: number }[]
  /** Streams cut into the land. They run downhill from the first point; roads that cross get an embankment. water() fills them. */ rivers?: readonly { points: readonly XZ[]; width?: number; depth?: number }[]
  /** Height of the water surface. The shore turns to sand or mud, and nothing grows below it. Add water() yourself. */ water?: number
  /** Invisible walls around the world. Default true. */ bounds?: boolean
  /** Hills and woods beyond the edge. Default true. */ horizon?: boolean
  /** How far one can see, in metres. Thins the haze to match. Default 1100. */ view?: number
  /** Heights that were worked out before: row by row, z then x, from the corner -size / 2, 1024 or 1025 a side (512 or 513 up to 700 m). Metres are heights x unit. Replaces hills, height and noise. */ table?: { heights: Int16Array; unit: number }
  /** Boxes in which the land is not drawn: mouths of tunnels. Middle, turn around Y, half sides. At most 4. The physics keeps the ground. */ holes?: readonly LandHole[]
  /** Lets the fine tiles reach farther where the cells are bigger than 1.17 m, so that big worlds stay as fine on the screen. Default false. */ scaleLevels?: boolean
}
export interface LandHole { at: Vec3; yaw: number; half: Vec3 }
/** What stands on a streamed tile. Everything returned or handed to keep() goes away with the tile. */
export interface StreamOptions {
  /** Side of a tile in metres. Default 80. */ tile?: number
  /** Tiles nearer than this are loaded. Default 160. */ radius?: number
  load: (tile: StreamTile) => unknown
  unload?: (tile: StreamTile) => void
}
export interface StreamTile { /** Tile numbers. */ i: number; j: number; /** Middle of the tile. */ x: number; z: number; size: number; /** Same number every time this tile comes back. */ seed: number; keep<T>(thing: T): T }

/** A road as numbers: for traffic, race lines and things beside it. */
export class LandRoad {
  readonly length: number; readonly width: number; readonly kind: 'asphalt' | 'track'; readonly closed: boolean; readonly lines: boolean
  /** x, z and height every step metres. */
  readonly x: Float32Array; readonly z: Float32Array; readonly y: Float32Array; readonly n: number; readonly step: number
  constructor(o: RoadOptions) {
    if (o.points.length < 2) throw new Error('A road needs at least two points')
    this.kind = o.kind ?? 'asphalt'; this.width = o.width ?? (this.kind === 'track' ? 3.4 : 7); this.closed = o.closed ?? false; this.lines = o.lines ?? this.kind === 'asphalt'
    const curve = new THREE.CatmullRomCurve3(o.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), this.closed, 'centripetal'), len = (this.length = curve.getLength())
    this.n = Math.max(3, Math.ceil(len / 2) + 1); this.step = len / (this.n - 1); curve.arcLengthDivisions = this.n * 3; curve.updateArcLengths()
    this.x = new Float32Array(this.n); this.z = new Float32Array(this.n); this.y = new Float32Array(this.n)
    for (let i = 0; i < this.n; i++) { const p = curve.getPointAt(i / (this.n - 1)); this.x[i] = p.x; this.z[i] = p.z }
  }
  private at(a: Float32Array, u: number) { const w = this.closed ? ((u % 1) + 1) % 1 : clamp(u), k = w * (this.n - 1), i = Math.min(this.n - 2, Math.floor(k)); return a[i]! + (a[i + 1]! - a[i]!) * (k - i) }
  /** u is 0 at the start and 1 at the end, side is metres to the left of the middle. */
  point(u: number, side = 0): Vec3 { const h = this.heading(u); return [this.at(this.x, u) + Math.cos(h) * side, this.at(this.y, u), this.at(this.z, u) - Math.sin(h) * side] }
  /** Turn around Y that looks along the road. */
  heading(u: number) { const e = 1 / (this.n - 1), a = this.closed ? u - e : Math.max(0, u - e), b = this.closed ? u + e : Math.min(1, u + e); return Math.atan2(this.at(this.x, b) - this.at(this.x, a), this.at(this.z, b) - this.at(this.z, a)) }
  /** Closest place on the road: u, metres from the middle, and which side. */
  nearest(x: number, z: number): { u: number; distance: number; side: number } {
    let best = Infinity, u = 0, side = 1
    for (let i = 0; i < this.n - 1; i++) {
      const ax = this.x[i]!, az = this.z[i]!, ex = this.x[i + 1]! - ax, ez = this.z[i + 1]! - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)), dx = x - ax - ex * t, dz = z - az - ez * t, q = dx * dx + dz * dz
      if (q < best) { best = q; u = (i + t) / (this.n - 1); side = dx * ez - dz * ex >= 0 ? 1 : -1 }
    }
    return { u, distance: Math.sqrt(best), side }
  }
}

interface LookDef { flat: TileName; steep: TileName; bare: TileName; low: TileName; tint: [ColorLike, ColorLike, ColorLike, ColorLike, ColorLike]; keep: number; snow: number; far: [ColorLike, ColorLike] }
/** Tints: lush and dry grass, bare soil, rock, shore. */
const LOOK: Record<LandLook, LookDef> = {
  temperate: { flat: 'grass', bare: 'dirt', steep: 'rock', low: 'dirt', tint: ['#474a31', '#6b6647', '#65584a', '#66625b', '#8b7d66'], keep: 0.55, snow: 0, far: ['#2f3a26', '#5c5c3c'] },
  dry: { flat: 'grass', bare: 'dirt', steep: 'rock', low: 'dirt', tint: ['#69634a', '#8b7e5c', '#836e53', '#756b5e', '#9c8b70'], keep: 0.7, snow: 0, far: ['#4d4a30', '#7d7350'] },
  desert: { flat: 'dirt', bare: 'rubble', steep: 'rock', low: 'dirt', tint: ['#a08a68', '#b09873', '#8a7759', '#86694e', '#a89273'], keep: 0.45, snow: 0, far: ['#8a7455', '#9a8464'] },
  winter: { flat: 'grass', bare: 'dirt', steep: 'rock', low: 'mud', tint: ['#55543f', '#6c664c', '#5b5042', '#5d5c5a', '#4f463b'], keep: 0.8, snow: 0.76, far: ['#6d7478', '#a9b0b5'] },
}

const CELLS = 32, LEVELS = 4
const V = new THREE.Vector3(), BOX = new THREE.Box3(), FR = new THREE.Frustum(), M4 = new THREE.Matrix4()

/** Calls fn once per picture, after moving things were smoothed and before anything is drawn. */
export class Hook extends THREE.Object3D {
  constructor(private fn: () => void) { super(); this.frustumCulled = false; this.userData.noBounce = true }
  override updateMatrixWorld(force?: boolean) { this.fn(); super.updateMatrixWorld(force) }
}

export class Terrain {
  readonly size: number; readonly look: LandLook; readonly water: number; readonly seed: number
  readonly roads: LandRoad[]
  /** Rivers as paths; y is the height of the water. */ readonly rivers: LandRoad[]
  /** Set by water({ kind: 'sea' }): no reeds on the beach. */ sea = false
  readonly object = new THREE.Group()
  /** Side of a cell of the height table. */
  readonly cell: number
  private readonly n: number; private readonly half: number
  private readonly grid: Float32Array
  /** Metres to the edge of the nearest road, up to 12. */
  private readonly way: Float32Array
  /** Metres to the nearest river bank, negative in the water, up to 12. */ private readonly bank: Float32Array
  readonly heights: THREE.DataTexture; readonly lie: THREE.DataTexture
  private readonly gloom: Uint8Array; private readonly dusk: THREE.DataTexture
  private readonly field: Collider; private readonly walls: Collider[] = []
  private tiles: { x: number; z: number; i: number; j: number; lo: number; hi: number }[] = []
  private levels: { mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>; at: THREE.InstancedBufferAttribute; reach: number }[] = []
  private readonly trash: { dispose(): void }[] = []
  private streams: (() => void)[] = []
  private readonly u = { uEye: { value: new THREE.Vector3() } }
  /** Metres where the levels of the land end, and whether they were asked to grow with the cells. */
  private readonly steps = new THREE.Vector4(70, 165, 380, 1e9); private readonly grown: number = 0; private readonly holes: readonly LandHole[]; private readonly own: boolean

  constructor(readonly ctx: Ctx, o: TerrainOptions = {}) {
    const size = (this.size = o.size ?? 1200), seed = (this.seed = o.seed ?? 1), hills = o.hills ?? 26, look = (this.look = o.look ?? 'temperate')
    if (!LOOK[look]) throw new Error(`Unknown look "${look}". Looks: ${Object.keys(LOOK).join(', ')}`)
    this.water = o.water ?? -Infinity; this.holes = (o.holes ?? []).slice(0, 4); this.own = !!o.table
    const n = (this.n = size <= 700 ? 512 : 1024), cell = (this.cell = size / n), half = (this.half = size / 2), N = n + 1, h = (this.grid = new Float32Array(N * N)), way = (this.way = new Float32Array(N * N).fill(12))
    const own = o.height ?? ((x: number, z: number) => {
      const a = fbm(x / 420 + 7, z / 420, 3, seed) * 0.5 + 0.5, b = fbm(x / 130, z / 130 + 3, 4, seed + 5), c = 1 - Math.abs(noise(x / 260, z / 260, seed + 9))
      return hills * (a * a * 1.5 + b * 0.22 + c * c * a * 0.35) + fbm(x / 23, z / 23, 3, seed + 2) * Math.min(1, hills / 12) * 0.55
    })
    if (o.table) {
      const { heights: t, unit } = o.table, W = t.length === n * n ? n : N
      if (t.length !== W * W) throw new Error(`A table for a land of ${size} m has ${n} or ${N} heights a side, this one has ${t.length} in all`)
      for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) h[k] = t[Math.min(j, W - 1) * W + Math.min(i, W - 1)]! * unit
    } else for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) h[k] = own(i * cell - half, j * cell - half)
    if (o.scaleLevels) { this.grown = Math.max(1, cell / 1.17); for (const k of ['x', 'y', 'z'] as const) this.steps[k] *= this.grown }
    for (const f of o.flats ?? []) { const y = f.height ?? this.sample(f.at[0], f.at[1]); this.around(f.at[0], f.at[1], f.radius * 1.9 + 8, (k, x, z) => { const d = Math.hypot(x - f.at[0], z - f.at[1]); h[k] = lerp(y, h[k]!, smooth((d - f.radius) / (f.radius * 0.9 + 8))) }) }
    this.bank = new Float32Array(N * N).fill(12)
    this.rivers = (o.rivers ?? []).map((r) => { const p = new LandRoad({ points: r.points, width: r.width ?? 8 }); this.dig(p, r.depth ?? 1.5); return p })
    this.roads = (o.roads ?? []).map((r) => new LandRoad(r))
    this.roads.forEach((r, i) => this.carve(r, i))
    this.field = ctx.physics.addField((x, z) => this.height(x, z), size)
    landTouch(this.field, (x, z) => this.touch(x, z))
    const lie = new Uint8Array(n * n * 4)
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k += 4) {
      const c = j * N + i, w = way[c]!, sx = (h[c]! - h[c + 1]! + (h[Math.max(0, i - 1) + j * N]! - h[c]!)) / (2 * cell), sz = (h[c]! - h[c + N]! + (h[i + Math.max(0, j - 1) * N]! - h[c]!)) / (2 * cell), l = 1 / Math.hypot(sx, 1, sz)
      lie[k] = Math.round((sx * l * 0.5 + 0.5) * 255); lie[k + 1] = Math.round((sz * l * 0.5 + 0.5) * 255)
      lie[k + 2] = Math.round(255 * Math.max(1 - smooth((w - 0.2) / 1.8), 1 - smooth((this.bank[c]! + 0.2) / 1.5))); lie[k + 3] = Math.round(255 * smooth((0.1 - w) / 0.7))
    }
    this.heights = new THREE.DataTexture(h, N, N, THREE.RedFormat, THREE.FloatType); this.heights.needsUpdate = true
    this.lie = new THREE.DataTexture(lie, n, n); this.lie.minFilter = THREE.LinearMipmapLinearFilter; this.lie.magFilter = THREE.LinearFilter; this.lie.generateMipmaps = true; this.lie.anisotropy = 4; this.lie.needsUpdate = true
    this.gloom = new Uint8Array(512 * 512); this.dusk = new THREE.DataTexture(this.gloom, 512, 512, THREE.RedFormat); this.dusk.minFilter = THREE.LinearMipmapLinearFilter; this.dusk.magFilter = THREE.LinearFilter; this.dusk.generateMipmaps = true; this.dusk.needsUpdate = true
    this.trash.push(this.heights, this.lie, this.dusk)
    this.build()
    for (const r of this.roads) this.pave(r)
    if (o.horizon ?? true) this.beyond()
    if (o.bounds ?? true) for (let a = -half + 20; a < half + 20; a += 40) for (const s of [1, -1]) for (const [x, z, w, d] of [[a, s * (half - 2), 40, 2], [s * (half - 2), a, 2, 40]] as const) this.walls.push(ctx.physics.add({ kind: 'box', at: [x, this.sample(x, z) - 40, z], size: [w, 140, d], solid: true, seeThrough: true }))
    const view = o.view ?? 1100, sky = ctx.sky as unknown as { set(o: { fog: number }): void; mood?: string; fog?: THREE.FogExp2 }
    // The photographed sky thins its own haze; the plain one gets a number.
    if (sky.mood) sky.set({ fog: Math.max(0.11, 1100 / view) * 0.62 }); else sky.set({ fog: 1.7 / view })
    ctx.camera.far = Math.max(ctx.camera.far, 3200); ctx.camera.updateProjectionMatrix()
    this.object.add(new Hook(() => this.frame())); this.object.name = 'terrain'
    ctx.scene.add(this.object)
  }

  private around(x: number, z: number, r: number, fn: (k: number, x: number, z: number) => void) {
    const { n, cell, half } = this, i0 = Math.max(0, Math.floor((x - r + half) / cell)), i1 = Math.min(n, Math.ceil((x + r + half) / cell)), j0 = Math.max(0, Math.floor((z - r + half) / cell)), j1 = Math.min(n, Math.ceil((z + r + half) / cell))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * (n + 1) + i, i * cell - half, j * cell - half)
  }
  private read(a: Float32Array, x: number, z: number) {
    const N = this.n + 1, u = clamp((x + this.half) / this.cell, 0, this.n - 0.001), v = clamp((z + this.half) / this.cell, 0, this.n - 0.001), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = j * N + i
    // The same two triangles that are drawn.
    return s > t ? a[k]! + (a[k + 1]! - a[k]!) * s + (a[k + N + 1]! - a[k + 1]!) * t : a[k]! + (a[k + N]! - a[k]!) * t + (a[k + N + 1]! - a[k + N]!) * s
  }
  private sample(x: number, z: number) { return this.read(this.grid, x, z) }
  /** Height of the ground. Cheap enough for hundreds of calls per step. */
  height(x: number, z: number) { return this.sample(x, z) }
  normal(x: number, z: number, out = new THREE.Vector3()) { const e = this.cell; return out.set(this.sample(x - e, z) - this.sample(x + e, z), 2 * e, this.sample(x, z - e) - this.sample(x, z + e)).normalize() }
  /** 0 is level, 1 is 45 degrees. */
  slope(x: number, z: number) { const e = this.cell; return Math.hypot(this.sample(x - e, z) - this.sample(x + e, z), this.sample(x, z - e) - this.sample(x, z + e)) / (2 * e) }
  /** Metres from here to the edge of the nearest road, at most 12. 0 or less is on it. */
  /** Surface at a place, for footsteps, bullets and tyres. */
  touch(x: number, z: number): string { if (this.toRoad(x, z) < 0) { for (const r of this.roads) if (r.kind === 'asphalt' && r.nearest(x, z).distance < r.width / 2 + 0.3) return 'asphalt'; return 'dirt' } return this.toRiver(x, z) < 1 ? 'mud' : this.slope(x, z) > 0.75 ? 'rock' : ({ temperate: 'grass', dry: 'dirt', desert: 'sand', winter: 'snow' } as const)[this.look] }
  toRoad(x: number, z: number) { return this.read(this.way, x, z) }
  /** Whether something may grow or stand here: dry, not too steep, clear of roads, inside the world. */
  free(x: number, z: number, o: { slope?: number; road?: number; shore?: number } = {}) {
    const e = this.half - 6
    return Math.abs(x) < e && Math.abs(z) < e && this.toRoad(x, z) >= (o.road ?? 2) && this.sample(x, z) > this.water + (o.shore ?? 0.4) && this.toRiver(x, z) > (o.shore ?? 0.4) && this.slope(x, z) <= (o.slope ?? 0.55)
  }

  /** Metres to the nearest river bank, negative in the water, never more than 12. */
  toRiver(x: number, z: number) { return this.read(this.bank, x, z) }
  /** Textures and numbers that let plants read the land on the graphics card. */
  get lieOfLand() { return { tHeight: { value: this.heights as THREE.Texture }, tLie: { value: this.lie as THREE.Texture }, tGloom: { value: this.dusk as THREE.Texture }, uGrid: { value: new THREE.Vector4(-this.half, -this.half, this.cell, this.n) }, uShore: { value: Number.isFinite(this.water) ? this.water : -9999 }, uFlatRough: { value: this.look === 'desert' ? 1 : 0 } } }
  /** Colours of lush and dry flat ground. */
  get tint() { return LOOK[this.look].tint.map((c) => toColor(c)) }
  /** Lays bare soil wherever the function returns true, so no grass grows there. */
  clear(where: (x: number, z: number) => boolean) {
    const d = this.lie.image.data as Uint8Array, n = this.n
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (where(i * this.cell - this.half, j * this.cell - this.half)) d[(j * n + i) * 4 + 2] = 255
    this.lie.needsUpdate = true
  }

  /** Darkens the ground under trees, houses and anything else that keeps the sky away. */
  shade(list: readonly { x: number; z: number; radius: number; dark?: number }[]) {
    const k = 512 / this.size
    for (const s of list) {
      const u = (s.x + this.half) * k, v = (s.z + this.half) * k, r = Math.max(1.2, s.radius * k * 1.25)
      for (let j = Math.max(0, Math.floor(v - r)); j <= Math.min(511, v + r); j++) for (let i = Math.max(0, Math.floor(u - r)); i <= Math.min(511, u + r); i++) { const w = 1 - smooth(Math.hypot(i + 0.5 - u, j + 0.5 - v) / r); this.gloom[j * 512 + i] = Math.min(235, this.gloom[j * 512 + i]! + w * 255 * (s.dark ?? 0.5)) }
    }
    this.dusk.needsUpdate = true
  }

  private dig(r: LandRoad, depth: number) {
    const { grid, bank } = this, n = r.n, y = r.y, hw = r.width / 2, best = new Map<number, [number, number]>()
    for (let i = 0; i < n; i++) { const h = this.heading(r, i); y[i] = Math.min(this.sample(r.x[i]!, r.z[i]!), this.sample(r.x[i]! + h[0] * hw, r.z[i]! + h[1] * hw), this.sample(r.x[i]! - h[0] * hw, r.z[i]! - h[1] * hw)) - 0.45 }
    // Water never climbs, and falls evenly.
    for (let i = 1; i < n; i++) y[i] = Math.max(Math.min(y[i]!, y[i - 1]! - 0.004), this.water)
    for (let pass = 0; pass < 40; pass++) for (let i = 1; i < n - 1; i++) y[i] = Math.min(y[i]!, (y[i - 1]! + y[i + 1]!) / 2 + 0.02)
    for (let i = 0; i < n - 1; i++) {
      const ax = r.x[i]!, az = r.z[i]!, ex = r.x[i + 1]! - ax, ez = r.z[i + 1]! - az, q = ex * ex + ez * ez || 1
      this.around(ax + ex / 2, az + ez / 2, hw + 20, (k, x, z) => { const t = clamp(((x - ax) * ex + (z - az) * ez) / q), d = Math.hypot(x - ax - ex * t, z - az - ez * t) + noise(x / 6, z / 6, 21) * hw * 0.22, was = best.get(k); if (!was || d < was[0]) best.set(k, [d, y[i]! + (y[i + 1]! - y[i]!) * t]) })
    }
    for (const [k, [d, wy]] of best) { if (grid[k]! < this.water - 0.3) continue; const e = d - hw, bed = wy - depth * (1 - smooth(Math.max(0, d / hw - 0.25) / 0.75)), side = wy + 0.02 + 0.5 * smooth(e / 2.2), land = Math.max(grid[k]!, side); grid[k] = e < 0 ? bed : lerp(side, land, smooth((e - 1) / (4 + Math.min(14, Math.abs(land - wy) * 1.6)))); bank[k] = Math.min(bank[k]!, e) }
  }
  /** Unit vector across a path. */
  private heading(r: LandRoad, i: number): XZ { const a = Math.max(0, i - 1), b = Math.min(r.n - 1, i + 1), x = r.x[b]! - r.x[a]!, z = r.z[b]! - r.z[a]!, l = Math.hypot(x, z) || 1; return [z / l, -x / l] }

  private carve(r: LandRoad, index: number) {
    const { grid, way } = this, y = r.y, n = r.n, fixed = new Uint8Array(n)
    for (let i = 0; i < n; i++) { y[i] = Math.max(this.sample(r.x[i]!, r.z[i]!), this.water + 1.1); if (index && this.toRoad(r.x[i]!, r.z[i]!) < 0.2) fixed[i] = 1 }
    // Real roads are cut and filled until they rise gently.
    for (let pass = 0; pass < 90; pass++) for (let i = 0; i < n; i++) { if (fixed[i]) continue; const a = i ? i - 1 : r.closed ? n - 2 : 0, b = i < n - 1 ? i + 1 : r.closed ? 1 : n - 1; y[i] = y[i]! * 0.5 + (y[a]! + y[b]!) * 0.25 }
    const hw = r.width / 2, reach = hw + 14, best = new Map<number, [number, number]>()
    for (let i = 0; i < n - 1; i++) {
      const ax = r.x[i]!, az = r.z[i]!, ex = r.x[i + 1]! - ax, ez = r.z[i + 1]! - az, q = ex * ex + ez * ez || 1
      this.around(ax + ex / 2, az + ez / 2, reach, (k, x, z) => { const t = clamp(((x - ax) * ex + (z - az) * ez) / q), d = Math.hypot(x - ax - ex * t, z - az - ez * t), was = best.get(k); if (!was || d < was[0]) best.set(k, [d, y[i]! + (y[i + 1]! - y[i]!) * t]) })
    }
    const soft = r.kind === 'track' ? 5 : 11
    for (const [k, [d, ry]] of best) {
      const edge = d - hw, was = way[k]!
      // Where two roads meet, the older one keeps its height.
      const w = (1 - smooth((edge - 0.9) / soft)) * smooth(Math.max(0, was) / 3 + (index ? 0 : 1))
      // A shallow ditch beside the shoulder.
      grid[k] = lerp(grid[k]!, ry - (r.kind === 'asphalt' ? 0.22 * Math.exp(-(((edge - 2.1) / 0.8) ** 2)) : 0), w)
      way[k] = Math.min(was, edge)
    }
  }

  private build() {
    const { n, cell, half, grid } = this, N = n + 1, def = LOOK[this.look], mat = this.material(def), tiles = n / CELLS
    for (let j = 0; j < tiles; j++) for (let i = 0; i < tiles; i++) {
      let lo = Infinity, hi = -Infinity
      for (let b = 0; b <= CELLS; b += 2) for (let a = 0; a <= CELLS; a += 2) { const y = grid[(j * CELLS + b) * N + i * CELLS + a]!; if (y < lo) lo = y; if (y > hi) hi = y }
      this.tiles.push({ x: (i + 0.5) * CELLS * cell - half, z: (j + 0.5) * CELLS * cell - half, i: i * CELLS, j: j * CELLS, lo: lo - 3, hi: hi + 1 })
    }
    for (let l = 0; l < LEVELS; l++) {
      const s = 1 << l, c = CELLS / s, pos: number[] = [], idx: number[] = [], W = c + 1
      for (let j = 0; j <= c; j++) for (let i = 0; i <= c; i++) pos.push(i * s, 0, j * s)
      for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) { const k = j * W + i; idx.push(k, k + W, k + W + 1, k, k + W + 1, k + 1) }
      // A curtain around every tile hides the hairlines between levels.
      const rim: number[] = []; for (let i = 0; i < c; i++) rim.push(i); for (let j = 0; j < c; j++) rim.push(j * W + c); for (let i = c; i > 0; i--) rim.push(c * W + i); for (let j = c; j > 0; j--) rim.push(j * W)
      const base = pos.length / 3; for (const k of rim) pos.push(pos[k * 3]!, 1, pos[k * 3 + 2]!)
      for (let i = 0; i < rim.length; i++) { const q = (i + 1) % rim.length; idx.push(rim[i]!, rim[q]!, base + i, rim[q]!, base + q, base + i) }
      const g = new THREE.InstancedBufferGeometry(), at = new THREE.InstancedBufferAttribute(new Float32Array(this.tiles.length * 3), 3)
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('iTile', at); g.setIndex(idx); g.instanceCount = 0
      at.setUsage(THREE.DynamicDrawUsage)
      const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.userData.noBounce = true; mesh.name = `land${l}`; mesh.renderOrder = 5
      this.object.add(mesh); this.levels.push({ mesh, at, reach: this.steps.getComponent(l) }); this.trash.push(g)
    }
  }

  private frame() {
    const cam = this.ctx.camera, e = this.u.uEye.value.setFromMatrixPosition(cam.matrixWorld), r = (CELLS * this.cell) / 2, near = this.ctx.renderer.quality === 0 ? 0.6 : 1
    FR.setFromProjectionMatrix(M4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
    // The slide into the coarser shape has to end where the coarser level begins, on weak machines too.
    if (this.grown) for (const k of [0, 1, 2]) this.steps.setComponent(k, this.levels[k]!.reach * near)
    for (const l of this.levels) l.mesh.geometry.instanceCount = 0
    for (const t of this.tiles) {
      BOX.min.set(t.x - r, t.lo, t.z - r); BOX.max.set(t.x + r, t.hi, t.z + r)
      if (!FR.intersectsBox(BOX)) continue
      const d = Math.hypot(Math.max(0, Math.abs(t.x - e.x) - r), Math.max(0, Math.abs(t.z - e.z) - r)); let k = 0
      while (k < LEVELS - 1 && d > this.levels[k]!.reach * near) k++
      const l = this.levels[k]!; l.at.setXYZ(l.mesh.geometry.instanceCount++, t.i, t.j, k)
    }
    for (const l of this.levels) { l.at.clearUpdateRanges(); l.at.addUpdateRange(0, l.mesh.geometry.instanceCount * 3); l.at.needsUpdate = true; l.mesh.visible = l.mesh.geometry.instanceCount > 0 }
  }

  /** Uniforms and shader parts that read the lie of the land. */
  private material(def: LookDef) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.95 }), names = [def.flat, def.bare, def.steep, def.low], sets = names.map((t) => tileSet(t)), flash = { value: new THREE.Vector4() }
    const tint = def.tint.map((c) => toColor(c)), holes = this.holes
    // Soil and shore are often the same photo. A land from a table reads it through one door, which leaves a place for the shade of the land: there are only sixteen.
    const twin = this.own && def.bare === def.low, head = `${twin ? '#define tC3 tC1\n#define tM3 tM1\n' : ''}${holes.length ? `#define HOLES ${holes.length}\n` : ''}`
    m.onBeforeCompile = (s, r) => {
      useRenderer(r)
      Object.assign(s.uniforms, sharedUniforms(flash), this.u, { tHeight: { value: this.heights }, tLie: { value: this.lie }, tGloom: { value: this.dusk }, uGrid: { value: new THREE.Vector4(-this.half, -this.half, this.cell, this.n) }, uSteps: { value: this.steps }, uTint: { value: tint }, uKeepC: { value: def.keep }, uShore: { value: Number.isFinite(this.water) ? this.water : -9999 }, uSnowy: { value: def.snow }, uFlatRough: { value: this.look === 'desert' ? 1 : 0 } })
      if (holes.length) Object.assign(s.uniforms, { uHoleAt: { value: holes.map((q) => new THREE.Vector4(q.at[0], q.at[1], q.at[2], q.yaw)) }, uHoleHalf: { value: holes.map((q) => new THREE.Vector3(...q.half)) } })
      sets.forEach((t, i) => { s.uniforms[`tC${i}`] = t.color; s.uniforms[`tM${i}`] = t.map; s.uniforms[`uS${i}`] = t.slope })
      s.vertexShader = s.vertexShader.replace('#include <common>', LAND_VERT).replace('#include <begin_vertex>', LAND_POS)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', head + (twin ? LAND_PARS.replace('tC2, tC3', 'tC2').replace('tM2, tM3', 'tM2') : LAND_PARS)).replace('#include <color_fragment>', (holes.length ? LAND_HOLES : '') + LAND_COLOR + PLAIN_LAND).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);')
    }
    m.customProgramCacheKey = () => `realland${head}`
    this.trash.push(m)
    return m
  }

  private pave(r: LandRoad) {
    const track = r.kind === 'track', mat = roadMaterial(r), hw = r.width / 2 + (track ? 0.7 : 0.25), across = track ? [-hw, -hw * 0.5, 0, hw * 0.5, hw] : [-hw, -hw * 0.5, 0, hw * 0.5, hw], C = across.length, chunk = 30
    this.trash.push(mat)
    const at = this.roads.indexOf(r), lift = at * 0.004
    // Metres to the edge of the other roads: lines end there, and the younger road stops at the older one.
    const meet = (x: number, z: number, older: boolean) => { let m = 9; for (let i = 0; i < this.roads.length; i++) { const o = this.roads[i]!; if (o === r || o.kind === 'track' || (older && i > at)) continue; m = Math.min(m, o.nearest(x, z).distance - o.width / 2) } return m }
    for (let a = 0; a < r.n - 1; a += chunk) {
      const b = Math.min(r.n - 1, a + chunk), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = []
      for (let i = a; i <= b; i++) {
        const u = i / (r.n - 1), h = r.heading(u), cx = Math.cos(h), cz = -Math.sin(h), busy = meet(r.x[i]!, r.z[i]!, false) < hw + 3
        across.forEach((s, c) => { const x = r.x[i]! + cx * s, z = r.z[i]! + cz * s; pos.push(x, (track ? this.height(x, z) + 0.03 : r.y[i]! + 0.035 * (1 - (s / hw) ** 2)) + lift, z); const q = this.normal(x, z, V); nor.push(q.x, q.y, q.z); uv.push(s, i * r.step, busy ? meet(x, z, false) : 9, busy ? meet(x, z, true) : 9); if (i < b && c < C - 1) { const k = (i - a) * C + c; idx.push(k, k + C, k + 1, k + 1, k + C, k + C + 1) } })
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aRoad', new THREE.Float32BufferAttribute(uv, 4)); g.setIndex(idx)
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.renderOrder = 6; m.userData.noBounce = true; this.object.add(m); this.trash.push(g)
    }
  }

  /** Land and woods outside the world, only to be looked at. */
  private beyond() {
    const def = LOOK[this.look], side = 40, P = side * 4, rings = [1, 1.04, 1.2, 1.5, 2, 2.7, 3.8, 5], pos: number[] = [], col: number[] = [], idx: number[] = [], a = toColor(def.far[0]), b = toColor(def.far[1]), c = new THREE.Color(), h = this.half
    const edge = (k: number): XZ => { const s = Math.floor(k / side) % 4, t = ((k % side) / side) * 2 - 1; return s === 0 ? [t, -1] : s === 1 ? [1, t] : s === 2 ? [-t, 1] : [-1, -t] }
    const high = (k: number, q: number) => { const [ex, ez] = edge(k), x = ex * h * q, z = ez * h * q, y0 = this.sample(ex * h * 0.999, ez * h * 0.999), f = smooth((q - 1) / 0.9) * smooth((y0 - this.water + 1) / 5 + (Number.isFinite(this.water) ? 0 : 1)); return lerp(y0 - (f === 0 ? (q - 1) * 9 : 0), 14 + (fbm(x / 900, z / 900, 4, this.seed + 40) * 0.5 + 0.42) * (30 + q * 62), f) - (q === 1 ? 0.4 : 0) }
    rings.forEach((q, r) => { for (let k = 0; k <= P; k++) { const [ex, ez] = edge(k), x = ex * h * q, z = ez * h * q; pos.push(x, high(k, q), z); const t = clamp(noise(x / 170, z / 170, 4) * 1.3 + 0.35); c.copy(a).lerp(b, t); col.push(c.r, c.g, c.b); if (k < P && r < rings.length - 1) { const i = r * (P + 1) + k; idx.push(i, i + 1, i + P + 1, i + 1, i + P + 2, i + P + 1) } } })
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals()
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
    m.onBeforeCompile = (s) => { s.uniforms.tMacro = sharedUniforms({ value: new THREE.Vector4() }).tMacro; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D tMacro;').replace('#include <color_fragment>', '#include <color_fragment>\n{ vec4 a = texture2D(tMacro, vW.xz / 210.), b = texture2D(tMacro, vW.zx / 47.); diffuseColor.rgb *= .45 + a.r * .6 + b.g * .5; }') }
    m.customProgramCacheKey = () => 'realfar'
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.userData.noBounce = true; mesh.renderOrder = 7
    this.object.add(mesh); this.trash.push(g, m)
    if (this.look === 'desert') return
    // Copses of photographed wood stand on it, thinning out toward their ends.
    const tp: number[] = [], tn: number[] = [], tu: number[] = [], tc: number[] = [], ti: number[] = [], r = new Rng(this.seed + 77)
    const ground = (x: number, z: number) => { const q = Math.max(1, Math.max(Math.abs(x), Math.abs(z)) / h), ex = x / (h * q), ez = z / (h * q), y0 = this.sample(ex * h * 0.999, ez * h * 0.999); return lerp(y0, 14 + (fbm(x / 900, z / 900, 4, this.seed + 40) * 0.5 + 0.42) * (30 + q * 62), smooth((q - 1) / 0.9) * smooth((y0 - this.water + 1) / 5 + (Number.isFinite(this.water) ? 0 : 1))) }
    for (let n = 0; n < 150; n++) {
      const a = n * 2.39996, q = 1.05 + 1.9 * r.next() ** 1.7, [ex, ez] = edge(((a / TAU) % 1) * P), cx = ex * h * q, cz = ez * h * q; if (noise(cx / 420, cz / 420, this.seed + 9) < -0.12 || ground(cx, cz) < this.water + 3) continue
      const L = r.range(50, 190) * q, turn = Math.atan2(cx, cz) + Math.PI / 2 + r.range(-0.45, 0.45), dx = Math.sin(turn), dz = Math.cos(turn), l = Math.hypot(cx, cz), tall = r.range(11, 17), green = r.range(0.72, 1.12), warm = r.range(-0.06, 0.1)
      for (let row = 0; row < 2; row++) {
        const K = Math.max(4, Math.round(L / 9)), off = row * r.range(9, 18), shift = r.next()
        for (let k = 0; k <= K; k++) {
          const t = k / K - 0.5, s = t * L * (1 - row * 0.25), bow = Math.sin(t * 5 + n) * 7, x = cx + dx * s + (cx / l) * (off + bow), z = cz + dz * s + (cz / l) * (off + bow), i = tp.length / 3, grow = Math.sqrt(Math.max(0.02, 1 - (Math.abs(t) * 2) ** 3)) * (0.72 + 0.5 * (noise(s * 0.06, n, 8) * 0.5 + 0.5)), y = Math.max(ground(x, z), high(0, 1) - 60)
          tp.push(x, y - 2.5, z, x, y + tall * grow, z)
          for (let e = 0; e < 2; e++) { tn.push((-cx / l) * 0.5, 0.8, (-cz / l) * 0.5); tc.push(green * (1 + warm), green, green * (1 - warm)) }
          const u = shift + s / (tall * 2.1); tu.push(u, 0, u, 0.98); if (k < K) ti.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
        }
      }
    }
    const tg = new THREE.BufferGeometry(); tg.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3)); tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); tg.setAttribute('normal', new THREE.Float32BufferAttribute(tn, 3)); tg.setAttribute('uv', new THREE.Float32BufferAttribute(tu, 2)); tg.setIndex(ti)
    const map = loadTexture('/game-assets/real/nature/treeline.webp'), tm = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, vertexColors: true, color: this.look === 'winter' ? '#c8cdd2' : this.look === 'dry' ? '#cfc09a' : '#b4b8a8' })
    tm.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;') }
    tm.customProgramCacheKey = () => 'realtreeline'
    const trees = new THREE.Mesh(tg, tm); trees.frustumCulled = false; trees.userData.noBounce = true; trees.renderOrder = 8
    this.object.add(trees); this.trash.push(tg, tm)
  }

  /** Loads and removes tiles of the world around the player. One new tile per picture, nearest first. */
  stream(o: StreamOptions) { const s = stream(this.ctx, o); this.streams.push(s.stop); return s }
  dispose() {
    for (const s of this.streams) s()
    this.object.removeFromParent(); this.field.remove(); for (const w of this.walls) w.remove(); for (const t of this.trash) t.dispose()
  }
}

/** Rolling land with roads, rock, grass and a horizon. Call it in setup. */
export const terrain = (ctx: Ctx, o?: TerrainOptions) => new Terrain(ctx, o)

/** Tiles around the player that come and go. Works without a terrain too. */
export function stream(ctx: Ctx, o: StreamOptions) {
  const size = o.tile ?? 80, radius = o.radius ?? 160, live = new Map<string, { t: StreamTile; own: unknown[] }>(), at = new THREE.Vector3(); let stopped = false
  const free = (x: unknown): void => {
    if (Array.isArray(x)) { x.forEach(free); return }
    if (typeof x === 'function') { (x as () => void)(); return }
    const q = x as { remove?: () => void; dispose?: () => void; isObject3D?: boolean; removeFromParent?: () => void; traverse?: (f: (c: THREE.Object3D) => void) => void } | null
    if (!q || typeof q !== 'object') return
    if (q.isObject3D) { q.removeFromParent!(); q.traverse!((c) => { const g = (c as THREE.Mesh).geometry; if (g && !c.userData.sharedGeometry) g.dispose() }) } else if (q.dispose) q.dispose(); else q.remove?.()
  }
  const drop = (k: string) => { const e = live.get(k)!; live.delete(k); o.unload?.(e.t); e.own.forEach(free) }
  const tick = () => {
    if (stopped) return
    const p = ctx.player?.position ?? at.setFromMatrixPosition(ctx.camera.matrixWorld), ci = Math.floor(p.x / size), cj = Math.floor(p.z / size), r = Math.ceil(radius / size) + 1; let best = Infinity, bi = 0, bj = 0
    for (const [k, e] of live) if (Math.hypot(Math.max(0, Math.abs(e.t.x - p.x) - size / 2), Math.max(0, Math.abs(e.t.z - p.z) - size / 2)) > radius * 1.25 + 8) drop(k)
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) { const x = (i + 0.5) * size, z = (j + 0.5) * size, d = Math.hypot(Math.max(0, Math.abs(x - p.x) - size / 2), Math.max(0, Math.abs(z - p.z) - size / 2)); if (d <= radius && d < best && !live.has(`${i},${j}`)) { best = d; bi = i; bj = j } }
    if (best === Infinity) return
    const own: unknown[] = [], t: StreamTile = { i: bi, j: bj, x: (bi + 0.5) * size, z: (bj + 0.5) * size, size, seed: ((bi * 73856093) ^ (bj * 19349663)) >>> 0, keep: (thing) => { own.push(thing); return thing } }
    live.set(`${bi},${bj}`, { t, own }); const got = o.load(t); if (got !== undefined && !own.includes(got)) own.push(got)
  }
  // The scene may not change while it is being walked through, so the work waits until the picture is done.
  const hook = new Hook(() => queueMicrotask(tick)); ctx.scene.add(hook)
  const stop = () => { stopped = true; hook.removeFromParent(); for (const k of [...live.keys()]) drop(k) }
  return { /** Tiles that are there now. */ get tiles() { return [...live.values()].map((e) => e.t) }, stop, dispose: stop }
}

// ---- Shaders ----------------------------------------------------------------

const LAND_VERT = /* glsl */ `
#include <common>
attribute vec3 iTile; uniform highp sampler2D tHeight; uniform sampler2D tLie; uniform vec4 uGrid, uSteps; uniform vec3 uEye;
varying highp vec3 vLand;
float landAt(ivec2 p){ int n = int(uGrid.w); p = clamp(p, ivec2(0), ivec2(n)); return texelFetch(tHeight, p, 0).r - texelFetch(tLie, min(p, ivec2(n - 1)), 0).a * .13; }`
const LAND_POS = /* glsl */ `
vec3 transformed;
{
  int l = int(iTile.z + .5), s = 1 << l; ivec2 g = ivec2(iTile.xy + position.xz + .5), o = (g / s) & 1;
  vec2 at = uGrid.xy + vec2(g) * uGrid.z; float h = landAt(g), c = h;
  if (o.x + o.y > 0) { ivec2 e = o * s; c = (landAt(g - e) + landAt(g + e)) * .5; }
  float far = l == 0 ? uSteps.x : l == 1 ? uSteps.y : l == 2 ? uSteps.z : 1e9, k = smoothstep(far * .72, far * .98, distance(at, uEye.xz));
  transformed = vec3(at.x, mix(h, c, k) - position.y * uGrid.z * float(s) * 1.2, at.y); vLand = transformed;
}`
/** Reads photographs on the ground so that no grid of repeats shows. */
const TILE_READ = /* glsl */ `
struct Ply { vec3 c; vec2 s; float r, h, ao; };
Ply ply(sampler2D tc, sampler2D tm, float slope, vec2 uv, vec2 ux, vec2 uy, float dist, float pick){
  Ply p; float i = floor(pick), f = smoothstep(.35, .65, fract(pick)); vec2 oa = fract(vec2(i * .371, i * .713)), ob = fract(vec2(i + 1.) * vec2(.371, .713));
  vec4 a, b;
  if (f <= 0.) { a = textureGrad(tc, uv + oa, ux, uy); b = textureGrad(tm, uv + oa, ux, uy); }
  else if (f >= 1.) { a = textureGrad(tc, uv + ob, ux, uy); b = textureGrad(tm, uv + ob, ux, uy); }
  else { a = mix(textureGrad(tc, uv + oa, ux, uy), textureGrad(tc, uv + ob, ux, uy), f); b = mix(textureGrad(tm, uv + oa, ux, uy), textureGrad(tm, uv + ob, ux, uy), f); }
  float w = smoothstep(14., 70., dist);
  if (w > 0.) { vec4 c = textureGrad(tc, uv.yx * .19 + .3, ux.yx * .19, uy.yx * .19); a.rgb = mix(a.rgb, c.rgb, w * .75); }
  p.c = a.rgb; p.ao = a.a; p.s = (b.xy * 2. - 1.) * slope * (1. - w * .6); p.r = b.z; p.h = b.w; return p;
}
/** Moves the average colour of a photo to the wanted one and keeps its grain. */
vec3 toned(sampler2D tc, vec3 c, vec3 want, float keep){ vec3 mean = textureLod(tc, vec2(.5), 12.).rgb; float l = dot(c, vec3(.3, .6, .1)) / max(dot(mean, vec3(.3, .6, .1)), .01); return mix(want * l, c * want / max(mean, vec3(.01)), keep); }`
const LAND_PARS = /* glsl */ `
#include <common>
varying highp vec3 vLand; uniform vec3 uEye;
uniform sampler2D tC0, tC1, tC2, tC3, tM0, tM1, tM2, tM3, tLie, tMacro, tGloom; uniform float uS0, uS1, uS2, uS3, uKeepC, uShore, uSnowy, uFlatRough; uniform vec4 uGrid, uReal; uniform vec3 uTint[5];
#ifdef HOLES
uniform vec4 uHoleAt[HOLES]; uniform vec3 uHoleHalf[HOLES];
#endif
vec3 gN; float gR;
${TILE_READ}`
/** Mouths of tunnels: the land is not there. */
const LAND_HOLES = /* glsl */ `
for (int i = 0; i < HOLES; i++) { vec3 h = vLand - uHoleAt[i].xyz; float c = cos(uHoleAt[i].w), s = sin(uHoleAt[i].w); h.xz = vec2(c * h.x - s * h.z, s * h.x + c * h.z); if (abs(h.x) < uHoleHalf[i].x && abs(h.y) < uHoleHalf[i].y && abs(h.z) < uHoleHalf[i].z) discard; }`
const LAND_COLOR = /* glsl */ `
{
  vec2 q = vLand.xz, dx = dFdx(q), dy = dFdy(q); vec4 lie = texture2D(tLie, (q - uGrid.xy) / (uGrid.z * uGrid.w)); float dist = distance(vLand, uEye);
  vec3 N = vec3(lie.x * 2. - 1.004, 0., lie.y * 2. - 1.004); N.y = sqrt(max(.05, 1. - dot(N.xz, N.xz)));
  vec4 m1 = texture2D(tMacro, mat2(.829, .559, -.559, .829) * q / 67.), m2 = mix(texture2D(tMacro, mat2(.921, -.39, .39, .921) * q / 11.3 + .3), vec4(.5), smoothstep(60., 260., dist) * .8), m3 = texture2D(tMacro, mat2(.454, .891, -.891, .454) * q / 291. + .6);
  float steep = 1. - N.y, n = m1.g * .6 + m2.g * .4 - .5, wet = uReal.x;
  float wRock = smoothstep(.15, .27, steep + n * .16), wPath = lie.z * smoothstep(-.1, .35, lie.z + n * .9 - .15);
  float wBare = max(max(wPath, smoothstep(.055, .15, steep + n * .15) * .85), smoothstep(.66, .84, m1.a * .45 + m2.r * .3 + m3.a * .25) * .8 * (1. - uFlatRough));
  if (uFlatRough > .5) wBare = max(wBare * .8, smoothstep(.45, .7, m2.r * .5 + m1.r * .5) * .7);
  float wLow = smoothstep(uShore + 1.7, uShore + .35, vLand.y + n * 1.6), wFlat = 1.;
  wBare *= 1. - wRock; wLow *= 1. - wRock; wFlat *= (1. - wRock) * (1. - wBare) * (1. - wLow); wBare *= 1. - wLow;
  float pick = (m1.r + m3.g) * 5.;
  Ply a; a.c = vec3(0.); a.s = vec2(0.); a.r = a.h = a.ao = 0.; float sum = 0.; vec3 side = vec3(0.);
  // The taller of two materials shows first: grass between stones, soil between tufts.
  #define LAY(W, TC, TM, S, SIZE, WANT, KEEP) if (W > .01) { vec2 z = q / SIZE; Ply p = ply(TC, TM, S, z, dx / SIZE, dy / SIZE, dist, pick); float k = W * (.12 + p.h * p.h) ; k = pow(k, 1.6); a.c += toned(TC, p.c, WANT, KEEP) * k; a.s += p.s * k; a.r += p.r * k; a.ao += p.ao * k; sum += k; }
  float lush = clamp(m3.r * .75 + m1.r * .5 - .18 - steep * 1.2, 0., 1.);
  LAY(wFlat, tC0, tM0, uS0, 2.7, mix(uTint[1], uTint[0], lush) * (.82 + m2.b * .36), uKeepC)
  LAY(wBare, tC1, tM1, uS1, 2.9, uTint[2] * (.8 + m2.b * .4), .7)
  LAY(wLow, tC3, tM3, uS3, 3.6, uTint[4] * mix(.42, 1., smoothstep(uShore + .02, uShore + .55, vLand.y + n * .3)), .5)
  if (wRock > .01) {
    // Cliffs are read from the side, or the picture would run down them.
    vec3 w = abs(N); w.y *= .6; w = pow(w, vec3(4.)); w /= w.x + w.y + w.z; float yx = dFdx(vLand.y), yy = dFdy(vLand.y); const float z = 5.2; Ply p; p.c = vec3(0.); p.r = p.h = p.ao = 0.; vec3 t = vec3(0.);
    if (w.x > .05) { Ply b = ply(tC2, tM2, uS2, vec2(q.y, vLand.y) / z, vec2(dx.y, yx) / z, vec2(dy.y, yy) / z, dist, pick); p.c += b.c * w.x; p.r += b.r * w.x; p.h += b.h * w.x; p.ao += b.ao * w.x; t += vec3(0., b.s.y, b.s.x) * w.x; }
    if (w.z > .05) { Ply b = ply(tC2, tM2, uS2, vec2(q.x, vLand.y) / z, vec2(dx.x, yx) / z, vec2(dy.x, yy) / z, dist, pick + 3.); p.c += b.c * w.z; p.r += b.r * w.z; p.h += b.h * w.z; p.ao += b.ao * w.z; t += vec3(b.s.x, b.s.y, 0.) * w.z; }
    if (w.y > .05) { Ply b = ply(tC2, tM2, uS2, q / z, dx / z, dy / z, dist, pick); p.c += b.c * w.y; p.r += b.r * w.y; p.h += b.h * w.y; p.ao += b.ao * w.y; t += vec3(b.s.x, 0., b.s.y) * w.y; }
    float k = pow(wRock * (.2 + p.h * p.h), 1.6); a.c += toned(tC2, p.c, uTint[3] * (.78 + m1.b * .4), .75) * k; a.r += p.r * k; a.ao += p.ao * k; side += t * k; sum += k;
  }
  a.c /= sum; a.s /= sum; a.r /= sum; a.ao /= sum; side /= sum;
  gN = normalize(N - vec3(a.s.x, 0., a.s.y) * .85 - side * .8);
  vec3 c = a.c * mix(.62, 1.04, a.ao) * (.86 + m1.b * .28); gR = mix(.78, 1., a.r);
  float pool = wet * smoothstep(.62, .7, m2.a * .5 + m1.a * .5) * smoothstep(.02, .006, steep);
  c *= 1. - wet * .42; gR = mix(gR, .55, wet * .6); c = mix(c, c * .45, pool); gR = mix(gR, .05, pool); gN = normalize(mix(gN, N, pool));
  float white = max(uSnowy, uReal.z); if (white > .01) { float s = smoothstep(.08, .4, (white - .5) * 1.1 + (N.y - .8) * 1.2 + (m1.b - .5) * 1.7 + (n - .5) * .5 - wPath * .3 - a.s.x * .08); c = mix(c, vec3(.53, .57, .62) * (.8 + m2.g * .2 + m1.b * .2), s); gR = mix(gR, .82, s); gN = normalize(mix(gN, normalize(N + (gN - N) * .35), s)); }
  diffuseColor.rgb = c * (1. - texture2D(tGloom, (q - uGrid.xy) / (uGrid.z * uGrid.w)).r * .72);
}`
/** Without a graphics card, see engine/plain.ts. */
const PLAIN_LAND = /*@__PURE__*/ hint(`
  vec4 lie = texture2D(tLie, (vLand.xz - uGrid.xy) / (uGrid.z * uGrid.w)); vec2 tip = lie.xy * 2. - 1.004; float steep = 1. - sqrt(max(.05, 1. - dot(tip, tip)));
  diffuseColor.rgb = mix(mix(uTint[1], uTint[0], .5), uTint[2], max(lie.z, smoothstep(.055, .15, steep) * .85));
  diffuseColor.rgb = mix(mix(diffuseColor.rgb, uTint[4], smoothstep(uShore + 1.7, uShore + .35, vLand.y)), uTint[3], smoothstep(.15, .27, steep)) * (1. - steep);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.53, .57, .62), max(uSnowy, uReal.z));`)

/** Asphalt with lines, repairs, cracks and tyre marks, or two ruts through the grass. */
function roadMaterial(r: LandRoad) {
  const track = r.kind === 'track', m = new THREE.MeshStandardMaterial({ roughness: 0.9, transparent: track, depthWrite: !track }), sets = track ? [tileSet('dirt'), tileSet('mud')] : [tileSet('asphalt'), tileSet('asphalt-cracked')]
  if (!track) m.alphaToCoverage = true
  m.onBeforeCompile = (s, gl) => {
    useRenderer(gl)
    Object.assign(s.uniforms, sharedUniforms({ value: new THREE.Vector4() }), { uWide: { value: new THREE.Vector4(r.width / 2, r.lines ? 1 : 0, r.length, r.width > 9.5 ? 1 : 0) }, tC0: sets[0]!.color, tM0: sets[0]!.map, uS0: sets[0]!.slope, tC1: sets[1]!.color, tM1: sets[1]!.map, uS1: sets[1]!.slope })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRoad; varying vec4 vRoad; varying highp vec3 vLand; varying vec3 vNw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad; vLand = position; vNw = normal;')
      // A little nearer to the eye than the land under it, more so far away, without moving on screen.
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 q = projectionMatrix * vec4(mvPosition.xyz * .9965, 1.); gl_Position.z = q.z / q.w * gl_Position.w; }')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${track ? '#define TRACK\n' : ''}varying vec4 vRoad; varying highp vec3 vLand; varying vec3 vNw; uniform sampler2D tC0, tC1, tM0, tM1, tMacro; uniform float uS0, uS1; uniform vec4 uWide, uReal; vec3 gN; float gR;\n${TILE_READ}`)
      .replace('#include <color_fragment>', ROAD_COLOR + PLAIN_ROAD).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);')
  }
  m.customProgramCacheKey = () => `realroad${track}`
  return m
}
/** Without a graphics card, see engine/plain.ts. */
const PLAIN_ROAD = /*@__PURE__*/ hint(`
  if (vRoad.w < -.35 || abs(vRoad.x) > uWide.x + .1) discard;
  #ifdef TRACK
  diffuseColor = vec4(mix(vec3(.155, .115, .078), vec3(.075, .054, .038), exp(-pow((abs(vRoad.x) - .78) / .3, 2.))), smoothstep(.05, .75, uWide.x - abs(vRoad.x)));
  #else
  float side = abs(abs(vRoad.x) - uWide.x + .32) - .06, mid = uWide.w > .5 ? abs(abs(vRoad.x) - .13) - .06 : max(abs(vRoad.x) - .06, abs(fract(vRoad.y / 9.) - .5) * 9. - 1.5);
  diffuseColor.rgb = mix(vec3(.075, .074, .072), vec3(.4), uWide.y * step(.7, vRoad.z) * step(min(side, mid), 0.));
  #endif
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .66, .71), uReal.z * .8);`)
const ROAD_COLOR = /* glsl */ `
{
  vec2 q = vLand.xz, dx = dFdx(q), dy = dFdy(q); float dist = length(vViewPosition), x = vRoad.x, y = vRoad.y, wet = uReal.x, px = max(fwidth(x), fwidth(y)), hw = uWide.x;
  if (vRoad.w < -.35) discard;
  vec4 m1 = texture2D(tMacro, q / 23.), m2 = texture2D(tMacro, q.yx / 5.1), m3 = texture2D(tMacro, vec2(x / 9., y / 90.));
  vec3 c; vec2 s; float h;
#ifdef TRACK
  Ply a = ply(tC0, tM0, uS0, q / 2.6, dx / 2.6, dy / 2.6, dist, m1.r * 6.), b = ply(tC1, tM1, uS1, q / 2.8, dx / 2.8, dy / 2.8, dist, m1.g * 6.);
  float rut = exp(-pow((abs(x) - .78) / .3, 2.)), edge = hw - abs(x) + (m2.g - .5) * 1.5, mid = exp(-pow(x / .34, 2.)) * smoothstep(.42, .6, m2.r * .6 + m1.r * .4);
  c = mix(toned(tC0, a.c, vec3(.155, .115, .078), .75), toned(tC1, b.c, vec3(.075, .054, .038), .7), rut * smoothstep(.25, .6, m1.g + .15)); s = mix(a.s, b.s, rut); h = mix(a.h, b.h, rut); gR = mix(.95, .6, rut * wet);
  c *= mix(.7, 1.05, a.ao) * (1. - rut * .22);
  diffuseColor.a = smoothstep(.05, .75, edge + (h - .5) * .7) * (1. - mid * .92);
  if (diffuseColor.a < .01) discard;
#else
  Ply a = ply(tC0, tM0, uS0, q / 2.6, dx / 2.6, dy / 2.6, dist, m1.r * 6.);
  c = a.c; s = a.s; h = a.h; float ao = a.ao;
  float old = smoothstep(.5, .66, m1.g * .5 + m3.r * .5 + smoothstep(1.4, .2, hw - abs(x)) * .14);
  if (old > .01) { Ply b = ply(tC1, tM1, uS1, q / 3.8, dx / 3.8, dy / 3.8, dist, m1.b * 5.); c = mix(c, b.c, old); s = mix(s, b.s, old); ao = mix(ao, b.ao, old); }
  c = mix(vec3(dot(c, vec3(.33))), c, .6) * mix(.6, 1.05, ao) * 1.02;
  // Rectangles of newer tar where the road was opened.
  vec2 cell = vec2(floor(x / (hw * .5)), floor(y / 7.)); float hh = fract(sin(dot(cell, vec2(41.3, 289.1))) * 4375.5); vec2 f = fract(vec2(x / (hw * .5), y / 7.));
  if (hh > .93) { float e = min(min(f.x, 1. - f.x) * hw * .5 - .12, min(f.y, 1. - f.y) * 7. - .9 - hh); float p = smoothstep(-.01, .02, e); c = mix(c, c * .55, p); c *= 1. - .5 * smoothstep(.05, .0, abs(e)); }
  // Tyres polish two bands per lane and leave oil between them.
  float lanes = uWide.w > .5 ? hw * .5 : hw, lx = mod(x + hw * 2., lanes) - lanes * .5, wheel = exp(-pow((abs(lx) - .78) / .3, 2.)), oil = exp(-pow(lx / .3, 2.));
  c *= 1. + wheel * .1 - oil * .16 * m3.g; gR = mix(.93, .83, wheel);
  if (uWide.y > .5) {
    float gone = smoothstep(.34, .66, m2.g * .55 + m1.r * .45 + (.5 - h) * .3), edgeL = abs(abs(x) - (hw - .32)) - .06, mid = abs(x) - .06, dash = abs(fract(y / 9.) - .5) * 9. - 1.5;
    if (uWide.w > .5) mid = min(abs(abs(x) - .13) - .06, max(abs(abs(x) - hw * .5) - .06, dash)); else mid = max(mid, dash);
    float line = smoothstep(.5, .9, vRoad.z) * clamp(.5 - min(edgeL, mid) / px, 0., 1.) * mix(1., .28, gone) * min(1., .13 / px + .25);
    c = mix(c, vec3(.44, .43, .4) * (.75 + h * .4), line * .85); gR = mix(gR, .7, line); s *= 1. - line * .5;
  }
  // Grit gathers at the edge and the edge itself has crumbled.
  float in_ = max(hw - abs(x), .9 - vRoad.z), grit = smoothstep(.9, .0, in_ + (m2.g - .5) * .8); c = mix(c, vec3(.17, .145, .112) * (.7 + h * .7), grit * .75);
  float e = in_ + .12 + (m2.r - .5) * .42 + (m1.a - .5) * .2; diffuseColor.a = clamp(e / min(px, .3) + .5, 0., 1.); if (diffuseColor.a < .02) discard;
  float pool = wet * smoothstep(.5, .62, m1.a * .45 + m2.a * .3 + (1. - h) * .3 + wheel * .06); c *= 1. - wet * .45; gR = mix(gR, .42, wet); gR = mix(gR, .04, pool); s *= 1. - pool;
#endif
  gN = normalize(vNw - vec3(s.x, 0., s.y) * .8);
  float white = uReal.z; if (white > .01) { float k = smoothstep(.9 - white * .8, 1.2 - white * .8, m2.g * .5 + m1.r * .3 + .2); c = mix(c, vec3(.62, .66, .71), k * .85); }
  diffuseColor.rgb = c;
}`
