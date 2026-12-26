import * as THREE from 'three'
import type { Character } from './character'
import { angleDelta, clamp, damp, dampAngle } from './math'
import type { Mob } from './mobs'
import { Player, type HurtOptions } from './players'
import type { SeatX } from './room'
import type { Ctx } from './types'

// The bodies of the others in a room: where they were a moment ago, on a smooth curve, and the computer players on foot
// that the host moves like a second body of his own.

/** One place somebody has told, at the match clock t in seconds. */
export interface Sample { t: number; p: THREE.Vector3; v: THREE.Vector3; yaw: number; pitch: number; grounded: boolean }

/** How far back the picture of one sender is. What 80% of his packets need, plus one gap. It moves a millisecond a frame, so nobody sees it. */
export class Late {
  private list: number[] = []; private last = 0; private gap = 0.07; private now_ = 0
  /** Seconds. */
  value = 0
  heard(delay: number, t: number) {
    if (!this.list.length) this.value = Math.min(0.9, delay + 0.14)
    else if (t > this.last) this.gap += (Math.min(0.5, t - this.last) - this.gap) * 0.1
    this.last = Math.max(this.last, t)
    this.list.push(delay); if (this.list.length > 150) this.list.shift()
    this.now_ = this.want()
  }
  private want() { const l = [...this.list].sort((a, b) => a - b); return Math.min(0.9, l[Math.floor((l.length - 1) * 0.8)]! + Math.min(0.12, this.gap) + 0.01) }
  step() { this.value += clamp(this.now_ - this.value, -0.001, 0.002) }
}

const A = new THREE.Vector3(), B = new THREE.Vector3()
/** The places of one body and the way between them. */
export class Track {
  private list: Sample[] = []
  add(s: Sample) {
    const l = this.list, last = l.at(-1)
    if (last && s.t <= last.t) return
    // Somebody who was put elsewhere does not slide there.
    if (last && last.p.distanceTo(s.p) > 3 + last.v.length() * (s.t - last.t) * 2) l.length = 0
    l.push(s); if (l.length > 24) l.shift()
  }
  clear() { this.list.length = 0 }
  get last() { return this.list.at(-1) ?? null }
  /** Every place told since then, oldest first. */
  since(t: number) { return this.list.filter((s) => s.t >= t).map((s) => s.p) }
  /** How it was at t. false: nothing is known yet. */
  at(t: number, out: { position: THREE.Vector3; velocity: THREE.Vector3; yaw: number; pitch: number; grounded: boolean }): boolean {
    const l = this.list
    if (!l.length) return false
    let i = l.length - 1
    while (i > 0 && l[i]!.t > t) i--
    const a = l[i]!, b = l[i + 1]
    if (i > 2) l.splice(0, i - 2)
    out.grounded = a.grounded
    if (!b || t <= a.t) {
      // Nothing new has come: 0.2 seconds further with the last speed, then it stands.
      const on = b ? 0 : clamp(t - a.t, 0, 0.2), go = b || t - a.t < 0.2
      out.position.copy(a.p).addScaledVector(a.v, on); if (go) out.velocity.copy(a.v); else out.velocity.set(0, 0, 0)
      out.yaw = a.yaw; out.pitch = a.pitch
      return true
    }
    const d = b.t - a.t, k = (t - a.t) / d, k2 = k * k, k3 = k2 * k
    out.position.copy(a.p).multiplyScalar(2 * k3 - 3 * k2 + 1).addScaledVector(b.p, 3 * k2 - 2 * k3).addScaledVector(A.copy(a.v).multiplyScalar(d), k3 - 2 * k2 + k).addScaledVector(B.copy(b.v).multiplyScalar(d), k3 - k2)
    out.velocity.lerpVectors(a.v, b.v, k)
    out.yaw = a.yaw + angleDelta(a.yaw, b.yaw) * k; out.pitch = a.pitch + (b.pitch - a.pitch) * k
    return true
  }
}

/** Another person or a computer on foot. It has everything a Player has, so enemies hunt it like you. */
export class Remote extends Player {
  readonly track = new Track()
  override readonly body: Character
  /** To fight, it is an enemy whose movement comes from the wire. */
  foe: Mob | null = null
  /** Seen at least once. */
  seen = false
  /** Of what it holds, and how often it has fired. */
  held = -1; shots = -1
  /** What its hands do: raise 0 gun down, 1 ready, 2 at the eye. acts counts reloads, strikes and throws, act is the last kind of them. */
  readonly pose = { raise: 1, slide: false, act: 0, acts: 0 }
  /** Shots (-1) and other moves that were told and wait until the picture of this person has got there. */
  readonly due: { t: number; act: number }[] = []
  /** Match clock of the newest packet about its hands. */
  told = 0
  /** When this browser has said that it fell. */
  falls = -9
  /** Beaten, and what it held lies on the ground. */
  bare = false
  /** Seconds since it was hit. */
  quiet_ = 9
  /** The last person who hit it, by seat. -1: only computers so far. */
  hitBy_ = -1
  readonly mind: { step(dt: number): void } | null
  constructor(ctx: Ctx, readonly seat: SeatX, body: Character, like: Player) {
    super(ctx, { radius: like.radius, height: like.height, health: like.maxHealth, at: like.position, regen: (like as unknown as { regen: number }).regen }, 0.4, 1.8)
    this.body = body; this.showHealth = false
    this.mind = ctx.room.thinker?.(seat, this) ?? ctx.room.look.mind?.(this) ?? new Mind(ctx, this)
    body.object.visible = false
  }
  private get room() { return this.ctx.room }
  /** Who owns it feels the blow. The owner's own browser decides whether it counts. */
  override hurt(amount: number, o: HurtOptions = {}) { this.room.blow(this.seat, amount, { ...o, by: undefined }); return false }
  override heal(amount: number) { if (this.room.mine(this.seat)) this.health = Math.min(this.maxHealth, this.health + amount) }
  protected step() {}
  frame() {}
  /** Shows it as it was `late` seconds ago, or moves it when this browser runs it. */
  show(dt: number) {
    const { room, seat, body } = this
    if (seat.gone || (!this.seen && !room.mine(seat))) { body.object.visible = false; this.collider.enabled = false; if (this.foe) this.foe.collider.enabled = false; return }
    this.prev.copy(this.position)
    const then = this.ctx.time.now - room.lateOf(seat)
    this.quiet_ += dt
    // Nobody else counts it down for a computer. It would come back once and then never be hit again.
    if (seat.bot && room.mine(seat)) this.safe = Math.max(0, this.safe - dt)
    if (room.mine(seat) && seat.bot) { this.seen = true; this.due.length = 0; if (!this.dead) { this.mind!.step(dt); if (this.regen > 0 && this.quiet_ > 5) this.health = Math.min(this.maxHealth, this.health + this.regen * dt) } else this.velocity.set(0, 0, 0); this.track.clear() }
    else if (!this.track.at(then, this)) { this.velocity.set(0, 0, 0) }
    if (this.dead) { this.velocity.set(0, 0, 0); this.due.length = 0 }
    const low = body.crouch * this.height
    this.eye.copy(this.position).setY(this.position.y + this.height * 0.88 - low * 0.32)
    this.forward.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch))
    body.object.visible = true
    body.grounded = this.grounded; body.rise = this.velocity.y; body.aimPitch = this.pitch
    room.look.stance?.(this, this.pose.raise)
    if (this.foe) { this.foe.collider.enabled = !this.dead; this.foe.collider.height = this.height - low * 0.3; if (this.foe.head) this.foe.head.enabled = !this.dead; this.collider.enabled = false; this.foe.follow(this.position, this.velocity, this.yaw, dt) }
    else { body.object.position.copy(this.position); body.object.rotation.y = this.yaw; body.move(this.velocity.x, this.velocity.z); body.update(dt); this.collider.enabled = !this.dead; this.syncCollider() }
    // Shown when his picture has got there, so the flash is where his gun is and the line goes where he looks.
    while (this.due.length && this.due[0]!.t <= then) { const { act } = this.due.shift()!; if (act < 0) room.shown(this, 30); else room.acted(this, act) }
  }
  fall() { if (this.dead) return; this.dead = true; this.health = 0; if (this.foe) this.foe.dead = true; this.body.play('death', { fade: 0.08 }) }
  rise(health = 1) { this.dead = false; this.health = this.maxHealth * health; if (this.foe) { this.foe.dead = false; this.foe.health = this.foe.maxHealth }; this.body.stop() }
  override dispose() { super.dispose(); if (!this.foe) this.body.dispose() }
}

/** Whom a computer stays with and helps up: people, and in a format everybody of its own side who is still in it. */
export const friendly = (ctx: Ctx, me: SeatX, s: SeatX) => (ctx.room.way === 'team' ? s.there : s !== me && s.side === me.side && !s.out && !s.gone && (s.there || s.down >= 0))
const D = new THREE.Vector3(), E = new THREE.Vector3()
/** Walks to the others, keeps its distance, shoots at what it sees, with pauses and mistakes. Only the host runs it. */
export class Mind {
  private wait = 1; private rest = 0; private side = 1; private turn = 0; private to: THREE.Vector3 | null = null; private stuck = 0
  constructor(private ctx: Ctx, private me: Remote) {}
  step(dt: number) {
    const { me, ctx } = this, { room } = ctx, p = me.position, foe = this.prey(), mate = room.mends ? this.mate() : null
    this.wait -= dt; this.rest -= dt; this.turn -= dt
    D.set(0, 0, 0)
    if (this.turn <= 0) { this.turn = 1.5 + Math.random() * 2; this.side = -this.side }
    const zone = room.zone, out = zone && Math.hypot(p.x - zone.x, p.z - zone.z) > zone.r * 0.85
    if (out) this.go(zone)
    else if (mate?.player?.dead) { if (this.go(mate.player.position) < 1.6) room.helps(me.seat, mate, dt) }
    else if (foe) {
      const at = foe.position, d = Math.hypot(at.x - p.x, at.z - p.z), want = 11
      if (d > want + 3) this.go(at); else { const x = (at.x - p.x) / (d || 1), z = (at.z - p.z) / (d || 1), k = d < want - 4 ? -1 : 0; D.set(x * k - z * this.side * 0.6, 0, z * k + x * this.side * 0.6) }
    } else if (mate) { if (Math.hypot(mate.player!.position.x - p.x, mate.player!.position.z - p.z) > 5) this.go(mate.player!.position) }
    else { if (!this.to || Math.hypot(this.to.x - p.x, this.to.z - p.z) < 1.5 || this.stuck > 1) { this.to = ctx.navGrid?.point(ctx.rng, { from: p, min: 6, max: 30 })?.clone() ?? E.set(p.x + Math.random() * 20 - 10, p.y, p.z + Math.random() * 20 - 10).clone(); this.stuck = 0 } this.go(this.to) }
    const v = me.velocity, speed = 4.6 * me.speedScale, x = p.x, z = p.z
    v.x = damp(v.x, D.x * speed, 8, dt); v.z = damp(v.z, D.z * speed, 8, dt); v.y -= ctx.physics.gravity * dt
    me.grounded = ctx.physics.moveCharacter(p, v, dt, { radius: me.radius, height: me.height, step: 0.5, grounded: me.grounded }).grounded
    if (Math.hypot(p.x - x, p.z - z) < Math.hypot(v.x, v.z) * dt * 0.25) this.stuck += dt
    if (p.y < -60) me.teleport(room.farPlace(me.seat))
    if (foe) { E.set(foe.position.x - p.x, foe.position.y + foe.height * 0.6 - me.eye.y, foe.position.z - p.z); me.yaw = dampAngle(me.yaw, Math.atan2(E.x, E.z), 7, dt); me.pitch = damp(me.pitch, Math.atan2(E.y, Math.hypot(E.x, E.z)), 7, dt); this.fire(foe) }
    else if (Math.hypot(v.x, v.z) > 0.4) { me.yaw = dampAngle(me.yaw, Math.atan2(v.x, v.z), 7, dt); me.pitch = damp(me.pitch, 0, 5, dt) }
  }
  private go({ x, z }: { x: number; z: number }) {
    const p = this.me.position, d = Math.hypot(x - p.x, z - p.z), nav = this.ctx.navGrid
    D.set((x - p.x) / (d || 1), 0, (z - p.z) / (d || 1))
    // The grid knows the ways to people. Everything else is a straight line, with a step aside where it does not go on.
    if (!(nav && this.ctx.room.leadsTo(p, x, z, D)) && this.stuck > 0.4) { const s = this.side; D.set(D.x * 0.4 - D.z * s, 0, D.z * 0.4 + D.x * s).normalize(); this.stuck -= 0.01 }
    return d
  }
  /** The person it stays with. Whoever is down comes first. */
  private mate(): SeatX | null {
    let best: SeatX | null = null, d = Infinity
    for (const s of this.ctx.room.seats) { const q = s.player; if (!q || !friendly(this.ctx, this.me.seat, s)) continue; const e = Math.hypot(q.position.x - this.me.position.x, q.position.z - this.me.position.z) - (q.dead ? 100 : 0); if (e < d) { d = e; best = s } }
    return best
  }
  private prey(): Player | Mob | null {
    const { me, ctx } = this, { room } = ctx, p = me.position
    let best: Player | Mob | null = null, d = 45
    const see = (q: Player | Mob, dead: boolean) => { if (dead) return; const e = Math.hypot(q.position.x - p.x, q.position.z - p.z); if (e < d) { d = e; best = q } }
    if (room.fights) { for (const s of room.seats) if (s !== me.seat && s.side !== me.seat.side && !s.gone && !s.out && s.player) see(s.player, s.player.dead) } else for (const m of ctx.mobs.list) if (!m.seat) see(m, m.dead)
    return best
  }
  private fire(foe: Player | Mob) {
    const { me, ctx } = this, { room } = ctx
    if (this.wait > 0 || (foe instanceof Player && foe.safe > 0)) return
    const eye = me.eye, aim = E.copy(foe.position).setY(foe.position.y + foe.height * 0.6), d = eye.distanceTo(aim)
    if (!ctx.physics.sees(eye, aim)) { this.wait = 0.3; return }
    if (this.rest < -1.4) this.rest = 0.9
    this.wait = this.rest > 0 ? 0.6 : 0.16
    if (this.rest > 0) return
    me.shots = (me.shots + 1) & 255
    room.shown(me, d)
    if (Math.random() < clamp(0.55 - d * 0.012, 0.12, 0.5)) { if (foe instanceof Player) { const s = room.seatOf(foe); if (s) room.blow(s, room.power, { from: p2(me), by: me.seat.n }) } else foe.hurt(room.power * 1.4, { from: p2(me), by: me.seat.n }) }
  }
}
const p2 = (r: Remote) => ({ x: r.position.x, z: r.position.z })
