import { lookAtOrder } from '@/lib/server/plugins'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

/**
 * How the order stands. Asking also moves it on, so a page can ask once a second.
 * After a price change the answer is the order that took over, with its own id.
 */
export const GET = route({ name: 'order', auth: 'wallet', limits: [{ per: 'wallet', max: 180, every: MINUTE }] },
  async ({ params, wallet }) => ({ order: await lookAtOrder(params.id!, wallet) }))
