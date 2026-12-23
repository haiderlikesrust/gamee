import * as THREE from 'three'
import { surface } from './materials'
import { lerp, shade, toColor, type ColorLike, type Vec3 } from './math'
import type { Weapon, WeaponColors } from './models'
import { RigSculpt } from './rig'

// The registry behind weapon(kind): a drawing, how it is held and how it is
// used. Blades and tools point up (+Y) with their edge toward +Z, things that
// aim point along +Z. The origin is where the right hand holds it.

export type Stance = Weapon['stance']

/** Arm pose of one way to hold something: [forward, outward, twist] per joint, as in animation clips. */
export interface StancePose {
  arm: readonly [number, number?, number?]; fore: readonly [number, number?]; hand?: number
  /** Turns the wrist so the thing stays upright whatever the arm does. */
  level?: boolean
  /** Share of the walking arm swing that is left. */
  swing: number
  /** The left arm, where it does not simply follow the shaft. */
  left?: { arm: readonly [number, number?, number?]; fore: readonly [number, number?] }
}
export const STANCES: Partial<Record<Stance, StancePose>> = {
  upright: { arm: [0.42, 0.3], fore: [1.0], level: true, swing: 0.3 },
  torch: { arm: [0.75, 0.42], fore: [1.35], level: true, swing: 0.2 },
  point: { arm: [0.3, 0.1], fore: [1.27], hand: 0, swing: 0.12 },
  rod: { arm: [0.35, 0.1], fore: [1.15], hand: -0.35, swing: 0.2 },
  mic: { arm: [0.95, 0.12], fore: [2.05], hand: -0.15, swing: 0.12 },
  club: { arm: [0.5, -0.12], fore: [0.12], hand: -1.55, swing: 0.15 },
  fists: { arm: [0.72, 0.16], fore: [2.0], swing: 0.1, left: { arm: [0.98, 0.1], fore: [1.75] } },
  bow: { arm: [0.1, 0.14], fore: [0.35], swing: 0.6, left: { arm: [0.45, 0.42], fore: [0.75] } },
}

/** Colours a drawing gets, wood included. */
export interface WeaponPaint { main: THREE.Color; trim: THREE.Color; glow: THREE.Color; dark: THREE.Color; metal: THREE.Color; wood: THREE.Color }

export interface WeaponDef {
  stance: Stance
  colors?: WeaponColors & { wood?: ColorLike }
  /** Barrel end or blade tip, middle of the blade, and where the left hand goes. */
  tip: Vec3; root?: Vec3; fore?: Vec3
  /** Animation clips that suit it, played in turn by character.attack(). */
  clips: readonly string[]
  /** t is 0 at rest, 1 fully drawn and -1 when nothing is loaded. Only kinds with `bends` see anything but 0. */
  draw(s: RigSculpt, C: WeaponPaint, t: number): void
  /** The piece for the left hand, for pairs. */
  left?(s: RigSculpt, C: WeaponPaint): void
  bends?: boolean
  /** Where the string is held at rest and fully drawn. */
  nock?: readonly [Vec3, Vec3]
}

export const WEAPONS: Record<string, WeaponDef> = {}
/** Adds a kind of your own to weapon(), hold() and first person. */
export function defineWeapon(kind: string, def: WeaponDef) { WEAPONS[kind] = def }

const metalLook = { metal: 0.7, rough: 0.32 }, KEYS = ['main', 'trim', 'glow', 'dark', 'metal', 'wood'] as const
const DEFAULTS: Record<(typeof KEYS)[number], ColorLike> = { main: '#f1dfc6', trim: '#2f8f86', glow: '#ff9a2e', dark: '#34363f', metal: '#c9ced6', wood: '#7a4f34' }
const cache = new Map<string, THREE.BufferGeometry>()

/** Geometry is shared by every copy with the same colours. */
function geometry(kind: string, def: WeaponDef, colors: Record<string, ColorLike | undefined>, part: 'draw' | 'left') {
  const C = Object.fromEntries(KEYS.map((k) => [k, toColor(colors[k] ?? def.colors?.[k] ?? DEFAULTS[k])])) as unknown as WeaponPaint
  const key = `${kind} ${part} ${KEYS.map((k) => C[k].getHexString()).join()}`
  let g = cache.get(key)
  if (g) return g
  const build = (t: number) => { const s = new RigSculpt(0.85).paint({ rough: 0.55, shade: 0.1 }); if (part === 'left') def.left!(s, C); else def.draw(s, C, t); return s.build() }
  g = build(0)
  if (def.bends && part === 'draw') {
    g.morphAttributes.position = [1, -1].map((t) => { const m = build(t), p = m.getAttribute('position'); if (p.count !== g!.getAttribute('position').count) throw new Error(`Weapon "${kind}" must draw the same shapes for every t`); m.dispose(); return p })
    g.computeBoundingSphere()
  }
  cache.set(key, g)
  return g
}
const mesh = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, surface('plain')); m.castShadow = m.receiveShadow = true; m.userData.sharedGeometry = true; return m }
const mark = (o: THREE.Object3D, at: Vec3) => { const e = new THREE.Object3D(); e.position.set(...at); o.add(e); return e }

export function buildWeapon(kind: string, def: WeaponDef, colors: Record<string, ColorLike | undefined>): Weapon {
  const object = new THREE.Group(), body = mesh(geometry(kind, def, colors, 'draw'))
  object.add(body)
  const w: Weapon = { kind, object, tip: mark(object, def.tip), root: mark(object, def.root ?? [def.tip[0] * 0.5, def.tip[1] * 0.5, def.tip[2] * 0.5]), fore: def.fore ? new THREE.Vector3(...def.fore) : null, stance: def.stance, clips: def.clips }
  if (def.left) { w.left = new THREE.Group(); w.left.add(mesh(geometry(kind, def, colors, 'left'))) }
  if (def.bends) {
    const m = body.morphTargetInfluences!, [a, b] = def.nock ?? []
    w.pull = 0
    if (a) w.nock = new THREE.Vector3(...a)
    w.draw = (t) => { w.pull = m[0] = Math.min(1, Math.max(0, t)); m[1] = 0; if (a && b) w.nock!.set(lerp(a[0], b[0], m[0]!), lerp(a[1], b[1], m[0]!), lerp(a[2], b[2], m[0]!)) }
    w.loose = () => { w.draw!(0); m[1] = 1 }
  }
  return w
}

/**
 * Makes any object something a character can hold, with the origin at the right hand:
 * hero.hold(handheld(crate, 'carry', { fore: [0.25, 0, 0] })).
 */
export function handheld(object: THREE.Object3D, stance: Stance = 'upright', o: { tip?: Vec3; fore?: Vec3; clips?: readonly string[] } = {}): Weapon {
  const g = new THREE.Group(); g.add(object)
  return { kind: 'handheld', object: g, tip: mark(g, o.tip ?? [0, 0.3, 0]), root: mark(g, [0, 0, 0]), fore: o.fore ? new THREE.Vector3(...o.fore) : stance === 'carry' ? new THREE.Vector3(0.18, 0, 0) : null, stance, clips: o.clips ?? ['throw'] }
}

// ---- Shapes several kinds share ----------------------------------------------

/** Round handle along Y with a wrap of rings. */
export function haft(s: RigSculpt, from: number, to: number, r: number, C: WeaponPaint, o: { wrap?: readonly [number, number]; bow?: number; knob?: boolean } = {}) {
  const mid = (from + to) / 2, b = o.bow ?? 0
  s.loft([{ at: [0, from, 0], w: r * 1.08 }, { at: [0, lerp(from, mid, 0.6), b * 0.7], w: r }, { at: [0, mid, b], w: r * 0.96 }, { at: [0, lerp(mid, to, 0.5), b * 0.6], w: r * 0.98 }, { at: [0, to, 0], w: r }], { color: C.wood, seg: 10 })
  if (o.wrap) { const [a, z] = o.wrap, n = Math.max(3, Math.round((z - a) / 0.04)); s.loft([{ at: [0, a, 0], w: r * 1.18 }, { at: [0, z, 0], w: r * 1.18 }], { color: shade(C.wood, -0.35), seg: 10 }); for (let i = 0; i <= n; i++) s.torus(r * 1.16, r * 0.24, { at: [0, lerp(a, z, i / n), 0], color: shade(C.wood, -0.45), seg: 10 }) }
  if (o.knob) s.ball([r * 1.7, r * 1.5, r * 1.7], { at: [0, from - r * 0.6, 0], color: C.trim, ...metalLook, seg: 12 })
}
/** Flat blade standing along Y. Rows are [y, back or forward, half width, half thickness]. */
export function blade(s: RigSculpt, rows: readonly (readonly [number, number, number, number])[], color: ColorLike, o: { edge?: 'x' | 'z'; metal?: number; glow?: number } = {}) {
  const x = o.edge === 'x'
  s.loft(rows.map(([y, z, w, t]) => ({ at: [0, y, z] as Vec3, w: x ? w : t, d: x ? t : w, n: 1.25 })), { color, metal: o.metal ?? 0.72, rough: 0.28, seg: 12, shade: 0, ...(o.glow ? { glow: o.glow } : {}) })
}
/** Pistol grip under a gun. */
export const pistolGrip = (s: RigSculpt, z: number, C: WeaponPaint, y = 0) => s.box([0.046, 0.15, 0.066], { at: [0, y - 0.03, z], rot: [0.25, 0, 0], color: C.dark, round: 0.02 })
/** Barrel or pipe lying along Z. */
export const pipe = (s: RigSculpt, y: number, z0: number, z1: number, r: number, look: object, seg = 14) => s.cylinder(r, r, z1 - z0, { at: [0, y, (z0 + z1) / 2], rot: [Math.PI / 2, 0, 0], seg, ...look })
export { metalLook }
