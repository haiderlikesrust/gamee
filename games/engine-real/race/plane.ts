import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { realLight } from '../light'
import type { RealRenderer } from '../lens'
import { livery, type PaintJob } from './livery'
import { LiveMirror } from './mirror'
import { BLACK, YELLOW } from './ploot'
import { PLANE_DIALS, planeDisc, planeRig, planeSkins, type PlaneSkins } from './planepaint'
import type { Hero, HeroData, HeroState, Livery, Mirror } from './types'

// The race plane, used like a hero car: loadPlane(), then plane(ctx, data, ...), update()
// once a picture. One shape for each level with joints in it, four draw calls. The file
// comes from assets-source/plane (build.py in Blender, then pack.ts).
//
// +z forward, +x left, y up; the origin lies on the middle line at a quarter of the
// wing's chord. 6.7 m long, 7.8 m wide. Whoever flies it sets position and turn of
// `object`; everything that moves on the plane itself is done here.

type V3 = [number, number, number]
interface Group { skin: string; corners: number; indices: number; pos: number; nor: number; rig: number; index: number }
interface Shape { min: V3; span: V3; groups: Group[] }
interface Joint { index: number; pivot: V3; axis: V3 }
interface Joints { joints: Record<'propeller' | 'aileron_left' | 'aileron_right' | 'elevator_left' | 'elevator_right' | 'rudder' | 'stick' | 'pilot_head', Joint>; tips: Record<'left' | 'right', V3>; lamps: Record<string, V3>; exhausts: V3[]; eyes: V3; dials: V3[]; panel: number }
interface Head { levels: Shape[]; shadow: { min: V3; span: V3; corners: number; indices: number; pos: number; index: number }; joints: Joints }

/** Numbers were stored as steps, low bytes and high bytes apart. */
function steps(b: Uint8Array, at: number, n: number, wide: number): Uint16Array { const o = new Uint16Array(n * wide), all = n * wide; let k = at; for (let j = 0; j < wide; j++) { let v = 0; for (let i = 0; i < n; i++, k++) { const z = b[k]! | (b[k + all]! << 8), d = z & 1 ? 65535 - (z >> 1) : z >> 1; v = (v + d) & 65535; o[i * wide + j] = v } } return o }
function bytes(b: Uint8Array, at: number, n: number, wide: number): Uint8Array { const o = new Uint8Array(n * wide); let k = at; for (let j = 0; j < wide; j++) { let v = 0; for (let i = 0; i < n; i++, k++) { v = (v + b[k]!) & 255; o[i * wide + j] = v } } return o }

function shapeOf(b: Uint8Array, s: Shape): THREE.BufferGeometry {
  const V = s.groups.reduce((n, g) => n + g.corners, 0), I = s.groups.reduce((n, g) => n + g.indices, 0), pos = new Float32Array(V * 3), nor = new Int16Array(V * 4), rig = new Uint8Array(V * 4), index = V > 65535 ? new Uint32Array(I) : new Uint16Array(I), geo = new THREE.BufferGeometry(), skins: string[] = []; let v = 0, i = 0
  for (const g of s.groups) {
    const P = steps(b, g.pos, g.corners, 3), N = new Int16Array(steps(b, g.nor, g.corners, 2).buffer); rig.set(bytes(b, g.rig, g.corners, 4), v * 4)
    for (let k = 0; k < g.corners; k++) {
      for (let a = 0; a < 3; a++) pos[(v + k) * 3 + a] = s.min[a]! + (P[k * 3 + a]! / 65535) * s.span[a]!
      let x = N[k * 2]! / 32767, y = N[k * 2 + 1]! / 32767; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
      const l = 32767 / Math.hypot(x, y, z), o = (v + k) * 4; nor[o] = x * l; nor[o + 1] = y * l; nor[o + 2] = z * l
    }
    let high = 0; const from = i; for (let k = 0; k < g.indices; k++) { const c = b[g.index + k]! | (b[g.index + g.indices + k]! << 8); index[i++] = v + high - c; if (!c) high++ }
    geo.addGroup(from, i - from, skins.length); skins.push(g.skin); v += g.corners
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); geo.setAttribute('aRig', new THREE.BufferAttribute(rig, 4)); geo.setIndex(new THREE.BufferAttribute(index, 1))
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-4, -1.1, -4.2), new THREE.Vector3(4, 1.7, 2.9)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.3, -0.6), 4.6); geo.userData.skins = skins
  return geo
}

/** Reads a file of pack.ts. */
export async function readPlane(file: ArrayBuffer): Promise<HeroData> {
  if (new DataView(file).getUint32(0, true) !== 0x4e414c50) throw new Error('This is not a plane')
  const all = new Uint8Array(await new Response(new Blob([new Uint8Array(file, 4)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = new DataView(all.buffer).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))) as Head, b = all.subarray(4 + n)
  const q = h.shadow, P = steps(b, q.pos, q.corners, 3), pos = new Float32Array(P.length), index = new Uint16Array(q.indices), shadow = new THREE.BufferGeometry(); for (let i = 0; i < pos.length; i++) pos[i] = q.min[i % 3]! + (P[i]! / 65535) * q.span[i % 3]!
  for (let i = 0; i < index.length; i++) index[i] = b[q.index + i]! | (b[q.index + q.indices + i]! << 8)
  shadow.setAttribute('position', new THREE.BufferAttribute(pos, 3)); shadow.setIndex(new THREE.BufferAttribute(index, 1)); shadow.computeVertexNormals(); shadow.computeBoundingSphere(); shadow.userData.joints = h.joints
  const j = h.joints, shapes = h.levels.map((s) => shapeOf(b, s)), ex = Object.fromEntries(j.exhausts.map((p, i) => [`exhaust ${i}`, p]))
  return { levels: shapes.slice(0, 3), far: shapes[3]!, shadow, sockets: { 'tip left': j.tips.left, 'tip right': j.tips.right, propeller: j.joints.propeller.pivot, eye: j.eyes, 'lamp left': j.lamps.left!, 'lamp right': j.lamps.right!, 'strobe left': j.lamps['strobe left']!, 'strobe right': j.lamps['strobe right']!, ...ex } }
}
let loaded: Promise<HeroData> | null = null
/** Loads the shapes once. */
export function loadPlane(_ctx?: Ctx): Promise<HeroData> {
  loaded ??= fetch('/game-assets/real/race/plane.bin').then(async (r) => { if (!r.ok) throw new Error('plane.bin did not load'); return readPlane(await r.arrayBuffer()) }).catch((e) => { loaded = null; throw e }); return loaded
}

/** The plane of Ploot itself. Any other livery: body, tail and wing tips in base, flash and fin in second, the logo as a badge where the sign stands. */
export const PLOOT_PLANE: Livery = { base: YELLOW, second: BLACK, band: 0, number: 0 }
/** What a plane has beside the state of a car. All of it may be left out. */
export interface PlaneState extends HeroState {
  /** Pilot's head: turn to the left and nod down, rad. Left out, he looks where it goes. */ look?: readonly [number, number]
  /** Metres above the water, for the panel. */ height?: number
  /** Metres the wing tips stand above their place under load. */ flex?: number; /** Rough air, 0 to 1: everything loose trembles. */ shake?: number
}
/** A plane on the ground with a still engine. */
export const PARKED: PlaneState = { speed: 0, steer: 0, gas: 0, brake: 0, rpm: 0, travel: [0, 0, 0, 0], spin: [0, 0, 0, 0], lean: 0, dirt: 0, body: 1, wet: 0, flaps: [0, 0, 0] }

const Q = new THREE.Quaternion(), P = new THREE.Vector3(), N = new THREE.Vector3(), W = new THREE.Vector3(), M = new THREE.Matrix4(), E = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1)
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
/** Most that a flap turns, rad: 20 degrees. Farther out its nose would leave the hollow in the wing. */
const MOST = 0.349

export class RacePlane implements Hero {
  readonly object = new THREE.Group(); readonly caster: THREE.Mesh; readonly half = new THREE.Vector3(3.95, 1.25, 3.5); readonly middle = new THREE.Vector3(0, 0.5, -0.55)
  readonly mesh: THREE.Mesh; readonly skins: PlaneSkins
  /** What the materials read. */ readonly rig = planeRig()
  /** Tips, propeller, lamps, exhausts, eye, in the axes of the plane. */ readonly sockets: HeroData['sockets']
  /** Seconds the camera stays open, and pictures it takes in a second: they decide what is seen of the propeller. */ shutter = 1 / 640; frames = 60
  /** Rad of ailerons left and right, elevator, rudder as they stand now, up and right positive. */ readonly flaps = [0, 0, 0, 0]
  private readonly j: Joints; private readonly lists = new Map<THREE.BufferGeometry, THREE.Material[]>(); private readonly shadow; private job: PaintJob | null = null; private now = -1; private chosen: number | null = null
  private turn = 0; private clock = 0; private readonly was = new THREE.Vector3(); private readonly way = new THREE.Vector3(); private readonly push = new THREE.Vector3(); private readonly nod = new THREE.Vector3(); private readonly nodV = new THREE.Vector3(); private fresh = 3; private heat = 0

  private readonly deep: THREE.Mesh; private readonly deepSkin: THREE.Material; private readonly none = new THREE.MeshBasicMaterial({ visible: false })

  constructor(private readonly ctx: Ctx, private readonly data: HeroData, private readonly o: { livery: Livery; own: boolean; mirror: Mirror }) {
    this.j = data.shadow.userData.joints as Joints; this.sockets = data.sockets; this.skins = planeSkins(this.rig); this.j.dials.slice(0, PLANE_DIALS).forEach((d, i) => this.rig.dials.value[i]!.set(...d, 0))
    this.mesh = new THREE.Mesh(data.levels[0]!); this.mesh.name = 'plane'; this.mesh.receiveShadow = true; this.mesh.renderOrder = 7; // The sea is drawn as number 6 and would cover the canopy and the propeller.
    this.deepSkin = planeDisc(this.rig, true); this.deep = new THREE.Mesh(this.mesh.geometry, this.none); this.deep.name = 'plane blades, depth'; this.deep.renderOrder = 20; this.deep.userData.noBounce = this.deep.userData.noMirror = true; this.object.add(this.mesh, this.deep)
    this.caster = new THREE.Mesh(data.shadow, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })); this.caster.castShadow = true; this.caster.visible = false; this.object.add(this.caster); this.shadow = realLight(ctx).sky.shadow; this.shadow.movers.push(this.caster)
    for (const k of [this.mesh, this.caster]) k.userData.noBounce = true
    if (o.own && o.mirror instanceof LiveMirror) o.mirror.own.set(1.2, 0.3, 2.8)
    this.paint(o.livery); this.update(0, PARKED)
  }
  private wear(g: THREE.BufferGeometry) { let l = this.lists.get(g); if (!l) { l = (g.userData.skins as string[]).map((s) => this.skins[s]!); this.lists.set(g, l) } this.mesh.geometry = this.deep.geometry = g; this.mesh.material = l; this.deep.material = (g.userData.skins as string[]).map((s) => (s === 'disc' ? this.deepSkin : this.none)); this.deep.visible = this.o.own && (this.ctx.renderer as unknown as RealRenderer).quality > 0 }
  /** The own plane is as fine as the picture is good. */
  private follow() { const n = this.chosen ?? (this.o.own ? 2 - clamp((this.ctx.renderer as unknown as RealRenderer).quality, 0, 2) : 0); if (n === this.now) return; this.now = n; this.wear(n > 2 ? this.data.far : this.data.levels[n]!) }
  /** 0 the finest, 3 the one for far away. The own plane never gets the last one. */
  level(n: 0 | 1 | 2 | 3) { this.chosen = this.o.own ? Math.min(n, 2) : n; this.follow() }
  /** Two colours, and a logo that takes the place of the sign. See coloursOf() in livery.ts for the colours of a coin. */
  paint(o: Livery) {
    // The paint shop of the cars makes the badge and mixes the colours; its drawing of a car body is not used.
    const old = this.job, k = (this.job = livery({ ...o, band: 0 }, 64)); this.skins.paint.dress({ base: k.base, second: k.second, mark: k.mark ?? (o.base === YELLOW ? null : false) }); this.skins.trim.accent(k.base, k.second); old?.dispose()
  }

  /** flaps: aileron, elevator, rudder, each -1 to 1; positive rolls right, lifts the nose, turns right. rpm 0 to 1 turns the propeller. */
  update(dt: number, s: HeroState & Partial<PlaneState>) {
    this.follow(); const m = this.rig.joints.value, j = this.j.joints, v = Math.abs(s.speed), e = (r: number) => (dt > 0 ? 1 - Math.exp(-dt * r) : 1); this.clock += dt
    const about = (i: number, at: V3) => { P.set(...at); m[i]!.compose(P, Q, ONE).multiply(M.makeTranslation(-at[0], -at[1], -at[2])) }
    // Flaps follow the hands with the small delay of rods and springs, and tremble a little in the wind.
    const [a, l, r] = s.flaps, rough = s.shake ?? 0, tremble = 0.0022 * smooth(40, 110, v) + 0.012 * rough, shake = (f: number) => Math.sin(this.clock * f) * tremble
    const want = [clamp(-a, -1, 1) * (a > 0 ? 0.8 : 1), clamp(a, -1, 1) * (a > 0 ? 1 : 0.8), clamp(l, -1, 1), clamp(r, -1, 1)]; for (let i = 0; i < 4; i++) this.flaps[i]! += (want[i]! * MOST - this.flaps[i]!) * e(22)
    const f = this.flaps, turnOn = (k: Joint, w: number) => { N.set(...k.axis); if (N.x + N.y < 0) N.negate(); Q.setFromAxisAngle(N, clamp(w, -MOST, MOST)); about(k.index, k.pivot) }
    turnOn(j.aileron_left, f[0]! + shake(61)); turnOn(j.aileron_right, f[1]! + shake(67)); turnOn(j.elevator_left, f[2]! + shake(53)); turnOn(j.elevator_right, f[2]! + shake(53)); turnOn(j.rudder, f[3]! + shake(47))
    // Stick: back for nose up, and to the side of the roll.
    Q.setFromEuler(E.set(-f[2]! * 0.42 + shake(39), 0, (f[1]! - f[0]!) * 0.22 + shake(43))); about(7, j.stick.pivot)
    // Propeller: up to 2700 turns a minute. A camera takes so many pictures a second that the four blades seem to stand, to creep
    // or to run backwards: the same is done here for every frame rate, so that a stutter of the game never shows in it.
    const rate = s.rpm <= 0.004 ? 0 : 282.7 * clamp(s.rpm, 0, 1.05), part = Math.PI / 2, step1 = rate / this.frames, seen = (step1 - Math.round(step1 / part) * part) * this.frames; this.turn = (this.turn + dt * seen) % (Math.PI * 200); Q.setFromAxisAngle(N.set(0, 0, 1), this.turn); about(1, j.propeller.pivot); this.rig.smear.value = rate * this.shutter; this.rig.spin.value = smooth(0.04, 0.13, this.rig.smear.value); this.rig.flex.value = s.flex ?? 0
    this.heat += (clamp(0.25 + 0.75 * Math.max(s.gas, s.rpm)) * (rate > 0 ? 1 : 0) - this.heat) * e(1.2); this.rig.heat.value = this.heat
    // Head: thrown about by what the plane does, taken from the way it really moves; it looks into the turn.
    this.object.updateWorldMatrix(true, false); W.setFromMatrixPosition(this.object.matrixWorld)
    if (dt > 0.0005) {
      N.copy(W).sub(this.was).divideScalar(dt); P.copy(N).sub(this.way); if (this.fresh > 0 || P.length() > 60) { this.fresh = Math.max(0, this.fresh - 1); P.set(0, 0, 0) } this.way.copy(N); this.push.lerp(P.divideScalar(Math.max(dt, 0.008)).clampLength(0, 90), 1 - Math.exp(-dt * 12)); this.was.copy(W)
      N.copy(this.push).applyQuaternion(this.object.getWorldQuaternion(Q).invert()); const h = Math.min(dt, 0.033)
      P.set(clamp(N.y * 0.0035 - N.z * 0.006, -0.18, 0.3) + rough * 0.05 * Math.sin(this.clock * 83), 0, clamp(N.x * 0.006, -0.2, 0.2) + rough * 0.05 * Math.sin(this.clock * 71)); this.nodV.addScaledVector(P.sub(this.nod), h * 150).multiplyScalar(Math.exp(-h * 14)); this.nod.addScaledVector(this.nodV, h)
    }
    Q.setFromEuler(E.set(this.nod.x + (s.look?.[1] ?? -0.10 * l), s.look?.[0] ?? clamp(-s.steer * 0.7 - a * 0.28, -0.7, 0.7), this.nod.z)); about(8, j.pilot_head.pivot)
    // Panel: speed, height, revs, temperatures. 0 to 1 of the way around.
    const d = this.rig.dials.value, tell = [clamp(v / 130), ((s.height ?? 120) / 300) % 1, clamp(s.rpm) * 0.86, 0.35 + this.heat * 0.3, 0.55 + this.heat * 0.12, 0.7]; for (let i = 0; i < d.length; i++) d[i]!.w = tell[i] ?? 0.5
    this.rig.lamps.value.set(1, this.clock % 1.2 < 0.06 || Math.abs((this.clock % 1.2) - 0.17) < 0.03 ? 1 : 0)
  }
  /** It does not dent. Kept so that a plane can stand where a car does. */
  dent() { /* nothing */ }
  mend() { /* nothing */ }
  dispose() { const i = this.shadow.movers.indexOf(this.caster); if (i >= 0) this.shadow.movers.splice(i, 1); this.object.removeFromParent(); this.job?.dispose(); for (const k of [...Object.values(this.skins), this.deepSkin, this.none]) k.dispose(); (this.caster.material as THREE.Material).dispose() }
}
/** A plane to look at. Make the mirror first, add the object to the scene, call update() once a picture. */
export const plane = (ctx: Ctx, data: HeroData, o: { livery: Livery; own: boolean; mirror: Mirror }) => new RacePlane(ctx, data, o)
