import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { CpAmm } from '@meteora-ag/cp-amm-sdk'
import { DynamicBondingCurveClient } from '@meteora-ag/dynamic-bonding-curve-sdk'
import { Connection, Keypair, PublicKey } from '@solana/web3.js'
import BN from 'bn.js'
import bs58 from 'bs58'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import type { Candle } from '../src/lib/candles'
import { blankEconomy } from '../src/lib/rules'

// Candles from a real chain, as an RPC on this computer tells it. Its swap events are written with the layouts of Meteora's
// own programs, so what reads the chain runs here unchanged. The test decides what happened, and what the RPC hides.

const DATA = mkdtempSync(path.join(tmpdir(), 'coinop-candles-'))
const key = () => Keypair.generate().publicKey.toBase58()
const [keeper, ops, mint, POOL, DAMM] = [Keypair.generate(), key(), key(), key(), key()]

interface Line { signature: string; slot: number; blockTime: number; err: unknown; memo: null; confirmationStatus: string }
const lists = new Map<string, Line[]>()
const details = new Map<string, unknown>()
const asked: string[] = []
/** Signatures the RPC has forgotten, or does not tell yet. */
const hidden = new Set<string>()
let down = false
const rpc = createServer((req, res) => {
  let body = ''
  req.on('data', (d: Buffer) => { body += d })
  req.on('end', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const one = ({ id, method, params: p }: { id: string; method: string; params: any[] }) => {
      asked.push(method)
      if (down) return { jsonrpc: '2.0', id, error: { code: -32005, message: 'too many requests for this test' } }
      let result: unknown = null
      if (method === 'getGenesisHash') result = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'
      if (method === 'getTransaction') result = hidden.has(p[0]) ? null : details.get(p[0]) ?? null
      if (method === 'getSignaturesForAddress') {
        let all = [...(lists.get(p[0]) ?? [])].filter((l) => !hidden.has(l.signature)).reverse()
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
const url = `http://127.0.0.1:${(rpc.address() as AddressInfo).port}`
const keeperFile = path.join(DATA, 'keeper.json')
writeFileSync(keeperFile, JSON.stringify([...keeper.secretKey]))
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'http://localhost:3108', RPC_URL: url, OPS_WALLET: ops,
  KEEPER_KEYPAIR_PATH: keeperFile, TREASURY_SEED: 't'.repeat(32), SESSION_SECRET: 's'.repeat(32),
})
const { all, db, get, run } = await import('../src/lib/server/db')
const { candlesOf, followTrades, openCandles } = await import('../src/lib/server/candles')
const { gameById } = await import('../src/lib/server/lookup')

type Coder = { programId: PublicKey; coder: { events: { layouts: Map<string, { discriminator: number[]; layout: { encode(v: unknown, to: Buffer): number } }> } } }
const connection = new Connection(url)
const curve = new DynamicBondingCurveClient(connection, 'confirmed').program as unknown as Coder
const amm = (new CpAmm(connection) as unknown as { _program: Coder })._program
function event(p: Coder, name: string, value: unknown, tag = 'e445a52e51cb9a1d') {
  const { discriminator, layout } = p.coder.events.layouts.get(name)!
  const data = Buffer.alloc(1000)
  return bs58.encode(Buffer.concat([Buffer.from(tag, 'hex'), Buffer.from(discriminator), data.subarray(0, layout.encode(value, data))]))
}

const SOL = 1_000_000_000
const T0 = Date.UTC(2027, 0, 13, 11, 30)
const MIN = 60_000
const ref = { gameId: 'g', mint, pool: POOL, config: key(), dammPool: null as string | null, treasury: key() }
const START = 13.3
/** What the chain knows: all fees ever, and the price now, as a market cap in SOL. */
let fees = 0n
let cap = START
let slot = 0
const sqrtOf = (c: number) => new BN((BigInt(Math.round(Math.sqrt((c / 1e9) * 1000) * 2 ** 40)) << 24n).toString())
const nums = (o: Record<string, number | bigint>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, new BN(v.toString())]))

interface Swap { to: number; sol: number; side?: 'buy' | 'sell' }
interface Opts { at: number; pool?: string; sameSlot?: boolean; err?: unknown; hide?: boolean; pools?: string[]; spoof?: boolean; versions?: ('evtSwap' | 'evtSwap2' | 'evtSwap3')[]; time?: number | null }
/** A transaction with these swaps in it. */
function traded(swaps: Swap[], o: Opts): string {
  const pool = o.pool ?? POOL
  const signature = bs58.encode(Buffer.from(Keypair.generate().secretKey))
  if (!o.sameSlot) slot++
  const blockTime = o.time === undefined ? Math.floor(o.at / 1000) : o.time
  const line = { signature, slot, blockTime: blockTime as number, err: o.err ?? null, memo: null, confirmationStatus: 'confirmed' }
  for (const p of o.pools ?? [pool]) lists.set(p, [...(lists.get(p) ?? []), line])
  if (o.hide) hidden.add(signature)
  const stranger = key()
  const keys = [key(), POOL, DAMM, curve.programId.toBase58(), amm.programId.toBase58(), stranger]
  const instructions = swaps.flatMap((s) => {
    const gross = BigInt(Math.round(s.sol * SOL))
    const fee = (gross * 3n) / 100n
    const [protocol, trading] = [fee / 5n, fee - fee / 5n]
    const buy = s.side !== 'sell'
    const result = { includedFeeInputAmount: buy ? gross : 777n, excludedFeeInputAmount: buy ? gross - fee : 777n, amountLeft: 0, outputAmount: buy ? 555n : gross - fee, protocolFee: protocol, referralFee: 0 }
    const next = sqrtOf(s.to)
    if (!o.err && !o.spoof) { fees += fee; cap = s.to }
    const shared = { pool: new PublicKey(pool), tradeDirection: buy ? 1 : 0, hasReferral: false, currentTimestamp: new BN(blockTime ?? 0) }
    const params = { amount0: new BN(1), amount1: new BN(1), swapMode: 0 }
    const token = { programIdIndex: 5, accounts: [], data: bs58.encode(Buffer.from([3, 1, 2, 3])) }
    if (pool === DAMM) {
      const data = event(amm, 'evtSwap2', { ...shared, collectFeeMode: 1, params, swapResult: { ...nums(result), nextSqrtPrice: next, claimingFee: new BN(trading.toString()), compoundingFee: new BN(0) }, ...nums({ includedTransferFeeAmountIn: 0, includedTransferFeeAmountOut: 0, excludedTransferFeeAmountOut: 0, reserveAAmount: 0, reserveBAmount: 0 }) })
      return [token, { programIdIndex: o.spoof ? 5 : 4, accounts: [], data }]
    }
    const told = (o.versions ?? ['evtSwap', 'evtSwap2']).map((name) => event(curve, name, {
      ...shared, config: new PublicKey(ref.config), params: nums({ amountIn: 1, minimumAmountOut: 1 }), swapParameters: params, amountIn: new BN(gross.toString()),
      swapResult: { ...nums({ ...result, tradingFee: trading, actualInputAmount: gross }), nextSqrtPrice: next }, quoteReserveAmount: new BN(1), migrationThreshold: new BN(1),
      swapMode: 0, feeOnBaseToken: false, nextSqrtPrice: next, quoteReserve: new BN(1),
      ...nums({ includedTransferFeeAmountIn: buy ? gross : 777n, excludedTransferFeeAmountIn: 1, includedTransferFeeAmountOut: 1, excludedTransferFeeAmountOut: buy ? 555n : gross - fee, tradingFee: trading, protocolFee: protocol, referralFee: 0 }),
    }))
    return [token, ...told.map((data) => ({ programIdIndex: o.spoof ? 5 : 3, accounts: [], data }))]
  })
  details.set(signature, {
    slot, blockTime, version: 0,
    transaction: { signatures: [signature], message: { header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 3 }, accountKeys: keys, recentBlockhash: key(), addressTableLookups: [], instructions: [{ programIdIndex: 3, accounts: [1], data: '1' }] } },
    meta: { err: o.err ?? null, fee: 5000, innerInstructions: [{ index: 0, instructions }], logMessages: [], loadedAddresses: { writable: [], readonly: [] }, preBalances: keys.map(() => 1), postBalances: keys.map(() => 1), preTokenBalances: [], postTokenBalances: [] },
  })
  return signature
}

let solUsd = 150
const pool = () => ({
  priceQuote: cap / 1e9, startPrice: START / 1e9, bondPrice: 200 / 1e9, quoteRaised: 1n, quoteTarget: 2n, graduated: ref.dammPool !== null, dammPool: ref.dammPool,
  totalFeesQuote: fees, claimableOps: 0n, claimableTreasury: 0n,
})
/** What the worker does every 15 seconds. Returns the calls to the network it took. */
async function look(at?: number) {
  if (at !== undefined) vi.setSystemTime(at)
  const before = asked.length
  const p = pool()
  openCandles('g', p)
  await followTrades(ref, p, solUsd, 300)
  run('UPDATE games SET price_quote = ?, market_cap_usd = ? WHERE id = ?', cap / 1e9, cap * solUsd, 'g')
  return asked.slice(before).filter((m) => m !== 'getGenesisHash').length
}
const answer = (step: '1m' | '5m' | '1h' = '1m', before?: number) => candlesOf(gameById('g')!, step, before)
/** Time in minutes after the start, and the prices rounded. */
const plain = (c: Candle) => [(c[0] - T0) / MIN, ...c.slice(1, 5).map((n) => +n.toFixed(4)), +c[6].toFixed(4)]
const lines = () => all<{ ts: number; look: number; rough: number }>('SELECT ts, look, rough FROM candles ORDER BY ts, look')

vi.useFakeTimers({ toFake: ['Date'], now: T0 })
afterAll(() => {
  vi.useRealTimers()
  rpc.close()
  db().close()
  rmSync(DATA, { recursive: true, force: true })
})
beforeEach(() => {
  vi.setSystemTime(T0)
  for (const m of [lists, details, hidden]) m.clear()
  asked.length = 0
  Object.assign(ref, { dammPool: null })
  ;[fees, cap, slot, solUsd, down] = [0n, START, 0, 150, false]
  for (const t of ['candles', 'candle_state', 'prices', 'traded', 'site_hours', 'traded_until', 'games']) run(`DELETE FROM ${t}`)
  run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, config, target_usd, created_at, launched_at)
       VALUES('g','g','live','','racer','claude','G','G','','',?,'c',?,?,?,?,1,?,?)`, JSON.stringify(blankEconomy()), ref.treasury, mint, POOL, ref.config, T0, T0)
})

test('every trade between two looks is in the candle, in its order, and a quiet coin costs no call', async () => {
  expect(await look()).toBe(0)
  expect(answer()).toMatchObject({ candles: [], live: [T0, START, START, START, START, 150, 0], start: START, bond: 200, more: false, steps: ['1m'] })
  // It doubles and falls back within a few seconds. Both looks see nearly the same price.
  traded([{ to: 14, sol: 1 }], { at: T0 + 20_000 })
  traded([{ to: 28, sol: 9 }], { at: T0 + 22_000 })
  traded([{ to: 12, sol: 10, side: 'sell' }], { at: T0 + 25_000 })
  traded([{ to: 13.5, sol: 1 }], { at: T0 + 26_000 })
  expect(await look(T0 + 30_000)).toBe(1 + 4)
  expect(answer().live.slice(1, 5).map((n) => +n.toFixed(3))).toEqual([13.3, 28, 12, 13.5])
  expect(answer().live[6]).toBeCloseTo(21, 6)
  expect(answer().rough).toBeUndefined()
  for (let i = 0; i < 5; i++) expect(await look(T0 + 45_000 + i * 15_000)).toBe(0)
  traded([{ to: 15, sol: 2 }], { at: T0 + 3 * MIN + 1000 })
  expect(await look(T0 + 3 * MIN + 5000)).toBe(2)
  expect(answer().candles.map(plain)).toEqual([[0, 13.3, 28, 12, 13.5, 21]])
  expect(plain(answer().live)).toEqual([3, 13.5, 15, 13.5, 15, 2])
})

test('one swap that is told in several events is one trade, and two swaps in one transaction are two', async () => {
  traded([{ to: 20, sol: 5 }], { at: T0 + 1000, versions: ['evtSwap', 'evtSwap2', 'evtSwap3'] })
  traded([{ to: 30, sol: 5 }, { to: 10, sol: 6, side: 'sell' }], { at: T0 + 2000 })
  traded([{ to: 12, sol: 1 }], { at: T0 + 3000, versions: ['evtSwap3'] })
  await look(T0 + 5000)
  expect(plain(answer().live)).toEqual([0, 13.3, 30, 10, 12, 17])
  // The fees of the events are the fees of the pool, so nothing is missing and nothing is asked again.
  expect(get('SELECT fees, tries FROM candle_state')).toEqual({ fees: String(fees), tries: 0 })
  expect(await look(T0 + 20_000)).toBe(0)
})

test('what failed, what only names the pool and what a stranger invents is no trade', async () => {
  traded([{ to: 999, sol: 50 }], { at: T0 + 1000, err: { InstructionError: [0, 'Custom'] } })
  traded([{ to: 888, sol: 50 }], { at: T0 + 2000, spoof: true })
  traded([], { at: T0 + 3000 })
  traded([{ to: 14, sol: 1 }], { at: T0 + 4000 })
  // The failed one is never read.
  expect(await look(T0 + 10_000)).toBe(1 + 3)
  expect(plain(answer().live)).toEqual([0, 13.3, 14, 13.3, 14, 1])
})

test('an RPC that sends old trades again, also of the same slot, adds nothing', async () => {
  const first = traded([{ to: 14, sol: 1 }], { at: T0 + 1000 })
  const second = traded([{ to: 15, sol: 1 }], { at: T0 + 1000, sameSlot: true })
  await look(T0 + 5000)
  traded([{ to: 16, sol: 1 }], { at: T0 + 1400, sameSlot: true })
  // It has forgotten the signature that the question starts from, so it answers with everything it has.
  hidden.add(second)
  await look(T0 + 20_000)
  hidden.delete(second)
  traded([{ to: 17, sol: 1 }], { at: T0 + 30_000 })
  lists.set(POOL, lists.get(POOL)!.map((l) => (l.signature === first ? { ...l } : l)))
  await look(T0 + 35_000)
  expect(plain(answer().live)).toEqual([0, 13.3, 17, 13.3, 17, 4])
})

test('two processes that look at the same time count a trade once', async () => {
  await look()
  traded([{ to: 14, sol: 1 }], { at: T0 + 1000 })
  vi.setSystemTime(T0 + 5000)
  await Promise.all([followTrades(ref, pool(), 150, 300), followTrades(ref, pool(), 150, 300), followTrades(ref, pool(), 150, 300)])
  expect(plain(answer().live)).toEqual([0, 13.3, 14, 13.3, 14, 1])
  expect(lines()).toHaveLength(1)
})

test('a missed hour is read afterwards, in steps, and the live candle follows the price meanwhile', async () => {
  await look()
  // 150 trades in an hour in which nobody looked. One look reads 60.
  for (let i = 0; i < 150; i++) traded([{ to: 14 + (i % 7), sol: 0.1 }], { at: T0 + 2 * MIN + i * 20_000 })
  const now = T0 + 60 * MIN
  expect(await look(now)).toBe(61)
  // Behind, so what the look saw is there, marked for what it is.
  expect(plain(answer().live)).toEqual([60, 13.3, 16, 13.3, 16, 15])
  expect(answer().rough).toEqual([now])
  expect(await look(now + 15_000)).toBe(61)
  expect(await look(now + 30_000)).toBe(31)
  const a = answer()
  expect(a.rough).toBeUndefined()
  expect(a.candles).toHaveLength(50)
  expect(plain(a.candles[0]!)).toEqual([2, 13.3, 16, 13.3, 16, 0.3])
  expect(plain(a.live)).toEqual([60, 16, 16, 16, 16, 0])
  expect(a.candles.reduce((n, c) => n + c[6], 0)).toBeCloseTo(15, 6)
  // Every candle begins where the one before it ended.
  for (let i = 1; i < a.candles.length; i++) expect(a.candles[i]![1]).toBeCloseTo(a.candles[i - 1]![4], 8)
})

test('a coin that is too busy is read in a sample, and says so', async () => {
  await look()
  traded([{ to: 14, sol: 1 }], { at: T0 + 1000 })
  await look(T0 + 5000)
  for (let i = 0; i < 900; i++) traded([{ to: 14 + 6 * Math.sin(i / 40) + (i === 899 ? 1 : 0), sol: 0.05 }], { at: T0 + 10_000 + i * 200 })
  const calls = await look(T0 + 200_000)
  expect(calls).toBe(1 + 60)
  const a = answer()
  expect(a.rough).toEqual([0, 1, 2, 3].map((m) => T0 + m * MIN))
  // The volume and the newest price are exact all the same: the first from the fees, the second from the newest trade.
  expect([...a.candles, a.live].reduce((n, c) => n + c[6], 0)).toBeCloseTo(1 + 45, 4)
  expect(a.live[4]).toBeCloseTo(cap, 3)
  expect(Math.max(...a.candles.map((c) => c[2]))).toBeGreaterThan(19.5)
  // From here on it is exact again.
  traded([{ to: 25, sol: 1 }], { at: T0 + 300_000 })
  expect(await look(T0 + 305_000)).toBe(2)
  expect(plain(answer().live)).toEqual([5, +cap.toFixed(4) === 25 ? +a.live[4].toFixed(4) : 0, 25, +a.live[4].toFixed(4), 25, 1])
  expect(answer().rough).toEqual([0, 1, 2, 3].map((m) => T0 + m * MIN))
})

test('three days without a worker are read trade by trade, however many there were', async () => {
  await look()
  for (let i = 0; i < 1500; i++) traded([{ to: 14 + 6 * Math.sin(i / 40), sol: 0.05 }], { at: T0 + 10_000 + i * 170_000 })
  let now = T0 + 3 * 86_400_000
  for (let i = 0; i < 25; i++) await look(now += 15_000)
  expect(get('SELECT fees, tries FROM candle_state')).toEqual({ fees: String(fees), tries: 0 })
  const hours = answer('1h')
  expect(hours.rough).toBeUndefined()
  expect([...hours.candles, hours.live].reduce((n, c) => n + c[6], 0)).toBeCloseTo(75, 4)
  expect(await look(now + 15_000)).toBe(0)
})

test('more than three pages of history is not read page by page', async () => {
  for (let i = 0; i < 3500; i++) lists.set(POOL, lists.get(POOL) ?? []).get(POOL)!.push({ signature: `x${i}`, slot: ++slot, blockTime: Math.floor(T0 / 1000) + i, err: null, memo: null, confirmationStatus: 'finalized' })
  fees = 1_000_000n
  expect(await look(T0 + 3600_000)).toBeLessThanOrEqual(3 + 60)
  // None of them could be read, so only the look is left, and the next one asks for nothing.
  expect(answer().rough).toHaveLength(1)
  expect(await look(T0 + 3615_000)).toBe(0)
})

test('an RPC that is behind is asked again, one that has forgotten is given up', async () => {
  await look()
  const late = traded([{ to: 18, sol: 4 }], { at: T0 + 1000, hide: true })
  await look(T0 + 5000)
  // The pool has moved, the list does not say why yet. The look is shown.
  expect(plain(answer().live)).toEqual([0, 13.3, 18, 13.3, 18, 4])
  expect(answer().rough).toEqual([T0])
  hidden.delete(late)
  await look(T0 + 20_000)
  expect(plain(answer().live)).toEqual([0, 13.3, 18, 13.3, 18, 4])
  expect(answer().rough).toBeUndefined()
  // This one never comes back.
  traded([{ to: 19, sol: 1 }], { at: T0 + 2 * MIN, hide: true })
  for (let i = 0; i < 4; i++) expect(await look(T0 + 2 * MIN + (i + 1) * 15_000 - 1000)).toBe(1)
  expect(await look(T0 + 4 * MIN)).toBe(0)
  traded([{ to: 21, sol: 1 }], { at: T0 + 5 * MIN })
  expect(await look(T0 + 5 * MIN + 5000)).toBe(2)
  const a = answer()
  expect(a.candles.map(plain)).toEqual([[0, 13.3, 18, 13.3, 18, 4], [2, 18, 19, 18, 19, 1]])
  // Nobody can say whether it belonged to the minute of the last known trade, so that one is not called exact either.
  expect(a.rough).toEqual([T0, T0 + 2 * MIN])
  expect(plain(a.live)).toEqual([5, 19, 21, 19, 21, 1])
})

test('one lost trade does not make a busy coin rough for ever', async () => {
  await look()
  traded([{ to: 14, sol: 1 }], { at: T0 + 1000, hide: true })
  // Somebody trades before every look, so the list always has something new, and it always ends too early.
  let i = 0
  for (; i < 12; i++) { traded([{ to: 15 + i, sol: 1 }], { at: T0 + 10_000 + i * 15_000 }); await look(T0 + 15_000 + i * 15_000) }
  expect(get('SELECT fees, tries FROM candle_state')).toEqual({ fees: String(fees), tries: 0 })
  for (; i < 24; i++) { traded([{ to: 15 + i, sol: 1 }], { at: T0 + 10_000 + i * 15_000 }); await look(T0 + 15_000 + i * 15_000) }
  const a = answer()
  expect(a.rough!.every((t) => t <= T0 + 3 * MIN)).toBe(true)
  expect(a.live[4]).toBeCloseTo(38, 3)
})

test('without an answer the look is kept until the trades can be read', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  await look()
  traded([{ to: 30, sol: 5 }], { at: T0 + 1000 })
  traded([{ to: 16, sol: 5, side: 'sell' }], { at: T0 + 2000 })
  down = true
  vi.useRealTimers()
  vi.useFakeTimers({ toFake: ['Date'], now: T0 + 5000 })
  await look()
  expect(plain(answer().live)).toEqual([0, 13.3, 16, 13.3, 16, 10])
  down = false
  await look(T0 + 20_000)
  expect(plain(answer().live)).toEqual([0, 13.3, 30, 13.3, 16, 10])
  expect(answer().rough).toBeUndefined()
  quiet.mockRestore()
})

test('bonding in the middle of a minute: the curve first, then the pool that takes over, in one candle', async () => {
  traded([{ to: 150, sol: 60 }], { at: T0 + 1000 })
  await look(T0 + 5000)
  traded([{ to: 200, sol: 20 }], { at: T0 + 10_000 })
  // Moving the liquidity names both pools and trades nothing.
  traded([], { at: T0 + 15_000, pools: [POOL, DAMM] })
  traded([{ to: 230, sol: 8 }], { at: T0 + 20_000, pool: DAMM })
  traded([{ to: 190, sol: 12, side: 'sell' }], { at: T0 + 25_000, pool: DAMM })
  ref.dammPool = DAMM
  run('UPDATE games SET graduated_at = ?', T0 + 15_000)
  await look(T0 + 30_000)
  expect(plain(answer().live)).toEqual([0, 13.3, 230, 13.3, 190, 100])
  expect(answer()).toMatchObject({ bond: null })
  expect(answer().rough).toBeUndefined()
  // From now on only the new pool is asked.
  traded([{ to: 195, sol: 1 }], { at: T0 + 70_000, pool: DAMM })
  expect(await look(T0 + 75_000)).toBe(2)
  expect(plain(answer().live)).toEqual([1, 190, 195, 190, 195, 1])
  expect(get('SELECT pool, fees FROM candle_state')).toEqual({ pool: DAMM, fees: String(fees) })
})

test('a restart in the middle, and a backup that is put back, go on from their own place', async () => {
  for (let i = 0; i < 100; i++) traded([{ to: 14 + (i % 5), sol: 0.1 }], { at: T0 + i * 1000 })
  await look(T0 + 2 * MIN)
  // 60 of 100 are read. Everything in memory is gone now, only the database is left.
  const copy = { candles: all('SELECT * FROM candles'), candle_state: all('SELECT * FROM candle_state') }
  await look(T0 + 2 * MIN + 15_000)
  traded([{ to: 22, sol: 1 }], { at: T0 + 2 * MIN + 20_000 })
  await look(T0 + 2 * MIN + 30_000)
  const want = JSON.stringify(answer())
  for (const [t, rows] of Object.entries(copy)) {
    run(`DELETE FROM ${t}`)
    for (const r of rows as Record<string, string | number | null>[]) run(`INSERT INTO ${t}(${Object.keys(r).join()}) VALUES(${Object.keys(r).map(() => '?').join()})`, ...Object.values(r))
  }
  await look(T0 + 2 * MIN + 30_000)
  run('UPDATE candle_state SET rev = rev + 100')
  expect(JSON.stringify(answer())).toBe(want)
  expect(answer().rough).toBeUndefined()
})

test('a coin that was put back from the chain alone gets its whole history', async () => {
  for (let i = 0; i < 40; i++) traded([{ to: 14 + i, sol: 0.5 }], { at: T0 + i * 10 * MIN })
  await look(T0 + 30 * 86_400_000)
  const a = answer('1h')
  expect(a.candles).toHaveLength(8)
  expect(a.candles[0]![1]).toBe(START)
  expect(a.candles.at(-1)![4]).toBeCloseTo(53, 3)
  expect(a.rough).toBeUndefined()
})

test('hostile times and numbers', async () => {
  traded([{ to: 14, sol: 1 }], { at: T0 + 30_000 })
  // A block from the future, one from long ago, and one without a time.
  traded([{ to: 15, sol: 1 }], { at: 0, time: 9_999_999_999 })
  traded([{ to: 16, sol: 1 }], { at: 0, time: 1 })
  traded([{ to: 17, sol: 1 }], { at: 0, time: null })
  traded([{ to: 0, sol: 1 }], { at: T0 + 40_000 })
  cap = 17
  await look(T0 + 45_000)
  expect(plain(answer().live)).toEqual([0, 13.3, 17, 13.3, 17, 4])
  // The one without a price still paid a fee, so nobody looks for it for ever.
  expect(await look(T0 + 60_000)).toBe(0)
})
