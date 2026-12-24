import { z } from 'zod'
import { MINUTE } from '@/lib/server/rate'
import { siteStats, SPANS } from '@/lib/server/stats'
import { route } from '../handler'

const query = z.object({ span: z.enum(SPANS).default('7d') })

export const GET = route({ name: 'stats', same: 10, limits: [{ per: 'ip', max: 1_200, every: MINUTE }], query }, ({ query: q }) => siteStats(q.span))
