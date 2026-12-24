import { liveGame, mustOwn } from '@/lib/server/games'
import { fail } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { lookAt } from '@/lib/server/studio'
import { route } from '../../../../handler'

/** Opens one version for its creator: "new" for the one that waits, or a number. */
export const GET = route({ name: 'look-at', auth: 'wallet', limits: [{ per: 'wallet', max: 60, every: MINUTE }] }, ({ params, wallet }) => {
  const row = liveGame(params.slug!), what = params.what!
  mustOwn(row, wallet)
  return lookAt(row, what === 'new' ? what : /^\d{1,6}$/.test(what) ? Number(what) : fail(404, 'not_found', 'There is no such version.'))
})
