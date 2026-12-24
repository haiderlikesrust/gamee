import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import BN from 'bn.js'
import { DynamicBondingCurveClient } from '@meteora-ag/dynamic-bonding-curve-sdk'
import { MintLayout, NATIVE_MINT, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Connection, Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import { sandbox } from './builder-helpers'
import { fakeChain } from './fake-chain'

// A launch whose signature nobody here hears of, and a wallet of ours that is empty. The real chain code against a pretend
// Solana on this computer.

const fake = await fakeChain()
const [keeper, person] = [Keypair.generate(), Keypair.generate()]
const creator = person.publicKey.toBase58()
/** What time it is, in blocks. A transaction made now can land until block 1,000. */
const height = { confirmed: 900, finalized: 900 }
const rpc = createServer((req, res) => {
  let body = ''
  req.on('data', (d) => { body += d }).on('end', async () => {
    const ask = JSON.parse(body) as { id: string; method: string; params?: { commitment?: 'confirmed' }[] }
    const own: Record<string, unknown> = { getEpochInfo: { absoluteSlot: 1000, blockHeight: 900, epoch: 5, slotIndex: 1, slotsInEpoch: 432000, transactionCount: 1 }, getBlockHeight: height[ask.params?.[0]?.commitment ?? 'finalized'] }
    res.setHeader('content-type', 'application/json')
    if (own[ask.method]) return void res.end(JSON.stringify({ jsonrpc: '2.0', id: ask.id, result: own[ask.method] }))
    res.end(await (await fetch(fake.url, { method: 'POST', body, headers: { 'content-type': 'application/json' } })).text())
  })
})
await new Promise<void>((r) => rpc.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${(rpc.address() as AddressInfo).port}`
const root = sandbox({ CHAIN_MODE: 'devnet', AI_MODE: 'demo', SITE_URL: 'https://ploot.example', RPC_URL: url, OPS_WALLET: Keypair.generate().publicKey.toBase58(), KEEPER_KEYPAIR_PATH: 'k.json', TREASURY_SEED: 'n'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'false' })
writeFileSync(path.join(root, 'k.json'), JSON.stringify([...keeper.secretKey]))
const D = await import('../src/lib/server/db')
const auth = await import('../src/lib/server/auth')
const launch = await import('../src/lib/server/launch')
const { chain } = await import('../src/lib/server/chain')
const { saveImage } = await import('../src/lib/server/uploads')
const { env } = await import('../src/lib/server/env')
const { treasuryAddress } = await import('../src/lib/server/chain/keys')
const { resetPriceCache } = await import('../src/lib/server/chain/price')
const { keeperState, watchKeeper } = await import('../src/lib/server/keeper')
const { safetyView } = await import('../src/app/admin/safety-server')
const { POST: prepareRoute } = await import('../src/app/api/launch/prepare/route')
const { POST: confirmRoute } = await import('../src/app/api/launch/confirm/route')

let logo = ''
/** A curve that a launch can use. */
function curve() {
  const config = fake.curve(keeper.publicKey)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { program } = new DynamicBondingCurveClient(new Connection(url), 'confirmed').state as any
  const { discriminator, layout } = program.coder.accounts.accountLayouts.get('poolConfig')
  const a = fake.accounts.get(config.toBase58())!
  const v = layout.decode(a.data.subarray(discriminator.length))
  Object.assign(v, { partnerPermanentLockedLiquidityPercentage: 50, creatorPermanentLockedLiquidityPercentage: 50, tokenUpdateAuthority: 1, tokenDecimal: 6 })
  v.poolFees.baseFee.cliffFeeNumerator = new BN(30_000_000)
  const out = Buffer.alloc(20_000)
  a.data = Buffer.concat([Buffer.from(discriminator), out.subarray(0, layout.encode(v, out))])
  const e = env()
  D.kvSet('dbc-configs:devnet', [{ address: config.toBase58(), keeper: keeper.publicKey.toBase58(), solUsd: 150, quoteTarget: '1000000', createdAt: Date.now(), feeBps: e.TRADE_FEE_BPS, startCapUsd: e.START_CAP_USD, bondCapUsd: e.BOND_CAP_USD }])
  return config
}
const price = (usd: number) => { resetPriceCache(); D.kvSet('sol-usd', { usd, ts: Date.now() }) }
let config: PublicKey
beforeAll(async () => {
  logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 })
  const data = Buffer.alloc(MintLayout.span)
  MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 0n, decimals: 9, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, data)
  fake.accounts.set(NATIVE_MINT.toBase58(), { owner: TOKEN_PROGRAM_ID, data, lamports: 1_000_000 })
})
afterAll(() => { rpc.closeAllConnections(); rpc.close(); fake.close(); D.db().close(); process.chdir(path.parse(root).root) })
beforeEach(() => {
  fake.onSend(undefined)
  Object.assign(height, { confirmed: 900, finalized: 900 })
  for (const t of ['kv', 'rate_limits']) D.run(`DELETE FROM ${t}`)
  config = curve()
  price(150)
  fake.sol(person.publicKey, 10_000_000_000)
  fake.sol(keeper.publicKey, 1_000_000_000)
})
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (route: typeof prepareRoute, at: string, body: unknown) => { const r = await route(new Request(`https://ploot.example/api/launch/${at}`, { method: 'POST', body: JSON.stringify(body), headers: { origin: 'https://ploot.example', 'content-type': 'application/json', cookie: auth.sessionCookie(creator).split(';')[0]! } }), { params: Promise.resolve({}) }); return { status: r.status, body: await r.json() as any } }
const draft = (name: string) => ({ name, symbol: 'MALL', description: '', links: {}, builder: 'claude', higgsfield: false, plugins: {}, logo, prompt: 'A neon arena shooter with waves of robots in an old mall', economy: blankEconomy(), settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' } })
const prepare = (name: string, firstBuy = '0') => call(prepareRoute, 'prepare', { draft: draft(name), firstBuy })
const confirm = (gameId: string) => call(confirmRoute, 'confirm', { gameId })
/** The network has it, and nobody told us. */
const lands = (mint: string, name: string) => fake.coin({ mint: new PublicKey(mint), config, creator: new PublicKey(treasuryAddress(mint)), fees: 0, wallet: person.publicKey, at: 1, name, symbol: 'MALL' })
const coins = (name: string) => D.all<{ mint: string; status: string }>('SELECT mint, status FROM games WHERE name = ?', name)

test('buybacks from the description are in the rules of the coin, without another press', async () => {
  const asked = draft('Burning Mall')
  const r = await call(prepareRoute, 'prepare', { draft: { ...asked, prompt: `${asked.prompt}. Use 30% of the treasury for buybacks every hour.` }, firstBuy: '0' })
  expect(r.status).toBe(200)
  const { treasury } = JSON.parse(D.get<{ economy: string }>('SELECT economy FROM games WHERE id = ?', r.body.gameId)!.economy)
  expect(treasury).toMatchObject({ fees: { burn: 30, prizes: 70 }, shop: { burn: 30, prizes: 70 }, buybacks: [{ on: 'minutes', every: 60, share: 100 }] })
  // Money that the creator has divided stays as it is.
  const own = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, fees: { prizes: 100, events: 0, build: 0, burn: 0 } } }
  const two = await call(prepareRoute, 'prepare', { draft: { ...draft('Calm Mall'), prompt: `${asked.prompt}. Use 30% of the treasury for buybacks every hour.`, economy: own }, firstBuy: '0' })
  expect(two.status).toBe(200)
  expect(JSON.parse(D.get<{ economy: string }>('SELECT economy FROM games WHERE id = ?', two.body.gameId)!.economy).treasury).toMatchObject({ fees: own.treasury.fees })
})

describe('a launch whose signature the page never hears of', () => {
  test('trying again gives the same transaction, so that there is only ever one coin', async () => {
    const one = await prepare('Mall Watch')
    const two = await prepare('Mall Watch')
    expect([one.status, two.status]).toEqual([200, 200])
    expect(two.body).toEqual({ gameId: one.body.gameId, slug: one.body.slug, mint: one.body.mint, signable: one.body.signable })
    // Signing it twice gives one and the same signature.
    const signed = (b: string) => { const tx = VersionedTransaction.deserialize(Buffer.from(b, 'base64')); tx.sign([person]); return Buffer.from(tx.signatures[0]!).toString('hex') }
    expect(signed(two.body.signable.base64)).toBe(signed(one.body.signable.base64))
    // Another coin is another coin, and two tabs at once are one.
    expect((await prepare('Mall Watch Two')).body.mint).not.toBe(one.body.mint)
    const [a, b] = await Promise.all([prepare('Twins'), prepare('Twins')])
    expect(b.body.mint).toBe(a.body.mint)
  })

  test('one that did land is finished, and not launched again', async () => {
    const one = await prepare('Night Watch')
    lands(one.body.mint, 'Night Watch')
    expect((await prepare('Night Watch')).body).toMatchObject({ mint: one.body.mint, live: true })
    expect(coins('Night Watch')).toEqual([{ mint: one.body.mint, status: 'live' }])
    expect((await prepare('Night Watch')).body).toMatchObject({ mint: one.body.mint, live: true })
    expect((await confirm(one.body.gameId)).body).toMatchObject({ mint: one.body.mint })
  })

  test('only when it can never land any more there is a new one', async () => {
    const one = await prepare('Late Watch')
    Object.assign(height, { confirmed: 1001, finalized: 1001 })
    const two = await prepare('Late Watch')
    expect(two.status).toBe(200)
    expect(two.body.mint).not.toBe(one.body.mint)
    expect(coins('Late Watch')).toEqual([{ mint: two.body.mint, status: 'launching' }])
  })

  test('with the last seconds running out it waits until the network is sure', async () => {
    const one = await prepare('Edge Watch')
    Object.assign(height, { confirmed: 1001, finalized: 990 })
    setTimeout(() => { lands(one.body.mint, 'Edge Watch'); height.finalized = 1001 }, 500)
    expect((await prepare('Edge Watch')).body).toMatchObject({ mint: one.body.mint, live: true })
  })

  test('the page can ask without a signature: not yet, never, or here it is', async () => {
    const one = await prepare('Ask Watch')
    expect(await confirm(one.body.gameId)).toMatchObject({ status: 503, body: { code: 'pending' } })
    lands(one.body.mint, 'Ask Watch')
    expect(await confirm(one.body.gameId)).toMatchObject({ status: 200, body: { mint: one.body.mint } })
    const two = await prepare('Gone Watch')
    Object.assign(height, { confirmed: 1001, finalized: 1001 })
    expect(await confirm(two.body.gameId)).toMatchObject({ status: 404, body: { error: 'That launch never reached Solana. No coin was made and nothing was spent. You can launch again.' } })
    expect(coins('Gone Watch')).toEqual([])
  })
})

describe('the keeper wallet has too little SOL for a new curve', () => {
  const broke = () => fake.onSend((tx) => { if (tx.message.staticAccountKeys[0]!.equals(keeper.publicKey)) throw new Error('Transaction simulation failed: Error processing Instruction 2: custom program error: 0x1') })

  test('the creator hears that it is on our side, and the log names the wallet', async () => {
    broke()
    price(160)
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await prepare('Poor Watch')
    expect(r).toMatchObject({ status: 503, body: { error: expect.stringMatching(/^Launches are not possible for a moment, this is on our side\./) } })
    expect(quiet.mock.calls.flat().join(' ')).toContain(keeper.publicKey.toBase58())
    quiet.mockRestore()
  })

  test('the admin page shows what is in it and warns, and the curve is made before somebody needs it', async () => {
    await prepare('Any Watch')
    const made = vi.spyOn(await chain(), 'readyToLaunch').mockResolvedValue()
    await watchKeeper()
    expect(made).toHaveBeenCalledOnce()
    expect(keeperState()).toMatchObject({ address: keeper.publicKey.toBase58(), sol: 1 })
    expect(safetyView().alerts.map((a) => a.title).join()).not.toContain('keeper')
    fake.sol(keeper.publicKey, 20_000_000)
    // Nobody has launched for a day, so nothing is spent ahead of time.
    D.run('UPDATE games SET created_at = 1')
    await watchKeeper()
    expect(made).toHaveBeenCalledOnce()
    expect(safetyView()).toMatchObject({ keeper: { sol: 0.02 }, alerts: expect.arrayContaining([expect.objectContaining({ title: 'The keeper wallet has only 0.020 SOL left' })]) })
    made.mockRestore()
  })
})
