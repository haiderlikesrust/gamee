import * as THREE from 'three'
import { clamp, lerp, Rng, TAU } from '../../engine/math'
import { shared } from '../../engine/materials'
import { plain } from '../../engine/plain'
import type { Ctx } from '../../engine/types'
import { onBake, sharedUniforms } from '../surface'
import { glOf, lay, many, photograph, shotMaterial, slip, type GL, type Lies, type Thing } from './floor'
import { Batch, leafMaterial, onlyShadow, placed, Shape, Sight, sprayTiles } from './grove'
import type { Growing, Wood } from './land'

// What grows low: ferns whose fronds carry real leaflets near the eye, tufts of autumn grass in the
// clearings, bilberry under the spruces. The pictures on them are taken while the game loads.

type Rect = readonly [x: number, y: number, w: number, h: number]
/** Places in the picture, four units a side. */
const AT = { frond: [0, 3, 4, 1], pinna: [0, 2.5, 2, 0.5], tuftA: [0, 1.25, 1.25, 1.2], tuftB: [1.3, 1.25, 1.25, 1.2], straw: [2.6, 1.25, 1.35, 1.2], berry: [0, 0, 1.2, 1.2], berryB: [1.3, 0, 1.2, 1.2] } satisfies Record<string, Rect>
/** A leaflet of a fern with its own small lobes. */
const PINNA = /* glsl */ `float w = pow(1. - vP.y, .62) * .96 * smoothstep(0., .03, vP.y), x = abs(vP.x), t = vP.y * 15. - x * .9, l = abs(fract(t) - .5) * 2., tooth = 1. - pow(x / max(w, .01), 3.) * .55; a = max(step(x, w) * step(l, max(.0, tooth) * .93), step(x, .035)); float rib = smoothstep(.1, .02, x) + smoothstep(.25, 0., abs(l)) * .35;
c = mix(vec3(.020, .040, .013), vec3(.056, .083, .026), clamp(vPaint.x + (1. - x / max(w, .02)) * .25, 0., 1.)) * (.8 + .4 * lfN(vP * vec2(4., 30.) + vPaint.z * 40.)) * vPaint.w; c = mix(c, vec3(.12, .13, .045), clamp(rib, 0., 1.) * .5); n = normalize(n + vec3(vP.x * .4, (fract(t) - .5) * .7, 0.)); rough = .55;`
const BLADE = /* glsl */ `float w = pow(1. - vP.y, .7); a = step(abs(vP.x), w); float dry = smoothstep(.2, .8, vPaint.x + (vP.y - .5) * .7); c = mix(vec3(.052, .078, .020), vec3(.30, .235, .115), dry) * (.75 + .5 * lfN(vP * vec2(5., 3.) + vPaint.z * 30.)) * vPaint.w * mix(mix(.35, 1., smoothstep(0., .5, vP.y)), 1., vPaint.y); n = normalize(n + vec3(vP.x * .5, 0., 0.)); rough = .6;`
const STEM = /* glsl */ `a = 1.; c = mix(vec3(.05, .035, .02), vec3(.12, .10, .04), vPaint.x) * vPaint.w; n = normalize(vec3(vP.x, 0., 1.));`
const SMALL = /* glsl */ `float rib; vec4 l = leaf(vP, 2., vPaint.z, vPaint.x, rib); c = l.rgb * vPaint.w; a = l.a; rough = .5; n = normalize(n + vec3(vP.x * rib * .2, 0., 0.));`
export const lowTiles = { tSC: { value: null as THREE.Texture | null }, tSM: { value: null as THREE.Texture | null } }
let shot: THREE.WebGLRenderTarget | null = null
function shoot(gl: GL, px: number) {
  const r = new Rng(311), pinnae: Thing[] = [], blades: Thing[] = [], stems: Thing[] = [], small: Thing[] = []; let z = 0
  const dir = (a: number) => a - Math.PI / 2, put = (to: Thing[], x: number, y: number, a: number, w: number, l: number, light: number, tone = 1, lean = 0, roll = 0, part = 0) => to.push({ at: lay(x, y, (z += 0.0003), dir(a), [w, l, 1], lean, roll), paint: [light, part, r.next(), tone] })
  { const [x, y, w, h] = AT.frond; put(stems, x, y + h / 2, 0, 0.022, w * 0.97, 0.6); const n = 34; for (let i = n - 1; i >= 0; i--) for (const s of [-1, 1]) { const t = (i + 0.5 + s * 0.12) / n, l = pinnaLong(t) * 0.485, a = s * lerp(1.42, 0.95, t); put(pinnae, x + 0.04 + t * (w - 0.1), y + h / 2, a + r.range(-0.05, 0.05), l * 0.27 + 0.02, l, r.range(0.15, 0.6), lerp(0.85, 1.1, t)) } }
  { const [x, y, w, h] = AT.pinna; put(pinnae, x + 0.01, y + h / 2, 0, h * 0.96, w * 0.98, 0.4) }
  for (const [rect, dry] of [[AT.tuftA, 0.12], [AT.tuftB, 0.45], [AT.straw, 0.95]] as const) { const [x, y, w, h] = rect; for (let i = 0; i < 120; i++) { const u = r.range(-1, 1), a = Math.PI / 2 - u * 0.34 + r.range(-0.2, 0.2), l = h * r.range(0.3, 0.95) * (1 - 0.3 * u * u); let px0 = x + w / 2 + u * w * 0.36, py = y + 0.005, b = a; const w0 = r.range(0.008, 0.017), light = clamp(dry + r.range(-0.35, 0.35)); for (let k = 0; k < 2; k++) { put(blades, px0, py, b, w0 * (k ? 0.9 : 1), l * (k ? 0.5 : 0.62), light, r.range(0.75, 1.15), 0, 0, k); px0 += Math.cos(b) * l * 0.5; py += Math.sin(b) * l * 0.5; b -= u * r.range(0.1, 0.5) } } }
  for (const rect of [AT.berry, AT.berryB]) { const [x, y, w, h] = rect; for (let i = 0; i < 17; i++) { const u = r.range(-1, 1); let a = Math.PI / 2 - u * 0.3, X = x + w / 2 + u * Math.abs(u) ** 0.3 * w * 0.3, Y = y; for (let k = 0; k < 6; k++) { const l = h * r.range(0.11, 0.17) * (1 - 0.35 * u * u); put(stems, X, Y, a, 0.009, l * 1.05, 0.2); X += Math.cos(a) * l; Y += Math.sin(a) * l; a += r.range(-0.4, 0.4); for (let e = 0; e < (k ? 13 : 3); e++) { const s = e % 2 ? 1 : -1, b = a + s * r.range(0.5, 1.4), d = r.range(0.0, 0.09); put(small, X + Math.cos(b) * d, Y + Math.sin(b) * d, b, 0.045 * r.range(0.8, 1.15), 0.045 * r.range(0.8, 1.15), clamp((r.chance(0.07) ? 0.62 : 0.05) + r.range(-0.05, 0.1)), lerp(0.4, 0.95, k / 5), r.range(-0.6, 0.6), r.range(-0.6, 0.6)) } } } }
  shot?.dispose(); shot = photograph(gl, [many(slip(1, 1), shotMaterial(STEM, 1), stems), many(slip(1, 1), shotMaterial(PINNA, 1), pinnae), many(slip(1, 3), shotMaterial(BLADE, 1), blades), many(slip(1, 1), shotMaterial(SMALL, 1), small)], px, px, [0, 4, 0, 4]); for (const t of shot.textures) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4 }
  lowTiles.tSC.value = shot.textures[0]!; lowTiles.tSM.value = shot.textures[1]!
}
/** Length of the leaflets along a frond, 1 at the longest. */
const pinnaLong = (t: number) => Math.min(1, 0.42 + t * 2.4) * Math.max(0, 1 - t) ** 0.72 * 1.12 + 0.015
const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3(), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)
const uvOf = (r: Rect, u: number, v: number): [number, number] => [(r[0] + 0.01 + u * (r[2] - 0.02)) / 4, (r[1] + 0.005 + v * (r[3] - 0.01)) / 4]

/** 2: leaflets with teeth, 1: solid leaflets, so that nothing shines through further off, 0: a few cards. */
function fern(v: number, level: 0 | 1 | 2) {
  const S = new Shape(), r = new Rng(v * 71 + 5), fronds = [6, 9, 10][level]!, turn = r.next() * TAU
  for (let f = 0; f < fronds; f++) {
    const yaw = turn + (f / fronds) * TAU + r.range(-0.25, 0.25), long = r.range(0.62, 1.05), rise = r.range(0.85, 1.3), bow = r.range(1.1, 1.75), roll = r.range(-0.35, 0.35), side = r.range(-0.35, 0.35), phase = r.next(), tone = r.range(0.75, 1.08), n = [3, 8, 20][level]!, pts: THREE.Vector3[] = [], p = new THREE.Vector3(Math.sin(yaw) * 0.03, 0, Math.cos(yaw) * 0.03); let up = rise, a = yaw
    for (let i = 0; i <= n; i++) { pts.push(p.clone()); up -= (bow / n) * (0.5 + i / n); a += side / n; p.add(A.set(Math.sin(a) * Math.cos(up), Math.sin(up), Math.cos(a) * Math.cos(up)).multiplyScalar(long / n)) }
    const frame = (i: number) => { D.copy(pts[Math.min(n, i + 1)]!).sub(pts[Math.max(0, i - 1)]!).normalize(); A.crossVectors(D, UP).normalize(); A.applyAxisAngle(D, roll); B.crossVectors(A, D).normalize() }
    // Shade gathers in the heart of the plant.
    const shade = (t: number) => tone * lerp(0.3, 1, Math.min(1, t * 1.7))
    if (!level) {
      const cols = 1, half = 0.5 * long * 0.25, base = S.pos.length / 3
      for (let i = 0; i <= n; i++) { frame(i); const t = i / n; for (let c = 0; c <= cols; c++) { const s = (c / cols) * 2 - 1, [x, y] = uvOf(AT.frond, 0.02 + 0.98 * t, c / cols); P.copy(pts[i]!).addScaledVector(A, s * half * 2).addScaledVector(B, 0); S.vert(P, N.copy(B).addScaledVector(A, s * 0.3).lerp(UP, 0.3).normalize(), x, y, 0.75, 0.25 + 0.75 * t, phase, shade(t)) } }
      const w = cols + 1; for (let i = 0; i < n; i++) for (let c = 0; c < cols; c++) S.quad(base + i * w + c, base + i * w + c + 1, base + (i + 1) * w + c + 1, base + (i + 1) * w + c); continue
    }
    const base = S.pos.length / 3, st = AT.frond; for (let i = 0; i <= n; i += 2) { frame(i); const w = (level > 1 ? 0.0045 : 0.0065) * (1.25 - i / n), [x, y] = uvOf(st, 0.01 + 0.0005 * i, 0.5); for (const s of [-1, 1]) S.vert(P.copy(pts[i]!).addScaledVector(A, s * w), N.copy(B), x, y + s * 0.0008, 0.3, 0.3, phase, shade(i / n)) } for (let i = 0; i < n / 2; i++) S.quad(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2)
    const m = level > 1 ? 23 : 21; for (let i = 0; i < m; i++) { const t = 0.09 + (0.9 * i) / m, q = Math.min(n, Math.round(t * n)), l = pinnaLong(t) * long * 0.245; frame(q); const at = P.copy(pts[Math.min(n - 1, Math.floor(t * n))]!).lerp(pts[Math.min(n, Math.floor(t * n) + 1)]!, (t * n) % 1).clone(), d = D.clone(), a0 = A.clone(), b0 = B.clone(); for (const s of [-1, 1]) {
      const go = a0.clone().multiplyScalar(s).addScaledVector(d, lerp(0.18, 0.6, t) + r.range(-0.08, 0.08)).addScaledVector(b0, -0.28 + r.range(-0.16, 0.16)).normalize(), cross = d.clone().addScaledVector(go, -d.dot(go)).normalize(), nn = go.clone().cross(cross).normalize(); if (nn.dot(b0) < 0) nn.negate(); const w = level > 1 ? l * 0.125 + 0.005 : l * 0.115 + 0.006, k = S.pos.length / 3
      if (level < 2) { // The middle of the leaf's picture has no holes: here the shape itself is the leaf.
        for (const [u, c, drop] of [[0, -0.8, 0], [0.32, 1, 0], [0.45, -1, 0.02], [1, 0, 0.12]] as const) { const [x, y] = uvOf(AT.pinna, 0.08 + 0.6 * u, 0.5 + c * 0.05); S.vert(P.copy(at).addScaledVector(go, l * u).addScaledVector(cross, c * w).addScaledVector(b0, -l * drop), N.copy(nn).addScaledVector(go, 0.2 * u).lerp(UP, 0.25).normalize(), x, y, 0.8, 0.3 + 0.7 * t, phase, shade(t) * lerp(0.72, 0.98, u)) }
        S.idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); continue
      }
      for (const [u, drop] of [[0, 0], [0.55, 0.0], [1, 0.12]] as const) for (const c of [-1, 1]) { const [x, y] = uvOf(AT.pinna, u, (c + 1) / 2); S.vert(P.copy(at).addScaledVector(go, l * u).addScaledVector(cross, c * w).addScaledVector(b0, -l * drop), N.copy(nn).addScaledVector(go, 0.2 * u).lerp(UP, 0.25).normalize(), x, y, 0.8, 0.3 + 0.7 * t, phase, shade(t) * lerp(0.8, 1.05, u)) }
      S.quad(k, k + 1, k + 3, k + 2); S.quad(k + 2, k + 3, k + 5, k + 4)
    } }
  }
  return S
}
/** Upright cards that lean out from each other. */
function tuft(rects: readonly Rect[], wide: number, high: number, seed: number, cards: number, glow: number, top = 0) {
  const S = new Shape(), r = new Rng(seed); for (let i = 0; i < cards; i++) { const a = (i / cards) * Math.PI + r.range(-0.2, 0.2), c = Math.cos(a), s = Math.sin(a), rect = rects[i % rects.length]!, lean = r.range(-0.5, 0.5) * (top ? 1.3 : 1), off = (lean > 0 ? -1 : 1) * r.range(-0.04, 0.16) * wide * -1, base = S.pos.length / 3; for (let j = 0; j <= 2; j++) for (const x of [-1, 1]) { const t = j / 2, [u, v] = uvOf(rect, (x + 1) / 2, t), h = t * high; P.set(c * x * wide * 0.5 - s * (off + lean * h * (0.4 + t)), h, s * x * wide * 0.5 + c * (off + lean * h * (0.4 + t))); S.vert(P, N.set(-s * 0.35 + c * x * 0.25, 1, c * 0.35 + s * x * 0.25).normalize(), u, v, glow, t * 1.4, r.next(), lerp(0.55, 1.05, t)) } for (let j = 0; j < 2; j++) S.quad(base + j * 2, base + j * 2 + 1, base + j * 2 + 3, base + j * 2 + 2) }
  // Seen from above there has to be something as well.
  for (let i = 0; i < top; i++) { const a = r.next() * TAU, c = Math.cos(a), s = Math.sin(a), w = wide * 0.46, h = high * (0.5 + 0.22 * i), rect = rects[(i + 1) % rects.length]!, base = S.pos.length / 3; for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { const [u, v] = uvOf(rect, (x + 1) / 2, 0.3 + 0.35 * (z + 1)), ox = r.range(-0.1, 0.1) * wide; S.vert(P.set((c * x - s * z) * w + ox, h + (x * z) * 0.12 * high, (s * x + c * z) * w), N.set(c * x * 0.3, 1, s * x * 0.3).normalize(), u, v, glow * 0.6, 1, r.next(), 0.62 + 0.12 * i) } S.quad(base, base + 1, base + 2, base + 3) }
  return S
}
const asked = new WeakSet<GL>()
/** Most ferns are dark green in October, some have gone yellow or brown. */
const TINT = 'c = mix(vec3(g), c, .88); c *= mix(vec3(.8, .9, .82), vec3(1.3, 1.12, .78), fract(vMine.x * 7.7)); c = mix(c, vec3(g * 3.4, g * 2.05, g * .55), smoothstep(.80, .93, vMine.x) * .85);'
const DRY = 'c *= mix(vec3(.78, .9, .8), vec3(1.2, 1.08, .92), vMine.x);'
/** Plants are kept by squares of so many metres, so that a look around asks a few hundred squares instead of every plant. */
const BIN = 5, bin = (p: Growing) => (Math.floor(p.z / BIN) + 500) * 1000 + Math.floor(p.x / BIN) + 500
interface Sort { list: Growing[]; bins: { k: number; x: number; z: number; from: number; to: number }[]; M: Float32Array; E: Float32Array; levels: { batch: Batch[]; from: number; to: (q: number, glass: boolean) => number; fade: THREE.Vector4 }[]; pick: Uint8Array; size: number; /** Stands in for the plants in the shadow of the sun. */ shade?: { batch: Batch[]; to: number } }
export class Undergrowth {
  readonly object = new THREE.Group(); private readonly sorts: Sort[] = []; private readonly trash: { dispose(): void }[] = []; private readonly last = new THREE.Vector3(1e9, 0, 0); private way = 0; private angle = 0; private wait = 0
  constructor(readonly ctx: Ctx, readonly wood: Wood, lies: Lies, private readonly sight: Sight, skip: readonly string[] = []) {
    const gl = glOf(ctx); if (!plain.on && !asked.has(gl)) { asked.add(gl); onBake(() => shoot(gl, ctx.renderer.quality === 2 ? 2048 : 1024)) }
    const all = { ...sharedUniforms({ value: new THREE.Vector4() }), ...lies, uTime: shared.time, uWind: shared.wind } as unknown as Lies, size = ctx.renderer.quality === 2 ? 2048 : 1024
    const add = (list: Growing[], variants: Shape[][], ends: [number, (q: number, glass: boolean) => number][], tint: string | undefined, key: string, cast: number, tiles = lowTiles, shade?: Shape[]) => {
      list = [...list].sort((a, b) => bin(a) - bin(b)); const bins: Sort['bins'] = []; list.forEach((p, i) => { const k = bin(p), l = bins[bins.length - 1]; if (l && l.k === k) l.to = i + 1; else bins.push({ k, x: (Math.floor(p.x / BIN) + 0.5) * BIN, z: (Math.floor(p.z / BIN) + 0.5) * BIN, from: i, to: i + 1 }) })
      const { M, E } = placed(list), pick = Uint8Array.from(list, (p) => p.variant % variants.length); let from = 0
      const levels = ends.map(([, to], i) => { const fade = new THREE.Vector4(), m = leafMaterial(all, fade, 0, false, { tiles, size, tint, key, low: true }); this.trash.push(m); const batch = variants.map((v) => { const g = v[i]!.geometry(); this.trash.push(g); const b = new Batch(g, m, Math.min(list.length, 3500)); b.mesh.name = key; if (i < cast) { const d = leafMaterial(all, fade, 0, true, { tiles, key, low: true }); this.trash.push(d); b.mesh.castShadow = true; b.mesh.customDepthMaterial = d } this.object.add(b.mesh); return b }); const l = { batch, from, to, fade }; from = i + 1; return l })
      const none = new THREE.Vector4(-2, -1, 1e8, 2e8), under = shade && { to: 15, batch: shade.map((v) => { const g = v.geometry(), m = leafMaterial(all, none, 0, false, { tiles, size, tint, key, low: true }), d = leafMaterial(all, none, 0, true, { tiles, key, low: true }); this.trash.push(g, m, d); const b = onlyShadow(new Batch(g, m, Math.min(list.length, 1500)), d); b.mesh.name = key; this.object.add(b.mesh); return b }) }
      this.sorts.push({ bins, list, M, E, levels, pick, size: 1, ...(under ? { shade: under } : {}) })
    }
    if (!skip.includes('fern')) add(wood.plants.filter((p) => p.kind === 'fern'), [0, 1, 2].map((v) => [fern(v, 2), fern(v, 1), fern(v, 0)]), [[0, (q) => [3, 5, 9][q]!], [1, (q) => [9, 16, 25][q]!], [2, (q, glass) => (glass ? 80 : [26, 38, 62][q]!)]], TINT, 'fern', 0, lowTiles, [0, 1, 2].map((v) => fern(v, 0)))
    // Grass where the sky is open, bilberry where it is not. Where deer feed and walk it is a short lawn, with taller tussocks between: there the feet are seen.
    const lawn = (x: number, z: number) => { const n = Math.sin(x * 0.37 + Math.sin(z * 0.29) * 1.7) * Math.sin(z * 0.33 + Math.sin(x * 0.23) * 1.9) * 0.5 + 0.5, k = clamp((n - 0.60) / 0.16); return lerp(0.30, 1, k * k * (3 - 2 * k)) * (1 - 0.65 * wood.lie(x, z, 3)) }
    const r = new Rng(91), grass: Growing[] = [], berry: Growing[] = [], half = wood.side / 2 - 2, put = (to: Growing[], kind: 'fern', x: number, z: number, s: number) => to.push({ kind, x, z, y: wood.height(x, z) - 0.02, size: s, turn: r.next() * TAU, variant: r.int(0, 7), age: r.next() })
    const thick = [5, 9, 13][ctx.renderer.quality]!; for (const p of wood.places) if (p.kind === 'feed') { const R = p.radius * 1.5; for (let i = 0; i < R * R * 4 * thick; i++) { const x = p.x + r.range(-R, R), z = p.z + r.range(-R, R), o = wood.lie(x, z, 2) * (1 - wood.lie(x, z, 3) * 0.7); if (r.next() < o * 1.15) put(grass, 'fern', x, z, r.range(0.55, 1.15) * (0.6 + 0.4 * o) * lawn(x, z)) } }
    for (let i = 0; i < 90000; i++) { const x = r.range(-half, half) * 0.6, z = r.range(-half, half) * 0.6, c = wood.lie(x, z, 0), w = wood.lie(x, z, 1), o = wood.lie(x, z, 2), t = wood.lie(x, z, 3); const n = Math.sin(x * 0.61 + Math.sin(z * 0.43) * 2) * Math.sin(z * 0.53 + Math.sin(x * 0.37) * 2) * 0.5 + 0.5; if (r.next() < c * (1 - o) * (1 - t) * clamp(n * 4 - 2.5) * (0.7 + w * 0.6)) put(berry, 'fern', x, z, r.range(0.55, 1.2) * (0.55 + 0.45 * clamp(n * 4 - 2.6))); else if (r.next() < 0.02 * (1 - c * 0.6) * (1 - t)) put(grass, 'fern', x, z, r.range(0.4, 0.8)) }
    if (!skip.includes('grass')) add(grass, [[tuft([AT.tuftA, AT.tuftB, AT.straw], 0.62, 0.42, 1, 3, 0.6), tuft([AT.tuftB, AT.tuftA], 0.75, 0.4, 2, 2, 0.6)], [tuft([AT.tuftA, AT.tuftB, AT.tuftA], 0.66, 0.34, 3, 3, 0.6), tuft([AT.tuftA, AT.tuftB], 0.8, 0.34, 4, 2, 0.6)]], [[0, (q) => [6, 10, 16][q]!], [1, (q, glass) => (glass ? [80, 100, 125][q]! : [30, 42, 60][q]!)]], DRY, 'grass', 1)
    if (!skip.includes('berry')) add(berry, [[tuft([AT.berry, AT.berryB, AT.berry], 0.72, 0.27, 5, 5, 0.5, 2), tuft([AT.berry, AT.berryB], 0.8, 0.27, 6, 2, 0.5, 1)]], [[0, (q) => [5, 8, 12][q]!], [1, (q, glass) => (glass ? 70 : [18, 28, 50][q]!)]], DRY, 'berry', 1)
    // Dead twigs that fell out of the crowns, and torn-off sprays with their dry leaves.
    const brash: Growing[] = []; for (let i = 0; i < 9000; i++) { const x = r.range(-half, half) * 0.5, z = r.range(-half, half) * 0.5, c = wood.lie(x, z, 0); if (r.next() < (0.35 + 0.65 * c) * (1 - wood.lie(x, z, 2) * 0.8) * (1 - wood.lie(x, z, 3) * 0.75)) brash.push({ kind: 'log', x, z, y: wood.height(x, z) + 0.01, size: r.range(0.45, 1.5) ** 1.3, turn: r.next() * TAU, variant: r.next() < c * 0.9 + 0.1 ? 0 : 1, age: r.next() }) }

    const lying = (cell: number, w: number) => { const S = new Shape(), u0 = (cell % 2) * 0.5, v0 = 1 - (Math.floor(cell / 2) + 1) / 4; for (let i = 0; i <= 4; i++) for (const s of [-1, 0, 1]) { const t = i / 4; S.vert(P.set(s * w, 0.015 + 0.05 * Math.sin(t * 5 + 1) ** 2 + Math.abs(s) * 0.03, (t - 0.5) * 1.1), N.set(s * 0.2, 1, 0).normalize(), u0 + 0.004 + t * 0.492, v0 + ((s + 1) / 2) * 0.25, 0.1, 0.05, 0.5, 0.95) } for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) S.quad(i * 3 + k, (i + 1) * 3 + k, (i + 1) * 3 + k + 1, i * 3 + k + 1); return S }
    if (!skip.includes('brash')) add(brash, [[lying(4, 0.27)], [lying(7, 0.2)]], [[0, (q, glass) => (glass ? 60 : [10, 18, 28][q]!)]], undefined, 'brash', 1, sprayTiles)
    if (wood.boughs?.length) add([...wood.boughs], [[lying(0, 0.32)], [lying(6, 0.26)]], [[0, (q, glass) => (glass ? 60 : [18, 28, 45][q]!)]], undefined, 'bough', 1, sprayTiles)
    this.object.name = 'undergrowth'; ctx.scene.add(this.object)
  }
  private half = 0
  frame() {
    const cam = this.ctx.camera as THREE.PerspectiveCamera, s = this.sight, way = Math.atan2(-cam.matrixWorld.elements[8]!, -cam.matrixWorld.elements[10]!)
    if (s.eye.distanceToSquared(this.last) < 0.09 && Math.abs(Math.atan2(Math.sin(way - this.way), Math.cos(way - this.way))) < 0.02 && Math.abs(cam.fov - this.angle) < 0.3 && Math.abs(s.half - this.half) < 0.012 && --this.wait > 0) return
    this.last.copy(s.eye); this.way = way; this.angle = cam.fov; this.half = s.half; this.wait = 30; const q = this.ctx.renderer.quality, glass = cam.fov < 20
    for (const t of this.sorts) {
      const ends = t.levels.map((l) => l.to(q, glass)); t.levels.forEach((l, i) => { const a = i ? ends[i - 1]! : 0; l.fade.set(i ? a * 0.85 : -2, i ? a : -1, ends[i]! * 0.85, ends[i]!); for (const b of l.batch) b.n = 0 })
      if (t.shade) for (const b of t.shade.batch) b.n = 0
      const top = ends[ends.length - 1]!; for (const b of t.bins) { if (Math.hypot(b.x - s.eye.x, b.z - s.eye.z) > top + BIN || !s.sees(b.x, b.z, BIN)) continue; for (let i = b.from; i < b.to; i++) { const p = t.list[i]!, dx = p.x - s.eye.x, dz = p.z - s.eye.z; if (Math.abs(dx) > top || Math.abs(dz) > top) continue; const d = Math.sqrt(dx * dx + dz * dz); if (d > top || !s.sees(p.x, p.z, 0.9)) continue; if (t.shade && d < t.shade.to) t.shade.batch[t.pick[i]!]!.add(t.M, t.E, i); for (let k = 0; k < ends.length; k++) if (d < ends[k]! + 0.3 && (!k || d > ends[k - 1]! * 0.85 - 0.3)) t.levels[k]!.batch[t.pick[i]!]!.add(t.M, t.E, i) } }
      for (const l of t.levels) for (const b of l.batch) b.done()
      if (t.shade) for (const b of t.shade.batch) { b.done(false); b.mesh.count = 0; b.mesh.visible = b.n > 0 }
    }
  }
  dispose() { this.object.removeFromParent(); for (const x of this.trash) x.dispose() }
}
