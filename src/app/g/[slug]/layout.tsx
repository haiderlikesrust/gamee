import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { gameBySlug } from '@/lib/server/games'

/**
 * loading.tsx wraps the page but not this layout. A response that starts with the loading
 * state is a 200 for good, so a missing game has to be noticed here to answer with a 404.
 */
export default async function Layout({ params, children }: { params: Promise<{ slug: string }>; children: ReactNode }) {
  if (gameBySlug((await params).slug)?.status !== 'live') notFound()
  return children
}
