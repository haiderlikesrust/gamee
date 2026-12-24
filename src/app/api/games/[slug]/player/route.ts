import { chain } from '@/lib/server/chain'
import { coinBalance, playerState, tradedGame } from '@/lib/server/games'
import { fail, logError } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

export const GET = route({ name: 'player', same: 5, limits: [{ per: 'ip', max: 1_200, every: MINUTE }] }, async ({ params, wallet }) => {
  const row = tradedGame(params.slug!, null)
  if (!wallet) return { player: await playerState(row, null), quoteBalance: '0', coinBalance: '0' }
  const [player, coin, quote] = await Promise.all([
    playerState(row, wallet),
    coinBalance(wallet, row.mint!),
    chain().quoteBalance(wallet).catch((e: unknown) => {
      logError('quote balance', e)
      return fail(503, 'balance_unavailable', 'Could not read your SOL balance. Try again in a moment.')
    }),
  ])
  return { player, quoteBalance: String(quote), coinBalance: String(coin) }
})
