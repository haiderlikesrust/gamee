import * as THREE from 'three'
import { clamp, toColor, toVec, type ColorLike, type Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import { decal } from './decal'
import { bits, sparks, type BitKind } from './impacts'
import { effects, type RealFx } from './smoke'
import { blastSound, sound } from './sounds'
import { luck } from './luck'
import { veil } from './veil'

// Explosions. A flash of a few hundredths, burning gas that rolls up and turns
// into dark smoke, dirt thrown in jets, a ring of dust along the ground, pieces
// that come down later and haze that hangs around for a while.

export type BlastSize = 'grenade' | 'vehicle' | 'building'
interface Plan { r: number; fire: number; heat: number; cool: number; soot: number; sootLife: number; jets: number; jet: number; ring: number; ringSpeed: number; haze: number; hazeLife: number; light: number; /** Seconds the fire lights its surroundings. */ glow: number; spark: number; scorch: number; shake: number; rise: number; smoke: ColorLike }
const PLANS: Record<BlastSize, Plan> = {
  // A hand grenade is mostly dust. The flame is gone before you can look at it.
  grenade: { r: 1.5, fire: 9, heat: 1.12, cool: 0.1, soot: 12, sootLife: 2.3, jets: 14, jet: 2, ring: 11, ringSpeed: 10, haze: 4, hazeLife: 4.2, light: 400, glow: 0.24, spark: 34, scorch: 1.7, shake: 0.7, rise: 1.1, smoke: '#504a43' },
  // Fuel: a rolling orange ball that climbs and leaves a black column.
  vehicle: { r: 2.5, fire: 22, heat: 1.24, cool: 0.4, soot: 10, sootLife: 4.4, jets: 9, jet: 2, ring: 13, ringSpeed: 14, haze: 4, hazeLife: 5, light: 1150, glow: 0.8, spark: 60, scorch: 3, shake: 1, rise: 3.6, smoke: '#322e2a' },
  building: { r: 4.6, fire: 18, heat: 1.1, cool: 0.32, soot: 22, sootLife: 6.5, jets: 13, jet: 4.4, ring: 30, ringSpeed: 26, haze: 10, hazeLife: 8, light: 1500, glow: 0.7, spark: 40, scorch: 4.6, shake: 1.3, rise: 2.4, smoke: '#6f675b' },
}
interface Rain { kind: BitKind; count: number; size: [number, number]; speed: number; color: ColorLike; trail: number }
const RAIN: Record<BlastSize, Rain[]> = {
  grenade: [{ kind: 'chip', count: 34, size: [0.02, 0.085], speed: 11, color: '#645c51', trail: 0.12 }, { kind: 'scrap', count: 5, size: [0.03, 0.07], speed: 13, color: '#5b5854', trail: 0.3 }],
  vehicle: [{ kind: 'scrap', count: 16, size: [0.05, 0.22], speed: 11, color: '#8d8a86', trail: 0.2 }, { kind: 'chip', count: 18, size: [0.02, 0.07], speed: 10, color: '#57514a', trail: 0 }, { kind: 'shard', count: 22, size: [0.02, 0.05], speed: 8, color: '#ffffff', trail: 0 }],
  building: [{ kind: 'brick', count: 42, size: [0.16, 0.27], speed: 11, color: '#85604f', trail: 0.4 }, { kind: 'chip', count: 60, size: [0.03, 0.16], speed: 12, color: '#8f887c', trail: 0.15 }, { kind: 'splinter', count: 16, size: [0.2, 0.6], speed: 8, color: '#8a6a48', trail: 0 }],
}
export interface BlastOptions {
  at: Vec3 | THREE.Vector3
  size?: BlastSize
  /** Makes one of the three bigger or smaller. */
  scale?: number
  /** Colour of the dust it throws up. Match the ground: grey street, brown field, tan desert. */
  dust?: ColorLike
  /** Colour of the flying bricks and pieces. */
  debris?: ColorLike
  sound?: boolean
  /** 0 for none. */
  shake?: number
  mark?: boolean
}
const P = new THREE.Vector3(), N = new THREE.Vector3(0, 1, 0), T = new THREE.Vector3(), C = new THREE.Color()
const near = (f: RealFx) => f.sprites.next()

/** Explosion: what you see, hear and feel. For damage use ctx.mobs.blast next to it. */
export function blastFx(ctx: Ctx, o: BlastOptions) {
  const f = effects(ctx), kind = o.size ?? 'grenade', L = PLANS[kind], Z = f.sprites, k = o.scale ?? 1, r = L.r * k, dust = o.dust ?? '#857c70'
  toVec(o.at, P)
  const x = P.x, y = P.y, z = P.z, d = P.distanceTo(f.eye), share = f.share(x, y, z), floor = f.floorAt(x, y, z, r * 2), low = floor > -1e3 && y - floor < r * 1.2, sun = f.sunAt(x, y + r, z)
  if (o.sound !== false) { blastSound(ctx, kind, P); if (d < 45) { const at = P.clone(); ctx.time.after(kind === 'grenade' ? 0.7 : 1, () => sound(ctx, 'debris-fall', { at, volume: kind === 'grenade' ? 0.6 : 1.1 })) } }
  // The shove reaches the camera with the sound, and fades with distance. fx.shake follows the player's setting.
  const shove = L.shake * (o.shake ?? 1) * clamp(1.25 - d / (r * 11 + 9)); if (shove > 0.02) ctx.fx.shake(shove)
  f.flash(T.set(x, y + r * 0.5, z), kind === 'grenade' ? '#ffb070' : '#ffa057', L.light * k * k, L.glow)
  if (low && o.mark !== false) decal(ctx, { kind: 'scorch', at: T.set(x, floor, z), normal: N, size: L.scorch * k * 2 })
  if (low && o.mark !== false && kind !== 'vehicle') decal(ctx, { kind: 'crater', at: T.set(x, floor, z), normal: N, size: L.scorch * k * 0.5, tint: C.copy(toColor(dust, C)).multiplyScalar(0.62), alpha: 0.85 })

  // What it hides from the people in the fight: the burnt gas, the smoke and the haze after it.
  const at = P.clone(), V = veil(ctx), up: [number, number] = low ? [0.1, 1] : [-1, 1]
  V.add({ at, count: L.fire, drift: { wide: r * 0.2, up: [r * 0.12, r * 0.42], out: [r * 1.7, r * 5], rise: [up[0] * r * 3 + L.rise * 0.5, r * 3 + L.rise * 0.5], drag: 3.4, lift: L.rise * 1.2, wind: 0.6, size: [r * 0.2, r * 0.36], grow: 3.4, rush: 5.5, life: [L.sootLife * 0.45, L.sootLife * 0.9], alpha: 0.85, fadeOut: 0.12, floor } })
  V.add({ at, count: L.soot, drift: { wide: 0, up: [r * 0.1, r * 0.1], out: [r * 2.2, r * 6.2], rise: [up[0] * r * 4, r * 4], drag: 3.6, lift: L.rise * 0.45, wind: 1, size: [r * 0.16, r * 0.36], grow: 4.2, rush: 4.2, life: [L.sootLife * 0.55, L.sootLife * 1.15], alpha: 0.72, fadeOut: 0.1, floor } })
  V.add({ at, count: L.haze, drift: { wide: r, up: [r * 0.2, r * 0.9], out: [1.4, 1.4], rise: [0.35, 0.35], drag: 1, lift: 0.06, wind: 1, size: [r * 0.7, r * 0.7], grow: 2.6, rush: 2, life: [L.hazeLife * 0.6, L.hazeLife * 1.2], alpha: 0.17, fadeOut: 0.2, floor } })

  // Flash: raw burning gas, two or three pictures long.
  for (let i = 0; i < 3; i++) { const s = Z.next('muzzle'); s.x = x; s.y = y + r * 0.15; s.z = z; s.frame = 8 + ((luck() * 8) | 0); s.size = r * (0.55 + i * 0.28); s.grow = 1.5; s.life = 0.05 + i * 0.022; s.heat = 1.6 - i * 0.2; s.alpha = 1; s.fadeIn = 0; s.fadeOut = 0.3; s.wind = s.swirl = 0; s.soft = r * 0.4; Z.put() }

  // Burning gas that cools to soot.
  for (let i = 0, n = Math.round(L.fire * share); i < n; i++) {
    const s = near(f), a = luck() * 6.2832, up = low ? luck() ** 0.8 : luck() * 2 - 1, q = Math.sqrt(1 - up * up), v = r * (1.7 + luck() * 3.3)
    s.x = x + Math.cos(a) * q * r * 0.2; s.y = y + up * r * 0.3 + r * 0.12; s.z = z + Math.sin(a) * q * r * 0.2; s.vx = Math.cos(a) * q * v; s.vy = up * v * 0.95 + L.rise * 0.5; s.vz = Math.sin(a) * q * v
    s.ax = Math.cos(a) * q; s.ay = up; s.az = Math.sin(a) * q; s.drag = 3.4; s.lift = L.rise * (0.9 + luck() * 0.6); s.wind = 0.6; s.swirl = 0.5 * Math.sqrt(r)
    s.size = r * (0.2 + luck() * 0.16); s.grow = 2.9 + luck() * 1.1; s.rush = 5.5; s.life = L.sootLife * (0.45 + luck() * 0.45); s.heat = L.heat * (0.8 + luck() * 0.35); s.cool = L.cool * (0.6 + luck() * 0.9); s.alpha = 0.85; s.fadeIn = 0; s.fadeOut = 0.12; s.shade = sun; s.floor = floor; s.soft = r * 0.3; s.spin = 0.5; s.color(L.smoke, 0.25); Z.put()
  }
  // Smoke that was never on fire, thrown out by the same push.
  for (let i = 0, n = Math.round(L.soot * share); i < n; i++) {
    const s = near(f), a = luck() * 6.2832, up = low ? 0.15 + luck() * 0.85 : luck() * 2 - 1, q = Math.sqrt(1 - up * up), v = r * (2.2 + luck() * 4)
    s.x = x; s.y = y + r * 0.1; s.z = z; s.vx = Math.cos(a) * q * v; s.vy = up * v; s.vz = Math.sin(a) * q * v; s.ax = Math.cos(a) * q; s.ay = up; s.az = Math.sin(a) * q
    s.drag = 3.6; s.lift = L.rise * 0.45; s.swirl = 0.35 * Math.sqrt(r); s.size = r * (0.16 + luck() * 0.2); s.grow = 4.2; s.rush = 4.2; s.life = L.sootLife * (0.55 + luck() * 0.6); s.alpha = 0.72; s.fadeIn = 0.015; s.fadeOut = 0.1; s.shade = sun; s.floor = floor; s.soft = r * 0.5; s.color(kind === 'vehicle' ? L.smoke : C.copy(toColor(dust, C)).lerp(toColor(L.smoke, C2), 0.55), 0.18); Z.put()
  }
  if (low) {
    // Jets of earth and grit, leaning outwards.
    for (let i = 0, n = Math.round(L.jets * Math.max(0.6, share)); i < n; i++) {
      const s = Z.next('dirt'), a = (i / n) * 6.2832 + luck() * 0.7, lean = i % 3 ? 0.45 + luck() * 0.85 : 0.12
      s.x = x + Math.cos(a) * r * 0.12; s.y = floor; s.z = z + Math.sin(a) * r * 0.12; s.ax = Math.cos(a) * lean; s.ay = 1; s.az = Math.sin(a) * lean; s.wind = s.swirl = 0
      s.size = L.jet * k * (0.2 + luck() * 0.16); s.grow = 3.4; s.rush = 4.6; s.life = 0.55 + luck() * 0.5 + r * 0.09; s.alpha = 1; s.fadeIn = 0; s.fadeOut = 0.22; s.shade = sun; s.soft = 0.12; s.color(C.copy(toColor(dust, C)).multiplyScalar(0.8), 0.14); Z.put()
    }
    // The shock wave lifts dust in a ring that runs outwards and slows down.
    for (let i = 0, n = Math.round(L.ring * share); i < n; i++) {
      const s = near(f), a = (i / n) * 6.2832 + luck() * 0.35, v = L.ringSpeed * Math.sqrt(k) * (0.7 + luck() * 0.6)
      s.x = x + Math.cos(a) * r * 0.5; s.z = z + Math.sin(a) * r * 0.5; s.y = floor + r * 0.16; s.vx = Math.cos(a) * v; s.vz = Math.sin(a) * v; s.vy = 0.25 + luck() * 0.6; s.ax = Math.cos(a) * 0.6; s.ay = 0.5; s.az = Math.sin(a) * 0.6
      s.drag = 3; s.lift = 0.08; s.wind = 0.5; s.swirl = 0.2; s.size = r * (0.14 + luck() * 0.1); s.grow = 4.4; s.rush = 3; s.life = 1.1 + luck() * 1.2 + r * 0.25; s.alpha = 0.34; s.fadeIn = 0.03; s.fadeOut = 0.04; s.shade = sun; s.floor = floor + r * 0.1; s.soft = r * 0.6; s.color(dust, 0.12); Z.put()
    }
  }
  // Haze that stays when everything else is over.
  for (let i = 0, n = Math.round(L.haze * share); i < n; i++) {
    const s = near(f), a = luck() * 6.2832, q = Math.sqrt(luck()) * r
    s.x = x + Math.cos(a) * q; s.y = y + r * (0.2 + luck() * 0.7); s.z = z + Math.sin(a) * q; s.vx = Math.cos(a) * 1.4; s.vz = Math.sin(a) * 1.4; s.vy = 0.35; s.ax = Math.cos(a) * 0.4; s.az = Math.sin(a) * 0.4
    s.drag = 1; s.lift = 0.06; s.size = r * 0.7; s.grow = 2.6; s.life = L.hazeLife * (0.6 + luck() * 0.6); s.alpha = 0.17; s.fadeIn = 0.12; s.fadeOut = 0.2; s.shade = sun; s.floor = floor; s.soft = r * 0.6; s.spin = 0.12; s.color(C.copy(toColor(dust, C)).lerp(toColor(L.smoke, C2), 0.25), 0.08); Z.put()
  }
  if (d > 130) return
  sparks(ctx, T.set(x, y + r * 0.2, z), N, L.spark * share, 1.1 + r * 0.28)
  const B = bits(ctx)
  let first = true
  for (const q of RAIN[kind]) for (let i = 0, n = Math.round(q.count * share); i < n; i++) {
    const a = luck() * 6.2832, up = 0.35 + luck() * 0.9, v = q.speed * Math.sqrt(k) * (0.3 + luck() * 0.9), s = q.size[0] + (q.size[1] - q.size[0]) * luck() ** 2, lead = first
    first = false
    B.add(q.kind, x + Math.cos(a) * r * 0.25, y + r * 0.15 + luck() * r * 0.3, z + Math.sin(a) * r * 0.25, {
      size: q.kind === 'shard' ? [s, s, s] : q.kind === 'brick' ? [s * (0.45 + luck() * 0.55), s, s] : s, vx: Math.cos(a) * v * 0.75, vy: up * v * 0.8, vz: Math.sin(a) * v * 0.75, spin: 12 / (1 + s * 6), life: kind === 'building' ? 14 : 8, trail: luck() < q.trail ? (kind === 'vehicle' ? '#55504a' : dust) : undefined,
      color: toColor(o.debris ?? q.color, C).multiplyScalar(0.7 + luck() * 0.55), land: s > 0.12 || lead ? (at, speed, c) => { if (c === 1 && speed > 2 && luck() < 0.5) sound(ctx, q.kind === 'scrap' ? 'hit-metal' : 'hit-concrete', { at, volume: 0.45, pitch: 0.7, vary: 0.2 }) } : undefined,
    })
  }
}
const C2 = new THREE.Color()
