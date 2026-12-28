import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { ASSOCIATED_TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Keypair, PublicKey, SystemInstruction, SystemProgram, VersionedTransaction } from '@solana/web3.js'
import bs58 from 'bs58'
import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import { AMM, COIN_PROGRAM, PUMP, SETTINGS, eventsIn, poolOf, poolVaultOf, readCreate, sharingOf, curveOf, volumeOf, SOL } from '../src/lib/server/chain/pump-ix'
import { SEEN_RULES, curveBuy, feesOf } from '../src/lib/server/chain/pump-math'
import { factsOf } from '../src/lib/server/chain/read'
import { eventStep, fakeChain, names, steps, unitsOf } from './fake-chain'
import type { Signable } from '../src/lib/types'

// What the site asks of pump.fun, and what it believes of the answers. No program runs here, so amounts are proven in
// pump-math.test.ts, by scripts/chain-check.ts and by scripts/chain-prove.ts.

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-chain-pump-'))
const fake = await fakeChain()
const [keeper, person] = [Keypair.generate(), Keypair.generate()], ops = Keypair.generate().publicKey
writeFileSync(path.join(DATA, 'keeper.json'), JSON.stringify([...keeper.secretKey]))
Object.assign(process.env, {
  // The longest address of a site that still fits into a launch.
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'https://ploot-games-test.com', RPC_URL: fake.url, OPS_WALLET: ops.toBase58(),
  KEEPER_KEYPAIR_PATH: path.join(DATA, 'keeper.json'), TREASURY_SEED: 'n'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'true',
})
const D = await import('../src/lib/server/db')
const { pumpAdapter, treasuryTx } = await import('../src/lib/server/chain/pump')
const { treasuryAddress } = await import('../src/lib/server/chain/keys')
const { CHANGED, checkIntent, explain } = await import('../src/lib/server/chain/facts')
const { noteRehearsal } = await import('../src/lib/server/chain/rehearsal')
const { createIntent } = await import('../src/lib/server/chain/intents')
const { tradesIn } = await import('../src/lib/server/chain/trades')
const { blankEconomy } = await import('../src/lib/rules')
const c = pumpAdapter()
afterAll(() => { fake.close(); D.db().close(); rmSync(DATA, { recursive: true, force: true }) })
beforeEach(() => {
  fake.sent.length = 0
  fake.onSend(undefined)
  fake.onSimulate(() => ({ err: null }))
  fake.block(1)
  for (const t of ['ledger', 'kv', 'intents']) D.run(`DELETE FROM ${t}`)
  D.kvSet('sol-usd', { usd: 100, ts: Date.now() })
  fake.sol(person.publicKey, 10_000_000_000)
  fake.sol(keeper.publicKey, 1_000_000_000)
  fake.sol(ops, 1_000_000)
})

const key = () => Keypair.generate().publicKey
const launch = (more: Partial<Parameters<typeof c.prepareLaunch>[0]> = {}) =>
  c.prepareLaunch({ gameId: 'g', creator: person.publicKey.toBase58(), name: 'Neon Arena', symbol: 'NEON', metadataUri: 'https://ploot-games-test.com/m/', firstBuy: 0n, ...more })
const signed = (base64: string, who = person) => { const tx = VersionedTransaction.deserialize(Buffer.from(base64, 'base64')); tx.sign([who]); return Buffer.from(tx.serialize()).toString('base64') }
const raw = (s: Signable) => ('base64' in s ? s.base64 : '')
let n = 0
/** A game of ours with a coin. */
function game(more: Partial<Parameters<typeof fake.coin>[0]> = {}) {
  const mint = more.mint ?? key(), treasury = new PublicKey(treasuryAddress(mint.toBase58())), id = `g${++n}`
  fake.coin({ mint, creator: treasury, wallet: key(), at: 1, name: 'Neon', symbol: 'NEON', ...more })
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, target_usd, created_at) VALUES(?,?,'live','','fps','claude','x','X','','',?,'c',?,?,?,1,1)`,
    id, id, JSON.stringify(blankEconomy()), treasury.toBase58(), mint.toBase58(), curveOf(mint).toBase58())
  return { mint, treasury, ref: { gameId: id, mint: mint.toBase58(), pool: curveOf(mint).toBase58(), ammPool: more.moved ? poolOf(mint).toBase58() : null, treasury: treasury.toBase58(), road: 'own' as const, origin: 'launched' as const } }
}
type Game = ReturnType<typeof game>
const claim = (g: Game, side: 'build' | 'split', o: { unsorted?: bigint; force?: boolean } = {}) => c.claimFees(g.ref, { side: () => side, unsorted: () => o.unsorted ?? 0n, force: o.force ?? true })
const paid = (tx: VersionedTransaction, to: PublicKey) => steps(tx).filter((i) => i.programId.equals(SystemProgram.programId)).map((i) => SystemInstruction.decodeTransfer(i)).filter((t) => t.toPubkey.equals(to)).map((t) => t.lamports)
/** The programs do what a claim asks for. */
const claims = (g: Game, fees: bigint) => fake.onSend((tx) => {
  fake.sol(curveOf(g.mint), 1); fake.coin({ mint: g.mint, creator: g.treasury, wallet: key(), at: 1 })
  return { sol: { [ops.toBase58()]: paid(tx, ops)[0]! }, events: [eventStep('pump', 'CollectCreatorFeeEvent', { creator: g.treasury, creator_fee: fees, quote_mint: SOL })] }
})
/** What the ledger does with a claim. */
const book = (g: Game, signature: string) => D.run(`INSERT INTO ledger(game_id, account, kind, usd, quote, ref, created_at) VALUES(?, 'ops', 'ops_fee', 0, '1', ?, 1)`, g.ref.gameId, signature)

describe('a launch', () => {
  test('names the treasury as the creator of the coin, and the wallet only pays', async () => {
    const p = await launch(), tx = VersionedTransaction.deserialize(Buffer.from(raw(p.signable), 'base64')), [create, ...rest] = steps(tx)
    expect(rest).toEqual([])
    expect(p).toMatchObject({ treasury: treasuryAddress(p.mint), pool: curveOf(new PublicKey(p.mint)).toBase58() })
    expect(readCreate({ program: create!.programId.toBase58(), accounts: create!.keys.map((k) => k.pubkey.toBase58()), data: create!.data })).toEqual({
      name: 'Neon Arena', symbol: 'NEON', uri: `https://ploot-games-test.com/m/${p.mint}`, creator: p.treasury, mint: p.mint, payer: person.publicKey.toBase58(), curve: p.pool,
    })
    // Neither the keeper nor the treasury has anything to do with it.
    expect(tx.message.staticAccountKeys.slice(0, tx.message.header.numRequiredSignatures).map(String)).toEqual([person.publicKey.toBase58(), p.mint])
  })

  test('the longest name, ticker and site address fit together with a first buy', async () => {
    const p = await launch({ name: 'N'.repeat(32), symbol: 'S'.repeat(10), firstBuy: 1_000_000_000n })
    expect(Buffer.from(raw(p.signable), 'base64').length).toBeLessThanOrEqual(1232)
    expect(names(VersionedTransaction.deserialize(Buffer.from(raw(p.signable), 'base64')))).toEqual(['pump.create_v2', 'open', 'pump.buy_exact_quote_in_v3'])
    await expect(launch({ name: 'é'.repeat(17) })).rejects.toMatchObject({ code: 'bad_name' })
    await expect(launch({ symbol: 'S'.repeat(11) })).rejects.toMatchObject({ code: 'bad_symbol' })
  })

  test('what the first buy brings and costs is said to the unit, with the tax of the first slot', async () => {
    expect((await launch()).firstBuy).toBeNull()
    const { firstBuy } = await launch({ firstBuy: 1_000_000_000n }), exact = curveBuy(SEEN_RULES.start, 1_000_000_000n, SEEN_RULES, SEEN_RULES.firstSlotTax), plain = curveBuy(SEEN_RULES.start, 1_000_000_000n, SEEN_RULES)
    expect(firstBuy).toMatchObject({ amountOut: String(exact.coin), feeQuote: String(feesOf(exact)), fees: { totalBps: 225, creatorBps: 30 } })
    expect(exact.coin).toBeLessThan(plain.coin)
  })

  test('a first buy that takes the whole curve, or more than the wallet has, is refused', async () => {
    await expect(launch({ firstBuy: 11_000_000_000n })).rejects.toMatchObject({ code: 'low_balance' })
    fake.sol(person.publicKey, 200_000_000_000)
    await expect(launch({ firstBuy: 100_000_000_000n })).rejects.toThrow(/buys the whole curve/)
  })

  test('while pump.fun makes no new coins nobody is asked to sign', async () => {
    fake.rules(false)
    await expect(pumpAdapter().prepareLaunch({ gameId: 'g', creator: person.publicKey.toBase58(), name: 'A', symbol: 'A', metadataUri: 'https://x.test/m/', firstBuy: 0n })).rejects.toMatchObject({ code: 'not_ready' })
    fake.rules()
  })

  test('counts only when exactly this transaction landed, and the coin itself names the treasury', async () => {
    const p = await launch(), id = p.signable.intent, mint = new PublicKey(p.mint)
    const other = VersionedTransaction.deserialize(Buffer.from(raw((await launch()).signable), 'base64'))
    other.sign([person])
    await expect(c.settle(id, Buffer.from(other.serialize()).toString('base64'))).rejects.toMatchObject({ code: 'mismatch' })
    expect(fake.sent).toHaveLength(0)
    // It landed, but pump.fun says that somebody else earns.
    fake.onSend(() => { fake.coin({ mint, creator: key(), wallet: person.publicKey, at: 1 }); return {} })
    await expect(c.settle(id, signed(raw(p.signable)))).rejects.toThrow(/its trading fees would go somewhere else/)
    fake.coin({ mint, creator: new PublicKey(p.treasury), wallet: person.publicKey, at: 1 })
    const { signature } = await c.settle(id, signed(raw(p.signable)))
    expect(await c.settle(id, signature)).toEqual({ signature })
  })

  test('a launch for another creator, or with other words, is not ours', async () => {
    const p = await launch(), tx = VersionedTransaction.deserialize(Buffer.from(raw(p.signable), 'base64')), i = steps(tx)[0]!
    const facts = (data: Buffer) => ({ failed: null, signers: [person.publicKey.toBase58(), p.mint], accounts: [], memos: [], coins: [], steps: [{ program: i.programId.toBase58(), accounts: i.keys.map((k) => k.pubkey.toBase58()), data }] }) as never
    const data = { mint: p.mint, treasury: p.treasury, pool: p.pool, name: 'Neon Arena', symbol: 'NEON', uri: `https://ploot-games-test.com/m/${p.mint}`, firstBuy: '0', minOut: '0' }
    const intent = { id: 'i', kind: 'launch' as const, wallet: person.publicKey.toBase58(), data }
    expect(() => checkIntent(intent, facts(i.data))).not.toThrow()
    const at = i.data.indexOf(new PublicKey(p.treasury).toBuffer()), bad = Buffer.from(i.data)
    key().toBuffer().copy(bad, at)
    expect(() => checkIntent(intent, facts(bad))).toThrow(/trading fees would go somewhere else/)
    expect(() => checkIntent({ ...intent, data: { ...data, name: 'Other' } }, facts(i.data))).toThrow(/other details/)
    expect(() => checkIntent({ ...intent, data: { ...data, firstBuy: '5', minOut: '5' } }, facts(i.data))).toThrow(/first buy is missing/)
  })
})

describe('who earns', () => {
  test('fees are counted in all four places where pump.fun keeps them', async () => {
    const g = game({ moved: true, fees: 800 })
    fake.vault(g.treasury, 50)
    fake.token(poolVaultOf(g.treasury), SOL, 5n)
    expect(await c.pool(g.ref)).toMatchObject({ road: 'own', claimable: 855n, place: 'pool', ammPool: g.ref.ammPool })
    expect(await c.pool(game({ fees: 700 }).ref)).toMatchObject({ road: 'own', claimable: 700n, place: 'curve', ammPool: null })
  })

  test('a fee sharing counts only while it gives everything to the treasury', async () => {
    const g = game({ creator: key() })
    fake.coin({ mint: g.mint, creator: sharingOf(g.mint), wallet: key(), at: 1, fees: 40 })
    fake.share(g.mint, key(), g.treasury, true)
    expect(await c.pool(g.ref)).toMatchObject({ road: 'shared', claimable: 40n })
    fake.share(g.mint, key(), key(), true)
    expect(await c.pool(g.ref)).toMatchObject({ road: 'lost', claimable: 0n })
  })

  test('when pump.fun names somebody else, the site sees it and sends nothing', async () => {
    const g = game({ creator: key(), fees: 5_000_000 })
    expect(await c.pool(g.ref)).toMatchObject({ road: 'lost', claimable: 0n })
    fake.sol(g.treasury, 9_000_000)
    expect(await claim(g, 'build', { unsorted: 5_000_000n })).toBeNull()
    expect(fake.sent).toHaveLength(0)
  })
})

describe('a claim', () => {
  test('before the first version everything goes to the expenses address, but the rent of the treasury', async () => {
    const g = game({ fees: 5_000_000 })
    claims(g, 5_000_000n)
    const r = await claim(g, 'build')
    const tx = fake.sent[0]!, give = 5_000_000n - 329_600n
    expect(names(tx)).toEqual(['pump.sweep_creator_fee', 'pump.collect_creator_fee_v2', 'send SOL', `ploot:claim:${r!.terms.id}:b`])
    expect(r).toMatchObject({ collected: 5_000_000n, ops: give, terms: { side: 'build', income: give, ops: give } })
    expect(paid(tx, ops)).toEqual([give])
    expect(tx.message.staticAccountKeys[0]!.equals(keeper.publicKey)).toBe(true)
  })

  test('after it one half goes, and money that nobody divided yet is divided too', async () => {
    const g = game({ fees: 5_000_000 })
    fake.sol(g.treasury, 2_000_000)
    claims(g, 5_000_000n)
    const r = await claim(g, 'split', { unsorted: 1_000_001n })
    expect(r).toMatchObject({ collected: 5_000_000n, terms: { side: 'split', income: 6_000_001n, ops: 3_000_000n } })
    expect(names(fake.sent[0]!).at(-1)).toBe(`ploot:claim:${r!.terms.id}:s`)
  })

  test('one that landed is handed back until it is booked, and then never again', async () => {
    const g = game({ fees: 5_000_000 })
    claims(g, 5_000_000n)
    const r = await claim(g, 'build')
    expect(await claim(g, 'split')).toEqual(r)
    expect(fake.sent).toHaveLength(1)
    book(g, r!.signature)
    expect(await claim(g, 'split')).toBeNull()
    expect(D.kvGet(`claim-terms:${g.ref.gameId}`)).toBeUndefined()
  })

  test('one that never arrived is made again with the same id, side and amounts, whatever changed since', async () => {
    const g = game({ fees: 5_000_000 })
    fake.onSend(() => { throw new Error('Transaction simulation failed: custom program error: 0x1786') })
    await expect(claim(g, 'build')).rejects.toMatchObject({ code: 'rejected' })
    const kept = D.kvGet<{ id: string }>(`claim-terms:${g.ref.gameId}`)!
    fake.coin({ mint: g.mint, creator: g.treasury, wallet: key(), at: 1, fees: 9_000_000 })
    claims(g, 9_000_000n)
    const r = await claim(g, 'split')
    expect(r).toMatchObject({ collected: 9_000_000n, terms: { id: kept.id, side: 'build', ops: 4_670_400n } })
    expect(fake.sent).toHaveLength(1)
  })

  test('when the money for the old terms is not there any more, the amounts shrink and id and side stay', async () => {
    const g = game({ fees: 5_000_000 })
    fake.onSend(() => { throw new Error('Transaction simulation failed: custom program error: 0x1786') })
    await expect(claim(g, 'build')).rejects.toMatchObject({ code: 'rejected' })
    const kept = D.kvGet<{ id: string }>(`claim-terms:${g.ref.gameId}`)!
    fake.coin({ mint: g.mint, creator: g.treasury, wallet: key(), at: 1, fees: 3_000_000 })
    claims(g, 3_000_000n)
    expect(await claim(g, 'split')).toMatchObject({ terms: { id: kept.id, side: 'build', ops: 2_670_400n } })
  })

  test('too little waits, wrapped SOL that a stranger brought is unwrapped, and a registered coin is never claimed', async () => {
    const g = game({ fees: 1_000_000 })
    expect(await claim(g, 'build', { force: false })).toBeNull()
    fake.token(g.treasury, SOL, 7_000_000n)
    claims(g, 1_000_000n)
    await claim(g, 'split', { unsorted: 7_000_000n })
    expect(names(fake.sent[0]!).slice(0, 2)).toEqual(['close', 'pump.sweep_creator_fee'])
    expect(await c.claimFees({ ...g.ref, origin: 'registered' }, { side: () => 'split', unsorted: () => 0n, force: true })).toBeNull()
  })

  test('while payouts are held it passes on only what it brings itself', async () => {
    const g = game({ fees: 5_000_000 })
    fake.sol(g.treasury, 50_000_000)
    D.holdBooks({ why: 'recovered', madeAt: null } as never)
    claims(g, 5_000_000n)
    expect(await claim(g, 'split', { unsorted: 40_000_000n })).toMatchObject({ terms: { income: 5_000_000n, ops: 2_500_000n } })
  })
})

describe('what leaves a treasury', () => {
  test('a purchase costs the pot only what it was given, happens once, and its terms cannot change', async () => {
    const g = game()
    fake.sol(g.treasury, 100_000_000)
    fake.onSend(() => ({ coin: [{ owner: g.ref.treasury, mint: g.ref.mint, delta: 777n }] }))
    const r = await c.buyback(g.ref, 50_000_000n, 'b')
    expect(r.coinOut).toBe(777n)
    expect(await c.buyback(g.ref, 50_000_000n, 'b')).toEqual(r)
    expect(fake.sent).toHaveLength(1)
    // The keeper pays for the small account that pump.fun keeps for every trader, and for the first coin account.
    expect(names(fake.sent[0]!)).toEqual(['send SOL', 'open', 'pump.buy_exact_quote_in_v3', 'ploot:buyback:b'])
    expect(steps(fake.sent[0]!)[1]!.keys[0]!.pubkey.equals(keeper.publicKey)).toBe(true)
    await expect(c.buyback(g.ref, 40_000_000n, 'b')).rejects.toMatchObject({ code: 'mismatch' })
    await expect(c.buyback(g.ref, 100_000_000n, 'c')).rejects.toMatchObject({ code: 'low_balance' })
    fake.sol(g.treasury, 9_000_000_000)
    await expect(c.buyback(g.ref, 5_000_000_000n, 'd')).rejects.toMatchObject({ code: 'too_big' })
  })

  test('a prize, a burn and money for building go out once each, and what the chain shows has to fit', async () => {
    const g = game(), winner = key().toBase58(), T = g.ref.treasury, mint = g.ref.mint
    fake.sol(g.treasury, 100_000_000)
    fake.token(g.treasury, g.mint, 1_000n)
    fake.onSend(() => ({}))
    const prize = await c.payReward(g.ref, winner, 400n, 'r')
    expect(await c.payReward(g.ref, winner, 400n, 'r')).toEqual(prize)
    await expect(c.payReward(g.ref, key().toBase58(), 400n, 'r')).rejects.toMatchObject({ code: 'mismatch' })
    await expect(c.payReward(g.ref, winner, 1_001n, 'r2')).rejects.toMatchObject({ code: 'low_balance' })
    fake.onSend(() => ({ coin: [{ owner: T, mint, delta: -100n }] }))
    await c.burn(g.ref, 100n, 'x')
    fake.onSend(() => ({ coin: [{ owner: T, mint, delta: -100n }, { owner: winner, mint, delta: 100n }] }))
    await expect(c.burn(g.ref, 100n, 'y')).rejects.toMatchObject({ code: 'mismatch' })
    fake.onSend(() => ({ sol: { [T]: -5_000n, [ops.toBase58()]: 5_000n } }))
    await c.fundBuild(g.ref, 5_000n, 'f')
    fake.onSend(() => ({ sol: { [T]: -5_000n, [ops.toBase58()]: 4_999n } }))
    await expect(c.fundBuild(g.ref, 5_000n, 'f2')).rejects.toMatchObject({ code: 'mismatch' })
    expect(fake.sent.map((tx) => names(tx).at(-1))).toEqual(['ploot:reward:r', 'ploot:burn:x', 'ploot:burn:y', 'ploot:build:f', 'ploot:build:f2'])
  })

  test('nothing leaves while payouts are held, but what has left is still found', async () => {
    const g = game()
    fake.token(g.treasury, g.mint, 1_000n)
    fake.onSend(() => ({}))
    const one = await c.payReward(g.ref, key().toBase58(), 1n, 'a').catch((e: Error) => e)
    const to = (D.kvGet<{ data: { to: string } }>('reward:a')!).data.to
    D.holdBooks({ why: 'recovered', madeAt: null } as never)
    expect(await c.payReward(g.ref, to, 1n, 'a')).toEqual(one)
    await expect(c.payReward(g.ref, to, 1n, 'b')).rejects.toMatchObject({ code: 'payouts_stopped' })
  })
})

describe('compute units', () => {
  // Measured on mainnet on 28 Dec 2026. Finding the address of a coin account starts at 255 and costs 1,500 for every try below.
  // This wallet needs nineteen more for this coin, which happens to about one in 500,000.
  const COIN = new PublicKey('EtJD6hSPf8W82WW6r3eHfjistaUQMHhGsa1uBUqmpump'), UNLUCKY = new PublicKey('6gvPoG7izBA4Z9F23Q91ARR2ytEV4761x7M3W6fDbLeN')
  const tries = 255 - PublicKey.findProgramAddressSync([UNLUCKY.toBuffer(), COIN_PROGRAM.toBuffer(), COIN.toBuffer()], ASSOCIATED_TOKEN_PROGRAM_ID)[1]
  let lucky: Game | undefined
  const letters = (tx: VersionedTransaction) => names(tx).at(-1)!.length

  test('a prize with the longest id reaches a wallet whose coin account takes many tries to find', async () => {
    expect(tries).toBe(19)
    const g = lucky ??= game({ mint: COIN })
    fake.token(g.treasury, g.mint, 1_000n)
    fake.onSend(() => ({}))
    // The game, the longest name of a contest, the minute in which its round began, and the place.
    await c.payReward(g.ref, UNLUCKY.toBase58(), 400n, `abcdefghij012345-c-${'x'.repeat(32)}-2026-12-28T0950-10`)
    const tx = fake.sent[0]!, need = 22_100 + 1_500 * tries + 360 * letters(tx)
    expect(need).toBeGreaterThan(80_000)
    expect(unitsOf(tx)).toBeGreaterThan(need * 1.3)
  })

  test('so does a payment for the item with the longest id, to a treasury like that', async () => {
    const g = lucky ??= game({ mint: COIN }), who = person.publicKey.toBase58()
    fake.token(person.publicKey, g.mint, 5_000n)
    const id = createIntent({ kind: 'purchase', gameId: g.ref.gameId, wallet: who, ttlMs: 60_000, data: { purchase: { itemId: 'i'.repeat(32), price: '1' } } })
    const tx = VersionedTransaction.deserialize(Buffer.from(raw(await c.preparePurchase({ ...g.ref, treasury: UNLUCKY.toBase58() }, who, 1_000n, id)), 'base64')), need = 22_100 + 1_500 * tries + 360 * letters(tx)
    expect(names(tx).at(-1)).toContain('i'.repeat(32))
    expect(need).toBeGreaterThan(75_000)
    expect(unitsOf(tx)).toBeGreaterThan(need * 1.3)
  })

  test('a burn has room for its memo', async () => {
    const g = game()
    fake.token(g.treasury, g.mint, 1_000n)
    fake.onSend(() => ({ coin: [{ owner: g.ref.treasury, mint: g.ref.mint, delta: -100n }] }))
    await c.burn(g.ref, 100n, 'prizes.V1StGXR8_Z5jdHi6B-myT')
    expect(unitsOf(fake.sent[0]!)).toBeGreaterThan((4_300 + 360 * letters(fake.sent[0]!)) * 1.5)
  })
})

describe('when pump.fun changes something', () => {
  const refuse = (program: PublicKey, code: number, step = 2) => ({ err: { InstructionError: [step, { Custom: code }] }, logs: [`Program ${program.toBase58()} failed: custom program error: 0x${code.toString(16)}`] })

  test('a rehearsal plays a launch, a purchase, a sale and a claim in one, and sends nothing', async () => {
    expect(await c.rehearse('curve')).toEqual({ ok: true })
    const tx = fake.simulated.at(-1)!
    expect(names(tx)).toEqual(['pump.create_v2', 'open', 'pump.buy_exact_quote_in_v3', 'pump.sell_v3', 'pump.sweep_creator_fee', 'pump.collect_creator_fee_v2'])
    expect(tx.signatures.every((s) => s.every((b) => b === 0))).toBe(true)
    expect(fake.sent).toHaveLength(0)
    const g = game({ moved: true, fees: 900 })
    expect(await c.rehearse('pool', g.ref)).toEqual({ ok: true })
    expect(names(fake.simulated.at(-1)!)).toEqual(['open', 'open', 'send SOL', expect.anything(), 'amm.buy_exact_quote_in_v2', 'amm.sell_v2'])
    expect(await c.rehearse('claim', g.ref)).toEqual({ ok: true })
    expect(names(fake.simulated.at(-1)!)).toEqual(['amm.sweep_creator_fee', 'amm.transfer_creator_fees_to_pump_v2', 'pump.collect_creator_fee_v2'])
    expect(await c.rehearse('claim', game({ moved: true }).ref)).toBeNull()
    expect(await c.rehearse('pool', game().ref)).toBeNull()
  })

  test('it is asked a second time with settings read again, and only then something has changed', async () => {
    let n = 0
    fake.onSimulate(() => (n++ ? { err: null } : refuse(PUMP, 6057)))
    expect(await c.rehearse('curve')).toEqual({ ok: true })
    expect(n).toBe(2)
    for (const [program, code, why] of [[PUMP, 101, 'error 101'], [PUMP, 102, 'error 102'], [PUMP, 3005, 'error 3005'], [PUMP, 6057, 'BuybackFeeRecipientNotAuthorized'], [AMM, 6053, 'BuybackFeeRecipientNotAuthorized'], [PUMP, 6999, 'error 6999']] as const) {
      fake.onSimulate(() => refuse(program, code, 3))
      expect(await c.rehearse('curve')).toEqual({ ok: false, step: 'a sale', why, changed: true })
    }
    // Something else is wrong. It is said too, but nobody is held up by it.
    fake.onSimulate(() => refuse(PUMP, 6024))
    expect(await c.rehearse('curve')).toEqual({ ok: false, step: 'a buy', why: 'Overflow', changed: false })
    // A keeper without SOL says nothing about pump.fun.
    fake.onSimulate(() => ({ err: 'InvalidAccountForFee' }))
    expect(await c.rehearse('curve')).toMatchObject({ ok: null })
  })

  test('people read one sentence, and nobody is asked to sign what cannot work', async () => {
    for (const code of [101, 102, 3005, 6057]) expect(explain(refuse(PUMP, code).logs[0])).toBe('pump.fun changed something. Nothing was moved. We are working on it.')
    // The same numbers of another program, prices and empty wallets are something else.
    expect(explain(refuse(key(), 102).logs[0])).toMatch(/code 102/)
    expect(explain(refuse(PUMP, 6002).logs[0])).toMatch(/slippage limit/)
    const g = game(), moved = game({ moved: true }), who = person.publicKey.toBase58()
    noteRehearsal('curve', { ok: false, step: 'a buy', why: 'error 3005', changed: true })
    await expect(launch()).rejects.toMatchObject({ code: 'changed', message: CHANGED })
    await expect(c.prepareSwap(g.ref, who, 'buy', 1_000_000n, 100)).rejects.toMatchObject({ code: 'changed', message: CHANGED })
    // The open market is another program.
    await c.prepareSwap(moved.ref, who, 'buy', 1_000_000n, 100)
    // Without a worker that looks again nobody is held up for long.
    noteRehearsal('curve', { ok: false, step: 'a buy', why: 'error 3005', changed: true }, Date.now() - 16 * 60_000)
    await c.prepareSwap(g.ref, who, 'buy', 1_000_000n, 100)
    noteRehearsal('curve', { ok: false, step: 'a buy', why: 'Overflow', changed: false })
    await launch()
  })

  test('a trade or launch that comes back failed makes the site read the settings again', async () => {
    const g = game(), { signable } = await c.prepareSwap(g.ref, person.publicKey.toBase58(), 'buy', 1_000_000n, 100)
    const names_ = () => fake.asked.filter((k) => k === SETTINGS[0]!.toBase58()).length, before = names_()
    await c.prepareSwap(g.ref, person.publicKey.toBase58(), 'buy', 1_000_000n, 100)
    expect(names_()).toBe(before)
    // The wallet sent it by itself, and it failed.
    const signature = bs58.encode(Buffer.from(Keypair.generate().secretKey))
    fake.failed.set(signature, { InstructionError: [3, { Custom: 6057 }] })
    await expect(c.settle(signable.intent, signature)).rejects.toMatchObject({ code: 'failed' })
    await c.prepareSwap(g.ref, person.publicKey.toBase58(), 'buy', 1_000_000n, 100)
    expect(names_()).toBe(before + 1)
  })
})

describe('the market', () => {
  test('while the coin moves nobody can trade, and the price stays where the curve ended', async () => {
    const g = game({ moved: 'waiting' })
    expect(await c.pool(g.ref)).toMatchObject({ place: 'moving' })
    await expect(c.quote(g.ref, 'buy', 1_000_000n, 100)).rejects.toMatchObject({ code: 'graduating' })
    await expect(c.prepareSwap(g.ref, person.publicKey.toBase58(), 'buy', 1_000_000n, 100)).rejects.toMatchObject({ code: 'graduating' })
  })

  test('a trade on PumpSwap pays with wrapped SOL and leaves none behind', async () => {
    const g = game({ moved: true }), { signable, quote } = await c.prepareSwap(g.ref, person.publicKey.toBase58(), 'buy', 1_000_000_000n, 100)
    expect(quote.fees).toEqual({ totalBps: 125, creatorBps: 30, protocolBps: 93, lpBps: 2 })
    expect(names(VersionedTransaction.deserialize(Buffer.from(raw(signable), 'base64')))).toEqual(['open', 'open', 'send SOL', expect.anything(), 'amm.buy_exact_quote_in_v2', 'close', `ploot:${signable.intent}`])
  })

  test('an account for wrapped SOL that somebody already has stays open', async () => {
    const g = game({ moved: true }), who = Keypair.generate(), buy = async (side: 'buy' | 'sell') => names(VersionedTransaction.deserialize(Buffer.from(raw((await c.prepareSwap(g.ref, who.publicKey.toBase58(), side, 1_000_000n, 100)).signable), 'base64')))
    fake.sol(who.publicKey, 1_000_000_000)
    fake.token(who.publicKey, g.mint, 5_000_000n)
    expect(await buy('buy')).toContain('close')
    expect(await buy('sell')).toContain('close')
    fake.token(who.publicKey, SOL, 700n)
    expect(await buy('buy')).not.toContain('close')
    expect(await buy('sell')).not.toContain('close')
  })

  test('a treasury closes only what its own purchase has opened, and then the keeper gets the rent back', async () => {
    const make = async (wrapped: bigint | null) => {
      const g = game({ moved: true })
      fake.sol(g.treasury, 100_000_000)
      if (wrapped !== null) fake.token(g.treasury, SOL, wrapped)
      fake.sent.length = 0
      fake.onSend(() => ({ coin: [{ owner: g.ref.treasury, mint: g.ref.mint, delta: 7n }] }))
      await c.buyback(g.ref, 5_000_000n, `w${n}`)
      return { ...g, tx: fake.sent[0]! }
    }
    const none = await make(null), some = await make(9n), empty = await make(0n)
    expect(names(none.tx).filter((x) => x === 'close')).toHaveLength(1)
    expect(paid(none.tx, keeper.publicKey)).toEqual([2_074_080n])
    // What was in there is unwrapped first, and then it is like the one before.
    expect(names(some.tx).filter((x) => x === 'close')).toHaveLength(2)
    expect(paid(some.tx, keeper.publicKey)).toEqual([2_074_080n])
    // The rent of this one is not the keeper's.
    expect(names(empty.tx)).not.toContain('close')
    expect(paid(empty.tx, keeper.publicKey)).toEqual([])
  })

  test('the first purchase of a treasury brings the rent for an account as long as those of others are now', async () => {
    const g = game(), trader = key(), c = pumpAdapter()
    fake.sol(g.treasury, 100_000_000)
    fake.rents.set(137, 1_111).set(177, 2_222)
    fake.onSend(() => ({ events: [eventStep('pump', 'TradeEvent', { mint: g.mint, is_buy: true, user: trader })], coin: [{ owner: g.ref.treasury, mint: g.ref.mint, delta: 7n }] }))
    const first = async (id: string) => { await c.buyback(g.ref, 5_000_000n, id); return paid(fake.sent.at(-1)!, g.treasury) }
    expect(await first('v1')).toEqual([1_111n])
    // The one before this is in the list of the curve, and pump.fun has made its account longer.
    fake.listed(curveOf(g.mint), bs58.encode(fake.sent[0]!.signatures[0]!))
    fake.accounts.set(volumeOf('curve', trader).toBase58(), { owner: PUMP, data: Buffer.alloc(177), lamports: 1 })
    expect(await first('v2')).toEqual([2_222n])
  })

  test('only plain coins of pump.fun with a SOL pair can be registered', async () => {
    const good = game({ name: 'Ploot', symbol: 'PLOOT', uri: 'https://x.test/1', fees: 5 })
    expect(await c.lookAt(good.ref.mint)).toMatchObject({ mint: good.ref.mint, name: 'Ploot', symbol: 'PLOOT', uri: 'https://x.test/1', pool: good.ref.pool, creator: good.ref.treasury, tokenProgram: 'token2022' })
    const no = async (curve: Record<string, unknown>) => (await c.lookAt(game({ curve }).ref.mint) as { refused: string }).refused
    expect(await no({ quote_mint: key() })).toMatch(/SOL pair/)
    expect(await no({ is_mayhem_mode: true })).toMatch(/mayhem/)
    expect(await no({ is_cashback_coin: true })).toMatch(/back to traders/)
    expect(await no({ is_holder_reward: true })).toMatch(/holders/)
    expect(await c.lookAt(key().toBase58())).toEqual({ refused: 'There is no coin with this address.' })
    expect(await c.lookAt('nonsense')).toMatchObject({ refused: expect.stringMatching(/not the address/) })
    const lone = game()
    fake.accounts.delete(lone.ref.pool)
    expect(await c.lookAt(lone.ref.mint)).toEqual({ refused: 'This coin was not launched on pump.fun.' })
    const open = game(), a = fake.accounts.get(open.ref.mint)!
    a.data.writeUInt32LE(1, 0)
    expect(await c.lookAt(open.ref.mint)).toMatchObject({ refused: expect.stringMatching(/still make more/) })
  })
})

describe('reading what happened', () => {
  const g = { mint: key().toBase58(), pool: key().toBase58() }, { start } = SEEN_RULES
  const bought = { mint: new PublicKey(g.mint), is_buy: true, quote_amount: 1_000n, token_amount: 50n, fee: 10n, creator_fee: 3n, virtual_token_reserves: start.vToken - 50n, virtual_quote_reserves: start.vQuote + 1_000n }
  const facts = (inner: unknown[]) => ({ failed: null, at: 7, inner }) as never

  test('a trade is what the program itself says, and not what a stranger writes in the same words', () => {
    const real = eventStep('pump', 'TradeEvent', bought)
    expect(tradesIn(facts([real]), g, g.pool)).toMatchObject([{ at: 7, side: 'buy', volume: 1_000n, fee: 13n, creatorFee: 3n, before: { coin: start.vToken, quote: start.vQuote }, after: { coin: start.vToken - 50n, quote: start.vQuote + 1_000n } }])
    expect(tradesIn(facts([{ ...real, program: key().toBase58() }]), g, g.pool)).toEqual([])
    expect(tradesIn(facts([eventStep('pump', 'TradeEvent', { ...bought, mint: key() })]), g, g.pool)).toEqual([])
    expect(eventsIn([real])[0]!.name).toBe('TradeEvent')
  })

  test('an unknown kind of transaction holds nothing up, unless it moved something of ours', () => {
    const [T, O] = [key().toBase58(), key().toBase58()], ref = { mint: g.mint, treasury: T }
    const raw = (moved: number) => factsOf({
      slot: 1, version: 9, transaction: { signatures: ['s'], message: { accountKeys: [O, T], header: { numRequiredSignatures: 1 }, instructions: [] } },
      meta: { err: null, preBalances: [5, 100], postBalances: [5, 100 + moved] },
    })
    expect(treasuryTx(ref, O, raw(0))).toMatchObject({ quote: 0n, signed: false, claim: null })
    expect(() => treasuryTx(ref, O, raw(5))).toThrow(/cannot read yet/)
  })

  test('errors of pump.fun become sentences, and only its own numbers count as its errors', () => {
    const failed = (program: string, code: number) => `Program ${program} failed: custom program error: 0x${code.toString(16)}`
    const pump = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'
    expect(explain(failed(pump, 6002))).toMatch(/slippage limit/)
    expect(explain(failed(pump, 6005))).toMatch(/moving to its open market/)
    expect(explain(failed('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 1))).toMatch(/not enough balance/)
    expect(explain(failed(key().toBase58(), 6002))).toBe('The transaction failed on-chain (code 6002). Nothing was moved.')
  })
})
