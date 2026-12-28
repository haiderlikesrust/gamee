import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { evening } from '../sky'
import { PARKED, type PlaneState, type RacePlane } from './plane'
import type { PlaneMove } from './planemove'
import { PlaneTrail } from './planetrail'
import { PlaneWash } from './planewash'
import { SmokeTrail } from './smoketrail'
import { Vapour } from './vapour'
import { foamMap } from './wake'

// Everything the air does around the race planes: smoke, vapour, spray from the water, flames and hot air. And the one place
// where a flight (planemove.ts) is put onto a plane that can be seen (plane.ts).
//
//   const air = new PlaneAir(ctx, planes)          planes: RacePlane[], at most as many as `most`
//   each step of the game:  move.step(hands) twice; air.follow(i, move, smoke 0 to 1)
//   once a picture:         air.show(i, move, dt); then, when the camera has its place: air.update(clock)
//   colour of the smoke:    air.smoke.tint[i].set(...);   after a jump: air.lift(i)

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
/** The oil goes into the exhaust, but the hot gas is clear until it has passed under the tail: the trail that can be seen hangs on this place. */
const NOZZLE = [0, -0.16, -3.4]
const EYE = new THREE.Vector3()

export class PlaneAir {
  readonly object = new THREE.Group(); readonly trail: PlaneTrail; readonly smoke: SmokeTrail; readonly vapour: Vapour; readonly wash: PlaneWash
  /** How damp the air is: 0 none, 1 an evening by the sea. */ damp = 1
  private readonly tip: readonly number[]; private readonly pops: number[]; private readonly gas: number[]; private readonly states: (PlaneState & { flaps: [number, number, number] })[]; private readonly breath: { slow: number; from: number; long: number; peak: number; next: number; n: number; now: number }[]
  constructor(private readonly ctx: Ctx, readonly planes: readonly RacePlane[], most = planes.length) {
    let i0 = 0; const q = ctx.renderer.touch ? Math.min(1, ctx.renderer.quality) : ctx.renderer.quality, s = planes[0]!.sockets; this.tip = s['tip left']!
    this.trail = new PlaneTrail(ctx, most); this.smoke = new SmokeTrail(this.trail, q); this.vapour = new Vapour(this.trail, q); this.wash = new PlaneWash(this.trail, foamMap(ctx.renderer.three), q, Object.keys(s).filter((k) => k.startsWith('exhaust')).map((k) => s[k]!))
    this.pops = new Array(most).fill(0); this.gas = new Array(most).fill(0); this.breath = Array.from({ length: most }, () => ({ slow: 1, from: -9, long: 0.2, peak: 0, next: -9, n: i0++, now: 0 })); this.states = Array.from({ length: most }, () => ({ ...PARKED, flaps: [0, 0, 0] as [number, number, number] }))
    this.object.name = 'plane air'; this.object.add(this.smoke.object, this.vapour.object, this.wash.object); ctx.scene.add(this.object)
  }
  /** Once each step of the game, with the state after it. */
  follow(i: number, m: PlaneMove, smoke = 0) {
    const g = Math.abs(m.load), tips = this.damp * smooth(5.9, 8.4, g) * smooth(45, 80, m.speed), water = m.y - m.height, wet = water < 0.6 ? 1 : 0, wash = wet * smooth(7.6, 3, m.height) * smooth(30, 80, m.speed) * (0.55 + 0.45 * clamp(g / 3)) * (0.35 + 0.65 * clamp(Math.cos(m.bank)))
    this.trail.write(i, m, { smoke, vapour: tips, wash, water, tip: this.tip, nozzle: NOZZLE }); this.smoke.follow(i, m.clock, smoke); this.vapour.follow(i, m.clock, tips); this.wash.follow(i, m.clock, wash)
    // A breath over the wing roots answers a pull that grows, not one that is held: some flickers of a tenth to a quarter of a second with pauses, then clear air again.
    const b = this.breath[i]!, t = m.clock; if (t < b.from - 1 || t - b.from > 30) { b.from = b.next = t - 1; b.slow = g } b.slow += (g - b.slow) * 0.04; const rise = g - b.slow
    if (t >= b.next && g > 5.4 && m.speed > 65) { const r = (k: number) => { const v = Math.sin((b.n + k) * 127.1) * 43758.5453; return v - Math.floor(v) }; b.n += 8; const want = smooth(0.8, 3, rise) * smooth(5.4, 7.4, g) * (0.55 + 0.45 * r(1)); if (want > 0.1) { b.from = t; b.long = 0.1 + 0.17 * r(2); b.peak = want; b.next = t + b.long + 0.05 + 0.22 * r(3) * r(3) } }
    const w = (t - b.from) / b.long; b.now = w >= 0 && w < 1 ? this.damp * b.peak * smooth(0, 0.22, w) * smooth(1, 0.45, w) : 0
    // Gas shut at high revs: what is left burns in the pipes.
    if (this.gas[i]! - m.gas > 0.02 && m.rpm > 0.6) this.pops[i] = 1; else this.pops[i]! *= 0.93; if (m.rpm > 0.03 && m.rpm < 0.25) this.pops[i] = Math.max(this.pops[i]!, 0.55 + 0.45 * Math.sin(m.clock * 23) * Math.sin(m.clock * 9.1)); this.gas[i] = m.gas
  }
  /** Puts the plane where the flight has it, flaps, stick and head too. */
  show(i: number, m: PlaneMove, dt: number, look?: readonly [number, number]) {
    const p = this.planes[i]!, s = this.states[i]!, o = p.object; o.position.set(m.x, m.y, m.z); o.quaternion.set(m.qx, m.qy, m.qz, m.qw); o.updateMatrixWorld(true)
    s.speed = m.speed; s.steer = clamp(m.bank * 0.35, -0.5, 0.5) * -1; s.gas = m.gas; s.rpm = m.rpm; s.lean = m.bank; s.flaps[0] = m.flaps[0]; s.flaps[1] = m.flaps[1]; s.flaps[2] = m.flaps[2]; s.height = m.height; s.flex = m.flex; s.shake = m.shake
    // He looks where the bend goes: up through the canopy, and a little into it.
    s.look = look ?? [clamp(-Math.sin(m.bank) * 0.55 * smooth(1.5, 5, m.load), -0.7, 0.7), clamp(-0.05 - 0.05 * m.load * smooth(2, 5, m.load), -0.42, 0.1)]; p.update(dt, s); return s
  }
  lift(i: number) { this.trail.lift(i); this.smoke.lift(i); this.vapour.lift(i); this.wash.lift(i); this.pops[i] = 0; const b = this.breath[i]!; b.from = b.next = -9; b.now = 0; b.slow = 1 }
  /** Once a picture, after planes and camera have their places. t: clock of the flights. */
  update(t: number, camera: THREE.PerspectiveCamera = this.ctx.camera) {
    this.trail.update(t, camera); EYE.setFromMatrixPosition(camera.matrixWorld); const high = this.ctx.renderer.height * (this.ctx.renderer.scale ?? 1), dark = 1.15 - 0.9 * evening.day
     this.vapour.update(camera, high); this.wash.update(camera, high); this.smoke.update(t, camera, high)
    this.planes.forEach((p, i) => { const s = this.states[i]!, b = this.breath[i]!; this.vapour.place(i, t, p.object, b.now, s.flex ?? 0, EYE, b.n); this.smoke.place(i, p.object, EYE); const run = s.rpm > 0.02 ? 1 : 0; this.wash.place(i, t, p.object, EYE, { turn: Math.atan2(p.rig.joints.value[1]!.elements[1]!, p.rig.joints.value[1]!.elements[0]!), smear: p.rig.smear.value, dish: p.rig.spin.value, fire: 0, pops: this.pops[i]! * run, hot: run * (0.35 + 0.65 * s.gas), bright: dark }) })
  }
  dispose() { this.object.removeFromParent(); this.smoke.dispose(); this.vapour.dispose(); this.wash.dispose(); this.trail.dispose() }
}
