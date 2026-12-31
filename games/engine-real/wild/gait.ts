import { FORE_AIR, FORE_OVER, FORE_SOLE, HIND_SOLE, HIND_AIR, HIND_OVER, OVER, TRUNK, airSpot, read, ring, type AirSpot, type Bones2 } from './bound'
import type { Quaternion, Vector3 } from 'three'
import type { Hold } from './carried'
import { Fall } from './fall'
import { reach as snap, type Bite } from './jaws'
import { maul, type Clutch, type Maul } from './maul'
import { End, Swing, given, ride, way } from './weight'
import { COUNT, LEG, Rig, SKELETON, TOE, bone, newFrame, newPose, type Bone, type Frame } from './bones'
import { Mood, Spring, clamp, lerp, smooth, wrap, type Going, type Play } from './poses'
import type { Gait, GaitDials, Pose, Species, Stand, V3, Zone } from './types'

// How a hoofed animal walks, trots, gallops, leaps, stops and turns. Nothing is recorded. The place comes from outside
// (Stand), the feet follow: a hoof stays where it stands until its leg lifts it, and lands where the hip will be.
//
// Where the numbers come from. h = leg length, Fr = v * v / (9.81 * h).
//  Walk: stride = 2.4 * h * Fr^0.34, the rule of Alexander and Jayes 1983 (J. Zool. 201, 135), factors from memory. A stag at 1.2 m/s: 1.29 m.
//  Trot: preferred speed 1.09 * M^0.222 = 3.4 m/s and 3.35 * M^-0.130 = 1.72 strides/s for 170 kg, Heglund and Taylor 1988 (J. Exp. Biol. 138, 301).
//  Gallop: a 170 kg pony changes at 5 m/s; strides/s grow only by a tenth when the speed doubles (same paper). Feet turn round the body (hind left, right, fore right, left).
//  Ground time: walk 0.70 to 0.58 and trot 0.50 to 0.36 from horses; round gallop 23 % of the stride in the middle of 89 species, Biancardi and Minetti 2012 (J. Exp. Biol. 215, 4144).
//  In the gallop a foot stays on the ground for a way of 0.86 leg lengths at any speed [estimated]; so a faster animal is in the air for longer and its trunk stays high.
//  Not found for red deer itself: stride length, ground time, joint angles. Those are estimates.

/** Seconds of one kick with a hind leg. */ const KICK = 0.46
const G = 9.81, TAU = Math.PI * 2, PHONE = 1 / 30, cyc = (x: number) => x - Math.round(x)
/** Quickest turn of a pastern, in heights of the heel a second: 18 degrees in a sixtieth. */
const FOLD = 19.8
export type Name = 'walk' | 'trot' | 'gallop'
/** Moment in the stride at which each foot lands: left hind, right hind, left fore, right fore. */
const LANDS: Record<Name | 'leap', readonly number[]> = { walk: [0, 0.5, 0.23, 0.73], trot: [0, 0.5, 0.52, 0.02], gallop: [0, 0.09, 0.57, 0.46], leap: [0, 0.04, 0.58, 0.5] }
/** A bear rolls: both feet of a side go nearly together, also when it hurries. It does not trot. */
const ROLL: typeof LANDS = { walk: [0, 0.5, 0.17, 0.67], trot: [0, 0.5, 0.2, 0.7], gallop: [0, 0.12, 0.58, 0.45], leap: [0, 0.05, 0.58, 0.48] }
const NAMES = ['walk', 'trot', 'gallop'] as const
/** Poses a second in the tables for far bodies. */
const FILM = 15
const blend = (o: Float32Array, p: Float32Array, q: Float32Array, k: number) => { for (let a = 0; a < COUNT * 7; a += 7) { const f = p[a]! * q[a]! + p[a + 1]! * q[a + 1]! + p[a + 2]! * q[a + 2]! + p[a + 3]! * q[a + 3]! < 0 ? -k : k, g = 1 - k, x = p[a]! * g + q[a]! * f, y = p[a + 1]! * g + q[a + 1]! * f, z = p[a + 2]! * g + q[a + 2]! * f, w = p[a + 3]! * g + q[a + 3]! * f, l = 1 / Math.hypot(x, y, z, w); o[a] = x * l; o[a + 1] = y * l; o[a + 2] = z * l; o[a + 3] = w * l; for (let j = 4; j < 7; j++) o[a + j] = lerp(p[a + j]!, q[a + j]!, k) } }
const froude = (v: number, h: number) => v * v / (G * h)
export const strideOf = (n: Name, v: number, h: number) => { const f = Math.max(froude(v, h), 0.004); return n === 'walk' ? h * 2.4 * f ** 0.34 : n === 'trot' ? h * 1.86 * f ** 0.4 : Math.max(v, 0.5) / (2 * (Math.max(v, 0.5) / 5.5) ** 0.14) * (h / 1.05) }
export const dutyOf = (n: Name, v: number, h: number) => { const f = froude(v, h); return n === 'walk' ? lerp(0.69, 0.56, clamp(f / 0.55)) : n === 'trot' ? lerp(0.44, 0.33, clamp((f - 0.34) / 2.3)) : clamp(0.86 * h / strideOf('gallop', v, h), 0.16, 0.36) }

/** Out of the stand into flight, second after second: how far hips and shoulders go down and up. */
const PUSH_H = [[0, 0], [0.05, -0.04], [0.17, -0.15], [0.22, -0.13], [0.40, 0.05], [0.62, 0.03], [0.85, 0]] as const, PUSH_F = [[0, 0], [0.09, -0.05], [0.14, -0.045], [0.36, 0.13], [0.6, 0.07], [0.85, 0]] as const
const along = (l: readonly (readonly [number, number])[], t: number) => { for (let i = 1; i < l.length; i++) if (t < l[i]![0]) { const [a, x] = l[i - 1]!, [b, y] = l[i]!; return lerp(x, y, smooth((t - a) / (b - a))) } return 0 }
/** A thing that lies across the way: metres to its middle, its top over the ground, half its thickness. */
export interface Bar { far: number; top: number; half: number }
interface Foot { /** Slides over the ground, seconds until it throws up earth again. */ drag: boolean; dust: number; /** Came down from the leap that is still going on. */ down: boolean; gx: number; gz: number; s0: number; hi: number; hop: boolean; hold: boolean; x: number; y: number; z: number; yaw: number; fx: number; fy: number; fz: number; fyaw: number; air: boolean; ph: number; s: number; d: number; roll: number; roll0: number; tilt: number; load: number; late: number; own: number; rate: number; ly: number; T: number; ax: number; az: number; /** By key poses: how much, elbow, how much the hoof follows its joint; what the start differs from the keys. */ key: number; elbow: number; ride: number; kz: number; ky: number; /** This way through the air belongs to the leap; at which part of it this fore hoof is over the trunk. */ leaps: boolean; over: number; /** No two steps are alike: how high, how far, how hard and long this one is, -1 to 1. */ n1: number; n2: number; n3: number; /** What it carries against the mean of its pair; how much of its way through the air is that of walk and trot. */ push: number; /** Share of its push that is given. */ sum: number; wk: number }
const foot = (): Foot => ({ drag: false, dust: 0, down: false, gx: 0, gz: 0, s0: 0, hi: 1.35, hop: false, hold: false, x: 0, y: 0, z: 0, yaw: 0, fx: 0, fy: 0, fz: 0, fyaw: 0, air: false, ph: 0, s: 0, d: 0, roll: 0, roll0: 0, tilt: 0, load: 0.5, late: 0, own: 0, rate: 2, ly: 0, T: 0.3, ax: 0, az: 0, key: 0, elbow: 0, ride: 0, kz: 0, ky: 0, leaps: false, over: 0.6, n1: 0, n2: 0, n3: 0, push: 0.5, sum: 0, wk: 0 })

export class Walker implements Gait {
  readonly rig: Rig; readonly mood: Mood; readonly frame: Frame; readonly pose: Pose = newPose()
  private readonly feet: [Foot, Foot, Foot, Foot] = [foot(), foot(), foot(), foot()]
  /** Called when a hoof takes weight: which leg, where, how fast the animal is. */
  onStep: ((leg: number, x: number, z: number, speed: number) => void) | null = null
  /** Tells what lies across the way ahead: place, direction, how far to look. Without it nobody leaps. */
  bars: ((x: number, z: number, dx: number, dz: number, far: number) => Bar | null) | null = null
  /** It leaps at a man: laid over the gait. size: metres of the world for one of its own. */ leaps: { m: Maul; t: number; size: number; clutch: Clutch | null } | null = null
  private readonly inside = (v: Vector3) => { const z = this.leaps!.size, dx = v.x / z - this.lx, dz = v.z / z - this.lz, s = Math.sin(this.yaw), c = Math.cos(this.yaw); return v.set(dx * c - dz * s, v.y / z - this.y0, dx * s + dz * c) }
  /** Its teeth are in something. */ bite: Bite | null = null; /** Somebody hangs at its hind quarters: how hard, plus on its left. */ private readonly drag = new Spring()
  name: Name = 'walk'; private readonly lands: typeof LANDS
  private ph: number; private v = 0; private w = 0; private a = 0; private x = 0; private z = 0; private yaw = 0; private y0 = 0
  private lx = 0; private lz = 0; private lyaw = 0; private fresh = true; private go = false; private D = 0.7; private SL = 1; private rate = 1
  /** How far the drawn body stands beside the place it was given: it turns on its hind legs and gets up before it runs. */
  private ox = 0; private oz = 0
  private yH = 0; private yF = 0; private pH = 0; private pF = 0; private uH = 0; private uF = 0; private dH = 0; private dF = 0; private gH = 0; private gF = 0
  private trot = 0; private run = 0; private walk = 1; private burst = 9; private rear = new Spring(); private squat = new Spring(); private bank = new Spring(); private bendF = new Spring(); private bendH = new Spring(); private sway = new Spring(); private tiltRoll = new Spring(); private legZ = [0, 0, 0, 0]; /** Hip or point of the shoulder of each leg under the body, [forward, up]. */ private readonly joint: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]]; private readonly hindLen: Bones2; private readonly foreLen: Bones2; private readonly slopes: [number, number]; private readonly leapt = new Spring(); /** The first bound of a flight is on. */ private readonly kicks = new Spring(); private leapU = 9; private rideH = 0; private rideF = 0
  private over: { far: number; top: number; half: number; x: number; z: number; H: number; T: number; done: boolean; goAt: number; /** Strides until the push. */ left: number } | null = null; private high = 0; private time = 0; private lead = 0; private highF = 0; private highH = 0
  /** Hips and shoulder line as the feet throw them up and gravity takes them down. */ private readonly H = new End(); private readonly F = new End(); private readonly wave = { y: 0, d: 0 }; private readonly wave2 = { y: 0, d: 0 }
  private readonly rollH = new Swing(); private readonly rollF = new Swing(); private readonly turnH = new Swing(); private readonly turnF = new Swing(); private readonly side = new Swing(); private readonly surge = new Swing(); private live = 0; private midY = 0; private midV = 0; private offY = 0; private offV = 0; private settle = 2; /** How far each end is beside its calm height while its feet come down and go. */ private endH = 0; private endF = 0; private offH = 0; private offF = 0
  /** Tells apart the steps; `even`: every stride the same, for tables. */ even = false; private vary = 0; private die = 1
  private rnd() { if (this.even) return 0; this.die = (Math.imul(this.die, 1103515245) + 12345) >>> 0; return ((this.die >>> 8) & 0xffff) / 32768 - 1 }
  /** How many times a hoof had to wait or let go because the ground was out of reach. */
  waits = 0
  private readonly mix = { walk: new Spring(1), trot: new Spring(), gallop: new Spring() }; private beat = 0; private soft = 0; private pawing = false; private dt = 0;  private tH = 0; private tF = 0; private tempo = 0; private hot = false; private mH = 0; private mF = 0; private spring = false; private kick = false; private brake = 0; private limp = -1; private fall: Fall | null = null; private hitFrom: { x: number; y: number; z: number } | null = null
  private readonly going: Going = { v: 0, push: 0, turn: 0, phase: 0, rate: 0, walk: 1, trot: 0, run: 0, accF: 0, accH: 0, hip: 0, rootY: 1.02, groundAhead: 0, settled: true, leap: 0 }
  private ground: (x: number, z: number) => number = () => 0; private act: Stand['act'] = 'still'; private readonly h: number; private vF = 0; private vH = 0; 
  constructor(readonly dials: GaitDials, rest: readonly Bone[] = SKELETON, readonly seed = 1) { this.rig = new Rig(rest); this.rig.wrist = dials.wrist ?? 9; this.rig.sole = !!dials.sole; this.lands = dials.order === 'roll' ? ROLL : LANDS; this.frame = newFrame(rest); { const b = dials.build ?? null, at = (n: string) => this.rig.at[bone(n)]!; this.mood = b ? new Mood(seed, b, at('neck1').distanceTo(at('head'))) : new Mood(seed) } this.die = (seed * 7919 + 17) >>> 0; this.h = this.rig.k.h; this.ph = this.mood.dice(); const k = this.rig.k, r = this.rig.rest, p = (i: number) => { const a = r[i]!.at, b = r[i + 1]!.at; return [Math.hypot(a[1] - b[1], a[2] - b[2]), Math.atan2(b[2] - a[2], a[1] - b[1])] as const }, h3 = p(LEG[0]! + 3), f4 = p(LEG[2]! + 4); const heel = (a: string, b: string): Partial<Bones2> => { const p = r[bone(a)]!.at, q = r[bone(b)]!.at; return dials.sole ? { sole: [p[1] - q[1], p[2] - q[2]] } : {} }; this.hindLen = { a: k.femur, b: k.tibia, c: k.meta, past: h3[0], ...heel('cannonHL', 'hoofHL') }; this.foreLen = { a: k.humer, b: k.radius, c: k.cannon, past: f4[0], ...heel('cannonFL', 'hoofFL') }; this.slopes = [h3[1], f4[1]]; for (let i = 0; i < 4; i++) { const j = r[LEG[i]! + (i < 2 ? 0 : 1)]!.at; this.joint[i] = [j[2], j[1]] } }

  start(at: Stand) { this.fresh = true; this.x = this.lx = at.x; this.z = this.lz = at.z; this.yaw = this.lyaw = at.yaw; this.ox = this.oz = 0; this.fall = null; this.limp = -1 }
  /** Small acts on call: shake off a fly, stamp, scrape, call. */
  play(p: Play) { this.mood.ask(p) }
  /** A hit: a flinch at once; what comes after is up to `act` ('hurt', then 'fall'). from: where the shot came from. */
  struck(zone: Zone, from?: { x: number; y: number; z: number }) { this.mood.struck(); if (zone === 'leg') this.limp = 2 + Math.floor(this.mood.dice() * 2); if (from) this.hitFrom = { x: from.x, y: from.y, z: from.z } }

  /** Base of a leg: where the hoof stands under the body. In the space of the body. */
  private base(i: number, out: [number, number]) {
    const hoof = this.rig.rest[LEG[i]! + (i < 2 ? 4 : 5)]!.at, m = clamp(this.v), k = this.rig.k, sole = this.dials.sole, narrow = lerp(1, this.dials.track ?? 0.62, m) * lerp(1, 0.75, this.run), mood = this.mood, sg = i % 2 ? -1 : 1
    out[0] = hoof[0] * narrow; out[1] = lerp(hoof[2] + TOE[2], i < 2 ? k.hip[2] + (sole ? sole[0] : 0.035) : k.blade[2] + (sole ? sole[1] : lerp(0.11, 0.04, this.run)), m)
    if (i > 1) { out[0] += sg * mood.wide; const lead = mood.first; out[1] += mood.split * (i === lead ? 0.17 : -0.14) } else if (mood.split) out[1] += mood.split * (i === mood.first - 2 ? 0.1 : -0.06)
    if (i < 2 && this.tall > 0.02) { out[0] = hoof[0] + sg * (0.17 + this.stance[i]!); out[1] = k.hip[2] + (sole ? sole[0] : 0) + 0.11 + this.stance[i + 2]! }
    const L = mood.lying; if (i < 2 && L > 0) out[1] += 0.22 * smooth(L / 0.2)
    return out
  }
  private readonly b2: [number, number] = [0, 0]
  /** Feet that belong to an animal at rest are a little uneven, never like a table. */
  private uneven(i: number) { const s = Math.sin(this.seed * 12.9898 + i * 78.233) * 43758.5453; return (s - Math.floor(s) - 0.5) }

  private loose(i: number) { return this.uneven(i) * 0.08 + (i < 2 ? (i ? 1 : -1) * (this.uneven(20) > 0 ? 0.1 : -0.1) : (i === 3 ? 1 : -1) * (this.uneven(21) > 0 ? 0.085 : -0.085)) }

  step(dt: number, at: Stand, ground: (x: number, z: number) => number): Pose {
    this.pose.down = 0; let n = Math.max(1, Math.ceil(dt / PHONE - 0.01)); if (n > 6) n = 1
    if (n === 1) return this.one(Math.min(dt, 0.1), at, ground)
    const x0 = this.lx, z0 = this.lz, y0 = this.lyaw, part = this.part; part.speed = at.speed; part.way = at.way; part.act = at.act; part.since = at.since; part.fear = at.fear; part.look = at.look; part.pulled = at.pulled; part.kick = at.kick; part.brace = at.brace; part.tall = at.tall; part.swat = at.swat; part.swing = at.swing; let down = 0
    for (let i = 1; i <= n; i++) { const k = i / n; part.x = lerp(x0, at.x, k); part.z = lerp(z0, at.z, k); part.yaw = y0 + wrap(at.yaw - y0) * k; this.one(dt / n, part, ground); down |= this.pose.down }
    this.pose.down = down; return this.pose
  }
  /** Metres from its middle to the root of the neck, and from there to its teeth. */
  get arm() { const r = this.rig, n = r.at[bone('neck1')]!, h = r.at[bone('head')]!; return [n.z, n.distanceTo(h) + (this.dials.build?.mouth?.[2] ?? 0)] as const }
  private readonly part: Stand = { x: 0, z: 0, yaw: 0, speed: 0, way: 0, act: 'still', since: 0, fear: 0, look: NaN }

  private pulled = 0; private drag0 = false; private kickT: number | undefined
  private one(dt: number, at: Stand, ground: (x: number, z: number) => number): Pose {
    this.pulled = at.pulled ?? 0; this.kickT = at.kick
    this.ground = ground; this.dt = dt; const { rig, frame: f, feet, mood, h } = this, k = rig.k
    const mx = at.x - this.lx, mz = at.z - this.lz; if (mx * mx + mz * mz > 2.25 && !this.fall?.moved) this.start(at)
    if (this.fall) return this.lies(dt, at)
    // Seen for the first time when it lies already: it stands for a moment, unseen, and lies() makes up for the time.
    if (this.fresh && at.act === 'fall') { const up: Stand = { ...at, act: 'still', speed: 0, fear: 0, look: NaN }; for (let i = 0; i < 20; i++) this.one(1 / 60, up, ground) }
    // What the place does: speed, push, turning.
    const s0 = Math.sin(at.yaw), c0 = Math.cos(at.yaw), first = this.fresh, vRaw = first ? at.speed : (mx * s0 + mz * c0) / Math.max(dt, 1e-4), wRaw = first ? 0 : wrap(at.yaw - this.lyaw) / Math.max(dt, 1e-4)
    if (first) { this.v = vRaw; this.a = 0; this.w = 0 } const e1 = 1 - Math.exp(-dt * 22), v1 = this.v + (vRaw - this.v) * e1; this.a += ((v1 - this.v) / Math.max(dt, 1e-4) - this.a) * (1 - Math.exp(-dt * 12)); this.v = v1; this.w += (wRaw - this.w) * e1
    const v = Math.max(0, this.v), w = this.w; this.lx = at.x; this.lz = at.z; this.lyaw = at.yaw; this.yaw = at.yaw
    // Startled: told by the act, by fear, or by a turn no calm animal makes. The act alone is not enough, a way that starts slowly calls itself a walk at first.
    const hot = at.act === 'run' || at.fear > 0.6 || Math.abs(w) > 2.4, stirs = at.act === 'run' || v > 0.3 || Math.abs(w) > 1.1; if (hot && stirs && at.act !== 'fall' && at.act !== 'hurt') { if (!this.hot && v < 2.6 && this.name !== 'gallop') { this.burst = 0; this.spring = this.kick = true } this.hot = true } else if (!hot) this.hot = false
    if (at.act !== this.act) { if (at.act === 'fall') { this.act = 'fall'; if (!first) { this.fall = new Fall(this.pose, rig, { vx: s0 * v + 0, vz: c0 * v, yaw: at.yaw, w, side: this.sideOfFall(at), seed: this.seed, horns: this.dials.horns, build: this.dials.build, dragged: Math.abs(this.drag.x) > 0.3 }); this.fall.place(at.x, ground(at.x, at.z), at.z); return this.lies(dt, at) } } this.act = at.act }
    this.burst += dt; const flight = this.hot && this.burst < 2.2, wheel = flight && this.burst < 1.3 && Math.abs(w) > 1.1 && v < 3.2
    // Turning on the hind legs: the middle of the body swings round the hips. Who still lies gets up first.
    const s1 = Math.sin(this.yaw), c1 = Math.cos(this.yaw), L = mood.lying
    if (wheel) { this.ox += c1 * w * 0.5 * dt; this.oz -= s1 * w * 0.5 * dt } if (L > 0.12) { this.ox -= mx; this.oz -= mz }
    const o = Math.hypot(this.ox, this.oz), max = L > 0 ? 3 : 0.6; if (o > 1e-5) { const c = clamp((wheel || L > 0.12 ? 0 : Math.min(o * 3, 2.2) * dt) / o), t = Math.min(1 - c, max / o); this.ox *= t; this.oz *= t }
    this.x = at.x + this.ox; this.z = at.z + this.oz; this.y0 = ground(at.x, at.z)
    // ---- Gait
    const fr = froude(v, h), up = this.dials.run / 5.4
    if (flight && !first) this.name = 'gallop'; else if (this.over && !this.over.done) this.name = 'gallop'; else if (this.name === 'walk') { if (fr > 0.5 * (this.dials.trot / 2.3) ** 2) this.name = 'trot' } else if (this.name === 'trot') { if (fr < 0.34) this.name = 'walk'; else if (fr > 2.85 * up * up) this.name = 'gallop' } else if (fr < 2 * up * up) this.name = fr < 0.4 ? 'walk' : 'trot'
    const name = this.name, lands = this.lands[name === 'gallop' && (flight || this.over) ? 'leap' : name], ease = first ? 1 : 1 - Math.exp(-7 * dt)
    this.D += ((flight && this.burst < 0.7 ? 0.41 : dutyOf(name, v, h) * (name === 'gallop' ? this.dials.ground ?? 1 : 1)) - this.D) * ease; this.SL += (strideOf(name, v, h) * this.dials.stride * (this.dials.steps?.[NAMES.indexOf(name)] ?? 1) * (1 + 0.035 * this.vary) * (1 - clamp(Math.abs(this.drag.x)) * (0.3 - 0.16 * this.vary)) - this.SL) * (first ? 1 : 1 - Math.exp(-9 * dt)); if (first) for (const n of NAMES) { this.mix[n].x = name === n ? 1 : 0; this.mix[n].v = 0 } this.walk = this.mix.walk.to(name === 'walk' ? 1 : 0, 10, dt); this.trot = this.mix.trot.to(name === 'trot' ? 1 : 0, 10, dt); this.run = this.mix.gallop.to(name === 'gallop' ? 1 : 0, 10, dt)
    const D = this.D, SL = this.SL, was = this.go, busy = L > 0.02; this.go = !busy && v > (was ? 0.07 : 0.12); const go = this.go; let rate = go ? v / SL : 0
    if (first) { this.yH = k.hip[1]; this.begin(v, lands) }
    if (go && !was && !first) this.wake(lands, flight)
    // ---- Leap over what lies across the way
    rate = this.leap(dt, v, rate)
    if (wheel && this.ph < 0.4) rate = Math.min(rate + 0.6, Math.max(0, 0.36 - this.ph) / 0.1)
    else if (flight && this.burst < 0.7 && !this.spring) rate = Math.max(rate, 1.75)
    this.ph = (this.ph + rate * dt) % 1; this.rate = rate
    // The trunk has its own count that follows the feet: when they hurry or wait, its sway changes softly.
    if (first) { this.beat = this.ph; this.tempo = rate } this.tempo += (rate + 7 * cyc(this.ph - this.beat) - this.tempo) * (1 - Math.exp(-dt * 16)); this.beat += this.tempo * dt
    // ---- Feet
    const hung = this.pulled ? (this.pulled > 0 ? 0 : 1) : -1, skids = this.brace.to(at.brace ?? 0, 9, dt) > 0.35; if (this.hung >= 0 && hung !== this.hung) this.free(this.hung); this.hung = hung; if (!skids && this.skidding) for (let i = 0; i < 4; i++) this.free(i); if (skids && !this.skidding) for (const t of feet) { t.T = 0; t.drag = false; t.dust = 0 } this.skidding = skids
    if (vRaw < -0.7 && !first && !skids && !this.backs) for (const [i, t] of feet.entries()) { if (!t.air) this.lift(t, 0.5); t.ph = 0.5; t.hop = false; t.rate = 0.5 / (i < 2 ? 0.3 : 0.23) } this.backs = vRaw < -0.7
    const lying = this.lies0(L), air = +feet[0].air + +feet[1].air + +feet[2].air + +feet[3].air
    for (let i = 0; i < 4; i++) {
      const t = feet[i]!, l = f.legs[i]!, hind = i < 2, Di = (i === this.limp ? 0.72 : 1) * D * (1 + 0.03 * t.n3); l.knee = 0; if (i === hung || skids || i === this.claws || (this.kicking && i === this.kicks0)) continue; t.own = 0
      if (t.late < 0) t.late = 0
      const want = cyc(this.ph - lands[i]! - t.ph)
      if (go && !t.air && !hind && this.spring && flight && this.burst < 0.4) t.rate = this.burst < 0.1 ? 0 : Math.max(rate, 2.4); else if (go && t.air && !hind && this.spring && this.burst < 0.6) t.rate = Math.min((1 - t.d) / 0.5, Math.max(0, 0.86 - t.ph) / 0.1); else if (go) t.rate = t.air ? Math.max(rate * (1 + clamp(want * 6, -0.45, 0.8)), (1 - t.d) / (flight && this.burst < 1 ? 1.6 : 0.42)) : rate; if (go && t.air) t.rate = Math.min(t.rate, (1 - t.d) / 0.27)
      // While it wheels, a hind foot that is left beside the body hops after it.
      if (wheel && hind && !t.air && !feet[i ^ 1]!.air && Math.abs(this.localX(t.x, t.z) - this.base(i, this.b2)[0]) > 0.17) { this.lift(t, Di); t.hop = true } if (t.hop) t.rate = (1 - t.d) / 0.17
      if (go && t.air && !t.hop && !t.down && this.over && !this.over.done) { const B = this.over; if (hind ? this.time > -B.T / 2 && (t.leaps || B.top === 0) : B.top > 0 ? t.leaps && t.ride > 0 : this.time > -B.T * 0.9) { const rest = B.T / 2 + (B.top > 0 ? (hind ? 0.05 + 0.035 * i : 0.075 * (3 - i) - 2 * this.lead) : hind ? 0.1 + 0.03 * i : 0.034 * (3 - i) - 2 * this.lead) - this.time; t.rate = rest < dt * 1.5 ? (1.001 - t.ph) / dt : (1 - t.ph) / rest } }
      if (t.air || go) t.ph += t.rate * dt
      // Fore feet stay up as long as it wheels.
      if (wheel && !hind && t.air) { const top = lerp(t.d, 1, 0.8); if (t.ph - t.rate * dt <= top) t.ph = Math.min(t.ph, top) }
      // Not yet in reach: it waits just over the ground until the body has come down.
      if (go && t.air && t.ph >= 1 && l.far > 0.996) { if (!t.hold) this.waits++; t.hold = true; t.ph = 0.99 } else if (t.ph >= 1) t.hold = false
      let land = false; if (t.ph >= 1) { if (t.air) { land = true; t.ph = 1; this.fly(i, t, go, v, w, D * SL * (hind ? 0.5 : 0.48)); t.ph = 0 } else t.ph = go ? t.ph - 1 : 0.5 }
      const mate = feet[i ^ 1]!, base = this.base(i, this.b2), lz = this.localZ(t.x, t.z), stretched = !t.air && go && (((l.far > (name === 'gallop' ? 0.955 : 0.988)) && base[1] - lz > 0.12) || l.far > 1.001 || (Math.abs(this.localX(t.x, t.z) - base[0]) > 0.24 && !flight)) && (name === 'gallop' || !mate.air || mate.s > 0.8 || l.far > 1.002)

      if (stretched && t.ph < Di) t.ph = Di
      if (!t.air && !land && go && t.ph >= Di) this.lift(t, Di)
      if (!go && !t.air && !land && !busy && this.digs !== i && !(this.tall && !hind)) this.shuffle(i, t, dt, air)
      if (t.air && !land) this.fly(i, t, go, v, w, D * SL * (hind ? 0.5 : 0.48))
      else {
        if (land || t.air) { t.air = t.hop = false; t.sum = 0; t.n3 = this.rnd(); if (i === 0) this.vary = this.rnd(); if (hind && this.over?.done && !feet[i ^ 1]!.down) this.ph = lands[i]!; if (this.over && (!hind && this.over.top === 0 || (hind ? this.time > 0 : this.time > -this.over.T / 2))) t.down = true; t.y = ground(t.x, t.z); this.pose.down |= 1 << i; this.onStep?.(i, t.x, t.z, v); t.roll0 = t.roll }
        t.s = clamp(t.ph / Di); const roll1 = t.roll, late = go ? smooth((t.s - 0.6) / 0.4) : 0; t.roll = Math.max(late * lerp(0.75, 1, clamp(v / 2)), 0) + t.roll0 * (1 - smooth(t.s / 0.12)) * (go ? 1 : 0); if (!go && t.roll0) { t.roll0 *= Math.exp(-dt * 12); t.roll = t.roll0 } t.roll = roll1 + clamp(t.roll - roll1, -16 * dt, 16 * dt); t.hi = first ? 1.35 : Math.max(t.roll, roll1 + 19 * dt)
      }
    }
    // ---- What single fore legs do on their own: stamp, scrape. Then lying down.
    this.solo(dt); if (at.act === 'dig' && !go && !this.tall) this.dig(at.since); else if (this.digs >= 0) this.dig(-1); this.stands(at.tall ?? 0, v); if (hung >= 0) this.trail(hung, dt, mx, mz); if (at.kick !== undefined && at.kick < KICK) this.strike(at.kick, hung < 0 ? (this.uneven(3) > 0 ? 0 : 1) : 1 - hung); else this.kicking = 0; if (skids) this.skid(dt, v, w); this.claw(at.swat ?? 9, at.swing ?? 0, v)
    // ---- Trunk
    this.trunk(dt, v, w, go, first, lying); if (first) { mood.settle(at, this.going); this.trunk(dt, v, w, go, true, this.lies0(mood.lying)) }
    // ---- Head and all the rest
    const g = this.going; g.v = v; g.push = this.a; g.turn = w; g.phase = this.beat; g.rate = rate; g.walk = this.walk * clamp(v); g.trot = this.trot; g.run = this.run; g.settled = !go && air === 0; g.leap = this.leapt.x > 0.01 ? this.leapt.x * read(OVER, 5, this.leapU) : 0
    const reach = k.blade[2] + 0.65; g.rootY = rig.neckRoot.y || 1.02; g.groundAhead = ground(this.x + s1 * reach, this.z + c1 * reach) - this.y0
    { const was = this.slam.v; this.slam.to(0, 15, 0.3, dt); g.accF += clamp((this.slam.v - was) / dt, -60, 60) * 0.8 } mood.step(dt, at, g)
    this.fill(); if (this.digs < 0 && this.claws < 0) this.heave[0] = this.heave[1] = 0; for (let i = 0; i < 2; i++) this.heaved[i]! += (this.heave[i]! - this.heaved[i]!) * (1 - Math.exp(-dt * (this.claws < 0 ? 8 : 17))); f.bladeY -= this.heaved[0]! + this.slam.x; f.z += this.heaved[1]!; if (this.claws >= 0 || Math.abs(this.leans) > 0.001) { this.leans += ((this.claws < 0 ? 0 : -this.heave[0]!) - this.leans) * (1 - Math.exp(-dt * 14)); f.pitch += this.leans * 0.9; f.roll += this.leans * (this.claws === 2 ? -0.5 : 0.5) } if (this.tall > 0) this.upright(); this.fresh = false; const leaps = this.leaps; if (leaps) maul(f, k, leaps.m, leaps.t, leaps.size, leaps.clutch, this.inside)
    if (this.bite && this.bite.k > 0.001 && this.dials.build?.mouth) snap(rig, f, this.pose, this.bite, this.dials.build.mouth, this.lx, this.lz, this.y0, this.yaw); else rig.pose(f, this.pose)
    // A hoof that cannot reach the ground does not stand on it: one that just came down waits a moment longer, one at its end lets go.
    for (let i = 0; i < 4; i++) { const t = feet[i]!, l = f.legs[i]!; if (t.air || t.own || skids || leaps || l.knee > 0 || L > 0.4 || l.miss < 0.0015) continue; const early = t.s < 0.3, x = t.x, y = t.y, z = t.z, turned = t.yaw, roll = t.roll; this.waits++; this.lift(t, D); if (early) { t.ph = lerp(D, 1, 0.985); this.fly(i, t, go, v, w, D * SL * (i < 2 ? 0.5 : 0.48)); const far = Math.hypot(t.x - x, t.z - z); t.x = x; t.y = y; t.z = z; t.yaw = turned; t.roll = roll; if (far > 0.05) { this.lift(t, D); t.ph = D; t.hop = !(this.over && this.over.top > 0 && !this.over.done && this.time > -this.over.T / 2 - 0.4) } } this.pose.down &= ~(1 << i) }
    const b = this.pose.bones, q = this.pose.hoofs; this.rideH = f.hipY; this.rideF = f.bladeY
    for (let i = 0; i < 4; i++) { const t = feet[i]!, a = LEG[i]! * 7, j = a + (i < 2 ? 0 : 7); this.joint[i]![0] = b[j + 6]! - this.localZ(this.x, this.z); this.joint[i]![1] = b[j + 5]!; this.legZ[i] = b[a + 6]! - this.localZ(this.x, this.z); t.roll = f.legs[i]!.roll; const p = i * 4; q[p] = t.x; q[p + 1] = t.y; q[p + 2] = t.z; q[p + 3] = t.air || t.own > 0 || (this.skidding && t.drag) || f.legs[i]!.knee > 0 || (i < 2 && mood.lying > 0.46) ? 0 : 1 }
    return this.pose
  }
  private localZ(x: number, z: number) { return (x - this.lx) * Math.sin(this.yaw) + (z - this.lz) * Math.cos(this.yaw) - this.ox * Math.sin(this.yaw) - this.oz * Math.cos(this.yaw) }
  private localX(x: number, z: number) { return (x - this.x) * Math.cos(this.yaw) - (z - this.z) * Math.sin(this.yaw) }
  private lift(t: Foot, d: number) { t.air = true; t.n1 = this.rnd(); t.n2 = this.rnd(); t.s0 = t.y - this.ground(t.x, t.z) > 0.004 ? Math.max(0, this.frame.legs[this.feet.indexOf(t)]!.s) : 0; t.d = d; if (t.ph < d || t.ph > d + 0.1) t.ph = d; t.ax = this.localX(t.x, t.z); t.az = this.localZ(t.x, t.z); t.T = 0; t.fx = t.x; t.fy = t.y; t.fz = t.z; t.fyaw = t.yaw; t.roll0 = t.roll; t.late = 0; t.s = 0; t.ride = 0 }
  /** All four feet for an animal that comes into being: standing, or in the middle of a stride. */
  private begin(v: number, lands: readonly number[]) {
    const go = v > 0.12, s = Math.sin(this.yaw), c = Math.cos(this.yaw)
    this.feet.forEach((t, i) => {
      const b = this.base(i, this.b2), ph = (this.ph - lands[i]! + 2) % 1; let lz = b[1] + (go ? 0 : this.loose(i)); t.air = false; t.late = 0; t.roll0 = 0
      if (go) { const reach = this.D * this.SL * 0.5; t.ph = ph; lz += ph < this.D ? reach - ph * this.SL : lerp(-reach, reach, smooth((ph - this.D) / (1 - this.D))) } else t.ph = this.D * 0.5
      const lx = b[0] + (go ? 0 : this.uneven(i + 4) * 0.03); t.x = this.x + lx * c + lz * s; t.z = this.z - lx * s + lz * c; t.y = this.ground(t.x, t.z); t.yaw = this.yaw + (go ? 0 : (i % 2 ? -1 : 1) * 0.09); if (go && ph >= this.D) { this.lift(t, this.D); t.ph = ph; t.fx -= s * 0.01 }
    })
  }
  /** Out of the stand. */
  private wake(lands: readonly number[], flight: boolean) {
    // The hind foot that stands farther back goes first, the others follow in their order; so never more than two are up.
    const back = (i: number) => this.localZ(this.feet[i]!.x, this.feet[i]!.z) - this.base(i, this.b2)[1], i0 = back(0) < back(1) ? 0 : 1, D = this.D
    this.ph = (D * 0.96 + lands[i0]!) % 1; for (let i = 0; i < 4; i++) { const t = this.feet[i]!, p = (this.ph - lands[i]! + 1) % 1; if (!t.air) t.ph = p > D ? 0 : p }
    if (flight) { this.ph = 0.05; this.feet.forEach((t, i) => { if (!t.air) t.ph = i < 2 ? 0.05 - i * 0.03 : this.D * 0.72 }) }
  }
  /** Standing: a foot that is no longer where it belongs takes a small step of its own. */
  private shuffle(i: number, t: Foot, dt: number, air: number) {
    const b = this.base(i, this.b2), s = Math.sin(this.yaw), c = Math.cos(this.yaw), lx = b[0] + this.uneven(i + 4) * 0.03, lz = b[1] + this.loose(i), tx = this.x + lx * c + lz * s, tz = this.z - lx * s + lz * c, d = Math.hypot(tx - t.x, tz - t.z), hurry = Math.abs(this.w) > 0.15 || this.mood.lying > 0 || d > 0.3 || this.tall > 0
    const tol = hurry ? 0.07 : this.mood.split > 0.3 ? 0.13 : 0.17; t.late = d > tol || Math.abs(wrap(t.yaw - this.yaw)) > 0.5 ? t.late + dt * (d / 0.17) : 0
    if (t.late < (hurry ? 0.05 : 0.5 * (1 - clamp((d - 0.17) / 0.1))) + 0.2 * (this.uneven(i + 9) + 0.5)) return
    // One at a time, only the farthest; in a hurry its diagonal may go too.
    if (air > (hurry ? 1 : 0) || this.feet[i ^ 1]!.air || this.feet.some((q, j) => j !== i && q.late > t.late * 1.2)) return
    this.lift(t, 0.5); t.ph = 0.5; t.rate = 0.5 / (hurry ? 0.3 : 0.46)
  }
  private fly(i: number, t: Foot, go: boolean, v: number, w: number, reach: number) {
    const s = (t.s = clamp((t.ph - t.d) / (1 - t.d))), hind = i < 2, left = go ? Math.min((1 - t.ph) / Math.max(t.rate, 0.5), 1) : 0, b = this.base(i, this.b2); let lx: number, lz: number, tx: number, tz: number, yaw = this.yaw
    // Seen from the body the hoof swings from where it left to where it shall land. At both ends it moves back as fast as the ground does, so it neither drags nor stamps.
    const S = Math.sin(this.yaw), C = Math.cos(this.yaw), wx = b[0] + (go ? 0.008 * t.n1 : 0) + (go ? clamp(w * v * 0.004, -0.06, 0.06) - w * reach / Math.max(v, 1) * 0.5 * reach : this.uneven(i + 4) * 0.03), wz = b[1] + (go ? reach * (t.leaps ? (hind ? 0.9 : 0.62) : 1 + 0.045 * t.n2) + (this.a < 0 ? this.brake * (hind ? 0.2 : 0.13) : -Math.min(this.a * 0.008, 0.05)) : this.loose(i))
    let hx = wx, hz = wz; const curl = this.dials.curl?.[hind ? 1 : 0] ?? 1
    // Into the print of the fore foot of the same side, when that lies about where the hind foot would come down anyway.
    if (this.dials.prints && hind && go && s > 0.25 && this.run < 0.5) { const p = this.feet[i + 2]!, ahead = clamp(w * left, -0.5, 0.5), mid = this.yaw + ahead / 2, far = v * left, dx = (p.air ? p.fx : p.x) - this.x - Math.sin(mid) * far, dz = (p.air ? p.fz : p.z) - this.z - Math.cos(mid) * far, a = this.yaw + ahead, qx = dx * Math.cos(a) - dz * Math.sin(a), qz = dx * Math.sin(a) + dz * Math.cos(a), near = (1 - smooth((Math.hypot(qx - wx, qz - wz) - 0.16) / 0.14)) * (1 - this.run); hx = lerp(wx, qx, near); hz = lerp(wz, qz, near) }
    // The goal may move while the hoof is on its way, but never at a jerk.
    if (t.T === 0) { t.gx = wx; t.gz = wz } else { const k = 1 - Math.exp(-this.dt * (this.go ? 22 : 9)); t.gx += (hx - t.gx) * k; t.gz += (hz - t.gz) * k } lx = t.gx; lz = t.gz
    { const ahead = clamp(w * left, -0.5, 0.5), mid = this.yaw + ahead / 2, far = v * left; yaw = this.yaw + (go ? ahead : 0); tx = this.x + Math.sin(mid) * far + lx * Math.cos(yaw) + lz * Math.sin(yaw); tz = this.z + Math.cos(mid) * far - lx * Math.sin(yaw) + lz * Math.cos(yaw) }
    const T = Math.min((1 - t.d) / Math.max(t.rate, 0.5), 0.5); t.T = t.T ? t.T + (T - t.T) * 0.12 : T
    const e = smooth(s), gy = (t.ly = this.ground(tx, tz)), s2 = s * s, s3 = s2 * s, m0 = (s3 - 2 * s2 + s) * t.T, m1 = (s3 - s2) * t.T, vz0 = clamp(v - w * t.ax, -0.55 / t.T, 0.55 / t.T), vz1 = clamp(v - w * lx, -0.5 / t.T, 0.5 / t.T), px = lerp(t.ax, lx, e) - w * (m0 * t.az + m1 * lz), pz = lerp(t.az, lz, e) - m0 * vz0 - m1 * vz1
    t.key = go ? this.run * Math.max(smooth((v - 2.5) / 3), this.kicks.x) : 0; const spot = SPOT, j0 = this.joint[i]!; let kz = 0, heel = 0; const before = t.roll
    if (t.key > 0.001) {
      // By the key poses: the hoof travels under its own joint, starts where it stood and ends where it shall land.
      if (!t.ride) { const B = this.over; t.leaps = !!B && B.top > 0 && s < 0.4 && this.time + (1 - t.d) / clamp(this.rate, 1.4, 3) > -B.T / 2 - (hind ? -0.05 : 0.26) } const keys = this.dials.sole ? (hind ? HIND_SOLE : FORE_SOLE) : t.leaps ? (hind ? HIND_OVER : FORE_OVER) : hind ? HIND_AIR : FORE_AIR, len = hind ? this.hindLen : this.foreLen, slope = this.slopes[hind ? 0 : 1], toe = TIP, y0 = this.y0
      if (!t.ride) { airSpot(keys, 0, len, slope, toe, spot, t.roll0); t.kz = t.az - j0[0] - spot.z; t.ky = t.fy - y0 - j0[1] - spot.y; t.ride = 1; t.over = 0.6 }
      // However early it left the ground: folded furthest while it passes over the trunk, reaching for the ground only after.
      if (t.leaps && !hind && go) { const till = this.over ? -0.6 / Math.max(v, 3) - this.time : -1; if (till > 0 && left > till) t.over = clamp(1 - ((1 - s) * (left - till)) / left, 0.45, 0.85) } const sk = !t.leaps || hind ? s : s < t.over ? (0.6 * s) / t.over : 0.6 + (0.4 * (s - t.over)) / (1 - t.over)
      airSpot(keys, 1, len, slope, toe, spot, 0); const ez = lz - j0[0] - spot.z, ey = gy - y0 - j0[1] - spot.y, from = 1 - smooth(sk / 0.4), to = smooth((sk - 0.55) / 0.45); airSpot(keys, sk, len, slope, toe, spot); heel = this.heel(t, lerp(t.roll0, lerp(spot.roll * curl, 0, smooth((s - 0.8) / 0.2)), smooth(s / 0.22)), left); airSpot(keys, sk, len, slope, toe, spot, heel); kz = j0[0] + spot.z + t.kz * from + ez * to; spot.y = y0 + j0[1] + spot.y + t.ky * from + ey * (t.leaps ? smooth((sk - 0.86) / 0.14) : to); t.elbow = spot.elbow
    }
    const w8 = way(hind, this.trot / Math.max(this.trot + this.walk, 1e-3), s, WAY); t.wk = go && !t.hop ? smooth((v - 0.3) / 0.6) : 0; const mine = t.wk * (1 - t.key), pz1 = lerp(lerp(pz, lerp(t.az, lz, (w8.z + 1) / 2), mine), kz, t.key); t.x = this.x + px * C + pz1 * S; t.z = this.z - px * S + pz1 * C; t.yaw = t.fyaw + wrap(this.yaw + (this.tall && hind ? (i ? -0.26 : 0.26) : 0) - t.fyaw) * smooth(s * 1.2)
    // With the chest low over the grass a fore leg has little room, so the hoof is hardly picked up.
    const low = hind ? 0 : this.low() * clamp(2 - v / 0.8), slow = clamp(v / 1.1), lift = (1 - 0.35 * low) * (hind ? lerp(0.05, 0.085, slow) : lerp(0.055, 0.085, slow)) + clamp((v - 1.2) / 11) * (hind ? 0.28 : 0.27) + (hind ? 0 : 1.3 * this.rear.x), quick = clamp((v - 2) / 6), arc0 = lift * Math.sin(Math.PI * s ** (hind ? 0.75 + 0.2 * quick : 0.85 + 0.2 * quick)) ** (1 + 0.25 * quick), g = this.ground(t.x, t.z), arc = lerp(arc0, w8.h * (1 + 0.16 * t.n1) * (1 - 0.4 * low), t.wk)
    t.y = Math.max(lerp(t.fy, gy, e) + arc, g + arc * 0.7); if (t.key > 0.001) t.y = lerp(t.y, Math.max(spot.y, g + 0.012 * Math.sin(Math.PI * s)), t.key)
    // Over a trunk the hoof is folded away high enough to clear it.
    const B = this.over; if (B && B.top > 0) { const d = Math.abs((t.x - B.x) * Math.sin(this.yaw) + (t.z - B.z) * Math.cos(this.yaw)), n = smooth((hind ? 1.15 - d : 1.75 - d) / 0.95); if (n > 0) { const top = this.ground(B.x, B.z) + B.top + (hind ? 0.17 : 0.3); t.y += Math.max(0, top - t.y) * n * Math.sin(Math.PI * clamp(s * 1.04 - 0.02)) ** 0.35 } }
    const peak = (lerp(1.25, 1.75, clamp(v / 7)) + (hind ? 0 : 0.15) - 0.6 * low) * curl; t.roll = s < 0.35 ? lerp(t.roll0, peak, smooth(s / 0.35)) : lerp(peak, -0.1, smooth((s - 0.35) / 0.65)); if (t.wk) t.roll = lerp(t.roll, lerp(t.roll0, w8.roll * (w8.roll > 0 ? curl : 1) * (1 - 0.3 * low), smooth(s / 0.1)), t.wk); t.elbow = lerp(w8.elbow, t.elbow, t.key); if (t.key > 0.001) t.roll = lerp(t.roll, heel, t.key); if (go) t.roll = before + clamp(t.roll - before, -FOLD * this.dt, FOLD * this.dt); t.tilt = lerp(t.tilt, Math.atan2(this.ground(tx + Math.sin(yaw) * 0.09, tz + Math.cos(yaw) * 0.09) - gy, 0.09) * 0.9, smooth((s - 0.5) * 2) * 0.35)
  }
  /** A pastern folds and opens within a few pictures, never in one. It also knows how long it has to open again before the hoof lands. */
  private heel(t: Foot, to: number, left: number) { return clamp(Math.min(to, left * FOLD * 0.86 + 0.05), t.roll - FOLD * this.dt, t.roll + FOLD * this.dt) }
  /** Plans a leap: the stride is stretched or shortened so that the hind feet push off at the right place. Returns strides a second. */
  private leap(dt: number, v: number, rate: number): number {
    const S = Math.sin(this.yaw), C = Math.cos(this.yaw)
    if (!this.over && this.bars && v > 2.6) { const b = this.bars(this.x, this.z, S, C, v * 1.15 + 1); if (b && b.far > 0.6 && b.top > (this.hot ? 0.12 : this.dials.hop ?? 0.12)) { const H = clamp(b.top * 0.9 - 0.13, 0.14, 0.95); this.over = { ...b, x: this.x + S * b.far, z: this.z + C * b.far, H, T: 2 * Math.sqrt(2 * H / G), done: false, goAt: 0, left: 0 }; for (const t of this.feet) t.down = t.leaps = false } }
    // The first bound of a flight: down on the hocks, a push that stretches the hind legs, a short low flight.
    if (this.spring && !this.over && this.burst > 0.05 && this.burst < 1.2 && !(Math.abs(this.w) > 1.1 && v < 3.2) && this.ph < 0.45) {
      // It goes when the hind legs are nearly stretched, not before.
      const l = this.frame.legs; if (this.burst < 0.36 || (this.burst < 0.6 && l[0].far < 0.93 && l[1].far < 0.93)) return Math.max(0, 0.33 - this.ph) / 0.08
      this.spring = false; const H = 0.06, T = 2 * Math.sqrt(2 * H / G), d = Math.max(v, 1) * (T * 0.5 + 0.05); this.over = { far: d, top: 0, half: 0, x: this.x + S * d, z: this.z + C * d, H, T, done: false, goAt: 0, left: 0 } }
    const B = this.over; this.high = 0; if (!B) { this.highF = this.highH = 0; for (const t of this.feet) t.down = false; return rate }
    // Its own clock, pulled softly to the place of the trunk, so a change of speed never tears the flight.
    const d = (B.x - this.x) * S + (B.z - this.z) * C, real = -d / Math.max(v, 1), half = B.T / 2; if (!B.goAt) B.goAt = real; else B.goAt += dt * (B.top > 0 && Math.abs(B.goAt) > half ? clamp(1 + (real - B.goAt) * 8, 0.6, 1.5) : 1); const t = B.goAt
    // Up to the height of the stand a true throw; under it the legs gather or give way (10 cm) in one and a half times that time.
    const arc = (q: number) => { const a = Math.abs(q); if (a < 1) return 1 - q * q; const w = q > 0 ? 1 : 1.5, u = clamp((a - 1) / w); return -2 * w * (u ** 3 - 2 * u * u + u) }
    // The fore end rises first and comes down first.
    const lead = (this.lead = Math.min((B.top > 0 ? 0.5 : 0.42) / Math.max(v, 4), half * 0.4)); this.time = t; this.highF = B.H * arc((t + 2 * lead) / half); this.highH = B.H * arc(t / half); this.high = Math.max(0, B.H * arc((t + lead) / half))
    if (t > half * 2 + 0.02) { this.over = null; this.highF = this.highH = 0; return rate }
    // Hind feet leave the ground at 0.34 of the stride, fore feet land at 0.52: the flight lies between.
    const off = B.top > 0 ? this.D + 0.045 : 0.34, on = 0.5, wait = -t - half; if (Math.abs(t) <= half && !B.done && this.ph > off - 0.12 && this.ph < on + 0.1) { const need = (on - this.ph) / Math.max(half - t, 0.02); return clamp(need, 0.1, 3) }
    // How many strides are left is settled once, then each is a little longer or shorter: nobody waits in the middle of a step.
    if (wait > 0.02) { if (!B.left) { const need = off - this.ph; B.left = need + Math.max(need < 0.2 ? 1 : 0, Math.round(wait * rate - need)) } const r = clamp(B.left / wait, rate * 0.5, Math.max(rate * 1.7, 2.6)); B.left = Math.max(0.001, B.left - r * dt); return r }
    if (t > half) B.done = true
    return Math.max(rate, B.top > 0 ? 2.45 : 1.6)
  }
  private low() { return clamp((1.06 - this.yF) / 0.08) }
  private hung = -1; private readonly brace = new Spring(); private skidding = false; private backs = false; private kicking = 0; private kicks0 = 0; private readonly skids = [0, 0.55, 0.3, 0.8]
  /** Called while a paw slides over the ground. */ onSkid?: (x: number, z: number, speed: number) => void
  /** A foot goes back to its own work: it is picked up and set down where it belongs. */
  private free(i: number) { const t = this.feet[i]!; t.own = 0; if (t.air) return; this.lift(t, this.go ? this.D : 0.5); t.ph = t.d; t.rate = (1 - t.d) / 0.26 }
  /** The leg somebody has in his teeth: stretched out behind, off the ground, jerked to and fro. */
  private trail(i: number, dt: number, mx: number, mz: number) {
    const t = this.feet[i]!, s = Math.sin(this.yaw), c = Math.cos(this.yaw), b = this.base(i, this.b2), k = 1 - Math.exp(-dt * 13), p = this.beat * TAU, lx = b[0] * 1.15, lz = b[1] - 0.46 + 0.06 * Math.sin(p), gx = this.x + lx * c + lz * s, gz = this.z - lx * s + lz * c
    t.air = false; t.own = 1; t.x += mx; t.z += mz; t.x += (gx - t.x) * k; t.z += (gz - t.z) * k; t.y += (this.ground(t.x, t.z) + 0.05 + 0.04 * Math.sin(p + 1.3) - t.y) * k; t.yaw += wrap(this.yaw - t.yaw) * k; t.roll += (0.75 - t.roll) * k; t.s = 0.42; t.push = 0; t.ph = this.D
  }
  /** Strikes out backwards with one hind leg: drawn up, out, and down again. */
  private strike(q: number, i: number) {
    const t = this.feet[i]!, s = Math.sin(this.yaw), c = Math.cos(this.yaw), b = this.base(i, this.b2); if (!this.kicking) { this.kicks0 = i; t.air = false; t.fx = this.localX(t.x, t.z); t.fz = this.localZ(t.x, t.z); t.fy = t.y - this.ground(t.x, t.z) } this.kicking = 1
    const u = q / KICK, up = smooth(u / 0.3), out = smooth((u - 0.26) / 0.2), back = smooth((u - 0.52) / 0.48), z1 = b[1] + 0.02, lx = lerp(lerp(t.fx, b[0], up), b[0] * 1.35, out * (1 - back)), lz = lerp(lerp(lerp(t.fz, z1, up), b[1] - 0.86, out), b[1], back), y = lerp(lerp(lerp(t.fy, 0.34, up), 0.62, out), 0, back)
    t.x = this.x + lx * c + lz * s; t.z = this.z - lx * s + lz * c; t.y = this.ground(t.x, t.z) + Math.max(0, y); t.yaw = this.yaw; t.roll = lerp(lerp(1.2 * up, 0.5, out), 0, back); t.own = u < 0.98 ? 1 : 0; t.s = 0.5; t.push = 0; t.ph = 0
  }
  /** All four paws against it: they stand until the body has left them behind, slide after it, and jump ahead again one after the other. */
  private skid(dt: number, v: number, w: number) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), RATE = 1.5 + 0.28 * Math.min(v, 4), AIR = 0.3
    for (let i = 0; i < 4; i++) {
      const t = this.feet[i]!, hind = i < 2, b = this.base(i, this.b2), lx = b[0] * (hind ? 1.5 : 1.7), lz = b[1] + (hind ? 0.2 : 0.3), was = this.skids[i]!, u = (this.skids[i] = (was + RATE * dt * (v > 0.5 || Math.abs(w) > 0.6 ? 1 : 0)) % 1); t.air = false; t.own = 0; t.s = 0.3
      const gx = this.x + lx * c + lz * s, gz = this.z - lx * s + lz * c
      if (u < AIR) {
        if (was > u || !t.T) { t.fx = this.localX(t.x, t.z); t.fz = this.localZ(t.x, t.z); t.fy = t.y - this.ground(t.x, t.z); t.T = 1 } const e = smooth(u / AIR), far = clamp(v * 0.09, 0, 0.24), x = lerp(t.fx, lx, e), z = lerp(t.fz, lz + far, e)
        t.x = this.x + x * c + z * s; t.z = this.z - x * s + z * c; t.y = this.ground(t.x, t.z) + 0.09 * Math.sin(Math.PI * u / AIR); t.roll = 0.6 * Math.sin(Math.PI * u / AIR); t.own = 1; t.push = 0; continue
      }
      if (t.T) { t.T = 0; this.pose.down |= 1 << i; this.onSkid?.(t.x, t.z, v) }
      const dx = gx - t.x, dz = gz - t.z, d = Math.hypot(dx, dz), slack = 0.13; t.push = 0.5; t.roll *= Math.exp(-dt * 14); t.yaw += wrap(this.yaw - t.yaw) * (1 - Math.exp(-dt * 10)); t.drag = false
      if (d > slack) { const e = (d - slack) / d; t.x += dx * e; t.z += dz * e; t.drag = true; t.dust -= dt; if (t.dust < 0) { t.dust = 0.055; this.onSkid?.(t.x, t.z, Math.min(v, 5)) } } t.y = this.ground(t.x, t.z)
    }
  }
  /** A paw reaches out, hooks behind something on the ground and rolls it towards the body. since: seconds of the act, 2.6 of them a pull; below 0: the paw comes back. */ private digs = -1
  private dig(since: number) {
    const i = this.digs >= 0 ? this.digs : this.mood.first, t = this.feet[i]!, S = Math.sin(this.yaw), C = Math.cos(this.yaw); if (since < 0) { this.digs = -1; t.own = 0; this.lift(t, 0.5); t.ph = 0.5; t.rate = 0.5 / 0.4; return }
    if (this.digs < 0) { if (t.air || t.own) return; this.digs = i; t.fx = t.x; t.fz = t.z; t.fy = t.y } const p = (since % 2.6) / 2.6, a = smooth(p / 0.26), b = smooth((p - 0.27) / 0.12), c = smooth((p - 0.4) / 0.32), d = smooth((p - 0.76) / 0.24)
    const on = lerp(lerp(0.46 * a, 0.02, c), 0, d), up = lerp(lerp(lerp(0.4 * Math.sin((Math.PI / 2) * a), 0.26, b), 0.1 * (1 - c) + 0.05, c), 0, d), roll = lerp(lerp(0.35 * Math.sin(Math.PI * clamp(a * 1.1)), 0.85, b), 0, Math.max(d, c * 0.5)); t.x = t.fx + S * on; t.z = t.fz + C * on; t.y = this.ground(t.x, t.z) + up; t.roll += (roll - t.roll) * (1 - Math.exp(-this.dt * 14)); t.own = 1; t.s = 0.5; t.air = false; t.push = 0; this.heave[0] = 0.05 * a * (1 - d) + 0.05 * Math.sin(Math.PI * c); this.heave[1] = 0.05 * a * (1 - c) - 0.07 * Math.sin(Math.PI * clamp(c * 0.9 + 0.1 * a)) * (1 - d)
  }
  /** The trunk leans into the pull of the paw: down, forward. */ private readonly heave = [0, 0]; private readonly heaved = [0, 0]
  /** How far it stands up on its hind legs. */ private tall = 0; private sways = 0
  private stands(k: number, v: number) {
    const was = this.tall; this.tall = v > 0.4 ? 0 : clamp(k); if (!this.tall) { if (was) for (const i of [2, 3]) { const t = this.feet[i]!; t.own = 0; t.air = false; t.roll = t.roll0 = 0 } return } this.sways += this.dt
    // Both hands come down one after the other, with all the weight behind them.
    for (const i of [2, 3]) { const t = this.feet[i]!, end = i === this.mood.first ? 0.05 : 0.09; if (!was && t.air) { t.x = lerp(t.fx, t.x, t.s); t.z = lerp(t.fz, t.z, t.s) } t.air = false; t.own = this.tall > 0.003 + (end - 0.05) * 0.75 ? 1 : 0; t.y = this.ground(t.x, t.z); if (was > end && this.tall <= end) { const hard = clamp((was - this.tall) / Math.max(this.dt, 1e-4) / 2.4); this.pose.down |= 1 << i; this.slam.v += 0.35 + 0.65 * hard; this.onStep?.(i, t.x, t.z, 4.5 + 5 * hard) } }
    // Its weight goes over one foot, then the other is picked up and set down a little elsewhere.
    const s = this.sways, w = Math.sin(s * 1.75 + 0.8 * Math.sin(s * 0.53)); this.weight = Math.sign(w) * smooth(Math.abs(w) * 1.25); if (this.tall < 0.9) this.nextStep = s + 0.9
    else if (s > this.nextStep && Math.abs(w) > 0.86 && !this.feet[0].air && !this.feet[1].air) { const i = w > 0 ? 1 : 0, t = this.feet[i]!; this.stance[i] = this.rnd() * 0.035; this.stance[i + 2] = this.rnd() * 0.09; this.lift(t, 0.5); t.ph = 0.5; t.rate = 0.5 / 0.44; this.nextStep = s + 1.5 }
  }
  /** Feet of one that stands upright: how far each is beside its place. Which foot carries, 1 the left. Its fall onto the fore paws. */ private readonly stance = [0, 0, 0, 0]; private weight = 0; private nextStep = 0; private readonly slam = new Swing(); private leans = 0
  /** How far all that is loose on it hangs down. */ get sunk() { return this.fall ? 0 : smooth(this.tall / 0.85) }
  /** The fore paw that strikes, -1: none. */ private claws = -1
  /** One blow with a fore paw: up and out, down or across with the chest behind it, and back under the body. */
  private claw(u: number, how: number, v: number) {
    const LAST = 0.72; if (u >= LAST || !how || this.tall) { if (this.claws >= 0) { const i = this.claws; this.claws = -1; this.free(i) } return }
    const i = how > 0 ? 2 : 3, t = this.feet[i]!, sg = i === 2 ? 1 : -1, s = Math.sin(this.yaw), c = Math.cos(this.yaw), b = this.base(i, this.b2), high = Math.abs(how) > 1.5 ? 1 : 0
    if (this.claws !== i) { if (this.claws >= 0) this.free(this.claws); this.claws = i; t.air = false; t.fx = this.localX(t.x, t.z); t.fz = this.localZ(t.x, t.z); t.fy = t.y - this.ground(t.x, t.z); this.struckDown = false }
    const up = smooth(u / 0.2), hit = smooth((u - 0.19) / 0.1), back = smooth((u - 0.34) / (LAST - 0.34)), lx = lerp(lerp(lerp(t.fx, b[0] + sg * 0.24, up), b[0] - sg * (high ? 0.26 : 0.06), hit), b[0], back), lz = lerp(lerp(lerp(t.fz, b[1] + (high ? 0.42 : 0.3), up), b[1] + (high ? 0.62 : 0.44), hit), b[1] - 0.06, back), y = high ? lerp(lerp(lerp(t.fy, 1.16, up), 0.86, hit), 0, back) : lerp(lerp(t.fy, 0.62, up), 0.004, hit)
    t.x = this.x + lx * c + lz * s; t.z = this.z - lx * s + lz * c; t.y = this.ground(t.x, t.z) + Math.max(0, y); t.yaw = this.yaw; t.roll = lerp(lerp(0.9 * up, high ? 0.15 : 0.25, hit), 0, back); t.own = 1; t.s = 0.5; t.push = 0; t.ph = 0
    this.heave[0] = -(high ? 0.3 : 0.11) * up * (1 - (high ? 0.4 : 1) * hit) * (1 - back) + (high ? 0 : 0.07 * hit * (1 - back)); this.heave[1] = (high ? 0.12 : 0.05) * hit * (1 - back)
    if (!high && hit > 0.92 && back < 0.8) { if (!this.struckDown) { this.struckDown = true; this.onStep?.(i, t.x, t.z, 8) } this.onSkid?.(t.x, t.z, 2.4) } void v
  }
  private struckDown = false
  /** The trunk swings up round the hips as one piece, the hips over the feet; the hands hang before the breast. */
  private upright() {
    const f = this.frame, k = this.rig.k, T = this.tall, turn = 1.3 * T, C = Math.cos(turn), S = Math.sin(turn), dy = k.blade[1] - k.hip[1], dz = k.blade[2] - k.hip[2], deep = Math.sin(Math.PI * clamp(T * 1.15)), e = smooth(T / 0.3), side = (this.heavy += (this.weight - this.heavy) * (1 - Math.exp(-this.dt * 3.2))) * T, late = this.arms.to(side, 5.5, 0.35, this.dt), rock = 0.05 * side, looks = 0.2 * Math.sin(this.sways * 0.83 + 0.6) * T
    const hipY = lerp(f.hipY, 0.9 + 0.012 * Math.sin(this.sways * 3.5), e) - 0.07 * deep, hipZ = k.hip[2] + f.z * (1 - e) + 0.03 * e - 0.05 * deep; f.hipY = hipY; f.bladeY = lerp(f.bladeY, hipY + dy * C + dz * S, smooth(T / 0.06)); f.z = lerp(f.z, hipZ + dz * C - dy * S - k.blade[2], smooth(T / 0.06)); f.pitch = lerp(f.pitch, turn - 0.16 * T, e); f.hipPitch = lerp(f.hipPitch, turn + 0.14 * T, e); f.sink *= 1 - e; f.x += 0.12 * side; f.roll -= 0.1 * side; f.hipRoll += 0.085 * side; f.yaw += looks
    const m = this.mood; f.neckUp = lerp(m.up, 0.84 + 0.35 * (m.up - 0.3), e); f.throat[1] += 0.05 * e; f.throat[2] -= 0.13 * e; f.headYaw += looks * 1.4; f.headPitch = lerp(m.nose, clamp(m.nose, -0.42, 0.3) + 0.1 * Math.sin(this.sways * 0.9) + 0.03 * Math.sin(this.sways * 13) * smooth(Math.sin(this.sways * 1.3) * 2), e) + 0.349; f.belly[1] -= 0.03 * T
    for (const i of [2, 3]) {
      const l = f.legs[i]!, sg = i === 2 ? 1 : -1, q = smooth((T - (i === m.first ? 0 : 0.03)) / 0.16), P = this.rig.rest[LEG[i]! + 1]!.at, py = P[1] - k.blade[1], pz = P[2] - k.blade[2], sy = f.bladeY + py * C + pz * S, sz = f.z + k.blade[2] + pz * C - py * S, loose = 0.09 * (side - late)
      l.x = lerp(l.x, sg * 0.33 + 0.12 * side - loose, q); l.y = lerp(l.y, sy - 1.02 + 0.02 * sg * side, q); l.z = lerp(l.z, sz + 0.12 + sg * 0.05 * late, q); l.roll = lerp(l.roll, 1.3, q); l.up = Math.max(l.up, q * 0.5); l.s = q > 0 ? 0.5 : l.s; l.load *= 1 - q; l.tilt *= 1 - q; l.key = 0
    }
    for (const i of [0, 1]) { const l = f.legs[i]!; l.load = lerp(l.load, clamp(0.5 + (i ? -0.4 : 0.4) * side), e); l.out = lerp(l.out, 0.42, e) } void rock
  }
  private heavy = 0; private readonly arms = new Swing()
  /** Stamping and scraping with a fore foot, and the folding of the fore legs when it lies down. */
  private solo(dt: number) {
    const m = this.mood, i = m.first === 2 ? 3 : 2, t = this.feet[i]!, S = Math.sin(this.yaw), C = Math.cos(this.yaw)
    if ((m.play === 'stamp' || m.play === 'scrape') && !this.go && m.lying === 0) {
      // It begins once that hoof stands.
      if (!this.pawing) { m.playT = 0; if (t.air) return; this.pawing = true; t.fx = t.x; t.fz = t.z; t.fy = t.y }
      const p = m.playT
      let up = 0, on = 0, roll = 0
      if (m.play === 'stamp') { const a = clamp(p / 0.34), b = clamp((p - 0.38) / 0.1); up = lerp(0.2, 0.07, this.low()) * smooth(a) * (1 - b * b); on = 0.03 * smooth(a) * (1 - b); roll = lerp(1.35, 0.7, this.low()) * smooth(a) * (1 - smooth(b * 1.2)); if (p > 0.48 && p - dt <= 0.48) { this.pose.down |= 1 << i; this.onStep?.(i, t.x, t.z, 2) } }
      else {
        // Reaches out, hits the ground, drags back, four times.
        const n = Math.min(3, Math.floor(p / 0.78)), q = p < 3.12 ? (p / 0.78) % 1 : 1, reach = 0.2, back = -0.24, end = p >= 3.12 ? smooth((p - 3.12) / 0.36) : 0, z0 = n === 0 ? 0 : back
        const fore = q < 0.45 ? lerp(z0, reach, smooth(q / 0.45)) : lerp(reach, back, smooth((q - 0.45) / 0.55)); on = end ? lerp(back, 0, end) : fore; up = end ? 0.09 * Math.sin(Math.PI * end) : q < 0.45 ? 0.17 * Math.sin(Math.PI * (q / 0.45) ** 0.8) : 0.004; roll = end ? 0.9 * Math.sin(Math.PI * end) + 0.55 * (1 - end) : q < 0.45 ? lerp(n ? 0.55 : 0, 1.25, Math.sin(Math.PI * (q / 0.45))) * (1 - smooth((q - 0.36) / 0.09) * 0.8) : lerp(0.15, 0.55, smooth((q - 0.45) / 0.55))
        if (q > 0.45 && ((q - dt / 0.78) <= 0.45)) this.onStep?.(i, t.x, t.z, 1)
      }
      t.x = t.fx + S * on; t.z = t.fz + C * on; t.y = this.ground(t.x, t.z) + up; t.roll = Math.max(0, roll); t.own = up > 0.002 || Math.abs(on) > 0.002 ? 1 : 0; t.s = clamp(up * 3, 0, 0.5)
    } else this.pawing = false
    // Called away in the middle of it: the hoof that is up comes down in a step, it does not stand in the air.
    if (m.lying === 0) for (let j = 2; j < 4; j++) { const q = this.feet[j]!; if (!q.air && !q.own && this.digs !== j && !this.tall && q.y - this.ground(q.x, q.z) > 0.004) { this.lift(q, this.go ? this.D : 0.5); q.ph = q.d; q.rate = (1 - q.d) / 0.4 } }
  }
  /** Heights and places while lying down, all from one number. */
  private lies0(L: number) { return L <= 0 ? null : { F: lerp(this.rig.k.blade[1], 0.83, smooth((L - 0.1) / 0.32)) - 0.27 * smooth((L - 0.55) / 0.42), H: lerp(this.rig.k.hip[1], 0.275, smooth((L - 0.42) / 0.44)), roll: smooth((L - 0.6) / 0.36), back: -0.16 * smooth((L - 0.42) / 0.5) } }

  private trunk(dt: number, v: number, w: number, go: boolean, first: boolean, lying: { F: number; H: number; roll: number; back: number } | null) {
    const { rig, feet, mood, frame: f } = this, k = rig.k, m = clamp(v), s = Math.sin(this.yaw), c = Math.cos(this.yaw), D = this.D, SL = this.SL
    const at = (z: number, x = 0) => this.ground(this.x + s * z + c * x, this.z + c * z - s * x), lie = (z: number) => (at(z - 0.5) + at(z) + at(z + 0.5)) / 3
    // How high both ends may ride: as high as the legs that stand reach, over the whole step, so nothing has to snap down at the end of it.
    const far = go ? D * SL * 0.5 : 0
    const low = (i: number) => {
      let y = 1e9
      for (let j = i; j < i + 2; j++) {
        const t = feet[j]!; if (t.own || (t.air && !go)) continue; const b = this.base(j, this.b2), z0 = this.legZ[j]! || (i ? k.blade[2] : k.hip[2]), end = b[1] - far
        // A foot in the air: the body must already be low enough for the place where it is going to land.
        if (t.air) { y = Math.min(y, t.ly + rig.top(j, b[1] + far - z0, 0, false, f.pitch) + 0.3 * (1 - smooth(t.s * 2.3)), t.ly + rig.top(j, end - z0, 0, true, f.pitch) + 0.3 * (1 - smooth(t.s * 1.6))); continue }
        const lz = this.localZ(t.x, t.z), gy = t.y, dx = this.localX(t.x, t.z) - (j % 2 ? -1 : 1) * (i ? k.blade[0] : k.hip[0])
        y = Math.min(y, gy + rig.top(j, Math.min(lz, end) - z0, dx, go, f.pitch), gy + rig.top(j, Math.max(lz, Math.min(b[1] + far, lz)) - z0, dx, false, f.pitch))
      }
      return y
    }
    const gy = (j: number) => { const t = feet[j]!; return t.air ? lerp(t.fy, this.ground(t.x, t.z), t.s) : t.own ? this.ground(t.x, t.z) : t.y }, gH = (gy(0) + gy(1)) / 2, gF = (gy(2) + gy(3)) / 2, lH = lie(k.hip[2]), lF = lie(k.blade[2]), soft = 0.004 * m + 0.004 * this.trot
    // How high it rides changes slowly, only the ground under the feet at once: what goes up and down with every step comes from the push of the feet.
    let oH = Math.min(k.hip[1] - 0.012 * m, low(0) - soft - gH - this.endH), oF = Math.min(k.blade[1] - 0.012 * m, low(2) - soft - gF - this.endF); if (first || lying) { this.offH = oH; this.offF = oF } else { const e = (d: number) => 1 - Math.exp(-dt * (go ? (d < -0.06 ? 14 : 3.2) : 9)); oH = this.offH += (oH - this.offH) * e(oH - this.offH); oF = this.offF += (oF - this.offF) * e(oF - this.offF) }
    let wH = gH + oH - mood.dropH - this.squat.x, wF = gF + oF - mood.dropF
    if (lying) { wH = Math.min(wH, gH + lying.H); wF = Math.min(wF, gF + lying.F) } else { wH = Math.max(wH, lH + 0.72); wF = Math.max(wF, lF + 0.8) } wH -= lH; wF -= lF
    // Down at once, up without haste: a foot that lets go must not make the trunk hop.
    if (!first) { const slow = 1 - Math.exp(-dt * (lying ? 30 : 9)); if (wH > this.mH) wH = this.mH + (wH - this.mH) * slow; if (wF > this.mF) wF = this.mF + (wF - this.mF) * slow } this.mH = wH; this.mF = wF
    // A spring of the animal's own weight carries it over the lie of the land.
    const K = this.dials.spring * lerp(1, 0.55, lying ? 1 : 0), cc = 2 * Math.sqrt(K); if (first) { this.gH = wH; this.gF = wF; this.dH = this.dF = 0 }
    const n = Math.max(1, Math.ceil(dt * 90)), hh = dt / n; for (let i = 0; i < n; i++) { this.dH += ((wH - this.gH) * K - this.dH * cc) * hh; this.gH += this.dH * hh; this.dF += ((wF - this.gF) * K - this.dF * cc) * hh; this.gF += this.dF * hh }
    this.soft += ((this.over || this.burst < 1.9 ? 1 : 0) - this.soft) * (first ? 1 : 1 - Math.exp(-dt * 6))
    const p = this.beat, B = this.over, kw = this.kicks.to(this.kick || (B && B.top === 0) ? 1 : 0, this.kick ? 30 : 10, dt), bw = this.leapt.to(B && B.top > 0 && this.time > -B.T * 1.05 && this.time < B.T * 0.72 ? 1 : 0, 14, dt), u = B && B.top > 0 ? (this.leapU = this.time / (B.T / 2)) : (this.leapU += dt * 3), big = this.run * clamp(v / 2) * lerp(0.75, 1, clamp((v - 5) / 5)), quiet = 1 - Math.max(bw, clamp(kw))
    this.carry(dt, v, go, first, quiet)
    // Wheeling round: the fore end comes up while the hind feet stay. Stopping and starting: the rump sinks.
    const wheel = this.hot && this.burst < 1.3 && Math.abs(w) > 1.1 && v < 3.2, rear = this.rear.to(wheel ? 0.17 : 0, wheel ? 13 : 9, dt); this.brake += (clamp((-this.a - 2) / 3.5) * clamp(v / 2) - this.brake) * (1 - Math.exp(-dt * 9)); this.squat.to(this.a < 0 ? 0.17 * this.brake : clamp((this.a - 1.6) * 0.018, 0, 0.08), 9, dt)
    // Muscle and tendon pass on no harder push than this: whatever asks for more is caught up a moment later.
    const eH = this.gH + lH + this.highH + bw * read(OVER, 3, u) + (this.kick ? along(PUSH_H, this.burst) : 0), eF = this.gF + lF + this.highF + bw * read(OVER, 4, u) + rear + (this.kick && !wheel ? along(PUSH_F, this.burst) : 0), MOST = (B ? 40 : this.kick && this.burst < 0.6 ? 24 : 16) * dt; if (this.burst > 0.9) this.kick = false; if (first) { this.tH = this.pH = eH; this.tF = this.pF = eF; this.uH = this.uF = this.vH = this.vF = 0 }
    this.uH += clamp((eH - this.tH) / Math.max(dt, 1e-4) + (eH - this.pH - this.uH * dt) * 11 - this.uH, -MOST, MOST); this.uF += clamp((eF - this.tF) / Math.max(dt, 1e-4) + (eF - this.pF - this.uF * dt) * 11 - this.uF, -MOST, MOST); this.tH = eH; this.tF = eF; this.pH += this.uH * dt; this.pF += this.uF * dt
    // Whatever the plan says: with all four feet up the middle of the trunk only falls. What that differs from the plan is taken back over the feet.
    const mid = (this.pH + this.H.y + this.pF + this.F.y) / 2, vm = (mid - this.midY) / Math.max(dt, 1e-4), am = (vm - this.midV) / Math.max(dt, 1e-4), up4 = feet[0].air && feet[1].air && feet[2].air && feet[3].air; this.midY = mid; this.midV = vm
    if (first || lying || this.settle > 0) { this.offY = this.offV = 0; this.settle = first ? 2 : this.settle - 1 } else { const e = up4 ? (B && B.top > 0 ? 3 : 2) + 2 * clamp((Math.abs(at(0.5, 0) - at(-0.5, 0)) - 0.2) * 10) : 15; this.offV += ((up4 ? clamp(-G - am, -80, 80) : 0) - e * e * this.offY - 2 * e * this.offV) * dt; this.offY = clamp(this.offY + this.offV * dt, -0.12, 0.12) }
    const yH = this.pH + this.H.y + this.offY, yF = this.pF + this.F.y + this.offY, vH = (yH - this.yH) / Math.max(dt, 1e-4), vF = (yF - this.yF) / Math.max(dt, 1e-4)
    if (first) { this.vH = this.vF = 0 } else { this.going.accH = clamp((vH - this.vH) / dt, -60, 60); this.going.accF = clamp((vF - this.vF) / dt, -60, 60); this.vH = vH; this.vF = vF } if (first) { this.going.accH = this.going.accF = 0 } this.yH = yH; this.yF = yF
    // ---- Angles. Gallop: the back rounds as the hind legs come forward and stretches as they push.
    const bend0 = big * quiet * (1 + 0.08 * this.vary) * (this.dials.flex ?? 1) / 57.2958, twice = Math.cos(2 * TAU * p) * m * quiet, tuck = twice * (0.04 * this.walk + 0.03 * this.trot) + ring(TRUNK, 2, p) * bend0 + bw * read(OVER, 1, u) / 57.2958, rise = -0.014 * twice * (this.walk + this.trot) + ring(TRUNK, 3, p) * bend0 + bw * read(OVER, 2, u) / 57.2958, tilt = Math.atan2(yF - yH - (k.blade[1] - k.hip[1]), k.blade[2] - k.hip[2])
    f.pitch = tilt * 1.0 + rise + mood.flinch * -0.08; f.hipPitch = tilt * lerp(0.9, 0.6, this.run) + tuck + mood.flinch * 0.12 + (lying ? 0.1 * lying.roll : 0) + this.squat.x * 0.9
    const lean = this.bank.to(clamp(-w * v / G, -0.55, 0.55) * 0.42, 6, dt), side = this.tiltRoll.to(clamp(Math.atan2(at(-0.05, 0.22) - at(-0.05, -0.22), 0.44), -0.4, 0.4) * 0.3, 6, dt), sit = lying ? lying.roll * mood.haunch : 0
    const sw = this.dials.sway ?? 1, W = m * this.walk * sw, R = this.run * clamp(v / 2), T = this.trot * m * sw
    const [a, b, c1, d] = feet, on1 = this.live, zz = (t: Foot) => this.localZ(t.x, t.z), span = Math.max(0.3, D * SL)
    // The side that is not carried sinks; hips and shoulders go forward with the foot that is in front; the body leans over the foot that carries.
    const rH = this.rollH.to(on1 * (a.push - b.push) * (0.078 * W + 0.03 * T + 0.012 * R), 17, 0.5, dt), rF = this.rollF.to(on1 * (c1.push - d.push) * (0.065 * W + 0.02 * T + 0.012 * R), 17, 0.5, dt), tH = this.turnH.to(-on1 * clamp((zz(a) - zz(b)) / span, -1.3, 1.3) * (0.1 * W + 0.055 * T + 0.03 * R), 24, 0.7, dt), tF = this.turnF.to(-on1 * clamp((zz(c1) - zz(d)) / span, -1.3, 1.3) * (0.06 * W + 0.035 * T + 0.02 * R), 24, 0.7, dt)
    f.hipRoll = lean + side + rH - sit * 0.5 + mood.twist * -0.6 - mood.lean * 1.1; f.roll = lean + side + rF - sit * 0.1 + mood.twist
    // The back bends into the turn, chest first.
    const bend = clamp(w * lerp(0.2, 0.09, clamp(v / 6)), -0.3, 0.3); f.yaw = this.bendF.to(bend, 8, dt) + tF; f.hipYaw = this.bendH.to(-bend * 0.75, 6, dt) + tH + sit * 0.12
    this.going.hip = tH + rH; let shove = 0; for (let i = 0; i < 4; i++) { const t = feet[i]!; if (!t.air) shove += t.push * (i < 2 ? 0.43 : 0.57) * (0.7 * (t.s - 0.5) + (i < 2 ? 0.05 : -0.04)) } this.surge.to(0, 4, 0.7, dt, clamp(shove, -0.6, 0.6) * G * on1)
    // Sideways over the feet that stand.
    let sx = 0, on = 0; for (let i = 0; i < 4; i++) if (!feet[i]!.air && !feet[i]!.own) { sx += this.localX(feet[i]!.x, feet[i]!.z); on++ } this.sway.to(go ? 0 : on ? clamp(sx / on * 0.75, -0.06, 0.06) * (lying ? 1 - lying.roll : 1) : 0, 6, dt)
    const lx = this.ox * c - this.oz * s, lz = this.ox * s + this.oz * c; f.x = lx + this.sway.x + mood.lean + this.side.to(on1 * ((a.push - b.push) * 0.43 + (c1.push - d.push) * 0.57) * (0.026 * W + 0.006 * T), 13, 0.6, dt) + sit * 0.05; f.z = lz + this.surge.x + (lying ? lying.back : 0) - clamp(this.squat.x, 0, 0.1) * 0.35 * Math.sign(this.a || 1) - mood.grazing * 0.02
    f.hipY = yH - this.y0; f.bladeY = yF - this.y0; f.sink = mood.sink
    // Who has somebody hanging at the thigh sinks there, leans to him and is drawn round.
    if (this.pulled && !this.drag0) this.drag.v += 12 * this.pulled; this.drag0 = this.pulled !== 0; const drag = this.drag.to(this.pulled, 6, dt); if (Math.abs(drag) > 0.001) { const a = Math.abs(drag); f.hipY -= 0.2 * a; f.hipRoll -= 0.2 * drag; f.hipYaw -= 0.2 * drag; f.hipPitch += 0.12 * a; f.x += 0.05 * drag; if (this.kicking) { const u = Math.sin(Math.PI * clamp((this.kickT ?? 9) / KICK)); f.hipY += 0.1 * u; f.hipPitch -= 0.14 * u } }
    // Dragged along: low behind, the weight against it.
    const br = this.brace.x; if (br > 0.01) { f.hipY -= 0.3 * br; f.bladeY -= 0.16 * br; f.z -= 0.12 * br; f.hipPitch += 0.24 * br }
  }
  /** What the feet carry now and what that does to both ends of the trunk. */
  private carry(dt: number, v: number, go: boolean, first: boolean, quiet: number) {
    const { D, feet, H, F, wave: h, wave2: f } = this, T = 1 / Math.max(this.rate, 0.4), q = 0.37 * this.walk, calm = clamp((v / 1.15) ** 2) * this.walk + this.trot + this.run; this.live += ((go ? 1 : 0) - this.live) * (first ? 1 : 1 - Math.exp(-dt * 10))
    for (let i = 0; i < 4; i++) { const t = feet[i]!; const to = t.air ? (t.sum > 0.75 ? 1 : 0) : given(t.s, q); t.push = t.own ? 0 : go ? (to > 0 && !first ? (Math.max(0, to - t.sum) * (1 + 0.07 * t.n3 * (1 - 0.6 * this.run))) / (2 * Math.max(this.rate, 0.4) * dt) : 0) : t.air ? 0 : 0.5; t.sum = t.air ? 0 : to }
    const [a, b, c, d] = feet, sH = a.push + b.push, sF = c.push + d.push; h.y = h.d = f.y = f.d = 0; const x0 = { y: 0, d: 0 }, x1 = { y: 0, d: 0 }, y0 = { y: 0, d: 0 }, y1 = { y: 0, d: 0 }
    for (const n of NAMES) { const m = n === 'walk' ? this.walk : n === 'trot' ? this.trot : this.run; if (m < 0.01) continue; const l = this.lands[n === 'gallop' && (this.over || (this.hot && this.burst < 2.2)) ? 'leap' : n], qn = n === 'walk' ? 0.37 : 0, k = n === 'walk' ? m * calm : m; ride(this.ph, l[0]!, l[1]!, D, qn, h, k); ride(this.ph, l[2]!, l[3]!, D, qn, f, k); for (const e of [0, 2]) { const o = e ? x1 : x0; ride(l[e]!, l[e]!, l[e + 1]!, D, qn, o, k / 2); ride(l[e + 1]! + D, l[e]!, l[e + 1]!, D, qn, o, k / 2); const r = e ? y1 : y0; ride(l[e]!, l[2 - e]!, l[3 - e]!, D, qn, r, k / 2); ride(l[e + 1]! + D, l[2 - e]!, l[3 - e]!, D, qn, r, k / 2) } }
    const X = 0.15, s = G * T * T * this.live * quiet * this.dials.bounce, e = G * T * this.live * quiet * this.dials.bounce, on = calm * this.live * quiet, pH = 1 + on * ((1 - X) * sH + X * sF - 1), pF = 1 + on * ((1 - X) * sF + X * sH - 1), stand = 1 - this.live * quiet
    const hH = clamp(sH) * this.live * quiet + stand, hF = clamp(sF) * this.live * quiet + stand, tH = s * ((1 - X) * h.y + X * f.y), tF = s * ((1 - X) * f.y + X * h.y), wH = e * ((1 - X) * h.d + X * f.d), wF = e * ((1 - X) * f.d + X * h.d)
    { const k = first ? 1 : 1 - Math.exp(-dt * 5); this.endH += (s * ((1 - X) * x0.y + X * y0.y) - this.endH) * k; this.endF += (s * ((1 - X) * x1.y + X * y1.y) - this.endF) * k }
    if (first) { H.y = tH; H.v = wH; F.y = tF; F.v = wF } else { const stiff = clamp(3.4 / (D * T), 9, 42); H.step(pH, hH, tH, wH, stiff, dt); F.step(pF, hF, tF, wF, stiff, dt) }
  }
  /** Where a folded leg is going to stand once the animal is up. */
  private under(i: number, t: Foot) { const b = this.base(i, this.b2), x = b[0] + this.uneven(i + 4) * 0.04, z = b[1] + this.loose(i), s = Math.sin(this.yaw), c = Math.cos(this.yaw); t.x = this.x + x * c + z * s; t.z = this.z - x * s + z * c; t.y = this.ground(t.x, t.z); t.yaw = this.yaw + (i % 2 ? -0.08 : 0.08) }
  /** Hands feet and mood to the rig. */
  private fill() {
    const { frame: f, mood: m, feet } = this, L = m.lying, c = Math.cos(this.yaw), s = Math.sin(this.yaw); let stand = 0; for (const u of feet) if (!u.air && !u.own) stand++
    for (let i = 0; i < 4; i++) {
      const t = feet[i]!, l = f.legs[i]!, sg = i % 2 ? -1 : 1, hind = i < 2, dx = t.x - this.lx, dz = t.z - this.lz
      l.x = dx * c - dz * s; l.z = dx * s + dz * c; l.y = t.y - this.y0; l.up = t.air ? Math.max(0, t.y - this.ground(t.x, t.z)) : 0; l.yaw = clamp(wrap(t.yaw - this.yaw), -0.6, 0.6) + (this.dials.sole ? sg * (hind ? 0.1 : -0.16) : 0); l.roll = t.roll; l.hi = t.hi; l.tilt = t.tilt; l.s = t.air ? Math.max(t.s, t.s0) : t.own ? t.s : -1; l.fold = clamp(this.v / 8) + 4 * clamp(this.rear.x, 0, 0.2) + (this.over ? 0.5 * clamp(this.high * 5) : 0); l.out = hind ? 0.12 : 0.02; l.knee = 0; l.key = t.air ? Math.max(t.key, t.wk) : 0; l.elbow = t.elbow; if (t.air && t.key > 0.001) { l.y += t.key * smooth(t.s / 0.3) * (1 - smooth((t.s - 0.7) / 0.3)) * (hind ? f.hipY - this.rideH : f.bladeY - this.rideF) }
      const carry = (this.go ? t.push : t.air || t.own ? 0 : stand > 3 ? 0.5 : 0.75) * (hind ? 0.43 : 0.57); t.load += (carry - t.load) * (1 - Math.exp(-this.dt * (this.go ? 42 : 12))); l.load = t.load
      if (L <= 0) continue
      if (hind) {
        // The rump goes down on one haunch: both hind hoofs come out on the other side.
        const q = smooth((L - 0.46) / 0.42), under = (i === 0) === (m.haunch > 0); if (q <= 0) continue
        const zx = -m.haunch * (under ? 0.05 : 0.3), zz = (under ? -0.33 : -0.4), g = this.ground(this.lx + zx * c + zz * s, this.lz - zx * s + zz * c) - this.y0
        const h = m.haunch, kx = under ? h * 0.07 : -h * 0.27, kz = under ? -0.70 : -0.72, gk = this.ground(this.lx + kx * c + kz * s, this.lz - kx * s + kz * c) - this.y0
        l.x = lerp(l.x, zx, q); l.z = lerp(l.z, zz, q); l.y = lerp(l.y, g + 0.012, q); l.yaw = lerp(l.yaw, under ? -h * 0.75 : -h * 0.12, q); l.roll = lerp(l.roll, 0.35, q); l.load = lerp(l.load, 0, q); l.knee = q; l.kx = kx; l.ky = gk + 0.05; l.kz = kz; l.out = lerp(l.out, under ? h * 1.1 : -h * 1.0, q); if (q > 0.98) this.under(i, t)
      } else {
        const a = (i === m.first ? 0.08 : 0.17), q = smooth((L - a) / 0.22), kz = 0.53 + 0.17 * smooth((L - 0.5) / 0.45), kx = sg * lerp(0.1, 0.13, L), g = this.ground(this.lx + kx * c + kz * s, this.lz - kx * s + kz * c) - this.y0
        l.knee = q; l.kx = kx; l.ky = g + 0.045; l.kz = kz; if (q > 0) { l.s = Math.min(0.5, q); l.fold = 0.3; const zz = lerp(l.z, kz - 0.36, q); l.z = zz; l.y = lerp(l.y, g + 0.05, q) + 0.13 * Math.sin(Math.PI * q); l.roll = lerp(l.roll, 1.4, q); l.load = 0 }
        if (q > 0.98) this.under(i, t)
      }
    }
    f.neckUp = m.up; f.neckLong = m.long; f.neckSide = m.side + f.yaw * 0.6 - (this.dials.sole ? this.side.x * 2.2 : 0); f.headYaw = m.headYaw + f.yaw * 0.5; f.headPitch = m.nose + 0.349; f.headRoll = m.headRoll; f.jaw = m.jaw; f.chew = m.chew; for (let i = 0; i < 4; i++) f.ears[i as 0] = m.ears[i as 0]; f.gazeYaw = m.gazeYaw; f.gazePitch = m.gazePitch; f.lids = m.lids; f.tailUp = m.tailUp; f.tailSide = m.tailSide; f.tailLag = m.tailLag
    for (let i = 0; i < 3; i++) { f.belly[i as 0] = m.belly[i as 0]; f.throat[i as 0] = m.throat[i as 0] }
  }
  // ---- The end
  private sideOfFall(at: Stand): 1 | -1 { if (at.side) return at.side; const h = this.hitFrom; if (!h) return this.mood.haunch; return (h.x - at.x) * Math.cos(at.yaw) - (h.z - at.z) * Math.sin(at.yaw) > 0 ? -1 : 1 }
  /** Somebody holds it, or null. size: metres of the world for one of its own. Says whether it lies there to be held. */
  held(h: Hold | null, size: number) { const F = this.fall; if (!F) return false; F.hold = h; F.size = size; return true }
  /** Middle and turn of the trunk of one that lies. */
  middle(at: Vector3, turn: Quaternion, size: number) { const F = this.fall; if (!F) return false; F.size = size; F.trunk(at, turn); return true }
  /** Everybody who has his teeth in it, see fall.ts. */ readonly fences = new Map<number, Float32Array>(); private fenced: Float32Array | null = null
  private lies(dt: number, at: Stand): Pose { const F = this.fall!; if (!this.fences.size) F.fence = null; else { let n = 0; for (const a of this.fences.values()) n += a.length; if (this.fenced?.length !== n) this.fenced = new Float32Array(n); n = 0; for (const a of this.fences.values()) { this.fenced.set(a, n); n += a.length } F.fence = this.fenced } if (at.act !== 'fall') { this.fall = null; this.start(at); return this.one(dt, at, this.ground) } for (let i = 0; i < 420 && !F.moved && !F.still && F.t < Math.min(at.since, 7) - 0.4; i++) F.step(1 / 60, this.ground, at, this.pose); F.step(dt, this.ground, at, this.pose); const q = this.pose.hoofs; for (let i = 0; i < 4; i++) q[i * 4 + 3] = 0; this.lx = at.x; this.lz = at.z; this.lyaw = at.yaw; return this.pose }

  /** The same movement without a memory, for baked and far bodies: level ground, the moment of the stride from the way walked, everything else from the seconds since the act began. Made once an act and speed, then only read. */
  sample(at: Stand, out: Pose): Pose {
    const moves = at.speed > 0.15 && at.act !== 'fall', tall = moves || at.act === 'fall' ? 0 : Math.round((at.tall ?? 0) * 8), key = moves ? `${at.act} ${Math.max(1, Math.round(at.speed * 2))}` : tall ? `tall ${tall}` : at.act; let t = this.tables.get(key); if (!t) this.tables.set(key, (t = this.record(at, moves, tall / 8)))
    let u: number; if (t.stride) u = (((at.way / t.stride) % 1) + 1) % 1 * t.rows.length; else if (at.act === 'lie' || at.act === 'fall') u = clamp(at.since * FILM, 0, t.rows.length - 1.001); else { const n = t.rows.length - 1, loop = 6 * FILM; u = Math.max(0, at.since * FILM); if (u >= n) u = n - loop + ((u - n) % loop) }
    const i = Math.floor(u), p = t.rows[i % t.rows.length]!, q = t.rows[(i + 1) % t.rows.length]!; blend(out.bones, p, q, u - i); for (let j = 0; j < 16; j++) out.hoofs[j] = j % 4 === 3 ? p[COUNT * 7 + j]! : lerp(p[COUNT * 7 + j]!, q[COUNT * 7 + j]!, u - i)
    // Hoofs are told in the world.
    const S = Math.sin(at.yaw), C = Math.cos(at.yaw); for (let j = 0; j < 16; j += 4) { const x = out.hoofs[j]!, z = out.hoofs[j + 2]!; out.hoofs[j] = at.x + x * C + z * S; out.hoofs[j + 2] = at.z - x * S + z * C }
    out.down = 0; return out
  }
  private readonly tables = new Map<string, { stride: number; rows: Float32Array[] }>()
  private record(at: Stand, moves: boolean, tall = 0) {
    const g = new Walker(this.dials, this.rig.rest, this.seed); g.even = true; const v = moves ? Math.max(1, Math.round(at.speed * 2)) / 2 : 0, flat = () => 0, s: Stand = { ...at, x: 0, z: 0, yaw: 0, look: NaN, since: 0, speed: v, tall, act: at.act === 'fall' ? 'alert' : at.act }, rows: Float32Array[] = []
    const go = (dt: number) => { s.z += v * dt; s.way += v * dt; s.since += dt; g.one(dt, s, flat) }, take = () => { const r = new Float32Array(COUNT * 7 + 16); r.set(g.pose.bones); r.set(g.pose.hoofs, COUNT * 7); for (let i = 0; i < 4; i++) r[COUNT * 7 + i * 4 + 2]! -= s.z; rows.push(r) }
    if (moves) {
      g.start(s); for (let i = 0; i < 240; i++) go(1 / 60); const N = 32, M = 5, k = 1 / Math.max(g.rate, 0.1) / N
      while (g.ph + g.rate / 60 < 1) go(1 / 60); go((1 - g.ph) / g.rate); for (let i = 0; i < N + M; i++) { take(); go(k / 2); go(k / 2) }
      // The end of the stride flows into its beginning.
      for (let i = 0; i < M; i++) blend(rows[i]!, rows[N + i]!, rows[i]!, i / M); rows.length = N; return { stride: g.SL, rows }
    }
    s.act = at.act === 'fall' || at.act === 'lie' ? 'still' : at.act; g.start(s); for (let i = 0; i < 60; i++) go(1 / 60); s.act = at.act; s.since = 0
    for (let i = 0; i <= 8 * FILM; i++) { take(); for (let j = 0; j < 4; j++) go(1 / FILM / 4) }
    if (at.act !== 'fall' && at.act !== 'lie') for (let i = 0; i <= FILM; i++) blend(rows[7 * FILM + i]!, rows[7 * FILM + i]!, rows[FILM + i]!, i / FILM)
    return { stride: 0, rows }
  }
  /** Metres of one stride in the table for this act and speed, 0 when it is told by time. */
  strideAt(at: Stand) { this.sample(at, SPARE); return this.tables.get(at.speed > 0.15 && at.act !== 'fall' ? `${at.act} ${Math.max(1, Math.round(at.speed * 2))}` : at.act)!.stride }
  /** Share of the stride that is over, for whoever goes on with a table. */
  get phase() { return this.ph }
  /** Breath, worn-out-ness and flinch for coat, nostrils and cold air. */
  get life() { return this.mood }
}
const WAY = { z: 0, h: 0, roll: 0, elbow: 0 }, SPARE = newPose(), SPOT: AirSpot = { z: 0, y: 0, roll: 0, elbow: 0 }, TIP: readonly [number, number] = [-TOE[1], TOE[2]]
export const gait = (s: Species, rest?: readonly Bone[], seed?: number): Walker => new Walker(s.gait, rest, seed)
export type { V3 }
