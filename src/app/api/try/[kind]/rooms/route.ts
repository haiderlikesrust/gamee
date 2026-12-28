import { roomEntryBody } from '@/lib/rooms'
import { clientIp } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { enterTry } from '@/lib/server/try-rooms'
import { route } from '../../../handler'

/**
 * A ticket for a match in a base game, for anybody: RoomEntry. Whoever is signed in is a guest here too. All limits below /api/try are
 * for a minute, because those are counted in memory. A longer one would be a row in the database.
 */
export const POST = route(
  { name: 'try-rooms', limits: [{ per: 'ip', max: 300, every: MINUTE }, { per: 'site', max: 6_000, every: MINUTE }], body: roomEntryBody },
  ({ req, params, body }) => enterTry(params.kind!, body, clientIp(req)),
)
