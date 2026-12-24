import { z } from 'zod'
import { coverOf, gameByAddress } from '@/lib/server/games'
import { coverComing } from '@/lib/server/ai/cover-orders'
import { MINUTE } from '@/lib/server/rate'
import type { GameCard } from '@/lib/types'
import { route } from '../handler'

const query = z.object({ of: z.string().max(3000).transform((s) => [...new Set(s.split(','))].slice(0, 60)) })

/** Only the pictures of a few coins, so that a page can look often while a cover is being painted. */
export const GET = route({ name: 'cover-news', same: 2, limits: [{ per: 'ip', max: 1_200, every: MINUTE }], query }, ({ query }) => {
  const covers: Record<string, Pick<GameCard, 'cover' | 'coverComing'>> = {}
  for (const mint of query.of) {
    const row = gameByAddress(mint)
    if (row) covers[mint] = { cover: coverOf(row), coverComing: coverComing(row) }
  }
  return { covers }
})
