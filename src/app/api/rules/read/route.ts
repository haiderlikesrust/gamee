import { z } from 'zod'
import { templateManifest } from '@/lib/server/ai/plan'
import { readRule } from '@/lib/server/ai/read'
import { buybackRead } from '@/lib/server/ai/read/buyback'
import { readTogether } from '@/lib/server/ai/read-together'
import { roomsAt } from '@/lib/server/env'
import { readIsFree, readWithModel } from '@/lib/server/ai/read/model'
import { withWords } from '@/lib/server/ai/read/moments'
import { templateMoments } from '@/lib/server/ai/templates'
import { clientIp } from '@/lib/server/http'
import { liveGame, liveManifest } from '@/lib/server/lookup'
import { DAY, HOUR, limit, MINUTE } from '@/lib/server/rate'
import { termsOf } from '@/lib/server/rulebook'
import { blankEconomy, type Terms } from '@/lib/rules'
import { draftSchema, TEMPLATE_IDS } from '@/lib/types'
import { route } from '../../handler'

const ENOUGH = 'You have written a lot of rules in a short time.'
const names = (max: number) => z.array(z.object({ id: z.string().max(80), name: z.string().trim().min(1).max(60) })).max(max)

/**
 * Reads a whole rule out of one line. It answers the sentence to check and never saves anything.
 * `economy` is what the page has right now, so a tier that is not saved yet can already be named.
 * `final` means the line is finished, and then a model may settle what the words did not.
 */
export const POST = route({
  name: 'rules',
  limits: [
    { per: 'ip', max: 600, every: MINUTE },
    { per: 'ip', max: 3000, every: DAY },
    { per: 'wallet', max: 40, every: MINUTE },
  ],
  body: z.object({
    text: z.string().trim().min(3).max(300),
    slug: z.string().max(80).optional(), template: z.enum(TEMPLATE_IDS).optional(),
    symbol: draftSchema.shape.symbol.optional(),
    economy: z.object({ items: names(12), tiers: names(6), groups: names(6) }).optional(),
    final: z.boolean().optional(),
  }).refine((b) => b.slug || b.template, { message: 'Say which game or template the rule is for', path: ['template'] }),
}, async ({ req, wallet, body }) => {
  const game = body.slug ? liveGame(body.slug) : null
  const base = game ? null : templateManifest(body.template!)
  const live = game && termsOf(game)
  const saved: Terms = live ? { ...live, moments: withWords(live.moments, templateMoments(game.template)) } : { symbol: body.symbol ?? 'coins', economy: blankEconomy(), moments: base!.moments, without: base!.without }
  // Reading and describing a rule only takes the names.
  const terms: Terms = { ...saved, economy: (body.economy as Terms['economy'] | undefined) ?? saved.economy }
  const clock = { now: Date.now(), launched: game?.launched_at ?? null }
  // Without a program for matches a sentence reads as it always did.
  const rooms = roomsAt() ? (game ? liveManifest(game)?.rooms : base!.rooms) ?? [] : null
  const back = buybackRead(body.text, terms, !!rooms?.length)
  if (back) return back
  const read = rooms ? readTogether(body.text, terms, rooms, clock) : readRule(body.text, terms, clock)
  if ((read.rule && !read.words) || read.settled || !body.final || !wallet) return read
  if (!readIsFree(body.text, terms)) {
    limit(`rules-model:wallet:${wallet}`, 20, HOUR, ENOUGH)
    limit(`rules-model:ip:${clientIp(req)}`, 40, HOUR, ENOUGH)
  }
  return await readWithModel(body.text, terms, read, clock)
})
