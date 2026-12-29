import { clamp, THREE, Vehicle } from '@ploot/engine'
import { STEP } from './tune.js'

// What car, bike, boat and plane share: the one way in, walls, the way back to the course, the wire and what the model is told.
// The position is the centre of mass. Local axes: x left, y up, z forward.

const V3 = () => new THREE.Vector3(), UP = V3().set(0, 1, 0), A = V3(), B = V3(), C = V3(), N = V3(), Q = new THREE.Quaternion()
const share = (v) => (v > 0 ? (v < 1 ? v : 1) : 0), both = (v) => (v > 0 ? (v < 1 ? v : 1) : v < 0 ? (v > -1 ? v : -1) : 0)
/** What travels is a whole number: three bytes instead of five. */
const whole = (get, set, k) => ({ get() { return Math.round(get(this) * k) }, set(v) { set(this, v / k) }, configurable: true })
const bare = () => ({ object: new THREE.Group(), update() {} })
const spot = () => ({ i: -1, s: 0, side: 0, y: 0, yaw: 0, bend: 0, nx: 0, ny: 1, nz: 0, ground: 0, grip: 1 })
const FAST = 130

export class Craft extends Vehicle {
  static TRAVELS = ['qx', 'qy', 'qz', 'qw', 'wx', 'wy', 'wz', 'rudder', 'stopping', 'also', 'gear', 'whole', 'lap', 'gate', 'flags']
  /** car.js, bike.js, boat.js and plane.js write themselves in here when they are imported. */
  static KINDS = {}

  constructor(ctx, kind, o) {
    super(ctx, { model: o.model ?? bare(), player: o.player ?? false, topSpeed: 90, radius: 0.01, height: 0.02 })
    this.kind = kind; this.tune = o.tune; this.course = o.course; this.sea = o.sea ?? null; this.livery = o.livery ?? null
    this.q = new THREE.Quaternion(); this.w = V3(); this.spot = spot()
    this.brake = 0; this.extra = 0; this.steer = 0; this.gear = 1; this.lap = 0; this.gate = 0; this.body = 1; this.ghost = 0
    /** False on a screen that only follows it: whoever drives it decides when it goes back. */
    this.mine = true
    /** Less drag behind another one, 0 to 1. slipstream() in contact.js sets it. */
    this.draft = 0
    /** Metres since the start line. race.js writes it. */ this.way = 0
    /** What was pressed. With help the car makes something better of it: guide is the plan of the lap, only for people. */
    this.guide = null; this.raw = [0, 0, 0, 0]
    this.off = 0; this.roofed = 0; this.stuck = 0; /** Seconds since a rail touched it last, counted down from a quarter. */ this.scrape = 0; this.clock = 0; this.rpm = 0.12; this.dirt = 0; this.wet = 0; this.lean = 0
    /** Acceleration in g, forward and to the left. For the camera. */
    this.ahead = 0; this.aside = 0
    /** (strength in m/s, normal x, normal z, place): rails, walls, other craft. */ this.onKnock = null
    /** It has been put back. */ this.onBack = null; /** For the person here: it gets dark first, and back() comes a moment later. */ this.leave = null
    this.edges = [{ depth: 0, nx: 0, ny: 0, nz: 0, s: -1 }, { depth: 0, nx: 0, ny: 0, nz: 0, s: -1 }]; this.was = [V3(), V3()]
    this.told = { speed: 0, steer: 0, gas: 0, brake: 0, rpm: 0, travel: new Float64Array(4), spin: new Float64Array(4), lean: 0, dirt: 0, body: 1, wet: 0, flaps: [0, 0, 0] }
    this.init(); this.reset(0, 0, 0); this.ghost = 0
  }
  /** Fields of one kind, before the first reset. */
  init() {}

  /** gas and brake 0 to 1, turn -1 to 1 (+ is right), extra: handbrake, or pull of a plane. Whatever comes in, only good numbers go on. */
  command(gas, brake, turn, extra = 0) {
    const r = this.raw; r[0] = share(gas); r[1] = share(brake); r[2] = both(turn); r[3] = both(extra); this.extra = r[3]
    // With help the pedals and the wheel are what aid() makes of it, also for lamps, sound and the others.
    if (!this.aided) { this.throttle = r[0]; this.brake = r[1]; this.turn = r[2] }
  }
  get aided() { return this.mine && this.guide !== null && this.enabled && this.helped }
  /** Assisted or free, at any moment. The table of the car is its own, so nobody else is changed. */
  help(on) { this.tune.dials.assist = on ? 1 : 0 }
  get helped() { return this.tune.dials.assist > 0 }
  /** What the help makes of the keys, before every step. */
  aid(_dt) {}
  /** Lights out. good: the press came right with them, and the tyres bite at once. Before that, enabled = false holds it on its brakes and lets the engine rev. */
  go(good = false) { this.enabled = true; this.launch = good ? 0 : 1 }

  step(dt) {
    if (!this.told) return
    const p = this.position, v = this.velocity, { edges, was, tune: t } = this
    this.clock += dt; this.ghost = Math.max(0, this.ghost - dt); this.scrape = Math.max(0, this.scrape - dt)
    if (t.balls) for (let k = 0; k < 2; k++) was[k].set(0, 0, t.balls[k ? t.balls.length - 1 : 0]).applyQuaternion(this.q).add(p)
    if (this.aided) this.aid(dt)
    this.move(dt)
    if (t.balls) for (let k = 0; k < 2; k++) { B.set(0, 0, t.balls[k ? t.balls.length - 1 : 0]).applyQuaternion(this.q); if (this.course.touch(was[k], A.copy(p).add(B), t.ball, edges[k])) this.rub(edges[k]) }
    // Nothing that goes wrong may spread: a number that is none puts it back on the course.
    if (!(p.x - p.x + p.y - p.y + p.z - p.z + v.lengthSq() + this.w.lengthSq() + this.q.lengthSq() < 1e9)) { this.reset(this.spot.s === this.spot.s ? this.spot.s : 0, 0, 8); return }
    const s = v.length(), r = this.w.length(); if (s > FAST) v.multiplyScalar(FAST / s); if (r > 9) this.w.multiplyScalar(9 / r)
    this.course.at(p.x, p.z, this.spot)
    this.face(); this.home(dt); this.pose()
  }
  /** Speed along the nose and heading, out of the attitude. */
  face() {
    const f = this.forward.set(0, 0, 1).applyQuaternion(this.q); this.speed = this.velocity.dot(f); if (Math.abs(f.y) < 0.9) this.yaw = Math.atan2(f.x, f.z)
    this.eye.copy(this.position); this.grounded = this.contact !== 0
  }

  /** Along a rail it goes on: the speed into it is gone, a part of that is rubbed off, and the nose comes round. B: from the centre to the ball that touches. */
  rub(e) {
    const v = this.velocity, { w, tune: t } = this; N.set(e.nx, e.ny, e.nz); this.position.addScaledVector(N, e.depth)
    const x = B.x - e.nx * t.ball, z = B.z - e.nz * t.ball, ux = v.x + w.y * z, uz = v.z - w.y * x, into = ux * e.nx + uz * e.nz; this.scrape = 0.25; if (into >= 0) return
    const arm = z * e.nx - x * e.nz, j = (-1.15 * into) / (1 / t.mass + (arm * arm) / t.spin[1]), tx = -e.nz, tz = e.nx, along = ux * tx + uz * tz, k = -Math.sign(along) * Math.min(0.4 * j, 0.3 * t.mass * Math.abs(along)), side = z * tx - x * tz
    v.x += (e.nx * j + tx * k) / t.mass; v.z += (e.nz * j + tz * k) / t.mass
    const was = w.y; w.y = clamp(w.y + clamp((arm * j + side * k) / t.spin[1], -1, 1), Math.min(was, -1.5), Math.max(was, 1.5))
    this.knock(-into, e.nx, e.nz, A.copy(this.position).add(C.set(x, 0, z)))
  }
  /** Felt by its driver, and by the body: a light touch costs nothing. */
  knock(strength, nx, nz, at) { if (strength < 0.4) return; this.body = Math.max(0, this.body - Math.max(0, strength - 4) * 0.011 * this.tune.dials.damage); this.onKnock?.(strength, nx, nz, at) }

  /** Back on the course after 4 s beside it, 2 s on the roof, or 2.6 s without getting away. stuck above 1 is the moment for a Back button. */
  home(dt) {
    const o = this.spot, on = this.enabled && !this.dead, slow = this.velocity.lengthSq() < 4, stand = slow && on && Math.max(this.throttle, this.brake) > 0.25 && this.extra < 0.5
    this.off = this.kind !== 'plane' && Math.abs(o.side) > this.course.half(o.s) + 1 ? this.off + dt : 0
    this.roofed = this.kind !== 'plane' && 1 - 2 * (this.q.x * this.q.x + this.q.z * this.q.z) < 0.25 ? this.roofed + dt : 0
    this.stuck = stand ? this.stuck + dt : slow && on ? this.stuck : Math.max(0, this.stuck - 2 * dt)
    if (this.mine && on && (this.off > 4 || this.roofed > 2 || this.stuck > 2.6 || this.position.y < o.y - 3)) { if (this.leave) this.leave(); else this.back() }
  }
  /** The R key and the Back button too. At 40 % of the speed that is driven here, whoever stood at most at 60 km/h, and nobody touches it for 2 s. */
  back() { const { s, i } = this.spot, c = this.course, pace = c.pace?.[Math.max(0, i)] ?? 40, side = c.line?.[Math.max(0, i)] ?? 0; this.reset(s, side * 0.6, Math.min(pace * 0.4, this.velocity.lengthSq() < 80 ? 16.7 : 28)); this.onBack?.() }

  reset(s, side, speed) {
    const c = this.course, o = this.spot, p = this.position; c.point(s, side, p); o.i = -1; c.at(p.x, p.z, o)
    this.q.setFromUnitVectors(UP, N.set(o.nx, o.ny, o.nz)).multiply(Q.setFromAxisAngle(UP, o.yaw)).normalize()
    p.addScaledVector(N, this.tune.high ?? 0); this.prev.copy(p); this.velocity.set(0, 0, speed).applyQuaternion(this.q); this.w.set(0, speed * o.bend, 0)
    this.throttle = this.brake = this.turn = this.extra = 0; this.raw.fill(0); this.gear = 1; this.off = this.roofed = this.stuck = this.scrape = 0; this.ghost = 2; this.launch = 0; this.draft = 0
    this.edges[0].s = this.edges[1].s = -1; this.contact = 4; this.fresh(speed); this.face(); this.syncCollider(); this.pose()
  }
  /** What a kind has to set after a reset or a jump. */
  fresh(_speed) {}
  /** teleport() of the engine: upright, at its yaw. */
  snap() { if (!this.told) return; this.q.setFromAxisAngle(UP, this.yaw); this.w.set(0, 0, 0); this.spot.i = -1; this.fresh(0); this.pose() }
  /** The engine has set what its driver's screen said, ago seconds old. The steps until now follow by themselves. */
  placed(_ago = 0, when) { if (when !== undefined) this.clock = when; this.q.normalize(); this.contact = 4; this.course.at(this.position.x, this.position.z, this.spot); this.face() }

  /** One HeroState, the same object every time. */
  state() {
    const o = this.told; o.speed = this.speed; o.steer = this.steer; o.gas = this.throttle; o.brake = this.gear < 0 ? 0 : this.brake; o.rpm = this.rpm; o.lean = this.lean; o.dirt = this.dirt; o.body = this.body; o.wet = this.wet
    this.tell(o); return o
  }
  tell(_o) {}

  pose() { const o = this.model.object; o.quaternion.copy(this.q); o.position.copy(this.position) }
  /** The race has cameras of its own. */
  frame() {}
  bumped() {}
}
Object.defineProperties(Craft.prototype, {
  qx: whole((c) => c.q.x, (c, v) => { c.q.x = v }, 30000), qy: whole((c) => c.q.y, (c, v) => { c.q.y = v }, 30000), qz: whole((c) => c.q.z, (c, v) => { c.q.z = v }, 30000), qw: whole((c) => c.q.w, (c, v) => { c.q.w = v }, 30000),
  wx: whole((c) => c.w.x, (c, v) => { c.w.x = v }, 1000), wy: whole((c) => c.w.y, (c, v) => { c.w.y = v }, 1000), wz: whole((c) => c.w.z, (c, v) => { c.w.z = v }, 1000),
  rudder: whole((c) => c.steer, (c, v) => { c.steer = v }, 1000), stopping: whole((c) => c.brake, (c, v) => { c.brake = v }, 100), also: whole((c) => c.extra, (c, v) => { c.extra = v }, 100), whole: whole((c) => c.body, (c, v) => { c.body = v }, 100),
  flags: { get() { return (this.enabled ? 0 : 1) | (this.ghost > 0 ? 2 : 0) | (this.launch > 0 ? 4 : 0) | (this.helped ? 0 : 8) }, set(f) { this.enabled = !(f & 1); this.ghost = f & 2 ? Math.max(this.ghost, 0.25) : 0; this.launch = f & 4 ? Math.max(this.launch, 0.2) : 0; this.help(!(f & 8)) }, configurable: true },
})

/** course: roadCourse, boatCourse or airCourse; tune: tune(kind, dials); sea(x, z, t) in metres for boats; model: { object }, else an empty group that the hero is hung into. */
export function makeCraft(ctx, kind, o) {
  const K = Craft.KINDS[kind]; if (!K) throw new Error(`${kind}.js is not imported`)
  return new K(ctx, kind, o)
}
export { STEP }
