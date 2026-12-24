import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { GamePage } from '@/components/game/game-page'
import { findGame, gameDetail, payoutsOn } from '@/lib/server/games'
import { sharePicture } from '@/lib/server/share'

const load = cache((slug: string) => {
  const row = findGame(slug)
  return row ? gameDetail(row) : null
})

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const game = load((await params).slug)
  if (!game) return { title: 'No longer here', robots: { index: false } }
  const title = `${game.name} ($${game.symbol})`
  const description = game.description || `Play ${game.name} free in your browser. ${game.symbol} is the money in it, and players can earn it by playing when a contest, an event or a rule pays.`
  const url = `/g/${game.mint}`
  return { title, description, alternates: { canonical: url }, icons: { icon: `/api/pwa/${game.mint}/icon-192.png` }, openGraph: { title, description, url, images: [sharePicture(url, game)] }, twitter: { card: 'summary_large_image', title, description } }
}

export default async function Page({ params }: Props) {
  const game = load((await params).slug)
  if (!game) notFound()
  return <GamePage initial={game} payouts={payoutsOn()} />
}
