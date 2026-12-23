import * as THREE from 'three'
import { angleDelta, approach, clamp, damp, dampAngle, direction, lerp } from './math'
import { leadPoint, Machine, type MachineOptions, type MachineState, type Prey } from './machine'
import { Reticle } from './reticle'
import type { Ctx } from './types'
import { Wake } from './wake'

// Tanks, armoured cars and boats: the hull drives, the turret follows the
// camera on its own. yaw and pitch are the camera, heading is the hull.

export type ArmorKind = 'tank' | 'wheels' | 'boat'
export interface ArmorOptions extends MachineOptions {
  /** 'tank' turns on the spot. 'wheels' steers like a car. 'boat' floats. */
  kind?: ArmorKind
  /** Metres per second. */
  speed?: number
  /** Hull turning, radians per second. */
  turn?: number
  /** Turret turning, radians per second. */
  turretSpeed?: number
  /** Boats: height of the water. */
  water?: number
  /** Lowest and highest barrel angle, radians. */
  tilt?: [number, number]
  camera?: { distance?: number; height?: number; fov?: number; /** Field of view while aim is held. */ zoom?: number }
  /** Marks on the ground, or foam behind a boat. */
  tracks?: boolean
}
const KINDS: Record<ArmorKind, { speed: number; accel: number; turn: number; turret: number; grip: number }> = {
  tank: { speed: 11, accel: 13, turn: 1.7, turret: 2.4, grip: 12 },
  wheels: { speed: 18, accel: 13, turn: 1.8, turret: 3.2, grip: 7 },
  boat: { speed: 15, accel: 6, turn: 1.05, turret: 2.8, grip: 1.5 },
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3(), W = new THREE.Vector3(), PIV = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler()
const AIM = ['world', 'prop', 'enemy'] as const, SOLID = ['world', 'prop'] as const, TRIES = [0, 0.45, -0.45, 0.95, -0.95, 1.6, -1.6]

export class Armor extends Machine {
  override readonly capture = true
  readonly kind: ArmorKind
  topSpeed: number; acceleration: number; turnRate: number; turretSpeed: number; water: number
  /** Direction of the hull. yaw is the camera. */
  heading: number
  /** Turret angle against the hull and barrel angle, radians. */
  turretYaw = 0; barrelPitch = 0
  /** Where the crosshair points and where the barrel would hit. */
  readonly aimPoint = new THREE.Vector3(); readonly gunPoint = new THREE.Vector3()
  /** Angle between the barrel and where it should point. */
  aimError = 0
  /** Lowers top speed, for example 0.6 in mud. */
  surface = 1
  zooming = false
  private pace = 0; private grip: number; private throttle = 0; private turn = 0; private turnNow = 0; private tilt: [number, number]
  private tiltX = 0; private tiltZ = 0; private rockX = 0; private rockZ = 0; private rockVX = 0; private rockVZ = 0; private slideBack = 0; private airV = 0; private bob = Math.random() * 9
  private wake: Wake | null = null; private wantTracks: boolean; private puff = 0; private barrelAt = new THREE.Vector3(); private turretAt = new THREE.Vector3(); private popV = 0; private sink = 0; private draft = 0; private blocked = 0; private aimed = false; private ramT = 0
  private pickT = 0; private side = 0; private phaseT = 0; private strafe = 0; private backT = 0; private wobble = Math.random() * 9
  private camDist: number; private camHigh: number; private camFov: number; private camZoom: number; private fovNow: number; private far: number; private camY: number
  private wheels: THREE.Object3D[] = []; private marks: Reticle | null = null
  private state: MachineState = { speed: 0, steer: 0, throttle: 0, boosting: false, turret: 0, pitch: 0, grounded: true }

  constructor(ctx: Ctx, o: ArmorOptions) {
    super(ctx, o, 1.5, 1.8, 'engine')
    const k = KINDS[(this.kind = o.kind ?? 'tank')], s = this.size, m = this.model
    this.topSpeed = o.speed ?? k.speed * (this.driven ? 1 : 0.8); this.acceleration = k.accel; this.turnRate = o.turn ?? k.turn; this.turretSpeed = o.turretSpeed ?? k.turret * (this.driven ? 1 : 0.6); this.grip = k.grip
    this.water = o.water ?? 0; this.tilt = o.tilt ?? [-0.17, 0.5]; this.wantTracks = o.tracks ?? this.kind !== 'wheels'
    this.middle = this.bottom + s.y * 0.5; this.linger = 6; this.draft = this.bottom < -0.05 ? 0 : s.y * 0.13
    this.fit(o.radius ?? clamp(Math.max(s.x, s.z * 0.72), 0.8, 4), o.height ?? s.y)
    this.heading = this.yaw; this.pitch = -0.12
    if (m.barrel) this.barrelAt.copy(m.barrel.position)
    if (m.turret) this.turretAt.copy(m.turret.position)
    if (!m.update) m.object.traverse((c) => { if (/^wheel/i.test(c.name)) this.wheels.push(c) })
    this.camDist = this.far = o.camera?.distance ?? s.z * 1.9 + s.y + 3.2; this.camHigh = o.camera?.height ?? Math.min(this.top, s.z + 0.6) * 1.25 + 0.9; this.camFov = this.fovNow = o.camera?.fov ?? 60; this.camZoom = o.camera?.zoom ?? 27
    this.camY = this.position.y
    if (this.driven) this.buttons()
    this.snap()
  }
  private buttons() { this.ctx.input.bind('fire', { touch: 'Fire', big: true }).bind('aim', { touch: 'Zoom' }) }
  protected override snap() { this.heading = this.yaw; this.pace = this.airV = 0; if (this.kind === 'boat') this.position.y = this.water; this.camY = this.position.y; this.turretYaw = 0; this.place(); this.point(1) }
  /** Highest point above the position. */
  private get top() { return this.bottom + this.size.y }
  get speed() { return this.pace }
  set speed(v: number) { this.pace = v }
  get ready() { return this.aimError < 0.04 && this.reloading() <= 0 }
  override setDriven(on: boolean) { super.setDriven(on); if (on) { this.buttons(); this.yaw = this.heading + this.turretYaw } else { this.marks?.dispose(); this.marks = null; this.zooming = false; this.model.object.visible = true; this.ctx.hud.crosshair(null) } }
  override look(v: THREE.Vector2) { if (!this.driven) return; const k = lerp(1, 0.4, this.zooming ? 1 : 0); this.yaw -= v.x * k; this.pitch = clamp(this.pitch + v.y * k, -0.75, 0.6) }
  protected override recoiled(strength: number) {
    this.slideBack = Math.max(this.slideBack, strength)
    const a = this.turretYaw; this.rockVX -= Math.cos(a) * strength * 1.5; this.rockVZ -= Math.sin(a) * strength * 1.5
    if (this.driven) this.ctx.fx.shake(strength * 0.4)
    if (this.kind !== 'boat' && strength > 0.5) this.ctx.fx.dust(this.position, 2)
  }

  // ---- For computers ----------------------------------------------------------

  /** Drives a computer machine. throttle and turn are -1 to 1, turn to the right is positive. */
  control(throttle: number, turn: number) { this.throttle = clamp(throttle, -1, 1); this.turn = clamp(turn, -1, 1) }
  /** Turns the turret to a point. Returns the angle still missing. */
  aimAt(p: THREE.Vector3) { this.aimPoint.copy(p); this.aimed = true; if (this.driven) { A.subVectors(p, PIV.copy(this.position).setY(this.position.y + this.camHigh)); this.yaw = Math.atan2(A.x, A.z); this.pitch = Math.atan2(A.y, Math.hypot(A.x, A.z)) } return this.aimError }
  /** Drives to a point around walls. Returns the distance. */
  driveTo(p: { x: number; z: number }, o: { stop?: number; throttle?: number } = {}) {
    const dx = p.x - this.position.x, dz = p.z - this.position.z, d = Math.hypot(dx, dz)
    if (d <= (o.stop ?? 1.5)) this.control(0, 0); else this.driveAlong(Math.atan2(dx, dz), o.throttle ?? 1)
    return d
  }
  private driveAlong(yaw: number, throttle: number) {
    const dt = this.ctx.time.dt
    this.backT -= dt; this.pickT -= dt
    if (this.blocked > 0.7 && this.backT <= 0) { this.backT = 1.3; this.blocked = 0; this.side = this.side || (Math.random() < 0.5 ? -1 : 1) }
    if (this.backT > 0) { this.control(-0.8, this.side * 0.8); return }
    if (this.pickT <= 0) {
      this.pickT = 0.22; this.side = 0; let best = -1
      for (const t of TRIES) { const free = this.room(yaw + t, 6 + this.radius * 2); if (free > best + 0.5) { best = free; this.side = t } if (free >= 6 + this.radius * 2) break }
    }
    const a = angleDelta(this.heading, yaw + this.side), k = Math.abs(a)
    this.control(throttle * (this.kind === 'tank' ? (k > 0.9 ? 0.12 : 1 - k * 0.6) : k > 1.6 ? 0.45 : 1 - k * 0.3), -a * 2.4)
  }
  /** Free metres in a direction for the whole width. */
  private room(yaw: number, far: number) {
    const { physics } = this.ctx
    let free = far
    direction(yaw, 0, D)
    for (let i = -1; i <= 1; i++) {
      A.set(this.position.x + D.z * i * this.radius * 0.85, this.position.y + Math.min(0.9, this.middle), this.position.z - D.x * i * this.radius * 0.85)
      const h = physics.raycast(A, D, far, { layers: SOLID, ignore: this }); if (h && h.normal.y < 0.7) free = Math.min(free, h.distance)
      if (this.kind === 'boat') for (let r = 3; r < free; r += 3) if (physics.fieldAt(A.x + D.x * r, A.z + D.z * r) > this.water - 0.3) free = r
    }
    return free
  }
  /** Fights something (default: the nearest enemy): closes in, keeps moving, aims. Returns true when a shot would hit: then call fire(). skill 0 to 1. */
  hunt(t: Prey | null = this.nearestFoe(), o: { range?: number; keep?: number; skill?: number } = {}): boolean {
    if (!t || t.dead || this.dead) { this.control(0, 0); return false }
    const dt = this.ctx.time.dt, skill = o.skill ?? 0.6, range = o.range ?? 60, keep = o.keep ?? range * 0.45, to = t.center ? t.center(B) : B.copy(t.position), d = Math.hypot(to.x - this.position.x, to.z - this.position.z)
    this.phaseT -= dt; this.wobble += dt
    const from = C.copy(this.position).setY(this.position.y + this.top), clear = this.ctx.physics.sees(from, to)
    if (this.phaseT <= 0) { this.phaseT = this.strafe ? 1.2 + Math.random() * 1.6 : 1.5 + Math.random() * 2; this.strafe = this.strafe ? 0 : Math.random() < 0.5 ? -1 : 1 }
    const toward = Math.atan2(to.x - this.position.x, to.z - this.position.z)
    if (!clear || d > range) {
      const nav = this.ctx.navGrid
      if (this.kind !== 'boat' && nav && t === (this.ctx.player as unknown) && nav.dir(this.position, W)) this.driveAlong(Math.atan2(W.x, W.z), 1); else this.driveAlong(toward, 1)
    } else if (d < keep * 0.5) this.driveAlong(toward + Math.PI, 0.8)
    else if (this.strafe || this.kind === 'boat') this.driveAlong(toward + (this.strafe || 1) * (d > keep ? 0.9 : 1.6), 0.8); else this.control(0, 0)
    leadPoint(from, B.copy(to), t.velocity, this.shotSpeed, B)
    const miss = (1 - skill) * d * 0.06
    B.x += Math.sin(this.wobble * 1.1) * miss; B.z += Math.cos(this.wobble * 0.8) * miss
    this.aimAt(B)
    return clear && d < range && this.aimError < 0.03 + (t.radius ?? 1) / Math.max(4, d)
  }

  // ---- Every step -------------------------------------------------------------

  private read() {
    const { input, bot } = this.ctx, mv = input.move
    this.zooming = input.down('aim')
    if (input.device === 'keys' && !bot.active) { this.throttle = mv.y; this.turn = mv.x * (this.kind !== 'tank' && this.pace < -0.5 ? -1 : 1); return }
    // A stick points where to go on screen. Straight back means reverse.
    const amount = Math.min(1, mv.length())
    if (amount < 0.12) { this.throttle = this.turn = 0; return }
    const want = this.yaw - Math.atan2(mv.x, mv.y); let a = angleDelta(this.heading, want), dir = 1
    if (Math.abs(a) > 2.2 && mv.y < -0.4) { a = angleDelta(this.heading, want + Math.PI); dir = -1 }
    this.throttle = dir * amount * (this.kind === 'tank' ? clamp(1.25 - Math.abs(a)) : lerp(1, 0.5, clamp(Math.abs(a) / 2))); this.turn = clamp(-a * 2.6, -1, 1)
  }

  protected step(dt: number) {
    if (this.dead) { this.ruin(dt); return }
    const { physics, input } = this.ctx, on = this.enabled, v = this.velocity, boat = this.kind === 'boat'
    if (!on) { this.throttle = this.turn = 0; this.zooming = false } else if (this.driven && (!this.ctx.bot.active || input.move.lengthSq() > 0)) this.read()
    const top = this.topSpeed * this.speedScale * this.surface, goal = this.throttle * top * (this.throttle < 0 ? 0.5 : 1)
    if (this.grounded) this.pace = boat ? damp(this.pace, goal, Math.abs(goal) > Math.abs(this.pace) ? 0.75 : 0.5, dt) : approach(this.pace, goal, this.acceleration * (goal * this.pace < 0 || goal === 0 ? 1.7 : 1) * dt)
    this.turnNow = damp(this.turnNow, this.turn, boat ? 1.8 : 7, dt)
    const bite = this.kind === 'tank' ? 1 - 0.35 * clamp(Math.abs(this.pace) / this.topSpeed) : clamp(Math.abs(this.pace) / (boat ? 5 : 4), boat ? 0.25 : 0) * Math.sign(this.pace || 1)
    const rate = this.turnNow * this.turnRate * (boat ? Math.abs(bite) : bite)
    this.heading -= rate * dt
    const sx = Math.sin(this.heading), sz = Math.cos(this.heading)
    const across = v.x * sz - v.z * sx, keep = Math.exp(-this.grip * dt)
    if (this.grounded || boat) { v.x = sx * this.pace + sz * across * keep; v.z = sz * this.pace - sx * across * keep }
    const px = this.position.x, pz = this.position.z, before = Math.hypot(v.x, v.z)
    if (boat) this.sail(dt, px, pz, before); else {
      this.airV = this.grounded ? 0 : this.airV - physics.gravity * dt; v.y = this.airV
      const r = physics.moveCharacter(this.position, v, dt, { radius: this.radius * 0.9, height: this.height, step: 0.6, grounded: this.grounded })
      if (r.landed > 5) { this.rockVX += 1.2; this.ctx.audio.play('land', { at: this.position }); this.ctx.fx.dust(this.position, 2.5); this.onLand?.(r.landed) }
      this.grounded = r.grounded
      // The end of the world is a wall: nothing drives off it and falls for ever.
      const reach = this.size.z * Math.sign(this.pace), end = r.grounded && this.pace !== 0 && physics.groundAt(this.position.x + sx * reach, this.position.z + sz * reach, this.position.y + 3) === -Infinity
      if (end) { this.position.x = px; this.position.z = pz; v.x = v.z = 0; this.pace = 0 }
      if (r.wall) this.hitWall(before)
      this.blocked = (r.wall || end) && Math.abs(this.throttle) > 0.3 && Math.hypot(this.position.x - px, this.position.z - pz) < 0.5 * dt * top * 0.4 + 0.004 ? this.blocked + dt : Math.max(0, this.blocked - dt)
      this.lean(dt)
    }
    this.crush(dt)
    this.place(); this.point(dt); this.dress(dt, rate)
  }
  private hitWall(before: number) { const lost = before - Math.hypot(this.velocity.x, this.velocity.z); if (lost > 0) this.pace *= 1 - clamp(lost / (before || 1)) * 0.6; if (lost > 4) this.bumped(clamp(lost / 16, 0.15, 1), null) }
  /** Floats at the water line and runs aground at the shore. */
  private sail(dt: number, px: number, pz: number, before: number) {
    const { physics } = this.ctx, p = this.position, v = this.velocity
    v.y = 0; p.y = this.water
    const r = physics.moveCharacter(p, v, dt, { radius: this.radius * 0.85, height: this.height, step: 0.05, grounded: false })
    if (r.wall) this.hitWall(before)
    p.y = this.water; this.grounded = true
    const reach = this.size.z * 0.8, bx = p.x + Math.sin(this.heading) * reach, bz = p.z + Math.cos(this.heading) * reach, low = this.water - 0.35
    const bow = physics.fieldAt(bx, bz) > low, mid = physics.fieldAt(p.x, p.z) > low, stern = physics.fieldAt(p.x * 2 - bx, p.z * 2 - bz) > low
    this.blocked = Math.max(0, this.blocked - dt)
    if (bow || mid || stern) { p.x = px; p.z = pz; if (Math.abs(this.pace) > 3) this.bumped(0.3, null); this.pace = bow ? Math.min(-1.2, -this.pace * 0.3) : 1.2; v.set(Math.sin(this.heading) * this.pace, 0, Math.cos(this.heading) * this.pace); this.blocked += dt * 6 }
    this.bob += dt
    const k = clamp(this.pace / this.topSpeed, -0.4, 1)
    this.tiltX = damp(this.tiltX, -0.13 * k + Math.sin(this.bob * 1.3) * 0.022, 3, dt); this.tiltZ = damp(this.tiltZ, this.turnNow * k * 0.2 + Math.sin(this.bob * 0.9 + 1) * 0.03, 3, dt)
  }
  /** Lays the hull on the ground under its corners. */
  private lean(dt: number) {
    const l = this.size.z * 0.62, w = this.size.x * 0.7
    if (this.grounded) { const a = this.corner(l, 0), b = this.corner(-l, 0), c = this.corner(0, w), d = this.corner(0, -w); this.tiltX = damp(this.tiltX, -Math.atan2(a - b, l * 2), 9, dt); this.tiltZ = damp(this.tiltZ, Math.atan2(c - d, w * 2), 9, dt) } else { this.tiltX = damp(this.tiltX, 0.08, 1.5, dt); this.tiltZ = damp(this.tiltZ, 0, 1.5, dt) }
  }
  private corner(f: number, s: number) { const p = this.position, sx = Math.sin(this.heading), sz = Math.cos(this.heading), y = this.ctx.physics.groundAt(p.x + sx * f + sz * s, p.z + sz * f - sx * s, p.y + 0.9); return y < p.y - 1.2 ? p.y - 0.25 : y }
  /** Anything small in the way is run over. */
  private crush(dt: number) {
    if ((this.ramT -= dt) > 0 || this.team !== 'friend' || Math.abs(this.pace) < 4) return
    this.ramT = 0.05
    for (const m of this.ctx.mobs.list) {
      if (m.dead || (m.o.weight ?? 0) >= 1 || Math.hypot(m.position.x - this.position.x, m.position.z - this.position.z) > this.radius + m.radius + 0.25 || Math.abs(m.position.y - this.position.y) > 2.5 || !m.every('ram', 0.6)) continue
      m.hurt(Math.abs(this.pace) * 6, { from: this.position, knock: Math.abs(this.pace) * 0.8 })
    }
  }
  private hullTurn(out: THREE.Quaternion) { return out.setFromEuler(E.set(this.tiltX + this.rockX, this.heading, this.tiltZ + this.rockZ, 'YXZ')) }
  private place() {
    const o = this.model.object
    this.hullTurn(o.quaternion)
    o.position.copy(this.position)
    if (this.kind === 'boat') o.position.y += Math.sin(this.bob * 1.6) * 0.05 + clamp(this.pace / this.topSpeed) * 0.12 - this.draft - this.sink
  }
  /** Turret and barrel chase the aim point at their own speed. */
  private point(dt: number) {
    const m = this.model, pivot = A.copy(this.position); pivot.y += this.top * 0.8
    if (this.driven) {
      direction(this.yaw, this.pitch, D)
      PIV.copy(this.position).setY(this.position.y + this.camHigh)
      if (!this.aimed || !this.ctx.bot.active) { const h = this.ctx.physics.raycast(PIV, D, 220, { layers: AIM, ignore: this }); if (h) this.aimPoint.copy(h.point); else this.aimPoint.copy(PIV).addScaledVector(D, 220) }
    } else if (!this.aimed) this.aimPoint.copy(pivot).addScaledVector(direction(this.heading, 0, D), 40)
    this.aimed = false
    W.subVectors(this.aimPoint, pivot)
    const far = W.length()
    // Heavy shells drop, so the barrel rises for far targets.
    if (this.shotDrop) W.y += (0.5 * this.shotDrop * far * far) / (this.shotSpeed * this.shotSpeed)
    this.hullTurn(Q); W.normalize().applyQuaternion(Q2.copy(Q).invert())
    const ly = Math.atan2(W.x, W.z), lp = clamp(Math.asin(clamp(W.y, -1, 1)), this.tilt[0], this.tilt[1])
    const off = angleDelta(this.turretYaw, ly), step = this.turretSpeed * dt
    this.turretYaw = angleDelta(0, Math.abs(off) <= step * 1.5 ? dampAngle(this.turretYaw, ly, 30, dt) : this.turretYaw + Math.sign(off) * step)
    this.barrelPitch = approach(this.barrelPitch, lp, this.turretSpeed * 0.7 * dt)
    this.aimError = Math.hypot(angleDelta(this.turretYaw, ly), this.barrelPitch - lp)
    if (m.turret) m.turret.rotation.y = this.turretYaw; if (m.barrel) m.barrel.rotation.x = -this.barrelPitch
    direction(this.turretYaw, this.barrelPitch, this.forward).applyQuaternion(Q)
    this.eye.copy(pivot); this.gunPoint.copy(pivot).addScaledVector(this.forward, Math.min(far, 220))
    // Recoil: the barrel slides back at once and creeps forward, the hull rocks on its springs.
    this.slideBack = damp(this.slideBack, 0, 4.5, dt)
    if (m.barrel && !m.fire) { m.barrel.position.copy(this.barrelAt); B.set(0, 0, -this.slideBack * 0.32 * this.size.y * 0.7).applyEuler(m.barrel.rotation); m.barrel.position.add(B) }
    this.rockVX += (-120 * this.rockX - 9 * this.rockVX) * dt; this.rockVZ += (-120 * this.rockZ - 9 * this.rockVZ) * dt; this.rockX = clamp(this.rockX + this.rockVX * dt, -0.2, 0.2); this.rockZ = clamp(this.rockZ + this.rockVZ * dt, -0.2, 0.2)
  }
  private dress(dt: number, rate: number) {
    const { fx, hud, time, physics } = this.ctx, s = this.state, boat = this.kind === 'boat', k = clamp(Math.abs(this.pace) / this.topSpeed)
    s.speed = this.pace; s.steer = -this.turnNow; s.throttle = this.throttle; s.turret = this.turretYaw; s.pitch = this.barrelPitch; s.grounded = this.grounded
    this.model.update?.(dt, s)
    for (const w of this.wheels) w.rotation.x += (this.pace / 0.45) * dt
    if (this.wantTracks) {
      this.wake ??= new Wake(this.ctx.scene, boat ? { kind: 'foam', width: this.size.x * 0.95, height: () => this.water } : { kind: 'tracks', width: this.size.x * 0.98, height: (x, z) => Math.max(physics.groundAt(x, z, this.position.y + 0.8), this.position.y - 1) })
      const b = this.size.z * (boat ? 0.8 : 0.72)
      this.wake.update(time.now, this.position.x - Math.sin(this.heading) * b, this.position.z - Math.cos(this.heading) * b, this.heading, boat ? clamp(k * 1.3) : this.grounded ? 1 : 0)
    }
    if ((this.puff -= dt) <= 0 && (k > 0.25 || Math.abs(rate) > 0.5)) {
      this.puff = boat ? 0.05 : 0.13; const f = this.size.z * (boat ? 0.75 : -0.8), sd = this.size.x * (Math.random() < 0.5 ? -0.75 : 0.75), sx = Math.sin(this.heading), sz = Math.cos(this.heading)
      A.set(this.position.x + sx * f + sz * sd, this.position.y + 0.12, this.position.z + sz * f - sx * sd)
      if (boat) fx.burst({ at: A, count: 2, color: '#ffffff', color2: '#dff3ff', speed: 1.6 + k * 2.6, dir: B.set(sz * Math.sign(sd), 0.9, -sx * Math.sign(sd)), spread: 0.35, size: 0.12, life: 0.5, gravity: 9, alpha: 0.8 }); else fx.dust(A, 0.7)
    }
    if (this.health < this.maxHealth * 0.35 && Math.random() < 0.16) fx.smoke(this.center(C), { count: 1, size: 0.4, color: '#5f5852' })
    if (!this.driven) return
    this.hum?.volume(0.25 + k * 0.4); this.hum?.pitch(0.55 + k * 0.6 + Math.abs(this.turnNow) * 0.08)
    hud.crosshair('circle'); hud.spread((this.zooming ? 12 : 9) + clamp(this.reloading() * 1.4, 0, 1) * 12)
  }

  // ---- The end ----------------------------------------------------------------

  protected override blowUp() { super.blowUp(); this.skin?.color.setRGB(0.2, 0.18, 0.17); this.popV = this.kind === 'boat' ? 0 : 7.5; this.pace = 0; this.wake?.update(this.ctx.time.now, this.position.x, this.position.z, this.heading, 0) }
  private ruin(dt: number) {
    const { fx, physics } = this.ctx, t = this.model.turret
    if (this.popV && t) {
      this.popV -= 18 * dt; t.position.y += this.popV * dt; t.rotation.x += dt * 2.4; t.rotation.z += dt * 1.1
      if (this.popV < 0 && t.position.y < this.turretAt.y * 0.92) { this.popV = 0; t.position.y = this.turretAt.y * 0.92; t.rotation.set(0.22, t.rotation.y, 0.16); fx.dust(this.position, 2) }
    }
    if (this.kind === 'boat') { this.sink += dt * 0.35; this.tiltX = damp(this.tiltX, -0.5, 0.6, dt); this.tiltZ = damp(this.tiltZ, 0.35, 0.5, dt) } else { this.velocity.multiplyScalar(1 - 4 * dt); this.velocity.y = -6; physics.moveCharacter(this.position, this.velocity, dt, { radius: this.radius * 0.9, height: this.height, step: 0.6, grounded: true }) }
    this.place()
    if (Math.random() < 0.3) fx.smoke(this.center(C), { count: 1, size: 0.55, color: '#4d4742', life: 1.8, speed: 1.6 })
    if (Math.random() < 0.2) fx.burst({ at: C, count: 2, color: '#ffb347', color2: '#ff5a2c', speed: 1.4, dir: UP, spread: 0.5, size: 0.22, grow: 0.3, glow: 2.4, life: 0.5, gravity: -3, radius: 0.5 })
  }
  protected override respawn() { this.skin?.color.setRGB(1, 1, 1); this.pace = 0 }

  frame(dt: number, alpha: number) {
    if (!this.driven) return
    const cam = this.ctx.camera, { physics } = this.ctx, z = this.zooming && !this.dead
    PIV.lerpVectors(this.prev, this.position, alpha)
    this.camY = Math.abs(this.camY - PIV.y) > 5 ? PIV.y : damp(this.camY, PIV.y, 9, dt)
    PIV.y = this.camY + this.camHigh
    direction(this.yaw, this.pitch, D); B.copy(D).negate()
    let want = this.camDist * (z ? 0.35 : 1)
    for (let i = -1; i <= 1; i++) { A.set(PIV.x - D.z * i * 0.4, PIV.y, PIV.z + D.x * i * 0.4); const h = physics.raycast(A, B, want + 0.4, { layers: 'world' }); if (h) want = Math.min(want, Math.max(1, h.distance - 0.4)) }
    this.far = want < this.far ? damp(this.far, want, 26, dt) : damp(this.far, want, 5, dt)
    cam.position.copy(PIV).addScaledVector(B, this.far)
    const g = (this.kind === 'boat' ? Math.max(this.water, physics.groundAt(cam.position.x, cam.position.z, cam.position.y + 1)) : physics.groundAt(cam.position.x, cam.position.z, cam.position.y + 1)) + 0.5
    if (cam.position.y < g) cam.position.y = g
    cam.rotation.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ')
    this.model.object.visible = !(z && this.far < this.size.z * 1.05)
    this.fovNow = damp(this.fovNow, z ? this.camZoom : this.camFov, 12, dt)
    if (Math.abs(cam.fov - this.fovNow) > 0.01) { cam.fov = this.fovNow; cam.updateProjectionMatrix() }
    // Shows where the barrel points while the turret is still turning.
    cam.updateMatrixWorld(); (this.marks ??= new Reticle(this.ctx.hud)).put('gun', this.aimError > 0.03 && !this.dead ? this.gunPoint : null, cam)
  }
  override dispose() { super.dispose(); this.marks?.dispose(); this.wake?.dispose(); this.wake = null }
}
const UP = new THREE.Vector3(0, 1, 0)
