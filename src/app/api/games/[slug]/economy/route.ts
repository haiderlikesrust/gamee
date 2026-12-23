import { z } from 'zod'
import { liveGame, updateEconomy } from '@/lib/server/games'
import { HOUR } from '@/lib/server/rate'
import { route } from '../../../handler'

export const PATCH = route(
  { name: 'economy', auth: 'wallet', limits: [{ per: 'wallet', max: 30, every: HOUR }, { per: 'ip', max: 60, every: HOUR }], body: z.unknown() },
  ({ params, wallet, body }) => ({ economy: updateEconomy(liveGame(params.slug!), wallet, body) }),
)
