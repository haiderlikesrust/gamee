import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { findGame, gameDetail } from '@/lib/server/games'
import { Look } from '../../look'
import { studioTitle } from '../../title'

export const generateMetadata = ({ params }: PageProps<'/g/[slug]/studio/look/[what]'>): Promise<Metadata> => studioTitle('Look at a version', params)

/** One version in a frame where nothing counts: "new" for the one that waits for the creator, or a number. */
export default async function LookPage({ params }: PageProps<'/g/[slug]/studio/look/[what]'>) {
  const { slug, what } = await params, row = findGame(slug)
  if (!row || !/^(?:new|\d{1,6})$/.test(what)) notFound()
  return <Look initial={gameDetail(row)} what={what === 'new' ? 'new' : Number(what)} />
}
