import { z } from 'zod'
import { feed, liveGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

const query = z.object({ after: z.coerce.number().int().min(0).optional() })

export const GET = route({ name: 'feed', limits: [{ per: 'ip', max: 240, every: MINUTE }], query }, ({ params, query: q }) => ({ events: feed(liveGame(params.slug!).id, q.after) }))
