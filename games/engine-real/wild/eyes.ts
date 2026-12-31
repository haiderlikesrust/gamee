import * as THREE from 'three'
import type { Coat, RawBeast } from './coat'
import type { Pose, V3 } from './types'

// The eyes of an animal: a ball with a bulge, an iris that lies behind it, a pupil that stays level when the head
// tilts, the light sky and the dark edge of the wood on the wet front, the shade of the upper lid, and lashes.
//
//   const eyes = new Eyes(raw, coat, RED_EYE)     hangs itself onto the bones of the coat
//   eyes.pose(pose)                               every picture, after coat.pose

export interface EyeDials { iris: readonly [string, string]; pupil: readonly [wide: number, high: number]; radius: number; lashes: number; /** Lids of its own over the ball, in parts of the iris: how high the upper one stands over the middle, how low the lower one, how much higher the outer corner is. Without: the round opening of the body. */ lids?: readonly [upper: number, lower: number, slant: number] }
/** Metres. A stag looks out of an almost black brown eye with a wide level pupil. */
export const RED_EYE: EyeDials = { iris: ['#0b0604', '#1f120a'], pupil: [0.0098, 0.0056], radius: 0.0172, lashes: 34 }

const PIECE = /* glsl */ `
varying vec3 vBall, vSee; uniform vec3 uIris1, uIris2, uUp; uniform vec4 uPupil; uniform float uShut; uniform vec4 uLids;
float eyeLid = 1., eyeSkin = 0.; float eh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float en(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(eh(i), eh(i + vec2(1., 0.)), f.x), mix(eh(i + vec2(0., 1.)), eh(i + vec2(1.)), f.x), f.y); }
`
const COLOUR = /* glsl */ `
{
  // The view bends at the wet front and meets the iris behind it.
  vec3 n = normalize(vBall), d = refract(normalize(vSee), n, 1. / 1.336); float deep = uPupil.w, t = (deep - vBall.z) / min(d.z, -.15); vec2 p = vBall.xy + d.xy * max(t, 0.); float r = length(p) / uPupil.z;
  vec2 up = normalize(uUp.xy + 1e-5), q = vec2(p.x * up.y - p.y * up.x, dot(p, up)); float a = atan(p.y, p.x);
  // A long oval with blunt ends.
  float hole = pow(pow(abs(q.x) / uPupil.x, 2.6) + pow(abs(q.y) / uPupil.y, 2.2), .42), rays = en(vec2(a * 26., r * 3.)) * .6 + en(vec2(a * 61., r * 5.)) * .4;
  vec3 iris = mix(uIris2, uIris1, smoothstep(.45, .98, r)) * (.55 + .9 * rays); iris *= mix(.35, 1., smoothstep(1., 1.35, hole));
  vec3 c = mix(vec3(.0025, .003, .005), iris, smoothstep(.94, 1.08, hole)); c = mix(c, vec3(.010, .006, .004), smoothstep(.90, 1.02, r)); c = mix(c, vec3(.011, .0065, .005), smoothstep(1.02, 1.2, length(vBall.xy) / uPupil.z));
  // The upper lid and its lashes keep the sky away.
  eyeLid = mix(.08, 1., smoothstep(.80, .42, dot(vBall.xy, up) / uPupil.z)); diffuseColor.rgb = c * mix(.35, 1.15, eyeLid);
  // Lids of dark skin over the ball: the upper one hangs over the iris and throws its shade on it, the lower one meets it in two corners.
  if (uLids.x > 0.) { vec2 l = vBall.xy / uPupil.z; l.x *= uLids.w; float w = l.x / 1.12, arch = max(0., 1. - w * w), line = uLids.z * l.x, up2 = l.y - line - uLids.x * arch, low = -(l.y - line + uLids.y * arch); eyeSkin = max(smoothstep(-.02, .05, up2), smoothstep(-.02, .05, low));
    float fold = smoothstep(.0, .10, max(up2, low)) * (.7 + .6 * en(l * 9.)); diffuseColor.rgb = mix(diffuseColor.rgb * mix(1., .2, smoothstep(-.36, 0., up2)), vec3(.020, .015, .012) * (.35 + fold), eyeSkin); eyeLid *= (1. - eyeSkin) * mix(1., .08, smoothstep(-.30, -.04, up2)); }
}`
const MIRROR = /* glsl */ `
#include <lights_fragment_maps>
{ // The wood stands round him: sky only over the tops of the trees.
  vec3 w = (vec4(reflect(-geometryViewDir, geometryNormal), 0.) * viewMatrix).xyz; float az = atan(w.x, w.z), tops = .10 + .20 * en(vec2(az * 5., 3.)) + .10 * en(vec2(az * 17., 8.)) + .05 * en(vec2(az * 53., 1.));
  radiance *= mix(.06, .8, smoothstep(tops - .03, tops + .05, w.y)) * mix(.12, 1., eyeLid);
}`

const v = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion()
export class Eyes {
  readonly meshes: THREE.Mesh[] = []; private readonly balls: { mesh: THREE.Mesh; up: THREE.Vector3; bone: number }[] = []
  constructor(raw: RawBeast, coat: Coat, o: EyeDials = RED_EYE) {
    const R = raw.extra.eye.ball, front = once(raw, `ball ${o.radius}`, () => ball(R, o.radius)), find = (n: string) => raw.bones.findIndex((b) => b.name === n)
    const lash = new THREE.MeshStandardMaterial({ color: '#0b0705', roughness: 1, envMapIntensity: 0.2, side: THREE.DoubleSide })
    for (const s of [1, -1] as const) {
      const i = find(s > 0 ? 'eyeL' : 'eyeR'), at = raw.bones[i]!.at, out = v.set(raw.extra.eye.out[0] * s, raw.extra.eye.out[1], raw.extra.eye.out[2]).normalize().clone(), up = { value: new THREE.Vector3(0, 1, 0) }
      const m = new THREE.MeshStandardMaterial({ roughness: 0.035 }), k = { uIris1: { value: new THREE.Color(o.iris[0]) }, uIris2: { value: new THREE.Color(o.iris[1]) }, uUp: up, uLids: { value: new THREE.Vector4(...(o.lids ?? [0, 0, 0]), s) }, uPupil: { value: new THREE.Vector4(o.pupil[0], o.pupil[1], o.radius, R * Math.cos(Math.asin(o.radius / R)) - 0.0004) } }
      m.onBeforeCompile = (h) => {
        Object.assign(h.uniforms, k); h.vertexShader = 'varying vec3 vBall, vSee;\n' + h.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = position; vSee = position - (inverse(modelViewMatrix) * vec4(0., 0., 0., 1.)).xyz;')
        h.fragmentShader = h.fragmentShader.replace('#include <common>', () => `#include <common>\n${PIECE}`).replace('#include <color_fragment>', () => `#include <color_fragment>\n${COLOUR}`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .75, eyeSkin);').replace('#include <lights_fragment_maps>', () => MIRROR)
          .replace('#include <opaque_fragment>', 'outgoingLight -= reflectedLight.directSpecular * (1. - eyeLid);\n#include <opaque_fragment>')
      }
      m.customProgramCacheKey = () => 'beast EYE'
      const e = new THREE.Mesh(front, m), g = new THREE.Group(), x = new THREE.Vector3(0, 1, 0).cross(out).normalize(), y = out.clone().cross(x); e.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, out)); e.position.set(...at); e.receiveShadow = true; g.add(e); coat.object.add(coat.hold(s > 0 ? 'eyeL' : 'eyeR', g)); this.meshes.push(e); this.balls.push({ mesh: e, up: up.value, bone: i })
      if (o.lashes) { const l = new THREE.Mesh(once(raw, `lashes ${s} ${o.lashes}`, () => lashes(raw, at, out, s, o.lashes)), lash), h = new THREE.Group(); h.add(l); coat.object.add(coat.hold(s > 0 ? 'lidL' : 'lidR', h)); this.meshes.push(l) }
    }
  }
  /** Keeps the pupils level: nods and tilts of the head are turned back in the eye, up to 50 degrees. */
  pose(p: Pose) { for (const b of this.balls) { const a = b.bone * 7; q.set(p.bones[a]!, p.bones[a + 1]!, p.bones[a + 2]!, p.bones[a + 3]!).multiply(q2.copy(b.mesh.quaternion)).invert(); v.set(0, 1, 0).applyQuaternion(q); const r = Math.max(-0.87, Math.min(0.87, Math.atan2(v.x, v.y))); b.up.set(Math.sin(r), Math.cos(r), 0) } }
  dispose() { for (const m of this.meshes) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } }
}
/** Every animal of a kind has the same: built once, so that one coming into the picture does not hold it up. */
const SHAPES = new WeakMap<RawBeast, Map<string, THREE.BufferGeometry>>()
function once(raw: RawBeast, name: string, build: () => THREE.BufferGeometry) { let m = SHAPES.get(raw); if (!m) SHAPES.set(raw, (m = new Map())); let g = m.get(name); if (!g) m.set(name, (g = build())); return g }
/** Only the front half, z looks out. The bulge over the iris stands 2.4 mm out. */
function ball(R: number, iris: number) {
  const p: number[] = [], t: number[] = [], A = 22, B = 36, edge = Math.asin(iris / R) * 1.12
  for (let i = 0; i <= A; i++) { const a = (i / A) ** 0.9 * 1.75, c = Math.max(0, 1 - (a / edge) ** 2), r = R + 0.0024 * c * c * (3 - 2 * c); for (let j = 0; j < B; j++) { const b = j / B * Math.PI * 2; p.push(Math.sin(a) * Math.cos(b) * r, Math.sin(a) * Math.sin(b) * r, Math.cos(a) * r) } }
  for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) { const a = i * B + j, b = i * B + (j + 1) % B; if (i) t.push(a, a + B, b); t.push(b, a + B, b + B) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(t); g.computeVertexNormals(); return g
}
/** Lashes of the upper lid: thin bent spikes, rooted on the edge of the lid that the body has there. */
function lashes(raw: RawBeast, at: V3, out: THREE.Vector3, s: 1 | -1, n: number) {
  const x = new THREE.Vector3(0, 1, 0).cross(out).normalize(), y = out.clone().cross(x), edge = new Map<number, THREE.Vector3>(), a = new THREE.Vector3(), p: number[] = [], t: number[] = []
  for (let i = 0; i < raw.look.length; i++) if (raw.look[i] === 3) { a.fromArray(raw.p, i * 3).sub(v.set(...at)); const r = a.length(); if (r < 0.0205 || r > 0.0245) continue; const k = Math.round(Math.atan2(a.dot(y), a.dot(x)) / 0.2), h = Math.hypot(a.dot(x), a.dot(y)), o = edge.get(k); if (!o || h < Math.hypot(o.dot(x), o.dot(y))) edge.set(k, a.clone()) }
  const row = [...edge].filter(([k]) => k * 0.2 > 0.25 && k * 0.2 < 2.9).sort((c, d) => c[0] - d[0]).map((c) => c[1]); if (row.length < 3) return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3))
  const line = new THREE.CatmullRomCurve3(row); let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < n; i++) {
    const u = 0.04 + 0.92 * (i + rnd() * 0.7) / n, r = line.getPointAt(Math.min(0.98, u)), long = (0.005 + 0.005 * Math.sin(Math.PI * u)) * (0.75 + 0.4 * rnd()), d = r.clone().normalize().multiplyScalar(0.75).addScaledVector(out, 0.65).addScaledVector(x, (r.dot(x) / 0.02) * 0.45 + (rnd() - 0.5) * 0.35).addScaledVector(y, -0.15).normalize(), side = line.getTangentAt(Math.min(0.98, u)).multiplyScalar(0.00028), o = p.length / 3
    for (let k = 0; k < 4; k++) { const f = k / 3, c = r.clone().addScaledVector(d, long * f).addScaledVector(y, long * 0.45 * f * f).add(v.set(...at)), w = 1 - f; for (const e of k < 3 ? [-1, 1] : [0]) p.push(c.x + side.x * e * w, c.y + side.y * e * w, c.z + side.z * e * w) }
    t.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4, o + 3, o + 5, o + 4, o + 4, o + 5, o + 6)
  }
  void s; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(t); g.computeVertexNormals(); return g
}
