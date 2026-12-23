import type { PublicConfig } from '../types'
import { env } from './env'

/** Meteora's share of every trading fee. Fixed by their program. */
const METEORA_SHARE = 0.2

/** How the fee of a trade is divided, in hundredths of a percent of the trade. */
export function tradeFees(): PublicConfig['fees'] {
  const totalBps = env().TRADE_FEE_BPS
  const meteoraBps = totalBps * METEORA_SHARE
  const half = (totalBps - meteoraBps) / 2
  return { totalBps, meteoraBps, treasuryBps: half, opsBps: half }
}
