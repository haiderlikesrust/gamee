import { chain } from './chain'
import { get, kvGet, kvSet } from './db'
import { DAY } from './rate'
import { stopped } from './stops'

// The keeper is our own wallet for network fees. Without SOL in it nobody can launch and no prize can be sent, so the worker
// writes down what is in it, for the admin page.

const KEY = 'keeper'
/** SOL. Enough for a few new curves and some hundred payments. */
export const LOW_KEEPER = 0.05

export interface KeeperState { address: string; sol: number; at: number }
export const keeperState = () => kvGet<KeeperState>(KEY) ?? null

/** Only for the worker. */
export async function watchKeeper(): Promise<void> {
  const k = await chain().keeper()
  if (!k) return
  kvSet(KEY, { address: k.address, sol: Number(k.lamports) / 1e9, at: Date.now() } satisfies KeeperState)
  // A curve costs the keeper a little, and a new one is needed whenever SOL has moved by 3 percent. So it is only made
  // ahead of time while people launch.
  if (!stopped('launches') && get(`SELECT 1 FROM games WHERE created_at > ? LIMIT 1`, Date.now() - DAY)) await chain().readyToLaunch()
}
