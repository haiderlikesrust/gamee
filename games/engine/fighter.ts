import * as THREE from 'three'
import type { Character, JointName } from './character'
import { FIGHT_CLIPS } from './fighter-clips'
import type { Trail } from './fx'
import { clamp, damp, dampAngle, type ColorLike } from './math'
import type { Ctx } from './types'

// One side of a duel: moves, states, hit rules. Distances run along X, sizes
// scale with the body, so small and huge fighters both work.

export type Special = 'bolt' | 'rush' | 'rise'
export interface FighterOptions {
  body: Character
  name?: string
  health?: number
  /** Multiplies damage. */
  power?: number
  /** Multiplies walking and jumping. */
  speed?: number
  /** 'armed' swings the weapon in its hands. Default: armed when the body holds a melee weapon. */
  style?: 'fists' | 'armed'
  special?: Special
  /** Colour of the bar and of its special move. */
  color?: ColorLike
}
/** What a fighter wants to do this step. x is -1 to 1 in the world, buttons are true on the press. */
export interface Intent { x: number; y: number; block: boolean; light: boolean; heavy: boolean; special: boolean; grab: boolean; dash: boolean }
export const noIntent = (): Intent => ({ x: 0, y: 0, block: false, light: false, heavy: false, special: false, grab: false, dash: false })

export interface Move {
  clip: string; seconds: number; damage: number
  /** Reach from the middle of the body and the height band it covers, in body heights. */
  reach: number; band: readonly [number, number]
  /** Which guard stops it. low must be blocked crouching, high standing. */
  guard?: 'low' | 'high'
  /** Seconds the other one cannot act. */
  stun: number
  push: number
  /** Knocks down, or throws into the air with this speed. */
  down?: boolean; launch?: number
  /** Forward speed while it winds up and strikes. */
  step?: number
  air?: boolean; low?: boolean; heavy?: boolean; meter?: number; bolt?: boolean; safe?: number
  /** Moves it flows into once it touches. */
  next?: readonly string[]
  joint: JointName
}
const FISTS: Record<string, Move> = {
  light: { clip: 'f-jab', seconds: 0.3, damage: 4, reach: 0.58, band: [0.64, 0.86], stun: 0.3, push: 1.7, step: 1.2, next: ['light2', 'heavy', 'special'], joint: 'handL' },
  light2: { clip: 'f-cross', seconds: 0.44, damage: 5, reach: 0.64, band: [0.64, 0.86], stun: 0.34, push: 3.1, step: 1.8, next: ['heavy', 'special'], joint: 'handR' },
  heavy: { clip: 'f-kick', seconds: 0.62, damage: 9, reach: 0.72, band: [0.42, 0.95], stun: 0.46, push: 4.6, step: 1.4, heavy: true, next: ['special'], joint: 'footR' },
  lowLight: { clip: 'f-lowkick', seconds: 0.34, damage: 4, reach: 0.62, band: [0, 0.32], guard: 'low', stun: 0.3, push: 1.6, low: true, next: ['lowHeavy', 'heavy', 'special'], joint: 'footL' },
  lowHeavy: { clip: 'f-sweep', seconds: 0.62, damage: 7, reach: 0.68, band: [0, 0.28], guard: 'low', stun: 0.5, push: 2, down: true, low: true, heavy: true, joint: 'footL' },
  airLight: { clip: 'f-airpunch', seconds: 0.36, damage: 5, reach: 0.52, band: [0.15, 0.8], guard: 'high', stun: 0.36, push: 1.8, air: true, joint: 'handR' },
  airHeavy: { clip: 'f-airkick', seconds: 0.42, damage: 8, reach: 0.6, band: [0.05, 0.7], guard: 'high', stun: 0.44, push: 3, air: true, heavy: true, joint: 'footR' },
  grab: { clip: 'f-grab', seconds: 0.44, damage: 11, reach: 0.5, band: [0.3, 0.9], stun: 0, push: 0, step: 1.6, joint: 'handR' },
  bolt: { clip: 'f-bolt', seconds: 0.7, damage: 11, reach: 0, band: [0, 0], stun: 0.5, push: 5, bolt: true, heavy: true, meter: 0.34, joint: 'handR' },
  rush: { clip: 'f-rush', seconds: 0.62, damage: 11, reach: 0.66, band: [0.35, 0.9], stun: 0.5, push: 6, step: 9.5, down: true, heavy: true, meter: 0.34, joint: 'handR' },
  rise: { clip: 'f-rise', seconds: 0.85, damage: 14, reach: 0.52, band: [0.3, 1.25], stun: 0.5, push: 2.6, launch: 7.4, step: 2, safe: 0.2, heavy: true, meter: 0.34, joint: 'handR' },
}
const ARMED: Record<string, Move> = {
  ...FISTS,
  light: { ...FISTS.light!, clip: 'slash', seconds: 0.46, damage: 4, reach: 0.68, band: [0.4, 0.9], joint: 'handR' },
  light2: { ...FISTS.light2!, clip: 'slash2', seconds: 0.5, damage: 5, reach: 0.7, band: [0.4, 0.9] },
  heavy: { ...FISTS.heavy!, clip: 'overhead', seconds: 0.72, damage: 9, reach: 0.76, band: [0.2, 1.05], guard: 'high', joint: 'handR' },
  airHeavy: { ...FISTS.airHeavy!, clip: 'overhead', seconds: 0.46, damage: 9, reach: 0.7, band: [-0.05, 0.8], joint: 'handR' },
  rush: { ...FISTS.rush!, clip: 'thrust', seconds: 0.56, reach: 0.78 },
}

export type FighterState = 'free' | 'attack' | 'hurt' | 'guard' | 'launched' | 'down' | 'rise' | 'held' | 'done'
export interface DuelHit { by: Fighter; to: Fighter; move: string; damage: number; combo: number; blocked: boolean; counter: boolean; ko: boolean }
export interface Arena { ctx: Ctx; at: THREE.Vector3; half: number; live: boolean; hit(e: DuelHit): void; bolt(f: Fighter, m: Move): void }

const P = new THREE.Vector3(), N = new THREE.Vector3(), JUMP = 8.8, FALL = 24

export class Fighter {
  readonly body: Character
  readonly name: string; readonly color: ColorLike
  x = 0; y = 0; vx = 0; vy = 0
  /** 1 faces right, -1 left. */
  dir: number
  health: number; maxHealth: number
  /** Special meter, 0 to 1. */
  meter = 0.34
  state: FighterState = 'free'
  crouching = false; blocking = false
  /** Seconds in this state. */
  t = 0
  move: Move | null = null; moveName = ''
  /** Goes up with every move, so two in a row can be told apart. */
  count = 0
  /** Whether the current move touched: 0 not yet, 1 blocked, 2 hit. */
  touched = 0
  combo = 0
  /** Nothing hits it. */
  safe = 0
  /** Rules can make the player's own fighter stronger or faster for a while. */
  get power() { return this.power_ * (this.mine ? this.arena.ctx.run.boost('damage') : 1) }
  set power(v: number) { this.power_ = v }
  get speed() { return this.speed_ * (this.mine ? this.arena.ctx.run.boost('speed') : 1) }
  set speed(v: number) { this.speed_ = v }
  private power_ = 1; private speed_ = 1; private readonly mine: boolean
  readonly half: number; readonly H: number
  readonly moves: Record<string, Move>; readonly special: Special
  readonly position = new THREE.Vector3()
  private stun = 0; private juggle = 0; private buffer = ''; private bufferT = 0; private anim = ''; private yaw: number; private dashT = 0; private dashWait = 0; private airActed = false; private holdT = 0; private trail: Trail | null = null; private fired = false; private readonly armed: boolean
  constructor(private arena: Arena, o: FighterOptions, side: 1 | -1) {
    const b = (this.body = o.body), w = b.weapon
    this.dir = side; this.mine = side > 0; this.name = o.name ?? ''; this.color = o.color ?? (side > 0 ? arena.ctx.theme.accent : '#e8564a')
    this.health = this.maxHealth = o.health ?? 100; this.power = o.power ?? 1; this.speed = o.speed ?? 1; this.special = o.special ?? 'bolt'
    this.H = b.height; this.half = clamp(b.radius * 1.05, 0.26, 1.1)
    this.armed = o.style ? o.style === 'armed' : !!w && (w.stance === 'melee' || w.stance === 'two-hand')
    this.moves = this.armed ? ARMED : FISTS
    for (const [n, c] of Object.entries(FIGHT_CLIPS)) b.define(n, c)
    this.yaw = this.wantYaw()
    if (!b.object.parent) arena.ctx.scene.add(b.object)
    b.onStep ??= () => arena.ctx.audio.play('step', { volume: 0.45 })
    arena.ctx.smooth(b.object)
  }
  /** A quarter turn, opened a little toward the camera. The winner turns to face it. */
  private wantYaw() { return this.dir * (this.anim === 'f-win' ? 0.4 : Math.PI / 2 - 0.22) }
  get grounded() { return this.y <= 0.001 && this.vy <= 0 }
  get arenaLive() { return this.arena.live }
  center(out = new THREE.Vector3()) { return out.set(this.position.x, this.position.y + this.H * (this.crouching ? 0.38 : 0.55), this.position.z) }

  reset(x: number, dir: 1 | -1, health = this.maxHealth) {
    this.x = x; this.y = this.vx = this.vy = 0; this.dir = dir; this.health = health; this.state = 'free'; this.t = this.stun = this.juggle = this.bufferT = this.dashT = this.safe = this.combo = 0; this.move = null; this.crouching = this.blocking = false; this.anim = ''; this.body.stop(); this.yaw = this.wantYaw(); this.stopTrail(); this.place()
  }
  private go(s: FighterState) { this.state = s; this.t = 0; if (s !== 'attack') { this.move = null; this.stopTrail() } }
  private pose(name: string, o: { seconds?: number; fade?: number } = {}) { if (this.anim === name) return; this.anim = name; if (name) this.body.play(name, o); else this.body.stop() }
  private stopTrail() { this.trail?.stop(); this.trail = null }
  place() { this.position.set(this.arena.at.x + this.x, this.arena.at.y + this.y, this.arena.at.z); this.body.object.position.copy(this.position); this.body.object.rotation.y = this.yaw }

  /** Starts a move by name. Returns false when it cannot. */
  attack(name: string): boolean {
    const n = name === 'special' ? this.special : name, m = this.moves[n]
    if (!m || (m.meter && this.meter < m.meter)) return false
    if (m.meter) this.meter -= m.meter
    this.go('attack'); this.move = m; this.moveName = n; this.count++; this.touched = 0; this.fired = false; this.blocking = false
    this.crouching = !!m.low; if (!m.air) this.vx = 0; if (m.safe) this.safe = Math.max(this.safe, m.safe)
    if (m.launch) this.vy = 0
    this.anim = ''; this.pose(m.clip, { seconds: m.seconds, fade: 0.05 })
    const { audio, fx } = this.arena.ctx
    audio.play('swing', { volume: m.heavy ? 0.7 : 0.45, pitch: m.heavy ? 0.85 : 1.2 })
    if (m.heavy || this.armed) { const w = this.armed && !m.joint.startsWith('foot') ? this.body.weapon : null; this.stopTrail(); this.trail = w ? fx.trail(w.root, { to: w.tip, color: m.meter ? this.color : '#ffffff', life: 0.16, glow: m.meter ? 1.6 : 0.8 }) : fx.trail(this.body.bones[m.joint], { color: m.meter ? this.color : '#ffffff', width: this.H * (m.meter ? 0.07 : 0.045), life: 0.18, glow: m.meter ? 2 : 0.8 }) }
    return true
  }

  step(dt: number, foe: Fighter, i: Intent) {
    const { ctx, live } = this.arena
    this.open = false; this.t += dt; this.safe = Math.max(0, this.safe - dt); this.bufferT -= dt; this.dashWait -= dt
    if (this.state !== 'done' && live) {
      if (i.grab) this.keep('grab'); else if (i.special) this.keep('special'); else if (i.heavy) this.keep('heavy'); else if (i.light) this.keep('light')
      if (this.meter < 1) this.meter = Math.min(1, this.meter + dt * 0.012)
    }
    const toward = i.x * this.dir
    switch (this.state) {
      case 'free': this.neutral(dt, foe, i, toward); break
      case 'attack': this.strike(dt); break
      case 'hurt': case 'guard': {
        this.vx = damp(this.vx, 0, 7, dt)
        if (this.state === 'guard') { this.crouching = i.y < -0.4; this.pose(this.crouching ? 'f-blocklow' : 'f-block') }
        if (this.t >= this.stun) { this.go('free'); this.anim = 'x' }
        break
      }
      case 'launched': if (this.grounded && this.t > 0.06) { this.go('down'); this.vx *= 0.35; this.anim = ''; this.pose('f-down'); ctx.fx.dust(this.position, 2.4); ctx.fx.shake(0.18); ctx.audio.play('land', { volume: 1 }) } break
      case 'down': this.vx = damp(this.vx, 0, 6, dt); this.safe = 0.1; if (this.health > 0 && this.t > 0.5) { this.go('rise'); this.pose('f-getup'); if (toward < -0.3) this.vx = -this.dir * 5.5 } break
      case 'rise': this.vx = damp(this.vx, 0, 5, dt); this.safe = 0.16; if (this.t > 0.46) { this.go('free'); this.anim = 'x' } break
      case 'held': this.vx = this.vy = 0; break
      case 'done': this.vx = damp(this.vx, 0, 9, dt); break
    }
    if (this.state !== 'held') {
      const lift = this.moveName === 'rise' && this.state === 'attack'
      this.vy -= FALL * (lift && this.vy > 0 ? 0.8 : 1) * dt
      this.x += this.vx * dt; this.y += this.vy * dt
      if (this.y <= 0) { if (this.vy < -3 && this.state !== 'launched') { ctx.audio.play('land', { volume: 0.5 }); ctx.fx.dust(this.position, 0.8) } this.y = 0; this.vy = Math.max(0, this.vy) }
      const w = this.arena.half - this.half
      if (Math.abs(this.x) > w) { this.x = clamp(this.x, -w, w); this.vx = 0 }
    }
    if (this.state === 'free' && this.grounded && live) { const d = Math.sign(foe.x - this.x); if (d && d !== this.dir && Math.abs(foe.x - this.x) > 0.1) this.dir = d }
    this.yaw = dampAngle(this.yaw, this.wantYaw(), 18, dt)
    this.place()
    const b = this.body
    b.grounded = this.grounded || this.state === 'launched' || this.state === 'held'; b.rise = this.vy; b.move(this.state === 'free' ? this.vx : 0, 0); b.update(dt)
  }
  private keep(n: string) { this.buffer = n; this.bufferT = 0.16 }

  private neutral(dt: number, foe: Fighter, i: Intent, toward: number) {
    const { ctx, live } = this.arena, sp = this.speed, scale = this.H / 1.8
    if (!this.grounded) {
      this.crouching = this.blocking = false; this.pose('')
      if (live && this.bufferT > 0 && !this.airActed) { const n = this.buffer === 'light' ? 'airLight' : this.buffer === 'heavy' ? 'airHeavy' : ''; if (n) { this.bufferT = 0; this.airActed = true; this.attack(n) } }
      return
    }
    this.airActed = false
    if (this.dashT > 0) { this.dashT -= dt; this.pose(this.armed ? '' : 'f-guard'); return }
    this.crouching = live && i.y < -0.4
    // Holding back guards by itself while the other one attacks.
    this.blocking = live && (i.block || (toward < -0.3 && (foe.state === 'attack' || this.threat > 0)))
    if (live && this.bufferT > 0) {
      const n = this.crouching && this.buffer === 'light' ? 'lowLight' : this.crouching && this.buffer === 'heavy' ? 'lowHeavy' : this.buffer
      if (this.attack(n)) { this.bufferT = 0; return }
      if (this.buffer === 'special') { this.bufferT = 0; if (this.meter < 0.34) this.onEmpty?.() }
    }
    if (live && i.dash && this.dashWait <= 0) { const d = Math.abs(i.x) > 0.3 ? Math.sign(i.x) : -this.dir; this.dashT = 0.2; this.dashWait = 0.55; this.vx = d * 8.5 * sp * scale; this.safe = Math.max(this.safe, d === this.dir ? 0 : 0.14); ctx.audio.play('dash', { volume: 0.6 }); ctx.fx.dust(this.position, 1); return }
    if (live && i.y > 0.5 && !this.blocking) { this.vy = JUMP * Math.sqrt(scale); this.vx = Math.abs(i.x) > 0.3 ? Math.sign(i.x) * 4.4 * sp * scale : 0; this.pose(''); ctx.audio.play('jump', { volume: 0.7 }); return }
    const still = this.crouching || this.blocking || !live
    const want = still ? 0 : i.x * (toward > 0 ? 3.5 : 2.7) * sp * scale
    this.vx = damp(this.vx, want, 16, dt)
    if (this.crouching) this.pose(this.blocking ? 'f-blocklow' : 'f-crouch'); else if (this.blocking) this.pose('f-block')
    else if (this.armed) this.pose(''); else this.pose(Math.abs(this.vx) > 0.35 ? 'f-guard' : 'f-stance', { fade: 0.12 })
  }
  /** Set by the duel while a bolt flies at this fighter. */
  threat = 0
  onEmpty: (() => void) | null = null

  private open = false
  private strike(dt: number) {
    const m = this.move!, b = this.body, live = this.arena.live
    if (m.air) { if (this.grounded && this.t > 0.05) { this.go('free'); this.anim = 'x'; this.stun = 0; return } } else {
      const early = this.t / m.seconds < 0.62 && !(this.touched && !m.launch)
      this.vx = damp(this.vx, early ? this.dir * (m.step ?? 0) * this.speed * (this.H / 1.8) : 0, m.step && m.step > 6 ? 16 : 11, dt)
      if (m.launch && !this.fired && b.striking) { this.fired = true; this.vy = 6.4; this.arena.ctx.audio.play('dash') }
    }
    if (b.striking && live) {
      if (m.bolt) { if (!this.fired) { this.fired = true; this.arena.bolt(this, m) } } else if (!this.touched) this.open = true
    }
    // A move that touched may flow into a stronger one.
    if (this.touched && this.bufferT > 0 && m.next && this.t / m.seconds > 0.3) {
      let n = this.buffer; if (n === 'light') n = m.next.includes('light2') ? 'light2' : ''
      if (n && m.next.includes(n) && this.attack(n)) { this.bufferT = 0; return }
    }
    // A heavy blow that was guarded leaves its owner open.
    if (this.t >= m.seconds + (m.air ? 9 : this.touched === 1 && m.heavy ? 0.14 : 0)) { this.go('free'); this.anim = 'x' }
  }
  /** The move that touches the other fighter in this step. */
  reaches(foe: Fighter): Move | null {
    const m = this.move
    if (!m || !this.open || this.state !== 'attack') return null
    const gap = (foe.x - this.x) * this.dir - foe.half, reach = m.reach * this.H, lo = this.y + m.band[0] * this.H, hi = this.y + m.band[1] * this.H, top = foe.y + foe.H * (foe.state === 'launched' ? 0.5 : foe.crouching ? 0.6 : 0.97)
    if (gap > reach || gap < -this.half * 2 - foe.half || hi < foe.y || lo > top || foe.safe > 0) return null
    return this.moveName === 'grab' && (foe.y > 0.1 || (foe.state !== 'free' && foe.state !== 'attack')) ? null : m
  }
  land(foe: Fighter, m: Move, name: string) {
    this.touched = 2
    if (name === 'grab') this.toss(foe, m); else if (!foe.take(this, m, name)) this.touched = 1
  }
  private toss(foe: Fighter, m: Move) {
    const { ctx } = this.arena
    // Both reaching at the same moment cancel each other.
    if (foe.moveName === 'grab' && foe.state === 'attack') { this.vx = -this.dir * 5; foe.vx = this.dir * 5; foe.stun = this.stun = 0.25; foe.go('guard'); this.go('guard'); ctx.audio.play('clang'); return }
    foe.go('held'); foe.anim = ''; foe.pose('f-hurt', { seconds: 0.5 }); foe.crouching = false
    this.safe = 0.7; this.anim = ''; this.pose('f-toss'); this.move = { ...m, seconds: 0.72 + this.t }; foe.x = this.x + this.dir * (this.half + foe.half + 0.1); ctx.audio.play('hit', { volume: 0.6 })
    const back = this.arena.half - Math.abs(foe.x) < 1.2 && Math.sign(foe.x) === this.dir ? -1 : 1
    ctx.time.after(0.34, () => {
      if (foe.state !== 'held') return
      if (back < 0) foe.x = this.x - this.dir * (this.half + foe.half)
      foe.vx = this.dir * back * 6; foe.vy = 4.2; foe.y = 0.5; foe.go('launched'); foe.anim = ''; foe.pose('f-launch'); foe.wound(this, m.damage * this.power, 'grab', 1, false)
    })
  }

  /** Takes a blow. Returns true when it hurt, false when it was blocked. */
  take(by: Fighter, m: Move, name: string): boolean {
    const { ctx } = this.arena, able = (this.state === 'free' || this.state === 'guard') && this.y < 0.05, right = m.guard === 'low' ? this.crouching : m.guard === 'high' ? !this.crouching : true
    const away = Math.sign(this.x - by.x) || by.dir, wall = this.arena.half - this.half - Math.abs(this.x) < 0.15 && Math.sign(this.x) === away
    m.bolt ? P.copy(this.center(P)) : by.body.jointPosition(m.joint, P)
    P.z = this.arena.at.z + this.half * 0.8
    N.set(-away, 0.25, 0.4).normalize()
    if (able && this.blocking && right) {
      this.go('guard'); this.stun = m.heavy ? 0.32 : 0.22; const push = m.push * 0.8
      if (wall && !m.bolt) by.vx = -away * push * 1.2; else this.vx = away * push
      this.anim = ''; this.pose(this.crouching ? 'f-blocklow' : 'f-block')
      ctx.fx.sparks(P, '#8fd0ff', m.heavy ? 14 : 8, N); ctx.audio.play('clang', { volume: m.heavy ? 0.7 : 0.45, pitch: 0.8 }); ctx.time.hitStop(m.heavy ? 0.05 : 0.03)
      this.meter = Math.min(1, this.meter + 0.03)
      if (m.meter) this.health = Math.max(1, this.health - m.damage * by.power * 0.15)
      this.arena.hit({ by, to: this, move: name, damage: 0, combo: 0, blocked: true, counter: false, ko: false })
      return false
    }
    const counter = this.state === 'attack' && !this.touched, chained = this.state === 'hurt' || this.state === 'launched'
    by.combo = chained ? by.combo + 1 : 1
    const scale = Math.max(0.35, 0.86 ** (by.combo - 1)) * (counter ? 1.2 : 1)
    if (wall && !m.bolt) by.vx = -away * m.push * 0.9
    if (this.y > 0.05 || m.down || m.launch) {
      if (this.state !== 'launched') this.juggle = 0
      this.juggle++
      this.vy = m.launch ?? (this.y > 0.05 ? 4.4 : 3.2); this.vx = away * m.push * 0.62; this.go('launched'); this.anim = ''; this.pose('f-launch', { seconds: m.launch ? 0.5 : 0.34 }); if (this.y < 0.02) this.y = 0.02
      if (this.juggle >= 3) this.safe = 1.2
    } else {
      this.go('hurt'); this.stun = m.stun * (counter ? 1.2 : 1) * Math.max(0.6, 1 - by.combo * 0.05); this.vx = away * m.push; this.anim = ''
      this.pose((m.band[0] + m.band[1]) / 2 > 0.6 && !this.crouching ? 'f-hurt' : 'f-gut', { seconds: this.stun + 0.06, fade: 0.03 }); this.crouching = false
    }
    ctx.fx.burst({ at: P, count: m.heavy ? 16 : 9, color: '#ffffff', color2: by.color, speed: m.heavy ? 8 : 5, dir: N, spread: 0.9, size: 0.09, shape: 'star', glow: 2.4, life: 0.32, drag: 4 }); ctx.fx.sparks(P, '#ffd27a', m.heavy ? 16 : 7)
    ctx.fx.shake(m.heavy ? 0.3 : 0.12); ctx.time.hitStop(m.heavy ? 0.09 : 0.045); ctx.audio.play(m.heavy ? 'headshot' : 'hit', { pitch: m.heavy ? 0.7 : 1 }); this.body.flash('#ffffff', 0.12, 0.7)
    this.wound(by, m.damage * by.power * scale, name, by.combo, counter)
    return true
  }
  private wound(by: Fighter, damage: number, move: string, combo: number, counter: boolean) {
    const n = Math.max(1, Math.round(damage))
    this.health = Math.max(0, this.health - n); by.meter = Math.min(1, by.meter + n * 0.011); this.meter = Math.min(1, this.meter + n * 0.008)
    const ko = this.health <= 0
    if (ko && this.state !== 'launched') { this.vy = 4.6; this.y = Math.max(this.y, 0.02); this.vx = (Math.sign(this.x - by.x) || by.dir) * 4; this.go('launched'); this.anim = ''; this.pose('f-launch') }
    this.arena.hit({ by, to: this, move, damage: n, combo, blocked: false, counter, ko })
  }
  /** The round is over: celebrate. */
  cheer() { this.go('done'); this.pose('f-win', { fade: 0.2 }) }
  dispose() { this.stopTrail(); this.body.dispose() }
}
