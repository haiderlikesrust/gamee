import { askBody } from '@/lib/rooms'
import { liveGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { worthFor } from '@/lib/server/rooms'
import { route } from '../../../../handler'

/** The countdown of a match runs: MatchWorth, what it is worth for this player. */
export const POST = route({ name: 'rooms-start', limits: [{ per: 'ip', max: 1_200, every: MINUTE }], body: askBody }, ({ params, body }) => worthFor(liveGame(params.slug!), body.match, body.sessionId))
