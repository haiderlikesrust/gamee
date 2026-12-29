import { PublicKey } from '@solana/web3.js'
import { afterEach, describe, expect, test } from 'vitest'
import { contest, fees, kit, plan, wallet } from './kit'

// What strangers, a restore and a new expenses address did to the books when this was attacked before its release. Every one
// of these went wrong once.
const k = await kit('attacks')
const { get, run, L } = k
const demo = await import('../src/lib/server/chain/demo')
const { compareBooks } = await import('../src/lib/server/reconcile')
const { opsAddress } = await import('../src/lib/server/chain/keys')
const { treasuryTx } = await import('../src/lib/server/chain/pump')
const { solAccountOf } = await import('../src/lib/server/chain/pump-ix')
const { claimSide } = await import('../src/lib/server/chain/sync')
const { pinCoin } = await import('../src/lib/server/platform')
const { openPrizes } = await import('../src/lib/server/prizes-open')
const { preparePurchase } = await import('../src/lib/server/shop')
const D = await import('../src/lib/server/db')
afterEach(() => D.releaseBooks())

const M = 1_000_000n
const pays = { treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest()] }) }
const sells = { ...pays, items: [{ id: 'x', name: 'Boost', description: 'A thing.', price: 1000, kind: 'consumable' as const, effect: { key: 'speed', value: 1.2 } }] }
type Tx = ReturnType<typeof treasuryTx>
type Facts = Parameters<typeof treasuryTx>[2]

const mintOf = (id: string) => k.row(id).mint!, treasuryOf = (id: string) => k.row(id).treasury
const holds = (id: string) => k.chain().quoteBalance(treasuryOf(id))
const prizes = (id: string) => L.pots(id).prizes.quote
/** On the chain of the demo, as if it had just happened. */
const put = (treasury: string, t: Tx) => run('INSERT INTO demo_txs(treasury, signature, tx, at) VALUES(?,?,?,?)', treasury, t.signature,
  JSON.stringify({ quote: String(t.quote), collected: String(t.collected), coin: String(t.coin), ops: String(t.ops), others: t.others, signed: t.signed, memo: t.memo }), Date.now())
/** A transaction by hand, for the real reader. */
const facts = (signature: string, more: Partial<Facts>): Facts => ({ signature, slot: 1, at: Date.now(), strange: false, failed: null, signers: [wallet()], accounts: [], memos: [], steps: [], inner: [], coins: [], lamports: {}, ...more })
const key = (s: string) => new PublicKey(s).toBuffer()
const n = (v: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(v); return b }
const said = (event: string, ...parts: Buffer[]) => Buffer.concat([Buffer.from(`e445a52e51cb9a1d${event}`, 'hex'), n(1n), ...parts])
const paidByPool = (treasury: string, amount: bigint, into: string) => ({ program: 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA', accounts: [], outer: 0, data: said('e8f5c2eeeada3a59', key(treasury), n(amount), key(wallet()), key(into)) })
/** The database as a copy had it that knows nothing of this game's money. */
const forget = (id: string, notes: string) => { for (const x of ['pots', 'fees_in', 'ledger']) run(`DELETE FROM ${x} WHERE game_id = ?`, id); run(`DELETE FROM kv WHERE key LIKE '${notes}' OR key LIKE 'chain.seen%'`) }

describe('strangers', () => {
  test('a memo opens no prizes unless the treasury signed it', async () => {
    const id = (await k.game(pays, { open: false, buyers: [], earned: 0n })).id, t = treasuryOf(id)
    put(t, treasuryTx({ mint: mintOf(id), treasury: t }, opsAddress(), facts('memo-1', { memos: ['ploot:reward:x'], lamports: { [t]: 1n } })))
    await compareBooks(id)
    expect(k.row(id).prizes_at).toBeNull()
    expect(claimSide(id)).toBe('build')
    // What our own server has paid still says that they were open.
    put(t, treasuryTx({ mint: mintOf(id), treasury: t }, opsAddress(), facts('memo-2', { memos: ['ploot:reward:x'], signers: [t] })))
    await compareBooks(id)
    expect(k.row(id).prizes_at).not.toBeNull()
  })

  test('PumpSwap pays out fees in any coin, and only SOL counts', async () => {
    const id = (await k.game(pays, { buyers: [], earned: 2000n * M })).id, t = treasuryOf(id), before = prizes(id)
    const read = (into: string, came: bigint) => treasuryTx({ mint: mintOf(id), treasury: t }, opsAddress(), facts(`junk-${into}-${came}`, { inner: [paidByPool(t, 5_000_000_000_000n, into)], lamports: { [t]: came } }))
    put(t, read(wallet(), 0n))
    await compareBooks(id)
    await k.claimGameFees(id)
    expect(prizes(id)).toBe(before)
    expect(L.unsortedFees(id)).toBe(0n)
    await k.walletFits(id)
    // An event can say what it wants, no more is booked than what came.
    expect(read(solAccountOf(new PublicKey(t)).toBase58(), 7n).collected).toBe(7n)
    expect(read(solAccountOf(new PublicKey(t)).toBase58(), 5_000_000_000_000n).collected).toBe(5_000_000_000_000n)
  })

  test('SOL that was sent to another account of the treasury is not in the books, because no payment can use it', async () => {
    const id = (await k.game(pays, { buyers: [], earned: 2000n * M })).id, t = treasuryOf(id), sol = 'So11111111111111111111111111111111111111112', own = solAccountOf(new PublicKey(t)).toBase58()
    const read = (into: string) => treasuryTx({ mint: mintOf(id), treasury: t }, opsAddress(), facts(`astray-${into}`, { inner: [paidByPool(t, 1000n * M, into)], coins: [{ account: into, owner: t, mint: sol, delta: 1000n * M }] }))
    expect(read(own)).toMatchObject({ quote: 1000n * M, collected: 1000n * M })
    expect(read(wallet())).toMatchObject({ quote: 0n, collected: 0n })
  })

  test.each(['launched', 'registered'] as const)('fees that a buyer collects within a purchase are booked, coin %s', async (origin) => {
    const who = wallet(), id = (await k.game(sells, { buyers: [who], earned: 0n })).id
    if (origin === 'registered') run(`UPDATE games SET origin = 'registered' WHERE id = ?`, id)
    await compareBooks(id, true)
    const before = prizes(id)
    demo.demoEarned(mintOf(id), 1000n * M)
    const p = await preparePurchase(k.row(id), who, 'x')
    run('DELETE FROM demo_txs WHERE signature = ?', demo.demoCollect(mintOf(id))!)
    await k.launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, who)
    const r = get<{ id: number; tx: string }>('SELECT * FROM demo_txs WHERE signature = ?', `demo:${p.signable.intent}`)!
    run('UPDATE demo_txs SET tx = ? WHERE id = ?', JSON.stringify({ ...JSON.parse(r.tx), quote: String(1000n * M), collected: String(1000n * M) }), r.id)
    for (let i = 0; i < 3; i++) { await compareBooks(id, true); await k.claimGameFees(id, { force: true }) }
    expect(prizes(id) - before).toBe(origin === 'launched' ? 500n * M : 1000n * M)
    expect(L.unsortedFees(id)).toBe(0n)
    expect(get<{ n: number }>(`SELECT COUNT(*) n FROM ledger WHERE game_id = ? AND kind = 'purchase'`, id)!.n).toBe(1)
    await k.walletFits(id)
  })
})

test('a share of the creator rewards of a registered coin goes to its pots', async () => {
  const id = (await k.game(pays, { buyers: [], earned: 0n })).id
  run(`UPDATE games SET origin = 'registered' WHERE id = ?`, id)
  pinCoin(k.row(id), wallet())
  demo.demoEarned(mintOf(id), 1000n * M)
  demo.demoCollect(mintOf(id))
  for (let i = 0; i < 2; i++) { await compareBooks(id, true); await k.claimGameFees(id, { force: true }) }
  expect(prizes(id)).toBe(1000n * M)
  expect(L.unsortedFees(id)).toBe(0n)
  await k.walletFits(id)
})

describe('after a restore', () => {
  test('a claim is read right although OPS_WALLET is another one now', async () => {
    const id = (await k.game(pays, { buyers: [], earned: 0n })).id, t = treasuryOf(id), old = wallet()
    demo.demoEarned(mintOf(id), 1000n * M)
    await k.claimGameFees(id, { force: true })
    forget(id, 'claim%')
    const r = get<{ id: number; signature: string; tx: string }>('SELECT * FROM demo_txs WHERE treasury = ?', t)!
    run('DELETE FROM demo_txs WHERE id = ?', r.id)
    const event = { program: '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', accounts: [], outer: 0, data: said('7a027f010ebf0caf', key(t), n(1000n * M), key('So11111111111111111111111111111111111111112')) }
    // The keeper pays the network, and the treasury got the rent of an account on top.
    const f = facts(r.signature, { signers: [wallet(), t], memos: [`ploot:${JSON.parse(r.tx).memo}`], inner: [event], lamports: { [t]: 502n * M, [old]: 500n * M } })
    const read = treasuryTx({ mint: mintOf(id), treasury: t }, opsAddress(), f)
    expect(read.ops).toBe(500n * M)
    put(t, { ...read, quote: 500n * M })
    await compareBooks(id, true)
    expect(prizes(id)).toBe(500n * M)
    await k.walletFits(id)
  })

  test('no claim before the books are compared, which may open the prizes', async () => {
    const id = (await k.game(pays, { open: false, buyers: [], earned: 0n })).id
    openPrizes(id, Date.now())
    demo.demoEarned(mintOf(id), 100n * M)
    await k.claimGameFees(id, { force: true })
    forget(id, 'claim%')
    run('UPDATE games SET prizes_at = NULL WHERE id = ?', id)
    D.holdBooks({ why: 'recovered', madeAt: null })
    demo.demoEarned(mintOf(id), 1000n * M)
    expect(await k.claimGameFees(id, { force: true })).toBe(false)
    D.releaseBooks()
    await compareBooks(id, true)
    await k.claimGameFees(id, { force: true })
    expect(prizes(id)).toBe(550n * M)
    await k.walletFits(id)
  })

  test('the terms of a claim that landed are not sent a second time', async () => {
    const id = (await k.game(pays, { buyers: [], earned: 0n })).id
    demo.demoEarned(mintOf(id), 1000n * M)
    demo.demoBreakClaim('written')
    await expect(k.claimGameFees(id, { force: true })).rejects.toThrow()
    expect(get(`SELECT 1 FROM kv WHERE key = ?`, `claim-terms:${id}`)).toBeTruthy()
    await k.claimGameFees(id, { force: true })
    forget(id, 'claim:%')
    // The demo names a claim by its id. On the real chain every signing makes a new name.
    run(`UPDATE demo_txs SET signature = 'first' WHERE treasury = ? AND json_extract(tx, '$.memo') LIKE 'claim:%'`, treasuryOf(id))
    demo.demoEarned(mintOf(id), 700n * M)
    for (let i = 0; i < 3; i++) { await compareBooks(id, true); await k.claimGameFees(id, { force: true }) }
    expect(L.unsortedFees(id)).toBe(0n)
    expect(prizes(id)).toBe(850n * M)
    expect(await holds(id)).toBe(850n * M)
    await k.walletFits(id)
  })
})
