import * as THREE from 'three'
import { clamp } from '../engine/math'
import type { Physics } from '../engine/physics'
import type { Player } from '../engine/players'
import type { Mob } from '../engine/mobs'
import type { Remote } from '../engine/mate'
import type { PeopleLook, SeatX } from '../engine/room'
import type { Ctx } from '../engine/types'
import { grenade } from './grenade'
import { gun, GUN_KINDS, type GunKind } from './guns'
import { alarm } from './mind'
import { shot, type GunKind as MuzzleGun } from './muzzle'
import { GUN_STATS } from './recoil'
import { mindOf, noise } from './rival'
import { Haze } from './haze'
import { luck } from './luck'
import { prepareSoldiers, RealBody, soldier, type SoldierOptions } from './soldier'
import { footstep, sound } from './sounds'
import { underfoot } from './touch'

// Other people in a realistic game: soldiers with the gun they really hold, who
// walk, run, crouch, aim, fire, reload, strike, throw and fall as their owner does it.
// realLook() puts this into ctx.room, a game has nothing to do for it.

/** Who stands on which place, when the game does not say it with ctx.room.body(). Opponents and friends never wear the same. */
const MEN: readonly SoldierOptions[] = [
  { side: 'urban', role: 'rifleman' }, { side: 'desert', role: 'scout' }, { side: 'night', role: 'rifleman' }, { side: 'desert', role: 'heavy' },
  { side: 'urban', role: 'scout' }, { side: 'night', role: 'marksman' }, { side: 'desert', role: 'rifleman' }, { side: 'urban', role: 'heavy' },
]
/** Friends all wear the same, so that nobody takes them for the men they fight: those wear another side than urban. */
export const manOf = (n: number, team = false): SoldierOptions => ({ ...MEN[n % MEN.length], ...(team ? { side: 'urban' } : null), seed: 11 + n * 7 })
/** In a match of sides: the own side always wears the same, and nobody else wears that. */
const manIn = (ctx: Ctx, s: SeatX): SoldierOptions => {
  const { room } = ctx, as = room.format?.sides.as
  if (as !== 'equal' && as !== 'uneven') return manOf(s.n, room.way === 'team')
  const side = s.side === room.me.side ? 'urban' : s.side % 2 ? 'desert' : 'night', men = MEN.filter((m) => m.side === side)
  return { ...(s.role && men.find((m) => m.role === 'heavy') || men[s.n % men.length]!), seed: 11 + s.n * 7 }
}
/** Call in setup of a game that is played with others or against computers, so nobody causes a hitch when he comes round a corner. */
export function prepareCompany(ctx: Ctx, count = 8, guns: readonly GunKind[] = ['rifle', 'pistol']) { prepareSoldiers(ctx, Array.from({ length: Math.min(8, count) }, (_, i) => manOf(i, ctx.room.way === 'team')), (i) => gun(guns[i % guns.length]!)) }

const TIP = new THREE.Vector3(), D = new THREE.Vector3(), E = new THREE.Vector3(), N = new THREE.Vector3()
const firearm = (k: string): k is MuzzleGun => k !== 'knife' && k !== 'grenade' && (GUN_KINDS as readonly string[]).includes(k)

/** Feet find the ground and are heard on it, a falling body meets walls. */
export function grounded(ctx: Ctx, b: RealBody, who: { position: THREE.Vector3; velocity: THREE.Vector3 }) {
  const floor: Physics = ctx.physics
  b.world ??= floor; b.ground ??= (x, z) => { const y = floor.groundAt(x, z, who.position.y + 0.5); return y > who.position.y - 0.6 ? y : who.position.y }
  b.onStep ??= () => { if (who.position.distanceToSquared(ctx.camera.position) < 480) footstep(ctx, underfoot(ctx, who.position), who.position, { run: who.velocity.lengthSq() > 9 }) }
}

/** One round of somebody else: he fires, the flash is at his barrel, the bullet goes where he looks. */
export function fires(ctx: Ctx, p: Remote, kind: string, to?: THREE.Vector3) {
  const b = p.body as RealBody
  if (kind === 'knife') { b.play('melee'); sound(ctx, 'cloth', { at: p.eye, pitch: 1.2 }); return }
  if (!firearm(kind)) return
  b.play('shoot')
  if (b.weapon) b.weapon.tip.getWorldPosition(TIP); else TIP.copy(p.eye)
  const stats = GUN_STATS[kind as GunKind], a = luck() * 6.2832, r = Math.sqrt(luck()) * stats.spread * 0.4
  if (to) D.subVectors(to, p.eye).normalize(); else { D.copy(p.forward); E.set(-D.z, 0, D.x); D.addScaledVector(E, Math.cos(a) * r); D.y += Math.sin(a) * r; D.normalize() }
  // His bullet leaves his eye, as it does on his own screen. What is drawn leaves the barrel and ends at the same place.
  const hit = kind === 'launcher' ? null : ctx.physics.raycast(p.eye, D, stats.range, { layers: ['world', 'prop', 'enemy'], ignore: p.foe ?? p })
  E.copy(p.eye).addScaledVector(D, hit ? hit.distance : 120); N.subVectors(E, TIP); if (N.lengthSq() < 1) N.copy(D)
  shot(ctx, { at: TIP, dir: N.normalize(), gun: kind, hit, to: E, by: p })
}

/** What ctx.room needs to know about the realistic look. */
export function company(ctx: Ctx): PeopleLook {
  const haze = new Haze(ctx)
  return {
    body: (s) => soldier(manIn(ctx, s)),
    dress(p) {
      const b = p.body
      if (!(b instanceof RealBody)) return
      grounded(ctx, b, p); b.raise = 1; b.person = true
    },
    stance(p, raise) {
      const b = p.body, q = p.position
      if (!(b instanceof RealBody)) return
      b.raise = raise; b.slide = p.pose.slide
      // Running down a slope or over the edge of a stair he is off the ground for a moment too. A jump or a drop is it only when he goes up, or the ground is a good way down.
      b.aloft = !p.grounded && (b.aloft || p.velocity.y > 2 || q.y - ctx.physics.groundAt(q.x, q.z, q.y + 0.5) > 0.45)
    },
    shoots(p, kind) {
      if (!(p.body instanceof RealBody)) return
      fires(ctx, p, kind); noise(ctx, p.position, p)
      // Enemies who have noticed nobody yet hear a friend of the host as well as the host.
      if (ctx.room.host && ctx.room.way === 'team' && kind !== 'knife') alarm(ctx, p.position, 42, 'player')
    },
    acts(p, what, kind) {
      if (!(p.body instanceof RealBody)) return
      if (what === 'reload') { p.body.play('reload', { seconds: clamp(kind in GUN_STATS ? (kind === 'shotgun' ? 2.4 : GUN_STATS[kind as GunKind].reload) : 2, 0.8, 6) }); sound(ctx, 'reload-rifle', { at: p.eye, volume: 0.7 }) } else { p.body.play(what); sound(ctx, what === 'throw' ? 'grenade-pin' : 'cloth', { at: p.eye, volume: 0.8 }) }
    },
    mind: (p) => { let m: ReturnType<typeof mindOf> | null = null; return { /** For tests: the brain itself. */ get brain() { return m }, step(dt: number) { (m ??= mindOf(ctx, p)).step(dt) } } },
    ring: (z, dt) => haze.show(z, dt),
    tint: '#6d6a34', quietNames: true,
    shows: {
      // A soldier of the host fires.
      shot(a, m) {
        const b = m?.body as RealBody | undefined, to = a[1] as THREE.Vector3
        if (!m || !(b instanceof RealBody) || !b.weapon || !(to instanceof THREE.Vector3) || !firearm(a[0])) return
        b.play('shoot'); b.weapon.tip.getWorldPosition(TIP); D.subVectors(to, TIP); const l = D.length(); D.normalize()
        shot(ctx, { at: TIP, dir: D, gun: a[0], hit: ctx.physics.raycast(TIP, D, l + 0.6, { layers: ['world', 'prop'] }), to, by: m })
      },
      sound(a) { if (typeof a[0] === 'string' && a[1] instanceof THREE.Vector3) sound(ctx, a[0], { at: a[1], volume: clamp(Number(a[2]) || 1, 0, 2), pitch: clamp(Number(a[3]) || 1, 0.4, 2) }) },
      // Somebody throws. Here it can hurt only who is moved on this screen.
      grenade(a, m, s) {
        const [from, v, damage, rocket, radius] = a
        if (!(from instanceof THREE.Vector3) || !(v instanceof THREE.Vector3) || v.length() > 70) return
        // Nobody throws from where he is not.
        if (s && (!s.player || s.player.position.distanceTo(from) > 6)) return
        grenade(ctx, { from, dir: v, speed: v.length(), exact: true, rocket: !!rocket, damage: clamp(Number(damage) || 0, 0, 400), radius: clamp(Number(radius) || 6, 1, 9), copy: true, by: s?.player ?? m, thrower: s })
      },
    },
  }
}
/** Gives a computer another gun, and says which one somebody holds. */
export function equip(ctx: Ctx, seat: { player: Player | null }, kind?: GunKind): string | null { const p = seat.player as Remote | null; if (!p || !p.track) return null; if (kind) ctx.room.arms_(p, kind); return ctx.room.nameOf(p) }
/** Everybody a blast can reach and who is moved on this screen: the own body, and the computers when this browser runs them. */
export const mineIn = (ctx: Ctx): { p: Player; m: Mob | null }[] => { const { room } = ctx, out: { p: Player; m: Mob | null }[] = []; for (const s of room.seats) { const p = s.player; if (p && !p.dead && !s.out && room.mine(s)) out.push({ p, m: (p as Remote).foe ?? null }) } return out }
