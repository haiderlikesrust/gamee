import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clamp, noise, smooth } from '../../engine/math'
import type { Ctx } from '../../engine/types'
import { sharedUniforms, tileSet, useRenderer } from '../surface'
import { PLY, ROCK, type CoastLand } from './coast'
import { ARCH, STACKS, type RoadCourse } from './course'
import { finish, type LiveMirror } from './mirror'
import { strata } from './rock'
import { bed, bedAt, hash, planes } from './beds'
import { arch, crag, stack } from './crag'
import { bare, crust, skinShape, TILE, type Ground, type Skin } from './crust'
import { bedding, BRIDGES, HARD, hardAt, wall } from './strip'

// Rock as a thing and not as a picture. Everything is built from the same pile of
// beds that dips through the coast (beds.ts), so all of it shares one dip. The walls
// beside the road are built by rays that climb them bed by bed, with joints, blocks
// that lean or are gone and ledges with earth: that is what one passes at arm's
// length. Cliffs over the sea and ribs on the hills are one skin over the land in
// steps (crust.ts), stacks and the arch are bodies of their own (crag.ts). Loose
// blocks lie where they would fall to.

export interface Ledge { x: number; y: number; z: number; /** Metres from the edge to the rock behind. */ wide: number; /** Out of the rock. */ nx: number; nz: number; hill: boolean }
export interface Stone { x: number; y: number; z: number; size: number }
export interface Cliffs { object: THREE.Object3D; /** Places for grass and bushes. */ ledges: Ledge[]; stones: Stone[]; update(s: number): void; relight(): void; /** Metres of rock over the land at a place beside the road, for whoever plants there. */ covered(x: number, z: number): boolean; /** Height of the rock at a place, null where there is only land, NaN where it is too steep to stand. */ top(x: number, z: number, steep?: number): number | null; /** Height of what is really drawn there, rock or the land that was lowered under it. NaN on the very edge of a block. */ stand(x: number, z: number): number; /** Where the swell breaks, for water.ts. */ surf: { map: THREE.Texture; area: { x: number; z: number; size: number } }; material: THREE.Material; stats: Record<string, number>; dispose(): void }

/** Squares of a metre that are taken, one bit each. A Set of numbers holds the same and is asked ten times as slowly. */
class Cells {
  constructor(private bits = new Uint8Array(4000 * 4000 / 8)) {}
  add(c: number) { this.bits[c >> 3]! |= 1 << (c & 7) }
  has(c: number) { return ((this.bits[c >> 3]! >> (c & 7)) & 1) === 1 }
  copy() { return new Cells(this.bits.slice()) }
}

// ---- Rays up the slope ------------------------------------------------------

const STEP = 0.5
/** A line up the slope. c: metre of the pile at every half metre, only ever growing. */
interface Ray { x: number; z: number; dx: number; dz: number; u: number; c: Float32Array; foot: number; /** How far the rock may stand out over its foot. */ out: number; /** Loops and ends: 1 full, 0 nothing. */ full: number }
const flatBed = (x: number, z: number) => bedding(x, 0, z)
/** height: of the ground along the ray, metres into the hill. Ends where the ground does not climb any more. */
function ray(x: number, z: number, dx: number, dz: number, u: number, long: number, height: (d: number, x: number, z: number) => number, out: number, full = 1, stop?: (x: number, z: number) => boolean): Ray {
  const n = Math.ceil(long / STEP) + 1, c = new Float32Array(n); let top = -1e9, last = 0
  for (let i = 0; i < n; i++) { const d = i * STEP, px = x + dx * d, pz = z + dz * d; if (i && stop?.(px, pz)) break; const v = height(d, px, pz) + flatBed(px, pz); if (v > top) { top = v; if (i && v > c[i - 1]! + 0.12) last = i } c[i] = top; if (i - last > (top - c[0]! > 5 ? 11 : 64)) break; last = Math.max(last, 0); c[i] = top; if (i === n - 1) last = Math.max(last, i) }
  return { x, z, dx, dz, u, c: c.slice(0, Math.max(2, last + 1)), foot: c[0]!, out, full }
}
/** Metres into the hill where the ground reaches a metre of the pile. */
function reach(r: Ray, v: number) { const c = r.c, n = c.length - 1; if (v <= c[0]!) return 0; if (v >= c[n]!) return n * STEP; let a = 0, b = n; while (b - a > 1) { const m = (a + b) >> 1; if (c[m]! < v) a = m; else b = m } return (a + (v - c[a]!) / Math.max(1e-6, c[b]! - c[a]!)) * STEP }

// ---- From rays to rock ------------------------------------------------------

/** Threes of numbers between -1 or 0 and 1, one byte each, with a fourth so that they lie well. */
function bytes(l: ArrayLike<number>, by: 127 | 255) { const w = by === 127 ? 3 : 4, n = l.length / w, o = by === 127 ? new Int8Array(n * 4) : new Uint8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < w; k++) o[i * 4 + k] = Math.round(Math.max(by === 127 ? -1 : 0, Math.min(1, l[i * w + k]!)) * by); return new THREE.BufferAttribute(o, 4, true) }

class Shape {
  p: number[] = []; uv: number[] = []; a: number[] = []; idx: number[] = []; /** Which part of the picture the next corners take, 0 to 1. */ pick = 0.5
  /** u, v: place in the picture. open: share of the sky. soil: 0 rock, 1 ledge. hard: of the bed. */
  put(x: number, y: number, z: number, u: number, v: number, open: number, soil: number, hard: number) { this.p.push(x, y, z); this.uv.push(u, v); this.a.push(open, soil, hard, this.pick); return this.p.length / 3 - 1 }
  quad(a: number, b: number, c: number, d: number) { const p = this.p, flat = (i: number, j: number) => Math.abs(p[i * 3]! - p[j * 3]!) + Math.abs(p[i * 3 + 1]! - p[j * 3 + 1]!) + Math.abs(p[i * 3 + 2]! - p[j * 3 + 2]!) < 0.02; if (!flat(a, b) || !flat(b, d)) if (!flat(a, d)) this.idx.push(a, b, d); if (!flat(c, d) || !flat(a, c)) if (!flat(a, d)) this.idx.push(a, d, c) }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('aRock', bytes(this.a, 255)); g.setIndex(this.idx); g.computeVertexNormals(); g.setAttribute('normal', bytes(g.getAttribute('normal').array, 127)); g.computeBoundingSphere(); this.p = []; this.uv = []; this.a = []; return g }
  get triangles() { return this.idx.length / 3 }
}

/** No face falls farther back than this, and a third of a metre. Behind that the ledge of the bed below has ended, and one looked through the gap into the hollow hill. */
const DEEP = -0.3
interface Run { name: string; rays: Ray[]; loop: boolean; seed: number; /** Strength of the broken front, 1 near the road. */ rough: number; ledges: boolean; /** Rock everywhere, not only where the slope is steep. */ solid: boolean }
/** du: metres between corners along the wall, dv: up it. */
const LEVELS = [{ du: 0.6, dv: 0.62 }, { du: 1.5, dv: 1.7 }, { du: 3.6, dv: 6 }] as const

/** Buttresses and gullies: metres out (+) or in, the same for all beds, with fissures that cut through many of them. */
function big(u: number, v: number, seed: number) {
  const lean = u + v * 0.22 * (noise(u / 60, 3, seed) || 0), a = noise(lean / 19, v / 46, seed + 1) * 1.7 + noise(lean / 7.3, v / 17, seed + 2) * 0.75, i = Math.floor(lean / 17)
  let cut = 0; for (let k = i - 1; k < i + 2; k++) { if (hash(k, seed, 61) < 0.35) continue; const at = (k + 0.15 + 0.7 * hash(k, seed, 62)) * 17, w = 0.5 + 1.1 * hash(k, seed, 63), d = Math.abs(lean - at) / w; if (d < 1) cut = Math.max(cut, (1 - d) * (0.8 + 1.3 * hash(k, seed, 64))) }
  return { out: a * 1.15 - cut, dark: clamp(cut * 0.5 + Math.max(0, -a) * 0.16) }
}

/** Where a slab has come off: metres missing. The same for all beds between two heights, and always whole blocks. */
function fallen(u: number, v: number, seed: number) {
  let o = 0; const i = Math.floor(u / 34); for (let k = i - 1; k < i + 2; k++) { if (hash(k, seed, 71) < 0.3) continue; const at = (k + 0.2 + 0.6 * hash(k, seed, 72)) * 34, half = 3 + 6 * hash(k, seed, 73), q = Math.floor(v / 16), from = (q + 0.5 * hash(k, q, seed + 74)) * 16, high = 4 + 10 * hash(k, q, seed + 75); if (Math.abs(u - at) < half * (0.8 + 0.4 * hash(Math.floor(v / 2.2), k, 77)) && v > from && v < from + high) o = Math.max(o, 0.7 + 1.3 * hash(k, q, seed + 76)) }
  return o
}

/** Called with every place that rock covers, while the middle shapes are built. */
let hides: ((x: number, z: number) => void) | null = null
function rock(run: Run, u0: number, u1: number, level: number, ledges: Ledge[] | null, g = new Shape()): Shape {
  const { rays: R, seed } = run, { du, dv } = LEVELS[level]!, n = R.length; if (n < 2) return g
  const first = Math.max(0, R.findIndex((r) => r.u >= u0) - 1); let last = first; while (last < n - 1 && R[last]!.u < u1) last++; if (last === first) return g
  let lo = 1e9, hi = -1e9; for (let i = first; i <= last; i++) { lo = Math.min(lo, R[i]!.c[0]!); hi = Math.max(hi, R[i]!.c[R[i]!.c.length - 1]!) }
  const N = last - first + 1, D = new Float32Array(N), Va = new Float32Array(N), Vb = new Float32Array(N), B = new Float32Array(N), Vs = new Float32Array(N), owed = new Float32Array(N), most = 1.9, P = [0, 0, 0]
  // Where the face of the bed below ends: a bed hangs over it by a hand or two, never by an arm. Black slots were what one saw under such roofs.
  const G = 0.5, under = new Float32Array(Math.ceil((u1 - u0) / G) + 3).fill(-9), now = under.slice(), rear = under.slice().fill(-9), rearNow = rear.slice(), spot = (u: number) => Math.max(0, Math.min(under.length - 1, Math.round((u - u0) / G))), below = (u: number) => under[spot(u)]!
  for (let k = bedAt(lo), end = bedAt(hi); k <= end; k++) {
    const b = bed(k), t = b.to - b.from, hard = b.hard; let any = false; under.set(now); rear.set(rearNow)
    for (let i = 0; i < N; i++) {
      const r = R[first + i]!, c = r.c, top = c[c.length - 1]!, v1 = Math.min(b.to, top), v0 = clamp(b.from, c[0]!, top), x1 = reach(r, v1), x0 = reach(r, v0), span = x1 - x0
      // On gentle ground only the upper edge of a hard bed looks out of the soil, and not everywhere.
      const far = run.solid ? 9 : 1.3 + 2.1 * hard, show = run.solid ? 1 : clamp(1.35 - span / (far * 1.7) + noise(r.u / 21, k * 1.7, seed + 9) * 1.2, 0, 1)
      // What the slope goes back and no ledge has taken yet: the face stays that far in front of the land.
      const own = owed[i]!, steep = span < far; let back = 0; if (steep) { const w = smooth(noise(r.u / 17 + k * 5.3, k * 2.9, seed + 31) * 2.8 + (hard > 0.5 ? 0.42 : -0.1)); back = Math.max((own + span) * w, own + span - most); owed[i] = (own + span - back) * smooth(show * 2.2 - 0.35) } else owed[i] = 0
      D[i] = steep ? x0 - own : x1 - Math.min(span, far); Va[i] = own > 0.02 ? v0 - 0.14 : Math.min(v0, c[Math.max(0, Math.min(c.length - 1, Math.floor(D[i]! / STEP)))]!) - (v0 > c[0]! + 0.01 ? 0.12 : 0.9); Vb[i] = v1; B[i] = steep ? D[i]! + back : x1; Vs[i] = (v1 - v0 > 0.22 ? 1 : 0) * smooth(show * 2.2 - 0.35) * r.full; if (Vs[i]! > 0.05) any = true
    }
    if (!any) continue
    // Where the foot of a bed jumps from ray to ray, it reaches down to the lower one: a slanting edge between the two left a black triangle open.
    { let a = Va[0]!; for (let i = 0; i < N; i++) { const b = Va[i]!; Va[i] = Math.max(b - 3, Math.min(a, b, Va[Math.min(N - 1, i + 1)]!)); a = b } }
    let since = -1e9, mark = g.idx.length, end: (() => void) | null = null
    // A piece of a bed closes at both ends, and one that is shorter than an arm is no bed at all.
    const stop = (u: number) => { if (end) { end(); end = null } if (u - since < 1.7) g.idx.length = mark; since = NaN }
    // Joints. Soft beds crumble in small pieces, hard ones in blocks as long as they are high and longer.
    const cutStart = Math.floor((R[first]!.u - 9) / 6) * 6; let q = 0, cell = Math.floor(cutStart / 6), ua = cell * 6 + 6 * 0.5 * hash(cell, k, 11), ub = ua
    const next = () => { for (;;) { q++; const w = clamp((t + 0.5) * (0.6 + 4 * hash(cell, k, 20 + q) ** 1.7), 0.9, 11); if (ub + w < cell * 6 + 6 * (q === 1 ? 1.6 : 1.3)) return ub + w; cell++; q = 0; const e = cell * 6 + 3 * hash(cell, k, 11) + 1.5; if (e > ub + 0.7) return e } }
    let id = 0
    for (;;) {
      // The picture goes on over closed joints and begins anew every twenty metres or so, always at a joint.
      ua = ub; ub = next(); id = cell * 9 + q; g.pick = hash(Math.floor((ua + 60 * hash(k, seed, 12)) / 23), k, seed + 13); if (ua >= u1) break; if (ub <= u0) continue; if (since === -1e9 && u0 <= R[first]!.u) since = u0
      // Here the joints stand open and there the wall is one piece.
      const loose = smooth(noise((ua + ub) / 26, b.from / 7, seed + 21) * 2.2 + 0.42), wide = ub - ua, um = (ua + ub) / 2, way = hash(id, k, 31) < 0.5 ? -1 : 1, gone = t > 1.6 && hash(id, k, 32) < 0.05 ? 0.25 + 0.3 * hash(id, k, 33) : 0, own = ((hash(id, k, 34) - 0.45) * 0.42 - gone) * (0.35 + 0.65 * hard) * clamp(t / 1.7, 0.3, 1) * run.rough * (0.12 + 0.88 * loose), turn = clamp(t / 1.4, 0.3, 1) * ((way * (0.04 + 0.11 * hash(id, k, 35)) * (0.2 + 0.8 * loose)) / Math.max(1, wide * 0.45)) * run.rough, lean = (hash(id, k, 36) - 0.35) * 0.2, chop0 = hash(id, k, 37) < 0.3 ? hash(id, k, 38) * 0.42 * Math.min(t, 3) : 0, slab = fallen(um, (b.from + b.to) / 2, seed) * run.rough, soft = (hard - 0.5) * 0.95 * (0.4 + 0.6 * smooth(0.5 + noise(um / 24, k, seed + 33) * 1.4))
      const from = Math.max(ua, u0), to = Math.min(ub, u1), cols = Math.max(1, Math.ceil((to - from) / du)), rise = Math.max(1, Math.round(t / dv)); let j = 0, before: number[] | null = null, wasWhole = true, lidA = 0
      for (let ci = 0; ci <= cols; ci++) {
        const u = from + ((to - from) * ci) / cols; while (j < N - 2 && R[first + j + 1]!.u < u) j++
        const r = R[first + j]!, e = R[first + j + 1]!, f = clamp((u - r.u) / Math.max(1e-3, e.u - r.u)), mix = (a: Float32Array) => a[j]! + (a[j + 1]! - a[j]!) * f, live = mix(Vs), va = mix(Va), vb0 = mix(Vb), d0 = mix(D), db = mix(B), bx = r.x + (e.x - r.x) * f, bz = r.z + (e.z - r.z) * f, foot = r.foot + (e.foot - r.foot) * f, room = r.out + (e.out - r.out) * f; let dx = r.dx + (e.dx - r.dx) * f, dz = r.dz + (e.dz - r.dz) * f; const l = 1 / Math.hypot(dx, dz); dx *= l; dz *= l
        const chop = chop0 * smooth((db - d0 - 0.7) / 0.9), vb = Math.max(va + 0.05, vb0 - chop - (level < 2 ? 0.16 * hash(Math.floor(u * 1.3), k, 41) : 0)), w = big(u, (va + vb) / 2, seed), base = 0.3 + w.out * (run.rough * 0.5 + 0.5) + own + turn * (u - um) - slab + soft, sink = live < 0.98 ? (1 - live) * (t + 0.6) : 0, edge = Math.min(u - ua, ub - u), worn = level < 2 ? (0.08 + 0.12 * hash(id, k, 53)) * Math.exp(-edge / 0.2) : 0
        const at = (v: number, d: number, open: number, soil: number, on = 0, along = 0) => { let x = bx + dx * d, z = bz + dz * d; const y = v - flatBed(x, z) - sink; P[0] = x; P[1] = y; P[2] = z; return g.put(x, y, z, u + along, v + on, open * (1 - w.dark), soil, hard) }
        const ledge = below(u), over = ledge < -8 ? 9 : Math.max(Math.min(DEEP - 0.35, d0 - rear[spot(u)]! + 0.35), d0 - ledge + 0.14 + 0.16 * hash(id, k, 54)), outAt = (v: number) => { let o = base + lean * (v - (va + vb) / 2) - worn; if (level < 2) { o += planes(u / 2.6 + k * 3.7, v / 1.9, seed + 100) * 0.62 * run.rough; if (t > 2) o += planes(u / 6.3 + k * 1.7, v / 4.4, seed + 180) * 1.15 * run.rough } if (level === 0) o += planes(u / 0.85 + k * 1.3, v / 0.62, seed + 140) * 0.17; const lim = room + Math.max(0, v - foot - 2.6) * 0.16; if (o < DEEP) o = DEEP - 0.35 * Math.tanh((DEEP - o) / 0.35); return Math.min(o, lim, over) }
        // Rays that meet or part would fold the bed or pull it into splinters.
        const tx = e.x - r.x, tz = e.z - r.z, tl = tx * tx + tz * tz, near = 1 + ((e.dx * D[j + 1]! - r.dx * D[j]!) * tx + (e.dz * D[j + 1]! - r.dz * D[j]!) * tz) / tl, inner = 1 + ((e.dx * B[j + 1]! - r.dx * B[j]!) * tx + (e.dz * B[j + 1]! - r.dz * B[j]!) * tz) / tl
        const whole = near > 0.2 && inner > 0.08 && near < 4 && Math.abs(D[j]! - D[j + 1]!) < 5 && Math.abs(B[j]! - B[j + 1]!) < 8 && Math.abs(Vb[j]! - Vb[j + 1]!) < 4.5 && Math.abs(Va[j]! - Va[j + 1]!) < 4.5
        // Where the slope only jumps back, the face goes on across the jump: the end of a bed is a wall too, and no hole.
        const front1 = whole || (near > 0.2 && near < 12 && Math.abs(D[j]! - D[j + 1]!) < 13)
        const col: number[] = [], o0 = outAt(va + 0.1), face = rise + 1 + (level < 2 ? 1 : 0)
        if (level < 2) col.push(at(va, d0 - o0 + 1.5, 0.42, 0, -1.5))
        let oTop = 0; for (let i = 0; i <= rise; i++) { const h = i / rise, v = va + (vb - va) * h, o = outAt(v); oTop = o; col.push(at(i === rise ? v - 0.05 * t : v, d0 - o, (0.52 + 0.48 * smooth(h * 2.2)), 0)) }
        // The edge breaks back, then the ledge runs into the foot of the next bed.
        if (front1 && live > 0.3) for (let q = spot(u - (ci ? (to - from) / cols : 0)), e = spot(u); q <= e; q++) { now[q] = d0 - oTop; rearNow[q] = db + 0.95 } const back = db + 0.95, front = d0 - oTop, lip = Math.min(0.14 + 0.2 * hash(Math.floor(u * 1.7), k, 43), Math.max(0.05, (back - front) * 0.3)); if (level < 2) col.push(at(vb + 0.02, front + lip, 1, 0.55))
        const deep = back - front - lip, vi = Math.max(vb, vb0 - chop * 0.5); if (level === 1) col.push(at(vb + (vi - vb) * 0.8 + 0.06, front + lip + Math.min(1.1, deep * 0.4), 0.95, 1, Math.min(1.1, deep * 0.4))); if (level === 0) { const j = clamp(deep * 0.5); col.push(at(vb + (vi - vb) * 0.8 + (0.12 * noise(u / 1.1, k, 7) + 0.09 * planes(u / 1.4, k, 7)) * j + 0.05, front + lip + deep * 0.3, 0.95, 1, deep * 0.3), at(vi + (0.14 * noise(u / 1.3, k, 8) + 0.1 * planes(u / 1.2, k, 8) + 0.1) * j + 0.08, front + lip + deep * 0.65, 0.85, 1, deep * 0.65)) } col.push(at(vi + 0.16, back, 0.5, 1, deep))
        if (ledges && run.ledges && live > 0.6 && deep > 0.75 && ci && whole) { const d = front + lip + (deep - 0.9) * (0.25 + 0.5 * hash(ci, k, 48)); at(vi + 0.04, d, 1, 1); g.p.length -= 3; g.uv.length -= 2; g.a.length -= 4; ledges.push({ x: P[0]!, y: P[1]!, z: P[2]!, wide: deep - 0.7, nx: -dx, nz: -dz, hill: false }) }
        if (hides && live > 0.7 && whole) for (let d = front + 0.3; d < back - 0.2; d += 0.8) hides(bx + dx * d, bz + dz * d)
        // Where the slope bends away under a corner, the bed ends.
        const on = front1 && live > 0.04, cap = (way: number) => { if (level > 1) return; const a: number[] = [], b: number[] = [], o = level < 2 ? 1 : 0; for (let i = 0; i <= rise; i++) { const p = col[i + o]! * 3, v = va + ((vb - va) * i) / rise; a.push(g.put(g.p[p]!, g.p[p + 1]!, g.p[p + 2]!, u, v, 0.85, 0, hard)); b.push(at(v, Math.max(d0 + 1.2, back), 0.5, 0, 0, way * 1.5)) } for (let i = 1; i <= rise; i++) way < 0 ? g.quad(b[i - 1]!, a[i - 1]!, b[i]!, a[i]!) : g.quad(a[i - 1]!, b[i - 1]!, a[i]!, b[i]!) }
        if (!on) { if (since === since) stop(u); before = null } else { if (since !== since) { since = u; mark = g.idx.length; cap(-1) } end = () => cap(1) }
        if (before) { const n = whole && wasWhole ? col.length : face; for (let i = 1; i < n; i++) g.quad(before[i - 1]!, col[i - 1]!, before[i]!, col[i]!)
          // Where the ledge would fold, a short flat lid closes the top all the same.
          if (n === face && level < 2) { const a = face - 1; if (lidA) { const p = at(vb - 0.02, front + Math.min(1.2, back - front), 0.7, 1, 1), q = lidA; g.quad(before[a]!, col[a]!, q, p) } } } lidA = level < 2 ? at(vb - 0.02, front + Math.min(1.2, back - front), 0.7, 1, 1) : 0
        // The side of a block that stands out farther than its neighbour.
        if (level < 2 && on && ((ci === 0 && from === ua) || (ci === cols && to === ub))) { const s: number[] = []; for (let i = 0; i <= rise; i++) { const v = i === rise ? vi + 0.12 : va + ((vb - va) * i) / rise, d = Math.max(d0 + 0.7, back - 0.05); s.push(at(v, d, 0.5, 0, 0, (ci === 0 ? -1 : 1) * (d - d0 + outAt(v)))) } const o = level < 2 ? 1 : 0; for (let i = 1; i <= rise; i++) ci === 0 ? g.quad(s[i - 1]!, g.put(g.p[col[i - 1 + o]! * 3]!, g.p[col[i - 1 + o]! * 3 + 1]!, g.p[col[i - 1 + o]! * 3 + 2]!, u, va + ((vb - va) * (i - 1)) / rise, 0.85, 0, hard), s[i]!, g.put(g.p[col[i + o]! * 3]!, g.p[col[i + o]! * 3 + 1]!, g.p[col[i + o]! * 3 + 2]!, u, va + ((vb - va) * i) / rise, 0.85, 0, hard)) : g.quad(g.put(g.p[col[i - 1 + o]! * 3]!, g.p[col[i - 1 + o]! * 3 + 1]!, g.p[col[i - 1 + o]! * 3 + 2]!, u, va + ((vb - va) * (i - 1)) / rise, 0.85, 0, hard), s[i - 1]!, g.put(g.p[col[i + o]! * 3]!, g.p[col[i + o]! * 3 + 1]!, g.p[col[i + o]! * 3 + 2]!, u, va + ((vb - va) * i) / rise, 0.85, 0, hard), s[i]!) }
        before = on ? col : null; wasWhole = whole
      }
    }
  }
  return g
}

// ---- Loose blocks -----------------------------------------------------------

/** A block broken along planes, sides about 1 m, flat ones lie along the beds. Corners belong to one face each, so the edges stay sharp. */
function block(seed: number, fine: number, flat: number, broken = 0): { p: Float32Array; n: number } {
  const s = new THREE.IcosahedronGeometry(1, fine), p = s.getAttribute('position').array as Float32Array, k: number[][] = []
  for (let i = 0; i < 13; i++) { const a = hash(i, seed, 1) * 6.283, y = hash(i, seed, 2) * 2 - 1, q = Math.sqrt(1 - y * y); k.push([Math.cos(a) * q, y, Math.sin(a) * q, 0.62 + 0.3 * hash(i, seed, 3)]) }
  k.push([0, 1, 0, 0.72], [0, -1, 0, 0.72], [1, 0, 0, 0.85], [-1, 0, 0, 0.8]); const o = new Float32Array(p.length), sx = 0.8 + 0.5 * hash(seed, 1, 9), sz = 0.7 + 0.4 * hash(seed, 2, 9)
  for (let i = 0; i < p.length; i += 3) { const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!; let r = 1.15; for (const [a, b, c, d] of k) { const w = a! * x + b! * y + c! * z; if (w > 0.05) r = Math.min(r, d! / w) } r *= 1 + 0.05 * (hash(Math.round(x * 40), Math.round(y * 40), Math.round(z * 40)) - 0.5); if (broken) { const h = y * r * 3.1 + seed, i = Math.floor(h), a = Math.atan2(z, x) * 1.9; r *= 1 + broken * ((hash(i, seed, 4) - 0.5) * 0.3 + (hash(i, Math.floor(a + hash(i, seed, 6) * 3), 5) - 0.5) * 0.22 + planes(a * 1.6, h * 0.9, seed + 50) * 0.3) } o[i] = x * r * sx * 0.62; o[i + 1] = y * r * flat * 0.62; o[i + 2] = z * r * sz * 0.62 }
  return { p: o, n: o.length / 3 }
}
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), W = new THREE.Vector3()

/** Many blocks in one shape. They are most of what the rock takes of the memory, so their corners lie in 16 bits: the shape has its own middle and size, which add() gives to the mesh. */
class Heap {
  p: number[] = []; n: number[] = []; uv: number[] = []; a: number[] = []; count = 0; triangles = 0
  add(b: { p: Float32Array; n: number }, s: Stone, seed: number, open: number) {
    // They lie on their flat side, tipped a little, most of them with the dip.
    E.set((hash(seed, 1, 71) - 0.5) * 0.7 - 0.24, hash(seed, 2, 71) * 6.283, (hash(seed, 3, 71) - 0.5) * 0.6); M.compose(V.set(s.x, s.y, s.z), Q.setFromEuler(E), W.setScalar(s.size)); const hard = 0.35 + 0.6 * hash(seed, 4, 71), at = hash(seed, 5, 71) * 14 - 7, up = ((hash(seed, 5, 71) * 23.8) % 14) - 7, q = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), nn = new THREE.Vector3()
    for (let i = 0; i < b.n; i += 3) {
      const f = [q, c, d]; f.forEach((v, j) => v.fromArray(b.p, (i + j) * 3)); nn.crossVectors(W.copy(c).sub(q), V.copy(d).sub(q)).normalize(); const ax = Math.abs(nn.x) > Math.abs(nn.z) && Math.abs(nn.x) > Math.abs(nn.y) ? 0 : Math.abs(nn.y) > Math.abs(nn.z) ? 1 : 2
      nn.transformDirection(M); for (const v of f) { this.uv.push(at + (ax === 0 ? v.z : v.x) * s.size, up + (ax === 1 ? v.z : v.y) * s.size); const low = v.y; V.copy(v).applyMatrix4(M); this.p.push(V.x, V.y, V.z); this.n.push(nn.x, nn.y, nn.z); this.a.push(open * (0.55 + 0.45 * smooth((low + 0.25) * 1.8)), 0, hard, hash(seed, 6, 71)) }
    }
    this.count++
  }
  build() {
    const g = new THREE.BufferGeometry(), p = this.p, n = p.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k]!, p[i]!); hi[k] = Math.max(hi[k]!, p[i]!) }
    const mid = lo.map((v, k) => (v + hi[k]!) / 2), size = Math.max(...lo.map((v, k) => hi[k]! - v)) / 2 + 0.01, at = new Int16Array(n * 4), uv = new Uint16Array(n * 2)
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) at[i * 4 + k] = Math.round(((p[i * 3 + k]! - mid[k]!) / size) * 32767); for (let k = 0; k < 2; k++) uv[i * 2 + k] = THREE.DataUtils.toHalfFloat(this.uv[i * 2 + k]!) }
    g.setAttribute('position', new THREE.BufferAttribute(at, 4, true)); g.setAttribute('normal', bytes(this.n, 127)); g.setAttribute('uv', new THREE.Float16BufferAttribute(uv, 2)); g.setAttribute('aRock', bytes(this.a, 255)); g.computeBoundingSphere()
    this.triangles = n / 3; this.p = []; this.n = []; this.uv = []; this.a = []; g.userData.place = new THREE.Matrix4().makeScale(size, size, size).setPosition(mid[0]!, mid[1]!, mid[2]!); g.userData.mid = new THREE.Vector3(...mid as [number, number, number]); return g
  }
}

// ---- Skin -------------------------------------------------------------------

const VERT = /* glsl */ `
#include <common>
attribute vec4 aRock; varying highp vec3 vAt; varying vec2 vLie; varying vec3 vRock, vUp; flat varying float vPick;`
const FRAG = /* glsl */ `
#include <common>
varying highp vec3 vAt; varying vec2 vLie; varying vec3 vRock, vUp; flat varying float vPick; uniform sampler2D tC0, tC1, tM0, tM1, tMacro; uniform float uS0, uS1; uniform vec4 uReal; uniform vec3 uEye2;
vec3 gN; float gR, gA; ${ROCK} ${PLY}`
const COLOR = /* glsl */ `
{
  vec3 F = normalize(cross(dFdx(vAt), dFdy(vAt))); vec3 S = normalize(vUp); // What one sees faces the eye, whichever way round the triangle was put.
  if (dot(F, uEye2 - vAt) < 0.) F = -F; if (dot(F, S) < 0.) S = -S; float dist = distance(vAt, uEye2);
  // Between the round corners of the shape and its true faces, rock wants the faces.
  vec3 N = normalize(mix(S, F, .55 * smoothstep(260., 60., dist) + .2)); vec2 q = vAt.xz;
  vec4 m1 = texture2D(tMacro, mat2(.829, .559, -.559, .829) * q / 67. + vAt.y / 71.), m2 = texture2D(tMacro, vec2(q.x + q.y, vAt.y * 1.3) / 13.7 + .3), m3 = texture2D(tMacro,
  #ifdef LONE
  vec2((q.x + q.y) / 37., vAt.y / 52.)
  #else
  vec2(vLie.x / 41., vAt.y / 70.)
  #endif
  ); float n = m1.g * .45 + m2.g * .55 - .5, y = vAt.y;
  #ifdef LONE
  float bv = bedding(vAt), wz = smoothstep(.32, .68, S.z * S.z / max(S.x * S.x + S.z * S.z, 1e-4)); vec2 ua = vec2(q.y, bv) / 14., ub = vec2(q.x, bv) / 14.; Ply p = strataPly(ua, dFdx(ua), dFdy(ua), dist, vPick + m1.r * 2.4), p2 = strataPly(ub + .37, dFdx(ub), dFdy(ub), dist, vPick + m1.r * 2.4); p.c = mix(p.c, p2.c, wz); p.s = mix(p.s, p2.s, wz); p.r = mix(p.r, p2.r, wz); p.h = mix(p.h, p2.h, wz); p.ao = mix(p.ao, p2.ao, wz);
  #else
  vec2 uv = vLie / 14.; Ply p = strataPly(uv, dFdx(uv), dFdy(uv), dist, vPick);
  #endif
  if (dist < 26.) { vec2 k = vLie.yx / 14. * 2.63 + .37; vec4 d = texture2D(tStrM, k), c = texture2D(tStrC, k); float w = .5 * smoothstep(26., 8., dist); p.s += (d.xy * 2. - 1.004) * 1.1 * w; p.c *= mix(vec3(1.), c.rgb / vec3(.115, .1, .083), w * .55); }
  #ifdef LONE
  // The beds themselves, finer than the shape can show them, with a dark line where a hard one stands over a soft one.
  float bw = bv + (m2.g - .5) * .9, hard = texture2D(tBeds, vec2(bw / 256., .5)).r, thin = texture2D(tBeds, vec2(bw / 41., .5)).r, gap = clamp((texture2D(tBeds, vec2((bw + .5) / 256., .5)).r - hard) * 2.4 + (texture2D(tBeds, vec2((bw + .12) / 41., .5)).r - thin) * 1.1, 0., .55) * smoothstep(.9, .6, S.y); hard = clamp(hard * .72 + thin * .4 - .06 + (m1.g - .5) * .3, 0., 1.);
  #else
  float hard = vRock.z, gap = 0.;
  #endif
  float stain = smoothstep(.5, .78, m1.a * .5 + m3.b * .5) * .6; vec3 want = bedTone(hard, stain) * (.82 + m1.b * .34) * (1. - gap);
  want *= mix(1., .62, smoothstep(.55, .85, m3.b) * smoothstep(.5, .1, N.y)); want = mix(want, want * vec3(.86, .88, .76), smoothstep(8., 30., y) * m2.a * .6);
  float tide = y + n * 3.; want = mix(want, vec3(.3, .275, .235), smoothstep(6.5, 3.4, tide) * .4); want *= mix(1., .46, smoothstep(2.3, 1., y + n * 1.6));
  vec3 c = strataTone(p.c, want, .5) * mix(.55, 1.05, p.ao); float r = mix(.72, 1., p.r) * mix(1., .62, smoothstep(1.9, .7, y + n * 1.6)), ao = mix(.45, 1., p.ao);
  #ifdef LONE
  // Birds sit on the ledges up there.
  { float drip = texture2D(tMacro, vec2((q.x + q.y) / 7.3, y / 26.)).g; want = mix(want, vec3(.46, .44, .39), smoothstep(.5, .72, drip * .6 + m2.r * .4) * smoothstep(9., 24., y) * .32); c = strataTone(p.c, want, .5) * mix(.55, 1.05, p.ao); }
  #endif
  // The tangents of the picture: along the wall and up the beds.
  vec3 T = normalize(cross(vec3(0., 1., 0.), N) + vec3(1e-4)), U = cross(N, T); 
  #ifdef LONE
  float side = wz > .5 ? T.x : T.z;
  #else
  float side = dot(dFdx(vAt), T) * dFdx(vLie.x) + dot(dFdy(vAt), T) * dFdy(vLie.x);
  #endif
  if (side < 0.) T = -T;
  vec3 B = normalize(N - (T * p.s.x + U * p.s.y) * .8);
  // Ledges hold earth, gravel and dry grass where they are flat enough, except where the sea reaches them.
  float lie = vRock.y * smoothstep(.55, .8, N.y + n * .25) + smoothstep(.72, .93, N.y + n * .3) * .75; float soil = smoothstep(.3, .75, lie + n * .7) * smoothstep(3.5, 8., y - n * 5.);
  if (soil > .01) {
    float lush = smoothstep(.35, .75, m1.r * .6 + m2.r * .6 - .15); Ply a = ply(tC1, tM1, uS1, q / 1.9, dFdx(q) / 1.9, dFdy(q) / 1.9, dist, m1.r * 5.), g = ply(tC0, tM0, uS0, q / 1.5, dFdx(q) / 1.5, dFdy(q) / 1.5, dist, m1.r * 5.); g.s *= .5; g.ao = mix(1., g.ao, .5);
    float gw = smoothstep(.44, .62, m2.b * .6 + m3.r * .3 + soil * .14 + (g.h - .5) * .4) * .8; vec3 e = toned(tC1, a.c, bedTone(hard, .3) * vec3(.88, .83, .76), .5), f = toned(tC0, g.c, mix(vec3(.215, .172, .1), vec3(.125, .122, .06), lush), .6);
    float w = smoothstep(.35, .65, soil + (.5 - p.h) * .5); c = mix(c, mix(e, f, gw), w); vec2 sl = mix(a.s, g.s, gw); B = normalize(mix(B, normalize(N - vec3(sl.x, 0., sl.y) * .8), w)); r = mix(r, 1., w); ao = mix(ao, mix(a.ao, g.ao, gw), w);
  }
  float wet = uReal.x; c *= 1. - wet * .42; r = mix(r, .55, wet * .6);
  gN = B; gR = r; float sky = mix(.62, 1., vRock.x); gA = sky * mix(.7, 1., ao); diffuseColor.rgb = c * mix(.72, 1., sky);
}`

/** One material for all rock that is not land. */
function skin(ctx: Ctx, lone = false) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }), sets = (['grass', 'dirt-stony'] as const).map((n) => tileSet(n)), s0 = strata(), beds = new THREE.DataTexture(Uint8Array.from(HARD, (v) => v * 255), HARD.length, 1, THREE.RedFormat); beds.needsUpdate = true
  m.shadowSide = THREE.DoubleSide; if (lone) m.defines!.LONE = ''
  m.onBeforeCompile = (s, r) => {
    useRenderer(r); Object.assign(s.uniforms, sharedUniforms({ value: new THREE.Vector4() }), { tStrC: s0.c, tStrM: s0.m, tBeds: { value: beds }, uEye2: { value: ctx.camera.position } }); sets.forEach((q, i) => { s.uniforms[`tC${i}`] = q.color; s.uniforms[`tM${i}`] = q.map; s.uniforms[`uS${i}`] = q.slope })
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.)).xyz; vLie = uv; vRock = aRock.xyz; vPick = floor(aRock.w * 255. + .5); vUp = mat3(modelMatrix) * normal;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAG).replace('#include <color_fragment>', COLOR).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);').replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{ vec3 a = reflectedLight.indirectDiffuse, b = reflectedLight.indirectSpecular; reflectedLight.indirectDiffuse = mix(a, dot(a, vec3(.3, .6, .1)) * vec3(1.09, .99, .91), .6); reflectedLight.indirectSpecular = mix(b, dot(b, vec3(.3, .6, .1)) * vec3(1.05, 1., .93), .7); }\nreflectedLight.indirectDiffuse *= gA; reflectedLight.indirectSpecular *= gA * gA;\n#if NUM_SUN_LIGHTS > 0\n{ vec3 sd = (vec4(sunLights[0].direction, 0.) * viewMatrix).xyz, sh = normalize(vec3(sd.x, 0., sd.z) + 1e-5); float turned = 1. - max(0., dot(gN, sd)); reflectedLight.indirectDiffuse += sunLights[0].color * vec3(1., .86, .7) * diffuseColor.rgb * (.075 * turned * smoothstep(1., .2, abs(gN.y)) * (.45 + .55 * vRock.x)); }\n#endif')
  }
  m.customProgramCacheKey = () => 'realcliff' + (lone ? 1 : 0)
  return m
}

// ---- Where the rock stands --------------------------------------------------

const CHUNK = 36
type LiveLand = CoastLand & { height(x: number, z: number): number }

/** Lines of one height through the land, joined up, about 3 m from corner to corner. */
function contours(land: LiveLand, level: number, x0: number, z0: number, x1: number, z1: number): [number, number][][] {
  const C = 3, nx = Math.floor((x1 - x0) / C), nz = Math.floor((z1 - z0) / C), h = new Float32Array((nx + 1) * (nz + 1)), seg = new Map<number, [number, number][]>(), at = (i: number, j: number) => h[j * (nx + 1) + i]!; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) h[j * (nx + 1) + i] = land.height(x0 + i * C, z0 + j * C) - level + 1e-4
  const pt = new Map<number, [number, number]>(), key = (i: number, j: number, up: number) => (j * (nx + 1) + i) * 2 + up, cross = (i: number, j: number, up: number) => { const k = key(i, j, up); if (!pt.has(k)) { const a = at(i, j), b = up ? at(i, j + 1) : at(i + 1, j), f = a / (a - b); pt.set(k, [x0 + (i + (up ? 0 : f)) * C, z0 + (j + (up ? f : 0)) * C]) } return k }, link = (a: number, b: number) => { for (const [p, q] of [[a, b], [b, a]] as const) { const l = seg.get(p) ?? []; l.push([q, 0]); seg.set(p, l) } }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const e: number[] = []; if (at(i, j) > 0 !== at(i + 1, j) > 0) e.push(cross(i, j, 0)); if (at(i + 1, j) > 0 !== at(i + 1, j + 1) > 0) e.push(cross(i + 1, j, 1)); if (at(i, j + 1) > 0 !== at(i + 1, j + 1) > 0) e.push(cross(i, j + 1, 0)); if (at(i, j) > 0 !== at(i, j + 1) > 0) e.push(cross(i, j, 1)); for (let k = 0; k + 1 < e.length; k += 2) link(e[k]!, e[k + 1]!) }
  const done = new Set<number>(), lines: [number, number][][] = [], walk = (s: number) => { const l: [number, number][] = []; let k: number | undefined = s; while (k !== undefined && !done.has(k)) { done.add(k); l.push(pt.get(k)!); k = seg.get(k)?.map((q) => q[0]).find((q) => !done.has(q)) } return l }
  for (const [k, v] of seg) if (v.length === 1 && !done.has(k)) lines.push(walk(k)); for (const k of seg.keys()) if (!done.has(k)) lines.push(walk(k)); return lines
}
/** The same line with a corner every step metres, smoothed. */
function even(l: [number, number][], step: number): [number, number][] { let p = l; for (let r = 0; r < 3; r++) p = p.map((q, i) => { const a = p[Math.max(0, i - 1)]!, b = p[Math.min(p.length - 1, i + 1)]!; return [(a[0] + q[0] * 2 + b[0]) / 4, (a[1] + q[1] * 2 + b[1]) / 4] }); const o: [number, number][] = [p[0]!]; let left = step; for (let i = 1; i < p.length; i++) { let [ax, az] = p[i - 1]!; const [bx, bz] = p[i]!; let d = Math.hypot(bx - ax, bz - az); while (d >= left) { ax += ((bx - ax) * left) / d; az += ((bz - az) * left) / d; o.push([ax, az]); d -= left; left = step } left -= d } return o }

export function cliffs(ctx: Ctx, course: RoadCourse, land: CoastLand, mirror: LiveMirror, o: { from: number; to: number; /** false: the finest shape, for a camera that stands or walks beside the wall, is never made. Cars drive past too fast to see it, and making it costs 6 ms a picture. */ close?: boolean }): Cliffs {
  const object = new THREE.Group(), mat = skin(ctx), ledges: Ledge[] = [], stones: Stone[] = [], v = new THREE.Vector3(), runs: Run[] = [], H = (x: number, z: number) => land.height(x, z), stats: Record<string, number> = { near: 0, middle: 0, far: 0, stones: 0 }; object.name = 'cliffs'; ctx.scene.add(object)
  // Walls beside the road: from the rim into the hill.
  // Only right of the road. The nose of rock on the sea side is seen from all round: there the skin over the land does it (crust.ts), beds laid from one side would be hollow from the other.
  for (const side of [-1] as const) {
    let rays: Ray[] = []; const close = () => { if (rays.length > 3) runs.push({ name: 'wall', rays, loop: false, seed: 137, rough: 0.8, ledges: true, solid: true }); rays = [] }
    for (let s = o.from; s <= o.to; s += 2.5) {
      const high = wall(s, side); if (high < 1.4) { close(); continue }
      const rim = (side > 0 ? course.rimL : course.rimR)[Math.round(s / course.step) % course.count]!, yaw = course.heading(s); course.point(s, side * (rim + 0.25), v); const dx = Math.cos(yaw) * side, dz = -Math.sin(yaw) * side
      rays.push(ray(v.x, v.z, dx, dz, side < 0 ? o.to - s : s - o.from, 17, (d, x, z) => H(x, z) - (d === 0 ? 0.7 : 0), 0.18, smooth((high - 1.4) / 2.2)))
    }
    close()
  }
  // Rays must run so that the hill lies to the left hand; the sea side was counted backwards.
  for (const r of runs) if (r.rays[0]!.u > r.rays[1]!.u) r.rays.reverse()
  // Cliffs over the sea, along the line where the land comes out of the water.
  let sx0 = 1e9, sx1 = -1e9, sz0 = 1e9, sz1 = -1e9; for (let s = o.from; s <= o.to; s += 20) { course.point(s, 0, v); sx0 = Math.min(sx0, v.x - 150); sx1 = Math.max(sx1, v.x + 110); sz0 = Math.min(sz0, v.z - 60); sz1 = Math.max(sz1, v.z + 60) }
  let coastline: [number, number][] = []; const slope = (x: number, z: number) => { const a = H(x + 5, z) - H(x - 5, z), b = H(x, z + 5) - H(x, z - 5), l = Math.hypot(a, b); return [a / Math.max(0.01, l), b / Math.max(0.01, l), l / 10] as const }
  for (const l of contours(land, 1.2, sx0, sz0, sx1, sz1)) {
    if (l.length < 14) continue; const p = even(l, 3); if (p.length > coastline.length) coastline = p
  }
  // Stacks, the arch and teeth of rock in the surf.
  const teeth: Stone[] = []
  STACKS.forEach(([x, z, r], i) => { for (let k = 0; k < 9; k++) { const a = hash(i, k, 91) * 6.28, d = r * (1.0 + 0.55 * hash(i, k, 92)), q = 1.6 + 6.4 * hash(i, k, 93) ** 2; teeth.push({ x: x + Math.cos(a) * d, y: -1.5 + q * 0.2 * hash(i, k, 94), z: z + Math.sin(a) * d, size: q }) } })
  { const n = coastline.length; for (let i = 4; i < n - 4; i += 1) { if (hash(i, 1, 95) > 0.3) continue; const [x, z] = coastline[i]!, a = H(x + 5, z) - H(x - 5, z), b = H(x, z + 5) - H(x, z - 5), q = 1 / Math.max(0.1, Math.hypot(a, b)); if (Math.hypot(a, b) < 2.2) continue; const d = 5 + 20 * hash(i, 2, 95) ** 1.5, X = x - a * q * d, Z = z - b * q * d, r = 1.4 + 3.6 * hash(i, 3, 95) ** 2, y = H(X, Z); if (y < -9 || y > 0.4) continue; teeth.push({ x: X, y: Math.max(y, -2.2) + r * 0.25, z: Z, size: r * 1.7 }) } }

  // Weaker machines see the finest shape only at arm's length.
  const keenOf = () => [0.1, 0.4, 1][clamp(Math.round(ctx.renderer.quality), 0, 2)]!, half = (k: number) => [0.34, 0.55, 1][k < 0.2 ? 0 : k < 0.7 ? 1 : 2]!; let keen = keenOf(), made = keen
  // Shapes in three grades. The finest grows when the camera comes near, a few milliseconds in every picture, and is given back far away.
  interface Part { kind: 'wall' | 'crust' | 'isle'; at: THREE.Vector3; radius: number; mesh: (THREE.Mesh | null)[]; /** Metres up to which the finest and the middle shape are shown. */ close: number; fine: number; grow: (() => Generator<undefined, THREE.BufferGeometry | null>) | null }
  const parts: Part[] = [], silent: THREE.BufferGeometry[] = [], lone = skin(ctx, true), add = (g: THREE.BufferGeometry, m0: THREE.Material = mat) => { const m = new THREE.Mesh(g, m0); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; if (g.userData.place) { m.matrix.copy(g.userData.place as THREE.Matrix4); m.matrixWorldNeedsUpdate = true } m.visible = false; object.add(m); return m }, tris = (g: THREE.BufferGeometry) => g.getIndex()!.count / 3
  const hidden = new Cells(), cell = (x: number, z: number) => (Math.floor(z) + 2000) * 4000 + Math.floor(x) + 2000; hides = (x, z) => { const c = cell(x, z); for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) hidden.add(c + b * 4000 + a) }
  for (const run of runs) { const end = run.rays[run.rays.length - 1]!.u, n = end < CHUNK * 1.4 ? 1 : Math.round(end / CHUNK); for (let i = 0; i < n; i++) {
    const a = (end * i) / n, b = (end * (i + 1)) / n + (i === n - 1 ? 0.01 : 0), s1 = rock(run, a, b, 1, ledges), s2 = rock(run, a, b, 2, null); if (!s1.triangles) continue; const g = s1.build(), l = s2.triangles ? s2.build() : null; stats.middle! += s1.triangles; stats.far! += s2.triangles
    parts.push({ kind: 'wall', at: g.boundingSphere!.center.clone(), radius: g.boundingSphere!.radius, mesh: [null, add(g), l && add(l)], close: 26 * keen, fine: 105 * half(keen), *grow() { const q = Math.max(1, Math.round((b - a) / 3)), s = new Shape(); for (let k = 0; k < q; k++) { rock(run, a + ((b - a) * k) / q, a + ((b - a) * (k + 1)) / q, 0, null, s); yield } return s.build() } })
  } }
  hides = null
  // Cliffs over the sea and ribs on the hills.
  // At a bridge there is no strip, and the land runs up to the ends of the deck: nothing may stand there higher than well below the road.
  const decks: [number, number, number][] = []; for (const [a, b] of BRIDGES) for (let s = a - 14; s <= b + 14; s += 2) { course.point(s, 0, v); if (v.x > sx0 - 300 && v.x < sx1 + 60) decks.push([v.x, v.z, v.y]) }
  const clear = (x: number, z: number) => { let k = 1; for (const [a, b, y] of decks) { const p = x - a, q = z - b; if (p * p + q * q > 170) continue; const d = Math.hypot(p, q); if (d < 13) k = Math.min(k, Math.max(smooth((d - 9.5) / 3), smooth((y - 3.4 - H(x, z)) / 2.5))) } return k }
  const walls = hidden.copy(), ground: Ground = { height: H, foot: (x, z) => smooth((6.5 + land.strip(x, z)) / 2) * smooth((slope(x, z)[2] - 0.7) / 0.4), free: (x, z, steep) => { const far = smooth(steep > 0.9 ? (-0.1 - land.strip(x, z)) / 0.8 : (-0.7 - land.strip(x, z)) / 2.2) * clear(x, z); if (!far) return 0; let n = 0; for (let k = 0; k < 5; k++) if (walls.has(cell(x + (k === 1 ? 1.6 : k === 2 ? -1.6 : 0), z + (k === 3 ? 1.6 : k === 4 ? -1.6 : 0)))) n++; return far * (1 - n / 5) } }, run = (g: Generator<undefined, Skin | null>) => { for (;;) { const r = g.next(); if (r.done) return r.value } }
  { const keys = new Map<string, [number, number]>(); for (let s = o.from; s <= o.to; s += 12) for (let d = -270; d <= 170; d += 14) { course.point(s, d, v); const i = Math.floor(v.x / TILE), j = Math.floor(v.z / TILE); keys.set(`${i},${j}`, [i * TILE, j * TILE]) }
    for (const [x0, z0] of keys.values()) {
      const k1 = run(crust(ground, x0, z0, 1.6)); if (!k1) continue; const k2 = run(crust(ground, x0, z0, 3.5)), g = skinShape(k1), l = k2 ? skinShape(k2) : null, N = g.getAttribute('normal'), p = k1.pos; stats.middle! += tris(g); stats.far! += l ? tris(l) : 0
      for (let i = 0; i < k1.bare.length; i++) { const x = p[i * 3]!, y = p[i * 3 + 1]!, z = p[i * 3 + 2]!; if (k1.bare[i]! > 0.8) { const c = cell(x, z); for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) hidden.add(c + b * 4000 + a) } if (y > 5.5 && k1.bare[i]! > 0.5 && N.getY(i) > 0.88 && hash(i, x0, 151) < 0.3) { const [a, b] = slope(x, z); ledges.push({ x, y, z, wide: 0.8 + 1.7 * hash(i, z0, 152), nx: -a, nz: -b, hill: land.strip(x, z) < -15 }) } }
      parts.push({ kind: 'crust', at: g.boundingSphere!.center.clone(), radius: g.boundingSphere!.radius, mesh: [null, add(g, lone), l && add(l, lone)], close: 16 * keen, fine: 112 * half(keen), *grow() { const k = yield* crust(ground, x0, z0, 0.75); yield; return k && skinShape(k) } })
    } }
  // Far away sixteen squares are one mesh.
  let walled = 0; const blocks: { at: THREE.Vector3; radius: number; mesh: THREE.Mesh; list: Part[]; on: boolean }[] = [], blockOf = new Map<string, Part[]>(); for (const p of parts) { const k = p.kind === 'wall' ? `wall ${walled++ >> 2}` : `${Math.floor(p.at.x / (TILE * 4))},${Math.floor(p.at.z / (TILE * 4))}`, l = blockOf.get(k) ?? []; l.push(p); blockOf.set(k, l) }
  for (const list of blockOf.values()) { if (list.length < 2) continue; const g = mergeGeometries(list.map((p) => (p.mesh[2] ?? p.mesh[1])!.geometry)); g.computeBoundingSphere(); blocks.push({ at: g.boundingSphere!.center.clone(), radius: g.boundingSphere!.radius, mesh: add(g, list[0]!.kind === 'wall' ? mat : lone), list, on: false }) }
  for (const b of blocks) b.mesh.name = 'far cliffs'; for (const p of parts) for (const m of p.mesh) if (m) m.name = p.kind
  // Weaker machines draw what is still farther in bigger pieces: the same shapes, a fraction of the calls. Made when it is needed for the first time.
  let regions: { at: THREE.Vector3; radius: number; mesh: THREE.Mesh; list: typeof blocks }[] | null = null
  const region = () => { const by = new Map<string, typeof blocks>(); for (const b of blocks) { const k = `${b.list[0]!.kind} ${Math.floor(b.at.x / 560)},${Math.floor(b.at.z / 560)}`, l = by.get(k) ?? []; l.push(b); by.set(k, l) } return [...by.values()].filter((l) => l.length > 1).map((list) => { const g = mergeGeometries(list.map((b) => b.mesh.geometry)); g.computeBoundingSphere(); const mesh = add(g, list[0]!.mesh.material as THREE.Material); mesh.name = 'farthest cliffs'; mesh.castShadow = false; return { at: g.boundingSphere!.center.clone(), radius: g.boundingSphere!.radius, mesh, list } }) }
  const whole = new Map<Part, { on: boolean }>(); for (const b of blocks) for (const p of b.list) whole.set(p, b)
  // The land goes down where rock stands on it, or it would look out through the joints.
  land.sink((x, z) => { const c = cell(x, z), deep = walls.has(c) ? 1.5 : 2.6 * clamp(slope(x, z)[2], 1, 2.2); for (let b = -3; b < 4; b++) for (let a = -3; a < 4; a++) if (a * a + b * b < 11 && !hidden.has(c + b * 4000 + a)) return 0; return Math.min(deep, Math.max(0, H(x, z) - 0.9)) /* Never down to the sea: it would shine under the rock. */ }, sx0 - 200, sz0, sx1 + 60, sz1)
  { const near = new Cells(); for (const r of runs) for (const q of r.rays) for (let i = 0; i < q.c.length; i++) near.add(cell(q.x + q.dx * i * STEP, q.z + q.dz * i * STEP))
    land.yield((x, z) => { const k = smooth((slope(x, z)[2] - 0.55) / 0.5); if (!k) return 0; const c = cell(x, z); for (let b = -3; b < 4; b++) for (let a = -3; a < 4; a++) { const o = c + b * 4000 + a; if (near.has(o) || hidden.has(o)) return 1.7 * k } return 0 }, sx0 - 200, sz0, sx1 + 60, sz1) }
  // The height one would stand on, over all that was built. Whatever grows or lies on the rock asks here, or it would hang in the air.
  const TC = 0.6, tx0 = sx0 - 260, tz0 = sz0 - 60, tw = Math.ceil((sx1 + 160 - tx0) / TC), th = Math.ceil((sz1 + 60 - tz0) / TC), tops = new Float32Array(tw * th).fill(-1e9)
  for (const p of parts) { const g = p.mesh[1]!.geometry, q = g.getAttribute('position').array, ix = g.getIndex()!.array; for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t]! * 3, b = ix[t + 1]! * 3, c = ix[t + 2]! * 3, ax = q[a]!, az = q[a + 2]!, bx = q[b]!, bz = q[b + 2]!, cx = q[c]!, cz = q[c + 2]!, D = (bx - ax) * (cz - az) - (cx - ax) * (bz - az); if (Math.abs(D) < 0.02) continue
    for (let j = Math.max(0, Math.ceil((Math.min(az, bz, cz) - tz0) / TC)), j1 = Math.min(th - 1, (Math.max(az, bz, cz) - tz0) / TC); j <= j1; j++) for (let i = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - tx0) / TC)), i1 = Math.min(tw - 1, (Math.max(ax, bx, cx) - tx0) / TC); i <= i1; i++) { const x = tx0 + i * TC, z = tz0 + j * TC, u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / D, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / D; if (u < -0.001 || w < -0.001 || u + w > 1.001) continue; const y = q[a + 1]! + (q[b + 1]! - q[a + 1]!) * u + (q[c + 1]! - q[a + 1]!) * w, o = j * tw + i; if (y > tops[o]!) tops[o] = y }
  } }
  /** null where only land is. steep: how much the places around may differ. */
  const stand = (x: number, z: number) => { const t = land.terrain.heights.image, w = t.width, a = t.data as unknown as Float32Array, u = clamp((x + 1536) / 3, 0, w - 1.01), q = clamp((z + 1536) / 3, 0, w - 1.01), i = Math.floor(u), j = Math.floor(q), f = u - i, g = q - j, k = j * w + i, low = (a[k]! * (1 - f) + a[k + 1]! * f) * (1 - g) + (a[k + w]! * (1 - f) + a[k + w + 1]! * f) * g, m = Math.floor((x - tx0) / TC), n = Math.floor((z - tz0) / TC); if (m < 0 || n < 0 || m > tw - 2 || n > th - 2) return low; let hi = -1e9, lo = 1e9; for (const o of [0, 1, tw, tw + 1]) { const t = Math.max(low, tops[n * tw + m + o]!); hi = Math.max(hi, t); lo = Math.min(lo, t) } return hi - lo > 1 ? NaN : (hi + lo) / 2 }
  const top = (x: number, z: number, steep = 0.9) => { const i = Math.round((x - tx0) / TC), j = Math.round((z - tz0) / TC); if (i < 1 || j < 1 || i > tw - 2 || j > th - 2) return null; const y = tops[j * tw + i]!; if (y < H(x, z) - 1.2) return null; let lo = y; for (const o of [-1, 1, -tw, tw]) { const t = tops[j * tw + i + o]!; lo = Math.min(lo, t < -1e8 ? H(x, z) : t) } return y - lo > steep ? NaN : Math.min(y, (y + lo) / 2 + 0.12) }
  { let n = 0; for (const l of ledges) { const y = top(l.x, l.z); if (y === null || !(Math.abs(y - l.y) < 0.8)) continue; l.y = y; ledges[n++] = l } stats.hung = ledges.length - n; ledges.length = n }
  // Stacks and the arch.
  const isles = [...STACKS.map(([x, z, r, h], i) => ({ x, z, of: stack(x, z, r * 0.98, h, 900 + i * 7) })), { x: ARCH.x, z: ARCH.z, of: arch({ ...ARCH }, 990) }], shore: [number, number][] = []
  isles.forEach((q, i) => { const g = crag(q.of, q.x, q.z, 0.8, 900 + i), l = crag(q.of, q.x, q.z, 2.1, 900 + i), p = g.getAttribute('position'), a = add(g), b = add(l); a.material = b.material = lone; stats.middle! += g.getIndex()!.count / 3; stats.far! += l.getIndex()!.count / 3; for (let k = 0; k < p.count; k += 2) if (Math.abs(p.getY(k) - 0.2) < 0.6) shore.push([p.getX(k), p.getZ(k)]); parts.push({ kind: 'isle', at: g.boundingSphere!.center.clone(), radius: g.boundingSphere!.radius, mesh: [null, a, b], close: 0, fine: 560 * half(keen), grow: null }) })

  // Phones keep a third of the corners of the blocks. Nobody sees it there, and their memory is small.
  const few = ctx.renderer.touch, grade = (size: number) => few ? (size > 3 ? 2 : size > 1 ? 0 : 1) : size > 3 ? 3 : size > 1.7 ? 2 : size > 0.6 ? 0 : 1, coarse = (size: number) => size > 2.6 ? (few ? 0 : 2) : size > 1.7 && !few ? 0 : 1
  // Loose blocks: at the foot of the walls, on ledges, down the slopes and in the surf.
  stones.push(...teeth); const drop = (x: number, y: number, z: number, size: number) => { stones.push({ x, y, z, size }) }
  for (const r of runs) { let k = 0; for (const q of r.rays) { k++; if (q.full < 0.5) continue; const j = (n: number) => hash(k, r.seed, n), came = fallen(q.u, q.foot + 7, r.seed) > 0; for (let i = 0; i < (came ? 9 : 5); i++) { const sz = 0.1 + (came ? 1.1 : 0.34) * j(100 + i) ** 3, a = (j(110 + i) - 0.5) * 2.5, d = 0.32 - (came ? 0.7 : 0.5) * j(120 + i), x = q.x + q.dx * d - q.dz * a, z = q.z + q.dz * d + q.dx * a; drop(x, H(x, z) + sz * 0.06, z, sz) } } }
  // Beach: boulders under the cliffs, denser where a piece came down.
  coastline.forEach(([x0, z0], i) => { const [a, b, g] = slope(x0, z0); if (g < 0.16) return; const many = 3 + 15 * smooth(noise(i / 9, 3, 161) * 1.6 + 0.3); for (let k = 0; k < many; k++) { const d = -3 + 13 * hash(i, k, 162), e = (hash(i, k, 163) - 0.5) * 3, x = x0 + a * d - b * e, z = z0 + b * d + a * e, y = H(x, z), sz = 0.35 + 3.6 * hash(i, k, 164) ** 3; if (y > -2.4 && y < 8) drop(x, y + sz * 0.08, z, sz) } })
  // Slopes: what broke off lies below the rock it came from.
  for (let k = 0; k < 9000; k++) { const s = o.from + hash(k, 1, 171) * (o.to - o.from), d = hash(k, 2, 171) < 0.25 ? 9 + 40 * hash(k, 3, 171) : -(9 + 190 * hash(k, 3, 171) ** 1.6); course.point(s, d, v); const x = v.x, z = v.z, y = H(x, z); if (y < 5 || land.strip(x, z) > -1.4 || hidden.has(cell(x, z))) continue; const [a, b, g] = slope(x, z); if (g < 0.2 || g > 1.1) continue; const up = 3 + 11 * hash(k, 4, 171); if (!hidden.has(cell(x + a * up, z + b * up))) continue; const sz = 0.18 + 1.7 * hash(k, 5, 171) ** 3.6 * (1 - up / 22); drop(x, y + sz * 0.05, z, sz) }
  // On wide ledges lies what fell from the bed above.
  ledges.forEach((l, i) => { const n = Math.floor(l.wide * (l.hill ? 0.7 : 1.9) * hash(i, 3, 140)); for (let k = 0; k < Math.min(l.hill ? 2 : 6, n); k++) { const sz = 0.08 + 0.55 * hash(i, k, 141) ** 3, d = (hash(i, k, 142) - 0.62) * l.wide * 0.9, a = (hash(i, k, 143) - 0.5) * 1.5; drop(l.x + l.nx * d - l.nz * a, l.y + sz * 0.1, l.z + l.nz * d + l.nx * a, sz) } })
  { let n = 0; for (const s of stones) { if (s.y > 5) { const y = top(s.x, s.z, 1.6); if (y !== null) { if (!(Math.abs(y - s.y) < 1.5)) continue; s.y = y + s.size * 0.05 } else { const y1 = stand(s.x, s.z); if (s.y > y1 + s.size * 0.3) s.y = y1 + s.size * 0.05 } } stones[n++] = s } stones.length = n }
  // Beside the road, never over its rail or on it: a car would drive through a block. Under a bridge they may lie.
  { const road = new Map<string, [number, number, number, number][]>(); for (let s = 0; s < course.length; s += 3) { course.point(s, 0, v); const i = Math.round(s / course.step) % course.count, w = Math.max(course.faceL[i]!, course.faceR[i]!), a = Math.floor(v.x / 16), b = Math.floor(v.z / 16); for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) { const key = `${a + j},${b + k}`; let l = road.get(key); if (!l) road.set(key, l = []); l.push([v.x, v.y, v.z, w]) } }
    let n = 0; for (const s of stones) { const far = 0.8 * s.size, l = road.get(`${Math.floor(s.x / 16)},${Math.floor(s.z / 16)}`); if (l?.some((q) => s.y + far > q[1] - 0.4 && Math.hypot(s.x - q[0], s.z - q[2]) < q[3] + 0.4 + far)) continue; stones[n++] = s } stats.cleared = stones.length - n; stones.length = n }
  const kinds = [0, 1, 2, 3, 4, 5].map((k) => [block(k + 1, 1, 0.55 + 0.12 * k), block(k + 1, 0, 0.55 + 0.12 * k), block(k + 1, 2, 0.55 + 0.12 * k, 0.4), block(k + 1, 3, 0.6 + 0.09 * k, 1)]), cells = new Map<string, { s: Stone; k: number }[]>(); stones.forEach((s, k) => { const key = `${Math.floor(s.x / 70)},${Math.floor(s.z / 70)}`; const l = cells.get(key) ?? []; l.push({ s, k }); cells.set(key, l) })
  const heaps: { at: THREE.Vector3; big: THREE.Mesh | null; low: THREE.Mesh | null; small: THREE.Mesh | null; wide: Wide }[] = []
  // From 260 m on only the big stones are left, one mesh for sixteen squares.
  interface Wide { heap: Heap; mesh: THREE.Mesh | null; near: number } const wides = new Map<string, Wide>()
  for (const [key, l] of cells) { const a = new Heap(), b = new Heap(), c = new Heap(), kw = key.split(',').map((q) => Math.floor(+q / 4)).join(), wide = wides.get(kw) ?? { heap: new Heap(), mesh: null, near: 0 }; wides.set(kw, wide); for (const { s, k } of l) { const f = kinds[k % 6]!; (s.size > 0.7 ? a : b).add(f[grade(s.size)]!, s, k, 0.95); if (s.size > 1.5) wide.heap.add(f[s.size > 2.6 ? 0 : 1]!, s, k, 0.95); if (s.size > 0.9) c.add(f[coarse(s.size)]!, s, k, 0.95) } const make = (h: Heap, cast: boolean) => { if (!h.count) return null; const m = add(h.build()); m.name = 'stones'; stats.stones! += h.triangles; m.castShadow = cast; return m }, A = make(a, true), B = make(b, false), L = make(c, false); heaps.push({ at: ((A ?? B)!.geometry.userData.mid as THREE.Vector3).clone(), big: A, low: L, small: B, wide }) }
  for (const q of wides.values()) if (q.heap.count) { q.mesh = add(q.heap.build()); q.mesh.name = 'far stones'; q.mesh.castShadow = false; stats.stones! += q.heap.triangles }

  // What the mirror of the car sees of it.
  const copies: { g: THREE.BufferGeometry }[] = []
  { const col = new THREE.Color(), tone = (p: THREE.Vector3, n: THREE.Vector3) => { const h = hardAt(bedding(p.x, p.y, p.z)), soil = smooth((n.y - 0.6) * 3.5); col.setRGB(0.17 + 0.07 * h, 0.145 + 0.07 * h, 0.11 + 0.065 * h).lerp(G.setRGB(0.15, 0.13, 0.07), soil * 0.7); return [col.r, col.g, col.b] as const }, G = new THREE.Color(), light = () => { for (const { g } of copies) finish(ctx, g, { albedo: tone, open: (p) => (p.y < 1 ? 0.6 : 0.8), sunny: (p) => (land.sun.image.data ? sunAt(p) : 1) }) }
    const sunAt = (p: THREE.Vector3) => { const i = clamp(Math.round((p.x + 1536) / 3), 0, 1023), j = clamp(Math.round((p.z + 1536) / 3), 0, 1023); return (land.sun.image.data as unknown as Float32Array)[j * 1024 + i]! < p.y + 1.5 ? 1 : 0 }
    for (const p of parts) { const m = p.mesh[p.kind === 'wall' ? 1 : 2] ?? p.mesh[1]; if (!m) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', m.geometry.getAttribute('position')); g.setAttribute('normal', m.geometry.getAttribute('normal')); g.setIndex(m.geometry.getIndex()); copies.push({ g }); silent.push(g) }
    light(); for (const { g } of copies) mirror.add(g, undefined, 160); (object as unknown as { relight: () => void }).relight = () => { light(); for (const { g } of copies) g.getAttribute('color').needsUpdate = true } }

  const cam = ctx.camera.position, was = new THREE.Vector3(1e9, 0, 0); let tick = 0, fresh = true, shade = true
  const work: { p: Part; g: Generator<undefined, THREE.BufferGeometry | null> }[] = [], none = new THREE.BufferGeometry()
  const begin = (p: Part) => { work.push({ p, g: p.grow!() }) }
  const step = (ms: number) => { const j = work[0]; if (!j) return; const t0 = performance.now(); for (;;) { const r = j.g.next(); if (r.done) { work.shift(); if (r.value) { const m = add(r.value, j.p.kind === 'crust' ? lone : mat); m.castShadow = shade; j.p.mesh[0] = m; stats.near! += tris(r.value); fresh = true } else j.p.mesh[0] = new THREE.Mesh(none); break } if (performance.now() - t0 > ms) break } stats.longest = Math.max(stats.longest ?? 0, performance.now() - t0) }
  const fine = (p: Part) => { if (!work.some((j) => j.p === p)) begin(p); const i = work.findIndex((j) => j.p === p); work.unshift(...work.splice(i, 1)); while (work.some((j) => j.p === p)) step(1e9); stats.longest = 0 }
  const drop0 = (p: Part) => { const m = p.mesh[0]!; if (m.geometry !== none) { stats.near! -= tris(m.geometry); m.removeFromParent(); m.geometry.dispose() } p.mesh[0] = null }
  stats.parts = parts.length
  // Distance to the nearest stone in the water, for the foam.
  const n = 1024, size = 1700, mx = (sx0 + sx1) / 2 - 330, mz = (sz0 + sz1) / 2, px = new Uint8Array(n * n * 2), cs = size / n
  const dab = (x: number, z: number, rad: number, wide: number, open: number) => { const u = (x - mx) / cs + n / 2, w = (z - mz) / cs + n / 2, R = (rad + wide) / cs; for (let j = Math.max(0, Math.floor(w - R)); j <= Math.min(n - 1, w + R); j++) for (let i = Math.max(0, Math.floor(u - R)); i <= Math.min(n - 1, u + R); i++) { const d = Math.hypot(i + 0.5 - u, j + 0.5 - w) * cs * (1 + 0.55 * noise(i / 5, j / 5, 58)), k = clamp(1 - (d - rad) / wide), o = (j * n + i) * 2, val = Math.round(k * 255); if (val > px[o]!) { px[o] = val; px[o + 1] = Math.round(open * 255) } } }
  const openness = (x: number, z: number) => clamp(0.62 + 0.5 * noise(x / 60, z / 60, 57) ) * (1 - 0.72 * smooth((x + 815) / 45))
  for (const l of contours(land, -0.15, sx0, sz0, sx1, sz1)) if (l.length > 10) for (let i = 1; i < l.length; i++) { const [ax, az] = l[i - 1]!, [bx, bz] = l[i]!; for (let k = 0; k < 2; k++) { const x = ax + ((bx - ax) * k) / 2, z = az + ((bz - az) * k) / 2; dab(x, z, 0.6, 7, openness(x, z)) } }
  for (const s of stones) if (s.y < 1 && s.size > 0.9 && s.y + s.size * 0.4 > 0.15 && H(s.x, s.z) < 0.5) { const o = openness(s.x, s.z); dab(s.x, s.z, s.size * 0.42, (1 + s.size * 0.7) * (0.5 + 0.8 * o), o) }
  for (const [x, z] of shore) dab(x, z, 1, 9, 1)
  const map = new THREE.DataTexture(px, n, n, THREE.RGFormat); map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter; map.generateMipmaps = true; map.needsUpdate = true
  return {
    object, ledges, stones, material: mat, stats, surf: { map, area: { x: mx, z: mz, size } },
    covered: (x, z) => hidden.has(cell(x, z)), top, stand,
    relight() { (object as unknown as { relight(): void }).relight() },
    update() {
      tick++; const jump = cam.distanceToSquared(was) > 900, moved = cam.distanceToSquared(was)
      step(2.5); if (o.close !== false && tick % 6 === 0 && work.length < 2) { let best: Part | null = null, near = 110; for (const p of parts) if (!p.mesh[0] && p.grow && !work.some((j) => j.p === p)) { const d = p.at.distanceTo(cam) - p.radius - p.close; if (d < near) { near = d; best = p } } if (best) begin(best) }
      const now = keenOf(); if (moved < 9 && !fresh && now === keen) return; was.copy(cam); fresh = false; keen = now; const share = half(keen) / half(made), wide = 260 * half(keen), dots = keen > 0.7 ? 1100 : keen > 0.2 ? 500 : 340
      // The weakest machines have the shade of the land, but not of each stone.
      if (shade !== keen > 0.2) { shade = keen > 0.2; for (const p of parts) for (const m of p.mesh) if (m) m.castShadow = shade; for (const b of blocks) b.mesh.castShadow = shade; for (const h of heaps) if (h.big) h.big.castShadow = shade }
      for (const b of blocks) { b.on = b.at.distanceTo(cam) - b.radius > (keen > 0.2 ? 95 * half(keen) : 12); b.mesh.visible = b.on; if (b.on) for (const p of b.list) { for (const m of p.mesh) if (m) m.visible = false; if (p.mesh[0] && p.at.distanceTo(cam) > 700) drop0(p) } }
      if (keen < 0.7 && !regions) regions = region()
      for (const r of regions ?? []) { const on = keen < 0.7 && r.at.distanceTo(cam) - r.radius > 110 && r.list.every((b) => b.on); r.mesh.visible = on; if (on) for (const b of r.list) b.mesh.visible = false }
      for (const p of parts) {
        if (whole.get(p)?.on) continue
        const d = Math.max(0, p.at.distanceTo(cam) - p.radius), close = d < p.close && !!p.grow; if (close && jump && !p.mesh[0] && o.close !== false) fine(p); if (p.mesh[0] && d > 700) drop0(p)
        const show = close && p.mesh[0] ? 0 : d < p.fine * share || !p.mesh[2] ? 1 : 2; p.mesh.forEach((m, i) => { if (m) { m.visible = i === show; if (p.kind === 'crust') m.castShadow = shade && (keen > 0.7 || d < 25) } })
      }
      for (const q of wides.values()) q.near = 1e9; for (const h of heaps) h.wide.near = Math.min(h.wide.near, h.at.distanceTo(cam)); for (const q of wides.values()) if (q.mesh) q.mesh.visible = q.near >= wide && q.near < dots
      for (const h of heaps) { const d = h.at.distanceTo(cam); if (h.big) h.big.visible = d < 85 * keen; if (h.low) h.low.visible = d >= 85 * keen && h.wide.near < wide && d < 420; if (h.small) h.small.visible = d < 60 * (0.4 + keen * 0.6) }
    },
    dispose() { object.removeFromParent(); object.traverse((m) => (m as THREE.Mesh).geometry?.dispose()); for (const g of silent) g.dispose(); mat.dispose(); lone.dispose(); map.dispose() },
  }
}
