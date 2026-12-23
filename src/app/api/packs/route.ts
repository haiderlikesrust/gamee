import { z } from 'zod'
import { countryOf } from '@/lib/server/env'
import { maySeePacks, offeredPacks } from '@/lib/server/plugins'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../handler'

export const dynamic = 'force-dynamic'

/**
 * The packs a creator can pick and a player can change to, with price and odds where this mode knows them.
 * ?ask=allowed only says whether this visitor may buy one at all, so a game page can keep quiet about them.
 */
export const GET = route({ name: 'packs', limits: [{ per: 'ip', max: 60, every: MINUTE }], query: z.object({ ask: z.literal('allowed').optional() }) },
  async ({ req, query }) => (query.ask ? { allowed: maySeePacks(countryOf(req.headers)) } : { packs: await offeredPacks() }))
