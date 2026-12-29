import * as THREE from 'three'
import { clamp, lerp, smooth, type Vec3 } from '../engine/math'
import { loadTexture, type ClayMaterial } from '../engine/materials'
import { hint, plain } from '../engine/plain'
import { brick, egg, frame, hand, over, panel, ring, rod, Shape, tube, weights, wire, type Field, type Frame, type Hold, type Masses, type Skin, type Slice, type Solid, type Stand, type Tube } from './body'
import { Later, type Slices } from './later'
import { thin } from './thin'

// Clothes and gear. Every outfit was photographed from the front, the back and
// the side. The shapes below were measured from those photographs, and the
// photographs are projected back onto the shapes.

// ---- Photographs ------------------------------------------------------------

/** Where a view sits in its picture: column of the body's middle, row of the ground, pixels per metre. */
export type View = readonly [number, number, number]
export interface Photo { url: string; w: number; h: number; front: View; back: View; side?: View }
/** How one part of a body looks: which picture, how it is wrapped, what it is made of, which bones carry it. */
export interface Look {
  photo: Photo; layer: 0 | 1 | 2 | 3; hold: Hold
  /** Spreads the edges of the front and back picture around a tube. */
  wrap?: Pick<Tube, 'wrap' | 'behind'>
  /** How far the side picture may be used, 0 to 1, per point. */
  side?: number | ((x: number, y: number, z: number) => number)
  rough?: number; metal?: number
  /** 0 clothes, 1 gear, 2 skin, 3 accent. */
  tint?: 0 | 1 | 2 | 3
  /** Below this height the tint is that of the gear and trousers. */ from?: number
  bump?: number
  /** Your own number for a part, for a material that colours parts by itself. */ part?: number
}
export interface Piece { shape?: Shape; skin?: Skin; looks: readonly Look[]; cell: number; near?: readonly Shape[]; hide?: Field; dark?: number }

const BASE = '/game-assets/real/soldier/'
const W4 = new Float32Array(4)

export type PhotoMaterial = ClayMaterial & { tint: { value: THREE.Vector3[] }; grime: { value: THREE.Vector4 } }

/**
 * What the pictures of an army need before they look like cloth in the open air. The photographs were taken in a studio:
 * the grey one is as blue as a school uniform, the dark one so black that nothing of it can be seen, and folds are
 * twice as deep as on a man in the field. hue is what cold colours turn to, [cold, light, folds]. brow is the height
 * under the helmet from which on the picture shows skin and a net where the helmet has its lining, metres.
 */
export const GRADE: Record<string, { hue: Vec3; cold: number; light: number; folds: number; brow: number; eyes: number }> = {
  urban: { hue: [0.95, 1, 0.74], cold: 2.6, light: 1.28, folds: 0.5, brow: 1.748, eyes: 1.7285 },
  night: { hue: [0.99, 1, 0.98], cold: 3, light: 1.3, folds: 0.5, brow: 0, eyes: 0 },
  winter: { hue: [0.97, 1, 1.01], cold: 0.8, light: 0.7, folds: 0.55, brow: 0, eyes: 0 },
  desert: { hue: [1, 1, 0.9], cold: 1, light: 1, folds: 0.55, brow: 0, eyes: 0 },
}

/** One material for a whole person: three pictures, relief from the pictures themselves, contact shade, dirt. */
export function photoMaterial(body: string, head: string, face?: string): PhotoMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }) as PhotoMaterial
  const tex = (n: string) => ({ value: plain.on ? null : loadTexture(`${BASE}${n}.webp`, { repeat: false }) })
  const u = { uBody: tex(body), uHead: tex(head), uHand: tex('hands'), ...(face && { uFace: tex(face) }) }
  if (face) m.defines = { ...m.defines, REAL_FACE: '' }
  m.flash = { value: new THREE.Vector4(0, 0, 0, 0) }; m.tint = { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1, 1, 1)) }; m.grime = { value: new THREE.Vector4(0.2, 0.16, 0.11, 0) }
  const g = GRADE[body], look = { uHue: { value: new THREE.Vector4(...(g?.hue ?? [1, 1, 1]), g?.cold ?? 0) }, uGrade: { value: new THREE.Vector4(g?.light ?? 1, g?.folds ?? 1, g?.brow || 9, g?.eyes ?? 0) }, uField: { value: g ? 1 : 0 } }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uFlash: m.flash, uTint: m.tint, uGrime: m.grime }, look)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aUv; attribute vec4 aMix; attribute vec4 aCode; varying vec4 vPic; varying vec4 vMix; varying vec4 vCode; varying vec3 vRest; varying float vTop;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPic = aUv; vMix = aMix; vCode = aCode; vRest = position; vTop = normal.y;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', HEAD).replace('#include <color_fragment>', COLOR + PLAIN)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vMix.z + (.28 - gLum) * .22 * step(.5, vMix.z), .04, 1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMix.w;')
      .replace('#include <normal_fragment_maps>', NORMAL).replace('#include <aomap_fragment>', SHADE).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uFlash.rgb * uFlash.a; diffuseColor.rgb *= 1. - uFlash.a * .7;')
  }
  m.customProgramCacheKey = () => (face ? 'real-person-face' : 'real-person')
  return m
}
/** Without a graphics card: cloth in its tint, skin on head and hands. */
const PLAIN = /*@__PURE__*/ hint(`
diffuseColor.rgb = (vCode.x < .5 ? vec3(.2, .185, .15) : vec3(.33, .2, .14)) * uTint[int(vCode.y + .5)] * mix(.6, 1., vMix.y);
diffuseColor.rgb = mix(diffuseColor.rgb, uFlash.rgb, uFlash.a * .7);`)
const HEAD = /* glsl */ `
#include <common>
varying vec4 vPic; varying vec4 vMix; varying vec4 vCode; varying vec3 vRest; varying float vTop;
uniform vec4 uHue; uniform vec4 uGrade; uniform float uField;
uniform sampler2D uBody; uniform sampler2D uHead; uniform sampler2D uHand; uniform vec3 uTint[4]; uniform vec4 uFlash; uniform vec4 uGrime;
float gLum = .3;
#ifdef REAL_FACE
uniform sampler2D uFace;
#define TAKE_FACE vCode.x > 2.5 ? textureGrad(uFace, p, a, b).rgb :
#else
#define TAKE_FACE
#endif
vec3 take(vec2 p, vec2 a, vec2 b) { return TAKE_FACE vCode.x < .5 ? textureGrad(uBody, p, a, b).rgb : vCode.x < 1.5 ? textureGrad(uHead, p, a, b).rgb : textureGrad(uHand, p, a, b).rgb; }
float lum(vec3 c) { return sqrt(dot(c, vec3(.3, .55, .15))); }
float relief(vec2 p, vec2 a, vec2 b) { return lum(take(p, a, b)) - lum(take(p, a * 9., b * 9.)); }
float hash3(vec3 p) { p = fract(p * vec3(.1031, .11369, .13787)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
float soft3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
`
const COLOR = /* glsl */ `
vec2 pA = dFdx(vPic.xy), pB = dFdy(vPic.xy), qA = dFdx(vPic.zw), qB = dFdy(vPic.zw), pic = vPic.xy;
float gTop = uField * step(vCode.x, 1.5) * smoothstep(.45, .8, abs(vTop));
{
  // Wide open eyes stare. The lid comes down by three millimetres.
  bool head = vCode.x > .5 && vCode.x < 1.5;
  if (uGrade.w > 0. && head) { float e = (vRest.y - uGrade.w) / .0085; pic.y += .0031 * 3.1 * exp(-e * e); }
  float w = vMix.x;
  vec3 a = w < .97 ? take(pic, pA, pB) : vec3(0.), b = w > .03 ? take(vPic.zw, qA, qB) : a;
  if (w >= .97) a = b;
  vec3 c = mix(a, b, smoothstep(.2, .8, w + (lum(b) - lum(a)) * .35));
  if (gTop > 0.) {
    // A picture from the front has nothing to show on a shoulder: its last row would run back as a streak. There the
    // cloth just below the edge lies on top, folded back and forth, over its own mean colour.
    float k = head ? 3.1 : .513, fold = abs(fract(vRest.z / .07) * 2. - 1.) * .035 + .006; vec2 g = vec2(0., (length(dFdx(vRest)) + 1e-5) * k), h = vec2(.4 * (length(dFdy(vRest)) + 1e-5) * k, 0.), p = pic - vec2(0., fold * k);
    c = mix(c, mix(take(p, h, g), take(pic - vec2(0., .02 * k), vec2(.02 * k, 0.), vec2(0., .02 * k)), .45), gTop);
  }
  if (uField > 0. && vCode.x < 1.5) {
    float l = dot(c, vec3(.3, .55, .15)), warm = smoothstep(.55, 1., (c.r - c.b) / (l + .004));
    if (head && warm > 0.) {
      c = mix(c, vec3(.022, .021, .017), warm * smoothstep(uGrade.z - .002, uGrade.z + .003, vRest.y));
      c *= mix(1., mix(.55, 1., smoothstep(uGrade.z + .002, uGrade.z - .045, vRest.y)), warm);
    }
    c = mix(c, l * uHue.rgb, saturate((c.b - c.r) / (l + .004) * uHue.a) * (1. - warm)) * mix(uGrade.x, 1., warm);
  }
  gLum = lum(c);
  c *= uTint[int(vCode.y + .5)];
  if (uGrime.w > 0.) {
    float n = soft3(vRest * 9.) * .6 + soft3(vRest * 31.) * .4, low = smoothstep(.75, .02, vRest.y);
    float d = uGrime.w * smoothstep(.75 - low * .55, 1.05 - low * .5, n + gLum * .15) * (.35 + low * .65);
    c = mix(c, uGrime.rgb * (.5 + gLum), d * .8);
  }
  diffuseColor.rgb = c;
}
`
const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
float gFar = length(vViewPosition);
if (gFar < 16. && vCode.z > 0.) {
  bool side = vMix.x > .5; vec2 p = side ? vPic.zw : pic, a = side ? qA : pA, b = side ? qB : pB;
  float h = relief(p, a, b);
  vec2 d = vec2(relief(p + a, a, b) - h, relief(p + b, a, b) - h) * vCode.z * .00011 * uGrade.y * (1. - gTop) * smoothstep(16., 9., gFar);
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (d.x * r1 + d.y * r2));
}
`
const SHADE = /* glsl */ `
{ float ao = vMix.y; reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao; reflectedLight.directDiffuse *= mix(1., ao, .45); reflectedLight.directSpecular *= ao;
  // Black cloth and hair soak light up instead of shining grey. Glass and lenses do not.
  float dull = mix(1., mix(.3, 1., smoothstep(.05, .4, gLum)), step(.35, roughnessFactor)); reflectedLight.indirectSpecular *= dull; reflectedLight.directSpecular *= dull;
  // A man in front of a wall of his own colour is hard to see. A thin edge of the light around him sets him off, more so far away.
  vec3 eV = normalize(vViewPosition); float edge = pow(1. - saturate(dot(normal, eV)), 2.2) * smoothstep(-.4, .6, normal.y);
  reflectedLight.directDiffuse += irradiance * RECIPROCAL_PI * edge * mix(.6, 1., ao) * mix(.25, 1.3, smoothstep(5., 26., length(vViewPosition))); }
`

// ---- Sewing: shapes, pictures and bones become one mesh ---------------------

const spread = (v: number) => smooth((v - 0.42) / 0.4)

/** One geometry from all pieces. coarse multiplies the size of the triangles. */
export function* sew(pieces: readonly Piece[], f: Frame, mass: Masses, coarse: number, glove: { thick: number; tint: 0 | 1 | 2 | 3; bare: boolean } | null): Slices<THREE.BufferGeometry> {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], mix: number[] = [], code: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = []
  const put = (L: Look, back: boolean, x: number, y: number, z: number, nx: number, ny: number, nz: number, ao: number) => {
    const p = L.photo, V = back ? p.back : p.front, S = p.side
    if (L.wrap) L.wrap.wrap(x, y, z, W4); else { W4[0] = x; W4[1] = y; W4[2] = z; W4[3] = y }
    const flat = Math.hypot(nx, nz) || 1, amount = S ? (typeof L.side === 'function' ? L.side(x, y, z) : L.side ?? 0) * spread(Math.abs(nx) / flat) : 0
    pos.push(x, y, z); nor.push(nx, ny, nz)
    uv.push((V[0] + (back ? -W4[0]! : W4[0]!) * V[2]) / p.w, 1 - (V[1] - W4[1]! * V[2]) / p.h, S ? (S[0] - W4[2]! * S[2]) / p.w : 0, S ? 1 - (S[1] - W4[3]! * S[2]) / p.h : 0)
    mix.push(amount, ao, L.rough ?? 0.92, L.metal ?? 0); code.push(L.layer, L.from !== undefined && y < L.from ? 1 : L.tint ?? 0, Math.round((L.bump ?? 1) * 100), L.part ?? 0)
  }
  for (const piece of pieces) {
    const s = piece.skin ?? (yield* piece.shape!.skinning(piece.cell * coarse, { near: piece.near })), n = s.look.length, base = new Map<number, number>(), w = { index: new Uint8Array(n * 4), weight: new Uint8Array(n * 4) }
    for (let i = 0; i < n; i += SLICE) { const q = weights(s.pos.slice(i * 3, (i + SLICE) * 3), f, (j) => piece.looks[Math.max(0, s.look[i + j]!)]!.hold, mass); w.index.set(q.index, i * 4); w.weight.set(q.weight, i * 4); yield }
    const hidden = piece.hide ? s.look.map((_, i) => piece.hide!(s.pos[i * 3]!, s.pos[i * 3 + 1]!, s.pos[i * 3 + 2]!) < -0.012) : null, dark = piece.dark ?? 0.8
    const vert = (i: number, look: number, back: boolean) => {
      const key = (look * 2 + (back ? 1 : 0)) * n + i
      let v = base.get(key)
      if (v === undefined) {
        v = pos.length / 3; base.set(key, v)
        put(piece.looks[look]!, back, s.pos[i * 3]!, s.pos[i * 3 + 1]!, s.pos[i * 3 + 2]!, s.nor[i * 3]!, s.nor[i * 3 + 1]!, s.nor[i * 3 + 2]!, lerp(1, s.ao[i]!, dark))
        for (let q = 0; q < 4; q++) { si.push(w.index[i * 4 + q]!); sw.push(w.weight[i * 4 + q]!) }
      }
      return v
    }
    for (let t = 0; t < s.idx.length; t += 3) {
      if (t % 6144 === 0) yield
      const a = s.idx[t]!, b = s.idx[t + 1]!, c = s.idx[t + 2]!
      if (hidden && hidden[a] && hidden[b] && hidden[c]) continue
      const la = s.look[a]!, lb = s.look[b]!, look = Math.max(0, lb === s.look[c]! ? lb : la), L = piece.looks[look]!.wrap, back = L ? L.behind(s.pos, a, b, c) : s.nor[a * 3 + 2]! + s.nor[b * 3 + 2]! + s.nor[c * 3 + 2]! < 0
      idx.push(vert(a, look, back), vert(b, look, back), vert(c, look, back))
    }
  }
  if (glove) {
    const H = yield* hand(Math.max(0.0042 * coarse, 0.0042), glove.thick), M = new THREE.Vector3(), N = new THREE.Vector3(), R = new THREE.Matrix3(), c = glove.bare ? 464 : 0, n = H.skin.look.length
    for (const side of [0, 1] as const) {
      const at = pos.length / 3, q = side ? -1 : 1, m = f.placed[side ? 'handR' : 'handL']!, w = H.index(side), P = H.skin.pos, O = H.skin.nor
      R.setFromMatrix4(m)
      for (let i = 0; i < n; i++) {
        // The picture shows the back of the hand and the palm. x points out of the back.
        M.set(P[i * 3]! * q, P[i * 3 + 1]!, P[i * 3 + 2]!).applyMatrix4(m); N.set(O[i * 3]! * q, O[i * 3 + 1]!, O[i * 3 + 2]!).applyMatrix3(R)
        pos.push(M.x, M.y, M.z); nor.push(N.x, N.y, N.z)
        const z = P[i * 3 + 2]! * 1099, v = 1 - (35.4 - Math.min(P[i * 3 + 1]!, -0.004) * 1089) / 256
        uv.push((c + 86 + z) / 928, v, (c + 378 - z) / 928, v)
        mix.push(O[i * 3]! > 0 ? 0 : 1, lerp(1, H.skin.ao[i]!, 0.7), glove.bare ? 0.55 : 0.85, 0); code.push(2, glove.tint, 60, 0)
        for (let k = 0; k < 4; k++) { si.push(w.index[i * 4 + k]!); sw.push(w.weight[i * 4 + k]!) }
      }
      for (let t = 0; t < H.skin.idx.length; t += 3) idx.push(at + H.skin.idx[t]!, at + H.skin.idx[t + (side ? 2 : 1)]!, at + H.skin.idx[t + (side ? 1 : 2)]!)
    }
  }
  return yield* pack(pos, nor, idx, si, sw, uv, mix, code, f.height)
}
const SLICE = 1024
function* pack(pos: number[], nor: number[], idx: number[], si: number[], sw: number[], uv: number[], mix: number[], code: number[], height: number): Slices<THREE.BufferGeometry> {
  const g = new THREE.BufferGeometry(), n = pos.length / 3, small = new Int8Array(n * 4), aUv = new Uint16Array(n * 4), aMix = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    if (i % 8192 === 0) yield
    for (let k = 0; k < 3; k++) small[i * 4 + k] = Math.round(clamp(nor[i * 3 + k]!, -1, 1) * 127)
    for (let k = i * 4; k < i * 4 + 4; k++) { aUv[k] = Math.round(clamp(uv[k]!) * 65535); aMix[k] = Math.round(clamp(mix[k]!) * 255) }
  }
  const put = (name: string, a: THREE.TypedArray, size: number, scaled = false) => g.setAttribute(name, new THREE.BufferAttribute(a, size, scaled))
  put('position', new Float32Array(pos), 3); put('normal', small, 4, true); put('aUv', aUv, 4, true); put('aMix', aMix, 4, true); put('aCode', new Uint8Array(code), 4); put('skinIndex', new Uint8Array(si), 4); put('skinWeight', new Uint8Array(sw), 4, true)
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height * 0.5, 0), height * 1.1)
  return g
}

/** What a joined geometry draws, and the coarser copy behind it that is only used for shadows. */
export interface Extent { points: number; from: number; count: number }
/** The same body for people far away, and for the shadows of the next finer one. */
export function* thinBody(from: THREE.BufferGeometry): Slices<THREE.BufferGeometry> {
  const e = from.userData.extent as Extent, g = yield* thin(from, 0.042, { points: e.points, count: e.from, split: 'aCode' })
  g.userData.extent = { points: g.attributes.position!.count, from: g.index!.count, count: 0 } satisfies Extent
  return g
}
/** Joins finished parts. shade is the next coarser body: shadows are drawn from it, which nobody sees and saves most of the triangles. */
export function* join(parts: readonly THREE.BufferGeometry[], shade: THREE.BufferGeometry | null): Slices<THREE.BufferGeometry> {
  const g = new THREE.BufferGeometry(), all = parts.map((p) => ({ p, points: p.attributes.position!.count, count: p.index!.count })), first = parts[0]!
  const main = all.reduce((s, a) => s + a.count, 0), own = all.reduce((s, a) => s + a.points, 0)
  if (shade) { const e = shade.userData.extent as Extent; all.push({ p: shade, points: e.points, count: e.from }) }
  const total = all.reduce((s, a) => s + a.points, 0), index = all.reduce((s, a) => s + a.count, 0)
  for (const k of Object.keys(first.attributes)) {
    const like = first.attributes[k] as THREE.BufferAttribute, T = like.array.constructor as { new (n: number): THREE.TypedArray }, to = new T(total * like.itemSize)
    let o = 0
    for (const a of all) { to.set((a.p.attributes[k]!.array as THREE.TypedArray).subarray(0, a.points * like.itemSize), o); o += a.points * like.itemSize }
    g.setAttribute(k, new THREE.BufferAttribute(to, like.itemSize, like.normalized)); yield
  }
  const idx = total > 65535 ? new Uint32Array(index) : new Uint16Array(index)
  let o = 0, base = 0
  for (const a of all) { const from = a.p.index!.array; for (let i = 0; i < a.count; i++) idx[o++] = from[i]! + base; base += a.points; yield }
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.boundingSphere = first.boundingSphere!.clone()
  g.userData.extent = { points: own, from: main, count: index - main } satisfies Extent
  if (shade) g.setDrawRange(0, main)
  return g
}

// ---- Clothes shared by soldiers and civilians -------------------------------

/** Millimetres measured from a photograph. Legs and arms: middle and half width, left then right, every 5 cm. */
export interface Fit {
  photo: Photo
  /** From 2 cm above the ground up: left middle, left half, right middle, right half. */
  legs: readonly number[]
  /** From 98 cm up: middle, half. */
  arms: readonly [readonly number[], readonly number[]]
  /** Front and back of the leg at the same heights as legs. */
  legZ: readonly number[]
  /** How far the arm is moved forward at the shoulder and at the wrist. */
  armZ: readonly [number, number]
  torso: readonly Slice[]
  /** Boot: rounded sole width and where the shaft ends. */
  toes: number; crotch: number
  /** Shoulder joint from the middle, metres. */ shoulder?: number
}
const cloth = (seed: number, amount: number) => (t: number, side: number, front: number) => {
  const a = Math.atan2(front, side)
  return amount * (Math.sin(t * 74 + Math.sin(a * 2 + seed) * 2.1 + seed) * 0.5 + Math.sin(t * 41 - a * 3 + seed * 2.3) * 0.5 + Math.sin(a * 5 + t * 23 + seed) * 0.35)
}

export interface Garment { shape: Shape; /** Sleeves of their own, from inside the shoulder to the wrist. Empty when they are part of the shape. */ sleeves: Shape[]; torso: Tube; /** The torso without its neck, for what lies on the shoulders. */ yoke: Field; legs: [Tube, Tube]; arms: [Tube, Tube]; stand: Stand; mass: Masses }
/** Trousers, jacket, sleeves and shoes as one skin. Looks: 0 torso, 1 and 2 arms, 3 and 4 legs, 5 and 6 shoes. */
export function garment(f: Fit, o: { folds?: number; shoe?: 'boot' | 'shoe'; bunch?: number; cuff?: number; wrist?: number } = {}): Garment {
  const mm = (v: number) => v / 1000, folds = o.folds ?? 0.0035, rows = f.legs.length / 4
  const at = (a: readonly number[], n: number, k: number, y0: number, y: number) => { const s = clamp((y - y0) / 0.05, 0, a.length / n - 1.001), i = s | 0; return mm(lerp(a[i * n + k]!, a[(i + 1) * n + k]!, s - i)) }
  const hipW = f.shoulder ? 0.92 : 1, legs = [0, 1].map((i) => {
    const r: Slice[] = []
    for (let k = 0; k < rows; k++) {
      const y = 0.02 + k * 0.05, front = mm(f.legZ[k * 2]!), back = mm(f.legZ[k * 2 + 1]!), half = (front - back) / 2
      if (y < 0.1) continue
      r.push([mm(f.legs[k * 4 + i * 2]!), y, (front + back) / 2, mm(f.legs[k * 4 + i * 2 + 1]!), half, half, 0.1])
    }
    const last = r[r.length - 1]!, q = i ? -1 : 1
    r.push([q * 0.107 * hipW, 0.88, last[2] - 0.004, 0.1 * hipW, last[4] * 0.94, last[4]], [q * 0.092, 0.97, last[2] - 0.01, 0.075, last[4] * 0.7, last[4] * 0.8])
    return tube(r, { fold: (t, a, b) => cloth(i * 3 + 1, folds)(t, a, b) * smooth((t - 0.1) / 0.08) * (t < 0.3 ? 1 + (o.bunch ?? 0.6) : 1) })
  }) as [Tube, Tube]
  const wrist = o.wrist ?? 0.985, sh = f.shoulder ?? 0.183, narrow = sh / 0.183
  const armZ = (y: number) => f.armZ[0] + (f.armZ[1] - f.armZ[0]) * smooth((1.22 - y) / 0.26)
  const arms = [0, 1].map((i) => {
    const a = f.arms[i]!, q = i ? -1 : 1, r: Slice[] = []
    for (let y = wrist; y < (f.shoulder ? 1.36 : 1.4); y += 0.045) { const w = at(a, 2, 1, 0.98, y); r.push([q * (at(a, 2, 0, 0.98, y) + Math.max(0, 0.98 - y) * 0.12), y, armZ(y), w, w * lerp(1.02, 1.22, smooth((y - 1.05) / 0.2)), w * lerp(1.02, 1.22, smooth((y - 1.05) / 0.2))]) }
    // Without padding a shoulder slopes down from the neck.
    if (f.shoulder) r.push([q * (sh + 0.012), 1.38, armZ(1.39), 0.053 * narrow, 0.062, 0.066], [q * (sh - 0.003), 1.42, armZ(1.44) - 0.004, 0.044 * narrow, 0.053, 0.059], [q * (sh - 0.032), 1.45, armZ(1.47) - 0.006, 0.032, 0.042, 0.048])
    else r.push([q * at(a, 2, 0, 0.98, 1.4), 1.41, armZ(1.41) - 0.004, 0.064, 0.076, 0.078], [q * (at(a, 2, 0, 0.98, 1.43) - 0.022), 1.475, armZ(1.47) - 0.006, 0.055, 0.066, 0.07], [q * 0.15 * narrow, 1.515, armZ(1.5) - 0.008, 0.03, 0.045, 0.05])
    return tube(r.reverse(), { fold: cloth(i * 2 + 5, folds * 1.15) })
  }) as [Tube, Tube]
  const torso = tube(f.torso, { fold: cloth(9, folds * 0.8) }), s = new Shape()
  s.join(legs[0], 3).join(legs[1], 4, 0.012).join(torso, 0, 0.035)
  // Arms that hang close to the body would grow together with it, so they are made apart and only meet in the shoulder.
  const part = (a: Tube, up: boolean): Solid => ({ f: (x, y, z) => { const d = a.f(x, y, z), e = up ? 1.365 - y : y - 1.41; return Math.max(d, e) }, span: a.span }), sleeves = f.shoulder ? arms.map((a) => new Shape().join(part(a, false), 0)) : []
  arms.forEach((a, i) => s.join(f.shoulder ? part(a, true) : a, 1 + i, f.shoulder ? 0.03 : 0.045))
  for (const i of [0, 1]) {
    const q = i ? -1 : 1, x = mm(f.legs[8 + i * 2]!), z = mm(f.legZ[6]! + f.legZ[7]!) / 2, a = f.toes, sn = Math.sin(a) * q, cs = Math.cos(a), P = (d: number, side: number, y: number): Vec3 => [x + sn * d + cs * side, y, z + cs * d - sn * side]
    const slim = o.shoe === 'shoe' ? 0.9 : 1, tall = o.shoe === 'shoe' ? 0.92 : 1
    // Along the foot from heel to toe. A lying tube has its first radius upward.
    const row = (d: number, y: number, up: number, side: number): Slice => [...P(d, 0, y * tall), up * tall, side * slim, side * slim, 0.25] as unknown as Slice
    const upper = tube([row(-0.082, 0.045, 0.03, 0.026), row(-0.07, 0.05, 0.045, 0.034), row(-0.02, 0.055, 0.062, 0.037), row(0.045, 0.052, 0.062, 0.038), row(0.1, 0.045, 0.047, 0.044), row(0.15, 0.04, 0.038, 0.047), row(0.185, 0.036, 0.031, 0.041), row(0.205, 0.03, 0.02, 0.026)])
    const out: [number, number][] = [[-0.088, 0], [-0.08, 0.026], [-0.05, 0.037], [0.0, 0.034], [0.05, 0.036], [0.1, 0.046], [0.15, 0.05], [0.19, 0.041], [0.213, 0.018]]
    const sole = panel([...out, ...out.slice(1).reverse().map(([d, w]): [number, number] => [d, -w])].map(([d, w]) => { const p = P(d, w * slim, 0); return [p[0], p[2]] as const }), 'y', 0, 0.03 * slim, 0.006)
    s.join(upper, 5 + i, 0.012).join(sole, 5 + i, 0.004)
    if (o.shoe !== 'shoe') s.join(tube([[x, 0.05, z - 0.008, 0.036, 0.05, 0.048], [x, 0.12, z, 0.039, 0.052, 0.05], [mm(f.legs[12 + i * 2]!), 0.19, z, 0.041, 0.05, 0.05], [mm(f.legs[16 + i * 2]!), 0.25, z, 0.04, 0.047, 0.05]]), 5 + i, 0.012)
  }
  s.cut({ f: (_x, y) => y, span: [-1, -0.1, -1, 1, 0.02, 1] }, 0.002)
  const zAt = (y: number) => { const r = torso.at(torso.along(0, y, 0)); return r[2]! }
  const arm = [0, 1].map((i): Vec3 => [(i ? -1 : 1) * sh, f.shoulder ? 1.428 : 1.462, armZ(1.46) - 0.004]) as [Vec3, Vec3]
  const down = (i: 0 | 1, far: number): Vec3 => { let p = arm[i], left = far; for (let y = 1.4; y > 0.8; y -= 0.02) { const c: Vec3 = [(i ? -1 : 1) * at(f.arms[i]!, 2, 0, 0.98, y) + (y < 0.98 ? (i ? 1 : -1) * (y - 0.98) * 0.12 : 0), y, armZ(y)], l = Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]); if (l >= left) { const u = left / l; return [lerp(p[0], c[0], u), lerp(p[1], c[1], u), lerp(p[2], c[2], u)] } left -= l; p = c } return p }
  const legAt = (i: 0 | 1, y: number): Vec3 => { const k = clamp(Math.round((y - 0.02) / 0.05), 0, rows - 1); return [mm(f.legs[k * 4 + i * 2]!), y, mm(f.legZ[k * 2]! + f.legZ[k * 2 + 1]!) / 2] }
  const knee = (i: 0 | 1): Vec3 => { const p = legAt(i, 0.505); return [p[0], p[1], p[2] + 0.006] }, ankle = (i: 0 | 1): Vec3 => { const p = legAt(i, 0.17); return [mm(f.legs[8 + i * 2]!), 0.092, p[2] - 0.006] }
  const bent = f.shoulder ? 0.292 : 0.288, long = f.shoulder ? 0.552 : 0.54
  const stand: Stand = {
    hips: [0, 0.965, zAt(0.96)], spine: [0, 1.075, zAt(1.07) - 0.008], chest: [0, 1.21, zAt(1.2) - 0.012], neck: [0, 1.515, zAt(1.5) - 0.004], head: [0, 1.608, zAt(1.6)],
    arm, fore: [down(0, bent), down(1, bent)], hand: [down(0, long), down(1, long)], leg: [[0.052 + 0.044 * narrow, 0.925, legAt(0, 0.77)[2] - 0.008], [-0.052 - 0.044 * narrow, 0.925, legAt(1, 0.77)[2] - 0.008]], shin: [knee(0), knee(1)], foot: [ankle(0), ankle(1)], toes: f.toes,
  }
  const low = f.torso.filter((r) => r[1] < 1.49), top = low[low.length - 1]!, bare = tube([...low, [0, 1.505, top[2], 0.1, 0.06], [0, 1.53, top[2], 0.05, 0.035]]).f
  const yoke: Field = (x, y, z) => { const d = bare(x, y, z), e = y > 1.36 ? Math.min(arms[0].f(x, y, z), arms[1].f(x, y, z)) : 1, h = Math.max(0.03 - Math.abs(d - e), 0) / 0.03; return Math.min(d, e) - h * h * 0.0075 }
  return { shape: s, sleeves, torso, yoke, legs, arms, stand, mass: { torso: torso.f, armL: arms[0].f, armR: arms[1].f, legL: legs[0].f, legR: legs[1].f } }
}
/** Looks for the seven parts of a garment. */
export function garmentLooks(f: Fit, g: Garment, o: { rough?: number; sleeve?: number } = {}): Look[] {
  const p = f.photo, r = o.rough ?? 0.92, S = p.side ? 1 : 0, sleeve = (q: number) => (x: number) => (x * q > 0.1 ? S : 0)
  return [
    { photo: p, layer: 0, hold: 'body', wrap: g.torso, rough: r }, { photo: p, layer: 0, hold: 'body', wrap: g.arms[0], side: sleeve(1), rough: r }, { photo: p, layer: 0, hold: 'body', wrap: g.arms[1], side: sleeve(-1), rough: r },
    { photo: p, layer: 0, hold: 'body', wrap: g.legs[0], side: (_x, y) => (y < 0.82 ? S : 0), rough: r }, { photo: p, layer: 0, hold: 'body', wrap: g.legs[1], side: (_x, y) => (y < 0.82 ? S : 0), rough: r },
    { photo: p, layer: 0, hold: 'legL', side: S, rough: 0.72, bump: 0.8 }, { photo: p, layer: 0, hold: 'legR', side: S, rough: 0.72, bump: 0.8 },
  ]
}

// ---- Four armies ------------------------------------------------------------

export type Side = 'desert' | 'urban' | 'winter' | 'night'
export type Role = 'rifleman' | 'heavy' | 'scout' | 'marksman' | 'officer'

type Pt = readonly [number, number]
/** A pouch, plate or box: which view it was measured in, its corners there in pixels, and its depth in metres. */
type Box = readonly [view: 'f' | 'b', x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, round: number, kind?: 'hip' | 'pack' | 'hard' | 'left']
interface Army {
  fit: Fit
  /** Middle column and ground row of the front, back and side in the original picture, and pixels per metre. */
  px: readonly [Pt, Pt, Pt, number]
  vest: readonly Pt[]; plate: number; band: readonly [number, number, number]; belt: readonly [number, number, number]; buckle: readonly [number, number]
  boxes: readonly Box[]; pads: boolean; wires?: readonly (readonly Vec3[])[]
  head: HeadSpec; glove: Vec3
}
interface HeadSpec {
  photo: Photo; top: number; fx: number; ft: number; sz: number; st: number
  dome: readonly [wide: number, tall: number, deep: number, z: number]
  rim: readonly Pt[]; rail?: readonly Pt[]; mount?: readonly Pt[]; straps?: readonly (readonly Pt[])[]
  goggles: readonly Pt[]; glass?: boolean; face: readonly [dy: number, dz: number]
  neck: 'scarf' | 'gaiter' | 'hood'; ears?: boolean; tubes?: boolean
}

const shot = (name: string, w: number, front: View, back: View, side: View): Photo => ({ url: name, w, h: 1024, front, back, side })
/** A head picture: size, then for each view the shift from the sheet to the picture. */
const headShot = (name: string, w: number, h: number, top: number, f: readonly [number, number, number, number], s: readonly [number, number, number, number], b: readonly [number, number, number, number]): Photo => {
  const view = ([dx, dy, mid, t]: readonly [number, number, number, number]): View => [mid + dx, t + dy + top * 1017, 1017]
  return { url: name, w, h, front: view(f), side: view(s), back: view(b) }
}

const ARMIES: Record<Side, () => Army> = {
  desert: () => ({
    fit: {
      photo: shot('desert', 1080, [214, 997, 518.72], [631, 995, 516.58], [967, 996, 517.65]), toes: 0.2, crotch: 0.83,
      legs: [212, 58, -209, 57, 189, 66, -186, 65, 178, 47, -175, 48, 175, 39, -172, 40, 176, 43, -174, 40, 169, 70, -170, 52, 174, 73, -174, 69, 162, 77, -160, 79, 155, 80, -160, 81, 157, 80, -163, 74, 147, 66, -148, 64, 139, 71, -142, 68, 128, 78, -126, 72, 117, 84, -121, 85, 122, 99, -123, 100, 122, 107, -120, 108],
      legZ: [120, -87, 110, -81, 80, -70, 60, -64, 54, -78, 80, -79, 74, -88, 76, -95, 72, -99, 78, -97, 88, -82, 94, -76, 100, -80, 118, -73, 131, -86, 146, -86],
      arms: [[339, 31, 334, 36, 319, 46, 310, 57, 291, 60, 273, 61, 254, 57, 236, 63, 217, 62, 199, 63], [346, 32, 341, 35, 324, 47, 313, 55, 297, 56, 280, 56, 260, 56, 243, 60, 225, 57, 207, 56]], armZ: [-0.02, 0.078],
      torso: [[0, 0.8, 0.03, 0.15, 0.1, 0.105], [0, 0.88, 0.024, 0.205, 0.13, 0.14], [0, 0.95, 0.014, 0.19, 0.138, 0.142], [0, 1.03, 0.008, 0.174, 0.13, 0.12], [0, 1.12, 0, 0.17, 0.116, 0.114], [0, 1.22, -0.005, 0.177, 0.118, 0.118], [0, 1.32, -0.01, 0.184, 0.118, 0.124], [0, 1.4, -0.02, 0.178, 0.104, 0.114], [0, 1.46, -0.024, 0.146, 0.084, 0.094], [0, 1.51, -0.018, 0.094, 0.069, 0.074], [0, 1.56, -0.006, 0.068, 0.06, 0.062], [0, 1.64, 0.01, 0.06, 0.055, 0.06]],
    },
    px: [[322, 987], [805, 983], [1271, 986], 518], glove: [1.75, 1.5, 1.2],
    vest: [[240, 182], [262, 168], [284, 170], [290, 200], [302, 210], [348, 210], [358, 198], [368, 168], [392, 170], [405, 182], [400, 230], [394, 290], [400, 300], [400, 392], [244, 392], [244, 300], [248, 290], [241, 230]], plate: 0.034, band: [298, 392, 0.022], belt: [412, 445, 0.013], buckle: [306, 342],
    boxes: [
      ['f', 257, 319, 296, 391, 0.12, 0.226, 0.012], ['f', 300, 319, 340, 391, 0.12, 0.231, 0.012], ['f', 343, 319, 383, 391, 0.12, 0.226, 0.012],
      ['f', 260, 287, 292, 330, 0.158, 0.206, 0.005, 'hard'], ['f', 303, 287, 336, 330, 0.162, 0.211, 0.005, 'hard'], ['f', 346, 286, 378, 330, 0.158, 0.206, 0.005, 'hard'],
      ['f', 391, 331, 444, 404, 0.085, 0.19, 0.016], ['f', 375, 232, 403, 271, 0.05, 0.142, 0.006, 'hard'], ['f', 206, 394, 249, 470, -0.03, 0.075, 0.016, 'hip'], ['b', 685, 403, 727, 462, -0.1, 0.0, 0.016, 'left'],
      ['b', 757, 206, 856, 411, -0.196, -0.11, 0.022, 'pack'],
    ], pads: true, wires: [[[0.124, 1.448, 0.112], [0.12, 1.51, 0.108], [0.11, 1.562, 0.1]]],
    head: {
      photo: headShot('head-desert', 804, 328, 1.87, [-63, -22, 191.5, 26], [205, -377, 216, 381], [478, -718, 190.5, 722]), top: 1.87, fx: 191.5, ft: 26, sz: 216, st: 381, dome: [0.113, 0.117, 0.127, 0.03],
      rim: [[50, 366], [335, 366], [335, 532], [312, 545], [291, 556], [274, 544], [240, 546], [195, 538], [172, 521], [155, 497], [135, 493], [66, 496], [50, 480]],
      rail: [[147, 452], [165, 434], [255, 436], [300, 500], [295, 527], [282, 522], [260, 470], [175, 470], [157, 464]], mount: [[162, 118], [168, 92], [174, 50], [208, 50], [216, 92], [228, 118], [214, 122], [176, 122]],
      straps: [[[133, 485], [152, 485], [150, 590], [135, 590]], [[135, 585], [155, 592], [120, 650], [106, 642]], [[148, 588], [270, 546], [275, 558], [152, 602]]],
      goggles: [[106, 152], [120, 143], [191, 140], [264, 143], [279, 152], [276, 195], [262, 206], [235, 208], [215, 200], [193, 181], [172, 200], [150, 209], [122, 205], [110, 196]], face: [0, 0], neck: 'scarf',
    },
  }),
  urban: () => ({
    fit: {
      photo: shot('urban', 1160, [222, 1002, 524.6], [658.5, 1003, 525.67], [1028, 1003, 525.67]), toes: 0.2, crotch: 0.83,
      legs: [215, 57, -214, 58, 184, 66, -192, 62, 176, 51, -184, 51, 174, 47, -182, 47, 169, 58, -177, 57, 186, 70, -183, 74, 179, 76, -173, 75, 172, 84, -172, 84, 166, 80, -167, 79, 159, 75, -162, 74, 157, 68, -152, 67, 152, 73, -146, 73, 137, 72, -132, 71, 135, 80, -132, 82, 139, 101, -137, 105, 134, 108, -128, 112],
      legZ: [130, -99, 120, -91, 95, -82, 84, -82, 66, -90, 76, -84, 80, -98, 82, -101, 86, -97, 90, -91, 98, -84, 106, -70, 114, -58, 137, -61, 148, -76, 160, -80],
      arms: [[362, 34, 349, 41, 345, 54, 330, 57, 312, 56, 290, 59, 275, 60, 257, 62, 239, 61, 220, 63], [365, 36, 347, 42, 335, 51, 320, 58, 298, 59, 276, 58, 256, 61, 235, 64, 214, 64, 200, 66]], armZ: [-0.004, 0.085],
      torso: [[0, 0.8, 0.045, 0.15, 0.11, 0.105], [0, 0.88, 0.036, 0.212, 0.142, 0.138], [0, 0.95, 0.03, 0.2, 0.15, 0.14], [0, 1.03, 0.044, 0.178, 0.132, 0.124], [0, 1.12, 0.03, 0.172, 0.12, 0.12], [0, 1.22, 0.02, 0.178, 0.12, 0.12], [0, 1.32, 0.01, 0.187, 0.12, 0.124], [0, 1.4, 0, 0.182, 0.106, 0.114], [0, 1.46, -0.006, 0.15, 0.085, 0.094], [0, 1.51, 0, 0.098, 0.07, 0.074], [0, 1.56, 0.012, 0.07, 0.061, 0.063], [0, 1.64, 0.03, 0.062, 0.056, 0.06]],
    },
    px: [[319, 1002], [799.5, 1002], [1281, 1002], 525], glove: [0.63, 0.65, 0.53],
    vest: [[243, 182], [258, 168], [278, 170], [285, 205], [300, 215], [350, 215], [362, 205], [372, 166], [392, 164], [405, 180], [398, 240], [398, 290], [396, 402], [256, 402], [254, 290], [257, 240]], plate: 0.032, band: [318, 402, 0.022], belt: [418, 448, 0.012], buckle: [312, 344],
    boxes: [
      ['f', 257, 302, 298, 400, 0.13, 0.246, 0.012], ['f', 302, 302, 343, 400, 0.13, 0.25, 0.012], ['f', 350, 304, 390, 400, 0.13, 0.246, 0.012], ['f', 277, 226, 372, 288, 0.12, 0.196, 0.016],
      ['f', 397, 319, 422, 398, 0.13, 0.202, 0.007, 'hard'], ['f', 420, 350, 431, 398, 0.06, 0.15, 0.007, 'hard'], ['b', 736, 212, 866, 412, -0.232, -0.1, 0.034, 'pack'],
    ], pads: true, wires: [[[0.166, 1.3, 0.18], [0.168, 1.42, 0.178], [0.17, 1.512, 0.176]], [[0.187, 1.68, 0.03], [0.2, 1.72, 0.04], [0.197, 1.76, 0.045], [0.118, 1.77, 0.045]].map((p): Vec3 => [p[0]! * 0.62, p[1]!, p[2]!])],
    head: {
      photo: headShot('head-urban', 824, 328, 1.87, [-408, -24, 543, 28], [-141, -373, 591, 377], [135, -717, 549, 721]), top: 1.87, fx: 543, ft: 28, sz: 591, st: 377, dome: [0.112, 0.116, 0.124, 0.049],
      rim: [[405, 360], [690, 360], [690, 532], [677, 542], [655, 556], [634, 546], [620, 528], [600, 482], [505, 478], [485, 493], [420, 494], [408, 480]],
      rail: [[490, 460], [510, 440], [605, 440], [640, 480], [650, 530], [635, 536], [615, 490], [592, 470], [505, 472]], mount: [[492, 80], [522, 48], [562, 48], [597, 80], [570, 105], [520, 105]],
      goggles: [[465, 158], [540, 153], [625, 158], [619, 192], [595, 202], [565, 197], [555, 175], [545, 170], [535, 175], [525, 199], [495, 202], [472, 187]], glass: true, face: [0, 0.027], neck: 'gaiter', ears: true,
    },
  }),
  winter: () => ({
    fit: {
      photo: shot('winter', 1280, [246.5, 1004, 526.2], [718, 1002, 524.6], [1115, 1003, 525.13]), toes: 0.2, crotch: 0.8,
      legs: [188, 60, -192, 58, 169, 67, -179, 62, 159, 57, -172, 55, 153, 57, -162, 55, 152, 60, -164, 61, 156, 60, -167, 62, 164, 70, -172, 72, 165, 92, -169, 86, 158, 90, -157, 96, 158, 94, -156, 92, 145, 86, -140, 82, 133, 81, -139, 84, 135, 86, -125, 92, 133, 100, -124, 103, 126, 108, -119, 106, 117, 108, -112, 107],
      legZ: [120, -112, 110, -107, 90, -99, 66, -92, 56, -102, 50, -110, 70, -128, 80, -129, 102, -126, 116, -122, 132, -120, 138, -102, 146, -99, 158, -94, 168, -104, 172, -105],
      arms: [[379, 39, 372, 49, 355, 58, 333, 70, 304, 74, 280, 71, 256, 76, 236, 84, 212, 82, 190, 78], [400, 39, 388, 48, 377, 59, 350, 68, 322, 74, 296, 73, 271, 75, 246, 84, 220, 82, 196, 78]], armZ: [0.008, 0.1],
      torso: [[0, 0.845, 0.035, 0.205, 0.165, 0.165], [0, 0.875, 0.035, 0.226, 0.174, 0.174], [0, 0.93, 0.034, 0.222, 0.172, 0.168], [0, 1.0, 0.034, 0.2, 0.156, 0.15], [0, 1.08, 0.034, 0.186, 0.146, 0.138], [0, 1.2, 0.024, 0.192, 0.15, 0.138], [0, 1.32, 0.016, 0.2, 0.142, 0.138], [0, 1.4, 0.002, 0.194, 0.124, 0.128], [0, 1.46, -0.004, 0.16, 0.1, 0.108], [0, 1.52, 0.006, 0.104, 0.08, 0.084], [0, 1.58, 0.018, 0.074, 0.064, 0.066], [0, 1.65, 0.035, 0.062, 0.056, 0.06]],
    },
    px: [[299.5, 998], [813, 995], [1298, 996], 525.5], glove: [0.72, 0.78, 0.86],
    vest: [[212, 184], [232, 174], [246, 178], [262, 212], [280, 219], [322, 219], [338, 212], [352, 176], [366, 173], [382, 183], [378, 240], [384, 300], [386, 400], [226, 400], [222, 300], [226, 240]], plate: 0.03, band: [322, 400, 0.022], belt: [412, 440, 0.014], buckle: [283, 322],
    boxes: [
      ['f', 227, 304, 275, 399, 0.14, 0.258, 0.014], ['f', 283, 302, 332, 399, 0.14, 0.264, 0.014], ['f', 337, 304, 384, 399, 0.14, 0.258, 0.014],
      ['f', 372, 403, 406, 468, 0.09, 0.2, 0.014, 'hip'], ['f', 172, 402, 224, 484, 0.0, 0.12, 0.018, 'hip'], ['f', 404, 394, 433, 468, -0.1, 0.02, 0.016, 'hip'],
      ['b', 757, 215, 896, 440, -0.288, -0.11, 0.045, 'pack'], ['b', 765, 197, 892, 270, -0.262, -0.12, 0.036, 'pack'], ['b', 722, 296, 768, 408, -0.24, -0.11, 0.026, 'pack'], ['b', 890, 296, 930, 408, -0.24, -0.11, 0.026, 'pack'],
    ], pads: false,
    head: {
      photo: headShot('head-winter', 792, 332, 1.87, [-773, -20, 903, 24], [-499, -375, 948, 379], [-237, -716, 903, 720]), top: 1.87, fx: 903, ft: 24, sz: 948, st: 379, dome: [0.115, 0.118, 0.125, 0.052],
      rim: [[755, 362], [1040, 362], [1040, 534], [1018, 546], [996, 554], [960, 544], [920, 541], [890, 528], [865, 511], [835, 496], [775, 484], [758, 474]],
      straps: [[[842, 502], [862, 500], [882, 575], [862, 582]], [[858, 575], [880, 590], [840, 652], [828, 642]], [[878, 573], [960, 550], [963, 563], [882, 592]]],
      goggles: [[812, 145], [825, 136], [905, 134], [980, 137], [999, 145], [995, 190], [980, 212], [945, 214], [925, 197], [905, 181], [882, 197], [860, 214], [830, 210], [819, 192]], face: [0.008, 0.025], neck: 'hood',
    },
  }),
  night: () => ({
    fit: {
      photo: shot('night', 1112, [220.5, 999, 502.67], [644.5, 995, 501.07], [1019.5, 1001, 503.21]), toes: 0.2, crotch: 0.84,
      legs: [238, 56, -242, 56, 213, 71, -221, 67, 200, 54, -210, 52, 197, 47, -206, 46, 196, 48, -206, 48, 200, 66, -205, 73, 190, 80, -192, 78, 176, 80, -184, 82, 175, 83, -179, 79, 175, 77, -177, 75, 175, 73, -171, 69, 163, 71, -157, 69, 158, 76, -149, 73, 143, 79, -133, 79, 141, 98, -136, 97, 138, 105, -132, 107],
      legZ: [120, -82, 110, -78, 95, -71, 86, -65, 74, -57, 73, -75, 88, -84, 78, -86, 78, -86, 80, -78, 88, -65, 98, -52, 110, -50, 130, -57, 148, -55, 160, -50],
      arms: [[369, 30, 358, 36, 339, 50, 319, 58, 301, 61, 281, 61, 264, 66, 245, 66, 226, 70, 208, 67], [377, 32, 362, 36, 344, 47, 322, 59, 299, 61, 279, 62, 262, 67, 242, 68, 224, 65, 205, 63]], armZ: [0, 0.072],
      torso: [[0, 0.8, 0.058, 0.15, 0.1, 0.1], [0, 0.88, 0.052, 0.214, 0.124, 0.118], [0, 0.95, 0.046, 0.202, 0.13, 0.126], [0, 1.03, 0.04, 0.174, 0.126, 0.12], [0, 1.12, 0.035, 0.164, 0.116, 0.114], [0, 1.22, 0.03, 0.172, 0.116, 0.114], [0, 1.32, 0.02, 0.182, 0.118, 0.118], [0, 1.4, 0.01, 0.178, 0.106, 0.108], [0, 1.46, 0.002, 0.15, 0.086, 0.09], [0, 1.51, 0.006, 0.1, 0.071, 0.075], [0, 1.56, 0.02, 0.076, 0.063, 0.066], [0, 1.64, 0.036, 0.064, 0.057, 0.06]],
    },
    px: [[328.5, 993], [823.5, 990], [1290.5, 994], 502], glove: [0.5, 0.52, 0.56],
    vest: [[250, 206], [264, 197], [286, 195], [300, 215], [318, 222], [358, 222], [376, 210], [382, 196], [398, 196], [413, 207], [404, 240], [402, 300], [398, 402], [274, 402], [272, 300], [276, 240]], plate: 0.03, band: [316, 402, 0.022], belt: [415, 440, 0.012], buckle: [326, 352],
    boxes: [
      ['f', 282, 310, 316, 411, 0.13, 0.244, 0.011], ['f', 321, 310, 355, 411, 0.13, 0.248, 0.011], ['f', 359, 312, 394, 411, 0.13, 0.244, 0.011], ['f', 366, 220, 396, 259, 0.13, 0.182, 0.008, 'hard'],
      ['b', 784, 353, 866, 420, -0.158, -0.07, 0.02],
    ], pads: true, wires: [[[0.105, 1.462, 0.168], [0.108, 1.42, 0.172], [0.118, 1.37, 0.176], [0.137, 1.345, 0.17]]],
    head: {
      photo: headShot('head-night', 828, 348, 1.904, [-1137, -4, 1257, 44], [-828, -362, 1335, 402], [-563, -704, 1264, 744]), top: 1.904, fx: 1257, ft: 44, sz: 1335, st: 402, dome: [0.106, 0.114, 0.12, 0.057],
      rim: [[1140, 384], [1420, 384], [1420, 552], [1402, 552], [1380, 563], [1360, 556], [1336, 526], [1312, 508], [1230, 506], [1160, 509], [1142, 496]],
      rail: [[1215, 480], [1225, 461], [1325, 459], [1375, 505], [1378, 542], [1355, 546], [1335, 506], [1315, 492], [1225, 492]], mount: [[1217, 112], [1232, 98], [1282, 98], [1302, 112], [1288, 132], [1232, 132]],
      straps: [[[1228, 520], [1250, 520], [1250, 590], [1230, 590]], [[1225, 590], [1250, 596], [1216, 637], [1200, 630]], [[1245, 586], [1350, 566], [1353, 580], [1246, 602]]],
      goggles: [[1182, 172], [1192, 165], [1260, 164], [1325, 166], [1337, 175], [1332, 210], [1315, 219], [1285, 217], [1270, 197], [1259, 190], [1247, 197], [1230, 219], [1200, 217], [1189, 202]], face: [0.05, 0.03], neck: 'gaiter', tubes: true,
    },
  }),
}

const shrink = (p: readonly Pt[], by: number): Pt[] => { const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length; return p.map(([x, y]) => { const l = Math.hypot(x - cx, (y - cy) * 1.8) || 1; return [x - ((x - cx) / l) * by, y - (((y - cy) * 1.8) / l) * by] }) }

/** A real face instead of a mask. pieces places it: how far up and forward, for all levels of detail. */
export interface BareFace { key: string; url: string; pieces(level: number, up: number, ahead: number): Slices<Piece[]> }

/** What a hat covers: its hollow, and how far a point is above its edge (negative above). */
interface Cover { hollow: Field; edge: Field; z: number }

/** Helmet, goggles, mask and whatever is worn around the neck. */
function helmet(h: HeadSpec, look: Omit<Look, 'hold'>, body: Photo, bare: 'helmet' | 'cap' | null, belt: number): { pieces: Piece[]; cover: Cover } {
  const X = (p: number) => (p - h.fx) / 1017, Yf = (p: number) => h.top - (p - h.ft) / 1017, Z = (p: number) => (h.sz - p) / 1017, Ys = (p: number) => h.top - (p - h.st) / 1017
  const front = (p: readonly Pt[]) => p.map(([x, y]): Pt => [X(x), Yf(y)]), sideways = (p: readonly Pt[]) => p.map(([x, y]): Pt => [Z(x), Ys(y)])
  const [a, b, c, zc] = h.dome, [dy, dz] = h.face, cy = h.top - b, at = (hold: Hold, o: Partial<Look> = {}): Look => ({ ...look, hold, side: 1, ...o })
  // The face under the cloth: chin, jaw, cheeks and nose.
  const F = (y: number, w: number, f: number, k: number): Slice => [0, y + dy, dz + (f + k) / 2, w, (f - k) / 2, (f - k) / 2]
  const mask = new Shape()
  const head = tube([F(1.603, 0.03, 0.104, 0.03), F(1.614, 0.045, 0.117, 0.01), F(1.635, 0.058, 0.126, -0.02), F(1.664, 0.066, 0.129, -0.06), F(1.694, 0.0705, 0.127, -0.08), F(1.7235, 0.073, 0.124, -0.09), F(1.755, 0.075, 0.125, -0.094), F(1.8, 0.07, 0.11, -0.085), F(1.83, 0.05, 0.08, -0.06)])
  if (!bare) {
  mask.join(head, 0).join(egg([0, 1.692 + dy, 0.126 + dz], [0.0165, 0.026, 0.019], [-0.25, 0, 0]), 0, 0.016).join(egg([0, 1.625 + dy, 0.112 + dz], [0.026, 0.016, 0.014]), 0, 0.012)
  mask.cut(egg([0.033, 1.735 + dy, 0.13 + dz], [0.02, 0.014, 0.014]), 0.012).cut(egg([-0.033, 1.735 + dy, 0.13 + dz], [0.02, 0.014, 0.014]), 0.012)
  for (const q of [1, -1]) mask.join(egg([q * 0.032, 1.733 + dy, 0.113 + dz], [0.0125, 0.0115, 0.0125]), 5, 0.002)
  for (const s of h.straps ?? []) mask.join(over(head.f, panel(sideways(s), 'x', -0.12, 0.12, 0.001), 0.006, 0.002), 1, 0.001)
  }
  const neckTop = 1.6 + dy
  if (h.neck === 'hood') {
    mask.join(tube([[0, 1.5, dz - 0.01, 0.075, 0.075], [0, neckTop + 0.02, dz + 0.01, 0.062, 0.062]]), 2, 0.01)
    mask.join(ring([0, 1.592, 0.022], 0.088, 0.082, 0.036, 0.34, 1.35), 3, 0.012).join(ring([0, 1.556, 0.02], 0.09, 0.086, 0.034, 0.2, 1.2), 4, 0.01).join(egg([0, 1.632, -0.066], [0.082, 0.042, 0.034], [0.3, 0, 0]), 3, 0.03)
  } else {
    if (!bare) mask.join(tube([[0, 1.5, dz - 0.012, 0.075, 0.074], [0, neckTop - 0.02, dz + 0.002, 0.063, 0.066], [0, neckTop + 0.05, dz - 0.004, 0.06, 0.068]]), 2, 0.012)
    const S = h.neck === 'scarf' ? [[1.628, 0.066, 0.017, 0.2], [1.606, 0.074, 0.018, 0.02], [1.58, 0.078, 0.022, 0.14], [1.553, 0.084, 0.024, -0.02], [1.528, 0.086, 0.024, 0.1]] : [[1.612, 0.061, 0.011, 0.14], [1.594, 0.064, 0.012, 0.0], [1.574, 0.068, 0.014, 0.1], [1.55, 0.072, 0.016, -0.04], [1.526, 0.076, 0.019, 0.08]]
    for (const [y, r, k, t] of S) if (!bare || y! < 1.585) mask.join(ring([0.003 * Math.sin(y! * 90), y! + dy * 0.9, dz * 0.8 + 0.006], r!, r! * 1.06, k!, t!, 1.1), y! > 1.57 ? 2 : 4, 0.007)
  }
  const scarf: Piece = { shape: mask, cell: 0.0072, looks: [at('column'), at('head', { rough: 0.8 }), at('column'), at('column'), { photo: body, layer: 0, hold: 'column', side: 1, tint: 0 }, at('head', { rough: 0.2, bump: 0 })] }
  if (bare === 'cap') { const c = cap(dy + 0.04, dz + 0.022, body); return { pieces: [scarf, c.piece], cover: c.cover } }
  // The shell: a dome, cut along the rim.
  const shell = new Shape(), rim = panel(sideways(h.rim), 'x', -0.2, 0.2, 0.002)
  /** Round on top, slightly flared below the widest line. less makes it smaller, for the hollow inside. */
  const bowl = (less: number): Solid => { const top = egg([0, cy, zc], [a - less, b - less, c - less]), low = tube([[0, cy - 0.12, zc, a * 1.06 - less, c * 1.06 - less], [0, cy + 0.01, zc, a - less, c - less]]).f; return { f: (x, y, z) => (y > cy ? top.f(x, y, z) : low(x, y, z)), span: [-0.14, cy - 0.12, zc - 0.15, 0.14, h.top, zc + 0.15] } }
  const dome = bowl(0), hull: Solid = { f: (x, y, z) => { const p = dome.f(x, y, z), q = rim.f(x, y, z), k = Math.max(0.006 - Math.abs(p - q), 0) / 0.006; return Math.max(p, q) + k * k * 0.0015 }, span: dome.span }
  shell.join(hull, 0)
  if (h.mount) { shell.join(over(dome.f, panel(front(h.mount), 'z', 0, 0.3, 0.003), 0.012, 0.004), 1, 0.002); const m = front(h.mount), x0 = m.reduce((s, p) => Math.min(s, p[0]), 9) + 0.014, y0 = m.reduce((s, p) => Math.min(s, p[1]), 9) + 0.012, y1 = m.reduce((s, p) => Math.max(s, p[1]), -9) - 0.012; shell.cut(over((x, y, z) => -dome.f(x, y, z), brick([0, (y0 + y1) / 2, 0.2], [-x0 * 1.2, y1 - y0, 0.4], 0.002), -0.008, 0.002), 0.002) }
  if (h.rail) shell.join(over(dome.f, panel(sideways(h.rail), 'x', -0.2, 0.2, 0.002), 0.009, 0.003), 1, 0.002)
  // A roll of webbing along the rim and a pouch at the back.
  shell.join(over(dome.f, brick([0, Ys(h.st + 160), zc - c], [0.066, 0.05, 0.06], 0.008), 0.014), 0, 0.004)
  shell.cut(bowl(0.013), 0.003)
  if (h.ears) for (const q of [1, -1]) shell.join(tube([[q * 0.072, 1.706, Z(555), 0.03, 0.036, 0.036, 0.3], [q * 0.098, 1.706, Z(555), 0.047, 0.04, 0.04, 0.3], [q * 0.112, 1.706, Z(555), 0.045, 0.038, 0.038, 0.3], [q * 0.12, 1.704, Z(555), 0.032, 0.026, 0.026, 0.3]]), 2, 0.004)
  if (h.tubes) {
    for (const q of [1, -1]) { const x = q * 0.041, A: Vec3 = [x, Ys(449), Z(1083)], B: Vec3 = [x, Ys(379), Z(1167)], L = (t: number): Vec3 => [x, lerp(A[1], B[1], t), lerp(A[2], B[2], t)]; shell.join(rod(A, L(0.34), 0.024, 0.023), 3, 0.002).join(rod(L(0.3), L(0.72), 0.02), 3, 0.002).join(rod(L(0.74), B, 0.0215), 3, 0.002).cut(rod([x, A[1] - 0.012, A[2] + 0.014], L(0.03), 0.018), 0.002, 4) }
    shell.join(brick([0, Ys(425), Z(1140)], [0.05, 0.016, 0.02], 0.004), 3, 0.003).join(rod([0, Ys(428), Z(1140)], [0, Ys(470), Z(1150)], 0.011), 3, 0.004).join(rod([0, Ys(470), Z(1150)], [0, Ys(482), Z(1185)], 0.013), 3, 0.004)
  }
  const cover: Cover = { hollow: bowl(0.013).f, edge: rim.f, z: zc }
  const outside: Piece = { shape: shell, cell: 0.007, near: [mask], dark: 0.9, looks: [at('head', { rough: h.tubes || h.ears ? 0.68 : 0.9, bump: 0.5 }), at('head', { rough: 0.55, bump: 0.6 }), at('head', { rough: 0.5, bump: 0.5 }), at('head', { rough: 0.45, metal: 0.1, bump: 0.5 }), at('head', { rough: 0.12, bump: 0 })] }
  if (bare) {
    // Webbing from the rim past the ears to the chin.
    const strap = new Shape(), Y = dy + 0.04, D = dz + 0.022
    for (const q of [1, -1]) { const line: Vec3[] = [[q * 0.083, 1.715 + Y, 0.006 + D], [q * 0.0775, 1.655 + Y, 0.02 + D], [q * 0.062, 1.602 + Y, 0.045 + D], [q * 0.034, 1.569 + Y, 0.075 + D], [0, 1.563 + Y, 0.082 + D]]; for (let i = 0; i < 4; i++) strap.join(rod(line[i]!, line[i + 1]!, 0.005), 0, 0.002); strap.join(rod([q * 0.081, 1.7 + Y, -0.05 + D], line[1]!, 0.005), 0, 0.002) }
    return { cover, pieces: [scarf, outside, { shape: strap, cell: 0.0046, looks: [{ photo: body, layer: 0, hold: 'head', tint: 1, rough: 0.85, side: 0, wrap: patch(0.09, belt, 0.03, 0.006) }] }] }
  }
  // Goggles follow the curve of the face.
  const eyes = new Shape(), lens = new Shape(), curve = egg([0, 1.725 + dy, dz + 0.004], [0.098, 0.3, 0.118]).f, outline = front(h.goggles)
  if (h.glass) eyes.join(over(curve, panel(outline, 'z', dz + 0.02, dz + 0.3, 0.002), 0.016, 0.002), 1)
  if (h.tubes) for (const q of [1, -1]) lens.join(rod([q * 0.041, Ys(447), Z(1086)], [q * 0.041, Ys(445), Z(1089)], 0.0175), 1)
  if (h.glass) void 0
  else {
    eyes.join(over(curve, panel(outline, 'z', dz + 0.01, dz + 0.3, 0.004), 0.027, 0.006), 0).cut(panel(front(shrink(h.goggles, 11)), 'z', dz + 0.01, dz + 0.3, 0.004), 0.003)
    lens.join(over(curve, panel(front(shrink(h.goggles, 6)), 'z', dz + 0.04, dz + 0.3, 0.002), 0.0215, 0.001), 0)
    eyes.join(over(head.f, brick([0, 1.733 + dy, dz], [0.3, 0.026, 0.5], 0.003), 0.007), 2, 0.002)
  }
  return { cover, pieces: [
    { ...scarf, near: [shell] }, outside,
    ...(h.glass ? [] : [{ shape: lens, cell: 0.0056, dark: 0, looks: [at('head', { rough: 0.07, bump: 0 }), at('head', { rough: 0.05, bump: 0 })] }]),
    { shape: eyes, cell: 0.0056, near: [shell], dark: 0.6, looks: [at('head', { rough: 0.5, bump: 0.4 }), at('head', { rough: 0.07, bump: 0 }), at('head', { rough: 0.9 })] },
  ] }
}

/** Takes cloth from one clean spot of a photograph and folds it back and forth over a shape. */
const patch = (cx: number, cy: number, w: number, h: number): Pick<Tube, 'wrap' | 'behind'> => {
  const fold = (v: number, r: number) => { const t = (((v / r + 1) % 4) + 4) % 4; return (t < 2 ? t - 1 : 3 - t) * r }
  return { behind: () => false, wrap: (x, y, z, out) => { const r = Math.hypot(x, z - 0.03); out[0] = cx + fold(Math.atan2(x, z - 0.03) * Math.min(r, 0.1), w); out[1] = cy + fold(y + Math.max(0, 0.085 - r) - 1.8, h); out[2] = 0; out[3] = out[1]! } }
}
/** A soft field cap with a bill, for those who do not expect to be shot at. */
function cap(up: number, ahead: number, body: Photo): { piece: Piece; cover: Cover } {
  const s = new Shape(), y = 1.572 + up, z = ahead - 0.004, row = (h: number, w: number, f: number, b: number, sq = 0.12): Slice => [0, y + h, z, w, f, b, sq]
  s.join(tube([row(0.146, 0.0855, 0.112, 0.104), row(0.17, 0.0875, 0.113, 0.107), row(0.186, 0.0865, 0.111, 0.107), row(0.202, 0.0885, 0.113, 0.11), row(0.222, 0.0845, 0.108, 0.106), row(0.236, 0.069, 0.093, 0.09)], { round: 0.7, fold: (t, a, b) => 0.0016 * Math.sin(Math.atan2(b, a) * 6 + t * 7) }), 0)
  const band = tube([row(0.148, 0.0872, 0.1135, 0.1055), row(0.176, 0.0892, 0.1145, 0.1085)], { round: 0 })
  s.join(band, 0, 0.002)
  const bill: Solid = { span: [-0.09, y + 0.09, z + 0.05, 0.09, y + 0.17, z + 0.2], f: (px, py, pz) => { const u = px / 0.077, v = (pz - z - 0.082) / 0.086, d = (Math.hypot(u, v) - 1) * 0.076, top = y + 0.155 - 4.4 * px * px - 0.2 * Math.max(0, pz - z - 0.1); return Math.max(d, Math.abs(py - top) - 0.0034, z + 0.07 - pz) } }
  s.join(bill, 0, 0.003)
  const hollow = tube([row(0.1, 0.0765, 0.103, 0.0955), row(0.16, 0.077, 0.1035, 0.096), row(0.205, 0.076, 0.1, 0.094)]); s.cut(hollow, 0.002)
  const piece: Piece = { shape: s, cell: 0.0066, dark: 0.85, looks: [{ photo: body, layer: 0, hold: 'head', tint: 0, rough: 0.94, side: 0, bump: 1.1, wrap: patch(0.135, 0.71, 0.045, 0.05) }] }
  return { piece, cover: { hollow: tube([row(0.1, 0.0765, 0.103, 0.0955), row(0.3, 0.077, 0.1035, 0.096)]).f, edge: (_x, py) => y + 0.146 - py, z } }
}

/** Nobody carries a gun with a long neck: the head comes down between the shoulders and forward. */
const settle = (f: Frame) => { f.rest.neck!.at.y -= 0.02; f.rest.neck!.at.z += 0.012; f.rest.head!.at.y -= 0.016; f.rest.head!.at.z += 0.008; for (const n of ['armL', 'shoulderL', 'armR', 'shoulderR']) { f.rest[n]!.at.x *= 0.945; f.rest[n]!.at.y -= 0.012 } return f }

export interface Outfit { frame: Frame; levels: Later<THREE.BufferGeometry>[]; body: string; head: string; gloveTint: Vec3; height: number; /** How far gear sticks out behind and in front, metres. */ bulk: readonly [number, number] }
const outfits = new Map<string, Outfit>()

const COARSE = [1, 1.9, 3.6]
/** What all soldiers of a side have in common. */
function army(side: Side) {
  const A = ARMIES[side](), g = garment(A.fit, { folds: 0.0032, bunch: 1 }), f = settle(frame(g.stand, 1.8)), p = A.fit.photo, [F, B, , K] = A.px
  const X = (v: number, view: 'f' | 'b') => (view === 'f' ? (v - F[0]) / K : (B[0] - v) / K), Y = (v: number, view: 'f' | 'b') => (view === 'f' ? (F[1] - v) / K : (B[1] - v) / K)
  const gear = (o: Partial<Look> = {}): Look => ({ photo: p, layer: 0, hold: 'torso', tint: 1, rough: 0.86, side: 0, ...o })
  return { side, A, g, f, p, K, X, Y, gear, looks: garmentLooks(A.fit, g), belt: (Y(A.belt[0], 'f') + Y(A.belt[1], 'f')) / 2 }
}
type Troop = ReturnType<typeof army>

/** Vest, pouches, belt and pack. Everything worn over the jacket sits on the torso, not on the arms. */
function vest({ A, g, K, X, Y, belt }: Troop, role: Role, pack: boolean): Shape {
  const kit = new Shape(), base = g.yoke
  const outline = A.vest.map(([x, y]): Pt => [X(x, 'f'), Y(y, 'f')])
  kit.join(over(base, panel(outline, 'z', -0.4, 0.4, 0.004), A.plate, 0.012), 0)
  kit.join(over(base, brick([0, (Y(A.band[0], 'f') + Y(A.band[1], 'f')) / 2, 0], [0.6, (A.band[1] - A.band[0]) / K, 0.7], 0.004), A.band[2], 0.006), 1, 0.004)
  for (const y of [0.22, 0.5, 0.78]) kit.join(over(base, brick([0, Y(lerp(A.band[0], A.band[1], y), 'f'), 0], [0.6, 0.026, 0.7], 0.002), A.band[2] + 0.005, 0.002), 1, 0.001)
  // Webbing loops across the chest and shoulder pads.
  for (let i = 0; i < 3; i++) kit.join(over(base, brick([0, 1.44 - i * 0.047, 0], [0.24, 0.025, 0.7], 0.002), A.plate + 0.005, 0.002), 0, 0.001)
  for (const q of [1, -1]) kit.join(over(base, brick([q * 0.118, 1.5, -0.02], [0.056, 0.24, 0.2], 0.01, [0, 0, q * 0.12]), A.plate - 0.008, 0.01), 0, 0.006)
  kit.join(over(base, brick([0, belt, 0], [0.7, (A.belt[1] - A.belt[0]) / K, 0.8], 0.003), A.belt[2], 0.004), 2, 0.002)
  kit.join(over(base, brick([(X(A.buckle[0], 'f') + X(A.buckle[1], 'f')) / 2, belt, 0.3], [(A.buckle[1] - A.buckle[0]) / K, (A.belt[1] - A.belt[0]) / K + 0.006, 0.6], 0.004), A.belt[2] + 0.012, 0.004), 3, 0.002)
  const boxLooks: Record<string, number> = { hip: 5, pack: 6, hard: 4, left: 5 }
  for (const [v, x0, y0, x1, y1, z0, z1, r, kind] of A.boxes) {
    if (kind === 'pack' && !pack) continue
    const a = X(x0, v), b = X(x1, v), c = Y(y0, v), d = Y(y1, v), at: Vec3 = [(a + b) / 2, (c + d) / 2, (z0 + z1) / 2], size: Vec3 = [Math.abs(a - b), c - d, z1 - z0], look = boxLooks[kind ?? ''] ?? (v === 'f' ? 7 : 6)
    kit.join(brick(at, size, r), look, 0.004)
    // A flap over the top and a band across, thick enough to catch the light.
    if (kind !== 'hard' && r < 0.03) kit.join(brick([at[0], c - size[1] * 0.2, at[2] + (v === 'f' ? 0.003 : -0.003)], [size[0] + 0.004, size[1] * 0.42, size[2] + 0.004], r), look, 0.002)
    else if (kind === 'pack') for (const t of [0.3, 0.55, 0.8]) kit.join(brick([at[0], lerp(c, d, t), at[2] - 0.004], [size[0] * 0.94, 0.028, size[2] + 0.002], 0.01), look, 0.003)
  }
  if (!pack) kit.join(over(base, brick([0, 1.24, -0.3], [0.27, 0.3, 0.5], 0.01), A.plate + 0.012, 0.008), 6, 0.006)
  if (role === 'heavy') {
    // Thick collar and shoulder plates.
    for (const q of [1, -1] as const) { const arm = g.arms[q > 0 ? 0 : 1]; kit.join(over(arm.f, brick([q * 0.225, 1.39, arm.at(0.12)[2]!], [0.2, 0.17, 0.3], 0.03, [0, 0, q * 0.36]), 0.02, 0.02), q > 0 ? 8 : 9, 0.004) }
    kit.join(ring([0, 1.525, 0.004], 0.098, 0.1, 0.016, 0.12, 2.2), 0, 0.012).join(over(base, brick([0, 0.9, 0.2], [0.17, 0.2, 0.4], 0.02), 0.022, 0.01), 2, 0.004)
  }
  return kit
}
function kneePads({ g }: Troop): Shape {
  const pads = new Shape()
  g.legs.forEach((leg, i) => {
    const y0 = 0.545, m = leg.at(leg.along(0, y0, 0)), x = m[0]!, z = m[2]! + m[4]!, o: Pt[] = [[-0.052, 0.1], [0, 0.112], [0.052, 0.1], [0.068, 0.05], [0.068, -0.03], [0.048, -0.082], [0, -0.1], [-0.048, -0.082], [-0.068, -0.03], [-0.068, 0.05]]
    pads.join(over(leg.f, panel(o.map(([a, b]): Pt => [x + a, y0 + b]), 'z', m[2]! + 0.012, m[2]! + 0.3, 0.012), 0.014, 0.012), i, 0).join(egg([x, y0 + 0.004, z - 0.012], [0.056, 0.088, 0.036]), i, 0.012)
    for (const h of [0.052, -0.045]) pads.join(over(leg.f, brick([x, y0 + h, m[2]!], [0.26, 0.026, 0.4], 0.002), 0.006, 0.003), 2 + i, 0.002)
  })
  return pads
}

const armies = new Map<Side, Troop>(), parts = new Map<string, Later<THREE.BufferGeometry>>()
/** The same part is made once, however many roles wear it. */
const part = (key: string, make: () => Slices<THREE.BufferGeometry>) => { let p = parts.get(key); if (!p) parts.set(key, (p = new Later(make))); return p }

/** The geometry of one side and role in three levels of detail, shared by all who wear it. */
export function soldierOutfit(side: Side, role: Role, pack: boolean, face: BareFace | null = null): Outfit {
  const key = `${side} ${role} ${pack} ${face?.key ?? ''}`, known = outfits.get(key)
  if (known) return known
  let c = armies.get(side); if (!c) armies.set(side, (c = army(side)))
  const { A, g, f, p, gear, looks, belt } = c, C = c, padded = A.pads || role === 'heavy', torsoWrap = { wrap: g.torso }, base = g.yoke, hats = face ? (role === 'officer' ? 'cap' : 'helmet') : null
  const clothes = (l: number) => part(`body ${side} ${padded} ${l}`, () => { const pieces: Piece[] = [{ shape: g.shape, looks, cell: 0.015, near: [vest(C, 'rifleman', false)] }]; if (padded) pieces.push({ shape: kneePads(C), cell: 0.0104, hide: (x, y, z) => Math.min(g.legs[0].f(x, y, z), g.legs[1].f(x, y, z)), looks: [gear({ hold: 'padL', side: 1, rough: 0.6 }), gear({ hold: 'padR', side: 1, rough: 0.6 }), gear({ hold: 'legL', side: 1, wrap: g.legs[0] }), gear({ hold: 'legR', side: 1, wrap: g.legs[1] })] }); return sew(pieces, f, g.mass, COARSE[l]!, { thick: 0.0018, tint: 3, bare: false }) })
  const worn = (l: number) => part(`kit ${side} ${role} ${pack} ${l}`, () => {
    const kit = vest(C, role, pack), pieces: Piece[] = [{ shape: kit, cell: 0.0104, hide: base, near: [g.shape], looks: [gear(torsoWrap), gear(torsoWrap), gear({ ...torsoWrap, rough: 0.75, side: 0 }), gear({ rough: 0.5, side: 0 }), gear({ rough: 0.42, bump: 0.7, side: 1, ...(side === 'desert' && { tint: 3 as const }) }), gear({ hold: 'hips', side: 0.6 }), gear({ side: (_x, _y, z) => smooth((-0.11 - z) / 0.03) }), gear({ side: 1 }), gear({ photo: p, wrap: g.arms[0], side: 1, hold: 'armL', tint: 0 }), gear({ photo: p, wrap: g.arms[1], side: 1, hold: 'armR', tint: 0 })] }]
    if (role === 'marksman') pieces.push({ shape: shawl(g), cell: 0.012, hide: (x, y, z) => g.shape.distance(x, y, z), looks: [{ photo: p, layer: 0, hold: 'body', wrap: g.torso, rough: 0.97, bump: 1.4, tint: 3 }] })
    if (l < 2) for (const w of A.wires ?? []) if (w[0]![1] < 1.6) pieces.push({ skin: wire(w, 0.0034, 0), cell: 1, looks: [gear({ rough: 0.5, bump: 0, hold: w[0]![1] > 1.6 ? 'head' : 'torso' })] })
    return sew(pieces, f, g.mass, COARSE[l]!, null)
  })
  const top = (l: number) => part(`head ${side} ${hats} ${face?.key} ${l}`, function* () {
    const hat = helmet(A.head, { photo: A.head.photo, layer: 1, tint: 0 }, p, hats, belt), pieces = [...hat.pieces]
    if (face) {
      // Hair is pressed flat by the hat, and what is well under it is left out.
      const { hollow, edge, z } = hat.cover, skins = yield* face.pieces(l, A.head.face[0] + 0.04, A.head.face[1] + 0.022)
      for (const q of skins) {
        const v = q.skin!.pos
        for (let i = 0; i < v.length; i += 3) { const k = smooth((0.012 - edge(v[i]!, v[i + 1]!, v[i + 2]!)) / 0.016); if (k > 0) for (let n = 0; n < 3; n++) { const out = hollow(v[i]!, v[i + 1]!, v[i + 2]!) + 0.002; if (out <= 0) break; const dx = v[i]!, dz = v[i + 2]! - z, r = Math.hypot(dx, dz) || 1, m = 1 - Math.min(0.5, (out / r) * k); v[i] = dx * m; v[i + 2] = z + dz * m } }
        q.hide = (px, py, pz) => edge(px, py, pz) + 0.014
        yield
      }
      pieces.push(...skins)
    } else if (l < 2) for (const w of A.wires ?? []) if (w[0]![1] > 1.6) pieces.push({ skin: wire(w, 0.0034, 0), cell: 1, looks: [gear({ rough: 0.5, bump: 0, hold: w[0]![1] > 1.6 ? 'head' : 'torso' })] })
    return yield* sew(pieces, f, g.mass, COARSE[l]!, null)
  })
  const levels: Later<THREE.BufferGeometry>[] = []
  const whole = (l: number, shade: THREE.BufferGeometry | null): Slices<THREE.BufferGeometry> => (function* () { return yield* join([yield* clothes(l).wait(), yield* worn(l).wait(), yield* top(l).wait()], shade) })()
  levels[3] = new Later(function* () { return yield* thinBody(yield* whole(2, null)) })
  for (const l of [2, 1, 0]) levels[l] = new Later(function* () { return yield* whole(l, yield* levels[l + 1]!.wait()) })
  const out: Outfit = { frame: f, levels, body: p.url, head: A.head.photo.url, gloveTint: A.glove, height: A.head.top, bulk: [pack ? 0.13 : 0.04, 0.05] }
  outfits.set(key, out)
  return out
}

/** A ragged net over the shoulders for the marksman. */
function shawl(g: Garment): Shape {
  const s = new Shape(), body: Field = (x, y, z) => Math.min(g.torso.f(x, y, z), g.arms[0].f(x, y, z), g.arms[1].f(x, y, z))
  const edge: Field = (x, y, z) => { const a = Math.atan2(x, z), low = 1.3 + 0.03 * Math.sin(a * 9) + 0.022 * Math.sin(a * 23 + 1) + 0.03 * Math.cos(a * 2); return Math.max(low - y, y - 1.56) * 0.6 }
  s.join(over(body, { f: edge, span: [-0.36, 1.2, -0.26, 0.36, 1.58, 0.26] }, 0.03, 0.006), 0)
  for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2, x = Math.sin(a) * 0.24, z = Math.cos(a) * 0.13; s.join(over(body, rod([x, 1.34, z], [x * 1.12, 1.2 - 0.05 * ((i * 7) % 5) / 5, z * 1.05], 0.016, 0.008), 0.028, 0.004), 0, 0.006) }
  return s
}
