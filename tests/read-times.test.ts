import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { blankEconomy, describeRule, type Terms } from '../src/lib/rules'
import { readRule } from '../src/lib/server/ai/read'
import { rulesInPrompt } from '../src/lib/server/ai/read/prompt'
import { readContest, timedInPrompt } from '../src/lib/server/ai/read/times'
import { contestSchema, launchCupSchema, manifestSchema, ruleSchema, treasurySchema, type Contest } from '../src/lib/types'

// Minutes and hours in the words of creators: how often, how long after the launch, and contests and events.

const { moments } = manifestSchema.parse(JSON.parse(readFileSync('games/templates/fps/manifest.json', 'utf8')))
const terms: Terms = { symbol: 'MOSS', economy: blankEconomy(), moments }
const read = (s: string, clock?: { now: number; launched: number | null }) => readRule(s, terms, clock)
/** What the shooter calls it: creators say "boss", and the sentence names who that is. */
const BOSS = moments.find((m) => m.key === 'boss-beaten')!.label
const [HEAD, COINS] = [`When ${BOSS}, the player gets up to 500 MOSS`, ' and 5 times a day at most.']

describe('how often', () => {
  test.each([
    ['when someone beats the boss, give them 500 MOSS once an hour', `${HEAD}, once an hour${COINS}`],
    ['when someone beats the boss, give them 500 MOSS every 30 minutes', `${HEAD}, once every 30 minutes${COINS}`],
    ['when the boss is beaten give 500 MOSS, up to 3 times in 30 minutes', `${HEAD}, up to 3 times in 30 minutes${COINS}`],
    ['once every 90 minutes a boss kill gives 500 MOSS', `${HEAD}, once every 90 minutes${COINS}`],
    ['Give everyone 500 MOSS every 6 hours when a boss is beaten', `${HEAD}, once every 6 hours${COINS}`],
    ['Cuando alguien mata al jefe, dale 500 MOSS una vez por hora', `${HEAD}, once an hour${COINS}`],
    ['cuando alguien mata al jefe, dale 500 MOSS una vez cada 30 minutos', `${HEAD}, once every 30 minutes${COINS}`],
    ["Quand quelqu'un bat le boss, donne 500 MOSS une fois par heure", `${HEAD}, once an hour${COINS}`],
    ["quand quelqu'un bat le boss, donne 500 MOSS une fois toutes les 30 minutes", `${HEAD}, once every 30 minutes${COINS}`],
    ['Wenn jemand den Boss besiegt, bekommt er 500 MOSS, einmal pro Stunde', `${HEAD}, once an hour${COINS}`],
    ['wer den Boss besiegt, bekommt 500 MOSS, höchstens 3 mal in 30 Minuten', `${HEAD}, up to 3 times in 30 minutes${COINS}`],
    ['Quando alguém derrota o chefe, ganha 500 MOSS uma vez por hora', `${HEAD}, once an hour${COINS}`],
    ['quando alguém derrota o chefe, ganha 500 MOSS a cada 30 minutos', `${HEAD}, once every 30 minutes${COINS}`],
    ['every hour, when a run starts, it turns to night', 'When a run starts, it turns to night, once an hour.'],
    ['when the strange storm comes, give 50 points once an hour', 'When the strange storm comes, the player gets 50 points, once an hour.'],
    // Something a player has to do in some minutes is no limit, and a time in a run is none either.
    ['when someone beats the boss 3 times in 10 minutes, give 500 points', 'When someone beats the boss 3 times in 10 minutes, the player gets 500 points, up to 20 times a run.'],
    ['give 500 points when someone beats the boss 3 times in 10 minutes', 'When someone beats the boss 3 times in 10 minutes, the player gets 500 points, up to 20 times a run.'],
    ['every 2 minutes it turns to night', 'When every 2 minutes, it turns to night, up to 100 times a run.'],
    ['Every 30 minutes a storm comes and gives 50 points', 'When every 30 minutes a storm comes, the player gets 50 points, up to 100 times a run.'],
    ['after 3 minutes give 100 points', 'When a run has lasted 3 minutes, the player gets 100 points, once a run.'],
    ['when the boss is beaten, double score for 2 minutes', `When ${BOSS}, the player gets double score for 2 minutes, up to 20 times a run.`],
  ])('%s', (s, sentence) => expect(read(s).sentence).toBe(sentence))

  test('what is filled in or left out is said', () => {
    expect(read('hourly give players 100 MOSS')).toMatchObject({ sentence: `When a run starts, the player gets up to 100 MOSS, once an hour${COINS}`, notes: ['You did not say when, so it happens when a run starts.'] })
    expect(read('when a run ends give 50 MOSS once an hour, 3 times a day at most').notes).toEqual(['A rule has one limit, so “3 times a day” is left out.'])
    expect(read('when you get a headshot, 50 points once a minute').notes).toEqual(['A rule can count per run, over some minutes (10 at least) or hours, per day, or for good. Pick what fits.'])
    expect(read('when a run ends give 50 MOSS 10 times an hour')).toMatchObject({ rule: { limit: { times: 5, per: 'hour' } }, notes: ['Coins, items and badges can be given 5 times a day at most.'] })
  })
})

describe('how long', () => {
  const FIRST = `In the first hour after the launch, when ${BOSS}, the player gets up to 200 MOSS, once a day.`
  test.each([
    ['in the first hour after launch, every boss gives 200 MOSS', FIRST],
    ['within an hour of the launch, bosses give 200 MOSS', FIRST],
    ['first hour after launch: 200 MOSS for beating the boss', FIRST],
    ['en la primera hora tras el lanzamiento, cada jefe da 200 MOSS', FIRST],
    ['pendant la première heure après le lancement, chaque boss donne 200 MOSS', FIRST],
    ['in der ersten Stunde nach dem Launch gibt jeder Boss 200 MOSS', FIRST],
    ['na primeira hora após o lançamento, cada chefe dá 200 MOSS', FIRST],
    ['only in the first 2 days: beating the boss gives the badge "OG"', `In the first 2 days after the launch, when ${BOSS}, the player gets the badge “OG”, only once.`],
    ['In the first 30 minutes after the launch, when a boss is beaten, 100 points, 3 times an hour', `In the first 30 minutes after the launch, when ${BOSS}, the player gets 100 points, up to 3 times an hour.`],
    ['players get double score for the next 2 minutes when they beat the boss', `When ${BOSS}, the player gets double score for 2 minutes, up to 20 times a run.`],
  ])('%s', (s, sentence) => expect(read(s).sentence).toBe(sentence))

  const launched = Date.UTC(2027, 0, 13, 10), now = launched + 90 * 60_000 + 5
  test.each([
    'for the next 2 hours, headshots give 100 points', 'durante las próximas 2 horas, cada disparo en la cabeza da 100 puntos', 'pendant les 2 prochaines heures, chaque tir dans la tête donne 100 points',
    'in den nächsten 2 Stunden gibt jeder Kopfschuss 100 Punkte', 'nas próximas 2 horas, cada tiro na cabeça dá 100 pontos', 'headshots give 100 points for 2 hours from now',
  ])('from now on: %s', (s) => {
    expect(read(s, { now, launched })).toMatchObject({ rule: { when: { on: 'moment', key: 'headshot' }, time: { until: Date.UTC(2027, 0, 13, 13, 31) } }, notes: [] })
    expect(read(s, { now, launched }).sentence).toMatch(/^Until 13 January, 13:31 UTC, when an enemy/)
    // While the coin is not out, there is no now that players could see.
    expect(read(s)).toMatchObject({ rule: { time: { first: 120 } }, notes: ['Your coin is not out yet, so the time counts from the launch.'] })
  })
  test('a time that is over, too short or not about the launch', () => {
    expect(read('in the first hour after launch, every boss gives 200 MOSS', { now, launched })).toMatchObject({ rule: null, settled: true, problem: expect.stringContaining('over already') })
    expect(read('in the first 2 hours after launch, every boss gives 200 MOSS', { now, launched }).rule).toMatchObject({ time: { first: 120 } })
    expect(read('in the first 5 minutes after launch, bosses give 100 points').problem).toMatch(/first 10 minutes/)
    for (const s of ['in the first minute of a run, double score for 20 seconds', 'in the first hour of the day, bosses give 100 points', 'if you win within the first minute, 100 points']) expect(read(s).rule?.time, s).toBeUndefined()
  })
  test('something the AI has to build first may come too late', () =>
    expect(read('in the first hour after launch, when the pilot waves, 50 points').notes).toEqual(['The AI has to build this first, so its time may be over before it is in the game.']))
})

test('the sentence the site writes can be read back', () => {
  const coins = { when: { on: 'moment', key: 'boss-beaten' }, then: [{ do: 'coins', coins: 500 }] }, points = { ...coins, then: [{ do: 'points', points: 100 }] }
  for (const r of [
    { ...coins, limit: { times: 1, per: 'hour' } }, { ...coins, limit: { times: 3, per: 'minute', step: 30 } }, { ...coins, limit: { times: 2, per: 'hour', step: 6 } }, { ...points, limit: { times: 1, per: 'minute', step: 45 } }, { ...points, limit: { times: 1, per: 'hour', step: 24 } },
    { ...points, limit: { times: 20, per: 'run' }, time: { first: 60 } }, { ...coins, limit: { times: 1, per: 'hour' }, time: { first: 2880 } }, { ...points, limit: { times: 1, per: 'day' }, time: { first: 90 } },
  ].map((x) => ruleSchema.parse({ id: 'r', ...x }))) expect({ ...read(describeRule(r, terms)).rule, id: 'r' }, describeRule(r, terms)).toEqual(r)
})

describe('contests and events', () => {
  const short = (c: Contest | undefined) => c && `${c.step ?? 1} ${c.every}, ${c.winners} win ${c.share}%`
  test.each([
    ['hourly contest for the top 3', '1 hour, 3 win 5%'], ['every 30 minutes the best 3 players share 5% of the pot', '30 minute, 3 win 5%'], ['a tournament every 2 hours, winner takes all', '2 hour, 1 win 5%'],
    ['top 3 of the day get 1000 coins', '1 day, 3 win 10%'], ['a weekly competition where the top 10 share half of the pot', '1 week, 10 win 50%'], ['30 minute contests, 2 winners', '30 minute, 2 win 5%'], ['every 3 days, the best player gets 15%', '3 day, 1 win 15%'],
    ['cada 30 minutos los 3 mejores jugadores se reparten el 4% del bote', '30 minute, 3 win 4%'], ['un concours toutes les heures, les 3 meilleurs gagnent', '1 hour, 3 win 5%'], ['jede halbe Stunde ein Turnier, die besten 5 gewinnen', '30 minute, 5 win 5%'],
    ['stündlicher Wettbewerb für die 3 besten', '1 hour, 3 win 5%'], ['concurso a cada 30 minutos, os 3 melhores ganham', '30 minute, 3 win 5%'],
    // Held to what a game can do.
    ['every 5 minutes top 3 win', '10 minute, 3 win 5%'], ['every 10 minutes the top 10 share 20% of the pot', '10 minute, 5 win 5%'],
    ['daily quests with the best loot', undefined], ['when the boss is beaten, 100 points once an hour', undefined], ['the first 3 times in an hour', undefined],
  ])('%s', (s, contest) => {
    expect(short(readContest(s)?.contest)).toBe(contest)
    if (contest) expect(readRule(s, terms)).toMatchObject({ rule: null, settled: true, problem: expect.stringMatching(/^That is a contest\./), contest: readContest(s)!.contest })
  })
  test('what was changed is said', () => {
    expect(readContest('every 10 minutes the top 10 share 20% of the pot')!.notes).toEqual(['A contest every 10 minutes can pay 5% of the prize pot at most.', 'A contest every 10 minutes can have 5 winners at most.'])
    expect(readContest('every 5 minutes top 3 win')!.notes).toEqual(['A round lasts at least 10 minutes and at most 4 weeks, so this one is every 10 minutes.'])
  })
  test('an event with a time after the launch, and one without', () => {
    expect(readRule('30 minutes after the launch, a tournament for one hour, top 5 win 15%', terms)).toMatchObject({ rule: null, event: { after: 30, lasts: 60, winners: 5, share: 15 }, problem: expect.stringMatching(/^That is an event/) })
    expect(readRule('start an event in 30 minutes for an hour', terms)).toMatchObject({ rule: null, settled: true, problem: expect.stringMatching(/^That is an event/) })
    // As much as that notice and that length allow.
    expect(timedInPrompt('10 minutes after launch there is an event for 20 minutes that pays half the savings').events).toMatchObject([{ after: 10, lasts: 20, share: 5 }])
    expect(timedInPrompt('2 minutes after launch there is an event for 20 minutes').events).toEqual([])
  })
})

describe('in the description of a game', () => {
  test('contests, events and rules with a time are offered', () => {
    const p = 'A cat with a laser. There is an hourly contest for the top 3. 1 hour after the launch we hold a tournament for 2 hours. In the first hour after the launch, every boss you beat gives 200 coins. Best of the day wins too, top 5.'
    const t = timedInPrompt(p)
    expect(t).toMatchObject({ contests: [{ every: 'hour', winners: 3 }, { every: 'day', winners: 5 }], events: [{ name: 'Launch event', after: 60, lasts: 120 }] })
    for (const c of t.contests) expect(contestSchema.safeParse(c).success).toBe(true)
    for (const e of t.events) expect(launchCupSchema.safeParse(e).success).toBe(true)
    expect(treasurySchema.safeParse({ fees: { prizes: 100, events: 0, build: 0, burn: 0 }, shop: { prizes: 100, events: 0, burn: 0 }, contests: t.contests }).success).toBe(true)
    // The time stays with the rule, also when only a part of the sentence was understood. Without it the rule would pay for good.
    expect(rulesInPrompt(p, moments)).toMatchObject([{ when: { key: 'boss-beaten' }, then: [{ do: 'coins', coins: 200 }], time: { first: 60 } }])
    expect(rulesInPrompt('For the first 2 hours after launch it is wild and every boss you beat gives 200 coins', moments)).toMatchObject([{ time: { first: 120 } }])
  })
  test('nothing is offered to somebody who did not ask', () => {
    const prompts = [...readFileSync('tests/plan.test.ts', 'utf8').matchAll(/(?<=[[\s])'((?:[^'\\\n]|\\.){12,})'(?=[,\]])/g)].map((m) => m[1]!)
    expect(prompts.length).toBeGreaterThan(400)
    for (const prompt of prompts) expect(timedInPrompt(prompt), prompt).toEqual({ contests: [], events: [] })
  })
  test('a long description is not read for ever', () => {
    const began = performance.now()
    for (const s of ['every 30 minutes the best of the first 10 hours after the ', 'in the first ', '1 '.repeat(30), 'a tournament for the next hour after launch ']) { timedInPrompt(s.repeat(40).slice(0, 2000)); readRule(s.repeat(40).slice(0, 300), terms) }
    expect(performance.now() - began).toBeLessThan(1500)
  })
})
