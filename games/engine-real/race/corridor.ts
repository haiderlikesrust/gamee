import * as THREE from 'three'
import type { Ctx } from '../../engine/index'
import { clamp, lerp, Rng, smooth } from '../../engine/math'
import { along, edges, edgeSurface, frame, Long, PIECES, pieceOf, Window, type Frame } from './edges'
import { finish } from './mirror'
import { contactShade, roadLook } from './roadlook'
import type { RoadCourse } from './course'
import { BRIDGES, TUNNEL } from './strip'
import type { ContactShade, Coast, Course, Mirror } from './types'

// The road as something to look at: asphalt, the ground beside it up to the rim
// of the land, bridges and the tunnel. Every corner is asked from the course, so
// what you see is what the wheels feel. Near pieces come in full, the rest of
// the lap in fewer triangles, because half of it is in sight across the bay.

export interface Corridor { object: THREE.Object3D; contact: ContactShade; update(s: number): void; /** Lamps of the tunnel, for the mirror: x, y, z, radius. */ lamps: THREE.Vector4[]; /** Builds the picture for the mirror again, after the hour changed. */ relight(): void; dispose(): void }

const LAMP_UP = 5.95, LAMP_STEP = 14, LAMP = [40, 26, 14.5] as const
/** Inside of the tunnel, metres left and up. */
const TUBE: readonly (readonly [number, number])[] = (() => { const half: [number, number][] = [[5.75, -0.15], [5.75, 1.15], [5.75, 2.7], [5.58, 3.6], [5.12, 4.5], [4.4, 5.25], [3.4, 5.85], [2.1, 6.28], [0.8, 6.46]]; return [...half, ...half.slice().reverse().map(([a, b]) => [-a, b] as [number, number])] })()

// ---- Asphalt and verge ------------------------------------------------------

/** A sheet along the lap: rows of the course, columns across. Three index lists, coarser and coarser. */
function sheet(c: RoadCourse, cols: number, put: (i: number, k: number, v: { p: THREE.Vector3; road: number[]; wear: number[]; far: [number, number] | null }) => void, shown: (i: number) => boolean, steps: readonly { rows: number; cols: readonly number[] }[], left: boolean) {
  const n = c.count, R = n + 1, pos = new Float32Array(R * cols * 3), nor = new Int8Array(R * cols * 4), road = new Float32Array(R * cols * 4), wear = new Float32Array(R * cols * 4), way = new Float32Array(R * cols * 2), far = new Float32Array(R * cols * 2), v = { p: new THREE.Vector3(), road: [0, 0, 0, 0], wear: [0, 0, 0, 1], far: null as [number, number] | null }
  for (let i = 0; i < R; i++) for (let k = 0; k < cols; k++) { const o = i * cols + k, y = c.yaws[i % n]!; put(i, k, v); v.p.toArray(pos, o * 3); road.set(v.road, o * 4); wear.set(v.wear, o * 4); way[o * 2] = Math.sin(y); way[o * 2 + 1] = Math.cos(y); if (v.far) far.set(v.far, o * 2) }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), g = (i: number, k: number, t: THREE.Vector3) => t.fromArray(pos, (((i + n) % n) * cols + k) * 3), t = new THREE.Vector3()
  for (let i = 0; i < R; i++) for (let k = 0; k < cols; k++) { g(i + 1, k, a).sub(g(i - 1, k, t)); g(i, Math.min(k + 1, cols - 1), b).sub(g(i, Math.max(k - 1, 0), t)); a.cross(b).normalize(); if (a.y < 0) a.negate(); const o = (i * cols + k) * 4; nor[o] = a.x * 127; nor[o + 1] = a.y * 127; nor[o + 2] = a.z * 127 }
  const attr = { position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(nor, 4, true), aRoad: new THREE.BufferAttribute(road, 4), aWear: new THREE.BufferAttribute(wear, 4), aWay: new THREE.BufferAttribute(way, 2), aFar: new THREE.BufferAttribute(far, 2) }
  return steps.map((q) => {
    const lists: number[][] = [], starts = new Int32Array(PIECES * 2 + 1)
    for (let p = 0; p < PIECES; p++) {
      const l: number[] = [], to = Math.floor(((p + 1) * n) / PIECES)
      for (let i = Math.floor((p * n) / PIECES); i < to; ) { let j = i + 1; while (j < to && j - i < q.rows && shown(j)) j++; if (shown(i) && shown(j)) for (let k = 0; k < q.cols.length - 1; k++) { const w = i * cols + q.cols[k]!, x = i * cols + q.cols[k + 1]!, y = j * cols + q.cols[k]!, z = j * cols + q.cols[k + 1]!; if (left) l.push(w, y, x, x, y, z); else l.push(w, x, y, x, z, y) } i = j }
      lists.push(l)
    }
    const all = lists.reduce((s, l) => s + l.length, 0), idx = R * cols > 65535 ? new Uint32Array(all * 2) : new Uint16Array(all * 2); let o = 0
    for (let p = 0; p < PIECES * 2; p++) { starts[p] = o; idx.set(lists[p % PIECES]!, o); o += lists[p % PIECES]!.length } starts[PIECES * 2] = o
    const g = new THREE.BufferGeometry(); for (const [name, x] of Object.entries(attr)) g.setAttribute(name, x); g.setIndex(new THREE.BufferAttribute(idx, 1)); return { g, starts }
  })
}

/** Rubber where cars turn hard, brake marks where they slow down, 0 to 1 for every sample. */
function wearOf(c: RoadCourse) {
  const n = c.count, m = (i: number) => (i + n * 3) % n, rub = new Float32Array(n), brake = new Float32Array(n)
  for (let i = 0; i < n; i++) { const v = c.pace[i]!, slow = (c.pace[m(i - 5)]! ** 2 - c.pace[m(i + 5)]! ** 2) / (20 * c.step); let q = 0; for (let j = -5; j <= 5; j++) q += Math.abs(c.bends[m(i + j)]!) / 11; rub[i] = 0.2 + 0.8 * smooth((v * v * q - 3) / 9); brake[i] = smooth((slow - 2.2) / 4.5) }
  const soft = (a: Float32Array, w: number) => a.map((_, i) => { let s = 0; for (let j = -w; j <= w; j++) s += a[m(i + j)]!; return s / (2 * w + 1) })
  const s = soft(rub, 8), b = soft(brake, 6); for (let i = 0; i < n; i++) s[i] = Math.min(1, s[i]! + 0.35 * b[i]!); return { rub: s, brake: b }
}

// ---- Bridges and tunnel -----------------------------------------------------

function structures(c: RoadCourse, k: Coast, lamp: { value: THREE.Color }) {
  const R = new Rng(31), con = new Long(), sto = new Long(), rail = [new Long(), new Long(), new Long()], tube = new Long(), P = new THREE.Vector3()
  const ground = (f: Frame, side: number) => { c.point(f.s, side, P); return k.height(P.x, P.z) - f.y }, top = (f: Frame, side: number) => c.point(f.s, side, P).y - f.y
  const wrap = (s: number) => frame(c, s)

  /** Slab under the asphalt, gutters, and the parapet with openings to look through. */
  const deck = (a: number, b: number, thick: number, stone = false) => {
    const fr = along(c, a - 3.5, b + 3.5, 3), l = stone ? sto : con, W = 6.32
    for (const g of [1, -1]) { con.tint(0.8).sweep(fr, (f) => [[g * 5.12, top(f, g * 5.12) + 0.004], [g * 5.8, top(f, g * 5.8) + 0.006]], { flip: g > 0 }); con.tint(0.95).sweep(fr, (f) => { const y = top(f, g * 5.75); return [[g * (W - 0.08), y + 0.16], [g * W, y + 0.12], [g * W, y - 0.36], [g * (W - 0.12), y - 0.42], [g * (W - 0.45), y - 0.5]] }, { flip: g > 0 }) }
    if (!stone) l.tint(0.8).sweep(fr, (f) => [[-W + 0.45, top(f, -5.7) - 0.5], [-4.4, top(f, -4.4) - 0.62], [-4.2, top(f, -4.2) - thick], [4.2, top(f, 4.2) - thick], [4.4, top(f, 4.4) - 0.62], [W - 0.45, top(f, 5.7) - 0.5]], { flip: false })
    for (const g of [1, -1]) {
      const base = (f: Frame) => top(f, g * 5.75), box = (y0: number, y1: number, d0: number, d1: number) => (f: Frame) => { const y = base(f); return [[g * d0, y + y0], [g * d0, y + y1 - 0.02], [g * (d0 + 0.02), y + y1], [g * (d1 - 0.02), y + y1], [g * d1, y + y1 - 0.02], [g * d1, y + y0]] as const }, n = Math.round((b - a + 6) / 7.2), len = (b - a + 6) / n
      for (let i = 0; i < n; i++) { // One field between two pillars. Each was cast on another day.
        const s0 = a - 3 + i * len, q = R.range(0.9, 1.06), f3 = along(c, s0 + 0.29, s0 + len - 0.29, 2.4); rail[0]!.tint(q).sweep(f3, box(-0.02, 0.2, 5.78, 6.12), { flip: g > 0 }).sweep(f3, box(0.7, 0.86, 5.75, 6.15), { flip: g > 0 }); rail[0]!.sweep(f3, (f) => [[g * 6.15, base(f) + 0.7], [g * 5.75, base(f) + 0.7]], { flip: g > 0 })
        const m = Math.round((len - 0.6) / 0.62), w = (len - 0.58) / m; for (let j = 0; j < m; j++) { const f = wrap(s0 + 0.29 + (j + 0.5) * w), y = base(f); rail[0]!.tint(q * R.range(0.95, 1.03)).box(f, g * 5.95, y + 0.18, y + 0.72, 0, 0.085, 0.135) }
        const f = wrap(s0), y = base(f), t = R.range(0.92, 1.05); for (const z of [0, 1]) { rail[z]!.tint(t).box(f, g * 5.95, y - 0.05, y + 0.96, 0, 0.23, 0.27); rail[z]!.box(f, g * 5.95, y + 0.96, y + 1.04, 0, 0.27, 0.31, { under: true }) }
        rail[1]!.tint(q).sweep(along(c, s0, s0 + len, len / 2), box(-0.02, 0.2, 5.78, 6.12), { flip: g > 0 }).sweep(along(c, s0, s0 + len, len / 2), box(0.7, 0.86, 5.75, 6.15), { flip: g > 0 }); for (let j = 0; j < 5; j++) { const f1 = wrap(s0 + ((j + 0.75) / 5.5) * len), y1 = base(f1); rail[1]!.box(f1, g * 5.95, y1 + 0.18, y1 + 0.72, 0, 0.085, 0.27) }
        rail[2]!.tint(q * 0.8).sweep(along(c, s0, s0 + len, len), (f1) => { const y1 = base(f1); return [[g * 5.78, y1], [g * 5.75, y1 + 0.9], [g * 6.15, y1 + 0.9], [g * 6.12, y1]] }, { flip: g > 0 })
      }
    }
  }
  /** Wall that holds the ground at the end of a bridge, across the road, and closes the strip. */
  const end = (s: number, way: 1 | -1, l: Long) => {
    const f = wrap(s - way * 0.6), i = Math.round((s - way * 3) / c.step) % c.count
    for (const g of [1, -1]) { const w = (g > 0 ? c.rimL : c.rimR)[i]! + 1.6, y = Math.max(top(wrap(s - way * 3), g * 7), top(wrap(s - way * 3), g * (w - 1.6))) + 0.16, low = Math.min(ground(wrap(s + way * 5), g * 7), ground(wrap(s + way * 5), g * w), -4) - 3; l.tint(0.92).box(f, g * (6.33 + w) / 2, Math.max(low, -34), Math.min(y, 0.3), 0, (w - 6.33) / 2, 1.1); con.tint(0.95).box(f, g * (6.33 + w) / 2, Math.min(y, 0.3), Math.min(y, 0.3) + 0.14, 0, (w - 6.33) / 2 + 0.05, 1.18, { under: true }) }
    const low = Math.min(ground(wrap(s + way * 5), 0), ground(wrap(s + way * 5), 5), -4) - 3; l.tint(0.85).box(f, 0, Math.max(low, -34), -0.55, 0, 6.33, 1.1)
  }

  // The bridge over the cove: two ribs, thin columns, a slab. 93 m from foot to foot.
  {
    const [a, b] = BRIDGES[1], A = 1020, B = 1113, fA = wrap(A), fB = wrap(B), yA = fA.y + Math.max(ground(fA, 3.2), ground(fA, -3.2)) + 0.6, yB = fB.y + Math.max(ground(fB, 3.2), ground(fB, -3.2)) + 0.6, mid = wrap((A + B) / 2), rise = mid.y - 3.0 - (yA + yB) / 2
    const arch = (s: number) => { const t = (s - A) / (B - A); return lerp(yA, yB, t) + rise * 4 * t * (1 - t) }, slope = (s: number) => (arch(s + 0.5) - arch(s - 0.5))
    deck(a, b, 1.15); end(a, 1, con); end(b, -1, con)
    for (const g of [1, -1]) con.tint(0.96).sweep(along(c, A - 1, B + 1, 2), (f) => { const t = Math.abs((f.s - (A + B) / 2) / ((B - A) / 2)), h = (0.75 + 0.55 * t * t) * Math.hypot(1, slope(f.s)), y = arch(f.s) - f.y, w = 0.8 + 0.25 * t; return [[g * 3.3 - w, y - h], [g * 3.3 - w, y + h], [g * 3.3 + w, y + h], [g * 3.3 + w, y - h], [g * 3.3 - w, y - h]] }, { flip: true, ends: true })
    const n = 12; for (let i = 0; i <= n; i++) { // Columns, and struts between the ribs.
      const s = lerp(A, B, i / n), f = wrap(s), foot = i === 0 || i === n, y = arch(s) - f.y; if (y < -2.6 || foot) for (const g of [1, -1]) { const w = foot ? 0.85 : 0.42; con.tint(R.range(0.88, 1.02)).box(f, g * 3.3, foot ? ground(f, g * 3.3) - 3 : y, -1.1, 0, w, foot ? 0.9 : 0.34); con.box(f, g * 3.3, -1.55, -1.1, 0, w + 0.18, (foot ? 0.9 : 0.34) + 0.12, { under: true }) }
      if (y < -4.5) con.tint(0.84).box(f, 0, -1.75, -1.1, 0, 3.3, 0.3, { under: true }); if (i % 2 === 0 && !foot) con.tint(0.84).box(f, 0, y - 0.45, y + 0.45, 0, 2.6, 0.4, { under: true })
    }
    for (const f of [fA, fB]) for (const g of [1, -1]) con.tint(0.82).box(f, g * 3.3, ground(f, g * 3.3) - 5, ground(f, g * 3.3) + 1.7, 0, 1.7, 2.3)
  }
  /** Stone arches side by side. spring: how far under the road the round part begins. */
  const arcade = (a: number, b: number, spans: number, pier: number, spring: number) => {
    const W = 5.95, len = (b - a) / spans, N = 14, r = (len - pier) / 2, lift = Math.min(r, spring - 1.25)
    deck(a, b, 0, true); end(a, 1, sto); end(b, -1, sto)
    for (let q = 0; q < spans; q++) {
      const m = a + (q + 0.5) * len, cut = Array.from({ length: N + 1 }, (_, i) => { const t = Math.PI * (1 - i / N), f = wrap(m + Math.cos(t) * r); return { f, y: -spring + Math.sin(t) * lift + (wrap(m).y - f.y) } })
      const f0 = wrap(m - len / 2), f1 = wrap(m + len / 2), rows = [{ f: f0, y: cut[0]!.y + cut[0]!.f.y - f0.y }, ...cut, { f: f1, y: cut[N]!.y + cut[N]!.f.y - f1.y }]
      for (const g of [1, -1]) for (let i = 0; i < rows.length - 1; i++) { const u = rows[i]!, v = rows[i + 1]!, e = -0.44; sto.tint(1); if (g < 0) sto.quad(u.f.piece, [u.f, -W, u.y, 0], [v.f, -W, v.y, 0], [v.f, -W, e, 0], [u.f, -W, e, 0]); else sto.quad(u.f.piece, [u.f, W, u.y, 0], [u.f, W, e, 0], [v.f, W, e, 0], [v.f, W, v.y, 0]) }
      for (let i = 0; i < N; i++) { const u = cut[i]!, v = cut[i + 1]!; sto.tint(0.8).quad(u.f.piece, [u.f, W, u.y, 0], [v.f, W, v.y, 0], [v.f, -W, v.y, 0], [u.f, -W, u.y, 0])
        // Cut stones around the arch, a hand wide in front of the wall.
        const nx = Math.cos(Math.PI * (1 - (i + 0.5) / N)), ny = Math.sin(Math.PI * (1 - (i + 0.5) / N)), h = 0.62; for (const g of [1, -1]) { const p = (z: typeof u, o: number, w: number): [Frame, number, number, number] => [z.f, g * w, z.y + ny * o * (r / Math.max(lift, 1)), nx * o], k1 = R.range(0.86, 1.2); con.tint(k1 * 0.78, k1 * 0.72, k1 * 0.62); const A1 = p(u, 0, W + 0.09), B1 = p(v, 0, W + 0.09), C1 = p(v, h, W + 0.09), D1 = p(u, h, W + 0.09), A2 = p(u, 0, W - 0.02), B2 = p(v, 0, W - 0.02), C2 = p(v, h, W), D2 = p(u, h, W); if (g < 0) { con.quad(u.f.piece, A1, B1, C1, D1); con.quad(u.f.piece, D1, C1, C2, D2); con.quad(u.f.piece, A2, B2, B1, A1) } else { con.quad(u.f.piece, A1, D1, C1, B1); con.quad(u.f.piece, D1, D2, C2, C1); con.quad(u.f.piece, A2, A1, B1, B2) } } }
      if (q < spans - 1) { // Pier, wider toward its foot, with a band of stone where the arches spring.
        const f = f1, y = rows[N + 2]!.y, low = Math.min(ground(f, 6), ground(f, -6), ground(f, 0)) - 3, g1 = (l: number, w: number, h: number, w2: number, h2: number, y0: number, y1: number) => { const v = (x: number, z: number, u: number): [Frame, number, number, number] => u ? [f, x * w2, y1, z * h2] : [f, x * w, y0, z * h]; for (const [x0, z0, x1, z1] of [[1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1], [-1, 1, 1, 1]] as const) sto.tint(l).quad(f.piece, v(x0, z0, 0), v(x1, z1, 0), v(x1, z1, 1), v(x0, z0, 1)) }
        const tall = y - low; g1(0.96, W + 0.05 + tall * 0.028, pier / 2 + tall * 0.022, W, pier / 2, low, y); con.tint(0.74, 0.68, 0.6).box(f, 0, y - 0.35, y + 0.05, 0, W + 0.16, pier / 2 + 0.16, { under: true })
      }
    }
  }
  arcade(BRIDGES[0][0], BRIDGES[0][1], 2, 2.2, 5.2); arcade(BRIDGES[2][0], BRIDGES[2][1], 7, 3.4, 11.5)

  // The tunnel: a lined tube, a stone front at both ends.
  const [t0, t1] = TUNNEL, fr = along(c, t0 - 3, t1 + 3, 2.5)
  tube.tint(1.12).sweep(fr, () => TUBE.slice(0, 3), { flip: true }).sweep(fr, () => TUBE.slice(-3), { flip: true }); tube.tint(0.72).sweep(fr, () => TUBE.slice(2, -2), { flip: true, round: true })
  for (let s = t0 + 1; s < t1; s += 7) tube.tint(0.62).sweep([wrap(s - 0.16), wrap(s + 0.16)], () => TUBE.slice(1, -1).map(([x, y]) => [x * 0.988, y - (y > 2 ? 0.07 : 0)] as const), { flip: true, round: true })
  for (const g of [1, -1]) tube.tint(0.7).sweep(fr, (f) => [[g * 5.12, top(f, g * 5.12) + 0.004], [g * 5.8, top(f, g * 5.8) + 0.006]], { flip: g > 0 })
  for (const [s, w] of [[t0 - 3.1, 1], [t1 + 3.1, -1]] as const) {
    const f = wrap(s), W = 7.5, H = 8.7, out = TUBE.map(([x, y]) => { const a = Math.max(Math.abs(x) / W, Math.max(y, 0) / H); return y < 2 ? [Math.sign(x) * W, y] as const : [x / a, y / a] as const })
    for (let i = 0; i < TUBE.length - 1; i++) { const a = TUBE[i]!, b = TUBE[i + 1]!, u = out[i]!, v = out[i + 1]!, q = [[f, a[0], a[1], 0], [f, u[0], u[1], 0], [f, v[0], v[1], 0], [f, b[0], b[1], 0]] as [Frame, number, number, number][]; if (w > 0) sto.tint(1).quad(f.piece, q[0]!, q[3]!, q[2]!, q[1]!); else sto.tint(1).quad(f.piece, q[0]!, q[1]!, q[2]!, q[3]!)
      if (i > 1 && i < TUBE.length - 3) { const k1 = R.range(0.8, 1.1), o = 1.13, z = -w * 0.12; con.tint(k1 * 0.8, k1 * 0.74, k1 * 0.64); const p = (x: readonly [number, number], m: number, d: number): [Frame, number, number, number] => [f, x[0] * m, x[1] * m, d], Q = [p(a, 0.995, z), p(a, o, z), p(b, o, z), p(b, 0.995, z)] as const, S = [p(a, o, z), p(a, o, 0.05 * w), p(b, o, 0.05 * w), p(b, o, z)] as const, T = [p(b, 0.995, z), p(b, 0.995, 0.1 * w), p(a, 0.995, 0.1 * w), p(a, 0.995, z)] as const; for (const e of [Q, S, T]) if (w > 0) con.quad(f.piece, e[0], e[3], e[2], e[1]); else con.quad(f.piece, e[0], e[1], e[2], e[3]) } }
    // Sides and roof of the block that stands in the hill, a cornice over it, and two buttresses.
    const m = wrap(s + w * 5.6); sto.tint(0.95); for (const g of [1, -1]) sto.box(m, g * (W - 0.4), -2, H, 0, 0.4, 5.55); sto.box(m, 0, H - 0.6, H, 0, W, 5.55); con.tint(0.8, 0.75, 0.66).box(f, 0, H, H + 0.4, w * 0.35, W + 0.3, 0.75, { under: true }); con.box(f, 0, H + 0.4, H + 0.95, w * 0.4, W, 0.45)
    for (const g of [1, -1]) { sto.tint(1.02).box(f, g * (W - 0.55), -2, H - 0.9, -w * 0.25, 0.62, 0.42); con.tint(0.8, 0.75, 0.66).box(f, g * (W - 0.55), H - 0.9, H - 0.72, -w * 0.25, 0.7, 0.5) }
  }
  const lamps: THREE.Vector4[] = [], bulbs = new Long(), cover = new Long()
  for (let s = t0 + LAMP_STEP / 2; s < t1; s += LAMP_STEP) { const f = wrap(s); lamps.push(new THREE.Vector4(f.x, f.y + LAMP_UP, f.z, 0.3)); bulbs.box(f, 0, LAMP_UP + 0.02, LAMP_UP + 0.12, 0, 0.16, 0.62, { under: true }); cover.tint(0.35).box(f, 0, LAMP_UP + 0.1, LAMP_UP + 0.52, 0, 0.23, 0.72, { under: true }) }

  // How much of the lamps every corner of the lining gets.
  const lined = tube.build(true), pos = lined.g.getAttribute('position'), nor = lined.g.getAttribute('normal'), glow = new Float32Array(pos.count), v = new THREE.Vector3(), nn = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); nn.fromBufferAttribute(nor, i); let e = 0; for (const l of lamps) { const x = l.x - v.x, y = l.y - v.y, z = l.z - v.z, d = x * x + y * y + z * z; if (d < 1600) e += Math.max(0.08, (nn.x * x + nn.y * y + nn.z * z) / Math.sqrt(d)) / (d + 1) } glow[i] = e } lined.g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1))
  const lining = edgeSurface('concrete', { tint: '#a39c8e', vertexColors: true, wear: 0, dirt: 0.4, dust: 0, base: false, seed: 5 }, lamp), was = lining.onBeforeCompile, key = lining.customProgramCacheKey
  lining.onBeforeCompile = function (this: THREE.Material, s, r) { was.call(this, s, r); s.vertexShader = s.vertexShader.replace('void main() {', 'attribute float aGlow; varying float vGlow;\nvoid main() {\nvGlow = aGlow;'); s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vGlow;\nvoid main() {').replace('vec3 totalDiffuse =', 'reflectedLight.indirectDiffuse += diffuseColor.rgb * uLampSoft * vGlow;\nvec3 totalDiffuse =') }
  lining.customProgramCacheKey = function (this: THREE.Material) { return `${key.call(this)}tube` }

  const cement = edgeSurface('concrete', { tint: '#a59e8f', vertexColors: true, dirt: 0.8, dust: 0.1, base: false, seed: 2 }, lamp), stone = edgeSurface('stone-wall', { vertexColors: true, dirt: 0.55, dust: 0.1, scale: 1.25, base: false, seed: 1 }, lamp)
  const solid = (l: Long, m: THREE.Material) => { const w = new Window(l.build(true), m, true); w.show(0, PIECES); w.geometry.computeBoundingSphere(); w.frustumCulled = true; return w }
  const light = new Window(bulbs.build(), new THREE.MeshBasicMaterial({ color: new THREE.Color(LAMP[0], LAMP[1], LAMP[2]).multiplyScalar(0.55) })); light.show(0, PIECES); light.receiveShadow = false
  const inner = new Window(lined, lining, false); inner.show(0, PIECES); inner.frustumCulled = true; lined.g.computeBoundingSphere()
  return { always: [solid(con, cement), solid(sto, stone), inner, light, solid(cover, cement)], rail: rail.map((l, i) => new Window(l.build(true), cement, i < 2)), lamps }
}

// ---- All of it --------------------------------------------------------------

export function corridor(ctx: Ctx, course: Course, k: Coast, m: Mirror): Corridor {
  const c = course as RoadCourse, n = c.count, wear = wearOf(c), object = new THREE.Group(), v = new THREE.Vector3(); object.name = 'corridor'
  let skin: THREE.Material | null = null; k.object.parent?.traverse((o) => { if (!skin && /^land\d$/.test(o.name)) skin = (o as THREE.Mesh).material as THREE.Material })
  const look = roadLook(c, skin), lamp = look.lamps; lamp.value.setRGB(...LAMP); look.tunnel.value.set(TUNNEL[0], TUNNEL[1], LAMP_UP, 0)
  const at = (i: number, side: number, lift: number, out: THREE.Vector3) => { const j = i % n, y = c.yaws[j]!; return out.set(c.xs[j]! + Math.cos(y) * side, c.ys[j]! + c.rise(j, side) + lift, c.zs[j]! - Math.sin(y) * side) }

  const across = [-1, -0.94, -0.66, -0.33, 0, 0.33, 0.66, 0.94, 1], roads = sheet(c, 9, (i, q, o) => {
    const j = i % n, h = c.halves[j]!, side = q === 0 ? -h - 0.25 : q === 8 ? h + 0.25 : across[q]! * h; at(i, side, 0.004, o.p); o.road = [i * c.step, side, h, c.line[j]!]; o.wear = [wear.rub[j]!, wear.brake[j]!, c.deck[j]!, c.dim(j * c.step)]
  }, () => true, [{ rows: 1, cols: [0, 1, 2, 3, 4, 5, 6, 7, 8] }, { rows: 3, cols: [0, 2, 4, 6, 8] }, { rows: 6, cols: [0, 4, 8] }], true)
  const verges = [1, -1].map((g) => sheet(c, 13, (i, q, o) => {
    const j = i % n, h = c.halves[j]!, face = (g > 0 ? c.faceL : c.faceR)[j]!, rim = (g > 0 ? c.rimL : c.rimR)[j]!, kerb = (g > 0 ? c.kerbL : c.kerbR)[j]!, near = Math.min(face, rim - 0.6), t = [0.18, 0.42, 0.72, 1]
    const d = q < 5 ? [h - 0.12, h + 0.06, h + 0.35, h + 0.72, h + 1.04][q]! : q === 5 ? lerp(h + 1.04, near, 0.5) : q === 6 ? near : q < 11 ? lerp(near, rim - 0.35, t[q - 7]!) : q === 11 ? rim : rim + 0.3
    at(i, g * Math.min(d, rim), q === 0 ? -0.035 : q === 1 ? -0.014 : q === 12 ? -0.06 : q >= 10 ? 0.022 : 0, o.p); if (q === 12) { const y = c.yaws[j]!; o.p.x += Math.cos(y) * g * 0.3; o.p.z -= Math.sin(y) * g * 0.3 } const y = c.yaws[j]!, r = g * (rim + Math.max(0, rim - d) * 0.7); o.road = [i * c.step, g * d, h, g * face]
    o.road[3] = face; o.wear = [rim - d, kerb, 0, c.dim(j * c.step)]; o.far = [c.xs[j]! + Math.cos(y) * r, c.zs[j]! - Math.sin(y) * r]
  }, (i) => !c.free[i % n], [{ rows: 1, cols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }, { rows: 2, cols: [0, 2, 5, 6, 8, 10, 11, 12] }, { rows: 4, cols: [0, 6, 11, 12] }], g > 0))

  const E = edges(c, lamp), S = structures(c, k, lamp), W = (p: { g: THREE.BufferGeometry; starts: Int32Array }, x: THREE.Material) => { const w = new Window(p, x); w.renderOrder = -1; return w }
  const levels: Window[][] = [0, 1, 2].map((q) => [W(roads[q]!, look.road), ...verges.map((x) => W(x[q]!, look.verge)), ...[E.near, E.middle, E.far][q]!, S.rail[q]!])
  for (const l of levels) for (const w of l) object.add(w); for (const x of S.always) object.add(x); ctx.scene.add(object)

  // ---- The same road for the mirror, with finished light ----
  const sunny = (p: THREE.Vector3) => { const im = (k.sun as THREE.DataTexture).image, low = im.data as unknown as Float32Array, w = im.width, x = clamp(Math.round((p.x + 1536) / 3), 0, w - 1), z = clamp(Math.round((p.z + 1536) / 3), 0, w - 1); return smooth((p.y - low[z * w + x]! + 0.6) / 1.2) }
  let mirrored: THREE.Object3D[] = []
  const relight = () => {
    for (const o of mirrored) { o.removeFromParent(); (o as THREE.Mesh).geometry.dispose() } mirrored = []
    const rows = 5, per = 12, pieces = Math.ceil(n / (rows * per))
    for (let p = 0; p < pieces; p++) {
      const pos: number[] = [], alb: number[] = [], open: number[] = [], idx: number[] = []; let last = -1
      const quad = (a: number, b: number, d: number, e: number) => idx.push(a, b, d, a, d, e)
      for (let r = 0; r <= per; r++) {
        const i = Math.min(n, p * rows * per + r * rows), j = i % n, s = j * c.step, h = c.halves[j]!, dim = c.dim(s), o = pos.length / 3, free = c.free[j]!, put = (side: number, up: number, col: readonly [number, number, number]) => { at(i, side, 0, v); pos.push(v.x, v.y + up, v.z); alb.push(...col); open.push(dim) }
        const L = E.outline(s, 1), Q = E.outline(s, -1), G: [number, number, number] = [0.16, 0.135, 0.095], T: [number, number, number] = [0.058, 0.056, 0.053]
        for (const [e, g] of [[L, 1], [Q, -1]] as const) {
          const rim = g > 0 ? c.rimL[j]! : c.rimR[j]!, y0 = c.ys[j]!; put(g * h, 0.01, T); put(g * h, 0, G); put(g * e.face, 0, G); at(i, g * e.face, 0, v); put(g * e.face, e.from > 0 ? y0 + e.top - e.from - v.y : 0, e.color); at(i, g * e.face, 0, v); put(g * e.face, y0 + e.top - v.y, e.color)
          if (free === 2) { put(g * 5.6, 3.6, [0.18, 0.165, 0.14]); put(g * 3.4, 5.9, [0.16, 0.145, 0.12]); put(0, 6.4, [0.16, 0.145, 0.12]) } else for (const q of [0, 9, 34]) { at(i, g * (rim + q), 0, v); const ground = free ? v.y - 1.2 : k.height(v.x, v.z); pos.push(v.x, ground, v.z); const wall = q === 9 && ground - y0 > 4; alb.push(...(wall ? [0.17, 0.14, 0.105] as const : [0.11, 0.105, 0.06] as const)); open.push(dim) }
        }
        if (last >= 0) { const a = last, b = o; quad(a, a + 8, b + 8, b); for (const [x, g] of [[0, 1], [8, -1]] as const) for (const [q, w] of free === 2 ? [[1, 2], [3, 4], [4, 5], [5, 6], [6, 7]] : free ? [[1, 2], [3, 4]] : [[1, 2], [3, 4], [2, 5], [5, 6], [6, 7]]) if (g > 0) quad(a + x + q!, b + x + q!, b + x + w!, a + x + w!); else quad(a + x + w!, b + x + w!, b + x + q!, a + x + q!) }
        last = o; if (i === n) break
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); const nor = g.getAttribute('normal'); let q = 0
      // Flat ground looks up whatever way its triangles turn; walls look at the road.
      for (let i = 0; i < nor.count; i++) if (nor.getY(i) < -0.3 && !c.free[(p * rows * per) % n]) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i))
      finish(ctx, g, { albedo: () => { const t = q++ * 3; return [alb[t]!, alb[t + 1]!, alb[t + 2]!] }, open: () => open[Math.min(q, open.length) - 1] ?? 1, sunny })
      const col = g.getAttribute('color'); for (let i = 0; i < col.count; i++) if (open[i]! < 0.5) col.setXYZ(i, col.getX(i) + alb[i * 3]! * LAMP[0] * 0.03, col.getY(i) + alb[i * 3 + 1]! * LAMP[1] * 0.03, col.getZ(i) + alb[i * 3 + 2]! * LAMP[2] * 0.03)
      mirrored.push((m as { add(g: THREE.BufferGeometry, place?: THREE.Object3D, reach?: number): THREE.Object3D }).add(g, undefined, 520))
    }
  }
  relight()

  /** Place of the painted kerbs in a level: after the road and the verges the sixth of edges(). */
  const KERBS = 1 + verges.length + 5
  let now = -1
  const update = (s: number) => {
    const p = pieceOf(c, s), q = clamp((ctx.renderer as unknown as { quality?: number }).quality ?? 2, 0, 2); look.update(); if (p * 3 + q === now) return; now = p * 3 + q
    // Weaker machines do without the finest shape: ten things less to draw. The middle ones keep it for the kerbs, or their stripes would run together.
    const mid = [4, 5, 12][q]!, near = (i: number) => (q === 2 ? 5 : q === 1 && i === KERBS ? 3 : 0)
    levels[0]!.forEach((w, i) => w.show(p - 1, near(i))); levels[1]!.forEach((w, i) => w.show(p - 1 + near(i), mid - near(i))); for (const w of levels[2]!) w.show(p - 1 + mid, PIECES - mid)
  }
  update(0)
  return { object, contact: contactShade(), update, lamps: S.lamps, relight, dispose() { object.removeFromParent(); object.traverse((o) => { const x = o as THREE.Mesh; x.geometry?.dispose() }); for (const o of mirrored) { o.removeFromParent(); (o as THREE.Mesh).geometry.dispose() } look.dispose() } }
}
