import { describe, expect, test } from 'vitest'
import { openBuyback, withBuyback } from '../src/components/rules/buyback-said'
import { blankEconomy, describeRule, runsByItself, undecided, type Terms } from '../src/lib/rules'
import { economySchema } from '../src/lib/types'
import { askFromWords } from '../src/lib/server/ai/ask'
import { cannotIn } from '../src/lib/server/ai/ask/can'
import { templateManifest } from '../src/lib/server/ai/plan'
import { buybackInPrompt, readBuyback, withoutBuybacks } from '../src/lib/server/ai/read/buyback'
import { withWords } from '../src/lib/server/ai/read/moments'
import { templateMoments } from '../src/lib/server/ai/templates'

// What creators write about buybacks, in any order. What is not understood is said, and never guessed.

const g: Terms = { symbol: 'GOW', economy: blankEconomy(), moments: withWords(templateManifest('fps').moments, templateMoments('fps')), without: [] }
const short = (t: string, matches = false) => { const b = readBuyback(t, g, matches); return b && [b.percent ?? null, b.buybacks.map((x) => `${x.on} ${x.every}${x.share < 100 ? ` ${x.share}%` : ''}`).join(', '), ...(b.rule ? [`${(b.rule.then[0] as { each: number }).each} x ${b.rule.when.on === 'moment' ? b.rule.when.key : b.rule.when.on}`] : []), ...(b.note ? ['asks'] : [])] }

describe('when', () => {
  test.each([
    ['buy back every hour', 'minutes 60'], ['buyback every 30 minutes', 'minutes 30'], ['Buy back the coin every 2h', 'minutes 120'], ['daily buybacks', 'minutes 1440'], ['weekly token burn', 'minutes 10080'],
    ['buy backs twice a day pls', 'minutes 720'], ['the fee pot buys back tokens every 15 min', 'minutes 15'], ['every day at least one buyback', 'minutes 1440'],
    ['buyback every $500 traded', 'volume 500'], ['auto buyback every 10k volume', 'volume 10000'], ['every $500 buy back', 'volume 500'], ['for every 1000 usd in volume, buy back coins', 'volume 1000'],
    ['every time mcap grows by 10k do a buyback', 'cap 10000'], ['buyback every 50k mcap', 'cap 50000'], ['every 100 players buyback', 'players 100'], ['every 20 new players we buy back', 'players 20'],
    ['buyback on every 100k coins spent in the shop', 'spent 100000'], ['1 buyback per 200 runs', 'runs 200'], ['every 100 games, buy back coins', 'runs 100'],
  ])('%s', (text, want) => { expect(short(text)).toEqual([null, want]) })
  test('a game with matches counts matches', () => {
    expect([short('every 100 games buy back and burn', true), short('after every match buyback', true), short('every 100 matches buy back', false)]).toEqual([[null, 'matches 100'], [null, 'matches 1'], [null, 'runs 100']])
  })
  test('things of the game itself become a rule', () => {
    expect([short('every 100 boss kills buy back and burn'), short('every 50 headshots buy back'), short('each headshot burns some tokens'), short('Every 5th boss kill triggers a buyback'), short('when someone wins, buy back')])
      .toEqual([[null, '', '100 x boss-beaten'], [null, '', '50 x headshot'], [null, '', '1 x headshot'], [null, '', '5 x boss-beaten'], [null, '', expect.stringMatching(/^1 x /)]])
    const { rule } = readBuyback('every 100 boss kills buy back and burn', g)!
    expect(economySchema.safeParse({ ...blankEconomy(), rules: [rule] }).success).toBe(true)
    expect(describeRule(rule!, g)).toMatch(/^Every 100 times .+, counted over all players, all of the buyback money buys GOW, which is then burned\. Each player counts up to 100 times a run\.$/)
  })
})

describe('how much', () => {
  test.each([
    ['Use 30% of the treasury for buybacks.', 30, ''], ['buybacks: 40% of fees, every $500 traded', 40, 'volume 500'], ['half of the fees go to buybacks every day', 50, 'minutes 1440'], ['all fees are used for buybacks', 100, ''],
    ['burn 10% of the fees', 10, ''], ['20% buyback', 20, ''], ['buyback & burn 25% weekly', 25, 'minutes 10080'], ['Use half for prizes and half for buybacks', 50, ''], ['every 1000 players we burn 20% of the treasury', 20, 'players 1000'],
    ['use 25% for buybacks and 75% for prizes', 25, ''],
  ])('%s', (text, percent, want) => { expect(short(text)).toEqual([percent, want]) })
  test('a part of the money that is set aside is something else', () => {
    expect(short('buyback every 30 minutes with 50% of the buyback money')).toEqual([null, 'minutes 30 50%'])
  })
})

test('what does not work or was not understood is said', () => {
  expect(readBuyback('buy back every 5 minutes', g)).toMatchObject({ buybacks: [], note: '“every 5 minutes” does not work here. A buyback can come every 10 minutes at most, and needs a whole number.' })
  expect(short('buyback whenever a player finds the hidden cow')).toEqual([null, '', 'asks'])
  expect(short('buyback when it rains')).toEqual([null, '', 'asks'])
})

test('not wanted, or something else', () => {
  // A no is an answer too. Without it half of the money would go there by itself.
  for (const t of ['no buybacks please', 'without any buyback']) expect([t, short(t)]).toEqual([t, [0, '']])
  for (const t of ['burn the village and kill the king', 'players buy back their weapons after death', 'a burning city at night', 'you can buy back lives', 'players burn wood for heat']) expect([t, short(t)]).toEqual([t, null])
})

test('a description keeps everything else, and the AI that builds hears nothing of it', () => {
  const read = (t: string) => { const { said, rest } = buybackInPrompt(t, g); return [said?.percent ?? null, said?.buybacks.map((b) => `${b.on} ${b.every}`) ?? null, rest] }
  expect(read('A zombie shooter in a mall. Use 30% of the fees for buybacks. Buy back every hour. Headshots pay 5 coins.')).toEqual([30, ['minutes 60'], 'A zombie shooter in a mall. Headshots pay 5 coins.'])
  expect(read('A zombie shooter with buybacks every hour and headshots pay 5 coins')).toEqual([null, ['minutes 60'], 'A zombie shooter and headshots pay 5 coins'])
  expect(read('daily buybacks, the best player of every day wins 10% of the pot')).toEqual([null, ['minutes 1440'], 'the best player of every day wins 10% of the pot'])
  expect(read('A calm puzzle about trees.')).toEqual([null, null, 'A calm puzzle about trees.'])
})

describe('the questions before a launch leave it alone', () => {
  const start = { template: 'fps', close: true } as const, { moments } = templateManifest('fps')
  test.each([
    'A zombie shooter in a mall. Use 30% of the treasury for buybacks every hour. Headshots pay 5 coins.',
    'A zombie shooter. Every 100 boss kills buy back and burn GOW.',
    'Shooter in a mall with buybacks every $500 traded and burn 10% of the fees',
    'A shooter. All fees go to buybacks. Buy back every 100 matches.',
    'A shooter in the snow, buyback every time the mcap grows by 10k',
  ])('%s', (text) => {
    const ask = askFromWords(text, start, moments)
    expect([ask.notes, cannotIn(text, true).map((f) => f.quote), ask.game.match(/buy ?-?back|burn|treasury/i)]).toEqual([[], text.includes('pay 5') ? ['pay 5 coins'] : [], null])
    expect(ask.questions.filter((q) => q.cannot)).toEqual([])
  })
  test('a real wish beside it is still asked about', () => {
    expect(cannotIn('Buyback every hour. The winner gets the whole fee pot.', true).map((f) => f.id)).toEqual(['pot'])
  })
})

describe('one press', () => {
  const said = readBuyback('Use 30% of the fees for buybacks, every hour', g)!
  test('before the launch the rest goes to the players, as it would by itself', () => {
    const e = withBuyback(blankEconomy(), said, false)
    expect(economySchema.parse(e).treasury).toMatchObject({ fees: { burn: 30, prizes: 70, events: 0, build: 0 }, buybacks: [{ on: 'minutes', every: 60, share: 100 }] })
    expect(e.treasury.contests).toHaveLength(1)
    expect([undecided(e.treasury), openBuyback(said, e)]).toEqual([false, null])
  })
  test('in a live game only what is said changes', () => {
    const mine = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, fees: { prizes: 60, events: 0, build: 40, burn: 0 } } }
    const { fees, contests } = withBuyback(mine, said, true).treasury
    expect([fees.burn, fees.prizes + fees.events + fees.build, contests]).toEqual([30, 70, []])
  })
  test('the same twice changes nothing more, and a rule comes once', () => {
    const boss = readBuyback('every 100 boss kills buy back', g)!, once = withBuyback(blankEconomy(), boss, false), twice = withBuyback(once, boss, false)
    expect([once.rules.length, twice.rules.length, openBuyback(boss, once)]).toEqual([1, 1, null])
  })
})

test('what an AI reads has nothing of it, also without the moments of the game', () => {
  expect(withoutBuybacks('A zombie shooter. Every 100 boss kills buy back and burn GOW. The mall burns.')).toBe('A zombie shooter. The mall burns.')
  expect(withoutBuybacks('A shooter in the snow, buyback every time the mcap grows by 10k')).toBe('A shooter in the snow')
  expect(withoutBuybacks('Players buy back lost gear at camp.')).toBe('Players buy back lost gear at camp.')
  // Never the game itself, however short it is.
  for (const [text, game] of [['zombie shooter with buybacks', 'zombie shooter'], ['a castle defence where every wave buys back coins', 'a castle defence'], ['make a shooter that does buybacks every hour and burns the coins', 'make a shooter'], ['Racing game, 20% buyback', 'Racing game'], ['Chess with a buyback every 100 games', 'Chess']]) expect(withoutBuybacks(text!)).toBe(game)
})

describe('written in the description, it counts without another press', () => {
  const said = (t: string) => readBuyback(t, g)!
  const run = (t: string, e = blankEconomy(), planned = false) => { const x = runsByItself(e, planned, said(t)); expect(economySchema.safeParse(x).success).toBe(true); return x }
  test('as long as nobody has divided the money', () => {
    const e = run('Use 30% of the treasury for buybacks every hour')
    expect(e.treasury).toMatchObject({ fees: { burn: 30, prizes: 70, events: 0, build: 0 }, shop: { burn: 30, prizes: 70 }, buybacks: [{ on: 'minutes', every: 60, share: 100 }], contests: [{ every: 'day' }] })
    expect(undecided(e.treasury)).toBe(false)
    // Without a number half of it, as it is by itself.
    expect(run('Buy back every $500 traded').treasury).toMatchObject({ fees: { burn: 50, prizes: 50 }, buybacks: [{ on: 'volume', every: 500 }] })
  })
  test('all of it leaves nothing to win, so there is no contest', () => {
    expect(run('all fees go to buybacks').treasury).toMatchObject({ fees: { burn: 100, prizes: 0 }, contests: [] })
  })
  test('events that are planned get their part', () => {
    expect(run('30% for buybacks', blankEconomy(), true).treasury.fees).toEqual({ burn: 30, prizes: 0, events: 70, build: 0 })
  })
  test('things of the game', () => {
    const e = run('Every 100 boss kills buy back and burn')
    expect(e.rules.map((r) => r.then[0])).toEqual([{ do: 'buyback', each: 100, share: 100 }])
    expect(runsByItself(e, false, said('Every 100 boss kills buy back and burn')).rules).toHaveLength(1)
  })
  test('what the creator has set stays', () => {
    const own = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, fees: { prizes: 100, events: 0, build: 0, burn: 0 } } }
    expect(run('30% for buybacks every hour', own).treasury.fees).toEqual(own.treasury.fees)
    expect(run('30% for buybacks every hour', own).treasury.buybacks).toBeUndefined()
    const timed = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, buybacks: [{ id: 'mine', on: 'minutes' as const, every: 30, share: 50 }] } }
    expect(run('30% for buybacks every hour', timed).treasury.buybacks).toEqual(timed.treasury.buybacks)
  })
})
