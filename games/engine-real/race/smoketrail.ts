import * as THREE from 'three'
import { AIR_LIGHT, airMesh, type PlaneTrail, PUFF_GLSL, puffClouds, quads, TRAIL_GLSL } from './planetrail'

// Race smoke. Oil on the hot exhaust runs along the belly as a clear hot gas and turns white only in the cold air behind the
// tail: a thread as thick as an arm. Eddies of all sizes pull it apart, it grows wide, light shines through it, and after some
// eight seconds it is gone. Each cloud on the way is a small volume (see planetrail.ts) that knows from which side the sun
// comes, how much smoke stands between it and the sun, and in which wind it hangs. Smoke never lies on the plane that made it.

/** Seconds until the last of it is gone. */ export const SMOKE_LIFE = 9
/** Clouds in a second, from the weakest quality to the strongest. */ const RATE = [72, 130, 240] as const

const VERT = /* glsl */ `${TRAIL_GLSL}${AIR_LIGHT}
in vec3 position; uniform vec3 uSpan, uEyeB; uniform mat4 uBody; uniform float uRate, uNow, uFrac, uTan;
out vec2 vQ; flat out vec4 vKind; flat out vec3 vS; flat out vec3 vU; flat out vec4 vLit; flat out vec4 vHaze;
void main(){
  // From the far end to the nearest place, first from behind, then from before.
  float id = float(gl_InstanceID), k = id < uSpan.z ? uSpan.y - id : uSpan.x + id - uSpan.z, n = mod(uNow - k, 7919.), s = (k + uFrac) / uRate; gl_Position = vec4(3., 3., 0., 1.); vQ = position.xy * .5 + .5; vKind = vLit = vHaze = vec4(0.); vS = vU = vec3(0.);
  float nn = n + uPlane * 131.; vec4 r = h41(nn + .5), q = h41(nn * 1.37 + 9.); float life = ${SMOKE_LIFE.toFixed(1)} * mix(.55, 1., r.x), age = s / life; if (s < 0. || age > 1.) return;
  ivec2 row; float f, ok; when(s, row, f, ok); if (ok < .5) return; vec4 B = told(1, row, f); if (B.w < .02) return; vec4 A = told(0, row, f), U = told(4, row, f), L = told(5, row, f);
  float V = length(B.xyz); vec3 way = B.xyz / max(V, 1.); float at = V * s, sec = n / uRate;
  // Half as wide as the whole trail is. It opens at once, and never evenly: some places swell, others stay thin.
  float swell = sin(sec * 9.1 + 1.7 * sin(sec * 5.3)) * .5 + sin(sec * 3.7 + 2.1 * sin(sec * 1.9)) * .5, R = (.05 + 1.05 * pow(s, .72) + .16 * s) * (1. + .32 * swell * smoothstep(.05, .5, s)), wound = n * 2.39996 + sec * 21., off = R * .85 * sqrt(q.x) * smoothstep(.02, .2, s); vec3 o = (cos(wound) * L.xyz + sin(wound) * U.xyz) * off;
  vec3 p = A.xyz + B.xyz * .035 * (1. - exp(-s / .12)) + o + uWind * s; float g = pow(s, .85), w = s * .35;
  // Eddies, small ones soon and big ones later. They push mostly across the trail: along it they would sweep it into beads. The wings press the air down, or outward in a bend.
  vec3 e = p * .83 + vec3(0., 0., w), stir = .20 * g * vec3(sin(e.y + 1.3 * sin(e.z)), sin(e.z + 1.1 * sin(e.x)), sin(e.x + 1.2 * sin(e.y))); e = p * .27 + 3. + w * .4; stir += .52 * g * vec3(sin(e.z + 1.4 * sin(e.y)), .75 * sin(e.x + 1.2 * sin(e.z)), sin(e.y + 1.3 * sin(e.x))); e = p * .092 + 7.; stir += .55 * s * vec3(sin(e.y + e.z), .6 * sin(e.z + 1.3 * sin(e.x)), sin(e.x - e.y)); p += stir - way * dot(stir, way) * .85 - U.xyz * U.w * .34 * (1. - exp(-s * .5));
  // Few big clouds make the body, many small ones the torn rim.
  float size = R * mix(.38, 1.35, q.z * q.z) + .035, cam = distance(p, uEye), least = cam * uTan * 1.2, true1 = size;
  // While it is young it is a streak, longer than wide. Seen from behind the streak is short.
  float space = V / uRate, longer = max(1., space * 2.6 / size * exp(-s * .9)); vec4 v = viewMatrix * vec4(p, 1.); float z = -v.z; if (z < .15) return; vec3 a = (viewMatrix * vec4(way, 0.)).xyz; a.xy += v.xy * a.z / z; float flat1 = min(length(a.xy), 1.), turn = (r.y * 6.2832 + (r.z - .5) * s * .7) * (1. - smoothstep(1., 1.7, longer)); vec2 e1 = flat1 > 1e-3 ? normalize(a.xy) : vec2(1., 0.); e1 = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * e1; vec2 e2 = vec2(-e1.y, e1.x);
  size = max(size, least); float len = max(size, min(size * mix(1., longer, flat1), min(size * max(2.6, 420. / uRate), z * .22))); v.xy += e1 * position.x * len + e2 * position.y * size; gl_Position = projectionMatrix * v;
  // The smoke of a second is always the same, so it hides less the wider it is; and what a look meets is shared among the clouds that lie over each other there. Along the trail the look meets far more of them.
  float thick = B.w * mix(.80, 1.25, .5 + .5 * sin(sec * 5.7 + 2. * sin(sec * 2.3))) * 1.15 / (1. + pow(R / 1.05, 1.35)), lie = max(1., 1.1 * max(true1, true1 * longer) / space * true1 / (R * .85 + true1)), one = 1. - exp(-thick / lie * 2.1);
  // Clear until the cold air behind the tail has it. Nothing lies on the plane, and little of it before the plane.
  vec3 b = (uBody * vec4(p, 1.)).xyz, box = smoothstep(vec3(0.), vec3(1.1), abs(b - vec3(0., .3, -.4)) - vec3(4., 1.2, 3.3)); float clear = max(box.x, max(box.y, box.z)); { vec3 c = vec3(0., .25, -.6), ra = vec3(4.4, 1.3, 4.), E = (uEyeB - c) / ra, D = (b - uEyeB) / ra; float t = -dot(E, D) / max(dot(D, D), 1e-4); if (t > 1.) clear *= mix(.22, 1., smoothstep(.75, 1.5, length(E + D * t))); }
  float close = smoothstep(.5, 3.2, z / true1) * mix(smoothstep(1.5, 13., cam), smoothstep(.5, 3., cam), smoothstep(.10, .42, flat1)), cover = min(one, .8) * min(1., true1 / least * 1.2) * close * clear * smoothstep(.7, 3.2, at), eaten = smoothstep(.02, 1., age);
  vKind = vec4(floor(q.w * 15.99), eaten, cover, s); vec3 sv = (viewMatrix * vec4(uSunV, 0.)).xyz, uv = (viewMatrix * vec4(0., 1., 0., 0.)).xyz; vS = vec3(dot(sv.xy, e1), dot(sv.xy, e2), sv.z); vU = vec3(dot(uv.xy, e1), dot(uv.xy, e2), uv.z);
  // The sun has to come through the rest of the trail.
  vec3 across = uSunV - way * dot(uSunV, way); float slant = max(length(across), .22), side = dot(o / max(R, .1), across / slant), deep = (1. - side) * .5 / slant * thick * 1.5; vec3 ray = p - uEye; vLit = vec4(mix(.22, 1., exp(-deep * 1.25)), dot(ray / cam, uSunV), .5 + .5 * smoothstep(0., 3., p.y), exp(-deep * .6)); vHaze = hazeTo(ray);
}`
const FRAG = /* glsl */ `
precision highp float; precision highp sampler2D; in vec2 vQ; flat in vec4 vKind; flat in vec3 vS; flat in vec3 vU; flat in vec4 vLit; flat in vec4 vHaze; out vec4 o; uniform vec3 uSun, uSky, uLow, uTint;${PUFF_GLSL}
vec3 pale(vec3 c, float k){ return mix(c, vec3(dot(c, vec3(.25, .65, .10))), k); }
void main(){
  vec3 c = cloud(vKind.x, vQ, vS, vU); float eat = vKind.y, den = pow(c.z, mix(1.7, 1., smoothstep(.0, 1.2, vKind.w))), a = smoothstep(eat * .60 - .02, eat * .60 + mix(1.0, .60, eat), den) * vKind.z * (1. - eat * eat); if (a < .002) discard;
  // Where it is thin the light goes straight on: before the low sun it glows from within, and its rim burns.
  float thin = 1. - c.z * .8, ahead = pow(.5 + .5 * vLit.y, 5.), side = mix(.46, c.x * c.x * .55 + c.x * .45, .80); vec3 sun = pale(uSun, .30) * .3183 * (side * vLit.x * 1.55 + ahead * (.8 + 2.2 * thin * thin) * vLit.w), sky = 1.45 * mix(uLow, uSky, .25 + .75 * c.y) * mix(.7, 1., vLit.w) * vLit.z;
  // Light goes from grain to grain, so colour is deeper in the folds.
  vec3 pig = mix(uTint, uTint * uTint, .45 * (1. - side)), col = pig * (sun + sky); col = mix(col, vHaze.rgb, vHaze.a); o = vec4(col * a, a);
}`

export class SmokeTrail {
  readonly object = new THREE.Group(); readonly tint: THREE.Color[]; private readonly list: { mesh: THREE.Mesh; body: THREE.Matrix4; eye: THREE.Vector3; span: THREE.Vector3; now: { value: number }; frac: { value: number }; from: number; to: number; on: boolean }[] = []; private readonly rate: number; private readonly tan = { value: 0.001 }; private readonly P = new THREE.Vector3()
  constructor(private readonly trail: PlaneTrail, quality: number, planes = trail.planes) {
    this.rate = RATE[quality as 0 | 1 | 2]!; const puff = { value: puffClouds() }; this.tint = Array.from({ length: planes }, () => new THREE.Color(0.93, 0.93, 0.94))
    for (let i = 0; i < planes; i++) { const span = new THREE.Vector3(), now = { value: 0 }, frac = { value: 0 }, body = new THREE.Matrix4().makeTranslation(1e5, 0, 0), eye = new THREE.Vector3(1e5, 0, 0), mesh = airMesh(quads(1), VERT, FRAG, { ...trail.uniforms, tPuff: puff, uPlane: { value: i }, uSpan: { value: span }, uBody: { value: body }, uEyeB: { value: eye }, uRate: { value: this.rate }, uNow: now, uFrac: frac, uTan: this.tan, uTint: { value: this.tint[i] } }, 13); this.object.add(mesh); this.list.push({ mesh, body, eye, span, now, frac, from: 1e9, to: -1e9, on: false }) }
  }
  /** Each step: is it smoking now? */
  follow(i: number, clock: number, smoke: number) { const l = this.list[i]!; if (smoke > 0.02) { if (clock - l.to > SMOKE_LIFE || clock < l.to - 1) l.from = clock; l.to = clock } }
  lift(i: number) { const l = this.list[i]!; l.from = 1e9; l.to = -1e9 }
  /** Where the plane stands now, once a picture: its own smoke stays off it. */
  place(i: number, body: THREE.Object3D, eye: THREE.Vector3) { const l = this.list[i]; if (l) { l.body.copy(body.matrixWorld).invert(); l.eye.copy(eye).applyMatrix4(l.body) } }
  update(t: number, camera: THREE.PerspectiveCamera, high: number) {
    this.tan.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, high); const eye = this.trail.uniforms.uEye!.value as THREE.Vector3
    this.list.forEach((l, i) => {
      const young = Math.max(0, t - l.to - 0.05), old = Math.min(SMOKE_LIFE, t - l.from); l.mesh.visible = old > young && young < SMOKE_LIFE; if (!l.mesh.visible) return
      const r = this.rate, now = Math.floor(t * r), a = Math.floor(young * r), b = Math.ceil(old * r); let best = young, d = 1e12
      for (let k = 0; k <= 24; k++) { const s = young + ((old - young) * k) / 24, e = this.trail.at(i, t, s, this.P).distanceToSquared(eye); if (e < d) { d = e; best = s } }
      const c = Math.min(b, Math.max(a, Math.round(best * r))); l.now.value = now % 7919; l.frac.value = t * r - now; l.span.set(a, b, b - c); (l.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = b - a + 1
    })
  }
  dispose() { this.object.removeFromParent(); for (const l of this.list) { l.mesh.geometry.dispose(); (l.mesh.material as THREE.Material).dispose() } }
}
