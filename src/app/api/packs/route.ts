import { offeredPacks } from '@/lib/server/plugins'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../handler'

export const dynamic = 'force-dynamic'

/** The packs a creator can pick and a player can change to, with price and odds where this mode knows them. */
export const GET = route({ name: 'packs', limits: [{ per: 'ip', max: 60, every: MINUTE }] }, async () => ({ packs: await offeredPacks() }))
