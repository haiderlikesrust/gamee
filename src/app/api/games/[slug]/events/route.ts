import { z } from 'zod'
import { planEvent } from '@/lib/server/creator'
import { liveGame } from '@/lib/server/games'
import { HOUR } from '@/lib/server/rate'
import { route } from '../../../handler'

/** Plans an event. The body is CupInput. meant: "I mean something else", after a line was refused with open_line. */
export const POST = route(
  { name: 'event', auth: 'wallet', limits: [{ per: 'wallet', max: 20, every: HOUR }, { per: 'ip', max: 40, every: HOUR }], body: z.unknown(), query: z.object({ meant: z.literal('1').optional() }) },
  ({ params, wallet, body, query }) => planEvent(liveGame(params.slug!), wallet, body, !!query.meant),
)
