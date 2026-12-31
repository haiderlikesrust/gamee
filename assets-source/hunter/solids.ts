/**
 * Gloves and boots of the hunter as solids, turned into skins once.   node_modules/.bin/tsx assets-source/hunter/solids.ts <folder>
 * Glove: a right hand at rest as in games/engine-real/hands.ts, wrist at the origin, fingers along +Z, back up, thumb at +X. The fingers are the same, so grasp() of that file fits them.
 * Boot: x to his left, y up, z forward, origin on the ground under the ankle.
 */
import { writeFileSync } from 'node:fs'
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a: number, b: number, t: number) => a + (b - a) * t, smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t) }
type V3 = [number, number, number]
const soft = (a: number, b: number, k: number) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25 }
const ball = (x: number, y: number, z: number, c: V3, r: V3) => { const u = (x - c[0]) / r[0], v = (y - c[1]) / r[1], w = (z - c[2]) / r[2], l = Math.hypot(u, v, w); return (l - 1) * Math.min(r[0], r[1], r[2]) * (l > 1 ? 1 : 0.9) }
const bump = (d: number, w: number) => { const t = d / w; return t * t < 1 ? (1 - t * t) ** 2 : 0 }
const hash = (x: number, y: number, z: number) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
const noise = (x: number, y: number, z: number) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = smooth(x - i), v = smooth(y - j), w = smooth(z - k), h = (a: number, b: number, c: number) => hash(i + a, j + b, k + c); return lerp(lerp(lerp(h(0, 0, 0), h(1, 0, 0), u), lerp(h(0, 1, 0), h(1, 1, 0), u), v), lerp(lerp(h(0, 0, 1), h(1, 0, 1), u), lerp(h(0, 1, 1), h(1, 1, 1), u), v), w) }
const table = (t: readonly (readonly number[])[], x: number, c = 1) => { if (x <= t[0]![0]!) return t[0]![c]!; for (let i = 1; i < t.length; i++) if (x < t[i]![0]!) { const a = t[i - 1]!, b = t[i]!; return lerp(a[c]!, b[c]!, smooth((x - a[0]!) / (b[0]! - a[0]!)) * 0.5 + 0.5 * ((x - a[0]!) / (b[0]! - a[0]!))) } return t.at(-1)![c]! }

/** A solid as a mesh: one point per cell on the surface, pulled exactly onto it. */
function skin(f: (x: number, y: number, z: number) => number, lo: V3, hi: V3, h: number, rounds = 4) {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i]! - lo[i]!) / h) + 1), [nx, ny, nz] = n as V3, D = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => (k * ny + j) * nx + i, e = 0.0005, pos: number[] = [], nor: number[] = [], idx: number[] = []
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) D[at(i, j, k)] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h)
  const id = new Int32Array(D.length).fill(-1), corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1]
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = at(i, j, k); let m = 0; for (let c = 0; c < 8; c++) if (D[o + corner[c]!]! < 0) m |= 1 << c; if (m === 0 || m === 255) continue
    let px = 0, py = 0, pz = 0, cnt = 0
    for (let a = 0; a < 8; a++) for (const ax of [1, 2, 4]) { if (a & ax) continue; const b = a | ax, u = D[o + corner[a]!]!, v = D[o + corner[b]!]!; if (u < 0 === v < 0) continue; const t = u / (u - v); px += (a & 1) + (ax === 1 ? t : 0); py += ((a >> 1) & 1) + (ax === 2 ? t : 0); pz += (a >> 2) + (ax === 4 ? t : 0); cnt++ }
    let x = lo[0] + (i + px / cnt) * h, y = lo[1] + (j + py / cnt) * h, z = lo[2] + (k + pz / cnt) * h, gx = 0, gy = 0, gz = 0
    for (let r = 0; r < rounds; r++) { const d = f(x, y, z); gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e); const l = Math.hypot(gx, gy, gz) || 1, g = Math.max(0.4, l / (2 * e)); gx /= l; gy /= l; gz /= l; if (r < rounds - 1) { const q = clamp(d / g, -h * 0.6, h * 0.6) * 0.85; x -= gx * q; y -= gy * q; z -= gz * q } }
    id[o] = pos.length / 3; pos.push(x, y, z); nor.push(gx, gy, gz)
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c) }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const o = at(i, j, k), v = D[o]! < 0; if (v !== D[o + 1]! < 0) quad(id[o]!, id[o - nx]!, id[o - nx - nx * ny]!, id[o - nx * ny]!, !v); if (v !== D[o + nx]! < 0) quad(id[o]!, id[o - nx * ny]!, id[o - nx * ny - 1]!, id[o - 1]!, !v); if (v !== D[o + nx * ny]! < 0) quad(id[o]!, id[o - 1]!, id[o - 1 - nx]!, id[o - nx]!, !v) }
  return { pos, nor, idx }
}

// ---- Glove ----
interface Digit { at: V3; dir: V3; up: V3; len: V3; r: readonly [number, number, number, number] }
const fan = (a: number, down = 0.06): V3 => [Math.sin(a) * Math.cos(down), -Math.sin(down), Math.cos(a) * Math.cos(down)], FAN = [0, 0.17, 0.045, -0.1, -0.26]
const DIGITS: readonly Digit[] = [
  { at: [0.0235, -0.0105, 0.02], dir: [0.6, -0.27, 0.75], up: [0.5, 0.85, 0], len: [0.045, 0.033, 0.025], r: [0.0165, 0.0136, 0.0119, 0.0104] },
  { at: [0.0292, 0.0015, 0.0915], dir: fan(FAN[1]!), up: [0, 1, 0], len: [0.0455, 0.0275, 0.0215], r: [0.0118, 0.0111, 0.0103, 0.0091] },
  { at: [0.0088, 0.0038, 0.0965], dir: fan(FAN[2]!), up: [0, 1, 0], len: [0.0505, 0.0315, 0.0225], r: [0.0121, 0.0113, 0.0105, 0.0093] },
  { at: [-0.0118, 0.0024, 0.0925], dir: fan(FAN[3]!), up: [0, 1, 0], len: [0.047, 0.0295, 0.0225], r: [0.0117, 0.0109, 0.0101, 0.009] },
  { at: [-0.0312, -0.0014, 0.0835], dir: fan(FAN[4]!), up: [0, 1, 0], len: [0.0375, 0.0215, 0.0205], r: [0.0107, 0.0099, 0.0091, 0.0082] },
]
const norm = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l] }, dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const CH = DIGITS.map((d) => { const z = norm(d.dir), k = dot(d.up, z), y = norm([d.up[0] - z[0] * k, d.up[1] - z[1] * k, d.up[2] - z[2] * k]); return { ...d, z, y, x: cross(y, z) } })
let digit = 0, along = 0, back = 0, side = 0, gap = 0
function glove(x: number, y: number, z: number) {
  const t = clamp((z + 0.005) / 0.1), g = 0.0012, hx = (z < 0 ? lerp(0.0295, 0.0315, clamp(z / -0.06)) : lerp(0.0295, 0.0435, smooth(t * 1.25))) + g, hy = (z < 0 ? lerp(0.0212, 0.0262, clamp(z / -0.06)) : lerp(0.0215, 0.0135, smooth(t))) + g, cy = lerp(-0.002, -0.0005, t), r = hy * 0.92
  let qx = Math.abs(x + 0.002 * t) - hx + r, qy = Math.abs(y - cy) - hy + r, palm = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
  const end = z - (0.0985 - Math.abs(x - 0.008) * 0.17 - (x < 0 ? -x * 0.16 : 0)); qx = palm + 0.009; qy = end + 0.009; palm = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.009
  palm = soft(palm, ball(x, y, z, [0.021, -0.0125, 0.04], [0.0165, 0.0135, 0.031]), 0.012); palm = soft(palm, ball(x, y, z, [-0.024, -0.0115, 0.036], [0.0145, 0.0125, 0.032]), 0.012); palm = soft(palm, ball(x, y, z, [-0.004, -0.0095, 0.086], [0.034, 0.0085, 0.013]), 0.01)
  // Knuckles under the leather.
  for (let i = 1; i < 5; i++) { const o = CH[i]!.at; palm = soft(palm, ball(x, y, z, [o[0], o[1] + 0.0065, o[2] - 0.004], [0.0085, 0.0072, 0.0115]), 0.007) }
  let best = 9, second = 9, id = 0, al = 0, bk = 0, sd = 0
  for (let i = 0; i < 5; i++) {
    const c = CH[i]!, o = c.at, d: V3 = [x - o[0], y - o[1], z - o[2]], u = dot(d, c.z), L = c.len[0] + c.len[1] + c.len[2], s = clamp(u, 0, L), e: V3 = [d[0] - c.z[0] * s, d[1] - c.z[1] * s, d[2] - c.z[2] * s], l = Math.hypot(...e); if (l > best + 0.03) continue
    const j1 = c.len[0], j2 = j1 + c.len[1], j = s < j1 ? 0 : s < j2 ? 1 : 2, a = j === 0 ? 0 : j === 1 ? j1 : j2, f = (s - a) / c.len[j]!, up = l > 1e-6 ? dot(e, c.y) / l : 0, w = l > 1e-6 ? dot(e, c.x) / l : 0; let rad = lerp(c.r[j]!, c.r[j + 1]!, f) + 0.0004
    rad += 0.0007 * (bump(s - j1, 0.011) + bump(s - j2, 0.009)) - 0.0005 * bump(s - j1 * 0.55, 0.014) + (up < 0 ? 0.0009 * bump(s - (j2 + c.len[2] * 0.6), 0.012) * -up : 0)
    if (i) rad -= smooth((u - L + 0.014) / 0.022) * (0.0032 * Math.max(0, up) + 0.0012 * Math.abs(w))
    // Creases on the back of the joints and on the palm side, and a raised seam along the sides.
    if (up > 0) rad += up * 0.0007 * (Math.sin((s - j1) * 1500) * bump(s - j1, 0.0095) + Math.sin((s - j2) * 1700) * bump(s - j2, 0.0075)); else rad += up * 0.0012 * (bump(s - j1, 0.003) + bump(s - j2, 0.0028) + (i ? bump(s - 0.012, 0.003) : 0))
    rad += 0.0006 * (Math.abs(w) > 0.6 ? bump(up - 0.1, 0.11) : 0)
    const q = l - rad; if (q < best) { second = best; best = q; id = i; al = u; bk = up; sd = w } else if (q < second) second = q
  }
  digit = id; along = al; back = bk; side = sd; gap = second; let d = soft(best, palm, id === 0 ? 0.013 : 0.0075)
  // Three darts on the back, loose folds where the leather bunches at the wrist, a rolled edge.
  if (y > 0 && z > 0.016 && z < 0.085) for (const [k, p] of [[0.02, 0.10], [0.0, 0.0], [-0.021, -0.12]] as const) d -= 0.0011 * bump(x - k - (z - 0.05) * p * 2, 0.0019) * smooth((z - 0.016) / 0.012) * smooth((0.085 - z) / 0.012)
  const w = z < 0.03 ? smooth((0.03 - z) / 0.03) : 0; if (w) d -= w * (0.0026 * Math.sin(z * 330 + 2.2 * Math.sin(Math.atan2(y, x) * 1 + z * 40) + noise(x * 60, y * 60, z * 60) * 4) * (0.5 + noise(x * 40 + 7, y * 40, z * 40)) + 0.001); if (z < -0.05) d -= 0.0014 * bump(z + 0.056, 0.004)
  return d - 0.0011 * (noise(x * 70, y * 70, z * 70) - 0.5)
}
function hands() {
  const s = skin(glove, [-0.07, -0.06, -0.066], [0.09, 0.05, 0.2], 0.0028), n = s.pos.length / 3, bone: number[] = [], weight: number[] = [], shade: number[] = [], wear: number[] = []
  for (let i = 0; i < n; i++) {
    const x = s.pos[i * 3]!, y = s.pos[i * 3 + 1]!, z = s.pos[i * 3 + 2]!; glove(x, y, z); const f = digit, u = along, c = CH[f]!, j1 = c.len[0], j2 = j1 + c.len[1], on = u > (f ? 0.004 : 0.018), up = back, sd = side, near = gap
    // Bones: 0 hand, 1.. three a finger, 16 the forearm.
    const w = [0, 0, 0], a0 = f ? smooth((u + 0.0105) / 0.021) : smooth((u - 0.001) / 0.03), a1 = smooth((u - j1 + 0.0075) / 0.015), a2 = smooth((u - j2 + 0.006) / 0.012), fore = smooth((-0.002 - z) / 0.04); w[0] = a0 * (1 - a1); w[1] = a0 * a1 * (1 - a2); w[2] = a0 * a1 * a2
    if (z < 0.012) { bone.push(0, 16, 0, 0); weight.push(1 - fore, fore, 0, 0) } else { bone.push(0, 1 + f * 3, 2 + f * 3, 3 + f * 3); weight.push(1 - a0, w[0], w[1], w[2]) }
    const between = on && f && u < j2 + 0.012 ? sd * sd * (f === 1 && sd > 0 ? 0 : f === 4 && sd < 0 ? 0 : 0.5) : 0, web = Math.max(0, 1 - near / 0.006) * 0.3, joint = on ? Math.max(bump(u - j1, 0.005), bump(u - j2, 0.0045)) * 0.35 : 0
    shade.push(clamp((1 - Math.max(between, web)) * (1 - joint), 0.3, 1)); wear.push(clamp((on ? bump(up - 0.1, 0.16) * Math.abs(sd) : 0) + (y > 0.01 && z > 0.07 && z < 0.11 ? 0.55 : 0) + (up > 0.7 && on ? 0.3 : 0) + (z < -0.046 ? 0.6 : 0)))
  }
  return { ...s, bone, weight, shade, wear }
}

// ---- Boot ----
const W = [[-0.07, 0.004], [-0.064, 0.024], [-0.05, 0.034], [-0.02, 0.0375], [0.03, 0.038], [0.08, 0.044], [0.12, 0.0495], [0.155, 0.049], [0.185, 0.041], [0.205, 0.027], [0.214, 0.006]], TOP = [[-0.07, 0.07], [-0.02, 0.12], [0.03, 0.128], [0.065, 0.106], [0.1, 0.082], [0.14, 0.07], [0.175, 0.064], [0.2, 0.05], [0.214, 0.034]]
const mid = (z: number) => 0.004 * smooth(z / 0.1) - 0.007 * smooth((z - 0.11) / 0.1)
function outline(x: number, z: number, more: number) { const c = clamp(z, -0.0695, 0.2135), w = table(W, c) + more; return Math.max((Math.abs(x - mid(c)) - w) * 0.82, z - 0.214 - more, -0.07 - more - z) }
function boot(x: number, y: number, z: number) {
  const c = clamp(z, -0.07, 0.214), w = table(W, c), top = table(TOP, c), h = top - 0.012, k = clamp((y - 0.012) / h, 0, 1.3), dx = (x - mid(c)) / (w * (1 - 0.18 * k * k)), dy = Math.max(0, (y - (0.012 + h * 0.42)) / (h * 0.58))
  let d = ((Math.abs(dx) ** 2.5 + dy ** 2.5) ** (1 / 2.5) - 1) * Math.min(w, h * 0.6) * 0.9; d = Math.max(d, 0.014 - y, z - 0.213, -0.0695 - z)
  // The shaft, laced in front, with the give of old leather round the ankle.
  const u = clamp((y - 0.07) / 0.18), sz = lerp(-0.012, -0.004, u), rz = lerp(0.057, 0.0545, u), rx = lerp(0.0375, 0.0475, u), q = Math.hypot(x / rx, (z - sz) / rz), wave = 0.0028 * bump(y - 0.128, 0.04) * Math.sin(y * 260 + 2.4 * Math.sin(Math.atan2(x, z) * 1.5) + noise(x * 30, y * 30, z * 30) * 4)
  let s = (q - 1) * rx - wave; s = Math.max(s, y - 0.236, 0.05 - y); d = soft(d, s, 0.03)
  // Seams: cap over the toes, quarter, heel.
  d -= 0.0016 * smooth((z - 0.135 - 0.25 * x * x / 0.05) / 0.002) * smooth((0.075 - y) / 0.01); d -= 0.0014 * smooth((-0.022 - z - (y - 0.06) * 0.35) / 0.002) * smooth((0.098 - y) / 0.002)
  if (z > 0.02 && z < 0.12 && y > 0.05) d += 0.0022 * bump(Math.abs(x - mid(c)) - 0.0145, 0.004) * smooth((y - 0.06) / 0.02)
  d -= 0.0016 * bump(y - 0.229, 0.007) + 0.001 * (noise(x * 55, y * 55, z * 55) - 0.5)
  return d
}
function sole(x: number, y: number, z: number) {
  const heel = z < 0.018, arch = z > 0.018 && z < 0.052, rise = 0.011 * smooth((z - 0.15) / 0.065) ** 2, lo = arch ? 0.011 : rise; let d = Math.max(outline(x, z, 0.0045 - 0.001 * bump(y - 0.019, 0.002)), y - 0.0265, lo - y)
  // Deep tread, open at the edge.
  const e = Math.abs(x - mid(clamp(z, -0.07, 0.21))), t = heel ? z * 1.0 + 0.004 : z; const lug = Math.abs(((t / 0.0165) % 1 + 1) % 1 - 0.5) * 0.0165 - 0.0052; if (!arch && e > 0.012) d = Math.max(d, -Math.max(-lug - 0.001, y - rise - 0.0085, -(e - 0.012)) * 0.9)
  return d
}
/** Laces: a cord from hook to hook across the tongue, and a bow that hangs. */
function laces() {
  const P: V3[][] = [], on = (x: number, y: number): V3 => { let z = 0.12; for (let i = 0; i < 90 && boot(x, y, z) > 0.0014; i++) z -= 0.0018; return [x, y, z] }, rows = Array.from({ length: 7 }, (_, i) => 0.083 + i * 0.0205)
  for (let i = 0; i < rows.length - 1; i++) for (const s of [1, -1]) { const l: V3[] = []; for (let k = 0; k <= 8; k++) { const t = k / 8, p = on(s * lerp(-0.0165, 0.0165, t), lerp(rows[i]!, rows[i + 1]!, t)); p[2] += 0.0016 * Math.sin(t * Math.PI) * (s > 0 ? 1.6 : 0.8); l.push(p) } P.push(l) }
  for (const s of [1, -1]) { const a = on(0, rows[6]! - 0.004), l: V3[] = []; for (let k = 0; k <= 14; k++) { const t = k / 14, b = Math.sin(t * Math.PI); l.push([a[0] + s * (0.006 + 0.026 * b * (0.6 + 0.4 * t)), a[1] - 0.05 * b * (0.55 + 0.45 * t), a[2] + 0.005 + 0.006 * b]) } P.push(l); P.push([a, [s * 0.008, a[1] - 0.02, a[2] + 0.008], [s * 0.014, a[1] - 0.045, a[2] + 0.013], [s * 0.012, a[1] - 0.062, a[2] + 0.02]]) }
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], R = 0.0019, seg = 5
  for (const l of P) { const o = pos.length / 3; l.forEach((p, i) => { const t = norm([0, 1, 2].map((k) => l[Math.min(i + 1, l.length - 1)]![k]! - l[Math.max(i - 1, 0)]![k]!) as V3), a = norm(cross([0, 0.3, 1], t)), b = cross(t, a); for (let k = 0; k < seg; k++) { const w = (k / seg) * Math.PI * 2, n = [0, 1, 2].map((q) => a[q]! * Math.cos(w) + b[q]! * Math.sin(w)); pos.push(...n.map((v, q) => p[q]! + v * R)); nor.push(...n); if (i) { const A = o + (i - 1) * seg + k, B = o + (i - 1) * seg + ((k + 1) % seg); idx.push(A, B, A + seg, B, B + seg, A + seg) } } }) }
  const eyes: V3[] = rows.flatMap((y) => [on(0.0165, y), on(-0.0165, y)]); return { pos, nor, idx, eyes }
}
const round = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v), out = process.argv[2]!
const h = hands(), b = skin(boot, [-0.07, 0, -0.085], [0.07, 0.245, 0.225], 0.0044), s = skin(sole, [-0.065, -0.006, -0.085], [0.065, 0.034, 0.23], 0.0034), l = laces()
writeFileSync(out + '/solids.json', JSON.stringify({ digits: CH.map((c) => ({ at: c.at, x: c.x, y: c.y, z: c.z, len: c.len })), glove: h, boot: b, sole: s, laces: l }, round)); console.log('glove', h.pos.length / 3, 'boot', b.pos.length / 3, 'sole', s.pos.length / 3, 'laces', l.pos.length / 3)
