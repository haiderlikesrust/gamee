import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

// The plane race as a creator meets it: what is offered, what is said to be impossible, and what is never sold.

Object.assign(process.env, { DATA_DIR: mkdtempSync(path.join(os.tmpdir(), 'ploot-planes-')), AI_MODE: 'demo' })
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { HARD, KINDS, LENGTH, moodFor } = await import('../src/lib/server/ai/ask/bank'), { LOCKS } = await import('../src/lib/server/ai/ask/locks')
const { cannotIn, CAN } = await import('../src/lib/server/ai/ask/can')
const { templateManifest, planFor, templateFromWords } = await import('../src/lib/server/ai/plan')
const { PROMPTS } = await import('../src/lib/server/docs-examples'), { ideas } = await import('../src/lib/server/ideas')
const { TEMPLATES } = await import('../src/lib/types')

const m = templateManifest('planerace'), found = (text: string, line = false) => cannotIn(text, line, 'real', 'planerace').map((f) => f.id).filter((id) => CAN[id].only)

test('one name everywhere, and nothing for sale', async () => {
  expect([m.title, TEMPLATES.planerace.name]).toEqual(['Cape Race', 'Cape Race'])
  const p = await planFor('a realistic plane race', { mayUseModel: false }); expect(p.template).toBe('planerace'); expect(p.economy.items).toEqual([])
})

describe('wishes this race cannot do are named, in the words people use', () => {
  test.each([
    ['a plane race at night', 'plane-sky'], ['race planes in a storm', 'plane-sky'], ['ein Flugzeugrennen bei Regen', 'plane-sky'], ['una carrera de aviones de noche', 'plane-sky'],
    ['a plane race through a city', 'plane-land'], ['air race in the Grand Canyon', 'plane-land'], ['plane racing with five different courses', 'plane-land'], ['plane race over the desert', 'plane-land'],
    ['a race of fighter jets', 'plane-ride'], ['helicopters race through gates', 'plane-ride'], ['paper planes race around the house', 'plane-ride'], ['una carrera de helicopteros', 'plane-ride'],
    ['a plane race with 20 planes', 'plane-field'], ['a plane race of 10 laps', 'plane-field'], ['una carrera con 20 aviones', 'plane-field'],
    ['a plane race with rockets and guns', 'plane-extras'], ['race planes with nitro', 'plane-extras'], ['a plane race with fuel', 'plane-extras'], ['plane racing with points for tricks', 'plane-extras'], ['ein Flugzeugrennen mit Waffen', 'plane-extras'],
    ['a plane race where you upgrade the engine', 'plane-tune'], ['buy a faster plane with the coin', 'plane-tune'], ['choose between many planes', 'plane-tune'],
  ])('%s', (text, id) => { expect(found(text)).toContain(id) })
  test('and what is there is not one of them', () => {
    for (const text of ['a realistic plane race through striped gates along a coast, three laps', 'eight fast planes and six laps in rough air', 'the best 10 pilots of the week share the prize pot', 'plane racing at dusk, smoke trails, loud engines', 'planes fly low over the sea', 'free flight along the mountains', 'choose the colour of your plane', 'race planes wing to wing'])
      expect(found(text), text).toEqual([])
  })
  test('what we say ourselves about it is not one of them', () => {
    const a = askFromWords('a realistic plane race', { template: 'planerace', close: true }, m.moments, m), k = KINDS.planerace; expect(a.kind).toBe('planerace'); expect(a.questions.length).toBeGreaterThan(2)
    for (const [, ...answers] of [k.play, k.end, k.must, k.place, moodFor('real'), HARD, k.long ?? LENGTH]) for (const [text, line] of answers) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const [id, l] of Object.entries(LOCKS)) if (id.startsWith('plane-')) for (const [text, line] of l.ways ?? []) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const e of PROMPTS.filter((x) => x.id === 'planerace')) expect(found(e.prompt), e.prompt).toEqual([])
    const own = ideas(['planerace']).map((i) => i.text); expect(own.length).toBeGreaterThan(3)
    for (const i of own) { expect(found(i), i).toEqual([]); expect(templateFromWords(i).template, i).toBe('planerace') }
  })
  test('the other races keep what they had', () => {
    for (const text of ['a kart race through the desert with nitro and rockets', 'a drift race at night in the rain']) expect(cannotIn(text, false, 'soft', 'racer').filter((f) => CAN[f.id].only), text).toEqual([])
    expect(cannotIn('a realistic race at night', false, 'real', 'motorsport').map((f) => f.id).filter((id) => id.startsWith('plane-'))).toEqual([])
  })
})

test('a dogfight, a helicopter that shoots and a ship in space are not certain to be a plane race', () => {
  for (const text of ['a dogfight between jets', 'helicopter shooting game', 'fly a spaceship through asteroids', 'fighter pilots shoot down bombers', 'tycoon game about an airline']) expect(templateFromWords(text), text).not.toMatchObject({ template: 'planerace', clear: true })
})
