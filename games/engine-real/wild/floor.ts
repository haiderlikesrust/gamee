import * as THREE from 'three'
import { clamp, lerp, Rng, TAU } from '../../engine/math'
import { shared } from '../../engine/materials'
import { plain } from '../../engine/plain'
import type { Ctx } from '../../engine/types'
import { share } from '../light'
import { drawInto, onBake, sharedUniforms } from '../surface'
import { Hook, terrain, type Terrain } from '../terrain'
import type { Wood } from './land'

// The floor of the wood. Its four layers are photographs that the graphics card takes of real
// shapes while the game loads: thousands of curled leaves, needles, sprigs of moss and crumbs lie
// on top of each other, seen from above. Near the eye the topmost leaves and twigs are there for real.

export type GL = THREE.WebGLRenderer
/** The renderer of a game. */
export const glOf = (ctx: Ctx) => ctx.renderer.three

/** What pushes low plants aside and darkens the ground: x, z, how wide, how hard, twelve at once. The first six are legs and chest of whoever is nearest, the rest the places where hoofs came down a moment ago. at: x, z, reach of all of them. */
export const press = { uPress: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 1, 0)) }, uPressAt: { value: new THREE.Vector4(0, 0, 0, 0) } }

// ---- Leaves -----------------------------------------------------------------

/** What a leaf looks like. p.x -1 to 1 across, p.y 0 at the stalk to 1 at the tip. age: 0 green, 0.45 gold, 0.7 copper, 1 rotten. kind: 0 beech, 1 oak, 2 birch. */
export const LEAF = /* glsl */ `
float lfH(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float lfN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(lfH(i), lfH(i + vec2(1., 0.)), f.x), mix(lfH(i + vec2(0., 1.)), lfH(i + 1.), f.x), f.y); }
vec3 autumn(float t){
  vec3 c = mix(vec3(.036, .072, .012), vec3(.13, .165, .018), smoothstep(0., .25, t)); c = mix(c, vec3(.4, .235, .022), smoothstep(.22, .45, t)); c = mix(c, vec3(.27, .098, .02), smoothstep(.45, .68, t));
  c = mix(c, vec3(.125, .054, .024), smoothstep(.66, .86, t)); return mix(c, vec3(.042, .024, .014), smoothstep(.86, 1., t));
}
/** Half the width at each height, for the outline. */
float leafWide(float y, float kind, float seed){
  float w = kind < .5 ? .60 * pow(sin(3.14159 * pow(clamp(y, 0., 1.), .86)), .78) : kind < 1.5 ? .52 * pow(sin(3.14159 * pow(clamp(y, 0., 1.), 1.25)), .7) * (.72 + .3 * cos((y - .1) * 6.2832 * 4.2)) : .62 * pow(sin(3.14159 * pow(clamp(y, 0., 1.), .62)), .9);
  return w * (1. + .05 * sin(y * 90. + seed * 20.) * step(kind, .5));
}
/** Colour of a leaf, its cover in a. relief: ribs, for the light. */
vec4 leaf(vec2 p, float kind, float seed, float age, out float relief){
  float w = leafWide(p.y, kind, seed), e = fwidth(p.x) + fwidth(p.y) * .7 + 1e-4, x = abs(p.x), stalk = step(p.y, .06);
  float a = max(smoothstep(e * .7, -e * .7, x - w), stalk * smoothstep(.05 + e, .05, x));
  float side = abs(fract((p.y - x * (kind > .5 && kind < 1.5 ? .75 : .5)) * 8.5 + seed) - .5) * 2., rib = smoothstep(.72, 1., side) * smoothstep(0., .06, x) * smoothstep(w, w * .75, x), mid = smoothstep(.055, .02, x);
  float n = lfN(p * vec2(3., 4.) + seed * 37.), f = lfN(p * vec2(11., 14.) + seed * 71.), rim = smoothstep(w * .35, w, x) * .6 + smoothstep(.55, 1., p.y) * .5;
  float t = clamp(age + (n - .5) * .3 + rim * .12 * step(.1, age), 0., 1.); vec3 c = autumn(t) * (.72 + f * .5);
  c = mix(c, c * vec3(.5, .42, .4), smoothstep(.66, .8, lfN(p * 7. + seed * 13.)) * smoothstep(.3, .6, age)); c = mix(c, c * 1.55 + .012, max(mid * .75, rib * .3)); relief = max(mid, rib * .55);
  return vec4(c, a);
}`

// ---- A studio on the graphics card ------------------------------------------

export interface Thing { at: THREE.Matrix4; /** Age, kind, seed, brightness. */ paint: readonly [number, number, number, number] }
/** Bends a flat shape before it is photographed: along its length, across, and a twist. */
const SHOT_VERT = /* glsl */ `
in vec4 iPaint; out vec2 vP; out vec4 vPaint; out vec3 vN; out float vZ; uniform vec4 uBend; uniform float uHigh;
void main(){
  vPaint = iPaint; vP = vec2(uv.x * 2. - 1., uv.y); float r = fract(iPaint.z * 7.13), q = fract(iPaint.z * 3.77); vec3 p = position, n = normal;
  if (uBend.w > .5) { float a = uBend.x * (r - .35), b = uBend.y * (q - .3), c = uBend.z * (fract(iPaint.z * 5.9) - .5), y = uv.y - .5, x = position.x; p.z += a * x * x * 3. + b * y * y * 1.6 + c * x * y * 3.; n = normalize(vec3(-(a * x * 6. + c * y * 3.), -(b * y * 3.2 + c * x * 3.), 1.)); }
  vec4 w = instanceMatrix * vec4(p, 1.); vN = normalize(mat3(instanceMatrix) * n); vZ = w.z / uHigh; gl_Position = projectionMatrix * viewMatrix * w;
}`
/** paint: writes vec3 c, float a, float rough and may lean n. */
export const shotMaterial = (paint: string, high: number, bend?: readonly [number, number, number], more = '') => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, side: THREE.DoubleSide, toneMapped: false, uniforms: { uBend: { value: new THREE.Vector4(...(bend ?? [0, 0, 0]), bend ? 1 : 0) }, uHigh: { value: high } }, vertexShader: SHOT_VERT,
  fragmentShader: /* glsl */ `layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; in vec2 vP; in vec4 vPaint; in vec3 vN; in float vZ; ${LEAF}\n${more}
  void main(){ vec3 c = vec3(.2), n = normalize(vN) * (gl_FrontFacing ? 1. : -1.); float a = 1., rough = .8; if (n.z < 0.) n = -n;
  ${paint}
  if (a < .5) discard; o0 = vec4(c, 1.); o1 = vec4(n.xy * .5 + .5, clamp(vZ, 0., 1.), rough); }`,
})
/**
 * What a picture was taken with goes 300 pictures later. A program that is thrown away right after it was built is an error on the graphics card,
 * and the next picture of the same kind needs the same one, so it does not have to be built again.
 */
const used: { m: THREE.Material; left: number }[] = []
export const later = (m: THREE.Material) => { used.push({ m, left: 300 }) }
export const tidy = () => { for (let i = used.length; i--;) if (--used[i]!.left <= 0) used.splice(i, 1)[0]!.m.dispose() }
/** Many of one shape. */
export function many(g: THREE.BufferGeometry, m: THREE.Material, list: readonly Thing[]) {
  const x = new THREE.InstancedMesh(g, m, Math.max(1, list.length)), p = new Float32Array(list.length * 4); list.forEach((t, i) => { x.setMatrixAt(i, t.at); p.set(t.paint, i * 4) }); g.setAttribute('iPaint', new THREE.InstancedBufferAttribute(p, 4)); x.count = list.length; x.frustumCulled = false
  return x
}
/** Photographs things in the plane x, y from z above: colour, and slope, height and roughness. */
export function photograph(r: GL, things: readonly THREE.Object3D[], w: number, h: number, frame: readonly [number, number, number, number], o: { clear?: THREE.ColorRepresentation; alpha?: number; samples?: number } = {}) {
  const rt = new THREE.WebGLRenderTarget(w, h, { count: 2, samples: o.samples ?? 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 }), s = new THREE.Scene(), cam = new THREE.OrthographicCamera(frame[0], frame[1], frame[3], frame[2], 0.1, 60); rt.textures[0]!.colorSpace = THREE.SRGBColorSpace
  for (const t of things) s.add(t); cam.position.z = 30; cam.updateMatrixWorld()
  const before = r.getRenderTarget(), auto = r.autoClear, tone = r.toneMapping, col = r.getClearColor(new THREE.Color()), al = r.getClearAlpha(), sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false
  r.toneMapping = THREE.NoToneMapping; r.autoClear = false; r.setRenderTarget(rt); r.setClearColor(o.clear ?? '#000000', o.alpha ?? 0); r.clear(); r.render(s, cam)
  r.setRenderTarget(before); r.autoClear = auto; r.toneMapping = tone; r.setClearColor(col, al); r.shadowMap.autoUpdate = sh
  for (const t of things) { const x = t as THREE.Mesh; x.geometry?.dispose(); if (x.material) later(x.material as THREE.Material); (x as THREE.InstancedMesh).dispose?.() }
  return rt
}
const Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3()
export const lay = (x: number, y: number, z: number, turn: number, size: number | readonly [number, number, number], lean = 0, roll = 0) => new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(lean, roll, turn, 'ZXY')), typeof size === 'number' ? S.setScalar(size) : S.set(...size))
/** A flat piece, one long, stalk at y = 0, one wide. */
export const slip = (cols: number, rows: number) => new THREE.PlaneGeometry(1, 1, cols, rows).translate(0, 0.5, 0)

// ---- The four layers --------------------------------------------------------

/** Metres that one picture covers. */
export const TILE = 2
const LAYERS = 4
/** Layers: 0 needles, 1 leaves, 2 moss, 3 trodden earth. */
interface Floors { color: THREE.WebGLArrayRenderTarget; map: THREE.WebGLArrayRenderTarget }
export const floorTiles = { tFC: { value: null as THREE.Texture | null }, tFM: { value: null as THREE.Texture | null } }
let floors: Floors | null = null

/** Copies what sticks out over the edge to the other side, so that the picture repeats. */
const wrapped = (list: Thing[], reach: number) => { const out = [...list]; for (const t of list) { const e = t.at.elements, x = e[12]!, y = e[13]!, sx = x < reach ? TILE : x > TILE - reach ? -TILE : 0, sy = y < reach ? TILE : y > TILE - reach ? -TILE : 0; for (const [a, b] of [[sx, 0], [0, sy], [sx, sy]] as const) if ((a || b) && (a === sx && b === sy ? true : a !== 0 || b !== 0)) { if (a && b && !(sx && sy)) continue; const m = t.at.clone(); m.elements[12] = x + a; m.elements[13] = y + b; out.push({ at: m, paint: t.paint }) } } return out }
const BASE = (c: string, k: number) => `vec2 q = vP * vec2(.5, 1.) + .5; float g = lfN(q * 90.) * .5 + lfN(q * 210.) * .5; c = ${c} * (.55 + g * ${k.toFixed(2)}); rough = .95;`
const under = (color: string, k: number) => { const m = shotMaterial(BASE(color, k), 1), g = new THREE.PlaneGeometry(TILE * 1.02, TILE * 1.02).translate(TILE / 2, TILE / 2, 0); return many(g, m, [{ at: new THREE.Matrix4(), paint: [0, 0, 0, 1] }]) }
const LEAF_SHOT = /* glsl */ `float rib; vec4 l = leaf(vP, vPaint.y, vPaint.z, vPaint.x, rib); c = l.rgb * vPaint.w; a = l.a; if (!gl_FrontFacing) c = mix(c, vec3(dot(c, vec3(.33))) * vec3(1.5, 1.2, .9), .45); n = normalize(n + vec3(vP.x * rib * .2, 0., 0.)); rough = .5 + .3 * fract(vPaint.z * 9.1);`
const NEEDLE_SHOT = /* glsl */ `c = mix(vec3(.05, .026, .013), vec3(.235, .115, .042), vPaint.x) * vPaint.w; c = mix(c, vec3(.075, .085, .025), step(.94, fract(vPaint.z * 17.))); rough = .7; n = normalize(n + vec3(vP.x * .5, 0., 0.));`
const TWIG_SHOT = /* glsl */ `float g = lfN(vP * vec2(3., 60.) + vPaint.z * 50.); c = mix(vec3(.05, .034, .024), vec3(.17, .125, .09), vPaint.x) * (.55 + g * .8) * vPaint.w; float w = 1. - vP.y * .35; a = step(abs(vP.x), w); n = normalize(vec3(vP.x / w * 1.1, 0., 1.)); n = n; rough = .85;`
const CRUMB_SHOT = /* glsl */ `float d = length(vP * vec2(1., 2.) - vec2(0., 1.)); a = step(d, .8 + .2 * lfN(vP * 3. + vPaint.z * 30.)); c = mix(vec3(.022, .014, .009), vec3(.085, .055, .034), vPaint.x) * (.7 + .6 * lfN(vP * 6. + vPaint.z * 9.)) * vPaint.w; n = normalize(vec3((vP * vec2(1., 2.) - vec2(0., 1.)) * .9, 1.)); rough = .95;`
/** One feathery sprig of moss. */
export const MOSS_SHOT = /* glsl */ `float w = .85 * pow(sin(3.1416 * pow(vP.y, .8)), .8), s = abs(fract((vP.y - abs(vP.x) * .32) * 11.) - .5) * 2.; a = max(step(abs(vP.x), w) * step(s, .78), step(abs(vP.x), .1));
  c = mix(vec3(.016, .030, .006), vec3(.115, .165, .022), clamp(vPaint.x * .75 + vP.y * .35 - abs(vP.x) * .1, 0., 1.)) * vPaint.w; rough = .9; n = normalize(n + vec3(vP.x * .5, .2, 0.));`
const round = (r: Rng) => r.next() * TAU
function shootLayer(gl: GL, k: number, px: number) {
  const r = new Rng(90 + k), list = (n: number, f: (i: number, t: number) => Thing, reach: number) => wrapped(Array.from({ length: n }, (_, i) => f(i, i / n)), reach), HIGH = 0.09, on = () => r.range(0, TILE), things: THREE.Object3D[] = []
  const leaves = (n: number, z0: number, z1: number, age: () => number, size = 1) => many(slip(4, 5), shotMaterial(LEAF_SHOT, HIGH, [0.9, 0.55, 0.9]), list(n, (_, t) => { const oak = r.chance(0.16), s = r.range(0.052, 0.088) * size * (oak ? 1.25 : 1); return { at: lay(on(), on(), lerp(z0, z1, t), round(r), s, r.range(-0.3, 0.3), r.range(-0.35, 0.35)), paint: [age(), oak ? 1 : r.chance(0.08) ? 2 : 0, r.next(), r.range(0.62, 1.15)] } }, 0.1))
  const needles = (n: number, z0: number, z1: number, dark = 1) => many(slip(1, 1), shotMaterial(NEEDLE_SHOT, HIGH), list(n, (_, t) => ({ at: lay(on(), on(), lerp(z0, z1, t), round(r), [r.range(0.0011, 0.0019), r.range(0.011, 0.021), 1], r.range(-0.2, 0.2)), paint: [r.next() ** 1.3, 0, r.next(), dark * lerp(0.45, 1.1, t)] }), 0.03))
  const twigs = (n: number, z0: number, z1: number, long = 0.16) => many(slip(1, 4), shotMaterial(TWIG_SHOT, HIGH), list(n, () => { const l = r.range(0.03, long); return { at: lay(on(), on(), r.range(z0, z1), round(r), [0.0022 + l * 0.022, l, 1], r.range(-0.04, 0.04)), paint: [r.next(), 0, r.next(), r.range(0.6, 1.1)] } }, long))
  const crumbs = (n: number, z0: number, z1: number, a: number, b: number) => many(slip(1, 1), shotMaterial(CRUMB_SHOT, HIGH), list(n, (_, t) => { const s = lerp(a, b, r.next() ** 3); return { at: lay(on(), on(), lerp(z0, z1, t), round(r), s), paint: [r.next(), 0, r.next(), lerp(0.6, 1.1, t)] } }, 0.03))
  const dying = () => (r.chance(0.07) ? r.range(0.35, 0.52) : r.chance(0.45) ? r.range(0.6, 0.78) : r.range(0.76, 0.98))
  if (k === 0) things.push(under('vec3(.06, .031, .016)', 1), needles(95000, 0.002, 0.03), twigs(150, 0.016, 0.03), leaves(46, 0.03, 0.036, dying, 0.9), crumbs(500, 0.01, 0.028, 0.004, 0.014))
  else if (k === 1) things.push(under('vec3(.03, .017, .010)', 1), leaves(6800, 0.004, 0.062, dying), twigs(70, 0.045, 0.066, 0.22))
  else if (k === 2) {
    // Cushions: the sprigs lean away from the middle of theirs.
    const hills = Array.from({ length: 34 }, () => [on(), on(), r.range(0.12, 0.34)] as const), lift = (x: number, y: number) => { let h = 0, gx = 0, gy = 0; for (const [a, b, R] of hills) { let dx = x - a, dy = y - b; dx -= Math.round(dx / TILE) * TILE; dy -= Math.round(dy / TILE) * TILE; const d = Math.hypot(dx, dy) / R; if (d < 1) { const v = (1 - d * d) ** 0.7 * R * 0.2; if (v > h) { h = v; gx = dx / R; gy = dy / R } } } return { h, gx, gy } }
    things.push(under('vec3(.018, .026, .007)', 1), many(slip(2, 2), shotMaterial(MOSS_SHOT, HIGH, [0.7, 1, 0.4]), list(86000, (_, t) => { const x = on(), y = on(), { h, gx, gy } = lift(x, y), away = Math.atan2(-gx, gy) + r.range(-1.5, 1.5); return { at: lay(x, y, 0.002 + h + t * 0.012, away, [r.range(0.0038, 0.0072), r.range(0.009, 0.02), 0.012], r.range(0.0, 0.7) - Math.hypot(gx, gy) * 0.2, r.range(-0.5, 0.5)), paint: [clamp(t * 0.7 + r.range(-0.1, 0.4)), 0, r.next(), lerp(0.42, 1.12, t) * r.range(0.8, 1.15) * lerp(0.75, 1.08, clamp(h * 24))] } }, 0.05)), needles(2600, 0.02, 0.06), leaves(22, 0.055, 0.075, dying, 0.8))
  } else things.push(under('vec3(.034, .021, .013)', 1), crumbs(26000, 0.001, 0.014, 0.003, 0.012), needles(16000, 0.008, 0.016), leaves(1500, 0.006, 0.02, () => r.range(0.74, 1), 0.85), twigs(90, 0.012, 0.018, 0.1), crumbs(3500, 0.012, 0.02, 0.003, 0.01))
  const shot = photograph(gl, things, px, px, [0, TILE, 0, TILE]), [t, h] = shot.textures as [THREE.Texture, THREE.Texture], u = { t: { value: t }, h: { value: h } }
  // What lies deeper than its surroundings gets less light.
  const DARK = /* glsl */ `uniform sampler2D t, h; float dark(){ float z = textureLod(h, vUv, 0.).b, d = 0.; for (float l = 2.; l < 7.; l++) d += clamp((textureLod(h, vUv, l).b - z) * 5., -.12, .8); return clamp(1.04 - d * .42, .16, 1.); }`
  drawInto(floors!.color, `${DARK} void main(){ float a = dark(); o = vec4(texture(t, vUv).rgb * mix(.62, 1., a), a); }`, u, k)
  drawInto(floors!.map, `uniform sampler2D t, h; void main(){ vec4 a = texture(h, vUv); vec3 n = vec3(a.xy * 2. - 1., 0.); n.z = sqrt(max(.12, 1. - dot(n.xy, n.xy))); o = vec4(clamp(-n.xy / n.z * .5, -1., 1.) * .5 + .5, a.a, a.b); }`, u, k)
  shot.dispose()
}
const asked = new WeakSet<GL>()
/** Takes the pictures once per graphics card. */
export function floorPictures(ctx: Ctx) {
  const gl = glOf(ctx); if (plain.on || asked.has(gl)) return; asked.add(gl)
  onBake(() => {
    const px = ctx.renderer.quality === 2 ? 2048 : 1024, make = (srgb: boolean) => new THREE.WebGLArrayRenderTarget(px, px, LAYERS, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: 8 })
    floors?.color.dispose(); floors?.map.dispose(); floors = { color: make(true), map: make(false) }
    for (let k = 0; k < LAYERS; k++) shootLayer(gl, k, px)
    floorTiles.tFC.value = floors.color.texture; floorTiles.tFM.value = floors.map.texture
  })
}

// ---- Shaders of the land ----------------------------------------------------

/** Reads one layer so that no grid of repeats shows. s: slope, r: roughness, h: height. */
export const PLY = /* glsl */ `
uniform mediump sampler2DArray tFC, tFM;
struct Ply { vec3 c; vec2 s; float r, h, ao; };
Ply ply(float k, vec2 uv, vec2 ux, vec2 uy, float far, float pick){
  Ply p; float i = floor(pick), f = smoothstep(.3, .7, fract(pick)); vec2 oa = fract(vec2(i * .371, i * .713)), ob = fract(vec2(i + 1.) * vec2(.371, .713)); vec4 a, b;
  if (f <= 0.) { a = textureGrad(tFC, vec3(uv + oa, k), ux, uy); b = textureGrad(tFM, vec3(uv + oa, k), ux, uy); }
  else if (f >= 1.) { a = textureGrad(tFC, vec3(uv + ob, k), ux, uy); b = textureGrad(tFM, vec3(uv + ob, k), ux, uy); }
  else { a = mix(textureGrad(tFC, vec3(uv + oa, k), ux, uy), textureGrad(tFC, vec3(uv + ob, k), ux, uy), f); b = mix(textureGrad(tFM, vec3(uv + oa, k), ux, uy), textureGrad(tFM, vec3(uv + ob, k), ux, uy), f); }
  if (far > 0.) { vec4 c = textureGrad(tFC, vec3(uv.yx * .23 + .3, k), ux.yx * .23, uy.yx * .23); a = mix(a, c, far * .6); }
  p.c = a.rgb; p.ao = a.a; p.s = (b.xy * 2. - 1.) * 2.; p.r = b.z; p.h = b.w; return p;
}`
/** What lies where: x needles, y leaves, z moss, w trodden. Plants ask the same. m: the mask of the land. */
export const FLOOR_AT = /* glsl */ `
uniform sampler2D tMask; uniform vec4 uMask;
vec4 maskAt(vec2 q){ return textureLod(tMask, (q + uMask.x) * uMask.y, 0.); }
vec4 floorAt(vec4 m, vec4 m1, vec4 m2, float steep){
  float n = m1.g * .5 + m2.g * .5 - .5, needles = smoothstep(.36, .62, m.r + n * .7), moss = smoothstep(.47, .66, m.g * .52 + m2.r * .36 + m1.r * .3 + n * .95 - m.b * .1 + steep * .4), path = smoothstep(.25, .8, m.a + n * .6);
  return vec4(needles, 1. - needles, moss * (1. - path * .9), path * .5);
}`
const LAND_VERT = /* glsl */ `
#include <common>
attribute vec3 iTile; uniform highp sampler2D tHeight; uniform vec4 uGrid, uSteps; uniform vec3 uEye; varying highp vec3 vLand;
float landAt(ivec2 p){ return texelFetch(tHeight, clamp(p, ivec2(0), ivec2(int(uGrid.w))), 0).r; }`
const LAND_POS = /* glsl */ `
vec3 transformed;
{
  int l = int(iTile.z + .5), s = 1 << l; ivec2 g = ivec2(iTile.xy + position.xz + .5), o = (g / s) & 1;
  vec2 at = uGrid.xy + vec2(g) * uGrid.z; float h = landAt(g), c = h;
  if (o.x + o.y > 0) { ivec2 e = o * s; c = (landAt(g - e) + landAt(g + e)) * .5; }
  float far = l == 0 ? uSteps.x : l == 1 ? uSteps.y : l == 2 ? uSteps.z : 1e9, k = smoothstep(far * .72, far * .98, distance(at, uEye.xz));
  transformed = vec3(at.x, mix(h, c, k) - position.y * uGrid.z * float(s) * 1.2, at.y); vLand = transformed;
}`
const LAND_PARS = /* glsl */ `
#include <common>
varying highp vec3 vLand; uniform vec3 uEye; uniform sampler2D tLie, tMacro; uniform vec4 uGrid, uReal, uPress[12], uPressAt; vec3 gN; float gR;
${PLY}${FLOOR_AT}`
const LAND_COLOR = /* glsl */ `
{
  vec2 q = vLand.xz, dx = dFdx(q), dy = dFdy(q); vec4 lie = texture2D(tLie, (q - uGrid.xy) / (uGrid.z * uGrid.w)); float dist = distance(vLand, uEye), far = smoothstep(9., 46., dist);
  vec3 N = vec3(lie.x * 2. - 1.004, 0., lie.y * 2. - 1.004); N.y = sqrt(max(.05, 1. - dot(N.xz, N.xz)));
  vec4 m1 = texture2D(tMacro, mat2(.829, .559, -.559, .829) * q / 41.), m2 = texture2D(tMacro, mat2(.921, -.39, .39, .921) * q / 7.7 + .3), m3 = texture2D(tMacro, q.yx / 2.6 + .1), m = maskAt(q), w = floorAt(m, m1, m2, 1. - N.y);
  float pick = (m1.r + m2.r * .6) * 5.; vec2 z = q / ${TILE.toFixed(1)}, zx = dx / ${TILE.toFixed(1)}, zy = dy / ${TILE.toFixed(1)};
  vec3 c = vec3(0.); vec2 s = vec2(0.); float r = 0., ao = 0., sum = 0.;
  // The higher of two materials shows first: leaves on moss, moss between needles.
  #define LAY(W, K, UP, TINT) if (W > .012) { Ply p = ply(K, z, zx, zy, far, pick + K * 2.3); float k = pow(W * (.1 + p.h * 1.6 + UP), 2.2); c += p.c * TINT * k; s += p.s * k; r += p.r * k; ao += p.ao * k; sum += k; }
  float open = 1. - w.z * .75, top = 1. - w.w * .85;
  LAY(w.x * open * top, 0., .12, (.82 + m2.r * .4) * vec3(1.))
  LAY(max(w.y, .5 * smoothstep(.38, .62, m3.g)) * open * top, 1., .02, (.8 + m2.a * .45) * mix(vec3(1.), vec3(.82, .8, .78), m.g))
  LAY(w.z, 2., .16, (.72 + m1.r * .55) * (.62 + .78 * m3.g) * mix(vec3(1.), vec3(1.25, 1.08, .75), smoothstep(.4, .8, m2.a) * .7))
  LAY(w.w, 3., .1, vec3(1.))
  c /= sum; s /= sum; r /= sum; ao /= sum;
  gN = normalize(N - vec3(s.x, 0., s.y) * mix(1., .55, far));
  float damp = smoothstep(.35, .75, m.g * .8 + m2.a * .3), wet = max(uReal.x, damp * .45 * (1. - w.z)); gR = mix(clamp(r + .08, .5, 1.), .38, wet * .8); c *= 1. - wet * .38;
  // Grass that is too small to be drawn far away still colours a clearing.
  float g = m.b * smoothstep(12., 40., dist); c = mix(c, vec3(.075, .078, .026) * (.6 + m2.g * .8), g * .7);
  // Under a foot or a lying body it is dark, in the shade too; where a hoof came down the earth shows.
  if (distance(q, uPressAt.xy) < uPressAt.z + 1.5) for (int i = 0; i < 12; i++) {
    vec4 u = uPress[i]; if (u.w < .02) continue; float d = distance(q, u.xy);
    if (i > 5 && u.z < .25) c = mix(c, vec3(.034, .023, .015) * (.6 + m3.g * .9), .8 * u.w * smoothstep(.095, .05, d + (m3.r - .5) * .05));
    else if (u.z < .25) c *= 1. - .66 * min(u.w, 1.) * exp(-d * d / .0095);
    else if (u.w > .7) c *= 1. - .6 * min(u.w, 1.) * exp(-d * d / (u.z * u.z * .7));
  }
  c = mix(vec3(dot(c, vec3(.3, .6, .1))), c, .86) * vec3(.94, 1., .98); diffuseColor.rgb = c * mix(vec3(1.), vec3(.74, .8, .62), far); gN = normalize(gN);
}`

/** Between needles and leaves no sky is mirrored: without this the whole floor turns blue at a flat angle. */
const DULL = 'reflectedLight.indirectSpecular *= .2 + .5 * (1. - gR); reflectedLight.directSpecular *= .35 + .6 * (1. - gR);'
/** Uniforms that let plants read the land. */
export interface Lies { [k: string]: { value: unknown } }
export class Floor {
  readonly object = new THREE.Group(); readonly land: Terrain
  /** For plants: heights, mask, where the eye is. */ readonly lies: Lies
  private readonly eye = new THREE.Vector3(); private readonly look = new THREE.Vector4(); private readonly trash: { dispose(): void }[] = []
  constructor(readonly ctx: Ctx, readonly wood: Wood) {
    floorPictures(ctx)
    const t = (this.land = terrain(ctx, { size: wood.side, height: wood.height, horizon: false, bounds: true, hills: 0, view: 700 })), own = t.lieOfLand
    const mask = new THREE.DataTexture(wood.mask, wood.m, wood.m); mask.minFilter = mask.magFilter = THREE.LinearFilter; mask.needsUpdate = true
    this.lies = { tHeight: own.tHeight, tLie: own.tLie, uGrid: own.uGrid, tMask: { value: mask }, uMask: { value: new THREE.Vector4(wood.side / 2, 1 / wood.side, 0, 0) }, tMacro: sharedUniforms({ value: new THREE.Vector4() }).tMacro, uEye: { value: this.eye }, uLook: { value: this.look }, uTime: shared.time, uWind: shared.wind }
    const m = new THREE.MeshStandardMaterial({ roughness: 0.9 })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, sharedUniforms({ value: new THREE.Vector4() }), this.lies, floorTiles, press, { uSteps: { value: new THREE.Vector4(70, 165, 380, 1e9) } })
      s.vertexShader = s.vertexShader.replace('#include <common>', LAND_VERT).replace('#include <begin_vertex>', LAND_POS)
      if (!plain.on) s.fragmentShader = s.fragmentShader.replace('#include <common>', LAND_PARS).replace('#include <color_fragment>', LAND_COLOR).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);').replace('#include <aomap_fragment>', DULL)
    }
    m.customProgramCacheKey = () => 'wildland'; m.color.set(plain.on ? '#4a3524' : '#ffffff')
    t.object.traverse((o) => { if (/^land\d$/.test(o.name)) (o as THREE.Mesh).material = m })
    this.trash.push(m, mask)
    if (!plain.on) this.litter()
    this.object.add(new Hook(() => this.frame())); this.object.name = 'floor'; ctx.scene.add(this.object)
  }
  height(x: number, z: number) { return this.wood.height(x, z) }

  /** Leaves and twigs that lie on top, around the eye. */
  private litter() {
    const q = this.ctx.renderer.quality, R = [4.5, 7, 9][q]!, per = [8, 20, 34][q]!, L = R * 2, n = Math.round(L * L * per)
    this.carpet(slip(2, q === 2 ? 4 : 3), n, L, 0); if (q === 2) this.carpet(slip(1, 2), 40 * 40 * 6, 40, 0); this.carpet(twigShape(), Math.round(L * L * [0.5, 1.1, 1.7][q]!), L, 1)
    if (q) { this.carpet(coneShape(), Math.round(L * L * 0.22), L, 2); this.carpet(sprigs(), Math.round(100 * (q === 2 ? 95 : 45)), 10, 3) }
  }
  private carpet(g0: THREE.BufferGeometry, n: number, L: number, what: 0 | 1 | 2 | 3) {
    const g = new THREE.InstancedBufferGeometry(), r = new Rng(n + what), off = new Float32Array(n * 2), rnd = new Float32Array(n * 4), side = Math.ceil(Math.sqrt(n)); g.index = g0.index; for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, g0.getAttribute(k))
    for (let i = 0; i < n; i++) { off[i * 2] = ((i % side) + r.next()) / side; off[i * 2 + 1] = (Math.floor(i / side) + r.next()) / side; for (let e = 0; e < 4; e++) rnd[i * 4 + e] = r.next() }
    g.setAttribute('iOff', new THREE.InstancedBufferAttribute(off, 2)); g.setAttribute('iRnd', new THREE.InstancedBufferAttribute(rnd, 4)); g.instanceCount = n
    const m = new THREE.MeshStandardMaterial({ side: what % 3 ? THREE.FrontSide : THREE.DoubleSide, roughness: 0.62, alphaToCoverage: !what })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.lies, { uL: { value: L } })
      s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */ `#include <common>\nattribute vec2 iOff; attribute vec4 iRnd; uniform highp sampler2D tHeight; uniform sampler2D tMacro; uniform vec4 uGrid, uLook; uniform vec3 uEye; uniform float uL; varying vec2 vP; varying vec4 vPaint;\n${FLOOR_AT}\n${LAND_AT}`)
        .replace('#include <beginnormal_vertex>', /* glsl */ `
        vec2 q = mod(iOff * uL - uEye.xz + uL * .5, uL) - uL * .5 + uEye.xz; float dist = distance(q, uEye.xz); vec3 objectNormal = vec3(0., 1., 0.), transformed = vec3(0.); vPaint = vec4(0.); vP = vec2(uv.x * 2. - 1., uv.y);
        if (dist < 1.2 || dot((q - uEye.xz) / dist, uLook.xy) > uLook.z) {
          vec4 m1 = textureLod(tMacro, mat2(.829, .559, -.559, .829) * q / 41., 0.), m2 = textureLod(tMacro, mat2(.921, -.39, .39, .921) * q / 7.7 + .3, 0.), m = maskAt(q), w = floorAt(m, m1, m2, 0.); vec3 N; float y = groundAt(q, N);
          float keep = ${what === 0 ? 'mix(.2, 1., w.y) * (1. - w.w * .5) * (1. - m.b * .55)' : what === 1 ? '.75 * (1. - m.b * .8) * (1. - w.w * .7)' : what === 2 ? 'w.x * (1. - m.b)' : 'smoothstep(.35, .8, w.z)'}, grow = smoothstep(iRnd.x - .05, iRnd.x + .1, keep) * smoothstep(uL * .5, uL * .36, dist);
          if (grow > .02) {
            float a = iRnd.y * 6.2832, c = cos(a), s = sin(a), r2 = fract(iRnd.y * 91.7), r3 = fract(iRnd.z * 57.3); vec3 p = position, n = normal;
            ${what === 0 ? /* glsl */ `float size = mix(.05, .088, iRnd.z) * grow; vec3 b = vec3(2.4 * (r2 - .3), 1.5 * (r3 - .25), 2.2 * (iRnd.w - .5)); float v = uv.y - .5; p = vec3(p.x, b.x * p.x * p.x + b.y * v * v + b.z * p.x * v * 1.5, v); n = normalize(vec3(-(2. * b.x * p.x + b.z * 1.5 * v), 1., -(2. * b.y * v + b.z * 1.5 * p.x)));
            float tilt = (r3 - .5) * 1.3, ct = cos(tilt), st = sin(tilt); p = vec3(p.x, p.y * ct - p.z * st, p.y * st + p.z * ct) * size; n = vec3(n.x, n.y * ct - n.z * st, n.y * st + n.z * ct); p.y += .012 + abs(st) * size * .42 + iRnd.w * .012;`
              : what === 1 ? 'float size = mix(.08, .62, iRnd.z * iRnd.z) * grow; p *= vec3(size * .8 + .1, size * .8 + .1, size); p.y += .006 + size * .012;' : what === 2 ? 'float size = mix(.045, .085, iRnd.z) * grow; p *= size; p.y += size * .17;' : 'p *= mix(.014, .034, iRnd.z) * grow; p.y -= .004;'}
            p.xz = vec2(p.x * c + p.z * s, -p.x * s + p.z * c); n.xz = vec2(n.x * c + n.z * s, -n.x * s + n.z * c);
            transformed = vec3(q.x, y - dot(N.xz, p.xz) / N.y, q.y) + p; objectNormal = normalize(n + vec3(N.x, 0., N.z)); vPaint = vec4(iRnd.x < .07 ? .42 : mix(.6, .97, fract(iRnd.x * 13.7)), fract(iRnd.z * 7.) < .15 ? 1. : 0., iRnd.w, .7 + .5 * fract(iRnd.w * 31.));
          }
        }`).replace('#include <begin_vertex>', '')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vP; varying vec4 vPaint;\n${LEAF}`).replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif ((vec4(normal, 0.) * viewMatrix).y < 0.) { normal = -normal; nonPerturbedNormal = normal; }').replace('#include <map_fragment>', what === 0
        ? 'float rib; { vec4 l = leaf(vP, vPaint.y, vPaint.z, vPaint.x, rib); if (l.a < .02) discard; diffuseColor = vec4(gl_FrontFacing ? l.rgb : mix(l.rgb, vec3(dot(l.rgb, vec3(.33))) * vec3(1.45, 1.2, .92), .5), l.a); diffuseColor.rgb *= vPaint.w; /* No leaf shines out of the floor. */ diffuseColor.rgb *= min(1., .085 / max(dot(diffuseColor.rgb, vec3(.3, .6, .1)), .001) * .8 + .2); }'
        : `{ float g = lfN(vP * ${what === 1 ? 'vec2(3., 24.)' : 'vec2(9., 9.)'} + vPaint.z * 50.); diffuseColor.rgb = ${what === 3 ? 'mix(vec3(.018, .030, .007), vec3(.10, .14, .022), clamp(vP.y * .8 + vPaint.z * .3, 0., 1.))' : what === 1 ? 'mix(vec3(.045, .032, .022), vec3(.15, .115, .08), vPaint.w - .5)' : 'mix(vec3(.05, .026, .014), vec3(.16, .09, .045), g)'} * (.5 + g * .9); }`)
    }
    m.customProgramCacheKey = () => `wildlitter${what}`; if (!what) share(m)
    const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.receiveShadow = true; x.castShadow = false; x.userData.noBounce = true; x.renderOrder = 2; this.object.add(x); this.trash.push(g, m)
  }
  private frame() {
    const cam = this.ctx.camera, e = cam.matrixWorld.elements; this.eye.setFromMatrixPosition(cam.matrixWorld)
    const fx = -e[8]!, fz = -e[10]!, l = Math.hypot(fx, fz) || 1, down = Math.abs(e[9]!), half = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect); this.look.set(fx / l, fz / l, down > 0.75 ? -2 : Math.cos(Math.min(3, half + 0.12 + down * 0.7)), 0)
  }
  dispose() { this.object.removeFromParent(); this.land.dispose(); for (const x of this.trash) x.dispose() }
}
/** Height and slope of the ground for a plant. The same two triangles a cell that are drawn. */
export const LAND_AT = /* glsl */ `
float groundAt(vec2 q, out vec3 N){
  vec2 g = clamp((q - uGrid.xy) / uGrid.z, vec2(0.), vec2(uGrid.w - .001)), f = fract(g); ivec2 p = ivec2(g); float a = texelFetch(tHeight, p, 0).r, d = texelFetch(tHeight, p + 1, 0).r, b = texelFetch(tHeight, p + ivec2(1, 0), 0).r, c = texelFetch(tHeight, p + ivec2(0, 1), 0).r;
  vec2 k = f.x > f.y ? vec2(b - a, d - b) : vec2(d - c, c - a); N = normalize(vec3(-k.x, uGrid.z, -k.y)); return a + dot(k, f);
}`
/** A twig along z, a little crooked, with one fork. */
function twigShape() {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], tube = (path: [number, number, number][], r0: number, r1: number) => { const base = pos.length / 3, s = 4; path.forEach((p, i) => { const t = i / (path.length - 1), r = lerp(r0, r1, t); for (let k = 0; k < s; k++) { const a = (k / s) * TAU; pos.push(p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r, p[2]); nor.push(Math.cos(a), Math.sin(a), 0); uv.push(k / s, t) } }); for (let i = 0; i < path.length - 1; i++) for (let k = 0; k < s; k++) { const a = base + i * s + k, b = base + i * s + ((k + 1) % s); idx.push(a, a + s, b, b, a + s, b + s) } }
  tube([[0, 0.02, -0.5], [0.05, 0, -0.15], [-0.03, 0.04, 0.2], [0.04, 0.06, 0.5]], 0.013, 0.004); tube([[0.02, 0.02, -0.02], [0.14, 0.08, 0.16], [0.18, 0.07, 0.3]], 0.008, 0.003)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx.map((_, i) => idx[i - (i % 3) + (2 - (i % 3))]!)); return g
}
/** A few shoots of moss. */
function sprigs() { const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = []; for (let i = 0; i < 6; i++) { const a = i * 2.4, r = 0.15 + i * 0.13, x = Math.cos(a) * r, z = Math.sin(a) * r, b = pos.length / 3, h = 0.55 + ((i * 0.37) % 0.4), c = Math.cos(a + 1), s = Math.sin(a + 1); pos.push(x - c * 0.13, 0, z - s * 0.13, x + c * 0.13, 0, z + s * 0.13, x * 1.8, h, z * 1.8); for (let k = 0; k < 3; k++) nor.push(x * 0.6, 0.8, z * 0.6); uv.push(0, 0, 1, 0, 0.5, 1); idx.push(b, b + 1, b + 2) } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g }
/** A cone of a spruce, with scales. */
function coneShape() {
  const g = new THREE.CylinderGeometry(0.12, 0.17, 1, 7, 6), p = g.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = Math.sin(clamp(y + 0.5) * Math.PI) ** 0.45 * (Math.round((y + 0.5) * 6) % 2 ? 1.12 : 0.86); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k) }
  g.rotateX(Math.PI / 2); g.computeVertexNormals(); return g
}
