import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Keypair } from '@solana/web3.js'
import { afterAll, expect, test, vi } from 'vitest'
import { fakeChain } from './fake-chain'

// The guards that stand between a wrong setting and real money. The full flow against the programs of pump.fun is in
// scripts/chain-check.ts, and scripts/chain-prove.ts rehearses every transaction on mainnet.

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-chain-real-'))
const fake = await fakeChain('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d')
const ops = Keypair.generate().publicKey.toBase58(), mint = Keypair.generate().publicKey
const keeperFile = path.join(DATA, 'keeper.json')
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'http://localhost:3103', RPC_URL: fake.url, OPS_WALLET: ops,
  KEEPER_KEYPAIR_PATH: keeperFile, TREASURY_SEED: 't'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'false',
})
const { all, db, run } = await import('../src/lib/server/db')
const { chain, ChainError } = await import('../src/lib/server/chain')
const { treasuryAddress } = await import('../src/lib/server/chain/keys')
const { solUsd } = await import('../src/lib/server/chain/price')

afterAll(() => {
  vi.unstubAllGlobals()
  fake.close()
  db().close()
  rmSync(DATA, { recursive: true, force: true })
})

const ref = { gameId: 'g', mint: mint.toBase58(), pool: ops, ammPool: null, treasury: treasuryAddress(mint.toBase58()), road: 'own' as const, origin: 'launched' as const }

test('without a keeper key the error says what to run, and it works once the key exists', async () => {
  await expect(chain().pool(ref)).rejects.toThrow(/npm run chain:setup/)
  writeFileSync(keeperFile, JSON.stringify([...Keypair.generate().secretKey]))
  await expect(chain().buyback(ref, 1n, 'b')).rejects.toMatchObject({ code: 'payouts_off' })
  await expect(chain().burn(ref, 1n, 'x')).rejects.toMatchObject({ code: 'payouts_off' })
  await expect(chain().fundBuild(ref, 1n, 'f')).rejects.toMatchObject({ code: 'payouts_off' })
  await expect(chain().payReward(ref, ops, 1n, 'r')).rejects.toMatchObject({ code: 'payouts_off' })
})

test('a mainnet RPC in devnet mode never sees a transaction', async () => {
  const wrong = /points at mainnet, but CHAIN_MODE is devnet/, person = Keypair.generate().publicKey
  fake.sol(person, 5_000_000_000)
  await expect(chain().prepareLaunch({ gameId: 'g', creator: person.toBase58(), name: 'A', symbol: 'A', metadataUri: 'https://ploot.example/m/', firstBuy: 0n })).rejects.toThrow(wrong)
  await expect(chain().claimFees(ref, { side: () => 'build', unsorted: () => 0n })).rejects.toThrow(wrong)
  expect(fake.calls).not.toContain('sendTransaction')
  expect(all(`SELECT key FROM kv WHERE key LIKE 'claim%'`)).toEqual([])
})

test('with real money at stake, a missing or disputed SOL price is an error', async () => {
  vi.stubGlobal('fetch', async () => { throw new Error('offline') })
  await expect(solUsd()).rejects.toBeInstanceOf(ChainError)
  await expect(solUsd()).rejects.toMatchObject({ code: 'no_price', message: expect.stringContaining('unavailable') })
  run(`INSERT INTO kv(key, value, updated_at) VALUES('sol-usd', ?, 1)`, JSON.stringify({ usd: 100, ts: Date.now() - 6 * 60_000 }))
  await expect(solUsd()).rejects.toThrow(/unavailable/)
  vi.stubGlobal('fetch', async (url: string) => Response.json(url.includes('coinbase') ? { data: { amount: '100' } } : url.includes('binance') ? { price: '150' } : {}))
  await expect(solUsd()).rejects.toThrow(/disagree/)
})
