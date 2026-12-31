import * as THREE from 'three'
import { LEG, SKELETON, TOE, bone, type Rig } from './bones'
import { clamp, lerp, smooth, window } from './poses'
import type { Build, Pose, Stand } from './types'
import { RODS, type Hold } from './carried'

// The last seconds of an animal. Quiet: the fore legs give way, the chest sinks, the hind legs follow, the body lays
// itself on its side and the head comes down last. Points with fixed distances sink under their weight; the strength of
// each leg fades by itself. No cries, no kicking. Every fall is a little different.

/** Where the points sit in the square stand, how thick the body is there, how heavy it is. */
const POINTS: readonly [name: string, x: number, y: number, z: number, thick: number, mass: number][] = [
  ['thighHL', 0, 0, 0, 0.098, 12], ['thighHR', 0, 0, 0, 0.098, 12], ['loin1', 0, 0, 0, 0.21, 10], ['tail1', 0, 0, 0, 0.10, 5],
  ['bladeFL', 0, 0, 0, 0.165, 13], ['bladeFR', 0, 0, 0, 0.165, 13], ['', 0, 0.72, 0.32, 0.15, 12], ['chest1', 0, 0, 0, 0.21, 14], ['', 0, 0.8, -0.08, 0.20, 16], ['neck1', 0, 0, 0, 0.17, 9],
  ['neck3', 0, 0, 0, 0.09, 6], ['head', 0, 0, 0, 0.075, 4], ['', 0, 1.393, 1.216, 0.045, 2], ['', 0.09, 1.62, 0.86, 0.075, 1.5], ['', -0.09, 1.62, 0.86, 0.075, 1.5],
]
const LEGS_H = ['shin', 'cannon', 'pastern', ''] as const, LEGS_F = ['arm', 'forearm', 'cannon', 'pastern', ''] as const, THICK_H = [0.075, 0.045, 0.032, 0.012], THICK_F = [0.09, 0.06, 0.038, 0.032, 0.012], MASS_H = [5, 2, 0.8, 0.5], MASS_F = [6, 4, 1.4, 0.8, 0.5]
const HL = 15, HR = 19, FL = 23, FR = 28, HORN = 33, COUNT = 37
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), M = new THREE.Matrix4(), a = V(), b = V(), c = V(), d = V(), q = Q(), qp = Q(), qc = Q(), qh = Q(), ql = Q(), r = V(), one = Q(), qo = Q(), X = new THREE.Vector3(1, 0, 0)
export interface Going { vx: number; vz: number; yaw: number; w: number; side: 1 | -1; seed: number; /** Without them the head comes to rest on its cheek. */ horns?: boolean; build?: Build; /** Somebody hangs at its thigh: the hind legs give way first and it sits down, the fore legs hold out a little longer. */ dragged?: boolean }

export class Fall {
  still = false; t = 0
  /** Hands and shoulders that hold it, or null: then its own weight does the rest. */ hold: Hold | null = null; /** Metres of the world for one of its own: a small animal is the big one, scaled. */ size = 1
  private k = 0; /** Somebody has had it in his hands: it lies where he has laid it, and nothing of it is worked out ahead any more. */ moved = false; private readonly was = new Float64Array(NOW); private readonly next = new Float64Array(NOW); private readonly now = new Float64Array(NOW); private held = false; private readonly mid = V()
  /** Lids for the eyes: they close halfway and stay. */
  lids = 0
  private readonly p = new Float64Array(COUNT * 3); private readonly o = new Float64Array(COUNT * 3); private readonly thick: number[] = []; private readonly heavy: number[] = []; private readonly rest: THREE.Vector3[] = []
  private readonly links: number[] = []; private readonly limits: number[] = []; private readonly fix: THREE.Quaternion[] = []; private readonly fixAt: THREE.Vector3[] = []; private first = true
  /** Trunk and fore legs of who hangs on it, in metres of this body: from x, y, z to x, y, z and how thick, one after the other. */ fence: Float32Array | null = null
  private off(i: number, j: number, k: number) {
    const p = this.p, F = this.fence!; i *= 3; j *= 3; const x = p[i]! + (p[j]! - p[i]!) * k, y = p[i + 1]! + (p[j + 1]! - p[i + 1]!) * k, w = p[i + 2]! + (p[j + 2]! - p[i + 2]!) * k
    for (let f = 0; f < F.length; f += 7) {
      const ax = F[f]!, ay = F[f + 1]!, az = F[f + 2]!, dx = F[f + 3]! - ax, dy = F[f + 4]! - ay, dz = F[f + 5]! - az, r = F[f + 6]!, u = clamp(((x - ax) * dx + (y - ay) * dy + (w - az) * dz) / (dx * dx + dy * dy + dz * dz || 1)), ex = x - ax - dx * u, ey = y - ay - dy * u, ez = w - az - dz * u, d = Math.hypot(ex, ey, ez)
      if (d >= r || d < 1e-5) continue; const m = ((r - d) / d) * 0.35; for (const n of i === j ? [i] : [i, j]) { p[n]! += ex * m; p[n + 1]! += ey * m * 0.5; p[n + 2]! += ez * m }
    }
  }
  /** Legs that were bent already push no further out than that. */ private readonly short = [9, 9, 9, 9];
  private readonly give: number[]; private readonly legLen: number[] = []; private readonly lean: number[][] = []; private readonly fp: THREE.Quaternion; private readonly fc: THREE.Quaternion; private readonly fh: THREE.Quaternion; private readonly from: Pose; private calm = 0
  constructor(pose: Pose, private readonly rig: Rig, private readonly g: Going) {
    this.from = { bones: pose.bones.slice(), hoofs: pose.hoofs.slice(), down: 0 }; const R = rig.rest, dice = (k: number) => { const s = Math.sin(g.seed * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s) }
    const own = g.build, list: { on: number; at: THREE.Vector3; thick: number; mass: number }[] = POINTS.map(([n, x, y, z, thick, mass], i) => { const w = own?.points[i]; return n ? { on: bone(n), at: rig.at[bone(n)]!.clone(), thick: w?.[3] ?? thick, mass } : { on: bone(i === 6 || i === 8 ? 'chest2' : 'head'), at: w ? V().set(w[0], w[1], w[2]) : V().set(x, y, z), thick: w?.[3] ?? thick, mass } })
    for (let l = 0; l < 4; l++) (l < 2 ? LEGS_H : LEGS_F).forEach((_, j) => { const i = LEG[l]! + 1 + j, toe = l < 2 ? j === 3 : j === 4; list.push({ on: toe ? i : i, at: toe ? V().copy(rig.at[i]!).add(a.set(0, -0.04, 0.05)) : rig.at[i]!.clone(), thick: (l < 2 ? own?.hind ?? THICK_H : own?.fore ?? THICK_F)[j]!, mass: (l < 2 ? MASS_H : MASS_F)[j]! }) })
    // The antlers: the bow of each beam and the end of its brow tine. They carry the head when it comes down.
    for (const x of [1, -1]) list.push({ on: bone('head'), at: V().set(0.30 * x, 2.05, 0.80), thick: 0.02, mass: 1.2 }, { on: bone('head'), at: V().set(0.10 * x, 1.80, 1.17), thick: 0.012, mass: 0.6 })
    const s = Math.sin(g.yaw), k = Math.cos(g.yaw), B = pose.bones
    list.forEach((e, i) => { const n = e.on * 7; q.set(B[n]!, B[n + 1]!, B[n + 2]!, B[n + 3]!); a.copy(e.at).sub(rig.at[e.on]!).applyQuaternion(q).add(b.set(B[n + 4]!, B[n + 5]!, B[n + 6]!)); this.p.set([a.x * k + a.z * s, a.y, -a.x * s + a.z * k], i * 3); this.thick.push(e.thick); this.heavy.push(1 / e.mass); this.rest.push(e.at) })
    const link = (i: number, j: number, now = false) => this.links.push(i, j, now ? this.far(i, j) : this.rest[i]!.distanceTo(this.rest[j]!)), limit = (i: number, j: number, lo: number, hi: number) => { const l = this.rest[i]!.distanceTo(this.rest[j]!); this.limits.push(i, j, l * lo, l * hi) }
    for (const set of [[0, 1, 2, 3], [4, 5, 6, 7, 8, 9], [11, 12, 13, 14, ...(g.horns === false ? [] : [HORN, HORN + 1, HORN + 2, HORN + 3])]]) set.forEach((i, x) => set.slice(x + 1).forEach((j) => link(i, j)))
    link(2, 7); link(9, 10); link(10, 11)
    // Back, neck and head bend as far as they do in life.
    // The trunk is a plank with a little give: a deer is stiff between shoulder and hip.
    limit(0, 4, 0.965, 1.02); limit(1, 5, 0.965, 1.02); limit(0, 5, 0.97, 1.02); limit(1, 4, 0.97, 1.02); limit(3, 7, 0.96, 1.01); limit(2, 9, 0.975, 1.01); limit(0, 8, 0.93, 1.05); limit(1, 8, 0.93, 1.05); limit(2, 6, 0.97, 1.03); limit(3, 6, 0.97, 1.03)
    limit(9, 11, 0.86, 1.04); limit(7, 10, 0.8, 1.16); limit(4, 10, 0.75, 1.3); limit(5, 10, 0.75, 1.3); limit(6, 11, 0.7, 1.25); limit(10, 12, 0.72, 1.35); limit(9, 12, 0.6, 1.22); limit(10, 13, 0.8, 1.2); limit(10, 14, 0.8, 1.2)
    for (const [h, root] of [[HL, 0], [HR, 1]] as const) { link(root, h); link(h, h + 1); link(h + 1, h + 2); link(h + 2, h + 3); this.limits.push(root, h + 1, 0.24, 0.63, h, h + 2, 0.3, 0.705, h + 1, h + 3, 0.31, 0.46, 3, h + 1, 0.5, 1, 3, h + 2, 0.84, 1.35) }
    for (const [f, root] of [[FL, 4], [FR, 5]] as const) { link(root, f); link(f, f + 1); link(f + 1, f + 2); link(f + 2, f + 3); link(f + 3, f + 4); limit(f, 6, 0.72, 1.2); limit(f, 7, 0.86, 1.12); limit(f, 9, 0.7, 1.5); this.limits.push(root, f + 1, 0.33, 0.52, f, f + 2, 0.22, 0.545, f + 1, f + 3, 0.26, 0.605, f + 2, f + 4, 0.24, 0.42) }
    // The numbers above are those of a deer. Another build bends as far for its size.
    if (own) { const deer = (i: number) => { if (i < 15) { const [n, x, y, z] = POINTS[i]!; return n ? SKELETON[bone(n)]!.at : [x, y, z] as const } const l = i < HR ? 0 : i < FL ? 1 : i < FR ? 2 : 3, j = i - [HL, HR, FL, FR][l]!, at = SKELETON[LEG[l]! + 1 + j]!.at; return j === (l < 2 ? 3 : 4) ? [at[0], at[1] - 0.04, at[2] + 0.05] as const : at }, L = this.limits
      for (let i = L.length - 4; i >= 0; i -= 4) { const i0 = L[i]!, j0 = L[i + 1]!; if (j0 < HL) continue; const p = deer(i0), q = deer(j0), f = this.rest[i0]!.distanceTo(this.rest[j0]!) / Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); L[i + 2]! *= f; L[i + 3]! *= f } }
    // Left and right never lie in one another.
    for (const j of [0, 1, 2, 3]) this.limits.push(HL + j, HR + j, j ? 0.085 : 0.13, 1.3); for (const j of [1, 2, 3, 4]) this.limits.push(FL + j, FR + j, 0.085, 1.3); for (const j of [2, 3]) for (const m of [2, 3]) this.limits.push(HL + j, HR + m, 0.075, 2)
    // One fore leg first, the other right after, then the hind legs.
    const e = dice(1) < 0.5 ? 0 : 1; this.give = [0.16 + 0.1 * dice(2) + e * 0.08, 0.16 + 0.1 * dice(3) + (1 - e) * 0.08, 0.02 + e * 0.14, 0.02 + (1 - e) * 0.14]; if (g.dragged) this.give = [0.05 * (1 - e), 0.05 * e, 0.2 + e * 0.14, 0.2 + (1 - e) * 0.14]
    // Turn of the whole leg, bend from hock or carpus on, bend of the fetlock (radians, plus: the hoof goes back). The upper legs lie a little apart from the lower ones.
    for (let l = 0; l < 4; l++) { const low = (l % 2 ? -1 : 1) === g.side, d = (k: number) => dice(20 + l * 3 + k) - 0.5; this.lean.push(l < 2 ? [(low ? -0.10 : 0.16) + 0.2 * d(0), 0.12 * d(1), 0.35] : [(low ? -0.24 : 0.12) + 0.2 * d(0), (low ? 0.18 : 0.42) + 0.2 * d(1), 0.4]) }
    for (let l = 0; l < 4; l++) this.legLen.push(this.far(l < 2 ? l : l + 2, this.foot(l)))
    this.fp = this.frame(Q(), 0, 1, 2, 3, true).clone(); this.fc = this.frame(Q(), 4, 5, 9, 7, true).clone(); this.fh = this.frame(Q(), 13, 14, 12, 11, true).clone()
    for (let i = 0; i < R.length; i++) { this.fix.push(Q()); this.fixAt.push(V()) }
    for (const i of TRUNK) this.mid.addScaledVector(this.rest[i]!, 1 / TRUNK.length)
  }
  /** Middle and turn of its trunk now, in metres of the world: z to the head, y to the back. */
  trunk(at: THREE.Vector3, turn: THREE.Quaternion) { at.set(0, 0, 0); for (const i of TRUNK) at.addScaledVector(this.get(d, i), this.size / TRUNK.length); turn.copy(this.frame(qo, 4, 5, 9, 7)).multiply(ql.copy(this.fc).invert()); return at }
  /** Reads what holds it: the way from the last picture to this one is walked in small steps. */
  private grasped() {
    const h = this.hold, n = this.next, w = this.was, s = 1 / this.size
    if (!h) { if (this.held) { this.held = false; /* Laid down: its trunk stays where he put it. Dropped: it falls. */ this.laid = n[7]! < 0.75; if (this.laid) { n[7] = 0.25; n[8] = n[9] = 0; w.set(n) } this.k = 0; this.t = 2.7; this.still = false; this.calm = 0; this.frame(qc, 4, 5, 9, 7); (this.g as { side: number }).side = M.elements[1]! < 0 ? 1 : -1 } return }
    w.set(n); n[0] = h.at.x * s; n[1] = h.at.y * s; n[2] = h.at.z * s; n[3] = h.turn.x; n[4] = h.turn.y; n[5] = h.turn.z; n[6] = h.turn.w; n[7] = h.k; n[8] = h.grip[0]; n[9] = h.grip[1]; h.hands.forEach((v, i) => { n[10 + i * 3] = v.x * s; n[11 + i * 3] = v.y * s; n[12 + i * 3] = v.z * s }); for (let i = 0; i < RODS * 8; i++) n[16 + i] = h.rods[i]! * s
    if (w[3]! * n[3]! + w[4]! * n[4]! + w[5]! * n[5]! + w[6]! * n[6]! < 0) for (let i = 3; i < 7; i++) n[i] = -n[i]!
    if (!this.held) { this.held = this.moved = true; this.laid = false; w.set(n); this.first = false; this.t = Math.max(this.t, 4) } this.still = false
  }
  /** His shoulders carry the trunk, his hands the legs. */
  /** 1 while it is held, and then slowly 0: in his hands the joints give way further, and they close again by and by. */ private soft = 0; /** Seconds it is held. */ private since = 0; private readonly mid0 = V(); private laid = false; private readonly last = new Float64Array(COUNT * 3)
  private carry(q: number) {
    const { p, now } = this, w = this.was, n = this.next; for (let i = 0; i < NOW; i++) now[i] = w[i]! + (n[i]! - w[i]!) * q; qh.set(now[3]!, now[4]!, now[5]!, now[6]!).normalize(); this.k = now[7]!
    for (const [i, much, sag] of SEAT) { a.copy(this.rest[i]!).sub(this.mid).applyQuaternion(qh); const e = much * this.k, m = i * 3; p[m]! += (now[0]! + a.x - p[m]!) * e; p[m + 1]! += (now[1]! + a.y - sag * (this.g.build?.sag ?? 1) * this.k - p[m + 1]!) * e; p[m + 2]! += (now[2]! + a.z - p[m + 2]!) * e }
    // Both legs of a pair in one fist, just above the fetlock.
    for (let l = 0; l < 4; l++) { const hind = l < 2, e = now[hind ? 9 : 8]! * 0.5; if (e < 0.004) continue; const i = (hind ? HL + l * 4 + 1 : FL + (l - 2) * 5 + 2) * 3, j = i + 3, o = hind ? 13 : 10, f = 0.45; for (let c = 0; c < 3; c++) { const g = now[o + c]! - (p[i + c]! * (1 - f) + p[j + c]! * f); p[i + c]! += g * e; p[j + c]! += g * e } }
  }
  /** Neck, head, antlers and legs lie against him and do not go through. */
  private against() {
    const { p, o, thick, now } = this
    const meet = (i: number, j: number, f: number, r: number, skip: number) => {
      const I = i * 3, J = j * 3, x = p[I]! + (p[J]! - p[I]!) * f, y = p[I + 1]! + (p[J + 1]! - p[I + 1]!) * f, z = p[I + 2]! + (p[J + 2]! - p[I + 2]!) * f
      for (let n = 0; n < RODS; n++) {
        if (skip >> n & 1) continue; const b = 16 + n * 8, ax = now[b]!, ay = now[b + 1]!, az = now[b + 2]!, ux = now[b + 3]! - ax, uy = now[b + 4]! - ay, uz = now[b + 5]! - az, k = clamp(((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / (ux * ux + uy * uy + uz * uz || 1)), R = lerp(now[b + 6]!, now[b + 7]!, k) + r, dx = x - ax - ux * k, dy = y - ay - uy * k, dz = z - az - uz * k, dd = dx * dx + dy * dy + dz * dz
        if (dd >= R * R || dd < 1e-9) continue; const d = Math.sqrt(dd), e = ((R - d) / d) * 0.6 * Math.min(1, 0.02 + this.since / 0.6), wa = 1 - f, wb = f, s = 1 / (wa * wa + wb * wb); for (const [q, m] of [[I, wa * s], [J, wb * s]] as const) if (m) { p[q]! += dx * e * m; p[q + 1]! += dy * e * m; p[q + 2]! += dz * e * m; for (let c = 0; c < 3; c++) o[q + c]! += (p[q + c]! - o[q + c]!) * 0.06 }
      }
    }
    for (let i = 10; i < COUNT; i++) meet(i, i, 0, thick[i]!, 0); for (const [i, j, r] of BETWEEN) meet(i, j, 0.5, r, 0)
  }
  private far(i: number, j: number) { const p = this.p; i *= 3; j *= 3; return Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!, p[i + 2]! - p[j + 2]!) }
  private foot(l: number) { return l < 2 ? HL + l * 4 + 2 : FL + (l - 2) * 5 + 3 }
  private get(o: THREE.Vector3, i: number, rest = false) { return rest ? o.copy(this.rest[i]!) : o.set(this.p[i * 3]!, this.p[i * 3 + 1]!, this.p[i * 3 + 2]!) }
  /** Turn of a stiff part from four of its points: left, right, front, back. */
  private frame(o: THREE.Quaternion, l: number, rr: number, f: number, bk: number, rest = false) { this.get(a, l, rest).sub(this.get(b, rr, rest)).normalize(); this.get(c, f, rest).sub(this.get(b, bk, rest)); c.addScaledVector(a, -c.dot(a)).normalize(); b.crossVectors(c, a); return o.setFromRotationMatrix(M.makeBasis(a, b, c)) }
  /** The points were made round the origin: put them where the animal stands. */
  place(x: number, y: number, z: number) { for (let i = 0; i < COUNT * 3; i += 3) { this.p[i]! += x; this.p[i + 1]! += y; this.p[i + 2]! += z } const v = Math.hypot(this.g.vx, this.g.vz), k = v > 3.2 ? 3.2 / v : 1, h = 1 / 240; this.o.set(this.p); for (let i = 0; i < COUNT * 3; i += 3) { this.o[i]! -= this.g.vx * k * h; this.o[i + 2]! -= this.g.vz * k * h } }

  step(dt: number, ground: (x: number, z: number) => number, at: Stand, out: Pose) {
    if (this.hold || this.held) this.grasped()
    if (!this.still) { const n = Math.max(1, Math.round(dt * 240)), h = 1 / 240; if (this.held && this.g.build?.light) { const e = this.next[9]! * (1 - Math.exp(-dt * 9)); this.wx += ((this.next[13]! - this.was[13]!) / n - this.wx) * e; this.wz += ((this.next[15]! - this.was[15]!) / n - this.wz) * e } else this.wx = this.wz = 0
      for (let i = 0; i < n; i++) { this.q = (i + 1) / n; this.sub(h, ground) } }
    this.hang += ((this.held ? 1 : 0) - this.hang) * (1 - Math.exp(-dt * 3)); this.write(ground, at, out)
  }
  /** How far a long brush hangs: 0 lies as it grew, 1 hangs from the rump. */ private hang = 0
  private brush(out: Pose, turn: THREE.Quaternion, root: THREE.Vector3) {
    const R = this.rig.at, at = r.copy(root); for (const [k, n] of [17, 18, 19].entries()) {
      const next = n < 19 ? R[n + 1]! : a.copy(R[19]!).multiplyScalar(2).sub(R[18]!), grown = b.copy(next).sub(R[n]!).applyQuaternion(turn), long = grown.length(); grown.divideScalar(long); c.set(0, 1, 0).applyQuaternion(turn).multiplyScalar(0.25); c.y -= 1
      const m = smooth(this.hang) * [0.7, 0.93, 1][k]!; d.copy(grown).multiplyScalar(1 - m).addScaledVector(c, m); const l = d.length(); if (l < 1e-3) d.copy(grown); else d.divideScalar(l); this.rig.put(out, n, q.setFromUnitVectors(grown, d).multiply(turn), at); at.addScaledVector(d, long)
    }
  }
  /** How the hand it hangs from moves on: its swinging dies down against that, not against the wood, or it would trail behind him. */ private wx = 0; private wz = 0
  private hips = 0
  private q = 1
  private sub(h: number, ground: (x: number, z: number) => number) {
    if (this.g.dragged && this.t === 0) { for (let l = 0; l < 2; l++) this.short[l] = this.far(l, this.foot(l)) * 0.98 }
    const carried = this.held, soft = (this.soft = carried ? 1 : Math.max(0, this.soft - h / 1.1)); this.since = carried ? this.since + h : 0
    const { p, o, heavy, thick } = this, t = (this.t += h), G = 9.81 * h * h, side = this.g.side
    this.frame(qc, 4, 5, 9, 7); const lx = M.elements[0]!, lz = M.elements[2]!, ly = M.elements[1]!, fx = M.elements[8]!, fy = M.elements[9]!, fz = M.elements[10]!
    if (this.moved) { this.last.set(p); this.mid0.set(0, 0, 0); for (const i of TRUNK) this.mid0.addScaledVector(this.get(a, i), 1 / 8) }
    const down = this.g.dragged && !this.moved && t < 2.4; if (down) this.hips = (p[1]! + p[4]! + p[7]! + p[10]!) / 4
    let move = 0; const air = 1 - 0.9 * h - 2.2 * h * smooth((t - 0.9) / 1.2)
    for (let i = 0; i < COUNT; i++) { const n = i * 3; for (let k = 0; k < 3; k++) { const x = p[n + k]!, v = (x - o[n + k]!) * air + (k === 1 ? 0 : (k ? this.wz : this.wx) * (1 - air)); o[n + k] = x; p[n + k] = x + v - (k === 1 ? G : 0); move = Math.max(move, Math.abs(v)) } }
    // It leans over to one side as the hind legs give way. Falls to its left when side is 1.
    const up = Math.hypot(lx, lz), tip = 3.4 * smooth((t - 0.14) / 0.4) * (1 - smooth((t - 1.1) / 0.5)) * up * h * h, hx = lx / Math.max(up, 0.2), hz = lz / Math.max(up, 0.2)
    for (const i of [4, 5, 7, 2, 9]) { p[i * 3]! += hx * side * tip; p[i * 3 + 2]! += hz * side * tip } for (const i of [6]) { p[i * 3]! -= hx * side * tip * 0.6; p[i * 3 + 2]! -= hz * side * tip * 0.6 }
    // Whatever leg gives way first: it turns onto the side it is meant to lie on, in its own time, and does not roll on over its back.
    if (!this.moved && t < 3) {
      const way = 0.94 * smooth((t - 0.02) / 0.75), lies = Math.atan2(-ly * side, M.elements[5]!), e = lies < -2 ? -2 : Math.asin(way) - lies, push = clamp(e, -1.2, 1.8) * GUIDE * (1 - smooth((t - 2) / 1)) * h * h * -side, stop = 1 - Math.exp(-h * 5 * smooth((t - 0.5) / 0.4))
      d.set(0, 0, 0); r.set(0, 0, 0); for (const i of TRUNK) { const n = i * 3; d.x += p[n]! / 8; d.y += p[n + 1]! / 8; d.z += p[n + 2]! / 8; r.x += o[n]! / 8; r.y += o[n + 1]! / 8; r.z += o[n + 2]! / 8 }
      let turn = 0, all = 0; for (const i of TRUNK) { const n = i * 3, x = p[n]! - d.x, y = p[n + 1]! - d.y, z = p[n + 2]! - d.z, ux = fy * z - fz * y, uy = fz * x - fx * z, uz = fx * y - fy * x; turn += (x - o[n]! + r.x) * ux + (y - o[n + 1]! + r.y) * uy + (z - o[n + 2]! + r.z) * uz; all += ux * ux + uy * uy + uz * uz } turn = (turn / Math.max(all, 1e-6)) * stop
      for (const i of TRUNK) { const n = i * 3, x = p[n]! - d.x, y = p[n + 1]! - d.y, z = p[n + 2]! - d.z, ux = fy * z - fz * y, uy = fz * x - fx * z, uz = fx * y - fy * x; p[n]! += ux * push; p[n + 1]! += uy * push; p[n + 2]! += uz * push; o[n]! += ux * turn; o[n + 1]! += uy * turn; o[n + 2]! += uz * turn }
    }
    // The hind end never overtakes the front: once it has swung too far round or over, only its way on is taken from it, never its way back.
    if (!this.moved) { const cx = p[21]! - p[6]!, cz = p[23]! - p[8]!, flat = Math.hypot(cx, cz) || 1e-6, ux = cx / flat, uz = cz / flat, sn = Math.sin(this.g.yaw), cn = Math.cos(this.g.yaw), turn = Math.atan2(ux * cn - uz * sn, ux * sn + uz * cn), k = smooth((Math.abs(turn) - 0.3) / 0.3) * clamp(flat / 0.4) * 0.25, up2 = smooth((p[7]! - p[22]! - 0.3) / 0.25) * 0.2, sg = Math.sign(turn)
      if (k > 0 || up2 > 0) for (const i of REAR) { const n = i * 3, vx = p[n]! - o[n]! - p[21]! + o[21]!, vz = p[n + 2]! - o[n + 2]! - p[23]! + o[23]!, vy = p[n + 1]! - o[n + 1]!, out = (-vx * uz + vz * ux) * sg; if (k > 0 && out > 0) { o[n]! += -uz * sg * out * k; o[n + 2]! += ux * sg * out * k } if (up2 > 0) { if (vy > 0) o[n + 1]! += vy * up2; const on = vx * ux + vz * uz; if (on > 0) { o[n]! += ux * on * up2; o[n + 2]! += uz * on * up2 } } } }
    // Pulled down alive: the legs run on a little and the head comes up once or twice, weaker and weaker, and then it is still.
    if (this.g.dragged && !this.moved && t > 0.95 && t < 3.3) {
      const env = smooth((t - 0.95) / 0.25) * (1 - smooth((t - 1.9) / 1.4)) * h * h
      for (let l = 0; l < 4; l++) { const f = this.foot(l), a1 = 46 * env * Math.sin(t * 15 + l * 1.9 + (l > 1 ? 1 : 0)), up1 = 13 * env * Math.max(0, Math.sin(t * 15 + l * 1.9 + 1.4)); for (const i of [f, f - 1]) { p[i * 3]! += fx * a1; p[i * 3 + 2]! += fz * a1; p[i * 3 + 1]! += up1 } }
      const lift = (window(t, 1.35, 1.5, 1.85, 0.25) + 0.6 * window(t, 2.25, 2.35, 2.7, 0.25)) * 34 * h * h; for (const i of [11, 12, 10]) p[i * 3 + 1]! += lift * (i === 10 ? 0.5 : 1)
    }
    // The weight of who hangs there: hips that are down do not come up again.
    if (this.g.dragged && t < 1.6 && !this.moved) for (const i of [0, 1, 2, 3]) { const n = i * 3 + 1, up = p[n]! - o[n]!; if (up > 0) o[n]! += up * 0.9; p[n]! -= 6 * h * h }
    // Hips that are still up after the chest lies go down to the same side.
    const high = this.moved ? 0 : smooth((t - 0.8) / 0.4) * smooth((p[7]! - ground(p[6]!, p[8]!) - 0.38) / 0.2) * 5 * h * h; if (high > 0) for (const i of [0, 1, 2, 3]) { p[i * 3]! += hx * side * high; p[i * 3 + 2]! += hz * side * high; p[i * 3 + 1]! -= high * 0.6 }
    // What pushes it over must not throw it away: as a whole it goes no faster than it came, and a little for the toppling.
    if (!this.moved && !this.g.dragged && t < 3) {
      let vx = 0, vz = 0; for (const i of TRUNK) { vx += (p[i * 3]! - o[i * 3]!) / 8; vz += (p[i * 3 + 2]! - o[i * 3 + 2]!) / 8 } const v = Math.hypot(vx, vz), most = (Math.min(3.2, Math.hypot(this.g.vx, this.g.vz)) + 0.6) * h
      if (v > most) { const e = (1 - most / v) * 0.3; for (let i = 0; i < COUNT; i++) { o[i * 3]! += vx * e; o[i * 3 + 2]! += vz * e } }
      // Nor does it spin round on the spot: the further it has turned from the way it stood, the less.
      let mx = 0, mz = 0, spin = 0, all = 0; for (const i of TRUNK) { mx += p[i * 3]! / 8; mz += p[i * 3 + 2]! / 8 } for (const i of TRUNK) { const x = p[i * 3]! - mx, z = p[i * 3 + 2]! - mz; spin += z * (p[i * 3]! - o[i * 3]! - vx) - x * (p[i * 3 + 2]! - o[i * 3 + 2]! - vz); all += x * x + z * z } spin /= Math.max(all, 0.05)
      const cx = p[21]! - p[6]!, cz = p[23]! - p[8]!, sn = Math.sin(this.g.yaw), cn = Math.cos(this.g.yaw), turned = Math.atan2(cx * cn - cz * sn, cx * sn + cz * cn), top = 1.5 * clamp(1 - Math.abs(turned) / 0.75) * h
      if (Math.abs(spin) > top && spin * turned > 0) { const e = (spin - Math.sign(spin) * top) * 0.3; for (let i = 0; i < COUNT; i++) { const x = p[i * 3]! - mx, z = p[i * 3 + 2]! - mz; o[i * 3]! += z * e; o[i * 3 + 2]! -= x * e } }
    }
    // The neck holds the head up for a while.
    const hold = 1 - smooth((t - 0.75) / 0.6); for (const [i, k] of HELD) p[i * 3 + 1]! += G * k * hold
    for (let z = 0; z < 7; z++) {
      if (carried || this.laid) this.carry(this.q)
      for (let i = 0; i < this.links.length; i += 3) this.pull(this.links[i]!, this.links[i + 1]!, this.links[i + 2]!, 1)
      for (let i = 0; i < this.limits.length; i += 4) { const A = this.limits[i]!, B = this.limits[i + 1]!, l = this.far(A, B); if (soft > 0 && B < 10) { const lo = this.limits[i + 2]! * lerp(1, 0.89, soft), hi = this.limits[i + 3]! * lerp(1, 1.06, soft); if (l < lo) this.pull(A, B, lo, 0.6); else if (l > hi) this.pull(A, B, hi, 0.6) } else if (soft > 0 && B < HL) { const lo = this.limits[i + 2]! * lerp(1, 0.62, soft), hi = this.limits[i + 3]! * lerp(1, 1.2, soft); if (l < lo) this.pull(A, B, lo, 0.4); else if (l > hi) this.pull(A, B, hi, 0.4) } else if (l < this.limits[i + 2]!) this.pull(A, B, this.limits[i + 2]!, 0.6); else if (l > this.limits[i + 3]!) this.pull(A, B, this.limits[i + 3]!, 0.6) }
      // Without strength the folded fore legs open again and lie before the breast.
      const loose = carried ? 0 : (1 - soft) * smooth((t - 0.55) / 0.9) * (1 - 0.75 * smooth((t - 2.6) / 1.2)); if (loose > 0 && z === 0) for (let l = 0; l < 4; l++) this.open(l, loose)
      // Her legs come to rest against who holds her, not in him.
      if (this.fence && z % 2 === 0) for (let l = HL; l < FL; l++) { if (l !== HL + 3 && l !== HR + 3) this.off(l, l + 1, 0.5); this.off(l, l, 0) }
      // Strength of each leg: its length from the joint to the fetlock may shrink, first slowly, then freely.
      for (let l = 0; l < 4; l++) { const s = 1 - smooth((t - this.give[l]!) / (this.g.dragged ? (l < 2 ? 0.26 : 0.6) : l < 2 ? 0.55 : 0.4)); if (s > 0.01) { const F = this.foot(l), len = Math.min(this.legLen[l]! * lerp(0.35, 0.985, s), this.short[l]!); if (this.far(l < 2 ? l : l + 2, F) < len) this.pull(l < 2 ? l : l + 2, F, len, 0.5 * s) } }
      // The spine hardly twists: hips, shoulders and head keep nearly the same side up.
      for (const [A, B, C, D, most0] of TWIST) { const most = most0 * (1 + 0.8 * soft); const x1 = p[A * 3]! - p[B * 3]!, y1 = p[A * 3 + 1]! - p[B * 3 + 1]!, z1 = p[A * 3 + 2]! - p[B * 3 + 2]!, l1 = Math.hypot(x1, y1, z1), x2 = p[C * 3]! - p[D * 3]!, y2 = p[C * 3 + 1]! - p[D * 3 + 1]!, z2 = p[C * 3 + 2]! - p[D * 3 + 2]!, l2 = Math.hypot(x2, y2, z2), dx = x2 / l2 - x1 / l1, dy = y2 / l2 - y1 / l1, dz = z2 / l2 - z1 / l1, e = Math.hypot(dx, dy, dz); if (e <= most) continue; const k = (1 - most / e) * 0.12, a1 = k * l1, a2 = k * l2; p[A * 3]! += dx * a1; p[A * 3 + 1]! += dy * a1; p[A * 3 + 2]! += dz * a1; p[B * 3]! -= dx * a1; p[B * 3 + 1]! -= dy * a1; p[B * 3 + 2]! -= dz * a1; p[C * 3]! -= dx * a2; p[C * 3 + 1]! -= dy * a2; p[C * 3 + 2]! -= dz * a2; p[D * 3]! += dx * a2; p[D * 3 + 1]! += dy * a2; p[D * 3 + 2]! += dz * a2 }
      // Joints only bend the way they bend: stifle and carpus to the front, hock and elbow to the back.
      for (const [A, B, C, w, m] of HINGES) { const i = A * 3, j = B * 3, k = C * 3, x = p[k]! - p[i]!, y = p[k + 1]! - p[i + 1]!, zz = p[k + 2]! - p[i + 2]!, L2 = x * x + y * y + zz * zz || 1, u = ((p[j]! - p[i]!) * x + (p[j + 1]! - p[i + 1]!) * y + (p[j + 2]! - p[i + 2]!) * zz) / L2, f = (fx * x + fy * y + fz * zz) / L2; let nx = fx - x * f, ny = fy - y * f, nz = fz - zz * f; const nl = Math.hypot(nx, ny, nz); if (nl < 0.35) continue; nx /= nl; ny /= nl; nz /= nl; const off = ((p[j]! - p[i]! - x * u) * nx + (p[j + 1]! - p[i + 1]! - y * u) * ny + (p[j + 2]! - p[i + 2]! - zz * u) * nz) * w; if (off < m) { const e = (m - off) * w * 0.35; p[j]! += nx * e; p[j + 1]! += ny * e; p[j + 2]! += nz * e; p[i]! -= nx * e * 0.5; p[i + 1]! -= ny * e * 0.5; p[i + 2]! -= nz * e * 0.5; p[k]! -= nx * e * 0.5; p[k + 1]! -= ny * e * 0.5; p[k + 2]! -= nz * e * 0.5 } }
      // Legs stay near the plane they swing in.
      for (let l = 0; l < 4; l++) { const root = l < 2 ? l : l + 2, sg = l % 2 ? -1 : 1, F = l < 2 ? HL + l * 4 : FL + (l - 2) * 5, n = l < 2 ? 4 : 5; for (let j = 0; j < n; j++) { const i = (F + j) * 3, x = ((p[i]! - p[root * 3]!) * lx + (p[i + 1]! - p[root * 3 + 1]!) * ly + (p[i + 2]! - p[root * 3 + 2]!) * lz) * sg, r1 = (j + 1) / n, hi = 0.07 + lerp(0.2, 0.75, soft) * r1, lo = -0.06 - lerp(0.24, 0.75, soft) * r1, e = x > hi ? hi - x : x < lo ? lo - x : 0; if (e) { const m = e * sg * 0.3; p[i]! += lx * m; p[i + 1]! += ly * m; p[i + 2]! += lz * m } } }
      if (carried && z % 2) this.against()
      for (let i = 0; i < COUNT; i++) {
        const n = i * 3, y = ground(p[n]!, p[n + 2]!) + thick[i]!; if (p[n + 1]! >= y) continue; const deep = y - p[n + 1]!; p[n + 1] = y
        // Hoofs grip, the coat slides a little on the leaves. Head and antlers glide on, or a running stag would swing round them.
        const grip = clamp((i >= HORN || i > 10 && i < HL ? 0.05 : i >= HL ? 0.5 : 0.22) * (0.25 + deep * 60)); p[n] = lerp(p[n]!, o[n]!, grip); p[n + 2] = lerp(p[n + 2]!, o[n + 2]!, grip); o[n + 1]! += (p[n + 1]! - o[n + 1]!) * 0.5
      }
    }
    if (down) { const up = (p[1]! + p[4]! + p[7]! + p[10]!) / 4 - this.hips - 0.12 * h; if (up > 0) for (const n of [1, 4, 7, 10]) { p[n]! -= up; o[n]! -= up * 0.5 } }
    // Lying nearly on its belly or over on its back it turns on, slowly, until it lies on its side.
    if (!this.moved && t > 0.35 && t < 6) {
      this.frame(qo, 4, 5, 9, 7); const X = M.elements[8]!, Y = M.elements[9]!, Z = M.elements[10]!, off = 1.42 - Math.atan2(-M.elements[1]! * side, M.elements[5]!), far = off < -Math.PI ? off + 2 * Math.PI : off, much = Math.max(0, Math.abs(far) - (this.g.build?.light ? 0.2 : 0.7))
      if (much > 0) { r.set(X, Y, Z); q.setFromAxisAngle(r, -side * Math.sign(far) * Math.min(much, 0.8) * h * (much > 1 ? 10 : 5) * smooth((t - 0.35) / 0.4)); d.set(0, 0, 0); for (const i of TRUNK) d.addScaledVector(this.get(a, i), 1 / 8); for (const w of [p, o]) for (let i = 0; i < COUNT * 3; i += 3) { a.set(w[i]!, w[i + 1]!, w[i + 2]!).sub(d).applyQuaternion(q).add(d); w[i] = a.x; w[i + 1] = a.y; w[i + 2] = a.z } }
    }
    // Whoever has it in his hands does not whirl it about, and let go it does not jump.
    if (this.moved) {
      this.frame(qo, 4, 5, 9, 7).multiply(q.copy(qc).invert()); if (qo.w < 0) qo.set(-qo.x, -qo.y, -qo.z, -qo.w); const long = Math.hypot(qo.x, qo.y, qo.z), by = 2 * Math.atan2(long, qo.w), most = h * (this.laid ? 2.2 : 4.5)
      if (by > most) { r.set(qo.x, qo.y, qo.z).divideScalar(long); q.setFromAxisAngle(r, most - by); d.set(0, 0, 0); for (const i of TRUNK) d.addScaledVector(this.get(a, i), 1 / 8); for (const w of [p, o]) for (let i = 0; i < COUNT * 3; i += 3) { a.set(w[i]!, w[i + 1]!, w[i + 2]!).sub(d).applyQuaternion(q).add(d); w[i] = a.x; w[i + 1] = a.y; w[i + 2] = a.z } }
    }
    if (this.moved) {
      d.copy(this.mid0).negate(); for (const i of TRUNK) d.addScaledVector(this.get(a, i), 1 / 8); const l = d.length(), most = h * (carried ? 5 : this.laid ? 2.4 : 7); if (l > most) { d.multiplyScalar(1 - most / l); for (const w of [p, o]) for (let i = 0; i < COUNT * 3; i += 3) { w[i]! -= d.x; w[i + 1]! -= d.y; w[i + 2]! -= d.z } }
    }
    // Head, neck and legs that slide off his arm do so with their weight, not in one jerk.
    if (carried || this.laid) { const most = h * 4.5; for (let i = 0; i < COUNT * 3; i += 3) { const x = p[i]! - this.last[i]!, y = p[i + 1]! - this.last[i + 1]!, z = p[i + 2]! - this.last[i + 2]!, l = Math.hypot(x, y, z); if (l > most) { const e = 1 - most / l; p[i]! -= x * e; p[i + 1]! -= y * e; p[i + 2]! -= z * e } } }
    // Its own loose legs would spin a light body round on the leaves: what is too much of that is turned back, all of it at once.
    if (this.g.build?.light && !this.moved) {
      this.frame(qo, 4, 5, 9, 7); const x = M.elements[8]!, z = M.elements[10]!, by = Math.atan2(x * fz - z * fx, x * fx + z * fz), most = h * (0.9 * (1 - smooth((t - 0.5) / 0.9)) + 0.03), over = by - clamp(by, -most, most)
      if (over) { const c = Math.cos(over), s = Math.sin(over); d.set(0, 0, 0); for (const i of TRUNK) d.addScaledVector(this.get(a, i), 1 / 8); for (const w of [p, o]) for (let i = 0; i < COUNT * 3; i += 3) { const X = w[i]! - d.x, Z = w[i + 2]! - d.z; w[i] = d.x + X * c - Z * s; w[i + 2] = d.z + X * s + Z * c } }
    }
    void heavy; this.lids = 0.62 * smooth((t - 1.2) / 1.6); this.calm = move < 0.00022 ? this.calm + h : 0; if (t > 2.5 && (this.calm > 0.3 || t > 7)) this.still = true
  }
  /** Without strength each leg opens by itself, as far as sinews and joints like it best: stretched away from the belly, a little bent. */
  private open(l: number, much: number) {
    const hind = l < 2, root = hind ? l : l + 2, F = hind ? HL + l * 4 : FL + (l - 2) * 5, n = hind ? 4 : 5, p = this.p, low = (l % 2 ? -1 : 1) === this.g.side, B = this.lean[l]!; let x = p[root * 3]!, y = p[root * 3 + 1]!, zz = p[root * 3 + 2]!, id = root
    if (hind) this.frame(qo, 0, 1, 2, 3).multiply(ql.copy(this.fp).invert()); else this.frame(qo, 4, 5, 9, 7).multiply(ql.copy(this.fc).invert())
    for (let j = 0; j < n; j++) {
      const i = F + j, m = i * 3, w = B[0]! + (j > (hind ? 0 : 1) ? B[1]! : 0) + (j > (hind ? 1 : 2) ? B[2]! : 0); r.copy(this.rest[i]!).sub(this.rest[id]!); r.applyAxisAngle(X, w); r.x = 0; r.applyQuaternion(qo); r.setLength(this.rest[i]!.distanceTo(this.rest[id]!)); x += r.x; y += r.y; zz += r.z; id = i
      const k = much * (low ? 0.012 : 0.016); p[m]! += (x - p[m]!) * k; p[m + 1]! += (y - p[m + 1]!) * k; p[m + 2]! += (zz - p[m + 2]!) * k
    }
  }
  private pull(i: number, j: number, l: number, k: number) { const { p, heavy } = this, a = i * 3, b = j * 3, x = p[b]! - p[a]!, y = p[b + 1]! - p[a + 1]!, z = p[b + 2]! - p[a + 2]!, d = Math.sqrt(x * x + y * y + z * z) || 1e-6, wa = heavy[i]!, wb = heavy[j]!, e = (d - l) / d / (wa + wb) * k; p[a]! += x * e * wa; p[a + 1]! += y * e * wa; p[a + 2]! += z * e * wa; p[b]! -= x * e * wb; p[b + 1]! -= y * e * wb; p[b + 2]! -= z * e * wb }

  /** Points back into bones, seen from the place the animal was given. */
  private write(ground: (x: number, z: number) => number, at: Stand, out: Pose) {
    const { rig } = this, R = rig.at, y0 = ground(at.x, at.z), s = Math.sin(at.yaw), k = Math.cos(at.yaw), P = this.v, B = out.bones
    for (let i = 0; i < COUNT; i++) { const x = this.p[i * 3]! - at.x, z = this.p[i * 3 + 2]! - at.z; P[i]!.set(x * k - z * s, this.p[i * 3 + 1]! - y0, x * s + z * k) }
    const frame = (o: THREE.Quaternion, l: number, rr: number, f: number, bk: number, from: THREE.Quaternion) => { a.subVectors(P[l]!, P[rr]!).normalize(); c.subVectors(P[f]!, P[bk]!); c.addScaledVector(a, -c.dot(a)).normalize(); b.crossVectors(c, a); return o.setFromRotationMatrix(M.makeBasis(a, b, c)).multiply(ql.copy(from).invert()) }
    frame(qp, 0, 1, 2, 3, this.fp); frame(qc, 4, 5, 9, 7, this.fc); frame(qh, 13, 14, 12, 11, this.fh)
    const hung = (i: number, n: number, q: THREE.Quaternion, m: number, j = 0) => { r.copy(R[n]!).sub(this.rest[m]!).applyQuaternion(q).add(P[m]!); rig.put(out, n, q, r); void i; void j }
    hung(0, 0, qp, 2); for (const n of [17, 18, 19]) hung(0, n, qp, 3); if (this.g.build?.light && this.hang > 0.01) this.brush(out, qp, V().copy(R[17]!).sub(this.rest[3]!).applyQuaternion(qp).add(P[3]!)); for (const n of [3, 4]) hung(0, n, qc, 7)
    q.slerpQuaternions(qp, qc, 0.5); const lp = a.set(1, 0, 0).applyQuaternion(q).clone(); d.addVectors(P[2]!, P[7]!).multiplyScalar(0.5); rig.lay(out, 1, P[2]!, d, lp); rig.lay(out, 2, d, P[7]!, lp); r.copy(R[20]!).sub(R[2]!).applyQuaternion(q).add(d); rig.put(out, 20, q, r)
    // Neck: two bones between each pair of points, with a soft bow.
    const lc = a.set(1, 0, 0).applyQuaternion(qc).clone(), lh = b.set(1, 0, 0).applyQuaternion(qh).clone(), j: THREE.Vector3[] = [P[9]!, V().lerpVectors(P[9]!, P[10]!, 0.52), P[10]!, V().lerpVectors(P[10]!, P[11]!, 0.5), P[11]!], bow = c.subVectors(P[10]!, d.addVectors(P[9]!, P[11]!).multiplyScalar(0.5)); j[1]!.addScaledVector(bow, 0.22); j[3]!.addScaledVector(bow, 0.22)
    for (let i = 0; i < 4; i++) rig.lay(out, 5 + i, j[i]!, j[i + 1]!, lc.clone().lerp(lh, (i + 0.5) / 4)); { const n = 42; q.set(B[n]!, B[n + 1]!, B[n + 2]!, B[n + 3]!); r.copy(R[21]!).sub(R[6]!).applyQuaternion(q).add(j[1]!); rig.put(out, 21, q, r) }
    const head = (n: number, x: number, y: number, z: number) => { r.copy(R[n]!).sub(this.rest[11]!).applyQuaternion(qh).add(P[11]!); rig.put(out, n, q.copy(qh).multiply(ql.setFromEuler(E.set(x, y, z))), r) }, rest = smooth((this.t - 0.6) / 1.4)
    head(9, 0, 0, 0); head(10, 0.014 * rest, 0, 0); head(11, -0.5 * rest, 0.8 * rest, 0); head(12, -0.5 * rest, -0.8 * rest, 0); head(13, 0, 0, 0); head(14, 0, 0, 0); head(15, 0, 0, -1.15 * this.lids); head(16, 0, 0, 1.15 * this.lids)
    for (let l = 0; l < 4; l++) {
      const hind = l < 2, F = hind ? HL + l * 4 : FL + (l - 2) * 5, root = hind ? l : l + 2, n = LEG[l]!, body = a.set(1, 0, 0).applyQuaternion(hind ? qp : qc).clone(), chain = hind ? [P[root]!, P[F]!, P[F + 1]!, P[F + 2]!, P[F + 3]!] : [P[root]!, P[F]!, P[F + 1]!, P[F + 2]!, P[F + 3]!, P[F + 4]!]
      // Bones keep their length, whatever the points still have to settle.
      for (let i = 1, id = root; i < chain.length; i++) { const to = F + i - 1, h = chain[i - 1]!, e = c.subVectors(chain[i]!, i > 1 ? this.j3 : h); this.j3.copy(chain[i]!); chain[i]!.copy(h).addScaledVector(e, this.rest[to]!.distanceTo(this.rest[id]!) / Math.max(e.length(), 1e-6)); id = to }
      // Normal of the plane in which the leg bends.
      const A = chain[hind ? 0 : 1]!, K = chain[hind ? 1 : 2]!, C = chain[hind ? 2 : 3]!, nn = b.subVectors(K, A).cross(d.subVectors(C, K)); if (nn.length() > 0.004) { nn.normalize(); if (nn.dot(body) < 0) nn.negate(); body.lerp(nn, 0.6).normalize() }
      for (let i = 0; i < chain.length - 1; i++) { const last = i === chain.length - 2; if (!last) rig.lay(out, n + i, chain[i]!, chain[i + 1]!, body) }
      // The last piece of the chain is the toe: hoof joint and hoof hang between fetlock and toe.
      const f = chain[chain.length - 2]!, toe = chain[chain.length - 1]!, m = n + (hind ? 4 : 5), J = this.j0, rd = this.j1.copy(R[m]!).add(c.set(0, -0.04, 0.05)).sub(R[m - 1]!), dir = this.j2.subVectors(toe, f); basis(q, dir, body); basis(ql, rd, r.set(1, 0, 0)); q.multiply(ql.invert()); J.copy(R[m]!).sub(R[m - 1]!).applyQuaternion(q).add(f); rig.put(out, m, q, J); rig.lay(out, m - 1, f, J, body)
    }
    // No jump at the first moment: what differs from the last pose of the living animal fades away.
    if (this.first) { this.first = false; for (let i = 0; i < R.length; i++) { const n = i * 7, O = this.from.bones; q.set(B[n]!, B[n + 1]!, B[n + 2]!, B[n + 3]!).invert(); this.fix[i]!.copy(q).multiply(ql.set(O[n]!, O[n + 1]!, O[n + 2]!, O[n + 3]!)); this.fixAt[i]!.set(O[n + 4]! - B[n + 4]!, O[n + 5]! - B[n + 5]!, O[n + 6]! - B[n + 6]!) } }
    const w = 1 - smooth(this.t / 0.6); if (w > 0) for (let i = 0; i < R.length; i++) { const n = i * 7; q.set(B[n]!, B[n + 1]!, B[n + 2]!, B[n + 3]!).multiply(ql.slerpQuaternions(one, this.fix[i]!, w)); r.set(B[n + 4]!, B[n + 5]!, B[n + 6]!).addScaledVector(this.fixAt[i]!, w)
      // Legs, neck and head hang together while the two poses mix.
      const m = rig.rest[i]!.parent * 7; if (i > 5 && i !== 20 && !LEG.includes(i)) { r.copy(R[i]!).sub(R[m / 7]!).applyQuaternion(ql.set(B[m]!, B[m + 1]!, B[m + 2]!, B[m + 3]!)); r.x += B[m + 4]!; r.y += B[m + 5]!; r.z += B[m + 6]! } rig.put(out, i, q, r) }
    for (let l = 0; l < 4; l++) this.above(l, ground, y0, at, s, k, out)
  }
  /** A toe that would sink into the ground: the leg folds a little more, joint by joint. */
  private above(l: number, ground: (x: number, z: number) => number, y0: number, at: Stand, s: number, k: number, out: Pose) {
    const B = out.bones, first = LEG[l]! + (l < 2 ? 0 : 1), last = LEG[l]! + (l < 2 ? 4 : 5), m = last * 7, { rig } = this
    for (let z = 0; z < 6; z++) {
      a.fromArray(TOE).applyQuaternion(q.set(B[m]!, B[m + 1]!, B[m + 2]!, B[m + 3]!)); a.x += B[m + 4]!; a.y += B[m + 5]!; a.z += B[m + 6]!
      const e = ground(at.x + a.x * k + a.z * s, at.z - a.x * s + a.z * k) - y0 - a.y; if (e < 0.002) return; b.copy(a); b.y += e
      for (let i = last - 1; i >= first; i--) {
        const n = i * 7; c.set(B[n + 4]!, B[n + 5]!, B[n + 6]!); d.subVectors(a, c).normalize(); r.subVectors(b, c).normalize(); qh.setFromUnitVectors(d, r); a.sub(c).applyQuaternion(qh).add(c)
        for (let j = i; j <= last; j++) { const u = j * 7; ql.set(B[u]!, B[u + 1]!, B[u + 2]!, B[u + 3]!).premultiply(qh); r.set(B[u + 4]!, B[u + 5]!, B[u + 6]!).sub(c).applyQuaternion(qh).add(c); rig.put(out, j, ql, r) }
      }
    }
  }
  private readonly v = Array.from({ length: COUNT }, V); private readonly j0 = V(); private readonly j1 = V(); private readonly j2 = V(); private readonly j3 = V()
}
/** Numbers of what holds it: place, turn, firmness, two grips, two hands, the rods of his body from 16 on. */
const NOW = 16 + RODS * 8
/** Points of the trunk that tell its middle; those that lie on his shoulders, how firmly each, and how far its ends sag. */
/** How hard it is turned onto its side, radians a second squared for one of the sine. */
const GUIDE = 120
const TRUNK = [0, 1, 2, 4, 5, 6, 7, 8], SEAT: readonly (readonly [number, number, number])[] = [[7, 0.2, 0.06], [8, 0.3, 0], [2, 0.2, 0.06], [6, 0.12, 0.07], [4, 0.08, 0.15], [5, 0.08, 0.15], [0, 0.08, 0.18], [1, 0.08, 0.18], [3, 0.04, 0.29], [9, 0.02, 0.28]]
/** Middles between two points that also must not go through him, and how thick it is there. */
const BETWEEN: readonly (readonly [number, number, number])[] = [[10, 11, 0.075], [11, 12, 0.06], [9, 10, 0.11], ...[HL, HR].flatMap((h, i) => [[i, h, 0.09], [h, h + 1, 0.05], [h + 1, h + 2, 0.03]] as const), ...[FL, FR].flatMap((f) => [[f, f + 1, 0.065], [f + 1, f + 2, 0.042], [f + 2, f + 3, 0.028]] as const), [HORN, HORN + 1, 0.02], [HORN + 2, HORN + 3, 0.02], [13, HORN, 0.02], [14, HORN + 2, 0.02]]
/** Hips and hind legs. */
const REAR = [0, 1, 2, 3, ...Array.from({ length: 8 }, (_, i) => HL + i)]
/** What the neck carries of each point of the head: the nose hangs. */
const HELD: readonly (readonly [number, number])[] = [[10, 1], [11, 1], [12, 0.15], [13, 0.85], [14, 0.85]]
const E = new THREE.Euler(), bx = V(), by = V(), bz = V(), basis = (o: THREE.Quaternion, dir: THREE.Vector3, left: THREE.Vector3) => { bz.copy(dir).normalize(); by.crossVectors(bz, left).normalize(); bx.crossVectors(by, bz); return o.setFromRotationMatrix(M.makeBasis(bx, by, bz)) }
/** Pairs left and right that turn together, and how far they may differ. */
const TWIST: readonly (readonly [number, number, number, number, number])[] = [[0, 1, 4, 5, 0.09], [13, 14, 4, 5, 0.6]]
/** Joint in the middle of three points, the way it bends (1 front, -1 back) and how much is always left. */
const HINGES: readonly (readonly [number, number, number, number, number])[] = [HL, HR].flatMap((h, i) => [[i, h, h + 1, 1, 0.05], [h, h + 1, h + 2, -1, 0.05]] as const).concat([FL, FR].flatMap((f) => [[f, f + 1, f + 2, -1, 0.03], [f + 1, f + 2, f + 3, 1, 0.0]] as const) as never)
