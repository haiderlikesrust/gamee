import { browserRpc, chain, launchCost } from '@/lib/server/chain'
import { env } from '@/lib/server/env'
import { higgsfieldOn, payoutsOn } from '@/lib/server/games'
import { siteStates } from '@/lib/server/plugins/settings'
import { MINUTE } from '@/lib/server/rate'
import { BRAND, type PublicConfig } from '@/lib/types'
import { route } from '../handler'

export const dynamic = 'force-dynamic'

/** Meteora's share of every trading fee. Fixed by their program. */
const METEORA_SHARE = 0.2

export const GET = route({ name: 'config', limits: [{ per: 'ip', max: 120, every: MINUTE }] }, async (): Promise<PublicConfig> => {
  const e = env()
  const meteoraBps = e.TRADE_FEE_BPS * METEORA_SHARE
  const half = (e.TRADE_FEE_BPS - meteoraBps) / 2
  return {
    brand: BRAND,
    chainMode: e.CHAIN_MODE,
    aiMode: e.AI_MODE,
    higgsfield: higgsfieldOn(),
    rpcUrl: browserRpc(),
    launchCost: String(launchCost()),
    fees: { totalBps: e.TRADE_FEE_BPS, meteoraBps, treasuryBps: half, opsBps: half },
    startCapUsd: e.START_CAP_USD,
    bondCapUsd: e.BOND_CAP_USD,
    targetBudgetUsd: e.TARGET_BUDGET_USD,
    starterBudgetUsd: e.STARTER_BUDGET_USD,
    solUsd: await chain().solUsd(),
    autofixMinutes: e.AUTOFIX_INTERVAL_MINUTES,
    opsWallet: e.OPS_WALLET ?? null,
    payoutsEnabled: payoutsOn(),
    plugins: siteStates(),
  }
})
