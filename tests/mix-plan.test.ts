import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import type { TemplateId } from '../src/lib/types'
import { FakeRouter, sandbox } from './builder-helpers'

// A mix in the plan and in the questions: which game it starts from, what a press changes, what is asked, and that an
// ordinary description notices nothing of all this.

const HOME = process.cwd()
const root = sandbox()
rmSync(path.join(root, 'games/templates'), { recursive: true, force: true })
cpSync(path.join(HOME, 'games/templates'), path.join(root, 'games/templates'), { recursive: true })
// Nothing is played here, so empty files are enough for the two other looks.
for (const d of ['public/engine/v1', 'engine-test/v1']) { mkdirSync(path.join(root, d), { recursive: true }); for (const f of ['engine.js', 'engine-real.js', 'engine-blocky.js']) writeFileSync(path.join(root, d, f), '') }
const D = await import('../src/lib/server/db')
const O = await import('../src/lib/server/ai/openrouter')
const { planFor, planIsFree, templateManifest } = await import('../src/lib/server/ai/plan')
const { missingKind } = await import('../src/lib/server/ai/ask/kinds')
const { askFromWords, askedBefore, deskFor, askFor, openTopics } = await import('../src/lib/server/ai/ask')
const { systemPrompt } = await import('../src/lib/server/ai/ask/model')
const { madeHere } = await import('../src/lib/server/ai/ask/can')
const { checkLock, startOf } = await import('../src/lib/server/ai/lock')
const { coverPrompt } = await import('../src/lib/server/ai/cover-prompt')
const { MEET_ID, answer, briefOf, moveOn, openQuestions } = await import('../src/lib/brief')
const { mixLine } = await import('../src/lib/mix')
const { themeFor } = await import('../src/lib/server/ai/flavor')

const router = new FakeRouter()
beforeAll(async () => { await router.start(); O.useFakeOpenRouter(router.url) })
afterAll(() => router.stop())
beforeEach(() => { router.chats = []; router.replies = []; D.run('DELETE FROM plans'); D.run('DELETE FROM asks') })
const KARTS = 'Karts with weapons on them that shoot each other'
const free = { mayUseModel: false }, paid = { mayUseModel: true }

describe('the plan', () => {
  test('it starts from the one that leads, and costs nothing', async () => {
    const plan = await planFor(KARTS, paid)
    expect(plan).toMatchObject({ template: 'racer', fit: 'good', mix: { main: 'racer', second: 'fps', fit: 'well' } })
    expect(plan).not.toHaveProperty('second')
    expect([planIsFree(KARTS), router.chats.length, D.all('SELECT 1 FROM plans').length]).toEqual([true, 0, 0])
    expect(await missingKind(KARTS)).toBeNull()
  })
  test('the other one first, and only the first', async () => {
    const turned = await planFor(KARTS, { ...free, mix: { lead: 'fps' } })
    expect(turned).toMatchObject({ template: 'fps', mix: { main: 'fps', second: 'racer' } })
    expect(turned.dials).toEqual((await planFor('a zombie shooter in a castle', free)).dials)
    const only = await planFor(KARTS, { ...free, mix: { lead: 'racer', only: true } })
    expect(only).toMatchObject({ template: 'racer', mix: { only: true, second: 'fps' } })
    expect(startOf(only)).toEqual({ template: 'racer', close: true, leftOut: 'fps' })
  })
  test('a press that belonged to other words does nothing', async () => {
    const plan = await planFor('a zombie shooter in a castle', { ...free, mix: { lead: 'racer', only: true } })
    expect(plan.template).toBe('fps')
    expect(plan).not.toHaveProperty('mix')
  })
  test('a base they chose: one of the two leads, a third one is as before', async () => {
    expect(await planFor(KARTS, { ...free, start: 'fps' })).toMatchObject({ template: 'fps', chosen: true, mix: { main: 'fps', second: 'racer' } })
    const third = await planFor(KARTS, { ...free, start: 'runner' })
    expect(third).toMatchObject({ template: 'runner', chosen: true })
    expect(third).not.toHaveProperty('mix')
  })
})

describe('when a model is asked anyway', () => {
  const VAGUE = 'something wild with my uncle and his boat of dreams'
  const shop = (second?: string) => JSON.stringify({
    template: 'racer', fit: 'good', ...(second && { second }),
    items: ['a', 'b', 'c', 'd'].map((id, i) => ({ id: `item-${id}`, name: `Oar ${id}`, description: 'It helps on the water.', price: 50_000 * (i + 1), kind: 'unlock', effect: { key: 'speed', value: 1.05 } })),
    tiers: [0, 250_000, 2_500_000].map((minHold, i) => ({ id: `t${i}`, name: `Crew ${i}`, minHold, perks: { scoreMultiplier: 1 + i / 10, extraLives: 0, discount: 0, unlocks: [] } })),
  })
  test('its second is kept, and nobody pays twice', async () => {
    router.replies = [router.tools([], { text: shop('puzzle'), cost: 0.0004 })]
    expect(await planFor(VAGUE, paid)).toMatchObject({ template: 'racer', mix: { main: 'racer', second: 'puzzle' } })
    expect(await planFor(VAGUE, paid)).toMatchObject({ mix: { second: 'puzzle' } })
    const turned = await planFor(VAGUE, { ...free, mix: { lead: 'puzzle' } })
    expect(turned).toMatchObject({ template: 'puzzle', mix: { main: 'puzzle', second: 'racer' } })
    expect(turned.economy.items.map((i) => i.name)).not.toContain('Oar a')
    expect(router.chats).toHaveLength(1)
    expect(D.get('SELECT template, second FROM plans')).toEqual({ template: 'racer', second: 'puzzle' })
  })
  test.each([undefined, 'none', 'racer', 'farm', 'football'])('no usable second (%s) is one game, and no second round', async (second) => {
    router.replies = [router.tools([], { text: shop(second), cost: 0.0004 })]
    const plan = await planFor(VAGUE, paid)
    expect(plan.template).toBe('racer')
    expect(plan).not.toHaveProperty('mix')
    expect(router.chats).toHaveLength(1)
  })
})

describe('against the word of the creator', () => {
  const answer = (template: string, second: string) => JSON.stringify({
    template, fit: 'good', second,
    items: ['a', 'b', 'c', 'd'].map((id, i) => ({ id: `item-${id}`, name: `Oar ${id}`, description: 'It helps.', price: 50_000 * (i + 1), kind: 'unlock', effect: { key: 'speed', value: 1.05 } })),
    tiers: [0, 250_000, 2_500_000].map((minHold, i) => ({ id: `t${i}`, name: `Crew ${i}`, minHold, perks: { scoreMultiplier: 1 + i / 10, extraLives: 0, discount: 0, unlocks: [] } })),
  })
  test('what is ruled out is no second game, whoever says so: the words, a press or a model', async () => {
    const NO = "racing game. don't add guns"
    router.replies = [router.tools([], { text: answer('racer', 'fps'), cost: 0.0004 })]
    for (const o of [paid, { ...free, mix: { lead: 'fps' as const } }, { ...free, start: 'racer' as const }]) {
      const plan = await planFor(NO, o)
      expect(plan.template).toBe('racer')
      expect(plan).not.toHaveProperty('mix')
    }
  })
  test('a clear text about one game asks nobody, also when it names a second one as a theme', async () => {
    expect(planIsFree('trading card game about football stars, build your deck')).toBe(true)
    expect(await planFor('trading card game about football stars, build your deck', paid)).toMatchObject({ template: 'cards', fit: 'good' })
    expect(router.chats).toHaveLength(0)
  })
})

describe('the questions', () => {
  const read = async (prompt: string, mix?: { lead: TemplateId; only?: boolean }) => { const plan = await planFor(prompt, { ...free, mix }), m = templateManifest(plan.template); return askFromWords(prompt, startOf(plan), m.moments, madeHere(m)) }
  test('they are about both, and none could take one half out again', async () => {
    const ask = await read('a racing game with parts of a shooter')
    expect(ask.kind).toBe('racer')
    expect(ask.understood).toMatch(/^Racing game with parts of the shooter\./)
    expect(ask.questions[0]).toMatchObject({ id: MEET_ID, text: 'How do the two games come together?' })
    expect(JSON.stringify(ask.questions)).not.toMatch(/Fights and weapons|What do players drive|What is a race about/)
  })
  test('how they meet is not asked when the text says it', async () => {
    for (const p of [KARTS, 'A sword fighting game with puzzle rooms between the fights']) expect([p, (await read(p)).questions.map((q) => q.id)]).toEqual([p, expect.not.arrayContaining([MEET_ID])])
  })
  test('a ball game with fights is not asked whether it may have weapons', async () => {
    expect(JSON.stringify((await read('football match with sword fights')).questions)).not.toContain('Fights and weapons')
  })
  test('the answer about the two goes when only one is left', async () => {
    const p = 'a racing game with parts of a shooter', first = await read(p)
    const t = answer(moveOn(null, p, first), { question: first.questions[0]!, pick: 'a2' })
    expect(briefOf(t).must.map((m) => m.text).join()).toContain('a stretch of the shooter')
    const only = moveOn(t, p, await read(p, { lead: 'racer', only: true }), 'racer only')
    expect(JSON.stringify(briefOf(only))).not.toContain('a stretch of the shooter')
    expect(openQuestions(only).some((q) => q.id === MEET_ID)).toBe(false)
  })
  test('the model hears that it is settled, and an ordinary description sends the same words as before', async () => {
    const say = async (prompt: string, mix?: { lead: TemplateId; only?: boolean }) => { const plan = await planFor(prompt, { ...free, mix }), m = templateManifest(plan.template), d = deskFor(prompt, startOf(plan), m.moments, madeHere(m)); return systemPrompt(d, openTopics(d)) }
    expect(await say(KARTS)).toContain('The description mixes two games, and that is settled: Racing game with parts of the shooter.')
    expect(await say(KARTS, { lead: 'racer', only: true })).toContain('also speaks of the shooter, and the creator has decided that this half stays out')
    expect(await say('a zombie shooter in a castle')).not.toMatch(/mixes two|stays out\./)
  })
  test('what a model said about a mix is known to the lock, whichever of the two leads', async () => {
    router.replies = [router.tools([], { text: '{}', cost: 0.0004 }), router.tools([], { text: '{}', cost: 0.0004 })]
    await askFor(KARTS, startOf(await planFor(KARTS, free)), { mayUseModel: true })
    expect(askedBefore(KARTS)).toHaveLength(1)
    expect(askedBefore('a zombie shooter in a castle')).toHaveLength(0)
  })
})

test('who leaves one out has said so to the AI, because the description still speaks of it', async () => {
  const draft = { prompt: KARTS, brief: undefined }
  const lock = async (mix?: { lead: TemplateId; only?: boolean }) => { router.replies = Array.from({ length: 4 }, () => router.tools([], { text: '{}', cost: 0 })); return checkLock(draft, await planFor(KARTS, { ...free, mix }), 'w') }
  expect((await lock({ lead: 'racer', only: true }))?.never).toEqual(['Parts of the shooter.'])
  expect(await lock()).toBeUndefined()
})

test('an impossible wish in a mix still stops the launch', async () => {
  const prompt = `${KARTS}. Every player pays 5 dollars to enter and the winner takes all of it`
  router.replies = Array.from({ length: 4 }, () => router.tools([], { text: '{}', cost: 0 }))
  await expect(checkLock({ prompt }, await planFor(prompt, free), 'w')).rejects.toMatchObject({ status: 409 })
})

describe('the picture', () => {
  const brief = { name: 'Cannon karts', description: '', prompt: KARTS, template: 'racer' as const, look: 'soft' as const, theme: themeFor(KARTS, 'x', undefined), seed: 'x', hasReference: false }
  test('shows both halves, and only of a mix', () => {
    const both = coverPrompt({ ...brief, second: 'fps' }), one = coverPrompt(brief)
    expect(both).toContain('its other half has to be seen in the same picture')
    expect(both).toContain('through the eyes of a fighter')
    expect(one).not.toContain('other half')
    expect(both.replace(/ This game is a mix.*?never a picture in two parts\./, '')).toBe(one)
  })
  test('the line of every mix is one sentence', () => { expect(mixLine({ main: 'racer', second: 'fps' })).toBe('Racing game with parts of the shooter') })
})
