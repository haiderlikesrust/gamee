import { logError } from '@/lib/server/http'
import { lookAtOrder } from '@/lib/server/plugins'
import { MINUTE } from '@/lib/server/rate'
import { noticePacks } from '@/lib/server/rulebook'
import { route } from '../../handler'

/**
 * How the order stands. Asking also moves it on, so a page can ask once a second.
 * After a price change the answer is the order that took over, with its own id.
 */
export const GET = route({ name: 'order', auth: 'wallet', limits: [{ per: 'wallet', max: 180, every: MINUTE }] },
  async ({ params, wallet }) => {
    const order = await lookAtOrder(params.id!, wallet)
    // Now, so a badge is there when the card is. If it does not work out, the worker does it.
    if (order.status === 'opened') await noticePacks(order.id).catch((e: unknown) => logError('rules for a pack', e))
    return { order }
  })
