import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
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
const { saveImage } = await import('../src/lib/server/uploads')
const { treasuryAddress } = await import('../src/lib/server/chain/keys')
const { resetPriceCache } = await import('../src/lib/server/chain/price')
const { keeperState, watchKeeper } = await import('../src/lib/server/keeper')
const { safetyView } = await import('../src/app/admin/safety-server')
const { POST: prepareRoute } = await import('../src/app/api/launch/prepare/route')
const { POST: confirmRoute } = await import('../src/app/api/launch/confirm/route')

let logo = ''
const price = (usd: number) => { resetPriceCache(); D.kvSet('sol-usd', { usd, ts: Date.now() }) }
beforeAll(async () => {
  logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 })
})
afterAll(() => { rpc.closeAllConnections(); rpc.close(); fake.close(); D.db().close(); process.chdir(path.parse(root).root) })
beforeEach(() => {
  fake.onSend(undefined)
  Object.assign(height, { confirmed: 900, finalized: 900 })
  for (const t of ['kv', 'rate_limits']) D.run(`DELETE FROM ${t}`)
  fake.rules()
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
const lands = (mint: string, name: string) => fake.coin({ mint: new PublicKey(mint), creator: new PublicKey(treasuryAddress(mint)), wallet: person.publicKey, at: 1, name, symbol: 'MALL' })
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
    expect(two.body).toEqual(one.body)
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

describe('a launch asks nothing of our own wallet', () => {
  test('it works while the keeper is empty, and the admin page shows what is in it and warns', async () => {
    fake.sol(keeper.publicKey, 0)
    expect((await prepare('Poor Watch')).status).toBe(200)
    fake.sol(keeper.publicKey, 1_000_000_000)
    await watchKeeper()
    expect(keeperState()).toMatchObject({ address: keeper.publicKey.toBase58(), sol: 1 })
    expect(safetyView().alerts.map((a) => a.title).join()).not.toContain('keeper')
    fake.sol(keeper.publicKey, 20_000_000)
    await watchKeeper()
    expect(safetyView()).toMatchObject({ keeper: { sol: 0.02 }, alerts: expect.arrayContaining([expect.objectContaining({ title: 'The keeper wallet has only 0.020 SOL left' })]) })
    expect(fake.calls).not.toContain('sendTransaction')
  })
})
