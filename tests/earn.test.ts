import { describe, expect, test } from 'vitest'
import { cardEarning, coinsIn, earnTitle, firstOfEach, hadIt, holdLine, nextRun, placeUsd, shareLine, standingIn, waysOf, winningIn } from '../src/components/game/earn'
import { ofHundred } from '../src/components/game/first-day'
import { describeHit } from '../src/components/game/run-host'
import { blankContest } from '../src/components/rules/contests'
import { earnExample, earnPlan, earnSummary } from '../src/components/rules/earn-ways'
import { problemsOf } from '../src/components/rules/problems'
import { blankEconomy } from '../src/lib/rules'
import type { ContestView, Economy, GameDetail, PlayerState, RuleHit, RulePot } from '../src/lib/types'
import { settingsSchema } from '../src/lib/types'
import { contest, DAY, fees, kit, plan, rule, SOL, tier, UNIT, wallet } from './kit'

// What the site says about earning has to be what the money rules really do.

const k = await kit('earn')
const { noticed } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')
const { bestRule, earnedBy, payable, rulePot } = await import('../src/lib/server/earn')
const { DUST } = await import('../src/lib/server/treasury')

const pays = (id: string, coins: number, more: object = {}) => rule({ id, when: { on: 'end' }, then: [{ do: 'coins', coins }], ...more })

describe('what is really there', () => {
  const economy: Partial<Economy> = { rules: [pays('end', 40_000)], treasury: plan({ fees: fees({ prizes: 100 }), rulePay: { share: 10, minHold: 0 } }) }

  test('a rule that promises more than there is shows what there is', async () => {
    const ann = wallet()
    const g = await k.game({ ...economy, rules: [pays('end', 1_000_000_000)] }, { buyers: [ann] })
    const pot = rulePot(k.row(g.id))!
    expect(pot).toMatchObject({ rules: ['end'], promised: 0 })
    expect(pot.coins).toBeGreaterThan(0)
    expect(pot.coins).toBeLessThan(1_000_000_000)
    expect(bestRule(k.row(g.id))!.coins).toBe(pot.coins)
  })

  test('no rule, a rule that is switched off and a share of nothing all mean that there is nothing', async () => {
    const none = plan({ fees: fees({ prizes: 100 }), rulePay: { share: 0, minHold: 0 } })
    for (const e of [{ ...economy, rules: [] }, { ...economy, rules: [pays('end', 5, { on: false })] }, { ...economy, treasury: none }]) {
      const g = await k.game(e)
      expect([rulePot(k.row(g.id)), bestRule(k.row(g.id))]).toEqual([null, null])
    }
  })

  test('coins are on their way until the day is over, and then they are earned', async () => {
    const ann = wallet()
    const g = await k.game(economy, { buyers: [ann] })
    expect(earnedBy(ann)).toEqual({ games: [], paidUsd: 0 })
    noticed(k.row(g.id), ann, await standingOf(k.row(g.id), ann), { on: 'end', run: 'one', lasted: 60_000 })
    expect(rulePot(k.row(g.id))!.promised).toBe(40_000)
    const [before] = earnedBy(ann).games
    expect(before).toMatchObject({ game: { slug: g.slug }, paid: 0, payments: [], coming: [{ coins: 40_000, upTo: true }] })

    k.nextDay(1)
    await k.rounds.finishRounds(g.id)
    await k.treasury.payPending()
    const after = earnedBy(ann)
    expect(after.games).toHaveLength(1)
    expect(after.games[0]).toMatchObject({ coming: [], payments: [{ text: 'Coins from rules' }] })
    // Never more than was promised, and exactly what was sent.
    expect(after.games[0]!.paid).toBeGreaterThan(0)
    expect(after.games[0]!.paid).toBeLessThanOrEqual(40_000)
    expect(after.paidUsd).toBeGreaterThan(0)
    // Nobody else sees any of it.
    expect(earnedBy(wallet()).games).toEqual([])
  })
})

describe('a prize is never shown larger than what is paid', () => {
  const both = plan({ fees: fees({ prizes: 100 }), contests: [contest({ share: 20 })], rulePay: { share: 20, minHold: 0 } })

  test('a contest pays what its page said, apart from the little that buying moves the price', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const g = await k.game({ treasury: both }, { buyers: [ann, bob, ann, bob] })
    k.played(g.id, ann, 900)
    k.played(g.id, bob, 500)
    k.rounds.openRounds(g.id)
    const [seen] = k.games.gameDetail(k.row(g.id)).contests
    expect(seen!.prizeUsd).toBeGreaterThan(1)
    expect(k.games.gameCard(k.row(g.id)).prize!.usd).toBe(seen!.prizeUsd)
    // The value of what was paid, at the price the page was made with.
    const price = k.row(g.id).market_cap_usd / 1e9
    k.nextDay(1)
    await k.rounds.finishRounds(g.id)
    const paid = k.all<{ wallet: string; coin: string }>('SELECT wallet, coin FROM rewards WHERE game_id = ? ORDER BY rank', g.id).map((r) => ({ who: r.wallet, usd: (Number(r.coin) / Number(UNIT)) * price }))
    const sum = paid.reduce((n, p) => n + p.usd, 0)
    expect(sum).toBeLessThanOrEqual(seen!.prizeUsd)
    expect(sum).toBeGreaterThan(seen!.prizeUsd * 0.95)
    // What the page says for place 1 counts with every place taken. Here one of three stayed empty, so it is more.
    expect(paid[0]).toMatchObject({ who: ann })
    expect(paid[0]!.usd).toBeGreaterThan(placeUsd(seen!, 1) * 0.95)
  })

  test('what rules gave is not shown as more than the day can pay, also not added up', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const g = await k.game({ treasury: both, rules: [pays('end', 900_000_000), pays('again', 100_000_000)] }, { buyers: [ann, bob] })
    noticed(k.row(g.id), ann, await standingOf(k.row(g.id), ann), { on: 'end', run: 'one', lasted: 60_000 })
    const there = rulePot(k.row(g.id))!
    expect(there.promised).toBe(there.coins)
    const { coming } = await k.games.playerState(k.row(g.id), ann)
    expect(coming).toHaveLength(2)
    const sum = coming.reduce((n, c) => n + c.coins, 0)
    expect(sum).toBeLessThanOrEqual(there.coins)
    expect(sum).toBeGreaterThan(there.coins - 3)
    expect(earnedBy(ann).games[0]!.coming).toEqual(coming)
    k.nextDay(1)
    await k.rounds.finishRounds(g.id)
    const [paid] = k.all<{ coin: string }>('SELECT coin FROM rewards WHERE game_id = ? AND wallet = ?', g.id, ann)
    expect(Number(paid!.coin) / Number(UNIT)).toBeLessThanOrEqual(there.coins)
    expect(Number(paid!.coin) / Number(UNIT)).toBeGreaterThan(there.coins * 0.95)
  })

  test('money that is too little to buy coins with is not shown as a prize', async () => {
    // The fee goes on top of what reaches the price: 1.25%, or what this coin costs right now.
    expect(payable({ fee_bps: 125 }, { quote: DUST - 1n, coin: 5n })).toEqual({ quote: 0n, coin: 5n })
    expect(payable({ fee_bps: 125 }, { quote: SOL, coin: 0n })).toEqual({ quote: (SOL * 10_000n) / 10_125n, coin: 0n })
    expect(payable({ fee_bps: 60 }, { quote: SOL, coin: 0n })).toEqual({ quote: (SOL * 10_000n) / 10_060n, coin: 0n })
    const g = await k.game({ treasury: both, rules: [pays('end', 40_000)] }, { buyers: [] })
    await k.syncGame(g.id)
    await k.earn(g.id, 7_000_000n)
    k.rounds.openRounds(g.id)
    const detail = k.games.gameDetail(k.row(g.id))
    expect(detail.treasury.pots.prizes.usd).toBeGreaterThan(0)
    expect([detail.contests[0]!.prizeUsd, detail.rulePot!.coins, k.games.gameCard(k.row(g.id)).prize!.usd]).toEqual([0, 0, 0])
  })
})

const pot = (p: Partial<RulePot> = {}): RulePot => ({ rules: ['boss', 'lap'], coins: 9000, usd: 9, promised: 0, minHold: 1000, endsAt: DAY, ...p })
const view = (c: Partial<ContestView> = {}): ContestView => ({ ...contest({ winners: 2 }), line: '', twist: null, state: 'running', startsAt: 0, endsAt: DAY / 2, prizeUsd: 5, board: [], ...c })
const game = (g: Partial<GameDetail> = {}) => ({
  creator: 'maker', symbol: 'MOSS', moments: [], pool: { priceUsd: 0.001 }, contests: [], rulePot: null,
  economy: { ...blankEconomy(), rules: [pays('boss', 4000), pays('lap', 50, { when: { on: 'moment', key: 'lap', nth: 1 }, limit: { times: 3, per: 'day' } }), pays('off', 999_999, { on: false })] }, ...g,
}) as unknown as GameDetail
const player = (p: object = {}) => ({ wallet: 'ann', balance: 5000, rules: {}, coming: [] as PlayerState['coming'], ...p })

describe('ways to earn', () => {
  test('the event leads, then the most to win, then rules', () => {
    const g = game({ rulePot: pot(), contests: [view({ id: 'day' }), view({ id: 'week', prizeUsd: 50 }), view({ id: 'late', state: 'waiting' }), view({ id: 'boss-night', every: 'event', prizeUsd: 1 })] })
    expect(waysOf(g).map((w) => w.id)).toEqual(['boss-night', 'week', 'day', 'boss', 'lap'])
    expect(firstOfEach(waysOf(g)).map((w) => w.id)).toEqual(['boss-night', 'week', 'boss', 'day', 'lap'])
  })
  test('an event without a prize does not stand in front of one that pays', () => {
    const g = game({ contests: [view({ id: 'day' }), view({ id: 'party', every: 'event', prizeUsd: 0 })] })
    expect(waysOf(g).map((w) => w.id)).toEqual(['day', 'party'])
  })
  test('a shared prize says what one player gets, with the weights the server pays by', () => {
    for (const split of ['ladder', 'steep', 'even'] as const) {
      const c = view({ winners: 5, split, prizeUsd: 20 })
      k.rounds.splitPot(20_000_000n, 5, split).forEach((x, i) => expect(placeUsd(c, i + 1)).toBeCloseTo(Number(x) / 1e6, 4))
    }
    const who = (c: Partial<ContestView>) => waysOf(game({ contests: [view(c)] }))[0]!.who
    expect(who({ winners: 1 })).toBe('The best player gets it')
    expect(who({ winners: 5, prizeUsd: 20 })).toBe('The best 5 share it, place 1 gets about $8.76')
    expect(who({ winners: 5, prizeUsd: 20, split: 'even' })).toBe('The best 5 get about $4.00 each')
    expect(who({ winners: 5, prizeUsd: 0 })).toBe('The best 5 share it')
  })
  test('nothing is on', () => {
    expect(waysOf(game())).toEqual([])
    expect(nextRun(game(), null)).toBeNull()
    expect(nextRun(game({ contests: [view({ prizeUsd: 0 })], rulePot: pot({ coins: 0 }) }), null)).toBeNull()
  })
  test('a run is not said to bring more than what is left for this player and in the pot', () => {
    const g = game({ rulePot: pot(), contests: [view()] })
    expect(nextRun(g, null)).toEqual({ usd: 5, coins: 4150, endsAt: DAY / 2 })
    expect(nextRun(g, player({ rules: { boss: 0, lap: 1 } }))).toMatchObject({ usd: 5, coins: 50 })
    expect(nextRun({ ...g, rulePot: pot({ coins: 70 }) }, null)).toMatchObject({ coins: 70 })
    expect(nextRun(g, player({ wallet: 'maker' }))).toBeNull()
  })
  test('contests share one pot, so their prizes are not added up', () => {
    const g = game({ contests: [view({ id: 'day' }), view({ id: 'week', prizeUsd: 50, endsAt: DAY * 3 }), view({ id: 'party', every: 'event', prizeUsd: 7, endsAt: DAY })] })
    expect(nextRun(g, null)).toEqual({ usd: 7, coins: 0, endsAt: DAY })
    expect(nextRun({ ...g, contests: g.contests.slice(0, 2) }, null)).toEqual({ usd: 50, coins: 0, endsAt: DAY * 3 })
  })
  test('five times a day is all that rules pay one player', () => {
    const g = game({ rulePot: pot() })
    const claims = (n: number, at = DAY) => player({ rules: { boss: 0, lap: 3 }, coming: Array.from({ length: n }, () => ({ text: '', coins: 50, upTo: true, at })) })
    expect([nextRun(g, claims(0)), nextRun(g, claims(4)), nextRun(g, claims(5)), nextRun(g, claims(5, 0))].map((n) => n?.coins)).toEqual([150, 50, undefined, 150])
  })
  test('a rule for a tier takes as many coins as the tier', () => {
    const g = game({ rulePot: pot(), economy: { ...blankEconomy(), tiers: [...blankEconomy().tiers, tier('gold', 100_000)], rules: [pays('boss', 4000, { who: { tier: 'gold' } }), pays('lap', 50)] } })
    expect(waysOf(g).map((w) => [w.id, w.minHold])).toEqual([['boss', 100_000], ['lap', 1000]])
    expect(holdLine(waysOf(g), 'MOSS')!.text).toBe('1,000 to 100,000 MOSS')
    expect(nextRun(g, player({ rules: { boss: 1, lap: 1 } }))).toMatchObject({ coins: 50 })
  })
  test('somebody who holds too little for one of them only sees the others', () => {
    const g = game({ rulePot: pot({ minHold: 10_000 }), contests: [view()] })
    expect(nextRun(g, player({ rules: { boss: 1 } }))).toMatchObject({ usd: 5, coins: 0 })
  })
  test('what is missing before a run can pay', () => {
    const ways = waysOf(game({ rulePot: pot(), contests: [view({ minHold: 2000 })] }))
    expect([null, player({ wallet: 'maker' }), player({ balance: 400 }), player()].map((p) => standingIn({ creator: 'maker' }, ways, p)))
      .toEqual([{ is: 'nobody' }, { is: 'creator' }, { is: 'short', need: 1000, more: 600 }, { is: 'ready', need: 2000 }])
    expect(holdLine(ways, 'MOSS')).toEqual({ text: '1,000 to 2,000 MOSS', most: 2000 })
    expect(holdLine(waysOf(game({ contests: [view()] })), 'MOSS')).toBeNull()
  })
  test('a rule that this player has used up says so, and one that is closed for another reason does not', () => {
    const rules = [pays('boss', 4000), pays('lap', 50, { limit: { times: 1, per: 'ever' } }), pays('crew', 70, { who: { group: 'crew' } })]
    const g = game({ rulePot: pot({ rules: ['boss', 'lap', 'crew'] }), economy: { ...blankEconomy(), groups: [{ id: 'crew', name: 'Crew' }] as Economy['groups'], rules } })
    const had = (p: Partial<PlayerState> | null) => ['boss', 'lap', 'crew'].map((id) => hadIt(g, waysOf(g).find((w) => w.id === id)!, p && player({ groups: [], ...p }) as unknown as PlayerState))
    expect(had({})).toEqual(['You have had it today.', 'You have had it.', null])
    expect(had({ groups: ['Crew'], rules: { boss: 1 } })).toEqual([null, 'You have had it.', 'You have had it today.'])
    for (const p of [null, { wallet: null }, { wallet: 'maker' }, { balance: 10 }]) expect(had(p)).toEqual([null, null, null])
  })
  test('the title claims nothing when there is nothing to earn', () => {
    expect([earnTitle(game()), earnTitle(game({ contests: [view()] }))]).toEqual(['Earning MOSS', 'Earn MOSS here'])
  })
  test('a place counts only where it wins something', () => {
    const board = ['x', 'y', 'ann'].map((w, i) => ({ wallet: w, score: 9 - i })) as ContestView['board']
    const g = game({ contests: [view({ id: 'two', board }), view({ id: 'three', winners: 3, board })] })
    expect(winningIn(g, 'ann').map((x) => [x.contest.id, x.place])).toEqual([['three', 3]])
    expect(winningIn(g, null)).toEqual([])
  })
})

test('a card says what is there: a prize, coins from a rule, an empty pot, or nothing', () => {
  const prize = { usd: 5, endsAt: 1, name: 'Best of the day', event: false }
  const rulePay = { coins: 300, usd: 0.3, endsAt: 2 }
  expect([{ prize, rulePay }, { prize: { ...prize, usd: 0.004 }, rulePay }, { prize: { ...prize, usd: 0 }, rulePay: null }, { prize: null, rulePay: null }].map((c) => cardEarning(c).is)).toEqual(['win', 'earn', 'empty', 'nothing'])
})

describe('sentences', () => {
  const hit = (given: RuleHit['given'], note: string | null = null): RuleHit => ({ rule: 'r', given, note })
  test('coins that may still shrink are never said to be there already', () => {
    const coins = hit([{ do: 'coins', coins: 300 }])
    expect(describeHit(coins, 'LAMP')).toBe('That is worth up to 300 LAMP, paid when the day ends.')
    expect(describeHit(coins, 'LAMP', 120)).toBe('That is worth up to 120 LAMP, paid when the day ends.')
    expect(describeHit(coins, 'LAMP', 0)).toBe('It would pay LAMP, but the pot for today is still empty.')
    expect(describeHit(hit([{ do: 'item', item: 'hat', name: 'Hat' }, { do: 'coins', coins: 5 }]), 'LAMP')).toBe('You got Hat for free. It is also worth up to 5 LAMP, paid when the day ends.')
    expect(describeHit(hit([]), 'LAMP')).toBeNull()
    expect(coinsIn([coins, coins])).toBe(600)
  })
  test('how much of it stays when the day is over', () => {
    const said = (p: Partial<RulePot>) => shareLine({ rulePot: pot(p), symbol: 'MOSS' })
    expect(said({ coins: 0 })).toContain('It fills with trading.')
    expect(said({ promised: 100 })).toContain('enough for everybody')
    expect(said({ promised: 18_000 })).toContain('about 50% of theirs')
    expect(shareLine({ rulePot: null, symbol: 'MOSS' })).toBeNull()
  })
})

describe('for the creator', () => {
  const e = (t: Partial<Economy['treasury']> = {}, rules: Economy['rules'] = []): Economy => ({ ...blankEconomy(), treasury: plan(t), rules })
  const paid = fees({ prizes: 50, events: 50 })
  const FEES = { treasury: 15, total: 125 }
  test('what stops players from earning', () => {
    expect(earnPlan(blankEconomy(), null).missing).toBe('way')
    const none = plan({ fees: fees({ build: 100 }), shop: { prizes: 0, events: 0, burn: 100 }, contests: [contest()] })
    expect(earnPlan({ ...blankEconomy(), treasury: none }, null).missing).toBe('money')
    expect(earnPlan(e({ fees: paid, rulePay: { share: 0, minHold: 0 } }, [pays('a', 5)]), null).missing).toBe('limit')
    expect(earnPlan(e({ fees: paid, contests: [contest()] }), null).missing).toBeNull()
    // A shop that sells nothing brings nothing.
    expect(earnPlan(e({ fees: fees({ build: 100 }), shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest()] }), null).missing).toBe('money')
    const live = (prizeUsd: number, usd = 0) => ({ contests: [view({ every: 'event', prizeUsd })], treasury: { pots: { prizes: { usd: 0 }, events: { usd } } } }) as unknown as GameDetail
    const nothing = e({ fees: fees({ build: 100 }), shop: { prizes: 0, events: 0, burn: 100 } })
    expect([earnPlan(nothing, live(0)), earnPlan(nothing, live(0, 4)), earnPlan(nothing, live(3))].map((p) => p.missing)).toEqual(['savings', null, null])
  })
  test('a contest and an event that somebody starts by hand have no number in them', () => {
    const c = blankContest()
    expect([c.name, c.share, c.winners, c.minHold]).toEqual(['', NaN, NaN, NaN])
    const economy = e({ fees: paid, contests: [c] })
    expect(Object.keys(problemsOf({ economy, settings: settingsSchema.parse({}) }))).toEqual(expect.arrayContaining(['name', 'share', 'winners', 'minHold'].map((f) => `contests.${c.id}.${f}`)))
  })
  test('the short line', () => {
    expect(earnSummary(earnPlan(blankEconomy(), null))).toBeNull()
    expect(earnSummary(earnPlan(e({ fees: paid, contests: [contest(), contest({ id: 'b' })] }, [pays('a', 5)]), null))).toBe('2 contests, 1 rule')
    expect(earnSummary(earnPlan(e({ fees: paid, rulePay: { share: 0, minHold: 0 }, contests: [contest()] }, [pays('a', 5)]), null))).toBe('1 contest')
    expect(earnSummary(earnPlan(e({ fees: paid, rulePay: { share: 0, minHold: 0 } }, [pays('a', 5)]), null))).toBe('Rules may pay nothing')
  })
  test('the example uses the split as it is, and says that it is one', () => {
    expect(earnExample(e({ fees: paid, contests: [contest({ share: 10 })] }), FEES)).toBe('Example: after $10,000 of trading with the first version built, your split has put $7.50 in the prize pot and $7.50 in the event pot. From that, “Best of the day” pays $0.75 the first time, before the 1.25% fee for buying the coins.')
    // $15 in the pot, 5% of it for the winner, and a fifth of that is held back for a price that goes up.
    expect(earnExample(e({ fees: fees({ prizes: 100 }), matchPrize: { share: 5, minHold: 10_000 } }), FEES)).toContain('the winner of the first full match gets coins for about $0.60, before the 1.25% fee')
    expect(earnExample(e({ fees: fees({ build: 100 }) }), FEES)).toBe('Example: after $10,000 of trading with the first version built, your split leaves nothing for players.')
    expect(earnExample(e({ fees: fees({ prizes: 100 }), contests: [contest({ share: NaN })] }), FEES)).not.toContain('NaN')
  })
  test('a hundred dollars of trading, divided as the fees are', () => {
    const fees = { totalBps: 125, creatorBps: 30, protocolBps: 95, lpBps: 0 }, round = (x: object) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Number((v as number).toFixed(4))]))
    expect(round(ofHundred({ fees, prizes: { open: true } }, undefined))).toEqual({ treasury: 0.15, ai: 0.15, others: 0.95 })
    // Until the AI has built the first version, all of the game's part pays the AI.
    expect(round(ofHundred({ fees, prizes: { open: false, progress: 0, state: 'waiting' } }, undefined))).toEqual({ treasury: 0, ai: 0.3, others: 0.95 })
  })
})
