import * as THREE from 'three'
import { TAU, type Vec3 } from '../engine/math'
import type { Sculpt } from '../engine/sculpt'

// What makes one kind of car differ from the next: outline, windows, lamps, seats, wheels.

export type CarKind = 'hatchback' | 'saloon' | 'pickup' | 'van' | 'sports' | 'truck' | 'bus' | 'military'
export type V3 = [number, number, number]
export type P2 = readonly [number, number]
export type Row = readonly P2[]
/** Smooth curve through [position, value] pairs, sorted from the tail to the nose. */
export const knots = (k: Row, z: number) => {
  if (z <= k[0]![0]) return k[0]![1]
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i]!, b = k[i + 1]!
    if (z > b[0]) continue
    const h = b[0] - a[0], t = (z - a[0]) / h, p = k[i - 1] ?? a, n = k[i + 2] ?? b
    const s = (b[1] - a[1]) / h, m0 = p === a ? s : slope((a[1] - p[1]) / (a[0] - p[0]), s), m1 = n === b ? s : slope(s, (n[1] - b[1]) / (n[0] - b[0]))
    const t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * b[1] + (t3 - t2) * h * m1
  }
  return k[k.length - 1]![1]
}
const slope = (a: number, b: number) => (a * b <= 0 ? 0 : (2 * a * b) / (a + b))

// ---- Designs ----------------------------------------------------------------

/** kind, from and to along the outline in metres (negative: from the middle of the tail), from and to height. Same number twice, -a and a: across the middle. */
export type Lamp = readonly ['head' | 'round' | 'tail' | 'stack' | 'mesh' | 'slats' | 'plate', number, number, number, number, { skew?: number; round?: number; flip?: boolean; back?: boolean }?]
export interface Tools { /** Where the hips of a driver go. */ hip?: V3; d: Design; detail: 0 | 1; wreck: boolean; driver: boolean; side(z: number, y: number): number; pillar(z: number, y: number): number; belt(z: number): number; low(z: number): number; top(z: number): number; roof(z: number): number }
export interface Design {
  /** Half width, nose and tail along Z, front and rear axle, wheel radius and tyre width. */
  w: number; front: number; rear: number; axles: P2; r: number; tyre: number
  /** Corners seen from above: share of the half width, metres behind the nose. */
  nose: Row; tail: Row
  /** Heights along the car: underside, shoulder line, middle of bonnet and deck, crease in the side. */
  low: Row; belt: Row; top: Row; crease?: Row
  /** Cross-sections, eight points each: metres inward, share of the height. */
  side?: Row; face?: Row; back?: Row
  crown?: number; flare?: number; archTop?: number; matt?: boolean; duals?: boolean
  cabin: { base: P2; top: P2; wide: P2; roof: Row; nose?: Row; tail?: Row; crown?: number; rail?: number; bulge?: number; pane?: P2; pillar?: number; lead?: number; round?: number; back?: number | false; frames?: boolean; dark?: number; sides: readonly (readonly [number | null, number | null, number?])[] }
  doors: Row
  lines: { bonnet?: Vec3; deck?: P2; open?: Vec3; bumpers?: readonly (readonly [number, number, boolean?])[]; gate?: P2; flap?: P2; trims?: readonly Row[]; cladding?: readonly Row[]; sunroof?: Vec3 }
  lamps: readonly Lamp[]
  seat: Vec3; colors: readonly string[]; mass: number
  parts(s: Sculpt, k: Tools): void
  wheel(s: Sculpt, r: number, w: number, detail: number, wreck: boolean): void
}
const PAINT = '#ff00ff', TYRE = '#0000ff', BLACK = '#0b0b0c', DARK = '#17181a', STEEL = '#8d9092', CLOTH = '#1d1e21', PLASTIC = { color: BLACK, rough: 0.62 }, CHROME = { color: '#b9bcc0', rough: 0.16, metal: 1 }

export type Rim = { style: 'spokes' | 'steel' | 'dish'; n?: number; color?: string; rim?: number; mud?: boolean; twin?: boolean }
/** Outer face toward +X, axle through the middle. */
const wheelOf = (o: Rim): Design['wheel'] => (s, r, w, detail, wreck) => {
  const b = o.rim ?? 0.66, seg = detail ? 36 : 14, metal = { color: o.color ?? '#83868a', rough: 0.34, metal: 0.85 }
  s.group({ rot: [0, 0, -Math.PI / 2] }, () => {
    if (!wreck) {
      const t = (y: number) => y * w, wall = (k: number): P2[] => [[b * r, t(0.4)], [(b + 0.1) * r, t(0.47)], [0.86 * r, t(0.5)], [0.94 * r, t(0.47)], [0.984 * r, t(0.41)]].map(([a, y]) => [a!, y! * k] as P2)
      s.paint({ color: TYRE, rough: o.mud ? 0.95 : 0.8, metal: 0 }); s.lathe(wall(-1), { seg }); s.lathe([...wall(1)].reverse(), { seg }); s.lathe([[0.984 * r, t(-0.41)], [r, t(-0.3)], [r, t(0.3)], [0.984 * r, t(0.41)]], { seg, metal: 1 })
      if (o.mud && detail) for (let i = 0; i < 22; i++) for (const k of [1, -1]) { const a = ((i + (k > 0 ? 0 : 0.5)) / 22) * TAU; s.box([0.055 * r * 2, w * 0.2, 0.09], { at: [Math.sin(a) * r * 0.985, k * w * 0.36, Math.cos(a) * r * 0.985], rot: [0, a + Math.PI / 2, 0], round: 0.006, metal: 0 }) }
    }
    s.paint({ ...metal })
    s.lathe([[(b + 0.012) * r, 0.4 * w], [b * r, 0.445 * w], [(b - 0.025) * r, 0.44 * w], [(b - 0.05) * r, 0.38 * w], [(b - 0.08) * r, 0.2 * w], [(b - 0.09) * r, -0.36 * w], [0.1 * r, -0.37 * w]], { seg: detail ? 30 : 12 })
    if (o.style !== 'dish') s.lathe([[0.46 * r, -0.08 * w], [0.46 * r, -0.02 * w], [0.2 * r, -0.02 * w]], { seg: 20, color: '#6b625a', rough: 0.42, metal: 0.9 })
    if (o.style === 'spokes') {
      const n = o.n ?? 5, edge = (b - 0.05) * r
      for (let i = 0; i < n; i++) for (const q of o.twin && detail ? [-1, 1] : [0]) s.group({ rot: [0, (i / n) * TAU + q * 0.17, 0] }, () => s.loft([{ at: [0, 0.2 * w, 0.08 * r], w: (o.twin ? 0.045 : 0.085) * r, d: 0.12 * w, n: 3 }, { at: [-q * 0.02 * r, 0.31 * w, 0.3 * r], w: (o.twin ? 0.03 : 0.055) * r, d: 0.075 * w, n: 3 }, { at: [-q * 0.045 * r, 0.33 * w, edge], w: (o.twin ? 0.04 : 0.075) * r, d: 0.07 * w, n: 3 }], { seg: 8, open: true }))
      s.lathe([[0.17 * r, 0.05 * w], [0.17 * r, 0.27 * w], [0.12 * r, 0.31 * w], [0.09 * r, 0.31 * w]], { seg: 18 }); s.lathe([[0.085 * r, 0.27 * w], [0.08 * r, 0.33 * w], [0, 0.34 * w]], { seg: 14, color: DARK, metal: 0, rough: 0.4 })
      if (detail) for (let i = 0; i < 5; i++) { const a = ((i + 0.5) / 5) * TAU; s.cylinder(0.026 * r, 0.026 * r, 0.05, { at: [Math.sin(a) * 0.125 * r, 0.28 * w, Math.cos(a) * 0.125 * r], seg: 6, color: '#4a4c4f' }) }
    } else {
      const deep = o.style === 'dish', y = (k: number) => k * w
      s.lathe(deep ? [[(b - 0.06) * r, y(0.36)], [(b - 0.13) * r, y(-0.02)], [0.33 * r, y(-0.06)], [0.3 * r, y(0.12)], [0.24 * r, y(0.17)], [0, y(0.18)]] : [[(b - 0.045) * r, y(0.34)], [(b - 0.12) * r, y(0.17)], [0.4 * r, y(0.2)], [0.26 * r, y(0.31)], [0.12 * r, y(0.33)], [0.1 * r, y(0.37)], [0, y(0.38)]], { seg: detail ? 30 : 12, rough: 0.55, metal: 0.5 })
      const holes = deep ? 8 : 14, at = deep ? 0.43 : 0.47
      for (let i = 0; i < holes; i++) { const a = (i / holes) * TAU; s.ball([(deep ? 0.055 : 0.022) * r, 0.012, (deep ? 0.04 : 0.042) * r], { at: [Math.sin(a) * at * r, y(deep ? -0.045 : 0.185), Math.cos(a) * at * r], rot: [0, a, 0], color: '#050505', metal: 0, rough: 0.9, seg: 8 }) }
      const nuts = deep ? 10 : 5
      if (detail) for (let i = 0; i < nuts; i++) { const a = ((i + 0.3) / nuts) * TAU, q = deep ? 0.27 : 0.19; s.cylinder(0.028 * r, 0.026 * r, 0.035, { at: [Math.sin(a) * q * r, y(deep ? 0.17 : 0.32), Math.cos(a) * q * r], seg: 6, color: STEEL }) }
    }
  })
}

/** Seat with cushion, back and headrest. */
const seat = (s: Sculpt, x: number, y: number, z: number, w = 0.48, head = true) => {
  s.paint({ color: CLOTH, rough: 0.92, metal: 0 })
  s.box([w, 0.17, 0.5], { at: [x, y, z + 0.05], round: 0.06, rot: [-0.08, 0, 0] }); s.box([w * 0.96, 0.6, 0.15], { at: [x, y + 0.33, z - 0.24], round: 0.065, rot: [-0.24, 0, 0] })
  if (head) s.box([w * 0.52, 0.17, 0.1], { at: [x, y + 0.71, z - 0.34], round: 0.045, rot: [-0.18, 0, 0] })
}
/** Someone seated, for cars that are only seen from outside. */
const sitter = (s: Sculpt, x: number, y: number, z: number) => {
  s.loft([{ at: [x, y + 0.08, z - 0.08], w: 0.18, d: 0.12, n: 2.6 }, { at: [x, y + 0.32, z - 0.13], w: 0.19, d: 0.12, n: 2.6 }, { at: [x, y + 0.5, z - 0.18], w: 0.21, d: 0.1, n: 2.6 }, { at: [x, y + 0.57, z - 0.19], w: 0.07, d: 0.06 }], { seg: 10, color: '#2c3036', rough: 0.95 })
  s.ball([0.078, 0.112, 0.095], { at: [x, y + 0.7, z - 0.17], color: '#8a6450', rough: 0.7, seg: 10 }); s.ball([0.084, 0.088, 0.1], { at: [x, y + 0.75, z - 0.19], color: '#1d1713', rough: 0.9, seg: 10 })
  for (const k of [1, -1]) s.tube([[x + k * 0.2, y + 0.47, z - 0.16], [x + k * 0.24, y + 0.26, z + 0.02], [x + k * 0.13, y + 0.32, z + 0.27]], 0.045, { color: '#2c3036', rough: 0.95, seg: 6, steps: 5 })
}
interface Inside { rows: readonly number[]; y?: number; wheelX?: number; bench?: boolean; dash?: number; /** Low rear seat under a sloping window. */ headless?: boolean }
/** Floor, wheel housings, dashboard, seats: what one sees through the glass and the arches. */
const inside = (s: Sculpt, k: Tools, o: Inside) => {
  const { d } = k, fy = k.low(0) + 0.07, x = o.wheelX ?? d.w * 0.41, c = d.cabin, y = o.y ?? fy + 0.27, z0 = c.base[0] - (o.dash ?? 0.3), dy = k.belt(z0) - 0.05, hub = d.r + 0.05
  k.hip = [x, y + 0.15, o.rows[0]! - 0.09]
  s.paint({ color: '#0a0a0b', rough: 0.95, metal: 0 })
  const inner = d.w - d.tyre - 0.16, mid = (d.axles[0] + d.axles[1]) / 2, span = d.axles[0] - d.axles[1] - 2 * hub - 0.04
  s.box([inner * 2, 0.05, d.front - d.rear - 0.4], { at: [0, fy, (d.front + d.rear) / 2], round: 0.01 }); s.box([d.w * 2 - 0.16, 0.05, span], { at: [0, fy, mid], round: 0.01 })
  if (c.base[0] < d.front - 0.5) s.box([inner * 1.7, Math.max(0.1, k.belt(d.front - 0.3) - fy - 0.2), d.front - c.base[0] - 0.4], { at: [0, (fy + k.belt(d.front - 0.3) - 0.2) / 2, (d.front + c.base[0]) / 2 - 0.05], round: 0.03 })
  for (const az of d.axles) for (const q of [1, -1]) {
    const g = new THREE.CylinderGeometry(hub, hub, d.w - inner, k.detail ? 20 : 8, 1, true, 0, Math.PI).rotateZ(Math.PI / 2)
    s.geometry(g, { at: [q * ((d.w + inner) / 2 - 0.035), d.r, az] }); g.dispose()
    s.box([0.02, hub, hub * 2], { at: [q * inner, d.r + hub / 2, az], round: 0.002 }); s.box([d.w * 0.5, 0.07, 0.08], { at: [q * d.w * 0.35, d.r, az], round: 0.03, color: '#1a1512' })
  }
  if (!k.detail) { s.paint({ color: CLOTH, rough: 0.9 }); for (const z of o.rows) s.box([d.w * 1.5, 0.75, 0.16], { at: [0, y + 0.36, z - 0.24], round: 0.03, rot: [-0.2, 0, 0] }) } else o.rows.forEach((z, i) => { if (i === 0 || !(o.bench ?? true)) { seat(s, x, y, z); seat(s, -x, y, z) } else { seat(s, 0, y + 0.02, z, d.w * 1.42, false); for (const q of o.headless ? [] : [-0.42, 0.42]) s.box([0.24, 0.13, 0.08], { at: [q, y + 0.71, z - 0.35], round: 0.035, rot: [-0.18, 0, 0] }) } })
  s.paint({ color: '#141517', rough: 0.72, metal: 0 })
  const dw = Math.min(k.side(z0, dy), c.wide[0]) - 0.05
  s.box([dw * 2, 0.17, 0.42], { at: [0, dy - 0.045, z0], round: 0.07, seg: 3 }); s.box([dw * 2, dy - fy - 0.1, 0.2], { at: [0, (dy + fy) / 2 - 0.05, z0 + 0.1], round: 0.03 })
  if (k.detail) {
    s.box([0.4, 0.1, 0.2], { at: [x, dy + 0.055, z0 - 0.09], round: 0.045 }); s.box([0.24, dy - fy - 0.12, 0.55], { at: [0, (fy + dy) / 2 - 0.1, z0 - 0.3], round: 0.05 })
    s.group({ at: [x, dy - 0.02, z0 - 0.4], rot: [-1.12, 0, 0] }, () => { s.torus(0.178, 0.0155, { color: '#0d0d0e', rough: 0.5, seg: 30 }); s.ball([0.062, 0.03, 0.055], { color: '#0d0d0e', seg: 12 }); for (const a of [0, 2.2, -2.2]) s.box([0.032, 0.014, 0.17], { at: [Math.sin(a) * 0.09, 0, Math.cos(a) * 0.09], rot: [0, a, 0], round: 0.005 }) })
    s.tube([[x, dy - 0.03, z0 - 0.36], [x, dy - 0.06, z0 - 0.1]], 0.035, { steps: 1, seg: 8 })
  }
  if (k.driver) sitter(s, x, y + 0.05, o.rows[0]!)
}
const both = (s: Sculpt, fn: (q: 1 | -1) => void) => s.mirror(fn)
/** Mirrors, handles, wipers, exhaust. Mirrors are black: a small spot of bare paint beside a dusty body looks like plastic. */
const outside = (s: Sculpt, k: Tools, o: { mirror: Vec3; big?: boolean; handles?: readonly number[]; pipe?: Vec3; plain?: boolean; wipers?: boolean; aerial?: Vec3 }) => {
  const [mx, my, mz] = o.mirror, b = o.big ? 1.5 : 1
  both(s, (q) => {
    s.box([0.19 * (o.big ? 1.05 : 1), 0.125 * b, 0.085], { at: [q * mx, my, mz], round: 0.04, seg: 2, color: BLACK, rough: 0.5 }); s.box([0.165, 0.1 * b, 0.012], { at: [q * mx, my, mz - 0.042], round: 0.005, color: '#9aa0a6', rough: 0.04, metal: 1 })
    s.box([0.13, 0.035, 0.05], { at: [q * (mx - 0.12), my - 0.05 * b, mz + 0.005], round: 0.015, ...PLASTIC })
    if (k.detail) for (const z of o.handles ?? []) { const y = k.belt(z) - 0.125; s.box([0.022, 0.026, 0.17], { at: [q * (k.side(z, y) + 0.018), y, z], round: 0.01, color: o.plain ? BLACK : PAINT, rough: 0.4 }); s.box([0.006, 0.05, 0.1], { at: [q * (k.side(z, y) + 0.001), y - 0.004, z], round: 0.002, color: '#050505', rough: 0.9 }) }
  })
  if (o.wipers !== false && k.detail) for (const x of [0.62, -0.08]) { const z = k.d.cabin.base[0] - 0.05, y = k.belt(z) + 0.035, w = k.d.cabin.wide[0]; s.tube([[x * w, y, z], [(x - 0.32) * w, y + 0.05, z - 0.03], [(x - 0.58) * w, y + 0.045, z + 0.015]], 0.007, { ...PLASTIC, seg: 5, steps: 3 }) }
  if (o.pipe) s.lathe([[0.03, 0], [0.034, 0.005], [0.034, 0.13], [0.03, 0.135], [0.028, 0.01]], { at: o.pipe, rot: [-Math.PI / 2, 0, 0], color: '#5b5652', rough: 0.4, metal: 0.9, seg: 14 })
  if (o.aerial && k.detail) s.tube([o.aerial, [o.aerial[0], o.aerial[1] + 0.17, o.aerial[2] - 0.13]], 0.005, { ...PLASTIC, seg: 5, steps: 1 })
}
export const SIDE: Row = [[0.17, 0.03], [0.05, 0], [0.012, 0.1], [0, 0.3], [0, 0.52], [0.012, 0.74], [0.04, 0.95], [0.12, 1.02]]
export const FRONT: Row = [[0.3, 0.05], [0.1, 0], [0.035, 0.1], [0, 0.28], [0.004, 0.46], [0.022, 0.7], [0.07, 0.91], [0.22, 1.01]], UPRIGHT: Row = [[0.2, 0.05], [0.07, 0], [0.02, 0.1], [0, 0.26], [0.004, 0.5], [0.012, 0.8], [0.035, 0.96], [0.15, 1.02]]
export const REAR: Row = [[0.3, 0.05], [0.09, 0.02], [0.015, 0.14], [0, 0.32], [0.012, 0.52], [0.028, 0.76], [0.06, 0.97], [0.16, 1.03]]
const NOSE: Row = [[0, 0], [0.35, 0.014], [0.66, 0.07], [0.87, 0.21], [0.97, 0.44], [1, 0.82]], TAIL: Row = [[0, 0], [0.38, 0.01], [0.7, 0.05], [0.9, 0.17], [0.985, 0.38], [1, 0.75]]
const FLAT: Row = [[0, 0], [0.4, 0.006], [0.76, 0.03], [0.94, 0.1], [1, 0.24], [1, 0.5]]
const BOX: Row = [[0, 0], [0.45, 0], [0.8, 0.012], [0.955, 0.04], [1, 0.11], [1, 0.34]]
const STREET = ['#84888a', '#b9bab7', '#1c1e21', '#4c5154', '#1d2632', '#43191a', '#2f3831', '#8c8474', '#5d676d', '#c6c6c1', '#2e2420'] as const

export const DESIGNS: Record<CarKind, Design> = {
  hatchback: {
    w: 0.885, front: 2.02, rear: -2.0, axles: [1.24, -1.3], r: 0.315, tyre: 0.205, nose: NOSE, tail: TAIL,
    low: [[-2, 0.27], [-1.2, 0.2], [1.2, 0.19], [2, 0.2]], belt: [[-2, 0.95], [-1.2, 0.965], [0, 0.93], [0.9, 0.885], [1.5, 0.81], [2.02, 0.68]], top: [[-2, 0.97], [0.8, 0.98], [1.3, 0.92], [1.7, 0.845], [2.02, 0.74]], crease: [[-2, 0.8], [-1, 0.76], [1, 0.71], [2, 0.62]],
    flare: 0.02, cabin: { base: [1.0, -1.9], top: [0.24, -1.62], wide: [0.79, 0.6], roof: [[-1.7, 1.4], [-1, 1.455], [-0.3, 1.462], [0.3, 1.405]], sides: [[null, -0.2], [-0.29, -1.1], [-1.2, null, 0.1]], back: 0.2 },
    doors: [[0.92, -0.245], [-0.245, -1.15]], lines: { bonnet: [0.98, 1.86, 0.74], bumpers: [[0.545, 1.0], [0.56, 0.95, true]], gate: [0.7, 0.55], flap: [-1.5, 0.76], trims: [[[-0.1, 0.2], [0.72, 0.2], [0.66, 0.36], [-0.1, 0.36]], [[-0.75, 0.1], [0.1, 0.1], [0.1, 0.36], [-0.7, 0.36]]] },
    lamps: [['head', 0.5, 1.0, 0.555, 0.685, { flip: true, skew: -0.5, round: 0.04 }], ['mesh', -0.42, 0.42, 0.6, 0.665, { round: 0.02 }], ['mesh', -0.5, 0.5, 0.24, 0.345, { round: 0.03 }], ['plate', -0.26, 0.26, 0.405, 0.51, { round: 0.008 }], ['tail', -1.05, -0.62, 0.7, 0.88, { round: 0.045, skew: 0.2 }], ['plate', -0.26, 0.26, 0.6, 0.71, { round: 0.008, back: true }]],
    seat: [0.37, 0.2, 0.0], colors: STREET, mass: 1.1,
    parts(s, k) { inside(s, k, { rows: [0.02, -0.85] }); outside(s, k, { mirror: [0.98, 0.99, 0.66], handles: [-0.1, -1.0], pipe: [0.5, 0.27, -1.8], aerial: [0, 1.42, -1.5] }) },
    wheel: wheelOf({ style: 'steel', color: '#7e8184' }),
  },
  saloon: {
    w: 0.915, front: 2.32, rear: -2.36, axles: [1.42, -1.4], r: 0.33, tyre: 0.225, nose: NOSE, tail: TAIL,
    low: [[-2.36, 0.28], [-1.3, 0.2], [1.3, 0.19], [2.3, 0.2]], belt: [[-2.36, 0.93], [-1.6, 0.965], [0, 0.93], [1, 0.875], [1.7, 0.79], [2.32, 0.655]], top: [[-2.36, 0.99], [-1.4, 1.04], [0.8, 0.97], [1.4, 0.91], [1.9, 0.83], [2.32, 0.715]], crease: [[-2.3, 0.79], [-1, 0.76], [1, 0.71], [2.3, 0.6]],
    flare: 0.02, cabin: { base: [1.06, -1.78], top: [0.2, -1.05], wide: [0.81, 0.6], roof: [[-1.15, 1.385], [-0.7, 1.435], [-0.2, 1.445], [0.3, 1.39]], sides: [[null, -0.2], [-0.29, -1.1], [-1.19, null, 0.02]] },
    doors: [[0.95, -0.245], [-0.245, -1.2]], lines: { bonnet: [1.02, 2.14, 0.77], deck: [-1.62, 0.74], bumpers: [[0.54, 1.0], [0.56, 1.0, true]], gate: [0.72, 0.63], flap: [-1.72, 0.79], trims: [[[-0.1, 0.2], [0.76, 0.2], [0.7, 0.33], [-0.1, 0.33]], [[-0.72, 0.1], [0.1, 0.1], [0.1, 0.35], [-0.66, 0.35]]], sunroof: [0.02, -0.55, 0.42] },
    lamps: [['head', 0.5, 1.02, 0.54, 0.66, { flip: true, skew: -0.45, round: 0.045 }], ['slats', -0.42, 0.42, 0.545, 0.675, { round: 0.035 }], ['mesh', -0.55, 0.55, 0.225, 0.315, { round: 0.03 }], ['plate', -0.26, 0.26, 0.39, 0.495, { round: 0.008 }], ['tail', -1.08, -0.56, 0.7, 0.86, { round: 0.04, skew: 0.15 }], ['plate', -0.26, 0.26, 0.68, 0.79, { round: 0.008, back: true }]],
    seat: [0.375, 0.2, 0.05], colors: STREET, mass: 1.35,
    parts(s, k) { inside(s, k, { rows: [0.08, -0.72], headless: true }); outside(s, k, { mirror: [1.01, 0.99, 0.7], handles: [-0.1, -1.04], pipe: [0.55, 0.265, -2.12] }); both(s, (q) => s.tube([[q * 0.78, 0.985, 0.6], [q * 0.8, 0.985, -0.5], [q * 0.79, 0.99, -1.2]], 0.006, { ...CHROME, seg: 5, steps: 4 })) },
    wheel: wheelOf({ style: 'spokes', n: 5, twin: true }),
  },
  sports: {
    w: 0.955, front: 2.2, rear: -2.18, axles: [1.32, -1.26], r: 0.34, tyre: 0.27, nose: [[0, 0], [0.32, 0.03], [0.62, 0.12], [0.85, 0.31], [0.965, 0.56], [1, 0.9]], tail: [[0, 0], [0.38, 0.02], [0.72, 0.08], [0.92, 0.22], [0.99, 0.45], [1, 0.8]],
    low: [[-2.18, 0.24], [-1.2, 0.14], [1.2, 0.13], [2.2, 0.15]], belt: [[-2.18, 0.83], [-1.4, 0.88], [-0.6, 0.83], [0.3, 0.775], [1.25, 0.76], [1.75, 0.68], [2.2, 0.52]], top: [[-2.18, 0.89], [-1.3, 0.95], [0.6, 0.82], [1.2, 0.755], [1.7, 0.67], [2.2, 0.57]], crease: [[-2.1, 0.72], [-0.9, 0.62], [0.9, 0.55], [2, 0.5]],
    flare: 0.045, cabin: { base: [0.86, -1.75], top: [0.02, -0.72], wide: [0.79, 0.54], roof: [[-0.9, 1.16], [-0.5, 1.225], [-0.1, 1.225], [0.1, 1.17]], sides: [[null, -0.5], [-0.6, -1.0, -0.18]], lead: 0.22, back: 0.16, pane: [0.16, 0.87], dark: 0.55 },
    doors: [[0.8, -0.5]], lines: { bonnet: [0.84, 1.98, 0.68], deck: [-1.55, 0.76], bumpers: [[0.5, 1.08], [0.52, 1.0, true]], flap: [-0.95, 0.76], trims: [[[-0.1, 0.1], [0.98, 0.1], [0.8, 0.3], [-0.1, 0.3]], [[-0.85, 0.05], [0.1, 0.05], [0.1, 0.38], [-0.78, 0.38]]], cladding: [[[0.88, 0.1], [-0.86, 0.1], [-0.86, 0.2], [0.88, 0.2]]] },
    lamps: [['head', 0.62, 1.12, 0.455, 0.56, { flip: true, skew: -0.9, round: 0.035 }], ['mesh', -0.62, 0.62, 0.17, 0.29, { round: 0.04 }], ['plate', -0.26, 0.26, 0.335, 0.435, { round: 0.008 }], ['tail', -1.0, -0.36, 0.68, 0.76, { round: 0.03 }], ['plate', -0.26, 0.26, 0.47, 0.58, { round: 0.008, back: true }]],
    seat: [0.37, 0.1, -0.16], colors: ['#5c1412', '#141517', '#a6a7a8', '#1a2536', '#6d4a18', '#34393d'], mass: 1.3,
    parts(s, k) { inside(s, k, { rows: [-0.12], y: 0.34 }); outside(s, k, { mirror: [1.0, 0.89, 0.46], handles: [-0.38], pipe: [0.34, 0.25, -2.08] }); s.lathe([[0.03, 0], [0.034, 0.005], [0.034, 0.13], [0.03, 0.135], [0.028, 0.01]], { at: [-0.34, 0.25, -2.08], rot: [-Math.PI / 2, 0, 0], color: '#5b5652', rough: 0.4, metal: 0.9, seg: 14 }); s.box([1.44, 0.02, 0.17], { at: [0, 0.965, -2.02], round: 0.009, rot: [0.12, 0, 0], color: PAINT, rough: 0.4 }); for (const x of [-0.5, 0.5]) s.box([0.03, 0.08, 0.1], { at: [x, 0.925, -2.0], round: 0.01, ...PLASTIC }) },
    wheel: wheelOf({ style: 'spokes', n: 10, color: '#45484c', rim: 0.72 }),
  },
  pickup: {
    w: 0.945, front: 2.62, rear: -2.68, axles: [1.72, -1.52], r: 0.395, tyre: 0.265, nose: FLAT, tail: BOX, face: UPRIGHT,
    low: [[-2.68, 0.52], [-1.4, 0.42], [1.4, 0.4], [2.62, 0.42]], belt: [[-2.68, 1.13], [-0.8, 1.13], [0.2, 1.12], [1.2, 1.1], [2, 1.06], [2.62, 0.97]], top: [[-2.68, 1.16], [0.7, 1.18], [1.4, 1.18], [2.1, 1.13], [2.62, 1.03]], crease: [[-2.6, 0.97], [2.6, 0.93]],
    flare: 0.05, crown: 0.4, cabin: { base: [1.12, -1.0], top: [0.46, -0.82], wide: [0.83, 0.68], roof: [[-0.9, 1.77], [-0.4, 1.815], [0.2, 1.81], [0.5, 1.765]], tail: BOX, sides: [[null, -0.05], [-0.14, null, 0.02]], pane: [0.13, 0.88] },
    doors: [[1.02, -0.095], [-0.095, -0.92]], lines: { bonnet: [1.1, 2.5, 0.8], open: [-1.12, -2.58, 0.76], bumpers: [[0.68, 1.1], [0.66, 0.9, true]], gate: [0.82, 0.68], flap: [-1.95, 0.98], trims: [[[-0.1, 0.35], [1.0, 0.35], [1.0, 0.68], [-0.1, 0.68]], [[-0.98, 0.35], [0.1, 0.35], [0.1, 0.66], [-0.98, 0.66]]], cladding: [[[1.2, 0.35], [-1.0, 0.35], [-1.0, 0.53], [1.2, 0.53]]] },
    lamps: [['head', 0.6, 0.98, 0.75, 0.92, { flip: true, round: 0.03 }], ['slats', -0.56, 0.56, 0.74, 0.93, { round: 0.03 }], ['plate', -0.26, 0.26, 0.5, 0.61, { round: 0.008 }], ['stack', -1.02, -0.86, 0.74, 1.06, { round: 0.02 }], ['plate', -0.26, 0.26, 0.7, 0.81, { round: 0.008, back: true }]],
    seat: [0.39, 0.52, 0.22], colors: ['#454b4d', '#b3b4b0', '#4e1c18', '#222426', '#4b5042', '#75694f', '#273039'], mass: 1.9,
    parts(s, k) {
      inside(s, k, { rows: [0.22, -0.55], y: 0.76 }); outside(s, k, { mirror: [1.06, 1.24, 0.78], big: true, handles: [0.03, -0.8], pipe: [0.6, 0.5, -2.36], plain: true, aerial: [-0.7, 1.16, 1.0] })
      s.paint({ color: '#1b1c1e', rough: 0.85, metal: 0 }); s.box([1.5, 0.03, 1.5], { at: [0, 0.68, -1.85], round: 0.008 }); for (let i = 0; i < 9; i++) s.box([0.05, 0.018, 1.46], { at: [-0.64 + i * 0.16, 0.7, -1.85], round: 0.006 })
      both(s, (q) => { s.box([0.03, 0.47, 1.5], { at: [q * 0.765, 0.91, -1.85], round: 0.008 }); s.box([0.12, 0.035, 1.56], { at: [q * 0.83, 1.15, -1.84], round: 0.012, ...PLASTIC }); s.box([0.2, 0.26, 0.78], { at: [q * 0.68, 0.8, -1.52], round: 0.05 }) })
      for (const z of [-1.11, -2.58]) s.box([1.54, 0.47, 0.03], { at: [0, 0.91, z], round: 0.008 }); s.box([1.7, 0.13, 0.12], { at: [0, 0.6, -2.66], round: 0.03, color: '#3a3c3f', rough: 0.4, metal: 0.8 })
    },
    wheel: wheelOf({ style: 'spokes', n: 6, color: '#5d6063', rim: 0.6, mud: true }),
  },
  van: {
    w: 0.985, front: 2.68, rear: -2.72, axles: [1.72, -1.6], r: 0.345, tyre: 0.225, nose: [[0, 0], [0.36, 0.02], [0.68, 0.1], [0.89, 0.27], [0.98, 0.55], [1, 0.95]], tail: BOX,
    low: [[-2.72, 0.36], [-1.4, 0.27], [1.4, 0.26], [2.68, 0.27]], belt: [[-2.72, 1.24], [0.6, 1.22], [1.4, 1.17], [2, 1.06], [2.68, 0.8]], top: [[-2.72, 1.25], [1.6, 1.26], [2.1, 1.12], [2.68, 0.88]], crease: [[-2.7, 0.82], [2.6, 0.72]],
    flare: 0.018, cabin: { base: [2.02, -2.7], top: [1.06, -2.64], wide: [0.945, 0.83], roof: [[-2.7, 2.27], [-1.8, 2.33], [0.4, 2.33], [1.1, 2.22]], tail: BOX, crown: 0.07, sides: [[null, 0.38]], pane: [0.05, 0.56], lead: 0.3, back: false, round: 0.08 },
    doors: [[1.42, 0.3], [0.3, -0.98]], lines: { bonnet: [1.96, 2.52, 0.76], bumpers: [[0.55, 1.1], [0.52, 0.8, true]], flap: [0.98, 0.98], gate: [0.0, 0.5], trims: [[[-0.1, 0.2], [1.1, 0.2], [1.1, 0.42], [0.8, 0.54], [-0.1, 0.54]], [[-0.98, 0.2], [0.1, 0.2], [0.1, 0.5], [-0.98, 0.5]]], cladding: [[[1.2, 0.6], [-1.1, 0.6], [-1.1, 0.72], [1.2, 0.72]]] },
    lamps: [['head', 0.6, 1.08, 0.66, 0.9, { flip: true, skew: -0.55, round: 0.05 }], ['slats', -0.5, 0.5, 0.6, 0.71, { round: 0.03 }], ['plate', -0.26, 0.26, 0.4, 0.51, { round: 0.008 }], ['stack', -1.07, -0.93, 0.82, 1.2, { round: 0.025 }], ['plate', -0.26, 0.26, 0.62, 0.73, { round: 0.008, back: true }]],
    seat: [0.45, 0.5, 0.88], colors: ['#d3d4d1', '#d3d4d1', '#9a9ea1', '#34424f', '#73603a', '#5f676b'], mass: 2,
    parts(s, k) { inside(s, k, { rows: [0.86], y: 0.78, dash: 0.42 }); s.box([1.7, 1.5, 0.04], { at: [0, 1.25, 0.32], color: '#1b1c1e', rough: 0.9, round: 0.01 }); outside(s, k, { mirror: [1.12, 1.3, 1.36], big: true, handles: [0.42, 0.18], plain: true }); s.box([1.86, 0.1, 0.12], { at: [0, 0.4, -2.72], round: 0.03, ...PLASTIC }); both(s, (q) => s.box([0.012, 0.02, 1.9], { at: [q * (k.side(-1.6, 1.06) + 0.004), 1.06, -1.72], round: 0.004, ...PLASTIC })) },
    wheel: wheelOf({ style: 'steel', color: '#8b8e90', rim: 0.6 }),
  },
  truck: {
    w: 1.08, front: 3.55, rear: 1.72, axles: [2.78, -1.95], r: 0.46, tyre: 0.27, nose: FLAT, tail: BOX, duals: true, archTop: 0.98, face: UPRIGHT,
    low: [[1.72, 0.62], [3.55, 0.48]], belt: [[1.72, 1.52], [2.6, 1.51], [3.55, 1.42]], top: [[1.72, 1.53], [3.55, 1.45]], flare: 0.03, crown: 0.3,
    cabin: { base: [3.5, 1.73], top: [3.2, 1.78], wide: [1.06, 0.95], roof: [[1.7, 2.6], [2.2, 2.68], [2.9, 2.68], [3.3, 2.56]], nose: FLAT, tail: BOX, crown: 0.09, sides: [[null, 2.12]], pane: [0.07, 0.82], lead: 0.1, back: false, round: 0.08 },
    doors: [[3.28, 2.04]], lines: { bumpers: [[0.78, 1.25]], trims: [[[-0.1, 0.4], [1.2, 0.4], [1.2, 0.56], [-0.1, 0.56]], [[-0.1, 1.2], [0.98, 1.2], [0.98, 1.36], [-0.1, 1.36]]] },
    lamps: [['head', 0.62, 1.04, 0.58, 0.75, { flip: true, round: 0.03 }], ['slats', -0.72, 0.72, 0.86, 1.16, { round: 0.04 }], ['plate', -0.26, 0.26, 0.6, 0.71, { round: 0.008 }]],
    seat: [0.5, 0.95, 2.46], colors: ['#b9bab6', '#5a2219', '#24323f', '#50575a', '#6c5c38'], mass: 5,
    parts(s, k) {
      inside(s, k, { rows: [2.45], y: 1.22, dash: 0.3 }); outside(s, k, { mirror: [1.28, 1.95, 3.3], big: true, handles: [2.16], plain: true })
      s.paint({ color: '#141415', rough: 0.8, metal: 0.2 }); both(s, (q) => { s.box([0.09, 0.2, 5.4], { at: [q * 0.42, 0.78, -0.95], round: 0.012 }); s.box([0.5, 0.35, 0.8], { at: [q * 0.78, 0.66, 0.6], round: 0.09, seg: 3, color: q > 0 ? '#8a8d8f' : '#1a1b1c', metal: q > 0 ? 0.8 : 0.1, rough: 0.4 }); s.box([0.6, 0.03, 1.15], { at: [q * 0.83, 0.98, -1.95], round: 0.01 }); s.box([0.06, 0.07, 2.4], { at: [q * 1.1, 0.72, -0.55], round: 0.02, color: '#7f8284', metal: 0.7, rough: 0.5 }); s.box([0.02, 0.4, 0.5], { at: [q * 0.85, 0.5, -2.56], round: 0.004, color: '#0c0c0d' }); s.box([0.3, 0.12, 0.05], { at: [q * 0.86, 0.78, -3.63], round: 0.02, color: '#5c0d0a', rough: 0.2, glow: k.wreck ? 0 : 0.25 }) })
      s.box([2.1, 0.1, 0.08], { at: [0, 0.5, -3.58], round: 0.02, color: '#8f8b84' }); s.box([1.9, 0.08, 0.08], { at: [0, 0.46, -1.95], round: 0.02 })
      const L = 5.15, z = -1.06, H = 2.3, y = 1.02, W = 2.3
      s.paint({ color: '#b9b9b4', rough: 0.48, metal: 0 }); s.box([W, H, L], { at: [0, y + H / 2, z], round: 0.025 })
      s.paint({ color: '#85888a', rough: 0.42, metal: 0.8 }); for (const x of [-1, 1]) { for (const yy of [y + 0.05, y + H - 0.03]) s.box([0.06, 0.1, L + 0.03], { at: [x * (W / 2 - 0.012), yy, z], round: 0.015 }); for (const zz of [-1, 1]) s.box([0.09, H + 0.03, 0.09], { at: [x * (W / 2 - 0.03), y + H / 2, z + zz * (L / 2 - 0.03)], round: 0.02 }) }
      if (k.detail) { both(s, (q) => { for (let i = 1; i < 9; i++) s.box([0.012, H - 0.2, 0.05], { at: [q * (W / 2 + 0.002), y + H / 2, z - L / 2 + (i * L) / 9], round: 0.004, color: '#a7a8a4', rough: 0.5, metal: 0 }); s.tube([[q * 0.42, y + 0.1, z - L / 2 - 0.03], [q * 0.42, y + H - 0.1, z - L / 2 - 0.03]], 0.016, { seg: 6, steps: 1 }); for (const yy of [0.4, 1.1, 1.85]) s.box([0.1, 0.09, 0.03], { at: [q * 1.08, y + yy, z - L / 2 - 0.005], round: 0.01 }) }); s.box([0.012, H - 0.16, 0.012], { at: [0, y + H / 2, z - L / 2 - 0.002], color: '#080808', round: 0.002 }) }
      s.lathe([[0.05, 0], [0.06, 0.01], [0.06, 1.2], [0.05, 1.22]], { at: [-0.85, 0.95, 1.62], color: '#6b6661', metal: 0.8, rough: 0.5, seg: 12 })
    },
    wheel: wheelOf({ style: 'dish', color: '#a3a5a4', rim: 0.6 }),
  },
  bus: {
    w: 1.25, front: 5.3, rear: -5.3, axles: [2.62, -3.05], r: 0.48, tyre: 0.28, nose: [[0, 0], [0.42, 0.02], [0.76, 0.08], [0.94, 0.2], [1, 0.42], [1, 0.8]], tail: BOX,
    low: [[-5.3, 0.36], [5.3, 0.3]], belt: [[-5.3, 1.2], [5.3, 1.16]], top: [[-5.3, 1.22], [5.3, 1.18]], flare: 0.008, archTop: 0.98,
    side: [[0.1, 0.02], [0.02, 0], [0, 0.1], [0, 0.3], [0, 0.52], [0, 0.74], [0.008, 0.96], [0.06, 1.0]],
    cabin: { base: [5.28, -5.29], top: [5.1, -5.27], wide: [1.245, 1.19], roof: [[-5.3, 2.93], [-4.5, 3.02], [4.6, 3.02], [5.2, 2.93]], nose: [[0, 0], [0.42, 0.02], [0.76, 0.08], [0.94, 0.2], [1, 0.42], [1, 0.8]], tail: BOX, crown: 0.13, rail: 0.12, bulge: 0.005, sides: [[null, 3.3], [3.2, 1.75], [1.65, 0.35], [0.25, -1.05], [-1.15, -2.45], [-2.55, -3.9], [-4.0, null]], pane: [0.02, 0.77], frames: false, pillar: 0.06, lead: 0, back: 0.12, dark: 0.55, round: 0.1 },
    doors: [], lines: { bumpers: [[0.52, 1.6], [0.52, 1.35, true]], flap: [-1.8, 0.8], cladding: [[[2.0, 0.3], [-2.4, 0.3], [-2.4, 0.42], [2.0, 0.42]]], trims: [[[-0.1, 0.3], [1.5, 0.3], [1.5, 0.42], [-0.1, 0.42]]] },
    lamps: [['head', 0.72, 1.2, 0.56, 0.76, { flip: true, round: 0.05 }], ['slats', -0.5, 0.5, 0.56, 0.74, { round: 0.03 }], ['plate', -0.26, 0.26, 0.43, 0.53, { round: 0.008 }], ['stack', -1.3, -1.1, 0.62, 1.08, { round: 0.03 }], ['slats', -0.6, 0.6, 0.66, 1.05, { round: 0.03, back: true }], ['plate', -0.26, 0.26, 0.45, 0.56, { round: 0.008, back: true }]],
    seat: [0.62, 0.95, 4.05], colors: ['#5f1f1c', '#2f3f50', '#b3b2aa', '#4d5747', '#7d642c'], mass: 9,
    parts(s, k) {
      inside(s, k, { rows: [4.05], y: 1.2, dash: 0.55, wheelX: 0.62 })
      s.paint({ color: '#22303c', rough: 0.9, metal: 0 }); for (let i = 0; i < 9; i++) both(s, (q) => { const z = 2.6 - i * 0.82; s.box([0.9, 0.12, 0.42], { at: [q * 0.68, 1.0, z], round: 0.04 }); s.box([0.88, 0.72, 0.09], { at: [q * 0.68, 1.36, z - 0.22], round: 0.035, rot: [-0.12, 0, 0] }) })
      s.paint({ color: '#a4803a', rough: 0.4, metal: 0.2 }); if (k.detail) both(s, (q) => { for (const z of [2.3, 0.5, -1.2]) s.tube([[q * 0.34, 0.5, z], [q * 0.34, 2.85, z]], 0.016, { seg: 6, steps: 1 }); s.tube([[q * 0.4, 2.55, 3], [q * 0.4, 2.55, -4.5]], 0.014, { seg: 6, steps: 1 }) })
      for (const z of [4.35, -0.4]) { s.box([0.02, 2.02, 1.2], { at: [-1.243, 1.4, z], round: 0.004, color: '#0c0d0e', rough: 0.25 }); for (const o of [-0.3, 0.3]) s.box([0.03, 1.8, 0.5], { at: [-1.246, 1.44, z + o], round: 0.01, color: '#1d2529', rough: 0.05 }) }
      outside(s, k, { mirror: [1.42, 2.3, 5.12], big: true, plain: true, wipers: true }); s.box([1.7, 0.2, 2.2], { at: [0, 3.06, -2.2], round: 0.07, seg: 2, color: '#a9aaa6' }); s.box([1.5, 0.24, 0.03], { at: [0, 2.72, 5.2], round: 0.02, color: '#070808', rough: 0.15 })
    },
    wheel: wheelOf({ style: 'dish', color: '#8c8f90', rim: 0.6 }),
  },
  military: {
    w: 1.06, front: 2.36, rear: -2.42, axles: [1.62, -1.6], r: 0.47, tyre: 0.32, nose: BOX, tail: BOX, matt: true, archTop: 1,
    low: [[-2.42, 0.72], [-1.2, 0.56], [1.2, 0.56], [2.36, 0.68]], belt: [[-2.42, 1.27], [0.6, 1.27], [1.0, 1.24], [2.36, 1.12]], top: [[-2.42, 1.28], [0.8, 1.29], [1.4, 1.25], [2.36, 1.14]], flare: 0.07, crown: 0.3,
    side: [[0.12, 0.02], [0.02, 0], [0.004, 0.08], [0, 0.35], [0, 0.6], [0.012, 0.9], [0.018, 0.985], [0.08, 1.0]], face: [[0.2, 0.02], [0.04, 0], [0.01, 0.1], [0, 0.35], [0, 0.6], [0.015, 0.88], [0.03, 0.98], [0.12, 1.0]], back: [[0.2, 0.02], [0.04, 0], [0.01, 0.1], [0, 0.35], [0, 0.6], [0.008, 0.9], [0.02, 0.98], [0.1, 1.0]],
    cabin: { base: [0.88, -2.3], top: [0.58, -2.2], wide: [0.99, 0.86], roof: [[-2.3, 1.91], [-1.6, 1.94], [0.2, 1.94], [0.6, 1.91]], nose: BOX, tail: BOX, crown: 0.03, rail: 0.05, bulge: 0, sides: [[null, -0.17], [-0.32, -1.12], [-1.27, null]], pane: [0.16, 0.8], pillar: 0.08, lead: 0, round: 0.03, back: 0.24, dark: 0.6 },
    doors: [[0.82, -0.245], [-0.245, -1.2]], lines: { bonnet: [0.86, 2.24, 0.78], gate: [0.86, 0.8], flap: [-1.95, 1.08] },
    lamps: [['round', 0.68, 0.88, 0.88, 1.08, { round: 0.1 }], ['slats', -0.55, 0.55, 0.82, 1.07, { round: 0.02 }], ['stack', -1.05, -0.92, 0.88, 1.14, { round: 0.015 }]],
    seat: [0.45, 0.72, 0.0], colors: ['#4b4c38', '#8a7755', '#4a4e4a', '#5a5239'], mass: 2.8,
    parts(s, k) {
      inside(s, k, { rows: [-0.02, -0.95], y: 0.95, bench: false }); outside(s, k, { mirror: [1.2, 1.42, 0.72], big: true, handles: [-0.12, -1.06], plain: true })
      const iron = { color: '#191a19', rough: 0.6, metal: 0.4 }
      s.box([1.96, 0.2, 0.16], { at: [0, 0.72, 2.42], round: 0.02, ...iron }); both(s, (q) => { s.tube([[q * 0.42, 0.8, 2.48], [q * 0.42, 1.14, 2.5], [q * 0.4, 1.2, 2.44]], 0.026, { ...iron, seg: 8, steps: 6 }); s.torus(0.05, 0.016, { at: [q * 0.68, 0.72, 2.53], rot: [Math.PI / 2, 0, 0], ...iron, seg: 14 }); s.box([0.16, 0.05, 2.0], { at: [q * 1.05, 0.52, 0], round: 0.015, ...iron }); s.box([0.1, 0.05, 0.75], { at: [q * 1.0, 0.99, 1.62], round: 0.01, ...iron }) })
      s.tube([[-0.42, 1.14, 2.5], [0.42, 1.14, 2.5]], 0.024, { ...iron, seg: 8, steps: 1 })
      // Roof rack with a tarpaulin and cans, spare wheel on the tail, snorkel up the pillar.
      both(s, (q) => { s.tube([[q * 0.76, 2.08, 0.4], [q * 0.76, 2.08, -2.05]], 0.016, { ...iron, seg: 6, steps: 1 }); for (const z of [0.3, -0.8, -1.95]) s.tube([[q * 0.76, 1.92, z], [q * 0.76, 2.08, z]], 0.012, { ...iron, seg: 5, steps: 1 }) }); for (const z of [0.4, -0.4, -1.2, -2.05]) s.tube([[-0.76, 2.0, z], [0.76, 2.0, z]], 0.012, { ...iron, seg: 5, steps: 1 })
      if (!k.wreck) { s.rock([1.2, 0.36, 1.0], { at: [0.05, 2.12, -1.45], seed: 4, detail: 3, rugged: 0.5, color: '#4c4a36', rough: 0.98, shade: 0 }); for (const x of [-0.45, -0.18]) { s.box([0.2, 0.34, 0.42], { at: [x, 2.17, -0.25], round: 0.03, color: '#3a3d2c', rough: 0.7 }); s.box([0.05, 0.05, 0.2], { at: [x, 2.36, -0.25], round: 0.02, color: '#2a2c20' }) } for (const z of [-1.2, -1.7]) s.box([1.5, 0.02, 0.05], { at: [0, 2.31, z], round: 0.008, color: '#26261c', rough: 0.95 }) }
      s.group({ at: [-0.32, 1.18, -2.6], rot: [0, Math.PI / 2, 0] }, () => k.d.wheel(s, k.d.r * 0.96, k.d.tyre * 0.9, 0, k.wreck))
      s.tube([[-1.0, 1.2, 1.1], [-1.02, 1.34, 0.86], [-0.94, 1.9, 0.56], [-0.94, 2.1, 0.5]], 0.042, { ...PLASTIC, seg: 9, steps: 10 }); s.box([0.11, 0.13, 0.15], { at: [-0.94, 2.14, 0.53], round: 0.03, ...PLASTIC }); s.tube([[0.94, 1.27, -2.2], [0.95, 2.9, -2.45]], 0.007, { ...PLASTIC, seg: 5, steps: 3 })
    },
    wheel: wheelOf({ style: 'dish', color: '#3d3e30', rim: 0.56, mud: true }),
  },
}
export const CARS = Object.keys(DESIGNS) as CarKind[]
