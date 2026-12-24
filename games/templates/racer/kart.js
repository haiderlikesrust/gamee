import { angleDelta, approach, clamp, damp, dampAngle, lerp, THREE, Vehicle } from '@ploot/engine'
import { spot } from './track.js'

// How a kart drives. The same class carries the player and the rivals: the player
// reads the input, rivals call control(). It replaces the engine's stock vehicle
// because the road is banked and the drift charges in three stages.

export const STAGE_COLORS = ['#ffffff', '#4fd8ff', '#ffb02e', '#ff4fa3']
const UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), V = new THREE.Vector3(), LOOK = new THREE.Vector3(), PIVOT = new THREE.Vector3()

export class Kart extends Vehicle {
  /** With others: what the other screens need to drive this kart like here. */
  static TRAVELS = ['dir', 'pace', 'slide', 'steerNow', 'boosting', 'boostPower', 'drifting', 'driftHeld', 'driftFor', 'stage', 'climb', 'air', 'spin', 'spinFor', 'falling', 'total', 'holds']
  constructor(ctx, o) {
    super(ctx, { model: o.model, at: o.at, yaw: o.yaw, player: o.player, topSpeed: ctx.num('topSpeed'), radius: 0.98 })
    this.track = o.track; this.racer = o.racer; this.name = o.racer.name
    this.p = { accel: ctx.num('acceleration'), steer: ctx.num('steering'), drift: ctx.num('driftTurn'), boost: ctx.num('boostPower'), charge: ctx.num('driftCharge'), off: ctx.num('offRoad') }
    this.on = spot(); this.dir = this.yaw; this.pace = 0; this.last = new THREE.Vector3(); this.shove = new THREE.Vector3()
    this.steerNow = 0; this.slide = 0; this.stage = 0; this.driftFor = 0; this.driftHeld = false; this.climb = 0; this.air = 0; this.hopT = 0; this.trick = 0; this.tricked = false
    this.spin = 0; this.spinFor = 1; this.guard = 0; this.draft = 0; this.lifted = 0; this.falling = false
    this.power = 1; this.boostPower = 1; this.holds = 0; this.handicap = 1; this.sturdy = 1; this.bank = new THREE.Vector3(0, 1, 0)
    this.cam = { yaw: this.yaw, y: this.position.y, fov: 60, dist: 5, roll: 0, jolt: 0, x: 0 }
    this.track.settle(this.position, this.radius, this.on); this.pose(1)
  }

  // ---- Things that happen to a kart ------------------------------------------
  boost(seconds, power = 1, silent = false) { this.boosting = Math.max(this.boosting, seconds * this.power); this.boostPower = power; this.pace = Math.max(this.pace, this.topSpeed * this.speedScale * 0.8); this.cam.jolt = 1; if (!silent) { this.ctx.audio.play('boost', { at: this.driven ? undefined : this.position, volume: this.driven ? 0.9 : 0.35 }); this.onBoost?.() } }
  /** Loses control for a moment. Returns false when the kart was still protected. */
  spinOut(seconds = 1) {
    if (this.guard > 0 || this.spin > 0 || this.falling) return false
    this.spin = this.spinFor = seconds / this.sturdy; this.guard = this.spin + 1.4; this.endDrift(false); this.boosting = 0; this.pace *= 0.45
    return true
  }
  endDrift(pay) {
    if (!this.drifting) return
    const s = this.stage
    this.drifting = 0; this.stage = 0; this.driftFor = 0; this.charge = 0
    if (pay && s) { this.boost([0, 0.6, 1.1, 1.75][s], 1 + s * 0.06); this.onDrift?.(s) }
  }
  put(s, side = 0) {
    const p = this.track.point(s, side), yaw = this.track.heading(s)
    this.on.i = -1; this.on.cut = null; this.falling = false; this.air = this.climb = 0
    this.position.copy(p); this.prev.copy(p); this.velocity.set(0, 0, 0); this.shove.set(0, 0, 0); this.last.set(0, 0, 0)
    this.yaw = this.dir = this.cam.yaw = yaw; this.cam.y = p.y; this.pace = 0; this.grounded = true; this.slide = 0; this.spin = 0; this.drifting = 0; this.stage = 0
    this.track.settle(this.position, this.radius, this.on); this.pose(1)
  }
  snap() {}
  /** The engine has set what its driver's screen said about it. */
  placed() { this.last.copy(this.velocity); this.shove.set(0, 0, 0); this.on.i = -1; this.on.cut = null; this.track.settle(this.position, this.radius, this.on); this.lastS = this.on.s }

  // ---- Driving ---------------------------------------------------------------
  step(dt) {
    if (!this.on) return
    const { input } = this.ctx, on = this.enabled && !this.falling && this.spin <= 0
    if (this.driven && !this.auto) {
      const touch = input.device === 'touch', pad = input.device === 'pad', y = input.move.y
      this.throttle = clamp((touch ? (y < -0.55 ? -1 : 1) : pad ? 0 : y) + (pad ? (input.down('gas') ? 1 : 0) - (input.down('brake') ? 1 : 0) : 0), -1, 1)
      const x = input.move.x * (touch ? 1.45 : 1)
      this.turn = clamp(Math.sign(x) * Math.abs(x) ** (touch || pad ? 1.25 : 1), -1, 1); this.wantDrift = input.down('drift')
    }
    const t = on ? this.throttle : 0, turn = on ? this.turn : 0, want = on && this.wantDrift, was = this.pace
    // Bumps from other karts arrive as a change of velocity since our last step.
    V.copy(this.velocity).sub(this.last); this.shove.x += V.x; this.shove.z += V.z
    this.shove.multiplyScalar(Math.exp(-6 * dt)); if (this.shove.lengthSq() > 160) this.shove.setLength(12.6)

    this.boosting = Math.max(0, this.boosting - dt); this.guard = Math.max(0, this.guard - dt)
    if (this.spin > 0) this.spin = Math.max(0, this.spin - dt)
    if (t < -0.5) this.boosting = 0
    const fast = this.boosting > 0, soft = this.grounded && !fast ? (this.on.ground === 'soft' ? this.p.off + 0.14 : this.on.cut ? this.on.cut.pace : 1) : 1
    const top = this.topSpeed * this.speedScale * this.handicap * soft * (fast ? this.p.boost * (this.boostPower ?? 1) : 1) * (this.draft > 0.25 ? 1.05 : 1) * (this.drifting ? 0.965 : 1)
    this.steerNow = approach(this.steerNow, turn, (Math.abs(turn) > Math.abs(this.steerNow) && Math.sign(turn) === Math.sign(this.steerNow || turn) ? 5.5 : 9) * dt)

    if (this.grounded) {
      if (fast || t > 0) { const k = fast ? 1 : t, room = 1 - this.pace / top; this.pace = room > 0 ? Math.min(top, this.pace + this.p.accel * (fast ? 2.6 : 1) * k * clamp(room * 2.6, 0.06, 1) * dt) : damp(this.pace, top, fast ? 1.4 : soft < 1 ? 3 : 1.1, dt) }
      else if (t < 0) this.pace = this.pace > 0.5 ? Math.max(0, this.pace + t * this.p.accel * 2.1 * dt) : Math.max(-top * 0.28, this.pace + t * this.p.accel * 0.6 * dt)
      else this.pace = damp(this.pace, 0, this.spin > 0 ? 2.4 : 0.8, dt)
      this.pace -= this.on.slope * 5.5 * dt
    }
    this.driftStep(dt, turn, want)

    const k = clamp(this.pace / (this.topSpeed * this.speedScale), -0.4, 1.35), grip = clamp(Math.abs(this.pace) / 6) * (1.75 - 0.75 * clamp(Math.abs(k)))
    const rate = this.drifting ? this.p.drift * (0.62 * this.drifting + 0.5 * this.steerNow) * Math.min(1, 0.55 + k * 0.45) : this.p.steer * this.steerNow * grip
    this.dir -= rate * (this.grounded ? 1 : 0.6) * Math.sign(this.pace || 1) * dt
    this.slide = damp(this.slide, this.drifting * (0.33 + 0.13 * Math.max(0, this.steerNow * this.drifting)), 7, dt)
    this.yaw = this.dir - this.slide

    const v = this.velocity, dx = Math.sin(this.dir), dz = Math.cos(this.dir), y0 = this.position.y
    v.x = dx * this.pace + this.shove.x; v.z = dz * this.pace + this.shove.z
    this.position.x += v.x * dt; this.position.z += v.z * dt
    const st = this.track.settle(this.position, this.radius, this.on)
    if (st.hit > 0) this.wall(st, v, dt)
    this.ride(st, y0, dt)

    this.lifted = damp(this.lifted, clamp((this.pace - was) / dt / 26, -1, 1), 7, dt); this.speed = this.pace; this.last.copy(v)
    this.hopT = Math.max(0, this.hopT - dt)
    this.model.update(dt, { speed: clamp(this.pace / this.topSpeed, 0, 1.4), turn: this.steerNow, drift: this.slide * 2.4, boost: fast ? 1 : clamp(t) * 0.12 * clamp(k), pitch: -this.lifted * 0.07 + (this.grounded ? 0 : clamp(-this.climb * 0.012, -0.12, 0.16)), cheer: this.cheer })
    this.pose(dt)
    this.eye.copy(this.position).setY(this.position.y + 1.2); this.forward.set(dx, 0, dz)
  }
  driftStep(dt, turn, want) {
    if (want && !this.driftHeld && this.grounded && this.pace > 8) { this.hopT = 0.18; this.ctx.audio.play('jump', { at: this.driven ? undefined : this.position, volume: this.driven ? 0.4 : 0.15, pitch: 1.3 }) }
    if (want && !this.drifting && this.grounded && this.pace > this.topSpeed * 0.4 && Math.abs(turn) > 0.22) { this.drifting = Math.sign(turn); this.driftFor = 0; this.stage = 0 }
    if (!this.grounded && want && !this.driftHeld && this.air > 0.12 && !this.tricked) { this.tricked = true; this.trick = 0.55; this.trickSide = Math.sign(turn) || 1; this.onTrick?.() }
    this.driftHeld = want
    if (!this.drifting) return
    if (this.pace < this.topSpeed * 0.32) return this.endDrift(false)
    if (!want) return this.endDrift(true)
    if (!this.grounded) return
    this.driftFor += dt * this.p.charge * (0.8 + 0.45 * clamp(turn * this.drifting) - 0.25 * clamp(-turn * this.drifting))
    const s = this.driftFor > 2.8 ? 3 : this.driftFor > 1.6 ? 2 : this.driftFor > 0.65 ? 1 : 0
    this.charge = this.driftFor > 1.6 ? clamp((this.driftFor - 1.6) / 1.2) : this.driftFor > 0.65 ? (this.driftFor - 0.65) / 0.95 : this.driftFor / 0.65
    if (s > this.stage) { this.stage = s; this.onStage?.(s) }
  }
  /** Slides along a wall. Only the part of the speed that goes into it is lost. */
  wall(st, v, dt) {
    const into = -(v.x * st.nx + v.z * st.nz)
    if (into <= 0) return
    const along = Math.atan2(st.nx, st.nz) + (Math.PI / 2) * (Math.sin(this.dir) * st.nz - Math.cos(this.dir) * st.nx > 0 ? 1 : -1)
    this.pace *= 1 - clamp((into - 2) / 52, 0, 0.5)
    this.dir += clamp(angleDelta(this.dir, along), -1, 1) * clamp(dt * 7 + into * 0.012)
    this.shove.x += st.nx * Math.min(5, 1 + into * 0.3); this.shove.z += st.nz * Math.min(5, 1 + into * 0.3)
    if (into > 9) this.endDrift(false)
    this.onWall?.(into, st)
  }
  ride(st, y0, dt) {
    const floor = st.y
    if (this.grounded) {
      const drop = y0 - floor, ride = this.climb * dt
      if (drop > 0.32 + Math.max(0, -ride)) { this.grounded = false; this.air = 0; this.tricked = false; this.trick = 0 } else { this.position.y = floor; this.climb = lerp(this.climb, clamp((floor - y0) / dt, -16, 14), 0.4) }
    }
    if (!this.grounded) {
      this.air += dt; this.climb -= 25 * dt; this.position.y = y0 + this.climb * dt; this.trick = Math.max(0, this.trick - dt)
      if (this.position.y <= floor && y0 > floor - 2.2) {
        this.position.y = floor; this.grounded = true
        if (this.air > 0.3) { this.cam.jolt = -1; this.onLanded?.(this.air); if (this.tricked && this.trick <= 0) this.boost(0.75, 1) }
        this.climb = 0; this.tricked = false; this.trick = 0
      } else if (!this.falling && this.position.y < this.track.main.y[st.i] - 6) { this.falling = true; this.onFall?.() }
    }
    if (st.gap || !this.grounded) V.set(0, 1, 0)
    else V.set(-Math.sin(st.yaw) * st.slope - Math.cos(st.yaw) * st.bank, 1, -Math.cos(st.yaw) * st.slope + Math.sin(st.yaw) * st.bank).normalize()
    this.bank.lerp(V, 1 - Math.exp((this.grounded ? -13 : -1.6) * dt)).normalize()
  }
  pose() {
    const o = this.model.object, spin = this.spin > 0 ? (1 - (this.spin / this.spinFor) ** 0.6) * Math.PI * 4 : 0, flip = this.trick > 0 ? (1 - this.trick / 0.55) * Math.PI * 2 * this.trickSide : 0
    o.position.copy(this.position); o.position.y += Math.sin((this.hopT / 0.18) * Math.PI) * 0.26
    Q.setFromUnitVectors(UP, this.bank); Q2.setFromAxisAngle(UP, this.yaw + spin - flip); o.quaternion.copy(Q).multiply(Q2)
  }
  bumped(strength, other) { this.onBump?.(strength, other) }

  // ---- Camera: behind the direction of travel, lazy enough to feel the speed --
  frame(dt, alpha) {
    if (!this.driven) return
    const cam = this.ctx.camera, c = this.cam, tall = cam.aspect < 1, k = clamp(this.pace / this.topSpeed, 0, 1.45), hot = this.boosting > 0 ? 1 : 0
    c.yaw = dampAngle(c.yaw, this.dir - this.slide * 0.22 - this.steerNow * 0.05, this.grounded ? 7.5 : 4, dt)
    c.jolt = damp(c.jolt, 0, 5, dt)
    PIVOT.lerpVectors(this.prev, this.position, alpha)
    // Over the edge the camera stays up on the cliff and watches the kart go down.
    if (!this.falling && this.position.y > this.track.main.y[this.on.i] - 2.5) { c.y = damp(c.y, PIVOT.y, this.grounded ? 16 : 9, dt); if (Math.abs(c.y - PIVOT.y) > 5) c.y = PIVOT.y; c.dip = damp(c.dip ?? 0, 0, 9, dt) } else c.dip = damp(c.dip ?? 0, PIVOT.y - c.y, 9, dt)
    c.dist = damp(c.dist, (tall ? 6.3 : 4.9) + k * 0.55 + hot * 0.75, hot ? 6 : 3, dt)
    c.x = damp(c.x, -this.slide * 1.5 - this.steerNow * 0.35, 4, dt)
    const yaw = c.yaw + (c.orbit ?? 0), sx = Math.sin(yaw), sz = Math.cos(yaw), high = (tall ? 2.75 : 2.05) - hot * 0.12 + Math.max(0, -c.jolt) * -0.2, slope = this.grounded ? this.on.slope || 0 : 0
    c.slope = damp(c.slope ?? 0, clamp(slope, -0.3, 0.3), 5, dt)
    cam.position.set(PIVOT.x - sx * c.dist + sz * c.x, c.y + high - c.slope * c.dist * 0.75, PIVOT.z - sz * c.dist - sx * c.x)
    const shake = hot * 0.018 + clamp(k - 0.9) * 0.012, now = this.ctx.time.now
    cam.position.x += Math.sin(now * 71) * shake; cam.position.y += Math.sin(now * 83 + 1) * shake
    const down = clamp(-(c.dip ?? 0) / 3), reach = 7 * (1 - down)
    LOOK.set(PIVOT.x + sx * reach, c.y + 1.05 + c.slope * 6 + (c.dip ?? 0), PIVOT.z + sz * reach); if (down > 0) { cam.position.x -= sx * down * 4; cam.position.z -= sz * down * 4; cam.position.y += down * 2 }
    // Room for the result card once the race is over.
    if (c.aside) { if (tall) LOOK.y -= c.aside * 1.5; else { LOOK.x -= sz * c.aside * 7.5; LOOK.z += sx * c.aside * 7.5 } }
    c.roll = damp(c.roll, this.steerNow * 0.022 * k + this.slide * 0.07 + (this.on.bank || 0) * 0.28, 5, dt)
    cam.up.set(-sz * c.roll, 1, sx * c.roll); cam.lookAt(LOOK)
    c.fov = damp(c.fov, (tall ? 74 : 62) + 11 * k * k + hot * 11, hot ? 9 : 3.5, dt)
    if (Math.abs(cam.fov - c.fov) > 0.01) { cam.fov = c.fov; cam.updateProjectionMatrix() }
  }
}
