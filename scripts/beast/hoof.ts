// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * The cage of every hoofed animal: which points there are and how they are joined. Where they lie comes from a shape file (assets-source/beast/stag/shape.ts).
 * The trunk, neck and head are one net: rings from the tail to the nose, nine points each from the spine (0) down his left side to the belly line (8). Legs, ears, tail, eyes, nostrils and lips grow out of holes in it.
 * Only his left half (x >= 0) is written; `whole` adds the other. Every point knows its place in the net (`tag`), weights and texture places come from that.
 */
import { add, cross, dot, len, mix, mul, sub, unit, type Cage, type V } from './kit'
export type Tag = { part: 'body' | 'fore' | 'hind' | 'tail' | 'ear' | 'eye' | 'nose' | 'lips' | 'horn' | 'claw' | 'dew'; r: number; c: number; claw?: 0 | 1 }
export type Ring = { at: V; f: number; b: number; o: number; i: number; tilt?: number; k?: readonly number[] } // middle, reach to the front, back, outside, inside; tilt: radians, nose of the ring up; k: ten factors, outer rear first, round over the front
export type Claw = { front: V; rear: V } // bottom of the cleft
export type Shape = {
  rings: V[][]; tail: V[][]; fore: Ring[]; hind: Ring[]; foot: { fore: Foot; hind: Foot }
  eye: { at: V; out: V; ahead: V; ball: number }; holes: Holes; pull: Pull; nostril: V[][]; mouth: { corner: number; upper: V[]; lower: V[]; deep: V[] }; ear: V[][]; horn: V[][]
}
export type Foot = { rows: V[][][]; web: [V, V]; dew: { ring: number; out: V; size: number }[] }
export type Holes = { hind: [number, number, number, number]; fore: [number, number, number, number]; eye: [number, number, number, number]; ear: [number, number, number, number]; nose: [number, number, number, number]; horn: [number, number, number, number] } // rings from, to, columns from, to
export type Pull = { hind: Record<number, number>; fore: Record<number, number> } // ring of the trunk: how much it goes with the leg, 0..1
export type Half = { points: V[]; faces: number[][]; creases: [number, number, number][]; tags: Tag[]; part: string[]; uv: [number, number][][]; holes: Holes; pull: Pull }

export function ringPoints(r: Ring): V[] {
  const t = r.tilt ?? 0, c = Math.cos(t), s = Math.sin(t)
  return Array.from({ length: 10 }, (_, k) => { const a = (-54 + 36 * k) * Math.PI / 180, q = r.k?.[k] ?? 1, x = Math.cos(a), z = Math.sin(a), X = x * (x > 0 ? r.o : r.i) * q, Z = z * (z > 0 ? r.f : r.b) * q; return [r.at[0] + X, r.at[1] + Z * s, r.at[2] + Z * c] })
}
export function build(S: Shape): Half {
  const points: V[] = [], tags: Tag[] = [], faces: number[][] = [], part: string[] = [], creases: [number, number, number][] = [], uv: [number, number][][] = []
  const P = (v: V, tag: Tag) => { points.push(v); tags.push(tag); return points.length - 1 }, F = (name: string, f: number[]) => { const g = f.filter((v, i) => v !== f[(i + 1) % f.length]); if (g.length > 2) { faces.push(g); part.push(name) } }
  const N = S.rings.length, H = S.holes, M = 6, mc = S.mouth.corner
  const gone = (i: number, j: number) => i === 0 && j < 2 || [H.hind, H.fore, H.eye, H.ear, H.nose].some(([a, b, c, d]) => i > a && i < b && j > c && j < d) // points in the middle of a hole
  const G = S.rings.map((r, i) => r.map((v, j) => gone(i, j) ? -1 : P(v, { part: 'body', r: i, c: j })))
  // Lips: from the corner forward column 6 exists twice, with a pocket between.
  const U = S.mouth.upper.map((v, i) => i ? P(v, { part: 'lips', r: mc + i, c: 0 }) : G[mc][M]), L = S.mouth.lower.map((v, i) => i ? G[mc + i][M] : G[mc][M]), D = S.mouth.deep.map((v, i) => i ? P(v, { part: 'lips', r: mc + i, c: 1 }) : G[mc][M])
  S.mouth.lower.forEach((v, i) => { if (i) { points[L[i]] = v } })
  for (let i = 1; i < U.length; i++) { F('mouth', [U[i - 1], U[i], D[i], D[i - 1]]); F('mouth', [L[i], L[i - 1], D[i - 1], D[i]]); creases.push([U[i - 1], U[i], i > 1 ? 1.6 : 0.6], [L[i - 1], L[i], i > 1 ? 1.6 : 0.6]) }
  const inside = (h: number[], i: number, j: number) => i >= h[0] && i < h[1] && j >= h[2] && j < h[3], holes = [H.hind, H.fore, H.eye, H.ear, H.nose, ...(S.horn.length ? [H.horn] : []), [0, 1, 0, 2]]
  for (let i = 0; i < N - 1; i++) for (let j = 0; j < 8; j++) {
    if (holes.some((h) => inside(h, i, j))) continue
    const up = (r: number) => j + 1 === M && r > mc ? U[r - mc] : G[r][j + 1]
    F(i >= S.rings.length - 14 ? 'head' : 'body', [G[i][j], G[i + 1][j], up(i + 1), up(i)])
  }
  const loop = ([a, b, c, d]: number[]) => { const l: number[] = [], g = (i: number, j: number) => j === M && i > mc && d === M ? U[i - mc] : G[i][j]; for (let i = a; i < b; i++) l.push(g(i, c)); for (let j = c; j < d; j++) l.push(g(b, j)); for (let i = b; i > a; i--) l.push(g(i, d)); for (let j = d; j > c; j--) l.push(g(a, j)); return l }
  const join = (name: string, a: number[], b: number[]) => a.forEach((v, k) => { const n = (k + 1) % a.length; F(name, [v, a[n], b[n], b[k]]) })
  const cap = (name: string, l: number[]) => { const n = l.length; for (let k = 0; k < n / 2 - 1; k++) F(name, [l[k], l[k + 1], l[n - 2 - k], l[n - 1 - k]]) }
  const crease = (l: number[], s: number, closed = true) => l.forEach((v, k) => { if (closed || k < l.length - 1) creases.push([v, l[(k + 1) % l.length], s]) })
  // Legs: ten points round, then two claws.
  for (const which of ['hind', 'fore'] as const) {
    let l = loop(H[which]); const foot = S.foot[which], back: number[][] = []
    S[which].forEach((r, i) => { const m = ringPoints(r).map((v, k) => P(v, { part: which, r: i, c: k })); join(which, l, m); back.push(m); l = m })
    const W = foot.web.map((v, k) => P(v, { part: 'claw', r: 0, c: 100 + k })), n = S[which].length
    ;[[l[9], l[0], l[1], l[2], l[3], l[4], W[0], W[1]], [l[4], l[5], l[6], l[7], l[8], l[9], W[1], W[0]]].forEach((start, side) => {
      let q = start; foot.rows[side].forEach((row, r) => { const m = row.map((v, k) => P(v, { part: 'claw', r: r + 1, c: k, claw: side as 0 | 1 })); join('claw', q, m); q = m; if (r === foot.rows[side].length - 1) crease(m, 2.4) })
      crease(start, 0.9); cap('sole', q)
    })
    // Dew claws grow out of the two faces beside the middle of the back.
    foot.dew.forEach((d, side) => {
      const A = back[d.ring], B = back[d.ring + 1], k = side ? 8 : 9, k1 = (k + 1) % 10, want = [A[k], A[k1], B[k1], B[k]], i = faces.findIndex((f) => f.length === 4 && want.every((v) => f.includes(v))); if (i < 0) throw new Error('dew claw: face not there')
      const old = faces[i], mid = mul(old.reduce((s, v) => add(s, points[v]), [0, 0, 0] as V), 0.25); let q = old; faces.splice(i, 1); part.splice(i, 1)
      for (const [far, size, sink] of [[0.12, 0.86, 0], [0.62, 0.80, 0], [1, 0.52, 1]] as const) { const m = old.map((v, c) => P(add(add(mid, mul(sub(points[v], mid), d.size * size / Math.max(1e-6, len(sub(points[v], mid))))), d.out, far), { part: 'dew', r: d.ring, c: c, claw: side as 0 | 1 })); join('dew', q, m); q = m }
      F('dew', q)
    })
  }
  { // Tail: half rings from the top over the left side to the underside.
    let l = [G[1][0], G[1][1], G[1][2], G[0][2]]; S.tail.forEach((r, i) => { const m = r.map((v, k) => P(v, { part: 'tail', r: i, c: k })); for (let k = 0; k < 3; k++) F('tail', [l[k], l[k + 1], m[k + 1], m[k]]); l = m }); F('tail', l)
  }
  { // Eye: rim of the socket, fold, edge of the lid on the ball, pocket behind it. 0 = rear top, 4 = tear corner, 9 = rear corner.
    const e = S.eye, out = unit(e.out), a = unit(sub(e.ahead, mul(out, dot(e.ahead, out)))), u = cross(out, a), n = u[1] < 0 ? mul(u, -1) : u; let l = loop(H.eye)
    const on = (wide: number, high: number, low: number, r: number, corner = 0, heavy = 0) => Array.from({ length: 10 }, (_, k) => { const t = (144 - 36 * k) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), x = wide * Math.sign(c) * Math.abs(c) ** 0.9 + (k === 4 ? corner : 0), y = (s > 0 ? high : low) * s - (k === 4 ? corner * 0.75 : 0) - 0.05 * c, d = unit(add(add(mul(out, Math.cos(x) * Math.cos(y)), a, Math.sin(x) * Math.cos(y)), n, Math.sin(y))); return add(e.at, d, r + heavy * Math.max(0, s)) })
    const rim = on(1.40, 1.16, 1.12, e.ball + 0.0052, 0.40, 0.0020), fold = on(1.24, 0.80, 0.80, e.ball + 0.0042, 0.60, 0.0018), edge = on(1.14, 0.56, 0.56, e.ball + 0.0016, 0.90, 0.0006), deep = on(1.16, 0.66, 0.66, e.ball - 0.003, 0.72), floor = on(0.5, 0.35, 0.35, e.ball - 0.013)
    ;[rim, fold, edge, deep, floor].forEach((r, i) => { const m = r.map((v, k) => P(v, { part: 'eye', r: i, c: k })); join(i < 3 ? 'lid' : 'socket', l, m); if (i === 2) crease(m, 1.6); l = m }); cap('socket', l)
  }
  { let l = loop(H.nose); S.nostril.forEach((r, i) => { const m = r.map((v, k) => P(v, { part: 'nose', r: i, c: k })); join(i ? 'nostril' : 'nose', l, m); if (i === 0) crease(m, 1); l = m }); cap('nostril', l) }
  { let l = loop(H.ear); S.ear.forEach((r, i) => { const m = r.map((v, k) => P(v, { part: 'ear', r: i, c: k })); join('ear', l, m); l = m }); cap('ear', l) }
  if (S.horn.length) { let l = loop(H.horn); S.horn.forEach((r, i) => { const m = r.map((v, k) => P(v, { part: 'horn', r: i, c: k })); join('horn', l, m); l = m }); F('horn', l) }
  return { points, faces, creases, tags, part, uv, holes: H, pull: S.pull }
}
/** Both halves as one cage. `other[i]` = the same point on the other side, `half[i]` = its number in the half. */
export function whole(h: Half): Cage & { half: number[]; right: boolean[]; part: string[]; tags: Tag[] } {
  const n = h.points.length, mid = h.points.map((p) => Math.abs(p[0]) < 1e-6), map: number[] = [], points: V[] = h.points.map((p, i) => mid[i] ? [0, p[1], p[2]] : p), half = points.map((_, i) => i), right = points.map(() => false)
  for (let i = 0; i < n; i++) if (mid[i]) map.push(i); else { map.push(points.length); const p = h.points[i]; points.push([-p[0], p[1], p[2]]); half.push(i); right.push(true) }
  const used = new Set(h.faces.flat()); for (let i = 0; i < n; i++) if (!used.has(i)) throw new Error(`point ${i} is not used: ${JSON.stringify(h.tags[i])}`)
  return { points, faces: [...h.faces, ...h.faces.map((f) => f.map((i) => map[i]).reverse())], creases: [...h.creases, ...h.creases.map(([a, b, s]) => [map[a], map[b], s] as [number, number, number]).filter(([a, b]) => !(mid[a] && mid[b]))], half, right, part: [...h.part, ...h.part], tags: half.map((i) => h.tags[i]) }
}
