import { describe, expect, test, vi } from 'vitest'
import type { Buyback, Economy } from '../src/lib/types'
import { fees, HOUR, kit, plan, rule, SOL, wallet } from './kit'

// Whatever goes wrong between two steps, and whoever tries to earn on a buyback: one reason is one purchase, it stays
// within its own pot, and it never moves the price by more than the pages say.

const k = await kit('buyback-attack')
const { L, all, get, kvGet, kvSet, run, treasury } = k
const { noticed } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')
const { stop, go } = await import('../src/lib/server/stops')
const { demoSend } = await import('../src/lib/server/chain/demo')
const { compareBooks } = await import('../src/lib/server/reconcile')
const MINUTE = 60_000, DAY = 24 * HOUR
const work = (id: string) => treasury.workPots(id)
const bb = (b: Omit<Buyback, 'id' | 'share'> & { share?: number }, id = 'a'): Buyback => ({ id, share: 100, ...b })
/** Whoever has traded and played in the game of this test. Every wallet has 100 play SOL, so each game gets its own. */
let buyer = ''
const game = (buybacks: Buyback[] | undefined, more: Partial<Economy> = {}) => {
  buyer = wallet()
  return k.game({ treasury: plan({ fees: fees({ burn: 100 }), shop: { prizes: 0, events: 0, burn: 100 }, ...(buybacks && { buybacks }) }), ...more }, { buyers: [buyer] })
}
const count = (id: string, kind: string) => all(`SELECT 1 FROM ledger WHERE game_id = ? AND kind = ?`, id, kind).length
const bought = (id: string) => count(id, 'buyback'), burned = (id: string) => count(id, 'burn')
const pot = (id: string) => L.pots(id).burn
const priceOf = async (id: string) => (await k.chain().pool(k.games.gameRef(k.row(id))))!.priceQuote
const income = async (id: string, sol = 3n) => { await k.trade(id, buyer, 'buy', sol * SOL); await k.syncGame(id); await k.earn(id, 60_000_000n) }
/** Money that somebody sent for buybacks, so that the pot is much larger than the market. */
const gift = async (id: string, sol: bigint) => {
  for (let left = sol; left > 0n; left -= 100n) demoSend(k.row(id).mint!, wallet(), k.row(id).treasury, { quote: (left < 100n ? left : 100n) * SOL })
  await compareBooks(id)
}
const views = (id: string) => k.games.gameDetail(k.row(id)).buybacks
const passes = async (id: string, minutes: number) => { for (let i = 0; i < minutes; i += 5) { k.pass(5 * MINUTE); await work(id).catch(() => {}) } }

describe('one reason is one purchase, wherever it stops', () => {
  const stopAt = async (where: 'before' | 'after' | 'burn', share: number) => {
    const g = await game([bb({ on: 'runs', every: 2, share })])
    await work(g.id)
    k.played(g.id, buyer, 1); k.played(g.id, buyer, 1)
    const c = k.chain(), all0 = pot(g.id).quote
    const real = { buy: c.buyback.bind(c), burn: c.burn.bind(c) }
    const spy = where === 'burn' ? vi.spyOn(c, 'burn').mockImplementationOnce(async () => { throw new Error('killed') })
      : vi.spyOn(c, 'buyback').mockImplementationOnce(async (...a) => { if (where === 'after') await real.buy(...a); throw new Error('killed') })
    await work(g.id).catch(() => {})
    spy.mockRestore()
    return { g, all0 }
  }
  test.each(['before', 'after', 'burn'] as const)('killed %s: two runs are never two buybacks', async (where) => {
    const { g, all0 } = await stopAt(where, 50)
    await passes(g.id, 60)
    expect([bought(g.id), burned(g.id), pot(g.id).coin]).toEqual([1, 1, 0n])
    expect(pot(g.id).quote).toBe(all0 - all0 / 2n)
    expect(views(g.id)![0]!.next).toBe('0 of 2 runs')
    await k.walletFits(g.id)
  })
  test('what was bought is burned at the next look, not with the next buyback', async () => {
    const { g } = await stopAt('burn', 50)
    expect([bought(g.id), burned(g.id)]).toEqual([1, 0])
    k.pass(MINUTE); await work(g.id)
    expect([bought(g.id), burned(g.id), pot(g.id).coin]).toEqual([1, 1, 0n])
  })
  test('a purchase that the chain refuses uses nothing up', async () => {
    const g = await game([bb({ on: 'runs', every: 1, share: 50 })])
    await work(g.id)
    k.played(g.id, buyer, 1)
    const spy = vi.spyOn(k.chain(), 'buyback').mockImplementationOnce(async () => { throw new k.ChainError('graduating', 'Just bonded') })
    await work(g.id)
    spy.mockRestore()
    expect(bought(g.id)).toBe(0)
    await work(g.id)
    expect(bought(g.id)).toBe(1)
  })
  test('an older copy of the database does not buy again for the same hour', async () => {
    const g = await game([bb({ on: 'minutes', every: 60, share: 50 })])
    await work(g.id)
    k.pass(HOUR)
    // Sent by the site before its disk died. This database only learns of it from the chain.
    await k.chain().buyback(k.games.gameRef(k.row(g.id)), 30_000_000n, 'burn.lost')
    await work(g.id)
    expect(bought(g.id)).toBe(1)
    await passes(g.id, 40)
    expect([bought(g.id), burned(g.id)]).toEqual([1, 1])
    await passes(g.id, 25)
    expect(bought(g.id)).toBe(2)
  })
  test('a second worker that wakes up with an old decision buys nothing', async () => {
    const g = await game([bb({ on: 'runs', every: 1, share: 50 })])
    await work(g.id)
    k.played(g.id, buyer, 1)
    const c = k.chain(), quote = c.quote.bind(c), key = `buybacks:${g.id}`, all0 = pot(g.id).quote
    const spy = vi.spyOn(c, 'quote').mockImplementationOnce(async (...a) => {
      // While this one was asking for the price, the other one has done all of it.
      const id = 'burn.other', { signature, coinOut } = await c.buyback(a[0], all0 / 2n, id)
      const marks = kvGet<Record<string, { on: string; from: number }>>(key)!
      kvSet(key, { a: { on: 'runs', from: marks.a!.from + 1 } })
      treasury.bookMove(k.row(g.id), { id, kind: 'buy', pot: 'burn' }, { signature, quote: -(all0 / 2n), coin: coinOut, solUsd: 0 })
      return quote(...a)
    })
    await work(g.id).catch(() => {})
    spy.mockRestore()
    expect([bought(g.id), pot(g.id).quote]).toEqual([1, all0 - all0 / 2n])
  })
  test('a purchase that another worker has written down is not written down again', async () => {
    const g = await game([bb({ on: 'runs', every: 1, share: 50 })])
    await work(g.id)
    k.played(g.id, buyer, 1)
    const c = k.chain(), quote = c.quote.bind(c), all0 = pot(g.id).quote
    const spy = vi.spyOn(c, 'quote').mockImplementationOnce(async (...a) => {
      run(`INSERT INTO moves(id, game_id, kind, pot, round_id, quote, coin, created_at) VALUES('burn.${g.id}',?,'buy','burn',NULL,?,'0',?)`, g.id, String(all0 / 2n), Date.now())
      return quote(...a)
    })
    await work(g.id).catch(() => {})
    spy.mockRestore()
    expect(all('SELECT 1 FROM moves WHERE game_id = ?', g.id)).toHaveLength(1)
    await passes(g.id, 30)
    expect([bought(g.id), pot(g.id).quote]).toEqual([1, all0 - all0 / 2n])
  })
  test('after three days without a worker there is one buyback for each reason, and not hundreds', async () => {
    const g = await game([bb({ on: 'minutes', every: 10, share: 20 }), bb({ on: 'runs', every: 1, share: 20 }, 'b')])
    await work(g.id)
    for (let i = 0; i < 40; i++) k.played(g.id, wallet(), 5)
    k.pass(3 * DAY)
    for (let i = 0; i < 5; i++) await work(g.id)
    expect(bought(g.id)).toBe(1)
    expect(views(g.id)!.map((v) => v.part! < 0.5)).toEqual([true, true])
  })
  test('a clock that was wrong for a moment does not stop buybacks for years', async () => {
    const g = await game([bb({ on: 'minutes', every: 60, share: 30 })]), alone = await game(undefined)
    await work(g.id)
    const now = Date.now()
    k.pass(900 * DAY); await work(g.id); await work(alone.id)
    vi.setSystemTime(now); await work(g.id)
    const before = [bought(g.id), bought(alone.id)]
    await income(alone.id)
    await passes(g.id, 70); await passes(alone.id, 70)
    expect([bought(g.id), bought(alone.id)]).toEqual(before.map((n) => n + 1))
  })
})

describe('nobody earns on a buyback', () => {
  test('it moves the price by less than a purchase and a sale cost, however much there is', async () => {
    for (const set of [[bb({ on: 'runs', every: 1 })], undefined]) {
      const g = await game(set)
      await gift(g.id, 20n)
      await work(g.id)
      k.played(g.id, buyer, 1); k.pass(HOUR); await k.syncGame(g.id)
      const before = await priceOf(g.id), n = bought(g.id)
      await work(g.id)
      expect(bought(g.id)).toBe(n + 1)
      const moved = await priceOf(g.id) / before - 1
      // 1.25% twice, a little less than that. A purchase is halved until it fits, so it is at least half of what it may be.
      expect(moved).toBeGreaterThan(0.011)
      expect(moved).toBeLessThanOrEqual(0.024)
    }
  })
  test('buying right before it and selling right after it loses money', async () => {
    for (const sol of [1n, 4n, 15n]) {
      const g = await game([bb({ on: 'runs', every: 1 })]), thief = wallet()
      await gift(g.id, 20n); await work(g.id)
      k.played(g.id, thief, 1)
      const sum = () => k.chain().quoteBalance(thief), had = await sum()
      await k.trade(g.id, thief, 'buy', sol * SOL)
      await work(g.id)
      expect(bought(g.id)).toBe(1)
      await k.trade(g.id, thief, 'sell', await k.chain().coinBalance(thief, k.row(g.id).mint!))
      expect([sol, await sum() < had]).toEqual([sol, true])
    }
  })
  test('the same in the pool, at every step of the fee, down to the lowest one', async () => {
    const seen = new Set<number>()
    // The more the coin is worth, the smaller the fee is, and the less a purchase may move the price.
    for (const whale of [1n, 100n, 400n, 1500n, 6000n, 40_000n]) {
      const g = await game([bb({ on: 'runs', every: 1 })]), thief = wallet(), rich = wallet()
      for (const w of [thief, rich]) run(`INSERT INTO demo_balances(owner, mint, amount) VALUES(?,'SOL',?)`, w, String(100_000n * SOL))
      for (const part of [90n, whale]) await k.trade(g.id, rich, 'buy', part * SOL)
      await gift(g.id, 5000n); await k.syncGame(g.id); await work(g.id)
      k.played(g.id, thief, 1)
      const row = k.row(g.id), before = await priceOf(g.id), n = bought(g.id)
      expect(row.graduated_at).not.toBeNull()
      const sum = () => k.chain().quoteBalance(thief), had = await sum()
      await k.trade(g.id, thief, 'buy', (whale * SOL) / 20n)
      await work(g.id)
      expect(bought(g.id)).toBe(n + 1)
      const fee = k.row(g.id).fee_bps
      seen.add(fee)
      await k.trade(g.id, thief, 'sell', await k.chain().coinBalance(thief, row.mint!))
      expect([fee, await sum() < had]).toEqual([fee, true])
      expect(await priceOf(g.id) / before - 1).toBeLessThanOrEqual((2 * fee) / 10_000)
    }
    expect([...seen].length, [...seen].join()).toBeGreaterThan(3)
    expect(Math.min(...seen)).toBeLessThanOrEqual(30)
  })
  test('a pot that is far too large for the market still buys, a little at a time', async () => {
    const g = await game([bb({ on: 'minutes', every: 10 })])
    await gift(g.id, 5000n); await work(g.id)
    k.pass(10 * MINUTE); await work(g.id)
    expect(bought(g.id)).toBe(1)
  })
  test('its own purchase is no trading and no growth, so it does not set itself off', async () => {
    const g = await game([bb({ on: 'volume', every: 10 }), bb({ on: 'cap', every: 500 }, 'b')])
    await gift(g.id, 300n); await k.syncGame(g.id); await work(g.id)
    await k.trade(g.id, buyer, 'buy', 40n * SOL); await k.syncGame(g.id)
    k.pass(10 * MINUTE); await work(g.id)
    expect(bought(g.id)).toBe(1)
    // What nobody else has traded since stays as it was, whatever this one has cost.
    await k.syncGame(g.id)
    const left = views(g.id)!.map((v) => v.next)
    expect(left[1]).toBe('$0 of $500 more market cap')
    for (let i = 0; i < 6; i++) { k.pass(11 * MINUTE); await k.syncGame(g.id); await work(g.id) }
    expect([bought(g.id), ...views(g.id)!.map((v) => v.next)]).toEqual([1, ...left])
    // Somebody else trades: that counts.
    await k.trade(g.id, buyer, 'sell', 1_000_000_000_000n); await k.syncGame(g.id); await work(g.id)
    expect(bought(g.id)).toBe(2)
  })
  test('never two within ten minutes, also not by several rules at once', async () => {
    const on = (id: string) => rule({ id, when: { on: 'end' }, then: [{ do: 'buyback', each: 1, share: 10 }], limit: { times: 1, per: 'run' } })
    const g = await game([bb({ on: 'runs', every: 1, share: 10 })], { rules: [on('r1'), on('r2')] })
    await work(g.id)
    for (let i = 0; i < 12; i++) {
      k.played(g.id, buyer, 1)
      noticed(k.row(g.id), buyer, await standingOf(k.row(g.id), buyer), { on: 'end', run: `x${i}`, lasted: 40_000 })
      k.pass(MINUTE); await work(g.id)
    }
    const at = all<{ created_at: number }>(`SELECT created_at FROM ledger WHERE game_id = ? AND kind = 'buyback' ORDER BY id`, g.id).map((l) => l.created_at)
    expect(at).toHaveLength(2)
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(10 * MINUTE)
  })
})

describe('the pot is the limit', () => {
  test('a small part of a small pot waits, and does not ask the chain at every look', async () => {
    const g = await game([bb({ on: 'minutes', every: 10, share: 5 })])
    await work(g.id)
    k.pass(20 * MINUTE)
    expect(pot(g.id).quote).toBeLessThan(200_000_000n)
    const asked = vi.spyOn(k.chain(), 'mentions')
    await passes(g.id, 30)
    expect([bought(g.id), asked.mock.calls.length]).toEqual([0, 0])
    asked.mockRestore()
    expect(views(g.id)![0]!.next).toBe('Waiting until there is enough money for a buyback')
    await gift(g.id, 1n)
    await work(g.id)
    expect(bought(g.id)).toBe(1)
  })
  test('nothing is due: money that waits costs no questions', async () => {
    const g = await game([bb({ on: 'runs', every: 100 })])
    await work(g.id)
    const asked = vi.spyOn(k.chain(), 'mentions')
    await passes(g.id, 60)
    expect(asked).not.toHaveBeenCalled()
    asked.mockRestore()
  })
  test('while the owner has stopped payouts nothing is sent, no page names a time, and one comes afterwards', async () => {
    const g = await game([bb({ on: 'minutes', every: 30, share: 50 })])
    await work(g.id)
    stop('payouts', 'a test')
    try {
      expect(views(g.id)![0]!.next).toBe('When payouts run again')
      k.pass(5 * HOUR); await work(g.id)
      expect(bought(g.id)).toBe(0)
      expect(views(g.id)![0]!.next).toBe('When payouts run again')
    } finally { go('payouts') }
    await work(g.id); await work(g.id)
    expect(bought(g.id)).toBe(1)
  })
  test('stopped in the middle: the purchase that was written down comes once when payouts run again', async () => {
    const g = await game([bb({ on: 'runs', every: 1, share: 50 })])
    await work(g.id)
    k.played(g.id, buyer, 1)
    const c = k.chain(), quote = c.quote.bind(c), all0 = pot(g.id).quote
    const spy = vi.spyOn(c, 'quote').mockImplementationOnce(async (...a) => { stop('payouts', 'a test'); return quote(...a) })
    await work(g.id).catch(() => {})
    spy.mockRestore()
    expect([bought(g.id), all('SELECT 1 FROM moves WHERE game_id = ?', g.id).length]).toEqual([0, 1])
    go('payouts')
    await passes(g.id, 60)
    expect([bought(g.id), pot(g.id).quote]).toEqual([1, all0 - all0 / 2n])
  })
})

describe('the creator changes it in the middle', () => {
  const save = (id: string, change: (e: Economy) => Economy) => run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify(change(k.games.economyOf(k.row(id)))), id)
  const withBuybacks = (buybacks: Buyback[] | undefined) => (e: Economy) => { const { buybacks: _, ...t } = e.treasury; return { ...e, treasury: { ...t, ...(buybacks && { buybacks }) } } }
  test('a smaller number comes once and not for every time it would have come', async () => {
    const g = await game([bb({ on: 'runs', every: 100, share: 10 })])
    await gift(g.id, 2n); await work(g.id)
    for (let i = 0; i < 50; i++) k.played(g.id, buyer, 1)
    save(g.id, withBuybacks([bb({ on: 'runs', every: 5, share: 10 })]))
    await passes(g.id, 60)
    expect(bought(g.id)).toBe(1)
  })
  test('removed and put back, or something else counted: it begins again', async () => {
    const g = await game([bb({ on: 'runs', every: 3 })])
    await work(g.id)
    for (let i = 0; i < 2; i++) k.played(g.id, buyer, 1)
    save(g.id, withBuybacks([bb({ on: 'players', every: 3 })])); await work(g.id)
    save(g.id, withBuybacks([bb({ on: 'runs', every: 3 })])); await work(g.id)
    k.played(g.id, buyer, 1); k.pass(HOUR); await work(g.id)
    expect([bought(g.id), views(g.id)![0]!.next]).toEqual([0, '1 of 3 runs'])
  })
  test('nothing more is set aside: what is in the pot is still used, and the page says so', async () => {
    const g = await game([bb({ on: 'minutes', every: 60, share: 50 })]), alone = await game(undefined)
    for (const id of [g.id, alone.id]) save(id, (e) => ({ ...e, treasury: { ...e.treasury, fees: fees({ prizes: 100 }), shop: { prizes: 100, events: 0, burn: 0 } } }))
    await work(g.id)
    expect(views(g.id)).toEqual([expect.objectContaining({ id: 'a', text: expect.stringContaining('Every hour, 50%') })])
    expect(views(alone.id)).toEqual([{ id: 'itself', text: expect.stringMatching(/^Buybacks run by themselves/) }])
    k.pass(HOUR); await work(g.id); await work(alone.id)
    expect([bought(g.id), bought(alone.id)]).toEqual([1, 1])
    // All of it is gone now, so nothing is promised any more.
    expect([pot(alone.id).quote, views(alone.id)]).toEqual([0n, undefined])
  })
  test('a rule whose time is over holds nothing back', async () => {
    const g = await game(undefined, { rules: [rule({ id: 'early', when: { on: 'end' }, then: [{ do: 'buyback', each: 50, share: 100 }], limit: { times: 1, per: 'run' }, time: { first: 60 } })] })
    await work(g.id)
    expect([bought(g.id), views(g.id)!.map((v) => v.id)]).toEqual([0, ['rule:early']])
    k.pass(2 * HOUR)
    expect(views(g.id)).toEqual([{ id: 'itself', text: expect.stringMatching(/^Buybacks run by themselves/) }])
    await work(g.id)
    expect(bought(g.id)).toBe(1)
  })
})

describe('games from the release before', () => {
  test('without a word about buybacks, and with a move that was cut off', async () => {
    const g = await game(undefined)
    const e = JSON.parse(k.row(g.id).economy) as { treasury: Record<string, unknown> }
    delete e.treasury.buybacks; delete e.treasury.own; delete e.treasury.rulePay
    run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify(e), g.id)
    run(`INSERT INTO moves(id, game_id, kind, pot, round_id, quote, coin, created_at) VALUES('burn.old',?,'buy','burn',NULL,'20000000','0',?)`, g.id, Date.now())
    await work(g.id)
    expect(get<{ quote: string }>(`SELECT quote FROM ledger WHERE ref = 'burn.old'`)!.quote).toBe('-20000000')
    await passes(g.id, 70)
    expect([bought(g.id), pot(g.id)]).toEqual([2, { quote: 0n, coin: 0n }])
    await k.walletFits(g.id)
  })
  test('counts that the release before has written go on', async () => {
    const g = await game([bb({ on: 'runs', every: 3, share: 50 })])
    k.played(g.id, buyer, 1)
    kvSet(`buybacks:${g.id}`, { a: { on: 'runs', from: 0 } })
    await work(g.id)
    expect(views(g.id)![0]!.next).toBe('1 of 3 runs')
  })
})
