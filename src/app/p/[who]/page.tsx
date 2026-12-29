import { createHash } from 'node:crypto'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { PlayerProfile } from '@/components/profile/player-profile'
import { Page } from '@/components/shell'
import { profilePath } from '@/lib/profile'
import { playerPage } from '@/lib/server/profile'
import { SHARE_SIZE } from '@/lib/server/share'

const load = cache(playerPage)
type Props = { params: Promise<{ who: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const known = load((await params).who)
  if (!known) return { title: 'No page here', robots: { index: false, follow: false } }
  const { page, found } = known, title = `${page.name} on Ploot`, description = `Games, wins and best moments of ${page.name}.`
  // Chats and X keep what they once fetched from an address, so it changes with what the picture shows.
  const about = createHash('sha256').update(JSON.stringify([page.name, page.face, page.wins, page.games.length, page.earned?.usd ?? null])).digest('hex').slice(0, 10)
  const images = [{ url: `${profilePath(page.handle)}/opengraph-image?v=${about}`, ...SHARE_SIZE, type: 'image/png', alt: `${page.name} on Ploot` }]
  return { title: { absolute: title }, description, alternates: { canonical: profilePath(page.handle) }, robots: found ? { index: true } : { index: false, follow: false }, openGraph: { title, description, url: profilePath(page.handle), images }, twitter: { card: 'summary_large_image', title, description, images } }
}

export default async function PlayerRoute({ params }: Props) {
  const known = load((await params).who)
  if (!known) notFound()
  return <Page className="pb-6 pt-6 sm:pt-10"><PlayerProfile page={known.page} /></Page>
}
