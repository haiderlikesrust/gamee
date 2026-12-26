import { expect, test } from 'vitest'
import { foundKey, GROW, growWaits, harmed, heavier, isFull, linesGone, lostInARow, unreached, type GrowFacts, type Weight, type World } from '../src/lib/grow'
import type { Manifest } from '../src/lib/types'

// What a part that the AI thought of by itself may do to a game that works, and when the next one begins.

const manifest = {
  engine: 1, template: 'fps', title: 'Frost Line', tagline: 'Hold it.', controls: [{ keys: 'WASD', action: 'Move' }], scoring: { label: 'Points', maxPerSecond: 100, maxPerRun: 5000 },
  theme: { primary: '#336699' }, params: { speed: 3, waves: 6 }, moments: [{ key: 'won', label: 'somebody wins' }], dials: [{ key: 'speed', label: 'Speed', min: 1, max: 5, step: 1 }], rooms: [{ way: 'team', most: 4, line: 'Together.' }],
} as unknown as Manifest
const lines = (n: number, word = 'line') => Array.from({ length: n }, (_, i) => `const ${word}${i} = ${i} * 2`).join('\n')
const before: World = { manifest, code: { 'main.js': lines(300), 'level.js': lines(700, 'wall') }, files: ['main.js', 'level.js', 'manifest.json', 'assets/logo.webp'] }
const after = (m: Partial<Manifest> = {}, code: Record<string, string> = {}, files = [...before.files, 'canyon.js']): World => ({ manifest: { ...manifest, ...m }, code: { ...before.code, 'canyon.js': lines(200, 'ice'), ...code }, files })

test('a part that only adds is fine, with new numbers, a new moment and a few lines to connect it', () => {
  expect(harmed(before, before)).toEqual([])
  expect(harmed(before, after({ params: { ...manifest.params, canyonFoes: 3 }, moments: [...manifest.moments, { key: 'found-abc', label: 'somebody finds the canyon' }] }, { 'main.js': `import './canyon.js'\n${lines(300).replace('const line7 = 7 * 2', 'const line7 = canyon(7)')}` }))).toEqual([])
  // Moving a line is not losing it.
  expect(linesGone({ a: 'one two\nthree four' }, { b: 'three four\none two\nnew line' })).toEqual({ gone: 0, of: 2 })
  expect(linesGone({ a: 'same line\nsame line' }, { a: 'same line' })).toEqual({ gone: 1, of: 2 })
})

test('nothing that is there may go or change', () => {
  const says = (w: World) => harmed(before, w).join(' ')
  expect(says(after({}, {}, ['main.js', 'manifest.json', 'canyon.js', 'assets/logo.webp']))).toContain('These files are gone: level.js')
  expect(says(after({}, { 'level.js': lines(100, 'wall') }))).toMatch(/600 lines of the game as it was are changed or gone, and 60 may be/)
  for (const [what, m] of [
    ['The name', { title: 'Other' }], ['The controls', { controls: [] }], ['The scoring limits', { scoring: { label: 'Points', maxPerSecond: 101, maxPerRun: 5000 } }], ['The theme', { theme: { primary: '#000000' } }], ['The ways to play together', { rooms: undefined }],
  ] as [string, Partial<Manifest>][]) expect(says(after(m)), what).toContain(`${what} in manifest.json must stay as before.`)
  expect(says(after({ params: { speed: 4, waves: 6 } }))).toContain('These params have other values than before: speed.')
  expect(says(after({ params: { speed: 3 } }))).toContain('waves')
  expect(says(after({ moments: [{ key: 'found-abc', label: 'x' }] } as never))).toContain('These moments must stay as they were: won.')
  expect(says(after({ dials: [] }))).toContain('These dials must stay as they were: speed.')
})

test('a world stops growing before a repair has no room any more', () => {
  expect(harmed(before, after({}, {}, [...before.files, ...Array.from({ length: 33 }, (_, i) => `f${i}.js`)])).join(' ')).toContain('may bring it to 36')
  expect(harmed(before, after({}, { 'canyon.js': 'x'.repeat(GROW.bytes) })).join(' ')).toContain('KB now')
  expect([isFull(20, 100_000), isFull(35, 100_000), isFull(20, GROW.bytes - 1000)]).toEqual([false, true, true])
})

const w: Weight = { drawCalls: 100, triangles: 300_000, code: 60, cost: 20, moments: [] }
test('it may get a little heavier, never too heavy', () => {
  expect(heavier(w, w)).toBeNull()
  expect(heavier(w, { ...w, triangles: 450_000, drawCalls: 160, code: 100, cost: 40 })).toBeNull()
  expect(heavier(w, { ...w, triangles: 700_000 })).toContain('700,000 triangles in one picture, before it were 300,000')
  expect(heavier(w, { ...w, drawCalls: 220 })).toContain('220 draw calls')
  expect(heavier(w, { ...w, code: 200 })).toContain('200 ms for one second')
  // A game that is heavy already does not get heavier at all, and one that is above the limit stays playable.
  expect(heavier({ ...w, triangles: 1_450_000 }, { ...w, triangles: 1_600_000 })).toContain('too heavy')
  expect(heavier({ ...w, triangles: 1_600_000 }, { ...w, triangles: 1_610_000 })).toBeNull()
  // A machine with a graphics card says nothing about processor time.
  expect(heavier({ ...w, code: null, cost: null }, w)).toBeNull()
})

test('our test player has to come to the new part', () => {
  const key = foundKey('c-abc'), told = { ...manifest, moments: [...manifest.moments, { key, label: 'somebody finds the canyon' }] } as Manifest
  expect(key).toBe('found-abc')
  expect(unreached(key, manifest, { moments: [key] }, manifest)).toContain('manifest.moments has no "found-abc"')
  expect(unreached(key, told, { moments: ['won'] }, manifest)).toContain('never came to the new part')
  expect(unreached(key, told, { moments: ['won', key] }, manifest)).toBeNull()
})

const NOW = 100 * 86_400_000, ready: GrowFacts = { on: true, busy: false, bugs: false, full: false, available: 20_000_000, runs: 50, last: 0, lost: 0, thoughtAt: 0, now: NOW }
test('it begins only when nothing is open, people play, and a repair stays paid for', () => {
  const why = (f: Partial<GrowFacts>) => growWaits({ ...ready, ...f })?.why ?? 'go'
  expect(why({})).toBe('go')
  expect([why({ on: false }), why({ busy: true }), why({ full: true }), why({ bugs: true }), why({ daily: 1_000_000 })]).toEqual(['off', 'plan', 'full', 'bugs', 'limit'])
  expect(growWaits({ ...ready, available: 9_000_000 })).toEqual({ why: 'money', missing: 400_000 })
  expect(growWaits({ ...ready, runs: 4 })).toEqual({ why: 'players', missing: 6 })
  expect(growWaits({ ...ready, last: NOW - 3_600_000 })).toEqual({ why: 'time', until: NOW - 3_600_000 + GROW.every })
  expect(why({ thoughtAt: NOW - 3_600_000 })).toBe('time')
  expect([why({ lost: 1 }), why({ lost: 2, last: NOW - GROW.every }), why({ lost: 2, last: NOW - GROW.rest }), why({ lost: 3 })]).toEqual(['go', 'rest', 'go', 'stopped'])
  expect([lostInARow([]), lostInARow(['failed', 'down', 'live', 'failed']), lostInARow(['live', 'failed']), lostInARow(['failed', 'no', 'failed'])]).toEqual([0, 2, 0, 2])
})
