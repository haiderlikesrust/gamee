import type { Metadata } from 'next'
import { findGame } from '@/lib/server/games'

/** The title of a page of the studio. No search engine has a use for it. */
export async function studioTitle(page: string, params: Promise<{ slug: string }>): Promise<Metadata> {
  const game = findGame((await params).slug)
  return { title: game ? `${page}, ${game.name}` : 'Studio', robots: { index: false } }
}
