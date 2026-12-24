import * as THREE from 'three'

export type Vec3 = readonly [number, number, number]
export type PointLike = Vec3 | { x: number; y: number; z: number }
export type ColorLike = string | number | THREE.Color

export const TAU = Math.PI * 2

export const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const invLerp = (a: number, b: number, v: number) => clamp((v - a) / (b - a || 1))
export const remap = (v: number, a: number, b: number, c: number, d: number) => lerp(c, d, invLerp(a, b, v))
export const smooth = (t: number) => { const x = clamp(t); return x * x * (3 - 2 * x) }
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3
export const easeIn = (t: number) => clamp(t) ** 3

/** Frame-rate independent approach. Higher rate is snappier: 4 is lazy, 12 is tight, 25 is almost instant. */
export const damp = (from: number, to: number, rate: number, dt: number) => lerp(from, to, 1 - Math.exp(-rate * dt))

/** Moves a value toward a target by at most `step`. */
export const approach = (from: number, to: number, step: number) => (from < to ? Math.min(from + step, to) : Math.max(from - step, to))

/** Shortest signed difference between two angles, -PI to PI. */
export function angleDelta(from: number, to: number) {
  let d = (to - from) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return d
}
export const dampAngle = (from: number, to: number, rate: number, dt: number) => from + angleDelta(from, to) * (1 - Math.exp(-rate * dt))

/** Yaw that makes a model (forward is +Z) at `from` face `to`. */
export const yawTo = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z)

/** Unit direction for a yaw (and optional pitch, up is positive). */
export function direction(yaw: number, pitch = 0, out = new THREE.Vector3()) {
  const c = Math.cos(pitch)
  return out.set(Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c)
}

export const flatDistance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

export function toVec(p: PointLike, out = new THREE.Vector3()) {
  return Array.isArray(p) ? out.set(p[0], p[1], p[2]) : out.set((p as THREE.Vector3).x, (p as THREE.Vector3).y, (p as THREE.Vector3).z)
}

const scratchColor = new THREE.Color()
export const toColor = (c: ColorLike, out = new THREE.Color()) => (c instanceof THREE.Color ? out.copy(c) : out.set(c as string))

/** Mixes two colours. t = 0 gives a, t = 1 gives b. */
export const mix = (a: ColorLike, b: ColorLike, t: number) => toColor(a).lerp(toColor(b, scratchColor), t)
/** Lightens (amount above 0) or darkens (below 0) a colour and keeps its hue. */
export function shade(c: ColorLike, amount: number) {
  const out = toColor(c)
  const hsl = { h: 0, s: 0, l: 0 }
  out.getHSL(hsl)
  return out.setHSL(hsl.h, clamp(hsl.s * (1 - Math.max(0, amount) * 0.35)), clamp(hsl.l + amount * (amount > 0 ? 1 - hsl.l : hsl.l)))
}
export const hex = (c: ColorLike) => `#${toColor(c).getHexString()}`

/**
 * Numbers that came from our server in the middle of a run, see tape.ts. nr goes up with every one of them, salt has all of
 * them in it. Every Rng takes it in before its next number, also one that a game made for itself. So nobody can work out what
 * comes later in a run before it is there. In a room with others none ever comes.
 */
const luck = { nr: 0, salt: 0 }
const mixed = (v: number) => { v = Math.imul(v ^ (v >>> 16), 0x21f0aaad); v = Math.imul(v ^ (v >>> 15), 0x735a2d97); return (v ^ (v >>> 15)) >>> 0 }
export const stir = (v: number) => { luck.salt = mixed(luck.salt ^ (v >>> 0) ^ 0x9e3779b9); luck.nr++ }
/** A new run: nothing has come yet. */
export const settle = () => { luck.salt = 0 }

/** Seeded random numbers. The same seed gives the same sequence, up to the next number of our server. */
export class Rng {
  private s: number; private nr = luck.nr
  /** Where it stands. seed(state) goes back to it. */
  get state() { if (this.nr !== luck.nr) this.meet(); return this.s }
  constructor(seed = 1) { this.s = seed >>> 0 || 1 }
  private meet() { this.nr = luck.nr; this.s = mixed(this.s ^ luck.salt) }
  /** 0 (included) to 1 (excluded). */
  next() {
    if (this.nr !== luck.nr) this.meet()
    this.s = (this.s + 0x6d2b79f5) >>> 0
    let t = this.s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(a: number, b: number) { return a + (b - a) * this.next() }
  /** Whole number from a to b, both included. */
  int(a: number, b: number) { return Math.floor(this.range(a, b + 1)) }
  chance(p: number) { return this.next() < p }
  sign() { return this.next() < 0.5 ? -1 : 1 }
  pick<T>(list: readonly T[]): T {
    if (!list.length) throw new Error('rng.pick was given an empty list')
    return list[Math.floor(this.next() * list.length)]!
  }
  /** Picks a key with probability proportional to its value: weighted({ drone: 3, boss: 1 }). */
  weighted<K extends string>(table: Record<K, number>): K {
    const keys = Object.keys(table) as K[]
    let total = 0
    for (const k of keys) total += Math.max(0, table[k])
    let r = this.next() * total
    for (const k of keys) { r -= Math.max(0, table[k]); if (r <= 0 && table[k] > 0) return k }
    return keys[keys.length - 1]!
  }
  shuffle<T>(list: T[]) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1))
      const a = list[i]!; list[i] = list[j]!; list[j] = a
    }
    return list
  }
  seed(n: number) { this.s = n >>> 0 || 1; this.nr = luck.nr }
}

const hash2 = (x: number, y: number, seed: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/** Smooth 2D noise, -1 to 1. Features are about one unit wide, so scale the inputs. */
export function noise(x: number, y: number, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y)
  const fx = x - xi, fy = y - yi
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed)
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1
}

/** Layered noise for terrain, -1 to 1. */
export function fbm(x: number, y: number, octaves = 4, seed = 0) {
  let sum = 0, amp = 0.5, norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y, seed + i * 17) * amp
    norm += amp
    amp *= 0.5; x = x * 2.03 + 11.3; y = y * 2.03 - 7.7
  }
  return sum / norm
}

export function noise3(x: number, y: number, z: number, seed = 0) {
  const zi = Math.floor(z), f = z - zi
  const w = f * f * (3 - 2 * f)
  return lerp(noise(x, y, seed + zi * 101), noise(x, y, seed + (zi + 1) * 101), w)
}
