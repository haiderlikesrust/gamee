import { clamp, fbm, noise, Rng, TAU, type ColorLike, type Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import type { Spot } from '../engine/surfaces2'
import type { Prop } from '../engine/world'
import { decal, type DecalKind } from './decal'
import { blocksStairs, coverUv, fitOut, planRooms, SLAB, thing, zonesOf, type Interior, type Zone } from './rooms'
import { brick, crumbs, dust, heap, Mason, measured, ragged, rebar, skirt, yard, type P2, type Placing, type Skin } from './rubble'

// Houses of a real town: thick walls with cut openings, dirt where water runs,
// and damage that shows what is inside a wall. A side is drawn in its own frame:
// x to the right as seen from the street, y up, z out of the wall.

export const STOREY = 3
export type BuildingStyle = 'oldtown' | 'block' | 'warehouse' | 'garage' | 'checkpoint' | 'farm' | 'office'
export interface BuildingOptions extends Placing {
  style?: BuildingStyle
  /** Width along the street and depth, in metres. */
  size?: [number, number]
  floors?: number
  seed?: number
  /** Paint of the walls. Left out it follows the style and the seed. */
  tint?: ColorLike
  roof?: 'flat' | 'pitched'
  /** Storeys with rooms you can walk into, counted from the ground: 0 to 2. Two brings stairs. */
  enter?: number
  /** 0 is only old, 1 is half gone. Default 0.35. */
  damage?: number
  /** A front corner that came down with everything above the ground floor. */
  collapse?: 'left' | 'right' | false
  /** Shops on the ground floor. Default depends on the style and the seed. */
  shops?: boolean
  balconies?: boolean
  /** false: nothing solid lies over the rooms under a pitched roof, because somebody else makes its slopes solid. Default true. */
  lid?: boolean
  /** Sides that touch the next house: no windows there. Seen from the street. */
  closed?: { left?: boolean; right?: boolean; back?: boolean }
}
export interface House {
  prop: Prop
  at: Vec3
  turn: number
  /** Width, height to the roof, depth. */
  size: [number, number, number]
  /** Ways in, just outside each one. */
  doors: Spot[]
  /** Standing places behind open windows, facing out. */
  windows: Spot[]
  rooms: Spot[]
  /** Middle of the roof. */
  roof: Spot
  /** Bulbs that hang in the rooms, dead until townLamps() lights them. */
  lamps: Spot[]
}

export type Kind = 'window' | 'door' | 'shop' | 'roller' | 'gate' | 'void'
export interface Opening { x: number; y: number; w: number; h: number; kind: Kind; floor: number; cell: number; burnt?: boolean; shutter?: boolean }
interface Blast { x: number; y: number; rx: number; ry: number; seed: number; /** Only the plaster is gone. */ skin?: boolean }
interface Fall { side: 1 | -1; x: number; y: number }
interface WallSpec { len: number; height: number; thick: number; skin: Skin; core: Skin; tint: ColorLike; openings: Opening[]; blasts: Blast[]; fall?: Fall; /** Height ranges whose inside can be seen. */ open: [number, number][]; /** What the rooms behind it cover it with. Where none is, it is bare plaster. */ zones: Zone[]; inside: { skin: Skin; tint: ColorLike }; lit: boolean }

const STYLES: Record<BuildingStyle, { walls: ColorLike[]; skin: Skin; core: Skin; bay: number; win: [number, number, number]; cells: number[]; thick: number; roof: 'flat' | 'pitched'; floors: [number, number]; size: [number, number]; trim: ColorLike; cornice: boolean; shutters: number; shops: number; balconies: number }> = {
  oldtown: { walls: ['#b8aa92', '#ab9a80', '#a39b8d', '#ad957e', '#989388', '#bab09d', '#9ba29b', '#a2a6a6', '#b39c80', '#a18a78'], skin: 'plaster', core: 'brick', bay: 2.5, win: [1.02, 1.55, 0.92], cells: [0, 0, 1, 1, 2, 6, 0, 1], thick: 0.34, roof: 'flat', floors: [2, 4], size: [11, 9], trim: '#a89f90', cornice: true, shutters: 0.45, shops: 0.6, balconies: 0.35 },
  block: { walls: ['#a5a39c', '#9d9990', '#a8a294', '#98999a', '#a19a8b'], skin: 'concrete', core: 'concrete', bay: 3, win: [1.5, 1.4, 0.95], cells: [0, 3, 3, 1, 4, 0, 3, 2], thick: 0.28, roof: 'flat', floors: [4, 6], size: [15, 11], trim: '#99958c', cornice: false, shutters: 0, shops: 0.3, balconies: 0.8 },
  warehouse: { walls: ['#8f9699', '#9a9484', '#7f8a86', '#98877a'], skin: 'corrugated', core: 'brick', bay: 3.6, win: [2, 0.9, 3.3], cells: [4, 1, 1, 4], thick: 0.25, roof: 'pitched', floors: [2, 2], size: [18, 14], trim: '#85807a', cornice: false, shutters: 0, shops: 0, balconies: 0 },
  garage: { walls: ['#a39c8e', '#99958c', '#a59786'], skin: 'plaster', core: 'brick', bay: 3.6, win: [1.4, 0.8, 1.7], cells: [1, 4, 6, 2], thick: 0.26, roof: 'flat', floors: [1, 1], size: [11, 8], trim: '#8f8a80', cornice: false, shutters: 0, shops: 0, balconies: 0 },
  checkpoint: { walls: ['#a19c90', '#8f948c'], skin: 'concrete-painted', core: 'concrete', bay: 2.2, win: [1.3, 0.9, 1.15], cells: [1, 4], thick: 0.22, roof: 'flat', floors: [1, 1], size: [4.6, 3.6], trim: '#87847b', cornice: false, shutters: 0, shops: 0, balconies: 0 },
  farm: { walls: ['#b0a48e', '#a4988a', '#b2a797'], skin: 'plaster-damaged', core: 'brick', bay: 3, win: [0.95, 1.2, 0.95], cells: [0, 1, 2, 0], thick: 0.45, roof: 'pitched', floors: [1, 2], size: [11, 7.5], trim: '#8c8375', cornice: false, shutters: 0.6, shops: 0, balconies: 0 },
  office: { walls: ['#8f9394', '#8b8a86'], skin: 'tower', core: 'concrete', bay: 4, win: [3, 2.4, 0.2], cells: [4, 1], thick: 0.4, roof: 'flat', floors: [12, 22], size: [24, 20], trim: '#7d7f7f', cornice: false, shutters: 0, shops: 0, balconies: 0 },
}
const IRON = '#4b4540'

/** Where a picture sits in the sheets of four by two. flip mirrors it. */
/** Takes the holiday out of the blue and the green door. */
const DOOR: Record<number, string> = { 0: '#cfc0a8', 3: '#d6c6b4', 4: '#d2ad86', 5: '#cfc4b0', 7: '#cfbea0' }
export const cellUv = (cell: number, flip = false, part: [number, number, number, number] = [0, 0, 1, 1]): [number, number, number, number] => {
  const c = cell % 4, r = Math.floor(cell / 4) % 2, e = 0.004, u = (x: number) => (c + e + x * (1 - 2 * e)) / 4, v = (y: number) => 1 - (r + 1 - e - y * (1 - 2 * e)) / 2
  return flip ? [u(part[2]), v(part[1]), u(part[0]), v(part[3])] : [u(part[0]), v(part[1]), u(part[2]), v(part[3])]
}

/** Puts a light behind a window. The picture of the window finds it in the whole numbers of u. */
const lit = (uv: [number, number, number, number], kind: number): [number, number, number, number] => [uv[0] + kind * 2, uv[1], uv[2] + kind * 2, uv[3]]
const CURTAIN: ReadonlySet<number> = new Set([0, 2, 3, 6, 7])

// ---- Walls ------------------------------------------------------------------

/** Outline of a hole in brickwork. It follows the courses, so its edge has teeth like a real break. */
function toothed(b: Blast, grow: number, r: Rng, ground: boolean): P2[] {
  const row = 0.075, right: P2[] = [], left: P2[] = [], y0 = ground ? 0 : b.y - b.ry * grow, y1 = b.y + b.ry * grow, n = Math.max(4, Math.round((y1 - y0) / row))
  for (let i = 0; i < n; i++) {
    const y = y0 + ((i + 0.5) / n) * (y1 - y0), k = Math.sqrt(Math.max(0.03, 1 - ((y - b.y) / (b.ry * grow)) ** 2 * (ground && y < b.y ? 0.25 : 1))), a = y0 + (i / n) * (y1 - y0), c = y0 + ((i + 1) / n) * (y1 - y0)
    const q = (s: number) => b.x + s * b.rx * grow * k * (1 + noise(y * 1.7 + b.seed * 7, s * 5, b.seed) * 0.28) + (i % 2 ? 0.055 : -0.055) + r.range(-0.05, 0.05)
    const R = q(1), L = Math.min(q(-1), R - 0.1)
    right.push([R, a], [R, c]); left.push([L, a], [L, c])
  }
  return [...right, ...left.reverse()]
}
/** Outline of missing plaster: torn, not stepped. */
function torn(b: Blast, grow: number, r: Rng, ground: boolean): P2[] {
  const out: P2[] = [], n = 84
  // Broad bays, then chips of a hand's width, then crumbs.
  for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * TAU, x = Math.cos(a), y = Math.sin(a), k = grow * (0.92 + noise(x * 1.1 + b.seed * 3, y * 1.1, b.seed + 5) * 0.42 + noise(x * 4.5, y * 4.5 + b.seed, b.seed + 6) * 0.16 + noise(x * 13, y * 13, b.seed + 7) * 0.05 + r.range(-0.012, 0.012)); out.push([b.x + Math.cos(a) * b.rx * k, Math.max(ground ? 0 : -9, b.y + Math.sin(a) * b.ry * k)]) }
  return out
}
/** Cuts a hole into a rectangle. A hole that reaches the ground becomes a notch. */
function cutInto(m: Mason, name: Skin, rect: [number, number, number, number], hole: P2[], ground: boolean, o: Parameters<Mason['plate']>[2]) {
  const [x0, y0, x1, y1] = rect
  if (!ground || !hole.some((p) => p[1] < 0.1)) return m.plate(name, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], { ...o, holes: [hole], edges: 'holes' })
  const top = hole.filter((p, i) => p[1] > 0.02 || i === 0), first = hole[0]!, lx = Math.min(...hole.filter((p) => p[1] < 0.1).map((p) => p[0])), rx = Math.max(first[0], ...hole.filter((p) => p[1] < 0.1).map((p) => p[0]))
  const ring = top.slice(1).filter((p) => p[1] > 0.02)
  return m.plate(name, [[rx, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0], [lx, y0], ...ring.reverse()], o)
}

function wall(m: Mason, s: WallSpec, r: Rng) {
  const { len, height: H, thick: t, openings, blasts, fall } = s, h2 = len / 2, step = openings.length ? 1.1 : 1.6, rects: [number, number, number, number][] = []
  for (const o of openings) rects.push([o.x - o.w / 2, o.y, o.x + o.w / 2, o.y + o.h])
  const pad = blasts.map((b): [number, number, number, number] => { const g = b.skin ? 1.55 : 1.75; return [Math.max(-h2, b.x - b.rx * g), Math.max(0, b.y - b.ry * g), Math.min(h2, b.x + b.rx * g), Math.min(H, b.y + b.ry * g)] })
  rects.push(...pad)
  // Peeled plaster is only missing outside.
  const peeled = new Set(pad.filter((_, i) => blasts[i]!.skin))
  if (fall) rects.push(fall.side > 0 ? [fall.x, fall.y, h2, H] : [-h2, fall.y, fall.x, H])
  const cuts = (lo: number, hi: number, axis: 0 | 1) => {
    const l = [lo, hi]
    for (const q of s.zones) for (const v of axis ? [q.y0, q.y1] : [q.x0, q.x1]) if (v > lo + 0.01 && v < hi - 0.01) l.push(v)
    for (const q of rects) for (const v of [q[axis], q[axis + 2]!]) if (v > lo + 0.01 && v < hi - 0.01) l.push(v)
    if (axis === 1) for (const [a, b] of s.open) for (const v of [a, b]) if (v > lo + 0.01 && v < hi - 0.01) l.push(v)
    l.sort((a, b) => a - b)
    const out: number[] = []
    for (let i = 0; i < l.length; i++) { if (out.length && l[i]! - out[out.length - 1]! < 0.012) continue; if (out.length) { const a = out[out.length - 1]!, n = Math.ceil((l[i]! - a) / step - 0.25); for (let k = 1; k < n; k++) out.push(a + ((l[i]! - a) * k) / n) } out.push(l[i]!) }
    return out
  }
  const xs = cuts(-h2, h2, 0), ys = cuts(0, H, 1), nx = xs.length, ny = ys.length
  const face = (name: Skin, z: number, front: boolean, tint: ColorLike, has: (x: number, y: number) => boolean) => {
    const pos: number[] = [], nor: number[] = [], idx: number[] = [], uv: number[] = []
    for (const y of ys) for (const x of xs) { pos.push(x, y, z); nor.push(0, 0, front ? 1 : -1); uv.push(...coverUv(name, -x, y)) }
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const cx = (xs[i]! + xs[i + 1]!) / 2, cy = (ys[j]! + ys[j + 1]!) / 2
      if (!has(cx, cy) || rects.some((q) => (front || !peeled.has(q)) && cx > q[0] && cx < q[2] && cy > q[1] && cy < q[3])) continue
      const a = j * nx + i, b = a + 1, c = a + nx + 1, d = a + nx
      if (front) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c)
    }
    if (idx.length) m.mesh(name, pos, nor, idx, { tint, uv, solid: front ? undefined : 0 })
  }
  face(s.skin, 0, true, s.tint, () => true)
  const paint = m.paint, inner = inside(m, s)
  const seen = (y: number) => s.open.some(([a, b]) => y > a && y < b), zone = (x: number, y: number) => s.zones.find((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1)
  m.paint = inner; for (const q of s.zones) face(q.skin, -t, false, q.tint, (x, y) => seen(y) && zone(x, y) === q); if (s.open.length) face(s.inside.skin, -t, false, s.inside.tint, (x, y) => seen(y) && !zone(x, y)); m.paint = paint

  blasts.forEach((b, i) => {
    const q = pad[i]!, ground = q[1] <= 0.001, open = seen(b.y), sheet = s.skin !== s.core
    if (sheet) cutInto(m, s.skin, q, torn(b, b.skin ? 1 : 1.2, r, ground && !b.skin), ground && !b.skin, { tint: s.tint, depth: 0.028, back: false })
    if (b.skin) { m.quad(s.core, [q[0], q[1], -0.028], [q[2], q[1], -0.028], [q[2], q[3], -0.028], [q[0], q[3], -0.028], { tint: '#8c6a5b', tone: 0.86 }); return }
    const hole = s.core === 'brick' ? toothed(b, 0.9, r, ground) : ragged(torn(b, 0.92, r, ground), 0.16, 0.05, r), z = sheet ? -0.028 : 0, behind = zone(b.x, Math.max(b.y, q[1] + (q[3] - q[1]) * 0.8)) ?? s.inside, rear = coverUv(behind.skin, 1, 1)[0] === 1 ? behind : { skin: 'plaster-damaged' as const, tint: '#aaa18e' }
    m.group({ at: [0, 0, z] }, () => cutInto(m, s.core, q, hole, ground, { tint: s.core === 'brick' ? '#8c6a5b' : s.tint, tone: 0.9, depth: t + z, back: open ? rear.skin : false, backTint: rear.tint, backTone: s.lit ? 0.95 : 0.5 }))
    if (!open) m.group({ at: [b.x, b.y, -t] }, () => { m.box('concrete', [b.rx * 2.3, b.ry * 2.3, 0.02], { at: [0, 0, -1.3], tone: 0.1, bevel: 0 }) })
    m.fine(() => {
      for (let k = 0; k < 16; k++) { const p = r.pick(hole); if (p[1] < 0.15) continue; if (s.core === 'brick') brick(m, [p[0] + r.range(-0.04, 0.04), p[1] + r.range(-0.03, 0.03), z - r.range(0.06, t - 0.06)], [r.range(-0.12, 0.12), r.range(-0.35, 0.35), r.range(-0.12, 0.12)], r); else m.lump('concrete', [r.range(0.08, 0.2), r.range(0.06, 0.14), r.range(0.1, 0.2)], r.int(1, 999), { at: [p[0], p[1], -t * 0.5], tint: '#8d877d' }) }
      if (s.core !== 'brick') for (let k = 0; k < 7; k++) { const p = r.pick(hole), dx = b.x - p[0], dy = b.y - p[1], l = Math.hypot(dx, dy) || 1; rebar(m, [p[0], p[1], -t / 2], [dx / l, dy / l, r.range(-0.2, 0.5)], r, 1) }
    })
  })
  if (fall) {
    // The rest of a broken wall climbs in steps from the corner back to where it still stands.
    const k = fall.side, row = 0.15, n = Math.round((H - fall.y) / row), edge: P2[] = [], reach = Math.abs(h2 * k - fall.x), at = (y: number) => { const q = (y - fall.y) / (H - fall.y); return h2 * k - k * reach * clamp(0.1 + 0.95 * q ** 0.55 + noise(y * 0.9, 3.3, 8) * 0.24) }
    for (let i = 0; i < n; i++) { const a = fall.y + i * row, x = at(a + row / 2) + (i % 2 ? 0.06 : -0.06) + r.range(-0.07, 0.07); edge.push([x, a], [x, a + row]) }
    const line: P2[] = k > 0 ? [[fall.x, fall.y], ...edge, [fall.x, H]] : [[fall.x, H], ...edge.reverse(), [fall.x, fall.y]]
    m.plate(s.skin, line, { tint: s.tint, depth: t, edge: s.core, edgeTint: s.core === 'brick' ? '#8c6a5b' : s.tint, back: s.inside.skin, backTint: s.inside.tint, backTone: s.lit ? 0.95 : 0.7 })
    m.fine(() => { for (let i = 0; i < 22; i++) { const p = r.pick(edge); if (s.core === 'brick') brick(m, [p[0], p[1] + 0.02, -r.range(0.08, t - 0.08)], [0, r.range(-0.4, 0.4), r.range(-0.1, 0.1)], r); else rebar(m, [p[0], p[1], -t / 2], [k * 0.7, r.range(-0.3, 0.7), r.range(-0.3, 0.3)], r, 1) } }, true)
  }
}

/** Rooms get their light through the openings, so walls far from one are dark. */
function inside(m: Mason, s: WallSpec) {
  if (s.lit) return (x: number, y: number, z: number) => 0.82 + 0.26 * noise(x * 1.3 + z, y * 1.3)
  const e = m.matrix.elements, spots = s.openings.map((o) => { const x = o.x, y = o.y + o.h / 2; return [e[0]! * x + e[4]! * y + e[12]!, e[1]! * x + e[5]! * y + e[13]!, e[2]! * x + e[6]! * y + e[14]!, Math.sqrt(o.w * o.h)] as const })
  return (x: number, y: number, z: number) => { let l = 0.42; for (const [a, b, c, k] of spots) l += (0.5 * k) / (1 + (a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2); return clamp(l, 0.3, 0.92) * (0.9 + 0.2 * noise(x * 1.3 + z, y * 1.3)) }
}

// ---- Openings ---------------------------------------------------------------

function reveal(m: Mason, o: Opening, depth: number, name: Skin, tint: ColorLike) {
  const x0 = o.x - o.w / 2, x1 = o.x + o.w / 2, y0 = o.y, y1 = o.y + o.h, z = -depth
  m.quad(name, [x0, y0, 0], [x0, y0, z], [x0, y1, z], [x0, y1, 0], { tint, tones: [0.8, 0.5, 0.42, 0.7] })
  m.quad(name, [x1, y0, z], [x1, y0, 0], [x1, y1, 0], [x1, y1, z], { tint, tones: [0.5, 0.8, 0.7, 0.42] })
  m.quad(name, [x0, y1, z], [x1, y1, z], [x1, y1, 0], [x0, y1, 0], { tint, tones: [0.32, 0.32, 0.55, 0.55] })
  m.quad(name, [x0, y0, 0], [x1, y0, 0], [x1, y0, z], [x0, y0, z], { tint, tones: [0.85, 0.85, 0.6, 0.6] })
}
const stain = (m: Mason, x: number, y: number, w: number, h: number, r: Rng, o: { up?: boolean; tint?: ColorLike; alpha?: number } = {}) => {
  const u = r.next(), k = w / 2.6, a = o.alpha ?? 0.75, v0 = o.up ? 1 : 0.12, v1 = o.up ? 0.12 : 1
  // The picture ends hard at its sides, so the outer quarter fades out.
  const e = Math.min(w * 0.25, 0.5), xs = [-w / 2, -w / 2 + e, w / 2 - e, w / 2], pos: number[] = [], nor: number[] = [], uv: number[] = [], alpha: number[] = []
  for (const v of [0, 1]) xs.forEach((q, i) => { pos.push(x + q, y + v * h, 0.012); nor.push(0, 0, 1); uv.push(u + k * (q / w + 0.5), v ? v1 : v0); alpha.push(i % 3 ? a : 0) })
  m.mesh('stain', pos, nor, [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6], { uv, tint: o.tint ?? '#2a231b', alpha })
}

/** What is left of a pane in its frame: splinters that run together at their feet, clear, with bright broken edges. */
function shards(m: Mason, w: number, h: number, y0: number, r: Rng, count: number) {
  const own = m.cast; m.cast = false
  for (let i = 0; i < count; i++) {
    const edge = r.pick([0, 0, 1, 2, 3, 2, 3]), L = edge < 2 ? w : h, D = edge < 2 ? h : w, a = r.range(0.1, 0.3) * Math.min(1, L), c = r.range(-L / 2 + a / 2, L / 2 - a / 2), l = Math.min(D * 0.55, a * r.range(0.7, 2.2)), lean = r.range(-0.5, 0.5) * a
    const p: P2[] = [[c - a / 2, 0], [c + a / 2, 0], [c + a * 0.3 + lean * 0.35, l * r.range(0.25, 0.5)], [c + a * 0.09 + lean * 0.9, l * r.range(0.72, 0.86)], [c + lean, l], [c - a * 0.12 + lean * 0.75, l * r.range(0.55, 0.7)], [c - a * 0.38 + lean * 0.2, l * r.range(0.15, 0.32)]]
    const turned = p.map(([u, v]): P2 => (edge === 0 ? [u, y0 + v] : edge === 1 ? [-u, y0 + h - v] : edge === 2 ? [-w / 2 + v, y0 + h / 2 - u] : [w / 2 - v, y0 + h / 2 + u]))
    m.plate('glass', turned, { depth: 0.005, back: false, edge: 'plastic', edgeTint: '#a9c4b8' })
  }
  m.cast = own
}
/** Frame with what the blast left of the glass, for windows you can look and shoot through. */
export function frame(m: Mason, w: number, h: number, r: Rng, o: { tint?: ColorLike; metal?: boolean } = {}) {
  const name: Skin = o.metal ? 'metal-painted' : 'wood-painted', tint = o.tint ?? (o.metal ? '#77736c' : '#b1aa9c'), f = 0.055, D = 0.06
  m.fine(() => {
    for (const x of [-w / 2 + f / 2, w / 2 - f / 2]) m.box(name, [f, h, D], { at: [x, h / 2, 0], tint, tone: r.range(0.8, 1) })
    for (const y of [f / 2, h - f / 2]) m.box(name, [w - f * 2, f, D], { at: [0, y, 0], tint, tone: r.range(0.8, 1) })
    if (r.chance(0.7)) m.box(name, [f * 0.8, h - f * 2, D * 0.8], { at: [0, h / 2, 0], tint, tone: 0.9, rot: [0, 0, r.range(-0.012, 0.012)] })
    if (r.chance(0.6)) m.box(name, [w - f * 2, f * 0.7, D * 0.8], { at: [0, h * 0.62, 0], tint, tone: 0.9 })
    shards(m, w - f * 2, h - f * 2, f, r, 7)
  }, true)
}

/** A leaf of a louvre shutter, hinged at x = 0 and reaching along +X. */
const shutter = (m: Mason, w: number, h: number, left: boolean, tint: ColorLike) => { m.box('wood-painted', [w, h, 0.035], { at: [w / 2, h / 2, 0], tint, bevel: 0 }); const uv = cellUv(5, false, left ? [0.05, 0.03, 0.49, 0.97] : [0.51, 0.03, 0.95, 0.97]); m.quad('windows', [0, 0, 0.0185], [w, 0, 0.0185], [w, h, 0.0185], [0, h, 0.0185], { uv, tint }); m.quad('windows', [w, 0, -0.0185], [0, 0, -0.0185], [0, h, -0.0185], [w, h, -0.0185], { uv, tint }) }

function windowUnit(m: Mason, o: Opening, s: WallSpec, look: { sill: ColorLike; surround: boolean; shutterTint: ColorLike; metal: boolean }, open: boolean, r: Rng) {
  const deep = open ? s.thick : Math.min(0.2, s.thick - 0.06), home = m.home(o.x, o.y, 0.42), light = (cell: number, i: number, flip: boolean) => lit(cellUv(home && (!CURTAIN.has(cell) || (i && cell === 7)) ? (i ? 2 : 7) : cell, flip), home)
  reveal(m, o, deep, s.skin, s.tint)
  // Frames and glass count as small parts: the bounce light would take them for a wall.
  if (open) m.fine(() => m.group({ at: [o.x, o.y, -s.thick * 0.55] }, () => frame(m, o.w, o.h, r, { metal: look.metal })), true)
  else if (o.w > o.h * 0.95) { const n = Math.max(2, Math.round(o.w / (o.h * 0.68))), w = o.w / n; for (let i = 0; i < n; i++) { const x = o.x - o.w / 2 + i * w; m.quad('windows', [x, o.y, -deep], [x + w, o.y, -deep], [x + w, o.y + o.h, -deep], [x, o.y + o.h, -deep], { uv: light(i && r.chance(0.3) ? r.pick(m.kept ? [0, 1, 4] : [1, 3, 4]) : o.cell, i, i % 2 === 1), tone: 0.86 }) } } else m.quad('windows', [o.x - o.w / 2, o.y, -deep], [o.x + o.w / 2, o.y, -deep], [o.x + o.w / 2, o.y + o.h, -deep], [o.x - o.w / 2, o.y + o.h, -deep], { uv: light(o.cell, 0, r.chance(0.5)), tint: m.kept ? undefined : DOOR[o.cell], tone: 0.9 })
  m.box('concrete', [o.w + 0.2, 0.055, 0.17], { at: [o.x + r.range(-0.02, 0.02), o.y - 0.03, 0.03], rot: [0.05, 0, r.range(-0.008, 0.008)], tint: look.sill, bevel: 0.008 })
  if (look.surround) { const q = 0.13, z = 0.018; for (const k of [-1, 1]) m.box(s.skin, [q, o.h + q, 0.045], { at: [o.x + k * (o.w / 2 + q / 2), o.y + (o.h + q) / 2, z], tint: look.sill, tone: 0.98, bevel: 0 }); m.box(s.skin, [o.w, q, 0.045], { at: [o.x, o.y + o.h + q / 2, z], tint: look.sill, bevel: 0 }); m.box(s.skin, [o.w + q * 2 + 0.1, 0.06, 0.1], { at: [o.x, o.y + o.h + q + 0.03, 0.045], tint: look.sill, bevel: 0 }) }
  if (r.chance(0.75)) stain(m, o.x, o.y - r.range(0.7, 1.15) - 0.05, o.w * r.range(0.8, 1.25), 1.1, r, { alpha: r.range(0.35, 0.8) })
  if (o.burnt) { stain(m, o.x, o.y + o.h - 0.05, o.w * 1.7, r.range(1.1, 1.6), r, { up: true, tint: '#0b0a09', alpha: 1 }); stain(m, o.x, o.y + o.h - 0.05, o.w * 1.25, 1, r, { up: true, tint: '#060505', alpha: 1 }) }
  if (o.shutter && !o.burnt) for (const k of [-1, 1] as const) {
    if (r.chance(0.18)) continue
    // One in five stands open into the way, but only over the heads: down here people walk along the wall, and nobody goes through a board.
    const wide = r.chance(0.2), a = wide ? r.range(0.5, 1.6) : r.range(2.75, 3.05), swing = wide && o.y < 2.1 ? 2.75 + (a - 0.5) * 0.27 : a, lost = r.chance(0.12)
    m.group({ at: [o.x + k * (o.w / 2 - 0.01), o.y, 0.03], rot: [0, k < 0 ? -swing : Math.PI + swing, lost ? k * 0.13 : r.range(-0.012, 0.012)] }, () => shutter(m, o.w / 2, o.h, k < 0, look.shutterTint))
  }
}

/** Shop window: metal bars, a pane or what is left of it, and behind closed ones a shallow room with goods on shelves. */
function display(m: Mason, o: Opening, top: number, open: boolean, kept: boolean, r: Rng) {
  const z = -0.1, D = 0.85, n = Math.max(2, Math.round(o.w / 1.15)), tint = r.pick(['#4f5552', '#6a655c', '#575047', '#4a5157']), x0 = o.x - o.w / 2, door = kept || !open ? r.int(0, n - 1) : -1, base = 0.42, bar = (x: number, y: number, w: number, h: number) => m.box('metal-painted', [w, h, 0.07], { at: [x, y, z], tint, bevel: 0.006 })
  // The frame counts as a small part: rooms are walked into through it.
  m.fine(() => {
    bar(o.x, top - 0.03, o.w, 0.06); for (const k of [-1, 1]) bar(o.x + k * (o.w / 2 - 0.03), top / 2, 0.06, top)
    if (open) { m.group({ at: [o.x, 0, z] }, () => shards(m, o.w - 0.12, top - 0.08, 0.02, r, Math.round(o.w * 3))); return }
    for (let i = 1; i < n; i++) bar(x0 + (i / n) * o.w, top / 2, 0.045, top)
  }, true)
  if (open) return
  for (let i = 0; i < n; i++) {
    const a = x0 + (i / n) * o.w, w = o.w / n, x = a + w / 2, low = i === door ? 0.12 : base
    m.box('metal-painted', [w - 0.05, low, 0.05], { at: [x, low / 2, z], tint, tone: 0.9, bevel: 0.006 }); if (i === door) { bar(x, 1.02, w - 0.05, 0.05); m.box('metal-bare', [0.03, 0.34, 0.05], { at: [a + w * 0.82, 1.05, z + 0.06], bevel: 0.006 }) }
    if (kept || r.chance(0.45)) m.quad('glass', [a + 0.02, low, z], [a + w - 0.02, low, z], [a + w - 0.02, top - 0.05, z], [a + 0.02, top - 0.05, z]); else m.group({ at: [x, 0, z] }, () => shards(m, w - 0.05, top - low - 0.05, low, r, 6))
  }
  // The room behind: dark toward the back, with a light in it in the evening where people live.
  const back = z - D, light = m.home(o.x, 9, 0.8) && 2, wall = r.pick(['#a39a86', '#8f9a94', '#a08f7c'])
  if (light) for (let i = 0; i < n; i++) thing(m, 3, 2, o.w / n, top + 0.3, [x0 + ((i + 0.5) / n) * o.w, 0, back], { tint: '#d8c4a6', tone: 0.7, lamp: true }); else m.quad('plaster', [x0, 0, back], [x0 + o.w, 0, back], [x0 + o.w, top + 0.3, back], [x0, top + 0.3, back], { tint: wall, tone: 0.42 })
  for (const k of [0, 1]) { const x = x0 + k * o.w; m.quad('plaster', ...(k ? [[x, 0, back], [x, 0, z], [x, top + 0.3, z], [x, top + 0.3, back]] : [[x, 0, z], [x, 0, back], [x, top + 0.3, back], [x, top + 0.3, z]]) as [Vec3, Vec3, Vec3, Vec3], { tint: wall, tones: k ? [0.35, 0.6, 0.6, 0.35] : [0.6, 0.35, 0.35, 0.6] }) }
  m.quad('planks', [x0, 0.03, z], [x0 + o.w, 0.03, z], [x0 + o.w, 0.03, back], [x0, 0.03, back], { tint: '#6f6252', tones: [0.8, 0.8, 0.4, 0.4] })
  m.quad('plaster', [x0, top, back], [x0 + o.w, top, back], [x0 + o.w, top, z], [x0, top, z], { tint: '#99958a', tones: [0.25, 0.25, 0.5, 0.5] })
  for (let i = 0; i < n; i++) {
    if (i === door) continue
    const a = x0 + (i / n) * o.w, w = o.w / n, x = a + w / 2, cells: [number, number][] = [[2, 1], [3, 1], [3, 1], [0, 1]], pick = r.pick(cells), glow = light && r.chance(0.8)
    m.box('planks', [w - 0.04, 0.03, 0.4], { at: [x, base + 0.02, z - 0.28], tint: '#7d6c58', tone: 0.9, bevel: 0 }); m.box('planks', [w - 0.04, 0.02, 0.24], { at: [x, base + 0.72, back + 0.14], tint: '#7d6c58', tone: 0.7, bevel: 0 }); m.box('planks', [w - 0.04, 0.02, 0.24], { at: [x, base + 1.22, back + 0.14], tint: '#7d6c58', tone: 0.6, bevel: 0 })
    const row = (y: number, h: number, d: number, tone: number) => { const k = Math.max(1, Math.round((w - 0.06) / (h * 1.1))), q = (w - 0.06) / k; for (let j = 0; j < k; j++) if (kept || r.chance(0.55)) { const c = r.chance(0.6) ? pick : r.pick(cells); thing(m, c[0], c[1], q, h, [a + 0.03 + (j + 0.5) * q, y, d], { part: [0.04, 0.06, 0.96, 0.85], tone, lamp: !!glow }) } }
    row(base + 0.735, 0.4, back + 0.2, glow ? 1 : 0.62); row(base + 1.235, 0.4, back + 0.2, glow ? 0.95 : 0.5)
    m.fine(() => { for (let j = r.int(1, 3); j > 0; j--) { const h = r.range(0.14, 0.34), b = r.range(0.14, 0.28); m.box('canvas', [b, h, b * 0.8], { at: [x + r.range(-0.3, 0.3) * w, base + 0.035 + h / 2, z - 0.26], rot: [0, r.range(-0.5, 0.5), 0], tint: r.pick(['#8a7555', '#6d7a80', '#8f5f4a', '#a39a83', '#5f6b5a']), bevel: 0.005 }) } })
  }
  if (light) for (let i = 0; i < n; i++) { const x = x0 + ((i + 0.5) / n) * o.w; m.box('metal-painted', [0.14, 0.05, 0.14], { at: [x, top - 0.03, z - 0.42], tint: '#55524b', bevel: 0 }); m.group({ at: [x, top - 0.057, z - 0.42], rot: [Math.PI / 2, 0, 0] }, () => thing(m, 1, 3, 0.11, 0.11, [0, -0.055, 0], { part: [0.2, 0.4, 0.3, 0.5], tone: 3, lamp: true })) }
}

/** hang: the side an open door hangs on, -1 or 1, or 0 where it was taken off. */
function doorUnit(m: Mason, o: Opening, s: WallSpec, open: boolean, r: Rng, paint: ColorLike, hang = -1) {
  const deep = open ? s.thick : 0.2, x0 = o.x - o.w / 2, x1 = o.x + o.w / 2, y1 = o.y + o.h
  reveal(m, o, deep, s.skin, s.tint)
  if (o.kind === 'roller' || o.kind === 'shop') {
    const box = 0.32
    m.box('metal-painted', [o.w + 0.1, box, 0.3], { at: [o.x, y1 - box / 2 + 0.06, -0.08], tint: '#7d776d', bevel: 0.015 })
    const down = open ? r.range(0, 0.18) : r.pick([1, 1, 0.94, 0.8]), h = (o.h - box) * down, n = Math.max(1, Math.round(o.w / 1.2))
    if (o.kind === 'roller') if (h > 0.05) for (let i = 0; i < n; i++) { const a = x0 + (i / n) * o.w, b = x0 + ((i + 1) / n) * o.w, y = y1 - box - h, tilt = down < 1 ? r.range(-0.02, 0.02) : 0; const shown = 2; m.quad('doors', [a, y + tilt, -0.14], [b, y + tilt, -0.14], [b, y1 - box + 0.02, -0.14], [a, y1 - box + 0.02, -0.14], { uv: cellUv(shown, i % 2 === 1, [0.07, 0.02, 0.93, 0.02 + 0.9 * down]), tint: paint, tone: 0.85 }) }
    // The part that still hangs down in an open gate is seen from inside too, and stops a shot.
    if (open) { m.hit({ size: [o.w, box, 0.28], at: [o.x, y1 - box + 0.06, -0.08], tag: 'metal' }); if (o.kind === 'roller' && h > 0.05) { m.quad('doors', [x1, y1 - box - h, -0.16], [x0, y1 - box - h, -0.16], [x0, y1 - box + 0.02, -0.16], [x1, y1 - box + 0.02, -0.16], { uv: cellUv(2, false, [0.07, 0.02, 0.93, 0.02 + 0.9 * down]), tint: paint, tone: 0.6 }); m.hit({ size: [o.w, h, 0.06], at: [o.x, y1 - box - h + 0.06, -0.15], tag: 'metal' }) } }
    if (!open && o.kind === 'roller') m.quad('concrete', [x0, 0, -deep], [x1, 0, -deep], [x1, y1, -deep], [x0, y1, -deep], { tone: 0.08 })
    if (o.kind === 'shop') display(m, o, y1 - box, open, m.kept, r)
  } else if (o.kind === 'gate') {
    // Open wings hang behind the wall and lie nearly flat against it.
    const n = 2, W = o.w / n, h = o.h - 0.06
    for (let i = 0; i < n; i++) {
      const a = x0 + i * W, b = a + W
      if (open) m.group({ at: [i ? x1 : x0, 0, -s.thick - 0.05], rot: [0, i ? 0.16 + r.range(0, 0.5) * 0.4 : Math.PI - 0.22, 0] }, () => {
        m.box('metal-painted', [W, h, 0.05], { at: [W / 2, h / 2 + 0.03, 0], tint: '#7d6a5a' })
        for (const z of [0.028, -0.028]) m.quad('doors', z > 0 ? [0, 0.03, z] : [W, 0.03, z], z > 0 ? [W, 0.03, z] : [0, 0.03, z], z > 0 ? [W, h + 0.03, z] : [0, h + 0.03, z], z > 0 ? [0, h + 0.03, z] : [W, h + 0.03, z], { uv: cellUv(o.cell), tint: m.kept ? '#a9a59b' : undefined, tone: 0.9 })
        m.hit({ size: [W, h, 0.08], at: [W / 2, 0.03, 0], tag: 'metal' })
      }); else m.quad('doors', [a, 0, -0.12], [b, 0, -0.12], [b, y1, -0.12], [a, y1, -0.12], { uv: cellUv(o.cell, i === 1), tint: m.kept ? '#a9a59b' : undefined, tone: 0.9 })
    }
  } else if (o.kind === 'door') {
    if (!open) m.quad('doors', [x0, o.y, -deep], [x1, o.y, -deep], [x1, y1, -deep], [x0, y1, -deep], { uv: cellUv(o.cell, r.chance(0.5)), tone: 0.9 })
    else {
      for (const k of [-1, 1]) m.box('wood-painted', [0.06, o.h, 0.12], { at: [o.x + k * (o.w / 2 - 0.03), o.y + o.h / 2, -s.thick * 0.6], tint: '#7b6a58' })
      m.box('wood-painted', [o.w, 0.06, 0.12], { at: [o.x, y1 - 0.03, -s.thick * 0.6], tint: '#7b6a58' })
      // Open all the way: at least 1.2 m stay free beside it.
      const there = r.chance(0.7), wide = there ? 1.45 + r.range(0, 0.35) : 0, tilt = there ? r.range(-0.03, 0.01) : 0
      if (there && hang) m.group({ at: [o.x + hang * (o.w / 2 - 0.05), 0.02, -s.thick], rot: [0, hang < 0 ? wide : Math.PI - wide, tilt] }, () => { m.hit({ size: [0.95, o.h - 0.1, 0.07], at: [0.48, 0.05, 0], tag: 'wood' }); m.box('wood-painted', [0.95, o.h - 0.1, 0.045], { at: [0.48, o.h / 2, 0], tint: '#6d5b4b' }); m.quad('doors', [0.005, 0.05, 0.024], [0.955, 0.05, 0.024], [0.955, o.h - 0.05, 0.024], [0.005, o.h - 0.05, 0.024], { uv: cellUv(o.cell), tone: 0.6 }); m.quad('doors', [0.955, 0.05, -0.024], [0.005, 0.05, -0.024], [0.005, o.h - 0.05, -0.024], [0.955, o.h - 0.05, -0.024], { uv: cellUv(o.cell), tone: 0.6 }) })
    }
    m.box('concrete', [o.w + 0.5, 0.1, 0.45], { at: [o.x, 0.05, 0.2], tint: '#8c867b', bevel: 0.015 })
    if (open) m.hit({ size: [o.w + 0.5, 0.1, 0.45], at: [o.x, 0, 0.2], tag: 'concrete' })
  }
}

function balcony(m: Mason, x: number, y: number, w: number, solid: boolean, tint: ColorLike, r: Rng) {
  const d = 1.05, h = 1.02
  m.box('concrete', [w, 0.14, d], { at: [x, y - 0.07, d / 2 - 0.05], tint: '#8f897e', bevel: 0.012 })
  for (const k of [-1, 1]) m.box('concrete', [0.12, 0.2, d * 0.75], { at: [x + k * (w / 2 - 0.3), y - 0.22, d * 0.36], tint: '#867f74', bevel: 0 })
  m.group({ at: [x, y - 0.14, d - 0.05] }, () => stain(m, 0, -0.02, w, 0.16, r, { alpha: 0.9 }))
  if (solid) {
    m.box('concrete', [w, h * 0.86, 0.07], { at: [x, y + h * 0.43, d - 0.09], tint, tone: 0.94, bevel: 0.01 })
    for (const k of [-1, 1]) m.box('concrete', [0.07, h * 0.86, d - 0.1], { at: [x + k * (w / 2 - 0.035), y + h * 0.43, d / 2 - 0.05], tint, tone: 0.9, bevel: 0 })
    m.tube('metal-painted', [[x - w / 2, y + h, d - 0.09], [x + w / 2, y + h, d - 0.09]], 0.022, { tint: IRON, seg: 5 })
    m.group({ at: [x, y + h * 0.1, d - 0.05] }, () => stain(m, 0, 0, w, h * 0.76, r, { alpha: 0.65 }))
  } else {
    for (const yy of [h, 0.1]) { m.box('metal-painted', [w, 0.035, 0.035], { at: [x, y + yy, d - 0.09], tint: IRON, bevel: 0 }); for (const k of [-1, 1]) m.box('metal-painted', [0.035, 0.035, d - 0.05], { at: [x + k * (w / 2 - 0.02), y + yy, d / 2 - 0.05], tint: IRON, bevel: 0 }) }
    m.fine(() => {
      const n = Math.round(w / 0.12), bar = (px: number, pz: number) => { if (!r.chance(0.05)) m.box('metal-painted', [0.014, h - 0.1, 0.014], { at: [px, y + h / 2 + 0.05, pz], tint: IRON, rot: [0, 0, r.chance(0.08) ? r.range(-0.12, 0.12) : 0], bevel: 0 }) }
      for (let i = 0; i <= n; i++) bar(x - w / 2 + (i / n) * w, d - 0.09)
      for (const k of [-1, 1]) for (let i = 1; i < 8; i++) bar(x + k * (w / 2 - 0.02), (i / 8) * (d - 0.09))
    }, true)
  }
}

// ---- Things on walls and roofs ----------------------------------------------

export const airCon = (m: Mason, at: Vec3, r: Rng, onWall = true) => m.group({ at }, () => {
  m.box('metal-painted', [0.82, 0.56, 0.3], { at: [0, 0, 0.21], tint: '#b0aa9b', tone: r.range(0.75, 1), bevel: 0.02 })
  m.fine(() => {
    m.lathe('metal-painted', [[0.225, 0], [0.225, 0.012], [0.2, 0.012], [0.2, -0.05], [0, -0.05]], { at: [-0.13, 0, 0.36], rot: [Math.PI / 2, 0, 0], tint: '#57534c', seg: 18 })
    for (let i = 0; i < 5; i++) m.box('metal-painted', [0.44, 0.008, 0.008], { at: [-0.13, 0, 0.375], rot: [0, 0, (i / 5) * Math.PI], tint: '#8a857a', bevel: 0 })
    if (!onWall) { for (const k of [-0.3, 0.3]) m.box('metal-rusted', [0.06, 0.06, 0.4], { at: [k, -0.31, 0.2], bevel: 0 }); return }
    for (const k of [-0.3, 0.3]) { m.box('metal-rusted', [0.035, 0.035, 0.42], { at: [k, -0.3, 0.2], bevel: 0 }); m.box('metal-rusted', [0.03, 0.03, 0.5], { at: [k, -0.46, 0.17], rot: [-0.9, 0, 0], bevel: 0 }) }
    m.tube('rubber', [[0.36, -0.15, 0.2], [0.47, -0.32, 0.12], [0.44, -0.8, 0.04], [0.46, -1.3, 0.03]], 0.018, { tint: '#8d887c', seg: 5 })
  })
  if (onWall) stain(m, 0.05, -1.5, 0.7, 1.2, r, { tint: '#3c2a1a', alpha: 0.7 })
})
const dish = (m: Mason, at: Vec3, turn: number) => m.fine(() => m.group({ at, rot: [0, turn, 0] }, () => { m.tube('metal-painted', [[0, 0, 0], [0, 0.35, 0.05], [0, 0.42, 0.25]], 0.02, { tint: '#77726a', seg: 5 }); m.group({ at: [0, 0.45, 0.28], rot: [1.05, 0, 0] }, () => { m.lathe('metal-painted', [[0, 0], [0.2, 0.025], [0.36, 0.085], [0.42, 0.125]], { tint: '#a39f95', seg: 18 }); m.lathe('metal-painted', [[0.42, 0.125], [0.36, 0.08], [0.2, 0.02], [0, -0.005]], { tint: '#8a867c', seg: 18 }); m.tube('metal-painted', [[0, 0.02, -0.38], [0, 0.42, 0]], 0.012, { tint: '#6d6962', seg: 4 }) }) }), true)
/** Sagging line between two points. */
export function cable(m: Mason, a: Vec3, b: Vec3, sag: number, radius = 0.011, n = 9) { const p: Vec3[] = []; for (let i = 0; i <= n; i++) { const t = i / n; p.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]) } return m.tube('cable', p, radius, { seg: 3, tint: '#26231f' }) }
export function waterTank(m: Mason, at: Vec3, r: Rng) {
  m.group({ at, rot: [0, r.range(0, 3), 0] }, () => {
    for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) m.box('metal-rusted', [0.06, 0.8, 0.06], { at: [x, 0.4, z], bevel: 0 })
    m.box('metal-rusted', [1.25, 0.06, 1.25], { at: [0, 0.82, 0], bevel: 0 })
    m.hit({ kind: 'cylinder', radius: 0.63, height: 1.52, at: [0, 0.79, 0], tag: 'metal' })
    m.lathe('galvanised', [[0, 0], [0.62, 0], [0.62, 0.42], [0.635, 0.44], [0.62, 0.46], [0.62, 0.88], [0.635, 0.9], [0.62, 0.92], [0.62, 1.3], [0.2, 1.46], [0.2, 1.5], [0, 1.5]], { at: [0, 0.85, 0], tint: '#a8a49a', seg: 20 })
    m.fine(() => m.tube('metal-rusted', [[0.4, 0.95, 0.5], [0.55, 0.6, 0.62], [0.55, 0, 0.62]], 0.025, { seg: 6 }))
  })
}

function roofClutter(m: Mason, w: number, d: number, y: number, style: BuildingStyle, r: Rng, clear: (x: number, z: number) => boolean) {
  const spot = (pad: number): Vec3 | null => { for (let i = 0; i < 8; i++) { const x = r.range(-w / 2 + pad, w / 2 - pad), z = r.range(-d / 2 + pad, d / 2 - pad); if (clear(x, z)) return [x, y, z] } return null }
  const p = spot(2)
  if (p && w > 8) { const s: Vec3 = [2.4, 2.35, 2.8]; m.hit({ size: [s[0], s[1] + 0.12, s[2]], at: p, tag: 'concrete' }); m.box('concrete', s, { at: [p[0], y + s[1] / 2, p[2]], tint: '#9c9588' }); m.box('concrete', [s[0] + 0.3, 0.14, s[2] + 0.3], { at: [p[0], y + s[1] + 0.05, p[2]], tint: '#88837a' }); m.quad('doors', [p[0] - 0.45, y, p[2] + s[2] / 2 + 0.01], [p[0] + 0.45, y, p[2] + s[2] / 2 + 0.01], [p[0] + 0.45, y + 2, p[2] + s[2] / 2 + 0.01], [p[0] - 0.45, y + 2, p[2] + s[2] / 2 + 0.01], { uv: cellUv(0) }) }
  for (let i = 0; i < (style === 'oldtown' ? 2 : 1); i++) { const q = r.chance(0.75) && spot(1.2); if (q) waterTank(m, q, r) }
  for (let i = 0; i < 3; i++) { const q = spot(0.8); if (q) m.group({ at: [q[0], y + 0.34, q[2]], rot: [0, r.int(0, 3) * 1.57, 0] }, () => { airCon(m, [0, 0, 0], r, false); m.hit({ size: [0.82, 0.62, 0.32], at: [0, -0.34, 0.21], tag: 'metal' }) }) }
  for (let i = 0; i < 2; i++) { const q = spot(0.6); if (q) dish(m, q, r.range(-0.6, 0.6)) }
  m.fine(() => {
    for (let i = 0; i < 3; i++) { const q = spot(0.7), h = r.range(1.8, 3.4); if (!q) continue; m.tube('metal-painted', [q, [q[0] + r.range(-0.06, 0.06), y + h, q[2]]], 0.014, { tint: IRON, seg: 4 }); for (let k = 0; k < 5; k++) m.box('metal-painted', [r.range(0.5, 1.1), 0.012, 0.012], { at: [q[0], y + h - 0.1 - k * 0.16, q[2]], rot: [0, 0.4, 0], tint: IRON, bevel: 0 }) }
    for (let i = 0; i < 2; i++) { const q = spot(0.5); if (q) m.lathe('galvanised', [[0.09, 0], [0.09, 0.7], [0.17, 0.72], [0.02, 0.86]], { at: q, seg: 10, tint: '#908b81' }) }
  }, true)
  dust(m, r.range(-w / 4, w / 4), r.range(-d / 4, d / 4), w * 0.3, d * 0.3, { y, alpha: 0.5, seed: r.int(1, 99) })
}

/** Two slopes with their ridge along X, laid in overlapping rows, with rafters under a hole. */
function pitchedRoof(m: Mason, w: number, d: number, y: number, rise: number, s: { skin: Skin; tint: ColorLike; wall: Skin; wallTint: ColorLike; damage: number }, r: Rng) {
  const over = 0.4, W = w + over * 1.2, run = d / 2 + over, a = Math.atan2(rise, d / 2), L = run / Math.cos(a), rows = Math.max(4, Math.round(L / 0.42)), low = y - Math.tan(a) * over
  const hole = s.damage > 0.45 ? { side: r.chance(0.7) ? 1 : -1, x: r.range(-w * 0.25, w * 0.25), row: Math.floor(rows * r.range(0.35, 0.6)), rx: r.range(0.9, 1.7) } : null
  for (const k of [1, -1]) m.group({ rot: [0, k > 0 ? 0 : Math.PI, 0] }, () => {
    for (let i = 0; i < rows; i++) {
      const t0 = i / rows, t1 = (i + 1.12) / rows, p = (t: number, up: number): [number, number] => [low + Math.tan(a) * run * t + up, run * (1 - t)], [ya, za] = p(t0, 0.075), [yb, zb] = p(Math.min(1, t1), 0.045)
      const span = hole && hole.side === k && Math.abs(i - hole.row) < 3 ? hole.rx * Math.sqrt(1 - (Math.abs(i - hole.row) / 3) ** 2) + r.range(-0.2, 0.2) : 0
      for (const [x0, x1] of span > 0 ? [[-W / 2, hole!.x - span], [hole!.x + span, W / 2]] : [[-W / 2, W / 2]]) {
        const sag = r.range(-0.012, 0.012), n = Math.max(1, Math.round((x1! - x0!) / 2.5))
        for (let q = 0; q < n; q++) { const u0 = x0! + ((x1! - x0!) * q) / n, u1 = x0! + ((x1! - x0!) * (q + 1)) / n; m.quad(s.skin, [u0, ya + sag, za], [u1, ya + sag, za], [u1, yb, zb], [u0, yb, zb], { tint: s.tint, tone: r.range(0.82, 1.02) }); m.quad(s.skin, [u0, ya - 0.05, za], [u1, ya - 0.05, za], [u1, ya + sag, za], [u0, ya + sag, za], { tint: s.tint, tone: 0.55 }) }
      }
    }
    // The rows are small pieces and end far away. One plate below them stays, so nobody looks into the house from the air.
    for (const [x0, x1] of hole && hole.side === k ? [[-W / 2, hole.x - hole.rx - 0.3], [hole.x + hole.rx + 0.3, W / 2]] : [[-W / 2, W / 2]]) if (x1! - x0! > 0.5) m.quad(s.skin, [x0!, low + 0.015, run], [x1!, low + 0.015, run], [x1!, y + rise + 0.015, 0], [x0!, y + rise + 0.015, 0], { tint: s.tint, tone: 0.88 })
    const under = -0.02
    m.quad('planks', [W / 2, low + under, run], [-W / 2, low + under, run], [-W / 2, y + rise + under, 0], [W / 2, y + rise + under, 0], { tint: '#6e6254', tone: hole && hole.side === k ? 0.25 : 0.5 })
    for (const e of [-1, 1]) m.quad('planks', e > 0 ? [W / 2, low - 0.1, run] : [-W / 2, low - 0.1, run], e > 0 ? [W / 2, low + 0.07, run] : [-W / 2, low + 0.07, run], e > 0 ? [W / 2, y + rise + 0.07, 0] : [-W / 2, y + rise + 0.07, 0], e > 0 ? [W / 2, y + rise - 0.1, 0] : [-W / 2, y + rise - 0.1, 0], { tint: '#7a6e60', tone: 0.8 })
    m.box('galvanised', [W, 0.11, 0.12], { at: [0, low - 0.02, run + 0.05], tint: '#837d72' })
    if (hole && hole.side === k && s.skin !== 'corrugated') m.fine(() => { const mid = run * (1 - hole.row / rows), my = low + Math.tan(a) * run * (hole.row / rows); for (let i = -2; i <= 2; i++) m.box('planks', [0.07, 0.13, 2.8], { at: [hole.x + i * 0.62, my - 0.02, mid], rot: [a, r.range(-0.03, 0.03), 0], tint: '#5f5344' }) }, true)
  })
  m.fine(() => { const n = Math.round(W / 0.42); for (let i = 0; i < n; i++) if (!r.chance(0.05)) m.tube(s.skin, [[-W / 2 + (i / n) * W, y + rise + 0.03, 0], [-W / 2 + ((i + 1.1) / n) * W, y + rise + 0.045, 0]], 0.1, { seg: 7, tint: s.tint, tone: r.range(0.75, 1) }) }, true)
  for (const k of [1, -1]) m.group({ at: [k * w / 2, y, 0], rot: [0, k * Math.PI / 2, 0] }, () => m.plate(s.wall, [[-d / 2, 0], [d / 2, 0], [0, rise]], { tint: s.wallTint, depth: 0.2 }))
}

// ---- The whole house --------------------------------------------------------

/** Walls and windows where nothing was fought over. */
const PAINTED: ColorLike[] = ['#b9b2a2', '#a9b0ac', '#c2b08c', '#b08f78', '#a5a7a4', '#c4bba6', '#9aa7ad', '#b7a184'], HOMES = [0, 1, 1, 2, 3, 0, 4, 1, 3, 6, 0, 7]

/** Some old houses lost their plaster or never had any. By seed, so that a street has all of them. */
const BARE: Partial<Record<number, { skin: Skin; walls: string[] }>> = {
  1: { skin: 'plaster-stone', walls: ['#a29c8f', '#a39478', '#9ba29b'] },
  3: { skin: 'brick', walls: ['#806653', '#776050', '#87705d'] },
  5: { skin: 'stone-wall', walls: ['#807969', '#8a8270'] },
}

export function building(ctx: Ctx, o: BuildingOptions = {}): House {
  const style = o.style ?? 'oldtown', damage = o.damage ?? 0.35, kept = damage < 0.2, seed = o.seed ?? 1, S = kept ? { ...STYLES[style], ...(style === 'block' && seed % 5 > 1 ? { skin: 'plaster' as const, walls: PAINTED } : {}), ...(style === 'oldtown' && seed % 6 > 1 ? BARE[seed % 6] : undefined), cells: HOMES } : { ...STYLES[style], ...(style === 'oldtown' ? BARE[seed % 6] : undefined) }, r = new Rng(seed * 6151 + 29), m = new Mason(seed), [w, d] = o.size ?? S.size, floors = o.floors ?? r.int(S.floors[0], S.floors[1]), enter = Math.min(o.enter ?? 0, floors, 2)
  const at = o.at ?? [0, 0, 0], turn = o.turn ?? 0, own = r.pick(S.walls), tint = o.tint ?? own, roofKind = o.roof ?? S.roof, tall = style === 'warehouse' ? 5.2 / floors : style === 'garage' ? 3.6 : STOREY, H = floors * tall, parapet = roofKind === 'flat' ? (style === 'checkpoint' ? 0.15 : r.range(0.55, 1)) : 0, top = H + parapet
  m.kept = kept
  if (style === 'office') return tower(ctx, o, m, r, { w, d, floors, tint, at, turn, damage, seed })
  const hall = style === 'warehouse', open: [number, number][] = [], corner = o.collapse && floors > 1 ? { side: o.collapse === 'right' ? 1 as const : -1 as const, w: w * r.range(0.38, 0.48), d: d * r.range(0.45, 0.6), y: tall * (floors > 3 ? 2 : 1) } : null
  if (enter) open.push([0, hall ? H : enter * tall - 0.001])
  if (corner) open.push([Math.max(corner.y, enter * tall), top])
  const sills = style === 'oldtown' || style === 'farm' ? S.trim : '#8f8a80', shutterTint = r.pick(['#d8d4c8', '#b4b9b0', '#c9b79f', '#9fb0b4']), rollerTint = r.pick(['#ffffff', '#9fb4b6', '#8ea39c', '#b9b39c', '#7d8f99']), soot: Vec3[] = []
  m.paint = (x, y, z, ny) => {
    const u = x + z * 1.31, n = fbm(u * 0.23 + seed, y * 0.21, 3, seed)
    let k = 1 + n * 0.3, brown = 0.5 * Math.exp(-Math.max(0, y) * 1.25) * (0.75 + 0.5 * noise(u * 0.9, y * 2, seed)) + clamp(-n) * 0.25
    if (ny > 0.7) { brown = 0.12; k *= 0.96 }
    if (y > H - 0.4 && y < top + 0.1) k *= 0.88
    for (const s of soot) { const dy = y - s[1]; if (dy > -1.6) { const q = Math.hypot(Math.hypot(x - s[0], z - s[2]), dy > 0 ? dy * 0.42 : dy); k *= 1 - 0.8 * clamp(1.25 - q / 1.5) } }
    return [k * (1 - brown * 0.62), k * (1 - brown * 0.72), k * (1 - brown * 0.86)]
  }
  const sides = [{ len: w, off: d / 2, shut: false }, { len: d, off: w / 2, shut: o.closed?.right }, { len: w, off: d / 2, shut: o.closed?.back }, { len: d, off: w / 2, shut: o.closed?.left }] as const
  const shops = o.shops ?? r.chance(S.shops), doors: Opening[] = [], interior: Interior = { w, d, thick: S.thick, storey: tall, floors: enter, seed, openings: [], corner: corner ? { x0: corner.side > 0 ? w / 2 - corner.w : -w / 2, x1: corner.side > 0 ? w / 2 : -w / 2 + corner.w, z0: d / 2 - corner.d, z1: d / 2, y: corner.y } : null, top: H, hall, ridge: roofKind === 'pitched' && !hall ? d * 0.3 : 0, plain: style === 'garage' || style === 'checkpoint' || hall, damage, open, lit: measured(ctx), shop: shops && !hall && style !== 'garage' }
  const plans: { openings: Opening[]; blasts: Blast[]; fall?: Fall }[] = []
  sides.forEach((side, i) => {
    const list: Opening[] = [], n = Math.max(1, Math.round((side.len - 0.9) / S.bay)), pitch = (side.len - 0.5) / n, bx = (k: number) => (k - (n - 1) / 2) * pitch, front = i === 0
    // The heap under a fallen corner must not lie in the doorway.
    const clear = Array.from({ length: n }, (_, k) => k).filter((k) => !corner || bx(k) * corner.side < -1), doorAt = front ? (style === 'warehouse' ? Math.floor(n / 2) : clear.length ? r.pick(clear) : 0) : enter && i === 2 && !side.shut ? r.int(0, n - 1) : -1
    for (let f = 0; f < floors; f++) for (let k = 0; k < n; k++) {
      const x = bx(k)
      if (f === 0 && k === doorAt) {
        const wide = hall && front ? { w: Math.min(4.2, pitch * 1.15), h: 3.8, kind: 'gate' as const, cell: kept ? 2 : 6 } : style === 'garage' && front ? { w: Math.min(3, pitch - 0.4), h: 2.7, kind: 'roller' as const, cell: 2 } : { w: enter ? 1.5 : 1.05, h: enter ? 2.25 : 2.15, kind: 'door' as const, cell: r.pick(style === 'block' ? [0, 3, 3] : [0, 1, 4, 7]) }
        // The last picture of the kept doors is a shop window.
        if (kept && wide.cell === 7) wide.cell = 1
        list.push({ x, y: 0, floor: 0, ...wide }); continue
      }
      if (side.shut) continue
      if (f === 0 && front && style === 'garage') { list.push({ x, y: 0, w: Math.min(3, pitch - 0.4), h: 2.7, kind: 'roller', floor: 0, cell: 2 }); continue }
      if (f === 0 && front && shops) { list.push({ x, y: 0, w: pitch - r.range(0.45, 0.7), h: 2.55, kind: enter ? 'shop' : r.chance(kept ? 0.2 : 0.6) ? 'roller' : 'shop', floor: 0, cell: 2 }); continue }
      if (!front && !hall && r.chance(style === 'block' && i !== 2 ? 0.7 : i === 2 ? 0.25 : 0.5)) continue
      if (hall && (f === 0 || (front && Math.abs(x - bx(doorAt)) < 3.2))) continue
      if (style === 'garage' && !r.chance(0.6)) continue
      const burnt = !kept && r.chance(damage * 0.28), [ww, wh, sill] = S.win
      // In rooms the sill of a wide window is too high to climb, or path finders would send people through it.
      const lift = f < enter && !hall && ww > 1.15 ? Math.max(0, 1.17 - sill) : 0
      const window: Opening = { x: x + r.range(-0.03, 0.03), y: hall ? sill : f * tall + sill + lift, w: Math.min(ww, pitch - 0.5), h: wh - lift, kind: 'window', floor: f, cell: burnt ? 7 : !kept && r.chance(damage * 0.6) ? 1 : r.pick(S.cells), burnt, shutter: r.chance(S.shutters) }
      // The solid wall of a hall is one row of boxes: a window over the back door would close the door.
      if (!(hall && k === doorAt)) list.push(window)
    }
    let fall: Fall | undefined
    if (corner && (i === 0 || (i === 1 && corner.side > 0) || (i === 3 && corner.side < 0))) fall = i === 0 ? { side: corner.side, x: corner.side > 0 ? side.len / 2 - corner.w : -side.len / 2 + corner.w, y: corner.y } : i === 1 ? { side: -1, x: -side.len / 2 + corner.d, y: corner.y } : { side: 1, x: side.len / 2 - corner.d, y: corner.y }
    const gone = (x: number, y: number, pad: number) => !!fall && y > fall.y - pad && (fall.side > 0 ? x > fall.x - pad : x < fall.x + pad)
    const blasts: Blast[] = [], hits = (b: Blast, l: Opening[], g: number) => l.some((q) => Math.abs(q.x - b.x) < q.w / 2 + b.rx * g && q.y < b.y + b.ry * g && q.y + q.h > b.y - b.ry * g)
    if (!hall && style !== 'checkpoint') {
      const want = front || (enter && !side.shut) ? (damage > 0.7 ? 2 : r.chance(damage * 1.6) ? 1 : 0) : 0
      for (let k = 0; k < want; k++) {
        const ground = enter > 0 && k === 0, rx = ground ? r.range(1.05, 1.3) : r.range(0.6, 1.1), ry = ground ? 1.25 : r.range(0.55, 0.95), b: Blast = { x: r.range(-side.len / 2 + rx * 1.8, side.len / 2 - rx * 1.8), y: ground ? 1.05 : r.int(1, Math.max(1, floors - 1)) * tall + r.range(0.9, 1.7), rx, ry, seed: r.int(1, 999) }
        if (b.y + ry * 1.75 > H || gone(b.x, b.y, 2.2) || blasts.some((q) => Math.hypot(q.x - b.x, q.y - b.y) < 4) || Math.abs(b.x) + rx * 1.76 > side.len / 2) continue
        if (list.some((q) => q.kind !== 'window' && hits(b, [q], 1.76))) continue
        for (let q = list.length - 1; q >= 0; q--) if (hits(b, [list[q]!], 1.76)) list.splice(q, 1)
        blasts.push(b)
        if (!ground) open.push([Math.floor(b.y / tall) * tall, Math.floor(b.y / tall) * tall + tall])
      }
      if (S.skin !== S.core) for (let k = 0; k < Math.round((side.len * H) / 40 * (0.6 + damage * 2)); k++) { const rx = r.range(0.25, 0.85), b: Blast = { x: r.range(-side.len / 2 + 1.4, side.len / 2 - 1.4), y: r.chance(0.45) ? r.range(0.8, 1.6) : r.range(1, H - 1), rx, ry: r.range(0.22, 0.75), seed: r.int(1, 999), skin: true }; if (b.y - b.ry * 1.55 < 0.02 || Math.abs(b.x) + rx * 1.56 > side.len / 2 || hits(b, list, 1.56) || gone(b.x, b.y, 1.6) || blasts.some((q) => Math.abs(q.x - b.x) < (q.rx + rx) * 1.76 && Math.abs(q.y - b.y) < (q.ry + b.ry) * 1.76)) continue; blasts.push(b) }
    }
    plans.push({ openings: list.filter((q) => !(fall && q.y + q.h > fall.y - 0.05 && (fall.side > 0 ? q.x + q.w / 2 > fall.x - 0.15 : q.x - q.w / 2 < fall.x + 0.15))), blasts, fall })
  })
  // Only now is it known which storeys can be looked into, so the walls come last.
  const isOpen = (y: number) => open.some(([a, b]) => y >= a - 0.01 && y < b)
  const inTint = r.pick(['#b3ab9c', '#a3aca2', '#a9a59c', '#b0a189', '#9ea7aa'])
  const steps = plans.map((p) => (enter ? [...p.openings.filter((q) => q.floor < enter || hall), ...p.blasts.filter((b) => !b.skin && b.y < enter * tall).map((b): Opening => ({ x: b.x, y: b.y > 1.4 ? b.y - b.ry * 0.8 : 0, w: b.rx * 1.75, h: b.y > 1.4 ? b.ry * 1.6 : b.y + b.ry * 0.85, kind: 'void', floor: Math.floor(b.y / tall), cell: 0 }))] : []))
  interior.openings.push(...steps.flatMap((l, side) => l.map((q) => ({ side, x: q.x, y: q.y, w: q.w, h: q.h, way: q.y < 0.05 && q.h > 1.9 }))))
  const plan = planRooms(interior, new Rng(seed * 3571 + 11))
  // Bricks stick out into a broken wall: only where none are does one get through.
  for (const l of steps) for (const q of l) if (q.kind === 'void') q.w -= 0.3
  sides.forEach((side, i) => m.group({ rot: [0, i * Math.PI / 2, 0] }, () => m.group({ at: [0, 0, side.off] }, () => {
    const p = plans[i]!, spec: WallSpec = { len: side.len, height: top, thick: S.thick, skin: hall ? 'corrugated' : S.skin, core: S.core, tint, openings: p.openings, blasts: p.blasts, fall: p.fall, open, zones: zonesOf(interior, plan, i), inside: { skin: hall ? 'corrugated' : damage > 0.3 ? 'plaster-damaged' : 'plaster', tint: inTint }, lit: interior.lit }
    const e = m.matrix.elements
    for (const q of p.openings) if (q.burnt) soot.push([q.x * e[0]! + e[12]!, q.y + q.h * 0.8, q.x * e[2]! + e[14]!])
    if (r.chance(damage)) for (const b of p.blasts) if (!b.skin) soot.push([b.x * e[0]! + e[12]!, b.y + 0.3, b.x * e[2]! + e[14]!])
    // One box is shadow enough for walls against a neighbour, for the backs of closed houses, and on weak machines for all closed ones.
    const own = m.cast, plain = !p.fall && !p.blasts.some((b) => !b.skin) && (side.shut || (!enter && (i !== 0 || ctx.renderer.quality < 2))); if (plain) m.cast = false
    wall(m, spec, r); m.cast = own; if (plain) m.hull([side.len, top, S.thick * 0.8], [0, 0, -S.thick / 2])
    m.minor = true
    for (const q of p.openings) { if (q.kind === 'window') windowUnit(m, q, spec, { sill: sills, surround: S.cornice && i === 0, shutterTint, metal: style === 'block' || hall || style === 'garage' }, isOpen(q.y), r); else { doorUnit(m, q, spec, isOpen(0.1) && enter > 0, r, rollerTint, [-1, 1].find((k) => !blocksStairs(interior, plan, i, q.x + k * (q.w / 2 - 0.05))) ?? 0); if (i === 0) doors.push(q) } }
    trims(m, side.len, i, side.shut === true, p.openings, p.blasts, p.fall); m.minor = false
    if (enter) {
      const solid = !hall && enter < floors ? H + (roofKind === 'flat' || corner ? 0.2 : o.lid === false ? 0 : 0.5) : 0
      strips(m, side.len, S.thick, hall ? H : enter * tall, tall, steps[i]!, hall, tint, (a, b) => (p.fall && (p.fall.side > 0 ? b > p.fall.x : a < p.fall.x) ? 0 : solid))
    }
  })))

  /** Bands, pipes, signs, cables and everything else that hangs on a wall. */
  function trims(m: Mason, len: number, i: number, shut: boolean, list: Opening[], blasts: Blast[], fall?: Fall) {
    const low = [...list.filter((q) => q.y < 0.42), ...blasts.filter((b) => b.y - b.ry * 1.76 < 0.42).map((b) => ({ x: b.x, w: b.rx * (b.skin ? 2 : 2.5) }))].sort((a, b) => a.x - b.x), units: Vec3[] = []
    const wide = fall ? (fall.side > 0 ? [-len / 2, fall.x] : [fall.x, len / 2]) : [-len / 2, len / 2], mid = (wide[0]! + wide[1]!) / 2, L = wide[1]! - wide[0]!
    if (parapet && style !== 'checkpoint') { const n = Math.max(1, Math.round(L / 1.6)); for (let k = 0; k < n; k++) if (!r.chance(damage * 0.16)) m.box('concrete', [L / n - 0.012, 0.08, S.thick + 0.12], { at: [wide[0]! + ((k + 0.5) / n) * L, top + 0.03 + r.range(-0.006, 0.006), -S.thick / 2], rot: [0, 0, r.range(-0.006, 0.006)], tint: S.trim, bevel: 0.012 }); stain(m, mid, H - 0.55, L, parapet + 0.6, r, { alpha: 0.7 }) }
    if (S.cornice && i === 0) { m.box(S.skin, [L + 0.1, 0.16, 0.16], { at: [mid, H + 0.02, 0.07], tint: S.trim, bevel: 0.02 }); m.box(S.skin, [L + 0.2, 0.09, 0.27], { at: [mid, H + 0.14, 0.12], tint: S.trim, bevel: 0.02 }); for (let f = 1; f < floors; f++) { const far = fall && f * tall >= fall.y; m.box(S.skin, [far ? L : len, 0.1, 0.07], { at: [far ? mid : 0, f * tall - 0.12, 0.03], tint: S.trim, bevel: 0.015 }) } }
    if (!shut && (style === 'oldtown' || style === 'farm')) { let x = -len / 2 - 0.02; for (const q of [...low, { x: len / 2 + 0.52, w: 1 }]) { const b = q.x - q.w / 2; if (b - x > 0.05) m.box('concrete', [b - x, 0.42, 0.05], { at: [(x + b) / 2, 0.21, 0.02], tint: '#7f786c', bevel: 0.015 }); x = q.x + q.w / 2 } }
    if (style === 'block') m.fine(() => { for (let f = 1; f <= floors; f++) if (!fall || f * tall < fall.y) m.box('concrete', [len, 0.022, 0.012], { at: [0, f * tall - 0.1, 0.002], tone: 0.3, bevel: 0 }); const n = Math.round((len - 0.5) / S.bay); for (let k = 1; k < n; k++) m.box('concrete', [0.022, corner ? corner.y : H, 0.012], { at: [(k / n - 0.5) * (len - 0.5), (corner ? corner.y : H) / 2, 0.002], tone: 0.3, bevel: 0 }) })
    if (hall) { let x = -len / 2 - 0.02; for (const q of [...low, { x: len / 2 + 0.52, w: 1 }]) { const b = q.x - q.w / 2; if (b - x > 0.05) m.box('brick', [b - x, 1.1, 0.06], { at: [(x + b) / 2, 0.55, 0.01], tint: '#86695c', bevel: 0 }); x = q.x + q.w / 2 } if (list.some((q) => q.kind === 'gate')) m.box('metal-painted', [5.4, 0.12, 0.1], { at: [list.find((q) => q.kind === 'gate')!.x, 3.95, 0.08], tint: '#5c5a55' }) }
    if (shut) return
    const free = (x: number, y: number, a: number, b: number) => !list.some((q) => Math.abs(q.x - x) < q.w / 2 + a && y < q.y + q.h + b && y > q.y - b) && !blasts.some((q) => !q.skin && Math.abs(q.x - x) < q.rx * 1.3 + a && Math.abs(q.y - y) < q.ry * 1.3 + b + 0.3) && !(fall && y > fall.y - 1.6 && (fall.side > 0 ? x > fall.x - 0.8 : x < fall.x + 0.8))
    for (const k of [-1, 1]) if (r.chance(0.7) && !(fall && fall.side === k)) { const x = k * (len / 2 - 0.22), low = r.chance(0.35) && !kept ? r.range(0.8, 2) : 0.12; m.tube(r.chance(0.5) ? 'galvanised' : 'metal-painted', [[x, H - 0.05, 0.02], [x, H - 0.3, 0.1], [x + r.range(-0.02, 0.02), H * 0.5, 0.1], [x, low + 0.1, 0.1], [x, low, low > 0.5 ? 0.1 : 0.2]], 0.045, { seg: 7, tint: '#8b8477' }); m.fine(() => { for (let y = 1; y < H; y += 1.9) m.box('metal-painted', [0.13, 0.03, 0.13], { at: [x, y, 0.07], tint: IRON, bevel: 0 }) }) }
    if (i === 0 && (o.balconies ?? r.chance(S.balconies)) && !hall) for (const q of list) if (q.kind === 'window' && q.floor > 0 && r.chance(style === 'block' ? 0.45 : 0.4) && !(q.floor < enter)) m.small(() => balcony(m, q.x, q.floor * tall + 0.02, Math.min(q.w + 1.1, 2.6), style === 'block' || r.chance(0.2), tint, r), false)
    if (style === 'block' || style === 'oldtown') for (const q of list) if (q.kind === 'window' && q.floor > 0 && r.chance(style === 'block' ? 0.22 : 0.16)) { const x = q.x + (q.w / 2 + 0.62) * r.sign(); const y = q.y + r.range(0, 0.3); if (free(x, q.y + 0.2, 0.42, 0.3) && Math.abs(x) < len / 2 - 0.5 && !units.some((p) => Math.hypot(p[0] - x, p[1] - y) < 1)) { airCon(m, [x, y, 0], r); units.push([x, y, 0]) } }
    m.fine(() => {
      const y = tall - 0.28 + r.range(0, 0.12)
      if (i === 0 || r.chance(0.5)) for (let k = 0; k < 2; k++) for (let a = -len / 2 + 0.3; a < len / 2 - 1;) { const b = Math.min(len / 2 - 0.2, a + r.range(1.6, 3.4)); cable(m, [a, y - k * 0.06, 0.05], [b, y - k * 0.06, 0.05], r.range(0.02, 0.09), 0.009, 5); a = b }
      for (let k = 0; k < 2; k++) { const x = r.range(-len / 2 + 0.6, len / 2 - 0.6); if (free(x, 1.5, 0.35, 0.3)) { m.box('metal-painted', [0.34, 0.46, 0.16], { at: [x, 1.55, 0.07], tint: '#8c8b82', bevel: 0.01 }); m.tube('rubber', [[x, 1.78, 0.05], [x, y, 0.05]], 0.014, { seg: 4, tint: '#4a463f' }) } }
      if (i === 0 && !kept) crumbs(m, 8, (q) => [q.range(-len / 2, len / 2), 0.01, q.range(0.1, 0.8)], { size: [0.03, 0.12] })
    })
    if (i === 0 && shops) for (const q of list) if (q.kind === 'shop' || q.kind === 'roller') sign(m, q, r)
    if (i === 0 && !enter && r.chance(0.35)) m.group({ at: [r.range(-len / 3, len / 3), H * 0.55, 0] }, () => { cable(m, [0, 0, 0], [0.4, 0.2, 5], 0.5, 0.01) })
    skirt(m, [-len / 2, 0.03], [len / 2, 0.03], { width: 0.75, seed: seed + i, alpha: 0.85 })
  }

  // Roof
  const roofTint = '#87817a'
  if (roofKind === 'flat') {
    const cut = interior.corner, inset = S.thick - 0.02, x0 = -w / 2 + inset, x1 = w / 2 - inset, z0 = -d / 2 + inset, z1 = d / 2 - inset, skinName: Skin = style === 'oldtown' ? 'concrete' : 'asphalt'
    const P: P2[] = cut ? (corner!.side > 0 ? [[x0, z0], [x1, z0], [x1, cut.z0], [cut.x0, cut.z0], [cut.x0, z1], [x0, z1]] : [[x0, z0], [x1, z0], [x1, z1], [cut.x1, z1], [cut.x1, cut.z0], [x0, cut.z0]]) : [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]
    const keep = (a: P2, b: P2) => !cut || !((Math.abs(a[1] - cut.z0) < 0.01 && Math.abs(b[1] - cut.z0) < 0.01) || (Math.abs(a[0] - b[0]) < 0.01 && Math.abs(Math.abs(a[0]) - Math.abs(corner!.side > 0 ? cut.x0 : cut.x1)) < 0.01))
    const torn2 = cut ? ragged(P, 0.35, 0.18, r, keep) : P
    // Over rooms the ceiling hangs where the solid roof begins.
    const deep = enter >= floors && !cut ? SLAB : 0
    m.group({ at: [0, H - deep, 0], rot: [Math.PI / 2, 0, 0] }, () => m.plate('plaster', torn2.slice(), { depth: 0.22 + deep, tint: '#a39e93', edge: 'concrete', back: skinName, backTint: roofTint, tone: 0.8, backTone: 1.12 }))
    if (style !== 'checkpoint') m.small(() => roofClutter(m, w - 1.4, d - 1.4, H + 0.225, style, r, (x, z) => !cut || x < cut.x0 - 1.4 || x > cut.x1 + 1.4 || z < cut.z0 - 1.6)); else m.box('concrete', [w + 0.7, 0.16, d + 0.7], { at: [0, H + 0.1, 0], tint: '#8a857b', bevel: 0.02 })
    if (cut) m.fine(() => { for (let k = 0; k < 5; k++) rebar(m, [corner!.side > 0 ? cut.x0 : cut.x1, H + 0.1, cut.z0 + ((k + 0.5) / 5) * (d / 2 - cut.z0)], [corner!.side, -0.25, 0], r, 2, 0.4, [0, 0, 1]) })
  } else pitchedRoof(m, w, d, H, hall ? d * 0.17 : d * 0.3, { skin: hall ? 'corrugated' : 'roof-tile', tint: hall ? '#8b8a85' : r.pick(['#9a7360', '#8d6a59', '#957a68']), wall: hall ? 'corrugated' : S.skin, wallTint: tint, damage }, r)
  if (roofKind === 'pitched' && !hall) { const x = r.range(-w / 3, w / 3); m.hit({ size: [0.7, 1.95, 0.6], at: [x, H + d * 0.3 - 0.85, -0.6], tag: 'concrete' }); m.box('brick', [0.7, 1.9, 0.6], { at: [x, H + d * 0.3 + 0.1, -0.6], tint: '#8a6656' }); m.box('concrete', [0.84, 0.1, 0.74], { at: [x, H + d * 0.3 + 1.08, -0.6], tint: '#837c71' }) }

  m.minor = true; const inner = fitOut(m, interior, plan, r); m.minor = false
  if (corner) {
    const hx = corner.side * (w / 2 - corner.w * 0.3), hz = d / 2 - corner.d * 0.2
    m.group({ at: [hx, 0, hz + 1.2] }, () => heap(m, { rx: corner.w * 0.72, rz: corner.d * 0.62, height: 1.5, seed, bricks: S.core === 'brick' ? 0.6 : 0.15 }))
  }
  // Solid parts: what cannot be entered is one box per storey range, with the fallen corner left out.
  const air = roofKind === 'pitched' && o.lid === false, base = (hall || (air && enter >= floors)) && enter ? H : enter ? enter * tall - SLAB : 0
  if (base < top - 0.1) {
    if (corner) { const low = corner.y - base, hh = H - base + 0.2, x = corner.side * (w / 2 - corner.w / 2); if (low > 0.1) m.hit({ size: [corner.w, low, corner.d], at: [x, base, d / 2 - corner.d / 2], tag: 'concrete', tint }); m.hit({ size: [w - corner.w, hh, d], at: [-corner.side * (corner.w / 2), base, 0], tag: 'concrete', tint }); m.hit({ size: [corner.w, hh, d - corner.d], at: [x, base, -corner.d / 2], tag: 'concrete', tint }) } else m.hit({ size: [w, H + (roofKind === 'flat' ? 0.22 : air ? 0 : 0.5) - base, d], at: [0, base, 0], tag: 'concrete', tint })
    if (parapet > 0.3 && !corner) for (const [x, z, a, b] of [[0, d / 2 - 0.15, w, 0.3], [0, -d / 2 + 0.15, w, 0.3], [w / 2 - 0.15, 0, 0.3, d], [-w / 2 + 0.15, 0, 0.3, d]] as const) m.hit({ size: [a, parapet, b], at: [x, H + 0.1, z], tag: 'concrete' })
  }
  // A thin roof over rooms is thickened for the bounce light, which would leak through it.
  if (enter && enter >= floors && !corner && !hall) m.bulk.push({ size: [w, 1.25, d], at: [0, H + 0.2, 0], tint: '#6d6860' })
  // Foundation, for ground that lies lower or slopes away.
  for (const [x, z, a, b] of [[0, d / 2 - 0.15, w, 0.3], [0, -d / 2 + 0.15, w, 0.3], [w / 2 - 0.15, 0, 0.3, d], [-w / 2 + 0.15, 0, 0.3, d]] as const) m.box('concrete', [a, 0.45, b], { at: [x, -0.231, z], tint: '#6d675c', bevel: 0 })
  if (style === 'garage') dust(m, 0, d / 2 + 1.8, 2.4, 1.4, { alpha: 0.5, tint: '#4b4640', seed })
  if (o.collide !== false && !o.dynamic) scars(ctx, plans.map((p, i) => ({ ...p, len: sides[i]!.len, off: sides[i]!.off, shut: sides[i]!.shut === true })), { at, turn, top: H, damage, skin: S.skin }, new Rng(seed * 71 + 9))
  const prop = yard(ctx).place('building', m, { ...o, at, turn }), c = Math.cos(turn), s = Math.sin(turn), out = (name: string, x: number, y: number, z: number, t: number): Spot => ({ name, at: [at[0] + x * c + z * s, at[1] + y, at[2] - x * s + z * c], turn: turn + t })
  return {
    prop, at, turn, size: [w, H, d], roof: out('roof', 0, H + 0.23, 0, 0),
    doors: doors.map((q) => out('door', q.x, 0, d / 2 + 0.9, Math.PI)), rooms: inner.rooms.map((q) => out(q.name, q.x, q.y, q.z, q.turn)), windows: inner.posts.map((q) => out('window', q.x, q.y, q.z, q.turn)), lamps: inner.lamps.map((q) => out('bulb', q.x, q.y, q.z, q.turn)),
  }
}

/** Bullet holes in bursts, cracks, leaks and torn posters. They are marks in one shared mesh, so they cost no draw call. */
function scars(ctx: Ctx, sides: { openings: Opening[]; blasts: Blast[]; fall?: Fall; len: number; off: number; shut: boolean }[], o: { at: Vec3; turn: number; top: number; damage: number; skin: Skin }, r: Rng) {
  const kind: DecalKind = o.skin === 'brick' ? 'bullet-brick' : o.skin === 'concrete' ? 'bullet-concrete' : o.skin === 'corrugated' ? 'bullet-metal' : 'bullet-plaster'
  sides.forEach((s, i) => {
    if (s.shut) return
    const t = o.turn + (i * Math.PI) / 2, c = Math.cos(t), n = Math.sin(t), normal: Vec3 = [n, 0, c], on = (x: number, y: number): Vec3 => [o.at[0] + x * c + s.off * n, o.at[1] + y, o.at[2] - x * n + s.off * c]
    const free = (x: number, y: number, gap: number) => Math.abs(x) < s.len / 2 - 0.1 && y > 0.45 && y < o.top - 0.3 && !s.openings.some((q) => Math.abs(q.x - x) < q.w / 2 + gap + 0.14 && y > q.y - gap - 0.12 && y < q.y + q.h + gap + 0.16) && !s.blasts.some((b) => Math.hypot((b.x - x) / b.rx, (b.y - y) / b.ry) < 1.7) && !(s.fall && y > s.fall.y - 0.6 && (s.fall.side > 0 ? x > s.fall.x - 0.6 : x < s.fall.x + 0.6))
    const bursts = o.damage < 0.2 ? 0 : Math.round(o.damage * s.len * (i ? 0.18 : 0.42))
    for (let k = 0; k < bursts; k++) {
      // People shoot at windows and doors, and along the street at the height of a chest.
      const q = s.openings.length && r.chance(0.65) ? r.pick(s.openings) : null, x = q ? q.x + r.range(-1, 1) * (q.w / 2 + 0.4) : r.range(-s.len / 2, s.len / 2), y = q ? q.y + q.h * r.range(0.2, 1) : r.range(0.8, 2.6), wide = r.range(0.25, 0.9), a = r.range(-0.5, 0.5)
      for (let j = r.int(4, 13); j > 0; j--) { const u = r.range(-1, 1) + r.range(-1, 1), v = r.range(-0.35, 0.35), px = x + (u * Math.cos(a) - v * Math.sin(a)) * wide, py = y + (u * Math.sin(a) + v * Math.cos(a)) * wide * 0.6; if (free(px, py, 0)) decal(ctx, { kind, at: on(px, py), normal, size: r.range(0.05, 0.17), keep: true, variant: r.int(0, 3), alpha: r.range(0.75, 1) }) }
    }
    if (o.skin === 'corrugated') return
    for (let k = Math.round(s.len * (0.08 + o.damage * 0.14)); k > 0; k--) { const x = r.range(-s.len / 2 + 0.8, s.len / 2 - 0.8), y = r.range(1.2, o.top - 1), z = r.range(0.9, 2.2); if (free(x, y, z * 0.3)) decal(ctx, { kind: 'crack', at: on(x, y), normal, size: z, alpha: r.range(0.5, 0.95) }) }
    if (i === 0) for (let k = r.int(0, 3), x = r.range(-s.len / 2 + 1, s.len / 2 - 2); k > 0; k--, x += r.range(0.6, 0.8)) if (free(x, 1.7, 0.35)) decal(ctx, { kind: 'poster', at: on(x, 1.68 + r.range(-0.1, 0.1)), normal, size: r.range(0.5, 0.68), alpha: 0.95, tint: r.pick(['#b8b2a4', '#a59d8d', '#c2bbaa']) })
  })
}

/** Wall colliders of the storeys with rooms: full pieces between openings, sills below and lintels above them.
 * The path finder counts three surfaces per place, so the top row runs up to the roof (cap) instead of ending inside the solid storeys. */
function strips(m: Mason, len: number, t: number, H: number, tall: number, list: Opening[], hall: boolean, tint: ColorLike, cap: (a: number, b: number) => number) {
  const n = hall ? 1 : Math.round(H / tall)
  for (let f = 0; f < n; f++) {
    const y0 = f * tall, h = hall ? H : tall, here = list.filter((q) => hall || (q.y >= y0 - 0.01 && q.y < y0 + tall)).sort((a, b) => a.x - b.x)
    let x = -len / 2
    const put = (a: number, b: number, y: number, low: number) => { const hh = f === n - 1 && Math.abs(y + low - y0 - h) < 0.01 ? Math.max(low, cap(a, b) - y) : low; if (b - a > 0.03 && low > 0.05) m.hit({ size: [b - a, hh, t], at: [(a + b) / 2, y, -t / 2], tag: 'concrete', tint }) }
    for (const q of here) { const a = q.x - q.w / 2, b = q.x + q.w / 2; put(x, a, y0, h); put(a, b, y0, q.y - y0); put(a, b, q.y + q.h, y0 + h - q.y - q.h); x = b }
    put(x, len / 2, y0, h)
  }
}

/** Board over a shop. No words, only what the sun left of the paint. */
function sign(m: Mason, q: Opening, r: Rng) {
  const y = q.y + q.h + 0.32, w = q.w * r.range(0.8, 1.02), tint = r.pick(['#6a4c43', '#56605f', '#7a705a', '#585d52', '#6d6862', '#7d776d'])
  if (r.chance(0.7)) m.group({ at: [q.x, y, 0.09], rot: [0, 0, r.chance(0.2) ? r.range(-0.08, 0.08) : r.range(-0.008, 0.008)] }, () => { m.box('metal-painted', [w, 0.52, 0.09], { tint }); m.box('metal-painted', [w * 0.94, 0.3, 0.02], { at: [0, 0, 0.045], tint: '#8f897b', tone: 0.9, bevel: 0 }); m.group({ at: [0, 0, 0.05] }, () => stain(m, 0, -0.26, w, 0.52, r, { alpha: 0.9, tint: r.pick(['#2a231b', '#4a2e1e']) })); m.fine(() => m.box('metal-rusted', [w + 0.04, 0.035, 0.11], { at: [0, 0.26, 0], bevel: 0 })) })
  if (r.chance(0.4)) {
    const out = r.range(0.9, 1.3), low = r.range(0.35, 0.55), t = r.pick(['#8c7a5e', '#6f6a5e', '#7a5145', '#5f6b62']), yy = q.y + q.h + 0.02
    m.sheet('canvas', 12, 5, (u, v) => [q.x + (u - 0.5) * (q.w + 0.2), yy - low * (1 - v) - 0.05 * Math.sin(u * Math.PI * 3) ** 2 * (1 - v) - 0.03, 0.05 + out * (1 - v)], { tint: t, both: true, shade: (u) => (Math.floor(u * 9) % 2 ? 0.8 : 1) })
    m.fine(() => { for (const k of [-1, 1]) m.tube('metal-rusted', [[q.x + k * (q.w / 2 + 0.05), yy - low - 0.08, out], [q.x + k * (q.w / 2 + 0.05), yy - low - 0.35, 0.03]], 0.014, { seg: 4 }); m.tube('metal-rusted', [[q.x - q.w / 2 - 0.05, yy - low - 0.05, out + 0.03], [q.x + q.w / 2 + 0.05, yy - low - 0.05, out + 0.03]], 0.016, { seg: 4 }) }, true)
  }
}

/** High office block for the skyline. The picture carries the windows, geometry the frame and the wounds. */
function tower(ctx: Ctx, o: BuildingOptions, m: Mason, r: Rng, q: { w: number; d: number; floors: number; tint: ColorLike; at: Vec3; turn: number; damage: number; seed: number }): House {
  const { w, d, floors, tint, at, turn } = q, F = 3.6, base = 5.2, H = base + floors * F, sheet: Skin = (q.seed & 1) ? 'tower' : 'block', bays = sheet === 'tower' ? 3 : 3.2, half = floors > 9 ? Math.floor(floors * r.range(0.55, 0.8)) : floors
  m.paint = (x, y, z) => { const n = fbm((x + z) * 0.05 + q.seed, y * 0.04, 3, q.seed); return (0.92 + n * 0.3) * (1 - 0.3 * Math.exp(-y * 0.12)) }
  const wounds = Array.from({ length: Math.round(q.damage * 5) }, () => ({ side: r.int(0, 3), f: r.int(2, Math.max(3, floors - 2)), t: r.range(0.15, 0.85), n: r.int(1, 3), wide: r.range(2.5, 6) }))
  const block = (x: number, z: number, bw: number, bd: number, y0: number, n: number) => {
    for (const [i, len, off] of [[0, bw, bd / 2], [1, bd, bw / 2], [2, bw, bd / 2], [3, bd, bw / 2]] as const) m.group({ at: [x, y0, z], rot: [0, i * Math.PI / 2, 0] }, () => {
      const cols = Math.max(2, Math.round(len / bays)), per = sheet === 'tower' ? 6 : 4, hurt = wounds.filter((k) => k.side === i && y0 > 1 && k.f < n - 1)
      const spans = hurt.map((k) => { const c = clamp(Math.round(k.t * cols), 1, cols - 2), a = Math.max(0, c - Math.round(k.wide / bays / 2)), b = Math.min(cols, a + Math.max(1, Math.round(k.wide / bays))); return [a, b, k.f, Math.min(n, k.f + k.n)] as const })
      for (let f = 0; f < n; f++) { let run = 0; for (let c = 0; c <= cols; c++) { const gone = c < cols && spans.some((k) => c >= k[0] && c < k[1] && f >= k[2] && f < k[3]); if (c === cols || gone) { if (c > run) m.quad(sheet, [(run / cols - 0.5) * len, f * F, off], [(c / cols - 0.5) * len, f * F, off], [(c / cols - 0.5) * len, (f + 1) * F, off], [(run / cols - 0.5) * len, (f + 1) * F, off], { uv: [run / per, f / per, c / per, (f + 1) / per], tint }); run = c + 1 } } }
      for (const [a, b, f0, f1] of spans) { const xa = (a / cols - 0.5) * len, xb = (b / cols - 0.5) * len, W = xb - xa, X = (xa + xb) / 2; for (let f = f0; f <= f1; f++) { m.plate('concrete', ragged([[xa, 0], [xb, 0], [xb, 0.3], [xa, 0.3]], 0.6, 0.05, r).map((p): P2 => [p[0], p[1] + f * F - 0.15]), { at: [0, 0, off - r.range(0.1, 0.9)], depth: 2.6, tint: '#7e786d' }); if (f < f1) { m.box('concrete', [W, F, 0.1], { at: [X, (f + 0.5) * F, off - 3], tone: 0.12, bevel: 0 }); for (const e of [xa, xb]) m.box('concrete', [0.35, F, 2.6], { at: [e, (f + 0.5) * F, off - 1.5], tint: '#746e64', tone: 0.6, bevel: 0 }) } } rebar(m, [X, f0 * F + 1, off], [0, 0, 1], r, 6, W); m.group({ at: [0, 0, off] }, () => stain(m, X, f1 * F - 0.2, W * 1.3, 7, r, { up: true, tint: '#080706', alpha: 1 })) }
      for (let c = 0; c <= cols; c += sheet === 'tower' ? 2 : 1) m.box('concrete', [sheet === 'tower' ? 0.16 : 0.1, n * F, 0.3], { at: [(c / cols - 0.5) * len, (n * F) / 2, off + 0.05], tint: '#86837b', bevel: 0 })
      for (let f = 0; f <= n; f += 1) m.box('concrete', [len + 0.1, 0.22, 0.16], { at: [0, f * F, off + 0.02], tint: '#7e7b74', bevel: 0 })
    })
    m.box('concrete', [bw + 0.4, 1.1, bd + 0.4], { at: [x, y0 + n * F + 0.4, z], tint: '#7c7871', bevel: 0.05 })
    m.box('asphalt', [bw, 0.05, bd], { at: [x, y0 + n * F + 0.97, z], tint: '#6d6962', bevel: 0 })
  }
  block(0, 0, w, d, base, half)
  if (half < floors) block(r.range(-0.1, 0.1) * w, r.range(-0.1, 0.1) * d, w * 0.7, d * 0.72, base + half * F, floors - half)
  m.box('concrete', [w - 2.4, base, d - 2.4], { at: [0, base / 2, 0], tint: '#6d6a64', tone: 0.6, bevel: 0 })
  for (const [i, len, off] of [[0, w, d / 2], [1, d, w / 2], [2, w, d / 2], [3, d, w / 2]] as const) m.group({ rot: [0, i * Math.PI / 2, 0] }, () => { const n = Math.max(2, Math.round(len / 5)); for (let k = 0; k <= n; k++) m.box('concrete', [0.7, base, 0.7], { at: [(k / n - 0.5) * (len - 0.7), base / 2, off - 0.4], tint: '#8a867d', bevel: 0.03 }); for (let k = 0; k < n * 3; k++) { const a = (k / (n * 3) - 0.5) * (len - 2.4), b = ((k + 1) / (n * 3) - 0.5) * (len - 2.4); m.quad('doors', [a, 0, off - 1.18], [b, 0, off - 1.18], [b, 3.6, off - 1.18], [a, 3.6, off - 1.18], { uv: cellUv(5, k % 2 === 1), tone: 0.7 }) } skirt(m, [-len / 2, off - 1.2], [len / 2, off - 1.2], { width: 1.6, seed: i }) })
  const y = H + 1.1
  m.box('concrete', [w * 0.3, 3, d * 0.3], { at: [0, y + 1.4, 0], tint: '#7f7b73' })
  for (let k = 0; k < 3; k++) m.tube('metal-painted', [[r.range(-w / 5, w / 5), y, r.range(-d / 5, d / 5)], [r.range(-w / 5, w / 5), y + r.range(5, 11), r.range(-d / 5, d / 5)]], 0.07, { seg: 4, tint: IRON })
  m.hit({ size: [w, H, d], tag: 'concrete' })
  const prop = yard(ctx).place('tower', m, { ...o, at, turn })
  return { prop, at, turn, size: [w, H, d], doors: [], windows: [], rooms: [], lamps: [], roof: { name: 'roof', at: [at[0], at[1] + H + 1, at[2]], turn } }
}
