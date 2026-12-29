import * as THREE from 'three'
import { cutaway, whenOpen } from '../engine/cutaway'
import { loadTexture } from '../engine/materials'
import { clamp, fbm, noise, noise3, Rng, TAU, toColor, type ColorLike, type Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import { disposeTree, type Prop, type Shape, type World } from '../engine/world'
import { evening } from './sky'
import { surface, type RealSurface, type SurfaceOptions } from './surface'

// The builder's yard under every part of a town. A Mason collects triangles of
// many materials, the Yard merges what all masons made into a few meshes per
// area. Colour, dirt and shade sit in the vertices, so twenty buildings with
// different paint still share one material.

/** A material name of surface(), or one of the town's own picture sheets. */
export type Skin = RealSurface | 'windows' | 'doors' | 'windows-kept' | 'doors-kept' | 'block' | 'tower' | 'stain' | 'debris' | 'wire' | 'wood' | 'patch' | 'paint' | 'things' | 'wallpaper' | 'lino' | 'wall' | 'cable'

// ---- Materials --------------------------------------------------------------

const DIR = '/game-assets/real/town/'
const skins = new Map<string, THREE.Material>()

/** Bumps from brightness, for pictures that come without a normal map. */
const RELIEF = /* glsl */ `#include <normal_fragment_maps>
{
  float px = 1.5 / 1024., a = dot(texture2D(map, vMapUv).rgb, vec3(.33)), r = dot(texture2D(map, vMapUv + vec2(px, 0.)).rgb, vec3(.33)), u = dot(texture2D(map, vMapUv + vec2(0., px)).rgb, vec3(.33));
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
  float det = dx.x * dy.y - dx.y * dy.x;
  if (abs(det) > 1e-12) { vec3 t = normalize((sx * dy.y - sy * dx.y) / det), b = normalize((sy * dx.x - sx * dy.x) / det); normal = normalize(normal - (t * (r - a) + b * (u - a)) * uRelief); }
}`
/** Where the panes of a picture are, and the light of a home or a shop behind them. */
const HOME_LIGHT = /* glsl */ `#include <emissivemap_fragment>
if (vHome > .5) {
  vec2 g = vec2(vMapUv.x * 4., (1. - vMapUv.y) * 2.), c = floor(g), q = g - c; vec4 R; float rail = 0.; bool shop = uHome > 1.5;
  if (shop) R = c.x < 1.5 ? vec4(.113, .05, .902, .925) : c.x < 2.5 ? vec4(.0625, .027, .95, .69) : vec4(.047, .027, .953, .69);
  else if (c.y < .5) { R = c.x < .5 ? vec4(.115, .09, .885, .9) : c.x < 2.5 ? vec4(.13, .1, .865, .885) : vec4(.085, .07, .91, .92); vec2 b = c.x < .5 ? vec2(.41, .48) : c.x < 2.5 ? vec2(.43, .495) : vec2(.455, .53); float k = c.x < 2.5 ? q.y : q.x; rail = step(b.x, k) * step(k, b.y); }
  else { R = c.x < 2.5 ? vec4(.12, .073, .88, .9) : vec4(.125, .088, .867, .9); rail = c.x < 2.5 ? step(.44, q.y) * step(q.y, .48) : 0.; }
  vec2 a = smoothstep(vec2(0.), vec2(.012), q - R.xy) * smoothstep(vec2(0.), vec2(.012), R.zw - q), d = (q - vec2(.5, .3)) * vec2(1.1, .9);
  vec3 warm = vHome < 1.5 ? vec3(1., .6, .28) : vHome < 2.5 ? vec3(1., .74, .46) * .7 : vec3(.86, .82, .7) * .8;
  totalEmissiveRadiance += (sampledDiffuseColor.rgb + (shop ? .004 : .05)) * warm * a.x * a.y * (1. - rail) * (.3 + exp(-3.5 * dot(d, d))) * uEvening * (shop ? 1.1 : .62);
}`
type Look = THREE.MeshStandardMaterialParameters
/** glass: dark spots of the picture shine. home: 1 windows and 2 doors that can have light behind them. lamp: whatever lies two pictures to the right stands under a lamp in the evening. */
function picture(look: Look, o: { glass?: boolean; home?: number; lamp?: boolean; relief: number }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.95, ...look })
  m.onBeforeCompile = (s) => {
    s.uniforms.uRelief = { value: o.relief }
    let f = `uniform float uRelief;\n${s.fragmentShader}`.replace('#include <normal_fragment_maps>', RELIEF)
    if (o.glass) f = f.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.14, .9, smoothstep(.02, .16, dot(texture2D(map, vMapUv).rgb, vec3(.33))));')
    if (o.glass) {
      s.uniforms.uHome = { value: o.home ?? 0 }; s.uniforms.uEvening = evening
      s.vertexShader = `varying float vHome; uniform float uHome;\n${s.vertexShader}`.replace('#include <uv_vertex>', '#include <uv_vertex>\nvHome = uHome > 0. ? floor(vMapUv.x * .5) : 0.; vMapUv.x -= vHome * 2.;')
      f = `varying float vHome; uniform float uHome, uEvening;\n${f}`.replace('#include <emissivemap_fragment>', HOME_LIGHT)
    }
    if (o.lamp) {
      s.uniforms.uEvening = evening; s.vertexShader = `varying float vLamp;\n${s.vertexShader}`.replace('#include <uv_vertex>', '#include <uv_vertex>\nvLamp = step(1.5, vMapUv.x); vMapUv.x -= vLamp * 2.;')
      f = `varying float vLamp; uniform float uEvening;\n${f}`.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1., .74, .46) * vLamp * uEvening * .8;')
    }
    s.fragmentShader = f
  }
  m.customProgramCacheKey = () => `town${o.glass ? 'g' : ''}${o.lamp ? 'l' : ''}`
  return m
}

/** Colours a material has when nobody asks for one. */
const NATURAL: Partial<Record<Skin, string>> = { patch: '#45423e', cable: '#1d1c1a', wood: '#7a6d5e', concrete: '#8d877c', brick: '#86604f', planks: '#7a6d5e', 'metal-rusted': '#6a4534', galvanised: '#96979a', rubber: '#2a2825', plaster: '#a99d89', 'plaster-damaged': '#a4977f', asphalt: '#55524e', 'asphalt-cracked': '#55524e', paving: '#7b776d', dirt: '#756551', gravel: '#77726a', corrugated: '#7c7f7b', canvas: '#6d6751', 'metal-bare': '#8c8b88', tile: '#a3a59e', 'roof-tile': '#7f5b4c', rubble: '#7d7570', plastic: '#4c5552', 'metal-painted': '#6b6e66', 'wood-painted': '#8c867a', 'concrete-painted': '#8a8c84', fabric: '#5b5a50', mud: '#4b3d31', 'brick-red': '#745c51', 'stone-wall': '#807969', 'plaster-stone': '#a29c8f', 'concrete-panel': '#948e83', 'concrete-rebar': '#8d877c', cobble: '#7b7266', sand: '#a19078', snow: '#cfd4d9', 'dirt-stony': '#6a6155', 'wood-floor': '#5f4e3b', 'metal-peeled': '#5b6054', 'steel-rusted': '#85807b', 'galvanised-rusted': '#99918d', 'corrugated-rusted': '#5f564d', 'tread-plate': '#72716d' }
// The material is tinted middle grey and the corners carry twice the colour, so light spots of the photo are not cut off.
const MID = new THREE.Color(0.5, 0.5, 0.5)
const PLAIN: ReadonlySet<string> = new Set(['windows', 'doors', 'windows-kept', 'doors-kept', 'block', 'tower', 'stain', 'debris', 'paint', 'wire', 'glass', 'glass-dirty', 'things', 'wallpaper', 'lino', 'cable'])
const ASK: Partial<Record<Skin, SurfaceOptions>> = { plaster: { dirt: 0.55 }, 'plaster-damaged': { dirt: 0.6 }, concrete: { dirt: 0.55, dust: 0.25 }, 'metal-painted': { dirt: 0.55, wear: 0.6 }, planks: { dust: 0.2, dirt: 0.5 }, brick: { dirt: 0.5, dust: 0.15 }, canvas: { dirt: 0.55, dust: 0.3, space: 'world', scale: 0.55 }, rubber: { space: 'world', dust: 0.35 }, plastic: { space: 'world', dust: 0.25 }, 'glass-dirty': { doubleSided: true } }

const LAID: Look = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }

/** Dust with small stones in it: the film ends softly, the stones reach a little further. */
const GRIT = /* glsl */ `{
  vec3 t = texture2D(map, vMapUv).rgb; float h = dot(t, vec3(.33)), k = vColor.a, stone = smoothstep(.09, .26, h);
  diffuseColor.rgb = vColor.rgb * mix(vec3(.52), t * 3.2, .62); diffuseColor.a = clamp(smoothstep(.04, .95, k) * .62 + stone * smoothstep(.12, .7, k) * .42, 0., .92);
}`
/** Road paint: gone in the cracks and worn off the stones, the more so where the vertex alpha is low. */
const WORN = /* glsl */ `{
  float h = dot(texture2D(map, vMapUv).rgb, vec3(.33)) / .125, big = dot(texture2D(map, vMapUv * .13 + .3).rgb, vec3(.33)) / .125, k = vColor.a;
  diffuseColor.rgb = vColor.rgb * mix(.82, 1.06, clamp(h * .5, 0., 1.)); diffuseColor.a = smoothstep(1.3 - k * 1.25, 1.75 - k * 1.1, h * .62 + big * .5) * .9;
}`
function laid(map: THREE.Texture, colour: string, relief: number, key: string) {
  const m = picture({ map, ...LAID }, { relief }), dress = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => { dress.call(m, s, r); s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', colour) }
  m.customProgramCacheKey = () => key
  return m
}

/** The shared material behind a skin. Never change it. */
export function skin(name: Skin): THREE.Material {
  let m = skins.get(name)
  if (m) return m
  const image = (file: string, repeat = false, color = true) => loadTexture(`${file.endsWith('-kept') ? '/game-assets/real/join/' : DIR}${file}.webp`, { repeat, color })
  switch (name) {
    case 'windows': case 'doors': case 'windows-kept': case 'doors-kept': m = picture({ map: image(name) }, { glass: true, relief: 1.4, home: name === 'windows-kept' ? 1 : name === 'doors-kept' ? 2 : 0 }); break
    case 'block': m = picture({ map: image(name, true) }, { glass: true, relief: 1.2 }); break
    case 'tower': m = picture({ map: image(name, true), envMapIntensity: 1.6 }, { glass: true, relief: 0.7 }); break
    case 'things': m = picture({ map: image(name), roughness: 0.62 }, { lamp: true, relief: 0.8 }); break
    case 'wallpaper': m = picture({ map: image(name, true), roughness: 0.9 }, { relief: 0.25 }); break
    case 'lino': m = picture({ map: image(name, true), roughness: 0.55 }, { relief: 0.25 }); break
    case 'wall': { const w = surface('plaster', { tint: MID, vertexColors: true, dirt: 0.1, wear: 0, dust: 0, own: true, scale: 1.3 }); (w.real.uAge2!.value as THREE.Vector4).setY(0.2).setZ(0.2); (w.real.uKeep!.value as THREE.Vector4).setY(0.5); m = w; break }
    case 'patch': m = surface('asphalt', { tint: MID, vertexColors: true, own: true }); m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; break
    case 'wood': m = picture({ map: image(name, true), roughness: 0.88 }, { relief: 1.1 }); break
    case 'debris': m = laid(image('../surface-scan/dirt-stony-c', true), GRIT, 0.9, 'towngrit'); break
    case 'paint': m = laid(image('../surface/asphalt-cracked-c', true), WORN, 0.35, 'townpaint'); m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -12; break
    case 'stain': m = new THREE.MeshStandardMaterial({ alphaMap: image('stains', true, false), vertexColors: true, roughness: 0.97, ...LAID }); break
    case 'cable': m = hairline(); break
    case 'wire': m = new THREE.MeshStandardMaterial({ map: meshTexture(), vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, roughness: 0.55, metalness: 0.6 }); break
    default: m = PLAIN.has(name) ? surface(name, ASK[name]) : surface(name, { tint: MID, vertexColors: true, ...ASK[name] })
  }
  skins.set(name, m)
  const made = m
  whenOpen(() => cutaway(made))
  return m
}

/** Cables. Thinner than a pixel they would break into dots, so they stay as wide as one and fade instead. uv.x is their radius. */
const tall = { value: 1000 }
function hairline() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, transparent: true, depthWrite: false })
  m.onBeforeCompile = (s) => {
    s.uniforms.uTall = tall; s.vertexShader = `varying float vThin; uniform float uTall;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float w = max(uv.x, -(modelViewMatrix * vec4(position, 1.)).z * 1.7 / (projectionMatrix[1][1] * uTall)); transformed += objectNormal * (w - uv.x); vThin = uv.x / w; }')
    s.fragmentShader = `varying float vThin;\n${s.fragmentShader}`.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a = max(.15, vThin);')
  }
  m.customProgramCacheKey = () => 'towncable'
  return m
}
/** Diamond wire mesh. Drawn once in code because it is only thin lines. */
function meshTexture() {
  const n = 128, c = document.createElement('canvas'), g = c.getContext('2d')!
  c.width = c.height = n
  g.strokeStyle = '#fff'; g.lineWidth = 9
  for (const [a, b, d, e] of [[0, 0, n, n], [n, 0, 0, n]] as const) { g.beginPath(); g.moveTo(a - (d - a) * 0.1, b - (e - b) * 0.1); g.lineTo(d + (d - a) * 0.1, e + (e - b) * 0.1); g.stroke() }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** Drawn over other things, or see-through, or too thin to matter: no shadow. */
const FLAT: ReadonlySet<string> = new Set(['patch', 'paint', 'stain', 'debris', 'glass', 'glass-dirty'])
/** Materials whose worn edges the surface shader draws. It wants the distance to them. */
const EDGED: ReadonlySet<string> = new Set(['concrete', 'concrete-painted', 'plaster', 'brick', 'wood-painted', 'metal-painted'])
const HAS_UV: ReadonlySet<string> = new Set(['wood', 'windows', 'doors', 'windows-kept', 'doors-kept', 'block', 'tower', 'stain', 'debris', 'paint', 'wire', 'things', 'wallpaper', 'lino', 'cable'])

// ---- Mason ------------------------------------------------------------------

class Buf {
  pos = new Float32Array(1536); nor = new Int16Array(2048); col = new Uint8Array(2048); uv: Float32Array | null; edge: Float32Array | null; idx = new Uint32Array(1536)
  n = 0; k = 0
  /** Every piece in the list: first index, how many, how big it is in metres, first corner, how many. */
  readonly pieces: number[] = []
  constructor(uv: boolean, edge: boolean) { this.uv = uv ? new Float32Array(1024) : null; this.edge = edge ? new Float32Array(2048).fill(2500) : null }
  room(v: number, i: number) {
    const cap = this.pos.length / 3
    if (this.n + v > cap) {
      const c = Math.max(cap * 2, this.n + v), grow = <T extends Float32Array | Int16Array | Uint8Array>(a: T, size: number) => { const b = new (a.constructor as new (n: number) => T)(size); b.set(a as never); return b }
      this.pos = grow(this.pos, c * 3); this.nor = grow(this.nor, c * 4); this.col = grow(this.col, c * 4); if (this.uv) this.uv = grow(this.uv, c * 2); if (this.edge) { const from = this.edge.length; this.edge = grow(this.edge, c * 4); this.edge.fill(2500, from) }
    }
    if (this.k + i > this.idx.length) { const b = new Uint32Array(Math.max(this.idx.length * 2, this.k + i)); b.set(this.idx); this.idx = b }
  }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.n
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3))
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 4), 4, true))
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, n * 4), 4, true))
    if (this.uv) g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2))
    if (this.edge) g.setAttribute('aEdge', new THREE.BufferAttribute(this.edge.slice(0, n * 4), 4))
    // Big pieces come first, so that from far away only the front of the list has to be drawn.
    const p = this.pieces, order = Array.from({ length: p.length / 5 }, (_, i) => i * 5).sort((a, b) => p[b + 2]! - p[a + 2]!), idx = new (n > 65535 ? Uint32Array : Uint16Array)(this.k), size = new Float32Array(order.length), end = new Uint32Array(order.length); let k = 0
    order.forEach((i, q) => { idx.set(this.idx.subarray(p[i]!, p[i]! + p[i + 1]!), k); k += p[i + 1]!; size[q] = p[i + 2]!; end[q] = k })
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.userData.size = size; g.userData.end = end
    g.computeBoundingSphere(); g.computeBoundingBox()
    return g
  }
}

/** A collider that may say which colour of light it reflects. */
export interface Solid extends Shape { tint?: ColorLike }
export interface Stroke {
  at?: Vec3
  rot?: Vec3
  scale?: Vec3 | number
  tint?: ColorLike
  /** 1 is clean light, 0 is black. Multiplies the colour. */
  tone?: number
}
export type P2 = readonly [number, number]
/** Dirt or shade for a point of the current shape: a factor, or factors for red, green and blue. */
export type Paint = (x: number, y: number, z: number, ny: number) => number | readonly [number, number, number]

const LOW = new THREE.Vector3(), HIGH = new THREE.Vector3(), V = new THREE.Vector3(), W = new THREE.Vector3(), N = new THREE.Vector3(), M4 = new THREE.Matrix4(), NM = new THREE.Matrix3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), C = new THREE.Color()
export const matrix = (at?: Vec3, rot?: Vec3, scale?: Vec3 | number, out = new THREE.Matrix4()) => {
  Q.setFromEuler(E.set(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0, 'YXZ'))
  if (typeof scale === 'object') S.set(scale[0], scale[1], scale[2]); else S.setScalar(scale ?? 1)
  return out.compose(V.set(at?.[0] ?? 0, at?.[1] ?? 0, at?.[2] ?? 0), Q, S)
}
const UNIT_BOX = (() => {
  // 24 corners that keep the normals of their face, with narrow strips between them: edges catch light like worn real ones.
  const v: number[][] = [], idx: number[] = [], find = new Map<string, number>()
  for (let ax = 0; ax < 3; ax++) for (const s of [1, -1]) for (const a of [1, -1]) for (const b of [1, -1]) { const p = [0, 0, 0]; p[ax] = s; p[(ax + 1) % 3] = a; p[(ax + 2) % 3] = b; find.set(`${ax}:${p}`, v.length); v.push([...p, ax, s]) }
  const get = (ax: number, x: number, y: number, z: number) => find.get(`${ax}:${[x, y, z]}`)!
  const tri = (a: number, b: number, c: number) => {
    const p = (i: number) => { const q = v[i]!, ax = q[3]!; return new THREE.Vector3(q[0]! * (ax === 0 ? 1.1 : 1), q[1]! * (ax === 1 ? 1.1 : 1), q[2]! * (ax === 2 ? 1.1 : 1)) }
    const A = p(a), n = p(b).sub(A).cross(p(c).sub(A))
    if (n.dot(A.add(p(b)).add(p(c))) > 0) idx.push(a, b, c); else idx.push(a, c, b)
  }
  for (let ax = 0; ax < 3; ax++) for (const s of [1, -1]) { const q = (a: number, b: number) => { const p = [0, 0, 0]; p[ax] = s; p[(ax + 1) % 3] = a; p[(ax + 2) % 3] = b; return get(ax, p[0]!, p[1]!, p[2]!) }; tri(q(1, 1), q(-1, 1), q(-1, -1)); tri(q(1, 1), q(-1, -1), q(1, -1)) }
  const flat = idx.length
  for (let ax = 0; ax < 3; ax++) { const b = (ax + 1) % 3, c = (ax + 2) % 3; for (const sb of [1, -1]) for (const sc of [1, -1]) { const q = (e: number, f: number) => { const p = [0, 0, 0]; p[ax] = e; p[b] = sb; p[c] = sc; return get(f, p[0]!, p[1]!, p[2]!) }; tri(q(1, b), q(-1, b), q(-1, c)); tri(q(1, b), q(-1, c), q(1, c)) } }
  for (const x of [1, -1]) for (const y of [1, -1]) for (const z of [1, -1]) tri(get(0, x, y, z), get(1, x, y, z), get(2, x, y, z))
  return { v, idx, flat }
})()

export class Mason {
  readonly bufs = new Map<string, Buf>()
  readonly shadow = new Buf(false, false)
  /** Shadows of small things, which end sooner than those of houses. */
  readonly low = new Buf(false, false)
  /** Which corners of the two shadow lists belong together: [first, count, 1 for low]. */
  readonly casts: [number, number, number][] = []
  readonly shapes: Solid[] = []
  /** Blocks that only the bounce light sees. Colliders are seen without this. */
  readonly bulk: Solid[] = []
  /** 'base' is always drawn, 'detail' only near the camera, 'far' only where detail is not. */
  level: 'base' | 'detail' | 'far' = 'base'
  /** Whether new shapes throw a shadow. */
  cast = true
  /** Windows and doors of a town where people live, instead of broken ones. */
  kept = false
  /** 0 for a dark window, 1 to 3 for the kinds of light behind it. The place decides, so nothing else changes. */
  home(x: number, y: number, share: number) { const h = Math.abs(Math.sin(x * 91.7 + y * 37.3 + this.seed * 7.7) * 4375.5) % 1; return this.kept && h < share ? 1 + Math.floor((h / share) * 2.999) : 0 }
  paint: Paint | null = null
  /** Used when a shape brings no colour. Without it every material has its natural one. */
  tint: ColorLike | null = null
  tone = 1
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()]
  readonly rng: Rng
  constructor(private readonly seed = 1) { this.rng = new Rng(seed * 7919 + 17) }

  get matrix() { return this.stack[this.stack.length - 1]! }
  /** Runs fn with everything moved and turned. */
  group(o: { at?: Vec3; rot?: Vec3; scale?: Vec3 | number }, fn: (m: this) => void) { this.stack.push(new THREE.Matrix4().multiplyMatrices(this.matrix, matrix(o.at, o.rot, o.scale))); fn(this); this.stack.pop(); return this }
  /** Runs fn for small parts: no shadow, hidden far away. */
  fine(fn: (m: this) => void, cast = false) { const l = this.level, c = this.cast; this.level = 'detail'; this.cast = cast && c; fn(this); this.level = l; this.cast = c; return this }
  /** Whether the shadows of new shapes end soon. */
  minor = false
  /** Runs fn for things whose shadow nobody misses from far away. */
  small(fn: (m: this) => void, minor = true) { const own = this.minor; this.minor = minor; fn(this); this.minor = own; return this }
  /** Runs fn for the plain version of something that fine() drew in full. */
  far(fn: (m: this) => void) { const l = this.level, c = this.cast; this.level = 'far'; this.cast = false; fn(this); this.level = l; this.cast = c; return this }
  /** A collider in the current frame. Turns around Y only. */
  hit(s: Solid) {
    const e = this.matrix.elements, [x, y, z] = s.at ?? [0, 0, 0], k = Math.hypot(e[0]!, e[1]!, e[2]!), turn = Math.atan2(e[8]!, e[10]!)
    V.set(x, y, z).applyMatrix4(this.matrix)
    this.shapes.push({ ...s, at: [V.x, V.y, V.z], turn: turn + (s.turn ?? 0), size: s.size ? [s.size[0] * k, s.size[1] * k, s.size[2] * k] : undefined, radius: s.radius ? s.radius * k : undefined, height: s.height ? s.height * k : undefined })
    return this
  }

  private buf(name: Skin) { if (this.kept && (name === 'windows' || name === 'doors')) name = `${name}-kept`; const key = `${this.level}|${name}`; let b = this.bufs.get(key); if (!b) this.bufs.set(key, (b = new Buf(HAS_UV.has(name), EDGED.has(name)))); return b }

  /** Adds a finished list of corners. Everything else ends here. */
  mesh(name: Skin, pos: ArrayLike<number>, nor: ArrayLike<number>, idx: ArrayLike<number>, o: Stroke & { uv?: ArrayLike<number>; tones?: ArrayLike<number>; alpha?: ArrayLike<number>; /** Distances to up to four edges per corner, plus 2000 for outer and 6000 for inner ones. */ edge?: ArrayLike<number>; /** How many of idx throw a shadow. Default all. */ solid?: number; /** Coarser triangles over the same corners for the shadow. */ shade?: ArrayLike<number> } = {}) {
    const b = this.buf(name), count = pos.length / 3
    b.room(count, idx.length)
    const local = o.at || o.rot || o.scale ? M4.multiplyMatrices(this.matrix, matrix(o.at, o.rot, o.scale)) : M4.copy(this.matrix)
    NM.getNormalMatrix(local)
    const flip = local.determinant() < 0, base = b.n, tone = (o.tone ?? 1) * this.tone * (PLAIN.has(name) ? 1 : 2), paint = this.paint
    toColor(o.tint ?? this.tint ?? NATURAL[name] ?? '#ffffff', C); LOW.setScalar(Infinity); HIGH.setScalar(-Infinity)
    for (let i = 0; i < count; i++) {
      V.set(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!).applyMatrix4(local)
      N.set(nor[i * 3]!, nor[i * 3 + 1]!, nor[i * 3 + 2]!).applyMatrix3(NM).normalize()
      const j = base + i, j3 = j * 3, j4 = j * 4
      LOW.min(V); HIGH.max(V)
      b.pos[j3] = V.x; b.pos[j3 + 1] = V.y; b.pos[j3 + 2] = V.z
      b.nor[j4] = N.x * 32767; b.nor[j4 + 1] = N.y * 32767; b.nor[j4 + 2] = N.z * 32767
      const t = tone * (o.tones ? o.tones[i]! : 1), p = paint ? paint(V.x, V.y, V.z, N.y) : 1
      const [pr, pg, pb] = typeof p === 'number' ? [p, p, p] : p
      b.col[j4] = clamp(C.r * t * pr) * 255; b.col[j4 + 1] = clamp(C.g * t * pg) * 255; b.col[j4 + 2] = clamp(C.b * t * pb) * 255; b.col[j4 + 3] = o.alpha ? clamp(o.alpha[i]!) * 255 : 255
      if (b.edge && o.edge) for (let k = 0; k < 4; k++) b.edge[j4 + k] = o.edge[i * 4 + k]!
      if (b.uv) { b.uv[j * 2] = o.uv ? o.uv[i * 2]! : 0; b.uv[j * 2 + 1] = o.uv ? o.uv[i * 2 + 1]! : 0 }
    }
    const put = (to: Buf, from: number, end: number, list = idx) => { for (let i = 0; i < end; i += 3) { to.idx[to.k++] = from + list[i]!; to.idx[to.k++] = from + list[i + (flip ? 2 : 1)]!; to.idx[to.k++] = from + list[i + (flip ? 1 : 2)]! } }
    const solid = o.shade?.length ?? o.solid ?? idx.length
    if (this.cast && solid && !FLAT.has(name)) { const s = this.minor || this.level === 'detail' ? this.low : this.shadow; s.room(count, solid); s.pos.set(b.pos.subarray(base * 3, (base + count) * 3), s.n * 3); put(s, s.n, solid, o.shade); s.n += count }
    // A long thin rod counts as small, so the two longest sides decide together.
    const [x, y, z] = HIGH.sub(LOW).toArray()
    b.pieces.push(b.k, idx.length, Math.sqrt(Math.max(x * y, y * z, x * z)), base, count)
    put(b, base, idx.length)
    b.n += count
    return this
  }

  /** A box that is only a shadow, for things with too many small parts to throw their own. */
  hull(size: Vec3, at: Vec3) {
    if (!this.cast) return this
    const s = this.minor ? this.low : this.shadow, n = s.n; s.room(8, 36)
    for (let i = 0; i < 8; i++) { V.set(at[0] + (i & 1 ? 0.5 : -0.5) * size[0], at[1] + (i & 2 ? size[1] : 0), at[2] + (i & 4 ? 0.5 : -0.5) * size[2]).applyMatrix4(this.matrix); s.pos[s.n * 3] = V.x; s.pos[s.n * 3 + 1] = V.y; s.pos[s.n * 3 + 2] = V.z; s.n++ }
    for (const q of FACES) s.idx[s.k++] = n + q
    return this
  }

  /** Flat four-cornered face, corners counter-clockwise seen from the front. uv is [u0, v0, u1, v1]. */
  quad(name: Skin, a: Vec3, b: Vec3, c: Vec3, d: Vec3, o: Stroke & { uv?: readonly [number, number, number, number]; tones?: readonly number[]; alpha?: readonly number[]; edge?: readonly number[] } = {}) {
    V.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); W.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]); V.cross(W).normalize()
    const { x, y, z } = V, u = o.uv
    return this.mesh(name, [...a, ...b, ...c, ...d], [x, y, z, x, y, z, x, y, z, x, y, z], [0, 1, 2, 0, 2, 3], { ...o, uv: u ? [u[0], u[1], u[2], u[1], u[2], u[3], u[0], u[3]] : undefined })
  }

  /** Block with worn edges, centred on `at`. bevel 0 gives twelve triangles for hidden or far parts. */
  box(name: Skin, size: Vec3, o: Stroke & { bevel?: number } = {}) {
    // Boards show one piece of wood with its grain along the longest side.
    if (name === 'planks') name = 'wood'
    const [w, h, d] = size, wood = name === 'wood', long = d > w && d > h ? 2 : w >= h ? 0 : 1, row = Math.floor(this.rng.next() * 8), slide = this.rng.next(), edge: number[] = [], uv: number[] = [], r = Math.min(o.bevel ?? Math.min(0.012, Math.min(w, h, d) * 0.2), Math.min(w, h, d) * 0.45), small = Math.min(w, h, d), mid = w + h + d - small - Math.max(w, h, d), round = r > 0 && small > (this.level === 'base' ? 0.09 : 0.024), { v, idx, flat } = UNIT_BOX, pos: number[] = [], nor: number[] = []
    for (const [x, y, z, ax, s] of v as [number, number, number, number, number][]) {
      pos.push(x * (w / 2 - (ax === 0 ? 0 : r)), y * (h / 2 - (ax === 1 ? 0 : r)), z * (d / 2 - (ax === 2 ? 0 : r)))
      nor.push(ax === 0 ? s : 0, ax === 1 ? s : 0, ax === 2 ? s : 0)
      if (wood) { const q = [x, y, z], u = ax === long ? (ax + 1) % 3 : long, k = 3 - ax - u; uv.push(slide + (q[u]! * size[u]!) / 4.4 + ax * 0.21, size[k]! < 0.2 ? (row + 0.5 + q[k]! * 0.47 * Math.min(1, size[k]! / 0.17)) / 8 : row / 8 + (q[k]! * size[k]!) / 2.72); continue }
      const a = size[(ax + 1) % 3]!, c = size[(ax + 2) % 3]!, p = [x, y, z][(ax + 1) % 3]!, q = [x, y, z][(ax + 2) % 3]!
      edge.push(2000 + (p > 0 ? 0 : a), 2000 + (p > 0 ? a : 0), 2000 + (q > 0 ? 0 : c), 2000 + (q > 0 ? c : 0))
    }
    // The strips along the edges only pay off on thick pieces. Slats and pebbles do not reach the shadow map.
    return this.mesh(name, pos, nor, round ? idx : idx.slice(0, flat), { ...o, solid: mid < 0.06 ? 0 : flat, uv: wood ? uv : undefined, edge: wood || (o.tone ?? 1) < 0.35 ? undefined : edge })
  }
  /** Box standing on `at`, with a collider of the same size. */
  block(name: Skin, size: Vec3, o: Stroke & { bevel?: number; tag?: string } = {}) {
    const [x, y, z] = o.at ?? [0, 0, 0]
    this.box(name, size, { ...o, at: [x, y + size[1] / 2, z] })
    return this.hit({ size, at: [x, y, z], turn: o.rot?.[1] ?? 0, tag: o.tag })
  }

  /** Round bar, pipe, cable or bent rod through points. */
  tube(name: Skin, points: readonly Vec3[], radius: number | ((t: number) => number), o: Stroke & { seg?: number; caps?: boolean } = {}) {
    const seg = o.seg ?? 6, pos: number[] = [], nor: number[] = [], idx: number[] = [], uv: number[] = [], n = points.length, t = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const p = points[i]!, q0 = points[Math.max(0, i - 1)]!, q1 = points[Math.min(n - 1, i + 1)]!, r = typeof radius === 'number' ? radius : radius(i / (n - 1))
      t.set(q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]).normalize()
      if (i === 0) a.set(Math.abs(t.y) > 0.9 ? 1 : 0, Math.abs(t.y) > 0.9 ? 0 : 1, 0)
      a.addScaledVector(t, -a.dot(t)).normalize(); b.crossVectors(t, a)
      for (let j = 0; j <= seg; j++) { const w = (j / seg) * TAU, c = Math.cos(w), s = Math.sin(w), x = a.x * c + b.x * s, y = a.y * c + b.y * s, z = a.z * c + b.z * s; pos.push(p[0] + x * r, p[1] + y * r, p[2] + z * r); nor.push(x, y, z); uv.push(r, 0) }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const p = i * (seg + 1) + j, q = p + seg + 1; idx.push(p, p + 1, q + 1, p, q + 1, q) }
    this.mesh(name, pos, nor, idx, { ...o, uv })
    if (o.caps) for (const e of [0, n - 1]) { const p = points[e]!, q = points[e ? n - 2 : 1]!; t.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]).normalize(); const cp: number[] = [], cn: number[] = [], ci: number[] = []; for (let j = 0; j < seg; j++) { const k = (e * (seg + 1) + j) * 3; cp.push(pos[k]!, pos[k + 1]!, pos[k + 2]!); cn.push(t.x, t.y, t.z); if (j > 1) if (e) ci.push(0, j - 1, j); else ci.push(0, j, j - 1) } this.mesh(name, cp, cn, ci, o) }
    return this
  }

  /** Turned shape around Y from [radius, height] pairs, bottom to top. Repeat a pair for a hard edge. */
  lathe(name: Skin, profile: readonly P2[], o: Stroke & { seg?: number } = {}) {
    // Small round things near the camera do not reach the shadow map.
    const seg = o.seg ?? 14, pos: number[] = [], nor: number[] = [], idx: number[] = []
    let rows = 0
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, y0] = profile[i]!, [r1, y1] = profile[i + 1]!, l = Math.hypot(r1 - r0, y1 - y0)
      if (l < 1e-5) continue
      const nr = (y1 - y0) / l, ny = -(r1 - r0) / l
      for (const [r, y] of [[r0, y0], [r1, y1]] as const) for (let j = 0; j <= seg; j++) { const a = (j / seg) * TAU, s = Math.sin(a), c = Math.cos(a); pos.push(s * r, y, c * r); nor.push(s * nr, ny, c * nr) }
      for (let j = 0; j < seg; j++) { const p = rows * (seg + 1) + j, q = p + seg + 1; idx.push(p, p + 1, q + 1, p, q + 1, q) }
      rows += 2
    }
    return this.mesh(name, pos, nor, idx, { ...o, solid: this.level === 'detail' ? 0 : undefined })
  }

  /** Smooth sheet from a function of u and v, both 0 to 1: cloth, heaps, sagging things. The front is where u × v points. */
  sheet(name: Skin, nu: number, nv: number, fn: (u: number, v: number) => Vec3, o: Stroke & { uv?: (u: number, v: number) => P2; shade?: (u: number, v: number) => number; alpha?: (u: number, v: number) => number; both?: boolean } = {}) {
    const pos: number[] = [], nor: number[] = [], idx: number[] = [], uv: number[] = [], tones: number[] = [], alpha: number[] = [], e = 1e-3
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = fn(u, v), pu = fn(Math.min(1, u + e), v), pu0 = fn(Math.max(0, u - e), v), pv = fn(u, Math.min(1, v + e)), pv0 = fn(u, Math.max(0, v - e))
      V.set(pu[0] - pu0[0], pu[1] - pu0[1], pu[2] - pu0[2]); W.set(pv[0] - pv0[0], pv[1] - pv0[1], pv[2] - pv0[2]); V.cross(W).normalize()
      pos.push(p[0], p[1], p[2]); nor.push(V.x, V.y, V.z); const t = o.uv?.(u, v) ?? [u, v]; uv.push(t[0], t[1]); tones.push(o.shade?.(u, v) ?? 1); alpha.push(o.alpha?.(u, v) ?? 1)
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, a + 1, b + 1, a, b + 1, b) }
    this.mesh(name, pos, nor, idx, { at: o.at, rot: o.rot, scale: o.scale, tint: o.tint, tone: o.tone, uv, tones, alpha })
    if (o.both) { for (let i = 0; i < nor.length; i++) nor[i] = -nor[i]!; for (let i = 0; i < idx.length; i += 3) { const k = idx[i + 1]!; idx[i + 1] = idx[i + 2]!; idx[i + 2] = k } this.mesh(name, pos, nor, idx, { at: o.at, rot: o.rot, scale: o.scale, tint: o.tint, tone: o.tone, uv, tones, alpha }) }
    return this
  }

  /** Flat plate cut out of the XY plane, front toward +Z at z = 0, going back by depth. Outline counter-clockwise. */
  plate(name: Skin, outline: readonly P2[], o: Stroke & { holes?: readonly (readonly P2[])[]; depth?: number; edge?: Skin; edgeTint?: ColorLike; back?: Skin | false; backTint?: ColorLike; backTone?: number; uv?: (x: number, y: number) => P2; edges?: 'all' | 'holes' } = {}) {
    const holes = o.holes ?? [], v2 = (l: readonly P2[]) => l.map((p) => new THREE.Vector2(p[0], p[1])), faces = THREE.ShapeUtils.triangulateShape(v2(outline), holes.map(v2)), all = [...outline, ...holes.flat()]
    const pos: number[] = [], nor: number[] = [], idx: number[] = [], uv: number[] = [], depth = o.depth ?? 0
    for (const [x, y] of all) { pos.push(x, y, 0); nor.push(0, 0, 1); const t = o.uv?.(x, y) ?? [x, y]; uv.push(t[0], t[1]) }
    for (const f of faces) { const [a, b, c] = f as [number, number, number], p = all[a]!, q = all[b]!, r = all[c]!; if ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0) idx.push(a, b, c); else idx.push(a, c, b) }
    this.mesh(name, pos, nor, idx, { ...o, uv, edge: undefined })
    if (!depth) return this
    if (o.back !== false) { const bp = pos.slice(), bn = nor.slice(), bi: number[] = []; for (let i = 2; i < bp.length; i += 3) { bp[i] = -depth; bn[i] = -1 } for (let i = 0; i < idx.length; i += 3) bi.push(idx[i]!, idx[i + 2]!, idx[i + 1]!); this.mesh(o.back ?? name, bp, bn, bi, { ...o, solid: 0, edge: undefined, uv, tint: o.backTint ?? o.tint, tone: (o.tone ?? 1) * (o.backTone ?? 1) }) }
    const ep: number[] = [], en: number[] = [], ei: number[] = []
    const loops: [readonly P2[], number][] = [...(o.edges === 'holes' ? [] : [[outline, 1] as [readonly P2[], number]]), ...holes.map((h): [readonly P2[], number] => [h, area(h) > 0 ? -1 : 1])]
    for (const [loop, dir] of loops) for (let i = 0; i < loop.length; i++) {
      const p = loop[i]!, q = loop[(i + 1) % loop.length]!, dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy)
      if (l < 1e-5) continue
      const nx = (dy / l) * dir, ny = (-dx / l) * dir, b = ep.length / 3
      ep.push(p[0], p[1], 0, q[0], q[1], 0, q[0], q[1], -depth, p[0], p[1], -depth); for (let j = 0; j < 4; j++) en.push(nx, ny, 0)
      if (dir > 0) ei.push(b, b + 2, b + 1, b, b + 3, b + 2); else ei.push(b, b + 1, b + 2, b, b + 2, b + 3)
    }
    return this.mesh(o.edge ?? name, ep, en, ei, { at: o.at, rot: o.rot, scale: o.scale, tint: o.edgeTint ?? o.tint, tone: o.tone })
  }

  /** Broken lump of concrete, stone or plaster: flat faces, sharp edges, no two alike. */
  lump(name: Skin, size: Vec3, seed: number, o: Stroke = {}) {
    const r = new Rng(seed * 977 + 3), wide = Math.max(size[0], size[2]), kind = r.int(0, 7) + (wide < 0.2 ? 8 : wide > 0.44 ? 16 : 0), base = LUMPS[kind]!, pos: number[] = [], nor: number[] = [], idx: number[] = []
    for (let i = 0; i < base.length; i += 9) {
      for (let k = 0; k < 9; k++) pos.push(base[i + k]! * size[k % 3]!)
      const p = pos.length - 9
      V.set(pos[p + 3]! - pos[p]!, pos[p + 4]! - pos[p + 1]!, pos[p + 5]! - pos[p + 2]!); W.set(pos[p + 6]! - pos[p]!, pos[p + 7]! - pos[p + 1]!, pos[p + 8]! - pos[p + 2]!); V.cross(W).normalize()
      for (let k = 0; k < 3; k++) { nor.push(V.x, V.y, V.z); idx.push(p / 3 + k) }
    }
    if (this.cast && wide > 0.06) {
      const s = this.minor || this.level === 'detail' ? this.low : this.shadow, shade = LUMP_SHADES[kind]!, count = shade.length / 3, by = M4.multiplyMatrices(this.matrix, matrix(o.at, o.rot, o.scale)); s.room(count, count)
      for (let i = 0; i < count; i++) { V.set(shade[i * 3]! * size[0], shade[i * 3 + 1]! * size[1], shade[i * 3 + 2]! * size[2]).applyMatrix4(by); s.pos[s.n * 3] = V.x; s.pos[s.n * 3 + 1] = V.y; s.pos[s.n * 3 + 2] = V.z; s.idx[s.k++] = s.n++ }
    }
    return this.mesh(name, pos, nor, idx, { ...o, solid: 0 })
  }

  /** Copies the shadows of another mason. */
  shade(from: Mason, by: THREE.Matrix4, small: boolean) { for (const s of [from.shadow, from.low]) if (s.k) { const low = small || s === from.low, t = low ? this.low : this.shadow; this.casts.push([t.k, s.k, low ? 1 : 0]); join(s, t, by) } }
  /** Copies one piece of another mason, or all of a list. times changes how big it counts. The matrix of the normals has to be set before. */
  pour(key: string, s: Buf, by: THREE.Matrix4, toneBy = 1, piece = -1, times = 1) {
    let b = this.bufs.get(key)
    if (!b) this.bufs.set(key, (b = new Buf(s.uv !== null, s.edge !== null)))
    const p = s.pieces, one = piece >= 0, k0 = one ? p[piece]! : 0, kn = one ? p[piece + 1]! : s.k, v0 = one ? p[piece + 3]! : 0, vn = one ? p[piece + 4]! : s.n, n = NM.elements, B = b.n, K = b.k
    b.room(vn, kn)
    move(s.pos, b.pos, vn, B, by, v0)
    for (let i = 0; i < vn; i++) { const a = (v0 + i) * 4, d = (B + i) * 4, x = s.nor[a]!, y = s.nor[a + 1]!, z = s.nor[a + 2]!, X = n[0]! * x + n[3]! * y + n[6]! * z, Y = n[1]! * x + n[4]! * y + n[7]! * z, Z = n[2]! * x + n[5]! * y + n[8]! * z, l = 32767 / (Math.hypot(X, Y, Z) || 1); b.nor[d] = X * l; b.nor[d + 1] = Y * l; b.nor[d + 2] = Z * l; for (let k = 0; k < 3; k++) b.col[d + k] = Math.min(255, s.col[a + k]! * toneBy); b.col[d + 3] = s.col[a + 3]! }
    if (s.uv) b.uv!.set(s.uv.subarray(v0 * 2, (v0 + vn) * 2), B * 2)
    if (s.edge) b.edge!.set(s.edge.subarray(v0 * 4, (v0 + vn) * 4), B * 4)
    for (let i = 0; i < kn; i++) b.idx[K + i] = B - v0 + s.idx[k0 + i]!
    for (let i = one ? piece : 0; i < (one ? piece + 5 : p.length); i += 5) b.pieces.push(K + p[i]! - k0, p[i + 1]!, p[i + 2]! * times, B + p[i + 3]! - v0, p[i + 4]!)
    b.n += vn; b.k += kn
  }
  get triangles() { let n = 0; for (const b of this.bufs.values()) n += b.k / 3; return n }
}

const move = (from: Float32Array, to: Float32Array, count: number, offset: number, m: THREE.Matrix4, first = 0) => {
  const e = m.elements
  for (let i = 0; i < count; i++) { const a = (first + i) * 3, d = (offset + i) * 3, x = from[a]!, y = from[a + 1]!, z = from[a + 2]!; to[d] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!; to[d + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!; to[d + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]! }
}
const join = (s: Buf, t: Buf, by: THREE.Matrix4) => { t.room(s.n, s.k); move(s.pos, t.pos, s.n, t.n, by); for (let i = 0; i < s.k; i++) t.idx[t.k + i] = t.n + s.idx[i]!; t.n += s.n; t.k += s.k }
export const area = (l: readonly P2[]) => { let a = 0; for (let i = 0; i < l.length; i++) { const p = l[i]!, q = l[(i + 1) % l.length]!; a += p[0] * q[1] - q[0] * p[1] } return a / 2 }

/** Eight broken shapes, one metre wide, as loose triangles, then eight plain ones for pebbles and eight with chipped faces for big pieces. */
const LUMPS: number[][] = Array.from({ length: 24 }, (_, s) => broken(s, s < 8 ? 1 : s < 16 ? 0 : 2))
/** The same with fewer faces, for their shadows. They lie inside the full ones. */
const LUMP_SHADES = LUMPS.map((_, s) => broken(s, s < 16 ? 0 : 1))
function broken(s: number, fine: number) {
  const r = new Rng(s * 131 + 7), g = new THREE.IcosahedronGeometry(0.5, fine), p = g.getAttribute('position'), out: number[] = [], planes = Array.from({ length: 11 }, (_, i) => [new THREE.Vector3(r.range(-1, 1), i < 2 ? (i ? 3 : -3) : r.range(-1, 1), r.range(-1, 1)).normalize(), r.range(0.2, 0.36)] as const)
  for (let i = 0; i < p.count; i++) {
    V.fromBufferAttribute(p, i)
    const k = 1 + noise3(V.x * 3, V.y * 3, V.z * 3, s) * 0.2
    V.multiplyScalar(k)
    for (const [n, d] of planes) { const h = V.dot(n); if (h > d) V.addScaledVector(n, d - h) }
    // Broken faces are never flat: small steps and splinters.
    if (s > 15) { const a = V.x, b = V.y, c = V.z; V.x += (noise3(a * 9, b * 9, c * 9, s) + noise3(a * 21, b * 21, c * 21, s + 1) * 0.6) * 0.034; V.y += noise3(a * 11 + 4, b * 11, c * 11, s + 2) * 0.036; V.z += (noise3(a * 9, b * 9 + 7, c * 9, s + 3) + noise3(a * 21, b * 21, c * 21 + 3, s + 4) * 0.6) * 0.034 }
    out.push(V.x, V.y, V.z)
  }
  g.dispose()
  return out
}

// ---- Yard -------------------------------------------------------------------

/** Pieces from BIG metres on are joined over wide areas, small ones and shadows over narrow ones. Small parts drawn with fine() count as SHY of their size. */
const WIDE = 64, CELL = 32, BROAD = 128, BIG = 1.2, SHY = 0.6, NEAR = [20, 34, 60], NEAR_SHADOW = [6, 14, 30], TALL: ReadonlySet<string> = new Set(['building', 'tower', 'crane', 'monument', 'container', 'tent', 'scaffold', 'stall'])
const NONE = new THREE.Matrix4(), MV = new THREE.Matrix4(), caster = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide })
/**
 * One plain mesh throws the shadow of everything in its area. It draws nothing in the picture itself.
 * Its things are sorted along the area, so each shadow map only draws the stretch it can see. only picks the shadows of
 * large or of small things, near is how far the small ones reach.
 */
export function shadowMesh(from: Mason, only?: 'tall' | 'low', near?: () => number, /** Only for the finer maps, or only for the widest one. Default: for all. */ map?: 'fine' | 'wide') {
  const b = new Buf(false, false); if (only !== 'low') join(from.shadow, b, NONE); const tall = b.k; if (only !== 'tall') join(from.low, b, NONE)
  const casts = from.casts.length ? from.casts.filter((c) => !only || (only === 'low') === (c[2] === 1)) : [[0, tall, 0], [0, b.k - tall, 1]].filter((c) => c[1]!), all = new THREE.Box3()
  const parts = casts.map(([first, count, low]) => { const box = new THREE.Box3(), at = first! + (low ? tall : 0); for (let i = at; i < at + count!; i++) box.expandByPoint(V.fromArray(b.pos, b.idx[i]! * 3)); all.union(box); return { at, count: count!, low: low === 1, box, mid: box.getCenter(new THREE.Vector3()), half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5) } })
  const axis = all.max.x - all.min.x > all.max.z - all.min.z ? 'x' : 'z', idx = new Uint32Array(b.k); let k = 0
  parts.sort((p, q) => p.mid[axis] - q.mid[axis])
  for (const p of parts) { idx.set(b.idx.subarray(p.at, p.at + p.count), k); p.at = k; k += p.count }
  const g = new THREE.BufferGeometry(), range = g.drawRange
  g.setAttribute('position', new THREE.BufferAttribute(b.pos.slice(0, b.n * 3), 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere()
  const m = new THREE.Mesh(g, caster)
  m.castShadow = true
  m.onBeforeShadow = (_r, _o, camera, sun) => {
    V.setFromMatrixPosition(camera.matrixWorld); MV.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse).multiply(m.matrixWorld)
    // Small things are smaller than a dot of the widest map, which starts where their shadows end.
    const e = MV.elements, reach = near?.() ?? Infinity, wide = (sun as THREE.OrthographicCamera).right >= 60; let lo = Infinity, hi = -1
    if ((only !== 'low' || !wide) && (!map || (map === 'wide') === wide)) for (const p of parts) {
      if (p.low && reach < Infinity && p.box.distanceToPoint(V) > reach) continue
      const c = p.mid, h = p.half
      if (Math.abs(e[0]! * c.x + e[4]! * c.y + e[8]! * c.z + e[12]!) > 1 + Math.abs(e[0]!) * h.x + Math.abs(e[4]!) * h.y + Math.abs(e[8]!) * h.z || Math.abs(e[1]! * c.x + e[5]! * c.y + e[9]! * c.z + e[13]!) > 1 + Math.abs(e[1]!) * h.x + Math.abs(e[5]!) * h.y + Math.abs(e[9]!) * h.z) continue
      if (p.at < lo) lo = p.at
      if (p.at + p.count > hi) hi = p.at + p.count
    }
    range.start = hi < 0 ? 0 : lo; range.count = hi < 0 ? -1 : hi - lo
  }
  // Nothing to draw outside the shadow maps. three.js leaves out a negative range.
  m.onAfterShadow = m.onBeforeRender = () => { range.start = 0; range.count = -1 }
  m.onAfterRender = () => { range.count = Infinity }
  return m
}
// The bounce light reads the level in half metre blocks, where frames and shards would close a window.
// So it gets the colliders as plain coloured boxes, in a mesh that no camera ever shows.
const TAGS: Record<string, ColorLike> = { concrete: '#857f74', metal: '#5a5750', wood: '#74654f', fabric: '#766d58', dirt: '#6b6050' }, unseen = new THREE.ShaderMaterial({ vertexColors: true })
const FACES = [0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5]
function blocks(list: readonly { s: Solid; by: THREE.Matrix4; floor: number }[]) {
  const pos = new Float32Array(list.length * 24), col = new Float32Array(list.length * 24), idx = new Uint32Array(list.length * 36)
  list.forEach(({ s, by, floor }, n) => {
    const r = (s.radius ?? 0.5) * 1.75, [w, h, d] = s.size ?? [r, s.height ?? r, r], [x, y, z] = s.at ?? [0, 0, 0], c = Math.cos(s.turn ?? 0), k = Math.sin(s.turn ?? 0)
    toColor(s.tint ?? TAGS[s.tag ?? ''] ?? '#857f74', C)
    for (let i = 0; i < 8; i++) {
      const a = (i & 1 ? 0.5 : -0.5) * w, b = (i & 4 ? 0.5 : -0.5) * d, j = n * 24 + i * 3
      V.set(x + a * c + b * k, y + (i & 2 ? (s.kind === 'ramp' && b < 0 ? 0.02 : h) : 0), z - a * k + b * c).applyMatrix4(by)
      pos[j] = V.x; pos[j + 1] = Math.max(V.y, floor); pos[j + 2] = V.z; col[j] = C.r; col[j + 1] = C.g; col[j + 2] = C.b
    }
    // An underside close to the ground would fill the first half metre of the room above it.
    const low = pos[n * 24 + 1]! < floor + 0.6
    FACES.forEach((q, i) => { idx[n * 36 + i] = low && i >= 12 && i < 18 ? 0 : n * 8 + q })
  })
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1))
  const m = new THREE.Mesh(g, unseen); m.layers.mask = 0; m.name = 'blocks'
  return m
}
/** Pieces smaller than this many pixels of a picture 1080 high are left out. */
const PIXELS = [20, 10, 4.5]
let level = 2
const trim: THREE.Object3D['onBeforeRender'] = function (this: THREE.Object3D, _r, _s, camera, g) {
  const { size, end } = g.userData as { size: Float32Array; end: Uint32Array }
  if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) { g.drawRange.count = Infinity; return }
  EYE.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(BACK.copy(this.matrixWorld).invert())
  // From far away more is left out: there small pieces only flicker, and every area would ask for a call for a handful of them. Through a sight everything is nearer.
  const zoom = camera.projectionMatrix.elements[5]!, far = g.boundingBox!.distanceToPoint(EYE), need = (PIXELS[level]! * far * (1 + clamp((far * Math.min(1, 1.33 / zoom) - 15) / 40) * 1.6)) / (zoom * 540); let lo = 0, hi = size.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (size[mid]! >= need) lo = mid + 1; else hi = mid }
  // A handful of pieces that are all nearly too small is not worth a call.
  if (lo && far > 20 && end[lo - 1]! < 900 && size[0]! < need * 3) lo = 0
  g.drawRange.count = lo ? end[lo - 1]! : -1
}
const EYE = new THREE.Vector3(), BACK = new THREE.Matrix4()
const meshes = (m: Mason, level: string, cast: boolean) => [...m.bufs].filter(([k, b]) => k.startsWith(level) && b.k > 0).map(([k, b]) => {
  const name = k.slice(level.length + 1) as Skin, x = new THREE.Mesh(b.geometry(), skin(name))
  x.name = level; x.onBeforeRender = trim; x.receiveShadow = true; x.castShadow = cast && !FLAT.has(name)
  if (name === 'paint') x.renderOrder = 0.5; else if (name === 'debris') x.renderOrder = 1; else if (name === 'stain') x.renderOrder = 2
  return x
})

export interface Placing {
  /** Middle of the underside. */
  at?: Vec3
  turn?: number
  scale?: number
  collide?: boolean
  /** Returns a prop you can move and remove. Static ones are merged and stay. */
  dynamic?: boolean
}

export class Yard {
  private wide = new Map<string, Mason>()
  private cells = new Map<string, Mason>()
  private cell(of: Map<string, Mason>, size: number, x: number, z: number) { const key = `${Math.floor(x / size)},${Math.floor(z / size)}`; let c = of.get(key); if (!c) of.set(key, (c = new Mason())); return c }
  private solids: { s: Solid; by: THREE.Matrix4; floor: number }[] = []
  /** Whether the waiting parts were placed during a run. Those leave with it. */
  private during = false
  private lods: THREE.LOD[] = []
  constructor(readonly ctx: Ctx, private world: World) {
    // The engine calls build() after setup and before every frame, so parts placed at any time appear.
    const build = world.build.bind(world)
    const size = new THREE.Vector2()
    world.build = () => {
      tall.value = Math.max(200, ctx.renderer.three.getDrawingBufferSize(size).y * (ctx.renderer.scale ?? 1))
      if (level !== ctx.renderer.quality) { level = ctx.renderer.quality; this.lods = this.lods.filter((l) => l.parent); for (const l of this.lods) l.levels[1]!.distance = NEAR[level]! }
      this.flush(); build()
    }
  }
  /** Puts finished work into the world and returns a prop with its colliders. */
  place(name: string, m: Mason, o: Placing = {}, tone = 1): Prop {
    const at = o.at ?? [0, 0, 0], prop = this.world.piece(name, () => {}, m.shapes, { at, turn: o.turn, scale: o.scale, collide: o.collide, dynamic: o.dynamic })
    if (o.dynamic && this.ctx.run.active) this.ctx.run.own({ dispose: () => { if (prop.object.parent) prop.remove() } })
    if (o.dynamic) { for (const level of ['base', 'detail']) prop.object.add(...meshes(m, level, level === 'base' || m.low.k > 0)); return prop }
    if (this.ctx.run.active !== this.during) { this.flush(); this.during = this.ctx.run.active }
    if (this.during) this.ctx.run.own({ dispose: () => { for (const c of prop.colliders) this.world.physics.remove(c) } })
    const by = matrix(at, [0, o.turn ?? 0, 0], o.scale)
    const own = by.clone(); for (const s of [...m.shapes, ...m.bulk]) if (!s.seeThrough) this.solids.push({ s, by: own, floor: at[1] })
    const big = this.cell(this.wide, WIDE, at[0], at[2]), home = this.cell(this.cells, CELL, at[0], at[2]), k = by.getMaxScaleOnAxis(); NM.getNormalMatrix(by); home.shade(m, by, !TALL.has(name))
    for (const [key, s] of m.bufs) {
      const [lvl, skin] = key.split('|') as [string, string]
      if (lvl !== 'base' && m.bufs.has(`far|${skin}`)) { home.pour(key, s, by, tone, -1, k); continue }
      // Every small piece goes to the area where it stands, not to that of its house.
      for (let i = 0; i < s.pieces.length; i += 5) { V.fromArray(s.pos, s.pieces[i + 3]! * 3).applyMatrix4(by); if (lvl === 'base' && s.pieces[i + 2]! * k >= BIG) big.pour(key, s, by, tone, i, k); else this.cell(this.cells, CELL, V.x, V.z).pour(`near|${skin}`, s, by, tone, i, lvl === 'base' ? k : k * SHY) }
    }
    return prop
  }
  flush() {
    if (!this.cells.size) return
    const add = (o: THREE.Object3D) => { o.userData.noBounce = o.name !== 'blocks'; settle(this.ctx, o, this.during) }
    if (measured(this.ctx) && this.solids.length) add(blocks(this.solids)); this.solids = []
    // Materials used here and there would cost a draw call in every area, so their few shapes share one mesh.
    const rest = new Mason(); NM.identity()
    for (const c of [...this.wide.values(), ...this.cells.values()]) for (const [key, b] of c.bufs) if ((key.startsWith('base') && b.k < 10500) || (key.startsWith('near') && b.k < 3000)) { rest.pour('base' + key.slice(4), b, NONE); c.bufs.delete(key) }
    // Those with a little more go together over wide areas. Far away only a handful of their pieces is big enough to be drawn, and each area would ask for a call of its own.
    const some = new Map<string, Mason>()
    for (const [at, c] of this.cells) for (const [key, b] of c.bufs) if (key.startsWith('near') && b.k < 12000) { const [i, j] = at.split(',').map((v) => (Number(v) + 0.5) * CELL) as [number, number]; this.cell(some, WIDE, i, j).pour(key, b, NONE); c.bufs.delete(key) }
    for (const c of some.values()) for (const x of meshes(c, 'near', false)) { x.matrixAutoUpdate = false; add(x) }
    for (const c of [rest, ...this.wide.values()]) for (const x of meshes(c, 'base', false)) { x.matrixAutoUpdate = false; add(x) }
    this.wide.clear()
    // The widest shadow map sees nearly all areas at once. A call for each made every picture that draws it a slow one, so for that map they are joined.
    const broad = new Map<string, Mason>()
    for (const [key, c] of this.cells) if (c.shadow.k) { const [x, z] = key.split(',').map((v) => (Number(v) + 0.5) * CELL) as [number, number], to = this.cell(broad, BROAD, x, z), from = to.shadow.k; for (const [first, count, low] of c.casts) if (!low) to.casts.push([from + first, count, 0]); join(c.shadow, to.shadow, NONE) }
    for (const c of broad.values()) { const s = shadowMesh(c, 'tall', undefined, 'wide'); s.matrixAutoUpdate = false; add(s) }
    for (const [key, c] of this.cells) {
      if (c.shadow.k) { const s = shadowMesh(c, 'tall', undefined, 'fine'); s.matrixAutoUpdate = false; add(s) }
      if (c.low.k) { const s = shadowMesh(c, 'low', () => NEAR_SHADOW[level]!); s.matrixAutoUpdate = false; add(s) }
      for (const x of meshes(c, 'near', false)) { x.matrixAutoUpdate = false; add(x) }
      const near = meshes(c, 'detail', false)
      if (near.length) {
        const lod = new THREE.LOD(), g = new THREE.Group(), [x, z] = key.split(',').map((v) => (Number(v) + 0.5) * CELL) as [number, number]
        lod.position.set(x, 1.5, z)
        const plain = new THREE.Group(), far = meshes(c, 'far', false)
        for (const [to, list] of [[g, near], [plain, far]] as const) for (const n of list) { n.position.set(-x, -1.5, -z); to.add(n) }
        lod.addLevel(g, 0); lod.addLevel(plain, NEAR[level]!, 0.05)
        this.lods.push(lod); add(lod)
      }
    }
    this.cells.clear()
  }
}
const yards = new WeakMap<World, Yard>()
/** Adds something still to the scene: for good, or until the next run when it came during one. */
export function settle(ctx: Ctx, o: THREE.Object3D, during = ctx.run.active) {
  ctx.scene.add(o)
  if (during) ctx.run.own({ dispose: () => { o.removeFromParent(); disposeTree(o) } }); else ctx.world['statics'].push(o)
}
/** True when realLight() is on. It measures how dark a room is, so the shade must not be painted in as well. */
export const measured = (ctx: Ctx) => 'mood' in ctx.sky
export function yard(ctx: Ctx) { let y = yards.get(ctx.world); if (!y) { yards.set(ctx.world, (y = new Yard(ctx, ctx.world))); dense = [0.35, 0.6, 1][ctx.renderer.quality] ?? 1 } return y }
/** Share of the small rubble that weak machines get. */
let dense = 1
export const density = () => dense

// ---- Rubble -----------------------------------------------------------------

/** Paint colours of a town that has seen weather and dust. Never brighter than plaster in the shade. */
export const BRICK: Vec3 = [0.225, 0.065, 0.105]
const DUST = ['#9d9184', '#8e8478', '#a79c8d', '#857b70'], RED = ['#79594b', '#6a4e43', '#84695a', '#8f8172', '#5c473d']

/** One loose brick, sometimes broken in half, sometimes with mortar dust on it. */
export function brick(m: Mason, at: Vec3, rot: Vec3, r: Rng) {
  const l = r.chance(0.45) ? r.range(0.4, 0.75) : 1
  m.box('concrete', [BRICK[0] * l, BRICK[1], BRICK[2]], { at, rot, tint: r.pick(RED), tone: r.range(0.8, 1.1), bevel: 0.006 })
}

/** Patch of small rubble and dust that fades into the ground. */
export function dust(m: Mason, x: number, z: number, rx: number, rz: number, o: { y?: number; alpha?: number; tint?: ColorLike; seed?: number; turn?: number; ground?: (x: number, z: number) => number } = {}) {
  const seed = o.seed ?? 1, k = o.alpha ?? 0.9, c = Math.cos(o.turn ?? 0), s = Math.sin(o.turn ?? 0), n = Math.max(5, Math.min(12, Math.round(Math.max(rx, rz) * 2.4)))
  const P = (u: number, v: number): [number, number] => { const a = (u * 2 - 1) * rx, b = (1 - v * 2) * rz; return [x + a * c + b * s, z - a * s + b * c] }
  return m.sheet('debris', n, n, (u, v) => { const [px, pz] = P(u, v); return [px, (o.ground?.(px, pz) ?? o.y ?? 0) + 0.012, pz] }, {
    tint: o.tint ?? '#a39a8f', uv: (u, v) => { const [px, pz] = P(u, v); return [px / 1.5 + seed * 0.37, pz / 1.5 + seed * 0.71] },
    alpha: (u, v) => { const d = Math.hypot(u * 2 - 1, v * 2 - 1), q = 1 - d; return q <= 0.01 ? 0 : clamp(q * 1.7) * k * clamp(0.75 + fbm(u * 3 + seed, v * 3, 3, seed) * 0.9) },
  })
}

/** Dust and crumbs that gathered along a wall. The wall is on the left of from → to when y is up. */
export function skirt(m: Mason, from: P2, to: P2, o: { width?: number; y?: number; alpha?: number; tint?: ColorLike; seed?: number } = {}) {
  const l = Math.hypot(to[0] - from[0], to[1] - from[1]), w = o.width ?? 0.7, seed = o.seed ?? 1, dx = (to[0] - from[0]) / l, dz = (to[1] - from[1]) / l, n = Math.max(2, Math.round(l / 0.7))
  return m.sheet('debris', n, 3, (u, v) => { const k = w * (1 - v) * (0.75 + 0.4 * noise(u * l * 0.6, seed)); return [from[0] + dx * u * l - dz * k, (o.y ?? 0) + 0.014, from[1] + dz * u * l + dx * k] }, {
    tint: o.tint ?? '#968c80', uv: (u, v) => [(from[0] + dx * u * l - dz * w * (1 - v)) / 1.5 + seed, (from[1] + dz * u * l + dx * w * (1 - v)) / 1.5],
    alpha: (u, v) => (o.alpha ?? 0.75) * v * clamp(0.62 + fbm(u * l * 0.5, v * 1.5 + seed * 3, 3, seed) * 1.1) * clamp(Math.min(u, 1 - u) * l * 1.4),
  })
}

/** Bent iron bars that stick out of broken concrete. dir is where they point. */
export function rebar(m: Mason, at: Vec3, dir: Vec3, r: Rng, count = 3, spread = 0.5, along: Vec3 = [1, 0, 0]) {
  for (let i = 0; i < count; i++) {
    const s = (count > 1 ? i / (count - 1) - 0.5 : 0) * spread + r.range(-0.04, 0.04), l = r.range(0.25, 0.8), a: [number, number, number] = [at[0] + along[0] * s, at[1] + along[1] * s, at[2] + along[2] * s], bx = r.range(-0.22, 0.22), by = r.range(-0.4, 0.12), bz = r.range(-0.22, 0.22)
    m.tube('metal-rusted', [a, [a[0] + dir[0] * l * 0.4, a[1] + dir[1] * l * 0.4, a[2] + dir[2] * l * 0.4], [a[0] + dir[0] * l * 0.8 + bx * l * 0.5, a[1] + dir[1] * l * 0.8 + by * l * 0.5, a[2] + dir[2] * l * 0.8 + bz * l * 0.5], [a[0] + dir[0] * l + bx * l, a[1] + dir[1] * l + by * l, a[2] + dir[2] * l + bz * l]], 0.007, { seg: 4, tint: '#7a5a48' })
  }
}

/** Loose broken pieces lying on a floor: bricks, lumps and splinters. */
export function crumbs(m: Mason, count: number, spot: (r: Rng) => Vec3, o: { bricks?: number; size?: [number, number]; skin?: Skin; tint?: ColorLike; wood?: number } = {}) {
  const r = m.rng, [lo, hi] = o.size ?? [0.04, 0.2], few = count * dense
  m.fine(() => {
    for (let i = 0; i < few; i++) {
      const p = spot(r)
      if (r.chance(o.wood ?? 0.06)) { m.box('planks', [r.range(0.3, 1.1), r.range(0.015, 0.03), r.range(0.05, 0.12)], { at: [p[0], p[1] + 0.02, p[2]], rot: [r.range(-0.06, 0.06), r.range(0, TAU), r.range(-0.08, 0.08)], tint: '#7b766e', bevel: 0 }); continue }
      if (r.chance(o.bricks ?? 0.4)) { brick(m, [p[0], p[1] + 0.028, p[2]], [r.chance(0.2) ? 1.57 : r.range(-0.1, 0.1), r.range(0, TAU), r.range(-0.12, 0.12)], r); continue }
      const s = lo + (hi - lo) * r.next() ** 2.4
      m.lump(o.skin ?? 'concrete', [s, s * r.range(0.45, 0.8), s * r.range(0.6, 1)], r.int(1, 9999), { at: [p[0], p[1] + s * 0.14, p[2]], rot: [r.range(-0.4, 0.4), r.range(0, TAU), r.range(-0.4, 0.4)], tint: o.tint ?? r.pick(DUST) })
    }
  })
}

const UPWARD = new THREE.Vector3(0, 1, 0), SPIN = new THREE.Quaternion()
export interface HeapShape { /** Half width along X and half depth along Z. */ rx: number; rz: number; height: number; seed?: number; /** Share of bricks between the lumps. */ bricks?: number; tint?: ColorLike; /** Leans against a wall behind it, at its -Z side. */ against?: boolean; /** Large broken slabs on top. */ slabs?: number; collide?: boolean }
/** Side of a cell, height of a step, how wide a foot is, and side of a cell in which the drawn stones are looked at. */
const PART = 0.2, RISE = 0.14, FOOT = 0.27, FINE = 0.1
/** How far a stone may stick out of the heap. What a body cannot stand on has to stay low, or his feet are in it. */
const OUT = 0.2, LIFT = 0.02
/**
 * Low steps in the shape of the drawn heap, so that feet neither sink into it nor walk on air. Every step is drawn in by the width
 * of a foot, then a foot comes to stand as high as the stones it is seen on. stones: the corners of the upper face of the big ones.
 */
function steps(m: Mason, rx: number, rz: number, top: (x: number, z: number) => number, stones: readonly (readonly Vec3[])[]) {
  const nx = Math.ceil((rx * 2) / PART), nz = Math.ceil((rz * 2) / PART), X = (i: number) => (i + 0.5) * PART - (nx * PART) / 2, Z = (j: number) => (j + 0.5) * PART - (nz * PART) / 2, h = new Float32Array(nx * nz); let high = 0
  // What is seen from above: the slope, and on it the big stones.
  const R = Math.ceil(FOOT / FINE) + 1, fx = nx * 2 + R * 2, fz = nz * 2 + R * 2, U = (i: number) => (i + 0.5 - fx / 2) * FINE, W = (j: number) => (j + 0.5 - fz / 2) * FINE, seen = new Float32Array(fx * fz)
  for (let j = 0; j < fz; j++) for (let i = 0; i < fx; i++) seen[j * fx + i] = top(U(i), W(j))
  for (const l of stones) {
    const p = l[0]!, q = l[1]!, o = l[l.length - 1]!, ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = o[0] - p[0], by = o[1] - p[1], bz = o[2] - p[2], kx = ay * bz - az * by, ky = az * bx - ax * bz, kz = ax * by - ay * bx; if (Math.abs(ky) < 1e-4) continue
    const xs = l.map((c) => c[0]), zs = l.map((c) => c[2]), at = (v: number, n: number) => clamp(Math.floor(v / FINE + n / 2), 0, n - 1)
    for (let j = at(Math.min(...zs), fz); j <= at(Math.max(...zs), fz); j++) for (let i = at(Math.min(...xs), fx); i <= at(Math.max(...xs), fx); i++) {
      const x = U(i), z = W(j); let left = 0, right = 0
      l.forEach((c, n) => { const d = l[(n + 1) % l.length]!, side = (d[0] - c[0]) * (z - c[2]) - (d[2] - c[2]) * (x - c[0]); if (side > 0) left++; else right++ })
      if (!left || !right) seen[j * fx + i] = Math.max(seen[j * fx + i]!, p[1] - (kx * (x - p[0]) + kz * (z - p[2])) / ky)
    }
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    // A cell is as high as the lowest that is seen within a foot's width around it, from its middle and a little more, because its rim carries too.
    let y = Infinity; const ci = i * 2 + R + 0.5, cj = j * 2 + R + 0.5, r = (FOOT + PART * 0.3) / FINE
    for (let b = Math.ceil(cj - r); b <= cj + r; b++) for (let a = Math.ceil(ci - r); a <= ci + r; a++) if ((a - ci) ** 2 + (b - cj) ** 2 <= r * r) y = Math.min(y, seen[b * fx + a]!)
    h[j * nx + i] = y + LIFT
  }
  for (const y of h) high = Math.max(high, y)
  for (let k = 0; (k + 0.5) * RISE < high; k++) {
    const left = new Uint8Array(nx * nz), run = new Int32Array(nx); for (let c = 0; c < h.length; c++) left[c] = h[c]! > (k + 0.5) * RISE ? 1 : 0
    // The largest rectangle that is still open, again and again. What is left at the end is too small for a foot to notice.
    for (let n = 0; n < 12; n++) {
      let most = 2, a = 0, b = 0, c = 0, d = 0; run.fill(0)
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) run[i] = left[j * nx + i] ? run[i]! + 1 : 0, wide(i, j)
      function wide(i: number, j: number) { let low = run[i]!; for (let q = i; q >= 0 && low > 0; q--) { low = Math.min(low, run[q]!); const s = low * (i - q + 1); if (s > most) { most = s; a = q; b = i; c = j - low + 1; d = j } } }
      if (most < 3 && !(k > 0 && n === 0 && left.some(Boolean))) break
      if (most < 3) { const q = left.indexOf(1); a = b = q % nx; c = d = (q / nx) | 0 }
      for (let j = c; j <= d; j++) left.fill(0, j * nx + a, j * nx + b + 1)
      m.hit({ size: [(b - a + 1) * PART, (k + 1) * RISE, (d - c + 1) * PART], at: [(X(a) + X(b)) / 2, 0, (Z(c) + Z(d)) / 2], tag: 'concrete' })
    }
  }
}
/** Heap of rubble that runs out into the ground. Characters can climb it. */
export function heap(m: Mason, o: HeapShape) {
  const { rx, rz, height: H } = o, seed = o.seed ?? 1, r = m.rng, tint = o.tint ?? '#a0978b', bricks = o.bricks ?? 0.45, lobe = r.sign() * r.range(0.12, 0.3), bend = o.against ? 0.2 : r.range(-0.3, 0.3)
  const top = (x: number, z: number) => {
    const zz = o.against ? Math.max(0, (z + rz) / (2 * rz)) : z / rz, q = x / rx, wob = noise(x * 0.7 + seed * 3, z * 0.7, seed) * 0.34 + noise(x * 1.9, z * 1.9 + seed, seed) * 0.12
    const a = clamp(1 - Math.hypot((q - lobe) * 1.35, zz * 1.1) - wob), b = clamp(0.86 - Math.hypot((q + lobe * 1.5) * 1.5, (zz - bend) * 1.3) + wob), body = clamp(Math.max(a, b * 0.82) * 1.12)
    const s = body ** 1.15 * (1.12 - body * 0.2)
    return H * s * (0.92 + fbm(x * 0.8 + seed, z * 0.8, 2, seed) * 0.3) - 0.1 + Math.min(0.1, s * 0.4)
  }
  const nx = clamp(Math.round(rx * 5), 8, 26), nz = clamp(Math.round(rz * 5), 8, 26)
  m.sheet('dirt-stony', nx, nz, (u, v) => { const x = (u * 2 - 1) * rx, z = (1 - v * 2) * rz; return [x, top(x, z) - 0.09 * clamp(top(x, z) * 5) + (noise(x * 3.3, z * 3.3, seed) * 0.05 + noise(x * 6.3, z * 6.3, seed + 4) * 0.025) * clamp(top(x, z) * 3), z] }, { tint: '#857a6a', tone: 0.85, shade: (u, v) => 0.62 + 0.38 * noise(u * 9, v * 9, seed) })
  dust(m, 0, o.against ? -rz * 0.2 : 0, rx * 1.45, rz * 1.45, { seed, tint, alpha: 1 })
  const spot = (q: Rng, far = 1.25): Vec3 => { const a = q.range(0, TAU), d = Math.sqrt(q.next()) * far, x = Math.sin(a) * d * rx, z = o.against ? (Math.abs(Math.cos(a)) * d * 2 - 1) * rz : Math.cos(a) * d * rz; return [x, Math.max(0, top(x, z)), z] }
  const area = rx * rz
  // Big pieces make the outline, middle ones cover the slope, small ones only matter up close.
  // Pieces lie on the slope, and steep places need more of them to be covered.
  const steep = (p: Vec3) => { const e = 0.12; N.set((top(p[0] - e, p[2]) - top(p[0] + e, p[2])) / (2 * e), 1, (top(p[0], p[2] - e) - top(p[0], p[2] + e)) / (2 * e)); return N.lengthSq() }
  const lie = (far: number, loose: number): [Vec3, Vec3] => {
    let p = spot(r, far); if (r.chance(0.6)) { const q = spot(r, far); if (steep(q) > steep(p)) p = q }
    steep(p); N.normalize(); N.y += 0.15; N.normalize(); Q.setFromUnitVectors(UPWARD, N); E.set(r.range(-loose, loose), r.range(0, TAU), r.range(-loose, loose), 'YXZ'); Q.multiply(SPIN.setFromEuler(E)); E.setFromQuaternion(Q, 'YXZ')
    return [p, [E.x, E.y, E.z]]
  }
  /** How high it may lie, so that none of these corners comes further out of the slope than that. */
  const over = (face: readonly Vec3[], out: number) => { let y = Infinity; for (const c of face) y = Math.min(y, Math.max(0, top(c[0], c[2])) + out - c[1]); return y }
  const stones: Vec3[][] = [], piece = (s: number, far: number, sink: number, big = false) => {
    const [p, rot] = lie(far, 0.45), wide = s * r.range(1, 1.7), red = r.chance(bricks * 0.3), skin = red ? 'brick' : r.chance(0.72) ? 'concrete' : 'plaster-damaged', tall = s * r.range(0.32, 0.72)
    matrix([p[0], 0, p[2]], rot, 1, M4); const face = [0, 1, 2, 3, 4, 5].map((k) => { V.set(Math.sin(k * 1.0472) * wide * 0.42, tall * 0.36, Math.cos(k * 1.0472) * s * 0.42).applyMatrix4(M4); return [V.x, V.y, V.z] as Vec3 }), y = Math.min(p[1] + s * sink, over(face, big ? OUT : OUT * 0.6))
    if (big) stones.push(face.map((c) => [c[0], c[1] + y, c[2]]))
    m.lump(skin, [wide, tall, s], r.int(1, 9999), { at: [p[0], y, p[2]], rot, tint: red ? r.pick(RED) : r.pick(DUST), tone: r.range(0.72, 1) })
  }
  for (let i = 0; i < Math.round(clamp(area * 3.6, 7, 26)); i++) piece(r.range(0.3, 0.6) * clamp(H, 0.5, 1.15), 1.02, 0.2, true)
  for (let i = 0; i < Math.round(clamp(area * 30, 40, 210) * (0.4 + dense * 0.6)); i++) piece(r.range(0.13, 0.34), 1.1, 0.22)
  m.fine(() => { for (let i = 0; i < Math.round(clamp(area * 20 * (0.4 + bricks), 16, 150) * dense); i++) { const [p, rot] = lie(1.12, 0.5); brick(m, [p[0], p[1] + r.range(0.01, 0.07), p[2]], rot, r) } })
  // The slabs are large enough to stand on, so they have their own dice: they lie the same on every quality.
  const own = new Rng(seed * 53 + 11)
  for (let i = 0; i < (o.slabs ?? Math.round(area * 0.22)); i++) {
    const p = spot(own, 0.65), w = own.range(0.7, 1.6), d = own.range(0.5, 1.1), q = () => own.range(0.72, 1), face: P2[] = [[(-w / 2) * q(), (-d / 2) * q()], [(w / 2) * q(), (-d / 2) * q()], [(w / 2) * q(), (d / 2) * q()], [(-w / 2) * q(), (d / 2) * q()]], pts = ragged(face, 0.2, 0.035, own), rot: Vec3 = [-1.57 + own.range(-0.6, 0.6), own.range(0, TAU), own.range(-0.3, 0.3)], depth = own.range(0.14, 0.24)
    // One edge comes out of the heap, but no higher than a step.
    matrix([p[0], 0, p[2]], rot, 1, M4); const on = face.map(([x, y]) => { V.set(x, y, 0).applyMatrix4(M4); return [V.x, V.y, V.z] as Vec3 }), y = Math.min(p[1] + 0.12, over(on, OUT * 1.4))
    stones.push(on.map((c) => [c[0], c[1] + y, c[2]]))
    m.group({ at: [p[0], y, p[2]], rot }, () => { m.plate('concrete', pts, { depth, tint: own.pick(DUST) }); m.fine(() => rebar(m, [w / 2 - 0.05, 0, -0.08], [1, 0, 0], own, 3, d * 0.7, [0, 1, 0])) })
  }
  crumbs(m, Math.round(clamp(area * 30, 24, 230)), (q) => spot(q, 1.4), { bricks: bricks * 0.6, size: [0.04, 0.16], wood: 0.03 })
  if (o.collide !== false) steps(m, rx, rz, top, stones)
  return m
}

/** Walks an outline and makes its edges uneven, the way masonry and concrete break. */
export function ragged(outline: readonly P2[], step: number, amount: number, r: Rng, keep: (a: P2, b: P2) => boolean = () => false): P2[] {
  const out: P2[] = []
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!, b = outline[(i + 1) % outline.length]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / step))
    out.push(a)
    if (keep(a, b)) continue
    for (let k = 1; k < n; k++) { const t = (k + r.range(-0.3, 0.3)) / n, j = r.range(-1, 1) * amount; out.push([a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / l) * j, a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / l) * j]) }
  }
  return out
}
