import { existsSync } from 'node:fs'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { all, get } from '../db'
import { dataPath, env } from '../env'
import type { DemoPool } from './demo'
import { keeperPath, keeperSecretKey, seeds, treasuryAddresses } from './keys'
import type { Road } from './types'

// Finds our coins without a database: the seed, the keeper's address and the chain are enough. It only reads, so it can
// run anywhere and at any time.

export interface Coin {
  mint: string
  /** The curve on pump.fun. */
  pool: string
  /** The pool on PumpSwap, once it is there. */
  ammPool: string | null
  /** The wallet that gets the creator fees now. */
  creator: string
  /** shared: it gets them through a fee sharing of pump.fun, which is how a treasury moves to another wallet. */
  road: Road
  name: string | null
  symbol: string | null
  uri: string | null
}

/** The first transaction of a coin: who paid for it, and when in milliseconds. */
export interface Birth { wallet: string; signature: string; at: number }

/** What a wallet has of one coin. quote: plain and wrapped SOL. weight: above zero when it earns the creator fees. unclaimed: how much of them is still waiting. */
export interface Holdings { quote: bigint; coin: bigint; unclaimed: bigint; weight: bigint }

/** One interface, so the commands and their tests run on the demo chain, on the real one, and on a fake of it. */
export interface Finder {
  /** Every coin the keeper has ever claimed fees for, and those that were named. Ask treasuryNow() which are ours. */
  coins(): Promise<Coin[]>
  coin(mint: string): Promise<Coin | null>
  /** Null when the chain does not give out the first transaction. */
  birth(mint: string): Promise<Birth | null>
  holdings(coin: Coin, wallet: string): Promise<Holdings>
  /** When this treasury first kept half of its creator fees, in milliseconds. Null: it never did. */
  opened(coin: Coin, treasury: string): Promise<number | null>
}

export interface Where {
  /** The keeper's address, when its key file is gone. */
  keeper?: string
  /** Coins that are known by their address. The only way to one that never had a claim. */
  coins?: string[]
}

/** The treasury that earns for this coin right now, whichever seed made it. Null: this coin is not one of ours. */
export async function treasuryNow(f: Finder, coin: Coin, from = seeds()): Promise<(Holdings & { address: string }) | null> {
  // The launch names the wallet, and it follows from the seed and the coin, so nobody else can have made a coin that names it.
  const address = treasuryAddresses(coin.mint, from).find((a) => a === coin.creator)
  return address ? { address, ...(await f.holdings(coin, address)) } : null
}

export async function finder(where: Where = {}): Promise<Finder> {
  const e = env()
  if (e.CHAIN_MODE === 'demo') return demoFinder()
  const [{ Connection }, { realFinder }] = await Promise.all([import('@solana/web3.js'), import('./find-real')])
  const keepers = where.keeper ? [where.keeper] : existsSync(keeperPath()) ? [bs58.encode(nacl.sign.keyPair.fromSecretKey(keeperSecretKey()).publicKey)] : []
  if (!keepers.length && !where.coins?.length) {
    throw new Error(`No keeper key at ${keeperPath()}, so it is not known which coins are ours. Put the file back, or add --keeper with its address, or --coin with the address of each coin of this site.`)
  }
  return realFinder(new Connection(e.RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed'), { keepers, mints: where.coins ?? [] })
}

/** The pretend chain lives in the site's own database. */
function demoFinder(): Finder {
  if (!existsSync(dataPath('ploot.db'))) throw new Error(`The demo chain is part of the database, and there is none at ${dataPath('ploot.db')}.`)
  const stored = (mint: string) => {
    const s = get<{ state: string }>('SELECT state FROM demo_pools WHERE mint = ?', mint)?.state
    return s ? (JSON.parse(s) as DemoPool) : null
  }
  // Without that account it is from before this site used pump.fun.
  const read = (mint: string, p: DemoPool | null): Coin | null => p?.launch && p.curve.vToken
    ? { mint, pool: p.pool, ammPool: p.amm?.address ?? null, creator: p.launch.treasury, road: 'own', name: p.launch.name, symbol: p.launch.symbol, uri: p.launch.uri }
    : null
  const holds = (owner: string, mint: string) => BigInt(get<{ amount: string }>('SELECT amount FROM demo_balances WHERE owner = ? AND mint = ?', owner, mint)?.amount ?? 0)
  return {
    coins: async () => all<{ mint: string; state: string }>('SELECT mint, state FROM demo_pools ORDER BY rowid').flatMap((r) => read(r.mint, JSON.parse(r.state) as DemoPool) ?? []),
    coin: async (mint) => read(mint, stored(mint)),
    birth: async (mint) => { const l = stored(mint)?.launch; return l ? { wallet: l.wallet, signature: l.signature, at: l.at } : null },
    opened: async (_coin, treasury) => get<{ at: number | null }>(`SELECT MIN(at) at FROM demo_txs WHERE treasury = ? AND json_extract(tx, '$.memo') LIKE 'claim:%:s'`, treasury)?.at ?? null,
    holdings: async (c, wallet) => {
      const p = stored(c.mint)
      const earns = p?.launch?.treasury === wallet
      return { quote: holds(wallet, 'SOL'), coin: holds(wallet, c.mint), unclaimed: earns ? BigInt(p!.waiting.curve) + BigInt(p!.waiting.pool) : 0n, weight: earns ? 1n : 0n }
    },
  }
}
