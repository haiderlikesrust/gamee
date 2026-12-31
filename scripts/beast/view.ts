// @ts-nocheck A measuring aid: pictures of a body without a browser. Nothing of it ships.
/**
 * Clay pictures in plain Node: one key light with its shadow, sky light darkened by 48 rays a point, no colour that could help the shape.
 * `shoot` draws one picture, `sheet` puts many side by side, `outline` measures how two outlines differ. Ways to look: turn 0 = from the front (+z), 90 = his left side (+x), degrees; up = degrees over the horizon.
 */
import sharp from 'sharp'
import { cross, dot, len, mul, sub, tree, unit, add, type Mesh, type V } from './kit'
export type Look = { turn: number; up?: number; at?: V; high?: number; far?: number; W?: number; H?: number; flat?: boolean; back?: string; wire?: boolean; colour?: (i: number, m: Mesh) => V }
export type Shot = { W: number; H: number; rgb: Uint8Array; mask: Uint8Array; depth: Float32Array; to: (p: V) => V; perMetre: number }
/** Open sky over every point, 0..1. */
export function sky(ms: readonly Mesh[], rays = 48, reach = 1.2): Float32Array[] {
  const cast = tree(ms), dirs: V[] = Array.from({ length: rays }, (_, i) => { const y = 1 - (i + 0.5) / rays * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [r * Math.cos(a), y, r * Math.sin(a)] })
  return ms.map((m) => { const out = new Float32Array(m.p.length / 3); for (let i = 0; i < out.length; i++) { const n: V = [m.n[i * 3], m.n[i * 3 + 1], m.n[i * 3 + 2]]; let s = 0, w = 0; for (const d of dirs) { const c = dot(n, d); if (c <= 0.02) continue; const k = c * (0.55 + 0.45 * d[1]); w += k; const t = cast(m.p[i * 3] + n[0] * 0.003, m.p[i * 3 + 1] + n[1] * 0.003, m.p[i * 3 + 2] + n[2] * 0.003, d[0], d[1], d[2], reach, true); const ground = d[1] < 0 && m.p[i * 3 + 1] / -d[1] < 3; s += t > 0 ? 0 : ground ? k * 0.35 : k } out[i] = w ? s / w : 1 } return out })
}
const camera = (o: Look, W: number, H: number) => {
  const a = o.turn * Math.PI / 180, e = (o.up ?? 0) * Math.PI / 180, at = o.at ?? [0, 0.86, 0], f: V = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)] // from the animal to the eye
  const r: V = unit([f[2], 0, -f[0]]), u = cross(f, r), k = H / (o.high ?? 1.95), far = o.far ?? 0
  return { f, r, u, k, to: (p: V): V => { const d = sub(p, at), z = dot(d, f), s = far ? far / (far - z) : 1; return [W / 2 + dot(d, r) * k * s, H / 2 - dot(d, u) * k * s, z] } }
}
/** Fills near depth, a value for every pixel and the triangle there. */
function raster(ms: readonly Mesh[], to: (p: V) => V, W: number, H: number) {
  const depth = new Float32Array(W * H).fill(-1e9), id = new Int32Array(W * H).fill(-1), bu = new Float32Array(W * H), bv = new Float32Array(W * H), own = new Uint8Array(W * H)
  ms.forEach((m, k) => {
    const q = new Float64Array(m.p.length); for (let i = 0; i < m.p.length; i += 3) { const s = to([m.p[i], m.p[i + 1], m.p[i + 2]]); q[i] = s[0] - 0.5; q[i + 1] = s[1] - 0.5; q[i + 2] = s[2] }
    for (let i = 0; i < m.t.length; i += 3) {
      const a = m.t[i] * 3, b = m.t[i + 1] * 3, c = m.t[i + 2] * 3, ux = q[b] - q[a], uy = q[b + 1] - q[a + 1], vx = q[c] - q[a], vy = q[c + 1] - q[a + 1], d = ux * vy - uy * vx; if (d > -1e-12) continue // back sides away
      const x1 = Math.min(W - 1, Math.floor(Math.max(q[a], q[b], q[c]))), y1 = Math.min(H - 1, Math.floor(Math.max(q[a + 1], q[b + 1], q[c + 1])))
      for (let y = Math.max(0, Math.ceil(Math.min(q[a + 1], q[b + 1], q[c + 1]))); y <= y1; y++) for (let x = Math.max(0, Math.ceil(Math.min(q[a], q[b], q[c]))); x <= x1; x++) { const u = ((x - q[a]) * vy - (y - q[a + 1]) * vx) / d, v = (ux * (y - q[a + 1]) - uy * (x - q[a])) / d; if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue; const z = q[a + 2] + (q[b + 2] - q[a + 2]) * u + (q[c + 2] - q[a + 2]) * v, o = y * W + x; if (z > depth[o]) { depth[o] = z; id[o] = i; bu[o] = u; bv[o] = v; own[o] = k } }
    }
  })
  return { depth, id, bu, bv, own }
}
const baked = new WeakMap<Mesh, Float32Array>()
export function shoot(m: Mesh | readonly Mesh[], o: Look): Shot {
  const ms = Array.isArray(m) ? m as Mesh[] : [m as Mesh], w = o.W ?? 960, h = o.H ?? 720, W = w * 2, H = h * 2, cam = camera(o, W, H), R = raster(ms, cam.to, W, H)
  if (!o.flat && ms.some((x) => !baked.has(x))) sky(ms).forEach((s, i) => baked.set(ms[i], s))
  // Key light over the eye's left shoulder, its shadow from a second depth picture.
  const L = unit(add(add(mul(cam.f, 0.55), cam.r, -0.62), [0, 0.85, 0])), lr = unit(cross([0, 1, 0], L)), lu = cross(L, lr), S = 1600, sk = S / 3.2, toL = (p: V): V => [S / 2 + dot(p, lr) * sk, S / 2 - (dot(p, lu) - 0.6) * sk, dot(p, L)], shade = o.flat ? null : raster(ms, toL, S, S).depth
  const big = new Float32Array(W * H * 3), mask = new Uint8Array(w * h), bg = o.back === 'none' ? 0 : 1
  for (let i = 0; i < W * H; i++) {
    const t = R.id[i]; if (t < 0) { const g = 0.60 - 0.12 * Math.floor(i / W) / H; big.set([g, g, g * 1.015], i * 3); continue }
    const x = ms[R.own[i]], A = x.t[t], B = x.t[t + 1], C = x.t[t + 2], u = R.bu[i], v = R.bv[i], q = 1 - u - v, g = (a: ArrayLike<number>, k: number) => a[A * 3 + k] * q + a[B * 3 + k] * u + a[C * 3 + k] * v
    const n = unit([g(x.n, 0), g(x.n, 1), g(x.n, 2)]), col = o.colour ? o.colour(A, x) : [0.40, 0.385, 0.365] as V
    if (o.flat) { const s = 0.25 + 0.75 * Math.max(0, dot(n, cam.f)); big.set([col[0] * s, col[1] * s, col[2] * s], i * 3); continue }
    const p: V = [g(x.p, 0), g(x.p, 1), g(x.p, 2)], ao = baked.get(x)!, open = ao[A] * q + ao[B] * u + ao[C] * v, l = toL([p[0] + n[0] * 0.006, p[1] + n[1] * 0.006, p[2] + n[2] * 0.006]); let lit = 0
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const sx = Math.round(l[0] + a * 1.4), sy = Math.round(l[1] + b * 1.4); lit += sx < 0 || sy < 0 || sx >= S || sy >= S || shade![sy * S + sx] < l[2] + 0.004 ? 1 / 9 : 0 }
    const key = Math.max(0, dot(n, L)) * lit, hv = unit(add(L, cam.f)), spec = Math.max(0, dot(n, hv)) ** 24 * 0.10 * lit, amb = (0.62 + 0.30 * n[1]) * open * open, rim = Math.max(0, dot(n, unit(add(mul(cam.f, -0.7), cam.r, 1)))) * 0.25 * open
    for (let k = 0; k < 3; k++) big[i * 3 + k] = Math.min(1, col[k] * (key * 1.15 * [1, 0.97, 0.92][k] + amb * [0.62, 0.66, 0.72][k] + rim) + spec)
  }
  if (o.wire) ms.forEach((x) => { /* edges of the mesh */ for (let i = 0; i < x.t.length; i += 3) for (let e = 0; e < 3; e++) { const a = x.t[i + e], b = x.t[i + (e + 1) % 3]; if (a > b) continue; const p = cam.to([x.p[a * 3], x.p[a * 3 + 1], x.p[a * 3 + 2]]), q = cam.to([x.p[b * 3], x.p[b * 3 + 1], x.p[b * 3 + 2]]), n = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1])); for (let s = 0; s <= n; s++) { const X = Math.round(p[0] + (q[0] - p[0]) * s / n), Y = Math.round(p[1] + (q[1] - p[1]) * s / n), Z = p[2] + (q[2] - p[2]) * s / n; if (X >= 0 && Y >= 0 && X < W && Y < H && Z > R.depth[Y * W + X] - 0.006) { const j = (Y * W + X) * 3; big[j] *= 0.35; big[j + 1] *= 0.4; big[j + 2] *= 0.55 } } } })
  const rgb = new Uint8Array(w * h * 3), depth = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = [0, 1, W, W + 1].map((d) => (y * 2 * W + x * 2) + d); for (let k = 0; k < 3; k++) rgb[(y * w + x) * 3 + k] = Math.round(255 * (j.reduce((s, q) => s + big[q * 3 + k], 0) / 4) ** (1 / 2.2)); const c = j.filter((q) => R.id[q] >= 0).length; mask[y * w + x] = Math.round(c * 63.75); depth[y * w + x] = Math.max(...j.map((q) => R.depth[q])) }
  return { W: w, H: h, rgb, mask, depth, to: (p) => { const s = cam.to(p); return [s[0] / 2, s[1] / 2, s[2]] }, perMetre: cam.k / 2 }
}
export const png = (s: Shot) => sharp(Buffer.from(s.rgb), { raw: { width: s.W, height: s.H, channels: 3 } })
/** Many pictures as one file, `wide` in a row, with words over them. */
export async function sheet(file: string, list: readonly { shot?: Shot; image?: Buffer; W?: number; H?: number; text?: string }[], wide = 4, scale = 1) {
  const w = Math.round((list[0].shot?.W ?? list[0].W!) * scale), h = Math.round((list[0].shot?.H ?? list[0].H!) * scale), rows = Math.ceil(list.length / wide)
  const tiles = await Promise.all(list.map(async (l, i) => ({ input: await sharp(l.shot ? await png(l.shot).png().toBuffer() : l.image!).resize(w, h, { fit: 'fill' }).composite(l.text ? [{ input: Buffer.from(`<svg width="${w}" height="26"><text x="8" y="19" font-family="Arial" font-size="16" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${l.text}</text></svg>`), left: 0, top: 0 }] : []).png().toBuffer(), left: i % wide * w, top: Math.floor(i / wide) * h })))
  await sharp({ create: { width: w * Math.min(wide, list.length), height: h * rows, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 90 }).toFile(file)
}
/** The twelve ways to look that count for the clay judgement. */
export const TWELVE: (Look & { name: string })[] = [['side', 90, 4], ['front three quarter', 45, 6], ['front', 0, 4], ['front right', -40, 14], ['other side', -90, 4], ['rear right', -135, 8], ['rear', 180, 4], ['rear left', 140, 14], ['low front', 25, -8], ['low rear', 155, -6], ['from above', 60, 40], ['far side high', -65, 24]].map(([name, turn, up]) => ({ name, turn, up, far: 9, high: 2.25, at: [0, 0.86, 0.14] })) as never
/** Two masks of the same size: share of the outline's area that only one of them has, and the mean and worst distance of the edges in metres. */
export function outline(a: Uint8Array, b: Uint8Array, W: number, H: number, perMetre: number) {
  let only = 0, all = 0; const edge = (m: Uint8Array) => { const l: [number, number][] = []; for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (m[i] > 127 && (m[i - 1] <= 127 || m[i + 1] <= 127 || m[i - W] <= 127 || m[i + W] <= 127)) l.push([x, y]) } return l }
  for (let i = 0; i < a.length; i++) { const p = a[i] > 127, q = b[i] > 127; if (p || q) all++; if (p !== q) only++ }
  const A = edge(a), B = edge(b), far = A.map(([x, y]) => { let d = 1e9; for (const [u, v] of B) { const e = (x - u) ** 2 + (y - v) ** 2; if (e < d) d = e } return Math.sqrt(d) / perMetre }).sort((p, q) => p - q)
  return { apart: only / all, mean: far.reduce((s, v) => s + v, 0) / far.length, most: far[Math.floor(far.length * 0.95)], worst: far[far.length - 1] }
}
