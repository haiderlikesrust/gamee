import { z } from 'zod'
import { liveGame } from '@/lib/server/games'
import { clientIp, parse, readJson } from '@/lib/server/http'
import { keepSave } from '@/lib/server/play'
import { dropSave } from '@/lib/server/saves'
import { route } from '../../../handler'

const body = z.object({ sessionId: z.string().min(1).max(40), rev: z.number().int().min(0), text: z.string() })
/** A save is JSON inside JSON, so every quote in it takes two bytes on the way. */
const MOST = 80 * 1024

// Both are counted in saves.ts and not here: the limits of route() write a row into the database of the money.

/** {rev}. 401 signed out or somebody else by now, 404 the session is over, 409 stale_save, 413, 429, 507 saves_full. */
export const PUT = route({ name: 'save', limits: [], auth: 'wallet' }, async ({ req, params, wallet }) => {
  const b = parse(body, await readJson(req, MOST))
  return { rev: keepSave(liveGame(params.slug!), wallet, clientIp(req), b) }
})

/** The player starts over. */
export const DELETE = route({ name: 'save', limits: [], auth: 'wallet' }, ({ req, params, wallet }) => {
  dropSave(liveGame(params.slug!).id, wallet, clientIp(req))
  return { ok: true }
})
