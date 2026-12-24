import { chain } from '@/lib/server/chain'
import { gameRef, tradedGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'
import { tradeSchema } from '../../../trade'

export const POST = route(
  { name: 'swap', auth: 'wallet', limits: [{ per: 'ip', max: 600, every: MINUTE }, { per: 'wallet', max: 30, every: MINUTE }], body: tradeSchema },
  ({ params, wallet, body }) => chain().prepareSwap(gameRef(tradedGame(params.slug!, body.side)), wallet, body.side, body.amount, body.slippageBps),
)
