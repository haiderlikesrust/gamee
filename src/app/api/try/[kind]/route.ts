import { HttpError } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { tryGame } from '@/lib/server/try'
import { route } from '../../handler'

/** The same as /try/<kind> gets, for a page that opens the starting game over itself, such as the create page. */
export const GET = route({ name: 'try-game', same: 5, limits: [{ per: 'ip', max: 120, every: MINUTE }] }, async ({ params }) => {
  const game = await tryGame(params.kind ?? '')
  if (!game) throw new HttpError(404, 'not_found', 'There is no such game to start from.')
  return { game }
})
