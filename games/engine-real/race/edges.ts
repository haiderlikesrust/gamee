import * as THREE from 'three'
import { clamp, lerp, noise, Rng, smooth } from '../../engine/math'
import { surface, type RealSurface, type SurfaceOptions } from '../surface'
import { Edge, EDGES, type EdgeRun, type RoadCourse } from './course'

// What stands along the road: steel rail, walls, kerbs, gutter, posts, boards.
// Everything is one long shape per material, sorted by metres of the lap. A
// window over it is drawn, near in full, farther on in fewer triangles, so the
// whole lap costs a handful of draw calls.

/** Pieces of the lap, about 60 m each. */
export const PIECES = 107
export interface Frame { s: number; x: number; y: number; z: number; /** To the left. */ lx: number; lz: number; /** Forward. */ fx: number; fz: number; up: number; dim: number; piece: number }
export const pieceOf = (c: RoadCourse, s: number) => { const n = Math.floor((((s % c.length) + c.length) % c.length) / c.length * PIECES); return n >= PIECES ? PIECES - 1 : n }
const P = new THREE.Vector3()
/** The road at a metre of it: middle, directions, slope. */
export function frame(c: RoadCourse, s: number): Frame { c.point(s, 0, P); const y = c.heading(s), i = Math.floor((((s % c.length) + c.length) % c.length) / c.step) % c.count; return { s, x: P.x, y: P.y, z: P.z, lx: Math.cos(y), lz: -Math.sin(y), fx: Math.sin(y), fz: Math.cos(y), up: c.slopes[i]!, dim: c.dim(s), piece: pieceOf(c, s) } }
/** Height of the ground beside the road, over the middle of the road. */
const groundAt = (c: RoadCourse, f: Frame, side: number) => c.point(f.s, side, P).y - f.y

/** Fractions as whole numbers. The same as from() with a function, which takes five times as long. */
function packed<T extends Int8Array | Uint8Array>(Kind: new (n: number) => T, l: number[], by: 127 | 255): T { const o = new Kind(l.length); if (by === 127) for (let i = 0; i < l.length; i++) o[i] = Math.round(l[i]! * 127); else for (let i = 0; i < l.length; i++) o[i] = l[i]! * 255; return o }
/** A long shape. Corners are given in metres left, metres over the middle of the road, metres along. */
export class Long {
  pos: number[] = []; nor: number[] = []; col: number[] = []; dim: number[] = []; /** The same place and normal in the axes of the road: left, up, metres along. */ private own: number[] = []; private face: number[] = []; private tris: number[][] = Array.from({ length: PIECES }, () => []); private r = 1; private g = 1; private b = 1
  /** Colour of what follows, linear. */
  tint(r: number, g = r, b = r) { this.r = r; this.g = g; this.b = b; return this }
  /** side, up, along; normal in the same axes. */
  at(f: Frame, side: number, up: number, along: number, ns: number, nu: number, na: number) {
    this.pos.push(f.x + f.lx * side + f.fx * along, f.y + up + f.up * along, f.z + f.lz * side + f.fz * along); const l = 1 / (Math.hypot(ns, nu, na) || 1); ns *= l; nu *= l; na *= l
    this.own.push(side, up, f.s + along); this.face.push(ns, nu, na); this.nor.push(f.lx * ns + f.fx * na, nu, f.lz * ns + f.fz * na); this.col.push(this.r, this.g, this.b); this.dim.push(f.dim); return this.pos.length / 3 - 1
  }
  tri(piece: number, a: number, b: number, c: number) { this.tris[piece]!.push(a, b, c) }
  /** Four corners, counter-clockwise seen from outside. The normal comes from them. */
  quad(piece: number, a: [Frame, number, number, number], b: [Frame, number, number, number], c: [Frame, number, number, number], d: [Frame, number, number, number]) {
    const i = [a, b, c, d].map(([f, s, u, o]) => this.at(f, s, u, o, 0, 1, 0)), f0 = a[0], p = this.pos, v = (k: number) => k * 3, [i0, i1, i2, i3] = i as [number, number, number, number]
    let ax = p[v(i2)]! - p[v(i0)]!, ay = p[v(i2) + 1]! - p[v(i0) + 1]!, az = p[v(i2) + 2]! - p[v(i0) + 2]!; const bx = p[v(i3)]! - p[v(i1)]!, by = p[v(i3) + 1]! - p[v(i1) + 1]!, bz = p[v(i3) + 2]! - p[v(i1) + 2]!
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = 1 / (Math.hypot(nx, ny, nz) || 1); ax = nx * l; ay = ny * l; az = nz * l
    for (const k of i) { this.nor[v(k)] = ax; this.nor[v(k) + 1] = ay; this.nor[v(k) + 2] = az; this.face[v(k)] = ax * f0.lx + az * f0.lz; this.face[v(k) + 1] = ay; this.face[v(k) + 2] = ax * f0.fx + az * f0.fz }
    this.tri(piece, i0, i1, i2); this.tri(piece, i0, i2, i3)
  }
  /** A box around a place, axes along the road. leave: 'under' drops the face nobody sees. lean: metres that the top moves to the left. */
  box(f: Frame, side: number, up0: number, up1: number, along: number, hs: number, ha: number, o: { under?: boolean; lean?: number; turn?: number; jitter?: () => number } = {}) {
    const t = o.turn ?? 0, ct = Math.cos(t), st = Math.sin(t), j = o.jitter, lean = o.lean ?? 0, k = (x: number, y: number, z: number): [Frame, number, number, number] => { const a = x * hs, b = z * ha; return [f, side + a * ct + b * st + (y ? lean : 0) + (j ? j() : 0), (y ? up1 : up0) + (j ? j() : 0), along - a * st + b * ct + (j ? j() : 0)] }
    const v = [k(-1, 0, -1), k(1, 0, -1), k(1, 0, 1), k(-1, 0, 1), k(-1, 1, -1), k(1, 1, -1), k(1, 1, 1), k(-1, 1, 1)], q = (a: number, b: number, c: number, d: number) => this.quad(f.piece, v[a]!, v[b]!, v[c]!, v[d]!)
    q(4, 7, 6, 5); q(0, 4, 5, 1); q(2, 6, 7, 3); q(1, 5, 6, 2); q(3, 7, 4, 0); if (o.under) q(0, 1, 2, 3)
  }
  /** Draws an outline along the road. shape gives [side, up] points; round: normals run smoothly around it. Seen from the side the points turn left. */
  sweep(frames: readonly Frame[], shape: (f: Frame, i: number) => readonly (readonly [number, number])[], o: { round?: boolean; flip?: boolean; ends?: boolean } = {}) {
    let before: number[] | null = null
    const shapes = frames.map((f, i) => shape(f, i)), n = shapes[0]!.length, sign = o.flip ? -1 : 1
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i]!, p = shapes[i]!, now: number[] = [], ahead = shapes[Math.min(i + 1, frames.length - 1)]!, back = shapes[Math.max(0, i - 1)]!, len = Math.max(0.01, (frames[Math.min(i + 1, frames.length - 1)]!.s - frames[Math.max(0, i - 1)]!.s + 1e5) % 1e5)
      const nor = (a: number, b: number): [number, number] => { const ds = p[b]![0] - p[a]![0], du = p[b]![1] - p[a]![1], l = Math.hypot(ds, du) || 1; return [(du / l) * sign, (-ds / l) * sign] }
      for (let k = 0; k < n - 1; k++) { const [u, v] = nor(k, k + 1), lean = (q: number) => -((ahead[q]![0] - back[q]![0]) * u + (ahead[q]![1] - back[q]![1]) * v) / len; if (o.round) { const [a, b] = k ? nor(k - 1, k) : [u, v], [c, d] = k < n - 2 ? nor(k + 1, k + 2) : [u, v]; now.push(this.at(f, p[k]![0], p[k]![1], 0, a + u, b + v, lean(k)), this.at(f, p[k + 1]![0], p[k + 1]![1], 0, c + u, d + v, lean(k + 1))) } else now.push(this.at(f, p[k]![0], p[k]![1], 0, u, v, lean(k)), this.at(f, p[k + 1]![0], p[k + 1]![1], 0, u, v, lean(k + 1))) }
      if (before) for (let k = 0; k < n - 1; k++) { const a = before[k * 2]!, b = before[k * 2 + 1]!, c = now[k * 2]!, d = now[k * 2 + 1]!, q = frames[i - 1]!.piece; if (o.flip) { this.tri(q, a, c, b); this.tri(q, b, c, d) } else { this.tri(q, a, b, c); this.tri(q, b, d, c) } }
      before = now
    }
    if (o.ends) for (const [i, g] of [[0, -1], [frames.length - 1, 1]] as const) { const f = frames[i]!, p = shapes[i]!, c = p.map(([s, u]) => this.at(f, s, u, 0, 0, 0, g)); for (let k = 1; k < c.length - 1; k++) if ((g < 0) === !!o.flip) this.tri(f.piece, c[0]!, c[k]!, c[k + 1]!); else this.tri(f.piece, c[0]!, c[k + 1]!, c[k]!) }
    return this
  }
  get size() { let n = 0; for (const t of this.tris) n += t.length; return n / 3 }
  /** The finished shape, once. Its triangles are stored twice in a row, so that a window may run across the finish line. The lists are given back: they were a third of the memory of the page. */
  build(colors = false): { g: THREE.BufferGeometry; starts: Int32Array } {
    const starts = new Int32Array(PIECES * 2 + 1), all = this.size * 3, idx = this.pos.length / 3 > 65535 ? new Uint32Array(all * 2) : new Uint16Array(all * 2); let o = 0
    for (let k = 0; k < PIECES * 2; k++) { starts[k] = o; const t = this.tris[k % PIECES]!; idx.set(t, o); o += t.length } starts[PIECES * 2] = o
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(packed(Int8Array, this.nor, 127), 3, true)); g.setAttribute('aDim', new THREE.BufferAttribute(packed(Uint8Array, this.dim, 255), 1, true))
    g.setAttribute('aOwn', new THREE.Float32BufferAttribute(this.own, 3)); // A face that leans a little along the road counts as parallel to it. Thousands of metres along would shear the photo.
    for (let i = 0; i < this.face.length; i += 3) { const x = this.face[i]!, y = this.face[i + 1]!, z = this.face[i + 2]!; if (Math.abs(z) > 0.9) { this.face[i] = this.face[i + 1] = 0; this.face[i + 2] = Math.sign(z) } else if (Math.abs(z) < 0.5) { const l = 1 / Math.hypot(x, y); this.face[i] = x * l; this.face[i + 1] = y * l; this.face[i + 2] = 0 } }
    g.setAttribute('aFace', new THREE.BufferAttribute(packed(Int8Array, this.face, 127), 3, true))
    if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); this.pos = []; this.nor = []; this.col = []; this.dim = []; this.own = []; this.face = []; this.tris = []; return { g, starts }
  }
}

/** A mesh that shows only a run of pieces of a long shape. */
export class Window extends THREE.Mesh {
  constructor(readonly part: { g: THREE.BufferGeometry; starts: Int32Array }, material: THREE.Material, cast = false) { super(part.g, material); this.frustumCulled = false; this.castShadow = cast; this.receiveShadow = true; this.userData.noBounce = true; this.matrixAutoUpdate = false }
  show(from: number, count: number) { const a = ((from % PIECES) + PIECES) % PIECES, s = this.part.starts, n = Math.min(PIECES, Math.max(0, count)), start = s[a]!, end = s[a + n]!; this.geometry.setDrawRange(start, end - start); this.visible = end > start }
}

/**
 * A photographed surface that knows how much sky its place sees, and the lamps of the tunnel. The photo lies in the axes of the road, not of the world: a wall in a bend turns
 * a little with every metre, and seen from the middle of the world, a thousand metres away, that would press the photo together.
 */
export function edgeSurface(name: RealSurface, o: SurfaceOptions, lamp: { value: THREE.Color }, loose = false): THREE.Material {
  const m = surface(name, { ...o, own: true }), base = m.onBeforeCompile, key = m.customProgramCacheKey
  m.onBeforeCompile = function (this: THREE.Material, s, r) {
    base.call(this, s, r); s.uniforms.uLampSoft = lamp
    s.vertexShader = s.vertexShader.replace('void main() {', 'attribute float aDim; varying float vDim;\nattribute vec3 aOwn, aFace;\nvoid main() {\nvDim = aDim;')
    if (!loose) { const v = s.vertexShader; s.vertexShader = v.replace('vRN = transformNormalByInverseViewMatrix(transformedNormal, viewMatrix);', 'vRP = aOwn; vRN = aFace;'); if (v === s.vertexShader) console.warn('The edges of the road do not fit surface() any more'); s.fragmentShader = s.fragmentShader.replace('normalize(cameraPosition - vRP)', 'N') }
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vDim; uniform vec3 uLampSoft;\nvoid main() {').replace('vec3 totalDiffuse =', '{ float out1 = smoothstep(.3, .9, vDim); reflectedLight.directDiffuse *= out1; reflectedLight.directSpecular *= out1; } reflectedLight.indirectDiffuse *= vDim; reflectedLight.indirectSpecular *= vDim;\nvec3 totalDiffuse =')
  }
  m.customProgramCacheKey = function (this: THREE.Material) { return `${key.call(this)}edge${loose ? 1 : 0}` }
  return m
}

/** Frames between two metres, at most step apart, both ends included. Every border between two pieces gets one, so that the coarse levels meet the fine ones without a hole. */
export function along(c: RoadCourse, from: number, to: number, step: number): Frame[] {
  const out: Frame[] = [], piece = c.length / PIECES, cuts = [from]; for (let k = Math.floor(from / piece) + 1; k * piece < to - 0.05; k++) if (k * piece > from + 0.05) cuts.push(k * piece); cuts.push(to)
  for (let k = 0; k < cuts.length - 1; k++) { const a = cuts[k]!, b = cuts[k + 1]!, n = Math.max(1, Math.round((b - a) / step)); for (let q = k ? 1 : 0; q <= n; q++) { const s = lerp(a, b, q / n), f = frame(c, Math.min(s, c.length - 1e-3)); if (q < n && s < c.length) f.piece = pieceOf(c, (a + b) / 2); else if (q === n && k < cuts.length - 2) f.piece = pieceOf(c, (b + cuts[k + 2]!) / 2); out.push(f) } }
  return out
}

export interface Edges { near: Window[]; middle: Window[]; far: Window[]; /** Outlines for the mirror: face, top and colour of the edge. */ outline(s: number, side: number): { face: number; top: number; /** Height of the band below its top, 0 when it stands on the ground. */ from: number; color: [number, number, number] } }
const HIGH: Record<Edge, number> = { [Edge.rail]: 0.74, [Edge.stone]: 0.92, [Edge.dry]: 0.72, [Edge.parapet]: 0.86, [Edge.tunnel]: 3, [Edge.block]: 0.86 }
const LOOK: Record<Edge, [number, number, number]> = { [Edge.rail]: [0.34, 0.34, 0.33], [Edge.stone]: [0.2, 0.175, 0.14], [Edge.dry]: [0.17, 0.15, 0.125], [Edge.parapet]: [0.3, 0.28, 0.24], [Edge.tunnel]: [0.25, 0.23, 0.2], [Edge.block]: [0.32, 0.31, 0.28] }

export function edges(c: RoadCourse, lamp: { value: THREE.Color }): Edges {
  const R = new Rng(77), steel = [new Long(), new Long(), new Long()], stone = [new Long(), new Long(), new Long()], dry = [new Long(), new Long(), new Long()], concrete = [new Long(), new Long(), new Long()], cap = [new Long(), new Long()], painted = [new Long(), new Long()], kerbs = [new Long(), new Long()], iron = new Long()
  const face = (f: Frame, g: number) => { const i = (((f.s % c.length) + c.length) % c.length) / c.step, a = Math.floor(i) % c.count, l = g > 0 ? c.faceL : c.faceR; return lerp(l[a]!, l[(a + 1) % c.count]!, i - Math.floor(i)) }
  const list: [EdgeRun, number][] = [...EDGES.left.map((r) => [r, 1] as [EdgeRun, number]), ...EDGES.right.map((r) => [r, -1] as [EdgeRun, number])]

  // ---- Steel rail, a wave of sheet on posts ----
  const BEAM: [number, number][] = [[0.03, 0.735], [0.004, 0.712], [0, 0.668], [0.078, 0.612], [0.078, 0.558], [0, 0.502], [0.004, 0.458], [0.03, 0.435]]
  const rail = (r: EdgeRun, g: number) => {
    // Nobody ever hit it exactly the same way twice.
    const push = (s: number) => 0.012 * noise(s / 5, g * 3, 61) + 0.07 * smooth((noise(s / 9, g * 7, 62) - 0.52) / 0.3), sink = (s: number) => 0.014 * noise(s / 7, g * 5, 63), wave = (pts: readonly [number, number][], more = 0) => (f: Frame) => { const d = face(f, g), y = groundAt(c, f, g * d), p = push(f.s); return pts.map(([o, u]) => [g * (d + o + p - more), y + u + sink(f.s)] as const) }
    steel[0]!.tint(1).sweep(along(c, r.from, r.to, 1.33), wave(BEAM), { round: true, flip: g < 0 }); steel[0]!.sweep(along(c, r.from, r.to, 2), wave(BEAM.map(([o, u]) => [o + 0.004, u] as [number, number])), { round: true, flip: g > 0 })
    for (const f of [g < 0, g > 0]) steel[1]!.tint(1).sweep(along(c, r.from, r.to, 4), wave([BEAM[1]!, BEAM[3]!, BEAM[4]!, BEAM[6]!]), { flip: f }); steel[2]!.tint(1).sweep(along(c, r.from, r.to, 12), wave([[0.02, 0.735], [0.02, 0.435]]), { flip: g < 0 })
    for (let s = r.from + 1, k = 0; s < r.to - 0.4; s += 2, k++) {
      const f = frame(c, s), d = face(f, g) + push(s), y = groundAt(c, f, g * (d + 0.17)), y1 = groundAt(c, f, g * d) + sink(s), lean = g * 0.02 * noise(s / 3, g, 64)
      steel[0]!.tint(0.94).box(f, g * (d + 0.175), y - 0.5, y1 + 0.7, 0, 0.05, 0.028, { lean }); steel[0]!.box(f, g * (d + 0.115), y1 + 0.52, y1 + 0.65, 0, 0.036, 0.07); steel[1]!.tint(0.94).box(f, g * (d + 0.16), y - 0.5, y1 + 0.69, 0, 0.06, 0.035)
      if (k % 2 === 0) { // A joint: one sheet lies over the next, held by eight bolts.
        const o = [-0.17, 0.17].map((a) => frame(c, s + a)); steel[0]!.tint(1.05).sweep(o, wave(BEAM, 0.0035), { round: true, flip: g < 0 })
        steel[0]!.tint(0.7); for (const a of [-0.11, 0.11]) for (const u of [0.69, 0.655, 0.515, 0.48]) bolt(steel[0]!, f, g * (d - 0.004 + (Math.abs(u - 0.585) < 0.08 ? 0.01 : 0)), y1 + u, a, g, 0.013)
      } else { steel[0]!.tint(0.7); bolt(steel[0]!, f, g * (d + 0.076), y1 + 0.585, 0, g, 0.017) }
      if (k % 6 === 3) { painted[0]!.tint(0.03).box(f, g * (d + 0.06), y1 + 0.735, y1 + 0.8, 0, 0.012, 0.05); painted[0]!.tint(g > 0 ? 0.6 : 0.62, g > 0 ? 0.57 : 0.2, g > 0 ? 0.5 : 0.02).box(f, g * (d + 0.045), y1 + 0.75, y1 + 0.795, 0, 0.006, 0.04) }
    }
  }
  /** Six-sided head of a bolt that looks at the road. */
  const bolt = (l: Long, f: Frame, side: number, up: number, a: number, g: number, r: number) => { const m = l.at(f, side - g * 0.011, up, a, -g, 0, 0), ring = [0, 1, 2, 3, 4, 5].map((k) => { const t = k * 1.047; return l.at(f, side - g * 0.004, up + Math.sin(t) * r, a + Math.cos(t) * r, -g * 0.7, Math.sin(t), Math.cos(t)) }); for (let k = 0; k < 6; k++) { const p = ring[k]!, q = ring[(k + 1) % 6]!; if (g > 0) l.tri(f.piece, m, q, p); else l.tri(f.piece, m, p, q) } }

  // ---- Walls ----
  const wall = (r: EdgeRun, g: number) => {
    const h = 0.8, W = 0.42, body = (f: Frame, o = 0) => { const d = face(f, g), y = groundAt(c, f, g * d), b = groundAt(c, f, g * (d + W)); const top = y + h + 0.03 * noise(f.s / 11, g, 65); return [[g * (d + 0.02 - o), y - 0.3], [g * (d + 0.02 - o), y + 0.02], [g * (d + 0.05), top], [g * (d + W - 0.03), top], [g * (d + W), Math.min(y, b) - 0.6]] as const }
    stone[0]!.tint(1).sweep(along(c, r.from, r.to, 2), (f) => body(f), { flip: g > 0, ends: true }); stone[1]!.tint(1).sweep(along(c, r.from, r.to, 4), (f) => { const p = body(f).slice(1).map(([a, b]) => [a, b] as [number, number]); p[1]![1] += 0.09; p[2]![1] += 0.09; return p }, { flip: g > 0 }); stone[2]!.tint(1).sweep(along(c, r.from, r.to, 12), (f) => { const p = body(f); return [p[1]!, [p[2]![0], p[2]![1] + 0.09], [p[3]![0], p[3]![1] + 0.09]] }, { flip: g > 0 })
    // Flat stones on top, each laid by hand.
    for (let s = r.from + 0.05; s < r.to - 0.2;) { const len = Math.min(R.range(0.52, 0.98), r.to - s), f = frame(c, s + len / 2), p = body(f), t = R.range(0.075, 0.11), k = R.range(0.8, 1.12); stone[0]!.tint(k, k * R.range(0.96, 1), k * R.range(0.9, 1)).box(f, g * (Math.abs(p[2]![0]) + 0.16 + R.range(-0.012, 0.012)), p[2]![1] - 0.01, p[2]![1] + t, 0, 0.235, len / 2 - 0.007, { under: true, turn: R.range(-0.012, 0.012), jitter: () => R.range(-0.006, 0.006) }); s += len }
  }
  /** A slab split from the rock: its outline is a little crooked, its upper edge is worn, its top is nearly flat. */
  const slab = (l: Long, f: Frame, side: number, up: number, t: number, hs: number, ha: number) => {
    const turn = R.range(-0.014, 0.014), tilt = R.range(-0.03, 0.03), pitch = R.range(-0.016, 0.016), n = 3, out: [number, number][] = [], long = (e: number) => { for (let k = 0; k < n; k++) { const z = (k / (n - 1)) * 2 - 1; out.push([e * (hs + R.range(-0.04, 0.022)), e * z * (ha - (k === 1 ? 0 : R.range(0, 0.008)))]) } }; long(1); long(-1)
    const p = (i: number, o: number, y: number): [Frame, number, number, number] => { const [a, z] = out[i % out.length]!, x = a * (1 - o / hs), w = z * (1 - o / ha); return [f, side + x + w * turn, up + y + x * tilt + w * pitch, w - x * turn] }, m = out.length, c1 = R.range(0.008, 0.018), low = Array.from({ length: m }, () => R.range(-0.008, 0.006))
    for (let i = 0; i < m; i++) { const j = (i + 1) % m; l.quad(f.piece, p(i, R.range(0, 0.008), low[i]! - 0.004), p(i, 0, t - c1), p(j, 0, t - c1), p(j, R.range(0, 0.008), low[j]! - 0.004)); l.quad(f.piece, p(i, 0, t - c1), p(i, c1 * 1.3, t), p(j, c1 * 1.3, t), p(j, 0, t - c1)) }
    const top = out.map((_, i) => p(i, c1 * 1.3, t)); l.quad(f.piece, top[0]!, top[5]!, top[4]!, top[1]!); l.quad(f.piece, top[1]!, top[4]!, top[3]!, top[2]!)
  }
  const dryWall = (r: EdgeRun, g: number) => {
    const W = 0.46, high = (s: number) => 0.6 + 0.1 * noise(s / 13, g * 2, 66) + 0.012 * noise(s / 1.1, g * 4, 67), belly = (s: number, u: number) => 0.045 * noise(s / 0.8, u * 4 + g * 9, 68) + 0.03 * noise(s / 5, u + g, 69)
    const body = (f: Frame, rich: boolean) => { const d = face(f, g), y = groundAt(c, f, g * d), b = groundAt(c, f, g * (d + W)), h = high(f.s); return rich ? [[g * (d + 0.02), y - 0.3], [g * (d + 0.02 + belly(f.s, 0)), y + 0.05], [g * (d + 0.05 + belly(f.s, 0.4)), y + h * 0.5], [g * (d + 0.09 + belly(f.s, 0.8)), y + h], [g * (d + W * 0.5), y + h + 0.03 * noise(f.s / 0.7, 3, 70)], [g * (d + W - 0.06), y + h - 0.02], [g * (d + W), Math.min(y, b) - 0.6]] as const : [[g * (d + 0.03), y], [g * (d + 0.08), y + h + 0.02], [g * (d + W - 0.05), y + h + 0.02], [g * (d + W), Math.min(y, b) - 0.6]] as const }
    dry[0]!.tint(1).sweep(along(c, r.from, r.to, 0.5), (f) => body(f, true), { flip: g > 0, ends: true }); dry[1]!.tint(1).sweep(along(c, r.from, r.to, 3), (f) => body(f, false), { flip: g > 0 }); dry[2]!.tint(1).sweep(along(c, r.from, r.to, 12), (f) => body(f, false).slice(0, 3), { flip: g > 0 })
    // Flat rough slabs in a bed of mortar, close together, a little over the edge of the wall on both sides.
    const bed = (f: Frame) => { const d = face(f, g); return groundAt(c, f, g * d) + high(f.s) }
    cap[0]!.tint(1.22, 1.24, 1.22).sweep(along(c, r.from, r.to, 0.7), (f) => { const d = face(f, g) + 0.25, y = bed(f), n = 0.018 * noise(f.s / 0.6, 5, 71); return [[g * (d - 0.17 + n), y - 0.05], [g * (d - 0.2 + n), y + 0.012], [g * (d - 0.215 + n), y + 0.064], [g * (d + 0.215 - n), y + 0.064], [g * (d + 0.17 - n), y - 0.05]] as const }, { flip: g > 0, ends: true })
    for (let s = r.from + 0.02; s < r.to - 0.15;) { const len = Math.min(R.range(0.34, 0.9), r.to - s), f = frame(c, s + len / 2), k = R.range(0.72, 1.08); slab(cap[0]!.tint(k, k * R.range(0.92, 1), k * R.range(0.84, 0.98)), f, g * (face(f, g) + 0.25 + R.range(-0.012, 0.012)), bed(f) + 0.012, R.range(0.066, 0.084), 0.262, len / 2 - 0.006); s += len }
    // From farther away one flat band, with the joints as changes of its tone.
    for (let s = r.from; s < r.to - 0.5;) { const e = Math.min(r.to, s + R.range(1.6, 3)), k = R.range(0.76, 1); cap[1]!.tint(k, k * 0.96, k * 0.9).sweep([frame(c, s), frame(c, e)], (f) => { const d = face(f, g) + 0.25, y = bed(f); return [[g * (d - 0.255), y + 0.012], [g * (d - 0.25), y + 0.098], [g * (d + 0.25), y + 0.098], [g * (d + 0.255), y + 0.012]] as const }, { flip: g > 0 }); s = e }
  }
  const blocks = (r: EdgeRun, g: number) => {
    const shape = (f: Frame) => { const d = face(f, g), y = groundAt(c, f, g * d) - 0.02; return [[g * d, y - 0.1], [g * d, y + 0.075], [g * (d + 0.17), y + 0.33], [g * (d + 0.225), y + 0.85], [g * (d + 0.245), y + 0.87], [g * (d + 0.375), y + 0.87], [g * (d + 0.395), y + 0.85], [g * (d + 0.45), y + 0.33], [g * (d + 0.62), y + 0.07], [g * (d + 0.62), y - 0.2]] as const }
    for (let s = r.from + 0.02; s < r.to - 0.5; s += 4) { const e = Math.min(r.to, s + 3.97), k = R.range(0.86, 1.08); concrete[0]!.tint(k).sweep([frame(c, s), frame(c, e)], shape, { flip: g > 0, ends: true }) }
    concrete[1]!.tint(1).sweep(along(c, r.from, r.to, 8), (f) => { const p = shape(f); return [p[1]!, p[2]!, p[3]!, p[6]!] }, { flip: g > 0 }); concrete[2]!.tint(1).sweep(along(c, r.from, r.to, 12), (f) => { const p = shape(f); return [p[1]!, p[3]!, p[6]!] }, { flip: g > 0 })
  }
  for (const [r, g] of list) { if (r.kind === Edge.rail) rail(r, g); else if (r.kind === Edge.stone) wall(r, g); else if (r.kind === Edge.dry) dryWall(r, g); else if (r.kind === Edge.block) blocks(r, g) }
  // A pillar wherever one kind meets the next.
  for (const [r, g] of list) { if (r.from === 0) continue; const f = frame(c, r.from), before = c.edge(r.from - 1, g), d = face(f, g), y = groundAt(c, f, g * d); if (before === r.kind || r.kind === Edge.tunnel || before === Edge.tunnel) continue; const big = r.kind === Edge.parapet || before === Edge.parapet, h = big ? 1.28 : 1.02, w = big ? 0.42 : 0.3; for (const l of [0, 1]) { concrete[l]!.tint(0.95).box(f, g * (d + w - 0.015), y - 0.9, y + h, 0, w, w); concrete[l]!.tint(1.04).box(f, g * (d + w - 0.015), y + h, y + h + 0.1, 0, w + 0.05, w + 0.05, { under: true }) } }

  // ---- Kerbs: painted blocks of one metre and a half ----
  for (const g of [1, -1]) {
    const k = g > 0 ? c.kerbL : c.kerbR
    for (let i = 0; i < c.count; i++) if (k[i]! > 0.02 && !(k[(i + c.count - 1) % c.count]! > 0.02)) {
      let e = i; while (k[e % c.count]! > 0.02) e++; const from = i * c.step, to = (e - 1) * c.step, n = Math.max(2, Math.round((to - from) / 1.5)), len = (to - from) / n
      const outline = (f: Frame) => { const a = Math.floor(f.s / c.step) % c.count, u = f.s / c.step - Math.floor(f.s / c.step), h = lerp(c.halves[a]!, c.halves[(a + 1) % c.count]!, u), p = lerp(k[a]!, k[(a + 1) % c.count]!, u); return [-0.05, 0.02, 0.14, 0.28, 0.44, 0.62, 0.78, 0.9, 1.0, 1.02].map((d, j) => [g * (h + d), groundAt(c, f, g * (h + d)) + (j === 0 || j === 9 ? -0.09 : 0.011 + 0.002 * p)] as const) }
      for (let b = 0; b < n; b++) { const s0 = from + b * len, red = b % 2 === 0, w = R.range(0.82, 1.08), fr = [0.006, 0.05, len / 2, len - 0.05, len - 0.006].map((o) => frame(c, s0 + o)); kerbs[0]!.tint((red ? 0.27 : 0.4) * w, (red ? 0.05 : 0.385) * w, (red ? 0.036 : 0.35) * w).sweep(fr, (f, j) => outline(f).map(([a, u], q) => [a, u - (q > 0 && q < 9 && (j === 0 || j === 4) ? 0.007 : 0)] as const), { round: true, flip: g > 0 }); if (b % 2 === 0) kerbs[1]!.tint(0.2, 0.1, 0.09); kerbs[1]!.sweep([frame(c, s0), frame(c, s0 + len)], (f) => { const o = outline(f); return [o[1]!, o[5]!, o[8]!] }, { round: true, flip: g > 0 }) }
      i = e
    }
  }

  // ---- Gutter under the rock wall, with iron grates ----
  {
    const g = -1, HALF = 5, shape = (f: Frame): readonly (readonly [number, number])[] => [0.03, 0.1, 0.3, 0.5, 0.62, 0.7].map((d, j) => [g * (HALF + d + 0.02), groundAt(c, f, g * (HALF + d + 0.02)) + [-0.07, 0.03, 0.01, 0.014, 0.05, -0.08][j]!] as const)
    for (const [a, b] of [[384, 470], [540, 976], [1160, 1980]] as const) { let from = a; const flush = (to: number) => { if (to - from > 3) { concrete[0]!.tint(0.86).sweep(along(c, from, to, 2), shape, { flip: g > 0 }); concrete[1]!.tint(0.86).sweep(along(c, from, to, 6), (f) => { const p = shape(f); return [p[1]!, p[2]!, p[4]!] }, { flip: g > 0 }) } }
      for (let s = a; s <= b; s += 1) { const i = Math.round(s / c.step) % c.count; if (c.kerbR[i]! > 0.01) { flush(s - 1); from = s + 2 } } flush(b)
      for (let s = a + 12; s < b; s += 31) { const f = frame(c, s), i = Math.round(s / c.step) % c.count; if (c.kerbR[i]! > 0.01) continue; const y = groundAt(c, f, g * 5.32) + 0.012; iron.tint(0.6); for (let k = -4; k <= 4; k++) iron.box(f, g * 5.32, y - 0.05, y + 0.004, k * 0.075, 0.2, 0.021); for (const e of [-0.2, 0.2]) iron.box(f, g * 5.32 + e, y - 0.05, y + 0.006, 0, 0.018, 0.34) }
    }
  }

  // ---- Posts with reflectors where there is no rail, boards in the tight bends ----
  for (const g of [1, -1]) for (let s = 20; s < c.length - 20;) {
    const i = Math.floor(s / c.step) % c.count, bend = Math.abs(c.bends[i]!), kind = c.edge(s, g); if ((kind === Edge.stone || kind === Edge.dry) && !c.bare(s, 14) && !(s < 520 || s > 5980)) {
      const f = frame(c, s), d = face(f, g) + 0.62, y = groundAt(c, f, g * d); for (const l of painted) { l.tint(0.62, 0.61, 0.58).box(f, g * d, y - 0.3, y + 1.12, 0, 0.05, 0.035, { lean: 0.01 * R.range(-1, 1) }); l.tint(0.018).box(f, g * d, y + 0.82, y + 1.0, 0, 0.053, 0.038) } painted[0]!.tint(g > 0 ? 0.75 : 0.7, g > 0 ? 0.72 : 0.22, g > 0 ? 0.66 : 0.02).box(f, g * d, y + 0.86, y + 0.96, 0, 0.022, 0.041)
    }
    s += bend > 1 / 260 ? 14 : 40
  }
  const m = (i: number) => ((i % c.count) + c.count) % c.count
  for (let i = 0; i < c.count; i++) { // The outside of every bend under 165 m.
    const tight = (j: number) => Math.abs(c.bends[m(j)]!) > 1 / 165; if (!tight(i) || tight(i - 1)) continue; let e = i; while (tight(e)) e++
    const g = c.bends[m((i + e) >> 1)]! > 0 ? -1 : 1, n = clamp(Math.round(((e - i) * c.step) / 19), 2, 6)
    for (let k = 0; k < n; k++) {
      const s = (i + ((e - i) * (k + 0.5)) / n) * c.step; if (c.bare(s, 16)) continue; const f = frame(c, s), d = face(f, g) + 0.85, y = groundAt(c, f, g * d), turn = -g * 0.62
      // Seen by whoever comes along the road: white arrows on black, pointing into the bend.
      const ct = Math.cos(turn), st = Math.sin(turn), at = (x: number, u: number, o: number): [Frame, number, number, number] => [f, g * d + x * ct + o * st, y + u, -x * st + o * ct]
      for (const l of painted) { l.tint(0.3).box(f, g * d, y - 0.4, y + 1.2, 0.03, 0.03, 0.03); l.tint(0.016).quad(f.piece, at(-0.36, 1.12, 0), at(-0.36, 1.84, 0), at(0.36, 1.84, 0), at(0.36, 1.12, 0)); l.tint(0.2).quad(f.piece, at(0.36, 1.12, 0.015), at(0.36, 1.84, 0.015), at(-0.36, 1.84, 0.015), at(-0.36, 1.12, 0.015)) }
      for (const l of painted) { l.tint(0.72, 0.7, 0.66); const w = g > 0 ? -1 : 1; for (const [y0, y1] of [[1.14, 1.48], [1.82, 1.48]] as const) for (const x of [0]) { const p = [[x - 0.26 * w, y0], [x + 0.02 * w, y0], [x + 0.28 * w, y1], [x, y1]].map(([a, b]) => at(a!, b!, -0.004)) as [[Frame, number, number, number], [Frame, number, number, number], [Frame, number, number, number], [Frame, number, number, number]]; if ((y0 < y1) === (w > 0)) l.quad(f.piece, p[0], p[3], p[2], p[1]); else l.quad(f.piece, p[0], p[1], p[2], p[3]) } }
    }
    i = e
  }

  const mat = {
    steel: edgeSurface('galvanised', { tint: '#9c9a93', gloss: 0.14, vertexColors: true, wear: 0.5, dirt: 0.6, dust: 0.15, base: false, doubleSided: false }, lamp), stone: edgeSurface('stone-wall', { vertexColors: true, dirt: 0.5, dust: 0.2, base: false }, lamp), dry: edgeSurface('stone-wall', { tint: '#8b7d68', vertexColors: true, dirt: 0.75, dust: 0.2, scale: 0.8, seed: 3, base: false }, lamp),
    cap: edgeSurface('concrete-panel', { tint: '#9a8f7d', vertexColors: true, wear: 0.15, dirt: 0.75, dust: 0.3, scale: 0.4, seed: 5, base: false }, lamp),
    concrete: edgeSurface('concrete', { tint: '#a09a8d', vertexColors: true, dirt: 0.7, dust: 0.2, base: false }, lamp), paint: edgeSurface('concrete-painted', { tint: '#ffffff', vertexColors: true, wear: 0.62, dirt: 0.55, dust: 0.25, base: false }, lamp), plain: edgeSurface('plastic', { tint: '#ffffff', vertexColors: true, wear: 0.1, dirt: 0.35, dust: 0.1, base: false, space: 'world' }, lamp), iron: edgeSurface('metal-rusted', { vertexColors: true, dirt: 0.6, base: false }, lamp),
  }
  const w = (l: Long, material: THREE.Material, cast = false) => new Window(l.build(true), material, cast)
  return {
    near: [w(steel[0]!, mat.steel, true), w(stone[0]!, mat.stone, true), w(dry[0]!, mat.dry, true), w(concrete[0]!, mat.concrete, true), w(painted[0]!, mat.plain, true), w(kerbs[0]!, mat.paint), w(iron, mat.iron), w(cap[0]!, mat.cap)],
    middle: [w(steel[1]!, mat.steel, true), w(stone[1]!, mat.stone, true), w(dry[1]!, mat.dry, true), w(concrete[1]!, mat.concrete, true), w(painted[1]!, mat.plain), w(kerbs[1]!, mat.paint), w(cap[1]!, mat.cap)],
    far: [w(steel[2]!, mat.steel), w(stone[2]!, mat.stone), w(dry[2]!, mat.dry), w(concrete[2]!, mat.concrete)],
    outline(s, side) { const k = c.edge(s, side), f = frame(c, s), d = face(f, side); return { face: d, top: groundAt(c, f, side * d) + HIGH[k], from: k === Edge.rail ? 0.32 : 0, color: LOOK[k] } },
  }
}
