import { roomEntryBody } from '@/lib/rooms'
import { liveGame } from '@/lib/server/games'
import { clientIp } from '@/lib/server/http'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { enterRoom } from '@/lib/server/rooms'
import { route } from '../../../handler'

/** A ticket for a match with others: {url, ticket, session}, or {nobody: true}. Once for every match and every person, and eight of them can sit in one house. */
export const POST = route(
  { name: 'rooms', limits: [{ per: 'ip', max: 600, every: MINUTE }, { per: 'ip', max: 8_000, every: HOUR }], body: roomEntryBody },
  ({ req, params, wallet, body }) => enterRoom(liveGame(params.slug!), body, wallet, clientIp(req)),
)
