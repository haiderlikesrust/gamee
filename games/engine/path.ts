import * as THREE from 'three'
import { Character } from './character'
import { Creature } from './creatures'
import { Crowd, type CrowdMember } from './crowd'
import { CREATURES } from './creatures-kit'
import { LOOKS } from './looks-kit'
import { clamp, damp, dampAngle, mix, Rng, shade, TAU, toColor, toVec, type ColorLike, type PointLike, type Vec3 } from './math'
import { surface, type SurfaceName } from './materials'
import type { Collider } from './physics'
import type { Point } from './pointer'
import { Sculpt } from './sculpt'
import type { Ctx } from './types'

// Things that come in hundreds: copies of one model, health bars, and walkers
// on a route. Each kind is drawn with one call per surface, however many there are.

// ---- Copies -----------------------------------------------------------------

/** One copy of a model. Move it like any three.js object: position, rotation, scale, visible. */
export class Copy extends THREE.Object3D {
  readonly isCopy = true
  /** Multiplies the model's colours. White leaves them as they are. */
  readonly color = new THREE.Color(1, 1, 1)
  data: any
  readonly prevP = new THREE.Vector3(); readonly prevQ = new THREE.Quaternion(); fresh = true; index = -1
  constructor(readonly of: Copies, readonly keep: boolean) { super(); this.matrixAutoUpdate = false; this.rotation.order = 'YXZ' }
  get box() { return this.of.box }
  get geometries() { return this.of.geometries }
  override remove(...o: THREE.Object3D[]) { if (o.length) return super.remove(...o); this.of.drop(this); return this }
  override removeFromParent() { this.of.drop(this); return this }
}

const P = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1)

export class Copies {
  readonly list: Copy[] = []
  readonly geometries: THREE.BufferGeometry[]
  readonly box = new THREE.Box3()
  private names: SurfaceName[]
  /** One mesh per surface, for example to give all copies a material of your own. The list is new after the copies had to make more room. */
  meshes: THREE.InstancedMesh[] = []
  private room = 0
  private scene: THREE.Scene
  constructor(private ctx: Ctx, draw: ((s: Sculpt) => void) | Sculpt, o: { max?: number; shadow?: boolean } = {}) {
    this.scene = ctx.scene
    const s = draw instanceof Sculpt ? draw : new Sculpt(0.75)
    if (typeof draw === 'function') draw(s)
    this.names = s.surfaces(); this.geometries = this.names.map((n) => s.build(n)); this.shadow = o.shadow ?? true
    for (const g of this.geometries) { g.computeBoundingBox(); this.box.union(g.boundingBox!) }
    this.grow(o.max ?? 64)
  }
  private shadow: boolean
  private grow(n: number) {
    for (const m of this.meshes) { this.scene.remove(m); m.dispose() }
    this.room = n
    this.meshes = this.geometries.map((g, i) => {
      const m = new THREE.InstancedMesh(g, surface(this.names[i]!), n)
      m.frustumCulled = false; m.castShadow = this.shadow && this.names[i] !== 'glass'; m.receiveShadow = true; m.count = 0
      m.userData.sharedGeometry = true
      this.scene.add(m)
      return m
    })
    const first = this.meshes[0]
    if (!first) return
    first.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    first.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage)
    for (const m of this.meshes) { m.instanceMatrix = first.instanceMatrix; m.instanceColor = first.instanceColor }
  }
  /** Adds one more. color multiplies the model's colours. */
  add(o: { at?: Vec3 | Point; turn?: number; scale?: number; color?: ColorLike; data?: any } = {}): Copy {
    const c = new Copy(this, !this.ctx.run.active)
    if (o.at) c.position.copy(toVec(o.at as Vec3))
    c.rotation.y = o.turn ?? 0; c.scale.setScalar(o.scale ?? 1); c.data = o.data
    if (o.color !== undefined) toColor(o.color, c.color)
    c.index = this.list.length; this.list.push(c)
    if (this.list.length > this.room) this.grow(this.room * 2)
    return c
  }
  drop(c: Copy) {
    if (c.index < 0) return
    const last = this.list.pop()!
    if (last !== c) { this.list[c.index] = last; last.index = c.index }
    c.index = -1
  }
  clear() { for (const c of this.list) c.index = -1; this.list.length = 0 }
  /** Drops the copies of the last run. Those made in setup stay. */
  reset() { for (const c of [...this.list]) if (!c.keep) this.drop(c) }
  /** Called by the engine before each update. */
  before() { for (const c of this.list) { c.prevP.copy(c.position); c.prevQ.copy(c.quaternion) } }
  /** Called by the engine for every drawn frame. alpha blends between the last two updates. */
  frame(alpha: number) {
    const first = this.meshes[0]
    if (!first) return
    const m = first.instanceMatrix.array as Float32Array, k = first.instanceColor!.array as Float32Array
    let n = 0
    for (const c of this.list) {
      if (!c.visible) continue
      if (c.fresh || c.prevP.distanceToSquared(c.position) > 9) { c.fresh = false; c.prevP.copy(c.position); c.prevQ.copy(c.quaternion) }
      M.compose(P.lerpVectors(c.prevP, c.position, alpha), Q.slerpQuaternions(c.prevQ, c.quaternion, alpha), c.scale)
      c.matrix.copy(M); c.matrixWorld.copy(M)
      M.toArray(m, n * 16)
      k[n * 3] = c.color.r; k[n * 3 + 1] = c.color.g; k[n * 3 + 2] = c.color.b
      n++
    }
    for (const x of this.meshes) x.count = n
    if (!n) return
    for (const x of [first.instanceMatrix, first.instanceColor!]) { x.clearUpdateRanges(); x.addUpdateRange(0, n * x.itemSize); x.needsUpdate = true }
  }
  dispose() { this.clear(); for (const m of this.meshes) { this.scene.remove(m); m.dispose() } for (const g of this.geometries) g.dispose(); this.meshes.length = 0 }
}

// ---- Bars -------------------------------------------------------------------

/** Small bars over heads. Ask for one every update to keep it. */
export class Bars {
  private mesh: THREE.Mesh; private n = 0; private a: THREE.InstancedBufferAttribute; private c: THREE.InstancedBufferAttribute; private col = new THREE.Color()
  constructor(scene: THREE.Scene, private max = 400) {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3])
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); this.c = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('aAt', this.a); g.setAttribute('aLook', this.c); g.instanceCount = 0
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `attribute vec4 aAt, aLook; varying vec2 vP; varying float vFill, vAsp; varying vec3 vC;
        void main(){ vec4 p = viewMatrix * vec4(aAt.xyz, 1.); vec2 s = vec2(aLook.w, aLook.w * .15 + .035); p.xy += position.xy * s; p.z += .3; vP = position.xy; vFill = aAt.w; vAsp = s.x / s.y; vC = aLook.rgb; gl_Position = projectionMatrix * p; }`,
      fragmentShader: /* glsl */ `varying vec2 vP; varying float vFill, vAsp; varying vec3 vC;
        float pill(vec2 p, float w, float r){ p.x = abs(p.x) - (w - r); return length(vec2(max(p.x, 0.), p.y)) - r; }
        void main(){ vec2 p = vec2(vP.x * vAsp, vP.y); float w = fwidth(p.y) + 1e-4; float a = 1. - smoothstep(-w, w, pill(p, vAsp, 1.) ); if (a < .02) discard;
          float in_ = 1. - smoothstep(-w, w, pill(p, vAsp - .34, .66)); float on = smoothstep(vFill + w / vAsp, vFill - w / vAsp, (p.x / (vAsp - .34)) * .5 + .5);
          vec3 c = mix(vec3(.012, .014, .022), mix(vec3(.05, .055, .075), vC, on), in_); gl_FragColor = vec4(c, a); }`,
      transparent: true, depthWrite: false,
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 9; scene.add(this.mesh)
  }
  private at = new THREE.Vector3()
  add(point: PointLike, fill: number, o: { color?: ColorLike; width?: number } = {}) {
    if (this.n >= this.max) return
    const at = toVec(point, this.at)
    const i = this.n++ * 4, f = clamp(fill), a = this.a.array as Float32Array, c = this.c.array as Float32Array
    if (o.color !== undefined) toColor(o.color, this.col); else this.col.setRGB(f > 0.5 ? 0.12 : f > 0.25 ? 1 : 0.95, f > 0.5 ? 0.85 : f > 0.25 ? 0.6 : 0.09, f > 0.5 ? 0.3 : 0.06)
    a[i] = at.x; a[i + 1] = at.y; a[i + 2] = at.z; a[i + 3] = f
    c[i] = this.col.r; c[i + 1] = this.col.g; c[i + 2] = this.col.b; c[i + 3] = (o.width ?? 0.9) / 2
  }
  begin() { this.n = 0 }
  warm(on: boolean) { if (on) this.mesh.visible = true }
  frame() { const g = this.mesh.geometry as THREE.InstancedBufferGeometry; g.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) this.a.needsUpdate = this.c.needsUpdate = true }
}

// ---- Routes -----------------------------------------------------------------

/** Points along a line with round corners, evenly spaced. No three.js, so it is easy to test. */
export function smoothLine(points: readonly Vec3[], round: number, closed: boolean, step = 0.25) {
  const out: number[] = [], n = points.length, get = (i: number) => points[((i % n) + n) % n]!
  const push = (x: number, y: number, z: number) => { const l = out.length; if (l && Math.hypot(x - out[l - 3]!, y - out[l - 2]!, z - out[l - 1]!) < 1e-4) return; out.push(x, y, z) }
  for (let i = 0; i < (closed ? n + 1 : n); i++) {
    const p = get(i)
    if (!closed && (i === 0 || i === n - 1)) { push(p[0], p[1], p[2]); continue }
    const a = get(i - 1), b = get(i + 1), la = Math.hypot(a[0] - p[0], a[2] - p[2]) || 1, lb = Math.hypot(b[0] - p[0], b[2] - p[2]) || 1, k = Math.min(round, la * 0.49, lb * 0.49), ka = k / la, kb = k / lb
    for (let j = closed && i === n ? 8 : 0; j <= 8 && !(closed && i === n && j > 0); j++) { const t = j / 8, u = 1 - t, q = (c: 0 | 1 | 2) => u * u * (p[c] + (a[c] - p[c]) * ka) + 2 * u * t * p[c] + t * t * (p[c] + (b[c] - p[c]) * kb); push(q(0), q(1), q(2)) }
  }
  if (closed && out.length) push(out[0]!, out[1]!, out[2]!)
  let length = 0
  const at: number[] = [0]
  for (let i = 3; i < out.length; i += 3) at.push((length += Math.hypot(out[i]! - out[i - 3]!, out[i + 1]! - out[i - 2]!, out[i + 2]! - out[i - 1]!)))
  const count = Math.max(2, Math.ceil(length / step)), line = new Float32Array((count + 1) * 3)
  for (let i = 0, j = 0; i <= count; i++) {
    const d = (i / count) * length
    while (j < at.length - 2 && at[j + 1]! < d) j++
    const t = clamp((d - at[j]!) / (at[j + 1]! - at[j]! || 1))
    for (let c = 0; c < 3; c++) line[i * 3 + c] = out[j * 3 + c]! + (out[j * 3 + 3 + c]! - out[j * 3 + c]!) * t
  }
  return { line, length, count }
}

const NAMES = ['grunt', 'runner', 'brute', 'beetle', 'flyer'] as const
export type WalkerName = (typeof NAMES)[number]
/** A model for walkers. Legs hang down from their hips and swing by themselves. */
export interface WalkerKind {
  draw: (s: Sculpt) => void
  leg?: (s: Sculpt) => void
  hips?: Vec3[]
  height: number
  radius: number
  speed?: number
  health?: number
  /** Metres above the ground. */
  hover?: number
  /** Metres per full step. */
  stride?: number
}

const eyes = (s: Sculpt, y: number, z: number, gap: number, r: number, glow: ColorLike) => s.mirror((k) => { s.ball([r * 1.25, r * 1.35, r * 0.7], { at: [k * gap, y, z - r * 0.15], color: '#241a2c', shade: 0 }); s.ball([r * 0.8, r * 0.9, r * 0.6], { at: [k * gap, y, z + r * 0.18], color: glow, glow: 3, shade: 0 }) })
/** Ready-made walkers. The names say how they play: grunt is the plain one, brute is slow and tough. */
export function walkerKind(name: WalkerName, color: ColorLike | undefined, glow: ColorLike): WalkerKind {
  if (name === 'runner') {
    const c = color ?? '#f2b134', d = shade(c, -0.35)
    return { height: 1.15, radius: 0.36, speed: 4.2, health: 40, stride: 1.5, hips: [[0.17, 0.44, 0.02], [-0.17, 0.44, 0.02]],
      draw(s) { s.loft([{ at: [0, 0.42, -0.42], w: 0.05 }, { at: [0, 0.5, -0.22], w: 0.19, d: 0.18 }, { at: [0, 0.62, 0.02], w: 0.27, d: 0.25 }, { at: [0, 0.78, 0.22], w: 0.24, d: 0.23 }, { at: [0, 0.8, 0.4], w: 0.13, d: 0.11 }], { color: c, seg: 14 }); eyes(s, 0.86, 0.36, 0.12, 0.075, glow); s.mirror((k) => s.loft([{ at: [k * 0.1, 0.94, 0.14], w: 0.07 }, { at: [k * 0.17, 1.12, -0.06], w: 0.05 }, { at: [k * 0.2, 1.17, -0.26], w: 0.012 }], { color: d, seg: 8 })) },
      leg(s) { s.capsule(0.07, 0.34, { at: [0, -0.16, 0], color: d }); s.ball([0.1, 0.07, 0.15], { at: [0, -0.37, 0.05], color: d }) } }
  }
  if (name === 'brute') {
    const c = color ?? '#7a5cc9', d = shade(c, -0.35), m = '#cfc3b2'
    return { height: 2.1, radius: 0.72, speed: 1.5, health: 420, stride: 1.4, hips: [[0.34, 0.62, 0], [-0.34, 0.62, 0]],
      draw(s) {
        s.loft([{ at: [0, 0.48, 0], w: 0.42, d: 0.36, n: 2.6 }, { at: [0, 0.85, 0], w: 0.62, d: 0.5, n: 2.6 }, { at: [0, 1.35, 0.03], w: 0.74, d: 0.54, n: 2.6 }, { at: [0, 1.72, 0.05], w: 0.5, d: 0.42, n: 2.4 }, { at: [0, 1.88, 0.06], w: 0.22, d: 0.2 }], { color: c, seg: 18 })
        s.mirror((k) => { s.ball([0.34, 0.27, 0.36], { at: [k * 0.68, 1.56, 0], color: m, rough: 0.5 }); s.capsule(0.17, 0.72, { at: [k * 0.84, 1.06, 0.08], rot: [-0.12, 0, k * 0.12], color: d }); s.ball(0.23, { at: [k * 0.88, 0.68, 0.14], color: d }); s.loft([{ at: [k * 0.2, 1.86, 0.12], w: 0.1 }, { at: [k * 0.4, 2, 0.14], w: 0.075 }, { at: [k * 0.44, 2.2, 0.2], w: 0.012 }], { color: m, seg: 8 }) })
        s.loft([{ at: [0, 1.02, 0.42], w: 0.44, d: 0.1, n: 3 }, { at: [0, 1.36, 0.5], w: 0.4, d: 0.1, n: 3 }], { color: m, rough: 0.5, seg: 14 }); eyes(s, 1.66, 0.44, 0.17, 0.085, glow)
      },
      leg(s) { s.cylinder(0.2, 0.17, 0.56, { at: [0, -0.3, 0], color: d }); s.ball([0.25, 0.13, 0.32], { at: [0, -0.52, 0.07], color: shade(d, -0.15) }) } }
  }
  if (name === 'beetle') {
    const c = color ?? '#2f9e8f', d = '#2b3440'
    return { height: 0.95, radius: 0.55, speed: 2.4, health: 160, stride: 0.8, hips: [[0.42, 0.34, 0.3], [-0.42, 0.34, 0.3], [0.46, 0.34, 0], [-0.46, 0.34, 0], [0.42, 0.34, -0.3], [-0.42, 0.34, -0.3]],
      draw(s) { s.ball([0.48, 0.2, 0.6], { at: [0, 0.32, 0], color: d }); s.mirror((k) => s.ball([0.36, 0.46, 0.62], { at: [k * 0.16, 0.42, -0.06], rot: [0, 0, k * -0.12], color: c, rough: 0.35 })); for (const [z, r] of [[-0.32, 0.09], [0, 0.12], [0.28, 0.09]] as const) s.mirror((k) => s.ball([r, r * 0.4, r], { at: [k * 0.3, 0.8 - Math.abs(z) * 0.35, z - 0.06], rot: [z * 0.7, 0, k * -0.65], color: glow, glow: 1.4 })); s.ball([0.28, 0.23, 0.24], { at: [0, 0.4, 0.58], color: d }); eyes(s, 0.5, 0.74, 0.13, 0.065, glow); s.mirror((k) => s.loft([{ at: [k * 0.1, 0.36, 0.74], w: 0.05 }, { at: [k * 0.2, 0.36, 0.92], w: 0.04 }, { at: [k * 0.08, 0.36, 1.04], w: 0.01 }], { color: '#e8dcc8', seg: 7 })) },
      leg(s) { s.loft([{ at: [0, 0, 0], w: 0.055 }, { at: [0, -0.14, 0], w: 0.05 }, { at: [0, -0.33, 0], w: 0.03 }], { color: d, seg: 7 }) } }
  }
  if (name === 'flyer') {
    const c = color ?? '#d8568f', d = shade(c, -0.3)
    return { height: 0.8, radius: 0.45, speed: 3, health: 60, hover: 1.7, stride: 1.1, hips: [[0.24, 0.16, 0], [-0.24, 0.16, 0]],
      draw(s) { s.ball([0.32, 0.3, 0.4], { at: [0, 0, 0], color: c }); s.ball([0.24, 0.17, 0.28], { at: [0, -0.13, 0.03], color: shade(c, 0.35) }); eyes(s, 0.08, 0.36, 0.13, 0.085, glow); s.loft([{ at: [0, 0, -0.32], w: 0.13 }, { at: [0, 0.04, -0.54], w: 0.08 }, { at: [0, 0.14, -0.72], w: 0.015 }], { color: d, seg: 9 }); s.mirror((k) => s.loft([{ at: [k * 0.1, 0.24, 0.1], w: 0.055 }, { at: [k * 0.17, 0.42, 0.04], w: 0.012 }], { color: d, seg: 7 })) },
      // The wing points out along -Y like a leg and is turned flat by the flap.
      leg(s) { s.loft([{ at: [0, 0, 0], w: 0.03, d: 0.13 }, { at: [0, -0.3, -0.03], w: 0.03, d: 0.24 }, { at: [0, -0.62, -0.12], w: 0.025, d: 0.17 }, { at: [0, -0.82, -0.22], w: 0.01, d: 0.04 }], { color: shade(c, 0.25), seg: 10 }) } }
  }
  const c = color ?? '#d9573f', d = shade(c, -0.35)
  return { height: 1.1, radius: 0.42, speed: 2.4, health: 90, stride: 1, hips: [[0.19, 0.3, 0], [-0.19, 0.3, 0]],
    draw(s) { s.loft([{ at: [0, 0.22, 0], w: 0.28, d: 0.26 }, { at: [0, 0.42, 0], w: 0.42, d: 0.38 }, { at: [0, 0.68, 0.01], w: 0.4, d: 0.37 }, { at: [0, 0.92, 0.02], w: 0.27, d: 0.25 }, { at: [0, 1.02, 0.02], w: 0.1, d: 0.09 }], { color: c, seg: 16 }); eyes(s, 0.7, 0.35, 0.15, 0.09, glow); s.mirror((k) => { s.loft([{ at: [k * 0.2, 0.9, 0], w: 0.085 }, { at: [k * 0.34, 1.02, 0.02], w: 0.06 }, { at: [k * 0.38, 1.18, 0.08], w: 0.012 }], { color: '#f1e3cb', seg: 8 }); s.ball([0.1, 0.17, 0.11], { at: [k * 0.44, 0.5, 0.08], rot: [0, 0, k * 0.3], color: d }) }); s.box([0.3, 0.06, 0.06], { at: [0, 0.48, 0.38], color: d, round: 0.028 }) },
    leg(s) { s.capsule(0.1, 0.26, { at: [0, -0.1, 0], color: d }); s.ball([0.13, 0.08, 0.18], { at: [0, -0.22, 0.05], color: d }) } }
}

/** Drawn as copies of a body and its legs, or as an animated crowd. */
interface Kind { o: WalkerKind; body: Copies | null; legs: Copies | null; crowd: Crowd | null; keep: boolean; /** Set for a second crowd of the same kind: the key of the first. */ of?: string | WalkerKind }
/** Walkers in one crowd. More of the same kind get a crowd of their own. */
const CROWD = 300

export interface SendOptions {
  /** Metres per second. */
  speed?: number
  health?: number
  scale?: number
  /** Metres left (+) or right (-) of the middle. Default: random within the path. */
  side?: number
  /** Multiplies the colours. */
  tint?: ColorLike
  /** Starts this many metres along. */
  start?: number
  /** Reached the end. */
  onEnd?: (w: Walker) => void
  onDeath?: (w: Walker) => void
  /** Hears every hit before it counts and may change it: armour, weak spots, a shield. Return the damage that is left. kind is what hurt() was given. */
  onHurt?: (w: Walker, damage: number, kind: string | undefined) => number
  data?: any
}

export class Walker {
  readonly position = new THREE.Vector3()
  readonly velocity = new THREE.Vector3()
  /** Metres walked. */
  distance: number
  speed: number; health: number; maxHealth: number
  dead = false
  /** Reached the end or was removed. */
  gone = false
  side: number
  readonly height: number; readonly radius: number
  data: any
  yaw = 0
  readonly collider: Collider
  private slowBy = 1; private slowLeft = 0; private stopLeft = 0; private back = 0; private flash = 0; private phase = Math.random() * TAU; private die = 0; private was = new THREE.Vector3(); private age = 0
  /** Set for walkers that are drawn as copies. */
  readonly body: Copy | null = null
  private legs: Copy[] = []; private member: CrowdMember | null = null
  constructor(private route: Route, private ctx: Ctx, private kind: Kind | null, private actor: Character | Creature | null, private o: SendOptions) {
    const k = kind?.o, s = o.scale ?? 1
    this.height = (k?.height ?? actor?.height ?? 1) * s; this.radius = (k?.radius ?? actor?.radius ?? 0.4) * s
    this.speed = o.speed ?? k?.speed ?? 2.5; this.health = this.maxHealth = o.health ?? k?.health ?? 80; this.distance = o.start ?? 0; this.data = o.data ?? {}
    this.side = o.side ?? ctx.rng.range(-0.5, 0.5) * Math.max(0, route.width - this.radius * 2.4)
    if (kind) {
      const c = o.tint !== undefined ? toColor(o.tint) : null
      if (kind.crowd) { this.member = kind.crowd.add({ scale: s, tint: c ?? undefined }); }
      else this.body = kind.body!.add({ scale: s, color: c ?? undefined })
      if (kind.legs) for (let i = 0; i < k!.hips!.length; i++) this.legs.push(kind.legs.add({ scale: s, color: c ?? undefined }))
    } else if (actor) { actor.object.rotation.reorder('YXZ'); ctx.scene.add(actor.object); ctx.smooth(actor.object) }
    this.collider = ctx.physics.add({ kind: 'capsule', at: [0, 0, 0], radius: this.radius, height: this.height, layer: 'enemy', solid: false, owner: this, tag: 'walker' })
    route.at(this.distance, this.side, this.position); this.yaw = route.yawAt(this.distance); this.pose(0)
  }
  /** 0 at the start, 1 at the end. */
  get progress() { return this.distance / this.route.length }
  /** Middle of the body. */
  center(out = new THREE.Vector3()) { return out.set(this.position.x, this.position.y + (this.kind?.o.hover ? 0 : this.height * 0.5), this.position.z) }
  /** Takes health. Returns true when it died. */
  hurt(amount: number, o: { from?: { x: number; z: number }; crit?: boolean; number?: boolean; /** What hurts it, for onHurt: 'fire', 'arrow'. */ kind?: string } = {}): boolean {
    if (this.dead || this.gone || !(amount > 0)) return false
    amount *= this.ctx.run.boost('damage')
    if (this.o.onHurt) { amount = this.o.onHurt(this, amount, o.kind); if (!(amount > 0)) return false }
    this.health -= amount; this.flash = 0.1; this.actor?.flash('#ffffff', 0.1); this.member?.flash()
    if (o.crit || o.number) this.ctx.fx.number(this.center(P).setY(this.position.y + this.height), amount, { big: o.crit, color: o.crit ? '#ffcf4a' : undefined })
    if (this.health > 0) return false
    this.dead = true; this.health = 0; this.collider.enabled = false; this.die = 0.24
    const c = this.center(new THREE.Vector3())
    this.ctx.fx.burst({ at: c, count: 9, color: '#fff3dc', color2: this.ctx.theme.accent, speed: 3.4, size: 0.2 * this.height + 0.08, grow: 0.1, life: 0.4, gravity: 6, drag: 2, shape: 'dot', glow: 0 })
    this.ctx.audio.play('kill', { at: c, volume: 0.55 })
    this.route.leave(this); this.member?.die()
    this.o.onDeath?.(this)
    return true
  }
  /** Walks at a share of its speed for some seconds. The strongest slow counts. */
  slow(share: number, seconds: number) { this.slowBy = this.slowLeft > 0 ? Math.min(this.slowBy, share) : share; this.slowLeft = Math.max(this.slowLeft, seconds) }
  stun(seconds: number) { this.stopLeft = Math.max(this.stopLeft, seconds) }
  /** Throws it back along the route, in metres. */
  knock(metres: number) { this.back = Math.max(this.back, metres * 7) }
  /** What decides how it goes on, as numbers, and back again: room.inStep sends it to somebody who comes late. */
  get state(): number[] { const cold = this.slowLeft > 0; return [this.distance, this.side, this.health, this.maxHealth, this.speed, cold ? this.slowBy : 1, cold ? this.slowLeft : 0, Math.max(0, this.stopLeft), this.back, this.kind?.o.hover ? this.age : 0] }
  set state(n: number[]) {
    [this.distance, this.side, this.health, this.maxHealth, this.speed, this.slowBy, this.slowLeft, this.stopLeft, this.back, this.age] = n as [number, number, number, number, number, number, number, number, number, number]
    this.route.at(this.distance, this.side, this.position); if (this.kind?.o.hover) this.position.y += this.kind.o.hover + Math.sin(this.age * 3 + this.side * 9) * 0.12
    this.yaw = this.route.yawAt(this.distance); this.pose(0)
  }
  /** Takes it away without a death. */
  remove() { if (!this.gone) { this.route.leave(this); this.dispose() } }

  step(dt: number): boolean {
    this.age += dt
    if (this.dead) { this.die -= dt; if (this.die <= 0) { this.dispose(); return false } this.pose(dt); return true }
    this.slowLeft -= dt; this.stopLeft -= dt; this.flash -= dt
    const v = (this.stopLeft > 0 ? 0 : this.speed * (this.slowLeft > 0 ? this.slowBy : 1)) - this.back
    this.back = damp(this.back, 0, 7, dt)
    this.distance = Math.max(0, this.distance + v * dt); this.phase += (Math.abs(v) * dt * TAU) / ((this.kind?.o.stride ?? 1.2) * (this.o.scale ?? 1))
    const was = this.was.copy(this.position)
    if (this.route.closed) this.distance %= this.route.length
    else if (this.distance >= this.route.length) { this.distance = this.route.length; this.route.leave(this); this.dispose(); this.o.onEnd?.(this); return false }
    this.route.at(this.distance, this.side, this.position)
    if (this.kind?.o.hover) this.position.y += this.kind.o.hover + Math.sin(this.age * 3 + this.side * 9) * 0.12
    this.velocity.subVectors(this.position, was).divideScalar(dt)
    this.yaw = dampAngle(this.yaw, this.route.yawAt(this.distance), 10, dt)
    this.collider.move(this.position.x, this.position.y - (this.kind?.o.hover ? this.height / 2 : 0), this.position.z)
    this.pose(dt)
    if (!this.route.held) this.bar()
    return true
  }
  /** Its health over its head, when some is missing. */
  bar() {
    if (this.health < this.maxHealth) this.route.bars.add(P.copy(this.position).setY(this.position.y + this.height * (this.kind?.o.hover ? 0.75 : 1) + 0.3), this.health / this.maxHealth, { width: 0.5 + this.radius })
  }
  private pose(dt: number) {
    const p = this.position
    if (this.actor) { const a = this.actor; a.object.position.copy(p); a.object.rotation.y = this.yaw; if (this.dead) a.object.scale.setScalar(Math.max(0.01, this.die / 0.24)); else a.move(this.velocity.x, this.velocity.z); a.update(dt); return }
    if (this.member) {
      const w = this.member; w.x = p.x; w.y = p.y; w.z = p.z; w.face = this.yaw
      if (!dt) w.yaw = this.yaw
      const cold = this.slowLeft > 0 && this.slowBy < 1
      if (cold !== this.cold) { this.cold = cold; if (cold) w.tint('#8cd9ff'); else w.tint(this.o.tint ?? '#ffffff') }
      return
    }
    const b = this.body!, s = this.o.scale ?? 1, k = this.kind!.o, fly = !!k.hover, hop = fly ? 0 : Math.abs(Math.sin(this.phase)) * 0.05 * s, roll = fly ? 0 : Math.sin(this.phase) * 0.07
    const pop = this.dead ? (this.die > 0.16 ? 1 + (0.24 - this.die) * 2.5 : (this.die / 0.16) * 1.2) : 1
    b.position.set(p.x, p.y + hop, p.z); b.rotation.set(fly ? 0.12 : 0.04, this.yaw, roll, 'YXZ'); b.scale.setScalar(s * pop)
    const hot = this.flash > 0 ? 3.2 : 1, cold = this.slowLeft > 0 && this.slowBy < 1
    const base = this.tint ??= b.color.clone()
    b.color.copy(base).multiplyScalar(hot); if (cold) { b.color.r *= 0.55; b.color.g *= 0.85; b.color.b *= 1.6 }
    this.legs.forEach((l, i) => {
      const h = k.hips![i]!, side = Math.sign(h[0]) || 1, a = this.phase + (fly ? 0 : ((i % 2) + (i >> 1)) * Math.PI)
      l.position.set(h[0], h[1], h[2]).multiplyScalar(s).applyQuaternion(b.quaternion).add(b.position)
      // Wings beat, legs swing.
      if (fly) l.quaternion.copy(b.quaternion).multiply(Q.setFromAxisAngle(Z, side * (1.45 + Math.sin(this.age * 22) * 0.6)))
      else l.quaternion.setFromAxisAngle(UP, this.yaw).multiply(Q.setFromAxisAngle(X, Math.sin(a) * 0.7))
      l.scale.setScalar(s * pop); l.color.copy(b.color)
    })
  }
  private tint: THREE.Color | null = null; private cold = false
  dispose() { if (this.gone) return; this.gone = true; this.collider.remove(); this.body?.remove(); for (const l of this.legs) l.remove(); this.actor?.dispose(); if (this.member?.alive) this.member.remove() }
}

export interface RouteOptions {
  width?: number
  /** Corner radius. Default: the width. */
  round?: number
  closed?: boolean
  /** How it is drawn. Default 'dirt'. */
  look?: 'dirt' | 'stone' | 'none'
  color?: ColorLike
  /** Creatures or people that will come, for example ['wolf', 'zombie']. Built with the level, so the first one causes no stutter. */
  kinds?: string[]
}

export class Route {
  readonly length: number
  readonly width: number
  readonly closed: boolean
  /** Set by room.inStep: a match moves this path with walk(), and the engine only draws it. */
  held = false
  /** Walkers that are alive. */
  readonly walkers: Walker[] = []
  private line: Float32Array; private yaw: Float32Array; private count: number; private kinds = new Map<string | WalkerKind, Kind>(); private mesh: THREE.Group | null = null; private list: Walker[] = []
  constructor(private ctx: Ctx, readonly bars: Bars, private copies: (draw: (s: Sculpt) => void) => Copies, points: readonly (Vec3 | Point)[], o: RouteOptions = {}) {
    if (points.length < 2) throw new Error('ctx.path needs at least 2 points')
    const p = points.map((x): Vec3 => { const v = toVec(x as Vec3); return [v.x, v.y, v.z] })
    this.width = o.width ?? 2; this.closed = o.closed ?? false
    const s = smoothLine(p, o.round ?? this.width, this.closed)
    this.line = s.line; this.length = s.length; this.count = s.count; this.yaw = new Float32Array(s.count + 1)
    // Flat points lie on the ground, whatever its shape.
    if (p.every((x) => x[1] === 0)) for (let i = 0; i <= this.count; i++) { const y = ctx.physics.groundAt(this.line[i * 3]!, this.line[i * 3 + 2]!); if (y > -Infinity) this.line[i * 3 + 1] = y }
    for (let i = 0; i <= this.count; i++) { const a = Math.max(0, i - 1), b = Math.min(this.count, i + 1); this.yaw[i] = Math.atan2(this.line[b * 3]! - this.line[a * 3]!, this.line[b * 3 + 2]! - this.line[a * 3 + 2]!) }
    if (o.look !== 'none') this.draw(o)
    for (const k of o.kinds ?? []) this.prepare(k, undefined, true)
  }
  /** Point some metres along the route. side is metres to the left (+) or right (-). */
  at(distance: number, side = 0, out = new THREE.Vector3()) {
    const f = clamp(distance / this.length) * this.count, i = Math.min(this.count - 1, Math.floor(f)), t = f - i, l = this.line, k = i * 3
    out.set(l[k]! + (l[k + 3]! - l[k]!) * t, l[k + 1]! + (l[k + 4]! - l[k + 1]!) * t, l[k + 2]! + (l[k + 5]! - l[k + 2]!) * t)
    if (side) { const y = this.yawAt(distance); out.x += Math.cos(y) * side; out.z -= Math.sin(y) * side }
    return out
  }
  /** Point at a share of the route, 0 to 1. */
  point(u: number, side = 0, out = new THREE.Vector3()) { return this.at(u * this.length, side, out) }
  yawAt(distance: number) { return this.yaw[Math.round(clamp(distance / this.length) * this.count)]! }
  heading(u: number) { return this.yawAt(u * this.length) }
  /** Closest point: { distance, progress }. distance <= width / 2 is on the path. */
  nearest(x: number, z: number) {
    let best = Infinity, at = 0
    for (let i = 0; i <= this.count; i++) { const d = (this.line[i * 3]! - x) ** 2 + (this.line[i * 3 + 2]! - z) ** 2; if (d < best) { best = d; at = i } }
    return { distance: Math.sqrt(best), progress: at / this.count }
  }

  private prepare(kind: string | WalkerKind, color?: ColorLike, keep = false): Kind {
    const key = typeof kind === 'string' ? `${kind}${color ?? ''}` : kind
    let k = this.kinds.get(key)
    if (k && !k.crowd?.full) return k
    // More than one crowd can hold: the full one stays, a second one takes the rest.
    if (k) for (const [other, x] of this.kinds) if (x.of === key && !x.crowd!.full) return this.kinds.get(other)!
    const more = k !== undefined
    // A look or creature the game made itself goes before the ready-made walker of that name.
    if (typeof kind === 'string' && (!(NAMES as readonly string[]).includes(kind) || kind in LOOKS || kind in CREATURES)) {
      const crowd = new Crowd(kind, CROWD, { colors: color === undefined ? undefined : { main: color } })
      crowd.byEngine = crowd.steady = true; this.ctx.scene.add(crowd.object)
      k = { o: { draw() {}, height: crowd.height, radius: crowd.radius, hover: crowd.air ? 1.7 : undefined }, body: null, legs: null, crowd, keep }
      if (more) { k.of = key; k.keep = false; this.kinds.set(`${String(key)}#${this.kinds.size}`, k); return k }
    } else { const m = typeof kind === 'string' ? walkerKind(kind as WalkerName, color, this.ctx.theme.accent) : kind; k = { o: m, body: this.copies(m.draw), legs: m.leg && m.hips?.length ? this.copies(m.leg) : null, crowd: null, keep: false } }
    this.kinds.set(key, k)
    return k
  }
  /** Puts a walker on the route. kind is a ready name, any creature or look ('wolf', 'zombie'), your own model, or a humanoid() or creature() for a boss. */
  send(kind: WalkerName | (string & {}) | WalkerKind | Character | Creature = 'grunt', o: SendOptions & { color?: ColorLike } = {}): Walker {
    let w: Walker
    if (kind instanceof Character || kind instanceof Creature) w = new Walker(this, this.ctx, null, kind, o)
    else w = new Walker(this, this.ctx, this.prepare(kind, o.color), null, o)
    this.walkers.push(w); this.list.push(w)
    return w
  }
  leave(w: Walker) { const i = this.walkers.indexOf(w); if (i >= 0) this.walkers.splice(i, 1) }
  /** One walker within range of a point: the 'first' on the route, the 'last', the 'strong' one or the 'near' one. */
  pick(p: { x: number; z: number }, range = Infinity, how: 'first' | 'last' | 'strong' | 'near' = 'first'): Walker | null {
    let best: Walker | null = null, score = -Infinity
    for (const w of this.walkers) {
      const d = Math.hypot(w.position.x - p.x, w.position.z - p.z)
      if (d > range + w.radius) continue
      const s = how === 'first' ? w.distance : how === 'last' ? -w.distance : how === 'strong' ? w.health : -d
      if (s > score) { score = s; best = w }
    }
    return best
  }
  /** Damage around a point, weaker toward the edge. each runs for every walker that was hit. Returns how many. */
  blast(at: { x: number; z: number }, radius: number, damage: number, each?: (w: Walker) => void) {
    let n = 0
    for (let i = this.walkers.length - 1; i >= 0; i--) { const w = this.walkers[i]!, d = Math.hypot(w.position.x - at.x, w.position.z - at.z); if (d > radius + w.radius) continue; n++; each?.(w); w.hurt(damage * (1 - 0.5 * clamp(d / radius))) }
    return n
  }
  step(dt: number) {
    if (this.held) for (const w of this.walkers) w.bar(); else this.walk(dt)
    for (const k of this.kinds.values()) k.crowd?.tick(dt)
  }
  /** Everybody goes on for so many seconds. Only for games that are played in step. */
  walk(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) { const w = this.list[i]!; if (w.gone || !w.step(dt)) { const j = this.list.indexOf(w); if (j >= 0) this.list.splice(j, 1) } }
  }

  /** Trodden earth, or a darker shade of the ground where the ground itself is sandy. */
  private tone(stone: boolean) {
    const g = toColor(this.ctx.theme.ground), c = toColor(stone ? '#b4aea4' : '#cfa368')
    return Math.abs(g.r - c.r) + Math.abs(g.g - c.g) + Math.abs(g.b - c.b) < 0.42 ? shade(g, -0.34) : c
  }
  private draw(o: RouteOptions) {
    const s = new Sculpt(), stone = o.look === 'stone', c = toColor(o.color ?? this.tone(stone)), edge = shade(c, -0.3), w = this.width / 2, rng = new Rng(17), rock = shade(mix(c, '#b9b6b0', 0.65), 0.1)
    const rows = [[w + 0.32, -0.05, edge], [w + 0.08, 0.055, edge], [w - 0.18, 0.04, c], [0, 0.05, c], [-w + 0.18, 0.04, c], [-w - 0.08, 0.055, edge], [-w - 0.32, -0.05, edge]] as const, pos: number[] = [], idx: number[] = [], col: THREE.Color[] = [], q = new THREE.Vector3()
    const steps = Math.ceil(this.length / 0.5)
    for (let i = 0; i <= steps; i++) {
      const d = (i / steps) * this.length, wob = this.closed ? 0 : Math.sin(d * 1.7) * 0.05 + Math.sin(d * 0.63) * 0.07
      for (const [side, y, k] of rows) { this.at(d, side + Math.sign(side) * wob, q); pos.push(q.x, q.y + y, q.z); col.push(k) }
      if (i) for (let j = 0; j < rows.length - 1; j++) { const a = (i - 1) * rows.length + j, b = a + rows.length; idx.push(a, a + 1, b + 1, a, b + 1, b) }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
    if (g.getAttribute('normal').getY(3) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]!; idx[i + 1] = idx[i + 2]!; idx[i + 2] = t } g.setIndex(idx); g.computeVertexNormals() }
    const name: SurfaceName = stone ? 'concrete' : 'sand'
    s.geometry(g, { surface: name, shade: 0, rough: 0.95 }); g.dispose()
    // Small stones along both edges, so the path reads from far away.
    for (let d = 0.5; d < this.length - 0.4; d += rng.range(0.7, 1.9)) for (const k of [1, -1]) if (rng.chance(0.62)) { const z = rng.range(0.16, 0.36); this.at(d, k * (w + rng.range(0.08, 0.34)), q); s.rock([z, z * 0.8, z * 1.15], { at: [q.x, q.y + z * 0.12, q.z], seed: rng.int(1, 40), detail: 1, color: shade(rock, rng.range(-0.1, 0.12)) }) }
    const m = (this.mesh = s.mesh()), t = m.children[0] as THREE.Mesh, a = t.geometry.getAttribute('color')
    for (let i = 0; i < col.length; i++) a.setXYZ(i, col[i]!.r, col[i]!.g, col[i]!.b)
    t.castShadow = false; this.ctx.scene.add(m)
  }
  /** Takes all walkers away. */
  reset() {
    this.held = false
    for (const w of [...this.list]) w.dispose()
    this.list.length = this.walkers.length = 0
    for (const [key, k] of this.kinds) { if (k.crowd && k.keep) { k.crowd.clear(); continue } k.body?.dispose(); k.legs?.dispose(); k.crowd?.dispose(); this.kinds.delete(key) }
  }
  dispose() {
    this.reset()
    for (const k of this.kinds.values()) k.crowd?.dispose()
    this.kinds.clear()
    if (this.mesh) { this.mesh.removeFromParent(); this.mesh.traverse((m) => (m as THREE.Mesh).geometry?.dispose()) }
  }
}
