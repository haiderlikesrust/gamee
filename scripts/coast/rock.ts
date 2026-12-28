// Makes the skin of the rock: 14 x 14 m of layered, cracked stone as a tile, out of plain rules and the
// one photo of rock that the engine already has. Beds lie across the picture (v goes up through the pile),
// joints cut them into blocks, blocks break into faces, weather rounds the edges and stains what lies under them.
// Writes strata-c.webp (colour, alpha = open sky) and strata-m.webp (slopes, roughness, height) into public/game-assets/real/race.
//   node --import tsx scripts/coast/rock.ts [preview.jpg]
import { createRequire } from 'node:module'
import { setPriority } from 'node:os'
setPriority(10)
import sharp from 'sharp'
const N = 2048, M = 14, PX = M / N, W = N - 1, OUT = 'public/game-assets/real/race/', SCAN = 'assets-source/scans/rock/Rock030_1K-JPG_'
/** Same numbers as in cliffs.ts: metres of the lowest and the highest place, steepest slope kept. */
export const LOW = -1.25, HIGH = 1.05, SLOPE = 2

let r = 9177; const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296), range = (a: number, b: number) => a + (b - a) * rnd()
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v), smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t) }
const hash = (i: number, j: number, k: number) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647 - 58); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296 }
/** Noise that repeats after f cells, 0 to 1. */
const noise = (u: number, v: number, f: number, g: number, k: number) => { u *= f; v *= g; const i = Math.floor(u), j = Math.floor(v), a = smooth(u - i), b = smooth(v - j), q = (x: number, y: number) => hash(((x % f) + f) % f, ((y % g) + g) % g, k); return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b }
const fbm = (u: number, v: number, f: number, g: number, oct: number, k: number, keep = 0.5) => { let s = 0, a = 1, t = 0; for (let o = 0; o < oct; o++) { s += (noise(u, v, f << o, g << o, k + o * 17) - 0.5) * a; t += a; a *= keep } return (s / t) * 2 }

// ---- Beds, joints, broken faces ----
/** Beds of the pile: thick hard ones, then a pack of thin soft ones. */
interface Bed { from: number; to: number; hard: number; out: number; warm: number; cuts?: number[]; blocks?: number[][] }
const beds: Bed[] = []; { let y = 0, thick = true; while (y < M) { if (thick) { const t = range(0.9, 2.6); beds.push({ from: y, to: y + t, hard: range(0.6, 1), out: range(0.05, 0.3), warm: rnd() * 0.5 }); y += t } else for (let k = 0, n = 1 + Math.floor(rnd() * 3.4); k < n; k++) { const t = range(0.16, 0.55); beds.push({ from: y, to: y + t, hard: range(0.05, 0.55), out: range(-0.3, 0.05), warm: range(0.4, 1) }); y += t } thick = !thick } const k = M / y; for (const b of beds) { b.from *= k; b.to *= k } }
// Joints cut the hard beds into blocks: every block stands a little farther out or in, turned one way or the other, and some have fallen.
for (const b of beds) { const t = b.to - b.from; b.cuts = []; b.blocks = []; let x = range(0, 1.5), way = 1; const end = x + M - 0.5; while (x < end) { b.cuts.push(x); const w = clamp((t + 0.3) * (0.4 + 2.8 * rnd() ** 1.6), 0.6, 5.2); x += w; way = rnd() < 0.7 ? -way : way; b.blocks.push([range(-0.15, 0.15) - (rnd() < 0.16 ? range(0.15, 0.4) : 0), (way * range(0.02, 0.2)) / Math.max(1, w * 0.6), range(-0.22, 0.05), range(-0.32, 0.32)]) } }
const bedOf = new Int16Array(N); for (let j = 0, b = 0; j < N; j++) { while (b < beds.length - 1 && (j + 0.5) * PX > beds[b]!.to) b++; bedOf[j] = b }

/** Seeds on a jittered lattice: place, then six chances each. */
const lattice = (f: number, g: number, k: number) => { const a = new Float32Array(f * g * 8); for (let q = 0; q < f * g; q++) { const i = q % f, j = Math.floor(q / f); a[q * 8] = i + 0.08 + 0.84 * hash(i, j, k); a[q * 8 + 1] = j + 0.08 + 0.84 * hash(i, j, k + 1); for (let c = 2; c < 8; c++) a[q * 8 + c] = hash(i, j, k + c) } return { f, g, a } }
type Lattice = ReturnType<typeof lattice>
/** Broken faces: at every place the plane that stands out farthest wins, so faces meet in edges and never in slits. Returns the height; which plane it was in won. */
let won = 0
function faces(l: Lattice, u: number, v: number, lean: number, round: number) {
  const { f, g, a } = l, x = u * f, y = v * g, i = Math.floor(x), j = Math.floor(y); let best = -99
  for (let q = -2; q < 3; q++) for (let c = -2; c < 3; c++) { const ii = (((i + c) % f) + f) % f, jj = (((j + q) % g) + g) % g, o = (jj * f + ii) * 8, ex = x - (a[o]! + i + c - ii), ey = y - (a[o + 1]! + j + q - jj), z = (a[o + 2]! - 0.5) * 1.1 + (a[o + 3]! - 0.5) * lean * ex + (a[o + 4]! - 0.62) * lean * ey - round * (ex * ex + ey * ey); if (z > best) { best = z; won = o } }
  return best
}
const L1 = lattice(7, 9, 300), L2 = lattice(21, 30, 340), L3 = lattice(64, 90, 380), P1 = lattice(5, 5, 700), P2 = lattice(13, 13, 740)

const load = async (name: string, ch: 1 | 3) => { const { data, info } = await sharp(`${SCAN}${name}.jpg`).resize(1024, 1024).removeAlpha().toColourspace(ch === 1 ? 'b-w' : 'srgb').raw().toBuffer({ resolveWithObject: true }); return { data, ch: info.channels } }
const [photo, relief, rough] = await Promise.all([load('Color', 3), load('Displacement', 1), load('Roughness', 1)]) as [Awaited<ReturnType<typeof load>>, Awaited<ReturnType<typeof load>>, Awaited<ReturnType<typeof load>>]
const pick = (p: typeof photo, x: number, y: number, c: number) => { x = ((x % 1) + 1) % 1 * 1024; y = ((y % 1) + 1) % 1 * 1024; const i = Math.floor(x) & 1023, j = Math.floor(y) & 1023, a = x - Math.floor(x), b = y - Math.floor(y), q = (u: number, v: number) => p.data[((v & 1023) * 1024 + (u & 1023)) * p.ch + c]!; return ((q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b) / 255 }

/** The relief of the photo, turned so that its layers lie along the beds, in patches that grow over each other. The winning patch says where its colour comes from. */
const from = [0, 0]
function scanned(l: Lattice, u: number, v: number, metres: number, hold: number) {
  const { f, g, a } = l, x = u * f, y = v * g, i = Math.floor(x), j = Math.floor(y), k = M / metres; let best = -99
  for (let q = -1; q < 2; q++) for (let c = -1; c < 2; c++) {
    const ii = (((i + c) % f) + f) % f, jj = (((j + q) % g) + g) % g, o = (jj * f + ii) * 8, ex = x - (a[o]! + i + c - ii), ey = y - (a[o + 1]! + j + q - jj), d = ex * ex + ey * ey; if (d > 1.7) continue
    const s = a[o + 5]! < 0.5 ? 1 : -1, X = (ex / f) * k * s, Y = (ey / g) * k, w = 0.62 + (a[o + 6]! - 0.5) * 0.4, cc = Math.cos(w), ss = Math.sin(w), px = X * cc - Y * ss + a[o + 2]!, py = -(X * ss + Y * cc) + a[o + 3]!, z = pick(relief, px, py, 0) - hold * d + (a[o + 4]! - 0.5) * 0.25; if (z > best) { best = z; from[0] = px; from[1] = py }
  }
  return best
}

const h = new Float32Array(N * N), tone = new Float32Array(N * N), warm = new Float32Array(N * N), crack = new Float32Array(N * N), col = new Float32Array(N * N * 3), ruf = new Float32Array(N * N)
for (let j = 0, p = 0; j < N; j++) for (let i = 0; i < N; i++, p++) {
  const u = i / N, v = j / N, wv = fbm(u, v, 3, 3, 6, 40, 0.55) * 0.62 + fbm(u, v, 48, 60, 2, 47) * 0.02, wu = fbm(u, v, 4, 4, 6, 1, 0.55) * 0.5, y = (((v * M + wv) % M) + M) % M, bi = bedOf[Math.min(W, Math.floor(y / PX))]!, b = beds[bi]!, t = b.to - b.from, U = u + wu / M, V = v + wv / M
  // A bed shows in stretches: here it stands out as a ledge, there the wall runs over it.
  const show = smooth(fbm(u + bi * 0.137, v, 4, 2, 3, 80) * 1.5 + 0.52), q = (y - b.from) / t, step = b.out * (0.35 + 0.65 * show) + show * b.hard * (q - 0.35) * 0.2 * Math.min(1, t), top = b.to - y, foot = y - b.from, line = Math.min(top, foot)
  const f1 = faces(L1, U, V, 0.95, 0.24), w1 = won, f2 = faces(L2, U, V, 0.85, 0.24), w2 = won, f3 = faces(L3, U, V, 0.8, 0.24)
  const r1 = scanned(P1, U, V, 5.6, 0.32), r2 = scanned(P2, u + wu / M * 0.4, v + wv / M * 0.4, 1.9, 0.5), hard = b.hard
  let joint = 0, z = f1 * 0.42 + step + (r1 - 0.62) * 0.62 + f2 * (0.05 + 0.12 * hard) + f3 * 0.035 + (r2 - 0.6) * (0.11 + 0.05 * hard) + fbm(u, v, 3, 2, 3, 70) * 0.2
  { const xx = ((u * M + wu * 1.1 + fbm(u, v, 30, 30, 3, 150) * 0.07 + (q - 0.5) * t * 0.25) % M + M) % M, C = b.cuts!; let k = C.length - 1, xs = xx; if (xs < C[0]!) xs += M; while (k > 0 && xs + (q - 0.5) * t * b.blocks![k]![3]! < C[k]!) k--; const B = b.blocks![k]!, w = (C[k + 1] ?? C[0]! + M) - C[k]!, e = xs - C[k]!, d = Math.max(0, Math.min(e, w - e)), k1 = hard < 0.45 ? 0.3 * smooth((noise(u, v, 9, 9, 97) - 0.4) * 3) : 0.35 + 0.65 * smooth((noise(u, v, 7, 7, 96) - 0.25) * 2.4); z += (B[0]! + B[1]! * (e - w / 2) + B[2]! * (y - (b.from + b.to) / 2) * hard) * k1 - 0.05 * Math.exp(-d / 0.05) * k1; joint = Math.exp(-((d / 0.018) ** 2)) * smooth((noise(u, v, 13, 13, 95) - 0.45) * 4) * k1; z -= joint * 0.12 }
  if (hard < 0.45) z += fbm(u + wu / M, v + wv / M, 10, 80, 3, 130) * 0.13
  // Slits only where a bed line or a joint really stands open.
  const open = smooth((noise(u + bi * 0.31, v, 17, 17, 90) - 0.52) * 4) * show, slit = Math.exp(-((line / 0.02) ** 2)) * open; z -= slit * 0.16 + 0.05 * Math.exp(-line / 0.06) * show
  h[p] = z; crack[p] = Math.max(slit, joint); tone[p] = (1 + (L1.a[w1 + 6]! - 0.5) * 0.2 + (L2.a[w2 + 6]! - 0.5) * 0.12) * (hard < 0.45 ? 0.88 : 1); warm[p] = b.warm * 0.55 + clamp((L1.a[w1 + 7]! - 0.6) * 1.2)
  for (let c = 0; c < 3; c++) col[p * 3 + c] = pick(photo, from[0]!, from[1]!, c); ruf[p] = pick(rough, from[0]!, from[1]!, 0)
}
console.log(beds.length, 'beds')

/** Mean over a square, with wrap. */
function blur(a: Float32Array, R: number): Float32Array {
  const pass = (s: Float32Array) => { const o = new Float32Array(N * N), n = 2 * R + 1; for (let j = 0; j < N; j++) { let q = 0; for (let i = -R; i <= R; i++) q += s[j * N + (i & W)]!; for (let i = 0; i < N; i++) { o[i * N + j] = q / n; q += s[j * N + ((i + R + 1) & W)]! - s[j * N + ((i - R) & W)]! } } return o }
  return pass(pass(a))
}
// Weather takes what stands out alone.
for (let n = 0; n < 3; n++) { const b = blur(h, 3); for (let p = 0; p < h.length; p++) if (h[p]! > b[p]! + 0.012) h[p] = b[p]! + 0.012 + (h[p]! - b[p]! - 0.012) * 0.35 }
const b1 = blur(h, 5), b2 = blur(blur(h, 40), 40)

// Share of the sky a place on the wall sees: the horizon in twelve directions, up to 1.3 m.
const ao = new Float32Array(N * N), DIR = Array.from({ length: 12 }, (_, i) => [Math.cos(i * 0.5236 + 0.2), Math.sin(i * 0.5236 + 0.2)] as const), STEP = [2, 4, 7, 12, 20, 34, 58, 100, 170]
for (let j = 0, p = 0; j < N; j++) for (let i = 0; i < N; i++, p++) { let s = 0; const z = h[p]!; for (const [c, e] of DIR) { let m = 0; for (const d of STEP) { const t = (h[((j + Math.round(e * d)) & W) * N + ((i + Math.round(c * d)) & W)]! - z) / (d * PX); if (t > m) m = t } s += 1 - m / Math.sqrt(1 + m * m) } ao[p] = s / 12 }

const C = Buffer.alloc(N * N * 4), T = Buffer.alloc(N * N * 4), H = (i: number, j: number) => h[(j & W) * N + (i & W)]!, mean = [0, 0, 0]; let lo = 9, hi = -9
for (let j = 0, p = 0; j < N; j++) for (let i = 0; i < N; i++, p++) {
  const g = (k: number) => [(H(i + k, j) - H(i - k, j)) / (2 * k * PX), (H(i, j + k) - H(i, j - k)) / (2 * k * PX)] as const, [ax, ay] = g(1), [bx, by] = g(3), [cx, cy] = g(9); let sx = ax * 0.4 + bx * 0.4 + cx * 0.3, sy = ay * 0.4 + by * 0.4 + cy * 0.3; const l = Math.hypot(sx, sy), m = l > 0.9 ? (0.9 + (SLOPE - 0.9) * (1 - Math.exp(-(l - 0.9) / 1.4))) / l : 1; sx *= m; sy *= m
  const u = i / N, v = j / N, edge = clamp((h[p]! - b1[p]!) * 9, -0.5, 0.6), deep = clamp((b2[p]! - h[p]!) * 1.1, -0.35, 0.5), up = smooth(-sy * 0.7 - 0.12)
  // Rust runs out of the soft beds, grey and ochre lichen sits where it is light, dust lies on the steps.
  const rust = clamp(warm[p]! * 0.8 + fbm(u, v, 6, 4, 4, 500) * 0.55), li = smooth((fbm(u, v, 34, 34, 4, 520) * 0.6 + fbm(u, v, 7, 7, 3, 540) * 0.8 - 0.42) * 6) * (1 - rust) * clamp(ao[p]! * 1.6 - 0.6), och = smooth((fbm(u, v, 58, 58, 3, 560) + fbm(u, v, 9, 9, 2, 570) * 0.8 - 0.62) * 7) * 0.8
  const run = clamp(fbm(u, v, 46, 3, 4, 600) * 1.3 - 0.12) * 0.42
  const k = tone[p]! * (1 + edge * 0.55 - deep * 0.3) * (1 - crack[p]! * 0.42) * (1 - run); for (let c = 0; c < 3; c++) { let e = 0.42 + (col[p * 3 + c]! - 0.36) * 0.85; e *= k; e *= 1 + rust * [0.12, -0.05, -0.2][c]!; e = e + ([0.55, 0.55, 0.49][c]! - e) * li * 0.42; e = e + ([0.56, 0.43, 0.23][c]! - e) * och * li * 0.6; e = e + ([0.47, 0.42, 0.34][c]! - e) * up * 0.4; e = clamp(e, 0.05, 0.95); C[p * 4 + c] = Math.round(e * 255); mean[c]! += e / (N * N) }
  C[p * 4 + 3] = Math.round(clamp(ao[p]! ** 1.15, 0.05) * 255); T[p * 4] = Math.round((clamp(sx / SLOPE, -1, 1) * 0.5 + 0.5) * 255); T[p * 4 + 1] = Math.round((clamp(sy / SLOPE, -1, 1) * 0.5 + 0.5) * 255); T[p * 4 + 2] = Math.round(clamp(0.72 + (ruf[p]! - 0.5) * 0.5 + li * 0.1) * 255); T[p * 4 + 3] = Math.max(1, Math.round(clamp((h[p]! - LOW) / (HIGH - LOW)) * 255)); lo = Math.min(lo, h[p]!); hi = Math.max(hi, h[p]!)
}
console.log('height', lo.toFixed(2), hi.toFixed(2), 'mean colour #' + mean.map((c) => Math.round(c * 255).toString(16)).join(''))
// The picture is stored with v up, as the card wants it: row 0 is the top of the pile.
const save = (b: Buffer, f: string, q: number) => sharp(b, { raw: { width: N, height: N, channels: 4 } }).flip().webp({ quality: q, alphaQuality: 82, exact: true, effort: 5, smartSubsample: true }).toFile(OUT + f)
const [a, b] = await Promise.all([save(C, 'strata-c.webp', 50), save(T, 'strata-m.webp', 72)]); console.log('KB', Math.round(a.size / 1024), Math.round(b.size / 1024))

const view = process.argv[2]
if (view) { // Evening sun from the upper left, as a wall would show it.
  const P = Buffer.alloc(N * N * 3), L = [-0.62, 0.34, 0.7]; for (let j = 0, p = 0; j < N; j++) for (let i = 0; i < N; i++, p++) { const sx = (T[p * 4]! / 127.5 - 1) * SLOPE, sy = (T[p * 4 + 1]! / 127.5 - 1) * SLOPE, l = 1 / Math.hypot(sx, sy, 1), z = h[p]!; let lit = clamp((-sx * L[0]! - sy * L[1]! + L[2]!) * l), sh = 1; for (let k = 2; k < 90; k += 3) { const t = k * PX / 0.71; if (H(Math.round(i - 0.877 * k), Math.round(j + 0.48 * k)) > z + t * L[2]! + 0.012) { sh = 0.0; break } } lit *= sh; const s = 0.42 * (ao[p]! ** 1.15); for (let c = 0; c < 3; c++) { const e = (C[p * 4 + c]! / 255) ** 2.2 * (lit * [2.9, 2.2, 1.5][c]! + s * [0.8, 0.95, 1.2][c]!); P[((N - 1 - j) * N + i) * 3 + c] = Math.round(clamp((e * 1.5) ** 0.4545) * 255) } }
  await sharp(P, { raw: { width: N, height: N, channels: 3 } }).jpeg({ quality: 88 }).toFile(view)
}
