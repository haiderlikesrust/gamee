import * as THREE from 'three'
import { bone, COUNT, type Frame, type Rig } from './bones'
import { clamp, lerp, smooth, wrap } from './poses'
import type { Pose, V3 } from './types'

// A beast of prey that holds another animal with its teeth. The rules only say that it holds, where and how firmly. The jaws close on a real
// point of the other one's skin, worked out from its pose in the same picture: neck and head turn to it, the trunk gives way for what the neck
// cannot reach, and the feet stay where they stand. So nothing glides: when the skin moves, the head moves.

/** Told by the rules, the same everywhere: whom it holds, on which side of the body (1 left), from where it comes (yaw in the world), how firmly (0 to 1) and how hard it shakes. near: how far its trunk has gone over to the place the picture gives the body, if that is not the same as k. */
export interface Grip { herd: number; i: number; spot: keyof typeof SPOTS; side: 1 | -1; way: number; k: number; shake: number; near?: number }
/** Where one bites, in metres of a body drawn as tall as a deer: the back of the hind leg just above the hock, the neck from above, and what is eaten first when it lies. */
export const SPOTS = { leg: [0.115, 0.58, -0.56], neck: [0.05, 1.36, 0.66], belly: [0.16, 0.74, -0.12], flank: [0.2, 0.86, -0.05], breast: [0.17, 0.72, 0.3], ham: [0.2, 0.9, -0.5] } as const satisfies Record<string, V3>
/** What the walker is asked for, in its own metres in the world: the place of the teeth, how much it counts, where the head comes from, its tilt and how wide the jaws are. */
export interface Bite { x: number; y: number; z: number; k: number; way: number; pitch: number; roll: number; jaw: number }

const Q = new THREE.Quaternion(), E = new THREE.Euler(), T = new THREE.Vector3(), M = new THREE.Vector3(), D = new THREE.Vector3(), O = new THREE.Vector3()
/** Between the teeth, seen from the joint of the head; the lower jaw opens downwards, so the middle sinks with it. */
const teeth = (o: THREE.Vector3, mouth: V3, jaw: number) => o.set(mouth[0], mouth[1] - jaw * 0.09, mouth[2])
/** Bends neck, head and trunk of a frame until the teeth are at b. x, z, y0, yaw: where the body stands. */
export function reach(rig: Rig, f: Frame, o: Pose, b: Bite, mouth: V3, x: number, z: number, y0: number, yaw: number) {
  const k = smooth(b.k), s = Math.sin(yaw), c = Math.cos(yaw), dx = b.x - x, dz = b.z - z; rig.pose(f, o); T.set(dx * c - dz * s, b.y - y0, dx * s + dz * c)
  f.jaw = lerp(f.jaw, b.jaw, clamp(b.k * 1.6)); f.chew *= 1 - k
  // From the place where its teeth would be without it.
  teeth(M, mouth, f.jaw).applyQuaternion(Q.set(o.bones[63]!, o.bones[64]!, o.bones[65]!, o.bones[66]!)).add(rig.skull); T.lerpVectors(M, T, k); O.copy(T)
  f.headYaw += wrap(b.way - yaw - f.headYaw) * k; f.headPitch = lerp(f.headPitch, b.pitch, k); f.headRoll = lerp(f.headRoll, b.roll, k); f.ears[1] = lerp(f.ears[1], 0.8, k); f.ears[3] = lerp(f.ears[3], 0.8, k); f.gazeYaw *= 1 - k; const y = f.bladeY, down = clamp(rig.neckRoot.y - T.y - 0.28, 0, 0.75) * 0.55 * k; f.bladeY -= down; f.hipY -= down * 0.25
  for (let i = 0; i < 6; i++) {
    teeth(M, mouth, f.jaw).applyQuaternion(Q.setFromEuler(E.set(-f.headPitch, f.headYaw, f.headRoll, 'YXZ'))); if (i) rig.pose(f, o); else { rig.pose(f, o) }
    D.copy(T).sub(M).sub(rig.neckRoot); const l = Math.max(D.length(), 1e-3), up = Math.asin(clamp(D.y / l, -1, 1)), side = Math.atan2(D.x, D.z); f.neckUp = up; f.neckSide = side; const own = rig.neck(up, side); f.neckLong = clamp(l / own, 0.94, 1.08)
    const rest = l - own * f.neckLong; f.x += (D.x / l) * rest; f.z += (D.z / l) * rest; f.bladeY = Math.max(y - 0.62, f.bladeY + (D.y / l) * rest)
    // What is still missing after the pose is put on top of the aim.
    rig.pose(f, o); M.add(rig.skull); T.add(O).sub(M)
  }
  rig.pose(f, o)
}

/** What of a beast of prey is in the way of the legs of the other one: from bone to bone, and how thick with half a leg of a deer (metres of the drawn body). */
const SOLID = [['chest1', 'pelvis', 0.27], ['chest1', 'neck1', 0.24], ['neck1', 'neck4', 0.17], ['armFL', 'cannonFL', 0.1], ['cannonFL', 'hoofFL', 0.09], ['armFR', 'cannonFR', 0.1], ['cannonFR', 'hoofFR', 0.09]] as const
/** Fills the fence. own: metres of one of its own, world: from its own metres to the world, prey: metres of one of the other. */
export function fenceOf(pose: Pose, own: number, world: (v: THREE.Vector3) => void, prey: number, out: Float32Array | null) {
  const o = out ?? new Float32Array(SOLID.length * 7), b = pose.bones; SOLID.forEach(([from, to, r], n) => { for (const [k, name] of [from, to].entries()) { const i = bone(name) * 7; D.set(b[i + 4]!, b[i + 5]!, b[i + 6]!); world(D); D.divideScalar(prey).toArray(o, n * 7 + k * 3) } o[n * 7 + 6] = (r * own) / prey }); return o
}

/** A point on the skin and the way out of it, as the pose bends them. */
export function onSkin(raw: { p: Float32Array; n: Float32Array; bone: Uint8Array; weight: Uint8Array }, rest: readonly { at: V3 }[], pose: Pose, v: number, at: THREE.Vector3, out: THREE.Vector3) {
  const b = pose.bones; at.set(0, 0, 0); out.set(0, 0, 0); let all = 0
  for (let j = 0; j < 4; j++) { const w = raw.weight[v * 4 + j]! / 255, n = raw.bone[v * 4 + j]!; if (!w || n >= COUNT) continue; const a = n * 7, r = rest[n]!.at; Q.set(b[a]!, b[a + 1]!, b[a + 2]!, b[a + 3]!); D.set(raw.p[v * 3]! - r[0], raw.p[v * 3 + 1]! - r[1], raw.p[v * 3 + 2]! - r[2]).applyQuaternion(Q); at.x += (D.x + b[a + 4]!) * w; at.y += (D.y + b[a + 5]!) * w; at.z += (D.z + b[a + 6]!) * w; D.fromArray(raw.n, v * 3).applyQuaternion(Q); out.addScaledVector(D, w); all += w }
  at.divideScalar(all || 1); out.normalize()
}
/** The point of the skin nearest to a spot. */
export function spotOf(raw: { p: Float32Array }, spot: V3, side: 1 | -1) { let best = 0, d = 1e9; for (let i = 0; i < raw.p.length; i += 3) { const e = (raw.p[i]! - spot[0] * side) ** 2 + (raw.p[i + 1]! - spot[1]) ** 2 + (raw.p[i + 2]! - spot[2]) ** 2; if (e < d) { d = e; best = i / 3 } } return best }

/** Follows a thing that moves without staying behind, and takes the quick to and fro of the legs out of it. */
class Follow { x = 0; v = 0; to(t: number, w: number, dt: number) { const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; this.x += 0; for (let i = 0; i < n; i++) { const e = t - this.x; this.v += e * w * w * h; this.x += (this.v + 1.6 * w * e) * h } return this.x } }
/** One that holds on: where its trunk goes while its teeth stay in the skin. */
export class Held {
  private readonly fx = new Follow(); private readonly fz = new Follow(); private fresh = true; private t = 0; readonly bite: Bite = { x: 0, y: 0, z: 0, k: 0, way: 0, pitch: 0, roll: 0, jaw: 0 }
  /** at: the bitten point, preyX, preyZ: the place the rules gave the other one. neck: metres from the root of the neck to the teeth, root: from its middle to the root of the neck. Writes the place of the trunk into to. */
  place(dt: number, g: Grip, at: THREE.Vector3, preyX: number, preyZ: number, yaw: number, neck: number, root: number, to: { x: number; z: number; brace?: number }) {
    neck *= 1 + 0.07 * (to.brace ?? 0)
    const rx = at.x - preyX, rz = at.z - preyZ; if (this.fresh) { this.fresh = false; this.fx.x = rx; this.fz.x = rz; this.fx.v = this.fz.v = 0 } this.fx.to(rx, 7, dt); this.fz.to(rz, 7, dt); const k = smooth(g.near ?? g.k)
    const x = preyX + this.fx.x - Math.sin(g.way) * neck - Math.sin(yaw) * root, z = preyZ + this.fz.x - Math.cos(g.way) * neck - Math.cos(yaw) * root; to.x = lerp(to.x, x, k); to.z = lerp(to.z, z, k)
  }
  /** size: metres of the world for one of its own. */
  aim(dt: number, g: Grip, at: THREE.Vector3, size: number, brace = 0): Bite {
    // Dragged along it jerks its head from side to side, never twice the same.
    this.t += dt; const b = this.bite, T = this.t, jerk = brace * (Math.sin(T * 12.4) * 0.6 + Math.sin(T * 19.7 + 1) * 0.4) * (0.6 + 0.4 * Math.sin(T * 3.3)), s = g.shake * Math.sin(T * 21), k = g.k; b.x = at.x / size; b.y = at.y / size; b.z = at.z / size; b.k = k; b.way = g.way + s * 0.2 + jerk * 0.3; b.pitch = lerp(-0.08, -0.62, clamp((0.42 - at.y + this.floor) / 0.32)); b.roll = g.side * (g.spot === 'leg' ? -0.75 : -0.5) + s * 0.35 + jerk * 0.3; b.jaw = k < 0.8 ? 0.55 : lerp(0.55, 0.3, smooth((k - 0.8) / 0.2)); return b
  }
  /** Height of the ground there. */ floor = 0
}
