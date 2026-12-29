import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { MintLayout, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { Keypair, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'
import { afterAll, beforeEach, expect, test } from 'vitest'
import { blankEconomy } from '../src/lib/rules'

// The history of a treasury as an RPC tells it: in pages, newest first, in two lists. The RPC here answers from a list
// that the test writes, on this computer only.

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-history-'))
const key = () => Keypair.generate().publicKey.toBase58()
const [keeper, ops, mint] = [Keypair.generate(), key(), key()]
const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'

interface Line { signature: string; slot: number; blockTime: number; err: unknown; memo: null; confirmationStatus: string }
const lists = new Map<string, Line[]>()
const details = new Map<string, unknown>()
const asked: string[] = []
/** The account of the coin itself. Coins of pump.fun belong to the newer token program. */
const coinAccount = Buffer.alloc(MintLayout.span)
MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 10n ** 15n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, coinAccount)
const rpc = createServer((req, res) => {
  let body = ''
  req.on('data', (d: Buffer) => { body += d })
  req.on('end', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const one = ({ id, method, params: p }: { id: string; method: string; params: any[] }) => {
      asked.push(method)
      let result: unknown = null
      if (method === 'getGenesisHash') result = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'
      if (method === 'getAccountInfo') result = { context: { slot: 1 }, value: { data: [coinAccount.toString('base64'), 'base64'], executable: false, lamports: 1, owner: TOKEN_2022_PROGRAM_ID.toBase58(), rentEpoch: 0 } }
      if (method === 'getTransaction') result = details.get(p[0]) ?? null
      if (method === 'getSignaturesForAddress') {
        let all = [...(lists.get(p[0]) ?? [])].reverse()
        if (p[1].before) all = all.slice(all.findIndex((l) => l.signature === p[1].before) + 1)
        const end = p[1].until ? all.findIndex((l) => l.signature === p[1].until) : -1
        result = (end < 0 ? all : all.slice(0, end)).slice(0, p[1].limit)
      }
      return { jsonrpc: '2.0', id, result }
    }
    const ask = JSON.parse(body) as Parameters<typeof one>[0] | Parameters<typeof one>[0][]
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(Array.isArray(ask) ? ask.map(one) : one(ask)))
  })
})
await new Promise<void>((ready) => rpc.listen(0, '127.0.0.1', ready))
const keeperFile = path.join(DATA, 'keeper.json')
writeFileSync(keeperFile, JSON.stringify([...keeper.secretKey]))
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'http://localhost:3108', RPC_URL: `http://127.0.0.1:${(rpc.address() as AddressInfo).port}`, OPS_WALLET: ops,
  KEEPER_KEYPAIR_PATH: keeperFile, TREASURY_SEED: 't'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'true',
})
const { all, db, holdBooks, run } = await import('../src/lib/server/db')
const { chain } = await import('../src/lib/server/chain')
const { offerMemo } = await import('../src/lib/server/chain/history')
const { treasuryAddress } = await import('../src/lib/server/chain/keys')
const { compareBooks, comparePass } = await import('../src/lib/server/reconcile')
const { post, treasury } = await import('../src/lib/server/ledger')

const wallet = treasuryAddress(mint)
const coins = getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(wallet), true, TOKEN_2022_PROGRAM_ID).toBase58()
const ref = { gameId: 'g', mint, pool: key(), ammPool: null, treasury: wallet, road: 'own' as const, origin: 'launched' as const }

afterAll(() => {
  rpc.close()
  db().close()
  rmSync(DATA, { recursive: true, force: true })
})

let slot = 0
/** A transaction that landed. in: the lists that show it. */
function landed(o: { in?: ('wallet' | 'coins')[]; memo?: string; signers: string[]; coin?: Record<string, bigint>; sol?: Record<string, number>; err?: unknown; status?: string; empty?: boolean }) {
  const signature = bs58.encode(Buffer.from(Keypair.generate().secretKey))
  const line = { signature, slot: ++slot, blockTime: 1_800_000_000 + slot, err: o.err ?? null, memo: null, confirmationStatus: o.status ?? 'finalized' }
  for (const l of o.in ?? ['wallet', 'coins']) { const a = l === 'wallet' ? wallet : coins; lists.set(a, [...(lists.get(a) ?? []), line]) }
  if (o.empty) return signature
  const keys = [...new Set([...o.signers, ...Object.keys(o.sol ?? {}), MEMO_PROGRAM])]
  const tokens = Object.entries(o.coin ?? {})
  const token = (amount: bigint, [owner]: [string, bigint], i: number) => ({ accountIndex: i, mint, owner, uiTokenAmount: { amount: String(amount), decimals: 6, uiAmount: null, uiAmountString: '0' } })
  details.set(signature, {
    slot: line.slot, blockTime: line.blockTime, version: 0,
    transaction: {
      signatures: [signature],
      message: {
        header: { numRequiredSignatures: o.signers.length, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 1 }, accountKeys: keys, recentBlockhash: key(), addressTableLookups: [],
        instructions: o.memo ? [{ programIdIndex: keys.indexOf(MEMO_PROGRAM), accounts: [], data: bs58.encode(Buffer.from(o.memo)) }] : [],
      },
    },
    meta: {
      err: o.err ?? null, fee: 5000, innerInstructions: [], logMessages: [], loadedAddresses: { writable: [], readonly: [] },
      preBalances: keys.map(() => 10_000_000_000), postBalances: keys.map((k) => 10_000_000_000 + (o.sol?.[k] ?? 0)),
      preTokenBalances: tokens.map((t, i) => token(10n ** 15n, t, i)), postTokenBalances: tokens.map((t, i) => token(10n ** 15n + t[1], t, i)),
    },
  })
  return signature
}

beforeEach(() => {
  lists.clear()
  asked.length = 0
  for (const t of ['pots', 'ledger', 'purchases', 'rewards', 'rounds', 'events', 'kv', 'games']) run(`DELETE FROM ${t}`)
  run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, target_usd, created_at, launched_at)
       VALUES('g','g','live','','racer','claude','G','G','','',?,'c',?,?,?,1,1,1)`, JSON.stringify(blankEconomy()), wallet, mint, ref.pool)
})

test('a long history comes in pages, oldest first, without what failed, and the coin account only when asked', async () => {
  const signatures = Array.from({ length: 2300 }, () => landed({ signers: [keeper.publicKey.toBase58(), wallet], empty: true }))
  landed({ signers: [wallet], err: { InstructionError: [0, 'Custom'] }, empty: true })
  const quiet = landed({ in: ['coins'], signers: [key()], empty: true })
  const last = landed({ in: ['wallet'], signers: [key()], status: 'confirmed', empty: true })
  const short = await chain().mentions(ref, { wallet: null, coins: null }, false)
  expect(short.map((m) => m.signature)).toEqual([...signatures, last])
  expect(short.at(-1)).toMatchObject({ final: false, in: ['wallet'] })
  const deep = await chain().mentions(ref, { wallet: null, coins: null }, true)
  expect(deep.map((m) => m.signature)).toEqual([...signatures, quiet, last])
  expect(deep[0]).toMatchObject({ final: true, in: ['wallet', 'coins'], at: expect.any(Number) })
  // The usual question before a payment is one call with a short answer.
  asked.length = 0
  expect((await chain().mentions(ref, { wallet: signatures[2298]!, coins: null }, false)).map((m) => m.signature)).toEqual([signatures[2299], last])
  expect(asked).toEqual(['getSignaturesForAddress'])
})

test('prizes, purchases, gifts and what the owner moved are told apart by who signed and what was written', async () => {
  const [ann, stranger] = [key(), key()]
  const k = keeper.publicKey.toBase58()
  const offer = { id: 'offer1', mint, wallet: ann, item: 'hat', coin: 5_000_000n }
  const bought = landed({ signers: [ann], memo: `ploot:${offerMemo(offer)}`, coin: { [ann]: -5_000_000n, [wallet]: 5_000_000n } })
  const gift = landed({ in: ['coins'], signers: [stranger], coin: { [stranger]: -90_000_000n, [wallet]: 90_000_000n } })
  const won = landed({ signers: [k, wallet], memo: 'ploot:reward:g-c-day-2027-01-13-2', coin: { [wallet]: -70_000_000n, [ann]: 70_000_000n } })
  // Whoever writes our words without the treasury's key gets nothing for it.
  landed({ signers: [stranger], memo: 'ploot:reward:g-c-day-2027-01-13-1', coin: { [stranger]: -1n, [wallet]: 1n } })
  const hand = landed({ signers: [wallet], sol: { [wallet]: -2_005_000 }, coin: { [wallet]: -4_000_000n, [stranger]: 4_000_000n } })
  post({ gameId: 'g', account: 'treasury', kind: 'treasury_fee', usd: 1, quote: 5_000_000n, ref: 'earlier', to: 'events' })

  expect((await chain().readTreasury(ref, [won]))[0]).toEqual({ signature: won, signed: true, memo: 'reward:g-c-day-2027-01-13-2', quote: 0n, collected: 0n, claim: null, coin: -70_000_000n, ops: 0n, others: [{ wallet: ann, coin: 70_000_000n }] })
  expect(await compareBooks('g', true)).toMatchObject({ purchases: 1, sentIn: 1, prizes: 1, byHand: 1, notes: [] })
  expect(all(`SELECT kind, quote, coin, note FROM ledger WHERE ref IN (?,?,?,?) ORDER BY id`, bought, gift, 'g-c-day-2027-01-13-2', hand)).toEqual([
    { kind: 'purchase', quote: '0', coin: '5000000', note: 'hat' }, { kind: 'sent_in', quote: '0', coin: '90000000', note: null },
    { kind: 'reward', quote: '0', coin: '-70000000', note: won }, { kind: 'by_hand', quote: '-2005000', coin: '-4000000', note: null },
  ])
  expect(treasury('g')).toMatchObject({ quote: 2_995_000n, coin: 21_000_000n })
  expect(all('SELECT id, wallet, rank, coin, status, signature FROM rewards')).toEqual([{ id: 'g-c-day-2027-01-13-2', wallet: ann, rank: 2, coin: '70000000', status: 'paid', signature: won }])
  expect(all('SELECT id, kind, contest_id, status, starts_at FROM rounds')).toEqual([{ id: 'g-c-day-2027-01-13', kind: 'contest', contest_id: 'day', status: 'done', starts_at: Date.UTC(2027, 0, 13) }])
  expect(await compareBooks('g', true)).toMatchObject({ purchases: 0, sentIn: 0, prizes: 0, byHand: 0 })
})

test('one that can still be undone is booked, and looked at again', async () => {
  const k = keeper.publicKey.toBase58()
  const first = landed({ signers: [k, wallet], memo: 'ploot:reward:g-r-2027-01-13-1', coin: { [wallet]: 0n, [key()]: 0n } })
  const young = landed({ signers: [k, wallet], memo: 'ploot:burn:burn.abc', coin: { [wallet]: -1_000_000n }, status: 'confirmed' })
  landed({ signers: [k, wallet], memo: 'ploot:burn:burn.def', coin: { [wallet]: -1_000_000n } })
  await compareBooks('g', true)
  expect(JSON.parse(all<{ value: string }>(`SELECT value FROM kv WHERE key = ?`, `chain.seen:${wallet}`)[0]!.value)).toMatchObject({ wallet: first, coins: first })
  lists.get(wallet)!.find((l) => l.signature === young)!.confirmationStatus = 'finalized'
  lists.get(coins)!.find((l) => l.signature === young)!.confirmationStatus = 'finalized'
  asked.length = 0
  await compareBooks('g', true)
  expect(asked).not.toContain('getTransaction')
})

test('after a restore the last transactions of the old server get three minutes to arrive', async () => {
  holdBooks({ why: 'restored', madeAt: 1 })
  expect(await comparePass()).toBeNull()
  expect(asked).toEqual([])
  run(`UPDATE kv SET value = json_set(value, '$.foundAt', ?) WHERE key = 'books.held'`, Date.now() - 181_000)
  expect(await comparePass()).toMatch(/^compared 1 games.*Payouts go on\.$/)
})
