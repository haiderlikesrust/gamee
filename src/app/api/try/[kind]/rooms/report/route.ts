import { reportBody } from '@/lib/chat-wire'
import { MINUTE } from '@/lib/server/rate'
import { reportTry } from '@/lib/server/try-rooms'
import { route } from '../../../../handler'

/** A line of the chat in a base game was reported. The body has only the number the rooms program gave for it, never the words. sessionId is not looked at: there are no sessions here. */
export const POST = route({ name: 'try-report', limits: [{ per: 'ip', max: 3, every: MINUTE }, { per: 'site', max: 30, every: MINUTE }], body: reportBody }, ({ params, body }) => reportTry(params.kind!, body.id))
