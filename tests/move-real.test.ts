import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { AccountLayout, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { Keypair, PublicKey, SystemInstruction, SystemProgram, TransactionInstruction, type VersionedTransaction } from '@solana/web3.js'
import { afterAll, beforeEach, expect, test } from 'vitest'
import { fakeChain } from './fake-chain'

// What move-treasuries sends to the real programs. Nothing here runs them. npm run chain:check does, on devnet.

const DATA = mkdtempSync(path.join(tmpdir(), 'coinop-move-real-'))
const fake = await fakeChain()
const keeper = Keypair.generate()
writeFileSync(path.join(DATA, 'keeper.json'), JSON.stringify([...keeper.secretKey]))
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'https://coinop.example', RPC_URL: fake.url, OPS_WALLET: Keypair.generate().publicKey.toBase58(),
  KEEPER_KEYPAIR_PATH: path.join(DATA, 'keeper.json'), TREASURY_SEED: 'n'.repeat(32), TREASURY_SEED_OLD: 'o'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'false',
})
const { db } = await import('../src/lib/server/db')
const { treasuryAddresses } = await import('../src/lib/server/chain/keys')
const { finder } = await import('../src/lib/server/chain/find')
const { mover } = await import('../src/lib/server/chain/move')
const { moveOne, tasks } = await import('../src/lib/server/move-treasuries')
afterAll(() => { fake.close(); db().close(); rmSync(DATA, { recursive: true, force: true }) })
beforeEach(() => { fake.sent.length = 0; fake.onSend(undefined) })

const key = () => Keypair.generate().publicKey
const config = fake.curve(keeper.publicKey)
/** The instructions of a transaction, without the two about its price. */
const steps = (tx: VersionedTransaction) => {
  const keys = tx.message.staticAccountKeys
  return tx.message.compiledInstructions.slice(2).map((i) => new TransactionInstruction({
    programId: keys[i.programIdIndex]!, data: Buffer.from(i.data),
    keys: i.accountKeyIndexes.map((n) => ({ pubkey: keys[n]!, isSigner: tx.message.isAccountSigner(n), isWritable: tx.message.isAccountWritable(n) })),
  }))
}
const signers = (tx: VersionedTransaction) => tx.message.staticAccountKeys.slice(0, tx.message.header.numRequiredSignatures).map((k) => k.toBase58())
const programs = (tx: VersionedTransaction) => steps(tx).map((i) => i.programId.toBase58())
const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
const DBC = 'dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN'

function treasury(bonded = false) {
  const mint = key()
  const [now, old] = treasuryAddresses(mint.toBase58()).map((a) => new PublicKey(a)) as [PublicKey, PublicKey]
  const { pool } = fake.coin({ mint, config, creator: old, fees: 700, wallet: key(), at: 1, name: 'Neon', symbol: 'NEON', bonded })
  return { mint, now, old, pool }
}
const task = async (mint: PublicKey) => (await tasks(await finder())).find((t) => t.coin.mint === mint.toBase58())!

test('on the curve: the right to the fees, all coins and all SOL go in one transaction, and the keeper pays for it', async () => {
  const { mint, now, old, pool } = treasury()
  fake.sol(old, 5_000_000)
  const [a, b] = [fake.token(old, mint, 40n), fake.token(old, mint, 2n)]
  const out = await moveOne(await finder(), await mover(), await task(mint))
  expect(out.error).toBeNull()
  expect(fake.sent).toHaveLength(1)
  const tx = fake.sent[0]!
  expect(signers(tx)).toEqual([keeper.publicKey.toBase58(), old.toBase58()])
  expect(tx.serialize().length).toBeLessThan(1232)
  const token = TOKEN_PROGRAM_ID.toBase58()
  expect(programs(tx)).toEqual([DBC, 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', token, token, token, token, SystemProgram.programId.toBase58(), MEMO])

  const [hand, , send1, close1, send2, close2, sol, memo] = steps(tx) as TransactionInstruction[]
  expect(hand!.keys.slice(0, 4).map((k) => k.pubkey.toBase58())).toEqual([pool, config, old, now].map((k) => k.toBase58()))
  const to = getAssociatedTokenAddressSync(mint, now).toBase58()
  for (const [send, close, from, amount] of [[send1, close1, a, 40n], [send2, close2, b, 2n]] as const) {
    // 12 is "transfer checked": amount and decimals. 9 closes the account, and its rent goes to the keeper.
    expect([send!.data[0], send!.data.readBigUInt64LE(1), send!.data[9]]).toEqual([12, amount, 6])
    expect(send!.keys.slice(0, 4).map((k) => k.pubkey.toBase58())).toEqual([from.toBase58(), mint.toBase58(), to, old.toBase58()])
    expect([close!.data[0], close!.keys[0]!.pubkey.toBase58(), close!.keys[1]!.pubkey.toBase58()]).toEqual([9, from.toBase58(), keeper.publicKey.toBase58()])
  }
  expect(SystemInstruction.decodeTransfer(sol!)).toEqual({ fromPubkey: old, toPubkey: now, lamports: 5_000_000n })
  expect(memo!.data.toString()).toBe(`coinop:moved:${out.task.id}`)
  // The chain does not say that it happened, so it does not count as done.
  expect(out.task.done).toBe(false)
})

test('when the right to the fees cannot move, coins and SOL do all the same', async () => {
  const { mint, now, old } = treasury()
  fake.sol(old, 5_000_000)
  fake.token(old, mint, 40n)
  fake.onSend((tx) => { if (programs(tx).includes(DBC)) throw new Error('Simulation failed: custom program error: 0x1786') })
  const out = await moveOne(await finder(), await mover(), await task(mint))
  expect(out).toMatchObject({ error: null, left: 'The right to the fees did not move: Simulation failed: custom program error: 0x1786.', task: { moved: false, done: false } })
  expect(fake.sent).toHaveLength(1)
  const sol = steps(fake.sent[0]!).at(-2)!
  expect(SystemInstruction.decodeTransfer(sol)).toEqual({ fromPubkey: old, toPubkey: now, lamports: 5_000_000n })
})

test('after bonding: the position goes too, and what the curve still owes is only a bonus', async () => {
  const { mint, now, old } = treasury(true)
  const damm = fake.damm(mint, 1)
  const mine = fake.position(damm, old, 9_000n)
  fake.position(key(), old, 5n)
  fake.sol(old, 1_000_000)
  // Meteora may refuse a new creator after bonding. Everything else has moved by then.
  let n = 0
  fake.onSend(() => { if (++n === 2) throw new Error('refused') })
  const out = await moveOne(await finder(), await mover(), await task(mint))
  const [create, send, sol] = steps(fake.sent[0]!) as TransactionInstruction[]
  const to = getAssociatedTokenAddressSync(mine.nft, now, true, TOKEN_2022_PROGRAM_ID)
  expect(create!.keys[1]!.pubkey.toBase58()).toBe(to.toBase58())
  expect(send!.programId.toBase58()).toBe(TOKEN_2022_PROGRAM_ID.toBase58())
  expect([send!.data[0], send!.data.readBigUInt64LE(1), send!.data[9]]).toEqual([12, 1n, 0])
  expect(send!.keys.slice(0, 4).map((k) => k.pubkey.toBase58())).toEqual([mine.account, mine.nft, to, old].map((k) => k.toBase58()))
  expect(SystemInstruction.decodeTransfer(sol!).lamports).toBe(1_000_000n)
  expect(out.error).toBeNull()
  expect(out.left).toMatch(/fees from before it bonded stay behind/)
})

test('the new wallet counts as soon as the chain says so, whatever strangers send to either', async () => {
  const { mint, now, old } = treasury(true)
  const damm = fake.damm(mint)
  const mine = fake.position(damm, old, 9_000n)
  fake.position(damm, now, 1n)
  expect(await task(mint)).toMatchObject({ moved: false, done: false })
  fake.onSend(() => {
    const a = fake.accounts.get(mine.account.toBase58())!
    const data = Buffer.from(a.data)
    AccountLayout.encode({ ...AccountLayout.decode(data), owner: now }, data)
    fake.accounts.set(mine.account.toBase58(), { ...a, data })
  })
  const f = await finder()
  expect((await moveOne(f, await mover(), await task(mint))).task).toMatchObject({ moved: true, done: true })
  fake.position(damm, old, 3n)
  expect(await task(mint)).toMatchObject({ moved: true, done: true })
})
