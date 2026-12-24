import { z } from 'zod'
import { gameById } from '@/lib/server/games'
import { fail } from '@/lib/server/http'
import { confirmLaunch } from '@/lib/server/launch'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

export const POST = route({
  name: 'launch-confirm',
  auth: 'wallet',
  limits: [{ per: 'ip', max: 600, every: MINUTE }, { per: 'wallet', max: 30, every: MINUTE }],
  body: z.object({ gameId: z.string().max(64), /** Left out when the wallet never said whether it signed. Then the chain is asked. */ signature: z.string().min(1).max(3000).optional() }),
}, ({ wallet, body }) => {
  const row = gameById(body.gameId)
  if (row && row.creator !== wallet) fail(403, 'wrong_wallet', 'This launch belongs to a different wallet. Switch back to that wallet and try again.')
  return confirmLaunch(body.gameId, body.signature)
})
