import { describe, expect, test } from 'vitest'
import { answer, briefOf, briefSchema, counts, givenTo, linesOf, moveOn, notesOf, offersOf, openQuestions, questionsOf, readTalk, settleSteps, stepFor, type Given, type Talk } from '../src/lib/brief'
import { offeredContest } from '../src/components/rules/contests'
import type { Moment, TemplateId } from '../src/lib/types'

process.env.AI_MODE ??= 'demo'
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { CAN } = await import('../src/lib/server/ai/ask/can')

const MOMENTS: Moment[] = [{ key: 'boss-beaten', label: 'a boss is beaten' }]
const OWNER = 'make me a multiplayer cod like pvp game and last one to survive wins fee pot'
const ask = (prompt: string, base: TemplateId = 'fps') => askFromWords(prompt, { template: base, close: true }, MOMENTS)
const talk = (prompt: string, base?: TemplateId): Talk => moveOn(null, prompt, ask(prompt, base))
const by = (t: Talk, id: string) => questionsOf(t).find((q) => q.id === id)!
const pick = (t: Talk, id: string, text?: string): Given => { const q = by(t, id); return { question: q, pick: (text ? q.answers.find((a) => a.text === text) : q.answers[0])!.id } }

describe('the conversation', () => {
  test("the owner's example from the first question to the brief", () => {
    let t = talk(OWNER)
    expect(counts(t)).toBe(false)
    expect(openQuestions(t)[0]!.id).toBe('together')
    t = answer(t, pick(t, 'together', 'Yes, against the computer'))
    t = answer(t, pick(t, 'coins', 'The best one of every day'))
    t = answer(t, { question: by(t, 'must'), own: 'the area gets smaller all the time' })
    t = answer(t, { question: by(t, 'place'), you: true })
    t = answer(t, pick(t, 'mood'))
    expect(openQuestions(t)).toEqual([])
    const b = briefOf(t)
    expect(briefSchema.parse(b)).toEqual(b)
    expect(b.game).toBe('A first-person shooter. The last one standing wins.')
    expect(b.must.map((m) => m.text)).toContain('The player is up against fighters run by the computer.')
    expect(b.must.map((m) => m.text)).toContain('The area gets smaller all the time.')
    // Money is for step 3, and is never written into what gets built.
    expect(JSON.stringify([b.game, b.must, b.never])).not.toMatch(/coin|pot|prize|\bday\b/i)
    expect(offersOf(t)).toEqual({ offers: [{ kind: 'contest', every: 'day', winners: 1, name: 'Best of the day' }], rules: [] })
    expect(b.not).toEqual([
      { wish: 'multiplayer', id: 'together', how: 'instead', instead: 'The player is up against fighters run by the computer.' },
      { wish: 'wins fee pot', id: 'pot', how: 'instead', instead: 'The best one of every day.' }, { wish: 'cod', id: 'brands' },
    ])
    expect(notesOf(t).map((n) => n.says)).toEqual([CAN.together.says, CAN.pot.says, CAN.brands.says])
  })

  test('another answer brings its own follow-up and takes the old one away', () => {
    let t = talk(OWNER)
    t = answer(t, pick(t, 'together', 'No, the player is alone'))
    t = answer(t, pick(t, 'alone'))
    expect(givenTo(t, 'alone')).toBeTruthy()
    t = answer(t, pick(t, 'together', 'Yes, against the computer'))
    expect(givenTo(t, 'alone')).toBeUndefined()
    expect(questionsOf(t).map((q) => q.id)).not.toContain('alone')
  })

  test('a changed description keeps what still fits', () => {
    let t = talk('a shooter')
    for (const id of ['play', 'end', 'coins', 'must', 'place']) t = answer(t, id === 'must' ? { question: by(t, id), own: 'a robot dog helps you' } : pick(t, id))
    // The place stands in the description now, so the answer about it does not count any more. All others stay.
    const next = moveOn(t, 'a shooter in an old mall', ask('a shooter in an old mall'))
    expect(next.given.map((g) => g.question.id).toSorted()).toEqual(['coins', 'end', 'must', 'play'])
    expect(givenTo(next, 'must')!.own).toBe('a robot dog helps you')
    expect(linesOf(next).map((l) => l.text)).toContain('A robot dog helps you.')
    // Another kind of game: what was tapped for a shooter is gone, own words that still have a question stay.
    const other = moveOn(t, 'a farm', ask('a farm', 'farm'))
    expect(other.given.filter((g) => g.pick && ['play', 'end', 'place'].includes(g.question.id))).toEqual([])
    expect(other.given.map((g) => g.question.id)).toContain('coins')
    // The wish that could not be done is gone, and so is the question about it.
    const o = answer(talk(OWNER), pick(talk(OWNER), 'together'))
    expect(moveOn(o, 'a shooter where the last one wins', ask('a shooter where the last one wins')).given).toEqual([])
  })

  test('never more than five questions and two that follow, also when answers were kept', () => {
    let t = talk('a shooter')
    for (const q of questionsOf(t)) t = answer(t, { question: q, you: true })
    for (const say of ['a shooter, scary', 'a shooter in a mall', 'a shooter with friends', OWNER, 'a racer']) {
      t = moveOn(t, say, ask(say, say === 'a racer' ? 'racer' : 'fps'))
      expect(questionsOf(t).filter((q) => !q.after).length).toBeLessThanOrEqual(5)
      expect(questionsOf(t).filter((q) => q.after).length).toBeLessThanOrEqual(2)
      expect(new Set(questionsOf(t).map((q) => q.id)).size).toBe(questionsOf(t).length)
    }
  })

  test('skipping is not an answer, and nothing is lost by it', () => {
    let t = { ...talk(OWNER), skipped: true }
    expect(counts(t)).toBe(false)
    t = answer({ ...t, skipped: false }, pick(t, 'place'))
    t = { ...t, skipped: true }
    expect(counts(t)).toBe(true)
    expect(briefOf(t).must).toHaveLength(1)
    // Nothing was open: that is a finished conversation.
    expect(counts(talk('Drive a tuk tuk through Bangkok, dodge traffic, deliver passengers before the time runs out. Just for fun.', 'racer'))).toBe(true)
  })

  test('lines can be changed, taken out and added, and a new answer beats an old change', () => {
    let t = talk('A shooter in a mall. The hero must be a cat.')
    t = answer(t, pick(t, 'play'))
    const [cat, play] = linesOf(t).filter((l) => l.side === 'must')
    t = { ...t, edits: { [cat!.key]: { of: cat!.text, text: 'The hero is a black cat.' }, [play!.key]: { of: play!.text, text: null } }, extra: [{ key: '+1', side: 'never', text: 'blood' }] }
    expect(briefOf(t).must.map((m) => m.text)).toEqual(['The hero is a black cat.'])
    expect(briefOf(t).never).toEqual(['blood'])
    t = answer(t, { question: by(t, 'play'), own: 'you guard the doors' })
    expect(briefOf(t).must.map((m) => m.text)).toEqual(['The hero is a black cat.', 'You guard the doors.'])
  })

  test('own words that cannot be done are named and not built', () => {
    let t = talk('a shooter')
    t = answer(t, { question: by(t, 'must'), own: 'voice chat', says: CAN.chat.says, cannot: 'chat' })
    expect(briefOf(t).must).toEqual([])
    expect(briefOf(t).not).toEqual([{ wish: 'voice chat', id: 'chat' }])
  })

  test('what a browser kept is checked before it is used', () => {
    const t = answer(talk(OWNER), pick(talk(OWNER), 'together'))
    expect(readTalk(JSON.parse(JSON.stringify(t)))).toEqual(JSON.parse(JSON.stringify(t)))
    for (const bad of [null, 5, {}, { ...t, ask: { ...t.ask, questions: 'x' } }, { ...t, given: [{ question: {} }] }, { ...t, prompt: 'x'.repeat(5000) }]) expect(readTalk(bad)).toBeNull()
  })
})

test('a contest from the answers starts with the numbers of our examples', () => {
  const c = offeredContest({ name: 'Best of the day', every: 'day', winners: 1 })
  expect(c).toMatchObject({ name: 'Best of the day', every: 'day', winners: 1, share: 10 })
  expect(offeredContest({ name: 'Best of the week', every: 'week', winners: 3 })).toMatchObject({ every: 'week', winners: 3, share: 30 })
})

test('little fits into the first build, and the rest moves on', () => {
  expect(settleSteps(Array.from({ length: 5 }, () => ({ step: 'playable' as const }))).map((l) => l.step)).toEqual(['playable', 'playable', 'playable', 'core', 'core'])
  expect(stepFor('Quiet piano music plays.')).toBe('polish')
  expect(['playable', 'core', 'world', 'economy', 'depth', 'polish']).toContain(stepFor('The hero can climb walls.'))
})
