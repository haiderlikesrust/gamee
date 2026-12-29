import { Box3, Color, MeshBasicMaterial, Vector3, type BufferGeometry } from 'three'
import { expect, test } from 'vitest'
import { Rng } from '../games/engine/math'
import { SHELL } from '../games/engine-real/guns'
import { Arm, coarser } from '../games/engine-real/hands'
import { GRADE } from '../games/engine-real/outfit'
import { fitOut, looks, planRooms, type Interior } from '../games/engine-real/rooms'
import { Mason } from '../games/engine-real/rubble'

// Rooms, soldiers and hands: what makes them look lived in must never change what stands where, nor what it costs by much.

const house = (seed: number, shop = false): Interior => ({
  w: 14, d: 10, thick: 0.3, storey: 3, floors: 2, seed, corner: null, top: 6, ridge: 0, hall: false, plain: false, damage: 0.5, open: [[0, 6]], lit: false, shop,
  openings: [{ side: 0, x: 0, y: 0, w: 1.2, h: 2.2, way: true }, { side: 0, x: 4, y: 0.9, w: 1.2, h: 1.3, way: false }, { side: 1, x: 0, y: 3.9, w: 1.2, h: 1.3, way: false }, { side: 2, x: 3, y: 3.9, w: 1.2, h: 1.3, way: false }],
} as Interior)
const built = (seed: number, shop = false) => { const m = new Mason(seed), r = new Rng(seed), s = house(seed, shop), places = fitOut(m, s, planRooms(s, r), r); return { m, places, next: r.next(), own: m.rng.next() } }
const sum = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return (h >>> 0).toString(16) }

test('dirt, paper and other furniture change no solid, no place and no dice', () => {
  const all = [[1], [2], [3, true], [4], [5, true]].map(([seed, shop]) => {
    const { m, places, next, own } = built(seed as number, !!shop)
    return sum(JSON.stringify([m.shapes, places, next, own], (_, v) => (typeof v === 'number' ? +v.toFixed(5) : v)))
  })
  // Taken from the rooms before any dirt lay in them.
  expect(all).toEqual(['3ff6e0e9', '4cf8f47', '832e13d', '6fb3fff3', '8246d8b9'])
})
test('nothing that stands twice in a room looks the same twice', () => {
  const n = looks(); for (const k of ['fridge', 'stove', 'sofa', 'armchair', 'books', 'cupboard', 'drawers', 'goods', 'boxes', 'shelf', 'desk', 'binders', 'cabinet', 'bed', 'bench']) expect(n[k], k).toBeGreaterThan(1)
})
test('a room nobody sweeps has dirt on the floor, and it stays cheap', () => {
  const { m } = built(1), dirt = m.bufs.get('base|debris')!, stains = m.bufs.get('base|stain')!
  expect(dirt.k / 3).toBeGreaterThan(150); expect(stains.k / 3).toBeGreaterThan(60)
  // It is always drawn, for every house of an island, so it has to stay small.
  expect((dirt.k + stains.k) / 3).toBeLessThan(3000)
})
test('no army wears blue, and the shells on a gun are not red', () => {
  // Blue of the cloth is taken back in the towns' army, and nobody is brighter in blue than a hair.
  expect(GRADE.urban!.hue[2]).toBeLessThan(0.85); expect(GRADE.urban!.cold).toBeGreaterThan(1.5)
  for (const g of Object.values(GRADE)) expect(g.hue[2]).toBeLessThan(1.02)
  const c = new Color(SHELL); expect(c.r).toBeLessThan(c.g); expect(Math.max(c.r, c.g, c.b)).toBeLessThan(0.05)
})
test('the shadow of an arm needs a quarter of its triangles and leaves no hole', () => {
  const g = new Arm(1, new MeshBasicMaterial()).mesh.geometry, low = g.userData.shade, all = g.index!.count / 3, few = low.index.count / 3
  expect(all).toBeLessThan(36000); expect(few).toBeLessThan(all * 0.3); expect(few).toBeGreaterThan(600)
  // As long and as thick as the arm itself, to within the size of one box.
  const size = (x: BufferGeometry) => { const b = new Box3(), p = x.getAttribute('position'); for (const i of x.index!.array) b.expandByPoint(new Vector3().fromBufferAttribute(p, i)); return b.getSize(new Vector3()) }
  expect(size(g).sub(size(low)).length()).toBeLessThan(0.02)
  expect(coarser([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.001, 0, 0], [0, 1, 2, 0, 3, 1], 0.5)).toEqual([0, 1, 2])
})
