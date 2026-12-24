import { chain } from '@/lib/server/chain'
import { gameRef, tradedGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'
import { tradeSchema } from '../../../trade'

export const GET = route(
  { name: 'quote', limits: [{ per: 'ip', max: 1_200, every: MINUTE }], query: tradeSchema },
  ({ params, query: q }) => chain().quote(gameRef(tradedGame(params.slug!, q.side)), q.side, q.amount, q.slippageBps),
)
