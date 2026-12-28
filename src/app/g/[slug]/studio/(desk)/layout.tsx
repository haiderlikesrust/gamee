import { notFound, redirect } from 'next/navigation'
import { findGame, gameDetail } from '@/lib/server/games'
import { StudioFrame } from '../frame'

/** The pages have nothing in them that the game page does not show. What is private is asked for with the creator's wallet. */
export default async function Layout({ params, children }: LayoutProps<'/g/[slug]/studio'>) {
  const row = findGame((await params).slug)
  if (!row) notFound()
  // A coin that was launched elsewhere can be here before it has a game, and then there is nothing to direct.
  if (row.origin === 'registered' && row.version_n === null) redirect(`/g/${row.mint}`)
  return <StudioFrame initial={gameDetail(row)}>{children}</StudioFrame>
}
