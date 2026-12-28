import { clamp } from '@ploot/engine'
import { Craft } from './craft.js'
import { keep } from './drivers.js'
import { against, G, lockAt } from './tune.js'

// How a car drives: one body on four springs, four tyres that can give so much and no more, two steps of 1/120 s.
// Wheels: front left, front right, rear left, rear right. Runs the same everywhere: nothing here knows the picture.

const GRAVEL = 2, wheel = () => ({ i: -1, s: 0, side: 0, y: 0, yaw: 0, bend: 0, nx: 0, ny: 1, nz: 0, ground: 0, grip: 1, x: 0, z: 0 })
/** Corners that touch the ground when the wheels do not. */
const CORNERS = [[1, -1, 1], [-1, -1, 1], [1, -1, -1], [-1, -1, -1], [0.62, 1, 0.12], [-0.62, 1, 0.12], [0.62, 1, -0.4], [-0.62, 1, -0.4]]

/** early: seconds it looks ahead for the brakes, pace: share of the speed that a bend can take, see: seconds it looks ahead for the edge, follow: share of the bend it takes by itself, catch: the same when it is about to leave the road. */
const AID = { early: 0.2, pace: 0.97, see: 0.75, follow: 0.12, catch: 0.6 }
/** A key is on or off, a hand is not. first: share of the wheel that a tap turns at once, time: seconds until a held key has all of it, bend: metres/s^2 a bend needs to give it at once. idle: seconds without steering after which the help lets go of the wheel. */
const KEY = { first: 0.3, time: 0.45, bend: 8.5, idle: 2 }

export class Car extends Craft {
  init() {
    /** What lies under each wheel. */ this.wheels = [wheel(), wheel(), wheel(), wheel()]
    /** Metres each wheel stands above its place at rest, newtons on it, metres a second of the ground and of the tread. */
    this.travel = new Float64Array(4); this.loads = new Float64Array(4); this.ground = new Float64Array(4); this.treads = new Float64Array(4); this.turned = new Float64Array(4); this.pull = new Float64Array(4)
    /** How much of its grip each tyre is asked for: 1 is the limit, above it smokes and screams. */ this.skid = new Float64Array(4)
    this.pause = 0; this.rest = 0; this.hits = 0; /** (up) at every change of gear. */ this.onShift = null
    /** What the help is doing, 0 to 1: brakes and steering. */ this.saves = 0; this.holds = 0; this.saving = false; /** Seconds a side has been held, which one, and seconds since somebody last steered. */ this.long = 0; this.hand = 0; this.idle = 0
    /** For the eye, 0 to 1 for each tyre: smoke comes after a while over the limit, not from every touch of a key. */ this.smoke = new Float64Array(4); this.heat = new Float64Array(4); /** The engine turns freely until the road is as fast. */ this.slips = false; this.lane = { load: 6000, full: 0 }
  }
  fresh(speed) {
    const t = this.tune
    for (let i = 0; i < 4; i++) { this.wheels[i].i = this.spot.i; this.treads[i] = this.ground[i] = speed; this.loads[i] = t.stand[i >> 1]; this.travel[i] = this.skid[i] = this.pull[i] = this.smoke[i] = this.heat[i] = 0 }
    this.long = this.hand = this.idle = 0; this.slips = speed < 3
    this.steer = clamp(t.long * this.spot.bend, -t.lock, t.lock); this.pause = this.rest = this.lent = 0; this.ahead = this.aside = 0
    while (this.gear < t.gears.length && speed > t.gears[this.gear - 1] * 0.9) this.gear++
  }

  /**
   * Help for people. It brakes when a bend comes that cannot be made any more from this speed, leaves the car a little of the
   * bend to follow by itself, and turns in when it is about to leave the asphalt. The handbrake says: let me.
   */
  aid(dt) {
    const { raw, guide: p, course: c, spot: o } = this, V = this.speed, n = c.count, h = c.step, at = (m) => Math.round((o.s + m) / h) % n; let [gas, brake, turn, hand] = raw
    let save = 0, hold = 0
    // On a straight a tap is a tap: the wheel comes round while the key is held, at once where the road bends that way or when the car slides.
    const push = Math.abs(turn) > 0.05 ? Math.sign(turn) : 0; if (push !== this.hand) { this.hand = push; this.long = 0 } else this.long += dt; this.idle = push ? 0 : this.idle + dt
    if (push && V > 9 && hand < 0.3) {
      const need = clamp((-push * V * V * c.bends[at(V * 0.25)] - 2) / KEY.bend), v = this.velocity, slip = Math.abs(v.x * this.forward.z - v.z * this.forward.x) / V
      turn *= 1 - (1 - KEY.first) * (1 - Math.max(clamp(this.long / KEY.time), need, clamp((slip - 0.1) * 10))) * clamp((V - 9) / 12)
    }
    if (V > 9 && hand < 0.3 && this.forward.x * Math.sin(o.yaw) + this.forward.z * Math.cos(o.yaw) > 0.5) {
      // Whoever drives the good line may be as fast as the good line is.
      const i = at(V * AID.early), late = clamp((Math.abs(o.side + (this.velocity.x * Math.cos(o.yaw) - this.velocity.z * Math.sin(o.yaw)) * 0.4 - c.line[at(V * 0.4)]) - 0.9) / 2.2), most = (p.fast[i] + (Math.min(p.fast[i], p.safe[i]) - p.fast[i]) * late) * AID.pace, over = V - most
      gas *= clamp(0.8 - over * 0.5); this.saving = over > (this.saving ? 0.2 : 1.1); save = this.saving ? clamp(over * 0.22) : 0; brake = Math.max(brake, save)
      const T = AID.see, half = c.half(o.s) - 1.25, v = this.velocity, aside = v.x * Math.cos(o.yaw) - v.z * Math.sin(o.yaw), bent = c.bends[at(V * 0.16)]
      // Where it will be in a moment if the wheel stays as it is.
      const soon = o.side + aside * T + 0.5 * (this.aside * G - V * V * bent) * T * T, near = clamp((Math.abs(soon) - half) / 1.6), way = Math.sign(soon)
      const own = clamp(keep(this, p, bent, clamp(o.side, -half, half), 0, 0, this.lane) / lockAt(this.tune, V), -1, 1)
      // Whoever does not steer at all is hardly steered for.
      hold = (AID.follow + (AID.catch - AID.follow) * near) * (1 - 0.6 * clamp(this.idle - KEY.idle))
      // A key that still pushes over the edge counts less and less.
      turn = clamp(turn * (turn * way < 0 ? 1 - 0.6 * near : 1) + own * hold, -1, 1)
    }
    this.saves += (save - this.saves) * 0.2; this.holds += (hold - this.holds) * 0.2
    this.throttle = clamp(gas); this.brake = clamp(brake); this.turn = turn
  }

  move(dt) {
    const p = this.position, { q, wheels, tune: t } = this, { x, y, z, w } = q
    // The ground once a step under each wheel. Between two steps it goes on as a plane.
    const lx = 1 - 2 * (y * y + z * z), lz = 2 * (x * z - w * y), fx = 2 * (x * z + w * y), fz = 1 - 2 * (x * x + y * y)
    for (let i = 0; i < 4; i++) { const o = wheels[i], a = i >> 1, sx = (i & 1 ? -1 : 1) * t.tracks[a], sz = t.axles[a]; o.x = p.x + lx * sx + fx * sz; o.z = p.z + lz * sx + fz * sz; this.course.at(o.x, o.z, o) }
    this.shift(dt)
    this.one(dt / 2); this.one(dt / 2)
    this.roll(dt)
    if (this.launch > 0) this.launch = Math.max(0, this.launch - dt)
  }

  /** Seven gears: the sound, and a short pause in the drive. Brake held while standing is reverse. */
  shift(dt) {
    const t = this.tune, v = this.speed, tops = t.gears, on = this.enabled
    this.pause = Math.max(0, this.pause - dt); this.rest = on && this.brake > 0.2 && this.throttle < 0.1 && v < 1 ? this.rest + dt : 0
    if (this.gear < 0) { if (this.throttle > 0.05 && v > -1 || (!this.brake && v > -0.3)) this.gear = 1; return }
    if (this.rest > 0.15 && v < 1) { this.gear = -1; return }
    if (this.pause > 0) return
    const most = tops[this.gear - 1], rev = Math.max(v, (this.treads[2] + this.treads[3]) * 0.5 * (this.launch > 0 ? 1 : 0)) / most
    if (rev > 0.985 && this.gear < tops.length && this.throttle > 0.1) { this.gear++; this.pause = t.gap; this.onShift?.(true) }
    else if (this.gear > 1 && v < tops[this.gear - 2] * (this.brake > 0.1 ? 0.84 : this.throttle > 0.9 ? 0.78 : 0.66)) { this.gear--; this.pause = 0.05; this.onShift?.(false) }
  }

  one(dt) {
    const t = this.tune, p = this.position, v = this.velocity, { q, w, wheels, travel, loads, skid } = this, { mass } = t, assist = t.dials.assist, on = this.enabled
    let { x: a, y: b, z: c, w: d } = q
    const Sx = 1 - 2 * (b * b + c * c), Sy = 2 * (a * b + d * c), Sz = 2 * (a * c - d * b), Ux = 2 * (a * b - d * c), Uy = 1 - 2 * (a * a + c * c), Uz = 2 * (b * c + d * a), Fx = 2 * (a * c + d * b), Fy = 2 * (b * c - d * a), Fz = 1 - 2 * (a * a + b * b)
    const vf = v.x * Fx + v.y * Fy + v.z * Fz, vs = v.x * Sx + v.y * Sy + v.z * Sz, sp = Math.abs(vf), all = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z), turning = w.x * Ux + w.y * Uy + w.z * Uz
    const beta = vf > 4 ? Math.atan2(vs, vf) : 0, hand = this.extra > 0.3, back = this.gear < 0

    // Steering. The lock follows the speed, so that a held key asks for what the tyres have. In a slide the wheels go against it by themselves,
    // and with the help they never turn past their best angle, nor farther into a slide that has begun.
    let want = against(beta, t) - this.turn * lockAt(t, sp)
    if (assist > 0 && vf > 6) { const way = Math.atan2(vs + turning * t.axles[0], vf), most = 0.95 * t.best + (1 - assist) * 0.5, less = most * (1 - (hand ? 0 : assist * 0.85) * clamp((Math.abs(beta) - 0.1) / 0.2)); want = clamp(want, way - (beta > 0 ? less : most), way + (beta < 0 ? less : most)) }
    want = clamp(want, -t.lock, t.lock)
    const quick = t.turning[0] + (t.turning[1] - t.turning[0]) * clamp((sp - 8) / 60), fast = want * this.steer < 0 || Math.abs(want) < Math.abs(this.steer) || Math.abs(beta) > 0.09 ? 2 : 1
    this.steer += clamp(want - this.steer, -quick * fast * dt, quick * fast * dt)

    // Engine and brakes.
    const hurt = 1 - 0.06 * (1 - this.body), gas = on ? this.throttle : 0
    let push = back ? -t.force * 0.8 * this.brake * clamp((vf + t.reverse) * 0.8) : gas > 0 ? Math.min(t.force, t.power / Math.max(sp, 8)) * gas * hurt * (this.pause > 0 ? 0.12 : 1) : 0
    if (!on) push = 0
    const stop = !on ? 1 : back ? gas : this.brake

    const air = t.drag * (1 - 0.25 * this.draft * t.dials.draft) * all, wing = 0.5 * vf * sp
    // Gravel and grass take the speed out of a fast car, a rail as long as it touches. Both in the middle of the car: nobody is turned by it.
    let soft = 0; for (let i = 0; i < 4; i++) if (wheels[i].ground >= GRAVEL && loads[i] > 0) soft += 0.25
    const dull = mass * (soft * t.deep * Math.min(1, sp / 6) * (0.35 + (sp / 45) * (sp / 45)) + (this.scrape > 0 ? t.rail * clamp((sp - 7) / 12) : 0)) / Math.max(all, 1)
    let fx = -(air + dull) * v.x, fy = -G * mass - air * v.y, fz = -(air + dull) * v.z, tx = 0, ty = 0, tz = 0, contact = 0, more = 0

    // How deep the springs are pushed in.
    for (let i = 0; i < 4; i++) {
      const o = wheels[i], e = i >> 1, sx = (i & 1 ? -1 : 1) * t.tracks[e], sz = t.axles[e], rx = Sx * sx + Fx * sz, ry = Sy * sx + Fy * sz, rz = Sz * sx + Fz * sz, un = Ux * o.nx + Uy * o.ny + Uz * o.nz
      const y = o.y - (o.nx * (p.x + rx - o.x) + o.nz * (p.z + rz - o.z)) / o.ny
      travel[i] = un > 0.3 ? t.high - ((p.y + ry - y) * o.ny) / un : -9
    }
    for (let i = 0; i < 4; i++) {
      const o = wheels[i], e = i >> 1, sx = (i & 1 ? -1 : 1) * t.tracks[e], sz = t.axles[e], rx = Sx * sx + Fx * sz, ry = Sy * sx + Fy * sz, rz = Sz * sx + Fz * sz, deep = travel[i], { nx, ny, nz } = o
      const vx = v.x + w.y * rz - w.z * ry, vy = v.y + w.z * rx - w.x * rz, vz = v.z + w.x * ry - w.y * rx, vn = vx * nx + vy * ny + vz * nz
      let N = deep > -t.droop ? t.spring[e] * (t.sag[e] + deep) - t.damp[e] * vn + t.bar[e] * (deep - Math.max(-t.droop, travel[i ^ 1])) : 0
      if (deep > t.stop) N += (deep - t.stop) * t.stopper
      if (N <= 0) { loads[i] = 0; skid[i] = 0; this.pull[i] = 0; continue }
      contact++; N += (1 - t.sink) * t.lift[e] * wing; loads[i] = N + (e ? -this.lent : this.lent)

      // Directions on the road: forward for this wheel, and its left.
      const st = e ? 0 : this.steer, cs = Math.cos(st), sn = Math.sin(st); let ax = Fx * cs + Sx * sn, ay = Fy * cs + Sy * sn, az = Fz * cs + Sz * sn, k = ax * nx + ay * ny + az * nz
      ax -= k * nx; ay -= k * ny; az -= k * nz; k = 1 / Math.sqrt(ax * ax + ay * ay + az * az); ax *= k; ay *= k; az *= k
      const bx = ny * az - nz * ay, by = nz * ax - nx * az, bz = nx * ay - ny * ax, vl = vx * ax + vy * ay + vz * az, vt = vx * bx + vy * by + vz * bz, angle = Math.atan2(vt, Math.max(Math.abs(vl), 3))
      const most = Math.max(0.2, t.mu[e] * o.grip * (1 - t.tired * (loads[i] / 3139 - 1))) * loads[i], locked = hand && e && on
      let side = -most * Math.sin(t.shape * Math.atan(t.stiff * angle)) * (locked ? 0.45 : 1)
      // Along: drive behind, brakes everywhere. Close to standing the brakes hold instead of pushing.
      const drive = e ? push / 2 : 0, slow = stop * t.brakes * (e ? 1 - t.front : t.front) * 0.5 + (locked ? t.hand : 0), lazy = N * t.roll * (o.ground >= GRAVEL ? t.loose : 1) + (e && !gas && !back ? t.coast * clamp(sp / 12) : 0)
      const asked = drive - clamp(vl * 2.5, -1, 1) * (slow + lazy), bite = e && this.launch > 0 ? t.cold : 1
      const room = Math.sqrt(Math.max(0, most * most - side * side * (drive > 0 ? t.mix : 0.92))), over = Math.abs(asked) / Math.max(1, room)
      const least = most * (drive ? 0.3 : 0.35), held = Math.max(least, room * (1 - 0.03 * assist)) * bite, long = clamp(asked, -held, held)
      if (over > 1 && assist < 1) side *= 1 - 0.4 * (1 - assist) * clamp(over - 1)
      const felt = asked * vl < 0 && !locked ? Math.min(over, 1 + 0.6 * (1 - assist)) : drive > 0 && !locked ? Math.min(over, 1 + (this.launch > 0 ? 1 : 1.5 * (1 - assist))) : over
      skid[i] = Math.sqrt((angle * angle) / (t.best * t.best) * clamp(Math.abs(vl) / 4 + Math.abs(vt) / 2) + (felt * felt) / (bite * bite)); this.ground[i] = vl; this.pull[i] = asked / Math.max(1, held)

      const gx = ax * long + bx * side + nx * N, gy = ay * long + by * side + ny * N, gz = az * long + bz * side + nz * N, h = t.high * t.arms * (drive * long > 0 ? t.squat : 1), g = t.high * t.arms, mx = rx - nx * g, my = ry - ny * g, mz = rz - nz * g, dive = (h - g) * long; more += dive
      fx += gx; fy += gy; fz += gz; tx += my * gz - mz * gy - Sx * dive; ty += mz * gx - mx * gz - Sy * dive; tz += mx * gy - my * gx - Sz * dive
    }
    // The wings push the body down, where the axles are.
    const down = wing * 2 * (t.lift[0] + t.lift[1]), nose = wing * 2 * (t.lift[0] * t.axles[0] + t.lift[1] * t.axles[1])
    fx -= Ux * down; fy -= Uy * down; fz -= Uz * down; tx += Sx * nose; ty += Sy * nose; tz += Sz * nose
    this.contact = contact; this.lent = more / t.long / 2 // the extra squat is for the eye: the tyres get their load as without it

    // Off its wheels: corners and roof.
    if (Uy < 0.75 || contact < 2) {
      const o = this.spot, [wide, up, front, rear] = t.box, fade = 1 / o.ny; this.hits = 0
      for (const [i, j, k] of CORNERS) {
        const sx = i * wide * 0.95, sy = j > 0 ? up : -t.high + 0.1, sz = k > 0 ? (k === 1 ? front - 0.3 : k * front) : k === -1 ? rear : k * -rear, rx = Sx * sx + Ux * sy + Fx * sz, ry = Sy * sx + Uy * sy + Fy * sz, rz = Sz * sx + Uz * sy + Fz * sz
        const y = o.y - (o.nx * (p.x + rx - this.prev.x) + o.nz * (p.z + rz - this.prev.z)) * fade, deep = (y - p.y - ry) * o.ny; if (deep <= 0) continue
        const vx = v.x + w.y * rz - w.z * ry, vy = v.y + w.z * rx - w.x * rz, vz = v.z + w.x * ry - w.y * rx, vn = vx * o.nx + vy * o.ny + vz * o.nz, N = Math.max(0, 7e4 * Math.min(deep, 0.5) - 5e3 * vn), ex = vx - o.nx * vn, ey = vy - o.ny * vn, ez = vz - o.nz * vn, e = Math.sqrt(ex * ex + ey * ey + ez * ez), m = -Math.min(0.55 * N, 9e3 * e) / Math.max(e, 0.01)
        const gx = o.nx * N + ex * m, gy = o.ny * N + ey * m, gz = o.nz * N + ez * m; fx += gx; fy += gy; fz += gz; tx += ry * gz - rz * gy; ty += rz * gx - rx * gz; tz += rx * gy - ry * gx; this.hits++
      }
    }

    v.x += (fx / mass) * dt; v.y += (fy / mass) * dt; v.z += (fz / mass) * dt
    let ws = w.x * Sx + w.y * Sy + w.z * Sz, wu = turning, wf = w.x * Fx + w.y * Fy + w.z * Fz
    ws += ((tx * Sx + ty * Sy + tz * Sz) / t.spin[0]) * dt; wu += ((tx * Ux + ty * Uy + tz * Uz) / t.spin[1]) * dt; wf += ((tx * Fx + ty * Fy + tz * Fz) / t.spin[2]) * dt
    // A car that turns faster than a driver can catch is held a little, and in a wide slide more, so that nobody spins round by a held key.
    if (contact) { const free = wu * beta > 0 && Math.abs(beta) > 0.12 ? 1 : 0, o = Math.abs(wu) - (assist > 0 && !hand && !free ? t.round + (Math.min(t.round, 0.12 + (1.2 * t.mu[0] * G) / Math.max(sp, 1) + 0.0012 * sp) - t.round) * assist : t.round); if (o > 0) wu -= Math.sign(wu) * o * (1 - Math.exp(-18 * dt)); if (Math.abs(beta) > 0.45 && wu * beta < 0) wu *= Math.exp(-8 * clamp((Math.abs(beta) - 0.45) * 8) * dt) }
    w.x = Sx * ws + Ux * wu + Fx * wf; w.y = Sy * ws + Uy * wu + Fy * wf; w.z = Sz * ws + Uz * wu + Fz * wf
    const ease = 1 - Math.exp(-14 * dt); this.ahead += ((fx * Fx + fy * Fy + fz * Fz) / mass / G + Fy - this.ahead) * ease; this.aside += ((fx * Sx + fy * Sy + fz * Sz) / mass / G + Sy - this.aside) * ease

    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt
    const h = dt / 2, qa = a + h * (w.x * d + w.y * c - w.z * b), qb = b + h * (w.y * d + w.z * a - w.x * c), qc = c + h * (w.z * d + w.x * b - w.y * a), qd = d - h * (w.x * a + w.y * b + w.z * c), l = 1 / Math.sqrt(qa * qa + qb * qb + qc * qc + qd * qd)
    q.x = qa * l; q.y = qb * l; q.z = qc * l; q.w = qd * l
  }

  /** What only the eye and the ear need: how fast the wheels turn, the revs, the dirt. */
  roll(dt) {
    const { treads, ground, pull, turned, tune: t } = this, R = t.radius, locked = this.extra > 0.3 && this.enabled
    for (let i = 0; i < 4; i++) {
      const v = ground[i], f = pull[i], air = this.loads[i] <= 0
      // A tyre that pulls runs a little ahead of the road, over its limit much more; braked it lags behind, and the handbrake holds it.
      let want = v
      if (air) want = i > 1 ? treads[i] + this.throttle * 40 * dt : treads[i] * (1 - this.brake * 6 * dt)
      else if (i > 1 && locked) want = 0
      else if (f > 0 && i > 1) want = v + Math.max(Math.abs(v), 4) * 0.03 * Math.min(1, f) + Math.min(8, 24 * Math.max(0, f - 0.98)) / (1 + sq(v / 14))
      else if (f < 0) want = v * (1 - 0.05 * Math.min(1, -f) - 0.05 * clamp((-f - 1) * 2))
      treads[i] += clamp(want - treads[i], -160 * dt, 110 * dt); turned[i] += (treads[i] / R) * dt
    }
    const v = this.gear < 0 ? Math.abs(treads[2] + treads[3]) * 0.5 / (t.reverse * 1.6) : (treads[2] + treads[3]) * 0.5 / t.gears[this.gear - 1], gas = this.gear < 0 ? this.brake : this.throttle
    // Away from the line the tyres slip and the engine stays where it pulls, until the road is as fast as it.
    if (this.gear !== 1 || gas < 0.3 || !this.enabled) this.slips = Math.abs(this.speed) < 2; const free = 0.12 + gas * (0.55 + 0.3 * clamp(v)); if (this.slips && v >= free) this.slips = false
    const rev = !this.enabled ? 0.12 + 0.66 * gas : this.slips && this.gear === 1 ? Math.max(v, free) : this.gear === 1 || this.gear < 0 ? Math.max(v, 0.12 + (this.launch > 0 ? 0.52 : 0.36) * gas * clamp(1 - v)) : v
    this.rpm += (clamp(rev, 0.12, 1) - this.rpm) * (1 - Math.exp(-(rev > this.rpm ? 16 : 11) * dt))
    // Over the limit for a quarter of a second, or a real slide: that smokes.
    const beta = Math.abs(this.speed) > 6 ? Math.abs(Math.atan2(this.velocity.x * this.forward.z - this.velocity.z * this.forward.x, Math.abs(this.speed))) : 0
    for (let i = 0; i < 4; i++) { const s = this.skid[i], hot = clamp(this.heat[i] + (s > 1.2 ? Math.min(1.6, s - 0.4) : -3) * dt * 2.4, 0, 1); this.heat[i] = hot; this.smoke[i] = s <= 1.12 ? 0 : clamp((s - 1.12) / 0.9) * Math.max(clamp((hot - 0.55) / 0.4), clamp((beta - 0.1) / 0.06)) }
    const g = this.wheels[0].ground, h = this.wheels[3].ground; this.dirt = clamp(this.dirt + (Math.abs(this.speed) > 5 ? (g >= GRAVEL || h >= GRAVEL ? 0.03 : 0.0004) : 0) * dt)
  }

  tell(o) { for (let i = 0; i < 4; i++) { o.travel[i] = this.travel[i] < -this.tune.droop ? -this.tune.droop : this.travel[i]; o.spin[i] = this.turned[i] } }
}
const sq = (v) => v * v
Craft.KINDS.car = Car
