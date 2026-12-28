import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Keypair, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import type { Candle } from '../src/lib/candles'
import { blankEconomy } from '../src/lib/rules'
import type { GameRef, PoolState } from '../src/lib/server/chain/types'
import { eventStep } from './fake-chain'

// Candles and volume from a real chain, as an RPC on this computer tells it. Its trades are written with the layouts of pump.fun's
// own programs, so what reads the chain runs here unchanged. The test decides what happened, and what the RPC hides.

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-candles-'))
const key = () => Keypair.generate().publicKey.toBase58()
const [keeper, ops, mint, POOL, AMM] = [Keypair.generate(), key(), key(), key(), key()]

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

const SOL = 1_000_000_000
const T0 = Date.UTC(2027, 0, 13, 11, 30)
const MIN = 60_000, HOUR = 60 * MIN
const ref: GameRef = { gameId: 'g', mint, pool: POOL, ammPool: null, treasury: key(), road: 'own', origin: 'launched' }
const START = 13.3
/** What the chain knows: where the coin trades, what its account holds there, and the creator fees that nobody has collected. */
interface Holds { coin: bigint; quote: bigint }
const coinsFor = (quote: bigint, cap: number) => (cap > 0 ? BigInt(Math.round((Number(quote) * 1e6) / cap)) : 0n)
/** So much SOL that no trade in here changes it by much: the price goes where the test wants it. */
const MUCH = 30_000n * BigInt(SOL)
const FIRST: Holds = { quote: MUCH, coin: coinsFor(MUCH, START) }
let place: 'curve' | 'pool' = 'curve'
let holds = FIRST
let waiting = 0n
/** The price now, as a market cap in SOL. */
let cap = START
let slot = 0
let volume = 0n

interface Swap { to: number; sol: number; side?: 'buy' | 'sell' }
interface Opts { at: number; pool?: string; sameSlot?: boolean; err?: unknown; hide?: boolean; pools?: string[]; spoof?: boolean; beyond?: Swap; time?: number | null }
/**
 * A transaction with these trades in it. sol is what reaches the price, and to is the price after it. Without a side it is a
 * buy when the price goes up. beyond: what a buy that filled the curve spent in the pool.
 */
function traded(swaps: Swap[], o: Opts): string {
  const pool = o.pool ?? POOL
  const signature = bs58.encode(Buffer.from(Keypair.generate().secretKey))
  if (!o.sameSlot) slot++
  const blockTime = o.time === undefined ? Math.floor(o.at / 1000) : o.time
  const line = { signature, slot, blockTime: blockTime as number, err: o.err ?? null, memo: null, confirmationStatus: 'confirmed' }
  for (const p of o.pools ?? [pool]) lists.set(p, [...(lists.get(p) ?? []), line])
  if (o.hide) hidden.add(signature)
  const stranger = key(), counts = !o.err && !o.spoof
  let now = holds
  const events = swaps.map((s) => {
    const quote = BigInt(Math.round(s.sol * SOL)), before = now, buy = s.side ? s.side === 'buy' : coinsFor(before.quote + quote, s.to) < before.coin, part = (bps: bigint) => (quote * bps + 9_999n) / 10_000n
    const fee = part(95n), creator = part(30n)
    const after = { quote: before.quote + (buy ? quote : -quote), coin: 0n }
    after.coin = coinsFor(after.quote, s.to)
    now = after
    if (counts) { holds = after; waiting += creator; cap = s.to; volume += quote }
    if (pool === POOL) return eventStep('pump', 'TradeEvent', { mint: new PublicKey(mint), is_buy: buy, user: new PublicKey(stranger), quote_amount: quote, token_amount: buy ? before.coin - after.coin : after.coin - before.coin, fee, creator_fee: creator, virtual_token_reserves: after.coin, virtual_quote_reserves: after.quote })
    // The pool names what it held before, and the part of its SOL that is not really there. That is 1 SOL here.
    const had = { pool: new PublicKey(pool), pool_base_token_reserves: before.coin, pool_quote_token_reserves: before.quote - BigInt(SOL), virtual_quote_reserves: BigInt(SOL), lp_fee: 0n, protocol_fee: fee, coin_creator_fee: creator }
    return buy ? eventStep('amm', 'BuyEvent', { ...had, base_amount_out: before.coin - after.coin, quote_amount_in: quote, user_quote_amount_in: quote + fee + creator })
      : eventStep('amm', 'SellEvent', { ...had, base_amount_in: after.coin - before.coin, quote_amount_out: quote, user_quote_amount_out: quote - fee - creator })
  })
  if (o.beyond) {
    const quote = BigInt(Math.round(o.beyond.sol * SOL))
    events.push(eventStep('pump', 'PostCompleteBuyEvent', { mint: new PublicKey(mint), base_out: 1n, quote_in: quote, fee: 0n, creator_fee: 0n, pool_quote_reserves_after: 60n * BigInt(SOL), pool_base_reserves_after: coinsFor(60n * BigInt(SOL), o.beyond.to) }))
    volume += quote
  }
  const keys = [key(), POOL, AMM, ...new Set(events.map((e) => e.program)), stranger], at = (program: string) => keys.indexOf(o.spoof ? stranger : program)
  const token = { programIdIndex: keys.length - 1, accounts: [], data: bs58.encode(Buffer.from([3, 1, 2, 3])) }
  details.set(signature, {
    slot, blockTime, version: 0,
    transaction: { signatures: [signature], message: { header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 3 }, accountKeys: keys, recentBlockhash: key(), addressTableLookups: [], instructions: [{ programIdIndex: 3, accounts: [1], data: '1' }] } },
    meta: { err: o.err ?? null, fee: 5000, innerInstructions: [{ index: 0, instructions: events.flatMap((e) => [token, { programIdIndex: at(e.program), accounts: [], data: bs58.encode(e.data) }]) }], logMessages: [], loadedAddresses: { writable: [], readonly: [] }, preBalances: keys.map(() => 1), postBalances: keys.map(() => 1), preTokenBalances: [], postTokenBalances: [] },
  })
  return signature
}
/** The curve was full, and the coin moved to its pool on PumpSwap. */
function moves() {
  place = 'pool'
  holds = { quote: MUCH, coin: coinsFor(MUCH, cap) }
  waiting = 0n
  ref.ammPool = AMM
}

let solUsd = 150
const pool = (): PoolState => ({
  priceQuote: cap / 1e9, startPrice: START / 1e9, bondPrice: 200 / 1e9, quoteRaised: holds.quote - FIRST.quote, quoteTarget: 85n * BigInt(SOL), place, ammPool: ref.ammPool,
  fees: { totalBps: 125, creatorBps: 30, protocolBps: 95, lpBps: 0 }, claimable: waiting, road: 'own',
  mark: { at: place, coin: String(holds.coin), quote: String(holds.quote), virtual: '0', waiting: String(waiting) },
})
/** What the worker does every 15 seconds. Returns the calls to the network it took. */
async function look(at?: number) {
  if (at !== undefined) vi.setSystemTime(at)
  const before = asked.length
  const p = pool()
  openCandles('g', p)
  await followTrades({ ...ref }, p, solUsd)
  run('UPDATE games SET price_quote = ?, market_cap_usd = ? WHERE id = ?', cap / 1e9, cap * solUsd, 'g')
  return asked.slice(before).filter((m) => m !== 'getGenesisHash').length
}
/** Whether the reader is where the chain is, with nothing left to ask. */
const caughtUp = () => expect(get('SELECT known, tries, looks_from FROM candle_state')).toEqual({ known: `${place} ${holds.coin} ${holds.quote}`, tries: 0, looks_from: null })
/** What was traded in all places where it is written, in lamports. */
const sums = () => [get('SELECT quote q FROM traded_until'), get('SELECT CAST(SUM(CAST(quote AS INTEGER)) AS TEXT) q FROM traded'), get('SELECT CAST(SUM(CAST(quote AS INTEGER)) AS TEXT) q FROM site_hours')].map((r) => (r as { q: string } | undefined)?.q ?? '0')
const exactly = (n = volume) => expect(sums()).toEqual([String(n), String(n), String(n)])
const unsure = () => all<{ hour: number }>('SELECT hour FROM traded WHERE about = 1 ORDER BY hour').map((h) => (h.hour - Math.floor(T0 / HOUR) * HOUR) / HOUR)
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
  ref.ammPool = null
  ;[place, holds, waiting, volume, cap, slot, solUsd, down] = ['curve', FIRST, 0n, 0n, START, 0, 150, false]
  for (const t of ['candles', 'candle_state', 'prices', 'traded', 'site_hours', 'traded_until', 'fees_in', 'games']) run(`DELETE FROM ${t}`)
  run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, target_usd, created_at, launched_at)
       VALUES('g','g','live','','racer','claude','G','G','','',?,'c',?,?,?,1,?,?)`, JSON.stringify(blankEconomy()), ref.treasury, mint, POOL, T0, T0)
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
  exactly()
  caughtUp()
})

test('two trades in one transaction are two, and what a buy that fills the curve spends beyond it is one more', async () => {
  traded([{ to: 20, sol: 5 }], { at: T0 + 1000 })
  traded([{ to: 30, sol: 5 }, { to: 10, sol: 6, side: 'sell' }], { at: T0 + 2000 })
  traded([{ to: 200, sol: 60 }], { at: T0 + 3000, beyond: { to: 205, sol: 2 } })
  await look(T0 + 5000)
  expect(plain(answer().live)).toEqual([0, 13.3, 205, 10, 205, 78])
  // Nothing is missing, so nothing is asked again.
  caughtUp()
  exactly()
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
  await Promise.all([followTrades(ref, pool(), 150), followTrades(ref, pool(), 150), followTrades(ref, pool(), 150)])
  expect(plain(answer().live)).toEqual([0, 13.3, 14, 13.3, 14, 1])
  expect(lines()).toHaveLength(1)
  exactly()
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
  exactly()
  expect(unsure()).toEqual([])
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
  // The volume and the newest price are exact all the same: the first from the creator fees that came in, the second from the newest trade.
  expect([...a.candles, a.live].reduce((n, c) => n + c[6], 0)).toBeCloseTo(1 + 45, 4)
  expect(a.live[4]).toBeCloseTo(cap, 3)
  expect(Math.max(...a.candles.map((c) => c[2]))).toBeGreaterThan(19.5)
  expect(Number(sums()[0]) / Number(volume)).toBeCloseTo(1, 6)
  expect(unsure()).toEqual([0])
  // From here on it is exact again.
  traded([{ to: 25, sol: 1 }], { at: T0 + 300_000 })
  expect(await look(T0 + 305_000)).toBe(2)
  expect(plain(answer().live)).toEqual([5, +cap.toFixed(4) === 25 ? +a.live[4].toFixed(4) : 0, 25, +a.live[4].toFixed(4), 25, 1])
  expect(answer().rough).toEqual([0, 1, 2, 3].map((m) => T0 + m * MIN))
})

test('a crowd that only names the coin and does not trade it makes nothing rough, and none of it is read twice', async () => {
  await look()
  traded([{ to: 14, sol: 1 }], { at: T0 + 1000 })
  await look(T0 + 5000)
  // Somebody names the curve 900 times in three minutes. Among that are twelve trades.
  for (let i = 0; i < 900; i++) traded(i % 75 === 40 ? [{ to: 14 + i / 200, sol: 0.5 }] : [], { at: T0 + 10_000 + i * 200 })
  const from = asked.length
  let now = T0 + 185_000
  for (let i = 0; i < 17; i++) await look(now += 15_000)
  caughtUp()
  exactly()
  expect(unsure()).toEqual([])
  expect(answer().rough).toBeUndefined()
  expect(asked.slice(from).filter((m) => m === 'getTransaction')).toHaveLength(900)
})

test('in a sample the fees say nothing when somebody has collected them meanwhile, so what was read speaks for the rest', async () => {
  await look()
  traded([{ to: 14, sol: 1 }], { at: T0 + 1000 })
  await look(T0 + 5000)
  for (let i = 0; i < 900; i++) traded([{ to: 14 + 6 * Math.sin(i / 40), sol: 0.05 }], { at: T0 + 10_000 + i * 200 })
  // Our own claim, or a stranger, in the middle of it.
  waiting = 400_000n
  run(`INSERT INTO fees_in(signature, game_id, quote, sorted, at) VALUES('s', 'g', '1', '0', ?)`, T0 + 100_000)
  await look(T0 + 200_000)
  expect(Number(sums()[0]) / Number(volume)).toBeCloseTo(1, 1)
  expect(unsure()).toEqual([0])
})

test('three days without a worker are read trade by trade, however many there were', async () => {
  await look()
  for (let i = 0; i < 1500; i++) traded([{ to: 14 + 6 * Math.sin(i / 40), sol: 0.05 }], { at: T0 + 10_000 + i * 170_000 })
  let now = T0 + 3 * 86_400_000
  for (let i = 0; i < 25; i++) await look(now += 15_000)
  caughtUp()
  exactly()
  expect(unsure()).toEqual([])
  expect(all('SELECT 1 FROM traded').length).toBeGreaterThan(70)
  const hours = answer('1h')
  expect(hours.rough).toBeUndefined()
  expect([...hours.candles, hours.live].reduce((n, c) => n + c[6], 0)).toBeCloseTo(75, 4)
  expect(await look(now + 15_000)).toBe(0)
})

test('more than three pages of history is not read page by page', async () => {
  for (let i = 0; i < 3500; i++) lists.set(POOL, lists.get(POOL) ?? []).get(POOL)!.push({ signature: `x${i}`, slot: ++slot, blockTime: Math.floor(T0 / 1000) + i, err: null, memo: null, confirmationStatus: 'finalized' })
  holds = { coin: FIRST.coin - 5n, quote: FIRST.quote + 5n }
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
  // It is in the volume too, from the fees it paid, and that hour says so.
  exactly()
  expect(unsure()).toEqual([0])
})

test('one lost trade makes its own minute rough and nothing else, also when others trade all the time', async () => {
  await look()
  traded([{ to: 14, sol: 1 }], { at: T0 + 1000, hide: true })
  // The next trade begins with other reserves than the last known one has left behind, so one is missing in between.
  for (let i = 0; i < 24; i++) { traded([{ to: 15 + i, sol: 1 }], { at: T0 + 10_000 + i * 15_000 }); await look(T0 + 15_000 + i * 15_000); caughtUp() }
  const a = answer()
  expect(a.rough).toEqual([T0])
  expect(a.live[4]).toBeCloseTo(38, 3)
  exactly(24n * BigInt(SOL))
  expect(unsure()).toEqual([0])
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
  moves()
  traded([], { at: T0 + 15_000, pools: [POOL, AMM] })
  traded([{ to: 230, sol: 8 }], { at: T0 + 20_000, pool: AMM })
  traded([{ to: 190, sol: 12, side: 'sell' }], { at: T0 + 25_000, pool: AMM })
  run('UPDATE games SET graduated_at = ?', T0 + 15_000)
  await look(T0 + 30_000)
  expect(plain(answer().live)).toEqual([0, 13.3, 230, 13.3, 190, 100])
  expect(answer()).toMatchObject({ bond: null })
  expect(answer().rough).toBeUndefined()
  // From now on only the new pool is asked.
  traded([{ to: 195, sol: 1 }], { at: T0 + 70_000, pool: AMM })
  expect(await look(T0 + 75_000)).toBe(2)
  expect(plain(answer().live)).toEqual([1, 190, 195, 190, 195, 1])
  expect(get('SELECT pool FROM candle_state')).toEqual({ pool: AMM })
  caughtUp()
  exactly()
})

test('a restart in the middle, and a backup that is put back, go on from their own place', async () => {
  for (let i = 0; i < 100; i++) traded([{ to: 14 + (i % 5), sol: 0.1 }], { at: T0 + i * 1000 })
  await look(T0 + 2 * MIN)
  // 60 of 100 are read. Everything in memory is gone now, only the database is left.
  const copy = { candles: all('SELECT * FROM candles'), candle_state: all('SELECT * FROM candle_state'), traded: all('SELECT * FROM traded'), site_hours: all('SELECT * FROM site_hours'), traded_until: all('SELECT * FROM traded_until') }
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
  exactly()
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
  // The one without a price still changed what the account holds, so nobody looks for it for ever.
  expect(await look(T0 + 60_000)).toBe(0)
})

test('a crash in the middle of writing leaves nothing behind, and the next look counts everything once', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  await look()
  for (let i = 0; i < 5; i++) traded([{ to: 14 + i, sol: 1 }], { at: T0 + 1000 + i * 1000 })
  // The last thing that is written fails, after candles, volume and the place.
  db().exec(`CREATE TRIGGER stop BEFORE UPDATE OF volume_usd ON games BEGIN SELECT RAISE(ABORT, 'the disk is full'); END`)
  await look(T0 + 10_000)
  expect([lines(), sums()]).toEqual([[], ['0', '0', '0']])
  db().exec('DROP TRIGGER stop')
  await look(T0 + 25_000)
  expect(plain(answer().live)).toEqual([0, 13.3, 18, 13.3, 18, 5])
  exactly()
  caughtUp()
  expect(get('SELECT volume_usd v FROM games')).toEqual({ v: 5 * 150 })
  quiet.mockRestore()
})

test('SOL that moves in dollars changes nothing about what was traded', async () => {
  traded([{ to: 14, sol: 2 }], { at: T0 + 1000 })
  await look(T0 + 5000)
  solUsd = 300
  traded([{ to: 15, sol: 1 }], { at: T0 + 2 * MIN })
  await look(T0 + 2 * MIN + 5000)
  exactly()
  expect(get('SELECT volume_usd v FROM games')).toEqual({ v: 3 * 300 })
})
