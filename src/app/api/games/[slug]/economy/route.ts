import { z } from 'zod'
import { updateEconomy } from '@/lib/server/creator'
import { economyOf, liveGame, mustOwn } from '@/lib/server/games'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

/** For the creator only, because it has the wallets they picked by hand. Everybody else gets the rest with the game. */
export const GET = route({ name: 'economy-read', auth: 'wallet', limits: [{ per: 'wallet', max: 60, every: MINUTE }] }, ({ params, wallet }) => {
  const row = liveGame(params.slug!)
  mustOwn(row, wallet)
  return { economy: economyOf(row) }
})

/** Replaces the whole economy. Use the answer from then on: a rule whose words changed has a new id. */
export const PATCH = route(
  { name: 'economy', auth: 'wallet', limits: [{ per: 'wallet', max: 30, every: HOUR }, { per: 'ip', max: 60, every: HOUR }], body: z.unknown() },
  ({ params, wallet, body }) => ({ economy: updateEconomy(liveGame(params.slug!), wallet, body) }),
)
