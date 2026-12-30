import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import type { RealSky } from '../sky'
import { realLight } from '../light'
import { SLICES, type BoatMove } from './boatmove'

// Water thrown up by boats. The hull itself says where: every slice of it that goes into the water shoots water out along
// its bottom, twice as fast as its wet edge widens, and a slam does that all along the bow at once. Each step of the game
// writes down where, how hard and which way. Everything else happens on the graphics card without any memory: a drop is born
// at a moment of its own, reads what the hull did then, and flies. So it looks the same at every frame rate and on every
// screen, and the processor only fills in one line of a table.
//
//   const spray = new Spray(ctx);  spray.wind.set(...)
//   each step of the game: spray.follow(i, move);  once a picture: spray.update(clock of the sea);  after a reset: spray.lift(i)

const ROWS = 256, HZ = 60, COLS = 32, W = COLS * 2, /** Slices of the left, of the right, two drives, two corners of the stern. */ DRIVE = SLICES * 2, CORNER = DRIVE + 2, /** Where the keel cuts the sea, thrown to either side. */ STEM = CORNER + 2
/** Drops, clouds of mist, for the own boat and for each other one, from the weakest quality to the strongest. */
const MANY = [[[2400, 220], [800, 80]], [[9000, 520], [2200, 200]], [[42000, 1700], [7000, 420]]] as const

const COMMON = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tLog; uniform float uT, uRow, uG, uShut, uTan, uBig, uSea; uniform vec3 uWind, uEye, uEyeV, uSunV; uniform mat4 uHull, viewMatrix, projectionMatrix;
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec4 h41(float p){ vec4 q = fract(vec4(p) * vec4(.1031, .1030, .0973, .1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
/** What the hull did in column c at the time t: place and strength, and which way. */
void told(float c, float t, out vec4 a, out vec4 b){
  float f = t * ${HZ}.; int r0 = int(floor(f)), i = int(c + .5) * 2; ivec2 p = ivec2(i, int(uRow) * ${ROWS}); vec4 a0 = texelFetch(tLog, p + ivec2(0, r0 & ${ROWS - 1}), 0), b0 = texelFetch(tLog, p + ivec2(1, r0 & ${ROWS - 1}), 0), a1 = texelFetch(tLog, p + ivec2(0, (r0 + 1) & ${ROWS - 1}), 0), b1 = texelFetch(tLog, p + ivec2(1, (r0 + 1) & ${ROWS - 1}), 0);
  bool ok0 = abs(b0.w - t) < .035, ok1 = abs(b1.w - t) < .035; if (!ok1) { a1 = a0; b1 = b0; } if (!ok0) { a0 = a1; b0 = b1; }
  // The place runs on with the boat between two steps.
  float k = ok0 && ok1 ? clamp(f - floor(f), 0., 1.) : 0.; a = mix(a0, a1, k); b = mix(b0, b1, k); if (!ok0 && !ok1) a.w = 0.;
}
/** 0 to 1, a few times a second: a propeller does not throw evenly. */
float puffs(float t){ float i = floor(t), f = t - i; f = f * f * (3. - 2. * f); return mix(h11(i), h11(i + 1.), f); }
/** Flight with drag: tau is how many seconds the air needs to take a drop along. */
vec3 fly(vec3 p, vec3 v, float s, float tau, out vec3 now){ float e = exp(-s / tau); vec3 w = uWind - vec3(0., uG * tau, 0.); now = w + (v - w) * e; return p + w * s + (v - w) * tau * (1. - e); }
/** How much sun gets past the hull: an egg around it. */
float sunAt(vec3 p){ vec3 o = (uHull * vec4(p, 1.)).xyz, d = (uHull * vec4(uSunV, 0.)).xyz; float a = dot(d, d), k = max(0., -dot(o, d) / a); vec3 c = o + d * k; return mix(1., smoothstep(.62, 1.15, length(c)), smoothstep(0., .02, k)); }`
const LIGHT = /* glsl */ `
uniform vec3 uSun, uSky, uFog; uniform float uFogK;
/** Light thrown on by drops, and in the shade of the hull what comes through the cloud from its bright side and up from the white water: most of it goes straight on, so spray before the sun burns white and gold, and with the sun behind you it is plain white. */
vec3 lit(vec3 ray, float sun, float thick, float up){ float c = dot(ray, uSunV), f = .5 + .5 * c, ahead = pow(f, 7.) * 1.7 + pow(f, 40.) * 3.2; return uSky * (.62 + .38 * up) + uSun * .3183 * sun * (.34 + .30 * (1. - thick) + ahead * mix(1., .42, thick)) + uSun * vec3(1., .93, .84) * .3183 * .46 * (1. - .6 * sun); }
vec3 hazed(vec3 c, float d){ return mix(c, uFog, 1. - exp(-pow(uFogK * d, 2.))); }`

const BIT_VERT = /* glsl */ `${COMMON}
in vec3 position; out vec2 vQ; flat out vec4 vCell; out vec4 vA; out vec3 vP; flat out vec2 vL;
void main(){
  float id = float(gl_InstanceID) + uRow * 7919., many = float(gl_InstanceID); vec4 r = h41(id + .5); gl_Position = vec4(3., 3., 0., 1.); vQ = position.xy; vA = vec4(0.); vP = vec3(0.); vCell = vec4(0.); vL = vec2(1., 0.);
  bool tail = r.z < TAIL, stem = !tail && r.z < TAIL + STEMS;
  // What the propellers throw up is gone after some boat lengths: the wake behind it is to be seen.
  #ifdef MIST
  float life = tail ? mix(.40, .95, r.x * r.x) : mix(.8, 1.7, r.x * r.x);
  #else
  float life = tail ? mix(.45, 1.15, r.x * r.x) : mix(.5, 1.5, r.x * r.x);
  #endif
  float n = floor(uT / life + r.y), born = (n - r.y) * life, s = uT - born, k = s / life; if (born < 0.) return;
  vec4 q = h41(id * 1.37 + n * 17.3), w = h41(id * 2.11 + n * 5.7), a, b; float c, burst = 1., slope = 0.;
  if (tail) { c = ${DRIVE}. + floor(q.x * 2.); if (q.y < .14) c += 2.; told(c, born, a, b); burst = puffs(born * 6.5 + c * 17.3); slope = puffs(born * 6.5 + c * 17.3 + .3) - puffs(born * 6.5 + c * 17.3 - .3); }
  else if (stem) { told(${STEM}. + floor(q.x * 2.), born, a, b); a.xyz += (w.zxy - .5) * vec3(.5, .15, .5); }
  else {
    // Of three places the one that works hardest: few drops are wasted on dry parts of the hull.
    vec4 a2, b2; c = floor(q.x * ${SLICES * 2}.); told(c, born, a, b); for (int i = 0; i < 2; i++) { float c2 = floor((i == 0 ? q.y : q.z) * ${SLICES * 2}.); told(c2, born, a2, b2); if (a2.w > a.w) { a = a2; b = b2; c = c2; } }
    // Between two slices.
    float up = mod(c, ${SLICES}.); if (up < ${SLICES - 1}.) { told(c + 1., born, a2, b2); if (a2.w > .01) { a = mix(a, a2, w.x); b = mix(b, b2, w.x); } }
  }
  if (stem) burst = mix(.55, 1.35, puffs(born * 9. + c * 5.1));
  else if (!tail) { // The sheets beside the hull come in gusts too, wave by wave from the bow aft, and between them one sees the wake.
    float g1 = born * 7.5 + floor(c / ${SLICES}.) * 31.7 + mod(c, ${SLICES}.) * .22; burst = puffs(g1); slope = puffs(g1 + .3) - puffs(g1 - .3); }
  if (a.w < .012 + .05 * w.y) return;
  float st = min(a.w, 1.6), sp = length(b.xyz); vec3 v = b.xyz, rnd = normalize(w.xyz - .5 + 1e-4);
  // Most of it is slow and stays low, a little flies far.
  float pace = tail ? mix(.30, 1.12, pow(q.w, .8)) : mix(.22, 1.18, pow(q.w, 1.25)); bool drip = b.y < 0., root = !tail && !stem && !drip && r.w < ROOT; if (root) { pace = mix(.12, .42, q.w); } if (drip) { pace = mix(.7, 1., q.w); rnd *= .15; } vec3 mean = v * .7; float alpha0 = 1., high = 0.;
  if (stem) { // The keel cuts into a wave and pushes a fan before it: part of it runs ahead of the bow and is then overtaken, the rest falls beside the hull.
    vec3 ahead = normalize(vec3(uHull[0].z, 0., uHull[2].z)); float al = dot(v, ahead); vec3 side = v - ahead * al; float e = q.w * q.w, sl = length(side);
    float first = step(.42, q.x * 2. - floor(q.x * 2.)); v = ahead * al * mix(mix(.80, 1.12, q.w), mix(1.12, 1.72, e), first) + side * mix(.15, 1.1, pow(w.x, .8)) * mix(vec3(.9, .55, .9), vec3(.62, 1., .62), first) + rnd * (sl * .26 + al * .03); v.y += w.w * w.w * sl * mix(.05, .30, first); alpha0 = mix(1.05, 2.5, first);
    // Some of the finest drops go up high. Before the hull they are hardly seen, over the deck from the other side they stand in the light.
    if (h11(id * .713 + n) < .16) { v.y += (2.2 + 3.6 * w.w); v.xz *= .8; alpha0 = .75; high = 1.; } }
  else v = v * pace + rnd * sp * (tail ? .075 : .11 + .05 * w.w) + vec3(0., drip ? 0. : (w.w * w.w * (tail ? .10 : .085) - .03) * sp, 0.);
  #ifdef MIST
  float tau = tail ? mix(.45, .9, w.x) : mix(.22, .5, w.x), size = (tail ? .50 : stem ? .46 : root ? .36 : .42) * mix(.7, 1.3, w.y) * (.55 + .5 * st) * (1. + (tail ? 1.7 : 2.6) * pow(k, .7)), alpha = (drip ? .34 : tail ? .24 : stem ? .80 : root ? .62 : .30) * min(1., st * 1.3) * smoothstep(0., .08, k) * pow(1. - k, 1.4);
  #else
  float tau = tail ? mix(.55, 1.7, w.x) : mix(.28, 1.6, w.x * w.x), size = (tail ? .26 : stem ? .25 : drip ? .17 : root ? .27 : .19) * mix(.6, 1.5, w.y * w.y) * (.5 + .65 * st) * (1. + (tail ? 1.9 : 1.1) * pow(k, .75)), alpha = (tail ? 1.05 : stem ? 1.15 : drip ? .95 : root ? .66 : .30) * min(1., st * (root ? 2.6 : 1.8)) * smoothstep(0., .04, k) * pow(1. - k, tail ? 1.2 : stem ? 1.35 : 2.1);
  #endif
  
  #ifdef MIST
  if (!tail) v.y *= stem ? .7 : .42;
  #endif
  vec3 now, p = fly(a.xyz, v, s, tau, now); float low = drip || b.y < 0. ? p.y - uSea + .1 : p.y - a.y + .35; if (low < -.25) return; alpha *= smoothstep(-.25, .15, low) * alpha0 * (stem ? smoothstep(.12, .62, burst) : tail ? mix(.03, 1.35, smoothstep(.42, .74, burst)) : mix(.12, 1., smoothstep(.25, .75, burst)));
  vec3 o1 = (uHull * vec4(p, 1.)).xyz, e1 = (uHull * vec4(uEye, 1.)).xyz, d1 = o1 - e1; float k1 = max(0., -dot(o1, d1) / dot(d1, d1));
  // Does the hull stand behind this drop, seen from the eye?
  float over = (1. - smoothstep(.88, 1.12, length((o1 + d1 * k1) * vec3(1., .62, .80)))) * smoothstep(0., .02, k1);
  // The sign on the stern quarter stays to be read: beside it the sheets lie lower.
  if (!tail) alpha *= 1. - .75 * over * smoothstep(-.32, -.5, (o1 + d1 * k1).z) * smoothstep(-.42, -.15, o1.y);
  #ifndef MIST
  // Single drops high in the air are hardly seen by an eye, and a lens shows them as breath.
  { float beyond = smoothstep(.15, .8, -o1.x * sign(e1.x)) * smoothstep(.5, 1.5, abs(e1.x)); 
  // Before the hull single drops high up would be specks of dust on the paint. Beside it they may stand in the air.
  if (drip || b.y < 0.) alpha *= 1. - over * smoothstep(-.35, .05, o1.y); else alpha *= mix(1., mix(stem ? .75 : .5, stem ? .03 : .10, over), stem ? smoothstep(mix(.45, .30, over), mix(2.3, 1.0, over), low) : smoothstep(.9, 2.6, low - (tail ? .9 : 0.))); if (high > .5) alpha *= beyond; }
  #else
  // Breath before the side windows would look like dirt on them.
  if (drip || b.y < 0.) alpha *= .45 * smoothstep(-.1, -.5, o1.y); else if (!tail) alpha *= 1. - .95 * smoothstep(.25, 1.0, low);
  #endif
  // A plume has a side toward the sun and one in its own shade.
  float body = 1.; if (!tail && !stem) body = mix(.35, 1.25, clamp(.42 + .45 * smoothstep(.2, 1.5, low) - slope * 1.6 * dot(normalize(vec3(uHull[0].z, 0., uHull[2].z)), uSunV), 0., 1.)); else { vec3 now2, off = p - fly(a.xyz, mean, s, tau, now2); float wide = .28 + 1.5 * s; vec3 n1 = off / wide - slope * 2.2 * normalize(vec3(uHull[0].z, 0., uHull[2].z)); float l1 = length(n1); body = mix(.55, .5 + .5 * dot(n1, uSunV) / max(l1, .01), smoothstep(.1, .7, l1)); body = mix(.02, 1.55, body); }
  vec4 e = viewMatrix * vec4(p, 1.); float z = -e.z; if (z < .5) return; alpha *= tail ? smoothstep(3., 13., z) : smoothstep(1.5, 8., z);
  #ifdef FEW
  // A weak phone has a twentieth of the drops: each has to be seen by itself.
  alpha = min(1., alpha * 2.6); size *= tail ? 1.5 : stem ? 1.7 : 1.25;
  #endif
  // Far away fewer and bigger ones stand for all.
  size *= uBig; float dot1 = z * uTan; if (size < dot1 * .8) { alpha *= size / (dot1 * .8); size = dot1 * .8; }
  vec3 go = (viewMatrix * vec4(now - uEyeV, 0.)).xyz * uShut; vec2 g = go.xy - e.xy / e.z * go.z; float l = length(g); vec2 ax = l > size * .15 ? g / l : vec2(cos(w.z * 6.28), sin(w.z * 6.28));
  float len = size + min(l, size * 5.) * .5; alpha *= mix(1., size / len, .85); e.xy += (ax * position.x * len + vec2(-ax.y, ax.x) * position.y * size);
  gl_Position = projectionMatrix * e; vCell = vec4(floor(q.z * 4.), floor(w.y * 4.), q.w, st); vP = p;
  #ifdef MIST
  low += (ax.y * position.x * len + ax.x * position.y * size) * viewMatrix[1].y; // height of this corner, so that a cloud thins out before it cuts into the sea
  #endif
  vA = vec4(alpha, sunAt(p) * body, low, k); vL = vec2(smoothstep(.12, .45, l / size), w.w);
}`
const BIT_FRAG = /* glsl */ `
precision highp float; precision highp sampler2D; in vec2 vQ; flat in vec4 vCell; in vec4 vA; in vec3 vP; flat in vec2 vL; out vec4 o; uniform sampler2D tBits, tLong; uniform vec3 uEye, uSunV;${LIGHT}
void main(){
  vec2 q = vQ * .5 + .5, u = (vCell.xy + clamp(q, .01, .99)) * .25; vec3 t = mix(texture(tBits, u).rgb, texture(tLong, u).rgb, vL.x); vec3 ray = vP - uEye; float d = length(ray); ray /= d;
  #ifdef MIST
  // Inside a cloud less light arrives than at its top and its rim.
  float a = t.b * vA.x * smoothstep(.12, .95, vA.z), thick = .35 + .4 * t.b, deep = mix(.42, 1., smoothstep(-.1, 2., vA.z)); vec3 c = lit(ray, vA.y * mix(.5, 1., t.g) * deep, thick, .7) * mix(.8, 1.05, deep);
  #else
  // The cluster spreads, the drops in it do not: seen close they get smaller with time.
  vec2 px = fwidth(u) * 1024.; float near = 1. - smoothstep(.8, 3.2, max(px.x, px.y)), stay = smoothstep(vA.w * 1.15 - .22, vA.w * 1.15 + .10, t.g), th = near * mix(.35, .86, smoothstep(.0, .5, vA.w)), core = smoothstep(th, th + mix(.5, .16, near), t.r), far = min(1., t.r * 2.9); float a = clamp(mix(mix(far, core, near), t.b * .8, smoothstep(.30, .95, vA.w) * .30 * (1. - .7 * near)), 0., 1.) * stay * vA.x; vec3 c = lit(ray, vA.y, .1, .6) * mix(.62, 1.45, t.g) * mix(.72, 1.08, smoothstep(0., 1.4, vA.z));
  #endif
  if (a < .003) discard; c = hazed(c, d); o = vec4(c * a, a);
}`
/** Sixteen small pictures: red drops, green how bright each is, blue mist. */
const BITS = /* glsl */ `precision highp float; out vec4 o; uniform sampler2D t; uniform float uLong;
vec4 h(float p){ vec4 q = fract(vec4(p) * vec4(.1031, .1030, .0973, .1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
void main(){ vec2 p = gl_FragCoord.xy / 256., c = floor(p), q = fract(p) * 2. - 1.; float id = c.x + c.y * 4., a = 0., g = .5; 
 for (int i = 0; i < 420; i++) { vec4 r = h(float(i) + id * 211.); float l = pow(r.x, .60) * .95; vec2 m = vec2(cos(r.y * 6.283), sin(r.y * 6.283)) * l; float s = mix(.007, .034, pow(r.z, 10.)); if (texture(t, (c * .31 + m * .42) * .8).r * .6 + texture(t, (c * .17 + m * .3) * .31).r * .4 < .50) continue; vec2 e1 = q - m; e1.x = max(abs(e1.x) - uLong * mix(.5, 1., r.y), 0.); float d = length(e1 * vec2(1., 1. + .5 * r.w)); float k = max(0., 1. - d / s); if (k > a) { a = k; g = r.w; } }
 float e = length(q), f = texture(t, (p + c * .31) * .33).r * .6 + texture(t, p * .9).r * .4; o = vec4(a * smoothstep(1., .9, e), mix(f, g, step(.02, a)), smoothstep(.95, .1, e + (f - .5) * 1.25) * smoothstep(.12, .8, f) * smoothstep(1., .75, e), 1.); }`

const P = new THREE.Vector3(), X = new THREE.Vector3(), clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
interface One { drops: THREE.Mesh; mist: THREE.Mesh; hull: THREE.Matrix4; most: readonly [number, number]; at: THREE.Vector3; seen: number; row: { value: number }; big: { value: number }; /** Height of the water under it. */ sea: { value: number }; m: THREE.Matrix4 }
export class Spray {
  readonly object = new THREE.Group(); /** Metres a second. */ readonly wind = new THREE.Vector3(1.2, 0, 2.2); /** Quality 0: few drops, therefore bigger ones. */ private readonly few: boolean; /** Seconds the camera stays open: longer streaks. */ shutter = 1 / 150
  private readonly log: Float32Array; private readonly table: THREE.DataTexture; private readonly list: One[] = []; private readonly u: Record<string, THREE.IUniform>; private readonly trash: { dispose(): void }[] = []; private readonly eye = new THREE.Vector3(); private last = NaN; /** The table goes over as a whole, not line by line. */ private whole = true; private readonly sky: RealSky
  /** Of each boat: how hard the stem throws, and when each slice was last in the water. */ private readonly stem: Float64Array; private readonly keelAt: Uint8Array; private readonly wetAt: Float64Array; /** How far the propellers have worked themselves in again after a flight. */ private readonly digs: Float64Array
  constructor(private readonly ctx: Ctx, foam: THREE.Texture, readonly boats = 8) {
    this.stem = new Float64Array(boats * 2); this.digs = new Float64Array(boats).fill(1); this.keelAt = new Uint8Array(boats * 2).fill(5); this.wetAt = new Float64Array(boats * (CORNER + 2)).fill(-9); this.sky = realLight(ctx).sky; this.log = new Float32Array(W * 4 * ROWS * boats).fill(0); for (let i = 7; i < this.log.length; i += 8) this.log[i] = -1e6
    this.table = new THREE.DataTexture(this.log, W, ROWS * boats, THREE.RGBAFormat, THREE.FloatType); this.table.needsUpdate = true; this.table.onUpdate = () => { this.whole = false }
    this.u = { tLog: { value: this.table }, uT: { value: 0 }, uG: { value: 9.81 }, uShut: { value: 0.004 }, uTan: { value: 0.001 }, uWind: { value: this.wind }, uEye: { value: this.eye }, uEyeV: { value: new THREE.Vector3() }, uSunV: { value: this.sky.sunDirection }, uSun: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uFogK: { value: 0 }, tFoam: { value: foam }, tBits: { value: this.bits(ctx.renderer.three, foam, 0) }, tLong: { value: this.bits(ctx.renderer.three, foam, 0.13) } }
    const q = ctx.renderer.touch ? 0 : ctx.renderer.quality; this.few = q === 0; const quad = (n: number) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n; this.trash.push(g); return g }
    for (let i = 0; i < boats; i++) {
      const most = MANY[q]![i ? 1 : 0], hull = new THREE.Matrix4(), row = { value: i }, big = { value: 1 }, sea = { value: 0 }, make = (v: string, f: string, d: Record<string, unknown>) => { const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: v, fragmentShader: f, defines: d as Record<string, string>, uniforms: { ...this.u, uHull: { value: hull }, uRow: row, uBig: big, uSea: sea }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, /* Alpha of the picture is how much of it is direct light, see lens.ts. Spray leaves that alone, or the lens draws dark corners on the hull behind it. */ blendDstAlpha: THREE.OneFactor }); this.trash.push(m); return m }
      const add = (g: THREE.BufferGeometry, m: THREE.Material, order: number) => { const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.renderOrder = order; x.userData.noBounce = x.userData.noMirror = true; x.matrixAutoUpdate = false; this.object.add(x); return x }
      this.list.push({ hull, m: new THREE.Matrix4(), most, row, big, sea, at: new THREE.Vector3(1e9, 0, 0), seen: -1e9, mist: add(quad(most[1]), make(BIT_VERT, BIT_FRAG, { MIST: '', TAIL: '.40', STEMS: '.27', ROOT: '.55' }), 10), drops: add(quad(most[0]), make(BIT_VERT, BIT_FRAG, { TAIL: q ? '.22' : '.34', STEMS: q ? '.38' : '.30', ROOT: '.40', ...(q ? {} : { FEW: '' }) }), 12) })
    }
    this.object.name = 'spray'; ctx.scene.add(this.object)
  }
  private bits(r: THREE.WebGLRenderer, foam: THREE.Texture, long: number) {
    const t = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), s = new THREE.Scene(), g = new THREE.BufferGeometry(), m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; void main(){ gl_Position = vec4(position, 1.); }', fragmentShader: BITS, uniforms: { t: { value: foam }, uLong: { value: long } }, depthTest: false, blending: THREE.NoBlending }); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    const x = new THREE.Mesh(g, m), was = r.getRenderTarget(), auto = r.autoClear; x.frustumCulled = false; s.add(x); r.autoClear = false; r.setRenderTarget(t); r.render(s, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)); r.setRenderTarget(was); r.autoClear = auto; g.dispose(); m.dispose(); this.trash.push(t); return t.texture
  }

  /** Once each step of the game (sixty a second), with the state after it. gas for the drives. */
  follow(i: number, m: BoatMove, gas = 1) {
    const D = this.log, t = m.clock, row = (((Math.round(t * HZ) % ROWS) + ROWS) % ROWS) + i * ROWS, o = row * W * 4, sy = Math.sin(m.yaw), co = Math.cos(m.yaw), sp = Math.sin(m.pitch), sr = Math.sin(m.roll), v = Math.hypot(m.vx, m.vz), fx = v > 1 ? m.vx / v : sy, fz = v > 1 ? m.vz / v : co, on = smooth(3, 12, v)
    const put = (c: number, side: number, y: number, z: number, st: number, out: number, up: number, along: number) => { const k = o + c * 8; D[k] = m.x + co * side + sy * z; D[k + 1] = y; D[k + 2] = m.z - sy * side + co * z; D[k + 3] = st; const s = Math.sign(side); D[k + 4] = co * s * out + fx * along; D[k + 5] = up; D[k + 6] = -sy * s * out + fz * along; D[k + 7] = t }
    const wetAt = this.wetAt, wo = i * (CORNER + 2)
    for (let s = 0; s < 2; s++) for (let k = 0; k < SLICES; k++) {
      const c = s * SLICES + k, half = m.half[k]!, hy = m.chine[k]! - m.keel[k]!, d = m.deep[c]!, e = Math.max(0, m.entry[c]!), grow = (1.5708 * half) / Math.max(hy, 0.3 * half), over = clamp((grow * d) / half - 1), sign = s ? -1 : 1
      // The jet runs up along the bottom, twice as fast as the wet edge moves out, and leaves at the strake it reaches.
      const jet = Math.min(9.5 + 1.0 * Math.min(4, m.slam), 2 * grow * e), tilt = Math.min(0.62, hy / Math.max(half, 0.3)), wet = Math.max(0.12, m.wide[c]!), r = Math.min(half + 0.05, wet * 1.08 + 0.1), keel = m.y + m.at[k]! * sp + sign * r * sr + m.keel[k]!, y = Math.max(m.level[c]! + 0.02, Math.min(keel + (hy * r) / half - 0.03, m.level[c]! + 0.3))
      const st = d > 0 ? on * smooth(0.25, 3.2, e) * (1 - 0.72 * over) * (0.55 + 0.45 * Math.min(1, wet / 0.7)) * (1 + 0.6 * Math.min(1.8, m.slam)) : 0
      if (d > 0.02) wetAt[wo + c] = t
      // Out of the water it still runs off the chine for a moment and falls.
      const since = t - wetAt[wo + c]!; if (d <= 0 && since < 0.9 && since >= 0) put(c, sign * (half + 0.02), m.y + m.at[k]! * sp + sign * half * sr + m.chine[k]!, m.at[k]!, 1.1 * on * Math.exp(-since / 0.34), 0.5, Math.min(-0.5, m.vy * 0.6 - 0.8), v * 0.93)
      else put(c, sign * r, y, m.at[k]!, st, jet * Math.cos(tilt) * 1.12, jet * Math.sin(tilt) * 0.54 + 0.5, v * 0.13)
    }
    // The stem: first place where the keel is under. It throws a low wide fan to the side and forward, always a little, and for half a second after a blow a lot.
    for (let s = 0; s < 2; s++) {
      const o2 = s * SLICES, sign = s ? -1 : 1; let k = 0; while (k < SLICES - 1 && m.deep[o2 + k]! <= 0.02) k++
      const d1 = m.deep[o2 + k]!, d0 = k ? m.deep[o2 + k - 1]! : d1, wetIn = d1 > 0.02, z = m.at[k]! + (k && wetIn ? (m.at[k - 1]! - m.at[k]!) * clamp(d1 / Math.max(0.01, d1 - d0), 0, 1) : 0); let e = 0; for (let j = k; j < Math.min(SLICES, k + 3); j++) if (m.deep[o2 + j]! > 0) e = Math.max(e, m.entry[o2 + j]!)
      const now = wetIn ? on * Math.min(1.5, 0.60 + 0.6 * smooth(1.2, 6, e) + 0.55 * Math.min(1.6, m.slam)) : 0, n = i * 2 + s; this.stem[n]! += (now - this.stem[n]!) * (now > this.stem[n]! ? 0.45 : 0.045)
      const st = this.stem[n]!, hit = Math.min(1.6, m.slam); if (wetIn) this.keelAt[n] = k
      // Out of the water: what still clings to the keel runs off it as a sheet, for a third of a second.
      else { const j = this.keelAt[n]!; put(STEM + s, sign * 0.16, m.y + m.at[j]! * sp + m.keel[j]!, m.at[j]!, st, 1.4, -0.7, v * 0.93); continue }
      put(STEM + s, sign * 0.28, m.level[o2 + k]! + 0.06, z + 0.25, st, 3.4 + 0.10 * v + 0.55 * Math.min(8, e) + 3.2 * hit, 2.1 + 0.048 * v + 0.26 * Math.min(8, e) + 0.9 * hit, v * 0.86)
    }
    this.digs[i]! += ((m.bite > 0.5 ? 1 : 0) - this.digs[i]!) * (m.bite > 0.5 ? 0.07 : 0.3);
    const stern = (m.level[SLICES - 1]! + m.level[2 * SLICES - 1]!) / 2, work = m.bite * this.digs[i]! * gas * (smooth(7, 24, v) * (0.4 + 0.6 * m.rpm) + 0.75 * smooth(2.5, 6, v) * smooth(18, 11, v))
    for (let k = 0; k < 2; k++) { const s = k ? -1 : 1, w2 = wo + DRIVE + k; if (m.bite > 0.25) wetAt[w2] = t; const dry = t - wetAt[w2]!; if (m.bite < 0.12 && dry < 0.9) put(DRIVE + k, s * 0.62, m.y - 6.9 * sp - 0.35, -6.9, 0.6 * on * Math.exp(-dry / 0.3), 0.3, -0.5, v * 0.92); else put(DRIVE + k, s * 0.66, stern, -7.6, work, 1.1, 1.9 + 0.105 * v, v * 0.13); const c = SLICES - 1 + k * SLICES, in1 = clamp((m.deep[c]! + 0.05) * 4); put(CORNER + k, s * 1.7, m.level[c]!, -6.9, 0.7 * in1 * smooth(5, 20, v), 1.6 + 0.04 * v, 1.6 + 0.05 * v, v * 0.2) }
    if (!this.whole) this.table.addUpdateRange(o, W * 4); this.table.needsUpdate = true
    const l = this.list[i]!; l.at.set(m.x, m.y, m.z); l.seen = t; { let h = 0; for (const x of m.level) h += x; l.sea.value += (h / m.level.length - l.sea.value) * 0.2 } l.m.compose(P.set(m.x, m.y, m.z), Q.setFromEuler(E.set(-m.pitch, m.yaw, m.roll, 'YXZ')), ONE).multiply(EGG)
  }
  /** The boat was put somewhere else: what flew behind it is gone. */
  lift(i: number) { this.stem[i * 2] = this.stem[i * 2 + 1] = 0; this.wetAt.fill(-9, i * (CORNER + 2), (i + 1) * (CORNER + 2)); const a = i * ROWS * W * 4; for (let k = 7; k < ROWS * W * 4; k += 8) { this.log[a + k] = -1e6; this.log[a + k - 4] = 0 } this.table.clearUpdateRanges(); this.whole = true; this.table.needsUpdate = true }
  /** Once a picture, after the camera has its place. t: clock of the sea. */
  update(t: number, camera: THREE.PerspectiveCamera = this.ctx.camera) {
    const u = this.u, s = this.sky, dt = t - this.last; X.copy(this.eye); this.eye.setFromMatrixPosition(camera.matrixWorld); const ev = u.uEyeV!.value as THREE.Vector3; if (dt > 1e-4 && dt < 0.2) { ev.copy(this.eye).sub(X).divideScalar(dt); if (ev.lengthSq() > 2e4) ev.set(0, 0, 0) } else if (dt !== 0) ev.set(0, 0, 0); this.last = t
    u.uT!.value = t; u.uShut!.value = this.shutter; u.uTan!.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, this.ctx.renderer.height); const sun = (u.uSun!.value as THREE.Color).copy(s.sunLight), l1 = sun.r * 0.3 + sun.g * 0.59 + sun.b * 0.11; sun.lerp(GREY.setRGB(l1, l1, l1), 0.3); const sky = (u.uSky!.value as THREE.Color).copy(s.haze.uRlFar.value); sky.setRGB(sky.r, sky.g * 1.01, sky.b * 1.02)
    const f = this.ctx.scene.fog as THREE.FogExp2 | null; if (f) { (u.uFog!.value as THREE.Color).copy(f.color); u.uFogK!.value = f.density ?? 0 }
    for (const l of this.list) {
      const d = l.at.distanceTo(this.eye) * Math.tan((camera.fov * Math.PI) / 360) * 1.8, on = t - l.seen < 3 && t - l.seen > -0.1 && d < 1400, part = clamp((34 / Math.max(d, 1)) ** 0.75, 0.06, 1); l.drops.visible = l.mist.visible = on; if (!on) continue
      l.hull.copy(l.m).invert(); l.big.value = Math.min(2.1, part ** -0.34 * (l.row.value ? 1.35 : 1) * (this.few ? 1.5 : 1)); (l.drops.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(l.most[0] * part); (l.mist.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(l.most[1] * Math.sqrt(part))
    }
  }
  dispose() { this.object.removeFromParent(); this.table.dispose(); for (const x of this.trash) x.dispose() }
}
const GREY = new THREE.Color(), Q = new THREE.Quaternion(), E = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1), EGG = new THREE.Matrix4().makeScale(2.0, 1.55, 7.2).setPosition(0, 0.85, 0)
