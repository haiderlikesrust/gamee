import { expect, test } from 'vitest'
import { doorOf } from '../src/lib/try-door'
import { TEMPLATE_IDS } from '../src/lib/types'

test.each(['motorsport', 'boatrace', 'planerace', 'bikerace'])('what is on the page of %s is short and complete', (id) => {
  const d = doorOf(id)!; for (const list of [d.keys, d.touch]) { expect(list.length).toBeGreaterThan(3); for (const r of list) expect(r.does.length).toBeLessThan(40) }
})

test('only games with a page in front have one, and it says everything', () => {
  const d = doorOf('motorsport')!; expect(d).not.toBeNull()
  for (const list of [d.keys, d.touch]) { expect(list.length).toBeGreaterThan(3); for (const r of list) { expect(r.keys.length).toBeGreaterThan(0); expect(r.does.length).toBeLessThan(40) } }
  expect([d.alone, d.others, d.friends]).toEqual(['Race alone', 'Find a race', 'Race with friends'])
  expect(JSON.stringify(d)).not.toMatch(/[–—]/)
  for (const id of ['toString', '__proto__', 'constructor', 'nothing']) expect(doorOf(id)).toBeNull()
  expect(TEMPLATE_IDS.filter((id) => doorOf(id)).every((id) => id === 'motorsport' || id === 'boatrace' || id === 'planerace' || id === 'bikerace')).toBe(true)
})
