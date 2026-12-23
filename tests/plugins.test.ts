import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import bs58 from 'bs58'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright-core'
import nacl from 'tweetnacl'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { FullAdapter } from '../src/lib/server/chain'
import type { OrderView } from '../src/lib/server/plugins/orders'
import type { Manifest, Plugins, Signable } from '../src/lib/types'

// Card pack orders against a pretend chain, a pretend pack shop and a pretend
// Jupiter that can lose requests, lose answers, hang or lie. Only the network
// is pretend: the database, the intents and every rule are the real ones.

const DATA = mkdtempSync(path.join(tmpdir(), 'coinop-plugins-'))
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const SHOP = 'https://gacha.collectorcrypt.com'
const TEST_SHOP = 'https://dev-gacha.collectorcrypt.com'
const LIVE = {
  DATA_DIR: DATA, AI_MODE: 'demo', CHAIN_MODE: 'mainnet', SITE_URL: 'https://site.test', RPC_URL: 'https://rpc.test', OPS_WALLET: bs58.encode(new Uint8Array(32).fill(7)),
  TREASURY_SEED: 's'.repeat(40), SESSION_SECRET: 'x'.repeat(40), COLLECTOR_CRYPT_MODE: 'live', COLLECTOR_CRYPT_API_KEY: 'test-pack-key', COLLECTOR_CRYPT_APPROVAL: 'Test Person, 2026-01-01',
  JUPITER_API_KEY: 'test-swap-key', JUPITER_APPROVAL: 'Test Person, 2026-01-01', COUNTRY_HEADER: 'x-country', PACKS_ALLOWED: 'pokemon_25,pokemon_50', PACKS_PER_DAY: '3', PACK_USD_PER_DAY: '100',
}
const g = globalThis as Record<string, unknown>

// ---- The pretend world ---------------------------------------------------------

interface Tx { id: string; step: 'pay' | 'swap'; wallet: string; sol: string; usdc: string; memo?: string; until: number; signed?: true; pad?: string }
const encode = (t: Tx) => Buffer.from(JSON.stringify({ ...t, pad: '-'.repeat(60) })).toString('base64')
const decode = (s: string) => JSON.parse(Buffer.from(s, 'base64').toString()) as Tx
type Fault = 'request' | 'answer' | 'down' | 'hang'
type Net = 'fast' | 'slow' | 'lost'

let nextId = 0
const world = {
  money: new Map<string, { sol: bigint; usdc: bigint }>(),
  seen: new Map<string, { tx: Tx; ok: boolean }>(),
  queue: [] as Tx[],
  net: 'fast' as Net,
  rpcDown: false,
  /** Our own node says "never arrived" although that is not true. */
  rpcLies: false,
  /** Balances stay as they were at this moment. */
  oldBalance: null as Map<string, { sol: bigint; usdc: bigint }> | null,
  cards: new Map<string, { mint: string; name: string; collection: string }[]>(),
  /** Our node can list every kind of card. */
  index: true,
  /** What our node answers when it is asked whether a card arrived. */
  arrives: true as boolean | null,
  /** A wallet that has to sign first: nobody can know the id of the payment before that. */
  hidesIds: false,
  /** USDC the one refund transaction, "refund-1", brought to a wallet. */
  refunds: new Map<string, { usdc: bigint; at: number }>(),
  /** Every question to the seller and to our node, in order. */
  log: [] as string[],
  /** The process dies in acceptForeign, before or after it stored the signature, or only trips over something after that. */
  dies: null as 'before' | 'after' | 'trips' | null,
  purse(w: string) { return this.money.get(w) ?? { sol: 0n, usdc: 0n } },
  send(base64: string) {
    const tx = decode(base64)
    if (!tx.signed) throw new Error('nobody signed this')
    if (this.net === 'lost') return
    if (this.net === 'slow') { this.queue.push(tx); return }
    this.land(tx)
  },
  confirm() { for (const tx of this.queue.splice(0)) this.land(tx) },
  land(tx: Tx) {
    if (this.seen.has(tx.id) || Date.now() > tx.until) return
    const p = this.purse(tx.wallet)
    const after = { sol: p.sol + BigInt(tx.sol), usdc: p.usdc + BigInt(tx.usdc) }
    const ok = after.sol >= 0n && after.usdc >= 0n
    this.seen.set(tx.id, { tx, ok })
    if (!ok) return
    this.money.set(tx.wallet, after)
    if (tx.step === 'pay') { const pack = shop.packs.get(tx.memo!.split(':')[0]!); if (pack) pack.paid = true }
  },
  landed(wallet: string, step: Tx['step'] = 'pay') { return [...this.seen.values()].filter((s) => s.ok && s.tx.wallet === wallet && s.tx.step === step).map((s) => s.tx) },
}

interface Pack { wallet: string; code: string; made: number; paid: boolean; card: string | null; refunded: boolean }
const PRICES: Record<string, number> = { pokemon_25: 25, pokemon_50: 50 }
const fresh = () => ({ prices: { ...PRICES }, epic: 0.01, soldOut: new Set<string>(), blocked: new Set<string>(), packs: new Map<string, Pack>(), faults: [] as { path: string; how: Fault }[], calls: [] as string[], wait: false, uncovered: false, hidesPayments: false, keyOk: true, opened: 0,
  hosts: new Set<string>(), refuses: null as null | { status: number; body: object }, hyper: null as null | { slot: number; label: string }, rarity: 'Uncommon', fakesRefund: false })
let shop = fresh()
const jup = { rate: 150, router: 'metis', steps: [] as number[], fee: 5_000, feePayer: null as string | null, empty: 0, calls: [] as URL[], status: 200 }

const answer = (body: unknown, status = 200) => Response.json(body, { status })
const perTier = (common: unknown, uncommon: unknown, rare: unknown, epic: unknown) => ({ common, uncommon, rare, epic })

function shopAnswers(url: URL, body: Record<string, string>): Response {
  const p = url.pathname
  if (p.startsWith('/api/machines/')) {
    const code = p.split('/').at(-1)!
    const price = shop.prices[code]
    if (!price) return answer({ error: 'Not found' }, 404)
    return answer({
      code, name: code === 'pokemon_25' ? 'Pokemon 25' : 'Pokemon 50', price, contains: 1, lowThreshold: 50, odds: perTier(0.8 - shop.epic + 0.01, 0.15, 0.04, shop.epic),
      tierRanges: perTier({ start: 10, end: 20 }, { start: 20, end: 50 }, { start: 50, end: 200 }, { start: 200, end: 1000 }), stock: perTier(500, 100, 50, 10),
    })
  }
  if (p === '/api/status') return answer({ machineStatus: 'running', gachas: Object.keys(shop.prices).map((code) => ({ code, isOpen: !shop.soldOut.has(code) })) })
  if (p === '/api/v1/machines') return shop.keyOk ? answer([]) : answer({ error: 'no' }, 401)
  if (p === '/api/generatePack') {
    if (shop.blocked.has(body.playerAddress!)) return answer({ error: 'Forbidden' }, 403)
    if (shop.refuses) return answer(shop.refuses.body, shop.refuses.status)
    if (shop.soldOut.has(body.packType!)) return answer({ error: 'Error', details: 'Machine is empty' }, 500)
    const memo = `memo-${String(++nextId).padStart(8, '0')}`
    const payMemo = `${memo}:open:v1:c${'a'.repeat(64)}`
    shop.packs.set(memo, { wallet: body.playerAddress!, code: body.packType!, made: Date.now(), paid: false, card: null, refunded: false })
    const tx: Tx = { id: `pay-${nextId}`, step: 'pay', wallet: body.playerAddress!, sol: '-5000', usdc: String(-shop.prices[body.packType!]! * 1e6), memo: payMemo, until: Date.now() + 90_000 }
    return answer({ memo, payMemo, transaction: encode(tx) })
  }
  if (p === '/api/submitTransaction') {
    world.send(body.signedTransaction!)
    return answer({ success: true, confirmationStatus: 'confirmed' })
  }
  const memo = body.memo ?? url.searchParams.get('memo')!
  const pack = shop.packs.get(memo)
  const refund = () => {
    if (!pack?.paid || pack.card || pack.refunded || Date.now() < pack.made + 130 * MINUTE) return
    pack.refunded = true
    if (shop.fakesRefund) return
    const back = world.refunds.get(pack.wallet)
    world.refunds.set(pack.wallet, { usdc: (back?.usdc ?? 0n) + BigInt(shop.prices[pack.code]! * 1e6), at: Date.now() })
    const purse = world.purse(pack.wallet)
    world.money.set(pack.wallet, { ...purse, usdc: purse.usdc + BigInt(shop.prices[pack.code]! * 1e6) })
  }
  if (p === '/api/pack/status') {
    refund()
    const paid = !!pack?.paid && !shop.hidesPayments
    return answer({ pack: pack ? { status: paid ? 'confirmed' : null, webhook_received: paid || null, refunded: pack.refunded, refund_transaction_signature: pack.refunded ? 'refund-1' : null } : null, send: pack?.card ? { nft_address: pack.card, status: 'confirmed', transaction_signature: 'send-1' } : null })
  }
  if (p === '/api/openPack') {
    if (!pack) return answer({ error: 'No spin transaction found for memo' }, 400)
    if (!pack.card) {
      if (Date.now() > pack.made + 120 * MINUTE) return answer({ error: 'No spin transaction found for memo' }, 400)
      if (!pack.paid || shop.wait) return answer({ success: true, code: 'WAITING_FOR_WEBHOOK', memo })
      if (shop.uncovered) return answer({ error: 'This machine is out of cards right now. Your pack was not opened and will be refunded.', code: 'PACK_NOT_COVERED' }, 409)
      pack.card = bs58.encode(nacl.randomBytes(32))
      shop.opened++
    }
    return answer({
      success: true, nft_address: pack.card, transactionSignature: 'send-1', points: 0, roll: 12345678, vrfProof: '0x00', insuredValue: 31.5, rarity: shop.rarity, hyperTier: shop.hyper,
      nftWon: { content: { metadata: { name: '1999 Test Card #4', attributes: [{ trait_type: 'Grading Company', value: 'PSA' }, { trait_type: 'The Grade', value: 9 }] } } },
    })
  }
  return answer({ error: `unknown path ${p}` }, 404)
}

function jupiterAnswers(url: URL, body: Record<string, string>): Response {
  jup.calls.push(url)
  if (url.pathname === '/swap/v2/execute') {
    world.send(body.signedTransaction!)
    const { id } = decode(body.signedTransaction!)
    const seen = world.seen.get(id)
    return answer(seen?.ok ? { status: 'Success', signature: id, code: 0, totalOutputAmount: seen.tx.usdc } : { status: 'Failed', signature: id, code: -1000, error: 'not landed' })
  }
  if (jup.status !== 200) return answer({ error: 'no' }, jup.status)
  const q = url.searchParams
  const amount = BigInt(q.get('amount')!)
  const out = BigInt(Math.floor((Number(amount) / 1e9) * jup.rate * 1e6 * (jup.steps.shift() ?? 1)))
  const router = (q.get('excludeRouters') ?? '').includes(jup.router) ? 'okx' : jup.router
  const tx: Tx = { id: `swap-${++nextId}`, step: 'swap', wallet: q.get('taker')!, sol: String(-amount - BigInt(jup.fee)), usdc: String(out), memo: router, until: Date.now() + 90_000 }
  return answer({
    inputMint: q.get('inputMint'), outputMint: q.get('outputMint'), swapMode: 'ExactIn', inAmount: String(amount), outAmount: String(out), otherAmountThreshold: String(out), router,
    transaction: jup.empty ? '' : encode(tx), errorCode: jup.empty || undefined, requestId: `r-${nextId}`, signatureFeeLamports: jup.fee, signatureFeePayer: jup.feePayer, prioritizationFeeLamports: 0, rentFeeLamports: 0, lastValidBlockHeight: '100',
  })
}

vi.stubGlobal('fetch', async (input: string, init?: RequestInit): Promise<Response> => {
  const url = new URL(input)
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, string> : {}
  const host = url.origin
  // SOL price sources.
  if (host === 'https://api.coinbase.com') return answer({ data: { amount: '150' } })
  if (host === 'https://api.kraken.com') return answer({ result: { SOLUSD: { c: ['150'] } } })
  shop.hosts.add(host)
  const seller = host === (process.env.CHAIN_MODE === 'devnet' ? TEST_SHOP : SHOP)
  if (!seller && host !== 'https://api.jup.ag') throw new Error(`The test must not reach ${host}`)
  const where = seller ? url.pathname : `/jup${url.pathname}`
  shop.calls.push(where)
  world.log.push(where)
  const at = shop.faults.findIndex((f) => where.startsWith(f.path))
  const how = at < 0 ? null : shop.faults.splice(at, 1)[0]!.how
  if (how === 'request') throw new TypeError('fetch failed')
  if (how === 'down') return answer({ error: 'down' }, 500)
  const out = seller ? shopAnswers(url, body) : jupiterAnswers(url, body)
  if (how === 'answer') throw new TypeError('socket closed')
  if (how === 'hang') return new Promise(() => {})
  return out
})

// The pretend chain keeps its intents with the real functions of chain/foreign.ts, so a change there shows up here.
vi.mock('../src/lib/server/chain/meteora', async (original) => ({ ...(await original<object>()), meteoraAdapter: () => fakeChain() }))
async function fakeChain(): Promise<FullAdapter> {
  const f = await import('../src/lib/server/chain/foreign')
  const { ChainError } = await import('../src/lib/server/chain/intents')
  const up = () => { if (world.rpcDown) throw new Error('RPC is down') }
  const foreignState: FullAdapter['foreignState'] = async (id, hint) => {
    const i = f.foreignIntent(id)
    world.log.push(`chain ${id}`)
    if (i.status === 'done' || i.data.final) return f.savedState(i)
    up()
    const tx = decode(i.data.transaction!)
    const seen = world.rpcLies ? undefined : world.seen.get(tx.id)
    if (seen && (i.data.step === 'pay' || i.data.txid || hint === tx.id)) return f.finish(id, seen.ok ? 'landed' : 'failed', { txid: tx.id, moved: { sol: BigInt(tx.sol), usdc: BigInt(tx.usdc) } })
    if (Date.now() > tx.until + 30_000) return f.finish(id, 'expired')
    if (i.data.signed && i.data.step === 'pay' && !world.rpcLies) world.send(i.data.signed)
    return f.savedState(f.foreignIntent(id))
  }
  return {
    mode: 'mainnet',
    solUsd: async () => 150,
    quoteBalance: async (w: string) => { up(); return (world.oldBalance?.get(w) ?? world.purse(w)).sol },
    usdcBalance: async (w: string) => { up(); return (world.oldBalance?.get(w) ?? world.purse(w)).usdc },
    cards: async (w: string) => { up(); return { cards: world.cards.get(w) ?? [], complete: world.index } },
    gotCard: async () => { up(); return world.arrives },
    received: async (w: string, signature: string) => { up(); return signature === 'refund-1' ? world.refunds.get(w) ?? { usdc: 0n, at: Date.now() } : null },
    estimateSwap: async (need: bigint) => f.swapEstimate(need, 150, 2_000_000n),
    async prepareForeign(r: Parameters<FullAdapter['prepareForeign']>[0]) {
      f.assertPromise(r)
      up()
      const tx = decode(r.transaction!)
      await f.settleEarlier(r, tx.id, foreignState)
      const p = r.promise
      if (tx.wallet !== r.wallet || tx.step !== p.step) throw new ChainError('unsafe', 'made for somebody else')
      if (p.step === 'pay' && (BigInt(tx.usdc) !== -p.usdc || tx.memo !== p.memo)) throw new ChainError('unsafe', 'wrong amount')
      if (p.step === 'swap' && tx.memo === 'dflow') throw new ChainError('unknown', 'We stopped this before it reached your wallet: a kind of swap we cannot check.')
      if (p.step === 'swap' && (-BigInt(tx.sol) > p.solMax || BigInt(tx.usdc) < p.usdcMin)) throw new ChainError('unsafe', 'wrong swap')
      return { signable: { kind: 'sign' as const, base64: r.transaction!, intent: f.keepForeign(r, { transaction: r.transaction!, digest: tx.id, txid: p.step === 'pay' && !world.hidesIds ? tx.id : null }) }, moves: { sol: BigInt(tx.sol), usdc: BigInt(tx.usdc) } }
    },
    async acceptForeign(id: string, given: string) {
      const i = f.foreignIntent(id)
      if (i.data.signed) return f.savedState(i)
      if (world.dies === 'before') return new Promise(() => {})
      const { signed, ...rest } = decode(given)
      if (!signed || encode(rest) !== i.data.transaction) throw new ChainError('changed', 'Your wallet changed something, so nothing was sent.')
      const s = f.keepSignature(id, given, i.data.txid ?? null)
      if (world.dies === 'after') return new Promise(() => {})
      if (world.dies === 'trips') throw new Error('out of memory')
      return s
    },
    foreignState,
  } as unknown as FullAdapter
}

// ---- One server process --------------------------------------------------------------

/** Loads the whole server again. Two of these share the database and nothing else, like the web server and the worker. */
async function boot(vars: Record<string, string> = LIVE) {
  for (const k of [...Object.keys(LIVE), 'BLOCKED_COUNTRIES', 'ADMIN_WALLETS']) delete process.env[k]
  Object.assign(process.env, vars)
  delete g.__coinopLocks
  delete g.__coinopOrders
  vi.resetModules()
  const [plugins, orders, settings, db, chain, packs, auth, packOrders] = await Promise.all([
    import('../src/lib/server/plugins'), import('../src/lib/server/plugins/orders'), import('../src/lib/server/plugins/settings'), import('../src/lib/server/db'),
    import('../src/lib/server/chain'), import('../src/lib/server/plugins/packs'), import('../src/lib/server/auth'), import('../src/lib/server/plugins/collector-crypt'),
  ])
  // Binds the chain to this copy of the modules.
  await chain.chain().cards(bs58.encode(new Uint8Array(32).fill(9)))
  return { plugins, orders, settings, db, chain, packs, auth, packOrders }
}
type Server = Awaited<ReturnType<typeof boot>>

vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 22, 12) })
vi.spyOn(console, 'error').mockImplementation(() => {})
vi.spyOn(console, 'warn').mockImplementation(() => {})
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

const web = await boot()
const worker = await boot()

const PACKS: Plugins = { jupiter: {}, 'collector-crypt': { idea: '', packs: ['pokemon_25', 'pokemon_50'] } }
const PLACES: Manifest['packs'] = [{ id: 'stand', place: 'menu', title: 'Card stand', line: 'Open a pack of collectible cards.' }, { id: 'vault', place: 'shop', title: 'Vault', line: '' }]
/** Puts a version live that offers packs at these places, the way a build does. */
function goLive(s: Server, id: string, n: number, packs: unknown) {
  const dir = path.join(DATA, 'games', id, `v${n}`)
  mkdirSync(dir, { recursive: true })
  const manifest = JSON.parse(readFileSync(path.join(import.meta.dirname, '../games/templates/runner/manifest.json'), 'utf8')) as object
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...manifest, packs }))
  s.db.run('UPDATE games SET version_n = ? WHERE id = ?', n, id)
}
function addGame(s: Server, slug: string, plugins: Plugins = PACKS, creator = 'creator') {
  s.db.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at) VALUES(?,?,'live','p','runner','claude','Moss Run','MOSS','A forest run.','/x.png','{}',?,'t',1,?)`, slug, slug, creator, Date.now())
  s.settings.savePlugins(slug, plugins)
  goLive(s, slug, 1, PLACES)
  return s.db.get<import('../src/lib/server/db').GameRow>('SELECT * FROM games WHERE id = ?', slug)!
}
const game = addGame(web, 'moss-run')
const plain = addGame(web, 'no-swap', { 'collector-crypt': PACKS['collector-crypt']! })

const sol = (n: number) => BigInt(Math.round(n * 1e9))
const usdc = (n: number) => BigInt(Math.round(n * 1e6))
function player(money: { sol?: number; usdc?: number } = {}, agreed = true) {
  const wallet = bs58.encode(nacl.sign.keyPair().publicKey)
  world.money.set(wallet, { sol: sol(money.sol ?? 1), usdc: usdc(money.usdc ?? 0) })
  if (agreed) web.orders.agree(wallet, 'collector-crypt', 'DE')
  return wallet
}
const signIt = (s: Signable) => { if (s.kind !== 'sign') throw new Error('expected something to sign'); return encode({ ...decode(s.base64), pad: undefined, signed: true }) }
const openSpot = (w: string, spot = 'stand', { s = web, row = game, country = 'DE' as string | null, pack = undefined as string | undefined } = {}) => s.plugins.openSpot(row, w, spot, country, pack)
const prepare = (w: string, o: { id: string }, step: 'swap' | 'pay', s = web, country: string | null = 'DE') => s.plugins.prepareOrder(o.id, w, step, country)
const hand = (w: string, o: { id: string }, x: Signable, s = web, country: string | null = 'DE') => s.plugins.orderSigned(o.id, w, x.intent, signIt(x), country)
const pay = async (w: string, o: { id: string }, s = web) => hand(w, o, await prepare(w, o, 'pay', s), s)
const swap = async (w: string, o: { id: string }, s = web) => hand(w, o, await prepare(w, o, 'swap', s), s)
const look = (w: string, o: { id: string }, s = web) => s.plugins.lookAtOrder(o.id, w)
const failure = async (work: Promise<unknown>) => {
  try { await work } catch (e) { return e as Error & { code: string; status: number } }
  throw new Error('expected a failure')
}
const rowOf = (id: string) => web.orders.order(id)

/** What must be true whatever happened: every payment that arrived has exactly one order that is not over without a result. */
function nothingLost(wallet?: string) {
  for (const { tx } of [...world.seen.values()].filter((s) => s.ok && s.tx.step === 'pay' && (!wallet || s.tx.wallet === wallet))) {
    const memo = tx.memo!.split(':')[0]!
    const rows = web.db.all<{ status: string }>('SELECT status FROM plugin_orders WHERE memo = ?', memo)
    expect(rows, `orders for ${memo}`).toHaveLength(1)
    expect(['paying', 'paid', 'opened', 'refund_due', 'refunded']).toContain(rows[0]!.status)
  }
}

beforeEach(() => {
  // Every test starts with new limits and prices.
  later(HOUR)
  shop = Object.assign(fresh(), { packs: shop.packs })
  Object.assign(world, { net: 'fast', rpcDown: false, rpcLies: false, oldBalance: null, dies: null, arrives: true, index: true, hidesIds: false, log: [] })
  Object.assign(jup, { rate: 150, router: 'metis', steps: [], fee: 5_000, feePayer: null, empty: 0, calls: [], status: 200 })
  for (const s of [web, worker]) s.packs.forgetMachines()
})
afterEach(() => nothingLost())
afterAll(() => {
  web.db.db().close()
  rmSync(DATA, { recursive: true, force: true, maxRetries: 5 })
})

// ---- The normal way ---------------------------------------------------------------------

describe('a pack', () => {
  test('is paid with swapped SOL and opened, and everything is on record', async () => {
    const w = player({ sol: 1 })
    const o = await openSpot(w)
    expect(o).toMatchObject({ status: 'quoted', mode: 'live', pack: { name: 'Pokemon 25', usdc: '25000000' }, card: null, ask: null, today: { packsLeft: 3, usdcLeft: '100000000' }, links: { pack: null, card: null, proof: null } })
    expect(o.pack.odds.map((x) => [x.tier, x.chance])).toEqual([['Common', 0.8], ['Uncommon', 0.15], ['Rare', 0.04], ['Epic', 0.01]])
    // 25 / 150 plus half a percent, fees and rent, plus two percent.
    expect(Number(o.swap!.solMax) / 1e9).toBeCloseTo((25 / 150 * 1.005 + 0.002) * 1.02, 4)
    expect(o.swap!.usdcMin).toBe('25000000')

    const swapped = await swap(w, o)
    expect(swapped).toMatchObject({ id: o.id, status: 'quoted', swap: null, note: 'Your USDC is in your wallet.' })
    expect(BigInt(swapped.have.usdc)).toBeGreaterThanOrEqual(25_000_000n)
    const spent = sol(1) - world.purse(w).sol
    expect(spent).toBeLessThanOrEqual(BigInt(o.swap!.solMax))

    const done = await pay(w, swapped)
    expect(done).toMatchObject({ id: o.id, status: 'opened', note: null, card: { name: '1999 Test Card #4', grade: 'PSA 9', valueUsd: 31.5, tier: 'Uncommon', rarity: 'Uncommon' } })
    expect(done.links.card).toBe(`https://collectorcrypt.com/assets/solana/${done.card!.mint}`)
    expect(done.links.proof).toBe(`${SHOP}/verify/${rowOf(o.id).memo}`)
    expect(done.card!.image).toBe(`https://nft.collectorcrypt.com/front/${done.card!.mint}?width=512`)
    expect(world.landed(w)).toHaveLength(1)
    expect(rowOf(o.id)).toMatchObject({ country: 'DE', shown: { pack: { odds: o.pack.odds } }, result: { pay: { signature: world.landed(w)[0]!.id }, swap: { signature: world.landed(w, 'swap')[0]!.id }, cardSignature: 'send-1' } })
    expect((await look(w, o)).today).toEqual({ packsLeft: 2, usdcLeft: '75000000' })
  })

  test('needs no swap when the USDC is there', async () => {
    const w = player({ usdc: 30 })
    const o = await openSpot(w)
    expect(o).toMatchObject({ swap: null, note: null })
    expect((await failure(prepare(w, o, 'swap'))).code).toBe('no_swap_needed')
    expect((await pay(w, o)).status).toBe('opened')
    expect(jup.calls).toHaveLength(0)
  })

  test('says how much is missing, and sends nothing', async () => {
    const poor = player({ sol: 0.05 })
    const o = await openSpot(poor)
    // Needs solMax plus the 0.01 SOL that stay.
    const missing = Math.ceil((Number(o.swap!.solMax) / 1e9 + 0.01 - 0.05) * 1000) / 1000
    expect(o.note).toBe(`You need ${missing} more SOL. 0.01 SOL stays in your wallet for fees.`)
    expect(await failure(prepare(poor, o, 'swap'))).toMatchObject({ code: 'low_sol', message: o.note })
    // The creator never has to switch the swap on. It is there wherever it works.
    const rich = player({ sol: 5, usdc: 3.5 })
    const s = await boot({ ...LIVE, JUPITER_APPROVAL: '' })
    const without = await openSpot(rich, 'stand', { s, row: plain })
    expect(without).toMatchObject({ swap: null, note: 'You need 21.5 more USDC in this wallet.' })
    expect(await failure(prepare(rich, without, 'pay', s))).toMatchObject({ code: 'low_usdc' })
    await boot()
    expect((await openSpot(player({ sol: 5, usdc: 3.5 }), 'stand', { row: plain })).swap).toMatchObject({ usdcMin: '21500000' })
    expect(shop.calls).not.toContain('/api/generatePack')
    // The SOL arrives while the sheet is open.
    world.money.set(poor, { sol: sol(2), usdc: 0n })
    later(6_000)
    expect((await look(poor, o)).note).toBeNull()
  })
})

describe('the swap', () => {
  test('asks for more until enough is guaranteed, three times at most', async () => {
    const w = player()
    const o = await openSpot(w)
    jup.steps = [0.98, 0.97]
    expect((await swap(w, o)).status).toBe('quoted')
    expect(world.purse(w).usdc).toBeGreaterThanOrEqual(usdc(25))
    expect(jup.calls.filter((c) => c.pathname.endsWith('/order'))).toHaveLength(3)

    const w2 = player()
    const o2 = await openSpot(w2)
    later(20_000)
    jup.steps = [0.99, 0.98, 0.97]
    expect((await failure(prepare(w2, o2, 'swap'))).code).toBe('no_swap')
    expect(world.landed(w2, 'swap')).toHaveLength(0)
  })

  test('that would cost more than the page said is offered again with the new number', async () => {
    const w = player({ sol: 2 })
    const o = await openSpot(w)
    jup.rate = 144
    const e = await failure(prepare(w, o, 'swap')) as unknown as { code: string; order: { id: string; shown: { swap: { solMax: string } } } }
    expect(e.code).toBe('changed')
    expect(e.order.id).toBe(o.id)
    expect(BigInt(e.order.shown.swap.solMax)).toBeGreaterThan(BigInt(o.swap!.solMax))
    later(20_000)
    const again = await look(w, o)
    expect((await swap(w, again)).note).toBe('Your USDC is in your wallet.')
  })

  test('is not offered far below the market price', async () => {
    const w = player({ sol: 2 })
    const o = await openSpot(w)
    jup.rate = 130
    expect((await failure(prepare(w, o, 'swap'))).code).toBe('no_swap')
  })

  test('counts only the fees this player pays', async () => {
    const w = player({ sol: 2 })
    const o = await openSpot(w)
    Object.assign(jup, { feePayer: 'somebody else' })
    expect((await prepare(w, o, 'swap')).kind).toBe('sign')
    later(16_000)
    Object.assign(jup, { fee: 50_000_000, feePayer: null })
    expect((await failure(prepare(w, o, 'swap'))).code).toBe('changed')
  })

  test('takes another router when this one cannot be checked', async () => {
    const w = player()
    const o = await openSpot(w)
    jup.router = 'dflow'
    expect((await swap(w, o)).status).toBe('quoted')
    expect(jup.calls.map((c) => c.searchParams.get('excludeRouters'))).toContain('dflow')
    expect(world.landed(w, 'swap')).toHaveLength(1)
  })

  test('is not offered when Jupiter has none, and wrong keys are our problem', async () => {
    const w = player()
    const o = await openSpot(w)
    jup.empty = 3
    expect((await failure(prepare(w, o, 'swap'))).code).toBe('no_swap')
    jup.empty = 1
    expect((await failure(prepare(w, o, 'swap'))).code).toBe('low_sol')
    Object.assign(jup, { empty: 0, status: 401 })
    expect((await failure(prepare(w, o, 'swap'))).message).toContain('refused this site')
    jup.status = 429
    expect((await failure(prepare(w, o, 'swap'))).code).toBe('busy')
  })

  test.each<Fault>(['request', 'answer', 'down'])('survives a lost %s: the same bytes go out again and it runs once', async (how) => {
    const w = player()
    const o = await openSpot(w)
    shop.faults.push({ path: '/jup/swap/v2/execute', how })
    let now = await swap(w, o)
    if (how !== 'answer') {
      expect(now).toMatchObject({ status: 'swapping', note: 'Still confirming the swap. You do not need to do anything.' })
      expect((await failure(prepare(w, o, 'swap'))).code).toBe('waiting')
      expect((await failure(prepare(w, o, 'pay'))).code).toBe('waiting')
      later(4_000)
      now = await look(w, o)
    }
    expect(now.status).toBe('quoted')
    expect(world.landed(w, 'swap')).toHaveLength(1)
    expect((await pay(w, o)).status).toBe('opened')
  })

  test('that never arrives goes back to the start, and the next one works', async () => {
    const w = player()
    const o = await openSpot(w)
    world.net = 'lost'
    expect((await swap(w, o)).status).toBe('swapping')
    later(100_000)
    expect((await look(w, o)).status).toBe('swapping')
    later(30_000)
    expect(await look(w, o)).toMatchObject({ status: 'quoted', note: 'The swap did not go through. No SOL was swapped.' })
    world.net = 'fast'
    later(6_000)
    expect((await swap(w, await look(w, o))).note).toBe('Your USDC is in your wallet.')
    expect(world.landed(w, 'swap')).toHaveLength(1)
  })

  test('that arrived while our node still shows the old balance is not offered twice', async () => {
    const w = player()
    const o = await openSpot(w)
    world.oldBalance = new Map([[w, { ...world.purse(w) }]])
    expect((await swap(w, o)).status).toBe('swapping')
    later(5_000)
    expect((await look(w, o)).status).toBe('swapping')
    expect((await failure(prepare(w, o, 'swap'))).code).toBe('waiting')
    world.oldBalance = null
    later(5_000)
    expect((await look(w, o)).status).toBe('quoted')
    expect(world.landed(w, 'swap')).toHaveLength(1)
  })

  test('nobody can say anything about does not lock the wallet for ever', async () => {
    const w = player()
    const o = await openSpot(w)
    world.net = 'lost'
    await swap(w, o)
    world.rpcDown = true
    later(5 * MINUTE)
    expect((await look(w, o)).status).toBe('swapping')
    world.rpcDown = false
    later(6 * MINUTE)
    expect((await look(w, o)).status).toBe('quoted')
  })
})

// ---- Prices, stock, wallets ----------------------------------------------------------------

describe('before money moves', () => {
  test.each([['price', () => { shop.prices.pokemon_25 = 27 }], ['odds', () => { shop.epic = 0.005 }]])('a changed %s stops the payment and shows the new numbers', async (_, change) => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    change()
    const e = await failure(prepare(w, o, 'pay')) as unknown as { code: string; order: { id: string } }
    expect(e.code).toBe('changed')
    expect(e.order.id).not.toBe(o.id)
    // The old address leads to the new order, also in another tab. The old numbers can never be paid.
    const now = await look(w, o)
    expect(now.id).toBe(e.order.id)
    expect(now.pack).not.toEqual(o.pack)
    expect((await failure(prepare(w, o, 'pay'))).code).toBe('changed')
    expect((await pay(w, now)).status).toBe('opened')
    expect(-Number(world.landed(w)[0]!.usdc) / 1e6).toBe(shop.prices.pokemon_25)
  })

  test('a transaction prepared at the old price cannot be handed in after the change', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const old = await prepare(w, o, 'pay')
    shop.prices.pokemon_25 = 27
    later(16_000)
    await failure(prepare(w, o, 'pay'))
    expect((await failure(hand(w, o, old))).code).toBe('closed')
    expect(world.landed(w)).toHaveLength(0)
  })

  test('sold out is found before the swap, and another pack can be picked', async () => {
    const w = player({ sol: 3 })
    const o = await openSpot(w)
    shop.soldOut.add('pokemon_25')
    expect((await failure(prepare(w, o, 'swap'))).message).toBe('This pack is sold out right now. Nothing was sent. Pick another one or come back later.')
    expect(jup.calls).toHaveLength(0)
    later(6_000)
    expect((await failure(openSpot(w))).code).toBe('sold_out')
    const other = await openSpot(w, 'stand', { pack: 'pokemon_50' })
    expect(other.pack.usdc).toBe('50000000')
    expect((await failure(openSpot(w, 'stand', { pack: 'pokemon_9000' }))).code).toBe('no_pack')
    expect((await look(w, o)).status).toBe('closed')
  })

  test('sold out after the swap: the USDC stays, and the next try skips the swap', async () => {
    const w = player()
    const o = await openSpot(w)
    await swap(w, o)
    shop.soldOut.add('pokemon_25')
    expect((await failure(prepare(w, o, 'pay'))).message).toBe('This pack is sold out right now. Nothing was sent. Your USDC is in your wallet. Pick another one or come back later.')
    shop.soldOut.clear()
    later(MINUTE)
    const back = await openSpot(w)
    expect(back).toMatchObject({ id: o.id, swap: null })
    expect((await pay(w, back)).status).toBe('opened')
    expect(world.landed(w, 'swap')).toHaveLength(1)
  })

  test('a wallet the seller refuses is found before any SOL moves', async () => {
    const w = player()
    shop.blocked.add(w)
    const o = await openSpot(w)
    expect(await failure(prepare(w, o, 'swap'))).toMatchObject({ code: 'wallet_refused', status: 409 })
    expect(jup.calls).toHaveLength(0)
  })

  test('a silent seller or chain means try again, never a guess', async () => {
    const w = player({ usdc: 60 })
    shop.faults.push({ path: '/api/machines', how: 'down' })
    expect((await failure(openSpot(w))).code).toBe('no_answer')
    const o = await openSpot(w)
    shop.faults.push({ path: '/api/generatePack', how: 'answer' })
    expect((await failure(prepare(w, o, 'pay'))).code).toBe('no_answer')
    world.rpcDown = true
    expect((await failure(prepare(w, o, 'pay'))).code).toBe('balance_unavailable')
    world.rpcDown = false
    expect((await pay(w, o)).status).toBe('opened')
  })
})

// ---- One payment -----------------------------------------------------------------------------

describe('one pack is paid once', () => {
  test('with a double click on the button and on the wallet', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const [a, b] = await Promise.all([prepare(w, o, 'pay'), prepare(w, o, 'pay')])
    expect(b).toEqual(a)
    const ends = await Promise.all([hand(w, o, a), hand(w, o, b), hand(w, o, a)])
    expect(ends.map((e) => e.status)).toEqual(['opened', 'opened', 'opened'])
    expect(world.landed(w)).toHaveLength(1)
    expect(shop.opened).toBe(1)
    // The same answer again, a day later.
    later(25 * HOUR)
    expect((await hand(w, o, a)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })

  test('with two tabs', async () => {
    const w = player({ usdc: 60 })
    const [one, two] = await Promise.all([openSpot(w), openSpot(w, 'stand', { s: worker })])
    expect(two.id).toBe(one.id)
    const first = await prepare(w, one, 'pay')
    later(20_000)
    const second = await prepare(w, two, 'pay', worker)
    expect(second.intent).not.toBe(first.intent)
    // Only the latest counts. Both at once, from two processes.
    const ends = await Promise.allSettled([hand(w, one, first), hand(w, two, second, worker)])
    expect(ends[0]).toMatchObject({ status: 'rejected' })
    expect((await look(w, one)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
    expect((await failure(prepare(w, one, 'pay'))).code).toBe('closed')
  })

  test('when another game or spot is opened meanwhile', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const other = await openSpot(w, 'vault', { row: plain })
    expect(other.id).not.toBe(o.id)
    expect((await look(w, o)).status).toBe('closed')
    world.net = 'slow'
    expect((await pay(w, other)).status).toBe('paying')
    // From now on every spot leads back to the one that is being paid, even from a blocked country.
    expect(await openSpot(w, 'stand', { country: 'US' })).toMatchObject({ id: other.id, status: 'paying', note: 'Still confirming. Do not pay again.' })
    expect((await failure(prepare(w, other, 'pay'))).message).toBe('Still confirming. Do not pay again.')
    expect((await web.plugins.closeOrder(other.id, w)).status).toBe('paying')
    // The same at the last moment, when the payment started while the new spot was being looked up.
    const { game_id: gameId, spot_id, shown } = rowOf(o.id)
    expect(web.orders.startOrder({ plugin: 'collector-crypt', gameId, spotId: spot_id, wallet: w, mode: 'live', country: 'DE', shown }).id).toBe(other.id)
    world.confirm()
    later(2_000)
    expect((await look(w, other)).status).toBe('opened')
  })

  test('when the worker and the page work at the same moment', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    shop.faults.push({ path: '/api/submitTransaction', how: 'answer' }, { path: '/api/openPack', how: 'answer' })
    await Promise.all([hand(w, o, x), worker.plugins.sweepOrders(), look(w, o), worker.plugins.sweepOrders(), look(w, o, worker)])
    later(1_500)
    await Promise.all([look(w, o), worker.plugins.sweepOrders()])
    expect((await look(w, o)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
    expect(shop.opened).toBe(1)
  })

  test.each<Fault>(['request', 'answer', 'down'])('when the payment meets a lost %s', async (how) => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    shop.faults.push({ path: '/api/submitTransaction', how })
    expect((await pay(w, o)).status).toMatch(/opened|paying/)
    later(6_000)
    expect((await look(w, o)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })

  test('when the wallet changed something, and it can be signed again', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    if (x.kind !== 'sign') throw new Error()
    const wrong = encode({ ...decode(x.base64), pad: undefined, usdc: '-99000000', signed: true })
    expect((await failure(web.plugins.orderSigned(o.id, w, x.intent, wrong, 'DE'))).code).toBe('changed')
    expect(await look(w, o)).toMatchObject({ status: 'quoted', card: null })
    expect(rowOf(o.id)).toMatchObject({ memo: null, deadline_at: null })
    expect((await hand(w, o, x)).status).toBe('opened')
  })

  test('when it was signed too late: nothing is sent', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    later(3 * MINUTE)
    expect(await failure(hand(w, o, x))).toMatchObject({ code: 'too_slow', message: 'That took too long, so nothing was sent. Press the button again.' })
    // The same after the worker has written it off.
    later(MINUTE)
    await worker.plugins.sweepOrders()
    expect((await failure(hand(w, o, x))).code).toBe('too_slow')
    expect((await pay(w, o)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })
})

// ---- Slow, lost and late payments --------------------------------------------------------------

describe('a payment on its way', () => {
  test('that never arrives frees the order only when chain and seller both say so', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    world.net = 'lost'
    expect((await pay(w, o)).status).toBe('paying')
    later(MINUTE)
    expect((await look(w, o)).status).toBe('paying')
    // The chain says no, the seller says nothing.
    later(70_000)
    shop.faults.push({ path: '/api/pack/status', how: 'down' })
    expect((await look(w, o)).status).toBe('paying')
    expect((await failure(prepare(w, o, 'pay'))).code).toBe('waiting')
    later(2_000)
    expect(await look(w, o)).toMatchObject({ status: 'quoted', note: 'The payment did not go through. Nothing was paid.', today: { packsLeft: 3 } })
    world.net = 'fast'
    expect((await pay(w, o)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })

  test('stays locked while our node is down, however long', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    world.net = 'lost'
    const x = await prepare(w, o, 'pay')
    world.rpcDown = true
    expect((await hand(w, o, x)).status).toBe('paying')
    later(3 * HOUR)
    await worker.plugins.sweepOrders()
    expect((await look(w, o)).status).toBe('paying')
    world.rpcDown = false
    later(2_000)
    expect((await look(w, o)).status).toBe('quoted')
  })

  test('that the chain refuses costs only the fee', async () => {
    const w = player({ usdc: 25 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    // The USDC went somewhere else in the meantime.
    world.money.set(w, { sol: sol(1), usdc: 0n })
    expect(await hand(w, o, x)).toMatchObject({ status: 'quoted', note: 'The payment did not go through. Only the network fee was taken.' })
    expect(world.landed(w)).toHaveLength(0)
  })

  test('that both sources missed is found before the player can pay again', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    Object.assign(world, { net: 'fast', rpcLies: true })
    shop.hidesPayments = true
    shop.wait = true
    expect((await pay(w, o)).status).toBe('paying')
    later(3 * MINUTE)
    // Chain and seller are both wrong for a moment.
    expect((await look(w, o)).status).toBe('quoted')
    // No answer from the seller is not a no.
    shop.faults.push({ path: '/api/pack/status', how: 'request' })
    expect(await failure(prepare(w, o, 'pay'))).toMatchObject({ code: 'unsure', status: 503 })
    shop.hidesPayments = false
    shop.wait = false
    expect(await failure(prepare(w, o, 'pay'))).toMatchObject({ code: 'paid' })
    later(1_500)
    expect((await look(w, o)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })

  test('that arrives between the second wallet window and its signature stops the second payment', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    world.rpcLies = true
    shop.hidesPayments = true
    await pay(w, o)
    later(3 * MINUTE)
    await look(w, o)
    const second = await prepare(w, o, 'pay')
    shop.hidesPayments = false
    expect((await failure(hand(w, o, second))).code).toBe('paid')
    expect(world.landed(w)).toHaveLength(1)
    later(1_500)
    expect((await look(w, o)).status).toBe('opened')
  })

  test('that arrives after its order was closed is watched and opened by the worker', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    world.rpcLies = true
    shop.hidesPayments = true
    await pay(w, o)
    later(3 * MINUTE)
    await look(w, o)
    const other = await openSpot(w, 'vault')
    expect(rowOf(o.id).status).toBe('closed')
    shop.hidesPayments = false
    later(4 * MINUTE)
    await worker.plugins.sweepOrders()
    later(20_000)
    await worker.plugins.sweepOrders()
    // It did not push out the order that is open now.
    expect(rowOf(o.id)).toMatchObject({ status: 'opened' })
    expect(rowOf(other.id).status).toBe('quoted')
    expect(web.plugins.myOrders(w).map((x) => x.id)).toContain(o.id)
  })

  test('that arrives when a second one is already under way gets a record of its own', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    world.rpcLies = true
    shop.hidesPayments = true
    await pay(w, o)
    later(3 * MINUTE)
    await look(w, o)
    // Both sources are still wrong, so the second payment goes out. Neither pack may be lost.
    world.rpcLies = false
    world.net = 'slow'
    await pay(w, o)
    shop.hidesPayments = false
    later(30_000)
    world.confirm()
    later(4 * MINUTE)
    await worker.plugins.sweepOrders()
    for (let i = 0; i < 4; i++) { later(16_000); await worker.plugins.sweepOrders() }
    const mine = web.db.all<{ status: string }>('SELECT status FROM plugin_orders WHERE wallet = ? AND memo IS NOT NULL', w)
    expect(mine.map((m) => m.status)).toEqual(['opened', 'opened'])
  })
})

// ---- Crashes -------------------------------------------------------------------------------------

describe('the server stops', () => {
  test('before the signature was stored: nothing was sent, and the page can hand it in again', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    world.dies = 'before'
    void hand(w, o, x)
    await vi.waitFor(() => expect(rowOf(o.id).status).toBe('paying'))
    world.dies = null
    // Another process now. The page's retry finishes it.
    expect((await hand(w, o, x, worker)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })

  test('before the signature was stored, and the tab is gone too', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    world.dies = 'before'
    void hand(w, o, x)
    await vi.waitFor(() => expect(rowOf(o.id).status).toBe('paying'))
    world.dies = null
    later(16_000)
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id).status).toBe('paying')
    later(16_000)
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id)).toMatchObject({ status: 'quoted', memo: null, error: 'That did not reach us. Nothing was sent. Press the button again.' })
    expect(world.landed(w)).toHaveLength(0)
    expect((await pay(w, o, worker)).status).toBe('opened')
  })

  test.each(['swap', 'pay'] as const)('after the %s was signed: the worker sends it and goes on', async (step) => {
    const w = player(step === 'pay' ? { usdc: 60 } : { sol: 1 })
    const o = await openSpot(w)
    const x = await prepare(w, o, step)
    world.dies = 'after'
    void hand(w, o, x)
    await vi.waitFor(() => expect(web.db.get(`SELECT 1 FROM intents WHERE id = ? AND json_extract(data, '$.signed') IS NOT NULL`, x.intent)).toBeDefined())
    world.dies = null
    expect(world.landed(w, step)).toHaveLength(0)
    await worker.plugins.sweepOrders()
    expect(world.landed(w, step)).toHaveLength(1)
    expect((await look(w, o, worker)).status).toBe(step === 'pay' ? 'opened' : 'quoted')
  })

  test.each(['/api/submitTransaction', '/api/openPack'])('while %s hangs: another process finishes without a second payment', async (path) => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    shop.faults.push({ path, how: 'hang' })
    void hand(w, o, x)
    await vi.waitFor(() => expect(shop.calls).toContain(path))
    later(6_000)
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
    expect(shop.opened).toBe(1)
  })

  test('after a signature was stored for an order that does not know it', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    // What is left when a process sleeps for a minute between two steps.
    web.db.run(`UPDATE intents SET data = json_set(data, '$.signed', ?) WHERE id = ?`, signIt(x), x.intent)
    later(20_000)
    expect((await failure(prepare(w, o, 'pay', worker))).code).toBe('waiting')
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })

  test('right after storing the signature with an error: the order stays locked and the payment goes on', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    world.dies = 'trips'
    expect((await failure(hand(w, o, x))).message).toBe('out of memory')
    world.dies = null
    expect(rowOf(o.id).status).toBe('paying')
    // The page saw a 500 and hands it in again.
    expect((await hand(w, o, x)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })

  test('a wallet that sends on its own instead of only signing is still served', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    world.send(signIt(x))
    later(20_000)
    expect((await failure(prepare(w, o, 'pay'))).message).toContain('Do not pay again.')
    await worker.plugins.sweepOrders()
    expect((await look(w, o)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })

  test('even when that player closes the tab and never comes back', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    world.send(signIt(await prepare(w, o, 'pay')))
    later(4 * MINUTE)
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id).status).toBe('opened')
  })
})

// ---- Paid, not opened ----------------------------------------------------------------------------------

describe('two hours', () => {
  test('a pack nobody opens is watched until the money is back', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    shop.wait = true
    expect(await pay(w, o)).toMatchObject({ status: 'paid', note: 'Paid. Opening your pack.' })
    later(2 * MINUTE)
    expect((await look(w, o)).note).toBe('Paid, but not opened yet. We are watching this order. Do not pay again.')
    // The tab is closed. The worker keeps trying.
    for (let i = 0; i < 4; i++) { later(25 * MINUTE); await worker.plugins.sweepOrders() }
    expect(rowOf(o.id).status).toBe('paid')
    later(20 * MINUTE)
    await worker.plugins.sweepOrders()
    expect(await look(w, o)).toMatchObject({ status: 'refund_due', note: 'Paid, but not opened. We are watching this order.' })
    // It counts for the limit, but the wallet can go on.
    expect((await openSpot(w)).status).toBe('quoted')
    later(15 * MINUTE)
    await worker.plugins.sweepOrders()
    expect(await look(w, o)).toMatchObject({ status: 'refunded', note: 'This pack was not opened. The seller sent your USDC back.' })
    expect(rowOf(o.id).result.refund?.signature).toBe('refund-1')
    expect(world.purse(w).usdc).toBe(usdc(60))
  })

  test('without the money coming back it is never dropped, only asked less often', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    shop.wait = true
    await pay(w, o)
    const pack = shop.packs.get(rowOf(o.id).memo!)!
    pack.made = Number.POSITIVE_INFINITY // their refund never runs
    later(121 * MINUTE)
    await worker.plugins.sweepOrders()
    for (const wait of [HOUR, 24 * HOUR, 30 * 24 * HOUR]) { later(wait); await worker.plugins.sweepOrders(); expect(rowOf(o.id).status).toBe('refund_due') }
    const before = shop.calls.length
    later(MINUTE)
    await worker.plugins.sweepOrders()
    expect(shop.calls.slice(before)).not.toContain('/api/pack/status')
    // A month later the card turns up after all.
    pack.card = bs58.encode(nacl.randomBytes(32))
    later(7 * HOUR)
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id)).toMatchObject({ status: 'opened', result: { card: { mint: pack.card } } })
  })

  test('a machine that ran out of cards says so and opens later', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    shop.uncovered = true
    expect(await pay(w, o)).toMatchObject({ status: 'paid', note: 'Paid, but this pack is out of cards right now. We are watching this order. Do not pay again.' })
    shop.uncovered = false
    later(90 * MINUTE)
    await worker.plugins.sweepOrders()
    expect((await look(w, o)).status).toBe('opened')
  })

  test('a payment first seen after the deadline goes to the watch list', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    world.rpcDown = true
    shop.hidesPayments = true
    const x = await (async () => { world.rpcDown = false; const p = await prepare(w, o, 'pay'); world.rpcDown = true; return p })()
    expect((await hand(w, o, x)).status).toBe('paying')
    later(125 * MINUTE)
    world.rpcDown = false
    expect((await look(w, o)).status).toBe('refund_due')
    later(10 * MINUTE)
    shop.hidesPayments = false
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id).status).toBe('refunded')
  })
})

// ---- Rules ----------------------------------------------------------------------------------------------

describe('rules', () => {
  test('three packs in 24 hours, by the clock and not by the day', async () => {
    const w = player({ usdc: 500 })
    for (let i = 0; i < 3; i++) { expect((await pay(w, await openSpot(w))).status).toBe('opened'); later(HOUR) }
    const o = await openSpot(w)
    expect(o).toMatchObject({ today: { packsLeft: 0, usdcLeft: '25000000' }, note: 'The limit is 3 packs in 24 hours. You have reached it. The next one is possible in about 21 hours.' })
    expect((await failure(prepare(w, o, 'pay'))).code).toBe('limit')
    later(21 * HOUR + MINUTE)
    expect((await openSpot(w)).today.packsLeft).toBe(1)
    expect((await pay(w, o)).status).toBe('opened')
  })

  test('100 USDC in 24 hours, checked again when the signature arrives', async () => {
    const w = player({ usdc: 500 })
    await pay(w, await openSpot(w, 'vault'))
    await pay(w, await openSpot(w))
    const o = await openSpot(w, 'vault')
    expect(o.note).toBe('The limit is 100 USDC for packs in 24 hours. You have 25 left, and this pack costs 50. The next one is possible in about 24 hours.')
    expect((await failure(prepare(w, o, 'pay'))).code).toBe('limit')
    const last = await openSpot(w)
    const x = await prepare(w, last, 'pay')
    // Another order was paid while the wallet was open.
    web.db.run(`INSERT INTO plugin_orders(id, plugin, game_id, spot_id, wallet, mode, status, usdc, shown, deadline_at, created_at, updated_at) SELECT 'extra', plugin, game_id, spot_id, wallet, mode, 'opened', usdc, shown, ?, created_at, updated_at FROM plugin_orders WHERE id = ?`, Date.now() + 2 * HOUR, last.id)
    expect((await failure(hand(w, last, x))).code).toBe('limit')
    expect(world.landed(w)).toHaveLength(2)
  })

  test('the player confirms their age once, word for word', async () => {
    const w = player({ usdc: 60 }, false)
    const o = await openSpot(w)
    expect(o.ask).toBe('I am 18 or older.')
    expect((await failure(prepare(w, o, 'pay'))).code).toBe('ask')
    expect(web.plugins.consent(o.id, w, 'DE').ask).toBeNull()
    expect(web.db.get('SELECT wording, country FROM plugin_consents WHERE wallet = ?', w)).toMatchObject({ wording: 'I am 18 or older.', country: 'DE' })
    expect((await pay(w, o)).status).toBe('opened')
    expect((await openSpot(w)).ask).toBeNull()
  })

  test('blocked and unknown countries cannot start, and cannot pay either', async () => {
    const w = player({ usdc: 60 })
    expect(await failure(openSpot(w, 'stand', { country: 'US' }))).toMatchObject({ status: 403, code: 'country', message: 'Card packs are not offered in your country.' })
    expect((await failure(openSpot(w, 'stand', { country: null }))).message).toBe('We cannot tell which country you are in, so card packs are not offered here.')
    const o = await openSpot(w)
    expect((await failure(prepare(w, o, 'pay', web, 'US'))).code).toBe('country')
    const x = await prepare(w, o, 'pay')
    expect((await failure(hand(w, o, x, web, null))).code).toBe('country')
    expect(world.landed(w)).toHaveLength(0)
  })

  test('the off switch stops new orders and finishes paid ones', async () => {
    const [paying, looking] = [player({ usdc: 60 }), player({ usdc: 60 })]
    const o = await openSpot(paying)
    const open = await openSpot(looking)
    const x = await prepare(looking, open, 'pay')
    world.net = 'slow'
    await pay(paying, o)
    web.settings.switchPlugin('collector-crypt', false)
    try {
      expect((await failure(openSpot(player()))).code).toBe('no_plugin')
      expect((await failure(prepare(looking, open, 'pay'))).code).toBe('no_plugin')
      expect((await failure(hand(looking, open, x))).code).toBe('no_plugin')
      expect(web.settings.spotsOf(game.id)).toEqual([])
      expect(web.settings.siteStates()['collector-crypt']).toEqual({ mode: 'off', why: 'Collector Crypt is paused on this site for now.' })
      world.confirm()
      await worker.plugins.sweepOrders()
      expect(rowOf(o.id).status).toBe('opened')
    } finally {
      web.settings.switchPlugin('collector-crypt', true)
    }
    web.settings.switchPlugin('jupiter', false)
    try {
      expect((await openSpot(player())).swap).toBeNull()
    } finally {
      web.settings.switchPlugin('jupiter', true)
    }
    expect(world.landed(looking)).toHaveLength(0)
  })

  test('a refused key pauses packs until it works again', async () => {
    shop.keyOk = false
    await worker.plugins.sweepOrders()
    expect(web.settings.siteStates()['collector-crypt']).toMatchObject({ mode: 'off', why: "Card packs are paused, because Collector Crypt refused this site's key." })
    shop.keyOk = true
    later(61 * MINUTE)
    await worker.plugins.sweepOrders()
    expect(web.settings.siteStates()['collector-crypt'].mode).toBe('live')
    // No answer is not a refusal.
    later(61 * MINUTE)
    shop.faults.push({ path: '/api/v1/machines', how: 'down' })
    await worker.plugins.sweepOrders()
    expect(web.settings.siteStates()['collector-crypt'].mode).toBe('live')
  })

  test('an order belongs to one wallet', async () => {
    const [w, thief] = [player({ usdc: 60 }), player({ usdc: 60 })]
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    for (const work of [look(thief, o), prepare(thief, o, 'pay'), hand(thief, o, x), web.plugins.closeOrder(o.id, thief), web.plugins.cardsFor(o.id, thief)]) expect(await failure(work)).toMatchObject({ status: 404, code: 'no_order' })
    expect(() => web.plugins.consent(o.id, thief, null)).toThrow('could not find this order')
    // An intent of another order, and one that does not exist.
    const mine = await openSpot(thief)
    expect((await failure(hand(thief, mine, x))).code).toBe('no_intent')
    expect((await failure(web.plugins.orderSigned(mine.id, thief, 'nope', signIt(x), 'DE'))).code).toBe('no_intent')
    expect(web.plugins.myOrders(thief).map((v) => v.id)).toEqual([mine.id])
  })
})

// ---- Wallets that send on their own -------------------------------------------------------------------------

describe('a wallet that sends without telling us', () => {
  /** Asks for payment after payment and keeps every different one. */
  async function collect(w: string, times: number, spot = 'stand') {
    const held = new Map<string, Signable>()
    for (let i = 0; i < times; i++) {
      const x = await prepare(w, await openSpot(w, spot), 'pay')
      held.set(x.intent, x)
      later(16_000)
    }
    return [...held.values()]
  }

  test('cannot collect more payments than the limit allows', async () => {
    const w = player({ usdc: 500 })
    for (const x of await collect(w, 5)) world.send(signIt(x))
    expect(world.landed(w).length).toBe(3)
    await worker.plugins.sweepOrders()
    later(4 * MINUTE)
    for (let i = 0; i < 3; i++) await worker.plugins.sweepOrders()
    expect((await openSpot(w)).today.packsLeft).toBe(0)
  })

  test('nor more USDC, and those that ran out stop counting', async () => {
    const w = player({ usdc: 500 })
    expect(await collect(w, 4, 'vault')).toHaveLength(2)
    expect((await failure(prepare(w, await openSpot(w, 'vault'), 'pay'))).code).toBe('still_open')
    later(2 * MINUTE)
    // Nothing was signed, and none of them can arrive any more.
    expect((await pay(w, await openSpot(w, 'vault'))).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(1)
  })

  test('gets its last one again instead of a refusal, while there is time to sign it', async () => {
    const w = player({ usdc: 500 })
    for (let i = 0; i < 2; i++) { await pay(w, await openSpot(w)); later(2 * MINUTE) }
    const o = await openSpot(w)
    const x = await prepare(w, o, 'pay')
    later(30_000)
    expect(await prepare(w, o, 'pay')).toEqual(x)
    later(30_000)
    expect(await failure(prepare(w, o, 'pay'))).toMatchObject({ code: 'still_open', message: 'Your last payment request is still open for a minute or two. Nothing was sent. Press the button again in a moment.' })
    later(2 * MINUTE)
    expect((await pay(w, o)).status).toBe('opened')
    expect(world.landed(w)).toHaveLength(3)
  })

  test('is not given a second payment while nobody can know the id of the first', async () => {
    const w = player({ usdc: 500 })
    world.hidesIds = true
    const o = await openSpot(w)
    const first = await prepare(w, o, 'pay')
    world.net = 'slow'
    world.send(signIt(first))
    later(50_000)
    expect((await failure(prepare(w, o, 'pay'))).code).toBe('still_open')
    // Another spot is another order, and just as little a way around it.
    const other = await openSpot(w, 'vault')
    expect((await failure(prepare(w, other, 'pay'))).code).toBe('still_open')
    world.confirm()
    expect((await failure(prepare(w, other, 'pay'))).code).toBe('waiting')
    expect(world.landed(w)).toHaveLength(1)
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id).status).toBe('opened')
  })
})

// ---- The seller's word --------------------------------------------------------------------------------------

describe('what the seller says', () => {
  /** Paid, never opened, and past the time of the refund. */
  async function overdue(w: string) {
    const o = await openSpot(w)
    shop.wait = true
    await pay(w, o)
    return o
  }

  test('about a refund counts only when the money is back', async () => {
    const w = player({ usdc: 60 })
    shop.fakesRefund = true
    const o = await overdue(w)
    later(135 * MINUTE)
    await worker.plugins.sweepOrders()
    later(15 * MINUTE)
    await worker.plugins.sweepOrders()
    expect(await look(w, o)).toMatchObject({ status: 'refund_due', news: true, note: 'The seller says it sent your USDC back. We are checking.' })
    // Money that came before the payment is not this refund, and neither is less than the price.
    world.refunds.set(w, { usdc: usdc(25), at: rowOf(o.id).created_at - HOUR })
    later(HOUR)
    await worker.plugins.sweepOrders()
    world.refunds.set(w, { usdc: usdc(24), at: Date.now() })
    later(HOUR)
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id).status).toBe('refund_due')
    world.refunds.set(w, { usdc: usdc(25), at: Date.now() })
    later(HOUR)
    await worker.plugins.sweepOrders()
    expect(await look(w, o)).toMatchObject({ status: 'refunded', seen: false, note: 'This pack was not opened. The seller sent your USDC back.' })
  })

  test('one transaction can pay back two packs, but only with the money for both', async () => {
    const w = player({ usdc: 60 })
    shop.fakesRefund = true
    const [a, b] = [await overdue(w), await (async () => { later(121 * MINUTE); await worker.plugins.sweepOrders(); return overdue(w) })()]
    later(135 * MINUTE)
    await worker.plugins.sweepOrders()
    world.refunds.set(w, { usdc: usdc(25), at: Date.now() })
    for (let i = 0; i < 2; i++) { later(HOUR); await worker.plugins.sweepOrders() }
    expect([a, b].map((o) => rowOf(o.id).status).sort()).toEqual(['refund_due', 'refunded'])
    world.refunds.set(w, { usdc: usdc(50), at: Date.now() })
    later(2 * HOUR)
    await worker.plugins.sweepOrders()
    expect([a, b].map((o) => rowOf(o.id).status)).toEqual(['refunded', 'refunded'])
  })

  test('about a card is checked in the wallet, for a week', async () => {
    const admin = await import('../src/app/admin/plugins-server')
    const listed = (id: string) => admin.pluginView().attention.some((a) => a.id === id)
    const w = player({ usdc: 60 })
    world.arrives = false
    const o = await openSpot(w)
    expect(await pay(w, o)).toMatchObject({ status: 'opened', note: null })
    later(6_000)
    expect((await look(w, o)).note).toBeNull()
    later(3 * MINUTE)
    await worker.plugins.sweepOrders()
    expect(await look(w, o)).toMatchObject({ note: 'We do not see this card in your wallet yet. We keep checking.', news: true })
    web.plugins.markSeen(o.id, w)
    expect(await look(w, o)).toMatchObject({ seen: true, news: true })
    expect(listed(o.id)).toBe(false)
    later(10 * MINUTE)
    expect(listed(o.id)).toBe(true)
    world.arrives = true
    await worker.plugins.sweepOrders()
    expect(await look(w, o)).toMatchObject({ note: null, news: false })
    expect(listed(o.id)).toBe(false)
    // Seen once is enough, also when the player has passed the card on.
    world.arrives = false
    later(HOUR)
    await worker.plugins.sweepOrders()
    expect(rowOf(o.id).result.arrived).toBe(true)

    const never = await openSpot(w)
    await pay(w, never)
    for (let i = 0; i < 9; i++) { later(24 * HOUR); await worker.plugins.sweepOrders() }
    expect((await look(w, never)).note).toBe('We never saw this card in your wallet. Ask Collector Crypt about it.')
  })

  test('nothing is claimed when our node cannot tell', async () => {
    const w = player({ usdc: 60 })
    world.arrives = null
    const o = await openSpot(w)
    await pay(w, o)
    later(HOUR)
    await worker.plugins.sweepOrders()
    expect(await look(w, o)).toMatchObject({ status: 'opened', note: null })
  })

  test('a tier above the odds keeps the tier it belongs to', async () => {
    const w = player({ usdc: 60 })
    Object.assign(shop, { hyper: { slot: 1, label: 'Grail' }, rarity: 'Epic' })
    expect((await pay(w, await openSpot(w))).card).toMatchObject({ tier: 'Grail', rarity: 'Epic' })
  })

  test.each([
    [500, { error: 'Error', details: 'Machine is off balance' }, 'paused', 'This pack is paused for a moment. Nothing was sent. Try again soon or pick another one.'],
    [500, { error: 'Error', details: 'Machine is off' }, 'paused', 'This pack is paused for a moment. Nothing was sent. Try again soon or pick another one.'],
    [500, { error: 'Error', details: 'Machine is empty' }, 'sold_out', 'This pack is sold out right now. Nothing was sent. Pick another one or come back later.'],
    [500, { error: 'Error', details: 'Machine is low' }, 'sold_out', 'This pack is sold out right now. Nothing was sent. Pick another one or come back later.'],
    [400, { error: 'Invalid request' }, 'refused', 'The seller could not use this request. Nothing was sent.'],
    [503, { error: 'Too many packs are open' }, 'busy', 'Many packs are being opened right now. Try again in a moment.'],
  ])('a refusal is passed on as what it is (%i %j)', async (status, body, code, message) => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    shop.refuses = { status, body }
    expect(await failure(prepare(w, o, 'pay'))).toMatchObject({ code, message })
  })

  test('sold out packs are marked in the list, and nowhere else', async () => {
    shop.soldOut.add('pokemon_25')
    const packs = await web.plugins.offeredPacks()
    expect(packs.map((p) => [p.id, p.soldOut])).toEqual([['pokemon_25', true], ['pokemon_50', undefined]])
    shop.soldOut.clear()
    web.packs.forgetMachines()
    expect((await openSpot(player())).pack).not.toHaveProperty('soldOut')
  })
})

// ---- Coming back ------------------------------------------------------------------------------------------------

describe('a player who comes back', () => {
  test('from another browser finds the card once', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    shop.wait = true
    await pay(w, o)
    // The page is gone, and the worker opens the pack.
    shop.wait = false
    later(MINUTE)
    await worker.plugins.sweepOrders()
    expect(worker.plugins.myOrders(w)).toMatchObject([{ id: o.id, status: 'opened', seen: false, card: { name: '1999 Test Card #4' } }])
    expect(web.plugins.markSeen(o.id, w).seen).toBe(true)
    expect(worker.plugins.myOrders(w)).toMatchObject([{ id: o.id, seen: true }])
    expect(await failure((async () => web.plugins.markSeen(o.id, player()))())).toMatchObject({ code: 'no_order' })
  })

  test('is not shown old ones, and an order that is not over cannot be marked', async () => {
    const w = player({ usdc: 60 })
    const o = await openSpot(w)
    expect(web.plugins.markSeen(o.id, w).seen).toBe(true)
    expect(rowOf(o.id).result.seenAt).toBeUndefined()
    await pay(w, o)
    expect(web.plugins.myOrders(w)[0]!.seen).toBe(false)
    later(8 * 24 * HOUR)
    expect(web.plugins.myOrders(w)[0]!.seen).toBe(true)
  })
})

// ---- The worker's round ---------------------------------------------------------------------------------------------

describe('a round of the worker', () => {
  test('moves paid orders on before it searches for old payments', async () => {
    const [waiting, left] = [player({ usdc: 60 }), player({ usdc: 60 })]
    const { intent } = await prepare(left, await openSpot(left), 'pay')
    later(4 * MINUTE)
    shop.wait = true
    await pay(waiting, await openSpot(waiting))
    later(2_000)
    world.log = []
    await worker.plugins.sweepOrders()
    const [opens, searches] = ['/api/openPack', `chain ${intent}`].map((what) => world.log.indexOf(what))
    expect(opens).toBeGreaterThanOrEqual(0)
    expect(searches).toBeGreaterThan(opens!)
  })

  test('gives no wallet more than two places in the search, and starts with those that waited longest', async () => {
    const [greedy, quiet] = [player({ usdc: 500 }), player({ usdc: 60 })]
    const asks: string[] = []
    // One wallet with many orders in a row, before anybody else.
    for (let i = 0; i < 25; i++) {
      const o = await openSpot(greedy)
      web.db.run(`INSERT INTO intents(id, kind, wallet, data, created_at, expires_at) VALUES(?, 'plugin_pay', ?, ?, ?, ?)`, `greedy-${i}`, greedy, JSON.stringify({ order: o.id, step: 'pay', transaction: 'x' }), Date.now() + i, Date.now())
      asks.push(`greedy-${i}`)
    }
    later(1_000)
    const { intent } = await prepare(quiet, await openSpot(quiet), 'pay')
    later(4 * MINUTE)
    const list = web.orders.unansweredPayments()
    expect(list.filter((id) => asks.includes(id))).toEqual(['greedy-0', 'greedy-1'])
    expect(list).toContain(intent)
    // Looked at without an answer: they go to the back.
    web.orders.note('greedy-0', { checkedAt: Date.now() })
    expect(web.orders.unansweredPayments().filter((id) => asks.includes(id))).toEqual(['greedy-1', 'greedy-2'])
    web.db.run(`DELETE FROM intents WHERE id LIKE 'greedy-%'`)
  })
})

// ---- Jupiter --------------------------------------------------------------------------------------------------------

describe('the Jupiter switch and its budget', () => {
  test('off means no swap, also for one that was prepared before', async () => {
    const w = player({ sol: 1 })
    const o = await openSpot(w)
    const x = await prepare(w, o, 'swap')
    web.settings.switchPlugin('jupiter', false)
    try {
      expect(await failure(prepare(w, o, 'swap'))).toMatchObject({ code: 'no_plugin', message: 'Swapping is paused right now. Nothing was sent.' })
      expect((await failure(hand(w, o, x))).code).toBe('no_plugin')
      expect(await look(w, o)).toMatchObject({ status: 'quoted', swap: null, note: 'You need 25 more USDC in this wallet.' })
    } finally {
      web.settings.switchPlugin('jupiter', true)
    }
    expect(world.landed(w, 'swap')).toHaveLength(0)
  })

  test('one wallet gets four offers a minute, and a few that keep asking leave room for others', async () => {
    const { swapOrder } = await import('../src/lib/server/plugins/jupiter')
    const ask = (w: string) => swapOrder(w, usdc(25), sol(0.17), sol(0.2)).then(() => 'ok', (e: { status: number; code: string }) => `${e.status} ${e.code}`)
    const [a, b] = [player(), player()]
    const answers: string[] = []
    for (let i = 0; i < 4; i++) for (const w of [a, b]) answers.push(await ask(w))
    // Two first offers and four more. The rest of the ten seconds belongs to wallets that did not ask yet.
    expect(answers).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', '503 busy', '503 busy'])
    expect([await ask(player()), await ask(player())]).toEqual(['ok', 'ok'])
    expect(await ask(a)).toBe('429 busy')
    later(61_000)
    expect(await ask(a)).toBe('ok')
  })
})

// ---- Anything at any time ----------------------------------------------------------------------------------

describe('chaos', () => {
  test('300 random stories: nobody pays twice for one order, and no payment is forgotten', async () => {
    let seed = 20261222
    const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!
    const paths = ['/api/submitTransaction', '/api/openPack', '/api/pack/status', '/api/generatePack', '/api/machines', '/jup/swap/v2/execute', '/jup/swap/v2/order']
    const ends: Record<string, number> = {}
    const refused: Record<string, number> = {}
    for (let story = 0; story < 300; story++) {
      const w = player(random() < 0.5 ? { usdc: 200 } : { sol: 3 })
      const held: { order: string; signable: Signable }[] = []
      const quiet = (p: Promise<unknown>) => p.catch((e: { code?: string; message: string }) => { const k = e.code ?? e.message; refused[k] = (refused[k] ?? 0) + 1 })
      for (let step = 0; step < 14; step++) {
        world.net = pick(['fast', 'fast', 'slow', 'lost'] as const)
        world.rpcDown = random() < 0.1
        if (random() < 0.35 && shop.faults.length < 2) shop.faults.push({ path: pick(paths), how: pick(['request', 'answer', 'down'] as const) })
        if (random() < 0.3) world.confirm()
        const s = pick([web, worker])
        const o = web.db.get<{ id: string }>(`SELECT id FROM plugin_orders WHERE wallet = ? ORDER BY created_at DESC LIMIT 1`, w)
        const press = async () => {
          if (!o || rowOf(o.id).status === 'closed') return quiet(openSpot(w, 'stand', { s }))
          const which = pick(['pay', 'pay', 'swap'] as const)
          const signable = await (quiet(s.plugins.prepareOrder(o.id, w, which, 'DE')) as Promise<Signable | undefined>)
          if (signable) held.push({ order: o.id, signable })
          if (signable && random() < 0.6) await quiet(hand(w, o, signable, s))
        }
        const give = async () => { const h = held.length ? pick(held) : null; if (h) await quiet(hand(w, { id: h.order }, h.signable, s)) }
        const things = [press, press, give, give, () => quiet(worker.plugins.sweepOrders()), () => (o ? quiet(look(w, o, s)) : undefined), () => (o && random() < 0.3 ? quiet(s.plugins.closeOrder(o.id, w)) : undefined), () => (random() < 0.3 ? quiet(openSpot(w, pick(['stand', 'vault']), { s })) : undefined)]
        // Up to three things at the same moment.
        await Promise.all(Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(things)()))
        later(pick([300, 1_500, 5_000, 20_000, 100_000]))
        for (const { n } of web.db.all<{ n: number }>(`SELECT COUNT(*) n FROM plugin_orders WHERE wallet = ? AND status IN ('quoted','swapping','paying','paid')`, w)) expect(n).toBeLessThanOrEqual(1)
      }
      // The storm is over and the tab is closed. The worker has to bring everything to an end.
      Object.assign(world, { net: 'fast', rpcDown: false })
      shop.faults = []
      world.confirm()
      for (let i = 0; i < 12; i++) { later(20_000); await worker.plugins.sweepOrders() }
      const rows = web.db.all<{ id: string; status: string; memo: string | null }>('SELECT id, status, memo FROM plugin_orders WHERE wallet = ?', w)
      for (const r of rows) { ends[r.status] = (ends[r.status] ?? 0) + 1; expect(['quoted', 'opened', 'closed']).toContain(r.status) }
      const payments = world.landed(w)
      expect(payments.length).toBe(rows.filter((r) => r.status === 'opened').length)
      expect(new Set(payments.map((p) => p.memo)).size).toBe(payments.length)
      nothingLost(w)
      // Money can only be where it was, at the shop, or on the way through a swap.
      expect(world.purse(w).usdc).toBeGreaterThanOrEqual(0n)
    }
    if (process.env.SHOW_CHAOS) console.log(ends, refused)
    // The stories have to be worth something: many packs, and most refusals seen.
    expect(ends.opened).toBeGreaterThan(100)
    expect(Object.keys(refused)).toEqual(expect.arrayContaining(['waiting', 'paid', 'replaced', 'closed', 'no_answer', 'low_usdc', 'balance_unavailable']))
    // Nothing but refusals written for the player.
    expect(Object.keys(refused).filter((k) => !/^[a-z_]+$/.test(k))).toEqual([])
  }, 120_000)
})

// ---- The routes -------------------------------------------------------------------------------------------------

describe('the routes', () => {
  const send = async (s: Server, wallet: string | null, method: string, url: string, body?: unknown, headers: Record<string, string> = { 'x-country': 'DE' }) => {
    const [, , kind, a, b, c] = url.split('/')
    const files = {
      spot: () => import('../src/app/api/games/[slug]/spots/[id]/route'), plugins: () => import('../src/app/api/games/[slug]/plugins/route'), orders: () => import('../src/app/api/orders/route'),
      packs: () => import('../src/app/api/packs/route'), order: () => import('../src/app/api/orders/[id]/route'), action: () => import('../src/app/api/orders/[id]/[action]/route'), admin: () => import('../src/app/api/admin/plugins/route'),
    }
    const name = kind === 'games' ? (b === 'spots' ? 'spot' : 'plugins') : kind === 'admin' ? 'admin' : kind === 'packs' ? 'packs' : !a ? 'orders' : b ? 'action' : 'order'
    const params: Record<string, string> = kind === 'games' ? { slug: a!, ...(c && { id: c }) } : a && kind === 'orders' ? { id: a, ...(b && { action: b }) } : {}
    const handler = ((await files[name]()) as unknown as Record<string, (req: Request, x: { params: Promise<unknown> }) => Promise<Response>>)[method]!
    const res = await handler(new Request(LIVE.SITE_URL + url, {
      method, ...(body !== undefined && { body: JSON.stringify(body) }), headers: { origin: LIVE.SITE_URL, ...(wallet && { cookie: s.auth.sessionCookie(wallet).split(';')[0]! }), ...headers },
    }), { params: Promise.resolve(params) })
    return { status: res.status, body: await res.json() as Record<string, never> & { order: OrderView; signable: Signable; code: string; error: string } }
  }

  test('take a player from the spot to the card', async () => {
    const s = await boot({ ...LIVE, ADMIN_WALLETS: 'nobody' })
    const w = player({ sol: 1 }, false)
    expect((await send(s, null, 'POST', '/api/games/moss-run/spots/stand')).status).toBe(401)
    expect(await send(s, w, 'POST', '/api/games/moss-run/spots/stand', undefined, {})).toMatchObject({ status: 403, body: { code: 'country' } })
    // The page sends {pack: undefined}, which is an empty object, or nothing at all.
    const { body: { order: o } } = await send(s, w, 'POST', '/api/games/moss-run/spots/stand', {})
    expect((await send(s, w, 'POST', '/api/games/moss-run/spots/stand')).body.order.id).toBe(o.id)
    expect(await send(s, w, 'POST', '/api/games/moss-run/spots/nowhere')).toMatchObject({ status: 404, body: { code: 'no_spot' } })
    expect(await send(s, w, 'POST', '/api/games/moss-run/spots/stand', { pack: '../x' })).toMatchObject({ status: 400 })
    const act = (action: string, body?: unknown) => send(s, w, 'POST', `/api/orders/${o.id}/${action}`, body)
    expect(await act('swap')).toMatchObject({ status: 409, body: { code: 'ask' } })
    expect((await act('consent')).body.order.ask).toBeNull()
    for (const step of ['swap', 'pay']) {
      const { body: { signable } } = await act(step)
      expect(signable.kind).toBe('sign')
      expect(await act('signed', { intent: signable.intent, tx: signIt(signable) })).toMatchObject({ status: 200, body: { order: { id: o.id, status: step === 'swap' ? 'quoted' : 'opened' } } })
    }
    expect((await send(s, w, 'GET', `/api/orders/${o.id}`)).body.order.card!.name).toBe('1999 Test Card #4')
    expect((await send(s, w, 'GET', '/api/orders')).body).toMatchObject({ orders: [{ id: o.id, status: 'opened', packId: 'pokemon_25', seen: false }] })
    expect((await act('seen')).body.order.seen).toBe(true)
    expect((await send(s, w, 'GET', '/api/orders')).body).toMatchObject({ orders: [{ id: o.id, seen: true }] })
    expect((await send(s, null, 'GET', '/api/packs')).body).toMatchObject({ packs: [{ id: 'pokemon_25', name: 'Pokemon 25', usdc: '25000000' }, { id: 'pokemon_50' }] })
    expect(await act('cards')).toMatchObject({ status: 409, body: { code: 'live_only' } })
    expect(await act('delete')).toMatchObject({ status: 404 })
    expect(await send(s, player(), 'GET', `/api/orders/${o.id}`)).toMatchObject({ status: 404 })
  })

  test('answer a price change with the new order', async () => {
    const s = await boot()
    const w = player({ usdc: 60 })
    const { body: { order: o } } = await send(s, w, 'POST', '/api/games/moss-run/spots/stand')
    shop.prices.pokemon_25 = 26
    const r = await send(s, w, 'POST', `/api/orders/${o.id}/pay`)
    expect(r).toMatchObject({ status: 409, body: { code: 'changed', error: 'The price or the odds changed. Look at the new numbers, then press again.', order: { status: 'quoted', pack: { usdc: '26000000' } } } })
    expect((await send(s, w, 'GET', `/api/orders/${o.id}`)).body.order.id).toBe(r.body.order.id)
  })

  test('/api/settle never settles a pack payment', async () => {
    const s = await boot()
    const w = player({ usdc: 60 })
    const o = await openSpot(w, 'stand', { s })
    const x = await prepare(w, o, 'pay', s)
    const { settleIntent } = await import('../src/lib/server/launch')
    expect((await failure(settleIntent(x.intent, 'x'.repeat(88), w))).code).toBe('bad_intent')
    expect(rowOf(o.id).status).toBe('quoted')
  })

  test('let only the creator change the plugins, and only admins use the switch', async () => {
    const [creator, admin] = [player(), player()]
    const s = await boot({ ...LIVE, ADMIN_WALLETS: admin })
    addGame(s, 'own-game', {}, creator)
    const put = (w: string, body: unknown) => send(s, w, 'PUT', '/api/games/own-game/plugins', body)
    expect(await put(player(), PACKS)).toMatchObject({ status: 403, body: { code: 'not_creator' } })
    expect(await put(creator, PACKS)).toMatchObject({ status: 200, body: { plugins: PACKS } })
    expect(s.settings.spotsOf('own-game')).toEqual([{ ...PLACES[0]!, pack: 'pokemon_25' }, { ...PLACES[1]!, pack: 'pokemon_50' }])
    for (const [change, code] of [[{ packs: ['onepiece_25'] }, 'no_pack'], [{ packs: 'all' }, 'invalid'], [{ idea: 'x'.repeat(601) }, 'invalid']] as const) {
      expect(await put(creator, { 'collector-crypt': change }), JSON.stringify(change)).toMatchObject({ body: { code } })
    }
    // The studio says before saving that every change goes into the public list.
    const told = () => s.db.all<{ message: string }>(`SELECT message FROM events WHERE game_id = 'own-game' AND type = ? ORDER BY id`, s.db.CHANGE).map((e) => e.message)
    const before = told().length
    expect(await put(creator, {})).toMatchObject({ status: 200, body: { plugins: {} } })
    expect(s.settings.pluginsOf('own-game')).toEqual({})
    await put(creator, {})
    await put(creator, { ...PACKS, jupiter: {} })
    expect(told().slice(before)).toEqual(expect.arrayContaining(['Card packs are off.', 'Card packs are on.', 'Players can pay for packs with SOL.']))
    expect(told().filter((x) => x === 'Card packs are off.')).toHaveLength(1)
    await put(creator, {})
    s.db.run(`UPDATE games SET name = 'Pokemon Run' WHERE id = 'own-game'`)
    expect(await put(creator, PACKS)).toMatchObject({ status: 400, body: { code: 'brand' } })

    expect(await send(s, creator, 'POST', '/api/admin/plugins', { plugin: 'jupiter', on: false })).toMatchObject({ status: 403 })
    expect(await send(s, admin, 'POST', '/api/admin/plugins', { plugin: 'jupiter', on: false })).toMatchObject({ status: 200, body: { plugins: { jupiter: { mode: 'off' }, 'collector-crypt': { mode: 'live' } } } })
    expect(await put(creator, { jupiter: {} })).toMatchObject({ status: 409, body: { code: 'no_plugin' } })
    expect(await send(s, admin, 'POST', '/api/admin/plugins', { plugin: 'jupiter', on: true })).toMatchObject({ body: { plugins: { jupiter: { mode: 'live' } } } })
    expect(await send(s, admin, 'POST', '/api/admin/plugins', { plugin: 'other', on: true })).toMatchObject({ status: 400 })
  })
})

// ---- Places ------------------------------------------------------------------------------------------------------

describe('where packs are', () => {
  const at = (id: string, change: object = {}) => ({ id, place: 'moment', title: 'Trophy pack', line: '', ...change })
  const on = (idea = '', packs: string[] = []): Plugins => ({ 'collector-crypt': { idea, packs } })

  test('the menu until the game has its own places, then only those', () => {
    addGame(web, 'fresh', on())
    goLive(web, 'fresh', 1, [])
    expect(web.settings.spotsOf('fresh')).toEqual([{ id: 'packs', place: 'menu', title: 'Card packs', line: 'Open a pack of collectible cards.', pack: 'pokemon_25' }])
    goLive(web, 'fresh', 2, [at('after-boss')])
    expect(web.settings.spotsOf('fresh')).toEqual([{ ...at('after-boss'), pack: 'pokemon_25' }])
    web.settings.savePlugins('fresh', {})
    expect(web.settings.spotsOf('fresh')).toEqual([])
  })
  test('the packs of the creator go round, and one that is no longer offered is left out', () => {
    addGame(web, 'round', on('', ['pokemon_50', 'pokemon_25']))
    goLive(web, 'round', 1, [at('a'), at('b'), at('c')])
    expect(web.settings.spotsOf('round').map((s) => s.pack)).toEqual(['pokemon_50', 'pokemon_25', 'pokemon_50'])
    web.db.run('UPDATE game_plugins SET settings = ? WHERE game_id = ?', JSON.stringify({ idea: '', packs: ['gone_10', 'pokemon_50'] }), 'round')
    expect(web.settings.spotsOf('round').map((s) => s.pack)).toEqual(['pokemon_50', 'pokemon_50', 'pokemon_50'])
  })
  test('a bad line in an old build never reaches a player', () => {
    addGame(web, 'stale', on())
    goLive(web, 'stale', 1, [at('x', { title: 'Win big' }), at('y', { line: 'Most players get a rare one.' })])
    expect(web.settings.spotsOf('stale').map((s) => [s.title, s.line])).toEqual([['Card packs', ''], ['Card packs', '']])
  })
  test('spots from the old form work until the game offers packs itself, also after a change of the settings', async () => {
    addGame(web, 'before', on())
    goLive(web, 'before', 1, [])
    const old = [{ id: 'hut', pack: 'pokemon_50', place: 'world', title: 'Card hut', line: '' }]
    web.db.run('UPDATE game_plugins SET settings = ? WHERE game_id = ?', JSON.stringify({ spots: old }), 'before')
    expect([web.settings.spotsOf('before'), web.settings.pluginsOf('before')]).toEqual([old, on()])
    web.settings.savePlugins('before', on('A stand at the pier.'))
    expect(web.settings.spotsOf('before')).toEqual(old)
    expect((await openSpot(player({ usdc: 60 }), 'hut', { row: web.db.get<import('../src/lib/server/db').GameRow>('SELECT * FROM games WHERE id = ?', 'before')! })).pack.usdc).toBe('50000000')
    goLive(web, 'before', 2, [at('pier', { place: 'world' })])
    expect(web.settings.spotsOf('before').map((s) => s.id)).toEqual(['pier'])
  })
  test('a place the game does not have opens nothing', async () => {
    expect(await failure(openSpot(player({ usdc: 60 }), 'attic'))).toMatchObject({ code: 'no_spot' })
  })
  test('who may not buy is told so before a game hears of any place', async () => {
    const { GET } = await import('../src/app/api/packs/route')
    const ask = async (country?: string) => (await GET(new Request('https://site.test/api/packs?ask=allowed', { headers: { 'x-forwarded-for': '9.9.9.9', ...(country && { 'x-country': country }) } }), { params: Promise.resolve({}) })).json() as Promise<{ allowed: boolean }>
    expect([await ask('DE'), await ask('US'), await ask()]).toEqual([{ allowed: true }, { allowed: false }, { allowed: false }])
  })
})

// ---- The page -----------------------------------------------------------------------------------------------------

describe('the page', () => {
  test.each([
    'Feeling lucky?', 'Last chance today', 'Double your money', 'Get your money back', 'Big prizes inside', 'Hit the big one', 'Almost everyone gets a rare card', 'Worth more than you pay',
    'Easy money', 'One more and you get it', 'Limited time only, hurry', 'You need this to beat the boss', 'one in four is rare', '1 in 4', '25 bucks', '10x cards', 'PSA 10 cards', 'Collector Crypt cards', 'Official Coinop packs',
    // Somebody else's figures.
    'Gengar inside', 'Pikachu packs', 'CHARIZARD', 'G3ngar inside', 'Gengár inside',
    // Hidden behind digits, accents, spaces, look-alikes, turned text and marks nobody sees.
    'W1n big', 'Wín a card', 'W i n a card', 'f.r.e.e', 'Wіn a card', 'ᴡɪɴ a card', '\u202Edrac niw', 'Wi\u200Bn', '100% real', '$25', 'win.example', 'https://x.example', 'Card stand 🎁',
  ])('refuses the title %j', async (title) => {
    const { spotTitleProblem } = await import('../src/lib/types')
    expect(spotTitleProblem(title)).toMatch(/\.$/)
  })

  test.each(['Card stand', 'Vault', 'Card packs', 'Pack stand', "Mira's cards", 'The old card shop', 'Kartenstand', 'Café des cartes', 'Shop no. 7', 'Level 3 card stand', 'Dragon cave', 'Sundown market', 'Card corner, north'])('accepts the title %j', async (title) => {
    const { spotTitleProblem } = await import('../src/lib/types')
    expect(spotTitleProblem(title)).toBeNull()
  })

  test('the light belongs to the tier in the odds, and an unknown name is not the lowest one', async () => {
    const { LIGHTS, lightOf, rankOf } = await import('../src/components/game/spot-cards')
    const odds = [['Epic', 0.01], ['Common', 0.8], ['Rare', 0.04], ['Uncommon', 0.15]].map(([tier, chance]) => ({ tier: tier as string, chance: chance as number, from: 1, to: 2 }))
    expect(['Common', 'uncommon', 'Rare', 'EPIC'].map((r) => rankOf(r, odds))).toEqual([0, 1, 2, 3])
    // "Grail" is a label. The card behind it is an Epic, and that is what the server sends as its rarity.
    expect(rankOf('Grail', odds)).toBe(-1)
    expect(LIGHTS).not.toContain(lightOf(-1))
    expect(new Set([-1, 0, 1, 2, 3].map(lightOf)).size).toBe(5)
  })

  test('shows an earlier order before a new pack, and never offers a sold out one instead', async () => {
    const { firstOf, otherPacks } = await import('../src/components/game/spot-api')
    const o = (id: string, news: boolean, seen: boolean) => ({ id, news, seen }) as import('../src/components/game/spot-api').PackOrder
    expect(firstOf([])).toBeNull()
    expect(firstOf([o('done', false, true), o('quoted', false, true)])).toBeNull()
    expect(firstOf([o('refund', true, true), o('card', true, false)])!.id).toBe('card')
    expect(firstOf([o('done', false, true), o('refund', true, true)])!.id).toBe('refund')
    const packs = [{ id: 'a', soldOut: true }, { id: 'b' }, { id: 'c' }].map((p) => ({ name: 'Same name', usdc: '1', odds: [], ...p }))
    expect(otherPacks(packs, 'b').map((p) => p.id)).toEqual(['c'])
    expect(otherPacks(packs, null).map((p) => p.id)).toEqual(['b', 'c'])
  })
})

// ---- The sheet, in a real browser ---------------------------------------------------------------------------------

describe('the sheet', () => {
  type Order = import('../src/components/game/spot-api').PackOrder
  /** What the pretend server answers, and what it was asked. */
  interface Server { orders?: Order[]; order?: Order; spot?: { error: string; code: string }; packs?: object[]; cards?: object; act?: Record<string, Order>; asked: string[]; closed: unknown[][] }
  const ORDER: Order = {
    id: 'o1', plugin: 'collector-crypt', mode: 'live', status: 'quoted', packId: 'pokemon_25', seen: true, news: false, ask: null, note: null, createdAt: 0, card: null, swap: null,
    pack: { name: 'Pokemon 25', usdc: '25000000', odds: [['Common', 0.8], ['Uncommon', 0.15], ['Rare', 0.04], ['Epic', 0.01]].map(([tier, chance]) => ({ tier: tier as string, chance: chance as number, from: 10, to: 20 })) },
    have: { sol: '1000000000', usdc: '60000000' }, today: { packsLeft: 2, usdcLeft: '75000000' }, links: { pack: null, card: null, proof: null },
  } as unknown as Order
  const CARD = { mint: 'M1', name: 'Quiet Fox', image: null, grade: 'Grade 9', tier: 'Grail', rarity: 'Epic', valueUsd: 310 }

  let browser: Browser | null = null
  let code = ''
  let page: Page
  /** Opens the real SpotSheet with invented answers. Time only passes when a test says so. */
  const open = async (server: Partial<Server>) => {
    page = await browser!.newPage()
    // A hidden page that locks the pointer takes the real one from whoever sits at this computer.
    await page.addInitScript(() => { Element.prototype.requestPointerLock = async () => {} })
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }))
    await page.clock.install({ time: 1_800_000_000_000 })
    await page.goto('http://sheet.test/')
    await page.clock.pauseAt(1_800_000_060_000)
    await page.evaluate((s) => { (window as unknown as { server: object }).server = { asked: [], closed: [], ...s } }, server)
    await page.addScriptTag({ content: code })
    await pass(200)
  }
  const pass = async (ms: number) => { await page.clock.runFor(ms); await page.evaluate(() => Promise.resolve()); await page.clock.runFor(20) }
  const text = () => page.evaluate(() => document.querySelector('dialog')!.innerText.replace(/\s+/g, ' '))
  /** Answers arrive in real time, so this waits for the words. */
  const reads = (words: string) => expect.poll(text, { timeout: 5000 }).toContain(words)
  const press = async (name: string | RegExp) => { await page.getByRole('button', { name }).last().click(); await pass(50) }
  const server = () => page.evaluate(() => (window as unknown as { server: Server }).server)

  beforeAll(async () => {
    const at = (p: string) => path.resolve(import.meta.dirname, '../src', p)
    const stubs: Record<string, string> = {
      'next/image': 'export default ({ alt }) => <img alt={alt} />', 'next/link': 'export default (p) => <a {...p} />',
      '@/components/wallet': `export class WalletCancelled extends Error {}
        const wallet = { session: 'W', isDemo: false, connecting: false, sign: async () => 'signed-bytes', signIn: async () => {} }
        export const useWallet = () => wallet`,
    }
    const made = await build({
      stdin: { resolveDir: at('.'), loader: 'tsx', contents: `
        import { useState } from 'react'
        import { createRoot } from 'react-dom/client'
        import { SpotSheet } from '@/components/game/spot-sheet'
        const s = window.server
        const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
        window.fetch = async (url, init) => {
          const p = new URL(url, location.href).pathname; const what = p.split('/').at(-1)
          s.asked.push((init?.method ?? 'GET') + ' ' + p)
          if (p === '/api/orders') return json(200, { orders: s.orders ?? [] })
          if (p === '/api/packs') return json(200, { packs: s.packs ?? [] })
          if (p.includes('/spots/')) return s.spot ? json(409, s.spot) : json(200, { order: s.order })
          if (what === 'cards') return json(200, s.cards)
          if (what === 'swap' || what === 'pay') { s.step = what; return json(200, { signable: { kind: 'sign', intent: 'i', tx: 't' } }) }
          if (what === 'signed') { s.order = s.act[s.step]; return json(200, { order: s.order }) }
          return json(200, { order: s.order ?? s.orders?.[0] })
        }
        const SPOT = { id: 'stand', pack: 'pokemon_25', place: 'menu', title: 'Creator title', line: 'Creator line' }
        const App = () => { const [on, setOn] = useState(true); return <SpotSheet mint="moss-run" spot={on ? SPOT : null} muted onClose={(...x) => { s.closed.push(x); setOn(false) }} /> }
        createRoot(document.getElementById('root')).render(<App />)` },
      bundle: true, write: false, format: 'iife', jsx: 'automatic', logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' }, loader: { '.webp': 'dataurl', '.png': 'dataurl' },
      plugins: [{ name: 'stubs', setup(b) {
        b.onResolve({ filter: /^(next\/image|next\/link|@\/components\/wallet)$/ }, (a) => ({ path: a.path, namespace: 'stub' }))
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path]!, loader: 'jsx', resolveDir: at('.') }))
        b.onResolve({ filter: /^@\// }, (a) => b.resolve('./' + a.path.slice(2), { kind: a.kind, resolveDir: at('.') }))
      } }],
    })
    code = made.outputFiles[0]!.text
    browser = await chromium.launch({ channel: 'chrome', headless: true }).catch(() => null)
  }, 60_000)
  let then = 0
  beforeEach((t) => {
    if (!browser) t.skip('Chrome is not installed here')
    // Playwright reads the time as well.
    then = Date.now()
    vi.useRealTimers()
  })
  afterEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: then || Date.now() })
    await page?.close().catch(() => {})
  })
  afterAll(async () => { await browser?.close() })

  test('says what it is in our words, and nothing of the creator', async () => {
    await open({ order: ORDER })
    await reads('Card pack Pokemon 25, 1 card sent to your wallet 25 USDC')
    expect(await page.locator('#root').innerHTML()).not.toMatch(/Creator (title|line)/)
  })

  test('a click meant for the swap never pays for the pack', async () => {
    const poor = { ...ORDER, have: { sol: '1000000000', usdc: '0' }, swap: { solMax: '170000000', usdcMin: '25000000' } } as Order
    await open({ order: poor, act: { swap: { ...ORDER, note: 'Your USDC is in your wallet.' } } })
    expect(await page.getByRole('button', { name: 'Swap for USDC' }).isDisabled()).toBe(true)
    await pass(800)
    await press('Swap for USDC')
    const pay = page.getByRole('button', { name: 'Open for 25 USDC' })
    await pay.waitFor()
    expect(await pay.isDisabled()).toBe(true)
    await pass(800)
    expect(await pay.isEnabled()).toBe(true)
    expect((await server()).asked.filter((a) => a.endsWith('/pay'))).toEqual([])
  })

  test('promises no card while the payment is on its way', async () => {
    for (const status of ['paying', 'paid'] as const) {
      await open({ order: { ...ORDER, status, note: 'Still confirming. Do not pay again.' } })
      await reads('We keep checking this order. Open this spot again to see how it stands.')
      expect(await text()).not.toMatch(/your card|waits for you/i)
      await page.keyboard.press('Escape')
      await expect.poll(async () => (await server()).closed).toEqual([['waiting', 'o1']])
      await page.close()
    }
  })

  test('shows a refund from another browser first, once', async () => {
    await open({ orders: [{ ...ORDER, status: 'refunded', seen: false, news: true, note: 'The seller sent your USDC back.' }], order: ORDER })
    await reads('The seller sent your USDC back.')
    await expect.poll(async () => (await server()).asked).toContain('POST /api/orders/o1/seen')
    await press('See the pack at this spot')
    await reads('Open for 25 USDC')
  })

  test('keeps showing what is still missing, and lets the player go on', async () => {
    await open({ orders: [{ ...ORDER, status: 'refund_due', news: true, note: 'The seller says it sent your USDC back. We are checking.' }], order: ORDER })
    await reads('We are checking. Do not pay for this one again.')
    expect((await server()).asked).not.toContain('POST /api/orders/o1/seen')
    await press('See the pack at this spot')
    await reads('Open for 25 USDC')
    await page.close()
    await open({ orders: [{ ...ORDER, status: 'opened', news: true, card: CARD, note: 'We do not see this card in your wallet yet. We keep checking.' }] })
    await reads('We do not see this card in your wallet yet. We keep checking. Quiet Fox.')
  })

  test('a card nobody has looked at waits, and every tier gets the same show', async () => {
    const steps = async (rarity: string) => {
      await open({ orders: [{ ...ORDER, status: 'opened', seen: false, news: true, card: { ...CARD, rarity, tier: rarity } }] })
      await pass(500)
      expect((await server()).asked).not.toContain('POST /api/orders/o1/seen')
      await page.keyboard.press('Space')
      let n = 0
      while (n < 100 && !(await page.getByRole('button', { name: 'Back to the game' }).count())) { await page.clock.runFor(100); n++ }
      await pass(50)
      await expect.poll(async () => (await server()).asked).toContain('POST /api/orders/o1/seen')
      await reads(`Tier ${rarity}`)
      await page.close()
      return n
    }
    const common = await steps('Common')
    expect(common).toBeLessThan(60)
    // A rare card must not take longer. That is how slot machines work.
    expect(Math.abs(await steps('Epic') - common)).toBeLessThanOrEqual(1)
  })

  test('offers another pack when one is sold out or paused, never the same one', async () => {
    const packs = [{ id: 'pokemon_25', name: 'Pokemon 25', usdc: '25000000', odds: [], soldOut: true }, { id: 'pokemon_50', name: 'Pokemon 50', usdc: '50000000', odds: [] }]
    for (const code of ['sold_out', 'paused']) {
      await open({ spot: { error: 'Not right now.', code }, packs })
      await reads('Not right now. Pokemon 5050 USDC')
      expect(await text()).not.toContain('Pokemon 25')
      await page.close()
    }
  })

  test('an incomplete list does not claim that there is no card', async () => {
    for (const [complete, says] of [[false, 'We could not find a card here.'], [true, 'There is no Collector Crypt card in this wallet.']] as const) {
      await open({ order: { ...ORDER, mode: 'link' }, cards: { cards: [], complete } })
      await press('Show my cards')
      await reads(says)
      await page.close()
    }
  })
})

// ---- The other modes ----------------------------------------------------------------------------------------------

describe('link mode', () => {
  test('sends the player to the official site and shows their cards, without ever asking the pack service', async () => {
    const { COLLECTOR_CRYPT_API_KEY: _, COLLECTOR_CRYPT_APPROVAL: __, ...rest } = LIVE
    const s = await boot({ ...rest, COLLECTOR_CRYPT_MODE: 'link' })
    const w = player({}, false)
    const [old, other, bought] = ['Old card', 'Another one', 'New card'].map((name) => ({ mint: bs58.encode(nacl.randomBytes(32)), name, collection: 'x' }))
    world.cards.set(w, [old!, other!])
    expect((await failure(openSpot(w, 'stand', { s, country: 'US' }))).code).toBe('country')
    const o = await openSpot(w, 'stand', { s })
    expect(o).toMatchObject({ mode: 'link', status: 'quoted', pack: { name: 'Pokemon 25', usdc: '25000000', odds: [] }, swap: null, ask: 'I am 18 or older.', links: { pack: null }, note: 'You buy this pack on the official site. It shows the current price and odds.' })
    expect((await failure(s.plugins.cardsFor(o.id, w))).code).toBe('ask')
    expect(s.plugins.consent(o.id, w, 'DE').links).toEqual({ pack: 'https://collectorcrypt.com/gacha/pokemon_25', card: null, proof: null })
    for (const step of ['swap', 'pay'] as const) expect((await failure(prepare(w, o, step, s))).code).toBe('link_only')
    world.cards.set(w, [old!, bought!])
    expect(await s.plugins.cardsFor(o.id, w)).toEqual({ complete: true, cards: [{ mint: old!.mint, name: 'Old card', isNew: false }, { mint: bought!.mint, name: 'New card', isNew: true }] })
    // Now our node cannot list every kind of card. The page has to know, and a different list says nothing about new cards.
    world.index = false
    expect(await s.plugins.cardsFor(o.id, w)).toMatchObject({ complete: false, cards: [{ isNew: false }, { isNew: false }] })
    world.index = true
    world.rpcDown = true
    expect((await failure(s.plugins.cardsFor(o.id, w))).code).toBe('cards_unavailable')
    // Without a first look nothing is called new.
    const w2 = player()
    const blind = await openSpot(w2, 'stand', { s })
    world.rpcDown = false
    world.cards.set(w2, [old!])
    expect(await s.plugins.cardsFor(blind.id, w2)).toMatchObject({ cards: [{ isNew: false }] })
    await s.plugins.sweepOrders()
    expect((await s.plugins.offeredPacks()).map((p) => p.name)).toEqual(['Pokemon 25', 'Pokemon 50'])
    expect(shop.calls).toEqual([])
  })
})

describe('demo mode', () => {
  const DEMO = { DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101' }

  test('goes the same way with play money and cards that do not exist', async () => {
    const s = await boot(DEMO)
    const other = await boot(DEMO)
    const w = bs58.encode(nacl.sign.keyPair().publicKey)
    const o = await openSpot(w, 'stand', { s, country: null })
    expect(o).toMatchObject({ mode: 'demo', pack: { name: 'Sample pack 25', usdc: '25000000' }, have: { sol: '100000000000', usdc: '0' }, ask: 'I am 18 or older.' })
    expect(o.pack.odds.reduce((sum, x) => sum + x.chance, 0)).toBeCloseTo(1, 10)
    s.plugins.consent(o.id, w, null)
    const give = (x: Signable, tx = `demo:${x.intent}`) => s.plugins.orderSigned(o.id, w, x.intent, tx, null)
    expect((await failure(prepare(w, o, 'pay', s, null))).code).toBe('low_usdc')
    const swapped = await give(await prepare(w, o, 'swap', s, null))
    expect(swapped).toMatchObject({ status: 'quoted', swap: null, note: 'Your USDC is in your wallet.' })
    expect(100_000_000_000n - BigInt(swapped.have.sol)).toBeLessThanOrEqual(BigInt(o.swap!.solMax))
    const x = await prepare(w, o, 'pay', s, null)
    expect(x).toEqual({ kind: 'demo', intent: x.intent })
    expect((await failure(give(x, 'demo:other'))).code).toBe('bad_signature')
    // Two clicks here and another process at the same time still make one card.
    const ends = await Promise.all([give(x), give(x), other.plugins.sweepOrders(), look(w, o, other)])
    expect(ends[0]).toMatchObject({ status: 'opened', card: { mint: null, image: null }, note: 'Demo. Nothing was bought. This card does not exist.', links: { pack: null, card: null, proof: null } })
    expect((await look(w, o, other)).card).toEqual(ends[0].card)
    const end = await look(w, o, s)
    expect(end.card!.name).toMatch(/^\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+$/u)
    expect(end.pack.odds.map((x2) => x2.tier)).toContain(end.card!.tier)
    expect(end.today).toEqual({ packsLeft: 2, usdcLeft: '75000000' })
    expect(BigInt((await openSpot(w, 'stand', { s, country: null })).have.usdc)).toBe(BigInt(swapped.have.usdc) - 25_000_000n)
    expect(shop.calls).toEqual([])
  })

  test('finishes a demo pack after a crash, and leaves real orders of a copied database alone', async () => {
    const w = player({ usdc: 60 })
    const real = await openSpot(w)
    world.net = 'slow'
    await pay(w, real)
    const s = await boot(DEMO)
    const calls = shop.calls.length
    later(20_000)
    await s.plugins.sweepOrders()
    expect(await look(w, real, s)).toMatchObject({ mode: 'live', status: 'paying' })
    expect(shop.calls).toHaveLength(calls)

    const d = bs58.encode(nacl.sign.keyPair().publicKey)
    s.orders.agree(d, 'collector-crypt', null)
    const o = await openSpot(d, 'stand', { s, country: null })
    const { intent } = await prepare(d, o, 'swap', s, null)
    // Everything up to the point where a process stopped: locked and signed, but not moved on.
    s.orders.note(intent, { acceptedAt: Date.now() })
    s.orders.change(o.id, () => ({ status: 'swapping' }))
    await s.chain.chain().acceptForeign(intent, `demo:${intent}`)
    await s.plugins.sweepOrders()
    expect(s.orders.order(o.id)).toMatchObject({ status: 'quoted', error: null })
    expect((await openSpot(d, 'stand', { s, country: null })).note).toBe('Your USDC is in your wallet.')
    // Paid, and two processes open it at the same moment. The first card counts.
    s.orders.change(o.id, () => ({ status: 'paid', memo: `demo:${o.id}`, deadline_at: Date.now() + 2 * HOUR }))
    const [a, b] = await Promise.all([s, await boot(DEMO)].map((x) => x.packOrders.advance(o.id)))
    expect(a!.result.card).toBeDefined()
    expect(b!.result.card).toEqual(a!.result.card)
    world.confirm()
    later(2_000)
    await worker.plugins.sweepOrders()
    expect(rowOf(real.id).status).toBe('opened')
  })

  test('launches a game with its plugins, and refuses what may not be there', async () => {
    const s = await boot(DEMO)
    const { saveImage } = await import('../src/lib/server/uploads')
    const { default: sharp } = await import('sharp')
    const { prepareLaunch } = await import('../src/lib/server/launch')
    const logo = await saveImage(await sharp({ create: { width: 300, height: 300, channels: 3, background: '#ff3864' } }).png().toBuffer(), { width: 512, height: 512 })
    const draft = {
      name: 'Moss Quest', symbol: 'QUEST', logo, description: 'Collect little forest creatures.', links: {}, prompt: 'A game like Pokemon in a mossy forest', builder: 'claude', higgsfield: false,
      economy: blankEconomy(),
    }
    const w = bs58.encode(nacl.sign.keyPair().publicKey)
    // A brand in the prompt is fine. In the name it is not.
    const p = await prepareLaunch({ ...draft, plugins: PACKS }, w, 0n)
    expect(s.settings.pluginsOf(p.gameId)).toEqual(PACKS)
    expect(await failure(prepareLaunch({ ...draft, name: 'Pokemon Moss', plugins: PACKS }, w, 0n))).toMatchObject({ code: 'brand' })
    expect(s.settings.pluginsOf((await prepareLaunch({ ...draft, symbol: 'BARE' }, w, 0n)).gameId)).toEqual({})
    // A launch nobody signed takes its plugins with it.
    for (const t of ['versions', 'events']) s.db.run(`DELETE FROM ${t} WHERE game_id = ?`, p.gameId)
    s.db.run(`DELETE FROM games WHERE id = ?`, p.gameId)
    expect(s.settings.pluginsOf(p.gameId)).toEqual({})
    const { GET } = await import('../src/app/api/config/route')
    expect(await (await GET(new Request('http://localhost:3101/api/config'), { params: Promise.resolve({}) })).json()).toMatchObject({ plugins: { jupiter: { mode: 'demo', why: null }, 'collector-crypt': { mode: 'demo', why: null } } })
    expect((await s.plugins.offeredPacks()).map((x) => x.name)).toEqual(['Sample pack 25', 'Sample pack 50'])
  })

  test('draws cards with the odds it shows', async () => {
    const { drawCard, samplePack } = await import('../src/lib/server/plugins/sample')
    const { odds } = samplePack('pokemon_25')
    const drawn: Record<string, number> = {}
    for (let i = 0; i < 20_000; i++) { const c = drawCard(odds); drawn[c.tier] = (drawn[c.tier] ?? 0) + 1; const o = odds.find((x) => x.tier === c.tier)!; expect(c.valueUsd).toBeGreaterThanOrEqual(o.from); expect(c.valueUsd).toBeLessThanOrEqual(o.to) }
    for (const o of odds) expect(drawn[o.tier]! / 20_000).toBeCloseTo(o.chance, 1)
    // The ends of the scale belong to the first and the last tier.
    expect([drawCard(odds, 0).tier, drawCard(odds, 0.7499).tier, drawCard(odds, 0.75).tier, drawCard(odds, 0.999999).tier]).toEqual(['Common', 'Common', 'Uncommon', 'Epic'])
    expect([0.9499, 0.9501, 0.9899, 0.9901].map((at) => drawCard(odds, at).tier)).toEqual(['Uncommon', 'Rare', 'Rare', 'Epic'])
  })

  test('pays out less than the pack costs, on average, and draws only creatures that have a picture', async () => {
    const { drawCard, samplePack } = await import('../src/lib/server/plugins/sample')
    const { odds, usdc: price } = samplePack('pokemon_25')
    const average = odds.reduce((sum, o) => sum + o.chance * (o.from + o.to) / 2, 0)
    expect(average).toBeLessThan(Number(price) / 1e6)
    expect(average).toBeGreaterThan((Number(price) / 1e6) * 0.7)
    const pictures = readFileSync(path.join(import.meta.dirname, '../src/components/game/spot-cards.tsx'), 'utf8')
    const drawn = new Set(odds.flatMap((_, i) => Array.from({ length: 60 }, () => drawCard(odds, [0.1, 0.8, 0.96, 0.995][i]).name)))
    expect(drawn.size).toBe(8)
    for (const name of drawn) expect(pictures).toContain(`'${name}': {`)
  })

  test('swaps play money in every game, also where the creator did not switch Jupiter on', async () => {
    const s = await boot(DEMO)
    const w = bs58.encode(nacl.sign.keyPair().publicKey)
    s.orders.agree(w, 'collector-crypt', null)
    const o = await openSpot(w, 'stand', { s, row: plain, country: null })
    expect(o.swap).not.toBeNull()
    const x = await prepare(w, o, 'swap', s, null)
    expect((await s.plugins.orderSigned(o.id, w, x.intent, `demo:${x.intent}`, null)).note).toBe('Your USDC is in your wallet.')
  })
})

describe('devnet', () => {
  test('uses test money, the test shop and no country check', async () => {
    const s = await boot({ ...LIVE, CHAIN_MODE: 'devnet' })
    expect(s.settings.siteStates()).toMatchObject({ jupiter: { mode: 'off' }, 'collector-crypt': { mode: 'live' } })
    const w = player({ usdc: 60 })
    const done = await pay(w, await openSpot(w, 'stand', { s, country: null }), s)
    expect(done.status).toBe('opened')
    expect([...shop.hosts]).toEqual([TEST_SHOP])
    // Test cards have their own pictures, and the official site does not know them.
    expect(done.card!.image).toBe(`https://nft-dev.collectorcrypt.com/front/${done.card!.mint}?width=512`)
    expect(done.links).toEqual({ pack: null, card: null, proof: `${TEST_SHOP}/verify/${rowOf(done.id).memo}` })
  })

  test('has no link to the official site, because that sells for real money', async () => {
    const s = await boot({ ...LIVE, CHAIN_MODE: 'devnet', COLLECTOR_CRYPT_MODE: 'link' })
    expect(s.settings.siteStates()['collector-crypt']).toEqual({ mode: 'off', why: 'The official site only sells for real money, and this site runs on the test network.' })
  })
})
