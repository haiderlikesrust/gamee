import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, VersionedTransaction } from '@solana/web3.js'
import { blankEconomy } from '../src/lib/rules'
import type { Signable } from '../src/lib/types'

// Proves the real chain code end to end with throwaway keys and test SOL:
// launch, trade, pay in the game, claim, buy coins, pay a prize, burn, pay for
// building. Then it reads all of that back from the chain, as after a restore,
// and moves the treasury to the wallet of a new seed. It reads the balances from
// the chain and checks the fee split to the lamport.
//
//   npm run chain:check                      on devnet
//   npm run chain:check -- --rpc <url>       on another test RPC, such as a local validator
//   npm run chain:check -- --graduate        also fills the curve and trades after bonding (needs $8,000 worth of test SOL)

const { values: args } = parseArgs({ options: { rpc: { type: 'string', default: 'https://api.devnet.solana.com' }, graduate: { type: 'boolean', default: false } } })
const dir = mkdtempSync(path.join(tmpdir(), 'coinop-chain-check-'))
const opsWallet = Keypair.generate().publicKey
const keeper = Keypair.generate()
writeFileSync(path.join(dir, 'keeper.json'), JSON.stringify([...keeper.secretKey]), { mode: 0o600 })
// Set before anything reads the settings, so a real .env.local can never be used here.
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', RPC_URL: args.rpc, SITE_URL: 'https://coinop.example', DATA_DIR: dir, KEEPER_KEYPAIR_PATH: path.join(dir, 'keeper.json'),
  OPS_WALLET: opsWallet.toBase58(), TREASURY_SEED: randomBytes(32).toString('hex'), SESSION_SECRET: randomBytes(32).toString('hex'), PAYOUTS_ENABLED: 'true',
  TRADE_FEE_BPS: '300', START_CAP_USD: '2000', BOND_CAP_USD: '30000', OPS_HAIRCUT_BPS: '1000',
})

const SOL = 1_000_000_000n
const connection = new Connection(args.rpc, 'confirmed')
const started = Date.now()
const say = (text: string) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s  ${text}`)
const sol = (n: bigint) => (Number(n) / 1e9).toFixed(9)

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`Check failed: ${what}`)
  say(`ok  ${what}`)
}
async function refused(what: string, code: string, fn: () => Promise<unknown>) {
  try {
    await fn()
  } catch (e) {
    return check((e as { code?: string }).code === code, `${what}: "${(e as Error).message}"`)
  }
  throw new Error(`Check failed: ${what} was accepted`)
}

/** Polls instead of using a websocket, which many RPC providers and test validators do not offer. */
async function confirmed(signature: string) {
  for (let i = 0; i < 60; i++) {
    const s = (await connection.getSignatureStatuses([signature])).value[0]
    if (s?.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(s.err)}`)
    if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return
    await new Promise((r) => setTimeout(r, 700))
  }
  throw new Error(`Transaction ${signature} was not confirmed within 45 seconds.`)
}

class NeedsFunds extends Error {}

/** Test SOL comes from the faucet, or from a wallet in keys/ that you fill by hand when the faucet is closed. */
async function fund(needed: bigint): Promise<Keypair> {
  const file = path.resolve('keys', 'chain-check-payer.json')
  const saved = existsSync(file) ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file, 'utf8')) as number[])) : null
  const payer = saved ?? Keypair.generate()
  const balance = async () => BigInt(await connection.getBalance(payer.publicKey))
  let refusal = ''
  for (let i = 0; i < 4 && (await balance()) < needed; i++) {
    try {
      await confirmed(await connection.requestAirdrop(payer.publicKey, Number(args.graduate ? needed : SOL)))
    } catch (e) {
      const text = (e as Error).message
      refusal = (/"message":\s*"([^"]+)"/.exec(text)?.[1] ?? text.split('\n')[0]!).slice(0, 300)
      if (/\b410\b|closed/i.test(text)) break
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)))
    }
  }
  if ((await balance()) >= needed) return payer
  if (!saved) {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify([...payer.secretKey]), { flag: 'wx', mode: 0o600 })
  }
  throw new NeedsFunds(`Not enough test SOL. ${refusal ? `The faucet said: "${refusal}" ` : ''}Send ${sol(needed)} devnet SOL to ${payer.publicKey.toBase58()} (https://faucet.solana.com) and run this again. Its key is kept in ${file}.`)
}

async function main() {
  const { get, run } = await import('../src/lib/server/db')
  const { chain } = await import('../src/lib/server/chain')
  const { claimGameFees, syncGame } = await import('../src/lib/server/chain/sync')
  const { finder } = await import('../src/lib/server/chain/find')
  const { mover } = await import('../src/lib/server/chain/move')
  const { env } = await import('../src/lib/server/env')
  const { treasurySecretKey } = await import('../src/lib/server/chain/keys')
  const { treasury: books } = await import('../src/lib/server/ledger')
  const { compareBooks } = await import('../src/lib/server/reconcile')
  const c = chain()

  const creator = Keypair.generate()
  const player = Keypair.generate()
  const winner = Keypair.generate().publicKey.toBase58()
  const spend = args.graduate ? BigInt(Math.ceil(8000 / (await c.solUsd()))) * SOL : SOL
  const payer = await fund(spend + SOL)
  await confirmed(await connection.sendTransaction(new Transaction().add(
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: keeper.publicKey, lamports: SOL / 10n }),
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: creator.publicKey, lamports: SOL / 2n }),
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: player.publicKey, lamports: spend }),
  ), [payer]))
  say(`funded throwaway wallets on ${new URL(args.rpc).host}`)

  /** What the browser does: sign last, send, then hand the signature to the server. */
  async function signAndSend(signable: Signable, who: Keypair): Promise<string> {
    if (signable.kind !== 'transaction') throw new Error('Expected a real transaction.')
    const bytes = Buffer.from(signable.base64, 'base64')
    const tx = VersionedTransaction.deserialize(bytes)
    tx.sign([who])
    const signature = await connection.sendTransaction(tx, { preflightCommitment: 'confirmed', maxRetries: 5 })
    say(`    sent ${signature.slice(0, 12)}... (${bytes.length} of 1232 bytes)`)
    return signature
  }

  const gameId = `check${randomBytes(6).toString('hex')}`
  const p = await c.prepareLaunch({ gameId, creator: creator.publicKey.toBase58(), name: 'Coinop Check Longest Name 32 chr', symbol: 'CHECKCOIN1', metadataUri: `https://coinop.example/api/metadata/${gameId}`, firstBuy: SOL / 10n })
  let treasury = p.treasury
  check(treasury === c.treasuryAddress(p.mint), 'the treasury follows from the seed and the coin alone')
  run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, config, target_usd, created_at)
       VALUES(?,?,'live','check','fps','claude','Chain check','CHECK','','',?,?,?,?,?,?,100000000,?)`, gameId, gameId, JSON.stringify(blankEconomy()), creator.publicKey.toBase58(), treasury, p.mint, p.pool, p.config, Date.now())
  const ref = { gameId, mint: p.mint, pool: p.pool, config: p.config, dammPool: null as string | null, treasury }
  check((await c.pool(ref)) === null, 'the pool does not exist before the creator signs')
  await c.settle(p.signable.intent, await signAndSend(p.signable, creator))
  const launchCost = SOL / 2n - SOL / 10n - (await c.quoteBalance(creator.publicKey.toBase58()))
  check(launchCost < 25_000_000n, `launching cost the creator ${sol(launchCost)} SOL besides the first buy, less than the wallet check asks for`)
  const price = await c.solUsd()
  await syncGame(gameId)
  const row = () => get<{ market_cap_usd: number; volume_usd: number; graduated_at: number | null; damm_pool: string | null }>('SELECT * FROM games WHERE id = ?', gameId)!
  check(row().market_cap_usd > 2000 && row().market_cap_usd < 2100, `launched with a 0.1 SOL first buy, market cap $${row().market_cap_usd.toFixed(0)} at $${price.toFixed(2)} per SOL`)
  check((await c.coinBalance(creator.publicKey.toBase58(), p.mint)) > 0n, 'the creator holds the coins from the first buy')

  let fees = SOL / 10n * 3n / 100n
  let trades = 1n
  async function trade(who: Keypair, side: 'buy' | 'sell', amount: bigint) {
    const { signable, quote } = await c.prepareSwap(ref, who.publicKey.toBase58(), side, amount, 100)
    const before = await c.coinBalance(who.publicKey.toBase58(), p.mint)
    await c.settle(signable.intent, await signAndSend(signable, who))
    const moved = (await c.coinBalance(who.publicKey.toBase58(), p.mint)) - before
    check(moved === (side === 'buy' ? BigInt(quote.amountOut) : -amount), `${side} moved exactly the quoted ${Number(moved) / 1e6} coins, fee ${sol(BigInt(quote.feeQuote))} SOL`)
    fees += BigInt(quote.feeQuote)
    trades++
  }
  await trade(player, 'buy', SOL / 2n)
  await trade(player, 'sell', (await c.coinBalance(player.publicKey.toBase58(), p.mint)) / 3n)

  const cost = 1_234_567_890n
  const me = player.publicKey.toBase58()
  const paid = await c.preparePurchase(ref, me, cost, 'check:sword')
  const signature = await signAndSend(paid, player)
  await c.settle(paid.intent, signature)
  check((await c.coinBalance(treasury, p.mint)) === cost, 'the game treasury received exactly the item price')
  const again = await c.preparePurchase(ref, me, cost, 'check:sword')
  await refused('one payment cannot buy two items', 'mismatch', () => c.settle(again.intent, signature))
  const other = await c.prepareSwap(ref, me, 'buy', SOL / 100n, 100)
  await refused('a payment cannot stand in for a trade', 'mismatch', () => c.settle(other.signable.intent, signature))

  const state = (await c.pool(ref))!
  check(state.totalFeesQuote === fees, `the chain counted ${sol(fees)} SOL in fees, the same as the quotes`)

  async function claim(label: string, expected: bigint, tolerance: bigint) {
    const before = { ops: await c.quoteBalance(opsWallet.toBase58()), treasury: await c.quoteBalance(treasury) }
    check(await claimGameFees(gameId, { force: true }), `${label}: claimed`)
    const ops = (await c.quoteBalance(opsWallet.toBase58())) - before.ops
    const game = (await c.quoteBalance(treasury)) - before.treasury
    const near = (a: bigint) => (a > expected ? a - expected : expected - a) <= tolerance
    check(near(ops), `${label}: OPS_WALLET got ${sol(ops)} SOL, 50% of 80% of the fee (expected ${sol(expected)})`)
    check(near(game), `${label}: game treasury got ${sol(game)} SOL, 50% of 80% of the fee`)
    const booked = get<{ quote: string }>(`SELECT quote FROM ledger WHERE game_id = ? AND kind = 'ops_fee' ORDER BY id DESC LIMIT 1`, gameId)
    check(BigInt(booked!.quote) === ops, `${label}: the ledger has the same amount`)
  }
  // Each trade rounds twice, by less than one lamport each time.
  await claim('curve fees', (fees * 80n) / 100n / 2n, trades * 2n)
  check(!(await claimGameFees(gameId, { force: true })), 'a second claim finds nothing')

  const bought = await c.buyback(ref, SOL / 1000n, `${gameId}-buy`)
  const twice = await c.buyback(ref, SOL / 1000n, `${gameId}-buy`)
  check(bought.coinOut > 0n && twice.signature === bought.signature && (await c.coinBalance(treasury, p.mint)) === cost + bought.coinOut, `the treasury bought ${Number(bought.coinOut) / 1e6} coins, once`)
  trades++
  const reward = await c.payReward(ref, winner, 5_000_000n, `${gameId}-1`)
  const repeat = await c.payReward(ref, winner, 5_000_000n, `${gameId}-1`)
  check(reward.signature === repeat.signature && (await c.coinBalance(winner, p.mint)) === 5_000_000n, 'a prize paid twice only pays once')

  const supply = async () => BigInt((await connection.getTokenSupply(new PublicKey(p.mint))).value.amount)
  const [held, all] = [await c.coinBalance(treasury, p.mint), await supply()]
  const burn = await c.burn(ref, 1_000_000n, `${gameId}-burn`)
  check((await c.burn(ref, 1_000_000n, `${gameId}-burn`)).signature === burn.signature, 'burning the same coins twice burns them once')
  check(held - (await c.coinBalance(treasury, p.mint)) === 1_000_000n && all - (await supply()) === 1_000_000n, 'burned coins left the treasury and the supply')
  const ops = await c.quoteBalance(opsWallet.toBase58())
  const build = await c.fundBuild(ref, SOL / 1000n, `${gameId}-build`)
  check((await c.fundBuild(ref, SOL / 1000n, `${gameId}-build`)).signature === build.signature && (await c.quoteBalance(opsWallet.toBase58())) - ops === SOL / 1000n, 'money for building reached OPS_WALLET once, to the lamport')
  await syncGame(gameId)
  check(books(gameId).quote > 0n && row().volume_usd > 0, `synced: volume $${row().volume_usd.toFixed(2)}`)

  /** As after a restore. Only the fee claims were written down here, so everything else has to be found on the chain. */
  async function compare(label: string) {
    // The list of what a wallet did can be a few seconds behind.
    await new Promise((r) => setTimeout(r, 5000))
    const found = await compareBooks(gameId, true)
    const [says, quote, coin] = [books(gameId), await c.quoteBalance(treasury), await c.coinBalance(treasury, p.mint)]
    check(says.quote === quote && says.coin === coin, `${label}: the books say exactly what is in the wallet, ${sol(quote)} SOL and ${coin} coin units`)
    return found
  }
  await confirmed(await connection.sendTransaction(new Transaction().add(
    SystemProgram.transfer({ fromPubkey: new PublicKey(treasury), toPubkey: creator.publicKey, lamports: SOL / 1000n }),
  ), [creator, Keypair.fromSecretKey(treasurySecretKey(p.mint, treasury))]))
  const found = await compare('compared with the chain')
  check(found.prizes === 1 && found.moves === 3 && found.sentIn === 1 && found.byHand === 1 && found.fees === 0 && !found.notes.length, 'it found the prize, the buyback, the burn, the build money, the payment in the shop and what left by hand')
  const nothing = await compareBooks(gameId, true)
  check(nothing.prizes + nothing.moves + nothing.sentIn + nothing.byHand + nothing.fees === 0, 'comparing again finds nothing new')

  /** Somebody has seen the seed. waiting: fees that nobody has claimed yet, they go along with the right to them. */
  async function newSeed(label: string, waiting: bigint) {
    const holds = async (who: string) => `${sol(await c.quoteBalance(who))} SOL and ${await c.coinBalance(who, p.mint)} coin units`
    const [old, had] = [treasury, await holds(treasury)]
    Object.assign(env(), { TREASURY_SEED_OLD: env().TREASURY_SEED, TREASURY_SEED: randomBytes(32).toString('hex') })
    ref.treasury = treasury = c.treasuryAddress(p.mint)
    const { left } = await (await mover()).move({ coin: (await (await finder({ coin: p.mint })).coin(p.mint))!, gameId, from: old, to: treasury })
    if (left) say(`    ${left}`)
    check((await holds(treasury)) === had && (await c.quoteBalance(old)) === 0n, `${label}: ${had} went to the wallet of a new seed`)
    run('UPDATE games SET treasury = ? WHERE id = ?', treasury, gameId)
    const before = fees
    await trade(player, 'buy', SOL / 20n)
    await claim(`${label}, new seed`, ((waiting + fees - before) * 80n) / 100n / 2n, 10n)
    await compare(`${label}, new seed`)
  }
  // The buyback paid 3% too, and nothing was claimed since.
  await newSeed('on the curve', (SOL / 1000n * 3n) / 100n)

  if (args.graduate) {
    await trade(player, 'buy', state.quoteTarget / 2n)
    // The last buy asks for more than the curve can take. It fills the curve and the rest never leaves the wallet.
    const end = await c.prepareSwap(ref, me, 'buy', state.quoteTarget, 100)
    check(BigInt(end.quote.amountIn) < state.quoteTarget, `the last buy is cut from ${sol(state.quoteTarget)} to the ${sol(BigInt(end.quote.amountIn))} SOL that still fits`)
    await c.settle(end.signable.intent, await signAndSend(end.signable, player))
    await refused('trading pauses while a bonded coin moves', 'graduating', () => c.quote(ref, 'buy', SOL, 100))
    for (let i = 0; i < 60 && !row().graduated_at; i++) {
      await new Promise((r) => setTimeout(r, 2000))
      await syncGame(gameId)
    }
    check(row().graduated_at !== null, `bonded into DAMM v2 pool ${row().damm_pool}`)
    ref.dammPool = row().damm_pool
    await claimGameFees(gameId, { force: true })
    const base = (await c.pool(ref))!.totalFeesQuote
    fees = base
    await trade(player, 'buy', SOL)
    await trade(player, 'sell', (await c.coinBalance(me, p.mint)) / 10n)
    const pool = (await c.pool(ref))!
    check(pool.totalFeesQuote === fees, 'the DAMM v2 pool counted the same fees as the quotes')
    await claim('DAMM v2 fees', ((fees - base) * 80n) / 100n / 2n, 10n)
    await newSeed('after bonding', 0n)
  }
}

main().finally(async () => {
  // Windows cannot delete a database that is still open.
  const { __coinopDb: open } = globalThis as unknown as { __coinopDb?: { isOpen: boolean; close(): void } }
  if (open?.isOpen) open.close()
  rmSync(dir, { recursive: true, force: true })
}).then(() => {
  say('All chain checks passed.')
  process.exit(0)
}, (e: unknown) => {
  console.error(`\n${e instanceof NeedsFunds ? e.message : e instanceof Error ? e.stack : String(e)}`)
  process.exit(1)
})
