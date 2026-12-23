import { mkdirSync, statSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

// Turns photographs into the tiles of games/engine-real/surface.ts: seamless,
// without baked light, with height, roughness and occlusion worked out from the
// picture. Also builds the decal sheet.
//
//   npx tsx scripts/make-surface.ts --from <folder with the photos> [name ...] [--sheet <folder for 3 by 3 checks>]
//
// Every tile becomes two pictures: <name>-c.webp is the colour, <name>-m.webp holds
// height in green, where WebP keeps the most detail, roughness in red and occlusion in blue.

const N = 1024
const args = process.argv.slice(2)
const value = (n: string) => { const i = args.indexOf(`--${n}`); if (i < 0) return undefined; const [, v] = args.splice(i, 2); return v }
const from = value('from'), sheet = value('sheet')
const out = path.resolve(import.meta.dirname, '../public/game-assets/real/surface')

type Plane = Float32Array
interface Photo { w: number; h: number; c: [Plane, Plane, Plane] }
const wrap = (i: number, n: number) => ((i % n) + n) % n
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
const step = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const map = (n: number, f: (i: number) => number) => { const p = new Float32Array(n); for (let i = 0; i < n; i++) p[i] = f(i); return p }

async function load(name: string): Promise<Photo> {
  const { data, info } = await sharp(path.join(from!, `${name}.png`)).removeAlpha().raw().toBuffer({ resolveWithObject: true }), n = info.width * info.height
  return { w: info.width, h: info.height, c: [0, 1, 2].map((k) => map(n, (i) => data[i * 3 + k]! / 255)) as Photo['c'] }
}

/** Repeating blur: three box passes look like a Gaussian. */
function blur(p: Plane, w: number, h: number, r: number): Plane {
  let a = p, b = new Float32Array(p.length)
  const R = Math.max(1, Math.round(r * 0.6)), k = 1 / (2 * R + 1)
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) { let s = 0; for (let x = -R; x <= R; x++) s += a[y * w + wrap(x, w)]!; for (let x = 0; x < w; x++) { b[y * w + x] = s * k; s += a[y * w + wrap(x + R + 1, w)]! - a[y * w + wrap(x - R, w)]! } }
    const c = new Float32Array(p.length)
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -R; y <= R; y++) s += b[wrap(y, h) * w + x]!; for (let y = 0; y < h; y++) { c[y * w + x] = s * k; s += b[wrap(y + R + 1, h) * w + x]! - b[wrap(y - R, h) * w + x]! } }
    a = c; b = new Float32Array(p.length)
  }
  return a
}
const lumOf = (p: Photo) => map(p.w * p.h, (i) => p.c[0][i]! * 0.3 + p.c[1][i]! * 0.59 + p.c[2][i]! * 0.11)
const meanOf = (p: Plane) => { let s = 0; for (const v of p) s += v; return s / p.length }

const flip = (p: Photo): Photo => ({ w: p.h, h: p.w, c: p.c.map((q) => map(q.length, (i) => q[(i % p.h) * p.w + Math.floor(i / p.h)]!)) as Photo['c'] })

/** Best width of the repeat between lo and hi, and where to cut, by comparing a strip with every later strip. */
function period(p: Photo, lo: number, hi: number, strip: number): { at: number; size: number } {
  const l = blur(lumOf(p), p.w, p.h, 3)
  let best = Infinity, at = 0, size = hi
  for (let w = lo; w <= hi; w++) for (let x0 = 0; x0 + w + strip <= p.w; x0 += 2) {
    let s = 0, n = 0
    for (let y = 0; y < p.h; y += 5) for (let x = 0; x < strip; x += 3) { const d = l[y * p.w + x0 + x]! - l[y * p.w + x0 + w + x]!; s += d * d; n++ }
    if (s / n < best) { best = s / n; at = x0; size = w }
  }
  return { at, size }
}

/** Cuts a strip that repeats along x: the right end is sewn onto the left end along the path where they differ least. */
function sew(p: Photo, at: number, size: number, over: number, soft: number, closed: boolean): Photo {
  const { h } = p, W = p.w, l = lumOf(p), cost = new Float32Array(over * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < over; x++) { let d = 0; for (const c of p.c) { const e = c[y * W + at + x]! - c[y * W + at + size + x]!; d += e * e } cost[y * over + x] = d + 0.02 * Math.abs(l[y * W + at + x]! - l[y * W + at + Math.min(size - 1, x + 1)]!) }
  const walk = (fixed: number) => {
    const acc = new Float32Array(cost), prev = new Int16Array(over * h)
    if (fixed >= 0) for (let x = 0; x < over; x++) if (x !== fixed) acc[x] = 1e9
    for (let y = 1; y < h; y++) for (let x = 0; x < over; x++) { let b = acc[(y - 1) * over + x]!, k = x; for (const q of [x - 1, x + 1]) if (q >= 0 && q < over && acc[(y - 1) * over + q]! < b) { b = acc[(y - 1) * over + q]!; k = q } acc[y * over + x]! += b; prev[y * over + x] = k }
    let x = fixed
    if (x < 0) { x = 0; for (let i = 1; i < over; i++) if (acc[(h - 1) * over + i]! < acc[(h - 1) * over + x]!) x = i }
    const line = new Int16Array(h); for (let y = h - 1; y >= 0; y--) { line[y] = x; x = prev[y * over + x]! }
    return line
  }
  // The first cut already repeats, so the second one has to begin and end at the same place.
  let line = walk(-1); if (closed) line = walk(line[h >> 1]!)
  const c = p.c.map((q) => { const o = new Float32Array(size * h); for (let y = 0; y < h; y++) for (let x = 0; x < size; x++) { const a = q[y * W + at + x]!; if (x >= over) { o[y * size + x] = a; continue } const k = step(line[y]! - soft, line[y]! + soft, x); o[y * size + x] = a * k + q[y * W + at + size + x]! * (1 - k) } return o })
  return { w: size, h, c: c as Photo['c'] }
}

async function resize(p: Photo, w: number, h: number): Promise<Photo> {
  // Repeat a border before scaling, so the filter sees across the seam.
  const m = 16, W = p.w + 2 * m, H = p.h + 2 * m, b = Buffer.alloc(W * H * 3)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) b[(y * W + x) * 3 + k] = Math.round(clamp(p.c[k]![wrap(y - m, p.h) * p.w + wrap(x - m, p.w)]!) * 255)
  const mx = Math.round((m * w) / p.w), my = Math.round((m * h) / p.h)
  const d = await sharp(b, { raw: { width: W, height: H, channels: 3 } }).resize(w + 2 * mx, h + 2 * my, { fit: 'fill', kernel: 'lanczos3' }).extract({ left: mx, top: my, width: w, height: h }).raw().toBuffer()
  return { w, h, c: [0, 1, 2].map((k) => map(w * h, (i) => d[i * 3 + k]! / 255)) as Photo['c'] }
}

/** Takes out light and shade that are wider than the material's own pattern. */
function even(p: Photo, wide: number, amount: number) {
  for (const c of p.c) { const b = blur(c, p.w, p.h, wide), m = meanOf(c); for (let i = 0; i < c.length; i++) c[i] = clamp(c[i]! * (1 + amount * (m / Math.max(0.03, b[i]!) - 1))) }
}

interface Job {
  photo?: string
  /** Search range for the repeat of a regular pattern, across and down. Without it any cut will do. */
  grid?: [number, number, number, number]
  even?: [number, number]
  /** Height from 0 to 1. l is brightness, s how colourful, b(r) the brightness blurred. */
  height: (t: Look) => Plane
  rough: (t: Look, h: Plane) => Plane
  /** Radii and strength of the occlusion. */
  ao: [number, number][]
  q?: [number, number]
  size?: number
  /** Share of the photo's own colourfulness that stays. */
  keep?: number
  /** Takes most colour out of the plaster and leaves the brick. */
  fade?: boolean
}
interface Look { p: Photo; l: Plane; s: Plane; n: number; b: (r: number) => Plane; r: Plane; g: Plane; bl: Plane }

/** Sum of brightness bands: each is what one blur sees and the next wider one does not. */
const bands = (t: Look, base: number, ...list: [number, number, number][]) => {
  const o = new Float32Array(t.n).fill(base)
  for (const [a, b, k] of list) { const x = a ? t.b(a) : t.l, y = t.b(b); for (let i = 0; i < t.n; i++) o[i]! += (x[i]! - y[i]!) * k }
  return o
}
/** Fills small holes in a 0 to 1 mask and rounds its outline. */
const close = (m: Plane, w: number, h: number, r: number, cut = 0.5, soft = 0.16) => { const b = blur(m, w, h, r); return map(m.length, (i) => step(cut - soft, cut + soft, b[i]!)) }

const JOBS: Record<string, Job> = {
  concrete: { even: [130, 0.8], height: (t) => bands(t, 0.62, [0, 3, 1.5], [3, 12, 1.1], [12, 60, 0.7]), rough: (t, h) => map(t.n, (i) => clamp(0.62 - (t.l[i]! - 0.55) * 0.9 + (0.6 - h[i]!) * 0.5)), ao: [[5, 1.4], [18, 0.6]] },
  plaster: {
    even: [150, 0.7],
    height: (t) => {
      // Brick shows where red leads and blue is not far behind green. Ochre plaster has far less blue.
      const red = map(t.n, (i) => step(1.2, 1.38, t.r[i]! / Math.max(0.05, t.g[i]!)) * step(0.55, 0.68, t.bl[i]! / Math.max(0.05, t.g[i]!)))
      const hole = close(close(red, t.p.w, t.p.h, 15, 0.27, 0.07), t.p.w, t.p.h, 4), d = bands(t, 0, [0, 3, 0.9], [3, 14, 0.8], [14, 60, 0.35])
      return map(t.n, (i) => clamp((0.8 + d[i]! * 0.55) * (1 - hole[i]!) + (0.26 + d[i]! * 0.7) * hole[i]!))
    },
    rough: (t, h) => map(t.n, (i) => clamp(0.72 + (0.55 - t.l[i]!) * 0.5 - (h[i]! < 0.45 ? 0.06 : 0))), ao: [[6, 1.2], [22, 0.9]], q: [78, 82], fade: true,
  },
  brick: {
    grid: [1095, 1145, 1130, 1215], even: [160, 0.7], keep: 0.85,
    height: (t) => {
      // Joints are pale and grey. Dark burnt bricks are grey too, but much darker.
      const joint = map(t.n, (i) => step(0.3, 0.2, t.s[i]!) * step(0.24, 0.34, t.l[i]!)), j = close(joint, t.p.w, t.p.h, 2.4, 0.46, 0.2), d = bands(t, 0, [0, 3, 1], [3, 12, 0.7])
      return map(t.n, (i) => clamp((0.82 + d[i]! * 0.8) * (1 - j[i]!) + (0.2 + d[i]! * 0.6) * j[i]!))
    },
    rough: (t, h) => map(t.n, (i) => clamp(0.55 + (0.35 - t.l[i]!) * 0.5 + (h[i]! < 0.5 ? 0.35 : 0))), ao: [[4, 0.9], [12, 0.7]], q: [78, 82],
  },
  'asphalt-cracked': { even: [120, 0.8], height: (t) => { const c = bands(t, 0, [1.5, 9, -1]); return map(t.n, (i) => clamp(0.66 + bandsOnce(t)[i]! - step(0.035, 0.1, c[i]!) * 0.5)) }, rough: (t) => map(t.n, (i) => clamp(0.6 - (t.l[i]! - 0.33) * 0.8)), ao: [[4, 1.1], [12, 0.8]], q: [74, 80] },
  paving: {
    grid: [900, 980, 900, 980], even: [200, 0.6], keep: 0.9,
    height: (t) => { const d = bands(t, 0, [0, 3, 0.9], [3, 14, 0.7], [14, 50, 0.3]), dark = bands(t, 0, [2, 16, -1]), j = close(map(t.n, (i) => step(0.05, 0.13, dark[i]!) + step(0.26, 0.4, t.s[i]!)), t.p.w, t.p.h, 3, 0.42, 0.2); return map(t.n, (i) => clamp((0.78 + d[i]! * 0.7) * (1 - j[i]!) + (0.28 + d[i]!) * j[i]!)) },
    rough: (t, h) => map(t.n, (i) => clamp(0.58 - (t.l[i]! - 0.45) * 0.8 + (h[i]! < 0.45 ? 0.3 : 0))), ao: [[5, 1], [16, 0.8]],
  },
  dirt: { even: [110, 0.85], height: (t) => bands(t, 0.42, [0, 3, 1.1], [3, 10, 1.5], [10, 40, 0.9]), rough: (t) => map(t.n, (i) => clamp(0.72 - (t.l[i]! - 0.4) * 0.5)), ao: [[4, 1.1], [14, 0.8]], q: [72, 78] },
  mud: { even: [130, 0.8], height: (t) => bands(t, 0.5, [0, 3, 0.7], [3, 14, 1.4], [14, 60, 1.5]), rough: (t, h) => map(t.n, (i) => clamp(0.3 + h[i]! * 0.55 - (t.l[i]! - 0.25) * 0.4)), ao: [[6, 0.9], [22, 0.9]], q: [74, 80] },
  grass: { even: [120, 0.8], height: (t) => bands(t, 0.5, [0, 2, 0.9], [2, 8, 1.2], [8, 30, 0.9]), rough: (t) => map(t.n, (i) => clamp(0.55 + (0.4 - t.l[i]!) * 0.7)), ao: [[4, 1.2], [14, 0.8]], q: [66, 72] },
  rock: { even: [170, 0.75], height: (t) => bands(t, 0.5, [0, 3, 0.7], [3, 12, 1.1], [12, 50, 1.1]), rough: (t) => map(t.n, (i) => clamp(0.55 + (0.4 - t.l[i]!) * 0.6)), ao: [[5, 1], [20, 0.9]], q: [72, 78] },
  planks: {
    grid: [1070, 1125, 1100, 1210], even: [260, 0.5],
    height: (t) => { const d = bands(t, 0, [0, 3, 1.2], [3, 12, 0.6]), gap = map(t.n, (i) => step(0.24, 0.13, t.l[i]!)), g = close(gap, t.p.w, t.p.h, 1.6, 0.4, 0.2); return map(t.n, (i) => clamp((0.74 + d[i]!) * (1 - g[i]!) + 0.06 * g[i]!)) },
    rough: (t) => map(t.n, (i) => clamp(0.5 - (t.l[i]! - 0.42) * 0.8)), ao: [[4, 1], [10, 0.7]],
  },
  'metal-painted': {
    even: [150, 0.8],
    height: (t) => { const chip = map(t.n, (i) => clamp(step(0.6, 0.48, t.l[i]!) + step(0.34, 0.5, t.s[i]!) * step(0.62, 0.5, t.l[i]!))), c = close(chip, t.p.w, t.p.h, 1.8, 0.45, 0.2), d = bands(t, 0, [0, 2, 0.35], [2, 9, 0.4]); return map(t.n, (i) => clamp((0.82 + d[i]!) * (1 - c[i]!) + (0.28 + d[i]! * 1.2) * c[i]!)) },
    rough: (t, h) => map(t.n, (i) => clamp(0.2 + (0.72 - t.l[i]!) * 0.5 + (h[i]! < 0.55 ? 0.5 : 0) + t.s[i]! * 0.3)), ao: [[4, 0.7]], q: [80, 84],
  },
  'metal-rusted': { even: [110, 0.75], height: (t) => bands(t, 0.55, [0, 3, 1], [3, 12, 0.8]), rough: (t) => map(t.n, (i) => clamp(0.25 + t.s[i]! * 0.9)), ao: [[4, 1.1], [14, 0.7]], q: [72, 78], keep: 0.62 },
  steel: { even: [110, 0.8], height: (t) => bands(t, 0.6, [0, 2, 1.6], [2, 10, 0.8]), rough: (t) => { const s = bands(t, 0, [0, 40, 1]); return map(t.n, (i) => clamp(0.5 + s[i]! * -2.2)) }, ao: [[4, 0.4]], q: [82, 86] },
  canvas: { grid: [560, 640, 560, 640], even: [60, 0.9], size: 512, height: (t) => bands(t, 0.5, [0, 7, 2]), rough: (t) => map(t.n, (i) => clamp(0.6 + (0.6 - t.l[i]!) * 0.8)), ao: [[4, 0.8]], q: [84, 88] },
  skin: { even: [80, 0.85], size: 512, height: (t) => bands(t, 0.6, [0, 3, 2.4], [3, 10, 1.8]), rough: (t) => { const d = bands(t, 0, [0, 8, 1]); return map(t.n, (i) => clamp(0.5 - d[i]! * 2)) }, ao: [[4, 0.7]], q: [84, 88] },
  bark: { even: [170, 0.6], height: (t) => bands(t, 0.5, [0, 3, 0.6], [3, 12, 1], [12, 45, 1.4]), rough: (t) => map(t.n, (i) => clamp(0.6 + (0.4 - t.l[i]!) * 0.5)), ao: [[6, 0.9], [22, 1]], q: [70, 76] },
  rubble: { even: [170, 0.75], height: (t) => bands(t, 0.42, [0, 3, 0.4], [3, 12, 0.7], [12, 40, 1.5]), rough: (t) => map(t.n, (i) => clamp(0.6 - (t.l[i]! - 0.5) * 0.4)), ao: [[6, 1], [24, 1]], q: [72, 78], keep: 0.7 },
  'roof-tile': {
    grid: [1080, 1210, 1080, 1210], even: [260, 0.5],
    height: (t) => { const d = bands(t, 0, [0, 3, 0.6], [3, 12, 0.5]), dark = map(t.n, (i) => step(0.03, 0.2, t.b(20)[i]! * 1.6 - t.b(2)[i]! * 1.6)), long = blur(dark, t.p.w, t.p.h, 15), gap = close(dark, t.p.w, t.p.h, 5, 0.42, 0.16).map((v, i) => v * step(0.19, 0.3, long[i]!)); return map(t.n, (i) => clamp(0.68 + d[i]! - gap[i]! * 0.55)) },
    rough: (t) => map(t.n, (i) => clamp(0.55 - (t.l[i]! - 0.4) * 0.4)), ao: [[5, 1], [16, 0.7]],
  },
}
function bandsOnce(t: Look): Plane { const k = t as Look & { fine?: Plane }; return (k.fine ??= bands(t, 0, [0, 3, 0.9], [3, 9, 0.5])) }
function mute(t: Look, keep: number) { for (const c of t.p.c) for (let i = 0; i < t.n; i++) c[i] = clamp(t.l[i]! + (c[i]! - t.l[i]!) * keep) }

function look(p: Photo): Look {
  const l = lumOf(p), n = p.w * p.h, memo = new Map<number, Plane>()
  const s = map(n, (i) => { const a = Math.max(p.c[0][i]!, p.c[1][i]!, p.c[2][i]!), b = Math.min(p.c[0][i]!, p.c[1][i]!, p.c[2][i]!); return a < 0.02 ? 0 : (a - b) / a })
  return { p, l, s, n, r: p.c[0], g: p.c[1], bl: p.c[2], b: (r) => { let v = memo.get(r); if (!v) memo.set(r, (v = blur(l, p.w, p.h, r))); return v } }
}

const png = (w: number, h: number, f: (i: number, k: number) => number) => { const b = Buffer.alloc(w * h * 3); for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) b[i * 3 + k] = Math.round(clamp(f(i, k)) * 255); return sharp(b, { raw: { width: w, height: h, channels: 3 } }) }
const hex = (p: Photo) => `#${p.c.map((c) => { let s = 0; for (const v of c) s += v ** 2.2; return Math.round((s / c.length) ** (1 / 2.2) * 255).toString(16).padStart(2, '0') }).join('')}`

/** Intact asphalt, laid from small patches of the photo that have no crack in them. Gravel this fine hides the joints. */
function quilt(src: Photo, size: number, patch: number, pitch: number): Photo {
  const l = lumOf(src), a = blur(l, src.w, src.h, 2), b = blur(l, src.w, src.h, 18), bad = map(l.length, (i) => step(0.02, 0.05, b[i]! - a[i]!) + 0.6 * step(0.02, 0.05, a[i]! - b[i]!)), sum = blur(bad, src.w, src.h, patch * 0.33)
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const good = Array.from({ length: 14000 }, () => ({ x: Math.floor(rnd() * (src.w - patch)), y: Math.floor(rnd() * (src.h - patch)) })).map((g) => ({ ...g, k: sum[(g.y + (patch >> 1)) * src.w + g.x + (patch >> 1)]! })).sort((p, q) => p.k - q.k).slice(0, 380)
  const top = map(size * size, () => 0), o = src.c.map(() => new Float32Array(size * size)) as Photo['c'], tone = src.c.map(meanOf), n = Math.round((size / pitch) ** 2 * 2)
  // Each pixel shows the patch that is highest there. A patch is a dome. They lie anywhere: on a grid their rims would show as a weave.
  for (let k = 0; k < n; k++) {
    const g = good[Math.floor(rnd() * good.length)]!, X = Math.floor(rnd() * size), Y = Math.floor(rnd() * size), m = src.c.map((c) => { let t = 0; for (let j = 0; j < patch; j += 2) for (let i = 0; i < patch; i += 2) t += c[(g.y + j) * src.w + g.x + i]!; return t / (patch / 2) ** 2 }), lift = rnd() * 0.25
    for (let j = 0; j < patch; j++) for (let i = 0; i < patch; i++) {
      const q = wrap(Y + j, size) * size + wrap(X + i, size), p = (g.y + j) * src.w + g.x + i, d = 1.001 - Math.hypot(i / patch - 0.5, j / patch - 0.5) * 2
      if (d <= 0) continue
      const high = d + lift, k = step(-0.04, 0.04, high - top[q]!)
      for (let c = 0; c < 3; c++) o[c]![q] = o[c]![q]! * (1 - k) + (src.c[c]![p]! + tone[c]! - m[c]!) * k
      if (high > top[q]!) top[q] = high
    }
  }
  return { w: size, h: size, c: o }
}

/** Grit and blades hide the losses of small files, and every street loads these. */
const NOISY: Record<string, [number, number]> = { grass: [58, 62], dirt: [58, 62], 'asphalt-cracked': [62, 66], asphalt: [60, 64], planks: [66, 72], bark: [62, 66], rock: [66, 70], 'metal-rusted': [66, 72] }

async function tile(name: string) {
  const intact = name === 'asphalt', j: Job = intact ? { even: [40, 0.9], height: (t) => bands(t, 0.6, [0, 3, 1], [3, 9, 0.6]), rough: JOBS['asphalt-cracked']!.rough, ao: [[4, 1]], q: [74, 80] } : JOBS[name]!, size = j.size ?? N
  let p = await load(intact ? 'asphalt-cracked' : j.photo ?? name), note = ''
  if (j.grid) {
    const [a, b, c, d] = j.grid, strip = name === 'canvas' ? 60 : 26
    const h = period(p, a, Math.min(b, p.w - strip - 1), strip); p = sew(p, h.at, h.size, strip, 5, false)
    let q = flip(p); const v = period(q, c, Math.min(d, q.w - strip - 1), strip); q = sew(q, v.at, v.size, strip, 5, true); p = flip(q)
    note = ` repeat ${h.size} by ${v.size}`
  } else { p = sew(p, 0, p.w - 200, 200, 7, false); p = flip(sew(flip(p), 0, p.h - 200, 200, 7, true)) }
  p = await resize(p, size, size)
  if (intact) p = quilt(p, N, 88, 32)
  if (j.even) even(p, (j.even[0] * size) / N, j.even[1])
  if (j.keep !== undefined) mute(look(p), j.keep)
  const tone = p.c.map(meanOf), t = look(p), h = j.height(t), r = j.rough(t, h), ao = new Float32Array(t.n).fill(1)
  if (j.fade) {
    // Ochre goes grey wherever it is, the red of the brick stays, a little duller.
    const red = blur(map(t.n, (i) => step(1.22, 1.45, t.r[i]! / Math.max(0.05, t.g[i]!)) * step(0.55, 0.45, h[i]!)), p.w, p.h, 1.6)
    p.c.forEach((c, q) => { for (let i = 0; i < t.n; i++) { const k = clamp(red[i]! * 1.3); c[i] = c[i]! * k * 0.68 + t.l[i]! * [1.05, 0.99, 0.88][q]! * (1 - k * 0.68) } tone[q] = meanOf(c) })
  }
  for (const [s, k] of j.ao) { const b = blur(h, p.w, p.h, s); for (let i = 0; i < t.n; i++) ao[i]! *= 1 - clamp((b[i]! - h[i]!) * k * 1.6, 0, 0.75) }
  // The camera already saw darker hollows. The shader draws them again, so give a third of it back.
  p.c.forEach((c, k) => { for (let i = 0; i < t.n; i++) c[i] = c[i]! / (1 - (1 - ao[i]!) * (j.fade ? 0 : 0.35)); const g = tone[k]! / meanOf(c); for (let i = 0; i < t.n; i++) c[i] = clamp(c[i]! * g) })
  const [qc, qm] = NOISY[name] ?? j.q ?? [76, 82], C = path.join(out, `${name}-c.webp`), M = path.join(out, `${name}-m.webp`)
  await png(size, size, (i, k) => p.c[k]![i]!).webp({ quality: qc, effort: 6, smartSubsample: true }).toFile(C)
  await png(size, size, (i, k) => [r, h, ao][k]![i]!).webp({ quality: qm, effort: 6, smartSubsample: true }).toFile(M)
  if (sheet) {
    const one = await sharp(C).resize(420, 420).toBuffer(), m = await sharp(M).resize(420, 420).toBuffer(), nine = []
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) nine.push({ input: one, left: x * 420, top: y * 420 })
    const g = await sharp(M).resize(630, 630).extractChannel(1).toColourspace('srgb').toBuffer()
    await sharp({ create: { width: 1260 + 630, height: 1260, channels: 3, background: '#000' } }).composite([...nine, { input: g, left: 1260, top: 0 }, { input: await sharp(m).resize(630, 630).toBuffer(), left: 1260, top: 630 }]).jpeg({ quality: 86 }).toFile(path.join(sheet, `${name}.jpg`))
  }
  return `${name.padEnd(16)} ${hex(p)}  ${Math.round(statSync(C).size / 1024)} + ${Math.round(statSync(M).size / 1024)} KB${note}`
}

// ---- Decals -----------------------------------------------------------------

/** One mark: colour, height in cell widths, and how much of it covers the wall. */
interface Mark { w: number; h: number; c: Photo['c']; z: Plane; a: Plane }
const crop = async (p: Photo, x: number, y: number, w: number, h: number, W: number, H = W): Promise<Photo> => resize({ w, h, c: p.c.map((c) => { const o = new Float32Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) o[j * w + i] = c[clamp(y + j, 0, p.h - 1) * p.w + clamp(x + i, 0, p.w - 1)]!; return o }) as Photo['c'] }, W, H)
const noise = (seed: number) => { let t = seed; const g = Array.from({ length: 4096 }, () => (t = (t * 16807) % 2147483647) / 2147483647), one = (x: number, y: number, n: number) => { const i = Math.floor(x), j = Math.floor(y), a = step(0, 1, x - i), b = step(0, 1, y - j), q = (u: number, v: number) => g[(wrap(v, n) * 61 + wrap(u, n) * 7 + n * 13) & 4095]!; return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b }; return (x: number, y: number, n: number, oct = 4) => { let v = 0, k = 1, s = 0; for (let o = 0; o < oct; o++, n *= 2, k *= 0.55) { v += one(x * n, y * n, n) * k; s += k } return v / s } }
/** Keeps what hangs together with the middle, and everything enclosed by it. */
function grow(m: Plane, w: number, h: number, r: number): Plane {
  const on = new Float32Array(w * h), todo: number[] = [], free = new Float32Array(w * h).fill(1)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - w / 2, y - h / 2) < r) { on[y * w + x] = 1; todo.push(y * w + x) }
  const walk = (list: number[], ok: (i: number) => boolean) => { while (list.length) { const i = list.pop()!, x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && ok(j)) list.push(j) } }
  walk(todo, (j) => (on[j] || m[j]! < 0.5 ? false : ((on[j] = 1), true)))
  const rim: number[] = []; for (let x = 0; x < w; x++) for (const i of [x, (h - 1) * w + x]) if (!on[i]) { free[i] = 0; rim.push(i) }
  for (let y = 0; y < h; y++) for (const i of [y * w, y * w + w - 1]) if (!on[i]) { free[i] = 0; rim.push(i) }
  walk(rim, (j) => (on[j] || !free[j] ? false : ((free[j] = 0), true)))
  return free
}

async function decals() {
  const holes = await load('holes'), stains = await load('stains'), posters = await load('posters'), S = 1024
  const C = [0, 1, 2].map(() => new Float32Array(S * S)) as Photo['c'], Z = new Float32Array(S * S), A = new Float32Array(S * S), nz = noise(5)
  const put = (m: Mark, x: number, y: number, loop = false) => {
    // Colour runs on under the clear parts, so that no pale rim shows when the sheet is seen from far away.
    const full = map(m.a.length, (i) => (m.a[i]! > 0.3 ? 1 : 0.0001)), c = m.c.map((q) => Float32Array.from(q)) as Photo['c']
    for (const r of [2, 6, 18]) { const k = blur(full, m.w, m.h, r); m.c.forEach((q, n) => { const b = blur(map(q.length, (i) => q[i]! * full[i]!), m.w, m.h, r); for (let i = 0; i < b.length; i++) if (full[i]! < 0.5 && k[i]! > 0.004 && c[n]![i] === q[i]) c[n]![i] = b[i]! / k[i]! }) }
    for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) { const q = (y + j) * S + x + i, p = j * m.w + i, e = loop ? 1 : step(0, 4, Math.min(i, j, m.w - 1 - i, m.h - 1 - j)); for (let k = 0; k < 3; k++) C[k]![q] = c[k]![p]!; Z[q] = m.z[p]!; A[q] = m.a[p]! * e }
  }
  const grey = (v: number, n: number, warm = 0.04) => [v * (1 + warm), v, v * (1 - warm * 1.6)].map((x) => new Float32Array(n).fill(x)) as Photo['c']
  // Posters: bleached by years of sun, and creased.
  for (let k = 0; k < 4; k++) {
    const p = await crop(posters, [36, 634][k % 2]!, [12, 622][k >> 1]!, 580, 612, 256), n = 256 * 256, l = lumOf(p), a = map(n, (i) => step(0.32, 0.12, p.c[1][i]! - Math.max(p.c[0][i]!, p.c[2][i]!))), b = blur(l, 256, 256, 3), g = map(n, (i) => nz((i % 256) / 256, Math.floor(i / 256) / 256, 3 + k))
    p.c.forEach((c, q) => { for (let i = 0; i < n; i++) c[i] = clamp((l[i]! * 0.7 + Math.min(c[i]!, q === 1 ? Math.max(p.c[0][i]!, p.c[2][i]!) : 1) * 0.3) * [0.8, 0.78, 0.71][q]! * (0.62 + g[i]! * 0.55) + 0.05) })
    put({ w: 256, h: 256, c: p.c, z: map(n, (i) => (l[i]! - b[i]!) * 0.035 + a[i]! * 0.004), a: map(n, (i) => a[i]! * (1 - step(0.69, 0.715, g[i]! * 0.75 + nz((i % 256) / 256, Math.floor(i / 256) / 256, 9 + k) * 0.35) * 0.9)) }, k * 256, 0)
  }
  // Crack, leak, scorch, oil. Black on white, so the ink is the cover.
  const ink = async (x: number, y: number, w: number, h: number) => { const p = await crop(stains, x, y, w, h, 256), l = lumOf(p); return map(l.length, (i) => clamp((0.965 - l[i]!) * 1.12)) }
  { const a = await ink(22, 22, 590, 590), b = blur(a, 256, 256, 1.2); put({ w: 256, h: 256, c: grey(0.085, a.length), z: map(a.length, (i) => -b[i]! * 0.02), a: map(a.length, (i) => clamp(a[i]! * 1.5)) }, 0, 256) }
  { const a = await ink(648, 30, 580, 580); put({ w: 256, h: 256, c: grey(0.17, a.length, 0.12), z: new Float32Array(a.length), a: map(a.length, (i) => a[i]! * 0.8 * step(0, 10, 256 - Math.floor(i / 256))) }, 256, 256) }
  { const a = await ink(14, 630, 600, 600); put({ w: 256, h: 256, c: grey(0.05, a.length), z: map(a.length, (i) => nz((i % 256) / 256, Math.floor(i / 256) / 256, 24, 3) * 0.006 * a[i]!), a: map(a.length, (i) => a[i]! * 0.94) }, 512, 256) }
  { const a = await ink(648, 738, 580, 330); put({ w: 256, h: 256, c: grey(0.07, a.length, 0.08), z: new Float32Array(a.length), a: map(a.length, (i) => step(0.1, 0.55, a[i]!) * (0.62 + a[i]! * 0.3)) }, 768, 256) }
  // Bullet holes, cut out of the photo along the edge of the damage.
  const cell = holes.w / 4
  const hole = async (row: number, k: number, wide: number, W: number): Promise<Mark> => {
    const p = await crop(holes, Math.round((k + 0.51) * cell - wide / 2), Math.round((row + 0.51) * cell - wide / 2), wide, wide, W), n = W * W, l = lumOf(p), u = W / 128
    if (row === 3) {
      const d = map(n, (i) => Math.hypot((i % W) - W / 2, Math.floor(i / W) - W / 2) / u), pit = map(n, (i) => step(7.5, 5, d[i]!)), v = map(n, (i) => (0.42 + 0.55 * step(0.15, 0.8, l[i]!)) * (1 - pit[i]! * 0.97))
      return { w: W, h: W, c: [v, v, v], z: map(n, (i) => l[i]! * 0.03), a: map(n, (i) => Math.max(step(0.07, 0.5, l[i]!) * 0.92, pit[i]! * 0.95)) }
    }
    const rim = map(n, (i) => { const d = Math.hypot((i % W) - W / 2, Math.floor(i / W) - W / 2) / W; return d > 0.4 && d < 0.5 ? 1 : 0 }), all = meanOf(rim), bg = p.c.map((c) => meanOf(map(n, (i) => c[i]! * rim[i]!)) / all), fine = p.c.map((c) => blur(c, W, W, 1.1 * u))
    const off = map(n, (i) => { const d = Math.hypot((i % W) - W / 2, Math.floor(i / W) - W / 2) / W, dl = (fine[0]![i]! - bg[0]!) * 0.3 + (fine[1]![i]! - bg[1]!) * 0.59 + (fine[2]![i]! - bg[2]!) * 0.11; return (row === 2 ? Math.max(dl * 1.5, -dl * 0.6) : Math.abs(dl) * (row === 1 ? 1 : 1.35)) - (row === 1 ? 0.075 : 0.055) - step(0.22, 0.5, d) * 0.07 > 0 ? 1 : 0 })
    const wide1 = row === 2 ? map(n, ((b) => (i: number) => (b[i]! > 0.2 ? 1 : 0))(blur(off, W, W, 1.7 * u))) : off, m = grow(wide1, W, W, (row === 0 ? 26 : row === 1 ? 19 : 9) * u), a = blur(m, W, W, 0.9 * u), deep = blur(m, W, W, 7 * u), z = map(n, (i) => (row === 1 ? 0.035 : row === 2 ? 0.03 : -0.1) * deep[i]! * m[i]! + (l[i]! - 0.5) * (row === 1 ? 0.03 : 0.05) * m[i]!)
    if (row === 2) p.c.forEach((c) => { for (let i = 0; i < n; i++) c[i] = (c[i]! * 0.55 + l[i]! * 0.45) * 0.92 })
    return { w: W, h: W, c: p.c, z, a: map(n, (i) => step(0.32, 0.72, a[i]!)) }
  }
  for (let k = 0; k < 4; k++) { put(await hole(0, k, 250, 128), k * 128, 512); put(await hole(1, k, 210, 128), 512 + k * 128, 512); put(await hole(2, k, 290, 128), k * 128, 640); put(await hole(3, k, 300, 128), 512 + k * 128, 640) }
  put(await hole(0, 1, 270, 256), 512, 768)
  // Road paint, worn off the tops of the gravel first. It is mirrored along a line, so it needs no seam.
  const road = await sharp(path.join(out, 'asphalt-m.webp')).extract({ left: 0, top: 0, width: 400, height: 400 }).resize(256, 256).removeAlpha().raw().toBuffer(), split = await sharp(path.join(out, 'asphalt-cracked-m.webp')).extract({ left: 0, top: 0, width: 700, height: 700 }).resize(256, 256).removeAlpha().raw().toBuffer(), M = 256 * 256
  const at = (i: number, w = 256, h = 256): [number, number] => [(i % w) / w, Math.floor(i / w) / h]
  { const h0 = map(M, (i) => road[i * 3 + 1]! / 255), k0 = map(M, (i) => split[i * 3 + 1]! / 255), worn = map(M, (i) => nz(...at(i), 4, 5) - 0.1 * step(0.55, 0.25, at(i)[0])), h1 = blur(h0, 256, 256, 8), gap = blur(k0, 256, 256, 8), c = grey(0.74, M, 0.03); c.forEach((q) => { for (let i = 0; i < M; i++) q[i]! *= 0.78 + nz(...at(i), 9, 4) * 0.3 + (h0[i]! - h1[i]!) * 0.8 })
    put({ w: 256, h: 256, c, z: map(M, (i) => h0[i]! * 0.012), a: map(M, (i) => clamp(step(0.6, 0.34, worn[i]! + (h0[i]! - h1[i]!) * 0.9 - 0.02) * (1 - step(0.1, 0.22, gap[i]! - k0[i]!) * 0.9) * 0.93)) }, 0, 768, true) }
  // Rubber left by a sliding wheel, and the print of a tyre in mud.
  { const n = 128 * 256, a = map(n, (i) => { const [u, v] = at(i, 128, 256), e = step(0.05, 0.16, u) * step(0.95, 0.84, u), rib = 0.55 + 0.45 * step(0.08, 0.2, Math.abs(((u - 0.05) / 0.9 * 4) % 1 - 0.5) * -1 + 0.5); return e * rib * (0.35 + 0.6 * nz(u * 3, v * 0.24, 8, 4)) * (0.55 + 0.6 * nz(u, v, 6, 4)) }); put({ w: 128, h: 256, c: grey(0.045, n), z: new Float32Array(n), a }, 256, 768, true) }
  { const n = 128 * 256, d = map(n, (i) => { const [u, v] = at(i, 128, 256), x = Math.abs(u - 0.5) * 2, lug = step(0.28, 0.4, Math.abs(((v * 8 + x * 0.9 * (u < 0.5 ? 1 : 1) + (u < 0.5 ? 0.5 : 0)) % 1) - 0.5) * 2), mid = step(0.1, 0.16, x), rim = step(0.96, 0.84, x); return clamp(lug * mid * rim + 0.25 * rim * (1 - mid)) * (0.6 + 0.5 * nz(u, v, 8, 4)) }); put({ w: 128, h: 256, c: grey(0.16, n, 0.16), z: map(n, (i) => -d[i]! * 0.05), a: map(n, (i) => d[i]! * 0.7) }, 384, 768, true) }
  // Holes in earth, in snow and in cloth, and a soft patch of damp or dust.
  const round = (f: (d: number, turn: number, x: number, y: number) => [number, number, number], x: number, y: number) => { const n = 128 * 128, v = map(n, () => 0), z = map(n, () => 0), a = map(n, () => 0); for (let i = 0; i < n; i++) { const [u, w] = at(i, 128, 128), dx = u - 0.5, dy = w - 0.5; const r = f(Math.hypot(dx, dy) * 2, Math.atan2(dy, dx) / 6.2832 + 0.5, u, w); v[i] = r[0]; z[i] = r[1]; a[i] = r[2] } put({ w: 128, h: 128, c: [map(n, (i) => v[i]! * 1.06), v, map(n, (i) => v[i]! * 0.88)], z, a }, x, y) }
  round((d, t, x, y) => { const r = d * (0.75 + nz(t, 0.3, 9, 4) * 0.55) + (nz(x, y, 12, 4) - 0.5) * 0.18, pit = step(0.42, 0.1, r), lip = step(0.25, 0.42, r) * step(0.75, 0.45, r); return [0.44 - pit * 0.36 + lip * 0.14 * nz(x, y, 20, 3), -pit * 0.16 + lip * 0.05 * (0.4 + nz(x, y, 16, 3)), clamp(step(0.85, 0.42, r) * (0.45 + 0.5 * nz(x, y, 14, 3)) + pit)] }, 768, 768)
  round((d, t, x, y) => { const r = d * (0.6 + nz(t, 0.7, 14, 3) * 0.8), pit = step(0.3, 0.18, r), fray = step(0.5, 0.26, r); return [0.5 - pit * 0.46, -pit * 0.05 + fray * 0.02, clamp(pit + fray * (nz(t, d * 0.4, 40, 2) > 0.5 ? 0.55 : 0.15))] }, 896, 768)
  round((d, t, x, y) => { const r = d + (nz(x, y, 4, 5) - 0.5) * 0.9; return [0.5, 0, step(0.85, 0.3, r) * (0.4 + 0.6 * nz(x, y, 9, 4))] }, 768, 896)
  round((d, t, x, y) => { const n = nz(x, y, 6, 4), r = d + (n - 0.5) * 0.5; return [0.3 + n * 0.3, 0, step(0.9, 0.2, r) * step(0.45, 0.62, nz(x, y, 22, 3) + (0.4 - r) * 0.35)] }, 896, 896)
  // Red and green hold the slope, blue the cover.
  const slope = (i: number, k: number) => { const x = i % S, y = Math.floor(i / S), g = k ? Z[Math.max(0, y - 1) * S + x]! - Z[Math.min(S - 1, y + 1) * S + x]! : Z[y * S + Math.min(S - 1, x + 1)]! - Z[y * S + Math.max(0, x - 1)]!; return clamp((g * 64) / 1.5 / 2 + 0.5) }
  await png(S, S, (i, k) => C[k]![i]!).webp({ quality: 82, effort: 6, smartSubsample: true }).toFile(path.join(out, 'decals-c.webp'))
  await png(S, S, (i, k) => (k < 2 ? slope(i, k) : A[i]!)).webp({ quality: 86, effort: 6, smartSubsample: true }).toFile(path.join(out, 'decals-m.webp'))
  if (sheet) await png(S, S, (i, k) => { const bg = [0.5, 0.49, 0.47][k]!; return bg + (C[k]![i]! - bg) * A[i]! }).jpeg({ quality: 90 }).toFile(path.join(sheet, 'decals.jpg'))
  return `decals           ${Math.round(statSync(path.join(out, 'decals-c.webp')).size / 1024)} + ${Math.round(statSync(path.join(out, 'decals-m.webp')).size / 1024)} KB`
}

if (!from) throw new Error('Pass --from <folder with the photos>')
mkdirSync(out, { recursive: true }); if (sheet) mkdirSync(sheet, { recursive: true })
const names = args.length ? args : [...Object.keys(JOBS), 'asphalt', 'decals']
for (const n of names) console.log(await (n === 'decals' ? decals() : tile(n)))
