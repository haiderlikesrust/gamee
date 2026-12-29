import * as THREE from 'three'
import { angleDelta, clamp, damp } from '../engine/math'
import type { Remote } from '../engine/mate'
import { Player } from '../engine/players'
import type { SeatX } from '../engine/room'
import type { Ctx } from '../engine/types'
import { GUN_STATS, type GunStats } from './recoil'
import { Rival, noises, rivals, type Prey, type RivalOptions } from './rival'
import { glide, OPENS, type Flight } from './parachute'
import { wide, type WideRoute, type Wide } from './wide'

// The computer that takes an empty place on a wide land. It fights like a Rival and knows more about everything
// else: it leaves the aircraft over a place it has picked, comes down there with nothing in its hands, searches
// what lies around, puts on armour, treats itself where nobody sees it, starts early enough for the ring, goes
// where shots are heard, and stays with its side. The game says what lies around and what a thing is worth.

/** Something on the ground that a computer would go for. worth: 0 not at all, 1 useful, 3 worth a long way. */
export interface Find { x: number; y: number; z: number; worth: number }
export interface ContenderOptions extends Omit<RivalOptions, 'loot' | 'mind'> {
  /** Without one they stand where the game puts them. */ flight?: Flight
  /** Where they come down. The higher the worth, the more of them. */ places: readonly { x: number; z: number; r: number; worth?: number }[]
  /** What lies within about 60 m of it and is worth something to it. Asked every few seconds. */ finds: (s: SeatX, at: THREE.Vector3) => readonly Find[]
  /** The numbers of the gun it holds, when guns of one kind differ. */ numbers?: (s: SeatX) => Partial<GunStats> | undefined
  /** How hard computers hit each other, next to 1. Asked with every hit: a game that wants enough of them left at the end lowers it. */ among?: () => number
  /** Seconds after his landing in which computers leave a person in peace, so he finds a gun first. It ends as soon as he hits one. Default 12. */ peace?: number
  /** It would like to treat itself: how much health it gets back, 0 when it carries nothing. Called once a treatment. */ treat?: (s: SeatX) => number
}
const settings = new WeakMap<Ctx, ContenderOptions>(), landings = new WeakMap<Ctx, Map<number, { x: number; z: number }>>(), downs = new WeakMap<Ctx, Map<number, number>>(), minds = new WeakMap<Ctx, Map<number, Contender>>()
/** Computers for a wide land. In startRun, after wide() has been called in setup. */
export function contenders(ctx: Ctx, o: ContenderOptions) { settings.set(ctx, o); landings.set(ctx, new Map()); downs.set(ctx, new Map()); minds.set(ctx, new Map()); rivals(ctx, { ...o, loot: undefined, mind: (c, me) => new Contender(c, me, o) }) }

const D = new THREE.Vector3(), E = new THREE.Vector3(), W = { x: 0, z: 0 }, TREAT = 3.2
/** Whoever stands so far over the land stands on something. */
const HIGH = 1.4
/** Metres a second along a slope for somebody who runs, and up a face that is steeper than 45 degrees. */
const RUN = 6, SCRAMBLE = 2
/** Whoever comes nearer than this is fought first, and until he is so far away again. */
const NEAR = 3.2, AWAY = 4.6
export class Contender extends Rival {
  private readonly land: Wide; private readonly route: WideRoute; private state: 'aboard' | 'fall' | 'canopy' | 'roof' | 'ground'
  private spot: { x: number; z: number } | null = null; private leaves = 0; private busyWith = 0; private rest = 0; private own: GunStats | null = null; private owns = ''; private wants = 0
  /** On a roof: where he gets down, seconds since he took this way, how many ways he has tried, seconds in front of a low wall. */ private edge: { x: number; z: number } | null = null; private left = 0; private tries = 0; private held = 0; /** Jumps over a low wall. */ private over = false
  /** Match clock of its last step here. */ private stepped = -1
  /** It fights somebody who came too near. */ private nose = false; /** Things it could not get to. */ private readonly shut = new Set<string>()
  constructor(ctx: Ctx, me: Remote, private readonly c: ContenderOptions) { super(ctx, me); this.land = wide(ctx); this.route = this.land.route(); this.state = c.flight ? 'aboard' : 'ground'; minds.get(ctx)?.set(me.seat.n, this) }
  /** Still in the air. */
  get flying() { return this.state !== 'ground' }

  /**
   * The host has gone and this browser thinks for the computers from now on. Where each of them is says what it does:
   * before this, whoever had already landed was put back into the aircraft, by then far out over the sea.
   */
  private takesOver() {
    const { me, ctx, c } = this, f = c.flight, p = me.position; if (!f || f.time < 1.5) return
    const { physics } = ctx, above = p.y - Math.max(0, physics.groundAt(p.x, p.z, p.y + 0.6))
    if (f.open && f.at(E).distanceTo(p) < 30) { this.state = 'aboard'; return }
    if (me.grounded || above < 1.6) { this.state = this.land.free(p.x, p.z) || p.y < physics.fieldAt(p.x, p.z) + HIGH ? 'ground' : 'roof'; return }
    this.state = above < OPENS || me.velocity.y > -14 ? 'canopy' : 'fall'; this.spot = this.land.point(RNG, p.x, p.z, 0, 24) ?? { x: p.x, z: p.z }
  }

  override step(dt: number) {
    const now = this.ctx.time.now; if (this.stepped < 0 || now - this.stepped > 0.5) this.takesOver()
    this.stepped = now
    if (this.state === 'roof') { this.descends(dt); return }
    if (this.state !== 'ground') { this.fly(dt); return }
    const { me } = this
    me.safe = Math.max(0, me.safe - dt); this.rest -= dt; this.wants -= dt
    if (this.busyWith > 0) {
      // Treating himself takes both hands. Whoever is found while he does it puts it away.
      this.busyWith -= dt; this.busy = Math.max(this.busy, 0.1); this.hold = 0
      if (this.seen || me.quiet_ < 0.4) this.busyWith = 0
      else if (this.busyWith <= 0) { const n = this.c.treat?.(me.seat) ?? 0; if (n > 0) me.health = Math.min(me.maxHealth, me.health + n) }
    }
    super.step(dt)
    if (this.busyWith > 0) { me.velocity.x *= 0.2; me.velocity.z *= 0.2 }
  }
  protected override get rests() { return this.busyWith > 0 }
  protected override numbers(): GunStats {
    const more = this.c.numbers?.(this.me.seat), k = this.kind, key = more ? `${k}${more.damage}/${more.rate}/${more.magazine}` : k
    if (key !== this.owns || !this.own) { this.owns = key; this.own = { ...GUN_STATS[k], ...this.c.stats?.[k], ...more } }
    return this.own
  }

  protected override hit(foe: Prey, damage: number, crit: boolean, point: THREE.Vector3) {
    const bot = foe instanceof Player ? this.ctx.room.seatOf(foe)?.bot : foe.seat?.bot
    super.hit(foe, bot ? damage * Math.max(this.bare ? 0.35 : 0, this.c.among?.() ?? 1) : damage, crit, point)
  }

  protected override spares(s: SeatX) {
    const down = downs.get(this.ctx)!, now = this.ctx.time.now
    if (s.n === this.me.hitBy_) { if (s.there) down.set(s.n, -Infinity); return false }
    if (super.spares(s)) return true
    if (!s.there || !this.c.flight) return false
    if (!down.has(s.n)) { if (!s.player!.grounded) return true; down.set(s.n, now) }
    return now - down.get(s.n)! < (this.c.peace ?? 12)
  }

  // ---- Coming down ---------------------------------------------------------------------------------

  /** Where its side wants to land. Whoever thinks first picks the place, people of the side have the last word. */
  private picks(): { x: number; z: number } {
    const { ctx, me, c, land } = this, sides = landings.get(ctx)!, was = sides.get(me.seat.side)
    let place = was
    if (!place) {
      let sum = 0; for (const p of c.places) sum += p.worth ?? 1
      let r = Math.random() * sum, k = 0; while (k < c.places.length - 1 && (r -= c.places[k]!.worth ?? 1) > 0) k++
      const p = c.places[k]!; place = land.point(RNG, p.x, p.z, 0, p.r) ?? p
      sides.set(me.seat.side, place)
      return place
    }
    return land.point(RNG, place.x, place.z, 3, 15) ?? place
  }
  /** Somebody of its side who is a person and still in the air: he decides. */
  private leader(): Player | null { for (const s of this.ctx.room.seats) if (s !== this.me.seat && s.side === this.me.seat.side && s.there && s.player && !s.player.dead && !s.out) return s.player; return null }
  private fly(dt: number) {
    const { me, ctx, c, land } = this, { physics } = ctx, f = c.flight!, p = me.position, v = me.velocity
    me.safe = 0.3; me.pose.raise = 0
    if (!this.spot) {
      this.spot = this.picks(); if (me.held < 0) ctx.room.arms_(me, c.guns?.[me.seat.n % (c.guns.length || 1)] ?? 'knife')
      // The best moment is when the place lies at his side. Nobody is exact about it.
      const { x, z } = f.velocity, l = x * x + z * z; f.at(E, 0); this.leaves = clamp(((this.spot.x - E.x) * x + (this.spot.z - E.z) * z) / l - 0.7 + (Math.random() - 0.5) * 1.6, 1, f.seconds - 0.2)
    }
    if (this.state === 'aboard') {
      f.at(p); p.y -= 1.2; v.copy(f.velocity); me.grounded = false; me.yaw = f.turn
      const boss = this.leader(), out = boss && f.time > 0.5 && boss.position.distanceTo(p) > 14
      if (out && boss) { this.spot = land.point(RNG, boss.position.x + boss.velocity.x * 3, boss.position.z + boss.velocity.z * 3, 4, 26) ?? this.spot; this.leaves = Math.min(this.leaves, f.time + 0.3 + Math.random()) } else if (boss && f.open) return
      if (f.time < this.leaves && f.open) return
      this.state = 'fall'; v.multiplyScalar(0.55); v.y = -3; p.y -= 1.5
    }
    const x = this.spot.x - p.x, z = this.spot.z - p.z, d = Math.hypot(x, z), ground = Math.max(0, physics.fieldAt(p.x, p.z)), above = p.y - ground
    if (this.state === 'fall' && (above < OPENS || (above < 135 && d > (above - 26) * 0.95))) { this.state = 'canopy'; v.y *= 0.55 }
    const k = clamp(d / 14) / (d || 1); W.x = x * k; W.z = z * k
    glide(v, { wish: W, dive: this.state === 'fall' ? 0.3 : clamp(1 - (d - above * 1.1) / 25, -0.9, 0.9), open: this.state === 'canopy' }, dt)
    if (d > 2) me.yaw += clamp(angleDelta(me.yaw, Math.atan2(x, z)) * 3, -2.4, 2.4) * dt
    me.pitch = 0
    const r = physics.moveCharacter(p, v, dt, { radius: me.radius, height: me.height, step: 0.3, grounded: false })
    if (r.grounded && p.y > ground + HIGH) { this.state = 'roof'; this.edge = null; this.left = this.tries = 0; me.grounded = true; return }
    if (r.grounded || p.y < ground) this.lands()
  }
  /** He has both feet on the ground. From close by he walks out of a narrow place, only out of a shut one he is put. */
  private lands() {
    const { me, ctx, land } = this, p = me.position; this.state = 'ground'; me.grounded = true; me.velocity.set(0, 0, 0)
    if (!land.free(p.x, p.z)) { const to = land.near(p.x, p.z, 8); if (to && Math.hypot(to.x - p.x, to.z - p.z) > 1.8) p.set(to.x, Math.max(0, ctx.physics.groundAt(to.x, to.z, p.y + 1)) + 0.02, to.z) }
  }
  /**
   * A computer knows the ground only, so from a roof he goes down first: he runs to the nearest side where nothing is above the
   * ground, over the low wall if there is one, and drops. Without any dice, and never through the roof.
   */
  private descends(dt: number) {
    const { me, ctx } = this, { physics } = ctx, p = me.position, v = me.velocity; me.safe = Math.max(0, me.safe - dt); me.pose.raise = 0; me.pitch = 0; this.left += dt
    if (!this.edge || this.left > 5) { this.edge = this.brink(this.tries++); this.left = 0 }
    const x = this.edge.x - p.x, z = this.edge.z - p.z, d = Math.hypot(x, z) || 1, up = me.grounded
    if (up) {
      v.x = damp(v.x, (x / d) * 4.7, 7, dt); v.z = damp(v.z, (z / d) * 4.7, 7, dt); me.yaw += clamp(angleDelta(me.yaw, Math.atan2(x, z)) * 8, -5, 5) * dt
      if (d < 0.4) this.edge = null
    } else if (this.over && v.y > -3) { v.x = (x / d) * 3.4; v.z = (z / d) * 3.4 }
    v.y -= physics.gravity * dt; const wasX = p.x, wasZ = p.z, fast = Math.hypot(v.x, v.z)
    const r = physics.moveCharacter(p, v, dt, { radius: me.radius, height: me.height, step: 0.5, grounded: up }); me.grounded = r.grounded
    // Something as high as his hips is in the way: over it, as a person jumps, if he can a step before it.
    const slow = Math.hypot(p.x - wasX, p.z - wasZ) < fast * dt * 0.5 || r.wall; this.held = up && slow ? this.held + dt : 0
    const low = up && physics.groundAt(p.x + (x / d) * 0.85, p.z + (z / d) * 0.85, p.y + 1.15) > p.y + 0.5 && physics.groundAt(p.x + (x / d) * 0.85, p.z + (z / d) * 0.85, p.y + 3) < p.y + 1.15
    if (r.grounded && ((low && fast > 2.5) || this.held > 0.12)) { v.y = 6.6; me.grounded = false; this.held = 0; this.over = true } else if (r.grounded) this.over = false
    if (r.grounded && p.y <= Math.max(0, physics.fieldAt(p.x, p.z)) + HIGH) this.lands()
  }
  /** The nearest place beside the building with nothing over the ground, and no higher wall on the way there. nth: so many ways did not work. */
  private brink(nth: number): { x: number; z: number } {
    const { physics } = this.ctx, p = this.me.position; let miss = nth * 5
    for (let r = 1; r < 34; r++) for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), x = p.x + s * r, z = p.z + c * r
      if (!this.land.free(x, z) || physics.groundAt(x, z, p.y + 1, 0.4) > physics.fieldAt(x, z) + 0.5) continue
      let shut = false; for (let k = 0.6; k < r && !shut; k += 0.4) shut = physics.groundAt(p.x + s * k, p.z + c * k, p.y + 9) > p.y + 1.15
      if (shut || miss-- > 0) continue
      return { x: x + s, z: z + c }
    }
    return { x: p.x + Math.sin(nth * 2.4) * 30, z: p.z + Math.cos(nth * 2.4) * 30 }
  }

  // ---- What it does next ------------------------------------------------------------------------------

  private get bare() { return this.kind === 'knife' }
  protected override get hurries() { return this.why === 'ring' || (this.bare && this.why === 'loot') }
  /** With empty hands it runs for a gun, unless somebody stands right in front of it. */
  protected override minds(foe: Prey) {
    // Nobody fights on where the ring takes his health, unless somebody stands in his way.
    const z = this.ctx.room.zone, q = this.me.position, d = Math.hypot(foe.position.x - q.x, foe.position.z - q.z); if (z && z.hurt > 0 && d > 7 && Math.hypot(q.x - z.x, q.z - z.z) > z.r - 2) return false
    if (!this.bare) return true
    // Nobody runs beside a stranger, shoulder to shoulder. Only when the gun lies nearly under his own hand he takes it first.
    const g = this.goal, mine = Math.hypot(g.x - q.x, g.z - q.z), his = Math.hypot(g.x - foe.position.x, g.z - foe.position.z)
    return (this.nose = d < (this.nose ? AWAY : NEAR) && !(this.why === 'loot' && this.has && mine < 2.5 && mine < his))
  }
  protected override close(d: number) { return d < NEAR ? 12 : 0 }
  /** Somebody else who is no friend goes for the same thing and is clearly nearer. */
  private taken(q: Find, d: number) {
    for (const s of this.ctx.room.seats) {
      const o = minds.get(this.ctx)?.get(s.n), p = s.player; if (!o || o === this || !p || p.dead || s.out || s.side === this.me.seat.side || o.why !== 'loot' || !o.has || o.goal.x !== q.x || o.goal.z !== q.z) continue
      if (Math.hypot(q.x - p.position.x, q.z - p.position.z) < d * 0.65 - 0.5) return true
    }
    return false
  }
  protected override choose(dt: number, friend: SeatX | null) {
    const { me, ctx, c } = this, { room } = ctx, p = me.position, now = ctx.time.now
    this.asked -= dt
    if (room.zone && this.why !== 'ring' && this.late()) { this.inner(); return }
    if (this.has && (this.why === 'ring' || this.why === 'cover')) return
    if (!this.bare && this.lost < 6 && this.foe && me.health > me.maxHealth * 0.45) { if (this.why !== 'hunt') { this.goal.copy(this.last); this.has = true; this.why = 'hunt' } return }
    if (me.health < me.maxHealth * 0.66 && this.lost > 3.5 && me.quiet_ > 2.5 && this.rest <= 0) { this.rest = 7; this.busyWith = TREAT; this.has = false; this.asked = TREAT; return }
    if (this.busyWith > 0) return
    if (this.asked > 0 && this.has) return
    // Out of reach, or it stands there and cannot take it.
    if (this.why === 'loot' && this.wants <= 0) this.shut.add(`${this.goal.x}/${this.goal.z}`)
    this.asked = 2.4 + Math.random() * 2.2
    // Friends stay together. The first one of the side leads, people before computers.
    const boss = this.boss(friend), away = boss?.player ? Math.hypot(boss.player.position.x - p.x, boss.player.position.z - p.z) : 0
    let best: Find | null = null, score = this.bare ? 0 : 0.028
    if (!boss || away < 34) for (const q of c.finds(me.seat, p)) {
      if (!(q.worth > 0) || !this.inside(q) || this.shut.has(`${q.x}/${q.z}`)) continue
      const d = Math.hypot(q.x - p.x, q.z - p.z); if (d > (this.bare ? 90 : 26 + q.worth * 12) || (boss?.player && Math.hypot(boss.player.position.x - q.x, boss.player.position.z - q.z) > 38) || this.taken(q, d)) continue
      const v = (q.worth / (d + 7)) * (0.8 + Math.random() * 0.4); if (v > score) { score = v; best = q }
    }
    if (best) { if (this.why !== 'loot' || this.goal.x !== best.x || this.goal.z !== best.z) this.wants = Math.hypot(best.x - p.x, best.z - p.z) / 3 + 5; this.goal.set(best.x, best.y, best.z); this.why = 'loot'; this.has = true; return }
    if (boss?.player) { this.why = 'mate'; this.has = away > 7; if (this.has) { const q = this.land.point(RNG, boss.player.position.x, boss.player.position.z, 2, 6); this.goal.set(q?.x ?? boss.player.position.x, 0, q?.z ?? boss.player.position.z) } return }
    if (me.health > me.maxHealth * 0.6 && !this.bare && this.why !== 'noise' && Math.random() < 0.6) {
      let n = null, far = 95; for (const q of noises(ctx)) { const d = Math.hypot(q.at.x - p.x, q.at.z - p.z); if (q.by !== me && now - q.t < 6 && d < far && this.inside(q.at)) { far = d; n = q } }
      if (n && this.about(n.at.x, n.at.z, 0, 12)) { this.why = 'noise'; this.has = true; return }
    }
    if (!this.has || this.why === 'noise') this.walks()
  }
  /** Whom it follows. null: it leads. */
  private boss(friend: SeatX | null): SeatX | null {
    if (!friend) return null
    let best: SeatX | null = null
    for (const s of this.ctx.room.seats) if (s !== this.me.seat && s.side === this.me.seat.side && s.player && !s.player.dead && !s.out && !s.gone && (s.there || s.n < this.me.seat.n) && (!best || (s.there && !best.there))) best = s
    return best
  }
  /** On to the next place inside of the ring, or anywhere in it when it has become small. */
  private walks() {
    const { ctx, me, c } = this, p = me.position, z = ctx.room.zone
    this.why = 'walk'; this.has = false
    if (z && z.next.r < 70) { this.has = this.about(z.next.x, z.next.z, 0, Math.max(3, z.next.r * 0.8)); return }
    let q = null, v = 0; for (const a of c.places) { const d = Math.hypot(a.x - p.x, a.z - p.z); if (d < a.r + 12 || !this.inside(a)) continue; const e = ((a.worth ?? 1) * (0.3 + Math.random())) / (d + 60); if (e > v) { v = e; q = a } }
    this.has = q && Math.random() < 0.7 ? this.about(q.x, q.z, 0, q.r) : this.free(p, 20, 70)
    this.asked = 9
  }
  private about(x: number, z: number, min: number, max: number) { const q = this.land.point(RNG, x, z, min, max); if (!q) return false; this.goal.set(q.x, 0, q.z); return true }
  protected override free(near: THREE.Vector3, min: number, max: number) { for (let i = 0; i < 4; i++) if (this.about(near.x, near.z, min, max) && this.inside(this.goal)) return true; return false }
  /** Whether it is time to go: where it stands will be outside before it has walked in. */
  private late() {
    const { ctx, me } = this, z = ctx.room.zone!, p = me.position, out = Math.hypot(p.x - z.next.x, p.z - z.next.z) - z.next.r * 0.86
    if (out <= 0) return false
    const then = ctx.room.zoneIn((ctx.time.now + out / 4.4 + 9) * 1000) ?? z
    return Math.hypot(p.x - then.x, p.z - then.z) > then.r * 0.97 || Math.hypot(p.x - z.x, p.z - z.z) > z.r * 0.95
  }
  /** Somewhere in the next ring, rather at its near side. */
  protected override inner() {
    const z = this.ctx.room.zone!, p = this.me.position, r = Math.max(1.5, z.next.r * 0.74); let far = Infinity
    this.why = 'ring'; this.has = true; this.goal.set(z.next.x, 0, z.next.z)
    for (let i = 0; i < 5; i++) { const q = this.land.point(RNG, z.next.x, z.next.z, 0, r); if (!q) continue; const d = Math.hypot(q.x - p.x, q.z - p.z) * (0.85 + Math.random() * 0.3); if (d < far) { far = d; this.goal.set(q.x, 0, q.z) } }
  }
  /** A place a few steps away that this enemy does not see: behind a tree, a wall, the edge of a hill. */
  protected override cover(from: Prey) {
    const p = this.me.position, { physics } = this.ctx, a0 = Math.random() * 6.28
    const eye = this.eyes(from, D).clone(); let best = Infinity
    for (let i = 0; i < 9; i++) {
      const a = a0 + i * 0.7, r = 2.5 + ((i * 7) % 5) * 2, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r; if (!this.land.free(x, z) || !this.inside({ x, z })) continue
      const y = physics.fieldAt(x, z); if (physics.sees(E.set(x, y + 0.9, z), eye)) continue
      if (r < best) { best = r; this.goal.set(x, y, z) }
    }
    this.hold = 0
    return best < Infinity
  }

  // ---- On its way ---------------------------------------------------------------------------------

  protected override to(at: THREE.Vector3, dt: number) {
    const p = this.me.position, d = Math.hypot(at.x - p.x, at.z - p.z)
    this.route.aim(p, at, dt)
    if (!this.route.dir(STEP)) STEP.set((at.x - p.x) / (d || 1), 0, (at.z - p.z) / (d || 1))
    this.steer(STEP)
    return d
  }
  protected override blocked() { this.route.again() }
  /** Legs are as fast along a slope as on the flat, so over the ground he gets slower. A face steeper than 45 degrees he only scrambles up. */
  protected override climbs(v: THREE.Vector3) {
    const p = this.me.position, l = Math.hypot(v.x, v.z), { physics } = this.ctx; if (l < 0.2 || !this.me.grounded) return Infinity
    const y = physics.fieldAt(p.x, p.z); if (p.y > y + 0.3) return Infinity
    const rise = (physics.fieldAt(p.x + (v.x / l) * 0.3, p.z + (v.z / l) * 0.3) - y) / 0.3, top = (rise > 1 ? SCRAMBLE : RUN) / Math.sqrt(1 + rise * rise)
    if (l > top) { v.x *= top / l; v.z *= top / l }
    return top
  }
}
const STEP = new THREE.Vector3(), RNG = { next: () => Math.random() }
