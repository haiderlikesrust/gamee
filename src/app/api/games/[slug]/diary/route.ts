import { z } from 'zod'
import { buildOf } from '@/lib/server/ai/jobs'
import { diaryView } from '@/lib/server/diary'
import { undo } from '@/lib/server/direct'
import { gameById, liveGame, mustOwn } from '@/lib/server/games'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

/** What happened, newest first, with what it cost. For the creator only. */
export const GET = route(
  { name: 'diary-read', auth: 'wallet', limits: [{ per: 'wallet', max: 60, every: MINUTE }], query: z.object({ before: z.coerce.number().int().positive().optional() }) },
  ({ params, wallet, query }) => {
    const row = liveGame(params.slug!)
    mustOwn(row, wallet)
    return diaryView(row, buildOf(row), query.before)
  },
)

/** Takes the newest change of the plan back. */
export const POST = route(
  { name: 'diary', auth: 'wallet', limits: [{ per: 'wallet', max: 60, every: HOUR }, { per: 'ip', max: 120, every: HOUR }], body: z.object({ undo: z.number().int().positive() }) },
  ({ params, wallet, body }) => {
    const row = liveGame(params.slug!)
    undo(row, wallet, body.undo)
    const now = gameById(row.id)!
    return diaryView(now, buildOf(now))
  },
)
