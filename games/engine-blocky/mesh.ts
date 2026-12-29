import * as THREE from 'three'
import { tape } from '../engine/tape'
import type { Block, Blocks } from './blocks'
import { plain } from '../engine/plain'
import type { Light } from './light'
import { Shades } from './shade'
import { ramp, tiles } from './textures'

// Turns cells into faces. A face is two numbers: where it is and which entry of a
// table of shapes it uses, then its tile. The world is cut into regions of 32 by 32
// columns for drawing and into sections of 16 by 8 by 16 for rebuilding, so digging
// one block touches a few hundred cells and nothing else.

export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
const REGION = 32, SW = 16, SH = 8

// ---- Table of shapes, in pixels ------------------------------------------------

type V3 = readonly [number, number, number]
class Quads {
  readonly data: number[] = []
  n = 0
  /** Corners top left, bottom left, bottom right, top right. lit is the side 0 to 5 for smooth light, or -1 for the light of its own cell. */
  add(p: readonly [V3, V3, V3, V3], uv: readonly [number, number, number, number], n: V3, lit: number) {
    const [u0, v0, u1, v1] = uv, q = [[u0, v0], [u0, v1], [u1, v1], [u1, v0]] as const
    p.forEach((c, i) => this.data.push(c[0] / 16, c[1] / 16, c[2] / 16, q[i]![0] + q[i]![1] * 32))
    this.data.push(...n, lit)
    if (this.n > 255) throw new Error('Too many shapes')
    return this.n++
  }
  /** Six sides of a box: +X, -X, +Y, -Y, +Z, -Z. The tile lies over the cell unless uv says otherwise. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, lit = false, bend: (p: V3) => V3 = (p) => p, uv: Partial<Record<number, readonly [number, number, number, number]>> = {}): number {
    const first = this.n, f = (i: number, p: [V3, V3, V3, V3], r: readonly [number, number, number, number], n: V3) => this.add(p.map(bend) as never, uv[i] ?? r, n, lit ? i : -1)
    f(0, [[x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0]], [16 - z1, 16 - y1, 16 - z0, 16 - y0], [1, 0, 0])
    f(1, [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], [z0, 16 - y1, z1, 16 - y0], [-1, 0, 0])
    f(2, [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [x0, z0, x1, z1], [0, 1, 0])
    f(3, [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]], [x0, 16 - z1, x1, 16 - z0], [0, -1, 0])
    f(4, [[x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1]], [x0, 16 - y1, x1, 16 - y0], [0, 0, 1])
    f(5, [[x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0]], [16 - x1, 16 - y1, 16 - x0, 16 - y0], [0, 0, -1])
    return first
  }
}
const Q = new Quads(), UP: V3 = [0, 1, 0]
// Entries 0 to 5 are the sides of a full block.
Q.box(0, 0, 0, 16, 16, 16, true)
const CROSS = Q.add([[2, 16, 2], [2, 0, 2], [14, 0, 14], [14, 16, 14]], [0, 0, 16, 16], UP, -1); Q.add([[14, 16, 2], [14, 0, 2], [2, 0, 14], [2, 16, 14]], [0, 0, 16, 16], UP, -1)
const CROP = Q.n; for (const k of [4, 12]) { Q.add([[k, 15, 16], [k, -1, 16], [k, -1, 0], [k, 15, 0]], [0, 0, 16, 16], UP, -1); Q.add([[0, 15, k], [0, -1, k], [16, -1, k], [16, 15, k]], [0, 0, 16, 16], UP, -1) }
const CACTUS = Q.box(1, 0, 1, 15, 16, 15), CHEST = Q.box(1, 0, 1, 15, 14, 15), FARM = Q.box(0, 0, 0, 16, 15, 16)
/** On the floor, then on the walls at -X, +X, -Z and +Z. */
const TORCH = [null, [1, 0], [-1, 0], [0, 1], [0, -1]].map((d) => Q.box(7, 0, 7, 9, 10, 9, false, d ? ([x, y, z]) => [x + d[0]! * (-8 + 0.8 + y * 0.42), y + 3.5, z + d[1]! * (-8 + 0.8 + y * 0.42)] : undefined, { 2: [7, 6, 9, 8] }))
const LADDER = DIRS.map(([x, z]) => { const a = (r: number, y: number): V3 => (x ? [x > 0 ? 1 : 15, y, x > 0 ? 16 - r : r] : [z > 0 ? r : 16 - r, y, z > 0 ? 1 : 15]); return Q.add([a(0, 16), a(0, 0), a(16, 0), a(16, 16)], [0, 0, 16, 16], [x, 0, z], -1) })
/** A thin board on one side of the cell. */
const DOOR = DIRS.map(([x, z]) => Q.box(x > 0 ? 13 : 0, 0, z > 0 ? 13 : 0, x < 0 ? 3 : 16, 16, z < 0 ? 3 : 16))
const POST = Q.box(6, 0, 6, 10, 16, 10)
const RAIL = DIRS.map(([x, z]) => [12, 5].map((y) => Q.box(x > 0 ? 10 : x < 0 ? 0 : 7, y, z > 0 ? 10 : z < 0 ? 0 : 7, x < 0 ? 6 : x > 0 ? 16 : 9, y + 3, z < 0 ? 6 : z > 0 ? 16 : 9)))
let table: THREE.DataTexture | null = null
const quadTable = () => { if (!table) { table = new THREE.DataTexture(new Float32Array(Q.data), 5, Q.n, THREE.RGBAFormat, THREE.FloatType); table.needsUpdate = true } return table }

/** Which side of the cell a door fills. */
export const doorSide = (meta: number) => { const f = meta & 3, turn = [3, 2, 0, 1][f]!; return meta & 8 ? turn : f ^ 1 }

// ---- Lists --------------------------------------------------------------------

class List { a = new Uint32Array(8192); n = 0; push(p: number, q: number) { if (this.n + 2 > this.a.length) { const b = new Uint32Array(this.a.length * 2); b.set(this.a); this.a = b } this.a[this.n++] = p; this.a[this.n++] = q } take() { const r = this.a.slice(0, this.n); this.n = 0; return r } }
const NONE = new Uint32Array(0), SWAY = 1 << 12, FLAME = 1 << 13, NATURAL = 1 << 15
const lists = [new List(), new List(), new List(), new List()] as const
interface Section { solid: Uint32Array; leaves: Uint32Array; plants: Uint32Array; fluid: Uint32Array; /** No daylight anywhere inside. */ deep: boolean }
const same = (a: Uint32Array, b: Uint32Array) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true }
const EMPTY: Section = { solid: NONE, leaves: NONE, plants: NONE, fluid: NONE, deep: false }

interface Region { x: number; z: number; mid: THREE.Vector3; sections: Section[]; solid: THREE.Mesh; cut: THREE.Mesh; fluid: THREE.Mesh; open: number; all: number; leaves: number; plants: number; /** Which of its meshes have to be put together again: 1 solid, 2 cut, 4 fluid. */ stale: number; built: boolean }
const CORNERS = new Float32Array([0, 0, 0, 0, 1, 1, 1, 1, 2, 1, 0, 3])

/** One draw call: a face, repeated. */
function faces(room: number): THREE.InstancedBufferGeometry {
  if (plain.on) return written(room)
  const g = new THREE.InstancedBufferGeometry(), a = new THREE.InstancedBufferAttribute(new Uint32Array(room * 2), 2)
  a.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('position', new THREE.BufferAttribute(CORNERS.slice(), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(12), 3)); g.setAttribute('aFace', a)
  g.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1)); g.instanceCount = 0
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1); g.boundingBox = new THREE.Box3()
  return g
}
/** The same without a graphics card, where a copy costs as much as a draw call: every face is written out. instanceCount still counts faces. */
function written(room: number) {
  const g = new THREE.BufferGeometry(), a = new THREE.BufferAttribute(new Uint32Array(room * 8), 2), pos = new Float32Array(room * 12), idx = new Uint32Array(room * 6)
  for (let i = 0; i < room; i++) { pos.set(CORNERS, i * 12); for (let k = 0; k < 6; k++) idx[i * 6 + k] = i * 4 + [0, 1, 2, 0, 2, 3][k]! }
  a.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(room * 12), 3)); g.setAttribute('aFace', a); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0)
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1); g.boundingBox = new THREE.Box3()
  Object.defineProperty(g, 'instanceCount', { get: () => g.drawRange.count / 6, set: (n: number) => g.setDrawRange(0, n * 6) })
  return g as unknown as THREE.InstancedBufferGeometry
}
function put(m: THREE.Mesh, parts: readonly Uint32Array[], x: number, z: number): number {
  let n = 0, low = 255, high = 0
  for (const p of parts) n += p.length / 2
  let g = m.geometry as THREE.InstancedBufferGeometry, a = g.getAttribute('aFace') as THREE.InstancedBufferAttribute
  const wide = plain.on ? 4 : 1
  if (n * wide > a.count) { g.dispose(); m.geometry = g = faces(Math.ceil(n * 1.25) + 64); a = g.getAttribute('aFace') as THREE.InstancedBufferAttribute }
  let at = 0
  for (const p of parts) {
    if (wide === 1) (a.array as Uint32Array).set(p, at); else for (let i = 0; i < p.length; i += 2) for (let k = 0; k < 4; k++) { a.array[(at + i) * 4 + k * 2] = p[i]!; a.array[(at + i) * 4 + k * 2 + 1] = p[i + 1]! }
    at += p.length
  }
  at *= wide
  for (let i = 0; i < at; i += 2 * wide) { const y = (a.array[i]! >>> 8) & 255; if (y < low) low = y; if (y > high) high = y }
  a.clearUpdateRanges(); a.addUpdateRange(0, at); a.needsUpdate = true
  g.instanceCount = n; m.visible = n > 0
  const s = g.boundingSphere!, half = (high + 1 - low) / 2
  s.center.set(x + REGION / 2, low + half, z + REGION / 2); s.radius = Math.hypot(REGION / 2, half, REGION / 2) + 0.5
  g.boundingBox!.min.set(x, low, z); g.boundingBox!.max.set(x + REGION, high + 1, z + REGION)
  return n
}

export interface MeshSource { w: number; h: number; d: number; cells: Uint8Array; meta: Uint8Array; biome: Uint8Array; blocks: Blocks; light: Light; /** Height of the sea in cells, 0 for none. */ sea: number }

export class WorldMesh {
  readonly group = new THREE.Group()
  readonly shades = new Shades()
  readonly regions: Region[] = []
  private rw: number; private sh: number
  private map: THREE.Data3DTexture; private stage: THREE.Data3DTexture
  private dirty = new Set<number>()
  private wall = new Uint8Array(256); private fluid = new Uint8Array(256)
  private box = new THREE.Box3(); private at = new THREE.Vector3()
  private farSea: THREE.Mesh | null = null

  constructor(private s: MeshSource, origin: THREE.Vector3) {
    const { w, h, d } = s
    this.rw = Math.ceil(w / REGION); this.sh = Math.ceil(h / SH)
    for (const b of s.blocks.list) if (b) { this.wall[b.id] = b.opaque ? 1 : 0; this.fluid[b.id] = b.liquid ? 1 : 0 }
    // Rows go x, then z, then up: the same order as the cells.
    const bytes = () => { const t = new THREE.Data3DTexture(s.light.data as Uint8Array<ArrayBuffer>, w, d, h); t.format = THREE.RedIntegerFormat; t.type = THREE.UnsignedByteType; t.internalFormat = 'R8UI'; t.minFilter = t.magFilter = THREE.NearestFilter; t.unpackAlignment = 1; return t }
    this.map = bytes(); this.stage = bytes(); this.map.needsUpdate = true
    const u = this.shades.u
    u.uLight.value = this.map; u.uQuads.value = quadTable(); u.uTiles.value = tiles.texture(); u.uSize.value.set(w, h, d)
    u.uWater.value = ramp(tiles.color('water'), 5, 0.045).map((c) => new THREE.Color(c)); u.uLava.value = ramp(tiles.color('lava'), 5, 0.085).map((c, i) => new THREE.Color(c).multiplyScalar(0.7 + i * 0.16))
    this.group.position.copy(origin); this.group.name = 'blocks'
    for (let z = 0; z < Math.ceil(d / REGION); z++) for (let x = 0; x < this.rw; x++) {
      const make = (m: THREE.Material, order: number) => { const o = new THREE.Mesh(faces(1), m); o.visible = false; o.receiveShadow = true; o.renderOrder = order; o.matrixAutoUpdate = true; this.group.add(o); return o }
      const r: Region = { x: x * REGION, z: z * REGION, mid: new THREE.Vector3(x * REGION + 16, 0, z * REGION + 16), sections: Array.from({ length: 4 * this.sh }, () => EMPTY), solid: make(this.shades.solid, 0), cut: make(this.shades.cut, 1), fluid: make(this.shades.fluid, 2), open: 0, all: 0, leaves: 0, plants: 0, stale: 0, built: false }
      r.solid.castShadow = r.cut.castShadow = true
      r.solid.customDepthMaterial = this.shades.solidDepth; r.cut.customDepthMaterial = this.shades.cutDepth
      // Grass and torches throw no shadow, deep caves are never seen by the sun.
      let keep = 0
      r.solid.onBeforeShadow = () => { const g = r.solid.geometry as THREE.InstancedBufferGeometry; keep = g.instanceCount; g.instanceCount = r.open }
      r.solid.onAfterShadow = () => { (r.solid.geometry as THREE.InstancedBufferGeometry).instanceCount = keep }
      let kept = 0
      r.cut.onBeforeShadow = () => { const g = r.cut.geometry as THREE.InstancedBufferGeometry; kept = g.instanceCount; g.instanceCount = r.leaves }
      r.cut.onAfterShadow = () => { (r.cut.geometry as THREE.InstancedBufferGeometry).instanceCount = kept }
      this.regions.push(r)
    }
    if (s.sea) this.group.add((this.farSea = this.ring(s.sea - 1 + 14 / 16)))
  }

  /** Endless water around the island, far beyond the fog. */
  private ring(y: number) {
    const { w, d } = this.s, F = 900, p: number[] = []
    for (const [x0, z0, x1, z1] of [[-F, -F, w + F, 0], [-F, d, w + F, d + F], [-F, 0, 0, d], [w, 0, w + F, d]] as const) p.push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0)
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(p.length), 3)); g.computeBoundingSphere()
    const m = new THREE.Mesh(g, this.shades.sea); m.receiveShadow = false; m.renderOrder = 3; m.frustumCulled = false
    return m
  }

  /** A cell changed: its section is built again, and those next to it when it lies at the edge. */
  mark(x: number, y: number, z: number) {
    const { w, h, d } = this.s
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const a = x + i, b = y + j, c = z + k; if (a >= 0 && b >= 0 && c >= 0 && a < w && b < h && c < d) this.dirty.add((Math.floor(c / SW) * 256 + Math.floor(a / SW)) * 64 + Math.floor(b / SH)) }
  }
  markAll() { for (const r of this.regions) r.built = false; this.dirty.clear() }
  /** Regions that still wait for their first shape. */
  get waiting() { let n = 0; for (const r of this.regions) if (!r.built) n++; return n }
  /** Builds whole regions, the nearest first, until the time in milliseconds is used up. */
  grow(ms: number, x: number, z: number) {
    // How far it gets depends on the computer. Nothing in the game may ask for it.
    const end = tape.real() + ms
    do {
      let best: Region | null = null, near = 1e9
      for (const r of this.regions) if (!r.built) { const q = (r.mid.x - x) ** 2 + (r.mid.z - z) ** 2; if (q < near) { near = q; best = r } }
      if (!best) return
      for (let i = 0; i < best.sections.length; i++) best.sections[i] = this.section(best.x + (i & 1) * SW, (i >> 2) * SH, best.z + ((i >> 1) & 1) * SW)
      best.built = true; this.join(best)
    } while (tape.real() < end)
  }

  /** Brings shapes and light of changed cells to the screen. */
  flush(three: THREE.WebGLRenderer) {
    if (this.dirty.size) {
      for (const k of this.dirty) {
        const y = k % 64, c = (k - y) / 64, sx = c % 256, sz = (c - sx) / 256, r = this.regions[(sz >> 1) * this.rw + (sx >> 1)]!
        if (!r.built) continue
        const n = (sx & 1) + (sz & 1) * 2 + y * 4, was = r.sections[n]!, now = (r.sections[n] = this.section(sx * SW, y * SH, sz * SW))
        // Most changes touch one of the three meshes. The other two stay as they are.
        r.stale |= (same(was.solid, now.solid) && was.deep === now.deep ? 0 : 1) | (same(was.leaves, now.leaves) && same(was.plants, now.plants) ? 0 : 2) | (same(was.fluid, now.fluid) ? 0 : 4)
      }
      this.dirty.clear()
      for (const r of this.regions) if (r.stale) this.join(r, r.stale)
    }
    const b = this.s.light.boxes
    let n = 0
    for (let k = 0; k < b.length; k += 6) if (b[k + 3]! >= b[k]!) n += (b[k + 3]! - b[k]! + 1) * (b[k + 4]! - b[k + 1]! + 1) * (b[k + 5]! - b[k + 2]! + 1)
    if (!n) return
    // Sending a small box is quick. When most of the world changed, everything goes at once.
    if (n > this.map.image.data!.length * 0.4) this.map.needsUpdate = true
    else for (let k = 0; k < b.length; k += 6) if (b[k + 3]! >= b[k]!) { this.box.min.set(b[k]!, b[k + 2]!, b[k + 1]!); this.box.max.set(b[k + 3]! + 1, b[k + 5]! + 1, b[k + 4]! + 1); this.at.copy(this.box.min); three.copyTextureToTexture(this.stage, this.map, this.box, this.at) }
    this.s.light.clean()
  }

  /** Leaves out what cannot be seen from here: deep caves and small plants far away. */
  frame(eye: THREE.Vector3, quality: number) {
    const far = quality === 2 ? 150 : quality === 1 ? 84 : 56, deep = quality ? 72 : 48, o = this.group.position
    this.shades.u.uSoft.value = quality ? 1 : 0
    for (const r of this.regions) {
      if (!r.built) continue
      const dx = Math.max(0, Math.abs(eye.x - o.x - r.mid.x) - 16), dz = Math.max(0, Math.abs(eye.z - o.z - r.mid.z) - 16), q = dx * dx + dz * dz
      ;(r.solid.geometry as THREE.InstancedBufferGeometry).instanceCount = q < deep * deep ? r.all : r.open
      ;(r.cut.geometry as THREE.InstancedBufferGeometry).instanceCount = q < far * far ? r.leaves + r.plants : r.leaves
      r.solid.castShadow = r.cut.castShadow = quality === 2 && q < 90 * 90
    }
  }
  private join(r: Region, what = 7) {
    const s = r.sections, n = (l: Uint32Array[]) => l.reduce((k, a) => k + a.length / 2, 0)
    if (what & 1) { const open = s.filter((q) => !q.deep), deep = s.filter((q) => q.deep); r.open = n(open.map((q) => q.solid)); r.all = put(r.solid, [...open, ...deep].map((q) => q.solid), r.x, r.z) }
    if (what & 2) { r.leaves = n(s.map((q) => q.leaves)); r.plants = put(r.cut, [...s.map((q) => q.leaves), ...s.map((q) => q.plants)], r.x, r.z) - r.leaves }
    if (what & 4) put(r.fluid, s.map((q) => q.fluid), r.x, r.z)
    r.stale = 0
  }

  private section(x0: number, y0: number, z0: number): Section {
    const { w, h, d, cells, meta, blocks, light, sea } = this.s, { wall, fluid } = this, step = w * d, [solid, leaves, plants, water] = lists, list = blocks.list
    if (x0 >= w || z0 >= d || y0 >= h) return EMPTY
    const x1 = Math.min(w, x0 + SW), y1 = Math.min(h, y0 + SH), z1 = Math.min(d, z0 + SW), side = sea ? 1 : 0
    let deep = true
    for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) for (let x = x0, i = y * step + z * w + x0; x < x1; x++, i++) {
      if (deep) { const v = light.data[i]!; if (v !== 255 && v > 15) deep = false }
      const c = cells[i]!
      if (!c) continue
      const b = list[c]!, at = x | (y << 8) | (z << 16)
      // Neighbours. Outside the world counts as a wall below, as air above, and as a wall at the sides of an island.
      const px = x < w - 1 ? cells[i + 1]! : -1, nx = x > 0 ? cells[i - 1]! : -1, py = y < h - 1 ? cells[i + step]! : 0, ny = y > 0 ? cells[i - step]! : -1, pz = z < d - 1 ? cells[i + w]! : -1, nz = z > 0 ? cells[i - w]! : -1
      if (b.opaque || b.shape === 'leaves' || b.shape === 'glass') {
        const to = b.opaque ? solid : leaves, flag = b.spin ? NATURAL | (b.top === b.side ? turn(x, y, z) & 2048 : 0) : 0, m = meta[i]!, k = b.opaque ? -2 : c
        if (px === -1 ? !side : !wall[px] && px !== k) to.push(face(at, 0), this.tile(b, 0, m, i) | flag)
        if (nx === -1 ? !side : !wall[nx] && nx !== k) to.push(face(at, 1), this.tile(b, 1, m, i) | flag)
        if (!wall[py] && py !== k) to.push(face(at, 2), this.tile(b, 2, m, i) | (flag & NATURAL) | (b.spin ? turn(x, y, z) : 0))
        if (ny !== -1 && !wall[ny] && ny !== k) to.push(face(at, 3), this.tile(b, 3, m, i) | flag)
        if (pz === -1 ? !side : !wall[pz] && pz !== k) to.push(face(at, 4), this.tile(b, 4, m, i) | flag)
        if (nz === -1 ? !side : !wall[nz] && nz !== k) to.push(face(at, 5), this.tile(b, 5, m, i) | flag)
        continue
      }
      if (b.liquid) {
        const lava = b.name === 'lava' ? 65536 : 0, up = py > 0 && fluid[py] === 1, top = up ? 65535 : this.levels(x, y, z), word = top | lava
        const see = (n: number) => n >= 0 && !wall[n] && !fluid[n]
        if (!up && !(wall[py] && top === 65535)) water.push(face(at, 2), word)
        if (see(px)) water.push(face(at, 0), word); if (see(nx)) water.push(face(at, 1), word); if (see(pz)) water.push(face(at, 4), word); if (see(nz)) water.push(face(at, 5), word); if (see(ny)) water.push(face(at, 3), word)
        continue
      }
      const m = meta[i]!
      switch (b.shape) {
        case 'cross': plants.push(face(at, CROSS), b.side | SWAY); plants.push(face(at, CROSS + 1), b.side | SWAY); break
        case 'crop': { const t = [b.side, b.bottom, b.front, b.top][m & 3]!; for (let q = 0; q < 4; q++) plants.push(face(at, CROP + q), t); break }
        case 'torch': for (const q of [0, 1, 2, 4, 5]) plants.push(face(at, TORCH[m % 5]! + q), b.side | FLAME); break
        case 'ladder': plants.push(face(at, LADDER[m & 3]!), b.side); break
        case 'door': for (let q = 0; q < 6; q++) leaves.push(face(at, DOOR[doorSide(m)]! + q), m & 4 ? b.top : b.side); break
        case 'cactus': for (let q = 0; q < 6; q++) if (q === 2 ? py !== c : q === 3 ? ny !== c && !wall[ny] : true) leaves.push(face(at, CACTUS + q), q === 2 || q === 3 ? b.top : b.side); break
        case 'chest': for (let q = 0; q < 6; q++) if (q !== 3 || !wall[ny]) solid.push(face(at, CHEST + q), this.tile(b, q, m, i)); break
        case 'farm': for (let q = 0; q < 6; q++) { const n = [px, nx, 0, ny, pz, nz][q]!; if (q === 2 || (n >= 0 && !wall[n] && n !== c)) solid.push(face(at, FARM + q), q === 2 ? b.top : b.side) } break
        case 'fence': {
          for (let q = 0; q < 6; q++) if (q < 2 || q > 3 || (q === 2 ? !wall[py] : !wall[ny])) solid.push(face(at, POST + q), b.side)
          for (let k = 0; k < 4; k++) { const n = [px, nx, pz, nz][k]!; if (n > 0 && (n === c || (wall[n] && list[n]!.shape !== 'leaves'))) for (const r of RAIL[k]!) for (let q = 0; q < 6; q++) if (q >> 1 !== (k < 2 ? 0 : 2)) solid.push(face(at, r + q), b.side) }
        }
      }
    }
    return { solid: solid.n ? solid.take() : NONE, leaves: leaves.n ? leaves.take() : NONE, plants: plants.n ? plants.take() : NONE, fluid: water.n ? water.take() : NONE, deep }
  }

  /** Tile of one side, with its turn. */
  private tile(b: Block, f: number, m: number, i: number): number {
    const kind = b.tops ? this.s.biome[i % (this.s.w * this.s.d)]! : 0
    if (b.faces) return f === 2 ? b.top : f === 3 ? b.bottom : f === [0, 1, 4, 5][m & 3] ? b.front : b.side
    // A log can lie on its side: 1 along x, 2 along z.
    if (m && b.top !== b.side && !b.tops) return m === 1 ? (f < 2 ? b.top : b.side | 1024) : f > 3 ? b.top : f > 1 ? b.side : b.side | 1024
    return f === 2 ? (b.tops ? b.tops[kind]! : b.top) : f === 3 ? b.bottom : b.sides ? b.sides[kind]! : b.side
  }
  /** Heights of water at the four corners of a cell, four bits each. */
  private levels(x: number, y: number, z: number): number {
    let out = 0
    for (let k = 0; k < 4; k++) {
      const cx = k === 1 || k === 2 ? 1 : 0, cz = k > 1 ? 1 : 0
      let sum = 0, n = 0, full = false
      for (let j = 0; j < 4; j++) {
        const a = x + cx - (j & 1), b = z + cz - (j >> 1), v = this.level(a, y, b)
        if (v === 15) full = true; else if (v >= 0) { const weight = v >= 14 ? 8 : 1; sum += v * weight; n += weight }
      }
      out |= (full ? 15 : Math.max(1, Math.round(sum / Math.max(1, n)))) << (k * 4)
    }
    return out
  }
  private level(x: number, y: number, z: number): number {
    const { w, h, d, cells, meta } = this.s
    if (x < 0 || z < 0 || x >= w || z >= d) return -1
    const i = (y * d + z) * w + x, c = cells[i]!
    if (!this.fluid[c]) return this.wall[c] ? -1 : 0
    if (y < h - 1 && this.fluid[cells[i + w * d]!]) return 15
    const m = meta[i]!
    return m === 0 || m > 7 ? 14 : Math.max(1, 14 - m * 2)
  }

  get stats() { let quads = 0, draws = 0; for (const r of this.regions) for (const m of [r.solid, r.cut, r.fluid]) if (m.visible) { draws++; quads += (m.geometry as THREE.InstancedBufferGeometry).instanceCount } return { faces: quads, meshes: draws } }
  dispose() {
    this.group.removeFromParent()
    for (const r of this.regions) for (const m of [r.solid, r.cut, r.fluid]) m.geometry.dispose()
    this.farSea?.geometry.dispose(); this.map.dispose(); this.stage.dispose(); this.shades.dispose()
  }
}
const face = (at: number, q: number) => (at | (q << 24)) >>> 0
const turn = (x: number, y: number, z: number) => { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(y, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h >>> 9) & 3) << 10 }
export const cubeFaces = (b: Block) => [b.side, b.side, b.top, b.bottom, b.faces ? b.front : b.side, b.side] as const
