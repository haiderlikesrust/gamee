import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { inflateRawSync } from 'node:zlib'
import { airCourse, boatCourse, EDGES, roadCourse, spot, wall } from '../games/engine-real/race/course'
import { Ground, type CoastData } from '../games/engine-real/race/types'

const M = 1024 * 1024
function table(): CoastData {
  const b = inflateRawSync(readFileSync(path.join(import.meta.dirname, '../public/game-assets/real/race/land.bin'))), a = new Int16Array(M)
  for (let k = 0; k < M; k++) { const z = b[k]! | (b[k + M]! << 8), i = k % 1024, l = i ? a[k - 1]! : 0, u = k >= 1024 ? a[k - 1024]! : 0; a[k] = (i && k >= 1024 ? l + u - a[k - 1025]! : i ? l : u) + ((z >>> 1) ^ -(z & 1)) }
  return { size: 3072, cells: 1024, heights: a, unit: 0.02, kinds: new Uint8Array(M), far: new Int16Array(1) }
}
const land = table(), road = roadCourse(land), p = new Vector3(), q = new Vector3()

describe('the road of the race', () => {
  it('finds every place again, with and without a hint', () => {
    const o = spot(), fresh = spot()
    for (let s = 0; s < road.length; s += 2.3) for (const side of [-7, -5.3, -2, 0, 3, 5.3, 7]) {
      road.point(s, side, p); road.at(p.x, p.z, o); fresh.i = -1; road.at(p.x, p.z, fresh)
      expect(Math.min(Math.abs(o.s - s), road.length - Math.abs(o.s - s))).toBeLessThan(0.01); expect(Math.abs(o.side - side)).toBeLessThan(0.01); expect(Math.abs(o.y - p.y)).toBeLessThan(0.006)
      expect(fresh.s).toBeCloseTo(o.s, 4); expect(Math.hypot(o.nx, o.ny, o.nz)).toBeCloseTo(1, 5)
    }
  })
  it('has no steps where a car drives', () => {
    for (const side of [-6, -5.5, -4.8, 0, 4.8, 5.5, 6]) { let last = road.point(0, side, p).y; for (let s = 0.25; s < road.length; s += 0.25) { const y = road.point(s, side, p).y; expect(Math.abs(y - last)).toBeLessThan(0.05); last = y } }
  })
  it('gives the same numbers twice, whatever the seed was in between', () => {
    const other = roadCourse(land), a = spot(), b = spot(); other.reseed(5); other.reseed(0)
    for (let s = 0; s < road.length; s += 7) { road.point(s, 2, p); road.at(p.x, p.z, a); other.at(p.x, p.z, b); expect(b).toEqual(a) }
  })
  it('stops a fast car at the edge, and pushes it back onto the road', () => {
    const w = wall(), o = spot()
    for (let s = 0; s < road.length; s += 3.1) for (const g of [1, -1]) {
      road.point(s, g * 3, p); const yaw = road.heading(s)
      // One step of 1/18 s at 90 m/s, straight at the wall.
      q.set(p.x + Math.cos(yaw) * g * 5, p.y, p.z - Math.sin(yaw) * g * 5); w.s = -1; expect(road.touch(p, q, 1, w)).toBe(true)
      q.x += w.nx * w.depth; q.z += w.nz * w.depth; o.i = -1; road.at(q.x, q.z, o); const i = Math.floor(o.s / road.step), face = g > 0 ? road.faceL[i]! : road.faceR[i]!
      expect(Math.abs(o.side)).toBeLessThan(face - 0.85); expect(o.side * g).toBeGreaterThan(2)
      road.point(s, g * (road.half(s) - 0.3), q); w.s = -1; expect(road.touch(p, q, 0.98, w)).toBe(false)
    }
  })
  it('closes both edges all around, inside the rim', () => {
    for (const list of [EDGES.left, EDGES.right]) { let s = 0; for (const r of list) { expect(r.from).toBe(s); s = r.to } expect(s).toBeGreaterThan(road.length) }
    for (let i = 0; i < road.count; i++) { expect(road.faceL[i]).toBeLessThan(road.rimL[i]! - 0.3); if (!road.free[i]) expect(road.faceR[i]).toBeLessThan(road.rimR[i]! - 0.3) }
  })
  it('changes with the seed, but never much on the best line', () => {
    const o = spot(), means: string[] = []
    for (const seed of [1, 2, 3, 4]) { road.reseed(seed); let sum = 0, n = 0; for (let s = 0; s < road.length; s += 2) { road.point(s, road.line[Math.floor(s / road.step)]!, p); o.i = -1; road.at(p.x, p.z, o); expect(o.ground).toBe(Ground.asphalt); expect(o.grip).toBeGreaterThan(0.65); sum += o.grip; n++ } means.push((sum / n).toFixed(4)); expect(sum / n).toBeGreaterThan(0.97) }
    expect(new Set(means).size).toBe(4); road.reseed(0)
  })
  it('puts eight cars on the grid, on asphalt and apart', () => {
    const g = Array.from({ length: 8 }, (_, k) => road.grid(k)); for (const a of g) { expect(Math.abs(a.side)).toBeLessThan(5); for (const b of g) if (a !== b) expect(a.at.distanceTo(b.at)).toBeGreaterThan(4.5) }
    expect(road.gates).toHaveLength(24)
  })
})
describe('the courses on water and in the air', () => {
  it('are free, and what stands beside them stops', () => {
    const boat = boatCourse(land), air = airCourse(land), w = wall()
    for (const seed of [0, 1, 2]) { boat.reseed(seed); air.reseed(seed); for (const [c, r] of [[boat, 1.3], [air, 4]] as const) for (let s = 0; s < c.length; s += 1.5) { c.point(s, 0, p); c.point(s + 1.5, 0, q); expect(c.touch(p, q, r, w)).toBe(false) } }
    q.set(-1090, 0, -330); expect(boat.touch(p.set(-1120, 0, -330), q, 1.2, w)).toBe(true); expect(w.nx).toBeLessThan(-0.9)
    for (const g of air.gates) { const c = Math.cos(g.yaw), s = Math.sin(g.yaw); q.set(g.at.x + c * 14, g.at.y, g.at.z - s * 14); p.copy(q); expect(air.touch(p, q, 0.5, w)).toBe(true); expect(w.depth).toBeGreaterThan(1) }
  })
})
