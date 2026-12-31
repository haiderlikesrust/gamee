import * as THREE from 'three'
import { clamp, lerp, smooth } from '../../engine/math'
import type { Hunter } from './hunter'

// An animal on the shoulders of the hunter. Its body stays the one that fell: the same loose points, only that his shoulders and his hands
// hold some of them now. The trunk lies across his back behind the neck, the fore legs come over one shoulder into one hand, the other hand
// lies under the haunch and the hind legs hang free beside that arm. Neck, head and feet hang, swing after his steps and lie against him where they meet him.

/** What holds an animal, in metres of the world. */
export interface Hold {
  /** Middle of the trunk and its turn (z towards the head, y towards the back), and how firmly it is held, 0 to 1. */ at: THREE.Vector3; turn: THREE.Quaternion; k: number
  /** What it cannot sink into: from, to, radius at both ends, eight numbers each. */ rods: Float64Array
  /** The hand round the fore legs and the one round the hind legs, and how firmly each holds. */ hands: [THREE.Vector3, THREE.Vector3]; grip: [number, number]
}
export const RODS = 10
export interface Carrying { /** On which side its head hangs: 1 left, -1 right. */ hand: 1 | -1; /** Lifting (1) or laying down (-1), 0 on his way. */ way: 1 | 0 | -1; /** Seconds since that began, and when it lies on his shoulders or on the ground. */ t: number; on: number; /** 1 for a round body: the hand at its haunch pushes from below instead of holding the leg. */ round?: number; /** A small one, held by the hind legs in his left hand. */ one?: boolean; /** Where the middle of it comes to lie when he lays it down. */ to?: { x: number; z: number } }

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0)
/** Works out, picture by picture, where his shoulders and hands hold it. */
export class Load {
  readonly hold: Hold = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), k: 0, rods: new Float64Array(RODS * 8), hands: [new THREE.Vector3(), new THREE.Vector3()], grip: [0, 0] }
  /** 0 on the ground, 1 on his shoulders. */ share = 0; /** Its weight on him, a little later. */ now: Carrying | null = null
  private readonly from = new THREE.Vector3(); private readonly turn = new THREE.Quaternion(); private began = 0; private readonly rest = new THREE.Vector3(); private readonly lies = new THREE.Quaternion(); private readonly flat = new THREE.Quaternion(); private readonly top = new THREE.Vector3(); private readonly end = new THREE.Vector3(); private readonly p = new THREE.Vector3()
  constructor(private readonly body: Hunter, private readonly him: { root: THREE.Vector3; face: number }) {}
  /** at, turn: where its trunk is now. grips: his hands in the world, left and right. trees: x, z, radius of the nearest trunk. */
  frame(c: Carrying, at: THREE.Vector3, turn: THREE.Quaternion, grips: readonly [THREE.Vector3, THREE.Vector3], ground: (x: number, z: number) => number, tree: readonly number[] | null = null): Hold {
    const h = this.hold, b = this.body.body, face = this.him.face, s = Math.sin(face), k = Math.cos(face), side = c.hand; this.now = c
    // On his shoulders: the belly at the back of his neck, the back of the animal behind and above, its legs before him.
    if (c.one) return this.inHand(c, at, turn, grips, ground, tree)
    const seat = b.on('chest', A.set(side * -0.03, 1.575, -0.3), this.rest), chest = this.body.pose.chest
    B.set(side, 0, 0).applyQuaternion(chest); B.y *= 0.5; B.normalize(); C.set(0, 0.84, -0.54).applyQuaternion(chest); C.addScaledVector(B, -C.dot(B)).normalize(); this.lies.setFromRotationMatrix(M.makeBasis(A.crossVectors(C, B), C, B))
    const key = c.way || 2; if (key !== this.began) { this.began = key; this.from.copy(at); this.turn.copy(turn) }
    if (c.way) { const top = b.on('head', A.set(0, 1.93, 0.05), this.top); top.y = Math.max(top.y, seat.y) + 0.27; const f = 0.24; top.x += s * f; top.z += k * f }
    if (c.way === 1) {
      // Drawn up to his knees, then in one go over the bent head onto the neck.
      const q = clamp((c.t - 0.35) / (c.on - 0.35)), h1 = 0.3, e = q < 0.42 ? h1 * smooth(q / 0.42) : h1 + (1 - h1) * smooth((q - 0.42) / 0.58), p = this.p.copy(this.from).lerp(this.top, 0.35); p.y = lerp(this.from.y, this.top.y, 0.5); bezier(h.at, this.from, p, this.top, seat, e); over(h.turn, this.turn, this.lies, s, k, smooth(q))
      h.k = 0.3 * smooth(clamp((c.t - 0.2) / 0.4)) + 0.7 * smooth(clamp((c.t - 0.35) / 0.8)); const g = smooth(clamp((q - 0.5) / 0.4)); h.grip[0] = g; h.grip[1] = 0; this.share = q
    } else if (c.way === -1) {
      const q = clamp((c.t - 0.35) / (c.on - 0.35)), e = q * q * (3 - 2 * q), end = this.end.set(c.to?.x ?? this.him.root.x + s * 0.65, 0, c.to?.z ?? this.him.root.z + k * 0.65); end.y = ground(end.x, end.z) + 0.2; const p = this.p.lerpVectors(this.top, end, 0.65); p.y = lerp(this.top.y, end.y, 0.4); bezier(h.at, seat, this.top, p, end, e)
      this.flat.setFromRotationMatrix(M.makeBasis(A.set(0, -side, 0), B.set(-s, 0, -k), C.set(k * side, 0, -s * side))); over(h.turn, this.lies, this.flat, s, k, smooth(q)); h.k = 1 - 0.8 * smooth(clamp((q - 0.85) / 0.15)); h.grip[0] = 1 - smooth(clamp(q / 0.45)); h.grip[1] = 0; this.share = 1 - q
    } else { h.at.copy(seat); h.turn.copy(this.lies); h.k = h.grip[0] = this.share = 1; h.grip[1] = 0 }
    this.rods(tree, ground); h.hands[0].copy(grips[side > 0 ? 0 : 1]); h.hands[1].copy(grips[side > 0 ? 1 : 0]); return h
  }
  /** Only his fist holds it, all the rest hangs from there. Laying it down he guides the trunk a little, so that it comes to lie before him. */
  private inHand(c: Carrying, at: THREE.Vector3, turn: THREE.Quaternion, grips: readonly [THREE.Vector3, THREE.Vector3], ground: (x: number, z: number) => number, tree: readonly number[] | null): Hold {
    const h = this.hold, face = this.him.face, s = Math.sin(face), k = Math.cos(face), side = c.hand, key = c.way || 2; if (key !== this.began) { this.began = key; this.from.copy(at); this.turn.copy(turn) }
    h.k = 0; h.at.copy(at); h.turn.copy(turn); h.grip[0] = 0; h.grip[1] = 1; this.share = 1
    if (c.way === 1) { const q = clamp((c.t - 0.3) / (c.on - 0.3)); h.grip[1] = smooth(clamp(q / 0.6)); this.share = q; /* Where the hind legs lie: his hand goes there. */ if (q <= 0) this.legs.set(0, -0.17, -0.24).applyQuaternion(turn).add(at) }
    else if (c.way === -1) {
      const q = clamp((c.t - 0.15) / (c.on - 0.15)), end = this.end.set(c.to?.x ?? this.him.root.x + s * 0.5, 0, c.to?.z ?? this.him.root.z + k * 0.5); end.y = ground(end.x, end.z) + 0.07
      this.flat.setFromRotationMatrix(M.makeBasis(A.set(0, -side, 0), B.set(-s, 0, -k), C.set(k * side, 0, -s * side))); h.at.lerpVectors(this.from, end, smooth(q)); over(h.turn, this.turn, this.flat, s, k, smooth(q)); h.k = 0.7 * smooth(clamp((q - 0.4) / 0.45)); h.grip[1] = 1 - smooth(clamp((q - 0.8) / 0.2)); this.share = 1 - q; this.legs.set(0, -0.17, -0.24).applyQuaternion(this.flat).add(end)
    }
    this.rods(tree, ground); h.hands[0].copy(grips[1]); h.hands[1].copy(grips[0]); return h
  }
  /** In his hand: where its hind legs lie, before he has them or where he puts them. */ readonly legs = new THREE.Vector3()
  /** What it cannot sink into. */
  private rods(tree: readonly number[] | null, ground: (x: number, z: number) => number) {
    const h = this.hold, b = this.body.body
    const r = h.rods, put = (n: number, p: THREE.Vector3, q: THREE.Vector3, ra: number, rb = ra) => { n *= 8; r[n] = p.x; r[n + 1] = p.y; r[n + 2] = p.z; r[n + 3] = q.x; r[n + 4] = q.y; r[n + 5] = q.z; r[n + 6] = ra; r[n + 7] = rb }
    put(0, b.on('hips', A.set(0, 0.95, 0), A), b.on('chest', B.set(0, 1.36, 0.01), B), 0.175, 0.175); put(1, b.on('neck', A.set(0, 1.53, 0.02), A), b.on('head', B.set(0, 1.77, 0.03), B), 0.09, 0.15)
    for (const i of [0, 1] as const) { const m = b.arms[i], l = b.legs[i]; put(2 + i, m.S, m.E, 0.085, 0.066); put(4 + i, l.S, l.E, 0.13, 0.11); put(6 + i, l.E, l.W, 0.11, 0.1) }
    const g = this.body.gun; put(8, A.set(0, 0, -0.34).applyQuaternion(g.turn).add(g.at), B.set(0, 0.05, 0.6).applyQuaternion(g.turn).add(g.at), 0.04, 0.02)
    if (tree) { A.set(tree[0]!, ground(tree[0]!, tree[1]!) - 1, tree[1]!); put(9, A, B.copy(A).addScaledVector(UP, 6), tree[2]!) } else put(9, A.set(0, -99, 0), B.set(0, -98, 0), 0.01)
  }
  drop() { this.began = 0; this.share = 0; this.now = null }
}
const U = new THREE.Vector3(), H = new THREE.Vector3(), W = new THREE.Vector3(), N = new THREE.Vector3()
/** From one turn to another with the back up on the way: the short way between two turns may lead over the back, and may be the other one a picture later. s, k: the way he looks. */
function over(o: THREE.Quaternion, a: THREE.Quaternion, b: THREE.Quaternion, s: number, k: number, t: number) {
  const x = (1 - t) * (1 - t), y = 2 * t * (1 - t), z = t * t, way = (out: THREE.Vector3, ax: number, ay: number, az: number, mx: number, my: number, mz: number) => { out.set(ax, ay, az).applyQuaternion(a); W.set(ax, ay, az).applyQuaternion(b); N.copy(out).add(W); N.x += mx; N.y += my; N.z += mz; N.normalize(); return out.multiplyScalar(x).addScaledVector(N, y).addScaledVector(W, z).normalize() }
  way(U, 0, 1, 0, 0, 0.8, 0); way(H, 0, 0, 1, s * 0.4, 0, k * 0.4); H.addScaledVector(U, -H.dot(U)).normalize(); return o.setFromRotationMatrix(M.makeBasis(N.crossVectors(U, H), U, H))
}
function bezier(o: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: number) { const u = 1 - t, x = u * u * u, y = 3 * u * u * t, z = 3 * u * t * t, w = t * t * t; return o.set(a.x * x + b.x * y + c.x * z + d.x * w, a.y * x + b.y * y + c.y * z + d.y * w, a.z * x + b.z * y + c.z * z + d.z * w) }
