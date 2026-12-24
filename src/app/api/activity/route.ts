import { lately } from '@/lib/server/activity'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../handler'

/** What happened lately in all games, for the home page. */
export const GET = route({ name: 'activity', same: 3, limits: [{ per: 'ip', max: 1_200, every: MINUTE }] }, lately)
