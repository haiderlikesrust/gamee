import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { realLight } from '../light'
import type { RealRenderer } from '../lens'
import { evening } from '../sky'
import { livery, plateBadges, putOn, type PaintJob } from './livery'
import { LiveMirror } from './mirror'
import { DENTS, outfit, rig, wear, type Outfit } from './paint'
import { discMap, treadMap, type Picture } from './tread'
import type { Hero, HeroData, HeroState, Kind, Livery, Mirror } from './types'

// The hero cars: one shape per level with joints in it, one draw call per skin.
// The file comes from scripts/hero/make.ts. Wheels turn, steer and carry in the
// vertex shader, dents are pressed there too, so eight cars share one shape.
//
// Level 0 is the finest, 1 and 2 have a third and a sixth of its triangles, 3 is a
// car of a few dots. The own car follows the quality of the picture by itself and
// never uses 3, unless the game says otherwise with level().

const FILE: Partial<Record<Kind, string>> = { car: 'car-wild.bin' }
/** Joints: see make.ts and Rig. Which wheel: front left, front right, rear left, rear right. */
const STILL = 3, TURN = 7, WHEELS = ['front left', 'front right', 'rear left', 'rear right'] as const
type V3 = [number, number, number]

// ---- The file ---------------------------------------------------------------

interface Group { skin: string; corners: number; indices: number; /** joint, axle, kind, corners, indices */ runs: [number, number, number, number, number][]; pos: number; nor: number; more: number; index: number; kinds?: number; uv?: number; uvMin?: [number, number]; uvSize?: [number, number] }
interface Shape { min: V3; span: V3; groups: Group[] }
interface Head { v: number; levels: Shape[]; far: Shape; shadow: { min: V3; span: V3; corners: number; indices: number; pos: number; index: number }; under: { w: number; h: number; x: number; z: number; at: number }; veil: { w: number; h: number; at: number }; wheel: { front: { radius: number }; rear: { radius: number } }; sockets: Record<string, V3> }
/** What belongs to a kind of car beside its shapes. Kept with the shadow copy, so that HeroData stays what types.ts says. */
interface More { under: THREE.DataTexture; underSize: [number, number]; veil: THREE.DataTexture; tread: THREE.DataTexture; fibres: THREE.DataTexture; radius: number }

/** Names of the skins of a shape, in the order of its groups. */
const skinsOf = (g: THREE.BufferGeometry) => g.userData.skins as string[]

function shapeOf(b: ArrayBuffer, start: number, s: Shape): THREE.BufferGeometry {
  // A run of a wheel is stored once and stands on both sides of the car.
  const twice = (r: Group['runs'][number]) => (r[1] ? 2 : 1), V = s.groups.reduce((n, g) => n + g.runs.reduce((m, r) => m + r[3] * twice(r), 0), 0), I = s.groups.reduce((n, g) => n + g.runs.reduce((m, r) => m + r[4] * twice(r), 0), 0)
  const pos = new Float32Array(V * 3), nor = new Int16Array(V * 4), uv = new Float32Array(V * 2), more = new Uint8Array(V * 4), index = V > 65535 ? new Uint32Array(I) : new Uint16Array(I), geo = new THREE.BufferGeometry(), skins: string[] = []
  let v = 0, i = 0
  for (const g of s.groups) {
    const P = new Uint16Array(b, start + g.pos, g.corners * 3), N = new Int16Array(b, start + g.nor, g.corners * 2), M = new Uint8Array(b, start + g.more, g.corners * 2), X = new Uint16Array(b, start + g.index, g.indices), K = g.kinds === undefined ? null : new Uint8Array(b, start + g.kinds, g.corners), U = g.uv === undefined ? null : new Uint16Array(b, start + g.uv, g.corners * 2), from = i
    let v0 = 0, i0 = 0
    for (const [joint, axle, kind, n, m] of g.runs) {
      for (let side = 0; side < (axle ? 2 : 1); side++) {
        const flip = side === 1, wheel = (axle - 1) * 2 + side, j = !axle ? joint : joint === 3 ? STILL + wheel : TURN + wheel + (joint === 5 ? 16 : joint === 6 ? 32 : 0), base = v
        for (let k = v0; k < v0 + n; k++, v++) {
          for (let a = 0; a < 3; a++) pos[v * 3 + a] = s.min[a]! + (P[k * 3 + a]! / 65535) * s.span[a]!
          let x = N[k * 2]! / 32767, y = N[k * 2 + 1]! / 32767; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
          const l = 32767 / Math.hypot(x, y, z); if (flip) { pos[v * 3]! *= -1; x = -x } nor[v * 4] = x * l; nor[v * 4 + 1] = y * l; nor[v * 4 + 2] = z * l
          if (U) { uv[v * 2] = g.uvMin![0] + (U[k * 2]! / 65535) * g.uvSize![0]; uv[v * 2 + 1] = g.uvMin![1] + (U[k * 2 + 1]! / 65535) * g.uvSize![1] }
          more[v * 4] = j; more[v * 4 + 1] = K ? K[k]! : kind; more[v * 4 + 2] = M[k * 2 + 1]!; more[v * 4 + 3] = M[k * 2]!
        }
        for (let k = i0; k < i0 + m; k += 3) { const c = flip ? [0, 2, 1] : [0, 1, 2]; for (const q of c) index[i++] = X[k + q]! - v0 + base }
      }
      v0 += n; i0 += m
    }
    geo.addGroup(from, i - from, skins.length); skins.push(g.skin)
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('aRig', new THREE.BufferAttribute(more, 4)); geo.setIndex(new THREE.BufferAttribute(index, 1))
  // Wheels lie around the origin until the shader puts them into their place.
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.55, 0.23), 2.75); geo.boundingBox = new THREE.Box3(new THREE.Vector3(-1.05, 0, -2.2), new THREE.Vector3(1.05, 1.14, 2.65)); geo.userData.skins = skins
  return geo
}

const picture = (p: Pick<Picture, 'width' | 'height' | 'data'> | { width: number; height: number; data: Uint8Array }, format: THREE.PixelFormat = THREE.RGBAFormat, wrap: THREE.Wrapping = THREE.RepeatWrapping) => {
  const t = new THREE.DataTexture(new Uint8Array(p.data.buffer as ArrayBuffer, p.data.byteOffset, p.data.byteLength), p.width, p.height, format)
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = wrap; t.anisotropy = 8; t.needsUpdate = true; return t
}

/** Reads a file of make.ts. */
export function readHero(b: ArrayBuffer): HeroData {
  const d = new DataView(b); if (d.getUint32(0, true) !== 0x45434152) throw new Error('This is not a car')
  const start = 8 + d.getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, start - 8))) as Head, shadow = new THREE.BufferGeometry(), q = h.shadow, P = new Uint16Array(b, start + q.pos, q.corners * 3), pos = new Float32Array(q.corners * 3)
  for (let i = 0; i < pos.length; i++) pos[i] = q.min[i % 3]! + (P[i]! / 65535) * q.span[i % 3]!
  shadow.setAttribute('position', new THREE.BufferAttribute(pos, 3)); shadow.setIndex(new THREE.BufferAttribute(new Uint16Array(b, start + q.index, q.indices).slice(), 1)); shadow.computeVertexNormals(); shadow.computeBoundingSphere()
  const veil = picture({ width: h.veil.w, height: h.veil.h, data: new Uint8Array(b, start + h.veil.at, h.veil.w * h.veil.h * 4).slice() }); veil.wrapS = THREE.ClampToEdgeWrapping
  const more: More = { under: picture({ width: h.under.w, height: h.under.h, data: new Uint8Array(b, start + h.under.at, h.under.w * h.under.h).slice() }, THREE.RedFormat, THREE.ClampToEdgeWrapping), underSize: [h.under.x, h.under.z], veil, tread: picture(treadMap()), fibres: picture(discMap()), radius: h.wheel.front.radius }
  shadow.userData.more = more
  return { levels: h.levels.map((s) => shapeOf(b, start, s)), far: shapeOf(b, start, h.far), shadow, sockets: h.sockets }
}

const loaded = new Map<Kind, Promise<HeroData>>()
/** Loads the shapes of a kind once. */
export function loadHero(_ctx: Ctx, kind: Kind): Promise<HeroData> {
  const file = FILE[kind]; if (!file) return Promise.reject(new Error(`There is no ${kind} yet`))
  let p = loaded.get(kind)
  if (!p) { p = fetch(`/game-assets/real/race/${file}`).then(async (r) => { if (!r.ok) throw new Error(`${file} did not load`); return readHero(await r.arrayBuffer()) }); p.catch(() => loaded.delete(kind)); loaded.set(kind, p) }
  return p
}

// ---- The dark under it ------------------------------------------------------

/**
 * A sheet on the road with the share of the sky that is left there, traced from the car itself: black where rubber
 * stands, soft a hand's width beside the sills. It dims only the light of the sky; what the sun does is in the shadow map.
 */
function underneath(map: THREE.Texture, size: [number, number]): { material: THREE.MeshStandardMaterial; power: { value: number }; soft: { value: number } } {
  const power = { value: 1 }, soft = { value: 0 }, m = new THREE.MeshStandardMaterial({ roughness: 1, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tUnder: { value: map }, uPower: power, uSoft: soft })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPic;').replace('#include <project_vertex>', `#include <project_vertex>
      vPic = uv; { // A road is not as flat as this sheet: it counts as a hand's width nearer to the eye than it is.
        vec4 q = projectionMatrix * vec4(mvPosition.xyz * (1. - min(.09 / length(mvPosition.xyz), .5)), 1.); gl_Position.z = q.z / q.w * gl_Position.w; }`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPic; uniform sampler2D tUnder; uniform float uPower, uSoft;')
      .replace('#include <opaque_fragment>', `{ float open = mix(1., texture2D(tUnder, vPic, uSoft).r, uPower); // Foot of each tyre: a thin core that is nearly black, then a soft edge a hand wide. The map is too coarse for it.
        vec2 q = abs(vPic - .5) * 2. * vec2(SIZE_X, SIZE_Z), at = (vPic.y > .5 ? vec2(FRONT_X, .1325) : vec2(REAR_X, .1775)), e = abs(q - vec2(at.x, 1.375)) - vec2(at.y, .085); float d = length(max(e, 0.)) + min(max(e.x, e.y), 0.);
        open *= mix(1., mix(.12, 1., smoothstep(.0, .035, d)) * mix(.55, 1., smoothstep(.0, .25, d)), uPower * (1. - smoothstep(0., 4., uSoft)));
        vec3 sun = reflectedLight.directDiffuse, sky = reflectedLight.indirectDiffuse + 1e-5;
        // Right under a tyre there is no sun either, whatever the map of shadows says.
        gl_FragColor = vec4((sun * smoothstep(.0, .12, open) + sky * open) / (sun + sky), 1.); }`)
      .replace('#include <fog_fragment>', '').replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '')
  }
  m.defines = { SIZE_X: size[0].toFixed(4), SIZE_Z: size[1].toFixed(4), FRONT_X: '0.86', REAR_X: '0.83' }
  m.customProgramCacheKey = () => 'race-under'
  return { material: m, power, soft }
}

// ---- A car ------------------------------------------------------------------

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), N = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), S = new THREE.Quaternion(), HERE = new THREE.Vector3()
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
/** Metres that a tyre is pressed flat. */
const FLAT = 0.006

export class HeroCar implements Hero {
  readonly object = new THREE.Group(); readonly caster: THREE.Mesh
  readonly half = new THREE.Vector3(1.03, 0.56, 2.41); readonly middle = new THREE.Vector3(0, 0.565, 0.23)
  /** The one mesh that shows the car. */ readonly mesh: THREE.Mesh
  readonly skins: Outfit
  private readonly wear = wear(); private readonly rig; private readonly under; private readonly sheet: THREE.Mesh; private readonly badges: THREE.Mesh; private readonly lists = new Map<THREE.BufferGeometry, THREE.Material[]>()
  private job: PaintJob | null = null; private now = 0; private chosen: number | null = null; private readonly was = [0, 0, 0, 0]; private fresh = true; private readonly shadow; private readonly hub: THREE.Vector3[]
  /** Discs, front and rear: 0 cold, 1 glowing. */ readonly heat = [0, 0]
  /** Metres of air under the tyres. Set it when the car flies, the dark under it goes away. */ air = 0

  constructor(private readonly ctx: Ctx, private readonly data: HeroData, private readonly o: { livery: Livery; own: boolean; mirror: Mirror }) {
    const more = data.shadow.userData.more as More; this.rig = rig(more.radius, FLAT)
    this.skins = outfit({ wear: this.wear, rig: this.rig, tread: more.tread, fibres: more.fibres, veil: more.veil })
    this.mesh = new THREE.Mesh(data.levels[0]!); this.mesh.receiveShadow = true; this.mesh.castShadow = false; this.mesh.name = 'hero'; this.object.add(this.mesh)
    const badge = plateBadges(), n = badge.getAttribute('position').count, a = new Uint8Array(n * 4); for (let i = 0; i < n; i++) a[i * 4 + 3] = 235; badge.setAttribute('aRig', new THREE.BufferAttribute(a, 4))
    this.badges = new THREE.Mesh(badge, this.skins.paint); this.badges.receiveShadow = true; this.badges.visible = false; this.object.add(this.badges)
    // Never seen, only its shadow is.
    this.caster = new THREE.Mesh(data.shadow, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); this.caster.castShadow = true; this.caster.visible = false; this.object.add(this.caster)
    this.shadow = realLight(ctx).sky.shadow; this.shadow.movers.push(this.caster)
    this.under = underneath(more.under, more.underSize); this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(more.underSize[0] * 2, more.underSize[1] * 2).rotateX(-Math.PI / 2), this.under.material)
    // Row 0 of the picture is the tail, its left column the right side of the car.
    { const uv = this.sheet.geometry.getAttribute('uv'), p = this.sheet.geometry.getAttribute('position'); for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / more.underSize[0] / 2 + 0.5, p.getZ(i) / more.underSize[1] / 2 + 0.5) }
    this.sheet.receiveShadow = true; this.sheet.renderOrder = -1; this.object.add(this.sheet)
    for (const k of [this.mesh, this.badges, this.caster, this.sheet]) k.userData.noBounce = true
    this.hub = WHEELS.map((w) => new THREE.Vector3(...data.sockets[`wheel ${w}`]!))
    if (o.own && o.mirror instanceof LiveMirror) o.mirror.own.set(0.98, 0.52, 2.35)
    ctx.renderer.canvas.addEventListener('webglcontextrestored', this.again); this.skins.accent.name = 'accent'; this.follow(); this.paint(o.livery); this.update(0, STANDING)
  }

  private wearShape(g: THREE.BufferGeometry) {
    let l = this.lists.get(g); if (!l) { l = skinsOf(g).map((s) => this.skins[s]!); this.lists.set(g, l) }
    this.mesh.geometry = g; this.mesh.material = l
  }
  /** The own car is as fine as the picture is good. */
  private follow() { const n = this.chosen ?? (this.o.own ? 2 - clamp((this.ctx.renderer as unknown as RealRenderer).quality, 0, 2) : 0); if (n === this.now && this.lists.size) return; this.now = n; this.wearShape(n > 2 ? this.data.far : this.data.levels[Math.min(n, this.data.levels.length - 1)]!) }

  /** 0 the finest, 3 the one for far away. */
  level(n: 0 | 1 | 2 | 3) { this.chosen = this.o.own ? Math.min(n, 2) : n; this.follow(); this.sheet.visible = n < 3 }

  /** Phones paint with half the dots. The drawing is thrown away once the graphics card has it: a card that was reset asks for it again. */
  private worn: Livery | null = null
  private readonly again = () => { if (this.worn) this.paint(this.worn) }
  paint(o: Livery) { const old = this.job; this.worn = o; this.job = livery(o, (this.o.own ? 2048 : 1024) / (this.ctx.renderer.touch ? 2 : 1)); putOn(this.skins, this.job, this.badges); old?.dispose() }

  update(dt: number, s: HeroState) {
    this.follow()
    const j = this.rig.joints.value, sock = this.data.sockets; let turns = 0
    for (let i = 0; i < 4; i++) {
      const hub = this.hub[i]!, spin = s.spin[i]!, st = i < 2 ? s.steer : 0; P.set(hub.x, hub.y + s.travel[i]! - FLAT, hub.z)
      Q.setFromAxisAngle(Y, st); j[STILL + i]!.compose(P, Q, ONE); j[TURN + i]!.compose(P, Q.multiply(S.setFromAxisAngle(X, spin)), ONE)
      if (dt > 0 && !this.fresh) turns += Math.abs(spin - this.was[i]!) / dt / 6.28318 / 4; this.was[i] = spin
    }
    // Spokes run together from about 8 turns a second. A wheel that is put somewhere else has not turned.
    if (dt > 0) { if (this.fresh || turns > 80) turns = Math.abs(s.speed) / (6.28318 * this.rig.tyre.value.x); this.fresh = false; const r = this.rig.roll.value; r.set(smooth(5, 14, turns), smooth(9, 26, turns)); this.skins.blur!.visible = r.x > 0.002 }
    // Steering wheel and head.
    const at = sock.steering!, ax = sock['steering axis']!, he = sock.head!
    P.set(...at); Q.setFromAxisAngle(N.set(...ax), clamp(s.steer * 2.4, -0.62, 0.62)); j[1]!.compose(P, Q, ONE).multiply(M.makeTranslation(-at[0], -at[1], -at[2]))
    P.set(...he); Q.setFromAxisAngle(Y, clamp(s.steer * 0.9, -0.5, 0.5)); j[2]!.compose(P, Q, ONE).multiply(M.makeTranslation(-he[0], -he[1], -he[2]))

    // Lamps: lit all the time, and the tail bites when the brakes do.
    const tail = this.skins['lamp-tail'], head = this.skins['lamp-head'], braking = s.brake > 0.04, day = 0.35 + 0.65 * evening.day, k = dt > 0 ? 1 - Math.exp(-dt * 45) : 1
    tail.power += ((braking ? 1 : 0.46) - tail.power) * k; head.power = 0.62; this.rig.lamps.value.set(tail.power * day * 9, head.power * day * 9)
    // Discs take the heat of the brakes and give it to the wind.
    const v = Math.abs(s.speed); for (const i of [0, 1]) { this.heat[i] = clamp(this.heat[i]! + dt * (s.brake * Math.min(1, v / 55) * (i ? 0.24 : 0.36) - this.heat[i]! * (0.05 + v * 0.0022))) } this.rig.heat.value.set(this.heat[0]!, this.heat[1]!)
    this.wear.dirt.value = clamp(Math.max(s.dirt, (1 - s.body) * 0.35)); this.wear.wet.value = clamp(s.wet)

    // The sheet lies on the four places where the tyres stand.
    const t = s.travel, fr = (t[0]! + t[1]!) / 2, re = (t[2]! + t[3]!) / 2, le = (t[0]! + t[2]!) / 2, ri = (t[1]! + t[3]!) / 2, long = this.hub[0]!.z - this.hub[2]!.z, wide = this.hub[0]!.x + this.hub[2]!.x
    this.sheet.position.y = (fr + re) / 2 + 0.004; this.sheet.rotation.set(-Math.atan2(fr - re, long), 0, Math.atan2(le - ri, wide)); this.under.power.value = 1 / (1 + this.air * 5); this.under.soft.value = Math.min(4, this.air * 6)
  }

  /** at: place of the hit in the world. strength 0 to 1. */
  dent(at: THREE.Vector3, strength: number) {
    this.object.updateWorldMatrix(true, false); const p = this.object.worldToLocal(HERE.copy(at)), r = this.rig, k = clamp(strength), deep = 0.025 + 0.075 * k, wide = 0.15 + 0.2 * k
    p.set(clamp(p.x, -0.98, 0.98), clamp(p.y, 0.15, 1), clamp(p.z, -2.02, 2.5)); const way = new THREE.Vector3(-p.x * (Math.abs(p.z) > 1.7 ? 0.35 : 1), (0.5 - p.y) * 0.5, Math.abs(p.z) > 1.7 ? -Math.sign(p.z) : -p.z * 0.05).normalize()
    // A hit close to an old dent deepens it. With six dents the shallowest one makes room.
    let i = -1; for (let q = 0; q < r.dents.value; q++) { const a = r.dentAt.value[q]!; if (Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z) < a.w * 0.8) i = q }
    if (i >= 0) { const l = r.dentIn.value[i]!, now = l.length(); l.setLength(Math.min(0.12, Math.hypot(now, deep))); return }
    if (r.dents.value < DENTS) i = r.dents.value++; else { i = 0; for (let q = 1; q < DENTS; q++) if (r.dentIn.value[q]!.lengthSq() < r.dentIn.value[i]!.lengthSq()) i = q }
    r.dentAt.value[i]!.set(p.x, p.y, p.z, wide); r.dentIn.value[i]!.copy(way).multiplyScalar(deep)
  }
  mend() { this.rig.dents.value = 0 }

  dispose() {
    const i = this.shadow.movers.indexOf(this.caster); if (i >= 0) this.shadow.movers.splice(i, 1)
    this.ctx.renderer.canvas.removeEventListener('webglcontextrestored', this.again); this.object.removeFromParent(); this.job?.dispose(); for (const m of Object.values(this.skins)) m.dispose(); this.under.material.dispose(); this.sheet.geometry.dispose(); this.badges.geometry.dispose(); (this.caster.material as THREE.Material).dispose()
  }
}
/** A car that stands. */
export const STANDING: HeroState = { speed: 0, steer: 0, gas: 0, brake: 0, rpm: 0, travel: [0, 0, 0, 0], spin: [0, 0, 0, 0], lean: 0, dirt: 0, body: 1, wet: 0, flaps: [0, 0, 0] }

/** A vehicle to look at. Make the mirror first, add the object to the scene, call update() once a picture. */
export const hero = (ctx: Ctx, data: HeroData, o: { livery: Livery; own: boolean; mirror: Mirror }): Hero => new HeroCar(ctx, data, o)
