import { BoatMove, clamp, THREE } from '@ploot/engine'
import { Craft } from './craft.js'
import { aim } from './drivers.js'
import { G, LINES } from './tune.js'

// How a race boat drives. The hull in the water is BoatMove of the engine: thirteen slices that push water aside, two steps of 1/120 s.
// Here it gets its orders, the help for people, contact and the wire. Runs the same everywhere: nothing here knows the picture.

const E = new THREE.Euler(0, 0, 0, 'YXZ'), F = new THREE.Vector3(), L = new THREE.Vector3(), U = new THREE.Vector3()
/** early: seconds it looks ahead for a bend, see: seconds it looks ahead for the edge, room: metres it keeps from it, follow: share of the bend it takes by itself, catch: the same when it is about to miss a buoy. */
const AID = { early: 0.9, see: 2, room: 8, catch: 0.62 }
/** A key is on or off, a hand is not. first: share of the wheel that a tap turns at once, time: seconds until a held key has all of it. */
const KEY = { first: 0.45, time: 0.4, idle: 2.5, held: 5 }

export class Boat extends Craft {
  init() {
    const t = this.tune; this.hull = new BoatMove(LINES, { ...t.hull }); this.under = this.sea?.under() ?? { both(_x, _z, _t, o) { o[0] = o[1] = 0 }, fresh() {} }
    /** Seconds with throttled engines, after a missed buoy. */ this.weak = 0
    /** What the help is doing, 0 to 1. */ this.saves = 0; this.holds = 0; this.hand = 0; this.long = 0; this.idle = 0; this.rest = 0
    /** The hardest blow of the last moment, seconds in the air, and the lean, for the eye and the ear. */ this.slam = 0; this.air = 0; this.line = [0, 0]; this.astern = false
    /** Where back() puts it. null: where it is. */ this.lane = null
  }
  get now() { return this.sea?.now ?? 0 }
  fresh(speed) {
    const h = this.hull, p = this.position, o = this.spot; this.under.fresh(); this.under.both(p.x, p.z, this.now, h.out); h.clock = this.now
    p.y = h.out[0] + (speed > 8 ? 0.45 : 0); this.prev.copy(p); h.put(p.x, p.z, o.yaw, speed, p.y); this.q.setFromEuler(E.set(-h.pitch, o.yaw, 0)); this.w.set(0, speed * o.bend, 0)
    this.weak = this.long = this.hand = this.idle = this.rest = this.slam = this.air = 0; this.steer = 0; this.ahead = this.aside = 0; this.astern = false
  }

  /** Help for people: it takes gas away before a bend that cannot be made from this speed, follows a little of the course by itself, and turns in when a buoy is about to be missed. Space says: let me. */
  aid(dt) {
    const { raw, guide: p, course: c, spot: o } = this, V = Math.max(0, this.speed), n = c.count, h = c.step; let [gas, brake, turn, hand] = raw, hold = 0, save = 0
    const push = Math.abs(turn) > 0.05 ? Math.sign(turn) : 0; if (push !== this.hand) { this.hand = push; this.long = 0 } else this.long += dt; this.idle = push ? 0 : this.idle + dt
    if (push && V > 9 && hand < 0.3) turn *= KEY.first + (1 - KEY.first) * clamp(this.long / KEY.time)
    if (V > 9 && hand < 0.3 && this.forward.x * Math.sin(o.yaw) + this.forward.z * Math.cos(o.yaw) > 0.4) {
      const i = Math.round((o.s + V * AID.early) / h) % n, over = V - p.fast[i]; save = clamp(over * 0.25); gas *= 1 - save; if (over > 5) brake = Math.max(brake, clamp((over - 5) * 0.15))
      // Where it will be in a moment if the wheel stays as it is, against the course.
      const T = AID.see, half = c.half(o.s) - AID.room, v = this.velocity, aside = v.x * Math.cos(o.yaw) - v.z * Math.sin(o.yaw), bent = c.bends[Math.round((o.s + V * T * 0.5) / h) % n]
      const soon = o.side + aside * T + 0.5 * V * (this.w.y - V * bent) * T * T, near = clamp((Math.abs(soon) - half) / 9), way = Math.sign(soon)
      const own = aim(this, clamp(o.side, -half + 2, half - 2), 14 + V * 1.0)
      // He steers. Only near the edge the help pushes too, and less for whoever does not steer at all or only holds one key down.
      hold = AID.catch * near * (1 - 0.6 * clamp(Math.max(this.idle - KEY.idle, this.long - KEY.held)))
      turn = clamp(turn * (turn * way < 0 ? 1 - 0.55 * near : 1) + own * hold, -1, 1)
    }
    this.saves += (save - this.saves) * 0.2; this.holds += (hold - this.holds) * 0.2; this.throttle = clamp(gas); this.brake = clamp(brake); this.turn = turn
  }

  move(dt) {
    const { hull: h, position: p, velocity: v, w, q, tune: t } = this, on = this.enabled
    // Out of place, speed and turn that contact, rock or the wire have left here. Rotation: yaw, then the bow up, then the lean.
    F.set(0, 0, 1).applyQuaternion(q); L.set(1, 0, 0).applyQuaternion(q); U.set(0, 1, 0).applyQuaternion(q)
    const yaw = Math.atan2(F.x, F.z), sy = Math.sin(yaw), cy = Math.cos(yaw), sp = clamp(F.y, -0.99, 0.99); h.yaw = yaw; h.pitch = Math.asin(sp); h.roll = Math.atan2(L.y, U.y)
    h.x = p.x; h.y = p.y; h.z = p.z; h.vx = v.x; h.vy = v.y; h.vz = v.z; h.wr = (w.x * sy + w.z * cy) / Math.sqrt(1 - sp * sp); h.wp = -(w.x * cy - w.z * sy); h.wy = w.y - h.wr * sp; h.rudder = this.steer; h.clock = this.now
    const was = this.speed, k = (this.weak > 0 ? t.weak : 1) * (1 - 0.05 * (1 - this.body)) * (1 + t.tow * this.draft * t.dials.draft); this.weak = Math.max(0, this.weak - dt); h.tune.power = t.hull.power * k; h.tune.thrust = t.hull.thrust * k
    // Backwards: the brake held while it hardly moves.
    this.rest = on && this.brake > 0.2 && this.throttle < 0.1 && was < 1.5 ? this.rest + dt : 0; this.astern = this.rest > 0.12; this.gear = this.astern ? -1 : 1
    const gas = on && !this.astern ? this.throttle : 0, turn = on ? this.turn * (this.astern ? -1 : 1) : 0
    // Space lifts the drives out of their trim: the boat bites into the bend and loses speed.
    const tight = on && this.extra > 0.3 && was > 12; h.tune.grip = t.hull.grip * (tight ? 1.16 : 1)
    for (let i = 0; i < 2; i++) h.step(this.under, gas * (tight ? 0.55 : 1), turn, on && !this.astern ? Math.max(this.brake, tight ? 0.7 : 0) : 0, 0, dt / 2)
    if (this.astern) { const a = Math.min(t.astern * this.brake * dt, Math.max(0, h.speed + t.reverse)); h.vx -= Math.sin(h.yaw) * a; h.vz -= Math.cos(h.yaw) * a; h.wy += (-turn * 0.35 * clamp(-h.speed / 2) - h.wy) * 0.05 }
    // Held on the start line and behind the title: engines out of gear, two lines to a buoy.
    if (!on) { const e = Math.exp(-dt * 4); h.vx *= e; h.vz *= e; h.wy *= e }
    p.set(h.x, h.y, h.z); v.set(h.vx, h.vy, h.vz); const s1 = Math.sin(h.yaw), c1 = Math.cos(h.yaw), s2 = Math.sin(h.pitch), c2 = Math.cos(h.pitch)
    q.setFromEuler(E.set(-h.pitch, h.yaw, h.roll)); w.set(-h.wp * c1 + h.wr * s1 * c2, h.wy + h.wr * s2, h.wp * s1 + h.wr * c1 * c2)
    this.steer = h.rudder; this.contact = h.air > 0 ? 0 : 4; this.lean = h.roll; this.slam = h.slam; this.air = h.air; this.wet = clamp(h.wet)
    // The revs one hears: free on the start line, and they jump up when the propellers come out of the water.
    const rev = on ? (this.weak > 0 ? 0.3 + 0.08 * Math.sin(this.clock * 34) : h.rpm) : 0.12 + 0.6 * this.throttle; this.rpm += (clamp(this.astern ? 0.3 : rev, 0.1, 1) - this.rpm) * (1 - Math.exp(-dt * (rev > this.rpm ? 9 : 6)))
    const ease = 1 - Math.exp(-6 * dt); this.ahead += ((h.speed - was) / dt / G - this.ahead) * ease; this.aside += ((h.wy * h.speed) / G - this.aside) * ease
  }
  tell(o) { this.hull.line(this.line); o.line = this.line; o.wash = Math.min(1, this.hull.wet * 3); o.wet = 0.6; o.steer = this.steer * 0.45 }
  /** A buoy was passed on the wrong side: the engines are held back for a moment. */
  miss() { this.weak = this.tune.miss }
}
Craft.KINDS.boat = Boat
