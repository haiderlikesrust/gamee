import { BIKE, BikeMove, clamp } from '@ploot/engine'
import { Craft } from './craft.js'
import { AID, FREE, KEY } from './tune.js'

// How a bike rides: BikeMove of the engine as one of the craft of the race, two steps of 1/120 s. It leans by steering against the bend
// first, lifts its front wheel under power, and knows its rails and its falls. The place is the origin of the model, on the road between the wheels.
// command(gas, brake, turn, extra): extra above 0 pulls the front wheel up, below 0 leans forward for a stoppie.

/** What a fall is called on the wire: a number. */
const FALLS = ['', 'low', 'high', 'hit']
/** Seconds after which nobody has to watch himself lying there any longer. */
const LIES = 3.1

export class Bike extends Craft {
  // Everything that travels, and whether he lies on the road: there he rolls on every screen by himself.
  static TRAVELS = [...Craft.TRAVELS, 'fall']

  init() {
    this.ride = null; this.hands = { mode: 'easy', gas: 0, brake: 0, turn: 0, pull: 0, help: 0, lean: 0 }; this.set = new Float64Array(8); this.wheel = 0; /** Seconds since a key of the steering last changed, that key, and what the help is doing: brakes, 0 to 1. */ this.idle = 0; this.hand = 0; this.saves = 0; this.saving = false; this.wash = 0
    /** 0 on his wheels, else the number of the fall. */ this.fall = 0; /** ('low' | 'high' | 'hit'): it has thrown him off. */ this.onFall = null
    /** A computer rides: its turn is the lean itself. */ this.auto = false
  }
  fresh(speed) {
    const m = (this.ride ??= new BikeMove(this.course, this.tune.ride)), o = this.spot
    if (speed > 8 && o.i >= 0) m.put(o.s, o.side, speed); else m.place(this.position.x, this.position.z, this.heading(), Math.max(0, speed))
    this.fall = 0; this.wheel = this.idle = this.hand = this.saves = 0; this.saving = false; this.gear = m.gear; this.write()
  }
  heading() { const { x, y, z, w } = this.q; return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) }
  /** Off the asphalt with both wheels. */
  get astray() { const m = this.ride; return !!m && m.front.ground > 1 && m.back.ground > 1 }

  /** What others or the wire have changed since the last step goes into the ride; nothing else is touched. */
  read() {
    const m = this.ride, s = this.set, p = this.position, v = this.velocity, { x, y, z, w } = this.q
    if (p.x !== s[0] || p.z !== s[1]) { m.x += p.x - s[0]; m.z += p.z - s[1] }
    if (x !== s[4] || y !== s[5] || z !== s[6] || w !== s[7]) { const yaw = this.heading(); if (!m.down.on) { m.lean = Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z)); m.yaw = yaw; m.way = yaw - m.slide } }
    if (v.x !== s[2] || v.z !== s[3]) { if (m.down.on) { m.down.vx = v.x; m.down.vz = v.z } else { m.v = Math.hypot(v.x, v.z); if (m.v > 1) { m.way = Math.atan2(v.x, v.z); m.slide = clamp(Math.atan2(Math.sin(m.yaw - m.way), Math.cos(m.yaw - m.way)), -0.4, 0.4) } } }
  }
  note() { const s = this.set, p = this.position, v = this.velocity, q = this.q; s[0] = p.x; s[1] = p.z; s[2] = v.x; s[3] = v.z; s[4] = q.x; s[5] = q.y; s[6] = q.z; s[7] = q.w }
  write() {
    const m = this.ride, n = m.now, d = m.down, up = (m.front.y - m.back.y) / 1.44, v = this.velocity
    this.position.set(n[0], n[1], n[2]); this.q.set(n[3], n[4], n[5], n[6]); if (d.on) v.set(d.vx, 0, d.vz); else v.set(Math.sin(m.way) * m.v, up * m.v, Math.cos(m.way) * m.v)
    // Going round and falling into the lean: the others draw their curve with it.
    const roll = d.on ? 0 : m.dl, round = d.on ? d.wy : m.v > 1 ? -(m.aside * 9.81) / m.v : 0; this.w.set(Math.sin(m.yaw) * roll, round, Math.cos(m.yaw) * roll)
    this.gear = m.gear; this.fall = d.on ? FALLS.indexOf(d.kind) : 0; this.note()
  }
  /** Seen from here it stands a little beside where its own ride had it (net.js): the picture follows what is seen. */
  shown() {
    const m = this.ride, n = m.now, p = this.position, q = this.q; this.read(); const k = q.x * n[3] + q.y * n[4] + q.z * n[5] + q.w * n[6] < 0 ? -1 : 1
    n[0] = p.x; n[1] = p.y; n[2] = p.z; n[3] = q.x * k; n[4] = q.y * k; n[5] = q.z * k; n[6] = q.w * k; this.note()
  }
  /** fall is what its rider's screen says: here he lies too, or he sits on it again. */
  agree(fall) {
    const m = this.ride; if (!m || !!fall === m.down.on) { this.fall = fall; return }
    if (fall) { m.crash(FALLS[fall]); this.onFall?.(FALLS[fall]) } else m.place(m.x, m.z, m.yaw, Math.hypot(this.velocity.x, this.velocity.z)); this.fall = fall; this.write()
  }

  /** A key is on or off, a body is not: it takes a moment until he hangs beside the seat, and he is back faster. */
  press(t, dt) { const w = this.wheel, k = t * w >= 0 && Math.abs(t) > Math.abs(w) ? KEY.on : KEY.off; this.wheel = w + clamp(t - w, -k * dt, k * dt); return this.wheel }

  /**
   * Help for people. A key moves him across the road, and the lean for that and for the bend is worked out here. It brakes when a bend comes that cannot
   * be made any more from this speed, and does not let him ride off the asphalt. Who steers well and brakes himself is faster.
   */
  aid(dt) {
    const { raw, ride: m, guide: p, course: c, spot: o } = this; let [gas, brake, turn] = raw
    if (this.auto || m.down.on) { this.throttle = gas; this.brake = brake; this.turn = turn; return }
    const V = m.v, w = this.press(turn, dt), at = (d) => Math.round((o.s + d) / c.step) % c.count, held = Math.min(1, Math.abs(w)), hand = Math.abs(turn) > 0.05 ? Math.sign(turn) : 0; this.idle = hand === this.hand ? this.idle + dt : 0; this.hand = hand
    if (V > 2 && Math.cos(m.way - o.yaw) > 0.4) {
      // To the left: how fast he moves over, how fast he wants to, and the push for that on top of the bend.
      const u = V * Math.sin(m.way - o.yaw), bend = V * V * m.bendAt(o.s + V * 0.34), room = c.half(o.s + V * 0.5) - AID.room, has = -m.holds(m.lean) - V * V * m.bendAt(o.s), soon = o.side + u * AID.see + has * AID.see * AID.see * 0.4, out = clamp(soon > room ? soon - room : soon < -room ? soon + room : 0, -3, 3), near = clamp(Math.abs(out) / 1.2)
      const most = Math.min(AID.most, 1.5 + V * 0.25), key = -w * (w * out < 0 ? 1 - near : 1), to = key * Math.min(AID.over, V * 0.2), edge = near * (1 - AID.shy * clamp(this.idle - AID.idle[0])), own = Math.max(held, edge)
      // A lean is not there at once: what the one he has will still do to him counts already.
      // Without a key he rides straight on, upright. Only near the edge the help leans too.
      const push = own * (bend + clamp((to - u - has * AID.lag) * (AID.calm + (AID.quick - AID.calm) * held), -most, most)) - out * AID.back * Math.max(held, 1 - AID.shy * clamp(this.idle - AID.idle[0]))
      const cap = this.tune.ride.mild, lean = clamp(m.leans(clamp(-push, -15, 15)), -cap, cap) / cap
      // The ride takes a key as (0.6 + 0.4 key) of itself, so that small ones are small. This is the way back.
      turn = Math.sign(lean) * (Math.sqrt(0.36 + 1.6 * Math.abs(lean)) - 0.6) / 0.8
      // Whoever rides the good line may be as fast as the good line is, and who does not steer, or only holds one key down, is hardly steered for in a bend.
      const i = at(V * 0.25), beside = Math.max(0, Math.abs(o.side - (c.line?.[at(0)] ?? 0)) - 0.8), lazy = 1 - (1 - AID.idle[1]) * clamp(this.idle - AID.idle[0]) * clamp((p.most * 0.98 - p.speed[i]) / (p.most * 0.12)), top = p.speed[i] * (AID.pace - AID.wide * beside) * lazy, over = V - top
      gas *= clamp(0.9 - over * 0.45); this.saving = over > (this.saving ? 0.1 : 0.9); if (this.saving) brake = Math.max(brake, clamp(over * 0.2, 0, 0.8)); if (brake > 0.05) gas = 0
    } else turn = w
    this.saves += ((this.saving ? brake : 0) - this.saves) * 0.2; this.throttle = clamp(gas); this.brake = clamp(brake); this.turn = clamp(turn, -1, 1)
  }

  move(dt) {
    const m = this.ride; if (!m) return; const h = this.hands, helped = this.tune.dials.assist > 0; this.read(); m.enabled = this.enabled; m.draft = this.draft * this.tune.dials.draft
    h.mode = this.auto ? 'aim' : 'easy'; this.tune.ride.mild = helped ? BIKE.mild : FREE.lean; h.gas = this.throttle; h.brake = this.brake; h.turn = helped || this.auto ? this.turn : this.press(this.turn, dt); h.lean = this.turn * this.tune.ride.most; h.pull = this.extra
    // Without help the front wheel slides away under who brakes hard while he hangs down there.
    this.wash = !helped && !this.auto && this.brake > FREE.brake && Math.abs(m.lean) > FREE.deep && m.v > 12 ? this.wash + dt : 0; if (this.wash > FREE.long && this.mine) { this.wash = 0; m.crash('low') }
    const was = this.fall > 0, n = Math.max(1, Math.round(dt * 120)); let hit = 0, x = 0, z = 0
    for (let i = 0; i < n; i++) { m.step(h, dt / n); if (m.hit > hit) { hit = m.hit; x = m.hitX; z = m.hitZ } }
    this.write(); if (hit > 0) { this.scrape = 0.25; this.knock(hit, x, z, this.position) }
    this.contact = m.down.on ? 0 : 4; this.rpm = m.rpm; this.steer = m.steer; this.lean = m.lean; this.ahead = m.ahead; this.aside = -m.aside; if (this.launch > 0) this.launch = Math.max(0, this.launch - dt)
    if (m.down.on && !was) this.onFall?.(m.down.kind)
  }

  /** Lying there is not the end: when bike and rider have come to rest, or he has slid long enough, he sits on it again. */
  home(dt) {
    const m = this.ride; if (!m?.down.on) { super.home(dt); this.roofed = 0; return }
    this.off = this.roofed = this.stuck = 0; if (this.mine && this.enabled && (m.done || m.down.t > LIES)) { if (this.leave) this.leave(); else this.back() }
  }
}
Object.defineProperty(Bike.prototype, 'flags', { get() { return this.common | (this.auto ? 16 : 0) }, set(f) { this.common = f; this.auto = !!(f & 16) }, configurable: true })
Object.defineProperty(Bike.prototype, 'common', Object.getOwnPropertyDescriptor(Craft.prototype, 'flags'))
Craft.KINDS.bike = Bike
