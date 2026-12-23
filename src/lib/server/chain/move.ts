import { get, run, tx } from '../db'
import { env } from '../env'
import type { DemoPool } from './demo'
import type { Coin } from './find'

// Takes a treasury from the wallet of one seed to the wallet of another, for the day when somebody else has seen the
// seed. Only npm run move-treasuries uses it. The site itself has no way to send a treasury to another wallet.

export interface Move {
  coin: Coin
  gameId: string
  from: string
  to: string
}

/** left: what could not come along, as a sentence. */
export interface Moved { signatures: string[]; left: string | null }

export interface Mover {
  /**
   * Hands over the right to the game's half of the fees, with everything that is still waiting in the pool, all coins and
   * all SOL. Each transaction does its part completely or not at all, and doing it again moves whatever is there then.
   */
  move(m: Move): Promise<Moved>
}

/** One line of an error. The first line of what web3.js throws only says that something failed, the second one says what. An address of an RPC can carry its key. */
export function reason(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e)
  return (/^Message: (.+)$/m.exec(text)?.[1] ?? text.split('\n')[0]!).replace(/\bhttps?:\/\/\S+/gi, 'the RPC').trim().replace(/\.$/, '')
}

/** Goes on the chain with it, see history.ts. The books of the game go along, so there is nothing to book. */
export const movedMemo = (gameId: string) => `moved:${gameId}`

export async function mover(): Promise<Mover> {
  if (env().CHAIN_MODE !== 'demo') return (await import('./move-real')).realMover()
  const { demoSend } = await import('./demo')
  return {
    move: async ({ coin: { mint }, gameId, from, to }) => tx(() => {
      const holds = (m: string) => BigInt(get<{ amount: string }>('SELECT amount FROM demo_balances WHERE owner = ? AND mint = ?', from, m)?.amount ?? 0)
      const pool = JSON.parse(get<{ state: string }>('SELECT state FROM demo_pools WHERE mint = ?', mint)!.state) as DemoPool
      if (pool.launch?.treasury === from) run('UPDATE demo_pools SET state = ? WHERE mint = ?', JSON.stringify({ ...pool, launch: { ...pool.launch, treasury: to } }), mint)
      // A wallet without a row starts with play money. A treasury never does.
      if (!get('SELECT 1 FROM demo_balances WHERE owner = ? AND mint = ?', to, 'SOL')) run(`INSERT INTO demo_balances(owner, mint, amount) VALUES(?, 'SOL', '0')`, to)
      const [quote, coin] = [holds('SOL'), holds(mint)]
      return { signatures: quote || coin ? [demoSend(mint, from, to, { quote, coin }, movedMemo(gameId))] : [], left: null }
    }),
  }
}
