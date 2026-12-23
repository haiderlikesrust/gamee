import {
  ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction,
} from '@solana/web3.js'
import {
  AccountLayout, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import { DynamicBondingCurveClient } from '@meteora-ag/dynamic-bonding-curve-sdk'
import { COIN_DECIMALS } from '../../types'
import { env } from '../env'
import { MEMO } from './history'
import { chain } from './index'
import { keeperSecretKey, treasurySecretKey } from './keys'
import { meteoraAdapter } from './meteora'
import { movedMemo, reason, type Mover } from './move'

// The real chain for move.ts. The keeper pays the network fees and the new accounts, so that the new wallet has exactly
// what the old one had and the books stay right.
//
// Before bonding, the pool names the wallet that earns, and Meteora lets that wallet name another one. Fees that nobody
// has claimed yet go along with it. After bonding, whoever holds the NFT of the locked position earns, so that is sent.

const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
/** An owner in a hurry pays a little more to be in one of the next blocks. */
const PRICE_PER_UNIT = 300_000
const UNITS = 260_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function realMover(connection = new Connection(env().RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed')): Mover {
  const client = new DynamicBondingCurveClient(connection, 'confirmed')
  const keeper = Keypair.fromSecretKey(keeperSecretKey())
  let network: Promise<unknown> | undefined

  async function send(instructions: TransactionInstruction[], signers: Keypair[]): Promise<string> {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed')
    const tx = new VersionedTransaction(new TransactionMessage({
      payerKey: keeper.publicKey, recentBlockhash: blockhash,
      instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: UNITS }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRICE_PER_UNIT }), ...instructions],
    }).compileToV0Message())
    tx.sign(signers)
    const raw = tx.serialize()
    // The first one is rehearsed by the RPC, so a transaction that cannot work costs nothing.
    const signature = await connection.sendRawTransaction(raw, { preflightCommitment: 'confirmed' })
    for (;;) {
      const s = (await connection.getSignatureStatuses([signature])).value[0]
      if (s?.err) throw new Error(`The transaction ${signature} failed: ${JSON.stringify(s.err)}`)
      if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return signature
      if ((await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error('The network was too busy and the transaction ran out of time. Nothing was moved. Run the command again.')
      await sleep(1200)
      await connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {})
    }
  }

  return {
    async move({ coin, gameId, from, to }) {
      await (network ??= meteoraAdapter().rightNetwork().catch((e: unknown) => { network = undefined; throw e }))
      const old = Keypair.fromSecretKey(treasurySecretKey(coin.mint, from))
      const [mint, next] = [new PublicKey(coin.mint), new PublicKey(to)]
      const signatures: string[] = []
      let left: string | null = null

      let pool = (await client.state.getPool(coin.pool))?.poolState
      if (!pool) throw new Error(`The pool ${coin.pool} was not found.`)
      const config = await client.state.getPoolConfig(pool.config)
      // The curve is full and its money has not reached the next pool yet. Meteora allows no new creator in between.
      const full = !pool.isMigrated && config !== null && pool.quoteReserve.gte(config.migrationQuoteThreshold)
      if (full && (await chain().graduate({ gameId, mint: coin.mint, pool: coin.pool, config: coin.config, dammPool: null, treasury: from }))) pool = (await client.state.getPool(coin.pool))!.poolState
      const bonded = Boolean(pool.isMigrated)
      const names = pool.creator.equals(old.publicKey)
      const handOver = async () => (await client.creator.transferPoolCreator({ pool: new PublicKey(coin.pool), creator: old.publicKey, newCreator: next })).instructions

      const [right, money]: [TransactionInstruction[], TransactionInstruction[]] = [[], []]
      if (names && !bonded && !full) right.push(...(await handOver()))
      if (full && !bonded) left = 'It is bonding at this moment. The right to its fees follows when that is done: run this again in ten minutes.'

      if (bonded) {
        const { CpAmm } = await import('@meteora-ag/cp-amm-sdk')
        const held = coin.dammPool ? await new CpAmm(connection).getUserPositionByPool(new PublicKey(coin.dammPool), old.publicKey) : []
        if (!held.length && !coin.dammPool) left = 'It has just bonded. The right to its fees follows: run this again in a minute.'
        // Our own is the biggest. More than three never fit, and anybody can send small ones.
        for (const p of held.slice(0, 3)) {
          const nft = p.positionState.nftMint
          const account = getAssociatedTokenAddressSync(nft, next, true, TOKEN_2022_PROGRAM_ID)
          right.push(
            createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, account, next, nft, TOKEN_2022_PROGRAM_ID),
            createTransferCheckedInstruction(p.positionNftAccount, nft, account, old.publicKey, 1, 0, [], TOKEN_2022_PROGRAM_ID),
          )
        }
      }

      const [lamports, accounts] = await Promise.all([connection.getBalance(old.publicKey, 'confirmed'), connection.getTokenAccountsByOwner(old.publicKey, { mint }, 'confirmed')])
      const coins = accounts.value.map((a) => ({ address: a.pubkey, amount: AccountLayout.decode(a.account.data).amount })).filter((a) => a.amount > 0n)
      if (coins.length) {
        const account = getAssociatedTokenAddressSync(mint, next)
        money.push(createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, account, next, mint))
        for (const a of coins.slice(0, 5)) {
          // The keeper paid for this account, so it gets the rent back.
          money.push(createTransferCheckedInstruction(a.address, mint, account, old.publicKey, a.amount, COIN_DECIMALS), createCloseAccountInstruction(a.address, keeper.publicKey, old.publicKey, [], TOKEN_PROGRAM_ID))
        }
      }
      if (lamports > 0) money.push(SystemProgram.transfer({ fromPubkey: old.publicKey, toPubkey: next, lamports }))
      const memo = new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(MEMO + movedMemo(gameId), 'utf8') })
      try {
        if (right.length || money.length) signatures.push(await send([...right, ...money, memo], [keeper, old]))
      } catch (e) {
        // Whatever is wrong with one half must not keep the other one in a wallet that somebody else can empty.
        if (!right.length || !money.length) throw e
        const trouble: string[] = []
        for (const [what, steps] of [['Coins and SOL', money], ['The right to the fees', right]] as const) {
          try { signatures.push(await send([...steps, memo], [keeper, old])) } catch (x) { trouble.push(`${what} did not move: ${reason(x)}.`) }
        }
        if (trouble.length === 2) throw e
        if (trouble.length) left = trouble[0]!
      }

      if (names && bonded) {
        // The curve is empty by now and its creator has nothing more to get, apart from fees nobody claimed before it bonded.
        try {
          signatures.push(await send(await handOver(), [keeper, old]))
        } catch (e) {
          const rest = Number(pool.creatorQuoteFee.toString()) / 1e9
          if (rest > 0) left = `${rest.toFixed(6)} SOL of fees from before it bonded stay behind. Only the old wallet can claim them. ${reason(e)}.`
        }
      }
      return { signatures, left }
    },
  }
}
