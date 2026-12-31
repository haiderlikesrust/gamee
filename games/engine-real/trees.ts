import * as THREE from 'three'
import { cutaway, whenOpen } from '../engine/cutaway'
import { clamp, lerp, noise, Rng, smooth, TAU, toColor, type ColorLike, type Vec3 } from '../engine/math'
import { loadTexture, shared } from '../engine/materials'
import { hint, plain } from '../engine/plain'
import type { Collider } from '../engine/physics'
import { Sculpt } from '../engine/sculpt'
import type { Ctx } from '../engine/types'
import { share } from './light'
import { extras, sunMap, type CascadeShadow, type SunMap } from './shadows'
import { surface } from './surface'
import { Hook, type LandLook, type Terrain, type XZ } from './terrain'

// Trees: trunk and branches are real geometry, leaves are photographed sprays on
// small bent cards. Far away a tree becomes a picture of itself, taken from eight
// sides when the game starts, with its own normals, so light and fog still fit.

export type TreeKind = 'oak' | 'pine' | 'timber' | 'birch' | 'palm' | 'cypress' | 'dead' | 'bush' | 'hedge' | /** A pine of the coast that the wind has bent over. It leans to its own +X. */ 'windpine'
export const TREES: readonly TreeKind[] = ['oak', 'pine', 'timber', 'birch', 'palm', 'cypress', 'dead', 'bush', 'hedge']
/** Metres of a grown tree and of its trunk. */
export const TREE_SIZE: Record<TreeKind, { height: number; trunk: number; spread: number }> = {
  oak: { height: 10.5, trunk: 0.34, spread: 5 }, pine: { height: 14.5, trunk: 0.21, spread: 3 }, /** A pine in a wood: no branches below three metres, so people see and fight under it. */ timber: { height: 14.5, trunk: 0.21, spread: 3 }, birch: { height: 11.5, trunk: 0.13, spread: 2.7 }, palm: { height: 9.5, trunk: 0.17, spread: 3.4 },
  cypress: { height: 9, trunk: 0.14, spread: 0.9 }, dead: { height: 8, trunk: 0.24, spread: 3 }, bush: { height: 1.7, trunk: 0, spread: 1.3 }, hedge: { height: 1.45, trunk: 0, spread: 1 }, windpine: { height: 6.4, trunk: 0.2, spread: 3 },
}
export interface TreeOptions { seed?: number; /** 1 is a grown tree. */ size?: number; /** Colour the leaves lean to. */ tint?: ColorLike }
export interface Plant { kind: TreeKind; x: number; z: number; /** Default: the ground there. */ y?: number; turn?: number; size?: number; tint?: ColorLike }
/** For a deep wood that somebody looks into from near and through a glass. Without any of it a wood is drawn as always. DEEP_WOOD has settings that were tried. */
export interface WoodsView {
  /** What is drawn follows the glass: only trees in the view of this moment, not in the widest one so far. For a scope, behind which there are few. */ inView?: boolean
  /** Metres where the finest and the middle version end, for quality 0, 1 and 2, or worked out from the quality and the height of the view in degrees. Default: [8, 32], [14, 55], [24, 68]. */ ranges?: readonly (readonly [near: number, middle: number])[] | ((quality: 0 | 1 | 2, angle: number) => readonly [near: number, middle: number])
  /** Metres that a shadow may reach from beside the picture into it, or worked out from the height of the view in degrees. Default: as far as it goes. */ shadowReach?: number | ((angle: number) => number)
  /** No black dots on leaves, see share(). true is 0.45. */ share?: boolean | number
  /** Where the models end, no tree throws a shadow any more and the wood turns pale. true works the shade of all crowns out once and lays it on everything beyond. Or give a table that was made before, see crowns(). One wood of a level may have it. */ shade?: boolean | SunMap
}
export interface ForestOptions extends WoodsView {
  terrain?: Terrain
  /** Kinds and how common each is. Default: what grows in the look of the terrain, else { oak: 3, birch: 2, pine: 2, bush: 3 }. */ kinds?: Partial<Record<TreeKind, number>>
  /** How many plants. Default 4500 on a terrain (600 in a desert), 260 elsewhere. */ count?: number
  /** Middle and half side of the area. Default: the whole terrain, or 60 m around the origin. */ at?: XZ; radius?: number
  /** 0 spreads them evenly, 1 gathers them in woods with meadows between. Default 0.75. */ clumps?: number
  /** Nothing grows where this returns true. */ avoid?: (x: number, z: number) => boolean
  /** Metres kept clear beside roads. Default 4. */ road?: number
  seed?: number; size?: number; /** Trunks stop people, cars and bullets. Default true. */ solid?: boolean
  /** Snow on the branches, 0 to 1. Default 1 on winter land. */ snow?: number
  /** For kilometres of plants that somebody drives past, see plant(). Default false. */ wide?: boolean
  /** Twigs, low logs and stumps under the trees, pebbles, driftwood on a beach. Only a picture near the camera: one walks through them. avoid: where none lie, for example in houses. */ litter?: boolean | { avoid?: (x: number, z: number) => boolean }
}

type P3 = [number, number, number]
const Q = new THREE.Quaternion(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), COL = new THREE.Color()

// ---- Growing ----------------------------------------------------------------

/** Height of the land, or of the street and floors where there is no land. */
const floorAt = (ctx: Ctx, x: number, z: number) => { const y = ctx.physics.fieldAt(x, z); return Number.isFinite(y) ? y : ctx.physics.groundAt(x, z) }

/** Collects bark tubes and leaf cards. */
class Growth {
  readonly bark = { pos: [] as number[], nor: [] as number[], uv: [] as number[], sway: [] as number[], idx: [] as number[] }
  readonly leaf = { pos: [] as number[], nor: [] as number[], uv: [] as number[], sway: [] as number[], idx: [] as number[] }
  /** Shape of the crown. The same for every level of detail. */ readonly lumps: number
  constructor(readonly rng: Rng, readonly fine: boolean, readonly height: number, readonly middle: Vec3, /** A slim crown round its trunk: every spray is lit as what stands on that side of it, not as the top or the belly of a ball. */ readonly slim = false) { this.lumps = Math.floor(rng.next() * 900) }
  /** light: how much of it reaches the bark at a height, 1 in the open. */
  tube(path: readonly P3[], radii: readonly number[], seg: number, tile = 0.4, light?: (y: number) => number) {
    const b = this.bark, n = path.length, base = b.pos.length / 3, s = this.fine ? seg : Math.max(3, Math.round(seg * 0.5)), turns = Math.max(1, Math.round((TAU * radii[0]!) / tile)); let along = 0
    let side = new THREE.Vector3(1, 0, 0)
    for (let i = 0; i < n; i++) {
      const p = path[i]!, q = path[Math.min(n - 1, i + 1)]!, o = path[Math.max(0, i - 1)]!
      A.set(q[0] - o[0], q[1] - o[1], q[2] - o[2]).normalize(); B.crossVectors(A, side); if (B.lengthSq() < 1e-4) B.crossVectors(A, UP); B.normalize(); side = C.crossVectors(B, A).normalize().clone()
      if (i) along += Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2])
      for (let k = 0; k <= s; k++) { const a = (k / s) * TAU, cx = Math.cos(a), cy = Math.sin(a), nx = side.x * cx + B.x * cy, ny = side.y * cx + B.y * cy, nz = side.z * cx + B.z * cy, r = radii[i]!; b.pos.push(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r); b.nor.push(nx, ny, nz); b.uv.push((k / s) * turns, along / (tile * 4)); b.sway.push(clamp(p[1] / this.height), 0, 0, light ? light(p[1]) : 1) }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < s; k++) { const o = base + i * (s + 1) + k; b.idx.push(o, o + 1, o + s + 1, o + 1, o + s + 2, o + s + 1) }
  }
  /** One spray of leaves: from its stem at p along dir, facing face. */
  card(p: Vec3, dir: THREE.Vector3, face: THREE.Vector3, w: number, h: number, cell: readonly [number, number, number, number], o: { bend?: number; rows?: number; shade?: number; flutter?: number; round?: number; vee?: number; /** Middle of the clump the spray belongs to. */ heart?: Vec3 } = {}) {
    const l = this.leaf, rows = this.fine ? o.rows ?? 2 : Math.max(1, Math.ceil((o.rows ?? 1) / 2)), base = l.pos.length / 3, phase = this.rng.next(), d = dir.clone().normalize(), s = new THREE.Vector3().crossVectors(face, d).normalize(), n = new THREE.Vector3().crossVectors(d, s).normalize(), at = new THREE.Vector3(p[0], p[1], p[2]), m = this.middle, bend = o.bend ?? 0.25, cols = o.vee && this.fine ? [-0.5, 0, 0.5] : [-0.5, 0.5]
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      for (const c of cols) {
        const x = at.x + s.x * c * w + n.x * (o.vee ?? 0) * Math.abs(c) * w, y = at.y + s.y * c * w + n.y * (o.vee ?? 0) * Math.abs(c) * w, z = at.z + s.z * c * w + n.z * (o.vee ?? 0) * Math.abs(c) * w; l.pos.push(x, y, z)
        // Leaves are lit as one round mass, with a little of each card's own direction.
        if (this.slim) A.set(x, Math.hypot(x, z) * 0.45 + 0.3, z).normalize(); else A.set(x - m[0], (y - m[1]) * 0.8 + 0.15, z - m[2]).normalize(); if (o.heart) A.multiplyScalar(0.6).add(B.set(x - o.heart[0], y - o.heart[1] + 0.2, z - o.heart[2]).normalize()).normalize()
        A.lerp(n, 1 - (o.round ?? 0.72)).normalize(); if (A.lengthSq() < 0.1) A.copy(UP)
        l.nor.push(A.x, A.y, A.z); l.uv.push(cell[0] + (c + 0.5) * cell[2], cell[1] + t * cell[3]); l.sway.push(clamp(y / this.height), phase, (o.flutter ?? 1) * (0.25 + t), o.shade ?? 1)
      }
      at.addScaledVector(d, h / rows); Q.setFromAxisAngle(s, bend / rows); d.applyQuaternion(Q); n.applyQuaternion(Q)
    }
    const W = cols.length; for (let j = 0; j < rows; j++) for (let c = 0; c < W - 1; c++) { const k = base + j * W + c; l.idx.push(k, k + 1, k + W, k + 1, k + W + 1, k + W) }
  }
  geometry(q: Growth['bark']) {
    if (!q.idx.length) return null
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(q.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2)); g.setAttribute('aSway', new THREE.Float32BufferAttribute(q.sway, 4)); g.setIndex(q.idx); g.computeBoundingSphere()
    return g
  }
}
type Cell = readonly [number, number, number, number]
const I = 0.012, TL: Cell = [I, 0.5 + I, 0.5 - 2 * I, 0.5 - 2 * I], TR: Cell = [0.5 + I, 0.5 + I, 0.5 - 2 * I, 0.5 - 2 * I], BL: Cell = [I, I, 0.5 - 2 * I, 0.5 - 2 * I], BR: Cell = [0.5 + I, I, 0.5 - 2 * I, 0.5 - 2 * I], TWIGS = [TL, TR, BL, BR]
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const curve = (a: P3, b: P3, lift: number, n: number, rng: Rng, wob: number): P3[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, w = Math.sin(t * Math.PI) * wob; return [lerp(a[0], b[0], t) + rng.range(-w, w), lerp(a[1], b[1], t) + Math.sin(t * Math.PI) * lift + rng.range(-w, w) * 0.5, lerp(a[2], b[2], t) + rng.range(-w, w)] })
const taper = (a: number, b: number, n: number, k = 1) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, (i / n) ** k))

interface Kind { bark: 'oak' | 'pine' | 'birch' | 'palm'; atlas: 'broadleaf' | 'linden' | 'conifer'; grow: (g: Growth, r: Rng) => void; variants: number; middle: Vec3; glow: number; slim?: boolean; /** Light of the sky that comes through between the needles, 1 is what leaves get. */ sky?: number; /** Cards seen from the side fade away. near: only those of the finest version, the big sprays of the simple one would leave holes. */ edge?: boolean | 'near'; /** How much of the sun a spray gives back. Needles stand in each other's shade, a flat card of them would shine like paper. */ sun?: number; /** Colour of the leaves against the photo. */ tone: string; soft?: number; /** How solid the picture must be to show. Bare twigs need little, or they break into dots. */ cut?: number; /** How much smaller pictures are filled up. Needles need little, or a spray becomes a flake of paper. */ fill?: number }
/** Broad crowns: every limb ends in a clump, a loose dome of sprays. Between the clumps one sees deeper leaves, limbs and sky. */
function broad(g: Growth, r: Rng, o: { split: number; crown: Vec3; radius: Vec3; trunk: number; /** Clumps on the outside, their size, and sprays on each. */ clumps: number; clump: number; per: number; card: number; droop?: number; lean?: number }) {
  const { crown, radius, trunk, split } = o, lean = o.lean ?? 0.3, mid: P3 = [r.range(-lean, lean), crown[1] + radius[1] * 0.25, r.range(-lean, lean)], path = curve([0, -0.35, 0], mid, 0, 7, r, trunk * 0.5), rad = path.map((p, i) => trunk * (i === 0 ? 1.7 : 1) * (1 - 0.8 * smooth((p[1] - split * 0.6) / (mid[1] - split * 0.6))))
  // Roots widen the foot of the trunk.
  path.splice(1, 0, [path[0]![0], 0.18, path[0]![2]]); rad.splice(1, 0, trunk * 1.18); g.tube(path, rad, 11, 0.55)
  const on = (y: number): P3 => { for (let i = 1; i < path.length; i++) if (path[i]![1] >= y) { const a = path[i - 1]!, b = path[i]!, t = (y - a[1]) / (b[1] - a[1] || 1); return [lerp(a[0], b[0], t), y, lerp(a[2], b[2], t)] } return path[path.length - 1]! }
  const inner = Math.round(o.clumps * 0.3), per = g.fine ? o.per : Math.round(o.per * 0.62), size = o.card * (g.fine ? 1 : 1.2), down = o.droop ?? 0, limbs: P3[][] = []
  for (let i = 0; i < o.clumps + inner; i++) {
    const core = i >= o.clumps, t = core ? (i - o.clumps + 0.5) / inner : (i + 0.5) / o.clumps, y = lerp(0.97, core ? -0.5 : -0.72, t), a = i * 2.39996 + r.range(-0.35, 0.35), q = Math.sqrt(1 - y * y), k = core ? r.range(0.3, 0.45) : r.range(0.68, 0.92) * (0.86 + 0.28 * noise(Math.cos(a) * q * 1.7 + 5, y * 1.7 + Math.sin(a) * q * 1.7, g.lumps)), R = o.clump * r.range(0.72, 1.25) * (core ? 0.9 : 1)
    const heart: P3 = [crown[0] + Math.cos(a) * q * radius[0] * k, crown[1] + y * radius[1] * k, crown[2] + Math.sin(a) * q * radius[2] * k], from = on(clamp(lerp(split, mid[1] * 0.96, smooth((y + 0.75) / 1.5)), split, heart[1] - 0.1))
    // One in three grows out of the trunk, the others fork from the limb that comes closest.
    let fork: P3 | null = null, best = Infinity; if (i % 3) for (const l of limbs) for (const p of [l[2]!, l[3]!]) { const d = Math.hypot(p[0] - heart[0], (p[1] - heart[1]) * 1.6, p[2] - heart[2]); if (p[1] < heart[1] + 0.2 && d < best) { best = d; fork = p } }
    const limb = curve(fork ?? from, heart, 0.3, 5, r, 0.16), w = taper(trunk * (fork ? 0.17 : lerp(0.46, 0.24, (y + 1) / 2)), trunk * 0.06, 5)
    if (fork) w[0]! *= 0.7; else { w[0]! *= 0.4; limbs.push(limb) } if (g.fine || !core) g.tube(limb, w, fork ? 5 : 7, 0.4)
    for (let c = 0; c < per; c++) {
      // A dome, flat like a layered bough and open below.
      const v = 1 - (1.55 * (c + r.next())) / per, b = c * 2.39996 + r.range(-0.4, 0.4), h = Math.sqrt(Math.max(0, 1 - v * v)), e = r.range(0.5, 1.02), out = v3(Math.cos(b) * h, v, Math.sin(b) * h), p: P3 = [heart[0] + out.x * R * e, heart[1] + out.y * R * 0.62 * e, heart[2] + out.z * R * e]
      const deep = Math.hypot((p[0] - crown[0]) / radius[0], (p[1] - crown[1]) / radius[1], (p[2] - crown[2]) / radius[2]), shade = clamp(lerp(0.34, 1, smooth((deep - 0.25) / 0.75)) * lerp(0.6, 1.02, smooth((v + 0.6) / 1.3)) * lerp(0.75, 1, e))
      if (g.fine && c % 3 === 0) g.tube(curve(limb[2 + (c % 4)]!, p, 0.1, 3, r, 0.07), taper(trunk * 0.045, 0.006, 3), 3, 0.3)
      const tip = c % 3 === 1, dir = out.clone().multiplyScalar(1.15).add(v3(r.range(-0.7, 0.7), r.range(-0.45, 0.6) - down, r.range(-0.7, 0.7))).normalize(), face = v3(r.range(-0.6, 0.6), r.range(0.35, 1.1), r.range(-0.6, 0.6)).addScaledVector(out, 0.35), l = size * r.range(0.78, 1.22) * (tip ? 0.8 : 1)
      g.card([p[0] - dir.x * l * 0.35, p[1] - dir.y * l * 0.35, p[2] - dir.z * l * 0.35], dir, face, l, l, TWIGS[(c + i) % 4]!, { heart, shade: shade * r.range(0.86, 1.1), bend: r.range(0.05, 0.45), round: 0.86 })
    }
  }
}
/** low: metres at which the branches begin. */
const pine = (low: number): Kind => ({ bark: 'pine', atlas: 'conifer', variants: 2, middle: [0, 5, 0], glow: 0.42, slim: true, sky: 3.4, sun: 0.52, edge: 'near', fill: 0.08, tone: '#98a980', grow(g, r) {
  const H = 14.5, path = curve([0, -0.3, 0], [r.range(-0.2, 0.2), H, r.range(-0.2, 0.2)], 0, 8, r, 0.05); g.tube(path, taper(0.24, 0.02, 8, 0.9), 9, 0.5, (y) => lerp(1, 0.3, smooth((y - low - 0.2) / 1.1)))
  const whorls = g.fine ? 28 : 20
  for (let i = 0; i < whorls; i++) {
    const t = (i + r.next() * 0.5) / whorls, y = lerp(low, H - 0.35, t), len = (2.9 * (1 - t) ** 0.72 + 0.28) * r.range(0.82, 1.1), n = Math.round(lerp(g.fine ? 7 : 5, 4, t)), a0 = r.next() * TAU
    // Round the trunk hang the oldest twigs, in deep shade. Without them one would see the bare trunk through the whole crown.
    if (g.fine && i && t < 0.86) for (let k = 0; k < 4; k++) { const a = a0 + (k + 0.5 + (i % 2) * 0.5) * 1.5708, out = v3(Math.cos(a), 0, Math.sin(a)), d = lerp(0.34, 0.16, t); g.card([out.x * d, y + 0.35, out.z * d], v3(out.x * 0.3 - out.z * (k % 2 ? 0.35 : -0.35), -1, out.z * 0.3 + out.x * (k % 2 ? 0.35 : -0.35)), out, lerp(1, 0.6, t), lerp(1.15, 0.75, t), k % 2 ? TR : TL, { rows: 1, bend: 0.1, shade: 0.5, round: 0.8, flutter: 0.4 }) }
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * TAU + r.range(-0.2, 0.2), slope = lerp(-0.34, 0.75, t ** 1.6) + r.range(-0.1, 0.1), dir = v3(Math.cos(a), slope, Math.sin(a)).normalize(), l = len * r.range(0.8, 1.1), dead = i < 2 && r.chance(0.4)
      if (g.fine) { const far = dead ? 0.3 : 0.55; g.tube([[0, y, 0], [dir.x * l * far, y + dir.y * l * far, dir.z * l * far]], [0.03 * (1.2 - t), 0.008], 4, 0.3, () => (dead ? 0.7 : 0.4)) }
      if (dead) continue
      const side = v3(-dir.z, 0, dir.x).normalize(), on = (s: number): P3 => [dir.x * l * s, y + dir.y * l * s - 0.1 * l * s * s, dir.z * l * s], light = lerp(0.72, 1, t) * r.range(0.85, 1.1)
      if (!g.fine) {
        g.card(on(0.14), dir, v3(0, 1, 0).applyAxisAngle(dir, k % 2 ? 0.6 : -0.6), l * 0.95, l * 0.95, k % 3 ? TL : TR, { bend: 0.28 - t * 0.4, shade: light, round: 0.72, flutter: 0.5 })
        continue
      }
      // Up close every twig is a spray of its own: some lie flat to the left and right, some hang down, one is the tip. The first one hangs dark before the trunk.
      const twigs = Math.max(3, Math.round(l / 0.13))
      for (let q = 0; q <= twigs; q++) {
        const s0 = q === twigs ? 0.72 : lerp(0.14, 0.92, (q + r.next() * 0.7) / twigs), hand = q % 2 ? 1 : -1, tip = q === twigs, core = q === 0, hang = !tip && (core || q % 4 > 1), s = core ? 0.09 : s0, w = lerp(0.98, 0.6, s) * lerp(1, 0.66, t) * r.range(0.78, 1.18) * (core ? 1.2 : 1)
        const to = tip ? dir.clone() : hang ? v3(dir.x * 0.35 + side.x * hand * 0.3, -0.95, dir.z * 0.35 + side.z * hand * 0.3) : dir.clone().multiplyScalar(0.8).addScaledVector(side, hand * r.range(0.75, 1.1)).add(v3(0, r.range(-0.3, 0.05), 0))
        const face = hang ? side.clone().multiplyScalar(hand).add(v3(r.range(-0.7, 0.7), 0.25, r.range(-0.7, 0.7))) : v3(r.range(-0.45, 0.45), 1, r.range(-0.45, 0.45)).addScaledVector(dir, 0.3)
        g.card(on(s), to, face, w * 0.62, w * (hang ? 0.95 : 1.15), q % 3 === 1 ? TR : TL, { rows: 1, bend: 0.1, shade: light * lerp(0.5, 1.06, s) * (hang ? 0.78 : 1) * r.range(0.88, 1.1), round: 0.8, flutter: 0.6 })
      }
    }
  }
  // What is left of the branches that got no light.
  if (low > 3 && g.fine) for (let k = 0; k < 9; k++) { const a = k * 2.4, y = lerp(1.9, low, (k + 0.5) / 9), l = r.range(0.25, 0.8); g.tube([[0, y, 0], [Math.cos(a) * l, y - l * 0.12, Math.sin(a) * l]], [0.02, 0.005], 3, 0.3) }
  for (let k = 0; k < 4; k++) g.card([0, H - 0.9, 0], v3(0.05, 1, 0.02), v3(Math.cos(k * 1.57), 0, Math.sin(k * 1.57)), 0.55, 1.15, TL, { bend: 0, flutter: 0.4 })
} })
const KINDS: Record<TreeKind, Kind> = {
  pine: pine(1.7), timber: pine(4.7),
  oak: { bark: 'oak', atlas: 'linden', variants: 2, middle: [0, 6, 0], glow: 0.8, edge: true, tone: '#a4ad90', grow: (g, r) => broad(g, r, { split: 2.1, crown: [0, 6.3, 0], radius: [5, 3.7, 5], trunk: 0.34, clumps: 27, clump: 1.62, per: 44, card: 1.05, lean: 0.5 }) },
  birch: { bark: 'birch', atlas: 'linden', variants: 2, middle: [0, 6.6, 0], glow: 0.95, edge: true, tone: '#b2b896', grow: (g, r) => broad(g, r, { split: 2.6, crown: [0, 7, 0], radius: [2.3, 4.4, 2.3], trunk: 0.13, clumps: 24, clump: 0.98, per: 30, card: 0.8, droop: 0.75, lean: 0.35 }) },
  cypress: { bark: 'pine', atlas: 'conifer', variants: 1, middle: [0, 3.6, 0], glow: 0.14, tone: '#9da08c', grow(g, r) {
    const H = 9; g.tube([[0, -0.2, 0], [0, 0.6, 0], [0, H * 0.9, 0]], [0.17, 0.13, 0.02], 7, 0.4)
    const n = g.fine ? 210 : 74
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, y = lerp(0.25, H - 1.1, t), a = i * 2.39996, q = 0.74 * Math.sin(Math.min(1, t * 3.4 + 0.3) * 1.57) * (1 - smooth((t - 0.45) / 0.62) * 0.9) * (0.9 + 0.2 * noise(a, y * 1.3, 4)), out = v3(Math.cos(a), 0, Math.sin(a)), k = g.fine ? 1 : 1.6; g.card([out.x * q * 0.62, y, out.z * q * 0.62], v3(out.x * 0.26, 1, out.z * 0.26), out.clone().add(v3(r.range(-0.7, 0.7), 0.1, r.range(-0.7, 0.7))), 0.62 * k * r.range(0.8, 1.2), 1.25 * Math.sqrt(k) * r.range(0.8, 1.1), TR, { bend: -0.2, shade: r.range(0.62, 1.05), flutter: 0.35, round: 0.8 }) }
  } },
  palm: { bark: 'palm', atlas: 'conifer', variants: 2, middle: [0, 6.6, 0], glow: 0.4, tone: '#c4c0a6', grow(g, r) {
    const H = 7.6, lx = r.range(-1, 1), lz = r.range(-1, 1), path: P3[] = Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [lx * t * t, lerp(-0.25, H, t), lz * t * t] }); g.tube(path, path.map((_, i) => (i === 0 ? 0.3 : i === 1 ? 0.2 : lerp(0.17, 0.125, i / 8))), 10, 0.5)
    const top = path[8]!, n = g.fine ? 30 : 18
    for (let i = 0; i < n; i++) { const t = i / n, a = i * 2.39996, e = lerp(1.35, -0.75, t ** 0.85), dir = v3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), l = r.range(2.8, 3.5) * (t > 0.85 ? 0.8 : 1), side = v3(-Math.sin(a), 0, Math.cos(a)), face = new THREE.Vector3().crossVectors(dir, side).multiplyScalar(-1); g.card([top[0] + dir.x * 0.06, top[1] + dir.y * 0.06, top[2] + dir.z * 0.06], dir, face.y < 0 && e < 1.3 ? face.negate() : face, l * 0.42, l, BL, { rows: 7, bend: lerp(1.5, 0.9, t) * r.range(0.8, 1.25), vee: -0.34, shade: t > 0.85 ? 0.5 : lerp(1, 0.72, t), round: 0.35, flutter: 0.8 }) }
  } },
  dead: { bark: 'oak', atlas: 'conifer', variants: 2, middle: [0, 5, 0], glow: 0, tone: '#a09a92', cut: 0.1, grow(g, r) {
    const branch = (p: P3, d: THREE.Vector3, len: number, rad: number, depth: number) => {
      const n = 4, path: P3[] = [p], dir = d.clone(); for (let i = 1; i <= n; i++) { /* Its foot stands straight: there people walk against it. */ const bow = depth ? 1 : i === 1 ? 0.12 : i === 2 ? 0.4 : 1; dir.add(v3(r.range(-0.3, 0.3) * bow, r.range(-0.1, 0.24), r.range(-0.3, 0.3) * bow)).normalize(); const q = path[i - 1]!; path.push([q[0] + (dir.x * len) / n, q[1] + (dir.y * len) / n, q[2] + (dir.z * len) / n]) }
      g.tube(path, taper(rad, rad * 0.32, n), depth === 0 ? 10 : depth === 1 ? 6 : 4, 0.5)
      if (depth === 0) { path[0]![1] -= 0.4 }
      if (depth >= 2) { if (r.chance(0.8)) g.card(path[2]!, dir, v3(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)), len * 1.1, len * 1.25, BR, { flutter: 0.3, round: 0.3, shade: 0.9 }); return }
      const kids = depth === 0 ? 7 : 4; for (let i = 0; i < kids; i++) { const t = depth === 0 ? lerp(0.52, 1, i / (kids - 1)) /* over the heads of those who walk under it */ : lerp(0.35, 1, i / (kids - 1)), k = t * n, j = Math.min(n - 1, Math.floor(k)), f = k - j, a = path[j]!, b = path[j + 1]!, w = i * 2.4 + r.next(); branch([lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)], v3(Math.cos(w), r.range(0.25, 0.95), Math.sin(w)).addScaledVector(dir, 0.5).normalize(), len * r.range(0.4, 0.58) * (1.15 - t * 0.35), rad * lerp(0.56, 0.34, t), depth + 1) }
    }
    branch([0, -0.1, 0], v3(r.range(-0.08, 0.08), 1, r.range(-0.08, 0.08)), 5.4, 0.25, 0)
  } },
  bush: { bark: 'oak', atlas: 'broadleaf', variants: 2, middle: [0, 0.35, 0], glow: 0.3, edge: true, tone: '#b9b698', soft: 0.6, grow(g, r) {
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + r.next(), l = r.range(0.7, 1.2); g.tube(curve([Math.cos(a) * 0.05, -0.1, Math.sin(a) * 0.05], [Math.cos(a) * l * 0.6, l, Math.sin(a) * l * 0.6], 0.05, 3, r, 0.06), taper(0.028, 0.008, 3), 4, 0.3) }
    const n = g.fine ? 165 : 40; for (let i = 0; i < n; i++) { const y = (i + 0.5) / n, a = i * 2.39996, q = Math.sqrt(1 - (y * 0.92) ** 2) * (0.86 + 0.34 * noise(Math.cos(a) * 1.6 + i * 0.01, Math.sin(a) * 1.6, 6)), out = v3(Math.cos(a) * q, y * 0.9, Math.sin(a) * q), w = (g.fine ? 0.47 : 0.95) * r.range(0.7, 1.25), dir = out.clone().add(v3(r.range(-0.6, 0.6), 0.5, r.range(-0.6, 0.6))).normalize(); g.card([out.x * 0.95 - dir.x * w * 0.35, 0.06 + y * 1.18, out.z * 0.95 - dir.z * w * 0.35], dir, out.clone().add(v3(0, 0.7, 0)), w, w, BL, { rows: 1, shade: lerp(0.45, 1.05, y) * r.range(0.85, 1.1), round: 0.7, flutter: 0.6 }) }
  } },
  // Bent over by the wind from the sea, and its needles lie in flat plates that all stream one way.
  windpine: { bark: 'pine', atlas: 'conifer', variants: 3, middle: [2.1, 3.6, 0], glow: 0.22, tone: '#b7bb9c', grow(g, r) {
    const over = r.range(1.9, 3.1), H = r.range(4.3, 5.2), path: P3[] = Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [over * t ** 1.7 + 0.12 * Math.sin(t * 7 + over), lerp(-0.35, H, Math.sin(t * 1.45) / Math.sin(1.45)), 0.35 * Math.sin(t * 4 + over * 3) * t] }); g.tube(path, path.map((_, i) => (i ? lerp(0.2, 0.05, i / 8) : 0.34)), 9, 0.45)
    const n = 11; for (let i = 0; i < n; i++) {
      const t = lerp(0.42, 1, i / (n - 1)), k = t * 8, j = Math.min(7, Math.floor(k)), a = path[j]!, b = path[j + 1]!, from: P3 = [lerp(a[0], b[0], k - j), lerp(a[1], b[1], k - j), lerp(a[2], b[2], k - j)], w = i * 2.4 + r.range(-0.4, 0.4), l = lerp(2.3, 0.9, (t - 0.42) / 0.58) * r.range(0.8, 1.15), heart: P3 = [from[0] + Math.cos(w) * l * 0.75 + l * 0.55, from[1] + r.range(0.15, 0.7) + (1 - t) * 0.5, from[2] + Math.sin(w) * l]
      g.tube(curve(from, heart, 0.22, 4, r, 0.12), taper(0.075 * (1.35 - t * 0.6), 0.016, 4), 5, 0.3); const R = r.range(0.85, 1.35), per = g.fine ? 46 : 17
      for (let c = 0; c < per; c++) { const v = 1 - (1.35 * (c + r.next())) / per, q = c * 2.39996 + r.range(-0.4, 0.4), h = Math.sqrt(Math.max(0, 1 - v * v)), e = r.range(0.45, 1.03), out = v3(Math.cos(q) * h, v, Math.sin(q) * h), p: P3 = [heart[0] + out.x * R * 1.25 * e, heart[1] + out.y * R * 0.42 * e, heart[2] + out.z * R * e], dir = v3(out.x + 0.55, out.y * 0.5 + r.range(0.05, 0.5), out.z).normalize(), s = (g.fine ? 0.62 : 1) * r.range(0.8, 1.2)
        g.card([p[0] - dir.x * s * 0.4, p[1] - dir.y * s * 0.4, p[2] - dir.z * s * 0.4], dir, v3(r.range(-0.6, 0.6), 1, r.range(-0.6, 0.6)), s * 0.85, s, TL, { heart, shade: clamp(lerp(0.42, 1.05, smooth((v + 0.35) / 1.2)) * lerp(0.7, 1, e)) * r.range(0.85, 1.12), bend: r.range(-0.1, 0.3), round: 0.8, flutter: 0.5 }) }
    }
    for (let k = 0; k < 3; k++) { const y = r.range(1, 2.4), a = r.next() * TAU; g.tube([[0.1, y, 0], [0.1 + Math.cos(a) * 0.7, y + 0.1, Math.sin(a) * 0.7]], [0.035, 0.008], 4, 0.3) }
  } },
  hedge: { bark: 'oak', atlas: 'broadleaf', variants: 2, middle: [0, -0.3, 0], glow: 0.25, edge: true, tone: '#a5a383', soft: 0.6, grow(g, r) {
    // Two metres long along X, so a row of them closes.
    const L = 1.02, W = 0.3, H = 1.26, k = g.fine ? 1 : 0.3, size = g.fine ? 0.46 : 0.8
    for (let i = 0; i < 5; i++) { const x = -0.8 + i * 0.4; g.tube([[x, -0.1, 0], [x + r.range(-0.1, 0.1), 0.95, r.range(-0.1, 0.1)]], [0.022, 0.01], 4, 0.3) }
    // A dark heart, then sprays lying on each face like slates.
    for (const z of [-0.13, 0.13]) for (let i = 0; i < 6; i++) g.card([-0.8 + i * 0.32, i % 2 ? 0 : 0.42, z], v3(0, 1, 0), v3(0, 0, Math.sign(z)), 0.72, 0.72, BR, { shade: 0.2, bend: 0, flutter: 0, rows: 1 })
    const faces: [THREE.Vector3, number][] = [[v3(0, 0, 1), 120], [v3(0, 0, -1), 120], [v3(0, 1, 0), 74], [v3(1, 0, 0), 34], [v3(-1, 0, 0), 34]]
    for (const [out, n] of faces) for (let i = 0; i < n * k; i++) {
      // Sprigs grow outwards and up. The shears left the tips in one plane, more or less.
      const w = size * r.range(0.75, 1.2), top = out.y > 0, x = out.x ? out.x * L : r.range(-L, L), y = top ? H : r.range(0.1, H), z = out.z ? out.z * W : r.range(-W, W), wob = 0.06 * noise(x * 2.3, y * 2.3 + z * 2, 8) + r.range(-0.05, 0.04)
      const dir = out.clone().multiplyScalar(r.range(0.45, 1)).add(v3(r.range(-0.8, 0.8), top ? 0.1 : r.range(0, 0.9), r.range(-0.8, 0.8))).normalize(), face = v3(r.range(-0.6, 0.6), r.range(0, 0.8), r.range(-0.6, 0.6)).addScaledVector(out, 0.8)
      g.card([x - dir.x * w * 0.75 + out.x * wob, y - dir.y * w * 0.75 + out.y * wob, z - dir.z * w * 0.75 + out.z * wob], dir, face, w, w, BL, { shade: (top ? 1.02 : lerp(0.46, 0.96, y / H)) * r.range(0.82, 1.12), round: 0.35, flutter: 0.4, bend: r.range(0, 0.3) })
    }
  } },
}

// ---- Materials --------------------------------------------------------------

/** Moves with the wind: the whole tree leans, sprays rock, leaves tremble. */
export const SWAY = /* glsl */ `
vec3 swayed(vec3 p, vec4 sway, vec3 root, float tall, float time, vec3 wind){
  float gust = .55 + .45 * sin(time * .6 + dot(root.xz, vec2(.05, .037))) * sin(time * .23 + root.x * .021), s = wind.z * gust;
  vec2 dir = normalize(wind.xy + 1e-4); float lean = sway.x * sway.x * tall * .012 * s;
  p.xz += dir * lean * (1. + .5 * sin(time * 1.35 + root.x * .7 + root.z));
  float a = time * (1.7 + sway.y * .9) + sway.y * 40. + root.x; p += vec3(sin(a) * dir.x, cos(a * 1.31) * .6, sin(a * .87) * dir.y) * sway.z * .035 * s;
  p += vec3(sin(time * 6.3 + p.y * 7. + sway.y * 90.), sin(time * 7.7 + p.x * 9.), sin(time * 6.9 + p.z * 8.)) * sway.z * .0065 * s;
  return p;
}`
/** Light that comes through a leaf, for every lamp and the sun, with its shadow. */
export const LEAF_LIGHT = /* glsl */ `
uniform float uGlow;
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight){
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  reflectedLight.directSpecular *= .32;
  float back = saturate(dot(-geometryNormal, directLight.direction) * .6 + .4), eye = pow(saturate(dot(-geometryViewDir, directLight.direction)), 5.);
  reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3(1.05, 1.1, .42) * (back * .55 + eye * .8) * uGlow * RECIPROCAL_PI * 1.6;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf`
/** The sky shines through leaves as well: what is dark against it glows green instead of black. */
const SKYLIGHT = /* glsl */ `
#if defined(ENVMAP_TYPE_PMREM) && defined(USE_ENVMAP)
reflectedLight.indirectDiffuse += rlLight(rlH, -rlN) * rlK * diffuseColor.rgb * vec3(.95, 1.1, .5) * uGlow * 1.2;
#endif
reflectedLight.indirectDiffuse *= (.45 + .55 * vSway.w) * mix(uSky, uPlain, uWeak); reflectedLight.indirectSpecular *= .35 * vSway.w;
reflectedLight.directDiffuse *= mix(vec3(1.), vec3(.88, 1.06, .8), step(uSun, .99)) * uSun; reflectedLight.directSpecular *= uSun * uSun;`
const eye = { value: new THREE.Vector3() }, frost = { value: 0 }
/** 1 at the lowest quality: its light has no soft shade, so what stands in the shade is bright enough already. Only the nearest trees need it there too. */
const weak = { value: 0 }
/** Snow on whatever faces up. */
const FROST = /* glsl */ `
if (uFrost > 0.) { float up = (vec4(normal, 0.) * viewMatrix).y, g = dot(diffuseColor.rgb, vec3(.3, .6, .1)); diffuseColor.rgb = mix(diffuseColor.rgb * mix(1., .7, uFrost), vec3(.5, .54, .59), uFrost * .82 * smoothstep(.3, .78, up * .27 + sqrt(g) * 1.25 + .06)); }
#include <lights_physical_fragment>`
const VERT = /* glsl */ `
#include <common>
attribute vec4 aSway; varying vec4 vSway; varying float vFar; uniform float uTime, uTall; uniform vec3 uWind, uEye;
${SWAY}`
const VERT_POS = /* glsl */ `
#include <begin_vertex>
{
  vec3 root = vec3(0.); float yaw = 0.;
#ifdef USE_INSTANCING
  root = instanceMatrix[3].xyz; vFar = distance(root, uEye); mat3 im = mat3(instanceMatrix); float k = dot(im[1], im[1]); vec3 w = vec3(dot(im[0].xy, vec2(uWind.x, 0.)) + im[0].z * uWind.y, dot(im[2].xy, vec2(uWind.x, 0.)) + im[2].z * uWind.y, uWind.z); w.xy /= sqrt(k);
#else
  root = modelMatrix[3].xyz; vFar = 0.; vec3 w = uWind;
#endif
  transformed = swayed(transformed, aSway, root, uTall, uTime, w); vSway = aSway;
}`
/** Two levels of detail share the pixels while one takes over from the other. */
const FADE = /* glsl */ `
#ifdef USE_INSTANCING
  { float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); if (n > smoothstep(uFade.x, uFade.y, vFar) || n < smoothstep(uFade.z, uFade.w, vFar)) discard; }
#endif`
/** Leaves right in front of the camera let the picture through. */
const CLEAR = 'if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > smoothstep(.4, 2.2, length(vViewPosition))) discard;'
const uniforms = (tall: number, fade: THREE.Vector4) => ({ uTime: shared.time, uWind: shared.wind, uEye: eye, uFrost: frost, uWeak: weak, uTall: { value: tall }, uFade: { value: fade } })

function barkMaterial(name: Kind['bark'], tall: number, fade: THREE.Vector4, depth = false) {
  const map = loadTexture(`/game-assets/real/nature/bark-${name}.webp`), m = depth ? new THREE.MeshDepthMaterial() : new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 1.3, roughness: 0.95, color: name === 'birch' ? '#e6e4dc' : '#c9c2b6' })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms(tall, fade)); s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', VERT_POS)
    if (!depth) s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFar; uniform vec4 uFade; uniform float uFrost; varying vec4 vSway;').replace('#include <lights_physical_fragment>', FROST).replace('#include <map_fragment>', `${FADE}\n#include <map_fragment>\n{ float m = smoothstep(.16, .0, vSway.x + (diffuseColor.g - .3) * .1); diffuseColor.rgb *= mix(vec3(1.), vec3(.62, .7, .48), m * .7) * vSway.w; }`)
  }
  m.customProgramCacheKey = () => `treebark${depth}`
  if (!depth) whenOpen(() => cutaway(m))
  return m
}
function leafMaterial(k: Kind, tall: number, fade: THREE.Vector4, depth = false, fine = true) {
  const map = loadTexture(`/game-assets/real/nature/${k.atlas}.webp`, { repeat: false }), m = depth ? new THREE.MeshDepthMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ map, alphaTest: k.cut ?? 0.36, side: THREE.DoubleSide, roughness: 0.72, alphaToCoverage: true, color: k.tone })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms(tall, fade), { uGlow: { value: k.glow }, uSky: { value: k.sky ?? 1 }, uSun: { value: k.sun ?? 1 }, uPlain: { value: fine ? k.sky ?? 1 : 1 }, uEdge: { value: k.edge === true || (k.edge && fine) ? 1 : 0 }, uFill: { value: (fine ? k.fill : undefined) ?? 0.2 }, uSharp: { value: k.edge === 'near' && fine ? -1.1 : 0 } }); s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', VERT_POS)
    // Bark that shares the mesh of the shadow has no place in the picture and is solid.
    if (depth) { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 spray = texture2D(map, vMapUv); if (vMapUv.x > -.5) diffuseColor *= spray;'); return }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFar; uniform vec4 uFade; uniform float uEdge, uFill, uFrost, uSharp, uSky, uSun, uPlain, uWeak; varying vec4 vSway;').replace('#include <lights_physical_fragment>', FROST)
      // Smaller versions of a cut-out lose their leaves, so make up for it.
      .replace('#include <map_fragment>', `${FADE}\n${CLEAR}\n// Needles melt into lumps in the smaller versions of the photo, so near trees read a sharper one. What is dense in the smaller version has no pinholes through which the sky would glitter.\nvec4 leafy = texture2D(map, vMapUv, uSharp); if (uSharp < 0.) { vec4 broad = texture2D(map, vMapUv, 1.5); leafy.a = max(leafy.a, smoothstep(.74, .96, broad.a)); float lit = dot(leafy.rgb, vec3(.3, .6, .1)) / max(dot(broad.rgb, vec3(.3, .6, .1)) / max(broad.a, .3), .01); leafy.rgb *= clamp(lit, .6, 1.4); }\ndiffuseColor *= leafy;\n{ vec2 d = fwidth(vMapUv) * 1024.; diffuseColor.a *= 1. + max(0., log2(max(d.x, d.y))) * uFill; vec3 flatN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); diffuseColor.a *= mix(1., smoothstep(.12, .55, abs(dot(flatN, normalize(vViewPosition)))), uEdge); float g = dot(diffuseColor.rgb, vec3(.3, .6, .1)); diffuseColor.rgb = mix(vec3(g), diffuseColor.rgb, .86) * vSway.w * (.88 + .24 * vSway.y); }`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;').replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}`)
      .replace('#include <aomap_fragment>', SKYLIGHT)
  }
  m.customProgramCacheKey = () => `treeleaf${depth}`
  if (!depth) whenOpen(() => cutaway(m))
  return m
}

// ---- Models -----------------------------------------------------------------

interface Model { bark: THREE.BufferGeometry | null; leaf: THREE.BufferGeometry | null }
const models = new Map<string, Model>()
/** Geometry of one variant. Shared by every tree of it. */
function model(kind: TreeKind, variant: number, fine: boolean): Model {
  const key = `${kind}${variant}${fine}`; let m = models.get(key)
  if (!m) { const k = KINDS[kind], g = new Growth(new Rng(variant * 977 + kind.length * 131 + 7), fine, TREE_SIZE[kind].height, k.middle, k.slim); k.grow(g, g.rng); models.set(key, (m = { bark: g.geometry(g.bark), leaf: g.geometry(g.leaf) })) }
  return m
}
const shapes = new Map<string, THREE.BufferGeometry>()
/** Bark and leaves of the simple version in one mesh, for the shadow. */
function shade(kind: TreeKind, variant: number): THREE.BufferGeometry {
  const key = `${kind}${variant}`; let g = shapes.get(key)
  if (g) return g
  const { bark, leaf } = model(kind, variant, false), parts = [bark, leaf].filter((p) => p !== null), idx: number[] = []; let from = 0
  g = new THREE.BufferGeometry()
  for (const name of ['position', 'aSway', 'uv'] as const) { const size = name === 'position' ? 3 : name === 'uv' ? 2 : 4, all = new Float32Array(parts.reduce((n, p) => n + p.getAttribute('position').count, 0) * size); let at = 0; for (const p of parts) { const a = p.getAttribute(name).array as Float32Array; if (name === 'uv' && p === bark) all.fill(-1, at, at + a.length); else all.set(a, at); at += a.length } g.setAttribute(name, new THREE.BufferAttribute(all, size)) }
  // Branches inside the crown throw no shadow of their own.
  const inner = (p: THREE.BufferGeometry, i: number) => { const a = p.getAttribute('position'); return p === bark && a.getY(i) > TREE_SIZE[kind].height * 0.35 && Math.hypot(a.getX(i), a.getZ(i)) > 0.8 }
  for (const p of parts) { const l = p.getIndex()!.array; for (let i = 0; i < l.length; i += 3) if (!inner(p, l[i]!)) idx.push(from + l[i]!, from + l[i + 1]!, from + l[i + 2]!); from += p.getAttribute('position').count }
  g.setIndex(idx); g.computeBoundingSphere(); shapes.set(key, g)
  return g
}
const known = (kind: TreeKind) => { if (!KINDS[kind]) throw new Error(`Unknown tree "${kind}". Kinds: ${TREES.join(', ')}`) }
const ALWAYS = new THREE.Vector4(-2, -1, 1e8, 2e8), single = new Map<string, THREE.Material>()
const mat = (key: string, make: () => THREE.Material) => { let m = single.get(key); if (!m) single.set(key, (m = make())); return m }

/** One tree that you place yourself. For more than a handful use forest() or plant(), which are far cheaper. */
export function tree(kind: TreeKind = 'oak', o: TreeOptions = {}): THREE.Group {
  known(kind)
  const k = KINDS[kind], g = new THREE.Group(), seed = o.seed ?? 1, m = model(kind, seed % k.variants, true), tall = TREE_SIZE[kind].height
  const add = (geo: THREE.BufferGeometry | null, material: THREE.Material, depth: THREE.Material) => { if (!geo) return; const x = new THREE.Mesh(geo, material); x.castShadow = x.receiveShadow = true; x.customDepthMaterial = depth; x.userData.sharedGeometry = true; g.add(x) }
  add(m.bark, mat(`b${kind}`, () => barkMaterial(k.bark, tall, ALWAYS)), mat(`bd${kind}`, () => barkMaterial(k.bark, tall, ALWAYS, true)))
  let leaf = mat(`l${kind}`, () => leafMaterial(k, tall, ALWAYS)) as THREE.MeshStandardMaterial
  if (o.tint !== undefined) { const c = toColor(o.tint), base = leaf; leaf = mat(`l${kind}${c.getHexString()}`, () => { const q = leafMaterial(k, tall, ALWAYS) as THREE.MeshStandardMaterial; q.color.copy(c).multiplyScalar(1 / Math.max(0.05, c.r * 0.3 + c.g * 0.6 + c.b * 0.1)).lerp(base.color, 0.4); return q }) as THREE.MeshStandardMaterial }
  add(m.leaf, leaf, mat(`ld${kind}`, () => leafMaterial(k, tall, ALWAYS, true)))
  g.scale.setScalar(o.size ?? 1); g.rotation.y = seed * 2.4; g.name = kind
  return g
}

// ---- Pictures for far away --------------------------------------------------

const VIEWS = 8, ROWS = 8, PX = 256
/** How steeply the row from above looks down, in radians. */
const DOWN = 0.82
/** Albedo and normals of up to eight tree variants: a row of eight sides for each, and one last row with each of them from above. */
class Pictures {
  readonly color: THREE.WebGLRenderTarget; readonly normal: THREE.WebGLRenderTarget; readonly rows: { kind: TreeKind; variant: number }[] = []; readonly frames = Array.from({ length: ROWS }, () => new THREE.Vector4(1, 1, 0, 0)); ready = false
  /** Rows in use, the one from above with them. */ readonly high = { value: 1 }; /** How far a crown reaches from its trunk, in metres. */ readonly crown = Array.from({ length: ROWS }, () => 1)
  /** Dots a side: small where the processor has to paint them. */ private readonly px = plain.on ? 64 : PX
  constructor() { const make = (srgb: boolean) => new THREE.WebGLRenderTarget(VIEWS * this.px, this.px, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, samples: plain.on ? 0 : 4 }); this.color = make(true); this.normal = make(false) }
  row(kind: TreeKind, variant: number) { let i = this.rows.findIndex((r) => r.kind === kind && r.variant === variant); if (i < 0) { if (this.rows.length >= ROWS) return this.rows.findIndex((r) => r.kind === kind); i = this.rows.push({ kind, variant }) - 1; const s = TREE_SIZE[kind], half = Math.max(s.height / 2, s.spread) * 1.08; this.frames[i]!.set(half, s.height / 2, KINDS[kind].glow, 0); this.crown[i] = s.spread; this.ready = false } return i }
  shoot(r: THREE.WebGLRenderer) {
    const maps = [...new Set(this.rows.flatMap((q) => [`/game-assets/real/nature/${KINDS[q.kind].atlas}.webp`, `/game-assets/real/nature/bark-${KINDS[q.kind].bark}.webp`]))].map((p) => loadTexture(p, p.includes('bark') ? undefined : { repeat: false }))
    if (maps.some((t) => !t.image)) return
    this.ready = true; const high = (this.high.value = this.rows.length + 1), px = this.px
    for (const t of [this.color, this.normal]) t.setSize(VIEWS * px, high * px)
    const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(), before = r.getRenderTarget(), clear = r.autoClear, tone = r.toneMapping, col = r.getClearColor(new THREE.Color()), al = r.getClearAlpha(), trash: THREE.Material[] = []
    const mk = (map: THREE.Texture, normals: boolean, leaf: boolean, size: { height: number; spread: number }, tone = '#ffffff') => {
      // From above more of the crown lies open to the sky, so less of it is dark.
      const m = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, toneMapped: false, uniforms: { t: { value: map }, tone: { value: toColor(tone) }, ext: { value: new THREE.Vector2(size.spread, size.height / 2) }, deep: { value: 0.42 } },
        vertexShader: 'attribute vec4 aSway; uniform vec2 ext; varying vec2 vU; varying vec3 vN, vAt; varying float vS; void main(){ vU = uv; vN = normal; vS = aSway.w * (.88 + .24 * aSway.y); vec4 v = modelViewMatrix * vec4(position, 1.); vAt = vec3(v.xy / ext, (v.z + 40.) / ext.x); gl_Position = projectionMatrix * v; }',
        // A leaf is hardly bigger than a dot of this picture, so chance decides which dots are leaves. What lies behind the front of the crown is darker.
        fragmentShader: `uniform sampler2D t; uniform vec3 tone; uniform float deep; varying vec2 vU; varying vec3 vN, vAt; varying float vS;
float rnd(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec4 c = texture2D(t, vU);
  ${leaf ? 'float dot0 = rnd(gl_FragCoord.xy + floor(vS * 977.)); if (c.a * 1.25 < .08 + dot0 * .84) discard; float g = dot(c.rgb, vec3(.3, .6, .1)); c.rgb = mix(vec3(g), c.rgb, .86) * vS * tone * (.72 + .56 * fract(dot0 * 7.3));' : 'c.rgb *= .6;'}
  c.rgb *= mix(1.1, deep, smoothstep(.1, .95, sqrt(max(0., 1. - dot(vAt.xy, vAt.xy))) - vAt.z));
  gl_FragColor = ${normals ? 'vec4(normalize(vN) * .5 + .5, 1.)' : 'vec4(c.rgb, 1.)'};
}` }); trash.push(m); return m }
    r.autoClear = false; r.toneMapping = THREE.NoToneMapping
    for (const [target, normals] of [[this.color, false], [this.normal, true]] as const) {
      r.setRenderTarget(target); r.setClearColor(normals ? '#80ff80' : '#33381f', 0); target.scissorTest = false; r.clear()
      this.rows.forEach((q, i) => {
        const g = model(q.kind, q.variant, true), k = KINDS[q.kind], f = this.frames[i]!, group = new THREE.Group()
        if (g.bark) group.add(new THREE.Mesh(g.bark, mk(loadTexture(`/game-assets/real/nature/bark-${k.bark}.webp`), normals, false, TREE_SIZE[q.kind]))); if (g.leaf) group.add(new THREE.Mesh(g.leaf, mk(loadTexture(`/game-assets/real/nature/${k.atlas}.webp`, { repeat: false }), normals, true, TREE_SIZE[q.kind], k.tone)))
        scene.add(group); cam.left = -f.x; cam.right = f.x; cam.top = f.x; cam.bottom = -f.x; cam.near = 1; cam.far = 80; cam.updateProjectionMatrix()
        for (let v = 0; v < VIEWS; v++) { const a = (v / VIEWS) * TAU; cam.position.set(Math.sin(a) * 40, f.y, Math.cos(a) * 40); cam.lookAt(0, f.y, 0); cam.updateMatrixWorld(); target.viewport.set(v * px, i * px, px, px); target.scissor.set(v * px, i * px, px, px); target.scissorTest = true; r.setRenderTarget(target); r.render(scene, cam) }
        const s = TREE_SIZE[q.kind], up = Math.hypot((s.height / 2) * Math.cos(DOWN), s.spread * Math.sin(DOWN)); for (const o of group.children) { const u = ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms; (u.ext!.value as THREE.Vector2).y = up; u.deep!.value = 0.66 }
        cam.position.set(0, f.y + Math.sin(DOWN) * 40, Math.cos(DOWN) * 40); cam.lookAt(0, f.y, 0); cam.updateMatrixWorld(); target.viewport.set(i * px, (high - 1) * px, px, px); target.scissor.set(i * px, (high - 1) * px, px, px); r.setRenderTarget(target); r.render(scene, cam)
        scene.remove(group)
      })
      target.viewport.set(0, 0, VIEWS * px, high * px); target.scissorTest = false
    }
    r.setRenderTarget(before); r.autoClear = clear; r.toneMapping = tone; r.setClearColor(col, al); for (const m of trash) m.dispose()
  }
  dispose() { this.color.dispose(); this.normal.dispose() }
}
/** Without a graphics card, see engine/plain.ts. */
const PLAIN_PICTURE = /*@__PURE__*/ hint(`${FADE}
vec4 pic = texture2D(tPic, vTop.z > .5 ? vTop.xy : vPic.xy); diffuseColor *= vec4(pic.rgb / max(pic.a, .05), pic.a);`)
/** A picture is flat, so it asks for the shade at the place where the crown bulges out to. */
const BULGE = 'vec3 rlCrown = vec3(0.); varying float vCrown;\n#define RL_LAND_AT(p) (p + rlCrown)'
function pictureMaterial(p: Pictures, fade: THREE.Vector4, wide = false, shade = false) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, alphaTest: 0.4, alphaToCoverage: true })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uEye: eye, uFrost: frost, uFade: { value: fade }, tPic: { value: p.color.texture }, tNor: { value: p.normal.texture }, uFrame: { value: p.frames }, uRows: p.high, uGlow: { value: 0.35 } })
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float iRow; uniform float uRows;${wide ? ' uniform vec4 uFade;' : ''} uniform vec3 uEye; uniform vec4 uFrame[${ROWS}]; varying float vFar, vMix; varying vec4 vPic; varying vec2 vTurn; varying vec3 vTop; varying vec4 vOver;`).replace('#include <begin_vertex>', /* glsl */ `
      vec3 root = instanceMatrix[3].xyz; float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz); vec4 f = uFrame[int(iRow + .5)]; vec2 to = normalize(uEye.xz - root.xz + 1e-3); vFar = distance(root, uEye);
      // Undo the turn of the instance: the card always faces the eye.
      vec2 ax = instanceMatrix[0].xz / sx, az = instanceMatrix[2].xz / sx, loc = vec2(dot(to, ax), dot(to, az)); float a = atan(loc.x, loc.y) / 6.2831853 * ${VIEWS}. + ${VIEWS}., i = floor(a); vMix = a - i;
      // From higher up it leans back until it faces the eye there as well, and shows the picture from above.
      float rise = (uEye.y - root.y - f.y * sy) / max(length(uEye.xz - root.xz), 1.), steep = rise / sqrt(1. + rise * rise), over = smoothstep(.26, .5, steep), lean = atan(max(rise, 0.) * over); vec2 back = loc * sin(lean) * position.y * f.x;
      vec3 transformed = vec3(loc.y * position.x * f.x - back.x, f.y + position.y * f.x * cos(lean), -loc.x * position.x * f.x - back.y);
      vec2 q = position.xy * .5 + .5; vPic = vec4((mod(i, ${VIEWS}.) + q.x) / ${VIEWS}., (iRow + q.y) / uRows, (mod(i + 1., ${VIEWS}.) + q.x) / ${VIEWS}., 0.); vTurn = vec2(ax.x, ax.y);
      // Every second tree is mirrored there, because all of them show the same side.
      float flip = fract(root.x * 7.3 + root.z * 3.7) < .5 ? -1. : 1.; vTop = vec3((iRow + .5 + position.x * flip * .5) / ${VIEWS}., (uRows - 1. + q.y) / uRows, over); vOver = vec4(to.y * flip, -to.x * flip, to);${wide ? ' if (vFar > f.x * sy * 520.) transformed = vec3(0.); vFar /= f.w; if (vFar < uFade.x) transformed = vec3(0.);' : ''}`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFar, vMix; varying vec4 vPic; varying vec2 vTurn; varying vec3 vTop; varying vec4 vOver; uniform vec4 uFade; uniform float uFrost, uRows; uniform sampler2D tPic, tNor;').replace('#include <lights_physical_fragment>', FROST.replace('* .82', '* .52'))
      .replace('#include <map_fragment>', `${FADE}\nfloat pickB = step(fract(52.9829189 * fract(dot(gl_FragCoord.yx, vec2(.06711056, .00583715)))), smoothstep(.2, .8, vMix)); float above = vTop.z; vec2 pu = mix(vPic.xy, vPic.zy, pickB), pd = fwidth(vPic.xy) * vec2(${VIEWS * PX}., uRows * ${PX}.); float lod = clamp(log2(max(pd.x, pd.y)), 0., 3.);\nvec4 pic = textureLod(tPic, pu, lod); if (above > .01) pic = mix(pic, textureLod(tPic, vTop.xy, lod), above); pic.rgb /= max(pic.a, .05); diffuseColor.rgb *= pic.rgb; diffuseColor.a *= pic.a * (1. + lod * .08);${PLAIN_PICTURE}`)
      .replace('#include <normal_fragment_begin>', 'vec4 pn = textureLod(tNor, pu, lod); vec3 ln = pn.xyz / max(pn.a, .05) * 2. - 1.; vec3 wn = vec3(ln.x * vTurn.x - ln.z * vTurn.y, ln.y, ln.x * vTurn.y + ln.z * vTurn.x); if (above > .01) { vec4 tn = textureLod(tNor, vTop.xy, lod); vec3 tl = tn.xyz / max(tn.a, .05) * 2. - 1.; wn = mix(wn, vec3(tl.x * vOver.x + tl.z * vOver.z, tl.y, tl.x * vOver.y + tl.z * vOver.w), above); } vec3 normal = normalize((viewMatrix * vec4(wn, 0.)).xyz); vec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}`).replace('#include <aomap_fragment>', 'reflectedLight.indirectSpecular *= .12; reflectedLight.indirectDiffuse *= .95;')
    if (!shade) return
    s.uniforms.uCrown = { value: p.crown }
    s.vertexShader = s.vertexShader.replace('attribute float iRow;', `attribute float iRow; uniform float uCrown[${ROWS}]; varying float vCrown;`).replace('vTurn = vec2(ax.x, ax.y);', 'vTurn = vec2(ax.x, ax.y); vCrown = uCrown[int(iRow + .5)] * sx;')
    s.fragmentShader = s.fragmentShader.replace('varying float vFar, vMix;', `${BULGE}\nvarying float vFar, vMix;`).replace('vec3 nonPerturbedNormal = normal;', 'vec3 nonPerturbedNormal = normal; rlCrown = wn * vCrown;')
  }
  m.customProgramCacheKey = () => `treepicture${wide ? 'wide' : ''}${shade ? 'shade' : ''}`
  whenOpen(() => cutaway(m))
  return m
}

/** The shadow of trees that are only a picture: a soft dark shape on the ground, away from the sun. */
function footMaterial(fade: THREE.Vector4, sun: { value: THREE.Vector3 }) {
  const m = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, depthWrite: false })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uEye: eye, uFade: { value: fade }, uSunny: sun })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iFoot; uniform vec3 uEye, uSunny; varying vec3 vFoot;').replace('#include <begin_vertex>', /* glsl */ `
      vec3 root = instanceMatrix[3].xyz; float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz), len = length(uSunny.xy); vec2 way = uSunny.xy / max(len, .01), side = vec2(-way.y, way.x);
      // From the foot of the trunk to the far edge of the crown's shadow.
      float wide = iFoot.z * sx, end = iFoot.w * sy * .6 * len + wide * .9, from = -wide * .35; vec2 at = way * mix(from, end, position.y * .5 + .5) + side * position.x * wide * .95;
      vFoot = vec3(position.xy, distance(root, uEye)); vec3 transformed = vec3(at.x, dot(at, iFoot.xy) + .3, at.y);`)
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(root + transformed, 1.); mvPosition.xyz *= .988; gl_Position = projectionMatrix * mvPosition;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uFade; uniform vec3 uSunny; varying vec3 vFoot;').replace('#include <map_fragment>', 'float narrow = mix(.4, 1., smoothstep(-1., .1, vFoot.y)); diffuseColor.a = uSunny.z * (1. - smoothstep(.42, 1., length(vec2(vFoot.x / narrow, vFoot.y)))) * smoothstep(uFade.x, uFade.y, vFoot.z); if (diffuseColor.a < .004) discard;')
  }
  m.customProgramCacheKey = () => 'treefoot'
  return m
}

// ---- Many -------------------------------------------------------------------

/** Kinds with a crown that is a cone. */
const CONES: Partial<Record<TreeKind, 1>> = { pine: 1, timber: 1, cypress: 1 }
/** Heights of the ground with the crowns of all trees on it, for sunMap(): n x n in metres, row by row, z then x, size metres a side around the origin. Give an even n. Bare trees and bushes throw no shade worth it. */
export function crowns(list: readonly Plant[], o: { n: number; size: number; ground: (x: number, z: number) => number }): Float32Array {
  const { n, size, ground } = o, cell = size / n, out = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const y = ground(i * cell - size / 2, j * cell - size / 2); out[j * n + i] = Number.isFinite(y) ? y : 0 }
  for (const p of list) {
    const t = TREE_SIZE[p.kind], k = p.size ?? 1; if (!t.trunk || p.kind === 'dead') continue
    const R = t.spread * k, H = t.height * k, x = (p.x + size / 2) / cell, z = (p.z + size / 2) / cell, r = R / cell, y = p.y ?? ground(p.x, p.z), cone = CONES[p.kind]
    for (let j = Math.max(0, Math.ceil(z - r)); j <= Math.min(n - 1, z + r); j++) for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(n - 1, x + r); i++) { const d = Math.hypot(i - x, j - z) / r; if (d > 1) continue; const h = y + H * (cone ? 1 - 0.72 * d : 0.45 + 0.55 * Math.sqrt(1 - d * d)), q = j * n + i; if (h > out[q]!) out[q] = h }
  }
  return out
}
/** Ranges, shadows and leaves of a deep wood as they were tried for hunting: 45 m of models for the open view, 95 m through a glass, where only few trees are left in the picture. */
export const DEEP_WOOD: WoodsView = { inView: true, share: true, shade: true, ranges: (q, angle) => [[6, 9, 12][q]!, angle < GLASS ? 95 : [22, 32, 45][q]!], shadowReach: 30 }
/** A view lower than this many degrees is one through a glass. */
const GLASS = 20
/** Share of the sun that crowns let through. */
const THROUGH = 0.16
const DEG = 180 / Math.PI

/** Side of an area that plants are looked through by, in metres. */
const AREA = 96
/** Share of the distance in which a tree has all its leaves. A broad crown has six times those of a fir, and its simple version looks as good from a little closer. */
const full = (k: Kind) => (k.edge ? 0.75 : 1) * (k.soft ?? 1)
interface Batch { meshes: THREE.InstancedMesh[]; n: number }
/** Degrees the head may turn before the trees are sorted again, and how much wider than the picture they are sorted: for what one sees, and for shadows, which stay on their maps for a few pictures. */
const TURN = Math.cos(0.07), SEEN = 0.12, THROWN = 0.25
const RIGHT = new THREE.Vector3(), TOP = new THREE.Vector3(), AHEAD = new THREE.Vector3(), SUN = new THREE.Vector3()
/** A list of plants, drawn in three levels of detail. */
export class Woods {
  readonly object = new THREE.Group()
  readonly count: number
  private readonly m: Float32Array; private readonly tint: Float32Array; private readonly slot: Uint8Array
  private readonly batches: [Batch, Batch][] = []; private readonly pics = new Pictures(); private readonly flat: THREE.InstancedMesh | null = null; private readonly foot: THREE.InstancedMesh | null = null; private readonly feet: Float32Array; private readonly rows: THREE.InstancedBufferAttribute; private readonly rowOf: number[] = []
  /** Too few to be worth a picture for far away: taking those pictures costs more than a second at the start. The middle version stands in at any distance. */
  private readonly few: boolean
  private readonly wide: boolean; /** Plants by area of the land. */ private readonly areas: { x: number; y: number; z: number; r: number; list: number[] }[] = []; private readonly cards: THREE.InstancedMesh[] = []
  private readonly colliders: Collider[] = []; private readonly trash: { dispose(): void }[] = []; private readonly last = new THREE.Vector3(1e9, 0, 0); private wait = 0
  /** Metres where the finest and the middle version end. */
  private near = 0; private mid = 0; private level = -1
  /** Where each version fades, with the size of its trees. */
  /** Shadows of trees near enough for one, by kind and variant, sorted so that each shadow map needs only the first ones. */
  private readonly darks: Batch[] = []; private readonly close: number[] = []; private readonly key: Float32Array; private readonly ahead = new THREE.Vector3(); private readonly view = [0, 0]; private readonly sunny = { value: new THREE.Vector3(0, 0, 0.4) }
  private readonly fades: { at: THREE.Vector4; small: number; full: number; fine: boolean }[] = []; private readonly flatFade = new THREE.Vector4()
  private readonly o: WoodsView; private readonly ground: (x: number, z: number) => number
  /** The shade of the crowns, and the sun it was worked out for. */ private night: { heights: Float32Array; map: SunMap; out: Float32Array; sun: THREE.Vector3 } | null = null
  constructor(readonly ctx: Ctx, readonly plants: readonly Plant[], o: { solid?: boolean; ground?: (x: number, z: number) => number; /** For many thousands over kilometres: only the areas around the eye are looked through, all pictures for far away stay where they are, and bushes have some too. */ wide?: boolean } & WoodsView = {}) {
    this.wide = !!o.wide; this.o = o; this.ground = o.ground ?? ((x: number, z: number) => floorAt(ctx, x, z)); const n = (this.count = plants.length); this.few = n <= 40
    const ground = o.ground ?? ((x: number, z: number) => floorAt(ctx, x, z)), rng = new Rng(n + 5)
    this.m = new Float32Array(n * 16); this.tint = new Float32Array(n * 3); this.slot = new Uint8Array(n); this.key = new Float32Array(n); this.feet = new Float32Array(o.wide ? 0 : n * 4)
    const slots: { kind: TreeKind; variant: number; n: number }[] = []
    plants.forEach((p, i) => {
      known(p.kind)
      const v = i % KINDS[p.kind].variants; let s = slots.findIndex((t) => t.kind === p.kind && t.variant === v); if (s < 0) s = slots.push({ kind: p.kind, variant: v, n: 0 }) - 1
      slots[s]!.n++; this.slot[i] = s
      const size = p.size ?? 1, wide = p.kind === 'hedge' ? 1 : rng.range(0.88, 1.12), y = p.y ?? ground(p.x, p.z); if (!Number.isFinite(y)) throw new Error(`No ground under the plant at ${p.x}, ${p.z}. Make the terrain or floor first, or give y.`)
      M.compose(A.set(p.x, y, p.z), Q.setFromAxisAngle(UP, p.turn ?? rng.next() * TAU), B.set(size * wide, size * (2 - wide), size * wide)); M.toArray(this.m, i * 16)
      // How the ground lies there, for the shadow of its picture.
      if (!this.few && !this.wide) { const t = TREE_SIZE[p.kind], r = t.spread, a = [ground(p.x + r, p.z), ground(p.x - r, p.z), ground(p.x, p.z + r), ground(p.x, p.z - r)].map((v) => (Number.isFinite(v) ? v : y)); this.feet.set([(a[0]! - a[1]!) / r / 2, (a[2]! - a[3]!) / r / 2, r, t.height], i * 4) }
      // No two trees have quite the same green.
      COL.setRGB(1, 1, 1); if (p.tint !== undefined) { COL.copy(toColor(p.tint)); COL.multiplyScalar(1 / Math.max(0.05, COL.r * 0.3 + COL.g * 0.6 + COL.b * 0.1)) } const l = rng.range(0.74, 1.14), w = rng.range(-0.1, 0.14); this.tint.set([COL.r * l * (1 + w), COL.g * l, COL.b * l * (1 - w)], i * 3)
      const t = TREE_SIZE[p.kind]; if ((o.solid ?? true) && t.trunk) this.colliders.push(ctx.physics.add({ kind: 'cylinder', at: [p.x, y - 0.5, p.z], radius: t.trunk * size * 1.05, height: t.height * size * 0.55, tag: 'tree' }))
      else if ((o.solid ?? true) && p.kind === 'hedge') this.colliders.push(ctx.physics.add({ kind: 'box', at: [p.x, y - 0.3, p.z], size: [2.1 * size, 1.55 * size, 0.8 * size], turn: p.turn ?? 0, tag: 'tree' }))
    })
    const cap = (k: number) => Math.min(k, this.wide ? 1600 : 700)
    // Every kind gets a picture before one gets its second.
    if (this.wide && !this.few) for (const s of [...slots].sort((a, b) => a.variant - b.variant)) { const small = KINDS[s.kind].soft ?? 1; this.pics.frames[this.pics.row(s.kind, s.variant)]!.w = small }
    for (const s of slots) {
      const k = KINDS[s.kind], tall = TREE_SIZE[s.kind].height, small = k.soft ?? 1
      if (!this.few) this.rowOf.push(this.pics.row(s.kind, s.variant))
      this.batches.push([true, false].map((fine) => {
        const g = model(s.kind, s.variant, fine), fade = new THREE.Vector4(), meshes: THREE.InstancedMesh[] = []
        this.fades.push({ at: fade, small, full: full(k), fine })
        for (const [geo, make] of [[g.bark, (d: boolean) => barkMaterial(k.bark, tall, fade, d)], [g.leaf, (d: boolean) => leafMaterial(k, tall, fade, d, fine)]] as const) {
          if (!geo) continue
          const x = new THREE.InstancedMesh(geo, make(false), cap(s.n)); x.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap(s.n) * 3), 3); x.count = 0; x.frustumCulled = false; x.receiveShadow = true; x.userData.noBounce = x.userData.sharedGeometry = true; x.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          x.name = `${s.kind}${fine ? '' : ' simple'}`; x.renderOrder = fine ? 0.1 : 0.2; this.trash.push(x, x.material as THREE.Material); meshes.push(x); this.object.add(x)
        }
        return { meshes, n: 0 }
      }) as [Batch, Batch])
      this.darks.push(this.dark(shade(s.kind, s.variant), leafMaterial(k, tall, ALWAYS, true), cap(s.n), s.kind))
    }
    this.rows = new THREE.InstancedBufferAttribute(new Float32Array(n), 1)
    if (this.wide) this.gather()
    if (!this.few && this.wide) this.spread(slots)
    else if (!this.few) {
      const card = new THREE.PlaneGeometry(2, 2), flat = (this.flat = new THREE.InstancedMesh(card, pictureMaterial(this.pics, this.flatFade, false, !!o.shade), n)); card.setAttribute('iRow', this.rows)
      flat.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); flat.frustumCulled = false; flat.receiveShadow = true; flat.renderOrder = 0.3; flat.count = 0; flat.userData.noBounce = true
      const spot = card.clone(), foot = (this.foot = new THREE.InstancedMesh(spot, footMaterial(this.flatFade, this.sunny), n)); spot.setAttribute('iFoot', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); spot.deleteAttribute('iRow'); foot.instanceMatrix = flat.instanceMatrix; foot.frustumCulled = false; foot.count = 0; foot.renderOrder = 0.4; foot.userData.noBounce = true
      this.trash.push(flat, card, flat.material as THREE.Material, foot, spot, foot.material as THREE.Material); this.object.add(flat, foot)
    }
    this.trash.push(this.pics); this.object.add(new Hook(() => this.frame())); this.object.name = 'woods'; ctx.scene.add(this.object); this.reach()
    if (o.share && !plain.on) share(this.object, o.share === true ? undefined : o.share)
    this.overcast()
  }
  /** The shadow of the sun, when the lens is the realistic one. */
  private get shadow() { return plain.on ? undefined : (this.ctx.renderer as unknown as { shadow?: CascadeShadow }).shadow }
  /** Works out the shade of the crowns when there is none yet or the sun has moved. */
  private overcast() {
    const { o } = this; if (!o.shade) return
    const shadow = this.shadow; if (!shadow) return
    if (o.shade !== true) { if (shadow.sunMap !== o.shade) { shadow.sunMap = o.shade; extras.uniforms.uRlDeep.value.x = this.mid } return }
    const sun = this.ctx.sky.sunDirection; let d = this.night
    if (d && d.sun.distanceToSquared(sun) < 1e-6) return
    if (!d) {
      let R = 40; for (const p of this.plants) R = Math.max(R, Math.abs(p.x) + 24, Math.abs(p.z) + 24)
      const n = Math.min(1024, Math.ceil(R / 1.5) * 2), size = n === 1024 ? R * 2 : n * 1.5, out = new Float32Array(n * n), map = new THREE.DataTexture(out, n, n, THREE.RedFormat, THREE.FloatType)
      d = this.night = { heights: crowns(this.plants, { n, size, ground: this.ground }), map: { map, size, from: this.mid, through: THROUGH }, out, sun: new THREE.Vector3() }; this.trash.push(map)
    }
    const n = (d.map.map.image as { width: number }).width; sunMap(d.heights, { n, size: d.map.size, to: sun, out: d.out }); d.sun.copy(sun); d.map.map.needsUpdate = true; d.map.from = this.mid; shadow.sunMap = d.map
  }
  /** Height of the view in degrees. */
  private get angle() { return 2 * Math.atan(1 / this.ctx.camera.projectionMatrix.elements[5]!) * DEG }
  private gather() {
    const by = new Map<string, number[]>(), m = this.m
    for (let i = 0; i < this.count; i++) { const k = `${Math.floor(m[i * 16 + 12]! / AREA)},${Math.floor(m[i * 16 + 14]! / AREA)}`, l = by.get(k); if (l) l.push(i); else by.set(k, [i]) }
    const box = new THREE.Box3(), ball = new THREE.Sphere()
    for (const list of by.values()) { box.makeEmpty(); for (const i of list) box.expandByPoint(A.fromArray(m, i * 16 + 12)); box.getBoundingSphere(ball); this.areas.push({ x: ball.center.x, y: ball.center.y, z: ball.center.z, r: ball.radius, list }) }
  }
  /** Cards for far away, once and for all, in pieces of the land that the camera can leave out. Near ones shrink to nothing on the graphics card. */
  private spread(slots: readonly { kind: TreeKind }[]) {
    const pieces = new Map<string, number[]>(), look = pictureMaterial(this.pics, this.flatFade, true, !!this.o.shade), m = this.m
    for (const a of this.areas) { const i = a.list[0]!, k = `${Math.floor(m[i * 16 + 12]! / (AREA * 8))},${Math.floor(m[i * 16 + 14]! / (AREA * 8))}`, l = pieces.get(k); if (l) l.push(...a.list); else pieces.set(k, [...a.list]) }
    for (const list of pieces.values()) {
      const card = new THREE.PlaneGeometry(2, 2), x = new THREE.InstancedMesh(card, look, list.length), rows = new Float32Array(list.length); let high = 0
      x.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3)
      list.forEach((i, k) => { const s = this.slot[i]!; x.instanceMatrix.array.set(m.subarray(i * 16, i * 16 + 16), k * 16); x.instanceColor!.array.set(this.tint.subarray(i * 3, i * 3 + 3), k * 3); rows[k] = this.rowOf[s]!; high = Math.max(high, TREE_SIZE[slots[s]!.kind].height * 2) })
      card.setAttribute('iRow', new THREE.InstancedBufferAttribute(rows, 1)); const box = new THREE.Box3(); for (const i of list) box.expandByPoint(A.fromArray(m, i * 16 + 12)); x.boundingSphere = box.expandByScalar(high).getBoundingSphere(new THREE.Sphere())
      x.receiveShadow = true; x.userData.noBounce = true; this.cards.push(x); this.object.add(x); this.trash.push(x, card)
    }
    this.trash.push(look)
  }
  /** Only a shadow: the simple version of each tree, near ones too, so nothing changes in it while somebody walks up to them. */
  private dark(geo: THREE.BufferGeometry, depth: THREE.Material, most: number, kind: TreeKind): Batch {
    // three.js takes the picture of the leaves and how solid they must be from the material one sees, also for a shadow.
    const k = KINDS[kind], look = new THREE.MeshBasicMaterial({ map: loadTexture(`/game-assets/real/nature/${k.atlas}.webp`, { repeat: false }), alphaTest: k.cut ?? 0.36, side: THREE.DoubleSide, colorWrite: false, depthWrite: false }), x = new THREE.InstancedMesh(geo, look, most), b: Batch = { meshes: [x], n: 0 }, s = TREE_SIZE[kind], far = Math.hypot(s.height / 2, s.spread) + 0.5
    x.name = `${kind} shadow`; x.customDepthMaterial = depth; x.count = 0; x.frustumCulled = false; x.castShadow = true; x.userData.noBounce = x.userData.sharedGeometry = true; x.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.trash.push(x, look, depth); this.object.add(x)
    x.onBeforeShadow = (_r, _o, _c, sun) => {
      const m = x.instanceMatrix.array, e = M.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse).elements; let n = b.n
      const out = (i: number) => { const o = i * 16, tall = m[o + 5]!, X = m[o + 12]!, Y = m[o + 13]! + (s.height / 2) * tall, Z = m[o + 14]!, r = 1 + far * tall * 1.12 * Math.hypot(e[0]!, e[4]!, e[8]!); return Math.abs(e[0]! * X + e[4]! * Y + e[8]! * Z + e[12]!) > r || Math.abs(e[1]! * X + e[5]! * Y + e[9]! * Z + e[13]!) > r }
      if ((sun as THREE.OrthographicCamera).isOrthographicCamera) while (n && out(n - 1)) n--
      x.count = n
    }
    // Nothing of it in the picture.
    x.onBeforeRender = () => { x.count = 0 }
    return b
  }
  /** Weaker machines see the simple versions sooner. */
  private reach() {
    const q = this.ctx.renderer.quality as 0 | 1 | 2, own = this.o.ranges
    weak.value = q ? 0 : 1
    if (q === this.level && typeof own !== 'function') return
    const [near, mid] = !own ? [[8, 14, 24][q]!, [32, 55, 68][q]!] : typeof own === 'function' ? own(q, this.angle) : own[q]!
    if (q === this.level && near === this.near && mid === this.mid) return
    this.level = q; this.ahead.set(0, 0, 0); this.near = near; this.mid = mid; this.wait = 0
    if (this.o.shade && this.shadow?.sunMap === (this.night?.map ?? this.o.shade)) extras.uniforms.uRlDeep.value.x = mid
    for (const { at, small, full, fine } of this.fades) { const a = this.near * full, b = this.mid * small; if (fine) at.set(-2, -1, a * 0.88, a); else if (this.few) at.set(a * 0.88, a, 1e8, 2e8); else at.set(a * 0.88, a, b * 0.9, b) }
    this.flatFade.set(this.mid * 0.9, this.mid, 1e8, 2e8)
  }
  private frame() {
    // The camera has its new place only after the scene, one picture too late for a glass that jumps to the eye.
    if (this.o.inView && !this.ctx.camera.parent) this.ctx.camera.updateMatrixWorld()
    this.reach(); this.overcast(); eye.value.setFromMatrixPosition(this.ctx.camera.matrixWorld)
    if ((this.flat || this.cards.length) && !this.pics.ready) this.pics.shoot(this.ctx.renderer.three)
    const cam = this.ctx.camera, v = cam.matrixWorld.elements, p = cam.projectionMatrix.elements, view = this.view, [w0, w1] = view; AHEAD.set(-v[8]!, -v[9]!, -v[10]!).normalize()
    // It only grows, so aiming down sights and back again changes nothing. A deep wood follows its glass, in steps.
    if (this.o.inView && (Math.atan((1 + Math.abs(p[8]!)) / p[0]!) < w0! * 0.7 || Math.atan((1 + Math.abs(p[9]!)) / p[5]!) < w1! * 0.7)) view[0] = view[1] = 0
    view[0] = Math.max(w0!, Math.atan((1 + Math.abs(p[8]!)) / p[0]!)); view[1] = Math.max(w1!, Math.atan((1 + Math.abs(p[9]!)) / p[5]!))
    const moved = --this.wait <= 0 || eye.value.distanceToSquared(this.last) >= 2.2
    if (!moved && AHEAD.dot(this.ahead) > TURN && view[0] === w0 && view[1] === w1) return
    if (moved) { this.wait = 30; this.last.copy(eye.value); this.gatherNear() }
    this.ahead.copy(AHEAD); this.sort()
  }
  private put(x: THREE.InstancedMesh, k: number, i: number) { const o = i * 16, a = x.instanceMatrix.array as Float32Array, c = x.instanceColor?.array as Float32Array | undefined; for (let j = 0; j < 16; j++) a[k * 16 + j] = this.m[o + j]!; if (c) { c[k * 3] = this.tint[i * 3]!; c[k * 3 + 1] = this.tint[i * 3 + 1]!; c[k * 3 + 2] = this.tint[i * 3 + 2]! } }
  private send(x: THREE.InstancedMesh, n: number) { x.count = n; x.visible = n > 0; for (const t of [x.instanceMatrix, x.instanceColor]) if (t) { t.clearUpdateRanges(); t.addUpdateRange(0, n * t.itemSize); t.needsUpdate = true } }
  /** Which trees are near enough to be real ones, and which are a picture. */
  private gatherNear() {
    const e = eye.value; let f = 0; this.close.length = 0
    const one = (i: number) => {
      const o = i * 16, d = Math.hypot(this.m[o + 12]! - e.x, this.m[o + 13]! - e.y, this.m[o + 14]! - e.z), s = this.slot[i]!, small = KINDS[this.plants[i]!.kind].soft ?? 1
      if (this.few || d < this.mid * small + 2) { this.close.push(i); this.key[i] = d }
      if (this.flat && d > this.mid * 0.9 - 2 && small === 1) { this.put(this.flat, f, i); this.rows.array[f] = this.rowOf[s]!; (this.foot!.geometry.getAttribute('iFoot').array as Float32Array).set(this.feet.subarray(i * 4, i * 4 + 4), f * 4); f++ }
    }
    if (!this.wide) for (let i = 0; i < this.count; i++) one(i)
    else for (const a of this.areas) if (this.few || Math.hypot(a.x - e.x, a.y - e.y, a.z - e.z) < a.r + this.mid + 2) for (const i of a.list) one(i)
    // The nearest first, here and in the order of the meshes: what a trunk or a crown hides is then not painted for nothing.
    this.close.sort((a, b) => this.key[a]! - this.key[b]!)
    if (!this.flat || !this.foot) return
    this.send(this.flat, f); this.foot.count = f; this.foot.visible = f > 0
    for (const t of [this.rows, this.foot.geometry.getAttribute('iFoot') as THREE.InstancedBufferAttribute]) { t.clearUpdateRanges(); t.addUpdateRange(0, f * t.itemSize); t.needsUpdate = true }
    // Haze and clouds take the shadow away.
    const d = this.ctx.sky.sunDirection, soft = (this.ctx as { light?: { sky?: { shadow?: { softness: number } } } }).light?.sky?.shadow?.softness ?? 0.01, k = -Math.min(1 / Math.max(d.y, 0.05), 2.4 / Math.max(Math.hypot(d.x, d.z), 0.05)); this.sunny.value.set(d.x * k, d.z * k, 0.46 * clamp(1.15 - soft * 14, 0.2, 1))
  }
  /** Fills the lists of what is drawn. What lies behind the eye is left out, except when its shadow reaches into the picture. */
  private sort() {
    const e = eye.value, m = this.m, v = this.ctx.camera.matrixWorld.elements, key = this.key, casts: number[] = [], thrown = THROWN + (this.level ? 0 : 0.12)
    for (const [a, b] of this.batches) a.n = b.n = 0
    for (const d of this.darks) d.n = 0
    RIGHT.set(v[0]!, v[1]!, v[2]!).normalize(); TOP.set(v[4]!, v[5]!, v[6]!).normalize(); SUN.copy(this.ctx.sky.sunDirection); if (SUN.y < 0.05) SUN.set(0, 1, 0)
    const { shadowReach } = this.o, far = shadowReach === undefined ? Infinity : typeof shadowReach === 'function' ? shadowReach(this.angle) : shadowReach
    const planes = [SEEN, thrown].map((more) => [Math.cos(Math.min(1.5, this.view[0]! + more)), Math.sin(Math.min(1.5, this.view[0]! + more)), Math.cos(Math.min(1.5, this.view[1]! + more)), Math.sin(Math.min(1.5, this.view[1]! + more))])
    /** Whether a ball around C, counted from the eye, is in the widened picture. */
    const inside = (q: number[], r: number) => { const z = C.dot(AHEAD); return Math.abs(C.dot(RIGHT)) * q[0]! - z * q[1]! < r && Math.abs(C.dot(TOP)) * q[2]! - z * q[3]! < r }
    // The two directions across the light, as the shadow maps lie.
    A.crossVectors(UP, SUN); if (A.lengthSq() < 1e-4) A.set(1, 0, 0); A.normalize(); B.crossVectors(SUN, A).normalize(); const fa = AHEAD.dot(A), fb = AHEAD.dot(B)
    for (const i of this.close) {
      const o = i * 16, t = TREE_SIZE[this.plants[i]!.kind], tall = m[o + 5]!, half = (t.height / 2) * tall, x = m[o + 12]! - e.x, y = m[o + 13]! + half - e.y, z = m[o + 14]! - e.z, r = Math.hypot(half, t.spread * tall * 1.1) + 1.5, s = this.slot[i]!
      C.set(x, y, z)
      if (inside(planes[0]!, r)) {
        const d = Math.hypot(x, y - half, z), a = this.near * full(KINDS[this.plants[i]!.kind]), [A0, B0] = this.batches[s]!
        if (d < a + 2 && A0.meshes[0] && A0.n < A0.meshes[0].instanceMatrix.count) { for (const q of A0.meshes) this.put(q, A0.n, i); A0.n++ }
        if (d > a * 0.88 - 2 && B0.meshes[0] && B0.n < B0.meshes[0].instanceMatrix.count) { for (const q of B0.meshes) this.put(q, B0.n, i); B0.n++ }
      }
      // The shadow runs from the tree down to the ground, and a little further where the land falls.
      const long = Math.min((half * 2 + 3) / SUN.y, far / Math.max(0.02, Math.hypot(SUN.x, SUN.z))), steps = Math.ceil(long / r); let hits = false
      for (let k = 0; k <= steps && !hits; k++) { const l = (k / steps) * long; C.set(x - SUN.x * l, y - SUN.y * l, z - SUN.z * l); hits = inside(planes[1]!, r) }
      if (!hits) continue
      // Every map is a square around a point ahead, wider the further ahead it lies. The key says from how far on this tree is in it.
      C.set(x, y, z); const a = C.dot(A), b = C.dot(B); key[i] = Math.max((a - r) / (1.4 + fa), (-a - r) / (1.4 - fa), (b - r) / (1.4 + fb), (-b - r) / (1.4 - fb)); casts.push(i)
    }
    casts.sort((p, q) => key[p]! - key[q]!); for (const i of casts) { const d = this.darks[this.slot[i]!]!, x = d.meshes[0]!; if (d.n < x.instanceMatrix.count) this.put(x, d.n++, i) }
    for (const l of [...this.batches, this.darks]) for (const b of l) for (const x of b.meshes) this.send(x, b.n)
  }
  /** These go when the woods go. */
  keep(...things: { dispose(): void }[]) { this.trash.push(...things) }
  dispose() { const s = this.o.shade ? this.shadow : undefined; if (s && s.sunMap === (this.night?.map ?? this.o.shade)) s.sunMap = null; this.object.removeFromParent(); for (const c of this.colliders) c.remove(); for (const t of this.trash) t.dispose() }
}
/** Plants exactly what you list: an avenue, a hedge around a garden, a palm at every corner. */
export const plant = (ctx: Ctx, list: readonly Plant[], o?: { solid?: boolean; ground?: (x: number, z: number) => number; /** For many thousands of plants over kilometres that somebody drives or flies past. */ wide?: boolean } & WoodsView) => new Woods(ctx, list, o)

const GROWS: Record<LandLook, { kinds: Partial<Record<TreeKind, number>>; count: number; tint?: ColorLike }> = {
  temperate: { kinds: { oak: 3, birch: 2, pine: 2, bush: 3 }, count: 4500 }, dry: { kinds: { oak: 2, cypress: 1.5, pine: 1, bush: 4, dead: 0.4 }, count: 3200, tint: '#8f8a5c' },
  desert: { kinds: { bush: 3, dead: 1.2, palm: 0.5 }, count: 600, tint: '#a98a5c' }, winter: { kinds: { pine: 5, dead: 2.4, bush: 0.6 }, count: 4000 },
}
/** Woods, copses and lone trees over a terrain or any ground. */
export function forest(ctx: Ctx, o: ForestOptions = {}): Woods {
  const t = o.terrain, grows = GROWS[t?.look ?? 'temperate'], rng = new Rng((o.seed ?? 1) * 31 + 7), kinds = (o.kinds ?? grows.kinds) as Record<TreeKind, number>, want = o.count ?? (t ? grows.count : 260), [cx, cz] = o.at ?? [0, 0], R = o.radius ?? (t ? t.size / 2 - 8 : 60), clumps = o.clumps ?? 0.75, list: Plant[] = [], cell = 2.6, taken = new Map<number, number>(), key = (a: number, b: number) => (a + 5000) * 10007 + b + 5000, seed = o.seed ?? 1
  frost.value = o.snow ?? (t?.look === 'winter' ? 1 : 0)
  const names = (Object.keys(kinds) as TreeKind[]).filter((k) => kinds[k]! > 0); names.forEach(known)
  for (let tries = 0; tries < want * 30 && list.length < want; tries++) {
    const x = cx + rng.range(-R, R), z = cz + rng.range(-R, R), w = noise(x / 130 + 3, z / 130, seed + 60) * 0.75 + noise(x / 34, z / 34 + 9, seed + 61) * 0.35
    if (rng.next() > lerp(1, smooth((w - 0.14) / 0.2) + 0.012, clumps) || o.avoid?.(x, z)) continue
    // Each kind keeps to its own part of the wood.
    let kind = names[0]!, best = -Infinity; names.forEach((k, i) => { const s = Math.log(rng.next() + 1e-6) / kinds[k]! + noise(x / 70 + i * 13, z / 70, seed + 70) * 0.55; if (s > best) { best = s; kind = k } })
    const s = TREE_SIZE[kind], bushy = !s.trunk
    if (t && !t.free(x, z, { road: bushy ? 1.6 : o.road ?? 4, slope: 0.75, shore: kind === 'palm' ? 0.5 : 1 })) continue
    const i = Math.floor(x / cell), j = Math.floor(z / cell); let close = false; const gap = bushy ? 1.7 : kind === 'oak' ? 4.6 : 2.6
    for (let a = -2; a <= 2 && !close; a++) for (let b = -2; b <= 2; b++) { const q = taken.get(key(i + a, j + b)); if (q !== undefined && Math.hypot(list[q]!.x - x, list[q]!.z - z) < gap) { close = true; break } }
    if (close) continue
    taken.set(key(i, j), list.length); list.push({ kind, x, z, size: rng.range(0.72, 1.2) * (o.size ?? 1), tint: kind === 'palm' ? undefined : grows.tint })
  }
  const g = t ? (x: number, z: number) => t.height(x, z) - t.slope(x, z) * 0.2 : undefined
  t?.shade(list.map((p) => ({ x: p.x, z: p.z, radius: TREE_SIZE[p.kind].spread * (p.size ?? 1) * 0.95, dark: TREE_SIZE[p.kind].trunk ? 0.55 : 0.4 })))
  const woods = new Woods(ctx, list, { solid: o.solid, ground: g, wide: o.wide, inView: o.inView, ranges: o.ranges, shadowReach: o.shadowReach, share: o.share, shade: o.shade })
  if (t && o.litter) litter(ctx, woods, t, list, seed, typeof o.litter === 'object' ? o.litter.avoid : undefined)
  return woods
}
/** What lies on the ground. All of it is lower than a knee, so nobody takes it for cover. */
function litter(ctx: Ctx, woods: Woods, t: Terrain, trees: readonly Plant[], seed: number, avoid?: (x: number, z: number) => boolean) {
  const r = new Rng(seed * 91 + 13), all = { twig: [] as number[], log: [] as number[], stump: [] as number[], stone: [] as number[] }, m = new THREE.Matrix4(), e = new THREE.Euler(), n = v3(0, 0, 0)
  const lay = (kind: keyof typeof all, x: number, z: number, size: number, c: [number, number, number], sink = 0, flat = 1, any = false) => {
    if (avoid?.(x, z) || !any && !t.free(x, z, { slope: kind === 'stone' ? 1.2 : 0.7, road: kind === 'stone' ? -0.3 : 1, shore: kind === 'stone' ? -0.3 : 0.25 })) return
    // It lies along the slope.
    const d = 0.5; n.set(t.height(x - d, z) - t.height(x + d, z), 2 * d, t.height(x, z - d) - t.height(x, z + d)).normalize(); Q.setFromUnitVectors(UP, n)
    m.compose(A.set(x, t.height(x, z) - sink * size, z), Q.multiply(new THREE.Quaternion().setFromEuler(e.set(0, r.next() * TAU, 0))), B.set(size, size * flat, size)); all[kind].push(...m.elements, ...c)
  }
  const wood = (): [number, number, number] => { const l = r.range(0.8, 1.7); return [l, l * 0.94, l * 0.84] }
  for (const p of trees) {
    const trunk = TREE_SIZE[p.kind].trunk; if (!trunk) continue
    const round = (far: number): [number, number] => { const a = r.next() * TAU, d = trunk + 0.3 + r.next() * far; return [p.x + Math.cos(a) * d, p.z + Math.sin(a) * d] }
    for (let k = 0; k < 13; k++) { const [x, z] = round(4.5); lay('twig', x, z, r.range(0.35, 0.95), wood()) }
    if (r.next() < 0.24) { const [x, z] = round(4); lay('log', x, z, r.range(0.7, 1.15), wood(), 0.05) }
    if (r.next() < 0.1) { const [x, z] = round(5); lay('stump', x, z, r.range(0.75, 1.15), wood()) }
    for (let k = 0; k < 2; k++) { const [x, z] = round(6); lay('stone', x, z, r.range(0.08, 0.3), [0.8, 0.82, 0.74], 0.14, 0.7) }
  }
  const R = t.size / 2 - 8, work = t.roads.filter((o) => o.kind === 'track' && o.width > 9.5)
  for (let k = 0; k < 9000; k++) {
    const x = r.range(-R, R), z = r.range(-R, R), y = t.height(x, z) - t.water, l = r.range(0.7, 1.15), beach = y > -0.3 && y < 1.7
    // Pebbles gather in drifts on the beach, elsewhere they lie alone.
    if (r.next() < (beach ? smooth((noise(x / 7, z / 7, 95) + 0.1) / 0.5) : 0.22)) lay('stone', x, z, beach ? r.range(0.05, 0.2) : r.range(0.06, 0.24), beach ? [l * 1.1, l * 1.06, l] : [l, l * 0.95, l * 0.88], 0.14, 0.7)
    // The sea leaves its wood where the highest waves end.
    if (y > 0.75 && y < 1.25 && r.next() < 0.3) { const c = r.range(1.5, 2.1); lay(r.next() < 0.22 ? 'log' : 'twig', x, z, r.range(0.6, 1.5) * (r.next() < 0.3 ? 1.3 : 1), [c, c * 0.95, c * 0.86], 0.04) }
  }
  // Stones that wheels have pressed into bare ground.
  for (const o of work) for (let k = o.length * o.width * 0.45; k > 0; k--) { const [x, , z] = o.point(r.next(), r.range(-0.5, 0.5) * o.width), l = r.range(0.95, 1.6); lay('stone', x, z, 0.035 + 0.13 * r.next() ** 3, [l * 1.05, l, l * 0.92], 0.2, 0.7, true) }
  const shape = (make: (g: Growth) => void, cut?: [number, number, number], pale = 1) => { const g = new Growth(new Rng(seed + 5), true, 1e6, [0, 0, 0]); make(g); for (let i = 0; i < g.bark.sway.length; i += 4) g.bark.sway[i] = Math.max(0.09, g.bark.sway[i]!); const q = g.geometry(g.bark)!, c = new Float32Array(q.getAttribute('position').count * 3).fill(pale); if (cut) { const k = g.bark.pos.length / 3 - CUT; for (let i = k; i < g.bark.pos.length / 3; i++) c.set(cut, i * 3) } q.setAttribute('color', new THREE.BufferAttribute(c, 3)); return q }
  const CUT = 13, stick = (g: Growth, a: P3, b: P3, r0: number, r1: number, bow: number, seg: number, n = 4) => { const p = Array.from({ length: n + 1 }, (_, i): P3 => { const k = i / n, w = Math.sin(k * Math.PI) * bow; return [lerp(a[0], b[0], k) + w, lerp(a[1], b[1], k) + Math.abs(w) * 0.25, lerp(a[2], b[2], k)] }); g.tube(p, p.map((_, i) => lerp(r0, r1, i / n)), seg, 0.3); return p }
  const kinds = {
    twig: { far: 17, geo: shape((g) => { const p = stick(g, [0, 0.018, -0.5], [0, 0.03, 0.5], 0.021, 0.006, 0.07, 3); stick(g, p[1]!, [0.26, 0.07, 0.12], 0.012, 0.004, 0.02, 3, 2); stick(g, p[2]!, [-0.2, 0.05, 0.42], 0.011, 0.004, 0.02, 3, 2) }, undefined, 1.7) },
    // Broken off at both ends, and as thick as a leg.
    log: { far: 70, geo: shape((g) => { const R = 0.15; g.tube([[0.03, 0.15, -1.32], [0, 0.12, -1.18], [0, 0.11, -1.15], [0.05, 0.12, -0.6], [0.07, 0.12, 0], [0.03, 0.12, 0.6], [0, 0.11, 1.1], [0.01, 0.12, 1.13], [-0.02, 0.09, 1.3]], [0.012, 0.09, R, R * 1.02, R * 0.96, R * 0.9, R * 0.86, 0.08, 0.01], 12, 0.5); stick(g, [0.12, 0.16, -0.4], [0.34, 0.3, -0.25], 0.035, 0.012, 0.01, 5, 2); stick(g, [-0.03, 0.16, 0.5], [-0.3, 0.12, 0.72], 0.03, 0.01, 0.02, 5, 2) }) },
    stump: { far: 60, geo: shape((g) => {
      const H = 0.34, R = 0.2, pos = g.bark; g.tube([[0, -0.15, 0], [0, 0.03, 0], [0, 0.13, 0], [0, H, 0]], [R * 1.75, R * 1.32, R * 1.05, R], 12, 0.5)
      for (let i = 0; i < 4; i++) { const a = i * 1.7, c = Math.cos(a), s = Math.sin(a); stick(g, [c * R * 0.9, 0.07, s * R * 0.9], [c * 0.52, -0.05, s * 0.52], 0.07, 0.02, 0.02, 5, 2) }
      const base = pos.pos.length / 3; for (let i = 0; i < CUT; i++) { const a = (i / 12) * TAU, k = i === 12 ? 0 : R * 0.99; pos.pos.push(Math.cos(a) * k, H + (i === 12 ? 0.01 : 0), Math.sin(a) * k); pos.nor.push(0, 1, 0); pos.uv.push(0.3 + Math.cos(a) * k * 0.5, 0.3 + Math.sin(a) * k * 0.5); pos.sway.push(0.3, 0, 0, 1); if (i < 12) pos.idx.push(base + 12, base + ((i + 1) % 12), base + i) }
    }, [2.6, 2.1, 1.5]) },
    stone: { far: 26, geo: new Sculpt(1).rock([1, 1, 1], { seed: 5, detail: 1, rugged: 0.6, shade: 0 }).build() },
  }
  const bark = barkMaterial('oak', 1, ALWAYS) as THREE.MeshStandardMaterial; bark.vertexColors = true
  const rock = surface('rock', { dirt: 0.4 }), group = woods.object, cap = 420
  const sets = (Object.keys(kinds) as (keyof typeof kinds)[]).map((k) => { const { geo, far } = kinds[k], x = new THREE.InstancedMesh(geo, k === 'stone' ? rock : bark, Math.max(1, Math.min(cap, all[k].length / 19))); x.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(x.instanceMatrix.count * 3), 3); x.count = 0; x.visible = false; x.frustumCulled = false; x.receiveShadow = true; x.userData.noBounce = true; x.name = `litter ${k}`; group.add(x); woods.keep(x, geo); return { x, far, list: all[k] } })
  woods.keep(bark)
  const last = v3(1e9, 0, 0), now = v3(0, 0, 0)
  group.add(new Hook(() => {
    if (now.setFromMatrixPosition(ctx.camera.matrixWorld).distanceToSquared(last) < 4) return
    last.copy(now); const near = [0.5, 0.8, 1][ctx.renderer.quality]!
    for (const { x, far, list } of sets) {
      const to = x.instanceMatrix.array as Float32Array, col = x.instanceColor!.array as Float32Array, end = far * near; let c = 0
      for (let i = 0; i < list.length && c < x.instanceMatrix.count; i += 19) {
        const dx = list[i + 12]! - now.x, dy = list[i + 13]! - now.y, dz = list[i + 14]! - now.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz), size = Math.hypot(list[i]!, list[i + 1]!, list[i + 2]!); if (d > end * Math.min(1, 0.5 + size)) continue
        // It grows out of the ground on the last metres, so nothing appears at once.
        const g = Math.min(1, (end * Math.min(1, 0.5 + size) - d) / 5 + 0.05); for (let j = 0; j < 12; j++) to[c * 16 + j] = list[i + j]! * g; for (let j = 12; j < 16; j++) to[c * 16 + j] = list[i + j]!
        col.set([list[i + 16]!, list[i + 17]!, list[i + 18]!], c * 3); c++
      }
      x.count = c; x.visible = c > 0; for (const a of [x.instanceMatrix, x.instanceColor!]) { a.clearUpdateRanges(); a.addUpdateRange(0, c * a.itemSize); a.needsUpdate = true }
    }
  }))
}

// ---- Rocks and logs ---------------------------------------------------------

/** Boulders of one material in one call, half sunk into the ground. Returns what to dispose. */
export function rocks(ctx: Ctx, o: { terrain?: Terrain; count?: number; at?: XZ; radius?: number; size?: readonly [number, number]; seed?: number; list?: readonly { x: number; z: number; size: number }[]; solid?: boolean; /** Where none may lie, as for a forest. The others stay where they are. */ avoid?: (x: number, z: number) => boolean } = {}) {
  const t = o.terrain, rng = new Rng((o.seed ?? 1) * 57 + 3), [cx, cz] = o.at ?? [0, 0], R = o.radius ?? (t ? t.size / 2 - 10 : 40), [s0, s1] = o.size ?? [0.4, 2.2], list = [...(o.list ?? [])], group = new THREE.Group(), own: { dispose(): void }[] = [], cols: Collider[] = []
  if (!o.list) for (let k = 0, n = o.count ?? 160; k < n * 6 && list.length < n; k++) { const x = cx + rng.range(-R, R), z = cz + rng.range(-R, R); if ((t && !t.free(x, z, { slope: 1.4, road: 1.2, shore: -0.6 })) || noise(x / 40, z / 40, 90) < -0.1) continue; list.push({ x, z, size: lerp(s0, s1, rng.next() ** 3) }) }
  const m = surface('rock', { dirt: 0.5 }), parts: THREE.Matrix4[][] = [[], [], []]
  for (const p of list) {
    const y = t ? t.height(p.x, p.z) : floorAt(ctx, p.x, p.z), sx = p.size * rng.range(0.8, 1.25), sy = p.size * rng.range(0.55, 0.85), sz = p.size * rng.range(0.8, 1.2)
    const part = parts[rng.int(0, 2)]!, lie = new THREE.Matrix4().compose(v3(p.x, y - sy * 0.12, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.range(-0.25, 0.25), rng.next() * TAU, rng.range(-0.25, 0.25))), v3(sx, sy, sz))
    // Left out only after all its draws, so every other rock keeps its place and its shape.
    if (o.avoid?.(p.x, p.z)) continue
    part.push(lie)
    if ((o.solid ?? true) && p.size > 0.5) cols.push(ctx.physics.add({ kind: 'cylinder', at: [p.x, y - 0.4, p.z], radius: ((sx + sz) / 2) * 0.42, height: 0.4 + sy * 0.38, tag: 'rock' }))
  }
  // Fine stones near the camera, plain ones farther out, pebbles not at all once they are too small to see.
  const sets = parts.map((all, i) => ({ all, lod: [3, 1].map((detail) => { const g = new Sculpt(detail === 3 ? 1 : 0.5).rock([1, 1, 1], { seed: i * 7 + 2, detail, rugged: 0.85, shade: 0 }).build(), x = new THREE.InstancedMesh(g, m, Math.max(1, all.length)); x.frustumCulled = false; x.count = 0; x.castShadow = detail === 3; x.receiveShadow = true; x.userData.noBounce = true; group.add(x); own.push(g, x); return x }) }))
  const last = v3(1e9, 0, 0), eyeNow = v3(0, 0, 0)
  group.add(new Hook(() => {
    if (eyeNow.setFromMatrixPosition(ctx.camera.matrixWorld).distanceToSquared(last) < 9) return
    last.copy(eyeNow); const near = [9, 16, 26][ctx.renderer.quality]!
    for (const { all, lod } of sets) {
      lod.forEach((x) => (x.count = 0)); for (const q of all) { const e = q.elements, size = Math.hypot(e[0]!, e[1]!, e[2]!), d = Math.hypot(e[12]! - last.x, e[13]! - last.y, e[14]! - last.z); if (d > 60 + size * 260) continue; const x = lod[d < near + size * 9 ? 0 : 1]!; x.setMatrixAt(x.count++, q) }
      for (const x of lod) { x.visible = x.count > 0; x.instanceMatrix.needsUpdate = true }
    }
  }))
  group.name = 'rocks'
  ctx.scene.add(group)
  return { object: group, dispose() { group.removeFromParent(); for (const c of cols) c.remove(); for (const x of own) x.dispose() } }
}
/** A fallen trunk with broken ends and a few stumps of branches, lying along Z. */
export function log(o: { length?: number; radius?: number; kind?: 'oak' | 'pine' | 'birch'; seed?: number } = {}): THREE.Group {
  const L = o.length ?? 3.2, R = o.radius ?? 0.21, r = new Rng((o.seed ?? 1) * 11 + 1), g = new Growth(r, true, 1e6, [0, 0, 0]), kind = o.kind ?? 'oak', path: P3[] = Array.from({ length: 9 }, (_, i) => [Math.sin(i * 0.5) * 0.05 * L * 0.3, R * 0.82 + Math.cos(i) * 0.012, (i / 8 - 0.5) * L])
  g.tube(path, path.map((_, i) => R * lerp(1.06, 0.84, i / 8) * r.range(0.95, 1.05)), 14, 0.55)
  for (let i = 0; i < 4; i++) { const p = path[r.int(1, 7)]!, a = r.range(0.2, 2.9), l = r.range(0.12, 0.5); g.tube([p, [p[0] + Math.cos(a) * (R + l), p[1] + Math.sin(a) * (R + l), p[2] + r.range(-0.15, 0.15)]], [R * 0.3, R * 0.16], 7, 0.4) }
  const group = new THREE.Group(), bark = new THREE.Mesh(g.geometry(g.bark)!, mat(`b${kind}`, () => barkMaterial(kind, 1, ALWAYS))); bark.castShadow = bark.receiveShadow = true; group.add(bark)
  const cut = surface('planks', { space: 'object', tint: '#8d7355', scale: 0.4 })
  for (const e of [0, 8]) { const c = new THREE.Mesh(new THREE.CircleGeometry(R * lerp(1.04, 0.83, e / 8), 14), cut); c.position.set(...path[e]!); if (!e) c.rotation.y = Math.PI; c.receiveShadow = true; group.add(c) }
  return group
}
