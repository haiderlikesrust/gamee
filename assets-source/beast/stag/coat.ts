// @ts-nocheck: the project forbids unchecked array access, which makes picture code unreadable.
/**
 * Paints the coat of the stag onto the atlas of stag.beast. Run from the project folder:
 *   npx tsx assets-source/beast/stag/coat.ts <folder with out-side.png and out-other.png> [folder for test pictures]
 * coat-colour.webp (1024): colour without light, alpha = tufts, how high the hair stands there.
 * coat-comb.webp (512): r, g = way of the hair in the atlas, b = length (root of length / 90 mm), alpha = 1 fur .. 0.5 bare and glossy.
 * Colours come from our own reference pictures: their light is taken out, single hairs are smoothed away, holes are filled with colours of the same place. Strands and tufts are laid anew along the hair.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import sharp from 'sharp'
import { unpack } from '../../../scripts/beast/pack'
import { long } from './shape'
import { his } from '../hind/shape'
import { mask, step } from '../../../scripts/beast/scan'

/** KIND=hind paints her: the same pictures, but no mane, no dark crest, and the grey brown of the body up to the ears. */
const HIND = process.env.KIND === 'hind', MANE = HIND ? 0 : 1
const [refs, out] = process.argv.slice(2), S = Number(process.env.SIZE ?? 2048), Z = S / 1024, here = new URL(HIND ? '../hind/' : '.', import.meta.url), u = unpack(readFileSync(new URL(HIND ? 'hind.beast' : 'stag.beast', here)))
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), soft = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }, mix = (a, b, t) => a + (b - a) * t
const lin = (v) => ((v / 255 + 0.055) / 1.055) ** 2.4, srgb = (v) => Math.round(255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)), hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16)))
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l) }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], lum = (c) => c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1

// ---- 1. What lies under every dot of the atlas: place, normal, open sky, kind of skin, part of the body. Only his left half, the right one uses the same dots.
const NAME = u.bones.map((b) => b.name), partOf = (i) => { const s = {}; for (let k = 0; k < 4; k++) { const n = NAME[u.bone[i * 4 + k]], p = /^ear/.test(n) ? 'ear' : /^(head|jaw|eye|lid)/.test(n) ? 'head' : /^tail/.test(n) ? 'tail' : /^(shin|cannon|pastern|hoof)H/.test(n) ? 'hind' : /^(forearm|cannon|pastern|hoof)F/.test(n) ? 'fore' : 'trunk'; s[p] = (s[p] ?? 0) + u.weight[i * 4 + k] } return s }
/** Hollows between the muscles, in millimetres under the smoothed skin (over about 6 and 14 cm): dust and shade gather there, ridges are rubbed pale. */
const hollow = (() => {
  const n = u.p.length / 3, first = new Map(), same = Array.from({ length: n }, (_, i) => { const k = [0, 1, 2].map((e) => Math.round(u.p[i * 3 + e] * 5000)).join(); if (!first.has(k)) first.set(k, i); return first.get(k) }), near = Array.from({ length: n }, () => new Set()), t = u.levels[0]
  for (let i = 0; i < t.length; i += 3) for (let e = 0; e < 3; e++) { const a = same[t[i + e]], b = same[t[i + (e + 1) % 3]]; near[a].add(b); near[b].add(a) }
  const out = new Float32Array(n); let q = Float32Array.from(u.p); for (let r = 1; r <= 22; r++) { const w = q.slice(); for (let i = 0; i < n; i++) if (near[i].size) for (let k = 0; k < 3; k++) { let s = 0; for (const j of near[i]) s += q[j * 3 + k]; w[i * 3 + k] = s / near[i].size * 0.7 + q[i * 3 + k] * 0.3 } q = w; if (r === 5 || r === 22) for (let i = 0; i < n; i++) { const a = same[i]; let s = 0; for (let k = 0; k < 3; k++) s += (q[a * 3 + k] - u.p[a * 3 + k]) * u.n[i * 3 + k]; out[i] += s * 1000 * (r === 5 ? 1 : 0.22) } }
  return out
})()
const N = S * S, hol = new Float32Array(S * S), P = new Float32Array(N * 3), M = new Float32Array(N * 3), A = new Float32Array(N), K = new Float32Array(N * 6), W = new Float32Array(N * 5), TU = new Float32Array(N * 3), TV = new Float32Array(N * 3), own = new Uint8Array(N), parts = ['ear', 'head', 'tail', 'hind', 'fore'], PW = Array.from({ length: u.p.length / 3 }, (_, i) => { const s = partOf(i); return parts.map((k) => (s[k] ?? 0) / 255) })
for (let t = 0; t < u.levels[0].length; t += 3) {
  const v = [0, 1, 2].map((k) => u.levels[0][t + k]); if (v.reduce((s, i) => s + u.p[i * 3], 0) < 0) continue
  const q = v.map((i) => [u.uv[i * 2] * S, u.uv[i * 2 + 1] * S]), ux = q[1][0] - q[0][0], uy = q[1][1] - q[0][1], vx = q[2][0] - q[0][0], vy = q[2][1] - q[0][1], d = ux * vy - uy * vx; if (Math.abs(d) < 1e-9) continue
  const e = [1, 2].map((k) => [0, 1, 2].map((c) => u.p[v[k] * 3 + c] - u.p[v[0] * 3 + c])), du = [0, 1, 2].map((c) => (e[0][c] * vy - e[1][c] * uy) / d * S), dv = [0, 1, 2].map((c) => (e[1][c] * ux - e[0][c] * vx) / d * S)
  const pad = 0.75, x0 = Math.max(0, Math.floor(Math.min(...q.map((a) => a[0])) - pad)), x1 = Math.min(S - 1, Math.ceil(Math.max(...q.map((a) => a[0])) + pad)), y0 = Math.max(0, Math.floor(Math.min(...q.map((a) => a[1])) - pad)), y1 = Math.min(S - 1, Math.ceil(Math.max(...q.map((a) => a[1])) + pad))
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + 0.5 - q[0][0], py = y + 0.5 - q[0][1], b = (px * vy - py * vx) / d, c = (ux * py - uy * px) / d, a = 1 - b - c, inside = Math.min(a, b, c), o = y * S + x, slack = 1.2 / Math.max(1, Math.sqrt(Math.abs(d))); if (inside < -slack || (own[o] && inside < 0)) continue
    const w = [a, b, c].map((k) => clamp(k)), l = w[0] + w[1] + w[2], g = (arr, n, k) => (arr[v[0] * n + k] * w[0] + arr[v[1] * n + k] * w[1] + arr[v[2] * n + k] * w[2]) / l
    own[o] = inside >= 0 ? 2 : 1; const nn = unit([g(u.n, 3, 0), g(u.n, 3, 1), g(u.n, 3, 2)]); for (let k = 0; k < 3; k++) { P[o * 3 + k] = k < 2 ? g(u.p, 3, k) : long(g(u.p, 3, k)); M[o * 3 + k] = nn[k]; TU[o * 3 + k] = du[k]; TV[o * 3 + k] = dv[k] } A[o] = g(u.shade, 1, 0) / 255; hol[o] = g(hollow, 1, 0)
    for (let k = 0; k < 6; k++) K[o * 6 + k] = v.reduce((s, i, j) => s + (u.look[i] === k ? w[j] / l : 0), 0); for (let k = 0; k < 5; k++) W[o * 5 + k] = v.reduce((s, i, j) => s + PW[i][k] * w[j] / l, 0); if (HIND) { const q = his([g(u.p, 3, 0), g(u.p, 3, 1), g(u.p, 3, 2)], W[o * 5 + 1]); P[o * 3] = q[0]; P[o * 3 + 1] = q[1]; P[o * 3 + 2] = long(q[2]) }
  }
}

// Kinds of skin meet softly: 5 mm wide borders instead of the zigzag of the triangles.
for (let r = 0; r < 16; r++) for (const step of [Z, S * Z]) { const B = K.slice(); for (let o = 0; o < N; o++) { if (!own[o]) continue; for (let i = 0; i < 6; i++) { if (r > 4 && i !== 4) continue; let s = 0, n = 0; for (const q of [o - step, o, o + step]) if (q >= 0 && q < N && own[q]) { s += B[q * 6 + i]; n++ } K[o * 6 + i] = s / n } } }

// ---- 2. The reference pictures, their light taken out.
const load = async (f) => { const m = await mask(f), { data } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { ...m, rgb: data } }
const side = await load(refs + '/out-side.png'), other = await load(refs + '/out-other.png')
/** Colour with a soft brush that touches only the animal, r dots wide. */
const brush = (pic, x, y, r) => { let s = 0; const c = [0, 0, 0], R = Math.ceil(r * 2); for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const X = Math.round(x) + i, Y = Math.round(y) + j; if (X < 3 || Y < 3 || X >= pic.W - 3 || Y >= pic.H - 3) continue; const o = Y * pic.W + X; if (!pic.m[o] || !pic.m[o - 3] || !pic.m[o + 3] || !pic.m[o - 3 * pic.W] || !pic.m[o + 3 * pic.W]) continue; const g = Math.exp(-((X - x) ** 2 + (Y - y) ** 2) / (r * r)); s += g; for (let k = 0; k < 3; k++) c[k] += lin(pic.rgb[o * 3 + k]) * g } return s > 0.35 ? [c.map((v) => v / s), Math.min(1, s / (r * r * 1.6))] : null }
const front = [[-0.80, -0.765], [-0.585, -0.555], [-0.445, -0.40], [-0.10, -0.10], [0.32, 0.27], [0.485, 0.42], [0.70, 0.575], [0.84, 0.775], [0.955, 0.87], [1.40, 1.315]], crest = [[-0.80, -0.765], [-0.585, -0.555], [-0.445, -0.40], [-0.10, -0.10], [0.32, 0.27], [0.485, 0.43], [0.715, 0.66], [0.90, 0.82], [0.955, 0.87], [1.40, 1.315]]
const inSide = (p, w) => { // place in the side picture: head as drawn, trunk stretched back, near fore leg by its own axis
  const [, y, z] = p, k = clamp((y - 1.05) / 0.15), up = z > 0.72 ? 0.015 * Math.min(1, (z - 0.72) / 0.2) : 0, t = [818.6 - (step(front, z) * (1 - k) + step(crest, z) * k) * 551, 966 - (y - up) * 551], h = [818.6 - (z - 0.085) * 551, 966 - (y - 0.015) * 551], head = soft(0.3, 0.9, w[1])
  const leg = z > 0.2 ? 1 - soft(0.60, 0.80, y) : 0, axis = step([[0, 635], [0.05, 640], [0.12, 652], [0.42, 650], [0.70, 655]], y), l = [axis - (z - step([[0, 0.52], [0.05, 0.515], [0.12, 0.478], [0.42, 0.486], [0.70, 0.49]], y)) * 551 * 0.9, 966 - y * 551]
  return [0, 1].map((i) => mix(mix(t[i], h[i], head), l[i], leg)) }
const C = { back: hex('#7d4a2b'), side: hex('#8e5a36'), belly: hex('#a5896a'), neck: hex('#6d5441'), crest: hex('#3b2a20'), leg: hex('#7b6450'), inner: hex('#9a8066'), rump: hex('#d6bfa0'), edge: hex('#3a2a20'), tail: hex('#96714c'), throat: hex('#8c7864'), nose: hex('#171414'), hoof: hex('#4a443d'), wet: hex('#1c1311'), lid: hex('#17110e'), chin: hex('#c9bba4'), ear: hex('#6b5342'), earIn: hex('#e2d6c4'), horn: hex('#4b382a') }
const H1 = HIND ? { side: hex('#7e6248'), back: hex('#654c37'), low: hex('#978064'), neck: hex('#745b44'), leg: hex('#74685a'), face: hex('#7a6753') } : { side: hex('#7c5a3e'), back: hex('#62442f'), low: hex('#8c7355'), neck: hex('#54422f'), leg: hex('#6d6256'), face: hex('#736252') }
const noise = (() => { const h = (x, y, z) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295 }; return (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), a = x - i, b = y - j, c = z - k, f = a * a * (3 - 2 * a), g = b * b * (3 - 2 * b), e = c * c * (3 - 2 * c); let s = 0; for (let q = 0; q < 8; q++) s += h(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2)) * (q & 1 ? f : 1 - f) * (q & 2 ? g : 1 - g) * (q & 4 ? e : 1 - e); return s } })()

/** Where on the animal: shares of the parts that matter for hair and colour. */
const where = (o) => {
  const p = [P[o * 3], P[o * 3 + 1], P[o * 3 + 2]], n = [M[o * 3], M[o * 3 + 1], M[o * 3 + 2]], w = Array.from(W.subarray(o * 5, o * 5 + 5)), k = Array.from(K.subarray(o * 6, o * 6 + 6)), [x, y, z] = p, wob = (noise(x * 9 + 3, y * 9, z * 9) - 0.5)
  const trunk = clamp(1 - w[0] - w[1] - w[2] - w[3] - w[4]), T = clamp(((y - 1.02) * 0.51 + (z - 0.50) * 0.36) / 0.39) // along the neck, 0 at the shoulders, 1 behind the jaw
  const neck = trunk * soft(0.50, 0.66, z + (y - 1.02) * 0.25) + w[1] * 0, legs = 1 - soft(0.52, 0.84, y + wob * 0.06), down = soft(0.25, 0.75, -n[1])
  const patch = z < -0.45 ? soft(-0.02, 0.022, wide(y) + wob * 0.03 - Math.abs(x)) * soft(-0.655, -0.71, z + wob * 0.02) * soft(0.78, 0.86, y) : 0
  const hue = trunk * soft(0.34, 0.80, z + (y - 1.02) * 0.25 + wob * 0.16), jaw = soft(0.52, 1.0, T + wob * 0.12)
  return { p, n, w, k, x, y, z, wob, trunk, T, neck, hue, jaw, legs, down, patch, open: A[o] }
}
/** Half width of the pale patch at a height, from the picture of the rear. */
const wide = (y) => step([[0.60, 0.018], [0.78, 0.032], [0.90, 0.055], [1.00, 0.085], [1.10, 0.105], [1.16, 0.095], [1.21, 0.045], [1.26, 0]], y)

// ---- 3. Length and way of the hair.
const hair = (q) => {
  const { y, z, x, n, w, legs, down, patch, trunk, k, T, jaw, hue, p } = q, neck = mix(q.neck, hue, 0.6); let L = mix(23, 25, soft(1.0, 1.2, y)); const N = neck * (1 - soft(0.9, 1, T))
  L = mix(L, 24, down * soft(0.70, 0.78, y) * (z < 0.35 ? 1 : 0)); L = mix(L, 30, patch); const under = soft(-0.2, 0.8, n[2] * 0.8 - n[1] * 0.6)
  L = mix(L, HIND ? mix(24, 20, jaw) : mix(mix(34, 46, under), mix(30, 56, under), soft(0.1, 0.5, T)) * mix(1, 0.46, jaw), neck); L = mix(L, HIND ? 27 : 40, trunk * soft(0.3, 0.8, n[2]) * soft(0.40, 0.56, z))
  if (y < 0.86) { const leg = step([[0, 6], [0.07, 8], [0.12, 7], [0.18, 4.5], [0.38, 5], [0.50, 7], [0.62, 12], [0.86, 21]], y) + (y < 0.16 && y > 0.05 && n[2] < -0.3 ? 5 : 0); L = mix(L, leg, Math.max(legs, w[3], w[4])) }
  const a = clamp((z - 0.84) / 0.40), face = step([[0, 20], [0.18, 12], [0.35, 7.5], [0.6, 4.5], [0.85, 3], [1, 2]], a) + 5 * soft(1.50, 1.60, y) * (1 - soft(0.1, 0.45, a)); L = mix(L, face, soft(0.35, 0.95, w[1]))
  L = mix(L, 38, w[2]); L = mix(L, mix(8, 30, k[4] * soft(1.75, 1.60, y)), soft(0.2, 0.7, w[0])); return L * clamp(1 - (k[1] + k[2] + k[3]) * 1.6 - k[5] * 0.15) }
const comb = (q) => {
  const { x, y, z, n, w, neck, legs, patch, trunk, k, T, p } = q, s = [0, 0, 0], put = (v, a) => { const e = unit(v); for (let i = 0; i < 3; i++) s[i] += e[i] * a }, top = soft(0.5, 0.95, n[1]), N = neck
  put([0.12 * x / 0.2, -0.45 * (1 - top), -1], trunk * (1 - N) + 1e-3); put([0, -0.92, -0.42 - 0.3 * top], N * 1.2)
  put([0, -1, -0.10], soft(-0.60, -0.74, z) * trunk * 2.2 * (1 - top)); put([0, -1, -0.25], Math.max(legs, w[3], w[4]) * 2.5); put([0, -1, -0.35], trunk * soft(0.5, 0.9, n[2]) * 1.2 * (z > 0.3 ? 1 : 0))
  if (z < -0.35 && y > 0.7 && y < 1.1) put([0, -1, -0.35], trunk * 0.8 * soft(-0.35, -0.55, z))
  put([-0.2 * Math.sign(x), 0.0, -1], trunk * soft(0.6, 0.95, -n[1]) * 1.5)
  const a = clamp((z - 0.84) / 0.40), cheek = soft(1.52, 1.42, y); put([0.10, mix(0.62, -0.30, cheek), -0.80], w[1] * 3); if (y > 1.55 && z < 0.95) put([0.1, 0.05, -1], w[1] * 3)
  put([0, -1, -0.12], w[2] * 4); if (w[0] > 0.2) { const e = unit([0.45, 0.88, 0.05]); put(k[4] > 0.4 ? [e[0], e[1], e[2] + (z > 0.81 ? 0.7 : -0.7)] : e, w[0] * 5) }
  const turn = (noise(x * 7 + 9, y * 7, z * 7 + 4) - 0.5) * 0.9 * (1 - 0.6 * w[1]), d = dot(s, n), t = unit(s.map((v, i) => v - d * n[i])), c = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]]
  return unit(t.map((v, i) => v * Math.cos(turn) + c[i] * Math.sin(turn))) }

/** Colour of the pictures at a dot, each where it looks straight at the skin, and how sure it is. */
const seen = new Float32Array(N * 4), pictures = (o, q) => {
  const { p, n, w, x, y, z, legs, open } = q, shine = (0.60 + 0.40 * (0.5 + 0.5 * n[1])) * mix(0.62, 1, open) / 0.72, face = soft(0.4, 0.9, w[1]) * (1 - w[0]), r = mix(4.2, 1.15, face); let s = 0; const sum = [0, 0, 0]
  const add = (hit, a) => { if (!hit || a <= 0) return; a *= hit[1]; s += a; hit[0].forEach((v, i) => { sum[i] += v / shine * a }) }
  if (w[0] > 0.4 || w[2] > 0.5) return
  add(brush(side, ...inSide(p, w), r), soft(0.30, 0.75, n[0]) * soft(0.05, 0.10, y) * (y < 0.86 && (w[3] + w[4] + legs) > 0.6 ? 0.75 : 1) * (1 - soft(-0.60, -0.68, z) * soft(0.72, 0.84, y)))
  if (z > 0.35 && y > 0.75) add(brush(other, 235 + x * 505, 932 - (y - 0.01) * 512, r * 0.93), face > 0.3 ? soft(0.15, 0.55, n[2]) * 1.5 : soft(0.55, 0.85, n[2]) * 0.8)
  if (z < -0.42 && y > 0.62) add(brush(other, 633 - x * 540, 932 - (y + 0.03) * 512, r * 0.8), soft(0.35, 0.8, -n[2]) * 1.4)
  if (s > 0.02) seen.set([...sum.map((v) => v / s), clamp(s * 1.6)], o * 4)
}
/** What no picture shows gets the colour of what lies nearest to it. */
const cells = new Map(), cell = 0.035, kp = (a, b, c) => (a + 99) * 1e6 + (b + 99) * 1e3 + c + 99
for (let o = 0; o < N; o++) if (own[o]) { pictures(o, where(o)); if (seen[o * 4 + 3] > 0.6 && o % (7 * Z * Z) === 0) { const k = kp(...[0, 1, 2].map((i) => Math.floor(P[o * 3 + i] / cell))); (cells.get(k) ?? cells.set(k, []).get(k)).push(o) } }
const about = (p) => { let s = 0; const c = [0, 0, 0], g = p.map((v) => Math.floor(v / cell)); for (let R = 1; R < 4 && s < 0.5; R++) { s = 0; c.fill(0); for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let e = -R; e <= R; e++) for (const o of cells.get(kp(g[0] + a, g[1] + b, g[2] + e)) ?? []) { const d = (P[o * 3] - p[0]) ** 2 + (P[o * 3 + 1] - p[1]) ** 2 + (P[o * 3 + 2] - p[2]) ** 2, f = Math.exp(-d / (0.024 * R) ** 2); s += f; for (let i = 0; i < 3; i++) c[i] += seen[o * 4 + i] * f } } return s > 0.05 ? c.map((v) => v / s) : null }

// The way of the hair, smoothed over 2 cm so that no whirl is left where two rules meet.
const D3 = new Float32Array(N * 3); for (let o = 0; o < N; o++) if (own[o]) D3.set(comb(where(o)), o * 3)
for (let r = 0; r < 14; r++) for (const step of [Z, S * Z]) { const B = D3.slice(); for (let o = 0; o < N; o++) { if (!own[o]) continue; const c = [0, 0, 0]; for (let k = -2; k <= 2; k++) { const q = o + k * step; if (q < 0 || q >= N || !own[q] || Math.hypot(P[q * 3] - P[o * 3], P[q * 3 + 1] - P[o * 3 + 1], P[q * 3 + 2] - P[o * 3 + 2]) > 0.012) continue; for (let i = 0; i < 3; i++) c[i] += B[q * 3 + i] } const l = Math.hypot(...c); if (l > 0.05) for (let i = 0; i < 3; i++) D3[o * 3 + i] = c[i] / l } }

// ---- 4. Paint.
const rgb = new Float32Array(N * 3), tuft = new Float32Array(N), len = new Float32Array(N), way = new Float32Array(N * 2), bare = new Float32Array(N), done = new Uint8Array(N), fine = new Float32Array(N); let holes = 0, all = 0
for (let o = 0; o < N; o++) {
  if (!own[o]) continue; const q = where(o), { p, n, w, k, x, y, z, wob, trunk, neck, hue, jaw, legs, down, patch, T, open } = q; all++; done[o] = 1
  const d = [0, 1, 2].map((i) => D3[o * 3 + i]), L = hair(q); { const a = dot(d, n), e = unit(d.map((v, i) => v - a * n[i])); for (let i = 0; i < 3; i++) d[i] = e[i] } len[o] = L; bare[o] = clamp(k[1] * 0.75 + k[2] * 0.5 + k[3])
  { const a = TU.subarray(o * 3, o * 3 + 3), b = TV.subarray(o * 3, o * 3 + 3), aa = dot(a, a), bb = dot(b, b), ab = dot(a, b), da = dot(d, a), db = dot(d, b), det = aa * bb - ab * ab || 1, U = (da * bb - db * ab) / det, V = (db * aa - da * ab) / det, l = Math.hypot(U, V) || 1; way[o * 2] = U / l; way[o * 2 + 1] = V / l }
  // Own palette: fills what no picture shows, top and belly.
  let c = C.side.map((v, i) => mix(mix(v, C.back[i], soft(1.02, 1.2, y + wob * 0.08)), C.belly[i], down * soft(0.55, 0.75, y))); const to = (a, t) => { t = clamp(t); c = c.map((v, i) => mix(v, a[i], t)) }
  to(C.neck, hue); to(C.leg, Math.max(legs, w[3], w[4])); to(C.inner, Math.max(legs, w[3], w[4]) * soft(0.0, 0.8, -n[0]) * soft(0.25, 0.6, y)); to(hex('#6d523f'), soft(0.35, 0.9, w[1])); to(C.throat, soft(0.35, 0.9, w[1]) * down); to(C.rump, patch)
  const face = soft(0.4, 0.9, w[1]) * (1 - w[0]), sure = seen[o * 4 + 3]
  if (sure < 0.98 && w[0] < 0.4 && w[2] < 0.5) { const a = about(p); if (a) to(a, 0.7) } if (sure) to(Array.from(seen.subarray(o * 4, o * 4 + 3)), sure * (1 - 0.35 * patch) * (1 - (1 - MANE) * Math.max(hue, neck))); else holes++
  // What a real one has and the pictures show too weakly or not at all.
  // Light and dark come from the pictures, the hue is that of an autumn stag: fox brown on the side, grey brown on neck and legs, no orange and no pink.
  const big = noise(x * 5 + 7, y * 6, z * 5) - 0.5, leg = Math.max(legs, w[3], w[4]), aim = [0, 1, 2].map((i) => mix(mix(mix(mix(H1.low[i], H1.side[i], soft(0.76, 0.96, y)), H1.back[i], soft(1.06, 1.22, y + wob * 0.06)), mix(H1.neck[i], H1.face[i], jaw * 0.7), hue), mix(H1.leg[i], H1.face[i], face), Math.max(leg, face))), k1 = mix(1, clamp(lum(c) / lum(aim), 0.5, 1.6), mix(0.12, 0.42, face))
  if (w[0] < 0.4 && w[2] < 0.5) { const t = 0.80 * (1 - patch) * (1 - 0.6 * k[1]); const spot = noise(x * 13 + z * 4, y * 15 + 5, z * 9) - 0.5, grey = noise(x * 8 + 31, y * 11 + z * 5, z * 6 + 2) - 0.5; c = c.map((v, i) => mix(v, aim[i] * k1, Math.max(t, 0.94 * trunk * (1 - patch))) * (1 + big * 0.10 + spot * 0.08 * trunk) * (1 + grey * [0.05, -0.01, -0.08][i] * trunk)) }
  // Pale and thin where the leg rubs: behind the elbow and in the fold of the flank. Dark where the mane hangs.
  { const e = Math.exp(-(((y - 0.735) / 0.075) ** 2) - ((z - 0.255) / 0.10) ** 2) + Math.exp(-(((y - 0.80) / 0.06) ** 2) - ((z + 0.36) / 0.09) ** 2) * 0.8; to(hex('#b19a7c'), clamp(e) * trunk * 0.62 * (1 - neck)); to(hex('#47352a'), neck * soft(0.0, 0.8, n[2] - n[1] * 0.4) * soft(0.98, 0.6, T) * 0.6 * MANE) }
  const mid = Math.exp(-((x / 0.028) ** 2)); to(C.crest, neck * soft(0.2, 0.8, n[1] * 0.8 - n[2] * 0.55) * Math.exp(-((x / 0.05) ** 2)) * mix(0.28, 0.62, MANE) * (0.7 + wob)); to(C.crest, trunk * (1 - neck) * mid * soft(0.6, 0.95, n[1]) * soft(-0.62, -0.40, z) * 0.38)
  if (z < -0.42) { const e = Math.abs(x) - wide(y); to(C.edge, soft(-0.60, -0.68, z) * soft(0.76, 0.9, y) * soft(1.20, 1.12, y) * Math.exp(-(((e - 0.026) / 0.021) ** 2)) * 0.62); to(C.rump, patch * 0.45) }
  to(C.belly, trunk * (1 - neck) * soft(0.35, 0.85, -n[1]) * soft(0.60, 0.70, y) * (z > 0.36 ? 0.2 : 0.48)); to(C.inner, (legs + w[3] + w[4]) * soft(0.2, 0.9, -n[0]) * soft(0.35, 0.66, y) * 0.4)
  if (neck > 0.2) to(C.throat, neck * soft(0.72, 1, T) * soft(0.45, 0.95, n[2] * 0.5 - n[1]) * 0.55)
  if (w[2] > 0.3) { c = C.tail.map((v, i) => mix(v, C.rump[i], 0.12 + 0.75 * Math.max(soft(0.012, 0.030, Math.abs(x)), soft(0.2, -0.5, -n[2])))); to(C.edge, soft(1.06, 1.12, y) * soft(0.2, 0.8, -n[2]) * 0.35) }
  if (w[0] > 0.3) { const e = soft(1.56, 1.72, y); const inner = soft(0.15, 0.85, k[4] + (noise(x * 160, y * 160, z * 160) - 0.5) * 0.5); c = C.ear.map((v, i) => mix(mix(v * 1.15, C.crest[i], e * 0.45), mix(hex('#c4b196')[i] * 1.05, C.neck[i], 0.25 * soft(0.35, 0.8, noise(x * 60, y * 30, z * 60)) + 0.2 * e + 0.55 * soft(0.75, 0.35, open)), inner)) }
  if (face > 0.3) { const a = clamp((z - 0.84) / 0.40); to(C.chin, face * soft(0.80, 0.92, a) * soft(1.405, 1.385, y) * 0.85) }
  if (y < 0.16) to(C.crest, soft(0.16, 0.06, y) * 0.22)
  if (face > 0.3) to(hex('#80604a'), face * soft(1.185, 1.205, z) * soft(1.40, 1.415, y) * 0.75); { const cold = soft(0.62, 0.85, c[2] / c[0]) * face; to(hex('#7b5e49'), cold * 0.9) } { const dark = sure > 0.3 ? clamp(lum(seen.subarray(o * 4, o * 4 + 3)) / 0.045, 0.22, 1.25) : 0.9; to(C.nose.map((v) => v * dark), soft(0.32, 0.60, k[1] + (noise(x * 300, y * 300, z * 300) - 0.5) * 0.25)) }; to(C.hoof, soft(0.1, 0.6, k[2])); to(y < 1.356 ? C.wet.map((v, i) => mix(hex('#33201c')[i], v, soft(0.25, 0.55, open))) : C.wet, soft(0.35, 0.95, k[3]) * (y < 1.42 ? mix(0.15, 1, soft(1.10, 1.155, z)) : 1)); to(C.crest, k[5] * 0.35); { const h = hol[o], m = trunk + 0.6 * (w[3] + w[4]) + 0.35 * face; c = c.map((v) => v * mix(1, clamp(1 - h * (h > 0 ? 0.028 : 0.032) * (1 - 0.72 * trunk), 0.80, 1.16), clamp(m))) }
  if (face > 0.3) { // pale round the eye and behind the nose, dark on forehead and bridge
    const e = Math.hypot(Math.abs(x) - 0.0715, y - 1.512, z - 0.940), a = clamp((z - 0.84) / 0.40); c = c.map((v, i) => mix(v, hex('#94806a')[i], face * soft(0.054, 0.038, e) * soft(0.034, 0.041, e) * 0.34 * (y > 1.512 ? 1 : 0.7))); c = c.map((v, i) => mix(v, hex('#241912')[i], face * soft(0.033, 0.024, e + wob * 0.004) * 0.88 * (1 - k[3]))); { const u = clamp(((z - 0.957) * 0.55 - (y - 1.503) * 0.83) / 0.05), gx = z - 0.957 - u * 0.028, gy = y - 1.503 + u * 0.042; c = c.map((v, i) => mix(v, hex('#2b1e17')[i], face * Math.exp(-(gx * gx + gy * gy) / mix(0.000024, 0.000011, u)) * 0.92 * (1 - u * 0.35))) }; c = c.map((v, i) => mix(v, hex('#3f3026')[i], face * soft(0.45, 0.9, n[1]) * soft(0.85, 0.55, a) * 0.62)); c = c.map((v, i) => mix(v, hex('#a3917c')[i], face * soft(0.70, 0.80, a) * soft(0.99, 0.93, a) * soft(1.44, 1.415, y) * 0.75 * (1 - k[1]) * (1 - k[3]))) }
  rgb.set(c, o * 3)
  // Single strands: noise drawn out along the hair, seamless because it is asked in space.
  let fs = 0, f = 0; const F = mix(1.0, 0.55, face + w[0] * 0.5), fa = 270 / F, H = Math.max(9, L) / 1000, X = x * 0.80 + y * 0.36 + z * 0.48, Y = -0.6 * x + 0.48 * y + 0.64 * z, ZZ = -0.8 * y + 0.6 * z, E = [d[0] * 0.80 + d[1] * 0.36 + d[2] * 0.48, -0.6 * d[0] + 0.48 * d[1] + 0.64 * d[2], -0.8 * d[1] + 0.6 * d[2]] /* turned, so that the grid of the noise never beats with the dots */
  for (let i = -7; i <= 7; i++) { const m = i / 7, g = 1 - m * m * 0.8, h1 = m * H * 0.5; f += noise((X + E[0] * h1) * fa, (Y + E[1] * h1) * fa, (ZZ + E[2] * h1) * fa) * g; fs += g }
  fine[o] = f / fs - 0.5
}

/**
 * Tufts: hairs that stick together to pointed tongues, each lying over the root of the next like shingles. That is what a coat is seen by from two to twenty metres:
 * pale tips, a dark gap behind every tip, every tongue in its own tone. Laid in space, not in the atlas, so they run over its seams.
 */
const top = new Float32Array(N).fill(-1), up = new Float32Array(N), side2 = new Float32Array(N), tone = new Float32Array(N), warm = new Float32Array(N); {
  const cell = 0.010, dims = [40, 200, 220], low = [-0.02, -0.01, -0.95], key = (a, b, c) => a + dims[0] * (b + dims[1] * c), count = new Int32Array(dims[0] * dims[1] * dims[2] + 1), of = (o) => key(...[0, 1, 2].map((i) => Math.min(dims[i] - 1, Math.max(0, Math.floor((P[o * 3 + i] - low[i]) / cell)))))
  const where1 = new Int32Array(N); for (let o = 0; o < N; o++) if (own[o]) count[(where1[o] = of(o)) + 1]++; for (let i = 1; i < count.length; i++) count[i] += count[i - 1]; const fill = count.slice(), list = new Int32Array(count[count.length - 1]); for (let o = 0; o < N; o++) if (own[o]) list[fill[where1[o]]++] = o
  let seed = 4711; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, area = (o) => { const a = TU.subarray(o * 3, o * 3 + 3), b = TV.subarray(o * 3, o * 3 + 3); return Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / N }
  // Each dot throws the dice for a tongue that grows out of it: about four lie over every place.
  let laid = 0; for (let o = 0; o < N; o++) {
    if (own[o] !== 2) continue; const L = len[o]; if (L < 1.5 || bare[o] > 0.4) continue; const size = Math.min(0.058, 0.0055 + L / 1000 * (L > 30 ? 1.2 : 0.98)), wide1 = size * (0.115 + 0.03 * (size > 0.045 ? 1 : 0)) , p = area(o) * 4.2 / (size * wide1 * 1.3); if (rnd() > p) continue; laid++
    const l = size * (0.7 + 0.6 * rnd()), w = wide1 * (0.65 + 0.8 * rnd()), bend = (rnd() - 0.5) * 0.35, turn = (rnd() - 0.5) * 0.5, base = rnd() * 0.45, tn = rnd() - 0.5, wm = rnd() - 0.5, id = rnd() * 100, n = [M[o * 3], M[o * 3 + 1], M[o * 3 + 2]], d0 = [D3[o * 3], D3[o * 3 + 1], D3[o * 3 + 2]], dd = dot(d0, n), e = unit(d0.map((v, i) => v - dd * n[i])), c = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]], d = e.map((v, i) => v * Math.cos(turn) + c[i] * Math.sin(turn)), x1 = [n[1] * d[2] - n[2] * d[1], n[2] * d[0] - n[0] * d[2], n[0] * d[1] - n[1] * d[0]], p0 = [P[o * 3], P[o * 3 + 1], P[o * 3 + 2]], p1 = p0.map((v, i) => v + d[i] * l), m = w + 0.004
    const g0 = [0, 1, 2].map((i) => Math.min(dims[i] - 1, Math.max(0, Math.floor((Math.min(p0[i], p1[i]) - m - low[i]) / cell)))), g1 = [0, 1, 2].map((i) => Math.min(dims[i] - 1, Math.max(0, Math.floor((Math.max(p0[i], p1[i]) + m - low[i]) / cell))))
    for (let gz = g0[2]; gz <= g1[2]; gz++) for (let gy = g0[1]; gy <= g1[1]; gy++) for (let gx = g0[0]; gx <= g1[0]; gx++) { const k = key(gx, gy, gz); for (let j = count[k]; j < count[k + 1]; j++) {
      const q = list[j], vx = P[q * 3] - p0[0], vy = P[q * 3 + 1] - p0[1], vz = P[q * 3 + 2] - p0[2], u = (vx * d[0] + vy * d[1] + vz * d[2]) / l; if (u < 0 || u > 1) continue
      const off = vx * n[0] + vy * n[1] + vz * n[2]; if (off > 0.02 || off < -0.02 || M[q * 3] * n[0] + M[q * 3 + 1] * n[1] + M[q * 3 + 2] * n[2] < 0.4) continue; const a = (vx * x1[0] + vy * x1[1] + vz * x1[2]) / w - bend * u * u * 3, half = 1.05 * Math.pow(Math.max(0, 1 - u), 0.55) * (0.55 + 0.9 * Math.min(1, u * 2.5)); if (Math.abs(a) > half) continue
      const frayed = noise(a * 2.6 + id, id * 1.7, 3) * 0.55 * u, h = base + u * 0.95 - (a / half) ** 2 * 0.22 - frayed; if (h <= top[q]) continue; top[q] = h; up[q] = u; side2[q] = Math.abs(a) / half; tone[q] = tn + (noise(a * 3.1 + id, u * 1.2, 9) - 0.5) * 0.9; warm[q] = wm } }
  }
  console.log('tongues', laid)
}
for (let o = 0; o < N; o++) {
  if (!own[o]) continue; const L = len[o], force = soft(1.5, 14, L) * 0.55 + 0.45, on = top[o] >= 0 ? 1 : 0, tip = on ? soft(0.05, 0.95, up[o]) : 0.3, h = on ? clamp(top[o] / 1.25) : 0.35
  tuft[o] = clamp(0.5 + fine[o] * 1.5 * mix(0.5, 1, soft(5, 20, L)) + (h - 0.55) * 1.15 * force)
  const m = 1 + force * (1 - bare[o]) * (mix(-0.26, 0.17, tip) - 0.12 * soft(0.55, 1, side2[o]) * on + tone[o] * 0.25 + fine[o] * 0.45), y = warm[o] * 0.12 * force * (1 - bare[o]); rgb[o * 3] *= m * (1 + y * 0.6); rgb[o * 3 + 1] *= m; rgb[o * 3 + 2] *= m * (1 - y)
}
// ---- 5. Bleed over the edges of the pieces, then write.
const bleed = (arr, n, S, on, rounds = 10) => { let live = Uint8Array.from(on); for (let r = 0; r < rounds; r++) { const next = live.slice(); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = y * S + x; if (live[o]) continue; let s = 0; const c = Array(n).fill(0); for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= S || Y >= S) continue; const q = Y * S + X; if (!live[q]) continue; s++; for (let k = 0; k < n; k++) c[k] += arr[q * n + k] } if (s) { for (let k = 0; k < n; k++) arr[o * n + k] = c[k] / s; next[o] = 1 } } live = next } return live }
bleed(rgb, 3, S, done); bleed(tuft, 1, S, done); const H = 512, Q = S / H, half = (arr, n) => { const r = new Float32Array(H * H * n), on = new Uint8Array(H * H); for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) { let s = 0; for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) { const o = (y * Q + j) * S + x * Q + i; if (!done[o]) continue; s++; for (let k = 0; k < n; k++) r[(y * H + x) * n + k] += arr[o * n + k] } if (s) { on[y * H + x] = 1; for (let k = 0; k < n; k++) r[(y * H + x) * n + k] /= s } } bleed(r, n, H, on, 6); return r }
const colour = Buffer.alloc(N * 4), mean = [0, 0, 0]; let count = 0; for (let o = 0; o < N; o++) { for (let k = 0; k < 3; k++) { colour[o * 4 + k] = srgb(rgb[o * 3 + k]); if (done[o]) mean[k] += rgb[o * 3 + k] } count += done[o]; colour[o * 4 + 3] = Math.round(8 + 247 * tuft[o]) }
const w2 = half(way, 2), l2 = half(len, 1), b2 = half(bare, 1), cb = Buffer.alloc(H * H * 4); for (let o = 0; o < H * H; o++) { cb[o * 4] = Math.round(127.5 + 127 * w2[o * 2]); cb[o * 4 + 1] = Math.round(127.5 + 127 * w2[o * 2 + 1]); cb[o * 4 + 2] = Math.round(255 * Math.sqrt(clamp(l2[o] / 90))); cb[o * 4 + 3] = Math.round(255 - 127 * clamp(b2[o])) }
const a = await sharp(colour, { raw: { width: S, height: S, channels: 4 } }).webp({ quality: HIND ? 82 : 88, alphaQuality: 75, exact: true, effort: 6 }).toBuffer(), b = await sharp(cb, { raw: { width: H, height: H, channels: 4 } }).webp({ quality: 92, alphaQuality: 80, exact: true, effort: 6 }).toBuffer(); writeFileSync(new URL('coat-colour.webp', here), a); writeFileSync(new URL('coat-comb.webp', here), b)
console.log('KB', a.length >> 10, b.length >> 10, 'dots', all, 'without a picture', holes, 'mean colour', mean.map((v) => srgb(v / count)))
if (out) { mkdirSync(out, { recursive: true }); await sharp(colour, { raw: { width: S, height: S, channels: 4 } }).removeAlpha().png().toFile(out + '/coat-colour.png'); await sharp(Buffer.from(colour.filter((_, i) => i % 4 === 3)), { raw: { width: S, height: S, channels: 1 } }).png().toFile(out + '/coat-tuft.png'); await sharp(cb, { raw: { width: H, height: H, channels: 4 } }).removeAlpha().png().toFile(out + '/coat-comb.png') }
