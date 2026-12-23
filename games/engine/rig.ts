import * as THREE from 'three'
import { clamp, shade, TAU, toColor, type ColorLike, type Vec3 } from './math'
import { Sculpt, type BoneRef, type ShapeOptions } from './sculpt'

// Shared tools for the creatures and vehicles that draw as one skinned mesh:
// a sculpt that knows its joints, and small shapes both of them need.

export type JointDefs = Record<string, { parent: string | null; at: Vec3 }>

/** A sculpt with named joints. Joints and shapes are both placed in model space, as the model stands at rest. */
export class RigSculpt extends Sculpt {
  readonly defs: JointDefs = {}
  private spots: Record<string, Vec3> = {}

  /** Adds a joint. Everything painted with this bone turns around `at`. */
  joint(name: string, at: Vec3, parent: string | null = 'body') {
    const p = parent === null || name === 'body' ? null : parent, q = p ? this.spots[p] : undefined
    if (p && !q) throw new Error(`Joint "${name}" needs its parent "${p}" first`)
    this.spots[name] = at
    this.defs[name] = { parent: p, at: q ? [at[0] - q[0], at[1] - q[1], at[2] - q[2]] : at }
    return this
  }

  /** Flat shape for wings, fins, sails and leaves. Sections run along X: [x, y, z, half chord, half thickness]. */
  slab(sections: readonly (readonly [number, number, number, number, number])[], o: ShapeOptions & { seg?: number; n?: number } = {}) {
    const seg = o.seg ?? 10, pw = 2 / (o.n ?? 2.2), pos: number[] = [], idx: number[] = [], rows: (readonly [number, number, number, number, number])[] = []
    const a = sections[0]!, b = sections[sections.length - 1]!, out = Math.sign(b[0] - a[0]) || 1
    rows.push([a[0] - out * a[4] * 0.6, a[1], a[2], a[3] * 0.8, a[4] * 0.4], ...sections, [b[0] + out * b[4] * 0.6, b[1], b[2], b[3] * 0.8, b[4] * 0.4])
    for (const [x, y, z, c, t] of rows) for (let j = 0; j < seg; j++) { const u = (j / seg) * TAU, k = Math.cos(u), s = Math.sin(u); pos.push(x, y + Math.sign(s) * Math.abs(s) ** pw * t, z + Math.sign(k) * Math.abs(k) ** pw * c) }
    const tri = (i: number, j: number, k: number) => (out > 0 ? idx.push(i, j, k) : idx.push(i, k, j))
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < seg; j++) { const p = i * seg + j, q = i * seg + ((j + 1) % seg); tri(p, p + seg, q + seg); tri(p, q + seg, q) }
    for (let j = 1; j < seg - 1; j++) { const e = (rows.length - 1) * seg; tri(0, j, j + 1); tri(e, e + j + 1, e + j) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
    this.geometry(g, o); g.dispose()
    return this
  }

  /** Plain box in 12 triangles, for tyre lugs, track links and other things that come in dozens. */
  brick(size: Vec3, o: ShapeOptions = {}) { const g = new THREE.BoxGeometry(size[0], size[1], size[2]); this.geometry(g, o); g.dispose(); return this }
  /** Small boxes bevel with one face per edge: a third of the triangles, same soft look. */
  override box(size: Vec3, o: ShapeOptions & { round?: number; seg?: number } = {}) {
    const min = Math.min(size[0], size[1], size[2]), r = clamp(o.round ?? Math.min(0.12, min * 0.22), 0.001, min / 2 - 0.0005)
    if (o.seg || r > 0.06) return super.box(size, o)
    const g = bevel(size, r); this.geometry(g, o); g.dispose()
    return this
  }

  /** A pointed cone from `at`, leaning toward `to`: horns, claws, teeth, spikes, thorns. */
  spike(at: Vec3, to: Vec3, r: number, o: ShapeOptions & { seg?: number; bend?: Vec3 } = {}) {
    const n = o.seg ?? 7, b = o.bend ?? [0, 0, 0], pos: number[] = [], idx: number[] = []
    AX.set(to[0] - at[0], to[1] - at[1], to[2] - at[2]).normalize(); SIDE.set(Math.abs(AX.y) > 0.9 ? 1 : 0, Math.abs(AX.y) > 0.9 ? 0 : 1, 0).cross(AX).normalize(); UP.crossVectors(AX, SIDE)
    for (const [k, w, m] of [[-0.12, 0.6, 0], [0, 1, 0], [0.5, 0.62, 1]] as const) for (let i = 0; i < n; i++) { const a = (i / n) * TAU, c = Math.cos(a) * r * w, d = Math.sin(a) * r * w; for (let q = 0; q < 3; q++) pos.push(at[q]! + (to[q]! - at[q]!) * k + b[q]! * m + SIDE.getComponent(q) * c + UP.getComponent(q) * d) }
    pos.push(...to)
    for (let i = 0; i < n; i++) { const e = (i + 1) % n; for (const k of [0, n]) idx.push(k + i, k + e, k + n + e, k + i, k + n + e, k + n + i); idx.push(2 * n + i, 2 * n + e, 3 * n) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
    this.geometry(g, o); g.dispose()
    return this
  }

  /** A pair of eyes. soft: dark and shiny with a highlight. glow: lit slits for things that bite. */
  eyes(x: number, y: number, z: number, r: number, o: { bone?: BoneRef; glow?: ColorLike; white?: boolean; turn?: number; slant?: number; dark?: ColorLike } = {}) {
    return this.mirror((q) => {
      const rot: Vec3 = [0, q * (o.turn ?? 0.35), q * (o.slant ?? 0)], on = o.bone === undefined ? {} : { bone: o.bone }
      if (o.glow !== undefined) { this.ball([r, r * 0.62, r * 0.6], { at: [q * x, y, z], rot, color: o.glow, glow: 5, ...on }); return }
      if (o.white) this.ball([r * 1.35, r * 1.5, r * 0.8], { at: [q * x, y, z - r * 0.12], rot, color: '#fffdf6', rough: 0.3, shade: 0, ...on })
      this.ball([r, r * 1.2, r * 0.7], { at: [q * x, y, z + (o.white ? r * 0.35 : 0)], rot, color: o.dark ?? '#241c22', rough: 0.12, shade: 0, ...on })
      this.ball(r * 0.32, { at: [q * x + r * 0.25, y + r * 0.45, z + r * (o.white ? 0.95 : 0.6)], color: '#ffffff', glow: 0.8, seg: 8, ...on })
    })
  }
}

const AX = new THREE.Vector3(), SIDE = new THREE.Vector3(), UP = new THREE.Vector3()
/** Box of 24 corners with face normals, so the cut edges shade round. */
function bevel(size: Vec3, r: number) {
  const pos: number[] = [], nor: number[] = [], idx: number[] = []
  for (let c = 0; c < 8; c++) for (let a = 0; a < 3; a++) for (let k = 0; k < 3; k++) { const s = c & (1 << k) ? 1 : -1; pos.push(s * (size[k]! / 2 - (k === a ? 0 : r))); nor.push(k === a ? s : 0) }
  const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3()
  const tri = (i: number, j: number, k: number) => { A.fromArray(pos, i * 3); B.fromArray(pos, j * 3).sub(A); D.fromArray(pos, k * 3).sub(A); if (B.cross(D).dot(A) < 0) idx.push(i, k, j); else idx.push(i, j, k) }
  for (let a = 0; a < 3; a++) { const u = 1 << ((a + 1) % 3), v = 1 << ((a + 2) % 3), n = 1 << a; for (const s of [0, n]) { tri(s * 3 + a, (s | u) * 3 + a, (s | u | v) * 3 + a); tri(s * 3 + a, (s | u | v) * 3 + a, (s | v) * 3 + a) } for (const c of [0, u, v, u | v]) { const b = (a + 1) % 3, d = (a + 2) % 3; tri(c * 3 + b, (c | n) * 3 + b, (c | n) * 3 + d); tri(c * 3 + b, (c | n) * 3 + d, c * 3 + d) } }
  for (let c = 0; c < 8; c++) tri(c * 3, c * 3 + 1, c * 3 + 2)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx)
  return g
}

export interface RigColors { main: THREE.Color; trim: THREE.Color; dark: THREE.Color; glow: THREE.Color }
export const rigColors = (c: Partial<Record<keyof RigColors, ColorLike>>, d: Record<keyof RigColors, ColorLike>): RigColors => ({ main: toColor(c.main ?? d.main), trim: toColor(c.trim ?? d.trim), dark: toColor(c.dark ?? d.dark), glow: toColor(c.glow ?? d.glow) })

/** Wheel lying on its axle (X), centred on `at`. */
export function drawWheel(s: RigSculpt, at: Vec3, r: number, w: number, o: { tyre?: ColorLike; hub?: ColorLike; spokes?: ColorLike; lugs?: number; bone: string; big?: boolean }) {
  s.group({ at, rot: [0, 0, Math.PI / 2] }, () => {
    const tyre = o.tyre ?? '#26272d', hub = o.hub ?? '#d9d4c8', spokes = o.spokes ?? shade(hub, -0.3), bone = o.bone
    s.lathe([[r * 0.6, -w / 2], [r * 0.88, -w / 2], [r, -w * 0.32], [r, w * 0.32], [r * 0.88, w / 2], [r * 0.6, w / 2]], { color: tyre, rough: 0.92, seg: 18, shade: 0, bone })
    s.lathe([[0, -w * 0.36], [r * 0.52, -w * 0.36], [r * 0.62, -w * 0.46], [r * 0.62, w * 0.46], [r * 0.52, w * 0.36], [0, w * 0.36]], { color: hub, rough: 0.35, seg: 16, shade: 0, bone })
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; s.brick([r * 0.14, w * 0.86, r * 0.42], { at: [Math.sin(a) * r * 0.3, 0, Math.cos(a) * r * 0.3], rot: [0, a, 0], color: spokes, bone }) }
    for (let i = 0; i < (o.lugs ?? 0); i++) { const a = (i / o.lugs!) * TAU; s.brick([r * 0.16, w * 0.96, r * 0.14], { at: [Math.sin(a) * r, 0, Math.cos(a) * r], rot: [0, a, 0], color: tyre, bone }) }
  })
}

/** Joints turned with one call each, and the numbers every pose needs. Made once per creature. */
export class Motion {
  /** Own clock, step phase in radians, seconds of this update. */
  t = 0; phase = 0; dt = 0
  /** Speed and velocity in the creature's own space, in its own sizes: 1 is one body length for any scale. */
  speed = 0; vx = 0; vz = 0
  /** 0 standing to 1 moving, and 0 walking to 1 running. */
  m = 0; run = 0
  /** Attack: -0.6 winding up, 1 at the blow, 0 at rest. */
  at = 0
  /** 1 right after a hit, fading. 0 alive to 1 fallen. */
  hurt = 0; dead = 0
  /** Smoothed lean into the direction of travel. */
  leanX = 0; leanZ = 0
  /** World yaw, for parts that stay put while the rest turns. */
  yaw = 0
  readonly seed = Math.random() * 9
  constructor(readonly bones: Record<string, THREE.Object3D>, readonly defs: JointDefs) {}
  rot(n: string, x: number, y = 0, z = 0) { this.bones[n]!.quaternion.setFromEuler(E.set(x, y, z)); return this }
  /** Moves a joint away from where it rests. */
  shift(n: string, x: number, y: number, z: number) { const a = this.defs[n]!.at; this.bones[n]!.position.set(a[0] + x, a[1] + y, a[2] + z); return this }
  scale(n: string, x: number, y = x, z = x) { this.bones[n]!.scale.set(x, y, z); return this }
  /** Something that comes and goes by itself, 0 to 1: grazing, looking around. */
  mood(period: number, share: number, offset = 0) { const s = Math.sin((this.t / period + this.seed + offset) * TAU), k = Math.cos(share * Math.PI); return clamp((s - k) * 2.5) }
}
const E = new THREE.Euler()

