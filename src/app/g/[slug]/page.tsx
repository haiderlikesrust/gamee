import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { GamePage } from '@/components/game/game-page'
import { gameBySlug, gameDetail } from '@/lib/server/games'

const load = cache((slug: string) => {
  const row = gameBySlug(slug)
  return row?.status === 'live' ? gameDetail(row) : null
})

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const game = load((await params).slug)
  if (!game) return {}
  const title = `${game.name} ($${game.symbol})`
  const description = game.description || `Play ${game.name} in your browser. ${game.symbol} is the in-game coin.`
  return { title, description, openGraph: { title, description, url: `/g/${game.slug}`, images: [game.cover] }, twitter: { card: 'summary_large_image', title, description, images: [game.cover] } }
}

export default async function Page({ params }: Props) {
  const game = load((await params).slug)
  if (!game) notFound()
  return <GamePage initial={game} />
}
