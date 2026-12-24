import { describe, expect, test } from 'vitest'
import { packWorld, unpackWorld, type Packable } from '../games/engine-blocky/pack'

// A world of blocks as a short text: what comes out is what went in, and nothing somebody typed himself breaks anything.

const size = [24, 16, 20] as const, cells = 24 * 16 * 20, at = (x: number, y: number, z: number) => (y * 20 + z) * 24 + x
const NAMES = ['', 'stone', 'dirt', 'grass', 'brick', 'door', 'old stone, with; signs: 1']
const nameOf = (id: number) => NAMES[id]!, idOf = (n: string) => { const i = NAMES.indexOf(n); return i > 0 ? i : undefined }
let r = 7
const dice = (n: number) => (r = (r * 48271) % 2147483647) % n
/** Solid ground below eight, and nothing above. */
function land(seed = 7): Packable {
  const fresh = new Uint8Array(cells), freshMeta = new Uint8Array(cells)
  for (let i = 0; i < cells; i++) fresh[i] = i < at(0, 8, 0) ? 1 : 0
  return { size, seed, cells: fresh.slice(), meta: freshMeta.slice(), fresh, freshMeta }
}
/** What is there after the text was put into a new world. */
function back(text: string, o: Packable, ids = idOf) {
  const edits = unpackWorld(text, o, ids)
  if (!edits) return null
  const c = o.fresh.slice(), m = o.freshMeta.slice()
  for (let k = 0; k < edits.length; k += 2) { c[edits[k]!] = edits[k + 1]! & 255; m[edits[k]!] = edits[k + 1]! >> 8 }
  return { c, m }
}

describe('there and back', () => {
  test('an untouched world is an empty text', () => { expect(packWorld(land(), nameOf)).toBe('') })
  test.each(['one block', 'a tunnel along x', 'a tunnel along z', 'a shaft', 'a wall', 'blocks with a state', 'anything'])('%s', (what) => {
    const w = land(), set = (x: number, y: number, z: number, b: number, m = 0) => { w.cells[at(x, y, z)] = b; w.meta[at(x, y, z)] = m }
    if (what === 'one block') set(23, 15, 19, 4)
    if (what === 'a tunnel along x') for (let i = 0; i < 24; i++) set(i, 3, 5, 0)
    if (what === 'a tunnel along z') for (let i = 0; i < 20; i++) set(4, 3, i, 0)
    if (what === 'a shaft') for (let i = 1; i < 8; i++) set(4, i, 9, 0)
    if (what === 'a wall') for (let i = 0; i < 12; i++) for (let j = 8; j < 14; j++) set(i, j, 10, i % 3 ? 4 : 6)
    if (what === 'blocks with a state') { for (let i = 0; i < 4; i++) set(i, 9, 3, 5, i * 64 + 1); set(9, 9, 9, 5, 255) }
    if (what === 'anything') for (let i = 0; i < 3000; i++) set(dice(24), 1 + dice(15), dice(20), dice(7), 0)
    const text = packWorld(w, nameOf), b = back(text, w)!
    expect(b.c).toEqual(w.cells)
    // The state of a hole says nothing.
    expect(b.m.map((m, i) => (b.c[i] ? m : 0))).toEqual(w.meta.map((m, i) => (w.cells[i] ? m : 0)))
    expect(text).toMatch(/^[\x20-\x7e]+$/)
    if (what.includes('tunnel') || what === 'a shaft') expect(text.split(';').at(-1)!.length).toBeLessThan(8)
  })
})

describe('what it does not trust', () => {
  const dug = (() => { const w = land(); for (let i = 0; i < 20; i++) { w.cells[at(i, 4, 4)] = 0; w.cells[at(i, 9, 4)] = 4 } return packWorld(w, nameOf) })()
  test('a world of another seed, size or time to come', () => {
    expect(unpackWorld(dug, land(8), idOf)).toBeNull()
    expect(unpackWorld(dug, { size: [24, 16, 24], seed: 7 }, idOf)).toBeNull()
    expect(unpackWorld(dug.replace(/^1;/, '2;'), land(), idOf)).toBeNull()
  })
  test('a block the game does not have any more is left out, and its new blocks move no old one', () => {
    const gone = back(dug, land(), (n) => (n === 'brick' ? undefined : idOf(n)))!
    expect([gone.c[at(3, 4, 4)], gone.c[at(3, 9, 4)]]).toEqual([0, 0])
    const moved = back(dug, land(), (n) => (n === 'brick' ? 77 : idOf(n)))!
    expect(moved.c[at(3, 9, 4)]).toBe(77)
  })
  test('broken text is no world, and never throws', () => {
    const [head, body] = [dug.slice(0, dug.lastIndexOf(';') + 1), dug.slice(dug.lastIndexOf(';') + 1)]
    for (const bad of ['', 'x', ';;;;;', head, `${head}!!!`, `${head}ö`, `${head}________`, `${dug};more`, dug.replace(';x;', ';__proto__;').replace(';y;', ';constructor;').replace(';z;', ';toString;'), dug.replace('brick', 'brick:999'), dug.replace('brick', '%E0%A4%A')]) expect([bad, unpackWorld(bad, land(), idOf)]).toEqual([bad, null])
    for (let i = 0; i < 400; i++) {
      const cut = dug.slice(0, dice(dug.length)), p = dice(body.length), odd = head + body.slice(0, p) + 'Az9_-!'[dice(6)] + body.slice(p + 1)
      for (const t of [cut, odd]) {
        const e = unpackWorld(t, land(), idOf)
        if (e) for (let k = 0; k < e.length; k += 2) expect(e[k]! >= at(0, 1, 0) && e[k]! < cells && e[k + 1]! >= 0 && e[k + 1]! < 65536).toBe(true)
      }
    }
  })
  test('nobody digs a hole through the bottom of the world', () => {
    const w = land()
    w.cells[at(3, 0, 3)] = 0; w.cells[at(3, 1, 3)] = 0
    expect(back(packWorld(w, nameOf), w)!.c[at(3, 0, 3)]).toBe(1)
  })
})
