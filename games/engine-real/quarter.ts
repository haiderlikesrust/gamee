import type { Vec3 } from '../engine/math'
import type { Site, Spot } from '../engine/surfaces2'
import type { Ctx } from '../engine/types'
import { building, cable, type BuildingOptions, type BuildingStyle, type House } from './building'
import { prop, type PropKind, type PropOptions } from './cover'
import { crumbs, dust, Mason, ragged, skirt, yard, type P2, type Skin } from './rubble'
import { bellTower, Plan, skyline, soil, street, type TownPlace } from './street'

// A whole quarter from plain data: streets, rows of houses, single houses with
// a name, garden walls, paved yards, wrecks and things to hide behind. Places
// are [x, z] in metres, turn is the way a front looks: 0 is +Z, half a turn -Z.

export interface QuarterStreet { at: P2; length: number; /** 0 runs along Z, a quarter turn along X. */ turn?: number; width?: number; pavement?: number; crossings?: number[]; lamps?: boolean; /** Openings in the kerb: side 1 or -1, metres along the street, width. */ cuts?: [1 | -1, number, number][] }
export interface QuarterRow { /** Left end of the row as seen from the street in front of it. */ from: P2; turn: number; length: number; styles?: [BuildingStyle, number][]; floors?: [number, number]; depth?: number; /** Width of the houses. */ width?: [number, number]; /** An alley after so many houses. */ gaps?: number; /** Houses with rooms. */ enter?: number; damage?: number; collapse?: number; /** Nobody sees the back. */ back?: boolean; seed?: number }
export interface QuarterHouse extends Pick<BuildingOptions, 'style' | 'floors' | 'enter' | 'damage' | 'seed' | 'shops' | 'balconies' | 'closed' | 'tint' | 'collapse'> { name: string; at: P2; size: [number, number]; turn: number }
export interface QuarterProp extends Omit<PropOptions, 'at' | 'turn'> { kind: PropKind; at: P2; turn?: number; /** Height of the floor under it: .12 on a pavement. */ y?: number; /** Nobody hides behind it. */ hide?: boolean }
export interface QuarterOptions {
  seed?: number; damage?: number
  /** [x0, z0, x1, z1]. Everything that is played on. */ area: readonly [number, number, number, number]
  /** Where the player starts and which way he looks. */ start: { at: P2; turn: number }
  streets: QuarterStreet[]
  rows?: QuarterRow[]
  houses?: QuarterHouse[]
  /** Yards with a floor: x0, z0, x1, z1 and the surface. */ yards?: [number, number, number, number, Skin?][]
  /** Walls as high as a man: from, to, height, and the gaps in them as [metres from the start, width]. */ walls?: { from: P2; to: P2; height?: number; gaps?: P2[] }[]
  props?: QuarterProp[]
  /** Burnt out cars: x, z, turn. */ wrecks?: [number, number, number][]
  trees?: P2[]
  /** Paper, bricks and glass on the ground: x, z, half width, half length. */ litter?: [number, number, number, number][]
  /** Wires from house to house: x, y, z to x, y, z. */ wires?: [Vec3, Vec3][]
  /** Things along a wall: x, from z, to z, the way it looks. */ clutter?: { x: number; z: P2; turn: number; y?: number; kinds: PropKind[]; step?: P2 }[]
  tower?: { at: P2; turn?: number; height?: number }
  /** Directions of high-rises in the haze, and how far. */ skyline?: { turns: number[]; far?: number }
  /** Cover wherever the next one is further than this, in metres. */ fill?: { area: [number, number, number, number]; kinds?: PropKind[]; reach?: number }[]
}
export interface Quarter extends TownPlace {
  /** The houses with a name. */ named: Record<string, House>
  /** Whether a point is inside a named house, and on which floor: 0, 1, or -1 when it is outside. */
  inside(name: string, p: { x: number; y: number; z: number }): number
}

/** A plastered garden wall with a broken top. */
function wall(ctx: Ctx, from: P2, to: P2, height: number, gaps: readonly P2[], seed: number, block: Plan['block']) {
  const dx = to[0] - from[0], dz = to[1] - from[1], l = Math.hypot(dx, dz), turn = Math.atan2(-dz, dx), m = new Mason(seed), r = m.rng, T = 0.24, cuts = [...gaps].sort((a, b) => a[0] - b[0])
  let x = 0
  const piece = (a: number, b: number) => {
    if (b - a < 0.3) return
    // Whole on top where nobody touched it, bitten where something flew through.
    const low = r.chance(0.4) ? r.range(a, b) : -99, top: P2[] = []
    for (let q = b; q >= a; q -= 0.5) top.push([q, height - 0.05 - Math.max(0, 1 - Math.abs(q - low) / 1.6) * r.range(0.4, 0.9)])
    const line = ragged([[a, 0], [b, 0], ...top], 0.4, 0.05, r, (p, q) => p[1] === 0 || q[1] === 0)
    m.group({ at: [0, 0, T / 2] }, () => m.plate('plaster', line, { depth: T, edge: 'brick', edgeTint: '#87685a', tint: '#a79a84', back: 'plaster', backTint: '#9c917e', backTone: 0.95 }))
    for (let q = a; q < b; q += 3.6) m.box('concrete', [0.4, Math.min(height, 1.9) + 0.06, T + 0.14], { at: [Math.min(q + 0.2, b - 0.2), (Math.min(height, 1.9) + 0.06) / 2, 0], tint: '#8b8476', bevel: 0.02 })
    for (const k of [1, -1]) skirt(m, [a, k * T * 0.5], [b, k * T * 0.5], { width: k * 0.5, seed: r.int(1, 99) })
    if (low > -50) crumbs(m, 26, (q) => [low + q.range(-1.2, 1.2), 0.03, q.sign() * q.range(0.2, 0.9)], { size: [0.04, 0.16] })
    m.hit({ size: [b - a, height, T], at: [(a + b) / 2, 0, 0], tag: 'plaster' })
    const mid = (a + b) / 2; block(from[0] + (dx / l) * mid, from[1] + (dz / l) * mid, b - a, T, turn)
  }
  for (const [at, wide] of cuts) { piece(x, at - wide / 2); x = at + wide / 2 }
  piece(x, l)
  yard(ctx).place('wall', m, { at: [from[0], 0, from[1]], turn })
}

export function quarter(ctx: Ctx, o: QuarterOptions): Quarter {
  const seed = o.seed ?? 1, damage = o.damage ?? 0.55, p = new Plan(ctx, seed, [0, 0, 0]), r = p.r, [x0, z0, x1, z1] = o.area, named: Record<string, House> = {}
  const mix: [BuildingStyle, number][] = [['oldtown', 5], ['block', 2]]
  o.houses?.forEach((h, i) => {
    const { name, at, ...rest } = h
    p.houses.push((named[name] = building(ctx, { damage, seed: seed * 71 + i * 13, ...rest, at: [at[0], 0.12, at[1]] }))); p.block(at[0], at[1], h.size[0], h.size[1], h.turn)
  })
  o.rows?.forEach((q, i) => p.row(q.from, q.turn, q.length, { styles: q.styles ?? mix, floors: q.floors ?? [2, 4], depth: q.depth ?? 9.5, width: q.width, gaps: q.gaps, enter: q.enter, damage: q.damage ?? damage, collapse: q.collapse, back: q.back, seed: q.seed ?? seed * 5 + i * 3 }))
  const roads = o.streets.map((s) => ({ s, w: s.width ?? 8, p: s.pavement ?? 2.4, c: Math.cos(s.turn ?? 0), n: Math.sin(s.turn ?? 0) }))
  const paved = (x: number, z: number, pad = 0) => roads.some(({ s, w, p: side, c, n }) => { const dx = x - s.at[0], dz = z - s.at[1]; return Math.abs(dx * c - dz * n) < w / 2 + side + pad && Math.abs(dx * n + dz * c) < s.length / 2 + pad })
  const X = (x0 + x1) / 2, Z = (z0 + z1) / 2
  soil(ctx, [X, 0, Z], x1 - x0 + 50, z1 - z0 + 50, seed, (x, z) => paved(x + X, z + Z, -0.35))
  const lamps: Spot[] = [], parked: Spot[] = []
  for (const { s, w, p: side } of roads) {
    const g = street(ctx, { at: [s.at[0], 0, s.at[1]], turn: s.turn, length: s.length, width: w, pavement: side, seed: seed + Math.round(s.at[0] + s.at[1]), damage, crossings: s.crossings, lamps: s.lamps, cuts: s.cuts?.map(([k, z, width]) => ({ side: k, z, width })) })
    lamps.push(...g.lamps); parked.push(...g.parked); p.roads.push({ from: g.from as never, to: g.to as never, width: w } as Site['roads'][number])
  }
  p.spots.lamps = lamps; p.spots.parked = parked
  for (const [a, b, c, d, skin = 'cobble'] of o.yards ?? []) {
    const m = new Mason(seed + Math.round(a + b)), w = c - a, l = d - b; m.cast = false
    m.sheet(skin, Math.ceil(w / 1.5), Math.ceil(l / 1.5), (u, v) => [(u - 0.5) * w, 0.045, (0.5 - v) * l], { tint: '#8d867a' })
    m.hit({ size: [w, 1, l], at: [0, -0.955, 0], tag: 'concrete' })
    for (let i = 0; i < (w * l) / 26; i++) dust(m, r.range(-w / 2 + 1, w / 2 - 1), r.range(-l / 2 + 1, l / 2 - 1), r.range(0.8, 2.4), r.range(0.8, 2), { y: 0.058, alpha: r.range(0.4, 0.9), seed: r.int(1, 999), turn: r.range(0, 3) })
    yard(ctx).place('yard', m, { at: [a + w / 2, 0, b + l / 2] })
  }
  o.walls?.forEach((w, i) => wall(ctx, w.from, w.to, w.height ?? 2.4, w.gaps ?? [], seed * 17 + i, (x, z, a, b, t) => p.block(x, z, a, b, t)))
  const top = o.tower; const landmark = top ? bellTower(ctx, { at: [top.at[0], 0, top.at[1]], turn: top.turn, height: top.height ?? 21, seed }) : { name: 'landmark', at: [o.start.at[0], 0, o.start.at[1]] as [number, number, number], turn: 0 }
  if (top) p.block(top.at[0], top.at[1], 6.4, 6.4)
  // The start stays free, whatever is put around it.
  const keep = o.start.at; p.block(keep[0], keep[1], 2, 2)
  for (const [x, z, turn] of o.wrecks ?? []) p.wreck(x, z, turn)
  for (const { kind, at, turn, ...rest } of o.props ?? []) p.put(kind, at[0], at[1], turn ?? 0, { y: paved(at[0], at[1]) && !roads.some(({ s, w, c, n }) => { const dx = at[0] - s.at[0], dz = at[1] - s.at[1]; return Math.abs(dx * c - dz * n) < w / 2 && Math.abs(dx * n + dz * c) < s.length / 2 }) ? 0.12 : 0, force: true, ...rest })
  for (const c of o.clutter ?? []) p.clutter(c.x, c.z[0], c.z[1], c.turn, c.y ?? 0.12, c.kinds, (c.step ?? [4, 8]) as [number, number])
  for (const [x, z, a, b] of o.litter ?? []) prop(ctx, 'litter', [x, 0, z], { area: [a, b], seed: r.int(1, 999) })
  if (o.trees) p.trees(o.trees, 0)
  for (const f of o.fill ?? []) p.fill(f.area, f.kinds ?? ['crate', 'cube', 'tyres', 'spool', 'barrier'], (x, z) => (paved(x, z) ? 0.02 : 0), f.reach)
  if (o.wires?.length) { const m = new Mason(seed + 5); m.cast = false; for (const [a, b] of o.wires) cable(m, a, b, r.range(0.3, 0.9), 0.012, 12); yard(ctx).place('wires', m, { at: [0, 0, 0] }) }
  if (o.skyline) skyline(ctx, [X, 0, Z], r, o.skyline.turns, o.skyline.far ?? 110)
  const place = p.site([x0, z0, x1, z1], { name: 'spawn', at: [keep[0], 0, keep[1]], turn: o.start.turn }, landmark)
  return {
    ...place, named,
    inside(name, q) { const h = named[name]; if (!h) return -1; const dx = q.x - h.at[0], dz = q.z - h.at[2], c = Math.cos(h.turn), s = Math.sin(h.turn); return Math.abs(dx * c - dz * s) < h.size[0] / 2 - 0.2 && Math.abs(dx * s + dz * c) < h.size[2] / 2 - 0.2 ? Math.floor((q.y - h.at[1] + 0.4) / 3) : -1 },
  }
}
