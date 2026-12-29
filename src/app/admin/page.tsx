import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { Page } from '@/components/shell'
import { sessionWallet } from '@/lib/server/auth'
import { coverTrouble } from '@/lib/server/ai/cover-orders'
import { siteSpendUsd } from '@/lib/server/ai/openrouter'
import { reportsView } from '@/lib/server/chat-reports'
import { all, kvGet } from '@/lib/server/db'
import { env, isAdmin } from '@/lib/server/env'
import { offGames } from '@/lib/server/off'
import { platformState } from '@/lib/server/platform'
import { starters } from '@/lib/server/starters'
import { NEVER_STOPS, STOP_INFO, stopStates } from '@/lib/server/stops'
import { MILESTONES, USD } from '@/lib/types'
import { baseAlerts, basesView } from './bases-server'
import { Dashboard, type JobLine, type Outside } from './dashboard'
import { pluginView } from './plugins-server'
import { safetyView } from './safety-server'

export const metadata: Metadata = { title: 'Admin', robots: { index: false, follow: false } }

const KINDS: Record<string, string> = { autofix: 'Bug fix', request: 'Change request' }

/** Only runs for admins. The page re-renders on a timer, so this stays current. */
function recentJobs(): JobLine[] {
  return all<{ id: string; mint: string; name: string; kind: string; milestone: string | null; status: string; error: string | null; budget: number; spent: number; at: number }>(
    `SELECT j.id, g.mint, g.name, j.kind, j.milestone, j.status, j.error, j.budget_usd budget, j.spent_usd spent, COALESCE(j.finished_at, j.started_at, j.created_at) at
     FROM jobs j JOIN games g ON g.id = j.game_id WHERE j.status IN ('queued','running','failed')
     ORDER BY j.status = 'failed', at DESC LIMIT 40`,
  ).map((j) => ({
    id: j.id, mint: j.mint, game: j.name, status: j.status as JobLine['status'], error: j.error, at: j.at,
    what: MILESTONES.find((m) => m.id === j.milestone)?.name ?? KINDS[j.kind] ?? j.kind,
    budgetUsd: j.budget / USD, spentUsd: j.spent / USD,
  }))
}

/** Paid services besides OpenRouter, and what play money has spent on them. */
function outside(): Outside {
  const e = env()
  return {
    higgsfield: { connected: !!e.HIGGSFIELD_KEY_ID, trouble: kvGet<Outside['higgsfield']['trouble']>('higgsfield.trouble') ?? null },
    covers: coverTrouble(),
    demoLimit: e.CHAIN_MODE === 'demo' && e.AI_MODE === 'openrouter' ? { usedUsd: siteSpendUsd(), limitUsd: e.DEMO_AI_LIMIT_USD } : null,
  }
}

export default async function AdminPage() {
  const admin = isAdmin(sessionWallet({ headers: await headers() }))
  const [safety, bases] = admin ? [safetyView(), basesView()] : [null!, []]
  return (
    <Page className="pt-4">
      <Dashboard server={admin ? { jobs: recentJobs(), plugins: pluginView(), platform: platformState(), starts: starters().map(({ id, name }) => ({ id, name })), off: offGames(), talk: reportsView(), stops: { switches: stopStates().map((s) => ({ ...s, ...STOP_INFO[s.id] })), never: NEVER_STOPS }, safety: { ...safety, alerts: [...safety.alerts, ...baseAlerts(bases)] }, bases, ...outside() } : null} />
    </Page>
  )
}
