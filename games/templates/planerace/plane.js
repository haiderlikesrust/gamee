import { clamp, PlaneMove, THREE } from '@ploot/engine'
import { Craft } from './craft.js'
import { G } from './tune.js'

// How a race plane flies. The air on its wings is PlaneMove of the engine, two steps of 1/120 s. Here it gets its orders: from a person
// with or without help, or from a pilot of the computer. Runs the same everywhere: nothing here knows the picture.

const F = new THREE.Vector3(), U = new THREE.Vector3(), N = new THREE.Vector3(), WALL = { depth: 0, nx: 0, ny: 0, nz: 0, s: -1 }
/** Help in a race. early: seconds it looks ahead, follow: share of a bend that it takes while no key is pressed, catch: the same when it is about to miss a gate, room: metres it keeps from a pylon,
 *  dive: seconds it looks ahead where the course falls, slow: share of the best speed for a bend above which it slows down.
 *  with: how much the right key becomes the perfect arc, against: how much the wrong key loses near a pylon, wrong: how much of the help is gone while it is held. After `wait` seconds without a key the help is `gone` and it flies straight on: nobody wins a race with his hands in his pockets. */
export const AID = { early: 1.1, follow: 0.35, catch: 0.8, room: 10, with: 0.5, against: 0.45, wrong: 1, wait: 2, gone: 1, dive: 1.9, slow: 1 }
/** Up and down in a race, in metres above and below the course: as much as every gate has room for. Let go, and it comes back to the course. */
const BAND = 9
/** How a person's plane leans over: at most so many rad/s, so that a key is a movement and no jerk. How hard its nose goes up and down, m/s2, and how steep at most, rad. */
const EASY = { roll: 3.4, up: 34, down: 32, steep: 0.6 }
/** Metres a second straight into the ground that a plane survives. More of it, or a cliff, and it has to go back. */
const CRASH = 7
/** Metres from the wheels up to the middle of the plane. */
const LEG = 1.24
/** Free flight: metres from the middle at which it is turned round softly, and metres of height. */
export const SKY = { wide: 4300, soft: 700, high: 1100, thin: 200 }

export class Plane extends Craft {
  init() {
    const c = this.course; this.fly = new PlaneMove({ ...this.tune.air }, (x, z) => c.floor(x, z)); this.fly.rough = this.tune.dials.gusts
    /** Seconds with a weak engine, after a missed gate or a pylon. */ this.weak = 0
    /** Smoke in the colour of the coin. */ this.smoke = false; /** 0 to 1, as thick as it is now. */ this.puff = 0
    /** What a computer wants to do in this step, from follow() of the engine. It is used once. */ this.pilot = null
    /** Flying where one likes: no course, no gates, only an end of the world far out. */ this.free = false
    /** Seconds of a roll that has begun, and to which side. */ this.rolls = 0; this.side = 0; this.turned = 0
    /** On its wheels: { line: places along the runway, at: metres, v: m/s, t: seconds }. null in the air. gear: 1 out, 0 folded away. */ this.wheels = null; this.gearOut = 0
    /** Seconds since it struck something, for the picture. */ this.wreck = 0; this.lifted = 0; /** Seconds without a key for the turn. */ this.idle = 0; /** Which pylon it is in, so that one counts once. */ this.pole = -1; this.onPole = null
    /** Where back() puts it. null: where it is. */ this.lane = null; /** Lean that is asked for right now, rad. */ this.tilt = 0; this.push = [0, 0, 0]; this.hands = { gas: 1, mode: 'easy', turn: 0, pull: 0, yaw: 0, keep: 9, most: undefined, want: undefined }
  }
  /** Clock of the air, the same on every screen. */
  get now() { return this.sea?.now ?? 0 }
  /** Metres of air under it. */ get above() { return this.fly.height }

  fresh(speed) {
    const p = this.position, o = this.spot, m = this.fly, L = this.course; m.clock = this.now
    if (!this.free) p.y = Math.max(p.y, L.floor(p.x, p.z) + 14)
    this.prev.copy(p); const slope = this.free ? 0 : Math.atan(L.slopes[Math.round(o.s / L.step) % L.count]); m.put(p.x, p.y, p.z, o.yaw, Math.max(40, speed), slope, clamp(Math.atan((-speed * speed * o.bend) / G), -1.2, 1.2)); this.out(); this.tilt = m.bank; this.weak = this.wreck = this.rolls = 0; this.pole = -1; this.pilot = null; this.steer = 0; this.contact = 0
  }
  /** Straight into free flight, or on a runway: exactly here. */
  put(x, y, z, yaw, speed, climb = 0) { this.position.set(x, y, z); this.prev.copy(this.position); this.fly.clock = this.now; this.fly.put(x, y, z, yaw, speed, climb, 0); this.tilt = 0; this.out(); this.course.at(x, z, this.spot); this.face(); this.syncCollider(); this.pose() }

  /** A roll once around, to the right (1) or to the left (-1). It needs air below. */
  roll(side) { if (this.rolls > 0 || this.fly.speed < 60 || (this.helped && this.above < 16)) return false; this.rolls = 1e-6; this.side = side; this.turned = 0; return true }

  /** Help in a race: it keeps the height of the course by itself, takes a part of every bend, and turns in when a pylon or a miss is near. */
  aid() {
    const { raw, course: c, spot: o, fly: m } = this, V = Math.max(50, m.speed); let turn = raw[2], pull = raw[3]
    const s = o.s + V * AID.early, k = Math.round(s / c.step) % c.count, half = c.half(o.s) - AID.room, y = c.yaws[k], keep = clamp(o.side, -half, half), x = c.xs[k] + Math.cos(y) * keep, z = c.zs[k] - Math.sin(y) * keep, dx = x - m.x, dz = z - m.z, go = Math.max(1, Math.hypot(m.vx, m.vz))
    // The push to the right that brings it there on an arc, as a share of what a full key gives.
    const T = AID.early, right = (2 * ((-(dx - m.vx * T) * m.vz + (dz - m.vz * T) * m.vx) / go)) / (T * T), own = clamp(right / (7.4 * G), -1, 1)
    const aside = o.side + (m.vx * Math.cos(o.yaw) - m.vz * Math.sin(o.yaw)) * 0.8, near = clamp((Math.abs(aside) - half) / 14); if (m.vx * Math.sin(o.yaw) + m.vz * Math.cos(o.yaw) > 0.3 * go) {
      const alone = Math.sign(own) * Math.sqrt(Math.abs(own)) * (AID.follow + (AID.catch - AID.follow) * near) * (1 - AID.gone * clamp((this.idle - AID.wait) / 1.5)), k = Math.abs(turn)
      // The right key: it becomes the arc that is needed there. The wrong one is made weaker near a pylon. No key: only a part of the bend, and after a few seconds next to nothing.
      turn = turn * own > 0 ? turn + (own * 1.05 - turn) * AID.with * Math.min(1, k * 2.5) + alone * (1 - Math.min(1, k * 2.5)) : clamp(turn * (1 - AID.against * near) + alone * (1 - AID.wrong * k), -1, 1)
    }
    this.idle = Math.abs(raw[2]) > 0.05 ? 0 : this.idle + 1 / 60
    // Height goes by itself. The keys fly a little higher or lower, never out of the gates. A plane gets its nose down later than up, so where the course falls it looks further ahead.
    const far = Math.round((o.s + V * AID.dive) / c.step) % c.count, lift = 1 + pull * BAND - m.y, rise = Math.min(Math.atan2(c.ys[k] + lift, V * T), Math.atan2(c.ys[far] + lift, V * AID.dive)); pull = clamp(rise / EASY.steep, -0.9, 0.9)
    // Too fast for the bend that comes: it slows down by itself, a little late.
    let most = Infinity; if (this.guide?.speed) for (const t of [0.3, 0.7, 1.1]) most = Math.min(most, this.guide.speed[Math.round((o.s + V * t) / c.step) % c.count] * (1 + t * 0.09))
    const hold = clamp((V / most - AID.slow) * 12); this.throttle = clamp(raw[0]) * (1 - hold); this.brake = Math.max(clamp(raw[1]), hold); this.turn = turn; this.extra = pull
  }

  move(dt) {
    const { fly: m, position: p, velocity: v, hands: h, tune: t } = this, was = this.speed
    // Place, speed and turn may have been changed from outside: put back, or told by another screen.
    m.x = p.x; m.y = p.y; m.z = p.z; m.vx = v.x; m.vy = v.y; m.vz = v.z; m.qx = this.q.x; m.qy = this.q.y; m.qz = this.q.z; m.qw = this.q.w; F.copy(this.w).applyQuaternion(U4.copy(this.q).invert()); m.q = -F.x; m.r = -F.y; m.p = F.z; m.clock = this.now
    this.weak = Math.max(0, this.weak - dt); this.wreck = Math.max(0, this.wreck - dt); const k = (this.weak > 0 ? t.weak : 1); m.tune.power = t.air.power * k; m.tune.thrust = t.air.thrust * k
    if (this.wheels) { this.taxi(dt); return } this.gearOut = Math.max(0, this.gearOut - dt / 1.8)
    let hands = this.pilot; this.pilot = null
    // What the hands of a computer do travels like the keys of a person.
    if (hands) { this.throttle = clamp(hands.gas ?? 1); this.brake = 0; this.tilt = m.bank }
    else {
      hands = h; h.mode = this.helped ? 'easy' : 'full'; h.gas = clamp(this.throttle * (1 - this.brake)); h.turn = this.turn; h.pull = this.extra; h.yaw = 0; h.keep = this.free ? 10 : 9; h.most = t.air.gmax
      if (this.free) this.edge(h)
      if (this.lifted > 0) { this.lifted -= dt; h.pull = Math.max(h.pull, 0.22) }
      if (this.rolls > 0) this.around(h, dt)
      if (h.mode === 'easy') this.lead(h, dt); else this.tilt = m.bank
    }
    // Slowing down: the blades stand flat in the wind.
    if (this.brake > 0.1 && m.speed > 62) { const a = 1 - 0.16 * this.brake * dt; m.vx *= a; m.vy *= a; m.vz *= a }
    const vx = m.vx, vy = m.vy, vz = m.vz; let struck = 0
    for (let i = 0; i < 2; i++) { const y = m.y; m.step(hands, dt / 2); if (m.hit) struck = Math.max(struck, this.into(vx, vy, vz)); void y }
    if (struck > 0 && this.mine && this.enabled) { this.scrape = 0.25; this.knock(Math.max(1, struck), 0, 0, F.set(m.x, m.y, m.z)); if (struck > CRASH && !this.wreck) { this.wreck = 3; if (this.leave) this.leave(true); else this.onWreck?.() } }
    this.out(); this.steer = m.bank / Math.PI; this.contact = 0; this.lean = m.bank; this.rpm = clamp(this.weak > 0 ? m.rpm * (0.72 + 0.1 * Math.sin(this.clock * 34)) : m.rpm); this.wet = 0
    const ease = 1 - Math.exp(-6 * dt); this.ahead += ((this.velocity.length() - was) / dt / G - this.ahead) * ease; this.aside += (m.aside - this.aside) * ease; this.puff += ((this.smoke ? 1 : 0) - this.puff) * (1 - Math.exp(-dt * 7))
    if (!this.free) this.poles()
  }
  /** Turn and pull of a person, as a push that the pilot flies. Up and down answer alike and stop when the key is let go, and it leans over in one movement. */
  lead(h, dt) {
    const m = this.fly, A = m.tune, go = Math.max(1, Math.hypot(m.vx, m.vz)), sx = -m.vz / go, sz = m.vx / go, V = Math.max(m.speed, 40), can = (A.clmax * 0.45 * 1.225 * V * V * A.wing) / (A.mass * G), strong = Math.min(A.gmax, can) * 0.86, t = h.turn
    let right = Math.sqrt(Math.max(0, strong * strong - 1)) * G * (0.3 * t + 0.7 * t * Math.abs(t))
    // In a bend the weight has to stay in the seat, so there it sinks more slowly.
    const down = EASY.down + (7.4 - EASY.down) * clamp(Math.abs(right) / (1.2 * G)), up = clamp((h.pull * EASY.steep - m.climb) * V * 1.9, -down, EASY.up * (1 - 0.3 * Math.abs(t)))
    const want = Math.atan2(right, Math.max(up + G, 0.12 * G)), most = EASY.roll * dt; this.tilt += clamp(want - this.tilt, -most, most)
    // On the way there it pulls only as hard as this lean carries.
    const now = Math.tan(clamp(this.tilt, -1.5, 1.5)) * Math.max(up + G, 0.12 * G); if (Math.abs(now) < Math.abs(right) || now * right <= 0) right = now
    const w = this.push; w[0] = sx * right; w[1] = up; w[2] = sz * right; h.mode = 'aim'; h.want = w
  }
  /** How hard it went into the ground, straight onto it, m/s. */
  into(vx, vy, vz) { const c = this.course, m = this.fly, dx = (c.floor(m.x + 3, m.z) - c.floor(m.x - 3, m.z)) / 6, dz = (c.floor(m.x, m.z + 3) - c.floor(m.x, m.z - 3)) / 6; N.set(-dx, 1, -dz).normalize(); return Math.max(0.1, -(vx * N.x + vy * N.y + vz * N.z)) }
  /** Out of the engine's own numbers into those that everybody reads. */
  out() { const m = this.fly; this.position.set(m.x, m.y, m.z); this.velocity.set(m.vx, m.vy, m.vz); this.q.set(m.qx, m.qy, m.qz, m.qw); this.w.set(-m.q, -m.r, m.p).applyQuaternion(this.q) }

  /** On a runway: line is a list of [x, y, z]. The engine runs up, then it rolls by itself and lifts off when one pulls, or at the end. */
  stand(line) { this.wheels = { line, at: 0, v: 0, t: 0 }; this.gearOut = 1; const m = this.fly; m.put(line[0][0], line[0][1] + LEG, line[0][2], Math.atan2(line[1][0] - line[0][0], line[1][2] - line[0][2]), 0); m.rpm = 0.34; this.out(); this.prev.copy(this.position); this.taxi(0) }
  taxi(dt) {
    const w = this.wheels, m = this.fly, L = w.line, off = w.t > 1.3; w.t += dt; m.gas += ((off ? 1 : 0.25) - m.gas) * (1 - Math.exp(-dt * 2.5)); m.work = m.gas; m.rpm += ((0.36 + 0.6 * m.gas) - m.rpm) * (1 - Math.exp(-dt * 2.2)); if (off) w.v += (8.6 * m.work - 0.0011 * w.v * w.v) * dt; w.at += w.v * dt
    let i = 0, rest = w.at, l = 0; for (; i < L.length - 2; i++) { l = Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][2] - L[i][2]); if (rest < l) break; rest -= l } l = Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][2] - L[i][2]); const f = rest / l, a = L[i], b = L[i + 1], c = L[Math.min(L.length - 1, i + 2)], one = Math.atan2(b[0] - a[0], b[2] - a[2]), two = Math.atan2(c[0] - b[0], c[2] - b[2]), yaw = one + Math.atan2(Math.sin(two - one), Math.cos(two - one)) * f
    // The tail comes up with the speed, and the wheels tell of every stone.
    const up = clamp(w.v / 24), pitch = 0.135 * (1 - up * up * (3 - 2 * up)), bump = 0.012 * clamp(w.v / 20) * (Math.sin(w.at * 1.9) + Math.sin(w.at * 3.1 + 1)); m.speed = w.v; m.x = a[0] + (b[0] - a[0]) * f; m.z = a[2] + (b[2] - a[2]) * f; m.y = a[1] + (b[1] - a[1]) * f + LEG + bump; m.vx = Math.sin(yaw) * w.v; m.vz = Math.cos(yaw) * w.v; m.vy = 0; m.turnTo(yaw, pitch, 0); m.p = m.q = m.r = 0; m.height = LEG; m.load = 1; m.shake = 0.35 * clamp(w.v / 45); m.clock += dt; m.flaps[1] = -0.3 * (1 - up)
    this.out(); this.steer = 0; this.rpm = m.rpm; this.ahead += ((off ? 0.7 : 0) - this.ahead) * 0.05; this.aside = 0; this.lean = 0; this.contact = 4; this.puff += ((this.smoke ? 1 : 0) - this.puff) * (1 - Math.exp(-dt * 7))
    const end = i === L.length - 2 && f > 0.75; if ((w.v > 46 && this.extra > 0.2) || end) { m.put(m.x, m.y, m.z, yaw, w.v, 0.03); m.rpm = 0.96; m.gas = m.work = 1; this.wheels = null; this.out(); this.lifted = 1.6; this.onLift?.() }
  }

  /** Once around its own way. With help it comes out level again by itself. */
  around(h, dt) {
    const m = this.fly; this.rolls += dt; this.turned += m.p * dt * this.side; const left = 2 * Math.PI - this.turned
    if (left < 0.5 || this.rolls > 2.6) { if (left < 0.12 || this.rolls > 2.6 || Math.abs(m.bank) < 0.25) { this.rolls = 0; return } }
    h.mode = 'full'; h.turn = this.side * clamp(0.35 + left * 0.3, 0.3, 0.86); h.pull = 0.03 + 0.1 * (1 - Math.cos(m.bank)) * 0.5; h.yaw = 0
  }
  /** The end of the world is no wall: it comes round by itself, and high up the wings find no more air. */
  edge(h) {
    const m = this.fly, far = Math.hypot(m.x, m.z), out = clamp((far - SKY.wide) / SKY.soft); this.far = out
    if (out > 0) { const back = Math.atan2(-m.x, -m.z), off = Math.atan2(Math.sin(back - m.yaw), Math.cos(back - m.yaw)); h.mode = 'easy'; h.turn = clamp(h.turn * (1 - out) - Math.sign(off) * Math.min(1, Math.abs(off) * 1.5) * Math.min(1, 0.25 + out * 1.5), -1, 1) }
    const up = clamp((m.y - SKY.high) / SKY.thin); if (up > 0 && h.pull > -up) { h.mode = 'easy'; h.pull = Math.min(h.pull, 0.5 - up * 0.8) }
  }
  /** A pylon is cloth full of air. Whoever flies through it is not hurt, but it costs him. */
  poles() {
    const m = this.fly, c = this.course; if (!this.mine || !this.enabled || this.ghost > 0) return; const k = this.gate % c.gates.length, L = m.axis(0); let hit = -1
    for (const j of [k, (k + c.gates.length - 1) % c.gates.length]) { const g = c.gates[j]; if (Math.abs(g.at.x - m.x) > 24 || Math.abs(g.at.z - m.z) > 24) continue
      for (const s of [1, -1]) { const x = g.at.x + s * Math.cos(g.yaw) * g.half, z = g.at.z - s * Math.sin(g.yaw) * g.half; for (const e of [-3.4, -1.2, 0, 1.2, 3.4]) if (Math.hypot(m.x + L[0] * e - x, m.z + L[2] * e - z) < 1 && m.y + L[1] * e < g.high) hit = j * 2 + (s > 0 ? 0 : 1) } }
    if (hit < 0) { return } if (hit === this.pole) return; this.pole = hit; this.weak = Math.max(this.weak, this.tune.pole); this.onPole?.(hit)
  }

  /** Back on the course: far beside it for four seconds, or it struck the ground (see move). */
  home(dt) {
    if (this.free) { this.off = this.stuck = this.roofed = 0; return }
    const on = this.enabled && !this.dead; this.off = Math.abs(this.spot.side) > this.tune.far || this.position.y > 420 ? this.off + dt : 0; this.stuck = this.roofed = 0
    if (this.mine && on && this.off > 4) { if (this.leave) this.leave(); else this.back() }
  }
  back() { const s = this.lane ?? this.spot.s; this.lane = null; this.reset(s, 0, 100); this.onBack?.() }
  pose() { super.pose(); const m = this.fly; if (!m) return; const p = this.position, q = this.q; m.x = p.x; m.y = p.y; m.z = p.z; m.qx = q.x; m.qy = q.y; m.qz = q.z; m.qw = q.w }
  /** A gate was missed: the engine is held back for a moment. */
  miss() { this.weak = this.tune.miss }
}
const U4 = new THREE.Quaternion()
Craft.KINDS.plane = Plane
