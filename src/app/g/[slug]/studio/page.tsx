import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { findGame, gameDetail } from '@/lib/server/games'
import { Studio } from './studio'

export async function generateMetadata({ params }: PageProps<'/g/[slug]/studio'>): Promise<Metadata> {
  const game = findGame((await params).slug)
  return { title: game ? `Studio, ${game.name}` : 'Studio', robots: { index: false } }
}

/** The page itself has nothing in it that the game page does not show. What is private is asked for with the creator's wallet. */
export default async function StudioPage({ params }: PageProps<'/g/[slug]/studio'>) {
  const row = findGame((await params).slug)
  if (!row) notFound()
  return <Studio initial={gameDetail(row)} />
}
