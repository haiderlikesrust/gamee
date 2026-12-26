import { clamp } from '@ploot/engine'

// One footballer as numbers: where he runs, how fast he can get going, stop and turn, and what he is doing with his body.
// Whoever steers him works all of this out and tells the others. How he looks comes from people.js.

export const ACTS = ['', 'pass', 'shot', 'chip', 'volley', 'header', 'touch', 'trap', 'tackle', 'slide', 'trip', 'knock', 'dive', 'catch', 'throw', 'roll', 'wide', 'fists', 'sky', 'knees', 'sad', 'plead', 'point']
const code = Object.fromEntries(ACTS.map((a, i) => [a, i]))
/** How long he can do nothing else, and what is left of his running meanwhile. */
const BINDS = { pass: [0.2, 0.8], shot: [0.42, 0.55], chip: [0.42, 0.55], volley: [0.45, 0.5], header: [0.5, 0.6], touch: [0, 1], trap: [0.12, 0.9], tackle: [0.42, 0.7], slide: [1.05, 0], trip: [1.45, 0], knock: [1.3, 0], dive: [1.25, 0], catch: [0.35, 0.5], throw: [0.75, 0.1], roll: [0.75, 0.1], knees: [2.2, 0] }
const FLAT = new Set(['slide', 'trip', 'knock', 'dive'])
const turned = (a) => Math.atan2(Math.sin(a), Math.cos(a))

export class Figure {
  constructor(side, i) {
    this.side = side; this.i = i; this.keeper = i === 0
    this.x = this.z = this.vx = this.vz = this.yaw = 0
    /** What he does, how often he has begun something (so that others see the same thing twice), seconds since, and a number that goes with it. */
    this.act = 0; this.count = 0; this.t = 9; this.b = 0
    this.lock = 0; this.ready = false; this.holding = false; this.sprints = false
    this.breath = 1; this.cool = 0; this.touched = -9
    /** Whether this screen knows where he stands. Not at first for somebody who comes into a match that is on. */
    this.known = false
    /** What he wants: a direction up to 1 long, and where he looks when he is slow. */
    this.run = { x: 0, z: 0, sprint: false, face: null }
    /** A kick on its way: at which second the boot meets the ball, and what happens then. */
    this.plan = null
    /** Something to do as soon as the ball is there. */
    this.want = null
    this.mind = {}
  }
  get doing() { return ACTS[this.act] }
  /** He lies on the ground, or is on the way there. */
  get down() { return this.lock > 0.12 && FLAT.has(ACTS[this.act]) }
  get speed() { return Math.hypot(this.vx, this.vz) }

  start(name, b = 0) { const [lock] = BINDS[name] ?? [0]; this.act = code[name]; this.count = (this.count + 1) & 7; this.t = 0; this.b = Math.round(b); this.lock = lock }
  put(x, z, yaw) { this.known = true; this.x = x; this.z = z; this.yaw = yaw; this.vx = this.vz = 0; this.lock = this.cool = 0; this.act = 0; this.t = 9; this.plan = this.want = null; this.holding = this.ready = false; this.run.x = this.run.z = 0; this.run.sprint = false; this.run.face = null }

  /** One step of a figure this screen steers. o: { run, sprint, tire, ball: {x, z}, has } */
  step(dt, arena, o) {
    const { run } = this, act = ACTS[this.act]
    this.t += dt; this.lock = Math.max(0, this.lock - dt); this.cool = Math.max(0, this.cool - dt)
    const bound = this.lock > 0 ? BINDS[act]?.[1] ?? 1 : 1
    let m = Math.hypot(run.x, run.z), dx = 0, dz = 0
    if (m > 0.05) { dx = run.x / m; dz = run.z / m; m = Math.min(1, m) } else m = 0
    this.sprints = run.sprint && m > 0.5 && this.breath > 0.02 && bound > 0.7
    this.breath = clamp(this.breath + (this.sprints ? -o.tire / 10 : m > 0.6 ? 1 / 9 : 1 / 5) * dt)
    if (this.lock > 0 && FLAT.has(act)) {
      // On the grass he only gets slower. A dive flies first.
      const k = act === 'dive' ? (this.t < 0.5 ? 0.3 : 7) : act === 'slide' ? (this.t < 0.4 ? 0.7 : 5) : 3.4; this.vx *= Math.exp(-k * dt); this.vz *= Math.exp(-k * dt)
    } else {
      const top = (this.sprints ? o.sprint : o.run) * (o.has ? 0.93 : 1) * bound * m, tx = dx * top, tz = dz * top, ax = tx - this.vx, az = tz - this.vz, l = Math.hypot(ax, az)
      // Legs push harder against the way he runs than along it.
      const v = this.speed, back = v > 0.5 ? -(ax * this.vx + az * this.vz) / (v * (l || 1)) : 0, most = (13 + 9 * clamp(back) + (v < 2.5 ? 6 : 0)) * dt
      if (l > most) { this.vx += (ax / l) * most; this.vz += (az / l) * most } else { this.vx = tx; this.vz = tz }
    }
    this.x += this.vx * dt; this.z += this.vz * dt
    if (arena.inside(this)) { const s = 1 - 5 * dt; this.vx *= s; this.vz *= s }
    if (this.lock > 0 && FLAT.has(act)) return
    const v = this.speed, face = run.face ?? (v > (o.has ? 0.7 : 3.4) ? Math.atan2(this.vx, this.vz) : Math.atan2(o.ball.x - this.x, o.ball.z - this.z)), a = turned(face - this.yaw)
    this.yaw = turned(this.yaw + clamp(a, -1, 1) * Math.min(Math.abs(a), 11 * dt) / Math.max(1e-3, Math.min(1, Math.abs(a))))
  }
  /**
   * Another screen says where he is. Nobody runs faster than legs can, whatever that screen says: every second gives him so many
   * metres, and a few are left over for words that come late. free: between two halves everybody is put back into his place.
   */
  told(x, z, now, free, by) {
    if (!this.known) { this.known = true; this.way = null; this.x = x; this.z = z }
    const w = this.way ??= { x, z, at: now, left: 3, by }; if (free || w.by !== by) { w.x = free ? x : this.x; w.z = free ? z : this.z; w.by = by }
    const dt = Math.max(0, now - w.at), dx = x - w.x, dz = z - w.z, l = Math.hypot(dx, dz); w.at = now; w.left = Math.min(Math.max(3, dt * 11), w.left + dt * 11)
    const k = l <= w.left ? 1 : w.left / l; w.left -= l * k; this.x = w.x += dx * k; this.z = w.z += dz * k
  }
  /** Between two messages of somebody else he goes on as he was. */
  guess(dt, arena) { this.t += dt; this.x += this.vx * dt; this.z += this.vz * dt; arena.inside(this) }

  /** The seven numbers that travel. */
  get packed() { return this.act | (this.count << 5) | (this.ready ? 256 : 0) | (this.holding ? 512 : 0) | (this.sprints ? 1024 : 0) }
  set packed(v) { const n = (v >> 5) & 7; if (n !== this.count || (v & 31) !== this.act) { this.act = v & 31; this.count = n; this.t = 0; this.lock = BINDS[ACTS[this.act]]?.[0] ?? 0 } this.ready = !!(v & 256); this.holding = !!(v & 512); this.sprints = !!(v & 1024) }
}

/** Two bodies never stand in each other, and whoever runs into somebody of the others is stopped by him. Each side moves only its own. */
export function apart(a, b, mineA, mineB) {
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), r = a.down || b.down ? 0.4 : 0.62
  if (l >= r || (!mineA && !mineB)) return 0
  const nx = l > 1e-4 ? dx / l : 1, nz = l > 1e-4 ? dz / l : 0, d = r - l, k = mineA && mineB ? 0.5 : 0.8
  if (mineA) { a.x -= nx * d * k; a.z -= nz * d * k }
  if (mineB) { b.x += nx * d * k; b.z += nz * d * k }
  if (a.down || b.down) return
  const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz, take = a.side === b.side ? 0.1 : 0.4; if (rel < 0.5) return
  if (mineA) { a.vx -= nx * rel * take; a.vz -= nz * rel * take }
  if (mineB) { b.vx += nx * rel * take; b.vz += nz * rel * take }
}
