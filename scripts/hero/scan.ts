// @ts-nocheck A measuring aid of the workshop: millions of array reads, none of which can be undefined, and nothing of it ships.
/**
 * The 3D template of the car: 500,000 triangles made by a service from our own drawings. Measuring and tracing only, it never ships:
 * its surface is slightly wavy, its windows are solid and wheels, cabin and body are one lump. But its proportions, folds and depths are right.
 * Metres, +z forward, y up, ground y = 0, z = 0 between the axles, like everything else here. The file lies outside the repository.
 */
import { existsSync, readFileSync } from 'node:fs'
import { along, lengthOf, subdivide, tree, type Cage, type Mesh, type P2, type V } from './kit'
const PLACES = ['../../../race-work/cars/template3d/green.glb', 'C:/Users/Gamer/Desktop/gamelaunchpad/data/keep/racing/template3d/green.glb']
export type Near = { at: V; normal: V; far: number; triangle: number }
/** Wanted sizes. Each direction has its own scale, because the template came out a little too wide for its length. */
export const SIZE = { wheelbase: 2.75, roof: 1.12, half: 1.025 }
/**
 * Places along the car: where the template has them after the even scaling, where the side drawing has them (it rules for lengths).
 * Without this table the wheels would be eggs (0.85 m long, 0.72 m high) and the tail 13 cm too long. Slope 0.9 over the wheels makes them round.
 */
export const LENGTHS: P2[] = [[-2.3135, -2.172], [-2.15, -2.035], [-1.97, -1.885], [-1.83, -1.785], [-1.376, -1.375], [-0.935, -0.979], [-0.75, -0.755], [-0.6, -0.57], [-0.4, -0.34], [-0.2, -0.135], [0, 0.06], [0.5, 0.53], [0.945, 0.988], [1.368, 1.375], [1.825, 1.783], [2.2, 2.186], [2.56, 2.589], [2.6, 2.634]]
/** The same for heights: sills and splitter come 2 cm lower, waist and wing tops 2 cm higher, ground, axles and roof stay. */
export const HEIGHTS: P2[] = [[0, 0], [0.083, 0.062], [0.123, 0.098], [0.2, 0.18], [0.36, 0.35], [0.5, 0.505], [0.65, 0.664], [0.735, 0.755], [0.8, 0.824], [0.893, 0.915], [1.05, 1.066], [1.12, 1.12]]
/** Smooth and rising curve through a table (Fritsch and Carlson). */
function smoothTable(l: readonly P2[]) {
  const d = l.slice(1).map((q, i) => (q[1] - l[i][1]) / (q[0] - l[i][0])), m = l.map((_, i) => i === 0 ? d[0] : i === d.length ? d[i - 1] : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]))
  return (x: number) => { if (x === 0 && l[0][0] === 0) return 0; let i = 0; while (i < d.length - 1 && x > l[i + 1][0]) i++; const h = l[i + 1][0] - l[i][0], t = (x - l[i][0]) / h; if (t < 0) return l[0][1] + (x - l[0][0]) * d[0]; if (t > 1) return l[i + 1][1] + (x - l[i + 1][0]) * d[i]; const u = 1 - t; return u * u * (1 + 2 * t) * l[i][1] + t * u * u * h * m[i] + t * t * (3 - 2 * t) * l[i + 1][1] - t * t * u * h * m[i + 1] }
}
function read() {
  const f = PLACES.map((p) => p.startsWith('C:') ? p : new URL(p, import.meta.url)).find((p) => existsSync(p)); if (!f) throw new Error('scan.ts: green.glb is not there')
  const b = readFileSync(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString()), bin = b.subarray(20 + n + 8), prim = j.meshes[0].primitives[0]
  const get = (i: number) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], at = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), c = a.count * ({ SCALAR: 1, VEC2: 2, VEC3: 3 } as Record<string, number>)[a.type], buf = bin.buffer.slice(at, at + c * (a.componentType === 5123 ? 2 : 4)); return a.componentType === 5126 ? new Float32Array(buf) : a.componentType === 5125 ? new Uint32Array(buf) : new Uint16Array(buf) }
  return { p: Float64Array.from(get(prim.attributes.POSITION)), t: get(prim.indices) }
}
function fit(p: Float64Array) {
  let low = Infinity; for (let i = 1; i < p.length; i += 3) low = Math.min(low, p[i]!)
  // The tyres stand on the ground: middle of their contact, front and rear.
  const z: number[][] = [[], []]; for (let i = 0; i < p.length; i += 3) if (p[i + 1]! < low + 0.012 && Math.abs(p[i]!) > 0.27) z[p[i + 2]! > 0 ? 0 : 1]!.push(p[i + 2]!)
  const [front = 0, rear = 0] = z.map((l) => { const s = l.sort((a, b) => a - b); return ((s[Math.floor(s.length * 0.02)] ?? 0) + (s[Math.floor(s.length * 0.98)] ?? 0)) / 2 })
  let roof = -Infinity, half = 0, mid = 0, c = 0
  for (let i = 0; i < p.length; i += 3) { if (Math.abs(p[i]) < 0.03 && p[i + 2] > -0.2 && p[i + 2] < 0.2) roof = Math.max(roof, p[i + 1]); if (p[i + 1] < low + 0.12) { half = Math.max(half, Math.abs(p[i])); mid += p[i]; c++ } }
  return { low, front, rear, sx: SIZE.half / half, sy: SIZE.roof / (roof - low), sz: SIZE.wheelbase / (front - rear), cx: mid / c * 0 }
}
export const heightOf = smoothTable(HEIGHTS)
let kept: ReturnType<typeof load> | undefined
function load() {
  const { p, t } = read(), k = fit(p), n = p.length / 3, m = (k.front + k.rear) / 2, along = smoothTable(LENGTHS), up = heightOf
  for (let i = 0; i < p.length; i += 3) { p[i] = (p[i] - k.cx) * k.sx; p[i + 1] = up((p[i + 1] - k.low) * k.sy); p[i + 2] = along((p[i + 2] - m) * k.sz) }
  const mesh: Mesh = { p: p as unknown as number[], n: [], t: t as unknown as number[] }, cast = tree([mesh]), T = t.length / 3
  // Boxes over the triangles for the nearest point.
  const ord = new Uint32Array(T).map((_, i) => i), cen = (i: number, x: number) => p[t[i * 3] * 3 + x] + p[t[i * 3 + 1] * 3 + x] + p[t[i * 3 + 2] * 3 + x], B: number[] = [], K: number[] = []
  const node = (a: number, b: number): number => {
    const id = K.length / 2, l = [Infinity, Infinity, Infinity], h = [-Infinity, -Infinity, -Infinity]
    for (let i = a; i < b; i++) for (let v = 0; v < 3; v++) for (let x = 0; x < 3; x++) { const q = p[t[ord[i] * 3 + v] * 3 + x]; if (q < l[x]) l[x] = q; if (q > h[x]) h[x] = q }
    B.push(...l, ...h); K.push(a, b - a); if (b - a <= 6) return id
    const x = [0, 1, 2].reduce((s, y) => h[y] - l[y] > h[s] - l[s] ? y : s, 0), part = ord.slice(a, b).sort((i, j) => cen(i, x) - cen(j, x)); ord.set(part, a)
    const c = (a + b) >> 1; node(a, c); const r = node(c, b); K[id * 2] = r; K[id * 2 + 1] = 0; return id
  }
  node(0, T)
  return { p, t, cast, ord, B: new Float64Array(B), K: new Int32Array(K), scale: k, count: n }
}
const get = () => kept ??= load()
const dotp = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], from = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
function onTriangle(q: V, a: V, b: V, c: V): V {
  const ab = from(b, a), ac = from(c, a), ap = from(q, a), d1 = dotp(ab, ap), d2 = dotp(ac, ap); if (d1 <= 0 && d2 <= 0) return a
  const bp = from(q, b), d3 = dotp(ab, bp), d4 = dotp(ac, bp); if (d3 >= 0 && d4 <= d3) return b
  const go = (o: V, d: V, k: number): V => [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k], vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return go(a, ab, d1 / (d1 - d3))
  const cp = from(q, c), d5 = dotp(ab, cp), d6 = dotp(ac, cp); if (d6 >= 0 && d5 <= d6) return c
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return go(a, ac, d2 / (d2 - d6))
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return go(b, from(c, b), (d4 - d3) / (d4 - d3 + d5 - d6))
  const k = 1 / (va + vb + vc); return go(go(a, ab, vb * k), ac, vc * k)
}
/** Nearest point of the template. `facing`: only surfaces that look roughly the same way, so that a thin panel does not catch its own back. */
export function nearest(q: V, reach = 0.2, facing?: V): Near | null {
  const s = get(), { p, t, B, K } = s, st = [0], at = (i: number): V => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]; let best = reach * reach, r: Near | null = null
  const gap = (i: number) => { let d = 0; for (let x = 0; x < 3; x++) { const e = Math.max(B[i * 6 + x] - q[x], 0, q[x] - B[i * 6 + 3 + x]); d += e * e } return d }
  while (st.length) {
    const i = st.pop()!; if (gap(i) >= best) continue
    if (!K[i * 2 + 1]) { const l = i + 1, h = K[i * 2]; if (gap(l) < gap(h)) st.push(h, l); else st.push(l, h); continue }
    for (let k = K[i * 2]; k < K[i * 2] + K[i * 2 + 1]; k++) {
      const o = s.ord[k], a = at(t[o * 3]), b = at(t[o * 3 + 1]), c = at(t[o * 3 + 2]), u = from(b, a), v = from(c, a), n: V = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1
      if (facing && dotp(n, facing) / l < 0.2) continue
      const w = onTriangle(q, a, b, c), d = from(w, q), e = dotp(d, d); if (e < best) { best = e; r = { at: w, normal: [n[0] / l, n[1] / l, n[2] / l], far: Math.sqrt(e), triangle: o } }
    }
  }
  return r
}
/** First hit of a ray, null when it passes. hit([3, 0.6, 0.2], [-1, 0, 0]) = the side at that height and place. */
export function hit(o: V, d: V, far = 10): V | null { const t = get().cast(o[0], o[1], o[2], d[0], d[1], d[2], far, false); return t < 0 ? null : [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t] }
/** Mean of the left and the right side at a point of the left one (+x). The two sides differ by some millimetres. */
export function evened(q: V, reach = 0.05, facing?: V): V | null {
  const a = nearest(q, reach, facing), b = nearest([-q[0], q[1], q[2]], reach, facing && [-facing[0], facing[1], facing[2]]); if (!a || !b) return (a ?? null)?.at ?? (b ? [-b.at[0], b.at[1], b.at[2]] : null)
  return [(a.at[0] - b.at[0]) / 2, (a.at[1] + b.at[1]) / 2, (a.at[2] + b.at[2]) / 2]
}
/** Pulls points of a cage or line onto the template by `k` (0..1). Points without a surface in reach stay. */
export const snap = (l: readonly V[], reach = 0.04, k = 1): V[] => l.map((q) => { const w = evened(q, reach); return w ? [q[0] + (w[0] - q[0]) * k, q[1] + (w[1] - q[1]) * k, q[2] + (w[2] - q[2]) * k] : q })
export type Side = 'left' | 'top' | 'front' | 'rear' | 'under'
const WAY: Record<Side, V> = { left: [-1, 0, 0], top: [0, -1, 0], front: [0, 0, -1], rear: [0, 0, 1], under: [0, 1, 0] }
/** Drops a point straight onto the template, seen from a side: only the depth changes (x from the left, y from the top, z from front or rear). Mean of both car halves. `before`: starts that far before the point instead of outside the car, to pass a wing or a mirror. */
export function drop(q: V, side: Side, before = 6): V | null {
  const d = WAY[side], o: V = [q[0] - d[0] * before, q[1] - d[1] * before, q[2] - d[2] * before], a = hit(o, d, 2 * before), b = hit([-o[0], o[1], o[2]], [-d[0], d[1], d[2]], 2 * before); if (!a || !b) return a ?? (b && [-b[0], b[1], b[2]])
  const x = [0, 1, 2].findIndex((i) => d[i]), u = a[x], v = x ? b[x] : -b[0], near = Math.abs(u - v) < 0.03 ? (u + v) / 2 : u; return q.map((c, i) => i === x ? near : c) as unknown as V
}
/** Takes the waves out of a line and keeps its ends, its length and every bend sharper than `corner` degrees. `by` = how far apart (metres) points still pull at each other. */
export function calm(l: readonly V[], by = 0.06, corner = 20): V[] {
  const ang = (i: number) => { const a = from(l[i], l[i - 1]), b = from(l[i + 1], l[i]); return Math.acos(Math.max(-1, Math.min(1, dotp(a, b) / (Math.hypot(...a) * Math.hypot(...b) || 1)))) * 180 / Math.PI }
  const stop = l.map((_, i) => i === 0 || i === l.length - 1 || ang(i) > corner), at = l.map((_, i) => lengthOf(l.slice(0, i + 1)))
  return l.map((q, i) => {
    if (stop[i]) return q; let a = i, b = i; while (!stop[a]) a--; while (!stop[b]) b++
    // A parabola fitted to the neighbours, near ones count more: unlike a mean it does not cut the inside of a bend.
    const S = [0, 0, 0, 0, 0], Q = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let c = 0
    for (let j = a; j <= b; j++) { const u = (at[j] - at[i]) / by, k = Math.exp(-u * u); if (Math.abs(u) > 2.5) continue; c++; for (let e = 0; e < 5; e++) S[e] += k * u ** e; for (let e = 0; e < 3; e++) for (let x = 0; x < 3; x++) Q[e][x] += k * u ** e * l[j][x] }
    const [p, o, n, g, h] = S, A = n * h - g * g, B = n * g - o * h, C = o * g - n * n, det = p * A + o * B + n * C; if (c < 4 || Math.abs(det) < 1e-7) return q
    return [0, 1, 2].map((x) => (A * Q[0][x] + B * Q[1][x] + C * Q[2][x]) / det) as unknown as V
  })
}
/** The usual way to a good row: `n` even points along a rough line, pulled onto the template, calmed, pulled again. Corners of the rough line are kept when `n` is a list of places 0..1. */
export function trace(l: readonly V[], n: number | readonly number[], o: { reach?: number; by?: number; from?: Side } = {}): V[] {
  const t = typeof n === 'number' ? Array.from({ length: n }, (_, i) => i / (n - 1)) : n, pull = (r: V[]) => o.from ? r.map((q) => drop(q, o.from!) ?? q) : snap(r, o.reach ?? 0.05)
  let r = pull(t.map((k) => along(l, k))); for (let i = 0; i < 3; i++) r = pull(calm(r, o.by ?? 0.06)); return calm(r, (o.by ?? 0.06) * 0.6)
}
/** `subdivide` pulls a surface inwards from its cage. This moves the cage points until the finished surface passes through the places where they stand now. For cages whose points lie on the template. */
export function settle(c: Cage, rounds = 4): Cage {
  const creases = c.creases?.map(([a, b, k]) => [a, b, Math.min(k, 3)] as [number, number, number]) // up to 3 no vertex is doubled, so the first vertices of the surface are the cage points in their order
  let points = c.points; for (let r = 0; r < rounds; r++) { const m = subdivide({ ...c, points, creases }, 3); points = points.map((q, i) => [0, 1, 2].map((x) => q[x] + c.points[i][x] - m.p[i * 3 + x]) as unknown as V) } return { ...c, points }
}
/** The cut with a plane, as separate segments: section('z', 0.4) = the cross section 40 cm before the middle. */
export function section(axis: 'x' | 'y' | 'z', v: number): [V, V][] {
  const { p, t } = get(), x = 'xyz'.indexOf(axis), out: [V, V][] = []
  for (let i = 0; i < t.length; i += 3) { const c: V[] = []; for (let e = 0; e < 3; e++) { const a = t[i + e] * 3, b = t[i + (e + 1) % 3] * 3, da = p[a + x] - v, db = p[b + x] - v; if (da < 0 !== db < 0) { const k = da / (da - db); c.push([p[a] + (p[b] - p[a]) * k, p[a + 1] + (p[b + 1] - p[a + 1]) * k, p[a + 2] + (p[b + 2] - p[a + 2]) * k]) } } if (c.length === 2) out.push([c[0], c[1]]) }
  return out
}
/** How far a mesh of ours lies from the template, in millimetres: middle, 95 % and worst, with the worst places. */
export function compare(m: Mesh, reach = 0.1) {
  const l: { mm: number; at: V }[] = []; for (let i = 0; i < m.p.length; i += 3) { const q: V = [m.p[i], m.p[i + 1], m.p[i + 2]], n = nearest(q, reach); l.push({ mm: n ? n.far * 1000 : reach * 1000, at: q }) }
  l.sort((a, b) => a.mm - b.mm); return { points: l.length, middle: l[l.length >> 1]?.mm, most: l[Math.floor(l.length * 0.95)]?.mm, worst: l.slice(-8).reverse() }
}
/** Signed distance of points [x, y, z, x, y, z, ...] to the template in metres: more than 0 = outside of it. Without a surface in reach: `reach`. */
export function offsets(p: ArrayLike<number>, reach = 0.05): Float32Array {
  const r = new Float32Array(p.length / 3); for (let i = 0; i < r.length; i++) { const q: V = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], n = nearest(q, reach); r[i] = n ? n.far * (dotp(from(q, n.at), n.normal) < 0 ? -1 : 1) : reach } return r
}
/** Exact picture without a browser. `to` gives the place in the picture and how near a point is to the eye (more = nearer). `grey` 0 = nothing there. */
export function raster(to: (x: number, y: number, z: number) => V, W: number, H: number) {
  const { p, t } = get(), near = new Float32Array(W * H).fill(-1e9), grey = new Uint8Array(W * H), q = new Float64Array(p.length)
  for (let i = 0; i < p.length; i += 3) { const s = to(p[i], p[i + 1], p[i + 2]); q[i] = s[0] - 0.5; q[i + 1] = s[1] - 0.5; q[i + 2] = s[2] }
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3, ux = q[b] - q[a], uy = q[b + 1] - q[a + 1], vx = q[c] - q[a], vy = q[c + 1] - q[a + 1], d = ux * vy - uy * vx; if (Math.abs(d) < 1e-12) continue
    const x1 = Math.min(W - 1, Math.floor(Math.max(q[a], q[b], q[c]))), y1 = Math.min(H - 1, Math.floor(Math.max(q[a + 1], q[b + 1], q[c + 1])))
    for (let y = Math.max(0, Math.ceil(Math.min(q[a + 1], q[b + 1], q[c + 1]))); y <= y1; y++) for (let x = Math.max(0, Math.ceil(Math.min(q[a], q[b], q[c]))); x <= x1; x++) { const k = ((x - q[a]) * vy - (y - q[a + 1]) * vx) / d, l = (ux * (y - q[a + 1]) - uy * (x - q[a])) / d; if (k < -1e-6 || l < -1e-6 || k + l > 1.000001) continue; const n = q[a + 2] + (q[b + 2] - q[a + 2]) * k + (q[c + 2] - q[a + 2]) * l, o = y * W + x; if (n > near[o]) near[o] = n }
  }
  const m = Math.abs(to(1, 0, 0)[0] - to(0, 0, 0)[0]) + Math.abs(to(0, 0, 1)[0] - to(0, 0, 0)[0]) // pixels per metre
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * W + x; if (near[o] < -1e8) continue; const g = (a: number, b: number) => near[a] < -1e8 || near[b] < -1e8 ? 0 : (near[b] - near[a]) * m / 2, dx = x && x < W - 1 ? g(o - 1, o + 1) : 0, dy = y && y < H - 1 ? g(o - W, o + W) : 0, l = Math.hypot(dx, dy, 1); grey[o] = 40 + 200 * Math.max(0, (0.35 * -dx + 0.6 * dy + 0.7) / l) }
  return { near, grey }
}
/** The whole template as a mesh in metres (normals are empty). For overlays and for cutting out a piece to look at. */
export const whole = (): Mesh => { const s = get(); return { p: Array.from(s.p), n: [], t: Array.from(s.t) } }
export const fitted = () => get().scale
