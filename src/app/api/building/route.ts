import { buildingNow } from '@/lib/server/building'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../handler'

/** What the AI builds right now, for the page /building. One answer serves everybody for three seconds. */
export const GET = route({ name: 'building', same: 3, limits: [{ per: 'ip', max: 1_200, every: MINUTE }] }, buildingNow)
