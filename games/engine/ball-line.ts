import * as THREE from 'three'
import { clamp } from './math'
import type { Physics } from './physics'

// The way of one ball that several screens share. No room and no picture in here, so it can be tried by itself.
//
// The ball lives on a grid of 60 steps a second of the match clock. Every screen works it out by itself with the same
// numbers and keeps the last seconds of it: where the ball was, and where everybody was who can hit it. Whoever hits the
// ball does so on his own screen at once, and says it: a TOUCH, with the step it happened in. A screen that hears of a touch
// goes back to that step, puts it in and plays forward to now. So two screens that have heard the same have the same ball.

/** A step is 1/60 s of the match clock. */
export const TICK = 1 / 60
/** So many steps are kept, about four seconds. */
const RING = 256
/** Numbers of one state: place, speed, spin. */
const N = 9
/** Numbers of one pose: place, turn, speed, turning speed. */
const P = 13
/** A guess is only made about steps that can still be on their way: the word of a hit comes at most this many steps after the word of the place. */
const LATE = 4
/** A touch of the same one within so many steps is the same touch. */
const SAME = 8
/**
 * Somebody whose screen has said nothing for so many steps is gone, or his line is cut. From then on the ball flies past him, and what
 * was guessed about him before stays as it was. Otherwise the ball would bounce off a car nobody steers, and all of it would be
 * taken back a second and a half later, which is a jump right across the field. The host has the last word on it anyway.
 */
const SILENT = 40
/** When the past changes, my own car can still have hit the ball in so many of the last steps. */
const PAST = 8
/** Two who hit it within so many steps hit it in the same moment. Nobody of them could know of the other one. */
const TOGETHER = 3
/** What two pushes against each other take away from each other goes up, that much of it: a ball between two cars jumps out of there. */
const SQUEEZE = 0.28
/** A push of so many metres a second is a hit. Less is rolling along. */
const HIT = 6

export type V3 = { x: number; y: number; z: number }
/** What can hit the ball: a box around its middle. A person on foot is a box as well. */
export interface Solid { p: THREE.Vector3; q: THREE.Quaternion; v: THREE.Vector3; w: THREE.Vector3; half: V3 }

/** Somebody has hit it. k: the step. p: where the ball was. u, v: its speed before and after. w: its spin after. */
export interface Touch { k: number; seat: number; p: number[]; u: number[]; v: number[]; w: number[]; /** By hand of a game, with kick(), and not by running into it. */ kick: boolean; /** On this line the ball was elsewhere. */ missed: boolean }

export interface LineOptions {
  /** Metres. */
  radius: number
  /** Metres per second squared. Default 22, like everything else. */
  gravity?: number
  /** Share of the speed that is left after a wall. Default 0.6. */
  bounce?: number
  /** Friction on walls and ground. Default 0.35. */
  grip?: number
  /** Share of the speed lost on the ground and in the air, a second. Defaults 0.12 and 0.03. */
  roll?: number; drag?: number
  /** Metres per second it never goes beyond. Default 60. */
  most?: number
  /**
   * The arena as one function: how far p is from the nearest wall, and the direction away from it in n. Curved walls and goals
   * are as easy as flat ones. Without it the ball bounces off everything solid in ctx.physics.
   */
  walls?(p: THREE.Vector3, n: THREE.Vector3): number
  hit?: {
    /** Share of the speed that comes back between ball and car. Default 0.25. */ bounce?: number
    /** How much heavier the car is, as the share of its speed the ball takes over. Default 0.88. */ mass?: number
    /** More than physics would give, so that a hit feels like one. Default 0.5. */ push?: number
    /** How far such a push goes up with the ball instead of along the ground, 0 to 1. Default 0.4. */ lift?: number
    /** Times as hard for this seat. */ strength?(seat: number): number
  }
}

export interface LineHooks {
  /** This screen moves it, so its hits are true at once. */ mine(seat: number): boolean
  /** The last step whose place we have heard of this one. */ heard(seat: number): number
  /** A hit as it happens, once. sure: the one who did it says so, or it is me. */ hit(t: { seat: number; k: number; at: THREE.Vector3; n: THREE.Vector3; force: number; sure: boolean }): void
  /** My own touch, to be told. */ tell(t: Touch): void
  /** What the ball does to my car: n points from the car to the ball. force: m/s. stuck: metres it could not give way. */ back(seat: number, n: THREE.Vector3, force: number, stuck: number): void
  /** It bounced off a wall. */ wall(at: THREE.Vector3, n: THREE.Vector3, force: number): void
}
interface Poses { seat: number; half: V3; k: Int32Array; d: Float64Array }

const f = Math.fround
const L = new THREE.Vector3(), A = new THREE.Vector3(), M = new THREE.Vector3(), R = new THREE.Vector3(), F = new THREE.Vector3(), W = new THREE.Vector3(), Q = new THREE.Quaternion(), C = new THREE.Vector3(), Z = new THREE.Vector3()

export class BallLine {
  /** The newest step. */
  now = 0
  /** Its state. */
  readonly p = new THREE.Vector3(); readonly v = new THREE.Vector3(); readonly w = new THREE.Vector3()
  readonly touches: Touch[] = []
  /** It lies still from one step to another, and nobody can hit it: kick-off, after a goal. The newest stands last. */
  readonly holds: { from: number; to: number; at: V3 }[] = []
  /** A step this screen has not worked out itself stands before it: it has just come in, or its clock jumped. */
  gap = 0
  /** Steps worked out again, for tests. */
  again = 0
  private ring = new Float64Array(RING * N); private oldest = 0
  private poses: Poses[] = []
  /** From this step on everything has to be worked out again. */
  private dirty = Infinity
  /** Hits of others that this screen has only guessed. When their word is due they are worked out again without the guess. */
  private guesses: { seat: number; k: number; /** The speed of the ball before it. */ u: number[]; push: number; /** All of it, in case nobody ever takes it back. */ t?: Touch }[] = []
  /** Steps of my own small touches that nobody else knows of yet. */
  private loose = new Map<number, number>()
  private told = new Map<number, number>(); private live = false; private shown = new Map<number, number>()
  readonly o: { radius: number; gravity: number; bounce: number; grip: number; roll: number; drag: number; most: number; walls: LineOptions['walls']; hit: { bounce: number; mass: number; push: number; lift: number; strength(seat: number): number } }

  constructor(o: LineOptions, private readonly to: LineHooks, private readonly physics: Physics | null = null) {
    this.o = { radius: o.radius, gravity: o.gravity ?? 22, bounce: o.bounce ?? 0.6, grip: o.grip ?? 0.35, roll: o.roll ?? 0.12, drag: o.drag ?? 0.03, most: o.most ?? 60, walls: o.walls, hit: { bounce: o.hit?.bounce ?? 0.25, mass: o.hit?.mass ?? 0.88, push: o.hit?.push ?? 0.5, lift: o.hit?.lift ?? 0.4, strength: o.hit?.strength ?? (() => 1) } }
  }

  // ---- What was ----------------------------------------------------------------------------

  /** Begins anew at a step. */
  begin(k: number, at: V3) { this.now = this.oldest = this.gap = k; this.p.set(at.x, at.y, at.z); this.v.set(0, 0, 0); this.w.set(0, 0, 0); this.touches.length = this.holds.length = 0; this.poses.length = 0; this.guesses.length = 0; this.loose.clear(); this.told.clear(); this.shown.clear(); this.dirty = Infinity; this.save(k) }
  has(k: number) { return k >= this.oldest && k > this.now - RING + 1 && k <= this.now }
  /** Where it was in a step that is still known. */
  was(k: number, out: THREE.Vector3) { const i = (((k % RING) + RING) % RING) * N, r = this.ring; return out.set(r[i]!, r[i + 1]!, r[i + 2]!) }
  /** All nine numbers of a step. */
  state(k: number): number[] { const i = (((k % RING) + RING) % RING) * N; return Array.from(this.ring.subarray(i, i + N)) }
  private save(k: number) { const i = (((k % RING) + RING) % RING) * N, r = this.ring, { p, v, w } = this; r[i] = p.x; r[i + 1] = p.y; r[i + 2] = p.z; r[i + 3] = v.x; r[i + 4] = v.y; r[i + 5] = v.z; r[i + 6] = w.x; r[i + 7] = w.y; r[i + 8] = w.z }
  private load(k: number) { const i = (((k % RING) + RING) % RING) * N, r = this.ring; this.p.set(r[i]!, r[i + 1]!, r[i + 2]!); this.v.set(r[i + 3]!, r[i + 4]!, r[i + 5]!); this.w.set(r[i + 6]!, r[i + 7]!, r[i + 8]!) }

  // ---- Who can hit it ------------------------------------------------------------------------

  /** Where one of them is in this step. For somebody else it is a guess that is told again and again, until the truth is in it. */
  note(seat: number, k: number, s: Solid) {
    let l = this.poses.find((x) => x.seat === seat)
    if (!l) { l = { seat, half: { ...s.half }, k: new Int32Array(RING).fill(-1), d: new Float64Array(RING * P) }; this.poses.push(l); this.poses.sort((a, b) => a.seat - b.seat) }
    const i = ((k % RING) + RING) % RING, j = i * P, d = l.d
    l.half.x = s.half.x; l.half.y = s.half.y; l.half.z = s.half.z
    // A place we had wrong next to the ball changes what the guess was made from.
    if (k <= this.now && this.has(k) && !this.to.mine(seat) && (l.k[i] !== k || Math.abs(d[j]! - s.p.x) + Math.abs(d[j + 1]! - s.p.y) + Math.abs(d[j + 2]! - s.p.z) > 0.05)) {
      const reach = this.o.radius + Math.max(s.half.x, s.half.y, s.half.z) + 1.2
      if (this.was(k, L).distanceToSquared(s.p) < reach * reach || this.guesses.some((g) => g.seat === seat && g.k >= k)) this.dirty = Math.min(this.dirty, k)
    }
    l.k[i] = k
    d[j] = s.p.x; d[j + 1] = s.p.y; d[j + 2] = s.p.z; d[j + 3] = s.q.x; d[j + 4] = s.q.y; d[j + 5] = s.q.z; d[j + 6] = s.q.w; d[j + 7] = s.v.x; d[j + 8] = s.v.y; d[j + 9] = s.v.z; d[j + 10] = s.w.x; d[j + 11] = s.w.y; d[j + 12] = s.w.z
  }
  /** Where a seat was in that step. null: not known. */
  stood(seat: number, k: number): V3 | null { const l = this.poses.find((x) => x.seat === seat), i = ((k % RING) + RING) % RING; return !l || l.k[i] !== k ? null : { x: l.d[i * P]!, y: l.d[i * P + 1]!, z: l.d[i * P + 2]! } }
  /** Metres between a seat and a place in that step. -1: not known. */
  distance(seat: number, k: number, at: readonly number[]) {
    const l = this.poses.find((x) => x.seat === seat), i = ((k % RING) + RING) % RING
    return !l || l.k[i] !== k ? -1 : Math.hypot(l.d[i * P]! - at[0]!, l.d[i * P + 1]! - at[1]!, l.d[i * P + 2]! - at[2]!)
  }
  /** The fastest the ball can be after this seat has hit it, from what this screen has seen of both in the last half second. */
  reachable(seat: number, k: number) {
    const { hit, most } = this.o, l = this.poses.find((x) => x.seat === seat); let car = -1, ball = 0
    for (let i = k - 30; i <= k + 6; i++) {
      const at = ((i % RING) + RING) % RING
      if (l && l.k[at] === i) car = Math.max(car, Math.hypot(l.d[at * P + 7]!, l.d[at * P + 8]!, l.d[at * P + 9]!))
      if (this.has(i)) ball = Math.max(ball, Math.hypot(this.ring[at * N + 3]!, this.ring[at * N + 4]!, this.ring[at * N + 5]!))
    }
    // Half as strong again as a hit can be: a car may turn, and what he has bought may not be known here.
    return car < 0 ? most : ball + (ball + car) * ((1 + hit.bounce) * hit.mass + hit.push * Math.max(2, hit.strength(seat))) + 10
  }
  drop(seat: number) { this.poses = this.poses.filter((l) => l.seat !== seat); this.guesses = this.guesses.filter((g) => g.seat !== seat) }

  // ---- What is heard ------------------------------------------------------------------------------

  /** Puts a touch into the line. One that stands there already is left alone. */
  add(t: Touch) {
    if (this.touches.some((x) => x.seat === t.seat && x.k === t.k)) return
    let i = this.touches.length
    while (i > 0 && (this.touches[i - 1]!.k > t.k || (this.touches[i - 1]!.k === t.k && this.touches[i - 1]!.seat > t.seat))) i--
    this.touches.splice(i, 0, t)
    if (this.has(t.k - 1)) this.dirty = Math.min(this.dirty, t.k - 1)
  }
  /** It came too late to count, for everybody. */
  remove(seat: number, k: number) { const i = this.touches.findIndex((t) => t.seat === seat && t.k === k); if (i >= 0) { this.touches.splice(i, 1); if (this.has(k - 1)) this.dirty = Math.min(this.dirty, k - 1) } }
  /** What it was in that step, from whoever has the last word. Returns how far off this screen was, in metres. */
  settle(k: number, s: readonly number[]): number {
    if (k > this.now) return 0
    if (!this.has(k)) { if (this.now - k < RING - 2) { this.oldest = k; this.put(k, s); return 0 } return 0 }
    const i = (((k % RING) + RING) % RING) * N, r = this.ring, off = Math.hypot(r[i]! - s[0]!, r[i + 1]! - s[1]!, r[i + 2]! - s[2]!), fast = Math.hypot(r[i + 3]! - s[3]!, r[i + 4]! - s[4]!, r[i + 5]! - s[5]!)
    if (off < 0.08 && fast < 0.6) return 0
    this.put(k, s)
    return off + fast * 0.1
  }
  private put(k: number, s: readonly number[]) { const i = (((k % RING) + RING) % RING) * N; for (let n = 0; n < N; n++) this.ring[i + n] = s[n]!; this.dirty = Math.min(this.dirty, k) }
  hold(from: number, to: number, at: V3) { for (const h of this.holds) h.to = Math.min(h.to, Math.max(h.from, from)); this.holds.push({ from, to, at: { ...at } }); if (this.holds.length > 6) this.holds.shift(); if (from <= this.now && this.has(from - 1)) this.dirty = Math.min(this.dirty, from - 1); else if (from <= this.now) this.dirty = Math.min(this.dirty, this.now - 1) }
  held(k: number) { for (let i = this.holds.length - 1; i >= 0; i--) { const h = this.holds[i]!; if (k >= h.from && k < h.to) return h } return null }
  /** A guess about somebody else still stands in the last steps. */
  get unsure() { return this.guesses.length > 0 }

  // ---- Going on -------------------------------------------------------------------------------------

  /** Works out everything until this step. Returns whether the past has changed. */
  go(k: number): boolean {
    let changed = false
    // Away for too long: what happened in between is only known to the others.
    if (k - this.now > RING - 8) { this.oldest = this.gap = k; this.now = k; this.save(k); this.dirty = Infinity; return true }
    if (k - this.now > 20) this.gap = k
    this.keeps()
    for (const g of this.guesses) if (g.k <= this.to.heard(g.seat) - LATE || g.k < this.now - 90) this.dirty = Math.min(this.dirty, g.k - 1)
    if (this.dirty < this.now && this.has(this.dirty)) {
      changed = true; this.live = false
      this.load(this.dirty)
      this.guesses = this.guesses.filter((g) => g.k <= this.dirty)
      for (let i = this.dirty; i < this.now; i++) { this.next(i); this.again++ }
    }
    this.dirty = Infinity
    this.live = true
    while (this.now < k) { this.next(this.now); this.now++; if (this.oldest < this.now - RING + 1) this.oldest = this.now - RING + 1 }
    this.live = false
    while (this.touches.length && this.touches[0]!.k < this.now - RING) this.touches.shift()
    return changed
  }
  /** Guesses about somebody who is silent, or whom this screen moves from now on, become touches like any other. The way of the ball stays as it is. */
  private keeps() {
    if (!this.guesses.some((g) => this.settles(g.seat))) return
    this.guesses = this.guesses.filter((g) => {
      if (!this.settles(g.seat)) return true
      if (g.t && !this.touches.some((t) => t.seat === g.seat && t.k === g.k)) { let i = this.touches.length; while (i > 0 && this.touches[i - 1]!.k > g.k) i--; this.touches.splice(i, 0, g.t) }
      return false
    })
  }
  private settles(seat: number) { return this.to.mine(seat) || this.now > this.to.heard(seat) + SILENT }
  /** From step k to the next one. */
  private next(k: number) {
    const to = k + 1, h = this.held(to), { p, v, w } = this
    if (h) { p.set(h.at.x, h.at.y, h.at.z); v.set(0, 0, 0); w.set(0, 0, 0); this.loose.clear(); this.save(to); return }
    this.fly(p, v, w, this.live)
    for (const t of this.touches) { if (t.k > to) break; if (t.k === to) this.fit(t) }
    for (const l of this.poses) if (l.k[((to % RING) + RING) % RING] === to) this.meet(l, to)
    const s = v.length(); if (s > this.o.most) v.multiplyScalar(this.o.most / s)
    // It has left my car after touches too small to be told one by one: this is where it is now.
    if (this.live) for (const [seat, at] of this.loose) if (to - at > 1) { this.loose.delete(seat); if (this.to.mine(seat) && !this.touches.some((t) => t.k > at)) this.says(seat, to, [v.x, v.y, v.z]) }
    this.save(to)
  }
  /** One step without anybody: gravity, walls, ground. */
  fly(p: THREE.Vector3, v: THREE.Vector3, w: THREE.Vector3, tell = false) {
    const { gravity, drag, radius } = this.o
    v.y -= gravity * TICK
    const keep = 1 - drag * TICK; v.x *= keep; v.y *= keep; v.z *= keep
    const parts = v.length() * TICK > radius * 0.5 ? 2 : 1, dt = TICK / parts
    for (let i = 0; i < parts; i++) {
      p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt
      this.walls(p, v, w, tell)
    }
  }
  /** Out of the walls and off them. */
  private walls(p: THREE.Vector3, v: THREE.Vector3, w: THREE.Vector3, tell: boolean) {
    const { walls, radius } = this.o
    // In a corner there are two walls.
    for (let n = 0; n < 2; n++) {
      let d: number
      if (walls) d = walls(p, A); else { if (!this.physics?.sphereContact(p, radius)) return; A.copy(this.physics.contactNormal); d = radius - this.physics.contactDepth }
      if (d >= radius) return
      p.addScaledVector(A, radius - d)
      this.strike(v, w, A, this.o.bounce, this.o.grip, tell ? p : null)
    }
  }
  private strike(v: THREE.Vector3, w: THREE.Vector3, n: THREE.Vector3, bounce: number, grip: number, tell: THREE.Vector3 | null) {
    const { radius, gravity, roll } = this.o, vn = v.dot(n)
    if (vn >= 0) return
    // Slowly it only comes to rest, or it would never stop hopping.
    const e = -vn < gravity * TICK * 6 ? 0 : bounce, j = -(1 + e) * vn
    v.addScaledVector(n, j)
    // Friction acts where it touches and turns the ball.
    M.crossVectors(w, n).multiplyScalar(-radius).add(v); M.addScaledVector(n, -M.dot(n))
    const slip = M.length()
    if (slip > 1e-4) { const pull = Math.min(grip * j + (e === 0 ? grip * gravity * TICK : 0), slip * (2 / 7)); M.multiplyScalar(-pull / slip); v.add(M); w.add(R.crossVectors(n, M).multiplyScalar(-2.5 / radius)) }
    if (e === 0) { const keep = 1 - roll * TICK; v.x *= keep; v.z *= keep; w.multiplyScalar(keep) }
    if (tell && j > 1.5) this.to.wall(Z.copy(tell).addScaledVector(n, -radius), n, j)
  }

  /**
   * A touch goes into the line. Where the ball is as its owner saw it, it is as he says. Is it somewhere near, because somebody
   * else was quicker, his push is added to what is there. Is it far away, he has not hit it.
   */
  private fit(t: Touch) {
    const { p, v, w } = this, far = Math.hypot(p.x - t.p[0]!, p.y - t.p[1]!, p.z - t.p[2]!), other = Math.hypot(v.x - t.u[0]!, v.y - t.u[1]!, v.z - t.u[2]!)
    t.missed = false
    if (far < 0.6 && (t.kick || other < 4)) { p.set(t.p[0]!, t.p[1]!, t.p[2]!); v.set(t.v[0]!, t.v[1]!, t.v[2]!); w.set(t.w[0]!, t.w[1]!, t.w[2]!) }
    else if (far < this.o.radius + 1.6) { if (t.kick) v.set(t.v[0]!, t.v[1]!, t.v[2]!); else this.join(t.u, t.v); w.set(t.w[0]!, t.w[1]!, t.w[2]!) }
    else t.missed = true
  }
  /**
   * A push is added to a ball that already has another one. u, to: its speed before and after for whoever has made it. Two pushes
   * against each other stop the ball, two in the same direction are not twice as fast.
   */
  private join(u: readonly number[], to: readonly number[]) {
    const { v } = this, x = to[0]! - u[0]!, y = to[1]! - u[1]!, z = to[2]! - u[2]!, l = Math.hypot(x, z) || 1, up = v.y - u[1]!
    const along = ((v.x - u[0]!) * x + (v.z - u[2]!) * z) / l, share = clamp((l - Math.max(0, along)) / l)
    v.x += x * share; v.z += z * share
    v.y = u[1]! + (up * y > 0 ? (Math.abs(y) > Math.abs(up) ? y : up) : up + y) + clamp(-along, 0, l) * SQUEEZE
  }

  /** Somebody stands where the ball is. */
  private meet(l: Poses, k: number) {
    const own = this.to.mine(l.seat)
    // pushed: this is still the same hit. rival: somebody else hits it as well. base: its speed before he did, when that was just now.
    let near = Infinity, pushed = false, rival = false, base: number[] | null = null, first = Infinity
    const other = (at: number, u: number[], push: number) => { if (at > k || at <= k - SAME || push < HIT) return; rival = true; if (at > k - TOGETHER && at < first) { first = at; base = u } }
    for (let i = this.touches.length - 1; i >= 0; i--) {
      const t = this.touches[i]!, push = Math.hypot(t.v[0]! - t.u[0]!, t.v[1]! - t.u[1]!, t.v[2]! - t.u[2]!)
      if (t.k < k - 16) break
      if (t.seat !== l.seat) { if (!t.missed) other(t.k, t.u, push); continue }
      if (t.k === k) return
      near = Math.min(near, own ? Math.abs(t.k - k) : t.k >= k - SAME ? 0 : 99)
      if (Math.abs(t.k - k) < SAME && push > HIT) pushed = true
    }
    for (const g of this.guesses) if (g.seat !== l.seat) other(g.k, g.u, g.push); else if (g.k < k && g.k > k - SAME && g.push > HIT) pushed = true
    // Between two cars it would be thrown to and fro in every step, on each screen in another way. The first hit of each counts.
    if (pushed && rival) return
    // Too long ago to say anything new about it: the others only know the touches that were told.
    if (own && k < this.now - PAST) return
    // What somebody else did in a step we have heard of he has said himself.
    if (!own && (k <= this.to.heard(l.seat) - LATE || k > this.to.heard(l.seat) + SILENT || k < this.now - 90 || near < SAME)) return
    const j = (((k % RING) + RING) % RING) * P, d = l.d, { p, v, w, o } = this, less = own ? 0 : 0.12
    const hx = l.half.x - less, hy = l.half.y - less, hz = l.half.z - less, reach = o.radius + Math.hypot(hx, hy, hz)
    C.set(d[j]!, d[j + 1]!, d[j + 2]!); F.copy(p).sub(C)
    if (F.lengthSq() > reach * reach) return
    Q.set(d[j + 3]!, d[j + 4]!, d[j + 5]!, d[j + 6]!)
    L.copy(F).applyQuaternion(Z4.copy(Q).conjugate())
    const cx = clamp(L.x, -hx, hx), cy = clamp(L.y, -hy, hy), cz = clamp(L.z, -hz, hz)
    M.set(L.x - cx, L.y - cy, L.z - cz)
    let dist = M.length()
    if (dist >= o.radius) return
    // Its middle is inside the box: out by the way it came from the middle.
    if (dist < 1e-4) { M.copy(L).normalize(); dist = 0 } else M.multiplyScalar(1 / dist)
    const n = NN.copy(M).applyQuaternion(Q)
    // The place on the box that touches, and how fast it moves there.
    R.set(cx, cy, cz).applyQuaternion(Q); W.set(d[j + 10]!, d[j + 11]!, d[j + 12]!).cross(R); W.x += d[j + 7]!; W.y += d[j + 8]!; W.z += d[j + 9]!
    const was = [p.x, p.y, p.z, v.x, v.y, v.z, w.x, w.y, w.z], before = (base as number[] | null) ?? was.slice(3, 6)
    if (base) v.fromArray(before)
    const rx = v.x - W.x, ry = v.y - W.y, rz = v.z - W.z, vn = rx * n.x + ry * n.y + rz * n.z, deep = o.radius - dist
    p.addScaledVector(n, deep)
    if (vn < 0) {
      const slow = -vn < 1.2, take = -(1 + (slow ? 0 : o.hit.bounce)) * vn * (slow ? 1 : o.hit.mass)
      v.addScaledVector(n, take)
      // Friction: a ball on the roof goes along.
      R.crossVectors(w, n).multiplyScalar(-o.radius); R.x += v.x - W.x; R.y += v.y - W.y; R.z += v.z - W.z; R.addScaledVector(n, -R.dot(n))
      const slip = R.length()
      if (slip > 1e-4) { const pull = Math.min(0.3 * take, slip * (2 / 7)); R.multiplyScalar(-pull / slip); v.add(R); w.add(L.crossVectors(n, R).multiplyScalar(-2.5 / o.radius)) }
      if (!slow && !pushed) {
        // More than physics gives, away from the car and rather flat, so that whoever aims his car aims the ball. Once for one hit:
        // a ball that is held between two cars would get it again in every step, and shoot out faster than anybody can hit it.
        F.y *= o.hit.lift; F.normalize(); L.set(0, 0, 1).applyQuaternion(Q); F.addScaledVector(L, -0.3 * F.dot(L)).normalize()
        const speed = Math.hypot(rx, ry, rz)
        v.addScaledVector(F, -vn * o.hit.push * clamp(1.15 - speed / 110, 0.55, 1.1) * o.hit.strength(l.seat))
      }
    }
    // Between car and wall there is no room: then the car has to give way.
    let stuck = 0
    if (o.walls) { const free = o.walls(p, A); if (free < o.radius) { p.addScaledVector(A, o.radius - free); const into = v.dot(A); if (into < 0) v.addScaledVector(A, -into); stuck = Math.max(0, (o.radius - free) * -A.dot(n)) } }
    const s = v.length(); if (s > o.most) v.multiplyScalar(o.most / s)
    const force = Math.max(0, -vn)
    if (!own) {
      if (force > 0.5) { this.guesses.push({ seat: l.seat, k, u: before, push: Math.hypot(v.x - before[0]!, v.y - before[1]!, v.z - before[2]!), t: { k, seat: l.seat, p: [p.x, p.y, p.z], u: before, v: [v.x, v.y, v.z], w: [w.x, w.y, w.z], kick: false, missed: false } }); if (this.live && force > 1.2) this.tells(l.seat, k, p, n, force, false) }
      if (base) { const to = v.toArray(); v.fromArray(was, 3); this.join(before, to) }
      return
    }
    if (this.live) this.to.back(l.seat, n, force, stuck)
    // Every hit is told. While the ball lies on a car or is pushed, only now and then: in between it hardly moves.
    if (vn < 0 && (force > 1.2 || k - (this.told.get(l.seat) ?? -99) >= 6)) {
      const t = this.says(l.seat, k, before)
      this.loose.delete(l.seat)
      // Both have hit the ball as it was before. What comes out of it is worked out in the same way as everywhere else.
      if (base) { p.fromArray(was); v.fromArray(was, 3); w.fromArray(was, 6); this.fit(t) }
    } else { if (base) v.fromArray(was, 3); if (this.live) this.loose.set(l.seat, k) }
    if (force > 1.2) this.tells(l.seat, k, p, n, force, true)
  }
  /** A touch of my own as it stands now: into the line, and to the others. */
  private says(seat: number, k: number, before: number[]) {
    const { p, v, w } = this
    this.told.set(seat, k)
    p.set(f(p.x), f(p.y), f(p.z)); v.set(f(v.x), f(v.y), f(v.z)); w.set(f(w.x), f(w.y), f(w.z))
    const t: Touch = { k, seat, p: [p.x, p.y, p.z], u: before.map(f), v: [v.x, v.y, v.z], w: [w.x, w.y, w.z], kick: false, missed: false }
    let i = this.touches.length; while (i > 0 && this.touches[i - 1]!.k > k) i--
    this.touches.splice(i, 0, t)
    this.to.tell(t)
    return t
  }
  private tells(seat: number, k: number, p: THREE.Vector3, n: THREE.Vector3, force: number, sure: boolean) {
    if (k - (this.shown.get(seat) ?? -99) < 5) return
    this.shown.set(seat, k); this.to.hit({ seat, k, at: Z.copy(p).addScaledVector(n, -this.o.radius), n, force, sure })
  }
  /** The word of a touch is here. Whoever has seen the guess has heard the bang already. */
  heardOf(t: Touch) {
    const force = Math.hypot(t.v[0]! - t.u[0]!, t.v[1]! - t.u[1]!, t.v[2]! - t.u[2]!)
    if (force < 1.6 || Math.abs(t.k - (this.shown.get(t.seat) ?? -99)) < 24) return
    this.shown.set(t.seat, t.k); NN.set(t.v[0]! - t.u[0]!, t.v[1]! - t.u[1]!, t.v[2]! - t.u[2]!).normalize()
    this.to.hit({ seat: t.seat, k: t.k, at: Z.set(t.p[0]!, t.p[1]!, t.p[2]!).addScaledVector(NN, -this.o.radius), n: NN, force: force * 0.7, sure: true })
  }
  /** Another speed right now, by a kick. */
  kick(seat: number, v: V3, spin: V3) {
    const { p, v: old, w } = this, t: Touch = { k: this.now, seat, p: [f(p.x), f(p.y), f(p.z)], u: [f(old.x), f(old.y), f(old.z)], v: [f(v.x), f(v.y), f(v.z)], w: [f(spin.x), f(spin.y), f(spin.z)], kick: true, missed: false }
    const s = Math.hypot(...t.v as [number, number, number]); if (s > this.o.most) t.v = t.v.map((x) => f((x * this.o.most) / s))
    p.set(t.p[0]!, t.p[1]!, t.p[2]!); old.set(t.v[0]!, t.v[1]!, t.v[2]!); w.set(t.w[0]!, t.w[1]!, t.w[2]!); this.save(this.now)
    const at = this.touches.findIndex((x) => x.seat === seat && x.k === t.k); if (at >= 0) this.touches.splice(at, 1)
    this.touches.push(t); this.to.tell(t)
    this.tells(seat, t.k, p, NN.set(v.x, v.y, v.z).normalize(), s, true)
  }
}
const Z4 = new THREE.Quaternion(), NN = new THREE.Vector3()
