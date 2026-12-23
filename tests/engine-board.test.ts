import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Ball, BallWorld, Pin } from '../games/engine/balls'
import { Grid } from '../games/engine/board'
import { fitArea } from '../games/engine/commander'
import { smoothLine } from '../games/engine/path'
import { Rng } from '../games/engine/math'
import { Physics } from '../games/engine/physics'
import { mergeBoxes, meshChunk, type Block } from '../games/engine/voxels'

// Seeded, so a failure can be run again.
const DT = 1 / 60, R = new Rng(20)

describe('grid', () => {
  for (const kind of ['square', 'hex'] as const) it(`${kind}: every cell finds itself from its middle and from points near its edge`, () => {
    const g = new Grid(9, 7, 1.5, { x: 4, y: 2, z: -3 }, kind)
    for (const c of g.cells) {
      expect(g.cellAt(c)).toBe(c)
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; expect(g.cellAt({ x: c.x + Math.cos(a) * 0.72, z: c.z + Math.sin(a) * 0.72 })).toBe(c) }
    }
    // Any point belongs to the cell with the closest middle.
    for (let i = 0; i < 400; i++) {
      const p = { x: 4 + (R.next() - 0.5) * 9, z: -3 + (R.next() - 0.5) * 6 }, c = g.cellAt(p)!
      const best = [...g.cells].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]!
      expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeCloseTo(Math.hypot(best.x - p.x, best.z - p.z), 6)
    }
    expect(g.cellAt({ x: 100, z: 0 })).toBeNull()
    const xs = g.cells.map((c) => c.x), zs = g.cells.map((c) => c.z)
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(4); expect((Math.min(...zs) + Math.max(...zs)) / 2).toBeCloseTo(-3)
  })
  it('neighbours are mutual and one step away', () => {
    for (const kind of ['square', 'hex'] as const) { const g = new Grid(6, 6, 1, undefined, kind); for (const c of g.cells) for (const n of g.neighbours(c)) { expect(g.neighbours(n)).toContain(c); expect(g.distance(c, n)).toBe(1); expect(Math.hypot(n.x - c.x, n.z - c.z)).toBeCloseTo(1) } }
    expect(new Grid(5, 5, 1, undefined, 'hex').neighbours(new Grid(5, 5, 1, undefined, 'hex').get(2, 2)!).length).toBe(6)
    const s = new Grid(5, 5); expect(s.neighbours(s.get(2, 2)!, true).length).toBe(8); expect(s.neighbours(s.get(0, 0)!).length).toBe(2)
  })
  it('finds the shortest way around walls, and none when there is none', () => {
    const g = new Grid(9, 9), a = g.get(0, 4)!, b = g.get(8, 4)!
    expect(g.path(a, b).length).toBe(8)
    for (let r = 0; r < 8; r++) g.get(4, r)!.blocked = true
    const way = g.path(a, b)
    expect(way.length).toBe(16); expect(way[way.length - 1]).toBe(b); expect(way).not.toContain(a)
    let last = a; for (const c of way) { expect(g.distance(last, c)).toBe(1); expect(c.blocked).toBe(false); last = c }
    g.get(4, 8)!.blocked = true
    expect(g.path(a, b)).toEqual([]); expect(g.path(a, a)).toEqual([])
  })
  it('matches a plain search on random boards with costs', () => {
    for (const kind of ['square', 'hex'] as const) for (let k = 0; k < 25; k++) {
      const g = new Grid(10, 10, 1, undefined, kind), a = g.get(0, 0)!, b = g.get(9, 9)!
      for (const c of g.cells) { c.blocked = c !== a && c !== b && R.next() < 0.25; c.cost = 1 + Math.floor(R.next() * 4) }
      const best = new Map([[a, 0]])
      for (let changed = true; changed;) { changed = false; for (const [c, v] of [...best]) for (const n of g.neighbours(c)) if (!n.blocked && v + n.cost < (best.get(n) ?? Infinity)) { best.set(n, v + n.cost); changed = true } }
      const way = g.path(a, b)
      expect(way.length ? way.reduce((s, c) => s + c.cost, 0) : undefined).toBe(best.get(b))
      const near = g.reach(a, 6)
      expect(new Set(near)).toEqual(new Set([...best].filter(([c, v]) => v <= 6 && c !== a).map(([c]) => c)))
      for (const c of near) expect(g.costOf(c)).toBe(best.get(c))
    }
  })
  it('does not cut corners, respects pieces and height', () => {
    const g = new Grid(3, 3), a = g.get(0, 0)!, b = g.get(1, 1)!
    expect(g.path(a, b, { diagonal: true }).length).toBe(1)
    g.get(1, 0)!.blocked = true
    expect(g.path(a, b, { diagonal: true }).length).toBe(2)
    g.get(1, 0)!.blocked = false; g.get(1, 0)!.piece = 'x'; g.get(0, 1)!.piece = 'y'
    expect(g.path(a, b)).toEqual([]); expect(g.path(a, g.get(1, 0)!).length).toBe(1)
    const h = new Grid(3, 1); h.get(1, 0)!.y = 2
    expect(h.path(h.get(0, 0)!, h.get(2, 0)!, { climb: 1 })).toEqual([]); expect(h.path(h.get(0, 0)!, h.get(2, 0)!).length).toBe(2)
  })
  it('sight is the same both ways and stops at opaque cells', () => {
    for (const kind of ['square', 'hex'] as const) {
      const g = new Grid(9, 9, 1, undefined, kind)
      for (const c of g.cells) c.opaque = R.next() < 0.2
      for (const a of g.cells) for (const b of g.cells) expect(g.sees(a, b)).toBe(g.sees(b, a))
      const e = new Grid(5, 1, 1, undefined, kind); expect(e.sees(e.get(0, 0)!, e.get(4, 0)!)).toBe(true); e.get(2, 0)!.opaque = true; expect(e.sees(e.get(0, 0)!, e.get(4, 0)!)).toBe(false)
    }
  })
  it('blocks of cells fit only on free ground', () => {
    const g = new Grid(5, 5)
    expect(g.fits(g.get(2, 2)!, 2, 2)).toBe(true); expect(g.fits(g.get(4, 4)!, 2, 2)).toBe(false); g.get(3, 3)!.piece = 1; expect(g.fits(g.get(2, 2)!, 2, 2)).toBe(false)
    expect(g.range(g.get(2, 2)!, 1).length).toBe(4); expect(g.range(g.get(2, 2)!, 0, { min: 0 }).length).toBe(1)
  })
})

describe('camera fit', () => {
  it('keeps every corner in view and touches the limit, on wide and tall screens', () => {
    for (const aspect of [16 / 9, 390 / 844, 1]) for (const pitch of [0.7, 1.1, 1.5]) for (const [w, d] of [[8, 8], [20, 6], [5, 14]] as const) {
      const fov = 38, m = { top: 0.1, bottom: 0.05, side: 0.05 }, f = fitArea(w, d, Math.PI, pitch, fov, aspect, m)
      const cam = new THREE.PerspectiveCamera(fov, aspect, 0.05, 900), dir = new THREE.Vector3(0, -Math.sin(pitch), -Math.cos(pitch)), up = new THREE.Vector3(0, Math.cos(pitch), -Math.sin(pitch))
      cam.position.copy(dir).multiplyScalar(-f.distance).addScaledVector(up, f.offset); cam.up.copy(up); cam.lookAt(cam.position.clone().add(dir)); cam.updateMatrixWorld(); cam.updateProjectionMatrix()
      let side = 0, top = -1, low = 1
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) { const p = new THREE.Vector3(x, 0, z).project(cam); side = Math.max(side, Math.abs(p.x)); top = Math.max(top, p.y); low = Math.min(low, p.y) }
      expect(side).toBeLessThanOrEqual(0.901); expect(top).toBeLessThanOrEqual(0.801); expect(low).toBeGreaterThanOrEqual(-0.901)
      expect(Math.max(side / 0.9, top / 0.8, low / -0.9)).toBeGreaterThan(0.97)
    }
  })
})

describe('route line', () => {
  it('is evenly spaced, keeps its ends and rounds corners', () => {
    const s = smoothLine([[0, 0, 0], [10, 0, 0], [10, 0, 10]], 2, false), l = s.line
    expect([l[0], l[2]]).toEqual([0, 0]); expect(l[l.length - 3]).toBeCloseTo(10); expect(l[l.length - 1]).toBeCloseTo(10)
    expect(s.length).toBeLessThan(20); expect(s.length).toBeGreaterThan(18.5)
    for (let i = 1; i <= s.count; i++) expect(Math.hypot(l[i * 3]! - l[i * 3 - 3]!, l[i * 3 + 2]! - l[i * 3 - 1]!)).toBeCloseTo(s.length / s.count, 1)
    const c = smoothLine([[0, 0, 0], [8, 0, 0], [8, 0, 8], [0, 0, 8]], 2, true)
    expect(c.line[0]).toBeCloseTo(c.line[c.line.length - 3]!); expect(c.line[2]).toBeCloseTo(c.line[c.line.length - 1]!)
    expect(c.length).toBeLessThan(32); expect(c.length).toBeGreaterThan(28)
  })
})

const block = (o: Partial<Block> = {}): Block => ({ name: 'b', color: new THREE.Color(1, 1, 1), top: null, glow: 0, rough: 1, metal: 0, hard: 1, liquid: false, ...o })
const BLOCKS: (Block | null)[] = [null, block(), block({ name: 'c' }), block({ name: 'w', liquid: true })]
/** Area and direction of all faces, whatever way they were merged. */
const area = (m: { pos: number[]; nor: number[]; idx: number[] }) => {
  let sum = 0
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3()
  for (let i = 0; i < m.idx.length; i += 3) { a.fromArray(m.pos, m.idx[i]! * 3); b.fromArray(m.pos, m.idx[i + 1]! * 3); c.fromArray(m.pos, m.idx[i + 2]! * 3); b.sub(a); c.sub(a); b.cross(c); n.fromArray(m.nor, m.idx[i]! * 3); expect(b.dot(n)).toBeGreaterThan(0); sum += b.length() / 2 }
  return sum
}
describe('voxels', () => {
  const from = (solid: (x: number, y: number, z: number) => number) => (x: number, y: number, z: number) => (x < 0 || y < 0 || z < 0 || x > 15 || y > 15 || z > 15 ? 0 : solid(x, y, z))
  it('one block has 6 faces and a full chunk too', () => {
    const one = meshChunk(from((x, y, z) => (x === 3 && y === 4 && z === 5 ? 1 : 0)), BLOCKS); expect(one.quads).toBe(6); expect(area(one)).toBeCloseTo(6); expect(one.pos.length).toBe(72)
    const full = meshChunk(from(() => 1), BLOCKS); expect(full.quads).toBe(6); expect(area(full)).toBeCloseTo(6 * 256)
    expect(meshChunk(from(() => 0), BLOCKS).quads).toBe(0)
  })
  it('hides faces between blocks and merges only equal ones', () => {
    const same = meshChunk(from((x, y, z) => (y === 0 && z === 0 && x < 2 ? 1 : 0)), BLOCKS); expect(same.quads).toBe(6); expect(area(same)).toBeCloseTo(10)
    const two = meshChunk(from((x, y, z) => (y === 0 && z === 0 && x < 2 ? x + 1 : 0)), BLOCKS); expect(two.quads).toBe(10); expect(area(two)).toBeCloseTo(10)
  })
  it('covers exactly the faces next to air in a random world', () => {
    const data = new Uint8Array(4096).map(() => (R.next() < 0.4 ? 1 + Math.floor(R.next() * 2) : 0)), at = from((x, y, z) => data[(y * 16 + z) * 16 + x]!)
    let faces = 0
    for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) if (at(x, y, z)) for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) if (!at(x + a, y + b, z + c)) faces++
    const m = meshChunk(at, BLOCKS); expect(area(m)).toBeCloseTo(faces, 3); expect(m.quads).toBeLessThanOrEqual(faces)
  })
  it('keeps liquids apart and shows the ground below them', () => {
    const m = meshChunk(from((x, y, z) => (y === 0 ? 1 : y === 1 && x > 3 && x < 8 && z > 3 && z < 8 ? 3 : 0)), BLOCKS)
    expect(m.liquid.quads).toBe(5); expect(area(m)).toBeCloseTo(256 * 2 + 64)
  })
  it('boxes cover solid cells once', () => {
    const data = new Uint8Array(4096).map(() => (R.next() < 0.5 ? 1 : 0)), solid = (x: number, y: number, z: number) => data[(y * 16 + z) * 16 + x] === 1, seen = new Uint8Array(4096)
    for (const [x, y, z, w, h, d] of mergeBoxes(solid) as [number, number, number, number, number, number][]) for (let j = 0; j < h; j++) for (let k = 0; k < d; k++) for (let i = 0; i < w; i++) seen[((y + j) * 16 + z + k) * 16 + x + i]!++
    expect([...seen]).toEqual([...data]); expect(mergeBoxes(() => true).length).toBe(1)
  })
})

const energy = (w: BallWorld, b: Ball) => b.velocity.lengthSq() / 2 + 0.2 * b.radius ** 2 * b.spin.lengthSq() + w.physics.gravity * b.weight * b.position.y - w.tilt.dot(b.position)
const room = () => { const p = new Physics(); p.addField(() => 0, 200); for (const [x, z, w, d] of [[8, 0, 0.3, 16], [-8, 0, 0.3, 16], [0, 8, 16, 0.3], [0, -8, 16, 0.3]] as const) p.add({ at: [x, 0, z], size: [w, 30, d] }); return new BallWorld(p) }
const put = (w: BallWorld, r: number, at: [number, number, number], o: Partial<Ball> = {}) => { const b = new Ball(r, w); Object.assign(b, { drag: 0, ...o }); w.list.push(b); return b.place(at) }

describe('balls', () => {
  it('never gain energy, whatever they hit', () => {
    for (let k = 0; k < 30; k++) {
      const w = room(), p = w.physics
      for (let i = 0; i < 10; i++) p.add({ kind: (['box', 'ramp', 'cylinder', 'sphere'] as const)[i % 4], at: [R.next() * 12 - 6, R.next(), R.next() * 12 - 6], size: [1 + R.next() * 2, 0.5 + R.next(), 1 + R.next() * 2], radius: 0.4 + R.next(), height: 1, turn: R.next() * 6, tag: ['rubber', 'ice', 'grass', ''][i % 4] })
      if (k % 3 === 0) p.addField((x, z) => Math.sin(x) * Math.cos(z) * 0.8, 200)
      const b = put(w, 0.1 + R.next() * 0.4, [R.next() * 10 - 5, 3, R.next() * 10 - 5], { bounce: R.next() })
      b.velocity.set(R.next() * 60 - 30, R.next() * 10, R.next() * 60 - 30); b.spin.set(R.next() * 60 - 30, R.next() * 60 - 30, R.next() * 60 - 30)
      let last = energy(w, b)
      for (let i = 0; i < 600; i++) { w.step(DT); const e = energy(w, b); expect(e).toBeLessThanOrEqual(last + 1e-4 * (1 + Math.abs(last))); last = e; expect(Number.isFinite(e)).toBe(true) }
      expect(Math.abs(b.position.x)).toBeLessThan(8); expect(Math.abs(b.position.z)).toBeLessThan(8)
    }
  })
  it('do not pass thin walls at high speed', () => {
    for (const r of [0.05, 0.1, 0.25]) for (const speed of [30, 80, 160]) for (let i = 0; i < 10; i++) {
      const p = new Physics(); p.addField(() => 0, 400); p.add({ at: [0, 0, 5], size: [60, 60, 0.04] })
      const w = new BallWorld(p), b = put(w, r, [0, 1 + i * 0.013, i * 0.21], { bounce: 0.8 }); b.velocity.set(i, 0, speed)
      for (let k = 0; k < 60; k++) { w.step(DT); expect(b.position.z).toBeLessThan(5) }
    }
  })
  it('come to rest, and roll without sliding before that', () => {
    const w = room(), b = put(w, 0.2, [0, 0.2, -6]); b.velocity.set(0, 0, 6)
    for (let i = 0; i < 60; i++) w.step(DT)
    expect(b.spin.x * b.radius).toBeCloseTo(b.velocity.z, 1); expect(b.velocity.z).toBeLessThan(5); expect(b.grounded).toBe(true)
    for (let i = 0; i < 1200 && !b.resting; i++) w.step(DT)
    expect(b.resting).toBe(true); expect(b.position.y).toBeCloseTo(0.2, 2); expect(w.still).toBe(true)
  })
  it('roll down a slope at 5/7 of the pull and stop on level ground', () => {
    const p = new Physics(); p.addField((x, z) => (z < 0 ? -z * 0.2 : 0), 200)
    const w = new BallWorld(p); w.surfaces.floor = { grip: 1, roll: 0, bounce: 1 }
    const n = Math.hypot(1, 0.2), b = put(w, 0.2, [0, 4 + 0.2 * n, -20], { bounce: 0 })
    for (let i = 0; i < 60; i++) w.step(DT)
    const a = (5 / 7) * 22 * (0.2 / n) * (1 / n); expect(b.position.z + 20).toBeGreaterThan(a * 0.46); expect(b.position.z + 20).toBeLessThan(a * 0.54)
  })
  it('pass momentum on and a moving wall pushes them', () => {
    const w = room(), a = put(w, 0.2, [-2, 0.2, 0]), b = put(w, 0.2, [0, 0.2, 0]); b.resting = true; a.velocity.set(6, 0, 0)
    for (let i = 0; i < 30; i++) w.step(DT)
    expect(b.velocity.x).toBeGreaterThan(2.4); expect(a.velocity.x).toBeLessThan(b.velocity.x)
    const v = room(), c = put(v, 0.2, [0, 0.2, 0]), wall = v.physics.add({ at: [-1, 0, 0], size: [0.2, 1, 2], layer: 'prop' }); c.resting = true
    for (let i = 0; i < 40; i++) { v.step(DT); wall.move(-1 + (i + 1) * 0.1, 0, 0) }
    expect(c.position.x).toBeGreaterThan(wall.pos.x); expect(c.velocity.x).toBeGreaterThan(5)
  })
  it('fall into a hole when slow and pass it when fast', () => {
    for (const [speed, sinks] of [[2, true], [3.5, true], [22, false]] as const) {
      const w = room(); w.surfaces.floor = { grip: 0.5, roll: 0.5, bounce: 1 }
      let n = 0; w.pits.push({ x: 0, y: 0, z: 0, radius: 0.24, depth: 0.36, onSink: () => n++ })
      const b = put(w, 0.1, [0, 0.1, -1.5], { bounce: 0.3 }); b.velocity.set(0, 0, speed)
      for (let i = 0; i < 40 * (sinks ? 6 : 0.2); i++) w.step(DT)
      expect(b.sunk).toBe(sinks); expect(n).toBe(sinks ? 1 : 0)
      if (sinks) { expect(b.position.y).toBeLessThan(0); expect(Math.hypot(b.position.x, b.position.z)).toBeLessThan(0.24) }
    }
  })
  it('counts a goal once, only from the front', () => {
    const w = room(); let n = 0
    w.gates.push({ x: 0, y: 0, z: 0, sin: 0, cos: 1, w: 3, h: 2, d: 0, line: true, on: true, inside: new Set(), enter: () => n++ })
    const b = put(w, 0.2, [0, 0.2, 2]); b.velocity.set(0, 0, -20); for (let i = 0; i < 20; i++) w.step(DT); expect(n).toBe(1)
    b.place([0, 0.2, -2]); b.velocity.set(0, 0, 20); for (let i = 0; i < 12; i++) w.step(DT); expect(n).toBe(1)
    b.place([0, 0.2, 2]); b.velocity.set(0, 0, -20); for (let i = 0; i < 20; i++) w.step(DT); expect(n).toBe(2)
  })
  it('lob comes down where it was aimed and predict tells the same way', () => {
    const w = room(), b = put(w, 0.2, [-5, 0.2, -5], { drag: 0.16, bounce: 0.6 }), to = { x: 4, y: 0, z: 3 }; b.lob(to, 3)
    const line = w.predict(b, b.velocity, 1).map((p) => p.clone())
    let low = Infinity, at = new THREE.Vector3()
    for (let i = 0; i < 70; i++) { w.step(DT); if (line[i + 1] && i < 40) expect(line[i + 1]!.distanceTo(b.position)).toBeLessThan(0.05); if (b.velocity.y < 0 && b.position.y < low) { low = b.position.y; at = b.position.clone() } }
    expect(Math.hypot(at.x - to.x, at.z - to.z)).toBeLessThan(0.7)
  })
  it('come back to where they last lay when they fall off the world', () => {
    const p = new Physics(); p.add({ at: [0, 0, 0], size: [6, 1, 6] })
    const w = new BallWorld(p), b = put(w, 0.2, [1, 1.2, 0])
    for (let i = 0; i < 60; i++) w.step(DT)
    expect(b.resting).toBe(true)
    b.kick(Math.PI / 2, 9)
    let low = 0
    for (let i = 0; i < 400; i++) { w.step(DT); low = Math.min(low, b.position.y) }
    expect(low).toBeLessThan(-15); expect(b.position.x).toBeCloseTo(1, 1); expect(b.position.y).toBeCloseTo(1.2, 1)
  })
  it('stay inside a knee-high fence at full power, with a hole on the way', () => {
    for (const speed of [7, 11, 14, 20]) for (const x of [0, 0.12, 0.3]) {
      const w = room(), b = put(w, 0.1, [x, 0.1, 6], { bounce: 0.6 }); w.ground = 'green'
      w.pits.push({ x: 0, y: 0, z: -6, radius: 0.24, depth: 0.36, onSink: null })
      b.kick(Math.PI, speed, { lift: 0 })
      let top = 0
      for (let i = 0; i < 500; i++) { w.step(DT); top = Math.max(top, b.position.y) }
      expect(top).toBeLessThan(0.3)
    }
  })
  it('bumpers throw a slow ball off faster than it came', () => {
    const w = room(), b = put(w, 0.15, [0, 0.15, 2]); w.physics.add({ kind: 'cylinder', at: [0, 0, 0], radius: 0.5, height: 1, tag: 'bumper' })
    b.velocity.set(0, 0, -3)
    let out = 0
    for (let i = 0; i < 200; i++) { w.step(DT); out = Math.max(out, b.velocity.z) }
    expect(out).toBeGreaterThan(6); expect(out).toBeLessThan(8)
  })
  it('pins stand until they are hit, fall, and lie still', () => {
    const w = room(), pins: Pin[] = []
    for (let r = 0; r < 4; r++) for (let i = 0; i <= r; i++) { const p = new Pin(w, new THREE.Vector3((i - r / 2) * 0.45, 0, r * 0.39), 0.56, true); w.pins.push(p); pins.push(p) }
    for (let i = 0; i < 60; i++) w.step(DT)
    expect(pins.every((p) => p.standing)).toBe(true)
    const b = put(w, 0.17, [0.08, 0.17, -5], { mass: 6, bounce: 0.15 }); b.velocity.set(0, 0, 12)
    for (let i = 0; i < 600; i++) w.step(DT)
    const down = pins.filter((p) => p.down).length
    expect(down).toBeGreaterThan(5); expect(w.still).toBe(true)
    for (const p of pins) { expect(p.head.position.y).toBeGreaterThan(-0.02); expect(p.low.position.distanceTo(p.head.position)).toBeCloseTo(0.56 * 0.72, 1); p.reset(); expect(p.down).toBe(false) }
  })
})
