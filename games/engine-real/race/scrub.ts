import * as THREE from 'three'
import { clamp, lerp, noise, Rng, smooth, TAU, toColor, type ColorLike } from '../../engine/math'
import { loadTexture, shared } from '../../engine/materials'
import type { Ctx } from '../../engine/types'
import { Hook } from '../terrain'
import { SWAY } from '../trees'

// The plants of a windy coast: scrub with small leaves that the salt wind has shorn
// low toward the sea, and pines that lean away from it. All shapes of one size lie in
// one picture of numbers, a row for each, and every plant says which row it is. So
// hundreds of plants of all kinds are one draw call, near, middle and far.

export interface Growing { kind: 'bush' | 'windpine'; x: number; y: number; z: number; size: number; /** Radians. The plant leans to its own +X. */ turn: number; tint: ColorLike; /** Bushes: 0 green, 1 half dead. */ dry?: number }

type P3 = readonly [number, number, number]
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), UP = v3(0, 1, 0), A = v3(0, 0, 0), B = v3(0, 0, 0), C = v3(0, 0, 0), Q = new THREE.Quaternion()
/** Parts of the photos: photo, left, bottom. Each is a quarter. */
const MASTIC = [0, 0, 0] as const, OAK = [0, 0, 0.5] as const, JUNIPER = [1, 0.5, 0.5] as const, TWIGS = [1, 0.5, 0] as const, NEEDLES = [1, 0, 0.5] as const, BARK = 2

/** Corners of a plant: place, normal, picture, and how it moves and is lit. */
class Shoot {
  readonly at: number[] = []; readonly idx: number[] = []
  constructor(readonly r: Rng, readonly tall: number) {}
  get n() { return this.at.length / 12 }
  put(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, photo: number, shade: number, phase: number, flutter: number) { this.at.push(p.x, p.y, p.z, shade, n.x, n.y, n.z, photo + Math.min(0.99, flutter), u, v, phase, clamp(p.y / this.tall)); return this.n - 1 }
  /** A stem. Its corners face outwards. */
  stem(path: readonly P3[], radii: readonly number[], sides: number, shade = 1) {
    let side = v3(0, 0, 1), along = this.r.next() * 3; const n = path.length, first = this.n, around = Math.max(1, Math.round((TAU * radii[0]!) / 0.42))
    for (let i = 0; i < n; i++) {
      const p = path[i]!, q = path[Math.min(n - 1, i + 1)]!, o = path[Math.max(0, i - 1)]!; A.set(q[0] - o[0], q[1] - o[1], q[2] - o[2]).normalize(); B.crossVectors(A, side); if (B.lengthSq() < 1e-4) B.crossVectors(A, v3(1, 0, 0)); B.normalize(); side = v3(0, 0, 0).crossVectors(B, A).normalize(); if (i) along += Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]) / (o === p ? 1 : 1)
      for (let k = 0; k <= sides; k++) { const a = (k / sides) * TAU, c = Math.cos(a), s = Math.sin(a), out = v3(side.x * c + B.x * s, side.y * c + B.y * s, side.z * c + B.z * s); this.put(C.set(p[0], p[1], p[2]).addScaledVector(out, radii[i]!), out, (k / sides) * around, along / 1.7, BARK, shade, 0, 0) }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) { const o = first + i * (sides + 1) + k; this.idx.push(o, o + 1, o + sides + 1, o + 1, o + sides + 2, o + sides + 1) }
  }
  /** A spray of leaves from p along d. heart, crown: middles of the masses it belongs to, which light it as something round. */
  spray(p: THREE.Vector3, d: THREE.Vector3, face: THREE.Vector3, w: number, h: number, part: readonly [number, number, number], o: { shade: number; heart: THREE.Vector3; crown: THREE.Vector3; bend?: number; own?: number }) {
    const e = d.clone().normalize(), s = v3(0, 0, 0).crossVectors(face, e).normalize(), n = v3(0, 0, 0).crossVectors(e, s).normalize(), rows = o.bend ? 2 : 1, at = p.clone(), phase = this.r.next(), flip = this.r.chance(0.5), I = 0.012, first = this.n
    for (let j = 0; j <= rows; j++) {
      for (const c of [-0.5, 0.5]) { A.copy(at).addScaledVector(s, c * w); B.copy(A).sub(o.crown).normalize(); C.copy(A).sub(o.heart).normalize(); const l = v3(0, 0.25, 0).addScaledVector(B, 0.8).addScaledVector(C, 0.45).normalize().lerp(n, (o.own ?? 0.55) * (n.dot(B) < 0 ? -1 : 1)).normalize(); this.put(A.clone(), l, part[1] + I + (flip ? 0.5 - c : 0.5 + c) * (0.5 - 2 * I), part[2] + I + (j / rows) * (0.5 - 2 * I), part[0], o.shade, phase, 0.12 + 0.5 * (j / rows)) }
      at.addScaledVector(e, h / rows); if (o.bend) { Q.setFromAxisAngle(s, o.bend / rows); e.applyQuaternion(Q); n.applyQuaternion(Q) }
    }
    for (let j = 0; j < rows; j++) { const k = first + j * 2; this.idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
  }
}
const curve = (a: P3, b: P3, lift: number, n: number, r: Rng, wob: number): P3[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, w = Math.sin(t * Math.PI) * wob; return [lerp(a[0], b[0], t) + r.range(-w, w), lerp(a[1], b[1], t) + Math.sin(t * Math.PI) * lift + r.range(-w, w) * 0.5, lerp(a[2], b[2], t) + r.range(-w, w)] })
const taper = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n))

/** Looks of scrub. low: height of the crown, open: share of the crown without leaves, dead: sprays of bare twigs. */
const SCRUB = [
  { part: MASTIC, card: 0.29, low: 1, open: 0.12, dead: 0.14 }, { part: OAK, card: 0.31, low: 0.78, open: 0.28, dead: 0.26 }, { part: JUNIPER, card: 0.4, low: 0.92, open: 0.18, dead: 0.14 }, { part: OAK, card: 0.33, low: 1.12, open: 0.24, dead: 0.2 },
  { part: JUNIPER, card: 0.34, low: 0.55, open: 0.14, dead: 0.14 }, { part: MASTIC, card: 0.27, low: 0.7, open: 0.62, dead: 0.8 },
] as const
const PINES = 4
/** level 0 near, 1 middle, 2 far. About a metre in every direction at size 1. */
function scrub(kind: number, level: number): Shoot {
  const k = SCRUB[kind]!, r = new Rng(kind * 71 + 13), g = new Shoot(r, 1.25), crown = v3(0.12, 0.2, 0), lobes: { c: THREE.Vector3; r: number }[] = [], n = 11
  // The wind comes from -X: that side is shorn low and dense, the crown rises to the lee and streams out there.
  const high = (x: number, z: number) => k.low * lerp(0.42, 1.08, smooth((x + 0.95) / 1.55)) * (1 - 0.32 * z * z)
  for (let i = 0; i < n; i++) { const a = i * 2.39996 + r.range(-0.4, 0.4), q = i ? Math.sqrt((i + 0.3) / n) * 0.78 : 0, x = Math.cos(a) * q * 1.12 + 0.1, z = Math.sin(a) * q * r.range(0.8, 1.05), R = r.range(0.24, 0.42), top = high(x, z); lobes.push({ c: v3(x, Math.max(R * 0.45, top - R * 0.8 - (q > 0.55 ? r.range(0, 0.3) * top : 0)), z), r: R }) }
  if (level < 2) for (let i = 0; i < (level ? 4 : 10); i++) { const l = lobes[i % n]!, c = l.c; g.stem(curve([r.range(-0.06, 0.06), -0.12, r.range(-0.06, 0.06)], [c.x * 0.92, c.y + (i > 6 ? 0.2 : 0), c.z * 0.92], 0.04, level ? 2 : 4, r, 0.07), taper(r.range(0.02, 0.034), 0.007, level ? 2 : 4), 3, 0.6) }
  const per = [23, 6, 1][level]!, grow = [1, 1.8, 3.9][level]!
  lobes.forEach((l, i) => {
    const bare = noise(i * 3.7, kind * 5.1, 12) * 0.5 + 0.5 < k.open; if (level === 2 && i > 4) return
    for (let c = 0; c < per; c++) {
      const y = level === 2 ? 0.5 : 1 - (1.35 * (c + r.next())) / per, a = c * 2.39996 + r.range(-0.5, 0.5) + i, q = Math.sqrt(Math.max(0, 1 - y * y)), out = v3(Math.cos(a) * q, y, Math.sin(a) * q), e = r.range(0.3, 1.18), dead = r.chance(bare ? 0.75 : k.dead * 0.5), s = k.card * grow * r.range(0.72, 1.25)
      if (bare && !dead && r.chance(0.6)) continue
      const p = l.c.clone().addScaledVector(out, l.r * e); p.y = Math.max(0.03, p.y); const d = out.clone().multiplyScalar(0.9).add(v3(r.range(-0.35, 0.35) + 0.32, r.range(0.05, 0.75), r.range(-0.5, 0.5))).normalize(), face = v3(r.range(-1, 1), r.range(-0.2, 0.9), r.range(-1, 1)).addScaledVector(out, 0.7), deep = clamp((p.y / high(p.x, p.z) - 0.15) / 0.8), roof = high(p.x, p.z) * 1.12
      // Nothing grows past the line that the wind allows.
      const l1 = Math.min(s, Math.max(s * 0.55, (roof - p.y + s * 0.4) / Math.max(0.2, d.y))); p.addScaledVector(d, -l1 * 0.42)
      g.spray(p, d, face, s, l1, dead && level < 2 ? TWIGS : k.part, { heart: l.c, crown, shade: lerp(0.3, 1.04, smooth(deep)) * lerp(0.66, 1, clamp(e)) * r.range(0.66, 1.2), bend: level === 0 && c % 2 ? r.range(-0.3, 0.5) : 0 })
    }
  })
  // Dead wood looks out on the side of the wind.
  if (level < 2) for (let i = 0, m = Math.round((level ? 3 : 9) * (0.5 + k.dead * 1.6)); i < m; i++) { const a = Math.PI + r.range(-1.7, 1.7), q = r.range(0.45, 0.85), x = Math.cos(a) * q, z = Math.sin(a) * q, d = v3(x * 0.8 + 0.35, r.range(0.35, 1.1), z * 0.8).normalize(); g.spray(v3(x * 0.8, high(x, z) * r.range(0.25, 0.7), z * 0.8), d, v3(r.range(-1, 1), 0.3, r.range(-1, 1)), 0.42, 0.5, TWIGS, { heart: crown, crown, shade: r.range(0.8, 1.15), own: 0.4 }) }
  return g
}
/** A pine that has grown in the wind: a trunk with a bend in it, long limbs, and the needles in loose round puffs on top of them with sky between. */
function pine(kind: number, level: number): Shoot {
  const r = new Rng(kind * 57 + 29), g = new Shoot(r, 6.4), over = r.range(1.7, 3), H = r.range(4.2, 5.1), f1 = r.range(0, 6), sway = r.range(0.1, 0.22), at = (t: number): P3 => [over * t ** 1.6 + sway * Math.sin(t * 6.5 + f1) * smooth(t * 3), lerp(-0.4, H, Math.sin(t * 1.42) / Math.sin(1.42)), 0.42 * Math.sin(t * 4.2 + f1) * t], steps = [11, 6, 3][level]!, trunk = Array.from({ length: steps + 1 }, (_, i) => at(i / steps))
  g.stem(trunk, trunk.map((_, i) => { const t = i / steps; return 0.045 + 0.15 * (1 - t) ** 0.8 + (i === 0 ? 0.13 : 0) }), [12, 6, 3][level]!, 1); const crown = v3(over * 0.75, H - 0.4, 0), puffs: { c: THREE.Vector3; r: number }[] = [], limbs = 9
  for (let i = 0; i < limbs; i++) {
    const t = lerp(0.5, 0.97, (i + r.next() * 0.6) / limbs), from = at(t), a = i * 2.39996 + r.range(-0.5, 0.5), l = lerp(2.5, 1.05, (t - 0.5) / 0.47) * r.range(0.75, 1.2), tip: P3 = [from[0] + Math.cos(a) * l * 0.85 + l * 0.42, from[1] + lerp(0.75, 0.35, t) * l * r.range(0.4, 0.8), from[2] + Math.sin(a) * l], w = 0.045 + 0.13 * (1 - t), limb = curve(from, tip, r.range(-0.12, 0.22), 5, r, 0.17), thin = level ? [limb[0]!, limb[3]!, limb[5]!] : limb
    if (level < 2) g.stem(thin, taper(w * 0.72, 0.014, thin.length - 1), level ? 3 : 6, 0.92); puffs.push({ c: v3(...tip).add(v3(0, 0.12, 0)), r: r.range(0.5, 0.78) })
    // Two forks, each with its own puff.
    for (let f = 0; f < 2; f++) { const o = limb[2 + f]!, b = a + (f ? 0.8 : -0.8) + r.range(-0.3, 0.3), m = l * r.range(0.38, 0.6), e: P3 = [o[0] + Math.cos(b) * m + m * 0.3, o[1] + r.range(0.22, 0.6) * m + 0.12, o[2] + Math.sin(b) * m]; if (level === 0) g.stem(curve(o, e, 0.06, 3, r, 0.08), taper(w * 0.36, 0.009, 3), 4, 0.85); puffs.push({ c: v3(...e).add(v3(0, 0.1, 0)), r: r.range(0.36, 0.62) }) }
  }
  const per = [19, 6, 1][level]!, size = [0.56, 0.9, 1.55][level]!
  for (const p of puffs) for (let c = 0; c < per; c++) {
    const y = 1 - (1.5 * (c + r.next())) / per, a = c * 2.39996 + r.range(-0.4, 0.4), q = Math.sqrt(Math.max(0, 1 - y * y)), out = v3(Math.cos(a) * q, y, Math.sin(a) * q), e = r.range(0.25, 0.8), s = size * r.range(0.78, 1.2), d = out.clone().add(v3(r.range(-0.3, 0.3) + 0.22, r.range(0.05, 0.5), r.range(-0.3, 0.3))).normalize()
    // The needles point away from the middle of the puff, and no two sprays lie in one plane.
    const root = p.c.clone().add(v3(out.x * p.r * e, out.y * p.r * 0.72 * e, out.z * p.r * e)).addScaledVector(d, -s * 0.35), face = v3(r.range(-1, 1), r.range(-0.7, 1), r.range(-1, 1)); g.spray(root, d, face, s * 0.92, s, NEEDLES, { heart: p.c, crown, shade: clamp(lerp(0.36, 1.05, smooth((y + 0.55) / 1.35)) * lerp(0.7, 1.02, smooth((root.y - crown.y + 1.3) / 2))) * r.range(0.84, 1.12), bend: level === 0 && c % 3 === 0 ? r.range(-0.2, 0.4) : 0, own: 0.15 })
  }
  return g
}

// ---- Shapes as a picture of numbers -----------------------------------------

interface Shapes { tex: THREE.DataTexture; geo: THREE.BufferGeometry }
/** One row for each plant, three dots for each corner. All plants use the same list of triangles, shorter ones end in triangles without a surface. */
function pack(list: readonly Shoot[]): Shapes {
  const most = Math.max(...list.map((g) => g.idx.length)), wide = Math.min(4096, most * 3), one = Math.floor(wide / 3), lines = Math.ceil(most / one), data = new Float32Array(one * 3 * lines * list.length * 4)
  list.forEach((g, row) => { for (let i = 0; i < g.idx.length; i++) { const o = ((row * lines + Math.floor(i / one)) * one * 3 + (i % one) * 3) * 4, s = g.idx[i]! * 12; for (let k = 0; k < 12; k++) data[o + k] = g.at[s + k]! } })
  const tex = new THREE.DataTexture(data, one * 3, lines * list.length, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true
  const geo = new THREE.BufferGeometry(), pos = new Float32Array(most * 3); for (let i = 0; i < most; i++) { pos[i * 3] = i % one; pos[i * 3 + 1] = Math.floor(i / one); pos[i * 3 + 2] = lines } geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); /* Without one three.js would shade it flat. */ geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(most * 3), 3, true)); geo.boundingSphere = new THREE.Sphere(v3(0, 0, 0), 1e9)
  return { tex, geo }
}

// ---- Material ---------------------------------------------------------------

const eye = { value: new THREE.Vector3() }
const HEAD = /* glsl */ `
#include <common>
attribute vec2 iPick; varying vec4 vLeaf; varying vec3 vTex; varying float vFar; uniform highp sampler2D tShape; uniform float uTime; uniform vec3 uWind, uEye; uniform vec4 uFade;
${SWAY}
vec3 plAt, plNor; void readPlant(){
  ivec2 o = ivec2(int(position.x + .5) * 3, int(iPick.x + .5) * int(position.z + .5) + int(position.y + .5)); vec4 a = texelFetch(tShape, o, 0), b = texelFetch(tShape, o + ivec2(1, 0), 0), c = texelFetch(tShape, o + ivec2(2, 0), 0);
  vec3 root = instanceMatrix[3].xyz; vFar = distance(root, uEye) / iPick.y; plNor = b.xyz; plAt = a.xyz; vLeaf = vec4(a.w, c.z, floor(b.w), fract(b.w)); vTex = vec3(c.xy, c.w);
  if (vFar < uFade.x - .01 || vFar > uFade.w) { plAt = vec3(0.); return; }
  mat3 m = mat3(instanceMatrix); vec3 w = vec3(dot(m[0].xz, uWind.xy), dot(m[2].xz, uWind.xy), uWind.z); w.xy /= length(m[1]); plAt = swayed(plAt, vec4(c.w, c.z, fract(b.w) * 1.6, 1.), root, 3., uTime, w);
}`
const CUT = /* glsl */ `
{ float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); if (n > smoothstep(uFade.x, uFade.y, vFar) || n < smoothstep(uFade.z, uFade.w, vFar)) discard; }
vec4 leaf; bool bark = vLeaf.z > 1.5; { vec2 tx = dFdx(vTex.xy), ty = dFdy(vTex.xy); if (bark) leaf = vec4(textureGrad(tBark, vTex.xy, tx, ty).rgb, 1.); else { leaf = vLeaf.z < .5 ? textureGrad(tBroad, vTex.xy, tx, ty) : textureGrad(tNeedle, vTex.xy, tx, ty); vec2 d = (abs(tx) + abs(ty)) * 1024.; leaf.a *= 1. + max(0., log2(max(d.x, d.y))) * .13; } }`
const FRAG = /* glsl */ `
#include <common>
varying vec4 vLeaf; varying vec3 vTex; varying float vFar; uniform vec4 uFade; uniform sampler2D tBroad, tNeedle, tBark;`
/** Leaves are matt and thin: little shine, some light through them. */
const LIGHT = /* glsl */ `
float gGlow = 0.;
void RE_Direct_Scrub(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight){
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight); reflectedLight.directSpecular *= .16;
  float back = saturate(dot(-geometryNormal, directLight.direction) * .6 + .4), eye1 = pow(saturate(dot(-geometryViewDir, directLight.direction)), 6.);
  reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3(1.04, 1., .62) * (back * .5 + eye1 * .55) * gGlow * RECIPROCAL_PI;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Scrub`

function material(shape: THREE.Texture, fade: THREE.Vector4, depth = false) {
  const photo = (n: string, repeat = false) => loadTexture(`/game-assets/real/nature/${n}.webp`, { repeat }), m = depth ? new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, alphaTest: 0.42 }) : new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, alphaTest: 0.36, alphaToCoverage: true, roughness: 0.92 })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tShape: { value: shape }, uFade: { value: fade }, uTime: shared.time, uWind: shared.wind, uEye: eye, tBroad: { value: photo('broadleaf') }, tNeedle: { value: photo('conifer') }, tBark: { value: photo('bark-pine', true) } })
    s.vertexShader = s.vertexShader.replace('#include <common>', HEAD).replace('#include <begin_vertex>', depth ? 'readPlant(); vec3 transformed = plAt;' : 'vec3 transformed = plAt;')
    if (!depth) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'readPlant(); vec3 objectNormal = plNor;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAG)
    if (depth) { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `${CUT}\ndiffuseColor.a = leaf.a;`); return }
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
#ifdef USE_INSTANCING_COLOR
#endif
if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > smoothstep(.4, 1.6, length(vViewPosition))) discard;
${CUT}
vec2 ridge = vec2(0.);
if (bark) {
  // Plates of bark with deep furrows: the photo gives the height as well.
  vec2 tx = dFdx(vTex.xy), ty = dFdy(vTex.xy); float h = dot(leaf.rgb, vec3(.4, .5, .1)), near = smoothstep(22., 5., length(vViewPosition)); if (near > 0.) ridge = (vec2(dot(textureGrad(tBark, vTex.xy + vec2(.012, 0.), tx, ty).rgb, vec3(.4, .5, .1)), dot(textureGrad(tBark, vTex.xy + vec2(0., .003), tx, ty).rgb, vec3(.4, .5, .1))) - h) * near;
  diffuseColor.rgb = mix(vec3(h), leaf.rgb, .75) * mix(.3, 1.25, smoothstep(.02, .2, h)) * vec3(1.02, .98, .92) * vLeaf.x * mix(.7, 1., smoothstep(.0, .06, vTex.z));
} else {
  vec3 flatN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); leaf.a *= smoothstep(.06, .42, abs(dot(flatN, normalize(vViewPosition)))); float g = dot(leaf.rgb, vec3(.3, .6, .1)); bool twig = vLeaf.z > .5 && vTex.x > .5 && vTex.y < .5;
  if (twig) diffuseColor.rgb = vec3(g) * vec3(1.05, .98, .88) * vLeaf.x; else diffuseColor.rgb *= mix(vec3(g) * vec3(1.08, 1., .82), leaf.rgb, .3) * mix(.5, 1.5, smoothstep(.02, .2, g)) * vLeaf.x * (.84 + .32 * vLeaf.y);
  diffuseColor.a = leaf.a;
}`)
      // The colour of a plant belongs to its leaves.
      .replace('#include <color_fragment>', '').replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity );\n#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\ndiffuseColor.rgb *= vColor.rgb;\n#endif')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); if (bark && (ridge.x != 0. || ridge.y != 0.)) { vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 tx = dFdx(vTex.xy), ty = dFdy(vTex.xy); vec3 T = normalize(cross(py, normal) * tx.x + cross(normal, px) * ty.x + 1e-7), U = normalize(cross(py, normal) * tx.y + cross(normal, px) * ty.y + 1e-7); normal = normalize(normal - (T * ridge.x + U * ridge.y) * 7.); } vec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LIGHT}`).replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\ngGlow = bark ? 0. : .34 * vLeaf.x;')
      .replace('#include <aomap_fragment>', '#if defined(ENVMAP_TYPE_PMREM) && defined(USE_ENVMAP)\nif (!bark) reflectedLight.indirectDiffuse += rlLight(rlH, -rlN) * rlK * diffuseColor.rgb * vec3(1., 1.05, .6) * .3;\n#endif\nreflectedLight.indirectDiffuse *= .4 + .6 * vLeaf.x; reflectedLight.indirectSpecular *= .12 * vLeaf.x;')
  }
  m.customProgramCacheKey = () => `racescrub${depth ? 1 : 0}`
  return m
}

// ---- Many -------------------------------------------------------------------

const CELL = 40, FARCELL = 320, A1 = new THREE.Color(1.02, 1, 0.94)
/** Metres at which a plant of size 1 changes its shape, by quality. Pines keep theirs longer. */
const NEAR = [6, 8, 17] as const, MID = [21, 28, 56] as const, LAST = [520, 640, 900] as const
/** Metres past which a piece of far land shows none of its plants any more. */
export const plantsEnd = (x: THREE.Object3D, quality: number) => LAST[clamp(Math.round(quality), 0, 2)]! * (x.userData.far as number)
export class Scrub {
  readonly object = new THREE.Group(); readonly count: number; private readonly m: Float32Array; private readonly tint: Float32Array; private readonly row: Uint8Array; private readonly far: Float32Array; private readonly isPine: Uint8Array
  private readonly cells: { x: number; y: number; z: number; r: number; list: number[] }[] = []; private readonly sets: { pine: boolean; level: number; mesh: THREE.InstancedMesh; pick: THREE.InstancedBufferAttribute; n: number; max: number }[] = []; private readonly fades = [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()]; private readonly trash: { dispose(): void }[] = []; private readonly last = v3(1e9, 0, 0); private readonly look = v3(0, 0, 0); private level = -1
  constructor(private readonly ctx: Ctx, plants: readonly Growing[]) {
    const n = (this.count = plants.length), r = new Rng(n + 5), M = new THREE.Matrix4(), col = new THREE.Color(); this.m = new Float32Array(n * 16); this.tint = new Float32Array(n * 3); this.row = new Uint8Array(n); this.far = new Float32Array(n); this.isPine = new Uint8Array(n); const by = new Map<string, number[]>(), wide = new Map<string, number[]>()
    plants.forEach((p, i) => {
      const pine1 = p.kind === 'windpine', w = r.range(0.86, 1.16); M.compose(A.set(p.x, p.y, p.z), Q.setFromAxisAngle(UP, p.turn), B.set(p.size * w, p.size * (2 - w), p.size * r.range(0.86, 1.16))); M.toArray(this.m, i * 16); this.isPine[i] = pine1 ? 1 : 0; this.row[i] = pine1 ? i % PINES : (p.dry ?? 0) > 0.86 ? 5 : [0, 2, 1, 3, 4, 1][Math.floor(r.next() * 6)]!
      this.far[i] = pine1 ? 1.5 * Math.sqrt(p.size) : 0.62 + 0.45 * Math.min(1.4, p.size); col.copy(toColor(p.tint)); col.multiplyScalar(1 / Math.max(0.05, col.r * 0.3 + col.g * 0.6 + col.b * 0.1)); col.lerp(A1, 0.45); const l = r.range(0.72, 1.12) * (pine1 ? 1.05 : 0.95), h = r.range(-0.08, 0.14); this.tint.set([col.r * l * (1 + h), col.g * l, col.b * l * (1 - h)], i * 3)
      for (const [map, c] of [[by, CELL], [wide, FARCELL]] as const) { const k = `${Math.floor(p.x / c)},${Math.floor(p.z / c)}`, q = map.get(k); if (q) q.push(i); else map.set(k, [i]) }
    })
    const box = new THREE.Box3(), ball = (l: readonly number[]) => { box.makeEmpty(); for (const i of l) box.expandByPoint(A.fromArray(this.m, i * 16 + 12)); return box.getBoundingSphere(new THREE.Sphere()) }
    for (const list of by.values()) { const s = ball(list); this.cells.push({ x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius, list }) }
    const mesh = (s: Shapes, fade: THREE.Vector4, max: number, cast: boolean, look = material(s.tex, fade)) => {
      const g = s.geo.clone(), x = new THREE.InstancedMesh(g, look, max), pick = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2); g.setAttribute('iPick', pick); x.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); x.receiveShadow = true; x.castShadow = cast; x.userData.noBounce = true; x.matrixAutoUpdate = false; if (cast) { x.customDepthMaterial = material(s.tex, fade, true); this.trash.push(x.customDepthMaterial) } this.object.add(x); this.trash.push(g, x, look); return { x, pick }
    }
    for (const pine1 of [false, true]) for (const level of [0, 1]) {
      const s = pack(pine1 ? Array.from({ length: PINES }, (_, i) => pine(i, level)) : SCRUB.map((_, i) => scrub(i, level))); this.trash.push(s.tex, s.geo); const max = pine1 ? (level ? 90 : 24) : level ? 900 : 160, { x, pick } = mesh(s, this.fades[level]!, max, true); x.frustumCulled = false; x.name = `${pine1 ? 'pines' : 'scrub'} ${level}`; for (const a of [x.instanceMatrix, x.instanceColor!, pick]) a.setUsage(THREE.DynamicDrawUsage); this.sets.push({ pine: pine1, level, mesh: x, pick, n: 0, max })
    }
    // Far away every plant stands where it is once and for all, and near ones shrink to nothing on the graphics card.
    for (const pine1 of [false, true]) { const s = pack(pine1 ? Array.from({ length: PINES }, (_, i) => pine(i, 2)) : SCRUB.map((_, i) => scrub(i, 2))), look = material(s.tex, this.fades[2]!); this.trash.push(s.tex, s.geo); for (const all of wide.values()) { const list = all.filter((i) => !!this.isPine[i] === pine1); if (!list.length) continue; const { x, pick } = mesh(s, this.fades[2]!, list.length, false, look); list.forEach((i, k) => this.put(x, pick, k, i)); x.boundingSphere = ball(list); x.boundingSphere.radius += 8; x.name = 'far plants'; /* Past this many metres, times the reach of the quality, the last of them is gone. */ x.userData.far = Math.max(...list.map((i) => this.far[i]!)) } }
    this.object.name = 'scrub'; this.object.add(new Hook(() => this.frame())); ctx.scene.add(this.object); this.reach()
  }
  private put(x: THREE.InstancedMesh, pick: THREE.InstancedBufferAttribute, k: number, i: number) { const a = x.instanceMatrix.array as Float32Array, c = x.instanceColor!.array as Float32Array, p = pick.array as Float32Array; for (let j = 0, o = i * 16, q = k * 16; j < 16; j++) a[q + j] = this.m[o + j]!; c[k * 3] = this.tint[i * 3]!; c[k * 3 + 1] = this.tint[i * 3 + 1]!; c[k * 3 + 2] = this.tint[i * 3 + 2]!; p[k * 2] = this.row[i]!; p[k * 2 + 1] = this.far[i]! }
  private reach() { const q = (this.ctx.renderer as unknown as { quality: number }).quality; if (q === this.level) return; this.level = q; const a = NEAR[q as 2]!, b = MID[q as 2]!; this.fades[0]!.set(-2, -1, a * 0.88, a); this.fades[1]!.set(a * 0.88, a, b * 0.9, b); const c = LAST[q as 2]!; this.fades[2]!.set(b * 0.9, b, c * 0.9, c); this.last.set(1e9, 0, 0) }
  private frame() {
    this.reach(); const e = eye.value.setFromMatrixPosition(this.ctx.camera.matrixWorld), f = A.set(0, 0, -1).transformDirection(this.ctx.camera.matrixWorld); if (e.distanceToSquared(this.last) < 2 && f.dot(this.look) > 0.985) return
    this.last.copy(e); this.look.copy(f); const near = NEAR[this.level as 2]!, mid = MID[this.level as 2]!, m = this.m, fx = f.x, fz = f.z; for (const s of this.sets) s.n = 0
    for (const c of this.cells) {
      if (Math.hypot(c.x - e.x, c.y - e.y, c.z - e.z) > c.r + mid * 1.9 + 3) continue
      for (const i of c.list) {
        const o = i * 16 + 12, dx = m[o]! - e.x, dy = m[o + 1]! - e.y, dz = m[o + 2]! - e.z, l = Math.hypot(dx, dy, dz), d = l / this.far[i]!, p = this.isPine[i]!; if (d > mid + 3) continue
        // What stands behind the camera is only there for its shadow, and that is shorter for a bush.
        const back = -(dx * fx + dz * fz); if (back > (p ? 30 : 9)) continue
        for (const s of this.sets) if (s.pine === !!p && (s.level ? d > near * 0.88 - 2.5 : d < near + 2.5) && s.n < s.max) this.put(s.mesh, s.pick, s.n++, i)
      }
    }
    for (const s of this.sets) { const x = s.mesh; x.count = s.n; x.visible = s.n > 0; for (const [t, w] of [[x.instanceMatrix, 16], [x.instanceColor!, 3], [s.pick, 2]] as const) { t.clearUpdateRanges(); t.addUpdateRange(0, s.n * w); t.needsUpdate = true } }
  }
  dispose() { this.object.removeFromParent(); for (const t of this.trash) t.dispose() }
}
