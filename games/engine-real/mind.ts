import * as THREE from 'three'
import type { Ctx } from '../engine/types'
import type { Fighter } from './squad'
import { heard } from './sounds'

// What a team knows together, and who does what: one holds the player down,
// another goes around, a third throws when somebody digs in, and those who lost
// too many fall back. They tell each other by shouting.

/** What a man was told to do. null means he fights as he likes. */
export type Order = 'flank' | 'suppress' | 'push' | 'retreat' | null
export type Shout = 'contact' | 'flank' | 'suppress' | 'grenade' | 'reload' | 'push' | 'retreat' | 'down' | 'pain' | 'heavy'

const MID = new THREE.Vector3(), HERE = new THREE.Vector3()
const LONG = new Set(['lmg', 'sniper', 'marksman'])

export class Mind {
  readonly men = new Set<Fighter>()
  /** Where the enemy was seen last, and how long ago. */ readonly last = new THREE.Vector3(); hidden = 99
  /** Seconds he has been within three metres of the same place. */ dug = 0
  /** Multiplies the pauses between orders. 2 is a slow team. */ pace = 1
  private readonly spot = new THREE.Vector3(); private t = 1; private most = 0; private flankAt = 5; private holdAt = 3; private throwAt = 7; private pushAt = 14; private clock = 0; private voice = 0; private fled = false; private at = -1
  constructor(private ctx: Ctx, readonly team: string) {}

  say(who: Fighter, what: Shout, chance = 1) {
    if (this.clock < this.voice || Math.random() > chance) return
    this.voice = this.clock + 1.1
    heard(this.ctx, who.mob, `shout-${what}`, who.mob.eye(HERE), 1, who.pitch, 0.03)
  }
  /** Every man calls it, it runs once per step. */
  tick(dt: number) {
    const now = this.ctx.time.now
    if (now === this.at) return
    this.at = now; this.clock += dt; this.hidden += dt; this.t -= dt
    if (this.t > 0) return
    this.t = 0.6
    const men = [...this.men].filter((m) => !m.dead && !m.calm)
    if (!men.length) { this.most = 0; this.fled = false; this.hidden = 99; return }
    if (this.hidden > 90) return
    this.most = Math.max(this.most, men.length)
    if (this.last.distanceTo(this.spot) > 3) { this.spot.copy(this.last); this.dug = 0 } else this.dug += 0.6
    const free = men.filter((m) => !m.order && m.state !== 'post' && !m.o.march), far = (m: Fighter) => m.mob.distance(this.last), pace = this.pace * (1 + Math.random() * 0.5)
    // Most of them are gone: the rest looks for distance, once.
    if (!this.fled && this.most >= 4 && men.length <= Math.max(1, this.most * 0.3) && free.length) { this.fled = true; for (const m of free) m.obey('retreat', 7); this.say(free[0]!, 'retreat'); return }
    if (this.throwAt < this.clock && this.dug > 2.4) {
      const m = men.find((q) => q.grenades > 0 && far(q) > 8 && far(q) < 30 && q.ready)
      if (m) { this.throwAt = this.clock + 9 * pace; m.lob(this.last); this.say(m, 'grenade'); return }
    }
    if (this.holdAt < this.clock && this.hidden < 7) {
      const m = free.filter((q) => q.state !== 'run' && far(q) > 9).sort((a, b) => Number(LONG.has(b.kind)) - Number(LONG.has(a.kind)))[0]
      if (m && men.length > 1) { this.holdAt = this.clock + 7 * pace; m.obey('suppress', 3.6); this.say(m, 'suppress', 0.7); return }
    }
    if (this.flankAt < this.clock && men.length > 2 && this.hidden < 9 && !men.some((m) => m.order === 'flank')) {
      const m = free.filter((q) => !LONG.has(q.kind) && far(q) < 45).sort((a, b) => far(a) - far(b))[0]
      if (m) { this.flankAt = this.clock + 8 * pace; m.obey('flank', 11); this.say(m, 'flank'); return }
    }
    if (this.pushAt < this.clock && this.dug > 7 && men.length > 1) {
      const m = free.sort((a, b) => far(a) - far(b))[0]
      if (m) { this.pushAt = this.clock + 11 * pace; m.obey('push', 8); this.say(m, 'push') }
    }
  }
  sees(p: THREE.Vector3, who: Fighter) { if (this.hidden > 20) this.say(who, 'contact'); this.last.copy(p); this.hidden = 0 }
  /** Middle of everybody who fights, for the question of where the side is. */
  middle() { let n = 0; MID.set(0, 0, 0); for (const m of this.men) if (!m.dead && !m.calm) { MID.add(m.mob.position); n++ } return n ? MID.divideScalar(n) : null }
}

const minds = new WeakMap<Ctx, Map<string, Mind>>()
/** The shared head of a team. Fighters join it by themselves. */
export function mindOf(ctx: Ctx, team = 'enemy'): Mind {
  let all = minds.get(ctx); if (!all) minds.set(ctx, (all = new Map()))
  let m = all.get(team); if (!m) all.set(team, (m = new Mind(ctx, team)))
  return m
}
/** A loud noise: everybody within so many metres who has not noticed anything yet is awake now. Shots of a loadout and grenades call it by themselves. */
export function alarm(ctx: Ctx, at: { x: number; z: number }, radius = 40, team?: string) {
  for (const [name, mind] of minds.get(ctx) ?? []) if (name !== team) for (const m of mind.men) if (m.calm && m.mob.distance(at) < radius) m.wake(0.15 + Math.random() * 0.7)
}
/** Tells everybody near a live grenade to run. */
export function danger(ctx: Ctx, at: THREE.Vector3, radius = 6, spare?: string) {
  for (const [name, mind] of minds.get(ctx) ?? []) if (name !== spare) { let told = false; for (const m of mind.men) if (!m.dead && m.mob.position.distanceTo(at) < radius && Math.random() < 0.75) { m.dodge(at); if (!told) { told = true; mind.say(m, 'grenade') } } }
}
/** How many of a team have the player in sight right now. 0 means he is hidden. */
export function watched(ctx: Ctx, team = 'enemy'): number {
  let n = 0
  // With others somebody else may be the one they look at, and only the host knows their thoughts: here it counts who points a gun this way.
  if (ctx.room.together) { const p = ctx.player; if (p) for (const m of mindOf(ctx, team).men) if (!m.dead && m.body.raise > 1 && m.mob.offAngle(p.position) < 0.4 && ctx.physics.sees(m.mob.eye(HERE), p.eye)) n++; return n }
  for (const m of mindOf(ctx, team).men) if (!m.dead && !m.calm && m.sight) n++; return n }
