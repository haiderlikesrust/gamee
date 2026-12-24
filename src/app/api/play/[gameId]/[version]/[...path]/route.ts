import { siteOrigin } from '@/lib/server/http'
import { servePlay } from '@/lib/server/play'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../../handler'

export const GET = route({ name: 'play', limits: [{ per: 'ip', max: 12_000, every: MINUTE }] }, ({ req, params }) =>
  servePlay(siteOrigin(req), params.gameId!, params.version!, params.path as unknown as string[], req.headers.get('sec-fetch-dest')))
