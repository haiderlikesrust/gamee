import * as THREE from 'three'
import { surface, type SurfaceName, type TextureName } from './materials'
import { approach, clamp, Rng, shade, smooth, TAU, toColor, type ColorLike, type Vec3 } from './math'
import type { Collider, ColliderOptions } from './physics'
import { Sculpt, type ShapeOptions } from './sculpt'
import type { Ctx } from './types'
import type { Place, Prop, World } from './world'

// More surfaces, and the workshop behind world.prop() and world.place().
// materials.ts and this file import each other, so nothing here may use the
// other file while it loads. Functions may.

// ---- Surfaces ---------------------------------------------------------------

export type NewTexture = Exclude<TextureName, 'concrete' | 'grass' | 'sand' | 'rock' | 'metal' | 'wood'>
/** Drawn by the graphics card, no picture needed. They move by themselves. */
export type MotionName = 'far' | 'flame' | 'cloth' | 'flow' | 'belt' | 'swirl' | 'pool' | 'crowd'

/** Metres per repeat, strength of the detail, and the colour it has in nature. */
export const SURFACES: Record<NewTexture, { tile: number; detail: number; color: string }> = {
  brick: { tile: 3.4, detail: 0.85, color: '#b95f42' }, cobble: { tile: 3.6, detail: 0.8, color: '#9b9a94' }, snow: { tile: 6, detail: 0.7, color: '#eef4fb' }, ice: { tile: 6, detail: 0.8, color: '#a9dcef' },
  lava: { tile: 7, detail: 0.9, color: '#4a3230' }, dirt: { tile: 5, detail: 0.8, color: '#8f6547' }, mud: { tile: 5, detail: 0.8, color: '#5f4636' }, leaves: { tile: 4, detail: 0.9, color: '#b5703a' },
  bark: { tile: 2, detail: 0.8, color: '#7d5a41' }, marble: { tile: 5, detail: 0.85, color: '#ece9e4' }, tiles: { tile: 2.4, detail: 0.85, color: '#dfdbd0' }, asphalt: { tile: 5, detail: 0.8, color: '#4d5058' },
  planks: { tile: 2.6, detail: 0.85, color: '#8d6242' }, roof: { tile: 2.4, detail: 0.9, color: '#c0573a' }, plaster: { tile: 5, detail: 0.8, color: '#ecdfc8' }, carpet: { tile: 2, detail: 0.8, color: '#a8483f' },
  fabric: { tile: 1.4, detail: 0.7, color: '#d8c7a6' }, hay: { tile: 2.4, detail: 0.9, color: '#dfb255' }, moss: { tile: 4.5, detail: 0.85, color: '#6f8f4a' }, dungeon: { tile: 5, detail: 0.85, color: '#7d8292' },
  panel: { tile: 4, detail: 0.85, color: '#d9dee6' }, circuit: { tile: 4, detail: 0.9, color: '#2b3550' }, rust: { tile: 4, detail: 0.85, color: '#a8633f' }, turf: { tile: 7, detail: 0.75, color: '#5cae45' },
}

const NOISE = /* glsl */ `
float fxH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float fxN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(fxH(i), fxH(i + vec2(1., 0.)), f.x), mix(fxH(i + vec2(0., 1.)), fxH(i + vec2(1.)), f.x), f.y); }
vec3 gGlow = vec3(0.);
`
const AT = /* glsl */ `
vec3 fp = transformed;
#ifdef USE_INSTANCING
fp = (instanceMatrix * vec4(transformed, 1.)).xyz;
#endif
`
interface Effect { vertex?: string; color?: string; rough?: string }
// Only the bright, colourful part of the picture gives off light, so a missing picture stays plain.
const GLOWS = (low: string, high: string, power: string, breath: string) => /* glsl */ `{ float hot = max(t.r, max(t.g, t.b)) - min(t.r, min(t.g, t.b)); gGlow = t * smoothstep(${low}, ${high}, hot) * ${power} * (.82 + .18 * sin(uTime * ${breath} + broad * 9. + q.x * 3.)); }`
const EFFECTS: Record<MotionName | 'lava' | 'circuit' | 'leaves' | 'moss' | 'rust', Effect> = {
  lava: { color: GLOWS('.1', '.55', '3.4', '1.3') },
  circuit: { color: GLOWS('.06', '.26', '3.4', '2.4') },
  // These pictures live from their mix of colours, so they keep more of it.
  leaves: {}, moss: {}, rust: {},
  // Worlds in the sky. Haze does not reach them: materials.ts turns it off for this one.
  far: {},
  flame: { vertex: 'float fh = max(aUvw.y, 0.); fh = fh * fh; transformed.x += (sin(uTime * 9. + fp.x * 3.1 + fp.z * 2.3 - aUvw.y * 6.) * .16 + sin(uTime * 17. + fp.z * 5.) * .06) * min(fh, .5); transformed.z += sin(uTime * 7.3 + fp.z * 2.7 - aUvw.y * 5.) * .16 * min(fh, .5); transformed.y += sin(uTime * 11. + fp.x * 7. + fp.z * 3.) * .14 * min(fh, .4);' },
  cloth: { vertex: 'float fk = min(aUvw.x, 3.), fw = uTime * 4.2 - aUvw.x * 3.4 + aUvw.y * 1.1; transformed += objectNormal * sin(fw) * fk * .09; vColor.rgb *= 1. + cos(fw) * min(fk, 1.) * .2;' },
  crowd: {
    vertex: 'float fr = 0.; vec3 fc = vec3(0.); \n#ifdef USE_INSTANCING\n fc = instanceMatrix[3].xyz; fr = fract(sin(dot(fc.xz, vec2(12.99, 78.23))) * 43758.5); \n#endif\n transformed.y += pow(abs(sin(uTime * (2.4 + fr * 1.6) + fr * 40. + fc.x * .12)), 1.5) * (.05 + fr * .16) * smoothstep(-.3, .6, sin(uTime * .35 + fr * 6.3 + fc.x * .05)); if (aMat.y < .5) vColor.rgb = color.rgb;',
  },
  flow: {
    color: '{ vec2 q = vUvw.xy; float n = fxN(vec2(q.x * 3.4 + vUvw.z, q.y * .55 + uTime * 1.9)) * .6 + fxN(vec2(q.x * 9., q.y * 1.2 + uTime * 3.1)) * .4; float k = smoothstep(.42, .78, n); diffuseColor.rgb = mix(diffuseColor.rgb * (.86 + n * .25), vec3(.95, 1., 1.), k * .8); gGlow = diffuseColor.rgb * .12; }',
    rough: 'roughnessFactor = .3; metalnessFactor = 0.;',
  },
  pool: {
    color: '{ vec2 q = vUvw.xz * 2.6; float n = sin(q.x + uTime * 1.1 + sin(q.y * 1.3 + uTime * .7)) * sin(q.y * 1.1 - uTime * .9 + sin(q.x * .8)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.92, 1., 1.), smoothstep(.62, .95, n) * .5); }',
    rough: 'roughnessFactor = .12; metalnessFactor = 0.;',
  },
  // A belt keeps its speed in the roughness channel, in tenths of a metre per second.
  belt: {
    color: '{ float v = fract((vUvw.z + abs(vUvw.x) * .7 - uTime * vMat.x * 10.) * .9); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.95, .93, .86), smoothstep(.0, .04, v) * smoothstep(.34, .3, v) * .85); }',
    rough: 'roughnessFactor = .75; metalnessFactor = 0.;',
  },
  swirl: {
    color: '{ vec2 q = vUvw.xy; float r = length(q), a = atan(q.y, q.x), n = fxN(vec2(sin(a) * 2.2, cos(a) * 2.2) + vec2(r * 3.2 - uTime * 1.2, r * 1.6)), w = .5 + .5 * sin(a * 3. + r * 6.5 + uTime * 2.6 + n * 3.); vec3 c = diffuseColor.rgb; diffuseColor.rgb = c * .35; gGlow = mix(c * .55, mix(c, vec3(1.), .55) * 2.1, w * w * (.45 + n)); }',
  },
}

/** Name of the effect a material needs, or null. materials.ts asks while it makes one. */
export const effectOf = (name: string | undefined): string | null => (name !== undefined && name in EFFECTS ? name : null)
/** Adds the effect to a clay shader. Runs after the clay parts are in place. */
export function addEffect(s: { vertexShader: string; fragmentShader: string }, name: string) {
  const e = EFFECTS[name as MotionName]
  if (e.vertex) s.vertexShader = s.vertexShader.replace('attribute vec3 aMat;', 'attribute vec3 aMat; uniform float uTime;').replace('vMat = aMat;', `vMat = aMat;\n{${AT}${e.vertex}}`)
  if (name === 'crowd') s.vertexShader = s.vertexShader.replace('vMat = aMat;', 'vMat = vec3(aMat.x, 0., aMat.z);')
  if (name === 'leaves' || name === 'moss' || name === 'rust') s.fragmentShader = s.fragmentShader.replace('d, uDetail), .4)', 'd, uDetail), .95)')
  if (!e.color) return
  s.fragmentShader = s.fragmentShader.replace('varying vec3 vMat;', `varying vec3 vMat; uniform float uTime;${NOISE}`).replace('totalEmissiveRadiance += uFlash.rgb', 'totalEmissiveRadiance += gGlow;\n  totalEmissiveRadiance += uFlash.rgb')
  if (name === 'lava' || name === 'circuit') s.fragmentShader = s.fragmentShader.replace('gDetail = dot(d, vec3(.333));', `gDetail = dot(d, vec3(.333));\n  ${e.color}`)
  else s.fragmentShader = s.fragmentShader.replace('#ifdef CLAY_TEX\n{', `${e.color}\n#ifdef CLAY_TEX\n{`)
  if (e.rough) s.fragmentShader = s.fragmentShader.replace('float metalnessFactor = vMat.y;', `float metalnessFactor = vMat.y;\n  ${e.rough}`)
}

// ---- Shapes the sets share --------------------------------------------------

/** Colours of real materials, for things that should not follow the theme. */
export const INK = { wood: '#a9713f', plank: '#c08a55', dark: '#6d4a31', stone: '#a5a29b', iron: '#474c58', steel: '#b8bfc9', straw: '#e3b64f', brass: '#d9a441', white: '#f4f0e6', black: '#2c2f38', rubber: '#33363f', leaf: '#5fae4a', water: '#3f9fc0', pane: '#4a6a86', red: '#d9503f', bone: '#ece2cb', paper: '#fbf4e2', gold: '#ffc83d' }

const plateCache = new Map<string, THREE.BufferGeometry>()
/** Flat plate with bevelled edges, facing +Z, its back open. 10 triangles: for windows, doors, signs, tiles and keys. at is the middle of its back. */
export function plate(s: Sculpt, w: number, h: number, depth: number, o: ShapeOptions & { bevel?: number } = {}) {
  const b = Math.min(o.bevel ?? 0.04, w / 3, h / 3), key = `${w},${h},${depth},${b}`
  let g = plateCache.get(key)
  if (!g) {
    const x = w / 2, y = h / 2, i = x - b, j = y - b, pos: number[] = [], nor: number[] = [], idx: number[] = []
    const quad = (n: Vec3, ...p: Vec3[]) => { const k = pos.length / 3; for (const q of p) { pos.push(...q); nor.push(...n) } idx.push(k, k + 1, k + 2, k, k + 2, k + 3) }
    quad([0, 0, 1], [-i, -j, depth], [i, -j, depth], [i, j, depth], [-i, j, depth])
    const l = Math.hypot(b, depth), a = depth / l, c = b / l
    quad([a, 0, c], [i, -j, depth], [x, -y, 0], [x, y, 0], [i, j, depth]); quad([-a, 0, c], [-x, -y, 0], [-i, -j, depth], [-i, j, depth], [-x, y, 0])
    quad([0, a, c], [-i, j, depth], [i, j, depth], [x, y, 0], [-x, y, 0]); quad([0, -a, c], [-x, -y, 0], [x, -y, 0], [i, -j, depth], [-i, -j, depth])
    g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx)
    plateCache.set(key, g)
  }
  return s.geometry(g, { shade: 0, ...o })
}

/** Thin sheet facing +Z, seen from both sides when its surface is cloth, flow or leaf. at is its left bottom corner, or its middle with center. */
export function sheet(s: Sculpt, w: number, h: number, o: ShapeOptions & { center?: boolean; seg?: number } = {}) {
  const n = o.seg ?? 8, g = new THREE.PlaneGeometry(w, h, n, Math.max(1, Math.round((n * h) / w)))
  if (!o.center) g.translate(w / 2, h / 2, 0)
  s.geometry(g, { shade: 0, ...o })
  g.dispose()
  return s
}

const bars = new Map<string, THREE.BufferGeometry>()
/** Plain box of 12 triangles for thin or small things: rails, slats, legs, lines. at is its middle. */
export function bar(s: Sculpt, w: number, h: number, d: number, o: ShapeOptions = {}) {
  const key = `${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)}`
  let g = bars.get(key)
  if (!g) { g = new THREE.BoxGeometry(w, h, d); if (bars.size < 400) bars.set(key, g) }
  return s.geometry(g, o)
}
/** Plain cylinder with hard ends: posts, bolts, handles. at is its middle. */
export const rod = (s: Sculpt, r0: number, r1: number, h: number, o: ShapeOptions & { seg?: number } = {}) => s.cylinder(r0, r1, h, { round: 0, seg: 8, ...o })

/** Any flat outline pushed along Z, with soft edges: gables, gears, stars, hearts, signs. points run around it, at is the middle of the block. */
export function extrude(s: Sculpt, points: readonly (readonly [number, number])[], depth: number, o: ShapeOptions & { bevel?: number; hole?: readonly (readonly [number, number])[] } = {}) {
  const b = Math.min(o.bevel ?? 0.04, depth * 0.45), shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
  if (o.hole) shape.holes.push(new THREE.Path(o.hole.map(([x, y]) => new THREE.Vector2(x, y))))
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - b * 2, steps: 1, curveSegments: 1, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }).translate(0, 0, b - depth / 2)
  s.geometry(g, o)
  g.dispose()
  return s
}
/** Board between two points of the XY plane, long along Z: roofs, slopes, lids. */
export const slab = (s: Sculpt, x0: number, y0: number, x1: number, y1: number, thick: number, depth: number, o: ShapeOptions = {}) => bar(s, Math.hypot(x1 - x0, y1 - y0), thick, depth, { ...o, at: [(x0 + x1) / 2, (y0 + y1) / 2, 0], rot: [0, 0, Math.atan2(y1 - y0, x1 - x0)] })
const blades = new Map<string, THREE.BufferGeometry>()
/** One leaf of 6 triangles growing from at: turn says which way it leans, lean how far (0 straight up), bend how much it droops. */
export function blade(s: Sculpt, len: number, w: number, o: ShapeOptions & { turn?: number; lean?: number; bend?: number } = {}) {
  const bend = o.bend ?? 0.5, key = bend.toFixed(2)
  let g = blades.get(key)
  if (!g) {
    const pos: number[] = [], nor: number[] = [], widths = [0.3, 1, 0.75, 0.05]
    let y = 0, z = 0, a = 0
    for (let i = 0; i < 4; i++) { pos.push(-widths[i]! / 2, y, z, widths[i]! / 2, y, z); nor.push(-0.35, Math.sin(a), -Math.cos(a), 0.35, Math.sin(a), -Math.cos(a)); a += bend * 0.7; y += Math.cos(a) / 3; z += Math.sin(a) / 3 }
    g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex([1, 0, 3, 3, 0, 2, 3, 2, 5, 5, 2, 4, 5, 4, 7, 7, 4, 6])
    blades.set(key, g)
  }
  return s.group({ at: o.at, rot: [0, o.turn ?? 0, 0] }, () => { s.geometry(g, { surface: 'leaf', shade: 0.35, ...o, at: [0, 0, 0], rot: [o.lean ?? 0.4, 0, 0], scale: [w, len, len] }) })
}

/** Tongues of fire. size is the height of the tallest one. */
export function fire(s: Sculpt, size: number, at: Vec3 = [0, 0, 0], o: { color?: ColorLike; core?: ColorLike; spread?: number; tongues?: number } = {}) {
  const spread = (o.spread ?? 0.3) * size
  for (const [i, k] of [1, 0.72, 0.62, 0.55].slice(0, o.tongues ?? 4).entries()) {
    const h = size * k, a = i * 2.2, d = i ? spread : 0
    const drop = (r: number, high: number, color: ColorLike, glow: number, y: number) => s.group({ at: [at[0] + Math.sin(a) * d, at[1] + y, at[2] + Math.cos(a) * d] }, () => s.loft([[0, 0.5], [0.16, 0.95], [0.34, 1], [0.6, 0.62], [0.82, 0.28], [1, 0.05]].map(([t, w]) => ({ at: [Math.sin(t! * 4 + i) * high * 0.05, t! * high, 0] as Vec3, w: w! * r })), { color, glow, surface: 'flame', seg: size < 0.25 ? 5 : 7 }))
    drop(h * 0.27, h, o.color ?? '#ff6f14', 2.4, 0)
    if (i < 2 && size >= 0.25) drop(h * 0.17, h * 0.68, o.core ?? '#ffc545', 3.4, h * 0.02)
  }
  return s
}

// ---- Props ------------------------------------------------------------------

export interface Shape extends Omit<ColliderOptions, 'at'> { at?: Vec3 }

/** Anyone a prop can act on: the player or a mob. */
export interface Body { position: THREE.Vector3; velocity: THREE.Vector3; radius: number; grounded: boolean; dead: boolean; hurt(amount: number, o?: { from?: THREE.Vector3; knock?: number }): boolean; jump?: unknown }

export interface PropOptions extends Place {
  size?: number | Vec3 | [number, number]
  kind?: string | number
  /** Adds a real light where the prop has one. Six in a level at most. */
  light?: boolean
  /** Starts open, raised or switched on. */
  open?: boolean
  /** Opens by itself for anyone within this many metres. */
  auto?: number
  /** Dangerous props: health taken by a touch. 0 only pushes. */
  damage?: number
  /** Push of a touch, in metres per second. */
  knock?: number
  /** Called when the player or a mob touches the active part, at most every half second for each. */
  onTouch?: (who: Body, prop: KitProp) => void
  /** Every other option is listed with its prop in the guide. */
  [option: string]: unknown
}

/** What world.prop() returns. */
export interface KitProp extends Prop {
  readonly position: THREE.Vector3
  readonly options: PropOptions
  /** Moving parts by name, as three.js objects. */
  readonly parts: Record<string, THREE.Object3D>
  readonly isOpen: boolean
  /** Opens, raises or switches on. open(false) closes. */
  open(yes?: boolean): KitProp
  close(): KitProp
  toggle(): KitProp
  /** True while p touches the dangerous or springy part. */
  touches(p: { x: number; y: number; z: number }, pad?: number): boolean
  /** Writes on a scoreboard, billboard or sign. The first line is the biggest. */
  show(...lines: (string | number)[]): KitProp
  /** Puts a picture from ctx.texture() on a board. */
  picture(texture: THREE.Texture | null): KitProp
  /** Redraws a dynamic prop with other options: a crop's stage, a gem's kind, a colour. Its colliders stay as they are. */
  set(options: PropOptions): KitProp
}

interface Part { s: Sculpt; meshes?: { g: THREE.BufferGeometry; name: SurfaceName }[] }
interface PartModel extends Part { name: string; at: Vec3; rot: Vec3; shapes: Shape[] }
interface Zone { size: Vec3; at: Vec3; part?: string }
type StepFn = (dt: number, ctx: Ctx, time: number) => void
interface Model extends Part { name: string; flat: Sculpt; flatPart?: Part; shapes: Shape[]; parts: PartModel[]; zones: Zone[]; live: ((p: LiveProp) => StepFn | void) | null; swing: { seconds: number; pose: (k: number, p: LiveProp) => void } | null; screens: { at: Vec3; rot: Vec3; w: number; h: number; color: ColorLike }[]; lamps: { at: Vec3; color: ColorLike; power: number; range: number }[]; scatter: { s: Sculpt; at: THREE.Matrix4[]; colors: ColorLike[] | null }[]; tris: number; fixed?: boolean }

/** Inside of a KitProp, for the sets. */
export interface LiveProp extends KitProp {
  /** False switches touching off. */
  hot: boolean
  react: ((who: Body, ctx: Ctx) => void) | null
  turn: number; size: number
}

/** Draws one kind of prop. Every set is a list of functions that get one of these. */
export class Pen {
  readonly s = new Sculpt()
  /** For details that need no shadow: windows, markings, thin trim. Halves their cost. */
  readonly flat = new Sculpt()
  readonly rng: Rng
  readonly model: Model
  readonly palette: World['palette']
  constructor(readonly world: World, name: string, readonly o: PropOptions) {
    this.rng = new Rng((o.seed ?? 1) * 137 + 5); this.palette = world.palette
    this.model = { name, s: this.s, flat: this.flat, shapes: [], parts: [], zones: [], live: null, swing: null, screens: [], lamps: [], scatter: [], tris: 0 }
  }
  /** Main colour: what the game asked for, else the given one, else the theme. */
  main(c?: ColorLike) { return this.o.color ?? c ?? this.palette.main }
  trim(c?: ColorLike) { return this.o.trim ?? c ?? this.palette.trim }
  get glow() { return this.palette.glow }
  num(name: string, fallback: number) { const v = this.o[name]; return typeof v === 'number' ? v : fallback }
  /** Option with a few allowed words. */
  pick<T extends string>(name: string, words: readonly T[]): T {
    const v = this.o[name]
    if (v === undefined) return words[0]!
    const w = typeof v === 'number' ? words[((Math.round(v) % words.length) + words.length) % words.length] : words.find((x) => x === v)
    if (!w) throw new Error(`world.prop('${this.model.name}'): ${name} can be ${words.join(', ')}, not ${String(v)}`)
    return w
  }
  /** size as [width, height, depth]. */
  size(w: number, h: number, d: number): Vec3 {
    const z = this.o.size
    if (z === undefined) return [w, h, d]
    if (typeof z === 'number') return [z, (h * z) / w, (d * z) / w]
    return z.length === 3 ? z : [z[0], h, z[1]]
  }
  hit(...shapes: Shape[]) { this.model.shapes.push(...shapes); return this }
  /** Solid box around what was drawn, standing on the ground. */
  solid(w: number, h: number, d: number, at?: Vec3) { return this.hit({ size: [w, h, d], at }) }
  /** A piece that moves on its own around `at`. Its colliders follow. */
  part(name: string, at: Vec3, draw: (s: Sculpt) => void, shapes: Shape[] = [], rot: Vec3 = [0, 0, 0]) { const s = new Sculpt(); draw(s); this.model.parts.push({ name, at, rot, s, shapes }); return this }
  /** Where the prop is dangerous, springy or pressed. Follows a part when named. */
  zone(size: Vec3, at: Vec3 = [0, 0, 0], part?: string) { this.model.zones.push({ size, at, part }); return this }
  /** Called for every placed copy. Return a function to run it each update. */
  live(fn: (p: LiveProp) => StepFn | void) { this.model.live = fn; return this }
  /** The prop opens and closes. pose gets 0 (closed) to 1 (open), eased. */
  swing(seconds: number, pose: (k: number, p: LiveProp) => void) { this.model.swing = { seconds, pose }; return this }
  screen(at: Vec3, w: number, h: number, o: { rot?: Vec3; color?: ColorLike } = {}) { this.model.screens.push({ at, rot: o.rot ?? [0, 0, 0], w, h, color: o.color ?? '#1d2430' }); return this }
  lamp(at: Vec3, power = 12, range = 12, color: ColorLike = this.palette.glow) { this.model.lamps.push({ at, color, power, range }); return this }
  /** Many small copies that belong to the prop, drawn with instancing. */
  many(at: THREE.Matrix4[], draw: (s: Sculpt) => void, colors: ColorLike[] | null = null) { const s = new Sculpt(0.5); draw(s); this.model.scatter.push({ s, at, colors }); return this }
}

type Draw = (p: Pen) => void
const DRAW = new Map<string, Draw>()
/** Adds props under 'set/name'. */
export function kit(set: string, props: Record<string, Draw>) { for (const k in props) DRAW.set(`${set}/${k}`, props[k]!) }
/** Names of all props, for tools and tests. */
export const propNames = () => [...DRAW.keys()]

/** A named place in a site. Spread it into any placing call: world.prop('city/bench', { ...spot }). */
export interface Spot { name: string; at: [number, number, number]; turn: number; /** Width and depth of rooms and lots. */ size?: [number, number] }
export interface Site {
  /** [xMin, zMin, xMax, zMax] for ctx.nav({ area }). */
  area: [number, number, number, number]
  /** Good place and direction for the player to start. */
  spawn: Spot
  /** Clear places all over, for enemies, pickups and rivals. */
  spawns: Spot[]
  doors: Spot[]
  rooms: Spot[]
  /** Straight stretches of road, path, corridor or lane. */
  roads: { from: [number, number, number]; to: [number, number, number]; width: number }[]
  /** Everything else worth finding, by name. */
  spots: Record<string, Spot[]>
  /** Props the game may want to use, by name. */
  props: Record<string, KitProp[]>
  /** True where a new object fits without standing in a wall or on a road. */
  free(x: number, z: number, radius?: number): boolean
}
export interface SiteOptions { size?: number; seed?: number; at?: Vec3; [option: string]: unknown }
type Plan = (b: Builder) => void
const PLANS = new Map<string, Plan>()
export function plan(name: string, fn: Plan) { PLANS.set(name, fn) }
export const siteNames = () => [...PLANS.keys()]

/** Trees for places that need a hundred of them: a third of the triangles of world.tree and one surface each. */
const WILD: Record<'tree' | 'pine' | 'palm' | 'bush' | 'flower' | 'mushroom', (s: Sculpt, rng: Rng, leaf: ColorLike, bark: ColorLike) => void> = {
  tree(s, rng, leaf, bark) {
    s.tube([[0, -0.1, 0], [0.08, 1.2, 0.03], [-0.05, 2.9, 0]], (t) => 0.3 - t * 0.15, { color: bark, seg: 7, steps: 3 }).puff([2.9, 2.4, 2.9], { at: [0, 4, 0], seed: rng.int(1, 99), color: leaf, shade: 0.45, detail: 2 })
    for (let i = 0; i < 3; i++) s.puff([2, 1.6, 2], { at: [Math.sin(i * 2.1 + 0.4) * 1.05, 3.1 + i * 0.22, Math.cos(i * 2.1 + 0.4) * 1.05], seed: rng.int(1, 99), color: shade(leaf, (i - 1) * 0.05), shade: 0.45, detail: 1, lumps: 9 })
  },
  pine(s, _rng, leaf, bark) { rod(s, 0.3, 0.2, 1.9, { at: [0, 0.85, 0], color: bark, seg: 7 }); for (let i = 0; i < 4; i++) { const t = i / 4, r = 1.62 - t * 1.05, y = 1.35 + t * 3.55; s.lathe([[r * 0.55, y - 0.05], [r, y + 0.1], [r * 0.93, y + 0.3], [r * 0.42, y + 1.15], [0.02, y + 1.75]], { color: shade(leaf, -0.08 + i * 0.035), seg: 11, shade: 0.3, rot: [0, i, 0] }) } },
  palm(s, rng, leaf) {
    const x = 1.25
    s.tube([[0, -0.1, 0], [x * 0.2, 1.8, 0], [x * 0.6, 3.9, 0], [x, 5.4, 0]], (t) => 0.29 - t * 0.12, { color: '#a9774c', seg: 7, steps: 6 })
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + rng.range(-0.15, 0.15), l = rng.range(2.3, 2.9), drop = rng.range(0.34, 0.55); s.group({ at: [x, 5.4, 0], rot: [0, a, 0] }, () => s.loft([0, 0.3, 0.62, 0.88, 1].map((t) => ({ at: [0, l * (0.28 * Math.sin(t * 2.2) - drop * t * t), l * t] as Vec3, w: l * 0.16 * Math.sin(Math.PI * Math.min(1, t * 0.88 + 0.13)) + 0.01, d: l * 0.02 })), { color: shade(leaf, (i % 3 - 1) * 0.05), seg: 4, shade: 0.2 })) }
    for (let i = 0; i < 3; i++) s.ball(0.19, { at: [x + Math.sin(i * 2.1) * 0.28, 5.22, Math.cos(i * 2.1) * 0.28], color: '#7a4b2b', seg: 6 })
  },
  bush(s, rng, leaf) { for (let i = 0; i < 3; i++) s.puff(i ? [0.8, 0.62, 0.8] : [1.1, 0.85, 1], { at: [Math.sin(i * 2.4) * (i ? 0.5 : 0), 0.26, Math.cos(i * 2.4) * (i ? 0.5 : 0)], seed: rng.int(1, 99), color: shade(leaf, (i - 1) * 0.05), shade: 0.45, detail: i ? 1 : 2, lumps: 9 }) },
  flower(s, rng, leaf, _bark) { const c = rng.pick(['#ff8fb0', '#ffd257', '#ffffff', '#b79bff']); for (let i = 0; i < 4; i++) { const h = rng.range(0.28, 0.5), x = rng.range(-0.3, 0.3), z = rng.range(-0.3, 0.3); rod(s, 0.016, 0.012, h, { at: [x, h / 2, z], color: leaf, seg: 3 }); for (let k = 0; k < 6; k++) blade(s, 0.13, 0.085, { at: [x, h, z], turn: (k / 6) * TAU, lean: 1.05, bend: 0.1, color: c }); s.ball([0.045, 0.03, 0.045], { at: [x, h + 0.015, z], color: '#ffc23a', seg: 5 }) } },
  mushroom(s, rng) { for (let i = 0; i < 3; i++) { const h = rng.range(0.3, 0.7), at: Vec3 = [rng.range(-0.35, 0.35), 0, rng.range(-0.35, 0.35)]; s.group({ at }, () => { rod(s, h * 0.18, h * 0.13, h, { at: [0, h / 2, 0], color: '#f3e6d2', seg: 7 }); s.lathe([[h * 0.12, h * 0.86], [h * 0.5, h * 0.88], [h * 0.52, h * 0.97], [h * 0.36, h * 1.22], [0, h * 1.31]], { color: '#d9524a', seg: 10 }) }) } },
}

/** Helps a ground plan place things around its middle and remember them. */
export class Builder {
  readonly rng: Rng
  readonly site: Site
  readonly o: [number, number, number]
  readonly p: World['palette']
  constructor(readonly world: World, readonly options: SiteOptions, readonly size: number) {
    this.rng = new Rng((options.seed ?? 1) * 7717 + 11); this.p = world.palette
    this.o = [options.at?.[0] ?? 0, options.at?.[1] ?? 0, options.at?.[2] ?? 0]
    const h = size / 2, [x, , z] = this.o
    this.site = {
      area: [x - h, z - h, x + h, z + h], spawn: { name: 'spawn', at: [x, this.o[1], z], turn: 0 }, spawns: [], doors: [], rooms: [], roads: [], spots: {}, props: {},
      free: (px, pz, radius = 0.6) => { const f = world.physics.fieldAt(px, pz), y = world.physics.groundAt(px, pz, f + 30, radius); return f > -Infinity && y < f + 0.3 && !this.keep.some((k) => px > k[0] - radius && px < k[2] + radius && pz > k[1] - radius && pz < k[3] + radius) },
    }
  }
  /** Rectangles nothing may be scattered on: roads and paths. */
  readonly keep: [number, number, number, number][] = []
  num(name: string, fallback: number) { const v = this.options[name]; return typeof v === 'number' ? v : fallback }
  at(x: number, z: number, y = 0): [number, number, number] { return [x + this.o[0], y + this.o[1], z + this.o[2]] }
  prop(name: string, x: number, z: number, turn = 0, o: PropOptions = {}, y = 0) { return this.world.prop(name, { turn, ...o, at: this.at(x, z, y) }) }
  /** Like prop, and lists it in site.props. */
  keepProp(list: string, name: string, x: number, z: number, turn = 0, o: PropOptions = {}, y = 0) { const p = this.prop(name, x, z, turn, o, y); (this.site.props[list] ??= []).push(p); return p }
  box(x: number, z: number, size: Vec3, o: Omit<Parameters<World['box']>[0], 'size' | 'at'> = {}, y = 0) { return this.world.box({ surface: 'plain', ...o, size, at: this.at(x, z, y) }) }
  spot(list: 'spawns' | 'doors' | 'rooms' | (string & {}), name: string, x: number, z: number, turn = 0, y = 0, size?: [number, number]) {
    const s: Spot = { name, at: this.at(x, z, y), turn }
    if (size) s.size = size
    if (list === 'spawns' || list === 'doors' || list === 'rooms') this.site[list as 'spawns'].push(s); else (this.site.spots[list] ??= []).push(s)
    return s
  }
  spawn(x: number, z: number, turn = 0, y = 0) { this.site.spawn = { name: 'spawn', at: this.at(x, z, y), turn }; return this }
  road(x0: number, z0: number, x1: number, z1: number, width: number, y = 0) { this.site.roads.push({ from: this.at(x0, z0, y), to: this.at(x1, z1, y), width }); this.reserve(Math.min(x0, x1) - (x0 === x1 ? width / 2 : 0), Math.min(z0, z1) - (z0 === z1 ? width / 2 : 0), Math.max(x0, x1) + (x0 === x1 ? width / 2 : 0), Math.max(z0, z1) + (z0 === z1 ? width / 2 : 0)) }
  reserve(x0: number, z0: number, x1: number, z1: number) { this.keep.push([x0 + this.o[0], z0 + this.o[2], x1 + this.o[0], z1 + this.o[2]]) }
  private field: ((x: number, z: number) => number) | null = null
  /** Hilly ground around the middle, wider than the place so its edge is out of sight. */
  land(o: { height: (x: number, z: number) => number; size?: number; detail?: number; surface?: SurfaceName; color?: ColorLike; paint?: (x: number, z: number, y: number, slope: number) => ColorLike | null }) {
    const size = o.size ?? this.size * 1.7, t = this.world.terrain({ surface: 'grass', color: '#79b852', ...o, size, detail: o.detail ?? Math.min(110, size * 0.75), at: this.o })
    this.field = (x, z) => t.height(x + this.o[0], z + this.o[2]) - this.o[1]
    return t
  }
  /** Height of the land at a point, measured from the middle. */
  y(x: number, z: number) { return this.field?.(x, z) ?? 0 }
  // scatter() cuts its area in three, so asking for half as much again gives four big cells instead of sixteen.
  private wide(half: number): [number, number, number, number] { const [x, , z] = this.o, h = half * 1.5; return [x - h, z - h, x + h, z + h] }
  /** Grass around the middle. */
  grass(count: number, half: number, avoid?: (x: number, z: number) => boolean, color?: ColorLike) { const [x, , z] = this.o; return this.world.grass({ count, area: this.wide(half), color, avoid: (px, pz) => Math.abs(px - x) > half || Math.abs(pz - z) > half || !!avoid?.(px - x, pz - z) || !this.site.free(px, pz, 0.3) }) }
  /** scatter around the middle, off everything already placed. */
  scatter(kind: Parameters<World['scatter']>[0], count: number, half: number, o: Partial<Parameters<World['scatter']>[1]> = {}) {
    const [x, , z] = this.o, avoid = o.avoid, wild = typeof kind === 'string' ? WILD[kind as 'tree'] : undefined, leaf = o.color ?? (kind === 'pine' ? shade(this.p.leaf, -0.12) : this.p.leaf)
    return this.world.scatter(wild ? (s, seed) => { s.paint({ surface: 'leaf' }); wild(s, new Rng(seed * 7 + count), leaf, this.p.bark) } : kind, { seed: (this.options.seed ?? 1) * 31 + count, gap: 2.4, variants: 1, collide: wild ? kind === 'tree' || kind === 'pine' || kind === 'palm' : undefined, ...o, count, area: this.wide(half), avoid: (px, pz) => Math.abs(px - x) > half || Math.abs(pz - z) > half || !!avoid?.(px - x, pz - z) || this.keep.some((k) => px > k[0] - 0.8 && px < k[2] + 0.8 && pz > k[1] - 0.8 && pz < k[3] + 0.8) })
  }
}

/** Light comes out of these or through them. */
export const NO_SHADOW: ReadonlySet<string> = new Set(['far', 'glass', 'flame', 'swirl', 'flow', 'pool'])
const NOT_LOOK = new Set(['at', 'turn', 'scale', 'collide', 'dynamic', 'light', 'open', 'auto', 'damage', 'knock', 'onTouch', 'delay', 'every', 'power'])
const V = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), E = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1)
const CELL = 64

interface Entry { p: LiveProp; step: StepFn | null; model: Model; k: number; holder: THREE.Object3D; partHits: { part: THREE.Object3D; c: Collider; shape: Shape }[]; touched: Map<Body, number>; start: boolean }

/** Draws many moving copies of one model at once. It reads where they are when the picture is made, so copies can be moved, hidden and scaled like any other object. */
class Batch extends THREE.Object3D {
  private cap = 0
  constructor(private on: THREE.Object3D[], private looks: { part: Part; shadow: boolean }[]) { super() }
  private grow() {
    this.free(); this.cap = Math.max(16, this.on.length * 2)
    for (const { part, shadow } of this.looks) for (const { g, name } of (part.meshes ??= part.s.surfaces().map((n) => ({ g: part.s.build(n), name: n })))) { const x = new THREE.InstancedMesh(g, surface(name), this.cap); x.castShadow = shadow && !NO_SHADOW.has(name); x.receiveShadow = true; x.frustumCulled = false; x.userData.sharedGeometry = true; this.add(x) }
  }
  override updateMatrixWorld(force?: boolean) {
    const n = this.on.length
    if (n > this.cap) this.grow()
    let moved = false
    const first = this.children[0] as THREE.InstancedMesh | undefined
    if (first) {
      const a = first.instanceMatrix.array
      for (let i = 0; i < n; i++) {
        const o = this.on[i]!
        o.updateWorldMatrix(true, false)
        let seen = true
        for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) { seen = false; break }
        const m = o.matrixWorld.elements
        for (let k = 0; k < 16; k++) { const v = Math.fround(seen ? m[k]! : 0); if (a[i * 16 + k] !== v) { a[i * 16 + k] = v; moved = true } }
      }
      for (const c of this.children as THREE.InstancedMesh[]) { if (c !== first && (moved || c.count !== n)) (c.instanceMatrix.array as Float32Array).set(a.subarray(0, n * 16) as Float32Array); c.count = n; c.visible = n > 0; if (moved) c.instanceMatrix.needsUpdate = true }
    }
    super.updateMatrixWorld(force)
  }
  free() { for (const c of this.children.slice() as THREE.InstancedMesh[]) { c.removeFromParent(); c.dispose() } }
}

/** Owns every prop made with world.prop(). One per world. */
export class Kit {
  private models = new Map<string, Model>()
  private queue = new Map<Model, THREE.Matrix4[]>()
  private live: Entry[] = []
  private texts = new Set<THREE.Texture>()
  private dyn = new Map<Part, { on: THREE.Object3D[]; batch: Batch | null }>()
  private made: THREE.Object3D[] = []
  private clock = 0
  constructor(private world: World) {}

  prop(name: string, o: PropOptions = {}): KitProp {
    const draw = DRAW.get(name)
    if (!draw) { const tail = name.split('/').pop()!, near = propNames().filter((n) => n.includes(tail) || n.startsWith(`${name.split('/')[0]}/`)); throw new Error(`There is no prop '${name}'. ${near.length ? `Did you mean ${near.slice(0, 24).join(', ')}?` : `Sets: ${[...new Set(propNames().map((n) => n.split('/')[0]))].join(', ')}.`}`) }
    return this.put(this.model(name, o), o)
  }
  private model(name: string, o: PropOptions) {
    let key = name
    if (o.every) key += '|timed'
    for (const k of Object.keys(o).sort()) { const v = o[k]; if (NOT_LOOK.has(k) || v === undefined || typeof v === 'function') continue; key += `|${k}:${v instanceof THREE.Color ? v.getHexString() : JSON.stringify(v)}` }
    let model = this.models.get(key)
    if (!model) { const pen = new Pen(this.world, name, o); DRAW.get(name)!(pen); model = pen.model; for (const s of [model.s, model.flat]) for (const n of s.surfaces()) model.tris += s['buckets'].get(n)!.idx.length / 3; this.models.set(key, model) }
    return model
  }

  /** Gives a dynamic prop its looks. From the sixth copy on, all copies of a model are drawn together. */
  private dress(model: Part, holder: THREE.Object3D, looks: { part: Part; shadow: boolean }[], from = 6) {
    let d = this.dyn.get(model)
    if (!d) this.dyn.set(model, (d = { on: [], batch: null }))
    d.on.push(holder)
    if (d.batch) return
    if (d.on.length >= from) {
      for (const h of d.on) h.children.slice().forEach((c) => { if (c.userData.look) c.removeFromParent() })
      d.batch = new Batch(d.on, looks); this.world.scene.add(d.batch)
    } else for (const { part, shadow } of looks) this.meshes(part, holder, shadow)
  }
  private undress(model: Part, holder: THREE.Object3D) {
    const on = this.dyn.get(model)?.on, i = on ? on.indexOf(holder) : -1
    if (i >= 0) { on![i] = on![on!.length - 1]!; on!.pop() }
    holder.children.slice().forEach((c) => { if (c.userData.look) c.removeFromParent() })
  }
  private parts(model: Model) {
    const all: { part: Part; shadow: boolean }[] = [{ part: model, shadow: true }]
    if (!model.flat.empty) all.push({ part: (model.flatPart ??= { s: model.flat }), shadow: false })
    return all
  }

  private meshes(m: Part, into: THREE.Object3D, shadow = true) {
    m.meshes ??= m.s.surfaces().map((name) => ({ g: m.s.build(name), name }))
    for (const { g, name } of m.meshes) {
      const x = new THREE.Mesh(g, surface(name))
      x.castShadow = shadow && !NO_SHADOW.has(name); x.receiveShadow = true; x.userData.sharedGeometry = x.userData.look = true
      into.add(x)
    }
  }

  private put(model: Model, o: PropOptions): KitProp {
    const world = this.world, at = o.at ?? [0, 0, 0], turn = o.turn ?? 0, size = o.scale ?? 1
    if (o.dynamic) o = { ...o }
    const prop = world.piece(model.name, () => {}, model.shapes, o) as unknown as LiveProp
    const place = new THREE.Matrix4().compose(V.set(at[0], at[1], at[2]), Q.setFromAxisAngle(UP, turn), new THREE.Vector3(size, size, size))
    const moves = model.parts.length > 0 || model.screens.length > 0
    let holder: THREE.Object3D
    if (o.dynamic) { holder = prop.object; this.dress(model, holder, this.parts(model), model.parts.length || model.screens.length ? 99 : 6) } else {
      const q = this.queue.get(model); model.fixed = true
      if (q) q.push(place); else this.queue.set(model, [place])
      holder = new THREE.Group()
      if (moves) { place.decompose(holder.position, holder.quaternion, holder.scale); world.scene.add(holder); this.made.push(holder) }
    }
    const e: Entry = { p: prop, step: null, model, k: 0, holder, partHits: [], touched: new Map(), start: !!o.open }
    const parts: Record<string, THREE.Object3D> = {}
    for (const pm of model.parts) {
      const g = new THREE.Group()
      g.position.set(pm.at[0], pm.at[1], pm.at[2]); g.rotation.set(pm.rot[0], pm.rot[1], pm.rot[2])
      holder.add(g); this.dress(pm, g, [{ part: pm, shadow: true }], 4); parts[pm.name] = g
      if (o.collide !== false) for (const shape of pm.shapes) { const c = world.physics.add({ ...shape, at: [0, -999, 0], size: shape.size ? [shape.size[0] * size, shape.size[1] * size, shape.size[2] * size] : undefined, radius: shape.radius ? shape.radius * size : undefined, height: shape.height ? shape.height * size : undefined, owner: prop }); prop.colliders.push(c); e.partHits.push({ part: g, c, shape }) }
    }
    if (o.light) for (const l of model.lamps) { const x = new THREE.PointLight(toColor(l.color), l.power, l.range, 1.7); if (o.dynamic) { x.position.set(...(l.at as [number, number, number])); holder.add(x) } else { x.position.set(...(l.at as [number, number, number])).applyMatrix4(place); world.scene.add(x); this.made.push(x) } }
    for (const m of model.scatter) this.instances(m, place, o.dynamic ? holder : null)
    this.finish(prop, e, parts, at, turn, size, o)
    for (const k in parts) world.onDynamic?.(parts[k]!)
    this.sync(e)
    if (e.step || model.swing || model.zones.length || e.partHits.length) this.live.push(e)
    return prop
  }

  private finish(prop: LiveProp, e: Entry, parts: Record<string, THREE.Object3D>, at: Vec3, turn: number, size: number, o: PropOptions) {
    const { model, holder } = e, move = prop.move.bind(prop), remove = prop.remove.bind(prop)
    let isOpen = !!o.open, canvas: HTMLCanvasElement | null = null, written: THREE.Texture | null = null, shown = ''
    const screens: THREE.Mesh[] = model.screens.map((sc) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(sc.w, sc.h), new THREE.MeshStandardMaterial({ color: toColor(sc.color), roughness: 0.5 }))
      m.position.set(sc.at[0], sc.at[1], sc.at[2]); m.rotation.set(sc.rot[0], sc.rot[1], sc.rot[2]); m.receiveShadow = true; m.userData.ownMaterial = true
      holder.add(m)
      return m
    })
    const wipe = () => { if (written) { this.texts.delete(written); written.dispose() } written = canvas = null }
    const put = (map: THREE.Texture | null, power: number) => { for (const [i, m] of screens.entries()) { const x = m.material as THREE.MeshStandardMaterial; x.map = x.emissiveMap = map; x.color.set(map ? '#ffffff' : toColor(model.screens[i]!.color)); x.emissive.setScalar(map ? power : 0); x.needsUpdate = true } }
    const api: Partial<LiveProp> = {
      parts, options: o, position: new THREE.Vector3(at[0], at[1], at[2]), hot: true, react: null, turn, size,
      open: (yes = true) => { isOpen = yes; return prop }, close: () => { isOpen = false; return prop }, toggle: () => { isOpen = !isOpen; return prop },
      touches: (p, pad = 0.3) => this.inside(e, p.x, p.y, p.z, pad),
      move: (x, y, z, t = prop.turn) => { move(x, y, z, t); prop.position.set(x, y, z); prop.turn = t; this.sync(e); return prop },
      remove: () => { if (o.dynamic) this.undress(e.model, holder); holder.traverse((x) => { if (x instanceof THREE.InstancedMesh) x.dispose() }); remove(); wipe(); const i = this.live.indexOf(e); if (i >= 0) this.live.splice(i, 1); for (const pm of model.parts) { const g = parts[pm.name]!; this.undress(pm, g); g.removeFromParent() } },
      show: (...lines) => {
        if (!screens.length) throw new Error(`${model.name} has nothing to write on`)
        const text = lines.join('\n')
        if (text === shown) return prop
        shown = text
        const sc = model.screens[0]!, W = 512, H = Math.max(64, Math.round((W * sc.h) / sc.w))
        if (!canvas) { canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; const t = (written = new THREE.CanvasTexture(canvas)); this.texts.add(t); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; put(t, 0.9) }
        const g = canvas.getContext('2d')!, n = lines.length, share = (i: number) => (n === 1 ? 1 : i === 0 ? 0.6 : 0.4 / (n - 1))
        g.fillStyle = `#${toColor(sc.color).getHexString()}`; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle'
        let y = H * 0.04
        lines.forEach((l, i) => { const h = H * 0.92 * share(i); g.fillStyle = i ? '#e9edf4' : `#${this.world.palette.glow.getHexString()}`; let px = h * 0.78; const font = () => { g.font = `800 ${px}px ui-rounded, "Segoe UI", system-ui, sans-serif` }; font(); const w = g.measureText(String(l)).width; if (w > W * 0.92) { px *= (W * 0.92) / w; font() } g.fillText(String(l), W / 2, y + h / 2); y += h })
        ;((screens[0]!.material as THREE.MeshStandardMaterial).map as THREE.CanvasTexture).needsUpdate = true
        return prop
      },
      set: (more) => {
        if (!o.dynamic || model.parts.length) throw new Error(`${model.name}: set() needs dynamic: true and a prop without moving parts`)
        Object.assign(o, more)
        const next = this.model(model.name, o)
        if (next !== e.model) { this.undress(e.model, holder); e.model = next; this.dress(next, holder, this.parts(next)) }
        return prop
      },
      picture: (t) => { shown = ''; wipe(); put(t, 0.35); return prop },
    }
    Object.assign(prop, api)
    Object.defineProperty(prop, 'isOpen', { get: () => isOpen })
    Object.assign(e, { reset: () => { isOpen = !!o.open } })
    if (model.swing) { e.k = isOpen ? 1 : 0; model.swing.pose(e.k, prop) }
    e.step = model.live?.(prop) ?? null
  }

  private instances(m: Model['scatter'][number], place: THREE.Matrix4, into: THREE.Object3D | null) {
    for (const name of m.s.surfaces()) {
      const x = new THREE.InstancedMesh(m.s.build(name), surface(name), m.at.length)
      m.at.forEach((k, i) => { x.setMatrixAt(i, into ? k : M.multiplyMatrices(place, k)); if (m.colors) x.setColorAt(i, toColor(m.colors[i % m.colors.length]!)) })
      x.computeBoundingSphere(); x.receiveShadow = true; x.castShadow = false
      if (into) into.add(x); else { this.world.scene.add(x); this.made.push(x) }
    }
  }

  /** Puts the colliders of moving parts where the parts are now. */
  private sync(e: Entry) {
    if (!e.partHits.length) return
    const p = e.p, k = p.size, c = Math.cos(p.turn), n = Math.sin(p.turn)
    for (const h of e.partHits) {
      // Nobody should get stuck behind an open door.
      if (e.model.swing) h.c.enabled = e.k < 0.3
      const a = h.shape.at ?? [0, 0, 0], r = 2 * Math.atan2(h.part.quaternion.y, h.part.quaternion.w), rc = Math.cos(r), rn = Math.sin(r), lx = h.part.position.x + a[0] * rc + a[2] * rn, lz = h.part.position.z - a[0] * rn + a[2] * rc
      h.c.move(p.position.x + (lx * c + lz * n) * k, p.position.y + (h.part.position.y + a[1]) * k, p.position.z + (-lx * n + lz * c) * k, p.turn + r + (h.shape.turn ?? 0))
    }
  }

  private inside(e: Entry, x: number, y: number, z: number, pad: number) {
    const p = e.p, k = p.size, c = Math.cos(p.turn), n = Math.sin(p.turn), dx = (x - p.position.x) / k, dy = (y - p.position.y) / k, dz = (z - p.position.z) / k, w = pad / k
    for (const s of e.model.zones) {
      V.set(dx * c - dz * n, dy, dx * n + dz * c)
      if (s.part) { const o = p.parts[s.part]!; V.sub(o.position).applyQuaternion(Q.copy(o.quaternion).invert()) }
      if (Math.abs(V.x - s.at[0]) < s.size[0] / 2 + w && V.y > s.at[1] - 0.12 && V.y < s.at[1] + s.size[1] && Math.abs(V.z - s.at[2]) < s.size[2] / 2 + w) return true
      // A person is tall: a bar at chest height still hits.
      if (s.part && Math.abs(V.x - s.at[0]) < s.size[0] / 2 + w && V.y < s.at[1] + s.size[1] && V.y + 1.7 / k > s.at[1] && Math.abs(V.z - s.at[2]) < s.size[2] / 2 + w) return true
    }
    return false
  }

  private touch(e: Entry, who: Body, ctx: Ctx) {
    if (who.dead || !this.inside(e, who.position.x, who.position.y, who.position.z, who.radius)) return
    const p = e.p, o = p.options
    if ((e.touched.get(who) ?? -9) > this.clock - 0.5) return
    e.touched.set(who, this.clock)
    if (o.onTouch) o.onTouch(who, p)
    else if (p.react) p.react(who, ctx)
  }

  /** The engine calls this before each update, so riders and victims see the parts where they are. */
  step(dt: number, ctx: Ctx) {
    this.clock += dt
    const playing = ctx.run.active
    const player = ctx.player, mobs = ctx.mobs.list
    for (let i = 0; i < this.live.length; i++) {
      const e = this.live[i]!, p = e.p, sw = e.model.swing
      if (sw) {
        const auto = p.options.auto
        if (auto) { let near = !!player && !player.dead && player.position.distanceToSquared(p.position) < auto * auto; for (let j = 0; !near && j < mobs.length; j++) near = !mobs[j]!.dead && mobs[j]!.position.distanceToSquared(p.position) < auto * auto; if (near !== p.isOpen) p.open(near) }
        const want = p.isOpen ? 1 : 0
        if (e.k !== want) { e.k = approach(e.k, want, dt / sw.seconds); sw.pose(smooth(e.k), p); if (!e.step) this.sync(e) }
      }
      if (e.step) { e.step(dt, ctx, this.clock); this.sync(e) }
      if (playing && p.hot && (p.react || p.options.onTouch) && e.model.zones.length) { if (player) this.touch(e, player as unknown as Body, ctx); for (let j = 0; j < mobs.length; j++) this.touch(e, mobs[j] as unknown as Body, ctx) }
    }
  }

  /** Runs fn as if every door stood open. ctx.nav() uses it, so that closed doors do not cut the walking grid in two. */
  still<T>(fn: () => T): T {
    const shut: Collider[] = []
    for (const e of this.live) for (const h of e.partHits) if (h.c.enabled) { h.c.enabled = false; shut.push(h.c) }
    try { return fn() } finally { for (const c of shut) c.enabled = true }
  }

  /** Doors shut and chests closed again. The engine calls it before every run. */
  reset() { for (const e of this.live) { (e as Entry & { reset?: () => void }).reset?.(); e.touched.clear(); if (e.model.swing) { e.k = e.p.isOpen ? 1 : 0; e.model.swing.pose(e.k, e.p); this.sync(e) } } this.prune() }

  // Games that draw random seeds or sizes in each run would fill the memory.
  private prune() {
    const idle = [...this.models].filter(([, m]) => !m.fixed && [m, ...m.parts].every((p) => !this.dyn.get(p)?.on.length))
    if (idle.length > 64) for (const [key, m] of idle) { this.free(m); this.models.delete(key) }
  }
  private free(m: Model) {
    for (const p of [m, m.flatPart, ...m.parts]) { if (!p) continue; for (const x of p.meshes ?? []) x.g.dispose(); const d = this.dyn.get(p); d?.batch?.free(); d?.batch?.removeFromParent(); this.dyn.delete(p) }
  }

  /** Hands queued copies to the world: many copies become instances, the rest is merged with everything around it. */
  flush() {
    if (!this.queue.size) return
    for (const [model, list] of this.queue) {
      for (const flat of [false, true]) this.lay(model, flat ? (model.flatPart ??= { s: model.flat }) : model, list, !flat)
    }
    this.queue.clear()
  }
  private lay(model: Model, part: Part, list: THREE.Matrix4[], shadow: boolean) {
    if (part.s.empty) return
    if (list.length < 24 || model.tris * list.length < 16000) { for (const m of list) this.world.merge(part.s, m, shadow); return }
    const cells = new Map<string, THREE.Matrix4[]>()
    for (const m of list) { const k = `${Math.floor(m.elements[12]! / CELL + 0.5)},${Math.floor(m.elements[14]! / CELL + 0.5)}`, c = cells.get(k); if (c) c.push(m); else cells.set(k, [m]) }
    part.meshes ??= part.s.surfaces().map((name) => ({ g: part.s.build(name), name }))
    for (const { g, name } of part.meshes) for (const c of cells.values()) {
      const x = new THREE.InstancedMesh(g, surface(name), c.length)
      c.forEach((m, i) => x.setMatrixAt(i, m))
      x.computeBoundingSphere(); x.castShadow = shadow && !NO_SHADOW.has(name); x.receiveShadow = true; x.userData.sharedGeometry = true
      this.world.scene.add(x); this.made.push(x)
    }
  }

  place(name: string, o: SiteOptions = {}): Site {
    const fn = PLANS.get(name)
    if (!fn) throw new Error(`There is no place '${name}'. Use ${siteNames().join(', ')}.`)
    const b = new Builder(this.world, o, o.size ?? SIZES[name] ?? 100)
    fn(b)
    return b.site
  }

  /** Frees everything. world.clear() calls it. */
  clear() {
    this.flush()
    for (const o of this.made) { o.removeFromParent(); o.traverse((x) => { const m = x as THREE.Mesh; if (!m.geometry) return; if (!m.userData.sharedGeometry) m.geometry.dispose(); if (m.userData.ownMaterial) (m.material as THREE.Material).dispose(); if (x instanceof THREE.InstancedMesh) x.dispose() }) }
    for (const m of this.models.values()) this.free(m)
    for (const x of this.texts) x.dispose()
    this.made.length = this.live.length = 0; this.texts.clear(); this.models.clear(); this.dyn.clear()
  }
}

const SIZES: Record<string, number> = { town: 120, farm: 90, dungeon: 72, mansion: 40, space: 100, stadium: 90, island: 110, forest: 100, canyon: 110, rooftops: 90 }

// ---- What touching does -----------------------------------------------------

/** Damage and a push away from the prop. */
export const harm = (damage: number, knock: number) => (p: LiveProp) => {
  p.react = (who) => { const d = typeof p.options.damage === 'number' ? p.options.damage : damage, k = typeof p.options.knock === 'number' ? p.options.knock : knock; if (d > 0) who.hurt(d, { from: p.position, knock: k }); else shove(who, p.position, k) }
}
/** Pushes someone away from a point. */
export function shove(who: Body, from: { x: number; z: number }, speed: number, up = speed * 0.3) {
  const dx = who.position.x - from.x, dz = who.position.z - from.z, l = Math.hypot(dx, dz) || 1
  who.velocity.x = (dx / l) * speed; who.velocity.z = (dz / l) * speed
  launch(who, up)
}
/** Throws someone into the air. */
export function launch(who: Body, up: number) { if (typeof who.jump === 'function') (who.jump as (s: number, x: number, z: number) => void).call(who, up, who.velocity.x, who.velocity.z); else { who.velocity.y = up; who.grounded = false } }

/** Matrix for Pen.many. */
export const spotMatrix = (x: number, y: number, z: number, turn = 0, k = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(E.set(0, turn, 0)), ONE.clone().multiplyScalar(k))
export { clamp, shade, TAU }
