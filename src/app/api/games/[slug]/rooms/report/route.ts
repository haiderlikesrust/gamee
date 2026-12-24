import { reportBody } from '@/lib/chat-wire'
import { liveGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { reportFrom } from '@/lib/server/rooms'
import { route } from '../../../../handler'

/** A line of the chat was reported. The body has only the number the rooms program gave for it, never the words. */
export const POST = route({ name: 'rooms-report', limits: [{ per: 'ip', max: 20, every: 10 * MINUTE }, { per: 'site', max: 300, every: 10 * MINUTE }], body: reportBody }, ({ params, body }) => reportFrom(liveGame(params.slug!), body.id, body.sessionId))
