import * as THREE from 'three'
import type { Character } from './character'
import { canOpen, THIN, Window } from './cutaway'
import { angleDelta, approach, clamp, damp, dampAngle, lerp, toVec, type Vec3 } from './math'
import type { VehicleModel } from './models'
import type { Collider } from './physics'
import type { Ctx } from './types'

// Player controllers. The engine updates the active one before your update() and
// moves the camera every drawn frame. Yaw 0 looks along +Z and grows to the left.

export type At = Vec3 | THREE.Vector3

export interface HurtOptions { /** Where it came from: shows the red arc and pushes away. */ from?: { x: number; z: number }; /** Push speed in metres per second. */ knock?: number; /** Ignores the short protection after a hit. */ always?: boolean }

interface BaseOptions {
  at?: At
  yaw?: number
  radius?: number
  height?: number
  health?: number
  /** Seconds without damage after each hit. */
  grace?: number
  /** Health per second after five quiet seconds. */
  regen?: number
}

/** What every controller has in common: a body in the world, health and hit feedback. */
export abstract class Player {
  /** Feet. Read it freely. Use teleport() to change it. */
  readonly position = new THREE.Vector3()
  readonly velocity = new THREE.Vector3()
  /** Aim direction, updated every frame. */
  readonly forward = new THREE.Vector3(0, 0, 1)
  /** Camera or head position, for sight checks and shots. */
  readonly eye = new THREE.Vector3()
  yaw = 0
  pitch = 0
  grounded = true
  /** false freezes movement (cutscenes, death). */
  enabled = true
  /** Multiplies every movement speed. Set it from coin.effect('speed') and power ups. While a rule makes the player faster it reads higher, so set it and never multiply it by itself. */
  get speedScale() { return this.pace_ * (this.ctx?.player === this ? this.ctx.run.boost('speed') : 1) }
  set speedScale(v: number) { this.pace_ = v }
  private pace_ = 1
  radius: number
  height: number
  health: number
  maxHealth: number
  shield = 0
  maxShield = 100
  /** Seconds left in which nothing can hurt the player. */
  safe = 0
  dead = false
  /** Whether the health bar shows. Off for vehicles until something hurts them, and for one-hit players. */
  showHealth: boolean
  /** Return false to ignore the damage. */
  onHurt: ((amount: number, o: HurtOptions) => boolean | void) | null = null
  /** Called when health runs out and no life is left. Default: the run ends after a moment. */
  onDeath: (() => void) | null = null
  onLand: ((speed: number) => void) | null = null
  onJump: (() => void) | null = null
  onStep: (() => void) | null = null
  readonly collider: Collider
  /** Whether the mouse is captured while playing. */
  readonly capture: boolean = false
  protected prev = new THREE.Vector3()
  protected quiet = 9
  protected grace: number
  protected regen: number
  readonly body: Character | null = null

  constructor(protected ctx: Ctx, o: BaseOptions, radius: number, height: number) {
    this.radius = o.radius ?? radius; this.height = o.height ?? height
    this.health = this.maxHealth = o.health ?? 100
    this.showHealth = this.maxHealth > 1
    this.grace = o.grace ?? 0; this.regen = o.regen ?? 0
    this.collider = ctx.physics.add({ kind: 'capsule', at: [0, 0, 0], radius: this.radius, height: this.height, layer: 'player', solid: false, owner: this, tag: 'player' })
    if (o.at) this.position.copy(toVec(o.at))
    this.yaw = o.yaw ?? 0
    this.prev.copy(this.position)
    this.syncCollider()
  }
  protected syncCollider() { this.collider.move(this.position.x, this.position.y, this.position.z) }

  /** Moves the player without a visible slide. */
  teleport(at: At, yaw = this.yaw) { this.position.copy(toVec(at)); this.prev.copy(this.position); this.velocity.set(0, 0, 0); this.yaw = yaw; this.syncCollider(); this.snap() }
  protected snap() {}
  /** Adds speed: knockback, jump pads, wind. */
  push(x: number, y: number, z: number) { this.velocity.x += x; this.velocity.y += y; this.velocity.z += z; if (y > 0) this.grounded = false }

  /** Takes health, shows the feedback, handles lives and death. Returns true when it hurt. */
  hurt(amount: number, o: HurtOptions = {}): boolean {
    if (this.dead || !this.ctx.run.active || (this.safe > 0 && !o.always) || !(amount > 0)) return false
    if (this.onHurt?.(amount, o) === false) return false
    this.showHealth = this.maxHealth > 1
    const { fx, hud, audio } = this.ctx
    let left = amount
    if (this.shield > 0) { const s = Math.min(this.shield, left); this.shield -= s; left -= s }
    this.health = Math.max(0, this.health - left); this.quiet = 0; this.safe = Math.max(this.safe, this.grace)
    const k = clamp(amount / this.maxHealth * 2.6, 0.15, 1)
    fx.tint(left > 0 ? '#e23b2e' : '#4aa3ef', 0.25 + k * 0.5, 0.45); fx.shake(0.12 + k * 0.4); audio.play('hurt', { volume: 0.6 + k * 0.5 })
    if (o.from) { hud.hurtFrom(o.from, this.position); if (o.knock) { const dx = this.position.x - o.from.x, dz = this.position.z - o.from.z, l = Math.hypot(dx, dz) || 1; this.push((dx / l) * o.knock, o.knock * 0.25, (dz / l) * o.knock) } }
    this.body?.play('hit'); this.body?.flash('#ff6a5c', 0.16, 0.6)
    if (this.health <= 0) this.die()
    return true
  }
  /** Ends this life at once. A spare life brings the player back, otherwise the run ends. */
  die() {
    if (this.dead) return
    const { run, hud, fx, audio, room } = this.ctx
    if (room.together || room.fights) { this.health = 0; this.dead = true; this.enabled = false; this.body?.play('death'); audio.play('death'); room.dies(); return }
    if (run.useLife()) { this.health = this.maxHealth; this.safe = 2.5; hud.banner('Extra life', run.lives ? `${run.lives} left` : 'That was the last one', 1.6); fx.heal(this.position); fx.ring(this.position, { color: '#7dffb0', radius: 6, life: 0.7 }); audio.play('powerup'); this.onRevive?.(); return }
    this.health = 0; this.dead = true; this.enabled = false
    this.body?.play('death'); audio.play('death')
    if (this.onDeath) this.onDeath(); else run.end()
  }
  /** Called when a spare life is used. Move the player somewhere safe here if needed. */
  onRevive: (() => void) | null = null
  /** With others, for somebody who comes in late: a computer has played for him, and this is where it stands. */
  onPlaced: ((at: THREE.Vector3) => void) | null = null
  heal(amount: number) { if (this.dead) return; const was = this.health; this.health = Math.min(this.maxHealth, this.health + amount); if (this.health > was) { this.ctx.fx.tint('#45d08a', 0.25, 0.4) } }

  /** Called by the engine each update. */
  tick(dt: number) {
    this.prev.copy(this.position)
    this.safe = Math.max(0, this.safe - dt); this.quiet += dt
    if (this.regen > 0 && this.quiet > 5 && !this.dead) this.health = Math.min(this.maxHealth, this.health + this.regen * dt)
    this.step(dt)
    this.syncCollider()
    this.ctx.fx.setLowHealth(this.dead ? (this.ctx.room.watched ? 0 : 0.6) : clamp(1 - this.health / this.maxHealth / 0.35))
  }
  protected abstract step(dt: number): void
  /** Reads the mouse. Called every drawn frame. */
  look(_v: THREE.Vector2): void {}
  /** Places the camera. alpha blends between the last two updates. */
  abstract frame(dt: number, alpha: number): void
  dispose() { this.collider.remove() }
}

const wish = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), pivot = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0)
const setForward = (yaw: number, pitch: number, out: THREE.Vector3) => out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
/** Turns stick input into a world direction for a camera yaw. */
const steer = (move: THREE.Vector2, yaw: number, out: THREE.Vector3) => out.set(Math.sin(yaw) * move.y - Math.cos(yaw) * move.x, 0, Math.cos(yaw) * move.y + Math.sin(yaw) * move.x)

// ---- First person -----------------------------------------------------------

export interface FirstPersonOptions extends BaseOptions {
  walk?: number
  sprint?: number
  jump?: number
  /** Slide by pressing crouch while sprinting. */
  slide?: boolean
  /** Extra jumps in the air. */
  airJumps?: number
  fov?: number
}

export class FirstPerson extends Player {
  override readonly capture = true
  walk: number; sprint: number; jump: number; airJumps: number
  fov: number
  /** 0 to 1. Set it while aiming down sights: zooms in and slows down. */
  aim = 0
  /** Field of view at full aim. */
  aimFov = 50
  crouching = false
  sliding = false
  sprinting = false
  /** Turn since the last update, for weapon sway. */
  readonly turned = new THREE.Vector2()
  /** How far he has walked, in radians: half a turn is one step, and a foot comes down at every half turn. Eye, gun and step sound go by it. */
  stride = 0
  onSlide: (() => void) | null = null
  private canSlide: boolean
  private eyeY: number; private lean = 0; private crouch = 0; private coyote = 0; private buffer = 0; private slideT = 0; private slideWait = 0; private jumps = 0
  /** What only the picture knows, now and one step ago: how far the eye has gone down for ducking and for a landing, how far it is off the height of the feet on stairs, and how much it sways. Shots go by `eye`. */
  private now = { duck: 0, dip: 0, off: 0, stride: 0, sway: 0 }; private was = { ...this.now }
  private duckV = 0; private dipV = 0; private nod = 0.25; private readonly way = new Float64Array(9); private wayAt = 0; private fallen = 0
  private kickP = 0; private kickY = 0; private kickPV = 0; private kickYV = 0; private fovNow: number

  constructor(ctx: Ctx, o: FirstPersonOptions = {}) {
    super(ctx, o, 0.38, 1.8)
    this.walk = o.walk ?? 5.4; this.sprint = o.sprint ?? 8.2; this.jump = o.jump ?? 7.6; this.canSlide = o.slide ?? true; this.airJumps = o.airJumps ?? 0; this.fov = this.fovNow = o.fov ?? 74
    this.eyeY = this.height - 0.14
    this.snap()
  }
  protected override snap() { this.way.fill(this.position.y); this.now.off = this.was.off = 0; this.eye.copy(this.position).setY(this.position.y + this.eyeY); setForward(this.yaw, this.pitch, this.forward) }
  /** Speed over the ground. */
  get speed() { return Math.hypot(this.velocity.x, this.velocity.z) }
  /** Throws the view up and sideways. It settles by itself, mostly. */
  recoil(up: number, side = 0) { this.kickPV += up * 26; this.kickYV += side * 26; this.pitch = clamp(this.pitch + up * 0.28, -1.5, 1.5); this.yaw += side * 0.28 }
  override look(v: THREE.Vector2) {
    const k = lerp(1, clamp(this.aimFov / this.fov) * 0.85, this.aim)
    this.yaw -= v.x * k; this.pitch = clamp(this.pitch + v.y * k, -1.5, 1.5); this.turned.x += v.x; this.turned.y += v.y
  }

  protected step(dt: number) {
    const { input, physics } = this.ctx, v = this.velocity, on = this.enabled && !this.dead
    const mv = on ? input.move : ZERO2
    steer(mv, this.yaw, wish)
    const wantCrouch = on && input.down('crouch')
    this.sprinting = on && input.down('sprint') && mv.y > 0.3 && !wantCrouch && this.aim < 0.3 && !this.sliding
    if (input.touch && on && mv.y > 0.92 && this.aim < 0.3) this.sprinting = !wantCrouch
    this.slideWait -= dt
    if (on && this.canSlide && !this.sliding && this.grounded && input.pressed('crouch') && this.speed > this.walk * this.speedScale * 0.92 && this.slideWait <= 0) {
      this.sliding = true; this.slideT = 0.72
      const l = this.speed || 1, s = Math.max(l, this.sprint * this.speedScale) * 1.42
      v.x = (v.x / l) * s; v.z = (v.z / l) * s
      this.ctx.audio.play('dash', { volume: 0.7 }); this.onSlide?.()
    }
    if (this.sliding) { this.slideT -= dt; if (this.slideT <= 0 || !this.grounded || this.speed < this.walk * 0.7) { this.sliding = false; this.slideWait = 0.45 } }
    // Stand up only where there is room.
    const low = wantCrouch || this.sliding
    if (!low && this.crouching) this.crouching = physics.ceilingAt(this.position.x, this.position.z, this.position.y + 0.9, this.radius * 0.7) < this.position.y + this.height + 0.05
    else this.crouching = low
    this.crouch = damp(this.crouch, this.crouching ? (this.sliding ? 1.15 : 1) : 0, 14, dt)

    const top = (this.crouching && !this.sliding ? this.walk * 0.55 : this.sprinting ? this.sprint : this.walk) * this.speedScale * lerp(1, 0.62, this.aim)
    if (this.sliding) { const f = Math.exp(-1.15 * dt); v.x = v.x * f + wish.x * 5 * dt; v.z = v.z * f + wish.z * 5 * dt }
    else if (this.grounded) { const r = wish.lengthSq() > 0.01 ? 13 : 11; v.x = damp(v.x, wish.x * top, r, dt); v.z = damp(v.z, wish.z * top, r, dt) }
    else {
      // In the air you can steer but not brake, so jumps keep their speed.
      const s = this.speed, max = Math.max(top, s)
      v.x += wish.x * 26 * dt; v.z += wish.z * 26 * dt
      const n = this.speed
      if (n > max) { v.x *= max / n; v.z *= max / n }
    }
    this.buffer = on && input.pressed('jump') ? 0.13 : this.buffer - dt
    this.coyote = this.grounded ? 0.11 : this.coyote - dt
    if (this.grounded) this.jumps = this.airJumps
    if (this.buffer > 0 && (this.coyote > 0 || this.jumps > 0)) {
      if (this.coyote <= 0) this.jumps--
      v.y = this.jump; this.grounded = false; this.coyote = this.buffer = 0; this.sliding = false
      this.ctx.audio.play('jump'); this.onJump?.()
    }
    v.y -= physics.gravity * (v.y < 0 ? 1.18 : 1) * dt
    const y = this.position.y, was = this.grounded, soon = this.ahead(dt)
    const r = physics.moveCharacter(this.position, v, dt, { radius: this.radius, height: this.crouching ? 1.15 : this.height, grounded: this.grounded })
    this.grounded = r.grounded
    this.fallen = 0
    if (r.landed > 2) { this.fallen = r.landed; this.ctx.audio.play('land', { volume: clamp(r.landed / 12, 0.25, 1) }); this.onLand?.(r.landed); if (r.landed > 9) this.ctx.fx.dust(this.position, 1.6) }
    if (this.grounded && !this.sliding) { const n = Math.floor(this.stride / Math.PI); this.stride += (this.speed * dt / (this.sprinting ? 2.5 : this.crouching ? 1.4 : 1.9)) * Math.PI; if (Math.floor(this.stride / Math.PI) > n) { this.ctx.audio.play('step', { volume: this.sprinting ? 1 : 0.7 }); this.onStep?.() } }
    this.settle(dt, y, was, soon)
    this.turned.set(0, 0)
    // Recoil is a spring that pulls the view back.
    this.kickPV += (-190 * this.kickP - 22 * this.kickPV) * dt; this.kickYV += (-190 * this.kickY - 22 * this.kickYV) * dt; this.kickP += this.kickPV * dt; this.kickY += this.kickYV * dt
    this.eye.set(this.position.x, this.position.y + this.eyeY - this.crouch * 0.72, this.position.z)
    setForward(this.yaw + this.kickY, this.pitch + this.kickP, this.forward)
  }
  /** Height of the feet in a moment, as far as it can be walked. At the top of a flight of stairs they come up by a hand's breadth at once, and the eye has to know it before. */
  private ahead(dt: number) {
    const p = this.position, v = this.velocity, t = 5 * dt
    if (!this.grounded || this.speed < 0.3) return p.y
    const y = this.ctx.physics.groundAt(p.x + v.x * t, p.z + v.z * t, p.y + 0.45, this.radius * 0.7)
    return y > p.y - 0.45 ? y : p.y
  }
  /** The own view after a step: nothing in it jumps, whatever the body does. Never read by the game. */
  private settle(dt: number, y0: number, stood: boolean, soon: number) {
    const n = this.now, w = this.was, y = this.position.y
    w.duck = n.duck; w.dip = n.dip; w.off = n.off; w.stride = n.stride; w.sway = n.sway
    // Down to where he shoots from: a soft start, an even way, and in time at the same height.
    const to = this.crouch * 0.72, pull = clamp(900 * (to - n.duck) + 60 * ((to - this.ducked) / dt - this.duckV), -100, 100)
    this.ducked = to; this.duckV = clamp(this.duckV + pull * dt, -4.6, 4.6); n.duck += this.duckV * dt
    // The knees take over the speed of the fall where the feet have stopped.
    if (this.fallen) { this.dipV = Math.min(4.8, this.fallen * 0.72); this.nod = 0.25 + clamp((this.fallen - 6) / 8) * 0.4; n.dip += Math.max(0, this.dipV * dt - (y0 - y)) } else { this.dipV += (-289 * n.dip - 34 * this.dipV) * dt; n.dip += this.dipV * dt }
    // On the ground the eye follows the mean height of the way, a little behind him and a little ahead.
    if (this.grounded) {
      if (!stood) this.way.fill(y + n.off)
      this.way[this.wayAt] = stood ? soon : y; this.wayAt = (this.wayAt + 1) % this.way.length
      let sum = 0; for (const h of this.way) sum += h
      n.off = sum / this.way.length - y
      if (Math.abs(n.off) > 0.6) { this.way.fill(y); n.off = w.off = 0 }
    } else n.off = damp(n.off, 0, 14, dt)
    n.stride = this.stride
    n.sway = damp(n.sway, this.grounded && !this.sliding ? clamp(this.speed / this.walk) * (1 - this.aim * 0.85) * (1 - 0.8 * clamp(Math.abs(y - y0) / dt / 2)) : 0, 10, dt)
  }
  private ducked = 0
  frame(dt: number, alpha: number) {
    const cam = this.ctx.camera, n = this.now, w = this.was, dip = lerp(w.dip, n.dip, alpha)
    const side = -(this.velocity.x * Math.cos(this.yaw) - this.velocity.z * Math.sin(this.yaw))
    this.lean = damp(this.lean, clamp(-side * 0.0035, -0.03, 0.03) + (this.sliding ? 0.05 : 0), 8, dt)
    cam.position.lerpVectors(this.prev, this.position, alpha)
    cam.position.y += this.eyeY - lerp(w.duck, n.duck, alpha) + lerp(w.off, n.off, alpha) - dip - Math.cos(2 * lerp(w.stride, n.stride, alpha)) * 0.0175 * lerp(w.sway, n.sway, alpha)
    if (this.dead) cam.position.y = Math.max(this.position.y + 0.35, cam.position.y - 1.1)
    cam.rotation.set(this.pitch + this.kickP - dip * this.nod, this.yaw + this.kickY + Math.PI, this.lean + (this.dead ? 0.5 : 0), 'YXZ')
    this.fovNow = damp(this.fovNow, lerp(this.fov + (this.sprinting ? 5 : 0) + (this.sliding ? 9 : 0), this.aimFov, this.aim), 13, dt)
    if (Math.abs(cam.fov - this.fovNow) > 0.01) { cam.fov = this.fovNow; cam.updateProjectionMatrix() }
    setForward(this.yaw + this.kickY, this.pitch + this.kickP, this.forward)
  }
}
const ZERO2 = new THREE.Vector2()

// ---- Third person -----------------------------------------------------------

export interface ThirdPersonOptions extends BaseOptions {
  body: Character
  walk?: number
  /** Speed while holding sprint. */
  run?: number
  jump?: number
  airJumps?: number
  /** Camera distance in metres. */
  distance?: number
  /** Camera offset to the right. */
  shoulder?: number
  fov?: number
  pitch?: number
  /** Body always faces the camera direction, for shooters. */
  strafe?: boolean
  /** Dodge roll with the dodge action. false turns it off. */
  dodge?: boolean
  /** Posts and thin trees between the camera and the body open up by this many metres instead of pulling the camera in. 0 turns it off. */
  window?: number
}

export class ThirdPerson extends Player {
  override readonly capture = true
  override readonly body: Character
  walk: number; run: number; jump: number; airJumps: number
  distance: number; shoulder: number; fov: number; strafe: boolean
  /** Direction the body faces. yaw is the camera. */
  facing: number
  /** Keeps the camera on something (a boss, a locked enemy). Set to null to release. */
  target: { x: number; y: number; z: number } | null = null
  /** Stops walking for some seconds, for example during an attack. */
  rooted = 0
  dodging = 0
  onDodge: (() => void) | null = null
  private canDodge: boolean; private coyote = 0; private buffer = 0; private jumps = 0; private dodgeWait = 0; private far: number; private dashX = 0; private dashZ = 0; private dashT = 0; private camY: number; private idleLook = 0; private fovNow: number; private zoom = 0; private hole: Window | null

  constructor(ctx: Ctx, o: ThirdPersonOptions) {
    super(ctx, { ...o, radius: o.radius ?? o.body.radius, height: o.height ?? o.body.height }, 0.4, 1.8)
    this.body = o.body
    this.walk = o.walk ?? 5.2; this.run = o.run ?? 7.6; this.jump = o.jump ?? 8.4; this.airJumps = o.airJumps ?? 0; this.distance = this.far = o.distance ?? 5.6; this.shoulder = o.shoulder ?? 0; this.fov = this.fovNow = o.fov ?? 58; this.pitch = o.pitch ?? -0.26; this.strafe = o.strafe ?? false; this.canDodge = o.dodge ?? true
    this.facing = this.yaw; this.camY = this.position.y
    this.hole = canOpen() && (o.window ?? 0.85) > 0 ? new Window(ctx.physics, o.window ?? 0.85, true) : null
    if (!this.body.object.parent) ctx.scene.add(this.body.object)
    this.body.onStep ??= () => { ctx.audio.play('step', { at: this.position, volume: 0.8 }); this.onStep?.() }
    ctx.smooth(this.body.object)
    this.place()
  }
  protected override snap() { this.camY = this.position.y; this.far = this.distance; this.facing = this.yaw; this.place() }
  private place() { const o = this.body.object; o.position.copy(this.position); o.rotation.y = this.facing; this.eye.copy(this.position).setY(this.position.y + this.height * 0.86); setForward(this.yaw, this.pitch, this.forward) }
  get speed() { return Math.hypot(this.velocity.x, this.velocity.z) }
  override look(v: THREE.Vector2) { if (Math.abs(v.x) + Math.abs(v.y) > 0.0005) this.idleLook = 0; this.yaw -= v.x; this.pitch = clamp(this.pitch + v.y, -1.25, 0.75) }
  /** Short burst of movement, for attacks. Yaw defaults to where the body faces. */
  lunge(speed: number, seconds = 0.18, yaw = this.facing) { this.dashX = Math.sin(yaw) * speed; this.dashZ = Math.cos(yaw) * speed; this.dashT = seconds; this.facing = yaw }
  /** Turns the body at once. */
  face(p: { x: number; z: number }) { this.facing = Math.atan2(p.x - this.position.x, p.z - this.position.z) }
  /** Pulls the camera in for a moment. */
  punch(amount = 0.4) { this.zoom = Math.max(this.zoom, amount) }

  protected step(dt: number) {
    const { input, physics } = this.ctx, v = this.velocity, on = this.enabled && !this.dead
    this.rooted = Math.max(0, this.rooted - dt); this.dodgeWait -= dt; this.idleLook += dt
    steer(on && this.rooted <= 0 ? input.move : ZERO2, this.yaw, wish)
    const amount = Math.min(1, wish.length()), sprint = on && input.down('sprint'), top = (sprint ? this.run : this.walk) * this.speedScale
    if (on && this.canDodge && this.dodgeWait <= 0 && this.dodging <= 0 && this.grounded && (input.pressed('dodge') || (this.jump <= 0 && input.pressed('jump')))) {
      const yaw = amount > 0.2 ? Math.atan2(wish.x, wish.z) : this.facing
      this.dodging = 0.46; this.dodgeWait = 0.7; this.safe = Math.max(this.safe, 0.34); this.rooted = 0; this.lunge(this.run * 1.5 * this.speedScale, 0.42, yaw)
      this.body.play('roll', { seconds: 0.5 }); this.ctx.audio.play('dash', { at: this.position }); this.ctx.fx.dust(this.position, 1); this.onDodge?.()
    }
    this.dodging = Math.max(0, this.dodging - dt); this.dashT = Math.max(0, this.dashT - dt)
    if (this.dashT > 0) { v.x = damp(v.x, this.dashX, 30, dt); v.z = damp(v.z, this.dashZ, 30, dt) }
    else { const r = this.grounded ? (amount > 0.05 ? 12 : 14) : 4; v.x = damp(v.x, wish.x * top, r, dt); v.z = damp(v.z, wish.z * top, r, dt) }
    this.buffer = on && input.pressed('jump') && this.dodging <= 0 ? 0.13 : this.buffer - dt
    this.coyote = this.grounded ? 0.12 : this.coyote - dt
    if (this.grounded) this.jumps = this.airJumps
    if (this.jump > 0 && this.buffer > 0 && this.rooted <= 0 && (this.coyote > 0 || this.jumps > 0)) { if (this.coyote <= 0) { this.jumps--; this.ctx.fx.ring(this.position, { radius: 1.3, life: 0.3 }) } v.y = this.jump; this.grounded = false; this.coyote = this.buffer = 0; this.ctx.audio.play('jump', { at: this.position }); this.onJump?.() }
    // A short press is a short hop.
    v.y -= physics.gravity * (v.y < 0 ? 1.25 : !input.down('jump') && v.y > 0 ? 1.7 : 1) * dt
    const r = physics.moveCharacter(this.position, v, dt, { radius: this.radius, height: this.height, grounded: this.grounded })
    this.grounded = r.grounded
    if (r.landed > 3) { this.ctx.audio.play('land', { at: this.position, volume: clamp(r.landed / 14, 0.2, 1) }); this.ctx.fx.dust(this.position, clamp(r.landed / 7, 0.5, 2)); this.onLand?.(r.landed) }
    if (this.dashT <= 0) { if (this.strafe) this.facing = dampAngle(this.facing, this.yaw, 18, dt); else if (amount > 0.12 && this.rooted <= 0) this.facing = dampAngle(this.facing, Math.atan2(wish.x, wish.z), 13, dt) }
    const b = this.body
    b.grounded = this.grounded; b.rise = v.y; b.object.position.copy(this.position); b.object.rotation.y = this.facing
    if (this.strafe) b.aimPitch = this.pitch
    b.move(v.x, v.z); b.update(dt)
    this.camY = damp(this.camY, this.position.y, this.grounded ? 10 : 5, dt)
    // On phones and gamepads the camera drifts behind the player by itself.
    if (input.device !== 'keys' && this.idleLook > 1 && amount > 0.4 && !this.target) this.yaw += angleDelta(this.yaw, Math.atan2(wish.x, wish.z)) * (1 - Math.exp(-0.9 * dt)) * (Math.abs(angleDelta(this.yaw, Math.atan2(wish.x, wish.z))) < 2.4 ? 1 : 0)
    if (this.target) { const yaw = Math.atan2(this.target.x - this.position.x, this.target.z - this.position.z); this.yaw = dampAngle(this.yaw, yaw, 6, dt); this.pitch = damp(this.pitch, -0.24, 3, dt) }
    this.eye.copy(this.position).setY(this.position.y + this.height * 0.86)
    setForward(this.yaw, this.pitch, this.forward)
  }
  frame(dt: number, alpha: number) {
    const cam = this.ctx.camera, p = this.ctx.physics
    this.zoom = damp(this.zoom, 0, 6, dt)
    pivot.lerpVectors(this.prev, this.position, alpha); pivot.y = damp(pivot.y, this.camY, 40, dt) + this.height * 0.92
    setForward(this.yaw, this.pitch, tmp)
    const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw)
    pivot.x += rx * this.shoulder; pivot.z += rz * this.shoulder
    // Three rays so the camera does not clip corners.
    let want = this.distance * (1 - this.zoom * 0.35)
    tmp2.copy(tmp).negate()
    for (const s of [0, 0.32, -0.32]) { V.set(pivot.x + rx * s, pivot.y, pivot.z + rz * s); const h = p.raycast(V, tmp2, want + 0.35, this.hole ? PAST_THIN : WORLD); if (h) want = Math.min(want, Math.max(0.7, h.distance - 0.35)) }
    this.far = want < this.far ? damp(this.far, want, 30, dt) : damp(this.far, want, 5, dt)
    cam.position.copy(pivot).addScaledVector(tmp2, this.far)
    const floor = p.groundAt(cam.position.x, cam.position.z, cam.position.y + 0.6) + 0.3
    if (cam.position.y < floor) cam.position.y = floor
    cam.rotation.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ')
    this.fovNow = damp(this.fovNow, this.fov + (this.speed > this.walk * 1.15 ? 5 : 0), 6, dt)
    if (Math.abs(cam.fov - this.fovNow) > 0.01) { cam.fov = this.fovNow; cam.updateProjectionMatrix() }
    this.body.object.visible = this.far > 0.95
    this.hole?.frame(dt, this.body.object.position, this.height, cam.position)
  }
  override dispose() { super.dispose(); this.hole?.dispose(); this.body.dispose() }
}
const V = new THREE.Vector3(), WORLD = { layers: 'world' } as const, PAST_THIN = { layers: 'world', thicker: THIN } as const

// ---- Vehicles ---------------------------------------------------------------

export interface VehicleOptions extends BaseOptions {
  model: VehicleModel
  /** Metres per second. 30 feels fast for a kart. */
  topSpeed?: number
  acceleration?: number
  /** Turning, radians per second at medium speed. */
  steer?: number
  /** Sideways grip. 4 is icy, 9 is normal. */
  grip?: number
  /** false for computer drivers: no camera, no input. Call control() instead. */
  player?: boolean
  camera?: { distance?: number; height?: number; fov?: number }
}

export class Vehicle extends Player {
  readonly model: VehicleModel
  topSpeed: number; acceleration: number; steerRate: number; grip: number
  /** Forward speed, negative in reverse. */
  speed = 0
  /** Lowers top speed, for example 0.55 on grass. */
  surface = 1
  drifting = 0
  /** 0 to 1. At 0.35 and above, letting go gives a boost. */
  charge = 0
  boosting = 0
  readonly driven: boolean
  onBump: ((strength: number, other: Vehicle | null) => void) | null = null
  onBoost: (() => void) | null = null
  private throttle = 0; private turn = 0; private wantDrift = false; private steerNow = 0; private slip = 0
  private normal = new THREE.Vector3(0, 1, 0); private vy = 0; private camYaw: number; private camDist: number; private camHigh: number; private camFov: number; private fovNow: number; private camPos = new THREE.Vector3(); private airT = 0; private prevYaw: number; private hop = 0

  constructor(ctx: Ctx, o: VehicleOptions) {
    super(ctx, { ...o, radius: o.radius ?? 0.95, height: o.height ?? 1.4 }, 0.95, 1.4)
    this.model = o.model; this.driven = o.player ?? true; this.showHealth = o.health !== undefined
    this.topSpeed = o.topSpeed ?? 30; this.acceleration = o.acceleration ?? 17; this.steerRate = o.steer ?? 1.75; this.grip = o.grip ?? 8.5
    this.camDist = o.camera?.distance ?? 5.6; this.camHigh = o.camera?.height ?? 2.5; this.camFov = this.fovNow = o.camera?.fov ?? 64
    this.camYaw = this.prevYaw = this.yaw
    if (!this.model.object.parent) ctx.scene.add(this.model.object)
    ctx.smooth(this.model.object)
    this.place(1)
  }
  protected override snap() { this.speed = 0; this.vy = 0; this.camYaw = this.prevYaw = this.yaw; this.drifting = this.charge = this.boosting = this.slip = 0; this.place(1) }
  /** Drives a computer vehicle. throttle and turn are -1 to 1, turn to the right is positive. */
  control(throttle: number, turn: number, drift = false) { this.throttle = clamp(throttle, -1, 1); this.turn = clamp(turn, -1, 1); this.wantDrift = drift }
  boost(seconds = 1, silent = false) { this.boosting = Math.max(this.boosting, seconds); if (!silent) { this.ctx.audio.play('boost', { at: this.driven ? undefined : this.position }); this.onBoost?.() } }

  protected step(dt: number) {
    const { input, physics } = this.ctx, on = this.enabled && !this.dead
    if (this.driven) { this.throttle = on ? clamp(input.move.y + (input.device === 'touch' && input.move.y > -0.5 ? 1 : 0) + (input.device === 'pad' ? (input.down('fire') ? 1 : 0) - (input.down('aim') ? 1 : 0) : 0), -1, 1) : 0; this.turn = on ? input.move.x : 0; this.wantDrift = on && input.down('drift') } else if (!on) this.throttle = this.turn = 0
    const top = this.topSpeed * this.speedScale * this.surface * (this.boosting > 0 ? 1.36 : 1)
    this.boosting = Math.max(0, this.boosting - dt)
    this.steerNow = approach(this.steerNow, this.turn, (Math.abs(this.turn) > Math.abs(this.steerNow) ? 6 : 9) * dt)
    if (this.grounded) {
      const t = this.throttle, a = this.acceleration * (this.boosting > 0 ? 2.4 : 1)
      if (this.boosting > 0 || t > 0) { const k = this.boosting > 0 ? 1 : t; if (this.speed < top) this.speed = Math.min(top, this.speed + a * k * (1.08 - clamp(this.speed / top)) * 1.5 * dt); else this.speed = damp(this.speed, top, 1.6, dt) }
      else if (t < 0) this.speed = this.speed > 0.5 ? Math.max(0, this.speed + t * this.acceleration * 2.2 * dt) : Math.max(-top * 0.32, this.speed + t * this.acceleration * 0.6 * dt)
      else this.speed = damp(this.speed, 0, 0.65, dt)
    }
    // Drift: hop, slide wide, charge, then boost on release.
    if (this.wantDrift && !this.drifting && this.grounded && this.speed > this.topSpeed * 0.42 && Math.abs(this.turn) > 0.3) { this.drifting = Math.sign(this.turn); this.charge = 0; this.hop = 0.2; this.ctx.audio.play('jump', { at: this.position, volume: 0.6 }) }
    if (this.drifting) {
      this.charge = Math.min(1, this.charge + dt * (0.42 + 0.35 * Math.max(0, this.turn * this.drifting)))
      if (!this.wantDrift || this.speed < this.topSpeed * 0.3) { if (this.charge >= 0.35) this.boost(0.45 + this.charge * 0.9); this.drifting = 0; this.charge = 0 }
    }
    const pace = clamp(Math.abs(this.speed) / 7) * (1 - 0.34 * clamp(this.speed / this.topSpeed))
    const rate = this.drifting ? this.steerRate * (0.62 * this.drifting + 0.62 * this.steerNow) : this.steerRate * this.steerNow
    this.prevYaw = this.yaw
    if (this.grounded || this.airT < 0.25) this.yaw -= rate * pace * Math.sign(this.speed || 1) * dt
    this.slip = damp(this.slip, this.drifting * 0.42, 7, dt)
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), v = this.velocity
    if (this.grounded) {
      const side = v.x * fz - v.z * fx, keep = Math.exp(-(this.drifting ? this.grip * 0.42 : this.grip) * dt)
      v.x = fx * this.speed + fz * side * keep; v.z = fz * this.speed - fx * side * keep
    }
    const before = Math.hypot(v.x, v.z), y0 = this.position.y
    this.vy -= physics.gravity * dt
    v.y = this.grounded ? 0 : this.vy
    const r = physics.moveCharacter(this.position, v, dt, { radius: this.radius, height: this.height, step: 0.55, grounded: this.grounded })
    if (r.wall) { const lost = before - Math.hypot(v.x, v.z); this.speed = Math.max(this.speed - Math.max(0, lost) * 0.9, this.speed * 0.6); if (lost > 2.5) this.bumped(clamp(lost / 14), null) }
    if (r.grounded) {
      if (!this.grounded) { if (this.airT > 0.35) { this.ctx.audio.play('land', { at: this.position }); this.ctx.fx.dust(this.position, 2); this.onLand?.(-this.vy) } this.vy = 0 }
      else { const rise = (this.position.y - y0) / dt; this.vy = clamp(rise, -14, 12) }
      this.airT = 0; this.normal.lerp(physics.groundNormal, 1 - Math.exp(-14 * dt)).normalize()
    } else {
      // The road fell away: leave the ground with the climb speed we had.
      if (this.grounded) v.y = this.vy
      this.airT += dt; this.normal.lerp(UP, 1 - Math.exp(-1.5 * dt)).normalize()
    }
    this.grounded = r.grounded
    if (!r.grounded) this.speed = v.x * fx + v.z * fz
    this.hop = Math.max(0, this.hop - dt)
    this.model.update(dt, { speed: this.speed, steer: -this.steerNow, lean: -this.steerNow * 0.05 * pace - this.slip * 0.12 })
    this.place(dt)
    this.eye.copy(this.position).setY(this.position.y + 1.2); setForward(this.yaw, 0, this.forward)
  }
  /** Called when something hits the vehicle. */
  bumped(strength: number, other: Vehicle | null) { this.onBump?.(strength, other); if (this.driven) { this.ctx.fx.shake(strength * 0.5); this.ctx.audio.play('impact', { volume: 0.6 + strength }) } }
  private place(_dt: number) {
    const o = this.model.object
    o.position.copy(this.position); o.position.y += Math.sin((this.hop / 0.2) * Math.PI) * 0.22
    Q.setFromUnitVectors(UP, this.normal); Q2.setFromAxisAngle(UP, this.yaw - this.slip); o.quaternion.copy(Q).multiply(Q2)
  }
  frame(dt: number, alpha: number) {
    if (!this.driven) return
    const cam = this.ctx.camera, k = clamp(this.speed / this.topSpeed)
    this.camYaw = dampAngle(this.camYaw, this.yaw - this.slip * 0.25, 5.5, dt)
    pivot.lerpVectors(this.prev, this.position, alpha)
    const d = this.camDist * (1 + 0.1 * k)
    this.camPos.set(pivot.x - Math.sin(this.camYaw) * d, 0, pivot.z - Math.cos(this.camYaw) * d)
    const high = pivot.y + this.camHigh
    this.camPos.y = Math.max(high, this.ctx.physics.groundAt(this.camPos.x, this.camPos.z, high + 2) + 1)
    cam.position.set(this.camPos.x, cam.position.y === 0 ? this.camPos.y : damp(Math.abs(cam.position.y - this.camPos.y) > 6 ? this.camPos.y : cam.position.y, this.camPos.y, 9, dt), this.camPos.z)
    tmp.set(pivot.x + Math.sin(this.camYaw) * 5, pivot.y + 0.9, pivot.z + Math.cos(this.camYaw) * 5)
    cam.up.set(0, 1, 0); cam.lookAt(tmp)
    this.fovNow = damp(this.fovNow, this.camFov + 8 * k + (this.boosting > 0 ? 12 : 0), 5, dt)
    if (Math.abs(cam.fov - this.fovNow) > 0.01) { cam.fov = this.fovNow; cam.updateProjectionMatrix() }
  }
  override dispose() {
    super.dispose(); this.model.object.removeFromParent()
    // The driver sits inside the model, so its bones go too.
    this.model.object.traverse((o) => { (o as THREE.SkinnedMesh).skeleton?.dispose(); if (o.userData.ownMaterial) ((o as THREE.Mesh).material as THREE.Material).dispose(); if (!o.userData.sharedGeometry) (o as THREE.Mesh).geometry?.dispose() })
  }

  /** Pushes two vehicles apart. The engine does this for every pair. */
  static collide(a: Vehicle, b: Vehicle) {
    const dx = b.position.x - a.position.x, dz = b.position.z - a.position.z, d = Math.hypot(dx, dz), r = a.radius + b.radius
    if (d >= r || d < 1e-4 || Math.abs(a.position.y - b.position.y) > 1.6) return
    const nx = dx / d, nz = dz / d, over = (r - d) / 2, hit = (a.velocity.x - b.velocity.x) * nx + (a.velocity.z - b.velocity.z) * nz
    a.position.x -= nx * over; a.position.z -= nz * over; b.position.x += nx * over; b.position.z += nz * over
    if (hit > 0) { const j = hit * 0.62; a.velocity.x -= nx * j; a.velocity.z -= nz * j; b.velocity.x += nx * j; b.velocity.z += nz * j; a.speed = a.velocity.dot(a.forward); b.speed = b.velocity.dot(b.forward); if (hit > 2) { a.bumped(clamp(hit / 14), b); b.bumped(clamp(hit / 14), a) } }
  }
}

// ---- Runners ----------------------------------------------------------------

export interface RunnerOptions extends BaseOptions {
  body: Character
  /** 'side' is a side view platformer along X. 'lanes' runs forward along +Z by itself between lanes. */
  mode?: 'side' | 'lanes'
  speed?: number
  jump?: number
  airJumps?: number
  /** lanes mode: distance between lanes and how many there are. */
  laneWidth?: number
  lanes?: number
  distance?: number
  fov?: number
}

export class Runner extends Player {
  override readonly body: Character
  readonly mode: 'side' | 'lanes'
  speed: number; jump: number; airJumps: number
  /** lanes mode: 0 is the middle, positive is right. */
  lane = 0
  sliding = 0
  dashing = 0
  /** Direction it faces in side mode: 1 right, -1 left. */
  facing = 1
  private laneWidth: number; private maxLane: number; private coyote = 0; private buffer = 0; private jumps = 0; private dashWait = 0; private dist: number; private fov: number; private camAt = new THREE.Vector3(); private baseX: number

  constructor(ctx: Ctx, o: RunnerOptions) {
    super(ctx, { ...o, radius: o.radius ?? o.body.radius, height: o.height ?? o.body.height }, 0.4, 1.6)
    this.body = o.body; this.mode = o.mode ?? 'side'
    this.speed = o.speed ?? (this.mode === 'side' ? 7.5 : 11); this.jump = o.jump ?? 10; this.airJumps = o.airJumps ?? 1; this.laneWidth = o.laneWidth ?? 2.4; this.maxLane = ((o.lanes ?? 3) - 1) / 2; this.dist = o.distance ?? (this.mode === 'side' ? 11 : 6.5); this.fov = o.fov ?? (this.mode === 'side' ? 46 : 62)
    this.baseX = this.position.x
    if (!this.body.object.parent) ctx.scene.add(this.body.object)
    this.body.onStep ??= () => { ctx.audio.play('step', { at: this.position, volume: 0.8 }); this.onStep?.() }
    ctx.smooth(this.body.object)
    this.snap()
  }
  protected override snap() { this.camAt.copy(this.position); if (this.mode === 'lanes') this.baseX = this.position.x - this.lane * -this.laneWidth; this.place() }
  private place() { const o = this.body.object; o.position.copy(this.position); o.rotation.y = this.mode === 'side' ? (this.facing > 0 ? Math.PI / 2 : -Math.PI / 2) : 0; this.eye.copy(this.position).setY(this.position.y + this.height * 0.85); this.forward.set(this.mode === 'side' ? this.facing : 0, 0, this.mode === 'side' ? 0 : 1) }

  protected step(dt: number) {
    const { input, physics, audio, fx } = this.ctx, on = this.enabled && !this.dead, v = this.velocity, top = this.speed * this.speedScale
    this.dashing = Math.max(0, this.dashing - dt); this.dashWait -= dt; this.sliding = Math.max(0, this.sliding - dt)
    if (this.mode === 'side') {
      const x = on ? input.move.x : 0
      if (on && this.dashWait <= 0 && (input.pressed('dodge') || input.pressed('sprint'))) { this.dashing = 0.2; this.dashWait = 0.7; v.y = Math.max(0, v.y); audio.play('dash', { at: this.position }); fx.dust(this.position, 1) }
      if (this.dashing > 0) { v.x = this.facing * top * 2.4; v.y = 0 } else v.x = damp(v.x, x * top, this.grounded ? 14 : 7, dt)
      if (Math.abs(x) > 0.15) this.facing = Math.sign(x)
      v.z = (this.baseZ - this.position.z) * 10
    } else {
      if (on) { if (input.pressed('left')) this.shift(-1); if (input.pressed('right')) this.shift(1); if (input.pressed('crouch') || input.pressed('down')) { this.sliding = 0.7; if (!this.grounded) v.y = -this.jump * 1.3; this.body.play('roll', { seconds: 0.62 }); audio.play('dash', { volume: 0.6 }) } }
      v.x = (this.baseX - this.lane * this.laneWidth - this.position.x) * 13
      v.z = on ? damp(v.z, top, 4, dt) : damp(v.z, 0, 4, dt)
    }
    this.buffer = on && (input.pressed('jump') || (this.mode === 'lanes' && input.pressed('up'))) ? 0.14 : this.buffer - dt
    this.coyote = this.grounded ? 0.11 : this.coyote - dt
    if (this.grounded) this.jumps = this.airJumps
    if (this.buffer > 0 && (this.coyote > 0 || this.jumps > 0)) { if (this.coyote <= 0) { this.jumps--; fx.ring(this.position, { radius: 1.2, life: 0.3 }) } v.y = this.jump; this.grounded = false; this.coyote = this.buffer = 0; this.sliding = 0; audio.play('jump', { at: this.position }); this.onJump?.() }
    if (this.dashing <= 0) v.y -= physics.gravity * (v.y < 0 ? 1.3 : !input.down('jump') && !input.down('up') ? 1.8 : 1) * dt
    const r = physics.moveCharacter(this.position, v, dt, { radius: this.radius, height: this.sliding > 0 ? this.height * 0.5 : this.height, grounded: this.grounded })
    this.grounded = r.grounded; this.blocked = r.wall
    if (r.landed > 3) { audio.play('land', { at: this.position, volume: clamp(r.landed / 14, 0.2, 1) }); fx.dust(this.position, clamp(r.landed / 8, 0.4, 1.6)); this.onLand?.(r.landed) }
    const b = this.body
    b.grounded = this.grounded; b.rise = v.y; this.place(); b.move(this.mode === 'side' ? v.x : v.x * 0.3, this.mode === 'side' ? 0 : v.z); b.update(dt)
    const a = this.mode === 'side' ? this.facing * 2.2 : 0
    this.camAt.x = damp(this.camAt.x, this.position.x + a, 5, dt); this.camAt.y = damp(this.camAt.y, this.position.y, this.grounded ? 7 : 2.5, dt); this.camAt.z = this.position.z
  }
  /** True when a wall stopped it in the last update. */
  blocked = false
  /** side mode: the Z the player is held on. */
  baseZ = 0
  shift(d: number) { const n = clamp(this.lane + d, -this.maxLane, this.maxLane); if (n !== this.lane) { this.lane = n; this.ctx.audio.play('swing', { volume: 0.5, pitch: 1.3 }) } }
  frame(dt: number, alpha: number) {
    const cam = this.ctx.camera
    pivot.lerpVectors(this.prev, this.position, alpha)
    if (this.mode === 'side') { cam.position.set(damp(cam.position.x, this.camAt.x, 12, dt), this.camAt.y + this.height + 1.5, pivot.z + this.dist); tmp.set(cam.position.x, this.camAt.y + this.height * 0.9, pivot.z) }
    else { cam.position.set(damp(cam.position.x, lerp(this.baseX, pivot.x, 0.7), 9, dt), this.camAt.y + this.height + 1.9, pivot.z - this.dist); tmp.set(cam.position.x, this.camAt.y + this.height * 0.75, pivot.z + 6) }
    cam.up.set(0, 1, 0); cam.lookAt(tmp)
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix() }
  }
  override dispose() { super.dispose(); this.body.dispose() }
}

/** Camera path for the title screen: a slow drift around a point. */
export interface TitleView { from: Vec3; look: Vec3; drift?: number; fov?: number }
export function titleCamera(cam: THREE.PerspectiveCamera, t: number, view: TitleView & { phone?: TitleView } = { from: [0, 7, 20], look: [0, 2, 0] }) {
  const o = (cam.aspect < 1 && view.phone) || view
  const [x, y, z] = o.from, [a, b, c] = o.look, r = Math.hypot(x - a, z - c), base = Math.atan2(x - a, z - c), ang = base + Math.sin(t * 0.11) * (o.drift ?? 0.16)
  cam.position.set(a + Math.sin(ang) * r, y + Math.sin(t * 0.17) * 0.25, c + Math.cos(ang) * r); cam.up.set(0, 1, 0); cam.lookAt(a, b, c)
  const f = o.fov ?? 52
  if (cam.fov !== f) cam.fov = f
  cam.updateProjectionMatrix()
}
