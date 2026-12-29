// How a race boat moves. Nothing here knows the picture: runs in Node, the same everywhere, in steps of one length.
//
// The hull is cut into thirteen slices, left and right apart. Each one is a wedge that goes into the water: what it feels
// is the water it has to push aside (after von Karman, Wagner and Zarnick), the water it stands in, and drag once the chine
// is under. Out of that alone come the hump, planing, slams and flight. A heavy hull does not hop from crest to crest, though:
// at speed it cuts through what is shorter than itself, its stern and its drives stay in the water and the bow goes up and
// down (`sit` in step()). Only waves that are too big, or leap(), get all of it out. Turning is a servo:
// the nose turns as fast as it was told to, or neither keys nor computers could hold a line.
//
// World: x east, y up, z south, metres, seconds. +x is LEFT of the boat, +z forward. The place is the origin of the model,
// which lies on the waterline at rest. pitch > 0 lifts the bow, roll > 0 leans to the RIGHT, turn > 0 goes RIGHT.

/** Heights of keel and chine and half the width, every 25 cm behind the stem: boatLines() in boat.ts. */
export interface HullLines { t: number[]; chine: number[]; keel: number[]; width: number[] }
/** Height of the sea, and if both is there, also how fast it rises: out[0] height, out[1] metres a second. */
export interface SeaAt { (x: number, z: number, t: number): number; both?(x: number, z: number, t: number, out: Float64Array): void }
export interface BoatTune {
  mass: number; /** Against pitching and rolling, kg m2. */ spin: [number, number]
  /** Metres of the centre of mass before the origin and above it. */ centre: [number, number]
  /** Share of the pressure on a full hull of this size. With 1 it would float like a cork at this mass; with this it lies on its painted line. */ fill: number
  /** Newtons at most, and watts. */ thrust: number; power: number
  /** Area times drag of the air, m2. */ air: number; /** What the wing does: newtons down at the stern for (m/s)2. */ wing: number
  /** Most sideways acceleration in g, and most turning, rad/s. */ grip: number; yaw: number
  /** Drive trim at speed, rad: the push points down a little and lifts the bow. */ trim: number
  /** How firmly it sits in the water at speed: 0 hops over every crest, 1 keeps its stern in. */ sit: number
}
export const BOAT: BoatTune = { mass: 6000, spin: [74e3, 13.5e3], centre: [-1.52, 0.75], fill: 0.385, thrust: 38e3, power: 1.33e6, air: 1.5, wing: 0.55, grip: 0.98, yaw: 0.85, trim: 0.05, sit: 1 }

const G = 9.81, RHO = 1025, clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
export const SLICES = 13
/** Steps a second. Two of them for one step of a game. */ export const BOAT_STEP = 1 / 120

export class BoatMove {
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0; yaw = 0; pitch = 0; roll = 0; /** rad/s */ wp = 0; wy = 0; wr = 0
  /** m/s along the nose and to the left of it. */ speed = 0; slip = 0
  /** 0 to 1 of the red line. In the air nothing holds the engines back. */ rpm = 0.1; /** Where the drives point, -1 to 1. */ rudder = 0
  /** Share of the hull that is in the water at rest: 0 is flying. */ wet = 1; /** Seconds in the air, 0 on the water. */ air = 0; /** How deep the propellers work, 0 to 1. */ bite = 1
  /** What the hull felt from below in this step, in g, without weight. */ load = 1; /** The hardest blow of the last moment, fading. */ slam = 0
  /** Seconds of flight that leap() asked for, and how far the hull has let go of the water, 0 to 1. */ private want = 0; private free = 0; private due = 0
  clock = 0
  /** For each slice, left ones first, then right ones, from the bow: metres it is under, how fast it goes in, newtons for each metre, half width that is wet, height of the sea there. */
  readonly deep = new Float64Array(SLICES * 2); readonly entry = new Float64Array(SLICES * 2); readonly press = new Float64Array(SLICES * 2); readonly wide = new Float64Array(SLICES * 2); readonly level = new Float64Array(SLICES * 2)
  /** Places of the slices: metres before the origin. */ readonly at = new Float64Array(SLICES)
  readonly keel = new Float64Array(SLICES); readonly chine = new Float64Array(SLICES); readonly half = new Float64Array(SLICES); private readonly rise = new Float64Array(SLICES)
  private readonly out = new Float64Array(2); private readonly long: number; private hold = 1

  constructor(lines: HullLines, readonly tune: BoatTune = BOAT) {
    const first = 6.45, last = -6.35, n = lines.t.length, step = lines.t[1]! - lines.t[0]!, read = (a: number[], z: number) => { const f = clamp((7 - z) / step, 0, n - 1.001), i = Math.floor(f); return a[i]! + (a[i + 1]! - a[i]!) * (f - i) }
    this.long = (first - last) / SLICES
    for (let i = 0; i < SLICES; i++) {
      const z = (this.at[i] = first - (i + 0.5) * this.long); this.keel[i] = read(lines.keel, z); this.half[i] = read(lines.width, z)
      // The chine climbs again at the stern, where the hull is only cut off: the flat part stays the edge.
      this.chine[i] = z < -3 ? Math.min(read(lines.chine, z), 0.1) : read(lines.chine, z)
      this.rise[i] = z < -2 ? 0.0 : (read(lines.keel, z + 0.4) - read(lines.keel, z - 0.4)) / 0.8
    }
  }
  put(x: number, z: number, yaw: number, speed = 0, y = 0) {
    this.x = x; this.z = z; this.y = y; this.yaw = yaw; this.vx = Math.sin(yaw) * speed; this.vz = Math.cos(yaw) * speed; this.vy = this.wp = this.wy = this.wr = this.roll = this.air = this.slam = this.rudder = 0
    this.pitch = 0.035 * smooth(6, 20, speed); this.speed = speed; this.slip = 0; this.hold = 1; this.wet = 1; this.rpm = 0.1 + speed / 60; this.want = this.free = this.due = 0; return this
  }
  /** One real jump of so many seconds, for a film or a ramp: from the next wave that lifts the hull, bow first and stern last. Gives up after three seconds. */
  leap(seconds = 0.65) { this.want = clamp(seconds, 0, 1.2); this.due = this.clock + 3 }

  /** One step of BOAT_STEP. gas and brake 0 to 1, turn -1 to 1. seat: more or less trim of the drives, -1 to 1. */
  step(sea: SeaAt, gas: number, turn: number, brake = 0, seat = 0, dt = BOAT_STEP) {
    const T = this.tune, { at, keel, chine, half, rise, deep, entry, press, wide, level, out, long } = this, [cz, cy] = T.centre
    const sy = Math.sin(this.yaw), co = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch), sr = Math.sin(this.roll), cr = Math.cos(this.roll), u = this.vx * sy + this.vz * co, vs = this.vx * co - this.vz * sy, au = Math.abs(u), t = this.clock
    let lift = 0, pitch = 0, roll = 0, drag = 0, more = 0, moreP = 0, moreR = 0, wetted = 0, area = 0
    for (let i = 0; i < SLICES; i++) {
      const z = at[i]!, hy = chine[i]! - keel[i]!, tan = Math.max(0.3, hy / Math.max(half[i]!, 0.3)), grow = 1.5708 / tan
      for (let s = 0; s < 2; s++) {
        // Where this half meets the sea: a third out from the keel stands for the whole of it.
        const k = s * SLICES + i, side = (s ? -1 : 1) * half[i]! * 0.5, arm = z - cz, wx = this.x + co * side + sy * z * cp, wz = this.z - sy * side + co * z * cp
        let h: number, up: number; if (sea.both) { sea.both(wx, wz, t, out); h = out[0]!; up = out[1]! } else { h = sea(wx, wz, t); up = (sea(wx, wz, t + 0.02) - h) / 0.02 }
        level[k] = h
        const y = this.y + z * sp + side * sr + keel[i]! * cp * cr, d = h - y; deep[k] = d
        // Into the water: by going down, and by running onto it with a bottom that rises forward.
        const v = up - this.vy - arm * this.wp - side * this.wr + Math.max(u, 0) * (sp + rise[i]! * cp); entry[k] = v
        if (d <= 0) { press[k] = wide[k] = 0; continue }
        const c = Math.min(grow * d, half[i]!), over = clamp((grow * d) / half[i]! - 1, 0, 1), dm = Math.min(d, hy), body = d <= hy ? (d * d) / tan / 2 : (hy * hy) / tan / 2 + (d - hy) * half[i]!
        // Half a wedge each: water pushed aside while the edge is dry, drag across a plate once it is under.
        const dry = v > 0 ? 0.36 * Math.PI * RHO * c * grow * v * v * (1 - over) : 0, sunk = 0.5 * RHO * 1.05 * half[i]! * v * Math.abs(v) * (v > 0 ? 0.4 * clamp(d / hy) + 0.6 * over : 0.35 * clamp(d / hy)), f = Math.max(-0.4 * RHO * G * body, dry + sunk + RHO * 0.9 * half[i]! * clamp(d / hy) * v) + RHO * G * body
        const N = f * long * T.fill, m = 0.25 * Math.PI * RHO * c * c * long * T.fill, lever = side * (0.55 + 0.45 * clamp(c / half[i]!))
        press[k] = f * T.fill; wide[k] = c; lift += N; pitch += N * arm; roll += N * lever; more += m; moreP += m * arm * arm; moreR += m * side * side; drag += N * (sp + rise[i]! * 0.42) * clamp(au / 4)
        area += (Math.min(c, half[i]!) / Math.cos(Math.atan(tan))) * long; wetted += dm / hy
      }
    }
    this.wet = wetted / (SLICES * 2) / 0.72
    const W = T.mass * G, felt = lift, aft = (deep[SLICES - 1]! + deep[2 * SLICES - 1]!) / 2; if (lift > 2.1 * W && T.sit > 0) { const k = 1 - (T.sit * (1 - (2.1 + (lift / W - 2.1) * 0.3) / (lift / W))) * (1 - this.free); lift *= k; pitch *= k }
    // The jump: the wave throws the hull up, the bow a little more, as long as the stern still stands on it.
    if (this.want > 0) { const go = (this.want * G) / 2, on = this.free > 0; if (t > this.due || (on && this.air > 0.05)) this.want = 0; else if ((on || (this.vy > 0.12 && aft > 0.2)) && aft > 0) { this.free = 1; const a = clamp((go - this.vy) * 10, 0, 1.9 * G); lift += a * T.mass; pitch += (clamp(0.115 - this.pitch, -0.1, 0.1) * 60 - this.wp * 6) * T.spin[0] } }
    else if (this.free > 0 && this.air === 0) this.free = Math.max(0, this.free - dt * 3)
    const sit = T.sit * smooth(15, 26, au) * (1 - this.free); const flying = lift < 0.02 * W; this.air = flying ? this.air + dt : 0; this.hold = Math.max(clamp(this.wet * 3.2), this.hold - dt * 2.4); const hold = this.hold
    // Two propellers, 58 cm under the origin at the very stern. Out of the water they push nothing and the engines run up.
    const px = -6.8, py = this.y + px * sp - 0.58 * cp, hp = level[SLICES - 1]! * 0.5 + level[2 * SLICES - 1]! * 0.5; this.bite += (clamp((hp - py + 0.16) / 0.32) - this.bite) * (1 - Math.exp(-dt * 30))
    const push = Math.min(T.thrust, T.power / Math.max(au, 5)) * gas * this.bite * (this.rpm > 0.2 ? 1 : 0.7), spinTo = 0.1 + 0.9 * gas * (1 - this.bite * (1 - clamp(0.32 + (0.66 * au) / 50, 0, 0.98))); this.rpm += (spinTo - this.rpm) * (1 - Math.exp(-dt * (spinTo > this.rpm ? 2.2 + 9 * (1 - this.bite) : 4.5)))
    const slowly = 0.5 * RHO * 0.0021 * area * T.fill * 1.25 * u * au + 0.6 * T.air * u * au + brake * 5200 * clamp(au / 3) * hold * Math.sign(u) + 260 * u * this.wet, Ff = push - drag * Math.sign(u) - slowly
    // Turning. The hull takes hold of the water sideways only as far as it is in it, so it slides a little outward.
    this.rudder += (clamp(turn, -1, 1) - this.rudder) * (1 - Math.exp(-dt * 6)); const most = Math.min(T.yaw, (T.grip * G) / Math.max(au, 7)), want = -this.rudder * most * clamp(au / 5); this.wy += (want - this.wy) * (1 - Math.exp(-dt * (0.4 + 3.3 * hold)))
    const Fs = clamp(-vs * T.mass * 2.9 * hold, -1.5 * T.mass * G * hold, 1.5 * T.mass * G * hold), M = T.mass
    this.vx += ((sy * Ff + co * Fs) / M) * dt; this.vz += ((co * Ff - sy * Fs) / M) * dt
    const wing = T.wing * u * au * 0.6, ay = (lift - (1 + 0.6 * sit * hold) * M * G - this.vy * M * 9 * sit * hold - wing + push * (sp + T.trim)) / (M + more); this.vy += ay * dt; this.load = lift / (M * G); this.slam = Math.max(this.slam * Math.exp(-dt * 5), Math.max(0, (felt / (M * G)) * (1 - 0.2 * sit) - 1.6))
    // Pitch: hull, push below the centre of mass, the wing at the stern, air under the bottom, and the crew that works the tabs.
    const seated = T.trim + seat * 0.07, flat = smooth(16, 34, au), aloft = flying ? 1 : 0
    pitch += -this.wp * T.spin[0] * 6 * sit * hold + push * (cy + 0.58) * 0.8 + push * Math.sin(seated) * 5.0 + wing * 4.6 + 0.5 * 1.2 * u * au * 9 * clamp(this.pitch + 0.05, -0.1, 0.2) * 0.6 - (this.wp * T.spin[0]) * (0.35 + 1.5 * hold) - aloft * clamp(this.pitch - 0.11, 0, 0.2) * T.spin[0] * 9 + aloft * clamp(0.075 - this.pitch, 0, 0.12) * T.spin[0] * 7 * smooth(14, 28, au) - flat * hold * clamp(this.pitch - 0.075, 0, 0.1) * T.spin[0] * 14
    this.wp += (pitch / (T.spin[0] + moreP * 0.6)) * dt
    // Roll: the bottom itself rights it, and in a bend the drives lay it over to the inside.
    const lean = clamp((-this.wy * u) / G, -1.2, 1.2) * 0.34 * smooth(6, 16, au); this.wr += (roll / (T.spin[1] + moreR) + (lean - this.roll) * 7 * hold - this.wr * (0.4 + 2.4 * hold)) * dt
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt; this.yaw += this.wy * dt; this.pitch = clamp(this.pitch + this.wp * dt, -0.4, 0.5); this.roll = clamp(this.roll + this.wr * dt, -0.7, 0.7); this.clock += dt
    this.speed = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw); this.slip = this.vx * Math.cos(this.yaw) - this.vz * Math.sin(this.yaw)
  }
  /** Height of the water at the hull in the axes of the boat: at its middle, and the rise for every metre to the bow. For BoatState.line. */
  line(out: [number, number]) {
    // A straight line through the sea along the hull, seen from the boat.
    let n = 0, a = 0, b = 0, c = 0, d = 0; for (let i = 1; i < SLICES; i++) { const z = this.at[i]!, y = (this.level[i]! + this.level[i + SLICES]!) / 2 - this.y - z * Math.sin(this.pitch); n++; a += z; b += y; c += z * z; d += z * y } const k = (n * d - a * b) / (n * c - a * a); out[1] = k; out[0] = (b - k * a) / n; return out
  }
}

/** Drives along a list of places. For tests, films and computers: gives gas and turn. */
export function boatPilot(b: BoatMove, to: (ahead: number) => readonly [number, number], pace: number): [number, number] {
  const v = Math.hypot(b.vx, b.vz), p = to(12 + v * 1.1), o0 = Math.atan2(p[0] - b.x, p[1] - b.z) - (v > 4 ? Math.atan2(b.vx, b.vz) : b.yaw), o = Math.atan2(Math.sin(o0), Math.cos(o0)), l = Math.hypot(p[0] - b.x, p[1] - b.z), most = Math.min(b.tune.yaw, (b.tune.grip * G) / Math.max(v, 7)), want = (2 * Math.sin(o) * v) / l
  return [clamp((pace - v) * 0.35 + 0.5), clamp((-want - (want - b.wy) * 0.9) / most, -1, 1)]
}
