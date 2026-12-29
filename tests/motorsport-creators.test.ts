import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { answer, briefOf, isLock, moveOn, questionsOf, type Ask, type Given, type Question, type Talk } from '../src/lib/brief'
import { openIn } from '../src/lib/lock'

// The race as a creator meets it: what is offered, what is said to be impossible, and what is never sold.

Object.assign(process.env, { DATA_DIR: mkdtempSync(path.join(os.tmpdir(), 'ploot-race-')), AI_MODE: 'demo', PLOOT_TEST_GAMES: 'motorsport' })
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { HARD, KINDS, LENGTH, moodFor } = await import('../src/lib/server/ai/ask/bank'), { LOCKS } = await import('../src/lib/server/ai/ask/locks')
const { askWithLocks, openLines } = await import('../src/lib/server/ai/lock')
const { cannotIn, cannotSay, CAN, madeHere } = await import('../src/lib/server/ai/ask/can')
const { templateManifest, planFor } = await import('../src/lib/server/ai/plan')
const { checkBaseFit } = await import('../src/lib/server/creator')
const { blankEconomy, describeRule } = await import('../src/lib/rules')
const { onlyFingers } = await import('../src/components/computer-only')
const { settingsSchema, TEMPLATES } = await import('../src/lib/types')
const { ruleNotInGame } = await import('../src/lib/rules')

const m = templateManifest('motorsport'), found = (text: string, line = false) => cannotIn(text, line, 'real', 'motorsport').map((f) => f.id).filter((id) => CAN[id].only)

test('one name everywhere, and a race pays what the limits allow', () => {
  expect([m.title, TEMPLATES.motorsport.name]).toEqual(['Coast Lap', 'Coast Lap'])
  expect(m.scoring).toMatchObject({ label: 'Points', maxPerSecond: 120, maxPerRun: 66000 })
})

describe('wishes this race cannot do are named, in the words people use', () => {
  test.each([
    ['a realistic car race at night', 'race-sky'], ['a realistic car race in the rain', 'race-sky'], ['realistic racing with changing weather', 'race-sky'], ['ein realistisches Autorennen bei Regen', 'race-sky'], ['una carrera realista de noche con lluvia', 'race-sky'],
    ['a realistic car race through the desert', 'race-road'], ['realistic racing in Monaco', 'race-road'], ['a realistic race with five different tracks', 'race-road'], ['ein realistisches Rennen durch die Stadt', 'race-road'], ['una carrera realista por la ciudad', 'race-road'],
    ['a realistic motorbike race', 'race-ride'], ['realistic racing with trucks', 'race-ride'], ['a realistic race where you drive boats', 'race-ride'], ['ein realistisches Motorradrennen, jeder faehrt ein Motorrad', 'race-ride'], ['una carrera realista de motos', 'race-ride'],
    ['a realistic car race with damage', 'race-damage'], ['a realistic race with pit stops and fuel', 'race-damage'], ['ein realistisches Autorennen mit Boxenstopp', 'race-damage'], ['una carrera realista con paradas en boxes', 'race-damage'],
    ['a realistic race with 20 cars', 'race-field'], ['a realistic race of 50 laps', 'race-field'], ['ein realistisches Rennen mit 20 Autos', 'race-field'], ['una carrera realista con 20 coches', 'race-field'],
    ['a realistic car race with nitro', 'race-arms'], ['a realistic race with guns', 'race-arms'], ['a realistic race, points for drifting', 'race-arms'], ['ein realistisches Autorennen mit Waffen', 'race-arms'],
    ['a realistic race where you upgrade the engine', 'race-tune'], ['a realistic race with a garage', 'race-tune'], ['a realistic race where you unlock faster cars', 'race-tune'], ['ein realistisches Autorennen mit Tuning', 'race-tune'], ['una carrera realista para mejorar el coche', 'race-tune'],
  ])('%s', (text, id) => { expect(found(text)).toContain(id) })

  test('and what is there is not one of them', () => {
    for (const text of ['a realistic car race on a coast road', 'a super realistic racing game on a road by the sea at dusk, real physics, everybody starts at the red lights', 'a race with eight cars and five laps', 'the best 10 drivers of the week share the prize pot', 'realistic racing over a bridge and through a tunnel', 'race against your friends, first over the line wins 5000 coins', 'my car is gold and has my own number', 'choose your car colour', 'three laps, seven computers, hard bends', 'every race won pays 500 coins', 'the first 100 players get a badge', 'a race lasts 5 minutes'])
      expect(found(text), text).toEqual([])
  })
  test('what we say ourselves about them is not one of them', () => {
    for (const [id, c] of Object.entries(CAN)) if (c.only) expect(c.says.length, id).toBeGreaterThan(40)
    const a = askFromWords('a realistic car race on a coast road', { template: 'motorsport', close: true }, m.moments, m)
    expect(a.kind).toBe('motorsport')
    expect(a.questions.length).toBeGreaterThan(2)
    const k = KINDS.motorsport
    for (const [, ...answers] of [k.play, k.end, k.must, k.place, moodFor('real'), HARD, k.long ?? LENGTH]) for (const [text, line] of answers) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const [id, l] of Object.entries(LOCKS)) if (id.startsWith('race-')) for (const [text, line] of l.ways ?? []) expect(found(`${text}. ${line}`, true), line).toEqual([])
  })
  test('other games keep all of it', () => {
    for (const text of ['a drift race at night in the rain', 'a kart race through the desert with nitro and rockets', 'motorbikes with damage', 'twenty racers']) expect(cannotIn(text, false, 'soft', 'racer').filter((f) => CAN[f.id].only), text).toEqual([])
  })
})

describe('the way out of a wish that cannot be', () => {
  const START = { template: 'motorsport', close: true, chosen: true } as const
  const settle = (a: Ask, how: (q: Question) => Omit<Given, 'question'>) => { let t: Talk = { ...moveOn(null, 'x', a), start: 'motorsport' }; for (const q of questionsOf(t).filter(isLock)) t = answer(t, { question: q, ...how(q) }); return t }
  test.each(['a realistic car race at night', 'a realistic race with 20 cars, pit stops and nitro', 'realistic motorbikes racing through Tokyo in the rain, with a garage'])('%s', async (text) => {
    const a = await askWithLocks(text, START, { mayUseModel: false }), made = madeHere(templateManifest('motorsport'))
    expect(openIn(a, { start: 'motorsport' }).length).toBeGreaterThan(0)
    for (const how of [(q: Question) => ({ pick: q.answers[0]!.id }), () => ({ you: true }), () => ({ meant: true })] as ((q: Question) => Omit<Given, 'question'>)[]) {
      const brief = briefOf(settle(a, how))
      expect(openIn(a, { start: 'motorsport', not: brief.not })).toEqual([])
      expect(openLines(brief, undefined, text, made)).toEqual([])
    }
  })
  test('a race on a coast road can be launched at once', async () => { expect(openIn(await askWithLocks('a realistic car race on a coast road', START, { mayUseModel: false }), { start: 'motorsport' })).toEqual([]) })
  test('and the same words are fine for a game that can do them', async () => { expect(openIn(await askWithLocks('a drift race at night in the rain with nitro', { template: 'racer', close: true }, { mayUseModel: false }), {})).toEqual([]) })
  test('a line of the brief about the night is named, for this game alone', () => {
    expect(cannotSay('The race is at night.', 'real', [], 'motorsport')?.id).toBe('race-sky')
    expect(cannotSay('The race is at night.', 'soft', [], 'racer')).toBeNull()
  })
})

describe('what a creator gets', () => {
  test('the plan starts from the race, sells nothing, promises no extra lives, and its rules can come true', async () => {
    const plan = await planFor('a realistic car race on a coast road', { mayUseModel: false })
    expect(plan.template).toBe('motorsport')
    const { items, tiers, groups, rules } = plan.economy
    expect(items).toEqual([])
    expect([...tiers, ...groups].map((t) => [t.perks.extraLives, t.perks.discount])).toEqual([...tiers, ...groups].map(() => [0, 0]))
    expect(tiers.at(-1)!.perks.unlocks).toEqual(['gold'])
    expect(rules).toHaveLength(3)
    for (const r of rules) expect(ruleNotInGame(r, m.without), describeRule(r, { symbol: 'FOX', economy: plan.economy, moments: m.moments })).toBeNull()
    expect(rules[0]!.when).toMatchObject({ on: 'moment', key: 'race-won' })
  })
  test('the server takes neither an item nor a limit of minutes', () => {
    const item = { id: 'x', name: 'Turbo', description: '', price: 1000, kind: 'unlock' as const, effect: { key: 'speed' as const, value: 1.1 } }, economy = { ...blankEconomy(), items: [item] }, settings = { ...settingsSchema.parse({}), minutes: 2 as const }
    expect(() => checkBaseFit('motorsport', { economy })).toThrow('sells nothing yet')
    expect(() => checkBaseFit('motorsport', { settings })).toThrow('ends by itself')
    expect(() => checkBaseFit('motorsport', { economy, settings }, { economy, settings })).not.toThrow()
    expect(() => checkBaseFit('racer', { economy, settings })).not.toThrow()
  })
})

test('only fingers: phones and tablets, never a laptop with a touch screen', () => {
  const at = (userAgent: string, maxTouchPoints: number, fine: boolean) => onlyFingers({ userAgent, maxTouchPoints }, fine)
  expect(at('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', 5, false)).toBe(true)
  expect(at('Mozilla/5.0 (Linux; Android 16; SM-S938B)', 5, true)).toBe(true)
  expect(at('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5, false)).toBe(true)
  expect(at('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10, false)).toBe(true)
  expect(at('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10, true)).toBe(false)
  expect(at('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0, true)).toBe(false)
  expect(at('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0, false)).toBe(false)
})
