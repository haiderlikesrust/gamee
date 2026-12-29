import * as THREE from 'three'
import { clamp, toColor, type ColorLike } from '../engine/math'
import { plain } from '../engine/plain'
import { loadTexture, shared } from '../engine/materials'
import type { Ctx } from '../engine/types'
import { sharedUniforms } from './surface'
import { Hook, type LandLook, type Terrain, type XZ } from './terrain'
import { LEAF_LIGHT } from './trees'

// Grass and wild flowers around the camera: photographed tufts on square plots of
// land. The processor only lists the plots in the picture, chance that belongs to
// the place puts the same tufts there every time, and the graphics card asks the
// terrain for height, soil and shade at every tuft.

/** Shares of the eight plants; 0 leaves one out. */
export interface GrassMix { green?: number; dry?: number; seeds?: number; weeds?: number; daisies?: number; buttercups?: number; ferns?: number; reeds?: number }
export interface FoliageOptions {
  terrain?: Terrain
  /** Without a terrain: middle and half side of the area that has grass. Default 60 m around the origin. */ at?: XZ; radius?: number
  /** 1 is a meadow, 0.4 a grazed field. */ density?: number
  /** Height of the plants against life size. Default 1. */ height?: number
  mix?: GrassMix
  /** Default: the look of the terrain. */ look?: LandLook
  /** Nothing grows where this returns true, for example under a house. A number from 0 to 1 thins it out. */ avoid?: (x: number, z: number) => boolean | number
  /** Metres to the last tufts. Default 60, less on phones. */ reach?: number
  /** Colours of dry and lush ground without a terrain. */ ground?: readonly [ColorLike, ColorLike]
}
const MIX: Record<LandLook, Required<GrassMix> & { density: number; height: number }> = {
  temperate: { green: 1, dry: 0.55, seeds: 0.22, weeds: 0.1, daisies: 0.05, buttercups: 0.035, ferns: 0.5, reeds: 1, density: 1, height: 1 },
  dry: { green: 0.25, dry: 1, seeds: 0.3, weeds: 0.05, daisies: 0.03, buttercups: 0.02, ferns: 0.1, reeds: 0.7, density: 0.75, height: 0.95 },
  desert: { green: 0.02, dry: 1, seeds: 0.02, weeds: 0.02, daisies: 0, buttercups: 0, ferns: 0, reeds: 0.6, density: 0.09, height: 0.9 },
  winter: { green: 0.12, dry: 1, seeds: 0.1, weeds: 0.02, daisies: 0, buttercups: 0, ferns: 0.05, reeds: 0.8, density: 0.22, height: 0.7 },
}
const FEET = 10
/** Places where grass lies flat because something is on it: a list of points in ctx.scene.userData.lying. */
const LYING = 8
/** Plots from the eye to the last tufts, and parts of a plot. Where grass is thin, its last parts are not drawn at all. */
const PLOTS = 8, PARTS = 4

const VERT = /* glsl */ `
#include <common>
attribute vec3 iPlot; uniform vec3 uPlot;
uvec3 rnd3(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
uniform highp sampler2D tHeight; uniform sampler2D tLie, tGloom, tMacro; uniform vec4 uGrid, uLay, uMixA, uMixB, uFeet[${FEET + LYING}]; uniform vec3 uEye, uWind, uTintA, uTintB, uLook; uniform float uTime, uShore, uFlatRough, uGust;
varying vec2 vU; varying vec3 vTint, vMean; varying float vH, vKeep, vTone;
float landT(ivec2 p){ int n = int(uGrid.w); p = clamp(p, ivec2(0), ivec2(n - 1)); return texelFetch(tHeight, p, 0).r - texelFetch(tLie, p, 0).a * .13; }
float landAt(vec2 q){ vec2 g = (q - uGrid.xy) / uGrid.z, i = floor(g), f = g - i; ivec2 p = ivec2(i); return mix(mix(landT(p), landT(p + ivec2(1, 0)), f.x), mix(landT(p + ivec2(0, 1)), landT(p + ivec2(1, 1)), f.x), f.y); }
const vec3 MEAN[8] = vec3[8](vec3(.132,.163,.04), vec3(.326,.222,.127), vec3(.177,.173,.069), vec3(.151,.187,.054), vec3(.17,.197,.073), vec3(.2,.21,.055), vec3(.173,.199,.043), vec3(.138,.152,.051));
const vec2 SIZE[8] = vec2[8](vec2(.5,.46), vec2(.5,.5), vec2(.42,.72), vec2(.42,.5), vec2(.38,.56), vec2(.36,.56), vec2(.72,.9), vec2(.85,1.95));`
const VERT_NORMAL = /* glsl */ `
vec3 objectNormal = vec3(0., 1., 0.); vec3 transformed = vec3(0.); vKeep = 0.;
{
  // The same tufts in the same plot, whoever looks. The first ones are spread as evenly as all of them.
  uint nth = uint(iPlot.z * uPlot.y + .5) + uint(gl_InstanceID) % uint(uPlot.y + .5); uvec2 at = uvec2(ivec2(floor(iPlot.xy + .5)) + 40000);
  vec3 r1 = vec3(rnd3(uvec3(at, nth))) / 4294967296., r2 = vec3(rnd3(uvec3(at.yx, 77777u))) / 4294967296.; vec4 iRnd = vec4((float(nth) + fract(r1.x * 512.)) / uPlot.z, r1);
  vec2 q = (iPlot.xy + fract(r2.xy + float(nth) * vec2(.75487767, .56984029) + (fract(r1.yz * 256.) - .5) * .7 / sqrt(uPlot.z))) * uPlot.x; float dist = distance(q, uEye.xz); vec2 to = (q - uEye.xz) / max(dist, .01);
  vec2 luv = (q - uGrid.xy) / (uGrid.z * uGrid.w); bool on = dist < uLay.y && (dot(to, uLook.xz) > uLook.y || dist < 3.) && all(greaterThan(luv, vec2(.002))) && all(lessThan(luv, vec2(.998)));
  if (on) {
    vec4 lie = textureLod(tLie, luv, 0.); vec3 N = vec3(lie.x * 2. - 1.004, 0., lie.y * 2. - 1.004); N.y = sqrt(max(.05, 1. - dot(N.xz, N.xz))); float steep = 1. - N.y;
    vec4 m1 = textureLod(tMacro, mat2(.829, .559, -.559, .829) * q / 67., 0.), m2 = textureLod(tMacro, mat2(.921, -.39, .39, .921) * q / 11.3 + .3, 0.), m3 = textureLod(tMacro, mat2(.454, .891, -.891, .454) * q / 291. + .6, 0.), m4 = textureLod(tMacro, q / 29. + .17, 0.);
    float n = m1.g * .6 + m2.g * .4 - .5, y = landAt(q), gloom = textureLod(tGloom, luv, 0.).r;
    // The same rules the ground is painted by: no grass on rock, soil or paths.
    float bare = max(max(smoothstep(.15, .27, steep + n * .16), lie.z * 1.3), max(smoothstep(.055, .15, steep + n * .15) * .7, smoothstep(.66, .84, m1.a * .45 + m2.r * .3 + m3.a * .25) * .7 * (1. - uFlatRough)));
    float shore = y - uShore, wet = smoothstep(1.5, .3, shore + n), reedy = smoothstep(-.75, -.45, shore) * smoothstep(.5, .1, shore + n * .8) * smoothstep(.54, .68, m4.g), lush = clamp(m3.r * .75 + m1.r * .5 - .18 - steep * 1.2, 0., 1.);
    float keep = (1. - clamp(bare, 0., 1.)) * (1. - wet) * mix(.55, 1.25, smoothstep(.25, .7, m2.b * .5 + m4.a * .5)) * uLay.z * (1. - gloom * .5) * (1. - smoothstep(.14, .46, gloom + n * .55) * .55 * (1. - uFlatRough)); keep = max(keep, reedy * uMixB.w * mix(.35, .95, smoothstep(.3, .7, m2.b))); keep *= (1. - smoothstep(uLay.y * .45, uLay.y, dist) * .92) * (1. - smoothstep(9., 24., uEye.y - y));
    float w[8]; w[0] = uMixA.x * (.25 + lush); w[1] = uMixA.y * (1.25 - lush); w[2] = uMixA.z * smoothstep(.45, .65, m4.r) * 2.; w[3] = uMixA.w * (.4 + smoothstep(.5, .7, m2.r) * 2.); w[4] = uMixB.x * smoothstep(.52, .66, m4.b) * 2.5; w[5] = uMixB.y * smoothstep(.52, .66, m4.g) * 2.5; w[6] = uMixB.z * smoothstep(.2, .45, gloom) * 1.6; w[7] = 0.;
    if (reedy > .05) { for (int i = 0; i < 7; i++) w[i] *= .12; w[0] = reedy * 1.5; w[7] = reedy * uMixB.w * (.5 + m2.r); }
    float sum = 0.; for (int i = 0; i < 8; i++) sum += w[i]; float pickAt = iRnd.y * sum; int kind = 0; for (int i = 0; i < 8; i++) { if (pickAt < w[i]) { kind = i; break; } pickAt -= w[i]; }
    float grow = smoothstep(iRnd.x - .06, iRnd.x + .1, keep) * max(smoothstep(.25, .55, shore), step(.05, reedy * uMixB.w));
    if (grow > .02) {
      vec2 size = SIZE[kind] * (.72 + iRnd.z * .55) * mix(.62, 1.12, smoothstep(.2, .75, m2.b * .4 + m1.r * .6)) * vec2(uLay.w, 1.) * uWind.z * grow; if (kind == 7) size = SIZE[7] * (.62 + iRnd.z * .55) * uWind.z; else if (reedy > .05) size.y *= 1. + reedy * 1.7;
      float a = iRnd.w * 6.2831853, c = cos(a), s = sin(a), h = position.y; vec3 p = vec3(position.x * c - position.z * s, 0., position.x * s + position.z * c) * size.x; p.y = h * size.y;
      vec2 side = vec2(c * normal.x - s * normal.z, s * normal.x + c * normal.z);
      // Wind runs over the field in waves; feet and wheels press it down.
      vec2 wd = normalize(uWind.xy + 1e-4); float wave = textureLod(tMacro, q / 46. - wd * uTime * .06, 0.).r, gust = (wave * 1.6 - .35) * uGust; p.xz += wd * h * h * size.y * (.12 + gust * (kind == 7 ? .26 : .6)); p.xz += vec2(sin(uTime * 3.1 + q.x * 1.7 + iRnd.w * 9.), cos(uTime * 2.7 + q.y * 1.9)) * h * h * size.y * .06 * (.4 + gust); p.y -= h * h * size.y * gust * .16;
      for (int i = 0; i < ${FEET + LYING}; i++) { vec4 f = uFeet[i]; if (f.w <= 0.) continue; vec2 d = q - f.xz; float l = length(d), k = smoothstep(f.w, f.w * .35, l) * step(abs(f.y - y), 1.6); p.xz += d / max(l, .05) * h * k * size.y * .75; p.y *= 1. - k * (i < ${FEET} ? .72 : .9); }
      transformed = vec3(q.x, y - .035, q.y) + p; vKeep = 1.; vH = h;
      objectNormal = normalize(N + vec3(side.x, 0., side.y) * .28 + vec3(p.x, 0., p.z) * .35);
      vU = vec2((float(kind % 4) + (iRnd.z > .5 ? uv.x : 1. - uv.x) * .985 + .0075) * .25, (kind > 3 ? 0. : .5) + uv.y * .497 + .0015);
      vTint = mix(uTintB, uTintA, lush) * (.82 + m2.b * .36) * (.86 + m1.b * .28) * (1. - gloom * .72); vMean = MEAN[kind]; vTone = kind == 7 ? .3 : kind == 6 ? .8 : kind > 3 ? .45 : .72;
    }
  }
}`
const FRAG = /* glsl */ `
if (vKeep < .5) discard;
vec4 tuft = texture2D(map, vU); vec2 td = fwidth(vU) * 1024.; float tl = max(0., log2(max(td.x, td.y)));
tuft.a *= 1. + tl * .42; diffuseColor.a = tuft.a;
{ float g = dot(tuft.rgb, vec3(.3, .6, .1)), m = dot(vMean, vec3(.3, .6, .1)); vec3 own = mix(vec3(g), tuft.rgb, .94) * .8, land = mix(vTint * (g / m), tuft.rgb * vTint / vMean, .5);
  // Petals keep their colour, stalks take the colour of the field.
  float petal = smoothstep(.12, .3, max(tuft.r, tuft.b) - tuft.g * .82) * step(vTone, .5) + smoothstep(.45, .7, g) * step(vTone, .5);
  diffuseColor.rgb = mix(own, land * vec3(1.1, 1.1, .96), vTone * (1. - clamp(petal, 0., 1.))); diffuseColor.rgb = mix(vTint * .42, diffuseColor.rgb, smoothstep(-.04, .42, vH)); }`

/** What the ground is like, baked into textures: from a terrain, or measured on any other floor. */
export interface Lie { tHeight: { value: THREE.Texture }; tLie: { value: THREE.Texture }; tGloom: { value: THREE.Texture }; uGrid: { value: THREE.Vector4 }; uShore: { value: number }; uFlatRough: { value: number }; own: THREE.Texture[] }
export function measureLand(ctx: Ctx, [cx, cz]: XZ, R: number, avoid?: (x: number, z: number) => boolean | number): Lie {
  const n = clamp(Math.ceil((R * 2) / 0.5), 32, 256), cell = (R * 2) / (n - 1), h = new Float32Array(n * n), lie = new Uint8Array(n * n * 4)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = cx - R + i * cell, z = cz - R + j * cell, y = ctx.physics.groundAt(x, z, 1e3); h[j * n + i] = Number.isFinite(y) ? y : -999; const e = Math.max(Math.abs(x - cx), Math.abs(z - cz)) > R - cell * 1.5; lie[(j * n + i) * 4 + 2] = e || !Number.isFinite(y) ? 255 : clamp(Number(avoid?.(x, z) ?? 0)) * 255 }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const g = (a: number, b: number) => h[clamp(b, 0, n - 1) * n + clamp(a, 0, n - 1)]!, dx = g(i - 1, j) - g(i + 1, j), dz = g(i, j - 1) - g(i, j + 1), l = Math.hypot(dx, dz, cell * 2), k = (j * n + i) * 4; lie[k] = (dx / l) * 127 + 128; lie[k + 1] = (dz / l) * 127 + 128 }
  const th = new THREE.DataTexture(h, n, n, THREE.RedFormat, THREE.FloatType), tl = new THREE.DataTexture(lie, n, n), tg = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat); tl.minFilter = tl.magFilter = THREE.LinearFilter; for (const t of [th, tl, tg]) t.needsUpdate = true
  return { tHeight: { value: th }, tLie: { value: tl }, tGloom: { value: tg }, uGrid: { value: new THREE.Vector4(cx - R, cz - R, cell, n) }, uShore: { value: -9999 }, uFlatRough: { value: 0 }, own: [th, tl, tg] }
}
/** Tufts of one shape for `most` parts of plots with `each` tufts. */
function carpet(most: number, each: number, quads: number, rows: number) {
  const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], plots = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3, false, each)
  for (let q = 0; q < quads; q++) { const a = (q / quads) * Math.PI + 0.2, c = Math.cos(a), s = Math.sin(a), b = pos.length / 3, off = quads > 1 ? 0.1 : 0; for (let j = 0; j <= rows; j++) for (const x of [-0.5, 0.5]) { pos.push(c * x - s * off, j / rows, s * x + c * off); nor.push(-s, 0, c); uv.push(x + 0.5, j / rows) } for (let j = 0; j < rows; j++) { const k = b + j * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) } }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
  plots.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iPlot', plots); g.instanceCount = 0
  return g
}
interface Layer { mesh: THREE.Mesh<THREE.InstancedBufferGeometry>; plots: THREE.InstancedBufferAttribute; /** Metres a side of a plot, and to the last tufts. */ side: number; reach: number; each: number }

/** Every plot that can be in reach, counted from the one under the eye, the nearest first: what they hide is then not painted for nothing. */
const AROUND = Array.from({ length: (PLOTS * 2 + 3) ** 2 }, (_, k) => [(k % (PLOTS * 2 + 3)) - PLOTS - 1, Math.floor(k / (PLOTS * 2 + 3)) - PLOTS - 1] as const).sort((p, q) => p[0] ** 2 + p[1] ** 2 - q[0] ** 2 - q[1] ** 2)

export class Foliage {
  readonly object = new THREE.Group()
  private readonly u: Record<string, { value: unknown }>
  private readonly feet = Array.from({ length: FEET + LYING }, () => new THREE.Vector4()); private readonly eye = new THREE.Vector3(); private readonly look = new THREE.Vector3(); private readonly wind = new THREE.Vector3(); private readonly gust = { value: 1 }; private readonly trash: { dispose(): void }[] = []; private readonly tall: number; private readonly mixB = new THREE.Vector4(); private readonly land: Terrain | undefined; private readonly layers: Layer[] = []; /** Most that can grow anywhere. */ private lush = 1
  constructor(readonly ctx: Ctx, o: FoliageOptions = {}) {
    const t = (this.land = o.terrain), q = ctx.renderer.quality, look = o.look ?? t?.look ?? 'temperate', def = MIX[look], mix = { ...def, ...o.mix }, land: Lie = t ? { ...t.lieOfLand, own: [] } : measureLand(ctx, o.at ?? [0, 0], o.radius ?? 60, o.avoid), reach = o.reach ?? (q === 2 ? 74 : q === 1 ? 46 : 26), tint = t ? t.tint : (o.ground ?? ['#474a31', '#6b6647']).map((c) => toColor(c)), dens = (o.density ?? 1) * def.density
    if (t && o.avoid) t.clear(o.avoid)
    this.trash.push(...land.own); this.tall = (o.height ?? 1) * def.height
    const { own: _, ...fields } = land; void _
    this.u = { ...fields, uEye: { value: this.eye }, uLook: { value: this.look }, uWind: { value: this.wind }, uGust: this.gust, uTime: shared.time, tMacro: sharedUniforms({ value: new THREE.Vector4() }).tMacro, uFeet: { value: this.feet }, uTintA: { value: tint[0] }, uTintB: { value: tint[1] }, uMixA: { value: new THREE.Vector4(mix.green, mix.dry, mix.seeds, mix.weeds) }, uMixB: { value: this.mixB.set(mix.daisies, mix.buttercups, mix.ferns, mix.reeds) } }
    // How far it shows, tufts on a square metre, cards and rows of a tuft, its width.
    const near = reach * 0.25, layers = q === 2 ? [[near, 15, 3, 2, 1.15], [reach, 2.4, 2, 1, 2.1]] : q === 1 ? [[near, 11, 2, 2, 1.35], [reach, 2, 2, 1, 2.3]] : [[reach, 3, 2, 1, 2]]
    this.lush = Math.max(1.25 * clamp(dens, 0, 1.3), mix.reeds * 0.95)
    for (const [R, per, quads, rows, wide] of layers as number[][]) {
      const side = R! / PLOTS, each = Math.max(1, Math.round(((plain.on ? 0.15 : 1) * side * side * per! * Math.min(1.4, 0.35 + dens * 0.65)) / PARTS)), most = (PLOTS * 2 + 3) ** 2 * PARTS
      const g = carpet(most, each, quads!, rows!), m = this.material(new THREE.Vector4(0, R, clamp(dens, 0, 1.3), wide), new THREE.Vector3(side, each, each * PARTS)), x = new THREE.Mesh(g, m); this.layers.push({ mesh: x, plots: g.getAttribute('iPlot') as THREE.InstancedBufferAttribute, side, reach: R!, each }); x.frustumCulled = false; x.receiveShadow = true; x.userData.noBounce = true; x.renderOrder = 3; this.object.add(x); this.trash.push(g, m)
    }
    this.object.add(new Hook(() => this.frame())); this.object.name = 'foliage'; ctx.scene.add(this.object)
  }
  private material(layer: THREE.Vector4, plot: THREE.Vector3) {
    const m = new THREE.MeshStandardMaterial({ map: loadTexture('/game-assets/real/nature/meadow.webp', { repeat: false }), alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.8, alphaToCoverage: true })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u, { uLay: { value: layer }, uPlot: { value: plot }, uGlow: { value: 0.36 } })
      s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <beginnormal_vertex>', VERT_NORMAL).replace('#include <begin_vertex>', '')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; varying vec3 vTint, vMean; varying float vH, vKeep, vTone;').replace('#include <map_fragment>', FRAG).replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;').replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}`).replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= .45 + .55 * vH; reflectedLight.indirectSpecular *= .25;')
    }
    m.customProgramCacheKey = () => 'realgrass'
    return m
  }
  private frame() {
    const { ctx, feet } = this, cam = ctx.camera, e = cam.matrixWorld.elements; this.eye.setFromMatrixPosition(cam.matrixWorld)
    const fx = -e[8]!, fz = -e[10]!, l = Math.hypot(fx, fz) || 1, down = Math.abs(e[9]!), half = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect); this.look.set(fx / l, down > 0.75 ? -2 : Math.cos(Math.min(3, half + 0.12 + down * 0.7)), fz / l)
    if (this.land?.sea) this.mixB.w = 0
    for (const l of this.layers) this.list(l)
    this.wind.set(shared.wind.value.x, shared.wind.value.y, this.tall); this.gust.value = clamp(shared.wind.value.z, 0, 2.5)
    let n = 0; const p = ctx.player as { position?: THREE.Vector3; radius?: number } | null, put = (v: THREE.Vector3, r: number) => { if (n < FEET && Math.abs(v.x - this.eye.x) + Math.abs(v.z - this.eye.z) < 60) feet[n++]!.set(v.x, v.y, v.z, r) }
    if (p?.position) put(p.position, 0.75)
    for (const v of ctx.vehicles) if (v.position) { const s = Math.sin(v.yaw ?? 0), c = Math.cos(v.yaw ?? 0); for (const k of [-1.2, 1.2]) { A.set(v.position.x + s * k, v.position.y, v.position.z + c * k); put(A, 1.65) } }
    for (const m of ctx.mobs.list) { if (n >= FEET) break; if (!m.dead) put(m.position, 0.7) }
    for (; n < FEET; n++) feet[n]!.w = 0
    const lying = (ctx.scene.userData.lying ?? []) as readonly { x: number; y: number; z: number }[]; for (let i = 0; i < LYING; i++) { const q = lying[i]; if (q) feet[FEET + i]!.set(q.x, q.y, q.z, 0.95); else feet[FEET + i]!.w = 0 }
  }
  /** Which plots are in the picture, and how much of each. The same rules as in the shader, so no tuft that would show is missing. */
  private list({ mesh, plots, side, reach, each }: Layer) {
    const { eye, look, land } = this, g = this.u.uGrid!.value as THREE.Vector4, span = g.z * (g.w - 1), to = plots.array as Float32Array, half = side * 0.7072, open = look.y < -1 ? 4 : Math.acos(look.y), i0 = Math.floor(eye.x / side), j0 = Math.floor(eye.z / side); let n = 0
    const step = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
    for (const [a, b] of AROUND) {
      const i = i0 + a, j = j0 + b, x = (i + 0.5) * side, z = (j + 0.5) * side, dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz), from = Math.max(0, d - half)
      if (from > reach || x + half < g.x || z + half < g.y || x - half > g.x + span || z - half > g.y + span) continue
      if (from > 3 && Math.acos(clamp((dx * look.x + dz * look.z) / d, -1, 1)) - Math.asin(half / d) > open) continue
      const most = this.lush * (1 - step(reach * 0.45, reach, from) * 0.92) * (land ? 1 - step(9, 24, eye.y - land.height(x, z) - side * 0.6) : 1)
      if (most < 0.004) continue
      for (let k = 0; k < PARTS && (k + 0.02) / PARTS - 0.06 < most; k++) { to[n * 3] = i; to[n * 3 + 1] = j; to[n * 3 + 2] = k; n++ }
    }
    mesh.geometry.instanceCount = n * each; mesh.visible = n > 0; plots.clearUpdateRanges(); plots.addUpdateRange(0, n * 3); plots.needsUpdate = true
  }
  dispose() { this.object.removeFromParent(); for (const x of this.trash) x.dispose() }
}
const A = new THREE.Vector3()
/** Grass, flowers, ferns and reeds around the camera, bending in the wind and under feet. */
export const foliage = (ctx: Ctx, o?: FoliageOptions) => new Foliage(ctx, o)
