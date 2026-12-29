import { chain } from './chain'
import { kvGet, kvSet } from './db'

// The keeper is our own wallet for network fees. Without SOL in it no fees can be claimed and no prize can be sent, so the
// worker writes down what is in it, for the admin page. It earns nothing, so losing its key loses no income.

const KEY = 'keeper'
/** SOL. Enough for some hundred claims, or for prizes to about sixty wallets that never held the coin. */
export const LOW_KEEPER = 0.05

export interface KeeperState { address: string; sol: number; at: number }
export const keeperState = () => kvGet<KeeperState>(KEY) ?? null

/** Only for the worker. */
export async function watchKeeper(): Promise<void> {
  const k = await chain().keeper()
  if (k) kvSet(KEY, { address: k.address, sol: Number(k.lamports) / 1e9, at: Date.now() } satisfies KeeperState)
}
