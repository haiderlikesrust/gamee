import { z } from 'zod'
import { listGames } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { TEMPLATE_IDS } from '@/lib/types'
import { route } from '../handler'

// The page sends empty filters as `?q=&template=`.
const blank = (v: unknown) => (v === '' ? undefined : v)
const query = z.object({
  sort: z.preprocess(blank, z.enum(['new', 'top', 'building']).default('new')),
  q: z.preprocess(blank, z.string().max(80).optional()),
  template: z.preprocess(blank, z.enum(TEMPLATE_IDS).optional()),
  creator: z.preprocess(blank, z.string().max(44).optional()),
})

export const GET = route({ name: 'games', limits: [{ per: 'ip', max: 120, every: MINUTE }], query }, ({ query: q }) => ({ games: listGames(q) }))
