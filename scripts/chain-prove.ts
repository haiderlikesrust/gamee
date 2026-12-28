import { mkdtempSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { Connection, Keypair, PublicKey, TransactionMessage, VersionedTransaction, type TransactionInstruction } from '@solana/web3.js'

// Puts together every transaction this site ever sends, with the functions that the site uses, and lets the real network say
// what would happen: with real coins of strangers, in the place of their creators. Nothing is signed and nothing is sent. The
// connection refuses every method that could send something. So this needs no key, no money and no setting, and it can run on
// any day to see whether pump.fun has changed something.
//
//   npm run chain:prove                       on the free public RPC, one question a second, about four minutes
//   npm run chain:prove -- --rpc <url>        on another one
//   npm run chain:prove -- --curve <coin> --pool <coin>   with these coins. Left out, it looks for some that trade right now

const { values: args } = parseArgs({ options: { rpc: { type: 'string', default: 'https://api.mainnet-beta.solana.com' }, curve: { type: 'string' }, pool: { type: 'string' } } })
/** Two wallets with a lot of SOL that everybody can see. They stand in for the keeper and for people, and are only read. */
const [RICH, OTHER] = ['9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9']
const dir = mkdtempSync(path.join(tmpdir(), 'ploot-chain-prove-'))
// Set before anything reads the settings, so a real .env.local can never be used here.
Object.assign(process.env, {
  CHAIN_MODE: 'mainnet', AI_MODE: 'demo', RPC_URL: args.rpc, SITE_URL: 'https://ploot.games', DATA_DIR: dir, KEEPER_KEYPAIR_PATH: path.join(dir, 'none.json'), OPS_WALLET: OTHER,
  TREASURY_SEED: randomBytes(32).toString('hex'), TREASURY_SEED_OLD: '', SESSION_SECRET: randomBytes(32).toString('hex'), PAYOUTS_ENABLED: 'true', COLLECTOR_CRYPT_MODE: 'off', ROOMS_URL: '',
})

let last = 0
/** One question at a time and at most one a second, which the free RPC allows. */
const gentle: typeof fetch = async (url, init) => {
  const { method } = JSON.parse(String(init?.body)) as { method?: string }
  if (!method || /send|airdrop/i.test(method)) throw new Error(`This is only a rehearsal, so it never asks for ${method}.`)
  for (let i = 1; ; i++) {
    const turn = Math.max(last + 1100, Date.now())
    last = turn
    await new Promise((r) => setTimeout(r, turn - Date.now()))
    const res = await fetch(url, init).catch((e: unknown) => { if (i > 5) throw e; return null })
    if (res && res.status !== 429) return res
    if (i > 7) return res ?? Promise.reject(new Error('The RPC does not answer.'))
    last = Date.now() + 5000 * i
  }
}

interface Rehearsed { size: number; units: number; error: string | null; events: ReturnType<typeof import('../src/lib/server/chain/pump-ix')['eventsIn']>; coins: Map<string, bigint> }

async function main() {
  const X = await import('../src/lib/server/chain/pump-ix')
  const { pumpAdapter } = await import('../src/lib/server/chain/pump')
  const { moneySteps, sharingSteps } = await import('../src/lib/server/chain/move-real')
  const { liveReader, waiting } = await import('../src/lib/server/chain/live')
  const { explain } = await import('../src/lib/server/chain/facts')
  const { transactionReader } = await import('../src/lib/server/chain/read')
  const { LONGEST_SITE } = await import('../src/lib/server/env')
  const { get } = await import('../src/lib/server/db')

  const said: Rehearsed[] = []
  async function rehearse(raw: Uint8Array): Promise<Rehearsed> {
    const tx = VersionedTransaction.deserialize(raw)
    const res = await gentle(args.rpc, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'simulateTransaction', params: [Buffer.from(raw).toString('base64'), { encoding: 'base64', commitment: 'confirmed', sigVerify: false, replaceRecentBlockhash: true, innerInstructions: true }] }),
    })
    interface Inner { programId?: string; programIdIndex?: number; data?: string }
    const answer = (await res.json()) as { error?: { message: string }; result?: { value: { err: unknown; logs: string[] | null; unitsConsumed?: number; innerInstructions?: { index: number; instructions: Inner[] }[] | null } } }
    if (!answer.result) throw new Error(answer.error?.message ?? 'The RPC gave no answer.')
    const v = answer.result.value, keys = tx.message.staticAccountKeys.map((k) => k.toBase58()), { default: bs58 } = await import('bs58')
    const events = X.eventsIn((v.innerInstructions ?? []).flatMap((g) => g.instructions.flatMap((i) => (i.data ? [{ outer: g.index, program: i.programId ?? keys[i.programIdIndex ?? -1] ?? '', accounts: [], data: Buffer.from(bs58.decode(i.data)) }] : []))))
    const why = v.logs?.find((l) => /Error Message|insufficient|custom program error/i.test(l))
    const out = { size: raw.length, units: v.unitsConsumed ?? 0, error: v.err ? `${explain(v.err, { logs: v.logs ?? [] })} [${JSON.stringify(v.err)} ${why ?? ''}]` : null, events, coins: new Map<string, bigint>() }
    said.push(out)
    return out
  }

  class OnlyRehearsal extends Connection {
    // The adapter believes that the RPC refused it, which is how nothing goes out.
    override async sendRawTransaction(raw: Uint8Array): Promise<string> { await rehearse(raw); throw new Error('Transaction simulation failed: this was only a rehearsal') }
    override async sendTransaction(): Promise<string> { throw new Error('Nothing is sent here.') }
    override async sendEncodedTransaction(): Promise<string> { throw new Error('Nothing is sent here.') }
    override async requestAirdrop(): Promise<string> { throw new Error('Nothing is sent here.') }
  }
  const connection = new OnlyRehearsal(args.rpc, { commitment: 'confirmed', fetch: gentle, disableRetryOnRateLimit: true })
  const keeper = new PublicKey(RICH), c = pumpAdapter({ connection, keeper }), { live, rent } = liveReader(connection, c.rightNetwork), read = transactionReader(args.rpc)

  let bad = 0
  const line = (ok: boolean, what: string, r?: Rehearsed | null, more = '') => {
    if (!ok) bad++
    console.log(`${ok ? 'pass' : 'FAIL'}  ${what}${r ? `   ${r.size} bytes, ${r.units} units` : ''}${more ? `   ${more}` : ''}${r?.error ? `\n      ${r.error}` : ''}`)
  }
  /** Runs what the site would do, until just before it would go out. */
  async function would(act: () => Promise<unknown>): Promise<Rehearsed> {
    said.length = 0
    let trouble: unknown = null
    try { await act() } catch (e) { trouble = e }
    const r = said.at(-1)
    if (!r) throw trouble ?? new Error('Nothing was put together.')
    return r
  }
  const together = async (steps: TransactionInstruction[]) => {
    const { blockhash } = await connection.getLatestBlockhash()
    const raw = new VersionedTransaction(new TransactionMessage({ payerKey: keeper, recentBlockhash: blockhash, instructions: steps }).compileToV0Message()).serialize()
    // A little too large can still be written down, but the network does not read it.
    if (raw.length > 1232) throw new RangeError(`${raw.length} bytes are more than one transaction holds`)
    return rehearse(raw)
  }
  /** Coins and lamports that a trade brought, as the programs themselves say. */
  const got = (r: Rehearsed) => r.events.reduce((n, e) => e.name === 'TradeEvent' ? { coin: n.coin + e.data.token_amount, quote: n.quote + e.data.quote_amount - e.data.fee - e.data.creator_fee }
    : e.name === 'BuyEvent' ? { ...n, coin: n.coin + e.data.base_amount_out } : e.name === 'SellEvent' ? { ...n, quote: n.quote + e.data.user_quote_amount_out } : n, { coin: 0n, quote: 0n })
  const step = async (what: string, act: () => Promise<void>) => { try { await act() } catch (e) { line(false, what, null, (e as Error).message.split('\n')[0]) } }

  const t = await c.launchTerms()
  console.log(`pump.fun today: starts at ${t.startCapSol.toFixed(2)} SOL, full at ${t.fullCapSol.toFixed(1)} SOL, a trade pays ${t.fees.totalBps / 100}% and ${t.fees.creatorBps / 100}% of it is the creator's\n`)

  // ---- Launch ----
  const longest = { name: '\u{1F47E}'.repeat(8), symbol: 'TENLETTERS' }
  for (const [what, firstBuy, site] of [['launch without a first buy', 0n, 'https://ploot.games'], ['launch with a first buy of 1 SOL', 1_000_000_000n, 'https://ploot.games'], [`launch from the longest address, ${LONGEST_SITE} characters`, 1_000_000_000n, `https://${'a'.repeat(LONGEST_SITE - 11)}.io`]] as const) {
    await step(what, async () => {
      const p = await c.prepareLaunch({ gameId: 'prove', creator: RICH, ...longest, metadataUri: `${site}/m/`, firstBuy })
      if (p.signable.kind !== 'transaction') throw new Error('No transaction.')
      const r = await rehearse(Buffer.from(p.signable.base64, 'base64')), made = r.events.find((e) => e.name === 'CreateEvent')
      const min = BigInt(String((JSON.parse(get<{ data: string }>('SELECT data FROM intents WHERE id = ?', p.signable.intent)!.data) as { minOut: string }).minOut)), coin = got(r).coin
      line(!r.error && made?.data.creator === p.treasury && made.data.uri === `${site}/m/${p.mint}` && coin >= min, what, r, firstBuy ? `${coin} units, at least ${min} asked` : '')
    })
  }

  // ---- Coins that trade right now ----
  interface Pick { mint: string; creator: string; holder: string; units: bigint }
  async function pick(at: 'curve' | 'pool', given?: string): Promise<Pick | null> {
    const list = (await connection.getSignaturesForAddress(given ? (at === 'curve' ? X.curveOf(new PublicKey(given)) : X.poolOf(new PublicKey(given))) : at === 'curve' ? X.PUMP : X.AMM, { limit: 300 }, 'confirmed')).filter((s) => !s.err)
    const seen = new Set<string>()
    for (const s of list.slice(0, 120)) {
      const f = await read(s.signature).catch(() => null)
      await new Promise((r) => setTimeout(r, 1100))
      if (!f) continue
      // Somebody who has the coin now and signs for himself.
      for (const h of f.coins) {
        if (h.mint === X.SOL.toBase58() || h.delta <= 0n || !f.signers.includes(h.owner) || seen.has(h.mint) || (given && h.mint !== given)) continue
        seen.add(h.mint)
        const l = await live(h.mint, null)
        if (!l || l.market?.at !== at || !X.isSol(l.curve.quote_mint) || l.curve.is_mayhem_mode || l.sharing || l.curve.is_holder_reward || l.curve.is_cashback_coin) continue
        const creator = l.pool?.coin_creator ?? l.curve.creator, mine = await live(h.mint, creator)
        if (!mine || mine.road !== 'own' || waiting(mine) < 20_000_000n || !PublicKey.isOnCurve(creator)) continue
        const units = await c.coinBalance(h.owner, h.mint)
        if (units < 1_000_000n || (await c.quoteBalance(h.owner)) < 60_000_000n) continue
        return { mint: h.mint, creator, holder: h.owner, units }
      }
    }
    return null
  }

  for (const at of ['curve', 'pool'] as const) {
    const coin = await pick(at, args[at])
    const place = at === 'curve' ? 'on the curve' : 'on PumpSwap'
    if (!coin) { line(false, `no coin ${place} with waiting fees was found just now. Name one with --${at}`); continue }
    console.log(`\n${place}: ${coin.mint}`)
    const pool = X.curveOf(new PublicKey(coin.mint)).toBase58(), ammPool = X.poolOf(new PublicKey(coin.mint)).toBase58()
    /** The creator stands in for the treasury where fees come in, and a holder where coins go out. */
    const ref = (treasury: string, id = 'prove') => ({ gameId: `${id}-${at}`, mint: coin.mint, pool, ammPool, treasury, road: 'own' as const, origin: 'launched' as const })

    for (const [side, who, amount] of [['buy', RICH, 100_000_000n], ['sell', coin.holder, coin.units / 2n]] as const) {
      await step(`${side} ${place}`, async () => {
        // Others trade at the same time. When the price moved in between, it is asked once more.
        for (let i = 1; ; i++) {
          const { signable, quote } = await c.prepareSwap(ref(coin.creator), who, side, amount, 500)
          if (signable.kind !== 'transaction') throw new Error('No transaction.')
          const r = await rehearse(Buffer.from(signable.base64, 'base64')), g = got(r), out = side === 'buy' ? g.coin : g.quote, same = out === BigInt(quote.amountOut)
          if (same || i === 4 || r.error) { line(!r.error && same, `${side} ${place}`, r, same ? `exactly the quoted ${out}` : `quoted ${quote.amountOut}, got ${out}`); return }
        }
      })
    }
    await step(`payment in the shop ${place}`, async () => {
      const s = await c.preparePurchase(ref(coin.creator), coin.holder, 1_000_000n, 'prove:item')
      if (s.kind !== 'transaction') throw new Error('No transaction.')
      const r = await rehearse(Buffer.from(s.base64, 'base64'))
      line(!r.error, `payment in the shop ${place}`, r)
    })
    for (const side of ['build', 'split'] as const) {
      await step(`claim, ${side} ${place}`, async () => {
        const due = waiting((await live(coin.mint, coin.creator))!)
        const r = await would(() => c.claimFees(ref(coin.creator, side), { side: () => side, unsorted: () => 0n, force: true })), in_ = X.collectedFor(coin.creator, r.events)
        line(!r.error && in_ >= due, `claim, ${side === 'build' ? 'all of it for the AI' : 'one half for the AI'} ${place}`, r, `${in_} lamports came in, ${due} waited`)
      })
    }
    await step(`buyback ${place}`, async () => {
      const q = await c.quote(ref(coin.holder), 'buy', 2_000_000n, 100)
      const r = await would(() => c.buyback(ref(coin.holder), 2_000_000n, `prove-${at}`))
      line(!r.error && got(r).coin > 0n, `buyback ${place}`, r, `quoted ${q.amountOut}, got ${got(r).coin}`)
    })
    for (const [what, act] of [
      ['prize to a wallet that never had the coin', () => c.payReward(ref(coin.holder), Keypair.generate().publicKey.toBase58(), 1_000_000n, `prove-${at}`)],
      ['burn', () => c.burn(ref(coin.holder), 1_000_000n, `prove-${at}`)],
      ['money for building', () => c.fundBuild(ref(coin.holder), 1_000_000n, `prove-${at}`)],
    ] as const) await step(`${what} ${place}`, async () => { const r = await would(act); line(!r.error, `${what} ${place}`, r) })

    // ---- The way out after somebody saw the seed ----
    const from = new PublicKey(coin.creator), to = Keypair.generate().publicKey
    await step(`moving ${place}`, async () => {
      const l = (await live(coin.mint, coin.creator))!
      const { bringFees } = await import('../src/lib/server/chain/live')
      const lamports = l.treasury.lamports + waiting(l)
      const money = await together([...bringFees(l, keeper, from), ...(l.treasury.wrapped === null ? moneySteps(l, keeper, from, to, [], lamports) : [])])
      line(!money.error, `fees and all SOL to a new treasury ${place}`, money)
      const share = await together(sharingSteps(l, keeper, from, await rent(1024)))
      line(!share.error, `the creator fees into a sharing ${place}`, share)
      const all = await together([...sharingSteps(l, keeper, from, await rent(1024)), X.giveShares(l.mint, from, to, l.pool !== null)]).catch((e: unknown) => (e instanceof RangeError ? null : Promise.reject(e)))
      if (all) line(!all.error, `the sharing to a new treasury for good ${place}`, all)
      else console.log(`skip  the sharing to a new treasury ${place}: it needs the step before it, and both together are too large for one rehearsal`)
    })
  }
  console.log(bad ? `\n${bad} did not pass.` : '\nEverything that can be rehearsed without money passed.')
  return bad
}

let failed = 1
main().then((bad) => { failed = bad ? 1 : 0 }, (e: unknown) => console.error(`\n${e instanceof Error ? e.stack : String(e)}`)).finally(() => {
  // Windows cannot delete a database that is still open.
  const { __plootDb: open } = globalThis as unknown as { __plootDb?: { isOpen: boolean; close(): void } }
  if (open?.isOpen) open.close()
  rmSync(dir, { recursive: true, force: true })
  process.exit(failed)
})
