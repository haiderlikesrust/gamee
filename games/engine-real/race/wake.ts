import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { realLight } from '../light'
import { SLICES, type BoatMove } from './boatmove'

// What boats leave behind on the water: white churned lanes, two crests that run apart, the hollow behind the stern and the
// smooth dark water in the end. Nothing here is a simulation: every boat keeps the way it went, and the picture of the wake is
// drawn from that anew each time, seen from straight above, into three maps around the camera. So it is the same on every
// machine and at every frame rate, a film can start anywhere, and eight boats cost hardly more than one.
//
//   const wake = new WakeField(ctx);  water(ctx, { ..., open: true, wake });
//   each step of the game: wake.follow(i, move);  after a reset: wake.lift(i);  the water draws the maps by itself.

/** Metres a side of the maps. */ export const WAKE_SIZES = [110, 460, 2400] as const
/** Seconds until nothing is left. */ export const WAKE_LIFE = 31
const S = 1024, GAP = 1.25, HULL = 3
const HEAD = 'precision highp float; precision highp int; precision highp sampler2D;'

const noise = /* glsl */ `
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n1(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + 1.), f.x), f.y); }
float sq(float x){ return x * x; }`
const TRAIL_VERT = /* glsl */ `${HEAD}
in vec3 position; uniform sampler2D tPath; uniform float uHead[BOATS], uNow; uniform vec4 uAt; out vec2 vSide; out vec4 vWay; out vec3 vPlace; out float vDig;
void main(){
  int row = gl_InstanceID * 3, i = (int(uHead[gl_InstanceID]) - int(position.x) + ${S * 2}) % ${S}; vec4 a = texelFetch(tPath, ivec2(i, row), 0), b = texelFetch(tPath, ivec2(i, row + 1), 0); vDig = texelFetch(tPath, ivec2(i, row + 2), 0).r;
  float age = uNow - b.x, wide = 5. + min(3.1 * max(age, 0.), 42.), d = position.y * wide; vec2 p = a.xy + vec2(cos(a.z), -sin(a.z)) * d;
  // Inside a bend the strips would lie on each other: there they count less.
  vSide = vec2(d, clamp(1. - a.w * d, 0., 1.)); vWay = vec4(age, b.yzw); vPlace = vec3(p, 0.); gl_Position = vec4((p - uAt.xy) * uAt.z * 2., 0., b.x < -1e5 || age > ${WAKE_LIFE}. || age < -1. ? 2e9 : 1.);
  if (b.x < -1e5 || age > ${WAKE_LIFE}.) gl_Position = vec4(3., 3., 0., 1.);
}`
const TRAIL_FRAG = /* glsl */ `${HEAD}
in vec2 vSide; in vec4 vWay; in vec3 vPlace; in float vDig; out vec4 o; uniform vec4 uAt;${noise}
void main(){
  float t = max(vWay.x, 0.), s = vWay.y, P = clamp(vWay.z, 0., 1.5), V = vWay.w, d = vSide.x, x = abs(d), back = t * V; if (P <= .001) discard; vec2 q = vPlace.xy;
  // It begins under the stern: there the hull still makes the shape of the water, and out of the hollow behind it the waves have to rise first. dig: how deep the stern stood in it, 0 in flight.
  float dig = clamp(vDig, 0., 1.4), begun = smoothstep(.3, 4.2, back), sure = smoothstep(.0, 2.6, back);
  float big = n1(q / 5.3), mid = n1(q / 1.9 + 7.), sm = n1(q / .75 + 3.), way = n1(vec2(s / 7., d < 0. ? 3. : 9.)), way2 = n1(vec2(s / 2.6, d < 0. ? 13. : 19.)), fade = smoothstep(${WAKE_LIFE}., 21., t);
  // The lane the hull and the propellers have churned up.
  float b = (1.75 + .8 * smoothstep(0., .45, t) + 1.15 * sqrt(t)) * (.72 + .3 * big + .26 * mid), core = smoothstep(b, b * .5, x), old = exp(-t / 2.6);
  // Between creeping and planing it digs a hole and pushes its highest waves.
  float hump = smoothstep(3., 7., V) * smoothstep(19., 11., V);
  float cov = mix(.45, 1., sure) * core * (1.05 * old + .62 * exp(-t / 12.) * (.35 + 1.1 * big)) * (1. + .9 * hump * old);
  // Where the spray has come down again: a thin torn band on either side.
  float f0 = 3.1 + 1.5 * sqrt(t); cov += .62 * exp(-sq((x - f0) / (1.1 + .3 * sqrt(t)))) * exp(-t / 3.8) * (.25 + 1.1 * mid) * smoothstep(12., 26., V) * begun;
  // Two crests run apart and drag shorter ones behind them. They break while they are steep, then in pieces, then no more.
  float c = 2.15 + 2.75 * t - .012 * t * t, w = .5 + .11 * t, u = x - c + ((mid - .5) * 1.1 + (sm - .5) * .45) * smoothstep(1., 6., back) * (1. + .25 * t), A = (.34 * smoothstep(3., 16., V) + .42 * hump) * P * dig * begun * mix(1., .55 + .9 * mid, smoothstep(1., 6., back)) * pow(1. + 1.1 * t, -.55) * mix(1., .25 + 1.5 * way, smoothstep(1.5, 6., t));
  float crest = exp(-sq(u / (u > 0. ? w * .72 : w))), h = A * (crest - .5 * exp(-sq((u + 1.9 * w) / w)) + .55 * exp(-sq((u + 3.7 * w) / (w * 1.1))) - .3 * exp(-sq((u + 5.6 * w) / (w * 1.2))) + .3 * exp(-sq((u + 7.5 * w) / (w * 1.3))));
  cov += begun * (.95 + .5 * hump) * exp(-sq((u - .05) / (.34 + .09 * t))) * exp(-t / 2.4) * (.2 + 1.25 * way2) + .4 * exp(-sq((u + .3) / (.5 + .12 * t))) * exp(-t / 7.) * smoothstep(.55, .8, way);
  // A hollow right behind the stern, and the hump where it closes.
  h += P * dig * (smoothstep(9., 22., V) + 1.5 * hump) * smoothstep(-.2, 1.1, back) * (-.42 * exp(-sq(x / 1.75)) * smoothstep(9., 1., back) + .30 * exp(-sq((back - 12.5) / 4.5)) * exp(-sq(x / 1.9)) - .1 * exp(-sq((back - 24.) / 6.)) * exp(-sq(x / 3.)));
  h += ((mid - .5) * .20 + (sm - .5) * .16 + (n1(q / .31) - .5) * .09) * mix(.4, 1., sure) * core * exp(-t / 2.2) * smoothstep(5., 20., V);
  float calm = smoothstep(b * 1.5, b * .8, x) * exp(-t / 17.) * smoothstep(.2, 2., t), k = fade * vSide.y * min(1., P * 1.4);
  o = vec4(h * fade * vSide.y, cov * k, cov * k * old, calm * k);
}`
const HULL_VERT = /* glsl */ `${HEAD}
in vec3 position; uniform vec4 uHull[BOATS * ${HULL}], uAt; out vec2 vP; out vec2 vQ; flat out vec4 vB; flat out vec4 vC; flat out float vV;
void main(){ vec4 a = uHull[gl_InstanceID * ${HULL}]; vB = uHull[gl_InstanceID * ${HULL} + 1]; vC = uHull[gl_InstanceID * ${HULL} + 2]; vV = a.w; vec2 l = vec2(position.x * 9., mix(-10., 11., position.y * .5 + .5)); vP = l; float s = sin(a.z), c = cos(a.z); vec2 p = a.xy + vec2(c * l.x + s * l.y, -s * l.x + c * l.y); vQ = p; gl_Position = vec4((p - uAt.xy) * uAt.z * 2., 0., 1.); if (vC.x < .001) gl_Position = vec4(3., 3., 0., 1.); }`
const HULL_FRAG = /* glsl */ `${HEAD}
in vec2 vP; in vec2 vQ; flat in vec4 vB; flat in vec4 vC; flat in float vV; out vec4 o; uniform float uNow;${noise}
void main(){
  // vB: where the keel comes into the water, how fast the wet part widens aft, how hard each side works. vC.x: how much of it is in the water.
  float ze = vB.x, l = vP.y, x = abs(vP.x), aft = ze - l, str = (vP.x > 0. ? vB.z : vB.w) * vC.x, r = clamp(aft * vB.y, 0., 1.9), u = x - r, stern = smoothstep(-10.2, -6.6, l), in1 = smoothstep(-.4, 1., aft);
  float n = n1(vec2(x * 1.4, l * .5 + uNow * vV * .5)), m = n1(vQ / 1.1), f = n1(vQ / .42 + 5.);
  float h = str * in1 * stern * (.26 * exp(-(u - .3) * (u - .3) / .2) - .10 * exp(-(u - 1.6) * (u - 1.6) / .9)) ; float foot = str * exp(-(l - ze - .15) * (l - ze - .15) / 1.5 - x * x / .8); h += .25 * foot; // The keel pushes the water up where it goes in: boat and sea touch there.
  h += ((m - .5) * .16 + (n1(vQ / .34) - .5) * .08) * str * in1 * stern * smoothstep(1.4, .2, u);
  // Under way but not yet planing: one steep wave at each side from the middle of the hull aft.
  float hump = smoothstep(3., 7., vV) * smoothstep(19., 11., vV) * vC.x, a2 = 2.4 - l, w2 = .5 + .05 * a2, u2 = x - 1.75 - .20 * a2, on2 = smoothstep(-.5, 3.5, a2) * smoothstep(-9.9, -8., l); h += hump * on2 * (.52 * exp(-u2 * u2 / (w2 * w2) * (u2 > 0. ? 1.8 : .8)) - .16 * exp(-(u2 - 1.9) * (u2 - 1.9)));
  float wide = .35 + .20 * max(aft, 0.), cov = str * in1 * stern * (1.15 * smoothstep(wide * 1.1, wide * .1, u) + .5 * smoothstep(wide * 2.4, wide * .6, u) * (.2 + n + .5 * f - .4));
  cov += 1.05 * foot * (.45 + .8 * m); cov += hump * on2 * (1.0 * exp(-(u2 + .1) * (u2 + .1) / .22) * (.35 + n) + .55 * smoothstep(.2, -.5, u2) * (.2 + n));
  o = vec4(h, max(cov, 0.), max(cov, 0.), 0.);
}`
/** Foam as a field of numbers: where it is above 1 minus the cover there is foam. Little cover leaves threads, much leaves a sheet with holes. Every number is equally frequent, so the cover comes out as asked. */
const FOAM = /* glsl */ `${HEAD} out vec4 o;
vec2 g2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
vec2 cells(vec2 u, float n){ u *= n; vec2 i = floor(u), f = u - i; float a = 9., b = 9.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 g = vec2(x, y), c = g + g2(mod(i + g, n) + n * 1.7) - f; float d = dot(c, c); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return vec2(sqrt(a), sqrt(b) - sqrt(a)); }
float vn(vec2 u, float n){ u *= n; vec2 i = floor(u), f = u - i; f = f * f * (3. - 2. * f); return mix(mix(g2(mod(i, n) + n).x, g2(mod(i + vec2(1, 0), n) + n).x, f.x), mix(g2(mod(i + vec2(0, 1), n) + n).x, g2(mod(i + 1., n) + n).x, f.x), f.y); }
float fb(vec2 u, float n){ return vn(u, n) * .5 + vn(u, n * 2.) * .27 + vn(u, n * 4.) * .15 + vn(u, n * 8.) * .08; }
void main(){
  vec2 u = gl_FragCoord.xy / 1024.; vec2 w = u + (vec2(fb(u, 6.), fb(u + .37, 6.)) - .5) * .11 + (vec2(fb(u + .7, 24.), fb(u + .11, 24.)) - .5) * .028;
  vec2 a = cells(w, 7.), b = cells(w + .3, 17.), c = cells(w + .6, 43.); float web = 1. - smoothstep(0., .34, a.y), web2 = 1. - smoothstep(0., .4, b.y), web3 = 1. - smoothstep(0., .5, c.y), patches = fb(u + .21, 4.);
  float v = web * .36 + web2 * .30 + web3 * .15 + (patches - .5) * .85 + (fb(u, 32.) - .5) * .55 + (vn(u, 256.) - .5) * .14;
  o = vec4(clamp(v * .5 + .25, 0., 1.), vn(u, 380.) * .5 + (1. - smoothstep(.1, .5, cells(w, 120.).x)) * .5, 0., 1.);
}`
const EVEN = /* glsl */ `${HEAD} out vec4 o; uniform sampler2D t, uEven; float at(ivec2 p){ p = ivec2(mod(vec2(p), 1024.)); return texture(uEven, vec2(texelFetch(t, p, 0).r, .5)).r; }
void main(){ ivec2 p = ivec2(gl_FragCoord.xy); float v = at(p); vec2 g = vec2(0.); for (int k = 1; k < 4; k++) g += vec2(at(p + ivec2(k * 2, 0)) - at(p - ivec2(k * 2, 0)), at(p + ivec2(0, k * 2)) - at(p - ivec2(0, k * 2))); o = vec4(v, texelFetch(t, p, 0).g, clamp(g * .33 + .5, 0., 1.)); }`

const QUAD = 'in vec3 position; void main(){ gl_Position = vec4(position, 1.); }'
const plainPass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending })
let foam: THREE.WebGLRenderTarget | null = null
/** Made once a page, on the graphics card. Red the field, green bubbles, blue and alpha its slopes. */
export function foamMap(r: THREE.WebGLRenderer): THREE.Texture {
  if (foam) return foam.texture
  const n = 1024, a = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false }), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); foam = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 })
  const s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), m = plainPass(FOAM), q = new THREE.Mesh(g, m as THREE.Material), was = r.getRenderTarget(), auto = r.autoClear; q.frustumCulled = false; s.add(q); r.autoClear = false; r.setRenderTarget(a); r.render(s, cam)
  const px = new Uint8Array(256 * 256 * 4), count = new Float64Array(256); for (const [x, y] of [[0, 0], [600, 100], [300, 700]] as const) { r.readRenderTargetPixels(a, x, y, 256, 256, px); for (let i = 0; i < px.length; i += 4) count[px[i]!]!++ }
  const table = new Uint8Array(256 * 4); let sum = 0; const all = count.reduce((p, c) => p + c, 0); for (let i = 0; i < 256; i++) { sum += count[i]!; table[i * 4] = Math.round((255 * (sum - count[i]! / 2)) / all) } const even = new THREE.DataTexture(table, 256, 1); even.minFilter = even.magFilter = THREE.LinearFilter; even.needsUpdate = true
  const e = plainPass(EVEN, { t: { value: a.texture }, uEven: { value: even } }); q.material = e; r.setRenderTarget(foam); r.render(s, cam); r.setRenderTarget(was); r.autoClear = auto; for (const x of [a, g, m, e, even]) x.dispose(); return foam.texture
}

/** For the shader of the water. wakeOf(place) gives height in metres, cover with foam, cover with fresh foam, and how smooth the ripples are rubbed. */
export const WAKE_GLSL = /* glsl */ `
uniform highp sampler2DArray tWake; uniform vec4 uWakeAt[3]; uniform sampler2D tFoam;
vec4 wakeIn(vec2 q, int l, out float k){ vec2 u = (q - uWakeAt[l].xy) * uWakeAt[l].z + .5, e = min(u, 1. - u); k = smoothstep(.0, .06, min(e.x, e.y)); return k > 0. ? textureLod(tWake, vec3(u, float(l)), 0.) : vec4(0.); }
vec4 wakeOf(vec2 q){ vec4 r = vec4(0.); float k; for (int l = 2; l >= 0; l--) { vec4 v = wakeIn(q, l, k); r = mix(r, v, k); } return r; }
float wakeH(vec2 q){ return wakeOf(q).x; }`

/** What the water asks of it. */
export interface WaterWake { uniforms: Record<string, THREE.IUniform>; /** Once a picture, before the sea is drawn. t: clock of the sea. */ draw(r: THREE.WebGLRenderer, t: number, eye: THREE.Vector3): void; /** Where the sea needs its finest mesh: place and heading of one boat. */ readonly hero: { x: number; z: number; yaw: number; on: boolean } }

export class WakeField implements WaterWake {
  readonly target: THREE.WebGLArrayRenderTarget; readonly uniforms: Record<string, THREE.IUniform>; readonly hero = { x: 0, z: 0, yaw: 0, on: false }
  private readonly data: Float32Array; private readonly path: THREE.DataTexture; private readonly heads: number[]; private readonly run: Float64Array; private readonly last: Float64Array; private readonly hulls: THREE.Vector4[]; private readonly at = [0, 1, 2].map(() => new THREE.Vector4())
  private readonly stage = new THREE.Scene(); private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private readonly m: THREE.RawShaderMaterial[]; private readonly shapes: THREE.InstancedBufferGeometry[]; private readonly u: Record<string, THREE.IUniform>; private readonly n: number
  private whole = true; /** How white the lane is and how the way bends, without the twitching. */ private readonly even: Float64Array; /** How deep the stern stands in the water. */ private readonly dig: Float64Array
  /** Boats near the camera look best with the first one on the finest map: by default boat 0. */ first = 0
  constructor(ctx: Ctx, readonly boats = 8) {
    const n = (this.n = ctx.renderer.quality === 2 ? 1024 : ctx.renderer.quality === 1 ? 768 : 384); this.data = new Float32Array(S * 4 * 3 * boats).fill(-1e6); this.path = new THREE.DataTexture(this.data, S, 3 * boats, THREE.RGBAFormat, THREE.FloatType); this.path.needsUpdate = true; this.path.onUpdate = () => { this.whole = false }
    this.target = new THREE.WebGLArrayRenderTarget(n, n, 3, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false })
    this.heads = new Array(boats).fill(0); this.run = new Float64Array(boats); this.last = new Float64Array(boats * 2).fill(1e9); this.even = new Float64Array(boats * 2); this.dig = new Float64Array(boats); this.hulls = Array.from({ length: boats * HULL }, () => new THREE.Vector4())
    this.uniforms = { tWake: { value: this.target.texture }, uWakeAt: { value: this.at }, tFoam: { value: foamMap(ctx.renderer.three) }, uRlSunL: { value: realLight(ctx).sky.sunLight } }
    this.u = { tPath: { value: this.path }, uHead: { value: this.heads }, uNow: { value: 0 }, uAt: { value: new THREE.Vector4() }, uHull: { value: this.hulls } }
    const add = (vertexShader: string, fragmentShader: string) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: this.u, defines: { BOATS: boats }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor })
    this.m = [add(TRAIL_VERT, TRAIL_FRAG), add(HULL_VERT, HULL_FRAG)]
    const strip = new THREE.InstancedBufferGeometry(), p: number[] = [], ix: number[] = []; for (let j = 0; j < S; j++) { for (const s of [-1, 0, 1]) p.push(j, s, 0); if (j < S - 1) for (const k of [0, 1]) { const a = j * 3 + k; ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3) } } strip.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); strip.setIndex(ix); strip.instanceCount = boats
    const quad = new THREE.InstancedBufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]); quad.instanceCount = boats; this.shapes = [strip, quad]
    for (const [i, g] of this.shapes.entries()) { const x = new THREE.Mesh(g, this.m[i]); x.frustumCulled = false; x.renderOrder = i; this.stage.add(x) } this.stage.matrixWorldAutoUpdate = false
  }
  private put(i: number, k: number, x: number, z: number, yaw: number, bend: number, t: number, power: number, speed: number) {
    const D = this.data, a = (i * 3 * S + k) * 4, b = a + S * 4, c = b + S * 4; D[a] = x; D[a + 1] = z; D[a + 2] = yaw; D[a + 3] = bend; D[b] = t; D[b + 1] = this.run[i]!; D[b + 2] = power; D[b + 3] = speed; D[c] = this.dig[i]!; if (!this.whole) { this.path.addUpdateRange(c, 4); this.path.addUpdateRange(a, 4); this.path.addUpdateRange(b, 4) }
  }
  /** Once each step of the game, with the state after it. */
  follow(i: number, m: BoatMove) {
    const v = Math.hypot(m.vx, m.vz), way = v > 2 ? Math.atan2(m.vx, m.vz) : m.yaw, x = m.x - Math.sin(m.yaw) * 6.3, z = m.z - Math.cos(m.yaw) * 6.3, aft = (m.deep[SLICES - 1]! + m.deep[2 * SLICES - 1]!) / 2, stern = Math.min(1, Math.max(0, aft * 4.8)), now = stern * Math.min(1, v / 14) * (0.75 + 0.25 * m.rpm) + 0.25 * Math.min(1.5, m.slam) * stern, E = this.even
    // What the hull throws up on one crest rains down behind it: the lane never ends with an edge, not even under a jump.
    E[i * 2]! += (now - E[i * 2]!) * (now > E[i * 2]! ? 0.16 : 0.045); const power = Math.max(E[i * 2]!, 0.3 * Math.min(1, v / 14) * (m.air > 0 ? 0.5 : 1))
    { const to = Math.min(1.4, Math.max(0, aft * 2.4 + 0.12)); this.dig[i]! += (to - this.dig[i]!) * 0.35 }
    const dx = x - this.last[i * 2]!, dz = z - this.last[i * 2 + 1]!, d = Math.hypot(dx, dz); if (d > 60) { this.lift(i); this.last[i * 2] = x; this.last[i * 2 + 1] = z; return }
    // The newest place follows the stern, and stays behind as soon as the next one is due.
    const h = this.heads[i]!, bend = (E[i * 2 + 1]! += ((v > 4 ? Math.max(-0.045, Math.min(0.045, m.wy / v)) : 0) - E[i * 2 + 1]!) * 0.05); this.run[i]! += d; this.last[i * 2] = x; this.last[i * 2 + 1] = z; this.put(i, h, x, z, way, bend, m.clock, power, v)
    const old = (h - 1 + S) % S, o = (i * 3 * S + old) * 4, D = this.data; if (Math.hypot(x - D[o]!, z - D[o + 1]!) > GAP || D[o]! < -1e5) { const n = (this.heads[i] = (h + 1) % S); this.put(i, n, x, z, way, bend, m.clock, power, v) } this.path.needsUpdate = true
    // Where the hull itself meets the sea.
    let first = -1; for (let k = 0; k < SLICES && first < 0; k++) if (m.deep[k]! + m.deep[k + SLICES]! > 0.04) first = k
    const H = this.hulls, j = i * HULL; H[j]!.set(m.x, m.z, m.yaw, m.speed); if (first < 0) { H[j + 2]!.x = 0; H[j + 1]!.z *= 0.9; H[j + 1]!.w *= 0.9; return }
    const long = m.at[0]! - m.at[1]!, half = (k: number) => Math.min(m.half[k]!, (Math.max(m.deep[k]!, 0) + Math.max(m.deep[k + SLICES]!, 0)) * 0.5 * 1.9), ze = m.at[first]! + long * 0.5, far = Math.min(SLICES - 1, first + 5), work = (s: number) => { let p = 0; for (let k = first; k < SLICES; k++) p += Math.max(0, m.entry[k + s]!) * (m.wide[k + s]! > 0 ? 1 : 0); return Math.min(1.5, p * 0.075) }
    // White water needs a moment to come, and a longer one to go.
    const soft = (was: number, now: number) => was + (now - was) * (now > was ? 0.14 : 0.1)
    H[j + 1]!.set(ze, Math.max(0.08, half(far) / Math.max(1, ze - m.at[far]!)), soft(H[j + 1]!.z, work(0)), soft(H[j + 1]!.w, work(SLICES))); H[j + 2]!.set(Math.min(1, v / 9), 0, 0, 0)
    if (i === this.first) { this.hero.x = m.x; this.hero.z = m.z; this.hero.yaw = m.yaw; this.hero.on = true }
  }
  /** The boat was put somewhere else: its wake ends here and starts anew. */
  lift(i: number) { const h = this.heads[i]!; for (const k of [(h + 1) % S, (h + 2) % S]) this.put(i, k, 0, 0, 0, 0, -1e6, 0, 0); this.heads[i] = (h + 3) % S; this.put(i, this.heads[i]!, 0, 0, 0, 0, -1e6, 0, 0); this.last[i * 2] = 1e9; this.path.needsUpdate = true }
  /** Takes all wakes away. */
  clear() { this.path.clearUpdateRanges(); this.whole = true; this.data.fill(-1e6); this.last.fill(1e9); for (const h of this.hulls) h.set(0, 0, 0, 0); this.path.needsUpdate = true }
  draw(r: THREE.WebGLRenderer, t: number, eye: THREE.Vector3) {
    // The finest map lies around the boat, or around the camera when that is far from it; the others around the camera and toward the boat.
    const { hero, n } = this, was = r.getRenderTarget(), auto = r.autoClear, face = r.getActiveCubeFace(), sh = r.shadowMap.autoUpdate, due = r.shadowMap.needsUpdate; COLOR.copy(r.getClearColor(COLOR)); const alpha = r.getClearAlpha()
    r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false; r.setClearColor(0, 0); r.autoClear = true; this.u.uNow!.value = t
    for (let l = 0; l < 3; l++) { const size = WAKE_SIZES[l]!, back = l === 0 ? 34 : l === 1 ? 130 : 420, far = Math.hypot(eye.x - hero.x, eye.z - hero.z) < size * 4 || l === 2, X = hero.on && far ? hero.x - Math.sin(hero.yaw) * back : eye.x, Z = hero.on && far ? hero.z - Math.cos(hero.yaw) * back : eye.z, g = size / n; this.at[l]!.set(Math.round(X / g) * g, Math.round(Z / g) * g, 1 / size, g); this.u.uAt!.value.copy(this.at[l]!); for (const k of this.m) k.uniformsNeedUpdate = true; r.setRenderTarget(this.target, l); r.render(this.stage, this.cam) }
    r.setRenderTarget(was, face); r.setClearColor(COLOR, alpha); r.autoClear = auto; r.shadowMap.autoUpdate = sh; r.shadowMap.needsUpdate = due
  }
  dispose() { this.target.dispose(); this.path.dispose(); for (const x of [...this.m, ...this.shapes]) x.dispose() }
}
const COLOR = new THREE.Color()
