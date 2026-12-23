import { z } from 'zod'
import { liveGame, priceHistory } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

const query = z.object({ range: z.enum(['1h', '1d', '1w', 'all']).default('1d') })

export const GET = route({ name: 'prices', limits: [{ per: 'ip', max: 240, every: MINUTE }], query }, ({ params, query: q }) => ({ points: priceHistory(liveGame(params.slug!), q.range) }))
