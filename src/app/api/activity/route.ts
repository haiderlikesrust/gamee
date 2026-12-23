import { lately } from '@/lib/server/activity'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../handler'

/** What happened lately in all games, for the home page. */
export const GET = route({ name: 'activity', limits: [{ per: 'ip', max: 60, every: MINUTE }] }, lately)
