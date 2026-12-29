import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Keypair, PublicKey } from '@solana/web3.js'
import { afterAll, expect, test, vi } from 'vitest'
import { COIN_PROGRAM, curveOf, poolOf, sharingOf } from '../src/lib/server/chain/pump-ix'
import { fakeChain } from './fake-chain'

// The same search as in recover.test.ts, with the code that reads the real programs.

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-recover-real-'))
const fake = await fakeChain()
const keeper = Keypair.generate(), me = keeper.publicKey
const keeperFile = path.join(DATA, 'keeper.json')
writeFileSync(keeperFile, JSON.stringify([...keeper.secretKey]))
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'https://ploot.example', RPC_URL: fake.url, OPS_WALLET: Keypair.generate().publicKey.toBase58(),
  KEEPER_KEYPAIR_PATH: keeperFile, TREASURY_SEED: 'n'.repeat(32), TREASURY_SEED_OLD: 'o'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'false',
})
const { db, get } = await import('../src/lib/server/db')
const keys = await import('../src/lib/server/chain/keys')
const { finder } = await import('../src/lib/server/chain/find')
const { lookOnChain, putBack } = await import('../src/lib/server/recover')
afterAll(() => { vi.unstubAllGlobals(); fake.close(); db().close(); rmSync(DATA, { recursive: true, force: true }) })

const key = () => Keypair.generate().publicKey
const [mine, stranger, moved, quiet] = [key(), key(), key(), key()]
const [ann, bob] = [key(), key()]
const of = (mint: PublicKey) => keys.treasuryAddresses(mint.toBase58()).map((a) => new PublicKey(a)) as [PublicKey, PublicKey]
const [now, before] = of(moved), home = of(mine)[0]

const first = fake.coin({ mint: mine, creator: home, fees: 7_000, wallet: ann, at: 1_800_000_000, name: 'Neon Arena', symbol: 'NEON', uri: 'https://ploot.example/m/x' })
// This one trades on PumpSwap, and the right to its fees has already moved to the wallet of the new seed.
fake.coin({ mint: moved, creator: sharingOf(moved), wallet: bob, at: 1_800_000_100, name: 'Rain Line', symbol: 'RAIN', moved: true })
fake.share(moved, before, now, true)
// Somebody else's coin, for which our keeper once paid a claim. And one of ours that never had a claim.
fake.coin({ mint: stranger, creator: key(), fees: 9, wallet: bob, at: 1_800_000_050 })
fake.coin({ mint: quiet, creator: of(quiet)[0], wallet: bob, at: 1_800_000_200, name: 'Quiet', symbol: 'Q' })
fake.claimed(me, mine, home, 1_800_000_500)
fake.claimed(me, mine, home, 1_800_000_600)
fake.claimed(me, moved, before, 1_800_000_700)
fake.claimed(me, stranger, key(), 1_800_000_800)
// Our words, written by somebody who is not our keeper.
const trap = key()
fake.coin({ mint: trap, creator: of(trap)[0], wallet: bob, at: 1 })
fake.wrote({ signers: [bob], in: [me], at: 1_800_000_900, memo: 'ploot:claim:x:b' })
fake.sol(home, 2_000_000)
fake.token(home, mine, 4_000_000n)
fake.token(home, mine, 1_000_000n, COIN_PROGRAM, key())
fake.token(home, key(), 99n)

test('the claims of the keeper lead to our coins, and strangers are left out', async () => {
  const f = await finder()
  const { ours, strangers } = await lookOnChain(f)
  expect(strangers).toBe(1)
  expect(new Set(ours.map((g) => g.coin.mint))).toEqual(new Set([mine.toBase58(), moved.toBase58()]))
  const [a, b] = [mine, moved].map((m) => ours.find((g) => g.coin.mint === m.toBase58())!)
  expect(a!.coin).toEqual({ mint: mine.toBase58(), name: 'Neon Arena', symbol: 'NEON', uri: 'https://ploot.example/m/x', pool: curveOf(mine).toBase58(), ammPool: null, creator: home.toBase58(), road: 'own' })
  expect(a!.treasury).toMatchObject({ address: home.toBase58(), quote: 2_000_000n, coin: 5_000_000n, unclaimed: 7_000n })
  expect(b!.coin).toMatchObject({ ammPool: poolOf(moved).toBase58(), road: 'shared' })
  expect(b!.treasury.address).toBe(now.toBase58())
  expect(await f.birth(mine.toBase58())).toEqual({ wallet: ann.toBase58(), signature: first.signature, at: 1_800_000_000_000 })
  expect(await f.coin(key().toBase58())).toBeNull()
})

test('a coin without a claim is found by its address, and that is also enough without the keeper file', async () => {
  const f = await finder({ coins: [quiet.toBase58()] })
  expect((await lookOnChain(f)).ours.map((g) => g.coin.mint)).toContain(quiet.toBase58())
  rmSync(keeperFile)
  await expect(finder()).rejects.toThrow(/--keeper/)
  expect((await lookOnChain(await finder({ keeper: me.toBase58() }))).ours).toHaveLength(2)
  expect((await lookOnChain(await finder({ coins: [mine.toBase58()] }))).ours.map((g) => g.coin.mint)).toEqual([mine.toBase58()])
  await expect(lookOnChain(await finder({ coins: [key().toBase58()] }))).rejects.toThrow(/no coin/)
})

test('when prizes began is on the chain too, and only our own signature counts for it', async () => {
  const f = await finder({ keeper: me.toBase58() }), c = (await f.coin(mine.toBase58()))!
  fake.claimed(me, mine, home, 1_800_000_950, 's', [bob])
  expect(await f.opened(c, home.toBase58())).toBeNull()
  fake.claimed(me, mine, home, 1_800_001_000, 's')
  fake.claimed(me, mine, home, 1_800_002_000, 's')
  expect(await f.opened(c, home.toBase58())).toBe(1_800_001_000_000)
})

test('the games come back into a new database, and nothing is ever sent', async () => {
  const f = await finder({ keeper: me.toBase58() })
  const done = await putBack((await lookOnChain(f)).ours, f, async () => null)
  expect(done.map((g) => g.slug)).toEqual(['neon-arena', 'rain-line'])
  expect(get('SELECT creator, treasury, damm_pool, fee_road, prizes_at, origin FROM games WHERE mint = ?', moved.toBase58())).toEqual({ creator: bob.toBase58(), treasury: now.toBase58(), damm_pool: poolOf(moved).toBase58(), fee_road: 'shared', prizes_at: null, origin: 'launched' })
  expect(get('SELECT prizes_at FROM games WHERE mint = ?', mine.toBase58())).toEqual({ prizes_at: 1_800_001_000_000 })
  expect(fake.calls).not.toContain('sendTransaction')
})
