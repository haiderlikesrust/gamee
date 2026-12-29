import * as THREE from 'three'
import { clamp, noise, Rng, type ColorLike, type Vec3 } from '../engine/math'
import { draw } from './cover'
import { crumbs, density, dust, Mason, ragged, rebar, type P2, type Skin } from './rubble'

// The inside of a house: slabs, stairs, thin walls and what people left behind.
// The house frame is used throughout, y = 0 is the ground. Sky light is not
// blocked by walls in this engine, so the shade of a room is painted into it.

export interface Interior {
  w: number
  d: number
  thick: number
  storey: number
  /** Storeys that can be walked into. */
  floors: number
  seed: number
  /** Holes in the outer walls. side: 0 front +Z, 1 +X, 2 back, 3 -X. x runs to the right as seen from outside. */
  openings: { side: number; x: number; y: number; w: number; h: number; /** People can pass. */ way: boolean }[]
  /** The part that came down. Everything above y is gone there. */
  corner: { x0: number; x1: number; z0: number; z1: number; y: number } | null
  /** Height of the roof. */
  top: number
  /** How much higher the ridge of a pitched roof is. The rooms under it are open up to the rafters. */
  ridge: number
  hall: boolean
  plain: boolean
  damage: number
  /** Height ranges that can be seen from outside, rooms people walk in included. */
  open: [number, number][]
  /** Whether the light itself knows that rooms are dark. */
  lit: boolean
  /** Shops on the ground floor. */
  shop: boolean
}
export type RoomKind = 'living' | 'kitchen' | 'bedroom' | 'office' | 'store' | 'shop' | 'work'
/** What a room is covered with. The lower part of a wall may have tiles or another paint up to `rim`. */
interface Finish { wall: Skin; tint: ColorLike; low?: Skin; lowTint?: ColorLike; rim: number; floor: Skin | null; floorTint?: ColorLike; trim: ColorLike }
export interface Room extends Finish { rect: Rect; kind: RoomKind }
interface Wall { a: P2; b: P2; gap: number; rough: boolean }
interface Climb { at: Vec3; turn: number; foot: Rect; hole: Rect; whole: Rect; ends: Rect[] }
interface Storey { f: number; y: number; h: number; inside: boolean; busy: Rect[]; gone: Rect | null; walls: Wall[]; rooms: Room[]; posts: Place[] }
/** Everything that is decided before the outer walls are built, because their insides belong to the rooms. */
export interface Plan { climb: Climb | null; ways: Rect[]; storeys: Storey[]; run: number; wide: number }
/** Part of the inside of an outer wall, in the frame of that wall. */
export interface Zone { x0: number; x1: number; y0: number; y1: number; skin: Skin; tint: ColorLike }
export interface Place { name: string; x: number; y: number; z: number; turn: number }
type Rect = [x0: number, z0: number, x1: number, z1: number]

export const SLAB = 0.22
const FLOOR = 0.06, DOOR = 1.5, /** Where the hole over a flight begins, as a share of it. Later, and a man on the stairs hits the floor above with his head. */ HEAD = 0.08, WOOD = ['#6f604f', '#7d6c58', '#63564a', '#86765f'], CLOTH = ['#6b6a58', '#6e5a4c', '#5a6266', '#7a7058']
const touch = (a: Rect, b: Rect, pad = 0) => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad

/** Splits a rectangle with rectangular holes into few boxes. */
function tiles([x0, z0, x1, z1]: Rect, holes: Rect[]): Rect[] {
  const xs = [x0, x1], out: Rect[] = []
  for (const h of holes) for (const v of [h[0], h[2]]) if (v > x0 + 0.02 && v < x1 - 0.02) xs.push(v)
  xs.sort((a, b) => a - b)
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i]!, b = xs[i + 1]!; if (b - a < 0.02) continue
    let z = z0
    for (const h of holes.filter((q) => q[0] < b - 0.01 && q[2] > a + 0.01).sort((p, q) => p[1] - q[1])) { if (h[1] > z + 0.02) out.push([a, z, b, Math.min(h[1], z1)]); z = Math.max(z, h[3]) }
    if (z < z1 - 0.02) out.push([a, z, b, z1])
  }
  return out
}

/**
 * Takes a rectangle out of a floor. One that reaches the edge becomes a notch in the outline: a hole that touches or
 * crosses the outline cannot be cut into triangles, and the floor would close again over the stairs.
 */
export function opened(ring: P2[], [x0, z0, x1, z1]: Rect): { ring: P2[]; holes: P2[][] } {
  const near = 0.03
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!, flat = Math.abs(a[1] - b[1]) < 1e-6, up = Math.abs(a[0] - b[0]) < 1e-6
    if (flat === up) continue
    const k = flat ? 0 : 1, line = a[1 - k]!, [lo, hi, near0, near1] = flat ? [x0, x1, z0, z1] : [z0, z1, x0, x1]
    const from = Math.min(a[k]!, b[k]!), to = Math.max(a[k]!, b[k]!)
    if (lo < from + near || hi > to - near || near0 > line + near || near1 < line - near) continue
    // The far side of the notch is the side of the rectangle that lies inside the floor.
    const deep = Math.abs(near0 - line) > Math.abs(near1 - line) ? near0 : near1, [p, q] = b[k]! > a[k]! ? [lo, hi] : [hi, lo], at = (u: number, v: number): P2 => (flat ? [u, v] : [v, u])
    return { ring: [...ring.slice(0, i + 1), at(p, line), at(p, deep), at(q, deep), at(q, line), ...ring.slice(i + 1)], holes: [] }
  }
  return { ring, holes: [[[x0, z0], [x1, z0], [x1, z1], [x0, z1]]] }
}

/** Middle of an outer opening on the inner face of its wall, with the direction that leads into the room. */
const inward = (s: Interior, side: number, x: number) => { const a = (side * Math.PI) / 2, c = Math.cos(a), n = Math.sin(a), off = (side % 2 ? s.w : s.d) / 2 - s.thick; return { x: x * c + off * n, z: -x * n + off * c, ix: -Math.round(n), iz: -Math.round(c), turn: a } }

// ---- Furniture --------------------------------------------------------------
// Every piece stands against a wall behind it: back at z = 0, front toward +Z.

type Piece = { size: [number, number, number]; /** Height of the part that people run into, when more hangs above it. */ low?: number; /** solid: people walk in this room, so a chair that stands out brings its own box. */ /** real: who brings a chair when m only pretends. */ draw: (m: Mason, r: Rng, solid?: boolean, real?: Mason) => void }
const leg = (m: Mason, x: number, z: number, h: number, w = 0.05, tint: ColorLike = WOOD[0]!) => m.box('planks', [w, h, w], { at: [x, h / 2, z], tint, bevel: 0.004 })
/** Photograph from the sheet of household things, counted from the top left. Lies in the XY plane and looks along +Z. */
export const thing = (m: Mason, c: number, r: number, w: number, h: number, at: Vec3, o: { tint?: ColorLike; tone?: number; rot?: Vec3; part?: [number, number, number, number]; /** Stands under a lamp in the evening. */ lamp?: boolean } = {}) => { const [a, b, d, e] = o.part ?? [0.02, 0.02, 0.98, 0.98]; return m.group({ at, rot: o.rot }, () => m.quad('things', [-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0], { uv: [(c + a) / 4 + (o.lamp ? 2 : 0), 1 - (r + 1 - b) / 4, (c + d) / 4 + (o.lamp ? 2 : 0), 1 - (r + 1 - e) / 4], tint: o.tint, tone: o.tone })) }
const BOOKS: [number, number] = [0, 1], BINDERS: [number, number] = [1, 1], CANS: [number, number] = [2, 1], PACKS: [number, number] = [3, 1]
/** Shelves with rows of things on them. The rows are photographs, a few loose pieces stand in front of them. */
function rack(m: Mason, w: number, h: number, d: number, rows: number, wood: ColorLike | null, cells: [number, number][], full: number, r: Rng) {
  const name: Skin = wood ? 'planks' : 'metal-painted', tint = wood ?? '#6d6a61', step = (h - 0.1) / rows, each = step * 1.12
  if (wood) { for (const k of [-1, 1]) m.box(name, [0.028, h, d], { at: [k * (w / 2 - 0.014), h / 2, d / 2], tint }); m.box(name, [w, h, 0.012], { at: [0, h / 2, 0.008], tint, tone: 0.45, bevel: 0 }) } else for (const x of [-1, 1]) for (const z of [0.03, d - 0.03]) m.box(name, [0.035, h, 0.035], { at: [x * (w / 2 - 0.018), h / 2, z], tint: '#5e5c56', bevel: 0 })
  for (let i = 0; i <= rows; i++) m.box(name, [w - 0.05, 0.024, d - 0.01], { at: [0, 0.07 + i * step, d / 2], tint, bevel: 0 })
  for (let i = 0; i < rows; i++) {
    const n = Math.max(1, Math.round((w - 0.06) / each)), q = (w - 0.06) / n, y = 0.083 + i * step
    for (let k = 0; k < n; k++) {
      const x = -w / 2 + 0.03 + (k + 0.5) * q
      if (r.chance(full)) { const [c, l] = r.pick(cells), turn = r.chance(0.5); thing(m, c, l, q, step - 0.03, [x, y, d * 0.68], { tone: r.range(0.75, 1), part: turn ? [0.965, 0.06, 0.035, 0.93] : [0.035, 0.06, 0.965, 0.93] }) } else m.fine(() => { for (let j = r.int(0, 2); j > 0; j--) { const b = r.range(0.1, 0.2); m.box('canvas', [b, step * r.range(0.3, 0.6), d * 0.5], { at: [x + r.range(-0.1, 0.1) * q, y + step * 0.2, d / 2], rot: [0, r.range(-0.3, 0.3), 0], tint: r.pick(['#8a7555', '#7b684d', '#6a675c']), bevel: 0.004 }) } })
    }
  }
}
const pot = (m: Mason, at: Vec3, k: number, tint: ColorLike) => m.lathe('metal-bare', [[0, 0], [0.11 * k, 0], [0.12 * k, 0.14 * k], [0.125 * k, 0.14 * k], [0.115 * k, 0.02], [0, 0.02]], { at, seg: 14, tint })
/** Plates, cups and jugs: one smooth glaze. The material of tiled walls would run its joints across them. */
const GLAZE: Skin = 'plastic'
/** Thick dark glass that nothing shows through. */
const bottle = (m: Mason, at: Vec3, tint: ColorLike) => m.lathe(GLAZE, [[0, 0], [0.036, 0.004], [0.036, 0.17], [0.03, 0.195], [0.014, 0.225], [0.013, 0.285], [0.016, 0.285], [0.016, 0.295], [0, 0.295]], { at, seg: 9, tint, tone: 0.55 })
/** Where chairs of the house in work lie on the floor, in the world: nothing is offered as a place there. */
const lying: THREE.Vector3[] = []
/** Standing, or fallen on its back: its feet stay at `at`, the rest lies behind it, away from what it faced. Low enough to step over, too low to climb a table from. */
const chair = (m: Mason, at: Vec3, turn: number, down: boolean, r: Rng, solid = false) => (solid ? m.group({ at, rot: [0, turn, 0] }, () => (down && lying.push(new THREE.Vector3(0, 0, -0.45).applyMatrix4(m.matrix)), m).hit({ size: down ? [0.4, 0.3, 0.9] : [0.42, 0.47, 0.42], at: [0, 0, down ? -0.45 : 0], tag: 'wood' })) : m).group({ at: down ? [at[0], 0.21, at[2]] : at, rot: [down ? -1.5 : 0, turn, 0] }, () => { const t = r.pick(WOOD); for (const x of [-0.18, 0.18]) { leg(m, x, 0.18, 0.44, 0.035, t); m.box('planks', [0.035, 0.92, 0.035], { at: [x, 0.46, -0.19], rot: [-0.06, 0, 0], tint: t, bevel: 0.004 }) } m.box('planks', [0.42, 0.03, 0.42], { at: [0, 0.45, 0], tint: t }); for (const y of [0.62, 0.8]) m.box('planks', [0.36, 0.09, 0.02], { at: [0, y, -0.2], tint: t, bevel: 0 }) })
const PIECES: Record<string, Piece> = {
  cupboard: { size: [1.1, 1.95, 0.55], draw: (m, r) => {
    const t = r.pick(WOOD), [w, h, d] = [1.1, 1.95, 0.52]
    for (const x of [-1, 1]) m.box('planks', [0.03, h, d], { at: [x * (w / 2 - 0.015), h / 2, d / 2], tint: t })
    for (const y of [0.08, 0.5, 0.95, 1.4, h - 0.02]) m.box('planks', [w - 0.06, 0.025, d - 0.03], { at: [0, y, d / 2], tint: t, tone: 0.7, bevel: 0 })
    m.box('planks', [w - 0.04, h, 0.015], { at: [0, h / 2, 0.01], tint: t, tone: 0.4, bevel: 0 })
    for (const k of [-1, 1]) { const a = r.chance(0.6) ? r.range(0.3, 1.9) * 0.18 : 0; m.group({ at: [k * w / 2, 0.06, d], rot: [0, k > 0 ? a : -a, 0] }, () => { m.box('planks', [w / 2 - 0.01, h - 0.1, 0.022], { at: [-k * w / 4, h / 2 - 0.05, 0], tint: t }); m.box('metal-bare', [0.015, 0.12, 0.03], { at: [-k * (w / 2 - 0.06), h / 2, 0.02], bevel: 0 }) }) }
    m.fine(() => { for (let i = 0; i < 9; i++) m.box('fabric', [r.range(0.1, 0.3), r.range(0.04, 0.16), 0.25], { at: [r.range(-0.35, 0.35), r.pick([0.13, 0.55, 1, 1.45]) + 0.05, d / 2], rot: [0, r.range(-0.4, 0.4), 0], tint: r.pick([...CLOTH, '#8d8674']) }) })
  } },
  fallen: { size: [2, 0.6, 1.1], draw: (m, r) => { const t = r.pick(WOOD); m.group({ at: [0, 0.02, 0.1], rot: [r.range(-0.05, 0.02), r.range(-0.15, 0.15), 0] }, () => { m.box('planks', [1.95, 0.02, 1.05], { at: [0, 0.02, 0.5], tint: t }); for (const z of [0, 1]) m.box('planks', [1.95, 0.42, 0.025], { at: [0, 0.23, z * 1.03], tint: t }); for (const x of [-0.97, -0.3, 0.35, 0.97]) m.box('planks', [0.025, 0.42, 1], { at: [x, 0.23, 0.5], tint: t, tone: 0.8 }) }); crumbs(m, 10, (q) => [q.range(-1, 1), 0.03, q.range(0.1, 1.4)], { wood: 0.4, size: [0.03, 0.12] }) } },
  table: { size: [1.5, 0.76, 0.85], draw: (m, r, solid, real = m) => { const t = r.pick(WOOD); for (const x of [-0.66, 0.66]) for (const z of [0.1, 0.72]) leg(m, x, z, 0.72, 0.06, t); m.box('planks', [1.5, 0.035, 0.8], { at: [0, 0.74, 0.41], tint: t }); m.box('planks', [1.36, 0.09, 0.02], { at: [0, 0.66, 0.74], tint: t, tone: 0.8, bevel: 0 }); m.fine(() => { pot(m, [-0.35, 0.758, 0.3], 0.85, '#7d7a72'); m.group({ at: [0.3, 0.76, 0.42], rot: [-Math.PI / 2, 0, r.range(-0.6, 0.6)] }, () => thing(m, 1, 3, 0.42, 0.36, [0, -0.18, 0])); bottle(m, [0.05, 0.758, 0.55], '#4c5a44'); for (const x of [-0.1, 0.5]) m.lathe(GLAZE, [[0, 0], [0.07, 0.004], [0.115, 0.018], [0.11, 0.022], [0, 0.012]], { at: [x, 0.76, 0.22], seg: 16, tint: '#b9b6aa' }) }); const x = r.range(-0.3, 0.3), turn = Math.PI + r.range(-0.5, 0.5), down = r.chance(0.5); chair(real, [x, 0, down ? 0.95 : 0.78], turn, down, r, solid) } },
  mattress: { size: [2, 0.3, 0.95], draw: (m, r) => { const s = r.int(1, 99), t = r.pick(['#8f8876', '#7d8078', '#8a7a66']); m.sheet('fabric', 16, 9, (u, v) => { const e = Math.min(u, 1 - u) * 2, f = Math.min(v, 1 - v), k = clamp(Math.min(e * 5, f * 12)); return [(u - 0.5) * 1.95, 0.02 + 0.19 * k ** 0.5 + noise(u * 5 + s, v * 4, s) * 0.03 * k, 0.05 + (1 - v) * 0.88] }, { tint: t, shade: (u, v) => 0.75 + 0.35 * noise(u * 3 + s, v * 3) }); m.sheet('canvas', 14, 10, (u, v) => { const x = -0.55 + u * 1.5 + noise(v * 3, s) * 0.12, z = 1.12 - v * 1.02; return [x, (z > 0.93 ? 0.02 + noise(u * 7, v * 9, s) * 0.02 + 0.02 : 0.235) + Math.abs(noise(u * 6 + s, v * 6, s)) * 0.1, z] }, { tint: r.pick(CLOTH), both: true }) } },
  shelf: { size: [1.6, 1.9, 0.45], draw: (m, r) => { for (const x of [-0.78, 0.78]) for (const z of [0.04, 0.4]) m.box('metal-painted', [0.04, 1.9, 0.04], { at: [x, 0.95, z], tint: '#66645d', bevel: 0 }); for (const y of [0.15, 0.7, 1.25, 1.82]) { m.box('metal-painted', [1.6, 0.03, 0.42], { at: [0, y, 0.22], rot: [0, 0, r.chance(0.2) ? 0.05 : 0], tint: '#6d6a61', bevel: 0 }); m.fine(() => { for (let x = -0.7; x < 0.65; x += r.range(0.16, 0.5)) if (y < 1.8 && r.chance(0.65)) { const s = r.range(0.12, 0.3), h = r.range(0.1, 0.32); if (r.chance(0.35)) m.lathe('metal-rusted', [[s * 0.4, 0], [s * 0.4, h], [0, h]], { at: [x, y + 0.015, 0.22], seg: 9, tint: r.pick(['#7a5a45', '#5e6a66', '#8a8069']) }); else m.box('canvas', [s, h, 0.26], { at: [x, y + 0.015 + h / 2, 0.22], rot: [0, r.range(-0.2, 0.2), 0], tint: r.pick(['#8a7555', '#7b684d', '#6a675c']), bevel: 0.004 }) } }) } } },
  sofa: { size: [1.9, 0.8, 0.9], draw: (m, r) => { const t = r.pick(['#6a5548', '#5c5f52', '#6d6452']), soft = (at: Vec3, s: Vec3, rot: Vec3 = [0, 0, 0]) => m.box('fabric', s, { at, rot, tint: t, tone: r.range(0.85, 1.05), bevel: 0.06 }); soft([0, 0.22, 0.45], [1.9, 0.32, 0.85]); soft([0, 0.55, 0.14], [1.6, 0.6, 0.24], [-0.14, 0, 0]); for (const x of [-0.84, 0.84]) soft([x, 0.42, 0.45], [0.22, 0.5, 0.85]); for (const x of [-0.37, 0.37]) soft([x, 0.44, 0.52], [0.7, 0.16, 0.66], [r.range(-0.03, 0.08), r.range(-0.08, 0.08), 0]) } },
  fridge: { size: [0.62, 1.55, 0.65], draw: (m, r) => m.group({ rot: [0, r.range(-0.1, 0.1), r.range(-0.02, 0.02)] }, () => { m.box('metal-painted', [0.6, 1.5, 0.52], { at: [0, 0.77, 0.28], tint: '#a9a698', bevel: 0.03 }); m.box('metal-painted', [0.6, 1.02, 0.06], { at: [0, 0.57, 0.58], tint: '#aca99b', bevel: 0.025 }); m.box('metal-painted', [0.6, 0.38, 0.06], { at: [0, 1.32, 0.58], tint: '#aca99b', bevel: 0.025 }); for (const y of [0.9, 1.24]) m.box('metal-bare', [0.025, 0.18, 0.04], { at: [-0.23, y, 0.63] }) }) },
  boxes: { size: [1.1, 0.8, 0.8], draw: (m, r) => { for (const [x, y, z] of [[-0.28, 0, 0.32], [0.3, 0, 0.35], [-0.2, 0.36, 0.34]] as const) if (r.chance(0.85)) m.box('canvas', [r.range(0.42, 0.54), 0.36, r.range(0.36, 0.5)], { at: [x, y + 0.18, z], rot: [0, r.range(-0.25, 0.25), 0], tint: r.pick(['#8a7555', '#7d6a4d']), bevel: 0.006 }) } },
  counter: { size: [1.8, 2.1, 0.62], low: 0.92, draw: (m, r) => {
    const t = r.pick(['#d6d0bd', '#b9c4b6', '#cbb99c']), dark = '#5d5a52'
    m.box('wood-painted', [1.78, 0.78, 0.55], { at: [0, 0.47, 0.285], tint: '#a59c86' }); m.box('wood-painted', [1.76, 0.09, 0.5], { at: [0, 0.045, 0.27], tint: dark, bevel: 0 }); m.box('plastic', [1.84, 0.038, 0.62], { at: [0, 0.885, 0.31], tint: '#77716a', bevel: 0.008 })
    for (const [i, x] of [-0.59, 0, 0.59].entries()) thing(m, 0, 0, 0.575, 0.74, [x, 0.1, 0.565], { tint: t, part: i ? [0.02, 0.02, 0.98, 0.98] : [0.98, 0.02, 0.02, 0.98] })
    m.box('wood-painted', [1.78, 0.62, 0.32], { at: [0, 1.79, 0.165], tint: '#a59c86' }); for (const [i, x] of [-0.59, 0, 0.59].entries()) if (r.chance(0.85)) thing(m, 0, 0, 0.575, 0.6, [x, 1.49, 0.33], { tint: t, part: i ? [0.02, 0.02, 0.98, 0.98] : [0.98, 0.02, 0.02, 0.98] })
    m.box('metal-bare', [0.56, 0.012, 0.44], { at: [0.45, 0.908, 0.31], bevel: 0.004 }); m.box('metal-bare', [0.42, 0.006, 0.32], { at: [0.45, 0.916, 0.32], tone: 0.22, bevel: 0 })
    m.fine(() => { m.tube('metal-bare', [[0.45, 0.9, 0.1], [0.45, 1.13, 0.1], [0.45, 1.17, 0.16], [0.45, 1.1, 0.24]], 0.012, { seg: 7 }); pot(m, [-0.55, 0.905, 0.3], 1, '#7d7a72'); bottle(m, [-0.2, 0.905, 0.16], '#4c5a44'); for (let i = 0; i < 5; i++) m.lathe(GLAZE, [[0, 0], [0.07, 0.004], [0.115, 0.018], [0.11, 0.022], [0, 0.012]], { at: [0.02, 0.906 + i * 0.009, 0.36], seg: 16, tint: '#b9b6aa' }); if (r.chance(0.6)) m.box('canvas', [0.16, 0.24, 0.09], { at: [-0.78, 1.02, 0.2], rot: [0, 0.3, 0], tint: '#8a7555', bevel: 0.005 }) })
  } },
  stove: { size: [0.62, 0.92, 0.62], draw: (m) => { m.box('metal-painted', [0.6, 0.86, 0.56], { at: [0, 0.44, 0.29], tint: '#aeaa9d', bevel: 0.01 }); thing(m, 1, 0, 0.6, 0.84, [0, 0.03, 0.573]); m.box('metal-painted', [0.58, 0.012, 0.52], { at: [0, 0.876, 0.29], tint: '#33322f', bevel: 0 }); m.box('metal-painted', [0.6, 0.16, 0.02], { at: [0, 0.95, 0.02], tint: '#a5a194', bevel: 0.006 }); m.fine(() => { for (const x of [-0.14, 0.14]) for (const z of [0.17, 0.41]) m.lathe('metal-rusted', [[0.03, 0], [0.085, 0.006], [0.085, 0.022], [0.07, 0.022], [0.03, 0.012]], { at: [x, 0.88, z], seg: 14, tint: '#3a3632' }); pot(m, [-0.14, 0.9, 0.4], 0.95, '#6a675f') }) } },
  coffee: { size: [1.1, 0.42, 0.6], draw: (m, r) => { const t = r.pick(WOOD); m.box('planks', [1.1, 0.03, 0.6], { at: [0, 0.405, 0.3], tint: t }); for (const x of [-0.48, 0.48]) for (const z of [0.07, 0.53]) leg(m, x, z, 0.39, 0.05, t); m.box('planks', [0.98, 0.016, 0.46], { at: [0, 0.14, 0.3], tint: t, bevel: 0 }); m.fine(() => { m.group({ at: [-0.2, 0.422, 0.32], rot: [-Math.PI / 2, 0, 0.4] }, () => thing(m, 1, 3, 0.36, 0.3, [0, -0.15, 0])); m.lathe(GLAZE, [[0, 0], [0.038, 0], [0.04, 0.09], [0.035, 0.09], [0.034, 0.01], [0, 0.01]], { at: [0.25, 0.42, 0.22], seg: 12, tint: '#a8a598' }); bottle(m, [0.38, 0.42, 0.36], '#4c5a44') }) } },
  radiator: { size: [0.95, 0.68, 0.16], draw: (m) => { m.box('metal-painted', [0.86, 0.54, 0.08], { at: [0, 0.38, 0.07], tint: '#a89f88', tone: 0.6 }); thing(m, 3, 0, 0.92, 0.62, [0, 0.06, 0.125], { part: [0.03, 0.02, 0.97, 0.98] }); m.tube('metal-painted', [[0.46, 0.14, 0.08], [0.6, 0.14, 0.08], [0.6, 0, 0.08]], 0.014, { seg: 6, tint: '#a89f88' }) } },
  books: { size: [1, 1.95, 0.32], draw: (m, r) => rack(m, 1, 1.95, 0.3, 6, r.pick(WOOD), [BOOKS], 0.8, r) },
  binders: { size: [1, 1.95, 0.36], draw: (m, r) => rack(m, 1, 1.95, 0.34, 5, r.pick(['#8b8577', '#75695a']), [BINDERS, BINDERS, BOOKS], 0.8, r) },
  goods: { size: [1.5, 1.95, 0.45], draw: (m, r) => rack(m, 1.5, 1.95, 0.42, 4, null, [CANS, PACKS], 0.78, r) },
  drawers: { size: [0.95, 0.88, 0.46], draw: (m, r) => { m.box('planks', [0.93, 0.8, 0.42], { at: [0, 0.44, 0.22], tint: '#6a4a34' }); m.box('planks', [0.97, 0.025, 0.46], { at: [0, 0.855, 0.23], tint: '#6f4f38' }); thing(m, 2, 3, 0.92, 0.77, [0, 0.06, 0.434]); m.fine(() => { if (r.chance(0.6)) thing(m, 1, 2, 0.24, 0.2, [-0.2, 0.868, 0.2], { rot: [-0.2, 0.3, 0] }); bottle(m, [0.25, 0.868, 0.2], '#6b5a3a') }) } },
  cabinet: { size: [0.5, 1.32, 0.62], draw: (m) => { m.box('metal-painted', [0.48, 1.3, 0.58], { at: [0, 0.65, 0.3], tint: '#777c7e', bevel: 0.006 }); thing(m, 3, 3, 0.47, 1.28, [0, 0.01, 0.594]) } },
  screen: { size: [0.9, 1.05, 0.5], draw: (m, r) => { const t = r.pick(WOOD); m.box('planks', [0.88, 0.03, 0.46], { at: [0, 0.52, 0.24], tint: t }); m.box('planks', [0.84, 0.02, 0.42], { at: [0, 0.16, 0.24], tint: t }); for (const x of [-0.42, 0.42]) m.box('planks', [0.03, 0.52, 0.44], { at: [x, 0.26, 0.23], tint: t }); m.box('plastic', [0.5, 0.42, 0.28], { at: [0, 0.76, 0.24], tint: '#8f8871', bevel: 0.02 }); m.box('plastic', [0.36, 0.32, 0.14], { at: [0, 0.76, 0.08], tint: '#857e69', bevel: 0.03 }); thing(m, 2, 2, 0.56, 0.5, [0, 0.52, 0.384]) } },
  desk: { size: [1.5, 1.15, 0.8], low: 0.76, draw: (m, r, solid, real = m) => {
    const t = r.pick(WOOD), k = r.sign()
    m.box('planks', [1.5, 0.032, 0.78], { at: [0, 0.745, 0.39], tint: t }); m.box('planks', [0.44, 0.7, 0.7], { at: [k * 0.5, 0.37, 0.38], tint: t }); thing(m, 2, 3, 0.43, 0.68, [k * 0.5, 0.04, 0.734]); m.box('planks', [0.03, 0.73, 0.7], { at: [-k * 0.72, 0.365, 0.38], tint: t }); m.box('planks', [0.8, 0.4, 0.018], { at: [-k * 0.3, 0.5, 0.08], tint: t, tone: 0.8, bevel: 0 })
    m.group({ at: [k * 0.18, 0.762, 0.22], rot: [0, r.range(-0.25, 0.25), 0] }, () => { m.box('plastic', [0.4, 0.34, 0.2], { at: [0, 0.2, 0.05], tint: '#8f8871', bevel: 0.02 }); m.box('plastic', [0.28, 0.26, 0.14], { at: [0, 0.2, -0.1], tint: '#857e69', bevel: 0.03 }); thing(m, 2, 2, 0.44, 0.42, [0, 0, 0.153]) })
    m.fine(() => { m.group({ at: [-k * 0.35, 0.764, 0.42], rot: [-Math.PI / 2, 0, r.range(-0.3, 0.3)] }, () => thing(m, 1, 3, 0.46, 0.4, [0, -0.2, 0])); m.box('plastic', [0.42, 0.022, 0.15], { at: [k * 0.16, 0.774, 0.58], rot: [0, r.range(-0.1, 0.1), 0], tint: '#8a836f', bevel: 0.004 }); m.lathe(GLAZE, [[0, 0], [0.038, 0], [0.04, 0.09], [0.035, 0.09], [0.034, 0.01], [0, 0.01]], { at: [-k * 0.05, 0.762, 0.5], seg: 12, tint: '#8d8a80' }) }); const turn = Math.PI + r.range(-0.6, 0.6), down = r.chance(0.25); chair(real, [-k * 0.2, 0, down ? 0.9 : 0.74], turn, down, r, solid)
  } },
  bed: { size: [2.05, 0.95, 1.05], low: 0.55, draw: (m, r) => { const t = r.pick(WOOD); for (const x of [-1, 1]) { m.box('planks', [0.045, x < 0 ? 0.95 : 0.6, 1], { at: [x * 0.99, x < 0 ? 0.475 : 0.3, 0.52], tint: t }) } for (const z of [0.05, 0.99]) m.box('planks', [1.94, 0.17, 0.03], { at: [0, 0.3, z], tint: t }); m.box('planks', [1.94, 0.02, 0.92], { at: [0, 0.3, 0.52], tint: t, tone: 0.6, bevel: 0 }); m.group({ at: [0, 0.31, 0.06] }, () => PIECES.mattress!.draw(m, r)); m.box('fabric', [0.4, 0.12, 0.62], { at: [-0.72, 0.58, 0.5], rot: [0, r.range(-0.2, 0.2), 0.12], tint: '#a7a08f', bevel: 0.05 }) } },
  armchair: { size: [0.95, 0.85, 0.88], draw: (m, r) => { const t = r.pick(['#6a5548', '#5c5f52', '#6b4f3c', '#59606a']), soft = (at: Vec3, s: Vec3, rot: Vec3 = [0, 0, 0]) => m.box('fabric', s, { at, rot, tint: t, tone: r.range(0.85, 1.05), bevel: 0.06 }); soft([0, 0.22, 0.45], [0.9, 0.32, 0.8]); soft([0, 0.58, 0.14], [0.7, 0.62, 0.22], [-0.14, 0, 0]); for (const x of [-0.37, 0.37]) soft([x, 0.42, 0.45], [0.18, 0.48, 0.8]); soft([0, 0.44, 0.5], [0.56, 0.16, 0.6], [0.04, 0, 0]) } },
  till: { size: [1.9, 1.05, 0.66], draw: (m, r) => { m.box('wood-painted', [1.88, 0.94, 0.56], { at: [0, 0.47, 0.32], tint: r.pick(['#7f8a80', '#8d7a63', '#8a8577']) }); for (const x of [-0.62, 0, 0.62]) m.box('wood-painted', [0.56, 0.7, 0.02], { at: [x, 0.48, 0.61], tint: '#9a927f', bevel: 0.008 }); m.box('planks', [1.94, 0.035, 0.66], { at: [0, 0.957, 0.33], tint: '#6f604f' }); m.fine(() => { m.box('plastic', [0.36, 0.16, 0.34], { at: [0.5, 1.05, 0.34], tint: '#6d6a60', bevel: 0.015 }); m.box('plastic', [0.34, 0.14, 0.05], { at: [0.5, 1.19, 0.24], rot: [-0.3, 0, 0], tint: '#4b4a45', bevel: 0.008 }); m.group({ at: [-0.3, 0.976, 0.34], rot: [-Math.PI / 2, 0, 0.3] }, () => thing(m, 1, 3, 0.36, 0.3, [0, -0.15, 0])) }) } },
  bench: { size: [2, 0.95, 0.7], draw: (m, r) => { for (const x of [-0.9, 0.9]) for (const z of [0.08, 0.6]) m.box('metal-painted', [0.06, 0.86, 0.06], { at: [x, 0.43, z], tint: '#55585a', bevel: 0 }); m.box('planks', [2, 0.06, 0.7], { at: [0, 0.89, 0.35], tint: '#5f5244' }); m.box('metal-painted', [1.8, 0.03, 0.5], { at: [0, 0.25, 0.35], tint: '#5c5a52', bevel: 0 }); m.fine(() => { m.box('metal-painted', [0.16, 0.14, 0.24], { at: [0.75, 1, 0.55], tint: '#4d5a60' }); for (let i = 0; i < 9; i++) m.box('metal-rusted', [r.range(0.03, 0.09), r.range(0.02, 0.09), r.range(0.1, 0.28)], { at: [r.range(-0.85, 0.5), 0.95, r.range(0.12, 0.6)], rot: [0, r.range(0, 3), 0] }); for (let i = 0; i < 4; i++) m.box('metal-rusted', [r.range(0.2, 0.4), 0.2, 0.3], { at: [-0.7 + i * 0.45, 0.37, 0.35], tint: r.pick(['#6b4a38', '#5c5a52']) }) }) } },
}

/** A Mason that builds nothing. The dice of a piece are thrown with it, so that everything after it stays where it was. */
const mute = (m: Mason): Mason => { const o: Record<string, unknown> = { rng: m.rng, box: () => (m.rng.next(), m.rng.next(), o), group: (_: unknown, fn: (q: unknown) => void) => (fn(o), o), fine: (fn: (q: unknown) => void) => (fn(o), o) }; for (const k of ['quad', 'mesh', 'sheet', 'lathe', 'tube', 'plate', 'lump', 'hull', 'hit']) o[k] = () => o; return o as unknown as Mason }
/** Runs fn with dice of its own. What only decorates must not move what comes after it. */
const apart = (m: Mason, seed: number, fn: (r: Rng) => void) => { const was = m.rng.state; fn(new Rng(seed)); m.rng['s'] = was }
const PAINT = ['#8d9a8c', '#a79f88', '#7f8c93', '#97836b'], SACK = ['#8d7d5e', '#7f7257', '#94866a']
const cup = (m: Mason, at: Vec3, tint: ColorLike = '#a8a598') => m.lathe(GLAZE, [[0, 0], [0.038, 0], [0.04, 0.09], [0.035, 0.09], [0.034, 0.01], [0, 0.01]], { at, seg: 12, tint })
const plate = (m: Mason, at: Vec3) => m.lathe(GLAZE, [[0, 0], [0.07, 0.004], [0.115, 0.018], [0.11, 0.022], [0, 0.012]], { at, seg: 16, tint: '#b9b6aa' })
/** A sheet of paper cut out of the photograph of many. */
const paper = (m: Mason, at: Vec3, turn: number, tint: ColorLike = '#ffffff', w = 0.21, tilt = 0) => m.group({ at, rot: [-Math.PI / 2 + tilt, 0, turn] }, () => thing(m, 1, 3, w, w * 1.4, [0, -w * 0.7, 0], { tint, part: [0.08, 0.38, 0.33, 0.86] }))
/** Open crate of slats, standing on at. */
const crate = (m: Mason, at: Vec3, [w, h, d]: Vec3, turn: number, tint: ColorLike) => m.group({ at, rot: [0, turn, 0] }, () => {
  m.box('planks', [w - 0.03, 0.015, d - 0.03], { at: [0, 0.02, 0], tint, tone: 0.6, bevel: 0 }); m.box('planks', [w - 0.05, h * 0.7, d - 0.05], { at: [0, h * 0.35 + 0.02, 0], tint, tone: 0.16, bevel: 0 })
  for (const x of [-1, 1]) for (const z of [-1, 1]) m.box('planks', [0.035, h, 0.035], { at: [x * (w / 2 - 0.025), h / 2, z * (d / 2 - 0.025)], tint, tone: 0.8, bevel: 0 })
  for (const y of [0.18, 0.5, 0.82]) { for (const z of [-1, 1]) m.box('planks', [w, h * 0.24, 0.012], { at: [0, y * h, z * (d / 2 - 0.004)], tint, bevel: 0 }); for (const x of [-1, 1]) m.box('planks', [0.012, h * 0.24, d - 0.01], { at: [x * (w / 2 - 0.004), y * h, 0], tint, tone: 0.92, bevel: 0 }) }
})
/** A filled sack that has settled. */
const sack = (m: Mason, at: Vec3, [w, h, d]: Vec3, turn: number, tint: ColorLike, s: number) => m.sheet('canvas', 9, 5, (u, v) => { const a = u * Math.PI * 2, q = Math.sin(clamp(v * 1.02) * Math.PI) ** 0.42 * (1 - v * 0.22), k = 1 + noise(Math.cos(a) * 1.6 + s, v * 4, s) * 0.16; return [Math.sin(a) * w / 2 * q * k, v * h, Math.cos(a) * d / 2 * q * k] }, { at, rot: [0, turn, 0], tint, shade: (u, v) => 0.72 + 0.3 * v + noise(u * 7, v * 9 + s, s) * 0.12 })
const door = (m: Mason, x: number, y: number, z: number, w: number, h: number, tint: ColorLike, left: boolean) => thing(m, 0, 0, w, h, [x, y, z], { tint, part: left ? [0.98, 0.02, 0.02, 0.98] : [0.02, 0.02, 0.98, 0.98] })
/** Other pieces of the same size, for the second and the third of a kind in one room. Nobody owns two of the same fridge. */
const TWINS: Record<string, ((m: Mason, r: Rng) => void)[]> = {
  fridge: [(m, r) => { const t = r.pick(['#d3cbb2', '#b7c2b2', '#bfae92']); m.box('wood-painted', [0.6, 1.5, 0.5], { at: [0, 0.75, 0.27], tint: '#9a917b' }); m.box('wood-painted', [0.62, 0.03, 0.56], { at: [0, 1.515, 0.28], tint: '#8a806a', bevel: 0.006 }); door(m, 0, 0.8, 0.525, 0.56, 0.68, t, true); door(m, 0, 0.09, 0.525, 0.56, 0.68, t, true) }],
  stove: [(m) => {
    const t = '#34322f'; m.box('metal-painted', [0.6, 0.72, 0.52], { at: [0, 0.48, 0.3], tint: t, bevel: 0.012 }); for (const x of [-0.24, 0.24]) for (const z of [0.1, 0.5]) m.box('metal-painted', [0.05, 0.13, 0.05], { at: [x, 0.065, z], tint: t, bevel: 0 }); m.box('metal-painted', [0.64, 0.03, 0.6], { at: [0, 0.86, 0.31], tint: '#262523', bevel: 0.008 })
    m.box('metal-painted', [0.24, 0.24, 0.02], { at: [-0.15, 0.66, 0.565], tint: '#3f3c37', bevel: 0.006 }); m.box('metal-painted', [0.24, 0.12, 0.02], { at: [-0.15, 0.42, 0.565], tint: '#3f3c37', bevel: 0.006 }); m.box('metal-painted', [0.26, 0.42, 0.02], { at: [0.14, 0.55, 0.565], tint: '#45413b', bevel: 0.006 })
    m.tube('metal-bare', [[-0.28, 0.82, 0.62], [0.28, 0.82, 0.62]], 0.011, { seg: 6, tint: '#a08a5c' }); m.tube('metal-rusted', [[0.18, 0.86, 0.14], [0.18, 1.36, 0.14], [0.18, 1.45, 0.08], [0.18, 1.45, 0]], 0.055, { seg: 10, tint: '#4a413a' })
    m.fine(() => { for (const [x, z] of [[-0.14, 0.4], [0.14, 0.4]] as const) m.lathe('metal-rusted', [[0, 0.004], [0.1, 0.004], [0.1, 0]], { at: [x, 0.877, z], seg: 16, tint: '#3a3632' }); for (const x of [-0.05, 0.24]) m.box('metal-bare', [0.02, 0.05, 0.025], { at: [x, 0.62, 0.585], tint: '#a08a5c', bevel: 0 }); m.lathe('metal-painted', [[0, 0], [0.1, 0], [0.11, 0.05], [0.06, 0.15], [0.035, 0.16], [0, 0.18]], { at: [-0.14, 0.882, 0.38], seg: 14, tint: '#6b7f86' }); m.tube('metal-painted', [[-0.05, 0.95, 0.4], [0.03, 1.02, 0.42]], 0.014, { seg: 6, tint: '#6b7f86' }) })
  }],
  counter: [(m, r) => {
    // A stone sink on two feet with a curtain in front, plates on boards above it.
    for (const x of [-0.85, 0.85]) m.box('tile', [0.09, 0.72, 0.52], { at: [x, 0.36, 0.28], tint: '#a8a597' }); m.box('tile', [1.8, 0.2, 0.6], { at: [0, 0.82, 0.31], tint: '#b0ac9d', bevel: 0.02 }); m.box('tile', [0.74, 0.012, 0.42], { at: [0.4, 0.917, 0.32], tint: '#8d897c', tone: 0.45, bevel: 0 })
    const s = r.int(1, 99), t = r.pick(['#8a7f66', '#6f7d7c', '#8c6f5f']); m.sheet('canvas', 28, 2, (u, v) => [(u - 0.5) * 1.6, 0.05 + v * 0.68, 0.5 + Math.sin(u * 62 + noise(u * 5, v, s) * 2) * 0.022 * (1.25 - v * 0.7)], { tint: t, shade: (u, v) => 0.72 + 0.2 * Math.sin(u * 62) + v * 0.1 })
    m.tube('metal-bare', [[0.4, 1.3, 0], [0.4, 1.3, 0.14], [0.4, 1.22, 0.2]], 0.014, { seg: 7, tint: '#a08a5c' })
    for (const y of [1.5, 1.86]) { m.box('planks', [1.7, 0.028, 0.24], { at: [0, y, 0.13], tint: '#75654f', bevel: 0.003 }); for (const x of [-0.7, 0.7]) m.box('planks', [0.03, 0.14, 0.2], { at: [x, y - 0.08, 0.11], tint: '#75654f', bevel: 0 }) }
    m.fine(() => { for (let i = 0; i < 7; i++) m.group({ at: [-0.72 + i * 0.2, 1.63, 0.07], rot: [1.32, 0, 0] }, () => plate(m, [0, 0, 0])); for (let i = 0; i < 4; i++) cup(m, [0.1 + i * 0.16, 1.876, 0.13], r.pick(['#a8a598', '#7e8f94', '#a0846a'])); pot(m, [-0.5, 1.876, 0.13], 0.85, '#7d7a72'); m.lathe('metal-painted', [[0, 0], [0.13, 0], [0.19, 0.12], [0.2, 0.12], [0.14, 0.01], [0, 0.012]], { at: [-0.45, 0.92, 0.32], seg: 16, tint: '#a5a89f' }); m.box('canvas', [0.34, 0.03, 0.22], { at: [-0.05, 0.935, 0.3], rot: [0, 0.4, 0], tint: '#9a917f' }) })
  }],
  table: [(m, r) => {
    // Folding table under oilcloth.
    const s = r.int(1, 99), t = r.pick(['#8c4e3e', '#8d8a70', '#87764a']); for (const x of [-0.58, 0.58]) for (const k of [-1, 1]) m.tube('metal-painted', [[x, 0, 0.42 + k * 0.32], [x, 0.72, 0.42 - k * 0.28]], 0.014, { seg: 6, tint: '#5e625f' }); m.box('planks', [1.4, 0.025, 0.72], { at: [0, 0.718, 0.42], tint: WOOD[0]!, bevel: 0 })
    m.sheet('canvas', 12, 8, (u, v) => { const x = (u - 0.5) * 1.72, z = 0.42 + (0.5 - v) * 1.02, ex = Math.max(0, Math.abs(x) - 0.735), ez = Math.max(0, Math.abs(z - 0.42) - 0.395), e = Math.max(ex, ez), fold = Math.sin(x * 17 + z * 13 + s) * 0.012; return [Math.sign(x) * (Math.min(Math.abs(x), 0.735) + ex * 0.16) + (ex ? fold : 0), 0.746 - e * 1.02, 0.42 + Math.sign(z - 0.42) * (Math.min(Math.abs(z - 0.42), 0.395) + ez * 0.16) + (ez ? fold : 0)] }, { tint: t, both: true, shade: (u, v) => 0.86 + 0.16 * noise(u * 5 + s, v * 5, s) })
    m.fine(() => { m.lathe(GLAZE, [[0, 0], [0.06, 0], [0.075, 0.03], [0.14, 0.09], [0.135, 0.092], [0, 0.03]], { at: [-0.1, 0.749, 0.42], seg: 18, tint: '#a7a596' }); m.lathe(GLAZE, [[0, 0], [0.06, 0], [0.08, 0.09], [0.05, 0.17], [0.06, 0.21], [0.052, 0.21], [0.04, 0.17]], { at: [0.42, 0.749, 0.3], seg: 16, tint: '#8f9a9c' }); for (const [i, x, z, t] of [[0, -0.5, 0.34, 0.2], [1, -0.4, 0.52, 1.1]] as const) paper(m, [x, 0.753 + i * 0.004, z], t, i ? '#ffffff' : '#d9cdb0', 0.21); cup(m, [0.2, 0.749, 0.55]) })
  }, (m) => {
    const t = '#a39a84'; for (const x of [-0.64, 0.64]) for (const z of [0.12, 0.7]) m.box('wood-painted', [0.075, 0.72, 0.075], { at: [x, 0.36, z], tint: t, bevel: 0.006 }); m.box('wood-painted', [1.36, 0.16, 0.6], { at: [0, 0.63, 0.41], tint: t, bevel: 0 }); m.box('planks', [1.5, 0.04, 0.82], { at: [0, 0.74, 0.41], tint: '#8a7a62' })
    m.fine(() => { for (const x of [-0.32, 0.32]) { m.box('wood-painted', [0.5, 0.11, 0.015], { at: [x, 0.63, 0.715], tint: '#aba28c', bevel: 0.004 }); m.box('metal-bare', [0.09, 0.016, 0.03], { at: [x, 0.63, 0.735], bevel: 0 }) } m.box('planks', [0.42, 0.025, 0.28], { at: [-0.35, 0.773, 0.42], rot: [0, 0.2, 0], tint: '#a08c6c', bevel: 0.004 }); m.lathe('metal-painted', [[0, 0], [0.15, 0], [0.21, 0.13], [0.22, 0.13], [0.16, 0.01], [0, 0.012]], { at: [0.3, 0.762, 0.4], seg: 18, tint: '#a5a89f' }); bottle(m, [0.02, 0.76, 0.24], '#5a4a30'); cup(m, [-0.08, 0.76, 0.56], '#7e8f94') })
  }],
  drawers: [(m, r) => {
    const t = r.pick(PAINT); m.box('wood-painted', [0.93, 0.82, 0.42], { at: [0, 0.43, 0.22], tint: t }); m.box('planks', [0.97, 0.03, 0.46], { at: [0, 0.855, 0.23], tint: '#6f604f' }); for (const k of [-1, 1]) door(m, k * 0.225, 0.06, 0.434, 0.44, 0.58, '#cfc7b1', k < 0); for (const k of [-1, 1]) { m.box('wood-painted', [0.43, 0.14, 0.016], { at: [k * 0.225, 0.74, 0.438], tint: t, bevel: 0.005 }); m.box('metal-bare', [0.08, 0.016, 0.03], { at: [k * 0.225, 0.74, 0.455], bevel: 0 }) }
    m.fine(() => { m.lathe(GLAZE, [[0, 0], [0.09, 0], [0.18, 0.1], [0.19, 0.1], [0.1, 0.01], [0, 0.014]], { at: [-0.15, 0.872, 0.23], seg: 18, tint: '#b3b0a3' }); m.lathe(GLAZE, [[0, 0], [0.06, 0], [0.085, 0.09], [0.05, 0.19], [0.065, 0.24], [0.055, 0.24], [0.04, 0.19]], { at: [0.24, 0.872, 0.22], seg: 16, tint: '#b3b0a3' }) })
  }, (m) => {
    // Two trunks, one on the other.
    for (const [y, w, h, t] of [[0, 0.93, 0.48, '#5a4a3a'], [0.485, 0.82, 0.36, '#4d5650']] as const) { m.box('canvas', [w, h, 0.42], { at: [0, y + h / 2, 0.23], tint: t, bevel: 0.012 }); for (const x of [-0.3, 0.3]) m.box('planks', [0.05, h + 0.012, 0.436], { at: [x * w, y + h / 2, 0.23], tint: '#6f5b44', bevel: 0 }); m.box('metal-bare', [w + 0.006, 0.02, 0.428], { at: [0, y + h * 0.68, 0.23], tint: '#7b6f55', bevel: 0 }); m.box('metal-bare', [0.07, 0.08, 0.02], { at: [0, y + h * 0.66, 0.445], tint: '#8d7c58', bevel: 0.003 }) }
  }],
  radiator: [(m) => { m.box('metal-painted', [0.9, 0.56, 0.1], { at: [0, 0.36, 0.08], tint: '#a19a88', bevel: 0.012 }); m.box('metal-painted', [0.84, 0.015, 0.075], { at: [0, 0.645, 0.08], tint: '#a19a88', tone: 0.3, bevel: 0 }); m.fine(() => { for (let i = 0; i < 17; i++) m.box('metal-painted', [0.018, 0.46, 0.012], { at: [-0.4 + i * 0.05, 0.35, 0.134], tint: '#aba493', bevel: 0 }) }); m.tube('metal-painted', [[0.44, 0.14, 0.08], [0.56, 0.14, 0.08], [0.56, 0, 0.08]], 0.014, { seg: 6, tint: '#a89f88' }) }],
  sofa: [(m, r) => {
    const t = r.pick(WOOD), c = r.pick(['#6b4f43', '#4f5d5c', '#75694c']); for (const x of [-0.92, 0.92]) { for (const z of [0.08, 0.82]) m.box('planks', [0.055, z < 0.4 ? 0.8 : 0.58, 0.055], { at: [x, z < 0.4 ? 0.4 : 0.29, z], tint: t }); m.box('planks', [0.08, 0.035, 0.84], { at: [x, 0.59, 0.45], tint: t }); m.box('planks', [0.03, 0.09, 0.76], { at: [x, 0.3, 0.45], tint: t, bevel: 0 }) }
    for (const y of [0.45, 0.6, 0.75]) m.box('planks', [1.8, 0.07, 0.022], { at: [0, y, 0.07], rot: [-0.12, 0, 0], tint: t, bevel: 0 }); m.box('planks', [1.8, 0.09, 0.03], { at: [0, 0.27, 0.82], tint: t }); m.box('planks', [1.8, 0.02, 0.72], { at: [0, 0.29, 0.45], tint: t, tone: 0.6, bevel: 0 })
    for (const x of [-0.6, 0, 0.6]) { m.box('fabric', [0.57, 0.13, 0.7], { at: [x, 0.37, 0.47], rot: [r.range(-0.02, 0.04), r.range(-0.05, 0.05), 0], tint: c, tone: r.range(0.85, 1.05), bevel: 0.045 }); m.box('fabric', [0.55, 0.42, 0.13], { at: [x, 0.6, 0.17], rot: [-0.22, r.range(-0.06, 0.06), r.range(-0.06, 0.06)], tint: c, tone: r.range(0.85, 1.05), bevel: 0.045 }) }
  }],
  armchair: [(m, r) => {
    const t = r.pick(WOOD), c = r.pick(['#75694c', '#6b4f43', '#5b6654']); for (const x of [-0.4, 0.4]) { m.box('planks', [0.05, 0.56, 0.05], { at: [x, 0.28, 0.78], tint: t }); m.box('planks', [0.05, 0.86, 0.05], { at: [x, 0.42, 0.12], rot: [-0.1, 0, 0], tint: t }); m.box('planks', [0.085, 0.03, 0.8], { at: [x, 0.575, 0.45], tint: t }) }
    m.box('planks', [0.78, 0.08, 0.03], { at: [0, 0.31, 0.77], tint: t }); m.box('planks', [0.78, 0.02, 0.66], { at: [0, 0.31, 0.45], tint: t, tone: 0.6, bevel: 0 }); m.box('fabric', [0.7, 0.14, 0.66], { at: [0, 0.4, 0.47], rot: [0.03, r.range(-0.05, 0.05), 0], tint: c, bevel: 0.05 }); m.box('fabric', [0.68, 0.5, 0.14], { at: [0, 0.65, 0.2], rot: [-0.24, 0, r.range(-0.05, 0.05)], tint: c, tone: 0.92, bevel: 0.05 })
  }],
  screen: [(m, r) => {
    // A wireless as large as a chest, with a lamp on it.
    const t = r.pick(['#6a4a34', '#75573c']); m.box('planks', [0.88, 0.62, 0.42], { at: [0, 0.43, 0.23], tint: t }); for (const x of [-0.38, 0.38]) for (const z of [0.07, 0.4]) leg(m, x, z, 0.13, 0.045, t); m.box('canvas', [0.42, 0.3, 0.012], { at: [-0.19, 0.36, 0.443], tint: '#75684e', bevel: 0 }); m.box('canvas', [0.32, 0.3, 0.012], { at: [0.23, 0.36, 0.443], tint: '#75684e', bevel: 0 }); m.box('plastic', [0.78, 0.1, 0.012], { at: [0, 0.62, 0.443], tint: '#b3a783', bevel: 0 })
    m.fine(() => { for (const x of [-0.33, -0.22, 0.22, 0.33]) m.group({ at: [x, 0.545, 0.44], rot: [Math.PI / 2, 0, 0] }, () => m.lathe('plastic', [[0.024, 0], [0.02, 0.025], [0, 0.027]], { seg: 10, tint: '#3a3128' })); m.lathe(GLAZE, [[0, 0], [0.075, 0], [0.06, 0.04], [0.02, 0.09], [0.014, 0.17]], { at: [-0.24, 0.742, 0.22], seg: 14, tint: '#7e8f94' }); const p: P2[] = [[0.15, 0.13], [0.09, 0.3]]; for (const l of [p, p.slice().reverse()]) m.lathe('fabric', l, { at: [-0.24, 0.742, 0.22], seg: 16, tint: '#a8926c' }); cup(m, [0.2, 0.742, 0.24]) })
  }],
  bed: [(m, r) => {
    const t = '#4b4d4b', s = r.int(1, 99); for (const [x, h] of [[-0.98, 0.95], [0.98, 0.72]] as const) { m.tube('metal-painted', [[x, 0, 0.06], [x, h - 0.12, 0.06], [x, h, 0.18], [x, h, 0.86], [x, h - 0.12, 0.98], [x, 0, 0.98]], 0.019, { seg: 8, tint: t }); for (let i = 1; i < 6; i++) m.tube('metal-painted', [[x, 0.3, 0.06 + i * 0.153], [x, h - 0.01, 0.06 + i * 0.153]], 0.008, { seg: 5, tint: t }) } for (const z of [0.08, 0.96]) m.box('metal-painted', [1.94, 0.05, 0.03], { at: [0, 0.32, z], tint: t, bevel: 0 })
    m.sheet('fabric', 16, 9, (u, v) => { const k = clamp(Math.min(Math.min(u, 1 - u) * 10, Math.min(v, 1 - v) * 12)); return [(u - 0.5) * 1.92, 0.33 + 0.19 * k ** 0.5 + noise(u * 5 + s, v * 4, s) * 0.02 * k, 0.07 + (1 - v) * 0.9] }, { tint: '#97917f', shade: (u, v) => 0.8 + 0.3 * noise(u * 3 + s, v * 3) })
    m.sheet('fabric', 16, 10, (u, v) => { const x = -0.3 + u * 1.22, z = 1.08 - v * 1.06, hang = Math.max(0, z - 0.97); return [x, (hang ? 0.545 - hang * 2.2 : 0.555) + noise(x * 5, z * 5 + s, s) * 0.02 + Math.abs(noise(u * 7 + s, v * 3, s)) * 0.03, hang ? 0.99 + noise(u * 9, v * 9, s) * 0.012 : z] }, { tint: r.pick(['#6d6350', '#58635f', '#74564a']), both: true, shade: (u, v) => 0.84 + 0.16 * Math.sin(u * 30) * (u < 0.24 ? 1 : 0) })
    m.box('fabric', [0.38, 0.13, 0.6], { at: [-0.72, 0.58, 0.52], rot: [0, r.range(-0.15, 0.15), 0.1], tint: '#a7a08f', bevel: 0.05 })
  }],
  cupboard: [(m, r) => {
    const t = r.pick(PAINT); m.box('wood-painted', [1.08, 1.62, 0.5], { at: [0, 0.87, 0.26], tint: t }); m.box('wood-painted', [1.02, 0.07, 0.46], { at: [0, 0.035, 0.25], tint: '#5d5a52', bevel: 0 }); m.box('wood-painted', [1.12, 0.05, 0.55], { at: [0, 1.7, 0.275], tint: t }); for (const k of [-1, 1]) for (const [y, h] of [[0.12, 0.62], [0.78, 0.86]] as const) door(m, k * 0.262, y, 0.514, 0.5, h, t === PAINT[1] ? '#cfc3a4' : '#bcc2b2', k < 0)
    m.box('canvas', [0.72, 0.2, 0.42], { at: [0.05, 1.825, 0.26], rot: [0, 0.12, 0], tint: '#6d5642', bevel: 0.02 })
  }],
  books: [(m, r) => {
    const t = r.pick(WOOD); m.group({ at: [0, 0.72, 0] }, () => rack(m, 1, 1.23, 0.26, 3, t, [BOOKS], 0.4, r)); m.box('planks', [0.98, 0.72, 0.32], { at: [0, 0.37, 0.16], tint: t }); m.box('planks', [1.02, 0.03, 0.34], { at: [0, 0.74, 0.17], tint: t }); for (const k of [-1, 1]) door(m, k * 0.24, 0.05, 0.326, 0.46, 0.64, '#8d7354', k < 0)
    m.fine(() => { m.lathe(GLAZE, [[0, 0], [0.05, 0], [0.085, 0.09], [0.04, 0.2], [0.05, 0.23], [0.04, 0.2]], { at: [-0.3, 0.756, 0.2], seg: 14, tint: '#6f8286' }); for (let i = 0; i < 4; i++) m.box('fabric', [0.2, 0.034, 0.15], { at: [0.28, 0.775 + i * 0.035, 0.2], rot: [0, r.range(-0.3, 0.3), 0], tint: r.pick(['#5e3f35', '#3f4f48', '#6a5c42']), bevel: 0.003 }) })
  }],
  binders: [(m, r) => {
    // Cupboard with a rolling front that stuck half way.
    const t = '#8b8373'; for (const k of [-1, 1]) m.box('planks', [0.035, 1.93, 0.34], { at: [k * 0.48, 0.965, 0.17], tint: t }); for (const y of [0.05, 0.5, 0.95, 1.92]) m.box('planks', [0.93, 0.03, 0.33], { at: [0, y, 0.17], tint: t }); m.box('planks', [0.94, 1.9, 0.012], { at: [0, 0.96, 0.01], tint: t, tone: 0.35, bevel: 0 })
    for (const y of [0.07, 0.52]) for (const x of [-0.31, 0, 0.31]) if (r.chance(0.8)) thing(m, 1, 1, 0.3, 0.38, [x, y, 0.22], { tone: r.range(0.75, 1), part: r.chance(0.5) ? [0.965, 0.06, 0.035, 0.93] : [0.035, 0.06, 0.965, 0.93] }); for (let i = 0; i < 17; i++) m.box('planks', [0.925, 0.05, 0.016], { at: [0, 1.0 + i * 0.054, 0.31], tint: t, tone: i % 2 ? 0.95 : 1.05, bevel: 0 }); m.box('metal-bare', [0.16, 0.02, 0.03], { at: [0, 1, 0.33], bevel: 0 })
  }],
  cabinet: [(m) => {
    const t = '#66705f'; m.box('metal-painted', [0.48, 1.3, 0.56], { at: [0, 0.66, 0.29], tint: t, bevel: 0.006 }); for (const k of [-1, 1]) { m.box('metal-painted', [0.225, 1.2, 0.016], { at: [k * 0.117, 0.67, 0.575], tint: t, bevel: 0.005 }); m.fine(() => { for (const y of [0.24, 0.28, 0.32, 1.04, 1.08, 1.12]) m.box('metal-painted', [0.12, 0.012, 0.006], { at: [k * 0.117, y, 0.584], tint: '#1c1e1a', bevel: 0 }); m.box('metal-bare', [0.02, 0.09, 0.025], { at: [k * 0.03, 0.72, 0.59], bevel: 0 }) }) }
  }, (m) => { m.box('planks', [0.48, 1.3, 0.56], { at: [0, 0.66, 0.29], tint: '#6a4a34' }); for (const y of [0.03, 0.67]) thing(m, 2, 3, 0.46, 0.62, [0, y, 0.574]) }],
  desk: [(m, r) => {
    const t = '#5e6961', k = r.sign(); m.box('metal-painted', [1.5, 0.04, 0.78], { at: [0, 0.742, 0.39], tint: t, bevel: 0.008 }); for (const x of [-0.52, 0.52]) { m.box('metal-painted', [0.4, 0.66, 0.68], { at: [x, 0.39, 0.38], tint: t }); thing(m, 3, 3, 0.39, 0.64, [x, 0.07, 0.724], { tint: '#d9e4d2' }) } m.box('metal-painted', [0.64, 0.46, 0.016], { at: [0, 0.48, 0.1], tint: t, tone: 0.8, bevel: 0 })
    m.group({ at: [0.02, 0.764, 0.4], rot: [0, k * 0.12, 0] }, () => { m.box('plastic', [0.36, 0.07, 0.34], { at: [0, 0.04, 0.02], tint: '#33342f', bevel: 0.012 }); m.box('plastic', [0.32, 0.1, 0.16], { at: [0, 0.11, -0.06], tint: '#33342f', bevel: 0.02 }); m.fine(() => { m.group({ at: [0, 0.165, -0.06], rot: [0, 0, Math.PI / 2] }, () => m.lathe('rubber', [[0.024, -0.2], [0.024, 0.2]], { seg: 10 })); m.group({ at: [0, 0.16, -0.075], rot: [-0.25, 0, 0] }, () => thing(m, 1, 3, 0.21, 0.24, [0, 0, 0], { part: [0.08, 0.38, 0.33, 0.8] })); for (let i = 0; i < 4; i++) m.box('plastic', [0.28, 0.012, 0.025], { at: [0, 0.082 - i * 0.006, 0.07 + i * 0.032], tint: '#8d897c', bevel: 0 }) }) })
    m.fine(() => { m.tube('metal-painted', [[k * 0.6, 0.77, 0.2], [k * 0.6, 1.02, 0.14], [k * 0.52, 1.12, 0.3]], 0.01, { seg: 6, tint: '#3c4a42' }); m.lathe('metal-painted', [[0.03, 0.06], [0.1, 0], [0.095, 0], [0.028, 0.055]], { at: [k * 0.5, 1.06, 0.33], seg: 14, tint: '#3c4a42' }); m.lathe('metal-painted', [[0.09, 0], [0.09, 0.018], [0, 0.02]], { at: [k * 0.6, 0.762, 0.2], seg: 14, tint: '#3c4a42' }); for (let i = 0; i < 5; i++) paper(m, [-k * 0.5 + r.range(-0.08, 0.08), 0.764 + i * 0.0015, 0.42 + r.range(-0.1, 0.1)], r.range(-0.6, 0.6), r.pick(['#ffffff', '#e6dfc8'])) })
  }, (m, r) => {
    const t = r.pick(WOOD); for (const x of [-0.52, 0.52]) { for (const z of [0.1, 0.68]) for (const k of [-1, 1]) m.box('planks', [0.04, 0.72, 0.045], { at: [x + k * 0.08, 0.36, z], rot: [0, 0, k * 0.2], tint: t, bevel: 0 }); m.box('planks', [0.1, 0.05, 0.72], { at: [x, 0.7, 0.39], tint: t, bevel: 0 }) } m.box('planks', [1.5, 0.03, 0.78], { at: [0, 0.745, 0.39], tint: '#8a7a62' })
    m.fine(() => { m.group({ at: [-0.12, 0.763, 0.4], rot: [-Math.PI / 2, 0, 0.06] }, () => thing(m, 1, 3, 0.7, 0.5, [0, -0.25, 0], { tint: '#dfe3dd' })); for (let i = 0; i < 4; i++) m.tube('canvas', [[0.36 + i * 0.05, 0.79, 0.12], [0.42 + i * 0.04, 0.79, 0.66]], 0.024, { seg: 8, caps: true, tint: r.pick(['#b3a98f', '#a3a494']) }); for (let i = 0; i < 3; i++) thing(m, 1, 1, 0.28, 0.3, [-0.56, 0.764, 0.16 + i * 0.002], { part: [0.02, 0.06, 0.965, 0.93] }); cup(m, [0.2, 0.762, 0.58], '#7e8f94') })
  }],
  goods: [(m, r) => {
    // Bread boards: bare wood, baskets and sacks.
    const t = '#7d6b50'; for (const x of [-0.73, 0, 0.73]) m.box('planks', [0.035, 1.93, 0.4], { at: [x, 0.965, 0.21], tint: t }); for (const y of [0.1, 0.55, 1, 1.45, 1.92]) m.box('planks', [1.48, 0.028, 0.41], { at: [0, y, 0.21], tint: t }); m.box('planks', [1.46, 1.9, 0.012], { at: [0, 0.96, 0.01], tint: t, tone: 0.45, bevel: 0 })
    for (const y of [0.115, 0.565, 1.015, 1.465]) for (const x of [-0.37, 0.36]) { const q = r.next(); if (q < 0.36) crate(m, [x + r.range(-0.04, 0.04), y, 0.22], [0.54, 0.25, 0.32], r.range(-0.06, 0.06), '#8d7a5a'); else if (q < 0.62) for (const e of [-0.15, 0.15]) sack(m, [x + e, y, 0.22], [0.29, r.range(0.24, 0.36), 0.28], r.range(0, 3), r.pick(SACK), r.int(1, 99)); else if (q < 0.86) thing(m, 3, 1, 0.62, 0.4, [x, y, 0.27], { tone: r.range(0.8, 1), part: [0.035, 0.06, 0.965, 0.93] }) }
  }, (m, r) => {
    // Cold case with glass doors and what is left of the bottles.
    const t = r.pick(['#94a3a4', '#a39c86', '#8b9a85']); for (const k of [-1, 1]) m.box('metal-painted', [0.07, 1.93, 0.42], { at: [k * 0.715, 0.965, 0.22], tint: t }); m.box('metal-painted', [1.5, 0.26, 0.44], { at: [0, 1.82, 0.22], tint: t, bevel: 0.02 }); m.box('metal-painted', [1.5, 0.3, 0.43], { at: [0, 0.15, 0.22], tint: t }); m.box('metal-painted', [1.4, 1.5, 0.02], { at: [0, 0.98, 0.03], tint: '#5c625f', tone: 0.5, bevel: 0 })
    for (const y of [0.32, 0.68, 1.04, 1.4]) { m.box('metal-bare', [1.36, 0.012, 0.32], { at: [0, y, 0.2], tone: 0.7, bevel: 0 }); for (let i = 0; i < 10; i++) if (r.chance(0.62)) thing(m, 3, 1, 0.13, 0.29, [-0.6 + i * 0.133, y + 0.007, 0.2 + r.range(-0.05, 0.06)], { tone: r.range(0.7, 1), part: r.chance(0.5) ? [0.835, 0.12, 0.975, 0.93] : [0.7, 0.12, 0.835, 0.93] }) }
    for (const x of [-0.345, 0.345]) { for (const e of [-0.32, 0.32]) m.box('metal-bare', [0.035, 1.4, 0.03], { at: [x + e, 0.99, 0.425], bevel: 0 }); for (const y of [0.31, 1.67]) m.box('metal-bare', [0.67, 0.035, 0.03], { at: [x, y, 0.425], bevel: 0 }) } m.box('metal-bare', [0.02, 0.34, 0.04], { at: [-0.04, 1, 0.455], tint: '#4a4a46', bevel: 0 })
  }, (m, r) => { for (const x of [-0.37, 0.37]) { let y = 0; for (let i = 0; i < 4; i++) { const h = 0.44; crate(m, [x + r.range(-0.02, 0.02), y, 0.225], [0.68, h, 0.42], r.range(-0.03, 0.03), r.pick(['#8d7a5a', '#7b6b52', '#948264'])); y += h + 0.012 } } }, (m, r) => {
    // Cloth by the metre, on rolls.
    for (const x of [-0.73, 0.73]) for (const z of [0.05, 0.4]) m.box('planks', [0.05, 1.93, 0.05], { at: [x, 0.965, z], tint: '#6f604f' }); for (const y of [0.12, 1.1, 1.9]) for (const z of [0.05, 0.4]) m.box('planks', [1.46, 0.06, 0.03], { at: [0, y, z], tint: '#6f604f', bevel: 0 }); m.box('planks', [1.46, 0.03, 0.4], { at: [0, 0.1, 0.22], tint: '#6f604f', bevel: 0 })
    for (let i = 0; i < 9; i++) { const x = -0.6 + i * 0.15 + r.range(-0.02, 0.02), h = r.range(1.35, 1.75), q = r.range(0.055, 0.075); m.tube('fabric', [[x, 0.13, 0.24], [x + r.range(-0.05, 0.05), h, 0.17]], q, { seg: 7, caps: true, tint: r.pick([...CLOTH, '#7a4a3e', '#4d5c66', '#8a8468', '#5f6b52']) }) }
  }],
  boxes: [(m, r) => { crate(m, [-0.27, 0, 0.36], [0.5, 0.34, 0.44], r.range(-0.12, 0.12), '#8d7a5a'); crate(m, [0.3, 0, 0.38], [0.5, 0.34, 0.44], r.range(-0.2, 0.2), '#7b6b52'); crate(m, [-0.2, 0.35, 0.36], [0.5, 0.34, 0.42], r.range(-0.3, 0.3), '#948264') }, (m, r) => { for (const [x, z, h] of [[-0.33, 0.3, 0.62], [0.05, 0.26, 0.7], [0.36, 0.42, 0.52]] as const) sack(m, [x, 0, z], [0.42, h, 0.36], r.range(0, 3), r.pick(SACK), r.int(1, 99)) }, (m, r) => { for (let i = 0; i < 3; i++) { const x = -0.34 + i * 0.3; m.group({ at: [x, 0, 0.3 + r.range(0, 0.1)], rot: [0, r.range(-0.3, 0.3), 0] }, () => { m.box('metal-painted', [0.17, 0.42, 0.34], { at: [0, 0.22, 0], tint: r.pick(['#4d5743', '#5b4b3c']), bevel: 0.025 }); m.tube('metal-painted', [[0, 0.43, -0.1], [0, 0.49, -0.08], [0, 0.49, 0.06], [0, 0.43, 0.08]], 0.012, { seg: 6, tint: '#4d5743' }) }) } m.lathe('metal-rusted', [[0, 0], [0.13, 0], [0.16, 0.3], [0.165, 0.3], [0.13, 0.02], [0, 0.02]], { at: [0.4, 0, 0.42], seg: 16, tint: '#6f665a' }) }],
  shelf: [(m, r) => {
    const t = '#6f604f'; for (const x of [-0.77, 0.77]) m.box('planks', [0.04, 1.88, 0.4], { at: [x, 0.94, 0.21], tint: t }); for (const y of [0.12, 0.6, 1.08, 1.56, 1.87]) m.box('planks', [1.52, 0.032, 0.4], { at: [0, y, 0.21], tint: t }); for (const [a, b] of [[0.14, 1.86]] as const) m.box('planks', [1.5, 0.05, 0.012], { at: [0, (a + b) / 2, 0.012], rot: [0, 0, 0.72], tint: t, bevel: 0 })
    m.fine(() => { for (const y of [0.136, 0.616, 1.096]) for (let x = -0.64; x < 0.66; x += r.range(0.17, 0.32)) if (r.chance(0.8)) { const q = r.range(0.06, 0.085), h = r.range(0.12, 0.24), c = r.pick(['#8f8a7c', '#77503e', '#5a6a70', '#8d7f4e', '#5f6b52']); m.lathe('metal-painted', [[q, 0], [q, h], [q * 0.94, h], [q * 0.94, h - 0.008], [0, h - 0.008]], { at: [x, y, 0.2 + r.range(-0.06, 0.06)], seg: 12, tint: c }) } for (let i = 0; i < 3; i++) m.tube('rubber', Array.from({ length: 13 }, (_, k): Vec3 => [-0.4 + i * 0.36 + Math.cos(k / 2) * 0.13, 1.6 + i * 0.012, 0.22 + Math.sin(k / 2) * 0.13]), 0.011, { seg: 5, tint: r.pick(['#3b3a37', '#6a5a35', '#4c5a4a']) }) })
  }, (m, r) => { for (let i = 0; i < 3; i++) { const x = -0.53 + i * 0.53, t = ['#5f6b6e', '#5f6b6e', '#66705f'][i]!; m.box('metal-painted', [0.52, 1.88, 0.43], { at: [x, 0.94, 0.22], tint: t, bevel: 0.006 }); m.box('metal-painted', [0.47, 1.74, 0.016], { at: [x, 0.95, 0.44], rot: [0, 0, 0], tint: t, tone: r.range(0.85, 1.1), bevel: 0.005 }); m.fine(() => { for (const y of [0.24, 0.29, 0.34, 1.56, 1.61, 1.66]) m.box('metal-painted', [0.24, 0.014, 0.006], { at: [x, y, 0.449], tint: '#1b1d1c', bevel: 0 }); m.box('metal-bare', [0.025, 0.11, 0.03], { at: [x + 0.18, 0.98, 0.455], bevel: 0 }) }) } }],
  till: [(m, r) => {
    const t = '#6f604f'; m.box('planks', [1.88, 0.34, 0.6], { at: [0, 0.17, 0.33], tint: t }); m.box('planks', [1.94, 0.035, 0.66], { at: [0, 0.957, 0.33], tint: t }); for (const x of [-0.92, 0, 0.92]) for (const z of [0.06, 0.61]) m.box('metal-bare', [0.03, 0.6, 0.03], { at: [x, 0.64, z], bevel: 0 }); m.box('planks', [1.82, 0.018, 0.5], { at: [0, 0.64, 0.33], tint: t, bevel: 0 }); m.box('planks', [1.84, 0.58, 0.012], { at: [0, 0.64, 0.05], tint: t, tone: 0.5, bevel: 0 })
    for (const y of [0.345, 0.655]) for (let i = 0; i < 6; i++) if (r.chance(0.72)) { const [c, l] = r.pick([CANS, PACKS]); thing(m, c, l, 0.3, 0.27, [-0.76 + i * 0.304, y, 0.42], { tone: r.range(0.75, 1), part: [0.035, 0.06, 0.965, 0.93] }) }
    m.fine(() => { m.box('metal-painted', [0.26, 0.1, 0.24], { at: [0.45, 1.025, 0.32], tint: '#8a3f35', bevel: 0.015 }); m.lathe('metal-bare', [[0, 0], [0.12, 0.01], [0.14, 0.03]], { at: [0.45, 1.08, 0.32], seg: 16 }); paper(m, [-0.4, 0.977, 0.36], 0.4) })
  }],
  bench: [(m, r) => {
    // Two trestles with boards on them and a vice.
    const t = '#756449'; for (const x of [-0.72, 0.72]) for (const k of [-1, 1]) { for (const e of [-1, 1]) m.box('planks', [0.05, 0.84, 0.05], { at: [x + e * 0.1, 0.42, 0.35 + k * 0.22], rot: [-k * 0.16, 0, -e * 0.1], tint: t, bevel: 0 }) } for (const [i, z] of [0.12, 0.35, 0.58].entries()) m.box('planks', [2, 0.045, 0.215], { at: [r.range(-0.02, 0.02), 0.87, z], rot: [0, r.range(-0.01, 0.01), 0], tint: ['#7d6c52', '#6e5e47', '#84735a'][i]! })
    m.group({ at: [-0.62, 0.893, 0.52] }, () => { m.box('metal-painted', [0.16, 0.06, 0.16], { at: [0, 0.03, 0], tint: '#3f4d55' }); m.box('metal-painted', [0.1, 0.1, 0.2], { at: [0, 0.1, 0.02], tint: '#3f4d55' }); m.box('metal-bare', [0.16, 0.05, 0.03], { at: [0, 0.16, 0.12] }); m.tube('metal-bare', [[-0.09, 0.1, 0.17], [0.09, 0.1, 0.17]], 0.009, { seg: 6 }) })
    m.fine(() => { m.box('metal-rusted', [0.42, 0.24, 0.3], { at: [0.3, 1.01, 0.32], rot: [0, 0.2, 0], tint: '#5a5148', bevel: 0.02 }); for (const x of [0.18, 0.3, 0.42]) m.lathe('metal-rusted', [[0.045, 0], [0.045, 0.06], [0.03, 0.06], [0.03, 0]], { at: [x, 1.13, 0.32], seg: 10, tint: '#6b5a4c' }); for (let i = 0; i < 6; i++) m.box('planks', [r.range(0.03, 0.12), 0.02, r.range(0.05, 0.2)], { at: [r.range(-0.3, 0.05), 0.905, r.range(0.12, 0.6)], rot: [0, r.range(0, 3), 0], tint: '#93805f', bevel: 0 }) })
    m.box('planks', [1.5, 0.05, 0.2], { at: [0.1, 0.05, 0.3], rot: [0, 0.04, 0], tint: '#84735a' }); m.box('planks', [1.3, 0.05, 0.16], { at: [0, 0.1, 0.32], rot: [0, -0.06, 0], tint: '#7d6c52' })
  }],
}
/** What stands in a room so far, and the next piece of a kind: the same one is never drawn twice before all others had their turn. */
function piece(m: Mason, k: string, r: Rng, solid: boolean, had: Map<string, number>, seed: number) {
  const n = had.get(k) ?? 0, P = PIECES[k]!, others = TWINS[k] ?? [], i = n % (others.length + 1); had.set(k, n + 1)
  // A second one of the first look comes with dice of its own as well, so only its colours and contents differ.
  if (!i) P.draw(m, r, solid); else { P.draw(mute(m), r, solid, m); apart(m, seed + n * 31, (q) => others[i - 1]!(m, q)) }
}
/** Kinds of furniture and how many looks each has. */
export const looks = () => Object.fromEntries(Object.keys(PIECES).map((k) => [k, 1 + (TWINS[k]?.length ?? 0)]))

/** What stands in a room, most important first. */
const FURNITURE: Record<RoomKind, string[]> = {
  kitchen: ['counter', 'stove', 'fridge', 'table', 'radiator', 'drawers'], living: ['sofa', 'books', 'screen', 'armchair', 'radiator', 'drawers', 'table'], bedroom: ['bed', 'cupboard', 'drawers', 'radiator', 'armchair', 'books'],
  office: ['desk', 'binders', 'cabinet', 'desk', 'cabinet', 'radiator', 'binders'], store: ['goods', 'goods', 'boxes', 'shelf', 'boxes', 'goods', 'table'], shop: ['till', 'goods', 'goods', 'goods', 'boxes', 'goods'], work: ['bench', 'shelf', 'boxes', 'bench', 'shelf', 'boxes'],
}
/** Front, back and third room of a storey. */
const HOMES: RoomKind[][] = [['living', 'kitchen', 'bedroom'], ['office', 'store', 'office'], ['kitchen', 'bedroom', 'living'], ['living', 'bedroom', 'office'], ['bedroom', 'kitchen', 'living']]
function finish(kind: RoomKind, s: Interior, r: Rng): Finish {
  const wreck = r.chance(s.damage * 0.22), pale = r.pick(['#b9b5a6', '#b1b9ae', '#bab09b', '#aeb5b7'])
  const f: Finish = kind === 'living' ? { wall: 'wallpaper', tint: r.pick(['#f7eedd', '#dce5d4', '#f4dccb', '#d9e2ea', '#efe3c8']), rim: 0, floor: 'wood-floor', floorTint: r.pick(['#96795d', '#a08565', '#8a705a']), trim: '#a0967f' }
    : kind === 'bedroom' ? { ...(r.chance(0.4) ? { wall: 'wallpaper' as const, tint: r.pick(['#d5e0ea', '#f5ded2', '#e2e8cf']) } : { wall: 'wall' as const, tint: r.pick(['#9fb0b5', '#bcb09b', '#b8a596']) }), rim: 0, floor: 'wood-floor', floorTint: r.pick(['#a08565', '#917658']), trim: '#a0967f' }
    : kind === 'kitchen' ? { wall: 'wall', tint: pale, low: 'tile', lowTint: r.pick(['#a9ada5', '#a3aaa4', '#ada795']), rim: 1.5, floor: 'lino', floorTint: r.pick(['#cfc8b8', '#b4bdb4', '#c4b096']), trim: '#8a8577' }
    : kind === 'office' ? { wall: 'wall', tint: pale, low: 'wall', lowTint: r.pick(['#6d7f7b', '#7a7663', '#6b7480']), rim: 1.2, floor: 'lino', floorTint: r.pick(['#9da39d', '#a79a86']), trim: '#6d6a60' }
    : kind === 'shop' ? { wall: 'wall', tint: pale, low: 'wall', lowTint: r.pick(['#7b8a80', '#8f7d64', '#74808a']), rim: 1, floor: 'tile', floorTint: r.pick(['#9c978a', '#8f8272', '#8a908c']), trim: '#6d6a60' }
    : { wall: kind === 'work' ? 'plaster' : r.pick<Skin>(['plaster', 'concrete', 'brick-red']), tint: '#a8a397', rim: 0, floor: null, trim: '#6d6a60' }
  // Store rooms have bare brick, bleached and dusty.
  if (f.wall === 'brick-red') f.tint = r.pick(['#a08c7b', '#94826f', '#a39382'])
  return wreck && f.wall !== 'concrete' && f.wall !== 'brick-red' ? { ...f, wall: 'plaster-damaged', tint: pale, low: undefined, rim: 0 } : f
}

// ---- Structure --------------------------------------------------------------

/** Concrete steps along +X from x = 0 to run, the wall behind at z = 0. */
function stairs(m: Mason, run: number, rise: number, wide: number, hung: boolean) {
  const n = Math.round(rise / 0.176), dx = run / n, dy = rise / n, line: P2[] = [[0, 0]]
  if (hung) line.push([run, rise - 0.36], [run, rise]); else line.push([run, 0], [run, rise])
  for (let i = n - 1; i >= 0; i--) { line.push([i * dx, (i + 1) * dy]); if (i) line.push([i * dx, i * dy]) }
  m.plate('concrete', line, { at: [0, 0, wide], depth: wide, tint: '#a5a093', back: false })
  m.hit({ kind: 'ramp', size: [wide, rise, run], at: [run / 2, 0, wide / 2], turn: Math.PI / 2, tag: 'concrete' })
  apart(m, 5 + n, (r) => m.fine(() => {
    for (let i = 0; i < n; i++) {
      const x = i * dx, y = (i + 1) * dy
      // A nosing of its own, brighter where feet have worn it, and dirt where they never step.
      m.box('concrete', [0.05, 0.036, wide - 0.012], { at: [x + 0.006, y - 0.014, wide / 2], tint: '#b9b3a4', tone: r.range(0.94, 1.06), bevel: 0.011 })
      if (i < n - 1) m.group({ at: [x + dx, y + 0.004, wide / 2], rot: [-Math.PI / 2, 0, Math.PI / 2] }, () => smear(m, -wide / 2, wide / 2, dx * 0.8, r, { alpha: 0.85, ends: false, run: 0.4 }))
      m.group({ at: [x - 0.004, y - dy, wide / 2], rot: [0, -Math.PI / 2, 0] }, () => smear(m, -wide / 2, wide / 2, dy * 0.8, r, { alpha: 0.6, ends: false, run: 0.5 }))
      for (let k = r.int(0, 3); k > 0; k--) { const s = r.range(0.015, 0.045); m.lump('concrete', [s, s * 0.6, s * 0.8], r.int(1, 9999), { at: [x + dx - r.range(0.02, 0.1), y + s * 0.16, r.chance(0.6) ? r.pick([0.06, wide - 0.08]) + r.range(-0.03, 0.05) : r.range(0.1, wide - 0.1)], rot: [0, r.range(0, 6), 0], tint: r.pick(['#a39a8b', '#8a8073']) }) }
    }
  }))
  // The rail is fixed to the outer side of the steps, so all of their width is free, and it keeps people from walking off them.
  const out = wide + 0.025, rail = (y: number): Vec3[] => [[0.1, 0.18 + y, out], [run, rise + y, out]]
  m.tube('metal-rusted', rail(0.92), 0.02, { seg: 6 })
  m.fine(() => { m.tube('metal-rusted', rail(0.5), 0.012, { seg: 4 }); for (let i = 0; i <= n; i += 2) m.tube('metal-rusted', [[Math.max(0.1, i * dx), i * dy - 0.06, out], [Math.max(0.1, i * dx), i * dy + 1.06, out]], 0.012, { seg: 4 }) })
  for (let i = 0; i < 3; i++) m.hit({ size: [run / 3, ((i + 0.5) / 3) * rise + 1, 0.05], at: [((i + 0.5) / 3) * run, 0, out], tag: 'metal', seeThrough: true })
  return m
}

/** Metres per repeat of the coverings that come as a picture. */
const WIDE: Partial<Record<Skin, number>> = { wallpaper: 1.7, lino: 1.7 }
export const coverUv = (skin: Skin, x: number, y: number): P2 => [x / (WIDE[skin] ?? 1), y / (WIDE[skin] ?? 1)]

/** Thin wall from a to b with one passage, now and then broken through. Each side is covered the way its room is. gap is the middle of the passage, measured from a. */
function partition(m: Mason, { a, b, gap, rough }: Wall, y: number, h: number, rooms: readonly Room[], r: Rng, solid: boolean) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, t = 0.13, g0 = gap - DOOR / 2, g1 = gap + DOOR / 2, top = 2.2, turn = Math.atan2(-(b[1] - a[1]), b[0] - a[0]), tint = '#9b9485'
  m.group({ at: [a[0], y, a[1]], rot: [0, turn, 0] }, () => {
    const door: P2[] = rough ? ragged([[g1, 0], [g1 + 0.12, 1.1], [g1 - 0.15, top + 0.1], [g0 + 0.2, top + 0.25], [g0 - 0.15, 1.2], [g0, 0]], 0.18, 0.05, r, (p, q) => p[1] === 0 && q[1] === 0).filter((p, i, l) => i === 0 || i === l.length - 1 || p[1] > 0.01) : [[g1, 0], [g1, top], [g0, top], [g0, 0]]
    m.plate(rough ? 'plaster-damaged' : 'wall', [[0, 0], ...door.slice().reverse(), [L, 0], [L, h], [0, h]], { at: [0, 0, t / 2], depth: t, tint, edge: rough ? 'brick' : 'plaster', edgeTint: rough ? '#83614f' : tint })
    const c0 = g0 - (rough ? 0.4 : 0), c1 = g1 + (rough ? 0.4 : 0), over = top + (rough ? 0.45 : 0)
    for (const side of [1, -1]) for (const q of rooms) {
      // Which stretch of this wall the room touches: its box is laid along the wall.
      const at = (x: number, z: number): P2 => [(x - a[0]) * dx + (z - a[1]) * dz, -(x - a[0]) * dz + (z - a[1]) * dx], [u0, v0] = at(q.rect[0], q.rect[1]), [u1, v1] = at(q.rect[2], q.rect[3]), lo = Math.max(0, Math.min(u0, u1)), hi = Math.min(L, Math.max(u0, u1)), mid = (v0 + v1) / 2
      if (Math.min(Math.abs(v0), Math.abs(v1)) > 0.05 || Math.sign(mid) !== side || hi - lo < 0.1) continue
      const panel = (x0: number, x1: number, y0: number, y1: number) => { if (x1 - x0 < 0.01) return; for (const [skin, tone, p, e] of [[q.low, q.lowTint, y0, Math.min(y1, q.rim)], [q.wall, q.tint, Math.max(y0, q.rim), y1]] as const) { if (!skin || e - p < 0.01) continue; const z = side * (t / 2 + 0.004), w: [number, number] = side > 0 ? [x0, x1] : [x1, x0], [k0, l0] = coverUv(skin, w[0], p), [k1, l1] = coverUv(skin, w[1], e); m.quad(skin, [w[0], p, z], [w[1], p, z], [w[1], e, z], [w[0], e, z], { uv: [k0, l0, k1, l1], tint: tone ?? q.tint }) } }
      panel(lo, Math.min(hi, c0), 0, h); panel(Math.max(lo, c1), hi, 0, h); panel(Math.max(lo, c0), Math.min(hi, c1), over, h)
      m.fine(() => { for (const [p, e] of [[lo, Math.min(hi, g0 - 0.09)], [Math.max(lo, g1 + 0.09), hi]] as const) if (e - p > 0.1) m.box('plastic', [e - p, 0.1, 0.016], { at: [(p + e) / 2, 0.05, side * (t / 2 + 0.01)], tint: q.trim, bevel: 0 }) })
    }
    if (!rough) m.fine(() => { for (const z of [t / 2 + 0.014, -t / 2 - 0.014]) { for (const x of [g0 - 0.04, g1 + 0.04]) m.box('plastic', [0.09, top + 0.08, 0.026], { at: [x, top / 2, z], tint: '#99907f', bevel: 0.004 }); m.box('plastic', [DOOR + 0.18, 0.09, 0.026], { at: [gap, top + 0.045, z], tint: '#99907f', bevel: 0.004 }) } })
    if (solid) { if (g0 > 0.03) m.hit({ size: [g0, h, t], at: [g0 / 2, 0, 0], tag: 'concrete' }); if (L - g1 > 0.03) m.hit({ size: [L - g1, h, t], at: [(L + g1) / 2, 0, 0], tag: 'concrete' }); m.hit({ size: [DOOR, h - top, t], at: [gap, top, 0], tag: 'concrete' }) }
  })
}

/** Open roof frame of a shed: a truss every few metres over columns. */
function trusses(m: Mason, s: Interior) {
  const rise = s.d * 0.17, n = Math.max(2, Math.round(s.w / 4.5)), half = s.d / 2 - s.thick - 0.1, tint = '#5f5a52', bar = (a: Vec3, b: Vec3, w = 0.07) => { const dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dy, dz); m.box('metal-rusted', [w, w, l], { at: [a[0], (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rot: [-Math.atan2(dy, dz), 0, 0], tint, bevel: 0 }) }
  // Over a gate or a door a post hangs from its beam down to the lintel instead of standing in the way.
  const over = (x: number, k: number) => Math.max(0, ...s.openings.filter((o) => o.way && !(o.side % 2)).map((o) => { const p = inward(s, o.side, o.x); return p.z * k > 0 && Math.abs(p.x - x) < o.w / 2 + 0.12 ? o.y + o.h : 0 }))
  for (let i = 0; i <= n; i++) {
    const x = clamp((i / n - 0.5) * s.w, -s.w / 2 + s.thick + 0.12, s.w / 2 - s.thick - 0.12), y = s.top - 0.15, up = (z: number) => s.top - 0.1 + rise * (1 - Math.abs(z) / (s.d / 2))
    for (const k of [-1, 1]) { const low = over(x, k), h = y - low, c = low + h / 2; m.box('metal-painted', [0.2, h, 0.02], { at: [x, c, k * half + 0.09], tint, bevel: 0 }); m.box('metal-painted', [0.2, h, 0.02], { at: [x, c, k * half - 0.09], tint, bevel: 0 }); m.box('metal-painted', [0.02, h, 0.18], { at: [x, c, k * half], tint, bevel: 0 }); if (i && i < n) m.hit({ size: [0.2, h, 0.2], at: [x, low, k * half], tag: 'metal' }) }
    bar([x, y, -half], [x, y, half], 0.1); for (const k of [-1, 1]) bar([x, y, k * half], [x, up(0), 0], 0.1)
    for (let q = -3; q <= 3; q++) { const z = (q / 4) * half; bar([x, y, z], [x, up(z), z + 0.001]); if (q < 3) bar([x, y, q < 0 ? z + half / 4 : z], [x, up(q < 0 ? z : z + half / 4), q < 0 ? z : z + half / 4]) }
  }
}

// ---- Plan -------------------------------------------------------------------

/** Decides where stairs and inner walls stand and what each room is. */
export function planRooms(s: Interior, r: Rng): Plan {
  const { storey: tall, thick: t } = s, X = s.w / 2 - t, Z = s.d / 2 - t, total = Math.max(1, Math.round(s.top / tall)), seen = (y: number) => s.open.some(([a, b]) => y >= a - 0.01 && y < b - 0.02)
  // Stairs take the wall where they block no way in.
  const RUN = tall * 1.42, WIDE = 1.52, ways = s.openings.filter((o) => o.way).map((o): Rect => { const p = inward(s, o.side, o.x), q = o.w / 2 + 0.25; return p.ix ? [Math.min(p.x, p.x + p.ix * 1.5), p.z - q, Math.max(p.x, p.x + p.ix * 1.5), p.z + q] : [p.x - q, Math.min(p.z, p.z + p.iz * 1.5), p.x + q, Math.max(p.z, p.z + p.iz * 1.5)] })
  let climb: Climb | null = null
  const storeys: Storey[] = [], plan = (): Plan => ({ climb, ways, storeys, run: RUN, wide: WIDE })
  if (!s.open.length || s.hall) return plan()
  if (s.floors > 1) {
    const box = (x: number, z: number, turn: number, a: number, b: number, c0 = 0, c1 = WIDE): Rect => { const c = Math.cos(turn), n = Math.sin(turn), p = [[a, c0], [b, c0], [a, c1], [b, c1]].map(([u, v]) => [x + u! * c + v! * n, z - u! * n + v! * c]); return [Math.min(...p.map((q) => q[0]!)), Math.min(...p.map((q) => q[1]!)), Math.max(...p.map((q) => q[0]!)), Math.max(...p.map((q) => q[1]!))] }
    // In its own frame the flight climbs along +X with the outer wall behind it.
    let best = 1e9
    for (const [side, len] of [[2, X], [1, Z], [3, Z], [0, X]] as const) for (const q of [0, 1, 0.5]) {
      const land = Math.min(1.65, len - RUN / 2)
      if (land < 1.25) continue
      const turn = side === 2 ? 0 : side === 1 ? -Math.PI / 2 : side === 3 ? Math.PI / 2 : Math.PI, u = -len + land + q * (len * 2 - RUN - land * 2), at: Vec3 = side === 2 ? [u, FLOOR, -Z] : side === 1 ? [X, FLOOR, u] : side === 3 ? [-X, FLOOR, -u] : [-u, FLOOR, Z]
      const whole = box(at[0], at[2], turn, -land, RUN + land), foot = box(at[0], at[2], turn, 0, RUN), hole = box(at[0], at[2], turn, RUN * HEAD, RUN + 0.02, -0.01, WIDE + 0.04)
      let cost = (side === 0 ? 3 : side === 2 ? 0 : 1) + (q === 0.5 ? 0.5 : 0)
      for (const w of ways) if (touch(foot, w)) cost += 20
      if (s.corner && touch(whole, [s.corner.x0, s.corner.z0, s.corner.x1, s.corner.z1])) cost += 30
      if (cost < best) {
        best = cost
        // People need room to step off below, and a way past the rail above.
        climb = { at, turn, foot, hole, whole, ends: [box(at[0], at[2], turn, -land, 0.6, 0, WIDE + 1.25), box(at[0], at[2], turn, -land, RUN + land, 0, WIDE + 1.25)] }
      }
    }
  }
  for (let f = 0; f < total; f++) {
    const y = f ? f * tall : FLOOR, inside = f < s.floors, h = tall - (f ? 0 : FLOOR) - SLAB, stair = f < 2 ? climb as Climb | null : null
    if (!seen(f * tall + 0.5)) continue
    const busy: Rect[] = f ? [] : ways.slice(), gone: Rect | null = s.corner && f * tall > s.corner.y - 0.1 ? [s.corner.x0 - 0.8, s.corner.z0 - 0.8, s.corner.x1 + 0.8, s.corner.z1 + 0.8] : null, posts: Place[] = []
    if (stair) busy.push(stair.whole, stair.ends[f]!)
    if (gone) busy.push(gone)
    if (inside) for (const o of s.openings) if (!o.way && o.y >= f * tall && o.y < (f + 1) * tall && o.h > 0.5) {
      const p = inward(s, o.side, o.x), px = p.x + p.ix * 0.65, pz = p.z + p.iz * 0.65
      if (busy.some((q) => touch([px - 0.3, pz - 0.3, px + 0.3, pz + 0.3], q))) continue
      posts.push({ name: 'window', x: px, y, z: pz, turn: p.turn }); if (r.chance(0.6)) busy.push([px - 0.45, pz - 0.45, px + 0.45, pz + 0.45])
    }
    // Inner walls: one across, and one from it to the front, both between the windows.
    const walls: Wall[] = [], clear = (side: number, v: number) => !s.openings.some((o) => o.side === side && o.y < (f + 1) * tall && o.y + o.h > f * tall && Math.abs((side === 1 || side === 2 ? -1 : 1) * o.x - v) < o.w / 2 + 0.3)
    const wall = (a: P2, b: P2, near: number) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < DOOR + 0.9) return false
      let gap = clamp(near * L, DOOR / 2 + 0.35, L - DOOR / 2 - 0.35)
      const at = (g: number): Rect => { const x = a[0] + ((b[0] - a[0]) * g) / L, z = a[1] + ((b[1] - a[1]) * g) / L; const p = Math.abs(b[0] - a[0]) > 0.1 ? 0.8 : 1.3, q = 2.1 - p; return [x - p, z - q, x + p, z + q] }
      for (let i = 0; i < 12 && stair && touch(at(gap), stair.whole); i++) gap = r.range(DOOR / 2 + 0.35, L - DOOR / 2 - 0.35)
      busy.push(at(gap)); walls.push({ a, b, gap, rough: r.chance(s.damage * 0.35) }); return true
    }
    let areas: Rect[] = [[-X, -Z, X, Z]]
    if (!s.plain && s.d > 6.5 && s.w > 6) {
      let z = NaN
      for (let i = 0; i < 20 && Number.isNaN(z); i++) { const v = r.range(-0.5, 0.18) * Z; if (clear(1, v) && clear(3, v) && !(stair && (touch([-X, v - 0.1, X, v + 0.1], stair.foot, 0.05) || touch([-X, v - 0.1, X, v + 0.1], stair.ends[f]!)))) z = v }
      const cutX = gone && gone[1] < z ? (s.corner!.x0 > 0 - X * 0.5 && s.corner!.x1 > X - 0.5 ? [-X, s.corner!.x0 - 0.3] : [s.corner!.x1 + 0.3, X]) : [-X, X]
      if (!Number.isNaN(z) && wall([cutX[0]!, z], [cutX[1]!, z], r.range(0.2, 0.8))) {
        areas = [[-X, z, X, Z], [-X, -Z, X, z]]
        for (let i = 0; i < 20 && s.w > 8.5; i++) { const x = r.range(-0.45, 0.45) * X; if (clear(0, x) && !(gone && x > gone[0] && x < gone[2]) && !busy.some((q) => touch([x - 0.1, z + 0.05, x + 0.1, Z], q))) { if (wall([x, Z], [x, z], r.range(0.3, 0.7))) areas = [[-X, z, x, Z], [-X, -Z, X, z], [x, z, X, Z]]; break } }
      }
    }
    const kinds = s.plain ? ['work', 'work', 'work'] as const : f === 0 && s.shop ? ['shop', 'store', 'office'] as const : HOMES[(s.seed + f * 2) % HOMES.length]!
    // Where stairs leave no space for a wall across, one runs from the front to the back.
    if (areas.length === 1 && !s.plain && s.w > 7.5) for (let i = 0; i < 30; i++) {
      const x = r.range(-0.4, 0.4) * X, line: Rect = [x - 0.1, -Z, x + 0.1, Z]
      if (!clear(0, x) || !clear(2, x) || (gone && x > gone[0] && x < gone[2]) || ways.some((q) => !f && touch(line, q)) || (stair && (touch(line, stair.foot, 0.05) || touch(line, stair.ends[f]!)))) continue
      if (wall([x, Z], [x, -Z], r.range(0.25, 0.75))) areas = [[-X, -Z, x, Z], [x, -Z, X, Z]]
      break
    }
    storeys.push({ f, y, h, inside, busy, gone, walls, posts, rooms: areas.map((rect, i) => ({ rect, kind: kinds[i]!, ...finish(kinds[i]!, s, r) })) })
  }
  return plan()
}

/** Whether something on the inside of an outer wall, reaching 1 m into the room at x, would stand where people step off the stairs. */
export function blocksStairs(s: Interior, plan: Plan, side: number, x: number) {
  const p = inward(s, side, x), q = 0.25
  return !!plan.climb && touch([Math.min(p.x, p.x + p.ix) - Math.abs(p.iz) * q, Math.min(p.z, p.z + p.iz) - Math.abs(p.ix) * q, Math.max(p.x, p.x + p.ix) + Math.abs(p.iz) * q, Math.max(p.z, p.z + p.iz) + Math.abs(p.ix) * q], plan.climb.ends[0]!)
}

/** What covers the inside of one outer wall. */
export function zonesOf(s: Interior, plan: Plan, side: number): Zone[] {
  const X = s.w / 2 - s.thick, Z = s.d / 2 - s.thick, out: Zone[] = []
  for (const { f, rooms } of plan.storeys) for (const q of rooms) {
    const [x0, z0, x1, z1] = q.rect
    if (side === 0 ? z1 < Z - 0.05 : side === 1 ? x1 < X - 0.05 : side === 2 ? z0 > -Z + 0.05 : x0 > -X + 0.05) continue
    const edge = side % 2 ? Z : X, [a, b] = side === 0 ? [x0, x1] : side === 1 ? [-z1, -z0] : side === 2 ? [-x1, -x0] : [z0, z1], y0 = f * s.storey, y1 = y0 + s.storey, rim = q.low ? y0 + q.rim : y0, u0 = a < -edge + 0.05 ? a - s.thick : a, u1 = b > edge - 0.05 ? b + s.thick : b
    if (q.low) out.push({ x0: u0, x1: u1, y0, y1: rim, skin: q.low, tint: q.lowTint ?? q.tint })
    out.push({ x0: u0, x1: u1, y0: rim, y1, skin: q.wall, tint: q.tint })
  }
  return out
}

// ---- Fitting out ------------------------------------------------------------

/** Builds everything between the outer walls. Returns rooms to stand in and posts behind open windows. */
export function fitOut(m: Mason, s: Interior, plan: Plan, r: Rng): { rooms: Place[]; posts: Place[]; lamps: Place[] } {
  const rooms: Place[] = [], posts: Place[] = [], bulbs: Place[] = [], { storey: tall, thick: t } = s, X = s.w / 2 - t, Z = s.d / 2 - t, all: Rect = [-X, -Z, X, Z], total = Math.max(1, Math.round(s.top / tall)), own = m.paint, { climb, ways, run: RUN, wide: WIDE } = plan
  const seen = (y: number) => s.open.some(([a, b]) => y >= a - 0.01 && y < b - 0.02)
  lying.length = 0
  if (!s.open.length) return { rooms, posts, lamps: bulbs }
  const lamps = s.openings.map((o) => { const p = inward(s, o.side, o.x); return [p.x, o.y + o.h / 2, p.z, Math.sqrt(o.w * o.h)] as const })
  if (s.corner) lamps.push([(s.corner.x0 + s.corner.x1) / 2, s.corner.y + 2, (s.corner.z0 + s.corner.z1) / 2, 4])
  m.paint = (x, y, z, ny) => {
    let l = s.lit ? 0.9 : 0.4
    if (!s.lit) for (const [a, b, c, k] of lamps) l += (0.5 * k) / (1 + (a - x) ** 2 + (b - y) ** 2 * 0.7 + (c - z) ** 2)
    const wall = Math.min(X - Math.abs(x), Z - Math.abs(z))
    return clamp(l, 0.3, 0.95) * (0.88 + 0.24 * noise(x * 0.9 + s.seed, z * 0.9 + y, s.seed)) * (ny > 0.8 ? 0.62 + 0.38 * clamp(wall * 1.6 + 0.2) : 1)
  }

  // Slabs. The one at the edge of the fallen corner hangs broken over the street.
  for (let f = 0; f <= total; f++) {
    const y = f * tall, above = f < total && seen(y + 0.5), below = f > 0 && seen(y - 0.5)
    if (f === total || (s.hall && f > 0) || (!above && !below)) continue
    if (f === 0) { m.box('concrete', [X * 2 + t, FLOOR, Z * 2 + t], { at: [0, FLOOR / 2, 0], tint: '#8d877b', bevel: 0 }); m.hit({ size: [X * 2 + t, FLOOR, Z * 2 + t], at: [0, 0, 0], tag: 'concrete' }); continue }
    const c = s.corner && y > s.corner.y - 0.05 ? s.corner : null, back = c ? (y < s.corner!.y + 0.1 ? 0.55 : 0.1) : 0
    const cut: Rect | null = c ? [c.x0 > 0 || c.x0 > -X ? c.x0 + (c.x1 - c.x0) * back : -X - 1, c.z0 + (c.z1 - c.z0) * back, c.x0 > -X + 0.1 ? X + 1 : c.x1 - (c.x1 - c.x0) * back, Z + 1] : null
    const hole = climb && f === 1 ? climb.hole : null, right = cut ? cut[2] > X : false
    let ring: P2[] = [[-X, -Z], [X, -Z], [X, Z], [-X, Z]]
    if (cut) { const base: P2[] = right ? [[-X, -Z], [X, -Z], [X, cut[1]], [cut[0], cut[1]], [cut[0], Z], [-X, Z]] : [[-X, -Z], [X, -Z], [X, Z], [cut[2], Z], [cut[2], cut[1]], [-X, cut[1]]], e = right ? cut[0] : cut[2]; ring = ragged(base, 0.3, 0.17, r, (a, b) => !(Math.abs(a[1] - cut[1]) < 0.01 && Math.abs(b[1] - cut[1]) < 0.01) && !(Math.abs(a[0] - e) < 0.01 && Math.abs(b[0] - e) < 0.01)) }
    const { ring: rim, holes } = hole ? opened(ring, hole) : { ring, holes: [] }
    // Its shadow counts as one of the house: without it the sun falls from the windows upstairs to the ground floor.
    m.small(() => m.group({ at: [0, y - SLAB, 0], rot: [Math.PI / 2, 0, 0] }, () => m.plate(cut || r.chance(s.damage * 0.25) ? 'plaster-damaged' : 'wall', rim, { holes, depth: SLAB, tint: '#c4c0b5', tone: 1, edge: 'concrete', edgeTint: '#8d877b', back: s.plain ? 'concrete' : r.pick<Skin>(['planks', 'concrete']), backTint: r.pick(['#7c6c58', '#857e70', '#86796a']) })), false)
    if (cut) { const e = right ? cut[0] : cut[2]; m.fine(() => { for (let k = 0; k < 5; k++) { rebar(m, [e, y - SLAB / 2, cut[1] + ((k + 0.5) / 5) * (Z - cut[1])], [right ? 1 : -1, -0.35, 0], r, 2, 0.4, [0, 0, 1]); rebar(m, [right ? e + ((k + 0.5) / 5) * (X - e) : e - ((k + 0.5) / 5) * (X + e), y - SLAB / 2, cut[1]], [0, -0.35, 1], r, 2, 0.4) } }, true) }
    // The path finder keeps three floors per place, so the ceiling under solid storeys belongs to them.
    if ((below && y <= s.floors * tall + 0.01 || (above && f < s.floors)) && !(f === s.floors && total > s.floors)) for (const q of tiles(all, [...(hole ? [hole] : []), ...(cut ? [cut] : [])])) m.hit({ size: [q[2] - q[0], SLAB, q[3] - q[1]], at: [(q[0] + q[2]) / 2, y - SLAB, (q[1] + q[3]) / 2], tag: 'concrete' })
  }
  if (climb) {
    const { at, turn } = climb
    m.group({ at, rot: [0, turn, 0] }, () => stairs(m, RUN, tall - FLOOR, WIDE, false))
    // A rail keeps people from walking into the hole upstairs.
    m.group({ at: [at[0], tall, at[2]], rot: [0, turn, 0] }, () => { const a = RUN * HEAD, b = RUN - 0.1, z = WIDE + 0.08; for (const y of [0.55, 1]) { m.tube('metal-rusted', [[a, y, z], [b, y, z]], 0.018, { seg: 5 }); m.tube('metal-rusted', [[a, y, 0.05], [a, y, z]], 0.018, { seg: 5 }) } for (let x = a; x <= b + 0.01; x += (b - a) / 3) m.tube('metal-rusted', [[x, 0, z], [x, 1, z]], 0.018, { seg: 5 }); m.hit({ size: [b - a, 1, 0.05], at: [(a + b) / 2, 0, z], tag: 'metal', seeThrough: true }); m.hit({ size: [0.05, 1, WIDE], at: [a, 0, WIDE / 2], tag: 'metal', seeThrough: true }) })
  }

  if (s.hall) {
    trusses(m, s)
    const free = (q: Rect) => !ways.some((w) => touch(q, w, 0.9))
    for (let i = 0, put = 0; i < 40 && put < Math.round((s.w * s.d) / 32); i++) {
      const x = r.range(-X + 1.2, X - 1.2), z = r.range(-Z + 1, Z - 1)
      if (!free([x - 0.9, z - 0.9, x + 0.9, z + 0.9]) || rooms.some((q) => Math.hypot(q.x - x, q.z - z) < 3.1)) continue
      put++; rooms.push({ name: 'cover', x, y: FLOOR, z, turn: 0 })
      const kind = r.pick(['crate', 'pallet', 'drum', 'tarp', 'crate', 'spool', 'generator'] as const)
      draw(m, kind, [x, FLOOR, z], r.int(0, 3) * 1.57 + r.range(-0.15, 0.15), { seed: r.int(1, 999), count: kind === 'pallet' ? r.int(4, 8) : kind === 'drum' ? r.int(2, 4) : kind === 'crate' ? r.int(1, 2) : undefined })
      if (kind === 'crate' && r.chance(0.6)) draw(m, 'crate', [x + 1.12, FLOOR, z + r.range(-0.2, 0.2)], r.range(-0.2, 0.2), { seed: r.int(1, 999) })
    }
    const taken = rooms.splice(0)
    for (const a of [-0.3, 0.3]) for (let i = 0; i < 30; i++) { const x = a * s.w + r.range(-1.5, 1.5), z = r.range(-0.7, 0.7) * Z; if (taken.every((q) => Math.hypot(q.x - x, q.z - z) > 2)) { rooms.push({ name: 'hall', x, y: FLOOR, z, turn: r.range(0, 6) }); break } }
    litterFloor(m, all, FLOOR, r, 1.3)
    apart(m, s.seed * 977 + 3, (e) => grime(m, [[[-X, -Z], [X, -Z], 2, true], [[X, -Z], [X, Z], 1, true], [[X, Z], [-X, Z], 0, true], [[-X, Z], [-X, -Z], 3, true]], FLOOR, s.top - FLOOR, 0.7, e, ([a, b, side], u, k, lo, hi) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); return closed(s, side, a[0] + ((b[0] - a[0]) * u) / L, a[1] + ((b[1] - a[1]) * u) / L, k, lo, hi) }, () => true))
    lampOf(m, 'work', [0, s.top + 0.1, 0], 0.7); bulbs.push({ name: 'bulb', x: 0, y: s.top - 0.72, z: 0, turn: 0 })
    m.paint = own
    return { rooms, posts, lamps: bulbs }
  }

  const home = m.matrix.clone().invert()
  for (const { f, y, h, inside, busy, gone, walls, rooms: areas, posts: mine } of plan.storeys) {
    const stuff: Rect[] = [], stair = f < 2 ? climb : null, holed: Rect[] = [...(stair && f ? [stair.hole] : []), ...(gone ? [gone] : [])]
    for (const w of walls) m.small(() => partition(m, w, y, h, areas, r, inside), false)
    for (const q of areas) furnish(m, s, q, { f, y, h, inside, busy, gone, walls, holed, stuff, posts: mine, stair }, r, bulbs)
    if (!inside) continue
    if (s.plain) for (let i = 0, n = 0; i < 20 && n < 3; i++) { const x = r.range(-X + 0.7, X - 0.7), z = r.range(-Z + 0.7, Z - 0.7), q: Rect = [x - 0.6, z - 0.6, x + 0.6, z + 0.6]; if (busy.some((w) => touch(q, w, 0.1)) || Math.min(X - Math.abs(x), Z - Math.abs(z)) > 1.5) continue; busy.push(q); stuff.push(q); n++; draw(m, r.pick(['tyres', 'drum', 'pallet'] as const), [x, y, z], r.range(0, 3), { seed: r.int(1, 999), count: r.int(1, 4) }) }
    litterFloor(m, all, y, r, s.plain ? 0.6 + s.damage : 0.12 + s.damage * 0.55, gone)
    // Corners that furniture closed off are not offered as places.
    if (stair) stuff.push(f ? stair.hole : stair.foot)
    const from: P2[] = f ? (climb ? [mid(climb.ends[1]!)] : []) : ways.map(mid), ok = reach(X, Z, from, (x, z) => stuff.every((q) => x < q[0] - 0.55 || x > q[2] + 0.55 || z < q[1] - 0.55 || z > q[3] + 0.55) && walls.every(({ a, b, gap }) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l, u = (x - a[0]) * dx + (z - a[1]) * dz; return Math.abs((z - a[1]) * dx - (x - a[0]) * dz) > 0.5 || u < -0.5 || u > l + 0.5 || Math.abs(u - gap) < 0.3 }))
    posts.push(...mine.filter((q) => ok(q.x, q.z)))
    // Somewhere free in the middle of each part, away from furniture.
    for (const [qx, qz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.45], [0.5, 0.45]] as const) for (let i = 0; i < 12; i++) { const x = qx * X + r.range(-1, 1), z = qz * Z + r.range(-1, 1), q: Rect = [x - 0.4, z - 0.4, x + 0.4, z + 0.4]; if (!ok(x, z) || busy.some((w) => touch(q, w)) || walls.some((w) => touch(q, [Math.min(w.a[0], w.b[0]), Math.min(w.a[1], w.b[1]), Math.max(w.a[0], w.b[0]), Math.max(w.a[1], w.b[1])]))) continue; rooms.push({ name: 'room', x, y, z, turn: r.range(0, 6) }); break }
    // Beside a chair that lies there, not on it. Moved afterwards, so that the dice stay the same.
    const down = lying.map((p) => p.clone().applyMatrix4(home)).filter((p) => Math.abs(p.y - y) < 1), near = (x: number, z: number) => down.some((p) => Math.hypot(p.x - x, p.z - z) < 0.75)
    for (const q of rooms) if (q.y === y && near(q.x, q.z)) for (let k = 0; k < 24; k++) { const e = 0.5 + Math.floor(k / 8) * 0.35, x = q.x + Math.sin(k * 0.7854) * e, z = q.z + Math.cos(k * 0.7854) * e; if (ok(x, z) && !near(x, z) && !busy.some((w) => touch([x - 0.4, z - 0.4, x + 0.4, z + 0.4], w))) { q.x = x; q.z = z; break } }
  }
  m.paint = own
  return { rooms, posts, lamps: bulbs }
}

/** A lamp under the ceiling at `at`: cloth shade at home, tubes in offices and shops, enamel elsewhere. */
function lampOf(m: Mason, kind: RoomKind, at: Vec3, drop = 0.35, up = 0) {
  const [x, y, z] = at
  m.fine(() => {
    if (kind === 'office' || kind === 'shop') { m.box('metal-painted', [1.25, 0.05, 0.17], { at: [x, y - 0.035, z], tint: '#a5a499', bevel: 0.006 }); for (const k of [-0.045, 0.045]) m.tube('plastic', [[x - 0.58, y - 0.08, z + k], [x + 0.58, y - 0.08, z + k]], 0.015, { seg: 8, tint: '#d2d2c8', tone: 1.4 }); return }
    m.tube('rubber', [[x, y + up, z], [x + 0.02, y - drop * 0.7, z], [x, y - drop, z]], 0.006, { seg: 4 })
    if (kind === 'living' || kind === 'bedroom') { const p: P2[] = [[0.21, -0.2], [0.13, 0.02]]; m.lathe('fabric', p, { at: [x, y - drop, z], seg: 18, tint: '#a8926c' }); m.lathe('fabric', p.slice().reverse(), { at: [x, y - drop, z], seg: 18, tint: '#a8926c' }); return }
    m.lathe('metal-painted', [[0.02, 0.1], [0.05, 0.08], [0.17, 0], [0.175, 0], [0.05, 0.095], [0.02, 0.115]], { at: [x, y - drop - 0.1, z], seg: 16, tint: kind === 'kitchen' ? '#9aa39b' : '#6d6a60' })
  })
}

/** Whether the outer wall has no opening between lo and hi around that place on it. */
const closed = (s: Interior, side: number, x: number, z: number, e: number, lo: number, hi: number) => !s.openings.some((w) => { if (w.side !== side || w.y >= hi || w.y + w.h <= lo) return false; const p = inward(s, w.side, w.x); return Math.abs(p.x - x) + Math.abs(p.z - z) < w.w / 2 + e + 0.05 })

/** Dirt in one direction: thick at the foot (y = 0), gone at the top. Lies in the XY plane and looks along +Z. */
function smear(m: Mason, x0: number, x1: number, h: number, r: Rng, o: { alpha?: number; tint?: ColorLike; /** How far down the streaks of the picture it reaches. */ run?: number; ends?: boolean } = {}) {
  const w = x1 - x0, e = Math.min(w * 0.3, 0.45), u = r.next(), a = o.alpha ?? 0.6, hard = o.ends === false, xs = hard ? [x0, x1] : [x0, x0 + e, x1 - e, x1], pos: number[] = [], nor: number[] = [], uv: number[] = [], alpha: number[] = []
  for (const v of [0, 1]) xs.forEach((x, i) => { pos.push(x, v * h, 0); nor.push(0, 0, 1); uv.push(u + (x - x0) / 2.2, 1 - v * (o.run ?? 0.6)); alpha.push((i % 3 || hard ? 1 : 0) * a * (v ? 0.25 : 1)) })
  soiled(m, pos, nor, hard ? [0, 1, 3, 0, 3, 2] : [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6], uv, alpha, o.tint)
}
/** The stains of the walls outside are always there, so dirt that joins their list needs no draw call of its own. */
function soiled(m: Mason, pos: number[], nor: number[], idx: number[], uv: number[], alpha: number[], tint: ColorLike = '#2b241a') { const was = m.level; m.level = 'base'; m.mesh('stain', pos, nor, idx, { uv, tint, alpha }); m.level = was }
/** The same for loose dirt: the ground outside always has some. */
function gritty(m: Mason, fn: () => void) { const was = m.level; m.level = 'base'; fn(); m.level = was }
/** A crumb as large as a finger nail. There are thousands, so it has four faces. */
function chip(m: Mason, [x, y, z]: Vec3, s: number, r: Rng, tint: ColorLike) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], a = r.range(0, 6.283), top: Vec3 = [x + r.range(-0.15, 0.15) * s, y + s * r.range(0.4, 0.7), z + r.range(-0.15, 0.15) * s], foot = [0, 1, 2, 3].map((i): Vec3 => { const q = s * r.range(0.42, 0.68), t = a + i * 1.571 + r.range(-0.3, 0.3); return [x + Math.sin(t) * q, y, z + Math.cos(t) * q] })
  foot.forEach((p, i) => { const e = foot[(i + 1) % 4]!, c = Math.sin(a + (i + 0.5) * 1.571), d = Math.cos(a + (i + 0.5) * 1.571); pos.push(...p, ...e, ...top); for (let k = 0; k < 3; k++) { nor.push(c * 0.7, 0.714, d * 0.7); uv.push(k * 0.1, i * 0.1) } })
  m.mesh('concrete', pos, nor, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], { uv, tint, solid: 0 })
}
/** Sand lying thinly on a floor, thickest somewhere near the middle. */
function patch(m: Mason, x: number, y: number, z: number, w: number, d: number, r: Rng, tint: ColorLike) {
  const t = r.range(0, 3), c = Math.cos(t), s = Math.sin(t), much = r.range(0.7, 1), su = r.next(), sv = r.next(), a = Array.from({ length: 16 }, (_, i) => { const u = i % 4, v = i >> 2; return u % 3 && v % 3 ? r.range(0.6, 1.1) * much : 0 })
  gritty(m, () => m.sheet('debris', 3, 3, (u, v) => { const e = 1 - 0.3 * (4 * (u - 0.5) ** 2 * 4 * (v - 0.5) ** 2), p = (u - 0.5) * w * e, q = (0.5 - v) * d * e; return [x + p * c + q * s, y, z - p * s + q * c] }, { tint, uv: (u, v) => [(u * w) / 1.5 + su, (v * d) / 1.5 + sv], alpha: (u, v) => a[Math.round(v * 3) * 4 + Math.round(u * 3)]! }))
}
/** The soft shade under a thing that stands on the floor: w wide around x = 0, d deep from z = 0 on. The light of a room is flat, without it things float. gap: it stands on legs, so the light reaches under it. */
function under(m: Mason, w: number, d: number, gap = false) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], alpha: number[] = [], idx: number[] = [], e = gap ? 0.16 : 0.2, xs = [-w / 2 - e, -w / 2 + 0.05, w / 2 - 0.05, w / 2 + e], zs = [-0.01, 0.05, d - 0.05, d + e]
  // One dark spot of the picture for all of it: this is shade, not dirt.
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { pos.push(xs[i]!, 0.0105, zs[j]!); nor.push(0, 1, 0); uv.push(0.225 + i * 0.006, 0.985); alpha.push(i % 3 && j < 3 ? (gap ? 0.55 : 0.85) : 0); if (i < 3 && j < 3) { const k = j * 4 + i; idx.push(k, k + 4, k + 5, k, k + 5, k + 1) } }
  m.fine(() => soiled(m, pos, nor, idx, uv, alpha, '#0b0a09'))
}
/** Trodden dirt on a floor, soft on all sides. */
function trodden(m: Mason, x: number, y: number, z: number, w: number, d: number, r: Rng) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], alpha: number[] = [], idx: number[] = [], u = r.next(), t = r.range(0, 3), c = Math.cos(t), s = Math.sin(t)
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const a = (i / 3 - 0.5) * w, b = (j / 3 - 0.5) * d; pos.push(x + a * c + b * s, y, z - a * s + b * c); nor.push(0, 1, 0); uv.push(u + (a + b * 0.3) / 1.9, 0.98 - (j / 3) * 0.3); alpha.push(i % 3 && j % 3 ? r.range(0.3, 0.6) : 0); if (i < 3 && j < 3) { const k = j * 4 + i; idx.push(k, k + 4, k + 5, k, k + 5, k + 1) } }
  soiled(m, pos, nor, idx, uv, alpha, '#3a3124')
}
/** One side of a room, with its back to the left when walked along, its side of the house and whether it is an outer wall. */
type Line = [P2, P2, number, boolean]
/** What gathers in a room nobody sweeps: dirt along the walls, damp from above, paper, crumbs and a bottle. free: nothing opens in the wall there. bare: neither a hole nor stairs. */
function grime(m: Mason, lines: readonly Line[], y: number, h: number, much: number, r: Rng, free: (l: Line, u: number, e: number, lo: number, hi: number) => boolean, bare: (x: number, z: number, e: number) => boolean) {
  // Weak machines get the same dirt with fewer pieces in it.
  const banks: [Line, number, number][] = [], share = density()
  m.fine(() => {
    for (const line of lines) {
      const [a, b, , outer] = line, L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, off = outer ? 0.006 : 0.074, runs: [number, number][] = []
      let from = -1
      for (let u = 0.05; u < L + 0.1; u += 0.1) { const ok = u < L && free(line, u, 0.04, y + 0.02, y + 0.35) && bare(a[0] + dx * u - dz * 0.2, a[1] + dz * u + dx * 0.2, 0.1); if (ok && from < 0) from = u - 0.05; else if (!ok && from >= 0) { runs.push([from, Math.min(L, u - 0.05)]); from = -1 } }
      for (const [p, q] of runs) if (q - p > (share < 0.5 ? 1.8 : 0.5)) banks.push([line, p, q])
      m.group({ at: [a[0] - dz * off, y, a[1] + dx * off], rot: [0, Math.atan2(-dz, dx), 0] }, () => {
        for (const [p, q] of runs) for (let u = p; u < q - 0.2;) {
          const to = q - u < 3.4 ? q : u + r.range(1.6, 2.8), foot = r.range(0.3, 0.65)
          m.group({ at: [0, 0.1, 0.004] }, () => smear(m, u, to, foot, r, { alpha: r.range(0.62, 0.92), ends: false }))
          // Crumbs of plaster fall from the wall and stay at its foot.
          for (let i = Math.round((to - u) * r.range(0.4, 1.8) * much * share); i > 0; i--) { const s = r.range(0.014, 0.05) * (r.chance(0.12) ? 1.8 : 1), z = 0.03 + r.next() ** 2 * 0.45; chip(m, [r.range(u, to), 0, z], s, r, r.pick(['#a39a8b', '#8f8577', '#b1a999', '#7d7063'])) }
          u = to
        }
        // Water came through the ceiling once.
        for (let i = 0, n = r.int(0, 2); i < 6 && n > 0; i++) { const w = r.range(0.7, 1.7), u = r.range(w / 2 + 0.1, L - w / 2 - 0.1); if (L < w + 0.4 || !free(line, u, w / 2, y + h - 1.1, y + h)) continue; n--; m.group({ at: [u, h, 0.003], rot: [0, 0, Math.PI] }, () => smear(m, -w / 2, w / 2, r.range(0.6, 1.3), r, { alpha: r.range(0.3, 0.55), tint: '#4d3d25', run: 0.72 })) }
      })
    }
    // Sand and plaster that nobody swept up, deepest right at the wall.
    for (const [line, p, q] of banks) { const [a, b, , outer] = line, L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, off = outer ? 0.02 : 0.08, w = r.range(0.75, 1.3), seed = r.int(1, 99), l = q - p
      gritty(m, () => m.sheet('debris', Math.max(1, Math.round(l / 1.1)), 2, (u, v) => { const at = p + u * l, k = off + w * (1 - v) * (0.8 + 0.5 * noise(at * 1.3, seed)); return [a[0] + dx * at - dz * k, y + 0.01, a[1] + dz * at + dx * k] }, {
        tint: r.pick(['#93795a', '#a8957a', '#b8a98f']), uv: (u, v) => [(p + u * l) / 1.5 + seed * 0.37, (w * (1 - v)) / 1.5 + seed * 0.71],
        alpha: (u, v) => (v < 0.1 ? 0 : v < 0.9 ? 0.72 : 1) * clamp(0.72 + 0.45 * noise((p + u * l) * 0.8, v + seed * 3) + much * 0.12) * (u > 0 && u < 1 ? 1 : 0.35),
      })) }
    // Paper lies in loose groups, most of them near a wall. Where people walk the floor is dull.
    const [p, q] = [lines[0]![0], lines[1]![1]], x0 = Math.min(p[0], q[0]) + 0.35, x1 = Math.max(p[0], q[0]) - 0.35, z0 = Math.min(p[1], q[1]) + 0.35, z1 = Math.max(p[1], q[1]) - 0.35, room = (x1 - x0) * (z1 - z0)
    for (let i = Math.round(clamp((room / 5) * share, 1, 8)); i > 0; i--) {
      const w = r.range(1, 2.6); let x = r.range(x0, x1), z = r.range(z0, z1); for (let k = 0; k < 8 && !bare(x, z, w / 2); k++) { x = r.range(x0, x1); z = r.range(z0, z1) }
      if (!bare(x, z, w / 2)) continue
      const p = Math.min(w, (x1 - x0) * 0.8), q = Math.min(w * r.range(0.6, 1), (z1 - z0) * 0.8); if (i % 3 === 0) trodden(m, x, y + 0.007, z, p, q, r); else patch(m, x, y + 0.009, z, p * 1.25, q * 1.25, r, r.pick(['#8f7556', '#80694d', '#bdae95', '#b3a184']))
    }
    for (let i = Math.round(clamp(room * 0.26 * much * share, 1, 9)); i > 0; i--) {
      const cx = r.range(x0, x1), cz = r.chance(0.6) ? r.pick([z0, z1]) + r.range(-0.1, 0.1) : r.range(z0, z1), old = r.pick(['#ffffff', '#f3ead2', '#ddd9cd'])
      for (let k = r.int(1, 5); k > 0; k--) { const x = cx + r.range(-0.5, 0.5), z = clamp(cz + r.range(-0.4, 0.4), z0 - 0.15, z1 + 0.15); if (x < x0 || x > x1 || !bare(x, z, 0.25)) continue; paper(m, [x, y + 0.018 + k * 0.0012, z], r.range(0, 6.3), old, r.chance(0.2) ? 0.33 : 0.21, r.range(-0.03, 0.03)) }
      if (r.chance(0.2 * much * share) && bare(cx, cz, 0.3)) m.group({ at: [cx, y + 0.04, cz], rot: [Math.PI / 2, 0, r.range(0, 6)] }, () => bottle(m, [0, 0, 0], r.pick(['#4c5a44', '#5a4a30'])))
    }
    for (let i = Math.round(clamp(room * 0.28 * much * share, 2, 16)); i > 0; i--) { const x = r.range(x0, x1), z = r.range(z0, z1), s = r.range(0.012, 0.034); if (bare(x, z, 0.15)) chip(m, [x, y + 0.006, z], s, r, r.pick(['#a39a8b', '#857a6b'])) }
  })
}

interface Floor { f: number; y: number; h: number; inside: boolean; busy: Rect[]; gone: Rect | null; walls: Wall[]; holed: Rect[]; stuff: Rect[]; posts: Place[]; stair: Climb | null }
/** Floor covering, furniture, pictures, curtains and the lamp of one room. */
function furnish(m: Mason, s: Interior, q: Room, o: Floor, r: Rng, bulbs: Place[]) {
  const { y, h, inside, busy, walls } = o, X = s.w / 2 - s.thick, Z = s.d / 2 - s.thick, [x0, z0, x1, z1] = q.rect, area = (x1 - x0) * (z1 - z0), y1 = (o.f + 1) * s.storey
  if (q.floor) for (const [a, b, c, d] of tiles(q.rect, o.holed)) { const [u0, v0] = coverUv(q.floor, a, -d), [u1, v1] = coverUv(q.floor, c, -b); m.quad(q.floor, [a, y + 0.004, d], [c, y + 0.004, d], [c, y + 0.004, b], [a, y + 0.004, b], { uv: [u0, v0, u1, v1], tint: q.floorTint }) }
  // The four walls of the room, each with its back to the left when walked along, and whether it is an outer one.
  const lines = ([[[x0, z0], [x1, z0], 2, z0 < -Z + 0.05], [[x1, z0], [x1, z1], 1, x1 > X - 0.05], [[x1, z1], [x0, z1], 0, z1 > Z - 0.05], [[x0, z1], [x0, z0], 3, x0 < -X + 0.05]] as Line[])
  /** Free of doors, windows and passages between y0 and y1 on that wall, for something 2 * e wide at u. */
  const open = ([a, b, side, outer]: Line, u: number, e: number, lo: number, hi: number) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), x = a[0] + ((b[0] - a[0]) * u) / L, z = a[1] + ((b[1] - a[1]) * u) / L
    if (outer) return closed(s, side, x, z, e, lo, hi)
    return !walls.some((w) => { const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), gx = w.a[0] + ((w.b[0] - w.a[0]) * w.gap) / l, gz = w.a[1] + ((w.b[1] - w.a[1]) * w.gap) / l; return Math.hypot(gx - x, gz - z) < DOOR / 2 + e + (w.rough ? 0.45 : 0.12) })
  }
  const had = new Map<string, number>(), dice = Math.abs(s.seed * 977 + o.f * 131 + Math.round((x0 * 7 + z0 * 13) * 10)), set = FURNITURE[q.kind], tall: Rect[] = [], cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hole = (x: number, z: number, e: number) => o.holed.some((w) => touch([x - e, z - e, x + e, z + e], w)) || !!(o.stair && touch([x - e, z - e, x + e, z + e], o.stair.foot))
  let left = Math.round(clamp(area / 4.6, 2, set.length * 1.7) * (inside ? 1 : 0.6))
  // A table with chairs in the middle of a kitchen, a low one between the seats, a second desk back to back.
  const middle = q.kind === 'kitchen' || q.kind === 'shop' ? 'table' : q.kind === 'living' ? 'coffee' : q.kind === 'office' ? 'desk' : null
  if (middle && area > 11) {
    const P = PIECES[middle]!, e = Math.max(P.size[0], P.size[2]) / 2 + 0.1
    for (let i = 0; i < 12; i++) {
      const x = cx + r.range(-0.2, 0.2) * i * 0.3 * (x1 - x0), z = cz + r.range(-0.2, 0.2) * i * 0.3 * (z1 - z0), at: Rect = [x - e, z - e, x + e, z + e]
      if (at[0] < x0 + 0.9 || at[2] > x1 - 0.9 || at[1] < z0 + 0.9 || at[3] > z1 - 0.9 || busy.some((w) => touch(at, w, 0.1))) continue
      const turn = r.int(0, 3) * (Math.PI / 2) + r.range(-0.15, 0.15); busy.push(at); o.stuff.push(at); left--
      m.group({ at: [x, y, z], rot: [0, turn, 0] }, () => m.group({ at: [0, 0, -P.size[2] / 2] }, () => { const own = m.cast; m.cast = false; if (inside) under(m, P.size[0], P.size[2], middle !== 'desk'); piece(m, middle, r, inside, had, dice); if (middle === 'table') for (const k of [-1, 1]) { const turn = -k * Math.PI / 2 + r.range(-0.3, 0.3), down = r.chance(0.15); chair(m, [k * (down ? 1.02 : 0.88), 0, 0.4], turn, down, r, inside) } m.cast = own; m.hull([P.size[0], 0.06, P.size[2]], [0, (P.low ?? P.size[1]) - 0.06, P.size[2] / 2]); if (inside) m.hit({ size: [P.size[0], P.low ?? P.size[1], P.size[2]], at: [0, 0, P.size[2] / 2], tag: 'wood' }) }))
      break
    }
  }
  for (const k of [...set, ...set]) {
    if (left <= 0) break
    const P = PIECES[k]!
    for (let i = 0; i < 26; i++) {
      const line = r.pick(lines), [a, b, , outer] = line, L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L
      if (L < P.size[0] + 0.3) continue
      const u = r.range(P.size[0] / 2 + 0.12, L - P.size[0] / 2 - 0.12), nx = -dz, nz = dx, off = outer ? 0.02 : 0.085, x = a[0] + dx * u + nx * off, z = a[1] + dz * u + nz * off, e = P.size[0] / 2, d = P.size[2]
      const rect: Rect = [Math.min(x - dx * e, x + dx * e, x - dx * e + nx * d, x + dx * e + nx * d), Math.min(z - dz * e, z + dz * e, z - dz * e + nz * d, z + dz * e + nz * d), Math.max(x - dx * e, x + dx * e, x - dx * e + nx * d, x + dx * e + nx * d), Math.max(z - dz * e, z + dz * e, z - dz * e + nz * d, z + dz * e + nz * d)]
      if (rect[0] < x0 - 0.01 || rect[2] > x1 + 0.01 || rect[1] < z0 - 0.01 || rect[3] > z1 + 0.01 || busy.some((w) => touch(rect, w, 0.02))) continue
      // High things would stand in front of a window, and nothing stands in a hole in the wall.
      if (!open(line, u, e, y + 0.05, y + P.size[1]) || (P.size[1] > 1.1 && inside && o.posts.some((w) => touch(rect, [w.x - 0.7, w.z - 0.7, w.x + 0.7, w.z + 0.7])))) continue
      busy.push([rect[0] - 0.1, rect[1] - 0.1, rect[2] + 0.1, rect[3] + 0.1]); o.stuff.push(rect); left--; if (P.size[1] > 1.1) tall.push(rect)
      const low = P.low ?? P.size[1]
      m.group({ at: [x, y, z], rot: [0, Math.atan2(nx, nz), 0] }, () => { const own = m.cast; m.cast = false; if (inside) under(m, P.size[0], P.size[2], k === 'table' || k === 'bench'); piece(m, k, r, inside, had, dice); m.cast = own; m.hull(k === 'table' ? [P.size[0], 0.06, P.size[2]] : [P.size[0] * 0.94, low * 0.96, P.size[2] * 0.9], [0, k === 'table' ? 0.7 : 0, P.size[2] / 2]); if (inside) m.hit({ size: [P.size[0], low, P.size[2]], at: [0, 0, P.size[2] / 2], tag: 'wood' }) })
      break
    }
  }
  const home = q.kind === 'living' || q.kind === 'bedroom'
  m.fine(() => {
    // Pictures hang where nothing high stands, with space between them.
    const hung: P2[] = []
    if (home || q.kind === 'office') for (let n = Math.round(clamp(area / 9, 1, 4)), i = 0; i < 24 && n > 0; i++) {
      const line = r.pick(lines), [a, b, , outer] = line, L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = r.range(0.6, Math.max(0.6, L - 0.6)), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, off = outer ? 0.012 : 0.08, x = a[0] + dx * u - dz * off, z = a[1] + dz * u + dx * off, w = r.range(0.45, 0.8)
      if (!open(line, u, w / 2 + 0.1, y + 1.2, y + 2) || hole(x, z, 0.5) || tall.some((t) => touch([x - 0.5, z - 0.5, x + 0.5, z + 0.5], t)) || hung.some((p) => Math.hypot(p[0] - x, p[1] - z) < 1.05)) continue
      n--; hung.push([x, z]); m.group({ at: [x, y + 1.3, z], rot: [0, Math.atan2(-dz, dx), r.chance(0.3) ? r.range(-0.12, 0.12) : 0] }, () => { m.box('planks', [w, w * 0.8, 0.02], { at: [0, w * 0.4, 0.01], tint: '#3a2f26', bevel: 0 }); thing(m, r.int(0, 1), 2, w, w * 0.8, [0, 0, 0.022]) })
    }
    // Curtains hang on both sides of a window.
    if (home && inside) for (const w of s.openings) if (!w.way && w.y >= y - 0.1 && w.y < y1 && w.h > 0.8) {
      const p = inward(s, w.side, w.x); if (p.x < x0 - 0.05 || p.x > x1 + 0.05 || p.z < z0 - 0.05 || p.z > z1 + 0.05 || hole(p.x, p.z, 0.4) || r.chance(0.2)) continue
      const tint = q.kind === 'living' ? r.pick(['#ffe2c0', '#e8c9b0', '#dfe5cc']) : r.pick(['#e6eef6', '#f0e0cf']), top = Math.min(w.y + w.h + 0.16, y1 - SLAB - 0.05)
      m.group({ at: [p.x + p.ix * 0.07, 0, p.z + p.iz * 0.07], rot: [0, p.turn + Math.PI, 0] }, () => {
        m.tube('metal-painted', [[-w.w / 2 - 0.35, top, 0], [w.w / 2 + 0.35, top, 0]], 0.011, { seg: 6, tint: '#4a4238' })
        for (const k of [-1, 1]) { const wide = r.range(0.3, 0.5), low = r.chance(0.5) ? y + 0.03 : w.y - 0.12, n = 10; m.sheet('things', n, 4, (u, v) => { const c = u - 0.5; return [k * (w.w / 2 + 0.06) + c * wide * (1 + 0.12 * v), low + v * (top - low), Math.sin(u * 26) * 0.022 * (1.2 - v * 0.6)] }, { tint, uv: (u, v) => [(3.03 + u * 0.94) / 4, 1 - (2.97 - v * 0.94) / 4], both: true }) }
      })
    }
    if (home && area > 9) { const w = Math.min(2.4, x1 - x0 - 1), d = Math.min(1.7, z1 - z0 - 1); if (!hole(cx, cz, 1.2)) m.group({ at: [cx, y + 0.012, cz], rot: [-Math.PI / 2, 0, r.range(-0.12, 0.12)] }, () => thing(m, 0, 3, w, d, [0, -d / 2, 0], { tone: 0.95 })) }
    // Skirting boards along the outer walls, open where people walk in.
    for (const [a, b, side, outer] of lines) if (outer) {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, gaps = s.openings.filter((w) => w.side === side && w.y < y + 0.12 && w.y + w.h > y).map((w) => { const p = inward(s, w.side, w.x), u = (p.x - a[0]) * dx + (p.z - a[1]) * dz; return [u - w.w / 2, u + w.w / 2] as const }).sort((p, e) => p[0] - e[0])
      let at = 0; for (const [p, e] of [...gaps, [L, L] as const]) { const to = Math.min(p, L); if (to - at > 0.15 && !hole(a[0] + dx * (at + to) / 2, a[1] + dz * (at + to) / 2, 0.1)) m.group({ at: [a[0], y, a[1]], rot: [0, Math.atan2(-dz, dx), 0] }, () => m.box('plastic', [to - at, 0.1, 0.018], { at: [(at + to) / 2, 0.05, 0.009], tint: q.trim, bevel: 0 })); at = Math.max(at, e) }
    }
  })
  if (inside) apart(m, dice + 7, (e) => grime(m, lines, y, h, clamp(0.45 + s.damage * 0.9, 0.45, 1.3) * (q.kind === 'store' || q.kind === 'work' ? 1.3 : 1), e, open, (x, z, k) => !hole(x, z, k)))
  const spot = [[cx, cz], [cx - (x1 - x0) * 0.25, cz], [cx + (x1 - x0) * 0.25, cz], [cx, cz + (z1 - z0) * 0.25]].find(([x, z]) => !hole(x!, z!, 0.35))
  // Under open rafters the cord comes down from the roof.
  if (spot) { const up = s.ridge && y1 > s.top - 0.1 ? SLAB + s.ridge * (1 - Math.abs(spot[1]!) / (s.d / 2)) - 0.03 : 0, tubes = q.kind === 'office' || q.kind === 'shop'; lampOf(m, q.kind, [spot[0]!, y + h, spot[1]!], undefined, up); if (inside) bulbs.push({ name: 'bulb', x: spot[0]!, y: y + h - (tubes ? 0.14 : 0.43), z: spot[1]!, turn: 0 }) }
}

const mid = (q: Rect): P2 => [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2]
/** Which places of a floor someone can walk to, starting at its doors or stairs. */
function reach(X: number, Z: number, from: P2[], free: (x: number, z: number) => boolean) {
  const S = 0.3, nx = Math.max(1, Math.floor((X * 2 - 0.9) / S) + 1), nz = Math.max(1, Math.floor((Z * 2 - 0.9) / S) + 1), seen = new Uint8Array(nx * nz), cell = (v: number, half: number, n: number) => clamp(Math.round((v + half - 0.45) / S), 0, n - 1), open: number[] = []
  const add = (i: number, k: number) => { const c = k * nx + i; if (i < 0 || k < 0 || i >= nx || k >= nz || seen[c]) return; seen[c] = free(i * S + 0.45 - X, k * S + 0.45 - Z) ? 1 : 2; if (seen[c] === 1) open.push(c) }
  for (const [x, z] of from) add(cell(x, X, nx), cell(z, Z, nz))
  if (!open.length) return () => true
  while (open.length) { const c = open.pop()!, i = c % nx, k = (c - i) / nx; add(i + 1, k); add(i - 1, k); add(i, k + 1); add(i, k - 1) }
  return (x: number, z: number) => { const i = cell(x, X, nx), k = cell(z, Z, nz); return seen[k * nx + i] === 1 }
}

function litterFloor(m: Mason, [x0, z0, x1, z1]: Rect, y: number, r: Rng, much: number, gone: Rect | null = null) {
  const k = (x1 - x0) * (z1 - z0), spot = (q: Rng): Vec3 => { for (let i = 0; i < 6; i++) { const x = q.range(x0, x1), z = q.range(z0, z1); if (!gone || !touch([x, z, x, z], gone)) return [x, y + 0.005, z] } return [x0 + 0.5, y, z0 + 0.5] }
  crumbs(m, Math.round(clamp(k * 0.55 * much, 8, 90)), spot, { bricks: 0.3, size: [0.03, 0.16], wood: 0.14 })
  for (let i = 0; i < Math.round(clamp(k * 0.05 * much, 2, 7)); i++) { const p = spot(r); dust(m, clamp(p[0], x0 + 1, x1 - 1), clamp(p[2], z0 + 1, z1 - 1), r.range(0.8, 1.6), r.range(0.7, 1.3), { y, alpha: 0.95, seed: r.int(1, 99), turn: r.range(0, 3) }) }
}
