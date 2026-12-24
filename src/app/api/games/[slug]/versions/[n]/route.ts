import path from 'node:path'
import { z } from 'zod'
import { backView, goBack } from '@/lib/server/ai/go-back'
import { versionDir } from '@/lib/server/ai/versions'
import { get } from '@/lib/server/db'
import { gameById, liveGame, mustOwn } from '@/lib/server/games'
import { fail } from '@/lib/server/http'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { compare, studioPlan } from '@/lib/server/studio'
import { route } from '../../../../handler'

const number = (v: string | undefined) => (/^\d{1,6}$/.test(v ?? '') ? Number(v) : fail(404, 'not_found', 'There is no such version.'))

/** What this version changed, against the one before it or any other one, and whether it can come back. */
export const GET = route(
  { name: 'version', auth: 'wallet', limits: [{ per: 'wallet', max: 120, every: MINUTE }], query: z.object({ with: z.coerce.number().int().positive().optional() }) },
  ({ params, wallet, query }) => {
    const row = liveGame(params.slug!), n = number(params.n)
    mustOwn(row, wallet)
    const src = (v: number) => path.join(versionDir(row.id, v), 'src')
    const other = query.with ?? get<{ n: number | null }>('SELECT MAX(n) n FROM versions WHERE game_id = ? AND n < ?', row.id, n)?.n ?? null
    return { n, with: other, changed: other === null ? [] : compare(src(other), src(n)), ...backView(row, n) }
  },
)

/** Goes back to it. It comes as a new version, once our test player has played it again. */
export const POST = route(
  { name: 'go-back', auth: 'wallet', limits: [{ per: 'wallet', max: 20, every: HOUR }] },
  ({ params, wallet }) => {
    const row = liveGame(params.slug!)
    goBack(row, wallet, number(params.n))
    return studioPlan(gameById(row.id)!)
  },
)
