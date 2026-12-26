import * as THREE from 'three'
import type { Mob } from '../engine/mobs'
import type { FirstPerson, Player } from '../engine/players'
import type { Ctx } from '../engine/types'
import type { Loadout } from './loadout'
import { way, type Way } from './squad'

// A mission from plain data: one stage after the other, each with a goal, groups
// of men that come when it is time for them, and a line at the top that says what
// to do. The base "fps" is played with it. trooper() is the test player for it.

export type Zone = readonly [number, number, number, number]
/** Men that belong together. The next group comes when at most `left` men stand (2) or the player has passed `pass` metres of the way. */
export interface Group { who: readonly string[]; at?: readonly (readonly [number, number])[]; rooms?: number; from?: string; left?: number; pass?: number; /** In a stage that starts late: seconds of 60. */ after?: number }
interface StageBase { kind: string; name: string; say: string; done: string; house?: string; zone?: string | Zone; /** Seconds that still pay a bonus. */ par?: number }
export interface StageData extends StageBase { men: readonly Group[]; at?: readonly [number, number] }
export interface Mission { name: string; stages: readonly StageData[]; hard?: number }
/** A stage while it is played. Everything from the data is in it too. */
export interface Stage extends StageBase {
  at: readonly [number, number]; men: Group[]; alive: Mob[]; /** Men who are still to come. */ waiting: number; total: number
  /** No more men will come. */ empty: boolean; /** Seconds since it began. */ t: number; box: Zone; /** Metres to the goal when it began. */ far: number
  /** With others: how many more men than alone, 1 is the same. */ count: number
  seconds: number; clock: number; near: boolean; arrived?: boolean; queue: { make: () => Mob; boss: boolean }[]; gap: number; lost?: number; sent?: boolean
  /** The player has been in the middle of it. From then on the marker stays with the men. */ there?: boolean
}
export interface StageKind {
  /** True when the stage is over. */ done(s: Stage, g: Operation): boolean
  /** The line at the top. */ label(s: Stage, g: Operation): string
  /** How far it is, 0 to 1. */ share(s: Stage, g: Operation): number
  /** In every update. */ step?(s: Stage, g: Operation, dt: number): void
  /** The men are the goal, so the marker goes to the last ones. */ hunt?: boolean
  /** Nobody comes before the player is there. */ late?: boolean
  /** The one man who is the goal now. */ chase?(s: Stage): Mob | false | undefined
}
export interface OperationEvents { mission(m: Mission, n: number): void; stage(s: Stage): void; hold(s: Stage): void; done(s: Stage, seconds: number): void; won(m: Mission, n: number): void; over(): void }
export interface OperationOptions {
  missions: readonly Mission[]; zones: Record<string, Zone>
  /** place.named says where the houses are. */ place: { named: Record<string, { at: readonly number[] }> }
  /** of(mission) hears about a new mission, group() turns a group into one call for each man, fallBack() sends men away. */
  enemies: { of(m: Mission): void; group(g: Group, s: Stage): (() => Mob)[]; fallBack(men: Mob[]): void; /** Whether a name in who is a boss. A stage is not over before he came. */ boss?(who: string): boolean }
  /** Kinds of stages of your own, next to take, clear, hold and reach. */ kinds?: Record<string, StageKind>
  /** Missions in a run, 1. */ rounds?: number; /** Multiplies the men, as group() does it. */ count?: number; /** Seconds of a stage that is held, 60. */ hold?: number
  /** Men at the same time, 9. */ atOnce?: number
  on: OperationEvents
}

const inside = (p: { x: number; z: number }, z: Zone, pad = 0) => p.x > z[0] - pad && p.x < z[2] + pad && p.z > z[1] - pad && p.z < z[3] + pad
const hunt: StageKind = { hunt: true, done: (s) => s.empty && !s.alive.length, label: (s) => `${s.say} · ${s.alive.length + s.waiting}`, share: (s) => 1 - (s.alive.length + s.waiting) / s.total }
/** take: everybody has to fall. clear: the same inside a house. hold: stay in the zone while they come. reach: get there. */
const STAGES: Record<string, StageKind> = {
  take: hunt, clear: hunt,
  hold: {
    late: true, chase: (s) => s.clock <= 0 && s.alive.find((m) => m.data.boss),
    done: (s) => s.clock <= 0 && !s.alive.some((m) => m.data.boss) && !s.queue.some((q) => q.boss),
    // When the time is over the position does not matter any more, only the last man does.
    label: (s) => (s.arrived && s.clock <= 0 ? `Bring down the ${String(s.alive.find((m) => m.data.boss)?.data.boss ?? 'last one').toLowerCase()}` : !s.near ? (s.arrived ? 'Get back to the position' : 'Get into position') : `${s.say} · ${Math.ceil(s.clock)} s`),
    share: (s) => 1 - Math.max(0, s.clock) / s.seconds,
    step: (s, g, dt) => { s.near = g.folk().some((p) => inside(p.position, s.box, 3)); if (!g.leads) return; if (s.near && s.arrived) s.clock -= dt; else if (s.near) { s.arrived = true; g.on.hold(s) } },
  },
  reach: { done: (s, g) => g.left() < 4.2, label: (s, g) => `${s.say} · ${Math.round(g.left())} m`, share: (s, g) => 1 - g.left() / s.far },
}

export class Operation {
  /** Number of the mission and of the stage, from 0. */ n = -1; i = -1
  stage: Stage | null = null; mission!: Mission
  /** Stages done in this run. */ taken = 0; over = false
  readonly on: OperationEvents
  private rest = 0; private won = false
  private readonly kinds: Record<string, StageKind>; private readonly at = new THREE.Vector3()
  /** With others the host leads: he says when a stage begins and when it is done, and every screen does it. Alone null. */
  private readonly tells: { mission(n: number): unknown; stage(n: number, i: number, count: number): unknown; done(n: number, i: number, t: number): unknown } | null = null
  private due = 0; private dueFor = 0; private said = ''; private had = true; private told = ''
  constructor(readonly ctx: Ctx, private readonly o: OperationOptions) {
    this.on = o.on; this.kinds = { ...STAGES, ...o.kinds }
    const { room } = ctx
    if (!room.together) return
    this.had = room.host
    this.tells = {
      mission: room.shared('op-mission', (n: number) => { if (n > this.n) this.begin(n) }),
      stage: room.shared('op-stage', (n: number, i: number, count: number) => { if (n === this.n && i > this.i) this.enter(i, count) }),
      done: room.shared('op-done', (n: number, i: number, t: number) => { if (this.stage && n === this.n && i === this.i) this.finish(this.stage, t) }),
    }
  }
  /** This browser decides how it goes on. */
  get leads() { return !this.tells || this.ctx.room.host }
  /** Everybody who stands. */
  folk(): readonly Player[] { const { room, player } = this.ctx, all = this.tells ? room.folk.filter((p) => !p.dead) : []; return all.length ? all : [player!] }
  /** With others the men are made on every screen by a function of ctx.room.shared(). It has to say here that one of a group has come. */
  joins(m: Mob) { if (!this.tells || !this.stage) return; this.stage.alive.push(m); this.due = Math.max(0, this.due - 1) }
  /** The nearest of us counts. */
  private flat(q: { x: number; z: number }) { let d = Infinity; for (const { position: p } of this.folk()) d = Math.min(d, Math.hypot(p.x - q.x, p.z - q.z)); return d }
  /** Metres from the player to the goal of the stage. */
  left() { const s = this.stage; return s ? this.flat({ x: s.at[0], z: s.at[1] }) : 0 }
  /** What was left to do, for the card at the end of a run. */
  where() { const s = this.stage, l = s ? this.kinds[s.kind]!.label(s, this) : 'Run finished'; return l.includes(' · ') ? `${l.replace(' · ', ': ')} to go` : l }
  /** Where the goal is, for the marker and the bot. The last men of a stage are the goal themselves. */
  goal(): THREE.Vector3 | null {
    const s = this.stage; if (!s) return null
    const k = this.kinds[s.kind]!, one = k.chase?.(s), h = s.house ? this.o.place.named[s.house] : null, p = this.ctx.player!.position
    if (one) return one.position
    const closest = (up: number) => s.alive.reduce((a, b) => (a.distance(p) + Math.abs(a.position.y - p.y) * up <= b.distance(p) + Math.abs(b.position.y - p.y) * up ? a : b)).position
    if (k.hunt && s.alive.length) { if (h) return closest(4); s.there ||= this.left() < 8; if (s.alive.length + s.waiting <= 3 || s.there) return closest(0) }
    return h ? this.at.set(h.at[0]!, h.at[1]!, h.at[2]!) : this.at.set(s.at[0], 0.1, s.at[1])
  }
  /** Begins mission n, 0 is the first. After the last one they start again, harder. */
  begin(n: number) {
    const { missions, enemies } = this.o, m = missions[n % missions.length]!
    this.n = n; this.i = -1; this.won = false; this.mission = m; this.stage = null; this.rest = 1.2
    enemies.of({ ...m, hard: (m.hard ?? 0) + Math.floor(n / missions.length) }); this.on.mission(m, n)
  }
  private enter(i: number, count = 1) {
    const { o, on } = this, data = this.mission.stages[(this.i = i)]
    if (!data) { this.stage = null; this.won = true; on.won(this.mission, this.n); if (this.n + 1 < (o.rounds ?? 1)) this.rest = 5; else { this.over = true; on.over() } return }
    if (!this.kinds[data.kind]) throw new Error(`Stage "${data.name}": there is no kind "${data.kind}". Kinds: ${Object.keys(this.kinds).join(', ')}`)
    const h = data.house ? o.place.named[data.house] : null, hold = o.hold ?? 60
    if (!h && !data.at) throw new Error(`Stage "${data.name}" needs at: [x, z] or a house of the place`)
    const s: Stage = (this.stage = { ...data, at: data.at ?? [h!.at[0]!, h!.at[2]!], men: [...data.men], alive: [], queue: [], waiting: 0, gap: 0, t: 0, empty: false, near: true, far: 1, total: 1, count, seconds: hold, clock: hold, box: typeof data.zone === 'object' ? data.zone : o.zones[data.zone ?? ''] ?? [-1e3, -1e3, 1e3, 1e3] })
    s.far = Math.max(1, this.left()); s.total = s.waiting = Math.max(1, Math.round(s.men.reduce((a, g) => a + g.who.length, 0) * (o.count ?? 1) * count)); this.due = 0
    on.stage(s); if (!this.tells) this.send(s, true)
  }
  private finish(s: Stage, t: number) {
    this.taken++; this.stage = null; this.rest = 1.6; this.ctx.hud.wave(s.done, 1); if (this.leads) this.o.enemies.fallBack(s.alive); this.on.done(s, t)
    // Whoever lies on the ground stands up again for the next one.
    if (this.tells) this.ctx.room.calls_()
  }
  /** Sends the next group when it is time for it. */
  private send(s: Stage, first = false) {
    const q = s.men[0], late = this.kinds[s.kind]!.late
    if (!q) { s.empty = !s.queue.length; return }
    const awake = s.alive.length + s.queue.length + this.due
    if (first ? late : !(late ? s.arrived && s.seconds - s.clock >= (q.after ?? 0) * (s.seconds / 60) && (q.after === undefined || awake <= (q.left ?? 6)) : awake <= (q.left ?? 2) || (q.pass !== undefined && this.left() < s.far - q.pass))) return
    s.men.shift(); const boss = q.who.some((w) => this.o.enemies.boss?.(w))
    const makes = this.o.enemies.group(q, s).map((make) => ({ make, boss }))
    if (first) for (const m of makes) this.come(s, m); else s.queue.push(...makes)
  }
  private come(s: Stage, q: { make: () => Mob }) { const m = q.make(); if (!this.tells) s.alive.push(m); else { this.due++; this.dueFor = 0 } }
  /** What the next host needs to know: groups sent, men of the last one who are still to come, the clock and whether we got there. */
  private follow(s: Stage, dt: number) {
    const { room } = this.ctx, st = room.state.op as number[] | undefined, mine = st && st[0] === this.n && st[1] === this.i, data = this.mission.stages[this.i]!
    if (this.leads) {
      if (!this.had && mine) { s.sent = true; const g = data.men[st[2]! - 1]; if (g && st[3]) s.queue = this.o.enemies.group(g, s).slice(-st[3]).map((make) => ({ make, boss: g.who.some((w) => this.o.enemies.boss?.(w)) })) }
      // Somebody who was asked for and never came does not hold up the others.
      if (this.due && (this.dueFor += dt) > 4) this.due = 0
      const now = [this.n, this.i, data.men.length - s.men.length, s.queue.length + this.due, Math.ceil(s.clock * 2) / 2, s.arrived ? 1 : 0], text = now.join()
      if (text !== this.told) { this.told = text; room.state.op = now }
    } else if (mine) {
      s.men = data.men.slice(st[2]); s.clock = st[4]!; s.empty = !s.men.length && !st[3]
      s.waiting = st[3]! + s.men.reduce((a, g) => a + g.who.length, 0)
      if (st[5] && !s.arrived) { s.arrived = true; this.on.hold(s) }
    }
    this.had = this.leads
  }
  update(dt: number) {
    const { ctx, tells } = this, p = ctx.player
    if (this.over || !p || (p.dead && !tells)) return
    const s = this.stage
    if (!s) {
      if ((this.rest -= dt) > 0) return
      if (!tells) { if (this.won) this.begin(this.n + 1); else this.enter(this.i + 1) } else if (this.leads) {
        // Said once. It happens here too when it comes back from the program.
        this.rest = 2.5; if (this.won) tells.mission(this.n + 1); else tells.stage(this.n, this.i + 1, 1 + 0.4 * (Math.min(4, ctx.room.seats.filter((q) => q.there || q.bot).length) - 1))
      }
      return
    }
    const k = this.kinds[s.kind]!, { enemies } = this.o
    s.t += dt; s.gap -= dt; s.alive = s.alive.filter((m) => !m.dead)
    if (tells) {
      this.follow(s, dt)
      if (!this.leads) { k.step?.(s, this, dt); ctx.hud.wave(k.label(s, this), k.share(s, this)); return }
      if (!s.sent) { s.sent = true; this.send(s, true) }
    }
    // The last ones hide where nobody finds them: they give up, so no stage lasts for ever.
    if (s.alive.length && s.alive.length < 3 && s.empty && k.hunt) { s.lost = s.alive.some((m) => this.folk().some((q) => ctx.physics.sees(q.eye, m.eye()))) ? 0 : (s.lost ?? 0) + dt * (s.alive.some((m) => this.flat(m.position) < 9) ? 5 : 1); if (s.lost > 45) { enemies.fallBack(s.alive); s.alive = [] } }
    if (s.queue.length && s.gap <= 0 && s.alive.length + this.due < (this.o.atOnce ?? 9)) { s.gap = 0.75; this.come(s, s.queue.shift()!) }
    this.send(s); s.waiting = s.queue.length + this.due + s.men.reduce((a, g) => a + g.who.length, 0)
    k.step?.(s, this, dt); ctx.hud.wave(k.label(s, this), k.share(s, this))
    if (!k.done(s, this) || (tells && this.due)) return
    if (!tells) { this.finish(s, s.t); return }
    const key = `${this.n}/${this.i}`; if (this.said !== key) { this.said = key; tells.done(this.n, this.i, Math.round(s.t * 10) / 10) }
  }
}
/** Missions from data. Make it in startRun, call begin(0) and then update(dt). */
export const operation = (ctx: Ctx, o: OperationOptions) => new Operation(ctx, o)

/**
 * Test player for a shooter: walks to the goal, shoots at whoever it sees, goes behind something when it is hurt.
 * Returns what bot(ctx) has to call before every update.
 */
export function trooper(ctx: Ctx, o: { guns: Loadout; cover: readonly { at: readonly number[] }[]; /** Where to go now. */ goal(): { x: number; y: number; z: number } | null; /** Stays where it is once it is there. */ holds?(): boolean; /** Another way of finding the way, like wideWay. */ path?: () => Pick<Way, 'aim'> & { dir(p: THREE.Vector3, out: THREE.Vector3): boolean } }) {
  if (!TESTER) return () => {}
  const b = ctx.bot, p = ctx.player as FirstPerson, { guns } = o, path = o.path?.() ?? way(ctx), home = o.path?.() ?? way(ctx), dir = p.position.clone(), eye = p.eye.clone(), DIR = { x: 0, z: 0 }, dt = 1 / 60
  let look = 0, foe: Mob | null = null, still = 0, tries = 0, x = 0, z = 0, cover: { x: number; y: number; z: number } | null = null, throwAt = 6, dodge = 1, since = 0, back = 0
  const far = (q: { x: number; z: number }) => Math.hypot(q.x - p.position.x, q.z - p.position.z)
  const go = (w: Pick<Way, 'aim'> & { dir(p: THREE.Vector3, out: THREE.Vector3): boolean }, goal: { x: number; y: number; z: number }, sprint: boolean) => { w.aim(goal, dt); if (!w.dir(p.position, dir)) dir.set(goal.x - p.position.x, 0, goal.z - p.position.z).normalize(); DIR.x = p.position.x + dir.x * 3; DIR.z = p.position.z + dir.z * 3; b.goTo(DIR); b.hold('sprint', sprint) }
  /** The closest place where the foe does not see a man who ducks. */
  const hide = (from: Mob) => { let best = null, most = 14; for (const { at } of o.cover) { const q = { x: at[0]!, y: at[1]!, z: at[2]! }, d = far(q); if (d < most && Math.abs(q.y - p.position.y) < 1.2 && !ctx.physics.sees(eye.set(q.x, q.y + 0.9, q.z), from.eye())) { most = d; best = q } } return best }
  return () => {
    if (p.dead) return
    const t = ctx.time.now, hurt = p.health / p.maxHealth
    if ((look -= dt) <= 0) {
      look = 0.16; let best = 60; foe = null
      for (const m of ctx.mobs.list) { if (m.dead) continue; const d = m.distance(p.position); if (d < best && (ctx.physics.sees(p.eye, m.eye()) || ctx.physics.sees(p.eye, m.center()))) { best = d; foe = m } }
      const moved = Math.hypot(p.position.x - x, p.position.z - z); x = p.position.x; z = p.position.z; still = moved < 0.12 ? still + 0.16 : 0; if (moved > 0.6) tries = Math.max(0, tries - 0.1)
      if (hurt > 0.85 || t - since > 9) cover = null; if (hurt < 0.6 && foe && !cover && t - since > 12) { cover = hide(foe); since = t }
    }
    const goal = o.goal(), d = foe ? foe.distance(p.position) : 0
    if (cover) { const left = far(cover); if (left > 0.5) go(home, cover, !foe || d > 9); else b.move(0, 0); b.hold('crouch', left < 1.4 && hurt < 0.7) } else {
      b.hold('crouch', false)
      if (!goal || (o.holds?.() && far(goal) < 3) || (foe && (d < 7 || (d < 34 && t % 7 < 5)))) b.move(foe ? Math.sin(t * 1.3) * 0.6 : 0, 0); else go(path, goal, !foe && hurt > 0.6)
    }
    if (foe) {
      // Like a fair player: mostly the chest, the head up close, and never quite still.
      const at = ctx.physics.sees(p.eye, foe.center()) ? foe.center() : foe.eye(); if (d < 12 || foe.data.boss) at.copy(foe.eye()).setY(foe.eye().y - 0.05); at.x += Math.sin(t * 3.1) * 0.012 * d; at.y += Math.sin(t * 2.3) * 0.008 * d
      const off = b.aimAt(at, 0.13), on = off < Math.max(0.03, 0.4 / Math.max(1, d))
      b.hold('aim', d > 9 && !p.sprinting); b.hold('sprint', false)
      if (guns.stats.auto) b.hold('fire', on && t % 0.9 < 0.55); else if (on && t % 0.3 < dt) b.press('fire')
      if (t > throwAt && d > 9 && d < 24 && guns.grenades > 0) { throwAt = t + 14; b.press('ability') }
      if (guns.ammo === 0 && guns.left === 0) b.press('next')
      if (d < 1.9 && t % 0.8 < dt) b.press('special')
    } else {
      b.hold('fire', false); b.hold('aim', false)
      b.aimAt({ x: p.eye.x + dir.x * 6, y: p.eye.y + Math.sin(t * 0.7) * 0.3, z: p.eye.z + dir.z * 6 } as THREE.Vector3, 0.1)
      if (guns.ammo < guns.stats.magazine * 0.4) b.press('reload')
    }
    // Caught on a corner: a few steps back and to the side.
    if (still > 1 && !cover && !foe && goal && far(goal) > 2) { still = 0; dodge = -dodge; back = 0.45 + 0.25 * Math.min(4, tries++); b.press('jump'); (path as { again?(): void }).again?.() }
    if ((back -= dt) > 0) { b.hold('sprint', false); b.move(dodge, -0.7) }
  }
}
