import * as THREE from 'three'
import { tape } from './tape'
import { angleDelta, clamp, lerp, Rng, shade, smooth, TAU, toColor, type ColorLike, type Vec3 } from './math'
import { clayMaterial, type ClayMaterial } from './materials'
import { MORE_CLIPS } from './clips'
import './looks'
import type { LookName } from './looks'
import { covered, drawLook, drawWear, LOOKS, type Wear } from './looks-kit'
import type { Weapon } from './models'
import { RigSculpt } from './rig'
import { Sculpt, type BoneRef, type Ring } from './sculpt'
import { STANCES, type StancePose } from './weapons-kit'

// People, robots and golems. One smooth skinned mesh per character (one draw
// call), one shared skeleton layout, and animation that is computed, not loaded.
// Every look can play every clip.

const J = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'] as const
export type JointName = (typeof J)[number]
const JI = Object.fromEntries(J.map((n, i) => [n, i])) as Record<JointName, number>
const ROOT = J.length * 3
const N = ROOT + 3

type BaseLook = 'trooper' | 'mech' | 'warrior' | 'knight' | 'adventurer' | 'racer' | 'raider' | 'golem' | 'skeleton'
export type Look = BaseLook | LookName | (string & {})

export interface HumanoidColors { main?: ColorLike; trim?: ColorLike; dark?: ColorLike; skin?: ColorLike; hair?: ColorLike; glow?: ColorLike; metal?: ColorLike; cloth?: ColorLike }

export interface HumanoidOptions {
  look?: Look
  /** Metres, head to toe. */
  height?: number
  /** How many heads tall. 3 is cute, 5 is heroic, 7 is realistic. */
  heads?: number
  /** 0.7 slim to 1.7 massive. */
  bulk?: number
  colors?: HumanoidColors
  /** Colour for a cloth cape, or false. */
  cape?: ColorLike | false
  scarf?: ColorLike | false
  head?: 'robot' | 'face' | 'helmet' | 'knight' | 'horned' | 'skull' | 'golem'
  hair?: 'none' | 'short' | 'topknot' | 'long' | 'cap'
  beard?: boolean
  pack?: boolean
  /** Hats, glasses, backpacks: ['strawhat', { item: 'apron', color: '#fff' }]. Replaces what the look wears. */
  wear?: readonly Wear[]
}

interface Dim { H: number; k: number; head: number; hipY: number; kneeY: number; ankle: number; spineY: number; chestY: number; neckY: number; headY: number; shY: number; shX: number; hipX: number; up: number; lo: number; T: number }

const PRESET: Record<BaseLook, Required<Pick<HumanoidOptions, 'height' | 'heads' | 'bulk' | 'head' | 'hair' | 'beard' | 'pack'>> & { colors: HumanoidColors; cape?: ColorLike; scarf?: ColorLike }> = {
  trooper: { height: 1.8, heads: 4.6, bulk: 1, head: 'robot', hair: 'none', beard: false, pack: true, colors: { main: '#f1dfc6', trim: '#2f8f86', dark: '#34363f', glow: '#ff9a2e' } },
  mech: { height: 4.2, heads: 6.4, bulk: 1.65, head: 'robot', hair: 'none', beard: false, pack: true, colors: { main: '#e9d3b4', trim: '#8f3d34', dark: '#2f3038', glow: '#ff5a2e' } },
  warrior: { height: 1.9, heads: 5.2, bulk: 1.3, head: 'face', hair: 'topknot', beard: true, pack: false, cape: '#a8342c', colors: { main: '#6b4530', trim: '#c99a4a', dark: '#38261f', skin: '#c98d68', hair: '#4a2f22', cloth: '#7a4a35', glow: '#ff9a2e', metal: '#b9bec7' } },
  knight: { height: 1.9, heads: 5, bulk: 1.15, head: 'knight', hair: 'none', beard: false, pack: false, cape: '#3d5a9e', colors: { main: '#b9c1cd', trim: '#d9ab4e', dark: '#3a4152', glow: '#6fd0ff', metal: '#c9ced6', cloth: '#3d5a9e' } },
  adventurer: { height: 1.55, heads: 3.6, bulk: 0.92, head: 'face', hair: 'cap', beard: false, pack: true, scarf: '#d8432f', colors: { main: '#f4ecdd', trim: '#d8432f', dark: '#7a4a2f', skin: '#f0b98f', hair: '#5a3521', cloth: '#6c8a3e', glow: '#ffcf4a' } },
  racer: { height: 1.4, heads: 3.3, bulk: 0.95, head: 'helmet', hair: 'none', beard: false, pack: false, scarf: '#d8432f', colors: { main: '#f6b52c', trim: '#fbf3e4', dark: '#4b3426', skin: '#a56a45', cloth: '#f6b52c', glow: '#39d5f0' } },
  raider: { height: 1.8, heads: 4.8, bulk: 1.15, head: 'horned', hair: 'none', beard: false, pack: false, colors: { main: '#59606f', trim: '#a06a3c', dark: '#2e2a33', skin: '#7d8a94', cloth: '#4b3d58', glow: '#7fe0ff', metal: '#8d96a5' } },
  golem: { height: 5.2, heads: 6, bulk: 1.7, head: 'golem', hair: 'none', beard: false, pack: false, colors: { main: '#77707f', trim: '#918a9a', dark: '#4a4453', glow: '#ff9a3c' } },
  skeleton: { height: 1.75, heads: 4.7, bulk: 0.9, head: 'skull', hair: 'none', beard: false, pack: false, colors: { main: '#e8e0cd', trim: '#7d5a3a', dark: '#3b3340', glow: '#7dffb0', cloth: '#55405e' } },
}

function dims(o: { height: number; heads: number; bulk: number; look: Look }): Dim {
  const H = o.height, head = H / o.heads, body = H - head, golem = o.look === 'golem'
  const hipY = body * (golem ? 0.42 : o.look === 'mech' ? 0.5 : 0.5), T = body - hipY, b = 0.55 + o.bulk * 0.45
  return { H, k: H / 1.8, head, hipY, kneeY: hipY * 0.53, ankle: H * 0.05, spineY: hipY + T * 0.14, chestY: hipY + T * 0.42, neckY: hipY + T * 0.92, headY: hipY + T * 1.0, shY: hipY + T * 0.8, shX: H * 0.128 * b * (golem ? 1.5 : 1.06), hipX: H * 0.058 * b * (golem ? 1.35 : 1), up: H * (golem ? 0.2 : 0.155), lo: H * (golem ? 0.2 : 0.145), T }
}

const bonePos = (d: Dim): Record<JointName, { parent: JointName | null; at: Vec3 }> => ({
  hips: { parent: null, at: [0, d.hipY, 0] },
  spine: { parent: 'hips', at: [0, d.spineY - d.hipY, 0] },
  chest: { parent: 'spine', at: [0, d.chestY - d.spineY, 0] },
  neck: { parent: 'chest', at: [0, d.neckY - d.chestY, 0] },
  head: { parent: 'neck', at: [0, d.headY - d.neckY, 0] },
  armL: { parent: 'chest', at: [d.shX, d.shY - d.chestY, 0] }, foreL: { parent: 'armL', at: [0, -d.up, 0] }, handL: { parent: 'foreL', at: [0, -d.lo, 0] },
  armR: { parent: 'chest', at: [-d.shX, d.shY - d.chestY, 0] }, foreR: { parent: 'armR', at: [0, -d.up, 0] }, handR: { parent: 'foreR', at: [0, -d.lo, 0] },
  legL: { parent: 'hips', at: [d.hipX, 0, 0] }, shinL: { parent: 'legL', at: [0, d.kneeY - d.hipY, 0] }, footL: { parent: 'shinL', at: [0, d.ankle - d.kneeY, 0] },
  legR: { parent: 'hips', at: [-d.hipX, 0, 0] }, shinR: { parent: 'legR', at: [0, d.kneeY - d.hipY, 0] }, footR: { parent: 'shinR', at: [0, d.ankle - d.kneeY, 0] },
})

// ---- Bodies -----------------------------------------------------------------

function drawHumanoid(s: Sculpt, d: Dim, o: Required<Pick<HumanoidOptions, 'look' | 'bulk' | 'head' | 'hair' | 'beard' | 'pack'>>, C: Required<HumanoidColors>) {
  const { H, T } = d, b = o.bulk, robot = o.look === 'trooper' || o.look === 'mech', bony = o.look === 'skeleton', armor = robot || o.look === 'knight'
  const wide = d.shX, skin = C.skin
  const blend = (a: string, c: string, t: number): BoneRef => [[a, 1 - t], [c, t]]
  const r = (v: number) => v * H * (0.45 + b * 0.55)

  // Torso, one smooth skin from hips to neck.
  const torsoCol = robot || bony ? C.dark : o.look === 'warrior' ? skin : o.look === 'adventurer' ? C.main : o.look === 'racer' ? C.main : C.cloth
  const slim = bony ? 0.55 : 1
  const torso: Ring[] = [
    { at: [0, d.hipY - T * 0.1, 0], w: r(0.078), d: r(0.066), n: 2.4, bone: 'hips' },
    { at: [0, d.hipY + T * 0.04, 0], w: r(0.093) * lerp(slim, 1, 0.5), d: r(0.076), n: 2.4, bone: 'hips' },
    { at: [0, d.spineY + T * 0.04, 0], w: r(0.084) * slim, d: r(0.067) * slim, n: 2.3, bone: blend('hips', 'spine', 0.6) },
    { at: [0, d.chestY - T * 0.04, 0.004 * H], w: r(0.092) * slim, d: r(0.07) * slim, n: 2.3, bone: blend('spine', 'chest', 0.5) },
    { at: [0, d.chestY + T * 0.16, 0.008 * H], w: Math.max(r(0.112), wide * 0.84) * lerp(slim, 1, 0.4), d: r(0.083) * lerp(slim, 1, 0.4), n: 2.5, bone: 'chest' },
    { at: [0, d.shY + T * 0.0, 0], w: wide * 0.97, d: r(0.074), n: 2.3, bone: 'chest' },
    { at: [0, d.shY + T * 0.09, -0.004 * H], w: wide * 0.62, d: r(0.056), n: 2.1, bone: 'chest' },
    { at: [0, d.neckY + T * 0.02, 0], w: r(0.036), d: r(0.036), bone: blend('chest', 'neck', 0.6) },
    { at: [0, d.headY + T * 0.05, 0], w: r(0.033), d: r(0.033), bone: 'neck' },
  ]
  s.loft(torso, { color: torsoCol, seg: 20 })

  if (bony) {
    s.paint({ color: C.main })
    for (let i = 0; i < 4; i++) { const y = d.chestY + T * (0.04 + i * 0.1), q = wide * (0.72 + i * 0.05); s.torus(q, H * 0.011, { at: [0, y, H * 0.006], scale: [1, 1, 0.74], color: C.main, bone: 'chest' }) }
    s.box([H * 0.03, T * 0.42, H * 0.022], { at: [0, d.chestY + T * 0.2, r(0.078)], color: C.main, bone: 'chest', round: H * 0.008 })
    s.ball([r(0.09), T * 0.09, r(0.07)], { at: [0, d.hipY + T * 0.02, 0], color: C.main, bone: 'hips' })
    s.tube([[-wide, d.shY + T * 0.05, 0.01], [0, d.shY + T * 0.02, r(0.07)], [wide, d.shY + T * 0.05, 0.01]], H * 0.012, { color: C.main, bone: 'chest' })
  }
  if (armor) {
    const m = o.look === 'knight' ? { metal: 0.55, rough: 0.38 } : { rough: 0.55 }
    s.loft([
      { at: [0, d.chestY - T * 0.0, r(0.012)], w: r(0.1), d: r(0.079), n: 3 }, { at: [0, d.chestY + T * 0.08, r(0.014)], w: Math.max(r(0.122), wide * 0.86), d: r(0.098), n: 3 },
      { at: [0, d.chestY + T * 0.24, r(0.012)], w: Math.max(r(0.128), wide * 0.93), d: r(0.102), n: 3 }, { at: [0, d.shY + T * 0.03, r(0.004)], w: wide * 0.86, d: r(0.086), n: 2.8 }, { at: [0, d.shY + T * 0.1, 0], w: wide * 0.55, d: r(0.064), n: 2.4 },
    ], { color: C.main, bone: 'chest', seg: 22, ...m })
    s.torus(r(0.058), r(0.017), { at: [0, d.shY + T * 0.12, 0], color: C.trim, bone: 'chest', ...m })
    if (robot) {
      for (let i = 0; i < 3; i++) s.capsule(H * 0.0075, H * 0.042, { at: [(i - 1) * H * 0.022, d.chestY + T * 0.22, r(0.112)], rot: [-0.05, 0, 0], color: C.glow, glow: 3, bone: 'chest', seg: 8 })
      s.box([H * 0.082, H * 0.058, H * 0.016], { at: [0, d.chestY + T * 0.22, r(0.107)], color: C.dark, bone: 'chest', round: H * 0.0075 })
      for (let i = 0; i < 3; i++) s.torus(r(0.078 + i * 0.004), r(0.013), { at: [0, d.spineY - T * 0.02 + i * T * 0.09, 0], scale: [1, 1, 0.84], color: shade(C.dark, 0.08), bone: i === 0 ? 'hips' : 'spine' })
    } else {
      s.loft([{ at: [0, d.chestY + T * 0.05, r(0.1)], w: r(0.012), d: r(0.02), n: 3 }, { at: [0, d.shY - T * 0.02, r(0.098)], w: r(0.018), d: r(0.02), n: 3 }], { color: C.trim, bone: 'chest', seg: 10, ...m })
      s.loft([{ at: [0, d.hipY - T * 0.32, 0], w: r(0.128), d: r(0.1), n: 2.6 }, { at: [0, d.hipY + T * 0.05, 0], w: r(0.1), d: r(0.082), n: 2.6 }], { color: C.cloth, bone: 'hips', open: true, seg: 20 })
    }
    s.loft([{ at: [0, d.hipY - T * 0.14, 0], w: r(0.074), d: r(0.066), n: 2.8 }, { at: [0, d.hipY - T * 0.02, 0], w: r(0.1), d: r(0.084), n: 2.8 }, { at: [0, d.hipY + T * 0.08, 0], w: r(0.095), d: r(0.078), n: 2.8 }], { color: C.trim, bone: 'hips', seg: 20, ...m })
  }
  if (o.look === 'warrior' || o.look === 'raider' || bony) {
    // Belt, buckle, hanging cloth and a strap across the chest.
    s.torus(r(0.092), r(0.017), { at: [0, d.hipY + T * 0.06, 0], scale: [1, 1.5, 0.84], color: C.dark, bone: 'hips' })
    s.ball([r(0.03), r(0.03), r(0.014)], { at: [0, d.hipY + T * 0.06, r(0.085)], color: C.trim, metal: 0.6, rough: 0.35, bone: 'hips' })
    for (const [x, z, sz] of [[0, 0.066, 1], [0.062, 0.04, 0.8], [-0.062, 0.04, 0.8], [0, -0.066, 1], [0.062, -0.042, 0.8], [-0.062, -0.042, 0.8]] as const) s.loft([{ at: [r(x), d.hipY + T * 0.05, r(z)], w: r(0.044), d: r(0.014), n: 3 }, { at: [r(x) * 1.1, d.hipY - T * 0.2, r(z) * 1.18], w: r(0.05), d: r(0.012), n: 3 }, { at: [r(x) * 1.15, d.hipY - T * 0.38 * sz, r(z) * 1.2], w: r(0.032), d: r(0.01), n: 3 }], { color: Math.abs(x) > 0 ? C.main : C.cloth, bone: 'hips', seg: 12 })
    if (o.look !== 'skeleton') s.loft([{ at: [wide * 0.72, d.shY + T * 0.07, -r(0.03)], w: r(0.02), d: r(0.03), n: 3 }, { at: [wide * 0.55, d.shY + T * 0.02, r(0.075)], w: r(0.022), d: r(0.014), n: 3 }, { at: [0, d.chestY + T * 0.16, r(0.092)], w: r(0.022), d: r(0.014), n: 3 }, { at: [-r(0.085), d.chestY - T * 0.1, r(0.052)], w: r(0.022), d: r(0.016), n: 3 }], { color: C.dark, bone: 'chest', seg: 10 })
  }
  if (o.look === 'warrior') {
    s.mirror((q) => s.ball([r(0.052), r(0.034), r(0.026)], { at: [q * r(0.052), d.chestY + T * 0.25, r(0.076)], color: skin, bone: 'chest' }))
    for (let i = 0; i < 9; i++) { const a = -0.5 + (i / 8) * (Math.PI + 1); s.puff([r(0.085), r(0.075), r(0.085)], { at: [Math.cos(a) * wide * 0.92, d.shY + T * 0.09, -Math.sin(a) * r(0.045) - r(0.012)], seed: i + 1, color: i % 2 ? '#cbbfae' : '#b8aa97', bone: 'chest', detail: 2 }) }
    s.ball([r(0.024), r(0.024), r(0.014)], { at: [-wide * 0.5, d.shY + T * 0.05, r(0.072)], color: C.trim, metal: 0.6, rough: 0.35, bone: 'chest' })
  }
  if (o.look === 'adventurer') {
    s.loft([{ at: [0, d.hipY - T * 0.12, 0], w: r(0.084), d: r(0.073), n: 2.5 }, { at: [0, d.hipY + T * 0.1, 0], w: r(0.1), d: r(0.083), n: 2.5 }, { at: [0, d.hipY + T * 0.18, 0], w: r(0.09), d: r(0.075), n: 2.5 }], { color: C.cloth, bone: 'hips', seg: 18 })
    s.torus(r(0.092), r(0.012), { at: [0, d.hipY + T * 0.2, 0], scale: [1, 1.4, 0.84], color: C.dark, bone: 'hips' }); s.box([r(0.036), r(0.03), r(0.012)], { at: [0, d.hipY + T * 0.2, r(0.084)], color: C.glow, metal: 0.5, rough: 0.4, bone: 'hips', round: r(0.006) })
    s.mirror((q) => s.loft([{ at: [q * wide * 0.6, d.shY + T * 0.08, -r(0.04)], w: r(0.016), d: r(0.02), n: 3 }, { at: [q * wide * 0.62, d.shY, r(0.07)], w: r(0.017), d: r(0.012), n: 3 }, { at: [q * wide * 0.58, d.chestY, r(0.062)], w: r(0.016), d: r(0.012), n: 3 }], { color: C.dark, bone: 'chest', seg: 8 }))
  }
  if (o.look === 'racer') { s.loft([{ at: [0, d.chestY - T * 0.1, r(0.066)], w: r(0.035), d: r(0.016), n: 3 }, { at: [0, d.shY, r(0.07)], w: r(0.05), d: r(0.016), n: 3 }], { color: C.trim, bone: 'chest', seg: 10 }); s.torus(r(0.092), r(0.013), { at: [0, d.hipY + T * 0.08, 0], scale: [1, 1.4, 0.84], color: C.dark, bone: 'hips' }) }
  if (o.pack) {
    if (robot) { s.box([r(0.15), T * 0.42, r(0.075)], { at: [0, d.chestY + T * 0.2, -r(0.118)], color: C.trim, bone: 'chest', round: r(0.026) }); s.mirror((q) => { s.capsule(r(0.028), T * 0.44, { at: [q * r(0.066), d.chestY + T * 0.2, -r(0.155)], color: C.main, bone: 'chest', seg: 12 }); s.cylinder(r(0.017), r(0.017), r(0.012), { at: [q * r(0.066), d.chestY - T * 0.04, -r(0.155)], color: C.glow, glow: 3, bone: 'chest', seg: 10 }) }) }
    else { s.box([r(0.17), T * 0.46, r(0.09)], { at: [0, d.chestY + T * 0.12, -r(0.115)], color: C.dark, bone: 'chest', round: r(0.034), seg: 2 }); s.box([r(0.18), T * 0.17, r(0.1)], { at: [0, d.chestY + T * 0.28, -r(0.118)], color: shade(C.dark, 0.12), bone: 'chest', round: r(0.03) }); s.capsule(r(0.034), r(0.22), { at: [0, d.shY + T * 0.1, -r(0.115)], rot: [0, 0, Math.PI / 2], color: '#e2d3b4', bone: 'chest', seg: 12 }); s.box([r(0.03), r(0.034), r(0.012)], { at: [0, d.chestY + T * 0.2, -r(0.168)], color: C.glow, metal: 0.4, bone: 'chest', round: r(0.006) }) }
  }

  // Arms.
  s.mirror((q) => {
    const A = q > 0 ? 'armL' : 'armR', F = q > 0 ? 'foreL' : 'foreR', h = q > 0 ? 'handL' : 'handR', x = q * wide, el = d.shY - d.up, wr = el - d.lo
    const armCol = robot || bony ? C.dark : o.look === 'warrior' ? skin : o.look === 'adventurer' ? skin : o.look === 'racer' ? C.main : C.cloth, thin = robot ? 0.8 : bony ? 0.42 : 1
    s.loft([
      { at: [x - q * r(0.012), d.shY + r(0.03), 0], w: r(0.03) * thin, bone: blend('chest', A, 0.7) }, { at: [x, d.shY - r(0.008), 0], w: r(0.05) * thin, bone: A }, { at: [x, lerp(d.shY, el, 0.45), r(0.004)], w: r(0.047) * thin, d: r(0.05) * thin, bone: A },
      { at: [x, lerp(d.shY, el, 0.85), 0], w: r(0.037) * thin, bone: blend(A, F, 0.25) }, { at: [x, el - r(0.008), 0], w: r(0.036) * thin, bone: blend(A, F, 0.65) }, { at: [x, lerp(el, wr, 0.32), 0], w: r(0.042) * thin, bone: F }, { at: [x, lerp(el, wr, 0.95), 0], w: r(0.028) * thin, bone: F },
    ], { color: armCol, seg: 14 })
    if (o.look === 'adventurer') { s.loft([{ at: [x, d.shY + r(0.036), 0], w: r(0.04), bone: A }, { at: [x, d.shY, 0], w: r(0.058), bone: A }, { at: [x, lerp(d.shY, el, 0.62), 0], w: r(0.058), bone: A }, { at: [x, lerp(d.shY, el, 0.7), 0], w: r(0.05), bone: A }], { color: C.main, seg: 14 }); s.torus(r(0.034), r(0.012), { at: [x, wr + r(0.03), 0], color: C.dark, bone: F }) }
    if (robot || o.look === 'knight') {
      const m = robot ? { rough: 0.55 } : { metal: 0.55, rough: 0.38 }
      s.ball([r(0.075), r(0.068), r(0.074)], { at: [x + q * r(0.016), d.shY + r(0.014), 0], color: robot ? C.trim : C.main, bone: blend('chest', A, 0.75), seg: 18, ...m })
      s.torus(r(0.066), r(0.011), { at: [x + q * r(0.02), d.shY - r(0.014), 0], rot: [0, 0, q * 0.25], color: robot ? C.main : C.trim, bone: blend('chest', A, 0.8), ...m })
      s.loft([{ at: [x, el - r(0.018), 0], w: r(0.046), n: 2.5 }, { at: [x, lerp(el, wr, 0.35), 0], w: r(0.058), n: 2.7 }, { at: [x, lerp(el, wr, 0.8), 0], w: r(0.053), n: 2.7 }], { color: C.main, bone: F, seg: 16, ...m })
      s.loft([{ at: [x, lerp(el, wr, 0.74), 0], w: r(0.056), n: 2.6 }, { at: [x, lerp(el, wr, 0.97), 0], w: r(0.06), n: 2.6 }], { color: C.trim, bone: F, seg: 16, ...m })
      s.ball(r(0.042), { at: [x, el, -r(0.004)], color: C.dark, bone: F })
    }
    if (o.look === 'warrior' || o.look === 'raider') { s.loft([{ at: [x, lerp(el, wr, 0.2), 0], w: r(0.047) }, { at: [x, lerp(el, wr, 0.55), 0], w: r(0.046) }, { at: [x, lerp(el, wr, 0.92), 0], w: r(0.038) }], { color: C.dark, bone: F, seg: 14 }); for (const t of [0.3, 0.75]) s.torus(r(0.045 - t * 0.008), r(0.007), { at: [x, lerp(el, wr, t), 0], color: C.trim, metal: 0.6, rough: 0.4, bone: F }) }
    if (o.look === 'raider') s.loft([{ at: [x + q * r(0.03), d.shY + r(0.055), 0], w: r(0.05), d: r(0.06) }, { at: [x + q * r(0.02), d.shY - r(0.01), 0], w: r(0.076), d: r(0.078) }, { at: [x + q * r(0.018), d.shY - r(0.035), 0], w: r(0.07), d: r(0.074) }], { color: C.trim, bone: blend('chest', A, 0.7), seg: 14 })
    if (o.look === 'racer') s.torus(r(0.04), r(0.014), { at: [x, wr + r(0.02), 0], color: C.trim, bone: F })
    // Big readable hands, half closed.
    const hc = robot || o.look === 'knight' || o.look === 'racer' ? C.dark : bony ? C.main : skin, hs = r(0.047) * (o.look === 'adventurer' || o.look === 'racer' ? 1.15 : 1)
    s.ball([hs * 0.72, hs * 0.95, hs * 0.95], { at: [x, wr - hs * 0.62, hs * 0.08], color: hc, bone: h, seg: 14 })
    for (let i = 0; i < 4; i++) s.capsule(hs * 0.25, hs * 1.0, { at: [x - q * hs * 0.12, wr - hs * 1.28, (i - 1.5) * hs * 0.42 + hs * 0.05], rot: [0, 0, q * 0.6], color: shade(hc, 0.03), bone: h, seg: 8 })
    s.capsule(hs * 0.27, hs * 1.05, { at: [x - q * hs * 0.34, wr - hs * 0.62, hs * 0.86], rot: [0.7, 0, q * 0.35], color: shade(hc, 0.03), bone: h, seg: 8 })
  })

  // Legs.
  s.mirror((q) => {
    const L = q > 0 ? 'legL' : 'legR', S = q > 0 ? 'shinL' : 'shinR', F = q > 0 ? 'footL' : 'footR', x = q * d.hipX, legCol = robot || bony ? C.dark : o.look === 'racer' ? C.main : o.look === 'adventurer' ? C.cloth : o.look === 'warrior' ? C.dark : C.cloth, thin = robot ? 0.8 : bony ? 0.42 : 1
    s.loft([
      { at: [x * 0.96, d.hipY + r(0.01), 0], w: r(0.052) * thin, d: r(0.062) * thin, bone: blend('hips', L, 0.5) }, { at: [x, lerp(d.hipY, d.kneeY, 0.25), 0], w: r(0.062) * thin, d: r(0.066) * thin, bone: L }, { at: [x, lerp(d.hipY, d.kneeY, 0.82), r(0.003)], w: r(0.046) * thin, bone: blend(L, S, 0.2) },
      { at: [x, d.kneeY - r(0.008), r(0.004)], w: r(0.043) * thin, bone: blend(L, S, 0.6) }, { at: [x, lerp(d.kneeY, d.ankle, 0.34), -r(0.007)], w: r(0.047) * thin, bone: S }, { at: [x, lerp(d.kneeY, d.ankle, 0.95), 0], w: r(0.031) * thin, bone: S },
    ], { color: legCol, seg: 14 })
    if (o.look === 'adventurer') { s.loft([{ at: [x, d.kneeY + r(0.03), 0], w: r(0.055), bone: blend(L, S, 0.3) }, { at: [x, d.kneeY - r(0.012), 0], w: r(0.062), bone: S }, { at: [x, d.kneeY - r(0.03), 0], w: r(0.058), bone: S }], { color: shade(C.cloth, 0.08), seg: 14 }); s.loft([{ at: [x, d.kneeY - r(0.03), 0], w: r(0.038), bone: S }, { at: [x, d.ankle, 0], w: r(0.032), bone: S }], { color: skin, seg: 12 }) }
    if (robot || o.look === 'knight') {
      const m = robot ? { rough: 0.55 } : { metal: 0.55, rough: 0.38 }
      s.loft([{ at: [x + q * r(0.006), lerp(d.hipY, d.kneeY, 0.1), r(0.004)], w: r(0.058), d: r(0.064), n: 2.6 }, { at: [x + q * r(0.006), lerp(d.hipY, d.kneeY, 0.5), r(0.006)], w: r(0.066), d: r(0.07), n: 2.7 }, { at: [x, lerp(d.hipY, d.kneeY, 0.78), r(0.005)], w: r(0.053), d: r(0.057), n: 2.6 }], { color: C.main, bone: L, seg: 16, ...m })
      s.ball([r(0.048), r(0.05), r(0.044)], { at: [x, d.kneeY, r(0.022)], color: C.trim, bone: blend(L, S, 0.5), seg: 14, ...m })
      s.loft([{ at: [x, d.kneeY - r(0.035), r(0.002)], w: r(0.05), d: r(0.054), n: 2.6 }, { at: [x, lerp(d.kneeY, d.ankle, 0.45), -r(0.003)], w: r(0.06), d: r(0.064), n: 2.7 }, { at: [x, lerp(d.kneeY, d.ankle, 0.95), 0], w: r(0.05), d: r(0.054), n: 2.6 }], { color: C.main, bone: S, seg: 16, ...m })
    }
    if (o.look === 'warrior' || o.look === 'raider') { s.loft([{ at: [x, lerp(d.kneeY, d.ankle, 0.3), 0], w: r(0.055) }, { at: [x, lerp(d.kneeY, d.ankle, 1), 0], w: r(0.046) }], { color: C.main, bone: S, seg: 14 }); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; s.puff([r(0.056), r(0.046), r(0.056)], { at: [x + Math.sin(a) * r(0.038), lerp(d.kneeY, d.ankle, 0.28), Math.cos(a) * r(0.038)], seed: i + 20, color: o.look === 'warrior' ? '#cbbfae' : '#6b5a4e', bone: S, detail: 2 }) } }
    // Boots: ankle, instep and a wide soft toe.
    const bc = robot || o.look === 'knight' ? C.trim : bony ? C.main : C.dark, L2 = H * 0.052, bw2 = r(0.047) * (o.look === 'adventurer' || o.look === 'racer' ? 1.2 : 1), sole = shade(bc, -0.35)
    s.loft([{ at: [x, d.ankle + H * 0.03, 0], w: bw2 * 0.92, bone: blend(S, F, 0.5) }, { at: [x, d.ankle, 0], w: bw2, bone: F }], { color: bc, seg: 14 })
    s.loft([{ at: [x, d.ankle * 0.62, -L2 * 0.95], w: bw2 * 0.8, d: d.ankle * 0.5, n: 2.6 }, { at: [x, d.ankle * 0.72, -L2 * 0.2], w: bw2 * 1.02, d: d.ankle * 0.66, n: 2.6 }, { at: [x + q * bw2 * 0.05, d.ankle * 0.6, L2 * 0.9], w: bw2 * 1.12, d: d.ankle * 0.54, n: 2.6 }, { at: [x + q * bw2 * 0.06, d.ankle * 0.5, L2 * 1.75], w: bw2 * 0.98, d: d.ankle * 0.42, n: 2.4 }], { color: bc, bone: F, seg: 18 })
    s.loft([{ at: [x, d.ankle * 0.13, -L2 * 1.12], w: bw2 * 0.82, d: d.ankle * 0.13, n: 3 }, { at: [x, d.ankle * 0.13, 0], w: bw2 * 1.05, d: d.ankle * 0.13, n: 3 }, { at: [x + q * bw2 * 0.05, d.ankle * 0.13, L2 * 1.1], w: bw2 * 1.16, d: d.ankle * 0.13, n: 3 }, { at: [x + q * bw2 * 0.06, d.ankle * 0.14, L2 * 1.95], w: bw2 * 0.9, d: d.ankle * 0.12, n: 3 }], { color: sole, bone: F, seg: 14, shade: 0 })
  })

  drawHead(s, d, o, C)
  if (o.look === 'mech') {
    // Shoulder cannons and a heavy collar make the boss read from far away.
    s.mirror((q) => {
      s.group({ at: [q * wide * 0.98, d.shY + T * 0.2, -r(0.02)] }, () => {
        s.box([r(0.09), r(0.1), r(0.16)], { color: C.trim, bone: 'chest', round: r(0.028), seg: 2 })
        s.loft([{ at: [0, r(0.012), r(0.04)], w: r(0.036) }, { at: [0, r(0.012), r(0.19)], w: r(0.034) }, { at: [0, r(0.012), r(0.2)], w: r(0.043) }, { at: [0, r(0.012), r(0.24)], w: r(0.043) }], { color: C.dark, bone: 'chest', seg: 14 })
        s.cylinder(r(0.026), r(0.026), r(0.012), { at: [0, r(0.012), r(0.25)], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 3, bone: 'chest', seg: 12 })
      })
    })
  }
}

function drawHead(s: Sculpt, d: Dim, o: Pick<HumanoidOptions, 'head' | 'hair' | 'beard' | 'look'>, C: Required<HumanoidColors>) {
  const h = d.head, y = d.headY + h * 0.5, w = h * (o.head === 'face' || o.head === 'helmet' ? 0.44 : 0.42), white = '#ffffff'
  s.group({ at: [0, y, h * 0.02] }, () => {
    s.paint({ bone: 'head' })
    if (o.head === 'robot') {
      s.ball([w * 1.04, h * 0.46, w * 1.04], { color: C.main, rough: 0.5, seg: 24 })
      s.loft([{ at: [0, h * 0.3, -w * 0.5], w: w * 0.5, d: h * 0.1 }, { at: [0, h * 0.43, -w * 0.1], w: w * 0.62, d: h * 0.08 }, { at: [0, h * 0.4, w * 0.45], w: w * 0.5, d: h * 0.07 }, { at: [0, h * 0.27, w * 0.86], w: w * 0.36, d: h * 0.05 }], { color: C.trim, rough: 0.5, seg: 16 })
      // One big target eye: enemies must be readable at 40 metres.
      const eye = (r: number, z: number, c: ColorLike, g: number, t: number) => s.cylinder(r, r, t, { at: [0, 0, z], rot: [Math.PI / 2, 0, 0], color: c, glow: g, seg: 24 })
      eye(w * 0.72, w * 0.84, C.dark, 0, w * 0.34); eye(w * 0.55, w * 1.0, C.glow, 1.4, w * 0.08); eye(w * 0.38, w * 1.04, C.dark, 0, w * 0.06); eye(w * 0.25, w * 1.07, C.glow, 4, w * 0.06)
      s.mirror((q) => { s.cylinder(w * 0.36, w * 0.36, w * 0.3, { at: [q * w * 1.05, 0, -w * 0.05], rot: [0, 0, Math.PI / 2], color: C.trim, seg: 18 }); s.cylinder(w * 0.2, w * 0.2, w * 0.1, { at: [q * w * 1.22, 0, -w * 0.05], rot: [0, 0, Math.PI / 2], color: C.main, seg: 14 }) })
      s.loft([{ at: [0, -h * 0.28, w * 0.45], w: w * 0.5, d: w * 0.36, n: 2.6 }, { at: [0, -h * 0.42, w * 0.38], w: w * 0.36, d: w * 0.28, n: 2.6 }], { color: C.trim, seg: 14 })
      return
    }
    if (o.head === 'skull') {
      s.ball([w * 0.92, h * 0.42, w * 0.98], { at: [0, h * 0.06, -w * 0.05], color: C.main, seg: 20 }); s.box([w * 1.02, h * 0.2, w * 0.7], { at: [0, -h * 0.33, w * 0.42], color: C.main, round: h * 0.07, seg: 2 })
      s.mirror((q) => { s.ball([w * 0.27, h * 0.125, w * 0.16], { at: [q * w * 0.38, 0, w * 0.82], color: '#2b2430' }); s.ball(w * 0.1, { at: [q * w * 0.38, 0, w * 0.93], color: C.glow, glow: 4 }) })
      s.box([w * 0.14, h * 0.09, w * 0.1], { at: [0, -h * 0.13, w * 0.9], color: '#2b2430', round: 0.004 }); for (let i = 0; i < 5; i++) s.box([w * 0.13, h * 0.09, w * 0.08], { at: [(i - 2) * w * 0.17, -h * 0.29, w * 0.77], color: shade(C.main, 0.2), round: h * 0.018 })
      return
    }
    // Human head: skull, cheeks and chin in one skin.
    s.loft([{ at: [0, -h * 0.47, h * 0.05], w: w * 0.4, d: w * 0.42 }, { at: [0, -h * 0.36, h * 0.045], w: w * 0.72, d: w * 0.76, n: 2.2 }, { at: [0, -h * 0.16, h * 0.02], w: w * 0.97, d: w * 0.95, n: 2.3 }, { at: [0, h * 0.08, 0], w: w * 1.0, d: w * 1.0, n: 2.2 }, { at: [0, h * 0.3, -h * 0.01], w: w * 0.86, d: w * 0.9 }, { at: [0, h * 0.44, -h * 0.015], w: w * 0.5, d: w * 0.55 }], { color: C.skin, seg: 24, shade: 0.08 })
    const cover = o.head === 'knight' || o.head === 'horned'
    if (!cover) {
      s.mirror((q) => {
        s.ball([w * 0.17, h * 0.1, w * 0.07], { at: [q * w * 0.4, -h * 0.04, w * 0.93], rot: [0, q * 0.4, 0], color: '#2a1c18', rough: 0.15, shade: 0 }); s.ball([w * 0.055, h * 0.03, w * 0.03], { at: [q * w * 0.36 + w * 0.05, 0, w * 1.0], color: white, glow: 0.6, shade: 0 })
        s.capsule(h * 0.02, w * 0.42, { at: [q * w * 0.42, h * (o.beard ? 0.095 : 0.12), w * 0.92], rot: [0, q * 0.42, Math.PI / 2 + q * (o.beard ? 0.28 : -0.12)], color: C.hair, seg: 8 })
        s.ball([w * 0.12, h * 0.1, w * 0.14], { at: [q * w * 1.0, -h * 0.05, -w * 0.02], color: C.skin }); s.ball([w * 0.1, h * 0.04, w * 0.03], { at: [q * w * 0.6, -h * 0.17, w * 0.8], rot: [0, q * 0.6, 0], color: shade(C.skin, 0.12) })
      })
      s.ball([w * 0.13, h * 0.065, w * 0.13], { at: [0, -h * 0.12, w * 1.02], color: shade(C.skin, 0.06) })
      if (!o.beard) s.loft([-1, -0.5, 0, 0.5, 1].map((t) => ({ at: [t * w * 0.24, -h * 0.265 + t * t * h * 0.03, w * (0.9 - t * t * 0.05)] as Vec3, w: h * 0.013, d: w * 0.03 })), { color: '#8a4038', seg: 6 })
    }
    if (o.beard) { s.loft([{ at: [0, -h * 0.17, w * 0.5], w: w * 0.8, d: w * 0.52, n: 2.3 }, { at: [0, -h * 0.34, w * 0.52], w: w * 0.72, d: w * 0.56, n: 2.3 }, { at: [0, -h * 0.55, w * 0.55], w: w * 0.44, d: w * 0.36 }, { at: [0, -h * 0.7, w * 0.52], w: w * 0.16, d: w * 0.16 }], { color: C.hair, seg: 16 }); s.mirror((q) => s.capsule(h * 0.035, w * 0.5, { at: [q * w * 0.2, -h * 0.2, w * 0.98], rot: [0, 0, Math.PI / 2 - q * 0.35], color: shade(C.hair, 0.08), seg: 8 })) }
    if (o.hair === 'topknot' || o.hair === 'short' || o.hair === 'long') {
      s.loft([{ at: [0, h * 0.02, -w * 0.32], w: w * 0.98, d: w * 0.8 }, { at: [0, h * 0.22, -w * 0.12], w: w * 1.03, d: w * 1.0 }, { at: [0, h * 0.38, -w * 0.06], w: w * 0.86, d: w * 0.9 }, { at: [0, h * 0.5, -w * 0.08], w: w * 0.48, d: w * 0.52 }], { color: C.hair, seg: 18 })
      const locks = o.hair === 'short' ? 7 : 5
      for (let i = 0; i < locks; i++) { const a = (i / (locks - 1) - 0.5) * 2.2; s.ball([w * 0.26, h * 0.11, w * 0.2], { at: [Math.sin(a) * w * 0.86, h * 0.31 + Math.cos(a) * h * 0.02, Math.cos(a) * w * 0.8], rot: [0.5, a, 0], color: shade(C.hair, 0.05) }) }
      if (o.hair === 'topknot') { s.puff([w * 0.62, w * 0.6, w * 0.62], { at: [0, h * 0.62, -w * 0.3], seed: 3, color: C.hair, detail: 2 }); s.torus(w * 0.2, w * 0.07, { at: [0, h * 0.5, -w * 0.24], color: C.trim, metal: 0.5, rough: 0.4 }) }
      if (o.hair === 'long') s.loft([{ at: [0, h * 0.1, -w * 0.6], w: w * 0.86, d: w * 0.42 }, { at: [0, -h * 0.35, -w * 0.72], w: w * 0.8, d: w * 0.32 }, { at: [0, -h * 0.72, -w * 0.66], w: w * 0.5, d: w * 0.2 }], { color: C.hair, seg: 14 })
    }
    if (o.hair === 'cap') {
      for (let i = 0; i < 7; i++) { const a = (i / 6 - 0.5) * 3.6 + Math.PI; s.ball([w * 0.34, h * 0.17, w * 0.24], { at: [Math.sin(a) * w * 0.86, -h * 0.02, Math.cos(a) * w * 0.84], rot: [0, a, 0], color: shade(C.hair, i % 2 ? 0.05 : 0) }) }
      s.loft([{ at: [0, h * 0.13, 0], w: w * 1.09, d: w * 1.1 }, { at: [0, h * 0.24, 0], w: w * 1.12, d: w * 1.13 }, { at: [0, h * 0.42, -w * 0.05], w: w * 0.98, d: w * 1.0 }, { at: [0, h * 0.55, -w * 0.08], w: w * 0.56, d: w * 0.6 }], { color: C.trim, seg: 22 })
      s.loft([{ at: [0, h * 0.16, w * 0.85], w: w * 0.86, d: h * 0.035, n: 2.4 }, { at: [0, h * 0.15, w * 1.3], w: w * 0.8, d: h * 0.03, n: 2.4 }, { at: [0, h * 0.11, w * 1.68], w: w * 0.5, d: h * 0.022, n: 2.2 }], { color: shade(C.trim, -0.08), seg: 16 }); s.ball([w * 0.12, h * 0.035, w * 0.12], { at: [0, h * 0.61, -w * 0.08], color: shade(C.trim, 0.1) })
    }
    if (o.head === 'helmet') {
      s.ball([w * 1.28, h * 0.56, w * 1.3], { at: [0, h * 0.09, -w * 0.08], color: C.main, rough: 0.3, seg: 28 }); s.loft([{ at: [0, h * 0.36, w * 0.92], w: w * 0.3, d: h * 0.02 }, { at: [0, h * 0.62, w * 0.35], w: w * 0.34, d: h * 0.03 }, { at: [0, h * 0.64, -w * 0.35], w: w * 0.34, d: h * 0.03 }, { at: [0, h * 0.36, -w * 1.18], w: w * 0.3, d: h * 0.03 }], { color: C.trim, rough: 0.3, seg: 12 })
      s.ball([w * 1.06, h * 0.27, w * 0.72], { at: [0, h * 0.0, w * 0.6], color: '#2a2f3c', rough: 0.12, metal: 0.2, seg: 24 }); s.ball([w * 0.9, h * 0.2, w * 0.3], { at: [0, -h * 0.03, w * 1.03], color: C.skin }); s.mirror((q) => { s.ball([w * 0.16, h * 0.09, w * 0.06], { at: [q * w * 0.36, -h * 0.01, w * 1.3], color: '#2a1c18', shade: 0, rough: 0.2 }); s.cylinder(w * 0.3, w * 0.3, w * 0.2, { at: [q * w * 1.24, 0, 0], rot: [0, 0, Math.PI / 2], color: C.trim, seg: 16 }) })
    }
    if (o.head === 'knight') {
      const m = { metal: 0.55, rough: 0.36 }
      s.loft([{ at: [0, -h * 0.5, w * 0.1], w: w * 0.86, d: w * 0.95, n: 2.4 }, { at: [0, -h * 0.2, w * 0.05], w: w * 1.14, d: w * 1.2, n: 2.4 }, { at: [0, h * 0.15, 0], w: w * 1.16, d: w * 1.2, n: 2.3 }, { at: [0, h * 0.42, 0], w: w * 0.9, d: w * 0.95 }, { at: [0, h * 0.58, 0], w: w * 0.4, d: w * 0.45 }], { color: C.main, seg: 24, ...m })
      s.box([w * 1.7, h * 0.07, w * 0.4], { at: [0, h * 0.02, w * 1.04], color: '#1d212b', round: h * 0.03 }); s.box([w * 1.2, h * 0.026, w * 0.3], { at: [0, h * 0.02, w * 1.12], color: C.glow, glow: 2, round: h * 0.012 }); s.box([w * 0.12, h * 0.72, w * 0.2], { at: [0, -h * 0.05, w * 1.16], color: C.trim, round: h * 0.02, ...m })
      s.loft([{ at: [0, h * 0.55, w * 0.5], w: w * 0.09, d: w * 0.12 }, { at: [0, h * 0.86, w * 0.1], w: w * 0.16, d: w * 0.3 }, { at: [0, h * 0.8, -w * 0.8], w: w * 0.15, d: w * 0.32 }, { at: [0, h * 0.3, -w * 1.5], w: w * 0.06, d: w * 0.16 }], { color: C.cloth, seg: 12 })
    }
    if (o.head === 'horned') {
      s.loft([{ at: [0, -h * 0.08, 0], w: w * 1.1, d: w * 1.12 }, { at: [0, h * 0.2, 0], w: w * 1.1, d: w * 1.12 }, { at: [0, h * 0.44, 0], w: w * 0.8, d: w * 0.84 }, { at: [0, h * 0.58, 0], w: w * 0.3, d: w * 0.34 }], { color: C.metal, metal: 0.5, rough: 0.45, seg: 20 }); s.torus(w * 1.1, w * 0.12, { at: [0, -h * 0.02, 0], color: C.trim })
      s.loft([{ at: [0, h * 0.02, w * 0.98], w: w * 0.72, d: w * 0.16, n: 2.6 }, { at: [0, -h * 0.26, w * 0.96], w: w * 0.6, d: w * 0.18, n: 2.6 }, { at: [0, -h * 0.5, w * 0.76], w: w * 0.3, d: w * 0.14, n: 2.4 }], { color: C.dark, seg: 14 }); s.mirror((q) => { s.ball([w * 0.17, h * 0.05, w * 0.08], { at: [q * w * 0.33, -h * 0.08, w * 1.12], rot: [0, 0, q * 0.3], color: C.glow, glow: 4 }); s.tube([[q * w * 0.95, h * 0.16, 0], [q * w * 1.55, h * 0.24, 0], [q * w * 1.85, h * 0.52, w * 0.1], [q * w * 1.7, h * 0.8, w * 0.22]], (t) => w * lerp(0.24, 0.03, t), { color: '#e6dac2', seg: 10 }) })
    }
  })
}

function drawGolem(s: Sculpt, d: Dim, C: Required<HumanoidColors>) {
  const { H, T } = d, rng = new Rng(77), base = toColor(C.main)
  const stone = (bone: string, at: Vec3, size: Vec3, seed: number, look: { color?: ColorLike } = {}) => s.rock(size, { at, bone, seed, color: look.color ?? shade(base, rng.range(-0.08, 0.1)), shade: 0.26, detail: 3, rugged: 1.05 })
  const core = (pts: Ring[]) => s.loft(pts, { color: C.glow, glow: 1.7, seg: 10 })
  // The lit core shows through the gaps between boulders.
  core([{ at: [0, d.hipY, 0], w: H * 0.06, bone: 'hips' }, { at: [0, d.chestY, 0], w: H * 0.07, bone: 'spine' }, { at: [0, d.shY, 0], w: H * 0.09, d: H * 0.07, bone: 'chest' }, { at: [0, d.headY + d.head * 0.3, H * 0.02], w: H * 0.05, bone: 'neck' }])
  stone('hips', [0, d.hipY + H * 0.005, 0], [H * 0.25, H * 0.17, H * 0.21], 1); stone('spine', [0, d.chestY - T * 0.06, H * 0.01], [H * 0.25, H * 0.15, H * 0.2], 2, { color: C.dark })
  s.mirror((q) => { stone('chest', [q * H * 0.088, d.shY - T * 0.07, H * 0.03], [H * 0.225, H * 0.24, H * 0.24], q > 0 ? 3 : 4); stone('chest', [q * H * 0.07, d.chestY + T * 0.02, H * 0.045], [H * 0.15, H * 0.12, H * 0.16], q > 0 ? 5 : 6) })
  stone('chest', [0, d.shY + T * 0.02, -H * 0.06], [H * 0.3, H * 0.22, H * 0.2], 7)
  const y = d.headY + d.head * 0.42
  stone('head', [0, y, H * 0.045], [d.head * 1.0, d.head * 0.98, d.head * 0.98], 8); stone('head', [0, y + d.head * 0.17, d.head * 0.52 + H * 0.02], [d.head * 0.92, d.head * 0.28, d.head * 0.42], 9, { color: shade(base, 0.08) }); stone('head', [0, y - d.head * 0.36, d.head * 0.38 + H * 0.02], [d.head * 0.78, d.head * 0.34, d.head * 0.5], 10)
  s.mirror((q) => s.ball([d.head * 0.13, d.head * 0.058, d.head * 0.07], { at: [q * d.head * 0.21, y - d.head * 0.02, d.head * 0.52 + H * 0.045], rot: [0, 0, q * 0.25], color: C.glow, glow: 6, bone: 'head' }))
  s.mirror((q) => {
    const A = q > 0 ? 'armL' : 'armR', F = q > 0 ? 'foreL' : 'foreR', h = q > 0 ? 'handL' : 'handR', x = q * d.shX, el = d.shY - d.up, wr = el - d.lo, n = q > 0 ? 20 : 40
    core([{ at: [x * 0.8, d.shY, 0], w: H * 0.032, bone: A }, { at: [x, el, 0], w: H * 0.034, bone: A }, { at: [x, wr, 0], w: H * 0.036, bone: F }])
    stone(A, [x + q * H * 0.02, d.shY + H * 0.012, 0], [H * 0.21, H * 0.19, H * 0.21], n + 1, { color: shade(base, 0.08) }); stone(A, [x, d.shY - d.up * 0.62, 0], [H * 0.125, H * 0.14, H * 0.13], n + 2, { color: C.dark }); stone(F, [x, el - d.lo * 0.18, H * 0.004], [H * 0.155, H * 0.13, H * 0.16], n + 3); stone(F, [x, el - d.lo * 0.68, 0], [H * 0.175, H * 0.15, H * 0.18], n + 4)
    stone(h, [x, wr - H * 0.028, H * 0.008], [H * 0.12, H * 0.13, H * 0.16], n + 5); for (let i = 0; i < 3; i++) stone(h, [x - q * H * 0.016, wr - H * 0.092, (i - 1) * H * 0.047 + H * 0.01], [H * 0.056, H * 0.09, H * 0.05], n + 6 + i); stone(h, [x - q * H * 0.05, wr - H * 0.05, H * 0.066], [H * 0.05, H * 0.08, H * 0.05], n + 9)
  })
  s.mirror((q) => {
    const L = q > 0 ? 'legL' : 'legR', S = q > 0 ? 'shinL' : 'shinR', F = q > 0 ? 'footL' : 'footR', x = q * d.hipX, n = q > 0 ? 60 : 80
    core([{ at: [x, d.hipY, 0], w: H * 0.04, bone: L }, { at: [x, d.kneeY, 0], w: H * 0.045, bone: L }, { at: [x, d.ankle, 0], w: H * 0.04, bone: S }])
    stone(L, [x + q * H * 0.01, lerp(d.hipY, d.kneeY, 0.42), 0], [H * 0.14, H * 0.18, H * 0.16], n + 1); stone(S, [x, lerp(d.kneeY, d.ankle, 0.12), H * 0.015], [H * 0.115, H * 0.09, H * 0.13], n + 2, { color: C.dark }); stone(S, [x, lerp(d.kneeY, d.ankle, 0.62), 0], [H * 0.145, H * 0.15, H * 0.16], n + 3); stone(F, [x, d.ankle * 0.6, H * 0.03], [H * 0.145, H * 0.095, H * 0.21], n + 4)
  })
}

// ---- Clips ------------------------------------------------------------------

type PoseSpec = Partial<Record<JointName | 'root', readonly [number, number?, number?]>>
export interface ClipKey { t: number; pose: PoseSpec }
export interface Clip {
  seconds: number
  keys: ClipKey[]
  /** Fraction of the clip when the blow lands: `character.striking` is true and onHit fires at the start. */
  hit?: [number, number]
  /** Stays on the last key until another clip or stop(). */
  hold?: boolean
  loop?: boolean
  /** Added on top of the current pose instead of replacing it. */
  additive?: boolean
  /** The left hand stays on a two-handed tool while the clip moves the right one. */
  grip?: boolean
}

const B: Record<string, Clip> = {
  slash: { seconds: 0.55, hit: [0.36, 0.56], keys: [
    { t: 0, pose: { chest: [0, -0.3], spine: [0, -0.15], armR: [0.9, 0.9, 0], foreR: [1.2], handR: [0.2], armL: [0.5, 0.5], foreL: [1] } }, { t: 0.26, pose: { chest: [-0.05, -0.85], spine: [0, -0.35], armR: [1.25, 1.55, 0.3], foreR: [0.95], handR: [-0.3], armL: [0.9, 0.3], foreL: [1] } },
    { t: 0.52, pose: { chest: [0.16, 0.75], spine: [0.1, 0.35], armR: [1.35, -0.55, 0], foreR: [0.2], handR: [0.5], armL: [-0.5, 0.7], foreL: [0.7] } }, { t: 0.72, pose: { chest: [0.12, 0.95], spine: [0.08, 0.4], armR: [1.05, -0.85, 0], foreR: [0.7], handR: [0.4], armL: [-0.5, 0.6], foreL: [0.7] } }, { t: 1, pose: { chest: [0, 0.3], spine: [0, 0.1], armR: [0.6, 0.1], foreR: [1], handR: [0.1], armL: [0, 0.3], foreL: [0.6] } }] },
  slash2: { seconds: 0.5, hit: [0.32, 0.54], keys: [
    { t: 0, pose: { chest: [0.05, 0.7], spine: [0, 0.3], armR: [1.05, -0.8], foreR: [1.2], handR: [0.2], armL: [-0.2, 0.6], foreL: [0.8] } }, { t: 0.22, pose: { chest: [0, 0.95], spine: [0, 0.35], armR: [1.2, -1.0, -0.4], foreR: [1.55], handR: [0], armL: [-0.4, 0.6], foreL: [0.8] } },
    { t: 0.5, pose: { chest: [0.12, -0.7], spine: [0.06, -0.3], armR: [1.45, 1.1, 0], foreR: [0.12], handR: [0.5], armL: [0.7, 0.2], foreL: [1.1] } }, { t: 0.74, pose: { chest: [0.05, -0.9], spine: [0, -0.35], armR: [1.0, 1.4, 0], foreR: [0.4], handR: [0.3], armL: [0.6, 0.2], foreL: [1.1] } }, { t: 1, pose: { chest: [0, -0.2], spine: [0, -0.1], armR: [0.6, 0.4], foreR: [1], handR: [0.1], armL: [0.2, 0.3], foreL: [0.7] } }] },
  overhead: { seconds: 0.8, hit: [0.48, 0.64], keys: [
    { t: 0, pose: { chest: [-0.05, -0.1], armR: [1.6, 0.3], foreR: [1.2], armL: [1.4, 0.2], foreL: [1.3], root: [0, 0, 0] } }, { t: 0.36, pose: { spine: [-0.28], chest: [-0.4, -0.15], armR: [2.9, 0.1], foreR: [1.35], handR: [-0.4], armL: [2.7, 0.0], foreL: [1.4], root: [0, 0.03, -0.04] } },
    { t: 0.56, pose: { spine: [0.42], chest: [0.55, 0.1], armR: [1.0, -0.05], foreR: [0.12], handR: [0.55], armL: [0.95, -0.15], foreL: [0.2], root: [0, -0.1, 0.06] } }, { t: 0.76, pose: { spine: [0.45], chest: [0.5, 0.1], armR: [0.85, -0.05], foreR: [0.2], handR: [0.5], armL: [0.8, -0.1], foreL: [0.3], root: [0, -0.1, 0.06] } }, { t: 1, pose: { spine: [0.05], chest: [0.05], armR: [0.5, 0.15], foreR: [0.9], handR: [0.1], armL: [0.3, 0.2], foreL: [0.8], root: [0, 0, 0] } }] },
  thrust: { seconds: 0.5, hit: [0.38, 0.6], keys: [{ t: 0, pose: { chest: [0, -0.3], armR: [0.4, 0.4], foreR: [1.6], handR: [-0.8] } }, { t: 0.28, pose: { chest: [-0.05, -0.8], spine: [0, -0.3], armR: [-0.5, 0.5], foreR: [2.0], handR: [-1.3], armL: [1.1, 0.1], foreL: [0.6] } }, { t: 0.5, pose: { chest: [0.18, 0.55], spine: [0.15, 0.25], armR: [1.5, -0.1], foreR: [0.05], handR: [-1.35], armL: [-0.5, 0.5], foreL: [0.9] } }, { t: 1, pose: { chest: [0, 0], spine: [0], armR: [0.5, 0.3], foreR: [1], handR: [0], armL: [0.1, 0.3], foreL: [0.6] } }] },
  spin: { seconds: 0.75, hit: [0.25, 0.75], keys: [{ t: 0, pose: { hips: [0, -0.6], armR: [1.3, 1.3], foreR: [0.4], armL: [0.8, 0.9], foreL: [0.6] } }, { t: 0.2, pose: { hips: [0.05, -1.1], armR: [1.45, 1.5], foreR: [0.2], armL: [1.0, 1.0], foreL: [0.6] } }, { t: 0.8, pose: { hips: [0.05, 5.6], armR: [1.45, 1.4], foreR: [0.1], armL: [1.0, 1.1], foreL: [0.5] } }, { t: 1, pose: { hips: [0, TAU], armR: [0.6, 0.4], foreR: [0.9], armL: [0.2, 0.3], foreL: [0.6] } }] },
  punch: { seconds: 0.42, hit: [0.35, 0.6], keys: [{ t: 0, pose: { chest: [0, -0.2], armR: [0.7, 0.3], foreR: [2.0], armL: [0.9, 0.2], foreL: [1.9] } }, { t: 0.25, pose: { chest: [-0.05, -0.75], spine: [0, -0.3], armR: [0.2, 0.6], foreR: [2.3], armL: [1.1, 0.1], foreL: [1.8] } }, { t: 0.48, pose: { chest: [0.2, 0.75], spine: [0.1, 0.35], armR: [1.55, -0.25], foreR: [0.05], armL: [0.4, 0.4], foreL: [2.1] } }, { t: 1, pose: { chest: [0, 0], spine: [0], armR: [0.7, 0.3], foreR: [1.8], armL: [0.8, 0.2], foreL: [1.8] } }] },
  smash: { seconds: 1.5, hit: [0.56, 0.68], keys: [{ t: 0, pose: { armR: [0.6, 0.3], foreR: [1], armL: [0.6, 0.3], foreL: [1], root: [0, 0, 0] } }, { t: 0.42, pose: { spine: [-0.35], chest: [-0.45], head: [-0.2], armR: [2.9, 0.35], foreR: [0.7], armL: [2.9, 0.35], foreL: [0.7], root: [0, 0.05, -0.03] } }, { t: 0.5, pose: { spine: [-0.38], chest: [-0.48], head: [-0.2], armR: [3.0, 0.3], foreR: [0.7], armL: [3.0, 0.3], foreL: [0.7], root: [0, 0.06, -0.03] } }, { t: 0.6, pose: { spine: [0.6], chest: [0.65], head: [-0.4], armR: [1.05, 0.05], foreR: [0.1], armL: [1.05, 0.05], foreL: [0.1], root: [0, -0.16, 0.08] } }, { t: 0.8, pose: { spine: [0.6], chest: [0.6], head: [-0.4], armR: [0.95, 0.1], foreR: [0.2], armL: [0.95, 0.1], foreL: [0.2], root: [0, -0.16, 0.08] } }, { t: 1, pose: { spine: [0], chest: [0], head: [0], armR: [0.2, 0.2], foreR: [0.4], armL: [0.2, 0.2], foreL: [0.4], root: [0, 0, 0] } }] },
  sweep: { seconds: 1.2, hit: [0.48, 0.68], keys: [{ t: 0, pose: { chest: [0, -0.2], armR: [0.7, 0.6], foreR: [0.6] } }, { t: 0.42, pose: { hips: [0, -0.35], spine: [0.1, -0.5], chest: [0.1, -0.8], armR: [0.9, 1.7], foreR: [0.5], armL: [0.6, 0.3], foreL: [1.1] } }, { t: 0.64, pose: { hips: [0, 0.35], spine: [0.2, 0.5], chest: [0.2, 0.9], armR: [1.2, -0.5], foreR: [0.15], armL: [-0.4, 0.8], foreL: [0.6] } }, { t: 1, pose: { hips: [0, 0], spine: [0, 0], chest: [0, 0], armR: [0.3, 0.3], foreR: [0.5], armL: [0.2, 0.3], foreL: [0.5] } }] },
  throw: { seconds: 0.6, hit: [0.45, 0.55], keys: [{ t: 0, pose: { armR: [0.6, 0.6], foreR: [1.5] } }, { t: 0.32, pose: { chest: [-0.2, -0.7], armR: [2.2, 1.2], foreR: [1.9], armL: [1.3, 0.2], foreL: [0.4] } }, { t: 0.5, pose: { chest: [0.3, 0.5], armR: [1.7, 0], foreR: [0.1], armL: [-0.2, 0.5], foreL: [0.8] } }, { t: 1, pose: { chest: [0, 0], armR: [0.3, 0.2], foreR: [0.6], armL: [0, 0.2], foreL: [0.4] } }] },
  cast: { seconds: 0.9, hit: [0.5, 0.62], keys: [{ t: 0, pose: { armR: [0.8, 0.4], foreR: [1.4], armL: [0.8, 0.4], foreL: [1.4] } }, { t: 0.42, pose: { chest: [-0.2], armR: [0.9, 0.9], foreR: [2.1], armL: [0.9, 0.9], foreL: [2.1], root: [0, -0.04, 0] } }, { t: 0.56, pose: { chest: [0.25], armR: [1.55, 0.1], foreR: [0.1], armL: [1.55, 0.1], foreL: [0.1], root: [0, 0, 0.04] } }, { t: 1, pose: { chest: [0], armR: [0.3, 0.2], foreR: [0.6], armL: [0.3, 0.2], foreL: [0.6], root: [0, 0, 0] } }] },
  hit: { seconds: 0.28, additive: true, keys: [{ t: 0, pose: { chest: [0], head: [0], spine: [0] } }, { t: 0.25, pose: { chest: [-0.32, 0.25], head: [-0.3], spine: [-0.18], armR: [0.2, 0.3], armL: [0.2, 0.3] } }, { t: 1, pose: { chest: [0], head: [0], spine: [0], armR: [0, 0], armL: [0, 0] } }] },
  shoot: { seconds: 0.16, additive: true, keys: [{ t: 0, pose: { chest: [0], armR: [0], armL: [0] } }, { t: 0.2, pose: { chest: [-0.07, -0.05], spine: [-0.03], armR: [0.12], armL: [0.1], head: [0.02] } }, { t: 1, pose: { chest: [0], armR: [0], armL: [0], spine: [0], head: [0] } }] },
  stagger: { seconds: 1.1, keys: [{ t: 0, pose: { chest: [0], root: [0, 0, 0] } }, { t: 0.15, pose: { hips: [-0.2], spine: [-0.3], chest: [-0.4, 0.3], head: [-0.4], armR: [-0.3, 0.9], foreR: [0.4], armL: [-0.3, 0.9], foreL: [0.4], legL: [0.4], shinL: [0.7], legR: [-0.2], shinR: [0.5], root: [0, -0.06, -0.08] } }, { t: 0.55, pose: { hips: [0.2], spine: [0.35], chest: [0.3], head: [0.3], armR: [0.3, 0.3], foreR: [0.5], armL: [0.3, 0.3], foreL: [0.5], legL: [0.6], shinL: [1.0], legR: [0], shinR: [0.6], root: [0, -0.12, 0] } }, { t: 1, pose: { hips: [0], spine: [0], chest: [0], head: [0], armR: [0, 0.1], foreR: [0.3], armL: [0, 0.1], foreL: [0.3], legL: [0], shinL: [0], legR: [0], shinR: [0], root: [0, 0, 0] } }] },
  death: { seconds: 0.95, hold: true, keys: [{ t: 0, pose: { hips: [0, 0, 0], chest: [-0.2], root: [0, 0, 0] } }, { t: 0.22, pose: { hips: [-0.35, 0.1, 0.08], spine: [-0.2], chest: [-0.4, 0.3], head: [0.35], armR: [0.9, 0.9], foreR: [0.6], armL: [0.7, 1.0], foreL: [0.6], legL: [0.35], shinL: [0.9], legR: [0.2], shinR: [0.7], root: [0, -0.14, -0.12] } }, { t: 0.6, pose: { hips: [-1.45, 0.2, 0.1], spine: [-0.05], chest: [-0.05, 0.1], head: [0.1], armR: [0.4, 1.5], foreR: [0.35], armL: [0.5, 1.35], foreL: [0.5], legL: [0.5, 0.25], shinL: [0.75], footL: [0.3], legR: [0.12, 0.2], shinR: [0.3], footR: [0.3], root: [0, -1, -0.45] } }, { t: 0.72, pose: { hips: [-1.38, 0.2, 0.1], spine: [0.05], chest: [0.12, 0.1], head: [0.25], armR: [0.5, 1.4], foreR: [0.5], armL: [0.6, 1.3], foreL: [0.6], legL: [0.6, 0.25], shinL: [0.9], footL: [0.3], legR: [0.2, 0.2], shinR: [0.4], footR: [0.3], root: [0, -0.94, -0.46] } }, { t: 1, pose: { hips: [-1.52, 0.2, 0.1], spine: [0], chest: [0, 0.1], head: [0.05], armR: [0.25, 1.55], foreR: [0.25], armL: [0.3, 1.4], foreL: [0.45], legL: [0.42, 0.25], shinL: [0.7], footL: [0.35], legR: [0.02, 0.2], shinR: [0.1], footR: [0.35], root: [0, -1, -0.46] } }] },
  roll: { seconds: 0.58, keys: [{ t: 0, pose: { hips: [0], root: [0, 0, 0] } }, { t: 0.16, pose: { hips: [0.7], spine: [0.6], chest: [0.6], head: [0.7], legL: [1.5], shinL: [2.1], legR: [1.6], shinR: [2.1], armR: [1.2, 0.2], foreR: [1.9], armL: [1.2, 0.2], foreL: [1.9], root: [0, -0.46, 0] } }, { t: 0.78, pose: { hips: [5.7], spine: [0.7], chest: [0.6], head: [0.7], legL: [1.6], shinL: [2.2], legR: [1.7], shinR: [2.2], armR: [1.2, 0.2], foreR: [1.9], armL: [1.2, 0.2], foreL: [1.9], root: [0, -0.5, 0] } }, { t: 1, pose: { hips: [TAU], spine: [0.15], chest: [0.1], head: [0], legL: [0.5], shinL: [0.9], legR: [-0.1], shinR: [0.6], armR: [0.2, 0.2], foreR: [0.8], armL: [0.2, 0.2], foreL: [0.8], root: [0, -0.1, 0] } }] },
  cheer: { seconds: 1.1, loop: true, keys: [{ t: 0, pose: { armR: [2.6, 0.4], foreR: [0.5], armL: [2.6, 0.4], foreL: [0.5], chest: [-0.12], root: [0, 0, 0] } }, { t: 0.5, pose: { armR: [2.9, 0.25], foreR: [0.2], armL: [2.9, 0.25], foreL: [0.2], chest: [-0.2], root: [0, 0.05, 0] } }, { t: 1, pose: { armR: [2.6, 0.4], foreR: [0.5], armL: [2.6, 0.4], foreL: [0.5], chest: [-0.12], root: [0, 0, 0] } }] },
  block: { seconds: 0.18, hold: true, keys: [{ t: 0, pose: { armL: [0.6, 0.2], foreL: [1.2] } }, { t: 1, pose: { chest: [0.12, -0.35], spine: [0.1], armL: [1.15, -0.15], foreL: [1.55, -0.6], armR: [0.1, 0.5], foreR: [1.4] } }] },
  drive: { seconds: 0.2, hold: true, keys: [{ t: 0, pose: { legL: [1.45, 0.16], shinL: [1.1] } }, { t: 1, pose: { hips: [-0.12], spine: [0.08], chest: [0.12], legL: [1.45, 0.16], shinL: [0.95], footL: [-0.2], legR: [1.45, 0.16], shinR: [0.95], footR: [-0.2], armR: [1.05, 0.05], foreR: [0.75], armL: [1.05, 0.05], foreL: [0.75], root: [0, 0, 0] } }] },
}
Object.assign(B, MORE_CLIPS)
export type ClipName = 'jab' | 'cross' | 'hook' | 'uppercut' | 'kick' | 'roundhouse' | 'guard' | 'stab' | 'release' | 'spell' | 'summon' | 'chop' | 'dig' | 'water' | 'castline' | 'reel' | 'carry' | 'pickup' | 'hammer' | 'swim' | 'climb' | 'fly' | 'slide' | 'dive' | 'sit' | 'ride' | 'kneel' | 'sleep' | 'wave' | 'celebrate' | 'clap' | 'point' | 'talk' | 'dance' | 'dance2' | 'dance3' | 'putt' | 'swing' | 'slash' | 'slash2' | 'overhead' | 'thrust' | 'spin' | 'punch' | 'smash' | 'sweep' | 'throw' | 'cast' | 'hit' | 'shoot' | 'stagger' | 'death' | 'roll' | 'cheer' | 'block' | 'drive'

interface Compiled { clip: Clip; mask: Uint8Array; values: Float32Array[] }
const compiled = new Map<Clip, Compiled>()
function compile(clip: Clip): Compiled {
  let c = compiled.get(clip)
  if (c) return c
  const mask = new Uint8Array(N), values = clip.keys.map(() => new Float32Array(N))
  const names = new Set(clip.keys.flatMap((k) => Object.keys(k.pose)))
  for (const name of names) {
    const base = name === 'root' ? ROOT : JI[name as JointName] * 3
    if (Number.isNaN(base)) throw new Error(`Unknown joint "${name}" in an animation clip`)
    let last: readonly [number, number?, number?] = clip.keys.find((k) => k.pose[name as JointName])!.pose[name as JointName]!
    clip.keys.forEach((k, i) => { last = k.pose[name as JointName] ?? last; for (let j = 0; j < 3; j++) { values[i]![base + j] = last[j] ?? 0; mask[base + j] = 1 } })
  }
  c = { clip, mask, values }
  compiled.set(clip, c)
  return c
}

// ---- Cloth ------------------------------------------------------------------

class Cloth {
  readonly mesh: THREE.Mesh
  private p: Float32Array; private o: Float32Array; private rest: Float32Array
  private geo = new THREE.BufferGeometry()
  constructor(private cols: number, private rows: number, private width: (t: number) => number, private length: number, color: ColorLike) {
    const n = cols * rows
    this.p = new Float32Array(n * 3); this.o = new Float32Array(n * 3); this.rest = new Float32Array(2)
    const c = toColor(color), col = new Float32Array(n * 3), mat = new Float32Array(n * 3), idx: number[] = []
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) { const i = r * cols + k, f = 1 - 0.25 * (r / rows) * (k % 2); col.set([c.r * f, c.g * f, c.b * f], i * 3); mat.set([0.85, 0, 0], i * 3); if (r < rows - 1 && k < cols - 1) idx.push(i, i + cols, i + cols + 1, i, i + cols + 1, i + 1) }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); this.geo.setAttribute('aMat', new THREE.BufferAttribute(mat, 3)); this.geo.setIndex(idx)
    this.mesh = new THREE.Mesh(this.geo, clayMaterial({ doubleSided: true }))
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.userData.ownMaterial = true
  }
  private started = false
  /** a and b are the two pinned corners in the character's space. wind is the air speed in the same space. */
  update(a: THREE.Vector3, b: THREE.Vector3, back: THREE.Vector3, wind: THREE.Vector3, keepOut: number, spineX: number, spineZ: number, dt: number, floor: number) {
    const { cols, rows, p, o } = this, seg = this.length / (rows - 1)
    const pin = (k: number, j: number) => { const t = cols === 1 ? 0.5 : k / (cols - 1), sag = Math.sin(t * Math.PI); return j === 0 ? lerp(a.x, b.x, t) + back.x * sag : j === 1 ? lerp(a.y, b.y, t) + back.y * sag : lerp(a.z, b.z, t) + back.z * sag }
    if (!this.started) { this.started = true; for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) for (let j = 0; j < 3; j++) { const i = (r * cols + k) * 3 + j; p[i] = pin(k, j) - (j === 1 ? r * seg : 0); o[i] = p[i]! } }
    const g = -9 * dt * dt, t = performance.now() / 1000
    for (let r = 1; r < rows; r++) for (let k = 0; k < cols; k++) {
      const i = (r * cols + k) * 3, w = dt * dt * 5.5, flap = Math.sin(t * 7 + r * 0.9 + k) * 0.25 * Math.min(1.5, Math.abs(wind.z) * 0.25 + 0.2)
      for (let j = 0; j < 3; j++) { const v = (p[i + j]! - o[i + j]!) * 0.94; o[i + j] = p[i + j]!; p[i + j]! += v + (j === 1 ? g : 0) + (j === 0 ? wind.x + flap : j === 1 ? wind.y * 0.4 : wind.z + flap * 0.6) * w }
    }
    for (let it = 0; it < 4; it++) {
      for (let k = 0; k < cols; k++) for (let j = 0; j < 3; j++) p[k * 3 + j] = pin(k, j)
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
        if (r > 0) this.link((r - 1) * cols + k, r * cols + k, seg, r === 1 ? 1 : 0.5)
        if (k > 0 && r > 0) this.link(r * cols + k - 1, r * cols + k, this.width(r / (rows - 1)) / (cols - 1), 0.5)
      }
      for (let r = 1; r < rows; r++) for (let k = 0; k < cols; k++) {
        const i = (r * cols + k) * 3, dx = p[i]! - spineX, dz = p[i + 2]! - spineZ, d = Math.hypot(dx, dz), lim = keepOut * (0.8 + (0.35 * r) / rows)
        if (d < lim && p[i + 2]! < spineZ + lim) { if (dz > -lim * 0.2) p[i + 2] = spineZ - lim * 0.98; else { p[i] = spineX + (dx / (d || 1)) * lim; p[i + 2] = spineZ + (dz / (d || 1)) * lim } }
        if (p[i + 1]! < floor) p[i + 1] = floor
      }
    }
    this.geo.getAttribute('position').needsUpdate = true
    this.geo.computeVertexNormals()
  }
  private link(a: number, b: number, len: number, pull: number) {
    const p = this.p, i = a * 3, j = b * 3, dx = p[j]! - p[i]!, dy = p[j + 1]! - p[i + 1]!, dz = p[j + 2]! - p[i + 2]!, d = Math.hypot(dx, dy, dz) || 1e-6, k = (d - len) / d
    p[j]! -= dx * k * pull; p[j + 1]! -= dy * k * pull; p[j + 2]! -= dz * k * pull
    if (pull < 1) { p[i]! += dx * k * (1 - pull); p[i + 1]! += dy * k * (1 - pull); p[i + 2]! += dz * k * (1 - pull) }
  }
}

// ---- Character --------------------------------------------------------------

const geoCache = new Map<string, { geo: THREE.BufferGeometry; names: string[] }>()
const E = new THREE.Euler(), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), X = new THREE.Vector3(), YY = new THREE.Vector3(), Z = new THREE.Vector3()

interface Playing { c: Compiled; t: number; speed: number; seconds: number; weight: number; out: boolean; fired: boolean; onHit?: () => void; onEnd?: () => void; fade: number }

export interface PlayOptions { /** Overrides the clip length in seconds. */ seconds?: number; speed?: number; /** Fires once when the blow lands. */ onHit?: () => void; onEnd?: () => void; fade?: number }

export class Character {
  /** Feet at y = 0, facing +Z. Position and turn this. */
  readonly object = new THREE.Group()
  readonly mesh: THREE.SkinnedMesh
  readonly bones: Record<JointName, THREE.Bone>
  readonly height: number
  /** Suggested collision radius. */
  readonly radius: number
  readonly material: ClayMaterial
  /** Set each frame: false plays the jump and fall pose. */
  grounded = true
  /** Up and down speed, used by the jump pose. */
  rise = 0
  /** 0 standing to 1 crouched. */
  crouch = 0
  /** Aim up (+) or down (-), radians. Used while holding a gun. */
  aimPitch = 0
  /** Head turn for looking at things. */
  lookYaw = 0
  lookPitch = 0
  weapon: Weapon | null = null
  offhand: Weapon | null = null
  /** Called when a foot touches the ground, for step sounds. */
  onStep: (() => void) | null = null

  private d: Dim
  private pose = new Float32Array(N)
  private goal = new Float32Array(N)
  private clips: Playing[] = []
  private vx = 0; private vz = 0
  private phase = tape.looks.next() * TAU
  private clock = tape.looks.next() * 10
  private flashLeft = 0; private flashFor = 1
  private cape: Cloth | null = null
  private scarf: Cloth | null = null
  private lastYaw = 0
  private capeWidth = 1
  private lastStep = 0
  private runMix = 0; private moveMix = 0; private airMix = 0; private legYaw = 0
  private custom = new Map<string, Clip>()
  private readonly manner: string | undefined
  private drawMix = 0; private combo = 0; private comboAt = -9

  constructor(opts: HumanoidOptions = {}) {
    const look = opts.look ?? 'trooper', def = LOOKS[look], p = def ?? PRESET[look as BaseLook]
    if (!p) throw new Error(`Unknown look "${look}". Looks: ${[...Object.keys(PRESET), ...Object.keys(LOOKS)].join(', ')}`)
    const wear = opts.wear ?? def?.wear ?? []
    this.manner = def?.manner
    const full = { wear, look, height: opts.height ?? p.height, heads: opts.heads ?? p.heads, bulk: opts.bulk ?? p.bulk, head: opts.head ?? p.head, hair: opts.hair ?? (p.hair === 'cap' && covered(wear) ? 'short' : p.hair), beard: opts.beard ?? p.beard, pack: opts.pack ?? p.pack }
    const C = { main: '#cccccc', trim: '#888888', dark: '#333333', skin: '#d9a07a', hair: '#4a2f22', glow: '#ff9a2e', metal: '#b9bec7', cloth: '#666666', ...p.colors, ...opts.colors } as Required<HumanoidColors>
    const d = (this.d = dims(full))
    this.height = full.height
    this.radius = d.shX * (look === 'golem' ? 1.05 : 1.25)
    const key = JSON.stringify([full, Object.values(C).map((c) => toColor(c).getHexString())])
    let g = geoCache.get(key)
    if (!g) {
      const s = def || wear.length ? new RigSculpt(0.72) : new Sculpt(0.72)
      if (look === 'golem') drawGolem(s, d, C); else if (def) drawLook(s as RigSculpt, d, def, full, C, () => drawHead(s, d, full, C)); else drawHumanoid(s, d, full, C)
      if (!def && wear.length) drawWear(s as RigSculpt, d, wear, C, full.bulk)
      g = { geo: s.build(), names: s.boneNames }
      geoCache.set(key, g)
    }
    const defs = bonePos(d)
    this.bones = {} as Record<JointName, THREE.Bone>
    for (const n of J) { const b = new THREE.Bone(); b.name = n; b.position.set(...defs[n].at); this.bones[n] = b; const q = defs[n].parent; if (q) this.bones[q].add(b) }
    this.material = clayMaterial()
    this.mesh = new THREE.SkinnedMesh(g.geo, this.material)
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.userData.sharedGeometry = true; this.mesh.userData.ownMaterial = true
    this.object.add(this.bones.hips, this.mesh)
    this.object.updateMatrixWorld(true)
    this.mesh.bind(new THREE.Skeleton(g.names.map((n) => this.bones[n as JointName])), new THREE.Matrix4())
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, d.H * 0.5, 0), d.H * 1.1)
    this.object.userData.smooth = true
    const cape = opts.cape ?? p.cape, scarf = opts.scarf ?? p.scarf
    if (cape) { this.capeWidth = d.shX * 1.7; this.cape = new Cloth(6, 8, (t) => this.capeWidth * (1 + t * 0.55), (d.shY - d.ankle) * 0.86, cape); this.object.add(this.cape.mesh) }
    if (scarf) { wrapScarf(this.bones, d, scarf); this.scarf = new Cloth(3, 8, (t) => d.H * (0.075 + 0.05 * t), d.H * 0.42, scarf); this.object.add(this.scarf.mesh) }
    this.pose.fill(0)
    this.computeBase(this.pose, 0)
  }

  /** World velocity, for the walk and run cycle. */
  move(vx: number, vz: number) {
    const y = this.object.rotation.y, s = Math.sin(y), c = Math.cos(y)
    this.vx = vx * c - vz * s; this.vz = vx * s + vz * c
    return this
  }

  /** Adds your own clip. See ENGINE.md for the joint list. */
  define(name: string, clip: Clip) { compile(clip); this.custom.set(name, clip); return this }

  /** Plays a clip on top of movement. Returns its length in seconds. */
  play(name: ClipName | (string & {}), o: PlayOptions = {}): number {
    const clip = this.custom.get(name) ?? B[name]
    if (!clip) throw new Error(`Unknown animation "${name}". Built in: ${Object.keys(B).join(', ')}`)
    const c = compile(clip), seconds = (o.seconds ?? clip.seconds) / (o.speed ?? 1)
    if (!clip.additive) for (const p of this.clips) if (!p.c.clip.additive) p.out = true
    this.clips.push({ c, t: 0, speed: 1, seconds, weight: 0, out: false, fired: false, onHit: o.onHit, onEnd: o.onEnd, fade: o.fade ?? (clip.additive ? 0.001 : 0.07) })
    return seconds
  }
  /** Uses what is in the hands: slash, shoot, dig, cast a spell or punch. Calls in quick succession walk through a combo. */
  attack(o: PlayOptions = {}): number {
    const list = this.weapon?.clips ?? (this.weapon ? ['shoot'] : ['jab', 'cross', 'hook', 'uppercut'])
    this.combo = this.clock - this.comboAt < 1.4 ? this.combo + 1 : 0; this.comboAt = this.clock
    this.weapon?.loose?.()
    return this.play(list[this.combo % list.length]!, o)
  }
  /** Fades out held clips such as block, drive or death. */
  stop() { for (const p of this.clips) p.out = true; return this }
  isPlaying(name?: string) { return this.clips.some((p) => !p.out && !p.c.clip.additive && (name === undefined || p.c.clip === (this.custom.get(name) ?? B[name]))) }
  /** True while the current attack can hurt. */
  get striking() { return this.clips.some((p) => { const h = p.c.clip.hit, t = p.t / p.seconds; return !p.out && h !== undefined && t >= h[0] && t <= h[1] }) }

  /** Puts a weapon in the hands. Pass null to empty them. */
  hold(w: Weapon | null) {
    if (this.weapon) { this.weapon.object.removeFromParent(); this.weapon.left?.removeFromParent() }
    this.weapon = w
    if (!w) return this
    const { d } = this, o = w.object, size = d.H / 1.8
    o.scale.setScalar(size)
    if (w.stance === 'gun' || w.stance === 'pistol') {
      this.bones.chest.add(o)
      o.position.set(-d.shX * (w.stance === 'gun' ? 0.42 : 0.12), d.shY - d.chestY - 0.05 * d.H, d.H * (w.stance === 'gun' ? 0.215 : 0.3)); o.rotation.set(0, 0, 0)
    } else if (w.stance === 'carry') { this.bones.chest.add(o); o.position.set(0, d.shY - d.chestY - d.H * 0.15, d.H * 0.245); o.rotation.set(0, 0, 0) }
    else { this.bones[w.stance === 'bow' ? 'handL' : 'handR'].add(o); o.position.set(d.H * 0.004, -0.042 * d.H, d.H * 0.012); o.rotation.set(Math.PI / 2, 0, 0) }
    if (w.left) { this.bones.handL.add(w.left); w.left.scale.setScalar(size); w.left.position.set(-d.H * 0.004, -0.042 * d.H, d.H * 0.012); w.left.rotation.set(Math.PI / 2, 0, 0) }
    o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = true })
    return this
  }
  /** Straps a shield (or second weapon) to the left arm. */
  holdLeft(w: Weapon | null) {
    if (this.offhand) this.offhand.object.removeFromParent()
    this.offhand = w
    if (!w) return this
    w.object.scale.setScalar(this.d.H / 1.8)
    if (w.stance === 'shield') { this.bones.foreL.add(w.object); w.object.position.set(this.d.H * 0.042, -this.d.lo * 0.6, 0); w.object.rotation.set(0, Math.PI / 2, 0) } else { this.bones.handL.add(w.object); w.object.position.set(0, -0.042 * this.d.H, 0.012); w.object.rotation.set(Math.PI / 2, 0, 0) }
    return this
  }

  /** Hit feedback: the whole body lights up and fades. */
  flash(color: ColorLike = '#ffffff', seconds = 0.12, strength = 0.85) {
    const c = toColor(color); this.material.flash.value.set(c.r, c.g, c.b, strength)
    this.flashLeft = this.flashFor = seconds; this.flashPeak = strength
    return this
  }
  private flashPeak = 1
  /** A flash is still to be seen. */
  get lit() { return this.flashLeft > 0 }

  /** World position of a joint. */
  jointPosition(name: JointName, out = new THREE.Vector3()) { this.bones[name].updateWorldMatrix(true, false); return out.setFromMatrixPosition(this.bones[name].matrixWorld) }

  private computeBase(out: Float32Array, dt: number) {
    const d = this.d, speed = Math.hypot(this.vx, this.vz), ref = d.k * (0.55 + 0.45 / Math.max(0.6, d.k)), rel = speed / ref
    const e = (a: number, b: number, r: number) => a + (b - a) * (1 - Math.exp(-r * dt))
    this.moveMix = e(this.moveMix, clamp(rel / 1.6), 12); this.runMix = e(this.runMix, smooth((rel - 2.4) / 2.6), 8); this.airMix = e(this.airMix, this.grounded ? 0 : 1, this.grounded ? 18 : 10)
    // Legs point where the body travels. Walking backwards runs the cycle in reverse.
    let ly = speed > 0.3 ? Math.atan2(this.vx, this.vz) : 0, dir = 1
    if (Math.abs(ly) > Math.PI * 0.6) { ly = angleDelta(Math.PI, ly); dir = -1 }
    this.legYaw += angleDelta(this.legYaw, clamp(ly, -1, 1)) * (1 - Math.exp(-10 * dt))
    const m = this.moveMix, R = this.runMix, stride = d.hipY * lerp(1.75, 3.5, R)
    this.phase += dir * (speed / Math.max(0.2, stride)) * TAU * dt * 0.98
    this.clock += dt
    const ph = this.phase, br = Math.sin(this.clock * 1.7), stance = this.weapon?.stance, armed = stance === 'gun' || stance === 'pistol'
    out.fill(0)
    const set = (j: JointName, a: number, b = 0, c = 0) => { const i = JI[j] * 3; out[i] = a; out[i + 1] = b; out[i + 2] = c }
    const swing = lerp(0.42, 0.86, R) * m, cr = this.crouch
    let low = 0
    for (const [L, S, F, off] of [['legL', 'shinL', 'footL', 0], ['legR', 'shinR', 'footR', Math.PI]] as const) {
      const p = ph + off, sn = Math.sin(p), lift = Math.max(0, Math.cos(p + 0.55)) ** 1.4
      const th = sn * swing + (R * 0.22 + 0.04) * m + cr * 0.95 + 0.03, kn = (lerp(0.12, 0.3, R) + lerp(0.95, 1.75, R) * lift) * m + 0.05 + cr * 1.65
      const planted = smooth(-Math.cos(p) * 1.4 + 0.5), flat = th - kn
      // A planted foot stays level with the ground. A lifted one relaxes, toes down.
      set(L, th, 0.08 - 0.03 * m + cr * 0.12, 0.06 * (1 - m)); set(S, kn); set(F, clamp(lerp(flat * 0.3 + 0.4, flat, lerp(1, planted, m)), -0.9, 0.7))
      const drop = (d.hipY - d.kneeY) * (1 - Math.cos(th)) + (d.kneeY - d.ankle) * (1 - Math.cos(th - kn))
      low = off === 0 ? drop : Math.min(low, drop)
    }
    const bounce = R * m * (0.5 + 0.5 * Math.cos(ph * 2 + 0.5)) * d.hipY * 0.085
    out[ROOT + 1] = -low + bounce + br * 0.002 * d.H * (1 - m)
    const sy = Math.sin(ph), lean = R * m * 0.2 * dir + cr * 0.35
    set('hips', lean * 0.35 + 0.02 * m, this.legYaw * 0.72 - sy * 0.14 * m, Math.cos(ph) * 0.05 * m); set('spine', lean * 0.45 + br * 0.012, -this.legYaw * 0.36 + sy * 0.12 * m); set('chest', lean * 0.4 - br * 0.02, -this.legYaw * 0.36 + sy * 0.18 * m * (armed ? 0.3 : 1), -Math.cos(ph) * 0.03 * m)
    set('neck', -lean * 0.4, -sy * 0.05 * m); set('head', -lean * 0.6 + br * 0.01 - this.lookPitch, -sy * 0.1 * m + this.lookYaw)
    const as = lerp(0.42, 0.95, R) * m, bend = lerp(0.18 + 0.22 * m, 1.55, R * m), heavy = this.d.H > 3 ? 0.14 : 0, two = stance === 'two-hand'
    set('armL', -sy * as + 0.04 + br * 0.015, 0.14 + heavy + 0.05 * (1 - m), 0.1); set('foreL', bend); set('handL', 0.1)
    set('armR', sy * as * (stance === 'melee' || two ? 0.55 : 1) + 0.04 + br * 0.015 + (stance === 'melee' || two ? 0.25 : 0), 0.14 + heavy + 0.05 * (1 - m) + (two ? 0.12 : 0), 0.1); set('foreR', stance === 'melee' || two ? 0.85 : bend); set('handR', stance === 'melee' || two ? 0.05 : 0.1)
    const held = stance ? STANCES[stance] : undefined
    if (held) this.holdPose(out, held, sy * as)
    if (stance === 'bow') this.drawPose(out, (this.drawMix = e(this.drawMix, this.weapon!.pull ? 1 : 0, 13)))
    if (this.manner === 'shamble' && !stance) { set('armL', 1.42 + sy * 0.1 * m, 0.02); set('foreL', 0.18 + br * 0.04); set('handL', -0.5); set('armR', 1.18 - sy * 0.12 * m, 0.1); set('foreR', 0.42 - br * 0.04); set('handR', -0.35); out[JI.spine * 3]! += 0.14; out[JI.head * 3 + 2]! += 0.2 + br * 0.03; out[JI.hips * 3 + 2]! += Math.cos(ph) * 0.09 * m }
    if (this.offhand?.stance === 'shield') { set('armL', 0.45, 0.25, 0.2); set('foreL', 1.35) }
    if (armed) { out[JI.spine * 3]! -= this.aimPitch * 0.35; out[JI.chest * 3]! -= this.aimPitch * 0.65; if (stance === 'gun') { out[JI.chest * 3 + 1]! += -0.18; out[JI.head * 3 + 1]! += 0.18 } }
    if (this.airMix > 0.01) {
      const a = this.airMix, up = clamp(this.rise / 6 + 0.35), mixTo = (j: JointName, x: number, y2: number, z: number) => { const i = JI[j] * 3; out[i] = lerp(out[i]!, x, a); out[i + 1] = lerp(out[i + 1]!, y2, a); out[i + 2] = lerp(out[i + 2]!, z, a) }
      mixTo('legL', lerp(0.35, 1.05, up), 0.08, 0); mixTo('shinL', lerp(0.55, 1.5, up), 0, 0); mixTo('footL', 0.45, 0, 0); mixTo('legR', lerp(-0.1, -0.35, up), 0.08, 0); mixTo('shinR', lerp(0.5, 0.9, up), 0, 0); mixTo('footR', 0.55, 0, 0)
      mixTo('spine', 0.1, 0, 0); if (!armed) { mixTo('armL', lerp(0.6, 1.4, up), lerp(1.15, 0.5, up), 0); mixTo('foreL', 0.7, 0, 0); mixTo('armR', lerp(0.3, -0.6, up), lerp(1.15, 0.6, up), 0); mixTo('foreR', 0.7, 0, 0) }
      out[ROOT + 1] = lerp(out[ROOT + 1]!, 0, a)
    }
  }

  private holdPose(out: Float32Array, s: StancePose, swing: number) {
    const i = JI.armR * 3, a = s.arm[0] + swing * s.swing
    out[i] = a; out[i + 1] = s.arm[1] ?? 0; out[i + 2] = s.arm[2] ?? 0; out[JI.foreR * 3] = s.fore[0]; out[JI.foreR * 3 + 1] = s.fore[1] ?? 0; out[JI.handR * 3] = s.level ? Math.PI / 2 - a - s.fore[0] : s.hand ?? 0
    if (!s.left) return
    const l = JI.armL * 3
    out[l] = s.left.arm[0] - swing * s.swing; out[l + 1] = s.left.arm[1] ?? 0; out[l + 2] = s.left.arm[2] ?? 0; out[JI.foreL * 3] = s.left.fore[0]; out[JI.foreL * 3 + 1] = s.left.fore[1] ?? 0; out[JI.handL * 3] = 0
  }
  /** Side on, bow arm straight at the target. The right hand finds the string by itself. */
  private drawPose(out: Float32Array, k: number) {
    if (k < 0.01) return
    const mix = (j: JointName, a: number, v: number) => { const i = JI[j] * 3 + a; out[i] = lerp(out[i]!, v, k) }
    mix('spine', 1, -0.3); mix('chest', 1, -0.55); mix('head', 1, 0.8); mix('head', 0, -this.aimPitch * 0.7)
    mix('armL', 0, 1.5 + this.aimPitch); mix('armL', 1, 0.86); mix('armL', 2, 0); mix('foreL', 0, 0.06); mix('handL', 0, 0)
  }

  /** Call once per update. */
  update(dt: number) {
    const g = this.goal, p = this.pose, d = this.d
    this.computeBase(g, dt)
    let sharp = 0, ik = 1
    for (let i = this.clips.length - 1; i >= 0; i--) {
      const c = this.clips[i]!, clip = c.c.clip
      c.t += dt
      const u = c.t / c.seconds
      if (!c.fired && clip.hit && u >= clip.hit[0] && !c.out) { c.fired = true; c.onHit?.() }
      if (u >= 1 && !clip.hold && !clip.loop && !c.out) { c.out = true; c.onEnd?.(); c.onEnd = undefined }
      if (u >= 1 && clip.hold && c.onEnd) { c.onEnd(); c.onEnd = undefined }
      c.weight += (c.out ? -dt / 0.13 : dt / c.fade)
      c.weight = clamp(c.weight)
      if (c.out && c.weight <= 0) this.clips.splice(i, 1)
    }
    for (const c of this.clips) {
      const { clip, mask, values } = c.c, u = clip.loop ? (c.t / c.seconds) % 1 : Math.min(1, c.t / c.seconds), keys = clip.keys
      let k = 0
      while (k < keys.length - 2 && u > keys[k + 1]!.t) k++
      const a = keys[k]!, b = keys[Math.min(k + 1, keys.length - 1)]!, f = smooth((u - a.t) / (b.t - a.t || 1)), A = values[k]!, D = values[Math.min(k + 1, keys.length - 1)]!, w = smooth(c.weight)
      for (let i = 0; i < N; i++) {
        if (!mask[i]) continue
        const scale = i >= ROOT ? d.hipY : 1, v = lerp(A[i]!, D[i]!, f) * scale
        if (clip.additive) g[i]! += v * w; else g[i] = lerp(g[i]!, v, w)
      }
      if (!clip.additive) { sharp = Math.max(sharp, w); if (mask[JI.armR * 3] && !clip.grip) ik = Math.min(ik, 1 - w) }
    }
    // Large turns (rolls, spins) must not be smoothed the short way back.
    const hi = JI.hips * 3
    for (const i of [hi, hi + 1]) if (Math.abs(g[i]! - p[i]!) > 4) p[i]! += Math.sign(g[i]! - p[i]!) * TAU
    const k = 1 - Math.exp(-(sharp > 0 ? 34 : 24) * dt)
    for (let i = 0; i < N; i++) p[i]! += (g[i]! - p[i]!) * (dt > 0 ? k : 1)
    this.apply()
    if (this.weapon && (this.weapon.fore || this.weapon.nock) && ik > 0.02) this.reach(ik)
    this.updateCloth(dt)
    const step = Math.floor((this.phase + 0.6) / Math.PI)
    if (step !== this.lastStep) { this.lastStep = step; if (this.grounded && this.moveMix > 0.4) this.onStep?.() }
    if (this.flashLeft > 0) { this.flashLeft -= dt; this.material.flash.value.w = Math.max(0, this.flashLeft / this.flashFor) * this.flashPeak }
  }

  private apply() {
    const p = this.pose, b = this.bones
    for (const j of ['hips', 'spine', 'chest', 'neck', 'head'] as const) { const i = JI[j] * 3; b[j].quaternion.setFromEuler(E.set(p[i]!, p[i + 1]!, p[i + 2]!, 'YXZ')) }
    b.hips.position.set(p[ROOT]!, this.d.hipY + p[ROOT + 1]!, p[ROOT + 2]!)
    for (const s of [1, -1] as const) {
      const L = s > 0 ? 'L' : 'R'
      for (const j of [`arm${L}`, `leg${L}`] as JointName[]) { const i = JI[j] * 3; b[j].quaternion.setFromEuler(E.set(-p[i]!, -s * p[i + 2]!, s * p[i + 1]!, 'XZY')) }
      let i = JI[`fore${L}` as JointName] * 3; b[`fore${L}` as JointName].quaternion.setFromEuler(E.set(-p[i]!, s * p[i + 1]!, 0, 'XYZ'))
      i = JI[`hand${L}` as JointName] * 3; b[`hand${L}` as JointName].quaternion.setFromEuler(E.set(-p[i]!, s * p[i + 2]!, s * p[i + 1]!, 'XYZ'))
      i = JI[`shin${L}` as JointName] * 3; b[`shin${L}` as JointName].quaternion.setFromEuler(E.set(p[i]!, 0, 0))
      i = JI[`foot${L}` as JointName] * 3; b[`foot${L}` as JointName].quaternion.setFromEuler(E.set(p[i]!, 0, 0))
    }
  }

  /** Bends an arm so its hand lands on a point in chest space. */
  private solveArm(side: 1 | -1, target: THREE.Vector3, w: number) {
    const d = this.d, L = side > 0 ? 'L' : 'R', arm = this.bones[`arm${L}` as JointName], fore = this.bones[`fore${L}` as JointName], hand = this.bones[`hand${L}` as JointName], a = d.up, f = d.lo + d.H * 0.026
    V.copy(target).sub(arm.position)
    const dist = clamp(V.length(), Math.abs(a - f) + 0.01, (a + f) * 0.995)
    V.normalize()
    // Elbow points down and out.
    V2.set(side * 0.55, -1, -0.25); V2.addScaledVector(V, -V2.dot(V)).normalize()
    const ca = clamp((a * a + dist * dist - f * f) / (2 * a * dist), -1, 1), A = Math.acos(ca), bend = Math.PI - Math.acos(clamp((a * a + f * f - dist * dist) / (2 * a * f), -1, 1))
    YY.copy(V).multiplyScalar(-Math.cos(A)).addScaledVector(V2, -Math.sin(A)).normalize()
    Z.copy(V).addScaledVector(YY, -V.dot(YY)).normalize(); X.crossVectors(YY, Z)
    arm.quaternion.slerp(Q.setFromRotationMatrix(M.makeBasis(X, YY, Z)), w)
    fore.quaternion.slerp(Q.setFromEuler(E.set(-bend, 0, 0)), w); hand.quaternion.slerp(Q.identity(), w)
  }
  private reach(w: number) {
    const o = this.weapon!, s = o.object.scale.x
    if (o.stance === 'gun' || o.stance === 'pistol') {
      this.solveArm(-1, V3.set(0, -0.03, -0.05).multiplyScalar(s).add(o.object.position), w)
      this.solveArm(1, V3.copy(o.fore!).multiplyScalar(s).add(o.object.position), w)
    } else if (o.stance === 'carry') {
      for (const q of [1, -1] as const) { V3.copy(o.fore!).multiplyScalar(s); V3.x *= q; this.solveArm(q, V3.add(o.object.position), w) }
    } else if (o.nock) {
      if (this.drawMix < 0.02) return
      const b = this.bones
      for (const n of ['armL', 'foreL', 'handL'] as const) b[n].updateMatrix()
      o.object.updateMatrix()
      this.solveArm(-1, V3.copy(o.nock).applyMatrix4(o.object.matrix).applyMatrix4(b.handL.matrix).applyMatrix4(b.foreL.matrix).applyMatrix4(b.armL.matrix), w * this.drawMix)
    } else {
      // The left hand follows the shaft held in the right hand.
      const b = this.bones
      for (const n of ['armR', 'foreR', 'handR'] as const) b[n].updateMatrix()
      o.object.updateMatrix()
      V3.copy(o.fore!).applyMatrix4(o.object.matrix).applyMatrix4(b.handR.matrix).applyMatrix4(b.foreR.matrix).applyMatrix4(b.armR.matrix)
      this.solveArm(1, V3, w * 0.95)
    }
  }

  private updateCloth(dt: number) {
    if ((!this.cape && !this.scarf) || dt <= 0) return
    const b = this.bones, d = this.d, yaw = this.object.rotation.y, turn = clamp(angleDelta(this.lastYaw, yaw) / dt, -8, 8)
    this.lastYaw = yaw
    for (const j of ['hips', 'spine', 'chest'] as const) b[j].updateMatrix()
    M.multiplyMatrices(b.hips.matrix, b.spine.matrix).multiply(b.chest.matrix)
    const y = d.shY - d.chestY, wind = V3.set(-this.vx * 0.85 - turn * 0.5, -this.rise * 0.5, -this.vz * 0.95 - 0.5)
    const spine = X.set(0, 0, 0).applyMatrix4(M)
    if (this.cape) this.cape.update(V.set(this.capeWidth / 2, y + d.T * 0.07, -d.H * 0.052).applyMatrix4(M), V2.set(-this.capeWidth / 2, y + d.T * 0.07, -d.H * 0.052).applyMatrix4(M), YY.set(0, 0, -d.H * 0.035), wind, d.H * 0.105, spine.x, spine.z, Math.min(dt, 1 / 40), 0.03)
    if (this.scarf) this.scarf.update(V.set(d.H * 0.035, y + d.T * 0.13, -d.H * 0.075).applyMatrix4(M), V2.set(-d.H * 0.035, y + d.T * 0.1, -d.H * 0.075).applyMatrix4(M), YY.set(0, 0, -0.01), wind, d.H * 0.1, spine.x, spine.z, Math.min(dt, 1 / 40), 0.03)
  }

  dispose() {
    this.object.removeFromParent()
    // Bodies and weapons share geometry with others. The rest, such as a scarf's wrap, is this character's own.
    this.object.traverse((o) => { if (!o.userData.sharedGeometry) (o as THREE.Mesh).geometry?.dispose() })
    this.mesh.skeleton.dispose(); this.material.dispose()
    for (const c of [this.cape, this.scarf]) if (c) { c.mesh.geometry.dispose(); (c.mesh.material as THREE.Material).dispose() }
  }
}

/** The wrap around the neck that the scarf tail hangs from. */
function wrapScarf(bones: Record<JointName, THREE.Bone>, d: Dim, color: ColorLike) {
  const s = new Sculpt()
  s.torus(d.H * 0.052, d.H * 0.026, { at: [0, d.shY - d.chestY + d.T * 0.14, 0], rot: [0.12, 0, 0], color }); s.torus(d.H * 0.048, d.H * 0.023, { at: [0, d.shY - d.chestY + d.T * 0.19, 0.004], rot: [-0.08, 0, 0.06], color: shade(color, 0.06) })
  bones.chest.add(s.mesh())
}

/** Creates a person, robot or golem. */
export const humanoid = (o: HumanoidOptions = {}) => new Character(o)
