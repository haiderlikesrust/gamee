import { z } from 'zod'
import { askIsFree } from '@/lib/server/ai/ask'
import { askWithLocks, startOf } from '@/lib/server/ai/lock'
import { planFor } from '@/lib/server/ai/plan'
import { templatesOnDisk } from '@/lib/server/ai/templates'
import { clientIp } from '@/lib/server/http'
import { DAY, hit, HOUR, MINUTE } from '@/lib/server/rate'
import { draftSchema, TEMPLATE_IDS } from '@/lib/types'
import { route } from '../handler'

/** What the AI understood, what it cannot do, and what it still wants to know. `template` is the base from the plan, `start` one the creator chose. */
export const POST = route({
  name: 'ask',
  limits: [
    { per: 'ip', max: 300, every: MINUTE },
    { per: 'ip', max: 3000, every: DAY },
    { per: 'wallet', max: 20, every: MINUTE },
  ],
  // quick: only by the words. For a launch that must not wait.
  body: z.object({ prompt: draftSchema.shape.prompt, template: z.enum(TEMPLATE_IDS).optional(), start: draftSchema.shape.start, mix: draftSchema.shape.mix, quick: z.boolean().optional(),
    // The rest of the launch, as far as it is written.
    about: z.object({ name: z.string().max(200).default(''), description: z.string().max(2000).default(''), wishes: z.array(z.string().max(400)).max(10).default([]), rules: z.array(z.string().max(300)).max(100).default([]),
      names: z.array(z.string().max(60)).max(120).optional(), lines: z.array(z.string().max(200)).max(120).optional(), matches: z.boolean().optional() }).optional() }),
}, async ({ req, wallet, body }) => {
  const plan = await planFor(body.prompt, { mayUseModel: false, start: body.start, mix: body.mix })
  // A base the creator chose decides, and so does another one than ours that a model found for the plan. The questions are about that one.
  const picked = plan.mix ? null : body.start ?? (body.template && body.template !== plan.template && templatesOnDisk().includes(body.template) ? body.template : null)
  const start = picked ? { template: picked, close: true, ...(body.start && { chosen: true as const }) } : startOf(plan)
  // No coin has earned this money yet. Whoever asks too often gets the questions we wrote ourselves, and no error.
  const mayUseModel = !body.quick && wallet !== null && (askIsFree(body.prompt, start)
    || (hit(`ask-model:wallet:${wallet}`, 8, HOUR) === 0 && hit(`ask-model:ip:${clientIp(req)}`, 16, HOUR) === 0))
  return { ask: await askWithLocks(body.prompt, start, { mayUseModel, about: body.about }) }
})
