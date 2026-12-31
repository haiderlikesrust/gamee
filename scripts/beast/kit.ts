// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable. Types are checked with: npx tsc --noEmit --strict --target es2022 --module esnext --moduleResolution bundler --skipLibCheck scripts/hero/kit.ts (without this line)
// Copy of scripts/hero/kit.ts of the racing team (27 Dec), so that both can go on without waiting for each other.
// The modelling tool of the hero vehicles. Runs in Node (tsx) and has no imports, so `unpack` also works in the page.
// +z forward, y up, x sideways, metres. Faces are counter-clockwise seen from outside. How to use it: README.md
export type V = readonly [number, number, number]
export type P2 = readonly [number, number]
export type Cage = { points: V[]; faces: number[][]; creases?: [number, number, number][] }
export type Material = 'paint' | 'carbon' | 'accent' | 'glass' | 'dark' | 'rubber' | 'bronze' | 'steel' | 'disc' | 'caliper' | 'leather' | 'mesh' | 'lamp-head' | 'lamp-tail' | 'exhaust'
/** Triangles with exact normals. A vertex exists twice where the surface has a hard edge. */
export type Mesh = { p: number[]; n: number[]; t: number[]; uv?: number[] }
export type Part = { name: string; material: Material; positions: Float32Array; normals: Float32Array; uvs?: Float32Array; shade?: Float32Array; index: Uint32Array }
/** Sharpness of an edge that never gets round. */
export const HARD = 10

// ---------------------------------------------------------------- vectors
export const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = (a: V) => Math.hypot(a[0], a[1], a[2])
export const unit = (a: V): V => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0] }
export const mix = (a: V, b: V, k: number): V => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
export const dist = (a: V, b: V) => len(sub(a, b))
const at3 = (a: ArrayLike<number>, i: number): V => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]

// ---------------------------------------------------------------- curves
/** Smooth curve through the points (centripetal Catmull-Rom), `n` pieces per span. */
export function curve(pts: readonly V[], n = 8, closed = false): V[] {
  const m = pts.length, out: V[] = []
  if (m < 3 && !closed) return resample(pts, n * (m - 1) + 1)
  const g = (i: number): V => closed ? pts[(i + m) % m] : i < 0 ? sub(mul(pts[0], 2), pts[1]) : i >= m ? sub(mul(pts[m - 1], 2), pts[m - 2]) : pts[i]
  for (let i = 0; i < (closed ? m : m - 1); i++) {
    const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2)
    const t1 = Math.sqrt(dist(a, b)) || 1e-6, t2 = t1 + (Math.sqrt(dist(b, c)) || 1e-6), t3 = t2 + (Math.sqrt(dist(c, d)) || 1e-6)
    for (let k = 0; k < n; k++) {
      const t = t1 + (t2 - t1) * (k / n)
      const A = mix(a, b, t / t1), B = mix(b, c, (t - t1) / (t2 - t1)), C = mix(c, d, (t - t2) / (t3 - t2))
      out.push(mix(mix(A, B, t / t2), mix(B, C, (t - t1) / (t3 - t1)), (t - t1) / (t2 - t1)))
    }
  }
  if (!closed) out.push(pts[m - 1])
  return out
}
export const lengthOf = (c: readonly V[]) => c.reduce((s, p, i) => i ? s + dist(p, c[i - 1]) : 0, 0)
/** Point at 0..1 of the length of a line. */
export function along(c: readonly V[], t: number): V {
  let want = lengthOf(c) * Math.min(1, Math.max(0, t))
  for (let i = 1; i < c.length; i++) { const d = dist(c[i], c[i - 1]); if (want <= d || i === c.length - 1) return mix(c[i - 1], c[i], d ? Math.min(1, want / d) : 0); want -= d }
  return c[0]
}
/** `n` points at even distances, or at the given places 0..1. */
export const resample = (c: readonly V[], n: number | readonly number[]): V[] => (typeof n === 'number' ? Array.from({ length: n }, (_, i) => i / (n - 1)) : n).map((t) => along(c, t))
/** Point of a line where one coordinate has a value: `whereIs(shoulder, 'z', 0.4)`. */
export function whereIs(c: readonly V[], axis: 'x' | 'y' | 'z', value: number): V {
  const a = 'xyz'.indexOf(axis)
  for (let i = 1; i < c.length; i++) { const p = c[i - 1][a], q = c[i][a]; if ((p - value) * (q - value) <= 0 && p !== q) return mix(c[i - 1], c[i], (value - p) / (q - p)) }
  return Math.abs(c[0][a] - value) < Math.abs(c[c.length - 1][a] - value) ? c[0] : c[c.length - 1]
}
/** The piece of a line between two values of one coordinate, ends included. */
export function between(c: readonly V[], axis: 'x' | 'y' | 'z', from: number, to: number): V[] {
  const a = 'xyz'.indexOf(axis), up = from < to, lo = Math.min(from, to), hi = Math.max(from, to)
  const mid = c.filter((p) => p[a] > lo + 1e-6 && p[a] < hi - 1e-6).sort((p, q) => up ? p[a] - q[a] : q[a] - p[a])
  return [whereIs(c, axis, from), ...mid, whereIs(c, axis, to)]
}

// ---------------------------------------------------------------- cages
/** Rows of points (all of the same length) joined to quads. Seen from outside: rows go up, points go to the right. `flip` turns it round. */
export function rows(r: readonly (readonly V[])[], o: { closed?: boolean; ring?: boolean; flip?: boolean } = {}): Cage {
  const w = r[0].length, h = r.length, faces: number[][] = []
  if (r.some((q) => q.length !== w)) throw new Error(`rows need the same number of points: ${r.map((q) => q.length).join(', ')}`)
  for (let i = 0; i < (o.ring ? h : h - 1); i++) for (let k = 0; k < (o.closed ? w : w - 1); k++) {
    const i1 = (i + 1) % h, k1 = (k + 1) % w, f = [i * w + k, i * w + k1, i1 * w + k1, i1 * w + k]
    faces.push(o.flip ? f.reverse() : f)
  }
  return weldCage({ points: r.flat() as V[], faces })
}
/** Cage between lines that may have different numbers of points; every line gets `n` points (or the places 0..1). */
export const skin = (lines: readonly (readonly V[])[], n: number | readonly number[], o: { flip?: boolean; closed?: boolean } = {}) => rows(lines.map((l) => resample(l, n)), o)

/** Points with names, for shapes that are not a grid: `const s = sketch(); s.p('a', [0,1,0]); s.face('a','b','c','d'); s.crease('a b c', 3); s.cage()` */
export function sketch() {
  const id = new Map<string, number>(), points: V[] = [], faces: number[][] = [], creases: [number, number, number][] = []
  const n = (k: string) => { const i = id.get(k); if (i === undefined) throw new Error(`no point named ${k}`); return i }
  const self = {
    p(name: string, v: V) { if (id.has(name)) points[n(name)] = v; else { id.set(name, points.length); points.push(v) } return self },
    row(name: string, vs: readonly V[]) { vs.forEach((v, i) => self.p(name + i, v)); return self },
    at: (name: string) => points[n(name)],
    face(...names: string[]) { faces.push(names.flatMap((k) => k.split(' ')).map(n)); return self },
    /** Quads between two rows made with `row`. */
    join(a: string, b: string, count: number, from = 0) { for (let i = from; i < from + count - 1; i++) faces.push([n(a + i), n(a + (i + 1)), n(b + (i + 1)), n(b + i)]); return self },
    crease(path: string, s = HARD) { const q = path.split(' ').map(n); for (let i = 1; i < q.length; i++) creases.push([q[i - 1], q[i], s]); return self },
    cage: (): Cage => ({ points: [...points], faces: faces.map((f) => [...f]), creases: [...creases] }),
  }
  return self
}

export function weldCage(c: Cage, eps = 2e-5): Cage {
  const seen = new Map<string, number>(), map: number[] = [], points: V[] = [], q = (v: number) => Math.round(v / eps)
  c.points.forEach((p, i) => {
    let hit = -1
    for (let a = 0; a < 8 && hit < 0; a++) { const k = `${q(p[0] + (a & 1 ? eps / 2 : -eps / 2))},${q(p[1] + (a & 2 ? eps / 2 : -eps / 2))},${q(p[2] + (a & 4 ? eps / 2 : -eps / 2))}`; const s = seen.get(k); if (s !== undefined && dist(points[s], p) < eps) hit = s }
    if (hit < 0) { hit = points.length; points.push(p); for (let a = 0; a < 8; a++) seen.set(`${q(p[0] + (a & 1 ? eps / 2 : -eps / 2))},${q(p[1] + (a & 2 ? eps / 2 : -eps / 2))},${q(p[2] + (a & 4 ? eps / 2 : -eps / 2))}`, hit) }
    map[i] = hit
  })
  const faces = c.faces.map((f) => f.map((i) => map[i]).filter((v, i, a) => v !== a[(i + 1) % a.length])).filter((f) => f.length > 2)
  return { points, faces, creases: c.creases?.map(([a, b, s]) => [map[a], map[b], s] as [number, number, number]).filter(([a, b]) => a !== b) }
}
/** Several cages as one; points that touch become one point. */
export function joinCages(...cs: Cage[]): Cage {
  const points: V[] = [], faces: number[][] = [], creases: [number, number, number][] = []
  for (const c of cs) { const o = points.length; points.push(...c.points); for (const f of c.faces) faces.push(f.map((i) => i + o)); for (const [a, b, s] of c.creases ?? []) creases.push([a + o, b + o, s]) }
  return weldCage({ points, faces, creases })
}
export const moveCage = (c: Cage, f: (p: V, i: number) => V): Cage => ({ ...c, points: c.points.map(f) })
export const flipCage = (c: Cage): Cage => ({ ...c, faces: c.faces.map((f) => [...f].reverse()) })
/** Adds the other half over x = 0. Points nearer than `eps` to the middle are put on it and shared. */
export function mirror(c: Cage, eps = 1e-3): Cage {
  const half = moveCage(c, (p) => Math.abs(p[0]) < eps ? [0, p[1], p[2]] : p)
  return joinCages(half, flipCage(moveCage(half, (p) => [-p[0] || 0, p[1], p[2]])))
}
/** Numbers of the points along a line, for creases: nearest cage point to each given point, joined over cage edges. */
export function pathOn(c: Cage, line: readonly V[]): number[] {
  const near = (v: V) => { let b = 0, d = Infinity; c.points.forEach((p, i) => { const e = dist(p, v); if (e < d) { d = e; b = i } }); return b }
  const nb: Set<number>[] = c.points.map(() => new Set())
  for (const f of c.faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; nb[a].add(b); nb[b].add(a) })
  const stops = line.map(near).filter((v, i, a) => !i || v !== a[i - 1]), out = [stops[0]]
  for (let i = 1; i < stops.length; i++) { // shortest way over the edges
    const goal = stops[i], best = new Map([[out[out.length - 1], 0]]), from = new Map<number, number>(), open = new Set(best.keys())
    while (open.size) {
      let a = -1; for (const o of open) if (a < 0 || best.get(o)! < best.get(a)!) a = o
      open.delete(a); if (a === goal) break
      for (const b of nb[a]) { const d = best.get(a)! + dist(c.points[a], c.points[b]); if (d < (best.get(b) ?? Infinity)) { best.set(b, d); from.set(b, a); open.add(b) } }
    }
    const way: number[] = []; for (let a = goal; a !== out[out.length - 1] && from.has(a); a = from.get(a)!) way.push(a)
    out.push(...way.reverse())
  }
  return out
}
/** Marks edges as sharp: along a line of points, or every edge between points for which the test says yes. 1 = soft bend, 2 to 3 = car-body crease, HARD = knife edge with split normals. */
export function crease(c: Cage, where: readonly V[] | ((a: V, b: V) => boolean), s = HARD): Cage {
  const add: [number, number, number][] = []
  if (typeof where === 'function') { const done = new Set<string>(); for (const f of c.faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length], k = a < b ? `${a},${b}` : `${b},${a}`; if (!done.has(k) && where(c.points[a], c.points[b])) { done.add(k); add.push([a, b, s]) } }) }
  else { const p = pathOn(c, where); for (let i = 1; i < p.length; i++) add.push([p[i - 1], p[i], s]) }
  return { ...c, creases: [...(c.creases ?? []), ...add] }
}
export function faceNormal(c: Cage, f: readonly number[]): V {
  let n: V = [0, 0, 0]; for (let i = 0; i < f.length; i++) n = add(n, cross(c.points[f[i]], c.points[f[(i + 1) % f.length]]))
  return unit(n)
}
/** Faces whose middle passes the test, for extrude and inset. */
export const pick = (c: Cage, test: (mid: V, normal: V) => boolean) => c.faces.map((f, i) => test(mul(f.reduce((s, k) => add(s, c.points[k]), [0, 0, 0] as V), 1 / f.length), faceNormal(c, f)) ? i : -1).filter((i) => i >= 0)
const rim = (c: Cage, which: readonly number[]) => {
  const own = new Set<string>(); for (const i of which) c.faces[i].forEach((a, k, f) => own.add(`${a},${f[(k + 1) % f.length]}`))
  return [...own].map((k) => k.split(',').map(Number) as [number, number]).filter(([a, b]) => !own.has(`${b},${a}`))
}
/** Pulls faces out (a number: along their normals, a vector: that way) and builds the walls. The faces keep their numbers. */
export function extrude(c: Cage, which: readonly number[], by: number | V, sharp = 0): Cage {
  const set = new Set(which), points = [...c.points], map = new Map<number, number>(), nrm = new Map<number, V>()
  for (const i of which) { const n = faceNormal(c, c.faces[i]); for (const k of c.faces[i]) nrm.set(k, add(nrm.get(k) ?? [0, 0, 0], n)) }
  for (const [k, n] of nrm) { map.set(k, points.length); points.push(typeof by === 'number' ? add(c.points[k], unit(n), by) : add(c.points[k], by)) }
  const faces = c.faces.map((f, i) => set.has(i) ? f.map((k) => map.get(k)!) : f), creases = [...(c.creases ?? [])]
  for (const [a, b] of rim(c, which)) { faces.push([a, b, map.get(b)!, map.get(a)!]); if (sharp) creases.push([a, b, sharp], [map.get(a)!, map.get(b)!, sharp]) }
  return { points, faces, creases }
}
/** Shrinks a group of faces by `d` metres from its rim and puts a ring of faces around it. The faces keep their numbers. */
export function inset(c: Cage, which: readonly number[], d: number): Cage {
  const set = new Set(which), edge = rim(c, which), pull = new Map<number, V>(), points = [...c.points], map = new Map<number, number>()
  const nOf = new Map<number, V>(); for (const i of which) for (const k of c.faces[i]) nOf.set(k, add(nOf.get(k) ?? [0, 0, 0], faceNormal(c, c.faces[i])))
  const dirs = new Map<number, V[]>()
  for (const [a, b] of edge) for (const k of [a, b]) dirs.set(k, [...(dirs.get(k) ?? []), unit(cross(unit(nOf.get(k)!), sub(c.points[b], c.points[a])))])
  for (const [k, l] of dirs) { const m = unit(l.reduce((s, v) => add(s, v), [0, 0, 0] as V)); pull.set(k, mul(m, d / Math.max(0.3, dot(m, l[0])))) }
  for (const [k, v] of pull) { map.set(k, points.length); points.push(add(c.points[k], v)) }
  const faces = c.faces.map((f, i) => set.has(i) ? f.map((k) => map.get(k) ?? k) : f)
  for (const [a, b] of edge) faces.push([a, b, map.get(b)!, map.get(a)!])
  return { points, faces, creases: c.creases }
}

// ---------------------------------------------------------------- Catmull-Clark
type Topo = { P: V[]; F: number[][]; sharp: Map<number, number> }
const BIG = 4194304
const ek = (a: number, b: number) => a < b ? a * BIG + b : b * BIG + a
/** Smooth surface of a cage: `level` rounds of Catmull-Clark, then the exact limit position and limit normal of every vertex. */
export function subdivide(c: Cage, level = 3): Mesh {
  let T: Topo = { P: c.points, F: c.faces, sharp: new Map() }
  for (const [a, b, s] of c.creases ?? []) T.sharp.set(ek(a, b), Math.max(s >= HARD ? 1e9 : s, T.sharp.get(ek(a, b)) ?? 0))
  // the first round makes everything quads, so there is always at least one
  for (let l = 0; l < Math.max(1, level); l++) T = refine(T)
  return limit(T)
}
function refine({ P, F, sharp }: Topo): Topo {
  const E = new Map<number, { a: number; b: number; f: number[]; id: number }>(), out: V[] = P.map((p) => p), fp: number[] = []
  const vf: number[][] = P.map(() => []), ve: number[][] = P.map(() => [])
  F.forEach((f, i) => {
    let s: V = [0, 0, 0]; for (const k of f) { s = add(s, P[k]); vf[k].push(i) }
    fp.push(out.length); out.push(mul(s, 1 / f.length))
    f.forEach((a, k) => { const b = f[(k + 1) % f.length], key = ek(a, b), e = E.get(key); if (e) e.f.push(i); else { E.set(key, { a, b, f: [i], id: 0 }); ve[a].push(key); ve[b].push(key) } })
  })
  const next = new Map<number, number>(), sOf = (k: number) => { const e = E.get(k)!; return e.f.length !== 2 ? 1e9 : sharp.get(k) ?? 0 }
  for (const [k, e] of E) {
    const m = mix(P[e.a], P[e.b], 0.5), s = sOf(k); e.id = out.length
    if (s >= 1) out.push(m)
    else { const sm = mul(add(add(mul(m, 2), out[fp[e.f[0]]]), out[fp[e.f[1]]]), 0.25); out.push(s > 0 ? mix(sm, m, s) : sm) }
    if (s > 1 && e.f.length === 2) { next.set(ek(e.a, e.id), s >= 1e6 ? s : s - 1); next.set(ek(e.b, e.id), s >= 1e6 ? s : s - 1) }
  }
  P.forEach((p, i) => {
    const n = ve[i].length; if (!n) return
    const hard = ve[i].filter((k) => sOf(k) > 0), avg = hard.length ? hard.reduce((s, k) => s + Math.min(2, sOf(k)), 0) / hard.length : 0
    let smooth: V = p
    if (hard.length < 2 || avg < 1) {
      let q: V = [0, 0, 0], r: V = [0, 0, 0]
      for (const f of vf[i]) q = add(q, out[fp[f]], 1 / vf[i].length)
      for (const k of ve[i]) { const e = E.get(k)!; r = add(r, mix(P[e.a], P[e.b], 0.5), 1 / n) }
      smooth = mul(add(add(q, r, 2), p, n - 3), 1 / n)
    }
    if (hard.length < 2) { out[i] = smooth; return }
    let to = p // three or more sharp edges, or the corner of an open sheet: stays where it is
    if (hard.length === 2 && !(vf[i].length === 1)) { const o = hard.map((k) => { const e = E.get(k)!; return P[e.a === i ? e.b : e.a] }); to = add(add(mul(p, 0.75), o[0], 0.125), o[1], 0.125) }
    out[i] = avg >= 1 ? to : mix(smooth, to, avg)
  })
  const faces: number[][] = []
  F.forEach((f, i) => f.forEach((a, k) => faces.push([a, E.get(ek(a, f[(k + 1) % f.length]))!.id, fp[i], E.get(ek(a, f[(k + f.length - 1) % f.length]))!.id])))
  return { P: out, F: faces, sharp: next }
}
function limit({ P, F, sharp }: Topo): Mesh {
  const he = new Map<number, number>(), m: Mesh = { p: [], n: [], t: [] } // directed edge a>b : face
  F.forEach((f, i) => f.forEach((a, k) => he.set(a * BIG + f[(k + 1) % 4], i)))
  const some: number[] = []; F.forEach((f, i) => f.forEach((a) => { some[a] = i }))
  const corner = new Map<number, number>(), emit = (p: V, n: V) => { m.p.push(p[0], p[1], p[2]); m.n.push(n[0], n[1], n[2]); return m.p.length / 3 - 1 }
  const isHard = (a: number, b: number) => !he.has(a * BIG + b) || !he.has(b * BIG + a) || (sharp.get(ek(a, b)) ?? 0) >= 1
  const count = new Map<number, number>(); for (const f of F) for (const a of f) count.set(a, (count.get(a) ?? 0) + 1)
  P.forEach((p, v) => {
    if (some[v] === undefined) return
    const nextEdge = (f: number) => { const q = F[f], k = q.indexOf(v); return q[(k + 3) % 4] } // other side of the face, counter-clockwise
    const firstEdge = (f: number) => { const q = F[f], k = q.indexOf(v); return q[(k + 1) % 4] }
    const diag = (f: number) => { const q = F[f], k = q.indexOf(v); return q[(k + 2) % 4] }
    // walk clockwise to a border or a hard edge, if there is one
    let start = some[v], g = 0
    while (g++ < 64) { const e = firstEdge(start); if (isHard(v, e)) break; const f = he.get(e * BIG + v); if (f === undefined || f === some[v]) break; start = f }
    // sectors between hard edges, counter-clockwise
    const secs: { f: number[]; e: number[] }[] = []; let f = start, cur = { f: [] as number[], e: [firstEdge(start)] }, loop = false
    for (g = 0; g < 64; g++) {
      cur.f.push(f); const e = nextEdge(f); cur.e.push(e); const nf = he.get(v * BIG + e)
      if (isHard(v, e)) { secs.push(cur); cur = { f: [], e: [e] } }
      if (nf === undefined || nf === start) { loop = nf === start; break }
      f = nf
    }
    if (cur.f.length) { if (secs.length && loop) { secs[0].f.unshift(...cur.f); secs[0].e.unshift(...cur.e.slice(0, -1)) } else secs.push(cur) }
    const total = count.get(v)!, seen = secs.reduce((s, q) => s + q.f.length, 0)
    const hardEdges = new Set(secs.flatMap((s) => [s.e[0], s.e[s.e.length - 1]].filter((e) => isHard(v, e))))
    if (hardEdges.size < 2 && loop) { // smooth all round (or the end of a crease)
      const s = secs[0], k = s.f.length
      if (secs.length > 1) { s.f = secs.flatMap((q) => q.f) }
      let q = mul(p, k * k), t1: V = [0, 0, 0], t2: V = [0, 0, 0]
      const th = 2 * Math.PI / k, ct = Math.cos(th), lam = 5 / 16 + (ct + Math.cos(th / 2) * Math.sqrt(2 * (9 + ct))) / 16, fs = 1 / (4 * lam - 1)
      for (let i = 0; i < k; i++) {
        const e = P[s.e[i]], d = P[diag(s.f[i])]
        q = add(add(q, e, 4), d)
        t1 = add(add(t1, e, 4 * Math.cos(i * th)), d, fs * (Math.cos(i * th) + Math.cos((i + 1) * th)))
        t2 = add(add(t2, e, 4 * Math.sin(i * th)), d, fs * (Math.sin(i * th) + Math.sin((i + 1) * th)))
      }
      const id = emit(mul(q, 1 / (k * (k + 5))), unit(cross(t1, t2)))
      for (const f of s.f) corner.set(f * 4 + F[f].indexOf(v), id)
      return
    }
    const isCorner = hardEdges.size !== 2 || (total === 1)
    const ends = [...hardEdges], pos = isCorner ? p : mul(add(add(mul(p, 4), P[ends[0]]), P[ends[1]]), 1 / 6)
    for (const s of secs) {
      const k = s.f.length, a = P[s.e[0]], b = P[s.e[k]]
      let n: V
      if (isCorner || k === 1) { n = [0, 0, 0]; for (let i = 0; i < k; i++) n = add(n, unit(cross(sub(P[s.e[i]], p), sub(P[s.e[i + 1]], p)))) }
      else {
        const th = Math.PI / k, ct = Math.cos(th), R = (ct + 1) / Math.sin(th)
        let t2 = add(add(mul(p, 4 * R * (ct - 1)), a, -R * (1 + 2 * ct)), b, -R * (1 + 2 * ct))
        for (let i = 1; i < k; i++) t2 = add(t2, P[s.e[i]], 4 * Math.sin(th * i))
        for (let i = 0; i < k; i++) t2 = add(t2, P[diag(s.f[i])], Math.sin(th * i) + Math.sin(th * (i + 1)))
        n = cross(sub(a, b), t2)
      }
      const id = emit(pos, unit(n)); for (const f of s.f) corner.set(f * 4 + F[f].indexOf(v), id)
    }
    if (seen < total) { // sheets that only touch in this point
      F.forEach((q, f) => { const k = q.indexOf(v); if (k >= 0 && !corner.has(f * 4 + k)) corner.set(f * 4 + k, emit(p, unit(cross(sub(P[q[(k + 1) % 4]], p), sub(P[q[(k + 3) % 4]], p))))) })
    }
  })
  F.forEach((f, i) => { // the shorter diagonal
    const q = [0, 1, 2, 3].map((k) => corner.get(i * 4 + k)!), c = q.map((k) => at3(m.p, k))
    if (dist(c[0], c[2]) <= dist(c[1], c[3])) m.t.push(q[0], q[1], q[2], q[0], q[2], q[3]); else m.t.push(q[0], q[1], q[3], q[1], q[2], q[3])
  })
  return m
}

// ---------------------------------------------------------------- meshes
export const vert = (m: Mesh, i: number) => at3(m.p, i)
export const norm = (m: Mesh, i: number) => at3(m.n, i)
export function joinMeshes(...ms: Mesh[]): Mesh {
  const o: Mesh = { p: [], n: [], t: [] }, uv = ms.some((m) => m.uv); if (uv) o.uv = []
  for (const m of ms) {
    const k = o.p.length / 3
    for (const v of m.p) o.p.push(v)
    for (const v of m.n) o.n.push(v)
    for (const i of m.t) o.t.push(i + k)
    if (uv) for (let i = 0; i < m.p.length / 3 * 2; i++) o.uv!.push(m.uv ? m.uv[i] : 0)
  }
  return o
}
/** Moves a mesh; `f` gets position and returns the new one, `g` the same for directions (default: only moved). */
export function moved(m: Mesh, f: (p: V) => V, g: (n: V) => V = (n) => n): Mesh {
  const p: number[] = [], n: number[] = []
  for (let i = 0; i < m.p.length / 3; i++) { p.push(...f(vert(m, i))); n.push(...unit(g(norm(m, i)))) }
  return { ...m, p, n }
}
export const shifted = (m: Mesh, by: V) => moved(m, (p) => add(p, by))
/** Turns round an axis through `at` by radians. */
export function turned(m: Mesh, axis: V, angle: number, at: V = [0, 0, 0]): Mesh {
  const k = unit(axis), c = Math.cos(angle), s = Math.sin(angle), r = (v: V): V => add(add(mul(v, c), cross(k, v), s), k, dot(k, v) * (1 - c))
  return moved(m, (p) => add(r(sub(p, at)), at), r)
}
export const flipped = (m: Mesh): Mesh => { const t = [...m.t]; for (let i = 0; i < t.length; i += 3) [t[i], t[i + 1]] = [t[i + 1], t[i]]; return { ...m, t, n: m.n.map((v) => -v) } }
/** The same thing on the other side of the car. */
export const mirrored = (m: Mesh): Mesh => { const t = [...m.t]; for (let i = 0; i < t.length; i += 3) [t[i], t[i + 1]] = [t[i + 1], t[i]]; return { ...m, t, p: m.p.map((v, i) => i % 3 ? v : -v), n: m.n.map((v, i) => i % 3 ? v : -v) } }
export const both = (m: Mesh) => joinMeshes(m, mirrored(m))
/** Uvs in metres times `scale`, projected along the main direction of each normal (for the weave of carbon). */
export const uvBox = (m: Mesh, scale = 1): Mesh => {
  // a triangle needs one projection, so corners are given out anew
  const o: Mesh = { p: [], n: [], t: [], uv: [] }, seen = new Map<string, number>()
  for (let i = 0; i < m.t.length; i += 3) {
    const [a, b, c] = [m.t[i], m.t[i + 1], m.t[i + 2]], n = cross(sub(vert(m, b), vert(m, a)), sub(vert(m, c), vert(m, a))).map(Math.abs), ax = n[0] > n[1] * 1.001 && n[0] > n[2] ? 0 : n[1] >= n[2] ? 1 : 2
    for (const k of [a, b, c]) { const key = k + ',' + ax; let id = seen.get(key); if (id === undefined) { const p = vert(m, k), q = norm(m, k); id = o.p.length / 3; seen.set(key, id); o.p.push(...p); o.n.push(...q); o.uv!.push((ax === 0 ? p[2] : p[0]) * scale, (ax === 1 ? p[2] : p[1]) * scale) } o.t.push(id) }
  }
  return o
}
/** Any triangles, normals by angle: edges bent more than `hard` degrees stay sharp. */
export function shadeByAngle(p: readonly V[], tris: readonly number[], hard = 35): Mesh {
  const w = weldCage({ points: [...p], faces: Array.from({ length: tris.length / 3 }, (_, i) => [tris[i * 3], tris[i * 3 + 1], tris[i * 3 + 2]]) }), fn = w.faces.map((f) => faceNormal(w, f)), of: number[][] = w.points.map(() => [])
  w.faces.forEach((f, i) => f.forEach((k) => of[k].push(i)))
  const m: Mesh = { p: [], n: [], t: [] }, lim = Math.cos(hard * Math.PI / 180), seen = new Map<string, number>()
  w.faces.forEach((f, i) => f.forEach((k, c) => {
    let n: V = [0, 0, 0]
    for (const o of of[k]) if (dot(fn[o], fn[i]) > lim) { const q = w.faces[o], j = q.indexOf(k), a = unit(sub(w.points[q[(j + 1) % 3]], w.points[k])), b = unit(sub(w.points[q[(j + 2) % 3]], w.points[k])); n = add(n, fn[o], Math.acos(Math.max(-1, Math.min(1, dot(a, b))))) }
    n = unit(n); const key = `${k},${n.map((v) => Math.round(v * 500))}`; let id = seen.get(key)
    if (id === undefined) { id = m.p.length / 3; seen.set(key, id); m.p.push(...w.points[k]); m.n.push(...n) }
    m.t.push(id)
  }))
  return m
}

// ---------------------------------------------------------------- solids
/** Turned part. Profile = [radius, place on the axis] from one end to the other, outside of the solid on the left hand... simply set `flip` if it is inside out. Bends over `hard` degrees stay sharp. */
export function lathe(profile: readonly P2[], o: { sides?: number; axis?: 'x' | 'y' | 'z'; at?: V; flip?: boolean; hard?: number } = {}): Mesh {
  const n = o.sides ?? 48, ax = o.axis ?? 'x', at = o.at ?? [0, 0, 0], put = (r: number, h: number, a: number): V => { const c = r * Math.cos(a), s = r * Math.sin(a); return add(at, ax === 'x' ? [h, c, s] : ax === 'y' ? [s, h, c] : [c, s, h]) }
  const p: V[] = [], t: number[] = []
  for (const [r, h] of profile) for (let i = 0; i < n; i++) p.push(put(r, h, i / n * Math.PI * 2))
  for (let k = 0; k < profile.length - 1; k++) for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n, c = b + n, d = a + n; if (o.flip) t.push(a, c, b, a, d, c); else t.push(a, b, c, a, c, d) }
  return shadeByAngle(p, t, o.hard ?? 30)
}
/** Moves a closed outline [u, v] along a path. `up` says where v points. `size` scales it at 0..1 of the way. Ends are closed. */
export function loft(section: readonly P2[], path: readonly V[], o: { up?: V; size?: (t: number) => number | P2; turn?: (t: number) => number; open?: boolean; closed?: boolean; hard?: number } = {}): Mesh {
  const p: V[] = [], t: number[] = [], n = section.length, m = path.length, total = lengthOf(path); let up = unit(o.up ?? [0, 1, 0]), run = 0
  const ring = area(section) < 0 ? [...section].reverse() : section
  path.forEach((q, i) => {
    const d = unit(sub(path[o.closed ? (i + 1) % m : Math.min(m - 1, i + 1)], path[o.closed ? (i + m - 1) % m : Math.max(0, i - 1)])), s = unit(cross(up, d)), v = cross(d, s)
    if (!o.up) up = v
    if (i) run += dist(q, path[i - 1])
    const k = o.size?.(run / total) ?? 1, [ku, kv] = typeof k === 'number' ? [k, k] : k, a = o.turn?.(run / total) ?? 0, c = Math.cos(a), sn = Math.sin(a)
    for (const [x, y] of ring) { const u = x * ku * c - y * kv * sn, w = x * ku * sn + y * kv * c; p.push(add(add(q, s, u), v, w)) }
  })
  for (let i = 0; i < (o.closed ? m : m - 1); i++) for (let k = 0; k < n; k++) { const a = i * n + k, b = i * n + (k + 1) % n, c = ((i + 1) % m) * n + (k + 1) % n, d = ((i + 1) % m) * n + k; t.push(a, b, c, a, c, d) }
  if (!o.open && !o.closed) { const tri = triangulate(ring); for (let i = 0; i < tri.length; i += 3) t.push(tri[i], tri[i + 2], tri[i + 1], ...[0, 1, 2].map((k) => (m - 1) * n + tri[i + k])) }
  return shadeByAngle(p, t, o.hard ?? 35)
}
export const circle = (r: number, n = 12): P2[] => Array.from({ length: n }, (_, i) => [r * Math.cos(i / n * Math.PI * 2), r * Math.sin(i / n * Math.PI * 2)] as const)
export const tube = (path: readonly V[], r: number, sides = 10) => loft(circle(r, sides), path, {})
/** Box around `at` with round edges. */
export function box(size: V, r = 0.004, at: V = [0, 0, 0], steps = 2): Mesh {
  const k = Math.min(r, ...size.map((s) => s / 2 - 1e-5)), h = size.map((s) => s / 2 - k), m: Mesh = { p: [], n: [], t: [] }, seen = new Map<string, number>(), g: [number, number][] = []
  for (let s = 0; s <= steps; s++) g.push([-1, -Math.PI / 4 + s / steps * Math.PI / 4]); for (let s = 0; s <= steps; s++) g.push([1, s / steps * Math.PI / 4])
  for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3
    const id = g.map(([su, au]) => g.map(([sv, av]) => {
      const d = [0, 0, 0]; d[ax] = sg; d[u] = Math.tan(au); d[v] = Math.tan(av); const n = unit(d as unknown as V), p = [0, 0, 0]; p[ax] = sg * h[ax] + n[ax] * k + at[ax]; p[u] = su * h[u] + n[u] * k + at[u]; p[v] = sv * h[v] + n[v] * k + at[v]
      const key = [...p, ...n].map((q) => Math.round(q * 1e5)).join(); let i = seen.get(key); if (i === undefined) { i = m.p.length / 3; seen.set(key, i); m.p.push(...p); m.n.push(...n) } return i
    }))
    for (let i = 0; i < g.length - 1; i++) for (let j = 0; j < g.length - 1; j++) { const a = id[i][j], b = id[i + 1][j], c = id[i + 1][j + 1], d = id[i][j + 1]; if (sg > 0) m.t.push(a, b, c, a, c, d); else m.t.push(a, c, b, a, d, c) }
  }
  return tidy(m)
}
export const area = (o: readonly P2[]) => o.reduce((s, p, i) => { const q = o[(i + 1) % o.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0) / 2
/** Ear clipping; holes are joined to the outline first. Returns numbers into [...outline, ...holes]. */
export function triangulate(outline: readonly P2[], holes: readonly (readonly P2[])[] = []): number[] {
  const all: P2[] = [...outline, ...holes.flat()]; let ring = outline.map((_, i) => i); if (area(outline) < 0) ring.reverse()
  let o = outline.length; const hs = holes.map((h) => { const r = h.map((_, i) => i + o); o += h.length; return area(h) > 0 ? r.reverse() : r })
  const side = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const hits = (a: number, b: number, edges: number[][]) => edges.some(([c, d]) => { if ([a, b].some((x) => x === c || x === d)) return false; const [A, B, C, D] = [all[a], all[b], all[c], all[d]]; return side(A, B, C) * side(A, B, D) < 0 && side(C, D, A) * side(C, D, B) < 0 })
  const loopEdges = (r: number[]) => r.map((a, i) => [a, r[(i + 1) % r.length]])
  hs.sort((a, b) => Math.max(...b.map((i) => all[i][0])) - Math.max(...a.map((i) => all[i][0])))
  hs.forEach((h, hi) => {
    const edges = [ring, ...hs.slice(hi)].flatMap(loopEdges); let best = [Infinity, 0, 0]
    h.forEach((a, i) => ring.forEach((b, j) => { const d = Math.hypot(all[a][0] - all[b][0], all[a][1] - all[b][1]); if (d < best[0] && !hits(a, b, edges)) best = [d, i, j] }))
    const [, i, j] = best; ring = [...ring.slice(0, j + 1), ...h.slice(i), ...h.slice(0, i + 1), ...ring.slice(j)]
  })
  const t: number[] = [], r = [...ring]
  while (r.length > 3) {
    let best = -1, score = -Infinity
    for (let i = 0; i < r.length; i++) {
      const a = r[(i + r.length - 1) % r.length], b = r[i], c = r[(i + 1) % r.length], A = all[a], B = all[b], C = all[c], s = side(A, B, C)
      if (s <= 1e-14) continue
      if (r.some((k) => { const p = all[k]; if (k === a || k === b || k === c || (p[0] === A[0] && p[1] === A[1]) || (p[0] === B[0] && p[1] === B[1]) || (p[0] === C[0] && p[1] === C[1])) return false; return side(A, B, p) >= 0 && side(B, C, p) >= 0 && side(C, A, p) >= 0 })) continue
      const l = Math.max(Math.hypot(A[0] - B[0], A[1] - B[1]), Math.hypot(C[0] - B[0], C[1] - B[1]), Math.hypot(A[0] - C[0], A[1] - C[1])), q = s / (l * l)
      if (q > score) { score = q; best = i }
    }
    if (best < 0) { let k = 0, low = Infinity; r.forEach((_, i) => { const q = Math.abs(side(all[r[(i + r.length - 1) % r.length]], all[r[i]], all[r[(i + 1) % r.length]])); if (q < low) { low = q; k = i } }); r.splice(k, 1); continue }
    t.push(r[(best + r.length - 1) % r.length], r[best], r[(best + 1) % r.length]); r.splice(best, 1)
  }
  if (r.length === 3) t.push(...r)
  return t
}
/** Flat plate from an outline [u, v] with thickness `t` (half to each side), edges rounded by `r`, holes allowed. `at`, `u`, `v` place it: the front looks along u x v. */
export function plate(outline: readonly P2[], t: number, o: { r?: number; holes?: readonly (readonly P2[])[]; at?: V; u?: V; v?: V; steps?: number; bend?: (p: V) => V } = {}): Mesh {
  const at = o.at ?? [0, 0, 0], U = unit(o.u ?? [1, 0, 0]), W = unit(cross(U, o.v ?? [0, 1, 0])), Vv = cross(W, U), r = Math.min(o.r ?? 0.001, t / 2 - 1e-6), steps = o.steps ?? 2
  const loops = [area(outline) < 0 ? [...outline].reverse() : [...outline], ...(o.holes ?? []).map((h) => area(h) > 0 ? [...h].reverse() : [...h])]
  const inn = loops.map((l) => offset2(l, -r)), m: Mesh = { p: [], n: [], t: [] }
  const put = (q: P2, w: number, n: V) => { m.p.push(...add(add(add(at, U, q[0]), Vv, q[1]), W, w)); m.n.push(...n); return m.p.length / 3 - 1 }
  const tri = triangulate(inn[0], inn.slice(1)), flat = inn.flat()
  for (const s of [1, -1]) { const base = m.p.length / 3; for (const q of flat) put(q, s * t / 2, mul(W, s)); for (let i = 0; i < tri.length; i += 3) m.t.push(base + tri[i], base + tri[i + (s > 0 ? 1 : 2)], base + tri[i + (s > 0 ? 2 : 1)]) }
  loops.forEach((l, li) => {
    const n = l.length, prof: [number, number, number, number][] = [] // out, w, normal out, normal w
    for (let s = 0; s <= steps; s++) { const a = s / steps * Math.PI / 2; prof.push([r * Math.sin(a) - r, t / 2 - r + r * Math.cos(a), Math.sin(a), Math.cos(a)]) }
    for (let s = 0; s <= steps; s++) { const a = Math.PI / 2 + s / steps * Math.PI / 2; prof.push([r * Math.sin(a) - r, -(t / 2 - r) + r * Math.cos(a), Math.sin(a), Math.cos(a)]) }
    for (let i = 0; i < n; i++) { // smooth where the outline is smooth, split where it has a corner
      const j = (i + 1) % n, d = (a: number, b: number): P2 => { const x = l[b][0] - l[a][0], y = l[b][1] - l[a][1], q = Math.hypot(x, y) || 1; return [y / q, -x / q] }, e = d(i, j), nb = (k: number, a: number, b: number): P2 => { const f = d(a, b); if (f[0] * e[0] + f[1] * e[1] < 0.8) return e; const x = f[0] + e[0], y = f[1] + e[1], q = Math.hypot(x, y); return [x / q, y / q] }
      const ni = nb(i, (i + n - 1) % n, i), nj = nb(j, j, (j + 1) % n)
      const col = (k: number, no: P2) => prof.map(([out, w, a, b]) => { const f = -out / r || 0, q: P2 = [l[k][0] + (inn[li][k][0] - l[k][0]) * f, l[k][1] + (inn[li][k][1] - l[k][1]) * f]; return put(q, w, unit(add(add(mul(U, no[0] * a), Vv, no[1] * a), W, b))) })
      const A = col(i, ni), B = col(j, nj)
      for (let s = 0; s < prof.length - 1; s++) m.t.push(A[s], A[s + 1], B[s + 1], A[s], B[s + 1], B[s])
    }
  })
  const k = tidy(m); return o.bend ? shadeByAngle(Array.from({ length: k.p.length / 3 }, (_, i) => o.bend!(vert(k, i))), k.t, 25) : k
}
/** Outline moved outwards by `d` (inwards if negative), corners mitred. */
export function offset2(l: readonly P2[], d: number): P2[] {
  const n = l.length, dir = (a: P2, b: P2): P2 => { const x = b[0] - a[0], y = b[1] - a[1], q = Math.hypot(x, y) || 1; return [y / q, -x / q] }
  return l.map((p, i) => { const a = dir(l[(i + n - 1) % n], p), b = dir(p, l[(i + 1) % n]), x = a[0] + b[0], y = a[1] + b[1], q = Math.hypot(x, y) || 1, k = d / Math.max(0.35, (x * a[0] + y * a[1]) / q); return [p[0] + x / q * k, p[1] + y / q * k] })
}
/** Outline with its corners rounded by `r`. */
export function rounded(l: readonly P2[], r: number | readonly number[], steps = 4): P2[] {
  const n = l.length, out: P2[] = []
  l.forEach((p, i) => {
    const a = l[(i + n - 1) % n], b = l[(i + 1) % n], da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]), want = typeof r === 'number' ? r : r[i]; if (want <= 0) { out.push(p); return }
    const ua = [(a[0] - p[0]) / da, (a[1] - p[1]) / da], ub = [(b[0] - p[0]) / db, (b[1] - p[1]) / db], half = Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1]))) / 2, k = Math.min(want / Math.tan(half), da * 0.49, db * 0.49)
    for (let s = 0; s <= steps; s++) { const t = s / steps, w0 = (1 - t) ** 2, w1 = 2 * t * (1 - t) * Math.sin(half), w2 = t * t, w = w0 + w1 + w2; out.push([((p[0] + ua[0] * k) * w0 + p[0] * w1 + (p[0] + ub[0] * k) * w2) / w, ((p[1] + ua[1] * k) * w0 + p[1] * w1 + (p[1] + ub[1] * k) * w2) / w]) }
  })
  return out
}

// ---------------------------------------------------------------- cutting a finished surface into panels
export type View = 'side' | 'top' | 'front' | 'rear' | 'under' | V
/** A line on the surface. It is projected along `from`, so its points need not lie on the surface exactly, only within `reach` metres. */
export type Line = { at: readonly V[]; from: View; closed?: boolean; reach?: number }
const LOOK: Record<string, V> = { side: [1, 0, 0], top: [0, 1, 0], front: [0, 0, 1], rear: [0, 0, -1], under: [0, -1, 0] }
const groups = (m: Mesh) => { // vertices at the same place
  const seen = new Map<string, number>(), g: number[] = []
  for (let i = 0; i < m.p.length / 3; i++) { const k = `${Math.round(m.p[i * 3] * 1e5)},${Math.round(m.p[i * 3 + 1] * 1e5)},${Math.round(m.p[i * 3 + 2] * 1e5)}`; let id = seen.get(k); if (id === undefined) { id = i; seen.set(k, id) } g.push(id) }
  return g
}
/** New vertex inside a triangle or on an edge, on the curved surface that the normals describe. */
const born = (m: Mesh, ids: readonly number[], w: readonly number[], bent = true) => {
  let p: V = [0, 0, 0], n: V = [0, 0, 0]
  ids.forEach((i, k) => { p = add(p, vert(m, i), w[k]); n = add(n, norm(m, i), w[k]) })
  if (bent) { let q: V = [0, 0, 0]; ids.forEach((i, k) => { q = add(q, norm(m, i), -w[k] * dot(sub(p, vert(m, i)), norm(m, i))) }); p = add(p, q, 0.5) }
  m.p.push(...p); m.n.push(...unit(n)); if (m.uv) for (const c of [0, 1]) m.uv.push(ids.reduce((s, i, k) => s + m.uv![i * 2 + c] * w[k], 0))
  return m.p.length / 3 - 1
}
function plane(l: Line) {
  const d = unit(typeof l.from === 'string' ? LOOK[l.from] : l.from), u = unit(cross(Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], d)), v = cross(d, u), to = (p: V): P2 => [dot(p, u), dot(p, v)]
  const pts = (l.closed ? [...l.at, l.at[0]] : [...l.at]).filter((p, i, a) => !i || dist(p, a[i - 1]) > 1e-5), q = pts.map(to), deep = pts.map((p) => dot(p, d)), reach = l.reach ?? 0.12
  let lo: P2 = [Infinity, Infinity], hi: P2 = [-Infinity, -Infinity]; for (const p of q) { lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1])]; hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1])] }
  /** Nearest place on the line: distance on the surface, depth difference, inside the box? */
  const near = (p: V, n: V) => {
    const [x, y] = to(p); let b = Infinity, bi = 0, bt = 0
    for (let i = 1; i < q.length; i++) { const ax = q[i - 1][0], ay = q[i - 1][1], ex = q[i][0] - ax, ey = q[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1))), h = Math.hypot(x - ax - ex * t, y - ay - ey * t); if (h < b) { b = h; bi = i; bt = t } }
    const c = mix([...q[bi - 1], deep[bi - 1]], [...q[bi], deep[bi]], bt), e = add(mul(u, x - c[0]), v, y - c[1]), dn = Math.max(0.05, dot(d, n)), lift = (w: V) => add(w, d, -dot(w, n) / dn), w = lift(e)
    const run = (i: number) => { const L = unit(lift(add(mul(u, q[i][0] - q[i - 1][0]), v, q[i][1] - q[i - 1][1]))); return len(add(w, L, -dot(w, L))) }, m = q.length - 1, tip = (bt <= 0 && bi === 1 || bt >= 1 && bi === q.length - 1) && !l.closed
    return { d: tip ? len(w) : bt >= 1 ? Math.max(run(bi), run(bi === m ? 1 : bi + 1)) : bt <= 0 ? Math.max(run(bi), run(bi === 1 ? m : bi - 1)) : run(bi), // outside of a corner: mitre, no round
      off: Math.abs(dot(p, d) - c[2]) }
  }
  const inside = (p: V) => { const [x, y] = to(p); let o = false; for (let i = 1; i < q.length; i++) { const [ax, ay] = q[i - 1], [bx, by] = q[i]; if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) o = !o } return o }
  return { d, u, v, to, q, deep, reach, near, inside, lo, hi }
}
/** Changes the triangles so that edges run exactly along the line. The surface and its normals stay as they are. `half` = a band of that width gets cut out later: corners are prepared for it. */
export function conform(src: Mesh, line: Line, half = 0): Mesh {
  const m: Mesh = { p: [...src.p], n: [...src.n], t: [...src.t], uv: src.uv ? [...src.uv] : undefined }, L = plane(line), { q } = L, last = q.length - 1
  const facing = (a: number, b: number, c: number) => dot(add(add(norm(m, a), norm(m, b)), norm(m, c)), L.d) > 0.06
  const reached = (i: number) => L.near(vert(m, i), norm(m, i)).off < L.reach
  const bend = (i: number) => { const a = q[i - 1], b = q[i], c = q[i + 1], x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1]; return Math.abs(Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2)) > 0.14 }
  const kink = q.map((_, i) => i === 0 || i === last ? !line.closed || (() => { const a = q[last - 1], b = q[0], c = q[1]; return Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))) > 0.14 })() : bend(i))
  const locked = new Set<string>(), key = (i: number) => `${Math.round(m.p[i * 3] * 1e5)},${Math.round(m.p[i * 3 + 1] * 1e5)},${Math.round(m.p[i * 3 + 2] * 1e5)}`
  const put = (i: number, to: P2, g: number[]) => { const p = vert(m, i), n = norm(m, i), c = L.to(p), e = add(mul(L.u, to[0] - c[0]), L.v, to[1] - c[1]), w = add(add(p, e), L.d, -dot(e, n) / Math.max(0.05, dot(L.d, n))); for (let k = 0; k < g.length; k++) if (g[k] === g[i]) m.p.splice(k * 3, 3, ...w) }
  // corners and ends of the line become vertices
  const insert = (P: P2, deep: number, snap: boolean): number => {
    let best: { t: number; w: number[]; off: number } | undefined
    for (let t = 0; t < m.t.length; t += 3) {
      const ids = [m.t[t], m.t[t + 1], m.t[t + 2]], [A, B, C] = ids.map((k) => L.to(vert(m, k)))
      if (Math.min(A[0], B[0], C[0]) > P[0] || Math.max(A[0], B[0], C[0]) < P[0] || Math.min(A[1], B[1], C[1]) > P[1] || Math.max(A[1], B[1], C[1]) < P[1]) continue
      const s = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), all = s(A, B, C); if (all < 1e-12) continue
      const w = [s(B, C, P) / all, s(C, A, P) / all, s(A, B, P) / all]; if (Math.min(...w) < -1e-6) continue
      const off = Math.abs(ids.reduce((x, k, j) => x + dot(vert(m, k), L.d) * w[j], 0) - deep); if (off < L.reach && (!best || off < best.off)) best = { t, w, off }
    }
    if (!best) return -1
    const g = groups(m), ids = [0, 1, 2].map((k) => m.t[best!.t + k]), hi = best.w.indexOf(Math.max(...best.w)), lo = best.w.indexOf(Math.min(...best.w))
    if (best.w[hi] > (snap ? 0.8 : 0.93) && !locked.has(key(ids[hi]))) { put(ids[hi], P, g); locked.add(key(ids[hi])); return ids[hi] }
    if (best.w[hi] > 0.995) { locked.add(key(ids[hi])); return ids[hi] }
    if (best.w[lo] < 0.12) { // on an edge: split it on both sides
      const a = g[ids[(lo + 1) % 3]], b = g[ids[(lo + 2) % 3]], wa = best.w[(lo + 1) % 3] / (1 - best.w[lo]); splitEdges(m, g, new Map([[ek(a, b), a < b ? 1 - wa : wa]])); const id = m.p.length / 3 - 1, g2 = groups(m); put(id, P, g2); locked.add(key(id)); return id
    }
    const id = born(m, ids, best.w); const [a, b, c] = ids; m.t.splice(best.t, 3, a, b, id, b, c, id, c, a, id); put(id, P, groups(m)); locked.add(key(id)); return id
  }
  const found = q.map((P, i) => !kink[i] || (line.closed && i === last) ? -1 : insert(P, L.deep[i], true))
  if (half) found.forEach((id, i) => { // where the two edges of the band meet at a corner, on both sides
    if (id < 0 || (!line.closed && (i === 0 || i === last))) return
    const p = vert(m, id), n = norm(m, id), a = q[i ? i - 1 : last - 1], b = q[i + 1], lift = (t: P2): V => { const w = add(mul(L.u, t[0] - q[i][0]), L.v, t[1] - q[i][1]); return unit(add(w, L.d, -dot(w, n) / Math.max(0.05, dot(L.d, n)))) }
    const t1 = lift(a), t2 = lift(b), sum = add(t1, t2), way = len(sum) > 0.05 ? unit(sum) : unit(cross(t1, n)), far = half / Math.max(0.3, Math.sin(Math.acos(Math.max(-1, Math.min(1, dot(t1, t2)))) / 2))
    for (const s of [1, -1]) insert(L.to(add(p, way, far * s)), L.deep[i], false)
  })
  // each smooth run between two corners cuts all edges it meets at once
  const stops = q.map((_, i) => i).filter((i) => kink[i]); if (!stops.length || stops[0] !== 0) stops.unshift(0); if (stops[stops.length - 1] !== last) stops.push(last)
  for (let s = 1; s < stops.length; s++) for (const pass of [0, 0, 0, 1]) {
    const run = q.slice(stops[s - 1], stops[s] + 1), g = groups(m), cuts = new Map<number, number>(), seen = new Set<number>(), snap: [number, P2, number][] = []
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const [x, y] of run) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    const flat: (P2 | undefined)[] = [], P = (i: number) => flat[i] ??= L.to(vert(m, i))
    for (let t = 0; t < m.t.length; t += 3) {
      const ids = [m.t[t], m.t[t + 1], m.t[t + 2]], c = ids.map(P)
      if (Math.min(c[0][0], c[1][0], c[2][0]) > x1 || Math.max(c[0][0], c[1][0], c[2][0]) < x0 || Math.min(c[0][1], c[1][1], c[2][1]) > y1 || Math.max(c[0][1], c[1][1], c[2][1]) < y0) continue
      if (!facing(ids[0], ids[1], ids[2]) || !ids.some(reached)) continue
      for (let e = 0; e < 3; e++) {
        let a = ids[e], b = ids[(e + 1) % 3]; if (g[a] > g[b]) [a, b] = [b, a]
        const k = ek(g[a], g[b]); if (seen.has(k)) continue; seen.add(k)
        const A = P(a), B = P(b), l = Math.hypot(B[0] - A[0], B[1] - A[1])
        for (let i = 1; i < run.length; i++) {
          const C = run[i - 1], ex = run[i][0] - C[0], ey = run[i][1] - C[1], el = Math.hypot(ex, ey), da = (ex * (A[1] - C[1]) - ey * (A[0] - C[0])) / el, db = (ex * (B[1] - C[1]) - ey * (B[0] - C[0])) / el
          if (Math.abs(da) < 2e-5 || Math.abs(db) < 2e-5 || da * db > 0) continue
          const h = da / (da - db), X: P2 = [A[0] + (B[0] - A[0]) * h, A[1] + (B[1] - A[1]) * h], r = ((X[0] - C[0]) * ex + (X[1] - C[1]) * ey) / (el * el)
          if (r < -1e-6 || r > 1 + 1e-6) continue
          const la = locked.has(key(a)), lb = locked.has(key(b))
          if (!pass) { if (h < 0.18 && !la) snap.push([a, X, h * l]); else if (h > 0.82 && !lb) snap.push([b, X, (1 - h) * l]) }
          else if (!((h * l < 3e-4 && la) || ((1 - h) * l < 3e-4 && lb))) cuts.set(k, h)
          break
        }
      }
    }
    if (!pass) { snap.sort((a, b) => a[2] - b[2]); for (const [i, X] of snap) if (!locked.has(key(i))) { put(i, X, g); locked.add(key(i)) } }
    else { const from = m.p.length / 3; splitEdges(m, g, cuts); for (let i = from; i < m.p.length / 3; i++) locked.add(key(i)) }
  }
  return m
}
/** Splits edges (by place) at 0..1 from the lower number to the higher. */
function splitEdges(m: Mesh, g: readonly number[], cuts: ReadonlyMap<number, number>) {
  if (!cuts.size) return
  const use = new Map<string, number>(), made = new Map<string, number>(), T = m.t; m.t = []
  for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) { const a = T[t + e], b = T[t + (e + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`; use.set(k, (use.get(k) ?? 0) + 1) }
  const on = (a: number, b: number) => {
    const h = cuts.get(ek(g[a], g[b])); if (h === undefined) return -1
    const [x, y] = g[a] < g[b] ? [a, b] : [b, a], k = `${x},${y}`; let id = made.get(k)
    if (id === undefined) { id = born(m, [x, y], [1 - h, h], (use.get(a < b ? `${a},${b}` : `${b},${a}`) ?? 0) > 1); made.set(k, id) }
    return id
  }
  for (let t = 0; t < T.length; t += 3) {
    let v = [T[t], T[t + 1], T[t + 2]], c = [on(v[0], v[1]), on(v[1], v[2]), on(v[2], v[0])]; const n = c.filter((x) => x >= 0).length
    if (!n) { m.t.push(...v); continue }
    if (n === 3) { m.t.push(v[0], c[0], c[2], v[1], c[1], c[0], v[2], c[2], c[1], c[0], c[1], c[2]); continue }
    while (n === 1 ? c[0] < 0 : c[1] >= 0) { v = [v[1], v[2], v[0]]; c = [c[1], c[2], c[0]] }
    if (n === 1) m.t.push(v[0], c[0], v[2], c[0], v[1], v[2])
    else { m.t.push(v[0], c[0], c[2]); if (dist(vert(m, c[0]), vert(m, v[2])) < dist(vert(m, v[1]), vert(m, c[2]))) m.t.push(c[0], v[1], v[2], c[0], v[2], c[2]); else m.t.push(c[0], v[1], c[2], v[1], v[2], c[2]) }
  }
}
/** Takes away everything nearer than `half` metres to the line, measured on the surface. The mesh must follow the line already (`conform`). */
function clipBand(m: Mesh, line: Line, half: number): Mesh {
  const L = plane(line), n = m.p.length / 3, D = new Float64Array(n).fill(1), g = groups(m)
  for (let i = 0; i < n; i++) { const p = vert(m, i), c = L.to(p); if (c[0] < L.lo[0] - 0.05 || c[0] > L.hi[0] + 0.05 || c[1] < L.lo[1] - 0.05 || c[1] > L.hi[1] + 0.05 || dot(norm(m, i), L.d) < 0.02) continue; const r = L.near(p, norm(m, i)); if (r.off < L.reach) D[i] = r.d }
  for (let i = 0; i < n; i++) if (D[i] < D[g[i]]) D[g[i]] = D[i]; for (let i = 0; i < n; i++) { D[i] = D[g[i]]; if (Math.abs(D[i] - half) < 1.5e-4) D[i] = half }
  const cuts = new Map<number, number>()
  for (let t = 0; t < m.t.length; t += 3) for (let e = 0; e < 3; e++) { let a = m.t[t + e], b = m.t[t + (e + 1) % 3]; if (g[a] > g[b]) [a, b] = [b, a]; if ((D[a] < half - 1e-7) !== (D[b] < half - 1e-7) && Math.abs(D[a] - half) > 1e-7 && Math.abs(D[b] - half) > 1e-7) cuts.set(ek(g[a], g[b]), (half - D[a]) / (D[b] - D[a])) }
  const o: Mesh = { p: [...m.p], n: [...m.n], t: [...m.t], uv: m.uv ? [...m.uv] : undefined }; splitEdges(o, g, cuts)
  const near = (i: number) => i < n && D[i] < half - 1e-7, t: number[] = []
  for (let i = 0; i < o.t.length; i += 3) { const v = [o.t[i], o.t[i + 1], o.t[i + 2]]; if (!v.some(near) && !v.every((k) => k < n && D[k] < half + 1e-7)) t.push(...v) }
  o.t = t; return knit(tidy(o))
}
/** Pulls edges shorter than `eps` together, so that cutting leaves no needles. */
function knit(m: Mesh, eps = 4e-4): Mesh {
  const g = groups(m), by = new Map<number, number[]>(), to = new Map<number, number>(), busy = new Set<number>(); g.forEach((k, i) => { const l = by.get(k); if (l) l.push(i); else by.set(k, [i]) })
  const open = new Map<number, number>(), key = (a: number, b: number) => ek(g[a], g[b]); for (let i = 0; i < m.t.length; i += 3) for (let e = 0; e < 3; e++) { const k = key(m.t[i + e], m.t[i + (e + 1) % 3]); open.set(k, (open.get(k) ?? 0) + 1) }
  const rimV = new Set<number>(); for (const [k, c] of open) if (c === 1) { rimV.add(Math.floor(k / BIG)); rimV.add(k % BIG) }
  for (let i = 0; i < m.t.length; i += 3) for (let e = 0; e < 3; e++) {
    let a = g[m.t[i + e]], b = g[m.t[i + (e + 1) % 3]]; if (busy.has(a) || busy.has(b) || dist(vert(m, a), vert(m, b)) > eps) continue
    if (rimV.has(a) && rimV.has(b) && open.get(ek(a, b)) !== 1) continue; if (rimV.has(a)) [a, b] = [b, a]; to.set(a, b); busy.add(a); busy.add(b)
  }
  if (!to.size) return m
  const t: number[] = []
  for (let i = 0; i < m.t.length; i += 3) { const v = [0, 1, 2].map((k) => { const id = m.t[i + k], y = to.get(g[id]); return y === undefined ? id : by.get(y)!.reduce((p, q) => dot(norm(m, q), norm(m, id)) > dot(norm(m, p), norm(m, id)) ? q : p) }); if (g[v[0]] !== g[v[1]] && g[v[1]] !== g[v[2]] && g[v[2]] !== g[v[0]]) t.push(...v) }
  return knit(tidy({ ...m, t }), eps)
}
/** Cuts an opening: keeps what is inside or outside of a closed line (only surface that looks towards `from` and lies within `reach` is touched). `gap` leaves that much air to the line. */
export function trim(m: Mesh, line: Line, keep: 'inside' | 'outside', gap = 0): Mesh {
  const l = { ...line, closed: true }, L = plane(l); let o = conform(m, l, gap); const t: number[] = []
  for (let i = 0; i < o.t.length; i += 3) {
    const v = [o.t[i], o.t[i + 1], o.t[i + 2]], c = mul(v.reduce((s, k) => add(s, vert(o, k)), [0, 0, 0] as V), 1 / 3), n = unit(v.reduce((s, k) => add(s, norm(o, k)), [0, 0, 0] as V))
    const face = dot(n, L.d) > 0.02, inn = L.inside(c) && face && (L.reach > 5 || depthAt(L, c) < L.reach)
    if (inn === (keep === 'inside')) t.push(...v)
  }
  o = tidy({ ...o, t }); return gap > 0 ? clipBand(o, l, gap) : o
}
const depthAt = (L: ReturnType<typeof plane>, p: V) => { const v = L.deep, d = dot(p, L.d); return Math.max(Math.min(...v) - d, d - Math.max(...v), 0) }
/** Pieces of a mesh that hang together (hard edges do not separate). Biggest first. */
export function pieces(m: Mesh): Mesh[] {
  const g = groups(m), up = g.map((_, i) => i), root = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i] } return i }
  for (let i = 0; i < m.t.length; i += 3) { up[root(g[m.t[i + 1]])] = root(g[m.t[i]]); up[root(g[m.t[i + 2]])] = root(g[m.t[i]]) }
  const by = new Map<number, number[]>(); for (let i = 0; i < m.t.length; i += 3) { const r = root(g[m.t[i]]); const l = by.get(r) ?? []; if (!l.length) by.set(r, l); l.push(m.t[i], m.t[i + 1], m.t[i + 2]) }
  return [...by.values()].map((t) => tidy({ ...m, t })).sort((a, b) => areaOf(b) - areaOf(a))
}
export const areaOf = (m: Mesh) => { let s = 0; for (let i = 0; i < m.t.length; i += 3) s += len(cross(sub(vert(m, m.t[i + 1]), vert(m, m.t[i])), sub(vert(m, m.t[i + 2]), vert(m, m.t[i])))) / 2; return s }
/** Rounds and folds the open edges of a sheet inwards. `where` chooses the edges (default: all but those on the middle plane). */
export function fold(m: Mesh, o: { round?: number; depth?: number; steps?: number; where?: (p: V) => boolean; back?: boolean } = {}): Mesh {
  const r = o.round ?? 0.002, deep = o.depth ?? 0.012, steps = o.steps ?? 2, where = o.where ?? ((p: V) => Math.abs(p[0]) > 1e-4)
  const g = groups(m), he = new Map<number, [number, number]>(), out: Mesh = { p: [...m.p], n: [...m.n], t: [...m.t], uv: m.uv ? [...m.uv] : undefined }
  for (let i = 0; i < m.t.length; i += 3) for (let e = 0; e < 3; e++) { const a = m.t[i + e], b = m.t[i + (e + 1) % 3]; if (g[a] !== g[b]) he.set(g[a] * BIG + g[b], [a, b]) }
  const edges = [...he.entries()].filter(([k]) => !he.has((k % BIG) * BIG + Math.floor(k / BIG))).map(([, e]) => e).filter(([a, b]) => where(vert(m, a)) && where(vert(m, b)))
  const outs = new Map<number, V[]>(), way = ([a, b]: [number, number]) => unit(cross(unit(sub(vert(m, b), vert(m, a))), unit(add(norm(m, a), norm(m, b)))))
  for (const e of edges) for (const k of e) outs.set(g[k], [...(outs.get(g[k]) ?? []), way(e)])
  if (o.back) { const base = out.p.length / 3; for (let i = 0; i < m.p.length / 3; i++) { out.p.push(...add(vert(m, i), norm(m, i), -deep)); out.n.push(...mul(norm(m, i), -1)); if (m.uv) out.uv!.push(m.uv[i * 2], m.uv[i * 2 + 1]) } for (let i = 0; i < m.t.length; i += 3) out.t.push(base + m.t[i], base + m.t[i + 2], base + m.t[i + 1]) }
  const cols = new Map<string, number[]>(), column = (k: number, w: V) => {
    const l = outs.get(g[k])!, sum = unit(l.reduce((s, v) => add(s, v), [0, 0, 0] as V)), n = norm(m, k), smooth = l.length < 2 || dot(l[0], l[1]) > 0.5, face = smooth ? sum : w
    const key = `${k},${smooth ? '' : w.map((v) => v.toFixed(3))}`; let c = cols.get(key); if (c) return c
    const b = unit(add(sum, n, -dot(sum, n))), f = unit(add(face, n, -dot(face, n))), s = Math.min(1.8, 1 / Math.max(0.3, dot(b, unit(add(l[0], n, -dot(l[0], n)))))), p = vert(m, k); c = [k]
    const put = (q: V, nn: V) => { out.p.push(...q); out.n.push(...nn); if (m.uv) out.uv!.push(m.uv[k * 2], m.uv[k * 2 + 1]); c!.push(out.p.length / 3 - 1) }
    for (let i = 1; i <= steps; i++) { const a = i / steps * Math.PI / 2; put(add(add(p, b, s * r * Math.sin(a)), n, -r * (1 - Math.cos(a))), unit(add(mul(n, Math.cos(a)), f, Math.sin(a)))) }
    if (deep > r) put(add(add(p, b, s * r), n, -deep), f)
    if (o.back) { put(add(add(p, b, s * r), n, -deep), mul(n, -1)); put(add(p, n, -deep), mul(n, -1)) }
    cols.set(key, c); return c
  }
  for (const e of edges) {
    const w = way(e), A = column(e[0], w), B = column(e[1], w)
    for (let i = 0; i < A.length - 1; i++) { if (o.back && i === A.length - 3) continue; out.t.push(B[i], A[i], A[i + 1], B[i], A[i + 1], B[i + 1]) }
  }
  return tidy(out)
}
/** Sheet to a panel with real thickness, all open edges rounded. */
export const thicken = (m: Mesh, t = 0.003, o: { round?: number; steps?: number; where?: (p: V) => boolean } = {}) => fold(m, { round: Math.min(o.round ?? 0.001, t * 0.9), depth: t, steps: o.steps, where: o.where, back: true })
/** Dark rubber behind the gaps, so that nobody looks through: a strip `wide` metres along the line, `deep` metres under the surface. */
export function seal(m: Mesh, line: Line, wide = 0.02, deep = 0.01): Mesh {
  const c = conform(m, line), L = plane(line), on = new Set<number>(), o: Mesh = { p: [], n: [], t: [] }
  for (let i = 0; i < c.p.length / 3; i++) if (dot(norm(c, i), L.d) > 0.02) { const r = L.near(vert(c, i), norm(c, i)); if (r.d < 3e-4 && r.off < L.reach) on.add(i) }
  const done = new Set<string>()
  for (let i = 0; i < c.t.length; i += 3) for (let e = 0; e < 3; e++) {
    const a = c.t[i + e], b = c.t[i + (e + 1) % 3]; if (!on.has(a) || !on.has(b) || done.has(`${b},${a}`)) continue; done.add(`${a},${b}`)
    const pa = vert(c, a), pb = vert(c, b), mid = mix(pa, pb, 0.5), nm = unit(add(norm(c, a), norm(c, b))); if (L.near(mid, nm).d > 1e-3) continue
    const w = unit(cross(sub(pb, pa), nm)), k = o.p.length / 3
    for (const [p, n, s] of [[pa, norm(c, a), 1], [pb, norm(c, b), 1], [pb, norm(c, b), -1], [pa, norm(c, a), -1]] as [V, V, number][]) { o.p.push(...add(add(p, n, -deep), w, s * wide / 2)); o.n.push(...n) }
    o.t.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  return o
}
/**
 * Cuts one smooth master surface into panels along lines: real gaps (3.5 mm), edges rounded (2 mm) and folded in, normals still those of the uncut surface.
 * `names` gives a point on or near each panel you want by name; the others come as rest0, rest1 ... (biggest first).
 */
export function split(m: Mesh, lines: readonly Line[], o: { gap?: number; round?: number; depth?: number; steps?: number; names?: Record<string, V> } = {}): { panels: Record<string, Mesh>; seals: Mesh } {
  const gap = o.gap ?? 0.0035, r = o.round ?? 0.002, half = gap / 2 + r, Ls = lines.map(plane)
  const seals = lines.length ? joinMeshes(...lines.map((l) => seal(m, l))) : { p: [], n: [], t: [] }
  let c = m; for (const l of lines) c = conform(c, l, half); for (const l of lines) c = clipBand(c, l, half)
  const list = pieces(c).filter((q) => areaOf(q) > 2e-5), panels: Record<string, Mesh> = {}, left = new Set(list)
  for (const [name, at] of Object.entries(o.names ?? {})) {
    let best: Mesh | undefined, bd = Infinity
    for (const q of left) for (let i = 0; i < q.t.length; i += 3) { const mid = mul(add(add(vert(q, q.t[i]), vert(q, q.t[i + 1])), vert(q, q.t[i + 2])), 1 / 3), d = dist(mid, at); if (d < bd) { bd = d; best = q } }
    if (best) { panels[name] = best; left.delete(best) } else throw new Error(`no piece left for panel ${name}`)
  }
  let k = 0; for (const q of left) panels[`rest${k++}`] = q
  const cutEdge = (p: V) => Ls.some((L) => { const s = L.near(p, nAt(p)); return s.off < L.reach && s.d < half * 1.6 + 4e-4 })
  let nAt: (p: V) => V = () => [0, 1, 0]
  for (const n of Object.keys(panels)) { const q = panels[n], ns = new Map<string, V>(); for (let i = 0; i < q.p.length / 3; i++) ns.set(vert(q, i).join(), norm(q, i)); nAt = (p) => ns.get(p.join())!; panels[n] = fold(q, { round: r, depth: o.depth, steps: o.steps, where: cutEdge }) }
  return { panels, seals }
}

// ---------------------------------------------------------------- clean-up, checks, reduction
/** Joins equal vertices, drops triangles without area and unused vertices. */
export function tidy(m: Mesh): Mesh {
  const o: Mesh = { p: [], n: [], t: [] }, seen = new Map<string, number>(), map = new Map<number, number>(); if (m.uv) o.uv = []
  const q = (v: number, k: number) => Math.round(v * k)
  const id = (i: number) => {
    let r = map.get(i); if (r !== undefined) return r
    const p = i * 3, k = `${q(m.p[p], 1e5)},${q(m.p[p + 1], 1e5)},${q(m.p[p + 2], 1e5)},${q(m.n[p], 1e3)},${q(m.n[p + 1], 1e3)},${q(m.n[p + 2], 1e3)}${m.uv ? `,${q(m.uv[i * 2], 1e4)},${q(m.uv[i * 2 + 1], 1e4)}` : ''}`
    r = seen.get(k); if (r === undefined) { r = o.p.length / 3; seen.set(k, r); o.p.push(m.p[p], m.p[p + 1], m.p[p + 2]); o.n.push(m.n[p], m.n[p + 1], m.n[p + 2]); if (m.uv) o.uv!.push(m.uv[i * 2], m.uv[i * 2 + 1]) }
    map.set(i, r); return r
  }
  for (let i = 0; i < m.t.length; i += 3) { const a = vert(m, m.t[i]), b = vert(m, m.t[i + 1]), c = vert(m, m.t[i + 2]); if (len(cross(sub(b, a), sub(c, a))) > 1e-10) o.t.push(id(m.t[i]), id(m.t[i + 1]), id(m.t[i + 2])) }
  return o
}
export const triangles = (x: Mesh | Part | readonly Part[]): number => Array.isArray(x) ? x.reduce((s, p) => s + p.index.length / 3, 0) : 't' in x ? x.t.length / 3 : (x as Part).index.length / 3
export type Report = { name: string; triangles: number; openEdges: number; openLength: number; notManifold: number; flipped: number; slivers: number; unmirrored: number; badNumbers: number }
/** Looks for faults. Open edges are normal for sheets; `flipped` = faces against their normals or their neighbours; slivers = thinner than 0.1 mm; `unmirrored` only says something for parts that have both sides. */
export function check(x: Mesh | Part, name = 'name' in x ? x.name : 'mesh'): Report {
  const m = toMesh(x), g = groups(m), he = new Map<number, number>(); let flippedN = 0, slivers = 0, bad = 0
  for (const v of m.p) if (!Number.isFinite(v)) bad++
  for (const v of m.n) if (!Number.isFinite(v)) bad++
  for (let i = 0; i < m.t.length; i += 3) {
    const [a, b, c] = [m.t[i], m.t[i + 1], m.t[i + 2]], A = vert(m, a), B = vert(m, b), C = vert(m, c), n = cross(sub(B, A), sub(C, A)), l = Math.max(dist(A, B), dist(B, C), dist(C, A)), h = len(n) / l
    if (h < 1e-4) slivers++; else if (dot(unit(n), add(add(norm(m, a), norm(m, b)), norm(m, c))) < 0) flippedN++
    for (const [s, e] of [[a, b], [b, c], [c, a]]) { const k = g[s] * BIG + g[e]; he.set(k, (he.get(k) ?? 0) + 1) }
  }
  let open = 0, length = 0, non = 0
  for (const [k, c] of he) { const a = Math.floor(k / BIG), b = k % BIG, r = he.get(b * BIG + a) ?? 0; if (c > 1) non++; if (!r) { open++; length += dist(vert(m, a), vert(m, b)) } }
  const cell = new Set<string>(), q = (v: number) => Math.round(v * 2000); let un = 0
  for (let i = 0; i < m.p.length / 3; i++) cell.add(`${q(m.p[i * 3])},${q(m.p[i * 3 + 1])},${q(m.p[i * 3 + 2])}`)
  for (let i = 0; i < m.p.length / 3; i++) { let ok = false; for (let dx = -1; dx < 2 && !ok; dx++) for (let dy = -1; dy < 2 && !ok; dy++) for (let dz = -1; dz < 2 && !ok; dz++) ok = cell.has(`${q(-m.p[i * 3]) + dx},${q(m.p[i * 3 + 1]) + dy},${q(m.p[i * 3 + 2]) + dz}`); if (!ok) un++ }
  return { name, triangles: m.t.length / 3, openEdges: open, openLength: +length.toFixed(3), notManifold: non, flipped: flippedN, slivers, unmirrored: un, badNumbers: bad }
}
/** Fewer triangles for lower levels: folds edges together where the shape and the normals change least. `to` = share (0..1) or number of triangles. Borders and hard edges are kept as long as possible. */
export function reduce(src: Mesh, to: number, worst = 0.02): Mesh {
  const m = tidy(src), goal = to <= 1 ? m.t.length / 3 * to : to; let g = groups(m), T = m.t
  const N = m.p.length / 3, Q = new Float64Array(N * 10), wedges = new Map<number, number[]>(); g.forEach((k, i) => { const l = wedges.get(k); if (l) l.push(i); else wedges.set(k, [i]) })
  const addQ = (i: number, n: V, d: number, w: number) => { const v = [n[0], n[1], n[2], d]; let k = i * 10; for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) Q[k++] += w * v[a] * v[b] }
  const err = (a: number, b: number, p: V) => { const v = [p[0], p[1], p[2], 1]; let k = 0, s = 0; for (let x = 0; x < 4; x++) for (let y = x; y < 4; y++) { s += (Q[a * 10 + k] + Q[b * 10 + k]) * v[x] * v[y] * (x === y ? 1 : 2); k++ } return Math.max(0, s) }
  const he = new Set<number>(), byId = new Set<number>()
  for (let i = 0; i < T.length; i += 3) for (let e = 0; e < 3; e++) { he.add(g[T[i + e]] * BIG + g[T[i + (e + 1) % 3]]); byId.add(T[i + e] * BIG + T[i + (e + 1) % 3]) }
  for (let i = 0; i < T.length; i += 3) {
    const [A, B, C] = [0, 1, 2].map((k) => vert(m, T[i + k])), c = cross(sub(B, A), sub(C, A)), n = unit(c), w = len(c) / 2; for (let k = 0; k < 3; k++) addQ(g[T[i + k]], n, -dot(n, A), w)
    for (let e = 0; e < 3; e++) { const a = T[i + e], b = T[i + (e + 1) % 3], border = !he.has(g[b] * BIG + g[a]); if (border || !byId.has(b * BIG + a)) { const pa = vert(m, a), pb = vert(m, b), s = unit(cross(sub(pb, pa), n)), l = dist(pa, pb) ** 2 * (border ? 8 : 2); addQ(g[a], s, -dot(s, pa), l); addQ(g[b], s, -dot(s, pa), l) } }
  }
  for (let round = 0; round < 60 && T.length / 3 > goal; round++) {
    const of = new Map<number, number[]>(); for (let i = 0; i < T.length; i += 3) for (let k = 0; k < 3; k++) { const a = g[T[i + k]], l = of.get(a); if (l) l.push(i); else of.set(a, [i]) }
    const dir = new Set<number>(); for (let i = 0; i < T.length; i += 3) for (let e = 0; e < 3; e++) dir.add(g[T[i + e]] * BIG + g[T[i + (e + 1) % 3]])
    const edge = new Map<number, number>(); for (const k of dir) { const r = (k % BIG) * BIG + Math.floor(k / BIG); if (!dir.has(r)) for (const v of [Math.floor(k / BIG), k % BIG]) edge.set(v, (edge.get(v) ?? 0) + 1) }
    const list: [number, number, number][] = []
    for (const k of dir) { const a = Math.floor(k / BIG), b = k % BIG; if (a > b && dir.has(b * BIG + a)) continue
      for (const [x, y] of [[a, b], [b, a]]) { if (edge.has(x) && !(edge.has(y) && (!dir.has(a * BIG + b) || !dir.has(b * BIG + a)))) continue; const l = dist(vert(m, x), vert(m, y)), bend = 1 - dot(norm(m, x), norm(m, y)); list.push([err(x, y, vert(m, y)) + bend * l * l * l * 0.02 + l ** 4 * 1e-4, x, y]) } }
    list.sort((p, q) => p[0] - q[0]); const busy = new Set<number>(), to2 = new Map<number, number>(); let left = T.length / 3 - goal, did = 0
    for (const [c, x, y] of list.slice(0, Math.max(50, list.length >> 2))) {
      if (left <= 0) break; if (busy.has(x) || busy.has(y) || c > worst * worst * worst) continue
      const tx = of.get(x)!, p = vert(m, y); let ok = true
      const nx = new Set<number>(), ny = new Set<number>(); for (const i of tx) for (let k = 0; k < 3; k++) nx.add(g[T[i + k]]); for (const i of of.get(y)!) for (let k = 0; k < 3; k++) ny.add(g[T[i + k]]); let common = 0; for (const v of nx) if (v !== x && v !== y && ny.has(v)) common++; if (common > 2) continue
      for (const i of tx) { const v = [T[i], T[i + 1], T[i + 2]]; if (v.some((k) => g[k] === y)) continue; const o = v.map((k) => vert(m, k)), q = v.map((k, j) => g[k] === x ? p : o[j]), n0 = unit(cross(sub(o[1], o[0]), sub(o[2], o[0]))), c1 = cross(sub(q[1], q[0]), sub(q[2], q[0])), h = len(c1) / Math.max(dist(q[0], q[1]), dist(q[1], q[2]), dist(q[2], q[0])); if (dot(n0, unit(c1)) < 0.7 || h < 2e-4) { ok = false; break } }
      if (!ok) continue
      to2.set(x, y); for (let k = 0; k < 10; k++) Q[y * 10 + k] += Q[x * 10 + k]; for (const v of nx) busy.add(v); busy.add(y); left -= 2; did++
    }
    if (!did) break
    const t: number[] = []
    for (let i = 0; i < T.length; i += 3) { const v = [T[i], T[i + 1], T[i + 2]].map((k) => { const y = to2.get(g[k]); if (y === undefined) return k; let b = -1, bd = -2; for (const w of wedges.get(y)!) { const d = dot(norm(m, w), norm(m, k)); if (d > bd) { bd = d; b = w } } return b }); if (g[v[0]] !== g[v[1]] && g[v[1]] !== g[v[2]] && g[v[2]] !== g[v[0]]) t.push(...v) }
    T = t
  }
  return tidy({ ...m, t: T })
}

// ---------------------------------------------------------------- parts
export function part(name: string, material: Material, ...ms: Mesh[]): Part {
  const m = tidy(ms.length === 1 ? ms[0] : joinMeshes(...ms)); return { name, material, positions: new Float32Array(m.p), normals: new Float32Array(m.n), index: new Uint32Array(m.t), ...(m.uv ? { uvs: new Float32Array(m.uv) } : {}) }
}
export const toMesh = (x: Mesh | Part): Mesh => 't' in x ? x : { p: Array.from(x.positions), n: Array.from(x.normals), t: Array.from(x.index), ...(x.uvs ? { uv: Array.from(x.uvs) } : {}) }

// ---------------------------------------------------------------- baked darkness
/** Ray tree over triangles. `hit(origin, direction, far)` = distance of some hit (any hit if `any`), or -1. */
export function tree(list: readonly (Mesh | Part)[]) {
  let n = 0; for (const x of list) n += triangles(x)
  const P = new Float64Array(n * 9); let w = 0
  for (const x of list) { const p = 't' in x ? x.p : x.positions, t = 't' in x ? x.t : x.index; for (let i = 0; i < t.length; i++) for (let k = 0; k < 3; k++) P[w++] = p[t[i] * 3 + k] }
  const ord = new Uint32Array(n).map((_, i) => i), cen = new Float64Array(n * 3), lo: number[] = [], hi: number[] = [], kid: number[] = [], cnt: number[] = []
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) cen[i * 3 + k] = (Math.min(P[i * 9 + k], P[i * 9 + 3 + k], P[i * 9 + 6 + k]) + Math.max(P[i * 9 + k], P[i * 9 + 3 + k], P[i * 9 + 6 + k])) / 2
  const node = (a: number, b: number): number => {
    const id = cnt.length, l = [Infinity, Infinity, Infinity], h = [-Infinity, -Infinity, -Infinity], cl = [...l], ch = [...h]
    for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) { const t = ord[i]; for (let v = 0; v < 9; v += 3) { l[k] = Math.min(l[k], P[t * 9 + v + k]); h[k] = Math.max(h[k], P[t * 9 + v + k]) } cl[k] = Math.min(cl[k], cen[t * 3 + k]); ch[k] = Math.max(ch[k], cen[t * 3 + k]) }
    lo.push(...l); hi.push(...h); kid.push(a); cnt.push(b - a); if (b - a <= 4) return id
    let bs = Infinity, bx = 0, bc = 0; const B = 12, ar = (x: number[], y: number[]) => { const d = [y[0] - x[0], y[1] - x[1], y[2] - x[2]]; return d[0] * d[1] + d[1] * d[2] + d[2] * d[0] }
    for (let x = 0; x < 3; x++) {
      const e = ch[x] - cl[x]; if (e < 1e-9) continue
      const c = new Array(B).fill(0), bl = c.map(() => [Infinity, Infinity, Infinity]), bh = c.map(() => [-Infinity, -Infinity, -Infinity])
      for (let i = a; i < b; i++) { const t = ord[i], s = Math.min(B - 1, Math.floor((cen[t * 3 + x] - cl[x]) / e * B)); c[s]++; for (let k = 0; k < 3; k++) for (let v = 0; v < 9; v += 3) { bl[s][k] = Math.min(bl[s][k], P[t * 9 + v + k]); bh[s][k] = Math.max(bh[s][k], P[t * 9 + v + k]) } }
      const L: number[] = [], grow = (s: number, l: number[], h: number[]) => { for (let k = 0; k < 3; k++) { l[k] = Math.min(l[k], bl[s][k]); h[k] = Math.max(h[k], bh[s][k]) } }
      let l = [Infinity, Infinity, Infinity], h = [-Infinity, -Infinity, -Infinity], q = 0; for (let s = 0; s < B - 1; s++) { grow(s, l, h); q += c[s]; L.push(q ? ar(l, h) * q : 0) }
      l = [Infinity, Infinity, Infinity]; h = [-Infinity, -Infinity, -Infinity]; q = 0; for (let s = B - 1; s > 0; s--) { grow(s, l, h); q += c[s]; const f = (q ? ar(l, h) * q : 0) + L[s - 1]; if (f < bs && q && q < b - a) { bs = f; bx = x; bc = cl[x] + e * s / B } }
    }
    let mid = a; if (bs < Infinity) { let i = a, j = b - 1; while (i <= j) { if (cen[ord[i] * 3 + bx] < bc) i++; else { const t = ord[i]; ord[i] = ord[j]; ord[j--] = t } } mid = i }
    if (mid <= a || mid >= b) mid = (a + b) >> 1
    cnt[id] = 0; node(a, mid); kid[id] = node(mid, b); return id
  }
  if (n) node(0, n)
  const LO = new Float64Array(lo), HI = new Float64Array(hi), K = new Int32Array(kid), C = new Int32Array(cnt), st = new Int32Array(96)
  return (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number, any = true) => {
    if (!n) return -1
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12); let top = 0, best = -1; st[top++] = 0
    while (top) {
      const i = st[--top], j = i * 3, x0 = (LO[j] - ox) * ix, x1 = (HI[j] - ox) * ix, y0 = (LO[j + 1] - oy) * iy, y1 = (HI[j + 1] - oy) * iy, z0 = (LO[j + 2] - oz) * iz, z1 = (HI[j + 2] - oz) * iz
      if (Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0) > Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), far)) continue
      if (!C[i]) { st[top++] = K[i]; st[top++] = i + 1; continue }
      for (let s = K[i]; s < K[i] + C[i]; s++) {
        const o = ord[s] * 9, ax = P[o], ay = P[o + 1], az = P[o + 2], e1x = P[o + 3] - ax, e1y = P[o + 4] - ay, e1z = P[o + 5] - az, e2x = P[o + 6] - ax, e2y = P[o + 7] - ay, e2z = P[o + 8] - az
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (det > -1e-14 && det < 1e-14) continue
        const f = 1 / det, tx = ox - ax, ty = oy - ay, tz = oz - az, u = (tx * px + ty * py + tz * pz) * f; if (u < 0 || u > 1) continue
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dx * qx + dy * qy + dz * qz) * f; if (v < 0 || u + v > 1) continue
        const t = (e2x * qx + e2y * qy + e2z * qz) * f; if (t > 1e-6 && t < far) { if (any) return t; far = t; best = t }
      }
    }
    return best
  }
}
/**
 * Writes `shade` into the parts: 1 = open, 0 = dark. 128 rays per vertex against all parts (glass lets light through) and the ground at y = 0.
 * Ground under the car counts as dark, open ground as light. `others` = more things that cast darkness, for example the rest of the car.
 */
export function bake(parts: readonly Part[], o: { rays?: number; far?: number; ground?: boolean; others?: readonly (Part | Mesh)[] } = {}) {
  const N = o.rays ?? 128, far = o.far ?? 2.5, solid = [...parts.filter((p) => p.material !== 'glass'), ...(o.others ?? []).filter((p) => !('material' in p) || p.material !== 'glass')], hit = tree(solid)
  const dirs = Array.from({ length: N }, (_, i) => { const r = Math.sqrt((i + 0.5) / N), a = i * 2.399963; return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)] })
  // how much sky each place of the ground sees, once on a 10 cm grid
  const gr = new Map<number, number>(), ground = (x: number, z: number) => { const i = Math.round(x * 10), j = Math.round(z * 10), k = (i + 2000) * 5000 + j + 2000; let s = gr.get(k); if (s === undefined) { let c = 0; for (let q = 0; q < 32; q++) { const d = dirs[(q * 4 + 1) % N]; if (hit(i / 10, 0.001, j / 10, d[0], d[2], d[1], far) >= 0) c++ } s = 1 - c / 32; gr.set(k, s) } return s }
  for (const p of parts) {
    const n = p.positions.length / 3, s = new Float32Array(n), done = new Map<string, number>()
    for (let i = 0; i < n; i++) {
      const [x, y, z] = at3(p.positions, i), v = at3(p.normals, i), key = `${x},${y},${z},${v}`, had = done.get(key); if (had !== undefined) { s[i] = had; continue }
      const u = unit(cross(Math.abs(v[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], v)), w = cross(v, u), ox = x + v[0] * 1.2e-3, oy = y + v[1] * 1.2e-3, oz = z + v[2] * 1.2e-3; let light = 0
      const spin = ((i * 0.618034) % 1) * 6.2832, cs = Math.cos(spin), sn = Math.sin(spin)
      for (const [a0, b0, c] of dirs) {
        const a = a0 * cs - b0 * sn, b = a0 * sn + b0 * cs, dx = u[0] * a + w[0] * b + v[0] * c, dy = u[1] * a + w[1] * b + v[1] * c, dz = u[2] * a + w[2] * b + v[2] * c
        const down = o.ground !== false && dy < -1e-3 ? -oy / dy : Infinity
        if (hit(ox, oy, oz, dx, dy, dz, Math.min(far, down)) >= 0) continue
        light += down < 12 ? ground(ox + dx * down, oz + dz * down) : 1
      }
      done.set(key, s[i] = Math.max(0, Math.min(1, light / N)))
    }
    p.shade = s
  }
  return parts
}

// ---------------------------------------------------------------- file
const oct = (x: number, y: number, z: number): P2 => { const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / s, v = y / s; if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)]; return [u, v] }
type Head = { parts: { name: string; material: Material; vertices: number; indices: number; min: number[]; size: number[]; uvMin?: number[]; uvSize?: number[]; shade: boolean; at: number }[]; extra?: unknown }
/** All parts in one file: 'HERO', length of the head, JSON head, then per part position u16x3, normal i16x2 (octahedral), index u32, uv u16x2, shade u8. */
export function pack(parts: readonly Part[], extra?: unknown): Uint8Array {
  const head: Head = { parts: [], extra }; let at = 0; const four = (n: number) => (n + 3) & ~3
  const range = (a: ArrayLike<number>, w: number) => { const lo = Array(w).fill(Infinity), hi = Array(w).fill(-Infinity); for (let i = 0; i < a.length; i++) { lo[i % w] = Math.min(lo[i % w], a[i]); hi[i % w] = Math.max(hi[i % w], a[i]) } return [lo, hi.map((h, i) => Math.max(1e-9, h - lo[i]))] }
  for (const p of parts) {
    const n = p.positions.length / 3, [min, size] = range(p.positions, 3), uv = p.uvs ? range(p.uvs, 2) : undefined
    head.parts.push({ name: p.name, material: p.material, vertices: n, indices: p.index.length, min, size, ...(uv ? { uvMin: uv[0], uvSize: uv[1] } : {}), shade: !!p.shade, at }); at += four(n * 6) + n * 4 + p.index.length * 4 + (uv ? n * 4 : 0) + (p.shade ? four(n) : 0)
  }
  const text = new TextEncoder().encode(JSON.stringify(head)), start = 8 + four(text.length), out = new Uint8Array(start + at).fill(32, 8, start), dv = new DataView(out.buffer); out.set([72, 69, 82, 79]); dv.setUint32(4, start - 8, true); out.set(text, 8)
  parts.forEach((p, k) => {
    const h = head.parts[k], n = h.vertices; let o = start + h.at
    const P = new Uint16Array(out.buffer, o, n * 3); for (let i = 0; i < n * 3; i++) P[i] = Math.round((p.positions[i] - h.min[i % 3]) / h.size[i % 3] * 65535); o += four(n * 6)
    const N = new Int16Array(out.buffer, o, n * 2); for (let i = 0; i < n; i++) { const [u, v] = oct(p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2]); N[i * 2] = Math.round(u * 32767); N[i * 2 + 1] = Math.round(v * 32767) } o += n * 4
    new Uint32Array(out.buffer, o, h.indices).set(p.index); o += h.indices * 4
    if (p.uvs) { const U = new Uint16Array(out.buffer, o, n * 2); for (let i = 0; i < n * 2; i++) U[i] = Math.round((p.uvs[i] - h.uvMin![i % 2]) / h.uvSize![i % 2] * 65535); o += n * 4 }
    if (p.shade) for (let i = 0; i < n; i++) out[o + i] = Math.round(p.shade[i] * 255)
  })
  return out
}
export function unpack(file: ArrayBuffer | Uint8Array): Part[] {
  const b = file instanceof Uint8Array ? file.slice().buffer : file, dv = new DataView(b); if (dv.getUint32(0, true) !== 0x4f524548) throw new Error('not a HERO file')
  const start = 8 + dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, start - 8))) as Head, four = (n: number) => (n + 3) & ~3
  return head.parts.map((h) => {
    const n = h.vertices; let o = start + h.at; const P = new Uint16Array(b, o, n * 3), positions = new Float32Array(n * 3), normals = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) positions[i] = h.min[i % 3] + P[i] / 65535 * h.size[i % 3]; o += four(n * 6)
    const N = new Int16Array(b, o, n * 2); for (let i = 0; i < n; i++) { let x = N[i * 2] / 32767, y = N[i * 2 + 1] / 32767; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]; const l = Math.hypot(x, y, z); normals.set([x / l, y / l, z / l], i * 3) } o += n * 4
    const p: Part = { name: h.name, material: h.material, positions, normals, index: new Uint32Array(b, o, h.indices).slice() }; o += h.indices * 4
    if (h.uvMin) { const U = new Uint16Array(b, o, n * 2); p.uvs = new Float32Array(n * 2); for (let i = 0; i < n * 2; i++) p.uvs[i] = h.uvMin[i % 2] + U[i] / 65535 * h.uvSize![i % 2]; o += n * 4 }
    if (h.shade) p.shade = Float32Array.from(new Uint8Array(b, o, n), (v) => v / 255)
    return p
  })
}
