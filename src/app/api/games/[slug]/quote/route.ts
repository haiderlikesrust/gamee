import { chain } from '@/lib/server/chain'
import { gameRef, liveGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'
import { tradeSchema } from '../../../trade'

export const GET = route(
  { name: 'quote', limits: [{ per: 'ip', max: 120, every: MINUTE }], query: tradeSchema },
  ({ params, query: q }) => chain().quote(gameRef(liveGame(params.slug!)), q.side, q.amount, q.slippageBps),
)
