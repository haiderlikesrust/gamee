import { clamp, fbm, noise, noise3, Rng, smooth } from '../engine-next/math'
import type { Blocks } from './blocks'

// Makes the land: an island with plains in the middle and forest, lake, desert,
// a mountain and snow around them, caves with ores below and a few old places to
// find. The same seed gives the same land.

export const BIOMES = ['plains', 'forest', 'desert', 'snow', 'mountain', 'beach', 'lake', 'sea'] as const
export type Biome = (typeof BIOMES)[number]
type Site = 'plains' | 'forest' | 'desert' | 'snow' | 'mountain' | 'lake'

export interface LandOptions {
  /** Regions around the plains. Default all: mountain, snow, forest, lake, desert. An empty list gives plains only. */
  regions?: readonly Exclude<Site, 'plains'>[]
  /** Height of the hills, 1 is normal, 0 is flat. */
  hills?: number
  caves?: boolean
  trees?: boolean
  plants?: boolean
  /** The watch tower, the sun gate and the ring of stones. */
  ruins?: boolean
  /** Share of ore, 1 is normal. */
  ores?: number
}
export interface Place { x: number; y: number; z: number }
export interface Land {
  w: number; h: number; d: number
  cells: Uint8Array; meta: Uint8Array
  /** 0 plain, 1 forest, 2 dry, 3 cold: the colour of grass. */
  tint: Uint8Array
  /** Index into BIOMES per column. */
  biome: Uint8Array
  sea: number
  start: Place & { yaw: number }
  /** Cells of special places: cave (its mouth), hall (the big cave), tower, gate, ring, lake, and so on. */
  places: Record<string, Place>
}

export function emptyLand(w: number, h: number, d: number): Land {
  const n = w * d
  return { w, h, d, cells: new Uint8Array(n * h), meta: new Uint8Array(n * h), tint: new Uint8Array(n), biome: new Uint8Array(n), sea: 0, start: { x: w >> 1, y: 1, z: d >> 1, yaw: 0 }, places: {} }
}

export function makeLand(w: number, h: number, d: number, seed: number, sea: number, blocks: Blocks, o: LandOptions = {}): Land {
  const land = emptyLand(w, h, d), { cells, meta, tint, biome, places } = land, step = w * d, rng = new Rng(seed * 7919 + 13), id = (n: string) => blocks.id(n)
  land.sea = sea
  const B = { grass: id('grass'), dirt: id('dirt'), stone: id('stone'), slate: id('slate'), sand: id('sand'), sandstone: id('sandstone'), snow: id('snow'), white: id('snowy_grass'), gravel: id('gravel'), clay: id('clay'), core: id('core'), water: id('water'), lava: id('lava'), ice: id('ice') }
  const inside = (x: number, y: number, z: number) => x >= 0 && y >= 0 && z >= 0 && x < w && y < h && z < d
  const at = (x: number, y: number, z: number) => (y * d + z) * w + x
  const get = (x: number, y: number, z: number) => (inside(x, y, z) ? cells[at(x, y, z)]! : 0)
  const put = (x: number, y: number, z: number, c: number, m = 0) => { if (inside(x, y, z) && y > 0) { const i = at(x, y, z); cells[i] = c; meta[i] = m } }

  // ---- Regions: a ring of places around the plains, with torn borders.
  const cx = w / 2, cz = d / 2, reach = Math.min(w, d) / 2, list: Site[] = ['plains'], ring = (o.regions ?? ['mountain', 'snow', 'forest', 'lake', 'desert']) as Site[], first = rng.range(0, Math.PI * 2), way = rng.sign()
  const sx = [cx], sz = [cz], pull = [reach * 0.22]
  ring.forEach((s, i) => { const a = first + way * (i / ring.length) * Math.PI * 2, r = reach * (s === 'mountain' ? 0.6 : 0.56); list.push(s); sx.push(cx + Math.cos(a) * r); sz.push(cz + Math.sin(a) * r); pull.push(reach * (s === 'mountain' ? 0.1 : s === 'lake' ? -0.02 : 0.04)) })
  const peak = list.indexOf('mountain'), roof = h - 5, ground = sea + 4
  const hills = o.hills ?? 1, height = new Float32Array(step), region = new Uint8Array(step), share = new Float32Array(list.length)
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const px = x + fbm(x * 0.03, z * 0.03, 3, seed + 5) * 15, pz = z + fbm(x * 0.03, z * 0.03, 3, seed + 9) * 15, c = z * w + x
    let best = 1e9, sum = 0, tall = 0
    for (let i = 0; i < list.length; i++) { const q = Math.hypot(px - sx[i]!, pz - sz[i]!) - pull[i]!; share[i] = q; if (q < best) { best = q; region[c] = i } }
    for (let i = 0; i < list.length; i++) {
      const k = Math.exp((best - share[i]!) / 4.5)
      if (k < 0.01) continue
      const s = list[i]!, n = fbm(x * 0.045, z * 0.045, 3, seed + 21)
      let y = ground
      if (s === 'plains') y += (0.6 + n * 1.6) * hills
      else if (s === 'forest') y += (2 + n * 5) * hills
      else if (s === 'desert') y += 1.2 + (1 - Math.abs(noise(x * 0.05 + z * 0.02, z * 0.075, seed + 31))) ** 2 * 5
      else if (s === 'snow') y += 3 + n * 6
      else if (s === 'lake') { const q = Math.hypot(px - sx[i]!, pz - sz[i]!); y = sea - 5.5 + n * 2 + smooth((q - reach * 0.17) / 9) * 9.5 }
      else { const far = Math.hypot(x - sx[i]!, z - sz[i]!) / (reach * 0.5), up = clamp(1 - far), crag = 1 - Math.abs(fbm(x * 0.042, z * 0.042, 4, seed + 41)) * 1.9; y += 3 + (up ** 1.25 * 0.82 + 0.1) * (roof - ground) * (0.62 + 0.42 * crag) + (noise(x * 0.16, z * 0.16, seed + 43)) * 2.2 }
      sum += k; tall += y * k
    }
    let y = tall / sum
    // The land ends in the sea on every side.
    const e = Math.max(Math.abs(x - cx) / cx, Math.abs(z - cz) / cz) * 0.55 + Math.hypot((x - cx) / cx, (z - cz) / cz) * 0.45, out = smooth((e + noise(x * 0.06, z * 0.06, seed + 51) * 0.07 - 0.83) / 0.15)
    y += (sea - 9 - y) * out
    height[c] = clamp(y, 3, roof)
    const s = list[region[c]!]!, top = Math.round(height[c]!)
    biome[c] = BIOMES.indexOf(top < sea ? (s === 'lake' && out < 0.3 ? 'lake' : 'sea') : top <= sea + 1 && s !== 'mountain' && s !== 'snow' ? 'beach' : s)
    tint[c] = s === 'forest' ? 1 : s === 'desert' ? 2 : s === 'snow' || s === 'mountain' ? 3 : 0
  }

  // ---- Layers.
  const surface = new Int16Array(step), kind = (c: number) => BIOMES[biome[c]!]!
  for (let c = 0; c < step; c++) {
    const x = c % w, z = (c - x) / w, top = Math.round(height[c]!), b = kind(c), s = list[region[c]!]!, rough = noise(x * 0.13, z * 0.13, seed + 61), deepLine = Math.round(sea * 0.52 + rough * 3)
    const slope = Math.max(Math.abs(height[c]! - (height[c + 1] ?? height[c]!)), Math.abs(height[c]! - (height[c + w] ?? height[c]!)))
    let skin = B.grass, under = B.dirt, thick = 3 + (rough > 0.2 ? 1 : 0)
    if (b === 'sea' || b === 'lake') { skin = under = rough > 0.42 ? B.gravel : rough < -0.42 && b === 'lake' ? B.clay : B.sand; thick = 3 }
    else if (b === 'beach') { skin = under = B.sand; thick = 3 }
    else if (s === 'desert') { skin = under = B.sand; thick = 4 }
    else if (s === 'snow') { skin = B.white; if (top > sea + 20) skin = B.snow }
    else if (s === 'mountain') {
      const cold = top + rough * 3
      if (cold > ground + (roof - ground) * 0.62) { skin = slope > 1.7 ? B.stone : B.snow; under = B.stone } else if (slope > 1.25 || cold > ground + (roof - ground) * 0.36) { skin = rough > 0.35 ? B.gravel : B.stone; under = B.stone }
    }
    surface[c] = top
    for (let y = 0; y <= top; y++) cells[y * step + c] = y === 0 ? B.core : y > top - 1 ? skin : y > top - thick ? under : s === 'desert' && y > top - 11 ? B.sandstone : y < deepLine ? B.slate : B.stone
    for (let y = top + 1; y < sea; y++) cells[y * step + c] = B.water
    if (top < sea && s === 'snow') cells[(sea - 1) * step + c] = B.ice
  }
  const topOf = (x: number, z: number) => surface[clamp(z | 0, 0, d - 1) * w + clamp(x | 0, 0, w - 1)]!

  // ---- Start: open grass in the middle, looking at the mountain.
  const look = peak > 0 ? Math.atan2(sx[peak]! - cx, sz[peak]! - cz) : rng.range(0, 6.28)
  land.start = { x: cx | 0, z: cz | 0, y: topOf(cx, cz) + 1, yaw: look }

  const rock = new Set([B.stone, B.slate, B.dirt, B.gravel, B.sandstone, B.sand, B.clay, B.grass, B.white, B.snow])
  /** Hollows out a ball. Water above stays where it is. */
  const carve = (x: number, y: number, z: number, r: number, flat = 1, open = false) => {
    for (let k = Math.floor(z - r); k <= z + r; k++) for (let i = Math.floor(x - r); i <= x + r; i++) {
      if (i < 1 || k < 1 || i >= w - 1 || k >= d - 1) continue
      const lid = topOf(i, k)
      if (lid < sea + 1) { if (y + r > lid - 4) continue }
      for (let j = Math.max(2, Math.floor(y - r * flat)); j <= y + r * flat; j++) if ((i - x) ** 2 + ((j - y) / flat) ** 2 + (k - z) ** 2 <= r * r && (open || j < lid - 2) && rock.has(get(i, j, k))) put(i, j, k, 0)
    }
  }

  if (o.caves !== false) {
    // Winding hollows from two fields of noise on a coarse grid.
    const G = 4, gw = Math.ceil(w / G) + 1, gh = Math.ceil(h / G) + 1, gd = Math.ceil(d / G) + 1, a = new Float32Array(gw * gh * gd), b = new Float32Array(gw * gh * gd)
    for (let y = 0, n = 0; y < gh; y++) for (let z = 0; z < gd; z++) for (let x = 0; x < gw; x++, n++) { a[n] = noise3(x * 0.27, z * 0.27, y * 0.42, seed + 71); b[n] = noise3(x * 0.25 + 40, z * 0.25, y * 0.4, seed + 83) }
    for (let y = 2; y < h; y++) {
      const gy = Math.floor(y / G), fy = y / G - gy
      for (let z = 1; z < d - 1; z++) {
        const gz = Math.floor(z / G), fz = z / G - gz
        for (let x = 1; x < w - 1; x++) {
          const c = z * w + x, lid = surface[c]!
          if (y > lid - 4 || (lid < sea + 1 && y > lid - 6)) continue
          const gx = Math.floor(x / G), fx = x / G - gx, n = (gy * gd + gz) * gw + gx, m = n + gw * gd
          const mixed = (f: Float32Array) => { const p = f[n]! + (f[n + 1]! - f[n]!) * fx, q = f[n + gw]! + (f[n + gw + 1]! - f[n + gw]!) * fx, r = f[m]! + (f[m + 1]! - f[m]!) * fx, t = f[m + gw]! + (f[m + gw + 1]! - f[m + gw]!) * fx, u = p + (q - p) * fz; return u + (r + (t - r) * fz - u) * fy }
          const u = mixed(a)
          if (Math.abs(u) > 0.11) continue
          const v = mixed(b)
          if (Math.abs(v) < 0.12 && cells[y * step + c] !== 0) cells[y * step + c] = 0
        }
      }
    }
    tunnels()
    // Lava lies in the deepest hollows.
    for (let y = 1; y <= 3; y++) for (let c = 0; c < step; c++) if (cells[y * step + c] === 0) cells[y * step + c] = B.lava
  }

  // ---- Ores: small lumps, the good ones deep down.
  const lump = (name: string, count: number, low: number, high: number, size: number) => {
    const c = id(name)
    for (let k = Math.round((count * (o.ores ?? 1) * step) / 25600); k > 0; k--) {
      let x = rng.int(1, w - 2), y = rng.int(low, high), z = rng.int(1, d - 2)
      for (let s = rng.int(Math.ceil(size / 2), size); s > 0; s--) { const now = get(x, y, z); if (now === B.stone || now === B.slate) put(x, y, z, c); const q = rng.int(0, 5); if (q < 2) x += q * 2 - 1; else if (q < 4) z += q * 2 - 5; else y += q * 2 - 9 }
    }
  }
  if (o.ores !== 0) { lump('gravel', 60, 6, sea + 6, 22); lump('dirt', 50, 8, sea + 4, 20); lump('coal_ore', 520, 8, sea + 22, 11); lump('copper_ore', 360, 6, sea + 12, 9); lump('iron_ore', 340, 4, sea + 2, 8); lump('gold_ore', 170, 3, Math.round(sea * 0.6), 7); lump('azure_ore', 150, 2, Math.round(sea * 0.45), 7) }

  if (o.ruins !== false) old()
  if (o.trees !== false) trees()
  if (o.plants !== false) plants()
  land.start.y = topOf(cx, cz) + 1
  const pond = list.indexOf('lake')
  if (pond > 0) places.lake = { x: sx[pond]! | 0, y: sea, z: sz[pond]! | 0 }
  return land

  // ---- Walkable ways into the ground.
  function tunnels() {
    // The old mine: from the foot of the mountain down to a hall with light and ore.
    const dx = Math.sin(look), dz = Math.cos(look)
    let x = cx, z = cz, found = false
    for (let k = 9; k < reach * 0.8 && !found; k++) { x = cx + dx * k; z = cz + dz * k; found = topOf(x + dx * 5, z + dz * 5) - topOf(x, z) >= 4 && topOf(x, z) > sea }
    if (!found) { x = cx + dx * 14; z = cz + dz * 14 }
    const foot = topOf(x, z) + 1, post = id('pine_wood'), beam = id('pine_plank'), torch = id('torch')
    places.cave = { x: Math.round(x - dx * 2), y: foot, z: Math.round(z - dz * 2) }
    let y = foot, turn = look
    const long = Math.round(clamp(reach * 0.55, 20, 46)), drop = (foot - 9) / long, posts: [number, number, number, number][] = []
    for (let k = 0; k < long; k++) {
      turn += noise(k * 0.13, 3.3, seed + 91) * 0.09
      // Flat walls and a level floor make it look dug by hand.
      for (let s = -2; s <= 2; s++) for (let q = 0; q < 2; q++) for (let up = 0; up < 4; up++) { if (Math.abs(s) === 2 && up === 3) continue; const i = Math.round(x + Math.cos(turn) * s * 0.75 + Math.sin(turn) * q * 0.5), j = Math.round(z - Math.sin(turn) * s * 0.75 + Math.cos(turn) * q * 0.5), v = Math.round(y) + up; if (i > 0 && j > 0 && i < w - 1 && j < d - 1 && get(i, v, j) !== B.water) put(i, v, j, 0) }
      if (k > 0 && k % 7 === 2) posts.push([x, Math.round(y), z, turn])
      x += Math.sin(turn); z += Math.cos(turn); if (k > 1) y -= drop
    }
    carve(x, y + 2, z, 7.5, 0.6); carve(x + 5, y + 1, z + 3, 5, 0.65); carve(x - 4, y + 1, z + 4, 5.5, 0.6)
    places.hall = { x: Math.round(x), y: Math.round(y), z: Math.round(z) }
    for (const [px, py, pz, a] of posts) {
      const side = Math.abs(Math.cos(a)) > 0.7, ends: [number, number][] = [-2, 2].map((s) => [Math.round(px + (side ? s : 0)), Math.round(pz + (side ? 0 : s))])
      for (const [i, j] of ends) for (let v = 0; v < 3; v++) put(i, py + v, j, post)
      for (let s = -2; s <= 2; s++) put(Math.round(px + (side ? s : 0)), py + 3, Math.round(pz + (side ? 0 : s)), beam, side ? 0 : 0)
      // The torch hangs on the post, one block toward the middle.
      const [i, j] = ends[0]!
      put(i + (side ? 1 : 0), py + 2, j + (side ? 0 : 1), torch, side ? 1 : 3)
    }
    const hx = Math.round(x), hy = Math.round(y), hz = Math.round(z)
    const light = (i: number, k: number) => { for (let j = hy + 5; j > 1; j--) if (get(i, j, k) === 0 && blocks.list[get(i, j - 1, k)]?.opaque) return put(i, j, k, torch) }
    light(hx - 3, hz - 2); light(hx + 5, hz + 4); light(hx - 5, hz + 5); light(hx + 3, hz - 3); light(hx, hz + 6)
    for (const [ore, n] of [['azure_ore', 9], ['gold_ore', 8], ['copper_ore', 10]] as const) for (let k = 0; k < n * 5; k++) { const i = hx + rng.int(-10, 10), j = hy + rng.int(-2, 7), q = hz + rng.int(-8, 10), now = get(i, j, q); if ((now === B.stone || now === B.slate) && [get(i + 1, j, q), get(i - 1, j, q), get(i, j + 1, q), get(i, j, q + 1), get(i, j, q - 1)].includes(0) && rng.chance(0.4)) put(i, j, q, id(ore)) }
    // Wild tunnels, some of them open to the sky.
    for (let t = 0; t < Math.round((7 * step) / 25600); t++) {
      let i = rng.range(w * 0.16, w * 0.84), k = rng.range(d * 0.16, d * 0.84), a = rng.range(0, 6.28), p = -0.5
      if (Math.hypot(i - cx, k - cz) < 16 || topOf(i, k) < sea + 2) continue
      let j = topOf(i, k) + 1
      if (!places.den) places.den = { x: i | 0, y: j, z: k | 0 }
      for (let s = 0, n = rng.int(36, 70); s < n; s++) { carve(i, j + 0.6, k, 1.7 + noise(s * 0.2, t, seed) * 0.8, 1, s < 9); a += noise(s * 0.11, t * 7.7, seed + 95) * 0.3; p = clamp(p + noise(s * 0.13, t * 3.1 + 50, seed + 96) * 0.12, -0.6, 0.35); if (j < 6) p = 0.15; i += Math.sin(a) * Math.cos(p); k += Math.cos(a) * Math.cos(p); j += Math.sin(p) }
    }
  }

  function solidAt(x: number, y: number, z: number) { return !!blocks.list[get(x, y, z)]?.opaque }
  /** Level ground of one block kind, with a foundation below. */
  function floor(x0: number, z0: number, x1: number, z1: number, y: number, c: number) { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { for (let v = y + 1; v < y + 12; v++) put(x, v, z, 0); put(x, y, z, c); for (let v = y - 1; v > y - 9 && !solidAt(x, v, z); v--) put(x, v, z, c); surface[z * w + x] = y } }

  function spot(s: Site, r: number): Place | null {
    const i = list.indexOf(s)
    if (i < 0) return null
    for (let k = 0; k < 60; k++) {
      const x = Math.round(sx[i]! + rng.range(-1, 1) * reach * 0.24), z = Math.round(sz[i]! + rng.range(-1, 1) * reach * 0.24)
      if (x < r + 3 || z < r + 3 || x > w - r - 4 || z > d - r - 4) continue
      const y = topOf(x, z), a = [topOf(x - r, z - r), topOf(x + r, z - r), topOf(x - r, z + r), topOf(x + r, z + r)]
      if (y > sea + 1 && Math.max(...a) - Math.min(...a, y) < 4 && Math.hypot(x - cx, z - cz) > r + 12) return { x, y, z }
    }
    return null
  }

  // ---- Old places. Each has something to find.
  function old() {
    const brick = id('stone_brick'), moss = id('moss_cobble'), cobble = id('cobble'), plank = id('pine_plank'), torch = id('torch'), ladder = id('ladder'), chest = id('chest'), lamp = id('lamp'), wall = () => (rng.chance(0.24) ? moss : rng.chance(0.16) ? cobble : brick)
    const t = spot('forest', 4)
    if (t) {
      // Watch tower: a round-cornered shaft with a broken crown.
      const { x, y, z } = t
      floor(x - 4, z - 4, x + 4, z + 4, y, cobble)
      for (let v = 1; v <= 13; v++) for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) {
        const e = Math.max(Math.abs(i), Math.abs(k)), corner = Math.abs(i) === 3 && Math.abs(k) === 3
        if (v === 6 || v === 11) { if (e < 3 && !(i === 2 && k === 0)) put(x + i, y + v, z + k, plank) }
        if (e === 3 && !corner && !(v > 11 && (i + k) % 2 !== 0) && !(v > 9 && i < 0 && k < 1 && rng.chance(0.55))) put(x + i, y + v, z + k, wall())
        if (v === 11 && e === 4 && Math.abs(i) !== 4) put(x + i, y + v, z + k, brick)
      }
      for (const [i, k] of [[3, 0], [-3, 0], [0, 3], [0, -3]] as const) for (const v of [3, 4, 8, 9]) if (v > 4 || i || k > 0) put(x + i, y + v, z + k, 0)
      for (let v = 1; v <= 11; v++) { put(x + 3, y + v, z, wall()); put(x + 2, y + v, z, ladder, 1) }
      put(x, y + 1, z - 3, 0); put(x, y + 2, z - 3, 0)
      put(x - 2, y + 1, z + 2, chest, 0); put(x - 2, y + 7, z - 2, chest, 2); put(x - 2, y + 3, z, torch, 1); put(x, y + 9, z + 2, torch, 4); put(x - 1, y + 3, z - 4, torch, 4); put(x + 1, y + 12, z + 1, torch)
      places.tower = { x, y: y + 1, z: z - 6 }
    }
    const g = spot('desert', 6)
    if (g) {
      // Sun gate: steps, four pillars and a broken disc that glows.
      const { x, y, z } = g, s = B.sandstone
      floor(x - 6, z - 3, x + 6, z + 3, y, s)
      for (let i = -5; i <= 5; i++) for (let k = -2; k <= 2; k++) put(x + i, y + 1, z + k, s)
      for (const i of [-4, 4]) for (let v = 2; v <= 8; v++) for (const q of [0, Math.sign(i)]) for (const k of [0, v < 4 ? 1 : 0]) put(x + i + q, y + v, z + k, v === 8 || v === 2 ? brick : s)
      for (let a = 0; a < 44; a++) { const q = (a / 44) * 6.283, i = Math.round(Math.cos(q) * 3.1), v = Math.round(Math.sin(q) * 3.1); if (!(i > 1 && v > 1)) put(x + i, y + 6 + v, z, s) }
      put(x, y + 2, z, lamp); put(x, y + 9, z, lamp)
      for (const [i, tall] of [[-9, 4], [9, 2], [-12, 1], [12, 5]] as const) { const q = topOf(x + i, z - 5); for (let v = 1; v <= tall; v++) put(x + i, q + v, z - 5, v === tall ? brick : s) }
      put(x + 3, y + 2, z - 1, chest, 3)
      places.gate = { x, y: y + 2, z: z - 6 }
    }
    const r = spot('snow', 7)
    if (r) {
      // Ring of standing stones around a cold blue light.
      const { x, y, z } = r
      for (let a = 0; a < 9; a++) { const q = (a / 9) * 6.283, i = x + Math.round(Math.cos(q) * 6), k = z + Math.round(Math.sin(q) * 6), low = topOf(i, k), tall = a === 4 ? 1 : 3 + (a % 3); for (let v = 1; v <= tall; v++) put(i, low + v, k, B.slate); if (a % 3 === 0 && tall > 1) put(i, low + tall + 1, k, B.snow) }
      floor(x - 1, z - 1, x + 1, z + 1, y, B.slate); put(x, y + 1, z, id('azure_ore')); put(x, y + 2, z, id('azure_ore')); put(x, y + 3, z, B.slate)
      places.ring = { x, y: y + 1, z: z - 4 }
    }
  }

  function trees() {
    const T = { oak: [id('wood'), id('leaves')], birch: [id('birch_wood'), id('birch_leaves')], pine: [id('pine_wood'), id('pine_leaves')] } as const, taken = new Uint8Array(step), mine = places.cave
    const leaf = (x: number, y: number, z: number, c: number) => { if (get(x, y, z) === 0) put(x, y, z, c) }
    const ball = (x: number, y: number, z: number, r: number, tall: number, c: number) => { const n = Math.ceil(r); for (let v = -Math.ceil(tall); v <= Math.ceil(tall); v++) for (let k = -n; k <= n; k++) for (let i = -n; i <= n; i++) if ((i * i + k * k) / (r * r) + (v * v) / (tall * tall) <= 1.02 - rng.next() * 0.24) leaf(x + i, y + v, z + k, c) }
    for (let n = Math.round(step * 0.09); n > 0; n--) {
      const x = rng.int(4, w - 5), z = rng.int(4, d - 5), c = z * w + x, y = surface[c]!, b = kind(c), s = cells[y * step + c]
      if ((s !== B.grass && s !== B.white) || get(x, y + 1, z) || taken[c]) continue
      const far = Math.hypot(x - cx, z - cz), dense = b === 'forest' ? 1 : b === 'snow' ? 0.34 : b === 'mountain' ? 0.3 : b === 'plains' ? (noise(x * 0.07, z * 0.07, seed + 101) > 0.28 ? 0.3 : 0.05) : 0
      if (!rng.chance(dense) || far < 11 || (mine && Math.hypot(x - mine.x, z - mine.z) < 6)) continue
      // The way from the start to the mine stays open.
      if (mine && far < Math.hypot(mine.x - cx, mine.z - cz) && Math.abs((x - cx) * Math.cos(look) - (z - cz) * Math.sin(look)) < 5 && (x - cx) * Math.sin(look) + (z - cz) * Math.cos(look) > 0) continue
      const what = b === 'snow' || b === 'mountain' ? 'pine' : rng.chance(b === 'forest' ? 0.3 : 0.18) ? 'birch' : 'oak', [log, green] = T[what], gap = what === 'pine' ? 2 : b === 'forest' ? 2 : 3
      if (y > h - 14) continue
      for (let k = -gap; k <= gap; k++) for (let i = -gap; i <= gap; i++) taken[c + k * w + i] = 1
      if (what === 'pine') {
        const tall = rng.int(7, 10)
        for (let v = 1; v <= tall; v++) put(x, y + v, z, log)
        for (let v = 3; v <= tall + 1; v++) { const r = [0, 1, 1, 2, 1, 2, 3, 2, 3][tall + 1 - v] ?? 2; for (let k = -r; k <= r; k++) for (let i = -r; i <= r; i++) if (i * i + k * k <= r * r + 0.8) leaf(x + i, y + v, z + k, green) }
        if (b === 'snow') for (let k = -3; k <= 3; k++) for (let i = -3; i <= 3; i++) for (let v = tall + 3; v > 2; v--) if (get(x + i, y + v, z + k) === green) { if (rng.chance(0.5) && !get(x + i, y + v + 1, z + k) && v > tall) put(x + i, y + v + 1, z + k, B.snow); break }
      } else {
        const tall = what === 'birch' ? rng.int(5, 7) : rng.int(4, 6)
        if (what === 'birch') { ball(x, y + tall, z, 2.2, 2.7, green); leaf(x, y + tall + 2, z, green) } else { ball(x, y + tall + 0, z, 2.9, 2, green); if (rng.chance(0.55)) { const a = rng.range(0, 6.28); ball(x + Math.round(Math.cos(a) * 1.6), y + tall - 1, z + Math.round(Math.sin(a) * 1.6), 2.2, 1.5, green) } ball(x, y + tall + 1, z, 1.9, 1.6, green) }
        for (let v = 1; v <= tall; v++) put(x, y + v, z, log)
        put(x, y, z, B.dirt)
      }
    }
    // Here and there a fallen trunk.
    for (let n = 0; n < 40; n++) { const x = rng.int(8, w - 12), z = rng.int(8, d - 12), y = topOf(x, z); if (kind(z * w + x) !== 'forest') continue; const long = rng.int(3, 5); let ok = true; for (let i = 0; i < long; i++) ok &&= topOf(x + i, z) === y && get(x + i, y + 1, z) === 0; if (ok) for (let i = 0; i < long; i++) put(x + i, y + 1, z, T.oak[0], 1) }
  }

  function plants() {
    const P = { tall: id('tall_grass'), red: id('red_flower'), yellow: id('yellow_flower'), blue: id('blue_flower'), shroom: id('mushroom'), bush: id('dry_bush'), cactus: id('cactus') }
    for (let z = 1; z < d - 1; z++) for (let x = 1; x < w - 1; x++) {
      const c = z * w + x, y = surface[c]!, on = cells[y * step + c], b = kind(c)
      if (y > h - 6 || get(x, y + 1, z)) continue
      const r = rng.next(), patch = noise(x * 0.12, z * 0.12, seed + 111)
      if (on === B.grass) {
        if (r < (b === 'plains' ? 0.13 + patch * 0.16 : b === 'forest' ? 0.12 : 0.05)) put(x, y + 1, z, P.tall)
        else if (r > 0.962 && patch > 0.1) put(x, y + 1, z, noise(x * 0.05, z * 0.05, seed + 7) > 0 ? (r > 0.98 ? P.yellow : P.red) : r > 0.985 ? P.yellow : P.blue)
        else if (r > 0.99) put(x, y + 1, z, b === 'forest' ? P.shroom : P.yellow)
      } else if (on === B.sand && b === 'desert') {
        if (r < 0.012) put(x, y + 1, z, P.bush)
        else if (r > 0.992 && x % 3 && !solidAt(x + 1, y + 1, z) && !solidAt(x - 1, y + 1, z) && !solidAt(x, y + 1, z + 1) && !solidAt(x, y + 1, z - 1)) for (let v = rng.int(2, 4); v > 0; v--) put(x, y + v, z, P.cactus)
      }
    }
    // Mushrooms grow in the dark too.
    for (let n = Math.round(step / 90); n > 0; n--) { const x = rng.int(2, w - 3), z = rng.int(2, d - 3); for (let y = 4; y < surface[z * w + x]! - 5; y++) if (get(x, y, z) === 0 && solidAt(x, y - 1, z)) { put(x, y, z, P.shroom); break } }
  }
}
