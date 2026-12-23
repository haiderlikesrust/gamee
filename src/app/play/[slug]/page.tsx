import type { Metadata, Viewport } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { installScript } from '@/components/game/install-script'
import { PlayerWindow } from '@/components/game/player-window'
import { gameBySlug, gameDetail, publishedManifest } from '@/lib/server/games'
import { BRAND } from '@/lib/types'

const load = cache((slug: string) => {
  const row = gameBySlug(slug)
  return row?.status === 'live' ? gameDetail(row) : null
})

/** The game's own background colour. A damaged build has none, and its page still has to open. */
function backgroundOf(game: { id: string; versionN: number | null }): string | undefined {
  try {
    return game.versionN === null ? undefined : publishedManifest(game.id, game.versionN).theme.fog
  } catch {
    return undefined
  }
}

/**
 * The page behind the game must not scroll, and pulling down must not reload it. Toasts lie over the bar, never over the
 * game's buttons. On a phone held sideways the bar stands on the left (see player-window.tsx), and they start next to it.
 */
const css = `:root{overflow:hidden;overscroll-behavior:none}
[aria-live=polite].fixed{bottom:auto;top:calc(env(safe-area-inset-top) + 0.5rem)}
@media (max-height:520px) and (min-aspect-ratio:4/3){[aria-live=polite].fixed{align-items:flex-start;left:calc(env(safe-area-inset-left) + 4rem)}}`

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const game = load((await params).slug)
  if (!game) return { title: 'Game not found' }
  const title = `Play ${game.name}`
  const description = game.description || `Play ${game.name} in a full window.`
  const url = `/play/${game.slug}`
  const cover = { url: game.cover, alt: `${game.name}, a 3D browser game` }
  return {
    title,
    description,
    // Its own address, not the game page's. Phones share the canonical address of a page
    // from their browser menu, and that link has to open the game.
    alternates: { canonical: url },
    manifest: `/api/pwa/${game.slug}`,
    appleWebApp: { capable: true, title: game.name },
    // The first line repeats the site's own icon, which naming any icon here would drop.
    icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' }, apple: `/api/pwa/${game.slug}/icon-192.png` },
    openGraph: { type: 'website', siteName: BRAND.name, title, description, url, images: [cover] },
    twitter: { card: 'summary_large_image', title, description, images: [cover] },
  }
}

/** Lets the picture run to every edge. The missing page is an ordinary page and keeps its margins. */
export async function generateViewport({ params }: Props): Promise<Viewport> {
  return load((await params).slug) ? { viewportFit: 'cover' } : {}
}

export default async function Page({ params }: Props) {
  const game = load((await params).slug)
  if (!game) notFound()
  return (
    <>
      {/* Goes away with this page. */}
      <style>{css}</style>
      <script dangerouslySetInnerHTML={{ __html: installScript }} />
      <PlayerWindow initial={game} behind={backgroundOf(game)} />
    </>
  )
}
