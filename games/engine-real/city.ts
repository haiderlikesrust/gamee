import { clamp, fbm, noise, type Vec3 } from '../engine-next/math'
import type { Spot } from '../engine-next/surfaces2'
import type { Ctx } from '../engine-next/types'
import type { BuildingStyle } from './building'
import { crumbs, Mason, yard, type P2 } from './rubble'
import { Plan, skyline, street, type TownPlace } from './street'
import { parked } from './traffic'
import { plant, type Plant, type TreeKind } from './trees'

// A living city: blocks of houses in a grid of streets that cross, with zebra
// crossings, street trees, lamps and cars along the kerb. The numbers for
// traffic() and pedestrians() come out of it.

const KERB = 0.12, ROAD = 10.4, LANE = 1.7, PAVE = 3, H = ROAD / 2, X = H + 0.15 + PAVE, ZEBRA = 1.7, R = PAVE + 0.15

/** A corner of the pavement network. People go from one to the next. */
export interface Walk { at: Vec3; /** Points away from the road. */ away: P2; /** Along the pavement. */ next: number[]; /** Over the zebra. */ over: number[] }
export type CityStyle = 'mixed' | 'oldtown' | 'flats' | 'offices'
export interface CityOptions {
  /** Blocks along X and along Z. Default [2, 2]. */ blocks?: [number, number]
  /** Metres of one block along X and Z, from front to front. Default [48, 42]. */ size?: [number, number]
  seed?: number; at?: Vec3
  /** 0 is well kept, 1 a war zone. Default 0.06. */ damage?: number
  /** Default 'mixed'. A list gives every block its own. */ style?: CityStyle | CityStyle[]
  /** Fewest and most storeys. Default by style. */ floors?: [number, number]
  /** Houses with rooms in every block. Default 0. */ enter?: number
  /** Street trees. Default true. */ trees?: boolean
  /** Share of the kerb with parked cars, 0 to 1. Default 0.5. */ parked?: number
  /** High-rises in the haze. Default true. */ skyline?: boolean
}
export interface City extends TownPlace {
  /** For pedestrians(). */ walks: Walk[]
  /** Metres from the middle of a crossing where cars wait, for traffic(). */ stop: number
  /** Middles of the crossings. */ crossings: Spot[]
}

const STYLES: Record<CityStyle, { near: [BuildingStyle, number][]; floors: [number, number]; width: [number, number] }> = {
  mixed: { near: [['block', 3], ['oldtown', 3]], floors: [3, 6], width: [11, 16] },
  oldtown: { near: [['oldtown', 1]], floors: [3, 5], width: [9, 13] },
  flats: { near: [['block', 1]], floors: [5, 7], width: [14, 20] },
  offices: { near: [['office', 2], ['block', 1]], floors: [7, 10], width: [16, 24] },
}

/** Asphalt of a crossing with its corners. arms: whether a street leaves to +X, -X, +Z, -Z. */
function crossing(ctx: Ctx, at: Vec3, arms: readonly [boolean, boolean, boolean, boolean], seed: number, damage: number) {
  const m = new Mason(seed), r = m.rng, level = (x: number, z: number) => -0.045 * clamp(Math.min(Math.abs(x), Math.abs(z)) / H) ** 2 + noise(x * 0.35 + seed, z * 0.35, seed) * 0.01 - 0.002
  m.cast = false
  m.paint = (x, _y, z) => { const n = fbm(x * 0.16 + seed, z * 0.12, 3, seed), g = Math.exp(-((Math.hypot(x, z) - 4) ** 2) * 0.12) * 0.1, k = 1 + n * 0.42 - g; return [k * 1.02, k, k * 0.98] }
  m.bulk.push({ size: [X * 2, 0.4, X * 2], at: [0, -0.4, 0], tint: '#5c5852' })
  m.sheet('asphalt-cracked', 16, 16, (u, v) => { const x = (u - 0.5) * X * 2, z = (0.5 - v) * X * 2; return [x, level(x, z), z] }, { tint: '#5f5b53' })
  m.hit({ size: [X * 2, 1, X * 2], at: [0, -1, 0], tag: 'concrete' })
  const pave = (x: number, _y: number, z: number): [number, number, number] => { const n = fbm(x * 0.3 + seed, z * 0.25, 3, seed + 4); return [1 + n * 0.32, 1 + n * 0.3, 1 + n * 0.26] }, top = (x: number, z: number) => KERB + noise(x * 0.8 + seed, z * 0.6, seed) * 0.008
  const stone = (x: number, z: number, turn: number, long: number) => m.box('concrete', [0.15, 0.26, long], { at: [x, KERB - 0.13 + r.range(-0.006, 0.004), z], rot: [0, turn, r.range(-0.02, 0.02)], tint: r.pick(['#8f8a80', '#878278', '#969186', '#7f7a70']), bevel: 0.016 })
  const [px, nx, pz, nz] = arms
  // A side without a street: the pavement runs on past the crossing.
  const strip = (alongZ: boolean, k: number, a: number, b: number) => {
    const L = b - a, mid = (a + b) / 2, put = (across: number, along: number): P2 => (alongZ ? [across * k, along] : [along, across * k])
    m.paint = pave; m.sheet('paving', 5, Math.round(L / 1.2), (u, v) => { const flip = alongZ ? k > 0 : k < 0, [x, z] = put(H + 0.15 + (flip ? u : 1 - u) * PAVE, a + (alongZ ? 1 - v : v) * L); return [x, top(x, z), z] }, { tint: '#807b70' }); m.paint = null
    for (let q = a; q < b - 0.05; q += 1) { const [x, z] = put(H + 0.075, q + 0.5); stone(x, z, alongZ ? 0 : Math.PI / 2, 0.985) }
    const [x, z] = put(H + R / 2, mid); m.hit({ size: alongZ ? [R, KERB, L] : [L, KERB, R], at: [x, 0, z], tag: 'concrete' })
  }
  if (!px) strip(true, 1, -X, X)
  if (!nx) strip(true, -1, -X, X)
  if (!pz) strip(false, 1, nx ? -X : -H, px ? X : H)
  if (!nz) strip(false, -1, nx ? -X : -H, px ? X : H)
  for (const [sx, ax] of [[1, px], [-1, nx]] as const) for (const [sz, az] of [[1, pz], [-1, nz]] as const) {
    if (!ax || !az) continue
    // Quarter of a circle around the corner of the house.
    const cx = sx * X, cz = sz * X, on = (q: number, a: number): P2 => [cx - sx * Math.cos(a) * q, cz - sz * Math.sin(a) * q], n = 9, turned = sx * sz > 0, q = R - 0.15
    m.paint = pave; m.sheet('paving', 7, 7, (u, v) => { const a = turned ? 1 - u : u, x = cx - sx * a * Math.sqrt(1 - v * v / 2) * q, z = cz - sz * v * Math.sqrt(1 - a * a / 2) * q; return [x, top(x, z), z] }, { tint: '#807b70' }); m.paint = null
    for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * Math.PI / 2, [x, z] = on(R - 0.075, a); stone(x, z, Math.atan2(sx * Math.sin(a), -sz * Math.cos(a)), (R * Math.PI) / 2 / n - 0.012) }
    for (const [w, d] of [[0.93, 0.36], [0.7, 0.7], [0.36, 0.93]] as const) m.hit({ size: [R * w, KERB, R * d], at: [cx - (sx * R * w) / 2, 0, cz - (sz * R * d) / 2], tag: 'concrete' })
    if (r.chance(damage)) crumbs(m, 6, (q) => [cx - sx * q.range(0, R), KERB, cz - sz * q.range(0, R)], { bricks: 0, size: [0.03, 0.1], tint: '#8a857a' })
  }
  m.fine(() => { const x = r.range(-1.5, 1.5), z = r.range(-1.5, 1.5); m.lathe('metal-rusted', [[0.36, 0.014], [0.34, 0.008], [0.335, 0.016], [0, 0.016]], { at: [x, level(x, z), z], seg: 22, tint: '#4c4743' }) })
  yard(ctx).place('crossing', m, { at })
}

/** Blocks of houses in a grid of streets, ready for traffic() and pedestrians(). Call it in setup. */
export function city(ctx: Ctx, o: CityOptions = {}): City {
  const seed = o.seed ?? 1, [nx, nz] = o.blocks ?? [2, 2], [bw, bd] = o.size ?? [48, 42], O = o.at ?? [0, 0, 0], damage = o.damage ?? 0.06, p = new Plan(ctx, seed, O), r = p.r, D = 10
  const gx = Array.from({ length: nx + 1 }, (_, i) => (i - nx / 2) * (bw + X * 2)), gz = Array.from({ length: nz + 1 }, (_, i) => (i - nz / 2) * (bd + X * 2)), x0 = gx[0]!, x1 = gx[nx]!, z0 = gz[0]!, z1 = gz[nz]!, at = (x: number, z: number, y = 0): [number, number, number] => [O[0] + x, O[1] + y, O[2] + z]
  const trees: Plant[] = [], cars: Spot[] = [], walks: Walk[] = [], crossings: Spot[] = [], ways = new Map<string, number>(), styleOf = (i: number) => STYLES[Array.isArray(o.style) ? o.style[i % o.style.length]! : o.style ?? 'mixed']

  // Plain ground under everything: yards behind the houses, and land out to the haze.
  const land = new Mason(seed + 3); land.cast = false
  land.paint = (x, _y, z) => { const n = fbm(x * 0.08 + seed, z * 0.08, 4, seed); return [1 + n * 0.4, 1 + n * 0.38, 1 + n * 0.34] }
  const all: P2 = [x1 - x0 + X * 2 + 40, z1 - z0 + X * 2 + 40]
  land.sheet('asphalt-cracked', 60, 60, (u, v) => [(u - 0.5) * all[0], -0.09, (0.5 - v) * all[1]], { tint: '#6a655b' }); land.sheet('dirt', 12, 12, (u, v) => [(u - 0.5) * 900, -0.5, (0.5 - v) * 900], { tint: '#67604f' })
  land.hit({ size: [all[0], 1, all[1]], at: [0, -1.06, 0], tag: 'concrete' }); yard(ctx).place('land', land, { at: O })

  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const S = styleOf(i * nz + j), a = gx[i]! + X, b = gz[j]! + X, w = a + bw, d = b + bd, row = { styles: S.near, floors: o.floors ?? S.floors, width: S.width, depth: D, damage, collapse: damage > 0.4 ? 0.3 : 0 }, e = o.enter ?? 0, s = seed * 41 + (i * nz + j) * 10
    p.row([a, d], 0, bw, { ...row, seed: s, enter: Math.ceil(e / 2) }); p.row([w, b], Math.PI, bw, { ...row, seed: s + 1, enter: Math.floor(e / 2) })
    if (bd > D * 2 + 6) { p.row([w, d - D], Math.PI / 2, bd - D * 2, { ...row, seed: s + 2, ends: [true, true] }); p.row([a, b + D], -Math.PI / 2, bd - D * 2, { ...row, seed: s + 3, ends: [true, true] }) }
  }
  // Houses that close the view on the far side of the outer streets.
  const S = styleOf(0), rim = { styles: [['block', 3], ['oldtown', 2]] as [BuildingStyle, number][], floors: o.floors ?? S.floors, width: [13, 20] as [number, number], depth: 9, damage, back: true }
  p.row([x0 - X - 9, z0 - X], 0, x1 - x0 + X * 2 + 18, { ...rim, seed: seed * 53 }); p.row([x1 + X + 9, z1 + X], Math.PI, x1 - x0 + X * 2 + 18, { ...rim, seed: seed * 59 })
  p.row([x0 - X, z1 + X], Math.PI / 2, z1 - z0 + X * 2, { ...rim, seed: seed * 61 }); p.row([x1 + X, z0 - X], -Math.PI / 2, z1 - z0 + X * 2, { ...rim, seed: seed * 67 })

  /** Streets with what stands beside them. */
  const pits = new Mason(seed + 5), kinds: TreeKind[] = ['oak', 'birch', 'oak']
  let count = 0
  const piece = (x: number, z: number, length: number, turn: number) => {
    const n = count++, q = street(ctx, { at: at(x, z), turn, length, width: ROAD, pavement: PAVE, seed: seed * 7 + n, damage: 0.12 + damage * 0.8, crossings: [length / 2 - ZEBRA, ZEBRA - length / 2], lights: false, wires: false }), kind = kinds[n % 3]!, c = Math.cos(turn), s = Math.sin(turn)
    ;(p.spots.lamps ??= []).push(...q.lamps); cars.push(...q.parked)
    if (o.trees !== false) for (const k of [1, -1]) for (let u = -length / 2 + 7.5; u < length / 2 - 6; u += 9.5) {
      const v = k * (H + 0.72), tx = x + v * c + u * s, tz = z - v * s + u * c
      if (q.lamps.some((l) => Math.hypot(l.at[0] - O[0] - tx, l.at[2] - O[2] - tz) < 2.8) || r.chance(0.12)) continue
      trees.push({ kind, x: O[0] + tx, z: O[2] + tz, y: O[1] + KERB - 0.04, turn: r.range(0, 6), size: r.range(0.56, 0.74) * (kind === 'birch' ? 1.1 : 1) })
      pits.group({ at: [tx, 0, tz], rot: [0, turn, 0] }, () => { pits.sheet('dirt', 2, 2, (a, b) => [(a - 0.5) * 1.1, KERB + 0.014 + noise(a * 5 + u, b * 5) * 0.012, (0.5 - b) * 1.1], { tint: '#5d5141' }); for (const e of [-0.57, 0.57]) { pits.box('concrete', [0.07, 0.06, 1.2], { at: [e, KERB + 0.01, 0], tint: '#7d786d', bevel: 0.01 }); pits.box('concrete', [1.08, 0.06, 0.07], { at: [0, KERB + 0.01, e], tint: '#7d786d', bevel: 0.01 }) } })
    }
  }
  pits.cast = false
  gx.forEach((x) => gz.slice(1).forEach((z, j) => piece(x, (z + gz[j]!) / 2, bd, 0)))
  gz.forEach((z) => gx.slice(1).forEach((x, i) => piece((x + gx[i]!) / 2, z, bw, Math.PI / 2)))
  yard(ctx).place('pits', pits, { at: O }); if (trees.length) plant(ctx, trees)
  gx.forEach((x) => p.roads.push({ from: at(x, z0), to: at(x, z1), width: ROAD, lane: LANE })); gz.forEach((z) => p.roads.push({ from: at(x0, z), to: at(x1, z), width: ROAD, lane: LANE }))

  // Crossings, and the points people walk between.
  const mid = H + 0.15 + PAVE * 0.52, far = X + ZEBRA, node = (key: string, x: number, z: number, away: P2) => { ways.set(key, walks.length); walks.push({ at: at(x, z, KERB), away, next: [], over: [] }) }
  const link = (a: string, b: string, kind: 'next' | 'over') => { const i = ways.get(a), j = ways.get(b); if (i !== undefined && j !== undefined) { walks[i]![kind].push(j); walks[j]![kind].push(i) } }
  gx.forEach((x, i) => gz.forEach((z, j) => {
    const arms = [i < nx, i > 0, j < nz, j > 0] as const; crossing(ctx, at(x, z), arms, seed * 13 + i * 7 + j, damage); crossings.push({ name: 'crossing', at: at(x, z), turn: 0 })
    for (const k of [1, -1]) {
      if (arms[2]) node(`${i},${j},s${k}`, x + k * mid, z + far, [k, 0]); if (arms[3]) node(`${i},${j},n${k}`, x + k * mid, z - far, [k, 0])
      if (arms[0]) node(`${i},${j},e${k}`, x + far, z + k * mid, [0, k]); if (arms[1]) node(`${i},${j},w${k}`, x - far, z + k * mid, [0, k])
    }
    for (const a of ['s', 'n', 'e', 'w']) link(`${i},${j},${a}1`, `${i},${j},${a}-1`, 'over')
    link(`${i},${j},s1`, `${i},${j},e1`, 'next'); link(`${i},${j},s-1`, `${i},${j},w1`, 'next'); link(`${i},${j},n1`, `${i},${j},e-1`, 'next'); link(`${i},${j},n-1`, `${i},${j},w-1`, 'next')
    // Straight on where no street leaves.
    if (!arms[0]) link(`${i},${j},s1`, `${i},${j},n1`, 'next'); if (!arms[1]) link(`${i},${j},s-1`, `${i},${j},n-1`, 'next'); if (!arms[2]) link(`${i},${j},e1`, `${i},${j},w1`, 'next'); if (!arms[3]) link(`${i},${j},e-1`, `${i},${j},w-1`, 'next')
    for (const k of [1, -1]) { if (j > 0) link(`${i},${j},n${k}`, `${i},${j - 1},s${k}`, 'next'); if (i > 0) link(`${i},${j},w${k}`, `${i - 1},${j},e${k}`, 'next') }
  }))

  // Bins and benches against the houses.
  gx.forEach((x) => gz.slice(1).forEach((z, j) => { for (const k of [1, -1]) p.clutter(x + k * (X - 0.45), (z + gz[j]!) / 2 - bd / 2 + 4, (z + gz[j]!) / 2 + bd / 2 - 3, k > 0 ? -Math.PI / 2 : Math.PI / 2, KERB, damage > 0.4 ? ['bin', 'crate', 'bench', 'pallet', 'bricks'] : ['bin', 'bench', 'bin'], [9, 17]) }))
  if (o.skyline !== false) skyline(ctx, O, r, [0.5, 1.6, 2.5, 3.6, 4.5, 5.6], Math.max(x1 - x0, z1 - z0) / 2 + 55)
  const cx = gx[Math.floor((nx + 1) / 2)]!, cz = gz[Math.floor((nz + 1) / 2)]!, area: [number, number, number, number] = [O[0] + x0 - X + 0.1, O[2] + z0 - X + 0.1, O[0] + x1 + X - 0.1, O[2] + z1 + X - 0.1]
  p.spots.parked = cars
  const place = p.site(area, { name: 'spawn', at: at(cx + mid, cz + X + 9, KERB), turn: Math.PI }, { name: 'landmark', at: at(cx, cz), turn: 0 }), share = o.parked ?? 0.5
  if (share > 0) { const taken = place.spots.parked!.filter(() => r.chance(share)); parked(ctx, taken, { seed }); place.spots.parked = place.spots.parked!.filter((q) => !taken.includes(q)) }
  return Object.assign(place, { walks, stop: X + ZEBRA + 2.4, crossings })
}
