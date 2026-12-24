import * as THREE from 'three'
import { clamp, damp, lerp, noise3, Rng, smooth, TAU, toColor, type ColorLike, type Vec3 } from '../engine/math'
import { FRONT, knots, REAR, SIDE, DESIGNS, CARS, type CarKind, type V3, type P2, type Row, type Tools, type Design, type Lamp } from './car-designs'
import { hint } from '../engine/plain'
import { realWeather, tileSet, useRenderer } from './surface'
import { Hook } from './terrain'
import { evening } from './sky'
import { luck } from './luck'
import { loadTexture } from '../engine/materials'
import type { VehicleModel } from '../engine/models'
import { Sculpt } from '../engine/sculpt'

// Realistic cars. A body is two smooth spline shells (lower body and cabin). Door
// gaps, windows, arches and trim are not modelled: they live in a small distance
// map of the unrolled body, so their edges stay sharp however close the camera is.

export { CARS, type CarKind }
export interface CarOptions {
  /** Paint. Left out: a common street colour picked by seed. */
  color?: ColorLike
  seed?: number
  /** Road dirt low on the body, 0 to 1. Default 0.35. */
  dirt?: number
  /** Dents and scratches from the start, 0 to 1. */
  dents?: number
  /** Burnt out: no glass, no tyres, rust and soot. */
  wreck?: boolean
  /** Something in the driver's seat for cars nobody looks into: a plain seated figure. */
  driver?: boolean
  /** Real light from the head lamps instead of a bright patch on the road. For one car, and only after prepareCars(ctx, kinds, { beams: true }). */
  beams?: boolean
}
// ---- Shells -----------------------------------------------------------------

/** Half of a body: u runs from the middle of the nose around the side to the middle of the tail, v from the sill to the centre line. */
class Shell {
  readonly nu: number; readonly nv: number
  /** Metres along the outline for every u. */
  private arc: number[] = []
  readonly length: number
  constructor(readonly net: V3[][], readonly waist: number, private after?: (p: V3) => void) {
    this.nu = net.length - 1; this.nv = net[0]!.length - 1
    let s = 0, a = this.at(0, waist)
    for (let i = 0; i <= 400; i++) { const b = this.at((i / 400) * this.nu, waist); s += Math.hypot(b[0] - a[0], b[2] - a[2]); this.arc.push(s); a = b }
    this.length = s
  }
  private point(i: number, j: number): V3 {
    if (i < 0) { const p = this.point(-i, j); return [-p[0], p[1], p[2]] }
    if (i > this.nu) { const p = this.point(2 * this.nu - i, j); return [-p[0], p[1], p[2]] }
    if (j < 0) { const a = this.net[i]![0]!, b = this.net[i]![1]!; return [2 * a[0] - b[0], 2 * a[1] - b[1], 2 * a[2] - b[2]] }
    if (j > this.nv) { const p = this.net[i]![2 * this.nv - j]!; return [-p[0], p[1], p[2]] }
    return this.net[i]![j]!
  }
  at(u: number, v: number): V3 {
    const i = Math.min(this.nu - 1, Math.max(0, Math.floor(u))), j = Math.min(this.nv - 1, Math.max(0, Math.floor(v))), a = basis(u - i), b = basis(v - j), o: V3 = [0, 0, 0]
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) { const p = this.point(i + x - 1, j + y - 1), w = a[x]! * b[y]!; o[0] += p[0] * w; o[1] += p[1] * w; o[2] += p[2] * w }
    this.after?.(o)
    return o
  }
  /** Metres along the outline at u. */
  along(u: number) { const k = clamp(u / this.nu) * 400, i = Math.min(399, Math.floor(k)); return lerp(this.arc[i]!, this.arc[i + 1]!, k - i) }
  /** Metres along the outline where it passes a place along the car. */
  metre(z: number, v = this.waist) {
    let lo = 0.5, hi = this.nu - 0.5
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (this.at(m, v)[2] > z) lo = m; else hi = m }
    return this.along((lo + hi) / 2)
  }
}
const basis = (t: number) => { const s = 1 - t; return [(s * s * s) / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, (t * t * t) / 6] }

/** Outline seen from above: middle of the nose, round the corner, along the side, middle of the tail. */
const outline = (front: number, rear: number, w: number, nose: Row, tail: Row) => {
  const pts: [number, number][] = nose.map(([x, d]) => [x * w, front - d]), end: [number, number][] = tail.map(([x, d]) => [x * w, rear + d] as [number, number]).reverse()
  const a = pts[pts.length - 1]![1], b = end[0]![1], n = Math.max(2, Math.round((a - b) / 0.42))
  for (let i = 1; i < n; i++) pts.push([w, lerp(a, b, i / n)])
  return [...pts, ...end]
}
const normals = (o: [number, number][]) => o.map((_, i) => {
  const a = i ? o[i - 1]! : [-o[1]![0], o[1]![1]] as const, b = i < o.length - 1 ? o[i + 1]! : [-o[i - 1]![0], o[i - 1]![1]] as const
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1
  return [-dz / l, dx / l] as const
})
function lowerBody(d: Design) {
  const o = outline(d.front, d.rear, d.w, d.nose, d.tail), nor = normals(o), side = d.side ?? SIDE, front = d.face ?? FRONT, rear = d.back ?? REAR, inset = d.crown ?? 0.6
  const net = o.map(([x, z], i): V3[] => {
    const [nx, nz] = nor[i]!, f = Math.max(0, nz) ** 1.5, r = Math.max(0, -nz) ** 1.5, s = Math.max(0, 1 - f - r), lo = knots(d.low, z), hi = knots(d.belt, z)
    const rows = side.map((q, j): V3 => { const n = q[0] * s + front[j]![0] * f + rear[j]![0] * r, y = q[1] * s + front[j]![1] * f + rear[j]![1] * r; return [Math.max(0, x - nx * n), lo + (hi - lo) * y, z - nz * n] })
    const e = rows[rows.length - 1]!, zs = clamp(e[2], d.rear + inset, d.front - inset), top = knots(d.top, zs)
    rows.push([e[0] * 0.74, lerp(e[1], top, 0.62), lerp(e[2], zs, 0.26)], [e[0] * 0.42, lerp(e[1], top, 0.93), lerp(e[2], zs, 0.6)], [0, top, zs])
    return rows
  })
  const arch = d.r + 0.06, crease = d.crease
  return new Shell(net, 4, (p) => {
    if (Math.abs(p[0]) < d.w * 0.6) return
    const sg = Math.sign(p[0])
    if (d.flare) for (const az of d.axles) { const q = Math.hypot(p[2] - az, p[1] - d.r) - arch; if (q > -0.12) p[0] += sg * d.flare * smooth((0.2 - Math.max(q, 0)) / 0.2) * (1 - smooth((-q - 0.02) / 0.1)) }
    if (crease) { const k = (p[1] - knots(crease, p[2])) / 0.035; p[0] -= sg * 0.011 * (1 / (1 + Math.exp(-k * 2))) }
  })
}
function cabin(d: Design) {
  const c = d.cabin, nose = c.nose ?? [[0, 0], [0.38, 0.02], [0.72, 0.07], [0.93, 0.18], [1, 0.42]], tail = c.tail ?? [[0, 0], [0.4, 0.01], [0.75, 0.05], [0.94, 0.16], [1, 0.4]]
  const a = outline(c.base[0], c.base[1], c.wide[0], nose, tail), n = a.length, bulge = c.bulge ?? 0.02
  // The upper outline has the same number of points, so pillars run straight up.
  const top0 = outline(c.top[0], c.top[1], c.wide[1], nose.map(([x, z]) => [x, z * 0.8]), tail.map(([x, z]) => [x, z * 0.8])), b = a.map((_, i): [number, number] => { const k = (i / (n - 1)) * (top0.length - 1), j = Math.min(top0.length - 2, Math.floor(k)); return [lerp(top0[j]![0], top0[j + 1]![0], k - j), lerp(top0[j]![1], top0[j + 1]![1], k - j)] })
  const nor = normals(a), nb = normals(b), crown = c.crown ?? 0.045
  const net = a.map(([x, z], i): V3[] => {
    const [x1, z1] = b[i]!, [nx, nz] = nor[i]!, [mx, mz] = nb[i]!, y0 = Math.min(knots(d.belt, z), knots(d.top, z)) - 0.03, y1 = knots(c.roof, z1) - crown
    const row = (t: number, inn = 0, up = 0): V3 => { const o = bulge * 4 * t * (1 - t) - inn; return [Math.max(0, lerp(x, x1, t) + lerp(nx, mx, t) * o), lerp(y0, y1, t) + up, lerp(z, z1, t) + lerp(nz, mz, t) * o] }
    const e = row(1, c.rail ?? 0.09, crown * 0.62), zs = clamp(e[2], c.top[1] + 0.3, c.top[0] - 0.3), mid = knots(c.roof, zs)
    return [row(0), row(0.12), row(0.34), row(0.6), row(0.84), row(0.97, 0.01), row(1, 0.035, crown * 0.3), e, [e[0] * 0.55, lerp(e[1], mid, 0.85), lerp(e[2], zs, 0.5)], [0, mid, zs]]
  })
  return new Shell(net, 3)
}

// ---- Distance map -----------------------------------------------------------

const RANGE = 0.06
/** Rounds the corners of an outline. */
const rounded = (p: readonly P2[], r: number): P2[] => r <= 0 ? [...p] : p.flatMap((c, i) => {
  const a = p[(i + p.length - 1) % p.length]!, b = p[(i + 1) % p.length]!, la = Math.hypot(a[0] - c[0], a[1] - c[1]), lb = Math.hypot(b[0] - c[0], b[1] - c[1]), k = Math.min(r, la * 0.45, lb * 0.45)
  const s: P2 = [c[0] + ((a[0] - c[0]) / la) * k, c[1] + ((a[1] - c[1]) / la) * k], e: P2 = [c[0] + ((b[0] - c[0]) / lb) * k, c[1] + ((b[1] - c[1]) / lb) * k]
  return [0, 0.25, 0.5, 0.75, 1].map((t): P2 => { const u = 1 - t; return [u * u * s[0] + 2 * u * t * c[0] + t * t * e[0], u * u * s[1] + 2 * u * t * c[1] + t * t * e[1]] })
})
const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

/** The unrolled body. Rows: 0 lower body, 1 bonnet and deck, 2 cabin, 3 roof. */
class Plan {
  readonly w: number; readonly h: number; readonly off: [number, number, number, number]
  private data: Float32Array; readonly pw = 1024; readonly ph = 512
  constructor(readonly d: Design, readonly body: Shell, readonly cab: Shell, readonly cabH: number) {
    const a = Math.max(...d.belt.map((k) => k[1])) + 0.12, b = d.w + 0.06, c = cabH + 0.04, e = d.cabin.wide[1] + 0.1
    this.off = [0, a, a + b, a + b + c]; this.h = a + b + c + e; this.w = Math.max(body.length, cab.length, d.front - d.rear) + 0.1
    this.data = new Float32Array(this.pw * this.ph * 4).fill(1)
  }
  /** mode: 0 and 1 are two sets of panel gaps (neighbours go in different ones), 2 trim, 3 openings. */
  add(row: number, mode: 0 | 1 | 2 | 3, shape: readonly P2[], round = 0) {
    const p = rounded(shape, round), n = p.length, sx = this.w / this.pw, sy = this.h / this.ph, oy = this.off[row]!, top = row < 3 ? this.off[row + 1]! : this.h, ch = mode === 0 ? 0 : mode === 1 ? 3 : mode === 2 ? 1 : 2
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    const i0 = Math.max(0, Math.floor((x0 - RANGE) / sx)), i1 = Math.min(this.pw - 1, Math.ceil((x1 + RANGE) / sx)), j0 = Math.max(Math.round(oy / sy), Math.floor((oy + y0 - RANGE) / sy)), j1 = Math.min(Math.round(top / sy) - 1, Math.ceil((oy + y1 + RANGE) / sy))
    // Only what lies close to an edge needs its distance, the rest just a side.
    const wide = i1 - i0 + 1, near = new Float32Array(Math.max(0, wide * (j1 - j0 + 1))).fill(1), cuts: number[] = []
    for (let a = 0, b = n - 1; a < n; b = a++) {
      const A = p[a]!, B = p[b]!, ex = B[0] - A[0], ey = B[1] - A[1], l = ex * ex + ey * ey || 1
      const e0 = Math.max(i0, Math.floor((Math.min(A[0], B[0]) - RANGE) / sx) - 1), e1 = Math.min(i1, Math.ceil((Math.max(A[0], B[0]) + RANGE) / sx)), f0 = Math.max(j0, Math.floor((oy + Math.min(A[1], B[1]) - RANGE) / sy) - 1), f1 = Math.min(j1, Math.ceil((oy + Math.max(A[1], B[1]) + RANGE) / sy))
      for (let j = f0; j <= f1; j++) for (let i = e0, k = (j - j0) * wide + e0 - i0; i <= e1; i++, k++) {
        const wx = (i + 0.5) * sx - A[0], wy = (j + 0.5) * sy - oy - A[1], t = (wx * ex + wy * ey) / l, u = t < 0 ? 0 : t > 1 ? 1 : t, dx = wx - ex * u, dy = wy - ey * u, q = dx * dx + dy * dy
        if (q < near[k]!) near[k] = q
      }
    }
    for (let j = j0; j <= j1; j++) {
      const y = (j + 0.5) * sy - oy; cuts.length = 0
      for (let a = 0, b = n - 1; a < n; b = a++) { const A = p[a]!, B = p[b]!; if (A[1] > y !== B[1] > y) cuts.push(((B[0] - A[0]) * (y - A[1])) / (B[1] - A[1]) + A[0]) }
      cuts.sort((q, r) => q - r)
      for (let i = i0, c = 0; i <= i1; i++) {
        const x = (i + 0.5) * sx; while (c < cuts.length && cuts[c]! <= x) c++
        const k = (j * this.pw + i) * 4 + ch, s = Math.sqrt(near[(j - j0) * wide + i - i0]!) * (c % 2 ? -1 : 1), was = this.data[k]!
        this.data[k] = mode < 2 ? Math.sign(was) * Math.sign(s) * Math.min(Math.abs(was), Math.abs(s)) : Math.min(was, s)
      }
    }
  }
  texture() {
    const px = new Uint8Array(this.data.length)
    for (let i = 0; i < px.length; i++) px[i] = Math.round(clamp(this.data[i]! / (2 * RANGE) + 0.5) * 255)
    const t = new THREE.DataTexture(px, this.pw, this.ph)
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true
    return t
  }
}

/** Draws gaps, windows, arches and trim of a design into its map. */
function drawPlan(d: Design, p: Plan) {
  const { body, cab, cabH: H } = p, U = (z: number) => body.metre(z), end = body.length, cEnd = cab.length, low = (z: number) => knots(d.low, z), belt = (z: number) => knots(d.belt, z)
  const at = (list: readonly P2[]): P2[] => list.map(([z, y]) => [U(z), y])
  for (const z of d.axles) if (!(d.duals && z < 0)) p.add(0, 3, Array.from({ length: 40 }, (_, i): P2 => { const a = (i / 40) * TAU, r = d.r + 0.055; return [U(z) + Math.cos(a) * r, d.r + (Math.sin(a) > 0 ? Math.sin(a) * r * (d.archTop ?? 0.94) : Math.sin(a) * r)] }))
  // Corner of the cabin: where the outline looks half forward, half sideways.
  let ca = 0, cb = cab.nu
  for (let u = 0; u < cab.nu; u += 0.05) { const a = cab.at(u, 3), b = cab.at(u + 0.05, 3), t = Math.abs(b[2] - a[2]) / (Math.abs(b[0] - a[0]) + 1e-6); if (t < 0.8 && u < cab.nu / 2) ca = u; if (t > 0.8 && u > cab.nu / 2) cb = u }
  const A = cab.along(ca), B = cab.along(cb), c = d.cabin, pane = c.pane ?? [0.13, 0.9], y0 = pane[0] * H, y1 = pane[1] * H, zc = (z: number) => cab.metre(z, 3)
  const gA = c.pillar ?? 0.05
  p.add(2, 3, rect(-1, y0 - 0.03, A - gA * 0.4, y1), c.round ?? 0.07)
  if (c.back !== false) p.add(2, 3, rect(B + gA, (c.back ?? pane[0]) * H, cEnd + 1, y1 - 0.01), 0.07)
  c.sides.forEach(([z0, z1, cut], i) => {
    const u0 = z0 === null ? A + gA : zc(z0), u1 = z1 === null ? B - gA : zc(z1), k = cut ?? 0
    const shape: P2[] = [[u0 + (i === 0 ? c.lead ?? 0.16 : 0), y0], [u1, y0], [u1 - k, y1], [u0, y1]]
    if (i === 0 && (c.lead ?? 0.16) > 0) shape.splice(0, 1, [u0 + 0.02, y0])
    p.add(2, 3, shape, 0.035)
    if (c.frames !== false) p.add(2, i % 2 ? 1 : 0, rect(Math.min(u0, u1) - 0.032, -0.2, u1 + 0.032, y1 + 0.045), 0.05)
  })
  const arch = (z: number, y: number): boolean => d.axles.some((a) => Math.hypot(z - a, y - d.r) < d.r + 0.13)
  d.doors.forEach(([z0, z1], i) => {
    const pts: P2[] = [], sill = (z: number) => low(z) + 0.085, push = (z: number, y: number) => {
      if (!arch(z, y)) { pts.push([z, y]); return }
      for (const a of d.axles) { const q = Math.hypot(z - a, y - d.r), r = d.r + 0.13; if (q < r) pts.push([a + ((z - a) / (q || 1)) * r, d.r + ((y - d.r) / (q || 1)) * r]) }
    }
    for (let k = 0; k <= 8; k++) push(z0, lerp(belt(z0) + 0.3, sill(z0), k / 8))
    for (let k = 1; k < 8; k++) push(lerp(z0, z1, k / 8), sill(lerp(z0, z1, k / 8)))
    for (let k = 0; k <= 8; k++) push(z1, lerp(sill(z1), belt(z1) + 0.3, k / 8))
    p.add(0, i % 2 ? 1 : 0, at(pts), 0.05)
  })
  const L = d.lines
  if (L.bonnet) p.add(1, 0, rect(L.bonnet[0] - d.rear, -1, L.bonnet[1] - d.rear, L.bonnet[2]), 0.12)
  if (L.deck) p.add(1, 1, rect(-1, -1, L.deck[0] - d.rear, L.deck[1]), 0.1)
  if (L.open) p.add(1, 3, rect(L.open[0] - d.rear, -1, L.open[1] - d.rear, L.open[2]), 0.03)
  // The deck under the cabin would hide the seats.
  if (c.base[0] - c.base[1] > 0.5) p.add(1, 3, rect(c.base[1] - d.rear + 0.06, -1, c.base[0] - d.rear - 0.1, c.wide[0] - 0.05), 0.2)
  for (const [y, u, back] of L.bumpers ?? []) p.add(0, back ? 1 : 0, back ? rect(end - u, -1, end + 1, y) : rect(-1, -1, u, y), 0.04)
  if (L.gate) { p.add(0, 0, rect(end - L.gate[0], L.gate[1], end + 1, 9), 0.05); p.add(2, 0, rect(B + 0.01, -1, cEnd + 1, H * 0.97), 0.05) }
  if (L.flap) p.add(0, 1, rect(U(L.flap[0]) - 0.085, L.flap[1] - 0.085, U(L.flap[0]) + 0.085, L.flap[1] + 0.085), 0.03)
  for (const t of L.trims ?? []) p.add(0, 2, t.map(([u, y]): P2 => [u < 0 ? end + u : u, y]), 0.03)
  for (const t of L.cladding ?? []) p.add(0, 2, at(t), 0.02)
  if (L.sunroof) p.add(3, 0, rect(L.sunroof[0] - d.rear, -1, L.sunroof[1] - d.rear, L.sunroof[2]), 0.05)
}

// ---- Geometry ---------------------------------------------------------------

function patch(sh: Shell, v0: number, v1: number, cols: number, rows: number, coords: (u: number, v: number, p: V3) => V3, bend: ((p: V3) => V3) | null) {
  const n = (cols + 1) * (rows + 1), pos = new Float32Array(n * 6), nor = new Float32Array(n * 6), uv = new Float32Array(n * 6), idx: number[] = [], e = (0.45 * sh.nu) / cols, h = (0.4 * (v1 - v0)) / rows
  const f = (u: number, v: number) => { const p = sh.at(u, v); return bend ? bend(p) : p }
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const u = (i / cols) * sh.nu, v = lerp(v0, v1, j / rows), raw = sh.at(u, v), p = bend ? bend(raw) : raw, k = j * (cols + 1) + i
    const a = f(u - e, v), b = f(u + e, v), c = f(u, v - h), d = f(u, v + h)
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = d[0] - c[0], by = d[1] - c[1], bz = d[2] - c[2]
    let x = bz * ay - by * az, y = bx * az - bz * ax, z = by * ax - bx * ay
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l
    const m = coords(u, v, raw)
    // Both halves have to meet exactly in the middle.
    if (Math.abs(raw[0]) < 0.004) p[0] = 0
    for (const [o, s] of [[k, 1], [k + n, -1]] as const) { pos.set([p[0] * s, p[1], p[2]], o * 3); nor.set([x * s, y, z], o * 3); uv.set(m, o * 3) }
    if (i < cols && j < rows) { const r = cols + 1; idx.push(k, k + 1, k + r + 1, k, k + r + 1, k + r, n + k, n + k + r + 1, n + k + 1, n + k, n + k + r, n + k + r + 1) }
  }
  return { pos, nor, uv, idx }
}
function join(parts: ReturnType<typeof patch>[]) {
  const g = new THREE.BufferGeometry(), idx: number[] = []
  const all = (k: 'pos' | 'nor' | 'uv') => { const a = new Float32Array(parts.reduce((s, p) => s + p[k].length, 0)); let o = 0; for (const p of parts) { a.set(p[k], o); o += p[k].length } return a }
  let base = 0
  for (const p of parts) { for (const i of p.idx) idx.push(i + base); base += p.pos.length / 3 }
  g.setAttribute('position', new THREE.BufferAttribute(all('pos'), 3)); g.setAttribute('normal', new THREE.BufferAttribute(all('nor'), 3)); g.setAttribute('aAt', new THREE.BufferAttribute(all('uv'), 3)); g.setIndex(idx)
  g.computeBoundingSphere()
  return g
}

export interface CarParts { d: Design; shell: THREE.BufferGeometry; glass: THREE.BufferGeometry; parts: THREE.BufferGeometry; wheel: THREE.BufferGeometry; plan: Plan; map: THREE.DataTexture; /** Hips of the driver. */ hip: V3; height: number; tris: number }
const cache = new Map<string, CarParts>(), skins = new Map<string, Pick<CarParts, 'shell' | 'glass' | 'wheel'>>(), maps = new Map<string, { plan: Plan; map: THREE.DataTexture; body: Shell; cab: Shell }>()
/** Everything one kind of car is drawn with. detail 1 is close up, 0 for traffic far away. */
export function carParts(kind: CarKind, detail: 0 | 1 = 1, wreck = false, driver = false): CarParts {
  const key = `${kind}${detail}${wreck}${driver}`, hit = cache.get(key)
  if (hit) return hit
  const d = DESIGNS[kind]
  if (!d) throw new Error(`Unknown car "${kind}". Kinds: ${CARS.join(', ')}`)
  let m = maps.get(kind)
  if (!m) {
    const body = lowerBody(d), cab = cabin(d), mid = cab.at(cab.nu / 2, 6), foot = cab.at(cab.nu / 2, 0), plan = new Plan(d, body, cab, mid[1] - foot[1])
    drawPlan(d, plan)
    maps.set(kind, (m = { plan, body, cab, map: plan.texture() }))
  }
  const { plan, body, cab } = m, q = detail ? 1 : 0.42, n = (x: number) => Math.max(6, Math.round(x * q)), seed = kind.length * 7
  // A burnt body sags on its springs and its thin sheets buckle.
  const bend = wreck ? (p: V3): V3 => { const k = noise3(p[0] * 2.1 + 3, p[1] * 2.6, p[2] * 1.9, seed) * 0.055 + noise3(p[0] * 7, p[1] * 7, p[2] * 6, seed + 5) * 0.012, s = smooth((p[1] - 0.6) / 0.8); return [p[0] * (1 + k), p[1] - s * (0.03 + Math.abs(k) * 0.7), p[2] + k * 0.6] } : null
  const long = body.length / 6, y0 = (u: number) => cab.at(u, 0)[1], y1 = (u: number) => cab.at(u, 6)[1]
  // With and without a driver only the inside differs.
  const skinKey = `${kind}${detail}${wreck}`, skin = skins.get(skinKey), shell = skin?.shell ?? join([
    patch(body, 0, 6.6, n(104 * long), n(17), (u, _v, p) => [body.along(u), p[1], 0], bend),
    patch(body, 6.6, body.nv, n(60 * long), n(8), (_u, _v, p) => [p[2] - d.rear, Math.max(0.02, Math.abs(p[0])), 1], bend),
    patch(cab, 0, 6.4, n(56 * long), n(9), (u, _v, p) => [cab.along(u), clamp((p[1] - y0(u)) / (y1(u) - y0(u)), 0, 1.02) * plan.cabH, 2], bend),
    patch(cab, 6.4, cab.nv, n(40 * long), n(6), (_u, _v, p) => [p[2] - d.rear, Math.max(0.02, Math.abs(p[0])), 3], bend),
  ])
  const glass = skin?.glass ?? join([patch(cab, 0.3, 6.2, n(48 * long), n(6), (u, _v, p) => [cab.along(u), clamp((p[1] - y0(u)) / (y1(u) - y0(u)), 0, 1.02) * plan.cabH, 2], null)])
  const s = new Sculpt(detail ? 1 : 0.5).paint({ shade: 0, rough: 0.6 })
  const tools: Tools = { d, detail, wreck, driver, side: (z, y) => { let lo = 0, hi = body.nv - 4; const u = uAt(body, z); for (let i = 0; i < 18; i++) { const k = (lo + hi) / 2; if (body.at(u, k)[1] < y) lo = k; else hi = k } return body.at(u, lo)[0] }, pillar: (z, y) => { const u = uAt(cab, z, 2); let lo = 0, hi = 6; for (let i = 0; i < 18; i++) { const k = (lo + hi) / 2; if (cab.at(u, k)[1] < y) lo = k; else hi = k } return cab.at(u, lo)[0] }, belt: (z) => knots(d.belt, z), low: (z) => knots(d.low, z), top: (z) => knots(d.top, z), roof: (z) => knots(d.cabin.roof, z) }
  d.parts(s, tools)
  const turned = () => { const w = new Sculpt(detail ? 1 : 0.5).paint({ shade: 0 }); d.wheel(w, d.r, d.tyre, detail, wreck); return w.build() }
  const parts = s.build(), wheel = skin?.wheel ?? turned(), height = knots(d.cabin.roof, (d.cabin.top[0] + d.cabin.top[1]) / 2), count = (g: THREE.BufferGeometry) => (g.getIndex()?.count ?? 0) / 3
  const out: CarParts = { d, shell, glass, parts, wheel, plan, map: m.map, hip: tools.hip ?? [...d.seat], height, tris: count(shell) + count(glass) + count(parts) + count(wheel) * 4 }
  cache.set(key, out); skins.set(skinKey, out)
  return out
}
const uAt = (sh: Shell, z: number, v = 4) => { let lo = 0.5, hi = sh.nu - 0.5; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (sh.at(m, v)[2] > z) lo = m; else hi = m } return (lo + hi) / 2 }

// ---- Materials --------------------------------------------------------------

/** Value noise and the picture a shiny thing shows of its surroundings: the sky map has no trees or houses in it, so a dark skyline is added. */
export const REAL_GLSL = /* glsl */ `
float rh(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float rn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y), mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z); }`
export const SURROUND_GLSL = /* glsl */ `
#ifdef USE_ENVMAP
vec3 surroundings(vec3 viewDir, vec3 n, float rough){
  vec3 c = getIBLRadiance(viewDir, n, rough), r = transformDirectionByInverseViewMatrix(reflect(-viewDir, n), viewMatrix);
  float a = atan(r.x, r.z), h = .03 + .1 * rn(vec3(a * 2.2, 3., 7.)) * rn(vec3(a * 9., 1., 2.)) + .02 * rn(vec3(a * 40., 5., 1.)), soft = .012 + rough * .5;
  float m = smoothstep(h + soft, h - soft, r.y);
  return c * mix(1., mix(.2, .5, smoothstep(.0, -.5, r.y)), m);
}
#endif`
/** Swaps the reflection of a standard material for one with a skyline. */
export const withSurroundings = (frag: string) => frag
  .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace(/getIBLRadiance\( geometryViewDir, geometryNormal, material\.roughness \)/, 'surroundings( geometryViewDir, geometryNormal, material.roughness )').replace(/getIBLRadiance\( geometryViewDir, geometryClearcoatNormal, material\.clearcoatRoughness \)/, 'surroundings( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness )'))
  .replace('#include <envmap_physical_pars_fragment>', `#include <envmap_physical_pars_fragment>\n${SURROUND_GLSL}`)

const VERT_PARS = /* glsl */ `
#include <common>
${REAL_GLSL}
varying vec3 vObj; varying float vUp, vBent; varying vec4 vState; varying vec3 vPaint;
#ifdef USE_INSTANCING
attribute vec4 iState; attribute vec3 iPaint;
#else
uniform vec4 uState; uniform vec3 uPaint;
#ifndef WHEEL
#define DENTS
uniform vec4 uHit[5]; uniform float uHits;
vec3 crush(vec3 p){
  vec3 o = p, rough = (vec3(rn(p * 9. + 3.), rn(p * 9. + 17.), rn(p * 9. + 31.)) - .5) * .16;
  for (int i = 0; i < 5; i++) { vec3 d = p - uHit[i].xyz; float k = exp(-dot(d, d) * 5.5) * uHit[i].w; o += (rough - normalize(vec3(uHit[i].x, .12, uHit[i].z * .6)) * .34) * k; }
  return o;
}
#endif
#endif`
const VERT_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
#ifdef DENTS
if (uHits > .5) { vec3 a = normalize(cross(objectNormal, vec3(.31, .9, .2))), b = cross(objectNormal, a), p0 = crush(position); objectNormal = normalize(cross(crush(position + a * .04) - p0, crush(position + b * .04) - p0)); }
#endif`
const VERT_MAIN = /* glsl */ `
#include <begin_vertex>
vObj = position; vBent = 0.;
#ifdef DENTS
if (uHits > .5) { transformed = crush(transformed); for (int i = 0; i < 5; i++) { vec3 d = position - uHit[i].xyz; vBent = max(vBent, exp(-dot(d, d) * 3.) * uHit[i].w); } }
#endif
#ifdef USE_INSTANCING
vState = iState; vPaint = iPaint;
#else
vState = uState; vPaint = uPaint;
#endif
vUp = transformDirectionByInverseViewMatrix(transformedNormal, viewMatrix).y;`
const vertex = (s: string) => s.replace('#include <common>', VERT_PARS).replace('#include <beginnormal_vertex>', VERT_NORMAL).replace('#include <begin_vertex>', VERT_MAIN)

const FRAG_PARS = /* glsl */ `
#include <common>
${REAL_GLSL}
varying vec3 vObj; varying float vUp, vBent; varying vec4 vState; varying vec3 vPaint;
float gRough = .5, gMetal = 0., gCoat = 0., gBump = 0.; vec3 gGlow = vec3(0.);
/** Dust thrown up from the road, thickest behind the wheels, and a film on everything that looks up. */
float grime(float amount){
#ifdef WHEEL
  float wn = rn(vObj * 13.), wr = length(vObj.yz); return clamp((.18 + .5 * smoothstep(.35, .8, wn) * step(.2, wr)) * amount * 1.1, 0., .8);
#endif
  // Turned against the car in every step, or the dust lies in squares.
  const mat3 T = mat3(0., .8, .6, -.8, .36, -.48, -.6, -.48, .64); vec3 a = T * vObj, b = T * a;
  float n = rn(a * 2.9) * .45 + rn(b * 6.7) * .33 + rn(a * 17.) * .22, streak = rn(vec3(vObj.x * 14., vObj.y * 1.2, vObj.z * 14.));
  float low = smoothstep(.95, .12, vObj.y + (n - .5) * .5) * (.55 + .6 * n), film = smoothstep(.35, 1., vUp) * (.12 + .3 * smoothstep(.45, .8, n));
  return clamp((low + film + streak * streak * .12) * amount * 1.5, 0., .92);
}`
/** A photograph of rusted steel, darkened by soot and dusted with ash. */
const BURNT = /* glsl */ `
uniform sampler2D tRust;
vec4 burnt(vec3 p){
  vec3 w = abs(cross(dFdx(p), dFdy(p))); w /= w.x + w.y + w.z + 1e-12; w *= w; w /= w.x + w.y + w.z + 1e-6;
  vec4 t = texture2D(tRust, p.zy * .8) * w.x + texture2D(tRust, p.xz * .8) * w.y + texture2D(tRust, p.xy * .8) * w.z;
  float a = rn(p * 1.7 + 4.) * .55 + rn(p * 5.1) * .28 + rn(p * 17.) * .17, b = rn(p * 2.3 + 20.) * .5 + rn(p * 8.) * .3 + rn(p * 31.) * .2, l = dot(t.rgb, vec3(.3, .5, .2));
  vec3 c = mix(vec3(l), t.rgb, .62) * .62; c = mix(c, vec3(.017, .016, .015) + l * .06, smoothstep(.4, .72, a + smoothstep(.6, 1.4, p.y) * .12 + (l - .3) * .25) * .93);
  return vec4(mix(c, vec3(.2, .19, .175) * (.55 + l * 1.6), smoothstep(.5, .98, b + vUp * .24 + (l - .3) * .4) * .5), t.a + b * .3);
}`
/** Turns a height in gBump into a normal, the way three.js does it for bump maps. The tilt has a limit and fades with distance, or thin parts and far relief break up into dots. */
const BUMP = /* glsl */ `
#include <normal_fragment_maps>
{ vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
  vec3 tilt = sign(det) * (dFdx(gBump) * r1 + dFdy(gBump) * r2) / max(abs(det), 1e-12); float much = length(tilt), foot = max(length(sx), length(sy));
  normal = normalize(normal - tilt * min(1., .6 / max(much, 1e-6)) / (1. + foot * 90.)); vec3 toEye = normalize(vViewPosition); float away = dot(normal, toEye); if (away < .04) normal = normalize(normal + toEye * (.04 - away)); }`
const SHELL_PARS = /* glsl */ `
varying vec3 vAt; varying float vPlate; uniform sampler2D tPlan, tLamp, tPlate; uniform vec4 uRows; uniform vec2 uPlan; uniform float uFlat, uScratch;
uniform vec4 uLA[${10}]; uniform vec4 uLB[${10}]; uniform int uLN; uniform float uEnd;
vec4 planAt(){ int z = int(vAt.z + .5); return (texture2D(tPlan, vec2(vAt.x, vAt.y + uRows[z]) / uPlan) - .5) * ${(RANGE * 2).toFixed(3)}; }
float box2(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }`
const SHELL_COLOR = /* glsl */ `
#include <color_fragment>
{
  vec4 pl = planAt(); vec2 fw = fwidth(vAt.xy); float px = max(max(fw.x, fw.y), 1e-5);
  diffuseColor.a = clamp(pl.b / min(px, .04) + .5, 0., 1.);
  if (diffuseColor.a < .02) discard;
  float n1 = rn(vObj * 5.3), n2 = rn(vObj * 21.), n3 = rn(vObj * 70.);
#ifdef WRECK
  vec4 b = burnt(vObj); diffuseColor.rgb = b.rgb; gRough = .92; gMetal = .1; gBump = b.a * .003 + n3 * .001;
  float gap = min(abs(pl.r), abs(pl.a)); diffuseColor.rgb *= smoothstep(.0, .007, gap); gBump += smoothstep(.0, .012, gap) * .005;
  if (vAt.z < .5) for (int i = 0; i < 10; i++) { if (i >= uLN) break; vec4 a = uLA[i], q = uLB[i]; if (q.w > 5.5) continue; vec2 p = vAt.xy - a.xy; if (a.x < .01 || a.x > uEnd) p.x *= vObj.x < 0. ? -1. : 1.; p.x += p.y * q.x; if (box2(p, a.zw, q.y) < 0.) discard; }
  if (!gl_FrontFacing) diffuseColor.rgb = vec3(.012, .011, .01) * (1. + n2);
#else
  vec3 paint = vPaint; float gap = min(abs(pl.r), abs(pl.a));
  diffuseColor.rgb = paint; gRough = mix(.38, .62, uFlat); gMetal = mix(.35, 0., uFlat); gCoat = 1. - uFlat;
  // Scratches show primer, then bare steel, and the edges of panels chip first.
  float wear = smoothstep(.8, .84, rn(vec3(vObj.x * 5., vObj.y * 70., vObj.z * 2.6)) * .5 + n1 * .25 + vBent * .42 + smoothstep(.02, 0., gap) * .06) * step(.01, uScratch) * smoothstep(.05, .3, vBent);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.11, .108, .1), vec3(.055, .035, .024), step(.62, n2)), wear * .85); gCoat *= 1. - wear;
  float trim = clamp(.5 - pl.g / px, 0., 1.);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.018) * (.8 + .4 * n3), trim); gRough = mix(gRough, .66, trim); gMetal *= 1. - trim; gCoat *= 1. - trim; gBump += trim * n3 * .0002;
  // Under the windows the shell goes on inside: that part is dark like the rest of the inside.
  float lip = step(.5, vAt.z) * step(vAt.z, 1.5) * smoothstep(.052, .044, pl.b); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012), lip); gCoat *= 1. - lip; gMetal *= 1. - lip; gRough = mix(gRough, .9, lip);
  // Rubber around every window and the turned lip of the arches.
  float seal = clamp((.013 - pl.b) / px + .5, 0., 1.) * step(1.5, vAt.z);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012), seal); gRough = mix(gRough, .5, seal); gCoat *= 1. - seal;
  float hw = .0027, line = min(1., hw / (px * .75)) * (1. - smoothstep(max(hw - px * .5, 0.), hw + px * .75, gap));
  diffuseColor.rgb *= 1. - line * .94; gCoat *= 1. - line; gMetal *= 1. - line; gRough = mix(gRough, 1., line);
  gBump += (smoothstep(.0, .009, gap) - 1.) * .0035 * smoothstep(.005, .0014, px);
  vec2 dX = dFdx(vAt.xy), dY = dFdy(vAt.xy);
  if (vAt.z < .5) for (int i = 0; i < ${10}; i++) {
    if (i >= uLN) break;
    vec4 a = uLA[i], b = uLB[i]; vec2 p = vAt.xy - a.xy; if (a.x < .01 || a.x > uEnd) p.x *= vObj.x < 0. ? -1. : 1.; p.x += p.y * b.x; float dd = box2(p, a.zw, b.y);
    if (dd > .012) continue;
    float in1 = clamp(.5 - dd / px, 0., 1.), rim = clamp((.006 - abs(dd - .003)) / px + .5, 0., 1.); int kind = int(b.w + .5);
    vec3 N = normalize(vNormal), V = normalize(vViewPosition), sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, N), r2 = cross(N, sx); float det = dot(sx, r1);
    vec3 tu = (r1 * dFdx(vAt.x) + r2 * dFdy(vAt.x)) / det, tv = (r1 * dFdx(vAt.y) + r2 * dFdy(vAt.y)) / det;
    float nv = max(dot(N, V), .25); vec2 slide = -vec2(dot(V, tu), dot(V, tv)) / nv * (kind > 3 ? .01 : .02); slide = clamp(slide, -a.zw * .28, a.zw * .28);
    vec2 q = (p + slide) / a.zw * .5 + .5; if (b.z < 0.) q.x = 1. - q.x; q = clamp(q, .015, .985);
    vec3 c;
    if (kind == 6) {
      vec2 g = p / a.zw * .5 + .5; float id = floor(vPlate + .5); vec2 cl = vec2(mod(id, 2.), floor(id * .5));
      c = textureGrad(tPlate, (cl + g) / vec2(2., 4.), dX * .5 / a.zw / vec2(2., 4.), dY * .5 / a.zw / vec2(2., 4.)).rgb * (.86 + .12 * n3); gRough = mix(gRough, .42, in1);
    } else {
      vec2 cellv = vec2(mod(float(kind), 2.), 2. - floor(float(kind) * .5)); c = textureGrad(tLamp, (cellv + q) / vec2(2., 3.), dX * .5 / a.zw / vec2(2., 3.), dY * .5 / a.zw / vec2(2., 3.)).rgb;
      if (kind < 2) { float k = vState.x * smoothstep(.62, .05, length((q - vec2(kind == 0 ? .36 : .5, .5)) * vec2(1.5, 1.))); gGlow += vec3(1., .93, .8) * (vState.x * .5 * dot(c, vec3(.4)) + k * k * 9.) * in1; c = c * .8 + .012; }
      else if (kind < 4) { float amber = step(c.b, c.g * .45) * step(c.r * .3, c.g) * step(.25, c.r), side = vObj.x > 0. ? 1. : -1., blink = clamp(vState.z * side, 0., 1.) + step(1.5, vState.z); gGlow += (c * c * (1. - amber) * (vState.y * 5. + min(vState.x, 1.) * .55) * vec3(1., .16, .12) + c * amber * min(blink, 1.) * 4.) * in1; }
      gRough = mix(gRough, kind > 3 ? .5 : .06, in1); gCoat = mix(gCoat, kind > 3 ? 0. : 1., in1);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, c, in1) * (1. - rim * .9); gMetal *= 1. - in1; gCoat *= 1. - rim; gBump *= 1. - in1;
  }
  float g = grime(vState.w) * (1. - trim * .55); vec3 dust = mix(vec3(.21, .172, .125), vec3(.11, .088, .064), smoothstep(.5, .1, vObj.y));
  diffuseColor.rgb = mix(diffuseColor.rgb, dust * (.8 + .4 * n2), g); gRough = mix(gRough, .96, g); gCoat *= 1. - smoothstep(.0, .6, g) * .96; gMetal *= 1. - g; gGlow *= 1. - g * .6;
  if (!gl_FrontFacing) { diffuseColor.rgb = vec3(.035, .034, .033) * (.8 + .4 * n3); gRough = .85; gMetal = gCoat = 0.; gGlow = vec3(0.); gBump = 0.; }
#endif
}`
/** Without a graphics card: paint, and dark windows. */
const PLAIN_SHELL = /*@__PURE__*/ hint(`
#ifdef WRECK
diffuseColor.rgb = vec3(.05, .042, .036);
#else
diffuseColor.rgb = planAt().b < 0. ? vec3(.02, .023, .026) : vPaint;
#endif
diffuseColor.a = 1.;`)
const PLAIN_PARTS = /*@__PURE__*/ hint(`
#ifdef WRECK
diffuseColor.rgb = vec3(.05, .042, .036);
#else
if (vColor.r > .97 && vColor.b > .97 && vColor.g < .03) diffuseColor.rgb = vPaint; else if (vColor.b > .97 && vColor.r < .03) diffuseColor.rgb = vec3(.018);
#endif
glow += vColor.rgb * vMat.z * 10.;`)
const finish = (f: string) => withSurroundings(f)
  .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
  .replace('#include <normal_fragment_maps>', BUMP).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gGlow;')
  .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= gCoat;\n#endif')

interface Look { state: { value: THREE.Vector4 }; paint: { value: THREE.Color }; hits: { value: number }; hit: { value: THREE.Vector4[] }; scratch: { value: number } }
export const carLook = (paint: ColorLike = '#777a7d', dirt = 0.35): Look => ({ state: { value: new THREE.Vector4(0, 0, 0, dirt) }, paint: { value: toColor(paint) }, hits: { value: 0 }, hit: { value: Array.from({ length: 5 }, () => new THREE.Vector4()) }, scratch: { value: 0 } })
const LAMP: Record<Lamp[0], number> = { head: 0, round: 1, tail: 2, stack: 3, mesh: 4, slats: 5, plate: 6 }

let plateMap: THREE.CanvasTexture | null = null
/** Eight number plates of no country. */
function plates() {
  if (plateMap) return plateMap
  const c = document.createElement('canvas'), g = c.getContext('2d')!, rng = new Rng(12), pick = (from: string, n: number) => Array.from({ length: n }, () => from[rng.int(0, from.length - 1)]).join('')
  c.width = 1024; c.height = 512; g.textAlign = 'center'; g.textBaseline = 'middle'
  for (let i = 0; i < 8; i++) {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 128
    g.fillStyle = '#d3d1c6'; g.fillRect(x, y, 512, 128); g.strokeStyle = '#26262a'; g.lineWidth = 5; g.strokeRect(x + 9, y + 9, 494, 110)
    g.fillStyle = '#1b1b1f'; g.font = '700 104px "Arial Narrow", "Roboto Condensed", Arial, sans-serif'; g.fillText(`${pick('ABCEHKLMPRTX', 2)} ${pick('0123456789', 3)} ${pick('ABCEHKLMPRTX', 1)}`, x + 256, y + 70, 440)
  }
  plateMap = new THREE.CanvasTexture(c); plateMap.colorSpace = THREE.SRGBColorSpace; plateMap.anisotropy = 4
  return plateMap
}

/** What light that bounces off trim, tyres and burnt steel looks like. The colours of the sculpt are only codes. */
const SOOTY = new THREE.Color(0.055, 0.045, 0.038)
/** Paint, trim, lamps and gaps in one material. */
export function shellMaterial(c: CarParts, look: Look, wreck = false) {
  const { d, plan, map } = c, m = wreck ? new THREE.MeshStandardMaterial() : new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.035 })
  m.side = THREE.DoubleSide; m.alphaToCoverage = true; m.userData.albedo = wreck ? SOOTY : look.paint.value
  const rust = wreck ? tileSet('metal-rusted') : null
  if (wreck) m.defines = { ...m.defines, WRECK: '' }
  const A: THREE.Vector4[] = [], B: THREE.Vector4[] = []
  for (const [kind, u0, u1, y0, y1, o = {}] of d.lamps) { const mid = u0 === -u1, back = o.back ?? (!mid && u0 < 0), a = back ? plan.body.length + u0 : u0, b = back ? plan.body.length + u1 : u1; A.push(new THREE.Vector4((a + b) / 2, (y0 + y1) / 2, Math.abs(b - a) / 2, (y1 - y0) / 2)); B.push(new THREE.Vector4(o.skew ?? 0, o.round ?? 0.03, o.flip ? -1 : 1, LAMP[kind])) }
  const count = A.length
  while (A.length < 10) { A.push(new THREE.Vector4(-99, 0, 0, 0)); B.push(new THREE.Vector4()) }
  const lamps = loadTexture('/game-assets/real/nature/lamps.webp', { repeat: false })
  m.onBeforeCompile = (s, r) => {
    if (rust) { useRenderer(r); s.uniforms.tRust = rust.color }
    Object.assign(s.uniforms, { tPlan: { value: map }, tLamp: { value: lamps }, tPlate: { value: plates() }, uRows: { value: new THREE.Vector4(...plan.off) }, uPlan: { value: new THREE.Vector2(plan.w, plan.h) }, uFlat: { value: d.matt ? 1 : 0 }, uScratch: look.scratch, uLA: { value: A }, uLB: { value: B }, uLN: { value: count }, uEnd: { value: plan.body.length - 0.01 }, uState: look.state, uPaint: look.paint, uHits: look.hits, uHit: look.hit })
    s.vertexShader = vertex(s.vertexShader).replace('void main() {', 'attribute vec3 aAt; varying vec3 vAt; varying float vPlate;\nvoid main() {\nvAt = aAt;').replace('vUp =', 'vPlate = floor(rh(vPaint * 91.7 + 3.) * 7.99);\nvUp =')
    s.fragmentShader = finish(s.fragmentShader.replace('#include <common>', FRAG_PARS + (wreck ? BURNT : '') + SHELL_PARS).replace('#include <color_fragment>', SHELL_COLOR + PLAIN_SHELL))
  }
  m.customProgramCacheKey = () => `carshell${wreck}`
  return m
}
/** Tinted glass that shows the inside where you look straight at it and the sky where you do not. */
export function glassMaterial(c: CarParts, look: Look) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.03, transparent: true, depthWrite: false, premultipliedAlpha: true }), { plan, map, d } = c, w = d.cabin.wide[0]
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tPlan: { value: map }, uRows: { value: new THREE.Vector4(...plan.off) }, uPlan: { value: new THREE.Vector2(plan.w, plan.h) }, uState: look.state, uPaint: look.paint, uHits: look.hits, uHit: look.hit, uWipe: { value: new THREE.Vector3(w, knots(d.belt, d.cabin.base[0]), d.cabin.base[0] - 0.55) }, uDark: { value: d.cabin.dark ?? 0.42 } })
    s.vertexShader = vertex(s.vertexShader).replace('void main() {', 'attribute vec3 aAt; varying vec3 vAt;\nvoid main() {\nvAt = aAt;')
    s.fragmentShader = finish(s.fragmentShader.replace('#include <common>', `${FRAG_PARS}\nuniform vec3 uWipe; uniform float uDark; varying vec3 vAt; uniform sampler2D tPlan; uniform vec4 uRows; uniform vec2 uPlan; float gSmear = 0.;`).replace('#include <color_fragment>', /* glsl */ `
      { float hole = (texture2D(tPlan, vec2(vAt.x, vAt.y + uRows.z) / uPlan).b - .5) * ${(RANGE * 2).toFixed(3)}; if (hole > .004) discard;
        float n = rn(vObj * 3.) * .6 + rn(vObj * 17.) * .4, wiped = 0.;
        if (vObj.z > uWipe.z) for (int i = 0; i < 2; i++) { float r = length(vec2(vObj.x - uWipe.x * (i == 0 ? -.62 : .08), (vObj.y - uWipe.y) * 1.25)); wiped = max(wiped, smoothstep(uWipe.x * .68, uWipe.x * .66, r) * smoothstep(.1, .13, r)); }
        gSmear = vState.w * (.05 + .13 * smoothstep(.25, .85, n) + .16 * smoothstep(-.05, 0., hole)) * (1. - wiped * .88); gRough = .03 + gSmear * .25; diffuseColor.rgb = vec3(.2, .165, .12); }` + hint('discard;')))
      .replace('#include <opaque_fragment>', /* glsl */ `
        { float nv = saturate(dot(geometryNormal, geometryViewDir)), f = pow(1. - nv, 5.); float a = clamp(max(mix(uDark, 1., f), gSmear), 0., 1.);
          gl_FragColor = vec4(totalSpecular * 1.35 + totalDiffuse * gSmear + vec3(.004, .006, .006), a); }`)
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\n#ifdef FOG_EXP2\nfloat fogFactor = 1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);\n#else\nfloat fogFactor = smoothstep(fogNear, fogFar, vFogDepth);\n#endif\ngl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * gl_FragColor.a, fogFactor);\n#endif')
      .replace('#include <premultiplied_alpha_fragment>', '')
  }
  m.customProgramCacheKey = () => 'carglass'
  return m
}
/** Seats, trim, chassis and wheels. Colours from the sculpt: pure magenta is the paint of the car, pure blue is tyre rubber. */
export function partsMaterial(look: Look, wreck = false, wheel = false) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true }); m.userData.albedo = SOOTY
  m.defines = { ...m.defines, ...(wreck && { WRECK: '' }), ...(wheel && { WHEEL: '' }) }
  const rust = wreck ? tileSet('metal-rusted') : null
  m.onBeforeCompile = (s, r) => {
    if (rust) { useRenderer(r); s.uniforms.tRust = rust.color }
    Object.assign(s.uniforms, { uState: look.state, uPaint: look.paint, uHits: look.hits, uHit: look.hit })
    s.vertexShader = vertex(s.vertexShader).replace('void main() {', 'attribute vec3 aMat; varying vec3 vMat;\nvoid main() {\nvMat = aMat;')
    s.fragmentShader = finish(s.fragmentShader.replace('#include <common>', `${FRAG_PARS}\nvarying vec3 vMat;${wreck ? BURNT : ''}`).replace('#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      { vec3 c = vColor.rgb; gRough = vMat.x; gMetal = vMat.y; float n = rn(vObj * 9.), f = rn(vObj * 40.);
#ifdef WRECK
        vec4 q = burnt(vObj); c = q.rgb * .8; gRough = .93; gMetal = .1; gBump = q.a * .003;
#else
        if (c.r > .97 && c.b > .97 && c.g < .03) { c = vPaint; gRough = .36; }
        else if (c.b > .97 && c.r < .03) {
          c = vec3(.018); gMetal = 0.; gRough = .86;
#ifdef WHEEL
          float r = length(vObj.yz), a = atan(vObj.y, vObj.z) * r, x = vObj.x, mud = step(.9, vMat.x), h = 0.;
          if (vMat.y > .5) { float row = floor(x / .034 + .5), g1 = smoothstep(.004, .0075, abs(fract(x / .034) - .5) * .034), g2 = smoothstep(.002, .005, abs(fract(a / mix(.028, .062, mud) + row * .37 + x * 6.) - .5) * mix(.028, .062, mud)); h = min(mix(g1, step(.5, fract(x / .07 + floor(a / .062) * .5)), mud * .6), g2); c = vec3(.018) * mix(.3, 1., h); gBump = h * .004; }
          else { float k = smoothstep(.0, .0015, abs(fract(r / .021) - .5) * .021 - .006); c = vec3(.017, .0165, .016) * (.8 + .4 * k); gBump = k * .0008; }
#endif
        }
        float g = grime(vState.w * 1.15) * (vMat.z > .02 ? 0. : 1.); c = mix(c, vec3(.17, .138, .1) * (.8 + .4 * f), g); gRough = mix(gRough, .95, g); gMetal *= 1. - g;
        gGlow += c * vMat.z * 10. * step(.02, vMat.z);
#endif
        diffuseColor.rgb = c; }` + PLAIN_PARTS))
  }
  m.customProgramCacheKey = () => `carparts${wreck}${wheel}`
  return m
}

// ---- Car --------------------------------------------------------------------

/** Soft dark patch under a car, where neither sun nor sky reaches. */
export function underShadow() {
  const m = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = position.xz * 2.;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <color_fragment>', 'vec2 e = smoothstep(vec2(1.), vec2(.52, .8), abs(vQ)); diffuseColor.a = e.x * e.y * .78;')
  }
  m.customProgramCacheKey = () => 'carunder'
  return m
}
let under: { g: THREE.PlaneGeometry; m: THREE.MeshBasicMaterial } | null = null
export const underParts = () => (under ??= { g: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m: underShadow() })
/** Where the wheels of a design stand: x, y, z and whether they steer. The outer face looks along x. */
export const wheelSpots = (d: Pick<Design, 'w' | 'axles' | 'r' | 'tyre' | 'duals'>): { at: Vec3; side: 1 | -1; steers: boolean }[] => d.axles.flatMap((z, i) => ([1, -1] as const).flatMap((side) => {
  const x = d.w - d.tyre / 2 - 0.03, out = [{ at: [side * x, d.r, z] as Vec3, side, steers: i === 0 }]
  if (d.duals && i === 1) out.push({ at: [side * (x - d.tyre - 0.04), d.r, z], side, steers: false })
  return out
}))
export const designOf = (kind: CarKind) => DESIGNS[kind]

export class Car implements VehicleModel {
  readonly object = new THREE.Group()
  readonly body = new THREE.Group()
  readonly wheels: THREE.Object3D[] = []
  /** The driver's place: seat.add(body.object); body.play('drive'). The car leans the back until the head fits under the roof. */
  readonly seat = new THREE.Object3D()
  readonly exhausts: THREE.Object3D[] = []
  readonly width: number; readonly height: number; readonly length: number
  /** Half the width: a fair collision radius. */
  readonly radius: number
  /** Tonnes. */
  readonly mass: number
  readonly seatPose = 'drive' as const
  /** Head and tail lamps. Without a value they follow the light of the day while the car drives. */
  lights: boolean | undefined
  /** -1 right, 1 left, 2 both sides blink, 0 off. */
  indicator: -1 | 0 | 1 | 2 = 0
  /** Brake lamps. Set by itself while slowing down. */
  braking = false
  speed = 0
  private readonly look: Look; private readonly design: Design; private readonly own: THREE.Material[] = []; private readonly glow: THREE.Mesh | null = null; private readonly beams: boolean
  private readonly burnt: boolean; private readonly inner: THREE.Mesh; private readonly hip: V3; private manned: boolean; private sitting: THREE.Object3D | undefined; private pelvis: THREE.Object3D | null = null; private skull: THREE.Object3D | null = null
  private readonly levels: [THREE.Mesh, THREE.BufferGeometry, THREE.BufferGeometry][] = []; private level = 0
  private spin = 0; private steer = 0; private pitch = 0; private roll = 0; private last = 0; private t = 0; private hitAt = 0; private brakeHold = 0; private damage = 0

  constructor(readonly kind: CarKind, o: CarOptions = {}) {
    const wreck = (this.burnt = o.wreck ?? false), c = carParts(kind, 1, wreck, o.driver ?? false), plain = carParts(kind, 0, wreck, o.driver ?? false), d = (this.design = c.d), rng = new Rng((o.seed ?? Math.floor(Math.random() * 9999)) * 97 + 11), look = (this.look = carLook(o.color ?? rng.pick(d.colors), o.dirt ?? 0.35))
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, cast = true) => { const x = new THREE.Mesh(g, m); x.castShadow = cast; x.receiveShadow = true; x.userData.sharedGeometry = x.userData.ownMaterial = true; parent.add(x); if (!this.own.includes(m)) this.own.push(m); return x }
    const skin = mesh(c.shell, shellMaterial(c, look, wreck), this.body); this.inner = mesh(c.parts, partsMaterial(look, wreck), this.body); this.levels.push([skin, c.shell, plain.shell], [this.inner, c.parts, plain.parts])
    // Far away a fifth of the triangles looks the same.
    skin.onBeforeRender = (_r, _s, cam) => { const e = cam as THREE.PerspectiveCamera; if (!e.isPerspectiveCamera) return; const n = HEAD.setFromMatrixPosition(e.matrixWorld).distanceTo(P.setFromMatrixPosition(skin.matrixWorld)) * Math.min(1, e.fov / 60) > [7, 15, 27][realWeather.value.w]! - (this.level ? 2 : 0) ? 1 : 0; if (n !== this.level) { this.level = n; for (const l of this.levels) l[0].geometry = l[n + 1] as THREE.BufferGeometry } }
    this.hip = c.hip; this.manned = o.driver ?? false
    if (!wreck) mesh(c.glass, glassMaterial(c, look), this.body, false).renderOrder = 2
    const rubber = partsMaterial(look, wreck, true)
    for (const q of wheelSpots(d)) {
      const pivot = new THREE.Object3D(), w = mesh(c.wheel, rubber, pivot); this.levels.push([w, c.wheel, plain.wheel])
      // Bare rims stand on the ground, a little crooked.
      pivot.rotation.order = 'YXZ'; pivot.position.set(q.at[0], wreck ? d.r * 0.62 : q.at[1], q.at[2]); if (q.side < 0) w.rotation.y = Math.PI; if (wreck) { w.rotation.z = rng.range(-0.12, 0.12); if (q.steers) pivot.rotation.y = 0.3 }
      pivot.userData.steers = q.steers; this.wheels.push(pivot); this.object.add(pivot)
    }
    if (wreck) { this.body.position.y = -d.r * 0.36; this.body.rotation.set(rng.range(-0.015, 0.015), 0, rng.range(-0.025, 0.025)) }
    const u = underParts(), shade = new THREE.Mesh(u.g, u.m); shade.scale.set(d.w * 2.5, 1, (d.front - d.rear) * 1.12); shade.position.set(0, 0.02, (d.front + d.rear) / 2); shade.userData.sharedGeometry = true; shade.renderOrder = 1
    this.seat.position.set(...d.seat); this.body.add(this.seat); this.object.add(this.body, shade)
    const pipe = new THREE.Object3D(); pipe.position.set(0.5, 0.28, d.rear - 0.05); this.body.add(pipe); this.exhausts.push(pipe)
    this.width = d.w * 2; this.height = c.height; this.length = d.duals ? 7.2 : d.front - d.rear; this.radius = d.w; this.mass = d.mass
    this.beams = o.beams ?? false
    if (!wreck) { this.glow = new THREE.Mesh(u.g, headGlow()); this.glow.scale.set(8.5, 1, 16); this.glow.position.set(0, 0.09, d.front + 7.6); this.glow.renderOrder = 7; this.glow.visible = false; this.glow.userData.sharedGeometry = this.glow.userData.sharedMaterial = this.glow.userData.noBounce = true; this.object.add(this.glow) }
    if (o.dents) for (let i = 0; i < 4; i++) { const q = rng.pick([1, -1]); this.dentAt(new THREE.Vector3(q * d.w * rng.range(0.55, 1), rng.range(0.4, 0.95), rng.pick([d.front - 0.15, d.rear + 0.2, rng.range(-1.4, 1.4)])), o.dents * rng.range(0.25, 0.6)) }
    this.object.userData.smooth = true
    this.update(0, { speed: 0, steer: 0 })
  }
  /** New paint. */
  paint(color: ColorLike) { this.look.paint.value.copy(toColor(color)); return this }
  /** 0 fresh from the wash, 1 after a week of mud. */
  set dirt(v: number) { this.look.state.value.w = clamp(v) }
  get dirt() { return this.look.state.value.w }
  /** 0 to 1: how battered it is. */
  get damaged() { return this.damage }
  /** Pushes the metal in where something hit. point is in world space, strength 0 to 1. */
  dent(point: { x: number; y: number; z: number } | 'front' | 'rear' | 'left' | 'right', strength = 0.5) {
    if (typeof point === 'string') {
      const d = this.design, w = d.w * 0.96, r = () => luck() - 0.5, y = d.r + 0.28 + r() * 0.2
      return this.dentAt(point === 'front' ? P.set(r() * w * 1.5, y, d.front - 0.05) : point === 'rear' ? P.set(r() * w * 1.5, y, d.rear + 0.05) : P.set(point === 'left' ? w : -w, y + 0.1, (d.front + d.rear) / 2 + r() * 2), strength)
    }
    this.object.updateWorldMatrix(true, false); return this.dentAt(this.object.worldToLocal(P.set(point.x, point.y, point.z)), strength)
  }
  private dentAt(p: THREE.Vector3, strength: number) {
    const { look, design: d } = this, k = clamp(strength)
    p.x = clamp(p.x, -d.w, d.w); p.z = clamp(p.z, d.rear, d.front); p.y = clamp(p.y, 0.35, 1.1)
    // A hit close to an old dent deepens it.
    let slot = look.hit.value.findIndex((h) => h.w > 0 && (h.x - p.x) ** 2 + (h.z - p.z) ** 2 < 0.2)
    if (slot < 0) slot = this.hitAt++ % 5
    const h = look.hit.value[slot]!; h.set(p.x, p.y, p.z, Math.min(1, h.w * 0.6 + k)); look.hits.value = 1
    this.damage = Math.min(1, this.damage + k * 0.25); look.scratch.value = 0.25 + this.damage * 0.75
    return this
  }
  /** Straight again. */
  repair() { for (const h of this.look.hit.value) h.w = 0; this.look.hits.value = this.look.scratch.value = this.damage = 0; return this }
  flash() { return this }
  /** A plain figure at the wheel. For ctx.drive: drive.onEnter = (v) => { v.model.driver = true }. */
  get driver() { return this.manned }
  set driver(on: boolean) { if (on !== this.manned) { this.manned = on; const l = this.levels[1]!; l[1] = carParts(this.kind, 1, this.burnt, on).parts; l[2] = carParts(this.kind, 0, this.burnt, on).parts; this.inner.geometry = this.level ? l[2] : l[1] } }
  /** Hips on the cushion, back leaned until the head clears the roof. */
  private settle() {
    const { seat, hip } = this, who = seat.children[0]
    if (who !== this.sitting) { this.sitting = who; this.pelvis = this.skull = null; who?.traverse((o) => { if (o.name === 'hips') this.pelvis ??= o; else if (o.name === 'head') this.skull ??= o }) }
    if (!this.pelvis || !this.skull) { if (!who) seat.position.set(...this.design.seat); return }
    const at = (o: THREE.Object3D, out: THREE.Vector3) => { out.set(0, 0, 0); for (let p: THREE.Object3D | null = o; p && p !== seat; p = p.parent) out.multiply(p.scale).applyQuaternion(p.quaternion).add(p.position); return out }
    const a = at(this.pelvis, P), tall = at(this.skull, HEAD).distanceTo(a) * 1.46, room = this.height - 0.05 - hip[1], lean = Math.min(0.3, Math.max(0.14, Math.acos(clamp(room / tall, 0, 1))))
    seat.rotation.x = -lean; a.applyQuaternion(seat.quaternion); seat.position.set(hip[0] - a.x, hip[1] - Math.max(0, tall * Math.cos(lean) - room) - a.y, hip[2] - a.z)
  }

  update(dt: number, o: { speed: number; steer?: number; lean?: number }) {
    const { look, design: d } = this, st = look.state.value
    if (this.burnt) return
    const slowing = dt > 0 ? (this.last - o.speed) / dt : 0
    this.t += dt; this.last = this.speed = o.speed
    this.brakeHold = slowing * Math.sign(o.speed || 1) > 4 ? 0.18 : this.brakeHold - dt
    this.steer = damp(this.steer, o.steer ?? 0, 11, dt); this.spin = (this.spin + (o.speed * dt) / d.r) % TAU
    for (const w of this.wheels) w.rotation.set(this.spin, w.userData.steers ? this.steer * 0.5 : 0, 0)
    // Springs: the nose dips under the brakes and the body leans out of the corner.
    this.pitch = damp(this.pitch, clamp(slowing, -9, 14) * 0.0034, 5.5, dt); this.roll = damp(this.roll, (o.lean ?? 0) * 0.55, 6, dt)
    this.body.rotation.set(this.pitch, 0, this.roll); this.body.position.y = Math.sin(this.t * 61) * 0.0007 - Math.abs(this.roll) * 0.05
    this.settle()
    const blink = this.t % 0.72 < 0.38
    st.x = damp(st.x, this.lights ?? (evening.value > 0.3 && (this.manned || Math.abs(o.speed) > 0.5)) ? 1 : 0, 14, dt); st.y = damp(st.y, this.braking || this.brakeHold > 0 ? 1 : 0, 20, dt); st.z = blink ? this.indicator : 0
    if (this.beams && st.x > 0.02 && this.object.parent) lamp.car = this
    if (this.glow) this.glow.visible = st.x > 0.4 && !(lamp.car === this && lamp.live)
  }
  /** How bright the head lamps are now, 0 to 1. */
  get shine() { return this.look.state.value.x }
  dispose() { this.object.removeFromParent(); if (lamp.car === this) lamp.car = null; for (const m of this.own) m.dispose() }
}
const P = new THREE.Vector3(), HEAD = new THREE.Vector3()
/** What the head lamps throw on the road. Only shows once the world is darker than they are. */
let glowing: THREE.MeshBasicMaterial | null = null
export function headGlow() {
  if (glowing) return glowing
  const m = glowing = new THREE.MeshBasicMaterial({ color: '#ffe9c8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = vec2(position.x, position.z + .5); vec4 gp = vec4(position, 1.);\n#ifdef USE_INSTANCING\ngp = instanceMatrix * gp;\n#endif\nvP = (modelMatrix * gp).xyz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ; varying vec3 vP;').replace('#include <color_fragment>', /* glsl */ `
      float along = clamp(vQ.y, 0., 1.), wide = mix(.1, .42, sqrt(along)), two = exp(-pow((abs(vQ.x) - .08 - along * .05) / (wide * .5), 2.)) + exp(-pow(vQ.x / wide, 2.)) * .5;
      float grain = fract(sin(dot(floor(vP.xz * 38.), vec2(12.9898, 78.233))) * 43758.5453); diffuseColor.a = two * smoothstep(.0, .09, along) * pow(1. - along, 1.7) * smoothstep(.5, .36, abs(vQ.x)) * (.75 + .5 * grain) * .085;`)
  }
  m.customProgramCacheKey = () => 'carglow'
  return m
}
const ready = new WeakMap<object, THREE.Group>()
/** The one real beam. A light that comes or goes makes three.js build every shader again, so it is there from the start and only moves. */
const lamp: { car: Car | null; live: boolean } = { car: null, live: false }
function realBeam(scene: THREE.Scene) {
  const l = new THREE.SpotLight('#ffedd2', 0, 70, 0.5, 0.95, 0.9); l.name = 'car beam'; scene.add(l, l.target)
  return new Hook(() => {
    let c = lamp.car, top: THREE.Object3D | null = c?.object ?? null; while (top?.parent) top = top.parent
    if (top !== scene) c = null; lamp.live = c !== null; l.intensity = c ? c.shine * 26 : 0; if (!c) return
    c.object.updateWorldMatrix(true, false); const front = designOf(c.kind).front
    c.object.localToWorld(l.position.set(0, 0.72, front - 0.3)); c.object.localToWorld(l.target.position.set(0, -0.35, front + 12)); l.updateMatrixWorld(); l.target.updateMatrixWorld()
  })
}
/** Call it in setup when cars appear later: builds the models and compiles their shaders before anybody plays. */
export function prepareCars(ctx: { scene: THREE.Scene }, kinds: readonly CarKind[] = ['hatchback', 'saloon', 'pickup', 'van', 'sports', 'truck', 'bus'], o: { /** Burnt-out cars too. Default true. */ wrecks?: boolean; /** A real beam for the one car made with beams: true. Every pixel of the game pays a little for it. */ beams?: boolean } = {}) {
  for (const k of kinds) { carParts(k, 1, false, true); carParts(k, 1); carParts(k, 0, false, true) }
  if (ready.has(ctx.scene)) return
  const g = new THREE.Group(), look = carLook(), c = carParts(kinds[0] ?? 'saloon', 0, false, true); g.visible = false; g.name = 'prepared cars'
  const put = (geo: THREE.BufferGeometry, m: THREE.Material) => { const a = new THREE.Mesh(geo, m), i = new THREE.BufferGeometry(); for (const [n, x] of Object.entries(geo.attributes)) i.setAttribute(n, x); i.setIndex(geo.index); i.setAttribute('iState', new THREE.InstancedBufferAttribute(new Float32Array(4), 4)); i.setAttribute('iPaint', new THREE.InstancedBufferAttribute(new Float32Array(3), 3)); g.add(a, new THREE.InstancedMesh(i, m, 1)) }
  put(c.shell, shellMaterial(c, look)); put(c.glass, glassMaterial(c, look)); put(c.parts, partsMaterial(look)); put(c.wheel, partsMaterial(look, false, true))
  put(underParts().g, headGlow()); g.add(new THREE.Mesh(underParts().g, underParts().m)); if (o.beams) g.add(realBeam(ctx.scene))
  if (o.wrecks ?? true) { const w = carParts('saloon', 1, true); for (const [geo, m] of [[w.shell, shellMaterial(w, look, true)], [w.parts, partsMaterial(look, true)], [w.wheel, partsMaterial(look, true, true)]] as const) g.add(new THREE.Mesh(geo, m)) }
  for (const x of g.children) { x.receiveShadow = true; x.castShadow = true; x.userData.noBounce = true }
  ready.set(ctx.scene, g); ctx.scene.add(g)
}
/** A car that drives with ctx.vehicle({ model: car('saloon') }), or stands around as scenery. */
export const car = (kind: CarKind = 'saloon', o?: CarOptions) => new Car(kind, o)
