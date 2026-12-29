import type { Metadata, Viewport } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { ComputerOnly } from '@/components/computer-only'
import { TryWindow } from '@/components/try/try-window'
import { needsComputer } from '@/lib/base-limits'
import { starterOf } from '@/lib/server/starters'
import { tryGame } from '@/lib/server/try'
import { BRAND } from '@/lib/types'

const load = cache(starterOf)

/** The page behind the game must not scroll, and pulling down must not reload it. */
const css = ':root{overflow:hidden;overscroll-behavior:none}'

type Props = { params: Promise<{ kind: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const game = load((await params).kind)
  if (!game) return { title: 'Game not found' }
  const title = `Try ${game.name}`, description = `${game.blurb} A game to start from: play it for free, or launch a coin with it.`
  // The sizes are those of the files. Some apps show a small picture, or none, when they are missing.
  const images = [{ ...(game.clip ? { url: game.clip.still, width: 1280, height: 640 } : { url: game.cover, width: 1200, height: 800 }), alt: `A look into ${game.name}` }]
  return {
    title, description, alternates: { canonical: game.tryPath },
    openGraph: { type: 'website', siteName: BRAND.name, title, description, url: game.tryPath, images },
    twitter: { card: 'summary_large_image', title, description, images },
  }
}

/** Lets the picture run to every edge. The missing page is an ordinary page and keeps its margins. */
export async function generateViewport({ params }: Props): Promise<Viewport> {
  return load((await params).kind) ? { viewportFit: 'cover' } : {}
}

export default async function Page({ params }: Props) {
  const game = await tryGame((await params).kind)
  if (!game) notFound()
  return (
    <>
      {/* Goes away with this page. */}
      <style>{css}</style>
      <ComputerOnly full on={needsComputer(game.id)} name={game.name} cover={game.cover}><TryWindow game={game} /></ComputerOnly>
    </>
  )
}
