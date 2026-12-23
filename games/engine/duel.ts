import * as THREE from 'three'
import { Brain } from './fighter-ai'
import { Fighter, noIntent, type Arena, type DuelHit, type FighterOptions, type Intent, type Move } from './fighter'
import { glowMaterial } from './materials'
import { clamp, damp, hex, lerp, toColor, toVec, type PointLike } from './math'
import { Player, type HurtOptions } from './players'
import type { Ctx } from './types'

// One-on-one fights seen from the side. The player is the left fighter. Rounds,
// bars, camera and the opponent run by themselves, the game hears about it.

export interface DuelOptions {
  left: FighterOptions
  /** The opponent, driven by the computer. */
  right: FighterOptions & { /** 0 easy to 1 very hard. */ skill?: number }
  /** Middle of the stage. The fight runs along X, the camera stands on the +Z side. */
  at?: PointLike
  /** Half the width of the stage in metres. */
  half?: number
  /** Rounds needed to win. */
  wins?: number
  /** Seconds per round. 0 has no clock. */
  time?: number
  /** Closest camera distance and field of view. */
  camera?: { distance?: number; fov?: number; height?: number }
}
interface Bolt { on: boolean; x: number; y: number; dir: number; by: Fighter; move: Move; mesh: THREE.Mesh; puff: number; life: number }
type Phase = 'intro' | 'fight' | 'over' | 'done'

const T = new THREE.Vector3(), LOOK = new THREE.Vector3()
let boltShape: THREE.SphereGeometry | null = null
const CSS = `.cg-duel{position:absolute;left:50%;top:calc(var(--e) + env(safe-area-inset-top));transform:translateX(-50%);width:min(820px,calc(100vw - 460px));display:grid;grid-template-columns:1fr auto 1fr;gap:12px;align-items:start;font-weight:700}
.cg-duel .s{background:var(--chip);border-radius:20px;padding:9px 13px 11px;display:grid;gap:6px;min-width:0}.cg-duel .n{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:16px;line-height:1.1}.cg-duel .n b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cg-duel .r .n{flex-direction:row-reverse}.cg-duel .cg-bar{width:100%;height:16px;border-radius:8px}.cg-duel .cg-bar i,.cg-duel .cg-bar u{border-radius:8px}.cg-duel .r .cg-bar i,.cg-duel .r .cg-bar u{transform-origin:right}
.cg-duel .cg-bar.m{height:6px;width:62%;border-radius:3px}.cg-duel .r .cg-bar.m{justify-self:end}.cg-duel .m.full i{background:#ffd257}
.cg-duel .w{display:flex;gap:5px}.cg-duel .w i{width:13px;height:13px;border-radius:50%;background:rgba(120,132,150,.35)}.cg-duel .w i.on{background:var(--c)}
.cg-duel .t{background:var(--chip);border-radius:18px;min-width:62px;padding:12px 10px;text-align:center;font-size:27px;line-height:1}
@media (max-width:1000px){.cg-duel{width:94vw;top:calc(var(--e) + 80px + env(safe-area-inset-top));gap:7px}.cg-duel .s{padding:7px 10px 9px;border-radius:15px}.cg-duel .n{font-size:13px}.cg-duel .cg-bar{height:12px}.cg-duel .t{font-size:19px;min-width:44px;padding:10px 6px;border-radius:14px}.cg-duel .w i{width:10px;height:10px}}
@media (max-height:480px) and (min-width:600px){.cg-duel{width:calc(100vw - 300px);top:calc(var(--e) + env(safe-area-inset-top))}}`

export class Duel extends Player implements Arena {
  readonly left: Fighter
  right: Fighter
  /** Skill of the opponent, 0 to 1. Change it any time. */
  get skill() { return this.brain.skill }
  set skill(v: number) { this.brain.skill = clamp(v) }
  /** Rounds won by each side. */
  won = 0; lost = 0
  round = 0
  /** Seconds left in this round. */
  clock = 0
  /** True while both may fight. */
  live = false
  readonly at = new THREE.Vector3(); readonly half: number
  /** Every blow that lands or is blocked. */
  onHit: ((e: DuelHit) => void) | null = null
  /** After each round. won tells whether the player took it. */
  onRound: ((won: boolean, round: number) => void) | null = null
  /** After the last round. Call next() here for another opponent. Default: the run ends. */
  onMatch: ((won: boolean) => void) | null = null
  private wins: number; private limit: number; private phase: Phase = 'intro'; private phaseT = 0; private said = 0
  private brain: Brain; private helper: Brain | null = null; private helpT = 0; private ease = 0
  private li = noIntent(); private ri = noIntent(); private was = 0
  private bolts: Bolt[] = []
  private dist: number; private fov: number; private high: number; private camX = 0; private camD = 0; private camY = 0; private zoom = 0
  private ui: HTMLElement; private parts: Record<string, HTMLElement>; private cache = new Map<string, unknown>()

  constructor(override readonly ctx: Ctx, o: DuelOptions) {
    super(ctx, { radius: o.left.body.radius, height: o.left.body.height, health: o.left.health ?? 100 }, 0.4, 1.8)
    if (o.at) toVec(o.at, this.at)
    this.half = o.half ?? 6.5; this.wins = o.wins ?? 2; this.limit = o.time ?? 60; this.showHealth = false
    // Facing -Z, so right on the stick is +X on the stage.
    this.yaw = Math.PI
    this.dist = o.camera?.distance ?? 4.6; this.fov = o.camera?.fov ?? 38; this.high = o.camera?.height ?? 1.25
    this.left = new Fighter(this, { color: ctx.theme.accent, name: 'You', ...o.left }, 1); this.right = new Fighter(this, { name: 'Rival', ...o.right }, -1)
    this.brain = new Brain(o.right.skill ?? 0.5)
    this.left.onEmpty = () => { ctx.audio.play('deny', { volume: 0.5 }) }
    const { input } = ctx
    input.bind('attack', { touch: 'Hit', big: true }).bind('heavy', { touch: 'Kick' }).bind('special', { keys: ['KeyG', 'KeyU'], touch: 'Special' }).bind('throw', { keys: ['KeyH', 'KeyF'], pad: [4], touch: 'Throw' }).bind('block', { keys: ['KeyL', 'ShiftLeft', 'ShiftRight'], touch: 'Block' })
    this.ui = document.createElement('div'); this.ui.className = 'cg-duel'
    const side = (c: string) => `<div class="s ${c}"><div class="n"><b></b><div class="w"></div></div><div class="cg-bar h"><u></u><i></i></div><div class="cg-bar m"><i></i></div></div>`
    this.ui.innerHTML = `<style>${CSS}</style>${side('l')}<div class="t num"></div>${side('r')}`
    ;(ctx.hud.root.querySelector('.cg-hud') ?? ctx.hud.root).appendChild(this.ui)
    const q = (s: string) => this.ui.querySelector(s) as HTMLElement
    this.parts = { l: q('.l'), r: q('.r'), t: q('.t') }
    this.parts.t!.hidden = !this.limit
    this.nextRound()
    this.camX = this.at.x; this.camD = this.dist * 1.35
    this.sync(); this.draw()
  }

  // ---- For games --------------------------------------------------------------

  /** Brings in a new opponent and starts a fresh match. */
  next(o: DuelOptions['right'], heal = 1) {
    this.right.dispose(); this.right = new Fighter(this, { name: 'Rival', ...o }, -1)
    if (o.skill !== undefined) this.brain = new Brain(o.skill)
    this.won = this.lost = this.round = 0; this.ease = 0; this.dead = false; this.enabled = true
    this.carry = heal >= 1 ? null : clamp(this.left.health + this.left.maxHealth * heal, 1, this.left.maxHealth)
    this.nextRound()
  }
  private carry: number | null = null
  /** Lets the computer play the left fighter for this update. For bots. */
  play(skill = 0.6) { this.helper ??= new Brain(skill); this.helper.skill = skill; this.helpT = 2 }
  /** Damage from outside the fight, for example a trap on the stage. */
  override hurt(amount: number, o: HurtOptions = {}) { if (!this.live || !(amount > 0) || this.onHurt?.(amount, o) === false) return false; this.left.health = this.health = Math.max(0, this.left.health - amount); this.left.body.flash(); if (this.left.health <= 0) this.finish(false); return true }
  override heal(amount: number) { this.left.health = this.health = Math.min(this.left.maxHealth, this.left.health + amount) }
  override die() { if (this.live) this.finish(false) }

  // ---- Rounds -----------------------------------------------------------------

  private nextRound() {
    this.round++; this.phase = 'intro'; this.phaseT = 0; this.said = 0; this.live = false; this.clock = this.limit
    this.left.reset(-1.7, 1, this.carry ?? this.left.maxHealth); this.right.reset(1.7, -1); this.carry = null
    for (const b of this.bolts) this.drop(b)
  }
  private finish(won: boolean, words = 'KO') {
    if (this.phase !== 'fight') return
    this.phase = 'over'; this.phaseT = 0; this.live = false; this.said = 0
    if (won) this.won++; else this.lost++
    // A lost round makes the next one a little kinder.
    this.ease = clamp(this.ease + (won ? -0.06 : 0.1), 0, 0.25)
    this.zoom = 1; this.ctx.time.slow(0.28, 1.1); this.ctx.audio.play('kill'); this.ctx.hud.banner(words, '', 1.4)
  }
  private phases(dt: number) {
    const { hud, audio, run } = this.ctx
    this.phaseT += dt
    if (this.phase === 'intro') {
      const last = this.won === this.wins - 1 && this.lost === this.wins - 1
      if (this.said === 0) { this.said = 1; hud.banner(last ? 'Final round' : `Round ${this.round}`, this.round === 1 ? `${this.left.name} against ${this.right.name}` : '', 1.1) }
      if (this.said === 1 && this.phaseT > 1.15) { this.said = 2; hud.banner('Fight', '', 0.7); audio.play('wave') }
      if (this.phaseT > 1.4) { this.phase = 'fight'; this.live = true }
    } else if (this.phase === 'fight') {
      if (this.limit) { const c = Math.ceil(this.clock); this.clock = Math.max(0, this.clock - dt); if (Math.ceil(this.clock) !== c && this.clock < 9) audio.play('click', { volume: 0.6 }); if (this.clock <= 0) this.finish(this.left.health / this.left.maxHealth >= this.right.health / this.right.maxHealth, 'Time') }
    } else if (this.phase === 'over') {
      const won = this.said === 0 ? this.won > this.was : false
      if (this.said === 0 && this.phaseT > 0.9) { this.said = 1; (won ? this.left : this.right).cheer(); if (won && this.left.health >= this.left.maxHealth) hud.banner('Perfect', '', 1.2); this.onRound?.(won, this.round); this.was = this.won }
      if (this.phaseT > 2.6) {
        if (this.won >= this.wins) this.match(true)
        else if (this.lost >= this.wins) { if (run.useLife()) { this.lost--; hud.toast(run.lives ? `Extra life used, ${run.lives} left` : 'Last extra life used', { tone: 'good' }); this.onRevive?.(); this.nextRound() } else this.match(false) } else this.nextRound()
      }
    }
  }
  private match(won: boolean) {
    this.phase = 'done'; this.was = 0
    if (!won) { this.dead = true; this.enabled = false }
    if (this.onMatch) this.onMatch(won); else if (!won && this.onDeath) this.onDeath(); else this.ctx.run.end({ title: won ? 'You win' : 'Defeated' })
  }
  /** Arena: a blow landed or was blocked. */
  hit(e: DuelHit) {
    this.onHit?.(e)
    const { hud } = this.ctx, mine = e.by === this.left
    if (!e.blocked) {
      this.ctx.fx.number(T.copy(e.to.position).setY(e.to.position.y + e.to.H * 1.02), e.damage, { big: e.damage > 8, color: mine ? '#ffffff' : '#ffb3a8' })
      if (e.counter && e.damage > 5) hud.toast(mine ? 'Counter' : 'Countered', { tone: mine ? 'good' : 'bad', seconds: 0.9 })
      if (mine) hud.combo(e.combo, 1)
      if (!mine) { this.onHurt?.(e.damage, { from: this.right.position }); this.ctx.fx.tint('#e23b2e', 0.22, 0.3) }
    }
    if (e.ko) this.finish(mine)
  }

  // ---- Bolts ------------------------------------------------------------------

  bolt(f: Fighter, move: Move) {
    let b = this.bolts.find((q) => !q.on)
    if (!b) { boltShape ??= new THREE.SphereGeometry(1, 20, 14); b = { on: false, x: 0, y: 0, dir: 1, by: f, move, mesh: new THREE.Mesh(boltShape, glowMaterial('#ffffff', 1)), puff: 0, life: 0 }; this.bolts.push(b); this.ctx.scene.add(b.mesh); this.ctx.smooth(b.mesh) }
    const r = f.H * 0.12
    b.on = true; b.by = f; b.move = move; b.dir = f.dir; b.x = f.x + f.dir * f.H * 0.55; b.y = f.H * 0.6; b.life = 2.4; b.puff = 0
    b.mesh.visible = true; b.mesh.scale.set(r * 1.25, r, r); (b.mesh.material as THREE.MeshBasicMaterial).color.copy(toColor(f.color)).lerp(new THREE.Color('#ffffff'), 0.35).multiplyScalar(3)
    b.mesh.position.set(this.at.x + b.x, this.at.y + b.y, this.at.z)
    this.ctx.audio.play('laser', { volume: 0.7, pitch: 0.7 }); this.ctx.fx.flashLight(b.mesh.position, f.color, 14, 0.2)
  }
  private drop(b: Bolt) { b.on = false; b.mesh.visible = false }
  private flyBolts(dt: number) {
    const { fx, audio } = this.ctx
    this.left.threat = Math.max(0, this.left.threat - dt); this.right.threat = Math.max(0, this.right.threat - dt)
    for (const b of this.bolts) {
      if (!b.on) continue
      b.x += b.dir * 8.6 * dt; b.life -= dt; b.mesh.position.set(this.at.x + b.x, this.at.y + b.y, this.at.z)
      if ((b.puff -= dt) <= 0) { b.puff = 0.025; fx.burst({ at: b.mesh.position, count: 1, color: '#ffffff', color2: b.by.color, speed: 0.5, size: b.by.H * 0.11, grow: 0.1, glow: 1.8, life: 0.28 }) }
      const foe = b.by === this.left ? this.right : this.left, r = b.by.H * 0.12
      foe.threat = Math.abs(foe.x - b.x) < 2.6 ? 0.1 : foe.threat
      if (Math.abs(foe.x - b.x) < foe.half + r && foe.y < b.y + r && foe.y + foe.H * (foe.crouching ? 0.6 : 1) > b.y - r && foe.safe <= 0 && foe.state !== 'down' && foe.state !== 'held') { foe.take(b.by, b.move, 'bolt'); fx.ring(b.mesh.position, { color: b.by.color, radius: b.by.H * 0.42, life: 0.26, normal: FRONT }); audio.play('impact'); this.drop(b); continue }
      const other = this.bolts.find((q) => q.on && q !== b && q.by !== b.by && Math.abs(q.x - b.x) < 0.5)
      if (other) { fx.explosion(b.mesh.position, { size: 0.5, shake: 0.2 }); this.drop(b); this.drop(other); continue }
      if (Math.abs(b.x) > this.half + 1 || b.life <= 0) { fx.sparks(b.mesh.position, b.by.color, 8); this.drop(b) }
    }
  }
  private boltGap(f: Fighter) { let d = Infinity; for (const b of this.bolts) if (b.on && b.by !== f && Math.sign(f.x - b.x) === b.dir) d = Math.min(d, Math.abs(f.x - b.x)); return d }

  // ---- Every step -------------------------------------------------------------

  private read(i: Intent) {
    const { input } = this.ctx, m = input.move
    i.x = Math.abs(m.x) > 0.25 ? m.x : 0
    i.y = m.y > 0.55 || input.pressed('jump') ? 1 : m.y < -0.5 || (input.device === 'keys' && input.down('crouch')) ? -1 : 0
    i.block = input.down('block'); i.light = input.pressed('attack'); i.heavy = input.pressed('heavy'); i.special = input.pressed('special'); i.grab = input.pressed('throw'); i.dash = input.pressed('dodge')
  }
  protected step(dt: number) {
    const a = this.left, b = this.right
    this.phases(dt)
    if (this.helpT > 0 && this.helper) { this.helpT--; this.helper.think(dt, a, b, this.li, this.boltGap(a)) } else if (this.enabled) this.read(this.li)
    this.brain.think(dt, b, a, this.ri, this.boltGap(b), this.ease)
    a.step(dt, b, this.li); b.step(dt, a, this.ri)
    this.strikes(a, b); this.flyBolts(dt); this.apart(a, b)
    if (a.combo > 1 && b.state !== 'hurt' && b.state !== 'launched') { a.combo = 0; this.ctx.hud.combo(1) }
    this.sync(); this.draw()
  }
  /** Both may land in the same step: the stronger move wins, equal ones both hurt. */
  private strikes(a: Fighter, b: Fighter) {
    let m = a.reaches(b), n = b.reaches(a); const mine = a.moveName, theirs = b.moveName
    if (m && n && mine !== theirs) { if (theirs === 'grab' || (mine !== 'grab' && m.damage >= n.damage)) n = null; else m = null }
    if (m) a.land(b, m, mine)
    if (n && (mine !== 'grab' || !m)) b.land(a, n, theirs)
  }
  /** Two bodies never share the same space. */
  private apart(a: Fighter, b: Fighter) {
    const flat = (f: Fighter) => f.state === 'down' || f.state === 'launched' || f.state === 'held'
    if (flat(a) || flat(b)) return
    const need = a.half + b.half, d = b.x - a.x, over = need - Math.abs(d)
    if (over <= 0 || a.y > b.y + b.H * 0.7 || b.y > a.y + a.H * 0.7) return
    const s = Math.sign(d) || a.dir, w = this.half
    a.x = clamp(a.x - (s * over) / 2, -w + a.half, w - a.half); b.x = clamp(b.x + (s * over) / 2, -w + b.half, w - b.half)
    const rest = need - Math.abs(b.x - a.x)
    if (rest > 0) { if (Math.abs(b.x) >= w - b.half - 0.001) a.x -= s * rest; else b.x += s * rest }
    a.place(); b.place()
  }
  private sync() { const a = this.left; this.position.copy(a.position); this.velocity.set(a.vx, a.vy, 0); this.health = a.health; this.maxHealth = a.maxHealth; this.grounded = a.grounded; this.eye.copy(a.position).setY(a.position.y + a.H * 0.88); this.forward.set(a.dir, 0, 0) }
  private once(k: string, v: unknown, fn: () => void) { if (this.cache.get(k) !== v) { this.cache.set(k, v); fn() } }
  private draw() {
    if (this.limit) this.once('t', Math.ceil(this.clock), () => { this.parts.t!.textContent = String(Math.ceil(this.clock)) })
    for (const [k, f, n] of [['l', this.left, this.won], ['r', this.right, this.lost]] as const) {
      const el = this.parts[k]!
      this.once(`${k}n`, f, () => { el.querySelector('b')!.textContent = f.name; el.style.setProperty('--c', hex(f.color)) })
      this.once(`${k}w`, n, () => { el.querySelector('.w')!.innerHTML = Array.from({ length: this.wins }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('') })
      const h = f.health / f.maxHealth
      this.once(`${k}h`, Math.round(h * 200), () => { const bar = el.querySelector('.h') as HTMLElement; bar.style.setProperty('--k', String(h)); bar.style.setProperty('--c', h < 0.28 ? '#e8564a' : hex(f.color)) })
      this.once(`${k}m`, Math.round(f.meter * 60), () => { const bar = el.querySelector('.m') as HTMLElement; bar.style.setProperty('--k', String(f.meter)); bar.classList.toggle('full', f.meter >= 0.34) })
    }
  }

  frame(dt: number, _alpha: number) {
    const cam = this.ctx.camera, a = this.left, b = this.right, t = Math.tan((this.fov * Math.PI) / 360), gap = Math.abs(a.x - b.x)
    this.zoom = damp(this.zoom, this.phase === 'over' && this.phaseT < 0.8 ? 1 : 0, 3, dt)
    // Wide enough for both and their longest kick, never closer than the option.
    const wide = (gap + a.H * 1.9) / 2 / (t * cam.aspect), d = Math.max(this.dist * (cam.aspect < 1 ? 1.25 : 1), wide) * lerp(1, 0.78, this.zoom), up = Math.max(a.y, b.y)
    this.camD = damp(this.camD, d, 4.5, dt); this.camY = damp(this.camY, up * 0.35, 6, dt)
    const span = Math.max(0, this.half + 1.2 - this.camD * t * cam.aspect), mid = clamp((a.x + b.x) / 2, -span, span)
    this.camX = damp(this.camX, this.at.x + mid, 6, dt)
    const y = this.at.y + this.high * (Math.max(a.H, b.H) / 1.8)
    cam.position.set(this.camX, y + 0.2 + this.camD * 0.045 + this.camY, this.at.z + this.camD)
    // The fighters stand in the lower part so the bars stay clear.
    cam.up.set(0, 1, 0); cam.lookAt(LOOK.set(this.camX, y * 0.86 + this.camD * t * (cam.aspect < 1 ? 0.12 : 0.09) + this.camY, this.at.z))
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix() }
  }
  override dispose() {
    super.dispose(); this.left.dispose(); this.right.dispose(); this.ui.remove()
    for (const b of this.bolts) { b.mesh.removeFromParent(); (b.mesh.material as THREE.Material).dispose() }
  }
}
const FRONT = new THREE.Vector3(0, 0, 1)
