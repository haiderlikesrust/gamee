import * as THREE from 'three'
import { angleDelta, clamp, damp, shade, TAU, toColor, type ColorLike, type Vec3 } from './math'
import { clayMaterial, type ClayMaterial } from './materials'
import type { VehicleModel } from './models'
import { drawWheel, Motion, rigColors, RigSculpt, type JointDefs, type RigColors } from './rig'
import type { ShapeOptions } from './sculpt'

// Vehicles beyond the racing ones. Each is one skinned mesh in one draw call:
// wheels, turrets, rotors and flames are bones.

export type VehicleColors = Partial<Record<keyof RigColors, ColorLike>> & { metal?: ColorLike }
/** What the driver does right now. Only speed is needed. */
export interface DriveState {
  /** Metres per second forward. */
  speed: number
  /** -1 to 1, positive is left. */
  steer?: number
  lean?: number
  /** 0 to 1: flames, rotors and exhaust. Default: from the speed. */
  throttle?: number
  boosting?: boolean
  /** Radians, positive is nose up: moves the tail flaps. */
  pitch?: number
}
/** Where things sit on a finished drawing. */
export interface Marks {
  seat: Vec3
  /** Pose for a humanoid in the seat. */
  pose?: 'drive' | 'sit' | 'ride'
  exhausts?: Vec3[]
  /** Gun ends: place and bone. */
  tips?: [Vec3, string][]
  /** Turning wheels: bone, radius, how far it steers. */
  wheels?: [string, number, number?][]
  /** Bone, axis, radians per second at full power, and how much of that is kept standing still. */
  rotors?: [string, 'x' | 'y' | 'z', number, number?][]
  flames?: string[]
}
export interface VehicleDef {
  colors: RigColors | Record<keyof RigColors, string>
  /** Rolls outward in corners (1) or leans in like a bike (-3). 0: never. */
  roll?: number
  /** Shaking engine on the ground. */
  rumble?: number
  draw(s: RigSculpt, C: RigColors): Marks
  /** Extra motion on top of wheels, rotors and flames. */
  pose?(m: Motion, v: VehicleRig): void
}
export const VEHICLES: Record<string, VehicleDef> = {}
/** Adds your own vehicle: vehicle(kind) then builds it. */
export function defineVehicle(kind: string, def: VehicleDef) { VEHICLES[kind] = def; return def }

const cache = new Map<string, { geo: THREE.BufferGeometry; names: string[]; defs: JointDefs; marks: Marks; size: THREE.Vector3; mid: THREE.Vector3 }>()
const X = new THREE.Vector3()

export class VehicleRig implements VehicleModel {
  /** Underside of the wheels, skids or hull at y = 0. Boats: y = 0 is the water line. Faces +Z. */
  readonly object = new THREE.Group()
  readonly body: THREE.Group
  readonly wheels: THREE.Object3D[]
  readonly seat = new THREE.Object3D()
  readonly exhausts: THREE.Object3D[]
  readonly tips: THREE.Object3D[]
  readonly tip: THREE.Object3D | null
  readonly turret: THREE.Object3D | null
  readonly barrel: THREE.Object3D | null
  readonly bones: Record<string, THREE.Bone> = {}
  readonly material: ClayMaterial
  readonly mesh: THREE.SkinnedMesh
  readonly kind: string
  /** Metres: X, Y and Z of the standing model. */
  readonly width: number; readonly height: number; readonly length: number
  /** Half the smaller side: a fair collision radius. */
  readonly radius: number
  /** 'drive', 'sit' or 'ride': how a humanoid belongs in the seat. */
  readonly seatPose: 'drive' | 'sit' | 'ride'
  /** Turns the flashing lights of a patrol car on and off. */
  siren = true
  speed = 0; steer = 0; throttle = 0; boost = 0
  private readonly motion: Motion; private readonly def: VehicleDef; private readonly marks: Marks
  private lean = 0; private dive = 0; private last = 0; private kickV = 0; private kick = 0; private flashLeft = 0; private flashFor = 1; private peak = 1
  private readonly spins: Float32Array; private aimYaw = 0; private aimPitch = 0; private aiming = false

  constructor(kind: string, def: VehicleDef, colors: VehicleColors = {}) {
    this.kind = kind; this.def = def
    const C = rigColors(colors, def.colors), key = kind + Object.values(C).map((c) => c.getHexString()).join()
    let g = cache.get(key)
    if (!g) {
      const s = new RigSculpt(0.8).paint({ rough: 0.38, shade: 0.12, bone: 'body' }), marks = def.draw(s, C), geo = s.build()
      geo.computeBoundingBox()
      g = { geo, names: s.boneNames, defs: s.defs, marks, size: geo.boundingBox!.getSize(new THREE.Vector3()), mid: geo.boundingBox!.getCenter(new THREE.Vector3()) }
      cache.set(key, g)
    }
    this.marks = g.marks
    for (const [n, d] of Object.entries(g.defs)) { const b = new THREE.Bone(); b.name = n; b.rotation.order = 'YXZ'; b.position.set(...d.at); this.bones[n] = b; (d.parent ? this.bones[d.parent]! : this.object).add(b) }
    this.material = clayMaterial()
    this.mesh = new THREE.SkinnedMesh(g.geo, this.material)
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.userData.sharedGeometry = true; this.mesh.userData.ownMaterial = true
    this.object.add(this.mesh); this.object.updateMatrixWorld(true)
    this.mesh.bind(new THREE.Skeleton(g.names.map((n) => this.bones[n]!)), new THREE.Matrix4())
    this.mesh.boundingSphere = new THREE.Sphere(g.mid.clone(), g.size.length() * 0.62)
    this.body = this.bones.body as unknown as THREE.Group
    const put = (at: Vec3, bone: string) => { const o = new THREE.Object3D(); o.position.set(...at); this.bones[bone]!.worldToLocal(o.position); this.bones[bone]!.add(o); return o }
    this.seat = put(g.marks.seat, 'body'); this.seatPose = g.marks.pose ?? 'drive'
    this.exhausts = (g.marks.exhausts ?? []).map((p) => put(p, 'body')); this.tips = (g.marks.tips ?? []).map(([p, b]) => put(p, b)); this.tip = this.tips[0] ?? null
    this.wheels = (g.marks.wheels ?? []).map(([n]) => this.bones[n]!); this.turret = this.bones.turret ?? null; this.barrel = this.bones.barrel ?? null
    this.width = g.size.x; this.height = g.mid.y + g.size.y / 2; this.length = g.size.z; this.radius = Math.min(g.size.x, g.size.z) / 2
    this.spins = new Float32Array((g.marks.wheels?.length ?? 0) + (g.marks.rotors?.length ?? 0))
    this.motion = new Motion(this.bones, g.defs)
    this.object.userData.smooth = true
    this.update(0, { speed: 0 })
  }

  /** Turns the turret toward a world yaw and tips the barrel (radians, positive is up). Call it every update. */
  aim(yaw: number, pitch = 0) { this.aiming = true; this.aimYaw = yaw; this.aimPitch = pitch; return this }
  /** Recoil. 1 is a tank shell, 0.2 a machine gun. */
  fire(strength = 1) { this.kickV += 7 * strength; return this }
  flash(color: ColorLike = '#ffffff', seconds = 0.12, strength = 0.85) { const c = toColor(color); this.material.flash.value.set(c.r, c.g, c.b, strength); this.peak = strength; this.flashLeft = this.flashFor = seconds; return this }

  update(dt: number, o: DriveState) {
    const m = this.motion, { def, marks } = this, on = dt > 0
    m.t += dt; m.dt = dt
    if (on) this.dive = damp(this.dive, clamp((o.speed - this.last) / dt, -14, 14), 6, dt)
    this.last = this.speed = o.speed
    const fast = Math.min(1, Math.abs(o.speed) / 12), steer = o.steer ?? 0
    this.steer = damp(this.steer, steer, 10, dt); this.throttle = damp(this.throttle, clamp(o.throttle ?? fast), 6, dt); this.boost = damp(this.boost, o.boosting ? 1 : 0, 8, dt)
    this.lean = damp(this.lean, o.lean ?? steer * Math.min(1, Math.abs(o.speed) / 16), 7, dt)
    this.kickV += (-this.kick * 260 - this.kickV * 24) * dt; this.kick += this.kickV * dt
    const roll = def.roll ?? 0, rumble = def.rumble ?? 0
    m.shift('body', 0, rumble * (Math.sin(m.t * 47) * 0.0025 + Math.sin(m.t * 31) * 0.004 * fast), 0).rot('body', roll ? -this.dive * 0.0035 * Math.min(1, Math.abs(roll)) - (this.barrel ? this.kick * 0.12 : 0) : 0, 0, this.lean * roll * 0.07)
    let i = 0
    if (marks.wheels) for (const [n, r, turn] of marks.wheels) { const a = (this.spins[i] = (this.spins[i]! + (o.speed * dt) / r) % TAU), b = this.bones[n]!; i++; b.rotation.set(a, turn ? this.steer * turn : 0, 0) }
    if (marks.rotors) for (const [n, axis, rate, idle] of marks.rotors) { const k = idle ?? 0.5, a = (this.spins[i] = (this.spins[i]! + rate * (k + (1 - k) * this.throttle) * dt) % TAU); i++; this.bones[n]!.rotation[axis] = a }
    if (marks.flames) for (const [q, n] of marks.flames.entries()) { const k = this.throttle * 0.75 + this.boost * 0.9, f = k * (1 + Math.sin(m.t * 53 + q * 2) * 0.09 + Math.sin(m.t * 91 + q) * 0.06), w = Math.min(1, k * 2) * (0.85 + this.boost * 0.25); m.scale(n, Math.max(0.001, w), Math.max(0.001, w), Math.max(0.001, f)) }
    if (this.aiming && this.turret) {
      const e = this.object.matrixWorld.elements, turn = 2.6 * dt, hull = Math.atan2(e[8]!, e[10]!), r = this.turret.rotation
      r.y += clamp(angleDelta(r.y, this.aimYaw - hull), -turn, turn)
      if (this.barrel) this.barrel.rotation.x = damp(this.barrel.rotation.x, -clamp(this.aimPitch, -0.14, 0.7), 9, dt)
    }
    if (this.barrel) this.barrel.position.z = m.defs.barrel!.at[2] - Math.max(0, this.kick) * 1.3
    def.pose?.(m, this)
    if (this.flashLeft > 0) { this.flashLeft = Math.max(0, this.flashLeft - dt); this.material.flash.value.w = this.peak * (this.flashLeft / this.flashFor) }
  }
  /** Turns once with the wheels: rods, tracks. Radians or metres travelled, wrapped by you. */
  spin(i: number) { return this.spins[i] ?? 0 }
  dispose() { this.object.removeFromParent(); this.material.dispose(); this.mesh.skeleton.dispose() }
}

// ---- Shared parts -----------------------------------------------------------

/** Body section across the vehicle: [z, underside, top, half width, squareness]. */
export type Row = readonly [number, number, number, number, number?]
/** flat closes the ends straight instead of rounded. */
export const hull = (s: RigSculpt, rows: readonly Row[], o: ShapeOptions & { seg?: number; n?: number; flat?: boolean }, x = 0) => s.loft((o.flat ? [shut(rows[0]!, -0.04, 0.12), shut(rows[0]!, -0.025, 0.72), ...rows, shut(rows[rows.length - 1]!, 0.025, 0.72), shut(rows[rows.length - 1]!, 0.04, 0.12)] : rows).map(([z, lo, hi, w, n]) => ({ at: [x, (lo + hi) / 2, z] as Vec3, w, d: (hi - lo) / 2, n: n ?? o.n ?? 3.4 })), { seg: 22, ...o })
const shut = ([z, lo, hi, w, n]: Row, by: number, k: number): Row => { const m = (lo + hi) / 2, h = ((hi - lo) / 2) * k; return [z + by, m - h, m + h, w * k, n] }
export const RUBBER = '#26272d', GLASS = '#2b3a4d'
export const glass = { color: GLASS, rough: 0.08, shade: 0, metal: 0.2 }

export interface WheelSpot { z: number; r: number; w: number; /** Half width of the body there: the wheel stands just outside it. */ half: number; steer?: number; arch?: ColorLike | false; lugs?: number; hub?: ColorLike; name?: string; parent?: string | null }
/** A wheel on both sides, with the dark arch and its rim. Returns the entries for Marks.wheels. */
export function wheels(s: RigSculpt, C: RigColors, spots: readonly WheelSpot[]): [string, number, number?][] {
  const out: [string, number, number?][] = []
  spots.forEach((p, i) => s.mirror((q) => {
    const n = `${p.name ?? 'wheel'}${i}${q > 0 ? 'L' : 'R'}`, x = p.half + 0.04 - p.w / 2
    s.joint(n, [q * x, p.r, p.z], p.parent ?? null); out.push([n, p.r, p.steer ?? 0])
    drawWheel(s, [q * x, p.r, p.z], p.r, p.w, { bone: n, hub: p.hub ?? C.trim, spokes: C.dark, ...(p.lugs && { lugs: p.lugs }) })
    if (p.arch === false) return
    s.cylinder(p.r * 1.17, p.r * 1.17, p.w, { at: [q * (p.half + 0.012 - p.w / 2), p.r * 1.04, p.z], rot: [0, 0, Math.PI / 2], color: '#1c1d23', rough: 0.9, seg: 20, round: 0 })
    s.group({ at: [q * p.half, p.r * 1.04, p.z], rot: [0, Math.PI / 2, 0] }, () => s.torus(p.r * 1.22, p.r * 0.1, { rot: [Math.PI / 2, 0, 0], arc: 0.5, color: p.arch || shade(C.main, -0.08), seg: 14 }))
  }))
  return out
}
/** Lamps on both sides. */
export const lamps = (s: RigSculpt, x: number, y: number, z: number, size: Vec3, color: ColorLike, glow = 2.4, turn = 0) => s.mirror((q) => s.ball(size, { at: [q * x, y, z], rot: [0, q * turn, 0], color, glow, shade: 0, seg: 12 }))
export const WHITE = '#fff4d6', RED = '#ff4a3f'
/** Flame behind a nozzle. Its bone scales with the throttle. */
export function flame(s: RigSculpt, name: string, at: Vec3, r: number, length: number, color: ColorLike) {
  s.joint(name, at)
  s.loft([{ at, w: r * 0.7 }, { at: [at[0], at[1], at[2] - length * 0.2], w: r }, { at: [at[0], at[1], at[2] - length * 0.6], w: r * 0.6 }, { at: [at[0], at[1], at[2] - length], w: r * 0.06 }], { color, glow: 3.6, bone: name, seg: 12, shade: 0 })
  s.loft([{ at: [at[0], at[1], at[2] + 0.01], w: r * 0.75 }, { at: [at[0], at[1], at[2] - length * 0.12], w: r * 0.55 }, { at: [at[0], at[1], at[2] - length * 0.5], w: r * 0.05 }], { color: '#fff6da', glow: 5, bone: name, seg: 10, shade: 0 })
}
/** Blades on a spinning bone, flat to the axis. */
export function blades(s: RigSculpt, name: string, at: Vec3, axis: 'y' | 'z' | 'x', count: number, length: number, chord: number, color: ColorLike, o: { tip?: ColorLike; hub?: number; parent?: string; twist?: number } = {}) {
  s.joint(name, at, o.parent ?? 'body')
  const rot: Vec3 = axis === 'z' ? [Math.PI / 2, 0, 0] : axis === 'x' ? [0, 0, Math.PI / 2] : [0, 0, 0], h = o.hub ?? chord * 0.6, tw = o.twist ?? 0.3
  s.group({ at, rot }, () => {
    for (let i = 0; i < count; i++) s.group({ rot: [0, (i / count) * TAU, 0] }, () => {
      s.group({ rot: [tw, 0, 0] }, () => { s.slab([[h * 0.6, 0, 0, chord * 0.3, chord * 0.16], [length * 0.3, 0, 0, chord * 0.5, chord * 0.12], [length * 0.86, 0, 0, chord * 0.42, chord * 0.08]], { color, bone: name, seg: 8 }); s.slab([[length * 0.85, 0, 0, chord * 0.42, chord * 0.085], [length, 0, 0, chord * 0.24, chord * 0.05]], { color: o.tip ?? color, bone: name, seg: 8 }) })
    })
  })
}
/** Cloth with a belly, seen from both sides: sails and flags. Hangs from its top edge, facing +Z. */
export function sail(s: RigSculpt, w: number, h: number, belly: number, o: ShapeOptions & { top?: number; skew?: number }) {
  const nx = 6, ny = 5, pos: number[] = [], idx: number[] = []
  for (let side = 0; side < 2; side++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const u = i / nx - 0.5, v = j / ny, k = (o.top ?? 1) + (1 - (o.top ?? 1)) * v; pos.push(u * w * k + (o.skew ?? 0) * (1 - v), -v * h, belly * Math.cos(u * Math.PI) * Math.sin(Math.min(1, v * 1.1) * Math.PI * 0.72) + (side ? 0 : 0.02)) }
  const n = (nx + 1) * (ny + 1)
  for (let side = 0; side < 2; side++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = side * n + j * (nx + 1) + i, b = a + nx + 1; if (side) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
  s.geometry(g, o); g.dispose()
}
export { shade, TAU }
