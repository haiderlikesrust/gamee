import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { realLight } from '../light'
import type { BikeAir } from './bikeair'
import { BikeLens } from './bikelens'
import { bikeSharp } from './bikepaint'
import { riderSharp } from './riderpaint'
import type { BikeState, RaceBike } from './bike'
import type { BikeMove } from './bikemove'
import type { RaceRider, RiderState } from './rider'

// Brings together how the bike moves, its shape, its rider and what flies off it.
// Twice or more the game steps (move.step), then once follow(), and once a picture show(between, dt):
// everything seen stands between two steps, so nothing jumps at any frame rate.
//
//   const ride = new BikeRide(ctx, move, bikeShape, riderShape, { air, own: true })
//   each step of the game:  move.step(hands); move.step(hands); ride.follow()
//   each picture:           ride.show(alpha, dt)      then camera, blur and sound read ride.object and ride.state

const enum K { v, lean, steer, front, back, spin0, spin1, gas, brake, rear, clutch, rpm, shake, tuck, sit, hang, look, up, dx, dy, dz, yaw, roll, air, curl, t, slope, rx, ry, rz, ryaw, many }
const P = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), N = new THREE.Vector3(), F = new THREE.Vector3(), L = new THREE.Vector3(), M = new THREE.Matrix4(), TAU = Math.PI * 2, clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)

export class BikeRide {
  /** Everything about it at the moment that is drawn. */ readonly state: BikeState & RiderState & { travel: [number, number, number, number]; spin: [number, number, number, number] } = { speed: 0, steer: 0, gas: 0, brake: 0, rpm: 0, travel: [0, 0, 0, 0], spin: [0, 0, 0, 0], lean: 0, dirt: 0, body: 1, wet: 0, flaps: [0, 0, 0], clutch: 0, gear: 0, rearBrake: 0, inGear: 1, tuck: 0, sit: 0, hang: 0, look: 0, shake: 0 }
  private a = new Float64Array(K.many); private b = new Float64Array(K.many); private pa = new Float64Array(7); private pb = new Float64Array(7); private jumped = true; private lying = false; private wait = 0; private skip = 0; private turn = 0
  private lens: BikeLens | null = null
  /** Metres from the camera in the last picture. BikeAir.show() writes it, when the camera stands. */ far = 0
  /** For post.boxes of the renderer: what moves with it. One for each bike; the own bike and its rider are kept sharp by their outline (bikelens.ts). */ readonly boxes: { object: THREE.Object3D; half: THREE.Vector3; middle: THREE.Vector3; own: boolean }[] = []
  constructor(readonly ctx: Ctx, readonly move: BikeMove, readonly bike: RaceBike, readonly rider: RaceRider | null, readonly o: { air?: BikeAir | null; own?: boolean; /** Number among all bikes. */ index?: number } = {}) { if (rider && rider.object.parent !== bike.object) bike.object.add(rider.object); const box = (to: THREE.Object3D, half: THREE.Vector3, middle: THREE.Vector3) => { const x = new THREE.Object3D(); to.add(x); this.boxes.push({ object: x, half, middle, own: !!o.own }) }, V = THREE.Vector3
    if (o.own) { // The lens keeps it sharp dot by dot (bikelens.ts); the box, too small to hold anything, only tells it that something here has a way of its own.
      box(bike.object, new V(1e-4, 1e-4, 1e-4), new V(0, -9, 0)); this.lens = BikeLens.of(realLight(ctx).renderer); const name = (g: number) => (bike.mesh.geometry.userData.skins as string[])[g]
      this.lens.add({ mesh: bike.mesh, material: bikeSharp(bike.rig, bike.chainX), skip: (g) => name(g) === 'glass' || name(g) === 'smear' }); if (rider) this.lens.add({ mesh: rider.mesh, material: riderSharp(rider.rig) })
    } else box(bike.object, new V(0.42, 0.66, 1.04), new V(0, 0.72, 0)); this.turn = (o.index ?? 0) % 3; this.follow(); this.follow() }
  get object() { return this.bike.object }
  /** After the steps of the bike in one step of the game. */
  follow() {
    const m = this.move, d = m.down, s = this.a; this.a = this.b; this.b = s; const p = this.pa; this.pa = this.pb; this.pb = p; p.set(m.now)
    s[K.v] = d.on ? Math.hypot(d.vx, d.vz) : m.v; s[K.lean] = m.lean; s[K.steer] = m.steer; s[K.front] = m.travel[0]!; s[K.back] = m.travel[1]!; s[K.spin0] = m.spin[0]!; s[K.spin1] = m.spin[1]!; s[K.gas] = m.gas; s[K.brake] = m.brake; s[K.rear] = m.rear; s[K.clutch] = m.clutch; s[K.rpm] = m.rpm; s[K.shake] = m.shake; s[K.tuck] = m.tuck; s[K.sit] = m.sit; s[K.hang] = m.hang; s[K.look] = m.look; s[K.up] = Math.max(m.wheelie, m.stoppie)
    s[K.dx] = d.x; s[K.dy] = d.y; s[K.dz] = d.z; s[K.yaw] = d.yaw; s[K.roll] = d.roll; s[K.air] = d.air; s[K.curl] = d.curl; s[K.t] = d.on ? d.t : 0; s[K.slope] = 0; s[K.rx] = m.x; s[K.ry] = m.y; s[K.rz] = m.z; s[K.ryaw] = m.yaw
    const q = this.pa, far = Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!); if (far > 3 + s[K.v]! * 0.1) { this.pa.set(p); this.a.set(s); this.jumped = true; this.o.air?.lift(this.o.index ?? 0) }
    this.o.air?.follow(this.o.index ?? 0, this)
  }
  /** Place and turn of one of the last two steps, for what flies off. */
  pose(last: boolean) { return last ? this.pb : this.pa }
  private at(i: K, k: number) { const a = this.a[i]!; return a + (this.b[i]! - a) * k }
  private round(i: K, k: number) { const a = this.a[i]!; let d = this.b[i]! - a; if (Math.abs(d) > Math.PI) d -= TAU * Math.round(d / TAU); return a + d * k }
  /** The road under it as one plane: along the wheels, and across with its bank. */
  private road(yaw: number) { const m = this.move, a = m.front, b = m.back; N.set(a.nx + b.nx, a.ny + b.ny, a.nz + b.nz).normalize(); F.set(Math.sin(yaw) * 1.44, a.y - b.y, Math.cos(yaw) * 1.44).normalize(); L.crossVectors(N, F).normalize(); N.crossVectors(F, L); return Q.setFromRotationMatrix(M.makeBasis(L, N, F)) }
  /** Once a picture. k: 0 the step before, 1 the last step. */
  show(k: number, dt: number, camera: THREE.Camera = this.ctx.camera) {
    const m = this.move, A = this.pa, B = this.pb, s = this.state, o = this.bike.object, down = m.down.on; k = clamp(k)
    o.position.set(A[0]! + (B[0]! - A[0]!) * k, A[1]! + (B[1]! - A[1]!) * k, A[2]! + (B[2]! - A[2]!) * k); Q.set(A[3]!, A[4]!, A[5]!, A[6]!); Q2.set(B[3]!, B[4]!, B[5]!, B[6]!); if (Q.dot(Q2) < 0) Q2.set(-Q2.x, -Q2.y, -Q2.z, -Q2.w); o.quaternion.set(Q.x + (Q2.x - Q.x) * k, Q.y + (Q2.y - Q.y) * k, Q.z + (Q2.z - Q.z) * k, Q.w + (Q2.w - Q.w) * k).normalize()
    s.speed = this.at(K.v, k); s.lean = this.at(K.lean, k); s.steer = this.at(K.steer, k); s.travel[0] = this.at(K.front, k); s.travel[2] = this.at(K.back, k)
    for (const [i, j] of [[K.spin0, 0], [K.spin1, 2]] as const) { const a = this.a[i]!, b = this.b[i]!; s.spin[j] = Math.abs(b - a) > 60 ? b : a + (b - a) * k }
    s.gas = this.at(K.gas, k); s.brake = this.at(K.brake, k); s.rearBrake = this.at(K.rear, k); s.clutch = this.at(K.clutch, k); s.rpm = this.at(K.rpm, k); s.shake = this.at(K.shake, k); s.tuck = this.at(K.tuck, k); s.sit = this.at(K.sit, k); s.hang = this.at(K.hang, k); s.look = this.at(K.look, k); s.gear = m.pedal; s.inGear = m.gear
    if (!this.o.air) this.far = P.setFromMatrixPosition(camera.matrixWorld).distanceTo(o.position); this.bike.update(dt, s)
    this.bike.onRoad(P.set(this.at(K.rx, k), this.at(K.ry, k) + 0.005, this.at(K.rz, k)), this.road(this.round(K.ryaw, k)), this.at(K.up, k))
    const r = this.rider; if (!r) return
    if (down) { r.fall(dt, { x: this.at(K.dx, k), y: this.at(K.dy, k), z: this.at(K.dz, k), yaw: this.round(K.yaw, k), roll: this.at(K.roll, k), air: this.at(K.air, k), curl: this.at(K.curl, k), t: Math.max(0.001, this.at(K.t, k)) }); this.lying = true; this.skip = 0 }
    else if (this.jumped || this.lying) { r.settle(s, this.bike); this.jumped = this.lying = false }
    else { // Rivals far away: his posture every second or third picture. He still goes along with the bike in each of them.
      const each = this.o.own || this.far < 22 ? 1 : this.far < 70 ? 2 : 4; this.wait += dt; if (++this.skip % each === this.turn % each) { r.pose(Math.min(this.wait, 0.1), s, this.bike); this.wait = 0 } }
    this.bike.kneeAt(down || Math.abs(s.hang ?? 0) < 0.3 ? null : r.knee((s.hang ?? 0) > 0 ? 'right' : 'left', P))
  }
  /** Takes it out of the lens again. Bike and rider have a dispose() of their own. */
  dispose() { if (this.lens) { this.lens.drop(this.bike.mesh); if (this.rider) this.lens.drop(this.rider.mesh); this.lens = null } }
  /** Fineness of a rival by its distance and the quality of the picture (2 is the best). Call it a few times a second. */
  fit(quality: number) { if (this.o.own) return; const d = this.far * (quality > 1 ? 1 : quality > 0 ? 1.7 : 2.6), n = d < 7 ? 0 : d < 24 ? 1 : d < 70 ? 2 : 3; this.bike.level(Math.max(n, quality > 1 ? 0 : 1) as 0 | 1 | 2 | 3); this.rider?.level(n as 0 | 1 | 2 | 3) }
}
