import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { FloatType } from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'

// Turns scanned HDR skies into the pictures of games/engine-real/sky.ts and
// prints the numbers that belong to them (games/engine-real/scan-skies.ts).
//
//   npx tsx scripts/make-skies.ts [mood ...] [--check <folder for previews>] [--try <folder>]
//
// --try puts the pictures into another folder and leaves the game alone.
//
// A picture is the upper half of the sky, 2048 by 512, horizon at the bottom.
// It holds x / (1 + q x) instead of x, so 8 bits reach from dark cloud to glare.
// The shader turns that back with c / (1 - q c). The sun itself is cut out: the
// engine draws its own, where the level wants it.

type RGB = [number, number, number]
interface Sky { a: Float32Array; w: number; h: number }
interface Recipe {
  /** Folder in assets-source/scans without "sky-". */ scan?: string
  /** Or a finished picture whose highlights are too dark, with the boost that lifts them, and its sun. */ photo?: { file: string; boost: number; at: number; up: number }
  /** Mirrors the sky, so that two moods can share a scan without looking alike. */ flip?: boolean
  /** Degrees around the sun that are painted over. */ cut?: number
  /** Puts clouds from this far along the horizon, as a share of the full turn, over the painted spot. */ patch?: number
  /** Degrees around the sun in which its glare is taken back, and how much, 0 to 1. */ glare?: [number, number]
  /** Highlights bend over from this many times the middle brightness and never pass the second number. */ knee?: [number, number]
  /** Takes colour out of the bright parts, 0 to 1. */ pale?: number
  /** Pulls every colour to the average one, 0 to 1: no evening light left in a grey day. */ even?: number
  /** Contrast of the clouds, 1 is the scan. */ punch?: number
  /** White balance. The scans lean to green, which stands out on grey walls. */ white?: RGB
  /** Average of the picture after coding. Dark skies sit higher, where 8 bits have finer steps. */ mean: number
  /** Brightest value as a multiple of the average. */ top: number
}
interface Sun { u: number; up: number; power: RGB }

const root = path.resolve(import.meta.dirname, '..'), args = process.argv.slice(2)
const value = (n: string) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args.splice(i, 2)[1] }
const check = value('check'), out = path.resolve(root, value('try') ?? 'public/game-assets/real/light-scan')
const PI = Math.PI, DEG = PI / 180
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
const step = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
/** Height above the horizon of a row, in radians. */
const upOf = (y: number, h: number) => (1 - (y + 0.5) / h) * (PI / 2)
const round = (v: number, n = 3) => +v.toFixed(n)

const RECIPES: Record<string, Recipe> = {
  // The scan called overcast is a blur on one side and one dark bank on the other. The storm scan, mirrored and greyed, has real clouds all around.
  overcast: { scan: 'storm', flip: true, white: [1.06, 0.985, 0.97], pale: 0.6, even: 0.8, punch: 0.8, knee: [1.05, 1.7], mean: 0.26, top: 2.6 },
  noon: { scan: 'noon', cut: 3, patch: -0.12, glare: [40, 0.72], white: [1.03, 0.975, 1.03], mean: 0.2, top: 8 },
  dusk: { scan: 'dusk', cut: 3, glare: [14, 0.6], white: [1.16, 0.955, 0.94], mean: 0.2, top: 9 },
  storm: { scan: 'storm', white: [1.03, 0.995, 0.99], pale: 0.95, even: 0.35, punch: 1.8, knee: [1.35, 3.4], mean: 0.22, top: 4.5 },
  dawn: { scan: 'dawn', even: 0.4, knee: [1.3, 3.4], white: [0.96, 1.045, 0.9], mean: 0.2, top: 4.5 },
  // The scanned night is a clear sky whose stars grow to snowflakes on a screen, so the moonlit clouds stay.
  night: { photo: { file: 'public/game-assets/real/light/sky-night.webp', boost: 1.5, at: 0.525, up: 0.62 }, white: [1.02, 1, 0.94], mean: 0.14, top: 12 },
}

function load(name: string): Sky {
  const dir = path.join(root, 'assets-source/scans', `sky-${name}`), file = readFileSync(path.join(dir, readdirSync(dir).find((f) => f.endsWith('.exr'))!))
  const loader = new EXRLoader(); loader.setDataType(FloatType)
  const t = loader.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer) as { data: Float32Array; width: number; height: number }
  const w = t.width, h = t.height / 2, a = new Float32Array(w * h * 3)
  // The loader starts at the bottom of the picture. Only the sky above the horizon counts.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((2 * h - 1 - y) * w + x) * 4, j = (y * w + x) * 3; for (let c = 0; c < 3; c++) a[j + c] = Math.max(0, t.data[i + c]!) }
  return { a, w, h }
}

/** A photograph has no light values. Its brightest parts are lifted by hand, as sky.ts did before the scans. */
async function develop(p: NonNullable<Recipe['photo']>): Promise<Sky> {
  const { data, info } = await sharp(path.join(root, p.file)).removeAlpha().raw().toBuffer({ resolveWithObject: true }), a = new Float32Array(info.width * info.height * 3)
  for (let i = 0; i < a.length; i += 3) { const c = [0, 1, 2].map((k) => fromByte[data[i + k]!]!), l = 0.3 * c[0]! + 0.6 * c[1]! + 0.1 * c[2]!, k = 1 + p.boost * step(0.35, 1, l) * l; for (let j = 0; j < 3; j++) a[i + j] = c[j]! * k }
  return { a, w: info.width, h: info.height }
}

function flip(s: Sky) { for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w / 2; x++) for (let c = 0; c < 3; c++) { const i = (y * s.w + x) * 3 + c, j = (y * s.w + s.w - 1 - x) * 3 + c, t = s.a[i]!; s.a[i] = s.a[j]!; s.a[j] = t } }

/** Angle to a point of the sky for every pixel, in degrees. */
function angles(s: Sky, u: number, up: number): Float32Array {
  const d = new Float32Array(s.w * s.h), sy = Math.sin(up), cy = Math.cos(up)
  for (let y = 0; y < s.h; y++) { const e = upOf(y, s.h), se = Math.sin(e), ce = Math.cos(e); for (let x = 0; x < s.w; x++) d[y * s.w + x] = Math.acos(clamp(se * sy + ce * cy * Math.cos(2 * PI * ((x + 0.5) / s.w - u)), -1, 1)) / DEG }
  return d
}

/** Place of the sun, and its light on a white wall that faces it: everything within 1.5 degrees that is brighter than the ring around. */
function findSun(s: Sky): Sun {
  let top = 0, at = 0
  for (let i = 0; i < s.w * s.h; i++) { const l = lum(s.a[i * 3]!, s.a[i * 3 + 1]!, s.a[i * 3 + 2]!); if (l > top) { top = l; at = i } }
  const X = at % s.w, Y = Math.floor(at / s.w); let sx = 0, sy = 0, sw = 0
  for (let y = Math.max(0, Y - 30); y < Math.min(s.h, Y + 30); y++) for (let x = X - 40; x < X + 40; x++) { const i = (y * s.w + ((x + s.w) % s.w)) * 3, l = lum(s.a[i]!, s.a[i + 1]!, s.a[i + 2]!); if (l > top * 0.2) { sx += (x + 0.5) * l; sy += (y + 0.5) * l; sw += l } }
  const u = (((sx / sw / s.w) % 1) + 1) % 1, up = (1 - sy / sw / s.h) * (PI / 2), d = angles(s, u, up), ring: RGB = [0, 0, 0], power: RGB = [0, 0, 0]; let n = 0
  const area = (y: number) => Math.cos(upOf(y, s.h)) * (PI / 2 / s.h) * ((2 * PI) / s.w)
  for (let i = 0; i < d.length; i++) if (d[i]! > 1.5 && d[i]! < 2.5) { n++; for (let c = 0; c < 3; c++) ring[c]! += s.a[i * 3 + c]! }
  for (let i = 0; i < d.length; i++) if (d[i]! <= 1.5) for (let c = 0; c < 3; c++) power[c]! += (Math.max(0, s.a[i * 3 + c]! - ring[c]! / n) * area(Math.floor(i / s.w))) / PI
  return { u, up, power }
}

/** Takes the glare around the sun back to the brightness of the sky further out, ring by ring. */
function calm(s: Sky, sun: Sun, reach: number, amount: number) {
  const d = angles(s, sun.u, sun.up), N = Math.ceil(reach), rings: number[][][] = Array.from({ length: N + 1 }, () => [[], [], []])
  for (let i = 0; i < d.length; i++) { const k = Math.round(d[i]!); if (k <= N) for (let c = 0; c < 3; c++) rings[k]![c]!.push(s.a[i * 3 + c]!) }
  const mid = rings.map((r) => r.map((v) => { v.sort((p, q) => p - q); return v[v.length >> 1] ?? 0 })), end = mid[N]!
  // Smooth over neighbouring rings, so no ring shows.
  const soft = mid.map((_, k) => [0, 1, 2].map((c) => { let t = 0, n = 0; for (let j = -4; j <= 4; j++) { const q = mid[clamp(k + j, 0, N)]!; t += Math.log(q[c]! + 1e-5) * (5 - Math.abs(j)); n += 5 - Math.abs(j) } return Math.exp(t / n) }))
  for (let i = 0; i < d.length; i++) if (d[i]! < N) {
    const k = Math.floor(d[i]!), f = d[i]! - k, fade = amount * (1 - step(reach * 0.6, reach, d[i]!))
    for (let c = 0; c < 3; c++) { const m = soft[k]![c]! * (1 - f) + soft[k + 1]![c]! * f; s.a[i * 3 + c]! *= Math.min(1, (end[c]! / m) ** fade) }
  }
}

/** Bends highlights over like film does, with their colour. For a sky whose sun hides behind cloud: it stays a bright gap. */
function bend(s: Sky, from: number, top: number) {
  const all = Float32Array.from({ length: s.a.length / 3 }, (_, i) => lum(s.a[i * 3]!, s.a[i * 3 + 1]!, s.a[i * 3 + 2]!)), mid = all.slice().sort()[all.length >> 1]!, a = from * mid, T = top * mid
  for (let i = 0; i < all.length; i++) { const l = all[i]!; if (l > a) { const k = (a + (T - a) * (1 - Math.exp((a - l) / (T - a)))) / l; for (let c = 0; c < 3; c++) s.a[i * 3 + c]! *= k } }
}

/** Paints a spot over with a smooth surface through its rim. */
function cutOut(s: Sky, sun: Sun, radius: number) {
  const d = angles(s, sun.u, sun.up), list: number[] = []
  let b = new Float32Array(s.a.length)
  for (let i = 0; i < b.length; i++) b[i] = Math.log(s.a[i]! + 1e-4)
  const rim = [0, 0, 0]; let n = 0
  for (let i = 0; i < d.length; i++) if (d[i]! < radius) list.push(i); else if (d[i]! < radius * 1.3) { n++; for (let c = 0; c < 3; c++) rim[c]! += b[i * 3 + c]! }
  for (const i of list) for (let c = 0; c < 3; c++) b[i * 3 + c] = rim[c]! / n
  for (let pass = 0; pass < 1500; pass++) {
    for (const i of list) { const x = i % s.w, y = (i - x) / s.w, l = y * s.w + ((x + s.w - 1) % s.w), r = y * s.w + ((x + 1) % s.w), up = Math.max(0, y - 1) * s.w + x, dn = Math.min(s.h - 1, y + 1) * s.w + x; for (let c = 0; c < 3; c++) b[i * 3 + c] = (b[l * 3 + c]! + b[r * 3 + c]! + b[up * 3 + c]! + b[dn * 3 + c]!) / 4 }
  }
  for (const i of list) for (let c = 0; c < 3; c++) s.a[i * 3 + c] = Math.exp(b[i * 3 + c]!) - 1e-4
}

/** Clouds from another place at the same height over the painted spot, matched in brightness and colour, with a soft edge. */
function graft(s: Sky, sun: Sun, radius: number, shift: number) {
  const d = angles(s, sun.u, sun.up), src = s.a.slice(), dx = Math.round(shift * s.w), here = [0, 0, 0], there = [0, 0, 0], from = (i: number) => Math.floor(i / s.w) * s.w + ((i % s.w) + dx + s.w) % s.w
  for (let i = 0; i < d.length; i++) if (d[i]! > radius * 1.2 && d[i]! < radius * 2.6) for (let c = 0; c < 3; c++) { here[c]! += src[i * 3 + c]!; there[c]! += src[from(i) * 3 + c]! }
  for (let i = 0; i < d.length; i++) if (d[i]! < radius * 2.4) { const k = 1 - step(radius * 1.1, radius * 2.4, d[i]!); for (let c = 0; c < 3; c++) s.a[i * 3 + c] = src[i * 3 + c]! * (1 - k) + ((src[from(i) * 3 + c]! * here[c]!) / there[c]!) * k }
}

/** Paler highlights, more even colours, and more or less contrast. */
function tone(s: Sky, pale: number, even: number, punch: number) {
  const n = s.a.length / 3, all = Float32Array.from({ length: n }, (_, i) => lum(s.a[i * 3]!, s.a[i * 3 + 1]!, s.a[i * 3 + 2]!)), mid = all.slice().sort()[n >> 1]!, all3 = average(s), hue = all3.map((v) => v / lum(...all3))
  for (let i = 0; i < n; i++) { const l = all[i]!, k = pale * step(0.9 * mid, 2 * mid, l), g = (l / mid) ** (punch - 1); for (let c = 0; c < 3; c++) { const v = s.a[i * 3 + c]!, e = v + (l * hue[c]! - v) * even; s.a[i * 3 + c] = (e * (1 - k) + l * k) * g } }
}

/** Near the top a pixel covers a wide angle, so average along the row by that angle. */
function pole(s: Sky) {
  const { w, h, a } = s
  for (let y = 0; y < h; y++) {
    const r = Math.min(w / 2 - 1, Math.round(0.8 / Math.max(Math.cos(upOf(y, h)), 1e-3))); if (r < 2) break
    for (let c = 0; c < 3; c++) { const row = new Float32Array(w); for (let x = 0; x < w; x++) row[x] = a[(y * w + x) * 3 + c]!; let t = 0; for (let k = -r; k <= r; k++) t += row[(k + w) % w]!; for (let x = 0; x < w; x++) { a[(y * w + x) * 3 + c] = t / (2 * r + 1); t += row[(x + r + 1) % w]! - row[(x - r + w) % w]! } }
  }
}

/** Average light on flat ground, for each colour. */
function average(s: Sky): RGB {
  const t: RGB = [0, 0, 0]; let n = 0
  for (let y = 0; y < s.h; y++) { const e = upOf(y, s.h), k = Math.sin(e) * Math.cos(e); for (let x = 0; x < s.w; x++) for (let c = 0; c < 3; c++) t[c]! += s.a[(y * s.w + x) * 3 + c]! * k; n += k * s.w }
  return t.map((v) => v / n) as RGB
}

const toByte = (x: number) => { const v = x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055; return Math.round(clamp(v) * 255) }
const fromByte = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })

/** What the shader sees: decoded, small, and averaged before decoding the way the graphics card does it. */
async function seen(file: string, q: number): Promise<Sky> {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }), w = info.width / 4, h = info.height / 4, a = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { let t = 0; for (let j = 0; j < 16; j++) t += fromByte[data[((y * 4 + (j >> 2)) * info.width + x * 4 + (j & 3)) * 3 + c]!]!; t /= 16; a[(y * w + x) * 3 + c] = t / (1 - q * t) }
  return { a, w, h }
}

/** Haze at the horizon toward the sun and away from it: the lowest degrees of the sky, where the picture fades into it. */
function haze(s: Sky, u: number): { near: RGB; far: RGB } {
  const near: RGB = [0, 0, 0], far: RGB = [0, 0, 0]; let n = 0, f = 0
  for (let y = 0; y < s.h; y++) {
    const e = upOf(y, s.h) / DEG; if (e < 1 || e > 7) continue
    for (let x = 0; x < s.w; x++) { const c = Math.cos(2 * PI * ((x + 0.5) / s.w - u)), i = (y * s.w + x) * 3; if (c > 0.82) { n++; for (let k = 0; k < 3; k++) near[k]! += s.a[i + k]! } else if (c < -0.17) { f++; for (let k = 0; k < 3; k++) far[k]! += s.a[i + k]! } }
  }
  return { near: near.map((v) => v / n) as RGB, far: far.map((v) => v / f) as RGB }
}

async function make(mood: string, r: Recipe, check?: string) {
  const s = r.photo ? await develop(r.photo) : load(r.scan!)
  if (r.flip) flip(s)
  const sun = r.photo ? { u: r.photo.at, up: r.photo.up, power: [0, 0, 0] as RGB } : findSun(s), all = average(s)
  if (r.glare) calm(s, sun, ...r.glare)
  if (r.cut) cutOut(s, sun, r.cut)
  if (r.patch) graft(s, sun, r.cut ?? 3, r.patch)
  if (r.white) for (let i = 0; i < s.a.length; i++) s.a[i]! *= r.white[i % 3]!
  if (r.pale || r.even || r.punch) tone(s, r.pale ?? 0, r.even ?? 0, r.punch ?? 1)
  if (r.knee) bend(s, ...r.knee)
  pole(s)
  // Scale so that the average sits where the recipe wants it, and leave room for the brightest parts.
  const plain = average(s), l = lum(...plain), scale = r.mean / l, q = 1 / (1 + 1 / (r.mean * r.top)), code = Buffer.alloc(s.a.length)
  for (let i = 0; i < code.length; i++) { const x = s.a[i]! * scale; code[i] = toByte(x / (1 + q * x)) }
  mkdirSync(out, { recursive: true })
  const file = path.join(out, `sky-${mood}.webp`), info = await sharp(code, { raw: { width: s.w, height: s.h, channels: 3 } }).webp({ quality: 97, smartSubsample: true, effort: 6 }).toFile(file)
  const back = await seen(file, q), mean = average(back), h = haze(back, sun.u), skyLum = lum(...plain)
  console.log(`${mood}: ${Math.round(info.size / 1024)} KB, sun at ${round(sun.u)}, ${round(sun.up)} rad (${round(sun.up / DEG, 1)} deg)
  scan: light on flat ground with the sun ${all.map((v) => round(v))}, sun facing it ${sun.power.map((v) => round(v, 4))}, sky ${plain.map((v) => round(v))}, sun / sky ${round(lum(...sun.power) / skyLum, 2)}
  at: ${round(sun.u)}, mean: [${mean.map((v) => round(v))}], near: [${h.near.map((v) => round(v))}], far: [${h.far.map((v) => round(v))}], boost: ${round(q, 4)}`)
  if (check) { mkdirSync(check, { recursive: true }); await sharp(file).png().toFile(path.join(check, `${mood}.png`)) }
}

await Promise.all((args.length ? args : Object.keys(RECIPES)).map((m) => make(m, RECIPES[m]!, check)))
