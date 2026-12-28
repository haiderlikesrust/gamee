import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { loadTexture } from '../../engine/materials'
import { realLight } from '../light'
import type { RealSky } from '../sky'
import type { BikeRide } from './bikeride'
import { SparkRing } from './spark'

// What flies off a racing bike: smoke of a tyre that slides, dust and stones beside the road, the black line it leaves, a short
// flame in the exhaust when the gas is cut, hot air behind it. Sparks are in spark.ts. One BikeAir for all bikes.
// The processor writes a bit of smoke once, when it is born; where it is later is worked out on the graphics card.

const AIR = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D;
uniform vec3 uSun, uSky, uLow, uSunV, uEye, uRlNear, uRlFar, uRlSunC; uniform vec4 uRlAir; uniform float uDense, uT; uniform mat4 viewMatrix, projectionMatrix;
vec4 hazeTo(vec3 ray){
  float l = length(ray), h = ray.y / uRlAir.z, k = abs(h) < .001 ? 1. - h * .5 : (1. - exp(-h)) / h; vec3 d = ray / max(l, 1e-3); float a = .5 + .5 * dot(normalize(d.xz + 1e-5), normalize(uSunV.xz + 1e-5)), g = max(dot(d, uSunV), 0.);
  return vec4(mix(uRlFar, uRlNear, a * a * a) + uRlSunC * (pow(g, 6.) * .035 + pow(g, 40.) * .06), uRlAir.w * (1. - exp(-uDense * uRlAir.x * exp(-max(uEye.y - uRlAir.y, 0.) / uRlAir.z) * k * l)));
}`
const OVER = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const
export type Uniforms = Record<string, THREE.IUniform>
export const quads = (n: number) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n; return g }
export function sheet(g: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, uniforms: Uniforms, order: number) {
  const x = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms, ...OVER })); x.frustumCulled = false; x.matrixAutoUpdate = false; x.renderOrder = order; x.userData.noBounce = x.userData.noMirror = true; x.visible = false; return x
}
/** Numbers for the graphics card, written in a circle: the newest takes the place of the oldest. */
export class Ring {
  readonly list: THREE.InstancedBufferAttribute[]; next = 0; /** When the last one of them is gone. */ until = -1; private low = 1e9; private high = -1
  constructor(readonly g: THREE.InstancedBufferGeometry, readonly n: number, names: readonly string[]) { this.list = names.map((k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(-1e4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a }) }
  put(...v: readonly (readonly [number, number, number, number])[]) { const i = this.next; this.next = (i + 1) % this.n; v.forEach((q, k) => { (this.list[k]!.array as Float32Array).set(q, i * 4) }); this.low = Math.min(this.low, i); this.high = Math.max(this.high, i) }
  /** Sends what is new. */
  send() { if (this.high < 0) return; for (const a of this.list) { a.clearUpdateRanges(); a.addUpdateRange(this.low * 4, (this.high - this.low + 1) * 4); a.needsUpdate = true } this.low = 1e9; this.high = -1 }
}

const PUFF_VERT = /* glsl */ `${AIR}
in vec3 position; in vec4 aAt, aGo, aKind; uniform vec3 uWind; uniform float uTan;
out vec2 vQ; flat out vec4 vKind; flat out vec3 vS; flat out vec3 vU; flat out vec4 vHaze; flat out float vAhead; flat out vec3 vTint;
void main(){
  float s = uT - aAt.w, life = aGo.w, age = s / life; gl_Position = vec4(3., 3., 0., 1.); vQ = position.xy * .5 + .5; vKind = vHaze = vec4(0.); vS = vU = vTint = vec3(0.); vAhead = 0.; if (s < 0. || age >= 1.) return;
  // aKind: size at first, how fast it grows, 0 to 0.99 a number of its own plus the kind (0 smoke, 1 dust), how thick.
  float kind = floor(aKind.z), r = fract(aKind.z), drag = 3.2, size = aKind.x + aKind.y * pow(s, .62) * mix(.75, 1.3, fract(r * 7.7)); vec3 p = aAt.xyz + aGo.xyz * (1. - exp(-s * drag)) / drag + uWind * s * smoothstep(0., 1.2, s); p.y += kind < .5 ? .22 * s : .05 * s; 
  vec3 e = p * 1.1 + vec3(r * 9., s * .5, 0.); p += .16 * smoothstep(.1, 1.2, s) * vec3(sin(e.y + 1.4 * sin(e.z)), .45 * sin(e.x + 1.2 * sin(e.z)), sin(e.x + 1.3 * sin(e.y))); p.y = max(p.y, aAt.y + size * .42);
  vec4 v = viewMatrix * vec4(p, 1.); float z = -v.z; if (z < .2) return; float turn = r * 40. + (fract(r * 13.) - .5) * s * 1.4; vec2 e1 = vec2(cos(turn), sin(turn)), e2 = vec2(-e1.y, e1.x); float least = z * uTan * 1.5, big = max(size, least); v.xy += (e1 * position.x + e2 * position.y) * big; gl_Position = projectionMatrix * v;
  // Fresh smoke lies behind the tyre that makes it: a card that cuts through the wheel would show its edge.
  vec4 bk = projectionMatrix * vec4(v.xyz * (1. + .5 * (1. - smoothstep(.03, .12, s)) / z), 1.); gl_Position.z = bk.z / bk.w * gl_Position.w;
  float thin = aKind.x / (aKind.x + aKind.y * pow(s, .62)), cover = aKind.w * mix(.30, 1., thin) * smoothstep(0., .035, s) * pow(1. - age, 1.4) * smoothstep(.35, 1.8, z / size * .6) * min(1., size / least);
  vKind = vec4(floor(fract(r * 3.3) * 15.99), age, cover, s); vec3 sv = (viewMatrix * vec4(uSunV, 0.)).xyz, uv = (viewMatrix * vec4(0., 1., 0., 0.)).xyz; vS = vec3(dot(sv.xy, e1), dot(sv.xy, e2), sv.z); vU = vec3(dot(uv.xy, e1), dot(uv.xy, e2), uv.z); vec3 ray = p - uEye; vAhead = dot(normalize(ray), uSunV); vHaze = hazeTo(ray); vTint = kind < .5 ? vec3(.80, .81, .84) : vec3(.44, .36, .27);
}`
const PUFF_FRAG = /* glsl */ `precision highp float; precision highp sampler2D; in vec2 vQ; flat in vec4 vKind; flat in vec3 vS; flat in vec3 vU; flat in vec4 vHaze; flat in float vAhead; flat in vec3 vTint; out vec4 o; uniform vec3 uSun, uSky, uLow; uniform sampler2D tPuff;
/** Light that gets through a cloud to its card, from the picture of the plane team. Returns sun, sky from above, cover. */
vec3 cloud(float n, vec2 q, vec3 sun, vec3 up){
  vec2 u = (vec2(mod(n, 4.), floor(n * .25)) + clamp(vec2(q.x, 1. - q.y), .008, .992)) * .25; u.y /= 3.; vec3 a = texture(tPuff, u).rgb, b = texture(tPuff, u + vec2(0., 1. / 3.)).rgb; float c = texture(tPuff, u + vec2(0., 2. / 3.)).r; vec3 s2 = sun * sun, p2 = up * up;
  return vec3(dot(s2, vec3(sun.x > 0. ? a.r : a.g, sun.y > 0. ? a.b : b.r, sun.z > 0. ? b.g : b.b)), dot(p2, vec3(up.x > 0. ? a.r : a.g, up.y > 0. ? a.b : b.r, up.z > 0. ? b.g : b.b)), c); }
void main(){
  vec3 c = cloud(vKind.x, vQ, vS, vU); float eat = vKind.y, a = smoothstep(eat * .45, eat * .45 + .75, c.z) * vKind.z; if (a < .003) discard;
  float ahead = pow(.5 + .5 * vAhead, 6.), thin = 1. - c.z * .8; vec3 col = vTint * (uSun * .3183 * (mix(.45, c.x, .8) * 1.3 + ahead * 1.6 * thin) + 1.35 * mix(uLow, uSky, .3 + .7 * c.y)); col = mix(col, vHaze.rgb, vHaze.a); o = vec4(col * a, a);
}`

/** The black line of rubber: from one step to the next, a quad on the road. */
const MARK_VERT = /* glsl */ `${AIR}
in vec3 position; in vec4 aAt, aTo, aKind; out vec2 vQ; out vec3 vP; flat out vec2 vK;
void main(){ float s = uT - aKind.w; gl_Position = vec4(3., 3., 0., 1.); vQ = position.xy; vP = vec3(0.); vK = vec2(0.); if (s < 0. || s > 45. || aAt.x < -9e3) return;
  vec3 a = aAt.xyz, b = aTo.xyz, d = b - a, x = normalize(cross(vec3(0., 1., 0.), d)); float y = position.y * .5 + .5; vP = mix(a, b, y) + x * position.x * aKind.x; vP.y += .004; vec4 v = viewMatrix * vec4(vP, 1.); gl_Position = projectionMatrix * v; vec4 q = projectionMatrix * vec4(v.xyz * (1. - min(.05 / length(v.xyz), .4)), 1.); gl_Position.z = q.z / q.w * gl_Position.w;
  vK = vec2(mix(aAt.w, aTo.w, y) * (1. - smoothstep(30., 45., s)), aKind.y + y * length(d)); }`
const MARK_FRAG = /* glsl */ `precision highp float; in vec2 vQ; in vec3 vP; flat in vec2 vK; out vec4 o; float h(vec2 p){ vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + 1.), f.x), f.y); }
void main(){ float e = smoothstep(1., .72, abs(vQ.x)), g = n(vP.xz * 260.) * .5 + n(vP.xz * 90.) * .5, a = vK.x * e * mix(.35, 1., g) * .8; if (a < .01) discard; o = vec4(vec3(.004) * a, a); }`

/** The flame: blue at the pipe, orange at its tip, never the same twice, gone after a twentieth of a second. */
const FLAME_VERT = /* glsl */ `precision highp float; in vec3 position; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec4 uFire; uniform vec3 uMouth, uWay; out vec3 vQ;
void main(){ float i = float(gl_InstanceID), st = uFire.x * (1. - i * .28); vQ = vec3(position.xy, st); float len = (.05 + .19 * st) * mix(.75, 1.3, fract(uFire.y * 7.3 + i * .37)), w = .017 + .019 * st;
  vec3 dir = normalize(uWay + vec3(fract(uFire.y * 3.1 + i * .7) - .5, fract(uFire.y * 5.7) - .4, 0.) * .22), e = (viewMatrix * modelMatrix * vec4(uMouth - uWay * .015, 1.)).xyz, d = (viewMatrix * modelMatrix * vec4(dir, 0.)).xyz, x = normalize(cross(d, e)); float seen = length(cross(d, normalize(e))); e += d * (position.y * .5 + .5) * len + x * position.x * w; e.y += (1. - seen) * position.y * w; gl_Position = projectionMatrix * vec4(e, 1.); }`
const FLAME_FRAG = /* glsl */ `precision highp float; in vec3 vQ; out vec4 o; uniform vec4 uFire; float h(float p){ return fract(sin(p * 127.1) * 43758.5); } float n(float p){ float i = floor(p), f = fract(p); return mix(h(i), h(i + 1.), f * f * (3. - 2. * f)); }
void main(){ float y = vQ.y * .5 + .5, wob = (n(y * 5. + uFire.y * 91.) - .5) * .5 * y, r = abs(vQ.x + wob) / max(.10, mix(.62, .95, smoothstep(0., .35, y)) * (1. - y * .75)), a = exp(-r * r * 2.4) * smoothstep(1., .45, y + .25 * n(y * 9. + uFire.y * 33.)) * vQ.z; vec3 c = mix(vec3(.05, .12, .55), mix(vec3(1., .34, .06), vec3(1., .72, .32), exp(-r * r * 5.)), smoothstep(.06, .42, y)); o = vec4(c * a * uFire.w, 0.); }`
/** Hot air: the picture behind it swims by a finger's breadth. */
const HEAT_VERT = /* glsl */ `precision highp float; in vec3 position; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 uMouth, uWay, uBack; out vec3 vQ; void main(){ float y = position.y * .5 + .5; vec3 w = uMouth + uWay * .05, e = (viewMatrix * modelMatrix * vec4(w, 1.)).xyz, d = (viewMatrix * vec4(uBack, 0.)).xyz; vec3 x = normalize(cross(d, e)); e += d * y * 1.25 + x * position.x * (.06 + .20 * y); vQ = vec3(position.x, y, projectionMatrix[1][1] * .5 / max(-e.z, .5)); gl_Position = projectionMatrix * vec4(e, 1.); }`
const HEAT_FRAG = /* glsl */ `precision highp float; precision highp sampler2D; in vec3 vQ; out vec4 o; uniform sampler2D tBack; uniform vec2 uPx; uniform vec4 uFire; uniform float uHot; float h(vec2 p){ vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + 1.), f.x), f.y); }
void main(){ float k = smoothstep(1., .25, abs(vQ.x)) * smoothstep(0., .08, vQ.y) * smoothstep(1., .2, vQ.y) * uHot; if (k < .02) discard; vec2 q = vec2(vQ.x * 2.2, vQ.y * 6. - uFire.z * 11.), w = vec2(n(q), n(q.yx + 7.)) + .5 * vec2(n(q * 2.3 + 3.), n(q.yx * 2.3 + 11.)) - .75; o = vec4(texture(tBack, gl_FragCoord.xy * uPx + w * vec2(uPx.x / uPx.y, 1.) * min(.016 * vQ.z, .006) * k).rgb, 1.); }`

const V = new THREE.Vector3(), W = new THREE.Vector3(), X = new THREE.Vector3(), Q = new THREE.Quaternion(), COOL = new THREE.Color(), clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
type Four = [number, number, number, number]
interface One { ride: BikeRide | null; flame: THREE.Mesh | null; heat: THREE.Mesh | null; fire: THREE.Vector4; back: THREE.Vector3; hot: { value: number }; pop: number; popAt: number; owe: Record<string, number>; mark: Four | null; long: number }

export class BikeAir {
  readonly object = new THREE.Group(); readonly uniforms: Uniforms; clock = 0; readonly sparks: SparkRing; /** Wind, m/s. */ readonly wind = new THREE.Vector3(1.1, 0, 1.2)
  private readonly puffs: Ring; private readonly marks: Ring; private readonly puff: THREE.Mesh; private readonly mark: THREE.Mesh; private readonly list: One[]; private readonly sky: RealSky; private seed = 1; private readonly tan = { value: 0.001 }; private back: THREE.WebGLRenderTarget | null = null; private readonly u = { tBack: { value: null as THREE.Texture | null }, uPx: { value: new THREE.Vector2() } }; private step = 0
  /** quality 0 to 2. bikes: how many there will be. */
  constructor(private readonly ctx: Ctx, readonly quality: number, bikes = 8) {
    this.sky = realLight(ctx).sky; const h = this.sky.haze, tex = loadTexture('/game-assets/real/race/bikesmoke.webp', { color: false, repeat: false }); if (tex.flipY) { tex.flipY = false; if (tex.image) tex.needsUpdate = true }
    this.uniforms = { uT: { value: 0 }, uEye: { value: new THREE.Vector3() }, uSunV: { value: this.sky.sunDirection }, uSun: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uRlNear: h.uRlNear, uRlFar: h.uRlFar, uRlSunC: h.uRlSunC, uRlAir: h.uRlAir, uDense: { value: 0 } }
    const n = [220, 420, 760][quality]!, g = quads(n), g2 = quads(420); this.puffs = new Ring(g, n, ['aAt', 'aGo', 'aKind']); this.marks = new Ring(g2, 420, ['aAt', 'aTo', 'aKind'])
    this.puff = sheet(g, PUFF_VERT, PUFF_FRAG, { ...this.uniforms, uWind: { value: this.wind }, uTan: this.tan, tPuff: { value: tex } }, 13); this.mark = sheet(g2, MARK_VERT, MARK_FRAG, this.uniforms, 4); this.sparks = new SparkRing(this.uniforms, [200, 420, 900][quality]!, AIR); this.object.add(this.mark, this.puff, this.sparks.mesh)
    this.list = Array.from({ length: bikes }, () => ({ ride: null, flame: null, heat: null, fire: new THREE.Vector4(), back: new THREE.Vector3(), hot: { value: 0 }, pop: 0, popAt: -9, owe: {}, mark: null, long: 0 })); ctx.scene.add(this.object)
  }
  private rnd() { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 2147483647 }
  /** How many are born in this step at so many a second. */
  private due(l: One, key: string, rate: number) { const o = (l.owe[key] = Math.min(12, (l.owe[key] ?? 0) + rate * this.step)), n = Math.floor(o); l.owe[key] = o - n; return n }
  /** Once in each step of the game, before the bikes follow. */
  tick(dt = 1 / 60) { this.step = dt; this.clock += dt }
  /** The bike was put somewhere else. */
  lift(i: number) { const l = this.list[i]; if (l) { l.mark = null; l.owe = {} } }
  private meet(i: number, ride: BikeRide) {
    const l = this.list[i]!; if (l.ride) return l; l.ride = ride; const s = ride.bike.sockets as Record<string, readonly number[]>, u = { uFire: { value: l.fire }, uMouth: { value: new THREE.Vector3(...(s.exhaust as [number, number, number])) }, uWay: { value: new THREE.Vector3(...(s['exhaust way'] as [number, number, number])) } }
    l.flame = sheet(quads(3), FLAME_VERT, FLAME_FRAG, u, 14); l.flame.matrixAutoUpdate = true; ride.bike.object.add(l.flame)
    if (ride.o.own && this.quality === 2) { l.heat = sheet(quads(1), HEAT_VERT, HEAT_FRAG, { ...u, ...this.u, uHot: l.hot, uBack: { value: l.back } }, 12); l.heat.matrixAutoUpdate = true; const m = l.heat.material as THREE.Material; m.blending = THREE.NoBlending; l.heat.onBeforeRender = (r) => this.copy(r); ride.bike.object.add(l.heat) }
    return l
  }
  /** Bits of smoke or dust from a place on the way of the last step. */
  private smoke(at: THREE.Vector3, move: THREE.Vector3, back: number, go: Four, kind: Four, spread = 0.05) {
    const r = () => this.rnd() - 0.5; this.puffs.put([at.x - move.x * back + r() * spread, at.y + 0.03, at.z - move.z * back + r() * spread, this.clock - back * this.step], go, kind); this.puffs.until = Math.max(this.puffs.until, this.clock + go[3])
  }
  follow(i: number, ride: BikeRide) {
    if (!this.list[i]) return; const l = this.meet(i, ride), m = ride.move, d = m.down, now = ride.pose(true), was = ride.pose(false), far = ride.far, some = ride.o.own ? 1 : clamp(1.15 - far / 90) * 0.7; Q.set(now[3]!, now[4]!, now[5]!, now[6]!); const mx = now[0]! - was[0]!, my = now[1]! - was[1]!, mz = now[2]! - was[2]!, vel = X.set(mx, my, mz).divideScalar(this.step || 1 / 60), v = d.on ? Math.hypot(d.vx, d.vz) : m.v, S = Math.sin(m.way), C = Math.cos(m.way), r = () => this.rnd() - 0.5, quality = this.quality
    if (m.voice.pop > 0.2) { l.pop = m.voice.pop; l.popAt = this.clock; l.fire.y = this.rnd() } if (some <= 0) return
    const moved = W.set(mx, my, mz)
    if (!d.on) {
      // Rubber: the harder it slides the thicker; it is thrown a little to the back by the tread.
      for (const k of [1, 0]) { const o = k ? m.back : m.front, sk = m.voice.skid[k]!, y = o.y, z = k ? -0.72 : 0.72, at = V.set(m.x + Math.sin(m.yaw) * z, y, m.z + Math.cos(m.yaw) * z), hot = o.ground < 2 ? sk * smooth(1, 6, Math.abs(k ? m.slip : 4)) : 0
        if (hot > 0.05) { for (let n = this.due(l, 'rub' + k, (110 + v * 5.5) * hot * some * [0.45, 0.75, 1][quality]!); n > 0; n--) { const f = this.rnd(), t = v * 0.22; this.smoke(at, moved, f, [S * t + r() * 1.2, 0.25 + this.rnd() * 0.5, C * t + r() * 1.2, 0.9 + this.rnd() * 1.7], [0.17 + v * 0.0016, 0.72 + 0.45 * hot, this.rnd() * 0.98, (0.26 + 0.44 * hot) * (1 - 0.62 * smooth(12, 50, v))]) } }
        if (k) { const dark = o.ground < 2 && !m.wheelie ? clamp(sk * 1.4) * 0.75 + (m.use[1]! > 0.97 ? 0.12 : 0) : 0; if (dark > 0.05) { const p: Four = [at.x, at.y, at.z, dark]; if (l.mark && Math.hypot(p[0] - l.mark[0], p[2] - l.mark[2]) > 0.25) { this.marks.put(l.mark, p, [0.045 + 0.02 * dark, l.long, 0, this.clock]); this.marks.until = this.clock + 45; l.long = (l.long + v * this.step) % 100; l.mark = p } else l.mark ??= p } else l.mark = null }
        // Off the road: a tail of dust, small stones, a little grass.
        if (o.ground >= 2 && v > 3) { for (let n = this.due(l, 'dust' + k, Math.min(95, 14 + v * 2) * some * [0.4, 0.7, 1][quality]!); n > 0; n--) this.smoke(at, moved, this.rnd(), [S * v * 0.3 + r() * 1.6, 0.5 + this.rnd() * 1.1, C * v * 0.3 + r() * 1.6, 1 + this.rnd() * 1.6], [0.16, 0.85, 1 + this.rnd() * 0.98, 0.62]); if (k) for (let n = this.due(l, 'stone', 60 * some * smooth(3, 14, v)); n > 0; n--) this.sparks.stone(at, moved, this.rnd(), this.clock, this.step, S * v * 0.35 + r() * 3, 1.5 + this.rnd() * 3.5, C * v * 0.35 + r() * 3, this.rnd()) }
        // At the very edge there is dust on the road.
        else if (k && Math.abs(o.side) > m.road.half(o.s) - 0.55 && v > 15) for (let n = this.due(l, 'edge', 20 * some); n > 0; n--) this.smoke(at, moved, this.rnd(), [S * v * 0.35 + r(), 0.2 + this.rnd() * 0.4, C * v * 0.35 + r(), 0.6 + this.rnd() * 0.7], [0.08, 0.5, 1 + this.rnd() * 0.98, 0.24]) }
      // Knee and peg touch the road in a deep lean: a few sparks, off and on.
      const deep = Math.abs(m.lean); if (deep > 0.72 && v > 14) { const side = m.lean > 0 ? -1 : 1, wave = Math.sin(m.clock * 7.3) * Math.sin(m.clock * 3.1 + 1) + 0.5 * Math.sin(m.clock * 17.7)
        if (ride.rider) { const k = ride.rider.knee(side > 0 ? 'left' : 'right', V).applyQuaternion(Q); k.x += now[0]!; k.y += now[1]!; k.z += now[2]!; const y = m.y; if (k.y - y < 0.014) { // Leather and plastic on stone: mostly dust, sparks from the metal under it only when he leans on it.
          for (let n = this.due(l, 'kneedust', (22 + v * 0.5) * some * [0.4, 0.7, 1][quality]!); n > 0; n--) this.smoke(k, moved, this.rnd(), [S * v * 0.30 + r() * 0.7 + C * side * 0.5, 0.10 + this.rnd() * 0.28, C * v * 0.30 + r() * 0.7 - S * side * 0.5, 0.35 + this.rnd() * 0.5], [0.035, 0.34, 1 + this.rnd() * 0.98, 0.13], 0.03)
          k.y = y + 0.006; for (let n = this.due(l, 'knee', 230 * some * smooth(0.0, 0.8, wave)); n > 0; n--) this.sparks.spark(k, moved, this.rnd(), this.clock, this.step, vel, side, S, C, 0.75, () => this.rnd()) } }
        if (m.peg < 0.012) { const p = V.set(side * 0.285, 0.352, -0.315).applyQuaternion(Q); p.x += now[0]!; p.z += now[2]!; p.y = m.y + 0.008; for (let n = this.due(l, 'peg', 330 * some * smooth(-0.35, 0.5, wave) * smooth(0.012, -0.004, m.peg)); n > 0; n--) this.sparks.spark(p, moved, this.rnd(), this.clock, this.step, vel, side, S, C, 1, () => this.rnd()) } }
    } else {
      l.mark = null; const side = m.lean > 0 ? -1 : 1, hard = d.rub * smooth(2, 9, v), out = d.kind === 'hit' && m.hit > 0 ? 26 : 0; const places = [[0.36, 0.83, 0.36], [0.26, 0.34, -0.31], [0.21, 0.30, -0.60], [0.2, 0.62, -0.7]] as const, dx = v > 0.1 ? d.vx / v : 0, dz = v > 0.1 ? d.vz / v : 0
      for (const [j, q] of places.entries()) { const p = V.set(side * q[0], q[1], q[2]).applyQuaternion(Q); p.x += now[0]!; p.z += now[2]!; p.y = m.y + 0.01; if (m.back.ground < 2) for (let n = this.due(l, 'fall' + j, 230 * hard * some * (0.45 + 0.55 * Math.sin(m.clock * (9 + j * 4) + j * 2)) + out / this.step / 8); n > 0; n--) this.sparks.spark(p, moved, this.rnd(), this.clock, this.step, vel, side * 0.6, dx, dz, 1.25, () => this.rnd()); if (j === 1) for (let n = this.due(l, 'grind', (m.back.ground >= 2 ? 30 + v * 1.4 : 10 + v * 0.8) * smooth(1, 8, v) * some); n > 0; n--) this.smoke(p, moved, this.rnd(), [d.vx * 0.3 + r() * 2, 0.4 + this.rnd(), d.vz * 0.3 + r() * 2, 1 + this.rnd() * 1.5], [0.15, 0.8, (m.back.ground >= 2 ? 1 : 0) + this.rnd() * 0.98, m.back.ground >= 2 ? 0.55 : 0.07], 0.4) }
      const u = Math.hypot(d.ux, d.uz); if (u > 2 && d.air < 0.02) for (let n = this.due(l, 'body', 14 * some); n > 0; n--) this.smoke(V.set(d.x, d.y, d.z), W.set(d.ux * this.step, 0, d.uz * this.step), this.rnd(), [d.ux * 0.3 + r(), 0.3 + this.rnd() * 0.5, d.uz * 0.3 + r(), 0.8 + this.rnd()], [0.12, 0.6, 1 + this.rnd() * 0.98, 0.12], 0.6)
    }
  }
  /** Copies the colours drawn so far, for the hot air. */
  private copy(r: THREE.WebGLRenderer) {
    const main = r.getRenderTarget(); if (!main) return; const gl = r.getContext() as WebGL2RenderingContext, state = r.state as unknown as { bindFramebuffer(t: number, f: WebGLFramebuffer | null): void }, w = main.width, h = main.height, from = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer
    if (this.back?.width !== w || this.back.height !== h) { this.back?.dispose(); this.back = new THREE.WebGLRenderTarget(w, h, { type: main.texture.type, format: main.texture.format as THREE.PixelFormat, depthBuffer: false }); r.initRenderTarget(this.back) }
    const mine = (r.properties.get(this.back) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer; state.bindFramebuffer(gl.READ_FRAMEBUFFER, from); state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, mine); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); state.bindFramebuffer(gl.FRAMEBUFFER, from); this.u.tBack.value = this.back.texture; this.u.uPx.value.set(1 / w, 1 / h)
  }
  /** Once a picture, after the bikes were shown and the camera stands. k as in ride.show(). shutter: seconds. */
  show(k: number, camera: THREE.Camera = this.ctx.camera, shutter = 1 / 90) {
    const u = this.uniforms, s = this.sky, t = this.clock - (1 - k) * (this.step || 1 / 60); u.uT!.value = t; (u.uEye!.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld); (u.uSun!.value as THREE.Color).copy(s.sunLight); const near = s.haze.uRlNear.value, far = s.haze.uRlFar.value, c = (u.uSky!.value as THREE.Color).copy(far).lerp(near, 0.45), l0 = c.r * 0.25 + c.g * 0.65 + c.b * 0.1; c.lerp(COOL.setRGB(l0 * 0.98, l0, l0 * 1.06), 0.62); (u.uLow!.value as THREE.Color).copy(far).multiplyScalar(0.42); u.uDense!.value = (this.ctx.scene.fog as THREE.FogExp2 | null)?.density ?? 0
    const p = camera as THREE.PerspectiveCamera, high = this.ctx.renderer.canvas.height || 1080; this.tan.value = Math.tan((p.fov * Math.PI) / 360) / high * 2; this.puffs.send(); this.marks.send(); this.puff.visible = t < this.puffs.until; this.mark.visible = t < this.marks.until; this.sparks.show(t, this.tan.value, shutter, l0)
    for (const l of this.list) { const ride = l.ride; if (!ride || !l.flame) continue; ride.far = V.copy(ride.bike.object.position).distanceTo(u.uEye!.value as THREE.Vector3); const a = t - l.popAt, burn = a >= -0.02 && a < 0.075 ? l.pop * smooth(0.075, 0.03, a) : 0; l.flame.visible = burn > 0.03 && ride.far < 120; l.fire.x = burn; l.fire.z = t % 500; l.fire.w = 3.2 * l0 + 1.6
      if (l.heat) { const m = ride.move; l.hot.value = m.down.on ? 0 : clamp(0.35 + 0.65 * m.rpm) * smooth(9, 4, ride.far); l.heat.visible = l.hot.value > 0.05; const sl = clamp(m.v / 12); Q.copy(ride.bike.object.quaternion); V.set(-0.10, 0.325, -0.94).applyQuaternion(Q); l.back.set(-Math.sin(m.way), 0.12, -Math.cos(m.way)).multiplyScalar(sl).addScaledVector(V.add(W.set(0, 0.35, 0)), 1 - sl).normalize() } }
  }
  dispose() { this.object.removeFromParent(); for (const l of this.list) for (const m of [l.flame, l.heat]) if (m) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose() } for (const m of [this.puff, this.mark, this.sparks.mesh]) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } this.back?.dispose() }
}
