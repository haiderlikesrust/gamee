import { Vector3 } from 'three'
import { clamp, lerp, noise, Rng, smooth } from '../../engine/math'
import { BRIDGES, rimLeft, rimRight, TUNNEL } from './strip'
import { Ground, type CoastData, type Course, type Gate, type Spot, type Wall } from './types'

// The three courses of the coast as plain numbers: where they run, what lies
// under a wheel, what stands beside them. Driving, computers, the server's check
// and the drawing of the road all read this one file, so a wheel stands on what
// you see. Runs in Node, needs no scene, and allocates nothing while racing.

type P3 = readonly [number, number, number]
/** x, y, z. scripts/coast/land.ts lays the land around the same points. */
const ROAD: P3[] = [[-560, 7, 900], [-575, 7, 650], [-600, 8, 400], [-668, 14, 190], [-742, 24, -10], [-760, 34, -230], [-690, 44, -420], [-700, 54, -620], [-800, 60, -800], [-790, 66, -985], [-620, 74, -1090], [-420, 84, -1060], [-270, 94, -930], [-90, 104, -900], [60, 114, -990], [250, 122, -960], [330, 126, -800], [235, 124, -640], [250, 120, -440], [400, 112, -300], [430, 100, -90], [300, 88, 40], [120, 78, 60], [20, 66, 190], [90, 52, 350], [230, 42, 470], [240, 32, 650], [110, 22, 790], [-60, 15, 860], [-190, 11, 985], [-330, 8, 1130], [-480, 7, 1110]]
const BOAT: P3[] = ([[-800, 720], [-800, 420], [-860, 140], [-930, -60], [-1060, -180], [-1205, -222], [-1350, -160], [-1390, 10], [-1310, 180], [-1180, 330], [-1210, 520], [-1340, 720], [-1260, 930], [-1040, 960], [-880, 880]] as const).map(([x, z]) => [x, 0, z] as const)
const AIR: P3[] = [[-880, 30, 620], [-900, 24, 250], [-940, 22, -150], [-990, 26, -560], [-1010, 40, -850], [-900, 60, -1130], [-640, 90, -1320], [-330, 120, -1370], [60, 148, -1260], [420, 158, -1130], [640, 150, -820], [610, 130, -420], [660, 110, 0], [560, 88, 380], [300, 70, 640], [-60, 52, 740], [-420, 40, 800], [-700, 34, 860]]

/** What stands along the edge of the road and stops a car. */
export const Edge = { rail: 0, stone: 1, dry: 2, parapet: 3, tunnel: 4, block: 5 } as const
export type Edge = (typeof Edge)[keyof typeof Edge]
export interface EdgeRun { from: number; to: number; kind: Edge }
/** Metres of the lap, without gaps. Left is the side of the sea at the start. */
export const EDGES: { left: readonly EdgeRun[]; right: readonly EdgeRun[] } = {
  left: runs([[296, Edge.stone], [334, Edge.parapet], [1006, Edge.rail], [1129, Edge.parapet], [2380, Edge.rail], [2700, Edge.stone], [3340, Edge.stone], [3560, Edge.rail], [3860, Edge.dry], [3985, Edge.rail], [4016, Edge.stone], [4138, Edge.tunnel], [4190, Edge.stone], [4560, Edge.rail], [4731, Edge.stone], [4899, Edge.parapet], [5230, Edge.rail], [5480, Edge.dry], [5960, Edge.rail], [6363, Edge.stone]]),
  right: runs([[290, Edge.block], [334, Edge.parapet], [640, Edge.dry], [735, Edge.rail], [1006, Edge.dry], [1129, Edge.parapet], [1320, Edge.dry], [1420, Edge.rail], [2050, Edge.dry], [2230, Edge.rail], [2700, Edge.dry], [3340, Edge.stone], [3700, Edge.dry], [3860, Edge.rail], [4016, Edge.stone], [4138, Edge.tunnel], [4731, Edge.stone], [4899, Edge.parapet], [5100, Edge.dry], [5420, Edge.rail], [5700, Edge.dry], [5960, Edge.rail], [6120, Edge.stone], [6363, Edge.block]]),
}
function runs(ends: readonly (readonly [number, Edge])[]): EdgeRun[] { let from = 0; return ends.map(([to, kind]) => { const r = { from, to, kind }; from = to; return r }) }
/** Metres from the middle of the road to the face of the edge. */
const FACE_L = knots([[0, 7.9], [255, 7.9], [292, 5.75], [336, 5.75], [372, 6.45], [975, 6.45], [1004, 5.75], [1131, 5.75], [1160, 6.45], [1985, 6.45], [2060, 7.1], [2680, 7.1], [2740, 7.8], [3340, 7.8], [3420, 7.3], [3940, 7.3], [3985, 6.4], [4012, 5.75], [4142, 5.75], [4180, 6.6], [4690, 6.6], [4728, 5.75], [4902, 5.75], [4950, 7.1], [5880, 7.1], [5960, 7.9], [6363, 7.9]])
const FACE_R = knots([[0, 8.6], [240, 8.6], [292, 5.75], [336, 5.75], [380, 6.9], [975, 6.9], [1004, 5.75], [1131, 5.75], [1160, 6.9], [1985, 6.9], [2060, 7.4], [2680, 7.4], [2740, 7.6], [3340, 7.6], [3420, 7.3], [3940, 7.3], [3985, 6.4], [4012, 5.75], [4142, 5.75], [4180, 6.6], [4690, 6.6], [4728, 5.75], [4902, 5.75], [4950, 7.1], [5880, 7.1], [5960, 7.6], [6160, 7.6], [6230, 8.6], [6363, 8.6]])
const HALF_W = knots([[0, 6], [230, 6], [285, 5], [6140, 5], [6230, 6], [6363, 6]])
function knots(k: readonly (readonly [number, number])[]) { return (s: number) => { let i = 1; while (i < k.length - 1 && k[i]![0] < s) i++; const [a, u] = k[i - 1]!, [b, v] = k[i]!; return lerp(u, v, smooth((s - a) / (b - a))) } }
const within = (s: number, l: readonly (readonly [number, number])[], more = 0) => l.some(([a, b]) => s > a - more && s < b + more)

/** The sea arch: middle, half the passage, height of its roof, heading of the way through, thickness of the rock along the way. */
export const ARCH = { x: -1205, z: -222, half: 17, high: 22, yaw: -1.5, deep: 9 } as const
/** Free rocks in the sea: x, z, radius at the water, height. */
export const STACKS = [[-1090, -330, 15, 34], [-1310, -330, 19, 58], [-1480, 60, 17, 42], [-1430, 560, 14, 24]] as const

/** A place where the road is not as usual. Metres along, metres to the left, half its size. */
export interface Patch { s: number; side: number; long: number; wide: number; kind: 'sand' | 'gravel' | 'worn' | 'fresh'; power: number }
/** Dots of the picture of the patches: along the lap and across -8 to 8 m. */
export const PATCH_W = 2048, PATCH_H = 16
const CELL = 3, N = 1024, HALF = 1536

/** Closed centripetal Catmull-Rom through the points, even steps of about 2 m, averaged twice over 2 w + 1 places. */
function lay(points: readonly P3[], w: number) {
  const n = points.length, raw: number[][] = []
  for (let i = 0; i < n; i++) {
    const p = [-1, 0, 1, 2].map((k) => points[(i + k + n) % n]!), t = [0]
    for (let k = 1; k < 4; k++) t.push(t[k - 1]! + Math.hypot(p[k]![0] - p[k - 1]![0], p[k]![2] - p[k - 1]![2]) ** 0.5)
    for (let j = 0; j < 40; j++) {
      const u = lerp(t[1]!, t[2]!, j / 40)
      raw.push([0, 1, 2].map((c) => {
        const A = (a: number, b: number) => ((t[b]! - u) * p[a]![c]! + (u - t[a]!) * p[b]![c]!) / (t[b]! - t[a]!), a1 = A(0, 1), a2 = A(1, 2), a3 = A(2, 3), b1 = ((t[2]! - u) * a1 + (u - t[0]!) * a2) / (t[2]! - t[0]!), b2 = ((t[3]! - u) * a2 + (u - t[1]!) * a3) / (t[3]! - t[1]!)
        return ((t[2]! - u) * b1 + (u - t[1]!) * b2) / (t[2]! - t[1]!)
      }))
    }
  }
  const far = [0]; for (let i = 1; i <= raw.length; i++) { const a = raw[i - 1]!, b = raw[i % raw.length]!; far.push(far[i - 1]! + Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!)) }
  const L = far.at(-1)!, count = Math.round(L / 2); let p: number[][] = []
  for (let i = 0, a = 0; i < count; i++) { const s = (i * L) / count; while (far[a + 1]! < s) a++; const f = (s - far[a]!) / (far[a + 1]! - far[a]!), A = raw[a]!, B = raw[(a + 1) % raw.length]!; p.push(A.map((v, c) => lerp(v, B[c]!, f))) }
  for (let r = 0; r < 2; r++) p = p.map((_, i) => { const s = [0, 0, 0]; for (let j = -w; j <= w; j++) p[(i + j + count) % count]!.forEach((v, k) => (s[k]! += v)); return s.map((v) => v / (2 * w + 1)) })
  let length = 0; for (let i = 0; i < count; i++) { const a = p[i]!, b = p[(i + 1) % count]!; length += Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!) }
  return { count, step: length / count, length, x: Float64Array.from(p, (q) => q[0]!), y: Float64Array.from(p, (q) => q[1]!), z: Float64Array.from(p, (q) => q[2]!) }
}
const turn = (d: number) => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d }

/** What the three courses share: the line itself, and the nearest place of it. */
abstract class Line implements Course {
  abstract readonly kind: 'road' | 'boat' | 'air'
  readonly length: number; readonly step: number; readonly count: number
  readonly xs: Float32Array; readonly ys: Float32Array; readonly zs: Float32Array; readonly yaws: Float32Array; readonly bends: Float32Array
  readonly gates: Gate[] = []
  /** The same line with all its digits, and its slope. */
  protected readonly X: Float64Array; protected readonly Y: Float64Array; protected readonly Z: Float64Array; protected readonly YAW: Float64Array; readonly slopes: Float64Array
  /** Heights of the land table in metres, or null for flat land. */
  protected readonly land: Int16Array | null; private readonly unit: number
  /** Samples by squares of 32 m, for a question without a hint. */
  private readonly first = new Int32Array(97 * 97 + 1); private readonly list: Int32Array
  // Answer of foot(), so that nothing is allocated: sample before the place, share to the next, metres left, heading.
  protected a = 0; protected t = 0; protected side = 0; protected yaw = 0

  constructor(points: readonly P3[], w: number, d?: CoastData) {
    const l = lay(points, w), n = l.count; this.count = n; this.step = l.step; this.length = l.length; this.X = l.x; this.Y = l.y; this.Z = l.z; this.land = d?.heights ?? null; this.unit = d?.unit ?? 0.02
    this.even()
    const yaw = (this.YAW = new Float64Array(n)), bend = new Float64Array(n), k = new Float64Array(n); this.slopes = new Float64Array(n)
    for (let i = 0; i < n; i++) { const a = (i + n - 1) % n, b = (i + 1) % n; yaw[i] = Math.atan2(l.x[b]! - l.x[a]!, l.z[b]! - l.z[a]!); this.slopes[i] = (l.y[b]! - l.y[a]!) / (2 * l.step) }
    for (let i = 0; i < n; i++) k[i] = turn(yaw[(i + 1) % n]! - yaw[(i + n - 1) % n]!) / (2 * l.step)
    for (let i = 0; i < n; i++) { let s = 0; for (let j = -6; j <= 6; j++) s += k[(i + j + n) % n]!; bend[i] = s / 13 }
    this.xs = Float32Array.from(l.x); this.ys = Float32Array.from(l.y); this.zs = Float32Array.from(l.z); this.yaws = Float32Array.from(yaw); this.bends = Float32Array.from(bend)
    const cell = Int32Array.from({ length: n }, (_, i) => this.square(l.x[i]!, l.z[i]!)); for (const c of cell) this.first[c + 1]!++
    for (let i = 0; i < 97 * 97; i++) this.first[i + 1]! += this.first[i]!
    const at = this.first.slice(); this.list = new Int32Array(n); for (let i = 0; i < n; i++) this.list[at[cell[i]!]!++] = i
  }
  /** Last word on the heights before anything is worked out from them. */
  protected even() {}
  private square(x: number, z: number) { return clamp(Math.floor((z + HALF) / 32), 0, 96) * 97 + clamp(Math.floor((x + HALF) / 32), 0, 96) }
  private off(i: number, x: number, z: number) { const u = this.X[i]! - x, v = this.Z[i]! - z; return u * u + v * v }

  /** Nearest sample to a place, looked for in rings of squares. */
  private search(x: number, z: number) {
    const cx = clamp(Math.floor((x + HALF) / 32), 0, 96), cz = clamp(Math.floor((z + HALF) / 32), 0, 96); let best = Infinity, at = 0
    for (let r = 0; r < 97; r++) {
      if (r > 1 && best < ((r - 1) * 32) ** 2) break
      for (let b = Math.max(0, cz - r); b <= Math.min(96, cz + r); b++) for (let a = Math.max(0, cx - r), end = Math.min(96, cx + r); a <= end; a++) {
        if (b !== cz - r && b !== cz + r && a !== cx - r && a !== cx + r) continue
        for (let k = this.first[b * 97 + a]!, e = this.first[b * 97 + a + 1]!; k < e; k++) { const i = this.list[k]!, d = this.off(i, x, z); if (d < best) { best = d; at = i } }
      }
    }
    return at
  }
  /** Finds the foot of a place on the line. i is where it was last, or -1. Returns the nearest sample. */
  protected foot(x: number, z: number, i: number): number {
    const n = this.count
    if (!(i >= 0 && i < n)) i = this.search(x, z)
    else {
      let d = this.off(i, x, z), k = 0
      for (; k < 48; k++) { const f = (i + 1) % n, b = (i + n - 1) % n, u = this.off(f, x, z), v = this.off(b, x, z); if (u < d && u <= v) { i = f; d = u } else if (v < d) { i = b; d = v } else break }
      if (k === 48 || d > 3600) i = this.search(x, z)
    }
    let a = i; if ((x - this.X[i]!) * Math.sin(this.YAW[i]!) + (z - this.Z[i]!) * Math.cos(this.YAW[i]!) < 0) a = (i + n - 1) % n
    const c = (a + 1) % n, ex = this.X[c]! - this.X[a]!, ez = this.Z[c]! - this.Z[a]!
    // Between two samples the cross-sections turn like a fan. Two rounds find the one that the place lies on.
    let t = clamp(((x - this.X[a]!) * ex + (z - this.Z[a]!) * ez) / (ex * ex + ez * ez)), y = 0; const dy = turn(this.YAW[c]! - this.YAW[a]!)
    for (let k = 0; k < 2; k++) { y = this.YAW[a]! + dy * t; const sx = Math.sin(y), sz = Math.cos(y), u = x - this.X[a]! - ex * t, v = z - this.Z[a]! - ez * t, off = u * sx + v * sz, q = u * sz - v * sx; t = clamp(t + off / Math.max(0.5, this.step - dy * q)) }
    y = this.YAW[a]! + dy * t
    this.a = a; this.t = t; this.yaw = y; this.side = (x - this.X[a]! - ex * t) * Math.cos(y) - (z - this.Z[a]! - ez * t) * Math.sin(y)
    return i
  }
  /** Puts a metre of the course into a and t. */
  protected walk(s: number) { const n = this.count, u = (((s % this.length) + this.length) % this.length) / this.step; this.a = Math.floor(u) % n; this.t = u - Math.floor(u) }
  protected mid(v: ArrayLike<number>) { const a = v[this.a]!; return a + (v[(this.a + 1) % this.count]! - a) * this.t }
  /** Height on the line, a curve without kinks. */
  protected lineY() {
    const a = this.a, c = (a + 1) % this.count, t = this.t, u = 1 - t, h = this.step
    return this.Y[a]! * (1 + 2 * t) * u * u + this.slopes[a]! * h * t * u * u + this.Y[c]! * t * t * (3 - 2 * t) - this.slopes[c]! * h * t * t * u
  }
  /** The land as it is drawn: two triangles to a cell of 3 m. */
  ground(x: number, z: number): number {
    const h = this.land; if (!h) return -99
    const u = clamp((x + HALF) / CELL, 0, N - 1.001), v = clamp((z + HALF) / CELL, 0, N - 1.001), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = j * N + i
    return (f > g ? h[k]! + (h[k + 1]! - h[k]!) * f + (h[k + N + 1]! - h[k + 1]!) * g : h[k]! + (h[k + N]! - h[k]!) * g + (h[k + N + 1]! - h[k + N]!) * f) * this.unit
  }
  abstract at(x: number, z: number, out: Spot): Spot
  abstract touch(from: Vector3, to: Vector3, radius: number, out: Wall): boolean
  abstract half(s: number): number
  abstract point(s: number, side: number, out: Vector3): Vector3
  abstract grid(place: number): { s: number; side: number; at: Vector3; yaw: number }
  dim(_s: number) { return 1 }
  stretch(_s: number): 'open' | 'bridge' | 'tunnel' | 'wood' | 'town' { return 'open' }
  /** Heading at a metre of the course. */
  heading(s: number) { this.walk(s); return this.YAW[this.a]! + turn(this.YAW[(this.a + 1) % this.count]! - this.YAW[this.a]!) * this.t }
  protected place(s: number, side: number, out: Vector3) {
    this.walk(s); const a = this.a, c = (a + 1) % this.count, t = this.t, y = this.YAW[a]! + turn(this.YAW[c]! - this.YAW[a]!) * t
    out.x = lerp(this.X[a]!, this.X[c]!, t) + Math.cos(y) * side; out.z = lerp(this.Z[a]!, this.Z[c]!, t) - Math.sin(y) * side; out.y = this.lineY(); return out
  }
  protected slot(s: number, side: number) { s = ((s % this.length) + this.length) % this.length; return { s, side, at: this.point(s, side, new Vector3()), yaw: this.heading(s) } }
  /** The seed of a run: small differences that change the best way. Physics and picture read the same ones. */
  reseed(_seed: number) {}
}

// ---- The road ----------------------------------------------------------------

export class RoadCourse extends Line {
  readonly kind = 'road'
  /** One number per sample, for the drawing and for computers: half the asphalt, bank (+ rises to the left), share of the crown, distance and height of the rims, faces of the edges, kerbs. */
  readonly halves: Float64Array; readonly banks: Float64Array; readonly crowns: Float64Array; readonly rimL: Float64Array; readonly rimR: Float64Array; readonly rimYL: Float64Array; readonly rimYR: Float64Array; readonly faceL: Float64Array; readonly faceR: Float64Array; readonly kerbL: Float64Array; readonly kerbR: Float64Array
  /** 0 ground, 1 bridge, 2 tunnel. */ readonly free: Uint8Array; /** 1 where the road lies on concrete, 0 from 12 m before it. */ readonly deck: Float64Array
  /** Where fast cars drive, metres left of the middle, and how fast, m/s. The rubber on the road lies here. */ readonly line: Float32Array; readonly pace: Float32Array
  /** Patches of this seed, and their picture: sand and gravel, polished, new asphalt, 0. Drawn and driven from the same numbers. */
  patches: Patch[] = []; readonly patchMap = new Uint8Array(PATCH_W * PATCH_H * 4)
  /** Goes up with every reseed(). */ laid = 0

  constructor(d?: CoastData, seed = 0) {
    super(ROAD, 4, d)
    const n = this.count, at = <T extends (s: number) => number>(f: T) => Float64Array.from({ length: n }, (_, i) => f(i * this.step)), v = new Vector3()
    this.halves = at(HALF_W); this.faceL = at(FACE_L); this.faceR = at(FACE_R); this.rimL = at(rimLeft); this.rimR = at(rimRight)
    this.free = Uint8Array.from({ length: n }, (_, i) => (within(i * this.step, BRIDGES) ? 1 : within(i * this.step, [TUNNEL]) ? 2 : 0))
    this.deck = at((s) => { let d = 99; for (const [a, b] of [...BRIDGES, TUNNEL]) d = Math.min(d, Math.max(a - s, s - b)); return smooth((12 - d) / 12) })
    this.banks = Float64Array.from({ length: n }, (_, i) => clamp(-this.bends[i]! * 7, -0.07, 0.07)); this.crowns = Float64Array.from({ length: n }, (_, i) => 0.014 * (1 - smooth(Math.abs(this.banks[i]!) / 0.05)))
    // The rims lie where the table says. On bridges and in the tunnel there is no ground, so the last numbers run through.
    const rim = (l: Float64Array, sign: number) => {
      const y = new Float64Array(n)
      for (let i = 0; i < n; i++) { this.place(i * this.step, l[i]! * sign, v); y[i] = this.free[i] || !this.land ? this.Y[i]! - 0.4 : clamp(this.ground(v.x, v.z), this.Y[i]! - 6, this.Y[i]! + 6) }
      return y
    }
    this.rimYL = rim(this.rimL, 1); this.rimYR = rim(this.rimR, -1)
    const best = this.bestLine(); this.line = best.line; this.pace = best.pace
    // Kerbs: inside of every bend that is taken at the limit, and outside where cars are carried out of it.
    const kl = new Float64Array(n), kr = new Float64Array(n), m = (i: number) => (i + n * 4) % n
    for (let i = 0; i < n; i++) { if (this.free[i]) continue; const edge = this.halves[i]! - 1.75, near = this.line[i]! > edge ? kl : this.line[i]! < -edge ? kr : null; if (near && Math.abs(this.bends[i]!) > 1 / 330) near[i] = 1; const out = this.line[i]! > edge ? kl : kr; if (Math.abs(this.line[i]!) > edge && Math.max(...[10, 20, 30].map((k) => Math.abs(this.bends[m(i - k)]!))) > 1 / 190) out[i] = 1 }
    const soft = (k: Float64Array) => { const wide = k.map((_, i) => { let v = 0; for (let j = -4; j <= 4; j++) v = Math.max(v, k[m(i + j)]!); return v }); let o = wide; for (let j = 0; j < n; j++) { if (o[j] && !o[m(j - 1)]) { let e = j; while (o[m(e)] && e < j + n) e++; if (e - j < 9) for (let q = j; q < e; q++) o[m(q)] = 0 } } o = o.map((_, i) => { let s = 0; for (let j = -1; j <= 1; j++) s += o[m(i + j)]!; return s / 3 }); return o }
    this.kerbL = soft(kl); this.kerbR = soft(kr); for (let i = 0; i < n; i++) if (this.free[m(i + 2)] || this.free[m(i - 2)]) this.kerbL[i] = this.kerbR[i] = 0
    for (let k = 0; k < 24; k++) { const s = ((k + 1) % 24) * (this.length / 24), p = this.point(s, 0, new Vector3()); this.gates.push({ s, at: p, yaw: this.heading(s), half: Math.min(this.mid(this.faceL), this.mid(this.faceR)), low: p.y - 3, high: p.y + 9 }) }
    this.reseed(seed)
  }
  protected override even() {
    // Never steeper than 8.5 %, and round over every crest.
    const { count: n, Y: y } = this, g = 0.085 * this.step
    for (let r = 0; r < 3; r++) { for (let i = 0; i < 2 * n; i++) y[i % n] = Math.min(y[i % n]!, y[(i + n - 1) % n]! + g); for (let i = 2 * n; i > 0; i--) y[i % n] = Math.min(y[i % n]!, y[(i + 1) % n]! + g) }
    for (let t = 0; t < 500; t++) { const o = y.slice(); for (let i = 0; i < n; i++) y[i] = o[i]! * 0.5 + (o[(i + n - 1) % n]! + o[(i + 1) % n]!) * 0.25 }
  }
  /** The way with the gentlest bends inside the asphalt, and the speed on it. */
  private bestLine() {
    const n = this.count, h = this.step, o = new Float64Array(n), k = this.bends
    for (const [step, rounds] of [[64, 3000], [32, 1500], [16, 600], [8, 300], [4, 150], [2, 60], [1, 30]] as const) {
      const c = Math.floor(n / step), H = (n / c) * h, at = (j: number) => Math.round((((j % c) + c) % c) * (n / c)) % n, w = Float64Array.from({ length: c }, (_, j) => o[at(j)]!), K = Float64Array.from({ length: c }, (_, j) => { let s = 0; for (let q = -(step >> 1); q <= step >> 1; q++) s += k[(at(j) + q + n) % n]!; return s / ((step >> 1) * 2 + 1) }), most = Float64Array.from({ length: c }, (_, j) => this.halves[at(j)]! - 1.3)
      const r = (j: number) => K[(j + c) % c]! + (w[(j + c - 1) % c]! - 2 * w[(j + c) % c]! + w[(j + 1) % c]!) / (H * H)
      for (let t = 0; t < rounds; t++) for (let j = 0; j < c; j++) w[j] = clamp(w[j]! - ((r(j - 1) - 2 * r(j) + r(j + 1)) * H * H) / 6, -most[j]!, most[j]!)
      for (let i = 0; i < n; i++) { const u = (i / n) * c, j = Math.floor(u); o[i] = lerp(w[j % c]!, w[(j + 1) % c]!, u - j) }
    }
    const soft = Float32Array.from(o, (_, i) => { let s = 0; for (let j = -3; j <= 3; j++) s += o[(i + j + n) % n]!; return s / 7 }), pace = new Float32Array(n)
    for (let i = 0; i < n; i++) { let q = 0; for (let j = -4; j <= 4; j++) { const a = (i + j + n) % n; q += (k[a]! + (soft[(a + n - 4) % n]! - 2 * soft[a]! + soft[(a + 4) % n]!) / (16 * h * h)) / 9 } pace[i] = Math.min(82, Math.sqrt(12.6 / Math.max(1e-5, Math.abs(q) - 0.0009))) }
    for (let i = 2 * n; i > 0; i--) pace[i % n] = Math.min(pace[i % n]!, Math.sqrt(pace[(i + 1) % n]! ** 2 + 2 * 9.4 * h))
    for (let i = 0; i < 2 * n; i++) { const v = pace[(i + n - 1) % n]!, a = Math.min(6.6, 312 / Math.max(v, 8)) - 0.0004 * v * v; pace[i % n] = Math.min(pace[i % n]!, Math.sqrt(v * v + 2 * Math.max(0, a) * h)) }
    return { line: soft, pace }
  }

  override reseed(seed: number) {
    const r = new Rng((seed >>> 0) * 7 + 90_001), list: Patch[] = (this.patches = []), n = this.count, map = this.patchMap
    for (let k = 0; k < 34; k++) {
      const s = ((k + r.range(0.1, 0.9)) / 34) * this.length, i = Math.floor(s / this.step) % n; if (this.free[i] || s < 60 || s > this.length - 90) continue
      const half = this.halves[i]!, bend = this.bends[i]!, u = r.next(), on = this.line[i]!
      if (u < 0.3) list.push({ s, side: r.sign() * (half - r.range(0.2, 1)), long: r.range(5, 16), wide: r.range(0.9, 2.3), kind: 'sand', power: r.range(0.55, 1) })
      // Cars drag stones onto the road on the inside of a bend.
      else if (u < 0.52) list.push({ s, side: (bend > 0 ? 1 : -1) * (half - 0.3), long: r.range(4, 11), wide: r.range(1, 2.4), kind: 'gravel', power: r.range(0.6, 1) })
      else if (u < 0.78) list.push({ s, side: clamp(on + r.range(-1.2, 1.2), -half + 1, half - 1), long: r.range(9, 30), wide: r.range(0.9, 1.7), kind: 'worn', power: r.range(0.5, 1) })
      else list.push({ s, side: r.range(-1, 1) * (half - 1.4), long: r.range(4, 26), wide: r.range(0.9, 1.6), kind: 'fresh', power: 1 })
    }
    map.fill(0)
    for (const p of list) {
      const c = p.kind === 'sand' || p.kind === 'gravel' ? 0 : p.kind === 'worn' ? 1 : 2, w = this.length / PATCH_W, a = Math.floor((p.s - p.long * 1.5) / w), b = Math.ceil((p.s + p.long * 1.5) / w)
      for (let x = a; x <= b; x++) for (let y = 0; y < PATCH_H; y++) {
        const u = ((x + 0.5) * w - p.s) / p.long, v = (((y + 0.5) / PATCH_H) * 16 - 8 - p.side) / p.wide, e = c === 2 ? Math.max(Math.abs(u), Math.abs(v)) : Math.hypot(u, v), q = (((x % PATCH_W) + PATCH_W) % PATCH_W) + y * PATCH_W
        map[q * 4 + c] = Math.max(map[q * 4 + c]!, Math.round(255 * p.power * smooth((1.5 - e) / 1))); if (p.kind === 'gravel') map[q * 4 + 3] = Math.max(map[q * 4 + 3]!, Math.round(255 * smooth((1.5 - e) / 0.6)))
      }
    }
    this.laid++
  }
  /** Share of a patch at a place. c: 0 sand and gravel, 1 polished, 2 new asphalt, 3 how much of the first is stones. */
  patch(s: number, side: number, c: 0 | 1 | 2 | 3) {
    const u = (s / this.length) * PATCH_W - 0.5, v = ((side + 8) / 16) * PATCH_H - 0.5; if (v < 0 || v > PATCH_H - 1) return 0
    const x = Math.floor(u), y = Math.min(PATCH_H - 2, Math.floor(v)), f = u - x, g = v - y, m = this.patchMap, a = (((x % PATCH_W) + PATCH_W) % PATCH_W), b = (a + 1) % PATCH_W, p = (i: number, j: number) => m[(j * PATCH_W + i) * 4 + c]!
    return lerp(lerp(p(a, y), p(b, y), f), lerp(p(a, y + 1), p(b, y + 1), f), g) / 255
  }

  half(s: number) { this.walk(s); return this.mid(this.halves) }
  /** Height over the line at a and t, metres to the left. The drawing asks for the same number. */
  private across(side: number): number {
    const a = Math.abs(side), left = side > 0, h = this.mid(this.halves), bank = this.mid(this.banks), crown = this.mid(this.crowns)
    const flat = (q: number) => Math.sign(side) * q * bank - crown * (Math.sqrt(q * q + 1) - 1), e = a - h
    if (e <= 0) return flat(a)
    const deck = this.mid(this.deck); if (deck > 0.9999) return flat(a)
    const face = this.mid(left ? this.faceL : this.faceR), rim = this.mid(left ? this.rimL : this.rimR), kerb = this.mid(left ? this.kerbL : this.kerbR), from = Math.min(face + 0.35, rim - 0.6)
    // Edge of the asphalt, a shoulder that falls away, a kerb where there is one.
    const shoulder = (q: number) => { const d = q - h; return flat(Math.min(q, h + 0.6)) + (1 - deck) * (kerb * kerbShape(d) - (1 - kerb) * 0.03 * smooth(d / 0.3) - 0.05 * Math.max(0, Math.min(d - kerb * 0.9, 2.6))) }
    if (a <= from) return shoulder(a)
    const t = clamp((a - from) / (rim - from)), y0 = shoulder(from), y1 = this.mid(left ? this.rimYL : this.rimYR) - this.lineY()
    return y0 + (y1 - y0) * smooth(t)
  }
  /** Height of the surface over the line at a sample: what the mesh is made of. */
  rise(i: number, side: number) { this.a = i % this.count; this.t = 0; return this.across(side) + this.rough(this.a * this.step, side) }
  /** Long waves in the road that a car feels and an eye sees only in the light. */
  private rough(s: number, side: number) { return noise(s / 9, side / 4, 70) * 0.007 * smooth(Math.min(s, this.length - s) / 12) }

  at(x: number, z: number, out: Spot): Spot {
    out.i = this.foot(x, z, out.i)
    const s = (this.a + this.t) * this.step, side = this.side, a = Math.abs(side), h = this.mid(this.halves), left = side > 0, y0 = this.lineY(), rim = this.mid(left ? this.rimL : this.rimR), free = this.free[this.a]!
    out.s = s >= this.length ? s - this.length : s; out.side = side; out.yaw = this.yaw; out.bend = this.mid(this.bends)
    if (a > rim && !free && this.land) {
      const y = this.ground(x, z), dx = (this.ground(x + 0.8, z) - this.ground(x - 0.8, z)) / 1.6, dz = (this.ground(x, z + 0.8) - this.ground(x, z - 0.8)) / 1.6, l = 1 / Math.hypot(dx, 1, dz)
      out.y = Math.max(y, 0); out.nx = y < 0 ? 0 : -dx * l; out.ny = y < 0 ? 1 : l; out.nz = y < 0 ? 0 : -dz * l; out.ground = y < 0 ? Ground.water : Ground.grass; out.grip = 0.5; return out
    }
    const r = this.across(side), tilt = (this.across(side + 0.12) - this.across(side - 0.12)) / 0.24, up = this.mid(this.slopes), sx = Math.sin(this.yaw), cx = Math.cos(this.yaw), nx = -sx * up - cx * tilt, nz = -cx * up + sx * tilt, l = 1 / Math.hypot(nx, 1, nz)
    out.y = y0 + r + this.rough(s, side) + noise(s / 2.1, side / 1.3, 71) * 0.0025; out.nx = nx * l; out.ny = l; out.nz = nz * l
    const kerb = this.mid(left ? this.kerbL : this.kerbR), e = a - h
    if (e <= 0.04 || free) {
      out.ground = Ground.asphalt
      const loose = this.patch(s, side, 0), worn = this.patch(s, side, 1), fresh = this.patch(s, side, 2), dust = smooth((a - h + 1.1) / 1.1) * (free ? 0.4 : 1)
      out.grip = (1 + 0.012 * noise(s / 31, side / 3, 72) + 0.03 * fresh) * (1 - 0.05 * dust) * (1 - 0.07 * worn) * (1 - (0.2 + 0.1 * this.patch(s, side, 3)) * loose)
    } else if (kerb > 0.5 && e < 0.95) { out.ground = Ground.kerb; out.grip = 0.92 }
    else if (a < Math.max(this.mid(left ? this.faceL : this.faceR) + 0.6, h + 2)) { out.ground = Ground.gravel; out.grip = 0.6 }
    else { out.ground = Ground.grass; out.grip = 0.5 }
    return out
  }
  point(s: number, side: number, out: Vector3): Vector3 {
    this.place(s, side, out); const a = Math.abs(side), rim = this.mid(side > 0 ? this.rimL : this.rimR)
    if (a > rim && !this.free[this.a] && this.land) { out.y = this.ground(out.x, out.z); return out }
    out.y += this.across(side) + this.rough((this.a + this.t) * this.step, side); return out
  }
  /** Pole position is place 0, on the left. Rows of two, 8 m apart, the right one 3 m behind. */
  grid(place: number) { const row = place >> 1, right = place & 1; return this.slot(this.length - 7 - row * 8 - right * 3, right ? -2.4 : 2.4) }

  /** The edges of the road are closed all around the lap, so a car that is too fast for one step is still found behind them. */
  touch(from: Vector3, to: Vector3, radius: number, out: Wall): boolean {
    out.depth = 0; const way = Math.hypot(to.x - from.x, to.z - from.z), steps = Math.min(12, Math.max(1, Math.ceil(way / 1.5))); let i = -1
    if (out.s >= 0 && out.s < this.length) { i = Math.floor(out.s / this.step) % this.count; const x = this.X[i]! - to.x, z = this.Z[i]! - to.z; if (x * x + z * z > 900) i = -1 }
    for (let k = 1; k <= steps; k++) {
      const t = k / steps; i = this.foot(lerp(from.x, to.x, t), lerp(from.z, to.z, t), i)
      const left = this.side > 0, f = left ? this.faceL : this.faceR, face = this.mid(f), deep = Math.abs(this.side) + radius - face
      out.s = (this.a + this.t) * this.step; if (out.s >= this.length) out.s -= this.length
      if (deep <= 0) continue
      // Out of the wall, square to its face, measured at the end of the way.
      const bias = (f[(this.a + 1) % this.count]! - f[this.a]!) / this.step, sx = Math.sin(this.yaw), cx = Math.cos(this.yaw), g = left ? -1 : 1, nx = g * cx + bias * sx, nz = -g * sx + bias * cx, l = 1 / Math.hypot(nx, nz)
      out.nx = nx * l; out.ny = 0; out.nz = nz * l
      out.depth = Math.max(0.001, deep * l - (out.nx * (to.x - from.x) + out.nz * (to.z - from.z)) * (1 - t)); return true
    }
    return false
  }
  override dim(s: number) {
    s = ((s % this.length) + this.length) % this.length
    if (s > TUNNEL[0] - 16 && s < TUNNEL[1] + 16) return lerp(0.05, 1, smooth(Math.max(TUNNEL[0] + 10 - s, s - TUNNEL[1] + 10) / 24))
    const wood = smooth((s - 2030) / 60) * smooth((2690 - s) / 60), cliff = smooth((s - 540) / 60) * smooth((1985 - s) / 60)
    return 1 - 0.42 * wood * (0.8 + 0.2 * noise(s / 24, 3, 73)) - 0.12 * cliff
  }
  override stretch(s: number) {
    s = ((s % this.length) + this.length) % this.length
    return within(s, BRIDGES) ? 'bridge' : within(s, [TUNNEL]) ? 'tunnel' : s > 2020 && s < 2700 ? 'wood' : s < 480 || s > 5930 || (s > 2700 && s < 3340) ? 'town' : 'open'
  }
  /** Kind of the edge at a metre of the lap, on the left (1) or right (-1). */
  edge(s: number, side: number): Edge { for (const r of side > 0 ? EDGES.left : EDGES.right) if (s < r.to) return r.kind; return Edge.stone }
  /** True where there is no ground. */
  bare(s: number, more = 0) { return within(s, BRIDGES, more) || within(s, [TUNNEL], more) }
}
/** Flat stone, 5 cm high in the middle, that a wheel can climb. d: metres from the edge of the asphalt. */
export const kerbShape = (d: number) => 0.05 * smooth(d / 0.42) * (1 - smooth((d - 0.72) / 0.3))

// ---- The sea -----------------------------------------------------------------

/** Pushes a ball out of an upright round rock. True when it is the deepest so far. */
function round(x: number, z: number, cx: number, cz: number, r: number, radius: number, out: Wall) {
  const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz), deep = r + radius - d; if (deep <= out.depth) return false
  out.depth = deep; out.ny = 0; if (d > 1e-6) { out.nx = dx / d; out.nz = dz / d } else { out.nx = 1; out.nz = 0 } return true
}
export class BoatCourse extends Line {
  readonly kind = 'boat'
  constructor(d?: CoastData, seed = 0) { super(BOAT, 6, d); for (let k = 0; k < 14; k++) { const s = ((k + 1) % 14) * (this.length / 14); this.gates.push({ s, at: this.point(s, 0, new Vector3()), yaw: this.heading(s), half: 20, low: -4, high: 30 }) } this.reseed(seed) }
  /** The buoys lie a few metres elsewhere in every run, except at the finish and in the arch. */
  override reseed(seed: number) {
    const r = new Rng((seed >>> 0) * 7 + 90_003)
    this.gates.forEach((g, k) => { const a = r.range(-1, 1), b = r.range(-1, 1), s = ((k + 1) % 14) * (this.length / 14), calm = s < 1 || Math.hypot(this.X[Math.round(s / this.step) % this.count]! - ARCH.x, this.Z[Math.round(s / this.step) % this.count]! - ARCH.z) < 90; if (seed === 0 || calm) { g.s = s; this.point(s, 0, g.at) } else { g.s = s + a * 14; this.point(g.s, b * 6, g.at) } g.yaw = this.heading(g.s) })
  }
  half() { return 20 }
  at(x: number, z: number, out: Spot): Spot {
    out.i = this.foot(x, z, out.i); out.s = ((this.a + this.t) * this.step) % this.length; out.side = this.side; out.yaw = this.yaw; out.bend = this.mid(this.bends)
    const g = this.ground(x, z), dry = g > -0.5; out.y = dry ? Math.max(0, g) : 0; out.nx = 0; out.ny = 1; out.nz = 0; out.ground = dry ? Ground.gravel : Ground.water; out.grip = dry ? 0.5 : 1; return out
  }
  point(s: number, side: number, out: Vector3) { this.place(s, side, out); out.y = 0; return out }
  grid(place: number) { const row = place >> 1, right = place & 1; return this.slot(this.length - 26 - row * 26 - right * 13, right ? -8 : 8) }
  touch(from: Vector3, to: Vector3, radius: number, out: Wall): boolean {
    out.depth = 0; const steps = Math.min(8, Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / Math.max(1, radius))))
    for (let k = 1; k <= steps && !out.depth; k++) {
      const t = k / steps, x = lerp(from.x, to.x, t), z = lerp(from.z, to.z, t)
      for (const [cx, cz, r, high] of STACKS) if (to.y < high) round(x, z, cx, cz, r, radius, out)
      { // Two piers of the arch, as boxes along the way through.
        const dx = x - ARCH.x, dz = z - ARCH.z, sx = Math.sin(ARCH.yaw), cx = Math.cos(ARCH.yaw), along = dx * sx + dz * cx, side = dx * cx - dz * sx, a = Math.abs(side)
        if (Math.abs(along) < ARCH.deep + radius && a < ARCH.half + 16 + radius && a > ARCH.half - radius) {
          const inside = a - ARCH.half + radius, front = ARCH.deep + radius - Math.abs(along), g = side > 0 ? -1 : 1, f = along > 0 ? 1 : -1
          if (Math.min(inside, front) > out.depth) { if (inside < front) { out.depth = inside; out.nx = g * cx; out.nz = -g * sx } else { out.depth = front; out.nx = f * sx; out.nz = f * cx } out.ny = 0 }
        }
      }
      // The shore, where a hull would touch the ground.
      const y = this.ground(x, z) + 0.9; if (this.land && y > 0) { const dx = (this.ground(x + 3, z) - this.ground(x - 3, z)) / 6, dz = (this.ground(x, z + 3) - this.ground(x, z - 3)) / 6, l = Math.hypot(dx, dz), deep = Math.min(4, y / Math.max(l, 0.15)); if (deep > out.depth && l > 1e-4) { out.depth = deep; out.nx = -dx / l; out.ny = 0; out.nz = -dz / l } }
      if (out.depth) { out.depth = Math.max(0.001, out.depth - (out.nx * (to.x - x) + out.nz * (to.z - z))); this.foot(x, z, -1); out.s = (this.a + this.t) * this.step }
    }
    return out.depth > 0
  }
}

// ---- The air -----------------------------------------------------------------

/** Radius of a pylon where a wing meets it, and metres from the middle of a gate. */
export const PYLON = { radius: 1.1, half: 14, high: 25 } as const
/** Metres of air under the line of the planes, at least. */
const AIR_OVER = 19
export class AirCourse extends Line {
  readonly kind = 'air'
  private readonly wide: Int16Array | null
  constructor(d?: CoastData, seed = 0) { super(AIR, 10, d); this.wide = d?.far ?? null; for (let k = 0; k < 18; k++) this.gates.push({ s: 0, at: new Vector3(), yaw: 0, half: PYLON.half, low: 0, high: 0 }); this.reseed(seed) }
  override reseed(seed: number) {
    const r = new Rng((seed >>> 0) * 7 + 90_007)
    this.gates.forEach((g, k) => { const a = r.range(-1, 1), b = r.range(-1, 1), on = seed && k < 17 ? 1 : 0; g.s = ((k + 1) % 18) * (this.length / 18) + a * 18 * on; this.place(g.s, b * 5 * on, g.at); g.yaw = this.heading(g.s); const floor = this.floor(g.at.x, g.at.z); g.high = Math.max(g.at.y + 8, floor + PYLON.high); g.low = Math.max(floor + 4, g.at.y - 16) })
  }
  /** It hugs the land: over the highest place near by, and from there on in long waves, so that a wing has air and a pylon needs no tower. */
  protected override even() {
    if (!this.land) return
    const n = this.count, low = new Float64Array(n), hull = 70, w = 35
    for (let i = 0; i < n; i++) { const a = (i + n - 1) % n, b = (i + 1) % n, dx = this.X[b]! - this.X[a]!, dz = this.Z[b]! - this.Z[a]!, l = Math.hypot(dx, dz); for (let k = -2; k <= 2; k++) low[i] = Math.max(low[i]!, this.floor(this.X[i]! + (dz / l) * k * 12, this.Z[i]! - (dx / l) * k * 12)) }
    let y = low.map((_, i) => { let m = 0; for (let j = -hull; j <= hull; j++) m = Math.max(m, low[(i + j + n) % n]!); return m })
    for (let r = 0; r < 2; r++) y = y.map((_, i) => { let s = 0; for (let j = -w; j <= w; j++) s += y[(i + j + n) % n]!; return s / (2 * w + 1) })
    for (let i = 0; i < n; i++) this.Y[i] = y[i]! + AIR_OVER
  }
  /** Height of land or water. Beyond the played land lie the far mountains, 6 km out: they are drawn in rough strokes, so a few metres are added there. */
  floor(x: number, z: number) {
    if (!this.land) return 0
    const w = this.wide; if (!w || Math.max(Math.abs(x), Math.abs(z)) < HALF - 6) return Math.max(0, this.ground(x, z))
    const u = clamp((x + 6144) / 48, 0, 254.999), v = clamp((z + 6144) / 48, 0, 254.999), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = j * 256 + i, h = (lerp(lerp(w[k]!, w[k + 1]!, f), lerp(w[k + 256]!, w[k + 257]!, f), g)) * 0.05
    return h > -1.5 ? h + 7 : 0
  }
  half() { return PYLON.half }
  /** y is the ground below. The height of the line is ys. */
  at(x: number, z: number, out: Spot): Spot {
    out.i = this.foot(x, z, out.i); out.s = ((this.a + this.t) * this.step) % this.length; out.side = this.side; out.yaw = this.yaw; out.bend = this.mid(this.bends)
    out.y = this.floor(x, z); const dx = (this.floor(x + 2, z) - this.floor(x - 2, z)) / 4, dz = (this.floor(x, z + 2) - this.floor(x, z - 2)) / 4, l = 1 / Math.hypot(dx, 1, dz); out.nx = -dx * l; out.ny = l; out.nz = -dz * l; out.ground = Ground.air; out.grip = 1; return out
  }
  /** A place on the line itself, high above the ground. */
  point(s: number, side: number, out: Vector3) { return this.place(s, side, out) }
  grid(place: number) { const row = place >> 1, right = place & 1; return this.slot(this.length - 90 - row * 42 - right * 16, right ? -11 : 11) }
  touch(from: Vector3, to: Vector3, radius: number, out: Wall): boolean {
    out.depth = 0; const steps = Math.min(8, Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / Math.max(0.8, radius))))
    for (let k = 1; k <= steps && !out.depth; k++) {
      const t = k / steps, x = lerp(from.x, to.x, t), y = lerp(from.y, to.y, t), z = lerp(from.z, to.z, t), low = this.floor(x, z) + radius - y
      if (low > 0) { const dx = (this.floor(x + 2, z) - this.floor(x - 2, z)) / 4, dz = (this.floor(x, z + 2) - this.floor(x, z - 2)) / 4, l = 1 / Math.hypot(dx, 1, dz); out.depth = low * l; out.nx = -dx * l; out.ny = l; out.nz = -dz * l }
      for (const g of this.gates) { if (y > g.high || Math.abs(x - g.at.x) > 20 || Math.abs(z - g.at.z) > 20) continue; const c = Math.cos(g.yaw) * PYLON.half, s = Math.sin(g.yaw) * PYLON.half; round(x, z, g.at.x + c, g.at.z - s, PYLON.radius, radius, out); round(x, z, g.at.x - c, g.at.z + s, PYLON.radius, radius, out) }
      if (out.depth) { this.foot(x, z, -1); out.s = (this.a + this.t) * this.step }
    }
    return out.depth > 0
  }
}

/** Without the land the ground beside the road is flat: enough for tests. seed 0 is the plain course. */
export const roadCourse = (d?: CoastData, seed = 0) => new RoadCourse(d, seed)
export const boatCourse = (d?: CoastData, seed = 0) => new BoatCourse(d, seed)
export const airCourse = (d?: CoastData, seed = 0) => new AirCourse(d, seed)
/** Not all spots are born equal: a fresh one, that knows nothing yet. */
export const spot = (): Spot => ({ i: -1, s: 0, side: 0, y: 0, yaw: 0, bend: 0, nx: 0, ny: 1, nz: 0, ground: Ground.asphalt, grip: 1 })
export const wall = (): Wall => ({ depth: 0, nx: 0, ny: 0, nz: 0, s: -1 })
