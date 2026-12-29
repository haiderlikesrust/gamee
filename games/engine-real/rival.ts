import * as THREE from 'three'
import { angleDelta, clamp, damp, lerp } from '../engine/math'
import { friendly, Remote } from '../engine/mate'
import { Mob } from '../engine/mobs'
import { Player } from '../engine/players'
import type { SeatX } from '../engine/room'
import type { Ctx } from '../engine/types'
import type { GunKind } from './guns'
import { GUN_STATS, type GunStats } from './recoil'
import { RealBody } from './soldier'
import { fires } from './company'
import { way, type Stand, type Way } from './squad'
import { veil } from './veil'

// The computer that takes an empty place in a match. It plays by the rules of a
// person: it sees only what stands in front of it and what makes noise, needs a
// moment before it fires, misses more while it moves, runs dry, reloads behind
// something, gets out of the way of the ring and picks up what lies around.
// Only one browser runs it, the others see it like anybody else.

export interface RivalOptions {
  /** What they carry at the start, dealt out by seat. */ guns?: readonly GunKind[]
  /** 0 misses a lot and thinks for a long time, 1 is as good as a very good player. 0.4. */ skill?: number
  /** Multiplies the damage of their guns, 0.6. They never miss a frame, so a full rifle in their hands feels unfair. */ damage?: number
  /** Numbers of the guns that the game has changed, the same ones that loadout() gets. */ stats?: Partial<Record<GunKind, Partial<GunStats>>>
  /** Extra damage for the head, 1 when left out: it aims at the chest. */ head?: number
  /** Places that hide a man who ducks, place.cover. */ cover?: readonly Stand[]
  /** Places worth a way, like a gun on the ground. Asked every few seconds. */ loot?: (s: SeatX) => readonly { x: number; y: number; z: number }[]
  /** Another brain than this one, for each of them. */ mind?: (ctx: Ctx, me: Remote) => { step(dt: number): void }
}
interface Noise { at: THREE.Vector3; t: number; by: unknown }
const settings = new WeakMap<Ctx, RivalOptions>(), heard = new WeakMap<Ctx, Noise[]>()
/** How the computers of a match play. Call it in startRun. Left out, they carry a rifle or an smg. */
export const rivals = (ctx: Ctx, o: RivalOptions) => { settings.set(ctx, o); heard.delete(ctx) }
/** The brain of a computer. Asked for at its first step, when startRun has said what they are like. */
export const mindOf = (ctx: Ctx, me: Remote) => settings.get(ctx)?.mind?.(ctx, me) ?? new Rival(ctx, me)
/** What made noise lately. */
export const noises = (ctx: Ctx): readonly Noise[] => heard.get(ctx) ?? []
/** A shot is heard by every computer nearby. */
export function noise(ctx: Ctx, at: THREE.Vector3, by: unknown) { let l = heard.get(ctx); if (!l) heard.set(ctx, (l = [])); const old = l.find((n) => n.by === by); if (old) { old.at.copy(at); old.t = ctx.time.now } else l.push({ at: at.clone(), t: ctx.time.now, by }) }

const D = new THREE.Vector3(), E = new THREE.Vector3(), AIM = new THREE.Vector3(), SIDE = new THREE.Vector3()
/** Metres a second at most for somebody whose body looks this far away from where he goes. */
const may = (off: number) => (off > 2.1 ? 2.7 : off > 0.8 ? 3.1 : off > 0.35 ? lerp(5.8, 3.1, (off - 0.35) / 0.45) : 9)
/** Metres a gun is good at. */
const LIKES: Partial<Record<GunKind, number>> = { shotgun: 7, pistol: 13, smg: 12, rifle: 20, lmg: 22, marksman: 34, sniper: 42, knife: 1.1 }
export type Prey = Player | Mob
/** Last one standing with others: for so many seconds computers leave a person alone who has not hit them. */
const CALM = 34

export class Rival {
  protected o: RivalOptions; private readonly path: Way | null; private readonly stats = new Map<string, GunStats>()
  private look = 0; protected foe: Prey | null = null; protected seen = false; private fix = 0; protected last = new THREE.Vector3(); protected lost = 99
  protected ammo = 0; protected busy = 0; protected wait = 0; private burst = 0; private gun = ''
  protected goal = new THREE.Vector3(); protected has = false; protected why: 'walk' | 'noise' | 'loot' | 'ring' | 'cover' | 'hunt' | 'mate' = 'walk'; protected hold = 0
  private side = 1; private turn = 0; private kneel = 0; protected still = 0; private x = 0; private z = 0; protected asked = 0; private crouch = 0; private care = 0
  /** What he does stays for a while, as with a person: seconds the gun is up or down, seconds he kneels or stands, and since when. */
  private up = false; private upT = 9; private down = false; private downT = 9
  /** How far he goes to the side in a fight, -1 to 1, and how far on or back. Turning round goes through standing still. */ private pace = 1; private press = 0; private closes = false
  /** Speed of turning, and whether he looks where he runs instead of at his enemy. */ private spin = 0; private runs = false; private fast = 0; private tight = false
  constructor(protected readonly ctx: Ctx, protected readonly me: Remote) { this.o = settings.get(ctx) ?? {}; this.path = ctx.navGrid ? way(ctx) : null }

  protected get kind() { return (this.ctx.room.nameOf(this.me) ?? 'rifle') as GunKind }
  protected numbers(): GunStats { const k = this.kind; let s = this.stats.get(k); if (!s) this.stats.set(k, (s = { ...GUN_STATS[k], ...this.o.stats?.[k] })); return s }
  protected eyes(q: Prey, out: THREE.Vector3) { return q instanceof Player ? out.copy(q.eye) : q.eye(out) }
  private speedOf(q: Prey) { return Math.hypot(q.velocity.x, q.velocity.z) }

  step(dt: number) {
    const { me, ctx } = this, { room } = ctx, p = me.position
    if (!this.gun) { this.o = settings.get(ctx) ?? {}; const guns = this.o.guns?.length ? this.o.guns : (['rifle', 'smg'] as const); if (me.held < 0) room.arms_(me, guns[me.seat.n % guns.length]!); this.wait = 0.8 }
    if (this.kind !== this.gun) { this.gun = this.kind; this.ammo = this.numbers().magazine; this.busy = 0.8 }
    this.look -= dt; this.wait -= dt; this.turn -= dt; this.kneel -= dt; this.hold -= dt; this.care -= dt
    if (this.busy > 0 && (this.busy -= dt) <= 0 && this.ammo <= 0) this.ammo = this.numbers().magazine
    if (this.look <= 0) { this.look = 0.22 + Math.random() * 0.16; this.watch() }
    this.fix = this.seen ? Math.min(3, this.fix + dt) : Math.max(0, this.fix - dt * 1.5)
    this.lost = this.seen ? 0 : this.lost + dt
    D.set(0, 0, 0)
    const friend = room.mends || room.format ? this.friend() : null, foe = this.foe, g = this.numbers()
    let speed = 0, raise = 1, low = 0
    if (friend?.player?.dead) { const d = this.to(friend.player.position, dt); speed = d > 1.4 ? 5.4 : 0; if (d < 1.9) { low = 1; room.helps(me.seat, friend, dt) } raise = this.seen ? 2 : 1 } else if (foe && this.seen && this.minds(foe)) {
      // The fight: from the right distance, side to side, down on one knee from time to time, and never into the open with an empty gun.
      const at = foe.position, d = Math.hypot(at.x - p.x, at.z - p.z), want = LIKES[this.kind] ?? 16, weak = me.health < me.maxHealth * 0.35 || this.busy > 0.5
      raise = 2
      if (weak && this.care <= 0) { this.care = 18; this.has = this.cover(foe); this.why = 'cover' }
      if (this.why === 'cover' && this.has) { const left = this.to(this.goal, dt); speed = left > 0.6 ? (this.busy > 0 ? 4.6 : 4) : 0; if (left <= 0.6) { low = 1; if (this.hold < -2.4) this.has = false } else this.hold = 0; if (speed > 3) raise = 1; if (speed > 2.8 && left < 3 && this.busy <= 0) { speed = 2.8; raise = 2 } } else {
        if (this.turn <= 0) { this.turn = 1.8 + Math.random() * 2.2; this.side = -this.side; if (Math.random() < 0.22 && d > 9) this.kneel = 2.8 + Math.random() * 2 }
        this.closes = d > want * (this.closes ? 1.25 : 1.5); this.pace = damp(this.pace, this.side, 4, dt)
        // Nose to nose nobody fights with a gun: he goes back until there are three metres between them.
        this.tight = this.kind !== 'knife' && d < (this.tight ? 3 : 2.5); if (this.tight) this.kneel = 0
        this.press = damp(this.press, this.tight ? -1.5 : d < want * (this.kind === 'knife' ? 0.85 : 0.45) ? -0.7 : d > want ? 0.5 : 0, this.tight ? 8 : 4, dt)
        if (this.kneel > 0) low = 1
        else if (this.closes) { this.to(at, dt); speed = this.kind === 'knife' ? 5.8 : 3.4 } else { const x = (at.x - p.x) / (d || 1), z = (at.z - p.z) / (d || 1), k = this.press; D.set(x * k - z * this.pace, 0, z * k + x * this.pace); speed = (this.tight ? 2.5 : 1.85) * Math.min(1, D.length()); D.normalize(); if (speed > 0.4 && this.raised(p.x + D.x * 0.7, p.z + D.z * 0.7)) { this.side = -this.side; this.pace = 0; this.turn = 1.4; speed = 0 } }
      }
    } else {
      this.choose(dt, friend)
      const left = this.has ? this.to(this.goal, dt) : 0
      if (this.has && left > (this.why === 'mate' ? 4 : 0.9)) speed = this.why === 'hunt' ? 3.6 : this.why === 'cover' ? 4.8 : this.lost < 5 && !this.hurries ? 4.3 : 5.7
      else if (this.why === 'cover' && this.busy > 0) low = 1
      else this.has = false
      raise = speed > 5 ? 0 : 1
      if (this.busy <= 0 && this.ammo < g.magazine * 0.5 && this.lost > 1) this.reload()
    }
    // On a knee for at least a moment, and not down again at once. Behind cover, for a friend and for a bandage he may go down at any time.
    this.downT += dt; const must = this.rests || (low > 0 && this.kneel <= 0), wish = must || low > 0 || (this.down && this.seen && this.kneel > 0)
    if (wish !== this.down && this.downT > (this.down ? 1.4 : this.rests ? 1.2 : 4)) { this.down = wish; this.downT = 0 }
    if (this.down) speed = Math.min(speed, 1.1)
    this.fast = speed; this.walk(speed, dt)
    this.crouch = damp(this.crouch, this.down ? 1 : 0, 8, dt); me.body.crouch = this.crouch < 0.02 ? 0 : this.crouch
    // The gun comes up at once and goes down late, the body takes it out of the way for a new magazine by itself. Whoever has just lost sight of somebody keeps aiming there. Only what one sees of him, he fires by what he knows.
    this.upT += dt; const aims = !this.rests && (raise > 1 || (this.up && raise > 0 && !!foe && this.lost < 3.5 && speed < 3.8))
    if (aims !== this.up && (aims || this.upT > 0.6)) { this.up = aims; this.upT = 0 }
    me.pose.raise = this.up ? 2 : this.busy > 0 ? 1 : Math.min(raise, 1)
    this.aim(dt)
    if (this.busy <= 0 && this.ammo <= 0) this.reload()
    if (foe && this.seen) this.trigger(foe)
  }

  /** Something low stands there. Whoever steps aside in a fight does not hop onto a pallet and off again. */
  private raised(x: number, z: number) { const { physics } = this.ctx, y = this.me.position.y, h = physics.groundAt(x, z, y + 0.6, 0.2); return h > y + 0.2 && h > physics.fieldAt(x, z) + 0.2 }

  // ---- What it knows --------------------------------------------------------------------------

  private list(): Prey[] {
    const { ctx, me } = this, { room } = ctx
    if (room.fights) {
      return room.seats.filter((s) => s !== me.seat && s.side !== me.seat.side && !s.gone && !s.out && s.player && !s.player.dead && s.player.safe <= 0 && !this.spares(s)).map((s) => s.player!)
    }
    return ctx.mobs.list.filter((m) => !m.dead && !m.seat)
  }
  /**
   * Whom it leaves in peace for now. Somebody who falls to a computer in the first half minute ends a match of two
   * before anybody can win it ("short" in AFTER_WHY). Whoever hits it first gets an answer.
   */
  protected spares(s: SeatX) { const { room, time } = this.ctx; return s.there && s.n !== this.me.hitBy_ && time.now < CALM && room.together && room.as === 'last' && !room.format?.rounds.of }
  /** Whom it sees. In front of it always, behind it only what is very close or has just made noise. */
  private watch() {
    const { me, ctx } = this, p = me.position
    let best: Prey | null = null, score = 70, sees = false
    for (const q of this.list()) {
      const d = Math.hypot(q.position.x - p.x, q.position.z - p.z)
      // In the first seconds everybody looks for a gun and leaves far away people alone, unless he is shot at.
      if (d > (ctx.time.now < 11 && me.quiet_ > 3 ? 17 : 62)) continue
      const off = Math.abs(angleDelta(me.yaw, Math.atan2(q.position.x - p.x, q.position.z - p.z)))
      if (off > 1.15 && d > 4 && q !== this.foe && !this.loud(q, 1.2)) continue
      // From far away nobody notices a man who does not move at once.
      if (q !== this.foe && d > 14 && Math.random() < clamp((d - 14) / 40, 0, 0.96) * (this.speedOf(q) > 2 || this.loud(q, 1) ? 0.75 : 1)) continue
      this.eyes(q, AIM)
      const clear = (ctx.physics.sees(me.eye, AIM) || ctx.physics.sees(me.eye, E.copy(q.position).setY(q.position.y + q.height * 0.6))) && veil(ctx).between(me.eye, AIM) < 0.6
      if (!clear) continue
      const s = d - (q === this.foe ? 9 : 0) - (this.loud(q, 1) ? 8 : 0) - this.close(d)
      if (s < score) { score = s; best = q; sees = true }
    }
    if (best && best !== this.foe) { this.foe = best; this.fix = 0; this.burst = 0; this.wait = Math.max(this.wait, lerp(0.68, 0.2, this.skill) * (0.8 + Math.random() * 0.5)) }
    this.seen = sees
    if (best) this.last.copy(best.position)
    else if (this.foe && this.lost > 9) this.foe = null
  }
  /** How much sooner it turns to somebody who stands this near, in metres. */
  protected close(_d: number) { return 0 }
  protected get skill() { return clamp(this.o.skill ?? 0.4) }
  protected loud(q: unknown, seconds: number) { const { now } = this.ctx.time; return !!heard.get(this.ctx)?.some((n) => n.by === q && now >= n.t && now - n.t < seconds) }
  protected friend(): SeatX | null {
    let best: SeatX | null = null, d = Infinity
    for (const s of this.ctx.room.seats) { const q = s.player; if (!q || !friendly(this.ctx, this.me.seat, s)) continue; const e = Math.hypot(q.position.x - this.me.position.x, q.position.z - this.me.position.z) - (q.dead ? 100 : 0); if (e < d) { d = e; best = s } }
    return best
  }

  // ---- Where it goes ---------------------------------------------------------------------------

  protected free(near: THREE.Vector3, min: number, max: number) { const p = this.ctx.navGrid?.point(FREE, { from: near, min, max, y: [near.y - 1.6, near.y + 3.4] }, E); if (!p) return false; this.goal.copy(p); return true }
  protected choose(dt: number, friend: SeatX | null) {
    const { me, ctx } = this, p = me.position, { zone } = ctx.room
    this.asked -= dt
    // The ring first. Nobody waits until it hurts.
    if (zone && this.why !== 'ring') { const out = Math.hypot(p.x - zone.x, p.z - zone.z), next = Math.hypot(p.x - zone.next.x, p.z - zone.next.z) > zone.next.r * 0.92; if (out > zone.r * 0.9 || (next && zone.closing)) { this.inner(); return } }
    if (this.has && (this.why === 'ring' || this.why === 'cover')) return
    if (this.lost < 7 && this.foe) { if (!this.has || this.why !== 'hunt') { this.goal.copy(this.last); this.has = this.lost < 6; this.why = 'hunt'; if (this.has && Math.hypot(p.x - this.last.x, p.z - this.last.z) < 1.5) this.has = false } return }
    if (friend?.player) { this.goal.copy(friend.player.position); this.why = 'mate'; this.has = true; return }
    if (this.asked > 0 && this.has) return
    this.asked = 3 + Math.random() * 3
    const near = (l: readonly { x: number; y: number; z: number }[], most: number) => { let best = null, d = most; for (const q of l) { const e = Math.hypot(q.x - p.x, q.z - p.z) * (0.8 + Math.random() * 0.4); if (e < d && this.inside(q)) { d = e; best = q } } return best }
    const loot = near(this.o.loot?.(me.seat) ?? [], 45)
    if (loot) { this.goal.set(loot.x, loot.y, loot.z); this.why = 'loot'; this.has = true; return }
    const now = ctx.time.now, loud = heard.get(ctx)?.filter((n) => n.by !== me && now - n.t < 6 && n.at.distanceTo(p) < 60) ?? []
    if (loud.length && this.why !== 'noise' && Math.random() < 0.75) { const n = near(loud.map((x) => x.at), 60); if (n && this.free(this.goal.set(n.x, n.y, n.z), 0, 9)) { this.why = 'noise'; this.has = true; return } }
    if (!this.has || this.why === 'noise') { this.why = 'walk'; this.has = false; for (let i = 0; i < 6 && !this.has; i++) this.has = this.free(p, 12, 48) && this.inside(this.goal) }
  }
  protected inside(q: { x: number; z: number }) { const z = this.ctx.room.zone; return !z || Math.hypot(q.x - z.next.x, q.z - z.next.z) < Math.max(1.5, z.next.r * 0.85) }
  /** Somewhere in the next ring. */
  protected inner() { const z = this.ctx.room.zone!, r = Math.max(1, z.next.r * 0.7); this.why = 'ring'; this.has = true; for (let i = 0; i < 8; i++) if (this.free(E.set(z.next.x, this.me.position.y, z.next.z).clone(), 0, r + 2) && Math.hypot(this.goal.x - z.next.x, this.goal.z - z.next.z) < r + 1) return; this.goal.set(z.next.x, this.me.position.y, z.next.z) }
  /** A place close by that hides a man who ducks from this enemy. */
  protected cover(from: Prey) {
    const { cover } = this.o, p = this.me.position, { physics } = this.ctx
    if (!cover?.length) return false
    this.eyes(from, AIM)
    let best = 13, ok = false
    for (const { at } of cover) { const d = Math.hypot(at[0]! - p.x, at[2]! - p.z); if (d < best && Math.abs(at[1]! - p.y) < 1.2 && this.inside({ x: at[0]!, z: at[2]! }) && !physics.sees(E.set(at[0]!, at[1]! + 0.8, at[2]!), AIM)) { best = d; ok = true; this.goal.set(at[0]!, at[1]!, at[2]!) } }
    this.hold = 0
    return ok
  }
  /** Something it does on a knee, like a bandage. */
  protected get rests() { return false }
  /** It runs, also with somebody at its heels. */
  protected get hurries() { return false }
  /** Whether it takes on whom it sees, or goes its way. */
  protected minds(_foe: Prey) { return true }
  /** For another way of finding the way: this is the direction. */
  protected steer(v: THREE.Vector3) { D.copy(v) }
  /** Direction of the next step on the way there. Returns the metres left. */
  protected to(at: THREE.Vector3, dt: number) {
    const p = this.me.position, d = Math.hypot(at.x - p.x, at.z - p.z)
    this.path?.aim(at, dt)
    if (d < 1.2 || !this.path?.dir(p, D)) D.set((at.x - p.x) / (d || 1), 0, (at.z - p.z) / (d || 1))
    return d + Math.max(0, Math.abs(at.y - p.y) - 1) * 2
  }
  protected walk(speed: number, dt: number) {
    const { me, ctx } = this, p = me.position, v = me.velocity, s = speed * me.speedScale
    // Two of them never stand in each other, also when they stand still.
    let ox = 0, oz = 0
    for (const q of ctx.room.folk) { if (q === me || q.dead) continue; const x = p.x - q.position.x, z = p.z - q.position.z, d = Math.hypot(x, z); if (d < 0.95 && d > 0.01 && Math.abs(p.y - q.position.y) < 1.5) { D.x += (x / d) * (0.95 - d) * 2; D.z += (z / d) * (0.95 - d) * 2; ox += (x / d) * (0.95 - d); oz += (z / d) * (0.95 - d) } }
    // A person needs a moment to get going and to stop.
    // Nobody runs backwards or sideways: he turns round or goes slowly, and gets slower while he turns away, not only afterwards.
    let x = D.x * s, z = D.z * s; const l = Math.hypot(x, z), off = l > 0.1 ? Math.abs(angleDelta(me.yaw, Math.atan2(x, z))) : 0, most = may(off)
    if (l > most) { x *= most / l; z *= most / l }
    const now = Math.hypot(v.x, v.z), turned = now > 2.7 ? Math.abs(angleDelta(me.yaw, Math.atan2(v.x, v.z))) : 0, brake = now > may(turned) ? 14 : 7
    v.x = damp(v.x, x, brake, dt) + ox * dt * 90; v.z = damp(v.z, z, brake, dt) + oz * dt * 90; v.y -= ctx.physics.gravity * dt
    // Being pushed apart makes nobody faster than a step backwards.
    if (ox || oz) { const w = Math.hypot(v.x, v.z), top = Math.max(2.7, Math.min(now, 9)); if (w > top) { v.x *= top / w; v.z *= top / w } }
    const top = this.climbs(v)
    me.grounded = ctx.physics.moveCharacter(p, v, dt, { radius: me.radius, height: me.height, step: 0.5, grounded: me.grounded }).grounded
    if (speed > 1 && Math.hypot(p.x - this.x, p.z - this.z) < Math.min(speed, top) * dt * 0.25) this.still += dt; else this.still = Math.max(0, this.still - dt * 2)
    this.x = p.x; this.z = p.z
    if (this.still > 0.8) { this.still = 0; this.blocked(); this.side = -this.side; this.turn = 1; if (this.why !== 'hunt' || Math.random() < 0.5) this.has = false; this.asked = 0; v.x += -D.z * this.side * 2.5; v.z += D.x * this.side * 2.5 }
    if (p.y < -60) me.teleport(ctx.room.farPlace(me.seat))
  }

  /** For land with slopes: slows v down to what legs manage there, and says how fast that is, over the flat. */
  protected climbs(_v: THREE.Vector3) { return Infinity }
  /** It wants to go on and does not get anywhere. */
  protected blocked() {}

  // ---- Aiming and firing -----------------------------------------------------------------------

  private aim(dt: number) {
    const { me } = this, v = me.velocity, foe = this.foe
    let yaw = me.yaw, pitch = 0, quick = 6
    if (foe && (this.seen || this.lost < 1.6) && this.minds(foe)) {
      if (this.seen) { this.eyes(foe, AIM); AIM.y -= foe.height * 0.2 } else AIM.copy(this.last).setY(this.last.y + 1.3)
      AIM.sub(me.eye); yaw = Math.atan2(AIM.x, AIM.z); pitch = Math.atan2(AIM.y, Math.hypot(AIM.x, AIM.z)); quick = lerp(5, 11, this.skill)
      // Faster than one can go sideways he looks where he runs.
      const l = Math.hypot(D.x, D.z), off = this.fast > 3.2 && l > 0.01 ? Math.abs(angleDelta(yaw, Math.atan2(D.x, D.z))) : 0
      this.runs = off > (this.runs ? 0.6 : 0.95); if (this.runs) { yaw = Math.atan2(D.x, D.z); pitch = 0; quick = 6 }
    } else if ((this.runs = false), Math.hypot(v.x, v.z) > 0.5) yaw = Math.atan2(v.x, v.z)
    else if (this.lost > 2) yaw = me.yaw + Math.sin(this.ctx.time.now * 0.7 + me.seat.n) * 0.4 * dt * 6
    // A turn begins softly and has a top speed, as with a hand on a mouse.
    this.spin = damp(this.spin, clamp(angleDelta(me.yaw, yaw) * quick, -7, 7), 26, dt); me.yaw += this.spin * dt; me.pitch = damp(me.pitch, pitch, quick + 2, dt)
  }
  protected reload() {
    if (this.busy > 0) return
    const g = this.numbers()
    // A blade is never empty.
    if (g.emptyReload <= 0) { this.ammo = g.magazine; return }
    this.busy = this.kind === 'shotgun' ? 2.6 : g.emptyReload; this.ammo = 0; this.burst = 0
    this.does(0)
  }
  /** Shown here at once, on the other screens with the next packet. */
  protected does(what: number) { const { me } = this; me.pose.act = what; me.pose.acts = (me.pose.acts + 1) & 7; this.ctx.room.acted(me, what) }
  private trigger(foe: Prey) {
    const { me, ctx } = this, { room, physics } = ctx, p = me.position, g = this.numbers()
    if (this.busy > 0 || this.wait > 0 || this.ammo <= 0 || !(me.body instanceof RealBody)) return
    this.eyes(foe, AIM); AIM.y -= foe.height * 0.2
    const d = me.eye.distanceTo(AIM), off = Math.abs(angleDelta(me.yaw, Math.atan2(AIM.x - p.x, AIM.z - p.z)))
    if (off > 0.12 + 0.5 / Math.max(2, d) || d > g.range) return
    if (d < 1.7 || this.kind === 'knife') { this.wait = 0.9; this.does(1); this.hit(foe, 55 * (this.o.damage ?? 0.6), false, AIM.clone()); return }
    if (this.burst <= 0) this.burst = g.auto ? 3 + Math.floor(Math.random() * (d < 14 ? 6 : 3)) : 1 + Math.floor(Math.random() * 2)
    this.burst--; this.ammo--
    this.wait = this.burst > 0 ? 1 / Math.min(g.rate, 10) : lerp(0.75, 0.28, this.skill) + Math.random() * 0.45 + (d > 30 ? 0.35 : 0)
    // The first rounds go wide. Running, his own and the other one's, spoils the aim, kneeling helps.
    const wide = lerp(0.062, 0.013, this.skill) * (1 + Math.max(0, 1 - this.fix / 1.6) * 1.6) * (1 + this.speedOf(foe) * 0.12) * (1 + Math.hypot(me.velocity.x, me.velocity.z) * 0.12) * (1 - this.crouch * 0.3) * (foe instanceof Remote && foe.seat.bot || foe instanceof Mob && foe.seat?.bot ? 1.9 : 1)
    let total = 0, head = false; const at = new THREE.Vector3(), first = new THREE.Vector3(); let any = false
    const own = me.foe, was = own?.collider.enabled, top = own?.head?.enabled
    if (own) { own.collider.enabled = false; if (own.head) own.head.enabled = false }
    const shut = me.collider.enabled; me.collider.enabled = false
    for (let i = 0, n = Math.min(g.pellets, 6); i < n; i++) {
      const a = Math.random() * 6.2832, r = Math.sqrt(Math.random()) * wide + (g.pellets > 1 ? Math.random() * g.aimSpread : 0)
      E.subVectors(AIM, me.eye).normalize(); SIDE.set(-E.z, 0, E.x).normalize(); E.addScaledVector(SIDE, Math.cos(a) * r); E.y += Math.sin(a) * r * 0.8; E.normalize()
      const h = physics.raycast(me.eye, E, g.range, { layers: ['world', 'prop', 'player', 'enemy'], ignore: me }), who = h?.owner
      if (!i) first.copy(me.eye).addScaledVector(E, h ? h.distance : 100)
      if (!h || (who !== foe && !(who instanceof Mob && who.seat && who.seat.player === foe))) continue
      const crit = h.tag === 'head'; head ||= crit; any = true; at.copy(h.point)
      total += g.damage * (g.pellets / n) * (crit ? this.o.head ?? 1 : 1) * (1 - clamp(h.distance / g.range) * 0.35)
    }
    if (own) { own.collider.enabled = was!; if (own.head) own.head.enabled = top! }
    me.collider.enabled = shut
    me.shots = (me.shots + 1) & 255
    fires(ctx, me, this.kind, first); noise(ctx, p, me)
    if (any) this.hit(foe, total * (this.o.damage ?? 0.6), head, at)
  }
  protected hit(foe: Prey, damage: number, crit: boolean, point: THREE.Vector3) {
    const { me, ctx } = this, from = { x: me.position.x, z: me.position.z }
    if (foe instanceof Player) { const s = ctx.room.seatOf(foe); if (s) ctx.room.blow(s, damage, { from, by: me.seat.n }, { crit, point, by: me.seat.n }) } else foe.hurt(damage, { from, by: me.seat.n, point, crit, silent: false })
  }
}
const FREE = { next: Math.random } as never
