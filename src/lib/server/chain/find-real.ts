import bs58 from 'bs58'
import { AccountLayout, NATIVE_MINT } from '@solana/spl-token'
import { PublicKey, type Connection } from '@solana/web3.js'
import { DAMM_V2_MIGRATION_FEE_ADDRESS, DynamicBondingCurveClient, deriveDammV2PoolAddress, type PoolConfig, type VirtualPool } from '@meteora-ag/dynamic-bonding-curve-sdk'
import type { Coin, Finder } from './find'

// The real chain for find.ts. Read only, and it knows no key.

const METADATA = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')
const metadataAddress = (mint: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from('metadata'), METADATA.toBuffer(), mint.toBuffer()], METADATA)[0]

/** Name, ticker and details address of a coin. The program fills them up with zeros. Null for anything we cannot read. */
export function readTokenMetadata(b: Buffer): { mint: string; name: string; symbol: string; uri: string } | null {
  let at = 65
  const text = () => {
    const end = at + 4 + b.readUInt32LE(at)
    if (end > b.length) throw new RangeError('too short')
    const value = b.toString('utf8', at + 4, end)
    at = end
    // eslint-disable-next-line no-control-regex
    return value.replace(/[\0-\x1f\x7f]/g, '').trim()
  }
  try {
    return b[0] === 4 ? { mint: bs58.encode(b.subarray(33, 65)), name: text(), symbol: text(), uri: text() } : null
  } catch {
    return null
  }
}

/** keepers: whoever claims the expenses half of our curves. mints: coins whose curves name one. */
export function realFinder(connection: Connection, where: { keepers: string[]; mints?: string[] }): Finder {
  const client = new DynamicBondingCurveClient(connection, 'confirmed')
  const curves = new Map<string, PoolConfig>()

  async function curve(address: PublicKey): Promise<PoolConfig | null> {
    const key = address.toBase58()
    const known = curves.get(key) ?? (await client.state.getPoolConfig(address))
    if (known) curves.set(key, known)
    return known
  }

  async function read(found: { publicKey: PublicKey; account: VirtualPool }[]): Promise<Coin[]> {
    const out: Coin[] = []
    for (let i = 0; i < found.length; i += 100) {
      const part = found.slice(i, i + 100)
      const details = await connection.getMultipleAccountsInfo(part.map((p) => metadataAddress(p.account.poolState.baseMint)))
      for (const [n, { publicKey, account: { poolState: s } }] of part.entries()) {
        const mint = s.baseMint.toBase58()
        const a = details[n]
        const m = a?.owner.equals(METADATA) ? readTokenMetadata(a.data) : null
        const c = s.isMigrated ? await curve(s.config) : null
        out.push({
          mint, pool: publicKey.toBase58(), config: s.config.toBase58(), creator: s.creator.toBase58(),
          dammPool: c ? deriveDammV2PoolAddress(DAMM_V2_MIGRATION_FEE_ADDRESS[c.migrationFeeOption]!, s.baseMint, NATIVE_MINT).toBase58() : null,
          ...(m?.mint === mint ? { name: m.name, symbol: m.symbol, uri: m.uri } : { name: null, symbol: null, uri: null }),
        })
      }
    }
    return out
  }

  return {
    async coins() {
      const keepers = new Set(where.keepers)
      for (const mint of where.mints ?? []) {
        const p = await client.state.getPoolByBaseMint(mint)
        const c = p ? await curve(p.account.poolState.config) : null
        if (!c) throw new Error(`There is no coin on a Meteora curve at ${mint}.`)
        keepers.add(c.feeClaimer.toBase58())
      }
      const configs = new Set<string>()
      for (const keeper of keepers) {
        for (const c of await client.state.getPoolConfigsByOwner(keeper)) {
          configs.add(c.publicKey.toBase58())
          curves.set(c.publicKey.toBase58(), c.account)
        }
      }
      const pools = new Map<string, { publicKey: PublicKey; account: VirtualPool }>()
      for (const c of configs) for (const p of await client.state.getPoolsByConfig(c)) pools.set(p.publicKey.toBase58(), p)
      return read([...pools.values()])
    },

    async coin(mint) {
      const p = await client.state.getPoolByBaseMint(mint)
      return p ? (await read([p]))[0]! : null
    },

    async birth(mint) {
      // Trades never touch the account with the name, so its oldest transaction is found at once.
      const address = metadataAddress(new PublicKey(mint))
      let first: { signature: string; blockTime?: number | null } | undefined
      for (let before: string | undefined; ;) {
        const page = await connection.getSignaturesForAddress(address, { limit: 1000, ...(before ? { before } : {}) }, 'confirmed')
        first = page.at(-1) ?? first
        if (page.length < 1000) break
        before = first!.signature
      }
      if (!first) return null
      const t = await connection.getTransaction(first.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })
      if (!t) return null
      const keys = t.transaction.message.staticAccountKeys.map((k) => k.toBase58())
      // The coin signs only its own launch, so this really is that one.
      if (!keys.slice(0, t.transaction.message.header.numRequiredSignatures).includes(mint)) return null
      return { wallet: keys[0]!, signature: first.signature, at: (t.blockTime ?? first.blockTime ?? 0) * 1000 }
    },

    async holdings(coin, wallet) {
      const owner = new PublicKey(wallet)
      const mine = coin.creator === wallet
      const [lamports, accounts, pool] = await Promise.all([
        connection.getBalance(owner), connection.getTokenAccountsByOwner(owner, { mint: new PublicKey(coin.mint) }), mine ? client.state.getPool(coin.pool) : null,
      ])
      let unclaimed = BigInt(pool?.poolState.creatorQuoteFee.toString() ?? 0)
      let weight = mine && !coin.dammPool ? 1n : 0n
      if (coin.dammPool) {
        const { CpAmm, getUnClaimLpFee } = await import('@meteora-ag/cp-amm-sdk')
        const amm = new CpAmm(connection)
        const at = new PublicKey(coin.dammPool)
        // After bonding, whoever holds the locked position gets the fees.
        const positions = await amm.getUserPositionByPool(at, owner)
        if (positions.length) {
          const state = await amm.fetchPoolState(at)
          for (const { positionState: p } of positions) {
            unclaimed += BigInt(getUnClaimLpFee(state, p).feeTokenB.toString())
            weight += BigInt(p.permanentLockedLiquidity.add(p.vestedLiquidity).add(p.unlockedLiquidity).toString())
          }
        }
      }
      return { quote: BigInt(lamports), coin: accounts.value.reduce((n, a) => n + AccountLayout.decode(a.account.data).amount, 0n), unclaimed, weight }
    },
  }
}
