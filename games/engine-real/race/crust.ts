import * as THREE from 'three'
import { clamp, lerp, noise, smooth } from '../../engine/math'
import { bed, bedAt, hash, planes } from './beds'
import { bedding } from './strip'

// Rock that breaks out of the land: sea cliffs, ribs on the hills, steep gullies. The
// land says where its surface is and how steep, this puts the steps of the beds onto
// it, cuts them with two sets of joints and lays one skin over all of it, square by
// square. Where the ground is gentle the skin goes under the soil and ends.

const flat = (x: number, z: number) => bedding(x, 0, z)
/** Side of a square in metres. */
export const TILE = 42
export interface Ground {
  height(x: number, z: number): number
  /** 1 where rock may stand, 0 on the road and where something else stands. */ free(x: number, z: number, steep: number): number
  /** 1 at the foot of a slope beside the road, where the land cannot be lowered: the rock has to stand in front of it. */ foot(x: number, z: number): number
}
const at = (g: Ground, x: number, z: number) => { const a = g.height(x + 2.6, z) - g.height(x - 2.6, z), b = g.height(x, z + 2.6) - g.height(x, z - 2.6); return [a / 5.2, b / 5.2] as const }

/** How much of the ground is bare rock at a place, 0 to 1. Steep ground is, and on gentler slopes hard beds look out in ribs. */
export function bare(g: Ground, x: number, z: number, y = g.height(x, z), s = Math.hypot(...at(g, x, z))) {
  if (s < 0.34 || y < -7) return 0
  const v = y + flat(x, z), b = bed(bedAt(v)); const m = smooth((s * 0.95 + (b.hard - 0.5) * 0.5 + noise(x / 41, z / 41, 611) * 0.42 + noise(x / 13, z / 13, 612) * 0.16 - 0.72) / 0.2) * smooth((s - 0.34) / 0.2)
  // A steep face is rock from top to bottom. A soft bed in it falls back, but the skin goes on, or one would look through it into the hill.
  return Math.max(m, smooth((s - 0.6) / 0.22)) * g.free(x, z, s)
}

/** Land in steps: many low ones, or a few together as one high face. */
function steps(v: number, x: number, z: number) {
  const two = 9.5, q = v / two + 0.25 * noise(x / 60, z / 60, 621), i = Math.floor(q), f = q - i, wide = smooth(0.5 + 1.7 * noise(x / 33, z / 33 + i * 3.1, 622)); v = lerp(v, (i + smooth((f - 0.3) / 0.36)) * two - (q - v / two) * two, 0.62 * wide)
  const k = bedAt(v), b = bed(k), t = b.to - b.from, h = (v - b.from) / t, e = 0.5 - 0.34 * smooth(0.5 + noise(x / 19 + k, z / 19, 623)) ; return b.from + t * lerp(h, smooth((h - e * 0.6) / (1 - e)), t > 0.8 ? 0.8 : 0.45)
}

function relief(x: number, z: number, u: number, v: number, worn: number) {
  const k = bedAt(v), b = bed(k), t = b.to - b.from, w = 1.2 + t * (0.8 + 0.9 * hash(k, 1, 631)), w2 = w * (0.8 + 0.7 * hash(k, 2, 631)), X = (x * 0.94 + z * 0.34) / w + hash(k, 3, 631), Z = (z * 0.94 - x * 0.34) / w2 + hash(k, 4, 631), i = Math.floor(X), j = Math.floor(Z), e = Math.min(X - i, i + 1 - X) * w, e2 = Math.min(Z - j, j + 1 - Z) * w2, lie = Math.min(v - b.from, b.to - v)
  // Buttresses, and clefts that run through many beds.
  const lean = u + v * 0.25, cleft = Math.abs(noise(lean / 21, v / 95, 634)), big = noise(lean / 15, v / 34, 635) * 1.5 + noise(lean / 6, v / 14, 636) * 0.6 - 1.5 * Math.max(0, 1 - cleft / 0.09) * smooth(0.6 + 2 * noise(lean / 60, v / 60, 637))
  return big + (b.hard - 0.55) * 1.7 * worn + (hash(k, 5, 631) - 0.5) * 1.3 * worn + (hash(i * 31 + j, k, 632) - 0.52) * (0.4 + 1.5 * worn) * Math.min(1, 0.4 + t * 0.3) - 0.42 * Math.exp(-Math.min(e, e2) / 0.22) * worn - 0.3 * Math.exp(-lie / 0.2) * worn + planes(u / 3.2, v / 2.4, 633) * 0.95
}

export interface Skin { pos: number[]; idx: number[]; /** Openness, soil, hardness and place in the picture, 0 to 255. */ rock: number[]; /** How much of the ground is rock, for every corner. */ bare: number[] }
/** One square with its corner at x0, z0. Gives back control after every few rows, so that it can grow while the game runs. */
export function* crust(g: Ground, x0: number, z0: number, step: number): Generator<undefined, Skin | null> {
  const n = Math.round(TILE / step), s = TILE / n, W = n + 3, H = new Float32Array(W * W), T = new Float32Array(W * W), top = new Float32Array(W * W), M = new Float32Array(W * W), F = new Float32Array(W * W), D = new Uint8Array(W * W), Y0 = new Float32Array(W * W); let most = 0
  for (let j = 0, o = 0; j < W; j++) { for (let i = 0; i < W; i++, o++) { const x = x0 + (i - 1) * s, z = z0 + (j - 1) * s, y = g.height(x, z), [a, b] = at(g, x, z), m = bare(g, x, z, y, Math.hypot(a, b)); H[o] = y; M[o] = m; F[o] = flat(x, z); D[o] = Math.abs(a) > Math.abs(b) ? 1 : 0; most = Math.max(most, m); T[o] = m > 0 ? lerp(y, steps(y + F[o]!, x, z) - F[o]!, m) : y } if (j % 6 === 5) yield }
  if (most < 0.35) return null
  // The highest and the lowest land within a few metres. No rock stands above the one or lies below the other: at the edge of a cliff the steps would grow into teeth and hoops with the sky behind them.
  // Teeth narrower than a few steps count for nothing: they would stand on the terraces like thorns.
  { const p = Math.ceil(2.8 / s), r = Math.round(1.4 / s), e = p + r, E = W + 2 * e; let a: Float32Array = new Float32Array(E * E); for (let j = 0; j < E; j++) { for (let i = 0; i < E; i++) a[j * E + i] = i >= e && j >= e && i < e + W && j < e + W ? H[(j - e) * W + i - e]! : g.height(x0 + (i - e - 1) * s, z0 + (j - e - 1) * s); if (j % 12 === 11) yield }
    const most = (q: Float32Array, k: number, sign: number) => { for (const step of [1, E]) { const b = new Float32Array(E * E); for (let j = 0; j < E; j++) for (let i = 0; i < E; i++) { const o = j * E + i, c = step === 1 ? i : j; let v = -1e9; for (let d = Math.max(-k, -c), d1 = Math.min(k, E - 1 - c); d <= d1; d++) v = Math.max(v, q[o + d * step]! * sign); b[o] = v * sign } q = b } return q }
    const lo = most(a, p, -1); yield; if (r) a = most(a, r, -1); yield; const hi = most(a, p, 1); yield
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const o = j * W + i, q = (j + e) * E + i + e, u = hi[q]!, d = lo[q]!, may = 0.45 + Math.max(0, Math.min(u - H[o]!, H[o]! - d)); top[o] = u + 0.45 + 0.5 * noise((x0 + i * s) / 5, (z0 + j * s) / 5, 644); T[o] = Math.min(u + 0.3, Math.max(H[o]! - may, Math.min(H[o]! + may, T[o]!))) } yield }
  // Only the cells around the surface count. Every column has its own piece of height.
  let lo = 1e9, hi = -1e9; for (let o = 0; o < T.length; o++) if (M[o]! > 0) { lo = Math.min(lo, T[o]!); hi = Math.max(hi, T[o]!) } const y0 = Math.floor((lo - 4.4) / s) * s, ny = Math.min(400, Math.ceil((hi + 4.4 - y0) / s) + 1), f = new Float32Array(W * W * ny).fill(9)
  for (let j = 0; j < W; j++) { for (let i = 0; i < W; i++) {
    const o = j * W + i, l = j * W + Math.max(0, i - 1), r = j * W + Math.min(W - 1, i + 1), u = Math.max(0, j - 1) * W + i, d = Math.min(W - 1, j + 1) * W + i, a = Math.min(T[l]!, T[r]!, T[u]!, T[d]!, T[o]!) - 4, b = Math.max(T[l]!, T[r]!, T[u]!, T[d]!, T[o]!) + 4; Y0[o] = a; const m = M[o]!, near = Math.max(m, M[l]!, M[r]!, M[u]!, M[d]!)
    const L = 1 / Math.sqrt(1 + ((T[r]! - T[l]!) / (2 * s)) ** 2 + ((T[d]! - T[u]!) / (2 * s)) ** 2), x = x0 + (i - 1) * s, z = z0 + (j - 1) * s, U = D[o] ? z : x, worn = 0.35 + 0.65 * smooth(0.5 + 1.2 * noise(x / 23, z / 23, 641)), foot = m > 0.3 ? g.foot(x, z) : 0
    for (let k = 0; k < ny; k++) { const y = y0 + k * s, q = j * W * ny + i * ny + k; if (y < a) f[q] = -9; else if (y > b) f[q] = 9; else { let out = -1.1; if (near > 0.02 && Math.abs(y - T[o]!) * L < 4.6) { const q = relief(x, z, U, y + F[o]!, worn); out = m * ((q < -0.9 ? -0.9 - 1.1 * Math.tanh((-0.9 - q) / 1.1) : q) + 0.75) - (1 - m) * 1.1; if (y < 3.2) out -= m * 1.0 * smooth((y + 0.2) / 1.2) * smooth((3.2 - y) / 1.2); if (m > 0.5) out = Math.max(out, (H[o]! - 1.7 - T[o]!) * L); if (foot > 0 && out < 0.3) out = lerp(out, 0.3 + 0.12 * Math.tanh(out - 0.3), foot) } f[q] = Math.max((y - lerp(T[o]!, H[o]!, foot)) * L - out, y - top[o]!) } }
    // No caves: under a roof of rock the hollow opens only slowly. A deep one with a flat roof looks like a black hole in the hill.
    for (let k = ny - 2, q = j * W * ny + i * ny + k; k >= 0; k--, q--) { const roof = f[q + 1]!; if (roof < 1.2 && f[q]! > roof + s * 0.28) f[q] = roof + s * 0.28 }
  } if (j % 3 === 2) yield }
  const pos: number[] = [], idx: number[] = [], rock: number[] = [], bareAt: number[] = [], id = new Int32Array(f.length).fill(-1), A = W * ny, C = [0, ny, 1, ny + 1, A, A + ny, A + 1, A + ny + 1], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const, q = new Float32Array(8)
  for (let j = 0; j < W - 1; j++) { for (let i = 0; i < W - 1; i++) { const m = Math.max(M[j * W + i]!, M[j * W + i + 1]!, M[j * W + W + i]!, M[j * W + W + i + 1]!); if (m < 0.03) continue; for (let k = 0; k < ny - 1; k++) {
    const o = j * A + i * ny + k; let inside = 0; for (let e = 0; e < 8; e++) { q[e] = f[o + C[e]!]!; if (q[e]! < 0) inside++ } if (!inside || inside === 8) continue
    let x = 0, y = 0, z = 0, c = 0; for (const [a, b] of E) { const u = q[a]!, v = q[b]!; if (u < 0 === v < 0) continue; const t = u / (u - v); x += (a & 1) + ((b & 1) - (a & 1)) * t; y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; c++ }
    id[o] = pos.length / 3; const X = x0 + (i - 1 + x / c) * s, Y = y0 + (k + y / c) * s, Z = z0 + (j - 1 + z / c) * s, v = Y + flat(X, Z), b = bed(bedAt(v)); pos.push(X, Y, Z); bareAt.push(m)
    // A hollow is what lies behind the mean surface of the land.
    const deep = (H[j * W + i]! + 0.7 - Y) * 0.55 + (q[0]! + q[1]! + q[2]! + q[3]! + q[4]! + q[5]! + q[6]! + q[7]!) * -0.02; rock.push(255 * clamp(0.98 - 0.42 * clamp(deep / 2.2) - 0.3 * Math.exp(-Math.min(v - b.from, b.to - v) / 0.25) * clamp(0.6 - deep)), 0, 255 * b.hard, 128)
  } } if (j % 6 === 5) yield }
  const quad = (a: number, b: number, c: number, d: number, turn: boolean) => { const A1 = id[a]!, B = id[b]!, C1 = id[c]!, D1 = id[d]!; if (A1 < 0 || B < 0 || C1 < 0 || D1 < 0) return; if (Math.max(bareAt[A1]!, bareAt[B]!, bareAt[C1]!, bareAt[D1]!) < 0.05) return; if (turn) idx.push(A1, B, C1, A1, C1, D1); else idx.push(A1, C1, B, A1, D1, C1) }
  for (let j = 1; j < W - 1; j++) { if (j % 6 === 0) yield; for (let i = 1; i < W - 1; i++) for (let k = 1; k < ny - 1; k++) { const o = j * A + i * ny + k, a = f[o]! < 0; if (i < W - 2 && a !== f[o + ny]! < 0) quad(o - 1 - A, o - A, o, o - 1, a); if (a !== f[o + 1]! < 0) quad(o - ny - A, o - ny, o, o - A, a); if (j < W - 2 && a !== f[o + A]! < 0) quad(o - ny - 1, o - 1, o, o - ny, a) } }
  yield
  return idx.length ? { pos, idx, rock, bare: bareAt } : null
}
export function skinShape(k: Skin) {
  const n = k.pos.length / 3, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(k.pos, 3)); g.setAttribute('aRock', new THREE.BufferAttribute(Uint8Array.from(k.rock), 4, true)); g.setIndex(k.idx); g.computeVertexNormals()
  const N = g.getAttribute('normal').array, b = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) b[i * 4 + c] = Math.round(N[i * 3 + c]! * 127); g.setAttribute('normal', new THREE.BufferAttribute(b, 4, true)); g.computeBoundingSphere(); return g
}
