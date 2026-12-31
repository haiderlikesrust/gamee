import * as THREE from 'three'
import { clamp, lerp, smooth } from '../../engine/math'
import { TRAIL, TRAIL_FRAG, views } from '../steady'
import type { Coat, RawBeast } from './coat'
import { trunk } from './remains'
import type { Pose } from './types'

// The hide of an animal while it is taken off, rolled and carried. On the body the coat itself knows how far the hide is off (coat.ts: peelAt), here
// is the loose piece: a sheet that begins at that edge, is held by a hand, falls over the animal, is thrown back and rolled up. Its points are worked
// out anew in every picture out of the pose of the body, so it stays joined to the skin it comes from. Looks only.

/** Columns along the body, points from the belly to the back, points of the loose sheet. */
const NZ = 26, NA = 22, NU = 22, Z0 = -0.45, Z1 = 0.45, zOf = (i: number) => Z0 + ((Z1 - Z0) * i) / (NZ - 1), aOf = (j: number) => 3.05 - (2.95 * j) / (NA - 1)
/** Angle from the back (0) to the belly (PI) at which the hide is still on, for the side that lies on top. The same as in coat.ts. */
export function front(z: number, k: number, cut: number) { const q = (z + 0.02) / 0.45, t = clamp((z - cut) / 0.05); return Math.PI - 0.16 * t * t * (3 - 2 * t) - clamp(k * 1.3 - 0.3 * q * q) * 2.95 }
/** Out of the share of the work, 0 to 1: first the cut along the belly, then three pulls, each after a few strokes of the knife. stroke, pull: what he does now; wave: where in a stroke; hand: where along the body the left hand holds. */
export function stage(share: number) {
  const o = STAGE, first = 0.243; o.cut = lerp(0.5, -0.5, clamp(share / first)); o.k = o.stroke = o.pull = o.wave = 0; o.hand = HANDS[0]!; if (share <= first) { o.stroke = 1; return o }
  const q = clamp((share - first) / (1 - first)) * 3, n = Math.min(2, Math.floor(q)), r = q - n, d = clamp((r - 0.42) / 0.58); o.k = (n + 0.16 * clamp(r / 0.42) + 0.84 * smooth(d)) / 3; o.stroke = (n ? smooth(clamp(r / 0.26)) : 1) * (1 - smooth(clamp((r - 0.36) / 0.24))); o.pull = Math.sin(Math.PI * d); o.wave = (r / 0.42) * Math.PI * 3; o.hand = lerp(HANDS[Math.max(0, n - 1)]!, HANDS[n]!, smooth(clamp(r / 0.3))); return o
}
const STAGE = { k: 0, cut: 0.5, stroke: 0, pull: 0, wave: 0, hand: 0 }, HANDS = [0.15, -0.02, -0.18]
/** The middle of the trunk as a line: height at z = 0, and how it climbs forwards. */
export function middleOf(r: RawBeast): [number, number] {
  const of = new Set(r.bones.flatMap((b, i) => (/^(pelvis|loin|chest)/.test(b.name) ? [i] : []))); let n = 0, sz = 0, sy = 0, zz = 0, zy = 0
  for (let k = 0; k < 17; k++) { const z = -0.4 + k * 0.05; let lo = 9, hi = -9; for (let i = 0; i < r.p.length; i += 3) if (Math.abs(r.p[i + 2]! - z) < 0.03 && of.has(r.bone[(i / 3) * 4]!)) { lo = Math.min(lo, r.p[i + 1]!); hi = Math.max(hi, r.p[i + 1]!) } if (hi < lo) continue; const y = (lo + hi) / 2; n++; sz += z; sy += y; zz += z * z; zy += z * y }
  const b = (n * zy - sz * sy) / (n * zz - sz * sz || 1); return [(sy - b * sz) / n, b]
}
/** What a kind of animal has in common: where the points of its hide lie on the body, and which point of the skin they go with. */
export interface Cut { mid: [number, number]; sides: Record<1 | -1, { p: Float32Array; v: Uint32Array }> }
export function cutOf(r: RawBeast): Cut {
  const mid = middleOf(r), at = trunk(r, mid), P = new THREE.Vector3(), make = (side: 1 | -1) => {
    const p = new Float32Array(NZ * NA * 3), v = new Uint32Array(NZ * NA)
    for (let i = 0; i < NZ; i++) for (let j = 0; j < NA; j++) { const n = i * NA + j; at(zOf(i), aOf(j), -0.004, side, P); P.toArray(p, n * 3); let best = 0, d = 1e9; for (let k = 0; k < r.p.length; k += 3) { if (r.p[k]! * side < 0.004) continue; const e = (r.p[k]! - P.x) ** 2 + (r.p[k + 1]! - P.y) ** 2 + (r.p[k + 2]! - P.z) ** 2; if (e < d) { d = e; best = k / 3 } } v[n] = best }
    return { p, v }
  }
  return { mid, sides: { 1: make(1), [-1]: make(-1) } as Cut['sides'] }
}
const Q = new THREE.Quaternion(), D = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), H = new THREE.Vector3(), M = new THREE.Matrix4()
/** Radius of the roll at its core, how thick one layer is, and its length on his pack. */
const CORE = 0.026, LAYER = 0.0165, LONG = 0.52
const radius = (v: number) => Math.sqrt(CORE * CORE + (Math.max(0, v) * LAYER) / Math.PI), turnAt = (v: number) => ((radius(v) - CORE) * Math.PI * 2) / LAYER

export interface Peel { /** How far the hide is off, 0 to 1, and where the cut is. */ k: number; cut: number; /** How high the hand holds it, 0 to 1. */ held: number; /** Which way it leans over the hand, radians: minus towards him. */ lean?: number; /** 1 it falls over the back of the animal, -1 it is thrown back towards him. */ over: number; /** 0 to 1: rolled up. */ rolled: number; /** Where along the body the hand holds. */ hand: number }

export class Pelt {
  readonly object = new THREE.Group(); private readonly g = new THREE.InstancedBufferGeometry(); private readonly pos: THREE.BufferAttribute; private readonly nor: THREE.BufferAttribute; private readonly hair: THREE.BufferAttribute; private readonly old: THREE.BufferAttribute
  private readonly base = new Float32Array(NZ * NA * 3); private readonly soft = new Float32Array(NZ * (NU + 1) * 3); private readonly long: number; private readonly mats: THREE.Material[] = []; readonly trail: THREE.Mesh; private readonly cords: THREE.Mesh; private readonly uniforms: Record<string, { value: unknown }>
  /** In metres of the world: where a hand holds the sheet, and a place on the edge where the knife works. */ readonly grip = new THREE.Vector3(); /** The two ends of the roll. */ readonly ends: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()]
  /** Middle of the roll and its axis. */ readonly mid = new THREE.Vector3(); readonly axis = new THREE.Vector3(1, 0, 0); /** Rolled up: it is a thing of its own now. */ loose = false
  constructor(private readonly raw: RawBeast, coat: Coat, private readonly cut: Cut, readonly side: 1 | -1, private readonly size: number, layers: number) {
    const N = NZ * (NU + 1), f32 = (n: number) => { const a = new THREE.BufferAttribute(new Float32Array(N * n), n); a.setUsage(THREE.DynamicDrawUsage); return a }, g = this.g; g.setAttribute('position', (this.pos = f32(3))); g.setAttribute('normal', (this.nor = f32(3))); g.setAttribute('aHair', (this.hair = f32(4))); this.old = f32(3)
    // Colours, and hair as long as where the piece comes from: the free edge is the belly, the last points the back.
    const at = coat.file.levels[0]!.attributes, uv = new Float32Array(N * 2), U = new Float32Array(N * 4), W = this.hair.array as Float32Array, { v } = cut.sides[side]
    for (let i = 0; i < NZ; i++) for (let j = 0; j <= NU; j++) { const n = i * (NU + 1) + j, k = v[i * NA + Math.round(clamp(1 - j / NU, 0.26, 0.93) * (NA - 1))]!; for (let e = 0; e < 2; e++) uv[n * 2 + e] = at.uv!.array[k * 2 + e]!; for (let e = 0; e < 4; e++) U[n * 4 + e] = at.aU!.getComponent(k, e); W[n * 4 + 3] = Math.min(0.03, at.aWay!.getComponent(k, 3)) }
    { const flat = new Float32Array(N * 2); for (let i = 0; i < NZ; i++) for (let j = 0; j <= NU; j++) { const n = (i * (NU + 1) + j) * 2; flat[n] = 0.31 + zOf(i); flat[n + 1] = (0.95 * j) / NU } g.setAttribute('aFlat', new THREE.BufferAttribute(flat, 2)) }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aU', new THREE.BufferAttribute(U, 4))
    const idx: number[] = []; for (let i = 0; i + 1 < NZ; i++) for (let j = 0; j < NU; j++) { const a = i * (NU + 1) + j, b = a + NU + 1; if (side < 0) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, b, a + 1, b, b + 1, a + 1) } g.setIndex(idx); g.instanceCount = 1; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9)
    // The skin is drawn once, the hair in layers: two geometries over the same points.
    const f = new THREE.InstancedBufferGeometry(); for (const k in g.attributes) f.setAttribute(k, g.attributes[k]!); f.setIndex(g.index); f.instanceCount = layers; f.boundingSphere = g.boundingSphere
    const m = coat.loose(), skin = new THREE.Mesh(g, m.skin), fur = new THREE.Mesh(f, m.fur); this.uniforms = m.uniforms; (m.uniforms.uFur!.value as THREE.Vector4).x = layers; this.mats.push(m.skin, m.fur); skin.castShadow = skin.receiveShadow = fur.receiveShadow = true; this.object.add(skin, fur)
    const T = new THREE.TorusGeometry(1, 0.055, 6, 20), two = new THREE.BufferGeometry(), p: number[] = [], n1: number[] = [], ix: number[] = []; for (const x of [-0.13, 0.13]) { const o = p.length / 3; for (let i = 0; i < T.attributes.position!.count; i++) { A.fromBufferAttribute(T.attributes.position as THREE.BufferAttribute, i); p.push(x + A.z * 0.11, A.x, A.y); A.fromBufferAttribute(T.attributes.normal as THREE.BufferAttribute, i); n1.push(A.z, A.x, A.y) } for (const i of T.index!.array) ix.push(o + i) } T.dispose()
    two.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); two.setAttribute('normal', new THREE.Float32BufferAttribute(n1, 3)); two.setIndex(ix); const cord = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.10, 0.045, 0.018), roughness: 0.7 }); this.mats.push(cord); this.cords = new THREE.Mesh(two, cord); this.cords.visible = false; this.cords.castShadow = this.cords.receiveShadow = true; this.object.add(this.cords)
    { let l = 0; const b = cut.sides[side].p, i = NZ >> 1; for (let j = 1; j < NA; j++) l += Math.hypot(...([0, 1, 2] as const).map((e) => b[(i * NA + j) * 3 + e]! - b[(i * NA + j - 1) * 3 + e]!)); this.long = l }
    // Where every point went since the last picture (steady.ts).
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', this.pos); tg.setAttribute('aOld', this.old); tg.setIndex(g.index); tg.boundingSphere = g.boundingSphere
    const tm = new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, uniforms: { ...views, uWasM: { value: new THREE.Matrix4() } }, vertexShader: 'uniform mat4 uNow, uWas, uWasM; attribute vec3 aOld; varying vec4 vNow, vWas;\nvoid main(){ vNow = uNow * modelMatrix * vec4(position, 1.); vWas = uWas * uWasM * vec4(aOld, 1.); gl_Position = vNow; }', fragmentShader: TRAIL_FRAG }), t = (this.trail = new THREE.Mesh(tg, tm)); let first = true
    const keeps = () => { (tm.uniforms.uWasM!.value as THREE.Matrix4).copy(t.matrixWorld); (this.old.array as Float32Array).set(this.pos.array); this.old.needsUpdate = true }; t.layers.set(TRAIL); t.onBeforeRender = () => { if (first) { first = false; keeps() } }; t.onAfterRender = keeps; this.mats.push(tm); this.object.add(t)
    this.object.name = 'hide'; this.object.traverse((o) => { o.userData.noBounce = true; o.frustumCulled = false }); this.canon()
  }
  private put(n: number, x: number, y: number, z: number) { const a = this.pos.array as Float32Array; a[n * 3] = x; a[n * 3 + 1] = y; a[n * 3 + 2] = z }
  /** Length of the sheet: from the edge at the belly to the back. */ get length() { return this.long }
  /** The roll by itself: its axis along x, its middle at 0, in metres of the world. */
  private canon() {
    const S = this.long * this.size; for (let i = 0; i < NZ; i++) for (let j = 0; j <= NU; j++) { const v = (S * (NU - j)) / NU, u = i / (NZ - 1) - 0.5, w = turnAt(S - v), r = radius(S - v) * (1 - 0.1 * (2 * Math.abs(u)) ** 3) + 0.004 * Math.sin(u * 31 + w); this.put(i * (NU + 1) + j, -u * LONG * this.side + 0.012 * Math.sin(w * 1.3), Math.cos(w) * r, Math.sin(w) * r) }
    const R = radius(S) + 0.014; this.cords.scale.set(1, R, R)
  }
  /** Rolled, tied and carried: at his pack, in his hands or in the camp. */
  rigid(at: THREE.Vector3, turn: THREE.Quaternion, tied: boolean) { const o = this.object; if (!this.loose) { this.loose = true; this.canon(); this.done() } o.position.copy(at); o.quaternion.copy(turn); o.scale.setScalar(1); this.cords.visible = tied; o.updateMatrixWorld(true); this.mid.copy(at); this.axis.set(1, 0, 0).applyQuaternion(turn); for (const s of [0, 1] as const) this.ends[s].copy(at).addScaledVector(this.axis, (s ? -1 : 1) * LONG * 0.43) }
  get thick() { return radius(this.long * this.size) + 0.012 }

  /** A place on the skin, in metres of the body's own space: column i, point j (both may lie between two). */
  private skin(i: number, j: number, out: THREE.Vector3) { i = clamp(i, 0, NZ - 1.001); j = clamp(j, 0, NA - 1.001); const a = Math.floor(i), b = Math.floor(j), u = i - a, v = j - b, o = this.base, n = (a * NA + b) * 3, m = n + NA * 3; for (let e = 0; e < 3; e++) out.setComponent(e, (o[n + e]! * (1 - v) + o[n + 3 + e]! * v) * (1 - u) + (o[m + e]! * (1 - v) + o[m + 3 + e]! * v) * u); return out }
  /** A place on the edge of the hide in the world, for the knife: z along the body. out: a little above it. */
  edge(z: number, w: Peel, out: THREE.Vector3, up = 0) { this.skin(((z - Z0) / (Z1 - Z0)) * (NZ - 1), ((3.05 - front(z, w.k, w.cut)) / 2.95) * (NA - 1), out); out.y += up; return this.object.localToWorld(out) }

  /** The line of the belly on the body: its middle in the world and the way out from it, level. */
  belly(at: THREE.Vector3, out: THREE.Vector3) {
    const o = this.object; this.skin(3, NA / 2, A); this.skin(NZ - 4, NA / 2, B); o.localToWorld(A); o.localToWorld(B); const x = B.x - A.x, z = B.z - A.z, l = Math.hypot(x, z) || 1; o.localToWorld(this.skin(NZ / 2, 0, at)); out.set(-z / l, 0, x / l); o.localToWorld(this.skin(NZ / 2, NA - 1, A)); if ((at.x - A.x) * out.x + (at.z - A.z) * out.z < 0) out.negate()
  }

  /** On the body. object: where the body stands. */
  frame(pose: Pose, body: THREE.Object3D, w: Peel) {
    this.loose = false; this.cords.visible = false; const o = this.object; o.position.copy(body.position); o.quaternion.copy(body.quaternion); o.scale.copy(body.scale); o.updateMatrixWorld(true)
    // The skin where the body lies now.
    const { p, v } = this.cut.sides[this.side], b = pose.bones, r = this.raw, base = this.base
    for (let n = 0; n < NZ * NA; n++) { const k = v[n]!; A.set(0, 0, 0); let all = 0; for (let e = 0; e < 4; e++) { const wt = r.weight[k * 4 + e]! / 255, m = r.bone[k * 4 + e]!; if (!wt || m * 7 >= b.length) continue; const c = r.bones[m]!.at; Q.set(b[m * 7]!, b[m * 7 + 1]!, b[m * 7 + 2]!, b[m * 7 + 3]!); D.set(p[n * 3]! - c[0], p[n * 3 + 1]! - c[1], p[n * 3 + 2]! - c[2]).applyQuaternion(Q); A.x += (D.x + b[m * 7 + 4]!) * wt; A.y += (D.y + b[m * 7 + 5]!) * wt; A.z += (D.z + b[m * 7 + 6]!) * wt; all += wt } A.divideScalar(all || 1).toArray(base, n * 3) }
    // From the belly to the back, level.
    this.skin(NZ / 2, 3, A); this.skin(NZ / 2, NA - 3, B); H.subVectors(B, A); H.y = 0; H.normalize(); let topY = 0; const step = this.long / NU, line: [number, number][] = []
    for (let i = 0; i < NZ; i++) {
      const z = zOf(i), j0 = clamp(((3.05 - front(z, w.k, w.cut)) / 2.95) * (NA - 1), 0, NA - 1), F = this.skin(i, j0, B).clone(); line.length = 0; let done = 0; for (let j = 0; j < NA; j++) { this.skin(i, j, A); line.push([(A.x - F.x) * H.x + (A.z - F.z) * H.z, A.y]) } { let last = this.skin(i, 0, A).clone(); for (let j = 1; j <= Math.ceil(j0); j++) { this.skin(i, Math.min(j, j0), D); done += last.distanceTo(D); last = D.clone() } }
      /** Height of the animal under a place so far from the edge towards its back. Beyond the back and the belly it goes down to the ground. */
      const under = (d: number) => { const first = line[0]!, end = line[NA - 1]!; if (d >= end[0]) return Math.max(0.02, end[1] - (d - end[0]) * 1.7); if (d <= first[0]) return Math.max(0.02, first[1] - (first[0] - d) * 2.2); for (let j = 1; j < NA; j++) if (line[j]![0] >= d) { const [x0, y0] = line[j - 1]!, [x1, y1] = line[j]!; return y0 + ((y1 - y0) * (d - x0)) / Math.max(1e-4, x1 - x0) } return end[1] }
      const near = Math.exp(-(((z - w.hand) / 0.24) ** 2)), up = w.held * Math.min(done * 0.8, 0.3) * (0.18 + 0.82 * near), n0 = i * (NU + 1); let x = 0, y = F.y, s = 0
      // It leaves the edge upwards, goes over the hand and falls. Whatever would go into the animal lies on it.
      for (let j = 0; j <= NU; j++) {
        const u = j * step, on = Math.min(step, Math.max(0, done - (j - 1) * step)); if (j) { const bend = smooth(clamp((s - up) / (0.05 + 0.5 * up))), t = lerp(lerp(0.4 * w.over, w.lean ?? -0.4, w.held) , 2.75 * w.over, bend); for (let q = 0; q < 4; q++) { const d = on * 0.25, x0 = x, off = 0.012 + 0.016 * clamp(s * 4); x += Math.sin(t) * d; y += Math.cos(t) * d; if (y < under(x) + off) { const way = Math.sign(w.over) || 1, rise = (under(x0 + way * 0.02) - under(x0)) / 0.02; x = x0 + (way * d) / Math.sqrt(1 + rise * rise); y = under(x) + off } } s += on } void u
        const wave = 0.008 * Math.sin(z * 34 + u * 9) * clamp(s * 5), n = n0 + j; this.put(n, F.x + H.x * x, y + Math.abs(wave), F.z + H.z * x); const a = this.pos.array as Float32Array; a[n * 3 + 2]! += (w.hand - z) * 0.18 * near * clamp(s * 4) * w.held; topY = Math.max(topY, y)
      }
    }
    // One piece of leather: what sticks out alone goes with its neighbours, and the corners are round.
    { const a = this.pos.array as Float32Array, W = NU + 1, t = this.soft; for (let pass = 0; pass < 3; pass++) { t.set(a); for (let i = 0; i < NZ; i++) for (let j = 1; j <= NU; j++) { const n = (i * W + j) * 3, k = 0.5 * clamp(j / 5), b = ((i ? i - 1 : 1) * W + j) * 3, f = ((i < NZ - 1 ? i + 1 : i - 1) * W + j) * 3, u = (i * W + j - 1) * 3, d = (i * W + Math.min(NU, j + 1)) * 3; for (const e of [0, 1]) a[n + e]! += k * ((t[b + e]! + t[f + e]!) * 0.35 + (t[u + e]! + t[d + e]!) * 0.15 - t[n + e]!) } }
      for (let i = 0; i < NZ; i++) { const z = zOf(i) / Z1, w = 0.13 * z * z * z; for (let j = 1; j <= NU; j++) a[(i * W + j) * 3 + 2]! -= w * (j / NU) ** 2 * clamp((this.long * j) / NU / 0.3) } }
    // Rolled from the back towards him: what is taken up turns round an axis that comes along with it.
    if (w.rolled > 0) {
      const a = this.pos.array as Float32Array, S = this.long, k = w.rolled; for (let i = 0; i < NZ; i++) {
        const n0 = i * (NU + 1), up = S * k, e = (up / S) * NU, j1 = Math.min(NU - 1, Math.floor(e)), t = e - j1, R = radius(up * this.size) / this.size; for (let q = 0; q < 3; q++) C[q] = a[(n0 + j1) * 3 + q]! * (1 - t) + a[(n0 + j1 + 1) * 3 + q]! * t; const w1 = turnAt(up * this.size)
        for (let j = 0; j <= NU; j++) { const n = (n0 + j) * 3, v1 = (S * j) / NU; if (v1 < up) { const r = radius(v1 * this.size) / this.size, g = w1 - turnAt(v1 * this.size); a[n] = C[0]! + H.x * r * Math.sin(g); a[n + 2] = C[2]! + H.z * r * Math.sin(g); a[n + 1] = C[1]! + R + r * Math.cos(g) } else { const d = v1 - up; a[n + 1]! += 2 * R * smooth(clamp(1 - d / 0.14)) } }
        // Its ends are folded in.
        const narrow = lerp(1, LONG / ((Z1 - Z0) * this.size), smooth(k)); for (let j = 0; j <= NU; j++) { const n = (n0 + j) * 3; a[n + 2] = (a[n + 2]! - H.z * 0) * narrow + this.at0(n0 + j, a) * (1 - narrow) }
      }
    }
    this.done(); const a = this.pos.array as Float32Array, pick = (i: number, j: number, out: THREE.Vector3) => out.fromArray(a, (i * (NU + 1) + j) * 3)
    // For his hands.
    const ih = Math.round(((w.hand - Z0) / (Z1 - Z0)) * (NZ - 1)); let best = 0, high = -9; for (let j = 0; j <= NU; j++) { pick(ih, j, A); if (A.y > high + 0.002) { high = A.y; best = j } } pick(ih, w.held > 0.05 ? best : Math.min(2, NU), this.grip); o.localToWorld(this.grip)
    const j2 = Math.min(NU, Math.round(NU * w.rolled)); for (const s of [0, 1] as const) { const i = (this.side > 0) === (s === 0) ? 1 : NZ - 2; let y = -9; A.set(0, 0, 0); let c = 0; for (let j = 0; j <= j2; j++) { pick(i, j, B); A.add(B); c++; y = Math.max(y, B.y) } A.divideScalar(c); this.ends[s].copy(o.localToWorld(A)) } this.mid.addVectors(this.ends[0], this.ends[1]).multiplyScalar(0.5); this.axis.subVectors(this.ends[0], this.ends[1]).normalize()
  }
  /** The middle of the hide along the body, for what is folded in. */
  private at0(n: number, a: Float32Array) { const j = n % (NU + 1); return (a[(3 * (NU + 1) + j) * 3 + 2]! + a[((NZ - 4) * (NU + 1) + j) * 3 + 2]!) / 2 }
  /** Normals, and hair that lies backwards and down. */
  private done() {
    const a = this.pos.array as Float32Array, W = this.hair.array as Float32Array, s = NU + 1; for (let i = 0; i < NZ; i++) for (let j = 0; j <= NU; j++) { const n = i * s + j, b = Math.max(0, i - 1) * s + j, f = Math.min(NZ - 1, i + 1) * s + j, u = i * s + Math.min(NU, j + 1), d = i * s + Math.max(0, j - 1); for (let e = 0; e < 3; e++) W[n * 4 + e] = a[b * 3 + e]! - a[f * 3 + e]! + 0.35 * (a[u * 3 + e]! - a[d * 3 + e]!) }
    // By hand and not by three: the geometry is drawn in copies.
    const N = this.nor.array as Float32Array, I = this.g.index!.array; N.fill(0); for (let k = 0; k < I.length; k += 3) { const x = I[k]! * 3, y = I[k + 1]! * 3, z = I[k + 2]! * 3, ux = a[y]! - a[x]!, uy = a[y + 1]! - a[x + 1]!, uz = a[y + 2]! - a[x + 2]!, vx = a[z]! - a[x]!, vy = a[z + 1]! - a[x + 1]!, vz = a[z + 2]! - a[x + 2]!, nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; for (const q of [x, y, z]) { N[q]! += nx; N[q + 1]! += ny; N[q + 2]! += nz } }
    for (let k = 0; k < N.length; k += 3) { const l = Math.hypot(N[k]!, N[k + 1]!, N[k + 2]!) || 1; N[k]! /= l; N[k + 1]! /= l; N[k + 2]! /= l } this.pos.needsUpdate = this.nor.needsUpdate = this.hair.needsUpdate = true
  }
  dispose() { this.object.removeFromParent(); for (const m of this.mats) m.dispose(); this.g.dispose(); (this.object.children[1] as THREE.Mesh).geometry.dispose(); this.cords.geometry.dispose(); this.trail.geometry.dispose() }
}
const C = [0, 0, 0]; void M
