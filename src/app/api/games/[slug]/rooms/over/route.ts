import { askBody } from '@/lib/rooms'
import { liveGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { gotFrom } from '@/lib/server/rooms'
import { route } from '../../../../handler'

/** A match is over: MatchGot, what it has brought this player. The page can ask again while it waits. */
export const POST = route({ name: 'rooms-over', limits: [{ per: 'ip', max: 1_800, every: MINUTE }], body: askBody }, ({ params, body }) => gotFrom(liveGame(params.slug!), body.match, body.sessionId))
