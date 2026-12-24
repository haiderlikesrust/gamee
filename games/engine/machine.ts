import * as THREE from 'three'
import { clamp, type ColorLike } from './math'
import { clayMaterial, surface, type ClayMaterial } from './materials'
import { Mob, type HitInfo } from './mobs'
import type { Hit, Layer } from './physics'
import { Player, type FirstPersonOptions, type HurtOptions, type Vehicle } from './players'
import type { Ctx } from './types'
import { disposeTree } from './world'

// What planes, spaceships, tanks and boats share: a model that is not a
// character, guns, damage for the ones a computer drives, wrecks and teams.

export type BaseOptions = Pick<FirstPersonOptions, 'at' | 'yaw' | 'radius' | 'height' | 'health' | 'grace' | 'regen'>

/** Any model works. The named parts are optional and also found by object name. */
export interface MachineModel {
  object: THREE.Object3D
  /** Turns left and right on the hull. */
  turret?: THREE.Object3D | null
  /** Tips up and down. Usually a child of the turret. */
  barrel?: THREE.Object3D | null
  /** Where shots leave. Several take turns. */
  tip?: THREE.Object3D | null
  tips?: THREE.Object3D[]
  seat?: THREE.Object3D | null
  exhausts?: THREE.Object3D[]
  update?(dt: number, state: MachineState): void
  /** Recoil and hit feedback, when the model has its own. */
  fire?(strength?: number): unknown
  flash?(...a: unknown[]): unknown
  material?: THREE.Material
  dispose?(): void
}
/** Handed to model.update every step. */
/** Anything that can be hunted: a player, a machine or a mob. */
export interface Prey { position: THREE.Vector3; velocity?: THREE.Vector3; radius?: number; dead?: boolean; health?: number; maxHealth?: number; center?(out?: THREE.Vector3): THREE.Vector3 }
export interface MachineState { speed: number; /** -1 to 1, positive is left. */ steer: number; throttle: number; boosting: boolean; turret: number; pitch: number; grounded: boolean }
export type ModelLike = MachineModel | THREE.Object3D

export interface MachineOptions extends BaseOptions {
  model: ModelLike
  /** false for computer drivers: no camera, no input. */
  player?: boolean
  /** Whom its shots hurt. Default: 'friend' for the player, 'foe' for computers. */
  team?: 'friend' | 'foe'
  /** Loop that follows the speed, or false. */
  sound?: string | false
}

export interface GunOptions {
  /** Seconds between shots. */
  every?: number
  damage?: number
  /** Metres per second, on top of the machine's own speed. */
  speed?: number
  /** Radius of the explosion. 0 is a bullet. */
  blast?: number
  gravity?: number
  /** Size of the shot. */
  size?: number
  color?: ColorLike
  /** Radians of random scatter. */
  spread?: number
  life?: number
  sound?: string | false
  /** Guns with different names have their own clocks. */
  name?: string
  onHit?: (hit: Hit) => void
}

type Hurtable = { hurt(amount: number, o?: Omit<HitInfo, 'by'> & HurtOptions & { by?: unknown }): boolean }
const isHurtable = (o: unknown): o is Hurtable => typeof (o as Hurtable | null)?.hurt === 'function'

/** Point to aim at so a shot meets something that moves. */
export function leadPoint(from: THREE.Vector3, at: THREE.Vector3, vel: THREE.Vector3 | null | undefined, speed: number, out = new THREE.Vector3()) {
  out.copy(at)
  if (vel) for (let i = 0; i < 3; i++) out.copy(at).addScaledVector(vel, Math.min(2.5, from.distanceTo(out) / speed))
  return out
}

/** Removes the old controller and makes a new one, which the camera follows and the input controls. */
export function takeControl<T extends Player>(ctx: Ctx, make: () => T): T {
  const old = ctx.player
  if (old) { ctx.player = null; const i = ctx.vehicles.indexOf(old as Vehicle); if (i >= 0) ctx.vehicles.splice(i, 1); old.dispose() }
  const p = (ctx.player = make())
  ctx.input.capture(p.capture && !ctx.bot.active)
  return p
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), BOX = new THREE.Box3(), CENTER = new THREE.Vector3()

export abstract class Machine extends Player {
  readonly model: MachineModel
  /** true while a person is at the controls. */
  driven: boolean
  readonly team: 'friend' | 'foe'
  /** Half width, height and half length of the model. */
  readonly size = new THREE.Vector3()
  onBump: ((strength: number, other: Player | null) => void) | null = null
  /** Computer machines are removed this many seconds after they are destroyed. */
  linger = 3
  protected gone = 0
  /** Lowest part of the model above its own origin. Below zero for boats drawn at the water line. */
  protected bottom = 0
  /** Middle of the body above `position`. */
  protected middle = 1
  protected skin: THREE.MeshStandardMaterial | null = null
  protected tips: THREE.Object3D[] = []
  private shotNo = 0; private clocks = new Map<string, number>(); private age = 0; private flashT = 0; private byMe = false
  protected hum: ReturnType<Ctx['audio']['loop']> | null = null
  protected shotSpeed = 120; protected shotDrop = 0

  constructor(ctx: Ctx, o: MachineOptions, radius: number, height: number, sound: string) {
    super(ctx, o, radius, height)
    this.driven = o.player ?? true
    this.team = o.team ?? (this.driven ? 'friend' : 'foe')
    this.showHealth = this.driven && this.maxHealth > 1
    const m = o.model, model: MachineModel = m instanceof THREE.Object3D ? { object: m } : m, root = model.object
    const part = (n: string) => root.getObjectByName(n) ?? null
    this.model = model
    model.turret ??= part('turret'); model.barrel ??= part('barrel'); model.tip ??= part('tip'); model.seat ??= part('seat')
    this.tips = model.tips ?? (model.tip ? [model.tip] : [])
    // Shared materials cannot flash, so every machine gets its own copy of the plain one.
    const plain = surface('plain'), own = model.material as ClayMaterial | undefined
    if (own?.flash) this.skin = own
    root.traverse((c) => { const q = c as THREE.Mesh; if (q.isMesh && q.material === plain) { q.material = this.skin ??= clayMaterial(); q.userData.ownMaterial = true } if (q.isMesh) q.castShadow = true })
    root.updateMatrixWorld(true)
    BOX.setFromObject(root)
    if (!BOX.isEmpty()) { BOX.getSize(this.size).multiply(A.set(0.5, 1, 0.5)); BOX.getCenter(CENTER).sub(root.position); this.bottom = CENTER.y - this.size.y / 2 } else this.size.set(1, 1, 1)
    if (!this.tips.length) { const t = new THREE.Object3D(); t.position.set(0, CENTER.y, this.size.z + CENTER.z); root.add(t); this.tips.push(t) }
    if (!root.parent) ctx.scene.add(root)
    ctx.smooth(root)
    if (this.team === 'foe') { this.collider.layer = 'enemy'; this.collider.bit = 2 }
    if (this.driven && o.sound !== false) this.hum = ctx.audio.loop(o.sound ?? sound, 0.4)
    ctx.vehicles.push(this as unknown as Vehicle)
  }

  /** Sets the body size once the model has been measured. */
  protected fit(radius: number, height = radius * 2) { this.radius = radius; this.height = height; this.collider.radius = radius; this.collider.height = height; this.syncCollider() }

  /** Middle of the body, for aiming and effects. */
  center(out = new THREE.Vector3()) { return out.copy(this.position).setY(this.position.y + this.middle) }
  /** World position of the gun that fires next. */
  muzzle(out = new THREE.Vector3()) { return this.tips[this.shotNo % this.tips.length]!.getWorldPosition(out) }
  /** Seconds until this gun can fire again. */
  reloading(name = 'gun') { return Math.max(0, (this.clocks.get(name) ?? 0) - this.age) }

  /** Fires along `forward` when the gun is ready. Hurts the other team. Call it every update while the trigger is held. */
  fire(o: GunOptions = {}): boolean {
    const name = o.name ?? 'gun', { fx, audio } = this.ctx
    if (this.dead || !this.enabled || this.reloading(name) > 0) return false
    const blast = o.blast ?? 0, damage = o.damage ?? 10, speed = o.speed ?? (blast ? 95 : 170), color = o.color ?? this.ctx.theme.accent
    this.clocks.set(name, this.age + (o.every ?? (blast ? 1.4 : 0.11)))
    const from = this.muzzle(A)
    this.shotNo++
    D.copy(this.forward)
    const s = o.spread ?? 0
    if (s) D.set(D.x + (Math.random() - 0.5) * s, D.y + (Math.random() - 0.5) * s, D.z + (Math.random() - 0.5) * s).normalize()
    const own = Math.max(0, this.velocity.dot(D)), hits: Layer = this.team === 'foe' ? 'player' : 'enemy'
    this.shotSpeed = speed + own; this.shotDrop = o.gravity ?? 0
    fx.shoot({ from, dir: D, speed: speed + own, radius: o.size ?? (blast ? 0.24 : 0.13), color, gravity: o.gravity, life: o.life ?? 2.6, hits, owner: this, trail: blast > 0, onHit: (h) => { this.land(h, damage, blast, color); o.onHit?.(h) } })
    fx.muzzle(from, D, color, blast ? 2.6 : 1.1)
    if (blast) fx.smoke(from, { count: 4, size: 0.35, life: 0.7 })
    if (o.sound !== false) audio.play(o.sound ?? (blast ? 'cannon' : 'rifle'), { at: this.driven ? undefined : this.position, volume: blast ? 1 : 0.6 })
    this.model.fire?.(blast ? 1 : 0.12)
    this.recoiled(blast ? 1 : 0.1)
    return true
  }
  protected recoiled(_strength: number) {}
  private land(h: Hit, damage: number, blast: number, color: ColorLike) {
    const { fx, audio, mobs, vehicles, player } = this.ctx, direct = isHurtable(h.owner) ? h.owner : null
    if (direct) direct.hurt(damage, { from: this.position, point: h.point, crit: h.tag === 'head', knock: blast ? 7 : 1, by: this })
    if (!blast) { if (!direct) { fx.impact(h.point, h.normal, { size: 2 }); audio.play('impact', { at: h.point }) } return }
    B.copy(h.point).addScaledVector(h.normal, 0.3)
    fx.explosion(B, { size: blast * 0.42, color, shake: 0.5 }); audio.play('explosion', { at: h.point, volume: 0.8 })
    if (h.normal.y > 0.6 && !direct) fx.decal(h.point, h.normal, { size: blast * 0.55, life: 9 })
    if (this.team === 'friend') mobs.blast(B, blast, damage * 0.8, { ignore: direct instanceof Mob ? direct : undefined })
    for (const v of vehicles) if (v !== (this as unknown) && v !== (direct as unknown) && !v.dead && v instanceof Machine && v.team !== this.team) v.splash(B, blast, damage, this)
    if (this.team === 'foe' && player && player !== (direct as unknown) && !(player instanceof Machine)) { const d = player.position.distanceTo(B); if (d < blast) player.hurt(damage * 0.8 * (1 - 0.6 * (d / blast)), { from: B, knock: 6 }) }
  }
  private splash(at: THREE.Vector3, radius: number, damage: number, by: unknown) { const d = this.center(CENTER).distanceTo(at) - this.radius; if (d < radius) this.hurt(damage * 0.8 * (1 - 0.6 * clamp(d / radius)), { from: at, by }) }

  /** The whole machine lights up and fades. */
  flash(seconds = 0.12) { const f = (this.skin as ClayMaterial | null)?.flash; if (f) { f.value.set(1, 1, 1, 0.8); this.flashT = this.flashFor = seconds } }
  private flashFor = 0.12

  override hurt(amount: number, o: HurtOptions & Omit<HitInfo, 'by'> & { by?: unknown } = {}): boolean {
    if (this.driven) { const hit = super.hurt(amount, o); if (hit) this.flash(); return hit }
    if (this.dead || !(amount > 0) || (this.safe > 0 && !o.always) || this.onHurt?.(amount, o) === false) return false
    const { fx, hud, audio } = this.ctx, at = o.point ?? this.center(CENTER)
    // Computers that shoot each other must not look like the player's own hits.
    const mine = (this.byMe = !(o.by instanceof Machine) || o.by.driven)
    if (mine) amount *= this.ctx.run.boost('damage')
    this.health = Math.max(0, this.health - amount); this.quiet = 0; this.flash()
    fx.sparks(at, '#ffc46b', 8)
    if (mine) { fx.number(B.copy(at).setY(at.y + 0.6), amount, { big: amount >= this.maxHealth * 0.3 }); hud.hitMarker('hit'); audio.play('hit', { volume: 0.9 }) }
    if (o.from && o.knock) { const dx = this.position.x - o.from.x, dz = this.position.z - o.from.z, l = Math.hypot(dx, dz) || 1; this.push((dx / l) * o.knock * 0.3, 0, (dz / l) * o.knock * 0.3) }
    if (this.health <= 0) this.die()
    return true
  }
  /** Destroyed. A person with a spare life goes on instead. */
  override die() {
    if (this.dead) return
    if (this.driven) { super.die(); if (!this.dead) return this.respawn() } else {
      this.dead = true; this.enabled = false; this.health = 0
      if (this.byMe) { this.ctx.hud.hitMarker('kill'); this.ctx.audio.play('kill') }
      this.onDeath?.()
    }
    this.collider.enabled = false
    this.hum?.volume(0)
    this.blowUp()
  }
  protected respawn() {}
  /** First explosion. The wreck itself moves in step(). */
  protected blowUp() {
    const { fx, audio } = this.ctx, at = this.center(CENTER), k = clamp(this.size.length() * 0.42, 0.8, 2.4)
    fx.explosion(at, { size: k, shake: 0.6 }); fx.debris(at, { count: 14, size: 0.24 * k, speed: 8, color: this.team === 'friend' ? this.ctx.theme.primary : '#6b5f5c' }); audio.play('explosion', { at: this.driven ? undefined : at })
  }
  /** Takes it out of the game without an explosion. */
  remove() { const i = this.ctx.vehicles.indexOf(this as unknown as Vehicle); if (i >= 0) this.ctx.vehicles.splice(i, 1); this.dispose() }

  /** Hands the controls to a person or back to the computer. */
  setDriven(on: boolean) { this.driven = on; this.showHealth = on && this.maxHealth > 1; if (!on) this.hum?.volume(0) }

  override tick(dt: number) {
    this.age += dt
    if (this.flashT > 0) { this.flashT -= dt; (this.skin as ClayMaterial).flash.value.w = clamp(this.flashT / this.flashFor) * 0.8 }
    if (this.driven) { super.tick(dt); return }
    // Only the player's own health may colour the screen edge.
    this.prev.copy(this.position)
    this.safe = Math.max(0, this.safe - dt); this.quiet += dt
    if (this.regen > 0 && this.quiet > 5 && !this.dead) this.health = Math.min(this.maxHealth, this.health + this.regen * dt)
    this.step(dt); this.syncCollider()
    if (this.dead && (this.gone += dt) > this.linger) this.remove()
  }
  protected override syncCollider() { this.collider.move(this.position.x, this.position.y, this.position.z) }

  /** Called when it runs into something. */
  bumped(strength: number, other: Player | null) {
    this.onBump?.(strength, other)
    if (this.driven) { this.ctx.fx.shake(strength * 0.5); this.ctx.audio.play('impact', { volume: 0.6 + strength }) }
  }
  /** Closest living enemy: machines of the other team, for friends also ctx.mobs, for foes the player in any form. Looks again four times a second. */
  nearestFoe(range = 500): Prey | null {
    const now = this.ctx.time.now
    if (this.foe && !this.foe.dead && now < this.foeAt && now > this.foeAt - 1) return this.foe
    let best: Prey | null = null, near = range
    const see = (m: Prey) => { const d = m.position.distanceTo(this.position) * (m === this.foe ? 0.8 : 1); if (d < near) { near = d; best = m } }
    this.foes(see)
    const p = this.ctx.player
    if (this.team === 'foe' && p && !p.dead && !(p instanceof Machine && p.team === 'foe')) see(p)
    this.foe = best; this.foeAt = now + 0.25
    return best
  }
  private foe: Prey | null = null; private foeAt = 0
  /** Living machines of the other team. */
  protected foes(fn: (m: { position: THREE.Vector3; velocity: THREE.Vector3; center(out?: THREE.Vector3): THREE.Vector3; radius: number }) => void) {
    if (this.team === 'friend') for (const m of this.ctx.mobs.list) if (!m.dead) fn(m)
    for (const v of this.ctx.vehicles as unknown as Player[]) if (v !== this && !v.dead && v instanceof Machine && v.team !== this.team) fn(v)
  }

  override dispose() {
    super.dispose(); this.hum?.stop(); this.hum = null
    this.model.object.removeFromParent()
    if (this.model.dispose) this.model.dispose(); else this.model.object.traverse((o) => { (o as THREE.SkinnedMesh).skeleton?.dispose() })
    disposeTree(this.model.object)
  }
}

