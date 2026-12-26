import * as THREE from 'three'
import { angleDelta, clamp, lerp, smooth } from '../engine/math'
import type { Frame } from './body'
import { luck } from './luck'

// How a real person moves. Feet are planted in the world and stay there until
// they are lifted, the pelvis hangs between them, the chest turns against the
// pelvis, and the arms reach for what they hold. Nothing is recorded: everything
// follows from speed, direction, ground and what the body is asked to do.

/** What the body is asked to do this step. Metres and radians, already divided by the body's scale. */
export interface Intent {
  x: number; y: number; z: number; yaw: number
  /** Velocity in the world. */
  vx: number; vz: number
  grounded: boolean; rise: number; crouch: number
  aimPitch: number; lookYaw: number; lookPitch: number
  /** -1 leans to the right, 1 to the left, out of cover. */
  lean: number
  /** 0 carried low, 1 ready at the shoulder, 2 aimed. */
  raise: number
  gun: GunFit | null
  ground: ((x: number, z: number) => number) | null
  /** Leaves the arms alone because something else moves them. */
  armsFree: boolean
  /** Closed hands, for boxing. */
  fist: boolean
}
/** Measured once when a gun is taken: where it is held and how big it is. */
export interface GunFit { object: THREE.Object3D; fore: THREE.Vector3 | null; mag: THREE.Vector3; butt: number; /** Where the muzzle is. */ tip: number; sight: number; small: boolean }

export type ActName = 'reload' | 'melee' | 'vault' | 'stagger' | 'throw'
export const ACTS: Record<ActName, number> = { reload: 2.3, melee: 0.7, vault: 0.8, stagger: 1.1, throw: 1.15 }

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion()
const E = new THREE.Euler(), M = new THREE.Matrix4(), A = V(), B = V(), C = V(), D = V(), P = V(), X = V(), Y = V(), Z = V(), T = V(), W = V(), q1 = Q(), q2 = Q(), q3 = Q(), qu = Q(), ql = Q(), qh = Q(), I = Q()
const euler = (q: THREE.Quaternion, x: number, y: number, z: number) => q.setFromEuler(E.set(x, y, z, 'YXZ'))
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
/** Straight lines between points of a table [x, y, x, y ...]. */
const table = (t: readonly number[], x: number) => { let i = 0; while (i < t.length - 4 && x > t[i + 2]!) i += 2; return lerp(t[i + 1]!, t[i + 3]!, clamp((x - t[i]!) / (t[i + 2]! - t[i]!))) }
const CYCLE = [0.4, 1.3, 1.4, 1.04, 2.5, 0.8, 4, 0.63, 6.5, 0.51, 9, 0.45], DUTY = [0.4, 0.66, 1.4, 0.61, 2.5, 0.47, 4, 0.34, 6.5, 0.26, 9, 0.22]

interface Foot { x: number; z: number; yaw: number; h: number; pitch: number; swing: boolean; step: number; fx: number; fz: number; fyaw: number; fh: number; fpitch: number; lx: number; ly: number; lz: number }
const foot = (): Foot => ({ x: 0, z: 0, yaw: 0, h: 0, pitch: 0, swing: false, step: -1, fx: 0, fz: 0, fyaw: 0, fh: 0, fpitch: 0, lx: 0, ly: 0, lz: 0 })

/** Finger curls: knuckle and middle joint of thumb, index, middle, ring, little. */
type Curl = readonly number[]
const LOOSE: Curl = [0.12, 0.25, 0.32, 0.45, 0.4, 0.55, 0.48, 0.62, 0.55, 0.65], TRIGGER: Curl = [0.55, 0.5, 0.42, 0.75, 1.25, 1.45, 1.35, 1.5, 1.4, 1.5], CUP: Curl = [0.35, 0.2, 0.62, 0.95, 0.7, 1.05, 0.75, 1.1, 0.8, 1.1], FIST: Curl = [0.9, 0.8, 1.45, 1.6, 1.5, 1.6, 1.5, 1.6, 1.45, 1.6]

export class Motion {
  /** Called when a foot takes the weight. */
  onStep: (() => void) | null = null
  act: ActName | null = null
  actT = 0; actFor = 1
  protected feet: [Foot, Foot] = [foot(), foot()]
  protected phase = 0; protected moving = false; private clock = luck() * 20; private started = false
  private sx = 0; private sz = 0; private ax = 0; private az = 0
  protected m = 0; protected run = 0; private air = 0; private wasGrounded = true
  private hipsY: number; private hipX = 0; private hipZ = 0; private roll = 0; private yawP = 0; private dip = 0; private dipV = 0; private crouch = 0; private lean = 0; private sprint = 0; private blade = 0; private aimed = 0; private aim = 0
  // Springs for blows and recoil: pitch, yaw and roll of the chest.
  private s = new Float32Array(10); private flinch = 0; private flinchTo = 0; private kickBack = 0; private kickUp = 0
  private curl = new Float32Array(20)
  protected readonly pelvis = V(); protected readonly chest = V(); protected readonly headAt = V(); protected readonly Qp = Q(); private readonly Qs = Q(); protected readonly Qc = Q(); protected readonly Qh = Q(); private readonly gunAt = V(); private readonly gunQ = Q()
  private readonly tight: number

  constructor(protected f: Frame, protected b: Record<string, THREE.Bone>, o: { /** How far the arms hang away from the clothes. */ wide?: number } = {}) { this.hipsY = f.stand.hips[1]; this.tight = o.wide ?? 0.12; for (let i = 0; i < 20; i++) this.curl[i] = LOOSE[i % 10]! }

  /** A blow. dx, dz is the direction it pushes, in the body's own space. */
  kick(dx: number, dz: number, strength = 1) { const s = this.s; s[1]! += dz * 5.5 * strength; s[5]! -= dx * 5.5 * strength; s[3]! += (dx * 3 + (luck() - 0.5) * 3) * strength; this.dipV -= 0.5 * strength; this.hipZ += dz * 0.02 * strength; this.hipX += dx * 0.02 * strength }
  /** A bullet. at and dir are in the body's own space. The part that was hit gives way, the head follows a moment later and the gun leaves its aim. */
  struck(at: THREE.Vector3, dir: THREE.Vector3, power: number) {
    const s = this.s, k = Math.min(power, 1.8), high = clamp((at.y - this.pelvis.y) / 0.5), head = at.y > this.headAt.y - 0.03, turn = at.z * dir.x - at.x * dir.z
    s[1]! += dir.z * (2 + 4.5 * high) * k * (head ? 0.4 : 1); s[5]! -= dir.x * (2 + 4.5 * high) * k * (head ? 0.4 : 1); s[3]! += (clamp(turn, -0.24, 0.24) * 38 + (luck() - 0.5) * 2.4) * k
    s[7]! += dir.z * (head ? 11 : -3.4) * k; s[9]! += (head ? dir.x * -9 + (luck() - 0.5) * 5 : (luck() - 0.5) * 4) * k
    if (high < 0.1) { this.dipV -= 1.5 * k; this.hipX -= Math.sign(at.x) * 0.05 * k; this.s[5]! += at.x * 16 * k } else this.dipV -= 0.6 * k
    this.hipZ += dir.z * 0.035 * k; this.hipX += dir.x * 0.035 * k; this.flinch = Math.min(1, this.flinch + 0.65 * k); this.flinchTo = luck() < 0.7 ? 1 : -1
  }
  recoil(strength = 1) { this.kickBack = Math.min(0.05, this.kickBack + 0.022 * strength); this.kickUp = Math.min(0.08, this.kickUp + 0.026 * strength); this.s[1]! -= 0.5 * strength; this.s[3]! -= 0.35 * strength }
  start(name: ActName, seconds: number) { this.act = name; this.actT = 0; this.actFor = seconds; if (name === 'stagger') this.kick(0, -1, 1.6) }
  /** Forgets where the feet were, after a jump to another place. */
  settle() { this.started = false }

  /** For moves of a sport, see footwork.ts: bends pelvis, chest and head before the limbs follow. */
  protected bend(_dt: number, _o: Intent) {}
  /** The same for an ankle, before the leg reaches for it. i: 0 left, 1 right. */
  protected reach(_i: number, _at: THREE.Vector3, _turn: THREE.Quaternion) {}
  /** And for the arms, when they swing freely. */
  protected hands(_dt: number, _o: Intent) {}

  step(dt: number, o: Intent) {
    const f = this.f, sn = Math.sin(o.yaw), cs = Math.cos(o.yaw), lx = o.vx * cs - o.vz * sn, lz = o.vx * sn + o.vz * cs, sp = Math.hypot(lx, lz), feet = this.feet
    this.clock += dt
    if (this.act) { this.actT += dt; if (this.actT >= this.actFor) this.act = null }
    const u = this.act ? this.actT / this.actFor : 0, vault = this.act === 'vault' ? Math.sin(Math.PI * clamp(u)) ** 0.7 : 0
    this.reel = this.act === 'stagger' ? smooth(u / 0.16) * (1 - smooth((u - 0.5) / 0.4)) : 0
    // Speed as the body feels it. The difference is acceleration, which it leans into.
    const k9 = ease(9, dt)
    this.ax = lerp(this.ax, clamp((lx - this.sx) * 9, -14, 14), ease(12, dt)); this.az = lerp(this.az, clamp((lz - this.sz) * 9, -14, 14), ease(12, dt))
    this.sx += (lx - this.sx) * k9; this.sz += (lz - this.sz) * k9
    this.m = lerp(this.m, clamp(sp / 1.1), ease(10, dt)); this.run = lerp(this.run, smooth((sp - 1.9) / 1.9), ease(8, dt)); this.air = lerp(this.air, o.grounded && !vault ? 0 : 1, ease(o.grounded ? 20 : 11, dt))
    this.crouch = lerp(this.crouch, clamp(o.crouch, 0, 1.15), ease(9, dt)); this.lean = lerp(this.lean, o.lean, ease(9, dt)); this.aim = lerp(this.aim, o.aimPitch, ease(30, dt))
    if (o.grounded && !this.wasGrounded) this.dipV -= 0.9 + clamp(this.fall, 0, 9) * 0.16
    if (!o.grounded) this.fall = Math.max(0, -o.rise)
    this.wasGrounded = o.grounded
    const m = this.m, R = this.run, armed = o.gun !== null, cr = this.crouch
    // ---- Feet
    const T0 = table(CYCLE, sp) * lerp(1, 0.86, cr), reach = lerp(lerp(0.72, 0.8, R), 0.62, cr), duty = Math.min(table(DUTY, sp), reach / Math.max(0.1, sp * T0)), swingT = (1 - duty) * T0, spread = armed ? 0.128 : 0.092
    const go = sp > (this.moving ? 0.16 : 0.28), wvx = o.vx, wvz = o.vz
    const fold = sp > 0.4 ? foldYaw(Math.atan2(this.sx, this.sz)) : 0
    this.blade = lerp(this.blade, armed && !o.gun!.small ? lerp(0.5, 1, clamp(o.raise)) * (1 - this.sprint) : 0, ease(6, dt))
    if (!this.started || Math.hypot(this.lastX - o.x, this.lastZ - o.z) > 0.7) {
      this.started = true
      feet.forEach((t, i) => { const h = this.home(i, o, spread, cs, sn, cr); t.x = h.x; t.z = h.z; t.yaw = this.homeYaw(i, o); t.h = t.pitch = 0; t.swing = false; t.step = -1 })
    }
    this.lastX = o.x; this.lastZ = o.z
    // Nobody stands evenly on both feet for long. Aiming and crouching need both.
    const rest1 = clamp(Math.sin(this.clock * 0.13) * 5, -1, 1) * (1 - clamp(cr * 1.6)) * (armed ? 1 - clamp(o.raise - 0.4) * 0.9 : 1); this.ease = lerp(this.ease, rest1, ease(1.6, dt))
    if (go && !this.moving) {
      // The foot that trails furthest behind takes the first step.
      const along = (t: Foot) => (t.x - o.x) * wvx + (t.z - o.z) * wvz, left = along(feet[0]) < along(feet[1])
      this.phase = left ? duty + 0.001 : duty - 0.499; for (const t of feet) t.step = -1
    }
    this.moving = go
    if (go) this.phase = (this.phase + dt / T0) % 1
    for (let i = 0; i < 2; i++) {
      const t = feet[i]!, q = i ? -1 : 1
      if (go) {
        const p = (((this.phase + i * 0.5) % 1) + 1) % 1
        if (p < duty) {
          if (t.swing) { t.swing = false; t.h = 0; this.onStep?.() }
          const s = p / duty, off = smooth((s - lerp(0.55, 0.4, R)) / lerp(0.45, 0.6, R)), back = clamp((-(t.lx * this.sx + t.lz * this.sz) / Math.max(0.3, Math.hypot(this.sx, this.sz)) - 0.05) / 0.3, 0, 1)
          t.pitch = lerp(t.pitch, this.sz < -0.3 ? -0.12 * (1 - s) : off * back * lerp(0.75, 0.95, R) - (1 - smooth(s / 0.16)) * 0.24 * (1 - R), ease(30, dt)); t.h = lerp(t.h, 0, ease(26, dt))
        } else {
          if (!t.swing) { t.swing = true; t.fx = t.x; t.fz = t.z; t.fyaw = t.yaw; t.fpitch = t.pitch; t.fh = t.h }
          const s = (p - duty) / (1 - duty), ahead = (1 - s) * swingT + (reach * (sp * T0 * duty > reach * 0.98 ? 1 : (sp * T0 * duty) / reach) * lerp(0.46, 0.4, R)) / Math.max(0.1, sp), side = q * lerp(spread * 0.95, 0.055, R)
          const tx = o.x + wvx * ahead + side * cs, tz = o.z + wvz * ahead - side * sn, e = smooth(clamp(s * 1.04)), e2 = lerp(s, e, 0.75)
          t.x = lerp(t.fx, tx, e2); t.z = lerp(t.fz, tz, e2); t.yaw = t.fyaw + angleDelta(t.fyaw, o.yaw + q * lerp(0.13, 0.04, R) + fold * 0.45) * e
          t.h = t.fh * (1 - s) + Math.sin(Math.PI * Math.min(1, s ** lerp(0.85, 0.5, R))) * (lerp(0.05, 0.09, m) + R * clamp(sp * 0.035, 0, 0.25))
          t.pitch = s < 0.35 ? lerp(t.fpitch, lerp(0.35, 1.0, R), smooth(s / 0.35)) : lerp(lerp(0.35, 1.0, R), lerp(-0.26, -0.05, R), smooth((s - 0.35) / 0.55))
          if (this.sz < -0.3) t.pitch *= 0.3
        }
      } else {
        if (t.swing) { t.swing = false; t.step = 0.35; t.fx = t.x; t.fz = t.z; t.fyaw = t.yaw; t.fpitch = t.pitch; t.fh = t.h }
        // home() answers in one shared object, so the other foot is asked about first.
        const other = feet[1 - i]!, h = this.home(1 - i, o, spread, cs, sn, cr), otherFar = Math.hypot(h.x - other.x, h.z - other.z)
        this.home(i, o, spread, cs, sn, cr)
        const far = Math.hypot(h.x - t.x, h.z - t.z), turn = Math.abs(angleDelta(t.yaw, this.homeYaw(i, o)))
        if (t.step < 0 && other.step < 0 && (far > 0.13 || turn > 0.42) && (far + turn * 0.3 >= otherFar || otherFar < 0.13)) { t.step = 0; t.fx = t.x; t.fz = t.z; t.fyaw = t.yaw; t.fpitch = t.pitch; t.fh = t.h }
        if (t.step >= 0) {
          t.step += dt / 0.36; const s = clamp(t.step), e = smooth(s)
          t.x = lerp(t.fx, h.x, e); t.z = lerp(t.fz, h.z, e); t.yaw = t.fyaw + angleDelta(t.fyaw, this.homeYaw(i, o)) * e; t.h = t.fh * (1 - e) + Math.sin(Math.PI * s) * 0.055; t.pitch = lerp(t.fpitch, 0, e) + Math.sin(Math.PI * s) * 0.22
          if (t.step >= 1) { t.step = -1; t.h = 0; this.onStep?.() }
        } else { t.h = lerp(t.h, 0, ease(20, dt)); t.pitch = lerp(t.pitch, i === 1 ? smooth((cr - 0.35) / 0.5) * 0.85 : 0, ease(9, dt)) }
      }
      const dx = t.x - o.x, dz = t.z - o.z
      t.lx = dx * cs - dz * sn; t.lz = dx * sn + dz * cs; t.ly = (o.ground ? clamp(o.ground(t.x, t.z) - o.y, -0.45, 0.45) : 0) + t.h
    }
    const [L, N] = feet
    // ---- Pelvis
    const stance = go ? (L.swing ? -1 : N.swing ? 1 : 0) : 0, idle = 1 - m, slow = Math.sin(this.clock * 0.47) + 0.5 * Math.sin(this.clock * 0.31 + 1.3), cx = (L.lx + N.lx) / 2, cz = (L.lz + N.lz) / 2
    this.hipX = lerp(this.hipX, stance * 0.022 * m + (cx * 0.7 + slow * 0.012 + this.ease * 0.036) * idle + this.lean * 0.09 - this.ax * 0.003, ease(7, dt)); this.hipZ = lerp(this.hipZ, (cz * 0.7 + 0.012 - this.reel * 0.1) * idle + clamp(-this.az * 0.006, -0.06, 0.06) + cr * 0.02, ease(7, dt))
    this.roll = lerp(this.roll, (stance * 0.065 * m * (1 - R * 0.4)) + (slow * 0.012 + this.ease * 0.055) * idle, ease(10, dt))
    this.yawP = lerp(this.yawP, -(L.lz - N.lz) * 0.2 * m + fold * 0.42 * m - this.blade * 0.2, ease(14, dt))
    this.dipV += (-150 * this.dip - 19 * this.dipV) * dt; this.dip += this.dipV * dt
    const len = f.thigh + f.calf, stand = f.stand.hips[1], drop = stand - f.hipY, full = f.ankle + len * 0.9985
    let top = full
    for (const t of feet) if (!t.swing && t.step < 0) { const dx = t.lx - this.hipX - (t === L ? f.hipX : -f.hipX), dz = t.lz - this.hipZ, lift = Math.max(0, Math.sin(t.pitch)) * 0.16; top = Math.min(top, t.ly + f.ankle + lift + Math.sqrt(Math.max(0.1, (len * lerp(0.997, 0.992, m)) ** 2 - dx * dx - dz * dz * 0.86))) }
    const low = Math.min(top, full - (armed ? 0.003 + 0.012 * clamp(o.raise) : 0.001) * idle - R * 0.045 - m * 0.028) - cr * 0.4
    const want = lerp(low, full - 0.05, this.air) + drop + R * m * 0.02 * Math.cos((this.phase - duty * 0.5) * Math.PI * 4) * -1 + Math.min(0.04, Math.max(-0.3, this.dip)) + vault * 0.32 - this.reel * 0.07
    this.hipsY += (want - this.hipsY) * ease(want < this.hipsY ? 26 : 15, dt)
    this.pelvis.set(f.stand.hips[0] + this.hipX, this.hipsY, f.stand.hips[2] + this.hipZ)
    const runLean = R * clamp(0.04 + sp * 0.056, 0, 0.46) * Math.sign(this.sz || 1) * clamp(Math.abs(this.sz) / 2), push = clamp(this.az * 0.017, -0.16, 0.2), bank = clamp(-this.ax * 0.014, -0.16, 0.16), s = this.s
    // Blows and recoil swing the chest and come back.
    this.flinch *= Math.exp(-dt * 5.5)
    for (let i = 0; i < 10; i += 2) { s[i + 1]! += (-130 * s[i]! - 17 * s[i + 1]!) * dt; s[i] = clamp(s[i]! + s[i + 1]! * dt, -0.6, 0.6) }
    const stag = this.act === 'stagger' ? Math.sin(Math.PI * clamp(u) ** 0.8) : 0, toss = this.act === 'throw' ? smooth(u / 0.34) * (1 - smooth((u - 0.4) / 0.14)) * 0.55 - smooth((u - 0.42) / 0.14) * (1 - smooth((u - 0.7) / 0.3)) * 0.5 : 0
    euler(this.Qp, runLean * 0.45 + push * 0.5 + cr * 0.12 + s[0]! * 0.25 - this.air * 0.02 + 0.02, this.yawP, this.roll + bank * 0.5 + this.lean * -0.08 - vault * 0.36 + s[4]! * 0.2)
    const breath = Math.sin(this.clock * 1.55), aimW = this.aimed, gait = (L.lz - N.lz) * 0.28 * m * (armed ? 0.35 : 1), melee = this.act === 'melee' ? swingOf(u) : 0
    euler(this.Qc, runLean + push * 0.8 + cr * 0.34 + s[0]! + breath * 0.008 - this.aim * 0.42 * aimW + this.blade * 0.07 + stag * 0.42 + vault * 0.3 - toss * 0.35, gait - fold * 0.1 * m - this.blade * 0.34 + s[2]! + slow * 0.02 * idle + melee * 0.6 + toss + stag * 0.25, bank + this.lean * -0.3 - this.roll * 0.7 + s[4]! - vault * 0.3)
    const look = clamp(o.lookYaw, -1.2, 1.2) * (1 - aimW), nod = clamp(o.lookPitch, -0.8, 0.8) * (1 - aimW)
    euler(this.Qh, lerp(runLean * 0.25 - nod + breath * 0.004 + s[0]! * 0.4 + 0.02, 0.1 - this.aim * 0.95, aimW) + stag * 0.3 + s[6]! + this.flinch * 0.14, look + Math.sin(this.clock * 0.23) * 0.06 * idle * (1 - aimW) + s[2]! * 0.4, lerp(bank * 0.3 - this.lean * 0.1, 0.2 - this.lean * 0.22, aimW) + s[8]!)
    this.bend(dt, o); this.Qs.copy(this.Qp).slerp(this.Qc, 0.5)
    const b = this.b, rest = f.rest
    b.hips!.position.copy(this.pelvis); b.hips!.quaternion.copy(this.Qp)
    local(b.spine!, this.Qp, this.Qs); local(b.chest!, this.Qs, this.Qc); q2.copy(this.Qc).slerp(this.Qh, 0.45); local(b.neck!, this.Qc, q2); local(b.head!, q2, this.Qh)
    A.copy(rest.spine!.at).applyQuaternion(this.Qp).add(this.pelvis); this.chest.copy(rest.chest!.at).applyQuaternion(this.Qs).add(A)
    A.copy(rest.neck!.at).applyQuaternion(this.Qc).add(this.chest); this.headAt.copy(rest.head!.at).applyQuaternion(q2).add(A)
    // ---- Legs
    for (let i = 0; i < 2; i++) {
      const t = feet[i]!, S = i ? 'R' : 'L', q = i ? -1 : 1, yaw = angleDelta(o.yaw, t.yaw), toe = clamp(t.pitch, -0.6, 1.25)
      pivot(toe, f.ankle); T.set(t.lx + Math.sin(yaw) * P.z, t.ly + P.y, t.lz + Math.cos(yaw) * P.z); euler(q3, toe, yaw, 0)
      if (this.air > 0.01) {
        // In the air the legs hang from the hips. One knee is drawn up on the way up.
        const up = clamp(o.rise / 6 + 0.4), v = vault, fx = q * 0.1, fy = lerp(i ? -0.8 : -0.56 - (1 - up) * 0.18, i ? -0.46 : -0.4, v), fz = lerp(i ? -0.16 - up * 0.1 : 0.2, 0.26, v)
        A.set(fx - v * (i ? 0.1 : 0.2), fy, fz).applyQuaternion(this.Qp).add(this.pelvis); T.lerp(A, this.air); q3.slerp(euler(q1, 0.45, yaw * 0.5, 0), this.air)
      }
      this.reach(i, T, q3); this.leg(S, q, T, q3, i, yaw); b[`toe${S}`]!.quaternion.setFromEuler(E.set(this.air > 0.3 ? 0.1 : -clamp(toe, 0, 0.9), 0, 0))
    }
    if (o.gun) this.carry(o, dt, u, sp); else { this.aimed = lerp(this.aimed, 0, ease(8, dt)); if (!o.armsFree) { this.swingArms(dt, vault, o.fist); this.hands(dt, o) } }
  }
  private ease = 0; private fall = 0; private reel = 0; private lastX = 0; private lastZ = 0
  private readonly spot = { x: 0, z: 0 }
  /** Where a foot rests when standing. With a gun the left foot stands ahead. */
  private home(i: number, o: Intent, spread: number, cs: number, sn: number, cr: number) {
    const q = i ? -1 : 1, free = clamp(-q * this.ease), x = q * (spread + cr * 0.045 + free * 0.03) + o.lean * 0.05, z = q * (this.blade * 0.15 + cr * 0.12) + 0.01 + free * 0.085 - this.reel * 0.34
    this.spot.x = o.x + x * cs + z * sn; this.spot.z = o.z - x * sn + z * cs
    return this.spot
  }
  private homeYaw(i: number, o: Intent) { return o.yaw + (i ? -0.16 - this.blade * 0.42 - clamp(this.ease) * 0.2 : 0.16 - this.blade * 0.1 + clamp(-this.ease) * 0.28) }

  private leg(S: 'L' | 'R', q: number, ankle: THREE.Vector3, turn: THREE.Quaternion, i: number, yaw: number) {
    const f = this.f, b = this.b, a = f.thigh, c = f.calf
    A.copy(f.rest[`leg${S}`]!.at).applyQuaternion(this.Qp).add(this.pelvis); D.subVectors(ankle, A)
    const dist = clamp(D.length(), 0.25, (a + c) * 0.9985); D.normalize()
    // The knee points where the foot points, a little outward.
    const w = yaw * 0.55 + q * 0.07 + this.yawP * 0.3; P.set(Math.sin(w), 0.12, Math.cos(w)); P.addScaledVector(D, -P.dot(D)).normalize()
    const ca = clamp((a * a + dist * dist - c * c) / (2 * a * dist), -1, 1), sa = Math.sqrt(1 - ca * ca)
    Y.copy(D).multiplyScalar(-ca).addScaledVector(P, -sa); Z.copy(P).addScaledVector(Y, -P.dot(Y)).normalize(); X.crossVectors(Y, Z); qu.setFromRotationMatrix(M.makeBasis(X, Y, Z))
    B.copy(A).addScaledVector(Y, -a); C.copy(A).addScaledVector(D, dist)
    Y.subVectors(B, C).normalize(); Z.crossVectors(X, Y); ql.setFromRotationMatrix(M.makeBasis(X, Y, Z))
    local(b[`leg${S}`]!, this.Qp, qu); local(b[`shin${S}`]!, qu, ql); local(b[`foot${S}`]!, ql, turn)
    void i
  }
  /** Reaches a wrist to a point with the hand turned as asked, or straight on from the forearm. Returns how far it was out of reach. */
  protected arm(S: 'L' | 'R', wrist: THREE.Vector3, turn: THREE.Quaternion | null, pole: THREE.Vector3) {
    const f = this.f, b = this.b, a = f.up, c = f.lo
    A.copy(b[`arm${S}`]!.position).applyQuaternion(this.Qc).add(this.chest); D.subVectors(wrist, A)
    const far = D.length(), dist = clamp(far, 0.12, (a + c) * 0.998); D.normalize(); P.copy(pole).addScaledVector(D, -pole.dot(D)).normalize()
    const ca = clamp((a * a + dist * dist - c * c) / (2 * a * dist), -1, 1), sa = Math.sqrt(1 - ca * ca)
    Y.copy(D).multiplyScalar(-ca).addScaledVector(P, -sa); Z.copy(P).negate().addScaledVector(Y, P.dot(Y)).normalize(); X.crossVectors(Y, Z); qu.setFromRotationMatrix(M.makeBasis(X, Y, Z))
    B.copy(A).addScaledVector(Y, -a); C.copy(A).addScaledVector(D, dist)
    Y.subVectors(B, C).normalize(); Z.crossVectors(X, Y); ql.setFromRotationMatrix(M.makeBasis(X, Y, Z))
    local(b[`arm${S}`]!, this.Qc, qu); local(b[`fore${S}`]!, qu, ql); local(b[`hand${S}`]!, ql, turn ?? ql)
    return far - dist
  }
  /** Closes a hand around a point of the gun. A wrist only bends so far, so past that the hand turns around what it holds. */
  private grasp(S: 'L' | 'R', at: THREE.Vector3, palm: THREE.Vector3, turn: THREE.Quaternion, pole: THREE.Vector3, most: number) {
    for (let i = 0; ; i++) {
      T.copy(palm).applyQuaternion(turn).negate().add(at); this.arm(S, T, turn, pole)
      if (i === 3) return
      Z.set(0, 1, 0).applyQuaternion(turn); const bent = Z.angleTo(Y)
      if (bent < most + 0.02) return
      turn.premultiply(q1.copy(I).slerp(q2.setFromUnitVectors(Z, Y), 1 - most / bent))
    }
  }
  private raised = 0
  /** Both shoulders come up and forward behind a gun. */
  private shoulders(k: number) {
    if (Math.abs(k - this.raised) < 0.002) return
    this.raised = k
    for (let i = 0; i < 2; i++) { const S = i ? 'R' : 'L', at = this.f.rest[`arm${S}`]!.at; for (const n of ['arm', 'shoulder']) this.b[n + S]!.position.set(at.x + (i ? 0.012 : -0.022) * k, at.y + (i ? 0.03 : 0.02) * k, at.z + (i ? 0.045 : 0.055) * k) }
  }

  private carry(o: Intent, dt: number, u: number, sp: number) {
    const g = o.gun!, small = g.small, reload = this.act === 'reload' ? smooth(u / 0.1) * smooth((1 - u) / 0.12) : 0, blow = this.act === 'melee' ? swingOf(u) : 0
    const toss = this.act === 'throw', one = toss ? smooth(u / 0.2) * (1 - smooth((u - 0.74) / 0.26)) : this.act === 'vault' ? Math.sin(Math.PI * clamp(u)) ** 0.6 : 0
    const fast = smooth((sp - 4.3) / 1) * (o.raise < 1.6 ? 1 : 0)
    this.sprint = lerp(this.sprint, fast, ease(7, dt)); this.aimed = lerp(this.aimed, clamp(o.raise - 1) * (1 - fast) * (1 - reload * 0.75) * (1 - Math.abs(blow)) * (1 - one), ease(13, dt)); this.lowered = lerp(this.lowered, clamp(1 - o.raise) * (1 - fast), ease(7, dt))
    const c = this.chest, Qc = this.Qc, aimW = smooth(this.aimed), low = smooth(this.lowered), run = smooth(this.sprint)
    // Ready: the stock sits in the shoulder, the barrel points at the ground ahead.
    W.set(-0.128, 0.205, small ? 0.13 : 0.118).applyQuaternion(Qc).add(c)
    euler(qh, 0.5 - this.aim * 0.4, 0.1, 0)
    if (small) A.set(0.02, 0.05, 0.36).applyQuaternion(Qc).add(c); else A.set(0, -0.035, g.butt).applyQuaternion(qh).add(W)
    this.gunAt.copy(A); this.gunQ.copy(qh)
    if (low > 0.001) { euler(q1, small ? 1.05 : 0.72, small ? 0.25 : 0.98, 0); A.set(small ? -0.03 : -0.125, small ? -0.13 : -0.115, small ? 0.22 : 0.2).applyQuaternion(Qc).add(c); this.gunAt.lerp(A, low); this.gunQ.slerp(q1, low) }
    if (run > 0.001) { const w = Math.sin(this.phase * Math.PI * 4) * 0.05; euler(q1, small ? -0.7 : -0.6 + w, small ? 0.5 : 1.12 + w, 0); A.set(small ? -0.05 : -0.13, -0.05 + w * 0.3, small ? 0.24 : 0.215).applyQuaternion(Qc).add(c); this.gunAt.lerp(A, run); this.gunQ.slerp(q1, run) }
    if (aimW > 0.001) {
      // Aimed: the sights stand in front of the right eye and point exactly where the body does.
      euler(q1, -this.aim, 0, 0); T.set(-0.05, 0.116, 0.098).applyQuaternion(this.Qh).add(this.headAt)
      A.set(0, -g.sight, small ? 0.47 : Math.max(0.16, g.butt - (T.z - W.z))).applyQuaternion(q1).add(T); this.gunAt.lerp(A, aimW); this.gunQ.slerp(q1, aimW)
    }
    if (reload) { euler(q1, -0.35, 0.18, small ? 0.2 : -0.55); this.gunQ.multiply(q2.copy(I).slerp(q1, reload)); A.set(0.02, -0.07, -0.03).applyQuaternion(Qc); this.gunAt.addScaledVector(A, reload) }
    if (blow > 0) {
      // The butt comes round in front while the barrel goes back over the left shoulder.
      if (small) A.set(-0.04, 0.24, 0.5); else A.set(-0.06, 0.2, 0.36)
      A.applyQuaternion(Qc).add(c); euler(q1, small ? 0.5 : -0.5, small ? 0.4 : 2.3, 0); this.gunAt.lerp(A, blow); this.gunQ.slerp(q1, blow)
    } else if (blow < 0) { euler(q1, -0.1 * blow, 0.5 * blow, 0); this.gunQ.multiply(q1); this.gunAt.z += blow * 0.16; this.gunAt.y -= blow * 0.06 }
    // Pain takes the aim away: the barrel dips and swings aside.
    if (this.flinch > 0.02) { const w = this.flinch; euler(q1, 0.34 * w * this.flinchTo, 0.3 * w * this.flinchTo, 0.12 * w); this.gunQ.multiply(q1); A.set(0, -0.045, -0.02).applyQuaternion(Qc); this.gunAt.addScaledVector(A, w) }
    // One hand keeps the gun out of the way while the other is busy.
    if (one) { euler(q1, -0.2, -0.1, 0); A.set(-0.25, -0.03, 0.2).applyQuaternion(Qc).add(c); this.gunAt.lerp(A, one); this.gunQ.slerp(q1, one) }
    // Recoil pushes back along the barrel and lifts it. Breathing never quite stops.
    this.kickBack = lerp(this.kickBack, 0, ease(16, dt)); this.kickUp = lerp(this.kickUp, 0, ease(12, dt))
    euler(q1, -this.kickUp + Math.sin(this.clock * 1.55) * 0.005 + Math.sin(this.clock * 0.9) * 0.004, Math.sin(this.clock * 1.1) * 0.006, 0); this.gunQ.multiply(q1); Z.set(0, 0, 1).applyQuaternion(this.gunQ); this.gunAt.addScaledVector(Z, -this.kickBack)
    g.object.position.copy(this.gunAt); g.object.quaternion.copy(this.gunQ)
    if (o.armsFree) return
    this.shoulders(Math.max(aimW, (1 - low) * (1 - run) * 0.6) * (1 - one))
    // Right hand on the grip: knuckles forward, thumb up.
    q1.setFromAxisAngle(XX, -Math.PI / 2 + 0.42); q3.copy(this.gunQ).multiply(q1)
    W.set(-0.9, -0.85, -0.3 - run * 0.5).applyQuaternion(Qc); this.grasp('R', this.gunAt, PALM_R, q3, W, 0.5)
    // Left hand under the barrel. When it cannot reach, it slides back towards the grip.
    M.makeBasis(small ? SX : HX, small ? SY : HY, small ? SZ : HZ); q3.setFromRotationMatrix(M).premultiply(this.gunQ)
    B.copy(this.b.armL!.position).applyQuaternion(Qc).add(c); C.copy(g.fore ?? FRONT); if (small) C.set(0.012, -0.03, 0.02)
    D.copy(PALM_L).applyQuaternion(q3)
    for (let k = 0; k < 5; k++) { A.copy(C).applyQuaternion(this.gunQ).add(this.gunAt); if (T.subVectors(A, D).distanceTo(B) < (this.f.up + this.f.lo) * 0.965 || small) break; C.z -= 0.03 }
    if (reload) {
      // To the magazine, down to the pouch, back up, home.
      const key = u * 6.2, mag = smooth(key / 0.8) * (1 - smooth((key - 1.3) / 0.8)) + smooth((key - 3.1) / 0.9) * (1 - smooth((key - 5.1) / 0.8)), pouch = smooth((key - 1.3) / 0.8) * (1 - smooth((key - 3.1) / 0.9))
      D.copy(g.mag).applyQuaternion(this.gunQ).add(this.gunAt); A.lerp(D, clamp(mag)); D.set(0.1, -0.1, 0.24).applyQuaternion(Qc).add(c); A.lerp(D, clamp(pouch)); q3.slerp(euler(q1, -0.9, -0.7, 0.4), clamp(pouch) * 0.8)
    }
    if (one) {
      // Throwing: back behind the ear, over the top, down across the body. Vaulting: flat on what is being jumped.
      if (toss) { const w = smooth((u - 0.4) / 0.13), e = smooth((u - 0.52) / 0.2); D.set(lerp(lerp(0.35, 0.2, w), 0.02, e), lerp(lerp(0.4, 0.56, w), 0.02, e), lerp(lerp(-0.12, 0.34, w), 0.4, e)); euler(q1, lerp(lerp(-3.5, -2.2, w), -0.9, e), 0, 0) } else { D.set(0.3, -0.36, 0.3); euler(q1, -Math.PI / 2, 0, 0) }
      q1.multiply(q2.setFromAxisAngle(YY, -1.35)); A.lerp(D.applyQuaternion(Qc).add(c), one); q3.slerp(q1.premultiply(Qc), one)
    }
    HOLD.copy(A); W.set(lerp(0.5, 1, one), -1, toss ? one * -0.5 : 0.05).applyQuaternion(Qc); this.grasp('L', HOLD, PALM_L, q3, W, 0.5)
    this.grip(0, toss && u > 0.12 && u < 0.5 ? FIST : one > 0.4 ? LOOSE : small ? FIST : CUP, dt); this.grip(1, TRIGGER, dt)
  }
  private lowered = 0

  /** Free arms: they swing against the legs and hang from the shoulders. */
  private swingArms(dt: number, vault: number, fist: boolean) {
    this.shoulders(0)
    const b = this.b, R = this.run, m = this.m, d = (this.feet[1].lz - this.feet[0].lz) * lerp(0.62, 0.75, R) * m
    for (let i = 0; i < 2; i++) {
      const S = i ? 'R' : 'L', q = i ? -1 : 1, a = q * d + lerp(0.03, 0.12, R) - this.air * 0.3, out = this.tight + 0.03 * (1 - m) + this.air * 0.55, bend = lerp(0.2 + 0.2 * m, 1.45, R) + Math.max(0, a) * 0.35 + this.air * 0.4
      b[`arm${S}`]!.quaternion.setFromEuler(E.set(-a, q * lerp(-0.04, -0.28, R), q * out, 'XZY')); b[`fore${S}`]!.quaternion.setFromEuler(E.set(-bend, q * lerp(-0.12, -0.34, R), 0)); b[`hand${S}`]!.quaternion.setFromEuler(E.set(-0.1, q * -0.22, q * -0.06))
      if (vault && i === 0) { T.set(0.24, -0.28, 0.42).applyQuaternion(this.Qc).add(this.chest); euler(q3, -0.9, 0, 0); W.set(1, -0.2, -0.4); const w = b.armL!, e = b.foreL!, h = b.handL!; q1.copy(w.quaternion); const qa = qKeep.copy(e.quaternion), qb = qKeep2.copy(h.quaternion); this.arm('L', T, q3, W); w.quaternion.slerp(q1, 1 - vault); e.quaternion.slerp(qa, 1 - vault); h.quaternion.slerp(qb, 1 - vault) }
      this.grip(i, fist || R > 0.5 ? FIST : LOOSE, dt)
    }
  }
  /** Curls the fingers of one hand towards a shape. */
  grip(hand: number, to: Curl, dt: number) {
    const k = ease(12, dt), c = this.curl, o = hand * 10, S = hand ? 'R' : 'L', q = hand ? 1 : -1, b = this.b
    let moved = false
    for (let i = 0; i < 10; i++) { const d = to[i]! - c[o + i]!; if (Math.abs(d) > 0.002) { c[o + i]! += d * k; moved = true } }
    if (!moved && this.gripped[hand]) return
    this.gripped[hand] = true
    b[`finger0${S}`]!.quaternion.setFromEuler(E.set(c[o]! * 0.5, q * -c[o]! * 0.6, q * c[o]! * 0.7, 'XYZ')); b[`tip0${S}`]!.quaternion.setFromEuler(E.set(c[o + 1]! * 0.8, 0, q * c[o + 1]! * 0.4))
    for (let i = 1; i < 5; i++) { b[`finger${i}${S}`]!.quaternion.setFromAxisAngle(ZZ, q * c[o + i * 2]!); b[`tip${i}${S}`]!.quaternion.setFromAxisAngle(ZZ, q * c[o + i * 2 + 1]!) }
  }
  private gripped = [false, false]
  fists(dt: number) { this.grip(0, FIST, dt); this.grip(1, FIST, dt) }
  loose(dt: number, holding = false) { this.grip(0, LOOSE, dt); this.grip(1, holding ? TRIGGER : LOOSE, dt) }

  /** Turns the helper bones half as far as the joint they belong to. Call after the pose is final. */
  soften() { soften(this.b) }
}
const XX = new THREE.Vector3(1, 0, 0), YY = new THREE.Vector3(0, 1, 0), ZZ = new THREE.Vector3(0, 0, 1), FRONT = new THREE.Vector3(0, 0.02, 0.24), qKeep = Q(), qKeep2 = Q()
/** What each hand holds, seen from its wrist. */
const PALM_R = new THREE.Vector3(0.022, -0.083, 0.012), PALM_L = new THREE.Vector3(-0.024, -0.084, 0.01), HOLD = V()
// The left hand under a barrel: palm up, fingers across to the right, thumb ahead.
const HN = new THREE.Vector3(-0.42, 0.9, 0).normalize(), HF = new THREE.Vector3(-0.66, -0.28, 0.7); HF.addScaledVector(HN, -HF.dot(HN)).normalize()
const HX = HN.clone().negate(), HY = HF.clone().negate(), HZ = new THREE.Vector3().crossVectors(HX, HY)
// Around the right hand on a pistol: palm to the right.
const SN = new THREE.Vector3(-1, 0.05, 0).normalize(), SF = new THREE.Vector3(0.1, -0.45, 0.9); SF.addScaledVector(SN, -SF.dot(SN)).normalize()
const SX = SN.clone().negate(), SY = SF.clone().negate(), SZ = new THREE.Vector3().crossVectors(SX, SY)

/** Fold a travel direction so that the legs never turn more than a quarter: backwards is walking in reverse. */
const foldYaw = (a: number) => (a > Math.PI * 0.55 ? a - Math.PI : a < -Math.PI * 0.55 ? a + Math.PI : a)
/** Back, through, and home again. */
const swingOf = (u: number) => (u < 0.32 ? -0.45 * smooth(u / 0.32) : u < 0.52 ? lerp(-0.45, 1, smooth((u - 0.32) / 0.2)) : 1 - smooth((u - 0.52) / 0.48))
/** Ankle above the ground reference when the foot rolls over its ball or its heel. */
const pivot = (pitch: number, h: number) => { const s = Math.sin(pitch), c = Math.cos(pitch); if (pitch > 0) P.set(0, h * c + 0.125 * s, 0.125 - 0.125 * c + h * s); else P.set(0, h * c - 0.072 * s, -0.072 + 0.072 * c + h * s) }
const local = (b: THREE.Bone, parent: THREE.Quaternion, own: THREE.Quaternion) => { b.quaternion.copy(parent).invert().multiply(own) }

export function soften(b: Record<string, THREE.Bone>) {
  for (let i = 0; i < 2; i++) {
    const S = i ? 'R' : 'L', h = b[`hand${S}`]!.quaternion
    b[`shoulder${S}`]!.quaternion.copy(I).slerp(b[`arm${S}`]!.quaternion, 0.5); b[`elbow${S}`]!.quaternion.copy(I).slerp(b[`fore${S}`]!.quaternion, 0.5)
    b[`hip${S}`]!.quaternion.copy(I).slerp(b[`leg${S}`]!.quaternion, 0.5); b[`knee${S}`]!.quaternion.copy(I).slerp(b[`shin${S}`]!.quaternion, 0.5)
    // The same turn has two spellings. Only the short one leaves the sleeve whole.
    const a = clamp(h.w < 0 ? Math.atan2(-h.y, -h.w) : Math.atan2(h.y, h.w), -0.95, 0.95); b[`twist${S}`]!.quaternion.set(0, Math.sin(a * 0.5), 0, Math.cos(a * 0.5))
  }
}
