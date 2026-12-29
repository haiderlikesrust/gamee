import * as THREE from 'three'

// Sparks of metal on asphalt, and small stones: each is one line of light. It is written once, when it is torn off; the graphics
// card works out how it flies, falls, jumps up from the road once or twice, cools from white to dark red and goes out.

const VERT = /* glsl */ `
in vec3 position; in vec4 aAt, aGo, aKind; uniform float uTan, uOpen; out vec2 vQ; flat out vec4 vC; flat out vec3 vK;
/** Place after s seconds. The air holds light bits back; the road throws them up again, lower each time. */
vec3 fly(float s){
  float drag = aKind.x < .5 ? 1.7 : .5; vec3 p = aAt.xyz; p.xz += aGo.xz * (1. - exp(-s * drag)) / drag; float v = aGo.y, h = max(aAt.y - aKind.y, 0.), t = (v + sqrt(v * v + 19.62 * h)) / 9.81; if (s < t) { p.y += v * s - 4.905 * s * s; return p; }
  float u = 9.81 * t - v; s -= t; for (int i = 0; i < 3; i++) { u *= .42; t = u / 4.905; if (s < t) break; s -= t; } p.y = aKind.y + (s < t ? u * s - 4.905 * s * s : 0.); return p; }
void main(){
  float s = uT - aAt.w, life = aGo.w, age = s / life; gl_Position = vec4(3., 3., 0., 1.); vQ = position.xy; vC = vec4(0.); vK = vec3(0.); if (s < 0. || age >= 1.) return;
  vec3 p = fly(s), q = fly(max(s - uOpen, 0.)); vec4 a = viewMatrix * vec4(p, 1.), b = viewMatrix * vec4(q, 1.); if (a.z > -.12 || b.z > -.12) return; float z = -.5 * (a.z + b.z);
  // Never thinner than a dot of the picture: then it is dimmer instead.
  float wide = aKind.z, least = z * uTan * .75, w = max(wide, least), dim = wide / w; vec2 A = a.xy / -a.z, B = b.xy / -b.z, d = A - B; float l = length(d); vec2 e = l > 1e-5 ? d / l : vec2(0., 1.), n = vec2(-e.y, e.x); vec4 v = position.y > 0. ? a : b; v.xy += (n * position.x + e * position.y) * w; gl_Position = projectionMatrix * v;
  // The longer the line, the less light on each of its dots.
  float smear = 1. / (1. + l * z / max(w, 1e-4) * .16); vK = vec3(aKind.x, 0., (l * z * .5 + w) / w);
  if (aKind.x < .5) { float hot = aKind.w * (1. - age * .85), t = clamp(hot, 0., 1.); vec3 c = mix(vec3(1., .10, .008), mix(vec3(1., .42, .07), vec3(1., .80, .46), smoothstep(.55, 1., t)), smoothstep(.12, .6, t)); vC = vec4(c * pow(t, 1.6) * dim * smear * smoothstep(1., .82, age), 0.); }
  else { vec4 h = hazeTo(p - uEye); vC = vec4(mix((uSun * .3183 * .5 + uSky) * mix(vec3(.10, .085, .07), vec3(.05, .055, .03), step(.7, aKind.w)), h.rgb, h.a), dim * .9 * smoothstep(1., .8, age)); }
}`
const FRAG = /* glsl */ `precision highp float; in vec2 vQ; flat in vec4 vC; flat in vec3 vK; uniform float uBright; out vec4 o; void main(){ float y = max(0., abs(vQ.y) * vK.z - (vK.z - 1.)), r = vQ.x * vQ.x + y * y, a = exp(-r * 2.2) * smoothstep(1.1, .5, r); if (a < .01) discard; o = vK.x < .5 ? vec4(vC.rgb * a * uBright, 0.) : vec4(vC.rgb * vC.a * smoothstep(.9, .5, r), vC.a * smoothstep(.9, .5, r)); }`

export class SparkRing {
  readonly mesh: THREE.Mesh; private readonly at: THREE.InstancedBufferAttribute; private readonly go: THREE.InstancedBufferAttribute; private readonly kind: THREE.InstancedBufferAttribute; private next = 0; private low = 1e9; private high = -1; private until = -1; private readonly k = { uTan: { value: 0.001 }, uOpen: { value: 0.011 }, uBright: { value: 10 } }
  constructor(uniforms: Record<string, THREE.IUniform>, readonly n: number, air: string) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n
    const make = (name: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(-1e4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a }; this.at = make('aAt'); this.go = make('aGo'); this.kind = make('aKind')
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: air + VERT, fragmentShader: FRAG, uniforms: { ...uniforms, ...this.k }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor })); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 14; this.mesh.userData.noBounce = this.mesh.userData.noMirror = true; this.mesh.visible = false
  }
  private put(x: number, y: number, z: number, t: number, vx: number, vy: number, vz: number, life: number, kind: number, ground: number, wide: number, hot: number) {
    const i = this.next, o = i * 4; this.next = (i + 1) % this.n; const a = this.at.array as Float32Array, b = this.go.array as Float32Array, c = this.kind.array as Float32Array; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = t; b[o] = vx; b[o + 1] = vy; b[o + 2] = vz; b[o + 3] = life; c[o] = kind; c[o + 1] = ground; c[o + 2] = wide; c[o + 3] = hot; this.low = Math.min(this.low, i); this.high = Math.max(this.high, i); this.until = Math.max(this.until, t + life)
  }
  /** One spark from a place on the road. back: how far ago within the step; vel: way of the bike, m/s; side: 1 left; S, C: way it goes; r: chance. */
  spark(at: THREE.Vector3, moved: THREE.Vector3, back: number, clock: number, step: number, vel: THREE.Vector3, side: number, S: number, C: number, hard: number, r: () => number) {
    // The road tears it off: it keeps a good part of the speed of the bike, sprays low and a little outward; a few fly high.
    const v = Math.hypot(vel.x, vel.z), keep = 0.42 + 0.5 * r(), out = (r() - 0.25) * (1.2 + v * 0.05) * side, up = 0.25 + r() * r() * (1.8 + v * 0.035), wide = (0.0011 + 0.0016 * r() * r()) * hard
    this.put(at.x - moved.x * back, at.y, at.z - moved.z * back, clock - back * step, S * v * keep + C * out, up, C * v * keep - S * out, 0.14 + 0.62 * r() * r(), 0, at.y - 0.006, wide, 0.55 + 0.45 * r())
  }
  stone(at: THREE.Vector3, moved: THREE.Vector3, back: number, clock: number, step: number, vx: number, vy: number, vz: number, r: number) { this.put(at.x - moved.x * back, at.y + 0.02, at.z - moved.z * back, clock - back * step, vx, vy, vz, 0.5 + r * 0.5, 1, at.y, 0.003 + 0.007 * r * r, r) }
  /** light: how bright the sky is. Sparks are as bright as they are; by day the eye is used to more. */
  show(t: number, tan: number, shutter: number, light: number) { this.k.uTan.value = tan; this.k.uOpen.value = shutter; this.k.uBright.value = 9 + 26 * light; if (this.high >= 0) { for (const a of [this.at, this.go, this.kind]) { a.clearUpdateRanges(); a.addUpdateRange(this.low * 4, (this.high - this.low + 1) * 4); a.needsUpdate = true } this.low = 1e9; this.high = -1 } this.mesh.visible = t < this.until }
}
