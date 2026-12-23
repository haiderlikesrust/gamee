import { earnedBy } from '@/lib/server/earn'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../handler'

/** What the signed-in player has earned in all games, and what is on its way. */
export const GET = route({ name: 'earned', limits: [{ per: 'ip', max: 60, every: MINUTE }], auth: 'wallet' }, ({ wallet }) => earnedBy(wallet))
