import * as THREE from 'three'
import { clamp, lerp, noise3, smooth, TAU, toColor, type ColorLike, type Vec3 } from '../engine/math'
import { finish, type Slices } from './later'
import { paint, type Field } from './gunparts'

// Gloved hands with sleeves. The glove is modelled as one smooth solid with
// separate fingers, turned into a skin once, and bent by bones. Fingers close
// around whatever they hold until they touch it.
// A right hand at rest: wrist at the origin, fingers along +Z, back up, thumb at +X. The left one is its mirror.

interface Digit { at: Vec3; dir: Vec3; up: Vec3; len: Vec3; r: readonly [number, number, number, number] }
const fan = (a: number, down = 0.06): Vec3 => [Math.sin(a) * Math.cos(down), -Math.sin(down), Math.cos(a) * Math.cos(down)]
const FAN = [0, 0.17, 0.045, -0.1, -0.26]
const DIGITS: readonly Digit[] = [
  { at: [0.0235, -0.0105, 0.02], dir: [0.6, -0.27, 0.75], up: [0.5, 0.85, 0], len: [0.0425, 0.03, 0.0215], r: [0.0162, 0.0128, 0.0115, 0.0096] },
  { at: [0.0292, 0.0015, 0.0915], dir: fan(FAN[1]!), up: [0, 1, 0], len: [0.0455, 0.0275, 0.0215], r: [0.0118, 0.0111, 0.0103, 0.0091] },
  { at: [0.0088, 0.0038, 0.0965], dir: fan(FAN[2]!), up: [0, 1, 0], len: [0.0505, 0.0315, 0.0225], r: [0.0121, 0.0113, 0.0105, 0.0093] },
  { at: [-0.0118, 0.0024, 0.0925], dir: fan(FAN[3]!), up: [0, 1, 0], len: [0.047, 0.0295, 0.0225], r: [0.0117, 0.0109, 0.0101, 0.009] },
  { at: [-0.0312, -0.0014, 0.0835], dir: fan(FAN[4]!), up: [0, 1, 0], len: [0.0375, 0.0215, 0.0205], r: [0.0107, 0.0099, 0.0091, 0.0082] },
]
/** Joint positions and directions of the fingers at rest. */
const CHAINS = DIGITS.map((d) => {
  const z = new THREE.Vector3(...d.dir).normalize(), y = new THREE.Vector3(...d.up).addScaledVector(z, -z.dot(new THREE.Vector3(...d.up))).normalize(), x = new THREE.Vector3().crossVectors(y, z), p = [new THREE.Vector3(...d.at)]
  for (const l of d.len) p.push(p.at(-1)!.clone().addScaledVector(z, l))
  return { p, z, y, x, r: d.r, len: d.len, turn: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)) }
})
export const FOREARM = 0.262, UPPER = 0.28

// ---- The glove as a solid ------------------------------------------------------

const soft = (a: number, b: number, k: number) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25 }
const ball = (x: number, y: number, z: number, c: Vec3, r: Vec3) => { const u = (x - c[0]) / r[0], v = (y - c[1]) / r[1], w = (z - c[2]) / r[2], l = Math.hypot(u, v, w); return (l - 1) * Math.min(r[0], r[1], r[2]) * (l > 1 ? 1 : 0.9) }
const bump = (d: number, w: number) => { const t = d / w; return t * t < 1 ? (1 - t * t) ** 2 : 0 }
/** Last finger found by solid(), and how far along it the point lies. */
let hitDigit = 0, hitAlong = 0, hitBack = 0, hitSide = 0, digitGap = 0, pad = 0
function solid(x: number, y: number, z: number, detail: boolean): number {
  // Palm and wrist: a flat section that widens toward the knuckles.
  const t = clamp((z + 0.005) / 0.1), hx = z < 0 ? lerp(0.0295, 0.0285, clamp(z / -0.05)) : lerp(0.0295, 0.0435, smooth(t * 1.25)), hy = z < 0 ? 0.0222 : lerp(0.0215, 0.0135, smooth(t)), cy = lerp(-0.002, -0.0005, t), r = hy * 0.92
  let qx = Math.abs(x + 0.002 * t) - hx + r, qy = Math.abs(y - cy) - hy + r
  let palm = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
  const slant = 0.0985 - Math.abs(x - 0.008) * 0.17 - (x < 0 ? -x * 0.16 : 0), end = z - slant
  qx = palm + 0.009; qy = end + 0.009
  palm = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.009
  palm = soft(palm, ball(x, y, z, [0.021, -0.0125, 0.04], [0.0165, 0.0135, 0.031]), 0.012)
  palm = soft(palm, ball(x, y, z, [-0.024, -0.0115, 0.036], [0.0145, 0.0125, 0.032]), 0.012)
  palm = soft(palm, ball(x, y, z, [-0.004, -0.0095, 0.086], [0.034, 0.0085, 0.013]), 0.01)
  let best = 9, second = 9, id = 0, along = 0, back = 0, side = 0
  for (let i = 0; i < 5; i++) {
    const c = CHAINS[i]!, o = c.p[0]!, dx = x - o.x, dy = y - o.y, dz = z - o.z, u = dx * c.z.x + dy * c.z.y + dz * c.z.z, L = c.len[0] + c.len[1] + c.len[2], s = clamp(u, 0, L)
    const ex = dx - c.z.x * s, ey = dy - c.z.y * s, ez = dz - c.z.z * s, l = Math.hypot(ex, ey, ez)
    if (l > best + 0.03) continue
    const j = s < c.len[0] ? 0 : s < c.len[0] + c.len[1] ? 1 : 2, a = j === 0 ? 0 : j === 1 ? c.len[0] : c.len[0] + c.len[1], f = (s - a) / c.len[j]!
    let rad = lerp(c.r[j]!, c.r[j + 1]!, f)
    const up = l > 1e-6 ? (ex * c.y.x + ey * c.y.y + ez * c.y.z) / l : 0, sd = l > 1e-6 ? (ex * c.x.x + ey * c.x.y + ez * c.x.z) / l : 0
    // Joints are thicker than the bones between them, pads bulge under the fingertips.
    const j1 = c.len[0], j2 = c.len[0] + c.len[1]
    rad += 0.0007 * (bump(s - j1, 0.011) + bump(s - j2, 0.009)) - 0.0005 * bump(s - j1 * 0.55, 0.014) + (up < 0 ? 0.0009 * bump(s - (j2 + c.len[2] * 0.6), 0.012) * -up : 0)
    // A fingertip is a wedge: the nail side slopes down, the pad stays full.
    rad -= smooth((u - L + 0.014) / 0.022) * (0.0032 * Math.max(0, up) + (i ? 0.0012 : 0.0004) * Math.abs(sd))
    if (detail) {
      const seam = Math.abs(sd) > 0.6 ? bump(up - 0.12, 0.09) : 0
      rad += 0.00042 * seam - (up < -0.1 ? 0.001 * (bump(s - j1, 0.0024) + bump(s - j2, 0.0022) + (i ? bump(s - 0.012, 0.0025) : 0)) * Math.min(1, -up * 1.6) : 0)
      if (up > 0.15) { const k = Math.min(1, (up - 0.15) * 2.5); rad += k * 0.00045 * (Math.sin((s - j1) * 1900) * bump(s - j1, 0.0085) + Math.sin((s - j2) * 2100) * bump(s - j2, 0.0065)) }
      // Leather caps on the fingertips, padded backs on the first bones.
      if (i && u > j2 + 0.0015) rad += 0.0005; if (i) rad -= 0.0006 * bump(u - j2 - 0.0008, 0.0016)
      if (i && up > 0.45 && s > 0.014 && s < j1 - 0.0095) rad += 0.0011 * smooth((up - 0.45) * 5) * smooth(Math.min(s - 0.014, j1 - 0.0095 - s) / 0.0016)
    }
    const d = l - rad
    if (d < best) { second = best; best = d; id = i; along = u; back = up; side = sd } else if (d < second) second = d
  }
  hitDigit = id; hitAlong = along; hitBack = back; hitSide = side; digitGap = second
  let d = soft(best, palm, id === 0 ? 0.013 : 0.0075)
  // Moulded guards over the knuckles.
  pad = 0
  if (y > 0.004 && z > 0.06 && z < 0.118) for (let i = 1; i < 5; i++) {
    const o = CHAINS[i]!.p[0]!, k = ball(x, y, z, [o.x, o.y + 0.0088, o.z - 0.003], [0.0093, 0.0068, 0.0135])
    if (k < d + 0.0012) { pad = 1; const g = detail ? 0.00035 * Math.sin((z - o.z) * 1500) : 0; d = soft(d, k + g, 0.0011) }
  }
  if (detail) {
    // Strap with its tab, seams across the back and the palm.
    if (z > -0.012 && z < 0.017) d -= 0.0016 * smooth(Math.min(z + 0.012, 0.017 - z) / 0.0014)
    if (y > 0.008 && z > -0.0095 && z < 0.0145 && x > -0.019 && x < 0.012) d -= 0.0014 * smooth(Math.min(z + 0.0095, 0.0145 - z, x + 0.019, 0.012 - x) / 0.0012)
    if (z > 0.017 && id !== 0) { if (y > 0) d += 0.0005 * bump(Math.abs(x - 0.002) - 0.021 - (z - 0.02) * 0.09, 0.0013); else d += 0.0006 * (bump(z - 0.058 - x * 0.35, 0.0016) + bump(z - 0.031 + x * 0.2, 0.0014)) }
    d -= 0.00035 * (noise3(x * 160, y * 160, z * 160, 3) - 0.5) + 0.0009 * (noise3(x * 45, y * 45, z * 45, 9) - 0.5)
  }
  return d
}

// ---- Skin ----------------------------------------------------------------------

export interface HandLook { glove?: ColorLike; palm?: ColorLike; guard?: ColorLike; sleeve?: 'camo' | 'cloth' | 'black'; sleeveColor?: ColorLike }
interface Skin { pos: number[]; nor: number[]; /** Metres to the seam that runs along, and to the one that runs across. */ seam: number[]; rest: number[]; restN: number[]; zone: number[]; shade: number[]; bone: number[]; weight: number[]; index: number[] }
/** Bones: 0 upper arm, 1 forearm, 2 hand, then three for each finger from the thumb on. */
const BONES = 18
let skin: Skin | null = null, timepiece: number[] = []

/** Turns the solid into a mesh: one point per grid cell on the surface, then pulled exactly onto it. */
function* glove(s: Skin): Slices<void> {
  const h = 0.00275, lo = [-0.07, -0.06, -0.062], n = [72, 42, 108] as const, [nx, ny, nz] = n, D = new Float32Array(nx * ny * nz).fill(1), at = (i: number, j: number, k: number) => (k * ny + j) * nx + i, S = 6, reach = h * S * 0.9 + 0.004
  for (let k = 0; k < nz; k += S) for (let j = 0; j < ny; j += S) for (let i = 0; i < nx; i += S) {
    if (!i && !(j % (S * 2))) yield
    const v = solid(lo[0]! + (i + S / 2) * h, lo[1]! + (j + S / 2) * h, lo[2]! + (k + S / 2) * h, false)
    if (Math.abs(v) > reach) { for (let c = k; c < Math.min(nz, k + S); c++) for (let b = j; b < Math.min(ny, j + S); b++) for (let a = i; a < Math.min(nx, i + S); a++) D[at(a, b, c)] = v; continue }
    for (let c = k; c < Math.min(nz, k + S); c++) for (let b = j; b < Math.min(ny, j + S); b++) for (let a = i; a < Math.min(nx, i + S); a++) D[at(a, b, c)] = solid(lo[0]! + a * h, lo[1]! + b * h, lo[2]! + c * h, false)
  }
  D.fill(1, 0, nx * ny * 2)
  const id = new Int32Array(nx * ny * nz).fill(-1), e = 0.0007, corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1]
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (!i && !(j % 14)) yield
    const o = at(i, j, k); let m = 0
    for (let c = 0; c < 8; c++) if (D[o + corner[c]!]! < 0) m |= 1 << c
    if (m === 0 || m === 255) continue
    let px = 0, py = 0, pz = 0, cnt = 0
    for (let a = 0; a < 8; a++) for (const ax of [1, 2, 4]) { if (a & ax) continue; const b = a | ax, u = D[o + corner[a]!]!, v = D[o + corner[b]!]!; if (u < 0 === v < 0) continue; const t = u / (u - v); px += (a & 1) + (ax === 1 ? t : 0); py += ((a >> 1) & 1) + (ax === 2 ? t : 0); pz += (a >> 2) + (ax === 4 ? t : 0); cnt++ }
    let x = lo[0]! + (i + px / cnt) * h, y = lo[1]! + (j + py / cnt) * h, z = lo[2]! + (k + pz / cnt) * h, gx = 0, gy = 0, gz = 0
    for (let r = 0; r < 3; r++) {
      const d = solid(x, y, z, true)
      gx = solid(x + e, y, z, true) - solid(x - e, y, z, true); gy = solid(x, y + e, z, true) - solid(x, y - e, z, true); gz = solid(x, y, z + e, true) - solid(x, y, z - e, true)
      const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l
      if (r < 2) { const q = clamp(d, -h, h) * 0.9; x -= gx * q; y -= gy * q; z -= gz * q }
    }
    id[o] = s.pos.length / 3
    // The end inside the sleeve gets thin, so that it stays in there when the wrist bends.
    const thin = 1 - 0.5 * smooth((-0.015 - z) / 0.026)
    s.pos.push(x * thin, (y + 0.001) * thin - 0.001, z); s.nor.push(gx, gy, gz)
    solid(x, y, z, true)
    const f = hitDigit, u = hitAlong, c = CHAINS[f]!, j1 = c.len[0], j2 = j1 + c.len[1], onFinger = u > (f ? 0.004 : 0.018)
    // Zones: 0 knit back, 1 leather palm, 2 guard, 3 strap, 6 dark patches where a glove wears through first.
    const under = onFinger ? hitBack < 0.08 : y < -0.004 - (z - 0.03) * 0.09, cap = onFinger && f > 0 && u > j2 + 0.0012 && hitBack < 0.42, finger = onFinger && f > 0 && hitBack > 0.45 && u > 0.014 && u < j1 - 0.0095
    const patch = (onFinger && f && f < 3 && u > j2 - 0.004 && hitBack < 0.42) || (f === 0 && u > j2 - 0.002) || (!onFinger && f < 2 && x > 0.012 && z > 0.055 && y < 0.007)
    s.zone.push(patch && !pad ? 6 : pad ? 2 : z < 0.017 && z > -0.012 ? 3 : cap || under || (f === 0 && u > 0.004 && y > -0.02 && hitBack < 0.5) ? 1 : finger ? 2 : 0)
    // Where the pieces of the glove are sewn together. The material draws groove and thread, finer than these points could.
    s.seam.push(onFinger ? (Math.asin(clamp(hitBack, -1, 1)) - 0.08) * lerp(c.r[0], c.r[3], clamp(u / (j2 + c.len[2]))) : y + 0.004 + (z - 0.03) * 0.09, onFinger ? u - j2 - (f ? 0.0012 : -0.003) : 0.0185 - z)
    // Neighbouring fingers and the hollow of the hand keep light out.
    const between = onFinger && f && u < j2 + 0.012 ? Math.abs(hitSide) ** 2 * (f === 1 && hitSide > 0 ? 0 : f === 4 && hitSide < 0 ? 0 : 0.55) : 0, web = Math.max(0, 1 - digitGap / 0.006) * 0.35
    // Creases over the joints, sunken seams along the sides, sweat and dirt.
    const joint = onFinger ? Math.max(bump(u - j1, 0.0052), bump(u - j2, 0.0046), bump(u - j1 + 0.0085, 0.003) * 0.6, bump(u - j2 + 0.0075, 0.003) * 0.6) * (hitBack > -0.2 ? 0.42 : 0.6) : 0, hem = z > 0.017 && !pad ? (onFinger ? 0 : bump(y + 0.004 + (z - 0.03) * 0.09, 0.0026) * 0.6) + (f && onFinger ? Math.max(hitBack < 0.5 ? bump(u - j2 - 0.0012, 0.0017) : 0, u > j2 ? bump(hitBack - 0.42, 0.16) : 0) * 0.62 : 0) : 0, stitch = onFinger && Math.abs(hitSide) > 0.5 ? bump(hitBack - 0.12, 0.17) * 0.5 : 0, rim = f === 0 && onFinger ? bump(u - j1 * 0.62, 0.0036) * 0.45 + bump(u - j2 + 0.004, 0.0034) * 0.45 : 0, dirt = (noise3(x * 38, y * 38, z * 38, 21) - 0.5) * 0.24 + (noise3(x * 120, y * 120, z * 120, 5) - 0.5) * 0.22
    s.shade.push(clamp((1 - Math.max(between, web) - (gy < -0.5 ? 0.12 : 0)) * (1 - Math.max(joint, stitch, rim, hem)) * (0.98 + dirt), 0.25, 1.1))
    // Weights: the palm follows the hand, each bone fades into the next around the joint.
    const w = [0, 0, 0], a0 = f ? smooth((u + 0.0105) / 0.021) : smooth((u - 0.001) / 0.03), a1 = smooth((u - j1 + 0.0075) / 0.015), a2 = smooth((u - j2 + 0.006) / 0.012)
    w[0] = a0 * (1 - a1); w[1] = a0 * a1 * (1 - a2); w[2] = a0 * a1 * a2
    const fore = smooth((-0.004 - z) / 0.022)
    if (z < 0.012) { s.bone.push(2, 1, 0, 0); s.weight.push(1 - fore, fore, 0, 0) } else { s.bone.push(2, 3 + f * 3, 4 + f * 3, 5 + f * 3); s.weight.push(1 - a0, w[0], w[1], w[2]) }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) s.index.push(a, b, c, a, c, d); else s.index.push(a, c, b, a, d, c) }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = at(i, j, k), v = D[o]! < 0
    if (v !== D[o + 1]! < 0) quad(id[o]!, id[o - nx]!, id[o - nx - nx * ny]!, id[o - nx * ny]!, !v)
    if (v !== D[o + nx]! < 0) quad(id[o]!, id[o - nx * ny]!, id[o - nx * ny - 1]!, id[o - 1]!, !v)
    if (v !== D[o + nx * ny]! < 0) quad(id[o]!, id[o - 1]!, id[o - 1 - nx]!, id[o - nx]!, !v)
  }
}

/** Jacket sleeve from the cuff to the shoulder, with folds that bunch up at the cuff and the elbow. */
const girth = (u: number): readonly [number, number] => [lerp(0.0318, 0.0372, smooth(u / 0.05)) + lerp(0, 0.0145, smooth((u - 0.03) / 0.17)) + 0.009 * smooth((u - 0.2) / 0.2), lerp(0.8, 1, smooth(u / 0.12))]
/** Shares of a point on the sleeve between forearm, upper arm and hand. */
const hang = (s: Skin, z: number) => { const e = smooth((-z - FOREARM + 0.05) / 0.1), near = 0.35 * (1 - smooth((-z - 0.02) / 0.06)); s.bone.push(1, 0, 2, 0); s.weight.push(1 - e - near, e, near, 0) }
function sleeve(s: Skin) {
  const seg = 40, rows = 84, L = 0.56, first = s.pos.length / 3, P: number[][] = []
  const fold = (a: number, u: number) => {
    const bunch = 1.15 * Math.exp(-(((u - 0.088) / 0.045) ** 2)) + Math.exp(-(((u - 0.262) / 0.075) ** 2)) + 0.34, n = noise3(Math.cos(a) * 1.3 + 5, Math.sin(a) * 1.3 + 5, u * 16, 4) - 0.5, m = noise3(Math.cos(a) * 2.1, Math.sin(a) * 2.1 + 9, u * 34, 7) - 0.5
    // Folds run slanted around the arm and change places from side to side.
    const w1 = Math.sin(u * 92 + 1.5 * Math.sin(a + u * 11) + n * 7), w2 = Math.sin(u * 158 - 1.9 * Math.sin(a * 1 + 2 + u * 7) + m * 9), crest = (v: number) => (1 - Math.abs(v)) ** 1.6 - 0.35
    return bunch * (crest(w1) * 0.0072 * (0.55 + n) * 1.5 + crest(w2) * 0.0032 * (0.6 + m)) + n * 0.008 * bunch
  }
  for (let i = 0; i <= rows; i++) {
    // The first rows turn the hem inward.
    const lip = i < 3 ? 3 - i : 0, u = lip ? 0.004 + lip * 0.006 : ((i - 3) / (rows - 3)) ** 1.12 * L, hem = u < 0.022 && !lip, row: number[] = []
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * TAU, [big, flat] = girth(u), tied = smooth(1.6 - Math.abs(u - STRAP) / 0.011)
      let r = big - (lip ? 0.003 : 0) + 0.0007 * Math.sin(a * 3 + 1) + 0.0005 * Math.sin(a * 7) + (lip ? 0 : fold(a, u) * smooth((u - 0.014) / 0.03) * (1 - tied) - tied * 0.0018)
      // Two rows of stitches hold the hem.
      if (hem) r += 0.0009 * smooth(Math.min(u + 0.001, 0.022 - u) / 0.003) - 0.0007 * Math.max(0, 1 - Math.abs(u - 0.017) / 0.0022)
      row.push(Math.cos(a) * r, Math.sin(a) * r * flat - 0.001, -0.02 - u)
    }
    P.push(row)
  }
  const v = (i: number, k: number) => { const r = P[clamp(i, 0, rows)]!, q = ((k + seg) % seg) * 3; return [r[q]!, r[q + 1]!, r[q + 2]!] as const }
  for (let i = 0; i <= rows; i++) for (let k = 0; k <= seg; k++) {
    const a = v(i - 1, k), b = v(i + 1, k), c = v(i, k - 1), d = v(i, k + 1), p = v(i, k), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = d[0] - c[0], wy = d[1] - c[1], wz = d[2] - c[2]
    let x = wy * uz - wz * uy, y = wz * ux - wx * uz, z = wx * uy - wy * ux; const l = Math.hypot(x, y, z) || 1; x /= -l; y /= -l; z /= -l
    s.pos.push(p[0], p[1], p[2]); s.nor.push(x, y, z); s.seam.push(1, 1)
    s.zone.push(p[2] > -0.0435 && i > 2 ? 5 : 4)
    // Valleys between folds are darker.
    let mean = 0; for (const [di, dk] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, 2], [2, -2]] as const) { const q = v(i + di, k + dk); mean += Math.hypot(q[0], q[1]) / 6 }
    s.shade.push(i < 3 ? 0.35 : clamp(1 - (mean - Math.hypot(p[0], p[1])) * 300, 0.42, 1.1))
    hang(s, p[2])
  }
  for (let i = 0; i < rows; i++) for (let k = 0; k < seg; k++) { const a = first + i * (seg + 1) + k, b = a + seg + 1; s.index.push(a, a + 1, b, a + 1, b + 1, b) }
}

const STRAP = 0.043
/** A field watch over the cuff of the left sleeve. Returns its triangles. */
function watch(s: Skin): number[] {
  const out: number[] = [], [big, flat] = girth(STRAP), r = big - 0.0012, z = -0.02 - STRAP
  const face = (rows: readonly (readonly Vec3[])[], nor: (i: number, k: number) => Vec3, zone: number, shade = 1) => {
    const n = rows[0]!.length, at = s.pos.length / 3
    rows.forEach((row, i) => row.forEach((p, k) => { s.pos.push(...p); s.nor.push(...nor(i, k)); s.seam.push(1, 1); s.zone.push(zone); s.shade.push(shade); hang(s, p[2]) }))
    for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < n - 1; k++) { const a = at + i * n + k, b = a + n; for (const [p, q, r] of [[a, b, a + 1], [a + 1, b, b + 1]] as const) { V.fromArray(s.pos, p * 3); W.fromArray(s.pos, q * 3).sub(V); X.fromArray(s.pos, r * 3).sub(V); if (W.cross(X).dot(Y.fromArray(s.nor, p * 3)) < 0) out.push(p, q, r); else out.push(p, r, q) } }
  }
  const ring = (h: number, dz: number): Vec3[] => Array.from({ length: 49 }, (_, k) => { const a = (k / 48) * TAU; return [Math.cos(a) * (r + h), Math.sin(a) * (r + h) * flat - 0.001, z + dz] }), wide = 0.0098, H = 0.0028, radial = (_: number, k: number): Vec3 => [Math.cos((k / 48) * TAU), Math.sin((k / 48) * TAU), 0]
  face([ring(H, wide), ring(H, -wide)], radial, 3); face([ring(0, wide), ring(H, wide)], () => [0, 0, 1], 3, 0.7); face([ring(H, -wide), ring(0, -wide)], () => [0, 0, -1], 3, 0.7)
  // The case: turned steel, a dark dial, pale hands and hours.
  const a0 = -1.15, N: Vec3 = [Math.cos(a0), Math.sin(a0), 0], T: Vec3 = [-Math.sin(a0), Math.cos(a0), 0], C: Vec3 = [N[0] * r, N[1] * r * flat - 0.001, z]
  const on = (h: number, x: number, y: number): Vec3 => [C[0] + N[0] * h + T[0] * x, C[1] + N[1] * h + T[1] * x, C[2] + y], disc = (h: number, q: number): Vec3[] => Array.from({ length: 37 }, (_, k) => on(h, Math.cos((k / 36) * TAU) * q, Math.sin((k / 36) * TAU) * q))
  const turned = (p: readonly (readonly [number, number])[], zone: number) => { for (let i = 0; i < p.length - 1; i++) { const [h0, q0] = p[i]!, [h1, q1] = p[i + 1]!, l = Math.hypot(h1 - h0, q1 - q0), u = (h1 - h0) / l, w = (q0 - q1) / l; face([disc(h0, q0), disc(h1, q1)], (_, k) => { const c = Math.cos((k / 36) * TAU) * u, d = Math.sin((k / 36) * TAU) * u; return [N[0] * w + T[0] * c, N[1] * w + T[1] * c, d] }, zone) } }
  turned([[0.0005, 0.0148], [0.0036, 0.0172], [0.0072, 0.0172], [0.0086, 0.016], [0.0086, 0.0142], [0.0078, 0.0136]], 7); turned([[0.0078, 0.0136], [0.0078, 0.00001]], 8)
  const bar = (angle: number, from: number, to: number, w: number, h: number) => { const c = Math.cos(angle), d = Math.sin(angle), p = (q: number, e: number) => on(h, c * q - d * e, d * q + c * e); face([[p(from, -w), p(from, w)], [p(to, -w), p(to, w)]], () => N, 9) }
  for (let i = 0; i < 12; i++) bar((i / 12) * TAU, i % 3 ? 0.011 : 0.0096, 0.0125, i % 3 ? 0.0004 : 0.0007, 0.008)
  bar(2.1, -0.002, 0.007, 0.0008, 0.0081); bar(0.35, -0.002, 0.0105, 0.0005, 0.0082)
  return out
}

const LAYER = { coat: 0, polymer: 1, suede: 3, cloth: 4, knit: 6, camo: 7, webbing: 8 }
/** Glove, sleeve and watch take a third of a second to make, so they are made in slices. */
export function* skinArms(): Slices<void> {
  if (skin) return
  const s: Skin = { pos: [], nor: [], seam: [], rest: [], restN: [], zone: [], shade: [], bone: [], weight: [], index: [] }
  yield* glove(s); sleeve(s); yield; const t = watch(s)
  if (!skin) { skin = s; timepiece = t }
}
/** The same corners with fewer triangles: all corners in one small box become its first one. */
export function coarser(pos: ArrayLike<number>, index: ArrayLike<number>, box: number) {
  const first = new Map<number, number>(), out: number[] = [], at = (v: number) => { const q = (k: number) => Math.floor(pos[v * 3 + k]! / box) + 512, key = (q(0) * 1024 + q(1)) * 1024 + q(2), had = first.get(key); if (had !== undefined) return had; first.set(key, v); return v }
  for (let i = 0; i < index.length; i += 3) { const a = at(index[i]!), b = at(index[i + 1]!), c = at(index[i + 2]!); if (a !== b && b !== c && a !== c) out.push(a, b, c) }
  return out
}
function armGeometry(side: 1 | -1, look: HandLook) {
  if (!skin) finish(skinArms())
  const s = skin!, n = s.pos.length / 3, g = new THREE.BufferGeometry(), f = (a: ArrayLike<number>, c: number) => new THREE.BufferAttribute(new Float32Array(a), c)
  const flip = (a: number[]) => { const o = new Float32Array(a); if (side > 0) for (let i = 0; i < o.length; i += 3) o[i] = -o[i]!; return o }
  const knit = toColor(look.glove ?? '#77745f'), palm = toColor(look.palm ?? '#77674d'), guard = toColor(look.guard ?? '#393a3b'), strap = toColor(look.guard ?? '#4a4a46'), camo = (look.sleeve ?? 'camo') === 'camo', cloth = look.sleeveColor ? paint(look.sleeveColor, 0.36) : toColor(camo ? '#8b8368' : look.sleeve === 'black' ? '#26272a' : '#5c5e4a')
  const zones = [[knit, LAYER.knit, 0.92], [palm, LAYER.polymer, 0.8], [guard, LAYER.polymer, 0.74], [strap, LAYER.webbing, 0.95], [cloth, camo ? LAYER.camo : LAYER.cloth, 0.93], [cloth.clone().multiplyScalar(0.92), camo ? LAYER.camo : LAYER.cloth, 0.93], [palm.clone().lerp(guard, 0.45), LAYER.polymer, 0.72], [toColor('#3f4042'), LAYER.coat, 0.4], [toColor('#0d0e10'), LAYER.coat, 0.16], [toColor('#c3c6ae'), LAYER.coat, 0.6]] as const
  const col = new Float32Array(n * 3), mat = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) { const z = zones[s.zone[i]!]!, k = s.shade[i]!; col[i * 3] = z[0].r * k; col[i * 3 + 1] = z[0].g * k; col[i * 3 + 2] = z[0].b * k; mat[i * 4] = z[1]; mat[i * 4 + 1] = z[2] * 255 }
  const pos = flip(s.pos), nor = flip(s.nor)
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aRest', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aRestN', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', f(s.seam, 2))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4, true)); g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(s.bone), 4)); g.setAttribute('skinWeight', f(s.weight, 4))
  const index = new Uint32Array(side > 0 ? [...s.index, ...timepiece] : s.index)
  if (side < 0) for (let i = 0; i < index.length; i += 3) { const a = index[i]!; index[i] = index[i + 1]!; index[i + 1] = a }
  g.setIndex(new THREE.BufferAttribute(index, 1))
  // The shadow on the gun shows a quarter of the triangles just as well.
  const low = new THREE.BufferGeometry(); for (const n of ['position', 'skinIndex', 'skinWeight']) low.setAttribute(n, g.getAttribute(n)); low.setIndex(coarser(pos, index, 0.009)); g.userData.shade = low
  return g
}

// ---- Poses ---------------------------------------------------------------------

/** Angles in radians: thumb [across, out, twist, second joint, tip], then for each finger [spread, knuckle, middle, tip]. */
export type Pose = readonly number[]
const P = (thumb: Vec3 | readonly number[], ...f: (readonly number[])[]): Pose => [...thumb, ...f.flat()]
const all = (thumb: readonly number[], k: number, m: number, t: number): Pose => P(thumb, [-0.13, k, m, t], [-0.03, k * 1.02, m, t], [0.075, k * 1.04, m, t], [0.2, k * 1.05, m * 0.95, t])
export const POSES = {
  open: all([0.05, 0.1, 0, 0.12, 0.12], 0.12, 0.22, 0.16),
  relaxed: all([0.2, 0, 0.1, 0.25, 0.25], 0.45, 0.6, 0.35),
  fist: all([0.75, -0.25, 0.5, 0.75, 0.8], 1.42, 1.72, 1.05),
  grip: all([0.42, -0.1, 0.35, 0.35, 0.4], 1.0, 1.25, 0.75),
  pinch: P([0.55, -0.12, 0.45, 0.45, 0.4], [-0.1, 0.85, 0.85, 0.45], [-0.02, 0.95, 0.95, 0.5], [0.07, 1.05, 1.2, 0.7], [0.18, 1.1, 1.3, 0.8]),
  // The free hand around the fingers of the hand that holds a pistol, thumb along the slide.
  support: P([0.12, 0.05, 0.1, 0.16, 0.12], [-0.05, 1.12, 1.1, 0.6], [0, 1.18, 1.15, 0.62], [0.05, 1.22, 1.2, 0.65], [0.1, 1.28, 1.2, 0.65]),
  flat: all([0.15, 0.2, 0, 0.15, 0.1], 0.02, 0.06, 0.04),
  along: all([0.2, 0.02, 0.1, 0.34, 0.26], 0.12, 0.22, 0.16),
} satisfies Record<string, Pose>

const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), W = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), MM = new THREE.Matrix4()
/** Turn of a hand whose fingers point along z and whose back faces y. */
export function handTurn(z: Vec3, y: Vec3, out = new THREE.Quaternion()) { Z.set(...z).normalize(); Y.set(...y); Y.addScaledVector(Z, -Y.dot(Z)).normalize(); X.crossVectors(Y, Z); return out.setFromRotationMatrix(MM.makeBasis(X, Y, Z)) }

/** One arm: glove, sleeve and their bones. The root lies in view space. */
export class Arm {
  readonly mesh: THREE.SkinnedMesh; readonly bones: THREE.Bone[] = []
  readonly hand: THREE.Bone; readonly fore: THREE.Bone; readonly upper: THREE.Bone
  readonly pose = new Float32Array(21)
  /** side 1 is the left arm. */
  constructor(readonly side: 1 | -1, material: THREE.Material, look: HandLook = {}) {
    const g = armGeometry(side, look), m = (this.mesh = new THREE.SkinnedMesh(g, material)), k = -side
    for (let i = 0; i < BONES; i++) this.bones.push(new THREE.Bone())
    const [upper, fore, hand] = this.bones as [THREE.Bone, THREE.Bone, THREE.Bone]
    this.upper = upper; this.fore = fore; this.hand = hand
    upper.position.z = -FOREARM
    m.add(upper, fore, hand)
    CHAINS.forEach((c, f) => { let parent: THREE.Bone = hand; for (let j = 0; j < 3; j++) { const b = this.bones[3 + f * 3 + j]!; if (j) b.position.z = c.len[j - 1]!; else { b.position.copy(c.p[0]!); b.position.x *= k; mirror(b.quaternion.copy(c.turn), k) } parent.add(b); parent = b } })
    m.updateMatrixWorld(true)
    m.bind(new THREE.Skeleton(this.bones), new THREE.Matrix4())
    m.frustumCulled = false; m.receiveShadow = true
    this.setPose(POSES.relaxed)
  }
  setPose(p: ArrayLike<number>) {
    const k = -this.side, a = this.pose
    for (let i = 0; i < 21; i++) a[i] = p[i]!
    const t = CHAINS[0]!, b = this.bones
    // The thumb swings across the palm, the fingers curl toward it.
    mirror(b[3]!.quaternion.copy(t.turn).multiply(Q.setFromEuler(E.set(a[0]!, -a[1]!, a[2]!, 'YXZ'))), k); mirror(b[4]!.quaternion.setFromEuler(E.set(a[3]!, 0, 0)), k); mirror(b[5]!.quaternion.setFromEuler(E.set(a[4]!, 0, 0)), k)
    for (let f = 1; f < 5; f++) { const o = 1 + f * 4, i = 3 + f * 3; mirror(b[i]!.quaternion.copy(CHAINS[f]!.turn).multiply(Q.setFromEuler(E.set(a[o + 1]!, a[o]!, 0, 'YXZ'))), k); mirror(b[i + 1]!.quaternion.setFromEuler(E.set(a[o + 2]!, 0, 0)), k); mirror(b[i + 2]!.quaternion.setFromEuler(E.set(a[o + 3]!, 0, 0)), k) }
    return this
  }
  /** Puts the hand somewhere and lets the arm follow from the shoulder. pole is where the elbow drops to. All in the space of the root. follow is how far the forearm lines up with the hand. */
  reach(at: THREE.Vector3, turn: THREE.Quaternion, shoulder: THREE.Vector3, pole: THREE.Vector3, follow = 0.62) {
    this.hand.position.copy(at); this.hand.quaternion.copy(turn)
    V.copy(at).sub(shoulder); const far = V.length(), d = clamp(far, 0.06, FOREARM + UPPER - 0.002); V.divideScalar(far || 1)
    const c = (UPPER * UPPER + d * d - FOREARM * FOREARM) / (2 * UPPER * d), A = Math.acos(clamp(c, -1, 1))
    W.copy(pole).addScaledVector(V, -pole.dot(V)).normalize()
    const elbow = Z.copy(at).addScaledVector(V, Math.cos(A) * UPPER - d).addScaledVector(W, Math.sin(A) * UPPER)
    // A wrist bends only so far: the elbow swings behind the hand, and the shoulder, out of sight, gives.
    V.copy(elbow).sub(at).normalize(); W.set(0, 0, -1).applyQuaternion(turn); V.lerp(W, follow).normalize()
    const e = this.elbow.copy(at).addScaledVector(V, FOREARM), up = this.back.set(0, 1, 0).applyQuaternion(turn)
    this.fore.position.copy(at); look(this.fore.quaternion, V.negate(), up)
    this.upper.position.copy(e); look(this.upper.quaternion, V.copy(e).sub(shoulder), up)
    return this
  }
  private elbow = new THREE.Vector3(); private back = new THREE.Vector3()
  /** Middles of palm and fingers in the space of the root, with their size, for shading what they hold. */
  bodies(out: THREE.Vector4[], from: number, toGun: THREE.Matrix4) {
    this.mesh.updateWorldMatrix(false, true)
    V.set(0, -0.004, 0.055).applyMatrix4(this.hand.matrixWorld).applyMatrix4(toGun); out[from]!.set(V.x, V.y, V.z, 0.032)
    V.setFromMatrixPosition(this.bones[10]!.matrixWorld).applyMatrix4(toGun); out[from + 1]!.set(V.x, V.y, V.z, 0.021)
    V.setFromMatrixPosition(this.bones[16]!.matrixWorld).applyMatrix4(toGun); out[from + 2]!.set(V.x, V.y, V.z, 0.019)
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.skeleton.dispose(); this.mesh.removeFromParent() }
}
/** The left hand is the right one in a mirror. */
function mirror(q: THREE.Quaternion, k: number) { if (k < 0) { q.y = -q.y; q.z = -q.z } return q }
function look(q: THREE.Quaternion, z: THREE.Vector3, y: THREE.Vector3) { Z.copy(z).normalize(); Y.copy(y).addScaledVector(Z, -y.dot(Z)).normalize(); const x = X.crossVectors(Y, Z); return q.setFromRotationMatrix(MM.makeBasis(x, Y, Z)) }

/** Closes the fingers of a hand at a place in gun space until each bone touches the gun. first skips the index finger when it is 2. */
export function grasp(field: Field, side: 1 | -1, at: THREE.Vector3, turn: THREE.Quaternion, start: Pose = POSES.open, o: { first?: number; squeeze?: number; thumb?: boolean; max?: number } = {}): number[] {
  const pose = [...start], k = -side, MAX = [1.5, 1.8, 1.15], q = new THREE.Quaternion(), p = new THREE.Vector3(), a = new THREE.Vector3(), soft = o.squeeze ?? 0.0018, STEP = [0.03, 0.036, 0.02]
  // Clearance of the bones from upTo on, and the bone that comes closest.
  let near = 0
  const room = (f: number, upTo: number) => {
    const c = CHAINS[f]!, i = f ? 1 + f * 4 : 0
    let least = 1
    p.copy(c.p[0]!); p.x *= k; p.applyQuaternion(turn).add(at)
    q.copy(turn).multiply(mirror(Q2.copy(c.turn).multiply(Q.setFromEuler(f ? E.set(pose[i + 1]!, pose[i]!, 0, 'YXZ') : E.set(pose[0]!, -pose[1]!, pose[2]!, 'YXZ'))), k))
    for (let j = 0; j < 3; j++) {
      if (j) q.multiply(mirror(Q2.setFromEuler(E.set(pose[f ? i + 1 + j : 2 + j]!, 0, 0)), k))
      if (j >= upTo) for (let s = 1; s <= 4; s++) { a.set(0, 0, (c.len[j]! * s) / 4).applyQuaternion(q).add(p); const d = field.at(a) - lerp(c.r[j]!, c.r[j + 1]!, s / 4) + soft; if (d < least) { least = d; near = j } }
      a.set(0, 0, c.len[j]!).applyQuaternion(q); p.add(a)
    }
    return least
  }
  for (let f = o.thumb === false ? 1 : 0; f < 5; f++) {
    if (f === 1 && o.first === 2) continue
    const i = f ? 2 + f * 4 : 2, free = f ? [0, 1, 2] : [1, 2]
    if (!f) { for (let s = 0, was = room(0, 0); s < 40 && pose[0]! < 1.2; s++) { pose[0]! += 0.03; const now = room(0, 0); if (now < 0 && now < was) { pose[0]! -= 0.03; break } was = now } }
    let lock = f ? 0 : 1
    for (let s = 0, was = room(f, lock); s < 90 && lock < 3; s++) {
      for (const j of free) if (j >= lock && pose[i + j]! < MAX[j]! * (o.max ?? 1)) pose[i + j]! += STEP[j]!
      const now = room(f, lock)
      // Touching counts only when closing further presses harder: a finger that starts inside slides out first.
      if (now < 0 && now < was - 3e-4) { for (let j = lock; j <= near; j++) pose[i + j]! -= STEP[j]! * 0.5; lock = near + 1; if (lock < 3) was = room(f, lock) } else was = now
    }
  }
  return pose
}

/** Bends one finger so that its tip pad lies on a point, for the trigger, a pin or a button. */
export function press(side: 1 | -1, at: THREE.Vector3, turn: THREE.Quaternion, pose: number[], finger: number, target: THREE.Vector3): number[] {
  const c = CHAINS[finger]!, i = finger ? 1 + finger * 4 : 0, k = -side, q = new THREE.Quaternion(), p = new THREE.Vector3(), a = new THREE.Vector3(), lo = finger ? [-0.45, -0.3, 0, 0] : [-0.2, -0.7, 0, 0], hi = finger ? [0.45, 1.5, 1.8, 1] : [1.3, 0.6, 1.2, 1], slot = finger ? [i, i + 1, i + 2, i + 3] : [0, 1, 3, 4]
  const miss = (v: number[]) => {
    p.copy(c.p[0]!); p.x *= k; p.applyQuaternion(turn).add(at)
    q.copy(turn).multiply(mirror(Q2.copy(c.turn).multiply(Q.setFromEuler(finger ? E.set(v[1]!, v[0]!, 0, 'YXZ') : E.set(v[0]!, -v[1]!, pose[2]!, 'YXZ'))), k))
    for (let j = 0; j < 3; j++) { if (j) q.multiply(mirror(Q2.setFromEuler(E.set(v[1 + j]!, 0, 0)), k)); a.set(0, j === 2 ? -c.r[3] * 0.8 : 0, c.len[j]! * (j === 2 ? 0.62 : 1)).applyQuaternion(q); p.add(a) }
    // A straight last joint looks trained, a cramped one does not.
    return p.distanceToSquared(target) * 1e5 + (v[3]! - v[2]! * 0.45) ** 2 * 0.6 + v[0]! * v[0]! * 0.25
  }
  const v = slot.map((s) => pose[s]!)
  let best = miss(v)
  for (let step = 0.3; step > 0.003; step *= 0.7) for (let r = 0; r < 4; r++) for (let j = 0; j < 4; j++) for (const d of [step, -step]) { const o = v[j]!; v[j] = clamp(o + d, lo[j]!, hi[j]!); const m = miss(v); if (m < best) best = m; else v[j] = o }
  slot.forEach((s, j) => { pose[s] = v[j]! })
  return pose
}
