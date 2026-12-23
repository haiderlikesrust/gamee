import { z } from 'zod'
import { missingKind } from '@/lib/server/ai/ask/kinds'
import { planFor, planIsFree } from '@/lib/server/ai/plan'
import { clientIp } from '@/lib/server/http'
import { DAY, HOUR, limit, MINUTE } from '@/lib/server/rate'
import { draftSchema } from '@/lib/types'
import { route } from '../handler'

const ENOUGH = 'You have planned a lot of games in a short time.'

/**
 * The page asks while the creator types. That is answered from the words and costs nothing.
 * `final` means the prompt is finished, and then a model may settle an unclear one.
 */
export const POST = route({
  name: 'plan',
  limits: [
    { per: 'ip', max: 60, every: MINUTE },
    { per: 'ip', max: 1000, every: DAY },
    { per: 'wallet', max: 40, every: MINUTE },
    { per: 'site', max: 20_000, every: DAY },
  ],
  body: z.object({ prompt: draftSchema.shape.prompt, final: z.boolean().optional(), start: draftSchema.shape.start }),
}, async ({ req, wallet, body }) => {
  const mayUseModel = body.final === true && wallet !== null
  // These cost real money that no coin has earned yet. planFor() also has a daily ceiling for the whole site.
  if (mayUseModel && !body.start && !planIsFree(body.prompt)) {
    limit(`plan-model:wallet:${wallet}`, 10, HOUR, ENOUGH)
    limit(`plan-model:ip:${clientIp(req)}`, 20, HOUR, ENOUGH)
  }
  const plan = await planFor(body.prompt, { mayUseModel, start: body.start })
  // The page says the same about it as the lock of a launch.
  return { plan: { ...plan, ours: await missingKind(body.prompt) === null } }
})
