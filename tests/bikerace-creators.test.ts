import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

// The motorbike race as a creator meets it: what is offered, what is said to be impossible, and what is never sold.

Object.assign(process.env, { DATA_DIR: mkdtempSync(path.join(os.tmpdir(), 'ploot-bikes-')), AI_MODE: 'demo' })
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { HARD, KINDS, LENGTH, moodFor } = await import('../src/lib/server/ai/ask/bank'), { LOCKS } = await import('../src/lib/server/ai/ask/locks')
const { cannotIn, CAN } = await import('../src/lib/server/ai/ask/can')
const { templateManifest, planFor, templateFromWords } = await import('../src/lib/server/ai/plan')
const { PROMPTS } = await import('../src/lib/server/docs-examples'), { ideas } = await import('../src/lib/server/ideas')
const { TEMPLATES } = await import('../src/lib/types')

const m = templateManifest('bikerace'), found = (text: string, line = false) => cannotIn(text, line, 'real', 'bikerace').map((f) => f.id).filter((id) => CAN[id].only)

test('one name everywhere, and nothing for sale', async () => {
  expect([m.title, TEMPLATES.bikerace.name]).toEqual(['Knee Down', 'Knee Down'])
  const p = await planFor('a realistic motorbike race', { mayUseModel: false }); expect(p.template).toBe('bikerace'); expect(p.economy.items).toEqual([])
})

describe('wishes this race cannot do are named, in the words people use', () => {
  test.each([
    ['a motorbike race at night', 'race-sky'], ['superbikes in the rain', 'race-sky'], ['ein Motorradrennen bei Regen', 'race-sky'], ['una carrera de motos de noche', 'race-sky'],
    ['motorbike racing through the desert', 'race-road'], ['a superbike race in Tokyo', 'race-road'], ['motorcycle racing with five different tracks', 'race-road'],
    ['a dirt bike race', 'bike-ride'], ['motocross with jumps', 'bike-ride'], ['a race of scooters', 'bike-ride'], ['motorbikes against cars', 'bike-ride'], ['una carrera de bicicletas', 'bike-ride'],
    ['a motorbike race with 20 riders', 'bike-field'], ['a motorbike race of 10 laps', 'bike-field'], ['una carrera con 20 motos', 'bike-field'],
    ['a motorbike race with guns', 'bike-extras'], ['superbikes with nitro', 'bike-extras'], ['a motorbike race with points for wheelies', 'bike-extras'], ['kick the other riders off the road', 'bike-extras'], ['ein Motorradrennen mit Waffen', 'bike-extras'],
    ['a motorbike race where you upgrade the engine', 'bike-tune'], ['buy a faster bike with the coin', 'bike-tune'], ['choose between many bikes', 'bike-tune'],
  ])('%s', (text, id) => { expect(found(text)).toContain(id) })
  test('and what is there is not one of them', () => {
    for (const text of ['a realistic motorbike race on a coast road above the sea, two laps', 'eight superbikes and five laps past high cliffs', 'the best 10 riders of the week share the prize pot', 'motorbike racing at dusk, loud engines, knee on the ground', 'a small wheelie out of every bend', 'superbikes race through a tunnel and over a bridge', 'choose the colour of your bike', 'motorbikes race side by side', 'riders fall and get up again'])
      expect(found(text), text).toEqual([])
  })
  test('what we say ourselves about it is not one of them', () => {
    const a = askFromWords('a realistic motorbike race', { template: 'bikerace', close: true }, m.moments, m), k = KINDS.bikerace; expect(a.kind).toBe('bikerace'); expect(a.questions.length).toBeGreaterThan(2)
    for (const [, ...answers] of [k.play, k.end, k.must, k.place, moodFor('real'), HARD, k.long ?? LENGTH]) for (const [text, line] of answers) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const [id, l] of Object.entries(LOCKS)) if (id.startsWith('bike-')) for (const [text, line] of l.ways ?? []) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const e of PROMPTS.filter((x) => x.id === 'bikerace')) expect(found(e.prompt), e.prompt).toEqual([])
    const own = ideas(['bikerace']).map((i) => i.text); expect(own.length).toBeGreaterThan(3)
    for (const i of own) { expect(found(i), i).toEqual([]); expect(templateFromWords(i).template, i).toBe('bikerace') }
  })
  test('the other races keep what they had', () => {
    expect(cannotIn('a realistic race at night', false, 'real', 'motorsport').map((f) => f.id)).toContain('race-sky')
    for (const template of ['motorsport', 'boatrace'] as const) expect(cannotIn('a realistic race with points for wheelies', false, 'real', template).map((f) => f.id).filter((id) => id.startsWith('bike-'))).toEqual([])
  })
})

test('dirt bikes, tricks and bicycles stay with the other racing game', () => {
  for (const text of ['motocross over muddy hills', 'motorbike stunts over burning cars', 'a bicycle race through a village', 'hover bikes race through a sleeping city']) expect(templateFromWords(text).template, text).toBe('racer')
})
