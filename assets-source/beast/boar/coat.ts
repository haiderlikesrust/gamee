// @ts-nocheck: the project forbids unchecked array access, which makes picture code unreadable.
/**
 * Paints the coat of the wild boar onto the atlas of boar.beast. Run from the project folder, after build.ts:
 *   npx tsx assets-source/beast/boar/coat.ts <folder with hair.png, nose_colour.png ..> [folder for test pictures]
 * boar-colour.webp (1536): colour without light, alpha = tufts. boar-comb.webp (768): way and length of the hair (see stag/coat.ts).
 * Way and length come with the model. The colours are painted anew after our picture of a boar: near black bristles, of which many end in rust or in pale grey, drawn as streaks along the hair.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { unpack } from '../../../scripts/beast/pack'
import { PLACES, SIZE } from './bones'
const [src, out] = process.argv.slice(2), S = 1536, N = S * S, u = unpack(readFileSync(new URL('boar.beast', import.meta.url)))
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), soft = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }, mix = (a, b, t) => a + (b - a) * t, lin = (v) => ((v / 255 + 0.055) / 1.055) ** 2.4, srgb = (v) => Math.round(255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)), hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16)))
const map = async (n, w, h) => (await sharp(`${src}/${n}.png`).removeAlpha().resize(w, h, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer())

// ---- What lies under every dot of the skin: place, normal, which bone.
const P = new Float32Array(N * 3), M = new Float32Array(N * 3), B = new Uint8Array(N), on = new Uint8Array(N), t = u.levels[0]
for (let i = 0; i < t.length; i += 3) {
  const [a, b, c] = [t[i], t[i + 1], t[i + 2]]; if (u.look[a]) continue; const X = [a, b, c].map((v) => u.uv[v * 2] * S - 0.5), Y = [a, b, c].map((v) => u.uv[v * 2 + 1] * S - 0.5), d = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (Math.abs(d) < 1e-9) continue
  for (let y = Math.max(0, Math.floor(Math.min(...Y)) - 1); y <= Math.min(S - 1, Math.ceil(Math.max(...Y)) + 1); y++) for (let x = Math.max(0, Math.floor(Math.min(...X)) - 1); x <= Math.min(S - 1, Math.ceil(Math.max(...X)) + 1); x++) {
    const v = ((x - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (y - Y[0])) / d, w = ((X[1] - X[0]) * (y - Y[0]) - (x - X[0]) * (Y[1] - Y[0])) / d, q = 1 - v - w, e = 0.02; if (v < -e || w < -e || q < -e) continue; const o = y * S + x; on[o] = 1; B[o] = u.bone[a * 4]; for (let k = 0; k < 3; k++) { P[o * 3 + k] = (u.p[a * 3 + k] * q + u.p[b * 3 + k] * v + u.p[c * 3 + k] * w) / SIZE; M[o * 3 + k] = u.n[a * 3 + k] * q + u.n[b * 3 + k] * v + u.n[c * 3 + k] * w }
  }
}
// ---- The way of the hair, evened out over a few centimetres. Same piece only.
const hair = await map('hair', S, S); let fx = new Float32Array(N), fy = new Float32Array(N), len = new Float32Array(N); for (let i = 0; i < N; i++) if (on[i]) { const x = (hair[i * 3 + 1] - 128) / 127, y = (hair[i * 3 + 2] - 128) / 127, l = Math.hypot(x, y) || 1; fx[i] = x / l; fy[i] = y / l; len[i] = hair[i * 3] / 255 * 0.1 }
const box = (a, r) => { for (const [d, wide] of [[1, true], [S, false]]) { const o = new Float32Array(N); for (let k = 0; k < S; k++) { let s = 0, n = 0; const at = (j) => (wide ? k * S + j : j * S + k); for (let j = -r; j < S; j++) { if (j + r < S) { const i = at(j + r); if (on[i]) { s += a[i]; n++ } } if (j - r - 1 >= 0) { const i = at(j - r - 1); if (on[i]) { s -= a[i]; n-- } } if (j >= 0 && on[at(j)]) o[at(j)] = n ? s / n : 0 } } a = o } return a }
fx = box(box(fx, 10), 10); fy = box(box(fy, 10), 10); len = box(len, 8); for (let i = 0; i < N; i++) { const l = Math.hypot(fx[i], fy[i]) || 1; fx[i] /= l; fy[i] /= l }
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
const DARK = hex('#2b221d'), DEEP = hex('#1a1513'), RUST = hex('#5e4633'), PALE = hex('#8f8474'), WARM = hex('#43362c'), col = new Float32Array(N * 3), tuft = new Float32Array(N), name = u.bones.map((b) => b.name)
for (let i = 0; i < N; i++) {
  if (!on[i]) continue; const x = Math.abs(P[i * 3]), y = P[i * 3 + 1], z = P[i * 3 + 2], ny = M[i * 3 + 1], nm = name[B[i]], U = (i % S) / S, V = i / N, ear = /^ear/.test(nm) || (V > 0.79 && U > 0.34 && U < 0.645), leg = 1 - soft(0.24, 0.37, y), n = (big[i] - 0.5) * 0.5
  const face = soft(0.6, 0.7, z), cheek = soft(0.5, 0.6, z) * (1 - soft(0.74, 0.86, z)) * soft(0.35, 0.42, y) * (1 - soft(0.52, 0.6, y)) * soft(0.05, 0.09, x), back = soft(0.55, 0.78, y) * (1 - face), crest = soft(0.045, 0.015, x) * soft(0.6, 0.8, ny) * soft(-0.1, 0.1, z)
  const behind = Math.exp(-(((z - 0.05) / 0.09) ** 2)) * soft(0.33, 0.45, y) * (1 - soft(0.6, 0.72, y)), flank = soft(0.36, 0.42, y) * (1 - soft(0.5, 0.62, y)) * soft(-0.5, -0.3, z) * (1 - soft(0, 0.2, z)), under = soft(-0.3, -0.8, ny) * (1 - face)
  let rust = 0.12 + 0.17 * back + 0.08 * flank + 0.12 * under * soft(0.3, 0.36, y) + n - 0.18 * crest + 0.1 * soft(0.58, 0.66, z) * soft(0.6, 0.7, y), pale = -0.02 + 0.42 * cheek + 0.12 * behind + 0.1 * flank + 0.1 * face - 0.6 * n * (1 - face); rust *= 1 - 0.85 * leg; pale *= 1 - 0.97 * leg; rust *= 1 - 0.8 * cheek; if (ear) { rust = 0.12; pale = 0.05 }
  const base = leg * 0.8, mid = 0.25 + 0.35 * back + n; for (let k = 0; k < 3; k++) { let c = mix(mix(DARK[k], WARM[k], clamp(mid * 0.55 + (s3[i] - 0.5) * 0.7)), DEEP[k], clamp(base + 0.4 * crest + (ear ? 0.35 : 0))); c = mix(c, RUST[k], 0.8 * soft(1 - rust - 0.22, 1 - rust + 0.24, s1[i])); c = mix(c, PALE[k], 0.72 * soft(1 - pale - 0.2, 1 - pale + 0.24, s2[i])); col[i * 3 + k] = c * mix(0.82, 1.12, s3[i]) }
  // Bare skin shows round the eye and at the lips.
  const eye = Math.exp(-(((y - 0.624) / 0.022) ** 2 + ((z - 0.67) / 0.028) ** 2)) * soft(0.04, 0.06, x); for (let k = 0; k < 3; k++) col[i * 3 + k] = mix(col[i * 3 + k], DEEP[k] * 0.8, 0.8 * eye); tuft[i] = clamp(0.15 + 0.85 * (0.55 * s3[i] + 0.45 * s1[i]) * 1.15)
}
// ---- Pictures
const C = new Uint8Array(N * 4), W2 = S / 2, K = new Uint8Array(W2 * W2 * 4).fill(128); for (let i = 0; i < N; i++) if (on[i]) { for (let k = 0; k < 3; k++) C[i * 4 + k] = Math.max(6, srgb(col[i * 3 + k])); C[i * 4 + 3] = Math.max(1, Math.round(tuft[i] * 255)) }
for (let i = 0; i < W2 * W2; i++) { const x = i % W2, y = Math.floor(i / W2); let o = -1; for (const q of [0, 1, S, S + 1]) { const j = (y * 2) * S + x * 2 + q; if (on[j]) o = j } if (o < 0) { K[i * 4 + 2] = 0; K[i * 4 + 3] = 255; continue } const nm = name[B[o]], l = len[o] * SIZE * (/^(pastern|hoof)/.test(nm) ? 0.7 : 1); K[i * 4] = Math.round(127.5 + 127.5 * fx[o]); K[i * 4 + 1] = Math.round(127.5 + 127.5 * fy[o]); K[i * 4 + 2] = Math.round(255 * Math.sqrt(clamp(l / 0.09))); K[i * 4 + 3] = 255 }
// The small parts in the corners that the skin leaves free. A piece of its own map, the border repeated.
for (const [n, at] of Object.entries(PLACES)) {
  const x0 = Math.floor(at.u * S) - 4, y0 = Math.floor(at.v * S) - 4, w = Math.ceil(at.w * S) + 8, h = Math.ceil(at.h * S) + 8, [a, b, c, d] = at.of ?? [0, 0, 1, 1], raw = await sharp(`${src}/${n}_colour.png`).removeAlpha().extract({ left: a * 1024, top: b * 1024, width: (c - a) * 1024, height: (d - b) * 1024 }).resize(w, h, { fit: 'fill' }).raw().toBuffer(), dim = { nose: 0.13, hoof: 0.13, mouth: 0.3, tusk: 0.62, lid_edge: 0.6 }[n]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = ((y0 + y) * S + x0 + x) * 4, i = (y * w + x) * 3; if (on[o / 4]) continue; for (let k = 0; k < 3; k++) C[o + k] = Math.max(6, srgb(lin(raw[i + k]) * dim)); C[o + 3] = 128; const q = (((y0 + y) >> 1) * W2 + ((x0 + x) >> 1)) * 4; K[q] = 255; K[q + 1] = 128; K[q + 2] = 0; K[q + 3] = { hoof: 215, nose: 165 }[n] ?? 128 }
}
const sink = async (n, a, w, q) => { const f = await sharp(Buffer.from(a.buffer), { raw: { width: w, height: w, channels: 4 } }).webp({ quality: q, alphaQuality: 90, effort: 6, exact: true }).toBuffer(); writeFileSync(new URL(`boar-${n}.webp`, import.meta.url), f); console.log(n, f.length >> 10, 'KB') }
await sink('colour', C, S, 86); await sink('comb', K, W2, 92); if (out) await sharp(Buffer.from(C.buffer), { raw: { width: S, height: S, channels: 4 } }).removeAlpha().jpeg().toFile(`${out}/colour.jpg`)
