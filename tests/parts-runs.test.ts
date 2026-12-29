import { expect, test } from 'vitest'
import { compareLook, describe as inWords, differences, onlyShifted, pixels, soundsOff, type Played } from '../scripts/parts-compare'

// How scripts/parts-runs.ts compares a template from before a split with the one after it. Nothing here opens a browser.

const run = (): Played => ({
  score: 900, end: { t: 3.4, score: 900, facts: '{"Place":"1st"}' },
  rows: [1, 2, 3].map((t) => ({ t, score: t * 300, x: t * 1.1, health: null, steps: 1000 + t })),
  moments: [[1.2, 'lead', ''], [2.5, 'race-won', '1']], said: [[0.5, 'banner', 'Go'], [2.5, 'play', 'win']], errors: [],
})
const changed = (fn: (p: Played) => void) => { const p = run(); fn(p); return differences(run(), p) }

test('the same run is the same, also after it was a file', () => {
  expect(differences(run(), run())).toEqual([])
  const p = run(); p.rows[1]!.x = 0.1 + 0.2
  expect(differences(p, JSON.parse(JSON.stringify(p)))).toEqual([])
})

test('it says the first second and the value, and nothing of what follows from it', () => {
  const off = changed((p) => { p.rows[1]!.x = 2.2000000000000006; p.rows[2]!.x = 9; p.rows[2]!.score = 1 })
  expect(off).toEqual([{ t: 2, what: 'x', before: '2.2', now: '2.2000000000000006' }])
  expect(inWords(off)).toEqual(['second 2: x was 2.2, now 2.2000000000000006'])
})

test('a run that is shorter, a value that is gone', () => {
  expect(changed((p) => { p.rows.pop() })[0]).toEqual({ t: 3, what: 'length of the run', before: '3 s', now: '2 s' })
  expect(changed((p) => { delete p.rows[0]!.health })[0]).toEqual({ t: 1, what: 'health', before: 'null', now: 'nothing' })
})

test('moments, words and sounds: what is missing, late or new', () => {
  expect(changed((p) => { p.moments.shift() })[0]).toMatchObject({ t: 1.2, what: 'moment, lead', before: ' at 1.2', now: '1 at 2.5' })
  expect(changed((p) => { p.moments[1]![0] = 2.517 })).toMatchObject([{ t: 2.5, what: 'moment, race-won', before: '1 at 2.5', now: '1 at 2.517' }])
  expect(changed((p) => { p.said.push([3, 'play', 'lose']) })).toMatchObject([{ t: 3, what: 'sound, play', before: 'nothing', now: 'lose at 3' }])
})

test('a sound that is a bit late is fine, one that is gone or a run that went another way is not', () => {
  const noisy = () => { const p = run(); for (let i = 0; i < 40; i++) p.said.push([i / 20, 'play', i % 2 ? 'step' : 'shot 0.5']); return p }
  const ask = (fn: (p: Played) => void) => { const p = noisy(); fn(p); return onlyShifted(differences(noisy(), p), noisy(), p) }
  expect(ask(() => {})).toBe(false)
  expect(ask((p) => { p.said.at(-1)![0] = 9; p.said.splice(5, 1) })).toBe(true)
  expect(ask((p) => { p.said = p.said.filter((s) => s[2] !== 'step') })).toBe(false)
  expect(soundsOff(noisy(), { ...noisy(), said: noisy().said.filter((s) => s[2] !== 'step') })).toEqual(['step 20 times, now 0'])
  expect(ask((p) => { p.said.at(-1)![0] = 9; p.said[0]![2] = 'Stop' })).toBe(false)
  expect(ask((p) => { p.said.at(-1)![0] = 9; p.rows[2]!.x = 0 })).toBe(false)
})

test('the end, the score and errors, and the earliest comes first', () => {
  expect(changed((p) => { p.score = 901; p.end!.score = 901 }).map((d) => d.what)).toEqual(['end, score', 'final score'])
  expect(changed((p) => { p.end = null })).toHaveLength(3)
  expect(changed((p) => { p.errors.push('update: x is not a function') })).toEqual([{ t: null, what: 'errors', before: 'none', now: 'update: x is not a function' }])
  expect(changed((p) => { p.score = 1; p.rows[2]!.score = 1; p.moments[0]![0] = 1.3 }).map((d) => d.t)).toEqual([1.2, 3, null])
  expect(inWords(changed((p) => { for (const k of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) p.rows[0]![k] = 1 })).at(-1)).toBe('and 2 more')
})

test('pictures: a little noise is fine, a missing thing is not', () => {
  const grey = () => new Uint8Array(300 * 100).fill(100), noisy = grey().map((v, i) => v + (i % 40 === 0 ? 1 : 0)), hole = grey().fill(0, 0, 3 * 200)
  const look = { name: 'a', ms: 5, calls: 300, triangles: 1_000_000 }
  expect(compareLook(look, look, pixels(grey(), noisy))).toEqual({ wrong: [], slower: null })
  expect(pixels(grey(), hole)).toEqual({ apart: 2, changed: 0.02 })
  expect(compareLook(look, look, pixels(grey(), hole)).wrong).toHaveLength(1)
  expect(pixels(grey(), new Uint8Array(3)).changed).toBe(1)
  const none = pixels(grey(), grey())
  expect(compareLook(look, { ...look, calls: 302, triangles: 1_009_000, ms: 7 }, none)).toEqual({ wrong: [], slower: null })
  expect(compareLook(look, { ...look, calls: 330, triangles: 900_000 }, none).wrong).toEqual(['draw calls 300, now 330', 'triangles 1000000, now 900000'])
  // Time only warns.
  expect(compareLook(look, { ...look, ms: 12 }, none)).toEqual({ wrong: [], slower: '5.0 ms for a picture, now 12.0 ms' })
})
