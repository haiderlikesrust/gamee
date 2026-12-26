import * as THREE from 'three'
import { clamp, damp, toColor, type ColorLike } from '../engine/math'
import { shared } from '../engine/materials'
import { cut, hint } from '../engine/plain'
import type { Ctx } from '../engine/types'
import { surface, type RealSurface, type SurfaceOptions } from './surface'
import { Hook } from './terrain'
import { Mirror } from './water'

// A stadium in the evening: stands full of people who jump when something happens, a roof with floodlights around the
// open sky, and a wet floor that mirrors all of it. Looks only, nothing in here decides anything.

// ---- The way around ----------------------------------------------------------------------------

export interface Oval { /** Half the width and half the length, in metres. */ half: readonly [number, number]; /** Radius of the round corners. */ corner: number }
interface Step { x: number; z: number; nx: number; nz: number; s: number }
/** Once around a box with round corners, so many metres outside of it. n points outward. */
function around({ half: [w, l], corner }: Oval, out: number, bend = 12): Step[] {
  const r = corner + out, a = w - corner, b = l - corner, p: Step[] = []
  const side = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => { const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(d / 12)); for (let i = 0; i < n; i++) p.push({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n, nx, nz, s: 0 }) }
  const turn = (cx: number, cz: number, from: number) => { for (let i = 0; i < bend; i++) { const t = from + (i / bend) * (Math.PI / 2); p.push({ x: cx + Math.cos(t) * r, z: cz + Math.sin(t) * r, nx: Math.cos(t), nz: Math.sin(t), s: 0 }) } }
  side(a, l + out, -a, l + out, 0, 1); turn(-a, b, Math.PI / 2); side(-w - out, b, -w - out, -b, -1, 0); turn(-a, -b, Math.PI)
  side(-a, -l - out, a, -l - out, 0, -1); turn(a, -b, Math.PI * 1.5); side(w + out, -b, w + out, b, 1, 0); turn(a, b, 0)
  p.push({ ...p[0]! })
  for (let i = 1; i < p.length; i++) p[i]!.s = p[i - 1]!.s + Math.hypot(p[i]!.x - p[i - 1]!.x, p[i]!.z - p[i - 1]!.z)
  return p
}
/** A profile led around: points [metres outward, height]. */
export function sweep(oval: Oval, profile: readonly (readonly [number, number])[], o: { bend?: number; closed?: boolean } = {}): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], rows = o.closed ? [...profile, profile[0]!] : [...profile]
  for (let i = 0; i < rows.length - 1; i++) {
    const [ao, ay] = rows[i]!, [bo, by] = rows[i + 1]!, l = Math.hypot(bo - ao, by - ay) || 1, no = -(by - ay) / l, ny = (bo - ao) / l, A = around(oval, ao, o.bend), B = around(oval, bo, o.bend), at = pos.length / 3
    A.forEach((p, k) => { const q = B[k]!; pos.push(p.x, ay, p.z, q.x, by, q.z); nor.push(p.nx * no, ny, p.nz * no, q.nx * no, ny, q.nz * no); uv.push(p.s, 0, p.s, l); if (k) { const j = at + k * 2; idx.push(j - 2, j, j - 1, j - 1, j, j + 1) } })
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere(); return g
}

// ---- Stands ----------------------------------------------------------------------------------------

export interface StandsOptions extends Oval {
  /** Rows of seats, height of the first one, and how much a row is higher and farther than the one before. */ rows?: number; from?: number; rise?: number; depth?: number
  /** Share of seats that are taken. */ full?: number
  /** Colours people wear at the two ends, -z and +z. Everybody else comes as he is. */ colors?: readonly [ColorLike, ColorLike]
  /** How much light falls on them, 1 is an evening under floodlights. */ light?: number
  /** Roof with lamps over the outer rows. Default true. */ roof?: boolean
}
const PEOPLE = /* glsl */ `
uniform vec4 uCheer; uniform vec3 uHomeC, uAwayC; uniform float uSTime, uFull, uGlowS; varying vec2 vSeat; varying vec3 vStand; varying vec3 vSW;
float sh1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
/** Colour and cover of whoever sits here. */
vec4 seated(vec2 uv, float row, float end){
  float u = uv.x + mod(row, 2.) * .27, i = floor(u / .54), x = (fract(u / .54) - .5) * .54, px = fwidth(uv.x) / .54, h = sh1(vec2(i, row)), k = sh1(vec2(i + 7.3, row * 1.7));
  float stairs = step(mod(i + row * 0., 34.), 1.5), here = step(h, uFull) * (1. - stairs), wild = clamp(uCheer.x * (1. + end * uCheer.y * .75) * 1.25 - k * .45, 0., 1.);
  // Up from the seat when something happens, everybody a little earlier or later.
  float t = uSTime * (4.6 + k * 2.4) + h * 40., y = uv.y - wild * (.24 + .2 * abs(sin(t))), sway = sin(uSTime * (.7 + k) + h * 30.) * .018 * (1. + wild * 2.);
  x += sway * uv.y;
  vec3 dress = k < .30 ? vec3(.028, .032, .042) : k < .50 ? vec3(.075, .078, .085) : k < .62 ? vec3(.16, .155, .15) : k < .72 ? vec3(.085, .06, .042) : k < .80 ? vec3(.04, .06, .10) : k < .86 ? vec3(.12, .03, .03) : vec3(.30, .30, .29);
  vec3 side = end < 0. ? uHomeC : uAwayC; dress = mix(dress, side * .42, step(1. - .62 * abs(end) * step(.1, abs(end)), sh1(vec2(i * 3.1, row + .5))));
  float hs = fract(h * 57.3); vec3 skin = hs < .3 ? vec3(.42, .27, .19) : hs < .65 ? vec3(.33, .20, .13) : hs < .85 ? vec3(.17, .095, .06) : vec3(.075, .042, .03);
  vec3 mean = mix(dress, skin, .18);
  vec4 far = vec4(mean * (.55 + .5 * smoothstep(.1, 1., uv.y)), here * step(uv.y, 1.02 + wild * .3 + .12 * h));
  //SHORT
  vec2 hp = vec2(x - (k - .5) * .05, (y - 1.05) * .84); float head = min(length(hp * vec2(1.12, .92)) - .1, max(abs(hp.x) - .042, abs(y - .95) - .06)), round_ = clamp((y - .74) / .19, 0., 1.), w = mix(.165, .225, smoothstep(.15, .72, y)) * sqrt(max(0., 1. - round_ * round_)), body = max(abs(x) - w, y - .93);
  float up = smoothstep(.35, .8, wild) * step(.35, fract(k * 9.7)), arm = 9.;
  if (up > 0.) { vec2 q = vec2(abs(x), y), a = vec2(.19, .86), b = vec2(.17 + .06 * sin(t * 1.3), 1.36); vec2 pa = q - a, ba = b - a; arm = length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)) - .042; }
  float d = min(min(head, body), arm), aa = max(px * .3, .004), man = here * (1. - smoothstep(-aa, aa, d));
  vec3 c = head < body && head < arm || arm < min(head, body) && y > 1.2 ? skin * (hp.y > .03 && head < arm ? (hs < .85 ? vec3(.16, .13, .12) : vec3(.3)) : vec3(1.)) : dress;
  c *= .45 + .7 * smoothstep(.1, .9, y) - .42 * smoothstep(.05, .24, abs(x)); if (head < body) c *= .75 + .5 * smoothstep(-.09, .06, hp.y); else c *= 1. - .35 * smoothstep(.025, .0, abs(abs(x) - .145)) * step(y, .72) - .3 * smoothstep(.02, .0, abs(x)) * step(.4, k);
  // The back of an empty seat.
  float seat = (1. - stairs) * (1. - smoothstep(-aa, aa, max(abs(x) - .21, uv.y - .78 + .12 * smoothstep(.12, .21, abs(x))))); vec3 chair = vec3(.03, .034, .042) * (.5 + .7 * uv.y);
  vec4 near = vec4(mix(chair, c, man), max(man, seat));
  // Here and there somebody films it.
  float lamp = step(.984, fract(h * 91.7)) * here * step(.3, sin(uSTime * .23 + k * 50.)) * smoothstep(.055, .02, length(vec2(x - .08, y - .84))); near.rgb += vec3(1.1, 1.25, 1.5) * lamp;
  return mix(near, far, smoothstep(.4, 1.1, px));
}`
const STAND_FRAG = /* glsl */ `
{
  float row = vStand.x, end = vStand.z; vec3 c;
  if (vStand.y > .5) {
    vec4 q = seated(vSeat, row, end); if (q.a < .5) discard; c = q.rgb;
    float bl = step(.9993 - uCheer.z * .0016, sh1(vec2(floor(vSeat.x / .54), row + floor(uSTime * 9.) * .37))) * step(.6, vSeat.y); c += vec3(2.4, 2.6, 3.) * bl * step(vSeat.y, 1.1);
  } else {
    float i = floor((vSeat.x + mod(row, 2.) * .27) / .54), stairs = step(mod(i, 34.), 1.5); c = mix(vec3(.05, .052, .056), vec3(.13, .13, .125), stairs) * (.6 + .4 * sh1(floor(vSW.xz * 2.)));
  }
  // The light of the pitch reaches the lower rows best.
  c *= uGlowS * (1.15 * exp(-row * .045) + .22);
  diffuseColor.rgb = c;
}`
const STAND_PLAIN = /*@__PURE__*/ hint(`
  { float ph = fract(sin(dot(floor(vSeat / vec2(.54, 9.)) + vStand.x * 3.1, vec2(12.9898, 78.233))) * 43758.5453); if (vStand.y > .5 && vSeat.y > .75 + ph * .3) discard; diffuseColor.rgb = vec3(.02 + ph * .07) * uGlowS; }`)

export class Stands {
  readonly object = new THREE.Group()
  private readonly u: Record<string, THREE.IUniform>; private loud = 0; private want = 0; private lean = 0; private readonly hum: number
  /** Where the lamps hang: the same oval farther out, and their height. */
  readonly lamps: { oval: Oval; y: number } | null
  constructor(private readonly ctx: Ctx, o: StandsOptions) {
    const rows = o.rows ?? 26, from = o.from ?? 3, rise = o.rise ?? 0.56, depth = o.depth ?? 0.86, light = o.light ?? 1
    this.hum = 0.1
    const c = (x: ColorLike) => { const k = toColor(x); return new THREE.Vector3(k.r, k.g, k.b) }
    this.u = { uCheer: { value: new THREE.Vector4(0.1, 0, 0, 0) }, uHomeC: { value: c(o.colors?.[0] ?? '#8a8a8a') }, uAwayC: { value: c(o.colors?.[1] ?? '#8a8a8a') }, uSTime: shared.time, uFull: { value: o.full ?? 0.93 }, uGlowS: { value: light } }
    const pos: number[] = [], uv: number[] = [], info: number[] = [], idx: number[] = []
    let y = from
    for (let r = 0; r < rows; r++) {
      const out = r * depth, up = rise * (1 + r * 0.014), quad = (a: Step[], ya: number, b: Step[], yb: number, kind: number, high: number) => {
        const at = pos.length / 3
        a.forEach((p, i) => { const q = b[i]!, e = p.nz * (Math.abs(p.nz) > 0.05 ? 1 : 0); pos.push(p.x, ya, p.z, q.x, yb, q.z); uv.push(p.s, 0, p.s, high); info.push(r, kind, e, r, kind, e); if (i) { const j = at + i * 2; idx.push(j - 2, j - 1, j, j - 1, j + 1, j) } })
      }
      const a = around(o, out), b = around(o, out + depth), m = around(o, out + depth * 0.55)
      quad(a, y - (r ? up : 2.4), a, y, 0, up); quad(a, y, b, y, 0, depth); quad(m, y, m, y + 1.75, 1, 1.75)
      y += rise * (1 + (r + 1) * 0.014)
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aStand', new THREE.Float32BufferAttribute(info, 3)); g.setIndex(idx); g.computeBoundingSphere()
    const people = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
    people.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aStand; attribute vec2 uv; varying vec2 vSeat; varying vec3 vStand; varying vec3 vSW;'.replace('attribute vec2 uv; ', '')).replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeat = uv; vStand = aStand; vSW = position;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${cut(PEOPLE, 'uniform float uGlowS; varying vec2 vSeat; varying vec3 vStand; varying vec3 vSW;')}`).replace('#include <map_fragment>', cut(STAND_FRAG, STAND_PLAIN.replaceAll('//@plain ', '')))
    }
    people.customProgramCacheKey = () => 'stands'
    const crowd = new THREE.Mesh(g, people); crowd.userData.noBounce = true; crowd.name = 'stands'; this.object.add(crowd)
    // A wall behind the last row, and the roof.
    const deep = rows * depth, top = y + 5.6, steel = surface('metal-painted', { tint: '#24272c', wear: 0.2, dirt: 0.3 }), put = (geo: THREE.BufferGeometry, m: THREE.Material) => { const x = new THREE.Mesh(geo, m); x.userData.noBounce = true; this.object.add(x); return x }
    const dark = new THREE.MeshBasicMaterial({ color: '#0b0c0f' })
    put(sweep(o, [[deep, y - 1], [deep, y + 1.1], [deep + 0.3, y + 1.1]]), steel); put(sweep(o, [[deep + 2.6, y - 2], [deep + 2.6, top + 1]]), dark)
    this.lamps = null
    if (o.roof ?? true) {
      const edge = deep * 0.3, oval = { half: [o.half[0] + edge, o.half[1] + edge] as const, corner: o.corner + edge }
      this.lamps = { oval, y: top + 1.2 }
      put(sweep(o, [[deep + 3, top + 0.4], [edge, top + 1.9], [edge, top + 3.4], [deep + 3, top + 2.4]]), dark)
      put(sweep(o, [[edge - 0.06, top + 1.75], [edge - 0.06, top + 3.5]]), steel)
      this.object.add(lampBanks(oval, top + 1.0, 6.4))
      // Trusses under the roof, seen against the lamps.
      const ribs: number[] = [], path = around(o, 0); for (let i = 0; i < path.length - 1; i++) { const p = path[i]!; ribs.push(p.x + p.nx * edge, top + 1.8, p.z + p.nz * edge, p.x + p.nx * (deep + 2.8), top + 0.2, p.z + p.nz * (deep + 2.8), p.x + p.nx * (deep + 2.4), y - 1, p.z + p.nz * (deep + 2.4), p.x + p.nx * (edge + deep * 0.4), top + 1.1, p.z + p.nz * (edge + deep * 0.4)) }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(ribs, 3)); const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#33373d' })); lines.userData.noBounce = true; this.object.add(lines)
    }
    const hook = new Hook(() => this.frame()); this.object.add(hook)
    ctx.scene.add(this.object)
  }
  /** They jump up. how: 0 to 1. side: -1 for those at the end of -z, 1 for +z, 0 for all. */
  cheer(how = 1, side = 0) { this.want = Math.max(this.want, clamp(how)); this.lean = side }
  /** New colours at the two ends. */
  colors(a: ColorLike, b: ColorLike) { const h = toColor(a), w = toColor(b); (this.u.uHomeC!.value as THREE.Vector3).set(h.r, h.g, h.b); (this.u.uAwayC!.value as THREE.Vector3).set(w.r, w.g, w.b) }
  private clock = -1
  private frame() {
    const now = this.ctx.time.real, dt = this.clock < 0 ? 0 : clamp(now - this.clock, 0, 0.1); this.clock = now
    this.loud = damp(this.loud, this.want, this.want > this.loud ? 7 : 0.9, dt); this.want = Math.max(0, this.want - dt * 0.34)
    const v = this.u.uCheer!.value as THREE.Vector4; v.x = this.hum + this.loud * 0.95; v.y = damp(v.y, this.lean, 4, dt); v.z = this.loud
  }
}
export const stands = (ctx: Ctx, o: StandsOptions) => new Stands(ctx, o)

/** Boxes with round lamps in them, all along the edge of the roof, turned to the middle. */
function lampBanks(oval: Oval, y: number, every: number) {
  const path = around(oval, -0.5), all = path.at(-1)!.s, n = Math.round(all / every), box = new THREE.BoxGeometry(3.6, 1.5, 0.5), m = new THREE.MeshBasicMaterial({ color: '#ffffff' })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vBank; varying float vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBank = position.xy; vFace = step(.24, -position.z);')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vBank; varying float vFace;').replace('#include <map_fragment>', 'vec2 lq = vBank / vec2(.6, .5) + vec2(.0, .5); float lens = 1. - smoothstep(.30, .44, length((fract(lq) - .5) * vec2(1.2, 1.))); diffuseColor.rgb = mix(vec3(.012), vec3(1., .985, .95) * 16. * lens + .05, vFace);')
  }
  m.customProgramCacheKey = () => 'lampbank'
  const mesh = new THREE.InstancedMesh(box, m, n), o = new THREE.Object3D()
  for (let i = 0; i < n; i++) { const s = ((i + 0.5) / n) * all; let k = 1; while (k < path.length - 1 && path[k]!.s < s) k++; const a = path[k - 1]!, b = path[k]!, t = (s - a.s) / (b.s - a.s || 1); o.position.set(a.x + (b.x - a.x) * t, y, a.z + (b.z - a.z) * t); o.rotation.order = 'YXZ'; o.rotation.set(-0.62, Math.atan2(a.nx + (b.nx - a.nx) * t, a.nz + (b.nz - a.nz) * t), 0); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix) }
  mesh.userData.noBounce = true; mesh.frustumCulled = false
  return mesh
}

// ---- Wet floor ----------------------------------------------------------------------------------------

export interface WetFloorOptions {
  /** Flat, at height 0. */ geometry: THREE.BufferGeometry
  surface?: RealSurface; look?: SurfaceOptions
  /** 0 dry, so that nothing is drawn twice, 1 water stands on it. Default 0.5. */ wet?: number
  /** GLSL that paints on it. It has `vec2 at` (metres, x and z), and may change `vec3 c` (colour), `float shiny` (0 to 1, how much it mirrors) and `vec3 glow` (light of its own). */ paint?: string
  /** The same in a few cheap lines, for computers without a graphics card: `vec2 at`, `vec3 c`, `vec3 glow`. */ simple?: string
  /** GLSL of `vec3 around(vec3 at, vec3 ray)`: what the floor mirrors where drawing everything twice is too much. */ seen?: string
  /** GLSL functions both may use, and their uniforms. */ head?: string; uniforms?: Record<string, THREE.IUniform>
}
/** A floor after the rain. On fast machines everything is drawn a second time upside down, on others `seen` says what is mirrored. */
export function wetFloor(ctx: Ctx, o: WetFloorOptions): THREE.Mesh {
  const m = surface(o.surface ?? 'asphalt', { ...o.look, own: true }), before = m.onBeforeCompile, mirror = ctx.renderer.quality === 2 && o.wet !== 0 ? new Mirror(ctx, () => 0, 0.5, true) : null
  const u: Record<string, THREE.IUniform> = { ...o.uniforms, tFloor: { value: mirror?.target.texture ?? null }, uFloorM: { value: mirror?.matrix ?? new THREE.Matrix4() }, uFloor: { value: new THREE.Vector4(mirror ? 1 : 0, o.wet ?? 0.5, 0, 0) } }
  const paint = `{ vec2 at = vRP.xz; vec3 c = diffuseColor.rgb, glow = vec3(0.); float shiny = 1.;\n${o.paint ?? ''}\n diffuseColor.rgb = c; fShiny = shiny; fGlow = glow; }`
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r); Object.assign(s.uniforms, u)
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', `uniform sampler2D tFloor; uniform mat4 uFloorM; uniform vec4 uFloor; float fShiny = 1.; vec3 fGlow = vec3(0.);
${o.head ?? ''}
${o.seen ?? 'vec3 around(vec3 at, vec3 ray){ return vec3(0.); }'}
float fNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1., 0.), vec2(127.1, 311.7)), dot(i + vec2(0., 1.), vec2(127.1, 311.7)), dot(i + 1., vec2(127.1, 311.7)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
void main() {`)
      .replace('float roughnessFactor = rR;', `${cut(paint, '')}\n${o.simple ? hint(`{ vec2 at = vRP.xz; vec3 c = diffuseColor.rgb;\n${o.simple}\n diffuseColor.rgb = c; }`) : ''}\nfloat roughnessFactor = rR;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
${cut(`{
  vec3 toEye = normalize(cameraPosition - vRP), ray = vec3(-toEye.x, toEye.y, -toEye.z), seen; float far = length(cameraPosition - vRP), nv = max(toEye.y, .001);
  float low = fNoise(vRP.xz * .16) * .6 + fNoise(vRP.xz * .43 + 7.) * .4, pool = smoothstep(.62 - uFloor.y * .42, .74 - uFloor.y * .34, low);
  vec2 wave = (vec2(fNoise(vRP.xz * 1.9), fNoise(vRP.xz * 1.9 + 31.)) - .5) * .034 + (vec2(fNoise(vRP.xz * 9.), fNoise(vRP.zx * 9.)) - .5) * .06 * (1. - pool) / (1. + far * .04);
  if (uFloor.x > .5) {
    vec4 q = uFloorM * vec4(vRP, 1.); vec2 k = q.xy / q.w + wave * vec2(.12, .4) * min(1., 12. / far); float lod = mix(4., 1.4, pool), st = mix(.042, .011, pool) * min(1., .35 + 10. / far), sum = 0.; seen = vec3(0.);
    // Wet ground draws every light out into a long streak toward the eye.
    for (int i = -8; i <= 8; i++) { float x = float(i), w = exp(-x * x * .034); seen += textureLod(tFloor, clamp(k + vec2(0., st * x), .002, .998), lod).rgb * w; sum += w; }
    seen /= sum;
  } else seen = around(vRP, normalize(ray + vec3(wave.x, 0., wave.y) * .7));
  float f = .02 + .98 * pow(1. - nv, 5.), film = mix(.34 + .3 * uFloor.y, 1., pool) * fShiny;
  reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular * .5, seen, clamp(f * film + .035 * film, 0., 1.));
  reflectedLight.directSpecular *= .55; totalEmissiveRadiance += fGlow;
}`, '')}`)
  }
  m.customProgramCacheKey = () => `wetfloor${(o.paint ?? '').length}.${(o.seen ?? '').length}`
  const mesh = new THREE.Mesh(o.geometry, m); mesh.receiveShadow = true; mesh.userData.noMirror = true; mesh.name = 'floor'
  if (mirror) mesh.add(new Hook(() => { if (!mirror.busy) mirror.draw() }))
  ctx.scene.add(mesh)
  return mesh
}
