import { liveGame } from '@/lib/server/games'
import { clientIp } from '@/lib/server/http'
import { startSession } from '@/lib/server/play'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

export const POST = route(
  { name: 'session', limits: [{ per: 'ip', max: 300, every: MINUTE }, { per: 'ip', max: 4_000, every: HOUR }] },
  ({ req, params, wallet }) => startSession(liveGame(params.slug!), wallet, clientIp(req)),
)
