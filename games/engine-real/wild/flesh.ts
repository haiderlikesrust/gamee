import type { RawBeast } from './coat'
import type { Pose } from './types'

// The skin over moving joints. Bones alone tear it: a hollow opens at the elbow, a flap hangs at the groin, the seat
// becomes a point. So the skin of a near animal is bent on the coarse cage first, smoothed there until it lies like a
// sheet, and gets its muscles back from the stand (delta mush, Mancewicz et al. 2014). The graphics card is told only
// how far every point has to move beside its bones. Below the knees, on the head and the hoofs the bones alone are right.
//
//   const flesh = new Flesh(raw)               once a kind
//   const own = flesh.own(); own.run(pose, breath)   once a picture and animal; own.data goes into the texture of the coat

/** Rounds of smoothing: about 14 cm far on this cage. */
const ROUNDS = 30, SOFT = 0.62, EVEN = 6, MANY = 8
export const WIDE = 128
/** Metres and turn in one step of the numbers for the graphics card. */
export const FINE = 0.5 / 32767, BENT = 2 / 32767
const PINNED = /^(head|jaw|ear|eye|lid|pastern|hoof|tail2|tail3)/, HALF = /^cannon/

export class Flesh {
  /** Coarse points: how many, which point of the body each one is, its place in the stand. */
  readonly n: number; readonly of: Int32Array; readonly p: Float32Array; readonly at: { name: string; at: readonly number[] }[]
  readonly start: Int32Array; readonly next: Int32Array; readonly hold: Float32Array; readonly bone: Uint8Array; readonly weight: Float32Array
  /** Softer weights, eight bones a point: only the sheet is bent with them. */ readonly bone8: Uint8Array; readonly weight8: Float32Array
  readonly tris: Int32Array; readonly delta: Float32Array; readonly ribs: Float32Array; readonly gut: Float32Array; /** Upright all of it sinks: belly, hips and thighs, and the shoulders. */ readonly pear: Float32Array; readonly broad: Float32Array
  /** Every point of the body as a mix of coarse ones. */
  readonly rows: Int32Array; readonly mixAt: Int32Array; readonly mix: Float32Array; readonly points: number
  readonly high: number
  /** The points that can move: place, what they stand out of the mix, bones, how much; twin: point of the body, place in this list. */
  readonly many: number; readonly twin: Int32Array; readonly fp: Float32Array; readonly fr: Float32Array; readonly fb: Uint8Array; readonly fw: Float32Array; readonly fh: Float32Array; readonly fn: Float32Array; readonly fo: Float32Array
  /** Points and twins that the lighter body and its hair stand on: they come first in the lists. */ readonly some: number; readonly someTwins: number = 0
  /** light: the points that the lighter body uses. */
  constructor(r: RawBeast, light?: readonly ArrayLike<number>[]) {
    const N = (this.points = r.p.length / 3), first = new Map<string, number>(), same = new Int32Array(N); this.at = r.bones as never; this.high = Math.ceil(N / WIDE)
    for (let i = 0; i < N; i++) { const k = `${Math.round(r.p[i * 3]! * 5000)},${Math.round(r.p[i * 3 + 1]! * 5000)},${Math.round(r.p[i * 3 + 2]! * 5000)}`, f = first.get(k); if (f === undefined) { first.set(k, i); same[i] = i } else same[i] = f }
    const id = new Map<number, number>(), of: number[] = [], tri: number[] = []; for (let i = 0; i < r.shell.length; i++) { const v = same[r.shell[i]!]!; let c = id.get(v); if (c === undefined) { id.set(v, (c = of.length)); of.push(v) } tri.push(c) }
    const n = (this.n = of.length); this.of = Int32Array.from(of); this.tris = Int32Array.from(tri); this.p = new Float32Array(n * 3); this.bone = new Uint8Array(n * 4); this.weight = new Float32Array(n * 4); this.hold = new Float32Array(n); this.ribs = new Float32Array(n); this.gut = new Float32Array(n); this.pear = new Float32Array(n); this.broad = new Float32Array(n)
    const near: Set<number>[] = Array.from({ length: n }, () => new Set()); for (let i = 0; i < tri.length; i += 3) for (let e = 0; e < 3; e++) { const a = tri[i + e]!, b = tri[i + (e + 1) % 3]!; near[a]!.add(b); near[b]!.add(a) }
    // Points at an open rim (nose, hoof, eye) have to stay on their bones.
    const edges = new Map<string, number>(); for (let i = 0; i < tri.length; i += 3) for (let e = 0; e < 3; e++) { const a = tri[i + e]!, b = tri[i + (e + 1) % 3]!, k = a < b ? `${a},${b}` : `${b},${a}`; edges.set(k, (edges.get(k) ?? 0) + 1) } const rim = new Set<number>(); for (const [k, c] of edges) if (c < 2) for (const v of k.split(',')) rim.add(+v)
    for (let c = 0; c < n; c++) {
      const v = of[c]!; for (let k = 0; k < 3; k++) this.p[c * 3 + k] = r.p[v * 3 + k]!; let free = 1
      for (let k = 0; k < 4; k++) { const w = r.weight[v * 4 + k]! / 255, name = r.bones[r.bone[v * 4 + k]!]!.name; this.bone[c * 4 + k] = r.bone[v * 4 + k]!; this.weight[c * 4 + k] = w; if (PINNED.test(name)) free -= w * 1.15; else if (HALF.test(name)) free -= w * 0.75 }
      this.hold[c] = rim.has(c) ? 0 : Math.max(0, free); const y = this.p[c * 3 + 1]!, z = this.p[c * 3 + 2]!; this.ribs[c] = bell((z + 0.10) / 0.34) * bell((y - 0.92) / 0.26); this.gut[c] = bell((z + 0.14) / 0.44) * Math.min(1, Math.max(0, (0.98 - y) / 0.22)); this.pear[c] = bell((z + 0.42) / 0.78) * Math.min(1, Math.max(0, (y - 0.5) / 0.3)); this.broad[c] = bell((z - 0.42) / 0.4) * Math.min(1, Math.max(0, (y - 0.75) / 0.3)) }
    for (let q = 0; q < 2; q++) { const h = this.hold.slice(); for (let c = 0; c < n; c++) if (!rim.has(c)) { let s = 0; for (const j of near[c]!) s += h[j]!; this.hold[c] = 0.5 * h[c]! + 0.5 * s / near[c]!.size } }
    const start = [0], next: number[] = []; for (const s of near) { next.push(...s); start.push(next.length) } this.start = Int32Array.from(start); this.next = Int32Array.from(next)
    let W = Array.from({ length: n }, (_, c) => new Map<number, number>([0, 1, 2, 3].filter((k) => this.weight[c * 4 + k]! > 0).map((k) => [this.bone[c * 4 + k]!, this.weight[c * 4 + k]!])))
    for (let q = 0; q < EVEN; q++) W = W.map((w, c) => { const h = this.hold[c]! * 0.6, m = new Map<number, number>(); if (h < 0.02) return w; for (const [b, v] of w) m.set(b, v * (1 - h)); for (const j of near[c]!) for (const [b, v] of W[j]!) m.set(b, (m.get(b) ?? 0) + v * h / near[c]!.size); return m })
    this.bone8 = new Uint8Array(n * MANY); this.weight8 = new Float32Array(n * MANY); W.forEach((w, c) => { const l = [...w].sort((a, b) => b[1] - a[1]).slice(0, MANY), t = l.reduce((a, b) => a + b[1], 0); l.forEach(([b, v], k) => { this.bone8[c * MANY + k] = b; this.weight8[c * MANY + k] = v / t }) })
    const free = (this.free = Int32Array.from({ length: n }, (_, c) => c).filter((c) => this.hold[c]! > 0)), ring: number[] = [], ringAt = [0]; this.toward = new Float64Array(free.length); this.stay = new Float64Array(free.length); free.forEach((c, i) => { const l = [...near[c]!], h = this.hold[c]! * SOFT; ring.push(...l); ringAt.push(ring.length); this.toward[i] = h / l.length; this.stay[i] = 1 - h }); this.ring = Int32Array.from(ring); this.ringAt = Int32Array.from(ringAt)
    // What smoothing takes away in the stand is given back in every pose.
    const s = this.p.slice(), t = new Float32Array(n * 3); this.smooth(s, t); this.delta = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) this.delta[i] = this.p[i]! - s[i]!
    this.rest = s; this.wide = new Float32Array(n); this.spread(s, this.wide); this.restN = new Float32Array(n * 3); this.normals(s, this.restN); this.restP = new Float32Array(n * 3); this.normals(this.p, this.restP)
    // Finer points lie between the coarse ones: each takes the mean of the neighbours that are already known.
    const T = r.levels[0]!, fine: Set<number>[] = Array.from({ length: N }, () => new Set()); for (let i = 0; i < T.length; i += 3) for (let e = 0; e < 3; e++) { const a = same[T[i + e]!]!, b = same[T[i + (e + 1) % 3]!]!; if (a !== b) { fine[a]!.add(b); fine[b]!.add(a) } }
    let known = new Map<number, Map<number, number>>(); for (let c = 0; c < n; c++) known.set(of[c]!, new Map([[c, 1]]))
    for (let q = 0; q < 6; q++) { const add = new Map<number, Map<number, number>>(); for (let i = 0; i < N; i++) { if (same[i] !== i || known.has(i)) continue; const l = [...fine[i]!].filter((j) => known.has(j)); if (l.length < 2 && q < 4) continue; if (!l.length) continue; const m = new Map<number, number>(); let sum = 0; for (const j of l) { const w = 1 / Math.max(1e-3, Math.hypot(r.p[i * 3]! - r.p[j * 3]!, r.p[i * 3 + 1]! - r.p[j * 3 + 1]!, r.p[i * 3 + 2]! - r.p[j * 3 + 2]!)); sum += w; for (const [c, k] of known.get(j)!) m.set(c, (m.get(c) ?? 0) + k * w) } for (const [c, k] of m) m.set(c, k / sum); add.set(i, m) } for (const [i, m] of add) known.set(i, m) }
    for (let q = 0; q < 2; q++) { const old = known; known = new Map(); for (const [i, m] of old) { const l = [...fine[i]!].filter((j) => old.has(j)); if (!l.length) { known.set(i, m); continue } const o = new Map<number, number>(); for (const [c, w] of m) o.set(c, w * 0.5); for (const j of l) for (const [c, w] of old.get(j)!) o.set(c, (o.get(c) ?? 0) + w * 0.5 / l.length); known.set(i, o) } }
    const at = [0], who: number[] = [], much: number[] = [], list: number[] = [], place = new Map<number, number>()
    const used = new Uint8Array(N).fill(light ? 0 : 1); for (const l of light ?? []) for (let i = 0; i < l.length; i++) used[same[Math.round(l[i]!)]!] = 1
    let some = 0; for (const now of [1, 0]) { for (let i = 0; i < N; i++) { if (same[i] !== i || used[i] !== now) continue; const m = known.get(i); if (!m) continue; const l = [...m].sort((a, b) => b[1] - a[1]).slice(0, 9), w = l.reduce((a, b) => a + b[1], 0); if (!l.some(([c]) => this.hold[c]! > 0)) continue; for (const [c, k] of l) { who.push(c); much.push(k / w) } place.set(i, list.length); list.push(i); at.push(who.length) } if (now) some = list.length } this.some = some
    this.mixAt = Int32Array.from(at); this.rows = Int32Array.from(who); this.mix = Float32Array.from(much); this.many = list.length
    const twin: number[] = []; for (const first of [true, false]) { for (let i = 0; i < N; i++) { const k = place.get(same[i]!); if (k !== undefined && k < some === first) twin.push(i, k) } if (first) this.someTwins = twin.length } this.twin = Int32Array.from(twin)
    this.fp = new Float32Array(this.many * 3); this.fr = new Float32Array(this.many * 3); this.fb = new Uint8Array(this.many * 4); this.fw = new Float32Array(this.many * 4); this.fh = new Float32Array(this.many); this.fn = new Float32Array(this.many * 3); this.fo = new Float32Array(this.many * 3)
    list.forEach((v, i) => { for (let k = 0; k < 4; k++) { this.fb[i * 4 + k] = r.bone[v * 4 + k]!; this.fw[i * 4 + k] = r.weight[v * 4 + k]! / 255 } for (let d = 0; d < 3; d++) { let x = 0, h = 0, o = 0; for (let k = at[i]!; k < at[i + 1]!; k++) { o += this.restP[who[k]! * 3 + d]! * much[k]!; x += this.p[who[k]! * 3 + d]! * much[k]!; h += this.hold[who[k]!]! * much[k]! } this.fp[i * 3 + d] = r.p[v * 3 + d]!; this.fr[i * 3 + d] = r.p[v * 3 + d]! - x; this.fn[i * 3 + d] = r.n[v * 3 + d]!; this.fo[i * 3 + d] = r.n[v * 3 + d]! - o; this.fh[i] = Math.min(1, h * 3) } })
  }
  /** Mean length of the edges at a point. */
  spread(p: Float32Array, out: Float32Array) { const { start, next } = this; for (let c = 0; c < this.n; c++) { let l = 0; const i = start[c]!, e = start[c + 1]!; for (let k = i; k < e; k++) { const a = c * 3, b = next[k]! * 3, x = p[a]! - p[b]!, y = p[a + 1]! - p[b + 1]!, z = p[a + 2]! - p[b + 2]!; l += Math.sqrt(x * x + y * y + z * z) } out[c] = l / (e - i) } }
  /** The coarse points that are not pinned to their bones. */ readonly free: Int32Array; /** Their neighbours one after the other, and how much of the mean of those and of itself a point takes. */ readonly ring: Int32Array; readonly ringAt: Int32Array; readonly toward: Float64Array; readonly stay: Float64Array
  readonly wide: Float32Array; readonly rest: Float32Array; readonly restN: Float32Array; readonly restP: Float32Array
  /** Evens a sheet of points. Both lists are used, the result is in the first. */
  smooth(a: Float32Array, b: Float32Array, rounds = ROUNDS, n = 3) {
    const free = this.free
    // Points that stay on their bones are the same in both lists; only the others are visited.
      b.set(a); const F = free.length, { ring, ringAt, toward, stay } = this
      for (let q = 0; q < rounds; q++) { const from = q % 2 ? b : a, to = q % 2 ? a : b
        if (n === 3) for (let r = 0; r < F; r++) { const o = free[r]! * 3, e = ringAt[r + 1]!, m = toward[r]!, l = stay[r]!; let x = 0, y = 0, z = 0; for (let k = ringAt[r]!; k < e; k++) { const j = ring[k]! * 3; x += from[j]!; y += from[j + 1]!; z += from[j + 2]! } to[o] = from[o]! * l + x * m; to[o + 1] = from[o + 1]! * l + y * m; to[o + 2] = from[o + 2]! * l + z * m }
        else for (let r = 0; r < F; r++) { const o = free[r]! * 4, e = ringAt[r + 1]!, m = toward[r]!, l = stay[r]!; let x = 0, y = 0, z = 0, w = 0; for (let k = ringAt[r]!; k < e; k++) { const j = ring[k]! * 4; x += from[j]!; y += from[j + 1]!; z += from[j + 2]!; w += from[j + 3]! } to[o] = from[o]! * l + x * m; to[o + 1] = from[o + 1]! * l + y * m; to[o + 2] = from[o + 2]! * l + z * m; to[o + 3] = from[o + 3]! * l + w * m }
      }
      if (rounds % 2) a.set(b)
  }
  normals(p: Float32Array, out: Float32Array) {
    out.fill(0); const t = this.tris
    for (let i = 0; i < t.length; i += 3) { const a = t[i]! * 3, b = t[i + 1]! * 3, c = t[i + 2]! * 3, ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!, x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const o of [a, b, c]) { out[o]! += x; out[o + 1]! += y; out[o + 2]! += z } }
    for (let i = 0; i < out.length; i += 3) { const l = 1 / (Math.sqrt(out[i]! * out[i]! + out[i + 1]! * out[i + 1]! + out[i + 2]! * out[i + 2]!) || 1); out[i]! *= l; out[i + 1]! *= l; out[i + 2]! *= l }
  }
  own() { return new Sheet(this) }
}
const bell = (x: number) => { const a = Math.max(0, 1 - x * x); return a * a }

/** The skin of one animal. */
export class Sheet {
  /** For every point of the body: metres / FINE it has to move, then the change of its normal / BENT. Rows of WIDE points. */
  readonly data: Int16Array; private readonly q: Float32Array; private readonly s: Float32Array; private readonly t: Float32Array; private readonly turn: Float32Array; private readonly t4: Float32Array; private readonly m: Float32Array; private readonly n0: Float32Array; private readonly n1: Float32Array; private readonly fine: Float32Array; private readonly own: Float32Array; private readonly off: Int16Array; private readonly d: Float32Array
  private readonly wide: Float32Array
  constructor(private readonly f: Flesh) { const n = f.n; this.wide = new Float32Array(n); this.data = new Int16Array(WIDE * f.high * 2 * 4); this.q = new Float32Array(n * 3); this.s = new Float32Array(n * 3); this.t = new Float32Array(n * 3); this.turn = new Float32Array(n * 4); this.t4 = new Float32Array(n * 4); this.m = new Float32Array(n * 3); this.n0 = new Float32Array(n * 3); this.n1 = new Float32Array(n * 3); this.fine = new Float32Array(f.many * 3); this.own = new Float32Array(f.many * 4); this.off = new Int16Array(f.many * 6); this.d = new Float32Array(88 * 4) }
  private bend(P: Float32Array, n: number, bone: Uint8Array, weight: Float32Array, many: number, q: Float32Array, turn: Float32Array | null) {
    const D = this.d
    for (let c = 0; c < n; c++) {
      let x = 0, y = 0, z = 0, w = 0, a = 0, b = 0, e = 0, g = 0; const o0 = bone[c * many]! * 8
      for (let k = 0; k < many; k++) { let v = weight[c * many + k]!; if (!v) break; const o = bone[c * many + k]! * 8; if (D[o0]! * D[o]! + D[o0 + 1]! * D[o + 1]! + D[o0 + 2]! * D[o + 2]! + D[o0 + 3]! * D[o + 3]! < 0) v = -v; x += D[o]! * v; y += D[o + 1]! * v; z += D[o + 2]! * v; w += D[o + 3]! * v; a += D[o + 4]! * v; b += D[o + 5]! * v; e += D[o + 6]! * v; g += D[o + 7]! * v }
      const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w), i = c * 3; x *= l; y *= l; z *= l; w *= l; a *= l; b *= l; e *= l; g *= l; const px = P[i]!, py = P[i + 1]!, pz = P[i + 2]!, tx = 2 * (y * pz - z * py), ty = 2 * (z * px - x * pz), tz = 2 * (x * py - y * px)
      q[i] = px + w * tx + y * tz - z * ty + 2 * (w * a - g * x + y * e - z * b); q[i + 1] = py + w * ty + z * tx - x * tz + 2 * (w * b - g * y + z * a - x * e); q[i + 2] = pz + w * tz + x * ty - y * tx + 2 * (w * e - g * z + x * b - y * a)
      // Turns are mixed too, so all have to lie on the same half.
      if (turn) { const u = c * 4, h = w < 0 ? -1 : 1; turn[u] = x * h; turn[u + 1] = y * h; turn[u + 2] = z * h; turn[u + 3] = w * h }
    }
  }
  private last: Float32Array | null = null; private lastDeep = 0; private lastTuck = 0; private whole = false
  /** Nothing moved by more than a millimetre since the last time. */
  private same(B: ArrayLike<number>, deep: number, tuck: number, all: boolean, sunk: number) {
    if (sunk) { this.last = null; return false }
    const l = this.last, n = this.f.at.length * 7; if (l && (this.whole || !all) && Math.abs(deep - this.lastDeep) < 8e-4 && Math.abs(tuck - this.lastTuck) < 8e-4) { let i = 0; while (i < n && Math.abs(B[i]! - l[i]!) < 8e-4) i++; if (i === n) return true }
    const to = (this.last ??= new Float32Array(n)); for (let i = 0; i < n; i++) to[i] = B[i]!; this.lastDeep = deep; this.lastTuck = tuck; this.whole = all; return false
  }
  /** deep: how far the flanks go out with the breath, metres. tuck: how far the belly is drawn in while it runs. all: false for the lighter body. sunk: how far it is upright, and all that is loose hangs down. False when nothing has changed. */
  run(pose: Pose, deep = 0, tuck = 0, all = true, sunk = 0, shake = 0) {
    const { f, q, s, t, turn, t4, m, n0, n1, d: D, data } = this, B = pose.bones, N = f.n, bones = f.at, many = all ? f.many : f.some; if (this.same(B, deep, tuck, all, sunk)) return false
    for (let i = 0; i < bones.length; i++) { const a = i * 7, r = bones[i]!.at, x = B[a]!, y = B[a + 1]!, z = B[a + 2]!, w = B[a + 3]!, px = -r[0]!, py = -r[1]!, pz = -r[2]!, tx = 2 * (y * pz - z * py), ty = 2 * (z * px - x * pz), tz = 2 * (x * py - y * px), vx = (px + w * tx + y * tz - z * ty + B[a + 4]!) / 2, vy = (py + w * ty + z * tx - x * tz + B[a + 5]!) / 2, vz = (pz + w * tz + x * ty - y * tx + B[a + 6]!) / 2, o = i * 8; D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = w; D[o + 4] = vx * w + vy * z - vz * y; D[o + 5] = vy * w + vz * x - vx * z; D[o + 6] = vz * w + vx * y - vy * x; D[o + 7] = -(vx * x + vy * y + vz * z) }
    // Once like the shader of the coat, once with the softer weights.
    this.bend(f.p, f.n, f.bone, f.weight, 4, q, null); this.bend(f.p, f.n, f.bone8, f.weight8, MANY, s, turn); f.smooth(s, t); f.smooth(turn, t4, 6, 4); f.normals(s, n0); f.spread(s, this.wide)
    for (let c = 0; c < N; c++) {
      const i = c * 3, u = c * 4, h = f.hold[c]!; if (h === 0) { m[i] = q[i]!; m[i + 1] = q[i + 1]!; m[i + 2] = q[i + 2]!; continue }
      let x = turn[u]!, y = turn[u + 1]!, z = turn[u + 2]!, w = turn[u + 3]!; const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); x *= l; y *= l; z *= l; w *= l
      // The turn of the bones, corrected so that the smoothed sheet keeps its own outside.
      const ax = f.restN[i]!, ay = f.restN[i + 1]!, az = f.restN[i + 2]!, ux = 2 * (y * az - z * ay), uy = 2 * (z * ax - x * az), uz = 2 * (x * ay - y * ax), nx = ax + w * ux + y * uz - z * uy, ny = ay + w * uy + z * ux - x * uz, nz = az + w * uz + x * uy - y * ux, kx = n0[i]!, ky = n0[i + 1]!, kz = n0[i + 2]!, dot = nx * kx + ny * ky + nz * kz
      let bx = ny * kz - nz * ky, by = nz * kx - nx * kz, bz = nx * ky - ny * kx, bw = 1 + dot; if (bw < 0.2) { bx = by = bz = 0; bw = 1 } const g = 1 / Math.sqrt(bx * bx + by * by + bz * bz + bw * bw); bx *= g; by *= g; bz *= g; bw *= g
      // Kept for the finer points.
      const X = bw * x + bx * w + by * z - bz * y, Y = bw * y + by * w + bz * x - bx * z, Z = bw * z + bz * w + bx * y - by * x, W = bw * w - bx * x - by * y - bz * z, press = Math.min(1, Math.max(0, (this.wide[c]! / f.wide[c]! - 0.35) / 0.5)), dx = f.delta[i]! * press, dy = f.delta[i + 1]! * press, dz = f.delta[i + 2]! * press, tx = 2 * (Y * dz - Z * dy), ty = 2 * (Z * dx - X * dz), tz = 2 * (X * dy - Y * dx), fat = sunk * f.pear[c]!, air = deep * f.ribs[c]! - tuck * f.gut[c]! + fat * (0.07 + 0.1 * Math.max(0, -ay) + 0.13 * ax * ax) + sunk * f.broad[c]! * 0.05 * Math.abs(ax)
      turn[u] = X; turn[u + 1] = Y; turn[u + 2] = Z; turn[u + 3] = W
      m[i] = s[i]! + dx + W * tx + Y * tz - Z * ty + kx * air; m[i + 1] = s[i + 1]! + dy + W * ty + Z * tx - X * tz + ky * air - fat * (0.06 + shake); m[i + 2] = s[i + 2]! + dz + W * tz + X * ty - Y * tx + kz * air
    }
    f.normals(m, n1); const { mixAt, rows, mix, twin, fr, fh, fn, fo } = f, G = this.fine, O = this.off; this.bend(f.fp, many, f.fb, f.fw, 4, G, this.own)
    for (let i = 0; i < many; i++) {
      let a = 0, b = 0, c = 0, d = 0, e = 0, g = 0, x = 0, y = 0, z = 0, w = 0
      for (let k = mixAt[i]!, end = mixAt[i + 1]!; k < end; k++) { const o = rows[k]! * 3, u = rows[k]! * 4, v = mix[k]!; a += m[o]! * v; b += m[o + 1]! * v; c += m[o + 2]! * v; d += n1[o]! * v; e += n1[o + 1]! * v; g += n1[o + 2]! * v; const h = turn[u + 3]! < 0 ? -v : v; x += turn[u]! * h; y += turn[u + 1]! * h; z += turn[u + 2]! * h; w += turn[u + 3]! * h }
      const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); x *= l; y *= l; z *= l; w *= l; const j = i * 3, dx = fr[j]!, dy = fr[j + 1]!, dz = fr[j + 2]!, tx = 2 * (y * dz - z * dy), ty = 2 * (z * dx - x * dz), tz = 2 * (x * dy - y * dx), h = fh[i]!, o = i * 6
      const ox = fo[j]!, oy = fo[j + 1]!, oz = fo[j + 2]!, sx = 2 * (y * oz - z * oy), sy = 2 * (z * ox - x * oz), sz = 2 * (x * oy - y * ox); d += ox + w * sx + y * sz - z * sy; e += oy + w * sy + z * sx - x * sz; g += oz + w * sz + x * sy - y * sx; const L = 1 / (Math.sqrt(d * d + e * e + g * g) || 1)
      const V = this.own, u = i * 4, X = V[u]!, Y = V[u + 1]!, Z = V[u + 2]!, W = V[u + 3]!, nx = fn[j]!, ny = fn[j + 1]!, nz = fn[j + 2]!, ax = 2 * (Y * nz - Z * ny), ay = 2 * (Z * nx - X * nz), az = 2 * (X * ny - Y * nx); d = d * L - nx - W * ax - Y * az + Z * ay; e = e * L - ny - W * ay - Z * ax + X * az; g = g * L - nz - W * az - X * ay + Y * ax
      O[o] = most((a + dx + w * tx + y * tz - z * ty - G[j]!) * h / FINE); O[o + 1] = most((b + dy + w * ty + z * tx - x * tz - G[j + 1]!) * h / FINE); O[o + 2] = most((c + dz + w * tz + x * ty - y * tx - G[j + 2]!) * h / FINE); O[o + 3] = most(d * h / BENT); O[o + 4] = most(e * h / BENT); O[o + 5] = most(g * h / BENT)
    }
    for (let i = 0, e = all ? twin.length : f.someTwins; i < e; i += 2) { const o = twin[i]! * 8, k = twin[i + 1]! * 6; data[o] = O[k]!; data[o + 1] = O[k + 1]!; data[o + 2] = O[k + 2]!; data[o + 4] = O[k + 3]!; data[o + 5] = O[k + 4]!; data[o + 6] = O[k + 5]! }
    return true
  }
}
const most = (x: number) => (x > 32767 ? 32767 : x < -32767 ? -32767 : x)
