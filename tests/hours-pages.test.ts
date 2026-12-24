import { afterEach, describe, expect, test, vi } from 'vitest'
import { blankForm } from '../src/app/create/form'
import { eventProblems } from '../src/components/rules/events'
import { firstEvening, lanesOf, markText, scaleOf, stillSaid } from '../src/components/rules/evening'
import { crowdStop, eventLine, inUnit, launchEventProblems, lengthFrom, lengthStop, paysLine, rhythmLine, slotAfterLaunch, slotStop, withLength, type PlannedCup } from '../src/components/rules/lengths'
import { chapterLine } from '../src/components/rules/chapters'
import { isBlank, reviveEvents } from '../src/components/rules/draft'
import { chapterOf, problemsOf, refusedField } from '../src/components/rules/problems'
import { isPaying, newsLine, nextEdge, paidIn, paymentLink, tookText, trackRecord } from '../src/components/game/paid'
import { againAt, notYet, placeLine } from '../src/components/game/contest-lines'
import { cardEarning, nextRun, placeUsd, waysOf, winningIn } from '../src/components/game/earn'
import { describeHit } from '../src/components/game/run-host'
import { span } from '../src/components/game/units'
import { learn } from '../src/lib/clock'
import { contestProblem } from '../src/lib/limits'
import { blankEconomy, describeContest, runsByItself } from '../src/lib/rules'
import { economySchema, launchCupSchema, settingsSchema, type ContestView, type Economy, type GameDetail, type RoundResult } from '../src/lib/types'
import { contest, DAY, event, fees, HOUR, kit, plan, UNIT, wallet } from './kit'

// What the pages say about minutes and hours. What the server does with them is in hours.test.ts.

const k = await kit('hours-pages')
const { run, rounds, games, treasury } = k
const play = await import('../src/lib/server/play')
const creator = await import('../src/lib/server/creator')
afterEach(() => { vi.restoreAllMocks() })

const MINUTE = 60_000
const settings = settingsSchema.parse({})
const half = (more = {}) => contest({ id: 'half', name: 'Half hour', every: 'minute', step: 30, share: 5, winners: 3, ...more })
const cup = (more: Partial<PlannedCup> = {}): PlannedCup => ({ ...launchCupSchema.parse({ name: 'First race', after: 60, lasts: 30, share: 15 }), id: 'race', ...more })
const book = (economy: Partial<Economy> = {}, events: PlannedCup[] = []) => ({ economy: { ...blankEconomy(), ...economy }, settings, events })

// ---- The clock -------------------------------------------------------------------

describe('the clock of the server', () => {
  test('a device that is five minutes off counts down to the right moment', () => {
    // Sent at 1000, back at 1200 by a clock that is 300000 behind.
    expect(learn(null, 301_100, 1000, 1200)).toEqual({ by: 300_000, within: 100, at: 1200 })
  })
  test('a fast answer says it better than a slow one, and stays', () => {
    const fast = learn(null, 301_010, 1000, 1020)
    expect(learn(fast, 304_000, 3000, 5000)).toBe(fast)
    const slow = learn(null, 304_000, 3000, 5000)
    expect(learn(slow, 306_010, 6000, 6020)).toMatchObject({ by: 300_000, within: 10 })
  })
  test('when the clock of the device is set, the next answer counts', () => {
    const before = learn(null, 301_010, 1000, 1020)
    expect(learn(before, 302_010, 302_000, 302_020)).toMatchObject({ by: 0 })
    // And an old one is not trusted for ever, because clocks drift.
    expect(learn(before, 300_000 + 11 * 60_000 + 200, 11 * 60_000, 11 * 60_000 + 400)).toMatchObject({ within: 200 })
  })
})

test('a countdown shows its seconds when it is close', () => {
  expect([2 * DAY + 4 * HOUR, 5 * HOUR + 12 * MINUTE, 47 * MINUTE, 10 * MINUTE, 10 * MINUTE - 1000, 9 * MINUTE + 5000, 60_000, 40_000, 0, -5000].map(span))
    .toEqual(['2d 4h', '5h 12m', '47m', '10m', '9:59', '9:05', '1:00', '40s', '0s', '0s'])
})

// ---- The control for a length of time --------------------------------------------

describe('a length of time', () => {
  test('stands in the largest unit that fits, and survives a change of the unit', () => {
    expect([30 * MINUTE, 2 * HOUR, 90 * MINUTE, DAY, 7 * DAY, 10 * DAY].map((ms) => lengthFrom(ms))).toEqual([{ n: 30, unit: 'minute' }, { n: 2, unit: 'hour' }, { n: 90, unit: 'minute' }, { n: 1, unit: 'day' }, { n: 1, unit: 'week' }, { n: 10, unit: 'day' }])
    expect(inUnit({ n: 90, unit: 'minute' }, 'hour', 10 * MINUTE, 28 * DAY)).toEqual({ n: 2, unit: 'hour' })
    expect(inUnit({ n: 1, unit: 'hour' }, 'minute', 10 * MINUTE, 28 * DAY)).toEqual({ n: 60, unit: 'minute' })
    // A week is not 10080 minutes to anybody.
    expect(inUnit({ n: 1, unit: 'week' }, 'minute', 10 * MINUTE, 28 * DAY)).toEqual({ n: 30, unit: 'minute' })
    expect(inUnit({ n: NaN, unit: 'minute' }, 'hour', 10 * MINUTE, 28 * DAY).n).toBeNaN()
  })
  test('says in words what comes out', () => {
    expect(rhythmLine({ every: 'minute', step: 30 }, 'launch')).toBe('Every 30 minutes, the first one starts right after the launch.')
    expect(rhythmLine({ every: 'hour' }, 'new')).toBe('Every hour, the first one starts as soon as you save.')
    expect(rhythmLine({ every: 'day' }, 'new')).toBe('Every day, the first one starts at the next 00:00 UTC.')
    expect(rhythmLine({ every: 'day' }, 'launch')).toMatch(/^Every day, the first one starts right after the launch\. It ends .*00:00 UTC/)
    expect(rhythmLine({ every: 'minute', step: NaN }, 'launch')).toBe('Say how long a round is.')
  })
  test('what is too short or too long has a button for what works', () => {
    expect(lengthStop({ every: 'minute', step: 5 })).toMatchObject({ text: expect.stringContaining('at least 10 minutes'), fixes: [{ patch: { every: 'minute', step: 10 } }] })
    expect(lengthStop({ every: 'week', step: 9 })!.fixes[0]!.patch).toEqual({ every: 'week', step: 4 })
    expect(lengthStop({ every: 'minute', step: 30 })).toBeNull()
  })
  test('a shorter round lowers what it may not pay, and says so', () => {
    const { patch, said } = withLength(contest({ every: 'week', share: 30, winners: 50 }), { n: 30, unit: 'minute' })
    expect(patch).toEqual({ every: 'minute', step: 30, share: 5, winners: 10 })
    expect(said).toBe('A contest shorter than a day can pay 5% of the pot a round at most, so 30% became 5%. It can have 10 winners at most, so 50 became 10.')
    expect(withLength(contest(), { n: NaN, unit: 'minute' }).said).toBeNull()
  })
  test('too many winners an hour: both ways out are good ones', () => {
    const c = half({ step: 10, winners: 10 })
    const stop = crowdStop(c, [])!
    expect(stop.text).toMatch(/60 winners an hour, and a game can have 30/)
    expect(stop.fixes).toHaveLength(2)
    for (const f of stop.fixes) expect(contestProblem({ ...c, ...f.patch })).toBeNull()
    for (const f of stop.fixes) expect(crowdStop({ ...c, ...f.patch }, [])).toBeNull()
    expect(crowdStop(half(), [])).toBeNull()
  })
  test('what it means for the money, with an example that is called one', () => {
    expect(paysLine(half(), null, false)).toBe('Example: with $100 in the prize pot, a round pays about $5.00, at most $20.00 in 24 hours.')
    expect(paysLine(half(), 0, false)).toMatch(/^Example/)
    expect(paysLine(half(), 80, false)).toBe('The prize pot has $80.00 now: about $4.00 a round, at most $16.00 in 24 hours.')
    expect(paysLine(contest({ share: NaN }), 80, false)).toBeNull()
  })
})

// ---- The first hours --------------------------------------------------------------

describe('the first hours of a coin', () => {
  test('nothing is planned until somebody plans it', () => {
    expect(lanesOf(book())).toEqual([])
    expect(blankForm().events).toEqual([])
    expect(isBlank(book())).toBe(true)
    expect(isBlank(book({}, [cup()]))).toBe(false)
  })
  test('contests come first, then events in the order they start, and the line reaches a little further than the last', () => {
    const lanes = lanesOf(book({ treasury: plan({ contests: [contest(), half()] }) }, [cup({ id: 'late', after: 180, lasts: 60 }), cup()]))
    expect(lanes.map((l) => [l.id, l.when])).toEqual([['half', 'Every 30 minutes, from the launch on'], ['day', 'Every day, from the launch on'], ['race', 'An hour after the launch, for 30 minutes'], ['late', '3 hours after the launch, for 4 hours']].map(([id, w]) => [id, id === 'late' ? '3 hours after the launch, for an hour' : w]))
    const { until, marks } = scaleOf(lanes)
    expect(until).toBe(360)
    expect(marks.map(markText)).toEqual(['1 h', '2 h', '3 h', '4 h', '5 h'])
    expect(scaleOf([]).until).toBe(180)
    // One without a time yet does not break the line.
    expect(scaleOf(lanesOf(book({}, [cup({ after: NaN, lasts: NaN })])))).toEqual({ until: 180, marks: [30, 60, 90, 120, 150] })
  })
  test('our suggestion passes every check of the server, and names what it would add', async () => {
    const idea = firstEvening(book(), 'RAIN')!
    expect(idea.contests).toHaveLength(1)
    expect(idea.events.map((e) => [e.after, e.lasts])).toEqual([[60, 30], [180, 60]])
    // Money that nobody has divided finds its way to both by itself.
    expect(idea.treasury).toBeNull()
    const runs = runsByItself({ ...blankEconomy(), treasury: { ...blankEconomy().treasury, contests: idea.contests } }, true).treasury.fees
    expect([runs.prizes > 0, runs.events > 0, Object.values(runs).reduce((a, b) => a + b)]).toEqual([true, true, 100])
    // Three things and what they have in common.
    expect(idea.lines).toHaveLength(4)
    // Whoever has given both nothing is told what would change.
    const mine = firstEvening(book({ treasury: plan({ fees: fees({ burn: 100 }), shop: { prizes: 0, events: 0, burn: 100 }, own: true }) }), 'RAIN')!
    expect([mine.treasury!.fees.prizes > 0, mine.treasury!.fees.events > 0, Object.values(mine.treasury!.fees).reduce((a, b) => a + b), mine.lines.length]).toEqual([true, true, 100, 5])
    expect(idea.lines[3]).toMatch(/^The best run of each player counts\..*Winners must hold 10,000 RAIN\./)
    const economy = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, ...idea.treasury, contests: idea.contests } }
    expect(economySchema.safeParse(economy).success).toBe(true)
    expect(problemsOf({ economy, settings, events: idea.events }, [])).toEqual({})
    // Twice the same is not an idea.
    expect(firstEvening({ economy, settings, events: idea.events }, 'RAIN')).toBeNull()
  })
  test('it leaves alone what a creator has already set', () => {
    const mine = plan({ fees: fees({ prizes: 40, events: 10, burn: 50 }), contests: [half()] })
    const idea = firstEvening(book({ treasury: mine }), 'RAIN')!
    expect(idea.contests).toEqual([])
    expect(idea.treasury).toBeNull()
  })
  test('an event that does not fit says why, and every way out works', () => {
    const early = cup({ after: 10, lasts: 60, share: 50 })
    expect(launchEventProblems([early])).toHaveProperty('events.race.after')
    const stop = slotStop(slotAfterLaunch(early), [], 10 * MINUTE)!
    expect(stop.at).toBe('startsAt')
    expect(stop.fixes.length).toBeGreaterThan(1)
    for (const f of stop.fixes) {
      const slot = { ...slotAfterLaunch(early), ...f.patch }
      expect([f.label, slotStop(slot, [], slot.startsAt)]).toEqual([f.label, null])
    }
    const second = cup({ id: 'b', name: 'Second', after: 70 })
    const clash = slotStop(slotAfterLaunch(second), [slotAfterLaunch(cup())], 70 * MINUTE)!
    expect(clash.fixes).toEqual([{ label: 'Start when “First race” is over, for 1 hour', patch: { startsAt: 90 * MINUTE, endsAt: 150 * MINUTE } }])
    expect(slotStop(slotAfterLaunch({ ...second, share: 5 }), [slotAfterLaunch(cup())], 70 * MINUTE)!.fixes[0]!.label).toBe('Start when “First race” is over')
  })
  test('one that nobody has filled in yet asks for its parts, each at its field', () => {
    const p = problemsOf(book({}, [cup({ name: '', after: NaN, lasts: NaN, share: NaN, winners: NaN, minHold: NaN })]), [])
    expect(Object.keys(p).sort()).toEqual(['after', 'lasts', 'minHold', 'name', 'share', 'winners'].map((f) => `events.race.${f}`))
    expect(Object.values(p).filter((s) => !/^[A-Z].*\.$/.test(s))).toEqual([])
    expect(chapterOf('events.race.after')).toBe('money')
    expect(eventLine({ after: NaN, lasts: NaN })).toBe('Say when it starts and how long it lasts.')
  })
  test('events are kept with the draft, and what is broken in it is left out', () => {
    expect(reviveEvents(JSON.parse(JSON.stringify([cup(), { name: 5 }, null])))).toMatchObject([{ id: 'race', after: 60 }])
    expect(reviveEvents(undefined)).toEqual([])
    expect(chapterLine('money', book({}, [cup()]), { symbol: 'RAIN', moments: [], economy: blankEconomy() }, [])).toMatch(/1 event after the launch: First race\./)
  })
  test('a refusal of the server finds the event it is about', () => {
    const b = book({}, [cup(), cup({ id: 'b', name: 'Second' })])
    expect(refusedField('“Second”: An event that pays 15% needs time.', b)).toMatch(/^events\.b\./)
  })
  test('what the description says about times is offered until it is planned', () => {
    const timed = { contests: [half({ id: 'said-0' })], events: [launchCupSchema.parse({ name: 'Launch event', after: 60, lasts: 30, share: 15 })] }
    expect(stillSaid(timed, book())).toEqual(timed)
    expect(stillSaid(timed, book({ treasury: plan({ contests: [half()] }) }, [cup()]))).toEqual({ contests: [], events: [] })
    expect(stillSaid(undefined, book())).toEqual({ contests: [], events: [] })
  })
})

test('the event form of the studio takes ten minutes for a small event and an hour for a large one', () => {
  const now = Date.now(), at = (startsIn: number, lasts: number, share: number) => eventProblems({ ...event(startsIn, lasts, { share }) }, [], now)
  expect(at(10 * MINUTE, 10 * MINUTE, 5)).toEqual({})
  expect(at(8 * MINUTE, 10 * MINUTE, 5)).toHaveProperty('startsAt')
  expect(at(30 * MINUTE, 30 * MINUTE, 50)).toHaveProperty('startsAt')
  expect(at(HOUR, HOUR, 50)).toEqual({})
})

// ---- What players see --------------------------------------------------------------

const won = (endedAt: number, took: number | null, paid = took !== null): RoundResult => ({ id: String(endedAt), name: 'Half hour', endedAt, paidAt: took === null ? null : endedAt + took, winners: [{ wallet: 'a', rank: 1, coin: '1', paid }] })

describe('who was paid, and how fast', () => {
  test('never sooner than it was', () => {
    expect([200, 14_000, 14_001, 99_000, 100_000, 61 * MINUTE, 3 * HOUR, 5 * DAY].map(tookText)).toEqual(['1 second', '14 seconds', '15 seconds', '99 seconds', '2 minutes', '61 minutes', '3 hours', '5 days'])
    expect(paidIn(won(1000, 14_000))).toBe(14_000)
    expect(paidIn(won(1000, null))).toBeNull()
    expect(paidIn({ ...won(1000, 14_000), winners: [{ wallet: 'a', rank: 1, coin: '1', paid: true }, { wallet: 'b', rank: 2, coin: '1', paid: false }] })).toBeNull()
  })
  test('a record is only claimed from three rounds on, and only when every one of them has it', () => {
    const three = [won(1, 12_000), won(2, 40_000), won(3, 9000)]
    expect(trackRecord(three)).toBe('All of the last 3 rounds with winners were paid within 40 seconds.')
    expect(trackRecord(three.slice(1))).toBeNull()
    // Nothing is claimed while anybody still waits for coins.
    expect(trackRecord([won(4, null), ...three])).toBeNull()
    expect(trackRecord([{ ...won(4, null), winners: [{ wallet: 'a', rank: 1, coin: '1', paid: true }, { wallet: 'b', rank: 2, coin: '1', paid: false }] }, ...three])).toBeNull()
  })
  test('a link only to a payment that is on a chain', () => {
    const real = '5'.repeat(88)
    expect(paymentLink(real, 'mainnet')).toBe(`https://explorer.solana.com/tx/${real}`)
    expect(paymentLink(real, 'devnet')).toBe(`https://explorer.solana.com/tx/${real}?cluster=devnet`)
    expect([paymentLink(real, 'demo'), paymentLink('demo-reward:abc', 'mainnet'), paymentLink(undefined, 'mainnet'), paymentLink('javascript:alert(1)', 'mainnet'), paymentLink(real, undefined)]).toEqual([null, null, null, null, null])
  })
  test('the page asks again right after the next round starts or ends', () => {
    const view = (startsAt: number, endsAt: number) => ({ startsAt, endsAt }) as ContestView
    expect(nextEdge([view(0, 5000), view(3000, 9000)], 1000)).toBe(3000)
    expect(nextEdge([view(0, 5000)], 5000)).toBeNull()
    expect(isPaying({ counting: [{ id: 'a', name: 'A', endedAt: 1000 }], results: [] }, 2000)).toBe(true)
    expect(isPaying({ counting: [], results: [won(1000, null)] }, 1000 + 4 * MINUTE)).toBe(false)
    expect(isPaying({ results: [won(1000, 5000)] }, 2000)).toBe(false)
  })
  test('coins from a rule say when they come', () => {
    const hit = { rule: 'r', given: [{ do: 'coins' as const, coins: 500 }], note: null }
    expect([24, 1, 6].map((h) => describeHit(hit as never, 'RAIN', Infinity, false, h))).toEqual(['That is worth up to 500 RAIN, paid when the day ends.', 'That is worth up to 500 RAIN, paid within the hour.', 'That is worth up to 500 RAIN, paid within 6 hours.'])
    // While payouts are stopped nobody knows when, however often they are paid.
    expect([24, 1, 6].map((h) => describeHit(hit as never, 'RAIN', Infinity, true, h))).toEqual(Array(3).fill('That is worth up to 500 RAIN, paid when payouts run again.'))
  })
})

describe('a round that ends while somebody plays', () => {
  const paying = (contests: Economy['treasury']['contests']) => ({ treasury: plan({ fees: fees({ prizes: 50, events: 50 }), contests }) })
  const finish = async (id: string, sessionId: string, runId: string) => play.endRun(k.row(id), sessionId, runId, { score: 100 })

  test('the run counts for the next round, and the server says so', async () => {
    const who = wallet()
    const g = await k.game(paying([half()]), { buyers: [who] })
    rounds.openRounds(g.id)
    const { sessionId } = await play.startSession(k.row(g.id), who)
    k.pass(29 * MINUTE)
    const { runId } = await play.startRun(k.row(g.id), sessionId, who)
    k.pass(2 * MINUTE)
    const r = await finish(g.id, sessionId, runId)
    expect(r).toMatchObject({ accepted: true, news: [{ name: 'Half hour', next: true }] })
    expect(newsLine(r.news)).toBe('“Half hour” ended while you played, so this run counts for its next round.')
    // It is true: the board of the round that runs now has it.
    expect(games.gameDetail(k.row(g.id)).contests.find((c) => c.id === 'half')!.board).toMatchObject([{ wallet: who, score: 100 }])
  })
  test('nothing is said when the round is still on', async () => {
    const who = wallet()
    const g = await k.game(paying([half()]), { buyers: [who] })
    rounds.openRounds(g.id)
    const { sessionId } = await play.startSession(k.row(g.id), who)
    const { runId } = await play.startRun(k.row(g.id), sessionId, who)
    k.pass(2 * MINUTE)
    expect(await finish(g.id, sessionId, runId)).not.toHaveProperty('news')
  })
  test('an event does not wait for a run', async () => {
    const who = wallet()
    const g = await k.game(paying([]), { buyers: [who] })
    creator.planEvent(k.row(g.id), g.creator, event(HOUR, HOUR, { name: 'First race', share: 5 }))
    k.pass(HOUR + 58 * MINUTE)
    rounds.openRounds(g.id)
    const { sessionId } = await play.startSession(k.row(g.id), who)
    const { runId } = await play.startRun(k.row(g.id), sessionId, who)
    k.pass(4 * MINUTE)
    const r = await finish(g.id, sessionId, runId)
    expect(r.news).toEqual([{ name: 'First race', next: false }])
    expect(newsLine(r.news)).toMatch(/does not count for it/)
  })
  test('the wallet that launched the game has nothing to lose', async () => {
    const g = await k.game(paying([half()]))
    rounds.openRounds(g.id)
    const { sessionId } = await play.startSession(k.row(g.id), g.creator)
    k.pass(29 * MINUTE)
    const { runId } = await play.startRun(k.row(g.id), sessionId, g.creator)
    k.pass(2 * MINUTE)
    expect(await finish(g.id, sessionId, runId)).not.toHaveProperty('news')
  })
})

test('the results name the time of the payment, and in the demo no link', async () => {
  const who = [wallet(), wallet(), wallet()]
  const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [half({ winners: 1 })] }) }, { buyers: who })
  rounds.openRounds(g.id)
  who.forEach((w, i) => k.played(g.id, w, 100 - i))
  k.pass(30 * MINUTE + 20_000)
  await rounds.finishRounds(g.id)
  await treasury.payPending()
  const [first] = games.gameDetail(k.row(g.id)).results
  expect(first).toMatchObject({ name: 'Half hour', winners: [{ wallet: who[0], paid: true }] })
  expect(paidIn(first!)).toBe(20_000)
  expect(first!.winners[0]).not.toHaveProperty('signature')
  expect(BigInt(first!.winners[0]!.coin) > UNIT).toBe(true)
  // The same row on a real chain.
  run(`UPDATE rewards SET signature = ? WHERE game_id = ?`, '5'.repeat(88), g.id)
  const { env } = await import('../src/lib/server/env')
  const before = env().CHAIN_MODE
  ;(env() as { CHAIN_MODE: string }).CHAIN_MODE = 'mainnet'
  try { expect(games.gameDetail(k.row(g.id)).results[0]!.winners[0]!.signature).toBe('5'.repeat(88)) } finally { (env() as { CHAIN_MODE: string }).CHAIN_MODE = before }
})

describe('nobody is told they win when they would not', () => {
  const page = { creator: wallet(), symbol: 'RAIN', pool: { priceUsd: 1 } as GameDetail['pool'] }
  const board = (n: number, me: string) => [me, ...Array.from({ length: n - 1 }, wallet)].map((w, i) => ({ wallet: w, score: 100 - i, tier: 'Everyone', ts: 0 }))
  const view = (c: Partial<ContestView>): ContestView => ({ ...half(), line: '', twist: null, state: 'running', startsAt: 0, endsAt: 30 * MINUTE, prizeUsd: 3, board: [], ...c })

  test('two players are too few for a short round, and enough for a day or a long event', () => {
    const me = wallet(), says = (c: Partial<ContestView>, n: number) => placeLine(view({ board: board(n, me), ...c }), page, me, null)
    const few = 'You are in place 1. It counts once 3 players who can win have a score.', good = 'You are in place 1. That wins if it stays so.'
    expect([says({}, 2), says({}, 3)]).toEqual([few, good])
    expect(says({ every: 'day', step: undefined, endsAt: DAY }, 1)).toBe(good)
    expect([says({ every: 'event', step: undefined }, 2), says({ every: 'event', step: undefined, endsAt: HOUR }, 1)]).toEqual([few, good])
    expect(says({ pays: false }, 3)).toBe('You are in place 1. The prize is still too small to send, so it goes on to the next round.')
  })

  test('the next round is named with the time at which it really starts', () => {
    // Ends on a Wednesday at noon.
    const c = { endsAt: Date.UTC(2027, 0, 13, 12) }
    expect([half(), half({ every: 'day', step: undefined }), half({ every: 'day', step: 3 }), half({ every: 'week', step: 1 })].map((p) => new Date(againAt(c, p)).toISOString().slice(0, 16)))
      .toEqual(['2027-01-13T12:00', '2027-01-14T00:00', '2027-01-14T00:00', '2027-01-18T00:00'])
    expect(againAt({ endsAt: Date.UTC(2027, 0, 14) }, half({ every: 'day', step: undefined }))).toBe(Date.UTC(2027, 0, 14))
  })

  test('a short event says that it needs three players, in the form, in the news and on the page', () => {
    const says = (c: object) => describeContest({ ...half(), every: 'event', sitOut: 0, ...c }, 'RAIN').includes('With fewer than 3 players who could win, the prize goes back into the savings for events.')
    expect([says({ lasts: 10 }), says({ lasts: 60 }), says({ startsAt: 5, endsAt: 5 + 30 * MINUTE }), says({ startsAt: 5, endsAt: 5 + HOUR }), says({})]).toEqual([true, false, true, false, false])
  })

  test('a pot that is too small shows no prize on the card, and the round says that it does not pay', async () => {
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 1, events: 99 }), contests: [half()] }) })
    rounds.openRounds(g.id)
    expect(games.gameDetail(k.row(g.id)).contests[0]).toMatchObject({ pays: false, note: 'The prize pot is still small. Rounds pass their prize on until it is worth sending.' })
    expect(games.gameCard(k.row(g.id)).prize).toMatchObject({ usd: 0 })
    // And nowhere is it something to earn: not among the ways, not for the next run, not on the card.
    const page = games.gameDetail(k.row(g.id))
    expect(waysOf(page)).toMatchObject([{ id: 'half', usd: 0, small: true }])
    expect([nextRun(page, null), placeUsd(page.contests[0]!, 1), cardEarning(games.gameCard(k.row(g.id))).is]).toEqual([null, 0, 'empty'])
  })

  test('after a run, a place that brings something comes first, and the others say what is missing', () => {
    const me = wallet()
    const contests = [view({ id: 'few', board: board(2, me) }), view({ id: 'small', pays: false, board: board(3, me) }), view({ id: 'good', board: [board(1, wallet())[0]!, ...board(3, me)] })]
    expect(winningIn({ contests }, me).map((x) => [x.contest.id, x.place, notYet(x.contest)])).toEqual([
      ['good', 2, null],
      ['few', 1, 'It counts once 3 players who can win have a score.'],
      ['small', 1, 'The prize is still too small to send, so it goes on to the next round.'],
    ])
  })
})
