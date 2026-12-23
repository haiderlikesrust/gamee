import { myOrders } from '@/lib/server/plugins'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../handler'

/** The wallet's latest orders, newest first, without closed ones. */
export const GET = route({ name: 'orders', auth: 'wallet', limits: [{ per: 'wallet', max: 60, every: MINUTE }] }, ({ wallet }) => ({ orders: myOrders(wallet) }))
