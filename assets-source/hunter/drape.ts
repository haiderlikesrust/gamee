/**
 * Every garment falls on the body once, and the folds that gravity made are kept.
 *   node_modules/.bin/tsx assets-source/hunter/drape.ts <folder> [coat sleeves sleevesbent trousers trousersbent cape scarf sack flap]
 * Cloth is a grid of points held by lengths (small steps, one round each, Macklin et al. 2019), against rods and rings for the body and against the garments below.
 * Metres, x to his left, y back, z up. Writes <name>.f32: rows x columns x 3.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { armLine, BENT_ARM, legLine, NECK, TORSO, type V3 } from './man'
const [OUT, ...only] = process.argv.slice(2) as [string, ...string[]], ALL = ['trousers', 'coat', 'sleeves', 'sleevesbent', 'trousersbent', 'cape', 'scarf', 'sack', 'flap'], WHAT = only.length ? only : ALL
const { sin, cos, PI, abs, exp, hypot, min, max } = Math, TAU = PI * 2, clamp = (v: number, a = 0, b = 1) => max(a, min(b, v)), smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t) }
const via = (t: readonly (readonly number[])[], z: number, c: number) => { if (z <= t[0]![0]!) return t[0]![c]!; for (let i = 1; i < t.length; i++) if (z < t[i]![0]!) { const a = t[i - 1]!, b = t[i]!, k = (z - a[0]!) / (b[0]! - a[0]!); return a[c]! + (b[c]! - a[c]!) * k } return t.at(-1)![c]! }
/** Soft noise on a grid, about s waves across. */
function noise(n: number, m: number, s: number, seed: number, round = false) {
  let q = seed * 7919 + 13; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647, W = Math.round(s), H = Math.ceil((m * s) / n) + 3, g = Array.from({ length: H * (W + 3) }, () => (rnd() + rnd() + rnd() - 1.5) * 1.6), out = new Float32Array(n * m)
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const x = (i / n) * W, y = (j / n) * s, a = Math.floor(x), b = Math.floor(y), u = smooth(x - a), v = smooth(y - b), h = (k: number, l: number) => g[(b + l) * (W + 3) + (round ? (a + k) % W : a + k)]!; out[j * n + i] = (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v }
  return out
}

// ---- What cloth lies on ----
/** Moves a point out of the thing; returns true when it touched. */
type Solid = (p: Float32Array, i: number, thick: number) => boolean
const rings = (t: readonly (readonly number[])[], lo: number, hi: number): Solid => (p, i, q) => { const z = p[i + 2]!; if (z < lo || z > hi) return false; const w = via(t, z, 1) + q, d = via(t, z, 2) + q, y0 = via(t, z, 3), x = p[i]!, y = p[i + 1]! - y0, k = hypot(x / w, y / d); if (k >= 1 || k < 0.05) return false; p[i] = x / k; p[i + 1] = y0 + y / k; return true }
const rods = (pts: readonly V3[], r: readonly number[]): Solid => (p, i, q) => {
  let best = 1e9, bx = 0, by = 0, bz = 0, br = 0; const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!
  for (let k = 0; k < pts.length - 1; k++) { const a = pts[k]!, b = pts[k + 1]!, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], t = clamp(((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / (ux * ux + uy * uy + uz * uz)), cx = a[0] + ux * t, cy = a[1] + uy * t, cz = a[2] + uz * t, R = r[k]! + (r[k + 1]! - r[k]!) * t, d = hypot(x - cx, y - cy, z - cz) - R; if (d < best) { best = d; bx = cx; by = cy; bz = cz; br = R } }
  if (best >= q) return false; const l = hypot(x - bx, y - by, z - bz) || 1e-6, s = (br + q) / l; p[i] = bx + (x - bx) * s; p[i + 1] = by + (y - by) * s; p[i + 2] = bz + (z - bz) * s; return true
}
const mid = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const armRod = (s: number, bend: number) => { const [sh, el, wr] = armLine(s, bend); return rods([mid(sh, el, -0.08), mid(sh, el, 0.12), mid(sh, el, 0.35), mid(sh, el, 0.65), mid(sh, el, 0.9), el, mid(el, wr, 0.12), mid(el, wr, 0.4), mid(el, wr, 0.75), wr, mid(el, wr, 1.25)], [0.055, 0.06, 0.056, 0.05, 0.043, 0.043, 0.043, 0.041, 0.034, 0.029, 0.032]) }
const legRod = (s: number, bent: boolean) => { const [h, k, a] = legLine(s, bent); return rods([mid(h, k, -0.05), mid(h, k, 0.2), mid(h, k, 0.45), mid(h, k, 0.7), mid(h, k, 0.9), k, mid(k, a, 0.12), mid(k, a, 0.3), mid(k, a, 0.5), mid(k, a, 0.75), mid(k, a, 1.2)], [0.08, 0.086, 0.078, 0.066, 0.058, 0.059, 0.055, 0.056, 0.053, 0.05, 0.05]) }
/** A trouser leg as rings, row by row: cheap and never lets anything through. */
function ringsOf(G: Cloth, gap: number): Solid {
  const { m, n, p } = G, T: { z: number; x: number; y: number; r: Float32Array }[] = [], K = 48
  for (let j = 0; j < m; j++) { let x = 0, y = 0, z = 0; for (let i = 0; i < n; i++) { x += p[(j * n + i) * 3]! / n; y += p[(j * n + i) * 3 + 1]! / n; z += p[(j * n + i) * 3 + 2]! / n } const r = new Float32Array(K); for (let i = 0; i < n; i++) { const a = p[(j * n + i) * 3]! - x, b = p[(j * n + i) * 3 + 1]! - y, k = Math.floor(((Math.atan2(b, a) / TAU + 1) % 1) * K); r[k] = max(r[k]!, hypot(a, b)) } for (let k = 0; k < K; k++) if (!r[k]) r[k] = r[(k + K - 1) % K] || r[(k + 1) % K]!; T.push({ z, x, y, r }) }
  T.sort((a, b) => a.z - b.z); return (q, i) => { const z = q[i + 2]!; if (z < T[0]!.z || z > T.at(-1)!.z - 0.03) return false; let lo = 0, hi = T.length - 1; while (hi - lo > 1) { const c = (lo + hi) >> 1; if (T[c]!.z <= z) lo = c; else hi = c } const a = T[lo]!, dx = q[i]! - a.x, dy = q[i + 1]! - a.y, d = hypot(dx, dy) || 1e-6, u = ((Math.atan2(dy, dx) / TAU + 1) % 1) * K - 0.5, k = Math.floor(u), f = u - k, R = a.r[(k + K) % K]! * (1 - f) + a.r[(k + 1) % K]! * f + gap; if (d >= R) return false; q[i] = a.x + (dx / d) * R; q[i + 1] = a.y + (dy / d) * R; return true }
}
/** A garment that already lies, as something to fall on. */
function under(G: Cloth, gap: number): Solid {
  const cell = 0.016, map = new Map<number, number[]>(), key = (a: number, b: number, c: number) => (a + 512) * 1048576 + (b + 512) * 1024 + c + 512, P = G.p, N = normals(G)
  for (let i = 0; i < G.m * G.n; i++) { const k = key(Math.floor(P[i * 3]! / cell), Math.floor(P[i * 3 + 1]! / cell), Math.floor(P[i * 3 + 2]! / cell)); const l = map.get(k); if (l) l.push(i); else map.set(k, [i]) }
  const last = new Int32Array(1 << 16).fill(-1), calls = new Uint8Array(1 << 16)
  return (p, i) => {
    const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!, id = i / 3; if (calls[id]!++ % 8) { const k = last[id]!; if (k < 0) return false; const n = k * 3, h = (x - P[n]!) * N[n]! + (y - P[n + 1]!) * N[n + 1]! + (z - P[n + 2]!) * N[n + 2]!; if (h >= gap || h < -cell) return false; const s = gap - h; p[i] = x + N[n]! * s; p[i + 1] = y + N[n + 1]! * s; p[i + 2] = z + N[n + 2]! * s; return true }
    const a = Math.floor(x / cell), b = Math.floor(y / cell), c = Math.floor(z / cell); let best = cell * cell * 1.7, who = -1
    for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (let w = -1; w < 2; w++) { const l = map.get(key(a + u, b + v, c + w)); if (l) for (const j of l) { const d = (P[j * 3]! - x) ** 2 + (P[j * 3 + 1]! - y) ** 2 + (P[j * 3 + 2]! - z) ** 2; if (d < best) { best = d; who = j } } }
    last[id] = who; if (who < 0) return false; const n = who * 3, h = (x - P[n]!) * N[n]! + (y - P[n + 1]!) * N[n + 1]! + (z - P[n + 2]!) * N[n + 2]!; if (h >= gap) return false; const s = gap - h; p[i] = x + N[n]! * s; p[i + 1] = y + N[n + 1]! * s; p[i + 2] = z + N[n + 2]! * s; return true
  }
}

// ---- Cloth ----
interface Cloth { m: number; n: number; p: Float32Array; wrap: boolean; out: 1 | -1; cut?: number }
export function normals(g: Cloth) {
  const { m, n, p, wrap } = g, N = new Float32Array(m * n * 3), at = (j: number, i: number) => (max(0, min(m - 1, j)) * n + (wrap ? (i + n) % n : clamp(i, 0, n - 1))) * 3
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const half = g.cut ? (i < g.cut ? 0 : g.cut) : 0, end = g.cut ? half + g.cut - 1 : n - 1, l = wrap ? i - 1 : max(half, i - 1), r = wrap ? i + 1 : min(end, i + 1), a = at(j, l), b = at(j, r), c = at(j - 1, i), d = at(j + 1, i), ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[d]! - p[c]!, vy = p[d + 1]! - p[c + 1]!, vz = p[d + 2]! - p[c + 2]!, sg = g.cut && i >= g.cut ? -g.out : g.out; let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const L = (hypot(x, y, z) || 1) * sg, o = (j * n + i) * 3; N[o] = x / L; N[o + 1] = y / L; N[o + 2] = z / L }
  return N
}
interface Fall { m: number; n: number; P: Float32Array; R: Float32Array; pin: Float32Array; wrap?: boolean; cut?: number; weld?: [number, number][]; on: Solid[]; thick?: number; seconds?: number; bend?: number; soft?: number; self?: number; even?: number; g?: number; out?: 1 | -1; push?: number }
function fall(name: string, o: Fall): Cloth {
  const { m, n, P, R } = o, N = m * n, x = P.slice(), v = new Float32Array(N * 3), old = new Float32Array(N * 3), w = new Float32Array(N), to = new Int32Array(N).map((_, i) => i), t0 = Date.now(), sub = 14, h = 1 / 60 / sub, frames = Math.round((o.seconds ?? 2.2) * 60)
  for (const [a, b] of o.weld ?? []) to[b] = a; for (let i = 0; i < N; i++) w[i] = o.pin[i]! > 0.98 ? 0 : 1 / (1 + o.pin[i]! * 60)
  // Lengths: along the threads, across them, and over two for stiffness against bending.
  const A: number[] = [], B: number[] = [], L: number[] = [], C: number[] = [], seen = new Set<number>(), len = (a: number, b: number) => hypot(R[a * 3]! - R[b * 3]!, R[a * 3 + 1]! - R[b * 3 + 1]!, R[a * 3 + 2]! - R[b * 3 + 2]!), link = (j: number, i: number, dj: number, di: number, c: number) => { const k = j + dj; let q = i + di; if (k < 0 || k >= m) return; if (o.wrap) q = (q + n) % n; else { const lo = o.cut ? (i < o.cut ? 0 : o.cut) : 0, hi = o.cut ? lo + o.cut : n; if (q < lo || q >= hi) return } const a = j * n + i, b = k * n + q, l = o.wrap ? wrapped(a, b, i, q) : len(a, b), p = to[a]!, r = to[b]!; if (p === r || (!w[p] && !w[r])) return; if (p !== a || r !== b) { const s = min(p, r) * N + max(p, r); if (seen.has(s)) return; seen.add(s) } A.push(p); B.push(r); L.push(l); C.push(c) }
  // The pattern of a tube is given as a tube too, so lengths across its seam are right as they are.
  const wrapped = (a: number, b: number, _i: number, _q: number) => len(a, b), be = (o.bend ?? 1) * 1, st = o.soft ?? 1
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { link(j, i, 0, 1, 2e-8 * st); link(j, i, 1, 0, 2e-8 * st); link(j, i, 1, 1, 4e-6 * st); link(j, i, 1, -1, 4e-6 * st); link(j, i, 0, 2, 2.4e-4 / be); link(j, i, 2, 0, 2.4e-4 / be); link(j, i, 0, 5, 9e-4 / be); link(j, i, 5, 0, 9e-4 / be) }
  const cn = A.length, a_ = Int32Array.from(A), b_ = Int32Array.from(B), l_ = Float32Array.from(L), c_ = Float32Array.from(C, (c) => c / 1.6e-3 / (h * h) * 1.6e-3 * 1e0), order = new Int32Array(cn).map((_, i) => i); let q = 5; for (let i = cn - 1; i > 0; i--) { q = (q * 16807) % 2147483647; const j = q % (i + 1), t = order[i]!; order[i] = order[j]!; order[j] = t }
  const aa = a_.map((_, i) => a_[order[i]!]!), bb = b_.map((_, i) => b_[order[i]!]!), ll = l_.map((_, i) => l_[order[i]!]!), cc = c_.map((_, i) => c_[order[i]!]!), thick = o.thick ?? 0.004, r = o.self ?? 0.0055, cell = r, hash = new Int32Array(1 << 17), next = new Int32Array(N)
  let nrm: Float32Array | null = null
  for (let f = 0; f < frames; f++) {
    const calm = f > frames * 0.55 ? 0.985 : 0.997; if (o.push && f % 4 === 0) nrm = normals({ m, n, p: x, wrap: !!o.wrap, out: o.out ?? 1, cut: o.cut })
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < N; i++) { const k = i * 3; if (!w[i] || to[i] !== i) continue; v[k + 2]! -= (o.g ?? 9.81) * h; if (nrm) { const e = o.push! * h; v[k]! += nrm[k]! * e; v[k + 1]! += nrm[k + 1]! * e; v[k + 2]! += nrm[k + 2]! * e } for (let c = 0; c < 3; c++) { old[k + c] = x[k + c]!; x[k + c]! += (v[k + c]! *= calm) * h } }
      for (let e = 0; e < cn; e++) { const i = aa[e]!, j = bb[e]!, a = i * 3, b = j * 3, wi = w[i]!, wj = w[j]!, dx = x[b]! - x[a]!, dy = x[b + 1]! - x[a + 1]!, dz = x[b + 2]! - x[a + 2]!, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9, k = (d - ll[e]!) / ((wi + wj + cc[e]!) * d); x[a]! += dx * k * wi; x[a + 1]! += dy * k * wi; x[a + 2]! += dz * k * wi; x[b]! -= dx * k * wj; x[b + 1]! -= dy * k * wj; x[b + 2]! -= dz * k * wj }
      if (s % 2) for (let i = 0; i < N; i++) if (w[i]) for (const g of o.on) if (g(x, i * 3, thick)) { const k = i * 3; for (let c = 0; c < 3; c++) old[k + c]! += (x[k + c]! - old[k + c]!) * 0.75 }
      if (s % 7 === 3) {
        hash.fill(-1); const H = (a: number, b: number, c: number) => ((a * 73856093) ^ (b * 19349663) ^ (c * 83492791)) & 131071
        for (let i = 0; i < N; i++) { if (to[i] !== i) continue; const k = i * 3, g = H(Math.floor(x[k]! / cell), Math.floor(x[k + 1]! / cell), Math.floor(x[k + 2]! / cell)); next[i] = hash[g]!; hash[g] = i }
        for (let i = 0; i < N; i++) { if (to[i] !== i) continue; const k = i * 3, a = Math.floor(x[k]! / cell), b = Math.floor(x[k + 1]! / cell), c = Math.floor(x[k + 2]! / cell), ji = (i / n) | 0, ii = i % n
          for (let u = -1; u < 2; u++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) for (let j = hash[H(a + u, b + y, c + z)]!; j >= 0; j = next[j]!) {
            if (j <= i) continue; const jj = (j / n) | 0; let di = abs(ii - (j % n)); if (o.wrap) di = min(di, n - di); if (abs(jj - ji) < 3 && di < 3) continue; const e = j * 3, dx = x[e]! - x[k]!, dy = x[e + 1]! - x[k + 1]!, dz = x[e + 2]! - x[k + 2]!, d2 = dx * dx + dy * dy + dz * dz; if (d2 >= r * r || d2 < 1e-12) continue; const wi = w[i]!, wj = w[j]!; if (wi + wj === 0) continue; const d = Math.sqrt(d2), t = ((r - d) / d / (wi + wj)) * 0.6; x[k]! -= dx * t * wi; x[k + 1]! -= dy * t * wi; x[k + 2]! -= dz * t * wi; x[e]! += dx * t * wj; x[e + 1]! += dy * t * wj; x[e + 2]! += dz * t * wj
          } }
      }
      for (let i = 0; i < N * 3; i++) v[i] = (x[i]! - old[i]!) / h
      for (let i = 0; i < N; i++) if (!w[i]) v[i * 3] = v[i * 3 + 1] = v[i * 3 + 2] = 0
    }
  }
  for (let i = 0; i < N; i++) if (to[i] !== i) for (let c = 0; c < 3; c++) x[i * 3 + c] = x[to[i]! * 3 + c]!
  // The finest ripples are the solver's, not the cloth's.
  const g: Cloth = { m, n, p: x, wrap: !!o.wrap, out: o.out ?? 1, cut: o.cut }; for (let k = 0; k < (o.even ?? 2); k++) { const y = x.slice(), half = o.cut ?? n; for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const c = i % half, first = !o.wrap && c === 0, last = !o.wrap && c === half - 1, a = (j * n + i) * 3, L_ = (j * n + (o.wrap ? (i + n - 1) % n : i - 1)) * 3, R_ = (j * n + (o.wrap ? (i + 1) % n : i + 1)) * 3; for (let e = 0; e < 3; e++) { let s = 0, d = 0; if (!first && !last) { s += y[L_ + e]! + y[R_ + e]!; d += 2 } if (j > 0 && j < m - 1) { s += y[a - n * 3 + e]! + y[a + n * 3 + e]!; d += 2 } if (d) x[a + e] = y[a + e]! + 0.35 * (s / d - y[a + e]!) } } }
  let far = 0, stretch = 0; for (let i = 0; i < N * 3; i++) far = max(far, abs(x[i]! - P[i]!)); for (let e = 0; e < cn; e += 7) if (cc[e]! < 1e-7 / (h * h)) stretch = max(stretch, hypot(x[aa[e]! * 3]! - x[bb[e]! * 3]!, x[aa[e]! * 3 + 1]! - x[bb[e]! * 3 + 1]!, x[aa[e]! * 3 + 2]! - x[bb[e]! * 3 + 2]!) / ll[e]!)
  console.log(name, N, 'points', cn, 'lengths', ((Date.now() - t0) / 1000).toFixed(1), 's, moved', far.toFixed(3), 'stretched', stretch.toFixed(2)); writeFileSync(`${OUT}/${name}.f32`, Buffer.concat([Buffer.from(Int32Array.from([m, n]).buffer), Buffer.from(x.buffer, 0, N * 12)])); done.set(name, g); return g
}
const done = new Map<string, Cloth>(), OUTS: Record<string, [boolean, 1 | -1, number?]> = {}
const have = (name: string, wrap: boolean, out: 1 | -1, cut?: number): Cloth => { const d = done.get(name); if (d) return d; const b = readFileSync(`${OUT}/${name}.f32`), h = new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + 8)); return { m: h[0]!, n: h[1]!, p: new Float32Array(b.buffer.slice(b.byteOffset + 8, b.byteOffset + b.length)), wrap, out, cut } }; void OUTS

const make: Record<string, () => void> = {
  // Two halves, one seam down the back, open below the belt.
  coat() {
    const BELT = 1.122, N = 88, M = 132, n = N * 2, P = new Float32Array(M * n * 3), R = P.slice(), pin = new Float32Array(M * n), weld: [number, number][] = []
    const FREE = [[0.555, 0.282, 0.212, -0.012], [0.72, 0.258, 0.196, -0.012], [0.92, 0.228, 0.174, -0.012], [1.05, 0.2, 0.153, -0.012], [1.2, 0.194, 0.15, -0.01], [1.3, 0.2, 0.152, -0.008], [1.4, 0.206, 0.15, -0.006], [1.47, 0.2, 0.132, -0.004], [1.52, 0.164, 0.108, 0], [1.555, 0.122, 0.092, 0.002], [1.59, 0.092, 0.084, 0]], WORN = [[0.555, 0.282, 0.212, -0.012], [0.72, 0.258, 0.196, -0.012], [0.92, 0.226, 0.17, -0.012], [1.04, 0.19, 0.146, -0.012], [1.095, 0.163, 0.127, -0.013], [1.15, 0.162, 0.126, -0.013], [1.2, 0.184, 0.144, -0.012], [1.3, 0.202, 0.152, -0.009], [1.4, 0.206, 0.148, -0.006], [1.47, 0.2, 0.13, -0.004], [1.52, 0.164, 0.106, 0], [1.555, 0.122, 0.09, 0.002], [1.59, 0.092, 0.082, 0]]
    for (const h of [0, 1]) { const s = h ? -1 : 1, w1 = noise(N, M, 7, 3 + h), w2 = noise(N, M, 15, 8 + h); for (let j = 0; j < M; j++) { const z = 0.555 + (1.035 * j) / (M - 1), a0 = (s > 0 ? 0.05 : -0.2) * smooth((1.06 - z) / 0.4) + 0.62 * smooth((z - 1.4) / 0.17) - (s < 0 ? 0.09 : -0.02)
      for (let i = 0; i < N; i++) { const a = a0 + ((PI - a0) * i) / (N - 1), o = (j * n + h * N + i) * 3, near = exp(-((a / 0.5) ** 2)) * (s > 0 ? 0.006 : 0), S = s * sin(a), K = -cos(a), belt = exp(-(((z - BELT) / 0.02) ** 6)), b = ((w1[j * N + i]! * 0.6 + w2[j * N + i]! * 0.4) * 0.008) * (1 - smooth((z - 1.4) / 0.08)) + belt * (0.004 + 0.006 * sin(a * 11 + 2 * sin(a * 3 + h) + h))
        P[o] = (via(WORN, z, 1) + near + b) * S; P[o + 1] = via(WORN, z, 3) + (via(WORN, z, 2) + near + b) * K; P[o + 2] = z; R[o] = (via(FREE, z, 1) + near) * S; R[o + 1] = via(FREE, z, 3) + (via(FREE, z, 2) + near) * K; R[o + 2] = BELT + (z - BELT) * (z > BELT ? 1.05 : 1); pin[j * n + h * N + i] = max(belt > 0.5 ? 1 : 0, smooth((z - 1.455) / 0.05), z < BELT && z > BELT - 0.03 ? 0.3 : 0, i < 4 && z > 1.07 && z < 1.44 ? 1 : 0) }
      if (!h && z > 0.86) weld.push([j * n + N - 1, j * n + 2 * N - 1]) } }
    fall('coat', { m: M, n, P, R, pin, cut: N, weld, on: [rings(TORSO, 0.6, 1.62), legRod(1, false), legRod(-1, false), ringsOf(have('legL', true, 1), 0.006), ringsOf(have('legR', true, 1), 0.006)], seconds: 3, bend: 7, out: 1 })
  },
  sleeves() { arms(25, '') }, sleevesbent() { arms(BENT_ARM, 'bent') },
  trousers() { legs(false, '') }, trousersbent() { legs(true, 'bent') },
  cape() {
    const n = 200, m = 46, P = new Float32Array(m * n * 3), R = P.slice(), pin = new Float32Array(m * n), T = [[0, 0.264, 0.182, 1.385, 0], [0.12, 0.262, 0.178, 1.415, 0], [0.3, 0.25, 0.168, 1.455, 0], [0.5, 0.22, 0.152, 1.495, 0], [0.68, 0.18, 0.13, 1.527, 0], [0.85, 0.13, 0.108, 1.555, 0.002], [1, 0.092, 0.086, 1.585, 0.002]], w = noise(n, m, 15, 5), sq = (x: number, p: number) => Math.sign(x) * abs(x) ** p
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const v = j / (m - 1), u = (i / (n - 1)) * 2 - 1, a = PI + u * (PI - 0.66 + 0.1 * v), o = (j * n + i) * 3, c = [via(T, v, 1) * sq(sin(a), 0.84), via(T, v, 4) - via(T, v, 2) * sq(cos(a), 0.84), via(T, v, 3) + 0.03 * sin(a) ** 6 * (1 - v) ** 1.3 + 0.012] as V3, k = 1 + 0.13 * (1 - v); R[o] = c[0] * k; R[o + 1] = c[1] * k; R[o + 2] = c[2]; const b = 0.006 * w[j * n + i]! * (1 - v); P[o] = c[0] + sin(a) * b; P[o + 1] = c[1] - cos(a) * b; P[o + 2] = c[2]; pin[j * n + i] = v > 0.82 ? 1 : 0 }
    fall('cape', { m, n, P, R, pin, on: [rings(TORSO, 1.2, 1.6), armRod(1, 25), armRod(-1, 25), under(have('coat', false, 1, 88), 0.004), under(have('sleeveL', true, 1), 0.005), under(have('sleeveR', true, 1), 0.005)], seconds: 2.4, bend: 8, out: 1 })
  },
  // A wide knitted tube pushed together round the neck and pulled up over the nose.
  scarf() {
    const n = 96, m = 72, P = new Float32Array(m * n * 3), R = P.slice(), pin = new Float32Array(m * n), T = [[0, 0.128, 0.118, 1.552, 0.004], [0.3, 0.112, 0.108, 1.572, -0.002], [0.55, 0.098, 0.104, 1.6, -0.01], [0.8, 0.087, 0.106, 1.64, -0.014], [1, 0.083, 0.108, 1.678, -0.016]], w = noise(n, m, 6, 91, true)
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const v = j / (m - 1), a = (i / n) * TAU, o = (j * n + i) * 3, b = (0.007 * w[j * n + i]! + 0.016 * sin(v * 25 + 1.1 * sin(a + 1) + 0.4 * sin(2 * a)) * (0.3 + 0.7 * sqrt1(1 - v))) * smooth(v * 6) * smooth((1 - v) * 5); P[o] = (via(T, v, 1) + b) * sin(a); P[o + 1] = via(T, v, 4) - (via(T, v, 2) + b) * cos(a); P[o + 2] = via(T, v, 3) + (0.014 * (1 - v) - 0.006 * v) * (1 - cos(a)) - 0.01 * (1 - v) * (1 + cos(a)); R[o] = 0.12 * sin(a); R[o + 1] = -0.124 * cos(a); R[o + 2] = v < 0.7 ? v * 0.27 : 0.189 + (v - 0.7) * 0.2; pin[j * n + i] = v < 0.03 || v > 0.93 ? 1 : 0 }
    fall('scarf', { m, n, P, R, pin, wrap: true, on: [rings(NECK, 1.4, 1.75)], seconds: 0.9, bend: 2, soft: 1.5, self: 0.009, thick: 0.007, even: 4, g: 0.4, out: 1 })
  },
  sack() {
    const n = 120, m = 84, P = new Float32Array(m * n * 3), R = P.slice(), pin = new Float32Array(m * n), sq = (x: number, p: number) => Math.sign(x) * abs(x) ** p, w = noise(n, m, 9, 77, true)
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const v = j / (m - 1), a = (i / n) * TAU, o = (j * n + i) * 3, b = 0.006 * w[j * n + i]! * smooth(v * 8) * smooth((1 - v) * 8); P[o] = via(SACK, v, 1) * sq(sin(a), 0.62) + sin(a) * b; P[o + 1] = via(SACK, v, 4) - via(SACK, v, 2) * sq(cos(a), 0.62) - cos(a) * b; P[o + 2] = via(SACK, v, 3); R[o] = P[o]! * 1.07; R[o + 1] = 0.2 + (P[o + 1]! - 0.2) * 1.08; R[o + 2] = 1.3 + (P[o + 2]! - 1.3) * 1.13; pin[j * n + i] = v < 0.1 || v > 0.97 || (cos(a) > 0.55 && v > 0.1) ? 1 : 0 }
    const S = Array.from({ length: 40 }, (_, k) => { const v = 0.02 + (0.93 * k) / 39; return [via(SACK, v, 3) - 0.004, via(SACK, v, 1), via(SACK, v, 2), via(SACK, v, 4), v] })
    // What is packed in it: soft things of different size.
    const things: Solid = (p, i, q) => { const z = p[i + 2]!; if (z < 1.15 || z > 1.46) return false; const x = p[i]!, y = p[i + 1]! - via(S, z, 3), a = Math.atan2(x, -y), v = via(S, z, 4), k = 0.93 * (1 + 0.03 * (sin(3 * a + 5 * v + 2) + 0.6 * sin(5 * a - 9 * v) + 0.7 * sin(2 * a + 14 * v))), W = via(S, z, 1) * k + q, D = via(S, z, 2) * k + q, e = (abs(x / W) ** 3.2 + abs(y / D) ** 3.2) ** (1 / 3.2); if (e >= 1 || e < 0.05) return false; p[i] = x / e; p[i + 1] = via(S, z, 3) + y / e; return true }
    fall('sack', { m, n, P, R, pin, wrap: true, on: [things], seconds: 2, bend: 5, out: 1 })
  },
  flap() {
    const n = 96, m = 72, P = new Float32Array(m * n * 3), R = P.slice(), pin = new Float32Array(m * n), T = [[0, 1.478, 0.128, 0.098], [0.16, 1.489, 0.165, 0.108], [0.3, 1.478, 0.205, 0.12], [0.42, 1.446, 0.242, 0.13], [0.62, 1.385, 0.28, 0.136], [0.85, 1.315, 0.302, 0.134], [1, 1.27, 0.308, 0.128]], w = noise(n, m, 7, 15)
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const v = j / (m - 1), u = (i / (n - 1)) * 2 - 1, o = (j * n + i) * 3; P[o] = -via(T, v, 3) * u; P[o + 1] = via(T, v, 2) - 0.03 * abs(u) ** 3.2 * smooth((v - 0.2) / 0.3); P[o + 2] = via(T, v, 1) - 0.02 * abs(u) ** 3 * (1 - smooth((v - 0.3) / 0.3)) + 0.02 * abs(u) ** 5 * smooth((v - 0.7) / 0.3); R[o] = P[o]! * 1.05; R[o + 1] = P[o + 1]! * 1.03; R[o + 2] = P[o + 2]! * 1.03; P[o + 1]! += 0.003 * w[j * n + i]!; pin[j * n + i] = v < 0.13 ? 1 : v > 0.92 && min(abs(P[o]! - 0.088), abs(P[o]! + 0.088)) < 0.008 ? 0.5 : 0 }
    fall('flap', { m, n, P, R, pin, on: [under(have('sack', true, 1), 0.004)], seconds: 2, bend: 9, out: 1 })
  },
}
const sqrt1 = (v: number) => Math.sqrt(max(0, v)), SACK = [[0, 0.02, 0.01, 1.15, 0.205], [0.06, 0.1, 0.045, 1.146, 0.205], [0.12, 0.142, 0.066, 1.152, 0.205], [0.18, 0.156, 0.076, 1.17, 0.206], [0.35, 0.16, 0.082, 1.235, 0.207], [0.55, 0.154, 0.078, 1.32, 0.2], [0.75, 0.138, 0.064, 1.405, 0.19], [0.86, 0.122, 0.05, 1.445, 0.183], [0.94, 0.09, 0.032, 1.466, 0.18], [1, 0.03, 0.012, 1.47, 0.18]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], unit = (a: V3): V3 => { const l = hypot(...a); return [a[0] / l, a[1] / l, a[2] / l] }, cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
/** A sleeve or trouser leg: rings round a bent line, the pattern a straight tube longer than the limb. ax0: the direction of sin(a) at the first ring, front of cos(a). */
function tube(name: string, line: V3[], radii: number[][], ax: V3, n: number, m: number, o: { longer: number[][]; g: number; wave: number; wide: number; free: [number, number, number, number]; pinned: [number, number]; seed: number; waves: number; on: Solid[]; seconds: number; bend: number; turn?: 1 | -1 }) {
  const D = [0]; for (let i = 1; i < line.length; i++) D.push(D[i - 1]! + hypot(...sub(line[i]!, line[i - 1]!))); const all = D.at(-1)!, c: V3[] = Array.from({ length: m }, (_, j) => { const t = (all * j) / (m - 1); let k = 1; while (k < D.length - 1 && D[k]! < t) k++; return mid(line[k - 1]!, line[k]!, (t - D[k - 1]!) / (D[k]! - D[k - 1]!)) })
  for (let r = 0; r < 6; r++) { const q = c.map((x) => [...x] as V3); for (let j = 1; j < m - 1; j++) for (let e = 0; e < 3; e++) c[j]![e]! += 0.25 * (q[j + 1]![e]! + q[j - 1]![e]! - 2 * q[j]![e]!) }
  const P = new Float32Array(m * n * 3), R = P.slice(), pin = new Float32Array(m * n), w = noise(n, m, o.waves, o.seed, true), long = [0]; for (let j = 1; j < m; j++) long.push(long[j - 1]! + (all / (m - 1)) * via(o.longer, (j - 0.5) / (m - 1), 1))
  for (let j = 0; j < m; j++) { const v = j / (m - 1), t = unit(sub(c[min(m - 1, j + 1)]!, c[max(0, j - 1)]!)), k = ax[0] * t[0] + ax[1] * t[1] + ax[2] * t[2], X = unit(add(ax, t, -k)), F = cross(X, t), sg = o.turn ?? 1; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, q = (j * n + i) * 3, b = w[j * n + i]! * o.wave * smooth((v - o.free[0]) / o.free[1]) * smooth((o.free[2] - v) / o.free[3]), rx = via(radii, v, 1), ry = via(radii, v, 2); for (let e = 0; e < 3; e++) P[q + e] = c[j]![e]! + X[e]! * sin(a) * (rx + b) + F[e]! * sg * cos(a) * (ry + b); R[q] = sin(a) * rx * o.wide; R[q + 1] = -cos(a) * ry * o.wide; R[q + 2] = -long[j]!; pin[j * n + i] = v < o.pinned[0] || v > o.pinned[1] ? 1 : 0 } }
  return fall(name, { m, n, P, R, pin, wrap: true, on: o.on, seconds: o.seconds, bend: o.bend, g: o.g, out: 1 })
}
function arms(bend: number, tag: string) {
  for (const s of [1, -1]) { const [sh, el, wr, f] = armLine(s, bend), X = cross([0, 1, 0], sub(el, sh)); tube('sleeve' + (s > 0 ? 'L' : 'R') + tag, [add(sh, [-s * 0.035, 0, 0.02]), add(sh, [s * 0.03, 0, -0.05]), el, add(wr, f, -0.012)], [[0, 0.055, 0.062], [0.1, 0.072, 0.082], [0.3, 0.073, 0.081], [0.5, 0.066, 0.073], [0.7, 0.061, 0.066], [0.88, 0.056, 0.06], [1, 0.051, 0.055]], X, 64, 104, { longer: [[0, 1.02], [0.3, 1.05], [0.48, 1.16], [0.62, 1.12], [0.8, 1.32], [0.9, 1.3], [0.92, 1]], g: 2.2, wave: 0.009, wide: 1.03, free: [0, 0.12, 0.93, 0.05], pinned: [0.06, 0.92], seed: 21 + s, waves: 6, on: [armRod(s, bend)], seconds: 2, bend: 3.2 }) }
}
function legs(bent: boolean, tag: string) {
  for (const s of [1, -1]) { const [h, k, a] = legLine(s, bent), dn = unit(sub(a, k)), rad = [[0, 0.088, 0.108], [0.18, 0.1, 0.116], [0.42, 0.09, 0.1], [0.56, 0.08, 0.088], [0.72, 0.076, 0.084], [0.88, 0.072, 0.078], [0.95, 0.069, 0.074], [1, 0.064, 0.069]]; tube('leg' + (s > 0 ? 'L' : 'R') + tag, [add(h, [-s * 0.005, 0, 0.012]), mid(h, k, 0.5), k, add(a, dn, -0.071)], rad, [-1, 0, 0], 72, 144, { longer: [[0, 1.02], [0.4, 1.05], [0.52, 1.14], [0.66, 1.14], [0.8, 1.3], [0.96, 1.42], [0.98, 1]], g: 1.6, wave: 0.01, wide: 1.03, free: [0.15, 0.15, 0.98, 0.03], pinned: [0.1, 0.985], seed: 41 + s, waves: 5, on: [legRod(s, bent)], seconds: 2, bend: 3 }) }
}
for (const w of WHAT) make[w]!()
