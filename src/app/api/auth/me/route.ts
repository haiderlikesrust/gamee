import { isAdmin } from '@/lib/server/env'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

export const GET = route({ name: 'auth-me', limits: [{ per: 'ip', max: 1_200, every: MINUTE }] }, ({ wallet }) => ({ wallet, admin: isAdmin(wallet) }))
