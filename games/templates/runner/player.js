import { angleDelta, clamp, damp, dampAngle, humanoid, lerp, Player, sculpt, shade, TAU, THREE } from '@ploot/engine'
import { colors, flyingCap } from './looks.js'
import { CUT, FALL, readMoves } from './moves.js'

// The explorer: running, jumping, dashing, gliding, wall kicks and the camera.

/** Looks sold as cosmetics. effect.key "skin" picks one by its value. */
const SKINS = {
  0: {}, 1: { main: '#fdfdfb', trim: '#2f7fe0', cloth: '#4c6fae', scarf: '#2f7fe0' }, 2: { main: '#4a4f66', trim: '#8f9bff', cloth: '#33374a', scarf: '#8f9bff' }, 3: { main: '#ffe28a', trim: '#5a3b8c', cloth: '#7a57b8', scarf: '#5a3b8c' },
  4: { main: '#e7efd2', trim: '#4f9a4a', cloth: '#7a6a45', scarf: '#4f9a4a' }, 5: { main: '#ffe4ec', trim: '#ef6fa0', cloth: '#b7739a', scarf: '#ef6fa0' }, 6: { main: '#dff3f7', trim: '#159aa8', cloth: '#2c6a7a', scarf: '#159aa8' },
  7: { main: '#f1e6ff', trim: '#8a52d6', cloth: '#574082', scarf: '#8a52d6' }, 8: { main: '#ffd9b8', trim: '#d9642a', cloth: '#5d4a42', scarf: '#d9642a' }, 9: { main: '#e8edf2', trim: '#2b303c', cloth: '#5b6676', scarf: '#2b303c' },
}
const CLIPS = {
  flip: { seconds: 0.42, keys: [{ t: 0, pose: { hips: [0], armR: [2.2, 0.4], armL: [2.2, 0.4] } }, { t: 0.25, pose: { hips: [1.5], spine: [0.4], legL: [1.5], shinL: [2], legR: [1.6], shinR: [2.1], armR: [1.1, 0.3], foreR: [1.5], armL: [1.1, 0.3], foreL: [1.5] } }, { t: 0.75, pose: { hips: [5.2], spine: [0.4], legL: [1.4], shinL: [1.9], legR: [1.5], shinR: [2], armR: [1.2, 0.3], foreR: [1.4], armL: [1.2, 0.3], foreL: [1.4] } }, { t: 1, pose: { hips: [TAU], spine: [0], legL: [0.3], shinL: [0.5], legR: [0.1], shinR: [0.4], armR: [1.2, 1], foreR: [0.3], armL: [1.2, 1], foreL: [0.3] } }] },
  dash: { seconds: 0.3, keys: [{ t: 0, pose: { hips: [0.5], chest: [0.1] } }, { t: 0.2, pose: { hips: [1.15], spine: [0.05], chest: [-0.1], head: [-0.7], armR: [-0.5, 0.35], foreR: [0.1], armL: [-0.5, 0.35], foreL: [0.1], legL: [-0.15], shinL: [0.2], legR: [0.1], shinR: [0.35] } }, { t: 0.75, pose: { hips: [1.05], head: [-0.6], armR: [-0.5, 0.4], armL: [-0.5, 0.4], legL: [-0.1], shinL: [0.25], legR: [0.15], shinR: [0.4] } }, { t: 1, pose: { hips: [0.2], armR: [0.3, 0.6], armL: [0.3, 0.6], legL: [0.3], shinL: [0.6], legR: [0], shinR: [0.4] } }] },
  glide: { seconds: 0.2, hold: true, keys: [{ t: 0, pose: { armR: [1.8, 0.4], armL: [1.8, 0.4] } }, { t: 1, pose: { hips: [0.32], spine: [0.05], chest: [-0.12], head: [-0.2], armR: [2.85, 0.42], foreR: [0.25], armL: [2.85, 0.42], foreL: [0.25], legL: [-0.12], shinL: [0.55], legR: [0.12], shinR: [0.75] } }] },
}

const wish = new THREE.Vector3(), pivot = new THREE.Vector3(), back = new THREE.Vector3(), side = new THREE.Vector3(), NONE = new THREE.Vector2()

/** The explorer with the look the player owns. Also used on the title screen. seat: with others everybody wears the colour of his seat, so all know who is who. */
export function explorerBody(ctx, seat = null) {
  const skin = SKINS[Math.round(seat ? seat.look('skin') : ctx.coin.bonus('skin')) % 10] ?? {}, t = ctx.theme, trim = (!seat || seat.me) && ctx.coin.unlocked('gold') ? '#f2bb35' : skin.trim ?? (seat ? '#fff3df' : t.primary), main = seat ? seat.color : skin.main ?? t.secondary, height = 1.42, heads = 3.3
  const body = humanoid({ look: 'adventurer', height, heads, hair: 'short', colors: { main, trim, cloth: skin.cloth ?? '#4f7f8c', dark: '#6b4330', hair: '#6a3f28', skin: '#f2a772' }, scarf: seat ? seat.color : skin.scarf ?? trim })
  const s = sculpt(); flyingCap(s, { ...colors(t), leather: skin.cap ?? '#8c5636' }, height / heads)
  const cap = s.mesh(); body.bones.head.add(cap)
  for (const [name, clip] of Object.entries(CLIPS)) body.define(name, clip)
  const free = body.dispose.bind(body)
  body.dispose = () => { for (const m of cap.children) m.geometry.dispose(); free() }
  return { body, trim, main }
}

/** Cloth wing the explorer hangs from while gliding. */
export function wing(main, stripe) {
  const s = sculpt(), n = 8, x = (t) => t * 1.2, y = (t) => -t * t * 0.42, z = (t) => -(Math.abs(t) ** 1.5) * 0.3, deep = (t) => 0.44 * (1 - t * t * 0.62)
  // Eight cloth panels in two colours, bent into a shallow arc.
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 - 1, b = ((i + 1) / n) * 2 - 1, t = (a + b) / 2, half = Math.hypot(x(b) - x(a), y(b) - y(a)) / 2 + 0.006
    s.group({ at: [x(t), y(t), z(t)], rot: [0, 0, Math.atan2(y(b) - y(a), x(b) - x(a))] }, () => s.loft([-1, 0, 1].map((k) => ({ at: [0, (1 - k * k) * 0.05, k * deep(t)], w: half, d: 0.018, n: 5 })), { color: i % 2 ? stripe : main, seg: 12, shade: 0 }))
  }
  const edge = (k) => [-1, -0.6, -0.25, 0, 0.25, 0.6, 1].map((t) => [x(t), y(t), z(t) + k * deep(t)])
  s.tube(edge(1), 0.028, { color: shade(main, -0.3), seg: 6 }); s.tube(edge(-1), 0.018, { color: shade(main, -0.3), seg: 6 })
  s.mirror((q) => { s.tube([[q * 0.7, -0.15, 0.1], [q * 0.27, -0.66, 0.02]], 0.013, { color: shade(main, -0.4), seg: 5, steps: 2 }); s.tube([[q * 0.36, -0.05, -0.3], [q * 0.27, -0.66, 0.02]], 0.013, { color: shade(main, -0.4), seg: 5, steps: 2 }) })
  s.capsule(0.03, 0.72, { at: [0, -0.66, 0.02], rot: [0, 0, Math.PI / 2], color: '#8a5a3c', seg: 8 })
  return s.mesh()
}

/** Soft dark spot under the feet, so every landing is easy to judge. */
function spot() {
  const n = 64, data = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) { const d = Math.hypot((i % n) - 31.5, Math.floor(i / n) - 31.5) / 31.5; data[i * 4 + 3] = 255 * clamp((1 - d) * 2.4) }
  const map = new THREE.DataTexture(data, n, n); map.needsUpdate = true; map.magFilter = THREE.LinearFilter
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, color: '#1c2740', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))
  m.renderOrder = 2
  return m
}

export class Explorer extends Player {
  capture = true

  constructor(ctx, o) {
    super(ctx, { ...o, radius: 0.34, height: 1.35 }, 0.34, 1.35)
    const look = explorerBody(ctx, ctx.room.together ? ctx.room.me : null)
    this.m = readMoves(ctx)
    this.body = look.body
    this.wing = wing(look.trim, look.main); this.wing.position.set(0, 2.12, 0.1); this.wing.visible = false; this.wingSize = 0
    this.body.object.add(this.wing)
    this.spot = spot()
    ctx.scene.add(this.body.object, this.spot); ctx.smooth(this.body.object)
    this.body.onStep = () => ctx.audio.play('step', { at: this.position, volume: 0.6 })
    this.facing = this.yaw; this.pitch = -0.3
    /** Collider under the feet, or null in the air. touchdown is set for one update after a landing. */
    this.ground = null; this.touchdown = false
    this.coyote = this.buffer = this.jumps = this.dashes = this.dashT = this.dashWait = this.locked = this.wallT = this.air = 0
    this.glideLeft = this.m.glideSeconds; this.gliding = false; this.amount = 0; this.short = false; this.lift = 0; this.squash = 0
    /** True while a flower or an updraft carries the explorer, so the camera climbs along. */
    this.soar = false; this.trail = 2.3
    this.dashX = this.dashZ = this.wallX = this.wallZ = 0
    /** Yaw of the path ahead. The camera drifts there when nobody turns it. */
    this.guide = this.yaw; this.idleLook = 9
    this.camY = this.position.y; this.far = this.distance = ctx.num('cameraDistance'); this.fovNow = 60; this.kickFov = 0; this.leadX = this.leadZ = 0
    /** Called for every drawn frame. */
    this.onFrame = null
    this.snap()
  }

  get speed() { return Math.hypot(this.velocity.x, this.velocity.z) }
  /** teleport() ends here: the camera follows at once. */
  snap() { if (!this.body) return; this.camY = this.position.y; this.facing = this.guide = this.yaw; this.ground = null; this.dashT = this.locked = 0; this.glide(false); this.pose(0) }
  look(v) { if (Math.abs(v.x) + Math.abs(v.y) > 0.0005) this.idleLook = 0; this.yaw -= v.x; this.pitch = clamp(this.pitch + v.y, -1.2, 0.5) }

  refill() { this.jumps = this.m.airJumps; this.dashes = 1; this.glideLeft = this.m.glideSeconds }
  glide(on) { if (this.gliding === on) return; this.gliding = on; if (on) { this.body.play('glide'); this.ctx.audio.play('swing', { volume: 0.35, pitch: 0.7 }) } else this.body.stop() }

  /** Leaves the ground at a speed. Everything that lifts the explorer goes through here. */
  leap(up, short = false) { this.velocity.y = up; this.grounded = false; this.ground = null; this.short = short; this.coyote = this.buffer = 0; this.air = 0; this.glide(false); this.squash = -0.16 }
  /** Flowers and critters throw the explorer up and give back the air moves. */
  bounce(up) { this.refill(); this.dashT = 0; this.leap(up); this.soar = up > 12; this.body.play('flip') }

  dash(amount) {
    const { audio, fx } = this.ctx, yaw = amount > 0.2 ? Math.atan2(wish.x, wish.z) : this.facing, sp = this.m.dashSpeed * Math.sqrt(this.speedScale)
    if (!this.grounded) this.dashes--
    this.glide(false)
    this.dashT = this.m.dashSeconds; this.dashWait = this.m.dashSeconds + 0.3; this.dashX = Math.sin(yaw) * sp; this.dashZ = Math.cos(yaw) * sp; this.facing = yaw; this.locked = 0; this.kickFov = 9
    this.body.play('dash', { seconds: this.m.dashSeconds + 0.1 }); audio.play('dash', { at: this.position }); fx.dust(this.position, 1.4, '#ffffff'); this.onDash?.()
  }

  kick() {
    const { audio, fx } = this.ctx, m = this.m
    this.velocity.x = this.wallX * m.kickAway; this.velocity.z = this.wallZ * m.kickAway
    this.facing = Math.atan2(this.wallX, this.wallZ); this.locked = 0.17; this.wallT = 0
    this.dashes = 1; this.leap(m.kickUp); this.body.play('flip'); audio.play('jump', { pitch: 1.25 }); fx.dust(side.set(this.position.x - this.wallX * 0.3, this.position.y + 0.4, this.position.z - this.wallZ * 0.3), 1.2, '#ffffff'); this.onKick?.()
  }

  step(dt) {
    const { input, physics, audio, fx } = this.ctx, m = this.m, v = this.velocity, on = this.enabled && !this.dead
    const stick = on && this.locked <= 0 ? input.move : NONE, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw)
    wish.set(sin * stick.y - cos * stick.x, 0, cos * stick.y + sin * stick.x)
    const amount = Math.min(1, wish.length()), top = m.run * this.speedScale * (this.gliding ? 1.08 : 1)
    this.idleLook += dt; this.dashWait -= dt; this.locked -= dt; this.wallT -= dt; this.air = this.grounded ? 0 : this.air + dt

    // Dash: flat, fast, once per jump.
    if (on && input.pressed('dash') && this.dashWait <= 0 && (this.grounded || this.dashes > 0)) this.dash(amount)
    const dashing = this.dashT > 0
    if (dashing) { this.dashT -= dt; v.x = this.dashX; v.z = this.dashZ; v.y = this.grounded ? v.y : 0; if (this.dashT <= 0) { v.x *= 0.55; v.z *= 0.55 } }
    else if (this.locked <= 0) { const r = this.grounded ? (amount > 0.05 ? 13 : 16) : amount > 0.05 ? 6.5 : 3.5; v.x = damp(v.x, wish.x * top, r, dt); v.z = damp(v.z, wish.z * top, r, dt) }

    // Jumps. A press just before landing or just after leaving an edge still counts.
    this.buffer = on && input.pressed('jump') ? m.buffer : this.buffer - dt
    this.coyote = this.grounded ? m.coyote : this.coyote - dt
    if (this.grounded) this.refill()
    if (this.buffer > 0) {
      if (this.coyote > 0) { this.dashT = 0; this.leap(m.jump, true); audio.play('jump', { at: this.position }); fx.dust(this.position, 0.7, '#ffffff'); this.onJump?.() }
      else if (this.wallT > 0) this.kick()
      // Pressing early after a flower must not eat the launch, so the press waits.
      else if (this.jumps > 0 && v.y < m.airJump * 0.7) { this.jumps--; this.dashT = 0; this.leap(m.airJump, true); this.body.play('flip'); audio.play('jump', { at: this.position, pitch: 1.18 }); fx.ring(this.position, { radius: 1.1, life: 0.28 }); this.onJump?.() }
    }

    // Gravity, updrafts and the glider.
    const wing = on && !dashing && this.lift <= 0 && !this.grounded && input.down('jump') && v.y < 0.4 && this.air > 0.22 && this.glideLeft > 0
    if (wing !== this.gliding) this.glide(wing)
    if (this.lift > 0) { if (this.grounded && this.lift > 1) this.leap(2); v.y = damp(v.y, this.lift, 4.2, dt); this.refill(); this.short = false; this.lift = 0; this.soar = true }
    else if (wing && v.y < -m.glideFall * 0.6) v.y = damp(v.y, -m.glideFall, 9, dt)
    else if (!dashing || this.grounded) v.y = Math.max(-24, v.y - m.gravity * (v.y < 0 ? FALL : this.short && !input.down('jump') ? CUT : 1) * dt)
    if (wing) this.glideLeft -= dt
    if (this.wallT > 0 && v.y < -3 && amount > 0.3) v.y = damp(v.y, -3, 9, dt)

    const was = this.grounded, r = physics.moveCharacter(this.position, v, dt, { radius: this.radius, height: this.height, step: 0.42, grounded: this.grounded })
    const ground = physics.ground
    this.grounded = r.grounded; this.ground = r.grounded ? ground : null
    if (r.grounded) this.soar = false
    if (r.grounded && !was) this.touchdown = true
    if (r.wall && !r.grounded) this.touchWall(amount)
    if (r.landed > 2) {
      this.glide(false); this.squash = clamp(r.landed / 26, 0.08, 0.3); this.short = false
      audio.play('land', { at: this.position, volume: clamp(r.landed / 14, 0.25, 0.9) }); fx.dust(this.position, clamp(r.landed / 8, 0.5, 1.8), '#fff6e6'); this.onLand?.(r.landed)
    }
    // In the air the body follows the flight, so braking with the stick does not turn it around.
    const fly = !this.grounded && this.speed > 1.6
    if (!dashing && this.locked <= 0 && amount > 0.12) this.facing = dampAngle(this.facing, fly ? Math.atan2(v.x, v.z) : Math.atan2(wish.x, wish.z), this.grounded ? 14 : fly ? 9 : 2, dt)
    this.pose(dt)

    this.amount = amount
    this.eye.set(this.position.x, this.position.y + this.height * 0.86, this.position.z)
    this.forward.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch))
  }

  /** Remembers a wall for a kick and hops over the last bit of a ledge. */
  touchWall(amount) {
    const { physics } = this.ctx, p = this.position, l = Math.hypot(physics.lastPush.x, physics.lastPush.z)
    if (l < 1e-6) return
    const nx = physics.lastPush.x / l, nz = physics.lastPush.z / l, into = amount > 0.25 && wish.x * nx + wish.z * nz < -0.2
    const edge = physics.groundAt(p.x - nx * 0.62, p.z - nz * 0.62, p.y + 1.05, 0.1)
    if (edge > p.y + 0.02 && edge - p.y < 1.05) { if (into && this.velocity.y < 5) { this.velocity.y = Math.max(this.velocity.y, Math.sqrt(2 * this.m.gravity * (edge - p.y + 0.2))); this.short = false } return }
    this.wallX = nx; this.wallZ = nz; this.wallT = 0.13
  }

  pose(dt) {
    const b = this.body, o = b.object, v = this.velocity
    this.squash = damp(this.squash, 0, 11, dt); this.wingSize = damp(this.wingSize, this.gliding ? 1 : 0, this.gliding ? 16 : 22, dt)
    this.wing.visible = this.wingSize > 0.05; this.wing.scale.set(this.wingSize, this.wingSize, 0.4 + this.wingSize * 0.6)
    o.position.copy(this.position); o.rotation.y = this.facing; o.scale.set(1 + this.squash * 0.5, 1 - this.squash, 1 + this.squash * 0.5)
    b.grounded = this.grounded; b.rise = v.y; b.move(v.x, v.z)
    if (dt > 0) b.update(dt)
  }

  frame(dt, alpha) {
    const cam = this.ctx.camera, ph = this.ctx.physics, tall = cam.aspect < 0.8
    pivot.lerpVectors(this.prev, this.position, alpha)
    // Shadow spot, straight below.
    const floor = ph.groundAt(pivot.x, pivot.z, pivot.y + 0.5, 0.2), drop = pivot.y - floor
    this.spot.visible = floor > -Infinity && drop < 14 && !this.dead
    if (this.spot.visible) { this.spot.position.set(pivot.x, floor + 0.035, pivot.z); this.spot.scale.setScalar(lerp(0.95, 1.5, clamp(drop / 6))); this.spot.material.opacity = lerp(0.5, 0.36, clamp(drop / 7)) }
    // The view drifts along the path when nobody turns it, and keeps its height through a normal hop.
    if (this.idleLook > 0.9 && this.amount > 0.35) { const off = angleDelta(this.yaw, this.guide); if (Math.abs(off) < 2.2) this.yaw += off * (1 - Math.exp(-1.5 * dt)); this.pitch = damp(this.pitch, -0.3, 0.7, dt) }
    this.trail = damp(this.trail, this.soar ? 0.5 : 2.3, 5, dt)
    this.camY = damp(this.camY, this.grounded ? pivot.y : clamp(this.camY, pivot.y - this.trail, pivot.y + 0.2), this.grounded ? 7 : this.soar ? 13 : 9, dt)
    this.leadX = damp(this.leadX, this.velocity.x * 0.13, 2.5, dt); this.leadZ = damp(this.leadZ, this.velocity.z * 0.13, 2.5, dt)
    pivot.x += this.leadX; pivot.z += this.leadZ; pivot.y = this.camY + 1.55
    back.set(-Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch))
    let want = this.distance * (tall ? 1.18 : 1)
    const hit = ph.raycast(pivot, back, want + 0.3, { layers: 'world' })
    if (hit) want = Math.max(1.4, hit.distance - 0.3)
    this.far = damp(this.far, want, want < this.far ? 14 : 3, dt)
    cam.position.copy(pivot).addScaledVector(back, this.far)
    const low = ph.groundAt(cam.position.x, cam.position.z, cam.position.y + 0.5, 0.2) + 0.35
    if (cam.position.y < low) cam.position.y = low
    cam.rotation.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ')
    this.kickFov = damp(this.kickFov, 0, 5, dt); this.fovNow = damp(this.fovNow, (tall ? 72 : 60) + clamp((this.speed - 6) / 4) * 3, 4, dt)
    const fov = this.fovNow + this.kickFov
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix() }
    this.onFrame?.(dt, alpha)
  }

  dispose() { super.dispose(); this.spot.removeFromParent(); this.spot.geometry.dispose(); this.spot.material.map.dispose(); this.spot.material.dispose(); this.wing.traverse((o) => o.geometry?.dispose()); this.body.dispose() }
}

/** Makes the explorer the active controller, the way ctx.thirdPerson does for the built-in one. */
export function createPlayer(ctx, at, yaw) {
  const { coin, input } = ctx
  input.bind('jump', { touch: 'Jump', big: true }).bind('dash', { keys: ['ShiftLeft', 'ShiftRight', 'KeyE', 'Mouse0'], pad: [2, 5], touch: 'Dash' })
  const p = new Explorer(ctx, { at, yaw, health: ctx.num('playerHealth') + coin.bonus('health'), grace: 1.1 })
  p.speedScale = clamp(coin.effect('speed'), 0.7, 1.6)
  ctx.player = p; input.capture(p.capture && !ctx.bot.active)
  return p
}
