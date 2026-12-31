// @ts-nocheck A measuring aid: millions of array reads. Nothing of it ships.
/**
 * Measures a body against what we know of the animal: the reference pictures (outline, corrected to real measures) and the rough 3D guide made from them.
 * The guide is only looked at: its surface never becomes ours. It is wrong where such guides are always wrong (mouth, ears, hoofs, thick legs).
 */
import { existsSync, readFileSync } from 'node:fs'
import sharp from 'sharp'
import { tree, type Mesh, type V } from './kit'
export type Near = { at: V; normal: V; far: number }
export type Table = readonly (readonly [number, number])[]
/** Straight pieces between the places of a table. */
export const step = (l: Table, x: number) => { let i = 0; while (i < l.length - 2 && x > l[i + 1][0]) i++; const [a, b] = [l[i], l[i + 1]]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) }

// ---------------------------------------------------------------- pictures
/** Animal or background, one byte a dot. The background of our reference pictures is grey, the animal is coloured or dark. */
export async function mask(file: string, box?: { left: number; top: number; width: number; height: number }) {
  const s = sharp(file).removeAlpha(), { data, info } = await (box ? s.extract(box) : s).raw().toBuffer({ resolveWithObject: true }), W = info.width, H = info.height, m = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) { const [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]], hi = Math.max(r, g, b); m[i] = hi - Math.min(r, g, b) > 22 || hi < 140 ? 255 : 0 }
  return { m, W, H, rgb: data }
}
/** Lays a picture into the frame of `shoot`: `u`, `v` say where a place of the frame (metres along the picture, metres up) lies in the picture. */
export function redraw(pic: { m: Uint8Array; W: number; H: number; rgb: Uint8Array }, W: number, H: number, place: (x: number, y: number) => readonly [number, number]) {
  const m = new Uint8Array(W * H), rgb = new Uint8Array(W * H * 3).fill(190)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [u, v] = place(x + 0.5, y + 0.5), i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= pic.W || j >= pic.H) continue; const o = j * pic.W + i, q = y * W + x; m[q] = pic.m[o]; rgb.set(pic.rgb.subarray(o * 3, o * 3 + 3), q * 3) }
  return { m, rgb }
}

// ---------------------------------------------------------------- the 3D guide
export type Fit = { withers: number; turn?: number; mirror?: boolean; warp?: (p: V) => V } // turn: degrees round y until he looks along +z
function read(f: string) {
  const b = readFileSync(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString()), bin = b.subarray(20 + n + 8), p: number[] = [], t: number[] = []
  const get = (i: number) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], at = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), c = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type], size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType], buf = bin.buffer.slice(at, at + c * size); return a.componentType === 5126 ? new Float32Array(buf) : a.componentType === 5125 ? new Uint32Array(buf) : a.componentType === 5123 ? new Uint16Array(buf) : new Uint8Array(buf) }
  const go = (i: number, up: number[]) => { const o = j.nodes[i], s = o.scale ?? [1, 1, 1], T = o.translation ?? [0, 0, 0], q = o.rotation ?? [0, 0, 0, 1], own = o.matrix ?? (() => { const [x, y, z, w] = q; return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, ...T, 1] })(), m = Array(16).fill(0)
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) m[c * 4 + r] += up[k * 4 + r] * own[c * 4 + k]
    if (o.mesh !== undefined) for (const prim of j.meshes[o.mesh].primitives) { const P = get(prim.attributes.POSITION), I = prim.indices === undefined ? Uint32Array.from({ length: P.length / 3 }, (_, i) => i) : get(prim.indices), base = p.length / 3; for (let i = 0; i < P.length; i += 3) for (let r = 0; r < 3; r++) p.push(m[r] * P[i] + m[4 + r] * P[i + 1] + m[8 + r] * P[i + 2] + m[12 + r]); for (const v of I) t.push(base + v) }
    for (const c of o.children ?? []) go(c, m) }
  for (const r of j.scenes?.[j.scene ?? 0]?.nodes ?? j.nodes.map((_, i) => i)) go(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); return { p: Float64Array.from(p), t: Uint32Array.from(t) }
}
/** Opens a guide: metres, feet on the ground, looking along +z, middle of the body at x = 0. `raw` tells the size it came with. */
export function open(file: string, o: Fit) {
  if (!existsSync(file)) throw new Error(`scan.ts: ${file} is not there`)
  const { p, t } = read(file), a = (o.turn ?? 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
  for (let i = 0; i < p.length; i += 3) { const x = p[i], z = p[i + 2]; p[i] = x * c + z * s; p[i + 2] = -x * s + z * c; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k]) } }
  const mid = (lo[0] + hi[0]) / 2, zm = (lo[2] + hi[2]) / 2; for (let i = 0; i < p.length; i += 3) { p[i] -= mid; p[i + 1] -= lo[1]; p[i + 2] -= zm }
  const raw = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]; for (let i = 0; i < p.length; i++) p[i] *= o.withers // give `withers` = wanted height / height in the file
  if (o.warp) for (let i = 0; i < p.length; i += 3) { const q = o.warp([p[i], p[i + 1], p[i + 2]]); p[i] = q[0]; p[i + 1] = q[1]; p[i + 2] = q[2] }
  const mesh: Mesh = { p: p as never, n: [], t: t as never }, cast = tree([mesh])
  const hit = (from: V, d: V, far = 10): V | null => { const k = cast(from[0], from[1], from[2], d[0], d[1], d[2], far, false); return k < 0 ? null : [from[0] + d[0] * k, from[1] + d[1] * k, from[2] + d[2] * k] }
  return { mesh, raw, hit, triangles: t.length / 3 }
}
