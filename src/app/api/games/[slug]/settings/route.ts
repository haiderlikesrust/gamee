import { z } from 'zod'
import { updateSettings } from '@/lib/server/creator'
import { liveGame } from '@/lib/server/games'
import { HOUR } from '@/lib/server/rate'
import { route } from '../../../handler'

/** Dials, look, minutes, news, wishes and never. What is not sent stays as it is, and the answer has all of it. meant: "I mean something else", after a wish was refused with open_line. */
export const PATCH = route(
  { name: 'settings', auth: 'wallet', limits: [{ per: 'wallet', max: 60, every: HOUR }, { per: 'ip', max: 120, every: HOUR }], body: z.unknown(), query: z.object({ meant: z.literal('1').optional() }) },
  ({ params, wallet, body, query }) => ({ settings: updateSettings(liveGame(params.slug!), wallet, body, !!query.meant) }),
)
