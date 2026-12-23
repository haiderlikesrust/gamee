import { z } from 'zod'
import { liveGame } from '@/lib/server/games'
import { reportBug } from '@/lib/server/play'
import { HOUR } from '@/lib/server/rate'
import { route } from '../../../handler'

const body = z.object({ sessionId: z.string().max(40), source: z.enum(['auto', 'player']), message: z.string().max(4000), detail: z.string().max(20_000).optional() })

export const POST = route({ name: 'bugs', limits: [{ per: 'ip', max: 40, every: HOUR }], body }, ({ params, body: b }) => {
  reportBug(liveGame(params.slug!), b.sessionId, b.source, b.message, b.detail)
  return { ok: true }
})
