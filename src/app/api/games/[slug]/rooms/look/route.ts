import { roomLookBody } from '@/lib/rooms'
import { liveGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { lookInto } from '@/lib/server/rooms'
import { route } from '../../../../handler'

/** Who is in a room of friends: RoomLook. The code comes in the body, so it is in no log. */
export const POST = route({ name: 'rooms-look', limits: [{ per: 'ip', max: 600, every: MINUTE }], body: roomLookBody }, ({ params, body }) => lookInto(liveGame(params.slug!), body.code))
