import * as THREE from 'three'
import { clamp, noise, smooth } from '../../engine/math'
import { bed, bedAt, hash, planes } from './beds'
import { bedding } from './strip'

// Rock that stands alone in the sea: stacks and the arch. Each is one body, given as
// the distance to its skin and worn like the cliffs: beds of the same pile stand out
// or fall back, joints cut them, large slabs are gone, the waves have eaten a notch.
// The skin is laid through a grid, so nothing hangs loose and nothing has a hole.

type Body = (x: number, y: number, z: number) => number
const flat = (x: number, z: number) => bedding(x, 0, z)
const bump = (y: number, a: number, b: number, soft: number) => smooth((y - a) / soft) * smooth((b - y) / soft)

/** Metres that the skin stands out at metre v of the pile and u along the outside. worn: 0 to 1, how much the beds differ here. */
function relief(u: number, v: number, seed: number, worn: number) {
  const k = bedAt(v), b = bed(k), t = b.to - b.from, w = 1.3 + t * (0.9 + 0.9 * hash(k, seed, 1)), at = u / w + hash(k, seed, 2) * 7, i = Math.floor(at), f = at - i, edge = Math.min(f, 1 - f) * w, lie = Math.min(v - b.from, b.to - v)
  return ((b.hard - 0.55) * 1.7 + (hash(k, seed, 3) - 0.5) * 1.5) * worn + (hash(i, k, seed + 4) - 0.55) * (0.35 + 0.8 * worn) - 0.45 * Math.exp(-edge / 0.25) * (0.3 + worn) - 0.4 * Math.exp(-lie / 0.22) * worn + planes(u / 3.1, v / 2.3, seed + 5) * 0.9
}

/** x, z: middle. r: about the radius at the water. high: metres over the sea. */
export function stack(x0: number, z0: number, r: number, high: number, seed: number): { body: Body; half: [number, number, number] } {
  const h = (k: number) => hash(seed, k, 201), turn = h(1) * 6.28, c = Math.cos(turn), s = Math.sin(turn), v0 = flat(x0, z0), slabs = [0, 1, 2].map((i) => { const a = (i + 0.7 * h(10 + i)) * 2.1; return { x: Math.cos(a), z: Math.sin(a), at: r * (0.36 + 0.3 * h(14 + i)), from: high * (0.3 + 0.42 * h(18 + i)), tip: (h(22 + i) - 0.5) * 0.7 } }), cracks = [0, 1, 2, 3].map((i) => ({ a: h(30 + i) * 6.28 - 3.14, w: 0.5 + 0.7 * h(34 + i), deep: 1.6 + 2.6 * h(38 + i) }))
  return { half: [r * 1.45 + 2, high + 4, r * 1.45 + 2], body: (X, y, Z) => {
    const x = X - x0, z = Z - z0, ex = x * c - z * s, ez = (x * s + z * c) / 1.22, a = Math.atan2(ez, ex), l = Math.hypot(ex, ez), ca = Math.cos(a), sa = Math.sin(a)
    // Every side leans in another way.
    const lean = 0.15 + 0.2 * (0.5 + 0.5 * noise(ca * 0.9 + 3, sa * 0.9, seed)), foot = r * (0.94 + 0.3 * noise(ca * 1.4 + 5, sa * 1.4, seed + 1)), R = Math.max(r * 0.3, foot - lean * Math.max(0, y - 1) * (1 - 0.25 * smooth(y / high))), top = y + flat(X, Z) - v0 - high * (0.93 + 0.12 * noise(x / 9, z / 9, seed + 2))
    let d = Math.max(l - R, top); for (const q of slabs) d = Math.max(d, Math.min(x * q.x + z * q.z - q.at, y - q.from - (x * q.z - z * q.x) * q.tip))
    if (d > 3.4 || d < -5.5) return d
    const u = a * r, v = y + flat(X, Z); let o = relief(u, v, seed, 0.25 + 0.75 * smooth(0.5 + 1.1 * noise(ca * 1.7, sa * 1.7 + v / 12, seed + 6))) + noise(ca * 2.2 + 9, sa * 2.2 + y / 13, seed + 7) * 1.5 - 1.7 * bump(y, 0.1, 3.1, 1.3)
    for (const q of cracks) { const e = Math.abs(Math.atan2(Math.sin(a - q.a - 0.012 * y), Math.cos(a - q.a - 0.012 * y))) * Math.max(4, l); if (e < q.w) o -= q.deep * (1 - e / q.w) }
    if (top > -2) o = Math.min(o, 0.5 + planes(x / 3, z / 3, seed + 8) * 1.4)
    return d - o
  } }
}

/** A wall of rock with a gate the sea has broken through. half, high: of the gate. */
export function arch(at: { x: number; z: number; yaw: number; half: number; high: number; deep: number }, seed: number): { body: Body; half: [number, number, number] } {
  const c = Math.cos(at.yaw), s = Math.sin(at.yaw), v0 = flat(at.x, at.z), out = at.half + 15.5
  return { half: [Math.abs(c) * (out + 3) + Math.abs(s) * (at.deep + 5), 48, Math.abs(s) * (out + 3) + Math.abs(c) * (at.deep + 5)], body: (X, y, Z) => {
    const x = X - at.x, z = Z - at.z, d1 = x * c - z * s, e = x * s + z * c, ad = Math.abs(d1), up = Math.max(0, y)
    const thick = at.deep * (1.02 - 0.0075 * up) + 1.6 * noise(d1 / 13, y / 17, seed + 1) + (e > 0 ? 0.9 : -0.6) * noise(d1 / 7, 3, seed + 2), end = out - (d1 > 0 ? 0.2 : 0.34) * up + 2.2 * noise(e / 6, y / 11 + (d1 > 0 ? 9 : 0), seed + 3), roof = y + (flat(X, Z) - v0) * 0.6 - (at.high + 14 + 3.6 * noise(d1 / 12, 2, seed + 4) - (d1 > at.half ? 0.3 * (d1 - at.half) : 0) + (d1 < -at.half ? 3 : 0))
    let body = Math.max(Math.abs(e) - thick, ad - end); body = Math.max(body, roof)
    // The gate is higher than wide and not the same on both sides.
    const m = d1 + 1.6 * noise(y / 9, 1, seed + 5), w = Math.abs(m) / (at.half + 0.6 + (m > 0 ? 0.1 : 0) * Math.max(0, 8 - y)), low = at.high + 2.4 + 1.3 * noise(d1 / 5, e / 9, seed + 6) - (w * 1.04) ** 2.5 * 12.5, gate = Math.min((1.02 - w) * at.half, low - y), d = Math.max(body, gate)
    if (d > 3.4 || d < -5.5) return d
    const v = y + flat(X, Z), u = d1 + e * 1.3; let o = relief(u, v, seed, 0.2 + 0.8 * smooth(0.45 + 1.2 * noise(u / 15, v / 11, seed + 7))) - 1.5 * bump(y, 0.1, 2.9, 1.2)
    if (roof > -2) o = Math.min(o, 0.5 + planes(x / 3, z / 3, seed + 8) * 1.4)
    // Into the gate the rock stands out less, or stones would hang in it.
    return Math.max(body - o, gate - Math.max(-1.2, Math.min(0.7, o * 0.55)))
  } }
}

/** Lays a skin around a body: one corner in every cell of the grid that the skin crosses. */
export function crag(b: { body: Body; half: [number, number, number] }, x0: number, z0: number, step: number, seed: number): THREE.BufferGeometry {
  const lo = -5, nx = Math.ceil((b.half[0] * 2) / step) + 2, ny = Math.ceil((b.half[1] - lo) / step) + 2, nz = Math.ceil((b.half[2] * 2) / step) + 2, X = x0 - b.half[0] - step, Y = lo, Z = z0 - b.half[2] - step, W = nx + 1, S = W * (ny + 1), f = new Float32Array(S * (nz + 1))
  // Far from the skin only every fourth place is asked.
  const big = 4, G = (i: number, j: number, k: number) => b.body(X + i * step, Y + j * step, Z + k * step)
  for (let k0 = 0; k0 <= nz; k0 += big) for (let j0 = 0; j0 <= ny; j0 += big) for (let i0 = 0; i0 <= nx; i0 += big) { const m = G(i0 + 1.5, j0 + 1.5, k0 + 1.5), near = Math.abs(m) < big * step * 1.1 + 4; for (let k = k0; k < Math.min(k0 + big, nz + 1); k++) for (let j = j0; j < Math.min(j0 + big, ny + 1); j++) for (let i = i0; i < Math.min(i0 + big, nx + 1); i++) f[k * S + j * W + i] = near ? G(i, j, k) : m }
  const pos: number[] = [], idx: number[] = [], id = new Int32Array(f.length).fill(-1), E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const, C = [0, 1, W, W + 1, S, S + 1, S + W, S + W + 1], q = new Float32Array(8)
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const o = k * S + j * W + i; let inside = 0; for (let e = 0; e < 8; e++) { q[e] = f[o + C[e]!]!; if (q[e]! < 0) inside++ } if (!inside || inside === 8) continue
    let x = 0, y = 0, z = 0, n = 0; for (const [a, c] of E) { const u = q[a]!, v = q[c]!; if (u < 0 === v < 0) continue; const t = u / (u - v); x += (a & 1) + ((c & 1) - (a & 1)) * t; y += ((a >> 1) & 1) + (((c >> 1) & 1) - ((a >> 1) & 1)) * t; z += (a >> 2) + ((c >> 2) - (a >> 2)) * t; n++ }
    id[o] = pos.length / 3; pos.push(X + (i + x / n) * step, Y + (j + y / n) * step, Z + (k + z / n) * step) }
  const quad = (a: number, b1: number, c: number, d: number, turn: boolean) => { const A = id[a]!, B = id[b1]!, D = id[c]!, F = id[d]!; if (A < 0 || B < 0 || D < 0 || F < 0) return; if (turn) idx.push(A, B, D, A, D, F); else idx.push(A, D, B, A, F, D) }
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const o = k * S + j * W + i, a = f[o]! < 0; if (a !== f[o + 1]! < 0) quad(o - W - S, o - S, o, o - W, a); if (a !== f[o + W]! < 0) quad(o - 1 - S, o - 1, o, o - S, a); if (a !== f[o + S]! < 0) quad(o - 1 - W, o - W, o, o - 1, a) }
  // Only what hangs together with the main body stays.
  const n = pos.length / 3, up = Int32Array.from({ length: n }, (_, i) => i), root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]!]!; return i }, many = new Int32Array(n); for (let t = 0; t < idx.length; t += 3) { const a = root(idx[t]!); up[root(idx[t + 1]!)] = a; up[root(idx[t + 2]!)] = a } let best = 0; for (let i = 0; i < n; i++) if (++many[root(i)]! > many[best]!) best = root(i)
  const keep: number[] = []; for (let t = 0; t < idx.length; t += 3) if (root(idx[t]!) === best) keep.push(idx[t]!, idx[t + 1]!, idx[t + 2]!)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(keep); g.computeVertexNormals()
  // Hollows see less of the sky: asked a little and a good way outside the skin.
  const N = g.getAttribute('normal'), a = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!, nx1 = N.getX(i), ny1 = N.getY(i) + 0.35, nz1 = N.getZ(i), e = (l: number) => clamp(b.body(x + nx1 * l, y + ny1 * l, z + nz1 * l) / l), v = y + flat(x, z), h = bed(bedAt(v)).hard; a[i * 4] = Math.round(255 * clamp(0.28 + 0.4 * e(1.1) + 0.4 * e(3.2))); a[i * 4 + 2] = Math.round(h * 255); a[i * 4 + 3] = Math.floor(hash(seed, Math.floor(v / 9), 9) * 255) }
  g.setAttribute('aRock', new THREE.BufferAttribute(a, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); g.computeBoundingSphere(); return g
}
