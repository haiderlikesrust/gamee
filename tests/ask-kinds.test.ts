import { describe, expect, test } from 'vitest'
import { offeredContest } from '../src/components/rules/contests'
import { problemsOf } from '../src/components/rules/problems'
import { withLimit } from '../src/components/rules/rule-parts'
import { briefOf, moveOn, offersOf, answer, openQuestions, readTalk, type Talk } from '../src/lib/brief'
import { blankEconomy } from '../src/lib/rules'
import { MAX_SHARE, settingsSchema, type GameLook, type TemplateId, type Without } from '../src/lib/types'

process.env.AI_MODE ??= 'demo'
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { HARD, KINDS, LENGTH, moodFor, NEVER, NEVER_CALM } = await import('../src/lib/server/ai/ask/bank')
const { CAN, CAN_IDS, cannotIn, cannotSay, saysOf, withoutLook } = await import('../src/lib/server/ai/ask/can')
const { templateManifest } = await import('../src/lib/server/ai/plan')
const { templatesOnDisk } = await import('../src/lib/server/ai/templates')
const { checkRulesFit } = await import('../src/lib/server/creator')

// The questions and the real games in games/templates. Whatever is offered has to be there in the game it starts from.

const READY: [TemplateId, string][] = [
  ['fps', 'a first person shooter'], ['royale', 'a battle royale on an island'], ['slasher', 'a viking hack and slash game'], ['racer', 'a drift racing game'], ['motorsport', 'a realistic car race with rivals who brake late'], ['gunrace', 'a realistic race with guns on the cars'], ['runner', 'a jump and run game'], ['towers', 'a tower defense game'],
  ['boatrace', 'a realistic boat race around buoys'], ['planerace', 'a realistic plane race through gates'], ['bikerace', 'a realistic motorbike race'], ['cards', 'a card battle game'], ['puzzle', 'a match three puzzle'], ['dash', 'an endless runner'], ['blocks', 'a mining and crafting game with voxels'], ['carball', 'a car soccer game'], ['football', 'a football game, five against five'], ['hunt', 'a realistic hunting game in a deep forest'],
]
/** A line that needs one of these means something a game without it does not have. */
const NEEDS: Record<Without, RegExp> = {
  time: /\b(?:night|morning|sunset|sunrise|dawn|noon|daylight)\b/i, weather: /\b(?:weather|rain|snow|storm|wind|fog)\b/i,
  life: /\bextra li(?:fe|ves)\b/i, heal: /\b(?:health|heals?)\b/i, damage: /\b(?:damage|hurt|fights?|blows?|weapons?)\b/i, speed: /\bruns? faster\b/i,
}
const askAbout = (prompt: string, template: TemplateId, made = templateManifest(template)) => askFromWords(prompt, { template, close: true }, made.moments, made)

test('every kind that is ready is here', () => expect(templatesOnDisk().toSorted()).toEqual(READY.map(([id]) => id).toSorted()))

describe.each(READY)('%s', (id, prompt) => {
  const m = templateManifest(id)
  const a = askAbout(prompt, id)

  test('is recognised, and its questions are about it', () => {
    expect(a.kind).toBe(id)
    expect(cannotIn(prompt, false, m.look)).toEqual([])
    expect(a.questions.map((q) => q.topic)).toContain('coins')
  })
  test('nothing in the bank asks for what this game does not have, or for another look', () => {
    const k = KINDS[id]
    for (const [, ...answers] of [k.play, k.end, k.must, k.place, moodFor(m.look), HARD, k.long ?? LENGTH]) {
      for (const [text, line] of answers) {
        expect(cannotIn(`${text}. ${line}`, true, m.look), line).toEqual([])
        for (const w of m.without) expect(`${text}. ${line}`, `${id} has no ${w}`).not.toMatch(NEEDS[w])
      }
    }
  })
  test('its goals are its own moments, the ones worth coins, and three of them', () => {
    const goal = a.questions.find((q) => q.id === 'goal')!
    const keys = goal.answers.flatMap((x) => x.offers.map((o) => (o.kind === 'moment' ? o.key : '')))
    expect(keys).toHaveLength(3)
    for (const key of keys) expect(m.moments.map((x) => x.key)).toContain(key)
    // Something that happens every few seconds is no goal.
    expect(goal.answers.map((x) => x.text).join()).not.toMatch(/comes|arrives|sits down|picked up|is built|is played/)
  })
  test('what the answers offer in step 3 is taken there and by the server', () => {
    let t: Talk = moveOn(null, prompt, a)
    const coins = a.questions.find((q) => q.id === 'coins')!
    for (const pick of coins.answers) {
      t = answer(t, { question: coins, pick: pick.id })
      const goal = openQuestions(t).find((q) => q.id === 'goal')
      for (const g of goal ? goal.answers : [null]) {
        const { offers } = offersOf(g ? answer(t, { question: goal!, pick: g.id }) : t)
        const economy = blankEconomy()
        for (const o of offers) {
          if (o.kind === 'contest') economy.treasury.contests.push({ ...offeredContest(o), id: 'c1' })
          else if (o.kind === 'event') throw new Error('No question of ours offers an event.')
          else economy.rules.push(withLimit({ id: 'r1', on: true, when: { on: 'moment', key: o.key, nth: 1 }, who: {}, then: [{ do: 'coins', coins: 100 }], limit: { times: 1, per: 'day' } }))
        }
        expect(problemsOf({ economy, settings: settingsSchema.parse({}) })).toEqual({})
        expect(() => checkRulesFit(economy, m.without, 'TEST')).not.toThrow()
        expect(offers.length, pick.text).toBe(pick.id === 'none' ? 0 : 1)
      }
    }
  })
})

test('a run that is offered is long enough for what happens in it', () => {
  const { dayMinutes, nightMinutes } = templateManifest('blocks').params as Record<string, number>
  expect(dayMinutes! + nightMinutes!).toBeGreaterThan(5)
  expect(JSON.stringify(KINDS.blocks.long)).toContain('one day and one night, about five minutes')
  for (const id of ['blocks', 'towers', 'cards'] as const) expect(JSON.stringify(KINDS[id].long), id).not.toMatch(/one or two minutes/i)
})

describe('how a game is drawn', () => {
  const base = (look: GameLook) => ({ ...templateManifest('fps'), look })
  const mood = (look: GameLook, prompt = 'shooter with guns in a city') => askAbout(prompt, 'fps', base(look)).questions.find((q) => q.id === 'mood')

  test('the question about the mood offers a realistic picture only where the base has one', () => {
    expect(mood('soft')!.answers.map((x) => x.text)).toEqual(['Serious', 'Dark and tense', 'Bright and friendly', 'Funny and a little mad'])
    expect(JSON.stringify(mood('blocky'))).not.toMatch(/realistic/i)
    expect(mood('real')!.answers[0]).toMatchObject({ text: 'Serious and realistic', line: 'It looks and feels serious and realistic.' })
  })
  test.each([
    ['make me a realistic shooter in an old mall', 'realistic', 'make me a shooter in an old mall'], ['a shooter with realistic graphics in a mall', 'realistic graphics', 'a shooter in a mall'],
    ['A mall shooter. The graphics should look photo-realistic.', 'graphics should look photo-realistic', 'A mall shooter.'], ['a dark and realistic war game', 'realistic', 'a dark war game'],
    ['un juego de carreras con gráficos realistas', 'gráficos realistas', 'un juego de carreras'], ['ein realistisches Rennspiel im Wald', 'realistisches', 'ein Rennspiel im Wald'],
    ['a race through a voxel city', 'voxel', 'a race through a city'], ['a shooter with next-gen graphics', 'next-gen graphics', 'a shooter'], ['a shooter, looks like real life', 'looks like real life', 'a shooter'],
  ])('another look is named and stands in no line: %s', (prompt, quote, left) => {
    expect(cannotIn(prompt, false, 'soft').filter((f) => f.id === 'look').map((f) => f.quote)).toEqual([quote])
    expect(withoutLook(prompt, 'soft')).toBe(left)
    // The shooter is realistic now, so a soft one is asked about here.
    const a = askAbout(prompt, 'fps', base('soft'))
    expect(a.notes).toContainEqual({ id: 'look', wish: quote, says: saysOf('look', 'soft') })
    expect(JSON.stringify([a.game, a.understood, a.must, briefOf(moveOn(null, prompt, a)).must])).not.toMatch(/realist|voxel|next-gen|real life/i)
    expect(briefOf(moveOn(null, prompt, a)).not).toContainEqual({ wish: quote, id: 'look' })
  })
  test.each(['a racer with realistic physics', 'realistic driving in the rain', 'not realistic, more like a cartoon', 'a runner with 8 bit music', 'a comic hero in a clay pit'])('nothing wrong with: %s', (s) => {
    expect(cannotIn(s, false, 'soft')).toEqual([])
    expect(withoutLook(s, 'soft')).toBe(s)
  })
  test('a realistic shooter is what the shooter is, so nothing is refused and the line says so', () => {
    expect(templateManifest('fps').look).toBe('real')
    const a = askAbout('make me a realistic shooter in an old mall', 'fps')
    expect(a.notes.filter((n) => n.id === 'look')).toEqual([])
    expect(JSON.stringify(askAbout('a voxel shooter in an old mall', 'fps').notes)).toContain('"look"')
  })
  test('what a base is drawn like may be asked for', () => {
    expect(cannotIn('a realistic shooter', false, 'real')).toEqual([])
    expect(cannotIn('a voxel world', false, 'blocky')).toEqual([])
    expect(cannotSay('It looks like a cartoon.', 'real')).toMatchObject({ id: 'look' })
    expect(cannotSay('It looks realistic.', 'blocky')).toMatchObject({ id: 'look', says: saysOf('look', 'blocky') })
    // Who does not say what the base is like gets no answer about it.
    expect(cannotSay('It looks realistic.')).toBeNull()
  })
  test('a wish for another look leaves the mood open', () => {
    expect(mood('soft', 'realistic shooter with guns in a city')).toBeDefined()
    expect(mood('real', 'realistic shooter with guns in a city')).toBeUndefined()
  })
})

describe('what is said about money', () => {
  test('the limits come from the one place where they are set', () => expect(CAN.pot.says).toContain(`up to ${MAX_SHARE.day}% a day or ${MAX_SHARE.week}% a week`))
  test('no sentence says when somebody is paid, so none is wrong when payouts are stopped', () => {
    const all = [...CAN_IDS.map((id) => CAN[id].says), ...READY.flatMap(([id, prompt]) => JSON.stringify(askAbout(prompt, id).questions.filter((q) => q.topic === 'coins'))), ...[NEVER, NEVER_CALM].flat(2)]
    for (const s of all) expect(s).not.toMatch(/\b(?:at once|right away|right after|immediately|instantly|within|(?:minutes|hours|seconds) (?:after|later)|automatically)\b/i)
  })
})

test('the browser remembers which base the questions were about', () => {
  const t = { ...moveOn(null, 'a drift racing game', askAbout('a drift racing game', 'racer')), start: 'racer' as const }
  expect(readTalk(JSON.parse(JSON.stringify(t)))!.start).toBe('racer')
  expect(moveOn(t, 'a drift racing game', askAbout('a drift racing game', 'racer')).given).toEqual([])
})

test('after another kind was chosen, the questions and the brief are about that one', () => {
  const chess = 'chess but the pieces fight', towers = templateManifest('towers')
  const [said, chosen] = [{}, { chosen: true as const }].map((more) => askFromWords(chess, { template: 'towers', close: true, ...more }, towers.moments, towers))
  expect(said!.kind).toBe('tactics')
  expect(chosen!.kind).toBe('towers')
  const texts = (a: typeof chosen) => a!.questions.flatMap((q) => [q.text, ...q.answers.map((x) => x.text)])
  expect([texts(chosen), texts(said)].map((t) => t.includes('Who is marching?'))).toEqual([true, false])
  const talk: Talk = { prompt: chess, start: 'towers', ask: chosen!, given: [], skipped: false, extra: [], edits: {} }
  expect(briefOf(talk).game).toBe('A tower defence game. Chess but the pieces fight.')
})
