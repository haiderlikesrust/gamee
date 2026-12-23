import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Keypair, PublicKey } from '@solana/web3.js'
import { afterAll, expect, test, vi } from 'vitest'
import { fakeChain } from './fake-chain'

// The same search as in recover.test.ts, with the code that reads the real programs.

const DATA = mkdtempSync(path.join(tmpdir(), 'coinop-recover-real-'))
const fake = await fakeChain()
const keeper = Keypair.generate()
const keeperFile = path.join(DATA, 'keeper.json')
writeFileSync(keeperFile, JSON.stringify([...keeper.secretKey]))
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'https://coinop.example', RPC_URL: fake.url, OPS_WALLET: Keypair.generate().publicKey.toBase58(),
  KEEPER_KEYPAIR_PATH: keeperFile, TREASURY_SEED: 'n'.repeat(32), TREASURY_SEED_OLD: 'o'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'false',
})
const { db, get } = await import('../src/lib/server/db')
const keys = await import('../src/lib/server/chain/keys')
const { finder } = await import('../src/lib/server/chain/find')
const { lookOnChain, putBack } = await import('../src/lib/server/recover')
afterAll(() => { vi.unstubAllGlobals(); fake.close(); db().close(); rmSync(DATA, { recursive: true, force: true }) })

const key = () => Keypair.generate().publicKey
const [mine, stranger, bonded] = [key(), key(), key()]
const [ann, bob] = [key(), key()]
const of = (mint: PublicKey) => keys.treasuryAddresses(mint.toBase58()).map((a) => new PublicKey(a)) as [PublicKey, PublicKey]
const [now, before] = of(bonded)

const [curveA, curveB, other] = [fake.curve(keeper.publicKey), fake.curve(keeper.publicKey), fake.curve(key())]
const first = fake.coin({ mint: mine, config: curveA, creator: of(mine)[0], fees: 7_000, wallet: ann, at: 1_800_000_000, name: 'Neon Arena', symbol: 'NEON', uri: 'https://coinop.example/api/metadata/x' })
fake.coin({ mint: stranger, config: curveA, creator: key(), fees: 9, wallet: bob, at: 1_800_000_050 })
// This one bonded, and its position already moved to the wallet of the new seed. The curve still names the old wallet.
fake.coin({ mint: bonded, config: curveB, creator: before, fees: 0, wallet: bob, at: 1_800_000_100, name: 'Rain Line', symbol: 'RAIN', bonded: true })
const damm = fake.damm(bonded, 3)
fake.position(damm, now, 1_000_000n)
fake.position(damm, before, 5n)
fake.coin({ mint: key(), config: other, creator: key(), fees: 0, wallet: bob, at: 1 })
fake.sol(of(mine)[0], 2_000_000)
fake.token(of(mine)[0], mine, 4_000_000n)
fake.token(of(mine)[0], mine, 1_000_000n)
fake.token(of(mine)[0], key(), 99n)

test('finds the coins on every curve of the keeper, says who launched them, and leaves out strangers', async () => {
  const f = await finder()
  const { ours, strangers } = await lookOnChain(f)
  expect(strangers).toBe(1)
  expect(new Set(ours.map((g) => g.coin.mint))).toEqual(new Set([mine.toBase58(), bonded.toBase58()]))
  const [a, b] = [mine, bonded].map((m) => ours.find((g) => g.coin.mint === m.toBase58())!)
  expect(a!.coin).toMatchObject({ name: 'Neon Arena', symbol: 'NEON', uri: 'https://coinop.example/api/metadata/x', pool: first.pool.toBase58(), config: curveA.toBase58(), dammPool: null })
  expect(a!.treasury).toMatchObject({ address: of(mine)[0].toBase58(), quote: 2_000_000n, coin: 5_000_000n, unclaimed: 7_000n })
  expect(b!.coin.dammPool).toBe(damm.toBase58())
  // Who holds the bigger locked position earns, whatever the curve says.
  expect(b!.treasury.address).toBe(now.toBase58())
  expect(b!.treasury.weight).toBe(1_000_000n)
  expect(await f.birth(mine.toBase58())).toEqual({ wallet: ann.toBase58(), signature: first.signature, at: 1_800_000_000_000 })
  expect(await f.coin(key().toBase58())).toBeNull()
})

test('without the keeper file, its address or any coin of ours is enough', async () => {
  rmSync(keeperFile)
  await expect(finder()).rejects.toThrow(/--keeper/)
  for (const where of [{ keeper: keeper.publicKey.toBase58() }, { coin: mine.toBase58() }]) expect((await lookOnChain(await finder(where))).ours).toHaveLength(2)
  await expect(lookOnChain(await finder({ coin: key().toBase58() }))).rejects.toThrow(/no coin/)
})

test('the games come back into a new database, and nothing is ever sent', async () => {
  const f = await finder({ coin: mine.toBase58() })
  const done = await putBack((await lookOnChain(f)).ours, f, async () => null)
  expect(done.map((g) => g.slug)).toEqual(['neon-arena', 'rain-line'])
  expect(get('SELECT creator, treasury, damm_pool FROM games WHERE mint = ?', bonded.toBase58())).toEqual({ creator: bob.toBase58(), treasury: now.toBase58(), damm_pool: damm.toBase58() })
  expect(fake.calls).not.toContain('sendTransaction')
})
