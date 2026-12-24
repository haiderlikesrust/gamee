import { z } from 'zod'
import { SEALS } from '@/lib/bridge'
import { isSeed } from '@/lib/fair-wire'
import { liveGame } from '@/lib/server/games'
import { sealRun } from '@/lib/server/play'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

const count = (max: number) => z.number().int().min(0).max(max)
const body = z.object({
  sessionId: z.string().min(1).max(40), seed: z.number().refine(isSeed), n: count(10_000).min(1), t: count(86_400_000), steps: count(1e8), sum: z.string().regex(/^[0-9a-f]{64}$/), why: z.enum(SEALS),
})

/**
 * {luck}. A piece of a run, sealed while it is played: see fair-wire.ts. Three a minute for everybody who plays, and many can
 * share one address, so this has a limit of its own and never takes one away from the end of a run.
 */
export const POST = route({ name: 'seal', limits: [{ per: 'ip', max: 6_000, every: MINUTE }], body }, ({ params, body: { sessionId, ...b } }) => sealRun(liveGame(params.slug!), sessionId, b))
