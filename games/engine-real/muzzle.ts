import * as THREE from 'three'
import { toVec, type ColorLike, type Vec3 } from '../engine/math'
import type { Hit } from '../engine/physics'
import type { Ctx } from '../engine/types'
import { bits, impact, streaks, type ImpactKind, type ImpactOptions } from './impacts'
import { effects } from './smoke'
import type { RealBody } from './soldier'
import { gunSound, sound } from './sounds'
import { touched } from './touch'

// Everything around a shot: flash, barrel smoke, light on the walls, tracer,
// brass on the floor, the bullet that passes your ear. shot() does all of it.

export type GunKind = 'pistol' | 'smg' | 'rifle' | 'marksman' | 'shotgun' | 'sniper' | 'lmg' | 'launcher'
interface Look { /** Length of the flash in metres. */ flash: number; smoke: number; light: number; /** Length of the empty case, 0 when nothing is thrown out. */ brass: number; hull?: boolean; /** Every which round leaves a visible line. */ tracer: number; hit: number; pellets?: number; spread?: number }
const GUNS: Record<GunKind, Look> = {
  pistol: { flash: 0.13, smoke: 0.7, light: 16, brass: 0.021, tracer: 0, hit: 0.75 },
  smg: { flash: 0.15, smoke: 0.7, light: 18, brass: 0.021, tracer: 0, hit: 0.75 },
  rifle: { flash: 0.23, smoke: 1, light: 30, brass: 0.046, tracer: 7, hit: 1 },
  marksman: { flash: 0.28, smoke: 1.3, light: 36, brass: 0.055, tracer: 6, hit: 1.25 },
  lmg: { flash: 0.29, smoke: 1.1, light: 38, brass: 0.052, tracer: 5, hit: 1.15 },
  shotgun: { flash: 0.31, smoke: 2, light: 44, brass: 0.068, hull: true, tracer: 0, hit: 0.7, pellets: 8, spread: 0.035 },
  sniper: { flash: 0.4, smoke: 2, light: 55, brass: 0.08, tracer: 3, hit: 1.6 },
  launcher: { flash: 0.26, smoke: 3, light: 30, brass: 0, tracer: 0, hit: 0 },
}
const P = new THREE.Vector3(), D = new THREE.Vector3(), E = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(), W = new THREE.Vector3()

export interface MuzzleOptions {
  /** End of the barrel. */
  at: Vec3 | THREE.Vector3
  /** Where the barrel points. */
  dir: Vec3 | THREE.Vector3
  gun?: GunKind
  /** The gun in the player's own hands: smaller flash, so it does not hide the target. */
  own?: boolean
  /** With a silencer: smoke, but no flash and no light. */
  quiet?: boolean
}
/** Flash, light and smoke at the end of a barrel. */
export function muzzle(ctx: Ctx, o: MuzzleOptions) {
  const f = effects(ctx), g = GUNS[o.gun ?? 'rifle'], Z = f.sprites
  toVec(o.at, P); toVec(o.dir, D).normalize()
  const far = P.distanceTo(f.eye), share = f.share(P.x, P.y, P.z), k = g.flash * (o.own ? 0.68 : 1) * (0.7 + Math.random() * 0.6)
  if (far > 220) return
  // Not every round flashes the same: gas sometimes burns up inside the barrel.
  if (!o.quiet && Math.random() > (g.flash > 0.3 ? 0 : o.own ? 0.1 : 0.05)) {
    const face = Math.abs(U.copy(P).sub(f.eye).normalize().dot(D)), hot = 1.05 + Math.random() * 0.35
    const flash = (frame: number, size: number, stands: boolean, alpha: number) => { const s = Z.next('muzzle'); s.x = P.x; s.y = P.y; s.z = P.z; if (stands) { s.ax = D.x; s.ay = D.y; s.az = D.z; s.x -= D.x * size * 0.05; s.y -= D.y * size * 0.05; s.z -= D.z * size * 0.05 } s.frame = frame; s.size = size; s.grow = 1.2; s.life = 0.034 + Math.random() * 0.014; s.heat = stands ? hot : hot * 0.86; s.alpha = alpha; s.fadeIn = 0; s.fadeOut = 0.45; s.drag = 0; s.wind = 0; s.swirl = 0; s.spin = 0; s.soft = 0.03; Z.put() }
    flash((Math.random() * 8) | 0, k * 0.62, true, 1)
    if (face > 0.3 || o.own) flash(8 + ((Math.random() * 8) | 0), k * (o.own ? 0.42 : 0.46), false, 0.5 + face * 0.4)
    // In first person the light sits further ahead, or it would burn the hand that holds the gun.
    if (o.own) { const wall = ctx.physics.raycast(P, D, 3); S.copy(P).addScaledVector(D, wall ? wall.distance * 0.6 : 2.2); S.y += 0.3 } else S.copy(P).addScaledVector(D, 0.25)
    f.flash(S, '#ffb26a', g.light * (o.own ? 0.6 : 1) * (0.7 + Math.random() * 0.6), 0.075)
    if (far < 40 && Math.random() < 0.25) for (let i = 0; i < 2; i++) streaks(ctx).add(P.x, P.y, P.z, D.x * 14 + (Math.random() - 0.5) * 7, D.y * 14 + (Math.random() - 0.5) * 7, D.z * 14 + (Math.random() - 0.5) * 7, 0.05 + Math.random() * 0.1, 0.0012, 14, 4, 9.8, -1e4)
  }
  if (far > 90) return
  const sun = f.sunAt(P.x, P.y, P.z), n = Math.max(1, Math.round((o.own ? 1.6 : 2.4) * g.smoke * share))
  for (let i = 0; i < n; i++) {
    const wisp = i % 3 === 2, s = Z.next(wisp ? 'wisp' : 'smoke'), v = (1.2 + Math.random() * 3.4) * (o.own ? 0.8 : 1), a = Math.random() * 6.28
    s.x = P.x + D.x * 0.05; s.y = P.y + D.y * 0.05; s.z = P.z + D.z * 0.05; s.vx = D.x * v + Math.cos(a) * 0.35; s.vy = D.y * v + Math.random() * 0.3; s.vz = D.z * v + Math.sin(a) * 0.35
    s.size = (o.own ? 0.026 : 0.045) * Math.sqrt(g.smoke); s.grow = wisp ? 5 : 5.5; s.rush = 2.6; s.life = 0.45 + Math.random() * 0.75 * Math.sqrt(g.smoke); s.alpha = o.own ? 0.07 : 0.18; s.drag = 5; s.lift = 0.25; s.fadeIn = 0.04; s.fadeOut = 0.1; s.wind = 0.6; s.shade = sun; s.soft = 0.08; s.color('#a9a6a0'); Z.put()
  }
}

/** Empty case thrown out of a gun. dir is the barrel's direction. It flies to the right, bounces and rings. */
export function casing(ctx: Ctx, at: THREE.Vector3, dir: THREE.Vector3, o: { gun?: GunKind; ground?: ImpactKind } = {}) {
  const f = effects(ctx), g = GUNS[o.gun ?? 'rifle']
  if (!g.brass || at.distanceToSquared(f.eye) > 700) return
  W.crossVectors(dir, UP).normalize()
  // The player's own gun is drawn with a lens of its own. Through the sight of an aiming camera its brass would be as big as a bottle.
  const v = 2.7 + Math.random() * 1.3, soft = o.ground === 'dirt' || o.ground === 'snow' || o.ground === 'fabric', zoom = Math.tan((ctx.camera.fov * Math.PI) / 360) / 0.6, L = g.brass * (at.distanceToSquared(f.eye) < 1 ? 0.85 * Math.min(1, zoom) : 1), wide = g.hull ? 1 : Math.min(1.05, 0.5 / (L / 0.021) + 0.52)
  bits(ctx).add(g.hull ? 'hull' : 'brass', at.x, at.y, at.z, {
    size: [L * wide, L, L * wide], vx: W.x * v - dir.x * 0.5 + (Math.random() - 0.5) * 0.4, vy: 1.2 + Math.random() * 0.9, vz: W.z * v - dir.z * 0.5 + (Math.random() - 0.5) * 0.4, spin: 34, life: 14, color: g.hull ? '#5f2c26' : '#c4b088',
    land: (p, speed, n) => { if (n < 3 && p.distanceToSquared(f.eye) < 150) sound(ctx, g.hull ? 'hull' : soft ? 'casing-soft' : 'casing-hard', { at: p, volume: Math.min(1, speed / 3.5) * (n === 1 ? 1 : 0.5), pitch: L > 0.03 ? 0.82 : 1.1, vary: 0.1 }) },
  })
}
const UP = new THREE.Vector3(0, 1, 0)

/** Burning streak of a tracer round. Thin, fast and slightly uneven. */
export function tracer(ctx: Ctx, from: THREE.Vector3, to: THREE.Vector3, o: { color?: ColorLike } = {}) {
  const d = from.distanceTo(to)
  if (d < 12) return
  // It lights up a few metres out, so nothing long and bright hangs next to the gun.
  S.lerpVectors(from, to, 5 / d)
  ctx.fx.beam(S, to, { color: o.color ?? '#ffb066', speed: 420, length: 2.2 + Math.random() * 2, width: 0.0065, glow: 7 })
}

/** Snap and hiss of a bullet that passes the camera. Returns true when it was close. */
export function nearMiss(ctx: Ctx, from: THREE.Vector3, to: THREE.Vector3) {
  const e = effects(ctx).eye, l = U.copy(to).sub(from).length()
  if (l < 4) return false
  U.divideScalar(l); const t = W.copy(e).sub(from).dot(U)
  // A shot from right here is no near miss.
  if (t < 5 || t > l + 1.5) return false
  S.copy(from).addScaledVector(U, Math.min(t, l)); const d = S.distanceTo(e)
  if (d > 3.4) return false
  sound(ctx, 'snap', { at: S, volume: 1.15 - d * 0.22, vary: 0.12 }); if (Math.random() < 0.6) sound(ctx, 'whizz', { at: S, volume: 1 - d * 0.2, vary: 0.2 })
  if (d < 1.1) ctx.fx.shake(0.1)
  return true
}

export interface ShotOptions extends MuzzleOptions {
  /** Point the bullet flies to when it hits nothing you know of. Default: 120 m ahead. */
  to?: Vec3 | THREE.Vector3
  /** Result of ctx.physics.raycast. Leave it out and shot() looks for itself. null means it hit nothing. */
  hit?: Hit | null
  /** Collider owner that cannot be hit, usually the shooter. */
  by?: unknown
  /** What was hit. Default: the collider's tag when it is a surface or kind name, else concrete. */
  kind?: ImpactKind
  /** Or its surface name, material or mesh. */
  on?: ImpactOptions['on']
  /** Where the empty case leaves the gun. Default: 35 cm behind the muzzle. false throws none. */
  eject?: THREE.Vector3 | false
  /** false for a pellet or a second barrel that makes no sound of its own. */
  sound?: boolean
}
let rounds = 0
/** A whole shot in one call. It shows and sounds; damage stays with the game. Returns what was hit. */
export function shot(ctx: Ctx, o: ShotOptions): Hit | null {
  const gun = o.gun ?? 'rifle', g = GUNS[gun]
  const from = toVec(o.at, A), dir = toVec(o.dir, B).normalize()
  muzzle(ctx, o)
  if (o.sound !== false) gunSound(ctx, gun, o.own ? undefined : from, { quiet: o.quiet })
  if (o.eject !== false) casing(ctx, o.eject ?? E.copy(from).addScaledVector(dir, -0.35), dir, { gun })
  if (gun === 'launcher') return null
  let first: Hit | null = null
  for (let i = 0, n = g.pellets ?? 1; i < n; i++) {
    F.copy(dir); if (g.spread) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * g.spread; F.x += Math.cos(a) * r; F.y += Math.sin(a) * r; F.z += Math.sin(a * 1.7) * r * 0.7; F.normalize() }
    const hit = o.hit !== undefined ? o.hit : ctx.physics.raycast(from, F, 160, { layers: ['world', 'prop', 'enemy', 'player'], ignore: o.by })
    if (!i) first = hit
    if (hit && (i === 0 || o.hit === undefined)) { E.copy(hit.point); const living = hit.collider.layer === 'enemy' || hit.collider.layer === 'player', what = touched(hit); if (living) (hit.owner as { body?: { surface?: RealBody['surface'] } } | null)?.body?.surface?.(hit.point, F, E); impact(ctx, { at: E, normal: living ? N.copy(F).negate() : hit.normal, kind: o.kind ?? what.kind, on: o.on ?? (living ? undefined : what.on), size: g.hit, mark: !living && hit.collider.layer === 'world', sound: i < 2 }) } else if (o.to) toVec(o.to, E); else E.copy(from).addScaledVector(F, 120)
    if (!i) { if (g.tracer && !o.quiet && ++rounds % g.tracer === 0) tracer(ctx, from, E); if (!o.own) nearMiss(ctx, from, E) }
  }
  return first
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), F = new THREE.Vector3(), N = new THREE.Vector3()
