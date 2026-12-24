import { z } from 'zod'
import { liveGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { preparePurchase } from '@/lib/server/shop'
import { route } from '../../../handler'

export const POST = route(
  { name: 'purchase', auth: 'wallet', limits: [{ per: 'ip', max: 600, every: MINUTE }, { per: 'wallet', max: 20, every: MINUTE }], body: z.object({ itemId: z.string().max(32) }) },
  ({ params, wallet, body }) => preparePurchase(liveGame(params.slug!), wallet, body.itemId),
)
