import * as THREE from 'three'
import { BallLine, TICK, type LineOptions, type Solid, type Touch, type V3 } from './ball-line'
import { Score, type GoalPlace, type GoalTold, type ScoreOptions } from './goals'
import { toVec, type Vec3 } from './math'
import { Vehicle, type Player } from './players'
import type { Room, SeatX } from './room'
import { Reader, Writer } from './wire'

// One ball for everybody in a match: ctx.room.ball(). Everybody sees it in the same place and can hit it at once, also with
// 150 ms between two people. How that works stands in ball-line.ts. This file is what a game sees, the picture, and what
// goes over the wire: a touch by whoever hits it, and once in a while the settled ball of 0.6 s ago by the host.

/** A thing that is not a box as long as a car says itself what it is. */
export interface HasSolid { solid?: Solid; /** The ball pushes back. force: m/s. stuck: metres it could not give way. */ struck?(n: THREE.Vector3, force: number, stuck: number): void }
/** One hit, the moment it happens on this screen. */
export interface BallHit { by: SeatX; at: THREE.Vector3; /** Away from whoever hit it. */ normal: THREE.Vector3; /** Metres a second between the two. */ force: number; /** Else it is a guess about somebody else, right nearly always. */ sure: boolean }
export interface SharedBallOptions extends LineOptions {
  at?: Vec3
  /** Its picture. The engine moves and turns it. */ mesh?: THREE.Object3D
  /** Where it counts. With goals the engine keeps the score, the clock, kick-offs, halves and overtime. */ goals?: GoalPlace[]
  /** false: this game never calls kick(), so nobody else's word of a kick is believed. Or a function that says whether by could reach the ball there. from: where he stood then on this screen. late: steps, at most 12, by which that is a guess. */ kicks?: boolean | ((by: SeatX, at: readonly number[], from: { x: number; y: number; z: number }, late: number) => boolean)
  onHit?(h: BallHit): void
  onWall?(at: THREE.Vector3, normal: THREE.Vector3, force: number): void
}
/** Steps behind now in which everything has been heard. The host sends the ball from there. */
const SETTLED = 36
/** Later than this after it happened no touch counts, on no screen. Steps between the hit and the clock of the program. */
const TOO_LATE = 24

export class SharedBall {
  /** Where it is, how fast, and its spin. To look at only: kick() and place() change it. */
  readonly position: THREE.Vector3; readonly velocity: THREE.Vector3; readonly spin: THREE.Vector3
  readonly radius: number
  readonly line: BallLine
  /** Goals, clock and kick-off. null in a game without goals. */
  readonly score: Score | null
  readonly mesh: THREE.Object3D | null
  /** Where it is drawn, minus where it is. */
  readonly off = new THREE.Vector3(); private readonly drift = new THREE.Vector3()
  /** For tests: the largest jump of the picture that had to be smoothed, how far the host was from this screen, and touches that were not believed. */
  readonly seen = { jump: 0, drift: 0, refused: 0, sent: 0 }
  /** Until this step a goal is not to be believed: the host has moved the ball without a reason this screen knows. */
  doubt = -1
  private readonly spot = new THREE.Vector3(); private ahead_: { k: number; p: THREE.Vector3[] } = { k: -99, p: [] }
  private body: Solid = { p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3(), w: new THREE.Vector3(), half: { x: 1, y: 0.6, z: 2 } }
  private many = new Map<number, number[]>(); private strange = 0; private echo: Touch[] = []

  constructor(private readonly room: Room, readonly id: number, readonly o: SharedBallOptions) {
    const { ctx } = room
    toVec(o.at ?? [0, o.radius, 0], this.spot)
    this.radius = o.radius; this.mesh = o.mesh ?? null
    this.line = new BallLine(o, {
      mine: (n) => { const s = room.seatAt(n); return !!s && room.mine(s) },
      heard: (n) => { const s = room.seatAt(n); return !s ? 0 : Math.floor(s.heard / TICK + 0.01) },
      hit: (h) => { const by = room.seatAt(h.seat); if (by && !room.quiet) o.onHit?.({ by, at: h.at, normal: h.n, force: h.force, sure: h.sure }) },
      tell: (t) => this.tell(t),
      back: (n, dir, force, stuck) => (room.seatAt(n)?.player as HasSolid | null)?.struck?.(dir, force, stuck),
      wall: (at, n, force) => { if (!room.quiet) o.onWall?.(at, n, force) },
    }, ctx.physics)
    this.position = this.line.p; this.velocity = this.line.v; this.spin = this.line.w
    this.line.begin(this.step_, this.spot)
    if (this.mesh) { if (!this.mesh.parent) ctx.scene.add(this.mesh); this.mesh.position.copy(this.spot); ctx.smooth(this.mesh) }
    this.score = o.goals?.length ? new Score(room, this, o.goals) : null
  }
  /** The picture is where the ball is, without coming over to it. */
  still() { this.off.set(0, 0, 0); this.drift.set(0, 0, 0) }
  /** The step of the match clock now. */
  get step_() { return Math.floor(this.room.ctx.time.now / TICK + 0.01) }
  get speed() { return this.velocity.length() }
  /** The middle, where it lies at a kick-off. */
  get home() { return this.spot }
  /** It stands between the eye and this place, so a name over somebody behind it would read like the name of the ball. */
  hides(eye: V3, at: V3) {
    const c = this.mesh?.position ?? this.position, x = at.x - eye.x, y = at.y - eye.y, z = at.z - eye.z, l = x * x + y * y + z * z || 1, t = ((c.x - eye.x) * x + (c.y - eye.y) * y + (c.z - eye.z) * z) / l
    return t > 0 && t < 1 && Math.hypot(eye.x + x * t - c.x, eye.y + y * t - c.y, eye.z + z * t - c.z) < this.radius * 1.15
  }
  /** Lies still for a kick-off, and nobody can hit it. */
  get held() { return this.line.held(this.line.now) !== null }
  /** Who has hit it last, and whoever hit it before him. */
  get last(): SeatX | null { return this.touchedBy(this.line.now)[0] ?? null }
  /** Everybody who has touched it in the last seconds, the newest first and nobody twice in a row. */
  touchedBy(k: number, seconds = 4): SeatX[] {
    const out: SeatX[] = [], from = this.line.holds.at(-1)?.to ?? -1
    for (let i = this.line.touches.length - 1; i >= 0; i--) { const t = this.line.touches[i]!, s = this.room.seatAt(t.seat); if (t.k > k || t.missed || !s) continue; if (t.k < k - seconds * 60 || t.k < from) break; if (out.at(-1) !== s) out.push(s) }
    return out
  }

  /** Begins a match with goals: kick-off, clock, everything. In startRun, and alone again whenever the next match begins. */
  start(o: ScoreOptions = {}) { if (!this.score) throw new Error('ctx.room.ball({ goals }) needs goals before start()'); this.score.begin(o) }
  /** Sends it off with this speed, for somebody on foot or a special move. by: whoever does it, yourself when left out. Only by his own screen, elsewhere it does nothing. */
  kick(v: Vec3 | V3, o: { by?: SeatX; spin?: Vec3 | V3 } = {}) {
    const by = o.by ?? this.room.me
    if (this.held || !this.room.mine(by) || !this.room.acts) return
    this.line.kick(by.n, toVec(v as Vec3, S), toVec((o.spin ?? [0, 0, 0]) as Vec3, U))
  }
  /** It lies here from now on until so many seconds of the match clock. Every screen has to say so: in startRun, in room.on or in a shared call. */
  place(at: Vec3 | V3, until = 0) { toVec(at as Vec3, S); const k = this.step_; this.line.hold(k, Math.max(k + 1, Math.ceil(until / TICK)), S) }
  /** Where it will be in so many seconds, when nobody touches it. Up to 4 seconds, for computers and for a mark on the ground. */
  ahead(seconds: number, out = new THREE.Vector3()) {
    const a = this.ahead_, { line } = this
    if (line.now - a.k >= 6 || line.now < a.k) {
      a.k = line.now; S.copy(line.p); U.copy(line.v); X.copy(line.w)
      for (let i = 0; i <= 40; i++) { (a.p[i] ??= new THREE.Vector3()).copy(S); if (i < 40) for (let n = 0; n < 6; n++) line.fly(S, U, X) }
    }
    const t = Math.max(0, Math.min(39.99, (seconds + (line.now - a.k) * TICK) * 10)), i = Math.floor(t)
    return out.lerpVectors(a.p[i]!, a.p[i + 1]!, t - i)
  }

  // ---- For the room ------------------------------------------------------------------------------

  private solidOf(p: Player): Solid {
    const own = (p as HasSolid).solid
    if (own) return own
    const b = this.body
    b.v.copy(p.velocity); b.w.set(0, 0, 0); b.q.setFromAxisAngle(UP, p.yaw)
    if (p instanceof Vehicle) { b.half.x = 0.95; b.half.y = 0.6; b.half.z = 2.1; b.p.copy(p.position); b.p.y += 0.65 } else { b.half.x = b.half.z = p.radius; b.half.y = p.height / 2; b.p.copy(p.position); b.p.y += p.height / 2 }
    return b
  }
  /** Where somebody was in this step. ago: steps before now. */
  note(s: SeatX, ago = 0) { const p = s.player; if (p && !p.dead && !s.gone && !s.out) this.line.note(s.n, this.step_ - ago, this.solidOf(p)) }
  /** Once an update, after everybody has moved. */
  step() {
    const { line, room } = this, to = this.step_
    for (const s of room.seats) if (s.player) this.note(s)
    P0.copy(line.p)
    const was = line.now
    // The clock has jumped: nobody can have stood in between.
    const changed = line.go(to)
    if (changed) {
      // The picture takes the new way at once and comes over to it within a quarter of a second. It begins slowly: often the word
      // of one hit comes a moment after the word of another one, and half a truth should not be seen.
      let steps = to - was; P1.copy(line.p); if (steps > 0 && line.has(was)) line.was(was, P1); else steps = 0
      this.off.add(P0).sub(P1)
      const jump = this.off.length()
      if (jump > 26 || line.held(to) || line.held(was)) this.still(); else if (jump > this.seen.jump) this.seen.jump = jump
    }
    if (this.off.lengthSq() + this.drift.lengthSq() > 1e-6) {
      const w = 14, dt = TICK * Math.max(1, to - was), e = Math.exp(-w * dt)
      S.copy(this.drift).addScaledVector(this.off, w)
      this.off.addScaledVector(S, dt).multiplyScalar(e); this.drift.addScaledVector(S, -w * dt).multiplyScalar(e)
    }
    this.strange = Math.max(0, this.strange - TICK * 0.5)
    this.score?.step()
    const m = this.mesh
    if (m) { m.position.copy(line.p).add(this.off); const w = line.w.length(); if (w > 0.01) m.quaternion.premultiply(Q.setFromAxisAngle(S.copy(line.w).multiplyScalar(1 / w), w * TICK)) }
  }

  // ---- Over the wire ---------------------------------------------------------------------------------

  private tell(t: Touch) {
    const { room } = this
    if (room.solo) return
    this.seen.sent++; this.echo.push(t); if (this.echo.length > 60) this.echo.shift()
    room.tellBall(t.seat, (w) => { w.u8(this.id | (t.kick ? 128 : 0)).u32(t.k); for (const l of [t.p, t.u, t.v, t.w]) w.f32(l[0]!).f32(l[1]!).f32(l[2]!) })
  }
  static read(r: Reader) { const b = r.u8(), k = r.u32(), three = () => [r.f32(), r.f32(), r.f32()]; return { id: b & 127, t: { k, p: three(), u: three(), v: three(), w: three(), kick: b > 127 } } }
  /** Somebody has hit it, and the program has written its clock on it. Every screen comes to the same answer. */
  hear(seat: number, raw: Omit<Touch, 'seat' | 'missed'>, came: number, own: boolean) {
    const { line } = this, late = came / 1000 / TICK - raw.k
    if (own) { const i = this.echo.findIndex((t) => t.k === raw.k && t.seat === seat); if (i >= 0) this.echo.splice(i, 1); if (late > TOO_LATE) line.remove(seat, raw.k); return }
    if (late > TOO_LATE || late < -12 || !this.believes(seat, raw, late)) { this.seen.refused++; return }
    const t: Touch = { ...raw, seat, missed: false }
    line.add(t); line.heardOf(t)
  }
  /** What a changed browser cannot do: hit it from afar, harder than anybody can, or all the time. */
  private believes(seat: number, t: Omit<Touch, 'seat' | 'missed'>, late: number) {
    const { most } = this.line.o, l = this.many.get(seat) ?? []
    while (l.length && l[0]! < t.k - 60) l.shift()
    this.many.set(seat, l); l.push(t.k)
    if (l.length > (t.kick ? 40 : 24) || (t.kick && this.o.kicks === false) || Math.hypot(...t.v as [number, number, number]) > most * 1.01 || Math.hypot(...t.w as [number, number, number]) > (most / this.radius) * 4) return false
    // Honest hits stay far below this. Whoever stands beside the ball cannot shoot it.
    if (!t.kick && Math.hypot(...t.v as [number, number, number]) > this.line.reachable(seat, t.k)) return false
    if (t.kick && typeof this.o.kicks === 'function') { const by = this.room.seatAt(seat), from = this.line.stood(seat, t.k); if (by && from) return this.o.kicks(by, t.p, from, Math.min(12, Math.max(0, late))) }
    const far = this.line.distance(seat, t.k, t.p)
    // Where he is on this screen is a guess of up to 150 ms.
    return far < 0 || far < this.radius + 4 + Math.min(12, Math.max(0, late)) * 0.6
  }
  /** The host: the ball as it was when everything about it had been heard. */
  pack(w: Writer) {
    const { line } = this, k = Math.max(line.now - SETTLED, line.gap)
    w.u8(line.has(k) ? 1 : 0)
    if (line.has(k)) { w.u32(k); for (const x of line.state(k)) w.f32(x) }
  }
  static skip(r: Reader): { k: number; s: number[] } | null { return r.u8() ? { k: r.u32(), s: Array.from({ length: 9 }, () => r.f32()) } : null }
  /** What the host says. Two screens that have heard the same are already there, so this is for whoever has just come or missed something. */
  settled(m: { k: number; s: number[] }) {
    const { line } = this, fresh = line.now - line.gap < 90, off = line.settle(m.k, m.s)
    if (!off) return
    if (off > this.seen.drift && !fresh) this.seen.drift = off
    if (fresh) return
    this.strange += off
    if (this.strange > 2.5) this.doubt = line.now + 150
  }
  /** Points of the word of a goal. */
  goal(from: SeatX, g: GoalTold) { this.score?.told(from, g) }
}
const S = new THREE.Vector3(), U = new THREE.Vector3(), X = new THREE.Vector3(), P0 = new THREE.Vector3(), P1 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion()
