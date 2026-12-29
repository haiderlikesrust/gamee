import { expect, test } from 'vitest'
import { ShapeUtils, Vector2 } from 'three'
import { opened } from '../games/engine-real/rooms'

// The hole over a flight of stairs has to stay open. It once reached a centimetre over the edge of the floor, the
// triangles closed it again, and people climbed through a ceiling that was drawn and not solid.

type P = [number, number]
const area = (l: P[]) => Math.abs(l.reduce((v, p, i) => { const q = l[(i + 1) % l.length]!; return v + p[0] * q[1] - q[0] * p[1] }, 0) / 2)
/** Square metres the triangles cover, and whether one of them lies over a place. */
function covers(ring: P[], holes: P[][]) {
  const all = [...ring, ...holes.flat()], v = (l: P[]) => l.map((p) => new Vector2(p[0], p[1]))
  const faces = ShapeUtils.triangulateShape(v(ring), holes.map(v)).map((f) => f.map((k) => all[k]!) as [P, P, P])
  return { area: faces.reduce((n, f) => n + area(f), 0), over: (x: number, z: number) => faces.some(([a, b, c]) => { const s = (p: P, q: P) => Math.sign((q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0])), k = [s(a, b), s(b, c), s(c, a)]; return !(k.includes(1) && k.includes(-1)) }) }
}
const FLOOR: P[] = [[-5, -4], [5, -4], [5, 4], [-5, 4]]

test.each([
  ['along the back wall', [-2, -4.01, 2, -2.4]], ['along the front wall', [-2, 2.4, 2, 4.01]],
  ['along the left wall', [-5.01, -2, -3.4, 2]], ['along the right wall', [3.4, -2, 5.01, 2]], ['in the middle', [-1, -1, 1, 1]],
] as [string, [number, number, number, number]][])('the floor stays open over stairs %s', (_, hole) => {
  const { ring, holes } = opened(FLOOR, hole), got = covers(ring as P[], holes as P[][])
  const inside = (Math.min(hole[2], 5) - Math.max(hole[0], -5)) * (Math.min(hole[3], 4) - Math.max(hole[1], -4))
  expect(got.area).toBeCloseTo(80 - inside, 1)
  for (const u of [0.1, 0.5, 0.9]) for (const v of [0.1, 0.5, 0.9]) expect(got.over(hole[0] + (hole[2] - hole[0]) * u, hole[1] + (hole[3] - hole[1]) * v)).toBe(false)
  expect(got.over(0, hole[1] > 0 ? -3 : 3)).toBe(true)
})
