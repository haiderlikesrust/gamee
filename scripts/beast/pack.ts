// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * From a cage to the file of the game. `make` = smooth skin, weights of 44 bones, texture places, lighter versions, hair cards. `pack` writes, `unpack` reads (no imports are used by it, so it also runs in the page).
 * All versions share one list of points: a lighter version is only another list of triangles. The points of the cage come first, so the shell for the fur lies exactly in the skin.
 */
import { add, cross, dist, dot, len, mix, mul, reduce, sub, unit, type Mesh, type V } from './kit'
import type { Half } from './hoof'
import { sky } from './view'
export type BoneAt = { name: string; parent: number; at: V }
export type Skin = { p: Float32Array; n: Float32Array; uv: Float32Array; bone: Uint8Array; weight: Uint8Array; look: Uint8Array; shade: Uint8Array; swell: Uint8Array; levels: Uint32Array[]; shell: Uint32Array; strips: Strips }
export type Strips = { p: Float32Array; n: Float32Array; uv: Float32Array; root: Float32Array; bone: Uint8Array; weight: Uint8Array; index: Uint32Array }
/** What a point is made of: decides fur, colour and shine. */
export const LOOK = { fur: 0, nose: 1, claw: 2, wet: 3, ear: 4, horn: 5 } as const // wet: inside of mouth and nostril, edge of the lids; ear: thin hair inside the ear; horn: stub under the antler
export const MUSCLES = ['thigh', 'shin', 'blade', 'arm', 'forearm'] as const // swell: [number of the muscle + 1, + 5 on his right side; how much]

// ---------------------------------------------------------------- one round of smoothing that also carries weights
type Row = Map<number, number>
const plus = (to: Row, from: Row, k: number) => { for (const [i, v] of from) to.set(i, (to.get(i) ?? 0) + v * k) }
export type Smooth = { faces: number[][]; rows: Row[]; from: number[][] } // rows: every new point as a mix of cage points; from: [old face, its corner]
/** Catmull-Clark once, then onto the limit surface. Every point is kept as a recipe of the cage points. */
export function smooth(faces: readonly number[][], count: number, creases: readonly (readonly [number, number, number])[]): Smooth {
  const key = (a: number, b: number) => a < b ? a * 1e6 + b : b * 1e6 + a, sharp = new Map(creases.map(([a, b, s]) => [key(a, b), s])), one = (i: number): Row => new Map([[i, 1]])
  const round = (F: readonly number[][], n: number, cut: Map<number, number>) => {
    const face: Row[] = F.map((f) => new Map(f.map((v) => [v, 1 / f.length]))), E = new Map<number, { a: number; b: number; f: number[]; id: number }>(), vf: number[][] = Array.from({ length: n }, () => []), ve: number[][] = Array.from({ length: n }, () => [])
    F.forEach((f, i) => f.forEach((a, k) => { const b = f[(k + 1) % f.length], q = key(a, b); vf[a].push(i); const e = E.get(q); if (e) e.f.push(i); else { E.set(q, { a, b, f: [i], id: 0 }); ve[a].push(q); ve[b].push(q) } }))
    const rows: Row[] = Array.from({ length: n }, () => new Map()), next = new Map<number, number>(); let id = n
    const edge = [...E.entries()].map(([q, e]) => { e.id = id++; const s = e.f.length < 2 ? 9 : cut.get(q) ?? 0, r: Row = new Map(), k = Math.min(1, s); plus(r, one(e.a), 0.5 * k + 0.25 * (1 - k)); plus(r, one(e.b), 0.5 * k + 0.25 * (1 - k)); if (k < 1) for (const f of e.f) plus(r, face[f], 0.25 * (1 - k)); if (s > 1) { next.set(key(e.a, e.id), s - 1); next.set(key(e.b, e.id), s - 1) } return r })
    for (let v = 0; v < n; v++) {
      const m = ve[v].length, r = rows[v]; if (!m) { r.set(v, 1); continue }
      const hard = ve[v].filter((q) => (E.get(q)!.f.length < 2 ? 9 : cut.get(q) ?? 0) > 0), k = hard.length < 2 ? 0 : Math.min(1, hard.reduce((s, q) => s + Math.min(1, E.get(q)!.f.length < 2 ? 9 : cut.get(q)!), 0) / hard.length)
      if (k < 1) { const s = 1 - k; plus(r, one(v), s * (m - 3) / m); for (const f of vf[v]) plus(r, face[f], s / m / vf[v].length); for (const q of ve[v]) { const e = E.get(q)!; plus(r, one(e.a), s / m / m); plus(r, one(e.b), s / m / m) } }
      if (k > 0) { if (hard.length > 2) plus(r, one(v), k); else { plus(r, one(v), 0.75 * k); for (const q of hard) { const e = E.get(q)!; plus(r, one(e.a === v ? e.b : e.a), 0.125 * k) } } }
    }
    const all = [...rows, ...edge, ...face], F2: number[][] = [], from: number[][] = []
    F.forEach((f, i) => f.forEach((a, k) => { F2.push([a, E.get(key(a, f[(k + 1) % f.length]))!.id, n + edge.length + i, E.get(key(a, f[(k + f.length - 1) % f.length]))!.id]); from.push([i, k]) }))
    return { faces: F2, rows: all, from, cut: next }
  }
  const A = round(faces, count, sharp), n = A.rows.length, nb: { e: Set<number>; f: number[] }[] = Array.from({ length: n }, () => ({ e: new Set(), f: [] })), hard = new Map<number, number[]>()
  for (const q of A.cut.keys()) { const b = q % 1e6, a = Math.round((q - b) / 1e6); hard.set(a, [...(hard.get(a) ?? []), b]); hard.set(b, [...(hard.get(b) ?? []), a]) }
  for (const f of A.faces) f.forEach((v, k) => { nb[v].e.add(f[(k + 1) % 4]); nb[v].e.add(f[(k + 3) % 4]); nb[v].f.push(f[(k + 2) % 4]) })
  const rows = A.rows.map((r, v) => { // limit place of the smooth surface
    const m = nb[v].e.size, o: Row = new Map(), h = hard.get(v); if (h?.length === 2) { plus(o, r, 2 / 3); for (const e of h) plus(o, A.rows[e], 1 / 6); return o } if (h && h.length > 2) return r
    const d = m * (m + 5); plus(o, r, m * m / d); for (const e of nb[v].e) plus(o, A.rows[e], 4 / d); for (const f of nb[v].f) plus(o, A.rows[f], 1 / d); return o
  })
  return { faces: A.faces, rows, from: A.from }
}
export const apply = (r: Row, p: readonly V[]): V => { let x = 0, y = 0, z = 0; for (const [i, k] of r) { x += p[i][0] * k; y += p[i][1] * k; z += p[i][2] * k } return [x, y, z] }
export function normals(p: ArrayLike<number>, t: ArrayLike<number>, same?: readonly number[]): Float32Array {
  const n = new Float64Array(p.length), id = (i: number) => same ? same[i] : i
  for (let i = 0; i < t.length; i += 3) for (let e = 0; e < 3; e++) { // weight by angle: even on narrow triangles
    const a = t[i + e] * 3, b = t[i + (e + 1) % 3] * 3, c = t[i + (e + 2) % 3] * 3, u: V = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], v: V = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]], x = cross(u, v), l = len(x); if (l < 1e-14) continue
    const w = Math.atan2(l, dot(u, v)) / l, o = id(t[i + e]) * 3; n[o] += x[0] * w; n[o + 1] += x[1] * w; n[o + 2] += x[2] * w
  }
  const out = new Float32Array(p.length); for (let i = 0; i < p.length / 3; i++) { const o = id(i) * 3, u = unit([n[o], n[o + 1], n[o + 2]]); out.set(u, i * 3) } return out
}

// ---------------------------------------------------------------- weights
const soft = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const toLine = (p: V, a: V, b: V) => { const d = [b[1] - a[1], b[2] - a[2]], l = d[0] * d[0] + d[1] * d[1], t = Math.min(1, Math.max(0, ((p[1] - a[1]) * d[0] + (p[2] - a[2]) * d[1]) / l)); return Math.hypot(p[1] - a[1] - d[0] * t, p[2] - a[2] - d[1] * t) }
/** Weights of the points of the half cage (left side). */
export function weights(h: Half, bones: readonly BoneAt[], at: { mouth: number; head: number }): Row[] {
  const B = (n: string) => { const i = bones.findIndex((b) => b.name === n); if (i < 0) throw new Error(n); return i }, A = (n: string) => bones[B(n)].at, W = (o: Record<string, number>): Row => new Map(Object.entries(o).filter(([, v]) => v > 0.001).map(([n, v]) => [B(n), v]))
  const chain = ['pelvis', 'loin1', 'loin2', 'chest1', 'chest2', 'neck1', 'neck2', 'neck3', 'neck4', 'head'], J = chain.map(A), rings = new Map<number, V[]>()
  h.tags.forEach((t, i) => { if (t.part === 'body') rings.set(t.r, [...(rings.get(t.r) ?? []), h.points[i]]) })
  // Place of a ring along the spine: 3.4 = four tenths of the way through the fourth bone.
  const place = (r: number) => { const l = rings.get(r)!, top = l[0], low = l[l.length - 1], c: V = r < 14 ? [0, 0, mix(top, low, 0.25)[2]] : mix(top, low, 0.4); if (r < 14) { if (c[2] < J[0][2]) return 0.2; for (let i = 0; i < 5; i++) if (c[2] < J[i + 1][2]) return i + (c[2] - J[i][2]) / (J[i + 1][2] - J[i][2]) }
    let b = 0, d = 1e9; for (let i = 4; i < 9; i++) for (let k = 0; k <= 20; k++) { const e = dist(mix(J[i], J[i + 1], k / 20), [0, c[1], c[2]]); if (e < d) { d = e; b = i + k / 20 } } return b }
  const spline = (x: number) => { const a = Math.abs(x); return a < 0.5 ? 0.75 - a * a : a < 1.5 ? 0.5 * (1.5 - a) ** 2 : 0 }, along = (u: number): Row => { const r: Row = new Map(); let s = 0; for (let k = 0; k < 10; k++) { const v = spline(u - k - 0.5 - (k === 9 ? 0.3 : 0)); if (v > 0) { r.set(B(chain[k]), v); s += v } } for (const [k, v] of r) r.set(k, v / s); return r }
  const spine = new Map([...rings.keys()].map((r) => [r, r >= at.head + 1 ? W({ head: 1 }) : r === at.head ? W({ head: 0.86, neck4: 0.14 }) : r === at.head - 1 ? W({ head: 0.42, neck4: 0.46, neck3: 0.12 }) : along(place(r))]))
  const mixed = (a: Row, b: Row, k: number): Row => { const r: Row = new Map(); plus(r, a, 1 - k); plus(r, b, k); return r }, even = (r: Row): Row => { let s = 0; for (const v of r.values()) s += v; return new Map([...r].map(([k, v]) => [k, v / s])) }
  const tibia = unit(sub(A('cannonHL'), A('shinHL')))
  const limb = (p: V): [Row, number] => { // share that legs take from the trunk
    const f = p[2] > 0, side = f ? soft(0.022, 0.085, p[0]) : soft(0.02, 0.09, p[0])
    const l: [string, number][] = f ? [['bladeFL', 1 - soft(0.045, 0.165, toLine(p, A('bladeFL'), A('armFL')))], ['armFL', 1 - soft(0.05, 0.185, toLine(p, A('armFL'), A('forearmFL')))], ['forearmFL', 1 - soft(0.02, 0.12, toLine(p, A('forearmFL'), A('cannonFL')))]]
      : [['thighHL', 1 - soft(0.07, 0.235, toLine(p, A('thighHL'), A('shinHL')))], ['shinHL', (1 - soft(0.03, 0.14, toLine(p, A('shinHL'), A('cannonHL')))) * 0.8]]
    const most = Math.max(...l.map((x) => x[1])), sum = l.reduce((s, x) => s + x[1] ** 1.6, 0); return [sum ? new Map(l.map(([n, v]) => [B(n), v ** 1.6 / sum])) : W(f ? { bladeFL: 1 } : { thighHL: 1 }), Math.min(0.94, most * 1.05) * side]
  }
  const legs: Record<string, (r: number, k: number, p: V) => Row> = {
    fore: (r, _k, p) => [W({ forearmFL: 0.58, armFL: 0.42 }), W({ forearmFL: 0.90, armFL: 0.10 }), W({ forearmFL: 1 }), W({ forearmFL: 0.93, cannonFL: 0.07 }), W({ forearmFL: 0.68, cannonFL: 0.32 }), W({ forearmFL: 0.30, cannonFL: 0.70 }), W({ forearmFL: 0.03, cannonFL: 0.97 }), W({ cannonFL: 1 }), W({ cannonFL: 1 }), W({ cannonFL: 0.93, pasternFL: 0.07 }), W({ cannonFL: 0.52, pasternFL: 0.48 }), W({ pasternFL: 0.93, hoofFL: 0.07 }), W({ pasternFL: 0.42, hoofFL: 0.58 })][r],
    hind: (r, k, p) => { const back = [0.8, 0.45, 0.1, 0, 0, 0, 0.1, 0.45, 0.8, 1][k]; if (r < 2) { const t = soft(-0.075, 0.10, dot(sub(p, A('shinHL')), tibia)); return W({ thighHL: 1 - t, shinHL: t }) }
      return [W({ shinHL: 1 - 0.08 * back, cannonHL: 0.08 * back }), W({ shinHL: 0.84 - 0.62 * back, cannonHL: 0.16 + 0.62 * back }), W({ shinHL: 0.46 - 0.36 * back, cannonHL: 0.54 + 0.36 * back }), W({ shinHL: 0.08, cannonHL: 0.92 }), W({ cannonHL: 1 }), W({ cannonHL: 1 }), W({ cannonHL: 1 }), W({ cannonHL: 0.93, pasternHL: 0.07 }), W({ cannonHL: 0.52, pasternHL: 0.48 }), W({ pasternHL: 0.93, hoofHL: 0.07 }), W({ pasternHL: 0.42, hoofHL: 0.58 })][r - 2] },
  }
  const isFore = (p: V) => p[2] > 0
  let out = h.tags.map((t, i): Row => {
    const p = h.points[i], r = t.r, c = t.c
    switch (t.part) {
      case 'body': {
        if (r >= at.head) { const up = soft(at.head, at.head + 3, r), j = c === 8 ? 0.95 * up : c === 7 ? 0.9 * up : c === 6 ? (r > at.mouth ? 1 : 0.5 * up) : c === 5 && r <= at.mouth ? 0.14 * up : 0; return r >= 33 && c > 5 || j > 0 ? mixed(spine.get(r)!, W({ jaw: 1 }), Math.min(1, j)) : spine.get(r)! }
        let w = spine.get(r)!; const low = [0, 0, 0, 0, 0.05, 0.22, 0.42, 0.55, 0.6][c]
        if (r > 3 && r < 11) w = mixed(w, W({ belly: 1 }), low * [0.25, 0.7, 1, 1, 0.8, 0.45, 0.15][r - 4]); if (r > 13 && r < 19) w = mixed(w, W({ throat: 1 }), low * 0.85 * [0.3, 0.75, 1, 0.85, 0.35][r - 14])
        const [l] = limb(p), near = (r < 7 ? h.pull.hind : h.pull.fore)[r] ?? 0, high = (r < 7 ? [0.04, 0.12, 0.36, 0.66, 0.86, 0.92, 0.92, 0.40, 0.04] : [0.03, 0.30, 0.62, 0.82, 0.92, 0.95, 0.95, 0.42, 0.03])[c]
        return near ? mixed(w, l, (c > 5 ? near ** 1.7 : c === 5 ? near ** 1.25 : near) * high) : w // how much the rings go with the leg: pull
      }
      case 'fore': case 'hind': return legs[t.part](r, c, p)
      case 'claw': case 'dew': { const s = isFore(p) ? 'FL' : 'HL'; return t.part === 'dew' ? W({ [`cannon${s}`]: 0.2, [`pastern${s}`]: 0.8 }) : W({ [`hoof${s}`]: 1 }) }
      case 'tail': return [W({ pelvis: 0.35, tail1: 0.65 }), W({ tail1: 0.5, tail2: 0.5 }), W({ tail2: 0.5, tail3: 0.5 }), W({ tail3: 1 })][r]
      case 'ear': return r === 0 ? W({ head: 0.6, earL: 0.4 }) : r === 1 ? W({ head: 0.12, earL: 0.88 }) : W({ earL: 1 })
      case 'eye': { const high = c < 4 ? [0.55, 1, 1, 0.55][c] : 0, k = high * [0.12, 0.55, 1, 1, 0][r]; return W({ head: 1 - k, lidL: k }) }
      case 'lips': return c ? W({ head: 0.5, jaw: 0.5 }) : W({ head: 1 })
      default: return W({ head: 1 })
    }
  })
  // The lower lip and the corner of the mouth go with the jaw, everything on the trunk is evened out twice.
  const near: Set<number>[] = h.points.map(() => new Set()); for (const f of h.faces) f.forEach((a, k) => { const b = f[(k + 1) % f.length]; near[a].add(b); near[b].add(a) })
  const legNear = h.tags.map((t) => t.part === 'body' && t.c > 3 && (t.r < 6 || t.r > 8 && t.r < 16))
  for (let round = 0; round < 3; round++) out = out.map((w, i) => { const t = h.tags[i]; if (t.part !== 'body' || t.r >= at.head - 1 || round > 1 && !legNear[i]) return w; const r: Row = new Map(); plus(r, w, 0.6); for (const j of near[i]) plus(r, out[j], 0.4 / near[i].size); return r })
  // On the middle line left and right legs pull alike.
  return out.map((w, i) => { if (Math.abs(h.points[i][0]) > 1e-6) return even(w); const r: Row = new Map(); for (const [b, v] of w) { const o = other(bones, b); r.set(b, (r.get(b) ?? 0) + v / 2); r.set(o, (r.get(o) ?? 0) + v / 2) } return even(r) })
}
const other = (bones: readonly BoneAt[], i: number) => { const n = bones[i].name, m = /(HL|FL|earL|eyeL|lidL)$/.test(n) ? n.slice(0, -1) + 'R' : n; return m === n ? i : bones.findIndex((b) => b.name === m) }
/**
 * Improves weights by trying them: in given poses the skin on trunk and thighs should stretch as little as possible and keep its width (struts from side to side and from back to belly).
 * The skin moves linearly with its weights, so the way down is known; every point only chooses among bones that its neighbours use.
 */
export function settle(h: Half, start: Row[], bones: readonly BoneAt[], poses: readonly (readonly { q: Turn; at: V }[])[], o: { head: number; rounds?: number; free?: (t: Half['tags'][number]) => boolean }): Row[] {
  const n = h.points.length, T = h.tags, mir = bones.map((_, i) => { const m = bones[i].name.replace(/(H|F|ear|eye|lid)([LR])$/, (_x, a, b) => a + (b === 'L' ? 'R' : 'L')); return bones.findIndex((b) => b.name === m) }), mid = h.points.map((p) => Math.abs(p[0]) < 1e-6)
  const free = T.map((t) => o.free ? o.free(t) : t.part === 'body' && t.r < 18 && t.c > 1 || t.part === 'fore' && t.r < 2 || t.part === 'hind' && t.r < 3), near: Set<number>[] = h.points.map(() => new Set()), hold = T.map((t) => t.part === 'body' ? (t.r < 11 ? 0 : HOLD[t.r - 11 + Math.max(0, t.c - 4) * 0.5 | 0] ?? 20) : 0); for (const f of h.faces) f.forEach((a, k) => { const b = f[(k + 1) % f.length]; near[a].add(b); near[b].add(a) })
  const may = start.map((w, i) => { const s = new Map<number, number>(); const put = (r: Row, k: number) => { for (const [b, v] of r) if (v > 0.01) s.set(b, Math.max(s.get(b) ?? 0, v * k)) }; put(w, 4); if (free[i]) for (const j of near[i]) { put(start[j], 2); for (const e of near[j]) put(start[e], 1) } if (mid[i]) for (const b of [...s.keys()]) if (!s.has(mir[b])) s.set(mir[b], s.get(b)!); return [...s].sort((a, b) => b[1] - a[1]).slice(0, free[i] ? 9 : 4).map((x) => x[0]) })
  // Point i of side 0 (left) or 1. Every edge and strut once.
  const id = (i: number, side: number) => mid[i] ? i : i + side * n, E: [number, number, number][] = [], had = new Set<string>(), X = (v: number): V => { const p = h.points[v % n]; return v >= n ? [-p[0], p[1], p[2]] : p }, link = (a: number, b: number, k: number) => { const s = a < b ? `${a},${b}` : `${b},${a}`; if (a === b || had.has(s) || !free[a % n] && !free[b % n]) return; had.add(s); E.push([a, b, k]) }
  for (const f of h.faces) for (const side of [0, 1]) { f.forEach((a, k) => link(id(a, side), id(f[(k + 1) % f.length], side), 1)); if (f.length === 4) { link(id(f[0], side), id(f[2], side), 0.6); link(id(f[1], side), id(f[3], side), 0.6) } }
  const at = new Map(T.map((t, i) => [`${t.part}${t.r}/${t.c}`, i])), g = (p: string, r: number, c: number) => at.get(`${p}${r}/${c}`); for (let r = 0; r < o.head; r++) for (const [a, b, x] of [[1, 1, 1], [2, 2, 1], [3, 3, 1], [4, 4, 1], [5, 5, 1], [6, 6, 1], [7, 7, 1], [0, 8, 0], [1, 7, 0], [2, 7, 0], [3, 7, 0], [4, 8, 0], [4, 0, 0], [3, 6, 0], [2, 6, 1], [6, 2, 1], [5, 1, 1]]) { const i = g('body', r, a), j = g('body', r, b); if (i === undefined || j === undefined) continue; for (const side of [0, 1]) link(id(i, side), id(j, x ? 1 - side : side), 0.5) }
  for (const part of ['fore', 'hind']) for (let r = 0; r < 3; r++) for (let k = 0; k < 5; k++) for (const side of [0, 1]) { const i = g(part, r, k)!, j = g(part, r, k + 5)!; link(id(i, side), id(j, side), 0.8) }
  const len0 = E.map(([a, b]) => Math.max(0.012, dist(X(a), X(b)))), w = may.map((l, i) => l.map((b) => start[i].get(b) ?? 0)), use = new Set(E.flatMap(([a, b]) => [a, b])), list = [...use], V0 = poses.map((pose) => new Map(list.map((v) => { const p = X(v), side = v >= n, l = may[v % n]; return [v, l.flatMap((b) => { const k = side ? mir[b] : b; return add(rotate(pose[k].q, sub(p, bones[k].at)), pose[k].at) })] as const })))
  const vel = w.map((l) => l.map(() => 0)), sq = w.map((l) => l.map(() => 0)), rounds = o.rounds ?? 500; let first = 0, last = 0
  for (let r = 0; r < rounds; r++) { const G = w.map((l) => l.map(() => 0)); let cost = 0
    for (const M of V0) { const P = new Map<number, V>(), D = new Map<number, V>(); for (const v of list) { const m = M.get(v)!, l = w[v % n]; let x = 0, y = 0, z = 0; for (let k = 0; k < l.length; k++) { x += m[k * 3] * l[k]; y += m[k * 3 + 1] * l[k]; z += m[k * 3 + 2] * l[k] } P.set(v, [x, y, z]); D.set(v, [0, 0, 0]) }
      E.forEach(([a, b, k], e) => { const A = P.get(a)!, B = P.get(b)!, x = A[0] - B[0], y = A[1] - B[1], z = A[2] - B[2], L = Math.hypot(x, y, z) || 1e-6, q = L / len0[e] - 1, c = k * (q > 0 ? 1 : 1.3) * (1 + 2 * Math.abs(q)); cost += c * q * q; const f = 2 * c * q / L; const da = D.get(a)!, db = D.get(b)!; da[0] += f * x; da[1] += f * y; da[2] += f * z; db[0] -= f * x; db[1] -= f * y; db[2] -= f * z })
      for (const v of list) { const i = v % n; if (!free[i]) continue; const m = M.get(v)!, d = D.get(v)!, g = G[i]; for (let k = 0; k < g.length; k++) g[k] += d[0] * m[k * 3] + d[1] * m[k * 3 + 1] + d[2] * m[k * 3 + 2] } }
    // Neighbours should not differ much.
    for (let i = 0; i < n; i++) if (free[i]) { const m = new Map(may[i].map((b, k) => [b, k])); for (const j of near[i]) may[j].forEach((b, k) => { const e = m.get(b); if (e !== undefined) G[i][e] -= 2 * poses.length * EVEN * w[j][k] }); G[i].forEach((_, k) => { G[i][k] += 2 * poses.length * EVEN * w[i][k] * near[i].size + 2 * poses.length * hold[i] * (w[i][k] - (start[i].get(may[i][k]) ?? 0)) }) }
    if (!r) first = cost; last = cost; const rate = 0.02 * (1 - 0.9 * r / rounds)
    for (let i = 0; i < n; i++) if (free[i]) { const g = G[i], l = w[i], mean = g.reduce((a, b) => a + b, 0) / g.length; for (let k = 0; k < l.length; k++) { const q = g[k] - mean; vel[i][k] = 0.9 * vel[i][k] + 0.1 * q; sq[i][k] = 0.99 * sq[i][k] + 0.01 * q * q } const size = Math.sqrt(Math.max(...sq[i]) / (1 - 0.99 ** (r + 1))) + 1e-9; for (let k = 0; k < l.length; k++) l[k] = Math.max(0, l[k] - rate * vel[i][k] / (1 - 0.9 ** (r + 1)) / size); if (mid[i]) may[i].forEach((b, k) => { const e = may[i].indexOf(mir[b]); if (e > k) l[k] = l[e] = (l[k] + l[e]) / 2 }); const s = l.reduce((a, b) => a + b, 0); for (let k = 0; k < l.length; k++) l[k] /= s } }
  console.log(`weights settled: strain ${first.toFixed(0)} -> ${last.toFixed(0)}`); return w.map((l, i) => { const r: Row = new Map(); let s = 0; const o4 = l.map((v, k) => [v, may[i][k]] as const).sort((a, b) => b[0] - a[0]).slice(0, mid[i] ? 6 : 4); for (const [v] of o4) s += v; for (const [v, b] of o4) if (v / s > 0.004) r.set(b, v / s); return r })
}
/** Evens out weights round shoulder and breast, so no single point runs ahead of its neighbours. */
function calm(h: Half, w: Row[], rounds: number): Row[] {
  const near: Set<number>[] = h.points.map(() => new Set()); for (const f of h.faces) f.forEach((a, k) => { const b = f[(k + 1) % f.length]; near[a].add(b); near[b].add(a) })
  for (let i = 0; i < rounds; i++) w = w.map((v, a) => { const t = h.tags[a]; if (t.part !== 'body' || t.r < 9 || t.r > 18 || !t.c) return v; const r: Row = new Map(); plus(r, v, 0.5); for (const b of near[a]) plus(r, w[b], 0.5 / near[a].size); return r })
  return w
}
const EVEN = 1.5, HOLD = [0, 0.15, 0.5, 1.2, 3, 8, 20] // towards the neck the skin stays with its plain weights
/** The four strongest, as bytes that add up to 255. */
function four(w: Row): [number[], number[]] {
  const l = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4); while (l.length < 4) l.push([0, 0]); const s = l.reduce((q, x) => q + x[1], 0), v = l.map((x) => Math.round(x[1] / s * 255)); v[0] += 255 - v.reduce((a, b) => a + b, 0); return [l.map((x) => x[0]), v]
}

// ---------------------------------------------------------------- texture places: pieces of skin laid flat with little stretch
type Chart = { name: string; faces: number[]; grow: number; cut?: (a: number, b: number) => boolean }
function charts(h: Half, head: number): Chart[] {
  const l: Record<string, Chart> = {}, put = (name: string, grow: number, i: number, cut?: Chart['cut']) => (l[name] ??= { name, grow, faces: [], cut }).faces.push(i), T = h.tags
  const seam = (part: string, c: number) => (a: number, b: number) => [a, b].every((v) => T[v].part === part && T[v].c === c)
  h.faces.forEach((f, i) => { const p = h.part[i], z = h.points[f[0]][2]
    if (p === 'body') put('body', 1, i); else if (p === 'head' || p === 'lid' || p === 'nose' || p === 'horn') put('head', 1.75, i)
    else if (p === 'hind') put('hind', 1.1, i); else if (p === 'fore') put('fore', 1.1, i)
    else if (p === 'dew' || p === 'claw' || p === 'sole') { const t = f.map((v) => T[v]).find((t) => t.claw !== undefined)!; put(`${p === 'sole' ? 'sole' : p}${z > 0 ? 'F' : 'H'}${t.claw}`, p === 'claw' ? 1.2 : 0.6, i) }
    else if (p === 'ear') { const c = f.map((v) => T[v]).filter((t) => t.part === 'ear').map((t) => t.c), into = c.every((k) => k >= 2 && k <= 6); put(into ? 'ear in' : 'ear out', 1.5, i) }
    else put(p, p === 'mouth' ? 0.6 : 0.8, i) })
  return Object.values(l)
}
/** Lays one piece flat: first without bending angles (least squares), then as stiff as possible. */
function layFlat(faces: number[][], P: readonly V[], rounds = 60): [number, number][] {
  const n = P.length, tris = faces.flatMap((f) => f.length === 4 ? [[f[0], f[1], f[2]], [f[0], f[2], f[3]], [f[0], f[1], f[3]], [f[1], f[2], f[3]]] : [[f[0], f[1], f[2]]]), w = faces.flatMap((f) => f.length === 4 ? [0.5, 0.5, 0.5, 0.5] : [1])
  const local = tris.map(([a, b, c]) => { const u = sub(P[b], P[a]), v = sub(P[c], P[a]), l = len(u), x = dot(u, v) / l; return [0, 0, l, 0, x, Math.sqrt(Math.max(1e-12, dot(v, v) - x * x))] })
  const cot = tris.map((_, i) => { const q = local[i], g = (a: number, b: number, c: number) => { const ux = q[a * 2] - q[c * 2], uy = q[a * 2 + 1] - q[c * 2 + 1], vx = q[b * 2] - q[c * 2], vy = q[b * 2 + 1] - q[c * 2 + 1]; return Math.max(0.05, Math.min(8, (ux * vx + uy * vy) / Math.max(1e-9, Math.abs(ux * vy - uy * vx)))) * w[i] }; return [g(0, 1, 2), g(1, 2, 0), g(2, 0, 1)] }) // weight of the edges 01, 12, 20
  const A: Map<number, number>[] = Array.from({ length: n }, () => new Map()), put = (i: number, j: number, v: number) => A[i].set(j, (A[i].get(j) ?? 0) + v); tris.forEach((t, i) => [[0, 1], [1, 2], [2, 0]].forEach(([a, b], e) => { const k = cot[i][e]; put(t[a], t[a], k); put(t[b], t[b], k); put(t[a], t[b], -k); put(t[b], t[a], -k) }))
  A.forEach((r, i) => put(i, i, 1e-7)); const rows = A.map((r) => [...r])
  const solve = (b: Float64Array, x: Float64Array) => { const m = (v: Float64Array) => { const o = new Float64Array(n); for (let i = 0; i < n; i++) { let s = 0; for (const [j, k] of rows[i]) s += k * v[j]; o[i] = s } return o }, r = m(x).map((v, i) => b[i] - v); let z = r.map((v, i) => v / A[i].get(i)!), p = z.slice(), rz = r.reduce((s, v, i) => s + v * z[i], 0); for (let k = 0; k < 400 && rz > 1e-18; k++) { const q = m(p), a = rz / p.reduce((s, v, i) => s + v * q[i], 0); for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * q[i] } z = r.map((v, i) => v / A[i].get(i)!); const y = r.reduce((s, v, i) => s + v * z[i], 0), be = y / rz; rz = y; p = p.map((v, i) => z[i] + be * v) } return x }
  // Start: spread out from the middle triangle over the edges, each neighbour unfolded into the plane, places averaged.
  const x = new Float64Array(n), y = new Float64Array(n), cx = P.reduce((s, p) => add(s, p, 1 / n), [0, 0, 0] as V); let nrm: V = [0, 0, 0]; for (const [a, b, c] of tris) nrm = add(nrm, cross(sub(P[b], P[a]), sub(P[c], P[a]))); nrm = unit(nrm); const ax = unit(cross(Math.abs(nrm[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], nrm)), ay = cross(nrm, ax)
  const edgeOf = new Map<string, number>(), dirE = new Set<string>(); tris.forEach((t) => {}); faces.forEach((f) => f.forEach((a, k) => dirE.add(`${a},${f[(k + 1) % f.length]}`)))
  const rim = new Map<number, number>(); for (const k of dirE) { const [a, b] = k.split(',').map(Number); if (!dirE.has(`${b},${a}`)) rim.set(a, b) }
  // The longest border goes on a circle by its lengths (always without folds), the inside follows.
  let best: number[] = [], bestL = 0; const seen = new Set<number>(); for (const s of rim.keys()) { if (seen.has(s)) continue; const l = [s]; seen.add(s); let v = rim.get(s)!; while (v !== s && v !== undefined && !seen.has(v)) { l.push(v); seen.add(v); v = rim.get(v)! } const L = l.reduce((q, a, i) => q + dist(P[a], P[l[(i + 1) % l.length]]), 0); if (L > bestL) { bestL = L; best = l } }
  const R = bestL / 2 / Math.PI, fixed = new Map<number, [number, number]>(); let run = 0; best.forEach((v, i) => { const a = run / bestL * 2 * Math.PI; fixed.set(v, [Math.cos(a) * R, Math.sin(a) * R]); run += dist(P[v], P[best[(i + 1) % best.length]]) })
  for (const [v, [a, b]] of fixed) { x[v] = a; y[v] = b } for (let k = 0; k < 4000; k++) for (let i = 0; i < n; i++) if (!fixed.has(i)) { let s = 0, u = 0, v = 0; for (const [j] of rows[i]) if (j !== i) { s++; u += x[j]; v += y[j] } if (s) { x[i] = u / s; y[i] = v / s } }
  for (let r = 0; r < rounds * 5; r++) {
    const bx = new Float64Array(n), by = new Float64Array(n)
    tris.forEach((t, i) => { const q = local[i], E = [[0, 1], [1, 2], [2, 0]]; let a = 0, b = 0; E.forEach(([s, e], k) => { const px = q[e * 2] - q[s * 2], py = q[e * 2 + 1] - q[s * 2 + 1], ux = x[t[e]] - x[t[s]], uy = y[t[e]] - y[t[s]], c = cot[i][k]; a += c * (px * ux + py * uy); b += c * (px * uy - py * ux) }); const l = Math.hypot(a, b) || 1; a /= l; b /= l
      E.forEach(([s, e], k) => { const px = q[e * 2] - q[s * 2], py = q[e * 2 + 1] - q[s * 2 + 1], c = cot[i][k], X = c * (a * px - b * py), Y = c * (b * px + a * py); bx[t[e]] += X; bx[t[s]] -= X; by[t[e]] += Y; by[t[s]] -= Y }) })
    solve(bx, x); solve(by, y)
  }
  return Array.from(x, (v, i) => [v, y[i]])
}
/** Texture places of every corner of every face of the half cage. */
export function unwrap(h: Half, P: readonly V[], head: number) {
  const out: [number, number][][] = h.faces.map((f) => f.map(() => [0, 0])), of: number[] = [], list = charts(h, head), done = list.map((c, k) => {
    // Points on a cut exist twice. The cut of a tube: the first face on each side of it keeps its own copy.
    const id = new Map<string, number>(), P2: V[] = [], F2 = c.faces.map((i) => { of[i] = k; const f = h.faces[i], side = cutSide(h, f); return f.map((v) => { const key = `${v}/${side(v)}`; let q = id.get(key); if (q === undefined) { q = P2.length; id.set(key, q); P2.push(P[v]) } return q }) })
    const pieces = split(F2, P2.length), flat = pieces.map((p) => { const ids = [...new Set(p.flatMap((i) => F2[i]))], m = new Map(ids.map((v, i) => [v, i])); const q = layFlat(p.map((i) => F2[i].map((v) => m.get(v)!)), ids.map((v) => P2[v]), c.name === 'body' ? 40 : 60); return { p, ids, m, q } })
    return flat.map((f) => { let q = f.q; { // longest way lies along u, nose or hoof to the right
      let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0; for (const [a, b] of q) { sx += a; sy += b } sx /= q.length; sy /= q.length; for (const [a, b] of q) { sxx += (a - sx) ** 2; sxy += (a - sx) * (b - sy); syy += (b - sy) ** 2 } let t = 0.5 * Math.atan2(2 * sxy, sxx - syy); const co = Math.cos(-t), si = Math.sin(-t); q = q.map(([a, b]) => [a * co - b * si, a * si + b * co]); const z = f.ids.map((v) => P2[v][2] - P2[v][1] * (/fore|hind|claw/.test(c.name) ? 3 : 0)), mz = z.reduce((s, v) => s + v, 0) / z.length, mu = q.reduce((s, v) => s + v[0], 0) / q.length; if (q.reduce((s, v, i) => s + (v[0] - mu) * (z[i] - mz), 0) < 0) q = q.map(([a, b]) => [-a, -b]) }
      const lo = [Math.min(...q.map((v) => v[0])), Math.min(...q.map((v) => v[1]))]; q = q.map(([a, b]) => [(a - lo[0]) * c.grow, (b - lo[1]) * c.grow]); return { name: c.name, faces: f.p.map((i) => c.faces[i]), corners: f.p.map((i) => F2[i].map((v) => q[f.m.get(v)!])), w: Math.max(...q.map((v) => v[0])), h: Math.max(...q.map((v) => v[1])) } })
  }).flat()
  // Into the square: tallest first on shelves, the size grows until it is full.
  const place = (k: number) => { const gap = 6 / 1024, items = [...done].sort((a, b) => b.h - a.h), sky: [number, number, number][] = [[0, 1, gap]]; const at = new Map<unknown, [number, number]>()
    for (const it of items) { const w = it.w * k + gap, hh = it.h * k + gap; let b: [number, number] | null = null; for (const [x0] of [...sky, ...sky.map((s) => [s[1] - w] as [number])]) { const x = Math.max(gap, x0); if (x + w > 1) continue; const y = Math.max(...sky.filter((s) => s[1] > x + 1e-9 && s[0] < x + w - 1e-9).map((s) => s[2])); if (!b || y < b[1]) b = [x, y] } if (!b || b[1] + hh > 1) return null
      at.set(it, b); const [x, y] = b, nx: [number, number, number][] = []; for (const s of sky) { if (s[0] < x) nx.push([s[0], Math.min(s[1], x), s[2]]); if (s[1] > x + w) nx.push([Math.max(s[0], x + w), s[1], s[2]]) } nx.push([x, x + w, y + hh]); sky.length = 0; sky.push(...nx.filter((s) => s[1] - s[0] > 1e-9).sort((p, q) => p[0] - q[0])) }
    return at }
  let k = 0.05; while (place(k * 1.01)) k *= 1.01; const at = place(k)!
  for (const it of done) { const [x, y] = at.get(it)!; it.faces.forEach((f, i) => { out[f] = it.corners[i].map(([a, b]) => [x + a * k, y + b * k]) }) }
  const chart: number[] = []; done.forEach((d, i) => d.faces.forEach((f) => { chart[f] = i })); return { uv: out, chart, names: done.map((d) => d.name), perMetre: k, boxes: done.map((d) => [...at.get(d)!, d.w * k, d.h * k]) }
}
/** Which copy of a point on a cut a face uses: tubes are cut along the inner back line. */
const cutSide = (h: Half, f: readonly number[]) => {
  const T = h.tags, l = f.map((v) => T[v]), leg = l.find((t) => t.part === 'fore' || t.part === 'hind'), claw = l.find((t) => t.part === 'claw' && t.claw !== undefined)
  return (v: number) => {
    const t = T[v]
    if (claw) return (t.part === 'claw' && (t.claw === undefined ? t.c === (claw.claw ? 100 : 101) : t.c === 7)) && l.some((x) => x.part === 'claw' && x.claw !== undefined && x.c === 0) ? 1 : 0
    if (!leg || !(t.part === leg.part && t.c === 8 || t.part === 'body' && t.c === 7)) return 0
    return l.some((x) => x.part === leg.part && x.c === 9) ? 1 : 0
  }
}
const split = (F: readonly number[][], n: number): number[][] => { const up = Array.from({ length: n }, (_, i) => i), find = (i: number): number => up[i] === i ? i : up[i] = find(up[i]); for (const f of F) for (const v of f) up[find(v)] = find(f[0]); const g = new Map<number, number[]>(); F.forEach((f, i) => { const r = find(f[0]); g.set(r, [...(g.get(r) ?? []), i]) }); return [...g.values()] }

// ---------------------------------------------------------------- everything together
export type Made = Skin & { bones: readonly BoneAt[]; info: Record<string, number>; rows: Row[]; cage: { points: V[]; faces: number[][]; half: Half }; w: Row[]; same: number[]; right: boolean[]; perMetre: number; atlas: { names: string[]; boxes: number[][] } }
export type Extra = (p: V, n: V, tag: { part: string }) => V // last touch on a point of the finished skin (left side)
export function make(h: Half, bones: readonly BoneAt[], o: { mouth: number; head: number; to?: readonly number[]; touch?: (p: V[], n: V[], part: string[]) => V[]; light?: boolean; quick?: boolean; sew?: boolean; poses?: readonly (readonly { q: Turn; at: V }[])[] }): Made {
  // 1. His left half with texture places, then smooth. The half has an open edge at the middle, so the whole cage is smoothed and the left side kept.
  const n = h.points.length, mid = h.points.map((p) => Math.abs(p[0]) < 1e-6), map: number[] = [], P: V[] = [...h.points], half = P.map((_, i) => i); for (let i = 0; i < n; i++) if (mid[i]) map.push(i); else { map.push(P.length); P.push([-P[i][0], P[i][1], P[i][2]]); half.push(i) }
  const F = [...h.faces, ...h.faces.map((f) => f.map((i) => map[i]).reverse())], creases = [...h.creases, ...h.creases.map(([a, b, s]) => [map[a], map[b], s] as [number, number, number]).filter(([a, b]) => !(mid[a] && mid[b]))]
  const S = smooth(F, P.length, creases), aim = P.slice(), snug = half.map((i) => ['body', 'fore', 'hind', 'tail'].includes(h.tags[i].part) || h.tags[i].part === 'ear' && h.tags[i].r < 5); for (let r = 0; r < 6; r++) { const now = aim.map((_, i) => apply(S.rows[i], P)); aim.forEach((q, i) => { if (snug[i]) P[i] = add(P[i], sub(q, now[i]), 0.8) }) } // the drawn points lie on the finished skin, not outside of it
  const w0 = weights(h, bones, o), w1 = o.poses ? settle(h, w0, bones, o.poses, { head: o.head }) : w0, wh = o.poses ? calm(h, w1, 1) : w1,
    wAll = half.map((i, k) => k < n ? wh[i] : new Map([...wh[i]].map(([b, v]) => [other(bones, b), v])))
  let pos = S.rows.map((r) => apply(r, P)); const count = pos.length, hf = h.faces.length, quads = S.faces, partOf = S.from.map(([f]) => h.part[f % hf])
  const rowW = S.rows.map((r) => { const w: Row = new Map(); for (const [i, k] of r) plus(w, wAll[i], k); return w })
  const tri = (q: readonly number[]) => dist(pos[q[0]], pos[q[2]]) <= dist(pos[q[1]], pos[q[3]]) ? [q[0], q[1], q[2], q[0], q[2], q[3]] : [q[0], q[1], q[3], q[1], q[2], q[3]]
  // Partner of every new point on the other side.
  const key = (p: V) => p.map((v) => Math.round(v * 2e4)).join(), all = new Map(pos.map((p, i) => [key(p), i]))
  if (o.touch) { const t0 = quads.flatMap(tri), n0 = normals(pos.flat(), t0), part = Array(count).fill(''); quads.forEach((q, i) => q.forEach((v) => { part[v] = partOf[i] })); const was = pos.map((p) => p), np = o.touch(pos, pos.map((_, i): V => [n0[i * 3], n0[i * 3 + 1], n0[i * 3 + 2]]), part); pos = np.map((p, i) => { const q = was[i]; if (Math.abs(q[0]) < 1e-6) return [0, p[1], p[2]]; if (q[0] > 0) return p; const j = all.get(key([-q[0], q[1], q[2]])); return j === undefined ? p : [-np[j][0], np[j][1], np[j][2]] }) }
  // 2. Corners get their texture places; a point on a seam is written once per piece.
  const cagePos = P.map((_, i) => pos[i]), U = o.quick ? { uv: h.faces.map((f) => f.map(() => [0, 0] as [number, number])), chart: h.faces.map(() => 0), names: [], boxes: [], perMetre: 1 } : unwrap(h, cagePos.slice(0, n), o.head), uvAt = (i: number, k: number): [number, number] => { const [f, c] = S.from[i], g = f % hf, len = h.faces[g].length, right = f >= hf, own = U.uv[g], at = (j: number) => own[right ? len - 1 - ((j + len) % len) : (j + len) % len], m = (a: number[], b: number[]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; return k === 0 ? at(c) : k === 1 ? m(at(c), at(c + 1)) : k === 3 ? m(at(c), at(c - 1)) : [own.reduce((s, v) => s + v[0], 0) / len, own.reduce((s, v) => s + v[1], 0) / len] }
  const seen = new Map<string, number>(), from: number[] = [], uv: number[] = [], chart: number[] = [], Q = quads.map((q, i) => q.map((v, k) => { const [a, b] = uvAt(i, k), s = `${v}/${Math.round(a * 8192)}/${Math.round(b * 8192)}`; let id = seen.get(s); if (id === undefined) { id = from.length; seen.set(s, id); from.push(v); uv.push(a, b); chart.push(U.chart[S.from[i][0] % hf]) } return id }))
  const N = from.length, p = new Float32Array(N * 3); from.forEach((v, i) => p.set(pos[v], i * 3)); const firstOf = new Map<number, number>(); from.forEach((v, i) => { if (!firstOf.has(v)) firstOf.set(v, i) }); const same = from.map((v) => firstOf.get(v)!)
  const L0 = Uint32Array.from(quads.flatMap((q, i) => { const t = tri(q); return t.map((v) => Q[i][q.indexOf(v)]) })), nor = normals(p, L0, same)
  const look = new Uint8Array(N), kind = (part: string) => part === 'claw' || part === 'dew' || part === 'sole' ? LOOK.claw : part === 'mouth' || part === 'nostril' || part === 'socket' ? LOOK.wet : part === 'horn' ? LOOK.horn : 0
  Q.forEach((q, i) => q.forEach((v) => { const k = kind(partOf[i]); if (k) look[v] = Math.max(look[v], k) })); const tagOf = (v: number) => { let b = 0, bk = -1; for (const [i, k] of S.rows[v]) if (k > bk) { bk = k; b = i } return h.tags[half[b]] }
  from.forEach((v, i) => { const t = tagOf(v); if (!look[i] && t.part === 'body' && t.r >= 32 && t.c < 6) look[i] = LOOK.nose; if (!look[i] && t.part === 'nose') look[i] = LOOK.nose; if (!look[i] && t.part === 'eye' && t.r >= 2) look[i] = LOOK.wet; if (!look[i] && t.part === 'ear' && t.c > 2 && t.c < 6 && t.r > 0) look[i] = LOOK.ear })
  // 3. Bones, muscles that swell.
  const bone = new Uint8Array(N * 4), weight = new Uint8Array(N * 4), swell = new Uint8Array(N * 2), at = (s: string) => bones.find((b) => b.name === s)!.at
  const bumps: [number, V, V, number][] = [[0, mix(at('thighHL'), at('shinHL'), 0.35), [0.02, 0, -0.10], 0.13], [1, mix(at('shinHL'), at('cannonHL'), 0.32), [0, 0.02, -0.03], 0.085], [2, mix(at('bladeFL'), at('armFL'), 0.45), [0.03, 0, -0.02], 0.10], [3, mix(at('armFL'), at('forearmFL'), 0.55), [0.02, 0.03, -0.05], 0.09], [4, mix(at('forearmFL'), at('cannonFL'), 0.22), [0, 0, 0.01], 0.075]]
  for (let i = 0; i < N; i++) { const [b, w] = four(rowW[from[i]]); bone.set(b, i * 4); weight.set(w, i * 4); const q = pos[from[i]], x = Math.abs(q[0]); let m = 0, k = 0; for (const [id, c, d, r] of bumps) { const c2 = add(c, d), e = Math.hypot((q[1] - c2[1]), q[2] - c2[2], (x - c2[0]) * 0.6) / r, v = Math.max(0, 1 - e * e) ** 2 * soft(0.02, 0.07, x); if (v > k) { k = v; m = id + 1 } } if (k > 0.02) swell.set([m + (q[0] < 0 ? 5 : 0), Math.round(k * 255)], i * 2) }
  // 4. Lighter versions: triangles among the same points. After melting, every triangle takes its corners from one texture piece.
  const wed = new Map<number, number[]>(); same.forEach((s, i) => wed.set(s, [...(wed.get(s) ?? []), i])); let torn = 0
  // sew: a corner that is not in the texture piece of its triangle is doubled and takes the nearest place of that piece, so nothing is smeared across a border.
  const more: { of: number; uv: number }[] = [], sewn = new Map<string, number>(), sew = (c: number, k: number) => { const key = c + ',' + k; let id = sewn.get(key); if (id === undefined) { let best = 9, w = c; for (let i = 0; i < N; i++) if (chart[i] === k) { const d = Math.hypot(...sub(pos[from[i]], pos[from[c]])); if (d < best) { best = d; w = i } } sewn.set(key, (id = N + more.length)); more.push({ of: c, uv: w }) } return id }
  const lighter = (list: Uint32Array | number[], goal: number, worst: number) => { const t = Array.from(list, (v) => v < N ? v : more[v - N].of), use = [...new Set(Array.from(t, (v) => same[v]))], m = new Map(use.map((v, i) => [v, i])), src: Mesh = { p: use.flatMap((v) => pos[from[v]] as number[]), n: use.flatMap((v) => [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]]), t: Array.from(t, (v) => m.get(same[v])!) }, back = new Map(use.map((v, i) => [[0, 1, 2].map((k) => Math.round(src.p[i * 3 + k] * 1e5)).join(), v])), r = reduce(src, goal, worst), out: number[] = []
    for (let i = 0; i < r.t.length; i += 3) { const c = [0, 1, 2].map((e) => back.get([0, 1, 2].map((k) => Math.round(r.p[r.t[i + e] * 3 + k] * 1e5)).join())!); if (c.some((v) => v === undefined)) throw new Error('lighter: point lost'); const ch = c.flatMap((v) => wed.get(v)!.map((w) => chart[w])), names = [...new Set(ch)].map((k) => [k, c.filter((v) => wed.get(v)!.some((w) => chart[w] === k)).length] as const).sort((a, b) => b[1] - a[1]), k = names[0][0]; if (names[0][1] < 3) torn++
      const pick = c.map((v) => wed.get(v)!.filter((w) => chart[w] === k)); let best: number[] = [], bd = 1e9; const opt = pick.map((l, e) => l.length ? l : [c[e]]); for (const a of opt[0]) for (const b of opt[1]) for (const d of opt[2]) { const g = (s: number, e: number) => Math.hypot(uv[s * 2] - uv[e * 2], uv[s * 2 + 1] - uv[e * 2 + 1]), q = g(a, b) + g(b, d) + g(d, a); if (q < bd) { bd = q; best = [a, b, d] } } out.push(...(o.sew && best.some((v) => chart[v] !== k) ? best.map((v) => chart[v] === k ? v : sew(v, k)) : best)) }
    return Uint32Array.from(out) }
  // The cage itself, its quads cut over the shorter way: corners are the first points of the smooth skin.
  const shellQ = F.map((f, i) => f.map((v, c) => { const j = S.from.findIndex(([a, b]) => a === i && b === c); return Q[j][0] })), shellAll = shellQ.flatMap((f) => f.length === 3 ? f : tri(f.map((v) => from[v])).map((v) => f[f.map((w) => from[w]).indexOf(v)])), hairy = (i: number) => !['claw', 'sole', 'dew', 'mouth', 'socket', 'nostril', 'horn'].includes(h.part[i % hf]), shell = Uint32Array.from(shellQ.flatMap((f, i) => !hairy(i) ? [] : f.length === 3 ? f : tri(f.map((v) => from[v])).map((v) => f[f.map((w) => from[w]).indexOf(v)])))
  const to = o.to ?? [6000, 1500, 350], closed = shellAll, L1 = o.quick ? L0 : lighter(L0, to[0], 0.02), L2 = o.quick ? L0 : lighter(closed, to[1], 0.05), L3 = o.quick ? L0 : lighter(L2, to[2], 0.2)
  const shade = new Uint8Array(N).fill(255); if (o.light !== false) sky([{ p: p as never, n: nor as never, t: L0 as never }], 64, 0.6)[0].forEach((v, i) => { shade[i] = Math.round(Math.min(1, v * 1.02) * 255) })
  const skin = { p, n: nor, uv: Float32Array.from(uv), bone, weight, look, shade, swell, levels: [L0, L1, L2, L3], shell }, copy = <T extends Float32Array | Uint8Array>(a: T, n: number, by: 'of' | 'uv' = 'of'): T => { if (!more.length) return a; const b = new (a.constructor as never as new (n: number) => T)(a.length + more.length * n); b.set(a as never); more.forEach((m, i) => { for (let e = 0; e < n; e++) b[a.length + i * n + e] = a[m[by] * n + e]! }); return b }
  const full = { ...skin, p: copy(skin.p as Float32Array, 3), n: copy(skin.n as Float32Array, 3), uv: copy(skin.uv, 2, 'uv'), bone: copy(bone, 4), weight: copy(weight, 4), look: copy(look, 1), shade: copy(shade, 1), swell: copy(swell, 2) }
  return { ...full, strips: hair(skin, h, S, from, pos), bones, rows: S.rows, cage: { points: P, faces: F, half: h }, w: rowW, same, right: from.map((v) => pos[v][0] < 0), perMetre: U.perMetre, atlas: { names: U.names, boxes: U.boxes }, info: { points: N, torn, ...Object.fromEntries([L0, L1, L2, L3].map((t, i) => [`level${i}`, t.length / 3])), shell: shell.length / 3 } }
}
/** Hair cards: two quads each, rooted in the skin at throat, breast, tail, ear edge and belly. uv: across, root to tip. root: texture place of the skin there. */
function hair(s: Omit<Skin, 'strips'>, h: Half, S: Smooth, from: readonly number[], pos: readonly V[]): Strips {
  const p: number[] = [], n: number[] = [], uv: number[] = [], root: number[] = [], bone: number[] = [], weight: number[] = [], index: number[] = [], half = h.points.length, tag = (v: number) => { let b = -1, k = -1; for (const [i, w] of S.rows[v]) if (w > k) { k = w; b = i } return b < half ? h.tags[b] : null }
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const card = (i: number, side: number, long: number, wide: number, down: V) => { const q: V = [s.p[i * 3] * side, s.p[i * 3 + 1], s.p[i * 3 + 2]], m: V = [s.n[i * 3] * side, s.n[i * 3 + 1], s.n[i * 3 + 2]], a = rnd() * 0.8 - 0.4, d = unit(sub(down, mul(m, dot(down, m)))), across = unit(cross(d, m)), c = unit(add(mul(across, Math.cos(a)), m, Math.sin(a))), o = p.length / 3, j0 = [rnd() - 0.5, rnd() - 0.5]
    const at = add(add(q, across, j0[0] * 0.03), d, j0[1] * 0.03); for (let k = 0; k < 3; k++) { const t = k / 2, x = add(add(add(at, d, long * (t - 0.1)), m, long * (0.30 * t - 0.16 * t * t) - 0.003), [0, -1, 0], long * 0.22 * t * t); for (const e of [-1, 1]) { const v = add(x, c, e * wide / 2 * (1 - 0.35 * t)), r = unit(add(m, d, 0.35 * t)); p.push(...v); n.push(...r); uv.push((e + 1) / 2, t); root.push(s.uv[i * 2], s.uv[i * 2 + 1]); for (let b = 0; b < 4; b++) { const id = s.bone[i * 4 + b]; bone.push(side < 0 ? FLIP(id) : id); weight.push(s.weight[i * 4 + b]) } } if (k) index.push(o + k * 2 - 2, o + k * 2 - 1, o + k * 2 + 1, o + k * 2 - 2, o + k * 2 + 1, o + k * 2) } }
  const FLIP = (id: number) => flip[id]; const flip: number[] = Array.from({ length: 44 }, (_, i) => i); for (const [a, b] of [[11, 12], [13, 14], [15, 16]]) { flip[a] = b; flip[b] = a } for (let i = 0; i < 5; i++) { flip[22 + i] = 27 + i; flip[27 + i] = 22 + i } for (let i = 0; i < 6; i++) { flip[32 + i] = 38 + i; flip[38 + i] = 32 + i }
  const seamed: [number, number, number, V][] = [], spots: [number, number, number, V][] = [] // point, length, width, way
  for (let i = 0; i < s.p.length / 3; i++) { const v = from[i], q = pos[v]; if (q[0] < -1e-6 || s.look[i]) continue; const t = tag(v); if (!t) continue
    if (t.part === 'body' && t.r >= 19 && t.r <= 20 && t.c < 8 && s.uv[i * 2 + 1] < 0.5) seamed.push([i, 0.034 + 0.012 * rnd(), 0.024, [0, -0.62, -0.78]]) // over the line where the picture of the head meets that of the neck
    if (t.part === 'body' && t.r >= 14 && t.r <= 19 && t.c >= 5) spots.push([i, 0.075 + 0.03 * rnd(), 0.034, [0, -1, -0.25]]); else if (t.part === 'body' && t.r > 14 && t.r < 20 && t.c < 2) spots.push([i, 0.05, 0.03, [0, -0.7, -0.7]]); else if (t.part === 'tail') spots.push([i, 0.055, 0.022, [0, -1, -0.1]], [i, 0.05, 0.02, [0, -1, -0.1]]); else if (t.part === 'body' && t.r > 4 && t.r < 11 && t.c === 8) spots.push([i, 0.04, 0.03, [0, -0.3, -1]]); else if (t.part === 'ear' && t.r > 1 && (t.c === 2 || t.c === 6)) spots.push([i, 0.018, 0.012, [0.5, 0.8, 0]]) }
  const max = 300, step = Math.max(1, spots.length * 2 / max), list = spots.flatMap((x) => [[x, 1], [x, -1]] as const); for (let k = 0; k < list.length; k += step) { const [x, side] = list[Math.floor(k)]; card(x[0], side, x[1], x[2], [x[3][0] * side, x[3][1], x[3][2]]) } console.log('cards over the seam', seamed.length); for (const x of seamed) for (const side of [1, -1]) card(x[0], side, x[1], x[2], x[3])
  return { p: Float32Array.from(p), n: Float32Array.from(n), uv: Float32Array.from(uv), root: Float32Array.from(root), bone: Uint8Array.from(bone), weight: Uint8Array.from(weight), index: Uint32Array.from(index) }
}

// ---------------------------------------------------------------- the file
type Field = { name: string; type: 'u8' | 'u16' | 'i16'; items: number; count: number; at: number; low?: number[]; size?: number[] }
const oct = (x: number, y: number, z: number) => { const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / l, v = y / l; if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)]; return [u, v] }
/** Places in 16 bits (0.03 mm), normals in 32, weights in bytes. */
export function pack(s: Skin, bones: readonly BoneAt[], extra: unknown = {}): Uint8Array {
  const fields: Field[] = [], data: ArrayBufferView[] = []; let at = 0
  const put = (name: string, type: Field['type'], items: number, a: Uint8Array | Uint16Array | Int16Array, more = {}) => { fields.push({ name, type, items, count: a.length / items, at, ...more }); data.push(a); at += (a.byteLength + 3) & ~3 }
  const range = (name: string, a: Float32Array, items: number) => { const low = Array(items).fill(Infinity), high = Array(items).fill(-Infinity); a.forEach((v, i) => { low[i % items] = Math.min(low[i % items], v); high[i % items] = Math.max(high[i % items], v) }); const size = high.map((v, i) => Math.max(1e-9, v - low[i])); put(name, 'u16', items, Uint16Array.from(a, (v, i) => Math.round((v - low[i % items]) / size[i % items] * 65535)), { low, size }) }
  const normal = (name: string, a: Float32Array) => { const o = new Int16Array(a.length / 3 * 2); for (let i = 0; i < a.length / 3; i++) { const [u, v] = oct(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]); o[i * 2] = Math.round(u * 32767); o[i * 2 + 1] = Math.round(v * 32767) } put(name, 'i16', 2, o) }
  range('p', s.p, 3); normal('n', s.n); range('uv', s.uv, 2); put('bone', 'u8', 4, s.bone); put('weight', 'u8', 4, s.weight); put('look', 'u8', 1, s.look); put('shade', 'u8', 1, s.shade); put('swell', 'u8', 2, s.swell); s.levels.forEach((l, i) => put(`level${i}`, 'u16', 3, Uint16Array.from(l))); put('shell', 'u16', 3, Uint16Array.from(s.shell))
  range('strips.p', s.strips.p, 3); normal('strips.n', s.strips.n); range('strips.uv', s.strips.uv, 2); range('strips.root', s.strips.root, 2); put('strips.bone', 'u8', 4, s.strips.bone); put('strips.weight', 'u8', 4, s.strips.weight); put('strips.index', 'u16', 3, Uint16Array.from(s.strips.index))
  const text = new TextEncoder().encode(JSON.stringify({ bones, extra, fields })), start = (8 + text.length + 3) & ~3, out = new Uint8Array(start + at).fill(32, 8, start); out.set([66, 69, 65, 83]); new DataView(out.buffer).setUint32(4, start - 8, true); out.set(text, 8); data.forEach((a, i) => out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), start + fields[i].at)); return out
}
/** Reads the file. No imports, so it can be copied into the engine as it is. */
export function unpack(file: ArrayBuffer | Uint8Array): Skin & { bones: BoneAt[]; extra: any } {
  const b = file instanceof Uint8Array ? file.slice().buffer : file, dv = new DataView(b); if (dv.getUint32(0, true) !== 0x53414542) throw new Error('not a BEAS file')
  const start = 8 + dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, start - 8))) as { bones: BoneAt[]; extra: any; fields: Field[] }, o: Record<string, any> = {}
  for (const f of head.fields) {
    const n = f.items * f.count, raw = f.type === 'u8' ? new Uint8Array(b, start + f.at, n) : f.type === 'u16' ? new Uint16Array(b, start + f.at, n) : new Int16Array(b, start + f.at, n)
    if (f.low) o[f.name] = Float32Array.from(raw, (v, i) => f.low![i % f.items] + v / 65535 * f.size![i % f.items])
    else if (f.type === 'i16') { const a = new Float32Array(f.count * 3); for (let i = 0; i < f.count; i++) { let x = raw[i * 2] / 32767, y = raw[i * 2 + 1] / 32767; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]; const l = Math.hypot(x, y, z) || 1; a[i * 3] = x / l; a[i * 3 + 1] = y / l; a[i * 3 + 2] = z / l } o[f.name] = a }
    else o[f.name] = /level|shell|index/.test(f.name) ? Uint32Array.from(raw) : raw.slice()
  }
  const strips = Object.fromEntries(Object.keys(o).filter((k) => k.startsWith('strips.')).map((k) => [k.slice(7), o[k]])) as unknown as Strips
  return { p: o.p, n: o.n, uv: o.uv, bone: o.bone, weight: o.weight, look: o.look, shade: o.shade, swell: o.swell, levels: [o.level0, o.level1, o.level2, o.level3], shell: o.shell, strips, bones: head.bones, extra: head.extra }
}

// ---------------------------------------------------------------- posing, for tests
export type Turn = readonly [number, number, number, number]
export const around = (axis: V, a: number): Turn => { const s = Math.sin(a / 2), u = unit(axis); return [u[0] * s, u[1] * s, u[2] * s, Math.cos(a / 2)] }
const times = (a: Turn, b: Turn): Turn => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
export const rotate = (q: Turn, v: V): V => { const u: V = [q[0], q[1], q[2]], c = cross(u, v); return add(add(v, c, 2 * q[3]), cross(u, c), 2) }
/** Turns of single joints (against the parent) to the pose of all bones. Joints rest without a turn; a turn about x with more than 0 tips forward and down. */
export function chain(bones: readonly BoneAt[], turns: Record<string, Turn>, lift: V = [0, 0, 0]): { q: Turn; at: V }[] {
  const out: { q: Turn; at: V }[] = []; bones.forEach((b, i) => { const t = turns[b.name] ?? [0, 0, 0, 1]; if (b.parent < 0) { out[i] = { q: t, at: add(b.at, lift) }; return } const p = out[b.parent], pb = bones[b.parent]; out[i] = { q: times(p.q, t), at: add(p.at, rotate(p.q, sub(b.at, pb.at))) } }); return out
}
export function posed(s: Pick<Skin, 'p' | 'bone' | 'weight'>, bones: readonly BoneAt[], pose: readonly { q: Turn; at: V }[]): Float32Array {
  const out = new Float32Array(s.p.length); for (let i = 0; i < s.p.length / 3; i++) { let v: V = [0, 0, 0]; const p: V = [s.p[i * 3], s.p[i * 3 + 1], s.p[i * 3 + 2]]; for (let k = 0; k < 4; k++) { const w = s.weight[i * 4 + k] / 255; if (!w) continue; const b = s.bone[i * 4 + k]; v = add(v, add(rotate(pose[b].q, sub(p, bones[b].at)), pose[b].at), w) } out.set(v, i * 3) } return out
}
/** The same with dual quaternions: twists and strong bends keep their volume. Same weights, same bones. */
export function posedDual(s: Pick<Skin, 'p' | 'bone' | 'weight'>, bones: readonly BoneAt[], pose: readonly { q: Turn; at: V }[]): Float32Array {
  const D = pose.map(({ q, at }, i) => { const t = sub(at, rotate(q, bones[i].at)); return [...q, ...times([t[0] / 2, t[1] / 2, t[2] / 2, 0], q)] }), out = new Float32Array(s.p.length)
  for (let i = 0; i < s.p.length / 3; i++) { const d = [0, 0, 0, 0, 0, 0, 0, 0], a = D[s.bone[i * 4]]; for (let k = 0; k < 4; k++) { const w = s.weight[i * 4 + k] / 255; if (!w) continue; const b = D[s.bone[i * 4 + k]], g = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -w : w; for (let e = 0; e < 8; e++) d[e] += b[e] * g }
    const l = 1 / Math.hypot(d[0], d[1], d[2], d[3]), q = [d[0] * l, d[1] * l, d[2] * l, d[3] * l] as unknown as Turn, e = [d[4] * l, d[5] * l, d[6] * l, d[7] * l] as unknown as Turn, t = times(e, [-q[0], -q[1], -q[2], q[3]]); out.set(add(rotate(q, [s.p[i * 3], s.p[i * 3 + 1], s.p[i * 3 + 2]]), [t[0] * 2, t[1] * 2, t[2] * 2]), i * 3) } return out
}
export const volume = (p: ArrayLike<number>, t: ArrayLike<number>) => { let s = 0; for (let i = 0; i < t.length; i += 3) { const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3; s += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]) } return s / 6 }
