import { z } from 'zod'
import { LONGEST, MARK_IDS, marks, MOST, PAGE, SORT_IDS } from '@/lib/explore'
import { findGames, lookAgain } from '@/lib/server/explore'
import { looksLikeAddress } from '@/lib/server/lookup'
import { MINUTE } from '@/lib/server/rate'
import { TEMPLATE_IDS } from '@/lib/types'
import { route } from '../handler'

// The page sends empty filters as `?q=&kind=`.
const blank = (v: unknown) => (v === '' ? undefined : v)
const list = <T extends z.ZodType>(one: T, max: number) => z.preprocess((v) => (typeof v === 'string' && v ? v.slice(0, 4000).split(',') : undefined), z.array(one).max(max).optional())
const query = z.object({
  sort: z.preprocess(blank, z.enum(SORT_IDS).default('played')),
  q: z.preprocess(blank, z.string().max(LONGEST).optional()),
  kind: z.preprocess(blank, z.enum(TEMPLATE_IDS).optional()),
  is: list(z.enum(MARK_IDS), MARK_IDS.length).transform((m) => marks(m ?? [])),
  creator: z.preprocess(blank, z.string().max(44).optional()),
  limit: z.preprocess(blank, z.coerce.number().int().min(1).max(MOST).default(PAGE)),
  /** `next` of the page before. */
  after: z.preprocess(blank, z.string().max(160).optional()),
  /** Coins that are on the screen already: only new numbers for these. */
  only: list(z.string().refine(looksLikeAddress, 'This is not the address of a coin.'), MOST),
})

export const GET = route({ name: 'games', same: 2, limits: [{ per: 'ip', max: 1_200, every: MINUTE }], query }, ({ query: { only, ...q } }) => (only ? lookAgain(only, q) : findGames(q)))
