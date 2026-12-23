import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { contest, fees, kit, plan, SOL, wallet } from './kit'

// Somebody else has seen the seed. Everything has to go to the wallets of a new one, and the games go on as if nothing was.

const [LEAKED, FRESH] = ['the seed that somebody has seen, long enough', 'the new seed that nobody has seen, long enough']
const k = await kit('move', { TREASURY_SEED: LEAKED, PAYOUTS_ENABLED: 'true' })
const { env } = await import('../src/lib/server/env')
const { finder } = await import('../src/lib/server/chain/find')
const { mover } = await import('../src/lib/server/chain/move')
const { treasuryAddress } = await import('../src/lib/server/chain/keys')
const M = await import('../src/lib/server/move-treasuries')
const S = await import('../src/lib/server/stops')
const B = await import('../src/lib/server/backups')
const { comparePass } = await import('../src/lib/server/reconcile')

const seedsAre = (now: string, old?: string) => { env().TREASURY_SEED = now; env().TREASURY_SEED_OLD = old }
afterEach(() => { S.go('payouts'); seedsAre(LEAKED) })
const daily = { treasury: plan({ fees: fees({ prizes: 80, build: 20 }), contests: [contest({ share: 20, winners: 1, split: 'even' })] }) }
const has = async (address: string, mint: string) => [await k.chain().quoteBalance(address), await k.chain().coinBalance(address, mint)] as const

describe('the seed has leaked', () => {
  test('every treasury moves with its coins, its SOL and its waiting fees, and prizes go on from the new wallet', async () => {
    const [small, big] = [await k.game(daily, { buyers: [wallet()] }), await k.game(daily, { buyers: [wallet(), wallet(), wallet()] })]
    const me = wallet()
    k.rounds.openRounds(big.id)
    k.played(big.id, me, 500)
    const before = k.row(big.id)
    // Some coins and some fees that nobody has claimed yet.
    await k.chain().buyback(k.games.gameRef(before), SOL / 100n, 'by-hand')
    await k.trade(big.id, wallet(), 'buy', SOL)
    const [quote, coin] = await has(before.treasury, before.mint!)
    const waiting = (await k.chain().pool(k.games.gameRef(before)))!.claimableTreasury
    expect([quote > 0n, coin > 0n, waiting > 0n]).toEqual([true, true, true])

    S.stop('payouts', 'a test')
    expect(() => M.bothSeeds()).toThrow(/two seeds/)
    seedsAre(FRESH, LEAKED)
    const f = await finder()
    const open = await M.tasks(f)
    // The one with the most to lose comes first.
    expect(open.map((t) => [t.name, t.done])).toEqual([[before.name, false], [k.row(small.id).name, false]])
    expect(open[0]!.old).toMatchObject({ address: before.treasury, quote, coin, unclaimed: waiting })
    // Looking changes nothing.
    expect(await has(before.treasury, before.mint!)).toEqual([quote, coin])

    const m = await mover()
    for (const t of open) expect(await M.moveOne(f, m, t)).toMatchObject({ error: null, left: null, task: { done: true } })
    const after = k.row(big.id)
    expect(after.treasury).toBe(treasuryAddress(before.mint!))
    expect(after.treasury).not.toBe(before.treasury)
    expect(await has(after.treasury, before.mint!)).toEqual([quote, coin])
    expect(await has(before.treasury, before.mint!)).toEqual([0n, 0n])
    expect((await M.tasks(f)).every((t) => t.done)).toBe(true)
    expect(k.all(`SELECT 1 FROM events WHERE type = 'treasury_moved'`)).toHaveLength(2)

    // The old seed can go. Fees arrive in the new wallet, the prize is paid from it, and the books still fit.
    seedsAre(FRESH)
    S.go('payouts')
    expect(await k.claimGameFees(big.id, { force: true })).toBe(true)
    k.nextDay()
    await k.rounds.finishRounds(big.id)
    await k.treasury.payPending()
    expect(await k.chain().coinBalance(me, before.mint!)).toBeGreaterThan(0n)
    expect(await has(before.treasury, before.mint!)).toEqual([0n, 0n])
    await k.walletFits(big.id)
  })

  test('a player who paid the old wallet in the last moment loses nothing, and neither does the game', async () => {
    const buyer = wallet()
    const g = await k.game(daily, { buyers: [buyer] })
    const ref = k.games.gameRef(k.row(g.id))
    const late = await k.chain().preparePurchase(ref, buyer, 5_000_000n, 'x')
    seedsAre(FRESH, LEAKED)
    const [f, m] = [await finder(), await mover()]
    const mine = async () => (await M.tasks(f)).find((t) => t.coin.mint === ref.mint)!
    await M.moveOne(f, m, await mine())
    await k.chain().settle(late.intent, `demo:${late.intent}`)
    expect((await has(ref.treasury, ref.mint))[1]).toBe(5_000_000n)
    const again = await mine()
    expect(again).toMatchObject({ moved: true, done: false, old: { coin: 5_000_000n } })
    expect((await M.moveOne(f, m, again)).task.done).toBe(true)
    expect((await has(treasuryAddress(ref.mint), ref.mint))[1]).toBe(5_000_000n)
    // It is in the books as well, although the site was off.
    expect(k.L.treasury(g.id).coin).toBe(5_000_000n)
    expect(k.row(g.id).treasury).toBe(treasuryAddress(ref.mint))
    await k.walletFits(g.id)
  })

  test('one that fails does not stop the others and keeps its old wallet in the database', async () => {
    const g = await k.game(daily)
    const ref = k.games.gameRef(k.row(g.id))
    seedsAre(FRESH, LEAKED)
    const f = await finder()
    const t = (await M.tasks(f)).find((x) => x.coin.mint === ref.mint)!
    expect(await M.moveOne(f, { move: async () => { throw new Error('the network is down') } }, t)).toMatchObject({ error: 'the network is down', task: { done: false } })
    expect(k.row(g.id).treasury).toBe(ref.treasury)
    expect((await M.moveOne(f, await mover(), t)).task.done).toBe(true)
    // It stopped after the money had moved and before the database knew: the next run writes it down.
    k.run('UPDATE games SET treasury = ? WHERE id = ?', ref.treasury, g.id)
    const again = (await M.tasks(f)).find((x) => x.coin.mint === ref.mint)!
    expect(again).toMatchObject({ moved: true, done: false })
    expect((await M.moveOne(f, await mover(), again)).task.done).toBe(true)
    expect(k.row(g.id).treasury).toBe(treasuryAddress(ref.mint))
  })

  test('a running worker is noticed, and a clock that was wrong once does not block the move for years', () => {
    const lease = (until: number | null) => { k.run(`DELETE FROM kv WHERE key = 'worker.lease'`); if (until) k.run(`INSERT INTO kv(key, value, updated_at) VALUES('worker.lease', ?, 0)`, JSON.stringify({ until })); return M.workerRuns() }
    expect([lease(null), lease(Date.now() - 1), lease(Date.now() + 15_000), lease(Date.now() + 900 * 24 * 3600_000)]).toEqual([false, false, true, false])
    lease(null)
  })

  test('a copy from before the move comes back: moving again puts the books right, and nobody is paid twice', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const g = await k.game(daily, { buyers: [ann, bob] })
    k.rounds.openRounds(g.id)
    k.played(g.id, ann, 700)
    const place = path.join(k.DATA, 'elsewhere')
    await B.makeCopy(place, 'hand')
    const { mint, treasury: old } = k.row(g.id)

    // Not in the copy: the move, new fees, and the prize from the new wallet.
    seedsAre(FRESH, LEAKED)
    const f = await finder()
    const move = async () => { for (const t of await M.tasks(f)) if (!t.done) expect((await M.moveOne(f, await mover(), t)).task.done).toBe(true) }
    await move()
    await k.trade(g.id, bob, 'buy', SOL)
    await k.claimGameFees(g.id, { force: true })
    k.nextDay()
    await k.rounds.finishRounds(g.id)
    await k.treasury.payPending()
    const won = await k.chain().coinBalance(ann, mint!)
    const paid = k.all<{ coin: string }>(`SELECT coin FROM rewards WHERE game_id = ? AND status = 'paid'`, g.id)
    expect(paid).toHaveLength(1)

    // The disk is gone and the chain is not, which is a part of the database in the demo.
    const chainTables = ['demo_pools', 'demo_balances', 'demo_txs'].map((t) => [t, k.all<Record<string, string | number>>(`SELECT * FROM ${t}`)] as const)
    k.db().close()
    delete (globalThis as { __coinopDb?: unknown }).__coinopDb
    for (const n of readdirSync(k.DATA)) if (n !== 'elsewhere') rmSync(path.join(k.DATA, n), { recursive: true })
    await B.restoreCopy({ copy: (await B.listCopies(place))[0]! })
    for (const [t, rows] of chainTables) {
      k.run(`DELETE FROM ${t}`)
      for (const r of rows) k.run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r))
    }
    expect(k.row(g.id).treasury).toBe(old)
    expect(k.all('SELECT 1 FROM rewards WHERE game_id = ?', g.id)).toHaveLength(0)

    await move()
    expect(k.row(g.id).treasury).toBe(treasuryAddress(mint!))
    await comparePass()
    expect(S.payoutsHeld()).toBeNull()
    await k.walletFits(g.id)
    k.nextDay()
    await k.rounds.finishRounds(g.id)
    await k.treasury.payPending()
    expect(k.all<{ coin: string }>(`SELECT coin FROM rewards WHERE game_id = ? AND wallet = ?`, g.id, ann)).toEqual(paid)
    expect(await k.chain().coinBalance(ann, mint!)).toBe(won)
    await k.walletFits(g.id)
  })
})
