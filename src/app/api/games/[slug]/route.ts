import { gameDetail, liveGame } from '@/lib/server/games'
import { lookQuickly } from '@/lib/server/here'
import { clientIp } from '@/lib/server/http'
import { visitorOf } from '@/lib/server/play'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

export const GET = route({ name: 'game', same: 2, limits: [{ per: 'ip', max: 2_400, every: MINUTE }] }, async ({ req, params, wallet }) => {
  const row = liveGame(params.slug!)
  await lookQuickly()
  return gameDetail(row, { wallet, visitor: visitorOf(clientIp(req)) })
})
