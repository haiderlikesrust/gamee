import * as THREE from 'three'
import { give, slide } from './weight'
import type { GaitDials, LegSizes, Pose, V3 } from './types'

// The skeleton of hoofed animals: 44 bones, one list for the body, the coat and the movement.
// Space of the animal: x to its LEFT, y up from the ground, z forward, metres. The body stands square, head up.
// In this stand every bone has the turn (0, 0, 0, 1), so a pose holds for each bone where its joint is now and how
// far it has turned since the stand. A point p of the skin moves to  place + turn * (p - rest).

/** Left hind, right hind, left fore, right fore: the order of the legs everywhere. */
const PAIRS = ['HL', 'HR', 'FL', 'FR'] as const
/** Joints of the red deer stag. Withers 1.28, shoulder point to buttock 1.45 with the coat, skull joint to nose 0.40, all from the ground up. Only the left legs are written, the right ones mirror them. */
const MIDDLE: readonly [name: string, parent: string, x: number, y: number, z: number][] = [
  ['pelvis', '', 0, 1.03, -0.455], ['loin1', 'pelvis', 0, 1.13, -0.24], ['loin2', 'loin1', 0, 1.13, -0.0771], ['chest1', 'loin2', 0, 1.115, 0.0979], ['chest2', 'chest1', 0, 1.085, 0.3],
  ['neck1', 'chest2', 0, 1.02, 0.58], ['neck2', 'neck1', 0, 1.115, 0.7], ['neck3', 'neck2', 0, 1.25, 0.767], ['neck4', 'neck3', 0, 1.393, 0.805], ['head', 'neck4', 0, 1.53, 0.84], ['jaw', 'head', 0, 1.475, 0.915],
  ['earL', 'head', 0.062, 1.58, 0.835], ['earR', 'head', -0.062, 1.58, 0.835], ['eyeL', 'head', 0.066, 1.522, 0.965], ['eyeR', 'head', -0.066, 1.522, 0.965], ['lidL', 'head', 0.066, 1.522, 0.965], ['lidR', 'head', -0.066, 1.522, 0.965],
  ['tail1', 'pelvis', 0, 1.105, -0.605], ['tail2', 'tail1', 0, 1.06, -0.652], ['tail3', 'tail2', 0, 1.0, -0.668], ['belly', 'loin2', 0, 0.74, -0.0379], ['throat', 'neck2', 0, 1.13, 0.81],
]
const HIND: readonly [string, string, number, number, number][] = [['thigh', 'pelvis', 0.1, 1.03, -0.455], ['shin', 'thigh', 0.122, 0.733, -0.335], ['cannon', 'shin', 0.098, 0.465, -0.59], ['pastern', 'cannon', 0.09, 0.11, -0.595], ['hoof', 'pastern', 0.09, 0.045, -0.555]]
const FORE: readonly [string, string, number, number, number][] = [['blade', 'chest2', 0.07, 1.17, 0.47], ['arm', 'blade', 0.115, 0.914, 0.645], ['forearm', 'arm', 0.105, 0.709, 0.485], ['cannon', 'forearm', 0.092, 0.409, 0.488], ['pastern', 'cannon', 0.085, 0.109, 0.478], ['hoof', 'pastern', 0.085, 0.045, 0.52]]

export interface Bone { readonly name: string; readonly parent: number; readonly at: V3 }
/** The 44 bones, parents before children. Legs: thighHL shinHL cannonHL pasternHL hoofHL, bladeFL armFL forearmFL cannonFL pasternFL hoofFL, and the same with R. */
export const SKELETON: readonly Bone[] = (() => {
  const all: [string, string, number, number, number][] = [...MIDDLE]
  PAIRS.forEach((p, i) => { for (const [n, q, x, y, z] of i < 2 ? HIND : FORE) all.push([n + p, q === 'pelvis' || q === 'chest2' ? q : q + p, i % 2 ? -x : x, y, z]) })
  return all.map(([name, parent, x, y, z]) => ({ name, parent: all.findIndex((b) => b[0] === parent), at: [x, y, z] as const }))
})()
export const COUNT = SKELETON.length
const NUMBER = new Map(SKELETON.map((b, i) => [b.name, i]))
/** Number of a bone by name. */
export const bone = (name: string) => { const i = NUMBER.get(name); if (i === undefined) throw new Error(`no bone "${name}"`); return i }
/** First bone of each leg: thigh HL, thigh HR, blade FL, blade FR. */
export const LEG: readonly number[] = [bone('thighHL'), bone('thighHR'), bone('bladeFL'), bone('bladeFR')]
/** Tip of the hoof, where it touches the ground: this far before and under the hoof joint. */
export const TOE: V3 = [0, -0.045, 0.055]
/** Tip of the nose, seen from the joint of the head. 20 degrees under level. */
export const NOSE: V3 = [0, -0.137, 0.376]

/** Leg measures of a skeleton, in the shape of `Species.legs`. */
export function sizes(rest: readonly Bone[] = SKELETON): LegSizes {
  const at = (n: string) => rest[bone(n)]!.at, d = (a: string, b: string) => { const p = at(a), q = at(b); return Math.hypot(p[1] - q[1], p[2] - q[2]) }, blade = at('bladeFL'), arm = at('armFL')
  return { hip: at('thighHL'), femur: d('thighHL', 'shinHL'), tibia: d('shinHL', 'cannonHL'), meta: d('cannonHL', 'pasternHL'), blade, scap: d('bladeFL', 'armFL'), scapRest: Math.atan2(arm[2] - blade[2], blade[1] - arm[1]), humer: d('armFL', 'forearmFL'), radius: d('forearmFL', 'cannonFL'), cannon: d('cannonFL', 'pasternFL'), past: at('pasternFL')[1], h: 1.05 }
}
/** How a red deer stag moves. Speeds at which it changes to trot and to gallop, m/s. */
export const RED: GaitDials = { spring: 210, stride: 1, bounce: 1, walk: 1.2, trot: 2.3, run: 5.4, order: 'deer' }

export const newPose = (): Pose => { const p = { bones: new Float32Array(COUNT * 7), hoofs: new Float32Array(16), down: 0 }; stand(p); return p }
/** The square stand the skin was made for. */
export function stand(p: Pose, rest: readonly Bone[] = SKELETON) { rest.forEach((b, i) => { p.bones.set([0, 0, 0, 1, b.at[0], b.at[1], b.at[2]], i * 7) }); return p }

const q = new THREE.Quaternion(), up = new THREE.Quaternion(), v = new THREE.Vector3(), w = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), m = new THREE.Matrix4()
/** Writes a pose into real bones that hang in each other. The bones must be made from the same list, all unturned. */
export function write(p: Pose, bones: readonly THREE.Object3D[], rest: readonly Bone[] = SKELETON) {
  const b = p.bones
  for (let i = 0; i < rest.length; i++) {
    const o = bones[i]!, a = i * 7, k = rest[i]!.parent; q.set(b[a]!, b[a + 1]!, b[a + 2]!, b[a + 3]!); v.set(b[a + 4]!, b[a + 5]!, b[a + 6]!)
    if (k >= 0) { const c = k * 7; up.set(-b[c]!, -b[c + 1]!, -b[c + 2]!, b[c + 3]!); v.sub(w.set(b[c + 4]!, b[c + 5]!, b[c + 6]!)).applyQuaternion(up); q.premultiply(up) }
    o.quaternion.copy(q); o.position.copy(v)
  }
}
/** Three.js bones for this skeleton: [0] is the root, put it into the skinned mesh. */
export function makeBones(rest: readonly Bone[] = SKELETON): THREE.Bone[] {
  const list = rest.map((b) => { const o = new THREE.Bone(); o.name = b.name; return o })
  rest.forEach((b, i) => { const k = rest[b.parent], o = list[i]!; o.position.set(b.at[0] - (k?.at[0] ?? 0), b.at[1] - (k?.at[1] ?? 0), b.at[2] - (k?.at[2] ?? 0)); if (k) list[b.parent]!.add(o) })
  return list
}
/** Skin matrices, 16 numbers a bone, for instanced bodies and baking. */
export function matrices(p: Pose, out: Float32Array, rest: readonly Bone[] = SKELETON) {
  const b = p.bones
  for (let i = 0; i < rest.length; i++) { const a = i * 7, r = rest[i]!.at; q.set(b[a]!, b[a + 1]!, b[a + 2]!, b[a + 3]!); v.set(-r[0], -r[1], -r[2]).applyQuaternion(q); v.x += b[a + 4]!; v.y += b[a + 5]!; v.z += b[a + 6]!; m.compose(v, q, one).toArray(out, i * 16) }
  return out
}

// ---- From a few numbers to all 44 bones ----

/** One leg as the movement wants it, in the space of the animal. */
export interface LegWish {
  /** Tip of the hoof, turn of the hoof, how far the heel is up (1 = 57 degrees), slope of the ground under it. */
  x: number; y: number; z: number; yaw: number; roll: number; tilt: number
  /** The hoof of a standing foot may roll up to here to reach the ground. */
  hi: number
  /** Share of the animal's weight on it, 0 to 1. How far through the air it is, -1 on the ground. How much the leg folds in the air. */
  load: number; s: number; fold: number
  /** Turns the bending plane outwards. */
  out: number
  /** Fore legs: 1 kneels on the carpus at kx, ky, kz. Hind legs: 1 lies folded, the hock at kx, ky, kz, the cannon bone flat on the ground along yaw. */
  knee: number; kx: number; ky: number; kz: number
  /** Written back: metres that were missing, and how far the leg is stretched, 1 = all. */
  miss: number; far: number
  /** How high the hoof is over the ground. */
  up: number
  /** Fore leg in the air by key poses: how far the elbow is open, and how much that counts, 0 to 1. */
  elbow: number; key: number
}
/** Everything the rig needs. Angles: yaw to the left, pitch nose up, roll left side up. */
export interface Frame {
  /** Height of the hips and of the shoulder line; how far the trunk moved forward and to the left. */
  hipY: number; bladeY: number; z: number; x: number
  hipYaw: number; hipPitch: number; hipRoll: number; yaw: number; pitch: number; roll: number
  /** The trunk hangs lower between the blades. */
  sink: number
  legs: [LegWish, LegWish, LegWish, LegWish]
  /** Neck: height angle and side angle of the line from its root to the skull. Head: turned against the stand, in which the nose points 20 degrees down. */
  neckUp: number; /** Stretched towards the ground: length of the neck by its length in the stand. */ neckLong: number; neckSide: number; headYaw: number; headPitch: number; headRoll: number
  jaw: number; chew: number
  /** Each ear, left then right: turned back 0 to 2.2, laid flat 0 to 1.2. */
  ears: [number, number, number, number]
  /** Eyes against the head: side and height. Lids 0 open, 1 closed. */
  gazeYaw: number; gazePitch: number; lids: number
  tailUp: number; tailSide: number; tailLag: number
  /** Late masses, metres. */
  belly: [number, number, number]; throat: [number, number, number]
}
const wish = (): LegWish => ({ x: 0, y: 0, z: 0, yaw: 0, roll: 0, tilt: 0, load: 0.5, s: -1, fold: 0, out: 0, knee: 0, kx: 0, ky: 0, kz: 0, miss: 0, far: 0, up: 0, hi: 1.35, elbow: 0, key: 0 })
export const newFrame = (rest: readonly Bone[] = SKELETON): Frame => {
  const f: Frame = { hipY: rest[0]!.at[1], bladeY: rest[LEG[2]!]!.at[1], z: 0, x: 0, hipYaw: 0, hipPitch: 0, hipRoll: 0, yaw: 0, pitch: 0, roll: 0, sink: 0, legs: [wish(), wish(), wish(), wish()], neckUp: 1.1, neckLong: 1, neckSide: 0, headYaw: 0, headPitch: 0, headRoll: 0, jaw: 0, chew: 0, ears: [0, 0, 0, 0], gazeYaw: 0, gazePitch: 0, lids: 0, tailUp: 0, tailSide: 0, tailLag: 0, belly: [0, 0, 0], throat: [0, 0, 0] }
  f.legs.forEach((l, i) => { const h = rest[LEG[i]! + (i < 2 ? 4 : 5)]!.at; l.x = h[0]; l.z = h[2] + TOE[2] }); return f
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a: number, b: number, t: number) => a + (b - a) * t, smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t) }
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), E = new THREE.Euler(), X = V().set(1, 0, 0)
const turn = (o: THREE.Quaternion, yaw: number, pitch: number, roll: number) => o.setFromEuler(E.set(-pitch, yaw, roll, 'YXZ'))
/** Turn that lays z along `dir` and x as near to `left` as it goes. */
const bx = V(), by = V(), bz = V(), basis = (o: THREE.Quaternion, dir: THREE.Vector3, left: THREE.Vector3) => { bz.copy(dir).normalize(); by.crossVectors(bz, left).normalize(); bx.crossVectors(by, bz); return o.setFromRotationMatrix(m.makeBasis(bx, by, bz)) }
/** Third side of a triangle whose sides meet at d degrees. */
const span = (a: number, b: number, d: number) => Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(d / 57.2958))
/** How the neck bows between chest and skull: share at each joint. */
const BOW = [0, 1, 0.97, 0.48, 0]

/** Lays the skeleton: exact bone lengths, joints that only bend the way they bend. Made once per animal, allocates nothing while it runs. */
export class Rig {
  readonly k: LegSizes
  /** Longest legs: stifle and hock never open beyond 163 degrees, the elbow never beyond 158. */
  readonly hind: number; readonly fore: number; /** How far the knee of a fore leg folds at most, radians. A paw stands on a short cannon bone: there the elbow folds instead. */ wrist = 9
  readonly inv: THREE.Quaternion[] = []; readonly at: THREE.Vector3[]; private readonly seg: number[]; private readonly bowRest: number
  /** It goes on its whole sole: foot and hand are stiff pieces from the heel to the toes. */ sole = false; private readonly heels: readonly (readonly THREE.Vector3[])[]; /** Longest leg down to the heel, hind and fore. */ private readonly soleHind: number; private readonly soleFore: number; private readonly stands: readonly (readonly [number, number])[][]
  private readonly fan: number; private readonly chord: number; private readonly past: number; private readonly slope: number
  private readonly qp = Q(); private readonly qc = Q(); private readonly qh = Q(); private readonly ql = Q(); private readonly qa = Q(); private readonly qb = Q(); private readonly qf = Q()
  private readonly R = V(); private readonly P = V(); private readonly F = V(); private readonly J = V(); private readonly T = V(); private readonly a = V(); private readonly b = V(); private readonly n = V(); private readonly t = V(); private readonly u = V(); private readonly left = V(); private readonly side = V(); private readonly hd = V()
  private readonly g: THREE.Vector3[] = Array.from({ length: 7 }, V); private readonly ref = V()
  private readonly p: THREE.Vector3[] = Array.from({ length: 7 }, V); private readonly o: THREE.Vector3[] = Array.from({ length: 7 }, V)
  /** Where the root of the neck and the skull joint came to lie. */
  readonly neckRoot = V(); readonly skull = V()
  constructor(readonly rest: readonly Bone[] = SKELETON) {
    this.k = sizes(rest); this.ref.set(0, this.k.blade[1], this.k.blade[2]); const k = this.k, at = (this.at = rest.map((b) => V().set(b.at[0], b.at[1], b.at[2]))), child = (i: number) => rest.findIndex((b) => b.parent === i && b.name !== 'throat' && b.name !== 'belly')
    rest.forEach((_, i) => { const c = child(i), d = c < 0 ? V().set(0, 0, 1) : at[c]!.clone().sub(at[i]!); this.inv.push(basis(Q(), d, X).invert()) })
    const f = at[bone('shinHL')]!.clone().sub(at[bone('thighHL')]!), g = at[bone('pasternHL')]!.clone().sub(at[bone('cannonHL')]!); this.fan = Math.atan2(f.z, -f.y) - Math.atan2(g.z, -g.y)
    this.hind = span(Math.sqrt(k.femur ** 2 + k.meta ** 2 + 2 * k.femur * k.meta * Math.cos(this.fan)), k.tibia, 163); this.fore = span(k.humer, k.radius + k.cannon, 158)
    const n0 = bone('neck1'), h = at[bone('head')]!, line = h.clone().sub(at[n0]!).normalize(); this.seg = [0, 1, 2, 3].map((i) => at[n0 + i]!.distanceTo(at[n0 + i + 1]!)); const d = at[n0 + 1]!.clone().sub(at[n0]!); this.bowRest = d.z * line.y - d.y * line.z
    const e = at[bone('hoofFL')]!, g2 = at[bone('pasternFL')]!; this.past = Math.hypot(e.y - g2.y, e.z - g2.z); this.slope = Math.atan2(e.z - g2.z, g2.y - e.y)
    this.chord = at[bone('loin1')]!.distanceTo(at[bone('chest1')]!)
    // From the joint of the toes back to the ball, from the ball to the heel, hind and fore.
    this.heels = [['hoofHL', 'pasternHL', 'cannonHL'], ['hoofFL', 'pasternFL', 'cannonFL']].map((l) => [0, 1].map((i) => at[bone(l[i + 1]!)]!.clone().sub(at[bone(l[i]!)]!).setX(0))); this.soleHind = span(k.femur, k.tibia, 164); this.soleFore = span(k.humer, k.radius, 162)
    // Where the heel is over a toe on the ground: height and place along the way, flat and with the heel up.
    this.stands = [0, 1].map((h) => [0, 0.95].map((r) => { this.toes(h, r * 0.4, r, V(), 0); return [this.o[5]!.y, this.o[5]!.z] as const }))
  }
  /** Toes, ball and heel of a foot that goes on its sole. at: tip of the toes. Out: o[3] joint of the toes, o[4] ball, o[5] heel. */
  private toes(kind: number, toe: number, foot: number, at: THREE.Vector3, yaw: number) {
    const [, , , j, b, h] = this.o as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3], [p, c] = this.heels[kind]! as [THREE.Vector3, THREE.Vector3]
    this.ql.setFromEuler(E.set(toe, yaw, 0, 'YXZ')); j.set(-TOE[0], -TOE[1], -TOE[2]).applyQuaternion(this.ql).add(at); this.qf.setFromEuler(E.set(foot, yaw, 0, 'YXZ')); b.copy(p).applyQuaternion(this.qf).add(j); h.copy(c).applyQuaternion(this.qf).add(b)
  }
  /** Bow of the neck at a height angle: hangs forward when it stands, arches over when it reaches down, straight in between. */
  bow(up: number) { return up > 0.35 ? this.bowRest * smooth((up - 0.35) / 0.75) : -0.05 * smooth((0.35 - up) / 1.1) }
  /** Way from the root of the neck to the skull at that angle. */
  neck(up: number, side = 0) { const A = this.bow(up), B = side * 0.05; let s = 0; for (let i = 0; i < 4; i++) { const d = (BOW[i + 1]! - BOW[i]!) ** 2 * (A * A + B * B); s += Math.sqrt(Math.max(1e-4, this.seg[i]! ** 2 - d)) } return s }
  put(o: Pose, i: number, q: THREE.Quaternion, v: THREE.Vector3) { const b = o.bones, a = i * 7; b[a] = q.x; b[a + 1] = q.y; b[a + 2] = q.z; b[a + 3] = q.w; b[a + 4] = v.x; b[a + 5] = v.y; b[a + 6] = v.z }
  /** Lays bone i from `from` to `to`. */
  lay(o: Pose, i: number, from: THREE.Vector3, to: THREE.Vector3, left: THREE.Vector3) { this.put(o, i, basis(this.qa, this.t.subVectors(to, from), left).multiply(this.inv[i]!), from) }
  /** A place fixed to a turned part: out = base + q * (rest[i] - rest[from]). */
  hang(out: THREE.Vector3, i: number, from: THREE.Vector3, q: THREE.Quaternion, base: THREE.Vector3) { return out.copy(this.at[i]!).sub(from).applyQuaternion(q).add(base) }
  /** Highest place of hip or shoulder line over a hoof that stands `dz` metres before (or behind) its joint and `dx` beside it. */
  top(i: number, dz: number, dx: number, rolled: boolean, pitch: number) {
    const k = this.k; if (this.sole) { const [s0, s1] = this.stands[i < 2 ? 0 : 1]! as [readonly [number, number], readonly [number, number]], up = rolled ? 1 : smooth((-dz - 0.12) / 0.34), y = lerp(s0[0], s1[0], up), z = lerp(s0[1], s1[1], up), sz = dz + z; if (i < 2) return y + Math.sqrt(Math.max(0.09, this.soleHind ** 2 - sz * sz - dx * dx)); const a = k.scapRest + 0.55 * Math.atan2(sz - 0.02, k.blade[1] - y) + pitch, d = Math.sin(a) * k.scap - sz; return y + Math.sqrt(Math.max(0.09, this.soleFore ** 2 - d * d - dx * dx)) + Math.cos(a) * k.scap }
    const fz = dz - (rolled ? 0.055 : 0.1), fy = rolled ? 0.13 : 0.1
    if (i < 2) return fy + Math.sqrt(Math.max(0.09, this.hind ** 2 - fz * fz - dx * dx))
    const a = k.scapRest + 0.55 * Math.atan2(fz - 0.02, k.blade[1] - fy) + pitch, d = Math.sin(a) * k.scap - fz; return fy + Math.sqrt(Math.max(0.09, this.fore ** 2 - d * d - dx * dx)) + Math.cos(a) * k.scap
  }
  pose(f: Frame, o: Pose): Pose {
    const { qp, qc, at, P, R, side } = this, bladeZ = this.k.blade[2], hipAt = at[0]!
    turn(qp, f.hipYaw, f.hipPitch, f.hipRoll); turn(qc, f.yaw, f.pitch, f.roll)
    // Chest: hangs at the shoulder line. Its place turns with the bend of the back round the middle of the trunk.
    const C = this.p[6]!.set(f.x + Math.sin(f.yaw * 0.6) * bladeZ, f.bladeY, f.z + Math.cos(f.yaw * 0.6) * bladeZ), ref = this.ref
    const [c1, c2, l1, hip, toHip, mid, hung] = this.g as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]; hung.set(0, -f.sink, 0).applyQuaternion(qc).add(C); this.hang(c1, 3, ref, qc, hung); this.hang(c2, 4, ref, qc, hung)
    // Loins: a bow of fixed length between ribs and pelvis. So the pelvis comes nearer when the back rounds.
    const bend = 2 * Math.acos(clamp(Math.abs(qp.dot(qc)), 0, 1)), chord = this.chord * (bend > 1e-3 ? Math.sin(bend / 2) / (bend / 2) : 1)
    toHip.copy(hipAt).sub(at[1]!).applyQuaternion(qp)
    const dy = f.hipY - toHip.y - c1.y, flat = Math.sqrt(Math.max(0.01, chord * chord - dy * dy)), way = (f.hipYaw + f.yaw) / 2
    l1.set(c1.x - Math.sin(way) * flat, c1.y + dy, c1.z - Math.cos(way) * flat); hip.copy(l1).add(toHip)
    this.put(o, 0, qp, hip)
    const ql = this.qb; mid.addVectors(l1, c1).multiplyScalar(0.5); ql.slerpQuaternions(qp, qc, 0.5); mid.add(this.a.set(0, 1, 0).applyQuaternion(ql).multiplyScalar(-this.chord * 0.125 * (f.pitch - f.hipPitch)))
    this.lay(o, 1, l1, mid, side.set(1, 0, 0).applyQuaternion(qp)); this.lay(o, 2, mid, c1, side.set(1, 0, 0).applyQuaternion(ql))
    this.put(o, 20, ql, this.hang(P, 20, at[2]!, ql, mid).add(this.a.fromArray(f.belly)))
    this.put(o, 3, this.qa.slerpQuaternions(qp, qc, 0.88), c1); this.put(o, 4, qc, c2)
    // Tail: three short bones, each a little later than the one before.
    this.hang(R, 17, hipAt, qp, hip); for (let j = 0; j < 3; j++) { turn(this.qa, f.tailSide * (0.5 + 0.35 * j) - f.tailLag * 0.4 * j, 0, 0); this.qa.premultiply(qp).multiply(turn(this.qf, 0, -f.tailUp * (1 - 0.25 * j) , 0)); this.put(o, 17 + j, this.qa, R); if (j < 2) R.add(this.a.copy(at[18 + j]!).sub(at[17 + j]!).applyQuaternion(this.qa)) }
    // Neck: bones of fixed length on a bow in the plane of the line to the skull.
    const root = this.hang(this.neckRoot, 5, ref, qc, hung), up = f.neckUp, A = this.bow(up), S = Math.sin(f.neckSide), K = Math.cos(f.neckSide), sway = f.neckSide * 0.05
    const line = this.a.set(S * Math.cos(up), Math.sin(up), K * Math.cos(up)), front = this.b.set(S * Math.sin(up), -Math.cos(up), K * Math.sin(up)), across = this.n.set(-K, 0, S)
    let s = 0; for (let j = 0; j < 5; j++) { if (j) { const d = (BOW[j]! - BOW[j - 1]!) ** 2 * (A * A + sway * sway); s += Math.sqrt(Math.max(1e-4, this.seg[j - 1]! ** 2 - d)) } this.p[j]!.copy(root).addScaledVector(line, s * f.neckLong).addScaledVector(front, A * BOW[j]!).addScaledVector(across, sway * BOW[j]!) }
    turn(this.qh, f.headYaw, f.headPitch, f.headRoll); const hl = this.side.set(1, 0, 0).applyQuaternion(this.qh), cl = this.left.set(1, 0, 0).applyQuaternion(qc)
    for (let j = 0; j < 4; j++) this.lay(o, 5 + j, this.p[j]!, this.p[j + 1]!, this.hd.copy(cl).lerp(hl, (j + 0.5) / 4.5))
    // The throat hangs from the second bone.
    { const i = 6 * 7; this.qf.set(o.bones[i]!, o.bones[i + 1]!, o.bones[i + 2]!, o.bones[i + 3]!) } this.put(o, 21, this.qf, this.hang(P, 21, at[6]!, this.qf, this.p[1]!).add(this.a.fromArray(f.throat)))
    const H = this.skull.copy(this.p[4]!), qh = this.qh, hang = (i: number) => this.hang(P, i, at[9]!, qh, H); this.put(o, 9, qh, H)
    this.put(o, 10, this.qa.copy(qh).multiply(turn(this.qf, f.chew * 0.1, -f.jaw, f.chew * 0.05)), hang(10).addScaledVector(hl, f.chew * 0.006))
    for (let j = 0; j < 2; j++) {
      const sg = j ? -1 : 1, axis = this.t.set(0.5 * sg, 0.86, -0.1).normalize(); this.qf.setFromAxisAngle(axis, sg * f.ears[j * 2]!); this.qa.copy(qh).multiply(turn(this.qb, 0, f.ears[j * 2 + 1]!, -sg * f.ears[j * 2 + 1]! * 0.35)).multiply(this.qf); this.put(o, 11 + j, this.qa, hang(11 + j))
      this.put(o, 13 + j, this.qa.copy(qh).multiply(turn(this.qf, f.gazeYaw, f.gazePitch, 0)), hang(13 + j)); this.put(o, 15 + j, this.qa.copy(qh).multiply(turn(this.qf, 0, 0, -sg * f.lids * 1.15)), hang(15 + j))
    }
    for (let i = 0; i < 4; i++) this.leg(i, f, o, i < 2 ? hip : C, LEG[i]!)
    return o
  }
  /** A leg that stands on its whole sole: two bones down to the heel, and a stiff foot. */
  private bear(i: number, f: Frame, o: Pose, base: THREE.Vector3, first: number) {
    const { k, R, P, T, a, b, n, u, at } = this, w = f.legs[i]!, hind = i < 2, kind = hind ? 0 : 1, sg = i % 2 ? -1 : 1, q = hind ? this.qp : this.qc, air = w.s >= 0, p = this.p, J = this.o[3]!, F = this.o[4]!, H = this.o[5]!
    T.set(w.x, w.y, w.z)
    // The toes stay flat while the heel comes up; off the ground the whole foot hangs from it.
    const foot = () => this.toes(kind, w.roll * lerp(0.4, 0.95, clamp(w.up / 0.07)) - w.tilt, w.roll - w.tilt, T, w.yaw); foot()
    if (hind) R.copy(at[first]!).sub(at[0]!).applyQuaternion(q).add(base); else {
      const rx = at[first]!.x; u.copy(H).sub(base); this.qa.copy(q).invert(); u.applyQuaternion(this.qa); const g = clamp(0.55 * Math.atan2(u.z - 0.02, -u.y), -0.42, 0.62), an = k.scapRest + g
      R.set(rx, slide(w.load) * 1.35, -0.05 * g).applyQuaternion(q).add(base); P.set(at[first + 1]!.x - rx, -Math.cos(an) * k.scap, Math.sin(an) * k.scap).applyQuaternion(q).add(R)
    }
    const from = hind ? R : P, A = hind ? k.femur : k.humer, B = hind ? k.tibia : k.radius, most = hind ? this.soleHind : this.soleFore
    if (!air && H.distanceTo(from) > most) { let lo = w.roll, hi = Math.max(w.roll, Math.min(1.35, w.hi)); for (let z = 0; z < 9; z++) { w.roll = (lo + hi) / 2; foot(); if (H.distanceTo(from) > most) lo = w.roll; else hi = w.roll } }
    // Folded as far as the flesh allows: first the heel comes down again, then the foot goes out along the ground.
    const near = (A + B) * (hind ? 0.36 : 0.36); if (w.roll > 0 && H.distanceTo(from) < near) { let lo = 0, hi = w.roll; for (let z = 0; z < 8; z++) { w.roll = (lo + hi) / 2; foot(); if (H.distanceTo(from) < near) hi = w.roll; else lo = w.roll } w.roll = lo; foot() }
    { const h = Math.hypot(H.x - from.x, H.z - from.z), y = H.y - from.y; if (h * h + y * y < near * near) { const down = air ? Math.min(w.up, Math.sqrt(near * near - h * h) + y) : 0; T.y -= Math.max(0, down); const y2 = y - Math.max(0, down); if (h * h + y2 * y2 < near * near) { const e = Math.sqrt(Math.max(0, near * near - y2 * y2)) / Math.max(h, 1e-3), x = H.x - from.x, z = H.z - from.z; T.x += x * (e - 1); T.z += z * (e - 1) } foot() } }
    a.subVectors(H, from); const d = a.length(); a.divideScalar(d); w.far = d / most
    n.set(1, 0, -sg * w.out).applyQuaternion(q); n.z -= Math.sin(w.yaw) * 0.4; n.addScaledVector(a, -n.dot(a)).normalize(); b.crossVectors(a, n)
    const D = clamp(d, Math.abs(A - B) + 0.02, most), th = (hind ? 1 : -1) * Math.acos(clamp((A * A + D * D - B * B) / (2 * A * D), -1, 1)); w.miss = Math.abs(d - D)
    p[0]!.copy(from); p[1]!.copy(from).addScaledVector(a, Math.cos(th) * A).addScaledVector(b, Math.sin(th) * A); p[2]!.copy(from).addScaledVector(a, D)
    if (w.miss > 1e-6) { const m2 = this.t.subVectors(p[2]!, H); J.add(m2); F.add(m2); H.add(m2) }
    const last = first + (hind ? 1 : 2), hl = this.side.set(1, 0, 0).applyQuaternion(this.qf); if (!hind) this.lay(o, first, R, P, n); this.lay(o, last - 1, p[0]!, p[1]!, n); this.lay(o, last, p[1]!, p[2]!, n)
    this.put(o, last + 1, this.qf, H); this.put(o, last + 2, this.qf, F); this.put(o, last + 3, this.ql, J); void hl
  }
  private leg(i: number, f: Frame, o: Pose, base: THREE.Vector3, first: number) {
    if (this.sole) return this.bear(i, f, o, base, first)
    const { k, R, P, F, J, T, a, b, n, u, at } = this, w = f.legs[i]!, hind = i < 2, sg = i % 2 ? -1 : 1, q = hind ? this.qp : this.qc, air = w.s >= 0
    T.set(w.x, w.y, w.z)
    const foot = () => { E.set(w.roll * 0.95 - w.tilt, w.yaw, 0, 'YXZ'); this.ql.setFromEuler(E); J.set(-TOE[0], -TOE[1], -TOE[2]).applyQuaternion(this.ql).add(T); const back = this.slope + give(w.load) - 0.95 * w.roll - w.tilt * 0.6; F.set(-Math.sin(w.yaw) * Math.sin(back), Math.cos(back), -Math.cos(w.yaw) * Math.sin(back)).multiplyScalar(this.past).add(J) }
    foot()
    // Fore: the blade turns with the leg and slides over the ribs, up under weight and back as it turns.
    if (hind) R.copy(at[first]!).sub(at[0]!).applyQuaternion(q).add(base); else {
      const rx = at[first]!.x, turnBy = () => 0.55 * Math.atan2(u.z - 0.02, -u.y), local = () => { u.copy(F).sub(base); this.qa.copy(q).invert(); u.applyQuaternion(this.qa) }
      local(); let g = turnBy(); if (w.knee > 0) { u.set(w.kx, w.ky, w.kz).sub(base).applyQuaternion(this.qa); g = lerp(g, 0.35 * Math.atan2(u.z, -u.y) + 0.12, w.knee) } g = clamp(g, -0.42, 0.55); const an = k.scapRest + g
      R.set(rx, slide(w.load), -0.05 * g).applyQuaternion(q).add(base); P.set(at[first + 1]!.x - rx, -Math.cos(an) * k.scap, Math.sin(an) * k.scap).applyQuaternion(q).add(R)
    }
    const from = hind ? R : P, most = hind ? this.hind : this.fore
    // Out of reach: the heel leaves the ground a little earlier, the tip stays where it is.
    if (!air && F.distanceTo(from) > most) { let lo = w.roll, hi = Math.max(w.roll, Math.min(1.35, w.hi)); for (let z = 0; z < 9; z++) { w.roll = (lo + hi) / 2; foot(); if (F.distanceTo(from) > most) lo = w.roll; else hi = w.roll } }
    // Folded as far as the flesh allows: the fetlock never comes nearer to its joint than this.
    if (air) { const near = hind ? 0.44 : 0.44, h = Math.hypot(F.x - from.x, F.z - from.z), low = from.y - Math.sqrt(Math.max(0, near * near - h * h)); if (h < near && F.y > low) { const e = Math.min(F.y - low, w.up); T.y -= e; J.y -= e; F.y -= e } }
    // Too near even for a folded leg: the hoof goes outward along the ground, never down into it.
    if (hind) { const near = Math.abs(k.femur + k.meta - k.tibia) * 1.02 + 0.012, x = F.x - from.x, z = F.z - from.z, y = F.y - from.y, h = Math.hypot(x, z); if (h * h + y * y < near * near && Math.abs(y) < near) { const e = Math.sqrt(near * near - y * y) / Math.max(h, 1e-3), dx = x * (e - 1), dz = z * (e - 1); F.x += dx; F.z += dz; J.x += dx; J.z += dz; T.x += dx; T.z += dz } }
    const ext = air ? (hind ? most : this.fore * lerp(1.012, 0.97, clamp(w.fold * 1.5 - 0.5) * smooth((0.6 - w.s) * 4))) : most
    a.subVectors(F, from); const d = a.length(); a.divideScalar(d); w.far = d / most
    // Plane of the leg: through the joint and the fetlock, open to the front.
    const pole = u.set(sg * w.out, 0, 1).applyQuaternion(q); if (Math.abs(w.yaw) > 0.01) { pole.x += Math.sin(w.yaw) * 0.4 }
    // Normal of that plane first: it points to the left whatever the leg does, so nothing can flip when the leg lies level.
    n.set(1, 0, -sg * w.out).applyQuaternion(q); n.z -= Math.sin(w.yaw) * 0.4; n.addScaledVector(a, -n.dot(a)).normalize(); b.crossVectors(a, n)
    const p = this.p, set = (v: THREE.Vector3, c: THREE.Vector3, ang: number, l: number) => v.copy(c).addScaledVector(a, Math.cos(ang) * l).addScaledVector(b, Math.sin(ang) * l)
    if (hind) {
      // Tendons keep thigh and cannon bone nearly parallel, so three bones are solved as two, exactly.
      const fan = this.fan * smooth((d - 0.42) / 0.5), A = Math.sqrt(k.femur ** 2 + k.meta ** 2 + 2 * k.femur * k.meta * Math.cos(fan)), D = clamp(d, Math.abs(A - k.tibia) * 1.02 + 0.01, ext); w.miss = Math.abs(d - D)
      const th = Math.acos(clamp((A * A + D * D - k.tibia ** 2) / (2 * A * D), -1, 1)), ef = Math.asin(clamp(k.meta * Math.sin(fan) / A, -1, 1)), em = Math.asin(clamp(k.femur * Math.sin(fan) / A, -1, 1)), tb = Math.atan2(-A * Math.sin(th), D - A * Math.cos(th))
      p[0]!.copy(R); set(p[1]!, p[0]!, th + ef, k.femur); set(p[2]!, p[1]!, tb, k.tibia); set(p[3]!, p[2]!, th - em, k.meta); if (w.knee > 0) this.rest0(w, R, n)
    } else {
      // The knee is locked while the leg carries. In the air the elbow follows its own curve and the knee folds as much as is left over.
      const rod0 = k.radius + k.cannon; let rod = rod0
      if (air) { const near = lerp(0.3, 0.12, w.key), g = smooth(Math.min(w.s / near, (1 - w.s) / near)), e = lerp(Math.min(lerp(2.45, lerp(2.36, 1.38, clamp(w.fold) ** 0.75), Math.sin(Math.PI * clamp(w.s * 1.08) ** 0.85)), lerp(1.35, 2.45, clamp((d - 0.51) / 0.42))), w.elbow, w.key), x = d * d - (k.humer * Math.sin(e)) ** 2, to = clamp(k.humer * Math.cos(e) + Math.sqrt(Math.max(x, 0)), 0.2, rod0)
        if (this.wrist > 3) rod = lerp(rod0, to, g); else { const bend = Math.min(this.wrist, Math.acos(clamp((to * to - k.radius ** 2 - k.cannon ** 2) / (2 * k.radius * k.cannon), -1, 1))) * g; rod = Math.sqrt(k.radius ** 2 + k.cannon ** 2 + 2 * k.radius * k.cannon * Math.cos(bend)) } }
      const D = clamp(d, Math.abs(rod - k.humer) + 0.004, Math.min(ext, (k.humer + rod) * 0.9995)); w.miss = Math.abs(d - D)
      const th = -Math.acos(clamp((k.humer ** 2 + D * D - rod * rod) / (2 * k.humer * D), -1, 1)), rb = Math.atan2(-k.humer * Math.sin(th), D - k.humer * Math.cos(th)), c = Math.acos(clamp((k.radius ** 2 + rod * rod - k.cannon ** 2) / (2 * k.radius * rod), -1, 1)), c2 = Math.acos(clamp((k.cannon ** 2 + rod * rod - k.radius ** 2) / (2 * k.cannon * rod), -1, 1))
      p[0]!.copy(P); set(p[1]!, p[0]!, th, k.humer); set(p[2]!, p[1]!, rb + c, k.radius); set(p[3]!, p[2]!, rb - c2, k.cannon)
      if (w.knee > 0) this.kneel(w, P, pole)
    }
    if (w.miss > 1e-6 || w.knee > 0) { const m2 = this.t.subVectors(p[3]!, F); J.add(m2); T.add(m2) }
    const last = first + (hind ? 1 : 2); if (hind) { this.lay(o, first, p[0]!, p[1]!, n); this.lay(o, last, p[1]!, p[2]!, n) } else { this.lay(o, first, R, P, n); this.lay(o, first + 1, p[0]!, p[1]!, n); this.lay(o, last, p[1]!, p[2]!, n) }
    this.lay(o, last + 1, p[2]!, p[3]!, n)
    // Kneeling: pastern and hoof lie behind the folded cannon bone.
    const hl = this.side.set(1, 0, 0).applyQuaternion(this.ql)
    if (w.knee > 0) { const c = this.t.subVectors(p[3]!, p[2]!).normalize(), c0 = this.hd.copy(c).multiplyScalar(this.past).add(p[3]!); J.lerp(c0, w.knee); J.sub(p[3]!).setLength(this.past).add(p[3]!); this.qf.copy(this.ql); basis(this.qa, c, n); this.qa.multiply(this.qb.setFromAxisAngle(X, -0.35)); this.ql.slerp(this.qa, w.knee) }
    this.lay(o, last + 2, p[3]!, J, hl); this.put(o, last + 3, this.ql, J)
  }
  /** Hind leg of a lying animal: thigh and shank fold flat to the side, the cannon bone lies on the ground and points forward. */
  private rest0(w: LegWish, R: THREE.Vector3, n: THREE.Vector3) {
    const { k, p, o } = this, a = o[0]!.set(w.kx, w.ky, w.kz).sub(R), d = a.length(), D = clamp(d, Math.abs(k.femur - k.tibia) + 0.03, (k.femur + k.tibia) * 0.98); a.divideScalar(d)
    const b = o[1]!.set(w.out, 0.1, 1); b.addScaledVector(a, -b.dot(a)).normalize(); const th = Math.acos(clamp((k.femur ** 2 + D * D - k.tibia ** 2) / (2 * k.femur * D), -1, 1)), e = o[2]!.copy(R).addScaledVector(a, Math.cos(th) * k.femur).addScaledVector(b, Math.sin(th) * k.femur), c = o[3]!.copy(R).addScaledVector(a, D), h = o[4]!.set(Math.sin(w.yaw), -0.02, Math.cos(w.yaw)).multiplyScalar(k.meta).add(c)
    const t = w.knee, len = [k.femur, k.tibia, k.meta], to = [e, c, h]
    for (let i = 0; i < 3; i++) { const q = o[5]!.subVectors(p[i + 1]!, i ? o[6]! : p[0]!), r = this.t.subVectors(to[i]!, i ? to[i - 1]! : R); o[6]!.copy(p[i + 1]!); q.normalize().lerp(r.normalize(), t).setLength(len[i]!); p[i + 1]!.copy(p[i]!).add(q) }
    // The leg now bends in a plane that leans to the side.
    const m = o[5]!.subVectors(p[1]!, R).cross(o[6]!.subVectors(p[2]!, p[1]!)).normalize(); if (m.dot(n) < 0) m.negate(); n.lerp(m, t * 0.85).normalize()
  }
  /** Fore leg on its carpus. Mixed with the standing leg by w.knee, lengths kept. */
  private kneel(w: LegWish, P: THREE.Vector3, pole: THREE.Vector3) {
    const { k, p, o } = this, a = o[0]!.set(w.kx, w.ky, w.kz).sub(P), d = a.length(), D = clamp(d, Math.abs(k.humer - k.radius) + 0.05, (k.humer + k.radius) * 0.985); a.divideScalar(d)
    const b = o[1]!.copy(pole).addScaledVector(a, -pole.dot(a)).normalize(), th = -Math.acos(clamp((k.humer ** 2 + D * D - k.radius ** 2) / (2 * k.humer * D), -1, 1)), e = o[2]!.copy(P).addScaledVector(a, Math.cos(th) * k.humer).addScaledVector(b, Math.sin(th) * k.humer), c = o[3]!.copy(P).addScaledVector(a, D), h = o[4]!.copy(c); h.z -= k.cannon; h.x *= 0.72; h.y = lerp(c.y, w.ky, 0.6)
    const t = w.knee, len = [k.humer, k.radius, k.cannon], to = [e, c, h]
    for (let i = 0; i < 3; i++) { const q = o[5]!.subVectors(p[i + 1]!, i ? o[6]! : p[0]!), r = this.t.subVectors(to[i]!, i ? to[i - 1]! : P); o[6]!.copy(p[i + 1]!); q.normalize().lerp(r.normalize(), t).setLength(len[i]!); p[i + 1]!.copy(p[i]!).add(q) }
  }
}


