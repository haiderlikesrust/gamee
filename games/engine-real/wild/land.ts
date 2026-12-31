import { Vector3 } from 'three'
import type { Land, Place, Stage } from './types'

// The land as numbers: heights, what the floor is, where every trunk stands. Made once by
// scripts/beast/land.ts, the same on every computer. Runs without a browser. Nothing here
// asks what is drawn. The piece for the first gate is smaller than the forest will be.

/** Everything that stands or lies in the wood. The number in the file is the place in this list. */
export const GROWS = ['spruce', 'beech', 'birch', 'oak', 'youngSpruce', 'youngBeech', 'stump', 'fallen', 'log', 'boulder', 'fern', 'snag'] as const
export type Grows = (typeof GROWS)[number]
/** Metres of a grown one: height, radius of the trunk at the height of a chest, radius of the crown, height where the crown begins. */
export const SIZES: Record<Grows, { height: number; trunk: number; crown: number; low: number }> = {
  spruce: { height: 29, trunk: 0.27, crown: 3.1, low: 7.5 }, beech: { height: 26, trunk: 0.29, crown: 5, low: 9 }, birch: { height: 19, trunk: 0.13, crown: 2.6, low: 8 }, oak: { height: 23, trunk: 0.78, crown: 8, low: 6.5 },
  youngSpruce: { height: 2.6, trunk: 0.03, crown: 0.9, low: 0.1 }, youngBeech: { height: 3.4, trunk: 0.025, crown: 1.1, low: 0.5 }, stump: { height: 0.7, trunk: 0.3, crown: 0, low: 0 }, fallen: { height: 1.1, trunk: 0.5, crown: 0, low: 0 }, log: { height: 0.4, trunk: 0.17, crown: 0, low: 0 },
  boulder: { height: 0.7, trunk: 0.5, crown: 0, low: 0 }, fern: { height: 0.8, trunk: 0, crown: 0.7, low: 0 }, snag: { height: 9, trunk: 0.2, crown: 0, low: 0 },
}
/** Metres of the fallen giant along its trunk, from the plate of roots to the broken end. */
export const FALLEN = 13
export const LOG = 4.6
export interface Growing { kind: Grows; x: number; z: number; y: number; size: number; turn: number; variant: number; /** 0 to 1: how far autumn has come for this one, how green a fern still is. */ age: number }
/** What the land knows beyond the rules: only the picture reads it. */
export interface Wood extends Land {
  readonly side: number
  /** Heights row by row, z then x, n + 1 corners a side. */ readonly grid: Float32Array; readonly n: number
  /** Four bytes a place, m a side: conifers above, wet and mossy, open to the sky, trodden. */ readonly mask: Uint8Array; readonly m: number
  readonly plants: readonly Growing[]; /** Twigs of spruce somebody has laid out. */ readonly boughs?: readonly Growing[]
  /** Trunks and boulders that can be run into, within r metres. Numbers into trunks. */ near(x: number, z: number, r: number, out?: number[]): number[]
  /** x, z, radius, height of each. */ readonly trunks: Float32Array
  /** 0 to 1 at a place: conifers, wet, open, trodden. */ lie(x: number, z: number, what: 0 | 1 | 2 | 3): number
}
export interface LandHead { side: number; n: number; low: number; step: number; m: number; plants: number; trunks: number; places: Place[]; stages: (Omit<Stage, 'from'> & { from: [number, number, number] })[]; camps: { x: number; z: number; yaw: number }[]; region: 0 | 1 | 2 | 3 | 4 }

const CELL = 8, V = new Vector3()
/** Numbers per plant in the file. */
export const PLANT = 8
export function readLand(b: ArrayBuffer): Wood {
  const v = new DataView(b), len = v.getUint32(4, true); if (v.getUint32(0, true) !== 0x444e414c) throw new Error('This is no land')
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, len))) as LandHead, { side, n, m } = head, N = n + 1, half = side / 2, cell = side / n; let at = (8 + len + 3) & ~3
  const raw = new Uint16Array(b, at, N * N), grid = Float32Array.from(raw, (h) => head.low + h * head.step); at = (at + raw.byteLength + 3) & ~3
  const mask = new Uint8Array(b, at, m * m * 4); at = (at + mask.byteLength + 3) & ~3
  const list = new Float32Array(b, at, head.plants * PLANT); at += list.byteLength
  const trunks = new Float32Array(b, at, head.trunks * 4)
  const plants: Growing[] = []; for (let i = 0; i < head.plants; i++) { const o = i * PLANT; plants.push({ kind: GROWS[list[o]!]!, x: list[o + 1]!, z: list[o + 2]!, y: list[o + 3]!, size: list[o + 4]!, turn: list[o + 5]!, variant: list[o + 6]!, age: list[o + 7]! }) }
  // Trunks by squares of eight metres.
  const W = Math.ceil(side / CELL), first = new Int32Array(W * W + 1), order = new Int32Array(head.trunks), slot = (x: number, z: number) => Math.min(W - 1, Math.max(0, Math.floor((z + half) / CELL))) * W + Math.min(W - 1, Math.max(0, Math.floor((x + half) / CELL)))
  for (let i = 0; i < head.trunks; i++) first[slot(trunks[i * 4]!, trunks[i * 4 + 1]!) + 1]!++
  for (let i = 0; i < W * W; i++) first[i + 1]! += first[i]!
  const fill = first.slice(); for (let i = 0; i < head.trunks; i++) order[fill[slot(trunks[i * 4]!, trunks[i * 4 + 1]!)]!++] = i
  const near = (x: number, z: number, r: number, out: number[] = []) => {
    out.length = 0; const R = r + 1.6, i0 = Math.max(0, Math.floor((x - R + half) / CELL)), i1 = Math.min(W - 1, Math.floor((x + R + half) / CELL)), j0 = Math.max(0, Math.floor((z - R + half) / CELL)), j1 = Math.min(W - 1, Math.floor((z + R + half) / CELL))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let k = first[j * W + i]!; k < first[j * W + i + 1]!; k++) { const t = order[k]!, d = Math.hypot(trunks[t * 4]! - x, trunks[t * 4 + 1]! - z); if (d < r + trunks[t * 4 + 2]!) out.push(t) }
    return out
  }
  // The same two triangles a cell that are drawn.
  const height = (x: number, z: number) => {
    const u = Math.min(n - 1e-3, Math.max(0, (x + half) / cell)), w = Math.min(n - 1e-3, Math.max(0, (z + half) / cell)), i = Math.floor(u), j = Math.floor(w), s = u - i, t = w - j, k = j * N + i, a = grid[k]!, d = grid[k + N + 1]!
    if (s > t) { const e = grid[k + 1]!; return a + (e - a) * s + (d - e) * t }
    const e = grid[k + N]!; return a + (e - a) * t + (d - e) * s
  }
  const lie = (x: number, z: number, what: 0 | 1 | 2 | 3) => {
    const u = Math.min(m - 1.001, Math.max(0, ((x + half) / side) * m - 0.5)), w = Math.min(m - 1.001, Math.max(0, ((z + half) / side) * m - 0.5)), i = Math.floor(u), j = Math.floor(w), s = u - i, t = w - j, k = (j * m + i) * 4 + what
    return ((mask[k]! * (1 - s) + mask[k + 4]! * s) * (1 - t) + (mask[k + m * 4]! * (1 - s) + mask[k + m * 4 + 4]! * s) * t) / 255
  }
  const hit: number[] = []
  const trunk = (from: Vector3, to: Vector3) => {
    const dir = V.copy(to).sub(from), len2 = dir.length(), fx = from.x, fy = from.y, fz = from.z, dx = dir.x / len2, dy = dir.y / len2, dz = dir.z / len2, flat = dx * dx + dz * dz; let best = Infinity
    if (len2 < 1e-6) return Infinity
    for (let s = 0; s <= len2 + 6; s += 12) for (const i of near(fx + dx * s, fz + dz * s, 7, hit)) {
      const o = i * 4, ex = trunks[o]! - fx, ez = trunks[o + 1]! - fz, r = trunks[o + 2]!, b2 = ex * dx + ez * dz, c = ex * ex + ez * ez - r * r, q = b2 * b2 - flat * c; if (q < 0 || flat < 1e-9) continue
      const t = Math.max(0, (b2 - Math.sqrt(q)) / flat); if (c > 0 && b2 < 0) continue
      const y = fy + dy * t, foot = height(trunks[o]!, trunks[o + 1]!); if (t < len2 && t < best && y < foot + trunks[o + 3]! && y > foot - 1) best = t
    }
    return best
  }
  const cover = (x: number, z: number) => 0.006 + 0.03 * lie(x, z, 0) * (1 - lie(x, z, 2)) + 0.02 * lie(x, z, 1) * (1 - lie(x, z, 2)) + 0.012 * lie(x, z, 2)
  return {
    // The rules know one size of forest. This piece says its own in side.
    size: 1536, cells: 1024, edge: 700, side, n, m, grid, mask, plants, trunks, places: head.places, camps: head.camps, stages: head.stages.map((s) => ({ ...s, from: new Vector3(...s.from) })),
    height, near, trunk, lie, cover, region: () => head.region,
    floor: (x, z) => (lie(x, z, 2) > 0.5 ? 'grass' : lie(x, z, 1) > 0.72 ? 'wet' : cover(x, z) > 0.042 ? 'thicket' : lie(x, z, 0) > 0.5 ? 'needles' : 'leaves'),
  }
}
export async function loadLand(o: { url: string }): Promise<Wood> { const r = await fetch(o.url); if (!r.ok) throw new Error(`The land ${o.url} could not be loaded`); return readLand(await r.arrayBuffer()) }
