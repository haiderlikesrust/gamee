// @ts-nocheck: the project forbids unchecked array access, which makes picture code unreadable.
/**
 * Paints the coat of the wolf onto the atlas of wolf.beast. Run from the project folder, after build.ts:
 *   npx tsx assets-source/beast/wolf/coat.ts <folder with colour.png, hair.png, nose_colour.png ..> [folder for test pictures]
 * wolf-colour.webp (1024): colour without light, alpha = tufts. wolf-comb.webp (512): way and length of the hair (see stag/coat.ts).
 * A grey wolf in autumn, painted by the place on the body: grey-brown, a dark saddle that a pale band crosses behind the withers, a dark collar, pale cheeks, throat, belly and legs, a dark end of the tail. Little colour: what looks grey is black, silver and fawn hair side by side. Every border is wide and broken up by single hairs.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { unpack } from '../../../scripts/beast/pack'
import { PLACES, SIZE } from './bones'
const [src, out] = process.argv.slice(2), S = 1024, N = S * S, u = unpack(readFileSync(new URL('wolf.beast', import.meta.url)))
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), soft = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }, mix = (a, b, t) => a + (b - a) * t, lin = (v) => ((v / 255 + 0.055) / 1.055) ** 2.4, srgb = (v) => Math.round(255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)), hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16)))
const map = async (n, w, h) => (await sharp(`${src}/${n}.png`).removeAlpha().resize(w, h, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer())

// ---- What lies under every dot of the skin: place, normal, which bone.
const P = new Float32Array(N * 3), M = new Float32Array(N * 3), GX = new Float32Array(N * 3), GY = new Float32Array(N * 3), B = new Uint8Array(N), on = new Uint8Array(N), t = u.levels[0]
// First what lies inside a triangle, then its border: a border never paints over another piece. ()
for (const e of [0.0001, 0.02]) for (let i = 0; i < t.length; i += 3) {
  const [a, b, c] = [t[i], t[i + 1], t[i + 2]]; if (u.look[a]) continue; const X = [a, b, c].map((v) => u.uv[v * 2] * S - 0.5), Y = [a, b, c].map((v) => u.uv[v * 2 + 1] * S - 0.5), d = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (Math.abs(d) < 1e-9) continue
  for (let y = Math.max(0, Math.floor(Math.min(...Y)) - 1); y <= Math.min(S - 1, Math.ceil(Math.max(...Y)) + 1); y++) for (let x = Math.max(0, Math.floor(Math.min(...X)) - 1); x <= Math.min(S - 1, Math.ceil(Math.max(...X)) + 1); x++) {
    const v = ((x - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (y - Y[0])) / d, w = ((X[1] - X[0]) * (y - Y[0]) - (x - X[0]) * (Y[1] - Y[0])) / d, q = 1 - v - w; if (v < -e || w < -e || q < -e) continue; const o = y * S + x; if (on[o] && e > 0.01) continue; on[o] = 1; B[o] = u.bone[a * 4]; for (let k = 0; k < 3; k++) { const e1 = u.p[b * 3 + k] - u.p[a * 3 + k], e2 = u.p[c * 3 + k] - u.p[a * 3 + k]; GX[o * 3 + k] = (e1 * (Y[2] - Y[0]) - e2 * (Y[1] - Y[0])) / d; GY[o * 3 + k] = (e2 * (X[1] - X[0]) - e1 * (X[2] - X[0])) / d; P[o * 3 + k] = (u.p[a * 3 + k] * q + u.p[b * 3 + k] * v + u.p[c * 3 + k] * w) / SIZE; M[o * 3 + k] = u.n[a * 3 + k] * q + u.n[b * 3 + k] * v + u.n[c * 3 + k] * w }
  }
}
// ---- The way of the hair, evened out over a few centimetres. Same piece only.
const hair = await map('hair', S, S); let fx = new Float32Array(N), fy = new Float32Array(N), len = new Float32Array(N); for (let i = 0; i < N; i++) if (on[i]) { const x = (hair[i * 3 + 1] - 128) / 127, y = (hair[i * 3 + 2] - 128) / 127, l = Math.hypot(x, y) || 1; fx[i] = x / l; fy[i] = y / l; len[i] = hair[i * 3] / 255 * 0.1 }; // On face and legs the way of the hair is told by the place: from the nose back over the skull, down behind the cheeks, straight down the legs. Its length there grows without a step.
const names = u.bones.map((b) => b.name)
for (let i = 0; i < N; i++) if (on[i]) {
  const nm = names[B[i]], X = P[i * 3], x = Math.abs(X), y = P[i * 3 + 1], z = P[i * 3 + 2], side = X < 0 ? -1 : 1, face = /^(head|jaw|lid|eye)/.test(nm) ? soft(0.505, 0.56, z + (0.83 - y) * 0.25) * (y > 0.86 && z < 0.57 && x > 0.03 ? 0 : 1) : 0, low = /^(forearm|cannon|shin|pastern)/.test(nm) ? soft(0.44, 0.34, y) : 0, w = Math.max(face, low); if (w <= 0) continue
  const cheek = soft(0.85, 0.79, y), way = face > low ? [side * 0.35 * soft(0, 0.05, x), mix(0.35, -0.55, cheek), -1] : [0, -1, -0.12], g = (o, k) => o[i * 3 + k], a = g(GX, 0) ** 2 + g(GX, 1) ** 2 + g(GX, 2) ** 2, b = g(GY, 0) ** 2 + g(GY, 1) ** 2 + g(GY, 2) ** 2, c = g(GX, 0) * g(GY, 0) + g(GX, 1) * g(GY, 1) + g(GX, 2) * g(GY, 2), p = way[0] * g(GX, 0) + way[1] * g(GX, 1) + way[2] * g(GX, 2), q = way[0] * g(GY, 0) + way[1] * g(GY, 1) + way[2] * g(GY, 2), D = a * b - c * c; if (D < 1e-16) continue
  let vx = (p * b - q * c) / D, vy = (q * a - p * c) / D; const l = Math.hypot(vx, vy) || 1; vx /= l; vy /= l; fx[i] = mix(fx[i], vx, w); fy[i] = mix(fy[i], vy, w); if (face > 0) len[i] = mix(len[i], mix(0.0045, mix(0.017, 0.034, cheek), soft(0.655, 0.5, z)), face)
}
const box = (a, r) => { for (const [d, wide] of [[1, true], [S, false]]) { const o = new Float32Array(N); for (let k = 0; k < S; k++) { let s = 0, n = 0; const at = (j) => (wide ? k * S + j : j * S + k); for (let j = -r; j < S; j++) { if (j + r < S) { const i = at(j + r); if (on[i]) { s += a[i]; n++ } } if (j - r - 1 >= 0) { const i = at(j - r - 1); if (on[i]) { s -= a[i]; n-- } } if (j >= 0 && on[at(j)]) o[at(j)] = n ? s / n : 0 } } a = o } return a }
fx = box(box(fx, 7), 7); fy = box(box(fy, 7), 7); len = box(len, 8); for (let i = 0; i < N; i++) { const l = Math.hypot(fx[i], fy[i]) || 1; fx[i] /= l; fy[i] /= l }
// ---- Streaks: noise smeared along the hair.
let seed = 4711; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const grain = (cell) => { const n = Math.ceil(S / cell) + 2, g = Float32Array.from({ length: n * n }, rnd); return (x, y) => { x /= cell; y /= cell; const i = Math.floor(x), j = Math.floor(y), a = soft(0, 1, x - i), b = soft(0, 1, y - j), o = Math.max(0, Math.min(n - 2, j)) * n + Math.max(0, Math.min(n - 2, i)); return mix(mix(g[o], g[o + 1], a), mix(g[o + n], g[o + n + 1], a), b) } }
const smear = (cell, steps, stride) => { const g = grain(cell), o = new Float32Array(N); let m = 0, m2 = 0, c = 0
  for (let i = 0; i < N; i++) { if (!on[i]) continue; const x0 = i % S, y0 = Math.floor(i / S); let s = g(x0, y0), n = 1; for (const way of [1, -1]) { let x = x0, y = y0, j = i; for (let k = 1; k <= steps; k++) { x += fx[j] * way * stride; y += fy[j] * way * stride; const q = Math.round(y) * S + Math.round(x); if (x < 0 || y < 0 || x >= S - 1 || y >= S - 1 || !on[q]) break; j = q; const w = 1 - k / (steps + 1); s += g(x, y) * w; n += w } } o[i] = s / n; m += o[i]; m2 += o[i] ** 2; c++ }
  m /= c; const d = Math.sqrt(m2 / c - m * m); for (let i = 0; i < N; i++) if (on[i]) o[i] = clamp(0.5 + (o[i] - m) / d * 0.22); return o }
const s1 = smear(1.4, 17, 1.2), s2 = smear(1.5, 13, 1.2), s3 = smear(4, 16, 1.6)
// Large patches by place in the room, so that they go on from one piece of the atlas to the next.
const cube = Float32Array.from({ length: 32768 }, rnd), room = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), a = soft(0, 1, x - i), b = soft(0, 1, y - j), c = soft(0, 1, z - k), g = (p, q, r) => cube[((i + p) & 31) + ((j + q) & 31) * 32 + ((k + r) & 31) * 1024]; return mix(mix(mix(g(0, 0, 0), g(1, 0, 0), a), mix(g(0, 1, 0), g(1, 1, 0), a), b), mix(mix(g(0, 0, 1), g(1, 0, 1), a), mix(g(0, 1, 1), g(1, 1, 1), a), b), c) }
const big = new Float32Array(N); for (let i = 0; i < N; i++) if (on[i]) { const [x, y, z] = [P[i * 3] + 9, P[i * 3 + 1] + 9, P[i * 3 + 2] + 9]; big[i] = clamp(0.5 + ((room(x * 7, y * 7, z * 7) - 0.5) * 0.9 + (room(x * 17, y * 17, z * 17) - 0.5) * 0.6)) }
// ---- Colours by the place on the body, metres of the living animal.
const GREY = hex('#6d6b68'), BROWN = hex('#675e54'), FAWN = hex('#93877a'), OCHRE = hex('#7a6450'), CREAM = hex('#cbc6bd'), DUST = hex('#989188'), SILVER = hex('#b4b1ab'), DEEP = hex('#312d2a'), INK = hex('#181716'), col = new Float32Array(N * 3), tuft = new Float32Array(N), name = u.bones.map((b) => b.name)
const spot = (y, z, y0, z0, ry, rz) => Math.exp(-(((y - y0) / ry) ** 2 + ((z - z0) / rz) ** 2)), band = (v, a, b, c, d) => soft(a, b, v) * soft(d, c, v)
for (let i = 0; i < N; i++) {
  if (!on[i]) continue; const x = Math.abs(P[i * 3]), y = P[i * 3 + 1], z = P[i * 3 + 2], ny = M[i * 3 + 1], nz = M[i * 3 + 2], nx = M[i * 3] * Math.sign(P[i * 3] || 1), nm = name[B[i]], tail = /^tail/.test(nm) ? 1 : 0, ear = /^ear/.test(nm) ? 1 : 0, head = ear ? 0 : /^(head|jaw|lid|eye)/.test(nm) ? soft(0.505, 0.56, z + (0.83 - y) * 0.25) : 0, body = (1 - tail) * (1 - ear)
  // Round the eye the lines run out like rays: there they are only half as strong.
  const eyes = 0.55 * (1 - tail) * (1 - ear) * soft(0.45, 0.36, y), a1 = mix(s1[i], 0.5, 0.7 * eyes), a2 = mix(s2[i], 0.5, 0.7 * eyes), a3 = mix(s3[i], 0.5, 0.6 * eyes), n = big[i] - 0.5
  // Every border is a wide change that single hairs break up.
  const edge = (w, k = 0.95) => soft(0.2, 0.8, w + (a1 - 0.5) * k + (a2 - 0.5) * 0.5 + n * 0.45) * soft(0, 0.18, w) + soft(0.82, 1, w) * (1 - soft(0.2, 0.8, w + (a1 - 0.5) * k + (a2 - 0.5) * 0.5 + n * 0.45)) * 0.7
  const high = soft(0.56, 0.72, y), leg = body * (z > -0.1 ? soft(0.44, 0.33, y) : soft(0.42, 0.26, y))
  // Dark: the saddle from the withers to the root of the tail, bars behind the shoulder and before it, the cape over the neck, the end of the tail and a spot on it.
  const saddle = body * (1 - head) * soft(0.6, 0.72, y - 0.05 * soft(0.05, -0.3, z)) * soft(-0.46, -0.36, z) * soft(0.27, 0.17, z), light = body * band(z, 0.04, 0.09, 0.12, 0.18) * soft(0.56, 0.64, y) * soft(0.95, 0.6, ny), bar = body * band(z - (y - 0.62) * 0.35, 0.15, 0.19, 0.22, 0.27) * band(y, 0.5, 0.6, 0.72, 0.8), collar = body * (1 - head) * band(z - (0.7 - y) * 0.1, 0.3, 0.355, 0.385, 0.44) * band(y, 0.56, 0.66, 0.78, 0.86)
  const end = tail * soft(0.4, 0.3, y + (a3 - 0.5) * 0.06), gland = tail * band(y, 0.5, 0.55, 0.58, 0.62) * soft(0.2, -0.5, nz)
  // Pale: lips, cheeks and throat, breast, belly, the inside of the legs, the hind edge of the thighs, a spot over each eye.
  const cheek = head * Math.max(soft(0.805, 0.78, y - 0.16 * Math.max(0, z - 0.64)), 1.1 * spot(y, z, 0.785, 0.575, 0.036, 0.055)), brow = head * spot(y, z, 0.864, 0.622, 0.011, 0.018) * soft(0.014, 0.026, x), throat = body * (1 - head) * soft(0.075 + 0.05 * soft(0.45, 0.55, z), 0.02, x) * soft(0.79, 0.74, y) * soft(0.12, 0.2, z) * soft(0.4, 0, ny), under = body * (1 - head) * soft(-0.25, -0.85, ny) * soft(0.36, 0.42, y), inside = leg * soft(0.25, -0.35, nx), rump = body * soft(-0.4, -0.75, nz) * band(y, 0.33, 0.42, 0.56, 0.63) * soft(-0.3, -0.42, z)
  const white = Math.max(edge(Math.max(cheek, brow * 0.9)), 0.9 * edge(throat), 0.75 * edge(Math.max(under, inside)), 0.6 * edge(rump), 0.3 * leg, 0.6 * leg * soft(0.16, 0.05, y))
  // The line that runs from the outer corner of the eye down behind the cheek, the streaked forehead, the dark front of the fore legs.
  const mask = head * soft(0.03, 0.05, x) * Math.exp(-(((y - (0.832 - (0.6 - z) * 0.62)) / 0.013) ** 2)) * band(z, 0.5, 0.53, 0.575, 0.6), fore = head * soft(0.865, 0.9, y) * soft(0.68, 0.62, z), bridge = head * soft(0.62, 0.68, z) * soft(0.1, 0.6, ny), nape = body * (1 - head) * soft(0.78, 0.85, y) * soft(0.36, 0.44, z), stripe = leg * (z > 0 ? 1 : 0) * soft(0.35, 0.85, nz) * band(y, 0.12, 0.2, 0.34, 0.42)
  const dark = clamp(Math.max(0.95 * saddle * (1 - 0.8 * light), 0.62 * bar, 0.6 * collar, 0.95 * end, 0.7 * gland, 0.42 * mask, 0.42 * fore, 0.2 * stripe, (0.2 + 0.22 * high) * body * (1 - head) * (1 - leg), 0.5 * tail * soft(0.2, -0.4, nz) * soft(0.4, 0.5, y), ear * 0.45 * soft(0.1, -0.5, nz)) + 0.5 * n * (1 - leg))
  const warm = clamp(0.75 * leg + 0.45 * nape + 0.5 * bridge + 0.35 * ear * soft(0.3, -0.3, nz) + 0.4 * body * soft(0.62, 0.5, y) * (1 - head) + 0.3 * tail - 0.6 * n), inner = ear * soft(0.2, 0.65, nz)
  for (let k = 0; k < 3; k++) {
    let c = mix(GREY[k], BROWN[k], clamp(0.45 + 0.9 * n)); c = mix(c, FAWN[k], clamp(0.85 * leg + 0.5 * body * soft(0.62, 0.48, y) * (1 - head))); c = mix(c, OCHRE[k], clamp(0.38 * nape + 0.42 * bridge + 0.3 * ear + 0.22 * leg * soft(-0.2, 0.6, nx)) * (0.55 + 0.45 * warm)); c = mix(c, DUST[k], 0.6 * inner)
    // Three kinds of hair side by side: fawn or silver tips, and black ones that take over where the coat is dark.
    c = mix(c, SILVER[k], 0.62 * clamp(0.35 + light + 0.4 * collar + 0.3 * fore - 0.75 * leg) * soft(0.5, 0.78, a2)); c = mix(c, DEEP[k], 0.85 * soft(1 - dark - 0.24, 1 - dark + 0.16, a1)); c = mix(c, INK[k], 0.9 * soft(1 - dark * 0.86 - 0.14, 1 - dark * 0.86 + 0.12, a1 * 0.75 + a3 * 0.25)); c = mix(c, SILVER[k], 0.55 * dark * (1 - end) * soft(0.66, 0.86, a2))
    const w = mix(mix(CREAM[k], DUST[k], clamp(0.25 + 0.9 * n + 0.3 * (1 - head))), DUST[k], 0.45 * soft(0.5, 0.85, a1)); c = mix(c, w, white); col[i * 3 + k] = c * mix(0.76, 1.14, a3) * (1 + 0.3 * n) * (1 - 0.18 * soft(0.05, 0.01, y)) }
  // A dark rim round the eye that runs out to the front and to the back, and the black lips.
  const lips = head * soft(0.0052, 0.002, Math.abs(y - 0.7405)) * band(z, 0.605, 0.622, 0.735, 0.75), eye = spot(y, z, 0.836, 0.614, 0.0125, 0.021) * soft(0.018, 0.03, x), tear = Math.exp(-(((z - 0.632) / 0.02) ** 2 + ((y - (0.832 - (z - 0.614) * 0.6)) / 0.006) ** 2)) * soft(0.012, 0.02, x); for (let k = 0; k < 3; k++) col[i * 3 + k] = mix(col[i * 3 + k], INK[k], clamp(1.1 * eye + 0.6 * tear + 0.8 * lips))
  tuft[i] = clamp(0.1 + 0.95 * (0.5 * s3[i] + 0.35 * s1[i] + 0.15 * big[i]) * 1.15); len[i] *= (1 + 0.45 * n)
}
// ---- Pictures
const C = new Uint8Array(N * 4), W2 = S / 2, K = new Uint8Array(W2 * W2 * 4).fill(128); for (let i = 0; i < N; i++) if (on[i]) { for (let k = 0; k < 3; k++) C[i * 4 + k] = Math.max(6, srgb(col[i * 3 + k])); C[i * 4 + 3] = Math.max(1, Math.round(tuft[i] * 255)) }
for (let i = 0; i < W2 * W2; i++) { const x = i % W2, y = Math.floor(i / W2); let o = -1; for (const q of [0, 1, S, S + 1]) { const j = (y * 2) * S + x * 2 + q; if (on[j]) o = j } if (o < 0) { K[i * 4 + 2] = 0; K[i * 4 + 3] = 255; continue } const nm = name[B[o]], l = len[o] * SIZE * (/^(pastern|hoof)/.test(nm) ? 0.7 : 1) * (/^tail/.test(nm) ? 0.9 : /^(forearm|cannon|shin)/.test(nm) && P[o * 3 + 1] < 0.42 ? 0.5 : P[o * 3 + 2] > 0.6 ? 0.6 : 1); K[i * 4] = Math.round(127.5 + 127.5 * fx[o]); K[i * 4 + 1] = Math.round(127.5 + 127.5 * fy[o]); K[i * 4 + 2] = Math.round(255 * Math.sqrt(clamp(l / 0.09))); K[i * 4 + 3] = 255 }
// The small parts in the corners that the skin leaves free. A piece of its own map, the border repeated.
for (const [n, at] of Object.entries(PLACES)) {
  const x0 = Math.floor(at.u * S) - 4, y0 = Math.floor(at.v * S) - 4, w = Math.ceil(at.w * S) + 8, h = Math.ceil(at.h * S) + 8, [a, b, c, d] = at.of ?? [0, 0, 1, 1], raw = await sharp(`${src}/${n}_colour.png`).removeAlpha().extract({ left: a * 1024, top: b * 1024, width: (c - a) * 1024, height: (d - b) * 1024 }).resize(w, h, { fit: 'fill' }).raw().toBuffer(), dim = { nose: 0.14, claw: 0.3, mouth: 0.35, lid_edge: 0.6 }[n]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = ((y0 + y) * S + x0 + x) * 4, i = (y * w + x) * 3; if (on[o / 4]) continue; for (let k = 0; k < 3; k++) C[o + k] = Math.max(6, srgb(lin(raw[i + k]) * dim)); C[o + 3] = 128; const q = (((y0 + y) >> 1) * W2 + ((x0 + x) >> 1)) * 4; K[q] = 255; K[q + 1] = 128; K[q + 2] = 0; K[q + 3] = { claw: 210, nose: 185 }[n] ?? 128 }
}
const sink = async (n, a, w, q) => { const f = await sharp(Buffer.from(a.buffer), { raw: { width: w, height: w, channels: 4 } }).webp({ quality: q, alphaQuality: 90, effort: 6, exact: true }).toBuffer(); writeFileSync(new URL(`wolf-${n}.webp`, import.meta.url), f); console.log(n, f.length >> 10, 'KB') }
await sink('colour', C, S, 86); await sink('comb', K, W2, 92); if (out) await sharp(Buffer.from(C.buffer), { raw: { width: S, height: S, channels: 4 } }).removeAlpha().jpeg().toFile(`${out}/colour.jpg`)
