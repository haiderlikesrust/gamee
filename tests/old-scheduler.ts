import { all, get, type GameRow } from '../src/lib/server/db'
import { carried, FIX_BUDGET, MAX_ATTEMPTS, MIN_JOB_USD, MOVED } from '../src/lib/server/ai/jobs'
import { budget, milestoneCost, milestoneThreshold } from '../src/lib/server/ledger'
import { MILESTONES, type MilestoneId } from '../src/lib/types'

// What chose the next build before creators had a plan, word for word. A game nobody directs has to be built exactly like this.

const takenDown = (gameId: string, milestone: string) =>
  all<{ n: number }>(`SELECT v.n FROM versions v JOIN jobs j ON j.id = v.job_id WHERE j.game_id = ? AND j.milestone = ? AND v.status = 'rolled_back' ORDER BY v.n DESC`, gameId, milestone).map((v) => v.n)
const isBuilt = (gameId: string, milestone: string) =>
  get(`SELECT 1 FROM jobs j WHERE j.game_id = ? AND j.milestone = ? AND j.status = 'passed'
    AND NOT EXISTS (SELECT 1 FROM versions v WHERE v.game_id = j.game_id AND v.job_id = j.id AND v.status = 'rolled_back')`, gameId, milestone) !== undefined
const failedTries = (gameId: string, milestone: string) =>
  get<{ n: number }>(`SELECT COUNT(*) n FROM jobs WHERE game_id = ? AND milestone = ? AND status = 'failed' AND COALESCE(error, '') <> ?`, gameId, milestone, MOVED)!.n

export function oldStepPrice(g: Pick<GameRow, 'id' | 'version_n' | 'target_usd'>, id: MilestoneId): { budget: number; needs: number; missing: number; lost?: number } {
  const cost = milestoneCost(g.target_usd, id), b = budget(g.id)
  if (id === 'upkeep') return { budget: 0, needs: cost, missing: Math.max(0, milestoneThreshold(g.target_usd, id) - b.earned) }
  const [lost] = takenDown(g.id, id)
  const price = (most: number, needs: number, threshold = 0) => ({ budget: Math.min(most, Math.max(b.available, 0)), needs, missing: Math.max(0, needs - b.available, threshold - b.earned), ...(lost !== undefined && { lost }) })
  if (lost !== undefined && lost > (g.version_n ?? 0)) return price(Math.min(cost, FIX_BUDGET), Math.min(cost, MIN_JOB_USD))
  if (id === 'playable') return price(cost, MIN_JOB_USD)
  const rest = Math.max(cost - (carried(g.id, id)?.spent || 0), Math.min(cost, MIN_JOB_USD))
  return price(rest, rest, milestoneThreshold(g.target_usd, id))
}

const RETRY_AFTER = [0, 2 * 60_000, 10 * 60_000]
export function oldNextMilestone(g: GameRow) {
  for (const m of MILESTONES) {
    if (m.id === 'upkeep') return null
    if (isBuilt(g.id, m.id)) continue
    if (takenDown(g.id, m.id).length > 1) continue
    const tries = failedTries(g.id, m.id)
    if (tries >= MAX_ATTEMPTS) continue
    const last = get<{ t: number | null }>(`SELECT MAX(finished_at) t FROM jobs WHERE game_id = ? AND milestone = ? AND status = 'failed'`, g.id, m.id)?.t ?? 0
    if (Date.now() < last + RETRY_AFTER[tries]!) return null
    const { missing, budget: most, lost } = oldStepPrice(g, m.id)
    return missing > 0 ? null : { milestone: m, budget: most, tries, lost }
  }
  return null
}
export function oldOpenRepair(g: Pick<GameRow, 'id' | 'version_n'>): MilestoneId | null {
  return MILESTONES.find((m) => {
    if (m.id === 'upkeep' || isBuilt(g.id, m.id)) return false
    const lost = takenDown(g.id, m.id)
    return lost.length === 1 && lost[0]! > (g.version_n ?? 0) && failedTries(g.id, m.id) < MAX_ATTEMPTS
  })?.id ?? null
}
