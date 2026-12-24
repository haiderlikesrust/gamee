import { z } from 'zod'
import { isSeed, isVisit } from '@/lib/fair-wire'
import { liveGame } from '@/lib/server/games'
import { consumeItem, endRun, ruleInRun, seedFor, startRun } from '@/lib/server/play'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

const id = z.string().min(1).max(40)
const points = z.number().min(0).max(1e9).transform(Math.floor)
const count = z.number().int().min(0).max(1e9)
const nr = z.number().int().min(1).max(100).optional()
const body = z.discriminatedUnion('action', [
  // Something odd about the visit or the seed never stops a run. It only has no tape then.
  z.object({ action: z.literal('start'), sessionId: id, visit: z.string().refine(isVisit).optional().catch(undefined), nth: z.number().int().min(1).max(1000).optional().catch(undefined), seed: z.number().refine(isSeed).nullable().optional().catch(null), carried: z.boolean().optional().catch(undefined) }),
  z.object({ action: z.literal('seed'), sessionId: id, visit: z.string().refine(isVisit), nth: z.number().int().min(1).max(1000) }),
  z.object({ action: z.literal('use'), sessionId: id, runId: id, itemId: id, nr }),
  z.object({ action: z.literal('rule'), sessionId: id, runId: id, ruleId: id, nr }),
  z.object({ action: z.literal('end'), sessionId: id, runId: id, score: points, plain: points.optional(), rules: z.record(id, points).refine((r) => Object.keys(r).length <= 20, 'Too many rules').optional(), played: z.object({ acts: count, minutes: count, of: count.min(1) }).optional(), lost: count.optional() }),
])

/**
 * seed: {seed?}. start: {runId, reload}. carried: it goes on from saved progress and is not ranked. use: {player}. rule: {hits}. end: {accepted, reason?, rank?, hits?, tape?}.
 * plain, rules and played are what the game says about its run, see "runEnd" in bridge.ts. visit, nth, seed, tape and
 * lost: see fair-wire.ts. nr: how many of this item, or how often this rule, it is in this run, for a page that asks again.
 */
export const POST = route({ name: 'run', limits: [{ per: 'ip', max: 2_400, every: MINUTE }], body }, ({ params, wallet, body: b }) => {
  const row = liveGame(params.slug!)
  if (b.action === 'start') return startRun(row, b.sessionId, wallet, b)
  if (b.action === 'seed') return seedFor(row, b.sessionId, wallet, b)
  if (b.action === 'use') return consumeItem(row, b.sessionId, b.runId, b.itemId, b.nr)
  if (b.action === 'rule') return ruleInRun(row, b.sessionId, b.runId, b.ruleId, b.nr)
  return endRun(row, b.sessionId, b.runId, b)
})
