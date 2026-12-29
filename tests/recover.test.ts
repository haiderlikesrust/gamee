import { rmSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import sharp from 'sharp'
import { describe, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { Draft } from '../src/lib/types'
import { fees, kit, plan, SOL, wallet } from './kit'

// The database is gone and there is no copy. The seed and the chain have to be enough.

const k = await kit('recover')
const { saveImage } = await import('../src/lib/server/uploads')
const { finder } = await import('../src/lib/server/chain/find')
const R = await import('../src/lib/server/recover')
const keys = await import('../src/lib/server/chain/keys')
const { payoutsHeld } = await import('../src/lib/server/stops')
const { openPrizes } = await import('../src/lib/server/prizes-open')
const { booksHeld, holdBooks, releaseBooks } = await import('../src/lib/server/db')

const logo = await saveImage(await sharp({ create: { width: 512, height: 512, channels: 3, background: '#ff3864' } }).png().toBuffer(), { width: 512, height: 512 })
const draft = (name: string, symbol: string, prompt: string): Draft => ({
  name, symbol, logo, description: `${name} is a game.`, links: {}, prompt, builder: 'claude', higgsfield: false, plugins: {},
  settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' },
  economy: { ...blankEconomy(), treasury: plan({ fees: fees({ prizes: 100 }) }) },
})

async function launched(d: Draft, creator: string) {
  const p = await k.launch.prepareLaunch(d, creator, 0n)
  await k.launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, creator)
  return k.row(p.gameId)
}

/** The demo chain is part of the database, so it is carried over by hand. A real one would still be there. */
function loseTheDatabase() {
  const pools = k.all<{ mint: string; state: string }>('SELECT * FROM demo_pools')
  const balances = k.all<{ owner: string; mint: string; amount: string }>('SELECT * FROM demo_balances')
  k.db().close()
  delete (globalThis as { __plootDb?: DatabaseSync }).__plootDb
  for (const f of ['', '-wal', '-shm']) rmSync(path.join(k.DATA, `ploot.db${f}`), { force: true })
  for (const p of pools) k.run('INSERT INTO demo_pools(mint, state) VALUES(?,?)', p.mint, p.state)
  for (const b of balances) k.run('INSERT INTO demo_balances(owner, mint, amount) VALUES(?,?,?)', b.owner, b.mint, b.amount)
}

const [ann, bob] = [wallet(), wallet()]
const details = async (uri: string) => ({ description: `Found at ${uri.split('/').at(-1)!.slice(0, 4)}`, image: `http://localhost:3101${logo}`, extensions: { website: 'http://localhost:3101/g/neon', twitter: 'https://x.com/neon' } })

describe('with nothing but the seed and the chain', () => {
  test('every coin is found, the games come back, and no treasury pays until the books were compared', async () => {
    const first = await launched(draft('Neon Arena', 'NEON', 'A neon arena shooter with waves of robots'), ann)
    k.pass(60_000)
    const second = await launched(draft('Neon Arena', 'NEON', 'Drift racing in the rain'), bob)
    await k.trade(first.id, ann, 'buy', 5n * SOL)
    // Its first version is out, so half of the claim stays in the treasury.
    openPrizes(first.id, Date.now())
    await k.claimGameFees(first.id, { force: true })
    await k.trade(first.id, bob, 'buy', 2n * SOL)
    // Somebody else launches on the same curve. The wallet it names is not one of ours.
    const theirs = JSON.parse(k.get<{ state: string }>('SELECT state FROM demo_pools WHERE mint = ?', first.mint!)!.state)
    k.run('INSERT INTO demo_pools(mint, state) VALUES(?,?)', wallet(), JSON.stringify({ ...theirs, launch: { ...theirs.launch, treasury: wallet() } }))

    const has = await k.chain().quoteBalance(first.treasury)
    expect(has > 0n).toBe(true)
    loseTheDatabase()
    // The files of the second game went down with the disk, those of the first are still there.
    rmSync(path.join(k.DATA, 'games', second.id), { recursive: true })

    const chain = await finder()
    const seen = await R.lookOnChain(chain)
    expect(seen.strangers).toBe(1)
    expect(seen.ours.map((g) => [g.coin.mint, g.treasury.address, g.id])).toEqual([[first.mint, first.treasury, first.id], [second.mint, second.treasury, second.id]])
    expect(seen.ours[0]!.treasury).toMatchObject({ quote: has, coin: 0n, weight: 1n })
    expect(seen.ours[0]!.treasury.unclaimed > 0n).toBe(true)
    expect(payoutsHeld()).toBeNull()

    const done = await R.putBack(seen.ours, chain, details)
    expect(done.map((g) => [g.id, g.slug, g.version, g.creator])).toEqual([[first.id, 'neon-arena', true, true], [second.id, 'neon-arena-2', false, true]])
    expect(k.row(first.id)).toMatchObject({
      status: 'live', name: 'Neon Arena', symbol: 'NEON', creator: ann, mint: first.mint, pool: first.pool, treasury: first.treasury,
      template: first.template, version_n: 1, logo, launched_at: first.launched_at, launch_signature: first.launch_signature, links: JSON.stringify({ x: 'https://x.com/neon' }),
    })
    expect(k.row(second.id)).toMatchObject({ creator: bob, version_n: null })
    expect(k.get(`SELECT 1 FROM events WHERE game_id = ? AND type = 'recovered'`, first.id)).toBeDefined()
    // It did not touch a coin.
    expect(await k.chain().quoteBalance(first.treasury)).toBe(has)

    expect(payoutsHeld()).toMatch(/compared with the chain/)
    await expect(k.chain().fundBuild(k.games.gameRef(k.row(first.id)), 1000n, 'x')).rejects.toMatchObject({ code: 'payouts_stopped' })
    // The fees wait at pump.fun until the books know whether prizes are open. Then they come in, and the key still fits.
    expect(await k.claimGameFees(first.id, { force: true })).toBe(false)
    const held = booksHeld()!
    releaseBooks()
    expect(await k.claimGameFees(first.id, { force: true })).toBe(true)
    holdBooks(held)
    expect(await R.putBack((await R.lookOnChain(chain)).ours, chain, details)).toEqual([])
  })

  test('the page of a game that came back works, and the worker gives one without files a new start', async () => {
    const [first, second] = k.all<{ id: string; slug: string }>('SELECT id, slug FROM games ORDER BY launched_at')
    for (const g of [first!, second!]) expect(k.games.gameDetail(k.row(g.id))).toMatchObject({ slug: g.slug })
    await k.launch.sweepLaunches()
    await k.launch.sweepLaunches()
    expect(k.row(second!.id).version_n).toBe(1)
    await k.syncGame(first!.id)
    expect(k.row(first!.id).market_cap_usd).toBeGreaterThan(0)
  })

  test('a coin with nothing but an address still comes back, and another seed finds nothing', async () => {
    releaseBooks()
    const chain = await finder()
    const coin = (await chain.coins())[0]!
    const found = { coin: { ...coin, mint: keys.newCoin().mint, name: null, symbol: null, uri: null }, id: '', treasury: { address: coin.creator, quote: 0n, coin: 0n, unclaimed: 0n, weight: 1n } }
    found.id = keys.gameIdOf(found.coin.mint)
    const [g] = await R.putBack([found], { ...chain, birth: async () => null }, details)
    expect(k.row(g!.id)).toMatchObject({ symbol: 'COIN', name: found.coin.mint.slice(0, 6), logo: '/brand/empty.png' })
    expect(k.games.gameDetail(k.row(g!.id)).slug).toBe(g!.slug)

    const { env } = await import('../src/lib/server/env')
    env().TREASURY_SEED = 'another seed, another set of wallets'
    expect((await R.lookOnChain(chain)).ours).toEqual([])
    env().TREASURY_SEED = undefined
  })
})

test('details from outside are read with care', async () => {
  const answer = (body: string, status = 200) => vi.stubGlobal('fetch', async () => new Response(body, { status }))
  answer('{"description":"hi"}')
  expect(await R.readDetails('https://x.test/1')).toEqual({ description: 'hi' })
  for (const bad of ['not json', '"text"', `{"description":"${'x'.repeat(60_000)}"}`]) { answer(bad); expect(await R.readDetails('https://x.test/1')).toBeNull() }
  answer('{}', 404)
  expect(await R.readDetails('https://x.test/1')).toBeNull()
  expect(await R.readDetails('file:///etc/passwd')).toBeNull()
})
