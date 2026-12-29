import { z } from 'zod'
import { BRIEF_LIMITS, TOPICS } from '@/lib/brief'
import { wishText } from '@/lib/lock'
import { cannotSay, madeHere } from '@/lib/server/ai/ask/can'
import { coinsSaid } from '@/lib/server/ai/ask/coins'
import { wishesOf } from '@/lib/server/ai/ask/locks'
import { templateManifest } from '@/lib/server/ai/plan'
import { templatesOnDisk } from '@/lib/server/ai/templates'
import { MINUTE } from '@/lib/server/rate'
import { LOOKS, TEMPLATE_IDS } from '@/lib/types'
import { route } from '../../handler'

/** Reads an answer or a line of the brief in the creator's own words: whether it can be done, and what it means for step 3. Free, no model. `look`: how a finished game is drawn, when the base says something else by now. */
export const POST = route({
  name: 'ask-check',
  limits: [{ per: 'ip', max: 600, every: MINUTE }],
  body: z.object({ own: z.string().trim().min(1).max(BRIEF_LIMITS.game), topic: z.enum(TOPICS), template: z.enum(TEMPLATE_IDS), look: z.enum(LOOKS).optional() }),
}, ({ body }) => {
  const base = templatesOnDisk().includes(body.template) ? madeHere(templateManifest(body.template)) : null
  if (body.topic === 'coins') return coinsSaid(body.own, base?.moments ?? [], base?.without)
  const no = cannotSay(body.own, body.look ?? base?.look, base?.rooms, body.template)
  return { says: no?.says ?? null, cannot: no?.id ?? null, quote: no?.quote ?? null, rules: [], offers: [], stops: wishesOf(body.own, true, base ?? undefined).map(({ id, quotes }) => ({ id, wish: wishText(quotes) })) }
})
