import * as THREE from 'three'
import { shared as engineShared, textureLoads } from '../engine/materials'
import { hint } from '../engine/plain'
import { toColor, type ColorLike, type Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import { realWeather, surfaceKind, unpacked, type RealSurface, type SurfaceKind } from './surface'
import { luck } from './luck'

// Marks on surfaces: bullet holes, cracks, soot, leaks, posters, road paint. All of
// them live in two meshes, one for what belongs to the level and one ring that the
// fight writes into, so a thousand marks cost two draw calls. Big marks bend around
// what is under them by asking the physics.

export type DecalKind =
  | 'bullet' | 'bullet-concrete' | 'bullet-plaster' | 'bullet-brick' | 'bullet-metal' | 'bullet-wood' | 'bullet-glass' | 'bullet-dirt' | 'bullet-snow' | 'bullet-fabric'
  | 'crater' | 'scorch' | 'crack' | 'leak' | 'rust' | 'oil' | 'mud' | 'stain' | 'splash' | 'poster'
  | 'line' | 'zebra' | 'arrow' | 'skid' | 'tread'

export interface DecalOptions {
  kind: DecalKind
  /** Point on the surface. Middle of the mark. For 'leak' and 'rust' the top, for 'line', 'skid' and 'tread' the start. */
  at: Vec3 | THREE.Vector3
  /** Direction the surface faces. Default up. */
  normal?: Vec3 | THREE.Vector3
  /** Metres across. For lines, skids and treads the width, for 'zebra' [across the road, along the road]. */
  size?: number | [number, number]
  /** Turn around the normal, radians. Holes and splashes turn by chance, posters and leaks hang straight. */
  turn?: number
  /** End of a line, a skid or a tread. */
  to?: Vec3 | THREE.Vector3
  /** Or all its points. */
  path?: readonly (Vec3 | THREE.Vector3)[]
  /** Lines only: [length of a dash, length of the gap], metres. */
  dash?: [number, number]
  /** Multiplies the colour. Road paint takes the colour itself. */
  tint?: ColorLike
  /** 0 to 1. */
  alpha?: number
  /** Which picture of the kind, from 0. Default by chance. */
  variant?: number
  /** For 'bullet': what was hit. A kind, a surface name, a material or a mesh. */
  on?: SurfaceKind | RealSurface | THREE.Material | THREE.Object3D
  /** Seconds until it has faded. Default: stays until newer marks need the room. */
  life?: number
  /** true: belongs to the level and is never replaced by newer marks. Default true for everything but holes, craters and soot. */
  keep?: boolean
}

type Cell = readonly [x: number, y: number, w: number, h: number]
interface Look { cells: readonly Cell[]; tint?: [number, number, number]; rough: number; metal?: number; bump?: number; size: number; grow?: number; turn: number; hang?: boolean; strip?: boolean; fight?: boolean; alpha?: number }
const row = (x: number, y: number): Cell[] => [0, 1, 2, 3].map((k) => [x + k * 128, y, 128, 128] as const)
const ANY = Math.PI, PIT: Cell[] = [[768, 768, 128, 128]], PAINT: Cell[] = [[0, 768, 256, 256]]
// tint multiplies the picture in linear light. grow: the picture is this much wider than the mark in it.
const LOOKS: Record<Exclude<DecalKind, 'bullet'>, Look> = {
  'bullet-concrete': { cells: row(0, 512), tint: [0.86, 0.85, 0.82], rough: 0.95, bump: 0.8, size: 0.11, grow: 1.55, turn: ANY, fight: true },
  'bullet-plaster': { cells: row(0, 512), tint: [1, 0.95, 0.84], rough: 0.96, bump: 0.8, size: 0.13, grow: 1.55, turn: ANY, fight: true },
  'bullet-brick': { cells: row(0, 512), tint: [0.6, 0.35, 0.27], rough: 0.96, bump: 0.8, size: 0.11, grow: 1.55, turn: ANY, fight: true },
  'bullet-metal': { cells: row(512, 512), tint: [0.8, 0.8, 0.8], rough: 0.34, metal: 1, bump: 0.7, size: 0.06, grow: 1.9, turn: ANY, fight: true },
  'bullet-wood': { cells: row(0, 640), tint: [0.9, 0.86, 0.8], rough: 0.9, bump: 0.8, size: 0.08, grow: 1.5, turn: 0.12, fight: true },
  'bullet-glass': { cells: row(512, 640), rough: 0.35, bump: 1, size: 0.2, grow: 1.35, turn: ANY, fight: true },
  'bullet-dirt': { cells: PIT, tint: [0.62, 0.5, 0.38], rough: 1, bump: 1, size: 0.13, grow: 1.5, turn: ANY, fight: true },
  'bullet-snow': { cells: PIT, tint: [2.5, 3.1, 4.1], rough: 0.8, bump: 1, size: 0.13, grow: 1.4, turn: ANY, fight: true, alpha: 0.7 },
  'bullet-fabric': { cells: [[896, 768, 128, 128]], tint: [0.5, 0.48, 0.45], rough: 1, bump: 0.6, size: 0.045, grow: 2.4, turn: ANY, fight: true },
  crater: { cells: [[512, 768, 256, 256]], tint: [0.8, 0.79, 0.76], rough: 0.97, bump: 1, size: 0.6, grow: 1.4, turn: ANY, fight: true },
  scorch: { cells: [[512, 256, 256, 256]], rough: 1, bump: 0.35, size: 2.4, turn: ANY, fight: true },
  crack: { cells: [[0, 256, 256, 256]], rough: 1, bump: 1, size: 1.8, turn: ANY },
  leak: { cells: [[256, 256, 256, 256]], rough: 0.9, size: 1.2, turn: 0, hang: true },
  rust: { cells: [[256, 256, 256, 256]], tint: [6.5, 2.8, 1.3], rough: 0.9, size: 0.6, turn: 0, hang: true },
  oil: { cells: [[768, 256, 256, 256]], rough: 0.46, size: 1.1, turn: ANY, alpha: 0.85 },
  mud: { cells: [[768, 256, 256, 256]], tint: [9.5, 7, 5], rough: 0.88, size: 1.2, turn: ANY, alpha: 0.8 },
  stain: { cells: [[768, 896, 128, 128]], tint: [0.22, 0.18, 0.13], rough: 0.95, size: 1.6, turn: ANY, alpha: 0.6 },
  splash: { cells: [[896, 896, 128, 128]], tint: [0.3, 0.24, 0.18], rough: 0.95, size: 0.7, turn: ANY, alpha: 0.8 },
  poster: { cells: [0, 1, 2, 3].map((k) => [k * 256, 0, 256, 256] as const), tint: [2.7, 2.65, 2.5], rough: 0.85, bump: 0.7, size: 0.7, turn: 0.05 },
  line: { cells: PAINT, rough: 0.66, bump: 0.6, size: 0.12, turn: 0, strip: true },
  zebra: { cells: PAINT, rough: 0.66, bump: 0.6, size: 6, turn: 0 },
  arrow: { cells: PAINT, rough: 0.66, bump: 0.6, size: 3.4, turn: 0 },
  skid: { cells: [[256, 768, 128, 256]], rough: 0.8, size: 0.22, turn: 0, strip: true, fight: true, alpha: 0.75 },
  tread: { cells: [[384, 768, 128, 256]], tint: [1.6, 1.15, 0.8], rough: 0.95, bump: 1, size: 0.3, turn: 0, strip: true, alpha: 0.75 },
}
export const DECALS = ['bullet', ...Object.keys(LOOKS)] as DecalKind[]

/** The hole that fits what was hit. */
export function bulletKind(on: DecalOptions['on']): DecalKind | null {
  const name = typeof on === 'string' ? on : on && ((on as THREE.Mesh).isMesh ? ((on as THREE.Mesh).material as THREE.Material) : (on as THREE.Material)).userData?.surface as string | undefined
  if (name === 'brick' || name === 'brick-red') return 'bullet-brick'
  if (name === 'plaster' || name === 'plaster-damaged' || name === 'plaster-stone') return 'bullet-plaster'
  const k = ['concrete', 'metal', 'wood', 'dirt', 'glass', 'fabric', 'flesh', 'water', 'snow'].includes(name ?? '') ? (name as SurfaceKind) : surfaceKind(on as THREE.Material)
  return k === 'flesh' || k === 'water' ? null : `bullet-${k}`
}

// ---- Material ---------------------------------------------------------------

const picture = (file: string, srgb: boolean) => {
  const t = new THREE.Texture(); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8
  const p = unpacked(`/game-assets/real/surface/decals-${file}.webp`).then((i) => { t.image = i; t.needsUpdate = true; loaded.value += 0.5 }, () => console.warn('The decal pictures could not be loaded. No marks are drawn.'))
  textureLoads.add(p); void p.then(() => textureLoads.delete(p))
  return { value: t }
}
const loaded = { value: 0 }
let look: THREE.MeshStandardMaterial | null = null
const PLAIN = /*@__PURE__*/ hint(`
  diffuseColor = vec4( min( texture2D( tInk, vCell ).rgb * vInk.rgb, .92 ), texture2D( tCut, vCell ).b * vInk.a * step( .9, uHere ) * ( vLook.w > 0. ? smoothstep( 0., 2., vLook.w - uNow ) : 1. ) );
  if ( diffuseColor.a < .01 ) discard;`)

function material() {
  if (look) return look
  const u = { tInk: picture('c', true), tCut: picture('m', false), uReal: realWeather, uNow: engineShared.time, uHere: loaded }
  const m = (look = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }))
  m.name = 'decals'
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSide; attribute vec2 aCell; attribute vec4 aInk; attribute vec4 aLook;\nvarying vec3 vSide; varying vec2 vCell; varying vec4 vInk; varying vec4 vLook; varying float vTop;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTop = normal.y; vSide = normalMatrix * aSide; vCell = aCell; vInk = aInk; vLook = aLook;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tInk, tCut; uniform vec4 uReal; uniform float uNow, uHere;\nvarying vec3 vSide; varying vec2 vCell; varying vec4 vInk; varying vec4 vLook; varying float vTop;')
      .replace('#include <map_fragment>', /* glsl */ `
        vec4 cut = texture2D(tCut, vCell); vec3 ink = texture2D(tInk, vCell).rgb; float lum = dot(ink, vec3(.3, .6, .1));
        float cover = cut.b * vInk.a * step(.9, uHere) * (vLook.w > 0. ? smoothstep(0., 2., vLook.w - uNow) : 1.);
        // Snow lies on old paint, but a fresh hole or a skid goes through it.
        if (vLook.w < 0.) cover *= 1. - clamp(uReal.z * 1.5, 0., 1.) * smoothstep(.5, .8, vTop);
        // From far away the pale rim and the dark hole of a shot blur into the colour of the wall. The eye still expects a dark dot.
        float hole = step(5., vLook.z), away = hole * smoothstep(5., 22., max(length(dFdx(vCell)), length(dFdy(vCell))) * 1024.);
        ink *= 1. - away * .75; cover = min(1., cover * (1. + away));
        if (cover < .004) discard;
        // Wet marks are darker and shine, like the wall around them.
        float film = uReal.x * .8;
        diffuseColor = vec4(min(ink * vInk.rgb, .92) * (1. - film * .4), cover);` + PLAIN)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vLook.x * (1. - film * .5) + (vLook.y > 0. ? (1. - smoothstep(.1, .5, lum)) * .5 : 0.), .06, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vLook.y * smoothstep(.06, .3, lum) * (1. - smoothstep(.02, .1, max(ink.r, max(ink.g, ink.b)) - min(ink.r, min(ink.g, ink.b))));')
      .replace('#include <normal_fragment_maps>', 'vec2 lean = (cut.rg * 2. - 1.) * 1.5 * (vLook.z - hole * 10.); vec3 side = normalize(vSide - normal * dot(vSide, normal)); normal = normalize(normal - side * lean.x - cross(normal, side) * lean.y);')
  }
  m.customProgramCacheKey = () => 'real-decals'
  return m
}

// ---- Geometry ---------------------------------------------------------------

// position 3, normal 3, side 3, cell 2, ink 4, look 4
const F = 19, V = F * 4
class Pool {
  readonly mesh: THREE.Mesh
  private g!: THREE.BufferGeometry
  private b!: THREE.InterleavedBuffer
  private who!: Int32Array
  used = 0
  private at = 0
  constructor(public room: number, private ring: boolean) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material())
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = -1; this.mesh.name = ring ? 'decals-fight' : 'decals-level'
    this.make(room)
  }
  private make(room: number) {
    const old = this.b, a = new Float32Array(room * V), index = new Uint32Array(room * 6), who = new Int32Array(room)
    if (old) { a.set(old.array.subarray(0, this.used * V) as Float32Array); who.set(this.who.subarray(0, this.used)) }
    for (let q = 0; q < room; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6)
    const b = new THREE.InterleavedBuffer(a, F).setUsage(this.ring ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage), g = new THREE.BufferGeometry()
    let o = 0
    for (const [n, size] of [['position', 3], ['normal', 3], ['aSide', 3], ['aCell', 2], ['aInk', 4], ['aLook', 4]] as const) { g.setAttribute(n, new THREE.InterleavedBufferAttribute(b, size, o)); o += size }
    g.setIndex(new THREE.BufferAttribute(index, 1)); g.setDrawRange(0, this.used * 6)
    this.g?.dispose(); this.g = g; this.b = b; this.who = who; this.room = room; this.mesh.geometry = g
  }
  /** Copies the quads in `quads` in and forgets the marks they replace. */
  put(count: number, id: number) {
    if (this.ring) { if (this.at + count > this.room) this.at = 0 } else if (this.at + count > this.room) this.make(Math.max(this.room * 2, this.at + count))
    const from = this.at, a = this.b.array as Float32Array, last = this.who[from + count - 1]!
    a.set(count * V === quads.length ? quads : quads.subarray(0, count * V), from * V)
    this.who.fill(id, from, from + count)
    let end = from + count
    // What is left of a mark that was partly written over goes too.
    if (this.ring && last) while (end < this.room && this.who[end] === last) { a.fill(0, end * V, end * V + V); this.who[end++] = 0 }
    this.b.addUpdateRange(from * V, (end - from) * V); this.b.needsUpdate = true
    this.at = from + count; this.used = Math.max(this.used, end)
    this.g.setDrawRange(0, this.used * 6); this.mesh.visible = true
  }
  /** Forgets everything after the first `keep` quads. */
  cut(keep: number) { if (this.used <= keep) return; this.used = this.at = keep; this.who.fill(0, keep); this.g.setDrawRange(0, keep * 6); this.mesh.visible = keep > 0 }
  dispose() { this.g.dispose(); this.mesh.removeFromParent() }
}

let quads = new Float32Array(V * 64), n = 0, serial = 1
const O = new THREE.Vector3(), N = new THREE.Vector3(), T = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3(), E = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color(), ink: [number, number, number, number] = [1, 1, 1, 1], props: [number, number, number, number] = [1, 0, 1, 0]
const vec = (v: Vec3 | THREE.Vector3, out: THREE.Vector3) => (Array.isArray(v) ? out.set(v[0]!, v[1]!, v[2]!) : out.copy(v as THREE.Vector3))
const S = 1024, IN = 1.5
/** Corners of a grid that were found on something: x, y, z, normal, 1 or 0. */
const spots = new Float32Array(17 * 17 * 7), fine = new Float32Array(5 * 5 * 7)
/** Looks for the surface under one corner, x and y from 0 to 1 across the sheet. */
function probe(ctx: Ctx, out: Float32Array, s: number, x: number, y: number, w: number, h: number, deep: number) {
  P.copy(O).addScaledVector(T, (x - 0.5) * w).addScaledVector(B, (y - 0.5) * h).addScaledVector(N, deep)
  const hit = ctx.physics.raycast(P, D, deep * 2), on = hit && hit.normal.dot(N) > 0.45 ? 1 : 0
  if (on) { out[s] = hit!.point.x; out[s + 1] = hit!.point.y; out[s + 2] = hit!.point.z; out[s + 3] = hit!.normal.x; out[s + 4] = hit!.normal.y; out[s + 5] = hit!.normal.z }
  return (out[s + 6] = on)
}

function corner(k: number, u: number, v: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, a: number) {
  const o = n * V + k * F
  quads[o] = x + nx * 0.003; quads[o + 1] = y + ny * 0.003; quads[o + 2] = z + nz * 0.003; quads[o + 3] = nx; quads[o + 4] = ny; quads[o + 5] = nz
  quads[o + 6] = T.x; quads[o + 7] = T.y; quads[o + 8] = T.z; quads[o + 9] = u; quads[o + 10] = v
  quads[o + 11] = ink[0]; quads[o + 12] = ink[1]; quads[o + 13] = ink[2]; quads[o + 14] = ink[3] * a
  quads[o + 15] = props[0]; quads[o + 16] = props[1]; quads[o + 17] = props[2]; quads[o + 18] = props[3]
}
const room = (more: number) => { if ((n + more) * V > quads.length) { const b = new Float32Array(Math.max(quads.length * 2, (n + more) * V)); b.set(quads); quads = b } }

/** A rectangle around O along T and B, laid over what is under it. cu and cv are the corners of the picture. */
function sheet(ctx: Ctx, w: number, h: number, cu0: number, cv0: number, cu1: number, cv1: number, deep: number, step: number, a0 = 1, a1 = 1) {
  const cols = Math.min(16, Math.max(1, Math.ceil(w / step))), rows = Math.min(16, Math.max(1, Math.ceil(h / step))), bent = deep > 0
  let found = 0
  if (bent) {
    D.copy(N).negate()
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) found += probe(ctx, spots, (j * 17 + i) * 7, i / cols, j / rows, w, h, deep)
  }
  room(cols * rows)
  // Nothing solid there: a decoration without a collider. Lay it flat.
  if (!found) {
    for (let k = 0; k < 4; k++) { const i = k === 1 || k === 2 ? 1 : 0, j = k > 1 ? 1 : 0; P.copy(O).addScaledVector(T, (i - 0.5) * w).addScaledVector(B, (j - 0.5) * h); corner(k, i ? cu1 : cu0, j ? cv1 : cv0, P.x, P.y, P.z, N.x, N.y, N.z, j ? a1 : a0) }
    n++
    return
  }
  // Over an edge or a hole the mark is torn off instead of stretched. Returns 0 where nothing was found, 1 when done, 2 at an edge.
  const lay = (list: Float32Array, row: number, i: number, j: number, x0: number, y0: number, x1: number, y1: number) => {
    const q = [j * row + i, j * row + i + 1, (j + 1) * row + i + 1, (j + 1) * row + i] as const, jump = (0.35 * Math.max((x1 - x0) * w, (y1 - y0) * h) + 0.04) * (N.y > 0.7 ? 1.6 : 1)
    let lo = Infinity, hi = -Infinity, hits = 0
    for (const k of q) { const o = k * 7; if (!list[o + 6]) continue; hits++; const d = list[o]! * N.x + list[o + 1]! * N.y + list[o + 2]! * N.z; lo = Math.min(lo, d); hi = Math.max(hi, d) }
    if (!hits) return 0
    if (hits < 4 || hi - lo > jump) return 2
    room(1)
    for (let k = 0; k < 4; k++) { const o = q[k]! * 7, x = k === 1 || k === 2 ? x1 : x0, y = k > 1 ? y1 : y0; corner(k, cu0 + (cu1 - cu0) * x, cv0 + (cv1 - cv0) * y, list[o]!, list[o + 1]!, list[o + 2]!, list[o + 3]!, list[o + 4]!, list[o + 5]!, a0 + (a1 - a0) * y) }
    n++
    return 1
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (lay(spots, 17, i, j, i / cols, j / rows, (i + 1) / cols, (j + 1) / rows) < 2 || !bent) continue
    // An edge runs through here. Four by four smaller pieces follow it closely.
    for (let v = 0; v < 5; v++) for (let u = 0; u < 5; u++) probe(ctx, fine, (v * 5 + u) * 7, (i + u / 4) / cols, (j + v / 4) / rows, w, h, deep)
    for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) lay(fine, 5, u, v, (i + u / 4) / cols, (j + v / 4) / rows, (i + (u + 1) / 4) / cols, (j + (v + 1) / 4) / rows)
  }
}

/** T to the right and B up along the surface, seen from the front. On level ground B points to -Z. */
function basis(turn: number) {
  if (Math.abs(N.y) > 0.8) T.set(1, 0, 0).addScaledVector(N, -N.x).normalize(); else T.crossVectors(UP, N).normalize()
  B.crossVectors(N, T)
  if (turn) { const c = Math.cos(turn), s = Math.sin(turn); P.copy(T).multiplyScalar(c).addScaledVector(B, s); B.multiplyScalar(c).addScaledVector(T, -s); T.copy(P) }
}

// ---- Calls ------------------------------------------------------------------

/** All marks of one game. */
export class Decals {
  readonly level: Pool
  readonly fight: Pool
  private setup = 0
  private noted = false
  constructor(private ctx: Ctx) {
    const touch = ctx.renderer.touch
    this.level = new Pool(512, false); this.fight = new Pool(touch ? 700 : 2400, true)
    ctx.scene.add(this.level.mesh, this.fight.mesh)
  }
  get count() { return this.level.used + this.fight.used }
  add(kind: Exclude<DecalKind, 'bullet'>, o: DecalOptions) {
    const L = LOOKS[kind], ctx = this.ctx
    if (!L) throw new Error(`decal: there is no kind '${String(o.kind)}'. Known: ${DECALS.join(', ')}`)
    if (!this.noted && ctx.run.active) { this.noted = true; this.setup = this.level.used; ctx.run.own({ dispose: () => { this.noted = false; this.fight.cut(0); this.level.cut(this.setup) } }) }
    vec(o.at, O); if (o.normal) vec(o.normal, N).normalize(); else N.copy(UP)
    const [w, h] = typeof o.size === 'object' ? o.size : [o.size ?? L.size, 0], paint = L.cells === PAINT, cell = L.cells[Math.min(L.cells.length - 1, o.variant ?? Math.floor(luck() * L.cells.length))]!
    if (paint) toColor(o.tint ?? '#cfcabc', C).multiplyScalar(1.7); else { if (o.tint !== undefined) toColor(o.tint, C); else C.setRGB(1, 1, 1); if (L.tint) { C.r *= L.tint[0]; C.g *= L.tint[1]; C.b *= L.tint[2] } }
    ink[0] = C.r; ink[1] = C.g; ink[2] = C.b; ink[3] = (o.alpha ?? 1) * (L.alpha ?? 1)
    props[0] = L.rough; props[1] = L.metal ?? 0; props[2] = (L.bump ?? 0) + (kind.startsWith('bullet') && kind !== 'bullet-glass' ? 10 : 0); props[3] = o.life ? engineShared.time.value + o.life : (o.keep ?? !L.fight) ? -1 : 0
    const u0 = (cell[0] + IN) / S, u1 = (cell[0] + cell[2] - IN) / S, v0 = 1 - (cell[1] + cell[3] - IN) / S, v1 = 1 - (cell[1] + IN) / S
    n = 0
    if (L.strip) this.strip(o, w, cell, u0, v0, u1, v1, paint)
    else if (kind === 'zebra') {
      basis(o.turn ?? 0)
      const along = h || 3, bars = Math.max(1, Math.round((w + 0.5) / 1)); E.copy(O)
      for (let i = 0; i < bars; i++) { const u = u0 + (u1 - u0) * luck() * 0.55; O.copy(E).addScaledVector(T, i - (bars - 1) / 2); sheet(ctx, 0.5, along, u, v0, u + (u1 - u0) * 0.45, v1, 0.4, 1.2) }
    } else if (kind === 'arrow') {
      basis(o.turn ?? 0); E.copy(O)
      // Shaft and head of a lane arrow, pointing along B.
      O.copy(E).addScaledVector(B, -w * 0.18); sheet(ctx, w * 0.05, w * 0.64, u0, v0, u0 + (u1 - u0) * 0.1, v1, 0.4, 1.2)
      O.copy(E).addScaledVector(B, w * 0.32); const first = n; sheet(ctx, w * 0.22, w * 0.36, u0, v0, u1, v1, 0.4, 99)
      if (n > first) for (const [k, s] of [[2, -1], [3, 1]] as const) { const q = first * V + k * F; for (let c = 0; c < 3; c++) quads[q + c]! += (c === 0 ? T.x : c === 1 ? T.y : T.z) * w * 0.11 * s }
    } else {
      const turn = o.turn ?? (L.turn === ANY ? luck() * 6.283 : (luck() - 0.5) * 2 * L.turn), big = w * (L.grow ?? 1), tall = (h || w) * (L.grow ?? 1)
      basis(turn)
      if (L.hang) O.addScaledVector(B, -tall / 2)
      // A mirrored picture is another hole for free.
      const flip = !L.hang && kind !== 'poster' && luck() < 0.5, small = big < 0.36 && tall < 0.36
      sheet(ctx, big, tall, flip ? u1 : u0, v0, flip ? u0 : u1, v1, small ? 0 : Math.min(0.6, 0.12 + big * 0.2), Math.max(0.16, big / 15))
    }
    if (n) ((o.keep ?? !(L.fight && ctx.run.active)) ? this.level : this.fight).put(n, serial = (serial % 2e9) + 1)
  }
  private strip(o: DecalOptions, w: number, cell: Cell, u0: number, v0: number, u1: number, v1: number, paint: boolean) {
    const list = o.path ?? (o.to ? [o.at, o.to] : null)
    if (!list || list.length < 2) throw new Error(`decal: a '${o.kind}' needs to: [x, y, z] or a path with two points or more`)
    const long = paint ? 1.2 : (w * cell[3]) / cell[2] * 1.6, dash = o.dash, share = paint ? Math.min(1, w / 1.2) : 1, cu = u0 + (u1 - u0) * Math.min(1 - share, 0.3) * luck(), cw = (u1 - u0) * share
    let total = 0; for (let i = 1; i < list.length; i++) total += vec(list[i - 1]!, P).distanceTo(vec(list[i]!, Q))
    let done = 0, k = 0, left = dash ? dash[0] : Infinity, on = true
    for (let i = 1; i < list.length; i++) {
      vec(list[i - 1]!, E); vec(list[i]!, Q); const len = E.distanceTo(Q); if (len < 1e-4) continue
      const dir = D2.subVectors(Q, E).divideScalar(len)
      T.crossVectors(dir, N).normalize(); B.copy(dir)
      for (let s = 0; s < len - 1e-4;) {
        const d = Math.min(long, len - s, left)
        if (on) {
          // Every second piece is mirrored, so the pattern runs on without a seam.
          O.copy(E).addScaledVector(dir, s + d / 2); const f = d / long, a = k % 2 ? v0 + (v1 - v0) * f : v0, b = k % 2 ? v0 : v0 + (v1 - v0) * f, soft = paint ? 99 : Math.max(0.4, w * 3)
          sheet(this.ctx, w, d, cu, a, cu + cw, b, 0.4, 99, Math.min(1, (done + s) / soft, (total - done - s) / soft + 1e-3), Math.min(1, (done + s + d) / soft, (total - done - s - d) / soft)); k++
        }
        s += d; left -= d
        if (left < 1e-4 && dash) { on = !on; left = on ? dash[0] : dash[1] }
      }
      done += len
    }
  }
  /** Removes the marks of the fight, or everything. */
  clear(all = false) { this.fight.cut(0); if (all) this.level.cut(this.setup = 0) }
  dispose() { this.level.dispose(); this.fight.dispose(); sets.delete(this.ctx) }
}
const D2 = new THREE.Vector3(), sets = new WeakMap<Ctx, Decals>()

/** The marks of this game, for clear() and count. */
export function decals(ctx: Ctx): Decals { let d = sets.get(ctx); if (!d) sets.set(ctx, (d = new Decals(ctx))); return d }

/** Puts a mark on a surface. Holes, craters and soot make room for newer ones, everything else belongs to the level. */
export function decal(ctx: Ctx, o: DecalOptions): void {
  const kind = o.kind === 'bullet' ? bulletKind(o.on) : o.kind
  if (kind) decals(ctx).add(kind as Exclude<DecalKind, 'bullet'>, o)
}

/** Loads the pictures before the first shot. Calling decal in setup does it too. */
export function preloadDecals(ctx: Ctx) { decals(ctx) }
