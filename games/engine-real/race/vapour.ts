import * as THREE from 'three'
import { AIR_LIGHT, airMesh, type PlaneTrail, TRAIL_GLSL } from './planetrail'

// Water that shows in the air for a moment. Where the pressure falls in a hard bend the damp of the sea turns to mist: in the
// core of the eddy behind each wing tip, as a hair-thin thread that curls, frays and is gone after half a second, and when the
// pilot pulls suddenly, as a breath over the root of the wing that flickers for a few pictures. It is seldom there and always
// thin: outline and paint of the wing stay to be seen under it.

/** Seconds a thread lasts. */ export const VAPOUR_LIFE = 0.62
/** Mist is white: it takes the light of the sky and the sun nearly without their colour. Before the low sun it burns. */
const LIT = /* glsl */ `
vec3 pale(vec3 c, float k){ return mix(c, vec3(dot(c, vec3(.25, .65, .10))), k); }
vec3 mist(vec3 ray, float thick, float sun){ float c = .5 + .5 * dot(ray, uSunV); return pale(uSky, .5) * vec3(1.06, 1.08, 1.10) + pale(uSun, .45) * .3183 * sun * (.55 + pow(c, 5.) * 1.2 + pow(c, 40.) * 2.5 * (1. - thick)); }`

const THREAD_VERT = /* glsl */ `${TRAIL_GLSL}${AIR_LIGHT}
in vec3 position; uniform float uTan; out vec4 vA; out vec3 vP; out float vThin; flat out float vSide; out vec4 vHaze;
void main(){
  // Each tip has two strands that wind around each other.
  float u = position.y, id = float(gl_InstanceID), side = mod(id, 2.), strand = floor(id * .5), s = ${VAPOUR_LIFE.toFixed(2)} * u * sqrt(u); vSide = id; gl_Position = vec4(3., 3., 0., 1.); vA = vHaze = vec4(0.); vP = vec3(0.); vThin = 0.;
  ivec2 row; float f, ok; when(s, row, f, ok); if (ok < .5) return; int col = side < .5 ? 2 : 3; vec4 c = told(col, row, f), U = told(4, row, f); vec3 way = told(1, row, f).xyz; float V = max(length(way), 1.); way /= V;
  vec3 up = U.xyz, left = normalize(cross(up, way)); float born = mod(uT - s, 256.), at = V * s, curl = smoothstep(2., 26., at);
  // The eddies of both tips sink together. The thread is wound from the first metre and begins to wander after five.
  float a = born * 71. + strand * 3.1416 + side * 1.7 + 5. * s, w = born * V; vec3 p = c.xyz - up * min(U.w, 10.) * .22 * s + uWind * s;
  p += (left * cos(a) + up * sin(a)) * (.012 + .20 * curl * curl * (.6 + .4 * sin(w * .11 + side))) + curl * s * (left * (sin(w * .21 + side * 2.) + .7 * 1.1 * sin(w * .083 + 1.)) + up * (sin(w * .17 + 4.) + .7 * sin(w * .061 + side))) * .95;
  vec3 v = p - uEye, x = cross(way, v); float l = length(x), d = length(v); x = l > 1e-3 ? x / l : vec3(0., 1., 0.); float wide = .022 + .10 * smoothstep(0., 9., at) + .30 * curl, least = d * uTan * .9; vThin = min(1., wide / least); wide = max(wide, least); p += x * position.x * wide;
  vA = vec4(position.x, s / ${VAPOUR_LIFE.toFixed(2)}, c.w, w); vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); vHaze = hazeTo(p - uEye);
}`
const THREAD_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D; in vec4 vA; in vec3 vP; in float vThin; flat in float vSide; in vec4 vHaze; out vec4 o; uniform vec3 uEye, uSun, uSky, uSunV; uniform sampler3D tNoise;${LIT}
void main(){
  float x = vA.x, k = vA.y, st = vA.z, l = vA.w; if (st < .004) discard;
  // Long holes and thick places, that belong to the air and stay behind with it; finer ones where it frays.
  vec4 a = texture(tNoise, vec3(l * .0078, vSide * .37, k * .15)), b = texture(tNoise, vec3(l * .047, x * .7 - l * .021, vSide * .61 + k * .4)), c = texture(tNoise, vec3(l * .21, x * 1.6 + l * .05, vSide * .23 + k));
  float much = smoothstep(.36, .74, a.r * .65 + a.g * .35 + (st - .5) * .30), hair = mix(1., smoothstep(.25, .75, b.g * .6 + c.b * .4) * 1.35, smoothstep(.02, .30, k)), torn = smoothstep(k * .95 - .25, k * .95 + .15, b.r * .7 + c.g * .3);
  float body = exp(-x * x / mix(.16, .30, k)) * smoothstep(1., .6, abs(x)), al = body * much * hair * torn * smoothstep(0., .02, k) * pow(1. - k, 1.5) * min(st, 1.) * vThin * .34; if (al < .003) discard;
  vec3 ray = normalize(vP - uEye), m = mist(ray, al, 1.); m = mix(m, vHaze.rgb, vHaze.a); al *= smoothstep(.6, 4., distance(vP, uEye)); o = vec4(m * al, al);
}`

/** Upper side of the wing: height at some places out from the middle (rows) and along the chord (columns), measured on plane.bin. */
const OUT = [0.45, 0.6, 0.8, 1.0, 1.3, 1.6, 2.0], CHORD = [0.05, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1.0, 1.3], TOP = [[0.123, 0.148, 0.159, 0.141, 0.106, 0.060, 0.010, -0.025, -0.10], [0.073, 0.095, 0.103, 0.091, 0.067, 0.033, -0.008, -0.040, -0.11], [0.050, 0.070, 0.076, 0.065, 0.043, 0.011, -0.027, -0.058, -0.12], [0.039, 0.059, 0.063, 0.051, 0.028, -0.003, -0.041, -0.071, -0.13], [0.031, 0.050, 0.053, 0.041, 0.018, -0.012, -0.048, -0.075, -0.13], [0.025, 0.043, 0.045, 0.034, 0.013, -0.014, -0.047, -0.07, -0.12], [0.018, 0.033, 0.035, 0.025, 0.007, -0.017, -0.045, -0.065, -0.11]]
const SHELLS = 5
/** A few skins over the root of the wing, each hardly there. Together they never cover more than a quarter. */
const VEIL_VERT = /* glsl */ `precision highp float; in vec3 position; in vec2 aAt; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec4 uVeil; uniform float uShells; out vec3 vAt; out vec3 vP; out vec2 vK; out float vH;
void main(){ float h = (float(gl_InstanceID) + .5) / uShells, s = aAt.x; vH = h; vK = aAt; vec3 p = position; p.y += .012 + h * (.035 + .075 * smoothstep(.1, .8, aAt.y)) + uVeil.z * max(s - .45, 0.) * max(s - .45, 0.) * .085; vAt = p; vec4 w = modelMatrix * vec4(p, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const VEIL_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D; in vec3 vAt; in vec3 vP; in vec2 vK; in float vH; out vec4 o; uniform vec3 uEye, uSunIn, uSun, uSky, uSunV; uniform vec4 uVeil; uniform float uShells; uniform sampler3D tNoise;${LIT}
void main(){
  float s = vK.x, t = vK.y, on = smoothstep(.10, .38, t) * smoothstep(1.28, .85, t) * smoothstep(.45, .62, s) * smoothstep(1.95, 1.15, s);
  // Soft across the span, so that no comb of stripes appears; along the flow an open shutter draws it out.
  vec4 a = texture(tNoise, vec3(vAt.x * .16 + uVeil.w * 7.3, vAt.z * .13 + uVeil.y, vH * .25 + uVeil.w)), b = texture(tNoise, vec3(vAt.x * .34 + 3.1, vAt.z * .28 + uVeil.y * 1.7, vH * .5 + uVeil.w * 3.)); float f = a.r * .7 + b.g * .3, al = on * smoothstep(.62 - .40 * uVeil.x, 1.05 - .44 * uVeil.x, f + .12 * (1. - vH)) * sqrt(uVeil.x) * (1. - .55 * vH);
  al = min(al, 1.) * .27 / uShells * 1.15; if (al < .002) discard; vec3 c = mist(normalize(vP - uEye), al, .35 + .65 * clamp(uSunIn.y * 2. + .5, 0., 1.)); o = vec4(c * al, al);
}`

const M = new THREE.Matrix4()
export class Vapour {
  readonly object = new THREE.Group(); private readonly threads: { mesh: THREE.Mesh; last: number }[] = []; private readonly veils: { mesh: THREE.Mesh; u: Record<string, THREE.IUniform> }[] = []; private readonly tan = { value: 0.001 }
  constructor(private readonly trail: PlaneTrail, private readonly quality: number) {
    const n = quality === 2 ? 150 : quality === 1 ? 80 : 40, p: number[] = [], ix: number[] = []; for (let j = 0; j <= n; j++) { p.push(-1, j / n, 0, 1, j / n, 0); if (j < n) { const a = j * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) } }
    for (let i = 0; i < trail.planes; i++) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.instanceCount = quality > 0 ? 4 : 2; const mesh = airMesh(g, THREAD_VERT, THREAD_FRAG, { ...trail.uniforms, uPlane: { value: i }, uTan: this.tan }, 12); this.object.add(mesh); this.threads.push({ mesh, last: -1e9 }) }
    if (quality === 0) return
    const q: number[] = [], at: number[] = [], iv: number[] = [], C = CHORD.length, shells = quality === 2 ? SHELLS : 3
    for (const side of [1, -1]) { const o = q.length / 3; OUT.forEach((s, r) => CHORD.forEach((t, c) => { const le = 0.5305 - 0.13617 * s, te = -1.6355 + 0.29043 * s; q.push(side * s, TOP[r]![c]!, le - t * (le - te)); at.push(s, t); if (r && c) { const k = o + r * C + c; iv.push(k, k - 1, k - C, k - 1, k - C - 1, k - C) } })) }
    for (let i = 0; i < trail.planes; i++) {
      const u = { ...trail.uniforms, uSunIn: { value: new THREE.Vector3() }, uVeil: { value: new THREE.Vector4() }, uShells: { value: shells } }, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(q, 3)); g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 2)); g.setIndex(iv); g.instanceCount = shells
      const mesh = airMesh(g, VEIL_VERT, VEIL_FRAG, u, 11); this.object.add(mesh); this.veils.push({ mesh, u })
    }
  }
  /** Each step: how much there is at the tips now. */
  follow(i: number, clock: number, tips: number) { if (tips > 0.004) this.threads[i]!.last = clock }
  lift(i: number) { this.threads[i]!.last = -1e9 }
  /** For each plane once a picture. body: the object of the plane; veil 0 to 1; flex: metres its tips stand up; breath: another number for every breath. */
  place(i: number, t: number, body: THREE.Object3D, veil: number, flex: number, eye: THREE.Vector3, breath = 0) {
    this.threads[i]!.mesh.visible = body.visible && t - this.threads[i]!.last < VAPOUR_LIFE; const v = this.veils[i]; if (!v) return; const far = body.position.distanceTo(eye); v.mesh.visible = body.visible && veil > 0.02 && far < (this.quality === 2 ? 220 : 90); if (!v.mesh.visible) return
    v.mesh.matrix.copy(body.matrixWorld); v.mesh.matrixWorldNeedsUpdate = true; M.copy(body.matrixWorld).invert(); (v.u.uSunIn!.value as THREE.Vector3).copy(this.trail.uniforms.uSunV!.value as THREE.Vector3).transformDirection(M); (v.u.uVeil!.value as THREE.Vector4).set(veil, (t * 2.3) % 32, flex, (breath * 0.618) % 1)
  }
  update(camera: THREE.PerspectiveCamera, high: number) { this.tan.value = Math.tan((camera.fov * Math.PI) / 360) / Math.max(1, high) }
  dispose() { this.object.removeFromParent(); for (const x of [...this.threads, ...this.veils]) { x.mesh.geometry.dispose(); (x.mesh.material as THREE.Material).dispose() } }
}
