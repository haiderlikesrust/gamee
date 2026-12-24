import { liveGame } from '@/lib/server/games'
import { json, siteOrigin } from '@/lib/server/http'
import { webAppManifest } from '@/lib/server/play'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

export const GET = route({ name: 'pwa', limits: [{ per: 'ip', max: 1_200, every: MINUTE }] }, ({ req, params }) =>
  json(webAppManifest(liveGame(params.slug!), siteOrigin(req)), { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=300' } }))
