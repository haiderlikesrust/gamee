import { aiPaused, credits } from '@/lib/server/ai/openrouter'
import { get, kvGet } from '@/lib/server/db'
import { env } from '@/lib/server/env'
import { adminGames, payoutsOn, type AdminGame } from '@/lib/server/games'
import { logError } from '@/lib/server/http'
import { DAY, MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

export interface AdminOverview {
  modes: { chain: string; ai: string; payouts: boolean }
  /** Dollars. */
  totals: { games: number; earnedUsd: number; starterUsd: number; spentUsd: number; treasuryEarnedUsd: number; volumeUsd: number; players24h: number; openBugs: number; activeJobs: number; pendingRewards: number }
  /** remainingUsd is null in demo mode and when the key has no limit. paused says why building has stopped, if it has. */
  openrouter: { remainingUsd: number | null; error: string | null; paused: string | null }
  worker: { alive: boolean; startedAt: number | null }
  games: AdminGame[]
}

const count = (sql: string, ...args: number[]) => get<{ n: number }>(sql, ...args)?.n ?? 0

export const GET = route({ name: 'admin', auth: 'admin', limits: [{ per: 'ip', max: 60, every: MINUTE }] }, async (): Promise<AdminOverview> => {
  const games = adminGames()
  const sum = (pick: (g: AdminGame) => number) => games.reduce((s, g) => s + pick(g), 0)
  const credit = await credits().then(
    (c) => ({ remainingUsd: c.remainingUsd, error: null }),
    (e: unknown) => {
      logError('openrouter credit', e)
      return { remainingUsd: null, error: 'OpenRouter did not answer, so the credit left is unknown.' }
    },
  )
  // Written by worker/index.ts every few seconds while it runs.
  const lease = kvGet<{ until: number; startedAt: number }>('worker.lease')
  const alive = lease !== undefined && lease.until > Date.now()
  return {
    modes: { chain: env().CHAIN_MODE, ai: env().AI_MODE, payouts: payoutsOn() },
    totals: {
      games: games.length,
      earnedUsd: sum((g) => g.earnedUsd),
      starterUsd: sum((g) => g.starterUsd),
      spentUsd: sum((g) => g.spentUsd),
      treasuryEarnedUsd: sum((g) => g.treasuryEarnedUsd),
      volumeUsd: sum((g) => g.volumeUsd),
      players24h: count('SELECT COUNT(DISTINCT COALESCE(wallet, visitor, id)) n FROM sessions WHERE started_at > ? AND runs > 0 AND room <> 2', Date.now() - DAY),
      openBugs: sum((g) => g.openBugs),
      activeJobs: sum((g) => (g.job ? 1 : 0)),
      pendingRewards: count(`SELECT COUNT(*) n FROM rewards WHERE status = 'pending'`),
    },
    openrouter: { ...credit, paused: aiPaused()?.reason ?? null },
    worker: { alive, startedAt: alive ? lease.startedAt : null },
    games,
  }
})
