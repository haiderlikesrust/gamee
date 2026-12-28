import { describe, expect, test, vi } from 'vitest'
import { economySchema, treasurySchema, type Buyback, type Economy } from '../src/lib/types'
import { blankEconomy, buybackLacks, describeBuyback, describeBuybacks, describeThen, runsByItself, TREASURY_PLANS, undecided } from '../src/lib/rules'
import { contest, fees, HOUR, kit, plan, rule, SOL, wallet } from './kit'

// "Buy back on every X": when it happens, how much it takes, and what happens when nobody has said anything.

const k = await kit('buyback')
const { L, all, run, treasury } = k
const { noticed } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')
const MINUTE = 60_000
const work = (id: string) => treasury.workPots(id)
const bb = (b: Omit<Buyback, 'id' | 'share'> & { share?: number }, id = 'a'): Buyback => ({ id, share: 100, ...b })
const buyer = wallet()
const game = (buybacks: Buyback[] | undefined, more: Partial<Economy> = {}) => k.game({ treasury: plan({ fees: fees({ burn: 100 }), shop: { prizes: 0, events: 0, burn: 100 }, ...(buybacks && { buybacks }) }), ...more }, { buyers: [buyer] })
const bought = (id: string) => all(`SELECT 1 FROM ledger WHERE game_id = ? AND kind = 'buyback'`, id).length
const inPot = (id: string) => L.pots(id).burn.quote
/** More trading fees for the treasury. */
const income = async (id: string) => { await k.trade(id, buyer, 'buy', 3n * SOL); await k.syncGame(id); await k.earn(id, 60_000_000n) }


describe('on every X', () => {
  test('by the clock: every 30 minutes keeps its rhythm, and never comes twice', async () => {
    const g = await game([bb({ on: 'minutes', every: 30, share: 50 })])
    const all0 = inPot(g.id)
    expect(all0).toBeGreaterThan(20_000_000n)
    await work(g.id)
    expect([bought(g.id), inPot(g.id)]).toEqual([0, all0])
    k.pass(29 * MINUTE); await work(g.id)
    expect(bought(g.id)).toBe(0)
    expect(k.games.gameDetail(k.row(g.id)).buybacks).toEqual([{ id: 'a', text: 'Every 30 minutes, 50% of the buyback money buys RAIN, which is then burned.', part: expect.closeTo(29 / 30, 2), next: 'In about a minute' }])
    k.pass(3 * MINUTE); await work(g.id); await work(g.id)
    expect(bought(g.id)).toBe(1)
    expect(inPot(g.id)).toBe(all0 - all0 / 2n)
    expect(L.done(g.id).burned).toBeGreaterThan(0n)
    // It came two minutes late, and the next one is due half an hour after the first was, not after it came.
    k.pass(29 * MINUTE); await work(g.id)
    expect(bought(g.id)).toBe(2)
    await k.walletFits(g.id)
  })

  test('by matches, runs and players: exactly after so many, and what is beyond counts for the next', async () => {
    const g = await game([bb({ on: 'runs', every: 3, share: 50 })])
    for (let i = 0; i < 5; i++) k.played(g.id, wallet(), 100)
    await work(g.id)
    // Runs from before the rule was there do not count.
    expect(k.games.gameDetail(k.row(g.id)).buybacks![0]).toMatchObject({ part: 0, next: '0 of 3 runs' })
    for (let i = 0; i < 2; i++) k.played(g.id, wallet(), 100)
    k.played(g.id, wallet(), 100, { accepted: false })
    k.pass(HOUR); await work(g.id)
    expect([bought(g.id), k.games.gameDetail(k.row(g.id)).buybacks![0]!.next]).toEqual([0, '2 of 3 runs'])
    for (let i = 0; i < 3; i++) k.played(g.id, wallet(), 100)
    await work(g.id)
    expect([bought(g.id), k.games.gameDetail(k.row(g.id)).buybacks![0]!.next]).toEqual([1, '2 of 3 runs'])

    const m = await game([bb({ on: 'matches', every: 2, share: 50 }), bb({ on: 'players', every: 2, share: 50 }, 'b')])
    await work(m.id)
    const match = (id: string, why: string | null) => run(`INSERT INTO matches(id, game_id, version_n, way, kind, met, began_at, ended_at, why, created_at) VALUES(?,?,1,'versus','last','open',1,?,?,1)`, `${m.id}-${id}`, m.id, why ? 2 : null, why)
    match('1', 'last'); match('2', 'lost'); match('3', null)
    k.played(m.id, buyer, 5); k.played(m.id, buyer, 5)
    k.pass(HOUR); await work(m.id)
    expect([bought(m.id), ...k.games.gameDetail(k.row(m.id)).buybacks!.map((b) => b.next)]).toEqual([0, '1 of 2 matches', '1 of 2 new players'])
    match('4', 'time')
    await work(m.id)
    expect([bought(m.id), ...k.games.gameDetail(k.row(m.id)).buybacks!.map((b) => b.next)]).toEqual([1, '0 of 2 matches', '1 of 2 new players'])
  })

  test('by trades: real ones, and not because SOL got more expensive', async () => {
    const g = await game([bb({ on: 'volume', every: 100 })])
    await work(g.id)
    const r = k.row(g.id)
    run('UPDATE games SET market_cap_usd = market_cap_usd * 3, volume_usd = volume_usd * 3 WHERE id = ?', g.id)
    k.pass(HOUR); await work(g.id)
    expect(bought(g.id)).toBe(0)
    run('UPDATE games SET market_cap_usd = ?, volume_usd = ? WHERE id = ?', r.market_cap_usd, r.volume_usd + 99, g.id)
    await work(g.id)
    expect([bought(g.id), k.games.gameDetail(k.row(g.id)).buybacks![0]!.next]).toEqual([0, '$99 of $100 traded'])
    await k.trade(g.id, buyer, 'buy', 2n * SOL); await k.syncGame(g.id)
    await work(g.id)
    expect(bought(g.id)).toBe(1)
  })

  test('by the market cap: up and down around the same place does not count again', async () => {
    const g = await game([bb({ on: 'cap', every: 1000 })])
    await work(g.id)
    const cap = k.row(g.id).market_cap_usd, price = k.row(g.id).price_quote
    const n: number[] = []
    // What the buyback itself has added, 5% at most, is no growth.
    for (const more of [900, 1100, 200, 1900, 1100, 2400]) {
      await income(g.id)
      run('UPDATE games SET market_cap_usd = ?, price_quote = ? WHERE id = ?', cap + more, price * (cap + more) / cap, g.id)
      k.pass(HOUR); await work(g.id)
      n.push(bought(g.id))
    }
    expect(n).toEqual([0, 1, 1, 1, 1, 2])
  })

  test('by what players do: a rule counts all players together, only runs that count, and only what players may do', async () => {
    const g = await game(undefined, { rules: [rule({ id: 'won', when: { on: 'streak', days: 2 }, then: [{ do: 'buyback', each: 3, share: 100 }], limit: { times: 1, per: 'day' } })] })
    await work(g.id)
    const again = async (n: number) => { for (let i = 0; i < n; i++) { const w = wallet(); noticed(k.row(g.id), w, await standingOf(k.row(g.id), w), { on: 'streak', days: 2, lasted: 60_000 }) } }
    await again(2)
    k.pass(2 * HOUR); await work(g.id)
    const view = k.games.gameDetail(k.row(g.id)).buybacks!
    expect([bought(g.id), view.length, view[0]!.next, view[0]!.text]).toEqual([0, 1, '2 of 3 times', expect.stringMatching(/^Every 3 times .+, counted over all players, all of the buyback money buys RAIN, which is then burned\./)])
    await again(1)
    await work(g.id)
    expect(bought(g.id)).toBe(1)
    // Nobody was given anything.
    expect(all('SELECT 1 FROM gifts WHERE game_id = ?', g.id)).toEqual([])
    expect(all('SELECT 1 FROM rewards WHERE game_id = ?', g.id)).toEqual([])
  })

  test('every run counts for a rule "after a run", although nothing is kept', async () => {
    const g = await game(undefined, { rules: [rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'buyback', each: 2, share: 100 }], limit: { times: 1, per: 'run' } })] })
    await work(g.id)
    for (const r of ['r1', 'r2']) noticed(k.row(g.id), buyer, await standingOf(k.row(g.id), buyer), { on: 'end', run: r, lasted: 40_000 })
    k.pass(HOUR); await work(g.id)
    expect(bought(g.id)).toBe(1)
  })
})

describe('within the money that is set aside', () => {
  test('too little in the pot: it stays due and comes as soon as there is enough, once', async () => {
    const g = await game([bb({ on: 'minutes', every: 60 })])
    await work(g.id)
    k.pass(HOUR); await work(g.id)
    expect([bought(g.id), inPot(g.id)]).toEqual([1, 0n])
    k.pass(3 * HOUR); await work(g.id); await work(g.id)
    expect(bought(g.id)).toBe(1)
    expect(k.games.gameDetail(k.row(g.id)).buybacks![0]!.next).toBe('Waiting until there is enough money for a buyback')
    await income(g.id)
    await work(g.id)
    expect(bought(g.id)).toBe(2)
    await income(g.id)
    k.pass(11 * MINUTE); await work(g.id)
    expect(bought(g.id)).toBe(2)
  })

  test('never the money of winners, builders or events, and never two within ten minutes', async () => {
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 50, events: 20, build: 10, burn: 20 }), contests: [contest()], buybacks: [bb({ on: 'runs', every: 1 })] }) }, { buyers: [buyer, wallet()] })
    await work(g.id)
    const before = L.pots(g.id)
    k.played(g.id, buyer, 5)
    await work(g.id)
    expect(bought(g.id)).toBe(1)
    expect(L.pots(g.id).prizes).toEqual(before.prizes)
    expect(L.pots(g.id).events).toEqual(before.events)
    await income(g.id)
    k.played(g.id, buyer, 5); k.pass(5 * MINUTE)
    await work(g.id)
    expect(bought(g.id)).toBe(1)
  })

  test('two at the same time are one trade, and each takes its part of what the other leaves', async () => {
    const g = await game([bb({ on: 'minutes', every: 10, share: 50 }), bb({ on: 'runs', every: 1, share: 50 }, 'b')])
    await work(g.id)
    const has = inPot(g.id)
    k.played(g.id, buyer, 1); k.pass(10 * MINUTE)
    await work(g.id)
    expect(bought(g.id)).toBe(1)
    expect(Number(inPot(g.id)) / Number(has)).toBeCloseTo(0.25, 3)
  })

  test('a crash before or after the trade never buys twice', async () => {
    for (const real of ['before', 'after'] as const) {
      const g = await game([bb({ on: 'minutes', every: 10 })])
      await work(g.id)
      k.pass(10 * MINUTE)
      const c = k.chain(), buy = c.buyback.bind(c)
      const spy = vi.spyOn(c, 'buyback').mockImplementationOnce(async (...a) => { if (real === 'after') await buy(...a); throw new Error('killed') })
      await work(g.id).catch(() => {})
      spy.mockRestore()
      for (let i = 0; i < 4; i++) { k.pass(MINUTE); await work(g.id) }
      expect([real, bought(g.id)]).toEqual([real, 1])
      await k.walletFits(g.id)
    }
  })

  test('without a rule it runs by itself, every hour, as before', async () => {
    const g = await game(undefined)
    expect(k.games.gameDetail(k.row(g.id)).buybacks).toEqual([{ id: 'itself', text: 'Buybacks run by themselves: every hour, what has come in for them buys RAIN, which is then burned.' }])
    await work(g.id)
    expect([bought(g.id), inPot(g.id)]).toEqual([1, 0n])
  })

  test('nothing set aside: no page promises a buyback', async () => {
    const e = { ...blankEconomy(), treasury: plan({ buybacks: [bb({ on: 'minutes', every: 60 })] }) }
    expect(buybackLacks(e)).toBe(true)
    const g = await k.game(e)
    expect(k.games.gameDetail(k.row(g.id)).buybacks).toBeUndefined()
    k.pass(2 * HOUR); await work(g.id)
    expect(bought(g.id)).toBe(0)
  })
})

describe('when nobody has decided anything', () => {
  const blank = blankEconomy()
  test('a new game runs by itself: half for the best of every day, half for buybacks', () => {
    const { treasury: t } = runsByItself(blank)
    expect([t.fees, t.shop]).toEqual([{ prizes: 50, events: 0, build: 0, burn: 50 }, { prizes: 50, events: 0, burn: 50 }])
    expect(t.contests).toHaveLength(1)
    expect(economySchema.parse(runsByItself(blank))).toEqual(runsByItself(blank))
    expect(describeBuybacks(runsByItself(blank), 'GOW')).toHaveLength(1)
  })
  test('what the creator has decided stays, and nothing is added next to own prizes', () => {
    const own = { ...blank, treasury: { ...blank.treasury, contests: [contest({ id: 'mine' })] } }
    expect(runsByItself(own).treasury.contests.map((c) => c.id)).toEqual(['mine'])
    const match = { ...blank, treasury: { ...blank.treasury, matchPrize: { share: 5 } as never } }
    expect(runsByItself(match).treasury).toMatchObject({ contests: [], fees: { prizes: 50, burn: 50 } })
    const cup = runsByItself(blank, true).treasury
    expect([cup.fees, cup.contests]).toEqual([{ prizes: 0, events: 50, build: 0, burn: 50 }, []])
    for (const p of TREASURY_PLANS.filter((x) => x.id !== 'events')) expect(runsByItself({ ...blank, treasury: p.treasury }).treasury).toEqual(p.treasury)
  })
  test('"save all of it" is a decision too', () => {
    const saving = { ...blank, treasury: { ...blank.treasury, own: true as const } }
    expect([undecided(blank.treasury), undecided(saving.treasury)]).toEqual([true, false])
    expect(runsByItself(saving)).toEqual(saving)
    expect(TREASURY_PLANS.find((p) => p.id === 'events')!.treasury.own).toBe(true)
  })
  test('the shop goes the way of the trades when only the trades were decided', () => {
    const t = runsByItself({ ...blank, treasury: { ...blank.treasury, fees: fees({ prizes: 30, build: 40, burn: 30 }) } }).treasury
    expect([t.fees, t.shop]).toEqual([{ prizes: 30, events: 0, build: 40, burn: 30 }, { prizes: 50, events: 0, burn: 50 }])
  })
})

test('what can be asked for, and how it reads', () => {
  const ok = (b: object) => treasurySchema.safeParse({ ...blankEconomy().treasury, buybacks: [{ id: 'a', ...b }] }).success
  expect([ok({ on: 'minutes', every: 10 }), ok({ on: 'minutes', every: 9 }), ok({ on: 'minutes', every: 50_000 }), ok({ on: 'runs', every: 1 }), ok({ on: 'runs', every: 0 }), ok({ on: 'runs', every: 1.5 }), ok({ on: 'volume', every: 500, share: 101 }), ok({ on: 'words', every: 1 })])
    .toEqual([true, false, false, true, false, false, false, false])
  const says = (b: Omit<Buyback, 'id' | 'share'>, share = 100) => describeBuyback({ ...b, share }, 'GOW')
  expect([says({ on: 'minutes', every: 60 }), says({ on: 'minutes', every: 1440 }, 25), says({ on: 'volume', every: 500 }), says({ on: 'cap', every: 10_000 }), says({ on: 'matches', every: 100 }), says({ on: 'matches', every: 1 }), says({ on: 'players', every: 50 }), says({ on: 'spent', every: 10_000 })]).toEqual([
    'Every hour, all of the buyback money buys GOW, which is then burned.',
    'Every day, 25% of the buyback money buys GOW, which is then burned.',
    'Every $500 traded, all of the buyback money buys GOW, which is then burned.',
    'Every time the market cap has grown by another $10,000, all of the buyback money buys GOW, which is then burned.',
    'Every 100 matches, all of the buyback money buys GOW, which is then burned.',
    'After every match, all of the buyback money buys GOW, which is then burned.',
    'Every 50 new players, all of the buyback money buys GOW, which is then burned.',
    'Every 10,000 GOW spent in the shop, all of the buyback money buys GOW, which is then burned.',
  ])
  expect(describeThen({ do: 'buyback', each: 100, share: 50 }, { symbol: 'GOW', economy: blankEconomy(), moments: [] })).toEqual({ get: false, text: 'every 100th time, all players together, 50% of the buyback money buys GOW, which is then burned' })
  for (const text of [says({ on: 'minutes', every: 60 })]) expect(text).not.toMatch(/profit|price goes|pump|moon/i)
})
