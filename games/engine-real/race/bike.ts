import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { realLight } from '../light'
import type { RealRenderer } from '../lens'
import { livery, type PaintJob } from './livery'
import { LiveMirror } from './mirror'
import { BLACK, YELLOW } from './ploot'
import { bikeRig, bikeSkins, type BikeSkins } from './bikepaint'
import type { Hero, HeroData, HeroState, Livery, Mirror } from './types'

// The race bike, used like a hero car: loadBike(), then bike(ctx, data, ...), update() once a
// picture. One shape for each level with joints in it, five draw calls. The file comes from
// assets-source/bike (build.py in Blender, then pack.ts).
//
// +z forward, +x left, y up; the origin lies on the ground in the middle between the axles.
// 2.06 m long, 1.11 m high. Whoever rides it sets position, heading, pitch and lean of `object`
// (see lift()); everything that moves on the bike itself is done here. The rider hangs under
// `object` and asks hold() for the places of his hands and feet.

type V3 = [number, number, number]
interface Group { skin: string; corners: number; indices: number; pos: number; nor: number; rig: number; index: number }
interface Shape { min: V3; span: V3; groups: Group[] }
interface Joint { parent: number; pivot: V3; axis: V3 }
type JointName = 'frame' | 'steering' | 'fork' | 'wheel_front' | 'swing_arm' | 'wheel_rear' | 'clutch_lever' | 'brake_lever' | 'throttle' | 'gear_lever' | 'brake_pedal' | 'sprocket'
interface Joints { joints: Record<JointName, Joint>; chain: { x: number; front: V3; rear: V3; rf: number; rr: number; links: number }; dash: { at: V3; up: V3; half: [number, number] }; sockets: Record<string, V3> }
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
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-0.5, -0.1, -1.15), new THREE.Vector3(0.5, 1.25, 1.15)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.55, 0), 1.35); geo.userData.skins = skins
  return geo
}

/** Reads a file of pack.ts. */
export async function readBike(file: ArrayBuffer): Promise<HeroData> {
  if (new DataView(file).getUint32(0, true) !== 0x454b4942) throw new Error('This is not a bike')
  const all = new Uint8Array(await new Response(new Blob([new Uint8Array(file, 4)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = new DataView(all.buffer).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))) as Head, b = all.subarray(4 + n)
  const q = h.shadow, P = steps(b, q.pos, q.corners, 3), pos = new Float32Array(P.length), index = new Uint16Array(q.indices), shadow = new THREE.BufferGeometry(); for (let i = 0; i < pos.length; i++) pos[i] = q.min[i % 3]! + (P[i]! / 65535) * q.span[i % 3]!
  for (let i = 0; i < index.length; i++) index[i] = b[q.index + i]! | (b[q.index + q.indices + i]! << 8)
  shadow.setAttribute('position', new THREE.BufferAttribute(pos, 3)); shadow.setIndex(new THREE.BufferAttribute(index, 1)); shadow.computeVertexNormals(); shadow.computeBoundingSphere(); shadow.userData.joints = h.joints
  const shapes = h.levels.map((s) => shapeOf(b, s)); return { levels: shapes.slice(0, 3), far: shapes[3]!, shadow, sockets: h.joints.sockets }
}
let loaded: Promise<HeroData> | null = null
/** Loads the shapes once. */
export function loadBike(_ctx?: Ctx): Promise<HeroData> {
  loaded ??= fetch('/game-assets/real/race/bike.bin').then(async (r) => { if (!r.ok) throw new Error('bike.bin did not load'); return readBike(await r.arrayBuffer()) }).catch((e) => { loaded = null; throw e }); return loaded
}

/** The bike of Ploot itself. Any other livery: nose, tank and tail in base, sides and undertray in second, the logo as a badge where the sign stands. */
export const PLOOT_BIKE: Livery = { base: YELLOW, second: BLACK, band: 0, number: 0 }
/** What a bike has beside the state of a car. All of it may be left out. */
export interface BikeState extends HeroState { /** 0 let go, 1 pulled. */ clutch?: number; /** Foot on the gear lever: -1 down, 1 up. */ gear?: -1 | 0 | 1; /** Brake pedal, 0 to 1. Left out, it follows the brake. */ rearBrake?: number; /** Number on the dash. Left out, it is guessed from the speed. */ inGear?: number }
/** A bike on its wheels with a still engine. */
export const STANDING: BikeState = { speed: 0, steer: 0, gas: 0, brake: 0, rpm: 0, travel: [0, 0, 0, 0], spin: [0, 0, 0, 0], lean: 0, dirt: 0, body: 1, wet: 0, flaps: [0, 0, 0] }
/** Places that hands and feet hold on to. */
export type Hold = 'grip left' | 'grip right' | 'lever left' | 'lever right' | 'peg left' | 'peg right' | 'pedal left' | 'pedal right' | 'seat' | 'tank'

const Q = new THREE.Quaternion(), P = new THREE.Vector3(), N = new THREE.Vector3(), V = new THREE.Vector3(), W = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), T = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1)
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const J = { frame: 0, steering: 1, fork: 2, front: 3, arm: 4, rear: 5, clutch: 6, brake: 7, throttle: 8, gear: 9, pedal: 10, sprocket: 11 } as const
/** Radius across the tyre, front and rear, and of the wheels. The contact wanders over it when the bike leans. */
const CROWN = [0.0582, 0.097] as const, WHEEL = [0.3, 0.33] as const, AXLE = [0.72, -0.72] as const
/** Length of the arm, axle to pivot. */
const ARM = Math.hypot(0.33 - 0.425, -0.72 + 0.19373)
/** Metres that the origin of a leaning bike stands above the road, so that its round tyres neither float nor sink. */
export const lift = (lean: number) => ((CROWN[0] + CROWN[1]) / 2) * (1 - Math.cos(lean))
/** Metres that the place where the tyres touch lies beside the middle, to the side of the lean, along the road. */
export const beside = (lean: number) => ((CROWN[0] + CROWN[1]) / 2) * Math.sin(lean)

/** A sheet on the road with the share of the sky that is left under the bike. It dims only the light of the sky; what the sun does is in the shadow map. */
function underneath(): { material: THREE.MeshStandardMaterial; lean: { value: THREE.Vector4 }; knee: { value: THREE.Vector3 } } {
  const lean = { value: new THREE.Vector4(0, 1, 1, 0) }, knee = { value: new THREE.Vector3(0, 0, 9) }, m = new THREE.MeshStandardMaterial({ roughness: 1, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })
  m.onBeforeCompile = (s) => {
    s.uniforms.uLean = lean; s.uniforms.uKnee = knee
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;').replace('#include <project_vertex>', `#include <project_vertex>
      vAt = position.xz; { // A road is not as flat as this sheet: it counts as a hand's width nearer to the eye than it is.
        vec4 q = projectionMatrix * vec4(mvPosition.xyz * (1. - min(.09 / length(mvPosition.xyz), .5)), 1.); gl_Position.z = q.z / q.w * gl_Position.w; }`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vAt; uniform vec4 uLean; uniform vec3 uKnee;
/** Share of the sky that a lying rod hides from a place on the ground: metres beside it, its height, half its width, along it, half its length. */
float rod(float x, float h, float w, float z, float l){ float a = (atan((x + w) / h) - atan((x - w) / h)) / 3.1416, e = sqrt(x * x * .3 + h * h) * .9; return clamp(a * 1.25, 0., 1.) * smoothstep(-l - e, -l + e, z) * (1. - smoothstep(l - e, l + e, z)); }`)
      .replace('#include <opaque_fragment>', `{ // uLean: sine and cosine of the lean, how near the road is, unused. x runs along the road from the place of contact.
        float s = uLean.x, c = uLean.y, hide = 1.; float x = vAt.x;
        for (int i = 0; i < 2; i++) { float R = i == 0 ? .30 : .33, w = i == 0 ? .06 : .10; vec2 q = vec2(x, vAt.y - (i == 0 ? .72 : -.72)); float along1 = max(abs(q.y) - .035, 0.), h = R - sqrt(max(R * R - along1 * along1, 0.)) + .006 + max(along1 - R, 0.) * 3., m1 = x + s * (h * .5 + .05); // the tyre rises from the road to both ends
          float d = max(abs(m1) - w * .55, 0.), g = h * 1.1 + .012; hide *= 1. - .97 / (1. + pow(d / g, 2.)) * smoothstep(R * 1.35, R * .35, along1) * clamp(w * 1.6 / (h + w * .9), 0., 1.); }
        hide *= 1. - .62 * rod(x + s * .22, .15 * c + .06, .19, vAt.y + .02, .47); hide *= 1. - .30 * rod(x + s * .75, .78 * c + .08, .17, vAt.y + .05, .85); hide = mix(1., hide, uLean.z); // his knee: dark where it touches, a soft shade of thigh and shin around it
        if (uKnee.z < .5) { vec2 k = (vAt - uKnee.xy) * vec2(1., .72); float d = length(k), g = .030 + uKnee.z * 1.2; hide *= 1. - (.90 / (1. + pow(d / g, 2.6)) + .34 * smoothstep(.34, .02, d)) * smoothstep(.45, .05, uKnee.z); }
        vec3 sun = reflectedLight.directDiffuse, sky = reflectedLight.indirectDiffuse + 1e-5;
        gl_FragColor = vec4((sun * smoothstep(.0, .10, hide) + sky * hide) / (sun + sky), 1.); }`)
      .replace('#include <fog_fragment>', '').replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '')
  }
  m.customProgramCacheKey = () => 'race-bike-under-2'
  return { material: m, lean, knee }
}

export class RaceBike implements Hero {
  readonly object = new THREE.Group(); readonly caster: THREE.Mesh; readonly half = new THREE.Vector3(0.36, 0.58, 1.04); readonly middle = new THREE.Vector3(0, 0.57, 0)
  readonly mesh: THREE.Mesh; readonly skins: BikeSkins
  /** What the materials read. */ readonly rig = bikeRig()
  /** Mouth of the exhaust and the way it blows, in the axes of the bike. */ readonly sockets: HeroData['sockets']
  /** Seconds the camera stays open: they decide when spokes become a veil. */ shutter = 1 / 250
  /** Discs, front and rear: 0 cold, 1 glowing. */ readonly heat = [0, 0]
  private readonly j: Joints; private readonly lists = new Map<THREE.BufferGeometry, THREE.Material[]>(); private readonly shadow; private job: PaintJob | null = null; private now = -1; private chosen: number | null = null
  private readonly sheet: THREE.Mesh; private readonly under = underneath(); private pipe = 0; private grab = [0, 0, 0, 0]; private clock = 0; private links = 0; private turned = 0; private phase = 0; private shown = 0; private wait = 0

  constructor(private readonly ctx: Ctx, private readonly data: HeroData, private readonly o: { livery: Livery; own: boolean; mirror: Mirror }) {
    const j = (this.j = data.shadow.userData.joints as Joints); this.sockets = data.sockets; this.skins = bikeSkins(this.rig, j.chain.x); this.rig.dashAt.value.set(...j.dash.at); this.rig.dashUp.value.set(...j.dash.up)
    this.mesh = new THREE.Mesh(data.levels[0]!); this.mesh.name = 'bike'; this.mesh.receiveShadow = true; this.mesh.renderOrder = 7; this.object.add(this.mesh)
    this.caster = new THREE.Mesh(data.shadow, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })); this.caster.castShadow = true; this.caster.visible = false; this.object.add(this.caster); this.shadow = realLight(ctx).sky.shadow; this.shadow.movers.push(this.caster)
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.4).rotateX(-Math.PI / 2), this.under.material); this.sheet.renderOrder = 5; this.sheet.receiveShadow = true; this.object.add(this.sheet)
    for (const k of [this.mesh, this.caster, this.sheet]) k.userData.noBounce = true
    if (o.own && o.mirror instanceof LiveMirror) o.mirror.own.set(0.3, 0.45, 0.8)
    this.paint(o.livery); this.update(0, STANDING)
  }
  private wear(g: THREE.BufferGeometry) { let l = this.lists.get(g); if (!l) { l = (g.userData.skins as string[]).map((s) => this.skins[s]!); this.lists.set(g, l) } this.mesh.geometry = g; this.mesh.material = l }
  /** The own bike is as fine as the picture is good. */
  private follow() { const n = this.chosen ?? (this.o.own ? 2 - clamp((this.ctx.renderer as unknown as RealRenderer).quality, 0, 2) : 1); if (n === this.now) return; this.now = n; this.wear(n > 2 ? this.data.far : this.data.levels[n]!) }
  /** Where the chain runs, metres to the left. */ get chainX() { return this.j.chain.x }
  /** 0 the finest (for close by), 1 for racing, 2 for rivals, 3 for far away. The own bike never gets the last one. */
  level(n: 0 | 1 | 2 | 3) { this.chosen = this.o.own ? Math.min(n, 2) : n; this.follow() }
  /** Two colours, and a logo that takes the place of the sign. See coloursOf() in livery.ts for the colours of a coin. */
  paint(o: Livery) {
    // The paint shop of the cars makes the badge and mixes the colours; its drawing of a car body is not used.
    const old = this.job, k = (this.job = livery({ ...o, band: 0 }, 64)); this.skins.paint.dress({ base: k.base, second: k.second, mark: k.mark ?? (o.base === YELLOW ? null : false) }); old?.dispose()
  }

  update(dt: number, s: HeroState & Partial<BikeState>) {
    this.follow(); const m = this.rig.joints.value, j = this.j.joints, v = Math.abs(s.speed), e = (r: number) => (dt > 0 ? 1 - Math.exp(-dt * r) : 1); this.clock += dt
    const turn = (i: number, k: Joint, from: number, w: number, axis = N.set(...k.axis)) => { Q.setFromAxisAngle(axis, w); P.set(...k.pivot); T.compose(P, Q, ONE).multiply(M.makeTranslation(-P.x, -P.y, -P.z)); m[i]!.multiplyMatrices(m[from]!, T) }
    // Steering, fork, front wheel. A travel of the wheel is measured straight up, the fork moves along its own line.
    turn(J.steering, j.steering, 0, s.steer); const up = N.set(...j.fork.axis), slide = clamp((s.travel[0] ?? 0) / up.y, -0.05, 0.075); m[J.fork]!.multiplyMatrices(m[J.steering]!, T.makeTranslation(0, up.y * slide, up.z * slide)); turn(J.front, j.wheel_front, J.fork, s.spin[0] ?? 0)
    // Arm, rear wheel, chain.
    const rise = clamp(s.travel[2] ?? 0, -0.06, 0.08), a0 = Math.asin((0.33 - 0.425) / ARM), a1 = Math.asin(clamp((0.33 - 0.425 + rise) / ARM, -0.9, 0.9)), swing = a1 - a0; turn(J.arm, j.swing_arm, 0, swing, X); const spin = s.spin[2] ?? 0; turn(J.rear, j.wheel_rear, J.arm, spin - swing, X)
    const c = this.j.chain, z = -0.19373 - ARM * Math.cos(a1), y = 0.425 + ARM * Math.sin(a1); this.rig.path.value.set(c.front[2], c.front[1], z, y)
    const D = Math.hypot(z - c.front[2], y - c.front[1]), k = (c.rr - c.rf) / D, A = Math.acos(-k), way = D * Math.sqrt(1 - k * k), long = 2 * way + 2 * A * c.rr + (2 * Math.PI - 2 * A) * c.rf, pitch = long / c.links
    // A pin has to lie in a gap between two teeth: the first gap behind the place where the chain meets the sprocket.
    const tooth = (2 * Math.PI) / 45, tilt = Math.atan2(y - c.front[1], -(z - c.front[2])), top = tilt + A - Math.PI / 2 // angle of the first contact from straight up, toward the rear
    const gap = tooth / 2, first = (((top - gap) % tooth) + tooth) % tooth; this.phase = ((way + first * c.rr) / pitch) % 1
    // Seen in single pictures a fast chain would creep or run backwards: beyond a third of a link a picture it is shown slow, and its links melt into one another.
    const step = (spin - this.turned) / tooth; this.turned = spin; const fast = dt > 0 ? Math.abs(step) : 0; this.links = (this.links - (Math.abs(step) > 40 ? 0 : fast > 0.6 ? Math.sign(step) * 0.6 : step) + c.links * 8) % c.links; this.rig.run.value.set(c.rf, c.rr, dt > 0 ? this.links + this.phase : (this.phase - spin / tooth) % c.links, c.links)
    turn(J.sprocket, j.sprocket, 0, (spin * 45) / 25, X)
    // Hands and feet.
    const want = [s.clutch ?? 0, Math.max(s.brake > 0.03 ? 0.35 : 0, s.brake), s.gear ?? 0, s.rearBrake ?? s.brake * 0.6]; for (let i = 0; i < 4; i++) this.grab[i]! += (want[i]! - this.grab[i]!) * e(20)
    turn(J.clutch, j.clutch_lever, J.steering, 0.30 * this.grab[0]!, Y); turn(J.brake, j.brake_lever, J.steering, -0.22 * this.grab[1]!, Y); turn(J.throttle, j.throttle, J.steering, -0.95 * clamp(s.gas)); turn(J.gear, j.gear_lever, 0, -0.16 * this.grab[2]!, X); turn(J.pedal, j.brake_pedal, 0, 0.13 * this.grab[3]!, X)
    // Spokes: seven of them. When the shutter lets one sweep over a third of the gap they turn into a veil.
    const sweep = (r: number) => ((v / r) * this.shutter) / ((2 * Math.PI) / 7); this.rig.blur.value.set(smooth(0.14, 0.42, sweep(WHEEL[0])), smooth(0.14, 0.42, sweep(WHEEL[1])), smooth(0.25, 1.2, fast))
    // Discs take the heat of the brakes and give it to the wind.
    for (const i of [0, 1]) this.heat[i] = clamp(this.heat[i]! + dt * (s.brake * Math.min(1.2, v / 70) ** 1.5 * (i ? 0.05 : 0.26) - this.heat[i]! * (0.10 + v * 0.0030))); this.pipe += (clamp(0.2 + 0.8 * Math.max(s.gas, s.rpm)) * (s.rpm > 0.01 ? 1 : 0) - this.pipe) * e(0.8); this.rig.heat.value.set(this.heat[0]!, this.heat[1]!, this.pipe)
    this.rig.lamps.value.set(1, Math.max(s.brake > 0.03 ? 1 : 0, this.grab[3]! > 0.05 ? 1 : 0)); this.wait -= dt; if (this.wait <= 0) { this.wait = 0.12; this.shown = Math.min(999, v * 3.6) } this.rig.dash.value.set(this.shown, clamp(s.rpm), s.inGear ?? (v < 0.5 ? 0 : clamp(1 + Math.floor(v / 14), 1, 6)), 1)
    // The sheet stays flat on the road while the bike leans over it.
    const l = s.lean, sunk = ((s.travel[0] ?? 0) + (s.travel[2] ?? 0)) / 2; this.under.lean.value.set(Math.sin(l), Math.cos(l), 1, 0); this.sheet.quaternion.setFromAxisAngle(N.set(0, 0, 1), -l); this.sheet.position.set(-beside(l) - sunk * Math.sin(l), 0.004 - lift(l) + sunk * Math.cos(l), 0).applyQuaternion(this.sheet.quaternion)
  }
  /** The knee nearest to the road, in the axes of the bike, or null: it shades the road where it touches. */
  kneeAt(p: THREE.Vector3 | null) { const k = this.under.knee.value; if (!p) { k.z = 9; return } this.sheet.updateMatrix(); V.copy(p).applyMatrix4(M.copy(this.sheet.matrix).invert()); k.set(V.x, V.z, Math.max(0, V.y - 0.01)) }
  /** Where the road below it is, in the world: with this the shade under it stays on the road through wheelies and falls. After update() and after `object` was placed. up: rad that a wheel is off the road. */
  onRoad(at: THREE.Vector3, turn: THREE.Quaternion, up = 0) { this.object.updateMatrixWorld(); T.compose(at, turn, ONE); M.copy(this.object.matrixWorld).invert().multiply(T); M.decompose(this.sheet.position, this.sheet.quaternion, V); this.under.lean.value.z = 1 - 0.8 * smooth(0.02, 0.22, up); this.sheet.updateMatrixWorld(true) }
  /** Where a hand or a foot finds its hold now, in the axes of the bike: x to the left along the grip or peg, y up, z forward. Call it after update(). */
  hold(name: Hold, out: THREE.Matrix4): THREE.Matrix4 {
    const s = name.endsWith('right') ? -1 : 1, left = s > 0, m = this.rig.joints.value
    const at = (x: number, y: number, z: number, along: THREE.Vector3 | null, from: number) => {
      if (along) { along.normalize(); W.copy(Y).addScaledVector(along, -along.y).normalize(); out.makeBasis(along, W, V.crossVectors(along, W)) } else out.identity()
      return out.setPosition(x, y, z).premultiply(m[from]!)
    }
    switch (name) {
      case 'grip left': case 'grip right': return at(0.312 * s, 0.849, 0.382, N.set(0.895, -0.116 * s, -0.43 * s), left ? J.steering : J.throttle)
      case 'lever left': case 'lever right': return at(0.425 * s, 0.808, 0.417, null, left ? J.clutch : J.brake)
      case 'peg left': case 'peg right': return at(0.245 * s, 0.363, -0.315, null, J.frame)
      case 'pedal left': case 'pedal right': return at(0.235 * s, 0.31, -0.19, null, left ? J.gear : J.pedal)
      case 'seat': return at(0, 0.84, -0.315, null, J.frame)
      default: return at(0, 0.984, 0.055, null, J.frame)
    }
  }
  /** It does not dent. Kept so that a bike can stand where a car does. */
  dent() { /* nothing */ }
  mend() { /* nothing */ }
  dispose() { const i = this.shadow.movers.indexOf(this.caster); if (i >= 0) this.shadow.movers.splice(i, 1); this.object.removeFromParent(); this.job?.dispose(); for (const k of new Set(Object.values(this.skins))) k.dispose(); this.sheet.geometry.dispose(); this.under.material.dispose(); (this.caster.material as THREE.Material).dispose() }
}
/** A bike to look at. Make the mirror first, add the object to the scene, call update() once a picture. */
export const bike = (ctx: Ctx, data: HeroData, o: { livery: Livery; own: boolean; mirror: Mirror }) => new RaceBike(ctx, data, o)
