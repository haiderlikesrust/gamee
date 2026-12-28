import { roomLookBody } from '@/lib/rooms'
import { MINUTE } from '@/lib/server/rate'
import { lookIntoTry } from '@/lib/server/try-rooms'
import { route } from '../../../../handler'

/** Who is in a room of friends in a base game: RoomLook. The code comes in the body, so it is in no log. */
export const POST = route({ name: 'try-look', limits: [{ per: 'ip', max: 120, every: MINUTE }], body: roomLookBody }, ({ params, body }) => lookIntoTry(params.kind!, body.code))
