import { describe, expect, test } from 'vitest'
import { offeredContest } from '../src/components/rules/contests'
import { stillSaid } from '../src/components/rules/evening'
import { answer, moveOn, offersOf, readTalk, type Offer } from '../src/lib/brief'
import { contestProblem, everyText, lasting, mostShare, mostWinners, ROUND_LENGTH, SHORT } from '../src/lib/limits'
import { blankEconomy } from '../src/lib/rules'
import { launchCupSchema } from '../src/lib/types'

process.env.AI_MODE ??= 'demo'
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { coinsSaid, contestsIn } = await import('../src/lib/server/ai/ask/coins')
const CANS = await import('../src/lib/server/ai/ask/can')
const { CAN } = CANS
const { linesIn } = await import('../src/lib/server/ai/ask/wishes')
const { templateManifest, planFor } = await import('../src/lib/server/ai/plan')

// The questions before the launch and the contests in minutes and hours were made side by side. What one of them
// promises, the other has to be able to do.

const { moments, look, without } = templateManifest('fps')
const ask = (prompt: string) => askFromWords(prompt, { template: 'fps', close: true }, moments, { look, without })
const coins = (prompt: string) => ask(prompt).questions.find((q) => q.id === 'coins')

describe('what somebody writes about times is offered, and not asked again', () => {
  test.each<[string, Partial<Extract<Offer, { kind: 'contest' }>>]>([
    ['every 30 minutes the best 3 players win', { every: 'minute', step: 30, winners: 3 }], ['the best of every hour', { every: 'hour', winners: 3 }], ['the winner of every 10 minutes', { every: 'minute', step: 10 }],
    ['the fastest player of every 2 hours wins', { every: 'hour', step: 2, winners: 1 }], ['el mas rapido de cada hora gana monedas', { every: 'hour', winners: 1 }], ['hourly prizes', { every: 'hour' }], ['the best of every day', { every: 'day' }],
  ])('as an answer: %s', (own, offer) => {
    const r = coinsSaid(own, moments, without)
    expect(r).toMatchObject({ cannot: null, says: null, offers: [{ kind: 'contest', ...offer }] })
    const [o] = r.offers
    if (o?.kind !== 'contest') throw new Error('no contest')
    const c = offeredContest(o)
    // The page and the server take it as it is.
    expect(contestProblem(c)).toBeNull()
    expect(c).toMatchObject(offer)
  })
  test('shorter or bigger than a contest can be: it is held to the limits, and that is said', () => {
    expect(coinsSaid('every 5 minutes the top 3 win', moments)).toMatchObject({ offers: [{ every: 'minute', step: 10, winners: 3 }], says: expect.stringContaining(`at least ${lasting(ROUND_LENGTH.min)}`) })
    expect(coinsSaid('the best 20 of every 10 minutes', moments).offers).toMatchObject([{ every: 'minute', step: 10, winners: mostWinners({ every: 'minute', step: 10 }) }])
    // What a browser kept from another day is held to them as well.
    expect(offeredContest({ name: 'Best of the hour', every: 'hour', winners: 50, share: 50 })).toMatchObject({ winners: SHORT.winners, share: SHORT.share })
  })
  test('an event after the launch', () => {
    const { offers, cannot } = coinsSaid('30 minutes after the launch, a tournament for one hour, top 5 win 15%', moments)
    expect(cannot).toBeNull()
    expect(offers).toEqual([{ kind: 'event', name: 'Launch event', after: 30, lasts: 60, share: 15, winners: 5 }])
    const { kind: _, ...cup } = offers[0] as Extract<Offer, { kind: 'event' }>
    expect(launchCupSchema.safeParse(cup).success).toBe(true)
  })
  test('in the description: the question about coins is settled, the words stand with the coins, and the AI is not told to build it', () => {
    const p = 'A shooter in an old mall where you hold out against waves. Every 30 minutes the best 3 players share 5% of the pot. 1 hour after the launch, a tournament for 30 minutes. There must be a big fountain.'
    const a = ask(p)
    expect(coins(p)).toBeUndefined()
    expect(a.settled).toContain('coins')
    expect(a.offers).toMatchObject([{ kind: 'contest', every: 'minute', step: 30, winners: 3 }, { kind: 'event', after: 60, lasts: 30 }])
    expect(a.coins).toEqual(['Every 30 minutes the best 3 players share 5% of the pot', '1 hour after the launch, a tournament for 30 minutes'])
    expect([a.game, ...a.must.map((m) => m.text)].join(' ')).not.toMatch(/30 minutes|tournament|best 3/i)
    expect(a.must).toMatchObject([{ text: 'There must be a big fountain.' }])
    expect(a.notes.filter((n) => n.id === 'rule')).toEqual([])
    expect(linesIn('There must be an hourly contest for the top 3').must).toEqual([])
    // The kept conversation comes back whole.
    const t = moveOn(null, p, a)
    expect(readTalk(JSON.parse(JSON.stringify(t)))?.ask.offers).toEqual(a.offers)
  })
  test('the plan reads the same times out of it, so step 3 shows each of them once', async () => {
    const p = 'A shooter in an old mall. Every 30 minutes the best 3 players win. 1 hour after the launch, a tournament for 30 minutes.'
    const { timed } = await planFor(p, { mayUseModel: false })
    const offers = ask(p).offers
    expect(offers.filter((o) => o.kind === 'contest').map((o) => (o.kind === 'contest' ? everyText(o) : ''))).toEqual(timed!.contests.map(everyText))
    expect(offers.flatMap((o) => (o.kind === 'event' ? o.after : []))).toEqual(timed!.events.map((e) => e.after))
    expect(stillSaid(timed, { economy: { ...blankEconomy(), treasury: { ...blankEconomy().treasury, contests: timed!.contests } }, settings: undefined as never, events: [] }).contests).toEqual([])
  })
  test('a part of the pot is what a contest pays, and the best three players do not play together', () => {
    const { cannotIn } = CANS
    for (const s of ['every hour the best 3 players share 5% of the pot', 'the top 5 players win every day', 'every week the best 3 players share half of the pot', '30 minutes after the launch, a race for one hour, the top 3 share 15% of the pot']) expect(cannotIn(s), s).toEqual([])
    // More than a contest can pay is still named, and so are the fees.
    for (const [s, id] of [['every hour the best 3 share 60% of the pot', 'pot'], ['the best of every day get 5% of the fees', 'pot'], ['the winner takes the whole pot every hour', 'pot'], ['3 players fight each other', 'together'], ['a game for 4 players', 'together']]) expect(cannotIn(s!).map((f) => f.id), s).toContain(id)
  })
  test('nobody is asked for runs of twenty minutes when a round is shorter than an hour', () => {
    const topics = (prompt: string) => askFromWords(prompt, { template: 'blocks', close: true }, templateManifest('blocks').moments, templateManifest('blocks')).settled
    expect(topics('A block world with a castle. Every half hour the top 3 win.')).toContain('long')
    expect(topics('A block world with a castle. Every 6 hours the top 3 win.')).not.toContain('long')
  })
  test('speed and time in a game are no contest', () => {
    for (const s of ['a top speed of 200 miles per hour', 'the best weapon drops every 10 minutes', 'the best level of the game', 'every 5 minutes a boss comes', 'a run lasts 10 minutes']) expect(contestsIn(s), s).toEqual([])
  })
})

describe('the question about coins', () => {
  test('a prize that cannot be paid, with a time shorter than a day: that time is offered first', () => {
    const q = coins('A shooter in a mall. Every hour the winner takes the whole pot.')!
    expect(q).toMatchObject({ cannot: 'pot', says: CAN.pot.says })
    expect(q.answers.map((x) => x.text)).toEqual(['The best one of every hour', 'The best one of every day', 'Everybody who reaches a goal', 'Nobody, it is just for fun'])
    const t = answer(moveOn(null, 'x', ask('A shooter in a mall. Every hour the winner takes the whole pot.')), { question: q, pick: 'often' })
    const [o] = offersOf(t).offers
    expect(o).toMatchObject({ kind: 'contest', every: 'hour', winners: 1 })
    expect(contestProblem(offeredContest(o as Extract<Offer, { kind: 'contest' }>))).toBeNull()
  })
  test('nobody who did not write about minutes or hours gets them', () => {
    expect(coins('A shooter in a mall.')!.answers.map((x) => x.id)).toEqual(['day', 'week', 'goal', 'none'])
    expect(coins('A shooter in a mall. The winner takes the whole pot.')!.answers.map((x) => x.id)).toEqual(['day', 'week', 'goal', 'none'])
  })
  test('its sentences name the limits that are paid by', () => {
    for (const c of [{ every: 'hour' }, { every: 'day' }, { every: 'week' }] as const) expect(CAN.pot.says).toContain(`${mostShare(c)}%`)
    expect(CAN.first.says).toContain(`from ${lasting(ROUND_LENGTH.min)} to ${lasting(ROUND_LENGTH.max)}`)
  })
})

describe('a day of the calendar, and who does not earn', () => {
  const notes = (prompt: string) => ask(prompt).notes.map((n) => n.says)
  test('an event on a date cannot be set before the launch, and that is said', () => {
    for (const text of ['zombies in a mall. saturday 8pm utc big shootout tournament for 2 hours, top 10 split half of the pot', 'zombies in a mall. on friday 9pm one time event, 3 hours, the best 8 win']) expect(notes(text).join(' '), text).toContain('An event on a day of the calendar can be added once the coin is out.')
    expect(contestsIn('a dark town. saturday night fever music')).toEqual([])
  })
  test('at the launch itself it is as early as an event can be', () => {
    expect(contestsIn('opening event right at launch, 1 hour, one winner, gets 10% of the event savings')).toMatchObject([{ kind: 'event', lasts: 60, share: 10, winners: 1 }])
  })
  test('"no coins for second place" is nothing that a build could leave out', () => {
    const never = (prompt: string) => linesIn(prompt).never
    expect(never('kart race on the moon, win a race = 200 coins, no coins for second place')).toEqual([])
    expect(never('a boss gives 500 coins, no wait, 300 coins')).toEqual([])
    expect(never('kart race on the moon, no blood').join()).toMatch(/blood/i)
  })
  test('one thing without coins does not silence the others', () => {
    const said = (prompt: string) => ask(prompt).coins
    expect(said('zombies. a boss = 500 coins, no coins for headshots')).toEqual(['a boss = 500 coins'])
    expect(said('zombies with a parrot, the parrot is just for fun, beat the boss and get 50 coins')).toEqual(['beat the boss and get 50 coins'])
    expect(said('zombies, no coins, just for fun')).toEqual([])
    // What is denied does not have to be set.
    expect([...said('zombies in a mall, nobody gets coins for dying'), ...notes('zombies in a mall, nobody gets coins for dying')]).toEqual([])
  })
})
