import * as THREE from 'three'
import type { Frame } from './bones'
import { clamp, lerp, smooth } from './poses'
import type { LegSizes } from './types'

// A beast of prey that leaps at a man. The rules say where its middle is and when it reaches him; this lays its body over the gait for the
// two seconds in which it does not walk: it sinks in front, pushes off with both hind legs, comes up with its paws ahead, stands on him, and
// is thrown off again. What it holds is told as places in the world, so its paws lie on his real chest and its teeth in his real arm.

/** Told by the rules, the same everywhere. t: seconds since it reached him, below 0 before. how: 0 not decided yet, 1 it has caught him, 2 it has missed him. side: 1 he is on its left, or it leaves to his left. free: seconds since he has pushed it off, below 0 before that. wide: metres he is beside its line, as long as it is not decided. at: t for this picture. */
export interface Maul { t: number; how: 0 | 1 | 2; side: 1 | -1; free: number; wide: number; at?: number }
/** What the picture knows of him, in the world: where the fore paws lie, where the hind paws stand, and what the teeth hold, with the way out of it. */
export interface Clutch { paws: readonly [THREE.Vector3, THREE.Vector3]; feet: readonly [THREE.Vector3, THREE.Vector3]; teeth: THREE.Vector3 }

const S = (t: number, a: number, b: number) => smooth(clamp((t - a) / (b - a))), P = new THREE.Vector3()
/** Seconds before the hit at which it gathers, pushes off and has its paws up. */
export const GATHER = -0.46, PUSH = -0.27
/** Past him, or already beside him: this leap goes into the air. */
const missed = (m: Maul, t: number) => m.how === 2 || (m.how === 0 && t > 0)
/** One rhythm for both while it has his arm: how far it swings the arm to the side, -1 to 1, quick through the middle, and how hard it pulls it up and back, 0 to 1. */
export const swing = (t: number) => Math.tanh(2.2 * Math.sin(t * 15 - 1.2)) / 0.976
export const pull = (t: number) => Math.max(0, Math.sin(t * 7.5 - 0.9)) ** 0.7
/** How much of the body is laid by this and not by the gait. */
export const hold = (m: Maul, t: number) => S(t, GATHER, PUSH + 0.03) * (missed(m, t) ? 1 - S(t, 0.2, 0.44) : m.free >= 0 ? 1 - S(m.free, 0.26, 0.52) : 1)
/** How firmly its teeth are in the arm. */
export const bites = (m: Maul, t: number) => (missed(m, t) ? 0 : S(t, -0.13, 0.03) * (m.how ? 1 : 1 - S(m.wide, 0.3, 0.55)) * (m.free >= 0 ? 1 - S(m.free, -0.02, 0.09) : 1))

/** local(): a place in the world as the animal sees it: left, up, ahead of its middle, in its own metres. size: metres of the world for one of its own. */
export function maul(f: Frame, k: LegSizes, m: Maul, t: number, size: number, c: Clutch | null, local: (v: THREE.Vector3) => THREE.Vector3) {
  const w = hold(m, t); if (w <= 0) return; const u = 1 / size, hit = m.how === 1, miss1 = missed(m, t), flat = m.how === 1 ? 1 : 1 - 0.5 * S(m.wide, 0.4, 1), off = m.free >= 0 ? m.free : -1, on = hit ? 1 : 0, mix = (a: number, b: number) => lerp(a, b, w)
  const low = S(t, GATHER, GATHER + 0.14) * (1 - S(t, PUSH, PUSH + 0.12)), up = S(t, PUSH, -0.02), down = hit ? S(t, 0.05, 0.42) : miss1 ? S(t, 0.02, 0.24) : 0, fly = off >= 0 ? S(off, 0, 0.1) * (1 - S(off, 0.24, 0.42)) : 0, away = off >= 0 ? S(off, 0, 0.22) : 0
  // Trunk. Up: 45 degrees steep, the chest at the height of his. Down with him: over him on four legs, the back low behind, all weight in front.
  const hip0 = k.hip[1], bl0 = k.blade[1], hipUp = hip0 + 0.02 * u, blUp = hipUp + (bl0 - hip0) + 0.4 * u * flat, over = on * down * (1 - away), press = over * (0.012 * Math.sin(t * 17) + 0.018 * Math.sin(t * 11.3 + 1)) * u
  let hip = lerp(hip0 - 0.03 * u * low, hipUp, up), blade = lerp(bl0 - 0.17 * u * low, blUp, up); hip = lerp(hip, hip0 - (hit ? 0.13 : 0.06) * u, down); blade = lerp(blade, hit ? bl0 - 0.02 * u : bl0 - 0.05 * u, down) + press; hip += fly * 0.16 * u; blade += fly * 0.24 * u
  const tilt = Math.atan2(blade - hip - (bl0 - hip0), k.blade[2] - k.hip[2]); f.hipY = mix(f.hipY, hip); f.bladeY = mix(f.bladeY, blade); f.pitch = mix(f.pitch, tilt * 1.05); f.hipPitch = mix(f.hipPitch, tilt * 0.8 - 0.22 * low + 0.18 * up * (1 - down))
  const jerk = bites(m, t) * over; f.roll = mix(f.roll, 0.2 * jerk * swing(t - 0.03) + 0.34 * fly * -m.side); f.hipRoll = mix(f.hipRoll, 0.2 * fly * -m.side); f.yaw = mix(f.yaw, 0.26 * jerk * swing(t - 0.02)); f.hipYaw = mix(f.hipYaw, -0.14 * jerk * swing(t - 0.06)); f.sink = mix(f.sink, (0.03 + 0.03 * pull(t)) * u * over)
  // It leans on what its paws lie on.
  if (hit && c) { const mid = P.addVectors(c.paws[0], c.paws[1]).multiplyScalar(0.5); local(mid); const lean = S(t, -0.02, 0.2) * (1 - away); f.z = mix(f.z, clamp(mid.z - k.blade[2] - 0.2 * u, -0.45 * u, 0.45 * u) * lean - 0.1 * u * jerk * pull(t)); f.x = mix(f.x, clamp(mid.x, -0.25 * u, 0.25 * u) * lean) } else { f.z = mix(f.z, 0.04 * u * up); f.x = mix(f.x, 0) }
  for (let i = 0; i < 4; i++) {
    const l = f.legs[i]!, hind = i < 2, sg = i % 2 ? -1 : 1, x0 = (hind ? k.hip[0] : k.blade[0]) * sg, z0 = hind ? k.hip[2] : k.blade[2]; let x = l.x, y = l.y, z = l.z, roll = l.roll, stands = 0, s = 0.5, fold = 0.35
    // The gait goes on below; from the push on every leg has its own way.
    const go = hind ? S(t, PUSH - 0.05, PUSH + 0.06) : S(t, GATHER + 0.06, PUSH + 0.04)
    if (hind) {
      // Both together: stretched out behind, then drawn under it, then down beside his legs.
      const push = S(t, PUSH, PUSH + 0.1), draw = S(t, -0.12, 0.16), bz = lerp(lerp(z0 + 0.12 * u, z0 - 0.42 * u, push), z0 + 0.2 * u, draw), by = lerp(lerp(0.01 * u, 0.12 * u, push), 0.26 * u, draw) + (i ? 0.03 * u : 0); x = x0 * 1.05; y = by; z = bz; roll = lerp(1.0 * push, 0.5, draw)
      if (hit && c) { const q = S(t, 0.1 + 0.05 * i, 0.3 + 0.05 * i) * (1 - S(off, 0.02 + 0.03 * i, 0.12)); local(P.copy(c.feet[i]!)); x = lerp(x, P.x, q); z = lerp(z, P.z, q); y = lerp(y, P.y + 0.05 * u * Math.sin(Math.PI * q), q); roll = lerp(roll, 0.12, q); stands = q }
      else if (miss1) { const q = S(t, 0.08, 0.26); x = lerp(x, x0 * 1.3, q); z = lerp(z, z0 + 0.12 * u, q); y = lerp(y, 0, q); roll = lerp(roll, 0, q); stands = q }
    } else {
      // Up before its chest with bent wrists, then stretched out at him.
      const reach = S(t, PUSH + 0.05, -0.03), tuck = S(t, PUSH - 0.02, PUSH + 0.1); x = lerp(x0 * 1.1, x0 * 1.45, reach); z = lerp(z0 + 0.12 * u, z0 + 0.36 * u, reach); y = lerp(lerp(0, blade - 0.42 * u, tuck), blade - 0.2 * u, reach); roll = lerp(0.9 * tuck, -0.35, reach); fold = lerp(0.9, 0.2, reach)
      if (hit && c) { const q = S(t, -0.06, 0.05) * (1 - S(off, 0, 0.09)); local(P.copy(c.paws[i - 2]!)); x = lerp(x, P.x, q); y = lerp(y, P.y, q); z = lerp(z, P.z, q); roll = lerp(roll, 0.25, q); stands = q }
      else if (miss1) { const q = S(t, 0.03 + 0.05 * (i - 2), 0.2 + 0.05 * (i - 2)); x = lerp(x, x0 * 1.35, q); z = lerp(z, z0 + 0.2 * u, q); y = lerp(y, 0, q); roll = lerp(roll, 0, q); stands = q }
    }
    // Thrown off: the legs hang and look for the ground.
    if (off >= 0) { const q = S(off, 0.03, 0.16), land = S(off, 0.26, 0.4); x = lerp(x, x0 * 1.35, q); z = lerp(z, z0 + (hind ? 0.02 : 0.16) * u, q); y = lerp(y, lerp(0.16 * u + (i % 2 ? 0.05 * u : 0), 0, land), q); roll = lerp(roll, 0.55 * (1 - land), q); stands *= 1 - q }
    const q = w * go; l.x = lerp(l.x, x, q); l.y = lerp(l.y, y, q); l.z = lerp(l.z, z, q); l.roll = lerp(l.roll, roll, q); l.yaw *= 1 - q; l.tilt *= 1 - q; l.key *= 1 - q; l.up = lerp(l.up, Math.max(0, y), q); if (q > 0.5) { l.s = stands > 0.6 ? -1 : s; l.fold = fold; l.load = stands > 0.6 ? (hind ? 0.25 : 0.55) : 0; l.hi = 1.35 }
  }
  // Head: low while it gathers, then the jaws open and at his arm. When he is gone it bites the air on his side.
  const snap = m.how !== 1 ? S(t, -0.2, -0.02) * (1 - S(t, 0.1, 0.34)) : 0, miss = m.how !== 1 ? m.side * S(m.wide, 0.3, 0.7) * S(t, -0.14, 0.02) * (1 - S(t, 0.16, 0.4)) : 0
  f.neckUp = mix(f.neckUp, lerp(lerp(0.1, -0.25, low), 0.5, up) - 0.35 * down); f.neckSide = mix(f.neckSide, 0.75 * miss); f.headYaw = mix(f.headYaw, 1.05 * miss); f.headPitch = mix(f.headPitch, lerp(0.05, 0.12, up) - 0.2 * down + 0.2 * Math.abs(miss)); f.headRoll = mix(f.headRoll, -0.4 * miss); f.neckLong = mix(f.neckLong, 1 + 0.06 * snap)
  const shut = miss1 ? S(t, 0.045, 0.085) * (1 - S(t, 0.14, 0.24) * 0.7) : 0; f.jaw = mix(f.jaw, lerp(0.16, 0.62, S(t, -0.3, -0.1)) * (1 - shut) * (1 - 0.6 * S(t, 0.25, 0.4))); f.chew *= 1 - w; for (const n of [1, 3] as const) f.ears[n] = lerp(f.ears[n], 1, w); for (const n of [0, 2] as const) f.ears[n] = lerp(f.ears[n], 1.2, w); f.tailUp = mix(f.tailUp, 0.25 * up + 0.35 * fly); f.lids = mix(f.lids, 0.12)
}
