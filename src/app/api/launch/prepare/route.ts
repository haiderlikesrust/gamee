import { z } from 'zod'
import { prepareLaunch } from '@/lib/server/launch'
import { HOUR } from '@/lib/server/rate'
import { route } from '../../handler'
import { amount } from '../../trade'

export const POST = route({
  name: 'launch-prepare',
  auth: 'wallet',
  limits: [{ per: 'ip', max: 100, every: HOUR }, { per: 'wallet', max: 10, every: HOUR }],
  body: z.object({ draft: z.unknown(), firstBuy: amount }),
}, ({ wallet, body }) => prepareLaunch(body.draft, wallet, body.firstBuy))
