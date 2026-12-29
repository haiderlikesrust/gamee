import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Contest } from '../src/lib/types'
import { contest, DAY, event, fees, HOUR, kit, plan, SOL, UNIT, wallet } from './kit'

const k = await kit('rounds')
const { all, get, chain, ChainError, L, rounds, treasury } = k
const creator = await import('../src/lib/server/creator')
const { preparePurchase } = await import('../src/lib/server/shop')

const prizes = (contests: Contest[], more = {}) => ({ treasury: plan({ fees: fees({ prizes: 100 }), shop: { prizes: 100, events: 0, burn: 0 }, contests, ...more }) })
const rewards = (id: string) => all<{ wallet: string; rank: number; coin: string; round: string; status: string }>('SELECT * FROM rewards WHERE game_id = ? ORDER BY created_at, round, rank', id)
const winners = (id: string) => rewards(id).map((r) => r.wallet)
const status = (id: string) => all<{ id: string; status: string }>('SELECT id, status FROM rounds WHERE game_id = ? ORDER BY starts_at, id', id).map((r) => r.status)
const refused = (fn: () => unknown) => { try { fn(); return 'accepted' } catch (e) { return (e as { code?: string }).code } }
/** Everything the worker does about money, a few times over. */
async function work(id: string, times = 1) {
  for (let i = 0; i < times; i++) { await rounds.finishRounds(id); await treasury.payPending(); await treasury.workPots(id) }
}
afterEach(() => { vi.restoreAllMocks() })

describe('how a prize is divided', () => {
  test.each(['ladder', 'steep', 'even'] as const)('%s: never more than the prize, and first place never gets less', (split) => {
    for (const [pot, n] of [[1_000_000_007n, 5], [7n, 50], [999_999_999_999n, 50], [1n, 3]] as const) {
      const parts = rounds.splitPot(pot, n, split)
      expect(parts).toHaveLength(n)
      const sum = parts.reduce((a, b) => a + b, 0n)
      expect(sum <= pot && sum > pot - BigInt(n)).toBe(true)
      expect(parts.every((p, i) => i === 0 || p <= parts[i - 1]!)).toBe(true)
    }
    expect(rounds.splitPot(0n, 3, split)).toEqual([])
  })
  test('the three ways differ in the way they say', () => {
    expect(rounds.splitPot(1100n, 3, 'ladder')).toEqual([600n, 300n, 199n])
    expect(rounds.splitPot(700n, 3, 'steep')).toEqual([400n, 200n, 100n])
    expect(rounds.splitPot(900n, 3, 'even')).toEqual([300n, 300n, 300n])
  })
})

describe('a daily contest', () => {
  test('pays yesterday once, to the right people, and the wallet agrees with the books', async () => {
    const [ann, bob, cat, dan, poor] = [wallet(), wallet(), wallet(), wallet(), wallet()]
    const g = await k.game(prizes([contest({ minHold: 1000, share: 5 })]), { buyers: [ann, bob, cat, dan] })
    await k.trade(g.id, g.creator, 'buy', 2n * SOL)
    rounds.openRounds(g.id)
    const at = Date.now()
    k.played(g.id, g.creator, 9000)
    k.played(g.id, k.row(g.id).treasury, 8500)
    k.played(g.id, poor, 8000)
    k.played(g.id, null, 7500)
    k.played(g.id, dan, 7000, { accepted: false })
    k.played(g.id, ann, 500)
    k.played(g.id, ann, 600, { at: at + 1000 })
    k.played(g.id, bob, 400)
    k.played(g.id, cat, 300)
    k.played(g.id, dan, 200)
    k.played(g.id, dan, 99_999, { at: at - DAY })
    k.nextDay(1)
    k.played(g.id, dan, 99_999)

    const before = L.pots(g.id).prizes
    expect(before.quote).toBeGreaterThan(0n)
    await Promise.all([rounds.finishRounds(g.id), rounds.finishRounds(g.id)])
    await rounds.finishRounds(g.id)
    expect(winners(g.id)).toEqual([ann, bob, cat])
    const [first, second] = rewards(g.id)
    expect(BigInt(first!.coin)).toBeGreaterThan(BigInt(second!.coin))
    expect(first!.round).toMatch(/-c-day-2027-01-13$/)

    const buys = all<{ quote: string; coin: string }>(`SELECT quote, coin FROM ledger WHERE kind = 'buyback' AND game_id = ?`, g.id)
    expect(buys).toHaveLength(1)
    expect(-BigInt(buys[0]!.quote)).toBe((before.quote * 5n) / 100n)
    const total = rewards(g.id).reduce((s, r) => s + BigInt(r.coin), 0n)
    expect(total <= BigInt(buys[0]!.coin) && total > BigInt(buys[0]!.coin) - 3n).toBe(true)

    const held = await chain().coinBalance(ann, k.row(g.id).mint!)
    await Promise.all([treasury.payPending(), treasury.payPending()])
    // As if the process died after sending but before writing it down.
    k.run(`UPDATE rewards SET status = 'pending', signature = NULL WHERE wallet = ?`, ann)
    await treasury.payPending()
    expect((await chain().coinBalance(ann, k.row(g.id).mint!)) - held).toBe(BigInt(first!.coin))
    expect(all(`SELECT 1 FROM ledger WHERE kind = 'reward' AND game_id = ?`, g.id)).toHaveLength(3)
    await k.walletFits(g.id)
    expect(k.games.gameDetail(k.row(g.id)).results[0]).toMatchObject({ name: 'Best of the day', winners: [{ wallet: ann, rank: 1, paid: true }, { wallet: bob }, { wallet: cat }] })
  })

  test('the first one starts at the launch, one that is added later starts with the next round', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const g = await k.game(prizes([contest()]), { buyers: [ann, bob] })
    rounds.openRounds(g.id)
    k.played(g.id, ann, 100)
    creator.updateEconomy(k.row(g.id), g.creator, { ...k.games.economyOf(k.row(g.id)), ...prizes([contest(), contest({ id: 'late', name: 'Late one', share: 20 })]) })
    expect(k.games.gameDetail(k.row(g.id)).contests.map((c) => [c.name, c.state])).toEqual([['Best of the day', 'running'], ['Late one', 'waiting']])
    k.nextDay()
    await rounds.finishRounds(g.id)
    expect(rewards(g.id).map((r) => r.round)).toEqual([expect.stringContaining('-c-day-')])
    k.played(g.id, bob, 100)
    k.nextDay()
    await rounds.finishRounds(g.id)
    expect(rewards(g.id).map((r) => [/-c-(\w+)-/.exec(r.round)![1], r.wallet])).toEqual([['day', ann], ['day', bob], ['late', bob]])
  })

  test('a creator who changes everything in the middle of a round changes nothing about it', async () => {
    const buyers = Array.from({ length: 5 }, wallet)
    const g = await k.game(prizes([contest({ share: 20, winners: 2 })]), { buyers })
    rounds.openRounds(g.id)
    buyers.forEach((b, i) => k.played(g.id, b, 500 - i))
    const pot = L.pots(g.id).prizes.quote
    const mine = (e: object) => creator.updateEconomy(k.row(g.id), g.creator, { ...k.games.economyOf(k.row(g.id)), ...e })
    mine(prizes([contest({ share: 0.5, winners: 50, minHold: 900_000_000, name: 'Nothing' })]))
    mine({ treasury: plan({ fees: fees({ burn: 100 }), shop: { prizes: 0, events: 0, burn: 100 }, contests: [] }) })
    // New money goes where the new plan says, and the old pot stays what it is.
    await k.trade(g.id, buyers[0]!, 'buy', SOL)
    await k.earn(g.id, 30_000_000n)
    expect(L.pots(g.id).prizes.quote).toBe(pot)
    expect(L.pots(g.id).burn.quote).toBeGreaterThan(0n)
    k.nextDay()
    await rounds.finishRounds(g.id)
    expect(winners(g.id)).toEqual(buyers.slice(0, 2))
    expect(BigInt(get<{ quote: string }>(`SELECT quote FROM ledger WHERE game_id = ? AND kind = 'buyback'`, g.id)!.quote)).toBe(-(pot * 20n) / 100n)
    // It was removed, so there is no next one.
    buyers.forEach((b) => k.played(g.id, b, 9))
    k.nextDay()
    await rounds.finishRounds(g.id)
    expect(rewards(g.id)).toHaveLength(2)
    await k.balanced(g.id)
  })

  test('a contest that is removed and added again on the same day does not get a second round', async () => {
    const ann = wallet()
    const g = await k.game(prizes([contest()]), { buyers: [ann] })
    rounds.openRounds(g.id)
    for (const contests of [[], [contest()], [], [contest({ share: 20 })]]) creator.updateEconomy(k.row(g.id), g.creator, { ...k.games.economyOf(k.row(g.id)), ...prizes(contests) })
    k.played(g.id, ann, 5)
    k.nextDay()
    await work(g.id, 2)
    expect(rewards(g.id)).toHaveLength(1)
  })

  test('ties go to whoever was first, and a minimum score, a minimum holding and sitting out are kept', async () => {
    const [ann, bob, cat, dan] = [wallet(), wallet(), wallet(), wallet()]
    const g = await k.game(prizes([contest({ winners: 1, sitOut: 1, minScore: 50, minHold: 1_000_000 })]), { buyers: [ann, bob, dan] })
    const day = async (scores: [string, number][]) => {
      rounds.openRounds(g.id)
      scores.forEach(([w, s], i) => k.played(g.id, w, s, { at: Date.now() + i * 1000 }))
      k.nextDay(1)
      await rounds.finishRounds(g.id)
      return winners(g.id).at(-1)
    }
    expect(await day([[cat, 900], [ann, 300], [bob, 300]])).toBe(ann) // cat holds nothing
    expect(await day([[ann, 900], [bob, 300], [dan, 200]])).toBe(bob) // ann sits out
    expect(await day([[ann, 900], [bob, 990]])).toBe(ann) // she is back, and now bob sits out
    expect(await day([[bob, 49], [dan, 10]])).toBe(ann) // nobody reached 50, so nothing new
    expect(rewards(g.id)).toHaveLength(3)
    // Somebody who sold everything before the end does not win.
    rounds.openRounds(g.id)
    k.played(g.id, dan, 500)
    await k.trade(g.id, dan, 'sell', await chain().coinBalance(dan, k.row(g.id).mint!))
    k.nextDay(1)
    await rounds.finishRounds(g.id)
    expect(rewards(g.id)).toHaveLength(3)
  })

  test('best or total, with boosts or without', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const one = { winners: 1, share: 5 }
    const g = await k.game(prizes([
      contest({ ...one, id: 'best' }), contest({ ...one, id: 'total', measure: 'total' }),
      contest({ ...one, id: 'boosted', boosts: true }), contest({ ...one, id: 'boosted-total', boosts: true, measure: 'total' }),
    ]), { buyers: [ann, bob] })
    rounds.openRounds(g.id)
    k.played(g.id, ann, 300, { plain: 100 })
    k.played(g.id, bob, 200, { plain: 200 })
    k.played(g.id, ann, 90, { plain: 90 })
    k.played(g.id, ann, 50, { plain: null }) // from before there was a plain score
    k.nextDay()
    await rounds.finishRounds(g.id)
    const won = Object.fromEntries(rewards(g.id).map((r) => [/-c-(.+)-2027/.exec(r.round)![1], r.wallet]))
    expect(won).toEqual({ best: bob, total: ann, boosted: ann, 'boosted-total': ann })
  })
})

test('a weekly contest runs from Monday to Monday', async () => {
  expect(new Date(rounds.utcWeek(Date.UTC(2027, 0, 17, 23, 59))).toISOString()).toBe('2027-01-11T00:00:00.000Z')
  expect(new Date(rounds.utcWeek(Date.UTC(2027, 0, 18))).toISOString()).toBe('2027-01-18T00:00:00.000Z')
  const ann = wallet()
  const g = await k.game(prizes([contest({ id: 'week', every: 'week', share: 50 })]), { buyers: [ann] })
  rounds.openRounds(g.id)
  k.played(g.id, ann, 10)
  const monday = rounds.utcWeek(Date.now()) + 7 * DAY
  while (Date.now() + DAY < monday) { k.nextDay(); await rounds.finishRounds(g.id) }
  expect(rewards(g.id)).toHaveLength(0)
  vi.setSystemTime(monday + 60_000)
  await rounds.finishRounds(g.id)
  expect(rewards(g.id)).toHaveLength(1)
  expect(status(g.id)).toEqual(['done', 'running'])
})

describe('when something goes wrong', () => {
  const running = async () => {
    const ann = wallet()
    const hat = { id: 'hat', name: 'Hat', description: '', price: 5000, kind: 'unlock' as const, effect: { key: 'damage', value: 1.2 } }
    const g = await k.game({ ...prizes([contest({ share: 20 })]), items: [hat] }, { buyers: [ann] })
    rounds.openRounds(g.id)
    k.played(g.id, ann, 10)
    return { ...g, ann }
  }
  const start = async () => { const g = await running(); k.nextDay(); return g }
  const buys = (id: string) => all(`SELECT 1 FROM ledger WHERE kind = 'buyback' AND game_id = ?`, id).length

  test('an unknown outcome keeps the round open and repeats the same amount under the same id', async () => {
    const g = await start()
    const spy = vi.spyOn(chain(), 'buyback').mockRejectedValueOnce(new Error('socket hang up'))
    await expect(rounds.finishRounds(g.id)).rejects.toThrow('socket hang up')
    expect(status(g.id)[0]).toBe('paying')
    expect(rewards(g.id)).toHaveLength(0)
    L.post({ gameId: g.id, account: 'treasury', kind: 'treasury_fee', usd: 0, quote: SOL, ref: 'more-fees', to: 'prizes' })
    await rounds.finishRounds(g.id)
    expect(spy.mock.calls[1]!.slice(1)).toEqual(spy.mock.calls[0]!.slice(1))
    expect([buys(g.id), rewards(g.id).length]).toEqual([1, 1])
  })

  test('money that was sent before the crash is found again, not sent twice', async () => {
    const g = await start()
    const real = chain().buyback.bind(chain())
    vi.spyOn(chain(), 'buyback').mockImplementationOnce(async (...a) => { await real(...a); throw new Error('killed') })
    await expect(rounds.finishRounds(g.id)).rejects.toThrow('killed')
    await rounds.finishRounds(g.id)
    expect(buys(g.id)).toBe(1)
    await k.walletFits(g.id)
  })

  test('a refusal means the round goes on with the coins the pot already has', async () => {
    vi.spyOn(chain(), 'buyback').mockRejectedValue(new ChainError('too_big', 'Too big.'))
    const rich = await running()
    const { signable } = await preparePurchase(k.row(rich.id), rich.ann, 'hat')
    await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, rich.ann)
    k.nextDay()
    await rounds.finishRounds(rich.id)
    expect([buys(rich.id), status(rich.id)[0]]).toEqual([0, 'done'])
    expect(rewards(rich.id).map((r) => r.coin)).toEqual([String(1000n * UNIT)])
    // With no coins in the pot there is nothing to pay, and the creator hears why.
    const poor = await start()
    await rounds.finishRounds(poor.id)
    expect([buys(poor.id), rewards(poor.id).length, status(poor.id)[0]]).toEqual([0, 0, 'done'])
    expect(all('SELECT 1 FROM moves')).toHaveLength(0)
    expect(all(`SELECT 1 FROM events WHERE game_id = ? AND message LIKE '%could not be bought%'`, poor.id)).toHaveLength(1)
  })

  test('a network that stays away for hours does not hold the round forever, and the purchase is still settled', async () => {
    const g = await start()
    const spy = vi.spyOn(chain(), 'buyback').mockImplementation(async () => { throw new Error('no answer') })
    await expect(rounds.finishRounds(g.id)).rejects.toThrow('no answer')
    k.pass(3 * HOUR)
    await rounds.finishRounds(g.id)
    expect(status(g.id)[0]).toBe('done')
    spy.mockRestore()
    const pot = L.pots(g.id).prizes.coin
    await treasury.workPots(g.id)
    expect(L.pots(g.id).prizes.coin).toBeGreaterThan(pot)
    await k.walletFits(g.id)
  })

  test('a purchase that arrived without an answer is found on the chain, and the winners get its coins', async () => {
    const g = await start()
    const real = chain().buyback.bind(chain())
    const spy = vi.spyOn(chain(), 'buyback').mockImplementation(async (...a) => { await real(...a); throw new Error('no answer') })
    await expect(rounds.finishRounds(g.id)).rejects.toThrow('no answer')
    await rounds.finishRounds(g.id)
    expect(spy).toHaveBeenCalledTimes(1)
    expect([buys(g.id), status(g.id)[0], rewards(g.id).length > 0]).toEqual([1, 'done', true])
    await treasury.payPending()
    await k.walletFits(g.id)
  })

  test('the smaller of books and wallet is spent', async () => {
    const g = await start()
    const pot = L.pots(g.id).prizes.quote
    vi.spyOn(chain(), 'spendable').mockResolvedValue(pot / 2n)
    await rounds.finishRounds(g.id)
    const spent = -BigInt(get<{ quote: string }>(`SELECT quote FROM ledger WHERE game_id = ? AND kind = 'buyback'`, g.id)!.quote)
    expect(spent).toBe(((pot - (pot - pot / 2n)) * 20n) / 100n)
  })

  test('nothing happens on a real chain while payouts are off', async () => {
    const g = await start()
    const saved = { ...process.env }
    Object.assign(process.env, { CHAIN_MODE: 'devnet', PAYOUTS_ENABLED: 'false', OPS_WALLET: g.creator, TREASURY_SEED: 'x'.repeat(40), SESSION_SECRET: 'y'.repeat(40) })
    vi.resetModules()
    try {
      const [r, t] = [await import('../src/lib/server/rounds'), await import('../src/lib/server/treasury')]
      await r.finishRounds(g.id)
      await t.workPots(g.id)
      await t.payPending()
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]
      Object.assign(process.env, saved)
      vi.resetModules()
    }
    expect([status(g.id), rewards(g.id)]).toEqual([['running'], []])
  })
})

describe('events', () => {
  const saving = { treasury: plan({}) }

  test('are planned in time, never overlap, and can be called off until they start', async () => {
    const g = await k.game(saving, { manifest: { params: { speed: 1 }, dials: [{ key: 'speed', label: 'Speed', hint: '', min: 0.5, max: 2, step: 0.5 }] } })
    const add = (startsIn: number, lasts: number, c = {}) => creator.planEvent(k.row(g.id), g.creator, event(startsIn, lasts, c))
    const code = (startsIn: number, lasts: number, c = {}) => refused(() => add(startsIn, lasts, c))
    expect(code(10 * 60_000, HOUR)).toBe('too_soon')
    expect(code(61 * DAY, HOUR)).toBe('too_far')
    expect(code(2 * HOUR, HOUR / 2)).toBe('bad_length')
    expect(code(2 * HOUR, 15 * DAY)).toBe('bad_length')
    expect(code(2 * HOUR, HOUR, { twist: { dials: { speed: 3 }, look: {} } })).toBe('dial_range')
    expect(code(2 * HOUR, HOUR, { name: 'Free coins at rain.com' })).toBe('bad_words')
    expect(refused(() => creator.planEvent(k.row(g.id), wallet(), event(2 * HOUR, HOUR)))).toBe('not_creator')
    const { id } = add(2 * HOUR, 2 * HOUR, { share: 10 })
    expect(code(3 * HOUR, 2 * HOUR)).toBe('overlap')
    expect(code(4 * HOUR, HOUR, { share: 10 })).toBe('accepted')
    creator.callOffEvent(k.row(g.id), g.creator, id)
    expect(refused(() => creator.callOffEvent(k.row(g.id), g.creator, id))).toBe('no_event')
    for (let i = 0; i < 4; i++) add((6 + 2 * i) * HOUR, HOUR, { share: 10 })
    expect(code(40 * HOUR, HOUR)).toBe('too_many')
    k.pass(4.5 * HOUR)
    expect(refused(() => creator.callOffEvent(k.row(g.id), g.creator, all<{ id: string }>(`SELECT id FROM rounds WHERE game_id = ? AND status = 'waiting' ORDER BY starts_at`, g.id)[0]!.id))).toBe('started')
    expect(k.games.gameDetail(k.row(g.id)).changes.map((c) => c.text).join('\n')).toMatch(/The event “Boss weekend” is called off\.[\s\S]*New event, “Boss weekend”, on \d+ \w+ from \d\d:\d\d to \d\d:\d\d UTC\. The 3 best players share 10% of the event pot\./)
  })

  test('the prize is set aside at the start, paid to the winners, and what nobody wins goes back', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const g = await k.game(saving, { buyers: [ann, bob] })
    const { id } = creator.planEvent(k.row(g.id), g.creator, event(HOUR, 2 * HOUR, { winners: 2 }))
    const pot = L.pots(g.id).events.quote
    k.pass(HOUR)
    await rounds.finishRounds(g.id)
    expect(get<{ quote: string; status: string }>('SELECT quote, status FROM rounds WHERE id = ?', id)).toEqual({ quote: String(pot / 2n), status: 'running' })
    expect(treasury.free(g.id, 'events').quote).toBe(pot - pot / 2n)
    // New savings and a new plan do not touch it.
    creator.updateEconomy(k.row(g.id), g.creator, { ...k.games.economyOf(k.row(g.id)), ...prizes([]) })
    k.played(g.id, bob, 999)
    k.played(g.id, ann, 50, { event: id })
    k.pass(2 * HOUR)
    k.played(g.id, bob, 60, { event: id, at: Date.now() + 1 })
    // Runs that ended in the last moment may still be on their way, so nothing is decided yet.
    await work(g.id)
    expect(rewards(g.id)).toEqual([])
    k.pass(rounds.COUNTED_AFTER)
    await work(g.id)
    // One person won, so one person gets all of it.
    expect(rewards(g.id)).toMatchObject([{ wallet: ann, rank: 1, round: id, status: 'paid' }])
    expect(L.pots(g.id).events.quote).toBe(pot - pot / 2n)
    expect(L.done(g.id).prizes).toBe(BigInt(rewards(g.id)[0]!.coin))
    await k.walletFits(g.id)

    // Half the savings are gone, so the next one waits until a day after the last one started.
    expect(refused(() => creator.planEvent(k.row(g.id), g.creator, event(HOUR, HOUR)))).toBe('too_much')
    const again = creator.planEvent(k.row(g.id), g.creator, event(DAY, HOUR))
    k.pass(DAY + 1)
    await work(g.id)
    expect(treasury.free(g.id, 'events').quote).toBeLessThan(L.pots(g.id).events.quote)
    k.pass(HOUR + rounds.COUNTED_AFTER)
    await work(g.id)
    expect(get('SELECT quote, status FROM rounds WHERE id = ?', again.id)).toEqual({ quote: '0', status: 'done' })
    expect(treasury.free(g.id, 'events').quote).toBe(L.pots(g.id).events.quote)
    expect(rewards(g.id)).toHaveLength(1)
  })
})

test('an event with nothing in the savings starts anyway, and says that it has no prize', async () => {
  const ann = wallet()
  const g = await k.game(prizes([]), { buyers: [ann] })
  const { id } = creator.planEvent(k.row(g.id), g.creator, event(HOUR, HOUR))
  k.pass(HOUR)
  await work(g.id)
  k.played(g.id, ann, 50, { event: id })
  // What is saved from now on is for the next one.
  L.post({ gameId: g.id, account: 'treasury', kind: 'treasury_fee', usd: 0, quote: SOL, ref: `late-${g.id}`, to: 'events' })
  k.pass(HOUR + rounds.COUNTED_AFTER)
  await rounds.finishRounds(g.id)
  expect([rewards(g.id), L.pots(g.id).events.quote, status(g.id)]).toEqual([[], SOL, ['done']])
  expect(all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND type = 'round' ORDER BY id`, g.id).map((e) => e.message)).toEqual([
    'The event “Boss weekend” has started. The savings for events are empty, so it has no prize.', 'The event “Boss weekend” is over. There was no prize to pay out.',
  ])
})

describe('the pots for burning and building', () => {
  test('burning takes coins out of the supply, and building pays the AI', async () => {
    const buyers = [wallet(), wallet()]
    const g = await k.game({ treasury: plan({ fees: fees({ build: 60, burn: 40 }), shop: { prizes: 0, events: 0, burn: 100 } }) }, { buyers })
    const [budget, pots, ops] = [L.budget(g.id).available, L.pots(g.id), await chain().quoteBalance(chain().opsAddress())]
    await work(g.id)
    expect((await chain().quoteBalance(chain().opsAddress())) - ops).toBe(pots.build.quote)
    expect(L.pots(g.id)).toMatchObject({ build: { quote: 0n, coin: 0n }, burn: { quote: 0n, coin: 0n } })
    expect(L.done(g.id).burned).toBeGreaterThan(0n)
    const usd = (Number(pots.build.quote) / 1e9) * (await chain().solUsd())
    expect((L.budget(g.id).available - budget) / 1e6).toBeCloseTo(usd * 0.9, 3)
    expect(k.games.gameDetail(k.row(g.id)).treasury.done).toMatchObject({ burnedCoins: Number(L.done(g.id).burned / UNIT), buildUsd: expect.closeTo(usd, 3) })
    await k.walletFits(g.id)
    // Small change waits.
    L.post({ gameId: g.id, account: 'treasury', kind: 'treasury_fee', usd: 0, quote: 9_000_000n, ref: `dust-${g.id}`, to: 'build' })
    k.pass(2 * HOUR)
    await work(g.id)
    expect(L.pots(g.id).build.quote).toBe(9_000_000n)
  })

  test.each(['burn', 'fundBuild'] as const)('a crash before or after %s never moves money twice', async (step) => {
    const g = await k.game({ treasury: plan({ fees: fees(step === 'burn' ? { burn: 100 } : { build: 100 }) }) })
    const real = (chain()[step] as (...a: unknown[]) => Promise<never>).bind(chain())
    const spy = vi.spyOn(chain(), step as 'burn').mockRejectedValueOnce(new Error('before')).mockImplementationOnce(async (...a) => { await real(...a); throw new Error('after') })
    await expect(treasury.workPots(g.id)).rejects.toThrow('before')
    await expect(treasury.workPots(g.id)).rejects.toThrow('after')
    await treasury.workPots(g.id)
    expect(new Set(spy.mock.calls.map((c) => c[2])).size).toBe(1)
    await k.walletFits(g.id)
    expect(all('SELECT 1 FROM moves WHERE game_id = ?', g.id)).toHaveLength(0)
  })
})
