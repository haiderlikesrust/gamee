import type { LobbyList } from '@/lib/lobby'
import { liveGame } from '@/lib/server/games'
import { lobbiesOf } from '@/lib/server/here'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../../handler'

/**
 * The public lobbies of a game: LobbyList. The same for everybody and with nothing in it that leads into one of them, so a
 * cache may keep it for a moment. Without json(), because a kept answer must not tell a page what time it is.
 */
export const GET = route({ name: 'rooms-lobbies', limits: [{ per: 'ip', max: 120, every: MINUTE }] }, async ({ params }) => {
  const list = await lobbiesOf(liveGame(params.slug!)) ?? { at: Date.now(), ways: [] } satisfies LobbyList
  return Response.json(list, { headers: { 'Cache-Control': 'public, max-age=1, s-maxage=2, stale-while-revalidate=4' } })
})
