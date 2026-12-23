import { z } from 'zod'
import { MINUTE } from '@/lib/server/rate'
import { go, payoutsHeld, stop, STOPS, stopStates } from '@/lib/server/stops'
import { route } from '../../handler'

const now = () => ({ stops: stopStates(), held: payoutsHeld() })

/** The same switches as npm run stop and npm run go. They are files, so either side sees what the other did. */
export const POST = route({ name: 'admin-stops', auth: 'admin', limits: [{ per: 'ip', max: 30, every: MINUTE }], body: z.object({ what: z.array(z.enum(STOPS)).min(1).max(STOPS.length), on: z.boolean() }) },
  ({ body, wallet }) => {
    for (const id of body.what) {
      if (body.on) go(id)
      else stop(id, `the admin page, wallet ${wallet},`)
    }
    return now()
  })
