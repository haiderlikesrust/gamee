import * as THREE from 'three'
import { clamp, damp, toVec, type Vec3 } from '../engine-next/math'
import type { HitInfo, Mob, Nav } from '../engine-next/mobs'
import type { Ctx } from '../engine-next/types'
import { grenade } from './grenade'
import { gun, type GunKind } from './guns'
import { shot, type GunKind as MuzzleGun } from './muzzle'
import { person, type PersonOptions } from './people'
import { GUN_STATS } from './recoil'
import type { Role, Side } from './outfit'
import { prepareBodies, soldier, type RealBody } from './soldier'
import { sound } from './sounds'

// Soldiers that fight like people: they run to cover, duck, come up, fire a
// short burst, duck again, reload behind it, move on when it no longer protects
// them, and take turns so that a whole squad does not shoot at once.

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
  /** Window or roof he holds and never leaves. */ post?: Stand
  /** Metres he likes to fight at. */ range?: number
  /** Hand grenades he carries, 0. */ grenades?: number
  onDeath?: (m: Mob, hit: HitInfo) => void
  onShot?: (m: Mob) => void
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), DIR = new THREE.Vector3(), EYE = new THREE.Vector3(), TIP = new THREE.Vector3()
type Field = { goalX: number; goalZ: number; age: number; near: number[]; cost: Float32Array }

/** The nav grid of the level with a goal of its own. Walls and floors are shared, only the distances are new. */
function route(nav: Nav): Nav {
  const mine = Object.create(nav) as Nav, m = mine as unknown as Field
  m.cost = new Float32Array((nav as unknown as Field).cost.length).fill(1e9); m.goalX = m.goalZ = 1e9; m.age = 9; m.near = []
  return mine
}

/** One man of a team. The state machine behind fighter(). */
export class Fighter {
  readonly body: RealBody; readonly mob: Mob; readonly team: string
  /** 'run', 'hide', 'peek', 'push' or 'post'. */ state: 'run' | 'hide' | 'peek' | 'push' | 'post' = 'run'
  rounds: number
  private readonly path: Nav | null; private readonly kind: GunKind; private readonly skill: number; private readonly damage: number
  private spot = new THREE.Vector3(); private spotId = -1; private has = false; private t = 0; private burst = 0; private wait = 0; private peeks = 0; private look = 0; private foe: Aim | null = null; private seen = 0; private shy = 0; private side = Math.random() < 0.5 ? 1 : -1; private low = false; private grenades: number; private tall: number
  private lastX = 0; private lastZ = 0; private still = 0

  constructor(private ctx: Ctx, readonly o: FighterOptions) {
    const kind = (this.kind = o.gun ?? 'rifle')
    this.body = (o.person ? person(o.person) : soldier({ side: o.side ?? 'urban', role: o.role, seed: o.seed })).hold(gun(kind))
    this.team = o.team ?? 'enemy'; this.skill = o.skill ?? 0.45; this.damage = o.damage ?? 7; this.rounds = GUN_STATS[kind].magazine; this.grenades = o.grenades ?? 0
    this.path = ctx.navGrid ? route(ctx.navGrid) : null
    this.mob = ctx.mobs.add({
      body: this.body, at: o.at as Vec3, yaw: o.yaw, kind: this.team, health: o.health ?? 100, speed: o.speed ?? (kind === 'lmg' ? 4.3 : 5.2), headshot: 1, turn: 8, weight: 0.3,
      think: (_m, dt) => this.think(dt),
      absorb: (_m, n, hit) => (this.team === 'player' && hit.from === ctx.player?.position ? 0 : n),
      onHurt: () => { this.shy = 1.2; if (this.state === 'peek') this.duck(0.8 + Math.random()) },
      onDeath: (m, hit) => { taken.delete(this.key()); fighters.get(ctx)?.delete(this); o.onDeath?.(m, hit) },
    })
    this.tall = this.mob.collider.height; this.look = Math.random() * 0.4
    let all = fighters.get(ctx); if (!all) fighters.set(ctx, (all = new Set())); all.add(this)
    ctx.run.own({ dispose: () => { all.delete(this); taken.delete(this.key()) } })
    if (o.post) { this.state = 'post'; this.spot.set(o.post.at[0], o.post.at[1], o.post.at[2]); this.has = true }
  }
  get dead() { return this.mob.dead }
  private key() { return this.spotId }
  private eye(out: THREE.Vector3, crouch = this.body.crouch) { const p = this.mob.position; return out.set(p.x, p.y + this.mob.height * (0.89 - crouch * 0.34), p.z) }

  /** Nearest living enemy, with a preference for those in sight. */
  private pickFoe() {
    const { ctx, mob } = this, p = ctx.player
    let best: Aim | null = null, score = 1e9
    this.eye(EYE, 0)
    const weigh = (a: Aim, eye: THREE.Vector3) => { const d = mob.distance(a.position), s = d + (ctx.physics.sees(EYE, eye) ? 0 : 25) + (a === this.foe ? -4 : 0); if (s < score) { score = s; best = a } }
    if (p && !p.dead && this.team !== 'player') weigh(p, p.eye)
    for (const f of fighters.get(ctx) ?? []) if (f !== this && !f.dead && f.team !== this.team) weigh(f.mob, f.eye(A))
    this.foe = best
  }
  private foeEye(out: THREE.Vector3) { const f = this.foe!; return 'eye' in f && (f.eye as unknown) instanceof THREE.Vector3 ? out.copy(f.eye as unknown as THREE.Vector3) : (f as Mob).eye(out) }

  /** Looks for a place that hides him when he ducks and lets him shoot when he stands up. */
  private find() {
    const { ctx, mob } = this, foe = this.foe!, want = this.o.range ?? (this.kind === 'sniper' ? 38 : this.kind === 'shotgun' ? 9 : this.kind === 'smg' ? 14 : 21), me = mob.position
    this.foeEye(C)
    let best = 1e9, id = -1, low = false, x = 0, y = 0, z = 0
    const test = (px: number, py: number, pz: number, n: number, bonus: number) => {
      const walk = Math.hypot(px - me.x, pz - me.z), far = Math.hypot(px - C.x, pz - C.z)
      if (far < 6 || walk > 42 || (n >= 0 && taken.has(n) && n !== this.spotId)) return
      let s = walk * 0.55 + Math.abs(far - want) * 0.8 - bonus + Math.random() * 7 + (n >= 0 && n === this.spotId ? 9 : 0)
      if (s > best) return
      const hid = !ctx.physics.sees(A.set(px, py + 0.75, pz), C)
      if (!hid) s += 26
      if (!ctx.physics.sees(A.set(px, py + 1.6, pz), C)) s += 13
      if (s < best) { best = s; id = n; low = hid; x = px; y = py; z = pz }
    }
    const list = this.o.cover
    if (list?.length) for (let i = 0, n = Math.min(list.length, 14), k = Math.floor(Math.random() * list.length); i < n; i++, k++) { const c = list[k % list.length]!; test(c.at[0], c.at[1], c.at[2], k % list.length, 6) }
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
    if (this.look <= 0) { this.look = 0.35 + Math.random() * 0.3; this.pickFoe(); this.seen = this.foe && ctx.physics.sees(this.eye(EYE, 0), this.foeEye(C)) ? 1 : 0 }
    const foe = this.foe, speed = mob.speed
    if (!foe) { this.stand(0, dt); body.raise = 0; body.lean = damp(body.lean, 0, 6, dt); body.aimPitch = damp(body.aimPitch, 0, 6, dt); if (this.has && this.state !== 'post') this.walk(speed * 0.3); return }
    const d = mob.distance(foe.position)
    body.aimPitch = damp(body.aimPitch, clamp(Math.atan2(this.foeEye(C).y - 0.2 - this.eye(EYE).y, Math.max(1, d)), -0.7, 0.7), 9, dt)
    switch (this.state) {
      case 'post': {
        const left = this.walk(speed * 0.8)
        if (left > 0.6) { this.stand(0, dt); return }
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
        if (this.t <= 0) { if (this.grenades > 0 && d > 9 && d < 28 && !this.seen && Math.random() < 0.3) { this.toss(); this.t = 1.6; return } this.peeks++; this.burst = 0; this.wait = lerpSkill(0.55, 0.22, this.skill); this.side = -this.side; this.go('peek', 1.6 + Math.random() * 1.2) }
        return
      }
      case 'peek': {
        this.stand(0, dt); body.raise = 2; mob.face(foe.position); body.lean = damp(body.lean, this.low ? 0 : this.side * 0.5, 5, dt)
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
      }
    }
  }
  private reload() { if (this.body.isPlaying('reload')) return; sound(this.ctx, 'reload-rifle', { at: this.eye(EYE), volume: 0.8 }); this.body.play('reload', { onEnd: () => { this.rounds = GUN_STATS[this.kind].magazine } }) }
  private toss() {
    this.grenades--
    this.body.play('throw', { onHit: () => { if (this.dead || !this.foe) return; const p = this.foe.position; grenade(this.ctx, { from: this.eye(TIP).addScaledVector(DIR.set(Math.sin(this.mob.yaw), 0.4, Math.cos(this.mob.yaw)), 0.4), to: [p.x + (Math.random() - 0.5) * 3, p.y, p.z + (Math.random() - 0.5) * 3], hits: this.team === 'player' ? 'enemy' : 'player', damage: 95, by: this.mob }) } })
  }
  /** Fires a burst while he has one of the shared turns. */
  private shoot(dt: number, d: number) {
    const { ctx, mob, body } = this, g = GUN_STATS[this.kind], foe = this.foe!
    if (this.wait > 0 || !this.seen || mob.offAngle(foe.position) > 0.35) return
    if (this.burst <= 0) { if (!mob.claim(`fire-${this.team}`, this.team === 'player' ? 3 : 2, 0.9)) { this.wait = 0.25; return } this.burst = g.auto ? 3 + Math.floor(Math.random() * 4) : 1 + Math.floor(Math.random() * 2) }
    this.burst--; this.rounds--
    this.wait = this.burst > 0 ? 1 / Math.min(g.rate, 9.5) : (g.auto ? 0.5 : 0.9) + Math.random() * lerpSkill(1.1, 0.35, this.skill)
    // Aims at the chest. Distance, running targets and pain spoil it.
    const v = (foe as { velocity?: THREE.Vector3 }).velocity, wide = lerpSkill(0.05, 0.013, this.skill) * (1 + (v ? Math.hypot(v.x, v.z) * 0.11 : 0)) * (this.shy > 0 ? 1.8 : 1), a = Math.random() * 6.2832, r = Math.sqrt(Math.random()) * wide * d
    const eye = this.eye(EYE); this.foeEye(C); C.y -= 0.32
    DIR.subVectors(C, eye); const l = DIR.length() || 1; DIR.divideScalar(l)
    A.set(-DIR.z, 0, DIR.x).normalize(); C.addScaledVector(A, Math.cos(a) * r); C.y += Math.sin(a) * r * 0.7; DIR.subVectors(C, eye).normalize()
    const mine = mob.collider.enabled; mob.collider.enabled = false
    const hit = ctx.physics.raycast(eye, DIR, g.range, { layers: ['world', 'prop', 'player', 'enemy'], ignore: mob }), who = hit?.owner as { hurt?: (n: number, o: object) => void; o?: { kind?: string } } | null
    mob.collider.enabled = mine
    // His own people in the line of fire: he waits.
    if (hit && hit.collider.layer === 'enemy' && who?.o?.kind === this.team) { this.burst = 0; this.wait = 0.4; return }
    body.play('shoot'); body.weapon!.tip.getWorldPosition(TIP)
    shot(ctx, { at: TIP, dir: DIR, gun: this.kind as MuzzleGun, hit, by: mob })
    if (hit && hit.collider.layer === 'enemy') (who as { body?: { wound?: RealBody['wound'] } } | null)?.body?.wound?.(hit.point, DIR, 1)
    if (hit && who?.hurt && (hit.collider.layer === 'player' || hit.collider.layer === 'enemy')) who.hurt(hit.collider.layer === 'player' ? this.damage * g.pellets * (g.pellets > 1 ? 0.6 : 1) : g.damage * 0.6, { from: mob.position, point: hit.point.clone(), silent: hit.collider.layer === 'enemy' })
    this.o.onShot?.(mob)
  }
}
type Aim = { position: THREE.Vector3 }
const lerpSkill = (a: number, b: number, s: number) => a + (b - a) * clamp(s)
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
/** Call in setup with what will turn up later, so nobody causes a hitch when he walks in. */
export function prepareSquad(ctx: Ctx, o: { side?: Side; roles?: readonly Role[]; guns?: readonly GunKind[] } = {}) {
  const guns = o.guns ?? ['rifle', 'smg', 'lmg']
  prepareBodies(ctx, (o.roles ?? ['rifleman', 'scout', 'heavy']).map((role, i) => soldier({ side: o.side ?? 'urban', role, seed: i + 1 }).hold(gun(guns[i % guns.length]!))))
}
