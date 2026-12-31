import * as THREE from 'three'
import { loadTexture, textureLoads } from '../../engine/materials'
import { TRAIL, TRAIL_FRAG, views } from '../steady'

// The hunter as he lies in his file: one mesh with three levels, its bones at rest, and his cloth.
// Made by assets-source/hunter/build.py. x to his left, y up, z forward, metres, feet on the ground.

const PATH = '/game-assets/real/wild/'
export interface Net { name: string; rows: number; cols: number; first: number; /** Columns of one half, 0 for one piece. */ half: number; /** Rows from the top in which the two halves are sewn together. */ weld: number }
export interface Digit { at: number[]; x: number[]; y: number[]; z: number[]; len: number[] }
export interface HunterFile {
  geometry: THREE.BufferGeometry; levels: { start: number; count: number }[]; names: string[]; /** Turn and place of each bone at rest, and the way back. */ rest: THREE.Matrix4[]; back: THREE.Matrix4[]
  joints: Record<string, [number, number, number]>; nets: Net[]; digits: Digit[]; /** Where the rings of a limb sit, in metres from its first joint. */ arm: number[]; leg: number[]; /** First ring of a limb. */ first: Record<string, number>; held: { cape: { bone: number[]; weight: number[] } }
}
interface Head { points: number; box: number; arrays: [string, string, number, number][]; index: [number, number][]; bones: { name: string; rest: number[] }[]; joints: HunterFile['joints']; nets: Net[]; digits: Digit[]; arm: number[]; leg: number[]; first: Record<string, number>; held: HunterFile['held'] }
const NAMES: Record<string, [string, boolean]> = { p: ['position', true], n: ['normal', true], uv: ['uv', true], tile: ['aTile', false], look: ['aLook', false], tint: ['aTint', true], bone: ['skinIndex', false], weight: ['skinWeight', true], dp: ['aBentP', true], dn: ['aBentN', true], limb: ['aLimb', false] }
let file: Promise<HunterFile> | null = null
export const hunterFile = () => (file ??= read())
async function read(): Promise<HunterFile> {
  const r = await fetch(PATH + 'hunter.body'); if (!r.ok) throw new Error(`hunter.body: ${r.status}`)
  const raw = await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), long = new DataView(raw).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 8, long))) as Head, b = new Uint8Array(raw, 8 + long)
  /** Differences from point to point, low bytes and high bytes apart. */
  const take = (at: number, n: number, w: number, bytes: number, out: Uint8Array | Uint16Array) => { const all = n * w; for (let c = 0, k = 0; c < w; c++) { let v = 0; for (let i = 0; i < n; i++, k++) { v += b[at + k]! + (bytes > 1 ? b[at + all + k]! << 8 : 0); out[i * w + c] = v } } }
  const g = new THREE.BufferGeometry(); g.name = 'hunter'
  for (const [n, type, w, at] of h.arrays) { const bytes = Number(type[1]), size = h.points * w, u = bytes > 1 ? new Uint16Array(size) : new Uint8Array(size); take(at, h.points, w, bytes, u); const [name, norm] = NAMES[n]!, a = type[0] === 'i' ? new Int16Array(u.buffer) : u; g.setAttribute(name, new THREE.BufferAttribute(a, w, norm)) }
  const many = h.index.reduce((s, [, n]) => s + n, 0), index = new Uint16Array(many), levels: HunterFile['levels'] = []; let at = 0
  for (const [from, n] of h.index) { take(from, n, 1, 2, index.subarray(at, at + n)); levels.push({ start: at, count: n }); at += n }
  g.setIndex(new THREE.BufferAttribute(index, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.6)
  const rest = h.bones.map((x) => new THREE.Matrix4().fromArray(x.rest)), box = new THREE.Matrix4().makeScale(h.box, h.box, h.box)
  // Points are stored as shares of a box: the way back takes them out of it.
  return { geometry: g, levels, names: h.bones.map((x) => x.name), rest, back: rest.map((m) => m.clone().invert().multiply(box)), joints: h.joints, nets: h.nets, digits: h.digits, arm: h.arm, leg: h.leg, first: h.first, held: h.held }
}

// ---- Cloth ---------------------------------------------------------------------

const SIDE = 512, LAYERS = 10
/** Depth of the relief of each cloth, and how much its light and dark change the shine. */
const RELIEF = [0.75, 0.5, 0.55, 0.8, 0.5, 1.5, 1.6, 0.7, 0, 0]
interface Sheet { colour: THREE.DataArrayTexture; relief: THREE.DataArrayTexture }
let sheet: Sheet | null = null
function cloths(): Sheet {
  if (sheet) return sheet
  const px = SIDE * SIDE, colour = new THREE.DataArrayTexture(new Uint8Array(px * 4 * LAYERS).fill(255), SIDE, SIDE, LAYERS), relief = new THREE.DataArrayTexture(new Uint8Array(px * 2 * LAYERS).fill(128), SIDE, SIDE, LAYERS); relief.format = THREE.RGFormat; colour.colorSpace = THREE.SRGBColorSpace
  for (const t of [colour, relief]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true }
  sheet = { colour, relief }; let done = () => {}; const wait = new Promise<void>((r) => { done = r }), image = new Image(); textureLoads.add(wait); image.crossOrigin = 'anonymous'
  const end = () => { textureLoads.delete(wait); done() }; image.onerror = end
  image.onload = () => {
    const cv = document.createElement('canvas'); cv.width = SIDE * 4; cv.height = SIDE * 2; const x = cv.getContext('2d', { willReadFrequently: true })!; x.drawImage(image, 0, 0); const C = colour.image.data as Uint8Array, R = relief.image.data as Uint8Array, lum = new Float32Array(px)
    for (let l = 0; l < 8; l++) {
      const d = x.getImageData((l % 4) * SIDE, (l >> 2) * SIDE, SIDE, SIDE).data; let mean = 0; for (let i = 0; i < px; i++) { const v = (lum[i] = Math.sqrt(0.3 * d[i * 4]! + 0.6 * d[i * 4 + 1]! + 0.1 * d[i * 4 + 2]!)); mean += v / px }
      const o = l * px, k = RELIEF[l]! * 6 / mean * 1.4; for (let i = 0; i < px; i++) { C[(o + i) * 4] = d[i * 4]!; C[(o + i) * 4 + 1] = d[i * 4 + 1]!; C[(o + i) * 4 + 2] = d[i * 4 + 2]!; C[(o + i) * 4 + 3] = Math.max(0, Math.min(255, 128 + (lum[i]! / mean - 1) * 220)) }
      for (let y = 0; y < SIDE; y++) for (let q = 0; q < SIDE; q++) { const i = y * SIDE + q, u = lum[y * SIDE + ((q + 1) & 511)]! - lum[y * SIDE + ((q + 511) & 511)]!, v = lum[((y + 1) & 511) * SIDE + q]! - lum[((y + 511) & 511) * SIDE + q]!; R[(o + i) * 2] = Math.max(0, Math.min(255, 128 - u * k * 21)); R[(o + i) * 2 + 1] = Math.max(0, Math.min(255, 128 - v * k * 21)) }
    }
    colour.needsUpdate = relief.needsUpdate = true; end()
  }
  image.src = PATH + 'hunter-cloth.webp'; return sheet
}

const VERT = /* glsl */ `
attribute vec2 aTile; attribute vec4 aLook, aTint; attribute vec3 aBentP, aBentN; attribute float aLimb; uniform float uBent[5];
varying vec2 vPic, vTile; flat varying float vLayer; varying vec3 vLook, vRest; varying vec4 vTint;
`
const BEND = 'float bent = uBent[int(aLimb + .5)];'
const HEAD = /* glsl */ `
precision mediump sampler2DArray;
varying vec2 vPic, vTile; flat varying float vLayer; varying vec3 vLook, vRest; varying vec4 vTint;
uniform sampler2D tPic, tCut; uniform sampler2DArray tCloth, tWeave; uniform vec4 uMud; uniform float uWet;
float hOpen = 1., hRough = 1., hMud = 0., hFuzz = 0., hWax = 0.; vec2 hWeave = vec2(0.), hCut = vec2(0.);
float hx(vec3 p){ p = fract(p * vec3(.1031, .11369, .13787)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
float hn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(hx(i), hx(i + vec3(1, 0, 0)), f.x), mix(hx(i + vec3(0, 1, 0)), hx(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hx(i + vec3(0, 0, 1)), hx(i + vec3(1, 0, 1)), f.x), mix(hx(i + vec3(0, 1, 1)), hx(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
`
const COLOUR = /* glsl */ `
{
  float L = vLayer; vec3 pic = texture2D(tPic, vPic).rgb, cut = texture2D(tCut, vPic).rgb; pic *= pic * 4.; vec4 c = texture(tCloth, vec3(vTile, L));
  bool plain = L > 8.5; hWeave = plain ? vec2(0.) : texture(tWeave, vec3(vTile, L)).rg * 2. - 1.; hCut = cut.rg * 2. - 1.;
  // The folds of the photographed cloth must not be seen again and again: a second, wider look at it breaks them up.
  float big = L < 4. ? texture(tCloth, vec3(vTile * .37 + .31, L)).a - .5 : 0.; big *= .6;
  vec3 col = (plain ? vec3(1.) : c.rgb) * pic * vTint.rgb * (1. + big * .55); hOpen = vTint.a * clamp(dot(pic, vec3(.34)) * 1.15 + .12, .2, 1.);
  // His hair between hat and scarf: brown, in strands, or it looks like a hole from behind.
  if (plain && vRest.y > 1.6) { float hair = smoothstep(.022, -.012, vRest.z), way = atan(vRest.x, -vRest.z - .012), s = hn(vec3(way * 46., vRest.y * 26., 1.)) * .6 + hn(vec3(way * 130., vRest.y * 40., 5.)) * .4; col = mix(col, max(col, vec3(.074, .046, .029) * (.45 + 1.1 * s)), hair); hOpen = mix(hOpen, max(hOpen, .62 + .38 * s), hair); }
  hRough = clamp(vLook.x + (cut.b - .5) + (plain ? 0. : (.5 - c.a) * .35), .1, 1.); hWax = L < .5 ? 1. : 0.; hFuzz = L > 3.5 && L < 7.5 ? 1. : L > .5 && L < 1.5 ? .35 : 0.;
  // Mud and wet leaves: splashes that get dense towards the ground.
  float m = vLook.z * uMud.a; if (m > .01) { float n = hn(vRest * 21.) * .55 + hn(vRest * 63.) * .3 + hn(vRest * 170.) * .15, n2 = hn(vRest * 7. + 3.); hMud = smoothstep(.0, .22, m * 1.15 + (n - .5) * .9 + (n2 - .5) * .5 - .42); vec3 mud = uMud.rgb * (.55 + .8 * hn(vRest * 110.)); col = mix(col, mud, hMud * .86); hRough = mix(hRough, .88 - .3 * smoothstep(.55, .8, n2), hMud); hWeave *= 1. - hMud * .7; }
  col *= 1. - uWet * .4 * (1. - vLook.y); hRough = mix(hRough, hRough * .55, uWet * .7); diffuseColor.rgb = col;
}
`
const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), N = normal, a = cross(q1, N), b = cross(N, q0), add = vec3(0.);
  for (int i = 0; i < 2; i++) { vec2 m = i == 0 ? vTile : vPic, s0 = dFdx(m), s1 = dFdy(m); vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y; float det = max(dot(T, T), dot(B, B)); vec2 k = i == 0 ? hWeave * .8 : hCut * 1.35; if (det > 0. && det < 1e14) add += (T * k.x + B * k.y) * inversesqrt(det); }
  if (hMud > 0.) { float e = hMud; vec3 g = dFdx(e) * a + dFdy(e) * b; add -= g * .0009 / max(abs(dot(q0, a)), 1e-9) * dot(q0, a) / max(abs(dot(q0, a)), 1e-9); }
  normal = normalize(N + add);
}
`
const AFTER = /* glsl */ `
#include <aomap_fragment>
{
  // Loose fibres catch the light at the rim; waxed cloth lets a little of it through its thin edges.
  float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.); reflectedLight.indirectDiffuse *= mix(1., hOpen, .9) * (1. + hFuzz * rim * 1.6); reflectedLight.directDiffuse *= mix(1., hOpen, .35) * (1. + hFuzz * rim * 1.2); // Threads shade each other: cloth throws far less of the low sun back than a smooth face of the same roughness.
  float cloth = 1. - step(.5, metalnessFactor); reflectedLight.indirectSpecular *= hOpen * hOpen * mix(1., .7, cloth); reflectedLight.directSpecular *= mix(.35, 1., hOpen) * mix(1., vLayer > 1.5 && vLayer < 3.5 ? .7 : .4, cloth); reflectedLight.directDiffuse *= vLayer > 8.5 ? .8 : .44;
  // Under the brim: light that comes back up from scarf and ground, so that the eyes can be read.
  if (vLayer > 8.5 && vRest.y > 1.6) reflectedLight.indirectDiffuse *= 1.9;
}
`
export interface HunterLook { mesh: THREE.SkinnedMesh; uniforms: { uBent: { value: number[] }; uMud: { value: THREE.Vector4 }; uWet: { value: number } }; /** Bone matrices as the shader reads them. */ bones: Float32Array; /** Call when they changed. */ moved(): void; level(n: number): void; trail(): THREE.Mesh; dispose(): void }
/** One hunter to draw. Shape and cloth are shared, the bones are his own. */
export function hunterLook(f: HunterFile): HunterLook {
  const s = cloths(), pic = (n: string) => { const t = loadTexture(`${PATH}${n}.webp`, { repeat: false }); t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = 8; return t }, uniforms = { uBent: { value: [0, 0, 0, 0, 0] }, uMud: { value: new THREE.Vector4(0.058, 0.041, 0.026, 1) }, uWet: { value: 0 } }
  const shared = { tPic: { value: pic('hunter-colour') }, tCut: { value: pic('hunter-relief') }, tCloth: { value: s.colour }, tWeave: { value: s.relief } }
  const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(f.geometry.attributes)) g.setAttribute(n, a); g.setIndex(f.geometry.index); g.boundingSphere = f.geometry.boundingSphere!.clone(); const bend = (v: string, normal: boolean) => { let r = v.replace('#include <common>', `#include <common>\n${VERT}`); if (normal) r = r.replace('#include <beginnormal_vertex>', `${BEND} vec3 objectNormal = normalize(normal + aBentN * 2. * bent);`); return r.replace('#include <begin_vertex>', `${normal ? '' : BEND} vec3 transformed = position + aBentP * (.5 / 2.4) * bent;`) }
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1, metalness: 1 }); m.userData.kind = 'fabric'; m.name = 'hunter'
  m.onBeforeCompile = (p) => {
    Object.assign(p.uniforms, uniforms, shared); p.vertexShader = bend(p.vertexShader, true).replace('#include <project_vertex>', '#include <project_vertex>\nvPic = uv; vTile = aTile / 1024.; vLayer = aLook.x; vLook = aLook.yzw / 255.; vTint = vec4(aTint.rgb * aTint.rgb * 4., aTint.a); vRest = position * 2.4;')
    p.fragmentShader = p.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}`).replace('#include <color_fragment>', `#include <color_fragment>\n${COLOUR}`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = hRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vLook.y * (1. - hMud);').replace('#include <normal_fragment_maps>', NORMAL).replace('#include <aomap_fragment>', AFTER)
  }
  m.customProgramCacheKey = () => 'wild-hunter'
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); depth.onBeforeCompile = (p) => { Object.assign(p.uniforms, uniforms); p.vertexShader = bend(p.vertexShader, false) }; depth.customProgramCacheKey = () => 'wild-hunter-depth'
  const n = f.names.length, skeleton = new THREE.Skeleton(f.names.map(() => new THREE.Bone())); skeleton.boneMatrices = new Float32Array(n * 16); skeleton.update = () => {}; skeleton.computeBoneTexture(); const bones = skeleton.boneTexture!.image.data as Float32Array; skeleton.boneMatrices = bones
  const mesh = new THREE.SkinnedMesh(g, m); mesh.bindMode = THREE.DetachedBindMode; mesh.bind(skeleton, new THREE.Matrix4()); mesh.customDepthMaterial = depth; mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'hunter'; mesh.boundingSphere = g.boundingSphere!; const level = (l: number) => { const r = f.levels[Math.min(2, l)]!; g.setDrawRange(r.start, r.count) }; level(0)
  const old = new THREE.DataTexture(new Float32Array(bones.length), skeleton.boneTexture!.image.width as number, skeleton.boneTexture!.image.height as number, THREE.RGBAFormat, THREE.FloatType); let trail: THREE.Mesh | null = null
  return { mesh, uniforms, bones, moved() { skeleton.boneTexture!.needsUpdate = true }, level,
    trail() {
      if (trail) return trail
      // How far every dot of him went since the last picture. The middle level is enough for that.
      const l = f.levels[1]!, tg = new THREE.BufferGeometry(); for (const k of ['position', 'skinIndex', 'skinWeight']) tg.setAttribute(k, g.attributes[k]!); tg.setIndex(g.index); tg.setDrawRange(l.start, l.count); tg.boundingSphere = g.boundingSphere
      const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, uniforms: { ...views, uWasM: { value: new THREE.Matrix4() }, tNowB: { value: skeleton.boneTexture }, tOldB: { value: old } }, fragmentShader: TRAIL_FRAG, vertexShader: /* glsl */ `attribute vec4 skinIndex, skinWeight; uniform mat4 uNow, uWas, uWasM; uniform highp sampler2D tNowB, tOldB; varying vec4 vNow, vWas;
mat4 one(sampler2D t, float i){ int s = textureSize(t, 0).x, j = int(i) * 4; ivec2 p = ivec2(j % s, j / s); return mat4(texelFetch(t, p, 0), texelFetch(t, p + ivec2(1, 0), 0), texelFetch(t, p + ivec2(2, 0), 0), texelFetch(t, p + ivec2(3, 0), 0)); }
vec4 at(sampler2D t){ return (one(t, skinIndex.x) * skinWeight.x + one(t, skinIndex.y) * skinWeight.y + one(t, skinIndex.z) * skinWeight.z + one(t, skinIndex.w) * skinWeight.w) * vec4(position, 1.); }
void main(){ vNow = uNow * modelMatrix * vec4(at(tNowB).xyz, 1.); vWas = uWas * uWasM * vec4(at(tOldB).xyz, 1.); gl_Position = vNow; }` })
      const was = mat.uniforms.uWasM!.value as THREE.Matrix4; let first = true; const keep = () => { was.copy(t.matrixWorld); (old.image.data as Float32Array).set(bones); old.needsUpdate = true }, t = new THREE.Mesh(tg, mat); t.frustumCulled = false; t.layers.set(TRAIL); t.onBeforeRender = () => { if (first) { first = false; keep() } }; t.onAfterRender = keep; trail = t; mesh.add(t); return t
    },
    dispose() { mesh.removeFromParent(); m.dispose(); depth.dispose(); skeleton.dispose(); old.dispose(); (trail?.material as THREE.Material | undefined)?.dispose() } }
}
