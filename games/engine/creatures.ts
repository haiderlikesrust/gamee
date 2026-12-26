import * as THREE from 'three'
import { tape } from './tape'
import { clamp, lerp, shade, smooth, TAU, toColor, type ColorLike, type Vec3 } from './math'
import { clayMaterial, type ClayMaterial } from './materials'
import { CREATURES, drawCreature, drawCrest, type CreatureDef } from './creatures-kit'
import './creatures-farm'
import './creatures-wild'
import './creatures-odd'
import { Motion, RigSculpt } from './rig'
import type { Ring } from './sculpt'

// Enemies that are not people. Same idea as humanoids: one skinned mesh each,
// animation computed from speed and a few triggers.

type BaseKind = 'drone' | 'hound' | 'crawler' | 'blob'
export type CreatureKind = BaseKind | (string & {})
export interface CreatureOptions {
  kind: CreatureKind
  /** Body size in metres. Defaults: drone 1, hound 1.1 (shoulder height), crawler 0.9, blob 1. */
  size?: number
  /** Three times the size, darker, spiked and slower. */
  boss?: boolean
  colors?: { main?: ColorLike; trim?: ColorLike; dark?: ColorLike; glow?: ColorLike }
}
type BoneDef = Record<string, { parent: string | null; at: Vec3 }>

const cache = new Map<string, { geo: THREE.BufferGeometry; names: string[]; defs: BoneDef }>()
const E = new THREE.Euler()
const BASE_CREST: Record<BaseKind, NonNullable<CreatureDef['crest']>> = {
  drone: [[0, 0.4, 0, 0.24, 'body'], [0.3, 0.26, -0.1, 0.2, 'body'], [-0.3, 0.26, -0.1, 0.2, 'body']], hound: [[0.12, 1.06, 0.26, 0.26, 'chest'], [-0.12, 1.06, 0.26, 0.26, 'chest'], [0.1, 1, -0.1, 0.22, 'body'], [-0.1, 1, -0.1, 0.22, 'body']],
  crawler: [[0, 0.74, 0.1, 0.28, 'body'], [0.2, 0.68, -0.1, 0.24, 'body'], [-0.2, 0.68, -0.1, 0.24, 'body'], [0, 0.72, -0.28, 0.24, 'body']], blob: [[0, 0.76, 0, 0.24, 'top'], [0.18, 0.68, 0, 0.2, 'top'], [-0.18, 0.68, 0, 0.2, 'top']],
}

const PALETTE: Record<BaseKind, { main: string; trim: string; dark: string; glow: string }> = {
  drone: { main: '#f1dfc6', trim: '#2f8f86', dark: '#34363f', glow: '#ff9a2e' },
  hound: { main: '#5b5470', trim: '#8a7f9e', dark: '#2f2a3c', glow: '#ff7a3c' },
  crawler: { main: '#8f3d34', trim: '#e9d3b4', dark: '#2f2a30', glow: '#ffb03c' },
  blob: { main: '#69c65b', trim: '#a9ec8d', dark: '#24482a', glow: '#fff3a8' },
}

function build(kind: BaseKind, C: { main: THREE.Color; trim: THREE.Color; dark: THREE.Color; glow: THREE.Color }): { s: RigSculpt; defs: BoneDef } {
  const s = new RigSculpt(0.8).paint({ rough: 0.6 }), defs: BoneDef = {}
  if (kind === 'drone') {
    defs.body = { parent: null, at: [0, 0, 0] }; defs.podL = { parent: 'body', at: [0.4, 0, 0] }; defs.podR = { parent: 'body', at: [-0.4, 0, 0] }; defs.eye = { parent: 'body', at: [0, 0, 0] }; defs.jet = { parent: 'body', at: [0, -0.4, 0] }
    s.paint({ bone: 'body' })
    s.ball([0.4, 0.38, 0.38], { color: C.main, seg: 26 })
    // Panel seams, a crown and a chin make the ball read as a machine.
    s.torus(0.4, 0.009, { color: shade(C.main, -0.35), seg: 32 }); s.torus(0.385, 0.009, { rot: [0, 0, Math.PI / 2], color: shade(C.main, -0.35), seg: 32 })
    s.loft([{ at: [0, 0.29, 0.25], w: 0.12, d: 0.05, n: 2.6 }, { at: [0, 0.39, 0.08], w: 0.19, d: 0.065, n: 2.6 }, { at: [0, 0.4, -0.1], w: 0.19, d: 0.06, n: 2.6 }, { at: [0, 0.31, -0.26], w: 0.12, d: 0.05, n: 2.6 }], { color: C.trim, seg: 18 })
    s.loft([{ at: [0, -0.28, 0], w: 0.26, d: 0.24, n: 2.6 }, { at: [0, -0.37, 0], w: 0.2, d: 0.18, n: 2.6 }], { color: C.trim, seg: 18 })
    s.lathe([[0.19, 0], [0.16, -0.08], [0.12, -0.08], [0.1, -0.02]], { at: [0, -0.4, 0], color: C.dark, seg: 20 })
    s.paint({ bone: 'jet' }); s.ball([0.11, 0.07, 0.11], { at: [0, -0.47, 0], color: C.glow, glow: 5 })
    s.paint({ bone: 'eye' })
    const ring = (r: number, z: number, c: ColorLike, g: number, t = 0.03) => s.cylinder(r, r, t, { at: [0, 0, z], rot: [Math.PI / 2, 0, 0], color: c, glow: g, seg: 30 })
    ring(0.25, 0.32, C.dark, 0, 0.12); ring(0.215, 0.38, C.glow, 1.1); ring(0.16, 0.392, shade(C.glow, -0.35), 0.6); ring(0.115, 0.402, C.glow, 2); ring(0.06, 0.412, mixWhite(C.glow), 6)
    s.mirror((q) => {
      s.paint({ bone: q > 0 ? 'podL' : 'podR' })
      s.cylinder(0.075, 0.075, 0.12, { at: [q * 0.42, 0, 0], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 16 }); s.cylinder(0.17, 0.17, 0.1, { at: [q * 0.49, 0, 0], rot: [0, 0, Math.PI / 2], color: C.trim, seg: 22, round: 0.035 }); s.cylinder(0.145, 0.145, 0.05, { at: [q * 0.555, 0, 0], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 20 })
      s.ball([0.1, 0.15, 0.15], { at: [q * 0.58, 0, 0], color: C.main, seg: 18 }); s.cylinder(0.034, 0.034, 0.26, { at: [q * 0.5, -0.13, 0.12], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 12 }); s.cylinder(0.024, 0.024, 0.02, { at: [q * 0.5, -0.13, 0.255], rot: [Math.PI / 2, 0, 0], color: C.glow, glow: 4, seg: 10 })
    })
  } else if (kind === 'hound') {
    Object.assign(defs, { body: { parent: null, at: [0, 0.78, 0] }, chest: { parent: 'body', at: [0, 0.03, 0.22] }, neck: { parent: 'chest', at: [0, 0.12, 0.2] }, head: { parent: 'neck', at: [0, 0.16, 0.16] }, jaw: { parent: 'head', at: [0, -0.05, 0.04] }, tail: { parent: 'body', at: [0, 0.08, -0.42] }, tail2: { parent: 'tail', at: [0, 0, -0.26] } })
    for (const [n, x, z, p] of [['fl', 0.17, 0.12, 'chest'], ['fr', -0.17, 0.12, 'chest'], ['bl', 0.15, -0.33, 'body'], ['br', -0.15, -0.33, 'body']] as const) { defs[`${n}1`] = { parent: p, at: [x, p === 'chest' ? -0.06 : -0.02, z] }; defs[`${n}2`] = { parent: `${n}1`, at: [0, -0.33, 0] }; defs[`${n}3`] = { parent: `${n}2`, at: [0, -0.31, 0] } }
    const Y = 0.78, L = (y: number, z: number, w: number, d: number, bone: Ring['bone']): Ring => ({ at: [0, Y + y, z], w, d, n: 2.3, bone })
    s.loft([L(0.04, -0.5, 0.08, 0.09, 'body'), L(0.03, -0.42, 0.16, 0.17, 'body'), L(0.03, -0.22, 0.17, 0.17, 'body'), L(0.05, 0, 0.17, 0.18, [['body', 0.6], ['chest', 0.4]]), L(0.05, 0.2, 0.215, 0.24, 'chest'), L(0.08, 0.38, 0.19, 0.22, 'chest'), L(0.14, 0.48, 0.12, 0.15, 'chest')], { color: C.main, seg: 20 })
    s.loft([{ at: [0, Y + 0.12, 0.36], w: 0.15, d: 0.16, bone: 'chest' }, { at: [0, Y + 0.24, 0.5], w: 0.115, d: 0.13, bone: 'neck' }, { at: [0, Y + 0.33, 0.6], w: 0.1, d: 0.11, bone: 'neck' }], { color: C.main, seg: 16 })
    for (let i = 0; i < 7; i++) { const t = i / 6; s.loft([{ at: [0, Y + lerp(0.34, 0.16, t), lerp(0.42, -0.42, t)], w: 0.035, d: 0.05 }, { at: [0, Y + lerp(0.52, 0.28, t) - Math.abs(t - 0.4) * 0.05, lerp(0.34, -0.54, t)], w: 0.006, d: 0.008 }], { color: C.trim, bone: t < 0.45 ? 'chest' : 'body', seg: 8 }) }
    s.loft([{ at: [0, Y + 0.32, 0.56], w: 0.1, d: 0.1, n: 2.4, bone: 'head' }, { at: [0, Y + 0.35, 0.66], w: 0.13, d: 0.115, n: 2.5, bone: 'head' }, { at: [0, Y + 0.32, 0.8], w: 0.085, d: 0.075, n: 2.6, bone: 'head' }, { at: [0, Y + 0.29, 0.95], w: 0.062, d: 0.052, n: 2.6, bone: 'head' }], { color: C.trim, seg: 16 })
    s.loft([{ at: [0, Y + 0.25, 0.66], w: 0.08, d: 0.035, bone: 'jaw' }, { at: [0, Y + 0.225, 0.9], w: 0.05, d: 0.025, bone: 'jaw' }], { color: C.dark, seg: 12 }); s.ball(0.03, { at: [0, Y + 0.31, 0.98], color: C.dark, bone: 'head' })
    s.mirror((q) => { s.ball([0.026, 0.018, 0.035], { at: [q * 0.087, Y + 0.375, 0.755], rot: [0, 0, q * 0.4], color: C.glow, glow: 6, bone: 'head' }); s.loft([{ at: [q * 0.075, Y + 0.42, 0.6], w: 0.035, d: 0.022, bone: 'head' }, { at: [q * 0.12, Y + 0.6, 0.53], w: 0.006, d: 0.006, bone: 'head' }], { color: C.main, seg: 8 }); for (let i = 0; i < 2; i++) s.loft([{ at: [q * 0.045, Y + 0.255, 0.86 + i * 0.05], w: 0.011, bone: 'head' }, { at: [q * 0.045, Y + 0.205, 0.87 + i * 0.05], w: 0.002, bone: 'head' }], { color: '#fff4e0', seg: 6 }) })
    s.loft([{ at: [0, Y + 0.08, -0.4], w: 0.07, bone: 'tail' }, { at: [0, Y + 0.09, -0.64], w: 0.06, bone: 'tail' }, { at: [0, Y + 0.09, -0.9], w: 0.045, bone: 'tail2' }, { at: [0, Y + 0.09, -1.05], w: 0.008, bone: 'tail2' }], { color: C.main, seg: 12 })
    for (const [n, x, z, f] of [['fl', 0.17, 0.34, 1], ['fr', -0.17, 0.34, 1], ['bl', 0.15, -0.33, 0], ['br', -0.15, -0.33, 0]] as const) {
      const y = f ? Y - 0.03 : Y - 0.02, b1 = `${n}1`, b2 = `${n}2`, b3 = `${n}3`
      s.loft([{ at: [x * 0.8, y + 0.08, z], w: 0.075, d: 0.1, bone: [[f ? 'chest' : 'body', 0.6], [b1, 0.4]] }, { at: [x, y - 0.08, z], w: 0.08, d: f ? 0.1 : 0.125, bone: b1 }, { at: [x, y - 0.29, z], w: 0.05, d: 0.06, bone: [[b1, 0.6], [b2, 0.4]] }, { at: [x, y - 0.42, z], w: 0.045, d: 0.05, bone: b2 }, { at: [x, y - 0.63, z], w: 0.038, bone: b2 }], { color: f ? C.main : shade(C.main, 0.04), seg: 14 })
      s.loft([{ at: [x, 0.055, z - 0.03], w: 0.055, d: 0.05, n: 2.5 }, { at: [x, 0.05, z + 0.06], w: 0.066, d: 0.048, n: 2.5 }, { at: [x, 0.04, z + 0.12], w: 0.05, d: 0.034, n: 2.4 }], { color: C.trim, bone: b3, seg: 14 }); for (let i = -1; i <= 1; i++) s.loft([{ at: [x + i * 0.032, 0.035, z + 0.12], w: 0.014, bone: b3 }, { at: [x + i * 0.034, 0.015, z + 0.18], w: 0.002, bone: b3 }], { color: C.dark, seg: 6 })
    }
  } else if (kind === 'crawler') {
    defs.body = { parent: null, at: [0, 0.42, 0] }; defs.head = { parent: 'body', at: [0, 0, 0.34] }
    s.paint({ bone: 'body' })
    s.loft([{ at: [0, 0.4, -0.52], w: 0.12, d: 0.1 }, { at: [0, 0.46, -0.34], w: 0.3, d: 0.24 }, { at: [0, 0.48, -0.08], w: 0.36, d: 0.28 }, { at: [0, 0.44, 0.18], w: 0.29, d: 0.21 }, { at: [0, 0.4, 0.34], w: 0.17, d: 0.13 }], { color: C.main, seg: 22 })
    for (let i = 0; i < 4; i++) s.loft([{ at: [-0.26 + i * 0.012, 0.52, -0.36 + i * 0.18], w: 0.03, d: 0.03 }, { at: [0, 0.74 - Math.abs(i - 1.4) * 0.05, -0.36 + i * 0.18], w: 0.05, d: 0.035 }, { at: [0.26 - i * 0.012, 0.52, -0.36 + i * 0.18], w: 0.03, d: 0.03 }], { color: C.trim, seg: 10 })
    for (let i = 0; i < 3; i++) s.ball([0.05, 0.04, 0.05], { at: [0, 0.75 - i * 0.03, -0.27 + i * 0.18], color: C.glow, glow: 2.4 })
    s.paint({ bone: 'head' }); s.ball([0.2, 0.15, 0.19], { at: [0, 0.4, 0.44], color: C.dark, seg: 18 }); s.mirror((q) => { s.ball(0.055, { at: [q * 0.085, 0.46, 0.58], color: C.glow, glow: 5 }); s.ball(0.03, { at: [q * 0.15, 0.42, 0.56], color: C.glow, glow: 4 }); s.tube([[q * 0.08, 0.33, 0.56], [q * 0.17, 0.29, 0.7], [q * 0.06, 0.27, 0.82]], (t) => lerp(0.04, 0.008, t), { color: C.trim, seg: 8 }) })
    for (let i = 0; i < 6; i++) {
      const q = i % 2 ? -1 : 1, row = Math.floor(i / 2), a = `leg${i}`, b = `shin${i}`, z = 0.22 - row * 0.26, out = [0.5, 0.06, -0.45][row]!
      defs[a] = { parent: 'body', at: [q * 0.26, 0, z] }; defs[b] = { parent: a, at: [q * 0.3, 0.2, out * 0.26] }
      const k: Vec3 = [q * 0.56, 0.62, z + out * 0.26], f: Vec3 = [q * 0.86, 0.0, z + out * 0.6]
      s.loft([{ at: [q * 0.24, 0.42, z], w: 0.065, bone: a }, { at: [(q * 0.24 + k[0]) / 2, 0.55, (z + k[2]) / 2], w: 0.058, bone: a }, { at: k, w: 0.05, bone: [[a, 0.5], [b, 0.5]] }], { color: C.main, seg: 10 }); s.ball(0.07, { at: k, color: C.trim, bone: b }); s.loft([{ at: k, w: 0.052, bone: b }, { at: [lerp(k[0], f[0], 0.5), 0.32, lerp(k[2], f[2], 0.5)], w: 0.044, bone: b }, { at: f, w: 0.01, bone: b }], { color: C.dark, seg: 10 })
    }
  } else {
    defs.body = { parent: null, at: [0, 0, 0] }; defs.top = { parent: 'body', at: [0, 0.45, 0] }
    const mixB = (t: number): Ring['bone'] => [['body', 1 - t], ['top', t]]
    s.loft([{ at: [0, 0.03, 0], w: 0.42, bone: mixB(0) }, { at: [0, 0.12, 0], w: 0.5, bone: mixB(0) }, { at: [0, 0.3, 0], w: 0.48, bone: mixB(0.3) }, { at: [0, 0.52, 0], w: 0.4, bone: mixB(0.8) }, { at: [0, 0.7, 0], w: 0.26, bone: mixB(1) }, { at: [0, 0.78, 0], w: 0.1, bone: mixB(1) }], { color: C.main, rough: 0.22, seg: 26, shade: 0.3 })
    s.paint({ bone: 'top' }); s.ball([0.13, 0.08, 0.05], { at: [-0.13, 0.64, 0.2], rot: [-0.7, 0, 0.3], color: C.trim, rough: 0.15, shade: 0 }); s.mirror((q) => { s.ball([0.062, 0.088, 0.035], { at: [q * 0.15, 0.42, 0.415], rot: [-0.15, q * 0.3, 0], color: C.dark, rough: 0.1 }); s.ball([0.02, 0.026, 0.014], { at: [q * 0.14 + 0.02, 0.455, 0.45], color: '#ffffff', glow: 1 }) }); s.capsule(0.018, 0.14, { at: [0, 0.31, 0.468], rot: [0, 0, Math.PI / 2], color: C.dark, seg: 8 })
  }
  return { s, defs }
}
const mixWhite = (c: THREE.Color) => c.clone().lerp(new THREE.Color('#ffffff'), 0.45)

export class Creature {
  /** Feet at y = 0 (a drone's origin is its centre). Faces +Z. */
  readonly object = new THREE.Group()
  readonly mesh: THREE.SkinnedMesh
  readonly bones: Record<string, THREE.Bone> = {}
  readonly material: ClayMaterial
  readonly kind: CreatureKind
  readonly size: number
  readonly radius: number
  readonly height: number
  private speed = 0; private phase = tape.looks.next() * TAU; private clock = tape.looks.next() * 9
  private attackT = 0; private attackFor = 0; private attackHit: (() => void) | null = null; private dead = 0; private isDead = false
  private vx = 0; private vz = 0; private hurt = 0; private flashLeft = 0; private flashFor = 1
  private readonly def: CreatureDef | undefined; private readonly motion: Motion | null = null
  constructor(o: CreatureOptions) {
    const def = (this.def = CREATURES[o.kind]), base = o.kind as BaseKind
    if (!def && !PALETTE[base]) throw new Error(`Unknown creature "${o.kind}". Kinds: ${[...Object.keys(PALETTE), ...Object.keys(CREATURES)].join(', ')}`)
    this.kind = o.kind; this.size = o.size ?? (def ? 1 : { drone: 1, hound: 1.1, crawler: 0.9, blob: 1 }[base]) * (o.boss ? 3 : 1)
    const p = def?.colors ?? PALETTE[base], C = { main: toColor(o.colors?.main ?? p.main), trim: toColor(o.colors?.trim ?? p.trim), dark: toColor(o.colors?.dark ?? p.dark), glow: toColor(o.colors?.glow ?? p.glow) }
    const key = o.kind + (o.boss ? '!' : '') + Object.values(C).map((c) => c.getHexString()).join()
    let g = cache.get(key)
    if (!g) { const { s, defs } = def ? drawCreature(def, C, !!o.boss) : build(base, C); if (!def && o.boss) drawCrest(s, BASE_CREST[base], C); g = { geo: s.build(), names: s.boneNames, defs }; cache.set(key, g) }
    for (const [n, q] of Object.entries(g.defs)) { const b = new THREE.Bone(); b.name = n; b.position.set(...q.at); this.bones[n] = b; if (q.parent) this.bones[q.parent]!.add(b) }
    this.material = clayMaterial()
    this.mesh = new THREE.SkinnedMesh(g.geo, this.material)
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.userData.sharedGeometry = true; this.mesh.userData.ownMaterial = true
    this.object.add(this.bones.body!, this.mesh); this.object.updateMatrixWorld(true)
    this.mesh.bind(new THREE.Skeleton(g.names.map((n) => this.bones[n]!)), new THREE.Matrix4())
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, def?.air ? 0 : 0.4, 0), def?.reach ?? 1.7)
    this.object.scale.setScalar(this.size)
    this.object.userData.smooth = true
    this.radius = (def?.radius ?? { drone: 0.5, hound: 0.42, crawler: 0.55, blob: 0.5 }[base]) * this.size
    this.height = (def?.height ?? { drone: 0.9, hound: 1.25, crawler: 0.8, blob: 0.8 }[base]) * this.size
    if (def) { this.motion = new Motion(this.bones, g.defs); this.update(0) }
  }
  move(vx: number, vz: number) { const y = this.object.rotation.y, s = Math.sin(y), c = Math.cos(y); this.vx = vx * c - vz * s; this.vz = vx * s + vz * c; this.speed = Math.hypot(vx, vz); return this }
  /** Lunge, bite or recoil. onHit fires at the moment of contact. */
  attack(seconds = 0.5, onHit?: () => void) { this.attackT = this.attackFor = seconds; this.attackHit = onHit ?? null; return seconds }
  flash(color: ColorLike = '#ffffff', seconds = 0.12, strength = 0.85) { const c = toColor(color); this.material.flash.value.set(c.r, c.g, c.b, strength); this.peak = strength; this.flashLeft = this.flashFor = seconds; this.hurt = 1; return this }
  private peak = 1
  /** A flash is still to be seen. */
  get lit() { return this.flashLeft > 0 }
  /** Plays the death animation: falls and shrinks over about a second. */
  die() { this.isDead = true; return this }
  /** Stands up again, as if nothing had happened, so a figure can be used for the next guest or round. */
  revive() { this.isDead = false; this.dead = this.hurt = this.attackT = this.flashLeft = 0; this.attackHit = null; this.material.flash.value.w = 0; this.update(0); return this }

  update(dt: number) {
    const b = this.bones, k = (r: number) => 1 - Math.exp(-r * dt)
    this.clock += dt; this.hurt += (0 - this.hurt) * k(9)
    let at = 0
    if (this.attackT > 0) { this.attackT = Math.max(0, this.attackT - dt); const u = 1 - this.attackT / this.attackFor; at = u < 0.4 ? -smooth(u / 0.4) * 0.6 : u < 0.55 ? lerp(-0.6, 1, (u - 0.4) / 0.15) : 1 - smooth((u - 0.55) / 0.45); if (u >= 0.5 && this.attackHit) { this.attackHit(); this.attackHit = null } }
    if (this.isDead) this.dead = Math.min(1, this.dead + dt * 1.6)
    const rot = (n: string, x: number, y = 0, z = 0) => b[n]!.quaternion.setFromEuler(E.set(x, y, z)), t = this.clock, D = this.dead
    if (this.motion) this.pose(this.motion, dt, at)
    else if (this.kind === 'drone') {
      b.body!.position.y = Math.sin(t * 2.3) * 0.05
      const tx = clamp(this.vz * 0.045, -0.4, 0.4) - at * 0.3 - this.hurt * 0.35, tz = clamp(-this.vx * 0.055, -0.5, 0.5)
      this.leanX += (tx - this.leanX) * k(8); this.leanZ += (tz - this.leanZ) * k(8)
      rot('body', this.leanX + D * 1.8, D * 5, this.leanZ + D * 0.8); rot('podL', this.leanX * 1.4 + Math.sin(t * 1.7) * 0.08); rot('podR', this.leanX * 1.4 - Math.sin(t * 1.9) * 0.08)
      b.eye!.scale.setScalar(1 + Math.max(0, at) * 0.16); b.jet!.scale.set(1, 1 + Math.sin(t * 40) * 0.12 + this.speed * 0.05, 1).multiplyScalar(1 - D)
    } else if (this.kind === 'hound') {
      const run = clamp(this.speed / 6), m = clamp(this.speed / 1.2); this.phase += dt * (4 + this.speed * 1.55)
      const p = this.phase, gallop = smooth((run - 0.45) * 3), leg = (n: string, off: number, back: boolean) => { const q = p + off, sw = Math.sin(q) * lerp(0.4, 0.85, run) * m, li = Math.max(0, Math.cos(q + 0.4)) * lerp(0.7, 1.3, run) * m; rot(`${n}1`, -sw + (back ? -0.25 : 0.12) + D * 0.6); rot(`${n}2`, (back ? 0.5 : -0.2) + li * (back ? 0.9 : 1) + D * 0.8); rot(`${n}3`, (back ? -0.25 : 0.08) + sw * 0.6 - li * 0.3) }
      leg('fl', 0, false); leg('fr', lerp(Math.PI, 0.7, gallop), false); leg('bl', lerp(Math.PI, 2.9, gallop), true); leg('br', lerp(0, 3.5, gallop), true)
      b.body!.position.set(0, 0.78 + Math.abs(Math.sin(p)) * 0.05 * m - D * 0.5 + at * 0.05, at * 0.22); rot('body', Math.sin(p + 0.6) * 0.13 * gallop - Math.max(0, at) * 0.25, 0, D * 1.4); rot('chest', -Math.sin(p + 0.6) * 0.16 * gallop + (at < 0 ? -at * 0.3 : -at * 0.2)); rot('neck', 0.1 - at * 0.2 - this.hurt * 0.4, Math.sin(t * 0.9) * 0.12 * (1 - m)); rot('head', 0.05 + at * 0.35 + this.hurt * 0.3); rot('jaw', 0.12 + Math.max(0, -at) * 1.0); rot('tail', 0.35 - run * 0.25, Math.sin(t * 3.4) * 0.35); rot('tail2', 0.2, Math.sin(t * 3.4 - 0.9) * 0.45)
    } else if (this.kind === 'crawler') {
      const m = clamp(this.speed / 0.8); this.phase += dt * (3 + this.speed * 3.1)
      for (let i = 0; i < 6; i++) { const q = i % 2 ? -1 : 1, off = (i + Math.floor(i / 2)) % 2 ? Math.PI : 0, sw = Math.sin(this.phase + off) * 0.42 * m, up = Math.max(0, Math.cos(this.phase + off)) * 0.45 * m + (i < 2 && at < 0 ? -at * 1.0 : 0); rot(`leg${i}`, 0, -q * sw, q * (up - D * 1.1)); rot(`shin${i}`, 0, 0, q * (-up * 0.4 + D * 1.7)) }
      b.body!.position.set(0, 0.42 + Math.sin(t * 2.4) * 0.018 + Math.abs(Math.sin(this.phase)) * 0.03 * m - D * 0.2, at * 0.25); rot('body', at < 0 ? at * 0.35 : at * 0.2, 0, Math.sin(this.phase) * 0.05 * m + D * Math.PI); rot('head', -at * 0.4 - this.hurt * 0.4)
    } else {
      const m = clamp(this.speed / 1); this.phase += dt * (4 + this.speed * 1.5)
      const hop = Math.max(0, Math.sin(this.phase)) * m, sq = 1 + Math.sin(this.phase) * 0.16 * m + Math.sin(t * 3) * 0.03 + at * 0.25 - this.hurt * 0.25
      b.body!.position.y = hop * 0.35; b.body!.scale.set(1 / Math.sqrt(sq), sq * (1 - D * 0.9), 1 / Math.sqrt(sq)).multiplyScalar(1 + D * 0.3); rot('top', clamp(this.vz * 0.05, -0.3, 0.3) + at * 0.35, Math.sin(t) * 0.05, Math.sin(t * 2.1) * 0.05)
    }
    if (this.flashLeft > 0) { this.flashLeft -= dt; this.material.flash.value.w = Math.max(0, this.flashLeft / this.flashFor) * this.peak }
  }
  /** Hands the numbers of this update to a kind from the registry. Big ones move slower. */
  private pose(r: Motion, dt: number, at: number) {
    const slow = 1 / Math.sqrt(Math.max(1, this.size)), k = 1 - Math.exp(-9 * dt), z = this.size, g = this.def!.gait
    r.dt = dt; r.t += dt * slow; r.speed = this.speed / z; r.vx = this.vx / z; r.vz = this.vz / z; r.at = at; r.hurt = this.hurt; r.dead = this.dead; r.yaw = this.object.rotation.y
    r.m += (clamp(r.speed / 0.9) - r.m) * k; r.run += (clamp((r.speed - 1.6) / 3.4) - r.run) * k; r.phase += dt * (g[0] * slow + r.speed * g[1])
    r.leanX += (clamp(r.vz * 0.05, -0.45, 0.45) - r.leanX) * k; r.leanZ += (clamp(-r.vx * 0.06, -0.5, 0.5) - r.leanZ) * k
    this.def!.pose(r)
  }
  private leanX = 0; private leanZ = 0
  dispose() { this.object.removeFromParent(); this.mesh.skeleton.dispose(); this.material.dispose() }
}
/** Creates an animal, monster or machine. Kinds are listed in docs/models.md. */
export const creature = (o: CreatureOptions) => new Creature(o)
