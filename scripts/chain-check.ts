import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, VersionedTransaction } from '@solana/web3.js'
import { blankEconomy } from '../src/lib/rules'
import type { Signable } from '../src/lib/types'
import type { ClaimSide } from '../src/lib/server/chain/types'

// Plays the whole life of a coin through the site's own chain code with throwaway keys and test SOL: launch, trade, pay in
// the game, claim before and after the first version, a stranger who collects for us, buy coins, pay a prize, burn, pay for
// building. Then it reads all of that back from the chain, and moves the treasury to the wallet of a new seed.
// Every amount is compared with what the chain says, to the lamport. scripts/chain-prove.ts does without money, on mainnet.
//
//   npm run chain:check                      on devnet
//   npm run chain:check -- --rpc <url>       on another test RPC, such as a local validator
//   npm run chain:check -- --full            also fills the curve and goes on after the move to PumpSwap (needs 100 test SOL)

const { values: args } = parseArgs({ options: { rpc: { type: 'string', default: 'https://api.devnet.solana.com' }, full: { type: 'boolean', default: false } } })
const dir = mkdtempSync(path.join(tmpdir(), 'ploot-chain-check-'))
const opsWallet = Keypair.generate().publicKey
const keeper = Keypair.generate()
writeFileSync(path.join(dir, 'keeper.json'), JSON.stringify([...keeper.secretKey]), { mode: 0o600 })
// Set before anything reads the settings, so a real .env.local can never be used here.
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', RPC_URL: args.rpc, SITE_URL: 'https://ploot.games', DATA_DIR: dir, KEEPER_KEYPAIR_PATH: path.join(dir, 'keeper.json'),
  OPS_WALLET: opsWallet.toBase58(), TREASURY_SEED: randomBytes(32).toString('hex'), SESSION_SECRET: randomBytes(32).toString('hex'), PAYOUTS_ENABLED: 'true',
  TREASURY_SEED_OLD: '', OPS_HAIRCUT_BPS: '1000',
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
      await confirmed(await connection.requestAirdrop(payer.publicKey, Number(args.full ? needed : SOL)))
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
  const { finder, treasuryNow } = await import('../src/lib/server/chain/find')
  const { mover } = await import('../src/lib/server/chain/move')
  const { env } = await import('../src/lib/server/env')
  const { liveReader } = await import('../src/lib/server/chain/live')
  const X = await import('../src/lib/server/chain/pump-ix')
  const c = chain(), { live, rent } = liveReader(connection, async () => {})

  const creator = Keypair.generate(), player = Keypair.generate(), stranger = Keypair.generate(), winner = Keypair.generate().publicKey.toBase58(), me = player.publicKey.toBase58(), opsAddress = opsWallet.toBase58()
  const spend = args.full ? 100n * SOL : SOL, payer = await fund(spend + 2n * SOL), wallet = await rent(0)
  await confirmed(await connection.sendTransaction(new Transaction().add(
    ...([[keeper.publicKey, SOL / 10n], [creator.publicKey, SOL / 2n], [stranger.publicKey, SOL / 10n], [player.publicKey, spend]] as const)
      .map(([to, lamports]) => SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: to, lamports })),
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

  // ---- Launch ----
  const gameId = `check${randomBytes(6).toString('hex')}`
  const p = await c.prepareLaunch({ gameId, creator: creator.publicKey.toBase58(), name: 'Ploot Check Longest Name 32 char', symbol: 'CHECKCOIN1', metadataUri: 'https://ploot.games/m/', firstBuy: SOL / 10n })
  const mint = new PublicKey(p.mint)
  let treasury = p.treasury
  check(treasury === c.treasuryAddress(p.mint), 'the treasury follows from the seed and the coin alone')
  run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, target_usd, created_at)
       VALUES(?,?,'live','check','fps','claude','Chain check','CHECK','','',?,?,?,?,?,100000000,?)`, gameId, gameId, JSON.stringify(blankEconomy()), creator.publicKey.toBase58(), treasury, p.mint, p.pool, Date.now())
  const ref = { gameId, mint: p.mint, pool: p.pool, ammPool: null as string | null, treasury, road: 'own' as 'own' | 'shared', origin: 'launched' as const }
  const state = async () => (await c.pool(ref))!
  check((await c.pool(ref)) === null, 'the coin does not exist before the creator signs')
  await c.settle(p.signable.intent, await signAndSend(p.signable, creator))
  const paid = SOL / 2n - SOL / 10n - (await c.quoteBalance(creator.publicKey.toBase58()))
  check(paid <= BigInt((await c.launchTerms()).launchCost), `launching cost the creator ${sol(paid)} SOL besides the first buy, no more than the page says`)
  check((await c.coinBalance(creator.publicKey.toBase58(), p.mint)) > 0n, 'the creator holds the coins from the first buy')
  check((await state()).road === 'own' && (await state()).place === 'curve', 'the creator fees belong to the treasury')

  // ---- Trades ----
  async function trade(who: Keypair, side: 'buy' | 'sell', amount: bigint) {
    const at = who.publicKey.toBase58(), { signable, quote } = await c.prepareSwap(ref, at, side, amount, 100), before = await c.coinBalance(at, p.mint)
    await c.settle(signable.intent, await signAndSend(signable, who))
    const moved = (await c.coinBalance(at, p.mint)) - before
    check(moved === (side === 'buy' ? BigInt(quote.amountOut) : -amount), `${side} moved exactly the quoted ${Number(moved) / 1e6} coins, fee ${sol(BigInt(quote.feeQuote))} SOL`)
  }
  await trade(player, 'buy', SOL / 2n)
  await trade(player, 'sell', (await c.coinBalance(me, p.mint)) / 3n)

  const cost = 1_234_567_890n, order = await c.preparePurchase(ref, me, cost, 'check:sword'), payment = await signAndSend(order, player)
  await c.settle(order.intent, payment)
  check((await c.coinBalance(treasury, p.mint)) === cost, 'the game treasury received exactly the item price')
  const again = await c.preparePurchase(ref, me, cost, 'check:sword')
  await refused('one payment cannot buy two items', 'mismatch', () => c.settle(again.intent, payment))
  const other = await c.prepareSwap(ref, me, 'buy', SOL / 100n, 100)
  await refused('a payment cannot stand in for a trade', 'mismatch', () => c.settle(other.signable.intent, payment))

  // ---- Claims ----
  /** What the books say came in and was not divided. Here it is kept in one number. */
  let unsorted = 0n
  async function claim(label: string, side: ClaimSide) {
    const [due, had, held] = [(await state()).claimable, await c.quoteBalance(opsAddress), await c.quoteBalance(treasury)]
    const r = await c.claimFees(ref, { side: () => side, unsorted: () => unsorted, force: true })
    if (!r) throw new Error(`Check failed: ${label} found nothing`)
    const all = due + unsorted, room = held + due - wallet, half = all / 2n < room ? all / 2n : room, ops = (await c.quoteBalance(opsAddress)) - had
    check(r.collected === due, `${label}: ${sol(due)} SOL came in`)
    check(ops === r.ops && ops === r.terms.ops && (side === 'split' ? r.terms.income === all && ops === half : ops === r.terms.income && ops <= all), `${label}: ${side === 'build' ? 'all of it but the rent went' : half < all / 2n ? 'as much of one half as can leave the wallet went' : 'exactly half went'} to the expenses address, ${sol(ops)} SOL`)
    check((await c.quoteBalance(treasury)) - held === due - ops, `${label}: the rest is in the treasury`)
    unsorted = all - r.terms.income
    // Until it is in the books, the same claim comes back.
    check((await c.claimFees(ref, { side: () => 'split', unsorted: () => 0n, force: true }))?.signature === r.signature, `${label}: before it is booked, asking again gives the same one`)
    run(`INSERT INTO ledger(game_id, account, kind, usd, quote, ref, created_at) VALUES(?, 'ops', 'ops_fee', 0, ?, ?, ?)`, gameId, String(ops), r.signature, Date.now())
    check((await c.claimFees(ref, { side: () => side, unsorted: () => 0n, force: true })) === null, `${label}: after that there is nothing more`)
  }
  // The expenses address is empty, and Solana refuses a first payment below its rent.
  if ((await state()).claimable < 2n * wallet) await trade(player, 'buy', SOL / 4n)
  await claim('first claim', 'build')
  check((await c.quoteBalance(treasury)) === wallet && unsorted === wallet, `the treasury kept ${sol(wallet)} SOL, which its account needs, and the next claim divides it`)
  await trade(player, 'buy', SOL / 20n)
  await claim('claim after the first version', 'split')

  /** Anybody can collect the fees of anybody. */
  async function collectedByStranger(at: 'curve' | 'pool') {
    const l = (await live(p.mint, treasury))!, before = await c.quoteBalance(treasury), due = (await state()).claimable, owner = new PublicKey(treasury), s = stranger.publicKey
    const steps = l.road === 'own' ? [at === 'curve' ? X.sweepCurve(mint, s, owner) : X.sweepPool(mint, s, owner), ...(at === 'pool' ? [X.joinVaults(s, owner)] : []), X.collect(owner)]
      : [...(at === 'curve' ? [X.sweepCurve(mint, s, l.earner)] : [X.sweepPool(mint, s, l.earner), X.joinVaults(s, l.earner)]), X.distribute(mint, s, [owner])]
    // Without a wrapped account the money arrives plain. With one it would arrive wrapped, so the stranger opens it first.
    await confirmed(await connection.sendTransaction(new Transaction().add(X.openAccount(s, owner, X.SOL, X.SOL_PROGRAM), ...steps), [stranger]))
    check((await c.spendable(ref)) >= before - wallet + due, `a stranger collected ${sol(due)} SOL for the treasury`)
    unsorted += due
  }
  await trade(player, 'buy', SOL / 20n)
  await collectedByStranger('curve')
  await trade(player, 'buy', SOL / 20n)
  await (async () => {
    const [due, had] = [(await state()).claimable, await c.quoteBalance(opsAddress)], r = (await c.claimFees(ref, { side: () => 'split', unsorted: () => unsorted, force: true }))!
    check(r.terms.income === due + unsorted && (await c.quoteBalance(opsAddress)) - had === r.terms.income / 2n, 'the next claim divides that too')
    unsorted = 0n
    run(`INSERT INTO ledger(game_id, account, kind, usd, quote, ref, created_at) VALUES(?, 'ops', 'ops_fee', 0, ?, ?, ?)`, gameId, String(r.ops), r.signature, Date.now())
  })()

  // ---- What a treasury does ----
  async function moves(label: string) {
    const [quote, coins, gas] = [await c.quoteBalance(treasury), await c.coinBalance(treasury, p.mint), await c.quoteBalance(keeper.publicKey.toBase58())], amount = SOL / 2000n
    const bought = await c.buyback(ref, amount, `${gameId}-buy-${label}`), twice = await c.buyback(ref, amount, `${gameId}-buy-${label}`)
    check(bought.coinOut > 0n && twice.signature === bought.signature && (await c.coinBalance(treasury, p.mint)) === coins + bought.coinOut, `${label}: the treasury bought ${Number(bought.coinOut) / 1e6} coins, once`)
    check(quote - (await c.quoteBalance(treasury)) === amount, `${label}: it paid exactly ${sol(amount)} SOL, and the keeper paid the rest, ${sol(gas - (await c.quoteBalance(keeper.publicKey.toBase58())))} SOL`)
    const before = await c.coinBalance(winner, p.mint), reward = await c.payReward(ref, winner, 5_000_000n, `${gameId}-${label}`), repeat = await c.payReward(ref, winner, 5_000_000n, `${gameId}-${label}`)
    check(reward.signature === repeat.signature && (await c.coinBalance(winner, p.mint)) - before === 5_000_000n, `${label}: a prize paid twice only pays once`)
    const supply = async () => BigInt((await connection.getTokenSupply(mint)).value.amount), [held, all] = [await c.coinBalance(treasury, p.mint), await supply()]
    const burn = await c.burn(ref, 1_000_000n, `${gameId}-burn-${label}`)
    check((await c.burn(ref, 1_000_000n, `${gameId}-burn-${label}`)).signature === burn.signature && held - (await c.coinBalance(treasury, p.mint)) === 1_000_000n && all - (await supply()) === 1_000_000n, `${label}: burned coins left the treasury and the supply, once`)
    const ops = await c.quoteBalance(opsAddress), sent = await c.fundBuild(ref, amount, `${gameId}-build-${label}`)
    check((await c.fundBuild(ref, amount, `${gameId}-build-${label}`)).signature === sent.signature && (await c.quoteBalance(opsAddress)) - ops === amount, `${label}: money for building arrived once, to the lamport`)
    return [bought.signature, reward.signature, burn.signature, sent.signature]
  }
  // Fees of so few trades are too little to do anything with, so somebody sends the game something.
  await confirmed(await connection.sendTransaction(new Transaction().add(SystemProgram.transfer({ fromPubkey: stranger.publicKey, toPubkey: new PublicKey(treasury), lamports: SOL / 100n })), [stranger]))
  const four = await moves('on the curve')

  // ---- Read back, as after a restore ----
  async function readBack(label: string) {
    const all = await c.mentions(ref, { wallet: null, coins: null }, true), did = await c.readTreasury(ref, all.map((x) => x.signature))
    const [quote, coin] = [did.reduce((n, x) => n + x.quote, 0n), did.reduce((n, x) => n + x.coin, 0n)]
    const lamports = await c.quoteBalance(treasury), l = (await live(p.mint, treasury))!
    // The rent of the account for wrapped SOL counts from the moment on in which that is closed.
    check(quote === lamports + (l.treasury.wrapped ?? 0n) && coin === (await c.coinBalance(treasury, p.mint)), `${label}: ${did.length} transactions add up to what the treasury holds`)
    return did
  }
  const did = await readBack('read back')
  check(four.every((s) => did.find((x) => x.signature === s)?.signed) && did.filter((x) => x.claim?.side === 'build').length === 1 && did.filter((x) => x.claim?.side === 'split').length === 2 && did.filter((x) => x.collected > 0n).length === 4,
    'every claim, purchase, prize and burn is known by its memo, and so is what a stranger collected')

  // ---- Volume ----
  const { marks, whole } = await c.newTrades(ref, { pool: null, signature: null, slot: 0, seen: [] }), read = (await c.readTrades(ref, marks)).flatMap((x) => x ?? [])
  let last = null as null | { coin: bigint; quote: bigint }, holes = 0
  for (const t of read) { if (last && (last.coin !== t.before.coin || last.quote !== t.before.quote)) holes++; last = t.after }
  check(whole && read.length > 5 && holes === 0 && String(last!.quote) === (await state()).mark.quote, `${read.length} trades read back join up without a hole and end where the curve is`)

  /** Somebody has seen the seed. */
  async function newSeed(label: string) {
    const holds = async (who: string) => ({ sol: await c.quoteBalance(who), coins: await c.coinBalance(who, p.mint) }), old = treasury, l = (await live(p.mint, old))!, had = await holds(old), due = (await state()).claimable
    const wrapped = l.treasury.wrapped === null ? 0n : BigInt(await connection.getBalance(X.solAccountOf(new PublicKey(old))))
    Object.assign(env(), { TREASURY_SEED_OLD: env().TREASURY_SEED, TREASURY_SEED: randomBytes(32).toString('hex') })
    ref.treasury = treasury = c.treasuryAddress(p.mint)
    const f = await finder({ coins: [p.mint] }), done = await (await mover()).move({ coin: (await f.coin(p.mint))!, gameId, from: old, to: treasury })
    if (done.left) say(`    ${done.left}`)
    const now = await holds(treasury)
    check(now.sol === had.sol + wrapped + due && now.coins === had.coins && (await c.quoteBalance(old)) === 0n, `${label}: ${sol(now.sol)} SOL and ${now.coins} coin units went to the wallet of a new seed`)
    const found = (await f.coin(p.mint))!, who = await treasuryNow(f, found)
    return { ...done, road: found.road, address: who?.address }
  }
  const moved = await newSeed(args.full ? 'on the curve' : 'new seed')
  check(moved.left === null && moved.road === 'shared' && moved.address === treasury, 'the creator fees come to the new wallet, through a fee sharing')
  ref.road = 'shared'
  check((await state()).road === 'shared', 'and the site knows that road')
  await trade(player, 'buy', SOL / 20n)
  await claim('claim through the sharing', 'split')
  run('UPDATE games SET treasury = ? WHERE id = ?', treasury, gameId)

  if (args.full) {
    const { quoteTarget, quoteRaised } = await state(), end = await c.prepareSwap(ref, me, 'buy', quoteTarget - quoteRaised + 5n * SOL, 100)
    check(end.quote.fills, 'the site knows that this buy fills the curve')
    const before = await c.coinBalance(me, p.mint)
    await c.settle(end.signable.intent, await signAndSend(end.signable, player))
    check((await c.coinBalance(me, p.mint)) - before === BigInt(end.quote.amountOut), 'it brought exactly the quoted coins, from the curve and from what comes after it')
    check((await state()).place === 'moving', 'the coin is moving')
    await refused('trading waits meanwhile', 'graduating', () => c.quote(ref, 'buy', SOL, 100))
    // A local chain has no bot of pump.fun, so it is asked to do that part. Every other one does not know the word.
    await fetch(args.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'svm_move', params: [p.mint] }) }).catch(() => null)
    for (let i = 0; i < 60 && (await state()).place !== 'pool'; i++) await new Promise((r) => setTimeout(r, 2000))
    const s = await state()
    check(s.place === 'pool' && s.ammPool !== null && s.road === 'shared', `it trades on PumpSwap at ${s.ammPool}, and pays ${s.fees.creatorBps / 100}% to the game`)
    ref.ammPool = s.ammPool
    await trade(player, 'buy', SOL)
    await trade(player, 'sell', (await c.coinBalance(me, p.mint)) / 10n)
    await claim('claim after the move', 'split')
    await trade(player, 'buy', SOL)
    await collectedByStranger('pool')
    await trade(player, 'buy', SOL)
    await claim('claim after a stranger', 'split')
    await moves('on PumpSwap')
    const list = await c.newTrades(ref, { pool: null, signature: null, slot: 0, seen: [] }), more = (await c.readTrades(ref, list.marks)).flatMap((x) => x ?? [])
    check(more.length > 5, `${more.length} trades read back`)
    const second = await newSeed('second seed')
    check(second.left !== null, 'the money goes along a second time, the right to the fees does not, and it says so')
  }
}

main().finally(async () => {
  // Windows cannot delete a database that is still open.
  const { __plootDb: open } = globalThis as unknown as { __plootDb?: { isOpen: boolean; close(): void } }
  if (open?.isOpen) open.close()
  rmSync(dir, { recursive: true, force: true })
}).then(() => {
  say('All chain checks passed.')
  process.exit(0)
}, (e: unknown) => {
  console.error(`\n${e instanceof NeedsFunds ? e.message : e instanceof Error ? e.stack : String(e)}`)
  process.exit(1)
})
