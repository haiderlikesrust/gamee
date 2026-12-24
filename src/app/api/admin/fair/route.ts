import { z } from 'zod'
import { fairOrder, fairView } from '@/lib/server/fair/view'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

const id = z.string().min(1).max(200)
const body = z.discriminatedUnion('do', [
  z.object({ do: z.enum(['pay', 'no']), id }),
  z.object({ do: z.literal('paySame'), game: id }),
  z.object({ do: z.enum(['payGame', 'noGame']), game: id, version: z.number().int().min(0) }),
])
const limits = [{ per: 'wallet' as const, max: 120, every: MINUTE }]

/** Runs that would have won and were not paid, and what the machine that plays runs again is doing. FairView in fair-wire.ts. */
export const GET = route({ name: 'admin-fair', limits, auth: 'admin' }, () => fairView())
/** Pay or do not pay. FairOrder in fair-wire.ts. While payouts are stopped nothing can be paid. */
export const POST = route({ name: 'admin-fair-say', limits, auth: 'admin', body }, ({ body: b, wallet }) => fairOrder(b, wallet))
