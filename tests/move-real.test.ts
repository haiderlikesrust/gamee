import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Keypair, PublicKey, SystemInstruction, SystemProgram, type TransactionInstruction, type VersionedTransaction } from '@solana/web3.js'
import { afterAll, beforeEach, expect, test } from 'vitest'
import { COIN_PROGRAM, SOL, accountOf, curveVaultOf, poolVaultOf, sharingOf, solAccountOf } from '../src/lib/server/chain/pump-ix'
import { fakeChain, names, steps } from './fake-chain'

// What move-treasuries sends to the real programs. Nothing here runs them. scripts/chain-check.ts does, on a chain where
// nothing is worth anything.

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-move-real-'))
const fake = await fakeChain()
const keeper = Keypair.generate()
writeFileSync(path.join(DATA, 'keeper.json'), JSON.stringify([...keeper.secretKey]))
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'https://ploot.example', RPC_URL: fake.url, OPS_WALLET: Keypair.generate().publicKey.toBase58(),
  KEEPER_KEYPAIR_PATH: path.join(DATA, 'keeper.json'), TREASURY_SEED: 'n'.repeat(32), TREASURY_SEED_OLD: 'o'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'false',
})
const { db, run } = await import('../src/lib/server/db')
const { treasuryAddresses } = await import('../src/lib/server/chain/keys')
const { finder } = await import('../src/lib/server/chain/find')
const { mover } = await import('../src/lib/server/chain/move')
const { moveOne, tasks } = await import('../src/lib/server/move-treasuries')
afterAll(() => { fake.close(); db().close(); rmSync(DATA, { recursive: true, force: true }) })
beforeEach(() => { fake.sent.length = 0; fake.onSend(undefined) })

const key = () => Keypair.generate().publicKey
const signers = (tx: VersionedTransaction) => tx.message.staticAccountKeys.slice(0, tx.message.header.numRequiredSignatures).map((k) => k.toBase58())
const lamportsTo = (tx: VersionedTransaction, to: PublicKey) => steps(tx).filter((i) => i.programId.equals(SystemProgram.programId)).map((i) => SystemInstruction.decodeTransfer(i)).filter((t) => t.toPubkey.equals(to)).map((t) => t.lamports)

function treasury(more: { fees?: number; moved?: boolean } = {}) {
  const mint = key(), [now, old] = treasuryAddresses(mint.toBase58()).map((a) => new PublicKey(a)) as [PublicKey, PublicKey]
  fake.coin({ mint, creator: old, wallet: key(), at: 1, name: 'Neon', symbol: 'NEON', ...more })
  return { mint, now, old }
}
type Game = ReturnType<typeof treasury>
const search = () => finder({ coins: mints })
const mints: string[] = []
const task = async ({ mint }: Game) => { mints.splice(0, 9, mint.toBase58()); return (await tasks(await search())).find((t) => t.coin.mint === mint.toBase58())! }
const move = async (g: Game) => { const t = await task(g); return moveOne(await search(), await mover(), t) }

/** Does to the accounts what the programs would do. */
function plays(g: Game) {
  fake.onSend((tx) => {
    const did = names(tx)
    if (did.includes('send SOL') && lamportsTo(tx, g.now).length) { fake.accounts.delete(g.old.toBase58()); fake.sol(g.now, Number(lamportsTo(tx, g.now)[0]!)) }
    for (const i of steps(tx)) if (i.data[0] === 12 && i.programId.equals(COIN_PROGRAM)) { fake.accounts.delete(i.keys[0]!.pubkey.toBase58()); fake.token(g.now, g.mint, i.data.readBigUInt64LE(1)) }
    if (did.includes('fees.create_fee_sharing_config')) { fake.coin({ mint: g.mint, creator: sharingOf(g.mint), wallet: key(), at: 1, name: 'Neon', symbol: 'NEON' }); fake.share(g.mint, g.old, g.old, false) }
    if (did.includes('fees.update_fee_shares_v2')) fake.share(g.mint, g.old, g.now, true)
  })
}

test('money goes first, with the fees that wait, and the keeper pays for all of it', async () => {
  const g = treasury({ fees: 700 }), { mint, now, old } = g
  fake.sol(old, 5_000_000)
  const [a, b] = [fake.token(old, mint, 40n), fake.token(old, mint, 2n, COIN_PROGRAM, key())]
  const t = await task(g)
  expect(t).toMatchObject({ moved: false, done: false, old: { quote: 5_000_000n, coin: 42n, unclaimed: 700n } })
  const out = await moveOne(await search(), await mover(), t)
  expect(out.error).toBeNull()
  const tx = fake.sent[0]!
  expect(signers(tx)).toEqual([keeper.publicKey.toBase58(), old.toBase58()])
  expect(tx.serialize().length).toBeLessThanOrEqual(1232)
  expect(names(tx)).toEqual(['pump.sweep_creator_fee', 'pump.collect_creator_fee_v2', 'open', 'send coins', 'close', 'send coins', 'close', 'send SOL', `ploot:moved:${t.id}`])
  expect(lamportsTo(tx, now)).toEqual([5_000_700n])
  const [, , open, send1, close1, send2, close2] = steps(tx) as TransactionInstruction[], to = accountOf(mint, now, COIN_PROGRAM)
  expect(open!.keys[1]!.pubkey.equals(to)).toBe(true)
  for (const [send, close, from, amount] of [[send1, close1, a, 40n], [send2, close2, b, 2n]] as const) {
    expect([send!.data.readBigUInt64LE(1), send!.data[9]]).toEqual([amount, 6])
    expect(send!.keys.slice(0, 4).map((k) => k.pubkey.toBase58())).toEqual([from, mint, to, old].map(String))
    // The rent of the closed account goes to the keeper, who paid for it.
    expect([close!.keys[0]!.pubkey.toBase58(), close!.keys[1]!.pubkey.toBase58()]).toEqual([from.toBase58(), keeper.publicKey.toBase58()])
  }
  // The chain does not say that it happened, so it does not count as done.
  expect(out.task.done).toBe(false)
})

test('the right to the fees goes through a fee sharing that names only the new wallet', async () => {
  const g = treasury(), { mint, now, old } = g
  fake.sol(old, 5_000_000)
  fake.token(old, mint, 40n)
  plays(g)
  const out = await move(g)
  expect(out).toMatchObject({ error: null, left: null, task: { moved: true, done: true } })
  expect(fake.sent.map((tx) => names(tx).filter((n) => /^(fees|pump|amm)\./.test(n)))).toEqual([[], ['fees.create_fee_sharing_config'], ['fees.update_fee_shares_v2']])
  // The creator has to pay the rent of the sharing, and gets it from the keeper: nothing of the game's money goes into it.
  expect(lamportsTo(fake.sent[1]!, old)).toHaveLength(1)
  const give = steps(fake.sent[2]!).at(-1)!
  expect(give.data.subarray(8).toString('hex')).toBe(`01000000${now.toBuffer().toString('hex')}1027`)
  expect(give.keys.at(-1)!.pubkey.equals(old)).toBe(true)
  const f = await search()
  expect(await f.coin(mint.toBase58())).toMatchObject({ creator: now.toBase58(), road: 'shared' })
})

test('fees that cannot be fetched do not keep the rest in the old wallet', async () => {
  const g = treasury({ fees: 900 }), { now, old } = g
  fake.sol(old, 5_000_000)
  fake.token(old, g.mint, 40n)
  fake.onSend((tx) => { if (names(tx).some((n) => n.startsWith('pump.') || n.startsWith('fees.'))) throw new Error('Simulation failed: custom program error: 0x1786') })
  const out = await move(g)
  expect(out.error).toBeNull()
  expect(out.left).toMatch(/^Fees that were still waiting did not come along: Simulation failed: custom program error: 0x1786\. The right to its fees did not move/)
  expect(out.task).toMatchObject({ moved: false, done: false })
  expect(names(fake.sent[0]!)).toEqual(['open', 'send coins', 'close', 'send SOL', expect.stringMatching(/^ploot:moved:/)])
  expect(lamportsTo(fake.sent[0]!, now)).toEqual([5_000_000n])
})

test('on PumpSwap: fees come from the pool, over both vaults, and wrapped SOL goes along', async () => {
  const g = treasury({ moved: true, fees: 800 }), { now, old } = g
  fake.sol(old, 1_000_000)
  fake.vault(old, 50)
  fake.token(poolVaultOf(old), SOL, 5n)
  const purse = fake.accounts.get(fake.token(old, SOL, 9n).toBase58())!
  const t = await task(g)
  expect(t.old).toMatchObject({ quote: 1_000_009n, unclaimed: 855n })
  await moveOne(await search(), await mover(), t)
  expect(names(fake.sent[0]!)).toEqual(['amm.sweep_creator_fee', 'amm.transfer_creator_fees_to_pump_v2', 'pump.collect_creator_fee_v2', 'close', 'send SOL', `ploot:moved:${t.id}`])
  // With the rent of the account that held the wrapped SOL.
  expect(lamportsTo(fake.sent[0]!, now)).toEqual([1_000_000n + BigInt(purse.lamports) + 855n])
  expect(steps(fake.sent[0]!)[3]!.keys[0]!.pubkey.equals(solAccountOf(old))).toBe(true)
})

test('a coin that never had a claim is found through the database', async () => {
  const g = treasury({ fees: 700 }), mint = g.mint.toBase58()
  expect(await tasks(await finder())).toEqual([])
  run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, target_usd, created_at) VALUES('q','q','live','','fps','claude','Quiet','Q','','','{}','c',?,?,'p',1,1)`, g.old.toBase58(), mint)
  expect(await tasks(await finder())).toMatchObject([{ coin: { mint }, done: false, old: { unclaimed: 700n } }])
  run('DELETE FROM games')
})

test('the right moves one time only. After that the money still does, and it says so', async () => {
  const g = treasury(), { mint, now, old } = g
  fake.coin({ mint, creator: sharingOf(mint), wallet: key(), at: 1, name: 'Neon', symbol: 'NEON' })
  fake.share(mint, key(), old, true)
  fake.sol(old, 2_000_000)
  fake.sol(curveVaultOf(sharingOf(mint)), 329_600 + 400)
  const t = await task(g), out = await moveOne(await search(), await mover(), t)
  expect(names(fake.sent[0]!)).toEqual(['pump.distribute_creator_fees_v2', 'send SOL', `ploot:moved:${t.id}`])
  expect(lamportsTo(fake.sent[0]!, now)).toEqual([2_000_400n])
  expect(out.left).toMatch(/pump\.fun allows that one time only/)
  expect(fake.sent.flatMap(names).some((n) => n.startsWith('fees.'))).toBe(false)
})
