import { z } from 'zod'
import { liveGame } from '@/lib/server/games'
import { endRun, startRun, consumeItem } from '@/lib/server/play'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

const id = z.string().min(1).max(40)
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), sessionId: id }),
  z.object({ action: z.literal('use'), sessionId: id, runId: id, itemId: id }),
  z.object({ action: z.literal('end'), sessionId: id, runId: id, score: z.number().min(0).max(1e9).transform(Math.floor) }),
])

export const POST = route({ name: 'run', limits: [{ per: 'ip', max: 60, every: MINUTE }], body }, ({ params, wallet, body: b }) => {
  const row = liveGame(params.slug!)
  if (b.action === 'start') return startRun(row, b.sessionId, wallet)
  if (b.action === 'use') return consumeItem(row, b.sessionId, b.runId, b.itemId)
  return endRun(row, b.sessionId, b.runId, b.score)
})
