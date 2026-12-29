import { z } from 'zod'
import { missingKind } from '@/lib/server/ai/ask/kinds'
import { planFor, planIsFree } from '@/lib/server/ai/plan'
import { clientIp } from '@/lib/server/http'
import { DAY, hit, HOUR, MINUTE } from '@/lib/server/rate'
import { draftSchema } from '@/lib/types'
import { route } from '../handler'

/**
 * The page asks while the creator types. That is answered from the words and costs nothing, so there is no limit for the
 * whole site: a few addresses could use it up for everybody. What a model costs in a day has one, see askSmall().
 * `final` means the prompt is finished, and then a model may settle an unclear one.
 */
export const POST = route({
  name: 'plan',
  limits: [
    { per: 'ip', max: 600, every: MINUTE },
    { per: 'ip', max: 3000, every: DAY },
    { per: 'wallet', max: 40, every: MINUTE },
  ],
  body: z.object({ prompt: draftSchema.shape.prompt, final: z.boolean().optional(), start: draftSchema.shape.start, mix: draftSchema.shape.mix }),
}, async ({ req, wallet, body }) => {
  // These cost real money that no coin has earned yet. Whoever asks too often gets the answer from the words, and no error.
  const mayUseModel = body.final === true && wallet !== null && (!!body.start || planIsFree(body.prompt)
    || (hit(`plan-model:wallet:${wallet}`, 10, HOUR) === 0 && hit(`plan-model:ip:${clientIp(req)}`, 20, HOUR) === 0))
  const plan = await planFor(body.prompt, { mayUseModel, start: body.start, mix: body.mix })
  // The page says the same about it as the lock of a launch.
  return { plan: { ...plan, ours: await missingKind(body.prompt) === null } }
})
