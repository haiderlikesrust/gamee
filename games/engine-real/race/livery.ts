import * as THREE from 'three'
import type { Livery } from './types'
import { GREEN, type CarPaint, type Wardrobe } from './paint'
import { BLACK, YELLOW, inkPicture, takeInks } from './ploot'

// The paint job of a hero car, and the coin on it. A picture over the whole body
// holds base and second colour, the emblem has a sharp picture of its own. Both
// are the colour of the pigment under the clear coat (see carPaint), so flakes,
// shine and reflections run over them like over any other lacquer.

/**
 * How the body lies in the picture: 2048 dots for 5 x 5 metres. The left side of the car stands on top, nose to the left; the right side below it, nose to the right;
 * then bonnet, roof and deck from above, nose to the left. The numbers are LIVERY and PLACES of assets-source/hero/wild/body.ts. The strip under all that is free.
 */
const DOTS = 2048, METRE = 409.6, TOP = 3.385 * METRE, DOWN = 1.28 * METRE
/** Emblems: middle in dots, radius in metres, direction in which the logo reads (x right, y up). Doors, bonnet, and the free strip, from which the discs on the wing's end plates take theirs. */
const MARKS = [
  { x: 966, y: 341, r: 0.215, dir: [0.9982, 0.06] }, { x: DOTS - 966, y: 341 + DOWN, r: 0.215, dir: [0.9982, -0.06] },
  { x: 440, y: TOP, r: 0.125, dir: [0, -1] }, { x: 300, y: 1890, r: 0.3, dir: [1, 0] },
] as const
/** The designs of `band`. The first five take any two colours and any logo; 'ploot' is one finished paint job, see PLOOT. */
export const DESIGNS = ['plain', 'stripes', 'sweep', 'split', 'race', 'ploot'] as const
/** The car without a coin: deep metallic green. */
export const PLAIN: Livery = { base: new THREE.Color().copy(GREEN).getHex(), second: 0x1f7a34, band: 0, number: 0 }
/** The car of Ploot itself, yellow and satin black with its own logo. Give it to a car like any other: car.paint(PLOOT). */
export const PLOOT: Livery = { base: YELLOW, second: BLACK, band: DESIGNS.indexOf('ploot'), number: 0 }

export interface PaintJob { base: THREE.Color; second: THREE.Color; /** Null for a car in one colour. */ skin: THREE.Texture | null; /** The emblem, null without a logo. */ mark: THREE.Texture | null; marks: readonly THREE.Vector4[]; /** The picture holds inks, not colours, see ploot.ts. */ inks?: boolean; /** Colour of the blade in the side intake, when it is not the second one. */ blade?: THREE.Color; /** Metal of the wheels, when it is not the bronze they come in. */ wheels?: THREE.Color; /** Discs on the wing's end plates also without a logo. */ plates?: boolean; dispose(): void }

// ---- Colours from a logo ----------------------------------------------------

type Lch = { l: number; c: number; h: number }
const lch = (k: THREE.Color): Lch => {
  const l = Math.cbrt(0.4122 * k.r + 0.5363 * k.g + 0.0514 * k.b), m = Math.cbrt(0.2119 * k.r + 0.6807 * k.g + 0.1074 * k.b), s = Math.cbrt(0.0883 * k.r + 0.2817 * k.g + 0.63 * k.b)
  const a = 1.978 * l - 2.4286 * m + 0.4506 * s, b = 0.0259 * l + 0.7828 * m - 0.8087 * s
  return { l: 0.2105 * l + 0.7936 * m - 0.0041 * s, c: Math.hypot(a, b), h: Math.atan2(b, a) }
}
/** Back to light. Colours no screen can show lose strength, not hue. */
const light = ({ l, c, h }: Lch): THREE.Color => {
  for (;; c *= 0.93) {
    const a = c * Math.cos(h), b = c * Math.sin(h), L = (l + 0.3963 * a + 0.2158 * b) ** 3, M = (l - 0.1056 * a - 0.0639 * b) ** 3, S = (l - 0.0895 * a - 1.2915 * b) ** 3
    const r = 4.0767 * L - 3.3077 * M + 0.231 * S, g = -1.2684 * L + 2.6098 * M - 0.3413 * S, u = -0.0042 * L - 0.7034 * M + 1.7076 * S
    if (c < 0.004 || (Math.min(r, g, u) > -0.0005 && Math.max(r, g, u) < 1)) return new THREE.Color(...[r, g, u].map((v) => Math.min(1, Math.max(0, v))) as [number, number, number])
  }
}
const apart = (a: Lch, b: Lch) => Math.hypot(a.l - b.l, a.c * Math.cos(a.h) - b.c * Math.cos(b.h), a.c * Math.sin(a.h) - b.c * Math.sin(b.h))
/** What a paint shop can mix: no neon, white is not paper, black is not a hole. Yellow stays bright, or it turns to mud. The body is darker than what is drawn on it. */
function mixable(k: Lch, body: boolean): Lch {
  if (k.c < 0.035) return { ...k, l: k.l > 0.82 ? 0.83 : k.l < 0.3 ? 0.17 : k.l > 0.55 ? 0.62 : 0.34, c: Math.min(k.c, 0.012) }
  const yellow = Math.exp(-(((k.h - 1.75) / 0.55) ** 2)), most = body ? 0.42 + 0.33 * yellow : 0.62 + 0.18 * yellow, part = body ? 0.62 + 0.27 * yellow : 0.88; return { h: k.h, l: Math.min(most, Math.max(body ? 0.25 : 0.3, k.l * part)), c: Math.min(0.165, k.c) }
}

type Pixels = { data: Uint8ClampedArray; n: number }
function drawing(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: w < 300 })!] }
/** The picture inside a texture as something a canvas can draw. */
function imageOf(t: THREE.Texture): CanvasImageSource & { width: number; height: number } {
  const i = t.image as { data?: ArrayLike<number>; width: number; height: number }
  if (!i || !i.width) throw new Error('The logo is not loaded yet')
  if (!i.data) return i as unknown as HTMLCanvasElement
  const [c, x] = drawing(i.width, i.height), o = x.createImageData(i.width, i.height); for (let k = 0; k < o.data.length; k++) o.data[k] = i.data[k]!; x.putImageData(o, 0, 0); return c
}
/** Small square copy of a logo, the shorter side fills it. */
function sample(t: THREE.Texture, n: number): Pixels { const [, x] = drawing(n), i = imageOf(t), k = n / Math.min(i.width, i.height); x.imageSmoothingQuality = 'high'; x.drawImage(i, (n - i.width * k) / 2, (n - i.height * k) / 2, i.width * k, i.height * k); return { data: x.getImageData(0, 0, n, n).data, n } }

/** Two colours of car paint out of a logo: its strongest one, and the strongest that stands off against it. Grey, white, black and neon logos get what a paint shop would make of them. */
export function coloursOf(logo: THREE.Texture): { base: number; second: number } {
  const { data, n } = sample(logo, 64), heap = new Map<string, { w: number; r: number; g: number; b: number }>(), k = new THREE.Color()
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = (y * n + x) * 4, dx = (x + 0.5) / n - 0.5, dy = (y + 0.5) / n - 0.5; if (data[o + 3]! < 128 || dx * dx + dy * dy > 0.25) continue
    k.setRGB(data[o]! / 255, data[o + 1]! / 255, data[o + 2]! / 255, THREE.SRGBColorSpace); const c = lch(k)
    // Hue in 18 steps. What has no hue: black, dark, light, white.
    const id = c.c < 0.045 || c.l < 0.16 ? `n${c.l < 0.3 ? 0 : c.l < 0.55 ? 1 : c.l < 0.82 ? 2 : 3}` : `h${Math.round((c.h / Math.PI) * 9 + 18) % 18}`
    // A little strong colour says more about a logo than a lot of white behind it.
    const w = c.c < 0.045 ? 0.34 : 0.5 + Math.min(c.c, 0.25) * 4, h = heap.get(id) ?? { w: 0, r: 0, g: 0, b: 0 }
    h.w += w; h.r += k.r * w; h.g += k.g * w; h.b += k.b * w; heap.set(id, h)
  }
  const list = [...heap.values()].sort((a, b) => b.w - a.w).map((h) => ({ w: h.w, c: lch(new THREE.Color(h.r / h.w, h.g / h.w, h.b / h.w)) })), all = list.reduce((s, h) => s + h.w, 0)
  if (!list.length) return { base: PLAIN.base, second: 0xe8dfc8 }
  const base = mixable(list[0]!.c, true); let second: Lch | null = null, best = 0
  for (const h of list.slice(1)) { const d = apart(h.c, list[0]!.c), s = Math.sqrt(h.w / all) * Math.min(d, 0.45); if (h.w / all > 0.025 && d > 0.13 && s > best) { best = s; second = mixable(h.c, false) } }
  // A logo in one colour: cream or black goes with everything.
  second ??= base.l < 0.55 ? { l: 0.84, c: 0.03, h: 1.5 } : { l: 0.19, c: 0.005, h: 0 }
  // Both have to be told apart from 50 metres, also by eyes that see no red.
  const gap = 0.27; if (Math.abs(base.l - second.l) < gap) { const up = base.l + gap; second = up < 0.86 ? { ...second, l: up, c: Math.min(second.c, 0.15) } : { ...second, l: base.l - gap } }
  return { base: light(base).getHex(), second: light(second).getHex() }
}

// ---- Emblem -----------------------------------------------------------------

/** The logo as a round badge: cut out, on ground that lets it stand out, with a rim that stands out from the car. */
function badge(logo: THREE.Texture, base: THREE.Color, size = 512): THREE.CanvasTexture {
  const [c, x] = drawing(size), img = imageOf(logo), probe = sample(logo, 96), m = size / 2, dark = lch(base).l < 0.6
  let clear = 0, x0 = 96, y0 = 96, x1 = 0, y1 = 0, l = 0, w = 0; const k = new THREE.Color()
  for (let j = 0; j < 96; j++) for (let i = 0; i < 96; i++) { const o = (j * 96 + i) * 4, a = probe.data[o + 3]!, inside = Math.hypot(i - 47.5, j - 47.5) < 46; if (a < 40) { if (inside) clear++; continue } x0 = Math.min(x0, i); y0 = Math.min(y0, j); x1 = Math.max(x1, i); y1 = Math.max(y1, j); k.setRGB(probe.data[o]! / 255, probe.data[o + 1]! / 255, probe.data[o + 2]! / 255, THREE.SRGBColorSpace); l += lch(k).l; w++ }
  const cut = clear > 300 && w > 0, rim = dark ? '#ece3cd' : '#15171a', ground = l / Math.max(1, w) > 0.52 ? '#191c20' : '#e9e4d6'
  x.fillStyle = rim; x.fillRect(0, 0, size, size); x.beginPath(); x.arc(m, m, m * 0.925, 0, 7); x.clip(); x.fillStyle = cut ? ground : rim; x.fillRect(0, 0, size, size); x.imageSmoothingQuality = 'high'
  const short = Math.min(img.width, img.height)
  if (cut) {
    // Transparent logo: what is drawn is centred and fills the disc without touching the rim.
    const s = short / 96, ox = (img.width - short) / 2, oy = (img.height - short) / 2, bw = (x1 - x0 + 1) * s, bh = (y1 - y0 + 1) * s; let far = 1
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) if (probe.data[(j * 96 + i) * 4 + 3]! >= 40) far = Math.max(far, Math.hypot(i - (x0 + x1) / 2, j - (y0 + y1) / 2) + 0.7)
    const z = (m * 0.83) / (far * s); x.drawImage(img, ox + x0 * s, oy + y0 * s, bw, bh, m - (bw * z) / 2, m - (bh * z) / 2, bw * z, bh * z)
  } else { const z = (m * 1.85) / short; x.drawImage(img, m - (img.width * z) / 2, m - (img.height * z) / 2, img.width * z, img.height * z) }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.name = 'emblem'; return t
}

// ---- Designs ----------------------------------------------------------------

type Pen = CanvasRenderingContext2D
/** Draws on the left side, then the same in mirror writing on the right side. */
const sides = (x: Pen, f: () => void) => { x.save(); x.beginPath(); x.rect(0, 0, DOTS, DOWN - 6); x.clip(); f(); x.restore(); x.save(); x.translate(DOTS, DOWN); x.scale(-1, 1); x.beginPath(); x.rect(0, 0, DOTS, DOWN - 6); x.clip(); f(); x.restore() }
const shape = (x: Pen, d: string) => x.fill(new Path2D(d))
function number(x: Pen, n: number, at: readonly [number, number], tall: number, turn: number, wide: number) {
  x.save(); x.translate(at[0], at[1]); x.rotate(turn); x.font = `italic 900 ${tall * 1.36}px "Arial Black", Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'alphabetic'
  const s = String(Math.max(0, Math.round(n)) % 1000), w = x.measureText(s).width; if (w > wide) x.scale(wide / w, 1); x.fillText(s, 0, tall / 2); x.restore()
}
const DRAW: Record<number, (x: Pen, o: Livery) => void> = {
  // Two long stripes over bonnet, roof and tail, each with a fine line beside it.
  1: (x) => { for (const s of [-1, 1]) for (const [a, b] of [[0.055, 0.225], [0.25, 0.268]] as const) x.fillRect(0, TOP + (s > 0 ? a : -b) * METRE, DOTS, (b - a) * METRE) },
  // Starts as a point behind the front wheel, runs along the sill, climbs before the rear wheel and flows out over the tail.
  2: (x) => sides(x, () => {
    shape(x, 'M792 487 C900 468 1010 455 1105 440 C1210 424 1300 420 1385 372 C1470 322 1520 250 1610 214 C1720 170 1880 162 2040 146 L2040 176 C1900 196 1760 206 1670 246 C1580 288 1545 372 1470 430 C1400 482 1290 486 1190 484 C1050 482 930 484 792 487 Z')
    shape(x, 'M1010 437 C1130 420 1250 408 1350 356 C1440 306 1500 232 1596 194 C1710 150 1880 146 2040 132 L2040 137 C1880 152 1712 157 1600 201 C1506 238 1446 314 1355 364 C1252 416 1130 427 1010 437 Z')
  }),
  // The upper half in the second colour, cut along the shoulder.
  3: (x) => {
    sides(x, () => shape(x, 'M690 0 L694 118 L768 200 L905 262 L1340 202 L1420 190 L2048 150 L2048 0 Z'))
    x.fillRect(760, TOP - 420, DOTS - 760, 840); shape(x, `M694 ${TOP - 330} L800 ${TOP - 330} L800 ${TOP + 330} L694 ${TOP + 330} L694 ${TOP + 252} L80 ${TOP + 26} L80 ${TOP - 26} L694 ${TOP - 252} Z`)
  },
  // Dark roof, slashes before the rear wheel, start number on tail and roof.
  4: (x, o) => {
    x.fillRect(765, TOP - 350, 850, 700)
    sides(x, () => { for (const [a, w] of [[0, 52], [80, 34], [138, 18]] as const) shape(x, `M${1372 + a} 520 L${1372 + a + w} 520 L${1640 + a + w} 60 L${1640 + a} 60 Z`) })
    for (const s of [-1, 1]) shape(x, `M90 ${TOP + s * 40} L90 ${TOP + s * 74} L800 ${TOP + s * 236} L800 ${TOP + s * 160} Z`)
    if (o.number > 0) { number(x, o.number, [1925, 208], 78, -0.03, 100); number(x, o.number, [DOTS - 1925, 208 + DOWN], 78, 0.03, 100); x.fillStyle = css(o.base); number(x, o.number, [1180, TOP], 180, -Math.PI / 2, 270) }
  },
}
const css = (h: number) => `#${h.toString(16).padStart(6, '0')}`

/** Makes the paint job of a car. dots: size of the picture, half of it is enough for a rival. Give it to putOn(), and throw it away with dispose() when the car gets another one. */
export function livery(o: Livery, dots = DOTS): PaintJob {
  if (o.band === PLOOT.band) { const skin = inkPicture(undefined, dots); return { base: new THREE.Color(YELLOW), second: new THREE.Color(BLACK), blade: new THREE.Color(0.5, 0.26, 0.022), wheels: new THREE.Color(0.215, 0.135, 0.053), skin, mark: null, marks: [], inks: true, plates: true, dispose() { skin.dispose() } } }
  const k = o.gold ? { ...o, base: 0xb98a35, second: 0x17181a } : o, base = new THREE.Color(k.base), second = new THREE.Color(k.second); let skin: THREE.Texture | null = null; const mark = k.logo ? badge(k.logo, base) : null, draw = DRAW[k.band]
  if (draw) {
    const [c, x] = drawing(dots); x.scale(dots / DOTS, dots / DOTS); x.fillStyle = css(k.base); x.fillRect(0, 0, DOTS, DOTS); x.fillStyle = css(k.second); draw(x, k)
    skin = new THREE.CanvasTexture(c); skin.colorSpace = THREE.SRGBColorSpace; skin.anisotropy = 8; skin.name = `livery ${DESIGNS[k.band as 0] ?? k.band}`
    // The drawing is on the graphics card after the first picture, 16 MB of canvas are not needed any more.
    const t = skin; t.onUpdate = () => { c.width = c.height = 1; t.onUpdate = null }
  }
  return { base, second, skin, mark, marks: MARKS.map((m) => new THREE.Vector4(m.x / DOTS, 1 - m.y / DOTS, (m.r * METRE) / DOTS, Math.atan2(m.dir[1], m.dir[0]))), dispose() { skin?.dispose(); mark?.dispose() } }
}

/** Bronze of a car before its first paint job with own wheels. */
const bare = new WeakMap<THREE.Material, THREE.Color>()
/** Puts a paint job on a car: body, blade, discs, and the wheels if it wants others. badges: the mesh of plateBadges(). */
export function putOn(w: Pick<Wardrobe, 'paint' | 'accent'> & { bronze?: THREE.Material }, job: PaintJob, badges?: THREE.Object3D) {
  takeInks(w.paint, !!job.inks); w.paint.dress({ base: job.base, skin: job.skin, mark: job.mark, marks: job.marks }); w.accent.dress({ base: job.blade ?? job.second }); if (badges) badges.visible = !!job.mark || !!job.plates
  const metal = w.bronze?.userData.albedo as THREE.Color | undefined
  if (w.bronze && metal) { if (job.wheels && !bare.has(w.bronze)) bare.set(w.bronze, metal.clone()); const c = job.wheels ?? bare.get(w.bronze); if (c) metal.copy(c) }
}

/** Discs for the wing's end plates, both faces of both. They wear the same lacquer as the body. Middle and radius in metres, x is the outer face, thick the plate. */
export function plateBadges(o: { x?: number; y?: number; z?: number; r?: number; thick?: number } = {}): THREE.BufferGeometry {
  const { x = 0.967, y = 1.047, z = -1.965, r = 0.068, thick = 0.012 } = o, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], N = 40, m = MARKS[3], R = (m.r * METRE) / DOTS
  for (const s of [1, -1]) for (const out of [1, -1]) {
    // f: where the eye stands. The logo reads from there.
    const f = s * out, px = s * (out > 0 ? x : x - thick) + f * 0.0009, a = pos.length / 3; pos.push(px, y, z); nor.push(f, 0, 0); uv.push(m.x / DOTS, 1 - m.y / DOTS)
    for (let i = 0; i < N; i++) { const t = (i / N) * Math.PI * 2, c = Math.cos(t), q = Math.sin(t); pos.push(px, y + q * r, z - f * c * r); nor.push(f, 0, 0); uv.push(m.x / DOTS + c * R, 1 - m.y / DOTS + q * R); idx.push(a, a + 1 + i, a + 1 + ((i + 1) % N)) }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('shade', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(1), 1)); g.setIndex(idx); return g
}
