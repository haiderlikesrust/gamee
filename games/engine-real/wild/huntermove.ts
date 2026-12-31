import * as THREE from 'three'
import { angleDelta, clamp, lerp, smooth, TAU } from '../../engine/math'
import { handTurn } from '../hands'
import { Load, type Carrying } from './carried'
import type { Hunter } from './hunter'
import type { Grip } from './rifle'
import { BUTT, SCOPE } from './rifle'
import { pull, swing } from './maul'
import { PALM, type Handling } from './skinning'

// How the hunter moves. A foot that stands on the ground stays where it is in the world: heel, sole and ball roll over
// fixed places. The pelvis is carried by the legs: it sinks when a foot takes the weight, moves over the foot that stands
// and is lowest just after the step. Everything above hangs on it through springs, so that each step runs through the body.
// Angles: turn to his left, heel up and chin down are positive.

/** What a way of walking looks like at its own speed. */
interface Gait { v: number; /** Steps a second. */ cad: number; /** Share of a cycle a foot stands. */ duty: number; /** How much lower than standing straight. */ drop: number; /** Rise and fall, and in which part of a step he is lowest. */ amp: number; low: number; /** Sideways over the standing foot. */ side: number; list: number; twist: number; lean: number; /** Foot when it lands: below 0 heel first, above 0 ball first. */ strike: number; /** Heel when it leaves. */ off: number; clear: number; /** How high the ankle is thrown up behind. */ kick: number; width: number; /** How unevenly he comes forward. */ pulse: number }
const G = (v: number, cad: number, duty: number, drop: number, amp: number, low: number, side: number, list: number, twist: number, lean: number, strike: number, off: number, clear: number, kick: number, width: number, pulse: number): Gait => ({ v, cad, duty, drop, amp, low, side, list, twist, lean, strike, off, clear, kick, width, pulse })
export const GAITS = {
  stalk: G(0.5, 1.02, 0.74, 0.135, 0.013, 0.2, 0.043, 0.045, 0.07, 0.27, 0.12, 0.6, 0.05, 0.035, 0.09, 0.4),
  slow: G(0.9, 1.5, 0.66, 0.034, 0.015, 0.14, 0.03, 0.065, 0.085, 0.07, -0.28, 0.85, 0.02, 0.01, 0.075, 0.13),
  walk: G(1.4, 1.9, 0.62, 0.034, 0.015, 0.13, 0.021, 0.08, 0.11, 0.065, -0.36, 1.0, 0.018, 0.015, 0.068, 0.07),
  run: G(3.4, 2.75, 0.33, 0.085, 0.034, 0.34, 0.008, 0.06, 0.15, 0.31, -0.06, 1.05, 0.03, 0.24, 0.045, 0.02),
  /** With a heavy animal on his shoulders: short steps, flat feet, wide, bent forward, over each foot with all the weight. */
  haul: G(1.15, 1.72, 0.67, 0.07, 0.024, 0.17, 0.045, 0.045, 0.05, 0.5, -0.16, 0.72, 0.022, 0.012, 0.1, 0.14),
  crouch: G(0.8, 1.5, 0.68, 0.31, 0.012, 0.18, 0.034, 0.05, 0.08, 1.02, 0.05, 0.6, 0.06, 0.05, 0.105, 0.25),
} as const
export type Style = keyof typeof GAITS
const blend = (a: Gait, b: Gait, t: number): Gait => { const o = {} as Gait; for (const k in a) o[k as keyof Gait] = lerp(a[k as keyof Gait], b[k as keyof Gait], t); return o }

/** Something with weight on a spring. rate: turns of its swing, in radians a second. calm: 1 comes to rest without swinging back. */
class Swing { x = 0; v = 0; constructor(public rate: number, public calm: number) {} to(goal: number, dt: number, push = 0) { const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (this.rate * this.rate * (goal - this.x) - 2 * this.calm * this.rate * this.v + push) * h; this.x += this.v * h } return this.x } set(x: number) { this.x = x; this.v = 0; return this } }
const bump = (t: number) => { t = clamp(t); return 16 * t * t * (1 - t) * (1 - t) }
/** Slow wandering between -1 and 1 that never repeats at once. */
export const wander = (t: number, seed: number) => (Math.sin(t + seed * 1.7) + Math.sin(t * 1.618 + seed * 2.9) * 0.7 + Math.sin(t * 0.531 + seed * 4.1) * 0.8) / 2.5

/** Sole under the ankle: height of the ankle, heel behind, ball and tip of the toes before it. */
const SOLE = { up: 0.094, heel: -0.072, ball: 0.115, tip: 0.2 }
const UPV = new THREE.Vector3(0, 1, 0), XV = new THREE.Vector3(1, 0, 0), ZV = new THREE.Vector3(0, 0, 1), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), Q = new THREE.Quaternion(), R = new THREE.Quaternion(), E = new THREE.Euler()

/** One foot. */
class Step {
  /** Where the ankle is when the sole lies flat, and the way the foot points. */ readonly plant = new THREE.Vector3(); yaw = 0; slope = 0
  stands = true; fresh = false; /** Share of the time it stands, or of its way through the air. */ u = 0; pitch = 0; toe = 0; readonly at = new THREE.Vector3(); readonly turn = new THREE.Quaternion()
  readonly from = { at: new THREE.Vector3(), yaw: 0, pitch: 0, toe: 0 }; readonly goal = new THREE.Vector3(); goalYaw = 0; /** For a single step: seconds it takes, else 0. */ long = 0; high = 0.05; strike = 0
  constructor(readonly side: 1 | -1) {}
  /** The sole rolls over a fixed place: heel, ball or toes. */
  roll(pitch: number) {
    const z = pitch < 0 ? SOLE.heel : SOLE.ball, c = Math.cos(pitch), s = Math.sin(pitch), bend = clamp(pitch, 0, 0.62), over = Math.max(0, pitch - 0.62)
    // Seen from the side: the place that stays, then the ankle turned around it.
    let y = SOLE.up * c + z * s, f = z + SOLE.up * s + (0 - z) * c; if (over) { const d = SOLE.tip - SOLE.ball, y1 = d * Math.sin(over), f1 = d * (1 - Math.cos(over)); y += y1; f += f1 }
    this.pitch = pitch; this.toe = bend; A.set(0, y - SOLE.up, f).applyAxisAngle(XV, this.slope).applyAxisAngle(UPV, this.yaw); this.at.copy(this.plant).add(A); this.face(this.yaw, pitch + this.slope)
  }
  face(yaw: number, pitch: number) { this.turn.setFromAxisAngle(UPV, yaw).multiply(Q.setFromAxisAngle(XV, pitch)) }
  /** Lowest point of the sole over its own ankle. */
  under(pitch: number, toe: number) { const s = Math.sin(pitch), c = Math.cos(pitch), t = pitch - toe; return Math.min(-SOLE.up * c - SOLE.heel * s, -SOLE.up * c - SOLE.ball * s, -SOLE.up * c - SOLE.ball * s - (SOLE.tip - SOLE.ball) * Math.sin(t)) }
}

export type Stance = 'stand' | 'kneel' | 'beside'
export interface Want { /** Kneeling: the middle of his hips comes to exactly there. */ spot?: THREE.Vector3 | null; /** Metres a second over the ground. */ speed: number; style: Style; /** The way he goes and the way he faces, radians. */ way: number; face?: number; stance: Stance; /** What he aims at, in the world. */ aim: THREE.Vector3 | null; /** What he looks at. */ look: THREE.Vector3 | null; /** 0 rifle low, 1 held ready before the chest. */ ready: number; /** 1: the low rifle is drawn upright to the chest, for a place with no room. */ tuck?: number; /** Place under his left hand when he kneels beside an animal. */ touch: THREE.Vector3 | null; /** An animal he lifts, carries or lays down. */ load?: Carrying | null; /** Both hands are at a hide. */ skin?: Handling | null; /** Knocked down: seconds since the blow, and when he sits, starts to get up and stands. under: something is on top of him, until so many seconds after the blow. hard: 0 to 1, he is thrown through the air and lands on his back, turned to one side. */ fall?: { t: number; sits: number; rise: number; up: number; under?: number; hard?: number; side?: 1 | -1 } | null; /** Something leaps at him: he throws up his left arm. */ guard?: boolean }

export class Mover {
  /** For a game: where he is, how fast and which way, decided somewhere else. The body follows it, and its own speed and turning rest. */ rail: { x: number; z: number; v: number; way: number } | null = null; private railX = 0; private railZ = 0; private railed = false
  /** How fast he kneels and gets up, 1 as in a film. */ haste = 1; /** Stays low also while he stands still in a crouch. */ keep = false
  readonly want: Want = { speed: 0, style: 'walk', way: 0, stance: 'stand', aim: null, look: null, ready: 0, touch: null }
  readonly root = new THREE.Vector3(); face = 0; way = 0; v = 0; phase = 0; time = 0; readonly feet: [Step, Step] = [new Step(1), new Step(-1)]; moving = false
  /** 0 stands, 1 kneels. */ kneel = 0; /** 0 rifle low, 1 at the shoulder. */ aim = 0; /** Seconds since the last shot. */ shot = 99
  private gait: Gait = { ...GAITS.walk }; private h = 0; private ground!: (x: number, z: number) => number
  private low = new Swing(7, 0.9); private ahead = new Swing(6, 0.95); private across = new Swing(6, 0.95); private lean = new Swing(6.5, 0.7); private blade = new Swing(6, 0.85); private hipsYaw = new Swing(6, 0.9); private bounce = new Swing(17, 0.33); private nod = new Swing(13, 0.4); private bagY = new Swing(18.5, 0.34); private bagA = new Swing(12.5, 0.32); private bagX = new Swing(9, 0.35); private sitting = new Swing(4.2, 0.95); private armY = new Swing(14, 0.38); private armYaw = new Swing(9, 0.45); private armPitch = new Swing(11, 0.42); private up = new Swing(5.2, 0.92); private tuck = new Swing(9.5, 0.95); private headYaw = new Swing(7, 0.9); private headPitch = new Swing(7, 0.9)
  private kick = { back: new Swing(15, 0.55), rise: new Swing(10.5, 0.62), body: new Swing(8.5, 0.5), turn: new Swing(7.5, 0.55) }; private was = { y: 0, v: 0, started: false }; /** The rifle hangs in his arms: it comes after the chest and swings a little past it. */ private carry = [new Swing(17, 0.8), new Swing(15, 0.6), new Swing(19, 0.65)] as const; private calm = 0; private lead = 0; private kneelAt = -1; private riseAt = -1; private rate = 1.5; private action = { t: 99, thrown: true }
  /** Called when the empty case leaves the rifle. */ eject: (() => void) | null = null
  /** The animal on his shoulders: where he holds it. */ readonly load: Load; private bear = 0; private weight = new Swing(5.5, 0.6); private bow = new Swing(4.6, 0.85); private hung = 0; private stood = false
  constructor(readonly body: Hunter) { this.load = new Load(body, this) }
  /** Puts him somewhere, standing still. */
  place(x: number, z: number, yaw: number, ground: (x: number, z: number) => number) {
    this.ground = ground; this.root.set(x, ground(x, z), z); this.face = this.way = this.want.way = yaw; this.v = 0; this.moving = false; this.h = this.root.y; for (const f of this.feet) { this.home(f, A, 0.125, 0); f.plant.copy(A); f.yaw = yaw; this.floor(f); f.stands = true; f.u = 0.3; f.long = 0; f.roll(0) }
    this.load.drop(); this.bear = this.hung = this.busyHands = 0; this.weight.set(0); this.bow.set(0); this.was.started = false; this.kneelAt = this.riseAt = -1; this.kneel = 0; this.slung = false; for (const s of [this.low, this.ahead, this.across, this.lean, this.blade, this.hipsYaw, this.bounce, this.nod, this.up, this.bagY, this.bagA, this.bagX, this.sitting, ...this.carry, this.armY, this.armYaw, this.armPitch, this.tuck]) s.set(0)
  }
  private home(f: Step, out: THREE.Vector3, wide: number, ahead: number) { const s = Math.sin(this.face), c = Math.cos(this.face); out.set(this.root.x + c * wide * f.side + s * ahead, 0, this.root.z - s * wide * f.side + c * ahead); out.y = this.ground(out.x, out.z) + SOLE.up; return out }
  /** Height and slope of the ground under a planted foot. */
  private floor(f: Step) { const s = Math.sin(f.yaw), c = Math.cos(f.yaw), a = this.ground(f.plant.x + s * SOLE.heel, f.plant.z + c * SOLE.heel), b = this.ground(f.plant.x + s * SOLE.ball, f.plant.z + c * SOLE.ball); f.slope = clamp(-Math.atan2(b - a, SOLE.ball - SOLE.heel), -0.5, 0.5); f.plant.y = Math.max(this.ground(f.plant.x, f.plant.z), a + ((b - a) * -SOLE.heel) / (SOLE.ball - SOLE.heel)) + SOLE.up }
  /** The ground under a whole stride: small bumps are for the feet, not for the body. */
  private stride() { const s = Math.sin(this.way), c = Math.cos(this.way); let h = 0; for (let i = -3; i <= 3; i++) h += this.ground(this.root.x + s * i * 0.2, this.root.z + c * i * 0.2) * (4 - Math.abs(i)); return h / 16 }
  private lift(f: Step) { f.stands = false; f.u = 0; f.fresh = true; f.from.at.copy(f.at); f.from.yaw = f.yaw; f.from.pitch = f.pitch; f.from.toe = f.toe }
  /** Called when a foot comes down. */ onStep: ((x: number, z: number, speed: number, side: 1 | -1) => void) | null = null
  private land(f: Step) { f.stands = true; f.u = 0; f.long = 0; f.plant.set(f.goal.x, 0, f.goal.z); f.yaw = f.goalYaw; this.floor(f); this.onStep?.(f.plant.x, f.plant.z, this.v, f.side) }
  /** One step by itself, not part of walking. */
  step1(i: 0 | 1, wide: number, ahead: number, long: number, high = 0.05, yaw = 0) { const f = this.feet[i]; this.lift(f); this.home(f, f.goal, wide, ahead); f.goalYaw = this.face + yaw; f.long = long; f.high = high; f.strike = -0.1 }
  fire() { this.shot = 0; this.calm = 0; this.kick.back.v += 1.4; this.kick.rise.v += 1.95; this.kick.body.v += 2.5; this.kick.turn.v += 0.85 }
  /** Works the bolt. Takes 1.75 s. */
  cycle() { this.action.t = 0; this.action.thrown = false }
  get busy() { return this.action.t < 1.75 }
  dispose() {}

  /** How much his hands are at a hide, and what they do there. */ private busyHands = 0; private works: Handling | null = null
  private skins(k: number) {
    const w = this.works!, p = this.body.pose, b = this.body.body; if (this.want.skin) w.place()
    for (const i of [0, 1] as const) { const h = p.hands[i], o = w.hands[i], s = i ? -1 : 1, S = b.on('chest', A.set(s * 0.184, 1.48, 0), C); P1.copy(PALM).applyQuaternion(o.turn).negate().add(o.at); const far = P1.distanceTo(S); if (far > 0.535) P1.sub(S).multiplyScalar(0.535 / far).add(S); h.at.lerp(P1, k); h.turn.slerp(o.turn, k); for (let n = 0; n < 21; n++) h.fingers[n] = lerp(h.fingers[n]!, lerp(REST[n]!, CLOSED[n]!, o.grip), k); h.pole.lerp(A.set(s * 0.75, -0.75, -0.5).applyAxisAngle(UPV, this.face), k) }
  }
  /** Seconds are his own: how deep he bends to the animal and how much of it he bears. */
  private duck = 0; /** How far his hand is down at the animal, 0 beside his leg. */ private reach = 0
  private burden(dt: number) {
    { const c = this.want.load, s = this.load.share, over = c?.way && !c.one ? smooth(clamp((s - 0.35) / 0.25)) * (1 - smooth(clamp((s - 0.88) / 0.12))) : 0; this.duck += (over - this.duck) * (1 - Math.exp(-dt * 9)) }
    const c = this.want.load ?? null, L = this.load; if (!c) { const s = this.want.skin; if (L.now) L.drop(); if (s) this.works = s; this.busyHands = clamp(this.busyHands + (s ? dt / 0.4 : -dt / 0.35)); this.hung = clamp(this.hung + (s ? dt / 0.4 : -dt / 0.6)); this.bear = Math.max(0, this.bear - dt / 0.4); this.weight.to(0, dt); this.bow.to(s ? s.bow : 0, dt); return } this.busyHands = 0
    if (c.one) {
      // A light one: down to it with one hand, and up again. It hardly pulls at him.
      const t = c.t; this.hung = Math.min(1, this.hung + dt / 0.4); this.bear = c.way === 1 ? smooth(clamp((t - 0.05) / 0.3)) : c.way === -1 ? 1 - smooth(clamp((t - c.on) / 0.3)) : 1; const near = c.way === 1 ? 1 - smooth(clamp((t - c.on + 0.1) / 0.4)) : c.way === -1 ? smooth(clamp((t - 0.25) / (c.on - 0.45))) * (1 - smooth(clamp((t - c.on) / 0.35))) : 0
      this.reach = near; this.bow.to(0.42 * near, dt); this.weight.to(0.16 * (c.way === 1 ? 1 - near : c.way === -1 ? 1 - smooth(clamp(t / 0.6)) : 1), dt); this.stood = false; return
    }
    const was = L.share, t = c.t; this.hung = Math.min(1, this.hung + dt / 0.4); this.bear = c.way === 1 ? smooth(clamp((t - 0.05) / 0.4)) : c.way === -1 ? 1 - smooth(clamp((t - c.on) / 0.35)) : 1
    // Down to it, the pull up, and the blow when it comes down on his neck.
    const deep = c.way === 1 ? bump(clamp(t / (c.on * 0.95))) * 0.55 : c.way === -1 ? 0.5 * smooth(clamp((t - 0.5) / 0.7)) * (1 - smooth(clamp((t - c.on) / 0.4))) : 0; this.bow.to(deep, dt)
    this.weight.to(c.way === 1 ? smooth(clamp((t - c.on + 0.2) / 0.25)) : c.way === -1 ? 1 - smooth(clamp((t - 0.35) / 0.4)) : 1, dt); if (c.way === 1 && was < 0.97 && t >= c.on - 0.08 && !this.stood) { this.bounce.v -= 0.5; this.nod.v += 0.7; this.stood = true } if (c.way !== 1) this.stood = false
  }
  /** Knocked over backwards: he is off his feet, comes down on his seat, catches himself with the left hand, draws his feet under him and gets up over them. */
  private tumble = { under: 0, push: 0, flung: 0, roll: 0, chin: 0, on: 0, sit: 0, back: 0, tuck: 0, hand: 0, air: 0, up: 0 }
  private falls(dt: number) {
    const w = this.want.fall, f = this.tumble; if (!w) { f.on = Math.max(0, f.on - dt / 0.25); f.sit = f.back = f.hand = f.air = f.under = f.push = f.flung = f.roll = f.chin = 0; f.tuck = 1; return }
    const { t, sits, rise, up } = w, S = (a: number, b: number) => smooth(clamp((t - a) / (b - a))), g = Math.max(0, t - 0.09), drop = Math.min(1, (4.9 * g * g) / 0.76), stand = S(rise + 0.35, up - 0.1); if (t < 0.05 && this.kneelAt >= 0) { this.kneelAt = -1; this.kneel = 0 }
    if (g > 0 && drop >= 1 && !this.landed) { this.landed = true; this.nod.v += 1.6; this.bagY.v -= 1.2 } if (t < 0.1) this.landed = false
    f.up = f.chin = 0; f.on = S(0, 0.1) * (1 - S(up - 0.25, up)); f.sit = drop * (1 - stand); f.air = S(0.06, 0.24) * (1 - S(sits - 0.12, sits + 0.2)); f.tuck = S(rise - 0.25, rise + 0.45)
    if (w.under) {
      // Onto his back under the weight, the pack below him. He pushes it off, sits up behind that push, and gets up as after any fall.
      const U = w.under, q = Math.max(0, t - 0.02); f.sit = Math.min(1, (1.6 * q + 4.9 * q * q) / 0.84) * (1 - stand); f.air = S(0.03, 0.16) * (1 - S(0.5, 0.9)); f.under = S(0, 0.1) * (1 - S(U + 0.12, U + 0.5)); f.push = S(U - 0.2, U + 0.06) * (1 - S(U + 0.16, U + 0.5))
      f.back = -0.1 * bump(t / 0.16) + 1.22 * S(0.02, 0.4) - 0.07 * bump((t - 0.4) / 0.34) - 0.1 * f.push - 0.78 * S(U + 0.14, U + 0.66) - 1.02 * S(rise - 0.05, rise + 0.55) + 0.58 * S(rise + 0.7, up); f.hand = S(U + 0.24, U + 0.56) * (1 - S(rise + 0.45, rise + 0.95)); return
    }
    if (w.hard) {
      // Hit in the chest: that goes first, the trunk is almost flat while the hips are still up, the chin drops, legs and arms trail behind. He lands on shoulder and pack, half on one side, slides, and lies for a moment.
      const H = w.hard, L = lerp(0.3, 0.42, H), q = Math.max(0, t - 0.06), U = 0.95; f.sit = (t >= L ? 1 : (q / (L - 0.06)) ** 2) * (1 - stand); f.up = 0.24 * H * Math.sin(Math.PI * clamp(t / (L + 0.05))); f.chin = H * S(0.03, 0.14) * (1 - S(L - 0.12, L + 0.1)); f.air = S(0.02, 0.18) * (1 - S(L + 0.12, L + 0.5)); f.flung = S(0.02, 0.2) * (1 - S(U, U + 0.45)); f.roll = (w.side ?? 1) * 0.85 * H * S(0.08, L + 0.04) * (1 - S(U, U + 0.5))
      f.back = lerp(0.9, 1.3, H) * S(0, lerp(0.34, 0.22, H)) + 0.12 * H * bump((t - 0.12) / 0.3) - 0.1 * bump((t - L) / 0.3) - (lerp(0.9, 1.3, H) - 0.44) * S(U + 0.05, U + 0.65) - 1.02 * S(rise - 0.05, rise + 0.55) + 0.58 * S(rise + 0.7, up); f.hand = S(U + 0.15, U + 0.55) * (1 - S(rise + 0.45, rise + 0.95)); return
    }
    // Chest: thrown back, a little too far, then upright, then well forward to get the weight over the feet.
    f.back = -0.16 * bump(t / 0.24) + 0.78 * S(0.1, 0.48) - 0.34 * S(sits, sits + 0.55) - 1.02 * S(rise - 0.1, rise + 0.5) + 0.58 * S(rise + 0.7, up); f.hand = S(0.22, 0.5) * (1 - S(rise + 0.45, rise + 0.95))
  }
  private landed = false
  /** Moves everything on by dt and fills the pose. */
  step(dt: number) {
    this.falls(dt)
    this.burden(dt); const bears = this.weight.x
    const w = this.want, p = this.body.pose, t = (this.time += dt), [L, S] = this.feet; this.shot += dt
    // Which gait: the style at its own speed, faster goes over into the next one.
    const down = w.stance !== 'stand', goV = down ? 0 : w.speed, base = GAITS[w.style], aim = (this.aim = clamp(this.up.to(w.aim ? 1 : 0, dt)))
    this.gait = blend(this.gait, base, 1 - Math.exp(-dt * 3.2)); const g = this.gait, hurry = g.v > 0 ? goV / g.v : 0
    const rail = this.rail; if (rail) { this.v = rail.v; this.way = rail.way; if (!this.railed) { this.railed = true; this.railX = rail.x; this.railZ = rail.z } } else { this.railed = false
    this.v += clamp(goV - this.v, -dt * (w.style === 'run' ? 3.2 : 1.5), dt * (w.style === 'run' ? 3 : 1.25)); if (this.v < 0.02 && !goV) this.v = 0
    const turn = angleDelta(this.way, w.way); this.way += clamp(turn, -dt * 1.6, dt * 1.6) * (1 - Math.exp(-Math.abs(turn) * 6)) }
    const face = w.face ?? this.way, df = angleDelta(this.face, face); this.face += df * (1 - Math.exp(-dt * 4.5))
    const cad = g.cad * (0.55 + 0.45 * clamp(Math.max(hurry, this.v / g.v), 0, 1.6)), sinF = Math.sin(this.face), cosF = Math.cos(this.face)
    // Setting off: the weight goes over one foot before the other one leaves the ground.
    if (!this.moving && goV > 0.05 && !this.kneel && L.stands && S.stands) { this.moving = true; const back = A.subVectors(L.plant, S.plant).dot(B.set(sinF, 0, cosF)) > 0 ? 1 : 0; this.phase = (g.duty - 0.2 - back * 0.5 + 2) % 1; this.lead = 1; for (const f of this.feet) f.u = 0.4 }
    this.lead = Math.max(0, this.lead - dt * 1.1)
    const s2 = (this.phase * 2) % 1, L1 = this.v / Math.max(0.2, cad)
    if (this.moving) {
      const was = this.phase; this.phase = (this.phase + (cad / 2) * dt) % 1
      if (rail) {
        // Along its rail he swings a little ahead and back with every step, and what is left of a kneel or a start is caught up while he walks.
        const off = (this.v * g.pulse * Math.sin(TAU * (s2 - 0.04))) / (TAU * Math.max(0.4, cad)), pull = 1 - Math.exp(-dt * 3.2), sw = Math.sin(this.way), cw = Math.cos(this.way)
        this.root.x += rail.x - this.railX; this.root.z += rail.z - this.railZ; this.root.x += (rail.x + sw * off - this.root.x) * pull; this.root.z += (rail.z + cw * off - this.root.z) * pull
      } else { const go = this.v * dt * (1 + g.pulse * Math.cos(TAU * (s2 - 0.04))) * (1 - 0.55 * this.lead); this.root.x += Math.sin(this.way) * go; this.root.z += Math.cos(this.way) * go }
      for (const f of this.feet) {
        const off = f.side > 0 ? 0 : 0.5, a = (this.phase + off) % 1, b = (was + off) % 1
        if (f.stands && a >= g.duty && !(goV < 0.05 && this.v < 0.3 && this.close(f))) { if (b < g.duty || f.u > 0.2) this.lift(f) }
        if (f.stands) f.u = a < g.duty ? a / g.duty : 1
        else if (!f.long) { const u = (a - g.duty) / (1 - g.duty); if (a < g.duty) this.land(f); else { f.u = clamp(u); const left = ((1 - a) / (cad / 2)), wide = g.width, ahead = lerp(0.48, 0.4, clamp((g.v - 1.4) / 2)) * L1 * Math.min(1, 2 * g.duty) + this.v * left * (1 - 0.55 * this.lead * 0.5); this.home(f, B, this.v < 0.3 && goV < 0.05 ? 0.115 : wide, 0); B.x += Math.sin(this.way) * ahead; B.z += Math.cos(this.way) * ahead; B.y = this.ground(B.x, B.z) + SOLE.up; if (f.u < 0.08 || f.fresh) { f.goal.copy(B); f.fresh = false } else f.goal.lerp(B, clamp((0.92 - f.u) * dt * 22)); f.goalYaw = this.face; f.strike = g.strike * clamp(L1 / 0.5) } }
      }
      if (goV < 0.05 && this.v < 0.05 && L.stands && S.stands) { this.moving = false; for (const f of this.feet) { f.u = Math.min(f.u, 0.5) } }
    } else if (!down && !this.kneel && L.stands && S.stands && dt > 0) {
      // Standing: a foot that is far from its place is put there.
      for (const i of [0, 1] as const) { const f = this.feet[i]; this.home(f, A, 0.12, i ? -0.05 : 0.05); if (Math.hypot(A.x - f.plant.x, A.z - f.plant.z) > 0.2 || Math.abs(angleDelta(f.yaw, this.face)) > 0.5) { this.step1(i, 0.12, i ? -0.05 : 0.05, 0.62, 0.045); break } }
    }
    if (w.fall && rail) { this.moving = false; this.root.x += rail.x - this.railX; this.root.z += rail.z - this.railZ; this.root.x += (rail.x - this.root.x) * (1 - Math.exp(-dt * 6)); this.root.z += (rail.z - this.root.z) * (1 - Math.exp(-dt * 6)) }
    if (rail) { this.railX = rail.x; this.railZ = rail.z } this.kneeling(dt * this.haste, down)
    for (const f of this.feet) if (!f.stands && f.long) { f.u += dt / f.long; if (f.u >= 1) this.land(f) }
    const k = smooth(this.kneel)

    // ---- Pelvis: carried by the legs ----
    const go = clamp(this.v / g.v) * (this.moving ? 1 : 0), idle = 1 - go, wave = Math.cos(TAU * (s2 - g.low)), breath = Math.sin(t * 1.55 + 0.4) * 0.5 + 0.5 * Math.sin(t * 1.55 * 0.5) * 0.15, crouch = Math.max(g.drop * (this.keep && w.style === 'crouch' ? lerp(1.38, 1, go) : clamp((this.keep ? 0.9 : 0.35) + 0.65 * go)) * (w.style === 'stalk' || w.style === 'crouch' ? 1 : go), 0.011)
    const sit = (this.sit = this.sitting.to(w.stance === 'kneel' && w.aim && this.kneel > 0.9 ? 1 : 0, dt) * k), drop = this.low.to(lerp(crouch, 0.505, this.kneel), dt) + 0.135 * sit, over = Math.cos(TAU * (this.phase - g.duty / 2)), shift = this.across.to(idle * (1 - k) * 0.018 * wander(t * 0.5, 2) + this.lead * (this.phase % 1 > 0.5 ? 0 : 0), dt) + go * g.side * over + this.lead * 0.05 * (this.leadSide() > 0 ? 1 : -1) * bump(this.lead * 0.9)
    let under = (L.stands ? L.plant.y : L.goal.y) * 0.5 + (S.stands ? S.plant.y : S.goal.y) * 0.5 - SOLE.up; if (go > 0) under = lerp(under, this.stride(), smooth(go)); this.h = this.was.started ? lerp(this.h, under, 1 - Math.exp(-dt * 7)) : under
    let y = this.h + 0.965 - drop - go * g.amp * wave; const thud = this.bounce.to(0, dt)
    const ahead = this.ahead.to(k ? 0 : go * 0.02 * clamp(g.lean * 4), dt) - 0.155 * sit; this.root.y = this.h; const pel = p.hips.at.set(this.root.x + cosF * shift + sinF * ahead, y + thud * (1 - k * 0.3), this.root.z - sinF * shift + cosF * ahead)
    const hy = this.hipsYaw.to(-0.22 * aim * (1 - 0.2 * k) - 0.1 * k, dt), ly = go * g.list * Math.cos(TAU * (this.phase - 0.2)), ty = -go * g.twist * Math.cos(TAU * this.phase), leanTo = lerp(lerp(0.015, Math.min(g.lean, lerp(1.2, 0.5, aim)), w.style === 'stalk' || w.style === 'crouch' ? Math.max(this.keep ? 0.85 : 0.5, go) : go), w.stance === 'beside' ? 0.5 : lerp(0.16, 0.27, aim) + 0.4 * sit, k) + aim * (1 - k) * 0.05 + this.bow.x + bears * lerp(lerp(0.34, 0.02, go), 0.08, k), lean = this.lean.to(leanTo, dt)
    const fl = this.tumble; if (fl.on > 0) { const sit = fl.sit * fl.on, on = this.ground(pel.x - sinF * 0.4, pel.z - cosF * 0.4) + 0.125; pel.y = lerp(pel.y, on + Math.max(0, thud), sit) + fl.up * fl.on; pel.x -= sinF * 0.4 * sit; pel.z -= cosF * 0.4 * sit }
    p.hips.turn.setFromEuler(E.set(lean * 0.42 + go * 0.012 * wave - fl.back * fl.on * 0.8, this.face + hy + ty, ly, 'YXZ')); if (fl.roll) p.hips.turn.multiply(Q1.setFromAxisAngle(UPV, fl.roll * fl.on * 0.8))
    // A leg is only so long. A foot in front holds the pelvis down, a foot behind has to come up on its ball.
    const most = this.body.body.upper + this.body.body.lower - 0.007; let over1 = 0
    for (const i of [0, 1] as const) { const f = this.feet[i]; if (!f.stands || f.u > 0.45 || k > 0.02) continue; f.roll(this.rolling(f, g, k)); const h = this.body.body.hip(i, p, A), q = Math.hypot(h.x - f.at.x, h.z - f.at.z), top = f.at.y + Math.sqrt(Math.max(0.05, most * most - q * q)); if (h.y > top) over1 = Math.max(over1, h.y - top) }
    // Where the ground falls away he sinks while the foot is still in the air, not when it touches: what the leg will lack then is given up bit by bit, and downhill his knees stay bent from step to step.
    let soon = 0; if (go > 0 && k < 0.02) for (const i of [0, 1] as const) { const f = this.feet[i]; if (f.stands || f.long || f.fresh) continue; const left = ((1 - f.u) * (1 - g.duty)) / (cad / 2), h = this.body.body.hip(i, p, A), q = Math.hypot(h.x + Math.sin(this.way) * this.v * left - f.goal.x, h.z + Math.cos(this.way) * this.v * left - f.goal.z), y1 = h.y + go * g.amp * (wave - Math.cos(TAU * g.low)), top = f.goal.y + 0.03 + Math.sqrt(Math.max(0.05, most * most - q * q)); if (y1 > top) soon = Math.max(soon, (y1 - top) * smooth(clamp((f.u - 0.05) / 0.85))) }
    const give = Math.max(over1, soon), was = this.held
    // Running he lands on a bent knee that gives over several hundredths of a second. Without that the landing stopped him from one picture to the next.
    if (g.duty < 0.5 && go > 0.5 && give > was) { const K = 34; this.gives += ((give + 0.004 - was) * K * K - 2 * K * this.gives) * dt; this.held += Math.max(0, this.gives) * dt }
    else { this.held += (give - was) * (1 - Math.exp(-dt * (over1 > was ? 55 : give > was ? 14 : this.moving && k < 0.02 ? 0.7 : 5))); this.gives = dt > 0 ? (this.held - was) / dt : 0 }
    pel.y -= this.held
    // ---- Feet ----
    for (const i of [0, 1] as const) {
      const f = this.feet[i]
      if (f.stands) { let pitch = this.rolling(f, g, k); f.roll(pitch); const h = this.body.body.hip(i, p, HIP); for (let n = 0; f.u > 0.3 && n < 200 && pitch < 1.25 && h.distanceTo(f.at) > most; n++) f.roll((pitch = Math.max(pitch, 0) + 0.004)); if (i === 1 && k > 0) f.roll(Math.max(pitch, 1.08 * smooth(clamp(this.kneel * 1.25)))) }
      else this.fly(f, g)
      const o = p.feet[i]; o.at.copy(f.at); o.turn.copy(f.turn); o.toe = f.toe
      // Knees point where the feet point. A knee on the ground points down and forward, the other one up.
      const out = f.side * lerp(0.16, i ? 0.05 : w.stance === 'beside' ? 0.22 : lerp(0.14, -0.3, sit), k); p.knees[i].set(out, k * (i ? -1.1 : 1.2), 1).applyAxisAngle(UPV, lerp(f.stands ? f.yaw : f.goalYaw, this.face, 0.3))
    }
    if (fl.on > 0) for (const i of [0, 1] as const) {
      // Feet: thrown up in front of him, heels down again, then drawn in one after the other until they stand where he will stand.
      const s = i ? -1 : 1, o = p.feet[i], tuck = smooth(clamp(fl.tuck * 1.7 - (i ? 0.7 : 0))), ahead = lerp(0.36 + (i ? 0.05 : -0.03) - fl.under * (i ? 0.2 : 0.05) + (i ? 0.05 * fl.push : 0) + (i ? 0.08 : -0.1) * fl.flung, 0.02, tuck), wide = lerp(0.17, 0.125, tuck), x = this.root.x + cosF * wide * s + sinF * ahead, z = this.root.z - sinF * wide * s + cosF * ahead, high = 0.34 * (fl.flung ? lerp(fl.air, fl.air ** (i ? 3.2 : 1.3) * (i ? 0.9 : 1.75), fl.flung) : fl.air) * (i ? 0.8 : 1) * (1 - 0.3 * fl.under) + 0.05 * bump(tuck) + fl.up + (i ? 0.36 * fl.push : 0) + 0.17 * fl.under * (1 - fl.push) * Math.max(0, Math.sin(t * 11 + i * 3.1)) * (1 - 0.6 * fl.air), heel = -0.5 * fl.air - 0.12 * (1 - tuck)
      A.set(x, this.ground(x, z) + SOLE.up + high + 0.02 * (1 - tuck), z); o.at.lerp(A, fl.on); R.setFromAxisAngle(UPV, this.face + s * 0.12).multiply(Q.setFromAxisAngle(XV, heel)); o.turn.slerp(R, fl.on); o.toe *= 1 - fl.on; p.knees[i].lerp(A.set(s * 0.28, 1.1, 0.7).applyAxisAngle(UPV, this.face), fl.on * (1 - 0.7 * tuck))
    }
    // ---- What the step does to the rest: the fall of the pelvis is caught by back, shoulders, pack and rifle ----
    const vy = this.was.started && dt > 0 ? (pel.y - this.was.y) / dt : 0, ay = this.was.started && dt > 0 ? clamp((vy - this.was.v) / dt, -9, 9) : 0; this.was.y = pel.y; this.was.v = vy; this.was.started = true
    const late = this.phase - 0.05 * (cad / 2), ts = -go * g.twist * Math.cos(TAU * late), ls = go * g.list * Math.cos(TAU * (late - 0.2)); const nod = this.nod.to(0, dt, ay * 0.55), arm = this.armY.to(0, dt, -ay * 0.75), bag = this.bagY.to(0, dt, -ay * 0.3), bagA = this.bagA.to(0, dt, ay * 0.9 + (this.v - this.rate) * 0), kick = this.kick
    const back = kick.back.to(0, dt), rise = kick.rise.to(0, dt), jolt = kick.body.to(0, dt), spin = kick.turn.to(0, dt)
    const bagX = this.bagX.to(0, dt, -ls * 60); p.pack.set(bagX * 0.05, bag, -Math.abs(bagA) * 0.04); p.packTurn.setFromEuler(E.set(-bagA * 0.45, ts * 0.3, bagX * 0.35))
    const blade = this.blade.to(aim * -0.36 - (1 - aim) * lerp(0.1, 0.18, w.ready), dt), yaw = this.face + hy * 0.4 + blade - ts * lerp(0.95, 1.25, clamp((g.v - 1.4) / 2)) - spin * 0.5
    // Under the weight nothing is quite still: he shakes a little while he gets up.
    const effort = bears * k * (1 - k) * 4, shiver = effort * (0.009 * Math.sin(t * 27) + 0.006 * Math.sin(t * 41 + 1)), sway = bears * (1 - go) * 0.02 * wander(t * 1.2, 9)
    p.chest.setFromEuler(E.set(lean - fl.back * fl.on + 0.16 * fl.under * (1 - fl.push) * pull(t - 0.04) + shiver + effort * 0.16 + nod * 0.6 + 0.017 * breath * (1 - 0.7 * this.calm) - jolt * 0.8, yaw, -ls * lerp(0.6, 0.25, clamp((g.v - 1.4) / 2)) + go * g.side * 0.55 * Math.cos(TAU * (late - g.duty / 2)) + aim * 0.05 + sway + shiver * 0.6 + 0.17 * fl.under * (1 - fl.push) * swing(t - 0.05), 'YXZ')); if (fl.roll) p.chest.multiply(Q1.setFromAxisAngle(UPV, fl.roll * fl.on))
    for (const i of [0, 1] as const) { p.lift[i] = 0.007 * breath * (1 - 0.7 * this.calm) + arm * 0.35 + aim * (i ? 0.052 : 0.02) + (i ? jolt * 0.1 : 0) + bears * 0.028; p.pull[i] = bears * 0.03 + (i ? aim * 0.036 - (1 - aim) * 0.006 - back * 0.55 : 0.018 + aim * 0.034) }
    // The rucksack gives way: it slides down his back.
    if (bears > 0.001) { p.pack.y -= 0.2 * bears; p.pack.z -= 0.035 * bears }
    this.arms(dt, t, breath, { arm, back, rise, ly: ls, ty: ts, k, go, jolt })
  }
  private held = 0; private gives = 0; private sit = 0
  private leadSide() { const a = (this.phase + 0) % 1; return a < this.gait.duty && a > this.gait.duty - 0.35 ? -1 : 1 }
  private close(f: Step) { this.home(f, C, 0.115, 0); return Math.hypot(C.x - f.plant.x, C.z - f.plant.z) < 0.17 }
  /** How far the heel is up in a part of the time a foot stands. Below 0: it stands on the heel. */
  private rolling(f: Step, g: Gait, k: number) {
    if (!this.moving || f.long) return Math.max(0, f.u < 0.18 ? f.strike * (1 - smooth(f.u / 0.18)) : 0)
    const first = g.strike > 0 ? 0.22 : 0.14, last = g.duty > 0.5 ? lerp(0.56, 0.5, clamp(g.v - 0.5)) : 0.42, u = f.u; void k
    if (u < first) { const q = 1 - u / first; return f.strike * q * q }
    return u > last ? g.off * clamp(this.v / g.v) * ((u - last) / (1 - last)) ** 1.75 : 0
  }
  /** Through the air: picked up by the heel, past the other leg, put down. */
  private fly(f: Step, g: Gait) {
    const u = f.u, long = f.long > 0, s = long ? smooth(u) : u < 1 ? u * u * (3 - 2 * u) + 0.25 * u * (1 - u) * (1 - u) - lerp(0.25, 0.8, clamp((g.v - 1.4) / 2)) * u * u * (1 - u) : 1, a = f.from, strike = f.strike, land = this.landing(f, strike)
    const pitch = (u < 0.55 ? lerp(a.pitch, 0.08, smooth(u / 0.55)) : lerp(0.08, strike, smooth((u - 0.55) / 0.4))) + (long ? 0.35 * bump(u * 1.4) : 0.12 * g.kick * 4 * bump(u * 1.6)), toe = lerp(a.toe, 0.05, smooth(u * 2.6)), at = f.at.lerpVectors(a.at, land, s); f.yaw = a.yaw + angleDelta(a.yaw, f.goalYaw) * smooth(u * 1.15)
    at.y = lerp(a.at.y, land.y, smooth(u)) + (long ? f.high * bump(u) : g.kick * bump(u * 1.12 + 0.02) + 0.012 * bump(u)); const clear = (long ? f.high * 0.5 : g.clear) * Math.min(1, bump(u) * 1.3 + (u < 0.5 ? 0 : 0)), low = f.under(pitch, toe), sn = Math.sin(f.yaw), cs = Math.cos(f.yaw), ground = Math.max(this.ground(at.x, at.z), this.ground(at.x + sn * 0.15, at.z + cs * 0.15)), need = ground + clear - low; if (at.y < need) at.y = need
    f.pitch = pitch; f.toe = toe; f.face(f.yaw, pitch)
  }
  /** Ankle at the moment the foot touches the ground. */
  private landing(f: Step, strike: number) { const p = f.plant.clone(), y = f.yaw, s = f.slope, at = f.at.clone(), q = f.turn.clone(), pi = f.pitch, to = f.toe; f.plant.copy(f.goal); f.yaw = f.goalYaw; this.floor(f); f.roll(strike); const r = LAND.copy(f.at); f.plant.copy(p); f.yaw = y; f.slope = s; f.at.copy(at); f.turn.copy(q); f.pitch = pi; f.toe = to; return r }

  /** For a place where his hips have to be: the right foot goes behind it before the knee comes down. */
  private stepped() { const t = this.want.spot; if (!t) return true; const ahead = this.along(t) - SOLE.ball - 0.262; if (Math.abs(this.along(this.feet[1].plant) - ahead) < 0.09) return true; this.step1(1, 0.12, ahead, 0.42, 0.06); return false }
  /** Down on the right knee, and up again. */
  private kneeling(dt: number, down: boolean) {
    const [L, S] = this.feet
    if (down && this.kneelAt < 0 && !this.moving && L.stands && S.stands && !this.kneel && this.stepped()) { this.kneelAt = 0; this.riseAt = -1; const ahead = this.along(S.plant) + (this.want.stance === 'kneel' ? 0.73 : 0.66); this.step1(0, this.want.stance === 'kneel' ? 0 : 0.13, ahead, 0.62, 0.06, 0.06); this.from.copy(this.root); const sn = Math.sin(this.face), cs = Math.cos(this.face), a = this.along(S.plant) + SOLE.ball + 0.262; if (this.want.spot) this.to.copy(this.want.spot); else this.to.set(this.root.x + sn * a, 0, this.root.z + cs * a) }
    if (this.kneelAt >= 0) {
      const t = (this.kneelAt += dt), way = smooth(clamp(t / 1.15)); this.root.x = lerp(this.from.x, this.to.x, way); this.root.z = lerp(this.from.z, this.to.z, way); const was = this.kneel; this.kneel = clamp((t - 0.22) / 1.0); if (was < 1 && this.kneel >= 1) this.bounce.v -= 0.16
      if (!down && this.kneel >= 1) { this.kneelAt = -1; this.riseAt = 0; this.from.copy(this.root); const sn = Math.sin(this.face), cs = Math.cos(this.face), a = this.along(L.plant) - 0.1; this.to.set(this.root.x + sn * a, 0, this.root.z + cs * a) }
    } else if (this.riseAt >= 0) {
      const t = (this.riseAt += dt), way = smooth(clamp(t / 1.2)); this.root.x = lerp(this.from.x, this.to.x, way); this.root.z = lerp(this.from.z, this.to.z, way); this.kneel = 1 - clamp((t - 0.12) / 1.05); if (t > 0.95 && S.stands && S.long === 0 && this.along(S.plant) < -0.3) this.step1(1, 0.12, 0.02, 0.6, 0.05); if (this.kneel <= 0 && S.stands) { this.riseAt = -1; this.kneel = 0 }
    }
  }
  private from = new THREE.Vector3(); private to = new THREE.Vector3()
  /** How far a place lies ahead of him. */
  private along(p: THREE.Vector3) { return (p.x - this.root.x) * Math.sin(this.face) + (p.z - this.root.z) * Math.cos(this.face) }

  /** Eye and line of the telescope, for a camera that looks through it, and how far the eye is off its middle. */
  scope(at: THREE.Vector3, turn: THREE.Quaternion, off: THREE.Vector2) {
    const g = this.body.gun, t = this.time, k = this.kick; at.copy(SCOPE.eye).setZ(0.23).applyQuaternion(g.turn).add(g.at); turn.copy(g.turn).multiply(HALF); const lost = 1 - this.aim, act = this.action.t < 1.75 ? 1 : 0
    return off.set(0.012 * wander(t * 1.1, 6) + k.turn.x * 1.6 + lost * 0.6 + act * 0.05 * wander(t * 5, 2), 0.014 * wander(t * 0.9, 7) - k.rise.x * 2.4 + k.body.x * 0.8 + lost * 1.1)
  }

  // ---- Head, rifle and hands ----
  private slung = false; private eyeWas = new THREE.Vector3(); private eye = new THREE.Vector3(-0.0315, 1.6885, 0.098); private aimTurn = new THREE.Quaternion(); private last = new THREE.Vector3(0, 0, 1)
  /** Small unrest of a man who holds his breath: radians up and to the left. */
  shake(t: number, out: THREE.Vector2) { const calm = 1, air = 0.0095 * (1 - this.calm) + 0.0007; return out.set(air * Math.sin(t * 1.9) + 0.35 * air * Math.sin(t * 0.83 + 1) + 0.0005 * wander(t * 2.1, 5) + 0.00022 * Math.max(0, Math.sin(t * 7.1)) ** 6 + 0.00007 * Math.sin(t * 52) * wander(t * 9, 1), 0.45 * air * wander(t * 1.3, 8) + 0.00006 * Math.sin(t * 47 + 1) * wander(t * 7, 3)).multiplyScalar(calm) }
  private arms(dt: number, t: number, breath: number, o: { arm: number; back: number; rise: number; ly: number; ty: number; k: number; go: number; jolt: number }) {
    const w = this.want, h = this.body, p = h.pose, gun = h.gun, b = h.body, aim = smooth(this.aim), act = this.action; act.t += dt; this.calm += ((aim > 0.99 && this.shot > 3 ? 1 : 0) - this.calm) * (1 - Math.exp(-dt * 0.4))
    // Line to the target, with the unrest of his hands and the blow of the shot.
    if (w.aim) { if (!this.eyeWas.y) this.eyeWas.copy(p.hips.at).setY(p.hips.at.y + 0.62); this.last.copy(w.aim).sub(this.eyeWas).normalize() } const d = this.last, un = this.shake(t, V2), up = Math.asin(clamp(d.y, -1, 1)) + un.x + o.rise, left = Math.atan2(d.x, d.z) + un.y - o.rise * 0.25
    const work = act.t < 1.75 ? smooth(act.t / 0.3) * (1 - smooth((act.t - 1.35) / 0.38)) : 0
    // Where he looks: ahead, at something, or through the telescope.
    const look = w.look ? A.copy(w.look).sub(B.copy(p.hips.at).setY(p.hips.at.y + 0.7)).normalize() : A.set(Math.sin(this.face), w.stance === 'beside' ? -0.75 : -0.1, Math.cos(this.face)); const hy = this.headYaw.to(clamp(angleDelta(this.face, Math.atan2(look.x, look.z)), -1.1, 1.1) + (w.look ? 0 : 0.12 * wander(t * 0.7, 4)), dt), hp = this.headPitch.to(-Math.asin(clamp(look.y, -0.9, 0.9)), dt)
    const free = Q1.setFromEuler(E.set(hp + 0.01 * breath, this.face + hy, 0, 'YXZ')), shock = o.jolt, cheek = Q2.setFromEuler(E.set(-up * 0.85 + 0.24 - work * 0.1 - shock * 0.35, left - 0.06, 0.24 - work * 0.12, 'YXZ')); p.head.slerpQuaternions(free, cheek, aim); const duck = this.duck; if (duck > 0) p.head.premultiply(Q1.setFromAxisAngle(A.set(Math.cos(this.face), 0, -Math.sin(this.face)), 0.5 * duck)); p.crane.setFromEuler(E.set(0.5 * this.weight.x + 0.6 * duck + aim * (0.72 - work * 0.2), 0, aim * (0.36 - work * 0.12))); b.trunk(p)
    // The rifle at the cheek: its telescope before his eye. Lowered: across the body, the butt under the right arm.
    const g1 = this.aimTurn.setFromEuler(E.set(-up - work * 0.05, left + work * 0.05, -0.02 - work * 0.1, 'YXZ')), eye = b.on('head', this.eye, B); const at1 = P1.copy(SCOPE.eye).applyQuaternion(g1).negate().add(eye); at1.addScaledVector(ZV_.set(0, 0, 1).applyQuaternion(g1), -o.back + work * 0.02); at1.y -= work * 0.035; if (this.aim > 0.5) this.eyeWas.lerp(eye, this.aim > 0.97 ? 0.06 : 1); else this.eyeWas.set(0, 0, 0)
    const cy = Math.atan2(CH.set(0, 0, 1).applyQuaternion(p.chest).x, CH.z), ready = w.ready, sway = this.armYaw.to(o.ty * -1.1, dt), dip = this.armPitch.to(o.ly * 0.35, dt), tk = clamp(this.tuck.to(w.tuck ?? 0, dt)), g0 = Q3.setFromEuler(E.set(lerp(lerp(0.36, 0.1, ready), -1.3, tk) + o.arm * -1.2 + 0.01 * breath, cy + lerp(lerp(0.85, 0.5, ready), 0.3, tk) + sway * 0.45, 0.12 + dip, 'YXZ')), at0 = b.on('chest', A.set(lerp(lerp(-0.045, -0.06, ready), -0.03, tk), lerp(lerp(1.135, 1.225, ready), 1.16, tk), lerp(lerp(0.25, 0.275, ready), 0.27, tk)), P0); at0.y += o.arm * 0.55 + 0.003 * breath
    // It hangs in his arms: seen from the pelvis it follows the chest late and swings past it.
    { const s = Math.sin(this.face), c = Math.cos(this.face), q = p.hips.at, x = at0.x - q.x, z = at0.z - q.z, side = c * x - s * z, on = s * x + c * z, up0 = at0.y - q.y, [a, d1, h1] = this.carry; if (!this.slung) { this.slung = true; a.set(side); d1.set(on); h1.set(up0) } const sw = o.go * 0.004 * Math.cos(TAU * (this.phase - 0.16)), fw = o.go * 0.008 * Math.cos(TAU * (this.phase * 2 - 0.3)), X1 = a.to(side + sw, dt), Z1 = Math.max(on - 0.012, d1.to(on + fw, dt)), Y1 = h1.to(up0, dt); at0.set(q.x + c * X1 + s * Z1, q.y + Y1, q.z - s * X1 + c * Z1) }
    // Up in an arc: the muzzle leads, the butt comes to the shoulder last.
    const lead = smooth(clamp(this.aim * 1.25)); gun.turn.slerpQuaternions(g0, g1, lead); gun.at.lerpVectors(at0, at1, aim); gun.at.y -= 0.02 * bump(aim); void BUTT
    // On his back: the rifle lies beside him in his right hand until he sits up.
    const T1 = this.tumble, laid = Math.max(T1.under, T1.flung); if (laid > 0 && !w.aim) { const out = T1.chin, G = b.on('chest', A.set(lerp(-0.42, -0.55, out), lerp(1.17, 1.36, out), lerp(0.08, 0.36, out)), P1); R.copy(p.chest).multiply(Q1.setFromUnitVectors(ZV, A.set(lerp(-0.34, -0.8, out), lerp(-1, 0.1, out), lerp(0.1, 0.7, out)).normalize())); gun.turn.slerp(R, laid); G.sub(A.copy(h.hold.grip.at).applyQuaternion(gun.turn)); gun.at.lerp(G, laid) }
    // On his shoulder by its sling, the muzzle down behind him, while both hands are needed.
    const hang = smooth(this.hung); gun.hung = hang > 0.5; if (hang > 0) { const low = o.k; R.setFromEuler(E.set(lerp(1.25, 0.42, low), this.face + Math.PI - 0.12, 0, 'YXZ')); b.on('hips', A.set(-0.25, lerp(1.0, 1.12, low), lerp(-0.1, -0.12, low)), P1); gun.turn.slerp(R, hang); gun.at.lerp(P1, hang) }
    this.hands(act, work, dt)
    if (w.stance === 'beside') this.beside(o.k * (1 - hang))
    if (this.bear > 0) this.grips(this.bear); else if (this.busyHands > 0 && this.works) this.skins(smooth(this.busyHands))
    this.guarding += clamp((w.guard && !w.aim ? 1 : 0) - this.guarding, -dt / 0.3, dt / 0.13); const arm0 = Math.max(smooth(this.guarding), T1.under); if (arm0 > 0) this.shields(arm0, T1.push, t); if (T1.flung > 0) this.flings(T1.flung, w.fall?.t ?? 1); if (laid > 0) p.head.multiply(Q1.setFromAxisAngle(XV, -0.3 * laid + 0.85 * T1.chin))
    if (this.tumble.hand > 0) this.props(smooth(this.tumble.hand) * this.tumble.on)
  }
  /** His left forearm across before his throat, the elbow out. That is what it gets. */ private guarding = 0
  private shields(k: number, push: number, t: number) {
    const h = this.body.pose.hands[0], q = this.body.pose.chest, tug = this.tumble.under * (1 - push), P = this.body.body.on('chest', A.set(0.15 * tug * swing(t), 1.48 + 0.1 * tug * pull(t), 0.33 + 0.07 * tug * pull(t) + 0.18 * push), P1), S = this.body.body.on('chest', B.set(0.184, 1.48, 0), C); const far = P.distanceTo(S); if (far > 0.5) P.sub(S).multiplyScalar(0.5 / far).add(S)
    R.copy(q).multiply(Q1.setFromEuler(E.set(-0.25, -1.25, 0.2, 'YXZ'))); h.at.lerp(P, k); h.turn.slerp(R, k); for (let n = 0; n < 21; n++) h.fingers[n] = lerp(h.fingers[n]!, CLOSED[n]!, k); h.pole.lerp(A.set(0.9, -0.35, 0.35).applyQuaternion(q), k)
  }
  /** Thrown through the air: the left arm flies out to the side and comes down beside him. */
  private flings(k: number, t: number) {
    const h = this.body.pose.hands[0], q = this.body.pose.chest, P = this.body.body.on('chest', A.set(0.5, lerp(1.42, 1.62, bump(t / 0.6)), lerp(0.42, -0.26, smooth(clamp((t - 0.12) / 0.45)))), P1), low = this.ground(P.x, P.z) + 0.05; if (P.y < low) P.y = low; const S = this.body.body.on('chest', B.set(0.184, 1.48, 0), C), far = P.distanceTo(S); if (far > 0.5) P.sub(S).multiplyScalar(0.5 / far).add(S)
    R.copy(q).multiply(Q1.setFromEuler(E.set(-0.1, 1.35, 0, 'YXZ'))); h.at.lerp(P, k); h.turn.slerp(R, k); for (let n = 0; n < 21; n++) h.fingers[n] = lerp(h.fingers[n]!, REST[n]! * 0.6, k); h.pole.lerp(A.set(0.4, -0.8, -0.3).applyQuaternion(q), k)
  }
  /** What a wolf on top of him holds, once his body has been laid: its left paw lies on his right shoulder, it stands beside his hips, and its teeth are in his left forearm. */
  readonly clutch = { paws: [new THREE.Vector3(), new THREE.Vector3()] as [THREE.Vector3, THREE.Vector3], feet: [new THREE.Vector3(), new THREE.Vector3()] as [THREE.Vector3, THREE.Vector3], teeth: new THREE.Vector3() }
  clutched() {
    const c = this.clutch, b = this.body.body, s = Math.sin(this.face), k = Math.cos(this.face); for (const i of [0, 1] as const) { const x = i ? 1 : -1; b.on('chest', A.set(x * 0.13, i ? 1.23 : 1.31, 0.17), c.paws[i]); const X = this.root.x + k * 0.33 * x + s * (i ? -0.1 : 0.06), Z = this.root.z - s * 0.33 * x + k * (i ? -0.1 : 0.06); c.feet[i].set(X, this.ground(X, Z), Z) }
    c.teeth.lerpVectors(b.arms[0].E, b.arms[0].W, 0.62).y += 0.01; return c
  }
  /** Down: the left hand flat on the ground beside and behind him. */
  private props(k: number) {
    const h = this.body.pose.hands[0], q = this.body.pose.hips.at, s = Math.sin(this.face), c = Math.cos(this.face), x = q.x + c * 0.36 - s * 0.24, z = q.z - s * 0.36 - c * 0.24, S = this.body.body.on('chest', A.set(0.184, 1.48, 0), C)
    P1.set(x, this.ground(x, z) + 0.05, z); const far = P1.distanceTo(S); if (far > 0.53) P1.sub(S).multiplyScalar(0.53 / far).add(S); R.setFromEuler(E.set(0.25, this.face + 0.75, 0, 'YXZ')); h.at.lerp(P1, k); h.turn.slerp(R, k); for (let n = 0; n < 21; n++) h.fingers[n] = lerp(h.fingers[n]!, REST[n]! * 0.5, k); h.pole.lerp(A.set(0.7, 0.1, -0.8).applyAxisAngle(UPV, this.face), k)
  }
  /** Where his hands are, for what they hold: the middle of each fist. */ readonly fists: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()]
  /** Both hands on the animal: first under its trunk, then one round its fore legs before his shoulder and one under its haunch, so that the hind legs hang free. */
  private grips(k: number) {
    const L = this.load, c = L.now ?? this.want.load, b = this.body.body, p = this.body.pose, q = c?.way === 1 ? smooth(clamp((L.share - 0.45) / 0.45)) : c?.way === -1 ? smooth(clamp((L.share - 0.5) / 0.45)) : 1
    if (c?.one) return this.oneHand(k)
    for (const i of [0, 1] as const) {
      const s = i ? -1 : 1, h = p.hands[i], at = b.on('chest', A.set(s * 0.215, 1.27, 0.235), P1), haunch = c ? (c.hand > 0) === (i === 1) : false; R.copy(p.chest).multiply(i ? FIST[1] : FIST[0])
      if (haunch) { const r = c?.round ?? 0; b.on('chest', A.set(s * 0.41, 1.45 + 0.08 * r, 0.07 - 0.05 * r), at); R.copy(p.chest).multiply(Q1.setFromEuler(E.set(-0.5, s * 0.5, s * 1.35, 'YXZ'))) }
      if (q < 1) { const m = L.hold, sn = Math.sin(this.face), cs = Math.cos(this.face); C.copy(m.at).addScaledVector(B.set(cs, 0, -sn), s * 0.27); C.x -= sn * 0.1; C.z -= cs * 0.1; C.y -= 0.12; Q1.setFromEuler(E.set(0.3, this.face - s * 0.2, s * 1.35, 'YXZ')); at.lerp(C, 1 - q); R.slerp(Q1, 1 - q) }
      // No arm is longer than it is.
      h.at.lerp(at, k); h.turn.slerp(R, k); const S = b.on('chest', A.set(s * 0.184, 1.48, 0), C), far = h.at.distanceTo(S); if (far > 0.53) h.at.sub(S).multiplyScalar(0.53 / far).add(S)
      for (let n = 0; n < 21; n++) h.fingers[n] = lerp(h.fingers[n]!, lerp(REST[n]!, CLOSED[n]!, haunch ? q * (0.35 + 0.2 * (c?.round ?? 0)) : q), k); h.pole.lerp(A.set(s * 0.5, -1, -0.15).applyAxisAngle(UPV, this.face), k); this.fists[i].set(0, -0.034, 0.088).applyQuaternion(h.turn).add(h.at)
    }
  }
  /** A small animal hangs from his left fist beside his leg, his right hand is at the sling of the rifle. */
  private oneHand(k: number) {
    const b = this.body.body, p = this.body.pose, S = b.on('chest', A.set(0.184, 1.48, 0), C), go = Math.sin(TAU * this.phase) * clamp(this.v / 1.4), sn = Math.sin(this.face), cs = Math.cos(this.face), q = p.hips.at
    // The wrist: a little before his hip, the elbow bent, so that the nose stays off the ground. It swings hardly at all.
    { const h = p.hands[0], side = 0.36, on = 0.13 + 0.035 * go; P1.set(q.x + cs * side + sn * on, S.y - 0.36, q.z - sn * side + cs * on); if (this.reach > 0) { B.copy(this.load.legs); B.y += 0.1; B.x -= sn * 0.07; B.z -= cs * 0.07; P1.lerp(B, this.reach) }
      const far = P1.distanceTo(S); if (far > 0.53) P1.sub(S).multiplyScalar(0.53 / far).add(S); R.setFromEuler(E.set(lerp(0.55, 0.95, this.reach), this.face, Math.PI * -0.5 + 0.2, 'YXZ')); h.at.lerp(P1, k); h.turn.slerp(R, k); for (let n = 0; n < 21; n++) h.fingers[n] = lerp(h.fingers[n]!, CLOSED[n]!, k); h.pole.lerp(A.set(0.45, -0.35, -1).applyAxisAngle(UPV, this.face), k); this.fists[0].set(0, -0.034, 0.088).applyQuaternion(h.turn).add(h.at) }
    { const h = p.hands[1], at = b.on('chest', A.set(-0.2, 1.335, 0.2), P1); R.copy(p.chest).multiply(FIST[1]); h.at.lerp(at, k); h.turn.slerp(R, k); for (let n = 0; n < 21; n++) h.fingers[n] = lerp(h.fingers[n]!, CLOSED[n]!, k); h.pole.lerp(A.set(-0.5, -1, -0.15).applyAxisAngle(UPV, this.face), k); this.fists[1].set(0, -0.034, 0.088).applyQuaternion(h.turn).add(h.at) }
  }
  private hold(i: 0 | 1, g: Grip, to: { at: THREE.Vector3; turn: THREE.Quaternion; fingers: number[] }) { const n = this.body.gun; void i; to.at.copy(g.at).applyQuaternion(n.turn).add(n.at); to.turn.copy(n.turn).multiply(g.turn); for (let k = 0; k < 21; k++) to.fingers[k] = g.fingers[k]!; return to }
  private hands(act: { t: number; thrown: boolean }, work: number, dt: number) {
    const h = this.body, p = h.pose, H = h.hold, t = act.t, gun = h.gun, face = Math.atan2(CH.set(0, 0, 1).applyQuaternion(p.chest).x, CH.z); void dt; void work
    this.hold(0, H.fore, p.hands[0]); /* Elbow on the knee: the hand sits a little further back under the wood. */ if (this.sit > 0) p.hands[0].at.addScaledVector(A.set(0, 0, -1).applyQuaternion(gun.turn), 0.085 * this.sit); const r = p.hands[1], finger = clamp((this.aim - 0.93) * 20); this.hold(1, H.grip, r); if (finger > 0) { const f = this.shot < 0.22 ? H.pulled : H.ready; for (let k = 0; k < 21; k++) r.fingers[k] = lerp(H.grip.fingers[k]!, f.fingers[k]!, finger) }
    gun.pull = this.shot < 0.22 ? 1 : 0
    // Bolt: up, back, forward, down. The hand leaves the grip and comes back to it.
    const T = (a: number, b: number) => smooth(clamp((t - a) / (b - a))); if (t < 1.75) {
      const open = T(0.36, 0.54) - T(1.16, 1.3), draw = T(0.52, 0.72) - T(0.86, 1.14); gun.open = open + (open > 0.99 ? draw : 0); if (t > 0.7 && !act.thrown) { act.thrown = true; this.eject?.() }
      const on = T(0.02, 0.34) * (1 - T(1.3, 1.68)), k = K.at.copy(H.knob.at).sub(BOREV).applyAxisAngle(ZV, -1.13 * open).add(BOREV); k.z -= 0.082 * (open > 0.99 ? draw : 0); K.turn.setFromAxisAngle(ZV, -0.62 * open).multiply(H.knob.turn); K.fingers = H.knob.fingers; const o = this.hold(1, K, O); C.set(-0.045, 0.012, -0.02).applyQuaternion(gun.turn).multiplyScalar(bump(on)); r.at.lerp(o.at, on).add(C); r.turn.slerp(o.turn, on); for (let n = 0; n < 21; n++) r.fingers[n] = lerp(r.fingers[n]!, o.fingers[n]!, on)
    } else gun.open = 0
    const a = smooth(this.aim), b = smooth(this.kneel); p.hands[0].pole.set(lerp(0.55, 0.12 + 0.34 * this.sit, a), -1, lerp(-0.45, 0.1, a) + 0.1 * b - 0.35 * this.sit).applyAxisAngle(UPV, face); p.hands[1].pole.set(-lerp(0.55, 0.95, a), lerp(-0.75, -0.62, a), lerp(-0.75, -0.25, a)).applyAxisAngle(UPV, face)
  }
  /** Beside the animal: the rifle stands on its butt in the right hand, the left lies on the fur. */
  private beside(k: number) {
    const p = this.body.pose, gun = this.body.gun, s = Math.sin(this.face), c = Math.cos(this.face), q = smooth(k), x = this.root.x - c * 0.3 + s * 0.22, z = this.root.z + s * 0.3 + c * 0.22, y = this.ground(x, z)
    R.setFromEuler(E.set(-1.36, this.face + 0.25, 0, 'YXZ')); P1.copy(BUTT).applyQuaternion(R).negate(); P1.x += x; P1.y += y + 0.01; P1.z += z; gun.turn.slerp(R, q); gun.at.lerp(P1, q); const r = this.hold(1, this.body.hold.tall, O), h = p.hands[1]; h.at.lerp(r.at, q); h.turn.slerp(r.turn, q); for (let n = 0; n < 21; n++) h.fingers[n] = lerp(h.fingers[n]!, r.fingers[n]!, q)
    const t = this.want.touch, l = p.hands[0]; if (t) { R.setFromEuler(E.set(0.35, this.face - 0.25, 0.1, 'YXZ')); C.copy(t).addScaledVector(A.set(0, 0, 1).applyQuaternion(R), -0.1); C.y += 0.035; l.at.lerp(C, q); l.turn.slerp(R, q); for (let n = 0; n < 21; n++) l.fingers[n] = lerp(l.fingers[n]!, REST[n]!, q) }
  }
}
/** Turn of a fist round a leg that comes down over the shoulder, seen from his chest: left, right. */
const FIST = [handTurn([-0.72, 0.62, 0.3], [0.15, -0.1, 1]), handTurn([0.72, 0.62, 0.3], [-0.15, -0.1, 1])] as const
const CLOSED = [0.5, 0.5, 0.2, 0.5, 0.5, 0, 0.95, 1.05, 0.7, 0, 1, 1.1, 0.7, 0, 1.05, 1.1, 0.75, 0, 1.1, 1.1, 0.75]
const REST = [0.2, 0.15, 0.05, 0.2, 0.15, -0.1, 0.22, 0.26, 0.18, -0.02, 0.24, 0.28, 0.18, 0.06, 0.26, 0.3, 0.2, 0.15, 0.3, 0.34, 0.22]
const HALF = new THREE.Quaternion(0, 1, 0, 0), LAND = new THREE.Vector3(), HIP = new THREE.Vector3(), V2 = new THREE.Vector2(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), Q3 = new THREE.Quaternion(), P0 = new THREE.Vector3(), P1 = new THREE.Vector3(), CH = new THREE.Vector3(), ZV_ = new THREE.Vector3(), BOREV = new THREE.Vector3(0, 0.055, 0), K: Grip = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), fingers: [] }, O: Grip = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), fingers: new Array(21).fill(0) as number[] }
