import { Vector3 } from 'three'
import type { Body, Land, Species, Stand } from './types'

// Where an animal can be hit: worked out from its place, its heading, its speed and what it does, and from nothing
// else, so that every screen and the checking machine get the same answer. The drawn legs and the drawn neck have a memory
// and a picture rate, so they are never asked. scripts of gate 1 compare the two.

export const newBody = (): Body => ({ heart: new Vector3(), half: [0, 0, 0], neck: [new Vector3(), new Vector3(), 0], trunk: [new Vector3(), new Vector3(), 0], legs: 0 })
const mix = (a: number, b: number, t: number) => a + (b - a) * t, clamp = (x: number) => Math.min(1, Math.max(0, x)), ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t) }
/** The measures belong to a red deer stag with withers of 1.28 m; other hoofed kinds are the same body in their size. */
export function shortBody(s: Species, at: Stand, land: Pick<Land, 'height'>, out: Body, size = 1): Body {
  const k = (s.withers / 1.28) * size, S = Math.sin(at.yaw), C = Math.cos(at.yaw), y0 = land.height(at.x, at.z), reach = 0.62 * k
  if (s.zones) return other(s.zones, at, land, out, size)
  // The trunk lies along the slope under its feet.
  const rise = clampTo((land.height(at.x + S * reach, at.z + C * reach) - land.height(at.x - S * reach, at.z - C * reach)) / (2 * reach), 0.5) * 0.85
  // How far each act has come. Lying down takes 3.7 s, the head goes to the ground in under one.
  const lies = at.act === 'lie' ? ease(at.since / 3.7) : at.act === 'fall' ? ease(at.since / 1.1) : 0, eats = at.act === 'graze' || at.act === 'drink' ? ease(at.since / 0.9) : 0, up = at.act === 'alert' || at.act === 'warn' ? ease(at.since / 0.3) : 0, runs = clamp((at.speed - 1.5) / 6)
  const drop = -0.56 * lies - 0.05 * eats - 0.03 * runs, put = (v: Vector3, x: number, y: number, z: number) => v.set(at.x + (x * C + z * S) * k, y0 + (y + rise * z) * k, at.z + (z * C - x * S) * k)
  put(out.heart, 0, 0.905 + drop, 0.44); out.half[0] = 0.13 * k; out.half[1] = 0.17 * k; out.half[2] = 0.2 * k
  put(out.trunk[0], 0, 0.99 + drop, -0.6); put(out.trunk[1], 0, 0.96 + drop, 0.5); out.trunk[2] = 0.23 * k
  const low = at.act === 'fall' ? lies : eats, h = mix(mix(mix(1.42, 1.5, up), 1.36, runs) + drop, 0.32, low), z = mix(mix(0.86, 0.78, up) + 0.07 * runs, 0.98, low)
  put(out.neck[0], 0, 1.04 + drop, 0.6); put(out.neck[1], 0, h, z); out.neck[2] = 0.1 * k; out.legs = (0.7 + drop) * k
  return out
}
const clampTo = (x: number, m: number) => Math.min(m, Math.max(-m, x))
/** An animal that is no deer: its own places, carried the same way. */
function other(z: NonNullable<Species['zones']>, at: Stand, land: Pick<Land, 'height'>, out: Body, k: number): Body {
  const S = Math.sin(at.yaw), C = Math.cos(at.yaw), y0 = land.height(at.x, at.z), reach = 0.62 * k, rise = clampTo((land.height(at.x + S * reach, at.z + C * reach) - land.height(at.x - S * reach, at.z - C * reach)) / (2 * reach), 0.5) * 0.85
  const lies = at.act === 'fall' ? ease(at.since / 0.9) : 0, low = Math.max(lies, at.act === 'graze' || at.act === 'drink' ? ease(at.since / 0.9) : 0), drop = -z.lies * lies, put = (v: Vector3, p: readonly number[]) => v.set(at.x + p[2]! * S * k, y0 + (p[1]! + drop + rise * p[2]!) * k, at.z + p[2]! * C * k)
  // Up on its hind legs: the trunk swings round the hips, as Walker.upright draws it.
  const T = at.act !== 'fall' && z.hip ? clamp(at.tall ?? 0) : 0; if (T > 0) {
    const turn = 1.25 * T, e = ease(T / 0.3), c = Math.cos(turn), s = Math.sin(turn), h = z.hip!, hy = mix(h[1], 1.03, e), hz = h[2] - 0.09 * e, up = (p: readonly number[]) => { const dy = p[1]! - h[1], dz = p[2]! - h[2]; return [0, hy + dy * c + dz * s, hz + dz * c - dy * s] }, n = up(z.neck[0]), a = z.neck[1], b = z.neck[0], long = Math.hypot(a[1] - b[1], a[2] - b[2])
    put(out.heart, up(z.heart)); out.half[0] = z.half[0] * k; out.half[1] = mix(z.half[1], z.half[2], T) * k; out.half[2] = mix(z.half[2], z.half[1], T) * k; put(out.trunk[0], up(z.trunk[0])); put(out.trunk[1], up(z.trunk[1])); out.trunk[2] = z.trunk[2] * k; put(out.neck[0], n); const w = mix(0.1, 0.8, e); put(out.neck[1], [0, n[1]! + Math.sin(w) * long, n[2]! + Math.cos(w) * long]); out.neck[2] = z.neck[2] * k; out.legs = z.legs * k; return out
  }
  put(out.heart, z.heart); out.half[0] = z.half[0] * k; out.half[1] = z.half[1] * k; out.half[2] = z.half[2] * k; put(out.trunk[0], z.trunk[0]); put(out.trunk[1], z.trunk[1]); out.trunk[2] = z.trunk[2] * k
  put(out.neck[0], z.neck[0]); const a = z.neck[1], b = z.low; put(out.neck[1], [0, mix(a[1], b[1] - drop, low), mix(a[2], b[2], low)]); out.neck[2] = z.neck[2] * k; out.legs = (z.legs + drop) * k; return out
}
