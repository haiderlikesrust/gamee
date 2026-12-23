import { clamp, lerp, mix, shade, smooth, TAU, type ColorLike, type Vec3 } from './math'
import { RigSculpt, type Motion, type RigColors } from './rig'
import type { Ring } from './sculpt'

// The registry behind creature({ kind }), and the four-legged body most animals
// share. A kind is a drawing plus a pose. creatures.ts does the rest.

export interface CreatureColors extends RigColors { boss: boolean }
export interface CreatureDef {
  colors: { main: ColorLike; trim: ColorLike; dark: ColorLike; glow: ColorLike }
  /** Collision radius and height in metres at size 1. */
  radius: number; height: number
  /** Steps: phase per second standing still, and per metre walked. */
  gait: [number, number]
  /** The origin is the middle of the body, for things that fly or swim. */
  air?: boolean
  /** Farthest point from the origin, for culling. */
  reach?: number
  /** Where a boss grows spikes: [x, y, z, length, joint]. */
  crest?: readonly (readonly [number, number, number, number, string])[]
  /** Below 0.8 round shapes get fewer sides, for kinds with many parts. */
  fine?: number
  draw(s: RigSculpt, C: CreatureColors): void
  pose(m: Motion): void
}

export const CREATURES: Record<string, CreatureDef> = {}
/** Adds a kind of your own. Give it a drawing with joints and a pose. */
export function defineCreature(kind: string, def: CreatureDef) { CREATURES[kind] = def }

export function drawCreature(d: CreatureDef, C: RigColors, boss: boolean) {
  const s = new RigSculpt(d.fine ?? 0.8), k: CreatureColors = { ...C, boss }
  // A boss is a deeper shade of itself, so it never reads as the small one seen from close by.
  if (boss) { k.main = mix(C.main, C.dark, 0.5); k.trim = mix(C.trim, C.dark, 0.22) }
  s.paint({ rough: 0.62, bone: 'body' })
  d.draw(s, k)
  if (boss) drawCrest(s, d.crest ?? [], k)
  return { s, defs: s.defs }
}
/** Spikes with a lit root along the back of a boss. */
export function drawCrest(s: RigSculpt, points: NonNullable<CreatureDef['crest']>, C: RigColors) {
  for (const [x, y, z, size, bone] of points) {
    const l = size * 1.35, out = Math.abs(x) > 0.01 ? Math.sign(x) * l * 0.55 : 0
    s.ball([l * 0.27, l * 0.18, l * 0.27], { at: [x, y, z], color: C.glow, glow: 1.6, bone, seg: 8 })
    s.spike([x, y, z], [x + out, y + l * (out ? 0.8 : 1), z - l * 0.45], l * 0.23, { color: '#f0e2c4', rough: 0.45, bone, bend: [out * 0.15, 0, l * 0.12] })
  }
}

// ---- Four legs --------------------------------------------------------------

export interface QuadShape {
  /** Height of the body's middle, and the joints of the front and back legs. */
  y: number; front: number; back: number; x: number
  /** Trunk from back to front: [z, up from y, half width, half height]. */
  body: readonly (readonly [number, number, number, number])[]
  neck?: readonly (readonly [number, number, number, number])[]
  /** Where the neck starts and where the head turns, up from y. */
  neckAt: [number, number]; headAt: [number, number]
  /** Half widths at hip, knee and ankle. */
  leg: [number, number, number]
  /** Extra depth of the back thigh. */
  thigh?: number
  foot: 'hoof' | 'paw'
  footSize: number
  claws?: number
  tail: [number, number, number, number]
  legColor?: ColorLike; footColor?: ColorLike
}

export function drawQuad(s: RigSculpt, q: QuadShape, C: CreatureColors) {
  const { y } = q
  s.joint('body', [0, y, 0], null).joint('chest', [0, y, q.front * 0.45]).joint('neck', [0, y + q.neckAt[0], q.neckAt[1]], 'chest').joint('head', [0, y + q.headAt[0], q.headAt[1]], 'neck')
  s.joint('tail', [0, y + q.tail[0], q.tail[1]]).joint('tail2', [0, y + q.tail[2], q.tail[3]], 'tail')
  const mid = (q.front + q.back) / 2
  const skin = (z: number): Ring['bone'] => { const t = smooth((z - mid) / (q.front - mid) + 0.1); return t <= 0 ? 'body' : t >= 1 ? 'chest' : [['body', 1 - t], ['chest', t]] }
  s.loft(q.body.map(([z, dy, w, d]) => ({ at: [0, y + dy, z] as Vec3, w, d, n: 2.25, bone: skin(z) })), { color: C.main, seg: 22, shade: 0.22 })
  if (q.neck) s.loft(q.neck.map(([z, dy, w, d], i) => ({ at: [0, y + dy, z] as Vec3, w, d, bone: i ? 'neck' : 'chest' })), { color: C.main, seg: 16 })
  const hip = y - 0.04, knee = hip * 0.52, ankle = q.footSize * 0.9, [a, b, c] = q.leg, coat = q.legColor ?? C.main, foot = q.footColor ?? C.dark
  for (const [n, k, back] of [['fl', 1, 0], ['fr', -1, 0], ['bl', 1, 1], ['br', -1, 1]] as const) {
    const x = k * q.x, z = back ? q.back : q.front, p = back ? 'body' : 'chest', b1 = `${n}1`, b2 = `${n}2`, b3 = `${n}3`, deep = back ? q.thigh ?? a * 1.35 : a * 1.15
    s.joint(b1, [x, hip, z], p).joint(b2, [x, knee, z], b1).joint(b3, [x, ankle, z], b2)
    s.loft([{ at: [x * 0.82, hip + a * 0.7, z], w: a * 0.9, d: deep * 0.9, bone: [[p, 0.6], [b1, 0.4]] }, { at: [x, hip - a * 0.4, z], w: a, d: deep, bone: b1 }, { at: [x, knee + b * 0.8, z], w: b, d: b * 1.1, bone: [[b1, 0.7], [b2, 0.3]] }, { at: [x, knee - b * 0.5, z], w: b * 0.92, bone: [[b1, 0.25], [b2, 0.75]] }, { at: [x, ankle, z], w: c, bone: b2 }], { color: coat, seg: 14 })
    if (q.foot === 'hoof') s.loft([{ at: [x, 0.012, z + c * 0.25], w: c * 1.4, d: c * 1.5, n: 2.4 }, { at: [x, ankle * 0.6, z + c * 0.12], w: c * 1.25, d: c * 1.35, n: 2.4 }, { at: [x, ankle, z], w: c * 1.05 }], { color: foot, bone: b3, seg: 12, rough: 0.45 })
    else {
      const f = q.footSize
      s.loft([{ at: [x, f * 0.46, z - f * 0.35], w: f * 0.5, d: f * 0.44, n: 2.4 }, { at: [x, f * 0.45, z + f * 0.45], w: f * 0.62, d: f * 0.44, n: 2.4 }, { at: [x, f * 0.36, z + f * 1.05], w: f * 0.48, d: f * 0.32, n: 2.3 }], { color: foot, bone: b3, seg: 14 })
      if (q.claws) for (let i = -1; i <= 1; i++) s.spike([x + i * f * 0.32, f * 0.3, z + f * 1.1], [x + i * f * 0.36, f * 0.08, z + f * 1.1 + q.claws], f * 0.13, { color: '#f3e9d6', bone: b3, seg: 6 })
    }
  }
}

export interface QuadPose {
  /** Standing height of the body joint. */
  y: number
  /** Leg swing at a walk and at a run. */
  swing?: [number, number]
  /** Neck angle when it lowers its head to graze, and the head's answer. Leave out for hunters. */
  graze?: [number, number]
  wag?: number
  /** Rears up on its hind legs to strike instead of lunging. */
  rear?: number
  /** How far behind the middle the hind legs are, so they stay on the ground when it rears. */
  hind?: number
  jaw?: boolean
  bounce?: number
}
export function poseQuad(r: Motion, o: QuadPose) {
  const { m, run, at, t, hurt } = r, D = r.dead, p = r.phase, y = o.y, [sw0, sw1] = o.swing ?? [0.42, 0.85], gallop = smooth((run - 0.4) * 3), up = Math.max(0, at), wind = Math.max(0, -at) / 0.6
  const rear = (o.rear ?? 0) * Math.max(wind, up * (1 - up) * 2)
  for (let i = 0; i < 4; i++) {
    const n = LEGS[i]!, back = i > 1, off = back ? (i === 2 ? lerp(Math.PI, 2.9, gallop) : lerp(0, 3.5, gallop)) : i === 0 ? 0 : lerp(Math.PI, 0.7, gallop)
    const q = p + off, sw = Math.sin(q) * lerp(sw0, sw1, run) * m, li = Math.max(0, Math.cos(q + 0.4)) * lerp(0.7, 1.35, run) * m, tuck = back ? 0 : rear * 1.1
    // Fallen on its side: legs straight out, a little apart.
    const stiff = D * (back ? 0.25 : -0.25) * (i % 2 ? 1 : 0.4)
    r.rot(`${n}1`, (-sw + (back ? -0.12 + rear * 0.78 : 0.04) - tuck) * (1 - D) + stiff).rot(`${n}2`, ((back ? 0.24 : -0.08) + li * (back ? 0.9 : 1) + (back ? 0 : tuck * 1.2)) * (1 - D)).rot(`${n}3`, ((back ? -0.12 : 0.04) + sw * 0.6 - li * 0.3) * (1 - D))
  }
  const bob = Math.abs(Math.sin(p)) * (o.bounce ?? 0.05) * m, chew = o.graze ? r.mood(11, 0.34) * (1 - m) * (1 - D) * (1 - clamp(Math.abs(at) * 3)) : 0
  r.shift('body', 0, bob * y - D * y * 0.62 + Math.sin(rear * 0.75) * (o.hind ?? 0.45), at * 0.2 * y)
  r.rot('body', Math.sin(p + 0.6) * 0.12 * gallop - rear * 0.75 - up * 0.12, 0, D * 1.5).rot('chest', -Math.sin(p + 0.6) * 0.14 * gallop + (o.rear ? 0 : at < 0 ? -at * 0.3 : -at * 0.2))
  const look = Math.sin(t * 0.7 + r.seed) * 0.28 * (1 - m) * (1 - chew), g = o.graze
  r.rot('neck', (g ? chew * g[0] : 0) - Math.sin(p) * 0.07 * m - (o.rear ? up * 0.2 : at * 0.35) - hurt * 0.35 + D * 0.3, look).rot('head', (g ? chew * (g[1] + Math.sin(t * 5) * 0.05) : 0) + Math.sin(p + 0.5) * 0.06 * m + up * 0.35 + hurt * 0.25 + rear * 0.35, look * 0.5, Math.sin(t * 0.43 + r.seed) * 0.1 * (1 - m))
  if (o.jaw) r.rot('jaw', 0.06 + wind * 0.7 + D * 0.2)
  const w = o.wag ?? 1
  r.rot('tail', -run * 0.5 * m, Math.sin(t * 3.2 * w + r.seed) * 0.32 * w).rot('tail2', 0.05, Math.sin(t * 3.2 * w - 0.9 + r.seed) * 0.42 * w)
}
const LEGS = ['fl', 'fr', 'bl', 'br'] as const

/** Turns for a leg of a many-legged walker: raise and swing around the joint at the body. */
export const stepLeg = (r: Motion, off: number, swing: number, lift: number) => ({ sw: Math.sin(r.phase + off) * swing * r.m, up: Math.max(0, Math.cos(r.phase + off)) * lift * r.m })
export const spot = (s: RigSculpt, at: Vec3, size: Vec3, color: ColorLike, bone: string, rot: Vec3 = [0, 0, 0]) => s.ball(size, { at, rot, color, bone, seg: 14, shade: 0.1 })
export { clamp, lerp, mix, shade, smooth, TAU }
