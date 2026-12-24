import * as THREE from 'three'
import { clamp, fbm, noise, Rng, type Vec3 } from '../engine/math'
import type { NavOptions } from '../engine/mobs'
import type { Site, Spot } from '../engine/surfaces2'
import type { Ctx } from '../engine/types'
import type { Prop } from '../engine/world'
import { building, cable, type BuildingOptions, type BuildingStyle, type House } from './building'
import { designOf, type CarKind } from './cars'
import { prop, type PropKind, type PropOptions } from './cover'
import { decal } from './decal'
import { plant, type Plant } from './trees'
import { brick, crumbs, dust, heap, Mason, ragged, rebar, settle, yard, type P2, type Placing, type Skin } from './rubble'
import { wreck } from './wreck'

// Roads with everything that belongs to them, and whole places made of roads,
// houses and cover. A street runs along its own Z axis with its middle at `at`.

const KERB = 0.12, STONE = ['#8f8a80', '#878278', '#969186', '#7f7a70']

export interface StreetOptions extends Placing {
  length?: number
  /** Road between the kerbs. */
  width?: number
  /** Width of each pavement. */
  pavement?: number
  seed?: number
  /** Patches, potholes, broken kerbs and bent lamp posts: 0 to 1. Default 0.5. */
  damage?: number
  /** Where zebra crossings lie, in metres along the street from its middle. */
  crossings?: number[]
  lamps?: boolean
  /** Wooden poles with wires on one side. */
  wires?: boolean
  /** Traffic lights at the crossings. */
  lights?: boolean
  /** Places where a kerb is lowered, for alleys and drives. */
  cuts?: { side: 1 | -1; z: number; width: number }[]
}
export interface Street {
  prop: Prop
  from: Vec3
  to: Vec3
  width: number
  /** From house wall to house wall. */
  total: number
  /** Heads of the lamps that still stand, for lights at night. */
  lamps: Spot[]
  /** Places along the kerb for cars and wrecks. */
  parked: Spot[]
  /** Tops of the wooden poles, to hang wires from. */
  poles: Vec3[]
}

/** Flat band through points on the ground. */
export function ribbon(m: Mason, skin: Skin, points: readonly P2[], width: number, h: (x: number, z: number) => number, o: { tint?: string; tone?: number; alpha?: number } = {}) {
  const n = points.length, pos: number[] = [], nor: number[] = [], idx: number[] = [], uv: number[] = [], alpha: number[] = []
  let run = 0
  for (let i = 0; i < n; i++) {
    const [x, z] = points[i]!, a = points[Math.max(0, i - 1)]!, b = points[Math.min(n - 1, i + 1)]!, dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, px = (-dz / l) * width / 2, pz = (dx / l) * width / 2
    if (i) run += Math.hypot(x - points[i - 1]![0], z - points[i - 1]![1])
    for (const k of [1, -1]) { pos.push(x + px * k, h(x + px * k, z + pz * k) + 0.008, z + pz * k); nor.push(0, 1, 0); uv.push(run * 0.4, k > 0 ? 0.98 : 0.8); alpha.push(o.alpha ?? 1) }
    if (i) { const q = i * 2; idx.push(q - 2, q - 1, q + 1, q - 2, q + 1, q) }
  }
  // The band may run either way, but its face has to look up.
  for (let i = 0; i < idx.length; i += 3) { const A = idx[i]! * 3, B = idx[i + 1]! * 3, C = idx[i + 2]! * 3, y = (pos[B + 2]! - pos[A + 2]!) * (pos[C]! - pos[A]!) - (pos[B]! - pos[A]!) * (pos[C + 2]! - pos[A + 2]!); if (y < 0) { const t = idx[i + 1]!; idx[i + 1] = idx[i + 2]!; idx[i + 2] = t } }
  m.mesh(skin, pos, nor, idx, { uv, alpha, tint: o.tint, tone: o.tone })
}

// ---- Posts ------------------------------------------------------------------

/** Tall street lamp. lean bends it the way a truck does. */
export function lampPost(m: Mason, at: Vec3, turn: number, r: Rng, lean = 0): Vec3 {
  const H = 7.2, bend = (t: number): Vec3 => [0, H * t * (1 - Math.abs(lean) * 0.25 * t), lean * 1.9 * t ** 2.2], top = bend(1), head: Vec3 = [0, top[1] + 0.42, top[2] + 1.35]
  m.group({ at, rot: [0, turn, 0] }, () => {
    m.tube('galvanised', [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map(bend), (t) => 0.095 - t * 0.045, { seg: 9, tint: '#7f7d76' })
    m.lathe('concrete', [[0.24, 0], [0.24, 0.1], [0.2, 0.13], [0.12, 0.13]], { seg: 10, tint: '#8a857b' })
    m.tube('galvanised', [top, [0, top[1] + 0.25, top[2] + 0.35], [0, top[1] + 0.4, top[2] + 0.85], head], 0.03, { seg: 6, tint: '#7f7d76' })
    m.box('metal-painted', [0.24, 0.1, 0.62], { at: [0, head[1] + 0.02, head[2] + 0.2], rot: [-0.12, 0, r.range(-0.08, 0.08)], tint: '#6d6c66' })
    m.fine(() => { m.box('glass-dirty', [0.18, 0.05, 0.4], { at: [0, head[1] - 0.045, head[2] + 0.22], tint: '#8f8c80', tone: 1.2, bevel: 0 }); m.box('metal-painted', [0.13, 0.36, 0.05], { at: [0, 0.75, 0.085], tint: '#5b5a55' }) })
    m.hit({ kind: 'cylinder', radius: 0.12, height: 3, tag: 'metal' })
  })
  const c = Math.cos(turn), s = Math.sin(turn)
  return [at[0] + head[2] * s, at[1] + head[1] - 0.1, at[2] + head[2] * c]
}
/** Traffic light, dead, turned to face +Z. */
export const trafficLight = (m: Mason, at: Vec3, turn: number, r: Rng) => m.group({ at, rot: [r.range(-0.03, 0.03), turn, r.range(-0.05, 0.05)] }, () => {
  m.tube('metal-painted', [[0, 0, 0], [0, 3.5, 0]], 0.055, { seg: 8, tint: '#55564f' }); m.lathe('metal-painted', [[0.14, 0], [0.14, 0.25], [0.06, 0.3]], { seg: 8, tint: '#55564f' })
  m.group({ at: [0, 2.95, 0.12], rot: [0, 0, r.chance(0.3) ? r.range(-0.3, 0.3) : 0] }, () => {
    m.box('plastic', [0.3, 0.92, 0.2], { tint: '#2d302d', bevel: 0.02 })
    for (const [i, c] of ['#4a1f1a', '#4d3a18', '#1d3a2a'].entries()) { const y = 0.29 - i * 0.29; m.lathe('glass-dirty', [[0.1, 0], [0.07, 0.03], [0, 0.04]], { at: [0, y, 0.1], rot: [Math.PI / 2, 0, 0], seg: 12, tint: c, tone: 1.6 }); m.sheet('plastic', 8, 1, (u, v) => { const a = Math.PI * (0.02 + u * 0.96); return [Math.cos(a) * 0.115, y + Math.sin(a) * 0.115, 0.1 + (1 - v) * 0.16] }, { tint: '#262926', both: true }) }
  })
  m.hit({ kind: 'cylinder', radius: 0.08, height: 3.4, tag: 'metal' })
})
/** Wooden pole with a cross arm. Returns the points where wires hang, from left to right. */
function pole(m: Mason, at: Vec3, turn: number, r: Rng): Vec3[] {
  const H = 8.4, out: Vec3[] = [], lx = r.range(-0.02, 0.02), lz = r.range(-0.02, 0.02)
  m.group({ at, rot: [lx, turn, lz] }, () => {
    m.lathe('bark', [[0.15, 0], [0.13, H * 0.5], [0.105, H], [0, H]], { seg: 9, tint: '#6b5d4d' })
    m.box('planks', [1.9, 0.11, 0.09], { at: [0, H - 0.5, 0.1], tint: '#6c6051' }); if (r.chance(0.5)) m.lathe('metal-painted', [[0, 0], [0.24, 0], [0.24, 0.72], [0.2, 0.76], [0, 0.78]], { at: [0, H - 2.1, 0.36], tint: '#77776f', seg: 14 })
    m.fine(() => { for (const x of [-0.8, -0.3, 0.3, 0.8]) m.lathe('tile', [[0.03, 0], [0.05, 0.04], [0.03, 0.07], [0.045, 0.1], [0, 0.13]], { at: [x, H - 0.44, 0.1], seg: 8, tint: '#8b8f88' }) })
    m.hit({ kind: 'cylinder', radius: 0.16, height: 4, tag: 'wood' })
  })
  const c = Math.cos(turn), s = Math.sin(turn)
  for (const x of [-0.8, -0.3, 0.3, 0.8]) out.push([at[0] + x * c + 0.1 * s, at[1] + H - 0.32, at[2] - x * s + 0.1 * c])
  return out
}
/** Road sign that lost its face. */
const signPost = (m: Mason, at: Vec3, turn: number, r: Rng, damage: number) => m.group({ at, rot: [r.range(-0.05, 0.05) * damage, turn, r.range(-0.2, 0.2) * damage] }, () => {
  m.tube('galvanised', [[0, 0, 0], [0, 2.6, 0]], 0.03, { seg: 6, tint: '#7b7972' })
  const n = r.pick([3, 24, 24, 4]), k = n === 3 ? Math.PI / 2 : n === 4 ? Math.PI / 4 : 0, ring = (q: number): P2[] => Array.from({ length: n }, (_, i): P2 => [Math.cos(k + (i / n) * Math.PI * 2) * q, Math.sin(k + (i / n) * Math.PI * 2) * q])
  m.plate('metal-painted', ring(0.32), { at: [0, 2.35, 0.04], depth: 0.012, tint: n === 4 ? '#4f5d68' : '#7a4038', back: 'galvanised' }); if (n !== 4) m.plate('metal-painted', ring(0.24), { at: [0, 2.35, 0.044], tint: '#a19d92' })
  m.hit({ kind: 'cylinder', radius: 0.06, height: 2.6, tag: 'metal' })
})

// ---- Street -----------------------------------------------------------------

/** A road with pavements. Houses stand with their front at half of `total` from the middle, on y = 0.12. */
export function street(ctx: Ctx, o: StreetOptions = {}): Street {
  const L = o.length ?? 60, W = o.width ?? 7.6, P = o.pavement ?? 2.6, seed = o.seed ?? 1, damage = o.damage ?? 0.5, r = new Rng(seed * 4421 + 3), m = new Mason(seed), at = o.at ?? [0, 0, 0], turn = o.turn ?? 0, H = W / 2, X = H + 0.15 + P
  // Water runs from the middle to the kerbs. Colliders stay flat, the bend is less than a shoe sole.
  const level = (x: number, z: number) => -0.045 * clamp(Math.abs(x) / H) ** 2 + noise(x * 0.35 + seed, z * 0.35, seed) * 0.012 - 0.002, cuts = o.cuts ?? [], cutAt = (side: number, z: number) => cuts.some((c) => c.side === side && Math.abs(c.z - z) < c.width / 2)
  const shade = (x: number, _y: number, z: number): [number, number, number] => {
    const g = clamp((Math.abs(x) - H + 1.1) / 1.1), t = Math.exp(-((Math.abs(Math.abs(x) - W * 0.25) - 0.75) ** 2) * 6), n = fbm(x * 0.16 + seed, z * 0.09, 3, seed), k = (1 + n * 0.42) * (1 - t * 0.12), b = g * 0.42 * (0.6 + 0.5 * noise(z * 0.7, seed))
    return [k * (1 + b * 0.55), k * (1 + b * 0.36), k * (1 + b * 0.1)]
  }
  m.paint = shade; m.cast = false
  const nz = Math.max(4, Math.round(L / 0.9))
  m.bulk.push({ size: [W, 0.4, L], at: [0, -0.4, 0], tint: '#5c5852' })
  m.sheet('asphalt-cracked', 10, nz, (u, v) => { const x = (u - 0.5) * W, z = (0.5 - v) * L; return [x, level(x, z), z] }, { tint: '#524f4a' })
  m.paint = null
  m.hit({ size: [X * 2, 1, L], at: [0, -1, 0], tag: 'concrete' })

  // Repairs: newer, darker rectangles with a thin line of tar where it has not worn off.
  const fixed: [number, number, number, number][] = []
  for (let i = 0; i < Math.round((L / 9) * (0.5 + damage)); i++) {
    const long = r.chance(0.35), w = long ? r.range(0.5, 0.9) : r.range(1, 2.6), l = long ? r.range(5, 12) : r.range(1.2, 3.4), x = r.range(-H + w / 2 + 0.3, H - w / 2 - 0.3), z = r.range(-L / 2 + l / 2, L / 2 - l / 2), turned = r.range(-0.03, 0.03), c = Math.cos(turned), s = Math.sin(turned), Q = (u: number, v: number): [number, number] => [x + u * c + v * s, z - u * s + v * c]
    fixed.push([x, z, w / 2, l / 2])
    m.sheet('patch', Math.max(2, Math.round(w / 0.5)), Math.max(2, Math.round(l / 0.5)), (u, v) => { const [a, b] = Q((u - 0.5) * w, (0.5 - v) * l); return [a, level(a, b) + 0.008, b] }, { tint: r.pick(['#484641', '#4c4a45', '#514e49']), shade: (u, v) => 0.92 + 0.16 * noise(u * 3 + i, v * 5) })
    const wob = (a: number) => noise(a * 1.7 + i, seed) * 0.05, e: P2[][] = [0, 1, 2, 3].map((k) => Array.from({ length: 9 }, (_, j): P2 => { const t = j / 8 - 0.5; return k === 0 ? Q(-w / 2 + wob(t * l), t * l) : k === 1 ? Q(w / 2 + wob(t * l + 5), t * l) : k === 2 ? Q(t * w, -l / 2 + wob(t * w)) : Q(t * w, l / 2 + wob(t * w + 9)) }))
    e.forEach((q, k) => { const wide = r.range(0.012, 0.026); for (let j = 0; j < 8; j++) if (noise(j * 0.9 + i * 7, k * 3 + seed) > -0.1) ribbon(m, 'patch', q.slice(j, j + 2), wide, level, { tint: '#363430' }) })
  }
  // Cracks that were filled with tar long ago.
  for (let i = 0; i < Math.round(L / 7); i++) { let x = r.range(-H + 0.5, H - 0.5), z = r.range(-L / 2 + 1, L / 2 - 6), a = r.range(-0.5, 0.5); const pts: P2[] = []; for (let k = 0; k < 14; k++) { if (Math.abs(x) > H - 0.3 || z > L / 2) break; pts.push([x, z]); a += r.range(-0.55, 0.55); a *= 0.8; x += Math.sin(a) * 0.45; z += Math.cos(a) * 0.45 } if (pts.length > 3) ribbon(m, 'patch', pts, r.range(0.014, 0.03), level, { tint: '#363430' }) }
  // Potholes: the gravel under the asphalt shows.
  for (let i = 0; i < Math.round((L / 14) * damage * 1.6); i++) { const x = r.range(-H + 0.8, H - 0.8), z = r.range(-L / 2 + 1, L / 2 - 1), k = r.range(0.4, 0.95); dust(m, x, z, k, k * r.range(0.7, 1.2), { alpha: 1, seed: i + seed, tint: '#6f665a', ground: level }); dust(m, x, z, k * 0.7, k * 0.6, { alpha: 1, seed: i + seed + 9, tint: '#4b443b', ground: (a, b) => level(a, b) + 0.004 }); crumbs(m, 6, (q) => [x + q.range(-k, k) * 1.2, 0, z + q.range(-k, k) * 1.2], { bricks: 0, size: [0.03, 0.09], tint: '#5b5751' }) }

  // Paint that ten thousand tyres went over.
  const mark = (x0: number, z0: number, x1: number, z1: number, a: number) => { const u = r.next() * 3, v = r.range(0.72, 0.86); m.quad('paint', [x0, level(x0, z1) + 0.012, z1], [x1, level(x1, z1) + 0.012, z1], [x1, level(x1, z0) + 0.012, z0], [x0, level(x0, z0) + 0.012, z0], { uv: [u, v, u + (x1 - x0) / 2.6, v + (z1 - z0) / 2.6], tint: '#a09d93', alpha: [a, a * r.range(0.6, 1), a, a * r.range(0.6, 1)] }) }
  const zebra = o.crossings ?? [L / 2 - 6]
  for (let z = -L / 2 + 2; z < L / 2 - 3; z += 6) if (!zebra.some((c) => Math.abs(c - z - 1.5) < 4)) mark(-0.06, z, 0.06, z + 2.8, r.range(0.35, 0.8))
  for (const z of zebra) { const n = Math.floor(W / 1); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 1; mark(x - 0.25, z - 1.5, x + 0.25, z + 1.5, r.range(0.5, 0.95)) } if (z + 2.55 < L / 2) mark(0.3, z + 2.3, H - 0.3, z + 2.55, 0.75); if (z - 2.55 > -L / 2) mark(-H + 0.3, z - 2.55, -0.3, z - 2.3, 0.75) }

  for (const k of [1, -1] as const) {
    // Gutter of flat stones, then the kerb block by block.
    m.sheet('concrete', 1, Math.round(L / 3), (u, v) => { const z = (0.5 - v) * L, x = H - 0.32 + u * 0.32; return [x * k, level(x, z) + 0.012 - u * 0.006, z * k] }, { tint: '#79746a', tone: 0.9 })
    for (let z = -L / 2; z < L / 2 - 0.05; z += 1) {
      const low = cutAt(k, z + 0.5), gone = !low && r.chance(damage * 0.07), h = low ? 0.03 : KERB
      if (gone) { crumbs(m, 5, (q) => [k * (H + q.range(-0.5, 0.2)), 0, z + q.range(0, 1)], { bricks: 0, size: [0.08, 0.3], tint: '#8a857a' }); m.box('dirt', [0.15, 0.1, 1], { at: [k * (H + 0.075), -0.01, z + 0.5], bevel: 0 }); continue }
      m.box('concrete', [0.15, 0.26, 0.985], { at: [k * (H + 0.075) + r.range(-0.008, 0.008), h - 0.13 + r.range(-0.006, 0.004), z + 0.5], rot: [r.range(-0.008, 0.008), r.range(-0.012, 0.012), r.range(-0.02, 0.02)], tint: r.pick(STONE), bevel: 0.016 })
    }
    const top = (x: number, z: number) => (cutAt(k, z) ? 0.03 + clamp((x - H - 0.15) / P) * (KERB - 0.03) : KERB) + noise(x * 0.8 + seed, z * 0.6, seed) * 0.008
    m.paint = (x, _y, z) => { const n = fbm(x * 0.3 + seed, z * 0.22, 3, seed + 4), w = clamp((Math.abs(x) - X + 0.6) / 0.6) * 0.22; return [1 + n * 0.32 - w * 0.6, 1 + n * 0.3 - w * 0.75, 1 + n * 0.26 - w] }
    m.sheet('paving', 5, Math.round(L / 1.2), (u, v) => { const x = H + 0.15 + (k > 0 ? u : 1 - u) * P, z = (0.5 - v) * L; return [x * k, top(x, z), z] }, { tint: '#807b70' })
    m.paint = null
    m.hit({ size: [P + 0.15, KERB, L], at: [k * (H + 0.075 + P / 2), 0, 0], tag: 'concrete' })
    dustLine(m, k, H, L, r, level)
    for (let i = 0; i < Math.round((L / 8) * (0.4 + damage)); i++) dust(m, k * (H + 0.3 + r.range(0.2, P)), r.range(-L / 2 + 1, L / 2 - 1), r.range(0.4, 1.3), r.range(0.4, 1.2), { y: KERB + 0.004, alpha: r.range(0.5, 0.95), seed: r.int(1, 999), turn: r.range(0, 3) })
    // Slabs that frost and tracks have lifted.
    m.fine(() => { for (let i = 0; i < Math.round((L / 7) * damage); i++) { const x = k * (H + 0.4 + r.range(0, P - 0.5)), z = r.range(-L / 2 + 1, L / 2 - 1); m.box('paving', [0.42, 0.05, 0.42], { at: [x, KERB + 0.02, z], rot: [r.range(-0.14, 0.14), r.range(-0.3, 0.3), r.range(-0.14, 0.14)], tint: r.pick(STONE), bevel: 0.006 }) } })
    for (let z = -L / 2 + r.range(5, 9); z < L / 2 - 3; z += r.range(15, 21)) drain(m, k, H, z, level)
  }
  m.fine(() => { for (let z = -L / 2 + r.range(4, 12); z < L / 2 - 3; z += r.range(14, 24)) { const x = r.range(-H * 0.5, H * 0.5), hole = z; for (const [a, b, w, l] of fixed) if (Math.abs(x - a) < w + 0.55 && Math.abs(z - b) < l + 0.55) z = b + l + 0.6; if (z > L / 2 - 1) { z = hole; r.range(0, 3); continue } m.group({ at: [x, level(x, z) - 0.004, z], rot: [0, r.range(0, 3), 0] }, () => { m.lathe('concrete', [[0.47, 0], [0.47, 0.014], [0.36, 0.014]], { seg: 22, tint: '#6b675f' }); m.lathe('metal-rusted', [[0.36, 0.014], [0.34, 0.008], [0.335, 0.016], [0, 0.016]], { seg: 22, tint: '#4c4743' }); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if ((a + b) % 2 === 0 && Math.hypot(a, b) < 3.4) m.box('metal-rusted', [0.055, 0.008, 0.028], { at: [a * 0.085, 0.018, b * 0.085], rot: [0, a % 2 ? 0.8 : -0.8, 0], tint: '#5a5450', bevel: 0 }) }) } })
  m.cast = true

  const lamps: Spot[] = [], parked: Spot[] = [], poles: Vec3[] = []
  if (o.lamps !== false) { let k: 1 | -1 = r.chance(0.5) ? 1 : -1; for (let z = -L / 2 + 7; z < L / 2 - 4; z += 17) { const hurt = r.chance(damage * 0.35) ? r.range(-0.7, 0.8) : r.range(-0.03, 0.03), t = k > 0 ? -Math.PI / 2 : Math.PI / 2, head = lampPost(m, [k * (H + 0.5), KERB, z], t, r, hurt); if (Math.abs(hurt) < 0.2) lamps.push({ name: 'lamp', at: [head[0], head[1], head[2]], turn: t }); k = -k as 1 | -1 } }
  if (o.wires !== false) {
    const k = r.sign(), wires: Vec3[][] = []; for (let z = -L / 2 + 2; z <= L / 2; z += Math.min(24, L - 4)) wires.push(pole(m, [k * (X - 0.45), KERB, z], r.range(-0.05, 0.05), r))
    m.cast = false; wires.forEach((a, i) => { const b = wires[i + 1]; if (b) a.forEach((p, j) => { if (!r.chance(0.12)) cable(m, p, b[j]!, r.range(0.35, 0.8), 0.011, 10) }); poles.push(a[1]!) }); m.cast = true
  }
  if (o.lights !== false) for (const z of zebra) for (const k of [1, -1] as const) trafficLight(m, [k * (H + 0.4), KERB, z + k * 2.1], k > 0 ? 0 : Math.PI, r)
  m.fine(() => { for (let z = -L / 2 + 10; z < L / 2 - 8; z += r.range(16, 30)) { const k = r.sign(); signPost(m, [k * (H + 0.4), KERB, z], k > 0 ? 0 : Math.PI, r, Math.min(1, 0.1 + damage)) } }, true)
  for (const k of [1, -1] as const) for (let z = -L / 2 + 5; z < L / 2 - 4; z += 6.2) if (!zebra.some((c) => Math.abs(c - z) < 5) && !cutAt(k, z)) parked.push({ name: 'parked', at: [k * (H - 1.15), 0, z], turn: k > 0 ? Math.PI : 0 })

  const c = Math.cos(turn), s = Math.sin(turn), out = (q: Spot): Spot => ({ ...q, at: [at[0] + q.at[0] * c + q.at[2] * s, at[1] + q.at[1], at[2] - q.at[0] * s + q.at[2] * c], turn: q.turn + turn })
  const made = yard(ctx).place('street', m, { ...o, at, turn }), on = (x: number, z: number): Vec3 => [at[0] + x * c + z * s, at[1], at[2] - x * s + z * c]
  if (!o.dynamic) {
    for (let i = Math.round(L / 9); i > 0; i--) decal(ctx, { kind: r.chance(0.6) ? 'oil' : 'stain', at: on(r.sign() * r.range(0.8, H - 0.7), r.range(-L / 2 + 1, L / 2 - 1)), size: r.range(0.5, 1.5), alpha: r.range(0.4, 0.8) })
    for (let i = Math.round((L / 16) * (0.4 + damage)); i > 0; i--) { const x = r.range(-H + 1.4, H - 1.4), z = r.range(-L / 2 + 9, L / 2 - 9), bend = r.range(-1.6, 1.6), way = r.sign(); for (const k of [-0.75, 0.75]) decal(ctx, { kind: 'skid', path: [on(x + k, z), on(x + k + bend * 0.25, z + 3 * way), on(x + k + bend, z + 6.5 * way)], at: on(x + k, z), size: 0.2, alpha: r.range(0.35, 0.7), keep: true }) }
    for (let i = Math.round((L / 24) * damage * 2); i > 0; i--) decal(ctx, { kind: 'scorch', at: on(r.range(-H + 1, H - 1), r.range(-L / 2 + 2, L / 2 - 2)), size: r.range(1.6, 3.2), alpha: r.range(0.5, 0.85), keep: true })
  }
  return { prop: made, from: [at[0] - (s * L) / 2, at[1], at[2] - (c * L) / 2], to: [at[0] + (s * L) / 2, at[1], at[2] + (c * L) / 2], width: W, total: X * 2, lamps: lamps.map(out), parked: parked.map(out), poles: poles.map((q) => out({ name: 'pole', at: q as Spot['at'], turn: 0 }).at) }
}

/** Dirt that the rain left along the kerb. */
function dustLine(m: Mason, k: number, H: number, L: number, r: Rng, level: (x: number, z: number) => number) {
  for (let z = -L / 2 + 1; z < L / 2 - 1; z += r.range(1.8, 3.6)) if (r.chance(0.8)) dust(m, k * (H - 0.12), z, r.range(0.25, 0.75), r.range(0.9, 2.4), { alpha: r.range(0.6, 1), tint: r.pick(['#7d7365', '#877c6d', '#6d6558']), seed: r.int(1, 999), ground: (x, q) => (Math.abs(x) > H ? KERB + 0.002 : level(x, q) + 0.006) })
}
const drain = (m: Mason, k: number, H: number, z: number, level: (x: number, z: number) => number) => m.fine(() => {
  const x = k * (H - 0.2), y = level(x, z) + 0.012
  m.box('concrete', [0.36, 0.012, 0.62], { at: [x, y, z], tone: 0.12, bevel: 0 }); for (let i = 0; i < 9; i++) m.box('metal-rusted', [0.34, 0.02, 0.022], { at: [x, y + 0.006, z - 0.26 + i * 0.065], tint: '#56504a', bevel: 0 }); for (const e of [-0.31, 0.31]) m.box('metal-rusted', [0.38, 0.022, 0.03], { at: [x, y + 0.006, z + e], tint: '#56504a', bevel: 0 })
})

// ---- Places -----------------------------------------------------------------

export interface TownPlace extends Site {
  houses: House[]
  /** Where to stand behind low cover, facing over it. Two for each piece. */
  cover: Spot[]
  /** Standing places behind open windows. */
  posts: Spot[]
  landmark: Spot
  /** Heads of street lamps, then bulbs in rooms. Dead until townLamps() lights some. */
  lamps: Spot[]
  /** For ctx.nav(place.nav). Fine enough for doors. The small drop keeps paths from going down through a floor instead of the stairs. */
  nav: NavOptions
}
export interface WarStreetOptions { seed?: number; length?: number; at?: Vec3; damage?: number; /** Houses with rooms. Default 6. */ enter?: number; /** Distant high-rises. */ skyline?: boolean }
export type BlockStyle = 'oldtown' | 'estate' | 'downtown' | 'depot'
export interface CityBlockOptions { seed?: number; style?: BlockStyle; at?: Vec3; damage?: number; enter?: number; skyline?: boolean }

export interface LampOptions {
  /** How many lights. Default 6 on computers, 4 on phones. Each one costs time on every pixel. */
  count?: number
  /** How many of them hang in rooms. Default half. */
  indoor?: number
  color?: string
  /** 1 is a normal bulb. */
  power?: number
  /** By day the lamps stay dead and cost nothing. true makes them anyway, for a game whose light gets darker. */
  day?: boolean
}
/** Dusk and night: switches on some lamps of a place, spread out, and leaves the others dead. */
export function townLamps(ctx: Ctx, place: { lamps: Spot[] }, o: LampOptions = {}): THREE.PointLight[] {
  if (!o.day && ctx.light && ctx.light.sky.mood !== 'dusk' && ctx.light.sky.mood !== 'night') return []
  const count = ctx.renderer.software ? 1 : o.count ?? [3, 4, 6][ctx.renderer.quality] ?? 6, power = o.power ?? 1, color = new THREE.Color(o.color ?? '#ffb46e'), group = new THREE.Group(), lights: THREE.PointLight[] = []
  const lit = new THREE.MeshStandardMaterial({ color: '#1a1712', emissive: color, emissiveIntensity: 9 * power, name: 'bulb' }), M = new THREE.Object3D()
  const pick = (list: Spot[], n: number) => {
    const got: Spot[] = []
    while (got.length < n && got.length < list.length) { let best = list[0]!, far = -1; for (const q of list) { const d = got.length ? Math.min(...got.map((g) => Math.hypot(g.at[0] - q.at[0], g.at[1] - q.at[1], g.at[2] - q.at[2]))) : 1 / (1 + Math.hypot(q.at[0], q.at[2])); if (d > far) { far = d; best = q } } got.push(best) }
    return got
  }
  const rooms = place.lamps.filter((q) => q.name === 'bulb'), streets = place.lamps.filter((q) => q.name !== 'bulb'), inside = Math.min(rooms.length, o.indoor ?? Math.floor(count / 2)), chosen = [...pick(streets, count - inside), ...pick(rooms, Math.max(inside, count - streets.length))]
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), lit, chosen.length); bulbs.userData.noBounce = bulbs.userData.ownMaterial = true
  chosen.forEach((q, i) => {
    const room = q.name === 'bulb', l = new THREE.PointLight(color, (room ? 9 : 48) * power, room ? 9 : 24, 2)
    M.position.set(q.at[0] + (room ? 0 : Math.sin(q.turn) * 0.2), q.at[1] + (room ? 0 : 0.03), q.at[2] + (room ? 0 : Math.cos(q.turn) * 0.2)); M.rotation.y = q.turn; M.scale.set(room ? 0.045 : 0.08, room ? 0.05 : 0.04, room ? 0.045 : 0.19); M.updateMatrix(); bulbs.setMatrixAt(i, M.matrix)
    l.position.set(q.at[0], q.at[1] - 0.12, q.at[2]); group.add(l); lights.push(l)
  })
  bulbs.computeBoundingSphere(); group.add(bulbs)
  settle(ctx, group)
  return lights
}

/** Collects what stands where, so nothing is put into a door, a wall or another thing. */
export class Plan {
  houses: House[] = []; cover: Spot[] = []; props: Site['props'] = {}; roads: (Site['roads'][number] & { lane?: number })[] = []; spots: Record<string, Spot[]> = {}
  private solid: { x: number; z: number; w: number; d: number; c: number; s: number }[] = []
  readonly r: Rng
  constructor(readonly ctx: Ctx, seed: number, readonly o: Vec3) { this.r = new Rng(seed * 9173 + 41) }
  block(x: number, z: number, w: number, d: number, turn = 0) { this.solid.push({ x, z, w: w / 2, d: d / 2, c: Math.cos(turn), s: Math.sin(turn) }) }
  free(x: number, z: number, radius = 0.5) { return this.solid.every((q) => { const dx = x - q.x, dz = z - q.z, u = dx * q.c - dz * q.s, v = dx * q.s + dz * q.c; return Math.abs(u) > q.w + radius || Math.abs(v) > q.d + radius }) }
  /** Houses in a line. The line starts at from and runs to the right as seen from the street in front of them. */
  row(from: P2, turn: number, length: number, o: { styles: [BuildingStyle, number][]; floors: [number, number]; depth?: number; gaps?: number; enter?: number; damage: number; seed: number; collapse?: number; back?: boolean; width?: [number, number]; /** Whether the row touches another house at its left and right end. */ ends?: [boolean, boolean] }) {
    const r = this.r, c = Math.cos(turn), s = Math.sin(turn), items: { w: number; gap: boolean }[] = [], [lo, hi] = o.width ?? [9, 14]
    let x = 0, since = 0
    while (x < length - 2) { const gap = o.gaps !== undefined && since >= o.gaps && length - x > 12, w = gap ? r.range(2.6, 3.4) : Math.min(r.range(lo, hi), length - x); since = gap ? 0 : since + 1; items.push({ w: !gap && length - x - w < lo * 0.7 ? length - x : w, gap }); x += items[items.length - 1]!.w }
    const open = [...items.keys()].filter((i) => !items[i]!.gap).sort(() => r.next() - 0.5).slice(0, o.enter ?? 0), alleys: { x: number; width: number }[] = []
    let last = -1; x = 0
    items.forEach((q, i) => {
      const mid = x + q.w / 2; x += q.w
      if (q.gap) { alleys.push({ x: mid, width: q.w }); return }
      const total = o.styles.reduce((a, b) => a + b[1], 0); let pick = r.next() * total, style = o.styles[0]![0]
      for (const [k, w] of o.styles) { if ((pick -= w) < 0) { style = k; break } }
      const single = style === 'garage' || style === 'warehouse', d = o.depth ?? r.range(9, 11), enter = open.includes(i) ? (single ? 1 : r.chance(0.6) ? 2 : 1) : 0, back = r.range(0, 0.35)
      let floors = r.int(o.floors[0], o.floors[1]); if (floors === last) floors = floors >= o.floors[1] ? floors - 1 : floors + 1; last = floors
      const at: Vec3 = [this.o[0] + from[0] + mid * c - (d / 2 + back) * s, this.o[1] + KERB, this.o[2] + from[1] - mid * s - (d / 2 + back) * c], options: BuildingOptions = {
        style, at, turn: turn + r.range(-0.004, 0.004), size: [q.w - 0.05, d], floors: single ? undefined : Math.max(enter, floors), seed: o.seed * 37 + i * 7 + 1, damage: clamp(o.damage + r.range(-0.25, 0.25) * Math.min(1, o.damage * 3), 0.02, 1), enter,
        closed: { left: i > 0 ? !items[i - 1]!.gap : o.ends?.[0], right: i < items.length - 1 ? !items[i + 1]!.gap : o.ends?.[1], back: o.back }, collapse: !single && floors > 2 && r.chance(o.collapse ?? 0) ? (r.chance(0.5) ? 'left' : 'right') : false,
      }
      const h = building(this.ctx, options)
      this.houses.push(h); this.block(at[0], at[2], q.w, d, turn)
    })
    return alleys.map((a) => ({ ...a, at: [this.o[0] + from[0] + a.x * c, this.o[2] + from[1] - a.x * s] as [number, number] }))
  }
  put(kind: PropKind, x: number, z: number, turn = 0, o: PropOptions & { size?: [number, number]; hide?: boolean; force?: boolean; y?: number } = {}): Prop | null {
    const [w, d] = o.size ?? SIZE[kind] ?? [1, 1], X = this.o[0] + x, Z = this.o[2] + z, R = Math.min(w, d) / 2
    if (!o.force) for (const e of w > d * 1.6 ? [-0.36, 0, 0.36] : [0]) if (!this.free(X + Math.cos(turn) * w * e, Z - Math.sin(turn) * w * e, R + 0.15)) return null
    if (!o.force) for (const h of this.houses) for (const k of h.doors) if (Math.hypot(k.at[0] - X, k.at[2] - Z) < Math.max(w, d) / 2 + 1.1) return null
    const p = prop(this.ctx, kind, [X, this.o[1] + (o.y ?? 0), Z], { ...o, turn, seed: o.seed ?? this.r.int(1, 9999) })
    this.block(X, Z, w, d, turn); (this.props[kind] ??= []).push(p as never)
    if (o.hide !== false && HIDE.has(kind)) for (const k of [1, -1]) { const q = d / 2 + 0.65, a = X + Math.sin(turn) * q * k, b = Z + Math.cos(turn) * q * k; this.cover.push({ name: 'cover', at: [a, this.o[1] + (o.y ?? 0), b], turn: turn + (k > 0 ? Math.PI : 0) }) }
    return p
  }
  /** Whether a house front stands at this place and reaches this height. */
  holds(x: number, z: number, y: number) { return this.houses.some((h) => { const dx = x - h.at[0], dz = z - h.at[2], c = Math.cos(h.turn), s = Math.sin(h.turn); return Math.abs(dx * c - dz * s) < h.size[0] / 2 - 0.8 && Math.abs(dx * s + dz * c) < h.size[2] / 2 + 0.6 && h.at[1] + h.size[1] - 0.3 > y }) }
  /** Burnt out car, a solid thing to hide behind. */
  wreck(x: number, z: number, turn: number, y = 0) {
    const r = this.r, kind = r.pick<CarKind>(['saloon', 'hatchback', 'van', 'pickup', 'saloon']), at: Vec3 = [this.o[0] + x, this.o[1] + y, this.o[2] + z], p = wreck(this.ctx, kind, at, { turn, seed: r.int(1, 999) }), d = designOf(kind)
    this.block(at[0], at[2], d.w * 2, d.front - d.rear, turn); (this.props.wreck ??= []).push(p as never); (this.spots.wrecks ??= []).push({ name: 'wreck', at: [...at], turn })
    for (const k of [1, -1]) { const q = d.w + 0.6; this.cover.push({ name: 'cover', at: [at[0] + Math.cos(turn) * q * k, at[1], at[2] - Math.sin(turn) * q * k], turn: turn - (Math.PI / 2) * k }) }
  }
  /** Things along a line of houses, close to their walls. */
  clutter(x: number, z0: number, z1: number, turn: number, y: number, kinds: PropKind[], step: [number, number]) { for (let z = z0; z < z1; z += this.r.range(step[0], step[1])) {
      const kind = this.r.pick(kinds), dz = z, p = this.put(kind, x + this.r.range(-0.1, 0.1), dz, turn + this.r.range(-0.12, 0.12), { y, hide: false })
      // Against a wall one hides at the ends, looking along the street.
      if (p && HIDE.has(kind)) for (const k of [1, -1]) { const q = ((SIZE[kind]?.[0] ?? 1) / 2 + 0.6) * k; this.cover.push({ name: 'cover', at: [this.o[0] + x + Math.cos(turn) * q, this.o[1] + y, this.o[2] + dz - Math.sin(turn) * q], turn: Math.atan2(-Math.cos(turn) * k, Math.sin(turn) * k) }) }
    }
  }
  /** A free place inside a square of that half size, or null. */
  spot(half: number, radius: number, keep = 0): P2 | null { for (let i = 0; i < 24; i++) { const x = this.r.range(-half, half), z = this.r.range(-half, half); if (Math.hypot(x, z) > keep && this.free(this.o[0] + x, this.o[2] + z, radius)) return [x, z] } return null }
  /** Trees that the fire left bare. */
  trees(list: P2[], y: number) {
    const at = list.filter(([x, z]) => this.free(this.o[0] + x, this.o[2] + z, 0.6)).map(([x, z]): Plant => ({ kind: 'dead', x: this.o[0] + x, z: this.o[2] + z, y: this.o[1] + y, turn: this.r.range(0, 6), size: this.r.range(0.62, 0.95) }))
    for (const t of at) this.block(t.x, t.z, 0.7, 0.7)
    if (at.length) plant(this.ctx, at)
  }
  /** Puts something to hide behind wherever the next cover is further away than reach. */
  fill([x0, z0, x1, z1]: readonly [number, number, number, number], kinds: PropKind[], y: (x: number, z: number) => number, reach = 7.5) {
    const spots: P2[] = []
    for (let x = x0 + 1.6; x < x1 - 1.2; x += 2.6) for (let z = z0 + 1.6; z < z1 - 1.2; z += 2.6) spots.push([x + this.r.range(-0.7, 0.7), z + this.r.range(-0.7, 0.7)])
    for (const [x, z] of spots.sort(() => this.r.next() - 0.5)) {
      const X = this.o[0] + x, Z = this.o[2] + z
      if (this.free(X, Z, 1.25) && !this.cover.some((q) => Math.hypot(q.at[0] - X, q.at[2] - Z) < reach)) { const kind = this.r.pick(kinds); this.put(kind, x, z, this.r.int(0, 3) * Math.PI / 2 + this.r.range(-0.35, 0.35), { y: y(x, z), count: kind === 'crate' ? 2 : undefined }) }
    }
  }
  site(area: Site['area'], spawn: Spot, landmark: Spot): TownPlace {
    const all = <K extends 'doors' | 'windows' | 'rooms' | 'lamps'>(k: K) => this.houses.flatMap((h) => h[k]), spawns: Spot[] = []
    this.cover = this.cover.filter((q) => this.free(q.at[0], q.at[2], 0.4))
    // A parked car needs its whole length free.
    if (this.spots.parked) this.spots.parked = this.spots.parked.filter((q) => [-1.7, -0.6, 0.6, 1.7].every((e) => this.free(q.at[0] + Math.sin(q.turn) * e, q.at[2] + Math.cos(q.turn) * e, 0.95)))
    for (let i = 0; i < 400 && spawns.length < 24; i++) { const x = this.r.range(area[0] + 2, area[2] - 2), z = this.r.range(area[1] + 2, area[3] - 2); if (this.free(x, z, 0.9) && Math.hypot(x - spawn.at[0], z - spawn.at[2]) > 14 && spawns.every((q) => Math.hypot(q.at[0] - x, q.at[2] - z) > 6)) spawns.push({ name: 'spawn', at: [x, this.o[1] + KERB, z], turn: Math.atan2(spawn.at[0] - x, spawn.at[2] - z) }) }
    return { area, spawn, spawns, doors: all('doors'), rooms: all('rooms'), roads: this.roads, spots: { wrecks: [], parked: [], ...this.spots }, props: this.props, free: (x, z, radius) => this.free(x, z, radius), houses: this.houses, cover: this.cover, posts: all('windows'), landmark, lamps: [...(this.spots.lamps ?? []), ...all('lamps')], nav: { area, cell: 0.5, climb: 0.5, drop: 1 } }
  }
}
/** Width and depth each prop takes on the ground. */
const SIZE: Partial<Record<PropKind, [number, number]>> = { sandbags: [2.6, 0.6], barrier: [3, 0.62], slab: [1.5, 1.2], cube: [1.4, 1.1], basket: [2.3, 1.2], hedgehog: [1.4, 1.4], fence: [6, 0.2], razor: [4, 0.9], crate: [1.1, 0.85], pallet: [1.2, 0.8], spool: [1, 1.2], drum: [1.2, 1.1], tyres: [1, 0.8], container: [6.06, 2.44], dumpster: [1.9, 1.2], tarp: [2.5, 1.7], bench: [1.8, 0.6], stall: [2.6, 1.7], scaffold: [2.6, 1.15], tent: [4.2, 5], generator: [2.2, 1.1], barricade: [3.2, 1], cone: [0.4, 0.4], bin: [0.5, 0.5], bricks: [1, 0.7], rubble: [3.2, 2.6], ammo: [1.7, 0.6], supply: [2.4, 0.8] }
const HIDE: ReadonlySet<string> = new Set(['sandbags', 'barrier', 'cube', 'basket', 'crate', 'dumpster', 'tarp', 'generator', 'barricade', 'spool', 'tyres', 'container', 'rubble'])

/** Bare ground under a whole place, with tracks and trampled dirt. */
export function soil(ctx: Ctx, at: Vec3, w: number, d: number, seed: number, hole?: (x: number, z: number) => boolean) {
  const m = new Mason(seed), n = 5
  m.cast = false
  m.paint = (x, _y, z) => { const q = fbm(x * 0.07 + seed, z * 0.07, 4, seed), g = fbm(x * 0.3, z * 0.3 + seed, 2, seed); return [1 + q * 0.45 + g * 0.12, 1 + q * 0.42 + g * 0.12, 1 + q * 0.36 + g * 0.12] }
  const nx = Math.ceil(w / n), nz = Math.ceil(d / n)
  m.sheet('dirt', nx * 2, nz * 2, (u, v) => { const x = (u - 0.5) * w, z = (0.5 - v) * d; return [x, hole?.(x, z) ? -0.3 : -0.02 + noise(x * 0.4 + seed, z * 0.4, seed) * 0.03, z] }, { tint: '#6f6353' })
  // Plain land out to the haze, so nothing far away floats.
  m.sheet('dirt', 12, 12, (u, v) => [(u - 0.5) * 900, -0.45, (0.5 - v) * 900], { tint: '#67604f' })
  m.hit({ size: [w, 1, d], at: [0, -1.01, 0], tag: 'dirt' })
  const r = m.rng
  for (let i = 0; i < Math.round((w * d) / 90); i++) dust(m, r.range(-w / 2, w / 2), r.range(-d / 2, d / 2), r.range(1, 2.6), r.range(1, 2.4), { y: 0.012, alpha: r.range(0.5, 1), seed: r.int(1, 999), turn: r.range(0, 3) })
  yard(ctx).place('soil', m, { at })
}

/** Old bell tower that lost a corner. Seen from everywhere, so nobody gets lost. */
export function bellTower(ctx: Ctx, o: Placing & { seed?: number; height?: number } = {}): Spot {
  const seed = o.seed ?? 1, r = new Rng(seed * 811 + 5), m = new Mason(seed), H = o.height ?? 21, S = 5.4, T = 0.62, at = o.at ?? [0, 0, 0], belfry = H - 6, tint = '#a89a83', stone = '#8f8675'
  m.paint = (x, y, z, ny) => { const n = fbm((x + z * 1.3) * 0.3 + seed, y * 0.16, 3, seed), low = Math.exp(-y * 0.5) * 0.4, k = 1 + n * 0.34 - (ny > 0.7 ? 0.1 : 0), soot = y > belfry ? clamp((y - belfry) / 5) * 0.35 * clamp(0.6 + n * 2) : 0; return [(k - soot) * (1 - low * 0.6), (k - soot) * (1 - low * 0.72), (k - soot) * (1 - low * 0.9)] }
  // Height of what still stands, by the way around the tower.
  const top = (side: number, x: number) => { const a = side === 0 ? x : side === 1 ? S + x : 99, k = clamp((a + 0.8) / 2.4) * clamp((S * 0.9 - a) / 2.6); return H - 6.6 * k + noise(x * 1.1 + side * 4, seed) * 0.35 }
  for (let i = 0; i < 4; i++) m.group({ rot: [0, i * Math.PI / 2, 0], at: [Math.sin(i * Math.PI / 2) * S / 2, 0, Math.cos(i * Math.PI / 2) * S / 2] }, () => {
    const edge: P2[] = []; for (let k = 0; k <= 36; k++) { const x = S / 2 - (k / 36) * S; edge.push([x, Math.round(top(i, x) / 0.15) * 0.15]) }
    const steps: P2[] = []; edge.forEach((p, k) => { if (k) steps.push([p[0] + S / 36, p[1]]); steps.push(p) })
    const arch = (w: number, y: number, h: number): P2[] => { const l: P2[] = [[-w / 2, y], [w / 2, y], [w / 2, y + h - w / 2]]; for (let k = 1; k < 8; k++) l.push([Math.cos((k / 8) * Math.PI) * (w / 2), y + h - w / 2 + Math.sin((k / 8) * Math.PI) * (w / 2)]); l.push([-w / 2, y + h - w / 2]); return l }
    const holes = [arch(1.7, belfry + 1, 3.2), arch(0.7, 9.4, 1.7), ...(i % 2 ? [] : [arch(0.6, 5.6, 1.4)])].filter((l) => Math.min(top(i, l[0]![0]), top(i, l[1]![0])) > Math.max(...l.map((p) => p[1])) + 0.4)
    m.plate('plaster', [[-S / 2, 0], [S / 2, 0], ...steps], { holes, depth: T, edge: 'brick', edgeTint: '#87685a', tint, back: 'brick', backTint: '#75584b', backTone: 0.5 })
    for (const y of [4.6, 8.4, belfry - 0.1]) m.box('concrete', [S + 0.36, 0.22, 0.24], { at: [0, y, 0.06], tint: stone, bevel: 0.03 })
    for (const k of [-1, 1]) for (let y = 0.35; y < belfry; y += 0.62) m.box('concrete', [y % 1.24 < 0.62 ? 0.72 : 0.5, 0.56, 0.08], { at: [k * (S / 2 - (y % 1.24 < 0.62 ? 0.34 : 0.23)), y, 0.03], tint: stone, tone: r.range(0.88, 1.05), bevel: 0.014 })
    for (let k = 0; k < 7; k++) { const x = r.range(-S / 2 + 0.9, S / 2 - 0.9), y = r.range(1, belfry - 1.5), q = r.range(0.3, 0.8), n = 22; if (holes.some((l) => Math.abs(x) < 1.6 && Math.abs(y - l[0]![1] - 0.8) < 1.7)) continue; m.plate('brick', Array.from({ length: n }, (_, j): P2 => { const a = (j / n) * Math.PI * 2, d = q * (0.8 + noise(Math.cos(a) * 1.6 + k, Math.sin(a) * 1.6, k) * 0.7 + r.range(-0.05, 0.05)); return [x + Math.cos(a) * d * 1.25, y + Math.sin(a) * d] }), { at: [0, 0, 0.006], tint: '#87685a' }) }
    m.fine(() => { for (let k = 0; k < 26; k++) { const p = r.pick(steps); if (p[1] < H - 1) brick(m, [p[0], p[1] + 0.03, -r.range(0.1, T - 0.1)], [0, r.range(-0.4, 0.4), r.range(-0.1, 0.1)], r) } }, true)
  })
  m.quad('doors', [-0.95, 0, S / 2 + 0.02], [0.95, 0, S / 2 + 0.02], [0.95, 2.7, S / 2 + 0.02], [-0.95, 2.7, S / 2 + 0.02], { uv: [0.004, 0.004, 0.246, 0.496], tint: '#c79f78', tone: 0.72 })
  for (const k of [-1, 1]) m.box('concrete', [0.3, 2.95, 0.2], { at: [k * 1.1, 1.47, S / 2 + 0.06], tint: stone, bevel: 0.03 }); m.box('concrete', [2.6, 0.34, 0.26], { at: [0, 2.95, S / 2 + 0.08], tint: stone, bevel: 0.03 })
  // Beams of the belfry and the bell that did not fall.
  for (const z of [-1, 0.6]) m.box('planks', [S - 0.6, 0.26, 0.24], { at: [0, belfry + 4.1, z], rot: [0, 0, z > 0 ? -0.12 : 0], tint: '#5f5447' }); m.lathe('metal-rusted', [[0.62, 0], [0.55, 0.12], [0.42, 0.5], [0.36, 0.8], [0.2, 0.98], [0, 1]], { at: [-0.6, belfry + 2.9, -1], seg: 18, tint: '#5b5a45' })
  m.plate('concrete', ragged([[-S / 2 + T, -S / 2 + T], [S / 2 - T, -S / 2 + T], [S / 2 - T, S / 2 - T], [-S / 2 + T, S / 2 - T]], 0.4, 0.1, r), { at: [0, belfry, 0], rot: [Math.PI / 2, 0, 0], depth: 0.25, tint: '#6f695e' })
  rebar(m, [S / 2 - 0.3, H - 6, S / 2 - 0.4], [0.5, 0.4, 0.5], r, 5, 1.6)
  m.group({ at: [S / 2 + 1.5, 0, S / 2 + 1.1], rot: [0, 0.7, 0] }, () => heap(m, { rx: 3.3, rz: 2.5, height: 1.7, seed, bricks: 0.7, tint: '#9c8b7b' }))
  m.hit({ size: [S, belfry, S], tag: 'concrete' })
  yard(ctx).place('tower', m, { ...o, at })
  return { name: 'landmark', at: [at[0], at[1], at[2]], turn: o.turn ?? 0 }
}

/** High-rises in the haze behind a place. They give the eye a far layer. */
export function skyline(ctx: Ctx, at: Vec3, r: Rng, dirs: number[], near: number) { for (const a of dirs) building(ctx, { style: 'office', at: [at[0] + Math.sin(a) * near * r.range(1, 1.5), at[1], at[2] + Math.cos(a) * near * r.range(1, 1.5)], turn: r.range(-0.4, 0.4), seed: r.int(1, 999), floors: r.int(11, 21), size: [r.range(18, 28), r.range(16, 24)], damage: r.chance(0.5) ? r.range(0.3, 0.9) : 0 }) }

/** A street people fought over: houses on both sides, alleys to back lanes, cover every few steps, a tower at its end. */
export function warStreet(ctx: Ctx, o: WarStreetOptions = {}): TownPlace {
  const seed = o.seed ?? 1, L = o.length ?? 84, O = o.at ?? [0, 0, 0], damage = o.damage ?? 0.55, enter = o.enter ?? 6, p = new Plan(ctx, seed, O), r = p.r, W = 8.4, P = 2.6, X = W / 2 + 0.15 + P, D = 10, LANE = X + D + 0.4 + 4.6
  const mix: [BuildingStyle, number][] = [['oldtown', 6], ['block', 2.2], ['garage', 0.8]]
  const alleys = ([1, -1] as const).flatMap((k) => p.row([k * X, (-k * L) / 2], k > 0 ? -Math.PI / 2 : Math.PI / 2, L, { styles: mix, floors: [2, 4], depth: D, gaps: 2, enter: Math.ceil(enter / 2), damage, seed: seed * 3 + k, collapse: 0.3 }).map((a) => ({ ...a, side: k })))
  // Far sides of the back lanes: higher blocks that close the view.
  for (const k of [1, -1] as const) p.row([k * LANE, (-k * (L + 14)) / 2], k > 0 ? -Math.PI / 2 : Math.PI / 2, L + 14, { styles: [['block', 3], ['oldtown', 1], ['warehouse', 0.5]], floors: [3, 6], depth: 9, damage: damage * 0.7, seed: seed * 5 + k, width: [13, 19], back: true })
  const end = -L / 2 - 7, start = L / 2 + 6
  p.row([-LANE, end - 5], 0, LANE * 2, { styles: mix, floors: [3, 5], depth: 9, damage, seed: seed * 7, width: [11, 16], back: true })
  p.row([LANE, start + 5], Math.PI, LANE * 2, { styles: mix, floors: [3, 5], depth: 9, damage: 0.3, seed: seed * 11, width: [11, 16], back: true })
  soil(ctx, O, LANE * 2 + 30, L + 50, seed, (x, z) => Math.abs(x) < X - 0.3 && Math.abs(z) < L / 2 + 5.7)
  const road = street(ctx, { at: O, length: L + 12, width: W, pavement: P, seed, damage, crossings: [L / 2 - 8], cuts: alleys.map((a) => ({ side: a.side, z: a.at[1] - O[2], width: a.width })) })
  p.roads.push({ from: road.from as never, to: road.to as never, width: W }); p.spots.lamps = road.lamps; p.spots.parked = road.parked
  for (const k of [1, -1]) p.roads.push({ from: [O[0] + k * (LANE - 2.4), O[1], O[2] + end], to: [O[0] + k * (LANE - 2.4), O[1], O[2] + start], width: 4 })
  const tower = bellTower(ctx, { at: [O[0] - 1.2, O[1], O[2] + end - 2.4], seed, height: 21 }); p.block(O[0] - 1.2, O[2] + end - 2.4, 6.4, 6.4); p.block(O[0] + 3, O[2] + end + 1.4, 4, 3.4)

  // The way in: a checkpoint of concrete that lets one person through at a time.
  p.put('slab', -3.3, L / 2 + 3.2, 0, { length: 1.5 }); p.put('slab', -4.9, L / 2 + 3.3, 0.03, { length: 1.5 }); p.put('basket', 4.2, L / 2 + 2.4, 0.05, { count: 3, size: [3.4, 1.2] }); p.put('hedgehog', 0.4, L / 2 + 1.6, 0.4, { hide: false }); p.put('razor', -5.6, L / 2 + 1.2, 0.1)
  for (const [i, k] of [1, -1].entries()) p.put('container', k * (LANE - 2.4), i ? start - 3 : end + 5, r.range(-0.1, 0.1) + (i ? 0 : 0.2), { open: i === 0 })

  // Cover in the road, left, middle and right in turn, so there is always a next place to run to.
  const slots = [-2.7, 2.7, 0.2, -1.6, 2.2], kinds: PropKind[] = ['barrier', 'sandbags', 'barricade', 'sandbags', 'crate', 'cube', 'tarp', 'barrier', 'dumpster', 'spool', 'basket', 'generator', 'tyres']
  let wrecks = 0, slot = r.int(0, 4), kind = r.int(0, kinds.length - 1)
  for (let z = L / 2 - 13; z > -L / 2 + 3; z -= r.range(6.2, 8)) {
    const x = slots[slot++ % 5]!
    if (wrecks < 4 && (r.chance(0.34) || (!wrecks && z < 4))) { wrecks++; p.wreck(x, z, r.range(0.35, 2.8)); z -= 1.5 } else { const k = kinds[(kind += r.int(1, 3)) % kinds.length]!; p.put(k, x, z, r.range(-0.22, 0.22), { length: k === 'sandbags' ? r.range(2.4, 3.6) : undefined, bend: k === 'sandbags' && r.chance(0.4) ? r.range(0.5, 1.1) : undefined, count: k === 'crate' ? 2 : undefined }) }
    if (r.chance(0.55)) p.put(r.pick(['barrier', 'crate', 'sandbags', 'drum', 'cube', 'rubble'] as const), -Math.sign(x || 1) * r.range(2.2, 3), z + r.range(-1.5, 1.5), r.range(-0.3, 0.3))
  }
  for (const h of p.houses.slice(0, 12)) if (h.size[1] < 30 && r.chance(0.3)) { const c = Math.cos(h.turn), s = Math.sin(h.turn), f = h.size[2] / 2 + 0.8, u = r.range(-h.size[0] / 3, h.size[0] / 3); p.put('rubble', h.at[0] - O[0] + u * c + f * s, h.at[2] - O[2] - u * s + f * c, h.turn, { y: KERB, area: [r.range(1.6, 2.6), r.range(1, 1.5)], height: r.range(0.4, 0.75), size: [3.6, 2] }) }
  const wall = X - 0.75, wide: PropKind[] = ['bin', 'crate', 'pallet', 'drum', 'dumpster', 'bench', 'bricks', 'tyres', 'stall', 'sandbags']
  for (const k of [1, -1]) { const t = k > 0 ? -Math.PI / 2 : Math.PI / 2; p.clutter(k * wall, -L / 2 + 2, L / 2 - 3, t, KERB, wide, [4.5, 9]); p.clutter(k * (LANE - 0.9), -L / 2, L / 2, t, 0, ['dumpster', 'pallet', 'drum', 'tarp', 'crate', 'tyres', 'bricks', 'spool', 'rubble'], [5, 9]); p.clutter(k * (X + D + 1.4), -L / 2 + 3, L / 2, -t, 0, ['bin', 'pallet', 'crate', 'generator', 'drum'], [9, 15]) }
  const front = p.houses.find((h) => h.size[0] > 11 && Math.abs(h.at[0] - O[0]) < X + D && Math.abs(h.at[2] - O[2]) < L / 3)
  if (front) { const c = Math.cos(front.turn), s = Math.sin(front.turn), f = front.size[2] / 2 + 0.95; for (const u of [-3.6, -1]) p.put('scaffold', front.at[0] - O[0] + u * c + f * s, front.at[2] - O[2] - u * s + f * c, front.turn, { y: KERB, count: 3, force: !front.doors.some((q) => Math.hypot(q.at[0] - front.at[0] - u * c - f * s, q.at[2] - front.at[2] + u * s - f * c) < 2.2), hide: false }) }
  for (let z = -L / 2 + 3; z < L / 2; z += 7) { for (const k of [1, -1]) prop(ctx, 'litter', [O[0] + k * r.range(2.6, 4), O[1], O[2] + z + k], { area: [1.4, 3.3], seed: r.int(1, 999) }); for (const k of [1, -1]) if (r.chance(0.6)) prop(ctx, 'litter', [O[0] + k * (LANE - 2.4), O[1], O[2] + z], { area: [2, 3.2], seed: r.int(1, 999) }) }
  wiresAcross(ctx, p, road.poles, O, X, L, r)
  p.trees(Array.from({ length: Math.round(L / 28) }, (_, i): P2 => [r.sign() * (W / 2 + 0.75), -L / 2 + 12 + i * 28 + r.range(-4, 8)]), KERB - 0.05)
  p.fill([-LANE, end, LANE, start], ['crate', 'cube', 'tyres', 'spool', 'crate'], (x) => (Math.abs(x) > W / 2 + 0.2 && Math.abs(x) < X ? KERB : 0))
  if (o.skyline !== false) skyline(ctx, O, r, [Math.PI - 0.35, Math.PI + 0.25, Math.PI + 0.75, 0.4], 105)
  return p.site([O[0] - LANE + 0.1, O[2] + end - 1, O[0] + LANE - 0.1, O[2] + start], { name: 'spawn', at: [O[0] + 1, O[1], O[2] + L / 2 + 0.6], turn: Math.PI }, tower)
}

/** Cables from house to house, some with a cloth that nobody took down. */
function wiresAcross(ctx: Ctx, p: Plan, poles: readonly Vec3[], O: Vec3, X: number, L: number, r: Rng) {
  const m = new Mason(r.int(1, 999)); m.cast = false
  for (let z = -L / 2 + 4; z < L / 2 - 4; z += r.range(6, 12)) for (let k = r.int(1, 3); k > 0; k--) {
    const y = r.range(4.6, 7.5), a: Vec3 = [-X - 0.05, y, z], b: Vec3 = [X + 0.05, y + r.range(-0.8, 0.8), z + r.range(-3, 3)], sag = r.range(0.3, 0.9)
    if (!p.holds(O[0] + a[0], O[2] + a[2], a[1]) || !p.holds(O[0] + b[0], O[2] + b[2], b[1])) continue
    cable(m, a, b, sag, 0.012, 12)
    if (r.chance(0.16)) { const n = r.int(2, 4); for (let i = 0; i < n; i++) { const t = 0.2 + i * 0.13, w = r.range(0.5, 0.8), long = r.range(0.7, 1.05), s = r.int(1, 99), at: Vec3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; m.sheet('fabric', 12, 6, (u, v) => { const q = 1 - v; return [at[0] + (u - 0.5) * w * (1 - q * 0.08), at[1] - q * long - Math.sin(u * 5 + s) * 0.03 * q, at[2] + Math.sin(u * 11 + s + q * 1.2) * 0.035 * (0.35 + q) + q * q * 0.1] }, { both: true, tint: r.pick(['#8f897b', '#6b6f70', '#7a6355', '#5f5f55']) }) } }
  }
  for (const q of poles) for (const k of [1, -1]) { const e: Vec3 = [k * (X + 0.05), r.range(4.4, 6.6), q[2] - O[2] + r.range(-5, 5)]; if (p.holds(O[0] + e[0], O[2] + e[2], e[1])) cable(m, [q[0] - O[0], q[1] - O[1], q[2] - O[2]], e, r.range(0.2, 0.7), 0.01, 9) }
  yard(ctx).place('wires', m, { at: O })
}

const BLOCKS: Record<BlockStyle, { styles: [BuildingStyle, number][]; far: [BuildingStyle, number][]; floors: [number, number]; high: [number, number]; ground: 'paving' | 'asphalt' | 'dirt'; props: PropKind[]; width: [number, number]; skyline: number; wrecks: number; trees: number }> = {
  oldtown: { styles: [['oldtown', 1]], far: [['oldtown', 2], ['block', 1]], floors: [2, 4], high: [3, 5], ground: 'paving', props: ['stall', 'crate', 'sandbags', 'barrier', 'bench', 'rubble', 'stall', 'cube', 'barricade'], width: [9, 13], skyline: 2, wrecks: 1, trees: 2 },
  estate: { styles: [['block', 5], ['garage', 1]], far: [['block', 1]], floors: [4, 6], high: [5, 6], ground: 'dirt', props: ['dumpster', 'tyres', 'sandbags', 'barrier', 'crate', 'rubble', 'bench', 'cube', 'tarp'], width: [13, 18], skyline: 3, wrecks: 2, trees: 4 },
  downtown: { styles: [['block', 3], ['oldtown', 1]], far: [['block', 1]], floors: [3, 5], high: [3, 5], ground: 'asphalt', props: ['barrier', 'cube', 'basket', 'sandbags', 'hedgehog', 'generator', 'barrier', 'rubble'], width: [13, 18], skyline: 5, wrecks: 2, trees: 2 },
  depot: { styles: [['warehouse', 3], ['garage', 2]], far: [['block', 1], ['warehouse', 1]], floors: [1, 2], high: [3, 5], ground: 'asphalt', props: ['container', 'crate', 'drum', 'pallet', 'spool', 'tarp', 'generator', 'container', 'barrier', 'tyres'], width: [14, 20], skyline: 2, wrecks: 1, trees: 0 },
}

/** A square with houses on four sides, ways out at every corner and a lane all around: fights from every direction. */
export function cityBlock(ctx: Ctx, o: CityBlockOptions = {}): TownPlace {
  const seed = o.seed ?? 1, style = o.style ?? 'oldtown', B = BLOCKS[style], O = o.at ?? [0, 0, 0], damage = o.damage ?? 0.5, p = new Plan(ctx, seed, O), r = p.r, Q = style === 'depot' ? 19 : 16, D = 10, G = 3.2, OUT = Q + D + 5, enter = o.enter ?? 4, flat = B.ground === 'dirt' ? 0 : KERB
  const m = new Mason(seed)
  m.cast = false
  m.paint = (x, _y, z) => { const n = fbm(x * 0.12 + seed, z * 0.12, 4, seed), e = clamp((Math.max(Math.abs(x), Math.abs(z)) - Q + 2.4) / 2.4) * 0.25; return [1 + n * 0.4 - e * 0.5, 1 + n * 0.38 - e * 0.65, 1 + n * 0.34 - e * 0.9] }
  if (B.ground !== 'dirt') { const skin: Skin = B.ground === 'paving' ? 'paving' : 'asphalt-cracked'; m.sheet(skin, 26, 26, (u, v) => { const x = (u - 0.5) * 2 * Q, z = (0.5 - v) * 2 * Q; return [x, KERB - 0.02 + noise(x * 0.3, z * 0.3, seed) * 0.018, z] }, { tint: B.ground === 'paving' ? '#827b6f' : '#5b5853' }) }
  m.paint = null
  if (flat) m.hit({ size: [Q * 2, KERB, Q * 2], tag: 'concrete' })
  const deep = m.rng; for (let i = 0; i < 16; i++) dust(m, deep.range(-Q + 1, Q - 1), deep.range(-Q + 1, Q - 1), deep.range(0.7, 2.2), deep.range(0.7, 2), { y: flat || 0.015, alpha: deep.range(0.5, 1), seed: deep.int(1, 999) })
  yard(ctx).place('square', m, { at: O })
  soil(ctx, O, OUT * 2 + 34, OUT * 2 + 34, seed, (x, z) => B.ground !== 'dirt' && Math.max(Math.abs(x), Math.abs(z)) < Q - 0.3)
  // Each row starts behind the corner of the one before it, which leaves an alley at every corner.
  for (let i = 0; i < 4; i++) {
    const t = i * Math.PI / 2 + Math.PI, c = Math.cos(t), s = Math.sin(t), put = (u: number, v: number): P2 => [u * c + v * s, -u * s + v * c]
    p.row(put(-Q + G, -Q), t, Q * 2 + D - G, { styles: B.styles, floors: B.floors, depth: D, enter: Math.ceil((enter - i) / 4), damage, seed: seed * 13 + i, collapse: 0.3, width: B.width, gaps: style === 'oldtown' ? 2 : undefined })
    p.row(put(-OUT, -OUT), t, OUT * 2 + 9, { styles: B.far, floors: B.high, depth: 9, damage: damage * 0.6, seed: seed * 17 + i, width: [14, 20], back: true })
  }
  const landmark: Spot = { name: 'landmark', at: [O[0], O[1] + flat, O[2]], turn: 0 }
  if (style === 'oldtown') { bellTower(ctx, { at: [O[0] - Q + 4.4, O[1] + KERB, O[2] - Q + 4.6], seed, height: 20, turn: 0.02 }); p.block(O[0] - Q + 4.4, O[2] - Q + 4.6, 6.6, 6.6); p.block(O[0] - Q + 8.6, O[2] - Q + 8.4, 5, 4); landmark.at = [O[0] - Q + 4.4, O[1] + KERB, O[2] - Q + 4.6]; fountain(ctx, p, [O[0] + 1.5, O[1] + KERB, O[2] + 1], seed) } else if (style === 'depot') { gantry(ctx, p, O, Q, seed) } else obelisk(ctx, p, [O[0], O[1] + flat, O[2]], seed)
  // Cars that burnt where they stood, bare trees and lamps at the corners.
  for (let i = 0; i < B.wrecks; i++) { const q = p.spot(Q - 4, 2.5, 6); if (q) p.wreck(q[0], q[1], r.range(0, 6), flat) }
  p.trees(Array.from({ length: B.trees }, () => p.spot(Q - 2.5, 1.6, 7)).filter((q) => q !== null), flat - 0.05)
  const posts = new Mason(seed + 9), lamps: Spot[] = (p.spots.lamps ??= [])
  for (const [a, b] of [[1, 1], [-1, -1], [1, -1], [-1, 1]] as const) { const x = a * (Q - 4.2), z = b * (Q - 3.4); if (!p.free(O[0] + x, O[2] + z, 0.5)) continue; const lean = r.chance(damage * 0.4) ? r.range(-0.6, 0.7) : r.range(-0.03, 0.03), turn = Math.atan2(-x, -z), h = lampPost(posts, [x, flat, z], turn, r, lean); p.block(O[0] + x, O[2] + z, 0.5, 0.5); if (Math.abs(lean) < 0.2) lamps.push({ name: 'lamp', at: [O[0] + h[0], O[1] + h[1], O[2] + h[2]], turn }) }
  yard(ctx).place('lamps', posts, { at: O })
  // Cover on rings around the middle, turned across the way to it.
  for (const [ring, n] of [[6.6, 5], [11.2, 8]] as const) for (let i = 0; i < n; i++) { const a = ((i + (ring > 8 ? 0.5 : 0) + r.range(-0.18, 0.18)) / n) * Math.PI * 2, k = r.pick(B.props); p.put(k, Math.sin(a) * ring, Math.cos(a) * ring, a + r.range(-0.3, 0.3), { y: flat, count: k === 'crate' ? 2 : k === 'pallet' ? 6 : undefined }) }
  for (const k of [1, -1]) { p.clutter(k * (Q - 0.8), -Q + 2, Q - 2, k > 0 ? -Math.PI / 2 : Math.PI / 2, flat, ['bin', 'crate', 'pallet', 'drum', 'dumpster', 'bricks', 'bench'], [4, 8]); p.clutter(k * (OUT - 0.9), -Q - 6, Q + 6, k > 0 ? -Math.PI / 2 : Math.PI / 2, 0, ['dumpster', 'pallet', 'tarp', 'drum', 'rubble', 'spool', 'crate'], [6, 11]) }
  p.fill([-Q, -Q, Q, Q], B.props.filter((k) => HIDE.has(k) && k !== 'container'), () => flat); p.fill([-OUT, -OUT, OUT, OUT], ['crate', 'cube', 'tyres', 'spool', 'crate'], (x, z) => (Math.max(Math.abs(x), Math.abs(z)) < Q ? flat : 0))
  for (let i = 0; i < 9; i++) prop(ctx, 'litter', [O[0] + ((i % 3) - 1) * 9, O[1] + flat, O[2] + (Math.floor(i / 3) - 1) * 9], { area: [4.2, 4.2], seed: r.int(1, 999) })
  if (o.skyline !== false) skyline(ctx, O, r, Array.from({ length: B.skyline }, (_, i) => (i / B.skyline) * Math.PI * 2 + 0.5), style === 'downtown' ? 72 : 100)
  for (const k of [1, -1]) { p.roads.push({ from: [O[0] + k * (OUT - 2.5), O[1], O[2] - OUT + 2], to: [O[0] + k * (OUT - 2.5), O[1], O[2] + OUT - 2], width: 4 }); p.roads.push({ from: [O[0] - OUT + 2, O[1], O[2] + k * (OUT - 2.5)], to: [O[0] + OUT - 2, O[1], O[2] + k * (OUT - 2.5)], width: 4 }) }
  return p.site([O[0] - OUT + 0.1, O[2] - OUT + 0.1, O[0] + OUT - 0.1, O[2] + OUT - 0.1], { name: 'spawn', at: [O[0] + OUT - 2.5, O[1], O[2] + OUT - 2.5], turn: Math.PI * 1.25 }, landmark)
}

/** Dry stone basin with a broken column. */
function fountain(ctx: Ctx, p: Plan, at: Vec3, seed: number) {
  const m = new Mason(seed), tint = '#918a7c'
  m.lathe('concrete', [[2.9, 0], [2.9, 0.14], [2.6, 0.14]], { seg: 30, tint }); m.lathe('concrete', [[2.5, 0.14], [2.5, 0.5], [2.62, 0.54], [2.62, 0.64], [2.2, 0.64], [2.2, 0.2], [0, 0.2]], { seg: 30, tint })
  m.lathe('concrete', [[0.62, 0.2], [0.62, 0.5], [0.42, 0.6], [0.34, 1.5], [0.44, 1.6], [0.5, 1.72], [0, 1.72]], { seg: 16, tint }); m.group({ at: [1.1, 0.42, 0.7], rot: [0.3, 0.8, 1.45] }, () => m.lathe('concrete', [[0, 0], [1.05, 0.1], [1.15, 0.24], [0.9, 0.24], [0.2, 0.12]], { seg: 20, tint }))
  dust(m, 0, 0, 2.1, 2.1, { y: 0.21, alpha: 1, seed }); crumbs(m, 26, (q) => { const a = q.range(0, 6.3), d = q.range(0.7, 3.8); return [Math.sin(a) * d, d < 2.2 ? 0.2 : 0, Math.cos(a) * d] }, { bricks: 0.05, size: [0.06, 0.3], tint: '#968f82' })
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; m.hit({ size: [2.05, 0.64, 0.42], at: [Math.sin(a) * 2.4, 0, Math.cos(a) * 2.4], turn: a, tag: 'concrete' }) }
  m.hit({ kind: 'cylinder', radius: 0.6, height: 1.7, tag: 'concrete' })
  yard(ctx).place('fountain', m, { at }); p.block(at[0], at[2], 5.2, 5.2)
}
/** Stone needle on steps. Its top half lies beside it. */
function obelisk(ctx: Ctx, p: Plan, at: Vec3, seed: number) {
  const m = new Mason(seed), r = m.rng, tint = '#98938a', side = (w0: number, w1: number, y0: number, y1: number, x: number) => m.quad('concrete', [-w0, y0, w0], [w0, y0, w0], [w1, y1, w1], [-w1, y1, w1], { tint, tones: [x, x, 1, 1] })
  for (const [w, h, y] of [[5.2, 0.24, 0], [4.2, 0.24, 0.24], [3.2, 0.9, 0.48], [2.6, 0.2, 1.38]] as const) { m.box('concrete', [w, h, w], { at: [0, y + h / 2, 0], tint, bevel: 0.03 }); m.hit({ size: [w, h, w], at: [0, y, 0], tag: 'concrete' }) }
  for (let i = 0; i < 4; i++) m.group({ rot: [0, i * Math.PI / 2, 0] }, () => side(0.95, 0.72, 1.58, 8.4, 0.85))
  m.plate('concrete', ragged([[-0.72, -0.72], [0.72, -0.72], [0.72, 0.72], [-0.72, 0.72]], 0.2, 0.08, r), { at: [0, 8.4, 0], rot: [-Math.PI / 2 + 0.12, 0.05, 0.08], tint, tone: 0.8, depth: 0.5 }); m.hit({ size: [1.8, 7, 1.8], at: [0, 1.5, 0], tag: 'concrete' }); rebar(m, [0, 8.4, 0], [0.1, 1, 0.1], r, 5, 0.9)
  m.group({ at: [3.4, 0.62, 1.4], rot: [0.06, 0.7, 0] }, () => { m.box('concrete', [1.3, 1.25, 3.6], { tint, bevel: 0.05 }); m.hit({ size: [1.3, 1.25, 3.6], at: [0, -0.62, 0], tag: 'concrete' }) }); m.group({ at: [4.9, 0, 3.4] }, () => heap(m, { rx: 1.5, rz: 1.2, height: 0.7, seed, bricks: 0, tint: '#928c82' }))
  m.group({ at: [3, 0, 1.6] }, () => dust(m, 0, 0, 3.6, 3.2, { seed, alpha: 1 }))
  yard(ctx).place('monument', m, { at }); p.block(at[0], at[2], 5.4, 5.4); p.block(at[0] + 3.4, at[2] + 1.4, 2.6, 4.4, 0.7)
}
/** Loading crane over the yard, on rails. */
function gantry(ctx: Ctx, p: Plan, O: Vec3, Q: number, seed: number) {
  const m = new Mason(seed), w = 9.5, H = 9.2, tint = '#7f6c3f', leg = (x: number, z: number, z2: number) => { m.tube('metal-painted', [[x, 0.6, z], [x, H, z2]], 0.2, { seg: 4, tint }); m.box('metal-painted', [0.7, 0.6, 1.2], { at: [x, 0.35, z], tint: '#57534b' }); m.hit({ size: [0.7, 3, 0.8], at: [x, 0, z], tag: 'metal' }); p.block(O[0] + x, O[2] + z, 0.8, 1.3) }
  for (const x of [-w, w]) { leg(x, -2.4, -0.7); leg(x, 2.4, 0.7); m.tube('metal-painted', [[x, 3.6, -1.9], [x, 3.6, 1.9]], 0.1, { seg: 4, tint }) }
  for (const z of [-0.7, 0.7]) { for (const y of [H, H + 1.2]) m.box('metal-painted', [w * 2 + 5, 0.2, 0.2], { at: [0, y, z], tint, bevel: 0.01 }); const n = 16; for (let i = 0; i < n; i++) { const a = -w - 2.4 + (i / n) * (w * 2 + 4.8), b = a + (w * 2 + 4.8) / n; m.tube('metal-painted', [[a, i % 2 ? H : H + 1.2, z], [b, i % 2 ? H + 1.2 : H, z]], 0.05, { seg: 4, tint }) } }
  m.box('metal-painted', [2, 1, 1.9], { at: [2.6, H + 0.2, 0], tint: '#5f6260' }); for (const z of [-0.3, 0.3]) cable(m, [2.6, H - 0.3, z], [2.7, 4.6, z * 0.5], 0, 0.016, 3); m.box('metal-rusted', [0.5, 0.7, 0.4], { at: [2.7, 4.3, 0] }); m.box('metal-painted', [1.5, 1.9, 1.6], { at: [-w + 1.4, H - 1.4, 0], tint: '#8a8574' })
  for (const x of [-w, w]) for (const k of [-0.05, 0.05]) m.box('metal-rusted', [0.05, 0.06, Q * 2 - 2], { at: [x + k, 0.03, 0], bevel: 0 })
  yard(ctx).place('crane', m, { at: [O[0], O[1] + KERB, O[2]] })
}
