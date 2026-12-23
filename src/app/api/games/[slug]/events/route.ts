import { z } from 'zod'
import { planEvent } from '@/lib/server/creator'
import { liveGame } from '@/lib/server/games'
import { HOUR } from '@/lib/server/rate'
import { route } from '../../../handler'

/** Plans an event. The body is CupInput. */
export const POST = route(
  { name: 'event', auth: 'wallet', limits: [{ per: 'wallet', max: 20, every: HOUR }, { per: 'ip', max: 40, every: HOUR }], body: z.unknown() },
  ({ params, wallet, body }) => planEvent(liveGame(params.slug!), wallet, body),
)
