import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

// The boat race as a creator meets it: what is offered, what is said to be impossible, and what is never sold.

Object.assign(process.env, { DATA_DIR: mkdtempSync(path.join(os.tmpdir(), 'ploot-boats-')), AI_MODE: 'demo' })
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { HARD, KINDS, LENGTH, moodFor } = await import('../src/lib/server/ai/ask/bank'), { LOCKS } = await import('../src/lib/server/ai/ask/locks')
const { cannotIn, CAN } = await import('../src/lib/server/ai/ask/can')
const { templateManifest, planFor, templateFromWords } = await import('../src/lib/server/ai/plan')
const { PROMPTS } = await import('../src/lib/server/docs-examples'), { ideas } = await import('../src/lib/server/ideas')
const { TEMPLATES } = await import('../src/lib/types')

const m = templateManifest('boatrace'), found = (text: string, line = false) => cannotIn(text, line, 'real', 'boatrace').map((f) => f.id).filter((id) => CAN[id].only)

test('one name everywhere, and nothing for sale', async () => {
  expect([m.title, TEMPLATES.boatrace.name]).toEqual(['Harbour Run', 'Harbour Run'])
  const p = await planFor('a realistic power boat race', { mayUseModel: false }); expect(p.template).toBe('boatrace'); expect(p.economy.items).toEqual([])
})

describe('wishes this race cannot do are named, in the words people use', () => {
  test.each([
    ['a boat race at night', 'boat-sky'], ['power boats in a storm', 'boat-sky'], ['ein Bootsrennen bei Regen', 'boat-sky'], ['una carrera de lanchas de noche', 'boat-sky'],
    ['a boat race down a river', 'boat-sea'], ['speedboats through the canals of Venice', 'boat-sea'], ['boat racing with five different courses', 'boat-sea'], ['ein Bootsrennen auf dem Fluss', 'boat-sea'],
    ['a jet ski race', 'boat-ride'], ['sailing boats race around buoys', 'boat-ride'], ['pirate ships race around an island', 'boat-ride'], ['un juego de veleros', 'boat-ride'],
    ['a boat race with 20 boats', 'boat-field'], ['a boat race of 10 laps', 'boat-field'], ['una carrera con 20 lanchas', 'boat-field'],
    ['a boat race with rockets and mines', 'boat-extras'], ['speedboats with nitro', 'boat-extras'], ['a boat race where boats sink', 'boat-extras'], ['boat racing with points for tricks', 'boat-extras'], ['ein Bootsrennen mit Waffen', 'boat-extras'],
    ['a boat race where you upgrade the engine', 'boat-tune'], ['buy a faster boat with the coin', 'boat-tune'], ['choose between many boats', 'boat-tune'],
  ])('%s', (text, id) => { expect(found(text)).toContain(id) })
  test('and what is there is not one of them', () => {
    for (const text of ['a realistic power boat race around buoys below high cliffs, three laps', 'eight fast boats and six laps on a rough sea', 'the best 10 drivers of the week share the prize pot', 'boat racing at dusk, big waves, loud engines', 'boats jump off the waves', 'speedboat racing through an arch of rock', 'choose the colour of your boat', 'speed boats race side by side'])
      expect(found(text), text).toEqual([])
  })
  test('what we say ourselves about it is not one of them', () => {
    const a = askFromWords('a realistic power boat race', { template: 'boatrace', close: true }, m.moments, m), k = KINDS.boatrace; expect(a.kind).toBe('boatrace'); expect(a.questions.length).toBeGreaterThan(2)
    for (const [, ...answers] of [k.play, k.end, k.must, k.place, moodFor('real'), HARD, k.long ?? LENGTH]) for (const [text, line] of answers) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const [id, l] of Object.entries(LOCKS)) if (id.startsWith('boat-')) for (const [text, line] of l.ways ?? []) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const e of PROMPTS.filter((x) => x.id === 'boatrace')) expect(found(e.prompt), e.prompt).toEqual([])
    const own = ideas(['boatrace']).map((i) => i.text); expect(own.length).toBeGreaterThan(3)
    for (const i of own) { expect(found(i), i).toEqual([]); expect(templateFromWords(i).template, i).toBe('boatrace') }
  })
  test('the other races keep what they had', () => {
    for (const text of ['a kart race through the desert with nitro and rockets', 'a drift race at night in the rain']) expect(cannotIn(text, false, 'soft', 'racer').filter((f) => CAN[f.id].only), text).toEqual([])
    expect(cannotIn('a realistic race at night', false, 'real', 'motorsport').map((f) => f.id).filter((id) => id.startsWith('boat-'))).toEqual([])
  })
})

test('a fishing game, a sea battle and a ship in space are not a boat race', () => {
  for (const text of ['a calm fishing game on a boat', 'pirates fight on ships with cannons', 'a naval battle with warships', 'row a boat down a river and look at birds']) expect(templateFromWords(text), text).not.toMatchObject({ template: 'boatrace', clear: true })
})
