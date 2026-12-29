import type * as THREE from 'three'
import type { BlockWorld } from './world'

// The way to the player for everything that walks. A small flood over the cells
// one can stand in, up one block and down three, renewed a few times a second and
// after digging, so mobs find new tunnels and go around new walls.

const REACH = 30, WIDE = REACH * 2 + 1, TALL = 24, MANY = 5200

/** A cell one can stand in: floor below, two free above. */
export function standable(w: BlockWorld, x: number, y: number, z: number) { const b = w.block(x, y, z), u = w.block(x, y - 1, z); return (!b || (!b.solid && !b.hurts)) && !w.solid(x, y + 1, z) && ((!!u && u.solid && u.shape !== 'fence' && !u.hurts) || !!b?.liquid) }

/** Steps a block is worth on the way when it has to be dug, or Infinity when it must stay. */
export type DigCost = (name: string) => number
const waiting: number[][] = []
let cameFrom: Int32Array | null = null, costs: Float32Array | null = null
/** Cells the last search has written to. Only these are cleared, not the whole land. */
const touched: number[] = []
/**
 * Cells to walk from one place to another, up one block and down three at a time, or null
 * when there is none within `most` cells. The last cell is as near as `near`. With dig the
 * way may lead through blocks: whoever follows it clears the cells in front, feet and head,
 * before each step.
 */
export function route(w: BlockWorld, from: Spot, to: Spot, near = 1.5, dig: DigCost | null = null, most = 22000): THREE.Vector3[] | null {
  // In rock a good way first, then one that goes almost straight, which is found much faster.
  return dig ? search(w, from, to, near, dig, most * 0.4, 3) ?? search(w, from, to, near, dig, most * 0.6, 8) : search(w, from, to, near, null, most, 1.5)
}
type Spot = { x: number; y: number; z: number }
/** bold is how much a step that is still to go counts. Above 1 it finds a way sooner, not always the best one. */
function search(w: BlockWorld, from: Spot, to: Spot, near: number, dig: DigCost | null, most: number, bold: number): THREE.Vector3[] | null {
  const [W, H, D] = w.size, [tx, ty, tz] = w.cellAt(to), at = (x: number, y: number, z: number) => (y * D + z) * W + x
  let [x, y, z] = w.cellAt(from)
  // Cells along the edge are no way, but somebody can stand or swim there.
  x = Math.min(Math.max(x, 1), W - 2); z = Math.min(Math.max(z, 1), D - 2)
  const y0 = y
  while (y > 1 && y0 - y < 5 && !w.solid(x, y - 1, z) && !w.block(x, y, z)?.liquid) y--
  if (y < 1 || y >= H - 2) return null
  if (cameFrom?.length !== W * H * D || costs?.length !== W * H * D) { cameFrom = new Int32Array(W * H * D); costs = new Float32Array(W * H * D).fill(Infinity); touched.length = 0 }
  for (const i of touched) { cameFrom[i] = 0; costs[i] = Infinity }
  touched.length = waiting.length = 0
  // Cells wait in lists by steps so far plus a guess of what is left, so the best is always at hand.
  const left = (i: number, j: number, k: number) => Math.max(0, Math.abs(i - tx) + Math.abs(k - tz) + Math.max(0, ty - j) * 0.5 - near * 1.5) * bold, put = (i: number, cost: number) => { (waiting[cost] ??= []).push(i) }
  const clear = (i: number, j: number, k: number) => { const b = w.block(i, j, k); return !b ? 0 : b.solid ? (dig ? dig(b.name) : Infinity) : b.hurts ? 40 : 0 }
  // Cells are kept as index + 1, so 0 means not seen. Below 0 means done.
  const first = at(x, y, z); cameFrom[first] = first + 1; costs[first] = 0; touched.push(first); put(first, Math.floor(left(x, y, z)))
  let level = 0, seen = 0
  while (level < waiting.length) {
    const c = waiting[level]?.pop()
    if (c === undefined) level++
    else {
      const so = costs[c]!
      if (cameFrom[c]! < 0) continue
      cameFrom[c] = -cameFrom[c]!
      x = c % W; z = Math.floor(c / W) % D; y = Math.floor(c / (W * D))
      if (++seen > most) return null
      if (Math.hypot(x - tx, (y - ty) * 0.8, z - tz) <= near) {
        const out: THREE.Vector3[] = []
        for (let k = c; ; k = Math.abs(cameFrom[k]!) - 1) { out.push(w.center(k % W, Math.floor(k / (W * D)), Math.floor(k / W) % D).setY(w.origin.y + Math.floor(k / (W * D)))); if (k === first) break }
        return out.reverse()
      }
      for (let s = 0; s < 4; s++) {
        const u = x + (s === 0 ? 1 : s === 1 ? -1 : 0), v = z + (s === 2 ? 1 : s === 3 ? -1 : 0)
        if (u < 1 || v < 1 || u >= W - 1 || v >= D - 1) continue
        for (let h = 1; h >= -3; h--) {
          const j = y + h, under = w.block(u, j - 1, v), wet = w.block(u, j, v)?.liquid
          if (j < 1 || j >= H - 2 || !((under?.solid && under.shape !== 'fence' && !under.hurts) || wet)) continue
          let cost = 1 + Math.abs(h) * 0.5 + (wet ? 2 : 0) + clear(u, j, v) + clear(u, j + 1, v)
          if (h > 0) cost += clear(x, y + 2, z); else for (let q = j + 2; q <= y + 1; q++) cost += clear(u, q, v)
          const i = at(u, j, v), all = so + cost
          if (cameFrom[i]! < 0 || !(all < costs[i]!)) continue
          if (!cameFrom[i]) touched.push(i)
          costs[i] = all; cameFrom[i] = c + 1; const next = Math.floor(all + left(u, j, v)); put(i, next); if (next < level) level = next
        }
      }
    }
  }
  return null
}

export class BlockNav {
  private far = new Int16Array(WIDE * WIDE * TALL); private list = new Int32Array(MANY); private x = 0; private y = 0; private z = 0; private wait = 0; private ready = false
  /** The ways to another person belong to the same world, see ctx.room.grid(). */
  of: BlockNav | null = null; private goal = { x: 1e9, z: 1e9 }
  constructor(private w: BlockWorld) { this.far.fill(-1) }
  fork(): BlockNav { const n = new BlockNav(this.w); n.of = this; return n }
  /** Whether the ways lead to this place. */
  leads(p: { x: number; z: number }) { return this.ready && Math.hypot(p.x - this.goal.x, p.z - this.goal.z) < 4 }
  /** A place for somebody who only walks about: open ground around a point. */
  point(_rng: unknown, o: { from?: { x: number; y: number; z: number }; min?: number; max?: number } = {}) { return this.w.spawnSpots({ near: o.from, min: o.min ?? 6, max: o.max ?? 30, count: 1 })[0] ?? null }
  step(dt: number) { this.wait -= dt }
  private at(x: number, y: number, z: number) { const i = x - this.x, j = y - this.y, k = z - this.z; return i < 0 || j < 0 || k < 0 || i >= WIDE || j >= TALL || k >= WIDE ? -1 : (j * WIDE + k) * WIDE + i }
  private open(x: number, y: number, z: number) { return standable(this.w, x, y, z) }
  /** Called by the engine with the goal, normally the player. */
  aim(p: { x: number; y: number; z: number }, dt: number) {
    if (this.of) this.wait -= dt
    if (this.wait > 0) return
    this.wait = 0.3; this.ready = false; this.goal = { x: p.x, z: p.z }
    const w = this.w, [cx, cy, cz] = w.cellAt(p)
    let y = cy
    while (y > 0 && y > cy - 5 && !this.open(cx, y, cz)) y--
    if (!this.open(cx, y, cz)) return
    this.x = cx - REACH; this.y = y - (TALL >> 1); this.z = cz - REACH; this.far.fill(-1)
    const { far, list } = this
    let n = 0, at = 0
    const first = this.at(cx, y, cz)
    far[first] = 0; list[n++] = first
    while (at < n) {
      const c = list[at++]!, i = c % WIDE, k = Math.floor(c / WIDE) % WIDE, j = Math.floor(c / (WIDE * WIDE)), a = i + this.x, b = j + this.y, e = k + this.z, d = far[c]! + 1
      for (let s = 0; s < 4 && n < MANY; s++) {
        const u = a + (s === 0 ? 1 : s === 1 ? -1 : 0), v = e + (s === 2 ? 1 : s === 3 ? -1 : 0)
        // From here outward the steps are walked the other way round: three up is a drop of three.
        for (let h = -1; h <= 3; h++) { const q = this.at(u, b + h, v); if (q < 0 || far[q]! >= 0 || !this.open(u, b + h, v)) continue; if (h > 0 && this.w.solid(a, b + h + 1, e)) break; if (h === -1 && this.w.solid(u, b + 1, v)) continue; far[q] = d; list[n++] = q; if (n >= MANY) break }
      }
    }
    this.ready = true
  }
  /** Direction to walk from a point. False when there is no way. */
  dir(p: { x: number; y: number; z: number }, out: THREE.Vector3): boolean {
    if (!this.ready) return false
    const [cx, cy, cz] = this.w.cellAt({ x: p.x, y: p.y + 0.2, z: p.z })
    let c = this.at(cx, cy, cz), y = cy
    for (let k = 0; k < 4 && (c < 0 || this.far[c]! < 0); k++) c = this.at(cx, --y, cz)
    if (c < 0 || this.far[c]! < 0) return false
    let best = this.far[c]!, bx = 0, bz = 0
    if (best === 0) return false
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (let h = 1; h >= -3; h--) {
      if (!i && !k) continue
      const q = this.at(cx + i, y + h, cz + k), f = q < 0 ? -1 : this.far[q]!
      if (f < 0 || f >= best) continue
      // Diagonal steps only where both corners are free.
      if (i && k && (h !== 0 || this.at(cx + i, y, cz) < 0 || this.far[this.at(cx + i, y, cz)]! < 0 || this.far[this.at(cx, y, cz + k)]! < 0)) continue
      best = f; bx = i; bz = k
    }
    if (!bx && !bz) return false
    const o = this.w.origin
    out.set(o.x + cx + bx + 0.5 - p.x, 0, o.z + cz + bz + 0.5 - p.z)
    const l = Math.hypot(out.x, out.z)
    if (l < 1e-3) return false
    out.multiplyScalar(1 / l)
    return true
  }
}
