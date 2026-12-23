import * as THREE from 'three'
import { drawBall, KINDS, type BallLook } from './balls-look'
import { angleDelta, approach, clamp, noise3, shade, toColor, toVec, type ColorLike, type Vec3 } from './math'
import { Copies, type Copy } from './path'
import type { Collider, Layer, Physics } from './physics'
import type { Point, Pointer } from './pointer'
import { Sculpt } from './sculpt'
import type { Ctx } from './types'

// Balls that roll, spin and bounce: football, golf, bowling, pinball, marbles.
// The solver works in small parts of an update, so nothing moves more than half
// its radius between two checks and no wall is skipped. Friction acts at the
// point of contact and drives the spin, as with real balls. A ball never leaves a
// still surface with more energy than it brought.

/** How a surface treats balls. */
export interface SurfaceFeel {
  /** Friction. Low slides, high rolls at once. */
  grip: number
  /** Slows a rolling ball, metres per second lost each second. */
  roll: number
  /** Multiplies the bounce of the ball. */
  bounce: number
  /** Throws the ball away with at least this speed. For bumpers. */
  kick?: number
}
const FEELS: Record<string, SurfaceFeel> = {
  floor: { grip: 0.5, roll: 0.7, bounce: 1 }, grass: { grip: 0.6, roll: 1.6, bounce: 0.85 }, green: { grip: 0.6, roll: 0.9, bounce: 0.7 }, rough: { grip: 0.9, roll: 5, bounce: 0.45 }, sand: { grip: 1, roll: 12, bounce: 0.12 },
  ice: { grip: 0.03, roll: 0.08, bounce: 0.9 }, wood: { grip: 0.22, roll: 0.25, bounce: 1 }, rubber: { grip: 0.8, roll: 0.6, bounce: 1.35 }, net: { grip: 1, roll: 4, bounce: 0.08 }, bumper: { grip: 0.2, roll: 0, bounce: 1, kick: 7 }, cup: { grip: 0.7, roll: 2, bounce: 0.35 },
}

/** Somebody or something the balls bounce off that is not a collider: players, mobs, cars. */
export interface BallBody { position: Point; velocity: Point; radius: number; height: number; /** Half length along yaw, for cars. */ half?: number; yaw?: number; ref?: any }

let ids = 0
export class Ball {
  readonly id = ++ids
  /** Middle of the ball. Use place() to change it. */
  readonly position = new THREE.Vector3()
  readonly velocity = new THREE.Vector3()
  /** Turning speed in radians per second around each axis. */
  readonly spin = new THREE.Vector3()
  readonly turn = new THREE.Quaternion()
  mass = 1
  /** Share of the speed kept in a bounce, 0 to 0.95. */
  bounce = 0.6
  grip = 1; roll = 1
  /** Air resistance per second. */
  drag = 0.05
  /** Multiplies gravity. */
  weight = 1
  /** Bends the flight, radians per second. Plus is to the left. Fades by itself. */
  curl = 0
  /** false: it is not simulated, for example while somebody holds it. */
  enabled = true
  /** Lies still. */
  resting = false
  /** Seconds since it touched something below it. */
  air = 9
  /** Name of the surface it touched last. */
  surface = 'floor'
  /** In a hole. */
  sunk = false
  /** Last player, mob or vehicle that touched or kicked it. */
  lastTouch: any = null
  /** Called when it hits something hard enough to notice: a collider, another ball or a body. */
  onHit: ((other: any, speed: number) => void) | null = null
  data: any = {}
  /** Drawn copy. Follow it, outline it or give it to ctx.pointer. */
  object!: Copy
  still = 0; hitSpeed = 0; hitWho: any = null; readonly last = new THREE.Vector3(); /** Where it last lay still. */ readonly spot = new THREE.Vector3(); pin: Pin | null = null; readonly home = new THREE.Vector3(); keep = false; quiet = 0; look = 'plain'; removed = false
  constructor(readonly radius: number, private world: BallWorld | null = null) {}
  get speed() { return this.velocity.length() }
  get grounded() { return this.air < 0.06 }
  wake() { this.resting = false; this.still = 0; return this }
  /** Puts it somewhere and stops it. */
  place(at: Vec3 | Point) { toVec(at as Vec3, this.position); this.last.copy(this.position); this.spot.copy(this.position); this.curl = 0; this.sunk = false; this.air = 9; return this.stop() }
  stop() { this.velocity.set(0, 0, 0); this.spin.set(0, 0, 0); return this.wake() }
  /**
   * Sends it off. to is a point to aim at or a direction as yaw. lift is the angle
   * upward in radians. curl bends the flight, plus is to the left.
   */
  kick(to: Point | number, speed: number, o: { lift?: number; curl?: number; by?: any } = {}) {
    const yaw = typeof to === 'number' ? to : Math.atan2(to.x - this.position.x, to.z - this.position.z), up = o.lift ?? 0.12, flat = Math.cos(up) * speed, sx = Math.sin(yaw), sz = Math.cos(yaw)
    this.velocity.set(sx * flat, Math.sin(up) * speed, sz * flat)
    this.curl = o.curl ?? 0
    // It starts with half the spin of a rolling ball, so it does not slide for long.
    const w = (flat / this.radius) * 0.5
    this.spin.set(sz * w, this.curl * 6, -sx * w)
    if (o.by !== undefined) this.lastTouch = o.by
    return this.wake()
  }
  /** Throws it in an arc that comes down at a point. high is the top of the arc above the start. */
  lob(to: Point, high?: number, o: { by?: any } = {}) {
    const p = this.position, g = (this.world?.physics.gravity ?? 22) * this.weight, dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz), rise = to.y + this.radius - p.y, top = Math.max(high ?? Math.max(1, d * 0.22), rise + 0.3), vy = Math.sqrt(2 * g * top), t = vy / g + Math.sqrt((2 * (top - rise)) / g), k = this.drag, v = k > 1e-3 ? k / (1 - Math.exp(-k * t)) : 1 / t
    this.velocity.set(dx * v, vy, dz * v); this.spin.set(-dz, 0, dx).multiplyScalar((v * 0.4) / this.radius); this.curl = 0
    if (o.by !== undefined) this.lastTouch = o.by
    return this.wake()
  }
  /** Keeps it at the feet of a runner while it is close. Call it every update. Returns false when the ball got away. */
  dribble(who: { position: Point; velocity: Point; radius: number; yaw: number }, o: { reach?: number; dt?: number } = {}): boolean {
    const p = this.position, w = who.position, dx = p.x - w.x, dz = p.z - w.z, dt = o.dt ?? 1 / 60
    if (Math.hypot(dx, dz) > (o.reach ?? 1.5) || p.y - w.y > this.radius + 0.6) return false
    const run = Math.hypot(who.velocity.x, who.velocity.z), ahead = who.radius + this.radius + 0.12 + run * 0.045, tx = w.x + Math.sin(who.yaw) * ahead - p.x, tz = w.z + Math.cos(who.yaw) * ahead - p.z
    const k = 1 - Math.exp(-14 * dt), v = this.velocity
    v.x += (who.velocity.x + tx * 9 - v.x) * k; v.z += (who.velocity.z + tz * 9 - v.z) * k
    if (v.y > 0) v.y *= 1 - k
    this.spin.set(v.z / this.radius, 0, -v.x / this.radius); this.curl = 0; this.lastTouch = who
    if (run > 0.1 || Math.hypot(tx, tz) > 0.08) this.wake()
    return true
  }
  /** Part of the body that can play it now: 'foot', 'chest', 'head' or null when it is out of reach. */
  reach(who: { position: Point; radius: number; height: number }, far = 0.8): 'foot' | 'chest' | 'head' | null {
    const d = Math.hypot(this.position.x - who.position.x, this.position.z - who.position.z) - who.radius - this.radius, y = (this.position.y - who.position.y) / who.height
    return d > far || y > 1.35 || y < -0.3 ? null : y < 0.45 ? 'foot' : y < 0.8 ? 'chest' : 'head'
  }
  remove() { this.world?.drop(this) }
}

interface Pose { x: number; y: number; z: number; t: number; fx: number; fy: number; fz: number; ft: number; vx: number; vy: number; vz: number; vt: number; seen: number; moving: number }
export interface Pit { x: number; y: number; z: number; radius: number; depth: number; onSink: ((ball: Ball) => void) | null }
/** Area that notices balls. line: only when the whole ball crosses from +Z to -Z. */
export interface Gate { x: number; y: number; z: number; sin: number; cos: number; w: number; h: number; d: number; line: boolean; on: boolean; inside: Set<Ball>; enter: (ball: Ball) => void }

const NEAR: readonly Layer[] = ['world', 'prop']
const A = new THREE.Vector3(), N = new THREE.Vector3(), S = new THREE.Vector3(), R = new THREE.Vector3(), T = new THREE.Vector3(), U = new THREE.Vector3(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0)

/** The solver. It needs only the collision world, so it can be tested by itself. */
export class BallWorld {
  readonly list: Ball[] = []
  readonly pits: Pit[] = []
  readonly gates: Gate[] = []
  readonly bodies: BallBody[] = []
  readonly pins: Pin[] = []
  /** Steady pull on all balls, metres per second squared. For a tilted pinball or marble table. */
  readonly tilt = new THREE.Vector3()
  /** Feel by name. A collider with that tag gets it. Add your own. */
  readonly surfaces: Record<string, SurfaceFeel> = { ...FEELS }
  /** Surface of colliders without a known tag: a name, or a function of x and z for fields with several. */
  ground: string | ((x: number, z: number) => string) = 'floor'
  private poses = new Map<Collider, Pose>(); private movers: Collider[] = []; private tick = 0; private fastest = 0; private depth = 0; private who: Collider | null = null; private pit: Pit | null = null; private events: (() => void)[] = []; private tiltWas = new THREE.Vector3()
  constructor(readonly physics: Physics) {}

  drop(b: Ball) { const i = this.list.indexOf(b); if (i >= 0) this.list.splice(i, 1); b.removed = true; for (const g of this.gates) g.inside.delete(b) }
  /** Ball closest to a point, or null. */
  closest(p: Point, within = Infinity): Ball | null { let best: Ball | null = null, d = within; for (const b of this.list) { if (b.pin || !b.enabled) continue; const k = Math.hypot(b.position.x - p.x, b.position.y - p.y, b.position.z - p.z); if (k < d) { d = k; best = b } } return best }
  /** True when every ball and pin lies still. */
  get still() { for (const b of this.list) if (b.enabled && !b.resting) return false; return true }

  /** Moves everything. Colliders that were moved since the last call push the balls. */
  step(dt: number) {
    this.track(dt)
    if (!this.tilt.equals(this.tiltWas)) { this.tiltWas.copy(this.tilt); for (const b of this.list) if (!b.pin) b.wake() }
    let parts = 2, awake = false
    for (const b of this.list) {
      if (b.resting && b.enabled) for (const o of this.bodies) if (this.overlaps(b, o)) { b.wake(); break }
      if (!b.enabled || b.resting) continue
      awake = true; b.last.copy(b.position)
      parts = Math.max(parts, Math.ceil(((b.velocity.length() + this.fastest) * dt) / (b.radius * 0.45)))
    }
    if (awake) {
      parts = Math.min(64, parts)
      const h = dt / parts
      for (let i = 0; i < parts; i++) {
        // Moving colliders take the same small parts, so a fast flipper meets the ball.
        for (const c of this.movers) { const q = this.poses.get(c)!, k = (i + 1) / parts; if (k === 1) c.move(q.x, q.y, q.z, q.t); else c.move(q.fx + (q.x - q.fx) * k, q.fy + (q.y - q.fy) * k, q.fz + (q.z - q.fz) * k, q.ft + angleDelta(q.ft, q.t) * k) }
        for (const b of this.list) if (b.enabled && !b.resting) this.advance(b, h, false)
        this.collide()
        for (const p of this.pins) if (!p.standing) p.hold()
        if (this.gates.length) for (const b of this.list) if (b.enabled && !b.resting) { this.notice(b); b.last.copy(b.position) }
      }
    }
    for (const b of this.list) {
      if (!b.enabled || b.resting) continue
      const w = b.spin.length()
      if (w > 1e-4) b.turn.premultiply(Q.setFromAxisAngle(T.copy(b.spin).divideScalar(w), Math.min(w, 45) * dt)).normalize()
      // Slow and on the ground for a moment: it stops for good.
      if (b.air < 0.05 && b.velocity.lengthSq() < 0.0025 && w * b.radius < 0.06 && !(b.pin && !b.pin.calm)) { if ((b.still += dt) > 0.25) { b.resting = true; b.velocity.set(0, 0, 0); b.spin.set(0, 0, 0); b.spot.copy(b.position) } } else b.still = 0
      // Fell off the world: back to where it last lay.
      if (b.position.y < b.spot.y - 25) { b.place(b.spot); if (b.object) b.object.fresh = true }
    }
    for (const e of this.events) e()
    this.events.length = 0
    for (let i = this.list.length - 1; i >= 0; i--) { const b = this.list[i]; if (b && b.hitSpeed > 0.8) { const w = b.hitWho, s = b.hitSpeed; b.hitSpeed = 0; this.struck(b, w, s) } else if (b) b.hitSpeed = 0 }
  }
  protected struck(b: Ball, other: any, speed: number) { b.onHit?.(other, speed) }

  /** Notes how colliders near the balls moved since the last step. */
  private track(dt: number) {
    const now = ++this.tick
    this.movers.length = 0; this.fastest = 0
    for (const b of this.list) {
      if (!b.enabled) continue
      // Resting balls look every few steps whether their floor is still there.
      if (b.resting && (now + b.id) % 12 === 0 && !b.pin?.standing) { b.position.y -= 0.012; const held = this.touch(b.position, b.radius); b.position.y += 0.012; if (!held) b.wake() }
      for (const c of this.physics.overlap(b.position, b.radius + b.velocity.length() * dt + 1.2, NEAR)) {
        if (!c.solid) continue
        let q = this.poses.get(c)
        const p = c.pos
        if (!q) { this.poses.set(c, { x: p.x, y: p.y, z: p.z, t: c.turn, fx: 0, fy: 0, fz: 0, ft: 0, vx: 0, vy: 0, vz: 0, vt: 0, seen: now, moving: 0 }); continue }
        if (q.seen !== now) {
          const known = q.seen === now - 1, dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z, da = angleDelta(q.t, c.turn), far = Math.hypot(dx, dy, dz)
          q.seen = now; q.fx = q.x; q.fy = q.y; q.fz = q.z; q.ft = q.t; q.x = p.x; q.y = p.y; q.z = p.z; q.t = c.turn
          // Longer jumps are teleports, not movement.
          if (known && (far > 1e-6 || Math.abs(da) > 1e-6) && far < 2.5) { q.moving = now; q.vx = dx / dt; q.vy = dy / dt; q.vz = dz / dt; q.vt = da / dt; this.movers.push(c); this.fastest = Math.max(this.fastest, (far + Math.abs(da) * Math.hypot(c.ex, c.ez)) / dt) }
        }
        if (q.moving === now && b.resting && !b.pin?.standing) b.wake()
      }
    }
    if (now % 240 === 0) for (const [c, q] of this.poses) if (q.seen < now - 60) this.poses.delete(c)
  }
  /** Speed of a surface at a point. */
  private surfaceSpeed(c: Collider | null, p: THREE.Vector3): boolean {
    if (!c) { S.set(0, 0, 0); return false }
    const q = this.poses.get(c)
    if (q && q.moving === this.tick) { S.set(q.vx + q.vt * (p.z - c.pos.z), q.vy, q.vz - q.vt * (p.x - c.pos.x)); return true }
    S.copy(c.velocity)
    return S.lengthSq() > 0
  }
  private feel(b: Ball): SurfaceFeel {
    let name = this.pit ? 'cup' : this.who?.tag ?? ''
    if (!this.surfaces[name]) name = typeof this.ground === 'string' ? this.ground : this.ground(b.position.x, b.position.z)
    if (N.y > 0.5) b.surface = name
    return this.surfaces[name] ?? FEELS.floor!
  }

  /** Deepest contact, with holes cut out of the ground. Fills N, depth, who and pit. */
  private touch(p: THREE.Vector3, r: number): boolean {
    this.pit = null
    for (const h of this.pits) {
      const dx = p.x - h.x, dz = p.z - h.z, d = Math.hypot(dx, dz)
      if (d >= h.radius || p.y > h.y + r * 1.05 || p.y < h.y - h.depth - r) continue
      this.pit = h; this.who = null
      const ux = d > 1e-6 ? dx / d : 1, uz = d > 1e-6 ? dz / d : 0
      if (p.y >= h.y) { N.set(dx - ux * h.radius, p.y - h.y, dz - uz * h.radius); const l = N.length() || 1e-6; N.divideScalar(l); this.depth = r - l }
      else {
        const wall = d + r - h.radius, floor = r - (p.y - (h.y - h.depth))
        if (wall > floor) { N.set(-ux, 0, -uz); this.depth = wall } else { N.set(0, 1, 0); this.depth = floor }
      }
      return this.depth > 0
    }
    if (!this.physics.sphereContact(p, r)) return false
    N.copy(this.physics.contactNormal); this.depth = this.physics.contactDepth; this.who = this.physics.contact
    return true
  }

  /** One small part of a step for one ball. */
  protected advance(b: Ball, h: number, alone: boolean) {
    const p = b.position, v = b.velocity, w = b.spin, r = b.radius
    A.copy(this.tilt); A.y -= this.physics.gravity * b.weight
    const had = v.lengthSq() / 2 + r * r * w.lengthSq() * 0.2 - A.dot(p), x = p.x, y = p.y, z = p.z
    p.addScaledVector(v, h).addScaledVector(A, (h * h) / 2); v.addScaledVector(A, h)
    if (b.drag > 0) v.multiplyScalar(Math.exp(-b.drag * h))
    if (b.curl !== 0) { const a = b.curl * h * (b.air > 0.05 ? 1 : 0.35), c = Math.cos(a), s = Math.sin(a), vx = v.x; v.x = vx * c + v.z * s; v.z = v.z * c - vx * s; b.curl *= Math.exp(-0.9 * h); if (Math.abs(b.curl) < 0.01) b.curl = 0 }
    // Only extreme speeds get here: look ahead with a ray instead of skipping a thin wall.
    R.set(p.x - x, p.y - y, p.z - z)
    const went = R.length()
    if (went > r * 0.95) { U.set(x, y, z); const hit = this.physics.raycast(U, R, went); if (hit && hit.collider.solid) p.copy(U).addScaledVector(R, Math.max(0, hit.distance - r * 0.5) / went) }
    b.air += h
    let fair = true
    if (!alone) for (const o of this.bodies) if (this.pushed(b, o)) fair = false
    for (let k = 0; k < 4; k++) { if (!this.touch(p, r)) break; if (!this.answer(b, h, k === 0)) fair = false }
    if (fair) {
      const now = v.lengthSq() / 2 + r * r * w.lengthSq() * 0.2 - A.dot(p)
      if (now > had) {
        const moving = v.lengthSq() / 2 + r * r * w.lengthSq() * 0.2, left = moving - (now - had), k = left > 0 ? Math.sqrt(left / moving) : 0
        v.multiplyScalar(k); w.multiplyScalar(k)
        // Jammed between two shapes: what speed cannot pay for, height does.
        if (left < 0) p.addScaledVector(A, -left / Math.max(1e-6, A.lengthSq()))
      }
    }
    if (this.pit && !b.sunk && p.y < this.pit.y - r * 0.25 && !alone) { const pit = this.pit; b.sunk = true; this.events.push(() => pit.onSink?.(b)) }
  }

  /** Bounce, friction and rolling at the contact in N. Returns false when the surface may add energy. */
  private answer(b: Ball, h: number, first: boolean): boolean {
    const p = b.position, v = b.velocity, w = b.spin, r = b.radius, f = this.feel(b)
    p.addScaledVector(N, this.depth)
    const moves = this.surfaceSpeed(this.who, T.copy(p).addScaledVector(N, -r))
    if (N.y > 0.35) b.air = 0
    R.subVectors(v, S)
    const into = -R.dot(N)
    if (into > 0) {
      const e = into > 0.4 + this.physics.gravity * h * 3 ? Math.min(0.95, b.bounce * f.bounce) : 0, push = (1 + e) * into
      v.addScaledVector(N, push)
      T.crossVectors(N, w).multiplyScalar(r).add(R); T.addScaledVector(N, -T.dot(N))
      // Real topspin climbs walls. In a game that only throws balls off the course.
      if (Math.abs(N.y) < 0.3) T.y *= 0.2
      const slip = T.length()
      if (slip > 1e-7) { const j = Math.min(f.grip * b.grip * push, (slip * 2) / 7) / slip; v.addScaledVector(T, -j); w.addScaledVector(U.crossVectors(N, T), (j * 2.5) / r) }
      if (into > b.hitSpeed) { b.hitSpeed = into; b.hitWho = this.who }
      if (f.kick && into > 0.15) { const out = v.dot(N); if (out < f.kick) v.addScaledVector(N, f.kick - out); return false }
      // A fast ball skips over the far edge of a hole, but not over the fence behind it.
      if (this.pit && v.y > 1.5) v.y = 1.5
    }
    if (first && N.y > 0.25) {
      R.subVectors(v, S); R.addScaledVector(N, -R.dot(N))
      const l = R.length(), k = l > 1e-9 ? Math.min(1, (f.roll * b.roll * h) / l) : 1
      v.addScaledVector(R, -k)
      const about = w.dot(N)
      w.addScaledVector(N, -about * (1 - Math.exp(-2.5 * h))).multiplyScalar(moves ? 1 : 1 - k)
    }
    return !moves
  }

  private overlaps(b: Ball, o: BallBody) {
    const p = b.position, c = o.position
    let x = c.x, z = c.z
    if (o.half) { const s = Math.sin(o.yaw ?? 0), k = Math.cos(o.yaw ?? 0), t = clamp((p.x - x) * s + (p.z - z) * k, -o.half, o.half); x += s * t; z += k * t }
    const y = clamp(p.y, c.y + Math.min(o.radius, o.height / 2), c.y + Math.max(o.height / 2, o.height - o.radius))
    N.set(p.x - x, p.y - y, p.z - z)
    const l = N.length(), d = b.radius + o.radius - l
    if (d <= 0) return false
    if (l > 1e-6) N.divideScalar(l); else N.copy(UP)
    this.depth = d
    return true
  }
  private pushed(b: Ball, o: BallBody): boolean {
    if (!this.overlaps(b, o)) return false
    // Somebody who stands on the ball pushes it aside, not into the floor.
    if (N.y < -0.2) { N.y = 0; if (N.lengthSq() < 1e-6) N.set(1, 0, 0); N.normalize() }
    b.position.addScaledVector(N, Math.min(this.depth, b.radius))
    R.set(b.velocity.x - o.velocity.x, b.velocity.y - o.velocity.y, b.velocity.z - o.velocity.z)
    const into = -R.dot(N)
    if (into > 0) { b.velocity.addScaledVector(N, into * (1 + b.bounce * 0.5)); if (into > b.hitSpeed) { b.hitSpeed = into; b.hitWho = o.ref ?? o } }
    b.lastTouch = o.ref ?? o
    return true
  }

  /** Balls against balls. */
  private collide() {
    const l = this.list
    for (let i = 0; i < l.length; i++) {
      const a = l[i]!
      if (!a.enabled) continue
      for (let j = i + 1; j < l.length; j++) {
        const b = l[j]!
        if (!b.enabled || (a.resting && b.resting) || (a.pin !== null && a.pin === b.pin)) continue
        const dx = b.position.x - a.position.x, s = a.radius + b.radius
        if (dx > s || dx < -s) continue
        const dy = b.position.y - a.position.y, dz = b.position.z - a.position.z, d2 = dx * dx + dy * dy + dz * dz
        if (d2 >= s * s || d2 < 1e-12) continue
        const d = Math.sqrt(d2), ma = 1 / a.mass, mb = 1 / b.mass, over = (s - d) / (ma + mb)
        N.set(dx / d, dy / d, dz / d)
        const into = (a.velocity.x - b.velocity.x) * N.x + (a.velocity.y - b.velocity.y) * N.y + (a.velocity.z - b.velocity.z) * N.z
        // A pin that is barely touched stays up.
        if ((a.pin?.standing || b.pin?.standing) && into < 0.25) continue
        a.position.addScaledVector(N, -over * ma); b.position.addScaledVector(N, over * mb)
        a.pin?.hit(); b.pin?.hit(); a.wake(); b.wake()
        if (into <= 0) continue
        const push = ((a.pin || b.pin ? 1.6 : 1.93) * into) / (ma + mb)
        a.velocity.addScaledVector(N, -push * ma); b.velocity.addScaledVector(N, push * mb)
        if (into > a.hitSpeed) { a.hitSpeed = into; a.hitWho = b }
        if (into > b.hitSpeed) { b.hitSpeed = into; b.hitWho = a }
      }
    }
  }

  private notice(b: Ball) {
    for (const g of this.gates) {
      if (!g.on) continue
      const p = b.position, q = b.last, dx = p.x - g.x, dz = p.z - g.z, x = dx * g.cos - dz * g.sin, z = dx * g.sin + dz * g.cos, y = p.y - g.y, inside = Math.abs(x) <= g.w / 2 && y >= -b.radius && y <= g.h
      if (g.line) {
        const was = (q.x - g.x) * g.sin + (q.z - g.z) * g.cos
        if (z > 0) g.inside.delete(b)
        else if (inside && z <= -b.radius && was > -b.radius && !g.inside.has(b)) { g.inside.add(b); this.events.push(() => g.enter(b)) }
      } else if (inside && Math.abs(z) <= g.d / 2) { if (!g.inside.has(b)) { g.inside.add(b); this.events.push(() => g.enter(b)) } } else g.inside.delete(b)
    }
  }

  private ghost = new Map<number, Ball>(); private spots: THREE.Vector3[] = []; private line: THREE.Vector3[] = []
  /** Where the ball would go with this velocity: one point for every 1/60 second, until it stops or meets another ball. The list is reused by the next call. */
  predict(ball: Ball, velocity: Point, seconds = 1.5): readonly THREE.Vector3[] {
    let g = this.ghost.get(ball.radius)
    if (!g) this.ghost.set(ball.radius, (g = new Ball(ball.radius)))
    g.position.copy(ball.position); g.velocity.set(velocity.x, velocity.y, velocity.z); g.bounce = ball.bounce; g.grip = ball.grip; g.roll = ball.roll; g.drag = ball.drag; g.weight = ball.weight; g.curl = ball.curl; g.air = ball.air; g.sunk = false
    const flat = Math.hypot(velocity.x, velocity.z) / ball.radius / 2 / (Math.hypot(velocity.x, velocity.z) || 1), out = this.line, max = Math.round(Math.min(8, seconds) * 60)
    g.spin.set(velocity.z * flat, 0, -velocity.x * flat); out.length = 0
    for (let i = 0; i < max; i++) {
      const spot = (this.spots[i] ??= new THREE.Vector3())
      out.push(spot.copy(g.position))
      const parts = clamp(Math.ceil(g.velocity.length() / 60 / (g.radius * 0.45)), 2, 24)
      for (let k = 0; k < parts; k++) this.advance(g, 1 / 60 / parts, true)
      if (g.velocity.lengthSq() < 0.01 && g.air < 0.05) break
      if (this.pit && g.position.y < this.pit.y) break
      for (const b of this.list) if (b !== ball && b.enabled && !b.pin && b.position.distanceToSquared(g.position) < (b.radius + g.radius) ** 2) return out
    }
    return out
  }
}

/** Two balls on a stick. It stands until something hits it. */
export class Pin {
  standing = true
  readonly low: Ball; readonly head: Ball
  readonly axis = new THREE.Vector3(0, 1, 0)
  object!: Copy
  /** Called once when it falls. */
  onDown: ((pin: Pin) => void) | null = null
  private told = false; private span: number
  constructor(private world: BallWorld, readonly at: THREE.Vector3, readonly height: number, readonly keep: boolean) {
    const make = (r: number, mass: number) => { const b = new Ball(r * height, world); b.mass = mass; b.bounce = 0.45; b.roll = 3; b.drag = 0.1; b.pin = this; b.keep = keep; world.list.push(b); return b }
    this.low = make(0.15, 0.95); this.head = make(0.085, 0.4); this.span = height * 0.72
    this.reset()
  }
  /** Lies down or left its spot. */
  get down() { return !this.standing && (this.axis.y < 0.8 || Math.hypot(this.low.position.x - this.at.x, this.low.position.z - this.at.z) > this.height * 0.4) }
  /** Both ends are slow enough to sleep. */
  get calm() { return this.low.velocity.lengthSq() < 0.02 && this.head.velocity.lengthSq() < 0.02 }
  hit() { if (!this.standing) return; this.standing = false; this.low.wake(); this.head.wake() }
  /** Stands it up again. */
  reset() {
    this.standing = true; this.told = false; this.axis.set(0, 1, 0)
    this.low.place([this.at.x, this.at.y + this.height * 0.17, this.at.z]); this.head.place([this.at.x, this.at.y + this.height * 0.89, this.at.z])
    for (const b of [this.low, this.head]) { b.enabled = true; b.resting = true }
    if (this.object) { this.object.visible = true; this.object.fresh = true }
  }
  /** Takes it off the lane. reset() brings it back. */
  hide() { this.standing = false; this.low.enabled = this.head.enabled = false; if (this.object) this.object.visible = false }
  /** Keeps both ends at the same distance. */
  hold() {
    const a = this.low, b = this.head
    if (a.resting !== b.resting) { a.wake(); b.wake() }
    this.axis.subVectors(b.position, a.position)
    const l = this.axis.length() || 1e-6, t = a.mass + b.mass
    this.axis.divideScalar(l)
    a.position.addScaledVector(this.axis, ((l - this.span) * b.mass) / t); b.position.addScaledVector(this.axis, (-(l - this.span) * a.mass) / t)
    const part = R.subVectors(b.velocity, a.velocity).dot(this.axis)
    a.velocity.addScaledVector(this.axis, (part * b.mass) / t); b.velocity.addScaledVector(this.axis, (-part * a.mass) / t)
  }
  draw() {
    this.object.position.copy(this.low.position).addScaledVector(this.axis, -0.17 * this.height); this.object.quaternion.setFromUnitVectors(UP, this.axis)
    if (!this.told && this.down) { this.told = true; this.onDown?.(this) }
  }
  remove() { this.world.drop(this.low); this.world.drop(this.head); const i = this.world.pins.indexOf(this); if (i >= 0) this.world.pins.splice(i, 1); this.object?.remove() }
}


const CUP_VERT = 'varying vec3 vP, vD; uniform vec3 uAt; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz - uAt; vD = w.xyz - cameraPosition; vec4 p = viewMatrix * w; p.xyz *= .999; gl_Position = projectionMatrix * p; }'
// The ground has no real hole. The disc shows a ray traced cup, with the ball in it.
const CUP_FRAG = /* glsl */ `
uniform float uR, uDepth; uniform vec4 uBall; uniform vec3 uColor, uCup; varying vec3 vP, vD;
void main(){
  vec3 d = normalize(vD), o = vec3(vP.x, 0., vP.z); float rr = length(o.xz), w = fwidth(rr); if (rr > uR) discard;
  float a = max(dot(d.xz, d.xz), 1e-6), b = dot(o.xz, d.xz), c = dot(o.xz, o.xz) - uR * uR, wall = (-b + sqrt(max(b * b - a * c, 0.))) / a, floor_ = uDepth / max(-d.y, 1e-3), t = min(wall, floor_);
  vec3 p = o + d * t; float deep = clamp(-p.y / uDepth, 0., 1.); vec3 col = uCup * (wall < floor_ ? mix(.8, .1, smoothstep(0., 1., deep)) : .1 + .12 * length(p.xz) / uR);
  if (uBall.w > 0.) { vec3 q = o - uBall.xyz; float e = dot(q, d), f = dot(q, q) - uBall.w * uBall.w, g = e * e - f; if (g > 0.) { float k = -e - sqrt(g); if (k > 0. && k < t) { vec3 n = normalize(q + d * k); col = uColor * (.22 + .6 * max(n.y, 0.)) * mix(1., .5, deep); } } }
  gl_FragColor = vec4(mix(col, uCup * .95, smoothstep(uR * .93 - w, uR * .93 + w, rr)), 1.);
}`
const NET_VERT = 'attribute vec3 aOut; varying vec2 vUv2; varying float vFog; uniform vec4 uHit; void main(){ vUv2 = uv; vec3 q = position + aOut * uHit.w * exp(-dot(position - uHit.xyz, position - uHit.xyz) * 1.1); vec4 p = modelViewMatrix * vec4(q, 1.); gl_Position = projectionMatrix * p; }'
const NET_FRAG = 'varying vec2 vUv2; void main(){ vec2 g = vUv2 / .2, w = max(fwidth(g), 1e-4), l = abs(fract(g - .5) - .5); vec2 a = 1. - smoothstep(vec2(.055), vec2(.055) + w * 1.2, l); float k = max(a.x, a.y); float far = smoothstep(.35, .9, max(w.x, w.y)); k = mix(k, .3, far); if (k < .03) discard; gl_FragColor = vec4(vec3(.92), k * .85); }'

export interface AddBallOptions {
  at?: Vec3 | Point
  /** Look, size and feel. Default 'plain'. */
  look?: BallLook
  /** Your own model around 0, 0, 0, drawn for radius 1. */
  draw?: (s: Sculpt) => void
  radius?: number
  color?: ColorLike; color2?: ColorLike
  mass?: number; bounce?: number; grip?: number; roll?: number; drag?: number; weight?: number
  /** Glowing line behind it. */
  trail?: ColorLike
  onHit?: (other: any, speed: number) => void
  data?: any
}
export interface Goal { /** false: it does not count. */ enabled: boolean; readonly object: THREE.Object3D; remove(): void }
export interface Hole { readonly at: THREE.Vector3; remove(): void }
interface Fixed { keep: boolean; frame?(dt: number): void; step?(dt: number): void; remove(): void }

/** ctx.balls */
export class Balls extends BallWorld {
  private models = new Map<string, Copies>(); private fixed: Fixed[] = []; private dots: Copies | null = null; private aimed = false; private pull = 0; private slung: Ball | null = null; private trails: { stop(): void }[] = []; private flow = 0
  constructor(private ctx: Ctx, private pointer: () => Pointer) { super(ctx.physics) }

  private model(key: string, draw: (s: Sculpt) => void) { let m = this.models.get(key); if (!m) this.models.set(key, (m = new Copies(this.ctx, draw, { max: 12 }))); return m }

  /** Adds a ball. at is its lowest point. */
  add(o: AddBallOptions = {}): Ball {
    const look = o.look ?? 'plain', k = KINDS[look], r = o.radius ?? k.radius, { theme } = this.ctx, b = new Ball(r, this)
    b.mass = o.mass ?? k.mass; b.bounce = o.bounce ?? k.bounce; b.grip = o.grip ?? k.grip; b.roll = o.roll ?? k.roll; b.drag = o.drag ?? k.drag; b.weight = o.weight ?? k.weight; b.look = look; b.onHit = o.onHit ?? null; if (o.data) b.data = o.data
    b.keep = !this.ctx.run.active
    const at = toVec((o.at ?? [0, 0, 0]) as Vec3)
    b.home.set(at.x, at.y + r, at.z); b.place(b.home)
    const main = o.color ?? (look === 'football' || look === 'golf' ? '#fbfaf5' : look === 'steel' ? '#d4d9e2' : theme.primary), second = o.color2 ?? (look === 'football' ? shade(theme.primary, -0.25) : look === 'beach' ? theme.accent : shade(main, look === 'plain' ? 0.45 : -0.4))
    const m = this.model(o.draw ? `own${b.id}` : `${look}${r}${toColor(main).getHexString()}${toColor(second).getHexString()}`, (s) => { if (o.draw) s.group({ scale: r }, () => o.draw!(s)); else drawBall(s, look, r, main, second) })
    if (!m.list.length && (look === 'marble' || look === 'bowling') && !o.draw) this.swirl(m, toColor(main), toColor(second), r)
    b.object = m.add({ at: b.position }); b.object.data = b
    this.list.push(b)
    if (o.trail !== undefined) this.trails.push(this.ctx.fx.trail(b.object, { color: o.trail, width: r * 1.3, life: 0.35 }))
    return b
  }
  /** Runs two colours into each other, as in glass and resin. */
  private swirl(m: Copies, a: THREE.Color, b: THREE.Color, r: number) {
    const g = m.geometries[0]!, p = g.getAttribute('position'), c = g.getAttribute('color'), o = new THREE.Color(), dark = 0.1
    for (let i = 0; i < p.count; i++) { if (c.getX(i) + c.getY(i) + c.getZ(i) < dark) continue; const x = p.getX(i) / r, y = p.getY(i) / r, z = p.getZ(i) / r, n = noise3(x * 1.6 + 4, y * 1.6 + noise3(z * 2, x * 2, y * 2, 3) * 1.4, z * 1.6, 7); o.copy(a).lerp(b, clamp((n - 0.42) * 5)); c.setXYZ(i, o.r, o.g, o.b) }
  }
  override drop(b: Ball) { super.drop(b); b.object?.remove(); if (this.slung === b) this.slung = null }

  /** Goal with posts and a net. at is the middle of the line, it opens toward +Z. onScore runs when the whole ball is in. */
  goal(o: { at?: Vec3; turn?: number; /** Width and height. Default [5, 2.2]. */ size?: [number, number]; depth?: number; color?: ColorLike; onScore?: (ball: Ball) => void }): Goal {
    const [w, h] = o.size ?? [5, 2.2], at = o.at ?? [0, 0, 0], turn = o.turn ?? 0, d = o.depth ?? h * 0.62, r = 0.075, { physics, scene } = this.ctx, sin = Math.sin(turn), cos = Math.cos(turn), col = o.color ?? '#ffffff', cols: Collider[] = []
    const put = (x: number, y: number, z: number, size: Vec3, tag: string, post = false) => cols.push(physics.add({ kind: post ? 'cylinder' : 'box', at: [at[0] + x * cos + z * sin, at[1] + y, at[2] - x * sin + z * cos], ...(post ? { radius: r, height: size[1] } : { size }), turn, tag, seeThrough: true }))
    const s = new Sculpt()
    s.mirror((k) => { const x = k * (w / 2 + r); s.cylinder(r, r, h + r * 2, { at: [x, h / 2 + r, 0], color: col, rough: 0.35, round: r * 0.6 }); s.tube([[x, h + r, 0], [x, h * 0.8, -d * 0.62], [x, 0.03, -d]], 0.032, { color: '#c9ced6' }); s.capsule(0.032, d - 0.06, { at: [x, 0.035, -d / 2], rot: [Math.PI / 2, 0, 0], color: '#c9ced6' }); put(x, 0, 0, [0, h + r * 2, 0], 'post', true); put(k * (w / 2 + 0.1), 0, -d / 2, [0.12, h * 0.9, d], 'net') })
    s.capsule(r, w + r * 2, { at: [0, h + r, 0], rot: [0, 0, Math.PI / 2], color: col, rough: 0.35 }); s.capsule(0.032, w + r, { at: [0, 0.035, -d], rot: [0, 0, Math.PI / 2], color: '#c9ced6' })
    put(0, h, 0, [w + r * 2, r * 2, r * 2], 'post'); put(0, 0, -d - 0.06, [w + 0.3, h * 0.8, 0.14], 'net'); put(0, h - 0.04, -d * 0.34, [w + 0.2, 0.08, d * 0.6], 'net')
    const pos: number[] = [], uv: number[] = [], out: number[] = [], idx: number[] = []
    const sheet = (a: Vec3, b: Vec3, c: Vec3, e: Vec3, n: Vec3) => {
      const nu = 16, nv = 8, base = pos.length / 3, lu = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), lv = Math.hypot(e[0] - a[0], e[1] - a[1], e[2] - a[2])
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv, q = (k: 0 | 1 | 2) => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (e[k] * (1 - u) + c[k] * u) * v, free = Math.min(1, Math.min(u, 1 - u, v, 1 - v) * 5); pos.push(q(0), q(1), q(2)); uv.push(u * lu, v * lv); out.push(n[0] * free, n[1] * free, n[2] * free) }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = base + j * (nu + 1) + i; idx.push(k, k + 1, k + nu + 2, k, k + nu + 2, k + nu + 1) }
    }
    const x = w / 2 + r, hy = h * 0.8, hz = -d * 0.62
    sheet([-x, 0, -d], [x, 0, -d], [x, hy, hz], [-x, hy, hz], [0, 0.2, -1]); sheet([-x, hy, hz], [x, hy, hz], [x, h + r, 0], [-x, h + r, 0], [0, 0.8, -0.5])
    for (const k of [1, -1]) { sheet([k * x, 0, -d], [k * x, 0, 0], [k * x, hy, 0], [k * x, hy, hz], [k, 0, 0]); sheet([k * x, hy, hz], [k * x, hy, 0], [k * x, h, 0], [k * x, h, -0.02], [k, 0, 0]) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aOut', new THREE.Float32BufferAttribute(out, 3)); g.setIndex(idx)
    const hit = { value: new THREE.Vector4(0, 0, 0, 0) }, net = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: NET_VERT, fragmentShader: NET_FRAG, uniforms: { uHit: hit }, side: THREE.DoubleSide, transparent: true, depthWrite: false })), group = s.mesh()
    group.add(net); group.position.set(at[0], at[1], at[2]); group.rotation.y = turn; scene.add(group)
    let shake = 0, t = 0
    const gate: Gate = { x: at[0], y: at[1], z: at[2], sin, cos, w, h, d: 0, line: true, on: true, inside: new Set(), enter: (b) => { const v = b.velocity, dx = b.position.x - at[0], dz = b.position.z - at[2]; hit.value.set(dx * cos - dz * sin + (v.x * cos - v.z * sin) * 0.05, b.position.y - at[1], -d * 0.8, 0); shake = clamp(b.speed / 14, 0.25, 0.9) * d * 0.5; t = 0; this.ctx.audio.play('swing', { at: b.position, pitch: 0.6, volume: 0.8 }); o.onScore?.(b) } }
    this.gates.push(gate)
    const me: Fixed = { keep: !this.ctx.run.active, frame: (dt) => { if (shake < 0.002) { hit.value.w = 0; return } t += dt; shake *= Math.exp(-2.6 * dt); hit.value.w = shake * Math.cos(t * 11) * (t < 0.08 ? t / 0.08 : 1) }, remove: () => { this.off(me, this.gates, gate); for (const c of cols) c.remove(); group.removeFromParent(); group.traverse((m) => (m as THREE.Mesh).geometry?.dispose()); (net.material as THREE.Material).dispose() } }
    this.fixed.push(me)
    return { get enabled() { return gate.on }, set enabled(v) { gate.on = v }, object: group, remove: me.remove }
  }
  private off<T>(f: Fixed, list: T[], x: T) { const i = this.fixed.indexOf(f), j = list.indexOf(x); if (i >= 0) this.fixed.splice(i, 1); if (j >= 0) list.splice(j, 1) }

  /** Box that notices balls: a drain, water, a basket. at is the middle of its underside. */
  zone(o: { at: Vec3; size: Vec3; turn?: number; onEnter: (ball: Ball) => void }): { enabled: boolean; remove(): void } {
    const t = o.turn ?? 0, gate: Gate = { x: o.at[0], y: o.at[1], z: o.at[2], sin: Math.sin(t), cos: Math.cos(t), w: o.size[0], h: o.size[1], d: o.size[2], line: false, on: true, inside: new Set(), enter: o.onEnter }, me: Fixed = { keep: !this.ctx.run.active, remove: () => this.off(me, this.gates, gate) }
    this.gates.push(gate); this.fixed.push(me)
    return { get enabled() { return gate.on }, set enabled(v) { gate.on = v }, remove: me.remove }
  }

  /** Hole in the ground with a cup and a flag. The ball really falls in. The ground around it should be level. */
  hole(o: { at: Vec3 | Point; radius?: number; flag?: boolean | ColorLike; onSink?: (ball: Ball) => void }): Hole {
    const { physics, scene, theme } = this.ctx, at = toVec(o.at as Vec3), R0 = o.radius ?? 0.24, g = physics.groundAt(at.x, at.z, at.y + 0.6)
    if (g > -Infinity) at.y = g
    const pit: Pit = { x: at.x, y: at.y, z: at.z, radius: R0, depth: R0 * 1.5, onSink: (b) => { this.ctx.audio.play('pickup', { at, pitch: 0.8 }); this.ctx.fx.ring(at, { radius: R0 * 4, color: theme.accent, life: 0.4 }); o.onSink?.(b) } }
    const u = { uAt: { value: at.clone() }, uR: { value: R0 }, uDepth: { value: pit.depth }, uBall: { value: new THREE.Vector4() }, uColor: { value: new THREE.Color('#ffffff') }, uCup: { value: new THREE.Color('#e9e6dc') } }, disc = new THREE.Mesh(new THREE.CircleGeometry(R0, 40).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ vertexShader: CUP_VERT, fragmentShader: CUP_FRAG, uniforms: u }))
    disc.position.copy(at); disc.position.y += 0.006; scene.add(disc)
    let flag: THREE.Group | null = null
    if (o.flag !== false) {
      const s = new Sculpt(), h = 2.1, tri = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.78, 0.24), new THREE.Vector2(0, 0.48)]), e = new THREE.ExtrudeGeometry(tri, { depth: 0.02, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.012, bevelSegments: 2 })
      s.cylinder(0.026, 0.026, h, { at: [0, h / 2 - 0.1, 0], color: '#f6f3ea', round: 0.02 }).ball(0.05, { at: [0, h - 0.08, 0], color: theme.accent }); s.geometry(e, { at: [0.03, h - 0.64, -0.01], color: typeof o.flag === 'boolean' || o.flag === undefined ? theme.primary : o.flag, shade: 0 }); e.dispose()
      flag = s.mesh(); flag.position.copy(at); scene.add(flag)
    }
    let up = 0
    const me: Fixed = { keep: !this.ctx.run.active, frame: (dt) => {
      let near = Infinity, who: Ball | null = null
      for (const b of this.list) { if (b.pin) continue; const d = Math.hypot(b.position.x - at.x, b.position.z - at.z); if (d < near) { near = d; who = b } }
      if (who && near < R0 + who.radius && who.position.y < at.y + who.radius) { u.uBall.value.set(who.position.x - at.x, who.position.y - at.y, who.position.z - at.z, who.radius); u.uColor.value.copy(who.look === 'golf' ? WHITE : toColor(theme.primary)) } else u.uBall.value.w = 0
      // The flag makes room for a ball that comes close.
      if (flag) { up = approach(up, near < 2.2 ? 1 : 0, dt * 3); flag.position.y = at.y + up * up * (3 - 2 * up) * 1.1 }
    }, remove: () => { this.off(me, this.pits, pit); disc.removeFromParent(); disc.geometry.dispose(); (disc.material as THREE.Material).dispose(); flag?.removeFromParent(); flag?.traverse((m) => (m as THREE.Mesh).geometry?.dispose()) } }
    this.pits.push(pit); this.fixed.push(me)
    return { at, remove: me.remove }
  }

  /** One bowling pin. at is the middle of its foot. */
  pin(o: { at: Vec3 | Point; height?: number; color?: ColorLike; onDown?: (pin: Pin) => void }): Pin {
    const h = o.height ?? 0.56, stripe = o.color ?? this.ctx.theme.primary, p = new Pin(this, toVec(o.at as Vec3), h, !this.ctx.run.active)
    const m = this.model(`pin${h}${toColor(stripe).getHexString()}`, (s) => {
      const f: [number, number][] = [[0, 0], [0.066, 0], [0.074, 0.012], [0.1, 0.1], [0.142, 0.22], [0.158, 0.32], [0.145, 0.43], [0.1, 0.56], [0.066, 0.66], [0.06, 0.72], [0.068, 0.8], [0.086, 0.88], [0.084, 0.94], [0.06, 0.985], [0, 1]]
      s.lathe(f.map(([x, y]) => [x * h, y * h] as [number, number]), { color: '#fbf8f0', rough: 0.3, seg: 24 })
      for (const [y, r] of [[0.645, 0.0695], [0.715, 0.0605]] as const) s.torus(r * h, 0.016 * h, { at: [0, y * h, 0], color: stripe, rough: 0.4, seg: 24 })
    })
    p.onDown = o.onDown ?? null; p.object = m.add({ at: p.at }); this.pins.push(p); p.draw()
    return p
  }
  /** Ten pins in a triangle. at is the front pin, the rest stand behind it, away from +Z. */
  rack(o: { at: Vec3; turn?: number; height?: number; gap?: number; color?: ColorLike; onDown?: (pin: Pin) => void }): Pin[] {
    const h = o.height ?? 0.56, g = o.gap ?? h * 0.8, t = o.turn ?? 0, out: Pin[] = []
    for (let r = 0; r < 4; r++) for (let i = 0; i <= r; i++) { const x = (i - r / 2) * g, z = -r * g * 0.866; out.push(this.pin({ ...o, height: h, at: [o.at[0] + x * Math.cos(t) + z * Math.sin(t), o.at[1], o.at[2] - x * Math.sin(t) + z * Math.cos(t)] })) }
    return out
  }

  /** Pinball flipper. at is its hinge. Set `on` while the button is held. The table should be tilted toward +Z. */
  flipper(o: { at: Vec3; side: 'left' | 'right'; length?: number; height?: number; color?: ColorLike }): { on: boolean; remove(): void } {
    const L = o.length ?? 1.3, h = o.height ?? 0.3, k = o.side === 'left' ? 1 : -1, r = 0.13, s = new Sculpt(), { physics, scene } = this.ctx, low = 0.48, high = -0.5
    s.loft([{ at: [0, h / 2, 0], w: r * 1.3, d: h * 0.42, n: 3 }, { at: [L * 0.5, h / 2, 0], w: r * 1.05, d: h * 0.42, n: 3 }, { at: [L, h / 2, 0], w: r * 0.8, d: h * 0.42, n: 3 }], { color: o.color ?? this.ctx.theme.primary, rough: 0.4 }).cylinder(r * 0.7, r * 0.7, h * 1.15, { at: [0, h * 0.6, 0], color: this.ctx.theme.accent, round: 0.03 })
    const object = s.mesh(), at = toVec(o.at), bar = physics.add({ at: o.at, size: [L, h * 1.6, r * 1.8], tag: 'rubber' }), tip = physics.add({ kind: 'cylinder', at: o.at, radius: r * 0.9, height: h * 1.6, tag: 'rubber' }), hub = physics.add({ kind: 'cylinder', at: o.at, radius: r * 1.2, height: h * 1.6, tag: 'rubber' })
    object.position.copy(at); object.rotation.order = 'YXZ'; scene.add(object); this.ctx.smooth(object)
    let a = low
    const pose = () => { const x = Math.cos(a) * k, z = Math.sin(a), t = Math.atan2(-z, x); object.rotation.y = t; bar.move(at.x + (x * L) / 2, at.y, at.z + (z * L) / 2, t); tip.move(at.x + x * L, at.y, at.z + z * L) }
    pose()
    const f = { on: false, remove: () => { const i = this.fixed.indexOf(me); if (i >= 0) this.fixed.splice(i, 1); bar.remove(); tip.remove(); hub.remove(); object.removeFromParent(); object.traverse((m) => (m as THREE.Mesh).geometry?.dispose()) } }
    const me: Fixed = { keep: !this.ctx.run.active, step: (dt) => { const to = f.on ? high : low; if (a !== to) { if (f.on && a === low) this.ctx.audio.play('clang', { at, volume: 0.35, pitch: 1.6 }); a = approach(a, to, (f.on ? 17 : 11) * dt); pose() } }, remove: f.remove }
    this.fixed.push(me)
    return f
  }

  /** Round pinball bumper. It throws the ball off and jumps a little. */
  bumper(o: { at: Vec3; radius?: number; height?: number; color?: ColorLike; onHit?: (ball: Ball) => void }): { readonly object: THREE.Object3D; remove(): void } {
    const { physics, scene, theme, fx } = this.ctx, r = o.radius ?? 0.45, h = o.height ?? 0.55, color = o.color ?? theme.accent, s = new Sculpt(), at = toVec(o.at), top = new THREE.Vector3(at.x, at.y + h * 0.5, at.z)
    s.cylinder(r * 0.7, r * 0.82, h * 0.7, { at: [0, h * 0.35, 0], color: '#eee6d6', round: 0.04 }).torus(r * 0.84, r * 0.13, { at: [0, h * 0.4, 0], color: theme.primary, rough: 0.35 })
    s.lathe([[0, h * 0.62], [r * 0.9, h * 0.62], [r, h * 0.7], [r * 0.95, h * 0.82], [r * 0.6, h * 0.97], [0, h]], { color, rough: 0.35, seg: 32 }).torus(r * 0.5, r * 0.07, { at: [0, h * 0.95, 0], color: '#fff6de', glow: 0.6 })
    const object = s.mesh(); let kick = 0, t = 0
    const wall = physics.add({ kind: 'cylinder', at: o.at, radius: r, height: h * 1.6, tag: 'bumper', owner: { bump: (b: Ball) => { kick = 1; t = 0; this.ctx.audio.play('coin', { at, pitch: 0.7, volume: 0.6 }); fx.ring(top, { radius: r * 2.2, color, life: 0.25 }); o.onHit?.(b) } } })
    object.position.copy(at); scene.add(object)
    const me: Fixed = { keep: !this.ctx.run.active, frame: (dt) => { if (!kick) return; t += dt; kick = t < 0.5 ? Math.exp(-9 * t) : 0; const k = kick * Math.cos(t * 34); object.scale.set(1 + k * 0.2, 1 - k * 0.28, 1 + k * 0.2) }, remove: () => { const i = this.fixed.indexOf(me); if (i >= 0) this.fixed.splice(i, 1); wall.remove(); object.removeFromParent(); object.traverse((m) => (m as THREE.Mesh).geometry?.dispose()) } }
    this.fixed.push(me)
    return { object, remove: me.remove }
  }

  // ---- Aiming -------------------------------------------------------------------

  /** Draws the way the ball would take with this velocity. Call it every update while aiming. */
  aim(ball: Ball, velocity: Point, o: { color?: ColorLike; seconds?: number } = {}) {
    const d = (this.dots ??= new Copies(this.ctx, (s) => s.ball(1, { color: '#ffffff', glow: 1.1, shade: 0, seg: 12 }), { max: 44, shadow: false }))
    while (d.list.length < 44) d.add().visible = false
    const line = this.predict(ball, velocity, o.seconds ?? 1.6), c = toColor(o.color ?? '#ffffff'), size = clamp(ball.radius * 0.46, 0.04, 0.13)
    let total = 0
    for (let i = 1; i < line.length; i++) total += line[i]!.distanceTo(line[i - 1]!)
    const gap = Math.max(ball.radius * 1.7, total / 40)
    let at = -this.flow * gap - ball.radius, n = 0, next = 0
    for (let i = 1; i < line.length && n < d.list.length; i++) {
      const p = line[i - 1]!, q = line[i]!, l = p.distanceTo(q)
      while (at + l >= next && n < d.list.length) { const x = d.list[n++]!, t = clamp((next - at) / (l || 1)); x.visible = true; x.fresh = true; x.position.lerpVectors(p, q, t); x.scale.setScalar(size * (1 - (0.65 * next) / (total || 1))); x.color.copy(c); next += gap }
      at += l
    }
    for (; n < d.list.length; n++) d.list[n]!.visible = false
    this.aimed = true
  }
  /** 0 to 1 while the player pulls back in sling(). */
  get charge() { return this.slung ? this.pull : 0 }
  /**
   * Pull back and let go to shoot, with mouse, finger or gamepad cursor. Call it
   * every update while the ball may be shot. Returns the speed in the update of
   * the shot, otherwise 0.
   */
  sling(ball: Ball, o: { /** Speed at full power. */ max: number; lift?: number; /** Start the pull anywhere, not only near the ball. */ anywhere?: boolean; color?: ColorLike; seconds?: number }): number {
    const p = this.pointer(), cam = this.ctx.camera, dist = cam.position.distanceTo(ball.position)
    if (p.pressed && ball.resting && !p.grabbed) { T.copy(ball.position).project(cam); if (o.anywhere || Math.hypot((T.x * 0.5 + 0.5) * innerWidth - p.pixel.x, (0.5 - T.y * 0.5) * innerHeight - p.pixel.y) < 90) { this.slung = ball; this.pull = 0; p.claim() } }
    if (this.slung !== ball) return 0
    if (p.alt) { this.slung = null; return 0 }
    const now = p.onPlane(ball.position.y, U), from = o.anywhere ? p.start : ball.position, dx = from.x - now.x, dz = from.z - now.z, l = Math.hypot(dx, dz), full = p.metres(Math.min(innerWidth, innerHeight) * 0.34, dist)
    const power = clamp((l - ball.radius) / full), speed = power * o.max, lift = o.lift ?? 0, yaw = Math.atan2(dx, dz)
    if (p.down) {
      this.pull = power
      if (power > 0.03) this.aim(ball, R.set(Math.sin(yaw) * Math.cos(lift) * speed, Math.sin(lift) * speed, Math.cos(yaw) * Math.cos(lift) * speed), { color: o.color ?? new THREE.Color().setHSL(0.33 - power * 0.33, 0.95, 0.6), seconds: o.seconds })
      return 0
    }
    this.slung = null
    if (!p.released || this.pull <= 0.03) return 0
    ball.kick(yaw, speed, { lift }); this.ctx.audio.play('swing', { at: ball.position, volume: 0.5 + power * 0.5 }); this.ctx.audio.play('impact', { at: ball.position, pitch: 1.4 })
    return speed
  }

  // ---- Per step -----------------------------------------------------------------

  /** Called by the engine each update. */
  override step(dt: number) {
    const { player, vehicles, mobs } = this.ctx, l = this.bodies
    for (const m of this.models.values()) m.before()
    if (!this.aimed && this.dots) for (const x of this.dots.list) x.visible = false
    this.aimed = false; this.flow = (this.flow + dt * 2) % 1
    for (let i = 0; i < this.fixed.length; i++) this.fixed[i]!.step?.(dt)
    if (this.list.length) {
      l.length = 0
      if (player && !player.dead && !('model' in player)) l.push(this.body(player, 0))
      for (const v of vehicles) l.push(this.body(v, 0.95))
      for (const m of mobs.list) if (!m.dead) l.push(this.body(m, 0))
      super.step(dt)
      for (const b of this.list) if (b.object) { b.object.position.copy(b.position); b.object.quaternion.copy(b.turn); b.quiet -= dt }
      for (const p of this.pins) p.draw()
    }
  }
  private cache = new WeakMap<object, BallBody>()
  private body(m: { position: THREE.Vector3; velocity: THREE.Vector3; radius: number; height: number; yaw: number }, half: number) {
    let b = this.cache.get(m)
    if (!b) this.cache.set(m, (b = { position: m.position, velocity: m.velocity, radius: m.radius, height: m.height, half, yaw: 0, ref: m }))
    b.yaw = m.yaw; b.radius = m.radius; b.height = m.height
    return b
  }
  protected override struck(b: Ball, other: any, speed: number) {
    if (b.quiet <= 0) {
      const k = b.pin ? 1.5 : KINDS[b.look as BallLook]?.pitch ?? 1
      b.quiet = 0.07; this.ctx.audio.play('impact', { at: b.position, volume: clamp(speed / 11, 0.08, 1) * (b.pin ? 0.6 : 0.9), pitch: k * (other instanceof Ball ? 1.3 : 1) })
      if (speed > 5 && b.air < 0.05 && (b.surface === 'sand' || b.surface === 'rough' || b.surface === 'grass')) this.ctx.fx.dust(R.copy(b.position).setY(b.position.y - b.radius), b.surface === 'sand' ? 1.2 : 0.4)
    }
    other?.owner?.bump?.(b); super.struck(b, other, speed)
  }
  /** Called by the engine for every drawn frame. */
  frame(alpha: number, dt = 1 / 60) { for (let i = 0; i < this.fixed.length; i++) this.fixed[i]!.frame?.(dt); for (const m of this.models.values()) m.frame(alpha); this.dots?.frame(1) }
  /** Called before a new run. What was made in setup goes back to its place. */
  clear() {
    for (const t of this.trails) t.stop(); this.trails.length = 0
    for (const p of [...this.pins]) if (p.keep) p.reset(); else p.remove()
    for (const b of [...this.list]) { if (b.pin) continue; if (b.keep) { b.place(b.home); b.turn.identity(); b.enabled = true; b.lastTouch = null; b.object.fresh = true } else this.drop(b) }
    for (const f of [...this.fixed]) if (!f.keep) f.remove()
    for (const g of this.gates) g.inside.clear()
    for (const [k, m] of this.models) if (!m.list.length) { m.dispose(); this.models.delete(k) }
    if (this.dots) for (const x of this.dots.list) x.visible = false
    this.slung = null; this.pull = 0
  }
}
const WHITE = new THREE.Color('#fbfaf5')
