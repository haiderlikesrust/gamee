import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { TakenOff } from '@/components/game/taken-off'
import { findGame, gameDetail } from '@/lib/server/games'

/**
 * loading.tsx wraps the page but not this layout. A response that starts with the loading
 * state is a 200 for good, so a missing game has to be noticed here to answer with a 404.
 */
export default async function Layout({ params, children }: { params: Promise<{ slug: string }>; children: ReactNode }) {
  const { slug } = await params
  if (findGame(slug)) return children
  const off = findGame(slug, true) ?? notFound()
  return <TakenOff game={gameDetail(off)} why={off.off_why ?? ''} />
}
