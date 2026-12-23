import * as THREE from 'three'
import { Collider, type Hit, type Physics } from '../engine-next/physics'
import type { Block, Blocks } from './blocks'
import { DIRS, doorSide } from './mesh'

// Blocks in the engine's physics. There are far too many for shapes of their own,
// so the few boxes around a question are made up on the spot from the cells. Players,
// mobs, balls and shots all ask the same two functions and need to know nothing.

type Box = readonly [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number]
const FULL: Box = [0, 0, 0, 1, 1, 1], px = (a: Box): Box => a.map((v) => v / 16) as never as Box
const SHAPES = { cactus: px([1, 0, 1, 15, 16, 15]), chest: px([1, 0, 1, 15, 14, 15]), farm: px([0, 0, 0, 16, 15, 16]), cross: px([3, 0, 3, 13, 12, 13]), crop: px([0, 0, 0, 16, 10, 16]) }
const TORCH: Box[] = [px([5.5, 0, 5.5, 10.5, 11, 10.5]), px([0, 3, 5, 6, 14, 11]), px([10, 3, 5, 16, 14, 11]), px([5, 3, 0, 11, 14, 6]), px([5, 3, 10, 11, 14, 16])]
const SLAB: Box[] = DIRS.map(([x, z]) => px([x > 0 ? 13 : 0, 0, z > 0 ? 13 : 0, x < 0 ? 3 : 16, 16, z < 0 ? 3 : 16]))
const RUNG: Box[] = DIRS.map(([x, z]) => px([x < 0 ? 14 : 0, 0, z < 0 ? 14 : 0, x > 0 ? 2 : 16, 16, z > 0 ? 2 : 16]))
const POST = px([5, 0, 5, 11, 16, 11])

/** The box of a block, from 0 to 1 in its cell. */
export function shapeOf(b: Block, meta: number): Box {
  switch (b.shape) {
    case 'cactus': case 'chest': case 'farm': case 'cross': case 'crop': return SHAPES[b.shape]
    case 'torch': return TORCH[meta % 5]!
    case 'ladder': return RUNG[meta & 3]!
    case 'door': return SLAB[doorSide(meta)]!
    case 'fence': return POST
    default: return FULL
  }
}

export interface Cells { w: number; h: number; d: number; cells: Uint8Array; meta: Uint8Array; blocks: Blocks; origin: THREE.Vector3 }
export interface CellHit { x: number; y: number; z: number; /** Side that was hit. */ nx: number; ny: number; nz: number; t: number; block: Block }

export class BlockPhysics {
  private pool: Collider[] = []; private used = 0
  private hit: CellHit = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, t: 0, block: null as never }
  private hits: Hit[]; private cursor = 0
  private undo: () => void
  constructor(private g: Cells, private physics: Physics) {
    const p = physics as unknown as { near(x: number, z: number, r: number, mask: number): Collider[]; raycast: Physics['raycast'] }, near = p.near, raycast = p.raycast
    this.hits = Array.from({ length: 64 }, () => ({ collider: this.make(), point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, owner: null, tag: 'block' }))
    p.near = (x, z, r, mask) => { const out = near.call(physics, x, z, r, mask); if (mask & 1) this.around(out, x, z, r); return out }
    p.raycast = (o, dir, distance, opt = {}) => {
      const layers = opt.layers, l = dir.length()
      if (layers !== undefined && layers !== 'world' && !(typeof layers === 'object' && layers.includes('world')) || l < 1e-9 || !Number.isFinite(distance)) return raycast.call(physics, o, dir, distance, opt)
      const h = this.cast(o, dir.x / l, dir.y / l, dir.z / l, distance, true)
      if (!h) return raycast.call(physics, o, dir, distance, opt)
      const { x, y, z, nx, ny, nz, t, block } = h, first = raycast.call(physics, o, dir, t, opt)
      if (first) return first
      const out = this.hits[(this.cursor = (this.cursor + 1) % 64)]!
      out.distance = t; out.point.set(o.x + (dir.x / l) * t, o.y + (dir.y / l) * t, o.z + (dir.z / l) * t); out.normal.set(nx, ny, nz)
      this.fit(out.collider, x, z, y, y + 1, shapeOf(block, this.metaAt(x, y, z)))
      return out
    }
    this.undo = () => { p.near = near; p.raycast = raycast; delete (p as { near?: unknown }).near; delete (p as { raycast?: unknown }).raycast }
  }
  dispose() { this.undo() }
  private metaAt(x: number, y: number, z: number) { return this.g.meta[(y * this.g.d + z) * this.g.w + x]! }
  private make() { const c = new Collider(this.physics); c.tag = 'block'; return c }
  private fit(c: Collider, x: number, z: number, low: number, high: number, b: Box) {
    const o = this.g.origin
    c.hx = c.ex = (b[3] - b[0]) / 2; c.hz = c.ez = (b[5] - b[2]) / 2
    c.pos.set(o.x + x + (b[0] + b[3]) / 2, o.y + low + b[1], o.z + z + (b[2] + b[5]) / 2); c.height = high - 1 + b[4] - (low + b[1])
    c.minY = c.pos.y; c.maxY = c.pos.y + c.height
    return c
  }
  private take() { return (this.pool[this.used++] ??= this.make()) }

  /** Adds the blocks of all columns within r, straight neighbours first so nobody catches on a seam. */
  private around(out: Collider[], x: number, z: number, r: number) {
    const { w, d, origin } = this.g, reach = Math.min(r, 10), lx = x - origin.x, lz = z - origin.z, x0 = Math.max(0, Math.floor(lx - reach)), x1 = Math.min(w - 1, Math.floor(lx + reach)), z0 = Math.max(0, Math.floor(lz - reach)), z1 = Math.min(d - 1, Math.floor(lz + reach)), mx = Math.floor(lx), mz = Math.floor(lz)
    this.used = 0
    for (let pass = 0; pass < 2; pass++) for (let k = z0; k <= z1; k++) for (let i = x0; i <= x1; i++) if ((i === mx || k === mz) === (pass === 0)) this.column(out, i, k)
  }
  private column(out: Collider[], x: number, z: number) {
    const { w, h, d, cells, meta, blocks } = this.g, step = w * d, list = blocks.list
    let from = -1
    for (let y = 0, i = z * w + x; y <= h; y++, i += step) {
      const c = y < h ? cells[i]! : 0, b = c ? list[c]! : null, full = b !== null && b.solid && (b.opaque || b.shape === 'leaves' || b.shape === 'glass')
      if (full) { if (from < 0) from = y; continue }
      if (from >= 0) { out.push(this.fit(this.take(), x, z, from, y, FULL)); from = -1 }
      if (!b?.solid) continue
      const c2 = this.fit(this.take(), x, z, y, y + 1, shapeOf(b, meta[i]!))
      if (b.shape === 'fence') {
        // Too high to jump over, and closed toward its neighbours.
        c2.height = 1.5; c2.maxY = c2.minY + 1.5
        for (let q = 0; q < 4; q++) { const a = x + DIRS[q]![0], e = z + DIRS[q]![1]; if (a < 0 || e < 0 || a >= w || e >= d) continue; const n = cells[(y * d + e) * w + a]!; if (!n || (n !== c && !list[n]!.opaque)) continue; const rail = this.take(); this.fit(rail, x, z, y, y + 1, [DIRS[q]![0] > 0 ? 0.6 : DIRS[q]![0] < 0 ? 0 : 0.4, 0, DIRS[q]![1] > 0 ? 0.6 : DIRS[q]![1] < 0 ? 0 : 0.4, DIRS[q]![0] < 0 ? 0.4 : DIRS[q]![0] > 0 ? 1 : 0.6, 1, DIRS[q]![1] < 0 ? 0.4 : DIRS[q]![1] > 0 ? 1 : 0.6]); rail.height = 1.5; rail.maxY = rail.minY + 1.5; out.push(rail) }
      }
      out.push(c2)
    }
  }

  /** First block along a ray with length 1. solid skips plants, torches and ladders. The result is reused. */
  cast(from: THREE.Vector3, dx: number, dy: number, dz: number, max: number, solid: boolean): CellHit | null {
    const { w, h, d, cells, meta, blocks, origin } = this.g, ox = from.x - origin.x, oy = from.y - origin.y, oz = from.z - origin.z
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz), t = 0, axis = 1
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, ix = Math.abs(dx) < 1e-9 ? Infinity : 1 / Math.abs(dx), iy = Math.abs(dy) < 1e-9 ? Infinity : 1 / Math.abs(dy), iz = Math.abs(dz) < 1e-9 ? Infinity : 1 / Math.abs(dz)
    let tx = ix === Infinity ? Infinity : (dx > 0 ? x + 1 - ox : ox - x) * ix, ty = iy === Infinity ? Infinity : (dy > 0 ? y + 1 - oy : oy - y) * iy, tz = iz === Infinity ? Infinity : (dz > 0 ? z + 1 - oz : oz - z) * iz
    for (let n = 0; n < 1400 && t <= max; n++) {
      if (x >= 0 && y >= 0 && z >= 0 && x < w && y < h && z < d) {
        const i = (y * d + z) * w + x, c = cells[i]!
        if (c) {
          const b = blocks.list[c]!, r = this.hit
          if (!b.liquid && (b.solid || !solid)) {
            if (n > 0 && (b.opaque || b.shape === 'leaves' || b.shape === 'glass')) { r.x = x; r.y = y; r.z = z; r.t = t; r.block = b; r.nx = axis === 0 ? -sx : 0; r.ny = axis === 1 ? -sy : 0; r.nz = axis === 2 ? -sz : 0; return r }
            if (!b.opaque && this.slab(shapeOf(b, meta[i]!), ox - x, oy - y, oz - z, dx, dy, dz) && r.t <= max) { r.x = x; r.y = y; r.z = z; r.block = b; return r }
          }
        }
      } else if ((x < 0 && sx < 0) || (x >= w && sx > 0) || (z < 0 && sz < 0) || (z >= d && sz > 0) || (y >= h && sy > 0) || y < 0) return null
      if (tx < ty && tx < tz) { axis = 0; t = tx; tx += ix; x += sx } else if (ty < tz) { axis = 1; t = ty; ty += iy; y += sy } else { axis = 2; t = tz; tz += iz; z += sz }
    }
    return null
  }
  /** Ray against a small box. Writes distance and side. */
  private slab(b: Box, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): boolean {
    let low = -Infinity, high = Infinity, side = 0
    for (let a = 0; a < 3; a++) {
      const o = a === 0 ? ox : a === 1 ? oy : oz, v = a === 0 ? dx : a === 1 ? dy : dz, p = b[a]!, q = b[a + 3]!
      if (Math.abs(v) < 1e-9) { if (o < p || o > q) return false; continue }
      const t0 = ((v > 0 ? p : q) - o) / v, t1 = ((v > 0 ? q : p) - o) / v
      if (t0 > low) { low = t0; side = a }
      if (t1 < high) high = t1
    }
    if (low > high || low < 0) return false
    const r = this.hit
    r.t = low; r.nx = side === 0 ? -Math.sign(dx) : 0; r.ny = side === 1 ? -Math.sign(dy) : 0; r.nz = side === 2 ? -Math.sign(dz) : 0
    return true
  }
}
