import type { FeeRate, PublicConfig } from '../types'
import { chain } from './chain'
import type { PoolState } from './chain/types'
import { kvGet } from './db'
import { env } from './env'

/** Percent of the creator fees that pay the AI once prizes are open. Before that it is all of them. The rest stays in the treasury. */
export const TO_BUILDING = 50

/** The market cap in SOL with which every new coin begins, as it was read last. Null when nobody has asked pump.fun yet. */
export const startCapSol = (): number | null => kvGet<{ startCapSol: number }>(`launch-terms:${env().CHAIN_MODE}`)?.startCapSol ?? null

/** What the last look at a coin said about its fees. The columns of the game only have the two sums. */
export interface Market { fees: FeeRate; road: PoolState['road'] }
export const marketKey = (gameId: string) => `market:${gameId}`
/** Null before the first look. */
export const marketOf = (gameId: string) => kvGet<Market>(marketKey(gameId)) ?? null

/** What a trade costs on pump.fun and what of it comes to the game, as it is set there right now. */
export async function tradeFees(): Promise<PublicConfig['fees']> {
  const t = await chain().launchTerms()
  return { curve: t.fees, steps: t.steps, toBuilding: TO_BUILDING }
}
