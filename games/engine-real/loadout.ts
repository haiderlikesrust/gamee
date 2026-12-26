import * as THREE from 'three'
import { clamp, damp, lerp } from '../engine/math'
import type { Foe } from '../engine/mobs'
import type { FirstPerson } from '../engine/players'
import type { Ctx } from '../engine/types'
import { grenade } from './grenade'
import { GUN_KINDS, type GunKind } from './guns'
import { impact } from './impacts'
import { alarm } from './mind'
import { tracer } from './muzzle'
import { GUN_STATS, type GunStats } from './recoil'
import type { RealBody } from './soldier'
import { sound } from './sounds'
import { noise } from './rival'
import { touched } from './touch'
import { viewGun, type ViewGun, type ViewGunLook } from './viewgun'

// The player's weapons in one call: fire, aim down sights, reload, change,
// strike, throw, count ammo, hit, and show it all. A game only says which guns.

export interface LoadoutOptions {
  /** Multiplies the damage of every gun, for shop items: ctx.coin.effect('damage'). */ damage?: number
  /** Multiplies the spare ammo. Infinity never runs out. */ spare?: number
  /** Extra damage for the head, 2.4. */ head?: number
  /** Hand grenades on the ability key, 0. */ grenades?: number
  /** Changes single numbers: { rifle: { damage: 40, magazine: 45 } }. */ stats?: Partial<Record<GunKind, Partial<GunStats>>>
  /** Paint and gloves, see viewGun. */ look?: ViewGunLook
  /** Every gun a player of this game can get, also from the ground. With others nobody is believed who hits harder or farther than these. All guns when left out. */ all?: readonly GunKind[]
  /** How much harder the rarest gun hits than its kind does, for carry() with numbers of its own. 1. */ hardest?: number
  onShot?: (kind: GunKind) => void
  /** After a hit on an enemy. */ onHit?: (m: Foe, damage: number, head: boolean) => void
}
/** How hard a bullet pushes, next to a rifle. For a shotgun it is the whole load. */
const PUNCH: Partial<Record<GunKind, number>> = { pistol: 0.7, smg: 0.7, marksman: 1.3, shotgun: 1.9, sniper: 1.9, lmg: 1.1 }
interface Slot { kind: GunKind; stats: GunStats; ammo: number; left: number; /** Picked up from the ground, the next one takes its place. */ found?: boolean; /** Whatever a game wants to know of it, like how rare it is. */ note?: string }
const RIGHT = new THREE.Vector3(), UP = new THREE.Vector3(), DIR = new THREE.Vector3(), TIP = new THREE.Vector3(), END = new THREE.Vector3(), TURN = new THREE.Vector2()

export class Loadout {
  readonly slots: Slot[] = []
  view!: ViewGun
  grenades: number
  damage: number
  shots = 0; hits = 0
  /** Set to false in cutscenes and menus. */ enabled = true
  private at = 0; private wait = 0; private busy = 0; private after: (() => void) | null = null; private bloom = 0; private rounds = 0; private raised = 0

  constructor(private ctx: Ctx, kinds: readonly GunKind[], readonly o: LoadoutOptions = {}) {
    this.damage = o.damage ?? 1; this.grenades = o.grenades ?? 0
    for (const k of kinds) this.give(k, false)
    if (!this.slots.length) throw new Error(`loadout(ctx, ['rifle', 'pistol']): name at least one of ${GUN_KINDS.join(', ')}`)
    const i = ctx.input
    i.bind('fire', { keys: ['Mouse0', 'Enter'], touch: 'Fire', big: true }).bind('aim', { keys: ['Mouse2', 'KeyQ'], touch: 'Aim' }).bind('reload', { touch: 'Reload' })
    // Without a mouse the arrows look around, so only the letters walk.
    for (const [a, key, arrow] of [['up', 'KeyW', 'ArrowUp'], ['down', 'KeyS', 'ArrowDown'], ['left', 'KeyA', 'ArrowLeft'], ['right', 'KeyD', 'ArrowRight']] as const) i.bind(a, { keys: [key] }).bind(`look-${a}`, { keys: [arrow] })
    if (kinds.length > 1) i.bind('next', { touch: 'Swap' })
    if (this.grenades) i.bind('ability', { touch: 'Grenade' })
    if (ctx.room.together) for (const k of new Set([...(o.all ?? GUN_KINDS), ...kinds])) { const g = { ...GUN_STATS[k], ...o.stats?.[k] }; ctx.room.knows(Math.max(g.damage * g.pellets * this.damage * (o.hardest ?? 1) * (o.head ?? 2.4), 75 * this.damage), Math.max(g.range, 3)) }
    this.equip(0)
  }
  get kind() { return this.slots[this.at]!.kind }
  get ammo() { return this.slots[this.at]!.ammo }
  get left() { return this.slots[this.at]!.left }
  get stats() { return this.slots[this.at]!.stats }
  /** 0 to 1, share of the spare ammo of all guns that is left. */ get full() { let a = 0, b = 0; for (const s of this.slots) { a += s.left; b += s.stats.spare * (this.o.spare ?? 1) } return b ? a / b : 1 }
  get reloading() { return this.busy > 0 }
  private near = 0; private sights = false; private turning = 0
  private get player() { return this.ctx.player as FirstPerson | null }

  /** Adds a gun, or ammo when he has it already. Returns false when nothing changed. */
  give(kind: GunKind, take = true): boolean {
    const have = this.slots.findIndex((s) => s.kind === kind)
    if (have >= 0) return this.addAmmo(0.5, kind)
    const base = GUN_STATS[kind]; if (!base) throw new Error(`Unknown gun "${String(kind)}". There is ${GUN_KINDS.join(', ')}`)
    const stats = { ...base, ...this.o.stats?.[kind] }
    this.slots.push({ kind, stats, ammo: stats.magazine, left: Math.round(stats.spare * (this.o.spare ?? 1)) })
    if (take) this.take(this.slots.length - 1)
    return true
  }
  /** Takes a gun from the ground into the one place for found guns, with two magazines. The gun that was there is gone. Ammo when he has that kind already. */
  grab(kind: GunKind, magazines = 2): boolean {
    if (this.slots.some((s) => s.kind === kind)) return this.addAmmo(0.34, kind)
    if (this.raised > 0) return false
    const base = GUN_STATS[kind]; if (!base) throw new Error(`Unknown gun "${String(kind)}". There is ${GUN_KINDS.join(', ')}`)
    const stats = { ...base, ...this.o.stats?.[kind] }, slot: Slot = { kind, stats, ammo: stats.magazine, left: stats.magazine * magazines, found: true }, old = this.slots.findIndex((s) => s.found)
    stats.spare = Math.min(stats.spare, stats.magazine * (magazines + 1))
    if (old < 0) this.slots.push(slot)
    this.busy = 0; this.after = null; this.raised = 0.9
    const i = old < 0 ? this.slots.length - 1 : old
    this.view.holster(() => { this.slots[i] = slot; this.equip(i) })
    this.ctx.input.bind('next', { touch: 'Swap' })
    return true
  }
  /**
   * For games in which a player carries so many guns and finds the same one plain or rare: takes it with its own numbers. With both hands
   * full it takes the place of the one he holds, or of the one with fewer rounds while he holds a blade. What he lets go of comes back, to be laid on the ground.
   */
  carry(kind: GunKind, o: { stats?: Partial<GunStats>; ammo?: number; left?: number; most?: number; note?: string; /** Takes the place of this one, whatever he holds. */ instead?: GunKind } = {}): Readonly<Slot> | null {
    const base = GUN_STATS[kind]; if (!base) throw new Error(`Unknown gun "${String(kind)}". There is ${GUN_KINDS.join(', ')}`)
    const stats = { ...base, ...this.o.stats?.[kind], ...o.stats }, slot: Slot = { kind, stats, ammo: Math.min(o.ammo ?? stats.magazine, stats.magazine), left: Math.round(o.left ?? stats.magazine * 2), note: o.note }
    const guns = this.slots.filter((k) => k.kind !== 'knife'), held = this.slots[this.at]!, blade = held.kind === 'knife'
    let old: Slot | null = guns.find((k) => k.kind === o.instead) ?? null, i: number
    if (old) { i = this.slots.indexOf(old); this.slots[i] = slot } else if (guns.length < (o.most ?? 2)) { i = guns.length; this.slots.splice(i, 0, slot); if (this.at >= i) this.at++ } else { old = blade ? guns.reduce((a, b) => (a.ammo + a.left <= b.ammo + b.left ? a : b)) : held; i = this.slots.indexOf(old); this.slots[i] = slot }
    this.busy = 0; this.after = null; this.raised = 0.9
    this.view.holster(() => this.equip(i))
    this.ctx.input.bind('next', { touch: 'Swap' })
    return old
  }
  /** Takes everything away and gives this gun instead, for a match in which it changes with every rival who is beaten. */
  only(kind: GunKind) { const base = GUN_STATS[kind]; if (!base) throw new Error(`Unknown gun "${String(kind)}". There is ${GUN_KINDS.join(', ')}`); const stats = { ...base, ...this.o.stats?.[kind] }; this.slots.splice(0, Infinity, { kind, stats, ammo: stats.magazine, left: Math.round(stats.spare * (this.o.spare ?? 1)) }); this.busy = 0; this.after = null; this.equip(0) }
  /** share 1 fills everything up. Returns false when it was full. */
  addAmmo(share = 0.5, kind?: GunKind): boolean {
    let any = false
    for (const s of this.slots) { const most = s.stats.spare * (this.o.spare ?? 1); if ((kind && s.kind !== kind) || s.left >= most) continue; s.left = Math.min(most, s.left + Math.ceil(most * share)); any = true }
    if (any) this.show()
    return any
  }
  /** Changes to a slot number or a kind. */
  take(which: number | GunKind) {
    const i = typeof which === 'number' ? which : this.slots.findIndex((s) => s.kind === which)
    if (i < 0 || i >= this.slots.length || i === this.at || this.raised > 0) return
    this.busy = 0; this.after = null; this.raised = 0.9
    this.view.holster(() => this.equip(i))
  }
  /** Changes paint and sleeves, for something bought in the middle of a run. */
  dress(look: LoadoutOptions['look']) { this.o.look = look; this.equip(this.at) }
  private equip(i: number) { this.at = i; this.raised = 0; this.view = viewGun(this.ctx, this.kind, { sounds: true, ...this.o.look }); const p = this.player; if (p) p.aimFov = this.stats.aimFov; this.show(); this.ctx.room.takes_(this.kind) }
  private show() {
    const s = this.slots[this.at]!, hud = this.ctx.hud, blade = s.kind === 'knife'
    hud.ammo(blade || this.gone ? null : s.ammo, s.left, s.stats.name); hud.slots(this.slots.map((k) => k.stats.name), this.at)
    if (this.o.grenades !== undefined) hud.stat('grenades', 'Grenades', this.grenades || (this.o.grenades > 0 ? 0 : null))
  }
  reload() {
    const s = this.slots[this.at]!
    if (this.busy > 0 || this.raised > 0 || s.ammo >= s.stats.magazine || s.left <= 0 || s.kind === 'knife') return
    const need = Math.min(s.stats.magazine - s.ammo, s.left), secs = this.view.reload(undefined, { empty: s.ammo === 0, shells: need })
    this.ctx.room.does('reload')
    this.busy = secs; this.after = () => { s.ammo += need; s.left -= need; this.show() }
  }
  private fire() {
    const s = this.slots[this.at]!, g = s.stats, p = this.player!, { ctx } = this
    this.wait = 1 / g.rate; this.shots++; this.o.onShot?.(s.kind)
    ctx.room.fires(); this.shown = 0.7
    if (s.kind === 'knife') { this.view.attack({ onHit: () => this.strike(g.damage, 2.2) }); return }
    s.ammo--; alarm(ctx, p.position, 42, 'player'); if (ctx.room.fights) noise(ctx, p.position, p)
    const spread = lerp(g.spread, g.aimSpread, p.aim) * (1 + this.bloom * 1.5) * (p.grounded ? 1 : 1.8) * (p.crouching ? 0.75 : 1) * (1 + clamp(p.speed / 6) * 0.7 * (1 - p.aim))
    this.bloom = Math.min(1, this.bloom + 0.15)
    // From where he looks, not from the picture on the screen: played again, a run does not have the same pictures.
    RIGHT.crossVectors(p.forward, ctx.camera.up).normalize(); UP.crossVectors(RIGHT, p.forward)
    this.view.weapon.tip.getWorldPosition(TIP)
    if (s.kind === 'launcher') { TIP.copy(p.eye).addScaledVector(p.forward, 0.7).addScaledVector(RIGHT, 0.17).addScaledVector(UP, -0.1); grenade(ctx, { from: TIP, dir: p.forward, rocket: true, damage: g.damage * this.damage, by: p }) } else {
      const hurt = new Map<Foe, { dmg: number; head: boolean; at: THREE.Vector3; n: number }>()
      for (let i = 0; i < g.pellets; i++) {
        const a = Math.random() * 6.2832, r = Math.sqrt(Math.random()) * spread
        DIR.copy(p.forward).addScaledVector(RIGHT, Math.cos(a) * r).addScaledVector(UP, Math.sin(a) * r).normalize()
        const h = ctx.physics.raycast(p.eye, DIR, g.range, { layers: ['world', 'prop', 'enemy'], ignore: p })
        if (!i && ++this.rounds % 7 === 0) tracer(ctx, TIP, h ? END.copy(h.point) : END.copy(p.eye).addScaledVector(DIR, g.range))
        if (!h) continue
        const foe = h.owner as (Foe & { hurt?: unknown }) | null
        if (h.collider.layer === 'enemy' && foe && typeof foe.hurt === 'function') { const head = h.tag === 'head', d = g.damage * this.damage * (head ? this.o.head ?? 2.4 : 1) * (1 - clamp(h.distance / g.range) * 0.35), old = hurt.get(foe); if (old) { old.dmg += d; old.n++; old.head ||= head } else hurt.set(foe, { dmg: d, head, at: h.point.clone(), n: 1 }) } else {
          const t = touched(h); impact(ctx, { at: h.point, normal: h.normal, kind: t.kind, on: t.on, size: s.kind === 'sniper' ? 1.6 : s.kind === 'pistol' || g.pellets > 1 ? 0.75 : 1, mark: h.collider.layer === 'world', sound: i < 2 })
          if (foe && typeof (foe as { hurt?: unknown }).hurt === 'function') foe.hurt(g.damage * this.damage, { from: p.position, point: h.point.clone() })
        }
      }
      if (hurt.size) this.hits++
      for (const [m, k] of hurt) { (m as { body?: { wound?: RealBody['wound'] } }).body?.wound?.(k.at, p.forward, (PUNCH[s.kind] ?? 1) * (g.pellets > 1 ? Math.min(1, 0.3 + k.n / 7) : 1)); m.hurt(k.dmg, { from: p.position, point: k.at, crit: k.head, knock: g.pellets > 1 ? 3.5 : 0.9 }); this.o.onHit?.(m, k.dmg, k.head) }
    }
    this.view.fire({ last: s.ammo === 0 }); this.show()
    // A gun without any rounds left makes room for one that has some, nobody has to work that out in a fight.
    if (s.ammo <= 0) ctx.time.after(s.left > 0 ? 0.22 : 0.5, () => { if (this.slots[this.at] !== s) return; if (s.left > 0) this.reload(); else if (!s.ammo && this.raised <= 0) this.empty() })
  }
  private bare = 0; private shown = 0; private gone = false
  /** Nothing left for this gun: a click, and the next one with rounds comes up. */
  private empty() {
    this.view.dry(); sound(this.ctx, 'dry-fire')
    const n = this.slots.length
    for (let k = 1; k < n; k++) { const i = (this.at + k) % n, s = this.slots[i]!; if (s.ammo + s.left > 0) { this.wait = 0.5; this.take(i); return } }
  }
  private strike(damage: number, reach: number) { const p = this.player; if (!p) return; for (const m of this.ctx.mobs.inArc(p.position, p.yaw, reach, 0.7).slice(0, 1)) { m.hurt(damage * this.damage, { from: p.position, knock: 3, cause: 'strike' }); this.hits++ } }

  /** Call it once in update. */
  update(dt: number) {
    const p = this.player, { input, hud } = this.ctx, s = this.slots[this.at]!, on = !!p && !p.dead && p.enabled && this.enabled
    // Whoever is beaten in a match lets go of it, and sees the match through other eyes.
    if (this.ctx.room.fights) { const gone = !!p?.dead; this.view.object.visible = !gone; if (gone !== this.gone) { this.gone = gone; this.show() } }
    this.wait -= dt; this.raised = Math.max(0, this.raised - dt); this.bloom = damp(this.bloom, 0, 7, dt)
    if (this.busy > 0 && (this.busy -= dt) <= 0) { const f = this.after; this.after = null; f?.() }
    if (!p) return
    const free = on && this.busy <= 0 && this.raised <= 0, blade = s.kind === 'knife'
    // One thumb cannot hold one button and press another: on glass the sights stay up until the next touch.
    const glass = input.device === 'touch' && !this.ctx.bot.active
    if (!glass || !on || this.raised > 0) this.sights = false; else if (input.pressed('aim')) this.sights = !this.sights
    const x = Number(input.down('look-right')) - Number(input.down('look-left')), y = Number(input.down('look-up')) - Number(input.down('look-down'))
    // Keys turn slowly at first, for aiming, and fast when held.
    this.turning = x || y ? Math.min(1, this.turning + dt * 1.8) : 0; if (on && (x || y)) p.look(TURN.set(x * dt * (0.7 + this.turning * 2.3), y * dt * (0.5 + this.turning * 0.8)))
    p.aim = damp(p.aim, free && !blade && (glass ? this.sights : input.down('aim')) ? 1 : 0, 3 / Math.max(0.05, s.stats.aimTime), dt); if (p.aim < 0.004) p.aim = 0
    // How the others see him: the gun down while he runs, at the eye while he aims and for a moment after a shot from the hip.
    this.shown -= dt; const { hands } = this.ctx.room; hands.raise = p.aim > 0.35 || this.shown > 0 ? 2 : p.sprinting ? 0 : 1; hands.slide = p.sliding
    const near = Math.round(p.aim * 5) / 5; if (near !== this.near) { this.near = near; hud.root.style.setProperty('--aim', String(near)) }
    if (on) {
      for (let i = 0; i < this.slots.length && i < 4; i++) if (input.pressed(`slot${i + 1}`)) this.take(i)
      const n = this.slots.length
      if (n > 1 && input.pressed('next')) this.take((this.at + 1) % n); if (n > 1 && input.pressed('prev')) this.take((this.at + n - 1) % n)
      if (input.pressed('reload')) this.reload()
      // Rounds found for an empty gun go in by themselves.
      this.bare = !blade && this.busy <= 0 && this.raised <= 0 && !s.ammo && s.left > 0 ? this.bare + dt : 0; if (this.bare > 0.4) { this.bare = 0; this.reload() }
      // A throw or a blow does not wait for the magazine: the reload is broken off.
      const quick = this.raised <= 0 && this.wait <= 0, drop = () => { if (this.busy > 0) { this.busy = 0; this.after = null; this.view.cancel() } }
      if (this.grenades > 0 && quick && input.pressed('ability')) { drop(); this.grenades--; this.wait = 0.75; this.ctx.room.does('throw'); sound(this.ctx, 'grenade-pin'); this.view.melee({ seconds: 0.7 }); this.ctx.time.after(0.3, () => { if (!p.dead) grenade(this.ctx, { from: DIR.copy(p.eye).addScaledVector(p.forward, 0.4), dir: p.forward, by: p, damage: 150 * this.damage }) }); this.show() }
      if (quick && input.pressed('special')) { drop(); this.wait = 0.7; this.ctx.room.does('melee'); this.view.melee({ onHit: () => this.strike(75, 2) }) }
      if (this.raised <= 0 && this.wait <= 0 && (s.stats.auto ? input.down('fire') : input.pressed('fire'))) {
        if (blade || s.ammo > 0) { if (this.busy > 0 && s.kind === 'shotgun') { this.busy = 0; this.after = null; this.view.cancel() } if (this.busy <= 0) this.fire() } else if (this.busy <= 0) { this.wait = 0.25; if (s.left > 0) this.reload(); else this.empty() }
      }
    }
    hud.crosshair(!on || p.aim > 0.35 || p.sprinting ? null : blade ? 'dot' : 'cross'); hud.spread(5 + s.stats.spread * 240 * (1 + this.bloom) + clamp(p.speed / 6) * 6)
    this.view.update(dt)
  }
}
/** Guns for a first-person player, ready to fire. Make it in startRun after ctx.firstPerson, call update(dt) in update. */
export function loadout(ctx: Ctx, kinds: readonly GunKind[] = ['rifle', 'pistol'], o: LoadoutOptions = {}): Loadout { return new Loadout(ctx, kinds, o) }
