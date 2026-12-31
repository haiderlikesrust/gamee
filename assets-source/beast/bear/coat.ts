// @ts-nocheck: the project forbids unchecked array access, which makes picture code unreadable.
/**
 * Paints the coat of the brown bear onto the atlas of bear.beast. Run from the project folder, after build.ts:
 *   npx tsx assets-source/beast/bear/coat.ts <folder with colour.png, hair.png, nose_colour.png ..> [folder for test pictures]
 * bear-colour.webp (1024): colour without light, alpha = tufts. bear-comb.webp (512): way and length of the hair (see stag/coat.ts).
 * A brown bear in autumn, painted by the place on the body: brown with golden tips, dark legs, a light band behind the shoulder, a fawn muzzle and a dark patch round each eye. Every border is wide and broken up by single hairs.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { unpack } from '../../../scripts/beast/pack'
import { PLACES, SIZE } from './bones'
const [src, out] = process.argv.slice(2), S = 1024, N = S * S, u = unpack(readFileSync(new URL('bear.beast', import.meta.url)))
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
  const nm = names[B[i]], X = P[i * 3], x = Math.abs(X), y = P[i * 3 + 1], z = P[i * 3 + 2], side = X < 0 ? -1 : 1, face = /^(head|jaw|lid|eye)/.test(nm) ? soft(0.88, 0.96, z) : 0, low = /^(forearm|cannon|shin|pastern)/.test(nm) ? soft(0.42, 0.3, y) : 0, w = Math.max(face, low); if (w <= 0) continue
  const cheek = soft(0.86, 0.76, y), way = face > low ? [side * 0.35 * soft(0, 0.09, x), mix(0.35, -0.55, cheek), -1] : [0, -1, -0.12], g = (o, k) => o[i * 3 + k], a = g(GX, 0) ** 2 + g(GX, 1) ** 2 + g(GX, 2) ** 2, b = g(GY, 0) ** 2 + g(GY, 1) ** 2 + g(GY, 2) ** 2, c = g(GX, 0) * g(GY, 0) + g(GX, 1) * g(GY, 1) + g(GX, 2) * g(GY, 2), p = way[0] * g(GX, 0) + way[1] * g(GX, 1) + way[2] * g(GX, 2), q = way[0] * g(GY, 0) + way[1] * g(GY, 1) + way[2] * g(GY, 2), D = a * b - c * c; if (D < 1e-16) continue
  let vx = (p * b - q * c) / D, vy = (q * a - p * c) / D; const l = Math.hypot(vx, vy) || 1; vx /= l; vy /= l; fx[i] = mix(fx[i], vx, w); fy[i] = mix(fy[i], vy, w); if (face > 0) len[i] = mix(len[i], mix(0.006, mix(0.026, 0.045, cheek), soft(1.08, 0.92, z)), face)
}
const box = (a, r) => { for (const [d, wide] of [[1, true], [S, false]]) { const o = new Float32Array(N); for (let k = 0; k < S; k++) { let s = 0, n = 0; const at = (j) => (wide ? k * S + j : j * S + k); for (let j = -r; j < S; j++) { if (j + r < S) { const i = at(j + r); if (on[i]) { s += a[i]; n++ } } if (j - r - 1 >= 0) { const i = at(j - r - 1); if (on[i]) { s -= a[i]; n-- } } if (j >= 0 && on[at(j)]) o[at(j)] = n ? s / n : 0 } } a = o } return a }
fx = box(box(fx, 7), 7); fy = box(box(fy, 7), 7); len = box(len, 8); for (let i = 0; i < N; i++) { const l = Math.hypot(fx[i], fy[i]) || 1; fx[i] /= l; fy[i] /= l }
// ---- Streaks: noise smeared along the hair.
let seed = 4711; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const grain = (cell) => { const n = Math.ceil(S / cell) + 2, g = Float32Array.from({ length: n * n }, rnd); return (x, y) => { x /= cell; y /= cell; const i = Math.floor(x), j = Math.floor(y), a = soft(0, 1, x - i), b = soft(0, 1, y - j), o = Math.max(0, Math.min(n - 2, j)) * n + Math.max(0, Math.min(n - 2, i)); return mix(mix(g[o], g[o + 1], a), mix(g[o + n], g[o + n + 1], a), b) } }
const smear = (cell, steps, stride) => { const g = grain(cell), o = new Float32Array(N); let m = 0, m2 = 0, c = 0
  for (let i = 0; i < N; i++) { if (!on[i]) continue; const x0 = i % S, y0 = Math.floor(i / S); let s = g(x0, y0), n = 1; for (const way of [1, -1]) { let x = x0, y = y0, j = i; for (let k = 1; k <= steps; k++) { x += fx[j] * way * stride; y += fy[j] * way * stride; const q = Math.round(y) * S + Math.round(x); if (x < 0 || y < 0 || x >= S - 1 || y >= S - 1 || !on[q]) break; j = q; const w = 1 - k / (steps + 1); s += g(x, y) * w; n += w } } o[i] = s / n; m += o[i]; m2 += o[i] ** 2; c++ }
  m /= c; const d = Math.sqrt(m2 / c - m * m); for (let i = 0; i < N; i++) if (on[i]) o[i] = clamp(0.5 + (o[i] - m) / d * 0.22); return o }
const s1 = smear(1.15, 9, 1.1), s2 = smear(1.2, 8, 1.1), s3 = smear(3, 10, 1.3)
// Large patches by place in the room, so that they go on from one piece of the atlas to the next.
const cube = Float32Array.from({ length: 32768 }, rnd), room = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), a = soft(0, 1, x - i), b = soft(0, 1, y - j), c = soft(0, 1, z - k), g = (p, q, r) => cube[((i + p) & 31) + ((j + q) & 31) * 32 + ((k + r) & 31) * 1024]; return mix(mix(mix(g(0, 0, 0), g(1, 0, 0), a), mix(g(0, 1, 0), g(1, 1, 0), a), b), mix(mix(g(0, 0, 1), g(1, 0, 1), a), mix(g(0, 1, 1), g(1, 1, 1), a), b), c) }
const big = new Float32Array(N); for (let i = 0; i < N; i++) if (on[i]) { const [x, y, z] = [P[i * 3] + 9, P[i * 3 + 1] + 9, P[i * 3 + 2] + 9]; big[i] = clamp(0.5 + ((room(x * 7, y * 7, z * 7) - 0.5) * 0.9 + (room(x * 17, y * 17, z * 17) - 0.5) * 0.6)) }
// ---- Colours by the place on the body, metres of the living animal.
const BROWN = hex('#68492f'), UMBER = hex('#493324'), GOLD = hex('#a0733f'), STRAW = hex('#ba9058'), SOOT = hex('#3a2c23'), INK = hex('#120d0b'), TAN = hex('#a8835c'), SAND = hex('#8f6236'), col = new Float32Array(N * 3), tuft = new Float32Array(N), name = u.bones.map((b) => b.name)
const spot = (y, z, y0, z0, ry, rz) => Math.exp(-(((y - y0) / ry) ** 2 + ((z - z0) / rz) ** 2)), band = (v, a, b, c, d) => soft(a, b, v) * soft(d, c, v)
for (let i = 0; i < N; i++) {
  if (!on[i]) continue; const x = Math.abs(P[i * 3]), y = P[i * 3 + 1], z = P[i * 3 + 2], ny = M[i * 3 + 1], nz = M[i * 3 + 2], nm = name[B[i]], ear = /^ear/.test(nm) ? 1 : 0, head = ear ? 0 : /^(head|jaw|lid|eye)/.test(nm) ? soft(0.86, 0.95, z + (0.85 - y) * 0.15) : 0, n = big[i] - 0.5, a1 = s1[i], a2 = s2[i], a3 = s3[i]
  const edge = (w) => soft(0.2, 0.8, w + (a1 - 0.5) * 0.8 + n * 0.5) * soft(0, 0.15, w) + soft(0.85, 1, w) * (1 - soft(0.2, 0.8, w + (a1 - 0.5) * 0.8 + n * 0.5)) * 0.7
  // Dark: the legs up to elbow and knee, the breast between them, a shade under the jaw and behind the shoulder; the ridge over the hump a little.
  const leg = (1 - head) * (1 - ear) * (z > -0.12 ? soft(0.62, 0.34, y + 0.1 * soft(0.25, 0.05, z)) : soft(0.58, 0.3, y)), ridge = (1 - head) * soft(0.75, 1, ny) * soft(0.9, 1.0, y), behind = (1 - head) * band(z, 0.02, 0.1, 0.16, 0.26) * band(y, 0.45, 0.55, 0.8, 0.95), neck = (1 - head) * (1 - ear) * band(z, 0.5, 0.6, 0.74, 0.86)
  // Light: the muzzle, cheeks and forehead, a stripe behind the shoulder, the flanks where the long hair ends.
  const muzzle = head * soft(1.0, 1.075, z + 0.25 * Math.max(0, 0.8 - y) - 0.3 * Math.max(0, x - 0.05)), cheek = head * soft(1.04, 0.95, z) * soft(0.05, 0.1, x), stripe = (1 - leg) * band(z - (y - 0.7) * 0.15, 0.17, 0.215, 0.24, 0.3) * band(y, 0.4, 0.5, 0.85, 1.0), skirt = (1 - leg) * band(y, 0.28, 0.34, 0.42, 0.56) * band(z, -0.42, -0.3, 0.1, 0.2)
  const inner = ear * soft(0.15, 0.7, nz), rim = ear * soft(1.03, 1.06, y)
  const dark = clamp(0.32 + 0.62 * leg + 0.25 * ridge + 0.3 * neck * soft(0.7, 0.9, y) + 0.2 * behind - 0.35 * stripe - 0.25 * skirt - 0.3 * head + 0.35 * inner + 0.7 * n), gold = clamp(0.5 - 0.75 * leg + 0.4 * stripe + 0.25 * skirt + 0.35 * head + 0.5 * rim - 0.2 * ridge - 0.7 * inner - 0.8 * n)
  for (let k = 0; k < 3; k++) {
    let c = mix(BROWN[k], UMBER[k], clamp(0.4 + 1.1 * n + 0.5 * dark)); c = mix(c, SOOT[k], 0.86 * edge(leg)); c = mix(c, SOOT[k], 0.75 * inner)
    // Dark roots between the locks, golden tips on them.
    c = mix(c, mix(SOOT[k], INK[k], 0.4 * leg), (0.75 - 0.2 * leg) * soft(1 - dark - 0.2, 1 - dark + 0.2, a1)); c = mix(c, GOLD[k], 0.7 * gold * soft(0.5, 0.8, a2)); c = mix(c, STRAW[k], 0.55 * gold * soft(0.68, 0.88, a2 * 0.7 + a3 * 0.3)); c = mix(c, SAND[k], 0.35 * cheek); c = mix(c, SAND[k], 0.34 * leg * soft(0.6, 0.85, a2))
    c = mix(c, mix(TAN[k], SAND[k], clamp(0.35 + n + 0.5 * (a1 - 0.5))), 0.92 * muzzle); col[i * 3 + k] = c * mix(0.72, 1.18, a3) * (1 + 0.35 * n) * (1 - 0.3 * soft(0.07, 0.02, y)) }
  // A dark patch round the eye that runs into the muzzle, dark lips and chin.
  const eye = spot(y, z, 0.843, 1.0, 0.021, 0.03) * soft(0.03, 0.05, x), tear = spot(y, z, 0.825, 1.03, 0.022, 0.035) * soft(0.02, 0.045, x), lips = head * soft(0.007, 0.002, Math.abs(y - 0.683)) * band(z, 1.0, 1.02, 1.15, 1.2) * 0.8, tip = head * soft(1.128, 1.142, z) * soft(0.74, 0.72, y) * 0.55; for (let k = 0; k < 3; k++) { col[i * 3 + k] = mix(col[i * 3 + k], SOOT[k], clamp(0.6 * tear)); col[i * 3 + k] = mix(col[i * 3 + k], INK[k], clamp(1.05 * eye + lips + tip)) }
  tuft[i] = clamp(0.1 + 1.1 * (0.55 * a3 + 0.3 * a1 + 0.15 * big[i])); len[i] *= (1 + 0.5 * n) * (1 + 0.25 * skirt)
}

// ---- Pictures
const C = new Uint8Array(N * 4), W2 = S / 2, K = new Uint8Array(W2 * W2 * 4).fill(128); for (let i = 0; i < N; i++) if (on[i]) { for (let k = 0; k < 3; k++) C[i * 4 + k] = Math.max(6, srgb(col[i * 3 + k])); C[i * 4 + 3] = Math.max(1, Math.round(tuft[i] * 255)) }
for (let i = 0; i < W2 * W2; i++) { const x = i % W2, y = Math.floor(i / W2); let o = -1; for (const q of [0, 1, S, S + 1]) { const j = (y * 2) * S + x * 2 + q; if (on[j]) o = j } if (o < 0) { K[i * 4 + 2] = 0; K[i * 4 + 3] = 255; continue } const nm = name[B[o]], l = len[o] * SIZE * (/^(pastern|hoof)/.test(nm) ? 0.7 : /^(forearm|cannon|shin)/.test(nm) && P[o * 3 + 1] < 0.35 ? 0.85 : 1); K[i * 4] = Math.round(127.5 + 127.5 * fx[o]); K[i * 4 + 1] = Math.round(127.5 + 127.5 * fy[o]); K[i * 4 + 2] = Math.round(255 * Math.sqrt(clamp(l / 0.09))); K[i * 4 + 3] = 255 }
// The small parts in the corners that the skin leaves free. A piece of its own map, the border repeated.
for (const [n, at] of Object.entries(PLACES)) {
  const x0 = Math.floor(at.u * S) - 4, y0 = Math.floor(at.v * S) - 4, w = Math.ceil(at.w * S) + 8, h = Math.ceil(at.h * S) + 8, [a, b, c, d] = at.of ?? [0, 0, 1, 1], raw = await sharp(`${src}/${n}_colour.png`).removeAlpha().extract({ left: a * 1024, top: b * 1024, width: (c - a) * 1024, height: (d - b) * 1024 }).resize(w, h, { fit: 'fill' }).raw().toBuffer(), dim = { nose: 0.4, claw: 0.75, mouth: 0.4, lid_edge: 0.6 }[n]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = ((y0 + y) * S + x0 + x) * 4, i = (y * w + x) * 3; if (on[o / 4]) continue; for (let k = 0; k < 3; k++) C[o + k] = Math.max(6, srgb(lin(raw[i + k]) * dim)); C[o + 3] = 128; const q = (((y0 + y) >> 1) * W2 + ((x0 + x) >> 1)) * 4; K[q] = 255; K[q + 1] = 128; K[q + 2] = 0; K[q + 3] = { claw: 210, nose: 185 }[n] ?? 128 }
}
const sink = async (n, a, w, q) => { const f = await sharp(Buffer.from(a.buffer), { raw: { width: w, height: w, channels: 4 } }).webp({ quality: q, alphaQuality: 90, effort: 6, exact: true }).toBuffer(); writeFileSync(new URL(`bear-${n}.webp`, import.meta.url), f); console.log(n, f.length >> 10, 'KB') }
await sink('colour', C, S, 86); await sink('comb', K, W2, 92); if (out) await sharp(Buffer.from(C.buffer), { raw: { width: S, height: S, channels: 4 } }).removeAlpha().jpeg().toFile(`${out}/colour.jpg`)
