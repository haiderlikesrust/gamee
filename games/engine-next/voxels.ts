import * as THREE from 'three'
import { clamp, fbm, noise, shade, smooth, toColor, toVec, type ColorLike, type Vec3 } from './math'
import { clayMaterial, type ClayMaterial } from './materials'
import type { Collider } from './physics'
import { FirstPerson } from './players'
import type { Point } from './pointer'
import { Sculpt } from './sculpt'
import type { Ctx } from './types'

// A finite world of blocks. Faces of equal blocks are merged, and the shader
// rounds every block, so a large landscape stays a handful of draw calls and
// still looks like single clay cubes. Colliders are merged boxes, so players,
// mobs, balls and rays treat it like any other level.

export type BlockLook = ColorLike | {
  color: ColorLike
  /** Colour of the top. It runs a little down the sides, like grass on soil. */
  top?: ColorLike
  /** Above 1.5 it blooms. */
  glow?: number
  rough?: number
  metal?: number
  /** Seconds to dig it. Default 0.45. Infinity cannot be broken. */
  hard?: number
  /** See-through and nothing collides with it. */
  liquid?: boolean
}
export interface Block { name: string; color: THREE.Color; top: THREE.Color | null; glow: number; rough: number; metal: number; hard: number; liquid: boolean }

const N = 16
const AO = [0.52, 0.7, 0.86, 1]

/** Faces of one chunk. get returns a block number, 0 for air, also for cells just outside. */
export interface ChunkMesh { quads: number; pos: number[]; nor: number[]; col: number[]; mat: number[]; top: number[]; idx: number[]; liquid: { quads: number; pos: number[]; nor: number[]; col: number[]; mat: number[]; idx: number[] } }
const mask = new Int32Array(N * N)

/** Turns blocks into as few rectangles as possible. Pure, so it can be tested without a page. */
export function meshChunk(get: (x: number, y: number, z: number) => number, blocks: readonly (Block | null)[], x0 = 0, y0 = 0, z0 = 0): ChunkMesh {
  const out: ChunkMesh = { quads: 0, pos: [], nor: [], col: [], mat: [], top: [], idx: [], liquid: { quads: 0, pos: [], nor: [], col: [], mat: [], idx: [] } }
  const o = [x0, y0, z0] as const, solid = (x: number, y: number, z: number) => { const b = blocks[get(x, y, z)]; return b && !b.liquid ? 1 : 0 }
  const p: [number, number, number] = [0, 0, 0], q: [number, number, number] = [0, 0, 0], du: [number, number, number] = [0, 0, 0], dv: [number, number, number] = [0, 0, 0]
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3
    for (const dir of [1, -1]) for (let layer = 0; layer < N; layer++) {
      let any = false
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        p[axis] = o[axis]! + layer; p[u] = o[u]! + i; p[v] = o[v]! + j
        const id = get(p[0], p[1], p[2]), b = blocks[id]
        let k = 0
        if (b) {
          q[0] = p[0]; q[1] = p[1]; q[2] = p[2]; q[axis]! += dir
          const other = blocks[get(q[0], q[1], q[2])]
          if (!other || (other.liquid && !b.liquid)) {
            k = id << 8
            if (!b.liquid) {
              // Shade of each corner from the three blocks around it, one step out from the face.
              const at = (a: number, c: number) => { du[0] = q[0]; du[1] = q[1]; du[2] = q[2]; du[u]! += a; du[v]! += c; return solid(du[0], du[1], du[2]) }
              const l = at(-1, 0), r = at(1, 0), d = at(0, -1), t = at(0, 1), corner = (a: number, c: number, e: number) => (a && c ? 0 : 3 - a - c - e)
              k |= corner(l, d, at(-1, -1)) | (corner(r, d, at(1, -1)) << 2) | (corner(r, t, at(1, 1)) << 4) | (corner(l, t, at(-1, 1)) << 6)
            }
            any = true
          }
        }
        mask[j * N + i] = k
      }
      if (!any) continue
      for (let j = 0; j < N; j++) for (let i = 0; i < N;) {
        const k = mask[j * N + i]!
        if (!k) { i++; continue }
        const b = blocks[k >> 8]!, a0 = k & 3, a1 = (k >> 2) & 3, a2 = (k >> 4) & 3, a3 = (k >> 6) & 3
        // A shaded face may only grow along the direction in which its shade stays the same.
        let w = 1, h = 1
        if (b.liquid || (a0 === a1 && a3 === a2)) while (i + w < N && mask[j * N + i + w] === k) w++
        if (b.liquid || (a0 === a3 && a1 === a2)) grow: while (j + h < N) { for (let s = 0; s < w; s++) if (mask[(j + h) * N + i + s] !== k) break grow; h++ }
        for (let y = 0; y < h; y++) for (let s = 0; s < w; s++) mask[(j + y) * N + i + s] = 0
        p[axis] = o[axis]! + layer + (dir > 0 ? 1 : 0); p[u] = o[u]! + i; p[v] = o[v]! + j
        du[0] = du[1] = du[2] = dv[0] = dv[1] = dv[2] = 0; du[u] = w; dv[v] = h
        const t = b.liquid ? out.liquid : out, base = t.pos.length / 3, sink = b.liquid && axis === 1 && dir > 0 ? 0.14 : 0, side = axis !== 1
        t.quads++
        const shades = b.liquid ? [3, 3, 3, 3] : [a0, a1, a2, a3], c = axis === 1 && dir > 0 && b.top ? b.top : b.color
        for (let n = 0; n < 4; n++) {
          const fu = n === 1 || n === 2 ? 1 : 0, fv = n > 1 ? 1 : 0, s = AO[shades[n]!]!
          t.pos.push(p[0] + du[0] * fu + dv[0] * fv, p[1] + du[1] * fu + dv[1] * fv - sink, p[2] + du[2] * fu + dv[2] * fv)
          t.nor.push(axis === 0 ? dir : 0, axis === 1 ? dir : 0, axis === 2 ? dir : 0)
          t.col.push(c.r * s, c.g * s, c.b * s); t.mat.push(b.rough, b.metal, b.glow / 10)
          if (!b.liquid) { const k2 = side && b.top ? s : 0; out.top.push(b.top ? b.top.r * k2 : 0, b.top ? b.top.g * k2 : 0, b.top ? b.top.b * k2 : 0, k2 ? 1 : 0) }
        }
        // Split along the darker diagonal, or shaded corners get a visible fold.
        const flip = a0 + a2 < a1 + a3, tri = flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3]
        for (let n = 0; n < 6; n += 3) if (dir > 0) t.idx.push(base + tri[n]!, base + tri[n + 1]!, base + tri[n + 2]!); else t.idx.push(base + tri[n]!, base + tri[n + 2]!, base + tri[n + 1]!)
        i += w
      }
    }
  }
  return out
}

/** Merges solid cells of a chunk into boxes [x, y, z, w, h, d]. */
export function mergeBoxes(solid: (x: number, y: number, z: number) => boolean, nx = N, ny = N, nz = N): number[][] {
  const used = new Uint8Array(nx * ny * nz), id = (x: number, y: number, z: number) => (y * nz + z) * nx + x, free = (x: number, y: number, z: number) => !used[id(x, y, z)] && solid(x, y, z), out: number[][] = []
  for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    if (!free(x, y, z)) continue
    let w = 1, d = 1, h = 1
    while (x + w < nx && free(x + w, y, z)) w++
    deep: while (z + d < nz) { for (let i = 0; i < w; i++) if (!free(x + i, y, z + d)) break deep; d++ }
    high: while (y + h < ny) { for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) if (!free(x + i, y + h, z + j)) break high; h++ }
    for (let k = 0; k < h; k++) for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) used[id(x + i, y + k, z + j)] = 1
    out.push([x, y, z, w, h, d])
  }
  return out
}

let blockMaterial: ClayMaterial | null = null
/** Clay with soft block edges, a small difference in tone per block and tops that run down the sides. */
function blockClay() {
  if (blockMaterial) return blockMaterial
  const m = (blockMaterial = clayMaterial()), before = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTop; varying vec4 vTop; varying vec3 vCell, vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = position; vFace = normal; vTop = aTop;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vTop; varying vec3 vCell, vFace; vec3 gEdge = vec3(0.);
float blockHash(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 inner = vCell - vFace * .5, id = floor(inner), d = fract(inner) - .5; d *= 1. - abs(vFace);
  float px = max(max(fwidth(vCell.x), fwidth(vCell.y)), fwidth(vCell.z)), near = 1. - smoothstep(.12, .5, px);
  if (vTop.a > .5) { float drip = .69 + .1 * sin((vCell.x + vCell.z) * 6.2832 + id.y) + .07 * sin((vCell.x + vCell.z) * 15.7 + id.x * 2.); diffuseColor.rgb = mix(diffuseColor.rgb, vTop.rgb, smoothstep(drip - .02 - px, drip + .02 + px, d.y + .5)); }
  diffuseColor.rgb *= .955 + .09 * blockHash(id);
  vec3 b = smoothstep(vec3(.37), vec3(.5), abs(d)); gEdge = sign(d) * b * near;
  float groove = smoothstep(.44, .5, max(max(abs(d.x), abs(d.y)), abs(d.z))); diffuseColor.rgb *= 1. - .3 * groove * near;
}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(normalize(vFace + gEdge * .95), 0.)).xyz);')
  }
  m.customProgramCacheKey = () => 'clay-blocks'
  return m
}

let waterClay: ClayMaterial | null = null
const water = () => { const m = clayMaterial({ glass: true }); m.opacity = 0.8; return m }

const CRACK_FRAG = /* glsl */ `
uniform float uDone; varying vec3 vP, vN;
vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
void main(){
  vec3 a = abs(vN); vec2 p = (a.y > .5 ? vP.xz : a.x > .5 ? vP.zy : vP.xy) * 3.2 + 7.; vec2 i = floor(p), f = fract(p); float d1 = 9., d2 = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), r = g + h2(i + g) * .8 - f; float d = length(r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  float reach = length(p - 7.) / 2.3, line = 1. - smoothstep(.02, .05 + .07 * uDone, d2 - d1);
  float k = line * smoothstep(reach - .1, reach + .1, uDone * 1.35);
  if (k < .02) discard; gl_FragColor = vec4(vec3(.012, .01, .012), k * .82);
}`

export interface VoxelHit {
  /** Block that was hit. */
  x: number; y: number; z: number
  name: string
  /** Free cell in front of the face that was hit. */
  nx: number; ny: number; nz: number
  distance: number
  point: THREE.Vector3
}
export interface VoxelOptions {
  /** Blocks: [width, height, depth]. Default [64, 32, 64]. */
  size?: [number, number, number]
  /** Edge of a block in metres. Default 1. */
  cell?: number
  /** Middle of the underside. */
  at?: Vec3
  /** Your blocks by name. They are added to the ready ones: grass, dirt, stone, sand, wood, leaves, plank, brick, snow, ore, lamp, water. */
  palette?: Record<string, BlockLook>
  /** Block for every cell, or null for air. Default: hills with trees, ore and water. */
  generate?: (x: number, y: number, z: number) => string | null | undefined
  /** For the ready landscape: height of the hills, water level (0 is dry), trees per 100 columns, seed. */
  hills?: number; sea?: number; trees?: number; seed?: number
  /** Invisible walls around the world. Default true. */
  walls?: boolean
  /** Mobs hop up single blocks by themselves, and on phones the player too. Default true. */
  hop?: boolean
  /** Keeps what players built when a new run starts. Default false: every run gets the fresh world. */
  keep?: boolean
}
interface Chunk { cx: number; cy: number; cz: number; mesh: THREE.Mesh | null; water: THREE.Mesh | null; colliders: Collider[] }

const dir = new THREE.Vector3(), eye = new THREE.Vector3(), tmp = new THREE.Vector3()

export class Voxels {
  readonly size: readonly [number, number, number]
  readonly cell: number
  readonly blocks: (Block | null)[] = [null]
  /** Called after a block changed. null is air. */
  onChange: ((x: number, y: number, z: number, now: string | null, was: string | null) => void) | null = null
  /** Block the player looks at or points at. Set by aim, dig and build. */
  aimed: VoxelHit | null = null
  private ids = new Map<string, number>(); private data: Uint8Array; private first: Uint8Array; private begun = false; /** Cells of the trees that came with the world. */ private plants = new Set<number>(); private chunks: Chunk[] = []; private dirty = new Set<Chunk>()
  private origin = new THREE.Vector3(); private group = new THREE.Group(); private frameBox: THREE.Group; private crack: THREE.Mesh; private walls: Collider[] = []; private hop: boolean; private keep: boolean
  private digging = ''; private dug = 0; private showFor = 0; private tapT = 0; private hits: VoxelHit = { x: 0, y: 0, z: 0, name: '', nx: 0, ny: 0, nz: 0, distance: 0, point: new THREE.Vector3() }

  constructor(private ctx: Ctx, o: VoxelOptions = {}) {
    const [w, h, d] = (this.size = (o.size ?? [64, 32, 64]).map((x) => Math.max(1, Math.round(x))) as [number, number, number]), k = (this.cell = o.cell ?? 1), { theme, physics } = ctx
    if (w * h * d > 1_500_000) throw new Error('ctx.voxels: this world is too large. Stay under 1,500,000 blocks, for example [128, 40, 128].')
    const ready: Record<string, BlockLook> = {
      grass: { color: '#b98a60', top: '#a3cf72' }, dirt: '#b98a60', stone: { color: '#b3b5bc', hard: 0.9 }, sand: '#e8cd94', wood: { color: '#a97f5c', hard: 0.7 }, leaves: { color: '#74b06a', hard: 0.15 }, plank: '#d19a5e', brick: { color: shade(theme.primary, -0.05), hard: 0.9 }, snow: '#f3f7fc',
      ore: { color: theme.accent, glow: 0.9, metal: 0.4, rough: 0.35, hard: 1.4 }, lamp: { color: theme.accent, glow: 3 }, water: { color: '#1b84bd', liquid: true, rough: 0.1 },
    }
    for (const [name, look] of Object.entries({ ...ready, ...o.palette })) {
      const x = typeof look === 'object' && !(look instanceof THREE.Color) ? look : { color: look as ColorLike }
      this.ids.set(name, this.blocks.length)
      this.blocks.push({ name, color: toColor(x.color), top: x.top !== undefined ? toColor(x.top) : null, glow: x.glow ?? 0, rough: x.rough ?? 0.85, metal: x.metal ?? 0, hard: x.hard ?? 0.45, liquid: x.liquid ?? false })
    }
    if (this.blocks.length > 255) throw new Error('ctx.voxels: at most 254 kinds of blocks')
    this.hop = o.hop ?? true; this.keep = o.keep ?? false
    const at = o.at ?? [0, 0, 0]
    this.origin.set(at[0] - (w * k) / 2, at[1], at[2] - (d * k) / 2)
    this.data = new Uint8Array(w * h * d)
    if (o.generate) { const g = o.generate; for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) { const n = g(x, y, z); if (n) this.data[(y * d + z) * w + x] = this.id(n) } }
    else this.land(o)
    this.first = this.data.slice()
    this.group.position.copy(this.origin); this.group.scale.setScalar(k); ctx.scene.add(this.group)
    for (let cy = 0; cy * N < h; cy++) for (let cz = 0; cz * N < d; cz++) for (let cx = 0; cx * N < w; cx++) { const c: Chunk = { cx, cy, cz, mesh: null, water: null, colliders: [] }; this.chunks.push(c); this.make(c) }
    // Under everything there is a floor, and around it walls nobody sees.
    physics.addField(() => 0, Math.max(w, d) * k, at)
    this.floor = [...physics.colliders].pop()!
    if (o.walls !== false) for (const [x, z, sx, sz] of [[w * k / 2 + 0.5, 0, 1, d * k + 2], [-w * k / 2 - 0.5, 0, 1, d * k + 2], [0, d * k / 2 + 0.5, w * k + 2, 1], [0, -d * k / 2 - 0.5, w * k + 2, 1]] as const) this.walls.push(physics.add({ at: [at[0] + x, at[1], at[2] + z], size: [sx, h * k + 40, sz], seeThrough: true, tag: 'edge' }))
    const s = new Sculpt()
    for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) { s.box([1.03, 0.035, 0.035], { at: [0, a, b], color: '#ffffff', glow: 1.2, seg: 1 }); s.box([0.035, 1.03, 0.035], { at: [a, 0, b], color: '#ffffff', glow: 1.2, seg: 1 }); s.box([0.035, 0.035, 1.03], { at: [a, b, 0], color: '#ffffff', glow: 1.2, seg: 1 }) }
    this.frameBox = s.mesh(); for (const m of this.frameBox.children) m.castShadow = false
    this.crack = new THREE.Mesh(new THREE.BoxGeometry(1.006, 1.006, 1.006), new THREE.ShaderMaterial({ vertexShader: 'varying vec3 vP, vN; void main(){ vP = position; vN = normal; vec4 p = modelViewMatrix * vec4(position, 1.); p.xyz *= .999; gl_Position = projectionMatrix * p; }', fragmentShader: CRACK_FRAG, uniforms: { uDone: { value: 0 } }, transparent: true, depthWrite: false }))
    this.frameBox.visible = this.crack.visible = false; this.group.add(this.frameBox, this.crack)
  }
  private floor: Collider
  private id(name: string) { const i = this.ids.get(name); if (i === undefined) throw new Error(`Unknown block "${name}". Add it to the palette of ctx.voxels.`); return i }

  // ---- Reading ----------------------------------------------------------------

  private raw(x: number, y: number, z: number) { const [w, h, d] = this.size; return x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= d ? 0 : this.data[(y * d + z) * w + x]! }
  /** Name of the block in a cell, or null for air. */
  get(x: number, y: number, z: number): string | null { return this.blocks[this.raw(x, y, z)]?.name ?? null }
  solid(x: number, y: number, z: number) { const b = this.blocks[this.raw(x, y, z)]; return !!b && !b.liquid }
  /** Cell that contains a point of the world: [x, y, z]. */
  cellAt(p: Point): [number, number, number] { const o = this.origin, k = this.cell; return [Math.floor((p.x - o.x) / k), Math.floor((p.y - o.y) / k), Math.floor((p.z - o.z) / k)] }
  /** Middle of a cell in the world. */
  center(x: number, y: number, z: number, out = new THREE.Vector3()) { return out.set(x + 0.5, y + 0.5, z + 0.5).multiplyScalar(this.cell).add(this.origin) }
  /** Point on top of the highest solid block at x, z in the world. Grown trees do not count. Good for spawning. */
  top(x: number, z: number, out = new THREE.Vector3()) { const [cx, , cz] = this.cellAt({ x, y: 0, z }), [w, , d] = this.size; let y = this.size[1]; while (y > 0 && (!this.solid(cx, y - 1, cz) || this.plants.has(((y - 1) * d + cz) * w + cx))) y--; return out.set(x, this.origin.y + y * this.cell, z) }
  /** True when a point is in a liquid block. */
  inLiquid(p: Point) { const [x, y, z] = this.cellAt(p), b = this.blocks[this.raw(x, y, z)]; return !!b?.liquid }
  count(name: string) { const i = this.id(name); let n = 0; for (const x of this.data) if (x === i) n++; return n }

  // ---- Changing ---------------------------------------------------------------

  /** Changes one cell. null makes it air. Returns false outside the world. */
  set(x: number, y: number, z: number, name: string | null): boolean {
    const [w, h, d] = this.size
    if (x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= d) return false
    const i = (y * d + z) * w + x, was = this.data[i]!, now = name ? this.id(name) : 0
    if (was === now) return true
    this.data[i] = now; this.touch(x, y, z)
    this.onChange?.(x, y, z, name, this.blocks[was]?.name ?? null)
    return true
  }
  /** Fills a box of cells, both corners included. */
  fill(a: Vec3, b: Vec3, name: string | null) { for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++) for (let z = Math.min(a[2], b[2]); z <= Math.max(a[2], b[2]); z++) for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++) this.set(x, y, z, name); return this }
  /** Blows a round hole. Unbreakable blocks stay. Returns how many blocks went. */
  blast(at: Point, radius: number) {
    const [cx, cy, cz] = this.cellAt(at), r = Math.ceil(radius / this.cell)
    let n = 0
    for (let y = cy - r; y <= cy + r; y++) for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) {
      if (y < 1 || this.center(x, y, z, tmp).distanceTo(at as THREE.Vector3) > radius) continue
      const b = this.blocks[this.raw(x, y, z)]
      if (b && !b.liquid && b.hard < Infinity) { n++; this.set(x, y, z, null) }
    }
    return n
  }
  private touch(x: number, y: number, z: number) {
    const [w, h, d] = this.size, nx = Math.ceil(w / N), nz = Math.ceil(d / N)
    // Shading looks one block past the edge, so neighbours change too.
    for (const by of new Set([y - 1, y, y + 1].map((v) => Math.floor(v / N)))) for (const bz of new Set([z - 1, z, z + 1].map((v) => Math.floor(v / N)))) for (const bx of new Set([x - 1, x, x + 1].map((v) => Math.floor(v / N)))) if (bx >= 0 && by >= 0 && bz >= 0 && bx * N < w && by * N < h && bz * N < d) this.dirty.add(this.chunks[(by * nz + bz) * nx + bx]!)
  }

  /** Changes since the world was made, small enough to keep in a variable. Give it to load(). */
  save(): number[] { const out: number[] = []; for (let i = 0; i < this.data.length; i++) if (this.data[i] !== this.first[i]) out.push(i, this.data[i]!); return out }
  /** Brings saved changes back. Without an argument the world is new again. */
  load(edits: readonly number[] = []) {
    const [w, , d] = this.size, next = this.first.slice()
    for (let i = 0; i < edits.length; i += 2) next[edits[i]!] = edits[i + 1]!
    for (let i = 0; i < next.length; i++) if (next[i] !== this.data[i]) { this.data[i] = next[i]!; this.touch(i % w, Math.floor(i / (w * d)), Math.floor(i / w) % d) }
    this.flush()
    return this
  }

  // ---- Aiming, digging, building ------------------------------------------------

  /** First solid block along a ray, or null. The result is reused by the next call. */
  ray(from: THREE.Vector3, along: THREE.Vector3, reach: number): VoxelHit | null {
    const k = this.cell, l = along.length() || 1, d = [along.x / l, along.y / l, along.z / l] as const, o = [(from.x - this.origin.x) / k, (from.y - this.origin.y) / k, (from.z - this.origin.z) / k] as const, max = reach / k
    const p = [Math.floor(o[0]), Math.floor(o[1]), Math.floor(o[2])] as [number, number, number], s = d.map((v) => (v > 0 ? 1 : -1)), step = d.map((v) => (Math.abs(v) < 1e-9 ? Infinity : 1 / Math.abs(v))), t = d.map((v, i) => (Math.abs(v) < 1e-9 ? Infinity : (v > 0 ? p[i]! + 1 - o[i]! : o[i]! - p[i]!) / Math.abs(v)))
    let axis = 1, at = 0
    for (let n = 0; n < 1200 && at <= max; n++) {
      if (n && this.solid(p[0], p[1], p[2])) {
        const h = this.hits
        h.x = h.nx = p[0]; h.y = h.ny = p[1]; h.z = h.nz = p[2]; h.name = this.get(p[0], p[1], p[2])!; h.distance = at * k; h.point.copy(from).addScaledVector(along, (at * k) / l)
        if (axis === 0) h.nx -= s[0]!; else if (axis === 1) h.ny -= s[1]!; else h.nz -= s[2]!
        return h
      }
      axis = t[0]! < t[1]! ? (t[0]! < t[2]! ? 0 : 2) : t[1]! < t[2]! ? 1 : 2
      at = t[axis]!; t[axis]! += step[axis]!; p[axis]! += s[axis]!
    }
    return null
  }
  /** Block the player looks at within reach, or the one under the pointer when there is no controller. Shows a frame around it. */
  aim(reach = 5.5): VoxelHit | null {
    const p = this.ctx.player
    let h: VoxelHit | null
    if (p instanceof FirstPerson) h = this.ray(p.eye, p.forward, reach)
    else if (p) { const c = this.ctx.camera; c.getWorldDirection(dir); eye.copy(c.position); h = this.ray(eye, dir, reach + 12); if (h && h.point.distanceTo(p.eye) > reach) h = null }
    else h = this.ctx.pointer.present ? this.ray(this.ctx.pointer.ray.origin, this.ctx.pointer.ray.direction, 400) : null
    this.aimed = h
    if (h) { this.showFor = 0.05; this.frameBox.position.set(h.x + 0.5, h.y + 0.5, h.z + 0.5) } else this.showFor = 0
    return h
  }
  /** Digs the aimed block. Call it every update, with dt times the power of the tool while the button is held and 0 otherwise. Returns the name of a block that broke. */
  dig(work: number, reach = 5.5): string | null {
    const h = this.aim(reach), key = h ? `${h.x},${h.y},${h.z}` : ''
    if (!h || !(work > 0) || key !== this.digging) { this.digging = work > 0 ? key : ''; this.dug = 0; this.tapT = 0; if (!h || !(work > 0)) { this.crack.visible = false; return null } }
    const b = this.blocks[this.raw(h.x, h.y, h.z)]!, hard = h.y === 0 ? Infinity : b.hard
    this.dug += work; this.tapT -= this.ctx.time.dt
    if (this.tapT <= 0) { this.tapT = 0.19; this.ctx.audio.play('impact', { at: h.point, volume: 0.45, pitch: hard > 0.8 ? 1.5 : 0.9 }); this.ctx.fx.debris(h.point, { count: 2, size: 0.07 * this.cell, speed: 2, color: b.top ?? b.color }) }
    if (this.dug < hard) { this.crack.visible = hard < Infinity; this.crack.position.copy(this.frameBox.position); (this.crack.material as THREE.ShaderMaterial).uniforms.uDone!.value = clamp(this.dug / hard); return null }
    this.digging = ''; this.dug = 0; this.crack.visible = false
    this.breakAt(h.x, h.y, h.z)
    return b.name
  }
  /** Breaks a block with pieces and sound. Returns its name, or null when it cannot break. */
  breakAt(x: number, y: number, z: number): string | null {
    const b = this.blocks[this.raw(x, y, z)]
    if (!b || b.liquid || y === 0 || b.hard === Infinity) return null
    const c = this.center(x, y, z, new THREE.Vector3())
    this.set(x, y, z, null)
    this.ctx.fx.debris(c, { count: 9, size: 0.17 * this.cell, speed: 3.6, color: b.top ?? b.color }); this.ctx.audio.play('impact', { at: c, volume: 0.9, pitch: 0.7 })
    return b.name
  }
  /** Places a block in front of the aimed one. Refuses where somebody stands. Returns true when it was placed. */
  build(name: string, reach = 5.5): boolean {
    const h = this.aim(reach)
    if (!h || this.solid(h.nx, h.ny, h.nz)) return false
    const c = this.center(h.nx, h.ny, h.nz, tmp), k = this.cell / 2, hits = (p: Point, r: number, tall: number) => Math.abs(p.x - c.x) < k + r - 0.02 && Math.abs(p.z - c.z) < k + r - 0.02 && p.y < c.y + k - 0.02 && p.y + tall > c.y - k + 0.02
    if (!this.blocks[this.id(name)]!.liquid) { const p = this.ctx.player; if (p && hits(p.position, p.radius, p.height)) return false; for (const m of this.ctx.mobs.list) if (!m.dead && hits(m.position, m.radius, m.height)) return false }
    if (!this.set(h.nx, h.ny, h.nz, name)) return false
    this.ctx.audio.play('step', { at: c, volume: 1, pitch: 0.8 }); this.ctx.fx.dust(c, 0.6)
    return true
  }

  // ---- Drawing ----------------------------------------------------------------

  private flush() { for (const c of this.dirty) this.make(c); this.dirty.clear() }
  private make(c: Chunk) {
    const [w, h, d] = this.size, x0 = c.cx * N, y0 = c.cy * N, z0 = c.cz * N, { physics } = this.ctx, k = this.cell, o = this.origin
    const m = meshChunk((x, y, z) => this.raw(x, y, z), this.blocks, x0, y0, z0)
    c.mesh = this.show(c.mesh, m, m.top, blockClay()); c.water = this.show(c.water, m.liquid, null, (waterClay ??= water()))
    for (const x of c.colliders) x.remove()
    c.colliders = mergeBoxes((x, y, z) => this.solid(x0 + x, y0 + y, z0 + z), Math.min(N, w - x0), Math.min(N, h - y0), Math.min(N, d - z0)).map(([x, y, z, a, b, e]) => physics.add({ at: [o.x + (x0 + x! + a! / 2) * k, o.y + (y0 + y!) * k, o.z + (z0 + z! + e! / 2) * k], size: [a! * k, b! * k, e! * k], tag: 'block' }))
  }
  private show(old: THREE.Mesh | null, m: { pos: number[]; nor: number[]; col: number[]; mat: number[]; idx: number[] }, top: number[] | null, material: THREE.Material): THREE.Mesh | null {
    old?.geometry.dispose()
    if (!m.idx.length) { old?.removeFromParent(); return null }
    const g = new THREE.BufferGeometry(), wide = (a: number[]) => Uint16Array.from(a, (x) => Math.round(clamp(x) * 65535)), small = (a: number[]) => Uint8Array.from(a, (x) => Math.round(clamp(x) * 255))
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.Int8BufferAttribute(Int8Array.from(m.nor, (x) => x * 127), 3, true)); g.setAttribute('color', new THREE.Uint16BufferAttribute(wide(m.col), 3, true)); g.setAttribute('aMat', new THREE.Uint8BufferAttribute(small(m.mat), 3, true))
    if (top) g.setAttribute('aTop', new THREE.Uint16BufferAttribute(wide(top), 4, true))
    g.setIndex(m.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(m.idx, 1) : new THREE.Uint16BufferAttribute(m.idx, 1)); g.computeBoundingSphere()
    if (old) { old.geometry = g; return old }
    const mesh = new THREE.Mesh(g, material)
    mesh.castShadow = mesh.receiveShadow = !!top; if (!top) mesh.renderOrder = 2
    this.group.add(mesh)
    return mesh
  }

  private land(o: VoxelOptions) {
    const [w, h, d] = this.size, seed = o.seed ?? 5, hills = o.hills ?? h * 0.3, sea = o.sea ?? Math.round(h * 0.22), trees = (o.trees ?? 1.2) / 100, base = Math.max(sea, 2) + 1
    const put = (x: number, y: number, z: number, id: number, over = true) => { if (x >= 0 && y >= 0 && z >= 0 && x < w && y < h && z < d) { const i = (y * d + z) * w + x; if (over || !this.data[i]) this.data[i] = id } }
    const id = (n: string) => this.id(n), grass = id('grass'), dirt = id('dirt'), stone = id('stone'), sand = id('sand'), ore = id('ore'), water = id('water'), wood = id('wood'), leaves = id('leaves'), snow = id('snow')
    const tops: [number, number, number][] = [], raw = new Float32Array(w * d)
    for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) raw[z * w + x] = fbm(x / 34, z / 34, 4, seed)
    // Every seed gets the same share of low land, so no world is all lake or all rock.
    const order = raw.slice().sort(), low = order[Math.floor(order.length * 0.22)]!, span = Math.max(0.3, order[order.length - 1]! - low)
    // Hills around a gentle clearing in the middle, where runs usually start.
    for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
      const mid = smooth(1.35 - Math.hypot(x - w / 2, z - d / 2) / 12), n = clamp((raw[z * w + x]! - low) / span, -0.25, 1) * (1 - mid) + 0.22 * mid, high = clamp(Math.round(base - 0.6 + 1.1 * fbm(x / 13, z / 13, 2, seed + 9) + (n < 0 ? n * 1.4 : n * 0.3 + n * n * 0.9) * hills), 1, h - 2), beach = sea > 0 && high <= sea
      for (let y = 0; y < high; y++) {
        const cave = noise(x / 9 + y / 7, z / 9 - y / 11, seed + 3) + noise(x / 8 - 40, (y + z) / 7, seed + 4)
        if (y > 1 && y < high - 3 && cave > 1.02) continue
        put(x, y, z, y === high - 1 ? (beach ? sand : high > base + hills * 0.95 ? snow : grass) : y > high - 4 ? (beach ? sand : dirt) : noise(x * 0.61 + y * 0.37, z * 0.61 - y * 0.41, seed + 5) > 0.72 ? ore : stone)
      }
      if (sea > 0) for (let y = high; y < sea; y++) put(x, y, z, water, false)
      if (!beach && high <= base + hills * 0.95) tops.push([x, high, z])
    }
    // Trees keep apart by only growing where a repeatable random number is the largest around.
    const roll = (x: number, z: number) => { const s = Math.sin(x * 127.1 + z * 311.7 + seed * 17.3) * 43758.5453; return s - Math.floor(s) }
    for (const [x, y, z] of tops) {
      const r = roll(x, z)
      // The middle stays free, so a player can start there.
      if (r > 1 - trees * 1.1 && Math.hypot(x - w / 2, z - d / 2) > 5 && x > 2 && z > 2 && x < w - 3 && z < d - 3 && [-1, 0, 1].every((a) => [-1, 0, 1].every((b) => (a === 0 && b === 0) || roll(x + a, z + b) < r))) {
        const tall = 4 + Math.floor(r * 997) % 2
        for (let j = -2; j <= 1; j++) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.abs(a) + Math.abs(b) + (j > 0 ? j * 2 : j < -1 ? 1 : 0) < 4) { put(x + a, y + tall + j, z + b, leaves, false); this.plants.add(((y + tall + j) * d + z + b) * w + x + a) }
        for (let j = 0; j < tall; j++) { put(x, y + j, z, wood); this.plants.add(((y + j) * d + z) * w + x) }
      }
    }
  }

  // ---- Per step ---------------------------------------------------------------

  /** Called by the engine each update. */
  step(dt: number) {
    this.showFor -= dt
    if (!this.hop) return
    for (const m of this.ctx.mobs.list) if (!m.dead && m.grounded && !m.o.fly) { const w = (m as unknown as { wish: THREE.Vector3 }).wish; if (this.ledge(m.position, w.x, w.z, m.radius, m.height)) m.jump(Math.sqrt(2 * this.ctx.physics.gravity * this.cell * 1.35), w.x, w.z) }
    const p = this.ctx.player
    if (p && p.grounded && !p.dead && this.ctx.input.device === 'touch' && this.ctx.input.move.length() > 0.4) { const m = this.ctx.input.move, s = Math.sin(p.yaw), c = Math.cos(p.yaw); if (this.ledge(p.position, s * m.y - c * m.x, c * m.y + s * m.x, p.radius, p.height)) p.push(0, Math.sqrt(2 * this.ctx.physics.gravity * this.cell * 1.35), 0) }
  }
  /** One block in the way with room above it. */
  private ledge(p: Point, x: number, z: number, radius: number, height: number) {
    const l = Math.hypot(x, z), o = this.origin, k = this.cell
    if (l < 0.5) return false
    const r = radius + 0.18, cx = Math.floor((p.x + (x / l) * r - o.x) / k), cz = Math.floor((p.z + (z / l) * r - o.z) / k), y = Math.floor((p.y + 0.1 - o.y) / k), tall = Math.ceil(height / k), px = Math.floor((p.x - o.x) / k), pz = Math.floor((p.z - o.z) / k)
    if (!this.solid(cx, y, cz) || this.solid(px, y + tall, pz)) return false
    for (let i = 1; i <= tall; i++) if (this.solid(cx, y + i, cz)) return false
    return true
  }
  /** Called by the engine for every drawn frame. */
  frame() { if (this.dirty.size) this.flush(); this.frameBox.visible = this.showFor > 0 }
  /** Shows the cracks and the frame at no size, so their shaders are ready. */
  warm(on: boolean) { this.crack.visible = this.frameBox.visible = on; for (const m of [this.crack, this.frameBox]) { m.scale.setScalar(on ? 0 : 1); m.traverse((c) => { c.frustumCulled = !on }) } }
  /** Called before a new run. What setup() dug and built belongs to the world. */
  reset() {
    if (!this.begun) { this.begun = true; this.first.set(this.data) }
    this.digging = ''; this.dug = 0; this.aimed = null; this.showFor = 0; this.crack.visible = false
    if (!this.keep) this.load()
  }
  dispose() {
    this.group.removeFromParent()
    for (const c of this.chunks) { c.mesh?.geometry.dispose(); c.water?.geometry.dispose(); for (const x of c.colliders) x.remove() }
    for (const w of this.walls) w.remove()
    this.floor.remove(); this.crack.geometry.dispose(); (this.crack.material as THREE.Material).dispose(); for (const m of this.frameBox.children) (m as THREE.Mesh).geometry.dispose()
  }
}
