import type { Metadata } from 'next'
import { EarnedPage } from '@/components/earned-page'
import { Page } from '@/components/shell'
import { payoutsOn, payoutsPaused } from '@/lib/server/games'

export const metadata: Metadata = {
  title: 'What you have earned',
  description: 'All coins you have earned by playing, game by game, and what is on its way.',
  // It shows something else to everybody, and nothing to a search engine.
  robots: { index: false },
}

export default function EarnedRoute() {
  return <Page className="pb-6 pt-6 sm:pt-10"><EarnedPage payouts={payoutsOn()} paused={payoutsPaused()} /></Page>
}
