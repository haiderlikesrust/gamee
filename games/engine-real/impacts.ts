import * as THREE from 'three'
import { clamp, toColor, toVec, type ColorLike, type Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import { shared } from '../engine/materials'
import { decal, preloadDecals } from './decal'
import { effects, onEffects, type RealFx } from './smoke'
import { sound } from './sounds'
import { surfaceKind, type RealSurface } from './surface'

// What a bullet does to a surface: dust, chips, sparks, splinters, a mark and a
// sound. Bits are the solid pieces, shared with explosions and shell casings.

export type ImpactKind = 'concrete' | 'metal' | 'wood' | 'dirt' | 'glass' | 'fabric' | 'flesh' | 'water' | 'snow'
export type BitKind = 'chip' | 'brick' | 'splinter' | 'shard' | 'scrap' | 'brass' | 'hull'

/** Uneven speckle for chips and bricks, so close ones do not look moulded. */
let gritMap: THREE.DataTexture | null = null
function grit() {
  if (gritMap) return gritMap
  const N = 64, d = new Uint8Array(N * N * 4); let s = 7
  const rnd = () => ((s = Math.imul(s ^ (s >>> 13), 0x5bd1e995) + 0x3c6ef35f) >>> 0) / 4294967296
  const coarse = Array.from({ length: 81 }, rnd)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x / N) * 8, v = (y / N) * 8, i = u | 0, j = v | 0, a = u - i, b = v - j, c = (k: number, l: number) => coarse[(l % 8) * 9 + (k % 8)]!
    const n = (c(i, j) * (1 - a) + c(i + 1, j) * a) * (1 - b) + (c(i, j + 1) * (1 - a) + c(i + 1, j + 1) * a) * b, r = rnd(), k = clamp(0.52 + n * 0.34 + (r - 0.5) * 0.3 - (r < 0.04 ? 0.35 : 0)) * 255
    d.set([k, k, k, 255], (y * N + x) * 4)
  }
  gritMap = new THREE.DataTexture(d, N, N); gritMap.wrapS = gritMap.wrapT = THREE.RepeatWrapping; gritMap.colorSpace = THREE.SRGBColorSpace; gritMap.magFilter = THREE.LinearFilter; gritMap.minFilter = THREE.LinearMipmapLinearFilter; gritMap.generateMipmaps = true; gritMap.needsUpdate = true
  return gritMap
}
/** A box with broken, uneven faces. chip rounds the corners off, taper thins the two ends. */
function broken(w: number, h: number, d: number, seg: number, rough: number, seed: number, chip = rough * 1.6, taper = 0) {
  const g = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg), p = g.getAttribute('position'), v = new THREE.Vector3()
  const n = (x: number, y: number, z: number) => { const s = Math.sin(x * 12.9 + y * 78.2 + z * 37.7 + seed * 5.1) * 43758.5; return s - Math.floor(s) - 0.5 }
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const x = Math.round(v.x * 90), y = Math.round(v.y * 90), z = Math.round(v.z * 90), corner = Math.max(0, v.length() - 0.62); v.multiplyScalar(1 - corner * chip * (1 + n(y, x, z))); const thin = 1 - taper * Math.abs(v.y) ** 1.5 * (v.y > 0 ? 2.6 : 1.7); v.x *= thin; v.z *= thin; p.setXYZ(i, (v.x + n(x, y, z) * rough * 0.5) * w, (v.y + n(y, z, x) * rough * 0.5) * h, (v.z + n(z, x, y) * rough * 0.5) * d) }
  g.computeVertexNormals()
  return g
}
const bent = () => { const g = new THREE.PlaneGeometry(1, 1.5, 3, 3), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setXYZ(i, x + Math.sin(y * 5) * 0.16, y + Math.sin(x * 6) * 0.18, Math.abs(x + y * 0.35 - 0.1) * 0.42 + Math.max(0, y - 0.2) * 0.5) } const flat = g.toNonIndexed(); flat.computeVertexNormals(); return flat }
const shard = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.4, 0, 0.55, -0.15, 0, -0.1, 0.7, 0, -0.5, -0.4, 0.05, 0.55, -0.15, 0.05, -0.1, 0.7, 0.05], 3)); g.setIndex([0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5]); return g.toNonIndexed() }
/** Length 1. The bullet end is open and narrower, the base has a groove. */
const brass = () => new THREE.LatheGeometry([[0, -0.5], [0.115, -0.5], [0.12, -0.47], [0.095, -0.455], [0.095, -0.435], [0.12, -0.41], [0.113, 0.22], [0.075, 0.33], [0.075, 0.5], [0.062, 0.5], [0.062, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 14)
const hull = () => new THREE.LatheGeometry([[0, -0.5], [0.17, -0.5], [0.18, -0.47], [0.16, -0.45], [0.155, 0.48], [0.13, 0.5], [0.125, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)), 10)

/** What small broken pieces are made of. All are seen from both sides, so one shader draws them. */
export const grain = (roughness = 1, metalness = 0) => new THREE.MeshStandardMaterial({ map: grit(), roughness, metalness, side: THREE.DoubleSide })
const KINDS: Record<BitKind, { max: number; shape: () => THREE.BufferGeometry; look: () => THREE.Material; bounce: number; lies: boolean; shadow?: boolean }> = {
  chip: { max: 260, shape: () => broken(1, 0.66, 0.85, 2, 0.55, 3), look: () => grain(), bounce: 0.28, lies: false },
  brick: { max: 90, shape: () => broken(1, 0.33, 0.48, 4, 0.035, 9, 0.75), look: () => grain(), bounce: 0.2, lies: false, shadow: true },
  splinter: { max: 90, shape: () => broken(0.075, 1, 0.045, 3, 0.5, 5, 0.3, 0.95), look: () => grain(0.95), bounce: 0.25, lies: true },
  shard: { max: 110, shape: shard, look: () => new THREE.MeshStandardMaterial({ color: '#8fa39c', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.42, side: THREE.DoubleSide, forceSinglePass: true, flatShading: true }), bounce: 0.2, lies: false },
  scrap: { max: 60, shape: bent, look: () => grain(0.5, 0.75), bounce: 0.3, lies: false, shadow: true },
  brass: { max: 90, shape: brass, look: () => grain(0.34, 1), bounce: 0.42, lies: true },
  hull: { max: 24, shape: hull, look: () => grain(0.62), bounce: 0.35, lies: true },
}

const PX = 0, PV = 3, PQ = 6, PW = 10, PL = 13, PT = 14, PS = 15, PF = 18, PH = 19, PR = 21, PN = 22, B = 24
export interface Throw { size: number | Vec3; vx: number; vy: number; vz: number; spin?: number; life?: number; color?: ColorLike; /** Runs on the first few landings with the speed of the fall. */ land?: (at: THREE.Vector3, speed: number, count: number) => void; /** Leaves a thread of dust behind. */ trail?: ColorLike }
interface Pile { mesh: THREE.InstancedMesh; d: Float32Array; n: number; bounce: number; lies: boolean; land: (Throw['land'] | undefined)[]; trail: (ColorLike | undefined)[]; still: boolean }

/** Solid pieces that fly, bounce, come to rest and disappear. */
export class Bits {
  private piles: Partial<Record<BitKind, Pile>> = {}
  constructor(private f: RealFx) { f.tick((dt) => this.step(dt)); f.onReset(() => { for (const p of Object.values(this.piles)) { p.n = 0; p.mesh.count = 0; p.mesh.visible = false } }); for (const k of Object.keys(KINDS) as BitKind[]) this.pile(k) }
  private pile(kind: BitKind): Pile {
    const have = this.piles[kind]
    if (have) return have
    const k = KINDS[kind], max = this.f.ctx.renderer.touch ? k.max >> 1 : k.max, mesh = new THREE.InstancedMesh(k.shape(), k.look(), max)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.setColorAt(0, WHITE); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = !!k.shadow; mesh.receiveShadow = true; mesh.name = `real-${kind}`
    this.f.add(mesh)
    return (this.piles[kind] = { mesh, d: new Float32Array(max * B), n: 0, bounce: k.bounce, lies: k.lies, land: new Array(max).fill(undefined), trail: new Array(max).fill(undefined), still: false })
  }
  add(kind: BitKind, x: number, y: number, z: number, o: Throw) {
    const p = this.pile(kind), max = p.land.length, D = p.d
    const i = p.n < max ? p.n++ : (Math.random() * max) | 0, k = i * B, w = o.spin ?? 14
    D[k] = x; D[k + 1] = y; D[k + 2] = z; D[k + PV] = o.vx; D[k + PV + 1] = o.vy; D[k + PV + 2] = o.vz
    Q.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(); D[k + PQ] = Q.x; D[k + PQ + 1] = Q.y; D[k + PQ + 2] = Q.z; D[k + PQ + 3] = Q.w
    for (let a = 0; a < 3; a++) D[k + PW + a] = (Math.random() - 0.5) * 2 * w
    D[k + PL] = D[k + PT] = (o.life ?? 5) * (0.8 + Math.random() * 0.4)
    if (typeof o.size === 'number') D[k + PS] = D[k + PS + 1] = D[k + PS + 2] = o.size; else { D[k + PS] = o.size[0]; D[k + PS + 1] = o.size[1]; D[k + PS + 2] = o.size[2] }
    D[k + PF] = this.f.floorAt(x, y, z, 40); D[k + PH] = x; D[k + PH + 1] = z; D[k + PR] = 0; D[k + PN] = 0
    p.land[i] = o.land; p.trail[i] = o.trail
    p.mesh.setColorAt(i, toColor(o.color ?? '#ffffff', C)); p.mesh.instanceColor!.needsUpdate = true; p.still = false
  }
  private warm = 4
  private step(dt: number) {
    if (this.warm > 0) { this.warm--; for (const p of Object.values(this.piles)) if (!p.n) { p.mesh.setMatrixAt(0, NOTHING); p.mesh.instanceMatrix.needsUpdate = true; p.mesh.count = 1; p.mesh.visible = this.warm > 0; if (!this.warm) p.mesh.count = 0 } return }
    for (const key in this.piles) {
      const p = this.piles[key as BitKind]!, D = p.d
      if (!p.n || dt <= 0) { p.mesh.visible = p.n > 0; continue }
      p.mesh.visible = true
      if (p.still) { let wake = false; for (let i = 0; i < p.n; i++) if ((D[i * B + PL]! -= dt) < 0.5) wake = true; if (!wake) continue; p.still = false }
      let moving = false
      for (let i = 0; i < p.n; i++) {
        const k = i * B
        if ((D[k + PL]! -= dt) <= 0) { const e = --p.n; if (e !== i) { D.copyWithin(k, e * B, e * B + B); p.land[i] = p.land[e]; p.trail[i] = p.trail[e]; p.mesh.getColorAt(e, C); p.mesh.setColorAt(i, C); p.mesh.instanceColor!.needsUpdate = true } p.land[e] = p.trail[e] = undefined; i--; moving = true; continue }
        const size = Math.max(D[k + PS]!, D[k + PS + 1]!, D[k + PS + 2]!)
        if (!D[k + PR]) {
          moving = true
          D[k + PV + 1]! -= 9.8 * dt
          const drag = Math.exp(-dt * (size < 0.04 ? 0.9 : 0.12)); D[k + PV]! *= drag; D[k + PV + 1]! *= drag; D[k + PV + 2]! *= drag
          D[k]! += D[k + PV]! * dt; D[k + 1]! += D[k + PV + 1]! * dt; D[k + 2]! += D[k + PV + 2]! * dt
          const mx = D[k]! - D[k + PH]!, mz = D[k + 2]! - D[k + PH + 1]!
          if (mx * mx + mz * mz > 0.5) { D[k + PF] = this.f.floorAt(D[k]!, D[k + 1]!, D[k + 2]!, 40); D[k + PH] = D[k]!; D[k + PH + 1] = D[k + 2]! }
          const rest = D[k + PF]! + (p.lies ? Math.min(D[k + PS]!, D[k + PS + 2]!) * 0.12 : D[k + PS + 1]! * 0.24)
          Q.set(D[k + PQ]!, D[k + PQ + 1]!, D[k + PQ + 2]!, D[k + PQ + 3]!)
          const wx = D[k + PW]!, wy = D[k + PW + 1]!, wz = D[k + PW + 2]!, wl = Math.hypot(wx, wy, wz)
          if (wl > 0.01) Q.premultiply(Q2.setFromAxisAngle(V.set(wx / wl, wy / wl, wz / wl), wl * dt)).normalize()
          if (D[k + 1]! <= rest && D[k + PV + 1]! < 0) {
            const hit = -D[k + PV + 1]!, n = ++D[k + PN]!
            D[k + 1] = rest
            if (n <= 3) p.land[i]?.(V.set(D[k]!, rest, D[k + 2]!), hit, n)
            D[k + PV + 1] = hit * p.bounce * (0.7 + Math.random() * 0.6); D[k + PV]! *= 0.55; D[k + PV + 2]! *= 0.55
            for (let a = 0; a < 3; a++) D[k + PW + a] = D[k + PW + a]! * 0.35 + (Math.random() - 0.5) * hit * 5
            if (D[k + PV + 1]! < 0.35 || n > 6) { D[k + PR] = 1; if (p.lies) { V.set(0, 1, 0).applyQuaternion(Q); Q.premultiply(Q2.setFromUnitVectors(V, V2.set(V.x, 0, V.z).normalize())) } }
          }
          D[k + PQ] = Q.x; D[k + PQ + 1] = Q.y; D[k + PQ + 2] = Q.z; D[k + PQ + 3] = Q.w
          const tr = p.trail[i]
          if (tr && Math.random() < dt * 26 && Math.abs(D[k + PV]!) + Math.abs(D[k + PV + 1]!) + Math.abs(D[k + PV + 2]!) > 3) { const s = this.f.sprites.next(); s.x = D[k]!; s.y = D[k + 1]!; s.z = D[k + 2]!; s.size = 0.09 + size * 0.35; s.grow = 4; s.life = 0.7 + Math.random() * 0.7; s.alpha = 0.32; s.drag = 3; s.lift = 0.2; s.color(tr); this.f.sprites.put() }
        }
        const gone = Math.min(1, D[k + PL]! * 2.2)
        M.compose(V.set(D[k]!, D[k + 1]! - (1 - gone) * size * 0.6, D[k + 2]!), Q.set(D[k + PQ]!, D[k + PQ + 1]!, D[k + PQ + 2]!, D[k + PQ + 3]!), V2.set(D[k + PS]! * gone, D[k + PS + 1]! * gone, D[k + PS + 2]! * gone))
        p.mesh.setMatrixAt(i, M); if (gone < 1) moving = true
      }
      p.mesh.count = p.n; p.mesh.visible = p.n > 0; p.mesh.instanceMatrix.needsUpdate = true; p.still = !moving
    }
  }
}
/** Where the last bullets struck and how much dust they left in the air. */
class Haze {
  private at = new THREE.Vector3(); private n = 0; private t = 0
  /** How thick the dust of the next hit may be. A burst into one spot, or a load of shot, keeps the view open. */
  next(p: THREE.Vector3) {
    const now = shared.time.value, near = this.at.distanceToSquared(p) < 2.6 ? Math.exp(-Math.abs(now - this.t) * 2.2) : 0
    this.n = this.n * near + 1; this.t = now; this.at.copy(p); return 1 / (1 + (this.n - 1) * 0.55)
  }
}
const hazes = new WeakMap<RealFx, Haze>()
const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), M = new THREE.Matrix4(), C = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1), NOTHING = new THREE.Matrix4().makeScale(0, 0, 0)

const bags = new WeakMap<RealFx, Bits>()
export function bits(ctx: Ctx): Bits { const f = effects(ctx); let b = bags.get(f); if (!b) { b = new Bits(f); bags.set(f, b) } return b }

interface Recipe { dust: ColorLike; puffs: number; puff: number; jet: number; hang: number; bit?: BitKind; bits: number; big: number; sparks: number; /** Width of the hole in metres, 0 leaves none. */ hole: number }
const RECIPES: Record<ImpactKind, Recipe> = {
  concrete: { dust: '#9c958b', puffs: 5, puff: 0.075, jet: 0.5, hang: 0.95, bit: 'chip', bits: 11, big: 0.022, sparks: 1, hole: 0.11 },
  metal: { dust: '#5f5b56', puffs: 2, puff: 0.035, jet: 0, hang: 0.4, bits: 0, big: 0, sparks: 6, hole: 0.055 },
  wood: { dust: '#86765f', puffs: 3, puff: 0.06, jet: 0.34, hang: 1, bit: 'splinter', bits: 7, big: 0.075, sparks: 0, hole: 0.08 },
  dirt: { dust: '#6b5f50', puffs: 4, puff: 0.1, jet: 0.8, hang: 1.4, bit: 'chip', bits: 6, big: 0.018, sparks: 0, hole: 0.13 },
  glass: { dust: '#b7b6b0', puffs: 1, puff: 0.05, jet: 0.2, hang: 0.5, bit: 'shard', bits: 9, big: 0.032, sparks: 0, hole: 0.2 },
  fabric: { dust: '#7d766a', puffs: 3, puff: 0.06, jet: 0.2, hang: 0.6, bits: 0, big: 0, sparks: 0, hole: 0.045 },
  flesh: { dust: '#37322c', puffs: 0, puff: 0, jet: 0, hang: 0, bits: 0, big: 0, sparks: 0, hole: 0 },
  water: { dust: '#b9c3c6', puffs: 0, puff: 0.08, jet: 0.75, hang: 0.6, bits: 0, big: 0, sparks: 0, hole: 0 },
  snow: { dust: '#dfe3e6', puffs: 4, puff: 0.11, jet: 0.5, hang: 1.2, bit: 'chip', bits: 3, big: 0.014, sparks: 0, hole: 0.13 },
}
/** Dust has the colour of what it came out of. */
const DUST: Partial<Record<RealSurface, ColorLike>> = { asphalt: '#726e67', 'asphalt-cracked': '#726e67', paving: '#827c71', cobble: '#827c71', plaster: '#a0947f', 'plaster-damaged': '#a0947f', 'plaster-stone': '#998d79', brick: '#8a6553', 'brick-red': '#8a5f4d', 'stone-wall': '#877f72', rubble: '#877d6f', 'roof-tile': '#8d6450', sand: '#9a865f', gravel: '#827b6f', mud: '#54483a', grass: '#5d5340' }
export interface ImpactOptions {
  at: Vec3 | THREE.Vector3
  /** Which way the surface faces. Straight up when left out. */
  normal?: Vec3 | THREE.Vector3
  kind?: ImpactKind
  /** Instead of kind: the surface name, material or mesh that was hit. Plaster and brick then get their own holes. */
  on?: RealSurface | THREE.Material | THREE.Object3D
  /** 1 is a rifle bullet, 0.7 a pistol, 1.6 a sniper rifle. */
  size?: number
  /** Colour of the dust, when the surface is painted or the sand is red. */
  color?: ColorLike
  /** false leaves no hole. Moving things should not get one. */
  mark?: boolean
  sound?: boolean
}
const N = new THREE.Vector3(), P = new THREE.Vector3(), T = new THREE.Vector3()
/** A bullet meets a surface. */
export function impact(ctx: Ctx, o: ImpactOptions) {
  const f = effects(ctx), kind = o.kind ?? (o.on ? surfaceKind(o.on) : 'concrete'), R = RECIPES[kind], S = f.sprites
  toVec(o.at, P); if (o.normal) toVec(o.normal, N).normalize(); else N.set(0, 1, 0)
  // Hits across the street are a little larger than life, or nobody would see where the bullets go.
  const far = P.distanceTo(f.eye), k = (o.size ?? 1) * (1 + Math.min(0.45, far * 0.014)), share = f.share(P.x, P.y, P.z), color = o.color ?? (typeof o.on === 'string' ? DUST[o.on as RealSurface] : undefined) ?? R.dust
  if (o.sound !== false) sound(ctx, kind === 'flesh' ? 'hit-body' : `hit-${kind}`, { at: P, volume: 0.75 + k * 0.25 })
  if (far > 140) return
  const sun = f.sunAt(P.x + N.x * 0.1, P.y + N.y * 0.1, P.z + N.z * 0.1), floor = f.floorAt(P.x + N.x * 0.1, P.y, P.z + N.z * 0.1)
  if (o.mark !== false && R.hole) decal(ctx, { kind: 'bullet', on: o.on ?? kind, at: P, normal: N, size: R.hole * (0.8 + Math.random() * 0.45) * Math.sqrt(o.size ?? 1) })
  if (kind === 'flesh') { struck(ctx, f, k, share, sun, color); return }
  if (R.jet) for (let i = 0, n = far < 25 ? 3 : far < 60 ? 2 : 1; i < n; i++) {
    // The first goes straight out. The others lean along the surface, so the burst reads from every side.
    const s = S.next(kind === 'water' ? 'water' : 'dirt'), lean = i ? 0.6 + Math.random() * 0.7 : 0.25
    T.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).cross(N).normalize()
    s.ax = N.x + T.x * lean; s.ay = N.y + T.y * lean; s.az = N.z + T.z * lean
    s.x = P.x; s.y = P.y; s.z = P.z; s.vx = N.x * 0.5; s.vy = N.y * 0.5; s.vz = N.z * 0.5; s.drag = 5; s.wind = 0
    s.size = R.jet * k * (0.16 + Math.random() * 0.1) * (i ? 0.5 + Math.random() * 0.35 : 1); s.grow = 4; s.rush = 5; s.life = (kind === 'water' ? 0.5 : 0.24) * (0.8 + Math.random() * 0.6) * (1 + R.jet * 0.7); s.alpha = kind === 'water' || kind === 'dirt' ? 0.9 : 0.72; s.fadeIn = 0.02; s.fadeOut = 0.12; s.soft = 0.05; s.shade = sun; s.floor = -1e4; s.swirl = 0; s.color(color); S.put()
  }
  let haze = hazes.get(f); if (!haze) hazes.set(f, (haze = new Haze()))
  const thin = R.puffs ? haze.next(P) : 1
  for (let i = 0, n = R.puffs && Math.max(1, Math.round(R.puffs * share * (0.4 + thin * 0.6))); i < n; i++) {
    // Each one starts further out and smaller than the last, which gives a cone instead of a ball.
    const s = S.next(i && i % 3 === 2 ? 'wisp' : 'smoke'), out = i / R.puffs, push = (0.5 + out * 5.5 + Math.random() * 1.2) * k; T.set(Math.random() - 0.5, Math.random() - 0.35, Math.random() - 0.5)
    s.x = P.x + N.x * 0.08 * k; s.y = P.y + N.y * 0.08 * k; s.z = P.z + N.z * 0.08 * k
    s.vx = N.x * push + T.x * 1.5; s.vy = N.y * push + T.y * 1.5; s.vz = N.z * push + T.z * 1.5
    s.size = R.puff * k * (1.05 - out * 0.6) * (0.75 + Math.random() * 0.5); s.grow = 4.6 + out * 2; s.rush = 4; s.life = R.hang * (0.5 + Math.random() * 0.8) * (0.45 + thin * 0.55); s.alpha = (0.46 - out * 0.2) * (0.35 + thin * 0.65); s.fadeIn = 0.02; s.fadeOut = 0.03; s.drag = 6; s.lift = kind === 'dirt' ? -0.25 : -0.05; s.wind = 0.5; s.swirl = 0.12
    s.ax = N.x * 0.5 + T.x; s.ay = N.y * 0.5 + T.y; s.az = N.z * 0.5 + T.z; s.floor = floor; s.shade = sun; s.soft = 0.05; s.color(color); S.put()
  }
  // Steel throws a few sparks. Stone does it once in a while, when the bullet meets a pebble.
  if (kind === 'metal' && far < 90) {
    sparks(ctx, P, N, R.sparks * (0.5 + Math.random()) * share, 0.85)
    const s = S.next('muzzle'); s.x = P.x + N.x * 0.02; s.y = P.y + N.y * 0.02; s.z = P.z + N.z * 0.02; s.frame = 8 + ((Math.random() * 8) | 0); s.size = 0.05 * k; s.grow = 1.4; s.life = 0.035; s.heat = 0.9; s.alpha = 0.9; s.fadeIn = 0; s.fadeOut = 0.4; s.wind = s.swirl = 0; s.soft = 0.03; S.put()
  } else if (R.sparks && far < 40 && Math.random() < 0.07) sparks(ctx, P, N, 2, 0.6)
  if (R.bit && far < 32) { const B0 = bits(ctx); for (let i = 0, n = Math.round(R.bits * share * k); i < n; i++) { const v = 1.6 + Math.random() * 4.4, z = R.big * (0.3 + Math.random() ** 3 * 1.5); B0.add(R.bit, P.x + N.x * 0.03, P.y + N.y * 0.03, P.z + N.z * 0.03, { size: R.bit === 'shard' ? [z, z, z] : z, vx: N.x * v + (Math.random() - 0.5) * 2.6, vy: N.y * v + Math.random() * 1.9, vz: N.z * v + (Math.random() - 0.5) * 2.6, spin: 30, life: 3.5, color: R.bit === 'shard' ? '#ffffff' : toColor(color, C2).multiplyScalar(0.72 + Math.random() * 0.5) }) } }
}
const C2 = new THREE.Color()
/** A bullet meets a person: a wink of dust where it goes in, and dust and threads of cloth that leave along its path. Small, dark and gone in a quarter of a second, so the man stays in sight. */
function struck(ctx: Ctx, f: RealFx, k: number, share: number, sun: number, color: ColorLike) {
  const S = f.sprites
  // Two jets lean out to the sides, because the shooter looks along the path of his own bullet and would see a straight one from its end.
  for (let i = 0, n = share > 0.5 ? 5 : 2; i < n; i++) {
    const back = i > 2, ball = i === 1 || i === 4, s = S.next(i === 4 ? 'wisp' : ball ? 'smoke' : 'dirt'), d = back ? -0.26 : ball ? 0.05 : 0.015, v = back ? -(2 + Math.random() * 2) : ball ? 0.7 : 0.9
    T.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).cross(N).normalize(); const lean = back ? 0.15 : 0.9 + Math.random() * 0.5, q = back ? -1 : 1
    s.x = P.x + N.x * d; s.y = P.y + N.y * d; s.z = P.z + N.z * d; s.vx = N.x * v + T.x * lean * 0.6; s.vy = N.y * v + T.y * lean * 0.6 + 0.2; s.vz = N.z * v + T.z * lean * 0.6
    s.ax = N.x * q + T.x * lean; s.ay = N.y * q + T.y * lean; s.az = N.z * q + T.z * lean
    s.size = (back ? 0.14 : ball ? 0.085 : 0.095) * k * (0.8 + Math.random() * 0.5); s.grow = ball ? 2.4 : 2.8; s.rush = 5; s.life = (ball ? 0.32 : 0.22) + Math.random() * 0.08; s.alpha = ball ? 0.62 : 1; s.fadeIn = 0; s.fadeOut = 0.1; s.drag = 7; s.wind = 0.3; s.swirl = 0; s.lift = ball ? 0.1 : -0.3; s.soft = 0.03; s.shade = sun; s.color(ball ? color : '#4b4439', 0.2); S.put()
  }
  if (share > 0.5) for (let i = 0; i < 3; i++) { const v = -(1 + Math.random() * 3); bits(ctx).add('chip', P.x - N.x * 0.2, P.y - N.y * 0.2, P.z - N.z * 0.2, { size: 0.006 + Math.random() * 0.007, vx: N.x * v + (Math.random() - 0.5) * 1.6, vy: N.y * v + Math.random() * 1.6, vz: N.z * v + (Math.random() - 0.5) * 1.6, spin: 20, life: 1.4, color: toColor(color, C2).multiplyScalar(0.5 + Math.random() * 0.4) }) }
}

/** Thin glowing lines: sparks, embers, burning crumbs. They move on the graphics card, stretched by their own speed. */
class Streaks {
  private g = new THREE.InstancedBufferGeometry(); private d: Float32Array; private buf: THREE.InstancedInterleavedBuffer; private at = 0; private lo = Infinity; private hi = -1; private until = 0
  constructor(private f: RealFx, private max: number) {
    this.d = new Float32Array(max * 16); for (let i = 0; i < max; i++) this.d[i * 16 + 3] = -1e6
    this.g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); this.g.setIndex([0, 1, 2, 0, 2, 3]); this.g.instanceCount = max
    this.buf = new THREE.InstancedInterleavedBuffer(this.d, 16); this.buf.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 4; i++) this.g.setAttribute(`s${i}`, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4))
    const m = new THREE.Mesh(this.g, new THREE.ShaderMaterial({ uniforms: { uTime: shared.time }, vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })); m.frustumCulled = false; m.renderOrder = 10; m.name = 'real-streaks'; f.add(m)
    let warm = 4
    f.tick(() => { m.visible = shared.time.value < this.until || --warm > 0; if (this.hi < 0) return; this.buf.clearUpdateRanges(); this.buf.addUpdateRange(this.lo * 16, (this.hi - this.lo + 1) * 16); this.buf.needsUpdate = true; this.lo = Infinity; this.hi = -1 })
    f.onReset(() => { for (let i = 0; i < max; i++) this.d[i * 16 + 3] = -1e6; this.lo = 0; this.hi = max - 1; this.until = 0 })
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, width: number, glow: number, drag: number, gravity: number, floor: number) {
    const i = this.at, o = i * 16, D = this.d; this.at = (i + 1) % this.max; if (i < this.lo) this.lo = i; if (i > this.hi) this.hi = i
    D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = shared.time.value; D[o + 4] = vx; D[o + 5] = vy; D[o + 6] = vz; D[o + 7] = life; D[o + 8] = width; D[o + 9] = glow; D[o + 10] = drag; D[o + 11] = gravity; D[o + 12] = Math.random(); D[o + 13] = floor; this.until = Math.max(this.until, shared.time.value + life)
  }
}
const STREAK_VERT = /* glsl */ `
attribute vec4 s0, s1, s2, s3; uniform float uTime; varying vec2 vP; varying vec4 vC;
vec3 where(float t){ float k = max(s2.z, .01), e = (1. - exp(-k * t)) / k; vec3 p = s0.xyz + s1.xyz * e - vec3(0., s2.w * (t - e) / k, 0.);
  if (s2.w < 0.) p += vec3(sin(t * 2.3 + s3.x * 50.), sin(t * 3.1 + s3.x * 90.) * .5, cos(t * 1.9 + s3.x * 70.)) * .16 * t;
  if (p.y < s3.y) p.y = s3.y + min((s3.y - p.y) * .3, .12) * fract(s3.x * 7.); return p; }
void main(){
  float t = uTime - s0.w, k = t / s1.w;
  if (k < 0. || k >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec4 a = viewMatrix * vec4(where(max(0., t - .009)), 1.), b = viewMatrix * vec4(where(t), 1.);
  vec3 d = b.xyz - a.xyz; float l = length(d); d = l > 1e-5 ? d / l : vec3(0., 1., 0.);
  float w = s2.x * (1. - k * .6), px = -b.z * .0009, thin = 1.; if (w < px) { thin = w / px; w = px; }
  vec3 side = normalize(cross(d, b.xyz)); vec4 v = mix(a, b, position.y); v.xyz += side * position.x * w * mix(.15, 1., position.y) + d * (position.y * 2. - 1.) * w;
  gl_Position = projectionMatrix * v; vP = vec2(position.x, position.y * 2. - 1.);
  float hot = (1. - k) * (1. - k) * (s2.w < 0. ? .5 : 1.), blink = s2.w < 0. ? .55 + .45 * sin(uTime * (9. + s3.x * 14.) + s3.x * 60.) : 1.;
  vC = vec4(vec3(1., .16 + .62 * hot, .02 + .5 * hot * hot) * s2.y * (.25 + .75 * hot) * thin * blink * smoothstep(.1, .5, -b.z), 1.);
}`
const STREAK_FRAG = /* glsl */ `varying vec2 vP; varying vec4 vC; void main(){ float a = (1. - vP.x * vP.x) * smoothstep(-1.02, .7, vP.y) * (1. - smoothstep(.8, 1., vP.y)); gl_FragColor = vec4(vC.rgb * a, 1.); }`
const lines = new WeakMap<RealFx, Streaks>()
export function streaks(ctx: Ctx) { const f = effects(ctx); let s = lines.get(f); if (!s) { s = new Streaks(f, ctx.renderer.touch ? 400 : 1100); lines.set(f, s) } return s }

/** Hot metal flying off: thin streaks that fall, bounce once and die. */
export function sparks(ctx: Ctx, at: THREE.Vector3, dir: THREE.Vector3, count = 14, size = 1) {
  const S = streaks(ctx), floor = effects(ctx).floorAt(at.x + dir.x * 0.2, at.y, at.z + dir.z * 0.2) + 0.01
  for (let i = 0, n = Math.max(2, Math.round(count)); i < n; i++) {
    T.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(); const fast = Math.random() ** 1.6, v = (3 + 15 * fast) * size, l = 0.35 + 0.75 * Math.random()
    S.add(at.x, at.y, at.z, (dir.x * l + T.x * 0.62) * v, (dir.y * l + T.y * 0.62) * v, (dir.z * l + T.z * 0.62) * v, (0.05 + Math.random() ** 2 * 0.34) * (0.4 + size * 0.75), 0.001 + Math.random() * 0.0012 * size, 5 + Math.random() * 8, 2.4, 9.8, floor)
  }
}
onEffects((ctx) => { bits(ctx); streaks(ctx); preloadDecals(ctx) })
