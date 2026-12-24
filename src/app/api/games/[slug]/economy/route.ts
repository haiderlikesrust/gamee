import { z } from 'zod'
import { togetherFor, updateEconomy } from '@/lib/server/creator'
import { economyOf, liveGame, mustOwn } from '@/lib/server/games'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

/** For the creator only, because it has the wallets they picked by hand. Everybody else gets the rest with the game. together: how people can play the version that is live. */
export const GET = route({ name: 'economy-read', auth: 'wallet', limits: [{ per: 'wallet', max: 60, every: MINUTE }] }, ({ params, wallet }) => {
  const row = liveGame(params.slug!)
  mustOwn(row, wallet)
  return { economy: economyOf(row), together: togetherFor(row) }
})

/** Replaces the whole economy. Use the answer from then on: a rule whose words changed has a new id. meant: "I mean something else", after a rule in words was refused with open_line. */
export const PATCH = route(
  { name: 'economy', auth: 'wallet', limits: [{ per: 'wallet', max: 30, every: HOUR }, { per: 'ip', max: 60, every: HOUR }], body: z.unknown(), query: z.object({ meant: z.literal('1').optional() }) },
  ({ params, wallet, body, query }) => ({ economy: updateEconomy(liveGame(params.slug!), wallet, body, !!query.meant) }),
)
