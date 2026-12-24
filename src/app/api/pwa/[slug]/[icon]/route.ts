import { liveGame } from '@/lib/server/games'
import { fail } from '@/lib/server/http'
import { appIcon } from '@/lib/server/play'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

export const GET = route({ name: 'pwa-icon', limits: [{ per: 'ip', max: 1_200, every: MINUTE }] }, async ({ params }) => {
  const size = params.icon === 'icon-192.png' ? 192 : params.icon === 'icon-512.png' ? 512 : fail(404, 'not_found', 'That icon does not exist.')
  return new Response(await appIcon(liveGame(params.slug!), size), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } })
})
