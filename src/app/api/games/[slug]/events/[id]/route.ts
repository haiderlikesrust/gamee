import { callOffEvent } from '@/lib/server/creator'
import { liveGame } from '@/lib/server/games'
import { HOUR } from '@/lib/server/rate'
import { route } from '../../../../handler'

/** Calls off an event that has not started yet. */
export const DELETE = route({ name: 'event-off', auth: 'wallet', limits: [{ per: 'wallet', max: 40, every: HOUR }] }, ({ params, wallet }) => {
  callOffEvent(liveGame(params.slug!), wallet, params.id!)
  return { ok: true }
})
