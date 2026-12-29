// How a race plane moves. Nothing here knows the picture: runs in Node, the same everywhere, in steps of one length.
//
// Lift, drag, side force and thrust act on 700 kg; ailerons, elevator and rudder make moments that the air brakes again. A
// pilot of flesh sits between the player and the stick: he needs a moment for every movement, rolls first and pulls when the
// wings point where he wants to go. So nothing twitches, and the bend begins after the bank, as with real ones.
//
// World: x east, y up, z south, metres, seconds. Axes of the plane: x LEFT, y up, z forward. bank > 0 leans to the RIGHT,
// turn > 0 goes RIGHT. The place is the origin of the model, on the middle line at a quarter of the wing's chord.

export interface PlaneTune {
  mass: number; /** Wing, m2, and metres from tip to tip. */ wing: number; span: number
  /** Lift at angle 0, for each rad, and at most. */ cl0: number; cla: number; clmax: number
  /** Drag without lift, with it, and side force for each rad of slip. */ cd0: number; k: number; side: number
  /** Watts that reach the air, and newtons at most. */ power: number; thrust: number
  /** Fastest roll, rad/s, and the most g the pilot asks for, up and down. */ roll: number; gmax: number; gmin: number
}
export const PLANE: PlaneTune = { mass: 700, wing: 10, span: 7.8, cl0: 0.06, cla: 4.7, clmax: 1.42, cd0: 0.0215, k: 0.075, side: 0.95, power: 272e3, thrust: 5400, roll: 6.6, gmax: 10, gmin: -3.5 }
/** Steps a second. Two of them for one step of a game. */ export const PLANE_STEP = 1 / 120
/** Height of land or water under a place: the greater of both. */ export type Below = (x: number, z: number) => number

/** What the hands want. */
export interface Hands {
  gas: number
  /** easy: turn -1 to 1 is how hard it goes round, pull -1 to 1 how steeply it climbs; let go and it flies straight on. It never flies into the ground.
   *  full: turn is how fast it rolls, pull how many g; nobody helps.  aim: goes where `want` pushes it, for computers and films. */
  mode: 'easy' | 'full' | 'aim'
  turn: number; pull: number; /** Rudder, -1 to 1. */ yaw?: number
  /** Acceleration that is wanted, world, m/s2, gravity not counted. For aim. */ want?: readonly [number, number, number]
  /** Highest load the hands may ask for. */ most?: number
  /** Metres it keeps from the ground in easy and aim. Default 7. 0 turns the help off in aim. */ keep?: number
}

const G = 9.81, RHO = 1.225, V0 = 110, clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
/** Climbing push of the pull-out the help counts on, m/s2: five and a half g in the seat. */
const HELP = 44, /** Less of it where land rises ahead. */ HILL = 26
/** What the moments do at 110 m/s, rad/s2: flap at full, and back to the middle; then how fast the air stops a turn, 1/s. */
const ROLL = { flap: 86, damp: 11.5 }, PITCH = { flap: 19, back: 44, damp: 7.5 }, YAW = { flap: 6, back: 19, damp: 3.2 }
/** Gusts: metres of a wave east and south, seconds, share up, share sideways. */
const GUSTS = [[173, 91, 0, 0.5, 0.8], [-71, 118, 1.7, 0.62, 0.5], [57, 49, 4.1, 0.55, 0.45], [-33, 41, 2.6, 0.42, 0.3], [23, -29, 5.3, 0.3, 0.2], [-13, -17, 0.9, 0.17, 0.1]] as const

export class PlaneMove {
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0; /** Turn of the plane. */ qx = 0; qy = 0; qz = 0; qw = 1
  /** rad/s: rolls right, lifts the nose, turns the nose right. */ p = 0; q = 0; r = 0
  /** m/s through the air. */ speed = 0; /** Angle of the wing to the air, and slip to the right, rad. */ alpha = 0; slip = 0
  /** g along the plane's own up and to its left, and forward: what the pilot feels. */ load = 1; aside = 0; ahead = 0
  bank = 0; /** Nose above the horizon, rad. */ pitch = 0; yaw = 0; /** Way it really goes above the horizon, rad. */ climb = 0
  /** Aileron, elevator, rudder, -1 to 1, as in PlaneState. */ readonly flaps: [number, number, number] = [0, 0, 0]
  gas = 0; /** 0 to 1 of the red line, 2700 a minute. */ rpm = 0; /** What the engine gives, 0 to 1. */ work = 0
  /** Metres to the ground or the water. */ height = 1e3; /** Metres the wing tips stand above their place at 1 g. */ flex = 0
  /** 0 to 1: rough air, and the wing close to its end. */ shake = 0; /** 0 to 1: how much of the lift it has used up. */ edge = 0
  /** m/s with which it struck the ground, 0 if it did not. */ hit = 0
  clock = 0; /** Strength of the gusts. 0 is a wind tunnel. */ rough = 1
  /** Wind, m/s. */ windX = 0; windZ = 0
  private flexV = 0; private readonly stick = [0, 0, 0]; private readonly f = new Float64Array(9); private readonly gust = new Float64Array(3); private soon = -99

  constructor(readonly tune: PlaneTune = PLANE, readonly below: Below = () => 0) {}

  put(x: number, y: number, z: number, yaw: number, speed = 90, climb = 0, bank = 0) {
    this.x = x; this.y = y; this.z = z; this.speed = speed; const c = Math.cos(climb); this.vx = Math.sin(yaw) * c * speed; this.vz = Math.cos(yaw) * c * speed; this.vy = Math.sin(climb) * speed
    const a = this.angle(speed, Math.cos(bank)); this.turnTo(yaw, climb + a, bank); this.p = this.q = this.r = this.flexV = this.hit = 0; this.slip = 0; this.alpha = a; this.load = 1; this.stick.fill(0); this.flaps.fill(0); this.gas = this.work = speed > 20 ? 0.7 : 0; this.rpm = speed > 20 ? 0.93 : 0
    this.flex = 0; this.soon = -99; this.axes(); this.tell(); return this
  }
  turnTo(yaw: number, pitch: number, bank: number) {
    const a = yaw / 2, b = -pitch / 2, c = bank / 2, sy = Math.sin(a), cy = Math.cos(a), sx = Math.sin(b), cx = Math.cos(b), sz = Math.sin(c), cz = Math.cos(c)
    this.qx = cy * sx * cz + sy * cx * sz; this.qy = sy * cx * cz - cy * sx * sz; this.qz = cy * cx * sz - sy * sx * cz; this.qw = cy * cx * cz + sy * sx * sz; this.axes()
  }
  /** Left, up or forward of the plane in the world: 0, 1, 2. */
  axis(i: 0 | 1 | 2): [number, number, number] { const f = this.f; return [f[i * 3]!, f[i * 3 + 1]!, f[i * 3 + 2]!] }
  /** Angle the wing needs for a load at a speed. */
  private angle(v: number, n: number) { const t = this.tune, qs = 0.5 * RHO * Math.max(v, 20) ** 2 * t.wing; return clamp(((n * t.mass * G) / qs - t.cl0) / t.cla, -0.2, (t.clmax * 0.94 - t.cl0) / t.cla) }
  /** Left, up, forward in the world. */
  private axes() {
    const { qx: a, qy: b, qz: c, qw: d, f } = this
    f[0] = 1 - 2 * (b * b + c * c); f[1] = 2 * (a * b + c * d); f[2] = 2 * (a * c - b * d); f[3] = 2 * (a * b - c * d); f[4] = 1 - 2 * (a * a + c * c); f[5] = 2 * (b * c + a * d); f[6] = 2 * (a * c + b * d); f[7] = 2 * (b * c - a * d); f[8] = 1 - 2 * (a * a + b * b)
  }
  private tell() { const f = this.f; this.bank = Math.atan2(f[1]!, f[4]!); this.pitch = Math.asin(clamp(f[7]!, -1, 1)); if (Math.abs(f[7]!) < 0.985) this.yaw = Math.atan2(f[6]!, f[8]!); const v = Math.hypot(this.vx, this.vy, this.vz); this.climb = v > 1 ? Math.asin(clamp(this.vy / v, -1, 1)) : 0 }

  /** Rough air: strongest low down and beside a cliff. Up, to the left, and how much more of it the left wing gets. */
  private air() {
    const g = this.gust, h = this.height, f = this.f, side = 38, l = Math.max(this.below(this.x + f[0]! * side, this.z + f[2]! * side), this.below(this.x - f[0]! * side, this.z - f[2]! * side)), wall = smooth(-18, 14, l - this.y), power = this.rough * (0.30 + 0.75 * Math.exp(-h / 22) + 0.85 * wall)
    let up = 0, go = 0, roll = 0; const x = this.x - this.windX * this.clock, z = this.z - this.windZ * this.clock
    for (const [a, b, c, u, s] of GUSTS) { const t = (6.2832 * x) / a + (6.2832 * z) / b + c + this.y * 0.031 * (u * 7) + this.clock * 0.6 * s, n = Math.sin(t), m = Math.cos(t); up += u * n; go += s * Math.sin(t * 0.83 + 2.1); roll += u * m * 6.2832 * (f[0]! / a + f[2]! / b) }
    g[0] = up * power; g[1] = go * power * 0.8; g[2] = roll * power * 1.6; return power
  }

  /** One step of PLANE_STEP. */
  step(o: Hands, dt = PLANE_STEP) {
    const T = this.tune, f = this.f, M = T.mass; this.height = this.y - this.below(this.x, this.z); const power = this.air(), g = this.gust
    // Air that comes toward the plane, in its own axes.
    const ax = this.vx - this.windX - f[0]! * g[1]! - f[3]! * g[0]!, ay = this.vy - f[1]! * g[1]! - f[4]! * g[0]!, az = this.vz - this.windZ - f[2]! * g[1]! - f[5]! * g[0]!, V = Math.max(1, Math.hypot(ax, ay, az)), uL = ax * f[0]! + ay * f[1]! + az * f[2]!, uU = ax * f[3]! + ay * f[4]! + az * f[5]!, uF = ax * f[6]! + ay * f[7]! + az * f[8]!
    const al = (this.alpha = Math.atan2(-uU, Math.max(uF, 1))), be = (this.slip = Math.atan2(-uL, Math.max(uF, 1))), q = 0.5 * RHO * V * V, qs = q * T.wing, kv = V / V0, kq = kv * kv; this.speed = V

    // ---- What the pilot wants: a roll, a load, a slip.
    const most = Math.min(o.most ?? T.gmax, T.gmax), can = ((T.clmax * 0.9) * qs) / (M * G); let roll = 0, n = 1, yaw = 0
    if (o.mode === 'full') { const t = clamp(o.turn, -1, 1), p = clamp(o.pull, -1, 1); roll = T.roll * Math.min(1, 0.45 + 0.55 * kv) * (0.35 * t + 0.65 * t * Math.abs(t)); n = 1 + (p > 0 ? p * (most - 1) : p * (1 - T.gmin)); yaw = clamp(o.yaw ?? 0, -1, 1) * 0.15 }
    else {
      const go = Math.max(1, Math.hypot(this.vx, this.vz)), sx = -this.vz / go, sz = this.vx / go // to the right of the way
      let right: number, up: number, along = 0
      if (o.mode === 'aim' && o.want) { const [a, b, c] = o.want, vv = Math.max(1, Math.hypot(this.vx, this.vy, this.vz)); right = a * sx + c * sz; along = (a * this.vx + b * this.vy + c * this.vz) / vv; up = G + b - along * (this.vy / vv) }
      else { const strong = Math.min(most, can) * 0.86, t = clamp(o.turn, -1, 1), down = clamp(-o.pull), w = clamp(o.pull, -1, 1) * (o.pull > 0 ? 0.62 : 0.60), v = Math.max(V, 40); right = Math.sqrt(Math.max(0, strong * strong - 1)) * G * (0.30 * t + 0.70 * t * Math.abs(t)); up = G + clamp((w - this.climb) * v * 1.9, -7.4 - 6.4 * smooth(0.3, 1, down), 42) * (1 - 0.35 * Math.abs(t)) }
      const keep = o.keep ?? 7
      if (keep > 0) {
        // Looks ahead along the way it flies and along the bend. What a pull-out of HELP can still gain until then counts in its favour,
        // so the hands may dive as they like until the moment at which the plane must be pulled out, and not before.
        const wait = 0.42 + 0.29 * Math.abs(this.bank) + 0.05 * Math.max(0, this.p * Math.sign(this.bank)); let need = -99; const here = this.y - this.height; const side1 = Math.sign(right) * 14, bx = sx * right * 0.35, bz = sz * right * 0.35; for (let t = 0.3; t < 4.4; t += t < 2.4 ? 0.3 : 0.5) { const land = Math.max(this.below(this.x + this.vx * t + bx * t * t, this.z + this.vz * t + bz * t * t), this.below(this.x + this.vx * t + bx * 1.5 * t * t, this.z + this.vz * t + bz * 1.5 * t * t), this.below(this.x + this.vx * t, this.z + this.vz * t), t < 2 ? this.below(this.x + this.vx * t + sx * side1, this.z + this.vz * t + sz * side1) : -1e3); need = Math.max(need, (land + keep + Math.abs(right) * 0.035 - this.y - 0.5 * (HELP - HILL * smooth(2, 16, land - here)) * Math.max(0, t - wait) ** 2) / t) } this.soon = need
        const x = need - this.vy, sink = Math.max(0, -need), pull = x * 3 + clamp(1 + x / 5) * ((sink * HELP) / (sink + HELP * wait)); if (x > -5 && pull > up - G) { up = G + Math.min(pull, 62); const room = Math.sqrt(Math.max(0, Math.min(most, can) ** 2 * G * G - up * up)); right = clamp(right, -room, room) * clamp((this.height - 1) / keep) * (1 - 0.6 * smooth(4, 18, x)) }
      }
      let push = 9; if (up < 0.12 * G && Math.abs(right) < G) { push = up / G; up = 0.12 * G }
      // Where the wings have to point, and how far they still are from it.
      const want = Math.atan2(right, up), now = this.bank; let e = want - now; while (e > Math.PI) e -= 2 * Math.PI; while (e < -Math.PI) e += 2 * Math.PI
      const v1 = T.roll * Math.min(1, 0.5 + 0.5 * kv); roll = clamp(e * 4.6, -v1, v1); const full = Math.hypot(right, up) / G, c = Math.cos(e); n = c > 0 ? 0.55 * (1 - c) + full * c * c : 0.4; if (push < 9 && Math.abs(now) < 0.6) n = Math.min(n, push); n = clamp(n, T.gmin, most); yaw = clamp(o.yaw ?? 0, -1, 1) * 0.15
    }
    // ---- His hands: the stick goes there with the speed of an arm.
    const a0 = this.angle(V, 1), aw = this.angle(V, clamp(n, -can, can)), turn0 = (n * G) / V - (G * f[4]!) / V, S = this.stick
    // The feet take out slip. To slip to the right on purpose the nose is pushed to the left.
    const wantS = [(roll * ROLL.damp * kv + (roll - this.p) * 5) / (ROLL.flap * kq), (PITCH.back * kq * (aw - a0) + PITCH.damp * kv * turn0 + (aw - al) * 26 * kq + (turn0 - this.q) * 1.6) / (PITCH.flap * kq), yaw ? (-yaw * YAW.back) / YAW.flap : be * 1.2]
    for (let i = 0; i < 3; i++) { const d = clamp(wantS[i]!, -1, 1) - S[i]!, m = (i === 2 ? 5 : 9) * dt; S[i]! += clamp(d * (1 - Math.exp(-dt * (i === 2 ? 9 : 24))), -m, m); this.flaps[i] = S[i]! }

    // ---- Engine. The propeller keeps its revs by itself; more air and more gas only pull them up a little.
    this.gas += (clamp(o.gas) - this.gas) * (1 - Math.exp(-dt * 7)); const on = this.rpm > 0.12; this.work += ((on ? this.gas : 0) - this.work) * (1 - Math.exp(-dt * 4)); const rev = on ? clamp(0.30 + 0.60 * smooth(0, 0.5, this.gas) + 0.05 * this.gas + 0.55 * smooth(15, 75, V) * (1 - smooth(0, 0.5, this.gas)) + 0.0006 * (V - V0), 0.3, 1.03) : 0; if (on) this.rpm += (rev - this.rpm) * (1 - Math.exp(-dt * 3.2))
    const thrust = this.work * Math.min(T.thrust, T.power / Math.max(V, 20)) - (1 - this.work) * 0.011 * qs * smooth(20, 60, V)

    // ---- The air on the wing. Over the ground its own wash cannot get away: more lift, less drag, like a cushion.
    const hb = clamp((this.height + 0.3) / T.span, 0.05, 4), cushion = 1 / (1 + 33 * hb ** 1.5), lin = T.cl0 + T.cla * al * (1 + 0.16 * cushion * 3), top = T.clmax, x = lin / top, late = smooth(0.30, 0.46, Math.abs(al)), cl = (Math.abs(x) < 0.75 ? lin : Math.sign(x) * top * (0.75 + 0.25 * Math.tanh((Math.abs(x) - 0.75) / 0.25))) * (1 - late) + late * 0.95 * Math.sin(2 * al)
    this.edge = clamp(Math.abs(cl) / top); const cd = T.cd0 + T.k * cl * cl * (1 - 2.4 * cushion * 0.33) + 0.55 * be * be + late * 0.9 * Math.sin(al) ** 2 + 0.004 * (Math.abs(S[0]!) + Math.abs(S[1]!) + Math.abs(S[2]!))
    const lift = clamp(qs * cl, -7 * M * G, 12.5 * M * G), drag = qs * cd, across = -qs * T.side * be
    // Lift stands across the air, not across the plane.
    const dx = ax / V, dy = ay / V, dz = az / V, ud = f[3]! * dx + f[4]! * dy + f[5]! * dz; let lx = f[3]! - dx * ud, ly = f[4]! - dy * ud, lz = f[5]! - dz * ud; const ll = 1 / Math.max(0.05, Math.hypot(lx, ly, lz)); lx *= ll; ly *= ll; lz *= ll
    const Fx = (f[6]! * thrust - dx * drag + lx * lift - f[0]! * across) / M, Fy = (f[7]! * thrust - dy * drag + ly * lift - f[1]! * across) / M, Fz = (f[8]! * thrust - dz * drag + lz * lift - f[2]! * across) / M
    this.load = (Fx * f[3]! + Fy * f[4]! + Fz * f[5]!) / G; this.aside = (Fx * f[0]! + Fy * f[1]! + Fz * f[2]!) / G; this.ahead = (Fx * f[6]! + Fy * f[7]! + Fz * f[8]!) / G
    this.vx += Fx * dt; this.vy += (Fy - G) * dt; this.vz += Fz * dt

    // ---- Turning. Near the end of the lift the ailerons get soft and the plane begins to rock.
    const buffet = smooth(0.90, 1.0, this.edge), rock = buffet * (Math.sin(this.clock * 47) + Math.sin(this.clock * 71 + 1)) * 5
    this.p += (ROLL.flap * kq * S[0]! * (1 - 0.6 * late) - ROLL.damp * kv * this.p + g[2]! * 12 * kv - be * 5 * kq + rock) * dt
    this.q += (PITCH.flap * kq * S[1]! - PITCH.back * kq * (al - a0) - PITCH.damp * kv * this.q + rock * 0.12 - cushion * 0.9 * kq) * dt
    this.r += (YAW.flap * kq * S[2]! + YAW.back * kq * be - YAW.damp * kv * this.r - 0.3 * S[0]! * kq) * dt
    const wx = -this.q, wy = -this.r, wz = this.p, Wx = f[0]! * wx + f[3]! * wy + f[6]! * wz, Wy = f[1]! * wx + f[4]! * wy + f[7]! * wz, Wz = f[2]! * wx + f[5]! * wy + f[8]! * wz, h = dt / 2, { qx: a, qy: b, qz: c, qw: d } = this
    this.qx = a + h * (Wx * d + Wy * c - Wz * b); this.qy = b + h * (Wy * d + Wz * a - Wx * c); this.qz = c + h * (Wz * d + Wx * b - Wy * a); this.qw = d - h * (Wx * a + Wy * b + Wz * c); const l = 1 / Math.hypot(this.qx, this.qy, this.qz, this.qw); this.qx *= l; this.qy *= l; this.qz *= l; this.qw *= l
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt; this.clock += dt; this.axes(); this.tell()

    // Wings of carbon: they give nine centimetres at ten g, and swing for a moment.
    this.flexV += ((this.load - 1) * 0.0098 - this.flex) * 1500 * dt; this.flexV *= Math.exp(-dt * 16); this.flex += this.flexV * dt
    this.shake = clamp(Math.max(this.shake * Math.exp(-dt * 6), clamp(power - 0.35) * 0.55 * smooth(50, 110, V), buffet, Math.abs(g[0]!) * 0.22))
    // Touching the ground.
    this.hit = 0; const low = this.below(this.x, this.z) + 0.55 + Math.abs(f[1]!) * 3.2; if (this.y < low) { this.hit = Math.max(0.1, -this.vy); this.y = low; if (this.vy < 0) this.vy *= -0.25; this.vx *= 0.985; this.vz *= 0.985 }
  }
  /** Starts the engine: t seconds after the button. It turns over by hand of the starter, fires unevenly, and runs up to idle. */
  start(t: number) { if (t < 0) { this.rpm = 0; return } if (t < 1.1) { this.rpm = 0.035 * smooth(0, 0.35, t) * (1 + 0.25 * Math.sin(t * 26)); return } const s = t - 1.1; if (s < 2.2) this.rpm = 0.05 + 0.27 * smooth(0, 0.8, s) + 0.06 * Math.exp(-s * 2) * Math.sin(s * 19) }
}

// ---- Pilots for computers, tests and films -----------------------------------

/** Follows a line. to(s) gives the place so many seconds ahead. Gives hands. pace in m/s. */
export function follow(m: PlaneMove, to: (ahead: number) => readonly [number, number, number], pace: number, o: { look?: number; most?: number; keep?: number } = {}): Hands {
  const look = o.look ?? 1.15, v = Math.max(30, Math.hypot(m.vx, m.vy, m.vz)), p = to(look), dx = p[0] - m.x, dy = p[1] - m.y, dz = p[2] - m.z, t = Math.max(0.35, Math.min(look, Math.hypot(dx, dy, dz) / v))
  // The push that brings it there on an arc: 2 (d - v t) / t2, only the part across the way.
  let ax = (2 * (dx - m.vx * t)) / (t * t), ay = (2 * (dy - m.vy * t)) / (t * t), az = (2 * (dz - m.vz * t)) / (t * t); const k = (ax * m.vx + ay * m.vy + az * m.vz) / (v * v); ax -= m.vx * k; ay -= m.vy * k; az -= m.vz * k
  const most = (o.most ?? 9.5) * G, l = Math.hypot(ax, ay, az); if (l > most) { ax *= most / l; ay *= most / l; az *= most / l }
  return { mode: 'aim', gas: clamp(0.62 + (pace - m.speed) * 0.09), turn: 0, pull: 0, want: [ax, ay, az], most: o.most, keep: o.keep }
}
/** Tricks: hands at t seconds after the beginning, null when it is over. way 1 to the right, -1 to the left. */
export const TRICKS = {
  /** Around a line beside its way, always with weight in the seat. */
  barrel(m: PlaneMove, t: number, way = 1): Hands | null { const h: Hands = { mode: 'full', gas: 1, turn: 0, pull: 0 }; if (t < 0.55) return { ...h, pull: 0.30 * smooth(0, 0.2, t) }; if (t < 3.6 && !(t > 1.8 && Math.abs(m.bank) < 0.22)) return { ...h, turn: 0.60 * way, pull: 0.02 + 0.10 * (1 - Math.cos(m.bank)) * 0.5 }; return null },
  /** On its side, carried by the body and the rudder alone. */
  knife(m: PlaneMove, t: number, way = 1, long = 3): Hands | null { if (t > long) return null; const e = way * 1.5 - m.bank; return { mode: 'full', gas: 1, turn: clamp(e * 1.4, -1, 1), pull: -0.215, yaw: way * clamp(0.72 + (0.02 - m.climb) * 5, 0, 1) } },
  /** Half a loop up and out on top the right way round. */
  up(m: PlaneMove, t: number): Hands | null { if (m.climb > 1.05 || t > 2.5) return null; return { mode: 'full', gas: 1, turn: 0, pull: 0.72 * smooth(0, 0.35, t) } },
} as const

/** What the sound needs, worked out for one pair of ears. */
export interface PlaneVoice { /** Turns a second of the propeller, and beats of its four blades. */ turns: number; blades: number; rpm: number; /** 0 to 1. */ load: number; speed: number; g: number; /** Rushing of the air, 0 to 1. */ wind: number; shake: number; distance: number; /** Factor on every pitch. */ doppler: number; /** 0 seen from ahead or behind, 1 from the side, where a propeller is loudest. */ beside: number; /** Seconds the sound is under way. */ late: number }
export const voice = (): PlaneVoice => ({ turns: 0, blades: 0, rpm: 0, load: 0, speed: 0, g: 1, wind: 0, shake: 0, distance: 0, doppler: 1, beside: 0, late: 0 })
export function planeVoice(m: PlaneMove, ear: { x: number; y: number; z: number }, earV: { x: number; y: number; z: number }, o: PlaneVoice): PlaneVoice {
  const dx = ear.x - m.x, dy = ear.y - m.y, dz = ear.z - m.z, d = Math.max(0.5, Math.hypot(dx, dy, dz)), C = 340, to = (m.vx * dx + m.vy * dy + m.vz * dz) / d, away = (earV.x * dx + earV.y * dy + earV.z * dz) / d, f = m.axis(2)
  o.turns = m.rpm * 45; o.blades = o.turns * 4; o.rpm = m.rpm; o.load = m.work; o.speed = m.speed; o.g = m.load; o.wind = clamp((m.speed / 130) ** 2 * (0.75 + 0.25 * Math.min(2, Math.abs(m.load) / 5))); o.shake = m.shake; o.distance = d; o.doppler = clamp((C - away) / (C - to), 0.5, 2); o.late = d / C; const c = (f[0] * dx + f[1] * dy + f[2] * dz) / d; o.beside = Math.sqrt(Math.max(0, 1 - c * c)); return o
}
