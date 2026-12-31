import { TICK, TRAIL, TRAIL_FRAG, views } from '../steady'
import * as THREE from 'three'
import type { BeastFile, CoatDials, Pose, Step, V3 } from './types'
import { share } from '../light'
import { BENT, FINE, WIDE, type Sheet } from './flesh'
import { FIBRES, MEAT, RAW } from './remains'

// The coat of an animal: skin, layers of fur, hair cards and the shadow it throws, all bent by one pose.
//
//   const raw = openBeast(bytes), file = beastFile(raw), maps = coatMaps('/coat-colour.webp', '/coat-comb.webp')
//   const coat = new Coat(file, maps, RED_COAT); scene.add(coat.object); renderer.shadow.movers.push(coat.caster)
//   const walker = new Walker(RED, file.bones)     the movement needs the places of THIS body, with others the eyes leave their sockets
//   coat.pose(pose)            every picture, before drawing. coat.layers = 24 | 12 | 6 | 3 | 0
//
// The skin follows its bones by dual quaternions: joints of a thin leg would lose half of their volume otherwise.
// Hair is drawn as copies of the skin, each a little further out and further along the hair. A small tiling picture
// says where a strand stands and how high it is; the coat map says its colour, the tufts, the way and the length.

// ---- The file --------------------------------------------------------------

type Strips = { p: Float32Array; n: Float32Array; uv: Float32Array; root: Float32Array; bone: Uint8Array; weight: Uint8Array; index: Uint32Array }
export interface RawBeast { /** Where the mane of the rut grows, 0 to 1. */ mane?: Float32Array; p: Float32Array; n: Float32Array; uv: Float32Array; bone: Uint8Array; weight: Uint8Array; look: Uint8Array; shade: Uint8Array; swell: Uint8Array; levels: Uint32Array[]; shell: Uint32Array; strips: Strips; bones: { name: string; parent: number; at: V3 }[]; extra: { eye: { ball: number; out: V3; ahead: V3; lid: number }; antler: V3[] } }
type Field = { name: string; type: 'u8' | 'u16' | 'i16'; items: number; count: number; at: number; low?: number[]; size?: number[] }

/** Reads a packed body (scripts/beast/pack.ts writes it). */
export function openBeast(file: ArrayBuffer | Uint8Array): RawBeast {
  const b = file instanceof Uint8Array ? file.slice().buffer : file, dv = new DataView(b); if (dv.getUint32(0, true) !== 0x53414542) throw new Error('This is not the body of an animal')
  const start = 8 + dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, start - 8))) as { bones: RawBeast['bones']; extra: RawBeast['extra']; fields: Field[] }, o: Record<string, never> = {}, put = (k: string, v: unknown) => { (o as Record<string, unknown>)[k] = v }
  for (const f of head.fields) {
    const n = f.items * f.count, raw = f.type === 'u8' ? new Uint8Array(b, start + f.at, n) : f.type === 'u16' ? new Uint16Array(b, start + f.at, n) : new Int16Array(b, start + f.at, n)
    if (f.low) put(f.name, Float32Array.from(raw, (v, i) => f.low![i % f.items]! + v / 65535 * f.size![i % f.items]!))
    else if (f.type === 'i16') {
      const a = new Float32Array(f.count * 3)
      for (let i = 0; i < f.count; i++) { let x = raw[i * 2]! / 32767, y = raw[i * 2 + 1]! / 32767; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]; const l = Math.hypot(x, y, z) || 1; a.set([x / l, y / l, z / l], i * 3) }
      put(f.name, a)
    } else put(f.name, /level|shell|index/.test(f.name) ? Uint32Array.from(raw) : raw.slice())
  }
  const s = (k: string) => o[`strips.${k}`]!
  return { p: o.p!, n: o.n!, uv: o.uv!, bone: o.bone!, weight: o.weight!, look: o.look!, shade: o.shade!, swell: o.swell!, levels: [o.level0!, o.level1!, o.level2!, o.level3!], shell: o.shell!, strips: { p: s('p'), n: s('n'), uv: s('uv'), root: s('root'), bone: s('bone'), weight: s('weight'), index: s('index') }, bones: head.bones, extra: head.extra }
}

/** How a step in the atlas lies in space, at every point: the comb map holds the way of the hair in the atlas. */
function ways(p: Float32Array, uv: Float32Array, t: Uint32Array) {
  const n = p.length / 3, U = new Float32Array(n * 3), V = new Float32Array(n * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let i = 0; i < t.length; i += 3) {
    const [A, B, C] = [t[i]!, t[i + 1]!, t[i + 2]!], ux = uv[B * 2]! - uv[A * 2]!, uy = uv[B * 2 + 1]! - uv[A * 2 + 1]!, vx = uv[C * 2]! - uv[A * 2]!, vy = uv[C * 2 + 1]! - uv[A * 2 + 1]!, d = ux * vy - uy * vx; if (Math.abs(d) < 1e-10) continue
    a.fromArray(p, A * 3); b.fromArray(p, B * 3).sub(a); c.fromArray(p, C * 3).sub(a); const w = b.clone().cross(c).length()
    for (const q of [A, B, C]) for (let k = 0; k < 3; k++) { U[q * 3 + k]! += (b.getComponent(k) * vy - c.getComponent(k) * uy) / d * w; V[q * 3 + k]! += (c.getComponent(k) * ux - b.getComponent(k) * vx) / d * w }
  }
  // Length of the first: metres for one whole atlas. The shader needs directions and that one number.
  const size = new Float32Array(n); for (let i = 0; i < n; i++) { const l = Math.hypot(U[i * 3]!, U[i * 3 + 1]!, U[i * 3 + 2]!) || 1, m = Math.hypot(V[i * 3]!, V[i * 3 + 1]!, V[i * 3 + 2]!) || 1; for (let k = 0; k < 3; k++) { U[i * 3 + k]! /= l; V[i * 3 + k]! /= m } }
  const sum = new Float32Array(n), area = new Float32Array(n)
  for (let i = 0; i < t.length; i += 3) { const [A, B, C] = [t[i]!, t[i + 1]!, t[i + 2]!]; a.fromArray(p, A * 3); b.fromArray(p, B * 3).sub(a); c.fromArray(p, C * 3).sub(a); const w = b.cross(c).length(), d = Math.abs((uv[B * 2]! - uv[A * 2]!) * (uv[C * 2 + 1]! - uv[A * 2 + 1]!) - (uv[B * 2 + 1]! - uv[A * 2 + 1]!) * (uv[C * 2]! - uv[A * 2]!)); for (const q of [A, B, C]) { sum[q]! += w; area[q]! += d } }
  for (let i = 0; i < n; i++) size[i] = Math.sqrt(sum[i]! / (area[i]! || 1))
  return { U, V, size }
}
/** Lighter bodies were thinned across the borders of the atlas. Every corner takes the twin whose place in the atlas fits the other two, or the coat would be smeared there. */
function mend(r: RawBeast, t: Uint32Array) {
  const twins = new Map<string, number[]>(), key = (i: number) => [0, 1, 2].map((k) => Math.round(r.p[i * 3 + k]! * 5000)).join(), n = r.p.length / 3, keys = Array.from({ length: n }, (_, i) => key(i)); for (let i = 0; i < n; i++) (twins.get(keys[i]!) ?? twins.set(keys[i]!, []).get(keys[i]!)!).push(i)
  const far = (a: number, b: number) => Math.hypot(r.uv[a * 2]! - r.uv[b * 2]!, r.uv[a * 2 + 1]! - r.uv[b * 2 + 1]!), out = t.slice()
  for (let i = 0; i < t.length; i += 3) {
    const [A, B, C] = [0, 1, 2].map((k) => twins.get(keys[t[i + k]!]!)!) as [number[], number[], number[]]; if (A.length + B.length + C.length === 3) continue; let best = far(t[i]!, t[i + 1]!) + far(t[i + 1]!, t[i + 2]!) + far(t[i + 2]!, t[i]!) - 1e-6
    for (const a of A) for (const b of B) for (const c of C) { const d = far(a, b) + far(b, c) + far(c, a); if (d < best) { best = d; out.set([a, b, c], i) } }
  }
  return out
}
/** Cards for both sides: the file has most of them on one side only. Ears do without, their short coat makes the edge. */
function cards(r: RawBeast): Strips {
  const s = r.strips, flip = r.bones.map((b) => { const n = b.name.replace(/[LR]$/, (c) => (c === 'L' ? 'R' : 'L')), i = r.bones.findIndex((x) => x.name === n); return i < 0 ? r.bones.indexOf(b) : i }), o = { p: [] as number[], n: [] as number[], uv: [] as number[], root: [] as number[], bone: [] as number[], weight: [] as number[], index: [] as number[] }
  for (let c = 0; c + 5 < s.p.length / 3; c += 6) {
    if (/^ear/.test(r.bones[s.bone[c * 4]!]!.name)) continue
    for (const m of [1, -1]) { const a = o.p.length / 3; for (let i = c; i < c + 6; i++) { o.p.push(s.p[i * 3]! * m, s.p[i * 3 + 1]!, s.p[i * 3 + 2]!); o.n.push(s.n[i * 3]! * m, s.n[i * 3 + 1]!, s.n[i * 3 + 2]!); o.uv.push(s.uv[i * 2]!, s.uv[i * 2 + 1]!); o.root.push(s.root[i * 2]!, s.root[i * 2 + 1]!); for (let k = 0; k < 4; k++) { const b = s.bone[i * 4 + k]!; o.bone.push(m < 0 ? flip[b]! : b); o.weight.push(s.weight[i * 4 + k]!) } } o.index.push(a, a + 1, a + 3, a, a + 3, a + 2, a + 2, a + 3, a + 5, a + 2, a + 5, a + 4) }
  }
  return { p: Float32Array.from(o.p), n: Float32Array.from(o.n), uv: Float32Array.from(o.uv), root: Float32Array.from(o.root), bone: Uint8Array.from(o.bone), weight: Uint8Array.from(o.weight), index: Uint32Array.from(o.index) }
}
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** A stag in autumn: where the long mane of the rut hangs at throat, breast and sides of the neck. The heavy neck itself is in the file. */
export function rut(r: RawBeast): RawBeast {
  const num = (n: string) => r.bones.findIndex((b) => b.name === n), neck = new Set(['neck1', 'neck2', 'neck3', 'neck4', 'throat', 'chest2', 'chest1', 'bladeFL', 'bladeFR', 'armFL', 'armFR'].map(num)), line = [[0.80, 0.50], ...['neck1', 'neck2', 'neck3', 'neck4', 'head'].map((n) => { const a = r.bones[num(n)]!.at; return [a[1], a[2]] })] as [number, number][], S = line.length - 1, N = r.p.length / 3; r.mane = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const x = r.p[i * 3]!, y = r.p[i * 3 + 1]!, z = r.p[i * 3 + 2]!; let w = 0; for (let k = 0; k < 4; k++) if (neck.has(r.bone[i * 4 + k]!)) w += r.weight[i * 4 + k]! / 255
    let best = 9, u = 0, cy = 0, cz = 0, ty = 0, tz = 0; for (let k = 0; k < S; k++) { const a = line[k]!, b = line[k + 1]!, dy = b[0] - a[0], dz = b[1] - a[1], L = dy * dy + dz * dz, t = Math.min(1, Math.max(0, ((y - a[0]) * dy + (z - a[1]) * dz) / L)), qy = a[0] + dy * t, qz = a[1] + dz * t, d = Math.hypot(y - qy, z - qz); if (d < best) { best = d; u = (k + t) / S; cy = qy; cz = qz; const l = Math.sqrt(L); ty = dy / l; tz = dz / l } }
    const e = step(0.06, 0.34, u) * (1 - step(0.52, 1.0, u)) * w, ry = y - cy, rz = z - cz, d = Math.hypot(x, ry, rz) || 1, front = (ry * -tz + rz * ty) / d; r.mane[i] = e * Math.min(1, Math.max(0, front + 0.45))
    r.shade[i]! *= 1 - 0.22 * r.mane[i]!
  }
  return r
}
const attr = (g: THREE.BufferGeometry, name: string, a: Float32Array | Uint8Array, n: number, unit = false) => g.setAttribute(name, new THREE.BufferAttribute(a, n, unit))
/** Shade of every point, and 1 where two pieces of the atlas meet: strands are cut there, so the dark between them must not show as a dotted line. */
function seams(r: RawBeast) {
  const n = r.p.length / 3, out = new Uint8Array(n * 2), at = new Map<string, number[]>(); for (let i = 0; i < n; i++) { out[i * 2] = r.shade[i]!; const k = [0, 1, 2].map((e) => Math.round(r.p[i * 3 + e]! * 5000)).join(); (at.get(k) ?? at.set(k, []).get(k)!).push(i) }
  for (const l of at.values()) if (l.some((i) => Math.hypot(r.uv[i * 2]! - r.uv[l[0]! * 2]!, r.uv[i * 2 + 1]! - r.uv[l[0]! * 2 + 1]!) > 0.004)) for (const i of l) out[i * 2 + 1] = 255
  return out
}
/** The parts of the body as shapes. All levels share one list of points on the graphics card. */
export function beastFile(r: RawBeast): Omit<BeastFile, 'coat'> {
  const w = ways(r.p, r.uv, r.levels[0]!); { // Points that only lighter bodies use.
    const t = Uint32Array.from([...r.levels[1]!, ...r.levels[2]!, ...r.levels[3]!, ...r.shell]); if (t.some((i) => !w.size[i])) { const o = ways(r.p, r.uv, t); for (let i = 0; i < o.size.length; i++) if (!w.size[i]) { w.size[i] = o.size[i]!; for (let k = i * 3; k < i * 3 + 3; k++) { w.U[k] = o.U[k]!; w.V[k] = o.V[k]! } } } }
  const base = new THREE.BufferGeometry(), U4 = new Float32Array(r.p.length / 3 * 4)
  for (let i = 0; i < w.size.length; i++) U4.set([w.U[i * 3]!, w.U[i * 3 + 1]!, w.U[i * 3 + 2]!, w.size[i]!], i * 4)
  attr(base, 'position', r.p, 3); attr(base, 'normal', r.n, 3); attr(base, 'uv', r.uv, 2); attr(base, 'aBone', r.bone, 4); attr(base, 'aWeight', r.weight, 4, true); attr(base, 'aShade', seams(r), 2, true); attr(base, 'aSwell', r.swell, 2); attr(base, 'aU', U4, 4); attr(base, 'aV', w.V, 3); attr(base, 'aWay', new Float32Array(r.p.length / 3 * 4), 4); if (r.mane) base.userData.mane = r.mane
  const of = (t: Uint32Array) => { const g = new THREE.BufferGeometry(); for (const k in base.attributes) g.setAttribute(k, base.attributes[k]!); g.userData = base.userData; g.setIndex(new THREE.BufferAttribute(Uint16Array.from(t), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0.1), 1.9); return g }
  const s = cards(r), h = new THREE.BufferGeometry(), n = s.p.length / 3
  attr(h, 'position', s.p, 3); attr(h, 'normal', s.n, 3); attr(h, 'uv', s.root, 2); attr(h, 'aCard', s.uv, 2); attr(h, 'aBone', s.bone, 4); attr(h, 'aWeight', s.weight, 4, true)
  // Along a card: from its root to its tip.
  const way = new Float32Array(n * 3), a = new THREE.Vector3(), b = new THREE.Vector3(); for (let i = 0; i + 5 < n; i += 6) { a.fromArray(s.p, i * 3); b.fromArray(s.p, i * 3 + 12).sub(a).normalize(); for (let k = 0; k < 6; k++) b.toArray(way, (i + k) * 3) }
  // Every card stands on a point of the body and goes with it.
  const near = new Float32Array(n); for (let i = 0; i + 5 < n; i += 6) { const x = (s.p[i * 3]! + s.p[i * 3 + 3]!) / 2, y = (s.p[i * 3 + 1]! + s.p[i * 3 + 4]!) / 2, z = (s.p[i * 3 + 2]! + s.p[i * 3 + 5]!) / 2; let best = 9, k = 0; for (let j = 0; j < r.p.length / 3; j++) { const d = (r.p[j * 3]! - x) ** 2 + (r.p[j * 3 + 1]! - y) ** 2 + (r.p[j * 3 + 2]! - z) ** 2; if (d < best) { best = d; k = j } } near.fill(k, i, i + 6) }
  attr(h, 'aNear', near, 1); attr(h, 'aV', way, 3); h.setIndex(new THREE.BufferAttribute(Uint16Array.from(s.index), 1)); h.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0.1), 1.9)
  const levels = r.levels.map((t, i) => of(i ? mend(r, t) : t))
  return { levels, shell: of(r.shell), strips: h, shadow: levels[1]!, bones: r.bones }
}

// ---- Pictures --------------------------------------------------------------

export interface CoatMaps { colour: THREE.Texture; comb: THREE.Texture; combed: Promise<ImageData> }
/** colour: rgb without light, alpha = how high the tufts stand. comb: r, g = way of the hair in the atlas, b = root of its length by 90 mm, alpha 1 = fur, 0.5 = bare and glossy. */
export function coatMaps(colour: string, comb: string): CoatMaps {
  const load = (url: string, light: boolean, then?: (i: HTMLImageElement) => void) => { const t = new THREE.TextureLoader().load(url, (x) => then?.(x.image as HTMLImageElement)); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = light ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t }
  let done: (d: ImageData) => void; const combed = new Promise<ImageData>((ok) => { done = ok }), way = load(comb, false, (i) => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0); done(g.getImageData(0, 0, c.width, c.height)) })
  return { colour: load(colour, true), comb: way, combed }
}
/** Way and length of the hair at every point of the body. Points at one place share them, or the coat would gape where two pieces of the atlas meet. */
function comb(file: Omit<BeastFile, 'coat'>, m: ImageData) {
  const at = file.shell.attributes, p = at.position!.array, n = at.normal!.array, uv = at.uv!.array, U = at.aU!.array, V = at.aV!.array, out = at.aWay as THREE.BufferAttribute, W = out.array as Float32Array, same = new Map<string, number[]>(), mane = file.shell.userData.mane as Float32Array | undefined
  for (let i = 0; i < p.length / 3; i++) {
    const x = Math.min(m.width - 1, Math.floor(uv[i * 2]! * m.width)), y = Math.min(m.height - 1, Math.floor(uv[i * 2 + 1]! * m.height)), o = (y * m.width + x) * 4, a = m.data[o]! / 127.5 - 1, b = m.data[o + 1]! / 127.5 - 1, L = (m.data[o + 2]! / 255) ** 2 * 0.09 * (1 + 0.9 * (mane?.[i] ?? 0))
    for (let k = 0; k < 3; k++) W[i * 4 + k] = U[i * 4 + k]! * a + V[i * 3 + k]! * b; W[i * 4 + 3] = L
    const key = [0, 1, 2].map((k) => Math.round(p[i * 3 + k]! * 5000)).join(); (same.get(key) ?? same.set(key, []).get(key)!).push(i)
  }
  for (const l of same.values()) { const s = [0, 0, 0, 0], e = [0, 0, 0]; for (const i of l) { for (let k = 0; k < 4; k++) s[k]! += W[i * 4 + k]! / l.length; for (let k = 0; k < 3; k++) e[k]! += n[i * 3 + k]! } const d = Math.hypot(e[0]!, e[1]!, e[2]!) || 1; for (const i of l) { W.set(s, i * 4); if (l.length > 1) for (let k = 0; k < 3; k++) (n as Float32Array)[i * 3 + k] = e[k]! / d } }
  out.needsUpdate = true; at.normal!.needsUpdate = true
}
const CELLS = 72, HIGH = 9
let strandsMade: { map: THREE.DataTexture; mean: number[] } | null = null
/** Where strands stand: r = how high the hair is over this dot, g = tone of the strand, b = a second number of it, a = 1 in its middle. mean: share of the skin that hair covers at nine heights. */
export function strands() {
  if (strandsMade) return strandsMade
  const S = 512, a = new Uint8Array(S * S * 4), d2 = new Float32Array(S * S), cell = S / CELLS; let seed = 77; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < CELLS * CELLS * 1.25; i++) {
    const c = i % (CELLS * CELLS), x = ((c % CELLS) + rnd() * 1.1) * cell, y = (Math.floor(c / CELLS) + rnd() * 1.1) * cell, R = cell * (0.46 + 0.26 * rnd()), long = 0.42 + 0.58 * Math.sqrt(rnd()), tone = Math.round(rnd() * 255), two = Math.round(rnd() * 255), q = Math.ceil(R)
    for (let v = -q; v <= q; v++) for (let u = -q; u <= q; u++) {
      const X = Math.floor(x) + u, Y = Math.floor(y) + v, d = Math.hypot(X + 0.5 - x, Y + 0.5 - y) / R; if (d >= 1) continue
      const h = long * (1 - d * d), o = ((Y + S) % S) * S + (X + S) % S; if (h <= d2[o]!) continue; d2[o] = h; a[o * 4] = Math.round(h * 255); a[o * 4 + 1] = tone; a[o * 4 + 2] = two; a[o * 4 + 3] = Math.round((1 - d) * 255)
    }
  }
  const mean = Array.from({ length: HIGH }, (_, k) => { let n = 0; const h = k / (HIGH - 1) * 255 + 0.5; for (let o = 0; o < S * S; o++) if (a[o * 4]! > h) n++; return n / (S * S) })
  const map = new THREE.DataTexture(a, S, S); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.anisotropy = 8; map.needsUpdate = true
  return strandsMade = { map, mean }
}

// ---- Shaders ---------------------------------------------------------------

/** Skin on 44 bones. uDual: turn and dual part of every bone against the stand. */
export const BEND = /* glsl */ `
attribute vec4 aBone, aWeight; uniform vec4 uDual[88]; uniform highp isampler2D tFlesh; uniform float uFlesh;
#ifndef FLESH_ID
#define FLESH_ID gl_VertexID
#endif
vec3 beastTurn(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 beastAt(mat2x4 m, vec3 p){ vec4 q = m[0], d = m[1]; return beastTurn(q, p) + 2. * (q.w * d.xyz - d.w * q.xyz + cross(q.xyz, d.xyz)); }
vec4 beastMul(vec4 a, vec4 b){ return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
mat2x4 beastBend(){
  ivec4 b = ivec4(aBone + .5) * 2; vec4 r = uDual[b.x] * aWeight.x, d = uDual[b.x + 1] * aWeight.x, o = uDual[b.x]; float w;
  w = dot(o, uDual[b.y]) < 0. ? -aWeight.y : aWeight.y; r += uDual[b.y] * w; d += uDual[b.y + 1] * w;
  w = dot(o, uDual[b.z]) < 0. ? -aWeight.z : aWeight.z; r += uDual[b.z] * w; d += uDual[b.z + 1] * w;
  w = dot(o, uDual[b.w]) < 0. ? -aWeight.w : aWeight.w; r += uDual[b.w] * w; d += uDual[b.w + 1] * w;
  float l = 1. / length(r); mat2x4 m = mat2x4(r * l, d * l); if (uFlesh < .5) return m;
  // The skin over joints (flesh.ts): the point goes to its place on the smooth sheet and turns with it.
  int id = FLESH_ID; ivec2 at = ivec2(id % ${WIDE} * 2, id / ${WIDE}); vec3 move = vec3(texelFetch(tFlesh, at, 0).xyz) * ${FINE.toExponential(6)}, tilt = vec3(texelFetch(tFlesh, at + ivec2(1, 0), 0).xyz) * ${BENT.toExponential(6)};
  vec3 to = beastAt(m, position) + move, n0 = beastTurn(m[0], normal), n1 = normalize(n0 + tilt); vec4 q = beastMul(normalize(vec4(cross(n0, n1), max(.05, 1. + dot(n0, n1)))), m[0]);
  return mat2x4(q, beastMul(vec4((to - beastTurn(q, position)) * .5, 0.), q));
}
`
/** Blood in the hair (x), what is gone (y) and where the hide is off (z), by the place in the stand, so it stays where it is however the body lies. Under 0: nothing there. */
const GORE = /* glsl */ `
uniform vec4 uWound[6], uGone[3]; uniform vec2 uGore, uMid; uniform vec4 uPeel; varying vec3 vGore;
/** Above 0: the hide is off here, in metres from its edge (hide.ts: front()). It goes from the belly round to the back on the side that lies on top, late on the side below and on the legs; head, feet and tail keep theirs. */
float peelAt(vec3 p){
  float m = uMid.x + uMid.y * p.z, a = atan(abs(p.x), p.y - m), open = smoothstep(0., .05, p.z - uPeel.y), q = (p.z + .02) / .45, go = clamp(uPeel.x * 1.3 - .3 * q * q, 0., 1.), late = smoothstep(.72, 1., uPeel.x);
  float k = (a - (p.x * uPeel.z < 0. ? 3.1416 - .1 * open - late * 3.3 : 3.1416 - .16 * open - go * 2.95)) * .25, leg = m - .24 - p.y;
  if (leg > 0.) k = min(k, (uPeel.x - mix(.2, .85, clamp(leg / .16, 0., 1.))) * .3); if (p.z > .36) k = min(k, (uPeel.x - mix(.25, .95, clamp((p.z - .36) / .2, 0., 1.))) * .3);
  return min(min(k, p.y - .49), min((.57 - p.z) * .6, (p.z + .64) * .6)) + .010 * sin(p.z * 63. + p.y * 31.) * sin(p.y * 49. - p.z * 27.) * smoothstep(.0, .3, uPeel.x) + .002;
}
vec3 goreAt(vec3 p){
  vec3 g = vec3(-1.);
  if (uGore.x > .5) for (int i = 0; i < 6; i++) { vec4 w = uWound[i]; if (w.w <= 0.) continue; vec3 d = p - w.xyz; float low = max(0., -d.y) / w.w; d.y *= d.y < 0. ? mix(.62, .42, step(low, 1.6)) : 1.3; float run = sin(p.z * 95. + p.x * 40.) * .5 + sin(p.z * 57. + 2.) * .5; d.xz *= 1. + low * low * (.55 - .4 * run); g.x = max(g.x, 1. - length(d) / w.w + .16 * sin(p.z * 43. + p.y * 21.) * sin(p.y * 39. - p.z * 13.)); }
  if (uGore.y > .5) for (int i = 0; i < 3; i++) { vec4 w = uGone[i]; if (w.w > 0.) g.y = max(g.y, 1. - length((p - w.xyz) * vec3(.62, 1.05, .82)) / w.w); }
  // The hide is torn, not cut.
  if (g.y > -.8) g.y += .085 * sin(p.z * 63. + p.y * 31.) * sin(p.y * 49. - p.z * 27.) + .05 * sin(p.z * 27. - p.y * 88.);
  if (uPeel.w > .5) g.z = peelAt(p);
  return g;
}
`
/** In the colour: n is how the tufts there stand, dim their shade. */
const BLOODY = (n: string, dim: string) => /* glsl */ `
  if (vGore.x > -.9 || vGore.y > -.9) {
    float n = ${n}; if (vGore.y + n * .22 > 0.) discard;
    furGore = max(smoothstep(.02, .5, vGore.x + n * .75), smoothstep(-.42, -.06, vGore.y + n * .35) * .96);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.066, .0046, .0034), vec3(.020, .0018, .0017), smoothstep(.2, .9, furGore + n * .5)) * (.35 + .9 * ${dim}), furGore * .95);
  }
`
/** Under the hide: dark matt muscle in long strands, the ribs showing through, pale skin over back and flank, some fat at the rump. Closed, nothing hangs out. */
const FLAYED = /* glsl */ `if (vGore.z > 0.) {
    vec3 p = vRest; vec2 q = p.zy + vec2(p.x * .5, p.x * .35); vec4 a = texture2D(tStrand, q * vec2(1.1, 6.5)), b = texture2D(tStrand, q * 1.9 + .37), e = texture2D(tStrand, q * vec2(3.1, 17.)); float up = p.y - (uMid.x + uMid.y * p.z), body = smoothstep(-.34, -.24, up) * smoothstep(.5, .4, p.z);
    vec3 c = mix(vec3(.034, .0062, .0036), vec3(.098, .0195, .0105), smoothstep(.2, .85, a.r * .55 + b.g * .35 + e.b * .2)); c *= .74 + .3 * e.r;
    float rib = smoothstep(-.14, -.06, p.z) * smoothstep(.34, .22, p.z) * smoothstep(-.24, -.14, up) * smoothstep(.2, .08, up), wave = sin((p.z + up * .22) * 121.); c = mix(c, vec3(.135, .056, .036), rib * smoothstep(.15, .95, wave + (b.b - .5) * .7) * .45); c *= 1. - .35 * rib * smoothstep(-.2, -.95, wave);
    // Thin pale skin: a broad sheet along the back and over the flank, torn into streaks at its edge.
    vec4 wide = texture2D(tStrand, q * .55 + .13); float sheet = max(smoothstep(.10, .20, up), smoothstep(.02, -.16, p.z) * smoothstep(-.42, -.30, p.z) * smoothstep(-.30, -.05, up)) * body; c = mix(c, vec3(.150, .080, .042) * (.8 + .4 * a.r), smoothstep(.25, 1.05, sheet * .8 + (wide.b - .5) * 1.1 + (a.b - .5) * .3) * .5);
    c = mix(c, vec3(.300, .215, .150), smoothstep(.62, .95, b.b * .6 + a.g * .5) * smoothstep(-.42, -.56, p.z) * smoothstep(-.12, .05, up) * .7);
    c = mix(c, c * .42, smoothstep(.030, .0, vGore.z)); diffuseColor.rgb = c * vec3(.94, 1.02, .66); furRaw = 1.; furBare = 1.; furGore = 0.; furK = 0.;
  }`
const VERTEX = GORE + /* glsl */ `
attribute vec4 aU, aWay; attribute vec2 aSwell, aShade;
#ifdef USE_INSTANCING
#define OWN(v) (mat3(instanceMatrix) * (v))
#define OWNP(v) (instanceMatrix * (v))
#else
#define OWN(v) (v)
#define OWNP(v) (v)
#endif
uniform sampler2D tComb; uniform vec4 uFur; uniform vec2 uWet; uniform float uSwell[11]; uniform vec3 uTone, uRise;
varying vec2 vAt, vWay; varying vec4 vHair; varying vec3 vT; varying float vOpen, vHead, vSeam;
#ifdef RAWSKIN
varying vec3 vRest;
#endif
`
/** Vertex: k = 0 at the root, 1 at the tip. Rises first, then lies down along the hair; long hair hangs. */
const PLACE = /* glsl */ `
mat2x4 bend = beastBend(); vec3 rest = position + normal * uSwell[int(aSwell.x + .5)] * aSwell.y / 255.;
vec3 skin = beastAt(bend, rest), skinN = normalize(beastTurn(bend[0], normal));
vec4 cb = textureLod(tComb, uv, 0.); vec2 way = cb.rg * 2. - 1.; float hairL = aWay.w * uFur.y;
// The hair along the ridge of neck and withers stands up when it threatens: a little longer to look at, and off the skin. Not more, or the layers stand apart and one looks between them.
float rise = uRise.x * smoothstep(uRise.y, mix(uRise.y, uRise.z, .55), position.z) * (1. - smoothstep(uRise.z - .30, uRise.z - .10, position.z)) * smoothstep(.42, .9, normal.y); hairL *= 1. + .15 * rise;
vec3 along = beastTurn(bend[0], aWay.xyz); along = normalize(along - skinN * dot(along, skinN) + 1e-5);
float k = 0.;
#ifdef FUR
{ // A steady lens looks between the layers as well: in each of its pictures they stand a little lower, together they are one depth.
  float tick = fract(52.9829189 * fract(dot(${TICK}, vec2(.06711056, .00583715)))); k = (float(gl_InstanceID) + 1. - .92 * tick * (1. - .4 * rise)) / uFur.x; }
float up = mix(1. - pow(1. - k, 1.8), k * (.8 + .2 * k), rise), run = pow(k, 1.25), lift = mix(.36, .30, smoothstep(.01, .03, hairL)) + .16 * smoothstep(.034, .06, hairL); lift = mix(lift, .6, rise);
skin += skinN * hairL * lift * up + along * hairL * .92 * run * (1. - .45 * rise); float hang = smoothstep(.03, .06, hairL) * hairL * .30 * k * k; skin -= (vec4(0., hang * (1. - rise), 0., 0.) * modelMatrix).xyz;
if (hairL < .0018) skin = vec3(0. / 0.);
#endif
#ifndef FUR
skin -= skinN * mix(min(hairL * .24 + max(0., hairL - .012) * .4, .011), min(hairL * .5, .0125), uWet.y) * (1. - uFur.w);
#endif
vAt = uv; vWay = way * hairL / aU.w; vHair = vec4(k, hairL, cb.a, aU.w); vOpen = aShade.x; vSeam = aShade.y; vHead = aU.w; vGore = goreAt(position);
#ifdef RAWSKIN
vRest = position;
#endif
`
const PIECE = /* glsl */ `
varying vec2 vAt, vWay; varying vec4 vHair; varying vec3 vT; varying float vOpen, vHead, vSeam; varying vec3 vGore; float furGore = 0., furRaw = 0.;
#ifdef PELT
varying vec3 vPelt;
#endif
#ifdef RAWSKIN
varying vec3 vRest; uniform vec2 uMid;
#endif
uniform sampler2D tCoat, tStrand; uniform vec4 uFur, uLook; uniform vec3 uTone; uniform float uMean[9]; uniform vec2 uWet;
float furBare = 0., furK = 0., furEdge = 0., furOpen = 1.; vec3 furT = vec3(0., 0., 1.); vec2 furTilt = vec2(0.);
/** Small cushions with creases between them: slope and height. */
vec2 furDot(vec2 c){ return fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)))) * 43758.5) * .8 + .1; }
vec3 furPebble(vec2 p){ vec2 c = floor(p), o = vec2(0.), o2 = vec2(0.); float d1 = 9., d2 = 9.; for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { vec2 e = c + vec2(float(i), float(j)), v = e + furDot(e) - p; float d = dot(v, v); if (d < d1) { d2 = d1; o2 = o; d1 = d; o = v; } else if (d < d2) { d2 = d; o2 = v; } } float k = smoothstep(0., .22, sqrt(d2) - sqrt(d1)); return vec3(-o * (1.5 - k), k); }
float furMean(float h){ float x = clamp(h, 0., 1.) * 8.; int i = int(min(x, 7.)); return mix(uMean[i], uMean[i + 1], x - float(i)); }
`
const COLOUR = /* glsl */ `
{
#ifdef PELT
  vec4 co = vec4(vPelt, .42 + .4 * (texture2D(tStrand, vAt * uFur.z * .06).b - .5));
#else
  vec4 co = texture2D(tCoat, vAt);
#endif
  furBare = clamp((1. - vHair.z) * 2.05, 0., 1.); float tuft = co.a, k = vHair.x;
  // Tufts spread and stick together when wet.
  vec2 wayN = vWay / max(length(vWay), 1e-6), across = vec2(-wayN.y, wayN.x);
#ifdef PELT
  float t2 = 0.;
#else
  float t2 = texture2D(tCoat, vAt + across * .0016).a - texture2D(tCoat, vAt - across * .0016).a;
#endif
  vec2 q = (vAt - across * t2 * .0022 * k * uLook.x) * uFur.z; vec4 s = texture2D(tStrand, q);
  float px = min(length(dFdx(vAt)), length(dFdy(vAt))) * uFur.z * ${CELLS}. * 1.4; float far = smoothstep(.55, 1.5, px), full = mix(.62, 1.05, smoothstep(.12, .8, tuft));
  float tone = mix(s.g - .5, 0., far), root;
  // Streaks of a few hairs: what is left of the strands from four metres on.
  vec2 q3 = vAt * uFur.z * .43, w3 = vWay * uFur.z * .14; float streak = (texture2D(tStrand, q3 + w3).b + texture2D(tStrand, q3 - w3).b + texture2D(tStrand, q3).b - 1.5) * .5;
#ifdef FUR
  // Between two layers the strand goes on: half a layer back and ahead along the hair.
  vec2 half1 = vWay * uFur.z * (.5 / uFur.x); vec4 s2 = texture2D(tStrand, q - half1); float h0 = max(s.r, s2.r - .03), hh = k / full;
  float cover = clamp((h0 - hh) / clamp(px * .35, .035, .5) + .5, 0., 1.) * step(hh, 1.02); cover = mix(cover, 1. - pow(1. - furMean(hh), 1. / max(.16, abs(dot(normalize(vNormal), normalize(vViewPosition))))), far);
  // On the outline one looks along the strands, and every layer has its gaps at the same place: long hair is closed there, only its tips are loose.
  cover = max(cover, smoothstep(1., .66, hh) * smoothstep(.022, .04, vHair.y) * (1. - smoothstep(.45, .8, abs(dot(normalize(vNormal), normalize(vViewPosition))))));
  diffuseColor.a = cover * smoothstep(.0018, .004, vHair.y); if (diffuseColor.a < .05) discard;
  if (s2.r > s.r) tone = mix(s2.g - .5, 0., far); root = mix(uLook.y, 1.22, pow(min(hh, 1.), .75)); furEdge = k;
#else
  root = mix(1., mix(.92, uLook.y + .12, smoothstep(.006, .022, vHair.y)), step(.0018, vHair.y)) * mix(1., .72 + .5 * s.r, smoothstep(.0018, .008, vHair.y)); root = mix(root, 1., furBare); root = mix(root, 1.06, uFur.w * (1. - furBare));
#endif
  { float seam = smoothstep(.25, .9, vSeam) * (1. - furBare); root = mix(root, 1., seam * .85); tone *= 1. - .8 * seam; streak *= 1. - .8 * seam; tuft = mix(tuft, .6, seam * .7); }
  float soften = mix(.35, 1., smoothstep(.004, .022, vHair.y)); furTilt = vec2(t2 * 1.6 + tone * .5, tone * .55 + (tuft - .5) * .35) * (1. - furBare) * mix(.6, 1., soften); furK = k;
  // Short hair has no depth of its own to drink the light.
  vec3 c = co.rgb * uTone; c /= 1. + .55 * c; c *= mix(mix(.86, 1., furBare), 1., smoothstep(.004, .02, vHair.y));  c *= mix(vec3(1.), mix(vec3(.42, .38, .36), vec3(1.62, 1.55, 1.42), smoothstep(-.42, .46, s.b - .5)), mix(.28, .5, soften) * (1. - far)); float dim = root * (1. + tone * .75) * (1. + streak * mix(.25, .75, soften)) * mix(1., mix(.78, 1.18, tuft), soften); diffuseColor.rgb = mix(c * dim, c * (.85 + .3 * tuft), furBare) * mix(1., .5, uWet.x * (1. - furBare));
#ifdef FUR
  if (vGore.z > 0.) discard;
#endif
  ${BLOODY('(tuft - .5) * .6 + streak * .5 + tone * .3', 'dim')}
#ifdef RAWSKIN
  ${FLAYED}
#endif
  furOpen = mix(.38, 1.05, vOpen) * mix(1., mix(.80, 1.08, tuft) * mix(.85, 1.05, k), 1. - furBare);
}
`
const NORMAL = /* glsl */ `
{
  furT = normalize(vT - normal * dot(vT, normal) + 1e-4); vec3 side = cross(normal, furT);
  if (furBare > .02 && furRaw < .5) { // damp grain of the nose, fine lines of the hoof
    float size = exp2(floor(log2(max(vHead, .01) / .0021) + .5)); vec2 g = vAt * size; float keep = furBare * (1. - smoothstep(.25, .7, length(fwidth(g))));
    if (keep > .01) { vec3 a = furPebble(g); normal = normalize(normal + (side * a.x + furT * a.y) * .85 * keep); furOpen *= mix(1., .45 + .6 * a.z, keep); }
  }
  if (furRaw < .5) normal = normalize(normal + side * furTilt.x * .55 + furT * (furTilt.y * .8 + .10 * (1. - furBare)));
}
`
/** Light on hair: soft over the edge of the shade, a shine across the strands, and light that comes through the tips. */
const DIRECT = /* glsl */ `
void RE_Direct_Fur(const in IncidentLight l, const in vec3 at, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight r){
  if (furBare > .6) { RE_Direct_Physical(l, at, n, v, cn, m, r); return; }
  float nl = dot(n, l.direction), wrap = clamp((nl + .08) / 1.08, 0., 1.); wrap *= mix(1., wrap, .35);
  vec3 t = normalize(furT + n * furTilt.y * .5), w = l.color * wrap; float tl = dot(t, l.direction), tv = dot(t, v), sl = sqrt(max(0., 1. - tl * tl)), sv = sqrt(max(0., 1. - tv * tv)), c = clamp(sl * sv - tl * tv, 0., 1.), c2 = clamp(sl * sv - tl * tv + .18 * (tl + tv), 0., 1.);
  // Hair drinks light: what it gives back is deeper in colour than the hair itself.
  r.directDiffuse += w * BRDF_Lambert(pow(m.diffuseContribution, vec3(1.16)) * .56 / (1. + 1.2 * m.diffuseContribution)) * mix(1., 1.18 * sl, .5);
  r.directSpecular += w * (vec3(1., .95, .88) * pow(c, mix(26., 44., max(uWet.x, furGore))) * uLook.z * (1. + 2.2 * furGore) * mix(1., 1.5 * smoothstep(.35, .8, furTilt.y + .5), uWet.x) + m.diffuseContribution * pow(c2, 9.) * uLook.z * 2.2) * (.3 + .7 * furK);
  float back = pow(clamp(dot(-v, l.direction), 0., 1.), 2.5), rim = pow(1. - abs(dot(normalize(vNormal), v)), 2.2);
  r.directDiffuse += l.color * pow(m.diffuseContribution, vec3(.55)) * vec3(1., .82, .6) * back * rim * furEdge * uLook.w * smoothstep(-.55, .25, nl);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Fur
`
/** All layers ask for the sun at the same place, a little over the skin: eight fixed samples, so nothing crawls in motion. */
const SHADOW = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
float furSun(sampler2DShadow map, SunLightShadow info, int index){
  vec3 p = vSunShadowWorldPosition.xyz; int j = -1;
  for (int i = SUN_LIGHT_CASCADES - 1; i >= 0; i--) { int k = index * SUN_LIGHT_CASCADES + i; if (rlEdge((sunShadowMatrix[k] * vec4(p, 1.)).xyz, i) > .02) j = k; }
  if (j < 0) return 1.;
  vec4 k = sunShadowCascade[j]; vec3 c = (sunShadowMatrix[j] * vec4(p, 1.)).xyz; float r = max(.048, k.w * 1.1), s = 0.;
  for (int i = 0; i < 8; i++) s += texture(map, vec3(c.xy + rlDisc(i, 8., 0.) * r * vec2(k.y / float(SUN_LIGHT_CASCADES), k.y), c.z - k.w * k.x * .5));
  return mix(1., s * .125, info.shadowIntensity);
}
#define getSunShadow furSun
#endif
`
const swap = (s: string, a: string, b: string) => { if (!s.includes(a)) throw new Error(`The coat does not fit this version of three.js (${a})`); return s.replace(a, () => b) }

// ---- One animal's coat -----------------------------------------------------

export const RED_COAT: CoatDials = { layers: [6, 12, 24], density: 1, clump: 1, sheen: 1, glow: 1, maps: { colour: 'coat-colour.webp', comb: 'coat-comb.webp' } }
/** bend: GLSL in the place of BEND, for bodies that take their pose from a table (bake.ts), with what it reads. */
export const HIND_COAT: CoatDials = { ...RED_COAT, maps: { colour: 'hind-colour.webp', comb: 'hind-comb.webp' } }

export interface CoatOptions { step?: Step; tone?: readonly [number, number, number]; long?: number; level?: 0 | 1; bend?: { glsl: string; key: string; uniforms: Record<string, { value: unknown }>; skin: THREE.BufferGeometry } }
const JOINTS: readonly [string, string][] = [['thigh', 'shin'], ['shin', 'cannon'], ['blade', 'arm'], ['arm', 'forearm'], ['forearm', 'cannon']]
const NONE = new THREE.DataTexture(new Int16Array(4), 1, 1, THREE.RGBAIntegerFormat, THREE.ShortType); NONE.internalFormat = 'RGBA16I'; NONE.needsUpdate = true
const q = new THREE.Quaternion(), t = new THREE.Quaternion(), v = new THREE.Vector3()

export class Coat {
  readonly object = new THREE.Group()
  /** For renderer.shadow.movers: throws the shadow and is not seen. */ readonly caster = new THREE.Group()
  /** Things that sit on the skull, in the places of the stand: antlers. */ readonly head = new THREE.Group()
  readonly skin: THREE.Mesh; readonly fur: THREE.Mesh; readonly strips: THREE.Mesh; private readonly own: CoatOptions['bend']; private fine: 0 | 1 = 0
  readonly uniforms; private readonly shells: THREE.InstancedBufferGeometry; private readonly bones; private readonly number: Map<string, number>; private readonly held: { bone: number; object: THREE.Object3D; more?: THREE.Quaternion }[] = []

  constructor(readonly file: Omit<BeastFile, 'coat'>, maps: CoatMaps, dials: CoatDials = RED_COAT, o: CoatOptions = {}) {
    void maps.combed.then((d) => { const f = file as { combed?: boolean }; if (!f.combed) { f.combed = true; comb(file, d) } })
    const s = strands(); this.own = o.bend; this.bones = file.bones; this.number = new Map(file.bones.map((b, i) => [b.name, i]))
    this.uniforms = {
      uDual: { value: Array.from({ length: 88 }, (_, i) => new THREE.Vector4(0, 0, 0, i % 2 ? 0 : 1)) }, uSwell: { value: new Array<number>(11).fill(0) }, tCoat: { value: maps.colour }, tComb: { value: maps.comb }, tStrand: { value: s.map }, uMean: { value: s.mean },
      /** Layers, length, strands across the atlas. */ uFur: { value: new THREE.Vector4(dials.layers[o.step ?? 2], o.long ?? 1, 19 * dials.density, 0) }, /** Tufts, darkness at the root, shine, glow. */ uLook: { value: new THREE.Vector4(dials.clump, 0.55, 0.006 * dials.sheen, 1.5 * dials.glow) },
      uTone: { value: new THREE.Vector3(...(o.tone ?? [1.25, 1.25, 1.25])) }, uWet: { value: new THREE.Vector2(0, 0) }, /** How far the hair stands up, and from where to where: metres ahead of the middle. */ uRise: { value: new THREE.Vector3(0, -1, 1) },
      tFlesh: { value: NONE as THREE.DataTexture }, uFlesh: { value: 0 },
      /** Places in the stand and how far around them. */ uWound: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0)) }, uGone: { value: Array.from({ length: 3 }, () => new THREE.Vector4(0, 0, 0, 0)) }, /** 1: there is any. */ uGore: { value: new THREE.Vector2() }, /** How far the hide is off, where the cut is (metres ahead), which side lies on top, 1: there is any. */ uPeel: { value: new THREE.Vector4() }, uMid: { value: new THREE.Vector2(0.88, 0) },
    }
    if (o.bend) Object.assign(this.uniforms, o.bend.uniforms)
    this.skin = new THREE.Mesh(o.bend?.skin ?? file.levels[o.level ?? 0]!, this.material('SKIN')); this.skin.receiveShadow = true
    const g = this.shells = new THREE.InstancedBufferGeometry(); for (const k in file.shell.attributes) g.setAttribute(k, file.shell.attributes[k]!); g.boundingSphere = file.shell.boundingSphere
    this.fur = new THREE.Mesh(g, this.material('FUR')); this.fur.receiveShadow = true
    this.strips = new THREE.Mesh(file.strips, this.cards()); this.strips.receiveShadow = true
    this.object.add(this.skin, this.fur, this.strips, this.head); this.hold('head', this.head)
    const c = new THREE.Mesh(file.shadow, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); c.castShadow = true; c.customDepthMaterial = this.depth(); this.caster.add(c)
    this.object.name = 'coat'; this.layers = dials.layers[o.step ?? 2]; this.level = o.level ?? 0
  }
  /** 0: the finest body. 1: half of it, with the coarse shell. That one cuts into the skin, so the skin steps back. */
  get level() { return this.fine }
  set level(l: 0 | 1) { this.fine = l; if (!this.own) this.skin.geometry = this.file.levels[l]!; this.shells.setIndex((l ? this.file.shell : this.file.levels[0]!).index); this.uniforms.uWet.value.y = l }
  /** Copies of the skin that carry the hair. 0: only the skin. */
  get layers() { return this.fur.visible ? this.shells.instanceCount : 0 }
  set layers(n: number) { this.fur.visible = n > 0; this.strips.visible = n > 3; this.shells.instanceCount = Math.max(1, n); this.uniforms.uFur.value.x = Math.max(1, n); this.uniforms.uFur.value.w = n ? 0 : 1 }
  /** 0 dry .. 1 out of the rain or the river. */
  set wet(x: number) { this.uniforms.uWet.value.x = x; this.uniforms.uFur.value.y = 1 - 0.35 * x; this.uniforms.uLook.value.x = 1 + 2.5 * x }
  /** Blood in the coat: number i (0 to 5) at a place of the stand, so many metres around it. */
  wound(i: number, x: number, y: number, z: number, r: number) { this.uniforms.uWound.value[i]!.set(x, y, z, r); this.uniforms.uGore.value.x = this.uniforms.uWound.value.some((w) => w.w > 0) ? 1 : 0 }
  private under: THREE.Mesh | null = null
  /** Eaten from, 0 to 1, on the side that lies on top (1 left). shape: remains.ts, made when it is needed for the first time. */
  eaten(k: number, side: number, shape: () => THREE.BufferGeometry) {
    const g = this.uniforms.uGone.value, on = k > 0.02; this.uniforms.uGore.value.y = on ? 1 : 0; if (this.under) this.under.visible = on; if (!on) return
    if (!this.under) {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.35 }); this.hook(m, 'UNDER', (s) => { s.uniforms.uFlesh = { value: 0 }; s.vertexShader = swap(swap(`${this.own?.glsl ?? BEND}${GORE}attribute float aKind; varying float vKind; varying vec3 vRest;\n${s.vertexShader}`, '#include <beginnormal_vertex>', 'mat2x4 bend = beastBend(); vec3 objectNormal = normalize(beastTurn(bend[0], normal));'), '#include <begin_vertex>', 'vec3 transformed = beastAt(bend, position); vKind = aKind; vRest = position; vGore = goreAt(position);'); s.fragmentShader = swap(swap(s.fragmentShader, '#include <common>', `#include <common>\nvarying float vKind; varying vec3 vRest; varying vec3 vGore; uniform sampler2D tStrand;${FIBRES}`), '#include <color_fragment>', `#include <color_fragment>\n  if (vGore.y < (vKind > .5 ? .04 : -.14)) discard; // no rib where the hide still lies over it\n${MEAT}`); s.fragmentShader = swap(swap(swap(s.fragmentShader, '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .38, wetHere);'), '#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${RAW}`), '#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n { float k = mix(.22, .9, wetHere); material.specularColor *= k; material.specularColorBlended *= k; material.specularF90 *= k; }') })
      this.under = new THREE.Mesh(shape(), m); this.under.receiveShadow = true; this.object.add(this.under)
    }
    const s = side, part = (a: number, b: number) => Math.min(1, Math.max(0, (k - a) / (b - a))); g[0]!.set(s * 0.15, 0.80, -0.13, 0.09 + 0.17 * part(0, 0.8)); g[1]!.set(s * 0.17, 0.90, 0.07, k > 0.35 ? 0.11 + 0.15 * part(0.35, 1) : 0); g[2]!.set(s * 0.17, 0.92, -0.50, k > 0.2 ? 0.05 + 0.08 * part(0.2, 1) : 0)
  }
  /** Hair on neck and back, 0 flat to 1 standing. from, to: metres ahead of its middle. */
  raise(k: number, from: number, to: number) { this.uniforms.uRise.value.set(k, from, to) }
  /** How much of the hide is off, 0 to 1, how far the cut along the belly has come (metres ahead of the middle, it goes backwards) and which side lies on top (1 left). mid: hide.ts. */
  peeled(k: number, cut: number, top: number, mid: readonly [number, number]) { this.uniforms.uPeel.value.set(k, cut, top, k > 0 || cut < 0.5 ? 1 : 0); this.uniforms.uMid.value.set(mid[0], mid[1]) }
  /** Hair and hide for a loose piece of this coat (hide.ts), with its colours. The points of g carry uv, aU, aHair (way and length of the hair) as those of the body do. */
  loose(): { skin: THREE.Material; fur: THREE.Material; uniforms: Record<string, { value: unknown }> } {
    const u = { ...this.uniforms, uFur: { value: this.uniforms.uFur.value.clone() }, uTone: { value: this.uniforms.uTone.value.clone() }, uWet: { value: new THREE.Vector2() } }; u.uFur.value.w = 0
    const make = (fur: boolean) => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.74, metalness: 0, side: fur ? THREE.FrontSide : THREE.DoubleSide }); m.defines = fur ? { FUR: '', PELT: '' } : { PELT: '' }; if (fur) m.alphaToCoverage = true
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, u); s.vertexShader = `uniform sampler2D tComb; uniform sampler2D tCoat; uniform vec4 uFur; attribute vec4 aU, aHair; attribute vec2 aFlat; varying vec3 vPelt; varying vec2 vAt, vWay; varying vec4 vHair; varying vec3 vT, vGore; varying float vOpen, vHead, vSeam;\n${s.vertexShader}`
        s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', `vec3 transformed = position; { vec4 cb = textureLod(tComb, uv, 0.); vec2 way = vec2(-.94, .34); float hairL = aHair.w * uFur.y, k = 0.; vPelt = textureLod(tCoat, uv, 4.).rgb; vec3 along = normalize(aHair.xyz - normal * dot(aHair.xyz, normal) + 1e-5);
#ifdef FUR
{ float tick = fract(52.9829189 * fract(dot(${TICK}, vec2(.06711056, .00583715)))); k = (float(gl_InstanceID) + 1. - .92 * tick) / uFur.x; }
transformed += normal * hairL * .5 * (1. - pow(1. - k, 1.8)) + along * hairL * .9 * pow(k, 1.25);
#endif
vT = normalize(normalMatrix * (along + normal * .25)); vAt = aFlat / 2.; vWay = way * hairL / 2.; vHair = vec4(k, hairL, cb.a, 2.); vOpen = 1.; vSeam = 0.; vHead = aU.w; vGore = vec3(-1.); }`)
        this.lit(s, fur ? COLOUR : `if (gl_FrontFacing) ${COLOUR} else { vec4 a = texture2D(tStrand, vAt * uFur.z * .21), b = texture2D(tStrand, vAt * uFur.z * .07 + .3); vec3 c = mix(vec3(.205, .136, .088), vec3(.132, .060, .036), smoothstep(.35, .75, b.b * .7 + a.b * .3)); diffuseColor.rgb = mix(c, vec3(.085, .020, .010), smoothstep(.74, .98, a.r * .5 + b.r * .55) * .5); furRaw = 1.; furBare = 1.; }`, NORMAL)
      }
      m.customProgramCacheKey = () => `beast PELT ${fur}`; if (fur) share(m, 0.45); return m
    }
    return { skin: make(false), fur: make(true), uniforms: u }
  }
  /** Something rigid that follows a bone, built in the places of the stand. */
  hold(bone: string, object: THREE.Object3D) { const i = this.number.get(bone); if (i === undefined) throw new Error(`no bone "${bone}"`); object.matrixAutoUpdate = true; this.held.push({ bone: i, object }); return object }

  /** The skin over the joints of a near animal, from flesh.ts. null: the bones alone. */
  private sheet: Sheet | null = null
  get flesh() { return this.sheet }
  set flesh(s: Sheet | null) { this.uniforms.uFlesh.value = 0; if (s === this.sheet) return; this.sheet = s; if (s && this.uniforms.tFlesh.value === NONE) { const m = new THREE.DataTexture(s.data, WIDE * 2, s.data.length / WIDE / 8, THREE.RGBAIntegerFormat, THREE.ShortType); m.internalFormat = 'RGBA16I'; this.uniforms.tFlesh.value = m } }

  /** Takes the pose of the movement: turn and place of all bones. deep: metres the flanks go out with the breath. tuck: metres the belly is drawn in. */
  pose(p: Pose, deep = 0, tuck = 0, sunk = 0, shake = 0) {
    if (this.sheet) { if (this.sheet.run(p, deep, tuck, !this.fine, sunk, shake)) this.uniforms.tFlesh.value.needsUpdate = true; this.uniforms.uFlesh.value = 1 }
    const b = p.bones, D = this.uniforms.uDual.value
    for (let i = 0; i < this.bones.length; i++) {
      const a = i * 7, r = this.bones[i]!.at; q.set(b[a]!, b[a + 1]!, b[a + 2]!, b[a + 3]!); v.set(-r[0], -r[1], -r[2]).applyQuaternion(q); v.x += b[a + 4]!; v.y += b[a + 5]!; v.z += b[a + 6]!
      D[i * 2]!.set(q.x, q.y, q.z, q.w); t.set(v.x / 2, v.y / 2, v.z / 2, 0).multiply(q); D[i * 2 + 1]!.set(t.x, t.y, t.z, t.w)
    }
    for (const h of this.held) { const a = h.bone * 7, r = this.bones[h.bone]!.at; h.object.quaternion.set(b[a]!, b[a + 1]!, b[a + 2]!, b[a + 3]!); h.object.position.set(-r[0], -r[1], -r[2]).applyQuaternion(h.object.quaternion); h.object.position.x += b[a + 4]!; h.object.position.y += b[a + 5]!; h.object.position.z += b[a + 6]! }
    // Muscles get thicker where their joint is bent.
    JOINTS.forEach(([m, n], k) => { for (let s = 0; s < 2; s++) { const e = (k < 2 ? 'H' : 'F') + (s ? 'R' : 'L'), i = this.number.get(m + e)! * 7, j = this.number.get(n + e)! * 7, d = Math.abs(b[i]! * b[j]! + b[i + 1]! * b[j + 1]! + b[i + 2]! * b[j + 2]! + b[i + 3]! * b[j + 3]!); this.uniforms.uSwell.value[1 + k + s * 5] = 0.008 * Math.min(1, 2 * Math.acos(Math.min(1, d)) / 1.2) } })
  }

  private hook(m: THREE.Material, key: string, change: (s: THREE.WebGLProgramParametersWithUniforms) => void) { m.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.uniforms); change(s) }; m.customProgramCacheKey = () => `beast ${key} ${this.own?.key ?? ''}` }
  private material(kind: 'SKIN' | 'FUR') {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.74, metalness: 0 }); if (kind === 'FUR') { m.alphaToCoverage = true; m.defines = { FUR: '' } } else m.defines = { RAWSKIN: '' }
    this.hook(m, kind, (s) => {
      s.vertexShader = `${kind === 'FUR' ? '#define FUR\n' : ''}${this.own?.glsl ?? BEND}${VERTEX}${s.vertexShader}`
      s.vertexShader = swap(s.vertexShader, '#include <beginnormal_vertex>', `${PLACE} vec3 objectNormal = skinN;`)
      s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', 'vec3 transformed = skin; vT = normalize(normalMatrix * OWN(along + skinN * .25));')
      s.vertexShader = swap(s.vertexShader, '#include <shadowmap_vertex>', `#include <shadowmap_vertex>
#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
vSunShadowWorldPosition.xyz = (modelMatrix * OWNP(vec4(beastAt(bend, rest) + skinN * (.010 + hairL * .5), 1.))).xyz;
#endif`)
      this.lit(s, COLOUR, NORMAL)
    })
    if (kind === 'FUR') share(m, 0.45)
    return m
  }
  /** Light and shade of hair for a shader that sets furBare, furK, furT, furTilt, furOpen. */
  private lit(s: THREE.WebGLProgramParametersWithUniforms, colour: string, normal: string) {
    let f = swap(s.fragmentShader, '#include <common>', `#include <common>\n${PIECE}`)
    f = swap(f, '#include <color_fragment>', `#include <color_fragment>\n${colour}`)
    f = swap(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(.78, .52, max(uWet.x, furGore)), .40, furBare); roughnessFactor = mix(roughnessFactor, .86, furRaw);')
    f = swap(f, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
    f = swap(f, '#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${DIRECT}`)
    f = swap(f, '#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SHADOW}`)
    f = swap(f, '#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= furOpen; reflectedLight.indirectSpecular *= furOpen * mix(.32, 1.05 * furOpen, furBare);')
    s.fragmentShader = f
  }
  /** Hair cards at throat, breast, tail and ears: a tuft of strands that ends ragged. */
  private cards() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.74, side: THREE.DoubleSide }); m.alphaToCoverage = true
    this.hook(m, 'STRIPS', (s) => {
      s.vertexShader = `attribute float aNear;\n#define FLESH_ID int(aNear + .5)\n${BEND}${GORE}attribute vec3 aV; attribute vec2 aCard; uniform vec4 uFur; varying vec2 vAt, vWay, vCard; flat varying float vId; varying vec4 vHair; varying vec3 vT; varying float vOpen, vHead, vSeam;\n${s.vertexShader}`
      s.vertexShader = swap(s.vertexShader, '#include <beginnormal_vertex>', 'mat2x4 bend = beastBend(); vec3 skinN = normalize(beastTurn(bend[0], normal)), along = beastTurn(bend[0], aV); vec3 objectNormal = skinN;')
      s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', 'vec3 transformed = beastAt(bend, position); vT = normalize(normalMatrix * along); vAt = uv; vWay = vec2(0.); vCard = aCard; vId = fract(float(gl_VertexID / 6) * .61803); vHair = vec4(aCard.y, .05, 1., 1.); vOpen = 1.; vHead = 1.; vSeam = 0.; vGore = goreAt(position); if (vGore.y > -.12 || vGore.z > 0.) transformed = vec3(0. / 0.);')
      s.fragmentShader = `varying vec2 vCard; flat varying float vId;\n${s.fragmentShader}`; this.lit(s, /* glsl */ `
{
  vec4 co = texture2D(tCoat, vAt, 3.5); float id = vId; vec2 q = vec2(vCard.x * .16 + id, vCard.y * .012 + id * 3.7); vec4 s = texture2D(tStrand, q);
  float x = abs(vCard.x - .5) * 2., ends = 1. - smoothstep(.5, 1., vCard.y + x * x * .35), px = length(fwidth(q)) * ${CELLS}., far = smoothstep(.5, 1.5, px); float cover = clamp((s.r * ends * 1.25 - .20 - .5 * vCard.y * vCard.y) / clamp(px * .4, .06, .5) + .5, 0., 1.);
  diffuseColor.a = mix(cover, ends * (1. - vCard.y) * .45, far) * smoothstep(0., .15, vCard.y); if (diffuseColor.a < .05) discard; furK = vCard.y; furEdge = vCard.y; furTilt = vec2((s.g - .5) * .5, (s.b - .5) * .6);
  diffuseColor.rgb = co.rgb * uTone * mix(uLook.y + .15, 1.12, vCard.y) * (1. + (s.g - .5) * .6); ${BLOODY('(s.b - .5) * .5', '1.')} furOpen = mix(.5, .95, vCard.y);
}`, 'if (!gl_FrontFacing) normal = -normal; furT = normalize(vT); normal = normalize(normal + furT * furTilt.y * .6);')
    })
    share(m, 0.45); return m
  }
  /** For the shadow map. */
  depth() {
    const m = new THREE.MeshDepthMaterial(); this.hook(m, 'DEPTH', (s) => { s.vertexShader = swap(`${this.own?.glsl ?? BEND}${s.vertexShader}`, '#include <begin_vertex>', 'vec3 transformed = beastAt(beastBend(), position);') }); return m
  }
  /** Says where every dot of the body went since the last picture, for a steady picture (steady.ts). Costs 2,400 triangles. */
  trail(horn?: THREE.BufferGeometry) {
    const was = { value: Array.from({ length: 88 }, () => new THREE.Vector4()) }, list: THREE.Mesh[] = [], bend = (n: string) => `mat2x4 ${n}(){ ivec4 b = ivec4(aBone + .5) * 2; vec4 r = vec4(0.), d = r, o = ${n}s[b.x]; for (int i = 0; i < 4; i++) { float w = dot(o, ${n}s[b[i]]) < 0. ? -aWeight[i] : aWeight[i]; r += ${n}s[b[i]] * w; d += ${n}s[b[i] + 1] * w; } float l = 1. / length(r); return mat2x4(r * l, d * l); }`
    const add = (g: THREE.BufferGeometry, vertexShader: string, more: Record<string, { value: unknown }>, after?: () => void) => {
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, uniforms: { ...views, uWasM: { value: new THREE.Matrix4() }, ...more }, vertexShader: `uniform mat4 uNow, uWas, uWasM; varying vec4 vNow, vWas;\n${vertexShader}`, fragmentShader: TRAIL_FRAG })), old = (m.material as THREE.ShaderMaterial).uniforms.uWasM!.value as THREE.Matrix4; let first = true
      m.layers.set(TRAIL); m.onBeforeRender = () => { if (first) { first = false; old.copy(m.matrixWorld); after?.() } }; m.onAfterRender = () => { old.copy(m.matrixWorld); after?.() }; list.push(m); return m
    }
    this.object.add(add(this.file.shell, `attribute vec4 aBone, aWeight, aWay; uniform vec4 nows[88], olds[88]; vec3 turn(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); } vec3 at(mat2x4 m, vec3 p){ vec4 q = m[0], d = m[1]; return turn(q, p) + 2. * (q.w * d.xyz - d.w * q.xyz + cross(q.xyz, d.xyz)); } ${bend('now')} ${bend('old')}
void main(){ vec3 p = position + normal * aWay.w * .55; vNow = uNow * modelMatrix * vec4(at(now(), p), 1.); vWas = uWas * uWasM * vec4(at(old(), p), 1.); gl_Position = vNow; }`, { nows: this.uniforms.uDual, olds: was }, () => { this.uniforms.uDual.value.forEach((v, i) => was.value[i]!.copy(v)) }))
    if (horn) this.head.add(add(horn, 'void main(){ vNow = uNow * modelMatrix * vec4(position, 1.); vWas = uWas * uWasM * vec4(position, 1.); gl_Position = vNow; }', {}))
    this.trails = list; return list
  }
  private trails: THREE.Mesh[] = []
  dispose() { for (const m of this.trails) (m.material as THREE.Material).dispose(); if (this.uniforms.tFlesh.value !== NONE) this.uniforms.tFlesh.value.dispose(); for (const m of [this.skin, this.fur, this.strips, ...(this.under ? [this.under] : [])]) (m.material as THREE.Material).dispose(); this.shells.dispose(); this.caster.traverse((o) => { const x = o as THREE.Mesh; if (x.isMesh) { (x.material as THREE.Material).dispose(); x.customDepthMaterial?.dispose() } }) }
}
