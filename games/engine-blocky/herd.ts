import * as THREE from 'three'
import { env, lp, nz, osc, sat } from '../engine/audio2'
import { angleDelta, clamp, lerp, TAU, toVec, type Vec3 } from '../engine/math'
import type { HitInfo, Mob } from '../engine/mobs'
import type { Player } from '../engine/players'
import type { Ctx } from '../engine/types'
import type { Reader, Writer } from '../engine/wire'
import { BEASTS, BoxBeast, quiet } from './beasts'
import { Grid, lifeWorld, lightOf, type LifeWorld } from './life'

// The minds of the animals and creatures and the land they live in. Every kind has
// its own way to attack and shows it clearly before it does. Herd keeps some of
// them around the player: animals on grass by day, others in the dark.

const V = new THREE.Vector3()

// ---- Minds -------------------------------------------------------------------

/** friend: belongs to the player. The herd neither counts nor removes it, and no sword or arrow finds it. */
type Group = 'day' | 'night' | 'cave' | 'finale' | 'friend'
interface Mind { group: Group; health: number; speed: number; turn: number; weight: number; damage: number; color: string; /** What it leaves: name, least, most. */ loot: readonly (readonly [string, number, number])[]; /** Voice: pitch, end pitch, seconds, roughness. */ voice: readonly [number, number, number, number]; think(h: Herd, m: Mob, b: BoxBeast, dt: number): void }

const graze = (h: Herd, m: Mob, b: BoxBeast, dt: number) => {
  const d = m.data, p = m.target
  b.look(p && m.distance() < 7 && b.mood < 0.5 ? p.eye : null)
  if (d.fear > 0) { d.fear -= dt; b.mood = 0; const f = d.from as THREE.Vector3; h.go(m, m.position.x * 2 - f.x, m.position.z * 2 - f.z, 2.3); return }
  if ((d.rest -= dt) > 0) { b.mood = d.eats ? 1 : 0; return }
  b.mood = 0
  if (d.rest > -0.05 || !d.goal) { const a = Math.random() * TAU, r = 3 + Math.random() * 7; d.goal ??= new THREE.Vector3(); d.goal.set(m.position.x + Math.sin(a) * r, 0, m.position.z + Math.cos(a) * r); d.left = 6 }
  d.left -= dt
  if (m.distance(d.goal) < 0.7 || d.left < 0 || !h.go(m, d.goal.x, d.goal.z, 1)) { d.rest = 1.5 + Math.random() * 5; d.eats = Math.random() < 0.6 }
}
/** Walks about slowly until it notices somebody. At night they drift toward the player. */
const prowl = (h: Herd, m: Mob, b: BoxBeast, dt: number) => { b.look(null); const d = m.data; if ((d.left = (d.left ?? 0) - dt) < 0) { d.left = 2 + Math.random() * 4; d.way = Math.random() < 0.35 ? null : m.target && MINDS[m.kind]!.group === 'night' && Math.random() < 0.7 ? Math.atan2(m.target.position.x - m.position.x, m.target.position.z - m.position.z) + Math.random() - 0.5 : Math.random() * TAU } if (d.way !== null) h.go(m, m.position.x + Math.sin(d.way) * 4, m.position.z + Math.cos(d.way) * 4, 0.45) }
/** Sees or hears the player. Remembers for a few seconds. */
const notices = (m: Mob, far: number, dt: number) => { const d = m.data; if (!m.target) return false; if (m.every('see', 0.3)) { const r = m.distance(); if (r < 4 || (r < far && m.sees())) d.mind = 5 } d.mind = (d.mind ?? 0) - dt; return d.mind > 0 && m.distance() < far * 1.5 }

const MINDS: Record<string, Mind> = {
  woolly: { group: 'day', health: 24, speed: 1.25, turn: 4, weight: 0.3, damage: 0, color: '#ece2cd', loot: [['wool', 1, 2], ['meat', 1, 1]], voice: [330, 260, 0.55, 0.25], think: graze },
  rootling: { group: 'day', health: 20, speed: 1.5, turn: 5, weight: 0.2, damage: 0, color: '#d9b184', loot: [['meat', 1, 3]], voice: [150, 105, 0.22, 0.9], think: graze },
  clucker: { group: 'day', health: 8, speed: 1.2, turn: 8, weight: 0, damage: 0, color: '#e8edf0', loot: [['feather', 1, 2], ['meat', 0, 1]], voice: [720, 980, 0.12, 0.2], think: graze },
  longear: { group: 'day', health: 8, speed: 2.4, turn: 9, weight: 0, damage: 0, color: '#e4dccb', loot: [['leather', 0, 1], ['meat', 1, 1]], voice: [1500, 1250, 0.08, 0.1], think: graze },

  trudger: { group: 'night', health: 40, speed: 1.9, turn: 4, weight: 0.35, damage: 14, color: '#6f8a3d', loot: [['bone', 0, 2], ['seeds', 1, 2]], voice: [78, 58, 0.9, 0.9], think(h, m, b, dt) {
    if (h.dawn(m, b, dt)) return
    if (!notices(m, 20, dt)) { prowl(h, m, b, dt); return }
    const p = m.target!; b.look(p.eye)
    if (b.striking) { if (b.strike > -0.6) m.face(p.position); return }
    if (m.distance() < 1.9 && h.level(m, 1.8) && h.reaches(m) && m.every('hit', 1.9)) {
      h.say(m, 0.8); b.attack(1.25, () => { V.set(m.position.x + Math.sin(m.yaw) * 1.3, m.position.y + 0.1, m.position.z + Math.cos(m.yaw) * 1.3); h.ctx.fx.dust(V, 2); h.ctx.audio.play('land', { at: V, volume: 1 }); h.hit(m, 2.5, 0.95, 7) })
    } else if (m.distance() > 1.4 || !h.reaches(m)) h.chase(m, 1)
  } },

  springer: { group: 'night', health: 26, speed: 4.1, turn: 9, weight: 0.1, damage: 11, color: '#ffb27a', loot: [['leather', 1, 2], ['stick', 0, 1]], voice: [420, 900, 0.35, 0.7], think(h, m, b, dt) {
    const d = m.data, p = m.target
    if (b.airborne) { if (d.bite && p && m.distance() < 1.2 && h.level(m, 1.7) && h.reaches(m)) { d.bite = false; h.harm(m, 1, m.position, 6) } else if (!d.bite && p) h.chase(m, 1); return }
    if (h.dawn(m, b, dt)) return
    if (!p || !notices(m, 22, dt)) { prowl(h, m, b, dt); return }
    b.look(p.eye); d.bite = false
    if (b.striking) { m.face(p.position); return }
    const r = m.distance()
    if ((d.back = (d.back ?? 0) - dt) > 0) { h.go(m, m.position.x * 2 - p.position.x + (p.position.z - m.position.z) * m.data.side, m.position.z * 2 - p.position.z - (p.position.x - m.position.x) * m.data.side, 0.8); return }
    if (r < 6.5 && r > 1.2 && m.sees() && m.every('leap', 2.6, 0.2)) {
      h.say(m, 1.3)
      b.attack(1, () => { const q = m.target; if (!q || m.dead) return; const dx = q.position.x - m.position.x, dz = q.position.z - m.position.z, l = Math.hypot(dx, dz) || 1, air = 0.62, v = clamp(l / air, 3, 10.5); d.bite = true; d.back = 1.1 + Math.random() * 0.6; d.side = Math.random() < 0.5 ? 1.5 : -1.5; m.jump(clamp(0.5 * h.ctx.physics.gravity * air + (q.position.y - m.position.y) * 1.4, 5, 11), (dx / l) * v, (dz / l) * v); h.ctx.audio.play('dash', { at: m.position, volume: 0.7 }) })
    } else h.chase(m, r > 5 ? 1 : 0.75)
  } },

  lampling: { group: 'night', health: 24, speed: 2.4, turn: 6, weight: 0.1, damage: 12, color: '#ff9b2e', loot: [['coal', 1, 2], ['torch', 0, 2]], voice: [520, 390, 0.8, 0.15], think(h, m, b, dt) {
    if (h.dawn(m, b, dt)) return
    if (!notices(m, 24, dt)) { prowl(h, m, b, dt); return }
    const p = m.target!, d = m.data, r = m.distance(); b.look(p.eye); m.face(p.position)
    if (b.striking) return
    if (r < 15 && m.every('throw', 3.1, 0.2) && m.age > 1 && m.sees()) {
      h.say(m, 1.2); h.ctx.fx.flashLight(V.copy(m.position).setY(m.position.y + 1.6), '#ff9b2e', 14, 0.5)
      b.attack(1.2, () => { const q = m.target; if (q && !m.dead) h.lob(m, q.position, { speed: 11.5, size: 0.17, color: '#ff8a2e', splash: 1.1 }) })
      return
    }
    if (m.every('turn', 2.2, 0.4)) d.side = Math.random() < 0.5 ? 1 : -1
    const dx = p.position.x - m.position.x, dz = p.position.z - m.position.z, push = r > 11 ? 1 : r < 7 ? -1.2 : 0, s = d.side ?? 1
    if (!h.go(m, m.position.x + dx * push - dz * s * 0.6, m.position.z + dz * push + dx * s * 0.6, push ? 1 : 0.5)) d.side = -s
  } },

  lurker: { group: 'cave', health: 34, speed: 3.4, turn: 8, weight: 0.4, damage: 16, color: '#54e0d4', loot: [['opal', 0, 1], ['iron', 0, 2], ['coal', 1, 2]], voice: [120, 210, 0.5, 1], think(h, m, b, dt) {
    const d = m.data, p = m.target, r = m.distance(), lit = lightOf(m.position), bright = lit.block > 0.62 || (lit.sky > 0.7 && !h.isNight)
    b.look(p && r < 8 ? p.eye : null)
    if (!d.awake) {
      b.mood = 1; b.easeRate = 9
      if (p && r < 4.6 && h.level(m, 2.6) && !bright) { d.awake = true; d.rise = 0.55; h.say(m, 1); h.ctx.fx.debris(V.copy(m.position).setY(m.position.y + 0.8), { color: '#8b8d93', count: 7, size: 0.1, speed: 2.5 }) }
      return
    }
    b.mood = 0
    if ((d.rise -= dt) > 0 || !p) { if (!p) d.awake = false; return }
    if (b.striking) { if (b.strike > -0.5) m.face(p.position); return }
    // It cannot stand the light of a torch.
    if (bright) d.shy = 1.6
    if ((d.shy = (d.shy ?? 0) - dt) > 0) { h.go(m, m.position.x * 2 - p.position.x, m.position.z * 2 - p.position.z, 1.1); if (r > 9) d.awake = false; return }
    if (r > 14) { d.awake = false; return }
    if (r < 1.75 && h.level(m, 1.5) && h.reaches(m) && m.every('hit', 1.5)) { h.say(m, 1.5); b.attack(0.85, () => { h.ctx.audio.play('impact', { at: m.position, volume: 0.9, pitch: 1.4 }); h.hit(m, 2.1, 0.8, 5) }) } else if (r > 1.3 || !h.reaches(m)) h.chase(m, 1)
  } },

  mossback: { group: 'finale', health: 420, speed: 1.9, turn: 1.9, weight: 1, damage: 20, color: '#ffb347', loot: [['gold', 4, 6], ['opal', 2, 4]], voice: [52, 38, 1.6, 0.8], think(h, m, b, dt) {
    const p = m.target, d = m.data, { fx, audio, hud } = h.ctx
    hud.boss(h.names.mossback ?? 'Old Mossback', m.health / m.maxHealth)
    if (!p) { b.look(null); return }
    // Three parts of the fight: slow and heavy, then with charges, then fast.
    const r = m.distance(), left = m.health / m.maxHealth, part = left > 0.66 ? 1 : left > 0.33 ? 2 : 3, wild = part === 1 ? 1 : part === 2 ? 0.86 : 0.7; b.look(p.eye); d.soon = (b.striking && b.strike < 0) || d.windup > 0 || d.run > 0
    if (part > (d.part ??= 1) && !b.striking) {
      // It rears up, throws back whoever stands close, and stones come down around the player.
      d.part = part; d.run = d.windup = 0; b.mood = 1; b.easeRate = 30; h.say(m, 0.75); fx.warn(V.copy(m.position).setY(m.position.y + 0.06), 5.4, 1)
      b.attack(1.8, () => {
        fx.ring(m.position, { radius: 8, color: '#ffd9a0' }); fx.dust(m.position, 10); fx.shake(0.5); audio.play('explosion', { at: m.position, volume: 0.8, pitch: 0.55 })
        const dx = p.position.x - m.position.x, dz = p.position.z - m.position.z, l = Math.hypot(dx, dz) || 1
        if (h.ctx.room.together) { for (const q of h.near(m, 6)) if (q.dead === false) h.harm(m, 0.3, m.position, 11, q) } else if (l < 6 && h.level(m, 2.6) && h.reaches(m)) p.push((dx / l) * 11, 4.5, (dz / l) * 11)
        for (let i = 0; i <= part * 2; i++) { const a = (i / (part * 2 + 1)) * TAU, q = i ? 3.2 : 0; h.lob(m, V.set(p.position.x + (dx / l) * 5 + Math.sin(a) * q, p.position.y, p.position.z + (dz / l) * 5 + Math.cos(a) * q), { speed: 11, size: 0.42, color: '#8b7f72', splash: 1.7, rock: true }) }
      })
      return
    }
    if (d.run > 0) {
      d.run -= dt; m.steer(Math.sin(d.way) * 9, Math.cos(d.way) * 9); m.yaw = d.way
      if (m.every('dust', 0.12)) { fx.dust(m.position, 3); fx.shake(0.16) }
      if (!d.met && r < 2.4 && h.level(m, 3) && h.reaches(m)) { d.met = true; h.harm(m, 1, m.position, 12) }
      h.smash(m); return
    }
    if ((d.windup = (d.windup ?? 0) - dt) > 0) { b.mood = 0; m.face(p.position); if (m.every('paw', 0.28)) { fx.dust(m.position, 2); fx.shake(0.08) } if (d.windup - dt <= 0) { d.run = 1.5; d.met = false; d.way = m.yaw } return }
    if (b.striking) { if (b.strike > -0.3) m.face(p.position); return }
    // The blow stays as slow as in the first part: rocks and charges get faster, but there is always time to walk out of the ring. What the ring shows is what it hits.
    if (r < 4.6 && m.every('slam', 2.9)) {
      const at = new THREE.Vector3(m.position.x + Math.sin(m.yaw) * 2.4, m.position.y + 0.06, m.position.z + Math.cos(m.yaw) * 2.4), time = 1.7
      b.mood = 0; b.easeRate = 30; h.say(m, 1); fx.warn(at, 3, time * 0.56)
      b.attack(time, () => { fx.ring(at, { radius: 5, color: '#e8d9b8' }); fx.dust(at, 8); fx.shake(0.55); audio.play('explosion', { at, volume: 0.7, pitch: 0.7 }); h.smash(m, true); for (const q of h.near(m, 9, p)) if (q.grounded && Math.hypot(q.position.x - at.x, q.position.z - at.z) < 3 && (h.level(m, 2.4, q) || (m.distance(q.position) < 1.2 && m.position.y > q.position.y && h.level(m, 7, q))) && (h.reaches(m, q) || h.open(at, m, q))) h.harm(m, 1.1, at, 9, q) })
    } else if ((r > 6.5 || p.position.y - m.position.y > 2.4) && r < 26 && m.every('rock', 4.2 * wild, 0.2) && m.age > 2) {
      b.mood = 1; b.easeRate = 30; h.say(m, 1.25)
      b.attack(1.5 * wild, () => { if (!m.dead) h.lob(m, p.position, { speed: 15, size: 0.5, color: '#8b7f72', splash: 2.3, rock: true }) })
    } else if (r > 5 && r < 18 && m.every('charge', part === 1 ? 11 : 7 * wild, 0.2) && m.age > 6) { d.windup = 1.1; h.say(m, 0.8); fx.warn(m.position, 2.2, 1.1) } else if (r < 4 && m.position.y - p.position.y > 2.4) {
      // In a hole right below: it stands over it, and its blows go down.
      if (r > 0.5) m.steer(((p.position.x - m.position.x) / r) * m.speed, ((p.position.z - m.position.z) / r) * m.speed)
    } else if (r > 3) { h.chase(m, 1); h.smash(m) }
  } },
}

/** Adds a mind for a creature of your own, or changes one: defineMind("trudger", { damage: 5 }). like takes over how another kind behaves. */
export function defineMind(kind: string, { like, ...mind }: Partial<Mind> & { like?: string }) { MINDS[kind] = { ...(MINDS[kind] ?? MINDS[like ?? ''] ?? { group: 'day', health: 20, speed: 1.5, turn: 5, weight: 0, damage: 0, color: '#ffffff', loot: [], voice: [300, 250, 0.3, 0.3], think: graze }), ...mind } }

// ---- The herd ----------------------------------------------------------------

export interface HerdOptions {
  world?: LifeWorld
  /** What blockSky() returned. Without it the theme decides if it is night. */
  sky?: { readonly night: boolean }
  /** How many live around the player at the same time. 0 turns a group off. Default 8, 6 and 4. */
  day?: number; night?: number; cave?: number
  /** Which kinds, by group. */
  kinds?: { day?: string[]; night?: string[]; cave?: string[] }
  /** Where loot goes: the drops of the game. */
  drops?: { pop(name: string, at: { x: number; y: number; z: number }, count?: number): void }
  /** Multiplies damage and health of everything that fights. A number, or a function that reads the time. */
  power?: number | (() => number)
  /** Called when the player has beaten one. Not called when the sun did it. */
  onBeaten?: (kind: string, mob: Mob, hit: HitInfo) => void
  /** Names the game gives, for the bar of the finale. */
  names?: Record<string, string>
}

export class Herd {
  readonly object = new THREE.Group()
  readonly names: Record<string, string>
  private readonly world: LifeWorld | null; private readonly grid: Grid | null
  private clock = 1; private turn = Math.floor(Math.random() * 12); private shared: ((...a: [string, number, number, number, number, number, number, number]) => Mob | null) | null = null; private whose = 0
  constructor(readonly ctx: Ctx, private o: HerdOptions) {
    this.world = o.world ?? lifeWorld(); this.grid = this.world && new Grid(this.world); this.names = o.names ?? {}
    // With others in the world the host says who comes, and everybody gets the same one.
    if (ctx.room.playing) this.shared = ctx.room.shared('herd', (kind: string, x: number, y: number, z: number, seed: number, yaw: number, health: number, speed: number) => this.make(kind, new THREE.Vector3(x, y, z), seed, yaw, health, speed), { brief: true })
    for (const [k, { voice: [f, to, s, rough] }] of Object.entries(MINDS)) ctx.audio.define(`beast-${k}`, s + 0.25, (sr) => { const a = osc(sr), c = osc(sr), l = lp(sr); return (t) => { const u = clamp(t / s), hz = lerp(f, to, u) * (1 + Math.sin(t * 34) * 0.05 * rough); return sat(a(hz) * 0.6 + c(hz * 2.02) * 0.3 + l(nz(), hz * 5) * rough * 0.9) * env(t, 0.02, s * 0.45) } }, 0.34)
  }
  get isNight() { return this.o.sky ? this.o.sky.night : this.ctx.sky.time === 'night' }
  private get power() { const p = this.o.power ?? 1; return typeof p === 'function' ? p() : p }
  damage(m: Mob) { return MINDS[m.kind]!.damage * this.power }
  say(m: Mob, pitch = 1) { this.ctx.audio.play(`beast-${m.kind}`, { at: m.position, pitch, vary: 0.12 }) }

  /** Puts one into the world. Everything of ctx.mobs works on it. */
  spawn(kind: string, at: Vec3 | THREE.Vector3, o: { seed?: number; yaw?: number; health?: number; speed?: number } = {}): Mob {
    const w = MINDS[kind]
    if (!w) throw new Error(`Unknown beast "${kind}". Kinds: ${Object.keys(MINDS).join(', ')}`)
    const seed = o.seed ?? 1 + Math.floor(Math.random() * 50), health = Math.round((o.health ?? w.health) * (w.damage > 0 ? this.power : 1)), speed = o.speed ?? w.speed
    // In a match it appears a moment later, on every screen. Then ctx.mobs.list has it.
    if (this.shared) { const p = toVec(at, V); return this.shared(kind, p.x, p.y, p.z, seed, o.yaw ?? Math.random() * TAU, health, speed) as Mob }
    return this.make(kind, at, seed, o.yaw, health, speed)
  }
  private make(kind: string, at: Vec3 | THREE.Vector3, seed: number, yaw: number | undefined, health: number, speed: number): Mob {
    const w = MINDS[kind]!, body = new BoxBeast({ kind, seed }), { room } = this.ctx
    const m = this.ctx.mobs.add({
      body, at, kind, yaw: yaw ?? Math.random() * TAU, health, speed, turn: w.turn, weight: w.weight, color: w.color, linger: 0.95,
      think: (me, dt) => {
        body.airborne = !me.grounded; body.rising = me.velocity.y
        this.water(me, dt); if (me.dead) return
        me.data.wx = me.data.wz = 0
        w.think(this, me, body, dt); this.brink(me); this.climb(me)
        if (body.mood < 0.5 && me.every('voice', w.group === 'day' ? 14 : 8, 0.7) && me.age > 1) this.say(me)
      },
      onHurt: (me, _n, hit) => { me.data.fear = 5; me.data.mind = 9; if (!hit.cause && !hit.silent) me.data.struck = me.age; if (hit.from) (me.data.from ??= new THREE.Vector3()).set(hit.from.x, 0, hit.from.z); if (kind === 'lurker' && !me.data.awake) { me.data.awake = true; me.data.rise = 0.4 } if (!hit.silent) this.say(me, 1.35) },
      onDeath: (me, hit) => {
        const c = me.center(new THREE.Vector3())
        if (w.group === 'finale') { this.ctx.hud.boss(null); this.ctx.fx.shake(0.6); this.ctx.time.slow(0.35, 0.9) }
        this.ctx.time.after(0.8, () => this.ctx.fx.burst({ at: c.setY(me.position.y + 0.25), count: w.group === 'finale' ? 40 : 12, color: '#e9e2d6', speed: w.group === 'finale' ? 5 : 1.8, size: 0.2, grow: 1.6, shape: 'smoke', life: 0.7, drag: 3, alpha: 0.5, radius: me.radius * 0.6 }))
        if (me.data.sun) return
        // Everybody hears of it, and whoever has beaten it has what it leaves. When the sun or lava did it, nobody has. A cause is the word of the game: it decides what that counts.
        if (room.together && me.by === null && w.group !== 'finale' && !hit.cause) return
        if (!room.together || me.by === room.me.n) for (const [name, a, z] of w.loot) { const n = a + Math.floor(Math.random() * (z - a + 1)); if (n) this.o.drops?.pop(name, c, n) }
        this.o.onBeaten?.(kind, me, hit)
      },
    })
    m.data.rest = Math.random() * 3; m.data.side = 1; m.data.seed = seed; if (w.group === 'friend') m.data.friendly = true
    return m
  }
  /** Everybody within so many metres, or only the one it hunts when nobody else is in the world. */
  near(m: Mob, r: number, p: Player | null = m.target): readonly Player[] { const { room } = this.ctx; return room.together ? room.folk.filter((q) => !q.dead && m.distance(q.position) < r) : p ? [p] : [] }
  /** For somebody who comes late: who lives now, with the same numbers as everywhere. */
  save(w: Writer) { const l = this.ctx.mobs.list.filter((m) => MINDS[m.kind] && !m.dead && !m.seat); w.u16(l.length); for (const m of l) w.u32(m.net).word(m.kind).u8(m.data.seed).f32(m.position.x).f32(m.position.y).f32(m.position.z).f32(m.yaw).f32(m.health).f32(m.maxHealth).f32(m.speed) }
  load(r: Reader) {
    for (let n = r.u16(); n > 0 && !r.bad; n--) {
      const net = r.u32(), kind = r.word(), seed = r.u8(), at = new THREE.Vector3(r.f32(), r.f32(), r.f32()), yaw = r.f32(), health = r.f32(), most = r.f32(), speed = r.f32()
      if (!r.bad && MINDS[kind]) this.ctx.room.renew(net, () => this.make(kind, at, seed, yaw, most, speed)).health = health
    }
  }

  /** Does this kind fight? Animals and friends do not. A body the herd does not know, like that of a player, counts as one that does. */
  fights(kind: string) { return (MINDS[kind]?.damage ?? 1) > 0 }
  /** How many of a group live. Animals that belong to somebody (data.own) are not among them. */
  many(group: string) { let n = 0; for (const m of this.ctx.mobs.list) if (!m.dead && !m.data.own && MINDS[m.kind]?.group === group) n++; return n }
  /** The nearest one in front of the player that no wall hides, or null. half is half the angle. Friends are left out, or ok says who counts. */
  ahead(reach = 3, half = 0.8, ok: (m: Mob) => boolean = (m) => !m.data.friendly): Mob | null {
    const p = this.ctx.player, s = this.ctx.physics; let best: Mob | null = null, near = reach
    if (p && !p.dead) for (const m of this.ctx.mobs.list) {
      const x = m.position.x - p.position.x, z = m.position.z - p.position.z, l = Math.hypot(x, z) - m.radius
      if (m.dead || l > near || Math.abs(m.position.y - p.position.y) > 2.4 || (l > 0.2 && Math.abs(angleDelta(p.yaw ?? 0, Math.atan2(x, z))) > half) || !(s.sees(p.eye, m.center(A)) || s.sees(p.eye, m.eye(A)))) continue
      if (ok(m)) { best = m; near = l }
    }
    return best
  }
  /** The player hits the nearest one in front. Returns it, or null when nobody stands there. */
  strike(damage: number, reach = 3, knock = 5): Mob | null { const m = this.ahead(reach); if (m) m.hurt(damage, { from: this.ctx.player!.position, knock }); return m }

  // ---- What minds use ----

  /** Is the player about as high as this one? */
  level(m: Mob, most: number, p: Player | null = m.target) { return !!p && Math.abs(p.position.y - m.position.y) < most }
  /** Is there a free line to the player, from eye to eye or from body to body? No blow goes through a wall. */
  reaches(m: Mob, p: Player | null = m.target): boolean { const s = this.ctx.physics; return !!p && (s.sees(m.eye(A), p.eye) || s.sees(m.center(A), B.set(p.position.x, p.position.y + p.height * 0.5, p.position.z))) }
  /** Is the player in the open for something that happens at this place on the ground? With by, that one must have a free line to the place too. */
  open(at: { x: number; y: number; z: number }, by?: Mob, p: Player | null = this.ctx.player): boolean {
    const s = this.ctx.physics
    return !!p && s.sees(A.set(at.x, at.y + 0.5, at.z), B.set(p.position.x, p.position.y + p.height * 0.5, p.position.z)) && (!by || s.sees(A, by.center(B)))
  }
  /** Hurts the player. The world remembers who did it, for the words at the end of the run. share multiplies the damage of the kind. */
  harm(m: Mob, share: number, from: { x: number; y: number; z: number }, knock: number, p: Player | null = m.target) {
    const w = this.world as { hurtBy?: string | null } | null, was = w?.hurtBy ?? null
    if (!p) return
    if (w) w.hurtBy = m.kind
    if (!p.hurt(this.damage(m) * share, { from, knock }) && w) w.hurtBy = was
  }
  /** Hurts the player when he is near, in front and not behind a wall. */
  hit(m: Mob, reach: number, half: number, knock: number) { const p = m.target; if (p && m.distance() < reach && m.offAngle(p.position) < half && this.level(m, 2.2) && this.reaches(m)) this.harm(m, 1, m.position, knock) }
  /** 1 free, 2 a step of one block, 0 no way: a wall, lava, water or a deep drop. Looks at the next two places. */
  private way(m: Mob, x: number, z: number): number {
    const w = this.world, g = this.grid
    if (!w || !g) return 1
    const tall = Math.ceil(m.height / g.cell); let y = g.y(m.position.y + 0.1), px = g.x(m.position.x), pz = g.z(m.position.z), out = 1
    for (let k = 0; k < 2; k++) {
      const l = m.radius + 0.25 + k * 0.5, cx = g.x(m.position.x + x * l), cz = g.z(m.position.z + z * l)
      if (cx === px && cz === pz) continue
      if (cx < 0 || cz < 0 || cx >= w.size[0] || cz >= w.size[2]) return 0
      if (g.solid(cx, y, cz)) {
        if (g.solid(px, y + tall, pz)) return 0
        for (let i = 1; i <= tall; i++) if (g.solid(cx, y + i, cz)) return 0
        if (this.bad(w.get(cx, y, cz), m)) return 0
        if (k === 0) out = 2
        y++
      } else {
        for (let i = 1; i < tall; i++) if (g.solid(cx, y + i, cz)) return 0
        let d = 0; while (d < 4 && !g.solid(cx, y - d - 1, cz) && !this.bad(w.get(cx, y - d, cz), m)) d++
        if (d > 3 || this.bad(w.get(cx, y - d, cz), m) || this.bad(w.get(cx, y - d - 1, cz), m)) return 0
        y -= d
      }
      px = cx; pz = cz
    }
    return out
  }
  /** Stops at the edge of lava, also when something pushes. */
  private brink(m: Mob) {
    const g = this.grid, v = m.velocity, l = Math.hypot(v.x, v.z)
    if (!g || !m.grounded || l < 0.05) return
    const x = m.position.x + (v.x / l) * 0.45, z = m.position.z + (v.z / l) * 0.45
    if (g.at(x, m.position.y + 0.1, z) === 'lava' || g.at(x, m.position.y - 0.5, z) === 'lava') v.x = v.z = 0
  }
  /** A jump that touches the wall loses its speed. This keeps it going up the step. */
  private climb(m: Mob) { const v = m.velocity, { wx, wz, bite } = m.data; if (m.grounded || bite) return; if (Math.abs(v.x) < 0.3 * Math.abs(wx)) v.x = wx; if (Math.abs(v.z) < 0.3 * Math.abs(wz)) v.z = wz }
  /** Goes to the player, or to another person, around walls and through caves when the world knows the way. */
  chase(m: Mob, speed: number, p: Player | null = m.target): boolean {
    if (!p) return false
    const nav = (this.ctx.room.together ? this.ctx.room.grid(p) : this.ctx.navGrid) as unknown as { dir(p: THREE.Vector3, out: THREE.Vector3): boolean } | null
    if (nav && m.distance(p.position) > 2 && MINDS[m.kind]!.group !== 'finale' && nav.dir(m.position, WAY)) return this.go(m, m.position.x + WAY.x * 3, m.position.z + WAY.z * 3, speed)
    return this.go(m, p.position.x, p.position.z, speed)
  }
  private bad(name: string | null, m: Mob) { return name !== null && (name === 'lava' || name === 'cactus' || name === 'fire' || (name === 'water' && !m.data.wet)) }
  /** Walks toward a point and around what is in the way. speed is a share of its own. false when there is no way. */
  go(m: Mob, x: number, z: number, speed: number): boolean {
    const dx = x - m.position.x, dz = z - m.position.z, l = Math.hypot(dx, dz) || 1, d = m.data, s = d.bend ?? 1, v = m.speed * speed, moved = Math.hypot(m.velocity.x, m.velocity.z)
    // Not moving although it wants to: try another way round for a second.
    d.held = m.grounded && moved < v * 0.2 ? (d.held ?? 0) + this.ctx.time.dt : 0
    if (d.held > 0.7) { d.held = 0; d.bend = -s; d.around = 1 }
    const from = (d.around = (d.around ?? 0) - this.ctx.time.dt) > 0 ? 2 : 0
    for (let i = from; i < 6; i++) {
      const a = [0, 0.5, 1, 1.5, -0.7, -1.4][i]! * s, c = Math.cos(a), n = Math.sin(a), ux = (dx * c - dz * n) / l, uz = (dz * c + dx * n) / l, w = this.way(m, ux, uz)
      if (!w) continue
      if (i > 0 && i < 4 && d.around <= 0) d.around = i > 1 ? 0.35 : 0
      m.steer(ux * v, uz * v); d.wx = ux * v; d.wz = uz * v
      if (w === 2 && m.grounded && moved < v * 0.75 + 0.3) m.jump(Math.sqrt(2 * this.ctx.physics.gravity * (this.grid?.cell ?? 1) * 1.3), ux * Math.max(v, 1.6), uz * Math.max(v, 1.6))
      return true
    }
    // A climber goes up two blocks where others stop.
    if (m.kind === 'springer' && m.grounded && m.every('climb', 0.8)) { m.jump(Math.sqrt(2 * this.ctx.physics.gravity * (this.grid?.cell ?? 1) * 2.5), (dx / l) * 3.2, (dz / l) * 3.2); return true }
    return false
  }
  /** Throws something in an arc at a place. A ring shows where it lands. */
  lob(m: Mob, to: THREE.Vector3, o: { speed: number; size: number; color: string; splash: number; rock?: boolean }) {
    const { fx, audio } = this.ctx, g = 14, from = new THREE.Vector3(m.position.x + Math.sin(m.yaw) * m.radius, m.position.y + m.height * 0.92, m.position.z + Math.cos(m.yaw) * m.radius), at = to.clone(), flat = Math.hypot(at.x - from.x, at.z - from.z), t = Math.max(0.35, flat / o.speed), v = new THREE.Vector3((at.x - from.x) / t, (at.y + 0.2 - from.y) / t + g * t * 0.5, (at.z - from.z) / t)
    fx.warn(at.clone().setY(at.y + 0.06), o.splash, t); audio.play('swing', { at: from, volume: 0.9, pitch: o.rock ? 0.6 : 1 })
    fx.shoot({ from, dir: v, speed: v.length(), gravity: g, radius: o.size, color: o.color, owner: m, hits: 'player', life: t + 1.5, trail: !o.rock, onEnd: (e) => {
      if (o.rock) { fx.debris(e, { color: o.color, count: 14, size: 0.3, speed: 6 }); fx.dust(e, 5); fx.shake(0.25); audio.play('explosion', { at: e, volume: 0.5, pitch: 0.9 }) } else { fx.burst({ at: e, count: 16, color: '#ffd28a', color2: o.color, speed: 4, size: 0.14, glow: 2.6, life: 0.4, gravity: 8 }); fx.flashLight(e, o.color, 24, 0.25); audio.play('impact', { at: e, volume: 0.8, pitch: 1.2 }) }
      for (const p of this.near(m, 60)) if (Math.hypot(p.position.x - e.x, p.position.z - e.z) < o.splash && Math.abs(p.position.y + 0.8 - e.y) < 2 && this.open(e, undefined, this.ctx.room.together ? p : undefined)) this.harm(m, o.rock ? 0.9 : 1, e, o.rock ? 8 : 3, p)
    } })
  }
  /** The finale walks through walls. now breaks at once, without waiting for the next blow, and also a layer of the ground when the player is in a hole below. */
  smash(m: Mob, now = false) {
    const w = this.world as (LifeWorld & { breakAt?(x: number, y: number, z: number): string | null }) | null
    const g = this.grid
    if (!w?.breakAt || !g || !(now || m.every('smash', 0.16))) return
    const y0 = g.y(m.position.y + 0.1), s = Math.sin(m.yaw), k = Math.cos(m.yaw)
    for (let i = 1; i <= Math.ceil(m.height / g.cell); i++) for (const a of [-1.1, 0, 1.1]) { const x = g.x(m.position.x + s * (m.radius + 0.7) + k * a), z = g.z(m.position.z + k * (m.radius + 0.7) - s * a); if (w.solid(x, y0 + i, z)) w.breakAt(x, y0 + i, z) }
    const down = now && m.target ? m.position.y - m.target.position.y : 0, l = m.radius + 0.1
    if (down > 2.4 || (down > 0.9 && !this.reaches(m))) for (let x = g.x(m.position.x - l); x <= g.x(m.position.x + l); x++) for (let z = g.z(m.position.z - l); z <= g.z(m.position.z + l); z++) if (w.solid(x, y0 - 1, z)) w.breakAt(x, y0 - 1, z)
  }
  /** Creatures of the night do not last in the sun. True while one is on its way out. */
  dawn(m: Mob, b: BoxBeast, dt: number): boolean {
    if (this.isNight || lightOf(m.position).sky < 0.7) { m.data.sun = false; return false }
    m.data.sun = true; b.look(null); b.calm()
    const { fx } = this.ctx
    if (m.kind === 'springer') {
      // Digs itself in.
      b.mood = 1; m.data.dig = (m.data.dig ?? 0.9 + Math.random() * 3) - dt
      if (m.data.dig < 0.9 && m.every('soil', 0.1)) fx.debris(m.position, { color: '#8a6a48', count: 3, size: 0.12, speed: 3 })
      if (m.data.dig < 0) { fx.dust(m.position, 4, '#8a6a48'); m.remove() }
      return true
    }
    if (m.every('smoke', 0.16)) fx.smoke(m.center(V), { count: 1, size: 0.3, life: 0.8, color: '#dcd3c4' })
    if (m.every('burn', 0.5, 0.2)) { fx.burst({ at: m.center(V), count: 3, color: '#ffb347', speed: 1, size: 0.1, glow: 2, life: 0.4, gravity: -3, radius: 0.4 }); m.hurt(5, { silent: true }) }
    if (!m.dead) prowl(this, m, b, dt)
    return true
  }
  /** Floats up in water, suffers in lava. The finale does not: nobody would have beaten it. */
  private water(m: Mob, dt: number) {
    if (!this.grid) return
    const n = this.grid.at(m.position.x, m.position.y + m.height * 0.45, m.position.z)
    m.data.wet = n === 'water'
    if (n === 'water') { m.velocity.y += (1.8 - m.velocity.y) * (1 - Math.exp(-7 * dt)); m.grounded = false } else if (n === 'lava' && MINDS[m.kind]?.group !== 'finale' && m.every('lava', 0.4)) { m.data.sun = true; m.hurt(12, { silent: true }) }
  }

  // ---- Keeping the land alive ----

  /** Called by the engine. */
  update(dt: number) {
    const p = this.ctx.player
    if (this.shared) { this.together(dt); return }
    if (!this.ctx.run.active || !p || !this.world || (this.clock -= dt) > 0) return
    this.clock = 1.1; quiet.on = STILL || !this.ctx.hud.settings.shake
    const far = 58, k = this.o.kinds, count = { day: 0, night: 0, cave: 0, finale: 0 }
    for (const m of [...this.ctx.mobs.list]) { const g = MINDS[m.kind]?.group; if (!g || g === 'friend' || m.data.own || m.dead) continue; if (g !== 'finale' && m.distance(p.position) > far) { m.remove(); continue } count[g]++ }
    if (count.day < (this.o.day ?? 8) && !this.isNight) this.settle(k?.day ?? ['woolly', 'rootling', 'clucker', 'longear'], 'day', p.position)
    if (this.isNight && count.night < (this.o.night ?? 6)) this.settle(k?.night ?? ['trudger', 'trudger', 'springer', 'lampling'], 'night', p.position)
    if (count.cave < (this.o.cave ?? 4)) this.settle(k?.cave ?? ['lurker'], 'cave', p.position)
  }
  /** The same with others: the host looks after one person at a time, and where people stand together there are more, but not as many for each. */
  private together(dt: number) {
    const { room, run, mobs, hud } = this.ctx
    if (!run.active || !this.world || !this.shared) return
    const last = mobs.list.find((m) => !m.dead && MINDS[m.kind]?.group === 'finale')
    if (last) hud.boss(this.names[last.kind] ?? 'Old Mossback', last.health / last.maxHealth)
    if ((this.clock -= dt) > 0) return
    quiet.on = STILL || !hud.settings.shake
    const folk = room.folk.filter((q) => !q.dead), n = Math.max(1, folk.length)
    this.clock = 1.1 / Math.min(3, n)
    if (!room.host || !folk.length) return
    const k = this.o.kinds, p = folk[this.whose++ % n]!.position, here = { day: 0, night: 0, cave: 0, finale: 0 }, all = { day: 0, night: 0, cave: 0, finale: 0 }
    for (const m of [...mobs.list]) { const g = MINDS[m.kind]?.group; if (!g || g === 'friend' || m.data.own || m.dead || m.seat) continue; if (g !== 'finale' && folk.every((q) => m.distance(q.position) > 58)) { m.remove(); continue } all[g]++; if (m.distance(p) < 44) here[g]++ }
    const beside = folk.filter((q) => q.position.distanceTo(p) < 30).length, want = (most: number, g: keyof typeof all) => here[g] < Math.round(most * (1 + 0.4 * (beside - 1))) && all[g] < Math.round(most * Math.min(2.6, 1 + 0.5 * (n - 1)))
    if (!this.isNight && want(this.o.day ?? 8, 'day')) this.settle(k?.day ?? ['woolly', 'rootling', 'clucker', 'longear'], 'day', p)
    if (this.isNight && want(this.o.night ?? 6, 'night')) this.settle(k?.night ?? ['trudger', 'trudger', 'springer', 'lampling'], 'night', p)
    if (want(this.o.cave ?? 4, 'cave')) this.settle(k?.cave ?? ['lurker'], 'cave', p)
  }
  /** Looks for one good place around the player. Not finding one is fine, the next try comes soon. */
  private settle(kinds: readonly string[], group: Group, p: THREE.Vector3) {
    const w = this.world!, q = this.grid!, kind = kinds[this.turn++ % kinds.length]!, tall = Math.ceil(BEASTS[kind]!.height / q.cell), at = new THREE.Vector3()
    for (let n = 0; n < 6; n++) {
      const a = Math.random() * TAU, r = (group === 'cave' ? 9 : 20) + Math.random() * 20, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r
      const cx = q.x(x), cz = q.z(z)
      if (cx < 1 || cz < 1 || cx >= w.size[0] - 1 || cz >= w.size[2] - 1) continue
      w.top(x, z, at)
      let y = q.y(at.y + 0.1)
      if (group === 'cave') { y = q.y(p.y) + 4; while (y > 1 && !(q.solid(cx, y - 1, cz) && !q.solid(cx, y, cz) && !q.solid(cx, y + 1, cz) && w.get(cx, y, cz) === null)) y--; if (y < 2 || Math.abs(q.floor(y) - p.y) > 9) continue }
      let free = w.get(cx, y, cz) !== 'water' && w.get(cx, y, cz) !== 'lava' && !this.bad(w.get(cx, y - 1, cz), NOBODY)
      for (let i = 0; i < tall && free; i++) if (q.solid(cx, y + i, cz)) free = false
      if (!free) continue
      w.center(cx, y, cz, at); at.y = q.floor(y)
      const l = lightOf(LIFT.copy(at).setY(at.y + 0.5))
      if (group === 'day' ? l.sky < 0.8 || !/grass/.test(w.get(cx, y - 1, cz) ?? 'grass') : group === 'night' ? l.block > 0.35 : l.sky > 0.15 || l.block > 0.35) continue
      this.spawn(kind, at); return
    }
  }
  dispose() { this.object.removeFromParent(); for (const m of [...this.ctx.mobs.list]) if (MINDS[m.kind]) { if (MINDS[m.kind]!.group === 'finale') this.ctx.hud.boss(null); m.remove() } }
}
const NOBODY = { data: {} } as Mob, LIFT = new THREE.Vector3(), WAY = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), STILL = quiet.on

/**
 * Fills the land: peaceful animals by day, creatures at night, something in the
 * caves. Start it in startRun, after the player. It ends with the run.
 */
export const blockHerd = (ctx: Ctx, o: HerdOptions = {}) => ctx.add(new Herd(ctx, o))
