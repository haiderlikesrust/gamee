import { approach, clamp, damp, lerp, Player, smooth, THREE } from '@ploot/engine'
import { dress } from './body.js'
import { createJet } from './gear.js'
import { DECK, LANE, LANES, laneX, WALL_IN } from './lanes.js'
import { jacketOf } from './others.js'
import { Mover } from './poses.js'

// The runner: three lanes, jump, slide, wall run, upper decks, jet pack, and
// what happens after a mistake. It moves on the plain course of course.js.
// feel.js hears about everything through this.tell(event) and makes the noise.

const pivot = new THREE.Vector3(), eye = new THREE.Vector3(), aim = new THREE.Vector3(), look = new THREE.Quaternion(), M = new THREE.Matrix4(), UP = new THREE.Vector3(), ROLL = new THREE.Quaternion(), AXIS = new THREE.Vector3(0, 0, 1)

/** The result of a run in pixels: its width in the middle of a wide screen, its height at the bottom of a phone held upright. */
const CARD = 440, SHEET = 430

export class Dasher extends Player {
  constructor(ctx, course, tell) {
    super(ctx, { at: [0, 0, 0], yaw: 0, health: 1, radius: 0.35, height: 1.75 }, 0.35, 1.75)
    const { coin } = ctx
    this.course = course; this.tell = tell
    this.figure = dress(ctx, ctx.room.together ? jacketOf(ctx.room.me) : null); this.jet = this.figure.jet ??= createJet(this.figure.bones.chest); this.jet.show(0); this.mover = new Mover(this.figure); this.mover.go('stand'); this.mover.update(0)
    ctx.scene.add(this.figure.object); ctx.smooth(this.figure.object)
    this.lane = 0; this.speed = 0; this.pace = 1
    /** Seconds until he runs at full pace. */
    this.warmUp = 0.8
    /** How much faster a rule of the creator makes him, 1 is normal. Jumps and slides get shorter by the same, so he still lands where the course wants him. */
    this.hurry = 1
    /** The same from a match with others, see match.js. */
    this.rush = 1
    /** Lead that comes back in a second, instead of the number in the manifest. Below 0 it shrinks. */
    this.back = null
    /** With others: true when he goes on after the drone had him or he fell. Then it only holds him for a while. */
    this.stays = null; this.heldT = 0
    /** Behind the goal of a race: the place where he comes to rest, { x, z }. */
    this.home = null
    this.flown = this.coyote = this.buffer = this.slideT = this.slideAsk = 0
    this.wall = null; this.climb = null; this.jetT = 0; this.jetting = false; this.shieldT = 0
    /** Distance to the drone. A mistake costs some, time gives it back, at 0 the run is over. */
    this.leadFull = ctx.num('leadFull') + Math.max(0, coin.bonus('health')); this.lead = this.leadFull
    this.over = ''; this.thrown = null; this.trail = 0; this.roll = 0; this.turn = 0; this.camX = 0; this.camY = 0; this.camRoll = 0; this.zoom = 58; this.blend = this.aside = this.dive = this.low = 0; this.from = null; this.t = 0
    /** Set once a fall can no longer be saved. The view then looks down after him. */
    this.lost = false
    /** The run is over. onOver(title) ends it, see main.js. */
    this.onOver = null; this.finished = false
    this.onDeath = () => this.onOver?.(this.over === 'fall' ? 'You fell' : 'The drone caught you')
    this.onRevive = () => this.rise()
    /** Called for every drawn frame, with the place of the runner. */
    this.onFrame = null
  }

  /** The drone has him, for good or for a while. */
  get down() { return this.dead || this.heldT > 0 }
  get sliding() { return this.slideT > 0 && this.grounded }
  /** On the first roof mistakes cost time, never the run. */
  get learning() { return this.position.z < this.course.ease }
  /** Seconds a jump lasts now. */
  get air() { return this.course.airAt(this.position.z) / this.hurry }
  get busy() { return !!this.climb || !!this.wall || this.jetting }
  /** Height of the feet a jump reaches and how hard gravity pulls, both from the time in the air. */
  jumpSpeed() { return (4 * this.ctx.num('jumpHeight')) / this.air }
  gravity() { return (8 * this.ctx.num('jumpHeight')) / this.air ** 2 }

  // ---- Moves ----------------------------------------------------------------------

  controls() {
    const { input } = this.ctx
    if (input.pressed('left')) this.shift(-1)
    if (input.pressed('right')) this.shift(1)
    if (input.pressed('jump') || input.pressed('up')) this.buffer = 0.17
    if (input.pressed('down') || input.pressed('crouch')) { if (this.grounded) this.slide(); else if (!this.busy) { this.velocity.y = Math.min(this.velocity.y, -13); this.slideAsk = 0.35 } }
    if (this.buffer > 0 && !this.busy) {
      const wall = this.course.wallAt(this.lane, this.position.z + this.speed * 0.12)
      if (wall && (this.grounded || this.coyote > 0) && !this.course.decks.some((d) => d.lane === this.lane && this.position.z < d.z1)) this.hang(wall)
      else if (this.grounded || this.coyote > 0) this.jump()
    }
  }

  shift(dir) {
    if (this.wall || this.climb) return
    const next = this.lane + dir, z = this.position.z
    if (next < -1 || next > 1) { const w = this.course.wallAt(this.lane, z); if (w && !this.jetting) this.hang(w); else { this.trail = dir * 0.5; this.tell('edge') } return }
    if (!this.jetting && this.blocked(next, z)) { this.trail = dir; this.mistake('bump', next); return }
    // Leaving a lane right in front of something big pays a little extra.
    const late = this.grounded && this.course.bars.find((b) => !b.gone && !b.stand && b.kind === 'full' && b.lane === this.lane && b.z0 > z && b.z0 - z < this.speed * this.ctx.num('closeSeconds') + 0.4)
    this.lane = next; this.tell('shift', dir)
    if (late) this.tell('close', late)
  }
  jump() { this.buffer = this.coyote = 0; this.slideT = 0; this.velocity.y = this.jumpSpeed(); this.grounded = false; this.flown = 0; this.mover.go('rise'); this.tell('jump') }
  slide() { this.slideT = this.ctx.num('slideSeconds') * (this.air / this.ctx.num('airSeconds')); this.slideAsk = 0; this.mover.go('slide'); this.tell('slide') }
  hang(wall) { this.buffer = 0; this.slideT = 0; this.wall = wall; this.grounded = false; this.velocity.y = 0; this.mover.go('run'); this.tell('wall') }
  /** Lifts off. The landing place is cleared of obstacles. */
  fly(seconds) { this.jetting = true; this.jetT = seconds; this.wall = null; this.climb = null; this.slideT = 0; this.grounded = false; this.velocity.y = 0; this.mover.go('jet'); this.tell('jet') }

  /** True when something solid stands in a lane right beside the runner. */
  blocked(lane, z, y = this.position.y) {
    for (const b of this.course.bars) if (!b.gone && b.lane === lane && b.kind === 'full' && z > b.z0 - 0.35 && z < b.z1 + 0.25 && y < b.top - 0.4) return b
    for (const d of this.course.decks) if (d.lane === lane && z > d.z0 - 0.2 && z < d.z1 - 0.2 && y < (d.ramp ? (d.y * (z - d.z0)) / (d.z1 - d.z0) : d.y) - 0.6) return d
    return null
  }

  /** Something went wrong: kind is trip, bump, crash or fall. */
  mistake(kind, where) {
    if (this.safe > 0 && kind !== 'fall') return
    if (this.shieldT > 0) { this.shieldT = 0; this.safe = 1; this.tell('shield', where); return }
    const cost = this.ctx.num(`${kind}Cost`)
    this.lead -= cost; if (this.learning) this.lead = Math.max(this.lead, 10)
    this.safe = kind === 'bump' ? 0.5 : 1; this.mover.trip = 0.62
    this.pace = Math.min(this.pace, kind === 'bump' ? 0.86 : kind === 'crash' ? 0.42 : 0.7)
    this.tell('mistake', { kind, where })
    if (this.lead <= 0) { this.lead = 0; this.over = kind; this.mover.trip = 0.22; this.beaten() }
  }
  beaten() { if (this.stays?.()) this.heldT = this.over === 'fall' ? 0.9 : 2.2; else this.die() }

  /** More room to the drone. share: 0 to 1 of the full lead. Gives back the share he really got. */
  gain(share) { const was = this.lead; if (!this.dead) this.lead = Math.min(this.leadFull, was + this.leadFull * share); return (this.lead - was) / this.leadFull }

  /** A spare life: back on the feet, with a clear way ahead. */
  rise() {
    const c = this.course, p = this.position
    this.over = ''; this.lost = false; this.thrown = null; this.lead = this.leadFull; this.climb = null; this.wall = null; this.pace = 0.5; this.buffer = 0
    let z = p.z
    while (c.hole(z, z + 2) && z < p.z + 60) z += 0.5
    if (z !== p.z || p.y < 0) this.teleport([p.x, 0, z], 0)
    c.clear(z - 2, z + this.speed * 2.6); this.grounded = true; this.velocity.y = 0; this.mover.go('run')
  }

  // ---- One update -------------------------------------------------------------------

  step(dt) {
    const c = this.course, p = this.position, v = this.velocity, on = this.enabled && !this.dead, n = this.ctx.num
    this.t += dt; this.buffer -= dt; this.coyote -= dt; this.slideAsk -= dt; this.shieldT = Math.max(0, this.shieldT - dt)
    if (!on || this.heldT > 0) { this.end(dt); if (this.heldT > 0 && (this.heldT -= dt) <= 0) { this.heldT = 0; this.rise() } return }
    if (this.home) { this.arrive(dt); return }
    this.controls()
    this.hurry = damp(this.hurry, this.ctx.run.boost('speed') * this.rush, 3, dt)
    this.pace = damp(this.pace, 1, 1.9, dt); this.lead = Math.min(this.leadFull, this.lead + (this.back ?? n('leadPerSecond')) * dt)
    if (this.back !== null && this.lead <= 0) { this.lead = 0; this.over = 'caught'; this.beaten(); return }
    this.speed = c.speedAt(p.z) * this.pace * this.hurry * lerp(0.35, 1, smooth(this.t / this.warmUp))
    const z = p.z + this.speed * dt
    if (this.climb) this.pull(dt)
    else if (this.jetting) this.jets(dt, z)
    else if (this.wall) this.wallRun(dt, z)
    else this.onFoot(dt, z)
    if (this.dead) return
    // Sideways: fast at first, soft at the end.
    const side = laneX(this.lane) + (this.wall ? -this.wall.side * WALL_IN : 0), x = damp(p.x, side, n('laneSnap') * this.hurry, dt)
    v.x = (x - p.x) / dt; v.z = this.speed; p.x = x
    if (!this.jetting && !this.climb) this.touch()
    this.pose(dt)
  }

  onFoot(dt, z) {
    const c = this.course, p = this.position, v = this.velocity
    p.z = p.y < -0.5 ? this.face(z) : z
    const floor = c.ground(p.x, z, p.y)
    if (this.grounded) {
      if (floor !== null && p.y - floor < 0.45) { p.y = floor; v.y = 0 } else { this.grounded = false; this.coyote = 0.1; this.flown = 0; v.y = 0 }
      if (this.slideT > 0 && (this.slideT -= dt) <= 0) this.mover.go('run')
    }
    if (!this.grounded) {
      this.flown += dt; v.y -= this.gravity() * dt; p.y += v.y * dt
      const under = c.ground(p.x, z, p.y - v.y * dt + 0.02), wall = c.wallAt(this.lane, z)
      if (v.y <= 0 && under !== null && p.y <= under) {
        const hard = -v.y; p.y = under; v.y = 0; this.grounded = true; this.slideT = 0
        if (this.slideAsk > 0) this.slide(); else this.mover.go('run')
        this.tell('land', hard)
      } else if (wall && this.flown > 0.1 && floor === null && p.y > 0.2 && this.mover.name !== 'run') { this.hang(wall) }
      else if (v.y < -1 && this.mover.name === 'rise') this.mover.go('fall')
      if (p.y < -0.9) this.fell()
    } else if (this.mover.name !== 'slide') this.mover.go('run')
  }

  /** Below the edge nobody runs into the next house: its front stops him. */
  face(z) {
    const next = this.course.floors.find((f) => f.lane === null && f.z0 > this.position.z && f.z0 - 0.45 < z)
    return next ? next.z0 - 0.45 : z
  }

  /** Below the edge. With enough lead the runner still gets hold of the wall or of the far edge. */
  fell() {
    const c = this.course, p = this.position, wall = c.walls.find((w) => p.z > w.z0 && p.z < w.z1 - 2)
    if (this.shieldT > 0 || this.learning || this.lead > this.ctx.num('fallCost')) {
      this.mistake('fall')
      if (wall) { this.lane = wall.side; this.hang(wall); return }
      const next = c.floors.reduce((best, f) => (f.lane === null && f.z1 > p.z && (!best || f.z0 < best.z0) ? f : best), null)
      this.climb = { t: 0, z0: p.z, y0: p.y, z1: Math.max(p.z + 0.5, (next?.z0 ?? p.z) + 0.6) }; this.velocity.y = 0; this.mover.go('climb')
      return
    }
    // Nothing may hang between the view and the falling runner.
    if (!this.lost) { this.lost = true; for (let i = c.fuses.length - 1; i >= 0; i--) if (Math.abs(c.fuses[i].z - p.z) < 9) c.drop(c.fuses.splice(i, 1)[0]) }
    if (p.y < -4 && !this.down) { this.lead = 0; this.over = 'fall'; this.tell('mistake', { kind: 'fall' }); this.beaten() }
  }
  pull(dt) {
    const k = this.climb, p = this.position, u = (k.t += dt / 0.5)
    p.z = lerp(k.z0, k.z1, smooth(u)); p.y = lerp(k.y0, 0, smooth(u * 1.5))
    if (u >= 1) { this.climb = null; p.y = 0; this.grounded = true; this.velocity.y = 0; this.mover.go('run') }
  }

  wallRun(dt, z) {
    const p = this.position
    p.z = z; p.y = damp(p.y, this.ctx.num('wallHeight'), 10, dt)
    if (z > this.wall.z1 - 1.5) { this.wall = null; this.velocity.y = 2.4 * this.hurry; this.flown = 0.2; this.mover.go('rise') }
  }

  jets(dt, z) {
    const c = this.course, p = this.position
    this.jetT -= dt; p.z = z; p.y = damp(p.y, c.flightAt(z), 3.4, dt)
    if (this.jetT > 0 || c.hole(z + this.speed * 0.45, z + this.speed * 1.2)) return
    this.jetting = false; c.clear(z + this.speed * 0.3, z + this.speed * 1.6); this.velocity.y = 0; this.flown = 0; this.mover.go('fall'); this.tell('down')
  }

  /** Runs into what stands in the way. */
  touch() {
    const p = this.position, top = p.y + (this.sliding || this.slideAsk > 0 ? 0.8 : 1.7)
    for (const b of this.course.bars) {
      if (b.gone || b.hit || p.z + 0.32 < b.z0 || p.z - 0.2 > b.z1 || Math.abs(p.x - laneX(b.lane)) > LANE * 0.45) continue
      if (b.kind === 'low' ? p.y > b.top - 0.24 : b.kind === 'high' ? top < b.bottom + 0.05 || p.y > b.top - 0.3 : p.y > b.top - 0.4) continue
      if (b.kind === 'full') { this.crash(b); return }
      b.hit = true; this.mistake('trip', b); if (this.dead) return
    }
    for (const d of this.course.decks) if (!d.ramp && p.z + 0.3 > d.z0 && p.z < d.z1 - 0.3 && p.y < d.y - 0.6 && Math.abs(p.x - laneX(d.lane)) < LANE * 0.45) { this.crash(d); return }
  }
  /** Straight into something big: thrown into a free lane beside it. */
  crash(b) {
    const p = this.position, saved = this.shieldT > 0, free = LANES.filter((l) => Math.abs(l - b.lane) === 1 && !this.blocked(l, p.z + 1) && !this.blocked(l, p.z))
    this.mistake('crash', b)
    if (this.dead) { this.thrown = b.z0 - 1.5; return }
    if ((saved || !free.length) && b.kind) { b.gone = true; this.tell('smash', b); return }
    this.lane = free[0] ?? b.lane; p.x = lerp(p.x, laneX(this.lane), 0.5)
  }

  /** After the end: caught in the light, or falling. */
  end(dt) {
    const p = this.position, c = this.course
    this.speed = approach(this.speed, 0, 26 * dt)
    if (this.thrown !== null) { p.z = damp(p.z, Math.min(p.z, this.thrown), 7, dt); this.speed = 0 }
    if (this.over === 'fall' || (c.ground(p.x, p.z, p.y) ?? -99) < p.y - 0.4) { this.velocity.y = Math.max(-12, this.velocity.y - 24 * dt); p.y += this.velocity.y * dt; p.z = this.face(p.z + this.speed * dt * 0.5); const f = c.ground(p.x, p.z, p.y + 0.3); if (f !== null && p.y < f) { p.y = f; this.velocity.y = 0 } this.mover.go('fall') } else {
      const z = p.z + this.speed * dt, ahead = this.blocked(this.lane, z + 0.5)
      if (!ahead && c.ground(p.x, z + 0.4, p.y) !== null) p.z = z
      this.mover.go('caught')
    }
    this.pose(dt)
  }

  /** Through the goal: he runs out, goes to his place and turns round to those who still come. */
  arrive(dt) {
    const p = this.position, v = this.velocity, { x, z } = this.home, was = p.x
    this.wall = this.climb = null; this.jetting = false; this.slideT = 0
    this.speed = damp(this.speed, clamp((z - p.z) * 1.5, 0, 19), 7, dt); p.z += this.speed * dt; p.x = damp(p.x, x, 2.6, dt); p.y = Math.max(0, p.y - 8 * dt)
    v.set((p.x - was) / dt, 0, this.speed); this.grounded = p.y === 0; this.mover.go(!this.grounded ? 'fall' : this.speed > 1 ? 'run' : 'cheer')
    this.pose(dt)
  }

  // ---- Picture ------------------------------------------------------------------------

  pose(dt) {
    const o = this.figure.object, m = this.mover, was = m.phase, wide = this.speed / 24
    this.trail = damp(this.trail, 0, 9, dt)
    // The body leans into a lane change and away from the wall it runs on.
    const wall = this.wall ? this.wall.side : 0, lean = clamp(this.velocity.x / 16, -1, 1)
    this.roll = damp(this.roll, wall ? -wall * 0.72 : -lean * 0.2 + this.trail * 0.12, wall ? 13 : 16, dt); this.turn = damp(this.turn, this.down ? 2.5 : this.home && this.mover.name === 'cheer' ? 2.7 : this.jetting ? lean * 0.35 : lean * 0.3 + wall * 0.12, this.down || this.home ? 7 : 16, dt)
    m.update(dt, this.speed, clamp((this.speed - 9) / 15), m.name === 'slide' ? 24 : m.name === 'rise' ? 20 : 13)
    o.position.copy(this.position); o.rotation.set(0, this.turn, this.roll, 'YXZ')
    if (m.name === 'run' && (this.grounded || this.wall)) { if (Math.floor(was * 2) !== Math.floor(m.phase * 2)) this.tell('step', wide) }
  }

  /** The end belongs to the search light, not to a red screen. */
  tick(dt) { super.tick(dt); if (this.dead) this.ctx.fx.setLowHealth(0) }
  snap() { this.prev?.copy(this.position) }

  frame(dt, alpha) {
    const { camera, num } = this.ctx, tall = camera.aspect < 0.8, back = num('cameraBack') * (tall ? 1.12 : 1), high = num('cameraHeight')
    pivot.lerpVectors(this.prev, this.position, alpha)
    const rush = clamp((this.speed - 9) / 15), up = Math.max(0, pivot.y)
    // Low hops stay below the view, upper decks and flights take it along.
    const want = this.jetting ? up * 0.93 - (tall ? 0.5 : 0) : this.grounded ? up : up > DECK - 0.4 ? Math.min(up, Math.max(DECK, this.camY)) : this.wall ? up * 0.3 : Math.min(up, this.camY + 0.25)
    // A long fall takes the view along faster, or the feet would leave the picture.
    this.camY = damp(this.camY, want, this.jetting ? 4 : 6.5 + clamp(this.camY - want, 0, 3) * 4, dt); this.camX = damp(this.camX, pivot.x * 0.9, 10, dt)
    const slow = this.dead || this.finished ? 1 : 0
    this.zoom = damp(this.zoom, (tall ? 70 : 57) + rush * 11 + (this.jetting ? 5 : 0) - slow * 9, 3, dt)
    eye.set(this.camX, this.camY + high + (tall ? 0.45 : 0) - rush * 0.25, pivot.z - back + rush * 0.5); aim.set(lerp(this.camX, pivot.x, 0.35), this.camY + 1.15, pivot.z + 7.5)
    // At the end the runner moves to the left, on a phone held upright to the top, so the result does not cover him.
    const wide = this.ctx.renderer.width, free = clamp((wide - CARD) / 2 / wide, 0.12, 0.4)
    this.aside = damp(this.aside, slow && camera.aspect > 1.2 ? (8.4 + Math.max(0, 0.33 - free) * 20) * (1 - free) * camera.aspect * Math.tan(camera.fov * 0.00873) : 0, 4, dt); this.low = damp(this.low, slow && camera.aspect <= 1.2 ? 1 : 0, 4, dt); this.dive = damp(this.dive, this.lost ? 1 : 0, 5, dt)
    if (this.dive > 0.001) { eye.z += this.dive * (back - 1.9); eye.y += this.dive * 1.3; aim.y = lerp(aim.y, pivot.y + 0.9, this.dive); aim.z = lerp(aim.z, pivot.z + 0.5, this.dive) }
    aim.x -= this.aside * lerp(1, eye.distanceTo(aim) / 13.4, this.dive); aim.y -= this.aside * 0.16 * (1 - this.dive); eye.x -= this.aside * 0.12
    if (this.low > 0.001) {
      // A short phone leaves less room above the result, so the view steps further back.
      const short = clamp((410 + SHEET - this.ctx.renderer.height) / 200), k = this.low * (1 - this.dive)
      eye.y += k * (0.8 + short * 1.5); eye.z -= k * (1.6 + short * 4.5); aim.y -= k * (6.2 + short * 5.5); aim.z -= this.low * (5 + short * 3) * this.dive
    }
    if (this.wall) eye.x += this.wall.side * 0.7
    this.camRoll = damp(this.camRoll, (this.wall ? -this.wall.side * 0.11 : 0) + clamp(this.velocity.x / 16, -1, 1) * 0.018, 7, dt)
    // Looking straight down, the way ahead is the upper side of the picture.
    M.lookAt(eye, aim, UP.set(0, 1 - this.dive, this.dive)); look.setFromRotationMatrix(M).multiply(ROLL.setFromAxisAngle(AXIS, this.camRoll))
    // The title picture glides into the game.
    if (this.from && this.blend < 1) { this.blend = Math.min(1, this.blend + dt / 1.1); const k = smooth(this.blend); camera.position.lerpVectors(this.from.at, eye, k); camera.quaternion.slerpQuaternions(this.from.look, look, k); this.zoomNow = lerp(this.from.fov, this.zoom, k) } else { camera.position.copy(eye); camera.quaternion.copy(look); this.zoomNow = this.zoom }
    if (Math.abs(camera.fov - this.zoomNow) > 0.01) { camera.fov = this.zoomNow; camera.updateProjectionMatrix() }
    this.jet.show(this.jetting ? (this.jetT > 0 ? 1 : 0.35) : 0)
    this.eye.set(pivot.x, pivot.y + 1.6, pivot.z)
    this.onFrame?.(dt, alpha, pivot)
  }
  /** Lets the camera travel from where it is now, in the title picture. After a run it is far down the course, so it comes down behind the start instead of flying all the way back. */
  glideFrom(camera) {
    const { z } = this.position
    if (camera.position.distanceTo(this.position) > 9) { camera.position.set(0.7, 4.6, z - 9.5); camera.up.set(0, 1, 0); camera.lookAt(0, 1.3, z + 8); camera.fov = 58; camera.updateProjectionMatrix() }
    this.from = { at: camera.position.clone(), look: camera.quaternion.clone(), fov: camera.fov }; this.blend = 0
  }

  dispose() { super.dispose(); this.figure.object.removeFromParent() }
}

/** Puts the runner on the course and makes it the active controller. */
export function createDasher(ctx, course, tell) {
  const p = new Dasher(ctx, course, tell)
  ctx.player = p; ctx.input.capture(false)
  return p
}
