import { PublicKey, type AccountInfo, type Connection, type TransactionInstruction } from '@solana/web3.js'
import { AccountLayout } from '@solana/spl-token'
import { ChainError } from './intents'
import { metadataAddress, readMetaplex, readMint, type MintFacts, type Words } from './mint'
import { COIN_PROGRAM, SOL_PROGRAM, accountOf, collect, curveOf, curveVaultOf, distribute, isSol, joinVaults, poolOf, poolVaultOf, readAccount, sharingOf, solAccountOf, sweepCurve, sweepPool, type CurveAccount, type PoolAccount, type SharingAccount } from './pump-ix'
import type { Market } from './pump-math'
import type { PoolState } from './types'

// Everything about one coin of pump.fun from one look at the chain. It knows no key, so finding coins and moving treasuries
// use it as well as the adapter.

const key = (address: string) => new PublicKey(address)

type Account = AccountInfo<Buffer> | null | undefined
export const held = (a: Account, owner?: PublicKey) => {
  if (!a || !a.owner.equals(SOL_PROGRAM) && !a.owner.equals(COIN_PROGRAM) || a.data.length < 165) return 0n
  const t = AccountLayout.decode(a.data.subarray(0, 165))
  return owner && !t.owner.equals(owner) ? 0n : t.amount
}

export interface Live {
  mint: PublicKey
  coin: MintFacts
  curve: CurveAccount
  pool: PoolAccount | null
  /** Null while the coin is moving. */
  market: Market | null
  /** The creator on the chain: a wallet, or the fee sharing of the coin. */
  earner: PublicKey
  road: PoolState['road']
  waits: { curve: bigint; curveVault: bigint; pool: bigint; poolVault: bigint }
  /** What the treasury holds. wrapped: null when it has no such account. */
  treasury: { lamports: bigint; wrapped: bigint | null }
  words: Words | null
  /** The fee sharing of the coin, if somebody made one. */
  sharing: SharingAccount | null
}

/** Creator fees that wait somewhere for this treasury. */
export const waiting = (l: Live) => l.waits.curve + l.waits.curveVault + l.waits.pool + l.waits.poolVault

/** Takes all of them into the treasury, from both places, with one payment. Nothing when nothing waits. */
export function bringFees(l: Live, payer: PublicKey, treasury: PublicKey): TransactionInstruction[] {
  const steps: TransactionInstruction[] = []
  if (l.waits.curve > 0n) steps.push(sweepCurve(l.mint, payer, l.earner))
  if (l.waits.pool > 0n) steps.push(sweepPool(l.mint, payer, l.earner))
  if (l.waits.pool + l.waits.poolVault > 0n) steps.push(joinVaults(payer, l.earner))
  if (waiting(l) > 0n) steps.push(l.road === 'own' ? collect(treasury) : distribute(l.mint, payer, [treasury]))
  return steps
}

export function liveReader(connection: Connection, ready: () => Promise<unknown>) {
  const rents = new Map<number, Promise<bigint>>()
  /** What an account of this size has to hold. 0 is a wallet. */
  function rent(size: number): Promise<bigint> {
    const known = rents.get(size)
    if (known) return known
    const asked = connection.getMinimumBalanceForRentExemption(size).then(BigInt)
    rents.set(size, asked)
    asked.catch(() => rents.delete(size))
    return asked
  }

  const programs = new Map<string, PublicKey>()
  /** The token program of a coin. It can never change. */
  async function programOf(mint: string): Promise<PublicKey> {
    const known = programs.get(mint)
    if (known) return known
    const m = readMint(await connection.getAccountInfo(key(mint)))
    if (!m) throw new ChainError('no_pool', 'This coin is not on-chain yet. If you just launched it, wait a few seconds.')
    programs.set(mint, m.program)
    return m.program
  }

  /** Everything about a coin from one moment. treasury: null for a coin that is only looked at. */
  async function live(mint: string, treasury: string | null): Promise<Live | null> {
    await ready()
    const m = key(mint), program = await programOf(mint).catch((e: unknown) => { if (e instanceof ChainError) return null; throw e })
    if (!program) return null
    const curveKey = curveOf(m), poolKey = poolOf(m), sharing = sharingOf(m), me = treasury ? key(treasury) : null, earners = me ? [me, sharing] : [sharing]
    const [mintA, curveA, curveCoins, poolA, poolCoins, poolSol, sharingA, metaplex, meA, wrappedA, ...vaults] = await connection.getMultipleAccountsInfo([
      m, curveKey, accountOf(m, curveKey, program), poolKey, accountOf(m, poolKey, program), solAccountOf(poolKey), sharing, metadataAddress(m), me ?? m, me ? solAccountOf(me) : m,
      ...earners.flatMap((e) => [curveVaultOf(e), solAccountOf(poolVaultOf(e))]),
    ])
    const coin = readMint(mintA), curve = readAccount('BondingCurve', curveA)
    if (!coin || !curve) return null
    const pool = readAccount('Pool', poolA)
    const market: Market | null = !curve.complete
      ? { at: 'curve', curve: { vToken: curve.virtual_token_reserves, vQuote: curve.virtual_quote_reserves, realToken: curve.real_token_reserves, realQuote: curve.real_quote_reserves, supply: curve.token_total_supply, base: held(curveCoins) } }
      : pool && pool.base_mint === mint && isSol(pool.quote_mint) && held(poolCoins) > 0n ? { at: 'pool', pool: { base: held(poolCoins), quote: held(poolSol) + pool.virtual_quote_reserves, supply: coin.supply } } : null
    // Both places name the creator. pump.fun can change either.
    const names = [curve.creator, ...(pool ? [pool.coin_creator] : [])], all = (k: PublicKey) => names.every((n) => n === k.toBase58())
    const s = readAccount('SharingConfig', sharingA)
    const ours = s?.status === 'Active' && s.shareholders.length === 1 && s.shareholders[0]!.address === treasury && s.shareholders[0]!.share_bps === 10_000n
    const road = me && all(me) ? 'own' : me && all(sharing) && ours ? 'shared' : 'lost'
    const earner = road === 'own' ? me! : sharing, [vault, poolVault] = vaults.slice(road === 'own' || !me ? 0 : 2)
    const spare = BigInt(vault?.lamports ?? 0) - (vault ? await rent(0) : 0n)
    return {
      mint: m, coin, curve, pool, market, earner, road, sharing: s, words: coin.words ?? readMetaplex(metaplex, m),
      waits: road === 'lost' ? { curve: 0n, curveVault: 0n, pool: 0n, poolVault: 0n } : { curve: curve.creator_fee, curveVault: spare > 0n ? spare : 0n, pool: pool?.creator_fees ?? 0n, poolVault: held(poolVault) },
      treasury: { lamports: me ? BigInt(meA?.lamports ?? 0) : 0n, wrapped: me && wrappedA?.owner.equals(SOL_PROGRAM) ? held(wrappedA, me) : null },
    }
  }

  return { rent, programOf, live }
}
