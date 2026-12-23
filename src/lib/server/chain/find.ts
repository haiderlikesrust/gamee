import { existsSync } from 'node:fs'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { all, get } from '../db'
import { dataPath, env } from '../env'
import type { DemoPool } from './demo'
import { keeperPath, keeperSecretKey, seeds, treasuryAddresses } from './keys'

// Finds our coins without a database: the seed, the keeper's address and the chain are enough. It only reads, so it can
// run anywhere and at any time.

export interface Coin {
  mint: string
  pool: string
  config: string
  dammPool: string | null
  /** The wallet that signed for the pool as its creator, or got that right later. */
  creator: string
  name: string | null
  symbol: string | null
  uri: string | null
}

/** The first transaction of a coin: who paid for it, and when in milliseconds. */
export interface Birth { wallet: string; signature: string; at: number }

/** What a wallet has of one coin. weight: above zero when it earns the game's half of the fees. unclaimed: how much of that is waiting in the pool. */
export interface Holdings { quote: bigint; coin: bigint; unclaimed: bigint; weight: bigint }

/** One interface, so the commands and their tests run on the demo chain, on the real one, and on a fake of it. */
export interface Finder {
  /** Every coin on every curve of our keeper. Anybody may launch there, so ask treasuryNow() which are ours. */
  coins(): Promise<Coin[]>
  coin(mint: string): Promise<Coin | null>
  /** Null when the chain does not give out the first transaction. */
  birth(mint: string): Promise<Birth | null>
  holdings(coin: Coin, wallet: string): Promise<Holdings>
}

export interface Where {
  /** The keeper's address, when its key file is gone. */
  keeper?: string
  /** Any coin of ours. Its curve names the keeper. */
  coin?: string
}

/** The treasury that earns for this coin right now, whichever seed made it. Null: this coin is not one of ours. */
export async function treasuryNow(f: Finder, coin: Coin, from = seeds()): Promise<(Holdings & { address: string }) | null> {
  // On the curve the pool names the wallet, and it had to sign the launch, which for a treasury only this server can.
  // After bonding, whoever holds the locked position earns, so look at each of ours. Anybody can send a treasury a small one.
  let best: (Holdings & { address: string }) | null = null
  for (const address of treasuryAddresses(coin.mint, from)) {
    if (!coin.dammPool && address !== coin.creator) continue
    const h = { address, ...(await f.holdings(coin, address)) }
    if (h.weight > (best?.weight ?? 0n) || (!best && address === coin.creator)) best = h
  }
  return best
}

export async function finder(where: Where = {}): Promise<Finder> {
  const e = env()
  if (e.CHAIN_MODE === 'demo') return demoFinder()
  const [{ Connection }, { realFinder }] = await Promise.all([import('@solana/web3.js'), import('./find-real')])
  const keepers = where.keeper ? [where.keeper] : existsSync(keeperPath()) ? [bs58.encode(nacl.sign.keyPair.fromSecretKey(keeperSecretKey()).publicKey)] : []
  if (!keepers.length && !where.coin) {
    throw new Error(`No keeper key at ${keeperPath()}, so it is not known which curves are ours. Put the file back, or add --keeper with its address, or --coin with the address of any coin of this site.`)
  }
  return realFinder(new Connection(e.RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed'), { keepers, mints: where.coin ? [where.coin] : [] })
}

/** The pretend chain lives in the site's own database. */
function demoFinder(): Finder {
  if (!existsSync(dataPath('coinop.db'))) throw new Error(`The demo chain is part of the database, and there is none at ${dataPath('coinop.db')}.`)
  const stored = (mint: string) => {
    const s = get<{ state: string }>('SELECT state FROM demo_pools WHERE mint = ?', mint)?.state
    return s ? (JSON.parse(s) as DemoPool) : null
  }
  const read = (mint: string, p: DemoPool | null): Coin | null => p?.launch
    ? { mint, pool: p.pool, config: p.config, dammPool: p.damm?.address ?? null, creator: p.launch.treasury, name: p.launch.name, symbol: p.launch.symbol, uri: p.launch.uri }
    : null
  const holds = (owner: string, mint: string) => BigInt(get<{ amount: string }>('SELECT amount FROM demo_balances WHERE owner = ? AND mint = ?', owner, mint)?.amount ?? 0)
  return {
    coins: async () => all<{ mint: string; state: string }>('SELECT mint, state FROM demo_pools ORDER BY rowid').flatMap((r) => read(r.mint, JSON.parse(r.state) as DemoPool) ?? []),
    coin: async (mint) => read(mint, stored(mint)),
    birth: async (mint) => { const l = stored(mint)?.launch; return l ? { wallet: l.wallet, signature: l.signature, at: l.at } : null },
    holdings: async (c, wallet) => {
      const p = stored(c.mint)
      const earns = p?.launch?.treasury === wallet
      return { quote: holds(wallet, 'SOL'), coin: holds(wallet, c.mint), unclaimed: earns ? BigInt(p!.treasuryFees) : 0n, weight: earns ? 1n : 0n }
    },
  }
}
