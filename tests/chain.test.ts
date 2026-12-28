import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Keypair, SystemProgram, TransactionInstruction, TransactionMessage, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { RawTx } from '../src/lib/server/chain/read'

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-chain-'))
Object.assign(process.env, { DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3102', TREASURY_SEED: '', OPS_WALLET: '' })

const { db, get, kvGet, run } = await import('../src/lib/server/db')
const { chain } = await import('../src/lib/server/chain')
type ForeignPromise = import('../src/lib/server/chain').ForeignPromise
const { closeIntent, createIntent, getIntent } = await import('../src/lib/server/chain/intents')
const { claimGameFees, syncGame } = await import('../src/lib/server/chain/sync')
const { demoCollect, demoEarned, demoMove, demoOutside, demoPrice, demoSlowMove, demoSwap, demoTrade, newDemoPool } = await import('../src/lib/server/chain/demo')
const { checkIntent, metadataUriFor } = await import('../src/lib/server/chain/facts')
const { factsOf } = await import('../src/lib/server/chain/read')
const { unsorted } = await import('../src/lib/server/ledger')
const { gameById, gameRef } = await import('../src/lib/server/lookup')
const price = await import('../src/lib/server/chain/price')
const { treasuryAddress, treasurySecretKey } = await import('../src/lib/server/chain/keys')

const SOL = 1_000_000_000n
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
  run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, target_usd, created_at)
       VALUES(?,?,'live','','racer','claude','Rain Line','RAIN','','',?,?,?,?,?,100000000,?)`, gameId, gameId, JSON.stringify(blankEconomy()), creator, p.treasury, p.mint, p.pool, Date.now())
  return { ref: gameRef(gameById(gameId)!), creator, intent: p.signable.intent, target: p.quoteTarget }
}
type Ref = Awaited<ReturnType<typeof launch>>['ref']
async function swap(ref: Ref, owner: string, side: 'buy' | 'sell', amount: bigint) {
  const s = await chain().prepareSwap(ref, owner, side, amount, 100)
  await chain().settle(s.signable.intent, `demo:${s.signable.intent}`)
  return s.quote
}

/** So many creator fees come in as if many others had traded, and coins can be won or not. */
async function funded(ref: Ref, lamports: bigint, open = true) {
  if (open) run('UPDATE games SET prizes_at = 1 WHERE id = ?', ref.gameId)
  demoEarned(ref.mint, lamports)
  await claimGameFees(ref.gameId)
}

describe('the pretend curve and pool', () => {
  const whole = 1_000_000n, held = (p: ReturnType<typeof newDemoPool>) => BigInt(p.waiting.curve) + BigInt(p.waiting.pool)
  test('a coin starts at about 28 SOL and moves to PumpSwap at about 411, whatever SOL costs', () => {
    const start = newDemoPool()
    expect(demoPrice(start) * 1e9).toBeCloseTo(27.96, 2)
    const full = demoTrade(start, 'buy', 1000n * SOL)
    expect(full.paid).toBe(1000n * SOL)
    expect(full.next.amm).not.toBeNull()
    // The first event is where the curve ended, and the pool goes on from a price close to it.
    expect(full.events).toHaveLength(2)
    expect(full.events[0]!.price * 1e9).toBeCloseTo(410.9, 0)
    expect(full.events[0]!.volume / SOL).toBe(85n)
  })
  test('a purchase of 1 SOL costs 1.25%, and 0.30% of it waits for the game', () => {
    const t = demoTrade(newDemoPool(), 'buy', SOL)
    const { volume, fee, creatorFee } = t.events[0]!
    expect(volume + fee).toBeLessThanOrEqual(SOL)
    expect(SOL - volume - fee).toBeLessThan(5n)
    expect([Number(fee) / Number(volume), Number(creatorFee) / Number(volume)].map((x) => x.toFixed(6))).toEqual(['0.012500', '0.003000'])
    expect([t.fee, t.creatorFee, held(t.next)]).toEqual([fee, creatorFee, creatorFee])
  })
  test('no lamport and no coin is lost on odd amounts, on the curve or in the pool, buying or selling', () => {
    const start = demoTrade(newDemoPool(), 'buy', 3n * SOL).next, open = demoTrade(start, 'buy', 1000n * SOL).next
    for (const pool of [start, open]) {
      for (const [side, amount] of [['buy', 1_234_567n], ['buy', 999_999_999n], ['sell', 7_654_321_987n], ['sell', 1_000_003n * whole]] as const) {
        const t = demoTrade(pool, side, amount), e = t.events[0]!
        // What reached the price and all fees are what was paid, or what was given up. A lamport or two of rounding stay with the buyer.
        if (side === 'sell') expect(t.received + t.fee).toBe(e.volume)
        else { expect(e.volume + t.fee).toBeLessThanOrEqual(amount); expect(amount - e.volume - t.fee).toBeLessThan(5n) }
        expect(held(t.next) - held(pool)).toBe(t.creatorFee)
        const [was, is] = pool.amm ? [pool.amm.base, t.next.amm!.base] : [pool.curve.vToken, t.next.curve.vToken]
        expect(BigInt(was) - BigInt(is)).toBe(side === 'buy' ? t.received : -amount)
      }
    }
  })
})

describe('demo chain', () => {
  test('launching, trading and claiming moves exactly the quoted amounts', async () => {
    const { ref, creator } = await launch(SOL)
    expect(await chain().quoteBalance(creator)).toBe(99n * SOL)
    // 1.25% and one percent more for the slot of the launch.
    expect(await chain().coinBalance(creator, ref.mint)).toBeGreaterThan(33_000_000n * 1_000_000n)
    const buyer = wallet()
    const bought = await swap(ref, buyer, 'buy', 2n * SOL)
    expect(await chain().coinBalance(buyer, ref.mint)).toBe(BigInt(bought.amountOut))
    const half = BigInt(bought.amountOut) / 2n
    const sold = await swap(ref, buyer, 'sell', half)
    expect(await chain().quoteBalance(buyer)).toBe(98n * SOL + BigInt(sold.amountOut))
    expect(sold.priceImpact).toBeGreaterThan(0)

    await syncGame(ref.gameId)
    const row = get<{ volume_usd: number; market_cap_usd: number }>('SELECT * FROM games WHERE id = ?', ref.gameId)!
    // What reached the price: a buyer pays the fee on top of it, a seller gets it taken off.
    const solMoved = 1 / 1.0225 + 2 / 1.0125 + (Number(sold.amountOut) + Number(sold.feeQuote)) / 1e9
    expect(row.volume_usd).toBeCloseTo(solMoved * 150, 2)
    expect(row.market_cap_usd).toBeGreaterThan(28 * 150)
    expect(get('SELECT 1 FROM prices WHERE game_id = ?', ref.gameId)).toBeDefined()

    // Nothing was built yet, so all of it pays the AI.
    const { treasury } = ref, { claimable } = (await chain().pool(ref))!, ops = () => chain().quoteBalance(chain().opsAddress()), had = await ops()
    expect(claimable).toBeGreaterThan(8_000_000n)
    expect(await claimGameFees(ref.gameId)).toBe(true)
    expect([await chain().quoteBalance(treasury), await ops() - had]).toEqual([0n, claimable])
    expect(await claimGameFees(ref.gameId)).toBe(false)
    await funded(ref, 10_000_001n)
    expect([await chain().quoteBalance(treasury), await ops() - had]).toEqual([5_000_001n, claimable + 5_000_000n])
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

  test('filling the curve moves the coin to PumpSwap once, and trades keep paying fees', async () => {
    const { ref, target } = await launch()
    const whale = wallet()
    const q = await swap(ref, whale, 'buy', 90n * SOL)
    expect(q).toMatchObject({ fills: true, amountIn: String(90n * SOL) })
    const state = (await chain().pool(ref))!
    expect(state).toMatchObject({ place: 'pool', quoteRaised: target, quoteTarget: target, ammPool: expect.any(String), fees: { creatorBps: 95 } })
    await syncGame(ref.gameId)
    await syncGame(ref.gameId)
    expect(get<{ c: number }>(`SELECT COUNT(*) c FROM events WHERE game_id = ? AND type = 'bonded'`, ref.gameId)!.c).toBe(1)
    expect(gameById(ref.gameId)!.damm_pool).toBe(state.ammPool)
    const pool = JSON.parse(get<{ state: string }>('SELECT state FROM demo_pools WHERE mint = ?', ref.mint)!.state) as { amm: { base: string } }
    expect(BigInt(q.amountOut) + BigInt(pool.amm.base)).toBe(1_000_000_000_000_000n)
    await swap(ref, whale, 'sell', BigInt(q.amountOut) / 10n)
    expect((await chain().pool(ref))!.claimable).toBeGreaterThan(state.claimable)
  })

  test('while the coin is moving nobody trades and no price jumps', async () => {
    const { ref } = await launch(), whale = wallet()
    demoSlowMove(true)
    try {
      // Just enough to take the last coin of the curve.
      await swap(ref, whale, 'buy', 86_100_000_000n)
      const moving = (await chain().pool(ref))!
      expect(moving).toMatchObject({ place: 'moving', ammPool: null })
      expect(moving.priceQuote * 1e9).toBeCloseTo(411, 0)
      expect(await code(chain().quote(ref, 'buy', SOL, 100))).toBe('graduating')
      demoMove(ref.mint)
      const there = (await chain().pool(ref))!
      expect(there.place).toBe('pool')
      expect(Math.abs(there.priceQuote / moving.priceQuote - 1)).toBeLessThan(0.01)
      await chain().quote(ref, 'buy', SOL, 100)
    } finally { demoSlowMove(false) }
  })

  test('a coin from outside pays its own creator, and nothing of it is ever claimed', async () => {
    const owner = wallet(), mint = demoOutside({ wallet: owner, name: 'Ploot', symbol: 'PLOOT' })
    const seen = await chain().lookAt(mint)
    expect(seen).toMatchObject({ mint, creator: owner, name: 'Ploot', state: { place: 'curve' } })
    demoSwap(mint, wallet(), 'buy', 5n * SOL)
    const ref = { gameId: 'outside', mint, pool: 'x', ammPool: null, treasury: treasuryAddress(mint), road: 'own', origin: 'registered' } as const
    expect((await chain().pool(ref))!.road).toBe('lost')
    expect(await chain().claimFees(ref, { force: true, side: () => 'split', unsorted: () => 0n })).toBeNull()
    demoCollect(mint)
    expect(await chain().quoteBalance(owner)).toBeGreaterThan(100n * SOL)
    expect(await chain().lookAt(wallet())).toEqual({ refused: 'There is no coin with this address.' })
  })

  test('a claim that landed just before a crash is recorded by the next run, once', async () => {
    const { ref } = await launch()
    run('UPDATE games SET prizes_at = 1 WHERE id = ?', ref.gameId)
    demoEarned(ref.mint, 20_000_000n)
    const lost = (await chain().claimFees(ref, { side: () => 'split', unsorted: () => unsorted(ref.gameId) }))!
    expect(await claimGameFees(ref.gameId)).toBe(true)
    expect(get<{ quote: string }>(`SELECT quote FROM ledger WHERE kind = 'treasury_fee' AND ref = ?`, lost.signature)?.quote).toBe('10000000')
    expect(await claimGameFees(ref.gameId)).toBe(false)
    expect(await chain().quoteBalance(ref.treasury)).toBe(10_000_000n)
  })

  test('a buyback never moves the price by more than a trade costs, and rewards pay once per id', async () => {
    const { ref, creator } = await launch()
    await swap(ref, creator, 'buy', 20n * SOL)
    await funded(ref, 40n * SOL)
    const { treasury } = ref
    const { coinOut } = await chain().buyback(ref, SOL / 10n, 'buy-1')
    expect(await chain().coinBalance(treasury, ref.mint)).toBe(coinOut)
    // A repeat is told what the first one did. Another amount under the same id is refused.
    expect((await chain().buyback(ref, SOL / 10n, 'buy-1')).coinOut).toBe(coinOut)
    expect(await chain().coinBalance(treasury, ref.mint)).toBe(coinOut)
    expect(await code(chain().buyback(ref, SOL / 5n, 'buy-1'))).toBe('mismatch')
    expect(await code(chain().buyback(ref, 2n * SOL, 'buy-2'))).toBe('too_big')
    const winner = wallet()
    await chain().payReward(ref, winner, 9n, 'round-1')
    await chain().payReward(ref, winner, 9n, 'round-1')
    expect(await chain().coinBalance(winner, ref.mint)).toBe(9n)
    expect(await code(chain().payReward(ref, winner, 10n, 'round-1'))).toBe('mismatch')
  })

  test('burning and paying the AI happen once per id, and never take more than there is', async () => {
    const { ref, creator } = await launch()
    await swap(ref, creator, 'buy', 20n * SOL)
    await funded(ref, 40n * SOL)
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

  /** A confirmed transfer in the shape the RPC returns it, as JSON. */
  function response({ amount = 500n, to = treasury, coin = mint, memo = 'ploot:abc123', signer = player, err = null as unknown } = {}): RawTx {
    const message = new TransactionMessage({
      payerKey: signer.publicKey, recentBlockhash: wallet(),
      instructions: [
        SystemProgram.transfer({ fromPubkey: signer.publicKey, toPubkey: new PublicKey(to), lamports: 1 }),
        new TransactionInstruction({ programId: memoProgram, keys: [], data: Buffer.from(memo) }),
      ],
    }).compileToV0Message()
    const token = (accountIndex: number, owner: string, value: bigint) => ({ accountIndex, owner, mint: coin, uiTokenAmount: { amount: String(value) } })
    const from = signer.publicKey.toBase58()
    return {
      slot: 1, transaction: { signatures: ['s'], message: { accountKeys: message.staticAccountKeys.map((k) => k.toBase58()), header: message.header, instructions: message.compiledInstructions.map((i) => ({ programIdIndex: i.programIdIndex, accounts: i.accountKeyIndexes, data: bs58.encode(i.data) })) } },
      meta: {
        err, preBalances: [10_000, 0, 0, 0], postBalances: [4_999, 1, 0, 0],
        // The destination account is new, so it is missing from the "before" list.
        preTokenBalances: [token(4, from, 900n)], postTokenBalances: [token(4, from, 900n - amount), token(5, to, amount)],
      },
    }
  }
  const verify = (r: RawTx, i = intent) => () => checkIntent(i, factsOf(r))

  test('the right payment passes', () => expect(verify(response())).not.toThrow())
  test.each([
    ['too little', { amount: 499n }], ['too much', { amount: 501n }], ['another coin', { coin: otherMint }], ['another destination', { to: thief }],
    ['another request', { memo: 'ploot:abc124' }], ['a memo that only contains the id', { memo: 'x ploot:abc123' }], ['another wallet', { signer: Keypair.generate() }],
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
  expect(metadataUriFor('https://x.y/{mint}.json', 'M')).toBe('https://x.y/M.json')
  expect(metadataUriFor('https://x.y/m/', 'M')).toBe('https://x.y/m/M')
  expect(metadataUriFor('https://x.y/id', 'M')).toBe('https://x.y/id')
  expect(() => metadataUriFor(`https://${'x'.repeat(200)}`, 'M')).toThrow(/200 bytes/)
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
