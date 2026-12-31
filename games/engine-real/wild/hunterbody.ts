import * as THREE from 'three'
import { clamp, smooth } from '../../engine/math'
import type { HunterFile, Net } from './hunterfile'

// From joints to bones: legs and arms that reach a place, rings along each limb so that cloth bends round instead of
// breaking, fingers, and the cloth that hangs: skirt and cape of the coat are nets of points that fall, swing and lie on the legs.
// Everything here is in metres of the world, seen from `origin`. x to his left, y up, z forward.

export const SIDES = ['.L', '.R'] as const
export interface Foot { /** Ankle. */ at: THREE.Vector3; turn: THREE.Quaternion; /** Bend at the ball, radians, up is more. */ toe: number }
export interface Hand { /** Wrist. */ at: THREE.Vector3; turn: THREE.Quaternion; /** 21 angles, see hands.ts. */ fingers: number[]; /** Where the elbow wants to be, a direction. */ pole: THREE.Vector3 }
export class Pose {
  readonly hips = { at: new THREE.Vector3(0, 0.965, 0), turn: new THREE.Quaternion() }; readonly chest = new THREE.Quaternion(); readonly head = new THREE.Quaternion()
  /** How far the neck leans away while the head stays as it is. */ readonly crane = new THREE.Quaternion()
  /** How far the shoulders are pulled up and forward, metres: left, right. */ readonly lift: [number, number] = [0, 0]; readonly pull: [number, number] = [0, 0]
  /** The pack on its straps: how far it hangs behind his back. */ readonly pack = new THREE.Vector3(); readonly packTurn = new THREE.Quaternion()
  readonly feet: [Foot, Foot] = [foot(0.14), foot(-0.14)]; readonly knees: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(0.12, 0, 1), new THREE.Vector3(-0.12, 0, 1)]; readonly hands: [Hand, Hand] = [hand(1), hand(-1)]
}
const foot = (x: number): Foot => ({ at: new THREE.Vector3(x, 0.094, -0.009), turn: new THREE.Quaternion(), toe: 0 })
const hand = (k: number): Hand => ({ at: new THREE.Vector3(k * 0.36, 0.98, 0.1), turn: new THREE.Quaternion(), fingers: new Array(21).fill(0.2) as number[], pole: new THREE.Vector3(k * 0.4, -0.5, -0.8) })

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3(), B2 = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), Q = new THREE.Quaternion(), R = new THREE.Quaternion(), E = new THREE.Euler(), M = new THREE.Matrix4()
const ROUND = 0.075, UP = new THREE.Vector3(0, 1, 0)
/** Bends of the limbs when their folds were made. */
const BENT = [(100 * Math.PI) / 180, (95 * Math.PI) / 180] as const
/** Turn that brings direction a to b on the shortest way, applied to v. */
const carry = (v: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => v.applyQuaternion(Q.setFromUnitVectors(a, b))
const around = (a: THREE.Vector3, b: THREE.Vector3, axis: THREE.Vector3) => Math.atan2(D.crossVectors(a, b).dot(axis), a.dot(b))

interface Limb { S: THREE.Vector3; E: THREE.Vector3; W: THREE.Vector3; /** Axis of the hinge. */ h: THREE.Vector3; bend: number }
interface Rest { u: THREE.Vector3; h: THREE.Vector3; upper: number; lower: number; rings: number[]; first: number }

export class Body {
  readonly names: Record<string, number> = {}; readonly now: THREE.Matrix4[]; readonly origin = new THREE.Vector3(); readonly nets: Cloth[] = []
  readonly arms: [Limb, Limb]; readonly legs: [Limb, Limb]; readonly bent = [0, 0, 0, 0, 0]
  private rest: { arm: [Rest, Rest]; leg: [Rest, Rest] }; private digits: { p: THREE.Vector3; q: THREE.Quaternion; len: number[] }[]; private J: Record<string, THREE.Vector3> = {}
  constructor(readonly file: HunterFile, private bones: Float32Array) {
    file.names.forEach((n, i) => { this.names[n] = i }); this.now = file.rest.map((m) => m.clone()); for (const [k, v] of Object.entries(file.joints)) this.J[k] = new THREE.Vector3(...v)
    const limb = (): Limb => ({ S: new THREE.Vector3(), E: new THREE.Vector3(), W: new THREE.Vector3(), h: new THREE.Vector3(1, 0, 0), bend: 0 }); this.arms = [limb(), limb()]; this.legs = [limb(), limb()]
    const rest = (key: string, rings: number[], S: THREE.Vector3, upper: number, lower: number): Rest => { const m = file.rest[file.first[key]!]!; return { u: new THREE.Vector3().setFromMatrixColumn(m, 1).negate(), h: new THREE.Vector3().setFromMatrixColumn(m, 0), upper, lower, rings, first: file.first[key]! } }
    const J = this.J, arm = (s: number) => new THREE.Vector3(s * 0.184, 1.48, 0)
    this.rest = { arm: [rest('arm.L', file.arm, arm(1), 0.294, 0.262), rest('arm.R', file.arm, arm(-1), 0.294, 0.262)], leg: [0, 1].map((i) => { const k = SIDES[i]!; return rest('leg' + k, file.leg, J['thigh' + k]!, J['thigh' + k]!.distanceTo(J['shin' + k]!), J['shin' + k]!.distanceTo(J['foot' + k]!)) }) as [Rest, Rest] }
    this.digits = file.digits.map((d) => ({ p: new THREE.Vector3(...d.at), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...d.x), new THREE.Vector3(...d.y), new THREE.Vector3(...d.z))), len: d.len }))
    for (const n of file.nets) this.nets.push(new Cloth(n, file, this))
  }
  get upper() { return this.rest.leg[0].upper } get lower() { return this.rest.leg[0].lower }
  joint(n: string) { return this.J[n]! }
  /** Turn and place of a trunk bone: at rest they all stand straight. */
  private set(n: string, at: THREE.Vector3, q: THREE.Quaternion) { return this.now[this.names[n]!]!.makeRotationFromQuaternion(q).setPosition(at) }
  /** Where a point that lies at `p` when he stands at rest goes with bone n. */
  on(n: string, p: THREE.Vector3, out = new THREE.Vector3()) { const i = this.names[n]!; return out.copy(p).applyMatrix4(M.copy(this.file.rest[i]!).invert()).applyMatrix4(this.now[i]!) }

  /** Trunk and head first: the hands need to know where the chest is. */
  trunk(p: Pose) {
    const J = this.J, h = p.hips, place = (n: string, from: string, q: THREE.Quaternion, out: THREE.Vector3) => out.copy(J[n]!).sub(J[from]!).applyQuaternion(q).add(this.at[from]!), at = this.at, q1 = this.q1.slerpQuaternions(h.turn, p.chest, 0.3), q2 = this.q2.slerpQuaternions(h.turn, p.chest, 0.7), qn = this.qn.slerpQuaternions(p.chest, p.head, 0.45).multiply(p.crane)
    at.hips!.copy(h.at); place('spine_1', 'hips', h.turn, at.spine_1!); place('spine_2', 'spine_1', q1, at.spine_2!); place('chest', 'spine_2', q2, at.chest!); place('neck', 'chest', p.chest, at.neck!); place('head', 'neck', qn, at.head!)
    this.set('hips', at.hips!, h.turn); this.set('spine_1', at.spine_1!, q1); this.set('spine_2', at.spine_2!, q2); this.set('chest', at.chest!, p.chest); this.set('neck', at.neck!, qn); this.set('head', at.head!, p.head)
    // The belt sits between hips and loins.
    R.slerpQuaternions(h.turn, q1, 0.6); A.copy(J.hips!).setY(1.12).sub(J.hips!); B.copy(A).applyQuaternion(h.turn).add(at.hips!); this.set('belt', B.sub(A.applyQuaternion(R)), R)
    // The rucksack hangs from the shoulders and lies on his back: when he bends, its lower end goes with the loins.
    { const s2 = R.slerpQuaternions(p.chest, q1, 0.55), top = B.set(0, 1.44, -0.115).sub(J.chest!).applyQuaternion(p.chest).add(at.chest!); A.copy(J.pack!).sub(B2.set(0, 1.44, -0.115)).applyQuaternion(s2).add(top); const low = B.set(0, 1.1, -0.135).sub(J.pack!).applyQuaternion(s2).add(A), back = C.set(0, 1.1, -0.135).sub(J.spine_1!).applyQuaternion(q1).add(at.spine_1!); void low; void back; this.set('pack', A.add(C.copy(p.pack).applyQuaternion(p.chest)), s2.multiply(p.packTurn)) }
    for (const i of [0, 1] as const) { const k = SIDES[i], s = i ? -1 : 1; place('shoulder' + k, 'chest', p.chest, A); R.copy(p.chest).multiply(Q.setFromEuler(E.set(0, -s * Math.asin(clamp(p.pull[i] / 0.115, -0.8, 0.8)), s * Math.asin(clamp(p.lift[i] / 0.115, -0.8, 0.8))))); this.set('shoulder' + k, A, R); this.arms[i].S.set(s * 0.184, 1.48, 0).sub(J['shoulder' + k]!).applyQuaternion(R).add(A) }
  }
  private at: Record<string, THREE.Vector3> = Object.fromEntries(['hips', 'spine_1', 'spine_2', 'chest', 'neck', 'head'].map((n) => [n, new THREE.Vector3()])); private q1 = new THREE.Quaternion(); private q2 = new THREE.Quaternion(); private qn = new THREE.Quaternion()
  /** Joint of the hip, seen from pelvis and its turn. */
  hip(i: 0 | 1, p: Pose, out: THREE.Vector3) { return out.copy(this.J['thigh' + SIDES[i]]!).sub(this.J.hips!).applyQuaternion(p.hips.turn).add(p.hips.at) }

  /** Two bones that reach from S to W. The knee or elbow goes towards the pole. */
  private solve(l: Limb, r: Rest, pole: THREE.Vector3, back: 1 | -1) {
    const v = A.subVectors(l.W, l.S), far = Math.max(1e-5, v.length()), grow = Math.max(1, far / (r.upper + r.lower - 0.0015)), a = r.upper * grow, b = r.lower * grow, c = clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1); v.divideScalar(far)
    const side = B.copy(pole).addScaledVector(v, -pole.dot(v)); if (side.lengthSq() < 1e-8) side.set(0, 0, back); side.normalize(); l.E.copy(l.S).addScaledVector(v, a * c).addScaledVector(side, a * Math.sqrt(1 - c * c))
    // The hinge stands across the plane of the limb.
    l.h.crossVectors(v, side).multiplyScalar(back).normalize(); X.subVectors(l.E, l.S).normalize(); Y.subVectors(l.W, l.E).normalize(); l.bend = Math.acos(clamp(X.dot(Y), -1, 1)) * back
  }
  /** Rings along the limb: round at the joint, and turned step by step from what holds its top to what holds its end. */
  private rings(l: Limb, r: Rest, top: number, end: number) {
    const Lu = l.S.distanceTo(l.E), Lv = l.E.distanceTo(l.W), ku = Lu / r.upper, kv = Lv / r.lower, u = X.subVectors(l.E, l.S).divideScalar(Lu), v = Y.subVectors(l.W, l.E).divideScalar(Lv), w = ROUND, all = r.upper + r.lower
    for (let i = 0; i < r.rings.length; i++) {
      const s = r.rings[i]!, m = this.now[r.first + i]!, k = (s - r.upper + w) / (2 * w), q = smooth(clamp(k)), p = A
      if (k <= 0) p.copy(l.S).addScaledVector(u, s * ku); else if (k >= 1) p.copy(l.E).addScaledVector(v, (s - r.upper) * kv); else { const g = 1 - k; p.copy(l.E).addScaledVector(u, -w * g * g).addScaledVector(v, w * k * k) }
      const twist = s < r.upper ? top * (1 - smooth(clamp(s / (r.upper * 0.9)))) : end * smooth(clamp((s - r.upper - 0.02) / (r.lower - 0.05)))
      // t: along the limb here. The hinge turns around it.
      const t = B.copy(u).applyAxisAngle(l.h, this.lean(u, v, l.h) * q), h = C.copy(l.h).applyAxisAngle(t, twist); Z.copy(t).negate(); m.makeBasis(h, Z, D.crossVectors(h, Z)).setPosition(p); void all
    }
  }
  private lean(u: THREE.Vector3, v: THREE.Vector3, h: THREE.Vector3) { return Math.atan2(D.crossVectors(u, v).dot(h), u.dot(v)) }

  limbs(p: Pose) {
    for (const i of [0, 1] as const) {
      const k = SIDES[i], s = i ? -1 : 1, J = this.J
      // Leg.
      const l = this.legs[i], r = this.rest.leg[i], f = p.feet[i]; this.hip(i, p, l.S); l.W.copy(f.at); this.solve(l, r, p.knees[i], 1); if (l.h.dot(X.set(1, 0, 0).applyQuaternion(p.hips.turn)) < 0) { l.h.negate(); l.bend = -l.bend }
      const u = new THREE.Vector3().subVectors(l.E, l.S).normalize(), v = new THREE.Vector3().subVectors(l.W, l.E).normalize(), a = new THREE.Vector3().copy(r.u).applyQuaternion(p.hips.turn), h0 = new THREE.Vector3().copy(r.h).applyQuaternion(p.hips.turn); carry(h0, a, u); const top = around(l.h, h0, u)
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(f.turn); x.addScaledVector(v, -x.dot(v)).normalize(); this.rings(l, r, top, clamp(around(l.h, x, v), -0.7, 0.7)); this.bent[3 + i] = smooth(clamp(Math.abs(l.bend) / BENT[1]))
      this.set('foot' + k, f.at, f.turn); A.copy(J['toe' + k]!).sub(J['foot' + k]!).applyQuaternion(f.turn).add(f.at); const ax = B.set(1, 0, 0).applyAxisAngle(UP, (s * 0.15)); this.set('toe' + k, A, R.copy(f.turn).multiply(Q.setFromAxisAngle(ax, -f.toe)))
      // The top of the boot goes with the shin.
      const at = new THREE.Vector3().copy(l.E).addScaledVector(v, (0.75 - r.upper) * (l.E.distanceTo(l.W) / r.lower)); Z.copy(v).negate(); this.now[this.names['shin' + k]!]!.makeBasis(x, Z, D.crossVectors(x, Z)).setPosition(at)
      // Arm.
      const m = this.arms[i], g = this.rest.arm[i], d = p.hands[i]; m.W.copy(d.at); this.solve(m, g, d.pole, -1); m.h.negate(); m.bend = Math.abs(m.bend); { X.subVectors(m.E, m.S); Y.subVectors(m.W, m.E); if (D.crossVectors(X, Y).dot(m.h) < 0) m.h.negate() }
      const uu = u.subVectors(m.E, m.S).normalize(), vv = v.subVectors(m.W, m.E).normalize(); a.copy(g.u).applyQuaternion(p.chest); h0.copy(g.h).applyQuaternion(p.chest); carry(h0, a, uu); const up = around(m.h, h0, uu)
      // The cuff turns with the hand: with the thumb up, the back of the hand looks where the hinge of the elbow points.
      const y = new THREE.Vector3(0, 1, 0).applyQuaternion(d.turn); y.addScaledVector(vv, -y.dot(vv)).normalize(); const n = C.copy(m.h).multiplyScalar(i ? 1 : -1); const roll = clamp(around(n.clone(), y, vv), -1.9, 1.9); this.rings(m, g, clamp(up, -1.6, 1.6), roll * 0.85); this.bent[1 + i] = smooth(clamp(m.bend / BENT[0]))
      this.fingers(i, d); const w = this.now[this.names['wrist' + k]!]!; w.makeBasis(D.crossVectors(y, vv).normalize(), y, vv).setPosition(d.at)
    }
  }
  private fingers(i: 0 | 1, d: Hand) {
    const k = SIDES[i], left = !i, a = d.fingers, mirror = (q: THREE.Quaternion) => { if (left) { q.y = -q.y; q.z = -q.z } return q }, base = this.now[this.names['hand' + k]!]!.makeRotationFromQuaternion(d.turn).setPosition(d.at); let j0 = this.names['hand' + k]! + 1
    this.digits.forEach((c, f) => { const o = f ? 1 + f * 4 : 0; let m = base; for (let j = 0; j < 3; j++) { if (!j) { Q.copy(c.q).multiply(R.setFromEuler(f ? E.set(a[o + 1]!, a[o]!, 0, 'YXZ') : E.set(a[0]!, -a[1]!, a[2]!, 'YXZ'))); A.copy(c.p); if (left) A.x = -A.x } else { Q.setFromEuler(E.set(a[f ? o + 1 + j : 2 + j]!, 0, 0, 'XYZ')); A.set(0, 0, c.len[j - 1]!) } mirror(Q); const n = this.now[j0++]!; M.makeRotationFromQuaternion(Q).setPosition(A); n.multiplyMatrices(m, M); m = n } })
  }
  /** Lets the cloth fall for dt seconds. ground: height of the floor under a place, in the same space as the pose. */
  /** Part steps of the cloth in a second. Weak computers take fewer. */ pace = 300
  cloth(dt: number, ground: (x: number, z: number) => number) { for (const n of this.nets) n.step(dt, ground) }
  /** After a jump to another place. */
  settle() { for (const n of this.nets) n.reset() }
  /** Writes what the shader reads, seen from the origin. */
  write() {
    const o = this.origin, e = new Float64Array(16), out = this.bones, n = this.now.length
    for (let i = 0; i < n; i++) { const a = this.now[i]!.elements, b = this.file.back[i]!.elements, k = i * 16; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) e[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!; e[12]! -= o.x; e[13]! -= o.y; e[14]! -= o.z; out.set(e, k) }
  }
}

// ---- Cloth that hangs --------------------------------------------------------------

/** Rods the cloth lies on: from, to, radius at both ends. */
const RODS = 9
/** A net of points held by lengths. Small steps with one round each: stays stiff at any length of picture. */
export class Cloth {
  private n: number; private p: Float64Array; private v: Float64Array; private goal: Float64Array; private was: Float64Array; private pin: Float64Array; private rest: Float64Array
  private pairs: { a: Int32Array; b: Int32Array; l: Float64Array; s: Float64Array }; private rods = new Float64Array(RODS * 8); private old = new Float64Array(RODS * 8); private gap: Float64Array; private fresh = true; private skirt: boolean
  constructor(private net: Net, private file: HunterFile, private body: Body) {
    const { rows, cols, first, half, weld } = net, n = (this.n = rows * cols), R3 = (this.rest = new Float64Array(n * 3)); this.skirt = net.name === 'skirt'
    for (let i = 0; i < n; i++) { const e = file.rest[first + i]!.elements; R3[i * 3] = e[12]!; R3[i * 3 + 1] = e[13]!; R3[i * 3 + 2] = e[14]! }
    this.p = R3.slice(); this.v = new Float64Array(n * 3); this.goal = R3.slice(); this.was = R3.slice(); this.pin = new Float64Array(n); this.gap = new Float64Array(n * RODS).fill(9)
    const a: number[] = [], b: number[] = [], l: number[] = [], s: number[] = [], tie = (i: number, j: number, k: number, long = -1) => { a.push(i); b.push(j); l.push(long >= 0 ? long : Math.hypot(R3[i * 3]! - R3[j * 3]!, R3[i * 3 + 1]! - R3[j * 3 + 1]!, R3[i * 3 + 2]! - R3[j * 3 + 2]!)); s.push(k) }, whole = half || cols
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const o = j * cols + i, c = i % whole; if (c + 1 < whole) tie(o, o + 1, 1); if (j + 1 < rows) tie(o, o + cols, 1); if (c + 1 < whole && j + 1 < rows) { tie(o, o + cols + 1, 0.35); tie(o + 1, o + cols, 0.35) } if (c + 2 < whole) tie(o, o + 2, this.skirt ? 0.3 : 0.6); if (j + 2 < rows) tie(o, o + 2 * cols, this.skirt ? 0.22 : 0.5)
    }
    if (half) for (let j = 0; j < rows; j++) { if (j < weld) tie(j * cols + half - 1, j * cols + cols - 1, 1); if (j < 4) { tie(j * cols, j * cols + half, 1); tie(j * cols + 1, j * cols + half + 1, 0.5) } }
    this.pairs = { a: Int32Array.from(a), b: Int32Array.from(b), l: Float64Array.from(l), s: Float64Array.from(s) }
    // The upper edge is held. The rest is drawn a little to the shape it was cut in: waxed cloth is stiff.
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const o = j * cols + i, back = !this.skirt && Math.abs(R3[o * 3]!) < 0.15 && R3[o * 3 + 2]! < 0; this.pin[o] = this.skirt ? (j ? 9 / (1 + j) : 1e9) : j < 2 ? 1e9 : back ? 1500 : 110 }
    this.shape(true); for (let i = 0; i < n; i++) for (let r = 0; r < RODS; r++) this.gap[i * RODS + r] = this.far(i, r, this.rods)
  }
  reset() { this.fresh = true }
  /** Rods from the joints of the body. */
  private shape(rest = false) {
    const b = this.body, r = this.rods, put = (k: number, A_: { x: number; y: number; z: number }, B_: { x: number; y: number; z: number }, ra: number, rb: number) => { r[k * 8] = A_.x; r[k * 8 + 1] = A_.y; r[k * 8 + 2] = A_.z; r[k * 8 + 3] = B_.x; r[k * 8 + 4] = B_.y; r[k * 8 + 5] = B_.z; r[k * 8 + 6] = ra; r[k * 8 + 7] = rb }, J = b.file.joints, v = (n: string) => new THREE.Vector3(...J[n]!)
    for (let i = 0; i < 2; i++) {
      const k = SIDES[i]!, s = i ? -1 : 1, l = b.legs[i as 0 | 1], a = b.arms[i as 0 | 1]
      if (rest) { put(i * 2, v('thigh' + k), v('shin' + k), 0.1, 0.082); put(i * 2 + 1, v('shin' + k), v('foot' + k), 0.082, 0.075); const S = new THREE.Vector3(s * 0.184, 1.48, 0), e = new THREE.Vector3().setFromMatrixPosition(b.file.rest[b.file.first['arm' + k]! + 6]!); put(4 + i, S, e, 0.074, 0.066) }
      else { put(i * 2, l.S, l.E, 0.122, 0.102); put(i * 2 + 1, l.E, l.W, 0.1, 0.088); put(4 + i, a.S, a.E, 0.074, 0.066) }
    }
    const on = (n: string, x: number, y: number, z: number) => { const p = new THREE.Vector3(x, y, z); return rest ? p : b.on(n, p) }
    put(6, on('hips', 0.06, 0.95, -0.02), on('hips', -0.06, 0.95, -0.02), 0.13, 0.13); put(7, on('chest', 0.1, 1.36, 0), on('chest', -0.1, 1.36, 0), 0.115, 0.115); put(8, on('chest', 0.1, 1.45, -0.005), on('chest', -0.1, 1.45, -0.005), 0.075, 0.075)
  }
  /** Room between a point and a rod, and in N the way out. */
  private far(i: number, r: number, R: Float64Array, p: ArrayLike<number> = this.p) { const k = r * 8, ax = R[k]!, ay = R[k + 1]!, az = R[k + 2]!, bx = R[k + 3]! - ax, by = R[k + 4]! - ay, bz = R[k + 5]! - az, x = p[i * 3]! - ax, y = p[i * 3 + 1]! - ay, z = p[i * 3 + 2]! - az, t = clamp((x * bx + y * by + z * bz) / Math.max(1e-9, bx * bx + by * by + bz * bz)), dx = x - bx * t, dy = y - by * t, dz = z - bz * t, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9; NX = dx / d; NY = dy / d; NZ = dz / d; return d - (R[k + 6]! + (R[k + 7]! - R[k + 6]!) * t) }
  private aim() {
    const { rows, cols } = this.net, g = this.goal, R3 = this.rest, b = this.body, f = this.file, held = f.held.cape
    // Where each point would lie if the cloth were a board on the body.
    const m = b.now[b.names.belt!]!.elements, r = f.joints.hips!, c = b.now[b.names.chest!]!.elements, q = f.joints.chest!
    for (let i = 0; i < rows * cols; i++) { const e = this.skirt ? m : c, o = this.skirt ? r : q, x = R3[i * 3]! - o[0], y = R3[i * 3 + 1]! - o[1], z = R3[i * 3 + 2]! - o[2]; for (let k = 0; k < 3; k++) g[i * 3 + k] = e[k]! * x + e[4 + k]! * y + e[8 + k]! * z + e[12 + k]! }
    if (!this.skirt) for (let i = 0; i < cols * 2; i++) { A.set(0, 0, 0); let w = 0; for (let k = 0; k < 4; k++) { const s = held.weight[i * 4 + k]!, n = held.bone[i * 4 + k]!; if (s < 1e-4) continue; w += s; B.set(R3[i * 3]!, R3[i * 3 + 1]!, R3[i * 3 + 2]!).applyMatrix4(M.copy(f.rest[n]!).invert()).applyMatrix4(b.now[n]!); A.addScaledVector(B, s) } A.divideScalar(w || 1); g[i * 3] = A.x; g[i * 3 + 1] = A.y; g[i * 3 + 2] = A.z }
    // Over the shoulders it goes with the upper arm: raised, the arm carries it like a small roof.
    if (!this.skirt) for (const k of [0, 1] as const) {
      const a = b.arms[k], s = k ? -1 : 1, S0 = b.on('chest', B.set(s * 0.184, 1.48, 0), X), d0 = Y.setFromMatrixPosition(f.rest[f.first[k ? 'arm.R' : 'arm.L']! + 6]!).sub(B).normalize(); M.copy(b.now[b.names.chest!]!).multiply(N.copy(f.rest[b.names.chest!]!).invert()); d0.transformDirection(M)
      TWIST.setFromUnitVectors(d0, Z.copy(a.E).sub(a.S).normalize()); for (let i = 0; i < rows * cols; i++) { const x = R3[i * 3]! * s, t = clamp((x - 0.075) / 0.1), w = t * t * (3 - 2 * t) * 0.78 * (0.45 + 0.55 * clamp((R3[i * 3 + 2]! + 0.12) / 0.12)) * clamp((Math.floor(i / cols) + 0.5) / 2); if (w <= 0) continue; HALF.identity().slerp(TWIST, w); A.set(g[i * 3]!, g[i * 3 + 1]!, g[i * 3 + 2]!).sub(S0).applyQuaternion(HALF).add(S0).addScaledVector(Z.copy(a.S).sub(S0), w); g[i * 3] = A.x; g[i * 3 + 1] = A.y; g[i * 3 + 2] = A.z }
    }
  }
  step(dt: number, ground: (x: number, z: number) => number) {
    const { rows, cols } = this.net, n = this.n, p = this.p, v = this.v, g = this.goal, w = this.was, pin = this.pin, { a, b, l, s } = this.pairs; w.set(g); this.old.set(this.rods); this.aim(); this.shape()
    const jump = this.fresh || Math.hypot(g[0]! - w[0]!, g[1]! - w[1]!, g[2]! - w[2]!) > 0.6; if (jump) { this.fresh = false; p.set(g); v.fill(0); w.set(g); this.old.set(this.rods) }
    const steps = jump ? 90 : Math.max(1, Math.min(12, Math.round(dt * this.body.pace))), h = jump ? 1 / 240 : dt / steps, last = new Float64Array(n * 3), R = new Float64Array(this.rods.length), drag = Math.exp(-h * 1.5)
    const floor = new Float64Array(n); for (let i = 0; i < n; i++) floor[i] = p[i * 3 + 1]! < g[1]! - 0.2 || this.skirt ? ground(p[i * 3]!, p[i * 3 + 2]!) + 0.008 : -1e9
    for (let q = 1; q <= steps; q++) {
      const t = q / steps; for (let i = 0; i < R.length; i++) R[i] = this.old[i]! + (this.rods[i]! - this.old[i]!) * t; last.set(p)
      for (let i = 0; i < n; i++) { const o = i * 3; if (pin[i]! > 1e8) { for (let c = 0; c < 3; c++) p[o + c] = w[o + c]! + (g[o + c]! - w[o + c]!) * t; continue } v[o + 1]! -= 9.81 * h; for (let c = 0; c < 3; c++) { v[o + c]! *= drag; const to = w[o + c]! + (g[o + c]! - w[o + c]!) * t, k = 1 - Math.exp(-pin[i]! * h); p[o + c]! += v[o + c]! * h + (to - p[o + c]!) * k * 0.5 } }
      for (let turn = 0; turn < (this.skirt ? 2 : 4); turn++) for (let k = 0; k < a.length; k++) { const i = a[k]! * 3, j = b[k]! * 3, wi = pin[a[k]!]! > 1e8 ? 0 : 1, wj = pin[b[k]!]! > 1e8 ? 0 : 1; if (!(wi + wj)) continue; const x = p[j]! - p[i]!, y = p[j + 1]! - p[i + 1]!, z = p[j + 2]! - p[i + 2]!, d = Math.sqrt(x * x + y * y + z * z) || 1e-9, e = ((d - l[k]!) / d / (wi + wj)) * s[k]!; p[i]! += x * e * wi; p[i + 1]! += y * e * wi; p[i + 2]! += z * e * wi; p[j]! -= x * e * wj; p[j + 1]! -= y * e * wj; p[j + 2]! -= z * e * wj }
      for (let i = 0; i < n; i++) {
        if (pin[i]! > 1e8) continue; const o = i * 3
        for (let r = this.skirt ? 0 : 4; r < (this.skirt ? 7 : RODS); r++) { if (this.skirt && (r === 4 || r === 5)) continue; const room = Math.min(0, Math.max(this.skirt && r < 4 ? (i < cols * 2 ? -0.04 : -0.004) : -9, this.gap[i * RODS + r]!)), d = this.far(i, r, R) - room; if (d >= 0) continue; const x = NX, y = NY, z = NZ; p[o]! -= x * d; p[o + 1]! -= y * d; p[o + 2]! -= z * d; for (let c = 0; c < 3; c++) last[o + c]! += (p[o + c]! - last[o + c]!) * 0.12 }
        if (p[o + 1]! < floor[i]!) { p[o + 1] = floor[i]!; last[o]! += (p[o]! - last[o]!) * 0.5; last[o + 2]! += (p[o + 2]! - last[o + 2]!) * 0.5 }
      }
      // The cloth between four points must not cut through a leg either.
      if (this.skirt) for (let j = 1; j + 1 < rows; j++) for (let i = 0; i + 1 < cols; i++) {
        if (i === this.net.half - 1) continue; const o = (j * cols + i) * 3, u = o + cols * 3; for (let c = 0; c < 3; c++) MID[c] = (p[o + c]! + p[o + 3 + c]! + p[u + c]! + p[u + 3 + c]!) / 4
        for (let r = 0; r < 4; r++) { const d = this.far(0, r, R, MID) + 0.004; if (d >= 0) continue; for (const e of [o, o + 3, u, u + 3]) { p[e]! -= NX * d; p[e + 1]! -= NY * d; p[e + 2]! -= NZ * d; last[e]! -= NX * d * 0.9; last[e + 1]! -= NY * d * 0.9; last[e + 2]! -= NZ * d * 0.9 } }
      }
      for (let i = 0; i < n * 3; i++) v[i] = (p[i]! - last[i]!) / h
    }
    if (jump) v.fill(0); this.frames(rows, cols)
  }
  /** A frame on every point, from its neighbours. The same as netframes() in build.py. */
  private frames(rows: number, cols: number) {
    const { half, weld, first } = this.net, p = this.p, get = (j: number, i: number, o: THREE.Vector3) => { const k = (j * cols + i) * 3; return o.set(p[k]!, p[k + 1]!, p[k + 2]!) }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const lo = half && i >= half ? half : 0, hi = half && i < half ? half - 1 : cols - 1; get(j, Math.min(hi, i + 1), X).sub(get(j, Math.max(lo, i - 1), A))
      if (half && j < weld && i % half === half - 1) get(j, (i < half ? cols - 1 : half - 1) - 1, X).sub(get(j, i - 1, A)); if (half && i >= half) X.negate()
      get(Math.max(j - 1, 0), i, Y).sub(get(Math.min(j + 1, rows - 1), i, A)).normalize(); X.addScaledVector(Y, -X.dot(Y)).normalize(); this.body.now[first + j * cols + i]!.makeBasis(X, Y, Z.crossVectors(X, Y)).setPosition(get(j, i, A))
    }
  }
}
let NX = 0, NY = 0, NZ = 0; const MID = [0, 0, 0], TWIST = new THREE.Quaternion(), HALF = new THREE.Quaternion(), N = new THREE.Matrix4()
