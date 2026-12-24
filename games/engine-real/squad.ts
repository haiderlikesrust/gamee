import * as THREE from 'three'
import { clamp, damp, toVec, type Vec3 } from '../engine/math'
import type { HitInfo, Mob, Nav } from '../engine/mobs'
import type { Ctx } from '../engine/types'
import { grenade } from './grenade'
import { gun, type GunKind } from './guns'
import { bits } from './impacts'
import { mindOf, type Mind, type Order } from './mind'
import { shot, type GunKind as MuzzleGun } from './muzzle'
import { person, type PersonOptions } from './people'
import { GUN_STATS } from './recoil'
import type { Role, Side } from './outfit'
import { prepareSoldiers, soldier, type RealBody } from './soldier'
import { effects } from './smoke'
import { heard, sound } from './sounds'
import { luck } from './luck'
import { veil } from './veil'

// Soldiers that fight like people: they run to cover, duck, come up, fire a
// short burst, duck again, reload behind it, move on when it no longer protects
// them, and take turns so that a whole squad does not shoot at once. What they do
// together (flank, hold down, throw, fall back) is decided in mind.ts.

export interface Stand { at: Vec3 | readonly [number, number, number]; turn?: number }
export interface FighterOptions {
  at: Vec3 | THREE.Vector3
  yaw?: number
  /** Looks: desert, urban, winter, night. Give two teams two sides. */ side?: Side
  role?: Role
  gun?: GunKind
  seed?: number
  /** A civilian with a gun instead of a soldier. */ person?: PersonOptions
  /** 'enemy' (default) shoots at the player. 'player' fights beside him. Any two different teams fight each other. */ team?: string
  health?: number; speed?: number
  /** 0 misses a lot and hesitates, 1 is deadly. Default 0.45. */ skill?: number
  /** Damage of one bullet to the player, 7. */ damage?: number
  /** Places to hide, best from place.cover. Without them he looks for cover by himself. */ cover?: readonly Stand[]
  /** Metres, 1.8 when left out. */ height?: number
  /** Window or roof he holds. He stays there for good, or until he has seen nobody for `patience` seconds. */ post?: Stand
  patience?: number
  /** Metres he likes to fight at. */ range?: number
  /** Hand grenades he carries, 0. */ grenades?: number
  /** He looks for cover only inside [x0, z0, x1, z1]. A man who goes around the enemy may leave it. */ zone?: readonly [number, number, number, number]
  /** He has not noticed anybody yet: he stands or walks his beat until he sees an enemy closer than this, is hit or hears a shot. */ calm?: number
  /** Places he walks between while he is calm. */ beat?: readonly Stand[]
  /** Plates that soak up hits to the body until so much damage has gone into them. The helmet holds as long as they do, but lets more through. */ armour?: number
  /** He never hides: he walks at the enemy, fires long bursts and kneels down to reload. */ march?: boolean
  /** The plates are gone. */ onArmour?: (m: Mob) => void
  onDeath?: (m: Mob, hit: HitInfo) => void
  onShot?: (m: Mob) => void
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), DIR = new THREE.Vector3(), EYE = new THREE.Vector3(), TIP = new THREE.Vector3()
type Field = { goalX: number; goalZ: number; age: number; near: number[]; cost: Float32Array; x0: number; z0: number; w: number; d: number; cell: number; y: Float32Array; free: Uint8Array; links: Int32Array; physics: Ctx['physics']; open: number[]; swept?: boolean; at: (x: number, y: number, z: number) => number }

/** Takes out steps through a rail or a low wall: the grid only knows whether a man can stand in a cell, not what is between two of them. */
function sweep(m: Field) {
  if (m.swept) return
  m.swept = true
  const { w, x0, z0, cell, y, links, physics } = m
  const at = (i: number, out: THREE.Vector3) => { const k = (i - (i % 3)) / 3; return out.set(x0 + ((k % w) + 0.5) * cell, y[i]!, z0 + (Math.floor(k / w) + 0.5) * cell) }
  for (const i of m.open) for (let s = 0; s < 8; s++) {
    const j = links[i * 8 + s]!
    if (j < 0) continue
    at(i, A); at(j, B)
    const dy = B.y - A.y
    if (Math.abs(dy) < 0.3 || Math.abs(dy) > 1.2) continue
    if (physics.sphereContact(C.set((A.x + B.x) / 2, Math.max(A.y, B.y) + 0.62, (A.z + B.z) / 2), 0.24)) links[i * 8 + s] = -1
  }
}

/** The nav grid of the level with a goal of its own. Walls and floors are shared, only the distances are new. */
function route(nav: Nav): Nav {
  sweep(nav as unknown as Field)
  const mine = Object.create(nav) as Nav, m = mine as unknown as Field
  // In a house the floor above is closer than the free cell beside a cupboard. The own storey goes first.
  m.at = (x, y, z) => {
    const { x0, z0, w, d, cell, free } = m, cx = clamp(Math.floor((x - x0) / cell), 0, w - 1), cz = clamp(Math.floor((z - z0) / cell), 0, d - 1); let best = -1, far = 1e9
    for (let r = 0; r < 4; r++) { if (best >= 0 && far < r) break; for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { const nx = cx + dx, nz = cz + dz; if (Math.max(Math.abs(dx), Math.abs(dz)) !== r || nx < 0 || nz < 0 || nx >= w || nz >= d) continue; for (let i = (nz * w + nx) * 3, end = i + 3; i < end; i++) { if (!free[i]) continue; const h = Math.abs(m.y[i]! - y), q = h * 2 + (h > 1.3 ? 20 : 0) + Math.hypot(dx, dz); if (q < far) { far = q; best = i } } } }
    return best
  }
  m.cost = new Float32Array((nav as unknown as Field).cost.length).fill(1e9); m.goalX = m.goalZ = 1e9; m.age = 9; m.near = []
  return mine
}

export interface Way { /** Where to. Call it every update, the grid is only worked out again when the goal moved. */ aim(goal: { x: number; y: number; z: number }, dt: number): void; /** Direction of the next step, false when there is no way. */ dir(from: THREE.Vector3, out: THREE.Vector3): boolean; /** Metres left to walk. */ distance(from: THREE.Vector3): number; /** Whether there is a way from this very storey, for windows of houses without stairs. */ reaches(from: { x: number; y: number; z: number }): boolean }
/** A way of one's own over the floors of the level, for allies, carts and the bot. ctx.navGrid itself always leads to the player. */
export function way(ctx: Ctx): Way { if (!ctx.navGrid) throw new Error('way(ctx) needs a nav grid. Call ctx.nav({ area }) in setup.'); const nav = route(ctx.navGrid), m = nav as unknown as Field; return Object.assign(nav, { reaches: (p: { x: number; y: number; z: number }) => { const i = m.at(p.x, p.y, p.z); return i >= 0 && Math.abs(m.y[i]! - p.y) < 1 && m.cost[i]! < 1e9 } }) as unknown as Way }

/** One man of a team. The state machine behind fighter(). */
export class Fighter {
  readonly body: RealBody; readonly mob: Mob; readonly team: string
  /** What he is doing. 'march' walks at the enemy without cover. */ state: 'run' | 'hide' | 'peek' | 'push' | 'post' | 'march' = 'run'
  rounds: number
  readonly kind: GunKind; readonly mind: Mind
  /** What the team wants from him. */ order: Order = null
  /** He has noticed nobody yet. */ calm = false
  /** He sees his enemy right now. */ sight = false
  /** Of his voice. */ readonly pitch = 0.86 + Math.random() * 0.3
  /** What is left of his plates. */ armour: number
  grenades: number
  private until = 0; private idle = 0; /** Seconds he has had his enemy in sight. The first shots of a man are his worst. */ private fix = 0; private leg = 0; private rest = Math.random() * 2; private phase = 0
  private readonly path: Nav | null; private readonly skill: number; private readonly damage: number
  private spot = new THREE.Vector3(); private spotId = -1; private has = false; private t = 0; private burst = 0; private wait = 0; private peeks = 0; private look = 0; private foe: Aim | null = null; private seen = 0; private shy = 0; private side = Math.random() < 0.5 ? 1 : -1; private low = false; private tall: number
  private exit = false
  private lastX = 0; private lastZ = 0; private still = 0

  constructor(private ctx: Ctx, readonly o: FighterOptions) {
    const kind = (this.kind = o.gun ?? 'rifle')
    this.body = (o.person ? person(o.person) : soldier({ side: o.side ?? 'urban', role: o.role, seed: o.seed, height: o.height })).hold(gun(kind))
    this.team = o.team ?? 'enemy'; this.skill = o.skill ?? 0.45; this.damage = o.damage ?? 7; this.rounds = GUN_STATS[kind].magazine; this.grenades = o.grenades ?? 0; this.armour = o.armour ?? 0; this.calm = o.calm !== undefined; this.mind = mindOf(ctx, this.team); this.mind.men.add(this)
    this.path = ctx.navGrid ? route(ctx.navGrid) : null
    this.mob = ctx.mobs.add({
      body: this.body, at: o.at as Vec3, yaw: o.yaw, kind: this.team, health: o.health ?? 100, speed: o.speed ?? (kind === 'lmg' ? 4.3 : 5.2), headshot: 1, turn: o.march ? 4 : 8, weight: o.march ? 0.92 : 0.3,
      think: (_m, dt) => this.think(dt),
      absorb: (_m, n, hit) => (this.team === 'player' && (hit.from === ctx.player?.position || (ctx.room.together && typeof hit.by === 'number')) ? 0 : this.soak(n, hit)),
      onHurt: () => { this.shy = 1.2; if (this.calm) this.wake(0.1); if (this.state === 'peek' && this.order !== 'suppress') this.duck(0.8 + Math.random()); if (this.mob.health < this.mob.maxHealth * 0.3 && !this.order && !o.march && this.state !== 'post') this.obey('retreat', 6); this.mind.say(this, 'pain', 0.4) },
      onDeath: (m, hit) => { taken.delete(this.key()); fighters.get(ctx)?.delete(this); this.mind.men.delete(this); const near = [...this.mind.men].find((q) => !q.calm && q.mob.distance(m.position) < 26); if (near) this.mind.say(near, 'down', 0.45); o.onDeath?.(m, hit) },
    })
    this.tall = this.mob.collider.height; this.look = Math.random() * 0.4
    let all = fighters.get(ctx); if (!all) fighters.set(ctx, (all = new Set())); all.add(this)
    ctx.run.own({ dispose: () => { all.delete(this); this.mind.men.delete(this); taken.delete(this.key()) } })
    if (o.post) { this.state = 'post'; this.spot.set(o.post.at[0], o.post.at[1], o.post.at[2]); this.has = true } else if (o.march) this.state = 'march'
  }
  /** Free to throw: not on the ground, not reloading. */
  get ready() { return !this.dead && !this.body.isPlaying('reload') && !this.body.isPlaying('throw') && this.mob.stunned <= 0 }
  obey(order: Order, seconds: number) { this.order = order; this.until = seconds; this.wait = Math.min(this.wait, 0.3); if (order === 'suppress') this.go('peek', seconds); else if (order && this.state !== 'post' && this.state !== 'march') { this.has = false; this.go('run', 0) } }
  /** The fight is over for him: he runs to a place out of sight and is gone once nobody looks. */
  leave(to: { x: number; y: number; z: number }) { this.exit = true; this.calm = false; this.order = null; this.state = 'run'; this.spot.set(to.x, to.y, to.z); this.t = 14; this.mind.men.delete(this); taken.delete(this.key()) }
  /** He has heard or seen something. */
  wake(delay = 0) { if (!this.calm) return; this.calm = false; this.look = 0; this.wait = delay + 0.25; this.has = this.state === 'post' && this.has; const p = this.ctx.room.together ? this.ctx.room.target(this.mob) : this.ctx.player; if (p && this.mind.hidden > 90) { this.mind.last.copy(p.position); this.mind.hidden = 30 } }
  /** What gets through his plates. */
  private soak(n: number, hit: HitInfo) {
    if (this.armour <= 0) return n
    this.armour -= hit.crit ? n * 0.75 : n
    const at = hit.point ?? this.mob.center(A)
    sound(this.ctx, 'hit-metal', { at, volume: 0.8, pitch: 0.75 })
    if (this.armour > 0) return n * (hit.crit ? 0.25 : hit.point ? 0.1 : 0.3)
    const b = bits(this.ctx); for (let i = 0; i < 9; i++) b.add('chip', at.x, at.y, at.z, { size: 0.05 + luck() * 0.07, vx: luck() * 5 - 2.5, vy: 1.5 + luck() * 2.5, vz: luck() * 5 - 2.5 })
    this.body.play('stagger', { seconds: 1.1 }); this.phase = 0; this.t = 1.2; this.mind.say(this, 'pain'); this.o.onArmour?.(this.mob)
    return n * 0.6
  }
  /** A grenade lies next to him: he runs, wherever that is. */
  dodge(at: THREE.Vector3) {
    if (this.dead || this.state === 'march') return
    if (this.calm) this.wake()
    const nav = this.ctx.navGrid, me = this.mob.position
    if (this.state === 'post' || !nav) return
    for (let i = 0; i < 12; i++) { const p = nav.point(FREE, { from: me, min: 4, max: 11, y: [me.y - 1.2, me.y + 1.2] }, B); if (p && p.distanceTo(at) > 6.5) { this.spot.copy(p); this.has = true; this.low = false; this.go('run', 0); return } }
  }
  /** Throws a grenade at a place. */
  lob(to: THREE.Vector3) { if (this.grenades > 0 && this.ready) this.toss(to) }
  get dead() { return this.mob.dead }
  private key() { return this.spotId }
  private eye(out: THREE.Vector3, crouch = this.body.crouch) { const p = this.mob.position; return out.set(p.x, p.y + this.mob.height * (0.89 - crouch * 0.34), p.z) }

  /** Nearest living enemy, with a preference for those in sight. */
  private pickFoe() {
    const { ctx, mob } = this, p = ctx.player
    let best: Aim | null = null, score = 1e9
    this.eye(EYE, 0)
    const weigh = (a: Aim, eye: THREE.Vector3) => { const d = mob.distance(a.position), s = d + (ctx.physics.sees(EYE, eye) ? 0 : 25) + (a === this.foe ? -4 : 0); if (s < score) { score = s; best = a } }
    if (ctx.room.together) { if (this.team !== 'player') for (const q of ctx.room.folk) if (!q.dead) weigh(q, q.eye) } else if (p && !p.dead && this.team !== 'player') weigh(p, p.eye)
    for (const f of fighters.get(ctx) ?? []) if (f !== this && !f.dead && f.team !== this.team) weigh(f.mob, f.eye(A))
    this.foe = best
  }
  private foeEye(out: THREE.Vector3) { const f = this.foe!; return 'eye' in f && (f.eye as unknown) instanceof THREE.Vector3 ? out.copy(f.eye as unknown as THREE.Vector3) : (f as Mob).eye(out) }

  /** Looks for a place that hides him when he ducks and lets him shoot when he stands up. */
  private find() {
    const { ctx, mob } = this, foe = this.foe!, want = this.o.range ?? (this.kind === 'sniper' ? 38 : this.kind === 'shotgun' ? 9 : this.kind === 'smg' ? 14 : 21), me = mob.position, order = this.order, zone = order === 'flank' ? null : this.o.zone, mid = order === 'flank' ? this.mind.middle() : null
    this.foeEye(C)
    const wish = order === 'flank' ? 11 : order === 'push' ? 8 : order === 'retreat' ? Math.hypot(me.x - C.x, me.z - C.z) + 14 : want, base = mid ? Math.atan2(mid.x - C.x, mid.z - C.z) : 0
    let best = 1e9, id = -1, low = false, x = 0, y = 0, z = 0
    const test = (px: number, py: number, pz: number, n: number, bonus: number) => {
      const walk = Math.hypot(px - me.x, pz - me.z), far = Math.hypot(px - C.x, pz - C.z)
      if (far < 6 || walk > 46 || (zone && (px < zone[0] || px > zone[2] || pz < zone[1] || pz > zone[3])) || (n >= 0 && taken.has(n) && n !== this.spotId)) return
      let s = walk * 0.55 + Math.abs(far - wish) * (order ? 1.1 : 0.8) - bonus + Math.random() * 7 + (n >= 0 && n === this.spotId ? 9 : 0)
      // Going around means another side of the enemy than the one the others are on.
      if (mid) s -= Math.min(1.7, Math.abs(((Math.atan2(px - C.x, pz - C.z) - base + 9.4248) % 6.2832) - 3.1416)) * 24 - walk * 0.35
      if (s > best) return
      const hid = !ctx.physics.sees(A.set(px, py + 0.75, pz), C)
      if (!hid) s += 26
      if (!ctx.physics.sees(A.set(px, py + 1.6, pz), C)) s += 13
      if (s < best) { best = s; id = n; low = hid; x = px; y = py; z = pz }
    }
    const list = this.o.cover
    if (list?.length) for (let i = 0, n = Math.min(list.length, order ? 26 : 16), k = Math.floor(Math.random() * list.length); i < n; i++, k++) { const c = list[k % list.length]!; test(c.at[0], c.at[1], c.at[2], k % list.length, 6) }
    const nav = ctx.navGrid
    if (nav) for (let i = 0; i < (list?.length ? 4 : 14); i++) { const p = nav.point(FREE, { from: me, max: 26, y: [me.y - 1.2, me.y + 1.2] }, B); if (p) test(p.x, p.y, p.z, -1, 0) }
    if (best === 1e9) return false
    taken.delete(this.spotId); this.spotId = id; if (id >= 0) taken.add(id)
    this.spot.set(x, y, z); this.low = low; this.has = true; this.peeks = 0
    return true
  }
  private go(state: Fighter['state'], t: number) { this.state = state; this.t = t }
  private duck(seconds: number) { if (this.state === 'post') { this.wait = seconds; return } this.go('hide', seconds) }
  /** Walks along his own way. Returns the metres left. */
  private walk(speed: number) {
    const { mob } = this, left = Math.hypot(this.spot.x - mob.position.x, this.spot.z - mob.position.z)
    if (left < 0.3) return left
    this.path?.aim(this.spot, 1 / 60)
    if (left > 1.2 && this.path?.dir(mob.position, DIR)) mob.steer(DIR.x * speed, DIR.z * speed)
    else { const k = Math.min(speed, 1.2 + left * 3) / left; mob.steer((this.spot.x - mob.position.x) * k, (this.spot.z - mob.position.z) * k) }
    return left
  }
  private stand(crouch: number, dt: number) { const b = this.body; b.crouch = damp(b.crouch, crouch, 7, dt); this.mob.collider.height = this.tall * (1 - b.crouch * 0.3) }

  private think(dt: number) {
    const { mob, body, ctx } = this
    this.look -= dt; this.t -= dt; this.wait -= dt; this.shy -= dt
    if (this.look <= 0) { this.look = 0.35 + Math.random() * 0.3; this.pickFoe(); this.seen = this.foe && ctx.physics.sees(this.eye(EYE, 0), this.foeEye(C)) && veil(ctx).between(EYE, C) < 0.6 ? 1 : 0; this.sight = this.seen > 0; if (this.calm) { if (this.foe && this.seen && mob.distance(this.foe.position) < this.o.calm! && (mob.offAngle(this.foe.position) < 1.1 || mob.distance(this.foe.position) < 2.4)) this.wake(0.35) } else if (this.seen) this.mind.sees(this.foe!.position as THREE.Vector3, this) }
    if (this.exit) {
      this.stand(0, dt); body.raise = 0; body.lean = damp(body.lean, 0, 6, dt)
      if ((this.walk(mob.speed * 1.1) < 1 || this.t < 8) && !this.seen || this.t < 0) mob.remove()
      return
    }
    if (this.calm) { this.stroll(dt); return }
    this.mind.tick(dt)
    this.fix = this.seen ? Math.min(3, this.fix + dt) : Math.max(0, this.fix - dt * 2)
    if (this.order && (this.until -= dt) <= 0) this.order = null
    const foe = this.foe, speed = mob.speed * (this.order === 'flank' ? 1.12 : 1)
    if (!foe) { this.stand(0, dt); body.raise = 0; body.lean = damp(body.lean, 0, 6, dt); body.aimPitch = damp(body.aimPitch, 0, 6, dt); if (this.has && this.state !== 'post') this.walk(speed * 0.3); return }
    const d = mob.distance(foe.position)
    body.aimPitch = damp(body.aimPitch, clamp(Math.atan2(this.foeEye(C).y - 0.2 - this.eye(EYE).y, Math.max(1, d)), -0.7, 0.7), 9, dt)
    switch (this.state) {
      case 'post': {
        const left = this.walk(speed * 0.8)
        if (left > 0.6) { this.stand(0, dt); return }
        this.idle = this.seen ? 0 : this.idle + dt
        if (this.idle > (this.o.patience ?? 1e9)) { this.has = false; this.go('run', 0); return }
        mob.face(foe.position); body.raise = this.wait < 0.4 ? 2 : 1; this.stand(this.wait > 0.5 ? 1 : 0, dt)
        if (this.wait <= 0 && this.seen) this.shoot(dt, d); else if (this.wait <= 0) this.wait = 0.6 + Math.random()
        return
      }
      case 'run': {
        if (!this.has || this.t < -9) { if (!mob.claim('think', 1, 0.05)) return; this.t = 0; if (!this.find()) { this.go('push', 2.5); return } }
        const left = this.walk(speed)
        this.still = Math.hypot(mob.position.x - this.lastX, mob.position.z - this.lastZ) < speed * dt * 0.2 ? this.still + dt : 0; this.lastX = mob.position.x; this.lastZ = mob.position.z
        this.stand(0, dt); body.raise = 1; body.lean = damp(body.lean, 0, 6, dt)
        if (left < 0.35 || (left < 1.6 && this.still > 0.4)) { mob.face(foe.position); this.go(this.low ? 'hide' : 'peek', 0.3 + Math.random() * 0.8) } else if (this.still > 1.4) { this.has = false; this.still = 0 }
        return
      }
      case 'hide': {
        this.stand(this.low ? 1 : 0.6, dt); body.raise = 1; mob.face(foe.position); body.lean = damp(body.lean, 0, 7, dt)
        if (this.rounds <= 0) { this.reload(); return }
        if (body.isPlaying('reload')) return
        // Seen while ducked: this place is worth nothing any more.
        if (this.peeks > 3 + this.side || (mob.every('flank', 0.8, 0.3) && this.t < 1.2 && ctx.physics.sees(this.eye(EYE, 1), this.foeEye(C)) && d < 30 && Math.random() < 0.6)) { this.has = false; this.go('run', 0); return }
        if (this.t <= 0) { this.peeks++; this.burst = 0; this.wait = lerpSkill(0.55, 0.22, this.skill); this.side = -this.side; this.go('peek', 1.6 + Math.random() * 1.2) }
        return
      }
      case 'peek': {
        this.stand(0, dt); body.raise = 2; mob.face(foe.position); body.lean = damp(body.lean, this.low ? 0 : this.side * 0.5, 5, dt)
        if (this.order === 'suppress') { if (this.rounds > 0) { if (this.wait <= 0) this.shoot(dt, d, this.seen ? undefined : this.mind.last); return } this.order = null }
        if (this.wait <= 0) this.shoot(dt, d)
        if (this.rounds <= 0 || this.t <= 0) { if (!this.seen && this.peeks > 1) { this.has = false; this.go('run', 0) } else this.duck(lerpSkill(2, 0.9, this.skill) * (0.6 + Math.random() * 0.8)) }
        return
      }
      case 'push': {
        // No cover anywhere: he keeps moving and shoots from the shoulder.
        this.stand(0, dt); body.raise = 2; mob.face(foe.position)
        const want = this.o.range ?? 14
        if (this.seen) mob.strafe(foe.position, this.side, want, 0.34); else mob.seek(foe.position, { speed: 0.7, stop: 4 })
        if (this.rounds <= 0) this.reload(); else if (!body.isPlaying('reload') && this.seen) this.shoot(dt, d)
        if (this.t <= 0) { this.side = -this.side; this.has = false; this.go('run', 0) }
        return
      }
      case 'march': this.march(dt, d)
    }
  }
  /** Nobody there yet: he stands about, looks around, walks to the next place of his beat. */
  private stroll(dt: number) {
    const { body, mob } = this, beat = this.o.beat
    this.stand(0, dt); body.raise = 0; body.aimPitch = damp(body.aimPitch, 0, 4, dt); this.rest -= dt
    if (!beat?.length) { if (this.rest < 0) { this.rest = 2.5 + Math.random() * 3; this.phase = (this.o.yaw ?? 0) + (Math.random() - 0.5) * 1.5 } mob.face(A.set(mob.position.x + Math.sin(this.phase), 0, mob.position.z + Math.cos(this.phase))); return }
    const q = beat[this.leg % beat.length]!.at; this.spot.set(q[0], q[1], q[2])
    if (this.rest > 0) return
    if (this.walk(1.5) < 0.6) { this.leg++; this.rest = 1.8 + Math.random() * 2.5 }
  }
  /** The heavy man: walks, stops, takes aim for a moment, fires for a long time, kneels to reload. */
  private march(dt: number, d: number) {
    const { mob, body } = this, foe = this.foe!, kneel = this.phase === 3
    mob.face(foe.position); body.lean = 0; this.stand(kneel ? 0.85 : 0, dt); body.raise = this.phase ? 2 : 1
    if (kneel) { if (!body.isPlaying('reload')) this.phase = 0; return }
    this.spot.copy(foe.position as THREE.Vector3)
    // With every burst he comes a little closer, but never so close that he fills the picture and nobody can miss.
    const stop = Math.max(6, (this.o.range ?? 9) - this.peeks)
    if (d < 3.6) { const k = (mob.speed * 0.6) / Math.max(0.5, d); mob.steer((mob.position.x - foe.position.x) * k, (mob.position.z - foe.position.z) * k) }
    if (this.phase === 0) { if (d > (this.seen ? stop : 4)) this.walk(mob.speed); if (this.seen && this.t <= 0 && d < 45) { this.phase = 1; this.t = 0.85; this.mind.say(this, 'heavy', 0.6) } return }
    if (this.phase === 1) { if (this.t <= 0) { this.phase = 2; this.t = 2.4; this.burst = 0; this.wait = 0 } return }
    if (d > stop) this.walk(mob.speed * 0.35)
    if (this.rounds > 0 && this.wait <= 0) this.shoot(dt, d, this.seen ? undefined : this.mind.last)
    if (this.rounds <= 0) { this.phase = 3; this.reload() } else if (this.t <= 0) { this.phase = 0; this.peeks++; this.t = 0.9 + Math.random() * 0.6 }
  }
  private reload() { if (this.body.isPlaying('reload')) return; heard(this.ctx, this.mob, 'reload-rifle', this.eye(EYE), 0.8); this.mind.say(this, 'reload', 0.5); this.body.play('reload', { onEnd: () => { this.rounds = GUN_STATS[this.kind].magazine } }) }
  private toss(to: THREE.Vector3) {
    this.grenades--
    const p = to.clone()
    this.mob.face(p)
    this.body.play('throw', { onHit: () => { if (this.dead) return; grenade(this.ctx, { from: this.eye(TIP).addScaledVector(DIR.set(Math.sin(this.mob.yaw), 0.4, Math.cos(this.mob.yaw)), 0.4), to: [p.x + (Math.random() - 0.5) * 3, p.y, p.z + (Math.random() - 0.5) * 3], hits: this.team === 'player' ? 'enemy' : 'player', damage: 95, by: this.mob }) } })
  }
  /** Fires a burst while he has one of the shared turns. */
  private shoot(_dt: number, d: number, blind?: THREE.Vector3) {
    const { ctx, mob, body } = this, g = GUN_STATS[this.kind], foe = this.foe!
    if (this.wait > 0 || (!this.seen && !blind) || mob.offAngle(blind ?? foe.position) > 0.35) return
    if (this.burst <= 0 && (this.order === 'suppress' || this.o.march)) this.burst = 6
    if (this.burst <= 0) { if (!mob.claim(`fire-${this.team}`, this.team === 'player' ? 3 : 2, 0.9)) { this.wait = 0.25; return } this.burst = g.auto ? 3 + Math.floor(Math.random() * 4) : 1 + Math.floor(Math.random() * 2) }
    this.burst--; this.rounds--
    this.wait = this.burst > 0 ? 1 / Math.min(g.rate, 9.5) : (this.order === 'suppress' || this.o.march ? 0.12 : g.auto ? 0.5 : 0.9) + Math.random() * lerpSkill(1.1, 0.35, this.skill)
    // Aims at the chest. Distance, running targets and pain spoil it.
    const v = (foe as { velocity?: THREE.Vector3 }).velocity, wide = lerpSkill(0.082, 0.014, this.skill) * (1 + (v ? Math.hypot(v.x, v.z) * 0.11 : 0)) * (this.shy > 0 && !this.o.march ? 1.8 : 1) * (1 + Math.max(0, 1 - this.fix / 2.2) * 1.5) * (blind ? 2.2 : this.order === 'suppress' ? 1.7 : 1), a = Math.random() * 6.2832, r = Math.sqrt(Math.random()) * wide * d
    const eye = this.eye(EYE); if (blind) C.copy(blind).setY(blind.y + 1.15); else { this.foeEye(C); C.y -= 0.32 }
    DIR.subVectors(C, eye); const l = DIR.length() || 1; DIR.divideScalar(l)
    A.set(-DIR.z, 0, DIR.x).normalize(); C.addScaledVector(A, Math.cos(a) * r); C.y += Math.sin(a) * r * 0.7; DIR.subVectors(C, eye).normalize()
    const mine = mob.collider.enabled; mob.collider.enabled = false
    const hit = ctx.physics.raycast(eye, DIR, g.range, { layers: ['world', 'prop', 'player', 'enemy'], ignore: mob }), who = hit?.owner as { hurt?: (n: number, o: object) => void; o?: { kind?: string } } | null
    mob.collider.enabled = mine
    // His own people in the line of fire: he waits.
    if (hit && hit.collider.layer === 'enemy' && who?.o?.kind === this.team) { this.burst = 0; this.wait = 0.4; return }
    const seen = () => { body.play('shoot'); body.weapon!.tip.getWorldPosition(TIP); shot(ctx, { at: TIP, dir: DIR, gun: this.kind as MuzzleGun, hit, by: mob }) }
    if (ctx.room.together) ctx.room.echo('shot', [this.kind, hit ? hit.point.clone() : eye.clone().addScaledVector(DIR, 90)], mob, seen); else seen()
    if (hit && hit.collider.layer === 'enemy') (who as { body?: { wound?: RealBody['wound'] } } | null)?.body?.wound?.(hit.point, DIR, 1)
    // Shot spreads: beyond a room it does little. And the last third of the player's health lasts longer, so that he has a moment to get away.
    const p = ctx.room.together ? ctx.room.folk.find((q) => q === (who as unknown)) : ctx.player, low = p && (who as unknown) === p && p.health < p.maxHealth * 0.35 ? 0.65 : 1, spread = g.pellets > 1 ? g.pellets * 0.6 * clamp(1.25 - d / 16, 0.2, 1) : 1
    if (hit && who?.hurt && (hit.collider.layer === 'player' || hit.collider.layer === 'enemy')) who.hurt(hit.collider.layer === 'player' ? this.damage * spread * low : g.damage * 0.6, { from: mob.position, point: hit.point.clone(), silent: hit.collider.layer === 'enemy' })
    this.o.onShot?.(mob)
  }
}
type Aim = { position: THREE.Vector3 }
const lerpSkill = (a: number, b: number, s: number) => a + (b - a) * clamp(s)
/** The fighter behind a mob, for orders of your own: fighterOf(mob)?.leave(place). */
export function fighterOf(ctx: Ctx, mob: Mob): Fighter | undefined { for (const f of fighters.get(ctx) ?? []) if (f.mob === mob) return f; return undefined }
const FREE = { next: Math.random } as never
const fighters = new WeakMap<Ctx, Set<Fighter>>(), taken = new Set<number>()

/** A soldier with a mind: ctx.mobs finds and hurts him like any other mob. */
export const fighter = (ctx: Ctx, o: FighterOptions): Mob => new Fighter(ctx, o).mob

export interface SquadOptions extends Omit<FighterOptions, 'at' | 'post' | 'role' | 'gun'> {
  /** Where they come from. The next man takes the next place. */ at: readonly Stand[]
  count?: number
  /** Mixed by turns. */ roles?: readonly Role[]; guns?: readonly GunKind[]
}
/** Several fighters at once. */
export function squad(ctx: Ctx, o: SquadOptions): Mob[] {
  const { at, count = 4, roles = ['rifleman', 'scout', 'rifleman', 'heavy'], guns = ['rifle', 'smg', 'rifle', 'lmg'], ...rest } = o, out: Mob[] = [], first = Math.floor(ctx.rng.next() * at.length)
  if (!at.length) throw new Error('squad(ctx, { at }): give at least one place, for example place.spawns')
  for (let i = 0; i < count; i++) { const s = at[(first + i) % at.length]!, lap = Math.floor(i / at.length); out.push(fighter(ctx, { ...rest, at: toVec([s.at[0] + lap * 1.1, s.at[1], s.at[2] + lap * 0.8]).clone(), yaw: s.turn, role: roles[i % roles.length], gun: guns[i % guns.length], seed: (o.seed ?? ctx.rng.int(1, 9999)) + i * 7 })) }
  return out
}
/** Call in setup with what will turn up later, so nobody causes a hitch when he walks in. The menu does not wait for them: their shapes are made while it is open. */
export function prepareSquad(ctx: Ctx, o: { side?: Side; roles?: readonly Role[]; guns?: readonly GunKind[] } = {}) {
  const guns = o.guns ?? ['rifle', 'smg', 'lmg'], first = gun(guns[0]!)
  first.object.visible = false; ctx.scene.add(first.object)
  prepareSoldiers(ctx, (o.roles ?? ['rifleman', 'scout', 'heavy']).map((role, i) => ({ side: o.side ?? 'urban', role, seed: i + 1 })), (i) => gun(guns[i % guns.length]!))
}
