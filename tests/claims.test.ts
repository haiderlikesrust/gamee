import { afterEach, describe, expect, test, vi } from 'vitest'
import { fees, HOUR, kit, plan, wallet } from './kit'

// The way of the creator fees: pump.fun, the treasury, and from there to the AI and into the pots. Whatever breaks on the way,
// and whoever else asks pump.fun for them, every lamport is booked once and on the side that was written down before.

const k = await kit('claims')
const { all, get, run, L } = k
const { demoBreakClaim, demoCollect, demoEarned, demoOutside } = await import('../src/lib/server/chain/demo')
const { claimSide, startAllLate } = await import('../src/lib/server/chain/sync')
const { compareBooks } = await import('../src/lib/server/reconcile')
const { openPrizes } = await import('../src/lib/server/prizes-open')
const { opsAddress } = await import('../src/lib/server/chain/keys')
const { env } = await import('../src/lib/server/env')
const S = await import('../src/lib/server/stops')

afterEach(() => { vi.restoreAllMocks(); S.go('payouts') })

const M = 1_000_000n
const pays = { treasury: plan({ fees: fees({ prizes: 60, burn: 40 }) }) }
const fresh = async (open: boolean) => (await k.game(pays, { open, buyers: [], earned: 0n })).id
const mint = (id: string) => k.row(id).mint!
const claim = (id: string) => k.claimGameFees(id, { force: true })
const ops = () => k.chain().quoteBalance(opsAddress())
/** What the books say, what lies in the wallet, and the sides of all claims in their order. */
const books = (id: string) => {
  const sum = (kind: string) => all<{ quote: string }>('SELECT quote FROM ledger WHERE game_id = ? AND kind = ?', id, kind).reduce((n, l) => n + BigInt(l.quote), 0n)
  return { ai: sum('ops_fee') / M, pots: sum('treasury_fee') / M, open: L.unsortedFees(id) / M }
}
const sides = (id: string) => all<{ memo: string }>(`SELECT json_extract(tx, '$.memo') memo FROM demo_txs WHERE treasury = ? AND json_extract(tx, '$.memo') LIKE 'claim:%' ORDER BY id`, k.row(id).treasury).map((t) => t.memo.at(-1)).join('')

test('everything pays the AI until the first version is out, and half of it from the next claim on', async () => {
  const id = await fresh(false), had = await ops()
  demoEarned(mint(id), 100n * M)
  expect(await claim(id)).toBe(true)
  expect(books(id)).toEqual({ ai: 100n, pots: 0n, open: 0n })
  // These were earned before that moment and are claimed after it. What counts is when the claim is sent.
  demoEarned(mint(id), 40n * M)
  openPrizes(id, Date.now())
  expect(await claim(id)).toBe(true)
  expect(books(id)).toEqual({ ai: 120n, pots: 20n, open: 0n })
  expect([sides(id), (await ops() - had) / M]).toEqual(['bs', 120n])
  expect(L.pots(id)).toMatchObject({ prizes: { quote: 12n * M }, burn: { quote: 8n * M } })
  await k.walletFits(id)
  expect(await claim(id)).toBe(false)
})

test('an odd lamport stays with the players', async () => {
  const id = await fresh(true)
  demoEarned(mint(id), 7n)
  await claim(id)
  expect(all(`SELECT kind, quote FROM ledger WHERE game_id = ? AND kind LIKE '%_fee' ORDER BY kind`, id)).toEqual([{ kind: 'ops_fee', quote: '3' }, { kind: 'treasury_fee', quote: '4' }])
  await k.walletFits(id)
})

describe('a process that dies in the middle', () => {
  const cut = async (id: string, when: 'written' | 'landed') => { demoBreakClaim(when); await expect(claim(id)).rejects.toThrow(when) }

  test('before it was sent: the side that was written down stays, also when the first version comes out in between', async () => {
    const id = await fresh(false)
    demoEarned(mint(id), 100n * M)
    await cut(id, 'written')
    expect([books(id).ai, sides(id)]).toEqual([0n, ''])
    openPrizes(id, Date.now())
    expect(claimSide(id)).toBe('split')
    demoEarned(mint(id), 10n * M)
    expect(await claim(id)).toBe(true)
    // It passes on what it had promised. What came in later is divided by the next one, by the rule of then.
    expect(books(id)).toEqual({ ai: 100n, pots: 0n, open: 10n })
    demoEarned(mint(id), 10n * M)
    await claim(id)
    expect([books(id), sides(id)]).toEqual([{ ai: 110n, pots: 10n, open: 0n }, 'bs'])
    await k.walletFits(id)
  })
  test('after it landed: it is booked later and once, whoever notices it first', async () => {
    for (const first of ['claim', 'compare'] as const) {
      const id = await fresh(false)
      demoEarned(mint(id), 100n * M)
      await cut(id, 'landed')
      openPrizes(id, Date.now())
      const step = { claim: () => claim(id), compare: () => compareBooks(id, true) }
      await step[first]()
      expect([first, books(id)]).toEqual([first, { ai: 100n, pots: 0n, open: 0n }])
      for (let i = 0; i < 2; i++) { await step.compare(); await step.claim() }
      expect([books(id), sides(id)]).toEqual([{ ai: 100n, pots: 0n, open: 0n }, 'b'])
      expect(all(`SELECT 1 FROM ledger WHERE game_id = ? AND kind = 'ops_fee'`, id)).toHaveLength(1)
      await k.walletFits(id)
    }
  })
  test('the same twice at once is one claim', async () => {
    const id = await fresh(true)
    demoEarned(mint(id), 100n * M)
    await Promise.all([claim(id), claim(id), compareBooks(id, true), claim(id)])
    expect([books(id), sides(id)]).toEqual([{ ai: 50n, pots: 50n, open: 0n }, 's'])
    await k.walletFits(id)
  })
})

describe('somebody else who makes pump.fun pay the fees out', () => {
  test('before our claim: they wait in the treasury, in no pot, and the next claim divides them', async () => {
    for (const open of [false, true]) {
      const id = await fresh(open)
      demoEarned(mint(id), 100n * M)
      demoCollect(mint(id))
      await compareBooks(id, true)
      expect(books(id)).toEqual({ ai: 0n, pots: 0n, open: 100n })
      await k.walletFits(id)
      // Nothing new waits at pump.fun, and still they are divided.
      expect(await claim(id)).toBe(true)
      expect(books(id)).toEqual(open ? { ai: 50n, pots: 50n, open: 0n } : { ai: 100n, pots: 0n, open: 0n })
      await k.walletFits(id)
      expect(all(`SELECT 1 FROM events WHERE game_id = ? AND type = 'sent_in'`, id)).toEqual([])
    }
  })
  test('between writing and landing, and once more after it', async () => {
    const id = await fresh(true)
    demoEarned(mint(id), 100n * M)
    demoBreakClaim('written')
    await expect(claim(id)).rejects.toThrow('written')
    demoCollect(mint(id))
    // The claim brings nothing itself, and passes on the half that it had written down.
    expect(await claim(id)).toBe(true)
    expect(sides(id)).toBe('s')
    demoEarned(mint(id), 20n * M)
    demoCollect(mint(id))
    for (let i = 0; i < 3; i++) { await compareBooks(id, true); await claim(id) }
    expect(books(id)).toEqual({ ai: 60n, pots: 60n, open: 0n })
    await k.walletFits(id)
  })
  test('while payouts are held nothing but new fees is passed on, and the rest afterwards', async () => {
    const id = await fresh(false)
    demoEarned(mint(id), 100n * M)
    demoCollect(mint(id))
    await compareBooks(id, true)
    S.stop('payouts', 'a test')
    expect(await claim(id)).toBe(false)
    demoEarned(mint(id), 5n * M)
    await claim(id)
    expect(books(id)).toEqual({ ai: 5n, pots: 0n, open: 100n })
    S.go('payouts')
    await claim(id)
    expect(books(id)).toEqual({ ai: 105n, pots: 0n, open: 0n })
    await k.walletFits(id)
  })
})

test('books that lost everything read the same from the chain, on the side of each claim', async () => {
  const id = await fresh(false)
  for (const [n, then] of [[100n, () => openPrizes(id, Date.now())], [60n, () => {}], [30n, () => demoCollect(mint(id))], [9n, () => {}]] as const) {
    demoEarned(mint(id), n * M)
    if (n !== 30n) await claim(id)
    then()
  }
  await compareBooks(id, true)
  await claim(id)
  const was = books(id)
  expect(was).toEqual({ ai: 100n + 30n + 19n, pots: 30n + 19n, open: 0n })
  // An older copy: before the first claim, and before the first version was out.
  k.db().exec('PRAGMA foreign_keys = OFF')
  run('DELETE FROM ledger WHERE game_id = ?', id)
  run('DELETE FROM pots WHERE game_id = ?', id)
  run('DELETE FROM fees_in WHERE game_id = ?', id)
  run('UPDATE games SET prizes_at = NULL WHERE id = ?', id)
  run('DELETE FROM kv WHERE key IN (?,?,?)', `claim:${id}`, `claim-terms:${id}`, `chain.seen:${k.row(id).treasury}`)
  k.db().exec('PRAGMA foreign_keys = ON')
  await compareBooks(id, true)
  expect(books(id)).toEqual(was)
  // The chain shows that prizes were open, so they do not close again.
  expect(k.row(id).prizes_at).not.toBeNull()
  await k.walletFits(id)
})

test('the fees of a coin that was launched elsewhere are never claimed', async () => {
  const id = await fresh(true), owner = wallet(), other = demoOutside({ wallet: owner, name: 'Outside', symbol: 'OUT' })
  run(`UPDATE games SET mint = ?, origin = 'registered' WHERE id = ?`, other, id)
  demoEarned(other, 500n * M)
  const spy = vi.spyOn(k.chain(), 'claimFees')
  expect(await claim(id)).toBe(false)
  expect(spy).not.toHaveBeenCalled()
  expect([await k.chain().quoteBalance(k.row(id).treasury), books(id)]).toEqual([0n, { ai: 0n, pots: 0n, open: 0n }])
})

test('a wallet that launches its third coin in a day gets the starter money with the first fees of that coin', async () => {
  const [a, b, c] = [await fresh(false), await fresh(false), await fresh(false)], who = wallet()
  run(`UPDATE games SET creator = ? WHERE id IN (?,?,?)`, who, a, b, c)
  expect([a, b, c].map((id) => L.creditStarter(id))).toEqual([true, true, false])
  const has = () => get(`SELECT 1 FROM ledger WHERE game_id = ? AND kind = 'starter'`, c) !== undefined
  startAllLate()
  demoEarned(mint(c), 1n * M)
  await claim(c)
  expect(has()).toBe(false)
  // The process dies after the claim, and the worker makes up for it.
  demoEarned(mint(c), 10n * M)
  demoBreakClaim('landed')
  await expect(claim(c)).rejects.toThrow('landed')
  await compareBooks(c, true)
  startAllLate()
  startAllLate()
  expect(has()).toBe(true)
  expect(all(`SELECT 1 FROM ledger WHERE game_id = ? AND kind = 'starter'`, c)).toHaveLength(1)
  expect(L.budget(c).available).toBeGreaterThan(env().STARTER_BUDGET_USD * 1e6)
})

test('a random month of claims, strangers, cuts and the first version somewhere in it', async () => {
  let s = 77
  const next = (n: number) => { s = (s * 48_271) % 2_147_483_647; return s % n }
  for (let game = 0; game < 6; game++) {
    const id = await fresh(false), had = await ops()
    let earned = 0n
    for (let i = 0; i < 60; i++) {
      const what = next(8)
      if (what < 3) { const more = BigInt(1 + next(90_000_000)); earned += more; demoEarned(mint(id), more) }
      else if (what === 3) demoCollect(mint(id))
      else if (what === 4) demoBreakClaim(next(2) ? 'written' : 'landed')
      else if (what === 5) await compareBooks(id, true)
      else await k.claimGameFees(id, { force: next(2) === 0 }).catch(() => {})
      if (i === 20 + game * 5) openPrizes(id, Date.now())
      k.pass(HOUR / 4)
      await k.balanced(id)
    }
    for (let i = 0; i < 3; i++) { await claim(id).catch(() => {}); await compareBooks(id, true) }
    await k.walletFits(id)
    const { ai, pots } = { ai: await ops() - had, pots: L.treasury(id).quote }
    expect(ai + pots + L.unsortedFees(id)).toBe(earned)
    expect(L.unsortedFees(id)).toBe(0n)
    expect(sides(id)).toMatch(/^b+s+$/)
    expect(all<{ quote: string }>(`SELECT quote FROM ledger WHERE game_id = ? AND kind = 'ops_fee'`, id).reduce((n, l) => n + BigInt(l.quote), 0n)).toBe(ai)
  }
})
