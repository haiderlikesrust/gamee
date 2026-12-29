import { clamp, noise, Rng, TAU, type ColorLike, type Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import type { Prop } from '../engine/world'
import { brick, crumbs, dust, heap, Mason, rebar, yard, type P2, type Placing, type Skin } from './rubble'
import { ammo, supply } from './supplies'

// Things people hide behind and trip over, in their real sizes. Each draws at
// the origin with its front toward +Z and brings its own colliders. Low cover is
// 1.0 to 1.2 m: it hides a crouching soldier and lets a standing one shoot.

export interface PropOptions extends Placing {
  seed?: number
  tint?: ColorLike
  /** Length of things that come in lengths: sandbags, fence, barrier, barricade, wire, razor wire, tarp. */
  length?: number
  /** Turn in radians along the length of a sandbag wall. 1.57 is a quarter circle. */
  bend?: number
  height?: number
  /** Copies on top of each other or next to each other: tyres, pallets, crates, drums, scaffold levels. */
  count?: number
  /** Container with its doors open, so people can walk in. */
  open?: boolean
  /** Half-size of rubble heaps and of litter patches: [along X, along Z]. */
  area?: [number, number]
}
type Draw = (m: Mason, r: Rng, o: PropOptions) => void

const WOOD = ['#81715d', '#756755', '#8b7d69', '#6d6153'], /** Bags of several deliveries: bleached, damp, mended with other cloth. */ BAG = ['#8f8262', '#776c53', '#a29473', '#6d654f', '#8c7a63', '#988b6b', '#7f7a62', '#84745a'], OLIVE = '#5a5a43', IRON = '#4b4843'
const beam = (m: Mason, a: Vec3, b: Vec3, w: number, d: number, skin: Skin, tint?: ColorLike, tone = 1) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz)
  return m.box(skin, [w, d, l], { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rot: [-Math.asin(dy / l), Math.atan2(dx, dz), 0], tint, tone })
}
const pipe = (m: Mason, a: Vec3, b: Vec3, radius: number, skin: Skin = 'galvanised', tint?: ColorLike, seg = 7) => m.tube(skin, [a, b], radius, { seg, tint, caps: true })
/** Plank with its grain along the length. Size is [length, thickness, width]. */
const plank = (m: Mason, l: number, t: number, w: number, at: Vec3, rot: Vec3 = [0, 0, 0], r?: Rng) => m.box('planks', [l, t, w], { at, rot, tint: r ? r.pick(WOOD) : WOOD[0], tone: r ? r.range(0.8, 1.05) : 1, bevel: 0.003 })

// ---- Sandbags ---------------------------------------------------------------

/** A filled bag, pressed flat by the ones above, with its tied end. */
const BAGS = [1, 2, 3].map((seed) => {
  const nu = 11, nv = 7, pos: number[] = [], idx: number[] = [], nor: number[] = []
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const a = (i / nu) * TAU, b = (j / nv - 0.5) * Math.PI, c = Math.cos(b) ** 0.42, q = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p
    const lump = 1 + noise(Math.cos(a) * 1.7 + seed * 5, Math.sin(b) * 2.2 + Math.sin(a), seed) * 0.13, x = Math.sin(b) ** 1 * 0.27 * (1 + 0.06 * Math.sin(a * 2 + seed)), belly = c * lump
    pos.push(x, q(Math.sin(a), 0.72) * 0.094 * belly - 0.012 * Math.cos(x * 9), q(Math.cos(a), 0.62) * 0.15 * belly)
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b + 1, a + 1, a, b, b + 1) }
  const rough: number[] = [], [js, is] = [[0, 1, 3, 4, 6, 7], [0, 2, 4, 6, 8, 10, 11]]
  for (let j = 0; j < js.length - 1; j++) for (let i = 0; i < is.length - 1; i++) { const p = (y: number, x: number) => js[y]! * (nu + 1) + is[x]!; if (j < js.length - 2) rough.push(p(j, i), p(j + 1, i + 1), p(j, i + 1)); if (j) rough.push(p(j, i), p(j + 1, i), p(j + 1, i + 1)) }
  // Normals from the triangles, joined along the seam.
  const n = new Float32Array(pos.length)
  for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3] as const, ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!, vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!, x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const k of [a, b, c]) { n[k]! += x; n[k + 1]! += y; n[k + 2]! += z } }
  for (let j = 0; j <= nv; j++) { const a = j * (nu + 1) * 3, b = a + nu * 3; for (let k = 0; k < 3; k++) n[a + k] = n[b + k] = n[a + k]! + n[b + k]! }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1; nor.push(n[i]! / l, n[i + 1]! / l, n[i + 2]! / l) }
  return { pos, idx, nor, rough }
})
export const sandbag = (m: Mason, at: Vec3, rot: Vec3, r: Rng, tint?: ColorLike) => { const b = r.pick(BAGS), o = { at, rot, scale: [r.range(0.94, 1.06), r.range(0.92, 1.08), r.range(0.92, 1.06)] as Vec3, tint: tint ?? r.pick(BAG), tone: r.range(0.8, 1.08) }; m.fine(() => m.mesh('canvas', b.pos, b.nor, b.idx, { ...o, shade: b.rough }), true); m.far(() => m.mesh('canvas', b.pos, b.nor, b.rough, o)) }

const sandbags: Draw = (m, r, o) => {
  const L = o.length ?? 2.6, H = o.height ?? 1.1, bend = o.bend ?? 0, rows = Math.max(1, Math.round(H / 0.158)), n = Math.max(1, Math.round(L / 0.5)), R = bend ? L / bend : 0
  // Along the wall: s from -L/2 to L/2, out is toward the front.
  const spot = (s: number, y: number, out: number): [Vec3, number] => { if (!bend) return [[s, y, out], 0]; const a = s / R; return [[Math.sin(a) * (R + out), y, (Math.cos(a) - 1) * R + Math.cos(a) * out], a] }
  for (let y = 0; y < rows; y++) {
    const deep = y < rows * 0.55 ? 2 : 1, off = y % 2 ? 0.25 : 0, end = Math.max(0, y - rows + 3) * 0.12 + (y % 2 ? 0.12 : 0)
    for (let q = 0; q < deep; q++) for (let i = 0; i < n + (y % 2 ? 0 : 0); i++) {
      const s = -L / 2 + 0.25 + i * (L / n) + off * 0.5 - 0.06
      if (Math.abs(s) > L / 2 - end || (y === rows - 1 && r.chance(0.16))) continue
      const [p, a] = spot(s + r.range(-0.03, 0.03), 0.08 + y * 0.155 + r.range(-0.006, 0.006), (deep === 2 ? (q - 0.5) * 0.27 : 0) + r.range(-0.025, 0.025))
      sandbag(m, p, [r.range(-0.07, 0.07), a + (y % 3 === 2 && deep === 2 ? 0 : 0) + r.range(-0.09, 0.09), r.range(-0.05, 0.05)], r, o.tint)
    }
  }
  for (let i = 0; i < 2; i++) if (r.chance(0.7)) { const [p] = spot(r.range(-L / 2, L / 2), 0.08, r.sign() * r.range(0.45, 0.6)); sandbag(m, p, [r.range(-0.1, 0.1), r.range(0, 3), 0], r, o.tint) }
  const parts = bend ? Math.max(2, Math.ceil(Math.abs(bend) / 0.5)) : 1
  for (let i = 0; i < parts; i++) { const [p, a] = spot(-L / 2 + ((i + 0.5) / parts) * L, 0, 0); m.hit({ size: [L / parts + (bend ? 0.1 : 0), rows * 0.158, 0.5], at: p, turn: a, tag: 'fabric' }) }
  dust(m, 0, bend ? -L * 0.12 : 0, L * 0.62, 0.95, { alpha: 0.95, tint: '#82745a', seed: r.int(1, 99) })
}

// ---- Concrete ---------------------------------------------------------------

/** Profile in the YZ plane pulled along X, with worn, uneven ends. */
function extrude(m: Mason, skin: Skin, half: readonly P2[], L: number, tint: ColorLike, r: Rng, parts = 1) {
  const ring: P2[] = [...half, ...half.slice().reverse().map(([z, y]): P2 => [-z, y])], n = ring.length
  for (let q = 0; q < parts; q++) {
    const x0 = -L / 2 + (q / parts) * L, x1 = -L / 2 + ((q + 1) / parts) * L
    for (let i = 0; i < n; i++) { const [za, ya] = ring[i]!, [zb, yb] = ring[(i + 1) % n]!, l = Math.hypot(zb - za, yb - ya); if (l < 1e-4 || (ya < 0.001 && yb < 0.001)) continue; const e = (x: number, d: number) => [2000 + d, 2000 + l - d, 2000 + x + L / 2, 2000 + L / 2 - x]; m.quad(skin, [x1, ya, za], [x1, yb, zb], [x0, yb, zb], [x0, ya, za], { tint, edge: [...e(x1, 0), ...e(x1, l), ...e(x0, l), ...e(x0, 0)] }) }
  }
  for (const k of [1, -1]) m.group({ at: [k * L / 2, 0, 0], rot: [0, k * Math.PI / 2, 0] }, () => m.plate(skin, ring.map(([z, y]): P2 => [-z * k * -1, y]).sort(() => 0), { tint }))
  void r
}
const barrier: Draw = (m, r, o) => {
  const L = o.length ?? 3, H = o.height ?? 1.07, tint = o.tint ?? r.pick(['#938e83', '#8b867c', '#9a958a']), k = H / 1.07
  extrude(m, 'concrete', [[0.3, 0], [0.3, 0.075 * k], [0.215, 0.33 * k], [0.12, H - 0.03], [0.09, H]], L, tint, r, 3)
  m.fine(() => {
    for (const x of [-L * 0.28, L * 0.28]) { m.box('concrete', [0.34, 0.09, 0.62], { at: [x, 0.045, 0], tone: 0.16, bevel: 0 }); m.tube('metal-rusted', [[x - 0.09, H - 0.02, 0], [x - 0.07, H + 0.07, 0], [x + 0.07, H + 0.07, 0], [x + 0.09, H - 0.02, 0]], 0.008, { seg: 5 }) }
    for (let i = 0; i < 4; i++) { const s = r.range(0.05, 0.13), x = r.range(-L / 2, L / 2); m.lump('concrete', [s * 1.4, s * 0.6, s], r.int(1, 999), { at: [x, 0.03, r.sign() * r.range(0.34, 0.6)], tint: '#a39d91' }) }
    if (r.chance(0.4)) rebar(m, [L / 2 - 0.05, H - 0.12, 0], [0.8, 0.5, 0], r, 2, 0.1, [0, 0, 1])
  })
  if (r.chance(0.5)) m.group({ at: [0, H * 0.62, 0.169], rot: [-0.125, 0, 0] }, () => { for (let i = 0; i < 5; i++) m.quad('metal-painted', [-0.95 + i * 0.4, -0.1, 0], [-0.75 + i * 0.4, -0.1, 0], [-0.6 + i * 0.4, 0.1, 0], [-0.8 + i * 0.4, 0.1, 0], { tint: i % 2 ? '#8f8b80' : '#7c3f33' }) })
  m.hit({ size: [L, H, 0.42], tag: 'concrete' })
  dust(m, 0, 0, L * 0.58, 0.7, { alpha: 0.55, seed: r.int(1, 99) })
}
const slab: Draw = (m, r, o) => {
  const H = o.height ?? 3.2, W = o.length ?? 1.5, tint = o.tint ?? r.pick(['#928d83', '#8a867d', '#9b968c'])
  m.box('concrete', [W - 0.03, H, 0.28], { at: [0, H / 2, 0], rot: [r.range(-0.01, 0.01), 0, r.range(-0.012, 0.012)], tint, bevel: 0.025 })
  m.fine(() => { for (const x of [-W * 0.25, W * 0.25]) m.tube('metal-rusted', [[x - 0.06, H - 0.02, 0], [x - 0.05, H + 0.09, 0], [x + 0.05, H + 0.09, 0], [x + 0.06, H - 0.02, 0]], 0.01, { seg: 5 }) })
  for (const k of [-1, 1]) m.plate('concrete', k > 0 ? [[0.14, 0.02], [0.62, 0.02], [0.14, 0.34]] : [[-0.62, 0.02], [-0.14, 0.02], [-0.14, 0.34]], { at: [W / 2 - 0.02, 0, 0], rot: [0, -Math.PI / 2, 0], depth: W - 0.04, back: 'concrete', tint })
  for (const [k, q] of [[1, 0], [-1, Math.PI]] as const) m.group({ rot: [0, q, 0] }, () => { const u = r.next(); m.quad('stain', [-W / 2 + 0.03, H - 1.9, 0.146], [W / 2 - 0.03, H - 1.9, 0.146], [W / 2 - 0.03, H - 0.02, 0.146], [-W / 2 + 0.03, H - 0.02, 0.146], { uv: [u, 0.1, u + k * 0.6, 1], tint: '#2b251d', alpha: [0.6, 0.6, 0.6, 0.6] }) })
  m.hit({ size: [W, H, 0.3], tag: 'concrete' }).hit({ size: [W, 0.16, 1.2], tag: 'concrete' })
}
const cube: Draw = (m, r, o) => { const s = o.height ?? 1.05; m.box('concrete', [s * 1.35, s, s], { at: [0, s / 2, 0], rot: [0, r.range(-0.03, 0.03), 0], tint: o.tint ?? '#938d82', bevel: 0.03 }); m.fine(() => m.tube('metal-rusted', [[-0.1, s - 0.02, 0], [-0.08, s + 0.1, 0], [0.08, s + 0.1, 0], [0.1, s - 0.02, 0]], 0.011, { seg: 5 })); m.hit({ size: [s * 1.35, s, s], tag: 'concrete' }); dust(m, 0, 0, s * 1.05, s * 0.9, { alpha: 0.6, seed: r.int(1, 99) }) }
/** Wire baskets with cloth inside, filled with earth. */
const basket: Draw = (m, r, o) => {
  const n = o.count ?? 2, s = 1.1, H = o.height ?? 1.4
  for (let i = 0; i < n; i++) m.group({ at: [(i - (n - 1) / 2) * s, 0, 0] }, () => {
    for (let k = 0; k < 4; k++) m.group({ rot: [0, k * Math.PI / 2, 0] }, () => { const seed = r.int(1, 99); m.sheet('canvas', 6, 7, (u, v) => { const x = (u - 0.5) * s, b = 0.07 * Math.sin(u * Math.PI) * Math.sin(Math.min(1, v * 1.15 + 0.12) * Math.PI) + noise(u * 3 + seed, v * 4, seed) * 0.018; return [x, v * H, s / 2 - 0.03 + b] }, { tint: '#857a61', shade: (_u, v) => 0.75 + v * 0.25 }); m.sheet('wire', 5, 5, (u, v) => { const b = 0.07 * Math.sin(u * Math.PI) * Math.sin(Math.min(1, v * 1.15 + 0.12) * Math.PI) + 0.012; return [(u - 0.5) * s, v * (H + 0.03), s / 2 - 0.03 + b] }, { tint: '#8b8980', uv: (u, v) => [u * s / 0.09, v * H / 0.09] }) })
    m.sheet('dirt', 5, 5, (u, v) => [(u - 0.5) * s * 0.94, H - 0.09 + 0.13 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI) + noise(u * 4 + i * 3, v * 4, i) * 0.05, (0.5 - v) * s * 0.94], { tint: '#7b6b54' })
    for (const x of [-1, 1]) for (const z of [-1, 1]) pipe(m, [x * s / 2, 0, z * s / 2], [x * s / 2, H + 0.05, z * s / 2], 0.008, 'galvanised', '#7a7870', 4)
  })
  m.hit({ size: [s * n, H, s], tag: 'dirt' }); dust(m, 0, 0, s * n * 0.62, s * 0.85, { alpha: 0.85, tint: '#8a7a60', seed: r.int(1, 99) })
}
/** Three crossed steel beams that stop cars. */
const hedgehog: Draw = (m, r) => {
  const l = 0.86, dirs: Vec3[] = [[1, 0.82, 0.2], [-0.62, 0.82, 0.8], [-0.35, 0.82, -1]]
  for (const [x, y, z] of dirs) { const k = l / Math.hypot(x, y, z), a: Vec3 = [-x * k, 0.62 - y * k, -z * k], b: Vec3 = [x * k, 0.62 + y * k, z * k]; m.group({ at: [(a[0] + b[0]) / 2, 0.62, (a[2] + b[2]) / 2], rot: [-Math.asin(y / Math.hypot(x, y, z)), Math.atan2(x, z), r.range(-0.4, 0.4)] }, () => { for (const e of [-0.06, 0.06]) m.box('metal-rusted', [0.13, 0.012, l * 2], { at: [0, e, 0], bevel: 0.002 }); m.box('metal-rusted', [0.012, 0.11, l * 2], { bevel: 0.002 }) }) }
  m.hit({ size: [1.2, 1.15, 1.2], tag: 'metal', seeThrough: true })
}

// ---- Fences and wire --------------------------------------------------------

/** Barbed wire between two points: a thin line with small spikes. */
const barbed = (m: Mason, a: Vec3, b: Vec3, sag = 0.03) => m.fine(() => {
  const p: Vec3[] = [], n = 6; for (let i = 0; i <= n; i++) { const t = i / n; p.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]) }
  m.tube('metal-rusted', p, 0.004, { seg: 3 }); const l = Math.hypot(b[0] - a[0], b[2] - a[2])
  for (let d = 0.1; d < l; d += 0.16) { const t = d / l, y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t); m.box('metal-rusted', [0.05, 0.004, 0.004], { at: [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t], rot: [0.6, d * 9, 0.8], bevel: 0 }) }
})
const fence: Draw = (m, r, o) => {
  const L = o.length ?? 6, H = o.height ?? 2.2, n = Math.max(1, Math.round(L / 2.6)), torn = r.chance(0.35) ? r.int(0, n - 1) : -1
  for (let i = 0; i <= n; i++) { const x = -L / 2 + (i / n) * L, lean = r.range(-0.03, 0.03); pipe(m, [x, 0, 0], [x + lean, H + 0.04, r.range(-0.03, 0.03)], 0.028, 'galvanised', '#7f7c74'); pipe(m, [x + lean, H, 0], [x + lean, H + 0.36, 0.24], 0.018, 'galvanised', '#7f7c74', 5) }
  pipe(m, [-L / 2, H, 0], [L / 2, H, 0], 0.018, 'galvanised', '#7f7c74', 5)
  for (let i = 0; i < n; i++) { const x0 = -L / 2 + (i / n) * L, w = L / n, seed = r.int(1, 99), curl = i === torn; m.sheet('wire', 8, 8, (u, v) => { const c = curl ? clamp((u - 0.45) * 2) * clamp(0.75 - v) : 0; return [x0 + u * w - c * 0.5, 0.04 + v * (H - 0.05) + c * 0.55, noise(u * 2 + seed, v * 2, seed) * 0.05 + c * 0.7] }, { tint: '#918f87', uv: (u, v) => [u * w / 0.07, v * H / 0.07] }) }
  for (const [y, z] of [[0.12, 0.08], [0.24, 0.16], [0.36, 0.24]] as const) for (let i = 0; i < n; i++) barbed(m, [-L / 2 + (i / n) * L, H + y, z], [-L / 2 + ((i + 1) / n) * L, H + y, z])
  m.hit({ size: [L, H, 0.08], tag: 'metal', seeThrough: true }); dust(m, 0, 0, L / 2, 0.5, { alpha: 0.4, seed: r.int(1, 99) })
}
const razor: Draw = (m, r, o) => {
  const L = o.length ?? 4, rows = o.count ?? 1
  for (let q = 0; q < rows; q++) { const R = 0.42, turns = Math.round(L / 0.27), p: Vec3[] = [], seed = r.int(1, 99); for (let i = 0; i <= turns * 11; i++) { const a = (i / 11) * TAU, x = -L / 2 + (i / (turns * 11)) * L; p.push([x + Math.sin(a * 0.5 + seed) * 0.05, R + Math.sin(a) * R * (1 + noise(x * 1.7, seed) * 0.13) + 0.015, (q - (rows - 1) / 2) * 0.7 + Math.cos(a) * R]) } m.tube('galvanised', p, 0.0055, { seg: 3, tint: '#8f8f8a' }); m.fine(() => { for (let i = 0; i < p.length; i += 2) m.box('galvanised', [0.055, 0.003, 0.012], { at: p[i]!, rot: [r.range(0, 3), r.range(0, 3), r.range(0, 3)], tint: '#9c9c96', bevel: 0 }) }) }
  m.hit({ size: [L, 0.9, 0.7 * rows], tag: 'metal', seeThrough: true })
}

// ---- Wood and freight -------------------------------------------------------

export const crate: Draw = (m, r, o) => {
  const n = o.count ?? 1, w = o.length ?? 1.05, h = o.height ?? 0.72, d = Math.min(w, 0.8)
  for (let i = 0; i < n; i++) m.group({ at: [r.range(-0.05, 0.05) * i, i * h, r.range(-0.05, 0.05) * i], rot: [0, i ? r.range(-0.25, 0.25) : 0, 0] }, () => {
    const boards = Math.max(3, Math.round(h / 0.15)), t = 0.022, tint = o.tint ?? r.pick(WOOD)
    m.box('planks', [w - 0.05, h - 0.05, d - 0.05], { at: [0, h / 2, 0], tint, tone: 0.32, bevel: 0 })
    for (let k = 0; k < 4; k++) { const L = k % 2 ? d : w, D = k % 2 ? w : d; m.group({ rot: [0, k * Math.PI / 2, 0] }, () => { for (let b = 0; b < boards; b++) m.box('planks', [L - 0.004, h / boards - 0.008, t], { at: [0, (b + 0.5) * (h / boards), D / 2 - t / 2 - 0.016], rot: [0, 0, r.range(-0.006, 0.006)], tint, tone: r.range(0.78, 1.06), bevel: 0.003 }); for (const x of [-1, 1]) m.box('planks', [0.09, h, 0.024], { at: [x * (L / 2 - 0.06), h / 2, D / 2 - 0.002], tint, tone: r.range(0.72, 0.95), bevel: 0.003 }) }) }
    for (let b = 0; b < 5; b++) m.box('planks', [w, t, d / 5 - 0.008], { at: [0, h - t / 2, (b - 2) * (d / 5)], tint, tone: r.range(0.8, 1.05), bevel: 0.003 })
    m.fine(() => { for (const x of [-1, 1]) for (const y of [0.1, h - 0.1]) for (const z of [-1, 1]) m.box('metal-rusted', [0.03, 0.03, 0.006], { at: [x * (w / 2 - 0.06), y, z * (d / 2 + 0.011)], bevel: 0 }); for (const x of [-1, 1]) m.tube('fabric', [[x * (w / 2 + 0.005), h * 0.62, -0.13], [x * (w / 2 + 0.05), h * 0.5, -0.07], [x * (w / 2 + 0.05), h * 0.5, 0.07], [x * (w / 2 + 0.005), h * 0.62, 0.13]], 0.011, { seg: 5, tint: '#8b7c60' }) })
  })
  m.hit({ size: [w, h * n, d], tag: 'wood' })
}
export const pallet: Draw = (m, r, o) => {
  const n = o.count ?? 1
  for (let i = 0; i < n; i++) m.group({ at: [r.range(-0.03, 0.03), i * 0.146, r.range(-0.03, 0.03)], rot: [0, r.range(-0.06, 0.06), 0] }, () => {
    for (let k = 0; k < 7; k++) if (!r.chance(0.06)) plank(m, 1.2, 0.02, 0.1, [0, 0.134, -0.35 + k * 0.1167], [0, r.range(-0.012, 0.012), 0], r)
    for (const x of [-0.53, 0, 0.53]) { plank(m, 0.8, 0.02, 0.1, [x, 0.114, 0], [0, Math.PI / 2, 0], r); plank(m, 0.8, 0.02, 0.1, [x, 0.01, 0], [0, Math.PI / 2, 0], r); for (const z of [-0.35, 0, 0.35]) m.box('planks', [0.12, 0.084, 0.09], { at: [x, 0.062, z], tint: WOOD[1], tone: 0.8, bevel: 0 }) }
  })
  m.hit({ size: [1.2, n * 0.146, 0.8], tag: 'wood' })
}
const spool: Draw = (m, r) => {
  m.group({ at: [0, 0.6, 0], rot: [0, r.range(0, 1), Math.PI / 2] }, () => { for (const y of [-0.35, 0.35]) m.lathe('planks', [[0, y - 0.03], [0.6, y - 0.03], [0.6, y + 0.03], [0, y + 0.03]], { seg: 22, tint: WOOD[2] }); m.lathe('planks', [[0.24, -0.33], [0.24, 0.33]], { seg: 14, tint: WOOD[1], tone: 0.7 }); for (let i = 0; i < 9; i++) m.lathe('rubber', [[0.25, -0.31 + i * 0.066], [0.36, -0.29 + i * 0.066], [0.36, -0.265 + i * 0.066], [0.25, -0.25 + i * 0.066]], { seg: 14, tint: '#34312c' }) })
  m.hit({ size: [0.8, 1.2, 1.2], tag: 'wood' })
}
export const drum: Draw = (m, r, o) => {
  const n = o.count ?? 1, spots: Vec3[] = [[0, 0, 0], [0.62, 0, 0.08], [0.3, 0, 0.56], [-0.33, 0, 0.55], [0.95, 0, 0.6]]
  for (let i = 0; i < n; i++) {
    const tint = o.tint ?? r.pick(['#4f585a', '#5b4237', '#55543f', '#514e47', '#6e6248']), lie = i > 0 && r.chance(0.18), p = spots[i % spots.length]!, H = 0.88, a = 0.29, roll = lie ? r.range(-0.5, 0.5) : 0
    m.group({ at: lie ? [p[0], a, p[2] + 0.4] : p, rot: lie ? [Math.PI / 2, 0, roll] : [0, r.range(0, 6), 0] }, () => {
      const rib = (y: number): P2[] => [[a - 0.008, y - 0.025], [a + 0.006, y - 0.008], [a + 0.006, y + 0.008], [a - 0.008, y + 0.025]]
      m.lathe('metal-painted', [[0, 0.015], [a - 0.02, 0.015], [a - 0.012, 0], [a, 0.004], [a, 0.02], [a - 0.008, 0.03], ...rib(0.3), ...rib(0.58), [a - 0.008, H - 0.03], [a, H - 0.02], [a, H - 0.004], [a - 0.012, H], [a - 0.02, H - 0.018], [0, H - 0.018]], { tint, tone: r.range(0.85, 1.05), seg: 20 })
      m.fine(() => { m.lathe('metal-rusted', [[0.035, H - 0.02], [0.035, H - 0.002], [0, H - 0.002]], { at: [0.18, 0, 0.05], seg: 8 }) })
    })
    if (lie) m.hit({ size: [0.6, 0.58, H], at: [p[0] - Math.sin(roll) * H / 2, 0, p[2] + 0.4 + Math.cos(roll) * H / 2], turn: -roll, tag: 'metal' }); else m.hit({ kind: 'cylinder', radius: 0.3, height: H, at: p, tag: 'metal' })
  }
  dust(m, 0.2, 0.2, 0.55 + n * 0.14, 0.55 + n * 0.1, { alpha: 0.5, tint: '#6b6054', seed: r.int(1, 99) })
}
export const tyres: Draw = (m, r, o) => {
  const n = o.count ?? 4, one = (at: Vec3, rot: Vec3) => m.group({ at, rot }, () => {
    m.lathe('rubber', [[0.2, 0.03], [0.21, 0.0], [0.27, -0.005], [0.31, 0.015], [0.325, 0.045], [0.325, 0.155], [0.31, 0.185], [0.27, 0.205], [0.21, 0.2], [0.2, 0.17], [0.215, 0.1], [0.2, 0.03]], { seg: 20, tint: '#2c2a27', tone: r.range(0.8, 1.2) })
    m.fine(() => { for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU; m.box('rubber', [0.014, 0.1, 0.03], { at: [Math.sin(a) * 0.325, 0.1, Math.cos(a) * 0.325], rot: [0, a + Math.PI / 2, i % 2 ? 0.35 : -0.35], tint: '#26241f', bevel: 0 }) } })
  })
  let y = 0
  for (let i = 0; i < n; i++) { one([r.range(-0.05, 0.05), y, r.range(-0.05, 0.05)], [r.range(-0.03, 0.03), r.range(0, 6), r.range(-0.03, 0.03)]); y += 0.198 }
  if (n > 2) { one([0.62, 0.32, 0.1], [1.35, 0.6, 0]); m.hit({ size: [0.3, 0.6, 0.62], at: [0.62, 0, 0.1], turn: 0.6, tag: 'fabric' }) }
  m.hit({ kind: 'cylinder', radius: 0.33, height: y, tag: 'fabric' })
}
/** Steel freight box, 6.06 by 2.44 by 2.59 m, with real folds in its walls. */
const container: Draw = (m, r, o) => {
  const L = 6.06, W = 2.44, H = 2.59, tint = o.tint ?? r.pick(['#5d4034', '#465661', '#55604f', '#6f6a5f', '#7b6040', '#4c4a48']), fold = (len: number, h: number, at: Vec3, turn: number, tone = 1, inner = false) => m.group({ at, rot: [0, turn, 0] }, () => {
    const n = Math.round(len / 0.276), p = len / n, q = 0.036, pos: number[] = [], nor: number[] = [], idx: number[] = []
    const x: P2[] = []; for (let i = 0; i < n; i++) { const a = -len / 2 + i * p; x.push([a, 0], [a + p * 0.26, 0], [a + p * 0.5, -q], [a + p * 0.76, -q]) } x.push([len / 2, 0])
    for (let i = 0; i < x.length - 1; i++) { const [xa, za] = x[i]!, [xb, zb] = x[i + 1]!, l = Math.hypot(xb - xa, zb - za), nx = -(zb - za) / l, nz = (xb - xa) / l, b = pos.length / 3; pos.push(xa, 0, za, xb, 0, zb, xb, h, zb, xa, h, za); for (let k = 0; k < 4; k++) nor.push(nx, 0, nz); idx.push(b, b + 1, b + 2, b, b + 2, b + 3) }
    m.mesh('metal-painted', pos, nor, idx, { tint, tone })
    if (inner) { const bn = nor.map((v) => -v), bi: number[] = []; for (let i = 0; i < idx.length; i += 3) bi.push(idx[i]!, idx[i + 2]!, idx[i + 1]!); m.mesh('metal-painted', pos, bn, bi, { tint: '#77736a', tone: 0.4 }) }
  })
  for (const k of [1, -1]) fold(L - 0.24, H - 0.3, [0, 0.16, k * (W / 2 - 0.02)], k > 0 ? 0 : Math.PI, 1, o.open)
  fold(W - 0.24, H - 0.3, [-L / 2 + 0.03, 0.16, 0], -Math.PI / 2, 1, o.open)
  for (const x of [-1, 1]) for (const z of [-1, 1]) { m.box('metal-painted', [0.14, H, 0.14], { at: [x * (L / 2 - 0.07), H / 2, z * (W / 2 - 0.07)], tint, tone: 0.9 }); for (const y of [0.06, H - 0.06]) m.box('metal-rusted', [0.18, 0.12, 0.165], { at: [x * (L / 2 - 0.085), y, z * (W / 2 - 0.075)], tint: '#5f4a3d' }) }
  for (const z of [-1, 1]) for (const y of [0.1, H - 0.08]) m.box('metal-painted', [L - 0.2, y < 1 ? 0.16 : 0.12, 0.1], { at: [0, y, z * (W / 2 - 0.05)], tint, tone: 0.85 })
  for (const x of [-1, 1]) for (const y of [0.1, H - 0.08]) m.box('metal-painted', [0.1, 0.14, W - 0.2], { at: [x * (L / 2 - 0.05), y, 0], tint, tone: 0.85 })
  m.box('metal-painted', [L - 0.1, 0.03, W - 0.1], { at: [0, H - 0.05, 0], tint, tone: 0.8, bevel: 0 }); m.box('planks', [L - 0.2, 0.05, W - 0.2], { at: [0, 0.15, 0], tint: '#5e5346', tone: 0.6, bevel: 0 })
  for (const k of [1, -1]) m.group({ at: [L / 2 - 0.02, 0.16, k * (W / 2 - 0.1)], rot: [0, o.open ? (k > 0 ? -1 : 1) * (0.75 + r.range(0.4, 1.1)) : 0, 0] }, () => {
    const w = W / 2 - 0.12, z = -k * w / 2
    m.box('metal-painted', [0.05, H - 0.3, w], { at: [0, (H - 0.3) / 2, z], tint, tone: 0.95 })
    for (const e of [0.27, 0.73]) { m.tube('galvanised', [[0.055, 0.02, -k * w * e], [0.055, H - 0.32, -k * w * e]], 0.017, { seg: 6, tint: '#8b8880' }); m.box('galvanised', [0.02, 0.035, 0.34], { at: [0.075, 1.05, -k * w * e - 0.14 * k], tint: '#8b8880' }); m.fine(() => { for (const y of [0.15, 0.75, 1.5, 2.1]) m.box('metal-rusted', [0.05, 0.06, 0.09], { at: [0.04, y, -k * w * e] }) }) }
    m.fine(() => { for (const y of [0.3, 1.1, 1.95]) m.box('metal-painted', [0.03, 0.12, 0.1], { at: [0.03, y, 0], tint, tone: 0.7 }) })
    // Open doors are as solid as the walls. They stand wide open, so there is room for a man between them.
    if (o.open) m.hit({ size: [0.09, H - 0.3, w], at: [0.01, 0, z], tag: 'metal' })
  })
  if (o.open) { for (const k of [1, -1]) m.hit({ size: [L, H, 0.1], at: [0, 0, k * (W / 2 - 0.05)], tag: 'metal' }); m.hit({ size: [0.1, H, W], at: [-L / 2 + 0.05, 0, 0], tag: 'metal' }); m.hit({ size: [L, 0.16, W], tag: 'wood' }); m.hit({ size: [L, 0.1, W], at: [0, H - 0.1, 0], tag: 'metal' }) } else m.hit({ size: [L, H, W], tag: 'metal' })
  for (const k of [1, -1]) dust(m, 0, k * W * 0.52, L * 0.52, 0.5, { alpha: 0.6, seed: r.int(1, 99) })
}
const dumpster: Draw = (m, r, o) => {
  const tint = o.tint ?? r.pick(['#4d5a4b', '#54626a', '#6a5a43']), w = 1.85, h = 1.12, d = 1.15
  for (const [i, len, off, slope] of [[0, w, d / 2, 0.14], [1, d, w / 2, 0.02], [2, w, d / 2, 0], [3, d, w / 2, 0.02]] as const) m.group({ rot: [0, i * Math.PI / 2, 0] }, () => { m.quad('metal-painted', [-len / 2, 0.16, off - slope], [len / 2, 0.16, off - slope], [len / 2, h, off], [-len / 2, h, off], { tint }); m.box('metal-painted', [len + 0.08, 0.08, 0.07], { at: [0, h, off], tint, tone: 0.85 }); m.box('metal-painted', [len, 0.07, 0.05], { at: [0, 0.2, off - slope], tint, tone: 0.8 }); if (i % 2 === 0) for (const x of [-0.6, -0.2, 0.2, 0.6]) m.group({ at: [x, 0.64, off - slope / 2 + 0.015], rot: [Math.atan(slope / 0.95), 0, 0] }, () => m.box('metal-painted', [0.07, 0.86, 0.05], { tint, tone: 0.88 })); else m.box('metal-painted', [0.5, 0.16, 0.12], { at: [0, 0.72, off + 0.06], tint, tone: 0.75 }) })
  for (const k of [-1, 1]) m.group({ at: [k * w / 4, h + 0.03, -d / 2], rot: [r.chance(0.35) ? -r.range(1.7, 1.95) : 0.03, 0, 0] }, () => { m.box('plastic', [w / 2 - 0.02, 0.035, d + 0.03], { at: [0, 0.02, d / 2], tint: '#3c4240' }); for (const x of [-0.25, 0, 0.25]) m.box('plastic', [0.04, 0.03, d - 0.1], { at: [x, 0.045, d / 2], tint: '#3c4240' }) })
  m.quad('fabric', [-w / 2, h - 0.12, d / 2], [w / 2, h - 0.12, d / 2], [w / 2, h - 0.12, -d / 2], [-w / 2, h - 0.12, -d / 2], { tone: 0.3 })
  for (let i = 0; i < 5; i++) { const s = r.range(0.3, 0.5); m.lump('plastic', [s, s * 0.8, s], r.int(1, 99), { at: [r.range(-0.7, 0.7), h - 0.05, r.range(-0.35, 0.35)], tint: r.pick(['#232321', '#2d2c29', '#4c4a45']) }) }
  m.fine(() => { for (const x of [-0.75, 0.75]) for (const z of [-0.4, 0.4]) m.lathe('rubber', [[0, -0.025], [0.08, -0.025], [0.08, 0.025], [0, 0.025]], { at: [x, 0.08, z], rot: [0, 0, Math.PI / 2], seg: 10 }) })
  m.hit({ size: [w, h, d], tag: 'metal' }); dust(m, 0, 0.3, 1.3, 0.9, { alpha: 0.7, seed: r.int(1, 99) })
}
/** Cargo under a tied tarpaulin. */
const tarp: Draw = (m, r, o) => {
  const w = o.length ?? 2.2, h = o.height ?? 1.15, d = 1.4, seed = r.int(1, 99), lumps = Array.from({ length: 4 }, () => [r.range(0.1, 0.9), r.range(0.2, 0.8), r.range(0.5, 1)] as const)
  const top = (u: number, v: number) => { let k = 0; for (const [a, b, q] of lumps) k += q * Math.exp(-((u - a) ** 2 * 9 + (v - b) ** 2 * 6)); return 0.68 + 0.32 * Math.tanh(k * 1.3) }
  // u and v leave the flat top at 0.16 and 0.84 and fall to the ground from there, with folds that open downwards.
  const cloth = (u: number, v: number): Vec3 => {
    const a = clamp((u - 0.16) / 0.68), b = clamp((v - 0.16) / 0.68), ou = Math.max(0.16 - u, u - 0.84, 0) / 0.16, ov = Math.max(0.16 - v, v - 0.84, 0) / 0.16, fall = Math.max(ou, ov), soft = fall ** 1.35
    const fold = (Math.sin(b * 17 + seed) * ou + Math.sin(a * 23 + seed) * ov) * 0.05 * fall + noise(u * 9 + seed, v * 9, seed) * 0.035
    return [(a - 0.5) * w + Math.sign(u - 0.5) * (ou * 0.12 + (ou > 0 ? fold : 0)), Math.max(0.015, h * top(a, b) * (1 - soft) - 0.04 * Math.min(1, fall * 5) + noise(u * 7 + seed, v * 7, seed) * 0.045 * (1 - soft)), (0.5 - b) * d - Math.sign(v - 0.5) * (ov * 0.12 + (ov > 0 ? fold : 0))]
  }
  m.sheet('canvas', 34, 28, cloth, { tint: o.tint ?? r.pick([OLIVE, '#6a6450', '#57605f']), shade: (u, v) => 0.7 + 0.3 * clamp(4 * Math.min(u, 1 - u, v, 1 - v)) })
  m.fine(() => { for (const u of [0.32, 0.67]) m.tube('fabric', Array.from({ length: 23 }, (_, i): Vec3 => { const v = 0.02 + (i / 22) * 0.96, p = cloth(u, v), out = v < 0.16 ? 0.014 : v > 0.84 ? -0.014 : 0; return [p[0], p[1] + 0.012, p[2] + out] }), 0.009, { seg: 5, tint: '#a0927a' }) })
  m.hit({ size: [w, h * 0.92, d], tag: 'fabric' }); dust(m, 0, 0, w * 0.68, d * 0.85, { alpha: 0.6, seed })
}

// ---- Street furniture -------------------------------------------------------

const bench: Draw = (m, r) => { for (const x of [-0.7, 0.7]) { m.box('concrete', [0.12, 0.42, 0.44], { at: [x, 0.21, 0], tint: '#8f8a80' }); m.box('metal-painted', [0.05, 0.5, 0.05], { at: [x, 0.62, -0.22], rot: [-0.2, 0, 0], tint: IRON }) } for (let i = 0; i < 4; i++) if (!r.chance(0.12)) plank(m, 1.8, 0.035, 0.1, [0, 0.44, -0.16 + i * 0.12], [r.range(-0.02, 0.02), 0, r.range(-0.01, 0.01)], r); for (let i = 0; i < 2; i++) plank(m, 1.8, 0.1, 0.03, [0, 0.62 + i * 0.16, -0.24 - i * 0.03], [-0.2, 0, r.range(-0.02, 0.02)], r); m.hit({ size: [1.8, 0.46, 0.5], tag: 'wood' }) }
const stall: Draw = (m, r, o) => {
  const w = 2.5, d = 1.5, tint = o.tint ?? r.pick(['#7b6248', '#6b5547', '#57625c', '#857657']), seed = r.int(1, 99)
  for (const x of [-1, 1]) for (const z of [-1, 1]) beam(m, [x * w / 2, 0, z * d / 2], [x * w / 2 + r.range(-0.03, 0.03), z > 0 ? 2.15 : 2.45, z * d / 2], 0.055, 0.055, 'planks', WOOD[1])
  for (let i = 0; i < 5; i++) plank(m, w, 0.025, 0.2, [0, 0.86 - (0.42 - i * 0.2) * 0.12, -0.36 + i * 0.21], [0.12, 0, 0], r)
  m.sheet('canvas', 14, 8, (u, v) => { const x = (u - 0.5) * (w + 0.5), z = (0.5 - v) * (d + 0.7); return [x, 2.3 + (v - 0.5) * 0.42 - 0.1 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI) - 0.035 * Math.sin(u * Math.PI * 5) ** 2 * (1 - v), z] }, { tint, both: true, shade: (u) => (Math.floor(u * 8) % 2 ? 0.78 : 1) })
  m.sheet('canvas', 18, 2, (u, v) => [(u - 0.5) * (w + 0.5), 2.09 - (1 - v) * (0.2 + 0.05 * Math.sin(u * 40)), (d + 0.7) / 2 + 0.01 + 0.02 * Math.sin(u * 23 + seed)], { tint, both: true, shade: (u) => (Math.floor(u * 8) % 2 ? 0.78 : 1) })
  for (const x of [-0.75, 0, 0.78]) m.group({ at: [x, 0.89, 0.02], rot: [0.12, r.range(-0.08, 0.08), 0] }, () => { for (const k of [0, 1, 2, 3]) m.group({ rot: [0, k * Math.PI / 2, 0] }, () => m.box('planks', [k % 2 ? 0.44 : 0.62, 0.14, 0.014], { at: [0, 0.07, k % 2 ? 0.31 : 0.22], tint: r.pick(WOOD), bevel: 0 })); if (r.chance(0.7)) m.fine(() => { const c = r.pick(['#7a3f2a', '#6f7440', '#8b6a35', '#5d4a3a']); for (let i = 0; i < 16; i++) m.lump('leather', [0.1, 0.09, 0.1], r.int(1, 99), { at: [r.range(-0.24, 0.24), 0.09 + r.range(0, 0.04), r.range(-0.15, 0.15)], tint: c }) }) })
  m.hit({ size: [w, 0.95, 1.05], tag: 'wood' })
  for (const x of [-1, 1]) for (const z of [-1, 1]) m.hit({ kind: 'cylinder', radius: 0.05, height: z > 0 ? 2.15 : 2.45, at: [x * w / 2, 0, z * d / 2], tag: 'wood' })
  // The cloth over it: whoever is up on the boards has it above him, not through his head.
  m.hit({ size: [w + 0.4, 0.06, d + 0.6], at: [0, 2.26, 0], tag: 'fabric', seeThrough: true })
  for (const x of [-0.6, 0.65]) m.group({ at: [x, 0, 0.1], rot: [0, r.range(-0.3, 0.3), 0] }, () => { m.box('planks', [0.55, 0.32, 0.4], { at: [0, 0.16, 0], tint: r.pick(WOOD), tone: 0.8 }) })
}
const scaffold: Draw = (m, r, o) => {
  const w = o.length ?? 2.5, d = 1.05, n = o.count ?? 2, step = 2, R = 0.024, pt = (x: number, y: number, z: number): Vec3 => [x * w / 2, y, z * d / 2]
  for (const x of [-1, 1]) for (const z of [-1, 1]) { pipe(m, pt(x, 0.02, z), pt(x, n * step + 1.05, z), R); m.fine(() => { m.box('metal-rusted', [0.15, 0.012, 0.15], { at: pt(x, 0.008, z), bevel: 0 }); for (let i = 0; i <= n; i++) m.box('metal-rusted', [0.08, 0.09, 0.08], { at: pt(x, i * step + 0.12, z) }) }) }
  for (let i = 0; i <= n; i++) { const y = i * step + 0.12; for (const z of [-1, 1]) { pipe(m, pt(-1, y, z), pt(1, y, z), R); if (i > 0) pipe(m, pt(-1, y + 0.95, z), pt(1, y + 0.95, z), R) } for (const x of [-1, 1]) pipe(m, pt(x, y, -1), pt(x, y, 1), R); if (i < n) pipe(m, pt(i % 2 ? -1 : 1, y, -1), pt(i % 2 ? 1 : -1, y + step, -1), R) }
  for (let i = 1; i <= n; i++) { for (let k = 0; k < 4; k++) if (!(i === n && r.chance(0.2))) plank(m, w + r.range(0.05, 0.3), 0.04, 0.24, [r.range(-0.06, 0.06), i * step + 0.165, -0.38 + k * 0.255], [0, r.range(-0.012, 0.012), 0], r); m.hit({ size: [w, 0.1, d], at: [0, i * step + 0.09, 0], tag: 'wood' }) }
  for (const x of [-1, 1]) for (const z of [-1, 1]) m.hit({ kind: 'cylinder', radius: 0.06, height: n * step, at: pt(x, 0, z), tag: 'metal' })
  // The slanting pipes at the back let nobody through between them, only shots.
  for (let i = 0; i < n; i++) m.hit({ size: [w, 1.7, 0.06], at: [0, i * step + 0.2, -d / 2], tag: 'metal', seeThrough: true })
  if (r.chance(0.6)) { const seed = r.int(1, 99); m.sheet('canvas', 8, 8, (u, v) => [(u - 0.5) * w, step + 0.3 + v * 1.7, d / 2 + 0.05 + noise(u * 2 + seed, v * 2, seed) * 0.12 * (1 - v)], { tint: '#6b7568', both: true }) }
}
const tent: Draw = (m, r, o) => {
  const w = 3.6, L = o.length ?? 4.8, ridge = 2.75, eave = 1.55, tint = o.tint ?? OLIVE, seed = r.int(1, 99), roof = (k: number) => m.sheet('canvas', 14, 8, (u, v) => { const z = (u - 0.5) * L * -k, s = 1 - v, sag = 0.09 * Math.sin(v * Math.PI) * (0.6 + 0.6 * Math.abs(Math.sin(u * Math.PI * 3))); return [k * s * (w / 2 + 0.18), ridge - s * (ridge - eave) - sag + noise(u * 5 + seed, v * 4, seed) * 0.02, z] }, { tint, both: true })
  roof(1); roof(-1)
  for (const k of [1, -1]) m.sheet('canvas', 14, 5, (u, v) => { const z = (u - 0.5) * L * -k; return [k * (w / 2 + 0.05 + (1 - v) * 0.14 + 0.05 * Math.sin(u * 21 + seed) * (1 - v)), v * eave, z] }, { tint, both: true, tone: 0.94, shade: (_u, v) => 0.8 + v * 0.2 })
  for (const e of [1, -1]) for (const k of [1, -1]) { const shut = e < 0; m.sheet('canvas', 6, 8, (u, v) => { const top = eave + (ridge - eave) * (1 - Math.abs(u)), x = k * (shut ? u * w / 2 : w / 2 - (1 - u) * (w / 2) * (0.35 + 0.6 * v ** 3)); return [x, Math.min(v * top, eave + (ridge - eave) * (1 - Math.abs(x) / (w / 2))), e * (L / 2 - 0.02) + 0.05 * Math.sin(u * 14) * (1 - v)] }, { tint, both: true, tone: 0.88 }) }
  for (const z of [-L / 2 + 0.05, 0, L / 2 - 0.05]) pipe(m, [0, 0, z], [0, ridge, z], 0.03, 'planks', WOOD[1])
  m.fine(() => { for (const k of [1, -1]) for (const z of [-L / 2, -L / 6, L / 6, L / 2]) { m.tube('fabric', [[k * (w / 2 + 0.17), eave, z], [k * (w / 2 + 1.05), 0.05, z * 1.08]], 0.007, { seg: 4, tint: '#a29a84' }); m.box('planks', [0.04, 0.26, 0.04], { at: [k * (w / 2 + 1.07), 0.08, z * 1.08], rot: [0, 0, k * 0.4], bevel: 0 }) } })
  for (const k of [1, -1]) m.hit({ size: [0.12, eave, L], at: [k * w / 2, 0, 0], tag: 'fabric' }); m.hit({ size: [w, ridge, 0.1], at: [0, 0, -L / 2], tag: 'fabric' })
  // The poles, and the flaps at both sides of the way in. There is room for a man left and right of the pole.
  for (const z of [-L / 2 + 0.05, 0, L / 2 - 0.05]) m.hit({ kind: 'cylinder', radius: 0.04, height: ridge - 0.1, at: [0, 0, z], tag: 'wood' })
  for (const k of [1, -1]) m.hit({ size: [0.7, eave, 0.08], at: [k * 1.42, 0, L / 2 - 0.02], tag: 'fabric', seeThrough: true })
  // The slopes bear whoever comes down on them, but stop no bullet and no look. Lower down than a man is tall only the walls do.
  for (const k of [1, -1]) for (const [a, b] of [[0, 0.7], [0.7, 1.38]] as const) m.hit({ kind: 'ramp', size: [L, (b - a) * 0.606, b - a], thick: 0.06, at: [k * (a + b) / 2, ridge - b * 0.606 - 0.02, 0], turn: -k * Math.PI / 2, tag: 'fabric', seeThrough: true })
  dust(m, 0, 0, w * 0.75, L * 0.62, { alpha: 0.6, tint: '#83765f', seed })
}
const generator: Draw = (m, r, o) => {
  const tint = o.tint ?? r.pick(['#8a7a45', OLIVE, '#5d6a6a']), w = 2.1, h = 1.25, d = 1.0
  for (const z of [-0.38, 0.38]) m.box('metal-rusted', [w + 0.2, 0.14, 0.12], { at: [0, 0.07, z] })
  m.box('metal-painted', [w, h - 0.14, d], { at: [0, 0.14 + (h - 0.14) / 2, 0], tint, bevel: 0.035 }); m.box('metal-painted', [w + 0.06, 0.05, d + 0.06], { at: [0, h, 0], tint, tone: 0.85 })
  m.fine(() => {
    for (const k of [1, -1]) m.group({ rot: [0, k > 0 ? 0 : Math.PI, 0] }, () => { for (const x of [-0.55, 0.2]) { m.box('metal-painted', [0.62, 0.72, 0.012], { at: [x, 0.7, d / 2 + 0.004], tint, tone: 0.9 }); for (let i = 0; i < 9; i++) m.box('metal-painted', [0.5, 0.045, 0.02], { at: [x, 0.42 + i * 0.066, d / 2 + 0.016], rot: [0.6, 0, 0], tint, tone: 0.55, bevel: 0 }) } })
    m.box('metal-painted', [0.36, 0.44, 0.03], { at: [0.78, 0.82, d / 2 + 0.01], tint: '#33322f' }); for (let i = 0; i < 4; i++) m.lathe('metal-bare', [[0, 0], [0.022, 0], [0.022, 0.02], [0, 0.02]], { at: [0.68 + (i % 2) * 0.15, 0.9 - Math.floor(i / 2) * 0.14, d / 2 + 0.025], rot: [Math.PI / 2, 0, 0], seg: 8 })
    m.tube('rubber', [[0.8, 0.55, d / 2 + 0.02], [0.95, 0.3, d / 2 + 0.2], [1.3, 0.02, d / 2 + 0.5], [2.1, 0.02, d / 2 + 0.7], [3.1, 0.02, d / 2 + 0.3]], 0.018, { seg: 5 })
  })
  m.tube('metal-rusted', [[-0.75, h, 0], [-0.75, h + 0.36, 0], [-0.82, h + 0.44, 0]], 0.045, { seg: 9 }); m.hit({ size: [w, h, d], tag: 'metal' }); dust(m, 0, 0, 1.4, 0.95, { alpha: 0.55, tint: '#5a5046', seed: r.int(1, 99) })
}
/** What people pile up in a hurry: doors, boards, tyres, a pallet, and bags to hold it down. */
const barricade: Draw = (m, r, o) => {
  const L = o.length ?? 3.2
  for (let x = -L / 2 + 0.6; x < L / 2 - 0.2; x += 1.15) m.group({ at: [x, 0, r.range(-0.12, 0.12)], rot: [0, r.range(-0.18, 0.18), 0] }, () => {
    const k = r.int(0, 3)
    if (k === 0) { m.group({ at: [0, 0.62, 0], rot: [-1.32, 0, r.range(-0.05, 0.05)] }, () => pallet(m, r, {})) } else if (k === 1) tyres(m, r, { count: 5 }); else if (k === 2) { m.group({ rot: [-0.22, 0, r.range(1.45, 1.6)], at: [0.95, 0.05, 0.1] }, () => { m.box('wood-painted', [1, 2, 0.045], { at: [0.5, 1, 0], tint: r.pick(['#7f8a8c', '#7a6350', '#8b8573']) }); for (const y of [0.5, 1.4]) for (const z of [1, -1]) m.box('wood-painted', [0.62, 0.6, 0.012], { at: [0.5, y, z * 0.024], tint: '#7b7468', tone: 0.8 }) }) } else crate(m, r, { count: 1, height: 0.85, length: 1.1 })
  })
  for (let i = 0; i < Math.round(L * 1.6); i++) plank(m, r.range(1.2, 2.3), 0.028, r.range(0.09, 0.16), [r.range(-L / 2 + 0.5, L / 2 - 0.5), r.range(0.35, 1.05), r.range(-0.15, 0.32)], [r.range(1.2, 1.7), r.range(-0.5, 0.5), r.range(-0.6, 0.6)], r)
  for (let i = 0; i < Math.round(L * 2); i++) sandbag(m, [r.range(-L / 2, L / 2), 0.08, r.range(0.3, 0.6)], [0, r.range(-0.4, 0.4), 0], r)
  m.hit({ size: [L, 1.08, 0.7], tag: 'wood' }); crumbs(m, 14, (q) => [q.range(-L / 2, L / 2), 0.01, q.range(-0.9, 1)], { wood: 0.3 }); dust(m, 0, 0, L * 0.6, 1.1, { alpha: 0.7, seed: r.int(1, 99) })
}
const cone: Draw = (m, r) => { const down = r.chance(0.3); m.group({ rot: down ? [1.35, r.range(0, 6), 0] : [0, 0, 0], at: [0, down ? 0.14 : 0, 0] }, () => { m.box('rubber', [0.38, 0.03, 0.38], { at: [0, 0.015, 0], tint: '#5a3a2c' }); m.lathe('plastic', [[0.14, 0.03], [0.095, 0.27]], { tint: '#96492c', seg: 14 }); m.lathe('plastic', [[0.095, 0.27], [0.07, 0.4]], { tint: '#a39e93', seg: 14 }); m.lathe('plastic', [[0.07, 0.4], [0.03, 0.64], [0.02, 0.65]], { tint: '#96492c', seg: 14 }) }) }
const bin: Draw = (m, r, o) => { m.group({ rot: [r.range(-0.03, 0.03), 0, r.range(-0.03, 0.03)] }, () => { m.lathe('metal-painted', [[0, 0.02], [0.2, 0.02], [0.23, 0.78], [0.245, 0.8], [0.245, 0.83], [0.215, 0.83], [0.19, 0.3], [0, 0.3]], { tint: o.tint ?? '#55605c', seg: 16 }); m.fine(() => { for (let i = 0; i < 6; i++) m.lump('plastic', [0.17, 0.13, 0.15], i + 1, { at: [r.range(-0.09, 0.09), 0.72 + r.range(0, 0.1), r.range(-0.09, 0.09)], tint: r.pick(['#8b8778', '#474641', '#6d5b45']) }) }) }); m.hit({ kind: 'cylinder', radius: 0.24, height: 0.83, tag: 'metal' }) }
const bricks: Draw = (m, r, o) => { const n = o.count ?? 5; for (let y = 0; y < n; y++) for (let x = 0; x < 4; x++) for (let z = 0; z < 3; z++) if (!(y === n - 1 && r.chance(0.45))) m.box('concrete', [0.225, 0.065, 0.105], { at: y % 2 ? [-0.18 + z * 0.13, 0.034 + y * 0.067, -0.35 + x * 0.235] : [-0.345 + x * 0.235, 0.034 + y * 0.067, -0.13 + z * 0.125], rot: [0, (y % 2 ? Math.PI / 2 : 0) + r.range(-0.05, 0.05), 0], tint: r.pick(['#80675a', '#6f574c', '#8b7365']), tone: r.range(0.8, 1.05), bevel: 0.005 }); for (let i = 0; i < 9; i++) brick(m, [r.range(-0.9, 0.9), 0.035, r.range(0.35, 0.9)], [0, r.range(0, 3), 0], r); m.hit({ size: [0.95, n * 0.067, 0.6], tag: 'concrete' }); dust(m, 0, 0.2, 1, 0.9, { alpha: 0.6, seed: r.int(1, 99) }) }
const rubble: Draw = (m, r, o) => { const [rx, rz] = o.area ?? [2.2, 1.8]; heap(m, { rx, rz, height: o.height ?? 1, seed: r.int(1, 999), bricks: r.range(0.25, 0.7), tint: o.tint }) }

// ---- Litter -----------------------------------------------------------------

const paper: Draw = (m, r, o) => { const [a, b] = o.area ?? [2.2, 2.2]; m.fine(() => { for (let i = 0; i < (o.count ?? 22); i++) { const w = r.pick([0.21, 0.21, 0.3, 0.14]), h = w * 1.4, k = r.range(0.01, 0.07), s = r.int(1, 99); m.sheet('fabric', 3, 3, (u, v) => [(u - 0.5) * w, 0.012 + k * Math.abs(Math.sin(u * 2.4 + v * 2 + s)), (0.5 - v) * h], { at: [r.range(-a, a), 0, r.range(-b, b)], rot: [0, r.range(0, 6), 0], tint: r.pick(['#8f8a7c', '#7d776a', '#989283', '#766b59']), tone: r.range(0.6, 0.95) }) } }) }
const glass: Draw = (m, r, o) => { const [a, b] = o.area ?? [1.3, 0.8]; m.fine(() => { for (let i = 0; i < (o.count ?? 40); i++) { const s = r.range(0.02, 0.1), t = r.range(0, TAU), x = r.range(-a, a), z = r.range(-b, b), p = (k: number, q: number): Vec3 => [x + Math.cos(t + k) * s * q, 0.012 + r.range(0, 0.012), z + Math.sin(t + k) * s * q], c = [p(0, 1), p(-2, r.range(0.5, 1)), p(-4, r.range(0.4, 1))] as const; m.mesh('glass-dirty', [...c[0], ...c[1], ...c[2]], [0, 1, 0, 0, 1, 0, 0, 1, 0], [0, 1, 2], { tone: 1.6 }) } }) }
const litter: Draw = (m, r, o) => {
  const [a, b] = o.area ?? [3, 3], k = a * b
  crumbs(m, Math.round(clamp(k * 3.2, 6, 90)), (q) => [q.range(-a, a), 0.005, q.range(-b, b)], { bricks: 0.2, size: [0.02, 0.14], wood: 0.07 }); paper(m, r, { area: [a, b], count: Math.round(clamp(k * 0.45, 2, 14)) }); glass(m, r, { area: [a * 0.6, b * 0.6], count: Math.round(clamp(k * 1.6, 5, 40)) })
  for (let i = 0; i < Math.round(clamp(k * 0.16, 1, 7)); i++) dust(m, r.range(-a, a) * 0.8, r.range(-b, b) * 0.8, r.range(0.6, 1.6), r.range(0.5, 1.3), { alpha: r.range(0.35, 0.75), seed: r.int(1, 999), turn: r.range(0, 3) })
  m.fine(() => { for (let i = 0; i < Math.round(clamp(k * 0.35, 1, 9)); i++) { const x = r.range(-a, a), z = r.range(-b, b); if (r.chance(0.5)) m.lathe('metal-bare', [[0, 0], [0.032, 0], [0.032, 0.115], [0, 0.115]], { at: [x, 0.033, z], rot: [Math.PI / 2, r.range(0, 6), 0], seg: 8, tint: r.pick(['#8b8780', '#7d3f33', '#5c6a72']) }); else m.group({ at: [x, 0, z], rot: [0, r.range(0, 6), 0] }, () => m.sheet('fabric', 3, 2, (u, v) => { const q = r.range(-0.012, 0.012); return [(u - 0.5) * 0.52, 0.016 + Math.abs(u - 0.33) * 0.05 + q, (0.5 - v) * 0.36] }, { both: true, tint: r.pick(['#6b5f4e', '#5f5546', '#746754']) })) } })
}

export const PROPS = { sandbags, barrier, slab, cube, basket, hedgehog, fence, razor, crate, pallet, spool, drum, tyres, container, dumpster, tarp, bench, stall, scaffold, tent, generator, barricade, cone, bin, bricks, rubble, paper, glass, litter, ammo, supply } satisfies Record<string, Draw>
export type PropKind = keyof typeof PROPS
export const realProps = Object.keys(PROPS) as PropKind[]

/** Draws a prop into a Mason, for building your own places out of them. */
export function draw(m: Mason, kind: PropKind, at: Vec3, turn = 0, o: PropOptions = {}) {
  const f = PROPS[kind]
  if (!f) throw new Error(`prop('${String(kind)}'): there is no such prop. Known: ${realProps.join(', ')}`)
  const seed = o.seed ?? 1 + Math.abs(Math.round(at[0] * 131 + at[2] * 57))
  m.group({ at, rot: [0, turn, 0], scale: o.scale }, () => (f as Draw)(m, new Rng(seed * 271 + 11), o))
  return m
}
/** One thing to hide behind or to look at: prop(ctx, 'sandbags', [2, 0, 5], { turn: 1.2, length: 4 }). */
export function prop(ctx: Ctx, kind: PropKind, at: Vec3 = [0, 0, 0], o: PropOptions = {}): Prop {
  const seed = o.seed ?? 1 + Math.abs(Math.round(at[0] * 131 + at[2] * 57)), m = new Mason(seed)
  draw(m, kind, [0, 0, 0], 0, { ...o, seed, scale: 1 })
  return yard(ctx).place(kind, m, { ...o, at })
}
