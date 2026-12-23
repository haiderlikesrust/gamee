import { z } from 'zod'
import { MINUTE } from '@/lib/server/rate'
import { siteStats, SPANS } from '@/lib/server/stats'
import { route } from '../handler'

const query = z.object({ span: z.enum(SPANS).default('7d') })

export const GET = route({ name: 'stats', limits: [{ per: 'ip', max: 120, every: MINUTE }], query }, ({ query: q }) => siteStats(q.span))
