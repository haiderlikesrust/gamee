import * as THREE from 'three'
import { fbm, toColor, type ColorLike, type Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import { decal } from './decal'
import { landTouch } from './touch'
import { hint } from '../engine/plain'
import { drawInto, dressShader, FRAG_AGE, onBake, recipeOf, sharedUniforms, surface, surfaceKind, tileSet, useRenderer, type RealSurface, type SurfaceKind, type TileName } from './surface'

// Terrain and streets in one mesh. Layers of photographed ground meet along their
// high and low spots, roads cut into them with real kerbs, and the physics stands
// on exactly the triangles you see.

export interface GroundLayer { surface: RealSurface; tint?: ColorLike; /** 2 makes the pattern twice as big. */ scale?: number }
export interface Road {
  /** Centre line as [x, z] points. Run it past the edge of the ground so that no end shows. */
  path: readonly (readonly [number, number])[]
  /** Metres from kerb to kerb. Default 7. */
  width?: number
  /** false: a track without kerbs and pavement, worn into the ground. */
  kerb?: boolean
  /** Rounds the corners of the path. */
  curve?: boolean
  /** 'centre' dashed middle line, 'double' yellow middle and white edge lines, 'none'. Default 'centre' on kerbed roads of 5 m and more. */
  lines?: 'centre' | 'double' | 'none'
}
export interface GroundOptions {
  /** Metres along one side. Default 120. */
  size?: number
  at?: Vec3
  /** Metres per grid cell. Default size / 150, at least 0.8. */
  cell?: number
  /** Shape of the land, metres. Roads level it. */
  height?: (x: number, z: number) => number
  /** Up to four kinds of ground, the first one everywhere. Default grass, dirt, rock. */
  layers?: readonly (RealSurface | GroundLayer)[]
  /** What lies at a place: a layer, or shares such as { grass: 1, mud: 0.6 }. Default: patches of the second layer, the third on steep slopes. */
  paint?: (x: number, z: number, slope: number) => RealSurface | Partial<Record<RealSurface, number>>
  roads?: readonly Road[]
  /** Width of the pavement next to kerbs, metres. 0 for none. Default 2.4. */
  pavement?: number
  /** Height of the kerbs, metres. Default 0.13. */
  kerb?: number
  /** Tile of kerbed roads and of the pavement. */
  road?: 'asphalt' | 'concrete'
  walk?: 'paving' | 'concrete' | 'asphalt'
  /** Surface of tracks without kerbs. Default asphalt-cracked. */
  track?: RealSurface
  /** Drain covers in the gutters. Default true. */
  drains?: boolean
  /** false: only looks, no collider. */
  solid?: boolean
}
export interface Ground {
  object: THREE.Group
  /** Height of the ground, metres. */
  height(x: number, z: number): number
  /** Surface at a place, for footsteps and tyres. */
  surfaceAt(x: number, z: number): RealSurface
  kindAt(x: number, z: number): SurfaceKind
  /** Metres to the nearest kerb, negative on the road. 1000 without roads. */
  kerbAt(x: number, z: number): number
  dispose(): void
}

const MAX = 8, step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

// ---- Material ---------------------------------------------------------------

const HEAD = (count: number) => /* glsl */ `
#define LAYERS ${count}
varying vec4 vGW; varying highp vec2 vGD;
uniform sampler2DArray tGC, tGM; uniform vec4 uG0[LAYERS], uG1[LAYERS], uG2[LAYERS], uG3[LAYERS]; uniform vec4 uRoad; uniform int uCount;
float gBig = 0., gSoak = 0., gVary = 0., gDirt = 0.;
// One photo of ground, moved to another place every few metres.
void gTile(int i, vec2 q, vec2 qx, vec2 qy, vec4 m, out vec4 a, out vec4 b) {
  float s = uG0[i].x, f = 0.; vec3 uv = vec3(q * s + float(i) * .37, float(i)), at = uv, at2 = uv; vec2 ux = qx * s, uy = qy * s;
  if (uG0[i].z > .5) { float l = m.a * 7. + (m.g - .5) * .9, k = floor(l); f = l - k; vec2 oa = rHash(k), ob = rHash(k + 1.); at.xy += f < .5 ? oa : ob; at2.xy += f < .5 ? ob : oa; }
  a = textureGrad(tGC, at, ux, uy); b = textureGrad(tGM, at, ux, uy);
  if (f > .35 && f < .65) {
    vec4 b2 = textureGrad(tGM, at2, ux, uy); f = smoothstep(.4, .6, .5 - abs(f - .5) + (b2.w - b.w) * .3 * smoothstep(.35, .45, f) * smoothstep(.65, .55, f));
    a = mix(a, textureGrad(tGC, at2, ux, uy), f); b = mix(b, b2, f);
  }
  vec3 mean = textureLod(tGC, vec3(.5, .5, float(i)), 12.).rgb, k = a.rgb / max(mean, vec3(.012));
  if (uReal.w > .5) k *= mix(1., rLum(textureGrad(tGC, vec3(uv.xy * .217 + .31, float(i)), ux * 1.7, uy * 1.7).rgb) / max(rLum(mean), .01), .42);
  k = mix(vec3(rLum(k)), k, uG3[i].w);
  a.rgb = k * mix(mean, uG1[i].rgb, uG1[i].a * (uG3[i].z >= 0. ? smoothstep(uG3[i].z - .07, uG3[i].z + .07, b.w) : 1.));
}
void gAll(vec3 T, vec3 B, vec3 dx, vec3 dy, float dist, float part) {
  vec2 q = vec2(dot(vRP, T), dot(vRP, B)), qx = vec2(dot(dx, T), dot(dx, B)), qy = vec2(dot(dy, T), dot(dy, B));
  vec4 keep1 = rM1, keep2 = rM2; rMacro(q, qx, qy, part); vec4 m = (rM1 - keep1) / part, m2 = (rM2 - keep2) / part;
  // Changes over tens of metres, so that a hillside seen from far away has no pattern.
  vec4 big = textureGrad(tMacro, q * .0113 + .4, qx * .0113, qy * .0113); gBig += big.r * part;
  float w[LAYERS]; for (int i = 0; i < LAYERS; i++) w[i] = i < 4 ? vGW[i] : 0.;
  // Patches with ragged borders: each layer has its own noise.
  w[0] += ((m2.r - .5) * .5 + (big.a - .5) * .7) * step(.02, w[0]);
  #if LAYERS > 1
  w[1] += (m2.g - .5) * .7 * step(.02, w[1]);
  #endif
  #ifdef GROUND_ROAD
  {
    float d = vGD.x, ragged = (m2.g - .5) * .55 + (m.g - .5) * .35;
    float road = step(d, 0.), walk = uRoad.y > 0. ? (1. - road) * smoothstep(.3, -.3, d - uRoad.y + ragged) : 0., old = smoothstep(.5, .62, m.r * .55 + m2.r * .45);
    float rest = (1. - road) * (1. - walk), track = TRACK >= 0 ? smoothstep(.55, -.45, vGD.y + ragged * 2.2) * rest : 0.;
    for (int i = 0; i < LAYERS; i++) w[i] *= rest - track;
    w[ROAD] = road * (1. - old); w[ROAD + 1] = road * old; w[ROAD + 2] = walk;
    #if TRACK >= 0
    w[TRACK] += track;
    #endif
  }
  #endif
  // One after the other, the higher one covers the lower one. A loop of unknown length compiles far quicker than all layers written out.
  float top = -9.; vec3 cC = vec3(0.); vec4 c1 = vec4(0.), c2 = vec4(0.); vec2 cS = vec2(0.);
  for (int i = 0; i < uCount; i++) {
    float k = w[i]; if (k <= .02) continue;
    vec4 a, b; gTile(i, q, qx, qy, m, a, b); k += (b.w - .5) * .55;
    float t = top < -8. ? 1. : smoothstep(-.12, .12, k - top); top = max(top, k);
    cC = mix(cC, a.rgb, t); cS = mix(cS, (b.xy * 2. - 1.) * uG0[i].y, t); c1 = mix(c1, vec4(a.a, b.w, mix(uG2[i].x, uG2[i].y, b.z), uG3[i].y), t); c2 = mix(c2, vec4(uG2[i].z, uG2[i].w, uG3[i].x, 0.), t);
  }
  rC += cC * part; rAO += c1.x * part; rH += c1.y * part; rR += c1.z * part; rFuzz += c1.w * part; rG += (T * cS.x + B * cS.y) * part;
  gDirt += c2.x * part; gSoak += c2.y * part; gVary += c2.z * part;
  if (dist < 9.) {
    float k = 1. - smoothstep(3., 9., dist); vec4 d = textureGrad(tDetail, q * 2.9, qx * 2.9, qy * 2.9); vec2 s = (d.xy * 2. - 1.) * .4 * k;
    rG += (T * s.x + B * s.y) * part; rC *= 1. + (d.z - .5) * k * .4 * part;
  }
}
`
/** FRAG_AGE with values per pixel where a plain surface has one for the whole mesh. */
const AGE = FRAG_AGE.replace(/\/\/CAMO[^]*\/\/END/, '').replace(/textureLod\(tC, vec2\(\.5\), 12\.\)\.rgb/g, 'rC').replace(/uAge2\.x/g, 'gSoak').replace(/uAge2\.y/g, 'gVary').replace(/uAge\.y/g, 'gDirt').replace('rFuzz = uFine.z;', '')
const MAIN = /* glsl */ `
{
  vec3 dx = dFdx(vRP), dy = dFdy(vRP), N = normalize(vRN); float dist = length(vViewPosition), wide = length(dx) + length(dy), level = smoothstep(.58, .8, N.y);
  bool x = abs(N.x) > abs(N.z); int ways = level < .98 ? 2 : 1; if (ways == 1) level = 1.;
  for (int i = 0; i < ways; i++) {
    float part = i == 0 ? level : 1. - level; if (part < .02) continue;
    gAll(i == 0 ? vec3(1., 0., 0.) : x ? vec3(0., 0., -sign(N.x)) : vec3(sign(N.z), 0., 0.), i == 0 ? vec3(0., 0., -1.) : vec3(0., 1., 0.), dx, dy, dist, part);
  }
  rC *= .72 + gBig * .56;
  #ifdef GROUND_ROAD
  if (vGD.x < 0.) {
    float d = -vGD.x;
    // Wheels polish two bands of every lane, engines drip between them.
    float lane = mod(max(d - .1, 0.), 3.4), l1 = (lane - .95) / .34, l2 = (lane - 2.45) / .34, l3 = (lane - 1.7) / .3, wheel = exp(-l1 * l1) + exp(-l2 * l2), drip = exp(-l3 * l3);
    rC *= 1. + wheel * .09 * (.4 + rM1.g) - drip * .3 * smoothstep(.3, .8, rM1.b * .5 + rM2.r * .5); rR -= wheel * .07 + drip * .05; rG *= 1. - wheel * .25;
    // The gutter is a strip of cast concrete that leads the water away. Grit stays in it.
    float px = wide * .5, on = step(.01, uRoad.z), g = smoothstep(uRoad.z + px, uRoad.z - px, d) * on;
    vec3 poured = vec3(.21, .2, .185) * (.72 + .5 * rM1.r) * mix(1., rLum(rC) * 5., .25);
    rC = mix(rC, poured, g * .9); rR = mix(rR, .86, g); rG *= 1. - g * .55; rAO = mix(rAO, 1., g * .5); rC *= 1. - smoothstep(.012 + px, .004, abs(d - uRoad.z)) * on * .55;
    float grit = clamp(exp(-d * 7.) * (.35 + .9 * rM2.g) + g * .22, 0., .85); rC = mix(rC, uDirtC * .75 + rC * .2, grit); rR = mix(rR, .95, grit); rH = mix(rH, .25, g * .6);
    rPool = g * .42 + exp(-d * 1.6) * .34 - smoothstep(1., 3., d) * .16 + wheel * .06;
    // Traffic grinds the snow down to dirty slush.
    rTrod = min(.75, wheel * (.3 + .8 * rM1.g) + .25 * rM2.g);
  } else if (vGD.x < uRoad.y + .3) rPool = -.22;
  #endif
  ${AGE}
}
`

/** Without a graphics card: the middle colour of the layer that lies on top. */
const PLAIN = /*@__PURE__*/ hint(`
int gi = 0; float gw = vGW[0]; for (int i = 1; i < 4 && i < LAYERS; i++) if (vGW[i] > gw) { gw = vGW[i]; gi = i; }
#ifdef GROUND_ROAD
if (vGD.x < 0.) gi = ROAD; else if (vGD.x < uRoad.y) gi = ROAD + 2;
#endif
diffuseColor.rgb = mix(textureLod(tGC, vec3(.5, .5, float(gi)), 12.).rgb, uG1[gi].rgb, uG1[gi].a);`)

const v4 = (x = 0, y = 0, z = 0, w = 0) => new THREE.Vector4(x, y, z, w)
const COPY = 'uniform sampler2D t; void main(){ o = textureLod(t, vUv, 0.); }'

/** The photos of all layers in two array textures, so that any number of layers costs two samplers. */
class Stack {
  color: { value: THREE.Texture }
  map: { value: THREE.Texture }
  private rt: THREE.WebGLArrayRenderTarget[] = []
  private seen: THREE.Texture[] = []
  private off = false
  constructor(private tiles: TileName[]) {
    const plain = (srgb: boolean) => {
      const d = new Uint8Array(tiles.length * 4)
      tiles.forEach((t, i) => { const s = tileSet(t), px = (srgb ? s.color : s.map).value.image as { data?: Uint8Array } | null; d.set(px?.data?.subarray(0, 4) ?? [128, 128, 160, 150], i * 4) })
      const a = new THREE.DataArrayTexture(d, 1, 1, tiles.length); a.format = THREE.RGBAFormat; if (srgb) a.colorSpace = THREE.SRGBColorSpace; a.needsUpdate = true
      return a as THREE.Texture
    }
    this.color = { value: plain(true) }; this.map = { value: plain(false) }
    onBake(() => this.fill())
  }
  private fill() {
    if (this.off) return
    const sets = this.tiles.map((t) => tileSet(t))
    if (sets.some((s) => !s.baked.length) || sets.every((s, i) => s.color.value === this.seen[i])) return
    this.seen = sets.map((s) => s.color.value)
    for (const r of this.rt) r.dispose()
    const size = Math.min(1024, Math.max(...sets.map((s) => s.baked[0]!.width)))
    this.rt = [true, false].map((srgb) => new THREE.WebGLArrayRenderTarget(size, size, sets.length, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: size > 512 ? 8 : 4 }))
    sets.forEach((s, i) => { drawInto(this.rt[0]!, COPY, { t: { value: s.color.value } }, i); drawInto(this.rt[1]!, COPY, { t: { value: s.map.value } }, i) })
    this.color.value = this.rt[0]!.texture; this.map.value = this.rt[1]!.texture
  }
  dispose() { this.off = true; for (const r of this.rt) r.dispose() }
}

function material(layers: GroundLayer[], road: number, track: number, pavement: number, gutter: number) {
  const r = layers.map((l) => recipeOf(l.surface)), stack = new Stack(r.map((x) => x.tile)), m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 })
  const u: Record<string, THREE.IUniform> = {
    ...sharedUniforms({ value: v4() }), tGC: stack.color, tGM: stack.map, tC: tileSet(r[0]!.tile).color,
    uG0: { value: r.map((x, i) => v4(1 / ((x.size ?? 3) * (layers[i]!.scale ?? 1)), (x.bump ?? 1) * tileSet(x.tile).slope.value, x.regular ? 0 : 1)) },
    uG1: { value: r.map((x, i) => { const t = layers[i]!.tint ?? x.tint, c = toColor(t ?? '#ffffff'); return v4(c.r, c.g, c.b, t === undefined ? 0 : 1) }) },
    uG2: { value: r.map((x) => v4(x.rough[0], x.rough[1], x.dirt ?? 0.2, x.soak ?? 0.4)) },
    uG3: { value: r.map((x) => v4(x.vary ?? 0.5, x.fuzz ?? 0, x.tintAbove ?? -1, x.keep ?? 1)) },
    uRoad: { value: v4(0, pavement, gutter) }, uCount: { value: layers.length }, uObject: { value: new THREE.Vector2() }, uSkin: { value: 0 }, uTile: { value: v4(1, 0, 1, 1) }, uOff: { value: v4(0, 0, 1) }, uLook: { value: v4(0, 1) }, uGloss: { value: 0 }, uAge: { value: v4() }, uAge2: { value: v4() }, uTintC: { value: v4() }, uTintAbove: { value: -1 },
    uPaint: { value: v4(0, 0, 1 / 5.3) }, uBareC: { value: new THREE.Color() }, uBare: { value: v4() }, uFine: { value: v4() }, uBase: { value: v4(-1e6) }, uWave: { value: v4() }, uKeep: { value: new THREE.Vector3(1, 1, 0.9) },
  }
  m.name = 'ground'; m.userData.surface = layers[0]!.surface; m.userData.surfaceKind = surfaceKind(layers[0]!.surface)
  if (road >= 0) m.defines = { ...m.defines, GROUND_ROAD: '', ROAD: String(road), TRACK: String(track) }
  m.onBeforeCompile = (s, renderer) => {
    useRenderer(renderer as THREE.WebGLRenderer); Object.assign(s.uniforms, u); dressShader(s, MAIN, PLAIN)
    s.vertexShader = s.vertexShader.replace('attribute vec4 aEdge;', 'attribute vec4 aLayers; attribute vec2 aRoad; varying vec4 vGW; varying highp vec2 vGD;').replace('vRE = aEdge;', 'vRE = vec4(0.); vGW = aLayers; vGD = aRoad;')
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', `${HEAD(layers.length)}\n#include <lights_physical_pars_fragment>`)
  }
  m.customProgramCacheKey = () => `ground${layers.length},${road},${track}`
  m.addEventListener('dispose', () => stack.dispose())
  return m
}

// ---- Roads ------------------------------------------------------------------

interface Way { p: [number, number][]; half: number; kerb: boolean; lines: 'centre' | 'double' | 'none' }
const near = { x: 0, z: 0 }
/** Distance to the edge of one road. Leaves the closest point of its middle line in near. */
function toWay(w: Way, x: number, z: number) {
  let best = Infinity
  for (let i = 1; i < w.p.length; i++) {
    const [ax, az] = w.p[i - 1]!, [bx, bz] = w.p[i]!, ex = bx - ax, ez = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1))), cx = ax + ex * t, cz = az + ez * t, d = (x - cx) ** 2 + (z - cz) ** 2
    if (d < best) { best = d; near.x = cx; near.z = cz }
  }
  return Math.sqrt(best) - w.half
}
/** Distance to all roads together. Where two meet, the corner is rounded. */
function toRoads(ways: Way[], x: number, z: number, round: number) {
  let d = 1e3
  for (const w of ways) { const e = toWay(w, x, z), h = Math.max(round - Math.abs(d - e), 0) / round; d = Math.min(d, e) - h * h * round * 0.25 }
  return d
}
function wayOf(r: Road, ground: number): Way {
  let p = r.path.map(([x, z]) => [x, z] as [number, number])
  if (p.length < 2) throw new Error('ground: a road needs a path with two points or more')
  if (r.curve && p.length > 2) { const c = new THREE.CatmullRomCurve3(p.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'); p = c.getSpacedPoints(Math.min(160, Math.ceil(c.getLength() / Math.max(2, ground / 80)))).map((v) => [v.x, v.z]) }
  const width = r.width ?? 7, kerb = r.kerb !== false
  return { p, half: width / 2, kerb, lines: r.lines ?? (kerb && width >= 5 ? 'centre' : 'none') }
}

// ---- Kerbs ------------------------------------------------------------------

type P3 = [number, number, number]
/** Lays stones of 90 cm along the lines where road and pavement meet. */
function kerbs(lines: P3[][], grad: (x: number, z: number) => [number, number], kerb: number) {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], edge: number[] = [], W = 0.15, B = 0.018, ends = [0, 1].map(() => ({ x: 0, y: 0, z: 0, nx: 0, nz: 0 }))
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const stone = (len: number) => {
    const shade = 0.74 + rnd() * 0.42, sink = rnd() < 0.12 ? -0.014 * rnd() : -0.004 * rnd(), warm = (rnd() - 0.5) * 0.05
    // Across the stone: how far in, how high, distance to the front edge, distance to the road.
    const ring = [[0, -0.05, kerb + 0.05 - B, 0], [0, kerb - B + sink, 0, kerb - B], [B, kerb + 0.005 + sink, 0, 9], [W, kerb + 0.005 + sink, W - B, 9], [W, kerb - 0.06, W, 9]] as const
    // Between two stones a dark joint shows, a little deeper than the faces.
    const joint = [[0.007, -0.05, 0, 0], [0.007, kerb - 0.012, 0, 0], [W, kerb - 0.006, 0, 0]] as const
    for (let k = 0; k < 6; k++) {
      const deep = k > 3, a = deep ? joint[k - 4]! : ring[k]!, b = deep ? joint[k - 3]! : ring[k + 1]!, ux = b[0] - a[0], uy = b[1] - a[1], l = Math.hypot(ux, uy), up = ux / l, out = uy / l
      for (const [e, r] of [[0, a], [1, a], [1, b], [0, a], [1, b], [0, b]] as const) {
        const q = ends[e]!, o = ends[1 - e]!, gap = deep ? 0 : 0.005 / Math.max(len, 0.1), c = deep ? 0.13 : shade
        pos.push(q.x + q.nx * r[0] + (o.x - q.x) * gap, q.y + r[1], q.z + q.nz * r[0] + (o.z - q.z) * gap); nor.push(-q.nx * out, up, -q.nz * out); col.push(c * (1 + warm), c, c * (1 - warm))
        // Ends and foot collect dirt like inner corners, the front edge is worn like an outer one.
        edge.push(6000 + (e ? len : 0), 6000 + (e ? 0 : len), 2000 + r[2], 6000 + r[3])
      }
    }
  }
  for (const line of lines) {
    const long = (i: number) => Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![2] - line[i - 1]![2])
    let total = 0; for (let i = 1; i < line.length; i++) total += long(i)
    if (total < 0.3) continue
    const n = Math.max(1, Math.round(total / 0.914)), at = (s: number, o: (typeof ends)[0]) => {
      let i = 1; for (; i < line.length - 1; i++) { const l = long(i); if (s <= l) break; s -= l }
      const a = line[i - 1]!, b = line[i]!, t = Math.min(1, s / (long(i) || 1)); o.x = lerp(a[0], b[0], t); o.y = lerp(a[1], b[1], t); o.z = lerp(a[2], b[2], t); [o.nx, o.nz] = grad(o.x, o.z)
    }
    for (let k = 0; k < n; k++) {
      at((k / n) * total, ends[0]!); at(((k + 1) / n) * total, ends[1]!)
      // Faces must look at the road, whatever way the line was traced.
      const [a, b] = ends as [(typeof ends)[0], (typeof ends)[0]]
      if ((b.x - a.x) * (a.nz + b.nz) - (b.z - a.z) * (a.nx + b.nx) > 0) ends.reverse()
      stone(total / n)
    }
  }
  const g = new THREE.BufferGeometry()
  for (const [name, list, size] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['aEdge', edge, 4]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size))
  return g
}
/** Joins loose pieces into long lines. */
function chain(parts: [P3, P3][]) {
  const key = (p: P3) => `${Math.round(p[0] * 500)},${Math.round(p[2] * 500)}`, ends = new Map<string, number[]>(), used = new Uint8Array(parts.length), out: P3[][] = []
  parts.forEach((s, i) => { for (const p of s) { const k = key(p), l = ends.get(k); if (l) l.push(i); else ends.set(k, [i]) } })
  const next = (p: P3) => { for (const i of ends.get(key(p)) ?? []) if (!used[i]) { used[i] = 1; const s = parts[i]!; return key(s[0]) === key(p) ? s[1] : s[0] } return null }
  parts.forEach((s, i) => { if (used[i]) return; used[i] = 1; const a: P3[] = [], b: P3[] = []; for (let p = next(s[1]); p; p = next(p)) b.push(p); for (let p = next(s[0]); p; p = next(p)) a.push(p); out.push([...a.reverse(), s[0], s[1], ...b]) })
  return out
}
function grate() {
  const pos: number[] = [], add = (w: number, h: number, d: number, x: number, z: number) => { const b = new THREE.BoxGeometry(w, h, d).toNonIndexed(); b.translate(x, 0, z); pos.push(...(b.getAttribute('position').array as Float32Array)) }
  add(0.5, 0.03, 0.03, 0, 0.135); add(0.5, 0.03, 0.03, 0, -0.135); add(0.03, 0.03, 0.3, 0.235, 0); add(0.03, 0.03, 0.3, -0.235, 0)
  for (let i = 0; i < 7; i++) add(0.022, 0.024, 0.25, -0.18 + i * 0.06, 0)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g
}

// ---- Ground -----------------------------------------------------------------

/** Land with layers of ground, roads, kerbs and pavements. Adds itself to the scene and to the physics. */
export function ground(ctx: Ctx, o: GroundOptions = {}): Ground {
  const size = o.size ?? 120, [ox, oy, oz] = o.at ?? [0, 0, 0], cells = Math.max(4, Math.min(400, Math.round(size / (o.cell ?? Math.max(0.8, size / 150))))), cell = size / cells, half = size / 2, V = cells + 1
  const base = (o.layers ?? ['grass', 'dirt', 'rock']).map((l) => (typeof l === 'string' ? { surface: l } : l))
  if (!base.length || base.length > 4) throw new Error('ground: give it one to four layers')
  const ways = (o.roads ?? []).map((r) => wayOf(r, size)), town = ways.filter((w) => w.kerb), tracks = ways.filter((w) => !w.kerb), hasTown = town.length > 0, pavement = hasTown ? o.pavement ?? 2.4 : 0, kerb = hasTown ? o.kerb ?? 0.13 : 0
  const layers: GroundLayer[] = [...base], roadAt = ways.length ? base.length : -1
  let trackAt = -1
  if (ways.length) {
    layers.push({ surface: o.road ?? 'asphalt' }, { surface: o.road === 'concrete' ? 'concrete' : 'asphalt-cracked' }, { surface: o.walk ?? 'paving' })
    if (tracks.length) { const t = o.track ?? 'asphalt-cracked'; trackAt = layers.findIndex((l) => l.surface === t); if (trackAt < 0) trackAt = layers.push({ surface: t }) - 1 }
  }
  if (layers.length > MAX) throw new Error(`ground: at most ${MAX} layers together with roads`)

  // Heights and distances on the grid. The land is levelled along the roads.
  const land = o.height ?? (() => 0), H = new Float32Array(V * V), K = new Float32Array(V * V).fill(1e3), K2 = new Float32Array(V * V).fill(1e3), W = new Float32Array(V * V * 4)
  const kerbD = (x: number, z: number) => toRoads(town, x, z, 6)
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const x = i * cell - half, z = j * cell - half, q = j * V + i
    let h = land(x, z)
    if (ways.length) {
      let sum = 0, level = 0, close = 1e3
      for (const w of ways) { const d = toWay(w, x, z), k = Math.exp(-Math.max(d, -3) * 1.1); sum += k; level += land(near.x, near.z) * k; close = Math.min(close, d - (w.kerb ? pavement + 0.4 : 0.2)) }
      if (sum > 0) h = lerp(level / sum, h, step(0, 7, close))
      if (tracks.length) h -= 0.05 * step(0.4, -0.4, (K2[q] = toRoads(tracks, x, z, 3)))
      if (hasTown) {
        let d = kerbD(x, z); if (Math.abs(d) < 1e-3) d = 1e-3
        K[q] = d
        // Water runs off the crown into the gutter, and off the pavement too. Beyond it the land comes back down.
        h += d < 0 ? Math.min(-d, 4) * 0.02 : d < pavement ? d * 0.012 : pavement * 0.012 - (kerb + pavement * 0.012 - 0.03) * step(pavement + 0.2, pavement + 2.2, d)
      }
    }
    H[q] = h
  }
  const at = (i: number, j: number) => H[Math.min(cells, Math.max(0, j)) * V + Math.min(cells, Math.max(0, i))]!, names = base.map((l) => l.surface)
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const q = j * V + i, slope = Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / (2 * cell), x = i * cell - half, z = j * cell - half, w = [1, 0, 0, 0]
    if (o.paint) { const p = o.paint(x + ox, z + oz, slope); names.forEach((n, k) => (w[k] = typeof p === 'string' ? (n === p ? 1 : 0) : p[n] ?? 0)) }
    else {
      // Bare patches, trampled verges, rock where it is steep.
      const verge = ways.length ? step(2.4, 0.2, Math.min(K[q]! - pavement, K2[q]!)) * 0.75 : 0
      if (base.length > 1) w[1] = Math.max(step(0.1, 0.32, fbm(x * 0.06 + 40, z * 0.06, 5, 11)), verge, step(0.3, 0.55, slope) * (base.length > 2 ? 0.6 : 1))
      if (base.length > 2) w[2] = step(0.5, 0.75, slope)
      w[0] = Math.max(0, 1 - w[1]! - w[2]!)
    }
    const sum = w[0]! + w[1]! + w[2]! + w[3]! || 1
    for (let k = 0; k < 4; k++) W[q * 4 + k] = w[k]! / sum
  }

  // Triangles in blocks, so that what is out of sight costs nothing. A triangle on the kerb line is cut in two.
  const group = new THREE.Group(), mat = material(layers, roadAt, trackAt, pavement, hasTown ? 0.38 : 0), pieces: [P3, P3][] = [], block = Math.max(24, Math.ceil(cells / 8)), n = new THREE.Vector3()
  group.name = 'ground'; group.position.set(ox, oy, oz)
  for (let bj = 0; bj < cells; bj += block) for (let bi = 0; bi < cells; bi += block) {
    const pos: number[] = [], nor: number[] = [], lay: number[] = [], road: number[] = [], index: number[] = [], seen = new Map<number | string, number>()
    const vert = (q: number) => {
      const have = seen.get(q); if (have !== undefined) return have
      const i = q % V, j = (q - i) / V, v = pos.length / 3; n.set(at(i - 1, j) - at(i + 1, j), 2 * cell, at(i, j - 1) - at(i, j + 1)).normalize()
      pos.push(i * cell - half, H[q]! + (hasTown && K[q]! > 0 ? kerb : 0), j * cell - half); nor.push(n.x, n.y, n.z); lay.push(W[q * 4]!, W[q * 4 + 1]!, W[q * 4 + 2]!, W[q * 4 + 3]!); road.push(K[q]!, K2[q]!)
      seen.set(q, v); return v
    }
    const cut = (a: number, b: number, high: boolean) => {
      const lo = Math.min(a, b), hi = Math.max(a, b), key = `${lo}/${hi}/${high}`, have = seen.get(key); if (have !== undefined) return have
      const t = K[lo]! / (K[lo]! - K[hi]!), u = vert(lo), w = vert(hi), mix = (l: number[], s: number, k: number) => lerp(l[u * s + k]!, l[w * s + k]!, t), v = pos.length / 3
      pos.push(mix(pos, 3, 0), lerp(H[lo]!, H[hi]!, t) + (high ? kerb : 0), mix(pos, 3, 2)); for (let k = 0; k < 3; k++) nor.push(mix(nor, 3, k)); for (let k = 0; k < 4; k++) lay.push(mix(lay, 4, k)); road.push(high ? 1e-4 : -1e-4, mix(road, 2, 1))
      seen.set(key, v); return v
    }
    const tri = (a: number, b: number, c: number) => {
      const A = K[a]! > 0, B = K[b]! > 0, C = K[c]! > 0
      if (A === B && B === C) { index.push(vert(a), vert(b), vert(c)); return }
      // Turn it until the lonely corner comes first.
      const [p, q, r, up] = B === C ? [a, b, c, A] : A === C ? [b, c, a, B] : [c, a, b, C], e = cut(p, q, !up), f = cut(p, r, !up), g = vert(q)
      index.push(vert(p), cut(p, q, up), cut(p, r, up), e, g, vert(r), e, vert(r), f)
      const lift = up ? 0 : kerb, P = (v: number): P3 => [pos[v * 3]!, pos[v * 3 + 1]! - lift, pos[v * 3 + 2]!]
      pieces.push([P(e), P(f)])
    }
    for (let j = bj; j < Math.min(cells, bj + block); j++) for (let i = bi; i < Math.min(cells, bi + block); i++) { const q = j * V + i; tri(q, q + V, q + 1); tri(q + 1, q + V, q + V + 1) }
    const g = new THREE.BufferGeometry()
    for (const [name, list, s] of [['position', pos, 3], ['normal', nor, 3], ['aLayers', lay, 4], ['aRoad', road, 2]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, s))
    g.setIndex(index)
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = !!o.height; m.name = 'ground-block'; group.add(m)
  }

  /** Reads the grid the way the triangles do. */
  const read = (a: Float32Array, x: number, z: number) => {
    const u = Math.min(cells - 1e-4, Math.max(0, (x - ox + half) / cell)), v = Math.min(cells - 1e-4, Math.max(0, (z - oz + half) / cell)), i = u | 0, j = v | 0, s = u - i, t = v - j, q = j * V + i
    return s + t < 1 ? a[q]! + (a[q + 1]! - a[q]!) * s + (a[q + V]! - a[q]!) * t : a[q + V + 1]! + (a[q + V]! - a[q + V + 1]!) * (1 - s) + (a[q + 1]! - a[q + V + 1]!) * (1 - t)
  }
  const height = (x: number, z: number) => oy + read(H, x, z) + (hasTown && read(K, x, z) > 0 ? kerb : 0)
  const collider = o.solid === false ? null : ctx.physics.addField((x, z) => height(x + ox, z + oz) - oy, size, [ox, oy, oz])

  if (kerb > 0.01) {
    const e = 0.05, grad = (x: number, z: number): [number, number] => { const gx = kerbD(x + e, z) - kerbD(x - e, z), gz = kerbD(x, z + e) - kerbD(x, z - e), l = Math.hypot(gx, gz) || 1; return [gx / l, gz / l] }
    const lines = chain(pieces), m = new THREE.Mesh(kerbs(lines, grad, kerb), surface('concrete', { vertexColors: true, wear: 0.65, dirt: 0.75, base: false, tint: '#938f86', scale: 0.6 }))
    m.castShadow = m.receiveShadow = true; m.name = 'kerbs'; group.add(m)
    if (o.drains !== false) {
      const spots: THREE.Matrix4[] = [], q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1)
      for (const l of lines) { let s = 6; for (let i = 1; i < l.length; i++) { const a = l[i - 1]!, b = l[i]!; s += Math.hypot(b[0] - a[0], b[2] - a[2]); if (s < 17) continue; s = 0; const g = grad(b[0], b[2]); spots.push(new THREE.Matrix4().compose(new THREE.Vector3(b[0] - g[0] * 0.2, b[1] + 0.004, b[2] - g[1] * 0.2), q.setFromAxisAngle(up, Math.atan2(g[0], g[1])), one)) } }
      if (spots.length) {
        // Merged and not instanced: that would need another shader for a handful of drains.
        const all = (g: THREE.BufferGeometry) => { const m = new THREE.BufferGeometry(), pos: number[] = [], nor: number[] = [], v = new THREE.Vector3(), p = g.getAttribute('position'), k = g.getAttribute('normal'); for (const x of spots) for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p as THREE.BufferAttribute, i).applyMatrix4(x); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(k as THREE.BufferAttribute, i).transformDirection(x); nor.push(v.x, v.y, v.z) } g.dispose(); m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return m }
        const d = new THREE.Mesh(all(grate()), surface('metal-bare', { tint: '#4b423b', dirt: 0.8, wear: 0.3, gloss: 0.15 })), pit = new THREE.Mesh(all(new THREE.PlaneGeometry(0.5, 0.3).rotateX(-Math.PI / 2).toNonIndexed()), new THREE.MeshBasicMaterial({ color: '#050505' }))
        d.receiveShadow = true; d.name = 'drains'; group.add(pit, d)
      }
    }
  }
  ctx.scene.add(group); group.updateMatrixWorld(true)

  // Road paint, left out where another road crosses.
  for (const w of town) {
    if (w.lines === 'none') continue
    const others = town.filter((x) => x !== w), run = (side: number, width: number, tint?: string, dash?: [number, number]) => {
      let line: Vec3[] = []; const flush = () => { if (line.length > 1) decal(ctx, { kind: 'line', at: line[0]!, path: line, size: width, dash, tint, keep: true }); line = [] }
      for (let i = 1; i < w.p.length; i++) {
        const [ax, az] = w.p[i - 1]!, [bx, bz] = w.p[i]!, l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l, nz = (bx - ax) / l, k = Math.max(1, Math.ceil(l / 1.5))
        for (let s = i === 1 ? 0 : 1; s <= k; s++) { const x = lerp(ax, bx, s / k) + nx * side, z = lerp(az, bz, s / k) + nz * side; if (Math.abs(x) > half - 0.2 || Math.abs(z) > half - 0.2 || others.some((v) => toWay(v, x, z) < 2.4)) flush(); else line.push([x + ox, height(x + ox, z + oz), z + oz]) }
      }
      flush()
    }
    if (w.lines === 'centre') run(0, 0.12, undefined, [2, 4])
    else { run(-0.12, 0.11, '#b98e35'); run(0.12, 0.11, '#b98e35'); run(w.half - 0.62, 0.11); run(-w.half + 0.62, 0.11) }
  }

  const surfaceAt = (x: number, z: number): RealSurface => {
    if (hasTown) { const d = read(K, x, z); if (d < 0) return layers[roadAt]!.surface; if (d < pavement) return layers[roadAt + 2]!.surface }
    if (trackAt >= 0 && read(K2, x, z) < 0) return layers[trackAt]!.surface
    const i = Math.min(cells, Math.max(0, Math.round((x - ox + half) / cell))), j = Math.min(cells, Math.max(0, Math.round((z - oz + half) / cell))), q = (j * V + i) * 4
    let best = 0; for (let k = 1; k < base.length; k++) if (W[q + k]! > W[q + best]!) best = k
    return base[best]!.surface
  }
  const me: Ground = {
    object: group, height, surfaceAt, kindAt: (x, z) => surfaceKind(surfaceAt(x, z)), kerbAt: (x, z) => (hasTown ? read(K, x, z) : 1000),
    dispose() { group.removeFromParent(); collider?.remove(); group.traverse((c) => { const m = c as THREE.Mesh; if (!m.isMesh) return; m.geometry.dispose(); if ((m.material as THREE.Material).type === 'MeshBasicMaterial') (m.material as THREE.Material).dispose() }); mat.dispose() },
  }
  landTouch(collider, surfaceAt)
  if (ctx.run.active) ctx.run.own(me)
  return me
}
