import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import BN from 'bn.js'
import { Keypair, SystemProgram, TransactionInstruction, TransactionMessage, PublicKey, type VersionedTransactionResponse } from '@solana/web3.js'
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'

const DATA = mkdtempSync(path.join(tmpdir(), 'coinop-chain-'))
Object.assign(process.env, { DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3102', TRADE_FEE_BPS: '300', START_CAP_USD: '2000', BOND_CAP_USD: '30000', TREASURY_SEED: '', OPS_WALLET: '' })

const { db, get, kvGet, run } = await import('../src/lib/server/db')
const { chain } = await import('../src/lib/server/chain')
type ForeignPromise = import('../src/lib/server/chain').ForeignPromise
const { closeIntent, createIntent, getIntent } = await import('../src/lib/server/chain/intents')
const { claimGameFees, syncGame } = await import('../src/lib/server/chain/sync')
const { demoTrade, newDemoPool, demoPrice } = await import('../src/lib/server/chain/demo')
const M = await import('../src/lib/server/chain/meteora')
const price = await import('../src/lib/server/chain/price')
const { treasuryAddress, treasurySecretKey } = await import('../src/lib/server/chain/keys')

const SOL = 1_000_000_000n
const settings = { feeBps: 300, startCapUsd: 2000, bondCapUsd: 30000 }
const wallet = () => Keypair.generate().publicKey.toBase58()
const answer = (body: unknown) => new Response(JSON.stringify(body))
const code = (p: Promise<unknown>) => p.then(() => 'accepted', (e: { code?: string }) => e.code)

const offline = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
beforeEach(offline)
afterAll(() => {
  vi.unstubAllGlobals()
  db().close()
  rmSync(DATA, { recursive: true, force: true })
})

let n = 0
/** A launched demo coin with a database row, the way the launch service makes one. */
async function launch(firstBuy = 0n, creator = wallet()) {
  const gameId = `game${n++}`
  const p = await chain().prepareLaunch({ gameId, creator, name: 'Rain Line', symbol: 'RAIN', metadataUri: `http://localhost:3102/api/metadata/${gameId}`, firstBuy })
  await chain().settle(p.signable.intent, `demo:${p.signable.intent}`)
  run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, config, target_usd, created_at)
       VALUES(?,?,'live','','racer','claude','Rain Line','RAIN','','',?,?,?,?,?,?,100000000,?)`, gameId, gameId, JSON.stringify(blankEconomy()), creator, p.treasury, p.mint, p.pool, p.config, Date.now())
  return { ref: { gameId, mint: p.mint, pool: p.pool, config: p.config, dammPool: null, treasury: p.treasury }, creator, intent: p.signable.intent, target: p.quoteTarget }
}
type Ref = Awaited<ReturnType<typeof launch>>['ref']
async function swap(ref: Ref, owner: string, side: 'buy' | 'sell', amount: bigint) {
  const s = await chain().prepareSwap(ref, owner, side, amount, 100)
  await chain().settle(s.signable.intent, `demo:${s.signable.intent}`)
  return s.quote
}

describe('curve', () => {
  test.each([57, 250])('starts at $2,000 and bonds at $30,000 with SOL at $%i', (sol) => {
    const params = M.curveConfig(sol, settings)
    const pool = newDemoPool(params, 300)
    expect(demoPrice(pool) * 1e9 * sol).toBeCloseTo(2000, -1)
    const full = demoTrade(pool, 'buy', 10_000n * SOL)
    const bonded = M.priceFromSqrt(new BN(full.next.sqrtPrice)) * 1e9 * sol
    expect(Math.abs(bonded / 30_000 - 1)).toBeLessThan(0.002)
    const raised = (Number(params.migrationQuoteThreshold.toString()) / 1e9) * sol
    expect(Math.abs(raised / 6156 - 1)).toBeLessThan(0.005)
    // The pool that takes over opens where the curve ended.
    expect(Math.abs((demoPrice(full.next) * 1e9 * sol) / bonded - 1)).toBeLessThan(0.002)
  })

  test('a stored config is reused only within 3% of the price and with the same settings', () => {
    const base = { ...settings, address: 'A', keeper: 'K', solUsd: 100, quoteTarget: '1', createdAt: 1 }
    const want = { ...settings, keeper: 'K', solUsd: 102.9 }
    expect(M.reusableConfig([base, { ...base, address: 'B', createdAt: 2 }], want)?.address).toBe('B')
    expect(M.reusableConfig([base], { ...want, solUsd: 103.1 })).toBeUndefined()
    expect(M.reusableConfig([base], { ...want, solUsd: 96.9 })).toBeUndefined()
    expect(M.reusableConfig([base], { ...want, feeBps: 200 })).toBeUndefined()
    expect(M.reusableConfig([base], { ...want, bondCapUsd: 40_000 })).toBeUndefined()
    expect(M.reusableConfig([base], { ...want, keeper: 'other' })).toBeUndefined()
  })
})

describe('fees', () => {
  test('a 1 SOL buy pays 0.03: 0.012 for expenses, 0.012 for the treasury, 0.006 for Meteora', () => {
    const t = demoTrade(newDemoPool(M.curveConfig(150, settings), 300), 'buy', SOL)
    expect(t.fee).toBe(30_000_000n)
    expect([t.next.opsFees, t.next.treasuryFees, t.next.totalFees]).toEqual(['12000000', '12000000', '30000000'])
  })

  test('no lamport is lost on odd amounts, before or after bonding, on buys or sells', () => {
    const start = demoTrade(newDemoPool(M.curveConfig(150, settings), 300), 'buy', 3n * SOL).next
    const bonded = demoTrade(start, 'buy', 1000n * SOL).next
    expect(bonded.damm).not.toBeNull()
    for (const pool of [start, bonded]) {
      for (const [side, amount] of [['buy', 1_234_567n], ['buy', 999_999_999n], ['sell', 7_654_321_987n], ['sell', 1_000_003n * 1_000_000n]] as const) {
        const t = demoTrade(pool, side, amount)
        const gross = side === 'buy' ? amount : t.received + t.fee
        expect(t.fee).toBe((gross * 300n + 9_999n) / 10_000n)
        const trading = t.fee - t.fee / 5n
        const treasury = BigInt(t.next.treasuryFees) - BigInt(pool.treasuryFees)
        const ops = BigInt(t.next.opsFees) - BigInt(pool.opsFees)
        expect(treasury).toBe(trading / 2n)
        expect(ops + treasury).toBe(trading)
        expect(BigInt(t.next.totalFees) - BigInt(pool.totalFees)).toBe(t.fee)
      }
    }
  })
})

describe('demo chain', () => {
  test('launching, trading and claiming moves exactly the quoted amounts', async () => {
    const { ref, creator } = await launch(SOL)
    expect(await chain().quoteBalance(creator)).toBe(99n * SOL)
    expect(await chain().coinBalance(creator, ref.mint)).toBeGreaterThan(20_000_000n * 1_000_000n)
    const buyer = wallet()
    const bought = await swap(ref, buyer, 'buy', 2n * SOL)
    expect(await chain().coinBalance(buyer, ref.mint)).toBe(BigInt(bought.amountOut))
    const half = BigInt(bought.amountOut) / 2n
    const sold = await swap(ref, buyer, 'sell', half)
    expect(await chain().quoteBalance(buyer)).toBe(98n * SOL + BigInt(sold.amountOut))
    expect(sold.priceImpact).toBeGreaterThan(0)

    await syncGame(ref.gameId)
    const row = get<{ volume_usd: number; market_cap_usd: number }>('SELECT * FROM games WHERE id = ?', ref.gameId)!
    const solMoved = 3 + (Number(sold.amountOut) + Number(sold.feeQuote)) / 1e9
    expect(row.volume_usd).toBeCloseTo(solMoved * 150, 2)
    expect(row.market_cap_usd).toBeGreaterThan(2000)
    expect(get('SELECT 1 FROM prices WHERE game_id = ?', ref.gameId)).toBeDefined()

    const { treasury } = ref
    const state = (await chain().pool(ref))!
    expect(await claimGameFees(ref.gameId)).toBe(true)
    expect(await chain().quoteBalance(treasury)).toBe(state.claimableTreasury)
    expect(await claimGameFees(ref.gameId)).toBe(false)
  })

  test('settling twice moves the coins once', async () => {
    const { ref } = await launch()
    const buyer = wallet()
    const { signable, quote } = await chain().prepareSwap(ref, buyer, 'buy', SOL, 100)
    const signature = `demo:${signable.intent}`
    await Promise.all([chain().settle(signable.intent, signature), chain().settle(signable.intent, signature)])
    await chain().settle(signable.intent, signature)
    expect(await chain().coinBalance(buyer, ref.mint)).toBe(BigInt(quote.amountOut))
    expect(await chain().quoteBalance(buyer)).toBe(99n * SOL)
    const other = await chain().prepareSwap(ref, buyer, 'buy', SOL, 100)
    expect(await code(chain().settle(other.signable.intent, signature))).toBe('bad_signature')
  })

  test('a price move past the slippage limit trades nothing and leaves the request open', async () => {
    const { ref } = await launch()
    const [slow, fast] = [wallet(), wallet()]
    const { signable } = await chain().prepareSwap(ref, slow, 'buy', SOL, 100)
    await swap(ref, fast, 'buy', 5n * SOL)
    await expect(chain().settle(signable.intent, `demo:${signable.intent}`)).rejects.toThrow(/slippage/)
    expect(await chain().quoteBalance(slow)).toBe(100n * SOL)
    expect(await chain().coinBalance(slow, ref.mint)).toBe(0n)
    expect(getIntent(signable.intent)?.status).toBe('open')
    expect(await code(chain().prepareSwap(ref, slow, 'buy', SOL, 9000))).toBe('bad_slippage')
  })

  test('an expired request is refused', async () => {
    const { ref } = await launch()
    const { signable } = await chain().prepareSwap(ref, wallet(), 'buy', SOL, 100)
    run('UPDATE intents SET expires_at = 1 WHERE id = ?', signable.intent)
    expect(await code(chain().settle(signable.intent, `demo:${signable.intent}`))).toBe('expired')
  })

  test('a purchase pays the game treasury', async () => {
    const { ref, creator } = await launch(SOL)
    const before = await chain().coinBalance(creator, ref.mint)
    const s = await chain().preparePurchase(ref, creator, 5_000_000n, 'sword')
    await chain().settle(s.intent, `demo:${s.intent}`)
    expect(await chain().coinBalance(ref.treasury, ref.mint)).toBe(5_000_000n)
    expect(await chain().coinBalance(creator, ref.mint)).toBe(before - 5_000_000n)
    expect(await code(chain().preparePurchase(ref, wallet(), 1n, 'sword'))).toBe('low_balance')
  })

  test('filling the curve bonds the coin once, and trades keep paying fees', async () => {
    const { ref, target } = await launch()
    const whale = wallet()
    const q = await swap(ref, whale, 'buy', 90n * SOL)
    expect(BigInt(q.amountIn)).toBeLessThan(90n * SOL)
    const state = (await chain().pool(ref))!
    expect(state).toMatchObject({ graduated: true, quoteRaised: target, quoteTarget: target })
    await syncGame(ref.gameId)
    await syncGame(ref.gameId)
    expect(get<{ c: number }>(`SELECT COUNT(*) c FROM events WHERE game_id = ? AND type = 'bonded'`, ref.gameId)!.c).toBe(1)
    const pool = JSON.parse(get<{ state: string }>('SELECT state FROM demo_pools WHERE mint = ?', ref.mint)!.state) as { damm: { coin: string } }
    const supply = BigInt(q.amountOut) + BigInt(pool.damm.coin)
    expect(supply <= 1_000_000_000_000_000n && supply > 999_000_000_000_000n).toBe(true)
    await swap(ref, whale, 'sell', BigInt(q.amountOut) / 10n)
    expect((await chain().pool(ref))!.totalFeesQuote).toBeGreaterThan(state.totalFeesQuote)
  })

  test('a claim that landed just before a crash is recorded by the next run, once', async () => {
    const { ref, creator } = await launch()
    await swap(ref, creator, 'buy', 2n * SOL)
    const lost = (await chain().claimFees(ref))!
    expect(await claimGameFees(ref.gameId)).toBe(true)
    expect(get<{ quote: string }>(`SELECT quote FROM ledger WHERE kind = 'treasury_fee' AND ref = ?`, lost.signature)?.quote).toBe(String(lost.treasury))
    expect(await claimGameFees(ref.gameId)).toBe(false)
    expect(await chain().quoteBalance(ref.treasury)).toBe(lost.treasury)
  })

  test('buybacks are capped at 5% price impact and rewards pay once per id', async () => {
    const { ref, creator } = await launch()
    await swap(ref, creator, 'buy', 20n * SOL)
    await claimGameFees(ref.gameId)
    const { treasury } = ref
    const { coinOut } = await chain().buyback(ref, SOL / 10n, 'buy-1')
    expect(await chain().coinBalance(treasury, ref.mint)).toBe(coinOut)
    // A repeat is told what the first one did. Another amount under the same id is refused.
    expect((await chain().buyback(ref, SOL / 10n, 'buy-1')).coinOut).toBe(coinOut)
    expect(await chain().coinBalance(treasury, ref.mint)).toBe(coinOut)
    expect(await code(chain().buyback(ref, SOL / 5n, 'buy-1'))).toBe('mismatch')
    expect(await code(chain().buyback(ref, 10n * SOL, 'buy-2'))).toBe('too_big')
    const winner = wallet()
    await chain().payReward(ref, winner, 9n, 'round-1')
    await chain().payReward(ref, winner, 9n, 'round-1')
    expect(await chain().coinBalance(winner, ref.mint)).toBe(9n)
    expect(await code(chain().payReward(ref, winner, 10n, 'round-1'))).toBe('mismatch')
  })

  test('burning and paying the AI happen once per id, and never take more than there is', async () => {
    const { ref, creator } = await launch()
    await swap(ref, creator, 'buy', 20n * SOL)
    await claimGameFees(ref.gameId)
    const { treasury } = ref
    const { coinOut } = await chain().buyback(ref, SOL / 100n, 'buy-3')
    expect((await chain().burn(ref, 1000n, 'burn-1')).signature).toBe((await chain().burn(ref, 1000n, 'burn-1')).signature)
    expect(await chain().coinBalance(treasury, ref.mint)).toBe(coinOut - 1000n)
    expect(await code(chain().burn(ref, 999n, 'burn-1'))).toBe('mismatch')
    expect(await code(chain().burn(ref, coinOut, 'burn-2'))).toBe('low_balance')

    const [held, ops] = [await chain().quoteBalance(treasury), await chain().quoteBalance(chain().opsAddress())]
    expect(await chain().spendable(ref)).toBe(held)
    await chain().fundBuild(ref, 5000n, 'build-1')
    await chain().fundBuild(ref, 5000n, 'build-1')
    expect(await chain().quoteBalance(treasury)).toBe(held - 5000n)
    expect(await chain().quoteBalance(chain().opsAddress())).toBe(ops + 5000n)
    expect(await code(chain().fundBuild(ref, held, 'build-2'))).toBe('low_balance')
  })
})

describe('demo swaps and packs', () => {
  const PACK = 50_000_000n
  let orders = 0
  const step = async (me: string, promise: ForeignPromise, order: string) => chain().prepareForeign({ order, gameId: 'g', wallet: me, transaction: null, promise })
  const accept = (intent: string) => chain().acceptForeign(intent, `demo:${intent}`)
  const holds = async (me: string) => ({ sol: await chain().quoteBalance(me), usdc: await chain().usdcBalance(me) })
  /** At 150 dollars, the demo price without a network. */
  const price150 = () => {
    price.resetPriceCache()
    run(`DELETE FROM kv WHERE key = 'sol-usd'`)
  }
  beforeEach(() => { price150(); orders++ })

  test('play SOL becomes pretend USDC, and the pack costs exactly its price', async () => {
    const me = wallet()
    expect(await holds(me)).toEqual({ sol: 100n * SOL, usdc: 0n })
    expect(await code(step(me, { step: 'pay', usdc: PACK, memo: 'm' }, 'early'))).toBe('low_balance')

    const e = await chain().estimateSwap(PACK)
    // 50 dollars at 150 each is a third of a SOL, plus half a percent of room.
    expect(e).toMatchObject({ solIn: 335_000_001n, solMax: 335_000_001n, usdcMin: PACK })
    const swap = await step(me, { step: 'swap', solIn: e.solIn, solMax: e.solMax, usdcMin: PACK }, `d${orders}`)
    expect(swap.signable.kind).toBe('demo')
    expect(swap.moves).toEqual({ sol: -e.solIn, usdc: e.usdcOut })
    expect((await holds(me)).usdc).toBe(0n)
    const arrived = await accept(swap.signable.intent)
    expect(arrived).toMatchObject({ status: 'landed', moved: swap.moves })
    // The same answer twice, or a look later on, changes nothing.
    expect(await accept(swap.signable.intent)).toEqual(arrived)
    expect(await chain().foreignState(swap.signable.intent)).toEqual(arrived)
    expect(await holds(me)).toEqual({ sol: 100n * SOL - e.solIn, usdc: e.usdcOut })

    const pay = { step: 'pay', usdc: PACK, memo: 'm' } as const
    // Two tabs prepared a payment for the same order. Only one can go through.
    const [a, b] = [await step(me, pay, `d${orders}`), await step(me, pay, `d${orders}`)]
    expect((await accept(a.signable.intent)).moved).toEqual({ sol: 0n, usdc: -PACK })
    expect(await code(accept(b.signable.intent))).toBe('already_paid')
    expect(await code(step(me, pay, `d${orders}`))).toBe('already_paid')
    expect(await holds(me)).toEqual({ sol: 100n * SOL - e.solIn, usdc: e.usdcOut - PACK })
  })

  test('when the price moves below the promise nothing is swapped', async () => {
    const me = wallet()
    const e = await chain().estimateSwap(PACK)
    const { signable } = await step(me, { step: 'swap', solIn: e.solIn, solMax: e.solMax, usdcMin: PACK }, `d${orders}`)
    price.resetPriceCache()
    run(`INSERT INTO kv(key, value, updated_at) VALUES('sol-usd', ?, 1) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, JSON.stringify({ usd: 149, ts: Date.now() }))
    expect(await accept(signable.intent)).toMatchObject({ status: 'failed', moved: null, why: 'The price moved, so nothing was swapped. Ask for a new offer.' })
    expect(await holds(me)).toEqual({ sol: 100n * SOL, usdc: 0n })
    price150()
  })

  test('late, foreign and real answers are refused', async () => {
    const me = wallet()
    const swap: ForeignPromise = { step: 'swap', solIn: SOL, solMax: SOL, usdcMin: 1n }
    const { signable } = await step(me, swap, `d${orders}`)
    expect(await code(chain().acceptForeign(signable.intent, 'demo:other'))).toBe('bad_signature')
    expect(await code(chain().settle(signable.intent, `demo:${signable.intent}`))).toBe('intent_missing')
    expect(await code(chain().prepareForeign({ order: 'x', gameId: 'g', wallet: me, transaction: 'AQAB', promise: swap }))).toBe('mismatch')
    expect(await code(step('nobody', swap, 'x'))).toBe('bad_wallet')
    expect(await code(step(me, { ...swap, solIn: 0n }, 'x'))).toBe('bad_amount')
    // An ordinary purchase cannot be passed off as a pack payment.
    const { ref, creator } = await launch(SOL)
    const purchase = await chain().prepareSwap(ref, creator, 'buy', SOL, 100)
    expect(await code(accept(purchase.signable.intent))).toBe('intent_missing')
    run('UPDATE intents SET expires_at = 1 WHERE id = ?', signable.intent)
    expect(await code(accept(signable.intent))).toBe('expired')
    expect((await chain().foreignState(signable.intent)).status).toBe('expired')
    expect(await holds(me)).toEqual({ sol: 100n * SOL, usdc: 0n })
    expect(await chain().cards(me)).toEqual({ cards: [], complete: true })
  })
})

describe('checking a confirmed transaction', () => {
  const player = Keypair.generate()
  const [mint, treasury, thief, otherMint] = [wallet(), wallet(), wallet(), wallet()]
  const memoProgram = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
  const intent = { id: 'abc123', kind: 'purchase' as const, wallet: player.publicKey.toBase58(), data: { mint, treasury, coin: '500' } }

  /** A confirmed transfer in the shape the RPC returns it. */
  function response({ amount = 500n, to = treasury, coin = mint, memo = 'coinop:abc123', signer = player, err = null as unknown } = {}): VersionedTransactionResponse {
    const message = new TransactionMessage({
      payerKey: signer.publicKey, recentBlockhash: wallet(),
      instructions: [
        SystemProgram.transfer({ fromPubkey: signer.publicKey, toPubkey: new PublicKey(to), lamports: 1 }),
        new TransactionInstruction({ programId: memoProgram, keys: [], data: Buffer.from(memo) }),
      ],
    }).compileToV0Message()
    const token = (accountIndex: number, owner: string, value: bigint) => ({ accountIndex, owner, mint: coin, uiTokenAmount: { amount: String(value), decimals: 6, uiAmount: null } })
    const from = signer.publicKey.toBase58()
    return {
      slot: 1, transaction: { message, signatures: [] },
      meta: {
        err, fee: 5000, preBalances: [10_000, 0, 0, 0], postBalances: [4_999, 1, 0, 0],
        // The destination account is new, so it is missing from the "before" list.
        preTokenBalances: [token(4, from, 900n)], postTokenBalances: [token(4, from, 900n - amount), token(5, to, amount)],
      },
    } as unknown as VersionedTransactionResponse
  }
  const verify = (r: VersionedTransactionResponse, i = intent) => () => M.checkIntent(i, M.factsOf(r))

  test('the right payment passes', () => expect(verify(response())).not.toThrow())
  test.each([
    ['too little', { amount: 499n }], ['too much', { amount: 501n }], ['another coin', { coin: otherMint }], ['another destination', { to: thief }],
    ['another request', { memo: 'coinop:abc124' }], ['a memo that only contains the id', { memo: 'x coinop:abc123' }], ['another wallet', { signer: Keypair.generate() }],
  ])('%s is refused', (_, change) => expect(verify(response(change))).toThrow(/does not match/))
  test('a failed transaction is refused, with a reason people can read', () => {
    expect(verify(response({ err: { InstructionError: [1, { Custom: 1 }] } }))).toThrow('There is not enough balance in the wallet for this.')
    expect(verify({ ...response(), meta: null })).toThrow()
  })
  test('a sell must give exactly the agreed coins, a buy at least the minimum', () => {
    const sell = { ...intent, kind: 'swap', data: { side: 'sell', mint, pool: treasury, amountIn: '500', minOut: '1' } }
    expect(verify(response(), sell as never)).not.toThrow()
    expect(verify(response({ amount: 400n }), sell as never)).toThrow(/amounts/)
    const buy = { ...sell, data: { ...sell.data, side: 'buy', minOut: '-500' } }
    expect(verify(response(), buy as never)).not.toThrow()
    expect(verify(response({ amount: 501n }), buy as never)).toThrow(/amounts/)
  })
})

test('one signature closes one intent', () => {
  const make = () => createIntent({ kind: 'swap', gameId: null, wallet: 'w', data: {}, ttlMs: 1000 })
  const [a, b] = [make(), make()]
  expect(closeIntent(a, 'sig')).toBe(true)
  expect(closeIntent(a, 'sig')).toBe(false)
  expect(() => closeIntent(a, 'other')).toThrow(/different transaction/)
  expect(() => closeIntent(b, 'sig')).toThrow(/already used/)
})

test('treasury wallets are stable, separate and never stored', () => {
  expect(treasuryAddress('a')).toBe(treasuryAddress('a'))
  expect(treasuryAddress('a')).not.toBe(treasuryAddress('b'))
  expect(Keypair.fromSecretKey(treasurySecretKey('a', treasuryAddress('a'))).publicKey.toBase58()).toBe(treasuryAddress('a'))
  // A wallet that the seed did not make is never signed for, and the error names no key.
  expect(() => treasurySecretKey('a', treasuryAddress('b'))).toThrow(/another seed/)
})

test('metadata addresses can carry the mint, and an over-long one is refused', () => {
  expect(M.metadataUriFor('https://x.y/{mint}.json', 'M')).toBe('https://x.y/M.json')
  expect(M.metadataUriFor('https://x.y/m/', 'M')).toBe('https://x.y/m/M')
  expect(M.metadataUriFor('https://x.y/id', 'M')).toBe('https://x.y/id')
  expect(() => M.metadataUriFor(`https://${'x'.repeat(200)}`, 'M')).toThrow(/200 bytes/)
})

describe('SOL price', () => {
  const sources = (prices: Record<string, number | null>) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const name = Object.keys(prices).find((k) => url.includes(k))
    const p = name ? prices[name] : null
    if (p == null) throw new Error('down')
    return answer(name === 'coinbase' ? { data: { amount: String(p) } } : name === 'kraken' ? { result: { SOLUSD: { c: [String(p)] } } } : name === 'binance' ? { price: String(p) } : { solana: { usd: p } })
  }))
  beforeEach(() => {
    price.resetPriceCache()
    run(`DELETE FROM kv WHERE key = 'sol-usd'`)
  })

  test('needs two sources that agree within 3%', () => {
    expect(price.agree([100, 101])).toBe(100.5)
    expect(price.agree([100, 101, 102, 500])).toBe(101)
    expect(price.agree([100, 104])).toBeNull()
    expect(price.agree([100])).toBeNull()
    expect(price.agree([100, NaN, -1, 0])).toBeNull()
  })
  test('one wrong source is outvoted', async () => {
    sources({ coinbase: 200, kraken: 201, binance: 20, coingecko: null })
    expect(await price.marketPrice()).toBe(200.5)
    expect(kvGet<{ usd: number }>('sol-usd')?.usd).toBe(200.5)
  })
  test('a price up to five minutes old covers an outage', async () => {
    run(`INSERT INTO kv(key, value, updated_at) VALUES('sol-usd', ?, 1)`, JSON.stringify({ usd: 123, ts: Date.now() - 60_000 }))
    expect(await price.marketPrice()).toBe(123)
  })
  test('demo mode has a price of its own and asks nobody', async () => {
    sources({ coinbase: 59, kraken: 59, binance: 59, coingecko: 59 })
    run(`INSERT INTO kv(key, value, updated_at) VALUES('sol-usd', ?, 1)`, JSON.stringify({ usd: 59, ts: Date.now() - 60_000 }))
    expect(await price.solUsd()).toBe(150)
    expect(fetch).not.toHaveBeenCalled()
  })
})
