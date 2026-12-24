import { clamp, noise, Rng, type ColorLike, type Vec3 } from '../engine/math'
import { draw } from './cover'
import { crumbs, dust, Mason, ragged, rebar, type P2, type Skin } from './rubble'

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

/** Middle of an outer opening on the inner face of its wall, with the direction that leads into the room. */
const inward = (s: Interior, side: number, x: number) => { const a = (side * Math.PI) / 2, c = Math.cos(a), n = Math.sin(a), off = (side % 2 ? s.w : s.d) / 2 - s.thick; return { x: x * c + off * n, z: -x * n + off * c, ix: -Math.round(n), iz: -Math.round(c), turn: a } }

// ---- Furniture --------------------------------------------------------------
// Every piece stands against a wall behind it: back at z = 0, front toward +Z.

type Piece = { size: [number, number, number]; /** Height of the part that people run into, when more hangs above it. */ low?: number; draw: (m: Mason, r: Rng) => void }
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
const bottle = (m: Mason, at: Vec3, tint: ColorLike) => m.lathe('glass-dirty', [[0.036, 0], [0.036, 0.18], [0.013, 0.23], [0.013, 0.29]], { at, seg: 10, tint })
const chair = (m: Mason, at: Vec3, turn: number, down: boolean, r: Rng) => m.group({ at: down ? [at[0], 0.21, at[2]] : at, rot: [down ? 1.5 : 0, turn, 0] }, () => { const t = r.pick(WOOD); for (const x of [-0.18, 0.18]) { leg(m, x, 0.18, 0.44, 0.035, t); m.box('planks', [0.035, 0.92, 0.035], { at: [x, 0.46, -0.19], rot: [-0.06, 0, 0], tint: t, bevel: 0.004 }) } m.box('planks', [0.42, 0.03, 0.42], { at: [0, 0.45, 0], tint: t }); for (const y of [0.62, 0.8]) m.box('planks', [0.36, 0.09, 0.02], { at: [0, y, -0.2], tint: t, bevel: 0 }) })
const PIECES: Record<string, Piece> = {
  cupboard: { size: [1.1, 1.95, 0.55], draw: (m, r) => {
    const t = r.pick(WOOD), [w, h, d] = [1.1, 1.95, 0.52]
    for (const x of [-1, 1]) m.box('planks', [0.03, h, d], { at: [x * (w / 2 - 0.015), h / 2, d / 2], tint: t })
    for (const y of [0.08, 0.5, 0.95, 1.4, h - 0.02]) m.box('planks', [w - 0.06, 0.025, d - 0.03], { at: [0, y, d / 2], tint: t, tone: 0.7, bevel: 0 })
    m.box('planks', [w - 0.04, h, 0.015], { at: [0, h / 2, 0.01], tint: t, tone: 0.4, bevel: 0 })
    for (const k of [-1, 1]) { const a = r.chance(0.6) ? r.range(0.3, 1.9) : 0; m.group({ at: [k * w / 2, 0.06, d], rot: [0, k > 0 ? a : -a, 0] }, () => { m.box('planks', [w / 2 - 0.01, h - 0.1, 0.022], { at: [-k * w / 4, h / 2 - 0.05, 0], tint: t }); m.box('metal-bare', [0.015, 0.12, 0.03], { at: [-k * (w / 2 - 0.06), h / 2, 0.02], bevel: 0 }) }) }
    m.fine(() => { for (let i = 0; i < 9; i++) m.box('fabric', [r.range(0.1, 0.3), r.range(0.04, 0.16), 0.25], { at: [r.range(-0.35, 0.35), r.pick([0.13, 0.55, 1, 1.45]) + 0.05, d / 2], rot: [0, r.range(-0.4, 0.4), 0], tint: r.pick([...CLOTH, '#8d8674']) }) })
  } },
  fallen: { size: [2, 0.6, 1.1], draw: (m, r) => { const t = r.pick(WOOD); m.group({ at: [0, 0.02, 0.1], rot: [r.range(-0.05, 0.02), r.range(-0.15, 0.15), 0] }, () => { m.box('planks', [1.95, 0.02, 1.05], { at: [0, 0.02, 0.5], tint: t }); for (const z of [0, 1]) m.box('planks', [1.95, 0.42, 0.025], { at: [0, 0.23, z * 1.03], tint: t }); for (const x of [-0.97, -0.3, 0.35, 0.97]) m.box('planks', [0.025, 0.42, 1], { at: [x, 0.23, 0.5], tint: t, tone: 0.8 }) }); crumbs(m, 10, (q) => [q.range(-1, 1), 0.03, q.range(0.1, 1.4)], { wood: 0.4, size: [0.03, 0.12] }) } },
  table: { size: [1.5, 0.76, 0.85], draw: (m, r) => { const t = r.pick(WOOD); for (const x of [-0.66, 0.66]) for (const z of [0.1, 0.72]) leg(m, x, z, 0.72, 0.06, t); m.box('planks', [1.5, 0.035, 0.8], { at: [0, 0.74, 0.41], tint: t }); m.box('planks', [1.36, 0.09, 0.02], { at: [0, 0.66, 0.74], tint: t, tone: 0.8, bevel: 0 }); m.fine(() => { pot(m, [-0.35, 0.758, 0.3], 0.85, '#7d7a72'); m.group({ at: [0.3, 0.76, 0.42], rot: [-Math.PI / 2, 0, r.range(-0.6, 0.6)] }, () => thing(m, 1, 3, 0.42, 0.36, [0, -0.18, 0])); bottle(m, [0.05, 0.758, 0.55], '#4c5a44'); for (const x of [-0.1, 0.5]) m.lathe('tile', [[0, 0], [0.07, 0.004], [0.115, 0.018], [0.11, 0.022], [0, 0.012]], { at: [x, 0.76, 0.22], seg: 16, tint: '#b9b6aa' }) }); chair(m, [r.range(-0.3, 0.3), 0, 1.1], Math.PI + r.range(-0.5, 0.5), r.chance(0.5), r) } },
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
    m.fine(() => { m.tube('metal-bare', [[0.45, 0.9, 0.1], [0.45, 1.13, 0.1], [0.45, 1.17, 0.16], [0.45, 1.1, 0.24]], 0.012, { seg: 7 }); pot(m, [-0.55, 0.905, 0.3], 1, '#7d7a72'); bottle(m, [-0.2, 0.905, 0.16], '#4c5a44'); for (let i = 0; i < 5; i++) m.lathe('tile', [[0, 0], [0.07, 0.004], [0.115, 0.018], [0.11, 0.022], [0, 0.012]], { at: [0.02, 0.906 + i * 0.009, 0.36], seg: 16, tint: '#b9b6aa' }); if (r.chance(0.6)) m.box('canvas', [0.16, 0.24, 0.09], { at: [-0.78, 1.02, 0.2], rot: [0, 0.3, 0], tint: '#8a7555', bevel: 0.005 }) })
  } },
  stove: { size: [0.62, 0.92, 0.62], draw: (m) => { m.box('metal-painted', [0.6, 0.86, 0.56], { at: [0, 0.44, 0.29], tint: '#aeaa9d', bevel: 0.01 }); thing(m, 1, 0, 0.6, 0.84, [0, 0.03, 0.573]); m.box('metal-painted', [0.58, 0.012, 0.52], { at: [0, 0.876, 0.29], tint: '#33322f', bevel: 0 }); m.box('metal-painted', [0.6, 0.16, 0.02], { at: [0, 0.95, 0.02], tint: '#a5a194', bevel: 0.006 }); m.fine(() => { for (const x of [-0.14, 0.14]) for (const z of [0.17, 0.41]) m.lathe('metal-rusted', [[0.03, 0], [0.085, 0.006], [0.085, 0.022], [0.07, 0.022], [0.03, 0.012]], { at: [x, 0.88, z], seg: 14, tint: '#3a3632' }); pot(m, [-0.14, 0.9, 0.4], 0.95, '#6a675f') }) } },
  coffee: { size: [1.1, 0.42, 0.6], draw: (m, r) => { const t = r.pick(WOOD); m.box('planks', [1.1, 0.03, 0.6], { at: [0, 0.405, 0.3], tint: t }); for (const x of [-0.48, 0.48]) for (const z of [0.07, 0.53]) leg(m, x, z, 0.39, 0.05, t); m.box('planks', [0.98, 0.016, 0.46], { at: [0, 0.14, 0.3], tint: t, bevel: 0 }); m.fine(() => { m.group({ at: [-0.2, 0.422, 0.32], rot: [-Math.PI / 2, 0, 0.4] }, () => thing(m, 1, 3, 0.36, 0.3, [0, -0.15, 0])); m.lathe('tile', [[0, 0], [0.038, 0], [0.04, 0.09], [0.035, 0.09], [0.034, 0.01], [0, 0.01]], { at: [0.25, 0.42, 0.22], seg: 12, tint: '#a8a598' }); bottle(m, [0.38, 0.42, 0.36], '#4c5a44') }) } },
  radiator: { size: [0.95, 0.68, 0.16], draw: (m) => { m.box('metal-painted', [0.86, 0.54, 0.08], { at: [0, 0.38, 0.07], tint: '#a89f88', tone: 0.6 }); thing(m, 3, 0, 0.92, 0.62, [0, 0.06, 0.125], { part: [0.03, 0.02, 0.97, 0.98] }); m.tube('metal-painted', [[0.46, 0.14, 0.08], [0.6, 0.14, 0.08], [0.6, 0, 0.08]], 0.014, { seg: 6, tint: '#a89f88' }) } },
  books: { size: [1, 1.95, 0.32], draw: (m, r) => rack(m, 1, 1.95, 0.3, 6, r.pick(WOOD), [BOOKS], 0.8, r) },
  binders: { size: [1, 1.95, 0.36], draw: (m, r) => rack(m, 1, 1.95, 0.34, 5, r.pick(['#8b8577', '#75695a']), [BINDERS, BINDERS, BOOKS], 0.8, r) },
  goods: { size: [1.5, 1.95, 0.45], draw: (m, r) => rack(m, 1.5, 1.95, 0.42, 4, null, [CANS, PACKS], 0.78, r) },
  drawers: { size: [0.95, 0.88, 0.46], draw: (m, r) => { m.box('planks', [0.93, 0.8, 0.42], { at: [0, 0.44, 0.22], tint: '#6a4a34' }); m.box('planks', [0.97, 0.025, 0.46], { at: [0, 0.855, 0.23], tint: '#6f4f38' }); thing(m, 2, 3, 0.92, 0.77, [0, 0.06, 0.434]); m.fine(() => { if (r.chance(0.6)) thing(m, 1, 2, 0.24, 0.2, [-0.2, 0.868, 0.2], { rot: [-0.2, 0.3, 0] }); bottle(m, [0.25, 0.868, 0.2], '#6b5a3a') }) } },
  cabinet: { size: [0.5, 1.32, 0.62], draw: (m) => { m.box('metal-painted', [0.48, 1.3, 0.58], { at: [0, 0.65, 0.3], tint: '#777c7e', bevel: 0.006 }); thing(m, 3, 3, 0.47, 1.28, [0, 0.01, 0.594]) } },
  screen: { size: [0.9, 1.05, 0.5], draw: (m, r) => { const t = r.pick(WOOD); m.box('planks', [0.88, 0.03, 0.46], { at: [0, 0.52, 0.24], tint: t }); m.box('planks', [0.84, 0.02, 0.42], { at: [0, 0.16, 0.24], tint: t }); for (const x of [-0.42, 0.42]) m.box('planks', [0.03, 0.52, 0.44], { at: [x, 0.26, 0.23], tint: t }); m.box('plastic', [0.5, 0.42, 0.28], { at: [0, 0.76, 0.24], tint: '#8f8871', bevel: 0.02 }); m.box('plastic', [0.36, 0.32, 0.14], { at: [0, 0.76, 0.08], tint: '#857e69', bevel: 0.03 }); thing(m, 2, 2, 0.56, 0.5, [0, 0.52, 0.384]) } },
  desk: { size: [1.5, 1.15, 0.8], low: 0.76, draw: (m, r) => {
    const t = r.pick(WOOD), k = r.sign()
    m.box('planks', [1.5, 0.032, 0.78], { at: [0, 0.745, 0.39], tint: t }); m.box('planks', [0.44, 0.7, 0.7], { at: [k * 0.5, 0.37, 0.38], tint: t }); thing(m, 2, 3, 0.43, 0.68, [k * 0.5, 0.04, 0.734]); m.box('planks', [0.03, 0.73, 0.7], { at: [-k * 0.72, 0.365, 0.38], tint: t }); m.box('planks', [0.8, 0.4, 0.018], { at: [-k * 0.3, 0.5, 0.08], tint: t, tone: 0.8, bevel: 0 })
    m.group({ at: [k * 0.18, 0.762, 0.22], rot: [0, r.range(-0.25, 0.25), 0] }, () => { m.box('plastic', [0.4, 0.34, 0.2], { at: [0, 0.2, 0.05], tint: '#8f8871', bevel: 0.02 }); m.box('plastic', [0.28, 0.26, 0.14], { at: [0, 0.2, -0.1], tint: '#857e69', bevel: 0.03 }); thing(m, 2, 2, 0.44, 0.42, [0, 0, 0.153]) })
    m.fine(() => { m.group({ at: [-k * 0.35, 0.764, 0.42], rot: [-Math.PI / 2, 0, r.range(-0.3, 0.3)] }, () => thing(m, 1, 3, 0.46, 0.4, [0, -0.2, 0])); m.box('plastic', [0.42, 0.022, 0.15], { at: [k * 0.16, 0.774, 0.58], rot: [0, r.range(-0.1, 0.1), 0], tint: '#8a836f', bevel: 0.004 }); m.lathe('tile', [[0, 0], [0.038, 0], [0.04, 0.09], [0.035, 0.09], [0.034, 0.01], [0, 0.01]], { at: [-k * 0.05, 0.762, 0.5], seg: 12, tint: '#8d8a80' }) }); chair(m, [-k * 0.2, 0, 1.05], Math.PI + r.range(-0.6, 0.6), r.chance(0.25), r)
  } },
  bed: { size: [2.05, 0.95, 1.05], low: 0.55, draw: (m, r) => { const t = r.pick(WOOD); for (const x of [-1, 1]) { m.box('planks', [0.045, x < 0 ? 0.95 : 0.6, 1], { at: [x * 0.99, x < 0 ? 0.475 : 0.3, 0.52], tint: t }) } for (const z of [0.05, 0.99]) m.box('planks', [1.94, 0.17, 0.03], { at: [0, 0.3, z], tint: t }); m.box('planks', [1.94, 0.02, 0.92], { at: [0, 0.3, 0.52], tint: t, tone: 0.6, bevel: 0 }); m.group({ at: [0, 0.31, 0.06] }, () => PIECES.mattress!.draw(m, r)); m.box('fabric', [0.4, 0.12, 0.62], { at: [-0.72, 0.58, 0.5], rot: [0, r.range(-0.2, 0.2), 0.12], tint: '#a7a08f', bevel: 0.05 }) } },
  armchair: { size: [0.95, 0.85, 0.88], draw: (m, r) => { const t = r.pick(['#6a5548', '#5c5f52', '#6b4f3c', '#59606a']), soft = (at: Vec3, s: Vec3, rot: Vec3 = [0, 0, 0]) => m.box('fabric', s, { at, rot, tint: t, tone: r.range(0.85, 1.05), bevel: 0.06 }); soft([0, 0.22, 0.45], [0.9, 0.32, 0.8]); soft([0, 0.58, 0.14], [0.7, 0.62, 0.22], [-0.14, 0, 0]); for (const x of [-0.37, 0.37]) soft([x, 0.42, 0.45], [0.18, 0.48, 0.8]); soft([0, 0.44, 0.5], [0.56, 0.16, 0.6], [0.04, 0, 0]) } },
  till: { size: [1.9, 1.05, 0.66], draw: (m, r) => { m.box('wood-painted', [1.88, 0.94, 0.56], { at: [0, 0.47, 0.32], tint: r.pick(['#7f8a80', '#8d7a63', '#8a8577']) }); for (const x of [-0.62, 0, 0.62]) m.box('wood-painted', [0.56, 0.7, 0.02], { at: [x, 0.48, 0.61], tint: '#9a927f', bevel: 0.008 }); m.box('planks', [1.94, 0.035, 0.66], { at: [0, 0.957, 0.33], tint: '#6f604f' }); m.fine(() => { m.box('plastic', [0.36, 0.16, 0.34], { at: [0.5, 1.05, 0.34], tint: '#6d6a60', bevel: 0.015 }); m.box('plastic', [0.34, 0.14, 0.05], { at: [0.5, 1.19, 0.24], rot: [-0.3, 0, 0], tint: '#4b4a45', bevel: 0.008 }); m.group({ at: [-0.3, 0.976, 0.34], rot: [-Math.PI / 2, 0, 0.3] }, () => thing(m, 1, 3, 0.36, 0.3, [0, -0.15, 0])) }) } },
  bench: { size: [2, 0.95, 0.7], draw: (m, r) => { for (const x of [-0.9, 0.9]) for (const z of [0.08, 0.6]) m.box('metal-painted', [0.06, 0.86, 0.06], { at: [x, 0.43, z], tint: '#55585a', bevel: 0 }); m.box('planks', [2, 0.06, 0.7], { at: [0, 0.89, 0.35], tint: '#5f5244' }); m.box('metal-painted', [1.8, 0.03, 0.5], { at: [0, 0.25, 0.35], tint: '#5c5a52', bevel: 0 }); m.fine(() => { m.box('metal-painted', [0.16, 0.14, 0.24], { at: [0.75, 1, 0.55], tint: '#4d5a60' }); for (let i = 0; i < 9; i++) m.box('metal-rusted', [r.range(0.03, 0.09), r.range(0.02, 0.09), r.range(0.1, 0.28)], { at: [r.range(-0.85, 0.5), 0.95, r.range(0.12, 0.6)], rot: [0, r.range(0, 3), 0] }); for (let i = 0; i < 4; i++) m.box('metal-rusted', [r.range(0.2, 0.4), 0.2, 0.3], { at: [-0.7 + i * 0.45, 0.37, 0.35], tint: r.pick(['#6b4a38', '#5c5a52']) }) }) } },
}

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
  const rail = (y: number, k: number): Vec3[] => [[0.1, 0.18 + y, k], [run, rise + y, k]]
  m.tube('metal-rusted', rail(0.92, wide - 0.05), 0.02, { seg: 6 })
  m.fine(() => { m.tube('metal-rusted', rail(0.5, wide - 0.05), 0.012, { seg: 4 }); for (let i = 0; i <= n; i += 2) m.tube('metal-rusted', [[Math.max(0.1, i * dx), i * dy + 0.1, wide - 0.05], [Math.max(0.1, i * dx), i * dy + 1.06, wide - 0.05]], 0.012, { seg: 4 }) })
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
  for (let i = 0; i <= n; i++) {
    const x = clamp((i / n - 0.5) * s.w, -s.w / 2 + s.thick + 0.12, s.w / 2 - s.thick - 0.12), y = s.top - 0.15, up = (z: number) => s.top - 0.1 + rise * (1 - Math.abs(z) / (s.d / 2))
    for (const k of [-1, 1]) { m.box('metal-painted', [0.2, y, 0.02], { at: [x, y / 2, k * half + 0.09], tint, bevel: 0 }); m.box('metal-painted', [0.2, y, 0.02], { at: [x, y / 2, k * half - 0.09], tint, bevel: 0 }); m.box('metal-painted', [0.02, y, 0.18], { at: [x, y / 2, k * half], tint, bevel: 0 }) }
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
    const holes: P2[][] = hole ? [[[hole[0], hole[1]], [hole[2], hole[1]], [hole[2], hole[3]], [hole[0], hole[3]]]] : []
    // Its shadow counts as one of the house: without it the sun falls from the windows upstairs to the ground floor.
    m.small(() => m.group({ at: [0, y - SLAB, 0], rot: [Math.PI / 2, 0, 0] }, () => m.plate(cut || r.chance(s.damage * 0.25) ? 'plaster-damaged' : 'wall', ring, { holes, depth: SLAB, tint: '#c4c0b5', tone: 1, edge: 'concrete', edgeTint: '#8d877b', back: s.plain ? 'concrete' : r.pick<Skin>(['planks', 'concrete']), backTint: r.pick(['#7c6c58', '#857e70', '#86796a']) })), false)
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
    lampOf(m, 'work', [0, s.top + 0.1, 0], 0.7); bulbs.push({ name: 'bulb', x: 0, y: s.top - 0.72, z: 0, turn: 0 })
    m.paint = own
    return { rooms, posts, lamps: bulbs }
  }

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
  }
  m.paint = own
  return { rooms, posts, lamps: bulbs }
}

/** A lamp under the ceiling at `at`: cloth shade at home, tubes in offices and shops, enamel elsewhere. */
function lampOf(m: Mason, kind: RoomKind, at: Vec3, drop = 0.7) {
  const [x, y, z] = at
  m.fine(() => {
    if (kind === 'office' || kind === 'shop') { m.box('metal-painted', [1.25, 0.05, 0.17], { at: [x, y - 0.035, z], tint: '#a5a499', bevel: 0.006 }); for (const k of [-0.045, 0.045]) m.tube('plastic', [[x - 0.58, y - 0.08, z + k], [x + 0.58, y - 0.08, z + k]], 0.015, { seg: 8, tint: '#d2d2c8', tone: 1.4 }); return }
    m.tube('rubber', [[x, y, z], [x + 0.02, y - drop * 0.7, z], [x, y - drop, z]], 0.006, { seg: 4 })
    if (kind === 'living' || kind === 'bedroom') { const p: P2[] = [[0.21, -0.2], [0.13, 0.02]]; m.lathe('fabric', p, { at: [x, y - drop, z], seg: 18, tint: '#a8926c' }); m.lathe('fabric', p.slice().reverse(), { at: [x, y - drop, z], seg: 18, tint: '#a8926c' }); return }
    m.lathe('metal-painted', [[0.02, 0.1], [0.05, 0.08], [0.17, 0], [0.175, 0], [0.05, 0.095], [0.02, 0.115]], { at: [x, y - drop - 0.1, z], seg: 16, tint: kind === 'kitchen' ? '#9aa39b' : '#6d6a60' })
  })
}

interface Floor { f: number; y: number; h: number; inside: boolean; busy: Rect[]; gone: Rect | null; walls: Wall[]; holed: Rect[]; stuff: Rect[]; posts: Place[]; stair: Climb | null }
/** Floor covering, furniture, pictures, curtains and the lamp of one room. */
function furnish(m: Mason, s: Interior, q: Room, o: Floor, r: Rng, bulbs: Place[]) {
  const { y, h, inside, busy, walls } = o, X = s.w / 2 - s.thick, Z = s.d / 2 - s.thick, [x0, z0, x1, z1] = q.rect, area = (x1 - x0) * (z1 - z0), y1 = (o.f + 1) * s.storey
  if (q.floor) for (const [a, b, c, d] of tiles(q.rect, o.holed)) { const [u0, v0] = coverUv(q.floor, a, -d), [u1, v1] = coverUv(q.floor, c, -b); m.quad(q.floor, [a, y + 0.004, d], [c, y + 0.004, d], [c, y + 0.004, b], [a, y + 0.004, b], { uv: [u0, v0, u1, v1], tint: q.floorTint }) }
  // The four walls of the room, each with its back to the left when walked along, and whether it is an outer one.
  const lines = ([[[x0, z0], [x1, z0], 2, z0 < -Z + 0.05], [[x1, z0], [x1, z1], 1, x1 > X - 0.05], [[x1, z1], [x0, z1], 0, z1 > Z - 0.05], [[x0, z1], [x0, z0], 3, x0 < -X + 0.05]] as [P2, P2, number, boolean][])
  /** Free of doors, windows and passages between y0 and y1 on that wall, for something 2 * e wide at u. */
  const open = ([a, b, side, outer]: [P2, P2, number, boolean], u: number, e: number, lo: number, hi: number) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), x = a[0] + ((b[0] - a[0]) * u) / L, z = a[1] + ((b[1] - a[1]) * u) / L
    if (outer) return !s.openings.some((w) => { if (w.side !== side || w.y >= hi || w.y + w.h <= lo) return false; const p = inward(s, w.side, w.x); return Math.abs(p.x - x) + Math.abs(p.z - z) < w.w / 2 + e + 0.05 })
    return !walls.some((w) => { const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), gx = w.a[0] + ((w.b[0] - w.a[0]) * w.gap) / l, gz = w.a[1] + ((w.b[1] - w.a[1]) * w.gap) / l; return Math.hypot(gx - x, gz - z) < DOOR / 2 + e + (w.rough ? 0.45 : 0.12) })
  }
  const set = FURNITURE[q.kind], tall: Rect[] = [], cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hole = (x: number, z: number, e: number) => o.holed.some((w) => touch([x - e, z - e, x + e, z + e], w)) || !!(o.stair && touch([x - e, z - e, x + e, z + e], o.stair.foot))
  let left = Math.round(clamp(area / 4.6, 2, set.length * 1.7) * (inside ? 1 : 0.6))
  // A table with chairs in the middle of a kitchen, a low one between the seats, a second desk back to back.
  const middle = q.kind === 'kitchen' || q.kind === 'shop' ? 'table' : q.kind === 'living' ? 'coffee' : q.kind === 'office' ? 'desk' : null
  if (middle && area > 11) {
    const P = PIECES[middle]!, e = Math.max(P.size[0], P.size[2]) / 2 + 0.1
    for (let i = 0; i < 12; i++) {
      const x = cx + r.range(-0.2, 0.2) * i * 0.3 * (x1 - x0), z = cz + r.range(-0.2, 0.2) * i * 0.3 * (z1 - z0), at: Rect = [x - e, z - e, x + e, z + e]
      if (at[0] < x0 + 0.9 || at[2] > x1 - 0.9 || at[1] < z0 + 0.9 || at[3] > z1 - 0.9 || busy.some((w) => touch(at, w, 0.1))) continue
      const turn = r.int(0, 3) * (Math.PI / 2) + r.range(-0.15, 0.15); busy.push(at); o.stuff.push(at); left--
      m.group({ at: [x, y, z], rot: [0, turn, 0] }, () => m.group({ at: [0, 0, -P.size[2] / 2] }, () => { const own = m.cast; m.cast = false; P.draw(m, r); if (middle === 'table') for (const k of [-1, 1]) chair(m, [k * 1.02, 0, 0.4], -k * Math.PI / 2 + r.range(-0.3, 0.3), r.chance(0.15), r); m.cast = own; m.hull([P.size[0], 0.06, P.size[2]], [0, (P.low ?? P.size[1]) - 0.06, P.size[2] / 2]); if (inside) m.hit({ size: [P.size[0], P.low ?? P.size[1], P.size[2]], at: [0, 0, P.size[2] / 2], tag: 'wood' }) }))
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
      m.group({ at: [x, y, z], rot: [0, Math.atan2(nx, nz), 0] }, () => { const own = m.cast; m.cast = false; P.draw(m, r); m.cast = own; m.hull(k === 'table' ? [P.size[0], 0.06, P.size[2]] : [P.size[0] * 0.94, low * 0.96, P.size[2] * 0.9], [0, k === 'table' ? 0.7 : 0, P.size[2] / 2]); if (inside) m.hit({ size: [P.size[0], low, P.size[2]], at: [0, 0, P.size[2] / 2], tag: 'wood' }) })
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
  const spot = [[cx, cz], [cx - (x1 - x0) * 0.25, cz], [cx + (x1 - x0) * 0.25, cz], [cx, cz + (z1 - z0) * 0.25]].find(([x, z]) => !hole(x!, z!, 0.35))
  if (spot) { lampOf(m, q.kind, [spot[0]!, y + h, spot[1]!]); if (inside) bulbs.push({ name: 'bulb', x: spot[0]!, y: y + h - (q.kind === 'office' || q.kind === 'shop' ? 0.14 : 0.78), z: spot[1]!, turn: 0 }) }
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
