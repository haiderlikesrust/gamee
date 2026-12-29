import * as THREE from 'three'
import { clamp } from '../engine/math'
import type { Physics } from '../engine/physics'
import type { Ctx } from '../engine/types'

// Ways over a wide land: an island, a valley, a desert with a few towns. ctx.nav looks at every floor of
// a small place and floods all of it for every goal, which is too much for half a kilometre and twenty-four
// people. This one knows the ground floor only. A coarse plan leads around hills and water, a fine search
// around houses, trees and walls, and never more than one search is made in a step, whoever asks.
// Everything here follows from the numbers of the land, so a run that is played again takes the same ways.

export interface WideOptions {
  /** Side of the square in metres, around the middle of the world. */ size: number
  /** Nobody walks where this returns true: deep water, a mine field. */ avoid?: (x: number, z: number) => boolean
  /** Rise over run, straight up the slope, that nobody walks up any more. Default 1.05. */ steep?: number
  /** Somewhere on the main land. What cannot be reached from there is no goal. */ from: readonly [number, number]
}
/** Side of a fine cell, cells of one coarse cell, side of the piece a fine search looks at, and how many cells it may open. */
const CELL = 0.5, BIG = 16, WINDOW = 224, MOST = 7000
/** Half the width of a man, and what he steps over. */
const BODY = 0.3, STEP = 0.55, HEAD = 1.5
const DIAG = Math.SQRT2
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1]

/** A heap of numbers with a cost each, the cheapest first. */
class Heap {
  private readonly at: Int32Array; private readonly cost: Float32Array; private n = 0
  constructor(most: number) { this.at = new Int32Array(most); this.cost = new Float32Array(most) }
  clear() { this.n = 0 }
  get empty() { return this.n === 0 }
  push(v: number, c: number) {
    if (this.n >= this.at.length) return
    const { at, cost } = this; let i = this.n++
    while (i > 0) { const p = (i - 1) >> 1; if (cost[p]! <= c) break; at[i] = at[p]!; cost[i] = cost[p]!; i = p }
    at[i] = v; cost[i] = c
  }
  pop() {
    const { at, cost } = this, top = at[0]!, n = --this.n, v = at[n]!, c = cost[n]!; let i = 0
    for (;;) { let k = i * 2 + 1; if (k >= n) break; if (k + 1 < n && cost[k + 1]! < cost[k]!) k++; if (cost[k]! >= c) break; at[i] = at[k]!; cost[i] = cost[k]!; i = k }
    at[i] = v; cost[i] = c
    return top
  }
}

export class Wide {
  /** Cells of one side. */ readonly n: number
  readonly size: number
  /** 0 nobody gets there, 1 open, 2 open but steep or in the water. */ readonly ground: Uint8Array
  private readonly half: number; private readonly m: number
  /** How well one gets from a coarse cell to the next one: right, down, and the two slanting ways. */ private readonly links: Uint8Array
  private readonly g = new Float32Array(WINDOW * WINDOW); private readonly from = new Int16Array(WINDOW * WINDOW); private readonly mark = new Uint32Array(WINDOW * WINDOW); private stamp = 0
  private readonly bg: Float32Array; private readonly bf: Int32Array; private readonly heap = new Heap(24_000); private readonly line_: number[] = []
  private asking: WideRoute[] = []

  constructor(private readonly ctx: Ctx, o: WideOptions) {
    this.size = o.size; const n = (this.n = Math.ceil(o.size / CELL / BIG) * BIG); this.half = (n * CELL) / 2; this.m = n / BIG
    const open = (this.ground = new Uint8Array(n * n))
    this.lie(o); this.block(ctx.physics); this.reach(o.from)
    const m = this.m; this.links = new Uint8Array(m * m * 4); this.bg = new Float32Array(m * m); this.bf = new Int32Array(m * m)
    // How many pairs of cells lie open side by side on the border of two coarse ones.
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      let r = 0, d = 0
      for (let k = 0; k < BIG; k++) {
        if (i + 1 < m) { const a = (j * BIG + k) * n + (i + 1) * BIG; if (open[a - 1] && open[a]) r++ }
        if (j + 1 < m) { const a = (j + 1) * BIG * n + i * BIG + k; if (open[a - n] && open[a]) d++ }
      }
      this.links[(j * m + i) * 4] = r; this.links[(j * m + i) * 4 + 1] = d
    }
  }

  // ---- What the land is like ----------------------------------------------------------------

  /** Slopes and water, looked at every metre. */
  private lie(o: WideOptions) {
    const { n, half, ground } = this, { physics } = this.ctx, steep = o.steep ?? 1.05, w = n / 2 + 1, h = new Float32Array(w * w)
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) h[j * w + i] = physics.fieldAt(i - half, j - half)
    for (let j = 0; j < w - 1; j++) for (let i = 0; i < w - 1; i++) {
      const a = h[j * w + i]!, s = Math.hypot(h[j * w + i + 1]! - a, h[(j + 1) * w + i]! - a), v = s > steep || !Number.isFinite(a) || o.avoid?.(i - half + 0.5, j - half + 0.5) ? 0 : s > steep * 0.62 ? 2 : 1
      const c = j * 2 * n + i * 2; ground[c] = ground[c + 1] = ground[c + n] = ground[c + n + 1] = v
    }
  }
  /** Everything a man bumps into: walls, trees, furniture. Floors, low steps and what is above his head do not count. */
  private block(physics: Physics) {
    const { n, half, ground } = this
    for (const c of physics.colliders) {
      if (!c.solid || c.kind === 'field' || (c.layer !== 'world' && c.layer !== 'prop')) continue
      const y = physics.fieldAt(c.pos.x, c.pos.z), low = c.kind === 'sphere' ? c.pos.y - c.radius : c.pos.y, top = c.kind === 'sphere' ? c.pos.y + c.radius : c.pos.y + c.height
      if (top < y + STEP || low > y + HEAD) continue
      const flat = c.kind === 'box' || c.kind === 'ramp', hx = (flat ? c.hx : c.radius) + BODY, hz = (flat ? c.hz : c.radius) + BODY, ex = c.ex + BODY * DIAG, ez = c.ez + BODY * DIAG
      const i0 = Math.max(0, Math.floor((c.pos.x - ex + half) / CELL)), i1 = Math.min(n - 1, Math.floor((c.pos.x + ex + half) / CELL)), j0 = Math.max(0, Math.floor((c.pos.z - ez + half) / CELL)), j1 = Math.min(n - 1, Math.floor((c.pos.z + ez + half) / CELL))
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5) * CELL - half - c.pos.x, dz = (j + 0.5) * CELL - half - c.pos.z
        if (flat ? Math.abs(dx * c.cos - dz * c.sin) < hx && Math.abs(dx * c.sin + dz * c.cos) < hz : dx * dx + dz * dz < hx * hx) ground[j * n + i] = 0
      }
    }
  }
  /** Closes every place that cannot be reached: the inside of a rock, a yard without a gate. */
  private reach([x, z]: readonly [number, number]) {
    const { n, ground } = this, seen = new Uint8Array(n * n), queue = new Int32Array(n * n); let a = 0, b = 0
    const start = this.close(x, z, 40); if (start < 0) throw new Error(`wide: nobody can stand near from [${x}, ${z}]`)
    queue[b++] = start; seen[start] = 1
    while (a < b) { const c = queue[a++]!, i = c % n; for (const d of [i > 0 ? c - 1 : -1, i < n - 1 ? c + 1 : -1, c - n, c + n]) if (d >= 0 && d < n * n && !seen[d] && ground[d]) { seen[d] = 1; queue[b++] = d } }
    for (let c = 0; c < n * n; c++) if (!seen[c]) ground[c] = 0
  }

  // ---- Questions ------------------------------------------------------------------------------

  private cell(x: number, z: number) { const i = Math.floor((x + this.half) / CELL), j = Math.floor((z + this.half) / CELL); return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i }
  private x(c: number) { return ((c % this.n) + 0.5) * CELL - this.half }
  private z(c: number) { return (Math.floor(c / this.n) + 0.5) * CELL - this.half }
  /** Whether somebody can stand there and get there on foot. */
  free(x: number, z: number) { const c = this.cell(x, z); return c >= 0 && this.ground[c]! > 0 }
  /** The nearest cell where somebody can stand, -1 when there is none within so many cells. */
  private close(x: number, z: number, most = 12) {
    const c = this.cell(x, z); if (c >= 0 && this.ground[c]) return c
    const { n } = this, i = clamp(Math.floor((x + this.half) / CELL), 0, n - 1), j = clamp(Math.floor((z + this.half) / CELL), 0, n - 1)
    for (let r = 1; r <= most; r++) {
      let best = -1, d = Infinity
      for (let k = -r; k <= r; k++) for (const [a, b] of [[i + k, j - r], [i + k, j + r], [i - r, j + k], [i + r, j + k]] as const) { if (a < 0 || b < 0 || a >= n || b >= n || !this.ground[b * n + a]) continue; const e = k * k; if (e < d) { d = e; best = b * n + a } }
      if (best >= 0) return best
    }
    return -1
  }
  /** The nearest place where somebody can stand. */
  near(x: number, z: number, metres = 6): { x: number; z: number } | null { const c = this.close(x, z, Math.ceil(metres / CELL)); return c < 0 ? null : c === this.cell(x, z) ? { x, z } : { x: this.x(c), z: this.z(c) } }
  /** A place between min and max metres from there, by chance. */
  point(rng: { next(): number }, x: number, z: number, min: number, max: number): { x: number; z: number } | null {
    for (let k = 0; k < 14; k++) { const a = rng.next() * Math.PI * 2, r = Math.sqrt(min * min + rng.next() * (max * max - min * min)), u = x + Math.sin(a) * r, v = z + Math.cos(a) * r; if (this.free(u, v)) return { x: u, z: v } }
    return null
  }
  /** Something new stands there, like a crate that has come down. What comes back takes it away again. */
  put(x: number, z: number, r: number): () => void {
    const { n, half, ground } = this, was: [number, number][] = [], R = r + BODY
    for (let j = Math.max(0, Math.floor((z - R + half) / CELL)); j <= Math.min(n - 1, Math.floor((z + R + half) / CELL)); j++) for (let i = Math.max(0, Math.floor((x - R + half) / CELL)); i <= Math.min(n - 1, Math.floor((x + R + half) / CELL)); i++) { const c = j * n + i; if (ground[c] && Math.hypot(this.x(c) - x, this.z(c) - z) < R) { was.push([c, ground[c]!]); ground[c] = 0 } }
    return () => { for (const [c, v] of was) ground[c] = v }
  }
  /** Whether a man can walk straight from one place to the other. */
  straight(ax: number, az: number, bx: number, bz: number) {
    const d = Math.hypot(bx - ax, bz - az), k = Math.ceil(d / (CELL * 0.45))
    for (let i = 1; i < k; i++) { const t = i / k; if (!this.free(ax + (bx - ax) * t, az + (bz - az) * t)) return false }
    return true
  }
  /** A way of one person. Keep it, ask it every step. */
  route() { return new WideRoute(this) }

  // ---- Searching ---------------------------------------------------------------------------------

  /** Puts somebody in the queue. */
  ask(r: WideRoute) { if (!this.asking.includes(r)) this.asking.push(r) }
  /** Once a step: one search for whoever has waited longest. */
  step() { const r = this.asking.shift(); if (r) r.search() }
  forget() { this.asking.length = 0 }

  /** Coarse plan: the way over the land, and of it the place about so many metres ahead. */
  ahead(ax: number, az: number, bx: number, bz: number, metres: number): { x: number; z: number } | null {
    const { m, links, bg, bf, heap } = this, side = BIG * CELL, at = (x: number, z: number) => clamp(Math.floor((z + this.half) / side), 0, m - 1) * m + clamp(Math.floor((x + this.half) / side), 0, m - 1), s = at(ax, az), e = at(bx, bz)
    if (s === e) return null
    // From the goal to the start, so that the way comes out in the right order.
    bg.fill(Infinity); heap.clear(); bg[e] = 0; bf[e] = -1; heap.push(e, 0)
    const si = s % m, sj = (s / m) | 0
    let ok = false
    while (!heap.empty) {
      const c = heap.pop(); if (c === s) { ok = true; break }
      const i = c % m, j = (c / m) | 0
      for (let d = 0; d < 4; d++) {
        const a = i + DX[d]!, b = j + DZ[d]!; if (a < 0 || b < 0 || a >= m || b >= m) continue
        const to = b * m + a, open = d === 0 ? links[c * 4]! : d === 1 ? links[to * 4]! : d === 2 ? links[c * 4 + 1]! : links[to * 4 + 1]!; if (open < 2) continue
        const cost = bg[c]! + 1 + (BIG - open) * 0.05; if (cost >= bg[to]!) continue
        bg[to] = cost; bf[to] = c; heap.push(to, cost + (Math.abs(a - si) + Math.abs(b - sj)) * 0.98)
      }
    }
    if (!ok) return null
    let c = s; for (let k = Math.max(1, Math.round(metres / side)); k > 0 && bf[c]! >= 0; k--) c = bf[c]!
    if (c === e) return null
    return this.near(((c % m) + 0.5) * side - this.half, (((c / m) | 0) + 0.5) * side - this.half, 5)
  }
  /** Fine way around what stands there. Writes the corners as x, z, x, z into out and says whether it gets there. */
  fine(ax: number, az: number, bx: number, bz: number, out: number[]): boolean {
    const { n, ground, g, from, mark, heap } = this, W = WINDOW, s = this.close(ax, az), e = this.close(bx, bz)
    out.length = 0
    if (s < 0 || e < 0) return false
    const si = s % n, sj = (s / n) | 0, ei = e % n, ej = (e / n) | 0, oi = clamp(((si + ei) >> 1) - W / 2, 0, n - W), oj = clamp(((sj + ej) >> 1) - W / 2, 0, n - W), stamp = ++this.stamp
    if (ei - oi < 0 || ei - oi >= W || ej - oj < 0 || ej - oj >= W) return false
    const S = (sj - oj) * W + si - oi, E = (ej - oj) * W + ei - oi, far = (i: number, j: number) => { const x = Math.abs(i - (ei - oi)), z = Math.abs(j - (ej - oj)); return (x > z ? x + 0.4142 * z : z + 0.4142 * x) * 1.25 }
    heap.clear(); g[S] = 0; from[S] = -1; mark[S] = stamp; heap.push(S, 0)
    let opened = 0, best = S, least = far(si - oi, sj - oj), found = false
    while (!heap.empty && opened < MOST) {
      const c = heap.pop(); opened++
      if (c === E) { best = c; found = true; break }
      const i = c % W, j = (c / W) | 0, gc = g[c]!
      for (let d = 0; d < 8; d++) {
        const a = i + DX[d]!, b = j + DZ[d]!; if (a < 0 || b < 0 || a >= W || b >= W) continue
        const w = (b + oj) * n + a + oi, v = ground[w]!; if (!v) continue
        // Nobody squeezes through a corner.
        if (d > 3 && (!ground[(j + oj) * n + a + oi] || !ground[(b + oj) * n + i + oi])) continue
        const to = b * W + a, cost = gc + (d > 3 ? DIAG : 1) * (v === 2 ? 2 : 1); if (mark[to] === stamp && cost >= g[to]!) continue
        mark[to] = stamp; g[to] = cost; from[to] = d; const h = far(a, b); if (h < least) { least = h; best = to }
        heap.push(to, cost + h)
      }
    }
    const cells = this.line_; cells.length = 0
    for (let c = best; ;) { cells.push(c); const d = from[c]!; if (d < 0) break; c -= DZ[d]! * W + DX[d]! }
    // Only the corners that are needed: from each one as far as one can walk straight.
    const px = (k: number) => ((cells[k]! % W) + oi + 0.5) * CELL - this.half, pz = (k: number) => (((cells[k]! / W) | 0) + oj + 0.5) * CELL - this.half
    let k = cells.length - 1, x = ax, z = az
    if (!this.free(x, z)) { x = px(k); z = pz(k); out.push(x, z) }
    while (k > 0) { let q = Math.max(0, k - 60); while (q < k - 1 && !this.straight(x, z, px(q), pz(q))) q += Math.max(1, (k - q) >> 2); k = q; x = px(k); z = pz(k); out.push(x, z) }
    return found
  }
}

const P = { x: 0, z: 0 }
/** The way of one person to one goal. It is thought through again when the goal moves, when it ends before the goal, and when somebody says that he is stuck. */
export class WideRoute {
  private readonly goal = new THREE.Vector3(NaN, 0, 0); private readonly at = new THREE.Vector3()
  private readonly corners: number[] = []; private i = 0; private whole = false; private age = 0; private waits = false
  constructor(private readonly land: Wide) {}
  /** Where he is and where he wants to go. Every step. */
  aim(at: { x: number; z: number }, goal: { x: number; z: number }, dt: number) {
    this.at.set(at.x, 0, at.z); this.age += dt
    const moved = Math.hypot(goal.x - this.goal.x, goal.z - this.goal.z), d = Math.hypot(goal.x - at.x, goal.z - at.z)
    if (!(moved <= Math.max(0.9, d * 0.08))) { this.goal.set(goal.x, 0, goal.z); this.want() }
    const left = this.corners.length / 2 - this.i
    if (!this.waits && this.age > 0.6 && ((!this.whole && (left < 1 || (left === 1 && this.next().d < 7))) || (left < 1 && d > 1.2))) this.want()
  }
  private want() { this.waits = true; this.land.ask(this) }
  /** Somebody walks and does not get on: think again, from where he is. */
  again() { this.age = 1; this.want() }
  /** The land has a turn for him. */
  search() {
    const { at, goal, land, corners } = this, d = Math.hypot(goal.x - at.x, goal.z - at.z)
    this.waits = false; this.age = 0; this.i = 0; this.whole = true
    if (d < 45 && land.straight(at.x, at.z, goal.x, goal.z) && land.free(goal.x, goal.z)) { corners.length = 0; corners.push(goal.x, goal.z); return }
    const over = d > 44 ? land.ahead(at.x, at.z, goal.x, goal.z, 38) : null
    if (over) { this.whole = false; if (land.straight(at.x, at.z, over.x, over.z)) { corners.length = 0; corners.push(over.x, over.z) } else land.fine(at.x, at.z, over.x, over.z, corners) } else if (!land.fine(at.x, at.z, goal.x, goal.z, corners)) this.whole = corners.length < 2
  }
  private next() { const x = this.corners[this.i * 2]!, z = this.corners[this.i * 2 + 1]!; return { x, z, d: Math.hypot(x - this.at.x, z - this.at.z) } }
  /** Direction of the next step, one metre long. false: no way is known, so he may try it straight. */
  dir(out: THREE.Vector3): boolean {
    const n = this.corners.length / 2
    while (this.i < n) {
      const c = this.next(); if (c.d > (this.i === n - 1 ? 0.35 : 0.75)) { P.x = c.x; P.z = c.z; out.set((c.x - this.at.x) / c.d, 0, (c.z - this.at.z) / c.d); return true }
      this.i++
    }
    return false
  }
}
const all = new WeakMap<Ctx, Wide>()
/** Ways over a wide land. Call it in setup after everything stands, and step() once an update. Computers of a match use it by themselves. */
export function wide(ctx: Ctx, o?: WideOptions): Wide { let w = all.get(ctx); if (o || !w) { if (!o) throw new Error('wide(ctx, { size, from }): make the ways in setup first'); all.set(ctx, (w = new Wide(ctx, o))) } return w }
export const wideOf = (ctx: Ctx) => all.get(ctx) ?? null
/** For the test player: a way like way(ctx), over the wide land. */
export function wideWay(ctx: Ctx) { const r = wide(ctx).route(); return { aim(goal: { x: number; z: number }, dt: number) { r.aim(ctx.player!.position, goal, dt) }, dir: (_: unknown, out: THREE.Vector3) => r.dir(out), again: () => r.again() } }
