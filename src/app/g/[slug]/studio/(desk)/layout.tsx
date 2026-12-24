import { notFound } from 'next/navigation'
import { findGame, gameDetail } from '@/lib/server/games'
import { StudioFrame } from '../frame'

/** The pages have nothing in them that the game page does not show. What is private is asked for with the creator's wallet. */
export default async function Layout({ params, children }: LayoutProps<'/g/[slug]/studio'>) {
  const row = findGame((await params).slug)
  if (!row) notFound()
  return <StudioFrame initial={gameDetail(row)}>{children}</StudioFrame>
}
