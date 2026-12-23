import * as THREE from 'three'
import { clamp, lerp, smooth, type Vec3 } from '../engine-next/math'

// Real bodies start here: soft solids described by distance, turned into one
// closed skin, bound to the engine's skeleton. The measurements of a person come
// from outfit.ts and people.ts, the movement from motion.ts.

// ---- Solids -----------------------------------------------------------------

/** Distance to a surface in metres, negative inside. */
export type Field = (x: number, y: number, z: number) => number
/** Lowest and highest corner of the space a solid fills. */
export type Span = readonly [number, number, number, number, number, number]
export interface Solid { f: Field; span: Span }

/** One cross-section of a tube: middle, half width, depth to the front, depth to the back, 0 round to 1 square. */
export type Slice = readonly [x: number, y: number, z: number, wide: number, front: number, back?: number, square?: number]

export interface Tube extends Solid {
  at(t: number): Float32Array; along(x: number, y: number, z: number): number; length: number
  /** Where to look in a photograph for a point on the skin: [front x, front y, side z, side y]. Spreads the edge of the picture around the side instead of smearing it. */
  wrap(x: number, y: number, z: number, out: Float32Array): void
  /** True for a triangle on the back half. */
  behind(pos: ArrayLike<number>, a: number, b: number, c: number): boolean
}
/** Straight on in the middle of the picture, slowed down towards the rim, where a photograph shows a surface only at a glance. */
const edge = (a: number) => { const b = Math.abs(a); return b < 0.9 ? Math.sin(a) : Math.sign(a) * (0.7833 + ((b - 0.9) / 0.6708) * 0.2167) }
/** A tube through slices that lie roughly on a line: a torso, a leg, a sleeve. `fold` adds cloth folds, metres out. */
export function tube(rows: readonly Slice[], o: { fold?: (t: number, side: number, front: number) => number; round?: number } = {}): Tube {
  const n = 72, T = new Float32Array((n + 1) * 7), a = rows[0]!, b = rows[rows.length - 1]!, cap = o.round ?? 1
  const D = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), length = D.length(); D.normalize()
  const pos = rows.map((r) => (r[0] - a[0]) * D.x + (r[1] - a[1]) * D.y + (r[2] - a[2]) * D.z)
  const val = (i: number, k: number) => { const r = rows[clamp(i, 0, rows.length - 1)]!; return k === 5 ? r[5] ?? r[4] : k === 6 ? r[6] ?? 0 : r[k]! }
  for (let s = 0, i = 0; s <= n; s++) {
    const t = (s / n) * length
    while (i < rows.length - 2 && t > pos[i + 1]!) i++
    const w = pos[i + 1]! - pos[i]! || 1, u = clamp((t - pos[i]!) / w)
    for (let k = 0; k < 7; k++) {
      // Cubic through the slices, with slopes that never overshoot.
      const p0 = val(i - 1, k), p1 = val(i, k), p2 = val(i + 1, k), p3 = val(i + 2, k), d = (p2 - p1) / w
      const dl = i > 0 ? (p1 - p0) / (pos[i]! - pos[i - 1]!) : d, dr = i < rows.length - 2 ? (p3 - p2) / (pos[i + 2]! - pos[i + 1]!) : d
      const m1 = (dl * d <= 0 ? 0 : (2 * dl * d) / (dl + d)) * w, m2 = (dr * d <= 0 ? 0 : (2 * dr * d) / (dr + d)) * w
      T[s * 7 + k] = p1 + u * (m1 + u * (3 * (p2 - p1) - 2 * m1 - m2 + u * (m1 + m2 - 2 * (p2 - p1))))
    }
  }
  const U = new THREE.Vector3(D.y, -D.x, 0).normalize(), V = new THREE.Vector3(0, 0, 1).addScaledVector(D, -D.z).normalize()
  if (D.y < 0) U.negate()
  const { x: dx, y: dy, z: dz } = D, { x: ux, y: uy, z: uz } = U, { x: vx, y: vy, z: vz } = V, [ax, ay, az] = a, fold = o.fold
  const f: Field = (x, y, z) => {
    const t = (x - ax) * dx + (y - ay) * dy + (z - az) * dz, over = t < 0 ? -t : t > length ? t - length : 0
    const s = clamp((t / length) * n, 0, n - 0.001), i = s | 0, w = s - i, q = i * 7
    const px = x - T[q]! - (T[q + 7]! - T[q]!) * w, py = y - T[q + 1]! - (T[q + 8]! - T[q + 1]!) * w, pz = z - T[q + 2]! - (T[q + 9]! - T[q + 2]!) * w
    const u = px * ux + py * uy + pz * uz, v = px * vx + py * vy + pz * vz
    const A = T[q + 3]! + (T[q + 10]! - T[q + 3]!) * w, k = v > 0 ? 4 : 5, B = T[q + k]! + (T[q + k + 7]! - T[q + k]!) * w, sq = T[q + 6]! + (T[q + 13]! - T[q + 6]!) * w
    const m = u / A, h = v / B, m2 = m * m, h2 = h * h, r2 = Math.sqrt(m2 + h2), r = sq > 0.01 ? r2 + (Math.sqrt(Math.sqrt(m2 * m2 + h2 * h2)) - r2) * sq : r2
    let d = r < 0.05 ? -Math.min(A, B) : ((r - 1) * Math.sqrt(u * u + v * v)) / r
    if (fold && d < 0.03) d -= fold(t, u / A, v / B)
    if (!over) return cap ? Math.max(d, -Math.min(t, length - t) - 0.0001) : d
    return d > 0 ? Math.sqrt(d * d + over * over) : over
  }
  let x0 = 9, y0 = 9, z0 = 9, x1 = -9, y1 = -9, z1 = -9
  for (let s = 0; s <= n; s++) { const q = s * 7, r = Math.max(T[q + 3]!, T[q + 4]!, T[q + 5]!); x0 = Math.min(x0, T[q]! - r); x1 = Math.max(x1, T[q]! + r); y0 = Math.min(y0, T[q + 1]! - (Math.abs(dy) > 0.98 ? 0.01 : r)); y1 = Math.max(y1, T[q + 1]! + (Math.abs(dy) > 0.98 ? 0.01 : r)); z0 = Math.min(z0, T[q + 2]! - r); z1 = Math.max(z1, T[q + 2]! + r) }
  return { f, span: [x0, y0, z0, x1, y1, z1], length, at: (t) => { const i = Math.round(clamp(t / length) * n) * 7; return T.subarray(i, i + 7) }, along: (x, y, z) => (x - ax) * dx + (y - ay) * dy + (z - az) * dz, wrap: (x, y, z, out) => {
    const s = clamp((((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / length) * n, 0, n - 0.001), i = s | 0, w = s - i, q = i * 7, mix = (k: number) => T[q + k]! + (T[q + k + 7]! - T[q + k]!) * w
    const px = x - mix(0), py = y - mix(1), pz = z - mix(2), u = px * ux + py * uy + pz * uz, v = px * vx + py * vy + pz * vz, A = mix(3), B = mix(v > 0 ? 4 : 5)
    const du = A * 0.985 * edge(Math.atan2(u / A, Math.abs(v / B) + 1e-6)) - u, dv = B * 0.985 * edge(Math.atan2(v / B, Math.abs(u / A) + 1e-6)) - v
    out[0] = x + du * ux; out[1] = y + du * uy; out[2] = z + dv * vz; out[3] = y + dv * vy
  }, behind: (P, a, b, c) => {
    const x = (P[a * 3]! + P[b * 3]! + P[c * 3]!) / 3, y = (P[a * 3 + 1]! + P[b * 3 + 1]! + P[c * 3 + 1]!) / 3, z = (P[a * 3 + 2]! + P[b * 3 + 2]! + P[c * 3 + 2]!) / 3, i = Math.round(clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / length) * n) * 7
    return (x - T[i]!) * vx + (y - T[i + 1]!) * vy + (z - T[i + 2]!) * vz < 0
  } }
}

const spin = (rot: Vec3 | undefined) => new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(rot ?? [0, 0, 0]), 'YXZ'))).elements
const reach = (at: Vec3, r: number): Span => [at[0] - r, at[1] - r, at[2] - r, at[0] + r, at[1] + r, at[2] + r]

/** Box with soft edges. size is the full size. */
export function brick(at: Vec3, size: Vec3, round = 0.008, rot?: Vec3): Solid {
  const e = spin(rot), hx = size[0] / 2 - round, hy = size[1] / 2 - round, hz = size[2] / 2 - round, r = Math.hypot(...size) / 2
  return { f: (x, y, z) => {
    x -= at[0]; y -= at[1]; z -= at[2]
    const qx = Math.abs(x * e[0]! + y * e[1]! + z * e[2]!) - hx, qy = Math.abs(x * e[3]! + y * e[4]! + z * e[5]!) - hy, qz = Math.abs(x * e[6]! + y * e[7]! + z * e[8]!) - hz
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0)
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - round
  }, span: rot ? reach(at, r) : [at[0] - size[0] / 2, at[1] - size[1] / 2, at[2] - size[2] / 2, at[0] + size[0] / 2, at[1] + size[1] / 2, at[2] + size[2] / 2] }
}
/** Ellipsoid from its three radii. */
export function egg(at: Vec3, r: Vec3, rot?: Vec3): Solid {
  const e = spin(rot)
  return { f: (x, y, z) => {
    x -= at[0]; y -= at[1]; z -= at[2]
    const a = (x * e[0]! + y * e[1]! + z * e[2]!) / r[0], b = (x * e[3]! + y * e[4]! + z * e[5]!) / r[1], c = (x * e[6]! + y * e[7]! + z * e[8]!) / r[2], k = Math.sqrt(a * a + b * b + c * c)
    if (k < 0.05) return -Math.min(...r)
    const a2 = a / r[0], b2 = b / r[1], c2 = c / r[2]
    return (k * (k - 1)) / Math.sqrt(a2 * a2 + b2 * b2 + c2 * c2)
  }, span: reach(at, Math.max(...r)) }
}
/** Round rod between two points, ra thick at the first and rb at the second. */
export function rod(a: Vec3, b: Vec3, ra: number, rb = ra): Solid {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], l = bx * bx + by * by + bz * bz || 1e-9, r = Math.max(ra, rb)
  return { f: (x, y, z) => { x -= a[0]; y -= a[1]; z -= a[2]; const h = clamp((x * bx + y * by + z * bz) / l); return Math.hypot(x - bx * h, y - by * h, z - bz * h) - ra - (rb - ra) * h }, span: [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r] }
}

/** A flat outline pushed through a depth. Seen from the front ('z', points are [x, y]), from the side ('x', points are [z, y]) or from above ('y', points are [x, z]). */
export function panel(points: readonly (readonly [number, number])[], axis: 'x' | 'y' | 'z', from: number, to: number, round = 0.004): Solid {
  const n = points.length, P = new Float32Array(points.flat()), mid = (from + to) / 2, half = Math.abs(to - from) / 2 - round
  let a0 = 9, b0 = 9, a1 = -9, b1 = -9
  for (const [a, b] of points) { a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b) }
  const flat = (x: number, y: number) => {
    let d = 9, inside = false
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = P[i * 2]!, yi = P[i * 2 + 1]!, xj = P[j * 2]!, yj = P[j * 2 + 1]!, ex = xj - xi, ey = yj - yi, wx = x - xi, wy = y - yi, h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-9)), q = wx - ex * h, r = wy - ey * h
      d = Math.min(d, q * q + r * r)
      if (yi > y !== yj > y && x < (ex * (y - yi)) / ey + xi) inside = !inside
    }
    return (inside ? -1 : 1) * Math.sqrt(d) + round
  }
  const f = (p: number, q: number, r: number) => { const d = flat(p, q), h = Math.abs(r - mid) - half, u = Math.max(d, 0), v = Math.max(h, 0); return Math.sqrt(u * u + v * v) + Math.min(Math.max(d, h), 0) - round }
  const lo = Math.min(from, to), hi = Math.max(from, to)
  return axis === 'z' ? { f: (x, y, z) => f(x, y, z), span: [a0, b0, lo, a1, b1, hi] } : axis === 'x' ? { f: (x, y, z) => f(z, y, x), span: [lo, b0, a0, hi, b1, a1] } : { f: (x, y, z) => f(x, z, y), span: [a0, lo, b0, a1, hi, b1] }
}
/** A layer of some thickness over another surface, only inside a region: vests, belts, straps, knee pads. */
export const over = (base: Field, region: Solid, thick: number, k = 0.006): Solid => ({ span: region.span, f: (x, y, z) => { const r = region.f(x, y, z); if (r > 0.03) return r; const d = base(x, y, z) - thick, h = Math.max(k - Math.abs(d - r), 0) / k; return Math.max(d, r) + h * h * k * 0.25 } })
/** A soft oval ring lying flat: collars, folds of a scarf, hoods. tilt lifts the back. */
export function ring(at: Vec3, rx: number, rz: number, r: number, tilt = 0, flat = 1): Solid {
  const c = Math.cos(tilt), s = Math.sin(tilt), m = Math.max(rx, rz) + r
  return { f: (x, y, z) => { x -= at[0]; y -= at[1]; z -= at[2]; const h = (y * c + z * s) / flat, q = z * c - y * s, k = Math.sqrt((x * x) / (rx * rx) + (q * q) / (rz * rz)) || 1e-3, o = ((k - 1) * Math.sqrt(x * x + q * q)) / k; return (Math.sqrt(o * o + h * h) - r) * Math.min(1, flat) }, span: [at[0] - m, at[1] - r - rz * Math.abs(s), at[2] - m, at[0] + m, at[1] + r + rz * Math.abs(s), at[2] + m] }
}
/** A thin rod as triangles, for antennas and cables that are finer than the grid. */
export function wire(points: readonly Vec3[], r: number, look: number, seg = 6): Skin {
  const out: Skin = { pos: [], nor: [], idx: [], look: [], ao: [] }, D = new THREE.Vector3(), U = new THREE.Vector3(), V = new THREE.Vector3()
  points.forEach((p, i) => {
    D.set(...points[Math.min(i + 1, points.length - 1)]!).sub(V.set(...points[Math.max(i - 1, 0)]!)).normalize(); U.set(0.3, 0.1, 1).cross(D).normalize(); V.crossVectors(D, U)
    const w = i === points.length - 1 ? r * 0.6 : r
    for (let s = 0; s < seg; s++) { const a = (s / seg) * Math.PI * 2, c = Math.cos(a), t = Math.sin(a); out.pos.push(p[0] + (U.x * c + V.x * t) * w, p[1] + (U.y * c + V.y * t) * w, p[2] + (U.z * c + V.z * t) * w); out.nor.push(U.x * c + V.x * t, U.y * c + V.y * t, U.z * c + V.z * t); out.look.push(look); out.ao.push(1); if (i) { const b = (i - 1) * seg, n = (s + 1) % seg; out.idx.push(b + s, b + n, b + seg + n, b + s, b + seg + n, b + seg + s) } }
  })
  return out
}

interface Item { f: Field; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; k: number; mode: 0 | 1 | 2; look: number; thick: number }
export interface Skin { pos: number[]; nor: number[]; idx: number[]; look: number[]; ao: number[] }

// ---- Work in slices ---------------------------------------------------------

/** Work that can pause at every yield. */
export type Slices<T> = Generator<void, T, void>
export const finish = <T>(g: Slices<T>): T => { for (;;) { const r = g.next(); if (r.done) return r.value } }
/** Something that takes a while to make. It is made a little at a time while the game runs, or at once when it cannot wait. */
export class Later<T> {
  done: T | null = null
  private going: Slices<T> | null = null
  constructor(private readonly make: () => Slices<T>) {}
  static of<T>(value: T) { const l = new Later<T>(function* () { return value }); l.done = value; return l }
  step() { if (this.done !== null) return; this.going ??= this.make(); const r = this.going.next(); if (r.done) { this.done = r.value; this.going = null } }
  now(): T { while (this.done === null) this.step(); return this.done }
  *wait(): Slices<T> { while (this.done === null) { this.step(); yield } return this.done }
  /** Puts it in the queue, before everything of a higher rank. */
  ask(rank: number) { if (this.done === null && !queue.includes(this)) { this.rank = rank; let i = queue.length; while (i > 0 && queue[i - 1]!.rank > rank) i--; queue.splice(i, 0, this) } }
  private rank = 0
}
const queue: Later<unknown>[] = []
let rested = 0
/** Every body calls this. Whatever is waiting gets a few milliseconds of each picture. */
export function work(ms = 3) {
  if (!queue.length) return
  const t = performance.now()
  if (t - rested < 6) return
  while (queue.length && performance.now() - t < ms) { const q = queue[0]!; q.step(); if (q.done !== null) queue.shift() }
  rested = performance.now()
}

/** Solids melted into one closed surface. Order matters: later pieces cut or cover what came before. */
export class Shape {
  private items: Item[] = []
  private add(s: Solid, k: number, mode: 0 | 1 | 2, look: number, thick = 0) { const [x0, y0, z0, x1, y1, z1] = s.span, m = Math.max(k, thick) + 0.004; this.items.push({ f: s.f, x0: x0 - m, y0: y0 - m, z0: z0 - m, x1: x1 + m, y1: y1 + m, z1: z1 + m, k, mode, look, thick }); return this }
  /** Joins a solid with a soft seam k metres wide. look is your own number for the material. */
  join(s: Solid, look = 0, k = 0.01) { return this.add(s, k, 0, look) }
  /** Takes a solid away. */
  cut(s: Solid, k = 0.004, look = -1) { return this.add(s, k, 1, look) }
  /** Lays cloth or webbing of some thickness over what is there, inside the region: belts, pockets, vests. */
  cover(region: Solid, thick: number, look = 0, k = 0.004) { return this.add(region, k, 2, look, thick) }

  private hit = -1
  private value(list: readonly Item[], x: number, y: number, z: number) {
    let d = 0.4, look = -1
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!
      if (x < p.x0 || y < p.y0 || z < p.z0 || x > p.x1 || y > p.y1 || z > p.z1) continue
      let v = p.f(x, y, z)
      if (p.mode === 1) { v = -v; const h = p.k > 0 ? Math.max(p.k - Math.abs(d - v), 0) / p.k : 0; if (v > d && p.look >= 0) look = p.look; d = Math.max(d, v) + h * h * p.k * 0.25; continue }
      if (p.mode === 2) { const e = d - p.thick, h = Math.max(0.006 - Math.abs(e - v), 0) / 0.006; v = Math.max(e, v) + h * h * 0.0015 }
      if (v < d) look = p.look
      const h = p.k > 0 ? Math.max(p.k - Math.abs(d - v), 0) / p.k : 0
      d = Math.min(d, v) - h * h * p.k * 0.25
    }
    this.hit = look
    return d
  }
  distance(x: number, y: number, z: number) { return this.value(this.items, x, y, z) }
  get span(): Span { const s = [9, 9, 9, -9, -9, -9]; for (const i of this.items) if (i.mode !== 1) { s[0] = Math.min(s[0]!, i.x0); s[1] = Math.min(s[1]!, i.y0); s[2] = Math.min(s[2]!, i.z0); s[3] = Math.max(s[3]!, i.x1); s[4] = Math.max(s[4]!, i.y1); s[5] = Math.max(s[5]!, i.z1) } return s as unknown as Span }

  /** The surface as triangles about `cell` metres wide. `near` are other shapes that cast soft contact shade on it. */
  skin(cell: number, o: { near?: readonly Shape[]; soft?: number } = {}): Skin { return finish(this.skinning(cell, o)) }
  *skinning(cell: number, o: { near?: readonly Shape[]; soft?: number } = {}): Slices<Skin> {
    const S = this.span, B = 6, x0 = S[0] - cell * 1.5, y0 = S[1] - cell * 1.5, z0 = S[2] - cell * 1.5
    const nx = Math.ceil((S[3] - S[0]) / cell) + 4, ny = Math.ceil((S[4] - S[1]) / cell) + 4, nz = Math.ceil((S[5] - S[2]) / cell) + 4
    const g = new Float32Array(nx * ny * nz).fill(1), bx = Math.ceil(nx / B), by = Math.ceil(ny / B), bz = Math.ceil(nz / B), lists: (Item[] | null)[] = new Array(bx * by * bz).fill(null), pad = cell * 3
    const wide = B * cell * 0.87
    for (let c = 0; c < bz; c++) for (let b = 0; b < by; b++) { for (let a = 0; a < bx; a++) {
      const X = x0 + a * B * cell, Y = y0 + b * B * cell, Z = z0 + c * B * cell, W = B * cell, list = this.items.filter((p) => p.x0 < X + W + pad && p.x1 > X - pad && p.y0 < Y + W + pad && p.y1 > Y - pad && p.z0 < Z + W + pad && p.z1 > Z - pad)
      if (!list.length) continue
      yield
      // Deep inside nothing can change sign. Outside, a piece whose box misses the middle may still pass through.
      const mid = this.value(list, X + W / 2, Y + W / 2, Z + W / 2), far = mid < -wide * 2.1 && !list.some((p) => p.mode === 1)
      if (!far) lists[(c * by + b) * bx + a] = list
      for (let k = c * B; k < Math.min(nz, c * B + B); k++) for (let j = b * B; j < Math.min(ny, b * B + B); j++) for (let i = a * B; i < Math.min(nx, a * B + B); i++) g[(k * ny + j) * nx + i] = far ? mid : this.value(list, x0 + i * cell, y0 + j * cell, z0 + k * cell)
    } }
    const out: Skin = { pos: [], nor: [], idx: [], look: [], ao: [] }, ids = new Int32Array(nx * ny * nz).fill(-1), sy = nx, sz = nx * ny
    const corner = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1], E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7]
    const shade = [this, ...(o.near ?? [])]
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) { if (j % 6 === 0) yield; for (let i = 0; i < nx - 1; i++) {
      const at = k * sz + j * sy + i
      let inside = 0
      for (let c = 0; c < 8; c++) if (g[at + corner[c]!]! < 0) inside++
      if (!inside || inside === 8) continue
      let px = 0, py = 0, pz = 0, m = 0
      for (let e = 0; e < 24; e += 2) {
        const p = E[e]!, q = E[e + 1]!, a = g[at + corner[p]!]!, b = g[at + corner[q]!]!
        if (a < 0 === b < 0) continue
        const t = a / (a - b)
        px += (p & 1) + ((q & 1) - (p & 1)) * t; py += ((p >> 1) & 1) + (((q >> 1) & 1) - ((p >> 1) & 1)) * t; pz += (p >> 2) + ((q >> 2) - (p >> 2)) * t; m++
      }
      let x = x0 + (i + px / m) * cell, y = y0 + (j + py / m) * cell, z = z0 + (k + pz / m) * cell
      const list = lists[(((k / B) | 0) * by + ((j / B) | 0)) * bx + ((i / B) | 0)] ?? this.items
      let hx = 0, hy = 1, hz = 0
      const grad = (e: number) => { hx = this.value(list, x + e, y, z) - this.value(list, x - e, y, z); hy = this.value(list, x, y + e, z) - this.value(list, x, y - e, z); hz = this.value(list, x, y, z + e) - this.value(list, x, y, z - e); const l = Math.hypot(hx, hy, hz) || 1; hx /= l; hy /= l; hz /= l }
      for (let r = 0; r < 2; r++) { grad(cell * 0.3); const d = clamp(this.value(list, x, y, z), -cell * 0.7, cell * 0.7); x -= hx * d; y -= hy * d; z -= hz * d }
      grad(Math.max(0.0025, cell * (o.soft ?? 0.45)))
      this.value(list, x + hx * -0.0005, y + hy * -0.0005, z + hz * -0.0005)
      ids[at] = out.look.length; out.look.push(this.hit); out.pos.push(x, y, z); out.nor.push(hx, hy, hz)
      // Contact shade: how much of the space in front of the surface is filled.
      let dark = 0
      for (const [h, w] of SHADE) { let d: number = h; const X = x + hx * h, Y = y + hy * h, Z = z + hz * h; for (const s of shade) d = Math.min(d, s.value(s.items, X, Y, Z)); dark += clamp((h - d) / h, 0, 1.4) * w }
      out.ao.push(clamp(1 - dark, 0.12, 1))
    } }
    const quad = (a: number, b: number, c: number, d: number) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return
      const P = out.pos, l = (i: number, j: number) => (P[i * 3]! - P[j * 3]!) ** 2 + (P[i * 3 + 1]! - P[j * 3 + 1]!) ** 2 + (P[i * 3 + 2]! - P[j * 3 + 2]!) ** 2
      if (l(a, c) < l(b, d)) out.idx.push(a, b, c, a, c, d); else out.idx.push(a, b, d, b, c, d)
    }
    for (let k = 1; k < nz - 1; k++) { if (k % 8 === 0) yield; for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const at = k * sz + j * sy + i, a = g[at]! < 0
      if (a !== g[at + 1]! < 0) { const p = ids[at - sy - sz]!, q = ids[at - sz]!, r = ids[at]!, s = ids[at - sy]!; if (a) quad(p, q, r, s); else quad(s, r, q, p) }
      if (a !== g[at + sy]! < 0) { const p = ids[at - 1 - sz]!, q = ids[at - 1]!, r = ids[at]!, s = ids[at - sz]!; if (a) quad(p, q, r, s); else quad(s, r, q, p) }
      if (a !== g[at + sz]! < 0) { const p = ids[at - 1 - sy]!, q = ids[at - sy]!, r = ids[at]!, s = ids[at - 1]!; if (a) quad(p, q, r, s); else quad(s, r, q, p) }
    } }
    return out
  }
}
const SHADE = [[0.012, 0.3], [0.03, 0.34], [0.065, 0.3], [0.12, 0.26]] as const

// ---- Skeleton ---------------------------------------------------------------

export const MAIN = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'] as const
export type Joint = (typeof MAIN)[number]
/** Bones that only smooth the skin: half of a shoulder, elbow, hip and knee, the twist of a forearm, toes and fingers. */
const EXTRA = ['shoulder', 'elbow', 'twist', 'hip', 'knee', 'toe'] as const
export const BONES: readonly string[] = [...MAIN, ...['L', 'R'].flatMap((s) => [...EXTRA.map((n) => n + s), ...[0, 1, 2, 3, 4].flatMap((f) => [`finger${f}${s}`, `tip${f}${s}`])])]
export const BONE = Object.fromEntries(BONES.map((n, i) => [n, i])) as Record<string, number>

/** Where the joints are while the body stands as it was measured: arms and legs a little apart. Sides are [left, right]. */
export interface Stand {
  hips: Vec3; spine: Vec3; chest: Vec3; neck: Vec3; head: Vec3
  arm: [Vec3, Vec3]; fore: [Vec3, Vec3]; hand: [Vec3, Vec3]; leg: [Vec3, Vec3]; shin: [Vec3, Vec3]; foot: [Vec3, Vec3]
  /** How far the feet point outward, radians. */
  toes?: number
}
/** Knuckles and middle joints of the left hand, wrist at the origin, fingers down, thumb to the front. */
export const FINGERS: readonly (readonly [Vec3, Vec3, Vec3])[] = [
  [[-0.01, -0.028, 0.044], [-0.018, -0.069, 0.07], [-0.022, -0.094, 0.081]],
  [[0, -0.085, 0.033], [-0.003, -0.1266, 0.0375], [-0.008, -0.176, 0.039]],
  [[0, -0.087, 0.0055], [-0.003, -0.135, 0.006], [-0.009, -0.1857, 0.007]],
  [[0, -0.0875, -0.0232], [-0.003, -0.126, -0.0227], [-0.008, -0.18, -0.022]],
  [[-0.001, -0.08, -0.043], [-0.004, -0.1135, -0.0495], [-0.008, -0.15, -0.051]],
]

export interface Frame {
  readonly stand: Stand
  /** Lengths: upper arm, forearm, thigh, shin, and the height of the ankle and hip. */
  readonly up: number; readonly lo: number; readonly thigh: number; readonly calf: number; readonly ankle: number; readonly hipY: number; readonly hipX: number; readonly height: number
  readonly rest: Record<string, { parent: string | null; at: THREE.Vector3 }>
  /** Inverse of every bone as it stood when the body was measured. */
  readonly inverse: THREE.Matrix4[]
  readonly placed: Record<string, THREE.Matrix4>
}
const DOWN = new THREE.Vector3(0, -1, 0), v3 = (a: Vec3) => new THREE.Vector3(...a)

/** Turns measured joints into bone lengths and bind matrices. The skeleton itself rests with arms and legs straight down. */
export function frame(stand: Stand, height: number): Frame {
  const L = (p: Vec3, q: Vec3) => v3(p).distanceTo(v3(q)), both = (f: (i: 0 | 1) => number) => (f(0) + f(1)) / 2
  const up = both((i) => L(stand.arm[i], stand.fore[i])), lo = both((i) => L(stand.fore[i], stand.hand[i])), thigh = both((i) => L(stand.leg[i], stand.shin[i])), calf = both((i) => L(stand.shin[i], stand.foot[i]))
  const ankle = both((i) => stand.foot[i][1]), hipX = both((i) => Math.abs(stand.leg[i][0])), rest: Frame['rest'] = {}, placed: Frame['placed'] = {}
  const put = (name: string, parent: string | null, at: THREE.Vector3, where: THREE.Matrix4) => { rest[name] = { parent, at }; placed[name] = where }
  const stood = (p: Vec3, q = new THREE.Quaternion()) => new THREE.Matrix4().compose(v3(p), q, new THREE.Vector3(1, 1, 1)), diff = (p: Vec3, q: Vec3) => v3(p).sub(v3(q))
  put('hips', null, v3(stand.hips), stood(stand.hips)); put('spine', 'hips', diff(stand.spine, stand.hips), stood(stand.spine)); put('chest', 'spine', diff(stand.chest, stand.spine), stood(stand.chest)); put('neck', 'chest', diff(stand.neck, stand.chest), stood(stand.neck)); put('head', 'neck', diff(stand.head, stand.neck), stood(stand.head))
  for (const i of [0, 1] as const) {
    const s = i ? 'R' : 'L', q = i ? -1 : 1, aim = (p: Vec3, r: Vec3) => new THREE.Quaternion().setFromUnitVectors(DOWN, diff(r, p).normalize())
    const A = aim(stand.arm[i], stand.fore[i]), F = aim(stand.fore[i], stand.hand[i]), H = F, G = aim(stand.leg[i], stand.shin[i]), S = aim(stand.shin[i], stand.foot[i]), T = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), q * (stand.toes ?? 0.2))
    const half = (a: THREE.Quaternion, b: THREE.Quaternion) => a.clone().slerp(b, 0.5), I = new THREE.Quaternion(), mid = (p: Vec3, r: Vec3, t: number): Vec3 => [lerp(p[0], r[0], t), lerp(p[1], r[1], t), lerp(p[2], r[2], t)]
    put(`arm${s}`, 'chest', diff(stand.arm[i], stand.chest), stood(stand.arm[i], A)); put(`shoulder${s}`, 'chest', diff(stand.arm[i], stand.chest), stood(stand.arm[i], half(I, A)))
    put(`fore${s}`, `arm${s}`, new THREE.Vector3(0, -up, 0), stood(stand.fore[i], F)); put(`elbow${s}`, `arm${s}`, new THREE.Vector3(0, -up, 0), stood(stand.fore[i], half(A, F)))
    put(`hand${s}`, `fore${s}`, new THREE.Vector3(0, -lo, 0), stood(stand.hand[i], H)); put(`twist${s}`, `fore${s}`, new THREE.Vector3(0, -lo * 0.5, 0), stood(mid(stand.fore[i], stand.hand[i], 0.5), F))
    const at = new THREE.Vector3(q * hipX, stand.leg[i][1] - stand.hips[1], stand.leg[i][2] - stand.hips[2])
    put(`leg${s}`, 'hips', at, stood(stand.leg[i], G)); put(`hip${s}`, 'hips', at.clone(), stood(stand.leg[i], half(I, G)))
    put(`shin${s}`, `leg${s}`, new THREE.Vector3(0, -thigh, 0), stood(stand.shin[i], S)); put(`knee${s}`, `leg${s}`, new THREE.Vector3(0, -thigh, 0), stood(stand.shin[i], half(G, S)))
    put(`foot${s}`, `shin${s}`, new THREE.Vector3(0, -calf, 0), stood(stand.foot[i], T)); put(`toe${s}`, `foot${s}`, new THREE.Vector3(0, -ankle * 0.72, 0.125), stood(stand.foot[i], T).multiply(new THREE.Matrix4().makeTranslation(0, -ankle * 0.72, 0.125)))
    FINGERS.forEach(([a, b], f) => {
      const p = new THREE.Vector3(q * a[0], a[1], a[2]), r = new THREE.Vector3(q * b[0], b[1], b[2])
      put(`finger${f}${s}`, `hand${s}`, p, stood(stand.hand[i], H).multiply(new THREE.Matrix4().makeTranslation(p))); put(`tip${f}${s}`, `finger${f}${s}`, r.clone().sub(p), stood(stand.hand[i], H).multiply(new THREE.Matrix4().makeTranslation(r)))
    })
  }
  return { stand, up, lo, thigh, calf, ankle, hipY: both((i) => stand.leg[i][1]), hipX, height, rest, placed, inverse: BONES.map((n) => placed[n]!.clone().invert()) }
}

/** New bones for one body, straight arms and legs. */
export function skeleton(f: Frame): Record<string, THREE.Bone> {
  const out: Record<string, THREE.Bone> = {}
  for (const n of BONES) { const b = new THREE.Bone(); b.name = n; b.position.copy(f.rest[n]!.at); out[n] = b }
  for (const n of BONES) { const p = f.rest[n]!.parent; if (p) out[p]!.add(out[n]!) }
  return out
}

// ---- Weights ----------------------------------------------------------------

/** The five big masses of a body, as distances. Whichever is closest pulls hardest on a point of the skin. */
export interface Masses { torso: Field; armL: Field; armR: Field; legL: Field; legR: Field }
export type Hold = 'body' | 'torso' | 'head' | 'hips' | 'chest' | 'legL' | 'legR' | 'armL' | 'armR' | 'handL' | 'handR' | 'kneeL' | 'kneeR' | 'padL' | 'padR' | 'sleeveL' | 'sleeveR' | 'trunk' | 'skirt' | 'column'
const pull = new Float32Array(BONES.length)

const near = (p: Vec3, q: Vec3): Field => { const r = rod(p, q, 0).f; return r }
/** Masses guessed from the joints alone, for models that were not made here. */
export function masses(f: Frame): Masses {
  const s = f.stand, k = f.height / 1.8, arm = (i: 0 | 1): Field => { const E = s.fore[i], H = s.hand[i], a = near(s.arm[i], E), l = Math.hypot(H[0] - E[0], H[1] - E[1], H[2] - E[2]) || 1, u = (0.17 * k) / l, b = near(E, [H[0] + (H[0] - E[0]) * u, H[1] + (H[1] - E[1]) * u, H[2] + (H[2] - E[2]) * u]); return (x, y, z) => Math.min(a(x, y, z), b(x, y, z)) - 0.052 * k }
  const leg = (i: 0 | 1): Field => { const a = near(s.leg[i], s.shin[i]), b = near(s.shin[i], s.foot[i]); return (x, y, z) => Math.min(a(x, y, z) - 0.085 * k, b(x, y, z) - 0.055 * k) }
  const w = Math.abs(s.arm[0][0]) * 0.86
  const trunk = tube([[0, s.hips[1] - 0.02 * k, s.hips[2], 0.155 * k, 0.11 * k], [0, s.spine[1], s.spine[2], 0.145 * k, 0.105 * k], [0, s.chest[1] + 0.12 * k, s.chest[2], w, 0.12 * k], [0, s.arm[0][1], s.arm[0][2], w * 0.9, 0.085 * k], [0, s.neck[1], s.neck[2], 0.07 * k, 0.07 * k], [0, f.height, s.head[2], 0.08 * k, 0.1 * k]]).f
  return { torso: trunk, armL: arm(0), armR: arm(1), legL: leg(0), legR: leg(1) }
}

/** Skin weights for points in the measured pose. */
export function weights(pos: ArrayLike<number>, f: Frame, hold: Hold | ((i: number) => Hold), mass: Masses): { index: Uint8Array; weight: Uint8Array } {
  const n = pos.length / 3, index = new Uint8Array(n * 4), weight = new Uint8Array(n * 4), s = f.stand, k = f.height / 1.8, m = new Float32Array(5), F = [mass.torso, mass.armL, mass.armR, mass.legL, mass.legR]
  const add = (b: string, w: number) => { if (w > 0) pull[BONE[b]!]! += w }
  const step = (v: number, at: number, wide: number) => smooth((v - at) / wide + 0.5)
  const column = (y: number, w: number) => {
    const a = step(y, s.spine[1], 0.13 * k), b = step(y, s.chest[1] + 0.02 * k, 0.15 * k), c = step(y, s.neck[1] + 0.005 * k, 0.07 * k), d = step(y, s.head[1], 0.06 * k)
    add('hips', w * (1 - a)); add('spine', w * a * (1 - b)); add('chest', w * a * b * (1 - c)); add('neck', w * a * b * c * (1 - d)); add('head', w * a * b * c * d)
  }
  /** Shares of a joint: before it, the half bone inside it, after it. */
  const bend = (v: number, wide: number): readonly [number, number, number] => { const u = clamp(v / wide, -1, 1), c = 1 - Math.abs(u); return u < 0 ? [1 - c, c, 0] : [0, c, 1 - c] }
  const dot = (p: Vec3, q: Vec3, x: number, y: number, z: number) => { const a = q[0] - p[0], b = q[1] - p[1], c = q[2] - p[2], l = Math.hypot(a, b, c); return ((x - q[0]) * a + (y - q[1]) * b + (z - q[2]) * c) / l }
  const arm = (i: 0 | 1, x: number, y: number, z: number, w: number) => {
    const S = i ? 'R' : 'L', [a, h, b] = bend(dot(s.arm[i], s.fore[i], x, y, z), 0.05 * k), e = dot(s.fore[i], s.hand[i], x, y, z), wr = step(e, 0.022 * k, 0.04 * k), t = clamp(1 + e / f.lo)
    add(`arm${S}`, w * a); add(`elbow${S}`, w * h); add(`fore${S}`, w * b * (1 - wr) * (1 - t)); add(`twist${S}`, w * b * (1 - wr) * t); add(`hand${S}`, w * b * wr)
  }
  const leg = (i: 0 | 1, x: number, y: number, z: number, w: number, wide = 0.065) => {
    const S = i ? 'R' : 'L', [a, h, b] = bend(dot(s.leg[i], s.shin[i], x, y, z) + wide - 0.065, wide * k), an = 1 - step(y, s.foot[i][1] + 0.01 * k, 0.07 * k), q = s.toes ?? 0.2, zz = (x - s.foot[i][0]) * Math.sin(i ? -q : q) + (z - s.foot[i][2]) * Math.cos(q), to = step(zz, 0.13 * k, 0.05 * k)
    add(`leg${S}`, w * a); add(`knee${S}`, w * h); add(`shin${S}`, w * b * (1 - an)); add(`foot${S}`, w * b * an * (1 - to)); add(`toe${S}`, w * b * an * to)
  }
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!, h = typeof hold === 'string' ? hold : hold(i)
    pull.fill(0)
    if (h === 'head' || h === 'hips' || h === 'chest' || h === 'handL' || h === 'handR' || h === 'kneeL' || h === 'kneeR') add(h, 1)
    else if (h === 'torso') column(Math.min(y, s.neck[1] - 0.02), 1)
    else if (h === 'column') column(y, 1)
    else if (h === 'padL' || h === 'padR') leg(h === 'padL' ? 0 : 1, x, y, z, 1, 0.11)
    else if (h === 'legL' || h === 'legR') leg(h === 'legL' ? 0 : 1, x, y, z, 1)
    else if (h === 'armL' || h === 'armR') arm(h === 'armL' ? 0 : 1, x, y, z, 1)
    else if ((h === 'sleeveL' || h === 'sleeveR') && y < s.arm[0][1] - 0.13 * k) arm(h === 'sleeveL' ? 0 : 1, x, y, z, 1)
    else if (h === 'skirt') { const low = clamp((s.leg[0][1] + 0.06 - y) / (0.3 * k)), L = smooth(x / (0.2 * k) + 0.5); column(Math.max(y, s.hips[1]), 1 - low * 0.75); add('hipL', low * 0.35 * L); add('hipR', low * 0.35 * (1 - L)); add('legL', low * 0.4 * L); add('legR', low * 0.4 * (1 - L)) } else {
      let best = 9, sum = 0
      // A sleeve that is its own piece lets go of the chest below the armpit, and the chest of the sleeve.
      const free = h === 'trunk' || h === 'sleeveL' || h === 'sleeveR' ? smooth((y - s.arm[0][1] + 0.13 * k) / (0.09 * k)) : 1
      // The cloth beside the neck stays with the collar.
      const beside = h === 'trunk' ? smooth((Math.abs(x) - s.arm[0][0] * 0.42) / (s.arm[0][0] * 0.42)) : 1
      for (let j = 0; j < 5; j++) { m[j] = F[j]!(x, y, z); best = Math.min(best, m[j]!) }
      // Above the hip joint nothing belongs to a leg alone, and a leg never moves the other side.
      // Below the armpit arm and trunk only touch, so they share next to nothing.
      const apart = (0.062 - 0.042 * smooth((s.arm[0][1] - 0.2 * k - y) / (0.08 * k))) * k, arms = Math.min(m[1]!, m[2]!) - best < apart
      for (let j = 0; j < 5; j++) { let w = clamp(1 - (m[j]! - best) / (arms ? apart : 0.062 * k)); if (j > 2) w *= 1 - step(y, s.leg[j - 3]![1] + 0.03 * k, 0.16 * k); if (j === 3) w *= smooth(x / (0.05 * k) + 0.6); if (j === 4) w *= smooth(-x / (0.05 * k) + 0.6); m[j] = w * w * (h === 'trunk' && (j === 1 || j === 2) ? free * beside : (h === 'sleeveL' || h === 'sleeveR') && j !== (h === 'sleeveL' ? 1 : 2) ? free * (j ? 0 : 1) : 1); sum += m[j]! }
      if (!sum) { m[h === 'sleeveL' ? 1 : h === 'sleeveR' ? 2 : 0] = 1; sum = 1 }
      const T = m[0]! / sum
      let trunk = T
      for (const j of [0, 1] as const) {
        const S = j ? 'R' : 'L', a = m[1 + j]! / sum, l = m[3 + j]! / sum
        // Half of the way between chest and arm belongs to the bone that turns half as far.
        if (a > 0) { const q = a / (a + T), half = 1 - Math.abs(2 * q - 1), all = a + T; add(`shoulder${S}`, half * all); arm(j, x, y, z, Math.max(0, 2 * q - 1) * all); trunk -= T - Math.max(0, 1 - 2 * q) * all }
        if (l > 0) { const q = l / (l + T), half = 1 - Math.abs(2 * q - 1), all = l + T; add(`hip${S}`, half * all); leg(j, x, y, z, Math.max(0, 2 * q - 1) * all); trunk -= T - Math.max(0, 1 - 2 * q) * all }
      }
      if (trunk > 0) column(y, trunk)
    }
    // The four strongest, as bytes that add up to 255.
    let total = 0
    const o = i * 4
    for (let q = 0; q < 4; q++) { let b = 0, w = 0; for (let j = 0; j < pull.length; j++) if (pull[j]! > w) { w = pull[j]!; b = j } pull[b] = 0; index[o + q] = b; four[q] = w; total += w }
    let left = 255
    for (let q = 3; q > 0; q--) { const w = Math.round((four[q]! / total) * 255); weight[o + q] = w; left -= w }
    weight[o] = left
  }
  return { index, weight }
}
const four = [0, 0, 0, 0]

// ---- Hand -------------------------------------------------------------------

/** A left hand with five fingers in its own space. glove adds thickness. Returns the skin and its bone per point. */
export function* hand(cell: number, glove: number): Slices<Hand> {
  const key = `${cell} ${glove}`, known = hands.get(key)
  if (known) return known
  const s = new Shape(), g = glove
  s.join(tube([[0, 0.08, 0, 0.0215 + g, 0.0275 + g], [0, 0.045, 0, 0.0195 + g, 0.029 + g], [0, 0, 0, 0.018 + g, 0.031 + g], [-0.001, -0.03, 0, 0.0165 + g, 0.036 + g, 0.041 + g], [0, -0.06, 0, 0.0145 + g, 0.042 + g, 0.0465 + g, 0.3], [-0.001, -0.088, -0.001, 0.0115 + g, 0.043 + g, 0.047 + g, 0.4], [-0.002, -0.1, -0.001, 0.007 + g, 0.04 + g, 0.043 + g, 0.5]]), 0, 0.008)
  // The ball of the thumb and the heel of the hand.
  s.join(egg([-0.01, -0.042, 0.027], [0.0165 + g, 0.036 + g, 0.018 + g], [-0.45, 0, 0]), 0, 0.014).join(egg([-0.009, -0.045, -0.026], [0.0125 + g, 0.034 + g, 0.016 + g]), 0, 0.014)
  FINGERS.forEach(([a, b, c], i) => {
    const r = [0.0108, 0.0101, 0.0108, 0.0101, 0.009][i]! + g * 0.8, root: Vec3 = i ? [a[0], a[1] + 0.016, a[2] * 0.96] : a
    s.join(rod(root, b, r * 1.06, r), 0, i ? 0.006 : 0.014).join(rod(b, c, r, r * 0.86), 0, 0.003).join(egg(b, [r * 1.06, r * 1.0, r * 1.05]), 0, 0.004)
  })
  const skin = yield* s.skinning(cell)
  const index = (side: 0 | 1) => {
    const n = skin.look.length, out = { index: new Uint8Array(n * 4), weight: new Uint8Array(n * 4) }, S = side ? 'R' : 'L'
    for (let i = 0; i < n; i++) {
      const x = skin.pos[i * 3]!, y = skin.pos[i * 3 + 1]!, z = skin.pos[i * 3 + 2]!
      let best = 9, f = 0
      FINGERS.forEach(([a, b, c], j) => { const d = Math.min(near(a, b)(x, y, z), near(b, c)(x, y, z)); if (d < best) { best = d; f = j } })
      const [a, b, c] = FINGERS[f]!, go = (p: Vec3, q: Vec3, r: Vec3) => { const u = q[0] - p[0], v = q[1] - p[1], w = q[2] - p[2], l = Math.hypot(u, v, w); return ((x - r[0]) * u + (y - r[1]) * v + (z - r[2]) * w) / l }
      const one = smooth(go(a, b, a) / (f ? 0.02 : 0.034) + 0.5) * (best < 0.026 ? 1 : 0), two = smooth(go(b, c, b) / 0.012 + 0.5), W = [1 - one, one * (1 - two), one * two]
      ;[BONE[`hand${S}`]!, BONE[`finger${f}${S}`]!, BONE[`tip${f}${S}`]!].forEach((bone, q) => { out.index[i * 4 + q] = bone; out.weight[i * 4 + q] = Math.round(W[q]! * 255) })
      // The wrist bends over a few centimetres and its cuff stays with the forearm.
      const back = f && best < 0.012 ? 0 : smooth((y + 0.006) / 0.05); for (let q = 0; q < 3; q++) out.weight[i * 4 + q] = Math.round(out.weight[i * 4 + q]! * (1 - back))
      out.index[i * 4 + 3] = BONE[`fore${S}`]!; out.weight[i * 4 + 3] = Math.round(back * 255)
      out.weight[i * 4 + (back > 0.5 ? 3 : 0)]! += 255 - out.weight[i * 4]! - out.weight[i * 4 + 1]! - out.weight[i * 4 + 2]! - out.weight[i * 4 + 3]!
    }
    return out
  }
  const made = { skin, index }
  hands.set(key, made)
  return made
}
interface Hand { skin: Skin; index: (side: 0 | 1) => { index: Uint8Array; weight: Uint8Array } }
const hands = new Map<string, Hand>()

// ---- Models from outside ----------------------------------------------------

export interface SkinOptions {
  /** Where the joints are, if you know better than the guess from the outline. */
  joints?: Partial<Stand>
  /** Metres it should stand tall. Default: its own height. */
  height?: number
  /** Turn it so that it faces +Z. */
  turn?: number
}
/** Measures a standing model: heights of joints from its size, arms and legs from slices through it. */
export function measure(pos: ArrayLike<number>, height: number): Stand {
  const k = height / 1.8, n = pos.length / 3
  const slice = (y: number, side: number, from: number, to: number): Vec3 | null => {
    let x0 = 9, x1 = -9, z0 = 9, z1 = -9
    for (let i = 0; i < n; i++) { const p = pos[i * 3]! * side; if (Math.abs(pos[i * 3 + 1]! - y) < 0.022 * k && p >= from && p <= to) { x0 = Math.min(x0, p); x1 = Math.max(x1, p); z0 = Math.min(z0, pos[i * 3 + 2]!); z1 = Math.max(z1, pos[i * 3 + 2]!) } }
    return x1 < x0 ? null : [side * (x0 + x1) / 2, y, (z0 + z1) / 2]
  }
  /** The widest gap between trunk and arm at this height. */
  const gap = (y: number, side: number) => { const xs: number[] = []; for (let i = 0; i < n; i++) if (Math.abs(pos[i * 3 + 1]! - y) < 0.016 * k && pos[i * 3]! * side > 0.09 * k) xs.push(pos[i * 3]! * side); xs.sort((a, b) => a - b); let best = 0, at = 0; for (let i = 1; i < xs.length; i++) if (xs[i]! - xs[i - 1]! > best) { best = xs[i]! - xs[i - 1]!; at = (xs[i]! + xs[i - 1]!) / 2 } return best > 0.018 * k ? at : null }
  const mid = (y: number): Vec3 => slice(y, 1, -0.12 * k, 0.12 * k) ?? [0, y, 0]
  const arm: Vec3[] = [], fore: Vec3[] = [], hnd: Vec3[] = [], leg: Vec3[] = [], shin: Vec3[] = [], foot: Vec3[] = []
  for (const s of [1, -1]) {
    // Follow the arm down from the armpit for as long as it is separate from the trunk.
    const line: Vec3[] = []
    for (let y = 1.4 * k; y > 0.62 * k; y -= 0.02 * k) { const g = gap(y, s); if (g === null) { if (line.length > 6) break; continue } const c = slice(y, s, g, 2), last = line[line.length - 1]; if (c && last && (c[0] - last[0]) * s < -0.003 * k) { if (line.length > 6) break; line.length = 0 } if (c) line.push(c) }
    let S: Vec3 = [s * 0.175 * k, 1.46 * k, mid(1.4 * k)[2] - 0.01]
    if (line.length > 6) {
      const a = line[0]!, b = line[Math.min(line.length - 1, 8)]!, t = (S[1] - a[1]) / (b[1] - a[1] || -1); S = [clamp((a[0] + (b[0] - a[0]) * t) * s, 0.14 * k, 0.21 * k) * s, S[1], a[2] * 0.5 + S[2] * 0.5]
      const at = (d: number): Vec3 => { let p = S, left = d; for (const q of line) { const l = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); if (l >= left) { const u = left / l; return [lerp(p[0], q[0], u), lerp(p[1], q[1], u), lerp(p[2], q[2], u)] } left -= l; p = q } const z = line[line.length - 1]!, y = line[Math.max(0, line.length - 10)]!, l = Math.hypot(z[0] - y[0], z[1] - y[1]) || 1; const out = Math.min((z[0] - y[0]) * s / l, 0.75 * (z[0] - S[0]) * s / (Math.hypot(z[0] - S[0], z[1] - S[1]) || 1)), down = Math.sqrt(1 - out * out); return [z[0] + s * out * left, z[1] - down * left, z[2] + 0.12 * left] }
      arm.push(S); fore.push(at(0.29 * k)); hnd.push(at(0.55 * k))
    } else { arm.push(S); fore.push([S[0] + s * 0.11 * k, S[1] - 0.27 * k, S[2]]); hnd.push([S[0] + s * 0.18 * k, S[1] - 0.52 * k, S[2] + 0.02 * k]) }
    const low = slice(0.5 * k, s, 0.01, 0.4 * k) ?? [s * 0.12 * k, 0.5 * k, 0], an = slice(0.12 * k, s, 0.01, 0.4 * k) ?? low
    leg.push([s * Math.max(0.085 * k, Math.abs(low[0]) * 0.72), 0.93 * k, mid(0.95 * k)[2]]); shin.push([low[0], 0.505 * k, low[2] + 0.004]); foot.push([an[0], 0.085 * k, an[2] - 0.01])
  }
  const m = (y: number, f = 1): Vec3 => [0, y * k, mid(y * k)[2] * f], two = (a: Vec3[]) => a as [Vec3, Vec3]
  return { hips: m(0.96), spine: m(1.07), chest: m(1.2), neck: m(1.5), head: [0, 1.585 * k, mid(1.6 * k)[2]], arm: two(arm), fore: two(fore), hand: two(hnd), leg: two(leg), shin: two(shin), foot: two(foot), toes: 0.12 }
}

/** Evens out weights over connected points, so guessed borders do not show as creases. */
export function relax(w: { index: Uint8Array; weight: Uint8Array }, pos: ArrayLike<number>, index: ArrayLike<number>, rounds: number) {
  const n = pos.length / 3, B = BONES.length, ids = new Int32Array(n), seen = new Map<string, number>()
  let m = 0
  for (let i = 0; i < n; i++) { const key = `${Math.round(pos[i * 3]! * 4000)},${Math.round(pos[i * 3 + 1]! * 4000)},${Math.round(pos[i * 3 + 2]! * 4000)}`; let j = seen.get(key); if (j === undefined) { j = m++; seen.set(key, j) } ids[i] = j }
  let a = new Float32Array(m * B), b = new Float32Array(m * B)
  for (let i = 0; i < n; i++) for (let q = 0; q < 4; q++) a[ids[i]! * B + w.index[i * 4 + q]!] = Math.max(a[ids[i]! * B + w.index[i * 4 + q]!]!, w.weight[i * 4 + q]! / 255)
  for (let r = 0; r < rounds; r++) {
    b.set(a); const count = new Float32Array(m).fill(1)
    for (let t = 0; t < index.length; t += 3) for (let e = 0; e < 3; e++) { const p = ids[index[t + e]!]!, q = ids[index[t + ((e + 1) % 3)]!]!; if (p === q) continue; for (let j = 0; j < B; j++) { b[p * B + j]! += a[q * B + j]!; b[q * B + j]! += a[p * B + j]! } count[p]!++; count[q]!++ }
    for (let i = 0; i < m; i++) for (let j = 0; j < B; j++) b[i * B + j]! /= count[i]!
    ;[a, b] = [b, a]
  }
  for (let i = 0; i < n; i++) {
    const o = ids[i]! * B; let total = 0
    for (let q = 0; q < 4; q++) { let k = 0, v = 0; for (let j = 0; j < B; j++) if (a[o + j]! > v && !(q > 0 && w.index[i * 4] === j) && !(q > 1 && w.index[i * 4 + 1] === j) && !(q > 2 && w.index[i * 4 + 2] === j)) { v = a[o + j]!; k = j } w.index[i * 4 + q] = k; four[q] = v; total += v }
    let left = 255
    for (let q = 3; q > 0; q--) { const v = Math.round((four[q]! / (total || 1)) * 255); w.weight[i * 4 + q] = v; left -= v }
    w.weight[i * 4] = left
  }
  return w
}
