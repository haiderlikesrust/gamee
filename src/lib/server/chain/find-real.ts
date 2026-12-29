import { PublicKey, type Connection } from '@solana/web3.js'
import type { Coin, Finder } from './find'
import { MEMO } from './history'
import { held, liveReader, waiting } from './live'
import { birthmarkOf, curveOf, poolOf, readAccount, subjectOf } from './pump-ix'
import { transactionReader, type TxFacts } from './read'

// The real chain for find.ts. Read only, and it knows no key.
//
// Nothing on pump.fun lists the coins of one site. What leads to them is our own keeper: it signs every claim, and a claim
// names the coin. A coin that never had a claim can only be found by its address.

/** Transactions that are read at the same time. */
const AT_ONCE = 5

export function realFinder(connection: Connection, where: { keepers: string[]; mints?: string[] }): Finder {
  const read = transactionReader(connection.rpcEndpoint), { live } = liveReader(connection, async () => {})

  /** Every signature that names an account, newest first. */
  async function* signatures(address: PublicKey) {
    for (let before: string | undefined; ;) {
      const page = await connection.getSignaturesForAddress(address, { limit: 1000, ...(before ? { before } : {}) }, 'confirmed')
      yield* page
      if (page.length < 1000) return
      before = page.at(-1)!.signature
    }
  }

  async function claimed(keeper: string): Promise<Set<string>> {
    const claims: string[] = [], mints = new Set<string>(), pools = new Set<string>()
    // The list says which memo each one has, so prizes and purchases are not read at all.
    for await (const s of signatures(new PublicKey(keeper))) if (!s.err && s.memo?.includes(`${MEMO}claim:`)) claims.push(s.signature)
    for (let i = 0; i < claims.length; i += AT_ONCE) {
      for (const f of await Promise.all(claims.slice(i, i + AT_ONCE).map(read))) {
        // Anybody can write such a memo next to the name of our keeper. Only the keeper can sign.
        if (!f?.signers.includes(keeper)) continue
        for (const s of f.steps) { const of = subjectOf(s); if (of) 'mint' in of ? mints.add(of.mint) : pools.add(of.pool) }
      }
    }
    const list = [...pools].map((p) => new PublicKey(p))
    for (let i = 0; i < list.length; i += 100) for (const a of await connection.getMultipleAccountsInfo(list.slice(i, i + 100))) { const p = readAccount('Pool', a); if (p) mints.add(p.base_mint) }
    return mints
  }

  async function coin(mint: string): Promise<Coin | null> {
    const l = await live(mint, null)
    if (!l) return null
    const named = l.pool?.coin_creator ?? l.curve.creator, s = l.sharing, only = s?.status === 'Active' && s.shareholders.length === 1 ? s.shareholders[0]!.address : null
    // With a fee sharing the chain names that as the creator, and it says who gets the money.
    const shared = l.road === 'lost' && only !== null && named === l.earner.toBase58()
    return {
      mint, pool: curveOf(l.mint).toBase58(), ammPool: l.pool ? poolOf(l.mint).toBase58() : null, creator: shared ? only : named, road: shared ? 'shared' : 'own',
      name: l.words?.name ?? null, symbol: l.words?.symbol ?? null, uri: l.words?.uri ?? null,
    }
  }

  return {
    async coins() {
      const mints = new Set<string>()
      for (const m of where.mints ?? []) {
        if (!(await coin(m))) throw new Error(`There is no coin of pump.fun at ${m}.`)
        mints.add(m)
      }
      for (const k of new Set(where.keepers)) for (const m of await claimed(k)) mints.add(m)
      const out: Coin[] = []
      for (const m of mints) { const c = await coin(m); if (c) out.push(c) }
      return out
    },
    coin,

    async birth(mint) {
      // Trades never touch this account, so its oldest transaction is found at once.
      let first: string | undefined
      for await (const s of signatures(birthmarkOf(new PublicKey(mint)))) first = s.signature
      const f: TxFacts | null = first ? await read(first) : null
      // The coin signs only its own launch, so this really is that one.
      if (!f?.signers.includes(mint)) return null
      return { wallet: f.signers[0]!, signature: f.signature, at: f.at ?? 0 }
    },

    async opened(_coin, treasury) {
      const claims: string[] = []
      for await (const s of signatures(new PublicKey(treasury))) if (!s.err && /claim:[\w-]+:s\b/.test(s.memo ?? '')) claims.push(s.signature)
      for (const signature of claims.reverse()) {
        const f = await read(signature)
        // A stranger can write the same words, but only our server signs for the treasury.
        if (f?.signers.includes(treasury) && f.at) return f.at
      }
      return null
    },

    async holdings(c, wallet) {
      const owner = new PublicKey(wallet), [l, accounts] = await Promise.all([live(c.mint, wallet), connection.getTokenAccountsByOwner(owner, { mint: new PublicKey(c.mint) })])
      if (!l) throw new Error(`The coin ${c.mint} was not found.`)
      return {
        quote: l.treasury.lamports + (l.treasury.wrapped ?? 0n), coin: accounts.value.reduce((n, a) => n + held(a.account), 0n),
        unclaimed: waiting(l), weight: l.road === 'lost' ? 0n : 1n,
      }
    },
  }
}
