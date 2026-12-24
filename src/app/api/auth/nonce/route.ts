import { z } from 'zod'
import { issueNonce } from '@/lib/server/auth'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

export const POST = route(
  { name: 'auth-nonce', limits: [{ per: 'ip', max: 240, every: MINUTE }], body: z.object({ wallet: z.string().max(44) }) },
  ({ body }) => issueNonce(body.wallet),
)
