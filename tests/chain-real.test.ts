import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Keypair } from '@solana/web3.js'
import { afterAll, expect, test, vi } from 'vitest'

// The guards that stand between a wrong setting and real money. The full flow
// against the real programs is in scripts/chain-check.ts.

const DATA = mkdtempSync(path.join(tmpdir(), 'coinop-chain-real-'))
const methods: string[] = []
const rpc = createServer((req, res) => {
  let body = ''
  req.on('data', (d: Buffer) => { body += d })
  req.on('end', () => {
    const { id, method } = JSON.parse(body) as { id: string; method: string }
    methods.push(method)
    const results: Record<string, unknown> = {
      getGenesisHash: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
      getLatestBlockhash: { context: { slot: 1 }, value: { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 100 } },
    }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result: results[method] ?? null }))
  })
})
await new Promise<void>((ready) => rpc.listen(0, '127.0.0.1', ready))

const ops = Keypair.generate().publicKey.toBase58()
const keeperFile = path.join(DATA, 'keeper.json')
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'http://localhost:3103', RPC_URL: `http://127.0.0.1:${(rpc.address() as AddressInfo).port}`, OPS_WALLET: ops,
  KEEPER_KEYPAIR_PATH: keeperFile, TREASURY_SEED: 't'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'false',
})
const { db, kvGet, run } = await import('../src/lib/server/db')
const { chain, ChainError } = await import('../src/lib/server/chain')
const { meteoraAdapter } = await import('../src/lib/server/chain/meteora')
const { solUsd } = await import('../src/lib/server/chain/price')

afterAll(() => {
  vi.unstubAllGlobals()
  rpc.close()
  db().close()
  rmSync(DATA, { recursive: true, force: true })
})

const ref = { gameId: 'g', mint: ops, pool: ops, config: ops, dammPool: null, treasury: ops }

test('without a keeper key the error says what to run, and it works once the key exists', async () => {
  await expect(chain().pool(ref)).rejects.toThrow(/npm run chain:setup/)
  writeFileSync(keeperFile, JSON.stringify([...Keypair.generate().secretKey]))
  await expect(chain().buyback(ref, 1n, 'b')).rejects.toMatchObject({ code: 'payouts_off' })
  await expect(chain().burn(ref, 1n, 'x')).rejects.toMatchObject({ code: 'payouts_off' })
  await expect(chain().fundBuild(ref, 1n, 'f')).rejects.toMatchObject({ code: 'payouts_off' })
  await expect(chain().payReward(ref, ops, 1n, 'r')).rejects.toMatchObject({ code: 'payouts_off' })
})

test('a mainnet RPC in devnet mode never sees a transaction', async () => {
  await expect(meteoraAdapter().ensureConfig(100)).rejects.toThrow(/points at mainnet, but CHAIN_MODE is devnet/)
  expect(methods).not.toContain('sendTransaction')
  expect(kvGet('config-tx')).toBeUndefined()
  expect(kvGet('lock:config')).toBeUndefined()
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
