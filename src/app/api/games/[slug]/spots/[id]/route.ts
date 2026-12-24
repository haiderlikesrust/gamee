import { z } from 'zod'
import { countryOf } from '@/lib/server/env'
import { liveGame } from '@/lib/server/games'
import { parse, readBody } from '@/lib/server/http'
import { openSpot } from '@/lib/server/plugins'
import { MINUTE } from '@/lib/server/rate'
import { packIdSchema } from '@/lib/types'
import { route } from '../../../../handler'

/** pack picks another allowed pack, for when the spot's own is sold out. */
const input = z.object({ pack: packIdSchema.optional() })

/** Starts an order, or returns the one this wallet still has open, from whatever game. */
export const POST = route({ name: 'spot', auth: 'wallet', limits: [{ per: 'ip', max: 600, every: MINUTE }, { per: 'wallet', max: 20, every: MINUTE }] },
  async ({ req, params, wallet }) => {
    const text = new TextDecoder().decode(await readBody(req, 1024))
    let body: unknown = {}
    try { body = text ? JSON.parse(text) : {} } catch { /* the check below says it */ body = null }
    return { order: await openSpot(liveGame(params.slug!), wallet, params.id!, countryOf(req.headers), parse(input, body).pack) }
  })
