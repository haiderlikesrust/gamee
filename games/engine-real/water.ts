import * as THREE from 'three'
import { clamp, Rng, TAU, toColor, type ColorLike, type Vec3 } from '../engine/math'
import { shared } from '../engine/materials'
import { hint } from '../engine/plain'
import type { Ctx } from '../engine/types'
import { measureLand, type Lie } from './grass'
import { Hook, type LandRoad, type Terrain, type XZ } from './terrain'

// Water: the sea rolls in and breaks into foam where the terrain rises, lakes lie
// still and mirror the wood behind them, rivers run down the beds terrain() cut.
// Depth comes from the height table of the land, so shallow water shows its bed.

export type WaterKind = 'sea' | 'lake'
export interface WaterOptions {
  terrain?: Terrain
  /** sea: rolling waves and surf. lake: ripples and mirror. Default lake. */ kind?: WaterKind
  /** Height of the surface. Default: the water level of the terrain, else 0. */ level?: number
  /** Without a terrain: middle and half side of the pool. */ at?: XZ; radius?: number
  /** 0 is glass, 1 a fresh breeze, 2 a storm. Default 1. */ waves?: number
  /** Colour of deep water, and of shallow water. */ deep?: ColorLike; shallow?: ColorLike
  /** How far one sees into it, in metres. Default 2.2. */ clear?: number
  /** Mirror of the scene. Default: lakes and rivers on fast machines. It draws the scene a second time. */ mirror?: boolean
  /** Also fill the rivers of the terrain. Default true. */ rivers?: boolean
}

/** Length in metres, height, turn from the wind. */
const SWELL = [[41, 0.42, 0], [27, 0.26, 0.5], [17, 0.15, -0.42], [10.5, 0.085, 0.9], [6.3, 0.045, -0.8]] as const
const swell = (wx: number, wz: number) => { const a0 = Math.atan2(wz, wx); return SWELL.map(([len, amp, turn]) => { const k = TAU / len; return new THREE.Vector4(Math.cos(a0 + turn) * k, Math.sin(a0 + turn) * k, amp, Math.sqrt(9.8 * k)) }) }

let ripples: THREE.DataTexture | null = null
/** Tiling picture: slopes of many small waves, lace of foam, height. Made once per page. */
function rippleMap() {
  if (ripples) return ripples
  const n = 256, r = new Rng(5), d = new Uint8Array(n * n * 4), sx = new Float32Array(n * n), sz = new Float32Array(n * n), h = new Float32Array(n * n), P: XZ[][] = [], sin = new Float32Array(n), cos = new Float32Array(n)
  for (let w = 0; w < 44; w++) {
    const k = 2 + Math.round(20 * r.next() ** 1.6), a = r.range(-1.25, 1.25), kx = Math.round(Math.cos(a) * k), kz = Math.round(Math.sin(a) * k), q = Math.hypot(kx, kz) || 1, amp = q ** -1.25, ph = r.next() * TAU
    // Whole waves on the tile only ever have n different phases.
    for (let i = 0; i < n; i++) { sin[i] = Math.sin((i / n) * TAU + ph) * amp; cos[i] = Math.cos((i / n) * TAU + ph) * amp }
    for (let j = 0, i = 0; j < n; j++) for (let x = 0; x < n; x++, i++) { const t = (kx * x + kz * j) & (n - 1), c = cos[t]!; sx[i]! += c * kx; sz[i]! += c * kz; h[i]! += sin[t]! }
  }
  for (const cells of [9, 21]) P.push(Array.from({ length: cells * cells }, () => [r.next(), r.next()] as XZ))
  const lace = (u: number, v: number, o: number) => { const c = [9, 21][o]!, x = u * c, y = v * c, i = Math.floor(x), j = Math.floor(y); let a = 99, b = 99; for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) { const f = P[o]![((j + q + c) % c) * c + ((i + p + c) % c)]!, ex = i + p + f[0] - x, ey = j + q + f[1] - y, e = ex * ex + ey * ey; if (e < a) { b = a; a = e } else if (e < b) b = e } return Math.sqrt(b) - Math.sqrt(a) }
  for (let i = 0; i < n * n; i++) { const u = (i % n) / n, v = Math.floor(i / n) / n, bend = h[i]! * 0.02, f = 1 - clamp(Math.min(lace((u + bend + 1) % 1, v, 0) * 1.5, lace(u, (v + bend + 1) % 1, 1) * 1.9 + 0.16)); d[i * 4] = clamp(sx[i]! * 0.062 + 0.5) * 255; d[i * 4 + 1] = clamp(sz[i]! * 0.062 + 0.5) * 255; d[i * 4 + 2] = f * 255; d[i * 4 + 3] = clamp(h[i]! * 0.22 + 0.5) * 255 }
  ripples = new THREE.DataTexture(d, n, n); ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping; ripples.minFilter = THREE.LinearMipmapLinearFilter; ripples.magFilter = THREE.LinearFilter; ripples.generateMipmaps = true; ripples.anisotropy = 8; ripples.needsUpdate = true
  return ripples
}

const LAND = /* glsl */ `
uniform highp sampler2D tHeight; uniform vec4 uGrid;
float landT(ivec2 p){ return texelFetch(tHeight, clamp(p, ivec2(0), textureSize(tHeight, 0) - 1), 0).r; }
float landAt(vec2 q){ vec2 g = (q - uGrid.xy) / uGrid.z, i = floor(g), f = g - i; ivec2 p = ivec2(i); return mix(mix(landT(p), landT(p + ivec2(1, 0)), f.x), mix(landT(p + ivec2(0, 1)), landT(p + ivec2(1, 1)), f.x), f.y); }
float bedAt(vec2 q, float level){ vec2 e = abs(q - uGrid.xy - uGrid.z * uGrid.w * .5) - uGrid.z * uGrid.w * .5; return landAt(q) - max(0., max(e.x, e.y)) * .02; }`
const VERT = /* glsl */ `
#include <common>
varying highp vec3 vW; varying vec2 vFlow; varying float vCrest; varying vec3 vUp; uniform float uTime, uLevel, uWaves; uniform vec4 uSwell[5]; uniform vec3 uEye;
#ifdef RIVER
attribute vec2 aFlow;
#endif
${LAND}`
const VERT_POS = /* glsl */ `
vec3 transformed = position; vCrest = 0.; vFlow = vec2(0.); vUp = vec3(0., 1., 0.);
#ifdef RIVER
  vFlow = aFlow;
#elif defined(PUDDLE)
  vFlow = uv - .5;
#else
  transformed = vec3(position.x + uEye.x, uLevel, position.z + uEye.z);
  float away = length(position.xz), wide = smoothstep(70., 240., away), depth = uLevel - bedAt(transformed.xz, uLevel);
  // Far out this mesh has a corner every ten metres only. Waves would reach the beach in teeth, so the water lies flat there.
  float calm = smoothstep(.4 + 2.4 * wide, 7. + 4. * wide, depth) * uWaves * smoothstep(1500., 300., away); vec2 q = transformed.xz; float jac = 1.;
  for (int i = 0; i < 5; i++) { vec4 w = uSwell[i]; float k = length(w.xy), t = dot(q, w.xy) - uTime * w.w, a = w.z * calm; transformed.y += sin(t) * a; transformed.xz += w.xy / k * cos(t) * a * .85; jac -= k * a * sin(t) * .85; vUp.xz -= w.xy * a * cos(t); }
  vCrest = smoothstep(.8, .55, jac);
  // Before it reaches the beach the water rises and runs up.
  transformed.y += sin(uTime * .75 + depth * 1.1 + q.x * .03) * .16 * uWaves * smoothstep(3.2, .2, depth) * (1. - wide);
#endif
vW = (modelMatrix * vec4(transformed, 1.)).xyz;`
const FRAG_PARS = /* glsl */ `
#include <common>
varying highp vec3 vW; varying vec2 vFlow; varying float vCrest; varying vec3 vUp; uniform float uTime, uLevel, uWaves, uClear, uSurf, uMirror, uMirrorY; uniform vec3 uDeep, uShallow, uEye, uWindW; uniform sampler2D tRipple, tMirror; uniform mat4 uMirrorM;
${LAND}
vec3 wN; float wFoam, wDepth, wRough;`
const FRAG = /* glsl */ `
{
  float dist = distance(vW, uEye), t = uTime; vec2 q = vW.xz, wd = normalize(uWindW.xy + 1e-4); mat2 al = mat2(wd.x, -wd.y, wd.y, wd.x);
  vec4 a, b, c; float shape = 1.;
#ifdef RIVER
  // Along the river; the two halves of a cycle hide that the pattern is pulled apart.
  float speed = .9 * (1. - .55 * abs(vFlow.x)); vec2 f = vec2(vFlow.x * 2.2, vFlow.y);
  a = texture2D(tRipple, vec2(f.y - t * speed, f.x) / 5.3); b = texture2D(tRipple, vec2(f.y - t * speed * .72, f.x * 1.1 + 3.) / 2.1 + .37); c = texture2D(tRipple, vec2(f.y - t * speed * 1.2, f.x) / 13.);
#else
  vec2 w = al * q; a = texture2D(tRipple, w / 6.1 - vec2(t * .11, 0.)); b = texture2D(tRipple, mat2(.8, .6, -.6, .8) * w / 2.3 - vec2(t * .16, .02 * t)); c = texture2D(tRipple, mat2(.92, -.39, .39, .92) * w / 23. - vec2(t * .035, 0.));
#endif
  float far = smoothstep(20., 320., dist); vec2 s = ((a.xy - .5) * .85 + (b.xy - .5) * .6 * (1. - far) + (c.xy - .5) * .9) * (.16 + .5 * uWaves) * mix(1., .35, far); float gust = .5;
#if !defined(RIVER) && !defined(PUDDLE)
  // From afar one sees no single waves but patches of wind. The same waves again and again would lie on the sea as a grid.
  float wide = smoothstep(45., 200., dist), near = 1. - smoothstep(130., 420., dist); vec4 g = texture2D(tRipple, mat2(.87, .49, -.49, .87) * w / 683. - vec2(t * .0015, 0.)), p = texture2D(tRipple, mat2(.31, .95, -.95, .31) * w / 211. + g.xy * .5 - vec2(t * .004, 0.)), r = texture2D(tRipple, mat2(-.72, .69, -.69, -.72) * w / 79. + p.xy * .5 + vec2(0., t * .012));
  gust = smoothstep(.25, .75, g.a * .6 + p.a * .4); s = mix(s, ((r.xy - .5) * .34 * near + (p.xy - .5) * .24 * (1. - smoothstep(300., 900., dist)) + (g.xy - .5) * .1 + (c.xy - .5) * .16 * near) * (.16 + .5 * uWaves), wide) * mix(1., .45 + 1.1 * gust, max(wide, .35));
#endif
#if !defined(RIVER)
  s = s * al;
#endif
#ifdef PUDDLE
  float edge = (texture2D(tRipple, q / 3.7).a - .5) * .5 + (texture2D(tRipple, q / 1.1).a - .5) * .12; wDepth = (.36 - length(vFlow) + edge * .5) * .9; if (wDepth < -.012) discard; s *= .12;
#else
  wDepth = mix(vW.y, uLevel, smoothstep(70., 240., dist)) - bedAt(q, uLevel);
#endif
  vec3 up = normalize(mix(vUp, vec3(0., 1., 0.), .15 + .7 * far));
  float hush = smoothstep(-.02, .5, wDepth); wN = normalize(up - vec3(s.x, 0., s.y) * mix(.35, 1., hush));
  // Foam: lines that run up the beach, a lace behind them, white caps farther out.
  float lace = texture2D(tRipple, q / 3.4 + s * .5 - wd * t * .03).b, fine = texture2D(tRipple, q.yx / 1.3 + wd * t * .05).b, breath = texture2D(tRipple, q / 53. + t * .003).a, run = fract(wDepth * .62 + t * .12 + a.a * .35 + breath * 2.4), band = smoothstep(.0, .12, run) * smoothstep(.75, .12, run);
  // From far away the lace is one grey, and the surf would lie around an island like a white ribbon. There it comes in broken stretches, thin and soft.
  float air = smoothstep(50., 190., dist), torn = smoothstep(.36, .72, texture2D(tRipple, q / 61. + .2).a * .6 + texture2D(tRipple, q.yx / 17. - wd * t * .01).a * .4);
  // Every stretch of a breaker is as strong as the wind there wants it, and the last water on the sand is a thin torn hem.
  float some = mix(1., smoothstep(.34, .7, breath * .55 + texture2D(tRipple, q.yx / 19. + t * .006).a * .45), .85);
  float surf = uSurf * smoothstep(2.3, .15, wDepth) * band * some + uSurf * smoothstep(.2, .0, wDepth) * .75 * mix(.25, 1., some) * mix(1., .25 + .75 * torn, smoothstep(9., 34., dist));
  wFoam = smoothstep(1.28 - surf * .72, 1.62 - surf * .72, lace * .85 + fine * .4 + (a.a - .5) * .5) * .85 * (1. - air) + uSurf * air * torn * (.55 * smoothstep(.34, .04, wDepth) + .3 * band * smoothstep(1.9, .3, wDepth)); wFoam = max(wFoam, smoothstep(.55, 1.15, vCrest * (.35 + lace * .8 + fine * .25)) * .9 * uSurf);
#ifdef RIVER
  wFoam = max(wFoam, smoothstep(.72, .98, lace * .6 + fine * .3 + smoothstep(.45, .05, wDepth) * .3) * .4);
#endif
  float murk = 1. - exp(-max(0., wDepth) / uClear * 1.35); vec3 body = mix(uShallow, uDeep, 1. - exp(-max(0., wDepth) / uClear * .55));
  diffuseColor.rgb = mix(body, vec3(.5, .53, .53), wFoam); wRough = mix(mix(.045, .2, far) + (gust - .5) * .12 * far, .75, wFoam);
  float nv = saturate(dot(normalize(uEye - vW), wN)), fres = .02 + .98 * pow(1. - nv, 5.);
#ifdef PUDDLE
  // The rim is only wet, the middle is a mirror.
  diffuseColor.a = mix(.38 * smoothstep(-.012, .004, wDepth), min(1., .6 + fres), smoothstep(.0, .012, wDepth)); if (false)
#endif
  diffuseColor.a = max(max(murk * smoothstep(-.01, .05, wDepth), fres * smoothstep(.0, .06, wDepth)), wFoam * smoothstep(-.02, .03, wDepth));
}`
/** Without a graphics card, see engine/plain.ts. */
const PLAIN = /*@__PURE__*/ hint(`
  #ifdef PUDDLE
  if (length(vFlow) > .34) discard;
  diffuseColor = vec4(mix(uShallow, uDeep, .5), .5);
  #else
  float deep = vW.y - bedAt(vW.xz, uLevel); if (deep < 0.) discard;
  diffuseColor = vec4(mix(uShallow, uDeep, 1. - exp(-deep / uClear * .55)), max(.35, 1. - exp(-deep / uClear * 1.35))); more = vec3(.06, .07, .08);
  #endif`)
const FRAG_END = /* glsl */ `
if (uMirror > .5 && abs(vW.y - uMirrorY) < 1.2) {
  vec4 mp = uMirrorM * vec4(vW.x, uMirrorY, vW.z, 1.); vec2 mu = mp.xy / mp.w + wN.xz * .07; vec3 seen = texture2D(tMirror, clamp(mu, .002, .998)).rgb;
  float nv = saturate(dot(normalize(uEye - vW), wN)), f = .02 + .98 * pow(1. - nv, 5.); reflectedLight.indirectSpecular = seen * f * (1. - wFoam);
}
#ifdef PUDDLE
reflectedLight.indirectSpecular *= 2.2 * smoothstep(-.002, .012, wDepth);
#endif
#include <aomap_fragment>`

/** Draws the scene upside down into a picture that the surface looks up. */
export class Mirror {
  readonly target: THREE.WebGLRenderTarget; readonly matrix = new THREE.Matrix4(); private readonly cam = new THREE.PerspectiveCamera(); busy = false; private wait = 3; private readonly hide: THREE.Object3D[] = []
  private readonly plane = new THREE.Plane(); private readonly clip = new THREE.Vector4(); private readonly q = new THREE.Vector4()
  constructor(private ctx: Ctx, private level: () => number, /** Size of its picture against the screen. */ private share = 0.42, mips = false) { this.target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter }) }
  draw() {
    const { ctx, cam } = this, main = ctx.camera, r = ctx.renderer.three, y = this.level(), e = main.matrixWorld.elements; if (e[13]! < y + 0.05) return
    // The first pictures have to be drawn the usual way: shadows are made in them.
    if (this.wait-- > 0) return
    const W = Math.max(64, Math.round(ctx.renderer.width * ctx.renderer.scale * this.share)), H = Math.round(W / main.aspect); if (this.target.width !== W || this.target.height !== H) this.target.setSize(W, H)
    A.setFromMatrixPosition(main.matrixWorld); B.set(-e[8]!, -e[9]!, -e[10]!); cam.position.set(A.x, 2 * y - A.y, A.z); cam.up.set(-e[4]!, e[5]!, -e[6]!); cam.up.set(e[4]!, -e[5]!, e[6]!).negate(); C.set(A.x + B.x, 2 * y - A.y - B.y, A.z + B.z); cam.lookAt(C); cam.near = main.near; cam.far = main.far; cam.updateMatrixWorld(); cam.projectionMatrix.copy(main.projectionMatrix)
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse)
    // Nothing under the surface may show: the near plane is laid onto it.
    this.plane.setFromNormalAndCoplanarPoint(UP, C.set(0, y - 0.06, 0)).applyMatrix4(cam.matrixWorldInverse); const p = cam.projectionMatrix.elements, c = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant), q = this.q
    q.x = (Math.sign(c.x) + p[8]!) / p[0]!; q.y = (Math.sign(c.y) + p[9]!) / p[5]!; q.z = -1; q.w = (1 + p[10]!) / p[14]!; c.multiplyScalar(2 / c.dot(q)); p[2] = c.x; p[6] = c.y; p[10] = c.z + 1; p[14] = c.w; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
    const hide = this.hide; hide.length = 0; for (const o of ctx.scene.children) if (o.visible && (o.name === 'water' || o.name === 'foliage' || o.userData.noMirror)) hide.push(o)
    // The shadows of this picture belong to the main view, which is only about to draw them.
    const was = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, due = r.shadowMap.needsUpdate, clear = r.autoClear; for (const o of hide) o.visible = false; r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false; r.autoClear = true; this.busy = true
    r.setRenderTarget(this.target); r.render(ctx.scene, cam); r.setRenderTarget(was); this.busy = false; r.shadowMap.autoUpdate = auto; r.shadowMap.needsUpdate = due; r.autoClear = clear; for (const o of hide) o.visible = true
  }
  dispose() { this.target.dispose() }
}
const FR = new THREE.Frustum(), PM = new THREE.Matrix4(), VM = new THREE.Matrix4(), BALL = new THREE.Sphere()
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)

/** Rings around the eye, fine near it and wide at the horizon. */
function disc(rings: number, seg: number, far: number) {
  const pos: number[] = [0, 0, 0], idx: number[] = []
  for (let r = 1; r <= rings; r++) { const d = 0.6 * ((far / 0.6) ** ((r - 1) / (rings - 1))); for (let s = 0; s < seg; s++) { const a = (s / seg) * TAU; pos.push(Math.cos(a) * d, 0, Math.sin(a) * d) } }
  const at = (r: number, s: number) => 1 + (r - 1) * seg + (s % seg)
  for (let s = 0; s < seg; s++) idx.push(0, at(1, s + 1), at(1, s))
  for (let r = 1; r < rings; r++) for (let s = 0; s < seg; s++) idx.push(at(r, s), at(r, s + 1), at(r + 1, s), at(r, s + 1), at(r + 1, s + 1), at(r + 1, s))
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); return g
}
function ribbon(r: LandRoad) {
  const pos: number[] = [], nor: number[] = [], flow: number[] = [], idx: number[] = [], C = 6, hw = r.width / 2 + 2.4
  for (let i = 0; i < r.n; i++) { const u = i / (r.n - 1), h = r.heading(u); for (let c = 0; c <= C; c++) { const s = (c / C) * 2 - 1; pos.push(r.x[i]! + Math.cos(h) * s * hw, r.y[i]!, r.z[i]! - Math.sin(h) * s * hw); nor.push(0, 1, 0); flow.push(s, i * r.step); if (i < r.n - 1 && c < C) { const k = i * (C + 1) + c; idx.push(k, k + C + 1, k + 1, k + 1, k + C + 1, k + C + 2) } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2)); g.setIndex(idx); g.computeBoundingSphere(); return g
}
function material(u: Record<string, { value: unknown }>, kind: 'open' | 'river' | 'puddle') {
  const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: kind !== 'puddle', roughness: 0.05, metalness: 0, side: kind === 'open' ? THREE.DoubleSide : THREE.FrontSide }); if (kind === 'river') m.defines!.RIVER = ''; if (kind === 'puddle') { m.defines!.PUDDLE = ''; m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -2 }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', VERT_POS)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAG_PARS).replace('#include <map_fragment>', FRAG + PLAIN).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = wRough;').replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(wN, 0.)).xyz); vec3 nonPerturbedNormal = normal;').replace('#include <aomap_fragment>', FRAG_END)
  }
  m.customProgramCacheKey = () => `realwater${kind}`
  return m
}

export class Water {
  readonly object = new THREE.Group(); readonly level: number; waves: number
  private readonly trash: { dispose(): void }[] = []; private readonly eye = new THREE.Vector3(); private readonly wind = new THREE.Vector3(); private readonly swell: THREE.Vector4[]; private readonly wv = { value: 1 }
  private readonly land: Lie | null; private readonly t: Terrain | null; private readonly mirror: Mirror | null = null; private readonly mirrorLevel = { value: 0 }; /** Places with open water: x, z, height, radius. */ private readonly wet: number[] = []
  constructor(readonly ctx: Ctx, o: WaterOptions = {}) {
    const t = (this.t = o.terrain ?? null), q = ctx.renderer.quality, kind = o.kind ?? 'lake', dry = t && !Number.isFinite(t.water) && o.level === undefined, sea = kind === 'sea'
    this.level = o.level ?? (t && !dry ? t.water : 0); this.waves = o.waves ?? 1; this.land = t ? null : measureLand(ctx, o.at ?? [0, 0], o.radius ?? 30)
    const f = t ? t.lieOfLand : this.land!, wind = shared.wind.value; this.swell = swell(wind.x, wind.z === 0 ? 0 : wind.y)
    const u = { tHeight: f.tHeight, uGrid: f.uGrid, uTime: shared.time, uLevel: { value: this.level }, uMirrorY: this.mirrorLevel, uWaves: this.wv, uSwell: { value: this.swell }, uEye: { value: this.eye }, uWindW: { value: this.wind }, uClear: { value: o.clear ?? (sea ? 3 : 2.2) }, uSurf: { value: sea ? 1 : 0.12 }, uDeep: { value: toColor(o.deep ?? (sea ? '#0f2024' : '#161f19')) }, uShallow: { value: toColor(o.shallow ?? (sea ? '#33453f' : '#3d3f2c')) }, tRipple: { value: rippleMap() }, tMirror: { value: null as THREE.Texture | null }, uMirror: { value: 0 }, uMirrorM: { value: new THREE.Matrix4() } }
    this.mirrorLevel.value = this.level; if (t && sea) t.sea = true
    const add = (g: THREE.BufferGeometry, m: THREE.Material, at = 6) => { const x = new THREE.Mesh(g, m); x.renderOrder = at; x.receiveShadow = true; x.userData.noBounce = true; this.object.add(x); this.trash.push(g, m); return x }
    if (t ? !dry : true) { const g = t ? disc(q === 0 ? 40 : 84, q === 0 ? 48 : 112, 2800) : new THREE.PlaneGeometry((o.radius ?? 30) * 2, (o.radius ?? 30) * 2, 60, 60).rotateX(-Math.PI / 2), x = add(g, material(t ? u : { ...u, uEye: u.uEye }, 'open')); x.frustumCulled = false }
    if (t && (o.rivers ?? true)) for (const r of t.rivers) add(ribbon(r), material({ ...u, uWaves: { value: 0.75 }, uSurf: { value: 0 }, uClear: { value: (o.clear ?? 2.2) * 0.45 } }, 'river'))
    if (o.mirror ?? (q === 2 && !sea)) { this.mirror = new Mirror(ctx, () => this.mirrorLevel.value); u.tMirror.value = this.mirror.target.texture; u.uMirrorM.value = this.mirror.matrix; u.uMirror.value = 1; this.trash.push(this.mirror) }
    if (this.land) this.trash.push(...this.land.own)
    if (this.mirror) {
      if (!t) this.wet.push(o.at?.[0] ?? 0, o.at?.[1] ?? 0, this.level, o.radius ?? 30)
      else { const k = t.size / 40; if (!dry) for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) { const x = (i + 0.5) * k - t.size / 2, z = (j + 0.5) * k - t.size / 2; if (t.height(x, z) < this.level) this.wet.push(x, z, this.level, k) } for (const r of t.rivers) for (let i = 0; i < r.n; i += 5) this.wet.push(r.x[i]!, r.z[i]!, r.y[i]!, 11) }
    }
    this.object.add(new Hook(() => this.frame())); this.object.name = 'water'; ctx.scene.add(this.object)
  }
  private frame() {
    if (this.mirror?.busy) return
    this.eye.setFromMatrixPosition(this.ctx.camera.matrixWorld); this.wind.set(shared.wind.value.x, shared.wind.value.y, shared.wind.value.z); this.wv.value = this.waves
    if (!this.mirror || !this.inView()) return
    // One mirror serves the nearest water: the river beside you or the lake.
    let y = this.level, best = 90; const t = this.t; if (t) for (const r of t.rivers) { const n = r.nearest(this.eye.x, this.eye.z); if (n.distance < best) { best = n.distance; y = r.point(n.u)[1] } }
    this.mirrorLevel.value = y; this.mirror.draw()
  }
  private inView() {
    const cam = this.ctx.camera, w = this.wet; FR.setFromProjectionMatrix(PM.multiplyMatrices(cam.projectionMatrix, VM.copy(cam.matrixWorld).invert()))
    for (let i = 0; i < w.length; i += 4) { BALL.center.set(w[i]!, w[i + 2]!, w[i + 1]!); BALL.radius = w[i + 3]!; if (BALL.center.distanceToSquared(this.eye) < 160000 && FR.intersectsSphere(BALL)) return true }
    return false
  }
  /** Height of the surface, waves included. Use it to float boats and crates. */
  height(x: number, z: number) {
    const t = shared.time.value, depth = this.level - (this.t ? this.t.height(x, z) : this.level - 9), k = clamp((depth - 0.4) / 6.6), calm = k * k * (3 - 2 * k) * this.waves; let y = this.level
    for (const w of this.swell) y += Math.sin(x * w.x + z * w.y - t * w.w) * w.z * calm
    return y
  }
  /** Metres of water over the ground, 0 on land. */
  depth(x: number, z: number) { return Math.max(0, this.level - (this.t ? this.t.height(x, z) : this.ctx.physics.groundAt(x, z, this.level + 1))) }
  dispose() { this.object.removeFromParent(); for (const x of this.trash) x.dispose() }
}
/** Sea or lake at the water level of a terrain, and its rivers. */
export const water = (ctx: Ctx, o?: WaterOptions) => new Water(ctx, o)

const pools = new WeakMap<Ctx, THREE.Material>()
/** A puddle with a ragged edge. Give it a flat place. */
export function puddle(ctx: Ctx, o: { at: Vec3; size?: number }): THREE.Mesh {
  let m = pools.get(ctx)
  if (!m) { const none = new THREE.DataTexture(new Float32Array([0]), 1, 1, THREE.RedFormat, THREE.FloatType); none.needsUpdate = true; m = material({ tHeight: { value: none }, uGrid: { value: new THREE.Vector4(0, 0, 1, 1) }, uTime: shared.time, uLevel: { value: 0 }, uWaves: { value: 0.3 }, uSwell: { value: swell(1, 0) }, uEye: { value: ctx.camera.position }, uWindW: { value: shared.wind.value }, uClear: { value: 0.1 }, uSurf: { value: 0 }, uDeep: { value: toColor('#1b1712') }, uShallow: { value: toColor('#2a241b') }, tRipple: { value: rippleMap() }, tMirror: { value: null }, uMirror: { value: 0 }, uMirrorY: { value: 0 }, uMirrorM: { value: new THREE.Matrix4() } }, 'puddle'); pools.set(ctx, m) }
  const s = o.size ?? 2, x = new THREE.Mesh(new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2), m); x.position.set(o.at[0], o.at[1] + 0.012, o.at[2]); x.renderOrder = 4; x.receiveShadow = true; x.userData.noBounce = true; ctx.scene.add(x)
  return x
}
