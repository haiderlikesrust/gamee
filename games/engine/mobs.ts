import * as THREE from 'three'
import { Character } from './character'
import { Creature } from './creatures'
import type { Crowd, CrowdMember } from './crowd'
import { angleDelta, clamp, damp, dampAngle, Rng, toVec, type ColorLike, type Vec3 } from './math'
import { pickupModel, type PickupKind } from './models'
import { Physics, type Collider } from './physics'
import { Track } from './mate'
import type { Player } from './players'
import type { SeatX } from './room'
import type { Ctx } from './types'

// Enemies and allies: path finding, movement, health, hit feedback, attack
// turns and waves. A game describes how a kind thinks. The rest is here.

// ---- Paths ------------------------------------------------------------------

export interface NavOptions { /** Half size of the walkable square, or [xMin, zMin, xMax, zMax]. */ area: number | [number, number, number, number]; cell?: number; radius?: number; height?: number; /** Biggest climb between two cells. */ climb?: number; /** Biggest drop walkers jump down. */ drop?: number }

const FLOORS = 3
/** Walkable grid with several floors, made from the colliders. Build it after the level. */
export class Nav {
  readonly w: number; readonly d: number; readonly cell: number
  private x0: number; private z0: number
  private y: Float32Array; private free: Uint8Array; private cost: Float32Array; private heap: Int32Array
  private links: Int32Array; private drop: number; private climb: number
  private goalX = 1e9; private goalZ = 1e9; private goalY = 0; private age = 9
  readonly open: number[] = []
  /** The grid this one was made from. */
  of: Nav | null = null
  /** The same grid with another goal, for games with several people. */
  fork(): Nav { return Object.assign(Object.create(Nav.prototype) as Nav, this, { of: this, cost: new Float32Array(this.cost.length).fill(1e9), goalX: 1e9, goalZ: 1e9, age: 9, near: [] }) }

  constructor(private physics: Physics, o: NavOptions) {
    const a = typeof o.area === 'number' ? [-o.area, -o.area, o.area, o.area] as const : o.area, c = (this.cell = o.cell ?? 1), r = o.radius ?? 0.45, h = o.height ?? 1.8
    this.x0 = a[0]; this.z0 = a[1]; this.w = Math.ceil((a[2] - a[0]) / c); this.d = Math.ceil((a[3] - a[1]) / c); this.climb = o.climb ?? 0.8; this.drop = o.drop ?? 5
    const n = this.w * this.d * FLOORS
    if (n > 400_000) throw new Error('The nav area is too large. Use a bigger cell or a smaller area.')
    this.y = new Float32Array(n).fill(NaN); this.free = new Uint8Array(n); this.cost = new Float32Array(n); this.heap = new Int32Array(n * 9); this.links = new Int32Array(n * 8).fill(-1)
    const p = new THREE.Vector3()
    for (let z = 0; z < this.d; z++) for (let x = 0; x < this.w; x++) {
      const wx = this.x0 + (x + 0.5) * c, wz = this.z0 + (z + 0.5) * c
      let top = Infinity
      for (let f = 0; f < FLOORS; f++) {
        const y = physics.groundAt(wx, wz, top)
        if (y === -Infinity || y >= top - 0.01) break
        const i = this.id(x, z, f), slope = physics.groundNormal.y
        this.y[i] = y
        p.set(wx, y + h * 0.55, wz)
        this.free[i] = slope > 0.62 && physics.ceilingAt(wx, wz, y + 0.3, 0.1) > y + h && !physics.sphereContact(p, r) ? 1 : 0
        if (this.free[i]) this.open.push(i)
        top = y - h * 0.8
      }
    }
    for (const i of this.open) {
      const f = i % FLOORS, k = (i - f) / FLOORS, x = k % this.w, z = (k - x) / this.w
      for (let s = 0; s < 8; s++) {
        const nx = x + DX[s]!, nz = z + DZ[s]!
        if (nx < 0 || nz < 0 || nx >= this.w || nz >= this.d) continue
        // Links point from a cell to where a walker standing there can come FROM.
        let best = -1, gap = 1e9
        for (let g = 0; g < FLOORS; g++) { const j = this.id(nx, nz, g), dy = this.y[i]! - this.y[j]!; if (this.free[j] && dy <= this.climb * (s > 3 ? 1.4 : 1) && dy >= -this.drop && Math.abs(dy) < gap) { gap = Math.abs(dy); best = j } }
        if (best >= 0 && s > 3 && !(this.anyFree(x + DX[s]!, z) && this.anyFree(x, z + DZ[s]!))) best = -1
        this.links[i * 8 + s] = best
      }
    }
  }
  private anyFree(x: number, z: number) { for (let f = 0; f < FLOORS; f++) if (this.free[this.id(x, z, f)]) return true; return false }
  private id(x: number, z: number, f: number) { return (z * this.w + x) * FLOORS + f }
  private at(x: number, y: number, z: number) {
    const cx = clamp(Math.floor((x - this.x0) / this.cell), 0, this.w - 1), cz = clamp(Math.floor((z - this.z0) / this.cell), 0, this.d - 1)
    let best = -1, d = 1e9
    for (let r = 0; r < 3 && best < 0; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
      const nx = cx + dx, nz = cz + dz
      if (nx < 0 || nz < 0 || nx >= this.w || nz >= this.d) continue
      for (let f = 0; f < FLOORS; f++) { const i = this.id(nx, nz, f); if (!this.free[i]) continue; const q = Math.abs(this.y[i]! - y) * 2 + Math.hypot(dx, dz) + (this.y[i]! > y + 1.6 ? 6 : 0); if (q < d) { d = q; best = i } }
    }
    return best
  }
  /** Points every path at a goal. The engine calls it for the player each update. It only works when the goal moved. */
  aim(goal: { x: number; y: number; z: number }, dt = 1) {
    this.age += dt
    if (this.age < 0.2 || (Math.hypot(goal.x - this.goalX, goal.z - this.goalZ) < this.cell * 0.6 && Math.abs(goal.y - this.goalY) < 0.5)) return
    this.goalX = goal.x; this.goalZ = goal.z; this.goalY = goal.y; this.age = 0
    const cost = this.cost.fill(1e9), start = this.at(goal.x, goal.y, goal.z)
    if (start < 0) return
    // A queue with small steps is close enough to the shortest path and never allocates.
    const q = this.heap; let a = 0, b = 0
    cost[start] = 0; q[b++] = start
    while (a < b && b < q.length - 8) {
      const i = q[a++]!, ci = cost[i]!
      for (let s = 0; s < 8; s++) { const j = this.links[i * 8 + s]!; if (j < 0) continue; const c = ci + (s > 3 ? 1.414 : 1); if (c < cost[j]! - 1e-4) { cost[j] = c; q[b++] = j } }
    }
  }
  /** Direction to walk from here to the goal. Returns false when there is no way. */
  dir(from: { x: number; y: number; z: number }, out: THREE.Vector3): boolean {
    const i = this.at(from.x, from.y, from.z)
    out.set(0, 0, 0)
    if (i < 0 || this.cost[i]! >= 1e9) return false
    if (this.cost[i]! < 1.5) { out.set(this.goalX - from.x, 0, this.goalZ - from.z).normalize(); return true }
    // Look two cells ahead so walkers cut corners instead of following the grid.
    let k = i
    for (let step = 0; step < 2; step++) { let best = k, c = this.cost[k]!; for (const n of this.around(k)) if (this.cost[n]! < c) { c = this.cost[n]!; best = n } k = best }
    const f = k % FLOORS, m = (k - f) / FLOORS, x = m % this.w, z = (m - x) / this.w
    out.set(this.x0 + (x + 0.5) * this.cell - from.x, 0, this.z0 + (z + 0.5) * this.cell - from.z)
    if (out.lengthSq() < 0.01) return false
    out.normalize()
    return true
  }
  /** True when the paths lead to this point. */
  leads(p: { x: number; z: number }) { return Math.hypot(p.x - this.goalX, p.z - this.goalZ) < 3 }
  /** False inside walls. True outside the area, where nothing is known. */
  walkable(x: number, y: number, z: number) {
    const cx = Math.floor((x - this.x0) / this.cell), cz = Math.floor((z - this.z0) / this.cell)
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.d) return true
    for (let f = 0; f < FLOORS; f++) { const i = this.id(cx, cz, f); if (this.free[i] && Math.abs(this.y[i]! - y) < 1.6) return true }
    return false
  }
  private near: number[] = []
  private around(i: number) {
    // Links store where one can come from, so look for neighbours that list us.
    const out = this.near, f = i % FLOORS, k = (i - f) / FLOORS, x = k % this.w, z = (k - x) / this.w
    out.length = 0
    for (let s = 0; s < 8; s++) { const nx = x + DX[s]!, nz = z + DZ[s]!; if (nx < 0 || nz < 0 || nx >= this.w || nz >= this.d) continue; const back = BACK[s]!; for (let g = 0; g < FLOORS; g++) { const j = this.id(nx, nz, g); if (this.free[j] && this.links[j * 8 + back] === i) out.push(j) } }
    return out
  }
  /** Path length in metres to the goal, or Infinity. */
  distance(from: { x: number; y: number; z: number }) { const i = this.at(from.x, from.y, from.z); return i < 0 || this.cost[i]! >= 1e9 ? Infinity : this.cost[i]! * this.cell }
  /** Random walkable point that can reach the goal. */
  point(rng: Rng, o: { from?: { x: number; z: number }; min?: number; max?: number; /** Lowest and highest floor height. */ y?: [number, number] } = {}, out = new THREE.Vector3()): THREE.Vector3 | null {
    for (let n = 0; n < 60 && this.open.length; n++) {
      const i = this.open[Math.floor(rng.next() * this.open.length)]!, f = i % FLOORS, k = (i - f) / FLOORS, x = k % this.w, z = (k - x) / this.w
      out.set(this.x0 + (x + 0.5) * this.cell, this.y[i]!, this.z0 + (z + 0.5) * this.cell)
      if (this.goalX < 1e8 && this.cost[i]! >= 1e9) continue
      if (o.y && (out.y < o.y[0] || out.y > o.y[1])) continue
      if (o.from) { const d = Math.hypot(out.x - o.from.x, out.z - o.from.z); if (d < (o.min ?? 0) || d > (o.max ?? 1e9)) continue }
      return out
    }
    return null
  }
}
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1], BACK = [1, 0, 3, 2, 7, 6, 5, 4]

// ---- Mobs -------------------------------------------------------------------

export interface HitInfo { from?: { x: number; z: number }; point?: THREE.Vector3; crit?: boolean; knock?: number; silent?: boolean; /** What did it, for a game that tells grenades from bullets. */ cause?: string; /** With others: number of the seat that did it, null for nobody. The engine fills it in. */ by?: number | null }

export interface MobOptions {
  body: Character | Creature
  at: Vec3 | THREE.Vector3
  kind?: string
  yaw?: number
  health?: number
  speed?: number
  /** Turn speed. 4 is heavy, 10 is quick. */
  turn?: number
  /** Metres above the floor. Flying mobs ignore the nav grid and steer around walls. */
  fly?: number
  radius?: number
  height?: number
  /** Extra damage for shots at the head. 0 turns the head hitbox off. */
  headshot?: number
  /** Knockback and stagger resistance: 0 light, 1 immovable. */
  weight?: number
  /** Your brain. Runs every update while it lives. */
  think?: (m: Mob, dt: number) => void
  /** Called before a hit counts, for shields, armour and weak spots. Return the damage that gets through. 0 stops the hit. */
  absorb?: (m: Mob, amount: number, hit: HitInfo) => number
  onHurt?: (m: Mob, amount: number, hit: HitInfo) => void
  onDeath?: (m: Mob, hit: HitInfo) => void
  /** Colour of sparks and debris. */
  color?: ColorLike
  /** Seconds the body stays after death. */
  linger?: number
}

let ids = 0
export class Mob {
  readonly id = ++ids
  readonly position = new THREE.Vector3()
  readonly velocity = new THREE.Vector3()
  yaw = 0
  health: number; maxHealth: number
  speed: number
  dead = false
  /** Seconds alive. */
  age = 0
  /** Seconds it cannot act after a heavy hit. */
  stunned = 0
  grounded = true
  kind: string
  readonly body: Character | Creature
  readonly radius: number; readonly height: number
  readonly collider: Collider; readonly head: Collider | null
  /** Free space for your own values. */
  data: Record<string, any> = {}
  readonly o: MobOptions
  /** Seat of whoever hit it last, null for nobody. With others, compare it with ctx.room.me.n before you count something for this player. */
  by: number | null = null
  /** The same number on every screen. */
  readonly net: number
  /** Set by the room. ledger: health that no hit on its way has taken yet, only right at the host. */
  /** Made by something that is not told again: whoever comes late gets it with the state of the game, see room.carry. */
  passing = false
  seat: SeatX | null = null; puppet: ((dt: number) => boolean) | null = null; ledger: number; readonly track = new Track(); from: SeatX | null = null; off = 0; prey: Player | null = null
  private wish = new THREE.Vector3(); private wishYaw: number | null = null; private timers = new Map<string, number>(); private stuck = 0; private side = 1; private gone = 0; private noise = Math.random() * 100

  constructor(private ctx: Ctx, o: MobOptions) {
    const b = o.body
    this.o = o; this.body = b; this.kind = o.kind ?? 'mob'
    this.health = this.maxHealth = this.ledger = o.health ?? 60; this.speed = o.speed ?? 3.6
    this.radius = o.radius ?? b.radius; this.height = o.height ?? b.height
    this.position.copy(toVec(o.at)); this.yaw = o.yaw ?? 0
    if (o.fly) this.position.y += o.fly
    const low = o.fly ? -this.height / 2 : 0
    this.collider = ctx.physics.add({ kind: 'capsule', at: [0, 0, 0], radius: this.radius, height: this.height * (o.headshot && !o.fly ? 0.84 : 1), layer: 'enemy', solid: false, owner: this, tag: 'body' })
    this.head = o.headshot ? ctx.physics.add({ kind: 'sphere', at: [0, 0, 0], radius: this.height * (o.fly ? 0.2 : 0.13), layer: 'enemy', solid: false, owner: this, tag: 'head' }) : null
    this.low = low
    ctx.scene.add(b.object); ctx.smooth(b.object)
    this.sync()
    this.net = ctx.room.number(this, 'ctx.mobs.add()')
  }
  private low: number
  private sync() {
    const p = this.position, o = this.body.object
    o.position.copy(p); o.rotation.y = this.yaw
    this.collider.move(p.x, p.y + this.low, p.z)
    if (this.head) { if (this.o.fly) this.head.move(p.x + Math.sin(this.yaw) * this.radius * 0.72, p.y, p.z + Math.cos(this.yaw) * this.radius * 0.72); else { const h = this.height * (this.body instanceof Character ? 1 - this.body.crouch * 0.28 : 1); this.head.move(p.x + Math.sin(this.yaw) * 0.05, p.y + h * 0.9, p.z + Math.cos(this.yaw) * 0.05) } }
  }
  /** Middle of the body, for aiming and effects. */
  center(out = new THREE.Vector3()) { return out.set(this.position.x, this.position.y + (this.o.fly ? 0 : this.height * 0.55), this.position.z) }
  eye(out = new THREE.Vector3()) { return out.set(this.position.x, this.position.y + (this.o.fly ? 0 : this.height * 0.88), this.position.z) }

  // ---- For your think function ----
  /** Player the mob cares about, or null when there is none alive. */
  get target(): Player | null { if (this.ctx.room.together) return this.ctx.room.target(this); const p = this.ctx.player; return p && !p.dead ? p : null }
  /** Flat distance to a point, or to the player. */
  distance(p: { x: number; z: number } | null = this.target?.position ?? null) { return p ? Math.hypot(p.x - this.position.x, p.z - this.position.z) : Infinity }
  /** Clear line from the mob's eyes to a point, or to the player's. */
  sees(p: THREE.Vector3 | null = this.target?.eye ?? null) { return p !== null && this.ctx.physics.sees(this.eye(E1), p) }
  /** True once every `seconds`. Each name has its own clock. */
  every(name: string, seconds: number, spread = 0) { const t = this.timers.get(name) ?? 0; if (this.age < t) return false; this.timers.set(name, this.age + seconds * (1 + (Math.random() - 0.5) * 2 * spread)); return true }
  /** Starts or restarts a clock so every() waits that long. */
  wait(name: string, seconds: number) { this.timers.set(name, this.age + seconds) }
  /** Walks to the player along the nav grid, or straight to a point. Stops at `stop` metres. Returns the distance. */
  seek(p: { x: number; y: number; z: number } | null = this.target?.position ?? null, o: { speed?: number; stop?: number; direct?: boolean } = {}) {
    if (!p) return Infinity
    const d = this.distance(p)
    if (d <= (o.stop ?? 0)) return d
    const { room } = this.ctx, aim = room.together ? this.prey : this.target, sp = (o.speed ?? 1) * this.speed, toPlayer = aim !== null && p === aim.position, nav = toPlayer && room.together ? room.grid(aim) : this.ctx.navGrid
    if (!this.o.fly && !o.direct && nav && toPlayer && nav.dir(this.position, D1)) this.wish.addScaledVector(D1, sp)
    else { D1.set(p.x - this.position.x, 0, p.z - this.position.z).normalize(); if (this.stuck > 0.25) { const c = 0.35, s = this.side; D1.set(D1.x * c - D1.z * s, 0, D1.z * c + D1.x * s).normalize() } this.wish.addScaledVector(D1, sp) }
    return d
  }
  /** Circles a point. side 1 or -1. Keeps about `distance` metres away. */
  strafe(p: { x: number; z: number }, side: number, distance: number, speed = 0.7) {
    const dx = p.x - this.position.x, dz = p.z - this.position.z, d = Math.hypot(dx, dz) || 1, push = clamp((d - distance) / 3, -1, 1)
    this.wish.x += ((-dz / d) * side + (dx / d) * push) * speed * this.speed; this.wish.z += ((dx / d) * side + (dz / d) * push) * speed * this.speed
  }
  /** Adds to where it wants to go this update, in metres per second. */
  steer(x: number, z: number) { this.wish.x += x; this.wish.z += z }
  /** Turns toward a point. Without it the mob faces where it walks. */
  face(p: { x: number; z: number }) { this.wishYaw = Math.atan2(p.x - this.position.x, p.z - this.position.z) }
  /** How far off the facing is from a point, radians. */
  offAngle(p: { x: number; z: number }) { return Math.abs(angleDelta(this.yaw, Math.atan2(p.x - this.position.x, p.z - this.position.z))) }
  /** Takes one of a few shared turns, so a crowd does not attack at once. The turn ends after `seconds`. */
  claim(name: string, slots: number, seconds: number) { return this.ctx.mobs.claim(this, name, slots, seconds) }
  jump(speed: number, vx = 0, vz = 0) { this.velocity.set(vx, speed, vz); this.grounded = false; this.leap = true }
  private leap = false

  /** Takes health. Shows sparks, flash, number, hit marker and knockback. Returns true when it died. */
  hurt(amount: number, hit: HitInfo = {}): boolean {
    if (this.dead || !(amount > 0)) return false
    amount *= this.ctx.run.boost('damage')
    if (this.ctx.room.together || this.seat) return this.ctx.room.strike(this, amount, hit)
    this.by = 0
    if (this.o.absorb) { amount = this.o.absorb(this, amount, hit); if (this.dead || !(amount > 0)) return this.dead }
    this.flinch(amount, hit)
    return this.wound(amount, hit)
  }
  /** With others a hit is seen and heard at once, before the host has counted it. */
  flinch(amount: number, hit: HitInfo, mine = true) {
    const { fx, hud, audio, room } = this.ctx, crit = !!hit.crit, at = hit.point ?? this.center(E1)
    // Blows of the others are seen less than the own ones, and never over a sign of the enemy itself. Else four people make one white lump of it.
    if (mine) this.body.flash(crit ? '#ffe08a' : '#ffffff', 0.12, crit ? 0.95 : 0.75); else if (!this.body.lit) this.body.flash('#ffffff', 0.1, 0.3)
    if (hit.silent) return
    fx.sparks(at, this.o.color ?? '#ffc46b', (crit ? 16 : 8) * (mine ? 1 : 0.5))
    if (room.solo) fx.number(E2.copy(at).setY(at.y + 0.3), amount, { big: crit, color: crit ? '#ffcf4a' : undefined })
    if (mine) audio.play(crit ? 'headshot' : 'hit', { volume: 0.9, vary: 0.1 })
    if (mine && (room.together || this.seat)) hud.hitMarker(crit ? 'crit' : 'hit')
  }
  /** What a hit that counts does. mine: the player here did it. */
  wound(amount: number, hit: HitInfo, mine = true): boolean {
    const { hud, audio, fx, room } = this.ctx, crit = !!hit.crit, weight = this.o.weight ?? 0
    this.health -= amount
    if (room.together && !hit.silent) { if (mine) fx.number((hit.point ? E2.copy(hit.point) : this.center(E2)).setY((hit.point?.y ?? E2.y) + 0.3), amount, { big: crit, color: crit ? '#ffcf4a' : undefined }); else this.flinch(amount, hit, false) }
    if (hit.from) { const dx = this.position.x - hit.from.x, dz = this.position.z - hit.from.z, l = Math.hypot(dx, dz) || 1, k = (hit.knock ?? 1.2) * (1 - weight); this.velocity.x += (dx / l) * k; this.velocity.z += (dz / l) * k }
    if (this.body instanceof Character && weight < 0.8) this.body.play('hit')
    this.o.onHurt?.(this, amount, hit)
    if (this.health > 0) { if (!hit.silent && room.solo) hud.hitMarker(crit ? 'crit' : 'hit'); return false }
    this.dead = true; this.health = 0; if (mine) hud.hitMarker('kill')
    this.puppet = null
    this.collider.enabled = false; if (this.head) this.head.enabled = false
    if (this.body instanceof Creature) this.body.die(); else this.body.play('death', { fade: 0.08 })
    if (hit.from) { const dx = this.position.x - hit.from.x, dz = this.position.z - hit.from.z, l = Math.hypot(dx, dz) || 1, k = (hit.knock ?? 1.2) * 2.2 * (1 - weight); this.velocity.x += (dx / l) * k; this.velocity.z += (dz / l) * k }
    if (mine) audio.play('kill', { volume: 0.9 })
    this.o.onDeath?.(this, hit)
    return true
  }
  /** Stops it acting for a while. */
  stun(seconds: number) { if (this.dead || (this.o.weight ?? 0) >= 1) return; this.stunned = Math.max(this.stunned, seconds); if (this.body instanceof Character && seconds > 0.4) this.body.play('stagger', { seconds: Math.max(0.7, seconds) }) }

  /** Called by the engine. Returns false when it can be removed. */
  update(dt: number): boolean {
    const p = this.position, v = this.velocity, ph = this.ctx.physics
    this.age += dt; this.wish.set(0, 0, 0); this.wishYaw = null
    if (this.puppet) return this.puppet(dt)
    if (this.dead) { this.gone += dt; if (this.gone > (this.o.linger ?? 2.4)) return false }
    else if (this.stunned > 0) this.stunned -= dt
    else this.o.think?.(this, dt)
    const w = this.wish, k = this.grounded || this.o.fly ? (this.dead ? 3 : 8) : 0.6
    if (!this.dead) this.ctx.mobs.spread(this, w)
    if (!this.leap) { v.x = damp(v.x, w.x, k, dt); v.z = damp(v.z, w.z, k, dt) }
    const wantSpeed = Math.hypot(w.x, w.z)
    if (this.o.fly) {
      const floor = ph.groundAt(p.x, p.z, p.y + 1.5), alt = this.dead ? 0 : this.o.fly
      if (this.dead) v.y -= 16 * dt; else v.y = damp(v.y, (floor + alt + Math.sin(this.age * 1.7 + this.noise) * 0.22 - p.y) * 3, 5, dt)
      p.addScaledVector(v, dt)
      if (ph.sphereContact(p, this.radius)) { p.addScaledVector(ph.contactNormal, ph.contactDepth); const n = v.dot(ph.contactNormal); if (n < 0) v.addScaledVector(ph.contactNormal, -n * (this.dead ? 1.4 : 1)); if (!this.dead && Math.abs(ph.contactNormal.y) < 0.5) { this.stuck += dt * 4; v.y += 2 * dt } }
      this.grounded = true
    } else {
      v.y -= ph.gravity * dt
      const x = p.x, z = p.z, r = ph.moveCharacter(p, v, dt, { radius: this.radius * 0.85, height: this.height, step: 0.6, grounded: this.grounded })
      this.grounded = r.grounded
      if (r.grounded && this.leap && v.y <= 0) this.leap = false
      if (r.landed > 6) this.ctx.fx.dust(p, 1)
      if (wantSpeed > 0.5 && Math.hypot(p.x - x, p.z - z) < wantSpeed * dt * 0.25) this.stuck += dt
    }
    // Something in the way: try the other side for a moment.
    if (this.stuck > 0.9) { this.side = -this.side; this.stuck = 0.3 }
    this.stuck = Math.max(0, this.stuck - dt * 0.4)
    if (!this.dead) {
      const yaw = this.wishYaw ?? (wantSpeed > 0.4 ? Math.atan2(v.x, v.z) : null)
      if (yaw !== null && this.stunned <= 0) this.yaw = dampAngle(this.yaw, yaw, this.o.turn ?? 7, dt)
    }
    this.sync()
    const b = this.body
    if (b instanceof Character) { b.grounded = this.grounded; b.rise = v.y }
    b.move(this.dead ? 0 : v.x, this.dead ? 0 : v.z); b.update(dt)
    return p.y > -60
  }
  /** Another browser moves it: here it only walks where it was a moment ago. */
  follow(at: THREE.Vector3, v: THREE.Vector3, yaw: number, dt: number) {
    this.position.copy(at); this.velocity.copy(v); this.yaw = yaw; this.sync()
    const b = this.body
    if (b instanceof Character) { b.grounded = this.grounded; b.rise = v.y }
    b.move(this.dead ? 0 : v.x, this.dead ? 0 : v.z); b.update(dt)
  }
  /** host: this browser thinks for it from now on. */
  lead(host: boolean) {
    if (host || this.dead) { if (this.puppet) this.ledger = this.health; this.puppet = null; this.track.clear(); return }
    this.puppet = (dt) => {
      const { room, time } = this.ctx
      if (this.track.at(time.now - (this.from ? room.lateOf(this.from) : 0.15), HERE)) this.follow(HERE.position, HERE.velocity, HERE.yaw, dt); else this.follow(this.position, HERE.velocity.set(0, 0, 0), this.yaw, dt)
      return true
    }
  }
  dispose() { this.ctx.room.forget(this.net); this.collider.remove(); this.head?.remove(); this.body.dispose() }
  /** Takes it out of the game without a death. */
  remove() { this.ctx.mobs.remove(this) }
}
const HERE = { position: new THREE.Vector3(), velocity: new THREE.Vector3(), yaw: 0, pitch: 0, grounded: true }
const D1 = new THREE.Vector3(), E1 = new THREE.Vector3(), E2 = new THREE.Vector3()

/** Mobs, and members of a crowd made with enemy: true. */
export type Foe = Mob | CrowdMember

export class Mobs {
  /** Everything in the world, including bodies that are still falling. */
  readonly list: Mob[] = []
  /** Crowds made with enemy: true. nearest, inArc and blast find their members too. */
  readonly crowds = new Set<Crowd>()
  private turns = new Map<string, { mob: Mob; until: number }[]>()
  private clock = 0
  constructor(private ctx: Ctx) {}
  add(o: MobOptions) { const m = new Mob(this.ctx, o); this.list.push(m); return m }
  /** How many are alive, optionally of one kind. */
  count(kind?: string) { let n = 0; for (const m of this.list) if (!m.dead && (kind ? m.kind === kind : !m.seat)) n++; return n }
  /** Closest living mob to a point within a range. */
  nearest(p: { x: number; z: number }, range = Infinity, ok?: (m: any) => boolean): Foe | null { let best: Foe | null = null, d = range; for (const c of this.crowds) for (const m of c.list) { if (m.dead || (ok && !ok(m))) continue; const q = Math.hypot(m.x - p.x, m.z - p.z); if (q < d) { d = q; best = m } } for (const m of this.list) { if (m.dead || (ok && !ok(m))) continue; const q = Math.hypot(m.position.x - p.x, m.position.z - p.z); if (q < d) { d = q; best = m } } return best }
  /** Living mobs in a flat arc in front of a point. Use it for melee swings. half is half the angle in radians. */
  inArc(p: THREE.Vector3, yaw: number, reach: number, half = 0.9): Foe[] { const all: Foe[] = [...this.list]; for (const c of this.crowds) all.push(...c.list); return all.filter((m) => { if (m.dead) return false; const dx = m.position.x - p.x, dz = m.position.z - p.z, d = Math.hypot(dx, dz) - m.radius; return d < reach && Math.abs(m.position.y - p.y) < 2.6 && (d < 0.5 || Math.abs(angleDelta(yaw, Math.atan2(dx, dz))) < half) }) }
  /** Damage in a ball that fades toward the edge and needs a clear line. */
  blast(at: THREE.Vector3, radius: number, damage: number, o: HitInfo & { ignore?: Mob } = {}) {
    let n = 0
    const hit = (m: Foe) => { if (m.dead || m === o.ignore) return; const d = m.center(E2).distanceTo(at) - m.radius; if (d > radius || !this.ctx.physics.sees(E2, at)) return; n++; m.hurt(damage * (1 - 0.6 * clamp(d / radius)), { from: at, knock: 7, ...o, point: undefined }) }
    for (const m of this.list) hit(m)
    for (const c of this.crowds) for (const m of c.list) hit(m)
    return n
  }
  claim(m: Mob, name: string, slots: number, seconds: number) {
    let l = this.turns.get(name)
    if (!l) this.turns.set(name, (l = []))
    for (let i = l.length - 1; i >= 0; i--) if (l[i]!.until < this.clock || l[i]!.mob.dead) l.splice(i, 1)
    const own = l.find((t) => t.mob === m)
    if (own) { own.until = this.clock + seconds; return true }
    if (l.length >= slots) return false
    l.push({ mob: m, until: this.clock + seconds })
    return true
  }
  /** Keeps mobs from standing in each other. */
  spread(m: Mob, w: THREE.Vector3) {
    for (const n of this.list) {
      if (n === m || n.dead) continue
      const dx = m.position.x - n.position.x, dz = m.position.z - n.position.z, r = (m.radius + n.radius) * 1.7, d2 = dx * dx + dz * dz
      if (d2 >= r * r || Math.abs(m.position.y - n.position.y) > 2) continue
      const d = Math.sqrt(d2) || 0.01, k = (1 - d / r) * 4.5 * (1 - (m.o.weight ?? 0) * 0.8)
      w.x += (dx / d) * k; w.z += (dz / d) * k
    }
  }
  update(dt: number) { this.clock += dt; for (let i = this.list.length - 1; i >= 0; i--) { const m = this.list[i]!; if (!this.ctx.room.think(() => m.update(dt))) { m.dispose(); const j = this.list.indexOf(m); if (j >= 0) this.list.splice(j, 1) } } }
  remove(m: Mob) { const i = this.list.indexOf(m); if (i >= 0) { this.ctx.room.took(m); this.list.splice(i, 1); m.dispose() } }
  clear() { for (const m of this.list) m.dispose(); this.list.length = 0; this.turns.clear(); for (const c of this.crowds) c.clear() }
}

// ---- Waves ------------------------------------------------------------------

export interface WavePlan { /** Kind name to how many. */ spawn: Record<string, number>; /** Shown under the wave title. */ note?: string }
export interface WaveOptions {
  /** What wave n (from 1) contains. */
  plan: (n: number) => WavePlan
  /** Creates one enemy. */
  spawn: (kind: string, n: number) => Mob
  /** Most enemies alive at once. */
  atOnce?: number | ((n: number) => number)
  /** Seconds between spawns. */
  gap?: number
  /** Seconds of rest between waves. */
  rest?: number
  title?: (n: number) => string
  onStart?: (n: number) => void
  onClear?: (n: number) => void
}
export class Waves {
  /** Current wave, 0 before the first. */
  n = 0
  /** Enemies still to come in this wave. */
  left = 0
  total = 0
  resting = false
  private queue: string[] = []; private mine = new Set<Mob>(); private t = 1.2; private on = true
  /** With others: enemies the host has asked for and that are on their way, and since when. */
  private ahead = 0; private since = 0
  private readonly id: number
  constructor(private ctx: Ctx, private o: WaveOptions) { this.id = ctx.room.waves.push(this) - 1 }
  update(dt: number) {
    if (!this.on) return
    if (this.ctx.room.together) return this.led(dt)
    this.t -= dt
    for (const m of this.mine) if (m.dead) this.mine.delete(m)
    this.left = this.queue.length + this.mine.size
    const title = this.o.title?.(this.n) ?? `Wave ${this.n}`
    if (this.n > 0 && !this.resting) {
      this.ctx.hud.wave(title, this.total ? 1 - this.left / this.total : 0)
      const cap = typeof this.o.atOnce === 'function' ? this.o.atOnce(this.n) : this.o.atOnce ?? 8
      if (this.queue.length && this.t <= 0 && this.mine.size < cap) { this.t = this.o.gap ?? 0.7; this.mine.add(this.o.spawn(this.queue.shift()!, this.n)) }
      if (this.left === 0) { this.resting = true; this.t = this.o.rest ?? 4; this.o.onClear?.(this.n) }
    } else if (this.t <= 0) this.next()
  }
  /** Only the host counts down. "Next", "one enemy" and "clear" reach every screen in one order, and everybody runs plan, spawn and the rest. */
  private led(dt: number) {
    const { room, hud } = this.ctx
    for (const m of this.mine) if (m.dead) this.mine.delete(m)
    this.left = this.queue.length + this.mine.size
    if (this.n > 0 && !this.resting) hud.wave(this.o.title?.(this.n) ?? `Wave ${this.n}`, this.total ? 1 - this.left / this.total : 0)
    this.t -= dt
    if (!room.host || (this.ahead && (this.since += dt) < 2)) return
    // What another host asked for in his last moment may never have come.
    this.ahead = this.since = 0
    if (this.n === 0 || this.resting) { if (this.t <= 0) this.ask(this.n + 1); return }
    const cap = typeof this.o.atOnce === 'function' ? this.o.atOnce(this.n) : this.o.atOnce ?? 8
    if (this.queue.length) { if (this.t <= 0 && this.mine.size < cap) { this.t = this.o.gap ?? 0.7; this.ask(this.n, 'x') } } else if (!this.mine.size) this.ask(this.n, 'clear')
  }
  private ask(n: number, kind = '') { this.ahead = 1; this.since = 0; this.ctx.room.wave(this.id, n, kind) }
  /** On every screen, in the same order. */
  told(n: number, kind: string) {
    this.ahead = 0
    if (!kind) { if (n !== this.n + 1) return; this.start(); this.ctx.room.calls_(); return }
    if (n !== this.n || this.resting) return
    if (kind === 'clear') { this.resting = true; this.t = this.o.rest ?? 4; this.o.onClear?.(this.n); return }
    const k = this.queue.shift()
    if (k !== undefined) { this.mine.add(this.o.spawn(k, this.n)); this.t = this.o.gap ?? 0.7 }
  }
  /** Starts the next wave now. */
  next() { const { room } = this.ctx; if (room.solo || room.everywhere) this.start(); else if (room.host) this.ask(this.n + 1) }
  private start() {
    this.n++; this.resting = false; this.t = 0.6
    const p = this.o.plan(this.n), rng = this.ctx.rng
    this.queue = rng.shuffle(Object.entries(p.spawn).flatMap(([k, c]) => Array<string>(Math.max(0, Math.round(c))).fill(k)))
    this.total = this.left = this.queue.length; this.mine.clear()
    this.ctx.hud.banner(this.o.title?.(this.n) ?? `Wave ${this.n}`, p.note ?? ''); this.ctx.audio.play('wave')
    this.o.onStart?.(this.n)
  }
  stop() { this.on = false }
}

// ---- Pickups ----------------------------------------------------------------

export interface PickupOptions { kind: PickupKind; at: Vec3 | THREE.Vector3; onTake: (p: Pickup) => boolean | void; /** Seconds until it comes back. Without it the pickup is used once. */ respawn?: number; /** Seconds until it disappears. */ life?: number; color?: ColorLike; radius?: number; /** Flies to the player from this far. */ magnet?: number; sound?: string; /** Size of the model. */ scale?: number }
export class Pickup {
  readonly position = new THREE.Vector3()
  readonly object: THREE.Group
  active = true
  /** Seconds until it returns. */
  wait = 0
  age = Math.random() * 6
  private lift = 0
  readonly net: number
  constructor(private ctx: Ctx, readonly o: PickupOptions) { this.since = ctx.time.now; this.net = ctx.room.number(this, 'ctx.pickups.add()'); this.object = pickupModel(o.kind); this.object.scale.setScalar(o.scale ?? 1); this.position.copy(toVec(o.at)); this.object.position.copy(this.position); ctx.scene.add(this.object); ctx.smooth(this.object) }
  update(dt: number): boolean {
    this.age += dt; const o = this.o, p = this.ctx.player
    if (this.off) return false
    if (!this.active) { this.wait -= dt; if (this.wait <= 0) { this.active = true; this.object.visible = true; this.lift = 0; this.ctx.fx.ring(this.position, { color: o.color ?? '#ffffff', radius: 1.4 }) } return true }
    this.lift = Math.min(1, this.lift + dt * 3)
    this.object.rotation.y += dt * 1.9; this.object.position.set(this.position.x, this.position.y + 0.62 + Math.sin(this.age * 2.4) * 0.08, this.position.z)
    const left = o.life === undefined ? 9 : o.life - this.life
    this.life += dt
    this.object.scale.setScalar((o.scale ?? 1) * this.lift * (left < 2 ? 0.75 + 0.25 * Math.sin(left * 14) : 1))
    if (left <= 0) return false
    if (!p || p.dead || !this.ctx.run.active) return true
    const dx = p.position.x - this.position.x, dy = p.position.y - this.position.y, dz = p.position.z - this.position.z, d = Math.hypot(dx, dz)
    if (o.magnet && d < o.magnet && Math.abs(dy) < 3) { const k = (dt * 9) / Math.max(d, 0.3); this.position.x += dx * Math.min(1, k); this.position.z += dz * Math.min(1, k); this.position.y += dy * Math.min(1, k) }
    if (d < (o.radius ?? 1.1) + p.radius && dy > -1.6 && dy < 1.9 && o.onTake(this) !== false) {
      this.ctx.audio.play(o.sound ?? (o.kind === 'coin' ? 'coin' : o.kind === 'health' ? 'heal' : 'pickup')); this.ctx.fx.pickup(this.object.position, o.color ?? '#ffcf4a')
      // In a race everybody has his own. Else what one takes is gone for all, and two in the same moment both get it.
      if (this.ctx.room.shares) this.ctx.room.takes(this)
      if (o.respawn === undefined) return false
      this.active = false; this.wait = o.respawn; this.object.visible = false; this.life = 0
    }
    return true
  }
  private life = 0; private off = false
  /** When it came, or was taken the last time. */
  private since: number
  /** For somebody who comes late and has just run through everything that happened: how old it is by now. */
  past(now: number) {
    const ago = now - this.since
    if (this.active) this.life = ago; else if ((this.wait = (this.o.respawn ?? 0) - ago) <= 0) { this.active = true; this.object.visible = true }
  }
  /** Somebody has taken it. onTake ran on his screen when he did. */
  taken(mine: boolean) {
    this.since = this.ctx.time.now
    if (!mine) this.ctx.fx.pickup(this.object.position, this.o.color ?? '#ffcf4a')
    if (this.o.respawn === undefined) this.off = true; else if (this.active) { this.active = false; this.wait = this.o.respawn; this.object.visible = false; this.life = 0 }
  }
  dispose() { this.ctx.room.forget(this.net); this.object.removeFromParent() }
}
export class Pickups {
  readonly list: Pickup[] = []
  constructor(private ctx: Ctx) {}
  /** onTake runs when the player touches it. Return false to leave it there (for example when health is full). */
  add(o: PickupOptions) { const p = new Pickup(this.ctx, o); this.list.push(p); return p }
  update(dt: number) { for (let i = this.list.length - 1; i >= 0; i--) if (!this.list[i]!.update(dt)) { this.list[i]!.dispose(); this.list.splice(i, 1) } }
  clear() { for (const p of this.list) p.dispose(); this.list.length = 0 }
}
