import * as THREE from 'three'
import type { Character } from './character'
import { Window } from './cutaway'
import { clamp, damp, dampAngle, toVec, type PointLike } from './math'
import { Nav, type Foe } from './mobs'
import { Player, type FirstPersonOptions } from './players'
import type { Ctx } from './types'


// A hero on a plane under a high camera: horde survival, dungeons, farms, shops.
// yaw is the camera turn and never changes by itself. The aim has its own angle.

export interface TopDownCamera {
  /** Metres above the hero. */
  height?: number
  /** How steeply it looks down, radians. 1.57 is straight down. */
  angle?: number
  /** Turn around the hero, radians. 0 looks along +Z. */
  turn?: number
  fov?: number
  /** Lets the player zoom with the mouse wheel: true, or a range such as [0.6, 1.5]. Default false. */
  zoom?: boolean | [number, number]
  /** How far the view leans toward the aim, metres. */
  lead?: number
}
export interface TopDownOptions extends Pick<FirstPersonOptions, 'at' | 'radius' | 'height' | 'health' | 'grace' | 'regen'> {
  body: Character
  walk?: number
  /** Speed while holding sprint. */
  run?: number
  /** 0 (default) makes Space a dodge too. */
  jump?: number
  dodge?: boolean
  /** 'high' three-quarter view, 'iso' isometric, 'top' from above, or your own numbers. */
  camera?: 'high' | 'iso' | 'top' | TopDownCamera
  /** 'mouse': mouse, right stick or drag, else the nearest enemy. 'auto': always the nearest enemy. 'move': where it walks. */
  aim?: 'mouse' | 'auto' | 'move'
  /** Metres in which it aims by itself. */
  autoRange?: number
  /** Body faces the aim while walking any way. Default: true when it holds a gun. */
  strafe?: boolean
  /** Click or tap the ground to walk there, click an enemy to walk up to it. */
  click?: boolean
  /** Distance at which onReach fires for a clicked enemy. */
  reach?: number
  /** Radius of the window that opens in walls in front of the hero. 0 turns it off. */
  window?: number
}

const VIEWS: Record<'high' | 'iso' | 'top', Required<TopDownCamera>> = {
  high: { height: 12, angle: 0.96, turn: 0, fov: 42, lead: 2, zoom: false },
  iso: { height: 19, angle: 0.6155, turn: Math.PI / 4, fov: 24, lead: 1.4, zoom: false },
  top: { height: 17, angle: 1.45, turn: 0, fov: 42, lead: 2.4, zoom: false },
}
const CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" fill="none" stroke-linecap="round"><g stroke="#17191f" stroke-opacity=".55" stroke-width="5"><circle cx="18" cy="18" r="9"/><path d="M18 3v6M18 27v6M3 18h6M27 18h6"/></g><g stroke="#fff" stroke-width="2.4"><circle cx="18" cy="18" r="9"/><path d="M18 3v6M18 27v6M3 18h6M27 18h6"/></g></svg>')}") 18 18, crosshair`
const paths = new WeakMap<Nav, Nav>()
/** Same grid, own goal: mobs walk to the player while the player walks elsewhere. */
function ownPath(nav: Nav): Nav {
  const known = paths.get(nav)
  if (known) return known
  const n: Nav = Object.assign(Object.create(Nav.prototype), nav, { cost: new Float32Array((nav as unknown as { cost: Float32Array }).cost.length).fill(1e9), goalX: 1e9, goalZ: 1e9, age: 9, near: [] })
  paths.set(nav, n)
  return n
}

const wish = new THREE.Vector3(), V = new THREE.Vector3(), O = new THREE.Vector3(), D = new THREE.Vector3(), PIV = new THREE.Vector3(), Z2 = new THREE.Vector2()

export class TopDown extends Player {
  override readonly body: Character
  walk: number; run: number; jump: number
  /** Direction the body faces and direction it aims, radians. */
  facing: number; aimYaw: number
  /** Where it aims: an enemy's middle or a point at chest height. */
  readonly aimPoint = new THREE.Vector3()
  /** Enemy under the cursor or picked automatically. */
  target: Foe | null = null
  aim: 'mouse' | 'auto' | 'move'
  autoRange: number; strafe: boolean; reach: number
  /** 1 is the normal distance, 0.7 is closer. Set it freely. */
  zoom = 1
  rooted = 0
  dodging = 0
  onDodge: (() => void) | null = null
  /** Clicked enemies: called every update while within reach. */
  onReach: ((m: Foe) => void) | null = null
  /** Clicked ground: called on arrival. */
  onArrive: (() => void) | null = null
  /** Where the last click sends it, or null. */
  goal: THREE.Vector3 | null = null
  readonly view: Required<TopDownCamera>
  private chase: Foe | null = null; private goalAt = new THREE.Vector3(); private path: Nav | null = null; private stuck = 0
  private canDodge: boolean; private canClick: boolean; private dodgeWait = 0; private dashX = 0; private dashZ = 0; private dashT = 0; private buffer = 0
  private mouseX = 0; private mouseY = 0; private mouseOn = false; private stickX = 0; private stickY = 0; private stickT = 0; private botT = 0; private pickT = 0
  private camAt = new THREE.Vector3(); private zoomNow = 1; private punchT = 0; private hole: Window
  private cam = { q: new THREE.Quaternion(), p: new THREE.Vector3(), fov: 42, aspect: 1 }

  constructor(ctx: Ctx, o: TopDownOptions) {
    super(ctx, { ...o, radius: o.radius ?? o.body.radius, height: o.height ?? o.body.height }, 0.4, 1.8)
    this.body = o.body
    const gun = !!o.body.weapon && ['rifle', 'pistol', 'shotgun', 'launcher'].includes(o.body.weapon.kind)
    this.walk = o.walk ?? 5.6; this.run = o.run ?? 7.8; this.jump = o.jump ?? 0; this.canDodge = o.dodge ?? true; this.canClick = o.click ?? false
    this.aim = o.aim ?? 'mouse'; this.autoRange = o.autoRange ?? 13; this.strafe = o.strafe ?? gun; this.reach = o.reach ?? 1.8
    const c = o.camera ?? 'high'
    this.view = typeof c === 'string' ? { ...VIEWS[c] } : { ...VIEWS.high, ...c }
    this.yaw = this.view.turn; this.pitch = -this.view.angle
    this.facing = this.aimYaw = this.yaw
    this.hole = new Window(ctx.physics, o.window ?? 2.6)
    if (!this.body.object.parent) ctx.scene.add(this.body.object)
    this.body.onStep ??= () => { ctx.audio.play('step', { at: this.position, volume: 0.5 }); this.onStep?.() }
    ctx.smooth(this.body.object)
    if (this.view.zoom) ctx.input.bind('zoomOut', { keys: ['WheelDown', 'Minus'] }).bind('zoomIn', { keys: ['WheelUp', 'Equal'] })
    if (this.canClick) ctx.input.bind('click', { keys: ['Mouse0'] })
    if (this.canDodge) ctx.input.bind('dodge', { touch: 'Dodge' })
    addEventListener('pointermove', this.pointer); addEventListener('pointerdown', this.pointer)
    if (this.aim === 'mouse' && !ctx.input.touch) ctx.renderer.canvas.style.cursor = CURSOR
    this.snap()
  }
  private pointer = (e: PointerEvent) => {
    const r = this.ctx.renderer.canvas.getBoundingClientRect()
    if (e.pointerType === 'touch' && !this.canClick) return
    this.mouseX = ((e.clientX - r.left) / r.width) * 2 - 1; this.mouseY = 1 - ((e.clientY - r.top) / r.height) * 2; this.mouseOn = true
  }
  protected override snap() { this.camAt.set(0, this.position.y, 0); this.goal = null; this.chase = null; this.dashT = 0; this.place(); this.aimAlong(this.facing) }
  private place() { const o = this.body.object; o.position.copy(this.position); o.rotation.y = this.facing; this.eye.copy(this.position).setY(this.position.y + this.height * 0.62) }
  private aimAlong(yaw: number, far = 8) { this.aimYaw = yaw; this.aimPoint.set(this.position.x + Math.sin(yaw) * far, this.position.y + this.height * 0.62, this.position.z + Math.cos(yaw) * far) }
  get speed() { return Math.hypot(this.velocity.x, this.velocity.z) }
  /** Short burst of movement, for attacks. Goes toward the aim by default. */
  lunge(speed: number, seconds = 0.16, yaw = this.aimYaw) { this.dashX = Math.sin(yaw) * speed; this.dashZ = Math.cos(yaw) * speed; this.dashT = seconds; this.facing = yaw }
  /** Turns the body at once, to the aim by default. */
  face(p: { x: number; z: number } = this.aimPoint) { this.facing = Math.atan2(p.x - this.position.x, p.z - this.position.z) }
  /** Pulls the camera in for a moment. */
  punch(amount = 0.3) { this.punchT = Math.max(this.punchT, amount) }
  /** Walks to a point by itself, around walls when ctx.nav() was called. */
  walkTo(p: PointLike) { this.chase = null; this.goal = toVec(p, this.goalAt); this.stuck = 0 }
  stopWalking() { this.goal = null; this.chase = null }

  /** Used by ctx.bot.aimAt. */
  botAim(p: THREE.Vector3, speed: number) {
    if (!TESTER) return 0
    const want = Math.atan2(p.x - this.position.x, p.z - this.position.z)
    this.botT = 0.25; this.stickT = 0
    this.aimYaw = dampAngle(this.aimYaw, want, speed * 60, 1 / 60)
    this.aimPoint.copy(p)
    return Math.abs(Math.atan2(Math.sin(want - this.aimYaw), Math.cos(want - this.aimYaw)))
  }
  override look(v: THREE.Vector2) {
    const { input } = this.ctx
    if (input.device === 'keys' || this.ctx.bot.active) { this.stickX = this.stickY = 0; return }
    // A right stick points at once. A dragging thumb has to build up a direction first.
    if (input.device === 'pad') { if (Math.hypot(v.x, v.y) > 0.002) { this.stickX = v.x; this.stickY = v.y; this.stickT = 0.3 } return }
    this.stickX += v.x; this.stickY += v.y
    const l = Math.hypot(this.stickX, this.stickY)
    if (l > 0.3) { this.stickX *= 0.3 / l; this.stickY *= 0.3 / l }
    if (l > 0.08 && (v.x || v.y)) this.stickT = 1.1
  }

  /** Ray through the mouse, using the camera of the last drawn frame. */
  private ray() {
    const t = Math.tan((this.cam.fov * Math.PI) / 360)
    O.copy(this.cam.p); return D.set(this.mouseX * t * this.cam.aspect, this.mouseY * t, -1).applyQuaternion(this.cam.q).normalize()
  }
  private underMouse(slack: number): Foe | null {
    let best: Foe | null = null, near = 1e9
    this.ray()
    const look = (m: Foe) => {
      if (m.dead) return
      m.center(V).sub(O); const along = V.dot(D), off = Math.sqrt(Math.max(0, V.lengthSq() - along * along)), q = off - Math.max(m.radius, m.height * 0.42) - slack
      if (q < 0 && off < near) { near = off; best = m }
    }
    this.each(look)
    return best
  }
  /** Point on the ground under the mouse. */
  private groundUnderMouse(out: THREE.Vector3) {
    this.ray()
    const y = this.position.y
    if (D.y > -0.02) return false
    // The camera window lets the player see into a room, so roofs do not count.
    const k = (y - O.y) / D.y
    out.set(O.x + D.x * k, y, O.z + D.z * k)
    const g = this.ctx.physics.groundAt(out.x, out.z, y + 2.2)
    if (g > -Infinity) { const j = (g - O.y) / D.y; out.set(O.x + D.x * j, g, O.z + D.z * j) }
    return true
  }
  private each(fn: (m: Foe) => void) { const { list, crowds } = this.ctx.mobs; for (const m of list) fn(m); for (const c of crowds) for (const m of c.list) fn(m) }
  private nearest(): Foe | null {
    let best: Foe | null = null, near = this.autoRange
    this.each((m) => {
      if (m.dead) return
      // Staying on the same enemy a little longer stops the aim from flickering.
      const d = (Math.hypot(m.position.x - this.position.x, m.position.z - this.position.z) - m.radius) * (m === this.target ? 0.75 : 1)
      if (d < near && this.ctx.physics.sees(this.eye, m.center(V))) { near = d; best = m }
    })
    return best
  }
  private updateAim(dt: number, amount: number) {
    const { input } = this.ctx
    this.stickT -= dt; this.botT -= dt; this.pickT -= dt
    if (this.botT > 0) return
    if (this.aim === 'mouse' && input.device === 'keys' && this.mouseOn && !this.ctx.bot.active) {
      const m = this.underMouse(0.15), h = this.position.y + this.height * 0.62
      this.target = m
      if (m) m.center(this.aimPoint)
      else { this.ray(); const k = D.y < -0.02 ? (h - O.y) / D.y : 60; this.aimPoint.copy(O).addScaledVector(D, k).setY(h) }
      const dx = this.aimPoint.x - this.position.x, dz = this.aimPoint.z - this.position.z
      if (Math.hypot(dx, dz) > 0.35) this.aimYaw = Math.atan2(dx, dz)
      return
    }
    if (this.aim !== 'move' && this.stickT > 0) { this.target = null; this.aimAlong(this.yaw - Math.atan2(this.stickX, this.stickY)); return }
    if (this.aim !== 'move') {
      if (this.target?.dead) this.target = null
      if (this.pickT <= 0) { this.pickT = 0.12; this.target = this.nearest() }
      if (this.target) { this.target.center(this.aimPoint); this.aimYaw = dampAngle(this.aimYaw, Math.atan2(this.aimPoint.x - this.position.x, this.aimPoint.z - this.position.z), 22, dt); return }
    }
    this.aimAlong(amount > 0.12 ? Math.atan2(wish.x, wish.z) : this.facing)
  }
  private clicks() {
    const { input } = this.ctx, held = input.down('click')
    if (!held || !this.mouseOn) return
    const first = input.pressed('click'), m = first ? this.underMouse(0.25) : null
    if (m) { this.chase = m; this.goal = this.goalAt.copy(m.position); return }
    if (this.chase && !first) return
    if (this.groundUnderMouse(this.goalAt)) { this.chase = null; this.goal = this.goalAt; this.stuck = 0; if (first) this.ctx.fx.ring(this.goalAt, { color: this.ctx.theme.accent, radius: 0.9, life: 0.35 }) }
  }
  /** Fills wish with the way to the goal. */
  private follow(dt: number) {
    const m = this.chase
    if (m) this.goal!.copy(m.position)
    const g = this.goal!, d = Math.hypot(g.x - this.position.x, g.z - this.position.z)
    if (m) {
      if (m.dead) { this.stopWalking(); return }
      if (d < this.reach + m.radius) { this.target = m; this.face(m.position); this.onReach?.(m); if (!this.ctx.input.down('click')) this.stopWalking(); return }
    } else if (d < 0.25) { this.goal = null; this.onArrive?.(); return }
    wish.set(g.x - this.position.x, 0, g.z - this.position.z).divideScalar(d || 1)
    const nav = this.ctx.navGrid
    if (nav && d > 1.2 && !this.ctx.physics.sees(V.copy(this.position).setY(this.position.y + 0.5), O.copy(g).setY(g.y + 0.5))) { this.path = ownPath(nav); this.path.aim(g, dt); if (this.path.dir(this.position, V)) wish.copy(V) }
    this.stuck = this.speed < 0.4 ? this.stuck + dt : 0
    if (this.stuck > 0.6 && !m) this.goal = null
  }

  protected step(dt: number) {
    const { input, physics, audio, fx } = this.ctx, v = this.velocity, on = this.enabled && !this.dead
    this.rooted = Math.max(0, this.rooted - dt); this.dodgeWait -= dt
    const mv = on && this.rooted <= 0 ? input.move : Z2, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw)
    wish.set(sy * mv.y - cy * mv.x, 0, cy * mv.y + sy * mv.x)
    if (on && this.canClick) this.clicks()
    if (wish.lengthSq() > 0.02) this.stopWalking(); else if (on && this.goal && this.rooted <= 0) this.follow(dt)
    const amount = Math.min(1, wish.length()), top = (on && input.down('sprint') ? this.run : this.walk) * this.speedScale
    if (on && this.view.zoom) { const z = this.view.zoom, lo = z === true ? 0.65 : z[0], hi = z === true ? 1.5 : z[1]; if (input.pressed('zoomOut')) this.zoom = Math.min(hi, this.zoom * 1.12); if (input.pressed('zoomIn')) this.zoom = Math.max(lo, this.zoom / 1.12) }
    if (on) this.updateAim(dt, amount)
    if (on && this.canDodge && this.dodgeWait <= 0 && this.dodging <= 0 && this.grounded && (input.pressed('dodge') || (this.jump <= 0 && input.pressed('jump')))) {
      const yaw = amount > 0.2 ? Math.atan2(wish.x, wish.z) : this.facing
      this.dodging = 0.42; this.dodgeWait = 0.65; this.safe = Math.max(this.safe, 0.32); this.rooted = 0; this.lunge(this.run * 1.55 * this.speedScale, 0.36, yaw)
      this.body.play('roll', { seconds: 0.46 }); audio.play('dash', { at: this.position }); fx.dust(this.position, 1); this.onDodge?.()
    }
    this.dodging = Math.max(0, this.dodging - dt); this.dashT = Math.max(0, this.dashT - dt)
    if (this.dashT > 0) { v.x = damp(v.x, this.dashX, 30, dt); v.z = damp(v.z, this.dashZ, 30, dt) }
    else { const r = this.grounded ? 14 : 4; v.x = damp(v.x, wish.x * top, r, dt); v.z = damp(v.z, wish.z * top, r, dt) }
    this.buffer = on && this.jump > 0 && input.pressed('jump') ? 0.13 : this.buffer - dt
    if (this.buffer > 0 && this.grounded && this.rooted <= 0) { v.y = this.jump; this.grounded = false; this.buffer = 0; audio.play('jump', { at: this.position }); this.onJump?.() }
    v.y -= physics.gravity * dt
    const r = physics.moveCharacter(this.position, v, dt, { radius: this.radius, height: this.height, grounded: this.grounded })
    this.grounded = r.grounded
    if (r.landed > 3) { audio.play('land', { at: this.position, volume: clamp(r.landed / 14, 0.2, 1) }); fx.dust(this.position, clamp(r.landed / 7, 0.5, 2)); this.onLand?.(r.landed) }
    if (this.dashT <= 0 && on) { if (this.strafe && this.aim !== 'move') this.facing = dampAngle(this.facing, this.aimYaw, 20, dt); else if (amount > 0.12 && this.rooted <= 0) this.facing = dampAngle(this.facing, Math.atan2(wish.x, wish.z), 14, dt) }
    this.place()
    this.forward.subVectors(this.aimPoint, this.eye)
    // Too close to aim properly: shoot level instead of into the floor.
    if (Math.hypot(this.forward.x, this.forward.z) < 0.5) this.forward.set(Math.sin(this.aimYaw), 0, Math.cos(this.aimYaw)); else this.forward.normalize()
    const b = this.body
    b.grounded = this.grounded; b.rise = v.y; if (this.strafe) b.aimPitch = Math.asin(clamp(this.forward.y, -1, 1))
    b.move(v.x, v.z); b.update(dt)
  }

  frame(dt: number, alpha: number) {
    const cam = this.ctx.camera, view = this.view, lead = view.lead * (this.aim === 'move' ? 0.4 : 1)
    this.punchT = damp(this.punchT, 0, 6, dt); this.zoomNow = damp(this.zoomNow, this.zoom, 8, dt)
    PIV.lerpVectors(this.prev, this.position, alpha)
    // Lean toward the aim, but only a little when the enemy is close.
    let lx = 0, lz = 0
    if (!this.dead) { const dx = this.aimPoint.x - PIV.x, dz = this.aimPoint.z - PIV.z, l = Math.hypot(dx, dz) || 1, k = clamp(l / 9) * lead; lx = (dx / l) * k; lz = (dz / l) * k }
    this.camAt.x = damp(this.camAt.x, lx, 3, dt); this.camAt.z = damp(this.camAt.z, lz, 3, dt)
    this.camAt.y = Math.abs(this.camAt.y - PIV.y) > 6 ? PIV.y : damp(this.camAt.y, PIV.y, 7, dt)
    const tall = cam.aspect < 1 ? 1 + (1 - cam.aspect) * 0.75 : 1, up = view.height * this.zoomNow * tall * (1 - this.punchT * 0.35), back = up / Math.tan(view.angle)
    this.hole.frame(dt, PIV, this.height, cam.position)
    cam.position.set(PIV.x + this.camAt.x - Math.sin(this.yaw) * back, this.camAt.y + this.height * 0.5 + up, PIV.z + this.camAt.z - Math.cos(this.yaw) * back)
    cam.rotation.set(-view.angle, this.yaw + Math.PI, 0, 'YXZ')
    if (Math.abs(cam.fov - view.fov) > 0.01) { cam.fov = view.fov; cam.updateProjectionMatrix() }
    this.cam.q.copy(cam.quaternion); this.cam.p.copy(cam.position); this.cam.fov = cam.fov; this.cam.aspect = cam.aspect
  }
  override dispose() {
    super.dispose(); this.hole.dispose(); this.body.dispose()
    removeEventListener('pointermove', this.pointer); removeEventListener('pointerdown', this.pointer)
    this.ctx.renderer.canvas.style.cursor = ''
  }
}
