import { z } from 'zod'
import { DIRECT } from '@/lib/director'
import { sendBack, take, throwAway } from '@/lib/server/ai/tryouts'
import { gameById, liveGame, mustOwn } from '@/lib/server/games'
import { HOUR } from '@/lib/server/rate'
import { studioPlan } from '@/lib/server/studio'
import { route } from '../../../handler'

const id = z.string().max(40)
const body = z.discriminatedUnion('do', [
  z.object({ do: z.literal('take'), id }), z.object({ do: z.literal('away'), id }),
  /** add: more money for its card, in micros. */
  z.object({ do: z.literal('back'), id, remarks: z.string().trim().min(3, 'Say what should be different.').max(DIRECT.cardText), add: z.number().int().min(DIRECT.least).max(DIRECT.most).optional() }),
])
/** What its creator decides about a version that players do not have yet. */
export const POST = route(
  { name: 'tryout', auth: 'wallet', limits: [{ per: 'wallet', max: 40, every: HOUR }, { per: 'ip', max: 80, every: HOUR }], body },
  ({ params, wallet, body: b }) => {
    const row = liveGame(params.slug!)
    mustOwn(row, wallet)
    if (b.do === 'take') take(row, wallet, b.id)
    else if (b.do === 'away') throwAway(row, wallet, b.id)
    else sendBack(row, wallet, b.id, b.remarks, b.add)
    return studioPlan(gameById(row.id)!)
  },
)
