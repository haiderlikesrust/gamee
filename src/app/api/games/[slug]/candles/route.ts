import { z } from 'zod'
import { STEPS } from '@/lib/candles'
import { candlesOf, needsLook } from '@/lib/server/candles'
import { syncGame } from '@/lib/server/chain/sync'
import { gameById, liveGame } from '@/lib/server/games'
import { logError } from '@/lib/server/http'
import { MINUTE, oneAtATime } from '@/lib/server/rate'
import { route } from '../../../handler'

const query = z.object({ step: z.enum(STEPS).default('1m'), before: z.coerce.number().int().min(0).max(8.64e15).optional() })

/** When this process last asked the chain about a coin that has never been looked at. */
const asked = new Map<string, number>()

export const GET = route({ name: 'candles', same: 2, limits: [{ per: 'ip', max: 2_400, every: MINUTE }], query }, async ({ params, query: q }) => {
  let row = liveGame(params.slug!)
  // Once per coin: where it started and where it bonds is written on the chain. Everything else is read from here.
  if (needsLook(row.id)) {
    await oneAtATime(`first-look:${row.id}`, async () => {
      if (!needsLook(row.id) || (asked.get(row.id) ?? 0) > Date.now() - MINUTE) return
      asked.set(row.id, Date.now())
      await syncGame(row.id).catch((e: unknown) => logError('first look', e))
    })
    row = gameById(row.id)!
  }
  return candlesOf(row, q.step, q.before)
})
