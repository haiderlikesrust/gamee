import { z } from 'zod'
import { actionSchema } from '@/lib/director'
import { scheduleFix } from '@/lib/server/ai/scheduler'
import { direct, stopCard } from '@/lib/server/direct'
import { gameById, liveGame, mustOwn } from '@/lib/server/games'
import { fail } from '@/lib/server/http'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { studioPlan } from '@/lib/server/studio'
import { route } from '../../../handler'

/** The whole plan, with the words of every card. For the creator only. */
export const GET = route({ name: 'plan-read', auth: 'wallet', limits: [{ per: 'wallet', max: 120, every: MINUTE }] }, ({ params, wallet }) => {
  const row = liveGame(params.slug!)
  mustOwn(row, wallet)
  return studioPlan(row)
})

const body = z.union([
  /** All of them or none. meant: the creator was told that something cannot be built, and means something else. */
  z.object({ actions: z.array(actionSchema).min(1).max(8), meant: z.boolean().optional() }),
  /** Ends what the AI does right now on this card. */
  z.object({ stop: z.string().max(40) }),
  /** Yes to the small bugs that wait. */
  z.object({ repair: z.literal(true) }),
])
/** The only way to change the plan. The answer is the new one. */
export const POST = route(
  { name: 'plan', auth: 'wallet', limits: [{ per: 'wallet', max: 120, every: HOUR }, { per: 'ip', max: 240, every: HOUR }], body },
  ({ params, wallet, body: b }) => {
    const row = liveGame(params.slug!)
    mustOwn(row, wallet)
    if ('stop' in b) stopCard(row, wallet, b.stop)
    else if ('repair' in b) { if (!scheduleFix(row, true)) fail(409, 'not_now', 'The repair cannot start right now. The AI is busy with this game, or there is too little money for it.') } else direct(row, wallet, b.actions, b.meant)
    return studioPlan(gameById(row.id)!)
  },
)
