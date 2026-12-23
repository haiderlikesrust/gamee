import { z } from 'zod'
import { MIN_REQUEST_USD, requestChange } from '@/lib/server/creator'
import { liveGame } from '@/lib/server/games'
import { HOUR } from '@/lib/server/rate'
import { route } from '../../../handler'

const body = z.object({
  instructions: z.string().trim().min(8, 'Say a little more about the change').max(2000),
  /** The creator was told that something in it cannot be built, and says that they mean something else. */
  meant: z.boolean().optional(),
  /** Dollars. */
  budgetUsd: z.number().min(MIN_REQUEST_USD, `Give the AI at least $${MIN_REQUEST_USD.toFixed(2)}`).max(1000),
})

export const POST = route(
  { name: 'requests', auth: 'wallet', limits: [{ per: 'wallet', max: 20, every: HOUR }, { per: 'ip', max: 40, every: HOUR }], body },
  ({ params, wallet, body: b }) => ({ jobId: requestChange(liveGame(params.slug!), wallet, b.instructions, b.budgetUsd, b.meant) }),
)
