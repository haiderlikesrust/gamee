import * as THREE from 'three'
import { textureLoads } from '../engine/materials'
import { hint } from '../engine/plain'
import { clamp, lerp, smooth, TAU, toColor, type ColorLike, type Vec3 } from '../engine/math'
import type { Slices } from './later'

// The workshop behind the guns: machined shapes with real bevels, the material
// that shows steel, coatings, plastic, wood and cloth in one draw call, and the
// distance field that gives a gun its own contact shading.
// Guns point along +Z, +Y is up, +X is the left side. Metres.

// ---- Materials ---------------------------------------------------------------

const HSL = { h: 0, s: 0, l: 0 }
/** Any colour as paint or dye. The bright colours of a coin keep their hue and lose what would make a gun look like a toy. */
export function paint(color: ColorLike, most = 0.5) {
  const c = toColor(color).clone(), { h, s, l } = c.getHSL(HSL, THREE.SRGBColorSpace)
  c.setHSL(h, s > most ? most + (s - most) * 0.16 : s, Math.min(l, 0.68), THREE.SRGBColorSpace)
  const light = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, limit = lerp(0.42, 0.1, smooth(clamp((s - 0.5) / 0.5)))
  return light > limit ? c.multiplyScalar(limit / light) : c
}

/** Layers of the detail sheet, in the order they lie in guns.webp. */
const LAYERS = ['coat', 'polymer', 'wood', 'suede', 'cloth', 'steel', 'knit', 'camo', 'webbing', 'smudge'] as const
type Layer = (typeof LAYERS)[number]
/** Width of one tile in metres, strength of its relief, and how much it changes the shine. */
const SHEET: Record<Layer, { tile: number; relief: number; shine: number }> = {
  coat: { tile: 0.085, relief: 0.17, shine: 0.5 }, polymer: { tile: 0.05, relief: 1.1, shine: 0.35 }, wood: { tile: 0.12, relief: 0.5, shine: 0.3 }, suede: { tile: 0.036, relief: 0.6, shine: 0.25 }, cloth: { tile: 0.13, relief: 0.9, shine: 0.1 },
  steel: { tile: 0.05, relief: 0.35, shine: 0.7 }, knit: { tile: 0.022, relief: 0.75, shine: 0.1 }, camo: { tile: 0.24, relief: 0.7, shine: 0.1 }, webbing: { tile: 0.045, relief: 1.2, shine: 0.1 }, smudge: { tile: 0.1, relief: 0, shine: 0 },
}
const M = (layer: Layer, color: string, rough: number, metal: number, wear: number) => ({ layer, color, rough, metal, wear })
/** What things are made of. Colour is the coat itself, wear is how fast it rubs off on edges. */
export const STUFF = {
  anodized: M('coat', '#484846', 0.42, 0.62, 0.42), painted: M('coat', '#5d5343', 0.6, 0.1, 0.5), parkerized: M('coat', '#4b4c4b', 0.58, 0.75, 0.4), blued: M('steel', '#4b4946', 0.36, 0.92, 0.5),
  nitride: M('steel', '#4a4845', 0.35, 0.95, 0.62), steel: M('steel', '#8d8c89', 0.36, 1, 0.2), raw: M('steel', '#aaa9a5', 0.3, 1, 0), brass: M('steel', '#b08d4a', 0.3, 1, 0.1), copper: M('steel', '#a5653f', 0.34, 1, 0.1),
  polymer: M('polymer', '#2c2b29', 0.68, 0, 0.3), rubber: M('polymer', '#1b1b1c', 0.85, 0, 0.1), wood: M('wood', '#5b3b24', 0.48, 0, 0.45), cloth: M('cloth', '#5a5d48', 0.92, 0, 0), webbing: M('webbing', '#6d5f48', 0.95, 0, 0),
  suede: M('suede', '#3a3b3c', 0.85, 0, 0), knit: M('knit', '#2c2d2f', 0.92, 0, 0), camo: M('camo', '#77705a', 0.93, 0, 0), dark: M('polymer', '#0a0a0b', 0.95, 0, 0), paint: M('coat', '#d8d5c8', 0.7, 0, 0.3), plastic: M('coat', '#33352f', 0.42, 0, 0.2),
}
export type Stuff = keyof typeof STUFF
export interface Look { color?: ColorLike; rough?: number; metal?: number; wear?: number }

const SIDE = 512
interface Sheet { color: THREE.DataArrayTexture; relief: THREE.DataArrayTexture }
let sheet: Sheet | null = null
/** Loads the photographs once and works out relief and shine from them. */
function detailSheet(): Sheet {
  if (sheet) return sheet
  const small = matchMedia('(pointer: coarse)').matches, side = small ? SIDE / 2 : SIDE, n = LAYERS.length, px = side * side
  const color = new THREE.DataArrayTexture(new Uint8Array(px * 4 * n).fill(128), side, side, n), relief = new THREE.DataArrayTexture(new Uint8Array(px * 2 * n).fill(128), side, side, n)
  relief.format = THREE.RGFormat
  for (const t of [color, relief]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true }
  sheet = { color, relief }
  // The title screen waits for this like for any other picture.
  let done = () => {}
  const wait = new Promise<void>((r) => { done = r }), end = () => { textureLoads.delete(wait); done() }
  textureLoads.add(wait)
  {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onerror = () => { console.warn('The gun detail sheet could not be loaded. Guns are drawn without fine detail.'); end() }
    image.onload = () => {
      const cv = document.createElement('canvas'), cols = 5
      cv.width = side * cols; cv.height = side * 2
      const g = cv.getContext('2d', { willReadFrequently: true })!
      g.drawImage(image, 0, 0, cv.width, cv.height)
      const C = color.image.data as Uint8Array, R = relief.image.data as Uint8Array, lum = new Float32Array(px), lin = new Float32Array(256)
      for (let i = 0; i < 256; i++) lin[i] = (i / 255) ** 2.2
      for (let l = 0; l < n; l++) {
        const d = g.getImageData((l % cols) * side, Math.floor(l / cols) * side, side, side).data, s = SHEET[LAYERS[l]!]
        const mean = [0, 0, 0]
        for (let i = 0; i < px; i++) for (let c = 0; c < 3; c++) mean[c]! += lin[d[i * 4 + c]!]! / px
        const grey = (mean[0]! + mean[1]! + mean[2]!) / 3, own = LAYERS[l] === 'smudge'
        for (let i = 0; i < px; i++) {
          let sum = 0
          for (let c = 0; c < 3; c++) {
            const v = lin[d[i * 4 + c]!]!, k = own ? v : v / Math.max(0.004, LAYERS[l] === 'wood' || LAYERS[l] === 'camo' ? mean[c]! : mean[c]! * 0.6 + grey * 0.4)
            sum += k / 3
            C[(l * px + i) * 4 + c] = Math.min(255, Math.sqrt(own ? k : k / 4) * 255)
          }
          lum[i] = Math.sqrt(Math.min(4, sum))
        }
        // Shine follows the photograph: rubbed and scratched places are lighter and smoother.
        for (let i = 0; i < px; i++) C[(l * px + i) * 4 + 3] = clamp(0.5 - (lum[i]! - 1) * s.shine, 0, 1) * 255
        if (own) { const f = cloudTile(side); for (let i = 0; i < px; i++) C[(l * px + i) * 4 + 3] = f[i]! * 255 }
        const k = s.relief * (side / SIDE) * 1.6
        for (let y = 0; y < side; y++) {
          const row = y * side, up = ((y + 1) % side) * side, down = ((y + side - 1) % side) * side
          for (let x = 0; x < side; x++) {
            const dx = (lum[row + ((x + 1) % side)]! - lum[row + ((x + side - 1) % side)]!) * k, dy = (lum[up + x]! - lum[down + x]!) * k, o = (l * px + row + x) * 2
            R[o] = clamp(0.5 - dx * 0.5, 0, 1) * 255; R[o + 1] = clamp(0.5 - dy * 0.5, 0, 1) * 255
          }
        }
      }
      color.needsUpdate = relief.needsUpdate = true
      end()
    }
    image.src = '/game-assets/real/guns/guns.webp'
  }
  return sheet
}

/** Soft patches that repeat without a seam: decides where dirt gathers and where the coat has gone. */
function cloudTile(n: number) {
  const out = new Float32Array(n * n), rnd = (x: number, y: number, s: number) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v) }
  let sum = 0, amp = 0.5
  for (let o = 0, cells = 4; o < 6; o++, cells *= 2, amp *= 0.62) {
    sum += amp
    const at = new Float32Array(cells * cells); for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) at[j * cells + i] = rnd(i, j, o)
    for (let y = 0; y < n; y++) {
      const v = (y / n) * cells, j = Math.floor(v), b = v - j, q = b * b * (3 - 2 * b), r0 = j * cells, r1 = ((j + 1) % cells) * cells
      for (let x = 0; x < n; x++) {
        const u = (x / n) * cells, i = Math.floor(u), a = u - i, p = a * a * (3 - 2 * a), i1 = (i + 1) % cells
        out[y * n + x]! += amp * ((at[r0 + i]! * (1 - p) + at[r0 + i1]! * p) * (1 - q) + (at[r1 + i]! * (1 - p) + at[r1 + i1]! * p) * q)
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = clamp((out[i]! / sum - 0.5) * 1.9 + 0.5)
  return out
}

const DECALS = 512
let decalSheet: THREE.CanvasTexture | null = null
/** Marks cut or painted on guns: [x, y, width, height] on a 512 sheet, drawn below. */
const MARKS = { serial: [0, 0, 256, 32], rifle: [0, 32, 256, 32], pistol: [0, 64, 256, 32], shells: [0, 96, 256, 32], heavy: [0, 128, 256, 32], modes: [256, 0, 128, 128], arrow: [384, 0, 64, 64], stamp: [448, 0, 64, 64], tag: [0, 160, 256, 96], paint: [384, 64, 64, 16], dot: [448, 64, 32, 32], count: [288, 160, 64, 256], bars: [0, 256, 256, 64], ladder: [352, 160, 160, 160], ring: [480, 64, 32, 32] } as const
export type Mark = keyof typeof MARKS
function decalTexture() {
  if (decalSheet) return decalSheet
  const cv = document.createElement('canvas'); cv.width = cv.height = DECALS
  const g = cv.getContext('2d', { willReadFrequently: true })!, text = (s: string, x: number, y: number, size: number, o = '') => { g.font = `${o} ${size}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`; g.fillText(s, x, y) }
  g.fillStyle = g.strokeStyle = '#fff'; g.textBaseline = 'middle'
  text('SER. NO. 0471839', 4, 17, 24, '600'); text('CAL. 5.56 MM   LOT 2208', 4, 49, 21, '600'); text('9 MM   TESTED', 4, 81, 24, '600'); text('12 GA.   2 3/4 IN.', 4, 113, 24, '600'); text('CAL. 7.62 MM   LOT 26', 4, 145, 22, '600')
  g.lineWidth = 5; g.beginPath(); g.arc(320, 64, 46, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); text('S', 262, 66, 26, '700'); text('1', 314, 14, 24, '700'); text('A', 362, 66, 26, '700')
  g.beginPath(); g.moveTo(392, 32); g.lineTo(420, 12); g.lineTo(420, 24); g.lineTo(440, 24); g.lineTo(440, 40); g.lineTo(420, 40); g.lineTo(420, 52); g.fill()
  g.lineWidth = 3; g.beginPath(); g.arc(480, 32, 24, 0, TAU); g.stroke(); text('Q4', 465, 33, 22, '700')
  g.fillRect(0, 160, 256, 96); g.globalCompositeOperation = 'destination-out'; text('PROPERTY TAG', 12, 182, 20, '700'); text('INSPECTED  26-11', 12, 206, 17); for (let i = 0; i < 44; i++) g.fillRect(12 + i * 5.2, 222, 1.5 + ((i * 7) % 3), 26)
  g.globalCompositeOperation = 'source-over'; g.fillRect(386, 68, 58, 8); g.beginPath(); g.arc(464, 80, 13, 0, TAU); g.fill(); g.lineWidth = 6; g.beginPath(); g.arc(496, 80, 11, 0, TAU); g.stroke()
  for (const [i, s] of ['30', '20', '10'].entries()) { text(s, 296, 190 + i * 84, 30, '700'); g.fillRect(334, 188 + i * 84, 14, 5) }
  for (let i = 0; i < 40; i++) g.fillRect(4 + i * 6.2, 262, 1.4 + ((i * 5) % 4), 40)
  for (let i = 0; i < 9; i++) { g.fillRect(356, 170 + i * 17, i % 2 ? 26 : 48, 4); if (!(i % 2)) text(String(i + 1), 412, 172 + i * 17, 17, '700') }
  decalSheet = new THREE.CanvasTexture(cv); decalSheet.anisotropy = 4
  return decalSheet
}

/** Values every material of one gun shares. */
export type GunUniforms = ReturnType<typeof gunUniforms>
export function gunUniforms() {
  const s = detailSheet()
  return {
    tColor: { value: s.color }, tRelief: { value: s.relief }, tMarks: { value: decalTexture() as THREE.Texture }, tField: { value: null as THREE.Data3DTexture | null }, uFieldMin: { value: new THREE.Vector3() }, uFieldSize: { value: new THREE.Vector3(1, 1, 1) },
    uToGun: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, tSun: { value: null as THREE.Texture | null }, uSunMatrix: { value: new THREE.Matrix4() }, uSunOn: { value: 0 }, uHands: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, -9, 0, 0.01)) },
    /** Share of skylight and of reflections that reaches the gun. */
    uSky: { value: new THREE.Vector2(1, 1) }, uDust: { value: 0.35 }, uWet: { value: 0 }, uWear: { value: 1 },
    /** Paint over the coated and moulded parts: colour and how much of it. */
    uCoat: { value: new THREE.Vector4(1, 1, 1, 0) },
  }
}

const TILES = `float[${LAYERS.length}](${LAYERS.map((l) => (1 / SHEET[l].tile).toFixed(3)).join()})`
const VERT = /* glsl */ `
attribute vec4 aMat;
varying vec4 vMat; flat varying float vLayer; varying vec3 vP; varying vec3 vN; varying vec2 vT;
#ifdef GUN_REST
attribute vec3 aRest; attribute vec3 aRestN; varying vec3 vRest; varying vec3 vRestN;
#else
attribute vec3 aEdge; varying vec3 vEdge;
#endif
#ifdef GUN_VIEW
uniform mat4 uToGun, uProj;
#endif
`
const FRAG = /* glsl */ `
varying vec4 vMat; flat varying float vLayer; varying vec3 vP; varying vec3 vN; varying vec2 vT;
uniform mediump sampler2DArray tColor, tRelief; uniform float uDust, uWet, uWear; uniform vec2 uSky; uniform vec4 uCoat;
#ifdef GUN_REST
varying vec3 vRest; varying vec3 vRestN;
#else
varying vec3 vEdge;
#endif
#ifdef GUN_MARKS
uniform sampler2D tMarks;
#endif
#ifdef GUN_VIEW
uniform mediump sampler3D tField; uniform vec3 uFieldMin, uFieldSize; uniform highp sampler2DShadow tSun; uniform mat4 uSunMatrix, uToGun; uniform float uSunOn; uniform vec4 uHands[6];
float field(vec3 p){ vec3 u = (p - uFieldMin) / uFieldSize; vec3 o = max(abs(u - .5) - .5, 0.) * uFieldSize; return textureLod(tField, u, 0.).r * .064 + length(o); }
float gunSun(vec3 p, vec3 n){
  if (uSunOn < .5) return 1.;
  vec3 s = (uSunMatrix * vec4(p + n * .0012, 1.)).xyz;
  if (any(greaterThan(abs(s - .5), vec3(.5)))) return 1.;
  float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853, sum = 0.;
  for (int i = 0; i < 6; i++) { float r = sqrt((float(i) + .5) / 6.) * .0019, t = float(i) * 2.399963 + a; sum += textureLod(tSun, vec3(s.xy + vec2(cos(t), sin(t)) * r, s.z - .0012), 0.); }
  return sum / 6.;
}
#endif
const float TILE[${LAYERS.length}] = ${TILES};
float gSun = 1., gAo = 1., gRef = 1., gRough, gMetal; vec2 gRelief; vec3 gTx, gTy;
vec4 pick(vec2 uv, float layer){ return texture(tColor, vec3(uv, layer)); }
vec3 openUp(vec3 c){ return c * c * 4.; }
`
/** Without a graphics card: the colour of the coat, cloth for gloves and sleeves, and no small marks. */
const PLAIN = /*@__PURE__*/ hint(`
#ifdef GUN_MARKS
discard;
#endif
#ifndef GUN_REST
if (uCoat.a > 0. && vMat.z < .7) diffuseColor.rgb = mix(diffuseColor.rgb, uCoat.rgb * .7, uCoat.a);
#endif
diffuseColor.rgb = max(diffuseColor.rgb, vec3(.02));`)
const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
float layer = vLayer;
gRough = vMat.y; gMetal = vMat.z;
{
  float k = TILE[int(layer)];
  vec3 gp = vP, gn = normalize(vN);
  #ifdef GUN_REST
  // Gloves and sleeves are mapped in the pose they were cut in, so the cloth does not swim.
  vec3 an = abs(normalize(vRestN)); an = pow(an, vec3(6.)); an /= an.x + an.y + an.z;
  // Leather has fine pores and, under them, the soft folds of a hide.
  vec3 rp = vRest * (layer == 1. ? k * 2.3 : k);
  vec4 c = pick(rp.zy, layer) * an.x + pick(rp.xz, layer) * an.y + pick(rp.xy, layer) * an.z;
  gRelief = (texture(tRelief, vec3(an.x > an.y && an.x > an.z ? rp.zy : an.y > an.z ? rp.xz : rp.xy, layer)).rg * 2. - 1.) * max(an.x, max(an.y, an.z));
  if (layer == 1.) {
    vec3 hp = vRest * 17.; vec4 hide = pick(hp.zy, 3.) * an.x + pick(hp.xz, 3.) * an.y + pick(hp.xy, 3.) * an.z;
    c.rgb *= mix(vec3(1.), sqrt(hide.rgb * 2.), .75); gRelief = gRelief * .7 + (texture(tRelief, vec3(an.x > an.y && an.x > an.z ? hp.zy : an.y > an.z ? hp.xz : hp.xy, 3.)).rg * 2. - 1.) * 1.3;
  }
  float dist = 1.;
  #else
  vec2 uv = vT * k;
  vec4 c = pick(uv, layer);
  gRelief = texture(tRelief, vec3(uv, layer)).rg * 2. - 1.;
  float dist = max(0., min(vEdge.x, min(vEdge.y, vEdge.z))) * 1000.;
  #endif
  vec3 t = openUp(c.rgb);
  #ifndef GUN_REST
  if (uCoat.a > 0. && (layer == 0. && vMat.z < .7 || layer == 1.)) diffuseColor.rgb = mix(diffuseColor.rgb, uCoat.rgb * (.6 + .4 * dot(diffuseColor.rgb, vec3(8.))), uCoat.a);
  #endif
  // Patches a few centimetres wide, and grime a few millimetres wide.
  vec2 far = gp.zy + gp.x * vec2(.7, 1.3);
  vec4 oil = pick(far * 7.3, 9.);
  float patches = pick(far * 3.7, 9.).a, fine = pick(far.yx * 31. + .2, 9.).a, lum = dot(t, vec3(.333));
  diffuseColor.rgb *= mix(vec3(1.), t, layer == 0. ? .8 : layer == 5. ? .5 : 1.) * mix(.86, 1.12, patches);
  gRough = clamp(gRough + (c.a - .5) * .8 + (patches - .5) * .16 + (fine - .5) * .08, .12, 1.);
  #ifndef GUN_REST
  if (layer == 0. || layer == 5. || layer == 1.) gRough = mix(gRough, gRough * .55, clamp(oil.r * 1.6, 0., .7));
  // Polished and blued steel is smooth, sprayed and cast coats have a grain.
  if (layer == 0.) gRelief *= smoothstep(.16, .6, vMat.y); if (layer == 5.) gRelief *= .5;
  #endif
  float up = 0.;
  #ifdef GUN_REST
  // Seams: two pieces pressed into a groove, with a row of thread beside it. vT is how far the seams are, in metres.
  {
    vec2 s = vT * 1000., w = max(fwidth(s), .16), q = (s - vec2(1.25, -1.2)) / (w + .16); s /= w + .14;
    vec2 dash = smoothstep(.12, .3, abs(fract(vec2(vRest.z, vRest.x) * 430.) - .5)) * exp(-q * q), roll = exp(-(abs(vT * 1000.) - .85) * (abs(vT * 1000.) - .85) * 4.);
    float soft = smoothstep(1.4, .5, max(w.x, w.y)), groove = max(exp(-s.x * s.x), exp(-s.y * s.y)), thread = max(dash.x, dash.y) * soft * .6;
    if (layer != 5. && layer != 0.) { diffuseColor.rgb *= (1. - .68 * groove) * (1. + .22 * max(roll.x, roll.y)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19, .165, .12), thread); }
  }
  #endif
  #ifndef GUN_REST
  // The coat goes first on the edges, in patches, then along the longest scratches.
  float wear = vMat.w * uWear;
  float bite = smoothstep(.5, .92, patches * .72 + fine * .5) * wear;
  // Broken up by grit, or a broad edge looks like it was painted white in blots.
  float grit = pick(vT * 97. + .6, 9.).a, line = exp(-dist / .075) * wear, worn = smoothstep(.34, .85, exp(-dist / (.05 + .3 * bite)) * (bite * 1.7 + wear * .06) + (fine - .55) * .9 * bite + (grit - .5) * 1.4 * bite) * smoothstep(.38, .66, grit + bite * .2);
  worn = max(worn, line * smoothstep(.25, .6, fine * .6 + grit * .5) * .75);
  float scratch = smoothstep(1.8, 3.4, lum) * wear * .34;
  if (layer == 0. || layer == 5.) {
    vec3 bare = layer == 0. && vMat.z < .7 ? vec3(.24, .24, .245) : vec3(.22, .215, .21);
    float w = max(worn * .8, scratch * .45);
    diffuseColor.rgb = mix(diffuseColor.rgb, bare * mix(.75, 1.1, lum * .5), w); gMetal = mix(gMetal, 1., w); gRough = mix(gRough, .36 + .24 * fine, w * .8);
  } else if (layer == 1.) {
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 2.1 + .012, worn * .6 + scratch * .3); gRough = mix(gRough, .42, worn * .7); gRelief *= 1. - worn * .8;
  } else if (layer == 2.) { diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.7 + .02, worn * .6); gRough = mix(gRough, .75, worn * .5); }
  #endif
  #ifdef GUN_VIEW
  vec3 wn = gn;
  float occ = max(0., .004 - field(gp + wn * .004)) / .004 * .3 + max(0., .011 - field(gp + wn * .011)) / .011 * .42 + max(0., .026 - field(gp + wn * .026)) / .026 * .42 + max(0., .05 - field(gp + wn * .05)) / .05 * .3;
  gAo = 1. - clamp(occ, 0., 1.) * .84;
  #ifdef GUN_REST
  gAo = mix(1., gAo, .8);
  #endif
  #ifndef GUN_REST
  // The hands darken the metal they hold.
  for (int i = 0; i < 6; i++) { vec3 d = uHands[i].xyz - gp; float l = length(d), r = uHands[i].w; gAo *= 1. - clamp(dot(wn, d / l) * .6 + .4, 0., 1.) * min(.8, r * r / (l * l + .00001) * .8); }
  #endif
  gSun = gunSun(gp, wn);
  // Oil and dirt gather where hands and rags do not reach.
  float cave = 1. - smoothstep(.25, .75, gAo);
  diffuseColor.rgb *= 1. - cave * .25; gRough = mix(gRough, min(1., gRough + .18), cave);
  up = clamp((vec4(gn, 0.) * uToGun).y, 0., 1.);
  #endif
  // Dust lies on top and in the grain.
  float dust = uDust * clamp(up * .34 + smoothstep(1.05, .7, lum) * .3 + smoothstep(.5, .8, fine) * .25, 0., 1.) * smoothstep(.35, .7, patches);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .175, .14), dust * .42); gMetal *= 1. - dust * .7; gRough = mix(gRough, .95, dust * .65);
  diffuseColor.rgb *= 1. - uWet * .35 * (1. - gMetal); gRough = mix(gRough, gRough * .45, uWet);
}
#ifdef GUN_MARKS
{ float a = texture2D(tMarks, vT).a; diffuseColor.a = a * mix(.3, .62, pick(vP.zy * 31., 9.).a); if (a < .02) discard; }
#endif
`
const FRAG_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), N = normal;
  #ifdef GUN_REST
  vec3 rn = abs(vRestN); vec2 m = rn.x > rn.y && rn.x > rn.z ? vRest.zy : rn.y > rn.z ? vRest.xz : vRest.xy;
  #else
  vec2 m = vT;
  #endif
  vec2 s0 = dFdx(m), s1 = dFdy(m);
  vec3 a = cross(q1, N), b = cross(N, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float det = max(dot(T, T), dot(B, B));
  #ifndef GUN_MARKS
  if (det > 0. && det < 1e12) normal = normalize(N + (T * gRelief.x + B * gRelief.y) * inversesqrt(det) * .9);
  #endif
  #ifdef GUN_VIEW
  // Reflections stop at the gun's own parts.
  vec3 R = (uToGun * vec4(transformDirectionByInverseViewMatrix(reflect(-normalize(vViewPosition), normal), viewMatrix), 0.)).xyz;
  vec3 o = vP + normalize(vN) * .003;
  gRef = min(1., field(o + R * .012) / .0075) * min(1., field(o + R * .035) / .02) * mix(.35, 1., gAo);
  #endif
}
`
/** Read when a material is built, because the realistic light changes the shared part first. */
const lights = () => THREE.ShaderChunk.lights_fragment_begin
  // A muzzle flash an arm's length away would burn out gloves and gun.
  .replace(/getPointLightInfo\( pointLight, geometryPosition, directLight \);/, '$& { float hot = max(directLight.color.r, max(directLight.color.g, directLight.color.b)); directLight.color = mix(vec3(hot), directLight.color, .8) * .6 / (1. + hot * .5); }')
  .replace('getSunLightInfo( sunLight, directLight );', 'getSunLightInfo( sunLight, directLight ); directLight.color *= gSun;')
  .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= gSun;')

/**
 * Whoever looks toward the light sees his own gun from its dark side, as a black hole in the middle of the picture. As on a film
 * set, a wide soft light over the left shoulder and a thin one from behind go along with him. They only return the light that is
 * there: their colour and strength come from the place where he stands, so a dark room stays dark.
 */
const HERO = /* glsl */ `
{
  vec3 hV = normalize(vViewPosition), hN = normal, hR = reflect(-hV, hN), hLit = irradiance * RECIPROCAL_PI * uSky.x;
  hLit = mix(vec3(dot(hLit, vec3(.3, .55, .15))), hLit, mix(.7, .25, gMetal));
  float hSoft = saturate(dot(hN, vec3(-.46, .66, .6)) * .62 + .38), hOpen = mix(.45, 1., gAo), hGloss = 1. - material.roughness;
  // A window of light in the reflections gives flat metal its shape.
  float hBox = smoothstep(.1, .1 + .25 + material.roughness * .9, dot(hR, vec3(-.5, .82, .28))), hEdge = pow(1. - saturate(dot(hN, hV)), 4.) * smoothstep(-.2, .7, hN.y);
  vec3 hF = mix(vec3(.05), max(material.diffuseColor, vec3(.12)), material.metalness);
  reflectedLight.directDiffuse += material.diffuseContribution * hLit * hSoft * hOpen * 1.15;
  reflectedLight.directSpecular += hLit * hOpen * (hF * hBox * (.6 + 2.4 * hGloss) + hEdge * (.12 + .3 * hGloss));
}`

/** Which of the gun's coats a mesh wears: gun, its marks, or cloth and gloves. */
export function gunMaterial(u: GunUniforms, o: { view?: boolean; marks?: boolean; rest?: boolean } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }), d: Record<string, string> = {}
  if (o.view) d.GUN_VIEW = ''
  if (o.marks) { d.GUN_MARKS = ''; m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -2 }
  if (o.rest) d.GUN_REST = ''
  m.defines = { ...m.defines, ...d }
  m.userData.kind = o.rest ? 'fabric' : 'metal'
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvMat = aMat; vLayer = floor(aMat.x * 255. + .5); vT = uv;\n${o.rest ? 'vRest = aRest; vRestN = aRestN;' : 'vEdge = aEdge;'}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${o.view ? 'gl_Position = uProj * mvPosition; vP = (uToGun * (modelMatrix * vec4(transformed, 1.))).xyz; vN = mat3(uToGun) * mat3(modelMatrix) * objectNormal;' : 'vP = transformed; vN = objectNormal;'}`)
      // Shade comes from where the player stands, not from the wall the barrel is poked into.
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${o.view ? '#if defined( USE_ENVMAP ) || defined( USE_SHADOWMAP )\nworldPosition.xyz = mix(cameraPosition, worldPosition.xyz, .3);\n#endif' : ''}`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision mediump sampler2DArray; precision mediump sampler3D;\n${FRAG}`)
      .replace('#include <color_fragment>', FRAG_COLOR + PLAIN)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <lights_fragment_begin>', lights())
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAo * uSky.x; reflectedLight.indirectSpecular = mix(vec3(dot(reflectedLight.indirectSpecular, vec3(.3, .55, .15))), reflectedLight.indirectSpecular, mix(1., .3, gMetal)) * gRef * uSky.y; reflectedLight.directSpecular *= mix(.4, 1., gAo); reflectedLight.directDiffuse *= mix(.7, 1., gAo);' + (o.view ? HERO : ''))
  }
  m.customProgramCacheKey = () => `gun${Object.keys(d).join()}`
  return m
}

// ---- Shapes ------------------------------------------------------------------

/** A corner of an outline: position and, if wanted, its rounding. */
export type Corner = readonly [number, number, number?]
interface Point { x: number; y: number; ax: number; ay: number; bx: number; by: number; /** Edge after this point is a small rounded corner. */ tight: boolean; /** Outer corner here. */ out: boolean }

function rounded(pts: readonly Corner[], r0: number, fine: boolean, closed = true): Point[] {
  const n = pts.length, res: Point[] = []
  for (let i = 0; i < n; i++) {
    const p = pts[i]!, q = pts[(i + n - 1) % n]!, s = pts[(i + 1) % n]!
    let ax = p[0] - q[0], ay = p[1] - q[1], bx = s[0] - p[0], by = s[1] - p[1]
    const la = Math.hypot(ax, ay) || 1e-9, lb = Math.hypot(bx, by) || 1e-9
    ax /= la; ay /= la; bx /= lb; by /= lb
    if (!closed && i === 0) { res.push({ x: p[0], y: p[1], ax: by, ay: -bx, bx: by, by: -bx, tight: false, out: false }); continue }
    if (!closed && i === n - 1) { res.push({ x: p[0], y: p[1], ax: ay, ay: -ax, bx: ay, by: -ax, tight: false, out: false }); continue }
    const cross = ax * by - ay * bx, angle = Math.acos(clamp(ax * bx + ay * by, -1, 1)), side = cross > 0 ? 1 : -1
    if (angle < 0.12) { const l = Math.hypot(ay + by, ax + bx) || 1, nx = (ay + by) / l, ny = -(ax + bx) / l; res.push({ x: p[0], y: p[1], ax: nx, ay: ny, bx: nx, by: ny, tight: false, out: false }); continue }
    const want = p[2] ?? r0, tan = Math.tan(angle / 2), t = Math.min(want * tan, la * 0.46, lb * 0.46), r = t / tan
    if (r < 1e-5 || (!fine && want < 0.004)) { res.push({ x: p[0], y: p[1], ax: ay, ay: -ax, bx: by, by: -bx, tight: false, out: side > 0 }); continue }
    const steps = Math.max(1, Math.ceil((angle / (TAU / 4)) * (want < 0.0013 ? 1 : want < 0.004 ? 2 : fine ? Math.min(9, 3 + want * 220) : 2)))
    const cx = p[0] - ax * t - side * ay * r, cy = p[1] - ay * t + side * ax * r
    for (let k = 0; k <= steps; k++) {
      const a = (side * angle * k) / steps, c = Math.cos(a), d = Math.sin(a), nx = ay * c + ax * d, ny = ay * d - ax * c
      res.push({ x: cx + side * nx * r, y: cy + side * ny * r, ax: nx, ay: ny, bx: nx, by: ny, tight: r < 0.0022 && side > 0 && k < steps, out: r < 0.0022 && side > 0 })
    }
  }
  return res
}
/** Moves an outline inward along its corners. */
const inset = (P: Point[], b: number) => P.map((p) => { const x = p.ax + p.bx, y = p.ay + p.by, k = b / Math.max(0.35, 1 + p.ax * p.bx + p.ay * p.by); return [p.x - x * k, p.y - y * k] as const })

export interface PrismOptions { bevel?: number; corner?: number; holes?: readonly (readonly Corner[])[]; at?: Vec3; rot?: Vec3; axis?: 'x' | 'y' | 'z'; /** Leaves the two flat sides out. */ open?: boolean }
const AXES = { x: (u: number, v: number, w: number): Vec3 => [w, v, u], y: (u: number, v: number, w: number): Vec3 => [u, w, v], z: (u: number, v: number, w: number): Vec3 => [u, v, w] }
const e3 = new THREE.Euler(), FAR = 1
/** Openings worth keeping in the light models: a trigger guard, a skeleton stock. */
const seen = (h: readonly Corner[]) => { const x = h.map((p) => p[0]), y = h.map((p) => p[1]), a = Math.max(...x) - Math.min(...x), b = Math.max(...y) - Math.min(...y); return Math.min(a, b) > 0.012 && Math.max(a, b) > 0.026 }

/** One moving part of a gun. */
export interface Built { geometry: THREE.BufferGeometry; marks: THREE.BufferGeometry | null; positions: Float32Array }

/** Draws machined parts. Every call adds to the current part. */
export class Forge {
  private pos: number[] = []; private nor: number[] = []; private uvs: number[] = []; private edge: number[] = []; private col: number[] = []; private mat: number[] = []
  private mark = { pos: [] as number[], nor: [] as number[], uv: [] as number[], col: [] as number[] }
  private m = new THREE.Matrix4(); private nm = new THREE.Matrix3(); private bends: ((p: THREE.Vector3) => void)[] = []
  private c = [0, 0, 0]; private s = [0, 0, 0, 0]
  /** false draws the light model for the world. */
  constructor(readonly fine = true) { this.use('polymer') }

  /** Chooses the material for what follows. */
  use(stuff: Stuff, o: Look = {}) {
    const d = STUFF[stuff], c = toColor(o.color ?? d.color)
    this.c = [c.r, c.g, c.b]; this.s = [LAYERS.indexOf(d.layer) / 255, o.rough ?? d.rough, o.metal ?? d.metal, o.wear ?? d.wear]
    return this
  }
  group(o: { at?: Vec3; rot?: Vec3; scale?: Vec3 | number }, draw: (f: this) => void) {
    const was = this.m.clone(), s = o.scale ?? 1
    this.m.multiply(new THREE.Matrix4().compose(new THREE.Vector3(...(o.at ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(e3.set(...(o.rot ?? [0, 0, 0]))), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s)))
    this.nm.getNormalMatrix(this.m); draw(this); this.m.copy(was); this.nm.getNormalMatrix(this.m)
    return this
  }
  /** Draws on both sides. k is 1 on the left and -1 on the right. */
  both(draw: (k: 1 | -1) => void) { draw(1); this.group({ scale: [-1, 1, 1] }, () => draw(-1)); return this }
  /** Bends or tapers what is drawn inside. fn changes the point in place, in gun space. */
  bend(fn: (p: THREE.Vector3) => void, draw: () => void) { this.bends.push(fn); draw(); this.bends.pop(); return this }
  /** Only in the detailed model. */
  detail(draw: () => void) { if (this.fine) draw(); return this }

  private put(p: Vec3, n: Vec3, out: THREE.Vector3, on: THREE.Vector3) {
    out.set(p[0], p[1], p[2]).applyMatrix4(this.m); on.set(n[0], n[1], n[2]).applyMatrix3(this.nm).normalize()
    for (let i = this.bends.length - 1; i >= 0; i--) {
      const fn = this.bends[i]!
      T1.set(on.y, on.z, on.x).cross(on).normalize(); T2.crossVectors(on, T1)
      T1.multiplyScalar(1e-4).add(out); T2.multiplyScalar(1e-4).add(out); fn(T1); fn(T2); fn(out)
      T1.sub(out); T2.sub(out); T1.cross(T2).normalize(); if (T1.dot(on) < 0) T1.negate(); on.copy(T1)
    }
  }
  /** A triangle. e says which edge opposite to a, b and c is a sharp outer edge, 2 means the whole face is an edge. */
  tri(a: Vec3, b: Vec3, c: Vec3, na: Vec3, nb: Vec3, nc: Vec3, ea = 0, eb = 0, ec = 0, uv?: readonly number[]) {
    this.put(a, na, A, NA); this.put(b, nb, B, NB); this.put(c, nc, C, NC)
    AB.subVectors(B, A); AC.subVectors(C, A); FN.crossVectors(AB, AC)
    const area = FN.length()
    if (area < 1e-12) return
    const flip = FN.dot(NS.copy(NA).add(NB).add(NC)) < 0, bc = BC.subVectors(C, B).length(), h = [area / Math.max(1e-9, bc), area / Math.max(1e-9, AC.length()), area / Math.max(1e-9, AB.length())], e = [ea, eb, ec]
    const x = Math.abs(FN.x), y = Math.abs(FN.y), z = Math.abs(FN.z), P = [A, B, C], N = [NA, NB, NC]
    for (const i of flip ? [0, 2, 1] : [0, 1, 2]) {
      const p = P[i]!, q = N[i]!
      this.pos.push(p.x, p.y, p.z); this.nor.push(q.x, q.y, q.z)
      if (uv) this.uvs.push(uv[i * 2]!, uv[i * 2 + 1]!); else if (x >= y && x >= z) this.uvs.push(p.y, p.z); else if (y >= z) this.uvs.push(p.x, p.z); else this.uvs.push(p.x, p.y)
      for (let k = 0; k < 3; k++) this.edge.push(e[k] === 2 ? 0 : e[k] ? (k === i ? h[k]! : 0) : FAR)
      this.col.push(...this.c); this.mat.push(...this.s)
    }
  }
  /** A four-sided face. Edges in the order ab, bc, cd, da. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, na: Vec3, nb: Vec3, nc: Vec3, nd: Vec3, e: readonly [number, number, number, number] = NOEDGE, uv?: readonly number[]) {
    this.tri(a, b, c, na, nb, nc, e[1], 0, e[0], uv && [uv[0]!, uv[1]!, uv[2]!, uv[3]!, uv[4]!, uv[5]!]); this.tri(a, c, d, na, nc, nd, e[2], e[3], 0, uv && [uv[0]!, uv[1]!, uv[4]!, uv[5]!, uv[6]!, uv[7]!])
  }

  /** A plate cut from an outline: axis x takes [z, y] corners, y takes [x, z], z takes [x, y]. It is width thick, centred. */
  prism(outline: readonly Corner[], width: number, o: PrismOptions = {}) {
    const ax = AXES[o.axis ?? 'x'], b = this.fine ? Math.min(o.bevel ?? 0.0007, width * 0.45) : 0, w1 = width / 2, w0 = -w1, r = o.corner ?? Math.max(0.0007, b)
    const area = (P: readonly Corner[]) => { let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i]!, q = P[(i + 1) % P.length]!; s += p[0] * q[1] - q[0] * p[1] } return s }
    const loops = [area(outline) > 0 ? outline : [...outline].reverse(), ...(o.holes ?? []).filter((h) => this.fine || seen(h)).map((h) => (area(h) < 0 ? h : [...h].reverse()))].map((l) => rounded(l, r, this.fine))
    const draw = () => {
      const caps = loops.map((l) => (b > 0 ? inset(l, b) : l.map((p) => [p.x, p.y] as const)))
      for (let li = 0; li < loops.length; li++) {
        const l = loops[li]!, cap = caps[li]!, n = l.length
        for (let i = 0; i < n; i++) {
          const p = l[i]!, q = l[(i + 1) % n]!, np = ax(p.bx, p.by, 0), nq = ax(q.ax, q.ay, 0), t = p.tight ? 2 : 0, ei = t || (p.out ? 1 : 0), ej = t || (q.out ? 1 : 0), eb = t || (b > 0 ? 1 : 0)
          this.quad(ax(p.x, p.y, w0 + b), ax(q.x, q.y, w0 + b), ax(q.x, q.y, w1 - b), ax(p.x, p.y, w1 - b), np, nq, nq, np, [eb, ej, eb, ei])
          if (b > 0) for (const k of [1, -1] as const) {
            const w = k > 0 ? w1 : w0, wi = w - k * b, nk = ax(0, 0, k), c0 = cap[i]!, c1 = cap[(i + 1) % n]!
            this.quad(ax(p.x, p.y, wi), ax(q.x, q.y, wi), ax(c1[0], c1[1], w), ax(c0[0], c0[1], w), np, nq, nk, nk, SHARP)
          }
        }
      }
      if (o.open) return
      const V2 = (c: readonly (readonly [number, number])[]) => c.map((p) => new THREE.Vector2(p[0], p[1])), outer = V2(caps[0]!), holes = caps.slice(1).map(V2), all = [...outer, ...holes.flat()]
      // An edge of the cap is worn where it lies on an outline.
      const loop: number[] = [], next: number[] = []; let base = 0
      for (const c of caps) { c.forEach((_, i) => { loop.push(base); next.push(base + ((i + 1) % c.length)) }); base += c.length }
      const rim = (i: number, j: number) => (b > 0 && (next[i] === j || next[j] === i) ? 1 : 0)
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(outer, holes) as [number, number, number][]) for (const s of [1, -1] as const) {
        const w = s > 0 ? w1 : w0, nk = ax(0, 0, s), p = (n: number) => ax(all[n]!.x, all[n]!.y, w)
        this.tri(p(i), p(j), p(k), nk, nk, nk, rim(j, k), rim(k, i), rim(i, j))
      }
    }
    if (o.at || o.rot) this.group({ at: o.at, rot: o.rot }, draw); else draw()
    return this
  }
  /** A block, width by height by length, with every edge broken. */
  box(size: Vec3, o: { at?: Vec3; rot?: Vec3; bevel?: number; corner?: number } = {}) {
    const [w, h, d] = size, b = Math.min(o.bevel ?? 0.0008, w * 0.4, h * 0.4, d * 0.4)
    return this.prism([[-d / 2, -h / 2], [d / 2, -h / 2], [d / 2, h / 2], [-d / 2, h / 2]], w, { at: o.at, rot: o.rot, bevel: b, corner: o.corner ?? b })
  }
  /** Turned on a lathe around Z. Rows are [z, radius, rounding] and run along the outside, then back inside for tubes. */
  turn(rows: readonly Corner[], o: { at?: Vec3; rot?: Vec3; seg?: number; bevel?: number; flutes?: number } = {}) {
    const big = Math.max(...rows.map((r) => r[1])), seg = o.seg ?? (this.fine ? clamp(Math.round(big * 1700), 12, 48) : clamp(Math.round(big * 700), 6, 14)), P = rounded([...rows].reverse(), o.bevel ?? 0.0006, this.fine, false)
    const draw = () => {
      for (let i = 0; i < P.length - 1; i++) {
        const p = P[i]!, q = P[i + 1]!
        if (Math.abs(p.x - q.x) + Math.abs(p.y - q.y) < 1e-7) continue
        for (let k = 0; k < seg; k++) {
          const a = (k / seg) * TAU, b = ((k + 1) / seg) * TAU, t = p.tight ? 2 : 0, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), R = Math.max(p.y, q.y)
          const f = (z: number, r: number, c: number, s: number): Vec3 => [c * r, s * r, z], n = (nx: number, ny: number, c: number, s: number): Vec3 => [ny * c, ny * s, nx]
          this.quad(f(p.x, p.y, ca, sa), f(q.x, q.y, ca, sa), f(q.x, q.y, cb, sb), f(p.x, p.y, cb, sb), n(p.bx, p.by, ca, sa), n(q.ax, q.ay, ca, sa), n(q.ax, q.ay, cb, sb), n(p.bx, p.by, cb, sb), [t, t || (q.tight || q.out ? 1 : 0), t, t || (p.tight || p.out ? 1 : 0)],
            [a * R, p.x + p.y, a * R, q.x + q.y, b * R, q.x + q.y, b * R, p.x + p.y])
        }
      }
    }
    if (o.at || o.rot) this.group({ at: o.at, rot: o.rot }, draw); else draw()
    return this
  }
  /** Straight tube or rod along Z. inner leaves a bore. */
  tube(z0: number, z1: number, r: number, o: { inner?: number; at?: Vec3; rot?: Vec3; seg?: number; bevel?: number } = {}) {
    const i = o.inner ?? 0
    return this.turn(i > 0 && this.fine ? [[z0, i], [z0, r], [z1, r], [z1, i], [z1 - Math.min(0.05, (z1 - z0) * 0.8), i]] : [[z0, 0], [z0, r], [z1, r], [z1, 0]], o)
  }
  /** Skin over rings, for grips and stocks. Each ring lies flat across the axis. */
  loft(rings: readonly { at: Vec3; w: number; d: number; n?: number; /** Shifts the widest point toward the front. */ egg?: number }[], o: { axis?: 'y' | 'z'; seg?: number; steps?: number; cap?: number } = {}) {
    const seg = o.seg ?? (this.fine ? 28 : 8), steps = this.fine ? o.steps ?? 5 : 1, R = rings, n = R.length, upright = (o.axis ?? 'y') === 'y'
    const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
    const G: Vec3[][] = []
    const ring = (at: Vec3, w: number, d: number, e: number, egg: number) => { const row: Vec3[] = []; for (let k = 0; k < seg; k++) { const a = (k / seg) * TAU, c = Math.cos(a), s = Math.sin(a), u = w * Math.sign(c) * Math.abs(c) ** (2 / e) * (1 + egg * s), v = d * Math.sign(s) * Math.abs(s) ** (2 / e); row.push(upright ? [at[0] + u, at[1], at[2] + v] : [at[0] + u, at[1] + v, at[2]]) } return row }
    for (let i = 0; i < n - 1; i++) {
      const [p, a, b, q] = [R[Math.max(0, i - 1)]!, R[i]!, R[i + 1]!, R[Math.min(n - 1, i + 2)]!]
      for (let s = i ? 1 : 0; s <= steps; s++) { const t = s / steps, f = (g: (r: (typeof R)[number]) => number) => cr(g(p), g(a), g(b), g(q), t); G.push(ring([f((r) => r.at[0]), f((r) => r.at[1]), f((r) => r.at[2])], f((r) => r.w), f((r) => r.d), f((r) => r.n ?? 2.4), f((r) => r.egg ?? 0))) }
    }
    const c = o.cap ?? 0.002, dir = Math.sign((upright ? R[n - 1]!.at[1] - R[0]!.at[1] : R[n - 1]!.at[2] - R[0]!.at[2]) || 1)
    if (this.fine && c > 0) for (const end of [0, 1]) {
      const r = R[end ? n - 1 : 0]!, k = end ? 1 : -1
      const make = (t: number) => { const out = Math.sin(t) * c, sh = (1 - Math.cos(t)) * c, at: Vec3 = upright ? [r.at[0], r.at[1] + dir * k * out, r.at[2]] : [r.at[0], r.at[1], r.at[2] + dir * k * out]; return ring(at, r.w - sh, r.d - sh, r.n ?? 2.4, r.egg ?? 0) }
      for (const t of [0.8, 1.57]) if (end) G.push(make(t)); else G.unshift(make(t))
    }
    const H = G.length, V = (i: number, k: number) => G[i]![(k + seg) % seg]!, N: Vec3[][] = [], sg = upright === dir > 0 ? 1 : -1
    for (let i = 0; i < H; i++) { const row: Vec3[] = []; for (let k = 0; k < seg; k++) { const a = V(Math.max(0, i - 1), k), b = V(Math.min(H - 1, i + 1), k), p = V(i, k - 1), q = V(i, k + 1), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], x = u[1]! * v[2]! - u[2]! * v[1]!, y = u[2]! * v[0]! - u[0]! * v[2]!, z = u[0]! * v[1]! - u[1]! * v[0]!, l = (Math.hypot(x, y, z) || 1) * sg; row.push([x / l, y / l, z / l]) } N.push(row) }
    for (let i = 0; i < H - 1; i++) for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; this.quad(V(i, k), V(i + 1, k), V(i + 1, k2), V(i, k2), N[i]![k]!, N[i + 1]![k]!, N[i + 1]![k2]!, N[i]![k2]!) }
    for (const end of [0, H - 1]) { const g = G[end]!, k = (end ? 1 : -1) * dir, nn: Vec3 = upright ? [0, k, 0] : [0, 0, k], m: [number, number, number] = [0, 0, 0]; for (const p of g) { m[0] += p[0] / seg; m[1] += p[1] / seg; m[2] += p[2] / seg } for (let i = 0; i < seg; i++) this.tri(m, g[i]!, g[(i + 1) % seg]!, nn, nn, nn) }
    return this
  }
  /** Bent rod through points: springs, wire stocks, slings loops. */
  wire(points: readonly Vec3[], r: number, o: { seg?: number; steps?: number; closed?: boolean } = {}) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), o.closed ?? false, 'catmullrom', 0.5), steps = this.fine ? o.steps ?? points.length * 6 : points.length, seg = this.fine ? o.seg ?? 9 : 4, fr = curve.computeFrenetFrames(steps, o.closed ?? false), q = new THREE.Vector3()
    const at = (i: number, k: number): [Vec3, Vec3] => { curve.getPointAt(i / steps, q); const a = (k / seg) * TAU, n = fr.normals[i]!, b = fr.binormals[i]!, c = Math.cos(a), s = Math.sin(a), v: Vec3 = [n.x * c + b.x * s, n.y * c + b.y * s, n.z * c + b.z * s]; return [[q.x + v[0] * r, q.y + v[1] * r, q.z + v[2] * r], v] }
    for (let i = 0; i < steps; i++) for (let k = 0; k < seg; k++) { const [a, na] = at(i, k), [b, nb] = at(i + 1, k), [c, nc] = at(i + 1, k + 1), [d, nd] = at(i, k + 1); this.quad(a, b, c, d, na, nb, nc, nd) }
    return this
  }

  // ---- Common hardware -------------------------------------------------------

  /** Screw with a hex socket, lying in the surface that faces out. */
  screw(at: Vec3, out: Vec3, r = 0.003, o: { slot?: boolean; high?: number } = {}) {
    if (!this.fine) return this
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...out).normalize()), e = e3.setFromQuaternion(q), ring = (n: number, k: number, a0 = 0): Corner[] => Array.from({ length: n }, (_, i) => { const a = a0 + (i / n) * TAU; return [Math.cos(a) * k, Math.sin(a) * k, 0] }), h = o.high ?? 0.0008
    return this.group({ at, rot: [e.x, e.y, e.z] }, () => {
      this.prism(ring(16, r), h + 0.002, { axis: 'z', at: [0, 0, h / 2 - 0.001], bevel: 0.0003, corner: 0, holes: o.slot ? [[[-r * 0.85, -r * 0.13, 0], [r * 0.85, -r * 0.13, 0], [r * 0.85, r * 0.13, 0], [-r * 0.85, r * 0.13, 0]]] : [ring(6, r * 0.56, 0.3)] })
      const s = this.s, c = this.c; this.use('dark'); this.prism(ring(6, r * 0.8), 0.0004, { axis: 'z', at: [0, 0, h - 0.0016], bevel: 0, corner: 0 }); this.s = s; this.c = c
    })
  }
  /** Pin flush with the side. */
  pin(at: Vec3, r = 0.002, side: 1 | -1 = 1) { return this.fine ? this.turn([[-0.001, 0], [-0.001, r], [0.0006, r], [0.0006, r * 0.55], [0.0002, r * 0.5], [0.0002, 0]], { at, rot: [0, (side * Math.PI) / 2, 0], seg: 14, bevel: 0.0002 }) : this }
  /** Accessory rail with cross slots, from z0 to z1. y is the top of what it sits on. turn rolls it around the bore for side rails. */
  rail(z0: number, z1: number, y: number, o: { low?: number } = {}) {
    const low = o.low ?? 0.003, L = z1 - z0, c = (z0 + z1) / 2
    this.prism([[-0.0078, y - 0.002], [0.0078, y - 0.002], [0.0078, y + low], [-0.0078, y + low]], L, { axis: 'z', at: [0, 0, c], bevel: 0.0004, corner: 0 })
    const tooth: Corner[] = [[-0.0078, 0, 0], [0.0078, 0, 0], [0.0105, 0.0028, 0], [0.0105, 0.0038, 0], [0.0079, 0.0063, 0.0004], [-0.0079, 0.0063, 0.0004], [-0.0105, 0.0038, 0], [-0.0105, 0.0028, 0]]
    const n = Math.floor((L + 0.004) / (this.fine ? 0.01 : 0.02))
    for (let i = 0; i < n; i++) this.prism(tooth, this.fine ? 0.0058 : 0.0115, { axis: 'z', at: [0, y + low - 0.0005, z0 + 0.0032 + i * ((L - 0.0064) / Math.max(1, n - 1))], bevel: 0.00045, corner: 0 })
    return this
  }
  /** Fine grooves for grip: ribs along X, standing up from y. */
  ribs(z0: number, z1: number, count: number, w: number, y: number, h = 0.0009) {
    if (!this.fine) return this
    const p = (z1 - z0) / count
    for (let i = 0; i < count; i++) this.prism([[z0 + p * i, y - 0.0005, 0], [z0 + p * (i + 1), y - 0.0005, 0], [z0 + p * (i + 0.72), y + h, 0], [z0 + p * (i + 0.28), y + h, 0]], w, { bevel: 0.0003, corner: 0 })
    return this
  }
  /** Text and signs: serial numbers, selector marks, paint. width in metres. out is the side it faces, turn rolls it. */
  stamp(name: Mark, at: Vec3, width: number, o: { out?: 'left' | 'right' | 'top' | 'back'; color?: ColorLike; turn?: number } = {}) {
    if (!this.fine) return this
    const [x, y, w, h] = MARKS[name], hw = width / 2, hh = (hw * h) / w, side = o.out ?? 'left', t = o.turn ?? 0, c = toColor(o.color ?? '#9b9b98')
    const [r, u, n]: [Vec3, Vec3, Vec3] = side === 'left' ? [[0, 0, 1], [0, 1, 0], [1, 0, 0]] : side === 'right' ? [[0, 0, -1], [0, 1, 0], [-1, 0, 0]] : side === 'top' ? [[-1, 0, 0], [0, 0, 1], [0, 1, 0]] : [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]
    // Seen from the left side the muzzle is on the left, so text runs toward the stock.
    const dirR: Vec3 = side === 'left' ? [0, 0, -1] : side === 'right' ? [0, 0, 1] : r
    const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const p = a! * hw * Math.cos(t) - b! * hh * Math.sin(t), q = a! * hw * Math.sin(t) + b! * hh * Math.cos(t); return [at[0] + dirR[0] * p + u[0] * q + n[0] * 0.00012, at[1] + dirR[1] * p + u[1] * q + n[1] * 0.00012, at[2] + dirR[2] * p + u[2] * q + n[2] * 0.00012] as Vec3 })
    const UV = [[x, y + h], [x + w, y + h], [x + w, y], [x, y]].map(([a, b]) => [a! / DECALS, 1 - b! / DECALS])
    const order = AB.set(...P[1]!).sub(A.set(...P[0]!)).cross(AC.set(...P[2]!).sub(A)).dot(B.set(...n)) > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
    for (const i of order) { const p = A.set(...P[i]!).applyMatrix4(this.m), q = B.set(...n).applyMatrix3(this.nm).normalize(); this.mark.pos.push(p.x, p.y, p.z); this.mark.nor.push(q.x, q.y, q.z); this.mark.uv.push(...UV[i]!); this.mark.col.push(c.r, c.g, c.b) }
    return this
  }

  get triangles() { return this.pos.length / 9 }
  build(): Built {
    const g = new THREE.BufferGeometry(), positions = new Float32Array(this.pos), f = (a: number[], s: number) => new THREE.BufferAttribute(new Float32Array(a), s), u8 = (a: number[], s: number) => new THREE.BufferAttribute(Uint8Array.from(a, (v) => Math.round(clamp(v) * 255)), s, true)
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3)); g.setAttribute('normal', f(this.nor, 3)); g.setAttribute('uv', f(this.uvs, 2)); g.setAttribute('aEdge', f(this.edge, 3)); g.setAttribute('color', f(this.col, 3)); g.setAttribute('aMat', u8(this.mat, 4))
    let marks: THREE.BufferGeometry | null = null
    const k = this.mark
    if (k.pos.length) { marks = new THREE.BufferGeometry(); const c = k.pos.length / 3; marks.setAttribute('position', f(k.pos, 3)); marks.setAttribute('normal', f(k.nor, 3)); marks.setAttribute('uv', f(k.uv, 2)); marks.setAttribute('color', f(k.col, 3)); marks.setAttribute('aEdge', new THREE.BufferAttribute(new Float32Array(c * 3).fill(1), 3)); marks.setAttribute('aMat', u8(Array.from({ length: c }, () => [0, 0.6, 0.1, 0]).flat(), 4)) }
    this.pos = []; this.nor = []; this.uvs = []; this.edge = []; this.col = []; this.mat = []; this.mark = { pos: [], nor: [], uv: [], col: [] }
    return { geometry: g, marks, positions }
  }
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), NA = new THREE.Vector3(), NB = new THREE.Vector3(), NC = new THREE.Vector3(), NS = new THREE.Vector3(), AB = new THREE.Vector3(), AC = new THREE.Vector3(), BC = new THREE.Vector3(), FN = new THREE.Vector3(), T1 = new THREE.Vector3(), T2 = new THREE.Vector3()
const NOEDGE = [0, 0, 0, 0] as const, SHARP = [2, 2, 2, 2] as const

// ---- Distance field ----------------------------------------------------------

const CELL = 0.005, REACH = 0.064
/** Distance to the nearest surface, on a grid around the whole gun. Shades the gun and tells fingers where to stop. */
export class Field {
  readonly min = new THREE.Vector3(); readonly size = new THREE.Vector3(); texture!: THREE.Data3DTexture
  private n!: [number, number, number]; private d!: Float32Array
  /** Takes a few hundredths of a second, so it can pause. */
  static *of(parts: readonly { positions: Float32Array; at?: THREE.Vector3 }[]): Slices<Field> { const f = new Field(); yield* f.fill(parts); return f }
  private *fill(parts: readonly { positions: Float32Array; at?: THREE.Vector3 }[]): Slices<void> {
    const box = new THREE.Box3()
    for (const p of parts) for (let i = 0; i < p.positions.length; i += 3) box.expandByPoint(A.set(p.positions[i]!, p.positions[i + 1]!, p.positions[i + 2]!).add(p.at ?? ZERO))
    box.expandByScalar(0.02)
    this.min.copy(box.min)
    const n = (this.n = box.getSize(this.size).toArray().map((v) => Math.max(4, Math.ceil(v / CELL))) as [number, number, number]), [nx, ny, nz] = n
    this.size.set(nx * CELL, ny * CELL, nz * CELL)
    const N = nx * ny * nz, d = (this.d = new Float32Array(N).fill(9)), who = new Int32Array(N), m = this.min, mx = m.x + CELL / 2, my = m.y + CELL / 2, mz = m.z + CELL / 2
    let pts = new Float32Array(3 << 17), many = 0
    // Sprinkles every face with points and gives the cells around them the nearest one.
    for (const part of parts) { const o = part.positions, at = part.at ?? ZERO; for (let i = 0; i < o.length; i += 9) {
      if (i % 27000 === 0) yield
      const ax = o[i]! + at.x, ay = o[i + 1]! + at.y, az = o[i + 2]! + at.z, ux = o[i + 3]! + at.x - ax, uy = o[i + 4]! + at.y - ay, uz = o[i + 5]! + at.z - az, vx = o[i + 6]! + at.x - ax, vy = o[i + 7]! + at.y - ay, vz = o[i + 8]! + at.z - az
      const nu = Math.max(1, Math.ceil(Math.hypot(ux, uy, uz) / 0.0045)), nv = Math.max(1, Math.ceil(Math.hypot(vx, vy, vz) / 0.0045))
      for (let p = 0; p <= nu; p++) for (let q = 0; q <= nv; q++) {
        const s = p / nu, t = q / nv
        if (s + t > 1.0001) break
        if (many * 3 + 3 > pts.length) { const more = new Float32Array(pts.length * 2); more.set(pts); pts = more }
        const X = (pts[many * 3] = ax + ux * s + vx * t), Y = (pts[many * 3 + 1] = ay + uy * s + vy * t), Z = (pts[many * 3 + 2] = az + uz * s + vz * t), x = Math.floor((X - mx) / CELL), y = Math.floor((Y - my) / CELL), z = Math.floor((Z - mz) / CELL)
        for (let k = 0; k < 8; k++) { const i = x + (k & 1), j = y + ((k >> 1) & 1), l = z + (k >> 2), a = mx + i * CELL - X, b = my + j * CELL - Y, c = mz + l * CELL - Z, e = a * a + b * b + c * c, h = (l * ny + j) * nx + i; if (e < d[h]!) { d[h] = e; who[h] = many } }
        many++
      }
    } }
    // Carries the nearest point outward, there and back along each axis.
    for (const dir of [1, -1]) for (let zi = 0; zi < nz; zi++) for (let yi = 0; yi < ny; yi++) for (let xi = 0; xi < nx; xi++) {
      if (!xi && !yi && zi % 8 === 0) yield
      const x = dir > 0 ? xi : nx - 1 - xi, y = dir > 0 ? yi : ny - 1 - yi, z = dir > 0 ? zi : nz - 1 - zi, j = (z * ny + y) * nx + x
      let best = d[j]!, id = who[j]!
      for (let k = 0; k < 3; k++) { if (!(k === 0 ? xi : k === 1 ? yi : zi)) continue; const h = j - dir * (k === 0 ? 1 : k === 1 ? nx : nx * ny); if (d[h]! > 8) continue; const w = who[h]!, a = mx + x * CELL - pts[w * 3]!, b = my + y * CELL - pts[w * 3 + 1]!, c = mz + z * CELL - pts[w * 3 + 2]!, e = a * a + b * b + c * c; if (e < best) { best = e; id = w } }
      d[j] = best; who[j] = id
    }
    for (let i = 0; i < N; i++) d[i] = Math.sqrt(d[i]!)
    const t = (this.texture = new THREE.Data3DTexture(Uint8Array.from(d, (v) => Math.min(255, (v / REACH) * 255)), nx, ny, nz))
    t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true
  }
  /** Distance from a point in gun space to the nearest surface. */
  at(p: THREE.Vector3) {
    const [nx, ny, nz] = this.n, x = clamp((p.x - this.min.x) / CELL - 0.5, 0, nx - 1.001), y = clamp((p.y - this.min.y) / CELL - 0.5, 0, ny - 1.001), z = clamp((p.z - this.min.z) / CELL - 0.5, 0, nz - 1.001), i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k, d = this.d, o = (k * ny + j) * nx + i, s = nx * ny
    const r = (a: number) => d[a]! * (1 - u) + d[a + 1]! * u
    const out = Math.hypot(Math.max(this.min.x - p.x, 0, p.x - this.min.x - this.size.x), Math.max(this.min.y - p.y, 0, p.y - this.min.y - this.size.y), Math.max(this.min.z - p.z, 0, p.z - this.min.z - this.size.z))
    return (r(o) * (1 - v) + r(o + nx) * v) * (1 - w) + (r(o + s) * (1 - v) + r(o + s + nx) * v) * w + out
  }
}
const ZERO = new THREE.Vector3()
