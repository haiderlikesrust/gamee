import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp, { type Sharp } from 'sharp'

// Turns the scanned materials in assets-source/scans into the tiles of
// games/engine-real/surface.ts, and writes the numbers that belong to them
// (games/engine-real/scan-tiles.ts).
//
//   npx tsx scripts/make-scans.ts [name ...] [--sheet <folder for 3 by 3 checks>] [--try <folder>]
//
// --try puts pictures and numbers into another folder and leaves the game alone.
// Every tile becomes two pictures, packed like those of make-surface.ts: <name>-c.webp
// is the colour, <name>-m.webp holds roughness in red, height in green, occlusion in blue.
//
// The shader has no normal map. It reads the slopes off the height with a filter of its
// own, so the height is worked out backwards: whatever makes the shader see the slopes
// of the scanned normal map. The displacement picture has 8 bits and only gives the
// broad shape.

const N = 1024, BUDGET = 250 * 1024
const args = process.argv.slice(2)
const value = (n: string) => { const i = args.indexOf(`--${n}`); if (i < 0) return undefined; const [, v] = args.splice(i, 2); return v }
const sheet = value('sheet'), trial = value('try')
const root = path.resolve(import.meta.dirname, '..'), scans = path.join(root, 'assets-source/scans')
const out = trial ? path.resolve(trial) : path.join(root, 'public/game-assets/real/surface-scan')
const table = trial ? path.join(out, 'scan-tiles.ts') : path.join(root, 'games/engine-real/scan-tiles.ts')

type Plane = Float32Array
type RGB = [Plane, Plane, Plane]
/** What the scan says about one pixel: colour, brightness, saturation, displacement, metalness, all 0 to 1. */
interface Pixel { r: number; g: number; b: number; l: number; s: number; d: number; m: number }
interface Job {
  /** Folder of the scan. Default: the name of the tile. */
  scan?: string
  /** The scan is only half as high as wide: the second half of the tile becomes another part of the wall. */
  turn?: boolean
  /** Metres per repeat. Known from the scan, or measured on bricks and boards. */
  wide: number
  size?: number
  /** Multiplies the slopes of the scan. */
  bump?: number
  /** Slopes steeper than this are pressed down. Gentle ones stay, so a lumpy scan loses its lumps but not its grain. */
  gentle?: number
  /** Height of the ordinary surface. Below 0.6 the shader collects dirt. */
  mid?: number
  /** Largest share of the height that ordinary roughness may fill, so that not everything is a hollow. */
  fill?: number
  /** Presses down whatever sticks out further, in both directions, so that a few holes do not eat the 8 bits. */
  squash?: number
  /** Evens out light and dark patches wider than the radius: pixels, share. They would show the repeat. */
  even?: [number, number]
  /** Share of the scan's colourfulness that stays. */
  keep?: number
  /** Nothing gets darker than this share of the average. */
  floor?: number
  /** Deepens the occlusion, so that thin joints show from afar. */
  deep?: number
  /** Dirt in the colour of what lies deep: how much darker the lowest places get. */
  seam?: number
  /** Where the coat is that takes the tint. Everything else keeps its own colour. */
  coat?: (p: Pixel) => number
  /** How much of the coat's own light and dark goes. */
  calm?: number
  /** The shader calls grey parts metal and colourful parts rust. This makes the scan's metalness come out so. */
  metal?: boolean
  /** The recipe draws the waves itself (waves), so they leave the tile. */
  waves?: boolean
  /** Occlusion from the height where the scan has none: radius in pixels, strength. */
  ao?: [number, number][]
  /** Best quality worth trying, and how much better the colour is than the maps. */
  best?: number
  colour?: number
  bytes?: number
}

const wrap = (i: number, n: number) => ((i % n) + n) % n
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
const step = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const map = (n: number, f: (i: number) => number) => { const p = new Float32Array(n); for (let i = 0; i < n; i++) p[i] = f(i); return p }
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const LUM = [0.2126, 0.7152, 0.0722] as const
const meanOf = (p: Plane, w?: Plane) => { let s = 0, t = 0; for (let i = 0; i < p.length; i++) { const k = w ? w[i]! : 1; s += p[i]! * k; t += k } return s / Math.max(t, 1e-6) }
const sorted = (p: Plane) => Float32Array.from(p).sort()
const part = (s: Plane, q: number) => s[Math.min(s.length - 1, Math.floor(s.length * q))]!
const rms = (...l: Plane[]) => { let s = 0; for (const p of l) for (const v of p) s += v * v; return Math.sqrt(s / l[0]!.length) }

/** Which scan goes where. */
const JOBS: Record<string, Job> = {
  brick: { wide: 2.1, turn: true, even: [160, 0.45], floor: 0.42 },
  'brick-red': { wide: 1.5, even: [200, 0.4], deep: 1.5 },
  'stone-wall': { wide: 2.6, turn: true, even: [160, 0.5], keep: 0.62 },
  'plaster-clean': { scan: 'plaster', wide: 2.4, bump: 1.1, gentle: 0.12, squash: 0.0008, even: [60, 0.7], floor: 0.72, keep: 0.6, fill: 0.3, mid: 0.7 },
  'plaster-stone': { wide: 3.4, bump: 0.6, coat: (p) => Math.max(step(0.2, 0.13, p.s) * step(0.42, 0.5, p.l), step(1.24, 1.16, p.r / Math.max(p.g, 0.05)) * step(0.16, 0.22, p.s) * step(0.34, 0.4, p.l)), calm: 0.5 },
  'concrete-panel': { wide: 4.8, even: [130, 0.55], fill: 0.05, mid: 0.78, deep: 1.5 },
  'concrete-rebar': { wide: 3, bump: 1.3, even: [170, 0.4], fill: 0.42, mid: 0.78, squash: 0.0036, deep: 1.6 },
  tile: { wide: 1, mid: 0.76, fill: 0.2, deep: 2, seam: 0.5 },
  cobble: { wide: 5.4, even: [150, 0.3], mid: 0.66 },
  sand: { wide: 2.4, bump: 0.6, mid: 0.62, fill: 0.42 },
  snow: { wide: 2.4, even: [120, 0.3], floor: 0.8, mid: 0.62, fill: 0.36 },
  'dirt-stony': { scan: 'rubble', wide: 2.1, even: [170, 0.4], mid: 0.62, fill: 0.42 },
  'wood-floor': { wide: 1.9, even: [70, 0.55], mid: 0.72 },
  'metal-peeled': { scan: 'metal-painted', wide: 2, bump: 0.5, metal: true, coat: (p) => step(0.55, 0.45, p.m) * step(0.5, 0.62, p.l) * step(0.42, 0.28, p.s) },
  'steel-rusted': { wide: 2.4, metal: true, mid: 0.66, fill: 0.2, ao: [[4, 0.4]] },
  'galvanised-rusted': { scan: 'galvanised', wide: 2.6, metal: true, mid: 0.66, fill: 0.2, ao: [[4, 0.4]] },
  'corrugated-rusted': { wide: 2.4, waves: true, coat: (p) => step(-0.05, 0.08, p.b - p.r) },
  'tread-plate': { wide: 0.8, metal: true, mid: 0.4, even: [120, 0.4], keep: 0.35 },
}
/**
 * Scans that lost against the photo of make-surface.ts in the shader, or looked like another tile.
 * They are only made when asked for by name. Try them with --try first.
 */
const LEFT_OUT: Record<string, Job> = {
  concrete: { wide: 3.2, even: [170, 0.5], fill: 0.2, mid: 0.66 },
  'concrete-broken': { wide: 3, bump: 1.8, even: [170, 0.2], fill: 0.5, mid: 0.72, deep: 1.8 },
  'plaster-damaged': { scan: 'plaster-damaged', wide: 2.6, bump: 0.8, coat: (p) => step(0.5, 0.58, p.d) * step(0.42, 0.3, p.r - p.b) * step(1.24, 1.12, p.r / Math.max(p.g, 0.05)) },
  asphalt: { wide: 3.4, even: [90, 0.55], fill: 0.2, mid: 0.64 },
  'asphalt-cracked': { wide: 3.4, even: [90, 0.55], mid: 0.68 },
  'asphalt-patched': { wide: 5, even: [200, 0.2], mid: 0.68, deep: 1.6 },
  paving: { wide: 3.5, even: [260, 0.3], mid: 0.68 },
  dirt: { wide: 2.4, bump: 1, even: [150, 0.4], fill: 0.42, mid: 0.52, keep: 0.8 },
  mud: { wide: 1.8, mid: 0.5 },
  grass: { wide: 2.1, bump: 0.9, even: [170, 0.45], mid: 0.52, fill: 0.42 },
  gravel: { wide: 1.6, bump: 1.5, even: [150, 0.4], mid: 0.56, fill: 0.4, bytes: 320 * 1024 },
  rock: { wide: 3.2, bump: 0.5, even: [170, 0.35], mid: 0.55 },
  planks: { wide: 1.5, even: [260, 0.3], mid: 0.72 },
  'wood-painted': { wide: 1.4, mid: 0.6, coat: (p) => step(-0.04, 0.05, p.b - p.r) },
  bark: { wide: 1.1, bump: 0.9, mid: 0.64, ao: [[6, 1.1], [22, 0.9]] },
  'roof-tile': { wide: 2.9, even: [200, 0.55], keep: 0.85, mid: 0.6 },
  'metal-rusted': { wide: 2, even: [150, 0.4], mid: 0.6, fill: 0.3 },
  steel: { wide: 1.6, even: [150, 0.4], mid: 0.66, fill: 0.2, ao: [[4, 0.4]] },
  corrugated: { wide: 2.4, metal: true, waves: true, even: [200, 0.3], mid: 0.66, fill: 0.2 },
  canvas: { wide: 0.4, mid: 0.6 },
  leather: { wide: 0.3, size: 512, mid: 0.66, ao: [[4, 0.6]] },
}

// ---- Pictures and waves -----------------------------------------------------

/** Repeating blur: three box passes look like a Gaussian. */
function blur(p: Plane, w: number, h: number, r: number): Plane {
  let a = p, b = new Float32Array(p.length)
  const R = Math.max(1, Math.round(r)), k = 1 / (2 * R + 1)
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) { let s = 0; for (let x = -R; x <= R; x++) s += a[y * w + wrap(x, w)]!; for (let x = 0; x < w; x++) { b[y * w + x] = s * k; s += a[y * w + wrap(x + R + 1, w)]! - a[y * w + wrap(x - R, w)]! } }
    const c = new Float32Array(p.length)
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -R; y <= R; y++) s += b[wrap(y, h) * w + x]!; for (let y = 0; y < h; y++) { c[y * w + x] = s * k; s += b[wrap(y + R + 1, h) * w + x]! - b[wrap(y - R, h) * w + x]! } }
    a = c; b = new Float32Array(p.length)
  }
  return a
}

/** WebP keeps red and blue at half size. What is finer than that would end up in the height, so it goes first. */
const fold = (p: Plane, n: number) => map(p.length, (i) => { const x = i % n, y = Math.floor(i / n), a = wrap(x - 1, n), b = wrap(x + 1, n), u = wrap(y - 1, n) * n, d = wrap(y + 1, n) * n, o = y * n; return (p[u + a]! + p[u + b]! + p[d + a]! + p[d + b]! + 2 * (p[u + x]! + p[d + x]! + p[o + a]! + p[o + b]!) + 4 * p[i]!) / 16 })

/** Fourier transform of a square picture in place. The side is a power of two. */
function fourier(re: Float64Array, im: Float64Array, n: number, back = false) {
  const line = (o: number, st: number) => {
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const a = o + i * st, c = o + j * st, x = re[a]!, y = im[a]!; re[a] = re[c]!; re[c] = x; im[a] = im[c]!; im[c] = y } }
    for (let l = 2; l <= n; l <<= 1) { const h = l >> 1, q = n / l; for (let k = 0; k < h; k++) { const c = cos[k * q]!, s = back ? sin[k * q]! : -sin[k * q]!; for (let i = k; i < n; i += l) { const u = o + i * st, v = o + (i + h) * st, x = re[v]! * c - im[v]! * s, y = re[v]! * s + im[v]! * c; re[v] = re[u]! - x; im[v] = im[u]! - y; re[u]! += x; im[u]! += y } } }
  }
  const cos = Float64Array.from({ length: n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / n)), sin = Float64Array.from({ length: n / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / n))
  for (let y = 0; y < n; y++) line(y * n, 1)
  for (let x = 0; x < n; x++) line(x, n)
  if (back) for (let i = 0; i < re.length; i++) { re[i]! /= n * n; im[i]! /= n * n }
}
const freq = (i: number, n: number) => (i <= n / 2 ? i : i - n)

/** The height, in tile widths, whose slopes to the right and up come closest to p and q. */
function integrate(p: Plane, q: Plane, n: number): Plane {
  // Two real pictures share one transform: p in the real part, q in the imaginary one.
  const re = Float64Array.from(p), im = Float64Array.from(q), hr = new Float64Array(n * n), hi = new Float64Array(n * n)
  fourier(re, im, n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, j = wrap(-y, n) * n + wrap(-x, n), kx = freq(x, n), ky = -freq(y, n), k2 = (kx * kx + ky * ky) * 2 * Math.PI
    if (!k2) continue
    const pr = (re[i]! + re[j]!) / 2, pi = (im[i]! - im[j]!) / 2, qr = (im[i]! + im[j]!) / 2, qi = (re[j]! - re[i]!) / 2
    hr[i] = (kx * pi + ky * qi) / k2; hi[i] = -(kx * pr + ky * qr) / k2
  }
  fourier(hr, hi, n, true)
  return Float32Array.from(hr)
}

/** Below about six waves per tile the displacement rules, above it the normal map. */
function join(fine: Plane, broad: Plane, n: number): { h: Plane; scale: number; fits: number } {
  const re = Float64Array.from(fine), im = Float64Array.from(broad), hr = new Float64Array(n * n), hi = new Float64Array(n * n)
  fourier(re, im, n)
  let ab = 0, bb = 0, aa = 0
  const both = (i: number, j: number) => [(re[i]! + re[j]!) / 2, (im[i]! - im[j]!) / 2, (im[i]! + im[j]!) / 2, (re[j]! - re[i]!) / 2] as const
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = Math.hypot(freq(x, n), freq(y, n)); if (k < 4 || k > 64) continue
    const i = y * n + x, [ar, ai, br, bi] = both(i, wrap(-y, n) * n + wrap(-x, n)); ab += (ar * br + ai * bi) * k * k; bb += (br * br + bi * bi) * k * k; aa += (ar * ar + ai * ai) * k * k
  }
  const scale = Math.max(0, ab / Math.max(bb, 1e-12)), fits = ab / Math.sqrt(Math.max(aa * bb, 1e-20))
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x; if (!i) continue
    // A displacement that has little in common with the normals was guessed from the picture. It counts for less.
    const [ar, ai, br, bi] = both(i, wrap(-y, n) * n + wrap(-x, n)), w = clamp(fits * 1.4 - 0.2) / (1 + (Math.hypot(freq(x, n), freq(y, n)) / 6) ** 4)
    hr[i] = ar + (br * scale - ar) * w; hi[i] = ai + (bi * scale - ai) * w
  }
  fourier(hr, hi, n, true)
  return { h: Float32Array.from(hr), scale, fits }
}

/** Slopes of a height in tile widths, to the right and up, without any filter. */
function slopes(h: Plane, n: number): [Plane, Plane] {
  const one = (up: boolean) => {
    const re = Float64Array.from(h), im = new Float64Array(n * n); fourier(re, im, n)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, k = 2 * Math.PI * (up ? (y === n / 2 ? 0 : -freq(y, n)) : x === n / 2 ? 0 : freq(x, n)), a = re[i]!; re[i] = -im[i]! * k; im[i] = a * k }
    fourier(re, im, n, true); return Float32Array.from(re)
  }
  return [one(false), one(true)]
}

/** Slopes as the bake in surface.ts reads them: three Sobel filters on three sizes of the picture. */
function seen(h: Plane, n: number): [Plane, Plane] {
  const px = new Float32Array(n * n), py = new Float32Array(n * n)
  let small = h, m = n
  for (const [level, k, weight] of [[0, 1, 0.7], [1, 2, 0.4], [2, 5, 0.25]] as const) {
    if (level) { const c = m / 2, d = new Float32Array(c * c); for (let y = 0; y < c; y++) for (let x = 0; x < c; x++) d[y * c + x] = (small[2 * y * m + 2 * x]! + small[2 * y * m + 2 * x + 1]! + small[(2 * y + 1) * m + 2 * x]! + small[(2 * y + 1) * m + 2 * x + 1]!) / 4; small = d; m = c }
    const f = 1 << level, at = level ? map(n * n, (i) => {
      const u = ((i % n) + 0.5) / f - 0.5, v = (Math.floor(i / n) + 0.5) / f - 0.5, x = Math.floor(u), y = Math.floor(v), a = u - x, b = v - y, x0 = wrap(x, m), x1 = wrap(x + 1, m), y0 = wrap(y, m) * m, y1 = wrap(y + 1, m) * m
      return (small[y0 + x0]! * (1 - a) + small[y0 + x1]! * a) * (1 - b) + (small[y1 + x0]! * (1 - a) + small[y1 + x1]! * a) * b
    }) : h
    const g = (weight * n) / (8 * k)
    for (let y = 0; y < n; y++) { const o = y * n, u = wrap(y - k, n) * n, d = wrap(y + k, n) * n; for (let x = 0; x < n; x++) {
      const e = wrap(x + k, n), w = wrap(x - k, n), ue = at[u + e]!, uw = at[u + w]!, de = at[d + e]!, dw = at[d + w]!
      px[o + x]! += (2 * (at[o + e]! - at[o + w]!) + ue - uw + de - dw) * g; py[o + x]! += (2 * (at[u + x]! - at[d + x]!) + ue - de + uw - dw) * g
    } }
  }
  return [px, py]
}

// ---- Scans of half height ---------------------------------------------------

/** Where the second copy of a scan of half height comes from: moved to the side, perhaps mirrored, cut along a line that hardly shows. */
interface Cut { shift: number; mirror: boolean; line: Int32Array; cost: number }

/**
 * Two equal copies on top of each other show the same stones twice in every tile. So the second copy is another
 * part of the wall. The line between them runs where both have about the same colour and height: in the joints.
 */
function findCut(maps: Plane[], n: number): Cut {
  const h = n / 2, low = maps.map((p) => blur(p.subarray(0, n * h), n, h, 1)), steep = 6, mean = low.map((p) => { const m = meanOf(p); return Math.sqrt(meanOf(p.map((v) => (v - m) ** 2))) })
  let best: Cut | undefined
  for (const mirror of [true, false]) for (let shift = mirror ? 0 : n / 4; shift < (mirror ? n : (n * 3) / 4); shift += 16) {
    const cost = map(n * h, (i) => { const x = i % n, o = i - x, x2 = mirror ? wrap(shift - x, n) : (x + shift) % n; let c = 0; low.forEach((p, k) => { c += Math.abs(p[i]! - p[o + x2]!) / mean[k]! }); return c * c + 0.02 })
    // The cheapest way from left to right that ends where it began, tried from the best few starts.
    const run = (from: number) => {
      const sum = new Float32Array(n * h).fill(1e9), back = new Int8Array(n * h); sum[from * n] = cost[from * n]!
      for (let x = 1; x < n; x++) for (let y = 0; y < h; y++) { let b = 1e9, w = 0; for (let d = -steep; d <= steep; d++) { const v = sum[wrap(y + d, h) * n + x - 1]! + Math.abs(d) * 0.15; if (v < b) { b = v; w = d } } sum[y * n + x] = b + cost[y * n + x]!; back[y * n + x] = w }
      let end = from, least = 1e9; for (let d = -steep; d <= steep; d++) { const y = wrap(from + d, h); if (sum[y * n + n - 1]! < least) { least = sum[y * n + n - 1]!; end = from + d } }
      // Not wrapped, so that a line may leave the picture at the top.
      const line = new Int32Array(n); let y = end; for (let x = n - 1; x >= 0; x--) { line[x] = y; y += back[wrap(y, h) * n + x]! }
      return { line, cost: least / n }
    }
    const starts = Array.from({ length: h / 8 }, (_, i) => i * 8).sort((a, b) => cost[a * n]! - cost[b * n]!).slice(0, 3)
    for (const y of starts) { const r = run(y); if (!best || r.cost < best.cost) best = { shift, mirror, ...r } }
  }
  return best!
}

/** How much of the pixel is the first copy, and which pixel the second copy has there. */
function useCut(c: Cut, n: number) {
  const h = n / 2, from = new Int32Array(n * n), share = new Float32Array(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const at = wrap(y - c.line[x]!, n), d = Math.min(at, h - at), e = at < h ? d : -Math.min(at - h, n - at)
    share[y * n + x] = clamp(0.5 + (e + 0.5) / 3); from[y * n + x] = (y % h) * n + (c.mirror ? wrap(c.shift - x, n) : (x + c.shift) % n)
  }
  return { share, from }
}

// ---- One tile ---------------------------------------------------------------

export interface Facts { mean: string; depth: number; slope: number; wide: number; relief: number; rough: [number, number]; above?: number; bytes: number }

async function tile(name: string): Promise<{ line: string; facts: Facts }> {
  const job = (JOBS[name] ?? LEFT_OUT[name])!, dir = path.join(scans, job.scan ?? name), files = readdirSync(dir), size = job.size ?? N
  let cut: ReturnType<typeof useCut> | undefined, cutLine = '', cutMirror = false
  /** Reads a map as a square. Scans of half height or width repeat, so two of them fill it. */
  const load = async (kind: string): Promise<{ c: Plane[]; ways: string } | null> => {
    const f = files.find((x) => x.endsWith(`_${kind}.jpg`)); if (!f) return null
    const { data, info } = await sharp(path.join(dir, f)).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }), { width: w, height: h, channels: k } = info, n = Math.max(w, h)
    const c = [0, 1, 2].map((q) => map(n * n, (i) => data[((Math.floor(i / n) % h) * w + ((i % n) % w)) * k + Math.min(q, k - 1)]! / 255))
    if (cut && h * 2 === w) c.forEach((p, k) => { const { share, from } = cut!; c[k] = map(n * n, (i) => { const t = share[i]!; let v = p[from[i]!]!; if (kind === 'NormalGL' && k === 0 && cutMirror) v = 1 - v; return p[i]! * t + v * (1 - t) }) })
    if (n === size) return { c, ways: `${w}x${h}` }
    const r = n / size, d = c.map((p) => map(size * size, (i) => { const x = (i % size) * r, y = Math.floor(i / size) * r; let s = 0; for (let v = 0; v < r; v++) for (let u = 0; u < r; u++) s += p[(y + v) * n + x + u]!; return s / (r * r) }))
    return { c: d, ways: `${w}x${h}` }
  }
  if (job.turn) { const [c, d] = [(await load('Color'))!, (await load('Displacement'))!], best = findCut([...c.c, d.c[0]!], size); cutMirror = best.mirror; cut = useCut(best, size); cutLine = `  second half ${best.mirror ? 'mirrored' : 'moved'} ${best.shift} cost ${best.cost.toFixed(2)}` }
  const n = size, count = n * n, color = (await load('Color'))!, rgb = color.c as RGB, normal = (await load('NormalGL'))!.c, disp = (await load('Displacement'))!.c[0]!, rough = (await load('Roughness'))!.c[0]!, metal = (await load('Metalness'))?.c[0]
  let shade = (await load('AmbientOcclusion'))?.c[0]
  const bump = job.bump ?? 1, lum = map(count, (i) => rgb[0][i]! * 0.3 + rgb[1][i]! * 0.59 + rgb[2][i]! * 0.11)

  // Height. x runs right, y runs up, like the texture coordinates of the shader.
  let p = map(count, (i) => { const x = normal[0]![i]! * 2 - 1, y = normal[1]![i]! * 2 - 1; return (-x / Math.max(0.2, Math.sqrt(Math.max(0, 1 - x * x - y * y)))) * bump })
  let q = map(count, (i) => { const x = normal[0]![i]! * 2 - 1, y = normal[1]![i]! * 2 - 1; return (-y / Math.max(0.2, Math.sqrt(Math.max(0, 1 - x * x - y * y)))) * bump })
  if (job.gentle) { const at = job.gentle, k = map(count, (i) => 1 / (1 + (Math.hypot(p[i]!, q[i]!) / at) ** 2) ** 0.5); p = p.map((v, i) => v * k[i]!); q = q.map((v, i) => v * k[i]!) }
  let broad = disp
  if (job.waves) {
    // The waves run from top to bottom, so they are what all rows have in common.
    const flat = (a: Plane, times = false) => { const c = map(n, (x) => { let s = 0; for (let y = 0; y < n; y++) s += a[y * n + x]!; return s / n }), m = meanOf(a); return map(count, (i) => (times ? clamp((a[i]! * m) / Math.max(c[i % n]!, 0.05)) : a[i]! - c[i % n]! + m)) }
    p = flat(p); broad = flat(disp); if (shade) shade = flat(shade, true).map((v) => v ** 1.5)
    // Painted sheets are not evened out: a column with much paint would give its colour to the rust.
    if (!job.coat) rgb.forEach((c, k) => { rgb[k as 0] = flat(c, true) })
  }
  const zero = (a: Plane) => { const m = meanOf(a); return a.map((v) => v - m) }
  const fine = integrate(zero(p), zero(q), n), joined = join(fine, broad, n)
  let real = joined.h
  if (job.squash) { const mid = part(sorted(real), 0.6), s = job.squash; real = real.map((v) => { const d = v - mid, a = Math.abs(d); return mid + Math.sign(d) * (a < s ? a : s + (1 - Math.exp(-(a - s) / s)) * s) }) }

  // Coats: paint sits above the middle of the height, what is under it below. The shader tells them apart by that.
  const coat = job.coat && map(count, (i) => { const r = rgb[0][i]!, g = rgb[1][i]!, b = rgb[2][i]!, a = Math.max(r, g, b); return job.coat!({ r, g, b, l: lum[i]!, s: a < 0.02 ? 0 : (a - Math.min(r, g, b)) / a, d: disp[i]!, m: metal?.[i] ?? 0 }) })
  let mask: Plane | undefined, above: number | undefined, share = 0
  if (coat) {
    // Without single pixels, which no compression would keep on their side.
    const soft = fold(coat, n); mask = map(count, (i) => step(0.34, 0.66, soft[i]!)); share = meanOf(mask)
  }

  // Backwards through the filter of the shader. Its broad slopes come out 1.35 times too steep.
  const want = slopes(real, n)
  let h = real.map((v) => v / 1.35)
  for (let i = 0; i < 5; i++) { const s = seen(h, n), d = integrate(map(count, (k) => want[0][k]! - s[0][k]!), map(count, (k) => want[1][k]! - s[1][k]!), n); h = h.map((v, k) => v + d[k]! * 0.75) }

  let depth: number, g: Plane
  if (mask) {
    const tops = sorted(h.filter((_, i) => mask[i]! > 0.9)), lows = sorted(h.filter((_, i) => mask[i]! < 0.1)), a = part(tops, 0.5), b = part(lows, 0.5)
    // Both sides keep their relief, each around a height of its own.
    depth = Math.max((part(tops, 0.97) - part(tops, 0.03)) / 0.34, (part(lows, 0.97) - part(lows, 0.03)) / 0.36, (a - b) / 0.46)
    const lift = map(count, (i) => { const up = 0.76 + clamp((h[i]! - a) / depth, -0.15, 0.22), down = 0.28 + clamp((h[i]! - b) / depth, -0.26, 0.13); return down + (up - down) * mask[i]! })
    g = lift
    // From far away the height is an average. The limit is set so that the average paints just the share that is painted.
    const mean = meanOf(g); let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (m * m * (3 - 2 * m) < share) lo = m; else hi = m }
    above = +clamp(mean + 0.07 - 0.14 * lo, 0.48, 0.55).toFixed(3)
  } else {
    const s = sorted(h), m = part(s, 0.5), mid = job.mid ?? 0.66, fill = (job.fill ?? 0.6) / 2
    depth = Math.max((m - part(s, 0.002)) / (mid - 0.02), (part(s, 0.998) - m) / (0.98 - mid), (part(s, 0.84) - part(s, 0.16)) / 2 / fill)
    g = h.map((v) => clamp(mid + (v - m) / depth))
  }
  // Tiles with hardly any relief still need a depth that the 8 bits can carry.
  if (!shade) { shade = new Float32Array(count).fill(1); for (const [r, k] of job.ao ?? [[4, 1], [14, 0.8]]) { const b = blur(g, n, n, r); for (let i = 0; i < count; i++) shade[i]! *= 1 - clamp((b[i]! - g[i]!) * k * 1.6, 0, 0.75) } }
  // Bake programs leave a flat surface a little grey. White is what lies open.
  const open = part(sorted(shade), 0.9), dark = shade.map((v) => clamp(v / Math.max(open, 0.3)) ** (job.deep ?? 1))

  // Colour.
  if (job.even) { const b = blur(lum, n, n, job.even[0] * (n / N)), m = meanOf(lum); for (const c of rgb) for (let i = 0; i < count; i++) c[i] = clamp(c[i]! * (1 + job.even[1] * (m / Math.max(0.03, b[i]!) - 1))) }
  if (job.keep !== undefined) for (const c of rgb) for (let i = 0; i < count; i++) c[i] = clamp(lum[i]! + (c[i]! - lum[i]!) * job.keep)
  if (job.floor) { const l = map(count, (i) => rgb[0][i]! * 0.3 + rgb[1][i]! * 0.59 + rgb[2][i]! * 0.11), m = meanOf(l), least = m * job.floor, tone = rgb.map((c) => meanOf(c) / m); for (let i = 0; i < count; i++) { const k = step(least * 1.12, least * 0.9, l[i]!); rgb.forEach((c, j) => { c[i] = c[i]! + (least * tone[j]! - c[i]!) * k }) } }
  if (job.seam) for (const c of rgb) for (let i = 0; i < count; i++) c[i] = c[i]! * (1 - job.seam * step(0.6, 0.3, g[i]!))
  const lin = rgb.map((c) => c.map(linear)) as RGB
  if (job.metal && metal) {
    // The shader counts a saturation under 0.2 as metal and over 0.45 as rust, measured in linear light.
    for (let i = 0; i < count; i++) {
      if (mask && mask[i]! > 0.5) continue
      const v = lin.map((c) => c[i]!), a = Math.max(...v), s = a < 0.004 ? 0 : (a - Math.min(...v)) / a, m = metal[i]!, l = v[0]! * LUM[0] + v[1]! * LUM[1] + v[2]! * LUM[2]
      const k = m > 0.5 ? Math.min(1, 0.16 / Math.max(s, 0.01)) : s > 0.25 ? Math.min(1.5, Math.max(1, 0.5 / s)) : 1, t = step(0.3, 0.7, m), to = m > 0.5 ? 1 + (k - 1) * t : 1 + (k - 1) * (1 - t)
      lin.forEach((c, j) => { c[i] = clamp(l + (v[j]! - l) * to) })
    }
  }
  if (mask) {
    // The tint replaces the average of the whole tile. So that the coat hits the asked colour exactly, it is
    // given that average, and only its own light and dark, rubbed spots and stains stay on it.
    const under = mask.map((v) => 1 - v), rest = lin.map((c) => meanOf(c, under)), own = lin.map((c) => meanOf(c, mask)), l = map(count, (i) => lin[0][i]! * LUM[0] + lin[1][i]! * LUM[1] + lin[2][i]! * LUM[2]), lOwn = meanOf(l, mask)
    // Splinters of the coat that were too small for the height take the colour of what is around them.
    lin.forEach((c, j) => { for (let i = 0; i < count; i++) c[i] = c[i]! + (rest[j]! * 0.8 - c[i]!) * clamp(coat![i]! - mask[i]!) })
    const calm = 1 - (job.calm ?? 0), tone = l.map((v) => (v / lOwn) ** calm), even = meanOf(tone, mask)
    lin.forEach((c, j) => { for (let i = 0; i < count; i++) { const grey = tone[i]! / even, hue = (c[i]! / Math.max(own[j]!, 0.01)) * (grey / Math.max(l[i]! / lOwn, 0.02)), v = rest[j]! * clamp(grey + (hue - grey) * 0.4 * calm, 0.2, 2.2); c[i] = c[i]! * (1 - mask[i]!) + v * mask[i]! } })
  }
  const mean = `#${lin.map((c) => Math.round(gamma(meanOf(c)) * 255).toString(16).padStart(2, '0')).join('')}`

  // Roughness: the scan's own values, stretched to 8 bits. The recipe gets the range that undoes it.
  const rs = sorted(rough), r0 = part(rs, 0.004), r1 = Math.max(part(rs, 0.996), r0 + 0.06), r = fold(rough.map((v) => clamp((v - r0) / (r1 - r0))), n)

  const soft = fold(dark, n)
  const png = (planes: Plane[]) => { const b = Buffer.alloc(count * 3); for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) b[i * 3 + k] = Math.round(clamp(planes[k]![i]!) * 255); return sharp(b, { raw: { width: n, height: n, channels: 3 } }) }
  const picture = lin.map((c) => c.map(gamma)), pack = (planes: Plane[], quality: number, effort = 4) => png(planes).webp({ quality, effort, smartSubsample: true }).toBuffer()
  // As good as the budget allows.
  const budget = job.bytes ?? BUDGET, best = job.best ?? 90, both = async (q: number, effort?: number) => [await pack(picture, clamp(q + (job.colour ?? 6), 20, 86), effort), await pack([r, g, soft], q, effort)] as const
  const fits = async (q: number) => { const [c, d] = await both(q); return c.length + d.length <= budget }
  let quality = best
  if (!(await fits(best))) { let lo = 20, hi = best; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (await fits(m)) lo = m; else hi = m } quality = lo }
  const [C, M] = await both(quality, 6)
  mkdirSync(out, { recursive: true }); writeFileSync(path.join(out, `${name}-c.webp`), C); writeFileSync(path.join(out, `${name}-m.webp`), M)

  // What the shader will really see, after the compression.
  const back = await sharp(M).removeAlpha().raw().toBuffer(), got = seen(map(count, (i) => (back[i * 3 + 1]! / 255) * depth), n), all = sorted(Float32Array.from([...got[0].filter((_, i) => i % 7 === 0), ...got[1].filter((_, i) => i % 7 === 0)].map(Math.abs)))
  let dot = 0; for (let i = 0; i < count; i++) dot += got[0][i]! * want[0][i]! + got[1][i]! * want[1][i]!
  const alike = dot / count / Math.max(rms(...got) * rms(...want), 1e-9), slope = clamp(Math.ceil(part(all, 0.997) * 20) / 20, 0.1, 2), span = sorted(real), relief = (part(span, 0.99) - part(span, 0.01)) * job.wide
  if (sheet) {
    mkdirSync(sheet, { recursive: true })
    const s = 420, one = await sharp(C).resize(s, s).toBuffer(), nine = []; for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) nine.push({ input: one, left: x * s, top: y * s })
    const lit = map(count, (i) => { const x = got[0][i]!, y = got[1][i]!; return clamp((0.5 - x * 0.45 + y * 0.45) / Math.hypot(1, x, y) + 0.1) })
    const side = async (b: Sharp, i: number) => ({ input: await sharp(await b.png().toBuffer()).resize(630, 630).toColourspace('srgb').png().toBuffer(), left: 3 * s + (i >> 1) * 630, top: (i % 2) * 630 })
    await sharp({ create: { width: 3 * s + 1260, height: 1260, channels: 3, background: '#000' } }).composite([...nine, await side(sharp(M).extractChannel(1), 0), await side(png([lit, lit, lit]), 1), await side(sharp(M).extractChannel(0), 2), await side(sharp(M).extractChannel(2), 3)]).jpeg({ quality: 88 }).toFile(path.join(sheet, `${name}.jpg`))
  }
  const facts: Facts = { mean, depth: +depth.toPrecision(3), slope, wide: job.wide, relief: +relief.toFixed(4), rough: [+r0.toFixed(2), +r1.toFixed(2)], ...(above === undefined ? {} : { above }), bytes: C.length + M.length }
  return { facts, line: `${name.padEnd(18)} ${mean} depth ${facts.depth} slope ${slope} rough ${facts.rough.join('-')} relief ${(relief * 100).toFixed(1)} cm  broad fits ${joined.fits.toFixed(2)}  slopes ${rms(...want).toFixed(3)} -> ${rms(...got).toFixed(3)} alike ${alike.toFixed(2)}  ${Math.round(C.length / 1024)} + ${Math.round(M.length / 1024)} KB q${quality}${above === undefined ? '' : `  coat ${(share * 100).toFixed(0)}% above ${above}`}${cutLine}` }
}

// ---- Table ------------------------------------------------------------------

for (const n of args) if (!JOBS[n] && !LEFT_OUT[n]) throw new Error(`No scan is set up for "${n}". Known: ${Object.keys({ ...JOBS, ...LEFT_OUT }).join(', ')}`)
/** Without names everything is made anew, so nothing old stays in the table. */
let known: Record<string, Facts> = {}
if (args.length && existsSync(table)) known = { ...((await import(pathToFileURL(table).href)) as { SCAN_FACTS: Record<string, Facts> }).SCAN_FACTS }
for (const n of args.length ? args : Object.keys(JOBS)) { const r = await tile(n); known[n] = r.facts; console.log(r.line) }
const rank = Object.keys(JOBS), at = (n: string) => (rank.indexOf(n) + 1 || 99), order = Object.keys(known).sort((a, b) => at(a) - at(b)), key = (n: string) => (/^[a-z]+$/.test(n) ? n : `'${n}'`)
writeFileSync(table, `// Written by scripts/make-scans.ts. The pictures lie in public/game-assets/real/surface-scan.

/** Like TILES in surface.ts: average colour, depth of the relief as a share of the tile width, steepest slope kept. */
export const SCAN_TILES = {
${order.map((n) => { const f = known[n]!; return `  ${key(n)}: ['${f.mean}', ${f.depth}, ${f.slope}],` }).join('\n')}
} as const satisfies Record<string, readonly [string, number, number]>

/** What a recipe needs to look like the scan: metres per repeat, relief in metres, range of the roughness, tintAbove. */
export const SCAN_FACTS = {
${order.map((n) => { const f = known[n]!; return `  ${key(n)}: { mean: '${f.mean}', depth: ${f.depth}, slope: ${f.slope}, wide: ${f.wide}, relief: ${f.relief}, rough: [${f.rough.join(', ')}],${f.above === undefined ? '' : ` above: ${f.above},`} bytes: ${f.bytes} },` }).join('\n')}
}
`)
console.log(`${Object.keys(known).length} tiles, ${Math.round(Object.values(known).reduce((a, f) => a + f.bytes, 0) / 1024)} KB`)
if (trial) writeFileSync(path.join(out, 'facts.json'), JSON.stringify(known))
