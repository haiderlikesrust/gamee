import * as THREE from 'three'
import { clamp, smooth } from '../engine/math'
import type { Frame } from './body'
import { luck } from './luck'

// A body that loses its strength. Seventeen points with fixed distances between
// them fall under gravity, joints only bend the way joints bend, and the legs
// give way one after the other. The bones are read back from the points. No two
// falls are alike: the bullet pushes where it hit, and strength, turn, arms and
// the grip on the gun are drawn anew every time.

const HL = 0, HR = 1, W = 2, SL = 3, SR = 4, N = 5, H = 6, EL = 7, ER = 8, WL = 9, WR = 10, KL = 11, KR = 12, AL = 13, AR = 14, TL = 15, TR = 16, COUNT = 17
/** Thickness of the body around each point and how heavy it is. */
const THICK = [0.115, 0.115, 0.12, 0.085, 0.085, 0.085, 0.115, 0.052, 0.052, 0.045, 0.045, 0.068, 0.068, 0.062, 0.062, 0.035, 0.035], HEAVY = [9, 9, 14, 8, 8, 6, 5, 2, 2, 1.6, 1.6, 4.5, 4.5, 1.8, 1.8, 0.7, 0.7]
/** How much of the height of the pack under him each point gets. */
const PROPPED = [0.15, 0.15, 0.85, 1, 1, 0.95, 0.4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion()
const A = V(), B = V(), X = V(), Y = V(), Z = V(), M = new THREE.Matrix4(), qp = Q(), qc = Q(), qs = Q(), qn = Q(), qh = Q(), qa = Q(), qb = Q(), qk = Q(), inv = Q()

/** What knocked the body over, in its own space: where it hit, which way it pushes and how hard. 1 is a rifle bullet, 3 a blast. */
export interface Blow { readonly at: THREE.Vector3; readonly dir: THREE.Vector3; power: number }
/** Something upright close to the body: a point on it, its normal and its top. */
interface Wall { x: number; z: number; nx: number; nz: number; top: number }
const GRIP = 0.085

export class Fall {
  /** Set until the first step has read the pose it starts from. */
  wait = true
  /** True once it lies still. */
  still = false
  private readonly p = new Float32Array(COUNT * 3); private readonly q = new Float32Array(COUNT * 3)
  private readonly links: number[] = []; private readonly limits: number[] = []
  /** From here on the limits are folds that open a little once the muscles have let go. */
  private readonly slack: number
  private t = 0; private calm = 0; private weak = 0
  /** Walls and cover it can meet. RealBody fills it in. */
  readonly walls: Wall[] = []
  /** Seconds until each leg gives way, how long the back holds, how long a hand goes to the wound, when the gun is let go. */
  private readonly legs = [0, 0]; private back = 0; private clutch = 0; private hand = 0; private hold = 0; private readonly wound = V()
  private tipX = 0; private tipZ = 0
  get age() { return this.t }
  /** The right hand still has the gun. */
  get holding() { return this.gun !== null && this.t < this.hold }
  /** How far butt and muzzle reach from the middle of the gun. */
  private readonly reach = [0.2, 0.55]
  private gun: THREE.Object3D | null = null; private readonly g = new Float32Array(12); private gunRoll = 0; private readonly side = new THREE.Vector3()
  private readonly trunk = new THREE.Vector3()

  /** bulk: how far a pack sticks out behind and pouches in front, metres. */
  constructor(private f: Frame, private b: Record<string, THREE.Bone>, private bulk: readonly [number, number] = [0, 0]) {
    const R = f.rest, at: THREE.Vector3[] = [], hips = V(), chest = R.spine!.at.clone().add(R.chest!.at), arm = (s: string) => chest.clone().add(R[`arm${s}`]!.at), neck = chest.clone().add(R.neck!.at)
    at[HL] = R.legL!.at.clone(); at[HR] = R.legR!.at.clone(); at[W] = chest; at[SL] = arm('L'); at[SR] = arm('R'); at[N] = neck; at[H] = neck.clone().add(R.head!.at).add(V().set(0, 0.11, 0.01)); void hips
    const link = (a: number, c: number, l = at[a]!.distanceTo(at[c]!)) => this.links.push(a, c, l), limit = (a: number, c: number, lo: number, hi: number) => this.limits.push(a, c, lo, hi)
    for (const [a, c] of [[HL, HR], [HL, W], [HR, W], [SL, SR], [W, SL], [W, SR], [W, N], [N, SL], [N, SR], [N, H]] as const) link(a, c)
    link(SL, EL, f.up); link(SR, ER, f.up); link(EL, WL, f.lo); link(ER, WR, f.lo); link(HL, KL, f.thigh); link(HR, KR, f.thigh); link(KL, AL, f.calf); link(KR, AR, f.calf); link(AL, TL, 0.15); link(AR, TR, 0.15)
    const near = (a: number, c: number, lo: number, hi: number) => { const l = at[a]!.distanceTo(at[c]!); limit(a, c, l * lo, l * hi) }
    // The back bends and twists a little. The head never touches the back.
    near(HL, SL, 0.8, 1.05); near(HR, SR, 0.8, 1.05); near(HL, SR, 0.84, 1.06); near(HR, SL, 0.84, 1.06); near(H, SL, 0.62, 1.3); near(H, SR, 0.62, 1.3); near(H, W, 0.76, 1.02)
    const leg = f.thigh + f.calf, reach = f.up + f.lo
    limit(KL, TL, f.calf * 0.95, f.calf * 1.3); limit(KR, TR, f.calf * 0.95, f.calf * 1.3); limit(KL, KR, 0.13, 0.95); limit(AL, AR, 0.1, 1.2)
    this.slack = this.limits.length
    limit(HL, AL, leg * 0.42, leg * 0.995); limit(HR, AR, leg * 0.42, leg * 0.995); limit(SL, WL, reach * 0.4, reach * 0.99); limit(SR, WR, reach * 0.4, reach * 0.99)
    // Knees come up to the chest but not through it, elbows stay outside the ribs.
    limit(KL, W, 0.3, 1.2); limit(KR, W, 0.3, 1.2); limit(EL, W, 0.24, 1); limit(ER, W, 0.24, 1); limit(WL, W, 0.17, 1.4); limit(WR, W, 0.17, 1.4); limit(EL, HL, 0.17, 1.4); limit(ER, HR, 0.17, 1.4); limit(WL, HL, 0.15, 1.4); limit(WR, HR, 0.15, 1.4); limit(EL, SR, 0.3, 1); limit(ER, SL, 0.3, 1); limit(WL, H, 0.17, 1.4); limit(WR, H, 0.17, 1.4)
  }

  private read(p: Float32Array) {
    const b = this.b, put = (i: number, v: THREE.Vector3) => { p[i * 3] = v.x; p[i * 3 + 1] = v.y; p[i * 3 + 2] = v.z }
    A.copy(b.hips!.position); qp.copy(b.hips!.quaternion)
    for (const [S, h, k, a, t] of [['L', HL, KL, AL, TL], ['R', HR, KR, AR, TR]] as const) {
      B.copy(b[`leg${S}`]!.position).applyQuaternion(qp).add(A); put(h, B); qa.multiplyQuaternions(qp, b[`leg${S}`]!.quaternion); B.add(X.set(0, -this.f.thigh, 0).applyQuaternion(qa)); put(k, B)
      qa.multiply(b[`shin${S}`]!.quaternion); B.add(X.set(0, -this.f.calf, 0).applyQuaternion(qa)); put(a, B); qa.multiply(b[`foot${S}`]!.quaternion); B.add(X.set(0, -0.066, 0.135).applyQuaternion(qa)); put(t, B)
    }
    A.add(X.copy(b.spine!.position).applyQuaternion(qp)); qs.multiplyQuaternions(qp, b.spine!.quaternion); A.add(X.copy(b.chest!.position).applyQuaternion(qs)); put(W, A); qc.multiplyQuaternions(qs, b.chest!.quaternion)
    for (const [S, s, e, w] of [['L', SL, EL, WL], ['R', SR, ER, WR]] as const) {
      B.copy(b[`arm${S}`]!.position).applyQuaternion(qc).add(A); put(s, B); qa.multiplyQuaternions(qc, b[`arm${S}`]!.quaternion); B.add(X.set(0, -this.f.up, 0).applyQuaternion(qa)); put(e, B)
      qa.multiply(b[`fore${S}`]!.quaternion); B.add(X.set(0, -this.f.lo, 0).applyQuaternion(qa)); put(w, B)
    }
    B.copy(b.neck!.position).applyQuaternion(qc).add(A); put(N, B); qn.multiplyQuaternions(qc, b.neck!.quaternion); B.add(X.copy(b.head!.position).applyQuaternion(qn)); qn.multiply(b.head!.quaternion); B.add(X.set(0, 0.11, 0.01).applyQuaternion(qn)); put(H, B)
  }

  /** Starts from the pose the bones are in, moving with the body's speed. */
  begin(vx: number, vy: number, vz: number, gun: THREE.Object3D | null, blow: Blow | null = null, reach: readonly [number, number] = [0.2, 0.55]) {
    const r = luck, p = this.p, q = this.q
    this.wait = false; this.read(p); this.t = 0; this.still = false; this.weak = r() < 0.5 ? 0 : 1; this.walls.length = 0; this.lift = this.prop = 0; this.reach[0] = reach[0]; this.reach[1] = reach[1]
    this.push(vx, vy, vz, 1)
    const power = blow?.power ?? 0.8, high = blow ? blow.at.y : 1.2, head = blow !== null && high > p[N * 3 + 1]! + 0.04, leg = blow !== null && high < p[HL * 3 + 1]! - 0.08, thrown = (this.thrown = power > 2.2)
    // Hit in the head he drops where he stands. Hit in the leg he goes down on that side. Otherwise it takes a moment, now and then a step.
    if (leg) this.weak = blow!.at.x < 0 ? 1 : 0
    const first = head || thrown ? 0 : r() * 0.1, slow = head || thrown ? r() * 0.05 : leg ? 0.35 + r() * 0.3 : r() < 0.4 ? 0.3 + r() * 0.45 : 0.05 + r() * 0.16
    this.legs[this.weak] = first; this.legs[1 - this.weak] = first + slow
    this.back = head || thrown ? 0 : r() < 0.35 ? 0.25 + r() * 0.3 : r() * 0.15
    this.clutch = head || thrown || leg || r() < 0.4 ? 0 : 0.35 + r() * 0.5; this.hand = r() < 0.75 ? 0 : 1; this.wound.set(blow?.at.x ?? 0, 0, 0.13)
    this.hold = r() < 0.3 || this.clutch ? r() < 0.4 ? 1e9 : 0.35 + r() * 0.5 : r() * 0.22
    // Some end flat, some with a shoulder up, some on their side.
    const rest = r(); this.lean = rest < 0.36 ? 0 : rest < 0.62 ? 0.08 + r() * 0.14 : 0.27 + r() * 0.07; this.up = r() < 0.5 ? SL : SR
    let turn = (r() + r() - 1) * (thrown ? 5 : 3.4)
    if (blow) {
      const { at, dir } = blow
      turn += (at.z * dir.x - at.x * dir.z) * 13 * Math.min(power, 2)
      for (let i = 0; i < COUNT; i++) {
        const o = i * 3, d2 = (p[o]! - at.x) ** 2 + (p[o + 1]! - at.y) ** 2 + (p[o + 2]! - at.z) ** 2, v = thrown ? power * (0.9 + r() * 0.35) : power * (0.16 + 2.3 * Math.exp(-d2 / 0.07))
        q[o]! -= dir.x * v / 60; q[o + 1]! -= dir.y * v / 60; q[o + 2]! -= dir.z * v / 60
      }
    }
    // Where the trunk tips: mostly the way it was pushed, sometimes to a side, now and then forward over the knees.
    const way = r(), a0 = blow ? Math.atan2(blow.dir.x, blow.dir.z) : Math.PI, a = a0 + (way < 0.55 ? (r() - 0.5) * 1.1 : way < 0.85 ? (r() < 0.5 ? 1 : -1) * (1 + r() * 0.9) : Math.PI + (r() - 0.5)), tip = (0.7 + r() * 1.5) * (thrown ? 0.3 : 1)
    this.tipX = Math.sin(a) * tip; this.tipZ = Math.cos(a) * tip
    for (const [i, k] of [[W, 0.6], [SL, 1], [SR, 1], [N, 1.1], [H, 1.25]] as const) { q[i * 3]! -= this.tipX * k / 60; q[i * 3 + 2]! -= this.tipZ * k / 60 }
    const cx = (p[HL * 3]! + p[HR * 3]!) / 2, cz = (p[HL * 3 + 2]! + p[HR * 3 + 2]!) / 2
    for (let i = 0; i < AL; i++) { const o = i * 3; q[o]! -= turn * (p[o + 2]! - cz) / 60; q[o + 2]! += turn * (p[o]! - cx) / 60 }
    // The arms fly wherever they like.
    for (const [e, w, sd] of [[EL, WL, 1], [ER, WR, -1]] as const) { const out = 0.3 + r() * (thrown ? 3 : 2), up = (r() - 0.35) * 2.4, on = (r() - 0.5) * 2.6; for (const [i, k] of [[e, 0.6], [w, 1.2]] as const) { q[i * 3]! -= sd * out * k / 60; q[i * 3 + 1]! -= up * k / 60; q[i * 3 + 2]! -= on * k / 60 } }
    // One shoulder drops first, so nobody falls like a board.
    const s = this.weak ? -1 : 1, spin = (luck() * 0.5 + 0.35) * s / 60
    this.q[(this.weak ? SR : SL) * 3 + 2]! -= spin; this.q[(this.weak ? SL : SR) * 3 + 2]! += spin * 0.6; this.q[H * 3]! -= spin * 0.4
    this.gun = gun
    if (gun) {
      for (let i = 0; i < 2; i++) { A.set(0, 0, i ? 0.42 : -0.12).applyQuaternion(gun.quaternion).add(gun.position); this.g.set([A.x, A.y, A.z], i * 3); this.g.set([A.x - (vx + s * 0.35) / 60, A.y - (vy + 0.35 * i) / 60, A.z - (vz + 0.5) / 60], 6 + i * 3) }
      this.side.set(1, 0, 0).applyQuaternion(gun.quaternion); this.gunRoll = 0
    }
  }

  private push(vx: number, vy: number, vz: number, dt60: number) {

    for (let i = 0; i < COUNT; i++) { const low = i >= AL ? 0.35 : i === KL || i === KR ? 0.75 : 1, k = dt60 / 60; this.q[i * 3] = this.p[i * 3]! - vx * k * low; this.q[i * 3 + 1] = this.p[i * 3 + 1]! - vy * k; this.q[i * 3 + 2] = this.p[i * 3 + 2]! - vz * k * low }
  }
  /** A shove, in the body's own space, metres per second. */
  shove(x: number, y: number, z: number) { const q = this.q, k = 1 / 60; for (const i of [SL, SR, N, H, W]) { q[i * 3]! -= x * k; q[i * 3 + 1]! -= y * k; q[i * 3 + 2]! -= z * k } for (const i of [HL, HR]) { q[i * 3]! -= x * k * 0.45; q[i * 3 + 2]! -= z * k * 0.45 } this.still = false; this.calm = 0 }
  /** Moves the whole simulation, because the object it hangs on has moved the other way. */
  shift(x: number, y: number, z: number) { for (const a of [this.p, this.q]) for (let i = 0; i < COUNT; i++) { a[i * 3]! += x; a[i * 3 + 1]! += y; a[i * 3 + 2]! += z } for (let i = 0; i < 4; i++) { this.g[i * 3]! += x; this.g[i * 3 + 1]! += y; this.g[i * 3 + 2]! += z } for (const w of this.walls) { w.x += x; w.z += z; w.top += y } }

  step(dt: number, ground: ((x: number, z: number) => number) | null) {
    if (!this.still) { const n = clamp(Math.round(dt * 120), 1, 10); for (let i = 0; i < n; i++) this.once(dt / n, ground) }
    this.write()
  }
  private once(dt: number, ground: ((x: number, z: number) => number) | null) {
    const { p, q } = this, k = (dt * 60), age = (this.t += dt)
    let speed = 0
    for (let i = 0; i < COUNT; i++) {
      const o = i * 3, drag = age > 1.1 ? 0.97 : 0.993
      // The past is stored as if every step took a sixtieth of a second.
      const x = (p[o]! - q[o]!) * drag, y = (p[o + 1]! - q[o + 1]!) * drag, z = (p[o + 2]! - q[o + 2]!) * drag, l = Math.hypot(x, y, z), cap = l > 0.13 ? 0.13 / l : 1
      this.d[o] = x * cap; this.d[o + 1] = y * cap - 9.81 * dt / 60; this.d[o + 2] = z * cap
      p[o]! += this.d[o]! * k; p[o + 1]! += this.d[o + 1]! * k; p[o + 2]! += this.d[o + 2]! * k
      q[o] = p[o]!; q[o + 1] = p[o + 1]!; q[o + 2] = p[o + 2]!
      speed = Math.max(speed, l)
    }
    // Nobody stays sitting up. Once the back is gone the trunk goes on to the side it was tipping to.
    if (age > this.back && age < this.back + 0.9) for (const i of [N, H, SL, SR]) { p[i * 3]! += this.tipX * 0.0011 * k * k; p[i * 3 + 2]! += this.tipZ * 0.0011 * k * k }
    this.old.set(q)
    // What is under him pushes him up no faster than he can roll onto it.
    this.frames(); Z.set(0, 0, 1).applyQuaternion(qc); const flat = Math.min(1, Math.abs(Z.y) * 1.7), pack = flat * this.bulk[Z.y > 0 ? 0 : 1], up = dt * (age < 0.8 ? 1.6 : 0.35), low = clamp(1.5 - p[W * 3 + 1]! * 1.4), side = low * this.lean
    this.lift += clamp(pack - this.lift, -dt, up); this.prop += clamp(side - this.prop, -dt, up)
    for (let i = 0; i < COUNT; i++) this.floors[i] = this.level(i, ground)
    // Strength leaves the legs one after the other, and at once when the hips are no longer above the feet.
    if (Math.hypot(p[HL * 3]! + p[HR * 3]! - p[AL * 3]! - p[AR * 3]!, p[HL * 3 + 2]! + p[HR * 3 + 2]! - p[AL * 3 + 2]! - p[AR * 3 + 2]!) > 0.5) for (let i = 0; i < 2; i++) this.legs[i] = Math.min(this.legs[i]!, age - 0.08)
    const tone = (leg: number) => 0.32 * clamp(1 - (age - this.legs[leg]!) / 0.2), back = 0.05 * clamp((this.back - age) / 0.15), clutch = 0.07 * clamp(age / 0.12) * clamp((this.clutch - age) / 0.15)
    if (clutch > 0) { this.at(W, B); X.set(this.wound.x, 0.1, 0.17).applyQuaternion(qc).add(B) }
    const open = 1 + 0.36 * smooth((age - 0.45) / 1), hurt = (this.hand ? WR : WL) * 3, tx = X.x, ty = X.y, tz = X.z
    for (let round = 0; round < 9; round++) {
      for (let leg = 0; leg < 2; leg++) { const s = tone(leg); if (s > 0) this.keep(leg ? HR : HL, leg ? AR : AL, (this.f.thigh + this.f.calf) * 0.985, s * 0.3) }
      const L = this.links, M2 = this.limits
      for (let i = 0; i < M2.length; i += 4) { const a = M2[i]!, b = M2[i + 1]!, d = this.dist(a, b), lo = i < this.slack ? M2[i + 2]! : M2[i + 2]! * open; if (d < lo) this.keep(a, b, lo, 0.6); else if (d > M2[i + 3]!) this.keep(a, b, M2[i + 3]!, 0.7) }
      this.hinges()
      // For a moment the back keeps the chest above the hips, and a hand goes to where it hurts.
      if (back > 0) { const x = (p[HL * 3]! + p[HR * 3]!) / 2, z = (p[HL * 3 + 2]! + p[HR * 3 + 2]!) / 2; for (const i of [W, SL, SR, N, H]) { p[i * 3]! += (x - p[i * 3]!) * back; p[i * 3 + 2]! += (z - p[i * 3 + 2]!) * back } }
      if (clutch > 0) { p[hurt]! += (tx - p[hurt]!) * clutch; p[hurt + 1]! += (ty - p[hurt + 1]!) * clutch; p[hurt + 2]! += (tz - p[hurt + 2]!) * clutch }
      for (let i = 0; i < L.length; i += 3) this.keep(L[i]!, L[i + 1]!, L[i + 2]!, 1)
      for (let i = 0; i < COUNT; i++) { const o = i * 3, floor = this.floors[i]!; if (p[o + 1]! < floor) p[o + 1] = Math.min(floor, p[o + 1]! + 0.02) }
      for (const w of this.walls) for (let i = 0; i < COUNT; i++) { const o = i * 3, x = p[o]! - w.x, z = p[o + 2]! - w.z, d = x * w.nx + z * w.nz; if (d < THICK[i]! && d > -0.4 && Math.abs(z * w.nx - x * w.nz) < 1 && p[o + 1]! < w.top) { p[o]! += w.nx * (THICK[i]! - d); p[o + 2]! += w.nz * (THICK[i]! - d) } }
    }
    // Speed is whatever is left after the joints and the floor had their say. Nothing in a dead body can lift it, only a blast can.
    const free = this.thrown && age < 0.55
    for (let i = 0; i < COUNT; i++) {
      const o = i * 3, floor = this.floors[i]! + 0.004, on = p[o + 1]! < floor, rub = on ? Math.pow(i >= AL ? 0.5 : 0.62, k) : 1
      const x = this.d[o]! + (p[o]! - this.old[o]!) / k, y = Math.min(this.d[o + 1]! + (p[o + 1]! - this.old[o + 1]!) / k, free ? 1 : i <= H ? 0.004 : i >= KL ? 0.012 : 0.022), z = this.d[o + 2]! + (p[o + 2]! - this.old[o + 2]!) / k
      q[o] = p[o]! - x * rub; q[o + 1] = p[o + 1]! - (on ? Math.min(0, y) * 0.5 : y); q[o + 2] = p[o + 2]! - z * rub
    }
    this.calm = speed < 0.0022 ? this.calm + dt : Math.max(0, this.calm - dt * 0.5); if ((this.calm > 0.35 && age > 1.5) || age > 3.6) this.still = true
    if (this.gun) this.drop(dt, k, ground)
  }
  /** How far pack or pouches hold the chest off the ground now, and how much more the shoulder that is propped up. */
  private lift = 0; private prop = 0; private lean = 0; private up = SL; private thrown = false
  /** Lowest place for a point. On his back a man lies on his pack. */
  private level(i: number, ground: ((x: number, z: number) => number) | null) {
    const x = this.p[i * 3]!, z = this.p[i * 3 + 2]!
    let y = ground ? ground(x, z) : 0
    for (const w of this.walls) if (w.top < 1.4 && this.p[i * 3 + 1]! >= w.top - 0.05 && (x - w.x) * w.nx + (z - w.z) * w.nz < 0 && Math.abs((z - w.z) * w.nx - (x - w.x) * w.nz) < 1) y = Math.max(y, w.top)
    return y + THICK[i]! + this.lift * PROPPED[i]! + (i === this.up ? this.prop : i === W || i === N || i === H ? this.prop * 0.42 : i === this.up - SL ? this.prop * 0.55 : 0)
  }
  private readonly floors = new Float32Array(COUNT)
  private readonly d = new Float32Array(COUNT * 3); private readonly old = new Float32Array(COUNT * 3)
  private dist(a: number, b: number) { const p = this.p; return Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!) }
  private keep(a: number, b: number, l: number, s: number) {
    const p = this.p, i = a * 3, j = b * 3, x = p[j]! - p[i]!, y = p[j + 1]! - p[i + 1]!, z = p[j + 2]! - p[i + 2]!, d = Math.hypot(x, y, z) || 1e-5, wa = 1 / HEAVY[a]!, wb = 1 / HEAVY[b]!, e = ((d - l) / d) * s / (wa + wb)
    p[i]! += x * e * wa; p[i + 1]! += y * e * wa; p[i + 2]! += z * e * wa; p[j]! -= x * e * wb; p[j + 1]! -= y * e * wb; p[j + 2]! -= z * e * wb
  }
  private nudge(i: number, v: THREE.Vector3, by: number) { const p = this.p; p[i * 3]! += v.x * by; p[i * 3 + 1]! += v.y * by; p[i * 3 + 2]! += v.z * by }
  private at(i: number, out: THREE.Vector3) { return out.set(this.p[i * 3]!, this.p[i * 3 + 1]!, this.p[i * 3 + 2]!) }
  private basis(l: number, r: number, low: THREE.Vector3, high: THREE.Vector3, out: THREE.Quaternion) { this.at(l, X).sub(this.at(r, B)); Y.subVectors(high, low).normalize(); X.addScaledVector(Y, -X.dot(Y)).normalize(); Z.crossVectors(X, Y); return out.setFromRotationMatrix(M.makeBasis(X, Y, Z)) }
  /** Knees bend forward and elbows back. A joint that went the other way is pressed through. */
  private hinges() {
    const p = this.p
    this.frames()
    // The waist turns about fifty degrees against the shoulders, no more.
    X.set(1, 0, 0).applyQuaternion(qp); Y.set(1, 0, 0).applyQuaternion(qc); const wring = 0.64 - X.dot(Y)
    if (wring > 0) for (const [i, v, e] of [[SL, X, 0.02], [SR, X, -0.02], [HL, Y, 0.02], [HR, Y, -0.02]] as const) { p[i * 3]! += v.x * e * wring; p[i * 3 + 1]! += v.y * e * wring; p[i * 3 + 2]! += v.z * e * wring }
    // Nobody folds in half backwards: the back gives thirty degrees, a hip twenty. The rest goes into the knees, so he sinks instead of making a bridge.
    X.set(0, 0, 1).applyQuaternion(qp); this.at(N, A).sub(this.at(W, B)).normalize(); const arch = -A.dot(X) - 0.5
    if (arch > 0) { const e = Math.min(0.04, arch * 0.09); for (const [i, k] of [[N, 1], [SL, 0.8], [SR, 0.8], [H, 1.2], [HL, 0.4], [HR, 0.4], [W, -0.9]] as const) this.nudge(i, X, e * k) }
    for (const [h, k] of [[HL, KL], [HR, KR]] as const) { this.at(k, A).sub(this.at(h, B)).normalize(); const over = -A.dot(X) - 0.34; if (over > 0) { const e = Math.min(0.04, over * 0.1); this.nudge(k, X, e); this.nudge(h, X, -e * 0.5); this.nudge(W, X, e * 0.35) } }
    for (const [h, k, a, trunk, sign] of HINGES) {
      this.at(h, A); this.at(a, B); X.subVectors(B, A); const l = X.length() || 1; X.divideScalar(l)
      // Forward of the trunk, square to the limb. A leg that points forward bends its knee up.
      if (sign > 0) Z.set(0, 0, 1).applyQuaternion(trunk ? qc : qp).addScaledVector(Y.set(0, 1, 0).applyQuaternion(trunk ? qc : qp), 0.9 * clamp(X.dot(Z))); else Z.set(h === SL ? 0.5 : -0.5, -0.25, -1).applyQuaternion(qc)
      Z.addScaledVector(X, -Z.dot(X)); const zl = Z.length(); if (zl < 0.1) continue; Z.divideScalar(zl)
      this.at(k, Y).sub(A); Y.addScaledVector(X, -Y.dot(X)); const out = Y.dot(Z), want = sign > 0 ? 0.012 : 0.006
      if (out < want) { const e = (want - out) * (sign > 0 ? 0.55 : 0.4), o = k * 3; p[o]! += Z.x * e; p[o + 1]! += Z.y * e; p[o + 2]! += Z.z * e; const u = h * 3, v = a * 3; p[u]! -= Z.x * e * 0.2; p[u + 1]! -= Z.y * e * 0.2; p[u + 2]! -= Z.z * e * 0.2; p[v]! -= Z.x * e * 0.4; p[v + 1]! -= Z.y * e * 0.4; p[v + 2]! -= Z.z * e * 0.4 }
    }
  }
  /** How pelvis and chest are turned. */
  private frames() {
    this.at(HL, A).add(this.at(HR, B)).multiplyScalar(0.5); this.at(W, this.trunk); this.basis(HL, HR, A, this.trunk, qp)
    this.at(N, A); this.basis(SL, SR, this.trunk, A, qc)
  }

  private limb(S: 'L' | 'R', upper: 'arm' | 'leg', a: number, k: number, e: number, parent: THREE.Quaternion) {
    const arm = upper === 'arm', lower = arm ? 'fore' : 'shin', b = this.b
    this.at(a, A); this.at(k, B); Y.subVectors(A, B).normalize(); this.at(e, X); X.sub(A)
    // The plane the limb bends in gives its twist. A straight limb takes it from the trunk.
    X.addScaledVector(Y, -X.dot(Y)); const bent = clamp((X.length() - 0.03) / 0.08), trunk = arm ? qc : qp
    if (!arm) X.negate()
    Z.set(0, 0, 1).applyQuaternion(trunk); if (Math.abs(Z.dot(Y)) > 0.8) Z.addScaledVector(Q0.set(0, 1, 0).applyQuaternion(trunk), Y.dot(Z) > 0 ? -1 : 1); Z.addScaledVector(Y, -Z.dot(Y)).normalize(); if (bent > 0) { X.normalize(); if (X.dot(Z) > -0.3) Z.lerp(X, bent).normalize() }
    X.crossVectors(Y, Z).normalize(); Z.crossVectors(X, Y); qa.setFromRotationMatrix(M.makeBasis(X, Y, Z)); b[`${upper}${S}`]!.quaternion.copy(inv.copy(parent).invert()).multiply(qa)
    this.at(e, A); Y.subVectors(B, A).normalize(); Z.set(0, 0, 1).applyQuaternion(qa); Z.addScaledVector(Y, -Z.dot(Y)); X.crossVectors(Y, Z).normalize(); Z.crossVectors(X, Y); qb.setFromRotationMatrix(M.makeBasis(X, Y, Z)); b[`${lower}${S}`]!.quaternion.copy(inv.copy(qa).invert()).multiply(qb)
  }
  private write() {
    const b = this.b, R = this.f.rest
    this.frames()
    this.at(HL, A).add(this.at(HR, B)).multiplyScalar(0.5); X.copy(R.legL!.at).add(R.legR!.at).multiplyScalar(0.5).applyQuaternion(qp); b.hips!.position.copy(A).sub(X); b.hips!.quaternion.copy(qp)
    qs.copy(qp).slerp(qc, 0.5); inv.copy(qp).invert(); b.spine!.quaternion.multiplyQuaternions(inv, qs); inv.copy(qs).invert(); b.chest!.quaternion.multiplyQuaternions(inv, qc)
    this.at(N, A); this.at(H, B); Y.subVectors(B, A).normalize(); X.set(1, 0, 0).applyQuaternion(qc); X.addScaledVector(Y, -X.dot(Y)).normalize(); Z.crossVectors(X, Y); qh.setFromRotationMatrix(M.makeBasis(X, Y, Z)); qn.copy(qc).slerp(qh, 0.5)
    inv.copy(qc).invert(); b.neck!.quaternion.multiplyQuaternions(inv, qn); inv.copy(qn).invert(); b.head!.quaternion.multiplyQuaternions(inv, qh)
    this.limb('L', 'arm', SL, EL, WL, qc); this.limb('R', 'arm', SR, ER, WR, qc); this.limb('L', 'leg', HL, KL, AL, qp); this.foot('L', KL, AL, TL); this.limb('R', 'leg', HR, KR, AR, qp); this.foot('R', KR, AR, TR)
    for (const S of ['L', 'R'] as const) { b[`hand${S}`]!.quaternion.slerp(qk.set(-0.12, 0, S === 'L' ? -0.05 : 0.05, 0.99).normalize(), 0.12); b[`toe${S}`]!.quaternion.set(0, 0, 0, 1) }
    const gun = this.gun
    if (gun) {
      const g = this.g; A.set(g[0]!, g[1]!, g[2]!); B.set(g[3]!, g[4]!, g[5]!); Z.subVectors(B, A).normalize()
      // It ends up on its side.
      Y.set(0, 1, 0); X.copy(this.side).lerp(Y, this.gunRoll).normalize(); X.addScaledVector(Z, -X.dot(Z)).normalize(); Y.crossVectors(Z, X); gun.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z)); gun.position.copy(A).addScaledVector(Z, 0.12)
    }
  }
  /** Shin and foot share a plane, so the ankle never turns sideways. */
  private foot(S: 'L' | 'R', k: number, a: number, t: number) {
    void k; this.at(a, A); this.at(t, B); Z.subVectors(B, A).normalize(); Y.set(0, 1, 0).applyQuaternion(qb); X.crossVectors(Y, Z); if (X.lengthSq() < 0.01) X.set(1, 0, 0).applyQuaternion(qb); X.normalize(); Y.crossVectors(Z, X); qa.setFromRotationMatrix(M.makeBasis(X, Y, Z))
    // The point sits at the ball of the foot, lower than the ankle.
    qa.multiply(qk.set(-0.2243, 0, 0, 0.9745)); inv.copy(qb).invert(); this.b[`foot${S}`]!.quaternion.multiplyQuaternions(inv, qa)
  }
  private drop(dt: number, k: number, ground: ((x: number, z: number) => number) | null) {
    const g = this.g
    let on = 0
    for (let i = 0; i < 2; i++) {
      const o = i * 3, u = 6 + i * 3
      const x = g[o]! - g[u]!, y = g[o + 1]! - g[u + 1]! - 9.81 * dt / 60, z = g[o + 2]! - g[u + 2]!
      g[o]! += x * k; g[o + 1]! += y * k; g[o + 2]! += z * k; g[u] = g[o]! - x; g[u + 1] = g[o + 1]! - y; g[u + 2] = g[o + 2]! - z
    }
    const x = g[3]! - g[0]!, y = g[4]! - g[1]!, z = g[5]! - g[2]!, d = Math.hypot(x, y, z) || 1, e = (d - 0.54) / d / 2
    g[0]! += x * e; g[1]! += y * e; g[2]! += z * e; g[3]! -= x * e; g[4]! -= y * e; g[5]! -= z * e
    if (this.holding) {
      // The grip stays in the fist, the barrel swings and drags behind.
      this.at(WR, A); this.at(ER, B); Y.subVectors(A, B).normalize().multiplyScalar(GRIP).add(A); const c = 0.12 / 0.54
      const hx = Y.x - (g[0]! + (g[3]! - g[0]!) * c), hy = Y.y - (g[1]! + (g[4]! - g[1]!) * c), hz = Y.z - (g[2]! + (g[5]! - g[2]!) * c)
      g[0]! += hx; g[1]! += hy; g[2]! += hz; g[3]! += hx * 0.6; g[4]! += hy * 0.6; g[5]! += hz * 0.6
    }
    for (const w of this.walls) for (let i = 0; i < 2; i++) { const o = i * 3, d = (g[o]! - w.x) * w.nx + (g[o + 2]! - w.z) * w.nz; if (d < 0.03 && d > -0.4 && g[o + 1]! < w.top) { g[o]! += w.nx * (0.03 - d); g[o + 2]! += w.nz * (0.03 - d) } }
    for (let i = 0; i < 2; i++) { const o = i * 3, u = 6 + i * 3, tilt = (g[o + 1]! - g[4 - o]!) / 0.54, f = (ground ? ground(g[o]!, g[o + 2]!) : 0) + (i ? 0.03 : 0.045) + 0.02 * (1 - this.gunRoll) + Math.max(0, -tilt) * (this.reach[i]! - (i ? 0.42 : 0.12)); if (g[o + 1]! <= f) { on++; const vy = g[o + 1]! - g[u + 1]!; g[o + 1] = f; g[u + 1] = f + Math.min(0, vy) * 0.22; g[u] = g[o]! - (g[o]! - g[u]!) * 0.7; g[u + 2] = g[o + 2]! - (g[o + 2]! - g[u + 2]!) * 0.7 } }
    if (on) this.gunRoll = Math.min(1, this.gunRoll + dt * 5)
  }
}
const Q0 = V()
const HINGES = [[HL, KL, AL, 0, 1], [HR, KR, AR, 0, 1], [SL, EL, WL, 1, -1], [SR, ER, WR, 1, -1]] as const
