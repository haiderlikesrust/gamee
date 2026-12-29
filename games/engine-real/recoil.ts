import * as THREE from 'three'
import { clamp, damp, lerp, smooth, type Vec3 } from '../engine/math'
import type { GunKind } from './guns'

// How guns feel: numbers for ten weapons, and the springs that move a gun in
// the hands when it fires, turns, walks, lands and breathes.

export interface GunStats {
  name: string
  /** Holding the trigger keeps firing. */
  auto: boolean
  /** Shots per second. */
  rate: number
  magazine: number; spare: number
  damage: number; pellets: number; range: number
  /** Cone in radians from the hip and aiming. */
  spread: number; aimSpread: number
  /** Seconds. A shotgun takes this per shell. */
  reload: number; emptyReload: number
  /** Camera angle when aiming, for player.aimFov, and seconds to raise the sights. The angle is meant for a view of 70 degrees; a narrower view gets the same magnification. */
  aimFov: number; aimTime: number
  /** Sound of ctx.audio.play and its pitch. */
  sound: string; pitch: number
  kick: Kick
}
interface Kick {
  /** Camera climb per shot in radians, and share of it that goes sideways. */
  up: number; side: number
  /** Gun: metres back, radians of muzzle rise, radians of roll. */
  back: number; rise: number; roll: number
  /** Stiffness and damping of the return. Heavy guns are slow. */
  stiff: number; damp: number
  /** Sideways pull of each shot in a burst, -1 left to 1 right. Repeats from the fourth last. */
  path: readonly number[]
}
const K = (up: number, side: number, back: number, rise: number, roll: number, stiff: number, damp: number, path: readonly number[] = [0, 0.3, -0.2]): Kick => ({ up, side, back, rise, roll, stiff, damp, path })
const S = (name: string, auto: boolean, rate: number, magazine: number, spare: number, damage: number, pellets: number, range: number, spread: number, aimSpread: number, reload: number, emptyReload: number, aimFov: number, aimTime: number, sound: string, pitch: number, kick: Kick): GunStats => ({ name, auto, rate, magazine, spare, damage, pellets, range, spread, aimSpread, reload, emptyReload, aimFov, aimTime, sound, pitch, kick })
/** Balanced starting numbers. Copy and change what your game needs. */
export const GUN_STATS: Record<GunKind, GunStats> = {
  pistol: S('Pistol', false, 6.5, 15, 60, 34, 1, 60, 0.016, 0.0022, 1.7, 2.0, 58, 0.16, 'pistol', 1, K(0.017, 0.25, 0.021, 0.12, 0.05, 330, 25)),
  smg: S('Submachine gun', true, 14, 32, 160, 21, 1, 55, 0.024, 0.0045, 2.0, 2.5, 54, 0.19, 'pistol', 1.12, K(0.0068, 0.55, 0.011, 0.02, 0.018, 420, 27, [0, 0.2, 0.5, 0.7, 0.3, -0.4, -0.7, -0.3])),
  rifle: S('Carbine', true, 12, 30, 150, 30, 1, 110, 0.02, 0.0018, 2.15, 2.75, 50, 0.24, 'rifle', 1, K(0.0098, 0.42, 0.017, 0.026, 0.022, 380, 25, [0, 0.1, -0.2, 0.4, 0.7, 0.5, -0.1, -0.6, -0.5, 0.2])),
  marksman: S('Marksman rifle', false, 4.5, 20, 80, 62, 1, 200, 0.034, 0.0006, 2.5, 3.1, 40, 0.31, 'rifle', 0.82, K(0.026, 0.22, 0.026, 0.05, 0.03, 270, 22)),
  shotgun: S('Pump shotgun', false, 1.15, 6, 36, 14, 9, 32, 0.05, 0.036, 0.62, 0.62, 58, 0.26, 'shotgun', 1, K(0.055, 0.2, 0.042, 0.13, 0.06, 190, 17)),
  sniper: S('Bolt rifle', false, 0.72, 5, 35, 140, 1, 400, 0.06, 0.0001, 2.7, 3.5, 30, 0.38, 'cannon', 1.5, K(0.06, 0.14, 0.05, 0.085, 0.045, 170, 16)),
  lmg: S('Machine gun', true, 11, 100, 300, 33, 1, 130, 0.034, 0.004, 5.2, 5.9, 52, 0.4, 'rifle', 0.86, K(0.0105, 0.62, 0.019, 0.02, 0.03, 330, 23, [0, 0.4, -0.5, 0.7, -0.3, 0.2, -0.8, 0.6])),
  launcher: S('Rocket launcher', false, 0.6, 1, 6, 220, 1, 160, 0.03, 0.006, 3.4, 3.4, 54, 0.42, 'cannon', 1, K(0.05, 0.15, 0.06, 0.06, 0.06, 130, 14)),
  knife: S('Knife', false, 1.8, 1, 0, 90, 1, 2.2, 0, 0, 0, 0, 74, 0.1, 'swing', 1.2, K(0, 0, 0, 0, 0, 300, 24)),
  grenade: S('Frag grenade', false, 0.8, 1, 3, 150, 1, 30, 0, 0, 0, 0, 74, 0.1, 'click', 0.7, K(0, 0, 0, 0, 0, 300, 24)),
}

/** What the player is doing. Anything left out is read from ctx.player. */
export interface GunState { speed: number; grounded: boolean; aim: number; lookX: number; lookY: number; sliding?: boolean; sprinting?: boolean; crouching?: boolean; /** Sideways speed, right is positive. */ side?: number; /** Upward speed. */ rise?: number; /** Way walked in radians, half a turn for each step: player.stride. Left out, the gun counts steps of its own. */ stride?: number }

/** Six springs for the gun: right, up, back, pitch, yaw, roll. */
export class Motion {
  /** Offset to add to the gun, in view space: metres and radians. */
  readonly at = new THREE.Vector3(); readonly turn = new THREE.Vector3()
  /** 0 to 1, how far each stance is taken. */
  sprint = 0; slide = 0; air = 0; crouch = 0; moving = 0
  /** Shots since the trigger was pressed, fades by itself. */
  heat = 0
  private x = new Float64Array(6); private v = new Float64Array(6); private phase = 0; private clock = Math.random() * 9; private lagX = 0; private lagY = 0; private lagVX = 0; private lagVY = 0; private lean = 0; private fall = 0; private was = true; private step = 0; private bob = 0; private sink = 0
  private stiff: number; private damping: number
  constructor(readonly kick: Kick) { this.stiff = kick.stiff; this.damping = kick.damp }

  /** One shot. Returns how far the camera should climb. */
  fire(strength: number, aim: number, out: { up: number; side: number }) {
    const k = this.kick, n = Math.floor(this.heat), p = k.path, i = n < p.length ? n : p.length - 4 + ((n - p.length) % 4), pull = p[Math.max(0, i)]! + (Math.random() - 0.5) * 0.5, s = strength, v = this.v
    v[2]! += k.back * s * 34; v[1]! += k.back * s * lerp(5, 1.4, aim) * (0.7 + Math.random() * 0.6); v[0]! += pull * k.back * s * 5
    v[3]! += k.rise * s * lerp(26, 13, aim); v[4]! -= pull * k.rise * s * 9; v[5]! += (Math.random() < 0.5 ? -1 : 1) * k.roll * s * 22 * (0.5 + Math.random() * 0.5)
    this.heat += 1
    out.up = k.up * strength * (n === 0 ? 1.25 : 1 - Math.min(0.35, n * 0.03)) * lerp(1, 0.9, aim); out.side = -pull * k.up * k.side * strength
    return out
  }
  /** Pushes the gun: a bump, a click home, a heavy landing. */
  push(right: number, up: number, back: number, pitch = 0, yaw = 0, roll = 0) { const v = this.v; v[0]! += right; v[1]! += up; v[2]! += back; v[3]! += pitch; v[4]! += yaw; v[5]! += roll }

  update(dt: number, st: GunState) {
    const { x, v } = this, free = 1 - st.aim * 0.86, on = st.grounded && !st.sliding, kx = this.stiff, c = this.damping
    this.clock += dt
    for (let i = 0; i < 6; i++) { const soft = i > 2 ? 0.62 : 1; v[i]! += (-kx * soft * x[i]! - c * v[i]!) * dt; x[i]! += v[i]! * dt }
    this.heat = Math.max(0, this.heat - dt * 7)
    this.moving = damp(this.moving, on ? clamp(st.speed / 5.4, 0, 1.3) : 0, 9, dt)
    this.sprint = damp(this.sprint, st.sprinting && st.aim < 0.2 && st.speed > (this.sprint > 0.5 ? 2.4 : 3) ? 1 : 0, 8.5, dt); this.slide = damp(this.slide, st.sliding ? 1 : 0, 9, dt); this.air = damp(this.air, st.grounded ? 0 : 1, 7, dt); this.crouch = damp(this.crouch, st.crouching ? 1 : 0, 9, dt)
    // Going down on a knee and getting up again takes the arms along: the gun sinks on the way and comes back.
    this.sink = damp(this.sink, Math.abs((st.crouching ? 1 : 0) - this.crouch), 15, dt)
    // Landing: the arms give, then catch the gun.
    if (!st.grounded) this.fall = Math.max(this.fall, -(st.rise ?? 0)); else { if (!this.was) this.push(0, -Math.min(1.1, 0.12 + this.fall * 0.085), 0, -Math.min(1.5, this.fall * 0.12), 0, (Math.random() - 0.5) * 0.6); this.fall = 0 }
    if (this.was && !st.grounded && (st.rise ?? 0) > 2) this.push(0, -0.3, 0, 0.5, 0, 0)
    this.was = st.grounded
    // The gun trails behind the view and swings past it when the turn stops.
    const tx = clamp(st.lookX * 1.5, -0.09, 0.09), ty = clamp(st.lookY * 1.5, -0.07, 0.07)
    this.lagVX += ((tx - this.lagX) * 170 - this.lagVX * 19) * dt; this.lagX += this.lagVX * dt; this.lagVY += ((ty - this.lagY) * 170 - this.lagVY * 19) * dt; this.lagY += this.lagVY * dt
    this.lean = damp(this.lean, clamp((st.side ?? 0) / 6, -1, 1), 7, dt)
    // Steps: the body drops on each foot and shifts over it.
    if (st.stride !== undefined) this.phase = st.stride
    else this.phase += dt * lerp(4.1, 5.6, this.sprint) * (0.35 + 0.65 * Math.min(1.2, st.speed / 5.4)) * 2 * (this.moving > 0.04 ? 1 : 0)
    this.bob = damp(this.bob, this.moving, 8, dt); this.step = Math.sin(this.phase)
    const b = this.bob * lerp(1, 0.1, st.aim), run = this.sprint, a = Math.sin(this.phase), d = Math.cos(this.phase * 2), t = this.clock, calm = lerp(1, 0.55, this.crouch) * lerp(1, 0.32, st.aim)
    const br = Math.sin(t * 1.35), br2 = Math.sin(t * 0.83 + 1.2)
    this.at.set(
      x[0]! + a * lerp(0.0075, 0.022, run) * b - this.lagX * 0.16 * free - this.lean * 0.006 * free + br2 * 0.0011 * calm,
      x[1]! + (d * lerp(0.0045, 0.013, run) - 0.003) * b + this.lagY * 0.14 * free + br * 0.0017 * calm - this.air * 0.012 * free - this.crouch * 0.004 * free - this.sink * 0.06 * free,
      x[2]! + Math.abs(a) * 0.004 * b + this.moving * 0.006 * free,
    )
    this.turn.set(
      x[3]! + d * lerp(0.004, 0.02, run) * b + this.lagY * 0.75 * free + this.lagY * 0.05 + br * 0.0023 * calm + this.air * 0.04 * free - this.sink * 0.16 * free,
      x[4]! + a * lerp(0.006, 0.05, run) * b + this.lagX * 0.85 * free + this.lagX * 0.05 + br2 * 0.0021 * calm,
      x[5]! + a * lerp(0.008, 0.035, run) * b + this.lagX * 0.7 * free - this.lean * 0.055 * lerp(1, 0.4, st.aim) + this.slide * 0.22 * free + this.sink * 0.12 * free,
    )
  }
}

/** Rows of [time, values...], time from 0 to 1. Eases in and out of each row. */
export type Track = readonly (readonly number[])[]
export function sample(track: Track, t: number, out: Float64Array | number[], n: number) {
  let i = 0
  while (i < track.length - 2 && t > track[i + 1]![0]!) i++
  const a = track[i]!, b = track[Math.min(i + 1, track.length - 1)]!, f = b === a ? 0 : smooth((t - a[0]!) / Math.max(1e-6, b[0]! - a[0]!))
  for (let k = 0; k < n; k++) out[k] = lerp(a[k + 1] ?? 0, b[k + 1] ?? 0, f)
  return out
}

// ---- What the hands do ---------------------------------------------------------

/** A hand on a gun: wrist, where the fingers point, where its back faces. In gun space, or in the view with view. */
export interface Grip {
  at: Vec3; z: Vec3; y: Vec3
  /** The way it slides when a clip moves it: a magazine goes down, a bolt back. */ axis?: Vec3
  right?: true; view?: true
  /** Fingers start from this pose. wrap closes them until they touch the gun, without a pose they always close. */
  pose?: 'open' | 'relaxed' | 'fist' | 'grip' | 'pinch' | 'flat' | 'support' | 'along'; wrap?: true; thumb?: false; max?: number
  /** Point the index finger lies on. */ press?: Vec3
}
/** [time, spot, slide] */
type Key = readonly [number, string, number?]
type Span = readonly [number, number]
export interface Clip {
  seconds?: number
  /** Gun: left, up, ahead in metres, then turns: muzzle down, muzzle left, left side up. */
  gun: Track
  left?: readonly Key[]; right?: readonly Key[]
  /** Bolt or pump back, handle, cover: each 0 to 1. */
  part?: Track
  at: readonly (readonly [number, string])[]
  /** When the magazine is in the left hand, falls, is out of sight, and when a shell is in the hand. */
  mag?: Span; falls?: Span; gone?: Span; shell?: Span; carry?: string
}
export interface Hold {
  /** The grip in the view: metres left, up, ahead. Turns as in a clip. */
  hip: Vec3; lean: Vec3
  /** Lens of the gun at the hip and aiming, and distance from the eye to the sight. */
  fov: number; aimFov: number; eye: number
  sprint: readonly number[]; shoulderL: Vec3; shoulderR: Vec3
  spots: Record<string, Grip>
  /** How far the forearms line up with the hands, 0 to 1. */ follow?: number
  reload?: string; emptyReload?: string; cycle?: { clip: string; seconds: number; wait: number }
  /** Middle of a shell at the loading port. */ shells?: Vec3
  prop?: 'mag' | 'round'; travel?: { parts: readonly string[]; by: Vec3; turn?: number }; charge?: Vec3; pump?: number
  /** Stays open after the last shot. */ locks?: true; small?: true; noAim?: true
}
const O = [0, 0, 0, 0, 0, 0] as const, pouch: Grip = { view: true, at: [0.17, -0.42, 0.2], z: [-0.35, -0.5, 0.75], y: [0.75, 0.2, 0.6], pose: 'grip' }
const TILT = [0.03, 0.055, 0.03, -0.36, -0.12, 0.85] as const
/** Reload of an empty gun: the magazine drops by itself, then the action is let go. */
const empty = (end: readonly Key[], [work, home]: Span, gun?: Track): Clip => ({
  gun: gun ?? [[0, ...O], [0.07, 0, 0.025, -0.01, -0.12, 0.04, -0.22], [0.16, 0.002, 0.02, -0.01, -0.22, 0.03, -0.1], [0.34, 0.016, 0.066, 0.03, -0.33, -0.05, 0.46], [0.56, 0.014, 0.058, 0.03, -0.29, -0.04, 0.46], [0.63, 0.012, 0.074, 0.03, -0.36, -0.03, 0.38], [0.74, 0.008, 0.045, 0.01, -0.18, -0.06, 0.16], [0.82, -0.002, 0.032, 0, -0.13, -0.1, 0.1], [0.89, 0, 0.012, 0, -0.03, 0, 0.02], [1, ...O]],
  left: [[0, 'fore'], [0.25, 'pouch'], [0.38, 'pouch'], [0.52, 'mag', 0.11], [0.58, 'mag', 0.03], [0.625, 'mag'], [0.67, 'mag'], ...end, [0.98, 'fore'], [1, 'fore']],
  falls: [0.06, 0.28], gone: [0.28, 0.36], mag: [0.36, 0.65], at: [[0.06, 'out'], [0.3, 'cloth'], [0.62, 'in'], [work, 'bolt'], [home, 'home']],
})
/** Machine gun: cover up, box off, box on, belt in, cover down, and the handle when it was empty. */
const belt = (cock: boolean): Clip => { const k = cock ? 0.87 : 1, T = (r: Track): Track => r.map(([t, ...v]) => [t! * k, ...v]), H = (r: readonly Key[]): Key[] => r.map(([t, n, v]) => [t * k, n, v]); return {
  gun: [...T([[0, ...O], [0.07, 0.02, 0.03, 0, -0.06, -0.06, 0.1], [0.14, 0.025, 0.015, 0, -0.02, -0.08, 0.16], [0.24, 0.04, 0.07, 0.03, -0.2, -0.16, 0.36], [0.37, 0.04, 0.07, 0.03, -0.22, -0.16, 0.38], [0.6, 0.04, 0.065, 0.03, -0.19, -0.16, 0.36], [0.66, 0.036, 0.075, 0.03, -0.24, -0.14, 0.3], [0.74, 0.025, 0.02, 0, -0.04, -0.08, 0.18], [0.86, 0.025, 0.02, 0, -0.03, -0.08, 0.14], [0.895, 0.02, 0.006, 0, 0.04, -0.05, 0.08]]), ...(cock ? [[0.85, 0.01, 0.03, 0, -0.1, -0.05, 0.12], [0.91, 0.01, 0.026, -0.02, -0.12, -0.05, 0.12]] : []), [1, ...O]],
  left: [...H([[0, 'fore'], [0.07, 'cover'], [0.085, 'cover'], [0.14, 'coverUp'], [0.24, 'mag'], [0.27, 'mag'], [0.35, 'mag', 0.15], [0.4, 'pouch'], [0.43, 'pouch'], [0.53, 'mag', 0.14], [0.65, 'mag'], [0.68, 'mag'], [0.73, 'feed'], [0.78, 'feed'], [0.835, 'coverUp'], [0.89, 'cover'], [0.91, 'cover']]), ...(cock ? [[0.85, 'catch'], [0.87, 'catch'], [0.92, 'catch', 0.065], [0.94, 'catch', 0.02]] as Key[] : []), [0.985, 'fore'], [1, 'fore']],
  part: [...T([[0, 0, 0, 0], [0.085, 0, 0, 0], [0.14, 0, 0, 1], [0.835, 0, 0, 1], [0.89, 0, 0, 0]]), ...(cock ? [[0.87, 0, 0, 0], [0.92, 0, 1, 0], [0.935, 0, 0, 0]] : []), [1, 0, 0, 0]],
  mag: [0.26 * k, 0.665 * k], at: [[0.1 * k, 'pin'], [0.27 * k, 'out'], [0.4 * k, 'cloth'], [0.64 * k, 'in'], [0.76 * k, 'shell'], [0.88 * k, 'home'], ...(cock ? [[0.88, 'bolt']] as const : [])],
} }
/** Every movement. Times run from 0 to 1. */
export const MOVES: Record<string, Clip> = {
  raise: { gun: [[0, 0.02, -0.26, -0.05, 0.8, 0.25, 0.4], [0.62, 0, 0.004, 0, -0.05, 0.01, -0.03], [0.82, 0, -0.002, 0, 0.012, 0, 0.006], [1, ...O]], at: [[0.1, 'cloth']] },
  lower: { gun: [[0, ...O], [1, 0.02, -0.28, -0.05, 0.85, 0.2, 0.4]], at: [[0.1, 'cloth']] },
  mag: {
    gun: [[0, ...O], [0.1, 0.012, 0.05, 0.02, -0.26, -0.03, 0.36], [0.19, 0.014, 0.052, 0.03, -0.24, -0.04, 0.44], [0.32, 0.022, 0.082, 0.035, -0.36, -0.08, 0.54], [0.56, 0.024, 0.088, 0.035, -0.35, -0.09, 0.54], [0.7, 0.018, 0.068, 0.03, -0.31, -0.06, 0.48], [0.76, 0.012, 0.074, 0.03, -0.35, -0.04, 0.38], [0.86, 0.004, 0.03, 0.01, -0.12, 0, 0.16], [1, ...O]],
    left: [[0, 'fore'], [0.13, 'mag'], [0.18, 'mag'], [0.29, 'mag', 0.1], [0.36, 'pouch'], [0.39, 'pouch'], [0.49, 'mag', 0.1], [0.64, 'mag', 0.03], [0.75, 'mag'], [0.8, 'mag'], [0.96, 'fore'], [1, 'fore']],
    mag: [0.17, 0.77], at: [[0.18, 'out'], [0.38, 'cloth'], [0.745, 'in']],
  },
  magSmall: {
    gun: [[0, ...O], [0.1, 0.0, 0.05, 0.03, -0.24, 0.16, 0.3], [0.19, 0.0, 0.072, 0.05, -0.28, 0.24, 0.42], [0.32, 0.0, 0.112, 0.07, -0.38, 0.3, 0.5], [0.56, 0.0, 0.12, 0.07, -0.38, 0.32, 0.52], [0.7, 0.0, 0.1, 0.06, -0.34, 0.26, 0.46], [0.76, 0.0, 0.098, 0.05, -0.4, 0.2, 0.38], [0.86, 0.02, 0.03, 0.01, -0.1, -0.05, 0.16], [1, ...O]],
    left: [[0, 'fore'], [0.13, 'mag'], [0.18, 'mag'], [0.29, 'mag', 0.09], [0.36, 'pouch'], [0.39, 'pouch'], [0.49, 'mag', 0.09], [0.64, 'mag', 0.03], [0.75, 'mag'], [0.8, 'mag'], [0.96, 'fore'], [1, 'fore']],
    mag: [0.17, 0.77], at: [[0.18, 'out'], [0.36, 'cloth'], [0.745, 'in']],
  },
  magEmpty: empty([[0.77, 'catch', 0.03], [0.805, 'catch'], [0.84, 'catch', 0.01]], [0.8, 0.805]),
  /** The right thumb drops the catch while the left hand comes back. */
  slideStop: empty([[0.83, 'fore'], [0.9, 'fore']], [0.86, 0.861], [[0, ...O], [0.07, 0, 0.025, 0.02, -0.12, 0.06, -0.2], [0.16, 0, 0.03, 0.04, -0.24, 0.12, 0.05], [0.34, 0.0, 0.112, 0.07, -0.38, 0.3, 0.5], [0.56, 0.0, 0.114, 0.06, -0.36, 0.28, 0.5], [0.63, 0.0, 0.1, 0.05, -0.42, 0.22, 0.42], [0.76, 0, 0.055, 0.03, -0.2, 0.1, 0.16], [0.86, 0, 0.035, 0.01, -0.12, 0.04, 0.06], [0.885, 0, 0.03, 0.02, -0.06, 0.03, 0.04], [1, ...O]]),
  rackHandle: { ...empty([[0.75, 'catch'], [0.78, 'catch'], [0.85, 'catch', 0.06], [0.88, 'catch', 0.05]], [0.79, 0.855]), part: [[0, 0, 0], [0.78, 0, 0], [0.85, 1, 1], [0.875, 0, 0], [1, 0, 0]] },
  pump: {
    gun: [[0, ...O], [0.16, 0, -0.004, -0.02, -0.05, 0.02, -0.03], [0.4, -0.004, -0.014, -0.03, -0.1, 0.05, -0.1], [0.72, 0, -0.002, 0.012, 0.02, 0, 0.02], [1, ...O]],
    part: [[0, 0, 0], [0.12, 0, 0], [0.42, 1, 0], [0.5, 1, 0], [0.8, 0, 0], [1, 0, 0]], left: [[0, 'fore'], [0.12, 'fore'], [0.42, 'fore', 0.085], [0.5, 'fore', 0.085], [0.8, 'fore'], [1, 'fore']], at: [[0.2, 'bolt'], [0.4, 'eject']],
  },
  bolt: {
    gun: [[0, ...O], [0.16, 0.05, 0.006, 0.075, -0.03, 0.1, 0.16], [0.3, 0.054, 0.012, 0.075, -0.05, 0.11, 0.26], [0.52, 0.05, 0.004, 0.055, -0.1, 0.12, 0.22], [0.73, 0.048, 0.008, 0.08, -0.02, 0.1, 0.17], [0.83, 0.04, 0.002, 0.06, 0, 0.07, 0.06], [1, ...O]],
    part: [[0, 0, 0], [0.17, 0, 0], [0.31, 0, 1], [0.5, 1, 1], [0.55, 1, 1], [0.72, 0, 1], [0.83, 0, 0], [1, 0, 0]], right: [[0, 'grip'], [0.17, 'bolt'], [0.31, 'boltUp'], [0.5, 'boltUp', 0.082], [0.55, 'boltUp', 0.082], [0.72, 'boltUp'], [0.83, 'bolt'], [1, 'grip']], at: [[0.24, 'bolt'], [0.48, 'eject']],
  },
  shellsStart: { gun: [[0, ...O], [1, ...TILT]], left: [[0, 'fore'], [1, 'pouch']], at: [[0.2, 'cloth']] },
  shell: { gun: [[0, ...TILT], [0.68, 0.034, 0.066, 0.03, -0.42, -0.16, 0.88], [1, ...TILT]], left: [[0, 'pouch'], [0.42, 'port', 0.055], [0.6, 'port', 0.012], [0.72, 'port'], [1, 'pouch']], shell: [0, 0.71], at: [[0.67, 'shell']] },
  shellsEnd: { gun: [[0, ...TILT], [1, ...O]], left: [[0, 'pouch'], [0.85, 'fore'], [1, 'fore']], at: [[0.3, 'cloth']] },
  belt: belt(false), beltEmpty: belt(true),
  rocket: {
    gun: [[0, ...O], [0.14, 0.03, 0.0, -0.1, -0.1, 0.2, 0.1], [0.3, 0.035, 0.02, -0.12, -0.16, 0.26, 0.14], [0.6, 0.035, 0.02, -0.12, -0.14, 0.26, 0.14], [0.76, 0.03, 0.022, -0.15, -0.2, 0.24, 0.1], [0.86, 0.01, 0.01, -0.04, -0.05, 0.05, 0.03], [1, ...O]],
    left: [[0, 'fore'], [0.2, 'pouch'], [0.34, 'pouch'], [0.55, 'mag', 0.2], [0.6, 'mag', 0.17], [0.74, 'mag'], [0.79, 'mag'], [1, 'fore']], mag: [0.3, 0.77], at: [[0.25, 'cloth'], [0.74, 'in']],
  },
  slash: { seconds: 0.46, gun: [[0, ...O], [0.2, -0.07, 0.11, -0.02, -0.5, -0.1, 0.5], [0.36, 0.08, 0.07, 0.13, -0.32, 0.75, 0.75], [0.5, 0.22, 0.0, 0.1, -0.26, 1.6, 0.8], [0.62, 0.27, -0.07, 0.03, -0.2, 1.9, 0.85], [1, ...O]], at: [[0.2, 'swish'], [0.38, 'hit']] },
  back: { seconds: 0.48, gun: [[0, ...O], [0.24, 0.22, 0.08, 0, -0.2, 1.1, 0.2], [0.4, 0.12, 0.05, 0.13, 0.1, 0.1, -0.9], [0.54, -0.04, 0.02, 0.1, 0.1, -0.9, -1.1], [0.66, -0.1, -0.05, 0.03, 0.1, -1.2, -1.1], [1, ...O]], at: [[0.24, 'swish'], [0.42, 'hit']] },
  stab: { seconds: 0.5, gun: [[0, ...O], [0.26, -0.01, 0.03, -0.11, 0.3, 0.1, 0.25], [0.45, 0.08, 0.07, 0.24, 0.62, 0.05, 0.3], [0.58, 0.075, 0.06, 0.2, 0.62, 0.05, 0.3], [1, ...O]], at: [[0.26, 'swish'], [0.44, 'hit']] },
  throw: {
    gun: [[0, ...O], [0.14, 0.05, 0.02, 0.05, -0.1, 0.25, 0.15], [0.3, 0.045, 0.015, 0.05, -0.08, 0.2, 0.1], [0.46, -0.1, 0.17, -0.2, -0.95, -0.1, -0.35], [0.5, -0.1, 0.18, -0.21, -1.0, -0.1, -0.35], [0.6, 0.06, 0.15, 0.25, 0.7, 0.2, 0.1], [0.7, 0.13, -0.1, 0.18, 1.3, 0.3, 0.2], [0.8, 0.06, -0.32, 0, 0.6, 0, 0], [1, ...O]],
    part: [[0, 0], [0.22, 0], [0.32, 1], [1, 1]], left: [[0, 'fore'], [0.15, 'pin'], [0.21, 'pin'], [0.32, 'pin', 0.1], [0.44, 'fore'], [1, 'fore']], at: [[0.22, 'pin'], [0.48, 'swish'], [0.58, 'hit'], [0.82, 'cloth']],
  },
  whip: { gun: [[0, ...O], [0.24, -0.05, 0.08, -0.08, -0.6, -0.3, -0.3], [0.45, 0.12, 0.02, 0.1, 0.2, 0.7, 0.5], [0.58, 0.14, -0.02, 0.08, 0.3, 0.8, 0.55], [1, ...O]], at: [[0.24, 'swish'], [0.42, 'hit']] },
  butt: { gun: [[0, ...O], [0.22, 0.02, 0.0, -0.06, -0.12, 0.35, 0.3], [0.42, 0.09, 0.05, 0.13, -0.25, 1.15, 0.75], [0.55, 0.1, 0.045, 0.12, -0.2, 1.2, 0.75], [1, ...O]], at: [[0.24, 'swish'], [0.4, 'hit']] },
  lookSmall: {
    gun: [[0, ...O], [0.15, 0.03, 0.045, 0.0, -0.2, 0.5, 0.3], [0.22, 0.034, 0.05, 0.0, -0.24, 0.58, 0.36], [0.44, 0.032, 0.05, 0.0, -0.2, 0.52, 0.32], [0.58, 0.075, 0.06, 0.0, -0.3, -0.6, -0.5], [0.8, 0.078, 0.06, 0.0, -0.26, -0.56, -0.46], [0.93, 0, 0.004, 0, -0.03, 0, 0.02], [1, ...O]],
    at: [[0.05, 'cloth'], [0.46, 'cloth'], [0.82, 'cloth']],
  },
  /** For guns with a scope, further from the eye. */
  lookLong: {
    gun: [[0, ...O], [0.14, 0.05, -0.01, 0.1, -0.2, -0.42, 0.3], [0.2, 0.054, -0.006, 0.11, -0.22, -0.48, 0.36], [0.4, 0.054, -0.006, 0.11, -0.2, -0.45, 0.34], [0.56, 0.05, 0.0, 0.14, -0.24, 0.5, -0.5], [0.8, 0.05, 0.0, 0.14, -0.22, 0.46, -0.47], [0.93, 0, 0.004, 0, -0.03, 0, 0.02], [1, ...O]],
    at: [[0.05, 'cloth'], [0.45, 'cloth'], [0.82, 'cloth']],
  },
  look: {
    gun: [[0, ...O], [0.14, 0.03, 0.03, -0.02, -0.25, -0.55, 0.35], [0.2, 0.034, 0.034, -0.02, -0.28, -0.62, 0.42], [0.4, 0.034, 0.034, -0.02, -0.26, -0.58, 0.4], [0.56, 0.07, 0.035, -0.03, -0.3, 0.75, -0.75], [0.8, 0.07, 0.035, -0.03, -0.28, 0.7, -0.72], [0.93, 0, 0.004, 0, -0.03, 0, 0.02], [1, ...O]],
    at: [[0.05, 'cloth'], [0.45, 'cloth'], [0.82, 'cloth']],
  },
}
/** Same grip on every gun with a pistol grip: hand relative to a point 3 cm below the trigger line. */
const pistolGrip = (y: number, z: number, press: Vec3): Grip => ({ right: true, at: [-0.0045, y + 0.022, z - 0.071], z: [-0.24, -0.24, 0.94], y: [-1, 0.05, -0.25], press })
/** The free hand under the barrel. The thumb lies along the side and points ahead, as shooters do it: seen from behind, that reads as a hand. */
const under = ([x, y, z]: Vec3): Grip => ({ at: [x - 0.001, y - 0.011, z - 0.006], z: [-0.52, 0.12, 0.84], y: [0.55, -0.8, 0.45], axis: [0, 0, -1], pose: 'along', wrap: true, thumb: false })
const magHand = (at: Vec3, axis: Vec3, max?: number): Grip => ({ at, z: [-0.95, 0.12, 0.2], y: [0.2, 0, 1], axis, max }), slap = (at: Vec3): Grip => ({ at, z: [-0.35, 0.35, 0.86], y: [0.9, -0.1, 0.4], pose: 'flat', axis: [1, 0, 0] })
const guardHand: Grip = { view: true, at: [0.15, -0.215, 0.27], z: [-0.42, 0.42, 0.8], y: [0.62, 0.72, -0.1], pose: 'relaxed' }
/** Hand on the knob of a bolt, turned up by an angle around the barrel. */
const knob = (x: number, y: number, z: number): Grip => ({ right: true, at: [x - 0.042, y - 0.042, z - 0.078], z: [0.3, 0.38, 0.88], y: [-0.82, -0.5, 0.1], pose: 'pinch', axis: [0, 0, -1] })
const two = { fov: 50, shoulderL: [0.23, -0.33, -0.16], shoulderR: [-0.2, -0.27, -0.34], sprint: [0.03, 0.035, 0.03, 0.2, 0.78, -0.42] } as const, one = { ...two, small: true, follow: 0.22, shoulderL: [0.21, -0.4, -0.06], shoulderR: [-0.2, -0.38, -0.08], sprint: [0.02, -0.02, -0.06, -0.35, 0.45, -0.2] } as const
/** How each gun is carried and worked. */
export const HOLDS: Record<GunKind, Hold> = {
  pistol: {
    ...one, hip: [-0.06, -0.118, 0.315], lean: [-0.02, 0.05, -0.03], aimFov: 22, eye: 0.42,
    spots: { grip: { right: true, at: [-0.0035, -0.0165, -0.1315], z: [-0.24, -0.27, 0.93], y: [-1, 0.05, -0.25], press: [0, -0.0065, 0.0235] }, fore: { at: [0.054, -0.068, -0.089], z: [-0.2, 0.12, 0.97], y: [0.94, -0.26, 0.23], pose: 'support' }, mag: { at: [0.068, -0.128, -0.052], z: [-0.93, 0.25, 0.25], y: [0.3, -0.25, 0.92], axis: [0, -0.955, -0.296], max: 0.8 }, pouch },
    reload: 'magSmall', emptyReload: 'slideStop', prop: 'mag', travel: { parts: ['slide'], by: [0, 0, -0.04] }, locks: true,
  },
  smg: {
    ...two, hip: [-0.094, -0.142, 0.245], lean: [-0.02, 0.025, -0.02], aimFov: 25, eye: 0.24,
    spots: { grip: pistolGrip(-0.0355, -0.0555, [0, -0.002, 0.0255]), fore: under([0.052, -0.012, 0.115]), mag: magHand([0.068, -0.1, 0.118], [0, -0.995, 0.08]), catch: { at: [0.062, 0.02, 0.062], z: [-0.42, 0.4, 0.82], y: [0.88, 0.0, 0.45], pose: 'grip', axis: [0, 0, -1] }, pouch },
    reload: 'mag', emptyReload: 'rackHandle', prop: 'mag', travel: { parts: ['bolt'], by: [0, 0, -0.044] }, charge: [0, 0, -0.06],
  },
  rifle: {
    ...two, hip: [-0.094, -0.146, 0.235], lean: [-0.02, 0.025, -0.02], aimFov: 25, eye: 0.24,
    spots: { grip: pistolGrip(-0.03, -0.0555, [0, 0.004, 0.0255]), fore: under([0.056, 0.002, 0.172]), mag: magHand([0.074, -0.108, 0.13], [0, -0.98, 0.17]), catch: slap([0.062, -0.004, -0.008]), pouch },
    reload: 'mag', emptyReload: 'magEmpty', prop: 'mag', travel: { parts: ['bolt'], by: [0, 0, -0.052] }, locks: true,
  },
  marksman: {
    ...two, hip: [-0.102, -0.162, 0.250], lean: [-0.02, 0.025, -0.02], aimFov: 17.7, eye: 0.16,
    spots: { grip: pistolGrip(-0.031, -0.055, [0, 0.004, 0.0255]), fore: under([0.058, 0.002, 0.22]), mag: magHand([0.076, -0.075, 0.142], [0, -0.995, 0.09]), catch: slap([0.064, -0.004, -0.012]), pouch },
    reload: 'mag', emptyReload: 'magEmpty', prop: 'mag', travel: { parts: ['bolt'], by: [0, 0, -0.06] }, locks: true,
  },
  shotgun: {
    ...two, hip: [-0.094, -0.136, 0.260], lean: [-0.02, 0.025, -0.02], aimFov: 26, eye: 0.25,
    spots: { grip: { right: true, at: [-0.0135, -0.006, -0.166], z: [-0.2, -0.12, 0.97], y: [-0.95, -0.22, -0.22], press: [0, -0.005, 0.0255] }, fore: under([0.056, -0.022, 0.222]), port: { at: [0.045, -0.072, -0.004], z: [-0.4, 0.56, 0.72], y: [0.5, -0.66, 0.5], pose: 'pinch', axis: [0.35, -0.9, -0.2] }, pouch },
    reload: 'shell', cycle: { clip: 'pump', seconds: 0.44, wait: 0.15 }, shells: [0, 0.004, 0.07], travel: { parts: ['bolt'], by: [0, 0, -0.058] }, pump: -0.085,
  },
  sniper: {
    ...two, hip: [-0.104, -0.166, 0.245], lean: [-0.02, 0.025, -0.02], aimFov: 17.2, eye: 0.157,
    spots: { grip: pistolGrip(-0.0325, -0.054, [0, 0.0025, 0.0255]), fore: under([0.064, -0.022, 0.205]), mag: magHand([0.076, -0.055, 0.138], [0, -1, 0]), bolt: knob(-0.046, 0.0365, -0.085), boltUp: knob(-0.049, 0.0854, -0.085), pouch },
    reload: 'mag', prop: 'mag', cycle: { clip: 'bolt', seconds: 0.92, wait: 0.24 }, travel: { parts: ['bolt'], by: [0, 0, -0.082], turn: -0.95 },
  },
  lmg: {
    ...two, hip: [-0.104, -0.160, 0.255], lean: [-0.02, 0.025, -0.02], aimFov: 26, eye: 0.25,
    spots: {
      grip: pistolGrip(-0.0365, -0.056, [0, -0.003, 0.0265]), fore: under([0.06, -0.026, 0.225]), mag: { at: [0.094, -0.082, 0.022], z: [-0.12, 0.38, 0.92], y: [0.98, 0.1, 0.1], axis: [0.72, -0.7, 0] }, pouch,
      cover: { at: [0.062, 0.122, -0.052], z: [-0.7, -0.12, 0.7], y: [0.15, 0.96, 0.24], pose: 'relaxed' }, coverUp: { at: [0.07, 0.275, 0.0], z: [-0.6, 0.35, 0.7], y: [0.1, 0.9, -0.42], pose: 'relaxed' }, feed: { at: [0.082, 0.138, 0.034], z: [-0.66, -0.3, 0.68], y: [0.4, 0.9, 0.15], pose: 'pinch' }, catch: { at: [0.088, 0.02, 0.05], z: [-0.4, 0.3, 0.86], y: [0.88, 0.0, 0.45], pose: 'grip', axis: [0, 0, -1] },
    },
    reload: 'belt', emptyReload: 'beltEmpty', prop: 'mag', charge: [0, 0, -0.065],
  },
  launcher: {
    ...two, hip: [-0.117, -0.176, 0.290], lean: [-0.02, 0.03, -0.02], aimFov: 26, eye: 0.25,
    spots: { grip: pistolGrip(-0.0335, -0.0535, [0, -0.0015, 0.0265]), fore: { at: [0.0045, 0.001, 0.121], z: [0.24, -0.24, 0.94], y: [1, 0.05, -0.25] }, mag: { at: [0.066, 0.026, 0.33], z: [-0.6, 0.1, 0.79], y: [0.6, -0.78, 0.2], axis: [0, 0, 1] }, pouch },
    reload: 'rocket', prop: 'round',
  },
  knife: { ...one, noAim: true, hip: [-0.095, -0.125, 0.3], lean: [0.62, 0.28, 0.35], aimFov: 50, eye: 0.3, spots: { grip: { right: true, at: [-0.005, -0.006, -0.069], z: [-0.24, -0.06, 0.97], y: [-1, 0.02, -0.25] }, fore: guardHand } },
  grenade: { ...one, noAim: true, hip: [-0.095, -0.115, 0.31], lean: [0.1, 0.35, 0.1], aimFov: 50, eye: 0.3, spots: { grip: { right: true, at: [-0.017, -0.026, -0.086], z: [-0.24, 0.1, 0.96], y: [-1, -0.05, -0.25] }, fore: guardHand, pin: { at: [0.112, 0.034, -0.046], z: [-0.88, 0.16, 0.42], y: [0.3, 0.72, -0.55], pose: 'pinch', axis: [1, -0.1, -0.1] } } },
}
