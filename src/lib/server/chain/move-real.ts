import { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { AccountLayout, createCloseAccountInstruction, createTransferCheckedInstruction } from '@solana/spl-token'
import { COIN_DECIMALS } from '../../types'
import { env } from '../env'
import { MEMO } from './history'
import { keeperSecretKey, treasurySecretKey } from './keys'
import { bringFees, liveReader, waiting, type Live } from './live'
import { movedMemo, reason, type Mover } from './move'
import { memo, pumpAdapter } from './pump'
import { accountOf, collect, curveVaultOf, giveShares, openAccount, shareFees, solAccountOf, unwrap } from './pump-ix'

// The real chain for move.ts. The keeper pays the network fees and the new accounts, so that the new wallet has exactly
// what the old one had and the books stay right.
//
// pump.fun has no way to name another creator. What it has is a fee sharing: the creator hands its fees to one, and the
// sharing then names who gets them. That list can be changed once, and after that never again. So this road works one time
// for each coin, and money goes along first, because it can always go.

/** An owner in a hurry pays a little more to be in one of the next blocks. */
const PRICE_PER_UNIT = 300_000
const UNITS = 400_000
const TX_LIMIT = 1232
/** What pump.fun keeps in the account of a fee sharing. */
const SHARING_SIZE = 1024
const ONLY_ONCE = 'The right to its fees stays with this wallet. It moved once before, and pump.fun allows that one time only. Run this again from time to time to take what has come in.'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface Coins { address: PublicKey; amount: bigint }
/** All coins and all SOL. The keeper paid for the coin accounts, so it gets their rent back. */
export function moneySteps(l: Live, keeper: PublicKey, from: PublicKey, to: PublicKey, coins: Coins[], lamports: bigint): TransactionInstruction[] {
  const steps = l.treasury.wrapped === null ? [] : [unwrap(from)], program = l.coin.program
  if (coins.length) steps.push(openAccount(keeper, to, l.mint, program))
  for (const a of coins) {
    steps.push(createTransferCheckedInstruction(a.address, l.mint, accountOf(l.mint, to, program), from, a.amount, COIN_DECIMALS, [], program), createCloseAccountInstruction(a.address, keeper, from, [], program))
  }
  if (lamports > 0n) steps.push(SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports }))
  return steps
}
/** The first half of the way out. pump.fun wants every waiting fee gone before the creator changes, and the creator to pay the rent. */
export const sharingSteps = (l: Live, keeper: PublicKey, from: PublicKey, rent: bigint): TransactionInstruction[] => [
  ...bringFees(l, keeper, from), SystemProgram.transfer({ fromPubkey: keeper, toPubkey: from, lamports: rent }), shareFees(l.mint, from, l.pool !== null),
]

export function realMover(connection = new Connection(env().RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed')): Mover {
  const keeper = Keypair.fromSecretKey(keeperSecretKey()), me = keeper.publicKey
  let network: Promise<unknown> | undefined
  const { live, rent } = liveReader(connection, () => (network ??= pumpAdapter().rightNetwork().catch((e: unknown) => { network = undefined; throw e })))

  async function send(instructions: TransactionInstruction[], signers: Keypair[]): Promise<string> {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed')
    const tx = new VersionedTransaction(new TransactionMessage({
      payerKey: me, recentBlockhash: blockhash,
      instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: UNITS }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRICE_PER_UNIT }), ...instructions],
    }).compileToV0Message())
    tx.sign(signers)
    const raw = tx.serialize()
    if (raw.length > TX_LIMIT) throw new Error('This does not fit in one transaction')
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
      const old = Keypair.fromSecretKey(treasurySecretKey(coin.mint, from)), next = new PublicKey(to), signers = [keeper, old]
      const signatures: string[] = [], trouble: string[] = [], note = memo(MEMO + movedMemo(gameId))
      const look = async () => {
        const l = await live(coin.mint, from)
        if (!l) throw new Error(`The coin ${coin.mint} was not found.`)
        return l
      }
      /** With wrapped SOL and the rent of its account, which comes back when it is closed. */
      const lamportsOf = async (l: Live) => l.treasury.lamports + (l.treasury.wrapped === null ? 0n : BigInt(await connection.getBalance(solAccountOf(old.publicKey), 'confirmed')))
      /** Everything of worth, with or without the fees that are still waiting. Whatever is wrong with those must not keep the rest in a wallet that somebody else can empty. */
      const money = async (withFees: boolean, extra: { steps: TransactionInstruction[]; lamports: bigint } = { steps: [], lamports: 0n }) => {
        const l = await look(), accounts = await connection.getTokenAccountsByOwner(old.publicKey, { mint: l.mint }, 'confirmed')
        const coins = accounts.value.map((a) => ({ address: a.pubkey, amount: AccountLayout.decode(a.account.data.subarray(0, 165)).amount })).filter((a) => a.amount > 0n).slice(0, 3)
        const first = withFees ? [...bringFees(l, me, old.publicKey), ...extra.steps] : [], lamports = (await lamportsOf(l)) + (withFees ? waiting(l) + extra.lamports : 0n)
        if (coins.length || lamports > 0n || first.length) signatures.push(await send([...first, ...moneySteps(l, me, old.publicKey, next, coins, lamports), note], signers))
      }
      // Whoever has the old seed may be doing the same at this moment. Trades go on too, so what waits can change until it lands.
      await money(true).catch(() => money(true)).catch(async (e: unknown) => {
        await money(false)
        trouble.push(`Fees that were still waiting did not come along: ${reason(e)}.`)
      })

      let l = await look()
      try {
        if (l.road === 'own') {
          signatures.push(await send([...sharingSteps(l, me, old.publicKey, await rent(SHARING_SIZE))], signers))
          l = await look()
        }
        if (l.road === 'shared') {
          if (l.sharing!.admin_revoked) trouble.push(ONLY_ONCE)
          else signatures.push(await send([giveShares(l.mint, old.publicKey, next, l.pool !== null)], signers))
        }
      } catch (e) {
        trouble.push(`The right to its fees did not move: ${reason(e)}. Run this again.`)
      }

      // What came in on the way, and what the vault of the old wallet still has.
      try {
        const vault = await connection.getAccountInfo(curveVaultOf(old.publicKey)), spare = vault ? BigInt(vault.lamports) - (await rent(0)) : 0n
        await money(true, (await look()).road === 'lost' && spare > 0n ? { steps: [collect(old.publicKey)], lamports: spare } : undefined)
      } catch (e) {
        trouble.push(`A small rest stayed behind: ${reason(e)}. Run this again.`)
      }
      return { signatures, left: trouble.length ? trouble.join(' ') : null }
    },
  }
}
