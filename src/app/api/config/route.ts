import { browserRpc, chain, launchCost } from '@/lib/server/chain'
import { env, roomsAt } from '@/lib/server/env'
import { tradeFees } from '@/lib/server/fees'
import { higgsfieldOn, payoutsOn } from '@/lib/server/games'
import { siteStates } from '@/lib/server/plugins/settings'
import { MINUTE } from '@/lib/server/rate'
import { payoutsHeld, stopped } from '@/lib/server/stops'
import { BRAND, type PublicConfig } from '@/lib/types'
import { route } from '../handler'

export const dynamic = 'force-dynamic'

export const GET = route({ name: 'config', same: 5, limits: [{ per: 'ip', max: 1_200, every: MINUTE }] }, async (): Promise<PublicConfig> => {
  const e = env()
  return {
    brand: BRAND,
    chainMode: e.CHAIN_MODE,
    aiMode: e.AI_MODE,
    higgsfield: higgsfieldOn(),
    rpcUrl: browserRpc(),
    launchCost: String(launchCost()),
    fees: tradeFees(),
    startCapUsd: e.START_CAP_USD,
    bondCapUsd: e.BOND_CAP_USD,
    targetBudgetUsd: e.TARGET_BUDGET_USD,
    starterBudgetUsd: e.STARTER_BUDGET_USD,
    solUsd: await chain().solUsd(),
    autofixMinutes: e.AUTOFIX_INTERVAL_MINUTES,
    opsWallet: e.OPS_WALLET ?? null,
    payoutsEnabled: payoutsOn(),
    paused: { payouts: payoutsHeld() !== null, launches: stopped('launches'), building: stopped('building') },
    plugins: siteStates(),
    together: roomsAt() !== null,
  }
})
