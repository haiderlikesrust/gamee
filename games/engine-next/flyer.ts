import * as THREE from 'three'
import { angleDelta, approach, clamp, damp, dampAngle, direction, lerp, smooth, type ColorLike } from './math'
import { leadPoint, Machine, type MachineOptions, type MachineState, type Prey } from './machine'
import type { Trail } from './fx'
import { Reticle } from './reticle'
import type { Ctx } from './types'

// Planes, spaceships and hovering craft. yaw and pitch are where the pilot
// looks, the nose follows as fast as the craft can turn.

export type FlyerMode = 'plane' | 'space' | 'hover'
export interface FlyerOptions extends MachineOptions {
  /** 'plane' always moves forward over the ground. 'space' can stop. 'hover' moves like a drone or helicopter. */
  mode?: FlyerMode
  /** Normal speed, metres per second. */
  speed?: number
  /** Speed while boosting. */
  top?: number
  /** Turning, radians per second. */
  turn?: number
  /** Half size of the world, or [xMin, zMin, xMax, zMax]. The craft turns back at the edge. */
  area?: number | [number, number, number, number]
  /** Highest and lowest height. The ground is always a limit for planes. */
  ceiling?: number
  floor?: number
  /** Help with aiming, 0 to 1. */
  assist?: number
  /** Speed and boost numbers on the HUD. */
  gauges?: boolean
  camera?: { distance?: number; height?: number; fov?: number }
  trail?: ColorLike | false
}

const MODES: Record<FlyerMode, { speed: number; top: number; turn: number; slide: number; bank: number; ceiling: number; floor: number }> = {
  plane: { speed: 42, top: 76, turn: 1.3, slide: 5.5, bank: 1.15, ceiling: 170, floor: -1e4 },
  space: { speed: 40, top: 92, turn: 1.6, slide: 2.8, bank: 0.8, ceiling: 160, floor: -160 },
  hover: { speed: 17, top: 28, turn: 3, slide: 2.6, bank: 0.34, ceiling: 70, floor: -1e4 },
}
const LOOK = 1.25, BAND = 60
const C = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3(), T = new THREE.Vector3(), P = new THREE.Vector3(), M = new THREE.Vector3(), E = new THREE.Euler(), Q = new THREE.Quaternion()

export class Flyer extends Machine {
  override readonly capture = true
  readonly mode: FlyerMode
  cruise: number; topSpeed: number; turnRate: number; assist: number; ceiling: number; floor: number
  readonly area: [number, number, number, number]
  /** Boost left, 0 to 1. Refills by itself. */
  fuel = 1
  boosting = false
  /** Seconds left of a barrel roll. Nothing hurts at its start. */
  rolling = 0
  /** Enemy near the crosshair, and the point to shoot at to hit it. */
  target: Prey | null = null
  readonly lead = new THREE.Vector3()
  /** Direction the nose points. */
  noseYaw: number; nosePitch = 0; roll = 0
  onRoll: (() => void) | null = null
  gauges: boolean
  private slide: number; private bank: number
  private pace: number; private rateY = 0; private rateP = 0; private side = 1; private throttle = 0; private turn = 0; private climb = 0; private want = false; private rest = 0; private crashT = 0; private warnT = 0; private pickT = 0; private avoid = 0; private avoidSide = 1; private seen = false
  private phaseT = 0; private breaking = false; private wobble = Math.random() * 9; private gone2 = false
  private camYaw: number; private camPitch = 0; private camDist: number; private camHigh: number; private camFov: number; private fovNow: number; private lag = new THREE.Vector3(); private camAt = new THREE.Vector3()
  private tipL = new THREE.Object3D(); private tipR = new THREE.Object3D(); private tail: THREE.Object3D[]; private wings: Trail[] = []; private trailColor: ColorLike | false; private jets: Trail[] = []; private jetsHot = false; private marks: Reticle | null = null; private prop: THREE.Object3D | null
  private state: MachineState = { speed: 0, steer: 0, throttle: 0, boosting: false, turret: 0, pitch: 0, grounded: false }

  constructor(ctx: Ctx, o: FlyerOptions) {
    super(ctx, o, 1.4, 1.4, o.mode === 'hover' ? 'hum' : 'engine')
    const m = MODES[(this.mode = o.mode ?? 'plane')], k = this.driven ? 1 : 0.82, s = this.size
    this.cruise = this.pace = o.speed ?? m.speed * (this.driven ? 1 : 0.92); this.topSpeed = o.top ?? Math.max(m.top * k, this.cruise * 1.5); this.turnRate = o.turn ?? m.turn * k
    this.slide = m.slide; this.bank = m.bank; this.assist = o.assist ?? 0.6; this.ceiling = o.ceiling ?? m.ceiling; this.floor = o.floor ?? m.floor; this.gauges = o.gauges ?? true
    const a = o.area ?? 420; this.area = typeof a === 'number' ? [-a, -a, a, a] : a
    this.middle = this.bottom + s.y * 0.5
    this.fit(o.radius ?? clamp((s.x + s.z) * 0.42, 0.7, 4), o.height)
    this.noseYaw = this.camYaw = this.yaw
    if (this.mode === 'hover') this.pace = 0
    const root = this.model.object
    this.tipL.position.set(s.x * 0.96, this.middle, -s.z * 0.15); this.tipR.position.set(-s.x * 0.96, this.middle, -s.z * 0.15); root.add(this.tipL, this.tipR)
    this.tail = this.model.exhausts ?? []
    if (!this.tail.length) { const t = new THREE.Object3D(); t.position.set(0, this.middle, -s.z); root.add(t); this.tail = [t] }
    this.prop = this.model.update ? null : (root.getObjectByName('propeller') ?? null)
    this.trailColor = o.trail ?? '#ffffff'
    this.camDist = o.camera?.distance ?? s.z * 3.1 + s.x * 0.9 + 2; this.camHigh = o.camera?.height ?? this.camDist * 0.24; this.camFov = this.fovNow = o.camera?.fov ?? 62
    if (this.driven) this.buttons()
    this.snap()
  }
  /** On-screen buttons, called when a person takes the controls. */
  private buttons() {
    const { input } = this.ctx
    input.bind('fire', { touch: 'Fire', big: true }).bind('boost', { touch: 'Boost' })
    if (this.mode === 'hover') input.bind('jump', { touch: 'Up' }).bind('crouch', { touch: 'Down' }); else input.bind('dodge', { touch: 'Roll' })
  }
  protected override snap() { this.noseYaw = this.camYaw = this.yaw; this.nosePitch = this.camPitch = this.pitch; this.rateY = this.rateP = this.roll = 0; this.lag.set(0, 0, 0); if (this.mode !== 'hover') direction(this.yaw, this.pitch, this.velocity).multiplyScalar(this.pace); this.place(); this.camAt.set(0, 0, 0) }
  protected override syncCollider() { const y = (this.middle || 1) - this.radius; this.collider.move(this.position.x, this.position.y + y, this.position.z) }
  /** Speed along the nose. */
  get speed() { return this.pace }
  set speed(v: number) { this.pace = v }

  /** Flies a computer craft. All values -1 to 1: throttle, turn (right is positive), climb. */
  control(throttle: number, turn: number, climb = 0, boost = false) { this.throttle = clamp(throttle, -1, 1); this.turn = clamp(turn, -1, 1); this.climb = clamp(climb, -1, 1); this.want = boost }
  /** Points the pilot at a place in the world. Works for bots and for the player's own craft. */
  flyTo(p: THREE.Vector3, o: { throttle?: number; boost?: boolean } = {}) {
    P.copy(p).sub(this.center(C)); const l = P.length()
    this.yaw = Math.atan2(P.x, P.z); this.pitch = clamp(Math.asin(clamp(P.y / (l || 1), -1, 1)), -LOOK, LOOK)
    if (!this.driven) this.control(o.throttle ?? (this.mode === 'hover' ? clamp(l / 12) : 0), 0, this.mode === 'hover' ? clamp((p.y - this.position.y) / 6, -1, 1) : 0, o.boost ?? false)
    return l
  }
  /** Chases something (default: the nearest enemy) and breaks off now and then. Returns true when a shot would hit: then call fire(). skill 0 to 1. */
  hunt(t: Prey | null = this.nearestFoe(), o: { range?: number; skill?: number; keep?: number } = {}): boolean {
    if (!t || t.dead || this.dead) { if (!this.driven) this.control(0, 0.25); return false }
    const dt = this.ctx.time.dt, skill = o.skill ?? 0.6, range = o.range ?? (this.mode === 'hover' ? 45 : 190), from = this.center(M), to = t.center ? t.center(T) : T.copy(t.position)
    const d = from.distanceTo(to)
    this.phaseT -= dt; this.wobble += dt
    leadPoint(from, to, t.velocity, this.shotSpeed, N)
    if (this.mode === 'hover') {
      const keep = o.keep ?? range * 0.5, up = clamp((to.y + 3 - from.y) / 5, -1, 1)
      this.flyTo(N, { throttle: clamp((d - keep) / 8, -1, 1) })
      if (!this.driven) this.control(clamp((d - keep) / 8, -1, 1), Math.sin(this.wobble * 0.7) * 0.8, up)
      return d < range && Math.abs(angleDelta(this.noseYaw, this.yaw)) < 0.12
    }
    if (this.phaseT <= 0) { this.breaking = !this.breaking && d < range; this.phaseT = this.breaking ? lerp(3.4, 1.8, skill) : lerp(5, 9, skill); if (this.breaking) { this.avoidSide = Math.random() < 0.5 ? -1 : 1 } }
    if (d < 16 + this.radius * 5 && !this.breaking) { this.breaking = true; this.phaseT = 2; this.avoidSide = Math.random() < 0.5 ? -1 : 1 }
    if (this.breaking) {
      P.subVectors(from, to).setY(0).normalize(); P.set(from.x + P.x * 80 + P.z * 70 * this.avoidSide, clamp(from.y + 18, this.floor + 20, this.ceiling - 25), from.z + P.z * 80 - P.x * 70 * this.avoidSide)
      this.flyTo(T.copy(P), { throttle: 0.6, boost: skill > 0.5 }); return false
    }
    const miss = (1 - skill) * d * 0.055
    N.x += Math.sin(this.wobble * 1.3) * miss; N.y += Math.cos(this.wobble * 1.7) * miss * 0.6; N.z += Math.sin(this.wobble * 0.9 + 2) * miss
    this.flyTo(N, { throttle: d > range ? 1 : d < 60 ? -0.5 : 0.2, boost: d > range * 1.4 })
    direction(this.noseYaw, this.nosePitch, D); N.sub(from).normalize()
    return d < range && Math.acos(clamp(D.dot(N), -1, 1)) < 0.05 + ((t.radius ?? 1) * 1.6) / d
  }
  /** Barrel roll to one side: 1 right, -1 left. */
  barrelRoll(side = this.roll >= 0 ? 1 : -1) {
    if (this.rolling > 0 || this.dead) return false
    this.rolling = 0.75; this.side = side; this.safe = Math.max(this.safe, 0.5); this.ctx.audio.play('dash', { at: this.driven ? undefined : this.position }); this.onRoll?.()
    return true
  }
  override look(v: THREE.Vector2) {
    if (!this.driven || this.dead) return
    this.yaw -= v.x; this.pitch = clamp(this.pitch + v.y, -LOOK, LOOK)
    // The view may not run far ahead of a craft that turns slowly.
    if (this.mode !== 'hover') this.yaw = this.noseYaw + clamp(angleDelta(this.noseYaw, this.yaw), -1.1, 1.1)
  }
  private read(dt: number) {
    const { input, bot } = this.ctx, keys = input.device === 'keys' || bot.active, mv = input.move
    this.want = input.down('boost'); this.turn = this.climb = this.throttle = 0
    if (this.mode === 'hover') { this.throttle = mv.y; this.turn = mv.x; this.climb = (input.down('jump') ? 1 : 0) - (input.down('crouch') ? 1 : 0); return }
    if (keys) { this.throttle = mv.y; this.turn = mv.x } else {
      this.turn = mv.x; this.throttle = input.down('aim') ? -1 : 0
      this.pitch = clamp(this.pitch + mv.y * (input.invertY ? -1 : 1) * this.turnRate * 0.8 * dt, -LOOK, LOOK)
      // Let go of the stick and a plane levels out.
      if (Math.abs(mv.y) < 0.1 && this.mode === 'plane') this.pitch = damp(this.pitch, 0, 0.9, dt)
    }
    if (input.pressed('dodge') || (keys && input.pressed('jump'))) this.barrelRoll(Math.abs(mv.x) > 0.2 ? Math.sign(mv.x) : undefined)
  }
  /** Edge of the world, the ground and things in the way. */
  private limits(dt: number) {
    const p = this.position, [x0, z0, x1, z1] = this.area, out = Math.max(x0 - p.x, p.x - x1, z0 - p.z, p.z - z1)
    if (out > -BAND) {
      const k = smooth((out + BAND) / BAND), home = Math.atan2((x0 + x1) / 2 - p.x, (z0 + z1) / 2 - p.z), off = angleDelta(this.yaw, home)
      if (this.mode === 'hover') { if (out > 0) { this.velocity.x += Math.sin(home) * (8 + out * 4) * dt; this.velocity.z += Math.cos(home) * (8 + out * 4) * dt } }
      else if (Math.abs(off) > 0.5) this.yaw += clamp(off, -1, 1) * k * this.turnRate * 2 * dt
      if (this.driven && out > 0 && (this.warnT -= dt) <= 0) { this.warnT = 5; this.ctx.hud.toast('Edge of the map. Turning back.', { tone: 'bad' }) }
    }
    let lo = -LOOK, hi = LOOK
    if (p.y > this.ceiling - 25) hi = lerp(LOOK, -0.12, clamp((p.y - this.ceiling + 25) / 25))
    if (p.y < this.floor + 25) lo = lerp(-LOOK, 0.12, clamp((this.floor + 25 - p.y) / 25))
    if (this.mode === 'plane') {
      // Pull up over open ground. Buildings and cliffs stay dangerous.
      const v = this.velocity, near = this.driven ? 11 : 24, h = Math.min(p.y - this.ctx.physics.fieldAt(p.x, p.z), p.y + v.y - this.ctx.physics.fieldAt(p.x + v.x, p.z + v.z))
      if (h < near) lo = Math.max(lo, lerp(-0.5, this.driven ? 0.14 : 0.5, clamp(1 - h / near)))
    }
    if (this.pitch < lo) this.pitch = damp(this.pitch, lo, 5, dt); else if (this.pitch > hi) this.pitch = damp(this.pitch, hi, 5, dt)
    if (!this.driven && this.mode !== 'hover') {
      this.avoid -= dt
      const v = this.velocity, l = v.length()
      if (l > 1 && this.avoid <= 0.25) { const h = this.ctx.physics.raycast(this.center(C), v, l * 1.5, { layers: SOLID, ignore: this }); if (h) { if (this.avoid <= 0) this.avoidSide = h.normal.x * v.z - h.normal.z * v.x > 0 ? 1 : -1; this.avoid = 0.6 } }
      if (this.avoid > 0) { this.pitch = damp(this.pitch, this.mode === 'plane' ? 0.75 : this.pitch, 8, dt); this.yaw = this.noseYaw + this.avoidSide * 0.9 }
    }
  }

  protected step(dt: number) {
    this.crashT -= dt; this.rolling = Math.max(0, this.rolling - dt)
    if (this.dead) { this.fall(dt); return }
    const on = this.enabled, v = this.velocity, hover = this.mode === 'hover'
    if (!on) this.throttle = this.turn = this.climb = 0; else if (this.driven) this.read(dt)
    this.boosting = on && this.want && this.fuel > (this.boosting ? 0 : 0.15)
    this.rest = this.boosting ? 0.7 : this.rest - dt
    this.fuel = this.boosting ? Math.max(0, this.fuel - dt * 0.3) : this.rest <= 0 ? Math.min(1, this.fuel + dt * 0.17) : this.fuel
    if (this.boosting && !this.state.boosting) this.ctx.audio.play('boost', { at: this.driven ? undefined : this.position, volume: 0.8 })
    if (!hover) this.yaw -= this.turn * this.turnRate * dt
    this.limits(dt)
    const cap = this.turnRate * (this.boosting ? 0.8 : 1), scale = this.speedScale
    if (hover) {
      const top = (this.boosting ? this.topSpeed : this.cruise) * scale, s = Math.sin(this.yaw), c = Math.cos(this.yaw), r = this.slide
      this.noseYaw = dampAngle(this.noseYaw, this.yaw, 11, dt); this.nosePitch = damp(this.nosePitch, this.pitch * 0.35, 8, dt)
      v.x = damp(v.x, (s * this.throttle - c * this.turn) * top, r, dt); v.z = damp(v.z, (c * this.throttle + s * this.turn) * top, r, dt)
      v.y = damp(v.y, this.climb * this.cruise * 0.6 + Math.sin(this.ctx.time.now * 1.7 + this.wobble) * 0.35, 3.2, dt)
      const h = this.position.y - this.ctx.physics.groundAt(this.position.x, this.position.z, this.position.y + 1, this.radius * 0.6)
      if (h < 1.6) v.y = Math.max(v.y, (1.6 - h) * 5)
      if (this.position.y > this.ceiling) v.y = Math.min(v.y, (this.ceiling - this.position.y) * 2)
      const f = (v.x * s + v.z * c) / this.cruise, q = (-v.x * c + v.z * s) / this.cruise
      this.pace = Math.hypot(v.x, v.z); this.roll = damp(this.roll, clamp(q, -1.4, 1.4) * this.bank, 7, dt); this.rateP = damp(this.rateP, clamp(f, -1.4, 1.4) * 0.24, 6, dt); this.rateY = q
    } else {
      this.rateY = damp(this.rateY, clamp(angleDelta(this.noseYaw, this.yaw) * 4.2, -cap, cap), 8, dt)
      this.rateP = damp(this.rateP, clamp((this.pitch - this.nosePitch) * 4.6, -cap, cap), 8, dt)
      this.noseYaw += this.rateY * dt; this.nosePitch = clamp(this.nosePitch + this.rateP * dt, -1.35, 1.35)
      const t = this.throttle, low = this.mode === 'plane' ? 0.58 : 0
      const goal = scale * (this.boosting ? this.topSpeed : t >= 0 ? this.cruise * (1 + t * 0.32) : this.cruise * lerp(1, low, -t))
      this.pace = damp(this.pace, goal, this.boosting ? 2.6 : 1.3, dt) - (this.mode === 'plane' ? Math.sin(this.nosePitch) * 9 * dt : 0)
      direction(this.noseYaw, this.nosePitch, D).multiplyScalar(this.pace)
      if (this.rolling > 0) { const k = Math.sin((this.rolling / 0.75) * Math.PI) * 24 * this.side; D.x -= Math.cos(this.noseYaw) * k; D.z += Math.sin(this.noseYaw) * k }
      v.x = damp(v.x, D.x, this.slide, dt); v.y = damp(v.y, D.y, this.slide, dt); v.z = damp(v.z, D.z, this.slide, dt)
      this.roll = damp(this.roll, clamp(-this.rateY / this.turnRate, -1, 1) * this.bank, 5, dt)
    }
    this.grounded = false
    this.position.addScaledVector(v, dt)
    this.hits()
    if (this.dead) return
    this.place(); this.aimGuns(dt); this.dress(dt)
  }
  /** Walls, ground and rocks: bounce off and take damage by the force of it. */
  private hits() {
    const { physics } = this.ctx, r = Math.min(this.radius, Math.max(this.middle, 0.5) + 0.25), v = this.velocity
    if (!physics.sphereContact(this.center(C), r)) return
    N.copy(physics.contactNormal)
    this.position.addScaledVector(N, physics.contactDepth)
    const into = -v.dot(N)
    if (into <= 0) return
    v.addScaledVector(N, into * 1.35)
    if (this.mode !== 'hover') {
      const l = v.length() || 1
      this.noseYaw = Math.atan2(v.x, v.z); this.nosePitch = Math.asin(clamp(v.y / l, -1, 1)); this.pitch = clamp(this.nosePitch, -LOOK, LOOK); this.yaw = this.noseYaw; this.pace = Math.max(l * 0.8, this.cruise * 0.35)
    }
    if (into < 4 || this.crashT > 0) return
    this.crashT = 0.45
    this.ctx.fx.sparks(C, '#ffc46b', 18, N); this.ctx.fx.dust(C, 2)
    this.bumped(clamp(into / 30, 0.2, 1), null)
    this.hurt(Math.max(3, (into - 3) * 1.7))
  }
  override bumped(strength: number, other: import('./players').Player | null) { super.bumped(strength, other); if (other && strength > 0.3 && this.crashT <= 0) { this.crashT = 0.6; this.hurt(strength * 25) } }

  /** Guns point at what is under the crosshair, or a little ahead of an enemy there. */
  private aimGuns(dt: number) {
    direction(this.noseYaw, this.mode === 'hover' ? this.pitch : this.nosePitch, D)
    this.eye.copy(this.center(C))
    if (!this.driven) { this.forward.copy(D); if (this.target) this.target = null; return }
    direction(this.yaw, this.pitch, P)
    if ((this.pickT -= dt) <= 0) {
      this.pickT = 0.15; let best: Prey | null = null, score = 1e9
      this.foes((m) => { T.copy(m.center(T)).sub(C); const d = T.length(); if (d > 340) return; const a = Math.acos(clamp(T.dot(P) / (d || 1), -1, 1)), s = a + d * 0.0012 - (m === this.target ? 0.08 : 0); if (a < 0.55 && s < score) { score = s; best = m } })
      this.target = best
    }
    const eye = this.seen ? this.camAt : C
    let far = 240
    const t = this.target
    if (t && !t.dead) { t.center!(T); far = T.distanceTo(C); leadPoint(C, T, t.velocity, this.shotSpeed, this.lead) }
    this.forward.copy(eye).addScaledVector(P, far + eye.distanceTo(C)).sub(C).normalize()
    if (t && this.assist > 0) { T.subVectors(this.lead, eye).normalize(); const a = Math.acos(clamp(T.dot(P), -1, 1)); if (a < 0.03 + this.assist * 0.07) this.forward.subVectors(this.lead, C).normalize() }
    // A gun cannot point far away from the nose.
    const a = Math.acos(clamp(this.forward.dot(D), -1, 1)), most = this.mode === 'hover' ? 0.9 : 0.42
    if (a > most) this.forward.lerp(D, 1 - most / a).normalize()
  }
  private place() {
    const o = this.model.object, spin = this.rolling > 0 ? smooth(1 - this.rolling / 0.75) * Math.PI * 2 * this.side : 0
    o.quaternion.setFromEuler(E.set(-this.nosePitch + (this.mode === 'hover' ? this.rateP : 0), this.noseYaw, this.roll + spin, 'YXZ'))
    P.set(0, this.middle, 0).applyQuaternion(o.quaternion)
    o.position.copy(this.position); o.position.y += this.middle; o.position.sub(P)
  }
  private dress(dt: number) {
    const { fx, hud } = this.ctx, s = this.state, hard = this.boosting || this.rolling > 0 || (this.mode === 'plane' && Math.abs(this.roll) > this.bank * 0.62)
    s.speed = this.pace; s.steer = clamp(this.mode === 'hover' ? -this.rateY : this.rateY / this.turnRate, -1, 1); s.throttle = this.throttle; s.boosting = this.boosting; s.pitch = this.nosePitch
    this.model.update?.(dt, s)
    if (this.prop) this.prop.rotation.z += dt * (18 + this.pace * 0.6)
    if (this.trailColor !== false && this.mode !== 'hover') {
      if (hard && !this.wings.length) this.wings = [fx.trail(this.tipL, { color: this.trailColor, width: 0.05 + this.size.x * 0.012, life: 0.42, glow: 0.7 }), fx.trail(this.tipR, { color: this.trailColor, width: 0.05 + this.size.x * 0.012, life: 0.42, glow: 0.7 })]
      else if (!hard && this.wings.length) { for (const t of this.wings) t.stop(); this.wings.length = 0 }
    }
    // Engine light: a thin line in space, a wide hot one while boosting.
    const lit = this.boosting || this.mode === 'space'
    if (lit !== this.jets.length > 0 || (lit && this.jetsHot !== this.boosting)) {
      for (const t of this.jets) t.stop(); this.jets.length = 0; this.jetsHot = this.boosting
      if (lit) for (const t of this.tail.slice(0, 2)) this.jets.push(fx.trail(t, { color: this.boosting ? '#ffb04a' : this.driven || this.team === 'friend' ? this.ctx.theme.accent : '#ff5a3c', width: this.size.y * (this.boosting ? 0.13 : 0.035), life: this.boosting ? 0.2 : 0.16, glow: this.boosting ? 2.2 : 1.4 }))
    }
    if (this.health < this.maxHealth * 0.35 && Math.random() < 0.3) fx.smoke(C, { count: 1, size: 0.5, color: '#6d6660', life: 0.9 })
    if (!this.driven) return
    this.hum?.volume(0.3 + clamp(this.pace / this.topSpeed) * 0.5); this.hum?.pitch(0.7 + clamp(this.pace / this.topSpeed) * 0.9)
    if (this.gauges) { hud.stat('fly-speed', 'Speed', Math.round(this.pace * 3.6)); hud.stat('fly-boost', 'Boost', `${Math.round(this.fuel * 100)}%`) }
    hud.crosshair('circle'); hud.spread(this.mode === 'hover' ? 8 : 11)
  }

  // ---- The end ----------------------------------------------------------------

  protected override blowUp() {
    this.dark(); super.blowUp()
    if (this.mode === 'space') this.vanish()
  }
  private dark() { for (const t of this.wings) t.stop(); for (const t of this.jets) t.stop(); this.wings.length = this.jets.length = 0 }
  private vanish() { this.gone2 = true; this.model.object.visible = false }
  /** A shot down plane trails smoke and explodes on the ground. */
  private fall(dt: number) {
    if (this.gone2) return
    const { fx, physics, audio } = this.ctx, v = this.velocity
    v.y -= 20 * dt; v.x *= 1 - 0.4 * dt; v.z *= 1 - 0.4 * dt
    this.position.addScaledVector(v, dt); this.roll += dt * 5 * this.side; this.nosePitch = approach(this.nosePitch, -1.1, dt * 0.9); this.place()
    this.center(C)
    if (Math.random() < 0.6) fx.smoke(C, { count: 1, size: 0.6 + this.size.y * 0.3, color: '#5e5650', life: 1.3 })
    if (physics.sphereContact(C, 0.6) || this.gone > this.linger - 0.1) { fx.explosion(C, { size: clamp(this.size.length() * 0.5, 1, 3), shake: 0.7 }); audio.play('explosion', { at: C }); this.vanish() }
  }
  protected override respawn() {
    this.crashT = 1; this.pace = this.mode === 'hover' ? 0 : this.cruise
    if (this.onRevive) return
    const p = this.position, [x0, z0, x1, z1] = this.area, g = this.ctx.physics.groundAt(p.x, p.z, 1e6, this.radius)
    if (g > -1e6) p.y = Math.max(p.y, g + (this.mode === 'hover' ? 8 : 35))
    this.pitch = 0; this.teleport(p, Math.atan2((x0 + x1) / 2 - p.x, (z0 + z1) / 2 - p.z))
  }

  frame(dt: number, alpha: number) {
    if (!this.driven) return
    const cam = this.ctx.camera, k = clamp((this.pace - this.cruise) / Math.max(1, this.topSpeed - this.cruise))
    M.lerpVectors(this.prev, this.position, alpha); M.y += this.middle
    if (this.dead) { cam.lookAt(M); return }
    this.camYaw = dampAngle(this.camYaw, this.yaw, 13, dt); this.camPitch = damp(this.camPitch, this.pitch, 13, dt)
    // The craft pulls away under power and drops back when it slows down.
    direction(this.camYaw, this.camPitch, D)
    P.copy(this.velocity).multiplyScalar(0.035); this.lag.lerp(P, 1 - Math.exp(-3 * dt))
    const d = this.camDist * (1 + k * 0.12)
    cam.rotation.set(this.camPitch, this.camYaw + Math.PI, this.mode === 'hover' ? 0 : -this.roll * 0.14, 'YXZ')
    T.set(0, 1, 0).applyQuaternion(Q.setFromEuler(E.set(this.camPitch, this.camYaw + Math.PI, 0, 'YXZ')))
    cam.position.copy(M).addScaledVector(D, -d).addScaledVector(T, this.camHigh)
    P.copy(this.velocity).multiplyScalar(0.035).sub(this.lag); cam.position.sub(P)
    const g = this.ctx.physics.groundAt(cam.position.x, cam.position.z, cam.position.y + 4) + 1
    if (cam.position.y < g) cam.position.y = g
    this.camAt.copy(cam.position); this.seen = true
    this.fovNow = damp(this.fovNow, this.camFov + k * 15, 4, dt)
    if (Math.abs(cam.fov - this.fovNow) > 0.01) { cam.fov = this.fovNow; cam.updateProjectionMatrix() }
    this.sights(cam)
  }
  /** Brackets around the target and the ring to shoot at. */
  private sights(cam: THREE.PerspectiveCamera) {
    const t = this.target && !this.target.dead && !this.dead ? this.target : null, m = (this.marks ??= new Reticle(this.ctx.hud))
    cam.updateMatrixWorld()
    if (t) t.center!(T)
    m.put('target', t && T, cam, t ? { radius: t.radius, label: `${Math.round(T.distanceTo(C.copy(this.position)))} m`, health: t.health !== undefined ? t.health / (t.maxHealth ?? 100) : 1 } : undefined)
    m.put('lead', t && this.lead.distanceTo(T) > 1.5 ? this.lead : null, cam)
  }
  override setDriven(on: boolean) { super.setDriven(on); if (on) this.buttons(); else { this.marks?.dispose(); this.marks = null; if (this.gauges) { this.ctx.hud.stat('fly-speed', '', null); this.ctx.hud.stat('fly-boost', '', null) } this.ctx.hud.crosshair(null) } }
  override dispose() { this.dark(); this.marks?.dispose(); super.dispose() }
}
const SOLID = ['world', 'prop'] as const
