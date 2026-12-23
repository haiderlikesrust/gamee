import { z } from 'zod'
import { liveGame } from '@/lib/server/games'
import { consumeItem, endRun, ruleInRun, startRun } from '@/lib/server/play'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

const id = z.string().min(1).max(40)
const points = z.number().min(0).max(1e9).transform(Math.floor)
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), sessionId: id }),
  z.object({ action: z.literal('use'), sessionId: id, runId: id, itemId: id }),
  z.object({ action: z.literal('rule'), sessionId: id, runId: id, ruleId: id }),
  z.object({ action: z.literal('end'), sessionId: id, runId: id, score: points, plain: points.optional(), rules: z.record(id, points).refine((r) => Object.keys(r).length <= 20, 'Too many rules').optional() }),
])

/**
 * start: {runId, reload}. use: {player}. rule: {hits}. end: {accepted, reason?, rank?, hits?}.
 * plain and rules are what the game says about its score, see "runEnd" in bridge.ts.
 */
export const POST = route({ name: 'run', limits: [{ per: 'ip', max: 120, every: MINUTE }], body }, ({ params, wallet, body: b }) => {
  const row = liveGame(params.slug!)
  if (b.action === 'start') return startRun(row, b.sessionId, wallet)
  if (b.action === 'use') return consumeItem(row, b.sessionId, b.runId, b.itemId)
  if (b.action === 'rule') return ruleInRun(row, b.sessionId, b.runId, b.ruleId)
  return endRun(row, b.sessionId, b.runId, b)
})
