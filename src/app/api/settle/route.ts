import { z } from 'zod'
import { settleIntent } from '@/lib/server/launch'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../handler'

export const POST = route({
  name: 'settle',
  auth: 'wallet',
  limits: [{ per: 'ip', max: 600, every: MINUTE }, { per: 'wallet', max: 40, every: MINUTE }],
  body: z.object({ intent: z.string().min(1).max(64), signature: z.string().min(1).max(3000) }),
}, ({ wallet, body }) => settleIntent(body.intent, body.signature, wallet))
