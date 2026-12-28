import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Keypair } from '@solana/web3.js'
import { afterAll, expect, test, vi } from 'vitest'
import { fakeChain } from './fake-chain'

// A database from before pump.fun, as the last version for Meteora left it: one coin on its curve and one that had moved, with
// trades, claims, rounds, a prize that is still owed and a purchase that was cut off. It was made with the code of that version
// on the demo chain. Now it is opened with real money. Nothing may break, and nothing may leave those old treasuries.

vi.setConfig({ testTimeout: 60_000 })
const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-before-')), fake = await fakeChain(), keeper = Keypair.generate(), ops = Keypair.generate().publicKey
writeFileSync(path.join(DATA, 'keeper.json'), JSON.stringify([...keeper.secretKey]))
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'https://ploot-games-test.com', RPC_URL: fake.url, OPS_WALLET: ops.toBase58(),
  KEEPER_KEYPAIR_PATH: path.join(DATA, 'keeper.json'), TREASURY_SEED: 'n'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'true',
})
{
  const old = new DatabaseSync(path.join(DATA, 'ploot.db'))
  old.exec('PRAGMA foreign_keys = OFF')
  old.exec(readFileSync(new URL('./fixtures/before-pump.sql', import.meta.url), 'utf8'))
  old.close()
}
for (const id of ['old1', 'old2']) {
  const dir = path.join(DATA, 'games', id, 'v1'), c = '#112233'
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'main.js'), '')
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ engine: 1, template: 'racer', title: 'T', tagline: '', controls: [], scoring: { label: 'Points', maxPerSecond: 1000, maxPerRun: 1_000_000 }, theme: { primary: c, secondary: c, accent: c, sky: c, ground: c, fog: c, time: 'day', weather: 'clear' }, params: {} }))
}
const D = await import('../src/lib/server/db')
const games = await import('../src/lib/server/games')
const row = (id: string) => games.gameById(id)!
const books = () => ['ledger', 'pots', 'moves', 'rewards'].map((t) => D.all(`SELECT * FROM ${t}`))
const IDS = ['old1', 'old2'], OLDER = 'This coin is from an older test. It cannot be traded here any more.'
afterAll(() => { fake.close(); D.db().close(); rmSync(DATA, { recursive: true, force: true }) })

test('it opens, and everything in it is still there', () => {
  expect(D.all('SELECT id, config IS NOT NULL old, origin, fee_road, fee_bps, prizes_at IS NOT NULL prizes FROM games ORDER BY id')).toEqual(IDS.map((id, i) => ({ id, old: 1, origin: 'launched', fee_road: 'own', fee_bps: 0, prizes: i })))
  for (const [table, n] of [['ledger', 76], ['pots', 98], ['moves', 2], ['rounds', 6], ['runs', 8], ['rewards', 4], ['candles', 28]] as const) expect([table, D.get(`SELECT COUNT(*) n FROM ${table}`)]).toEqual([table, { n }])
  // Opened a second time nothing is left to do.
  expect(D.get('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' })
  expect(D.all('PRAGMA foreign_key_check')).toEqual([])
})

test('a round of the whole worker goes past the old coins and touches nothing of theirs', async () => {
  const { claimGameFees, startAllLate, syncGame } = await import('../src/lib/server/chain/sync'), { dueGames, finishRounds, openRounds } = await import('../src/lib/server/rounds')
  const { payPending, workPots } = await import('../src/lib/server/treasury'), { comparePass } = await import('../src/lib/server/reconcile'), { scheduleBuilds, testRoomsNext } = await import('../src/lib/server/ai/scheduler')
  const { growNext } = await import('../src/lib/server/ai/grow'), { sweepLaunches } = await import('../src/lib/server/launch'), { orderMissing } = await import('../src/lib/server/ai/cover-orders'), { prepareStats } = await import('../src/lib/server/stats')
  const { autofixSweep, rollbackCheck } = await import('../src/lib/server/ai/scheduler'), { watchMatches } = await import('../src/lib/server/matches'), { noticePacks, noticePurchases } = await import('../src/lib/server/rulebook'), { endDoubts } = await import('../src/lib/server/fair/doubts'), { watchHolders } = await import('../src/lib/server/fair/hold')
  const { rehearseNext } = await import('../src/lib/server/pump-watch'), { watchKeeper } = await import('../src/lib/server/keeper')
  const before = books(), jobs = D.get('SELECT COUNT(*) n FROM jobs')
  // The worker takes only coins of today into its rounds. Whatever still names an old one gets a sentence, or does nothing.
  for (const id of IDS) {
    openRounds(id)
    await finishRounds(id)
    for (const no of [syncGame, claimGameFees]) await expect(no(id)).rejects.toMatchObject({ message: OLDER })
    await workPots(id).catch((e: Error) => expect(e.message).toBe(OLDER))
  }
  expect(dueGames()).toEqual([])
  startAllLate(); scheduleBuilds(); orderMissing(); sweepLaunches()
  await testRoomsNext(); await growNext(); await comparePass(); await payPending(); await prepareStats(); await watchKeeper(); await rehearseNext()
  await autofixSweep(); await rollbackCheck(); await watchMatches(); await noticePurchases(); await noticePacks(); await watchHolders(); endDoubts()
  expect(fake.sent).toHaveLength(0)
  expect(books()).toEqual(before)
  expect(D.get('SELECT COUNT(*) n FROM jobs')).toEqual(jobs)
})

test('every page can show them, and says no prize', async () => {
  const { candlesOf, needsLook } = await import('../src/lib/server/candles'), { findGames, liveCards } = await import('../src/lib/server/explore'), { siteStats, SPANS } = await import('../src/lib/server/stats')
  const { lately, featured, justLaunched } = await import('../src/lib/server/activity'), { platformState } = await import('../src/lib/server/platform'), { tradeFees } = await import('../src/lib/server/fees'), { earnedBy } = await import('../src/lib/server/earn')
  for (const id of IDS) {
    const g = row(id), d = games.gameDetail(g)
    expect(d.slug).toBe(g.slug)
    expect(games.gameCard(g).name).toBe(g.name)
    expect(candlesOf(g, '1m').candles.length).toBeGreaterThan(0)
    expect(needsLook(id)).toBe(false)
    expect((await games.playerState(g, null)).wallet).toBeNull()
    expect((await games.playerState(g, g.creator)).wallet).toBe(g.creator)
    expect(games.prizesOpen(g)).toBe(false)
    earnedBy(g.creator)
  }
  const { safetyView } = await import('../src/app/admin/safety-server')
  expect(safetyView().real).toBe(true)
  expect(games.adminGames().map((g) => g.id).sort()).toEqual(IDS)
  expect(findGames({}).games.length + liveCards().length).toBeGreaterThanOrEqual(0)
  for (const span of SPANS) await siteStats(span)
  await lately(); featured(); justLaunched([]); platformState(); await tradeFees()
})

test('trading one of them says a sentence and never reaches the wallet', () => {
  for (const id of IDS) expect(() => games.gameRef(row(id))).toThrow(OLDER)
})
