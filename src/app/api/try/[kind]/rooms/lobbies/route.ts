import { MINUTE } from '@/lib/server/rate'
import { tryHere } from '@/lib/server/try-rooms'
import { route } from '../../../../handler'

/** Who plays a base game together right now: TryHere. The same for everybody, so a cache may keep it for a moment, like the list of a coin game. */
export const GET = route({ name: 'try-lobbies', limits: [{ per: 'ip', max: 120, every: MINUTE }] }, async ({ params }) =>
  Response.json(await tryHere(params.kind!), { headers: { 'Cache-Control': 'public, max-age=1, s-maxage=2, stale-while-revalidate=4' } }))
