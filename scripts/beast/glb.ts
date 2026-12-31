// @ts-nocheck: the project forbids unchecked array access, which makes geometry code unreadable.
/**
 * From a finished model (glb with our 44 bones, several materials) to the file of the game. Used by the boar, the fox and the wolf, whose bodies were not drawn with a cage.
 * All levels and the fur shell share the points of the finest one. Small materials (nose, hoof, mouth ..) move into empty corners of the atlas of the skin.
 */
import { readFileSync } from 'node:fs'
import { add, cross, dist, dot, len, mix, mul, reduce, sub, unit, type Mesh, type V } from './kit'
import { LOOK, normals, type BoneAt, type Skin, type Strips } from './pack'
import { sky } from './view'

type Piece = { name: string; p: Float32Array; n: Float32Array; uv: Float32Array; bone: Uint8Array | Uint16Array; weight: Float32Array; t: Uint32Array }
export function readGlb(file: string): Piece[] {
  const b = readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString()), bin = b.subarray(28 + n)
  const acc = (i: number) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], C = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType], k = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), size = a.count * k * C.BYTES_PER_ELEMENT; return new C(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + size)) }
  return j.meshes.flatMap((m) => m.primitives.map((q) => { const A = q.attributes, w = acc(A.WEIGHTS_0), k = w instanceof Uint8Array ? 255 : w instanceof Uint16Array ? 65535 : 1; return { name: j.materials[q.material].name, p: acc(A.POSITION), n: acc(A.NORMAL), uv: acc(A.TEXCOORD_0), bone: acc(A.JOINTS_0), weight: Float32Array.from(w, (v) => v / k), t: Uint32Array.from(acc(q.indices)) } }))
}
export type Place = { u: number; v: number; w: number; h: number; /** Part of its own map that is used. */ of?: [number, number, number, number] }
export type Recipe = {
  bones: readonly BoneAt[]; /** Metres of the model to metres of the body: the body is as tall as a deer, the game makes it small again. */ size: number
  leave?: readonly string[]; places: Record<string, Place>; look: Record<string, number>
  levels: readonly [number, number, number]; shell: number; /** Changes the form before it is built: metres of the model. */ shape?: (p: V, n: V, bone: string, part: string) => V; bumps: readonly [number, V, number][]
  /** Moves a point of the skin to another place of the atlas, where two pieces lie on one another. */ move?: (p: V, u: number, v: number) => readonly [number, number]
  /** Other bones for a point of the skin: which, and how much of each. Four at most. */ bind?: (p: V, rows: [number, number][]) => [number, number][]
  /** Hair cards: which way and how long at a point of the left side, null for none. */ card: (p: V, n: V, bone: string) => { chance: number; long: number; wide: number; way: V; rise: number } | null
}
export function fromGlb(file: string, o: Recipe): Skin & { chart: number[]; info: Record<string, number> } {
  const parts = readGlb(file).filter((q) => !o.leave?.includes(q.name)), P: V[] = [], uv: number[] = [], bone: number[] = [], weight: number[] = [], look: number[] = [], T: number[] = [], mat: string[] = [], norm: V[] = []
  for (const q of parts) {
    const base = P.length, at = o.places[q.name]
    for (let i = 0; i < q.p.length / 3; i++) {
      const raw: V = [q.p[i * 3], q.p[i * 3 + 1], q.p[i * 3 + 2]], main = [0, 1, 2, 3].reduce((a, b) => (q.weight[i * 4 + b] > q.weight[i * 4 + a] ? b : a), 0); P.push(mul(o.shape ? o.shape(raw, [q.n[i * 3], q.n[i * 3 + 1], q.n[i * 3 + 2]], o.bones[q.bone[i * 4 + main]].name, q.name) : raw, o.size)); norm.push(unit([q.n[i * 3], q.n[i * 3 + 1], q.n[i * 3 + 2]])); let [u, v] = [q.uv[i * 2], q.uv[i * 2 + 1]]; if (o.move && q.name === 'skin') [u, v] = o.move(raw, u, v); if (at) { const [a, b, c, d] = at.of ?? [0, 0, 1, 1]; u = at.u + ((u - a) / (c - a)) * at.w; v = at.v + ((v - b) / (d - b)) * at.h } uv.push(u, v)
      const own = [0, 1, 2, 3].map((k) => [q.bone[i * 4 + k], q.weight[i * 4 + k]] as [number, number]), w = (o.bind && q.name === 'skin' ? o.bind([q.p[i * 3], q.p[i * 3 + 1], q.p[i * 3 + 2]], own) : own).sort((a, b) => b[1] - a[1]), s = w.reduce((a, b) => a + b[1], 0), r = w.map((x) => Math.round((x[1] / s) * 255)); r[0] += 255 - r.reduce((a, b) => a + b, 0); bone.push(...w.map((x, k) => (r[k] ? x[0] : 0))); weight.push(...r)
      look.push(o.look[q.name] ?? LOOK.fur); mat.push(q.name)
    }
    for (const v of q.t) T.push(base + v)
  }
  // Points at one place are one point of the surface, whatever pieces of the atlas meet there. Different materials stay apart.
  const N = P.length, first = new Map<string, number>(), same = P.map((p, i) => { const k = mat[i] + p.map((v) => Math.round(v * 2e4)).join(); if (!first.has(k)) first.set(k, i); return first.get(k)! })
  const up = P.map((_, i) => i), find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i]))); for (let i = 0; i < T.length; i += 3) { up[find(T[i + 1])] = find(T[i]); up[find(T[i + 2])] = find(T[i]) } const chart = P.map((_, i) => find(i))
  const L0 = Uint32Array.from(T), nor = normals(P.flat(), L0, same)
  const wed = new Map<number, number[]>(); same.forEach((s, i) => wed.set(s, [...(wed.get(s) ?? []), i]))
  // A lighter body takes some of the points. Corners that are not in the piece of the atlas of their triangle are doubled there.
  const more: { of: number; uv: number }[] = [], sewn = new Map<string, number>(), rows = new Map<number, number[]>(); chart.forEach((c, i) => rows.set(c, [...(rows.get(c) ?? []), i]))
  const sew = (c: number, k: number) => { const key = c + ',' + k; let id = sewn.get(key); if (id === undefined) { let best = 9, w = c; for (const i of rows.get(k)!) { const d = dist(P[i], P[c]); if (d < best) { best = d; w = i } } sewn.set(key, (id = N + more.length)); more.push({ of: c, uv: w }) } return id }
  const lighter = (list: ArrayLike<number>, goal: number, worst: number) => {
    const t = Array.from(list, (v) => same[v < N ? v : more[v - N].of]), use = [...new Set(t)], m = new Map(use.map((v, i) => [v, i])), r = reduce({ p: use.flatMap((v) => P[v] as number[]), n: use.flatMap((v) => [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]]), t: t.map((v) => m.get(v)!) } as Mesh, goal, worst), back = new Map<string, number[]>(), key = (p: ArrayLike<number>, i: number) => [0, 1, 2].map((k) => Math.round(p[i * 3 + k] * 1e5)).join(); use.forEach((v) => { const k = P[v].map((x) => Math.round(x * 1e5)).join(); back.set(k, [...(back.get(k) ?? []), v]) })
    const out: number[] = []; for (let i = 0; i < r.t.length; i += 3) {
      const l = [0, 1, 2].map((e) => back.get(key(r.p, r.t[i + e]))!), kinds = l.map((x) => x.map((v) => mat[v])), M = kinds[0].find((x) => kinds[1].includes(x) && kinds[2].includes(x)); if (!M) continue; const c = l.map((x) => x.find((v) => mat[v] === M)!)
      const count = new Map<number, number>(); for (const v of c) for (const k of new Set(wed.get(v)!.map((w) => chart[w]))) count.set(k, (count.get(k) ?? 0) + 1); const k = [...count].sort((a, b) => b[1] - a[1])[0][0]
      const pick = c.map((v) => { const x = wed.get(v)!.filter((w) => chart[w] === k); return x.length ? x : [sew(v, k)] }), place = (v: number) => (v < N ? v : more[v - N].uv), g = (a: number, b: number) => Math.hypot(uv[place(a) * 2] - uv[place(b) * 2], uv[place(a) * 2 + 1] - uv[place(b) * 2 + 1]); let best = [pick[0][0], pick[1][0], pick[2][0]], bd = 9; for (const a of pick[0]) for (const b of pick[1]) for (const d of pick[2]) { const s = g(a, b) + g(b, d) + g(d, a); if (s < bd) { bd = s; best = [a, b, d] } } out.push(...best)
    }
    return Uint32Array.from(out)
  }
  const fur = (l: Uint32Array) => { const out: number[] = []; for (let i = 0; i < l.length; i += 3) if (mat[l[i] < N ? l[i] : more[l[i] - N].of] === 'skin') out.push(l[i], l[i + 1], l[i + 2]); return Uint32Array.from(out) }
  // The finest body has too many small teeth and rings for its size: they go first.
  const L1 = lighter(L0, o.levels[0], 0.02), shell = fur(lighter(L0, o.shell, 0.03)), L2 = lighter(shell.length ? lighter(L0, o.shell, 0.03) : L1, o.levels[1], 0.05), L3 = lighter(L2, o.levels[2], 0.2)
  const shade = new Uint8Array(N).fill(255); sky([{ p: P.flat(), n: nor, t: L0 } as never], 64, 0.6)[0].forEach((v, i) => { shade[i] = Math.round(Math.min(1, v * 1.02) * 255) })
  const swell = new Uint8Array(N * 2), soft = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }; P.forEach((q, i) => { const x = Math.abs(q[0]); let m = 0, k = 0; for (const [id, c, r] of o.bumps) { const e = Math.hypot(q[1] - c[1], q[2] - c[2], (x - c[0]) * 0.6) / r, v = Math.max(0, 1 - e * e) ** 2 * soft(0.02, 0.07, x); if (v > k) { k = v; m = id + 1 } } if (k > 0.02 && mat[i] === 'skin') swell.set([m + (q[0] < 0 ? 5 : 0), Math.round(k * 255)], i * 2) })
  const all = [...P.map((_, i) => ({ of: i, uv: i })), ...more], take = (a: ArrayLike<number>, n: number, by: 'of' | 'uv', C) => { const r = new C(all.length * n); all.forEach((m, i) => { for (let e = 0; e < n; e++) r[i * n + e] = a[m[by] * n + e] }); return r }
  const strips = cards(P, nor, uv, bone, weight, mat, o), skin: Skin = { p: take(P.flat(), 3, 'of', Float32Array), n: take(nor, 3, 'of', Float32Array), uv: take(uv, 2, 'uv', Float32Array), bone: take(bone, 4, 'of', Uint8Array), weight: take(weight, 4, 'of', Uint8Array), look: take(look, 1, 'of', Uint8Array), shade: take(shade, 1, 'of', Uint8Array), swell: take(swell, 2, 'of', Uint8Array), levels: [L0, L1, L2, L3], shell, strips }
  return { ...skin, chart: all.map((m) => chart[m.uv]), info: { points: all.length, sewn: more.length, ...Object.fromEntries([L0, L1, L2, L3].map((t, i) => [`level${i}`, t.length / 3])), shell: shell.length / 3, cards: strips.p.length / 18 } }
}
/** Hair cards of the left side (the engine mirrors them): two quads each, rooted in the skin. */
function cards(P: readonly V[], nor: Float32Array, uv: readonly number[], bone: readonly number[], weight: readonly number[], mat: readonly string[], o: Recipe): Strips {
  const s = { p: [], n: [], uv: [], root: [], bone: [], weight: [], index: [] }; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  P.forEach((q, i) => {
    if (mat[i] !== 'skin' || q[0] < -1e-4) return; const m: V = [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]], c = o.card(q, m, o.bones[bone[i * 4]].name); if (!c || rnd() > c.chance) return
    const d = unit(sub(c.way, mul(m, dot(c.way, m)))), across = unit(cross(d, m)), a = rnd() * 1.1 - 0.55, wide = unit(add(mul(across, Math.cos(a)), m, Math.sin(a))), long = c.long * (0.8 + 0.4 * rnd()), at = add(add(q, across, (rnd() - 0.5) * 0.04), d, (rnd() - 0.5) * 0.04), O = s.p.length / 3
    for (let k = 0; k < 3; k++) { const t = k / 2, x = add(add(add(at, d, long * (t - 0.1)), m, long * c.rise * (t - 0.5 * t * t) - 0.004), [0, -1, 0], long * 0.16 * t * t); for (const e of [-1, 1]) { s.p.push(...add(x, wide, (e * c.wide) / 2 * (1 - 0.35 * t))); s.n.push(...unit(add(m, d, 0.35 * t))); s.uv.push((e + 1) / 2, t); s.root.push(uv[i * 2], uv[i * 2 + 1]); for (let b = 0; b < 4; b++) { s.bone.push(bone[i * 4 + b]); s.weight.push(weight[i * 4 + b]) } } if (k) s.index.push(O + k * 2 - 2, O + k * 2 - 1, O + k * 2 + 1, O + k * 2 - 2, O + k * 2 + 1, O + k * 2) }
  })
  return { p: Float32Array.from(s.p), n: Float32Array.from(s.n), uv: Float32Array.from(s.uv), root: Float32Array.from(s.root), bone: Uint8Array.from(s.bone), weight: Uint8Array.from(s.weight), index: Uint32Array.from(s.index) }
}
