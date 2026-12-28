import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { realLight } from '../light'
import type { RealRenderer } from '../lens'
import { livery, type PaintJob } from './livery'
import { LiveMirror } from './mirror'
import { BOAT_GOLD, boatRig, boatSkins, type BoatSkins } from './boatpaint'
import type { Hero, HeroData, HeroState, Livery, Mirror } from './types'

// The race boat, used like a hero car: loadBoat(), then boat(ctx, data, ...), update() once
// a picture. One shape for each level with joints in it, six draw calls. The file comes from
// assets-source/boat (build.py in Blender, then pack.ts).
//
// +z forward, +x left, y up; the origin lies on the waterline of the boat at rest, 14 m
// long, 3.8 m wide. Whoever moves it sets position and turn of `object`; everything that
// moves on the boat itself is done here.

type V3 = [number, number, number]
interface Group { skin: string; corners: number; indices: number; pos: number; nor: number; rig: number; index: number }
interface Shape { min: V3; span: V3; groups: Group[] }
interface Joints { wheel: V3; wheelAxis: V3; driveLeft: V3; driveRight: V3; propLeft: V3; propRight: V3; tabLeft: [V3, V3]; tabRight: [V3, V3]; headDriver: V3; headMate: V3; antenna: V3; lampLeft: V3; lampRight: V3; lines: BoatLines }
/** Every 25 cm from the stem to the transom (t metres behind the stem): heights of chine, keel and edge of the deck, half the width there. For spray and floating. */
export interface BoatLines { t: number[]; chine: number[]; keel: number[]; edge: number[]; width: number[] }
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
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-2, -1, -7.2), new THREE.Vector3(2, 3.9, 7.05)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.2, 0), 7.6); geo.userData.skins = skins
  return geo
}

/** Reads a file of pack.ts. */
export async function readBoat(file: ArrayBuffer): Promise<HeroData> {
  if (new DataView(file).getUint32(0, true) !== 0x54414f42) throw new Error('This is not a boat')
  const all = new Uint8Array(await new Response(new Blob([new Uint8Array(file, 4)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = new DataView(all.buffer).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))) as Head, b = all.subarray(4 + n)
  const q = h.shadow, P = steps(b, q.pos, q.corners, 3), pos = new Float32Array(P.length), index = new Uint16Array(q.indices), shadow = new THREE.BufferGeometry(); for (let i = 0; i < pos.length; i++) pos[i] = q.min[i % 3]! + (P[i]! / 65535) * q.span[i % 3]!
  for (let i = 0; i < index.length; i++) index[i] = b[q.index + i]! | (b[q.index + q.indices + i]! << 8)
  shadow.setAttribute('position', new THREE.BufferAttribute(pos, 3)); shadow.setIndex(new THREE.BufferAttribute(index, 1)); shadow.computeVertexNormals(); shadow.computeBoundingSphere(); shadow.userData.joints = h.joints
  const j = h.joints, shapes = h.levels.map((s) => shapeOf(b, s))
  return { levels: shapes.slice(0, 3), far: shapes[3]!, shadow, sockets: { wheel: j.wheel, 'wheel axis': j.wheelAxis, 'drive left': j.driveLeft, 'drive right': j.driveRight, 'propeller left': j.propLeft, 'propeller right': j.propRight, 'head driver': j.headDriver, 'head mate': j.headMate, 'lamp left': j.lampLeft, 'lamp right': j.lampRight, eye: [j.headDriver[0], j.headDriver[1] + 0.14, j.headDriver[2] + 0.12], bow: [0, 1.65, 7], stern: [0, 0.4, -7] } }
}
/** Lines of the hull, for spray, wake and floating. */
export const boatLines = (d: HeroData): BoatLines => (d.shadow.userData.joints as Joints).lines
let loaded: Promise<HeroData> | null = null
/** Loads the shapes once. */
export function loadBoat(_ctx?: Ctx): Promise<HeroData> {
  loaded ??= fetch('/game-assets/real/race/boat.bin').then(async (r) => { if (!r.ok) throw new Error('boat.bin did not load'); return readBoat(await r.arrayBuffer()) }).catch((e) => { loaded = null; throw e }); return loaded
}

/** The boat of Ploot itself: gold with its own sign. Any other livery gives lacquer in the colours of a coin and its logo as a badge. */
export const GOLD_BOAT: Livery = { base: 0xb98a35, second: 0x17181a, band: 0, number: 0, gold: true }
/** What a boat has beside the state of a car. All of it may be left out. */
export interface BoatState extends HeroState {
  /** Drives up or down, rad. */ trim?: number
  /** Height of the water at the hull in the axes of the boat: metres at the middle, rise for every metre to the bow. Left out, it is guessed from the speed. */ line?: readonly [number, number]
  /** White water beside the hull, 0 to 1. Left out: from the speed. */ wash?: number
}
/** A boat that lies still. */
export const MOORED: BoatState = { speed: 0, steer: 0, gas: 0, brake: 0, rpm: 0, travel: [0, 0, 0, 0], spin: [0, 0, 0, 0], lean: 0, dirt: 0, body: 1, wet: 0.3, flaps: [0, 0, 0] }

const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), P = new THREE.Vector3(), N = new THREE.Vector3(), W = new THREE.Vector3(), M = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1)
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }

/** A turning propeller: no blades, a thin veil with a few soft streaks that seem to creep. */
const DISH = [/* glsl */ `varying vec2 vQ; varying vec3 vN2; void main(){ vQ = position.xy; vN2 = normalize(normalMatrix * vec3(0., 0., 1.)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  /* glsl */ `varying vec2 vQ; varying vec3 vN2; uniform float uSpin, uTurn; uniform vec3 uLight, uSunC, uSunV; void main(){ float r = length(vQ) / .262, a = atan(vQ.y, vQ.x), s = pow(.5 + .5 * cos(a * 5. - uTurn * .13 + r * 1.6), 3.); if (r > 1.) discard; float rim = smoothstep(1., .93, r), al = uSpin * rim * smoothstep(.2, .34, r) * (.13 + .20 * s + .16 * smoothstep(.86, .95, r)); vec3 n = normalize(vN2 + .35 * vec3(-sin(a), cos(a), 0.)); gl_FragColor = vec4((vec3(.34, .26, .18) * uLight + vec3(.30, .23, .15) * uSunC * .3183 * abs(dot(n, uSunV))) * (.75 + .5 * s), al); }`] as const
export class RaceBoat implements Hero {
  readonly object = new THREE.Group(); readonly caster: THREE.Mesh; readonly half = new THREE.Vector3(1.95, 1.75, 7.05); readonly middle = new THREE.Vector3(0, 0.95, 0)
  readonly mesh: THREE.Mesh; readonly skins: BoatSkins
  /** What the materials read. Whoever makes the water may change line, wet and wash after update(). */ readonly rig = boatRig()
  private readonly j: Joints; private readonly lists = new Map<THREE.BufferGeometry, THREE.Material[]>(); private readonly dishes: THREE.Mesh[] = []; private readonly dish: THREE.ShaderMaterial; private readonly shadow; private job: PaintJob | null = null; private now = -1; private chosen: number | null = null
  private turn = 0; private steer = 0; private tabs = [0, 0]; private wet = 0.3; private readonly was = new THREE.Vector3(); private readonly way = new THREE.Vector3(); private readonly push = new THREE.Vector3(); private readonly nod = new THREE.Vector3(); private readonly nodV = new THREE.Vector3(); private whip = new THREE.Vector2(); private whipV = new THREE.Vector2(); private fresh = 3
  /** Its colour for the picture in the water. */ private readonly inWater = new THREE.Vector4(0.6, 0.6, 0.6, 0)

  constructor(private readonly ctx: Ctx, private readonly data: HeroData, private readonly o: { livery: Livery; own: boolean; mirror: Mirror }) {
    this.j = data.shadow.userData.joints as Joints; this.skins = boatSkins(this.rig)
    this.mesh = new THREE.Mesh(data.levels[0]!); this.mesh.name = 'boat'; this.mesh.receiveShadow = true; this.object.add(this.mesh)
    // A camera inside the cabin looks at dry things. Asked while drawing: a camera may still move after update().
    this.mesh.onBeforeRender = (_r, _s, camera) => { const p = P.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(M.copy(this.object.matrixWorld).invert()); this.rig.inside.value = this.o.own && Math.abs(p.x) < 1.25 && p.y > 1.1 && p.y < 2.85 && p.z > -4.4 && p.z < 0.4 ? 1 : 0 }
    this.caster = new THREE.Mesh(data.shadow, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })); this.caster.castShadow = true; this.caster.visible = false; this.object.add(this.caster); this.shadow = realLight(ctx).sky.shadow; this.shadow.movers.push(this.caster)
    for (const k of [this.mesh, this.caster]) k.userData.noBounce = true
    this.dish = new THREE.ShaderMaterial({ vertexShader: DISH[0], fragmentShader: DISH[1], uniforms: { uSpin: this.rig.spin, uTurn: { value: 0 }, uLight: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() }, uSunV: { value: new THREE.Vector3(0, 1, 0) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); this.dish.fog = false
    for (const p of [this.j.propLeft, this.j.propRight]) { const d = new THREE.Mesh(ROUND, this.dish); d.matrixAutoUpdate = false; d.frustumCulled = false; d.renderOrder = 7; d.userData.noBounce = true; d.userData.at = p; this.object.add(d); this.dishes.push(d) }
    // The water is not drawn inside of it: see WaterHull in water.ts.
    this.object.userData.hull = { half: new THREE.Vector3(1.6, 0.65, 4.9), middle: new THREE.Vector3(0, 1.0, -1.75), bow: 0.9, skin: this.inWater }
    if (o.own && o.mirror instanceof LiveMirror) o.mirror.own.set(1.8, 1.1, 6.6)
    this.paint(o.livery); this.update(0, MOORED)
  }
  private wear(g: THREE.BufferGeometry) { let l = this.lists.get(g); if (!l) { l = (g.userData.skins as string[]).map((s) => this.skins[s]!); this.lists.set(g, l) } this.mesh.geometry = g; this.mesh.material = l }
  /** The own boat is as fine as the picture is good. */
  private follow() { const n = this.chosen ?? (this.o.own ? 2 - clamp((this.ctx.renderer as unknown as RealRenderer).quality, 0, 2) : 0); if (n === this.now) return; this.now = n; this.wear(n > 2 ? this.data.far : this.data.levels[n]!) }
  /** 0 the finest, 3 the one for far away. The own boat never gets the last one. */
  level(n: 0 | 1 | 2 | 3) { this.chosen = this.o.own ? Math.min(n, 2) : n; this.follow() }
  /** gold: the boat of Ploot, with a logo it carries that instead of the sign. Else the colours of a coin, see coloursOf() in livery.ts. */
  paint(o: Livery) {
    // The paint shop of the cars makes the badge and mixes the colours; its drawing of a car body is not used.
    const old = this.job, k = (this.job = livery({ ...o, band: 0 }, 64)), own = !!o.gold; this.skins.paint.dress({ base: own ? BOAT_GOLD : k.base, metal: own ? 1 : 0.55, mark: k.mark ?? (own ? null : false) }); { const c = own ? BOAT_GOLD : k.base; this.inWater.set(c.r, c.g, c.b, own && !k.mark ? 1 : 0) } this.skins.trim.accent(own ? BOAT_GOLD : k.second); old?.dispose()
  }

  update(dt: number, s: HeroState & Partial<BoatState>) {
    this.follow(); const m = this.rig.joints.value, j = this.j, v = Math.abs(s.speed), e = (r: number) => (dt > 0 ? 1 - Math.exp(-dt * r) : 1)
    const about = (i: number, at: V3) => { P.set(...at); m[i]!.compose(P, Q, ONE).multiply(M.makeTranslation(-at[0], -at[1], -at[2])) }
    // Wheel and drives: hydraulics are slower than hands. The hands stay where they are, so the wheel turns no farther than they would.
    this.steer += (s.steer - this.steer) * e(9); Q.setFromAxisAngle(N.set(...j.wheelAxis), clamp(s.steer * 1.6, -0.55, 0.55)); about(1, j.wheel)
    const trim = clamp(s.trim ?? 0.05 * smooth(8, 40, v), -0.12, 0.3), yaw = clamp(-this.steer * 0.9, -0.45, 0.45)
    this.turn = (this.turn + dt * (6 + 150 * clamp(Math.max(s.rpm, s.gas * 0.25))) * (s.rpm + s.gas > 0.01 ? 1 : 0)) % (Math.PI * 200)
    for (const [k, d, p] of [[0, j.driveLeft, j.propLeft], [1, j.driveRight, j.propRight]] as const) {
      Q.setFromAxisAngle(Y, yaw).multiply(Q2.setFromAxisAngle(X, trim)); about(2 + k, d); Q.setFromAxisAngle(Z, (k ? 1 : -1) * this.turn); about(4 + k, p); m[4 + k]!.premultiply(m[2 + k]!)
    }
    this.rig.spin.value = smooth(0.1, 0.4, Math.max(s.rpm, s.gas * 0.5))
    // Drawn only where one could see it.
    this.object.updateWorldMatrix(true, false); P.setFromMatrixPosition(this.ctx.camera.matrixWorld); const far = P.distanceToSquared(W.setFromMatrixPosition(this.object.matrixWorld));
    for (const [k, d] of this.dishes.entries()) { d.visible = this.rig.spin.value > 0.02 && far < 6400; if (d.visible) { const p = d.userData.at as V3; d.matrix.copy(m[2 + k]!).multiply(M.makeTranslation(p[0], p[1], p[2])) } }
    if (this.dishes[0]!.visible) { const u = this.dish.uniforms, sky = realLight(this.ctx).sky; u.uTurn!.value = this.turn; (u.uLight!.value as THREE.Color).copy(sky.haze.uRlFar.value); (u.uSunC!.value as THREE.Color).copy(sky.sunLight); (u.uSunV!.value as THREE.Vector3).copy(sky.sunDirection).transformDirection(this.ctx.camera.matrixWorldInverse) }
    // Trim tabs: flaps[1] moves both, flaps[0] one against the other; without orders they work against the lean.
    const lean = clamp(s.lean * 0.5, -0.12, 0.12); for (const k of [0, 1]) { const [a, b] = k ? j.tabRight : j.tabLeft, want = clamp(0.03 + s.flaps[1] * 0.18 + (k ? -1 : 1) * (s.flaps[0] * 0.18 + lean), -0.02, 0.3); this.tabs[k]! += (want - this.tabs[k]!) * e(6); N.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); if (N.x > 0) N.negate(); Q.setFromAxisAngle(N, this.tabs[k]!); about(6 + k, a) }
    // Heads and antenna: thrown about by what the boat does, taken from the way it really moves.
    this.object.updateWorldMatrix(true, false); W.setFromMatrixPosition(this.object.matrixWorld)
    if (dt > 0.0005) {
      N.copy(W).sub(this.was).divideScalar(dt); P.copy(N).sub(this.way); if (this.fresh > 0 || P.length() > 60) { this.fresh = Math.max(0, this.fresh - 1); P.set(0, 0, 0) } this.way.copy(N); this.push.lerp(P.divideScalar(Math.max(dt, 0.008)).clampLength(0, 45), 1 - Math.exp(-dt * 14)); this.was.copy(W)
      N.copy(this.push).applyQuaternion(this.object.getWorldQuaternion(Q).invert()); const h = Math.min(dt, 0.033)
      P.set(clamp(N.y * 0.010 - N.z * 0.010, -0.3, 0.35), clamp(N.y * 0.0018, -0.025, 0.06), clamp(N.x * 0.018, -0.3, 0.3)); this.nodV.addScaledVector(P.sub(this.nod), h * 160).multiplyScalar(Math.exp(-h * 13)); this.nod.addScaledVector(this.nodV, h)
      for (const [c, f] of [['x', clamp(N.z * 0.012 - v * 0.0035, -0.35, 0.2)], ['y', clamp(-N.x * 0.012 + N.y * 0.002, -0.3, 0.3)]] as const) { this.whipV[c] = (this.whipV[c] + (f - this.whip[c]) * h * 420) * Math.exp(-h * 3.2); this.whip[c] += this.whipV[c] * h }
    }
    Q.setFromEuler(E.set(this.nod.x, clamp(s.steer * 0.9, -0.55, 0.55), this.nod.z - clamp(s.lean * 0.4, -0.15, 0.15))); about(8, j.headDriver); Q.setFromEuler(E.set(this.nod.x * 1.15, clamp(s.steer * 0.6, -0.4, 0.4), this.nod.z)); about(9, j.headMate); /* Knees give way under a blow. */ for (const k of [8, 9]) m[k]!.premultiply(M.makeTranslation(0, -this.nod.y, 0)); Q.setFromEuler(E.set(clamp(this.whip.x, -0.5, 0.5), 0, clamp(this.whip.y, -0.4, 0.4))); about(10, j.antenna)
    // Water on it. At speed the bow is out of the water and the line runs down toward the stern.
    this.wet += (clamp(Math.max(s.wet, 0.25 + 0.5 * smooth(3, 22, v))) - this.wet) * e(s.wet > this.wet ? 6 : 0.25); const run = smooth(4, 22, v), line = this.rig.line.value; this.rig.wet.value = this.wet
    line.set(s.line?.[0] ?? 0.10 + 0.18 * run, s.line?.[1] ?? 0.02 + 0.085 * run, 0.12 + 0.55 * this.wet, 0.15 + v * 0.03); this.rig.wash.value = s.wash ?? smooth(3, 16, v); this.rig.lamps.value.set(1, 1)
  }
  /** A closed racing hull does not dent. Kept so that a boat can stand where a car does. */
  dent() { /* nothing */ }
  mend() { /* nothing */ }
  dispose() { const i = this.shadow.movers.indexOf(this.caster); if (i >= 0) this.shadow.movers.splice(i, 1); this.object.removeFromParent(); this.job?.dispose(); this.dish.dispose(); for (const k of Object.values(this.skins)) k.dispose(); (this.caster.material as THREE.Material).dispose() }
}
const E = new THREE.Euler(), ROUND = new THREE.CircleGeometry(0.262, 28)
/** A boat to look at. Make the mirror first, add the object to the scene, call update() once a picture. */
export const boat = (ctx: Ctx, data: HeroData, o: { livery: Livery; own: boolean; mirror: Mirror }) => new RaceBoat(ctx, data, o)
