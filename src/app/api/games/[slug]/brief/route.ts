import { z } from 'zod'
import { briefView, updateBrief } from '@/lib/server/brief'
import { liveGame, mustOwn } from '@/lib/server/games'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

/** What the AI is held to when it builds this game. For the creator only. */
export const GET = route({ name: 'brief-read', auth: 'wallet', limits: [{ per: 'wallet', max: 60, every: MINUTE }] }, ({ params, wallet }) => {
  const row = liveGame(params.slug!)
  mustOwn(row, wallet)
  return briefView(row)
})

/** Replaces the whole brief. It counts from the next build step. */
export const PUT = route(
  { name: 'brief', auth: 'wallet', limits: [{ per: 'wallet', max: 40, every: HOUR }, { per: 'ip', max: 80, every: HOUR }], body: z.unknown() },
  ({ params, wallet, body }) => updateBrief(liveGame(params.slug!), wallet, body),
)
