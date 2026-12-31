import * as THREE from 'three'
import { Coat, type CoatMaps } from './coat'
import { COUNT, newPose, type Bone } from './bones'
import type { Walker } from './gait'
import type { Act, BeastFile, CoatDials, Stand } from './types'
import { DICE, TICK } from '../steady'

// Many animals at once, for everything that is small on the screen: one table of poses on the graphics card, one
// drawing for all skins and one for all antlers. The poses come from the same movement that carries the near ones.
//
//   const flock = new Flock(file, maps, RED_COAT, walker, horn); scene.add(flock.object)
//   flock.begin(); flock.add(x, y, z, yaw, 1, act, speed, phase, since, 1); flock.end()        every picture

/** Two poses of the table, told as dual quaternions, and a little of each. */
const BEND = /* glsl */ `
attribute vec4 aBone, aWeight, iPose; uniform highp sampler2D tPoses; flat varying float vThere;
vec4 rowAt(int k){ return mix(texelFetch(tPoses, ivec2(k, int(iPose.x)), 0), texelFetch(tPoses, ivec2(k, int(iPose.y)), 0), iPose.z); }
mat2x4 beastBend(){
  vThere = iPose.w; ivec4 b = ivec4(aBone + .5) * 2; vec4 o = rowAt(b.x), r = o * aWeight.x, d = rowAt(b.x + 1) * aWeight.x;
  if (aWeight.y > 0.) { vec4 a = rowAt(b.y); float w = dot(o, a) < 0. ? -aWeight.y : aWeight.y; r += a * w; d += rowAt(b.y + 1) * w; }
  if (aWeight.z > 0.) { vec4 a = rowAt(b.z); float w = dot(o, a) < 0. ? -aWeight.z : aWeight.z; r += a * w; d += rowAt(b.z + 1) * w; }
  if (aWeight.w > 0.) { vec4 a = rowAt(b.w); float w = dot(o, a) < 0. ? -aWeight.w : aWeight.w; r += a * w; d += rowAt(b.w + 1) * w; }
  float l = 1. / length(r); return mat2x4(r * l, d * l);
}
vec3 beastTurn(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 beastAt(mat2x4 m, vec3 p){ vec4 q = m[0], d = m[1]; return beastTurn(q, p) + 2. * (q.w * d.xyz - d.w * q.xyz + cross(q.xyz, d.xyz)); }
`
const THERE = DICE + 'flat varying float vThere;\n', GONE = 'if (vThere < .999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy + ' + TICK + ', vec2(.06711056, .00583715)))) >= vThere) discard;\n'
/** What is in the table: act, metres a second. Speeds in between take the nearest one, the phase goes on by itself. */
const CLIPS: readonly (readonly [Act, number])[] = [['walk', 0.8], ['walk', 1.2], ['walk', 1.6], ['trot', 2.6], ['trot', 3.4], ['trot', 4.4], ['run', 6.5], ['run', 9], ['run', 12], ['hurt', 3], ['graze', 0], ['alert', 0], ['still', 0], ['drink', 0], ['lie', 0], ['fall', 0]]
const RATE = 12, GAIT = 24, SECONDS: Partial<Record<Act, number>> = { graze: 8, alert: 5, still: 8, drink: 6, lie: 6, fall: 5 }
interface Clip { act: Act; speed: number; row: number; rows: number; /** Metres of a stride, 0: told by time. */ stride: number }
const q = new THREE.Quaternion(), t = new THREE.Quaternion(), v = new THREE.Vector3(), m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3()

export interface Table { map: THREE.DataTexture; clips: readonly Clip[] }
/** Works out all poses. About 900 rows of 88 dots. */
export function table(walker: Walker, rest: readonly Bone[]): Table {
  const clips: Clip[] = []; let rows = 0
  for (const [act, speed] of CLIPS) { const n = speed ? GAIT : Math.round(SECONDS[act]! * RATE); clips.push({ act, speed, row: rows, rows: n, stride: 0 }); rows += n }
  const W = COUNT * 2, a = new Float32Array(W * rows * 4), p = newPose(), at: Stand = { x: 0, z: 0, yaw: 0, speed: 0, way: 0, act: 'still', since: 0, fear: 0, look: NaN }
  for (const c of clips) {
    at.act = c.act; at.speed = c.speed; at.way = 0; at.since = 0; at.fear = c.act === 'run' ? 1 : 0; c.stride = c.speed ? walker.strideAt(at) : 0
    for (let k = 0; k < c.rows; k++) {
      at.way = (k / c.rows) * c.stride; at.since = k / RATE; walker.sample(at, p); const b = p.bones
      for (let i = 0; i < COUNT; i++) {
        const o = i * 7, r = rest[i]!.at, e = ((c.row + k) * W + i * 2) * 4, f = b[o + 3]! < 0 ? -1 : 1; q.set(b[o]! * f, b[o + 1]! * f, b[o + 2]! * f, b[o + 3]! * f); v.set(-r[0], -r[1], -r[2]).applyQuaternion(q)
        t.set((v.x + b[o + 4]!) / 2, (v.y + b[o + 5]!) / 2, (v.z + b[o + 6]!) / 2, 0).multiply(q); a[e] = q.x; a[e + 1] = q.y; a[e + 2] = q.z; a[e + 3] = q.w; a[e + 4] = t.x; a[e + 5] = t.y; a[e + 6] = t.z; a[e + 7] = t.w
      }
    }
  }
  const map = new THREE.DataTexture(a, W, rows, THREE.RGBAFormat, THREE.FloatType); map.needsUpdate = true; return { map, clips }
}

export class Flock {
  readonly object = new THREE.Group(); private readonly skin: THREE.InstancedMesh; private readonly horn: THREE.InstancedMesh | null = null; private readonly pose: THREE.InstancedBufferAttribute; private n = 0; private h = 0; private readonly hornPose: THREE.InstancedBufferAttribute; private readonly coat: Coat; private readonly trash: { dispose(): void }[] = []
  /** level: 2 for 30 to 90 dots on the screen, 3 below. */
  constructor(file: Omit<BeastFile, 'coat'>, maps: CoatMaps, dials: CoatDials, readonly table: Table, horn: { shape: THREE.BufferGeometry; material: THREE.Material; bone: number } | null, level: 2 | 3 = 2, readonly max = 40) {
    this.pose = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute; this.hornPose = this.pose.clone().setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute
    const poses = { tPoses: { value: table.map } }, clone = (g: THREE.BufferGeometry) => { const k = new THREE.BufferGeometry(); for (const n in g.attributes) k.setAttribute(n, g.attributes[n]!); k.setIndex(g.index); k.boundingSphere = g.boundingSphere; this.trash.push(k); return k }
    const g = clone(file.levels[level]!).setAttribute('iPose', this.pose), c = (this.coat = new Coat(file, maps, dials, { step: 0, bend: { glsl: BEND, key: 'FLOCK', uniforms: poses, skin: g } })); c.layers = 0
    const mat = c.skin.material as THREE.Material, first = mat.onBeforeCompile; mat.onBeforeCompile = (h, r) => { first.call(mat, h, r); h.fragmentShader = THERE + h.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${GONE}`) }
    this.skin = new THREE.InstancedMesh(g, mat, max); this.skin.customDepthMaterial = c.depth(); this.trash.push(mat, this.skin.customDepthMaterial)
    if (horn) {
      const k = clone(horn.shape), n = k.attributes.position!.count, bone = new Float32Array(n * 4), weight = new Float32Array(n * 4); for (let i = 0; i < n; i++) { bone[i * 4] = horn.bone; weight[i * 4] = 1 } k.setAttribute('aBone', new THREE.BufferAttribute(bone, 4)); k.setAttribute('aWeight', new THREE.BufferAttribute(weight, 4)); k.setAttribute('iPose', this.hornPose)
      const x = horn.material, was = x.onBeforeCompile, key = x.customProgramCacheKey(); x.onBeforeCompile = (h, r) => { was.call(x, h, r); Object.assign(h.uniforms, poses); h.vertexShader = BEND + h.vertexShader.replace('#include <beginnormal_vertex>', 'mat2x4 bend = beastBend(); vec3 objectNormal = beastTurn(bend[0], normal);').replace('#include <begin_vertex>', 'vec3 transformed = beastAt(bend, position);'); h.fragmentShader = THERE + h.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${GONE}`) }; x.customProgramCacheKey = () => `${key} FLOCK`
      this.horn = new THREE.InstancedMesh(k, x, max); this.horn.customDepthMaterial = this.skin.customDepthMaterial; this.trash.push(x)
    }
    for (const x of [this.skin, this.horn]) if (x) { x.castShadow = x.receiveShadow = true; x.frustumCulled = false; x.count = 0; x.visible = false; x.instanceMatrix.setUsage(THREE.DynamicDrawUsage); x.userData.noBounce = true; this.object.add(x) }
    this.object.name = 'flock'
  }
  /** Metres of one stride of who goes like this, to count the phase with. 0: stands. */
  stride(act: Act, speed: number) { return this.clip(act, speed).stride }
  private clip(act: Act, speed: number) { let best = this.table.clips[0]!, far = Infinity; const moving = speed > 0.3 && act !== 'fall' && act !== 'lie', what = moving ? null : act === 'walk' || act === 'trot' || act === 'run' || act === 'hurt' ? 'still' : act === 'warn' || act === 'charge' ? 'alert' : act; for (const c of this.table.clips) { if (what ? c.act !== what : !c.speed || (c.act === 'hurt') !== (act === 'hurt')) continue; const d = Math.abs(c.speed - speed); if (d < far) { far = d; best = c } } return best }
  begin() { this.n = this.h = 0 }
  add(x: number, y: number, z: number, yaw: number, size: number, act: Act, speed: number, phase: number, since: number, there: number, male: boolean) {
    if (this.n >= this.max) return; const c = this.clip(act, speed); let u: number
    if (c.stride) u = (((phase % 1) + 1) % 1) * c.rows; else if (act === 'lie' || act === 'fall') u = Math.min(since * RATE, c.rows - 1.001); else { const w = Math.floor((since * RATE) / (c.rows - 1)), r = since * RATE - w * (c.rows - 1); u = w % 2 ? c.rows - 1 - r : r } // there and back again: no seam
    const i = Math.floor(u), a = c.row + (i % c.rows), b = c.row + (c.stride ? (i + 1) % c.rows : Math.min(c.rows - 1, i + 1)); m.compose(v.set(x, y, z), q.setFromAxisAngle(up, yaw), s.setScalar(size))
    this.skin.setMatrixAt(this.n, m); this.pose.setXYZW(this.n++, a, b, u - i, there); if (male && this.horn) { this.horn.setMatrixAt(this.h, m); this.hornPose.setXYZW(this.h++, a, b, u - i, there) }
  }
  end() { for (const [x, p, n] of [[this.skin, this.pose, this.n], [this.horn, this.hornPose, this.h]] as const) if (x) { x.count = n; x.visible = n > 0; if (n) x.instanceMatrix.needsUpdate = p.needsUpdate = true } }
  dispose() { this.object.removeFromParent(); this.skin.dispose(); this.horn?.dispose(); this.coat.dispose(); for (const x of this.trash) x.dispose() }
}
