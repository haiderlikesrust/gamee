import * as THREE from 'three'
import { Rng, type ColorLike } from '../engine/math'
import { ART } from './art'

// Every picture of the blocky look is painted here in code, 16 by 16 pixels at a
// time, from a seed. Nothing is downloaded. Blocks share one texture array, so a
// tile can never bleed into its neighbour, and each tile has its own small copies
// for the distance.

const srgb = THREE.SRGBColorSpace, C = new THREE.Color(), H = { h: 0, s: 0, l: 0 }
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
export const rgb = (c: ColorLike | number) => (typeof c === 'number' ? c : C.set(c as string).getHex(srgb))

/** Shades of one colour from dark to light. Shadows turn cooler, highlights warmer. */
export function ramp(base: ColorLike, n = 5, step = 0.055): number[] {
  C.set(base as string).getHSL(H, srgb)
  const { h, s, l } = H
  return Array.from({ length: n }, (_, i) => {
    const k = i - (n - 1) / 2, warm = h > 0.12 && h < 0.72 ? -1 : 1
    return C.setHSL((h + warm * k * 0.008 + 1) % 1, clamp(s * (1 - k * 0.05)), clamp(l + k * step), srgb).getHex(srgb)
  })
}

/** Draws pixels. x runs to the right, y runs down, colours are '#rrggbb' or numbers. */
export class Pen {
  readonly data: Uint8ClampedArray
  readonly rng: Rng
  constructor(readonly size: number, private seed: number) { this.data = new Uint8ClampedArray(size * size * 4); this.rng = new Rng(seed) }
  /** One pixel. a is how solid it is, 0 to 1. */
  px(x: number, y: number, c: ColorLike, a = 1) {
    const s = this.size
    if (x < 0 || y < 0 || x >= s || y >= s) return this
    const v = rgb(c), i = (y * s + x) * 4
    this.data[i] = v >> 16; this.data[i + 1] = (v >> 8) & 255; this.data[i + 2] = v & 255; this.data[i + 3] = a * 255
    return this
  }
  get(x: number, y: number) { const i = (y * this.size + x) * 4, d = this.data; return (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]! }
  solid(x: number, y: number) { return x >= 0 && y >= 0 && x < this.size && y < this.size && this.data[(y * this.size + x) * 4 + 3]! > 127 }
  rect(x: number, y: number, w: number, h: number, c: ColorLike, a = 1) { const v = rgb(c); for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.px(i, j, v, a); return this }
  fill(c: ColorLike, a = 1) { return this.rect(0, 0, this.size, this.size, c, a) }
  /** Makes a pixel see-through. */
  hole(x: number, y: number) { if (x >= 0 && y >= 0 && x < this.size && y < this.size) this.data[(y * this.size + x) * 4 + 3] = 0; return this }
  /** Lightens (above 1) or darkens a pixel. */
  tone(x: number, y: number, k: number) { if (x < 0 || y < 0 || x >= this.size || y >= this.size) return this; const i = (y * this.size + x) * 4, d = this.data; d[i]! *= k; d[i + 1]! *= k; d[i + 2]! *= k; return this }
  /** On blocks: how much the pixel shines by itself, 0 to 1. */
  glow(x: number, y: number, k = 1) { if (x >= 0 && y >= 0 && x < this.size && y < this.size) this.data[(y * this.size + x) * 4 + 3] = 255 * (1 - k * 0.9); return this }
  /** Draws rows of letters. key gives each letter its colour, other characters stay empty. */
  rows(art: readonly string[], key: Record<string, ColorLike>, x = 0, y = 0) { art.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = key[r[i]!]; if (c !== undefined) this.px(x + i, y + j, c) } }); return this }
  /** Soft noise from 0 to 1 that repeats at the edges. */
  cloud(x: number, y: number, sx: number, sy = sx, seed = 0) {
    const s = this.size, nx = Math.max(1, Math.round(s / sx)), ny = Math.max(1, Math.round(s / sy)), u = (x / s) * nx, v = (y / s) * ny, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j
    const h = (a: number, b: number) => { let q = Math.imul(((a % nx) + nx) % nx, 374761393) + Math.imul(((b % ny) + ny) % ny, 668265263) + Math.imul(this.seed + seed * 57, 1274126177); q = Math.imul(q ^ (q >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 0) / 4294967295 }
    const a = h(i, j) + (h(i + 1, j) - h(i, j)) * f, b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * f
    return a + (b - a) * g
  }
  /** Fills with shades in patches of about sx by sy pixels. rough mixes in single pixels. */
  grain(tones: readonly ColorLike[], o: { sx?: number; sy?: number; rough?: number; seed?: number } = {}) {
    const t = tones.map(rgb), r = o.rough ?? 0.5
    for (let y = 0; y < this.size; y++) for (let x = 0; x < this.size; x++) {
      const v = this.cloud(x, y, o.sx ?? 3, o.sy ?? o.sx ?? 3, o.seed) * (1 - r) + this.rng.next() * r
      this.px(x, y, t[clamp(Math.floor((v - 0.18) / 0.64 * t.length), 0, t.length - 1)]!)
    }
    return this
  }
  /** Round stones that repeat at the edges. draw gets how far a pixel is from the rim, which stone it is and which side it faces. */
  stones(n: number, draw: (x: number, y: number, rim: number, id: number, up: number) => void) {
    const s = this.size, at: [number, number][] = [], r = this.rng
    for (let k = 0; at.length < n && k < 900; k++) { const x = r.next() * s, y = r.next() * s, far = (s / Math.sqrt(n)) * Math.max(0.3, 0.92 - k / 700); if (at.every(([a, b]) => { const dx = Math.abs(a - x), dy = Math.abs(b - y); return Math.hypot(Math.min(dx, s - dx), Math.min(dy, s - dy)) > far })) at.push([x, y]) }
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      let d1 = 99, d2 = 99, id = 0, up = 0
      at.forEach(([a, b], i) => { let dx = x + 0.5 - a, dy = y + 0.5 - b; if (dx > s / 2) dx -= s; if (dx < -s / 2) dx += s; if (dy > s / 2) dy -= s; if (dy < -s / 2) dy += s; const d = Math.hypot(dx, dy); if (d < d1) { d2 = d1; d1 = d; id = i; up = -(dx + dy) / (d + 0.6) } else if (d < d2) d2 = d })
      draw(x, y, d2 - d1, id, up)
    }
    return this
  }
}

export type Paint = (p: Pen) => void
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0 }

const made = new Map<string, THREE.DataTexture>()
/** A small crisp texture from a painter function. The same name gives the same texture, painted once. */
export function pixels(name: string, paint: Paint, size = 16): THREE.DataTexture {
  const key = `${name}|${size}`
  let t = made.get(key)
  if (t) return t
  const p = new Pen(size, hash(name))
  paint(p)
  // Rows run upward in a texture and downward in a picture.
  const flip = new Uint8Array(p.data.length), row = size * 4
  for (let y = 0; y < size; y++) flip.set(p.data.subarray(y * row, (y + 1) * row), (size - 1 - y) * row)
  t = new THREE.DataTexture(flip, size, size)
  t.colorSpace = srgb; t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true
  made.set(key, t)
  return t
}

// ---- Tiles ------------------------------------------------------------------

/** Main colour of everything. A game changes them with the colors option of blockWorld. */
export const COLORS: Record<string, string> = {
  grass: '#69a546', dirt: '#85603f', stone: '#8b8f98', slate: '#646b7d', cobble: '#878b94', sand: '#dcc295', sandstone: '#cfb07c', snow: '#edf3fa', ice: '#97c6ec', gravel: '#8e8983', clay: '#98a2b6', core: '#34303f', moss: '#6f9a45',
  wood: '#6f5135', plank: '#b98d58', leaves: '#4f9440', birch_wood: '#e4dfd3', birch_plank: '#dcc998', birch_leaves: '#93b84a', pine_wood: '#523a2d', pine_plank: '#7f583b', pine_leaves: '#3b7058',
  cactus: '#4c8c4b', brick: '#aa5642', stone_brick: '#8f939c', glass: '#d8eef6', lamp: '#ffd27a', lamp_frame: '#5a4636', iron: '#d8c3b1', gold: '#f3c83f', copper: '#d9804c', coal: '#2c2d34', opal: '#dc9cf4', flame: '#ffb545',
  wool: '#ece9e2', red_wool: '#bf3f3a', blue_wool: '#3e6bbd', yellow_wool: '#e9bd3c', green_wool: '#5b9a45', water: '#2f7fd0', lava: '#ff7a1f', wheat: '#dcb84e', dry: '#a98f55', red_flower: '#de4a44', yellow_flower: '#f6cf3e', blue_flower: '#6c86ee', leather: '#a2613a',
}
type Tile = { paint: (p: Pen, c: (name: string) => string) => void; /** See-through pixels. */ cut?: boolean }

const soil = (p: Pen, c: string) => { const t = ramp(c, 5, 0.045); p.grain(t, { sx: 3, sy: 2.4, rough: 0.55 }); for (let i = 0; i < 4; i++) { const x = p.rng.int(0, 14), y = p.rng.int(1, 14); p.px(x, y, ramp(c, 5, 0.075)[4]!).px(x + 1, y, t[3]!).px(x, y + 1, t[0]!) } }
const rock = (p: Pen, c: string) => { const t = ramp(c, 5, 0.034); p.grain(t, { sx: 4, sy: 2.7, rough: 0.33 }); for (let i = 0; i < 3; i++) { let x = p.rng.int(0, 13), y = p.rng.int(1, 14); for (let k = p.rng.int(2, 4); k > 0; k--) { p.px(x % 16, y, ramp(c, 5, 0.044)[0]!); p.tone(x % 16, (y + 1) % 16, 1.05); x++; if (p.rng.chance(0.3)) y = (y + 1) % 16 } } }
const boards = (p: Pen, c: string) => {
  const t = ramp(c, 6, 0.042)
  for (let b = 0; b < 4; b++) {
    const joint = [11, 4, 14, 7][b]!, lift = [0, 1, 0, 1][b]!
    for (let x = 0; x < 16; x++) for (let k = 0; k < 4; k++) { const v = p.cloud(x, b * 4 + k, 7, 1, b); p.px(x, b * 4 + k, k === 3 ? t[0]! : t[1 + lift + (k === 0 ? 1 : 0) + (v > 0.62 ? 1 : v < 0.3 ? -1 : 0)]!) }
    for (let k = 0; k < 3; k++) p.px(joint, b * 4 + k, t[0]!)
    p.px((joint + 14) % 16, b * 4 + 1, t[0]!).px((joint + 2) % 16, b * 4 + 1, t[0]!)
  }
}
const bark = (p: Pen, c: string) => { const t = ramp(c, 5, 0.05); for (let x = 0; x < 16; x++) { const deep = [3, 2, 0, 2, 4, 3, 1, 3, 2, 0, 3, 4, 2, 1, 3, 2][x]!; for (let y = 0; y < 16; y++) { const v = p.cloud(x, y, 1, 5); p.px(x, y, t[clamp(deep + (v > 0.68 ? 1 : v < 0.28 ? -1 : 0), 0, 4)]!) } } for (let i = 0; i < 3; i++) { const x = p.rng.int(1, 13), y = p.rng.int(0, 15); p.px(x, y, t[0]!).px(x + 1, y, t[1]!) } }
const rings = (p: Pen, skin: string, core: string) => {
  const b = ramp(skin, 5, 0.05), t = ramp(core, 5, 0.05)
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) * 0.72 + Math.hypot(x - 7.5, y - 7.5) * 0.36, r = Math.floor(d); p.px(x, y, r >= 8 || Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) > 7 ? b[(x + y) % 3 + 1]! : t[r % 2 ? 1 + (p.rng.next() > 0.7 ? 1 : 0) : 3 + (p.rng.next() > 0.7 ? 1 : 0)]!) }
}
const foliage = (p: Pen, c: string, n = 9, open = 0.62) => { const t = ramp(c, 6, 0.05); p.stones(n, (x, y, rim, id, up) => { const v = 2.4 + up * 1.7 + (id % 3) * 0.5 + (p.rng.next() - 0.5) * 1.3; p.px(x, y, t[clamp(Math.round(v), 0, 5)]!); if (rim < open && p.rng.next() < 0.8) p.hole(x, y) }) }
const weave = (p: Pen, c: string) => { const t = ramp(c, 5, 0.032); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const k = (x + (y >> 1) * 2) % 4; p.px(x, y, t[clamp((y % 2 ? 1 : 3) + (k === 0 ? -1 : k === 2 ? 1 : 0) + (p.cloud(x, y, 5) > 0.6 ? 1 : 0) - (p.rng.next() > 0.85 ? 1 : 0), 0, 4)]!) } }
/** The edge of what grows or lies on top: round shingles, two rows of them, each with its light and its shade. */
export const fringe = (p: Pen, c: ColorLike) => {
  const t = ramp(c, 6, 0.05), round = [1, 2, 3, 3, 3, 3, 2, 1]
  for (const [y0, off] of [[2, 4], [0, 0]] as const) for (let x = 0; x < 16; x++) { const k = (x + off) % 8, down = y0 + round[k]!; for (let y = y0 ? 1 : 0; y <= down; y++) p.px(x, y, t[y === down ? 0 : k < 2 ? 4 : k > 5 ? 1 : 2 + ((x * 3 + y * 5) % 4 === 0 ? 1 : 0)]!) }
}
/** Two beds of lighter earth and a few pale stones, for the sides that show under the edge. */
const beds = (p: Pen, c: string) => { soil(p, c); const t = ramp(c, 5, 0.06); for (let x = 0; x < 16; x++) { const y = 10 + (p.cloud(x, 0, 5, 16) > 0.5 ? 1 : 0); p.px(x, y, t[4]!).px(x, y + 1, t[1]!) } for (const [x, y, w] of [[2, 8, 2], [10, 13, 3], [13, 8, 1], [5, 14, 2]] as const) { p.rect(x, y, w, 1, '#b7ab98'); p.rect(x, y + 1, w, 1, '#6d5a49') } }
const turf = (p: Pen, c: string) => { const t = ramp(c, 5, 0.042); p.grain(t, { sx: 3.4, sy: 3.4, rough: 0.5 }); for (let i = 0; i < 9; i++) { const x = p.rng.int(0, 15), y = p.rng.int(0, 14); p.px(x, y, ramp(c, 5, 0.07)[4]!).px(x, y + 1, t[1]!) } }
const squares = (p: Pen, c: string) => { const t = ramp(c, 6, 0.045); p.grain([t[2]!, t[3]!], { sx: 4, sy: 2, rough: 0.35 }); for (const [x, y, w, h] of [[0, 0, 9, 7], [9, 0, 7, 7], [0, 8, 5, 7], [5, 8, 11, 7]] as const) { for (let i = 0; i < w; i++) { p.px(x + i, y, t[4]!); p.px(x + i, y + h - 1, t[1]!); p.px(x + i, y + h, t[0]!) } for (let j = 0; j < h; j++) { p.px(x, y + j, t[4]!); p.px(x + w - 1, y + j, t[0]!) } } }

/** A vein in rock. shape is a list of small pictures that are strewn over the tile. */
const vein = (p: Pen, stone: string, c: string, spots: readonly (readonly [number, number, number])[], shapes: readonly (readonly string[])[], glow = 0) => {
  rock(p, stone)
  const t = ramp(c, 5, 0.085), key: Record<string, number> = { a: t[4]!, b: t[3]!, c: t[2]!, d: t[1]!, e: t[0]!, k: ramp(stone, 5, 0.07)[0]! }
  for (const [x, y, s] of spots) shapes[s]!.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const v = key[r[i]!]; if (v === undefined) continue; p.px(x + i, y + j, v); if (glow && r[i] !== 'k') p.glow(x + i, y + j, glow * (r[i] === 'a' ? 1 : 0.7)) } })
}
const stalk = (p: Pen, x: number, y0: number, y1: number, c: number, bend = 0) => { for (let y = y1; y >= y0; y--) p.px(x + Math.round(bend * ((y1 - y) / Math.max(1, y1 - y0)) ** 2), y, c) }
const flower = (p: Pen, leaf: string, draw: (t: number[]) => void) => { const g = ramp(leaf, 5, 0.07); stalk(p, 7, 7, 15, g[1]!); stalk(p, 8, 8, 15, g[3]!); p.px(6, 13, g[2]!).px(5, 12, g[3]!).px(5, 11, g[3]!).px(9, 14, g[2]!).px(10, 13, g[3]!).px(10, 12, g[3]!); draw(g) }

const TILES: Record<string, Tile> = {
  grass_top: { paint: (p, c) => turf(p, c('grass')) }, grass_side: { paint: (p, c) => { beds(p, c('dirt')); fringe(p, c('grass')) } },
  dirt: { paint: (p, c) => soil(p, c('dirt')) }, stone: { paint: (p, c) => rock(p, c('stone')) }, slate: { paint: (p, c) => rock(p, c('slate')) },
  cobble: { paint: (p, c) => { const t = ramp(c('cobble'), 7, 0.045); p.stones(9, (x, y, rim, id, up) => p.px(x, y, rim < 1.1 ? t[rim < 0.5 ? 0 : 1]! : t[clamp(Math.round(3.2 + (id % 3) * 0.7 - 0.5 + up * 1.3 + (p.rng.next() - 0.5)), 2, 6)]!)) } },
  moss_cobble: { paint: (p, c) => { TILES.cobble!.paint(p, c); const m = ramp(c('moss'), 5, 0.05); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (p.cloud(x, y, 4, 3, 4) + p.rng.next() * 0.5 > 0.86) p.px(x, y, m[p.rng.int(0, 4)]!) } },
  sand: { paint: (p, c) => { const t = ramp(c('sand'), 5, 0.021); p.grain(t, { sx: 7, sy: 2, rough: 0.42 }) } },
  sandstone_top: { paint: (p, c) => { const t = ramp(c('sandstone'), 5, 0.018); p.grain(t, { sx: 4, sy: 4, rough: 0.6 }) } },
  sandstone_side: { paint: (p, c) => { const t = ramp(c('sandstone'), 6, 0.042), band = [4, 4, 3, 1, 3, 3, 4, 3, 2, 0, 3, 4, 3, 3, 2, 1]; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) p.px(x, y, t[clamp(band[y]! + (p.cloud(x, y, 6, 1) > 0.66 ? 1 : p.cloud(x, y, 3, 1, 2) < 0.24 ? -1 : 0), 0, 5)]!) } },
  snow_top: { paint: (p, c) => { const t = ramp(c('snow'), 5, 0.016); p.grain(t, { sx: 5, sy: 4, rough: 0.3 }) } },
  snow_side: { paint: (p, c) => { beds(p, c('dirt')); fringe(p, c('snow')) } },
  ice: { paint: (p, c) => { const t = ramp(c('ice'), 6, 0.035); p.grain([t[2]!, t[3]!], { sx: 6, rough: 0.2 }); for (const [x, y, n] of [[2, 6, 5], [8, 13, 6], [11, 5, 4], [4, 14, 3]] as const) for (let i = 0; i < n; i++) p.px(x + i, y - i, t[5]!).px(x + i + 1, y - i, t[4]!); p.px(13, 11, t[0]!).px(12, 12, t[1]!).px(5, 2, t[1]!) } },
  gravel: { paint: (p, c) => { const t = ramp(c('gravel'), 7, 0.05), b = ramp('#a2917f', 7, 0.05); p.stones(26, (x, y, rim, id, up) => p.px(x, y, (id % 4 ? t : b)[clamp(Math.round(2.6 + (id % 5) * 0.55 + up * 1.4 - (rim < 0.6 ? 1.4 : 0)), 0, 6)]!)) } },
  clay: { paint: (p, c) => { const t = ramp(c('clay'), 5, 0.026); p.grain(t, { sx: 9, sy: 3, rough: 0.16 }) } },
  core: { paint: (p, c) => { const t = ramp(c('core'), 6, 0.05); p.stones(7, (x, y, rim, id, up) => p.px(x, y, t[clamp(Math.round(1.6 + up * 1.9 + (id % 3) * 0.7 - (rim < 0.8 ? 1.5 : 0)), 0, 5)]!)) } },
  wood_side: { paint: (p, c) => bark(p, c('wood')) }, wood_top: { paint: (p, c) => rings(p, c('wood'), c('plank')) },
  birch_side: { paint: (p, c) => { 
    // Bark that peels in bands: rolled edges with warm wood under them.
    const t = ramp(c('birch_wood'), 5, 0.03), warm = ramp('#cfae90', 5, 0.04)
    p.grain([t[2]!, t[3]!, t[4]!], { sx: 9, sy: 2, rough: 0.2 })
    for (const [y, x0, n, deep] of [[1, 1, 6, 0], [4, 9, 6, 1], [7, 14, 5, 0], [9, 4, 8, 1], [12, 12, 3, 0], [14, 0, 7, 0]] as const) for (let i = 0; i < n; i++) { const x = (x0 + i) % 16, end = i === 0 || i === n - 1; p.px(x, y, t[4]!).px(x, (y + 1) % 16, end ? t[1]! : warm[1 + ((i + y) % 3)]!); if (deep && i > 1 && i < n - 1) p.px(x, (y + 2) % 16, warm[0]!) }
  } },
  birch_top: { paint: (p, c) => rings(p, c('birch_wood'), c('birch_plank')) },
  pine_side: { paint: (p, c) => { const t = ramp(c('pine_wood'), 6, 0.045); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const r = y >> 2, k = (x + (r % 2 ? 4 : 0)) % 8, j = y % 4; p.px(x, y, t[clamp(j === 3 || k === 7 ? 0 : j === 0 ? 4 : 2 + (p.cloud(x, y, 2) > 0.55 ? 1 : 0), 0, 5)]!) } } },
  pine_top: { paint: (p, c) => rings(p, c('pine_wood'), c('pine_plank')) },
  plank: { paint: (p, c) => boards(p, c('plank')) }, birch_plank: { paint: (p, c) => boards(p, c('birch_plank')) }, pine_plank: { paint: (p, c) => boards(p, c('pine_plank')) },
  leaves: { cut: true, paint: (p, c) => foliage(p, c('leaves')) }, birch_leaves: { cut: true, paint: (p, c) => foliage(p, c('birch_leaves'), 13, 0.7) }, pine_leaves: { cut: true, paint: (p, c) => foliage(p, c('pine_leaves'), 16, 0.55) },
  cactus_side: { paint: (p, c) => { const t = ramp(c('cactus'), 6, 0.05); for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) p.px(x, y, t[[1, 3, 4, 2][x % 4]! + (p.cloud(x, y, 1, 4) > 0.7 ? 1 : 0)]!); for (let y = 1; y < 16; y += 4) for (let x = 2; x < 16; x += 4) p.px(x, y + ((x >> 2) % 2) * 2, '#f2efcf') } },
  cactus_top: { paint: (p, c) => { const t = ramp(c('cactus'), 6, 0.05); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); p.px(x, y, t[d > 6 ? 1 : d > 5 ? 4 : Math.abs(Math.abs(x - 7.5) - Math.abs(y - 7.5)) < 1 ? 2 : 3]!) } p.rect(7, 7, 2, 2, '#f2efcf') } },
  coal_ore: { paint: (p, c) => vein(p, c('stone'), c('coal'), [[1, 2, 0], [9, 1, 1], [5, 7, 0], [11, 9, 1], [2, 12, 1]], [['.bcc', 'bcdd', 'cdee', '.ee.'], ['.bc', 'cde', 'dee']]) },
  copper_ore: { paint: (p, c) => { vein(p, c('stone'), c('copper'), [[2, 3, 0], [10, 2, 1], [6, 8, 0], [12, 11, 1], [1, 12, 1]], [['..ab', '.bcd', 'bcdk', 'dk..'], ['ab.', 'bcd', '.dk']]); for (const [x, y] of [[5, 5], [9, 9], [12, 3], [2, 13]] as const) p.px(x, y, '#5fae8c') } },
  iron_ore: { paint: (p, c) => vein(p, c('stone'), c('iron'), [[2, 1, 0], [9, 3, 1], [4, 6, 1], [11, 8, 0], [2, 11, 0], [8, 12, 1]], [['.bbb', 'bcck', 'kkk.'], ['bb', 'ck']]) },
  gold_ore: { paint: (p, c) => vein(p, c('stone'), c('gold'), [[2, 2, 0], [10, 1, 1], [7, 7, 0], [1, 9, 1], [11, 11, 0], [5, 13, 1]], [['.ab', 'abc', 'cdk'], ['ab', 'cd', '.k']], 0.12) },
  opal_ore: { paint: (p, c) => { vein(p, c('slate'), c('opal'), [[2, 1, 0], [10, 2, 1], [6, 7, 0], [12, 9, 1], [1, 10, 1], [9, 13, 2]], [['...a', '..ab', '.abd', 'abdk', 'bdk.'], ['.a', 'ab', 'bd', 'dk'], ['ab', 'bd']], 0.8); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (p.data[(y * 16 + x) * 4 + 3]! < 200) { const s = (x * 3 + y * 5) % 7; if (s === 1) p.px(x, y, '#7fe6c4'); else if (s === 4) p.px(x, y, '#ffbd8f'); p.glow(x, y, 0.22) } } },
  brick: { paint: (p, c) => { const t = ramp(c('brick'), 7, 0.038); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const r = y >> 2, k = (x + (r % 2 ? 4 : 0)) % 8, id = r * 3 + (((x + (r % 2 ? 4 : 0)) >> 3) % 2) * 5; p.px(x, y, y % 4 === 3 || k === 7 ? (p.rng.next() > 0.5 ? '#c9beae' : '#b8ac9c') : t[clamp(2 + (id % 3) + (y % 4 === 0 ? 1 : 0) - (y % 4 === 2 ? 1 : 0) + (p.rng.next() > 0.8 ? 1 : 0), 0, 6)]!) } } },
  stone_brick: { paint: (p, c) => squares(p, c('stone_brick')) },
  glass: { cut: true, paint: (p, c) => { const t = ramp(c('glass'), 5, 0.05); for (let i = 0; i < 16; i++) p.px(i, 0, t[4]!).px(0, i, t[3]!).px(i, 15, t[1]!).px(15, i, t[1]!); for (const [x, y, n] of [[3, 7, 4], [4, 8, 3], [9, 13, 4]] as const) for (let i = 0; i < n; i++) p.px(x + i, y - i, '#ffffff') } },
  lamp: { paint: (p, c) => { const f = ramp(c('lamp_frame'), 5, 0.06), t = ramp(c('lamp'), 5, 0.07); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const e = Math.min(x, y, 15 - x, 15 - y), bar = e === 0 || x === 7 || x === 8 || y === 7 || y === 8, qx = x % 8, qy = y % 8; if (bar || e === 1 && (x + y) % 15 === 0) p.px(x, y, f[e === 0 ? 1 + ((x + y) % 2) : 3]!); else p.px(x, y, t[qx + qy < 5 ? 4 : qx + qy < 9 ? 3 : 2]!).glow(x, y, 0.85) } } },
  workbench_top: { paint: (p, c) => { boards(p, c('plank')); const t = ramp(c('wood'), 5, 0.06); for (let i = 0; i < 16; i++) p.px(i, 0, t[1]!).px(i, 15, t[0]!).px(0, i, t[1]!).px(15, i, t[0]!); p.rows(['m.......', 'nm......', '.nm...r.', '..nm.rR.', '...w.RrR', '....w..r'], { m: '#c9d0d8', n: '#8d95a1', w: t[4]!, r: '#c3463c', R: '#8f2f2b' }, 4, 5) } },
  workbench_side: { paint: (p, c) => { boards(p, c('plank')); const t = ramp(c('wood'), 6, 0.06); p.rect(0, 0, 16, 3, t[3]!).rect(0, 3, 16, 1, t[0]!); for (let i = 0; i < 16; i += 5) p.px(i, 1, t[5]!); p.rect(2, 6, 12, 8, t[1]!).rect(3, 7, 10, 3, t[4]!).rect(3, 11, 10, 3, t[4]!); p.rect(7, 8, 2, 1, '#d6dbe2').rect(7, 12, 2, 1, '#d6dbe2') } },
  furnace_side: { paint: (p, c) => squares(p, c('cobble')) },
  furnace_front: { paint: (p, c) => { squares(p, c('cobble')); const f = ramp(c('flame'), 5, 0.1); p.rows(['...kkkkkk...', '..kKKKKKKk..', '.kKKKKKKKKk.', '.kKKKKKKKKk.', '.kKKaKKaKKk.', '.kKabKabaKk.', '.kabcbbccbk.', '.kcccccccck.'], { k: '#4a4c55', K: '#1b1a20', a: f[4]!, b: f[3]!, c: f[1]! }, 2, 6); for (let y = 10; y < 14; y++) for (let x = 4; x < 12; x++) if (((p.get(x, y) >> 16) & 255) > 150) p.glow(x, y, 0.9) } },
  chest_side: { paint: (p, c) => { boards(p, c('pine_plank')); const m = ramp('#8b93a0', 5, 0.07); for (let i = 0; i < 16; i++) p.px(i, 2, m[4]!).px(i, 3, m[1]!); for (const x of [2, 13]) for (let y = 2; y < 16; y++) p.px(x, y, m[2]!).px(x + (x > 8 ? 1 : -1), y, m[1]!); p.rect(0, 7, 16, 1, '#2c1d14') } },
  chest_front: { paint: (p, c) => { TILES.chest_side!.paint(p, c); const g = ramp(c('gold'), 5, 0.08); p.rect(6, 5, 4, 5, g[1]!).rect(6, 5, 4, 1, g[4]!).rect(6, 6, 1, 3, g[3]!).rect(7, 7, 2, 2, '#2c1d14') } },
  chest_top: { paint: (p, c) => { boards(p, c('pine_plank')); const m = ramp('#8b93a0', 5, 0.07); for (let i = 0; i < 16; i++) p.px(i, 1, m[1]!).px(i, 2, m[3]!).px(i, 13, m[3]!).px(i, 14, m[1]!) } },
  ladder: { cut: true, paint: (p, c) => { const t = ramp(c('plank'), 5, 0.06); for (let y = 0; y < 16; y++) p.px(2, y, t[3]!).px(3, y, t[1]!).px(12, y, t[3]!).px(13, y, t[1]!); for (const y of [1, 5, 9, 13]) for (let x = 1; x < 15; x++) p.px(x, y, t[4]!).px(x, y + 1, t[0]!) } },
  door_top: { cut: true, paint: (p, c) => { doorFace(p, c); for (const x of [3, 9]) for (let y = 3; y < 8; y++) for (let i = 0; i < 4; i++) p.hole(x + i, y) } },
  door_bottom: { paint: (p, c) => { doorFace(p, c); p.rect(12, 1, 2, 2, '#e8c04a').px(13, 2, '#9b7420') } },
  farm_top: { paint: (p, c) => { const t = ramp(c('dirt'), 6, 0.045); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) p.px(x, y, t[clamp([3, 2, 0, 1][y % 4]! + (p.cloud(x, y, 3, 1) > 0.6 ? 1 : 0), 0, 5)]!) } },
  tall_grass: { cut: true, paint: (p, c) => { const t = ramp(c('grass'), 6, 0.044); for (const [x, y, b] of [[2, 7, -2], [4, 3, 1], [6, 8, -1], [7, 1, 0], [9, 5, 2], [11, 2, 1], [12, 8, 3], [14, 6, 0], [1, 11, -1]] as const) for (let k = y; k < 16; k++) { const f = ((15 - k) / (15 - y)) ** 2; p.px(Math.round(x + b * f), k, t[clamp(1 + Math.round((15 - k) / 5) + (x % 2), 0, 4)]!) } } },
  dry_bush: { cut: true, paint: (p, c) => { const t = ramp(c('dry'), 5, 0.08); p.rows(['.a......a...', '..b..a..b.a.', 'a.b..b.b.b..', '.b.b.b.bb..a', '..bc.bbb..b.', 'a..cb.cb.b..', '.bb.cbc.cb..', '...bccccb...', '.....cc.....', '.....cd.....'], { a: t[4]!, b: t[3]!, c: t[1]!, d: t[0]! }, 2, 6) } },
  red_flower: { cut: true, paint: (p, c) => { const t = ramp(c('red_flower'), 5, 0.08); flower(p, c('grass'), () => p.rows(['.ab.ab.', 'abbabbc', 'bbcyycb', '.bcyyb.', 'abbcbbc', '.bc.bc.'], { a: t[4]!, b: t[3]!, c: t[1]!, y: '#3a2630' }, 5, 2)) } },
  yellow_flower: { cut: true, paint: (p, c) => { const t = ramp(c('yellow_flower'), 5, 0.07); flower(p, c('grass'), () => p.rows(['..a..', '.abc.', 'abbbc', '.bcd.', '..d..'], { a: t[4]!, b: t[3]!, c: t[2]!, d: t[1]! }, 6, 3)) } },
  blue_flower: { cut: true, paint: (p, c) => { const t = ramp(c('blue_flower'), 5, 0.07); flower(p, c('grass'), () => { p.rows(['.a.', 'abc', '.c.'], { a: t[4]!, b: '#fdf3c4', c: t[2]! }, 7, 1); p.rows(['.a.', 'abc', '.c.'], { a: t[4]!, b: '#fdf3c4', c: t[2]! }, 4, 5); p.rows(['.a.', 'abc', '.c.'], { a: t[4]!, b: '#fdf3c4', c: t[2]! }, 10, 4) }) } },
  mushroom: { cut: true, paint: (p) => p.rows(['...aaaa...', '..abwbba..', '.abbbbwbc.', '.bwbbbbbc.', '.ccccccccd', '...sSss...', '...sSs....', '...sSs....', '...sSss...'], { a: '#e8a15a', b: '#c8763a', c: '#9c5426', d: '#7c3f1c', w: '#f7e6c4', s: '#efe3cc', S: '#cbbb9d' }, 3, 7) },
  torch: { cut: true, paint: (p, c) => { const w = ramp(c('wood'), 5, 0.07), f = ramp(c('flame'), 5, 0.1); p.rect(7, 9, 1, 7, w[4]!).rect(8, 9, 1, 7, w[1]!).rect(7, 8, 1, 1, '#4a3a33').rect(8, 8, 1, 1, '#2f2622'); p.px(7, 6, '#fff4c8').px(8, 6, f[4]!).px(7, 7, f[3]!).px(8, 7, f[2]!) } },
}
function doorFace(p: Pen, c: (n: string) => string) { const t = ramp(c('plank'), 6, 0.05); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) p.px(x, y, t[x === 0 || x === 15 ? 1 : x === 7 || x === 8 ? 4 : 3 - (p.cloud(x, y, 1, 6) < 0.35 ? 1 : 0)]!); for (const y of [0, 9, 15]) for (let x = 0; x < 16; x++) p.px(x, y, t[y === 9 ? 1 : 2]!); p.rect(0, 10, 3, 1, '#6d7480').rect(0, 5, 3, 1, '#6d7480') }
for (let n = 0; n < 4; n++) TILES[`wheat${n}`] = { cut: true, paint: (p, c) => { const g = ramp(c('grass'), 5, 0.06), t = ramp(c('wheat'), 5, 0.07), top = [12, 9, 5, 2][n]!; for (const x of [1, 4, 7, 9, 12, 14]) { const y0 = top + (x % 3); for (let y = y0; y < 16; y++) p.px(x, y, n === 3 ? t[y > 11 ? 1 : 2]! : n === 2 && y < 9 ? t[1]! : g[y > 12 ? 1 : 2 + (x % 2)]!); if (n === 3) for (let k = 0; k < 5; k++) p.px(x, y0 + k, t[4 - (k >> 1)]!).px(x + (k % 2 ? 1 : -1), y0 + k, t[k % 2 ? 2 : 3]!); else p.px(x + (x % 2 ? 1 : -1), y0 + 2, g[3]!) } } }
for (const w of ['wool', 'red_wool', 'blue_wool', 'yellow_wool', 'green_wool']) TILES[w] = { paint: (p, c) => weave(p, c(w)) }
// Water and lava move in the shader. These still pictures are for pieces, buckets and the interface.
for (const [w, n] of [['water', 0.05], ['lava', 0.09]] as const) TILES[w] = { paint: (p, c) => { p.grain(ramp(c(w), 5, n), { sx: 6, sy: 3, rough: 0.12 }); if (w === 'lava') for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) p.glow(x, y, 0.7) } }
/** Eight steps of a breaking block. The same cracks grow, they do not jump. */
export const CRACKS = 8
for (let n = 0; n < CRACKS; n++) TILES[`crack${n}`] = { cut: true, paint: (p) => {
  const r = new Rng(77)
  for (let b = 0; b < 7; b++) { let x = 7.5, y = 7.5, a = (b / 7) * 6.283 + r.range(-0.3, 0.3); const long = (n + 1) * 1.55 * r.range(0.75, 1.15); for (let k = 0; k < 16; k++) { a += r.range(-0.75, 0.75); x += Math.cos(a); y += Math.sin(a); const side = r.next(); if (k > long) continue; const i = Math.floor(x), j = Math.floor(y); p.px(i, j, '#0b090c', 0.92); if (side > 0.55 && n > 2) p.px(i + (side > 0.77 ? 1 : 0), j + 1, '#0b090c', 0.62) } }
} }

/** The texture array all blocks are drawn with. */
export class TileSet {
  readonly pens: Pen[] = []
  readonly names = new Map<string, number>()
  readonly cut: boolean[] = []
  private colors = { ...COLORS }
  private array: THREE.CompressedArrayTexture | null = null
  private pics = new Map<string, string>()
  /** Changes main colours. Do it before the first texture is used. */
  recolor(c: Record<string, ColorLike>) { for (const [k, v] of Object.entries(c)) this.colors[k] = `#${rgb(v).toString(16).padStart(6, '0')}`; for (const [name, i] of this.names) if (TILES[name]) this.pens[i] = this.draw(name, TILES[name]!.paint); this.pics.clear(); this.version++; this.array?.dispose(); this.array = null }
  color = (name: string) => this.colors[name] ?? '#ff00ff'
  private draw(name: string, paint: Tile['paint']) { const p = new Pen(16, hash(name)); paint(p, this.color); return p }
  /** A ready tile that is not part of the array, like the cracks. */
  paint(name: string) { return this.draw(name, TILES[name]!.paint) }
  /** Goes up when a tile changes, so copies made earlier can tell. */
  version = 0
  /** Number of a tile in the array. It is painted when it is first asked for. */
  layer(name: string, own?: Paint, cut = false): number {
    const known = this.names.get(name)
    if (known !== undefined && !own) return known
    const t = own ? { paint: own, cut } : TILES[name]
    if (!t) throw new Error(`Unknown tile "${name}". Ready tiles: ${Object.keys(TILES).join(', ')}`)
    const i = known ?? this.pens.length, p = this.draw(name, t.paint), old = this.pens[i]
    if (old && this.cut[i] === !!t.cut && old.data.every((v, k) => v === p.data[k])) return i
    if (old) this.version++
    this.names.set(name, i); this.pens[i] = p; this.cut[i] = !!t.cut
    this.array?.dispose(); this.array = null
    return i
  }
  texture(): THREE.CompressedArrayTexture {
    if (this.array) return this.array
    const n = this.pens.length, levels = [16, 8, 4, 2, 1].map((s) => ({ data: new Uint8Array(s * s * 4 * n), width: s, height: s }))
    this.pens.forEach((p, i) => shrink(p.data, this.cut[i]!).forEach((d, k) => levels[k]!.data.set(d, d.length * i)))
    const t = new THREE.CompressedArrayTexture(levels as never, 16, 16, n, THREE.RGBAFormat as never, THREE.UnsignedByteType)
    t.colorSpace = srgb; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.needsUpdate = true
    return (this.array = t)
  }
  /** Picture of a block or a thing as a data URL. */
  picture(name: string, size: number, faces: readonly [top: number, left: number, right: number] | null, flat: Pen | null): string {
    const key = `${name}|${size}`
    let u = this.pics.get(key)
    if (u) return u
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!, one = (p: Pen, dark: number) => { const s = document.createElement('canvas'); s.width = s.height = p.size; const q = s.getContext('2d', { willReadFrequently: true })!, d = q.createImageData(p.size, p.size), see = p === flat; for (let i = 0; i < d.data.length; i += 4) { for (let k = 0; k < 3; k++) d.data[i + k] = p.data[i + k]! * dark; d.data[i + 3] = see ? p.data[i + 3]! : this.cut[this.pens.indexOf(p)] ? p.data[i + 3]! : 255 } q.putImageData(d, 0, 0); return s }
    c.width = c.height = size; g.imageSmoothingEnabled = false
    if (flat) g.drawImage(one(flat, 1), 0, 0, size, size)
    else if (faces) {
      const w = size * 0.46, h = w / 2, m = size / 2, tall = size * 0.5, top = (size - tall - h * 2) / 2, [t, l, r] = faces.map((i) => this.pens[i]!) as [Pen, Pen, Pen]
      g.setTransform(w / 16, h / 16, -w / 16, h / 16, m, top); g.drawImage(one(t, 1.06), 0, 0, 16.2, 16.2)
      g.setTransform(w / 16, h / 16, 0, tall / 16, m - w, top + h); g.drawImage(one(l, 0.8), 0, 0, 16.1, 16)
      g.setTransform(w / 16, -h / 16, 0, tall / 16, m, top + h * 2); g.drawImage(one(r, 0.6), 0, 0, 16, 16)
    }
    this.pics.set(key, (u = c.toDataURL()))
    return u
  }
}
/** One set for the whole game. */
export const tiles = new TileSet()

const toLin = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }), toS = (v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
/** Smaller copies of a tile. Cut-out tiles keep their share of solid pixels, so leaves do not thin out far away. */
function shrink(src: Uint8ClampedArray, cut: boolean): Uint8Array[] {
  const base = Uint8Array.from(src), out = [base]
  let share = 0, r = 0, g = 0, b = 0, n = 0
  for (let i = 0; i < 1024; i += 4) if (!cut || base[i + 3]! > 127) { share++; r += toLin[base[i]!]!; g += toLin[base[i + 1]!]!; b += toLin[base[i + 2]!]!; n++ }
  // Empty pixels get the mean colour, so blending toward them never shows black.
  if (cut && n) for (let i = 0; i < 1024; i += 4) if (base[i + 3]! < 2) { base[i] = toS(r / n); base[i + 1] = toS(g / n); base[i + 2] = toS(b / n) }
  // Far away a crown of leaves closes up. Holes one pixel wide would only flicker there.
  const close = [0.3, 0.65, 0.9, 1]
  for (let s = 8, from = base, level = 0; s >= 1; s /= 2, level++) {
    const d = new Uint8Array(s * s * 4), w = s * 2
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      let R = 0, G = 0, B = 0, A = 0, W = 0
      for (const k of [(y * 2 * w + x * 2) * 4, (y * 2 * w + x * 2 + 1) * 4, ((y * 2 + 1) * w + x * 2) * 4, ((y * 2 + 1) * w + x * 2 + 1) * 4]) { const a = from[k + 3]!, q = cut ? a + 1 : 1; R += toLin[from[k]!]! * q; G += toLin[from[k + 1]!]! * q; B += toLin[from[k + 2]!]! * q; A += a; W += q }
      const o = (y * s + x) * 4
      d[o] = toS(R / W); d[o + 1] = toS(G / W); d[o + 2] = toS(B / W); d[o + 3] = A / 4
    }
    if (cut) {
      // Scale alpha until as many pixels pass the test as in the full picture.
      const full = share / 256, want = full > 0.5 ? full + (1 - full) * close[level]! : full, a = Array.from({ length: s * s }, (_, i) => d[i * 4 + 3]!).sort((x, y) => y - x), edge = a[clamp(Math.round(want * s * s) - 1, 0, s * s - 1)]!, k = edge > 0 ? clamp(134 / edge, 0.4, 4) : 1
      for (let i = 3; i < d.length; i += 4) d[i] = Math.min(255, d[i]! * k)
    }
    out.push(d); from = d
  }
  return out
}

// ---- Things to hold ---------------------------------------------------------

const TIERS: Record<string, string> = { wood: '#a87d4e', stone: '#8d9199', iron: '#dfe4ea', opal: '#d3a6f0', copper: '#dd8a55' }
/** Painter of a thing in the hand, or null when there is none with this name. iron_pick is a pick with an iron head. */
export function itemPaint(name: string): Paint | null {
  const m = name.match(/^(wood|stone|iron|opal|copper)_(pick|axe|shovel|sword|hoe)$/), kind = m ? m[2]! : name, a = ART[kind]
  if (!a) return null
  return (p) => {
    const h = ramp(TIERS[m?.[1] ?? (kind === 'sword' ? 'iron' : 'stone')]!, 5, 0.085), w = ramp(tiles.color('wood'), 5, 0.075), k: Record<string, ColorLike> = { O: m?.[1] === 'opal' ? '#a9742a' : ramp(h[0]!, 3, 0.08)[0]!, 1: h[0]!, 2: h[1]!, 3: h[2]!, 4: h[3]!, 5: h[4]!, a: w[0]!, b: w[2]!, c: w[4]! }
    for (const [key, c] of Object.entries(a.key ?? {})) k[key] = c.startsWith('#') ? c : ramp(tiles.color(c.slice(0, -1)), 5, 0.08)[Number(c.slice(-1))]!
    p.rows(a.rows, k)
  }
}
export const itemNames = Object.keys(ART)
