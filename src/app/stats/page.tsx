import type { Metadata } from 'next'
import { PayoutsPaused } from '@/components/game/bits'
import { Page } from '@/components/shell'
import { Stats } from '@/components/stats/stats'
import { chain } from '@/lib/server/chain'
import { env } from '@/lib/server/env'
import { payoutsOn, payoutsPaused } from '@/lib/server/games'
import { SPANS, siteStats, type Span } from '@/lib/server/stats'
import { BRAND } from '@/lib/types'

const title = 'Stats'
const description = `All of ${BRAND.name} in numbers: what was traded, what players have earned, and where the trading fee went.`
// No canonical address: phones share that one from their menu, and it would not have the chosen time in it.
export const metadata: Metadata = {
  title, description, openGraph: { title: `${BRAND.name} in numbers`, description }, twitter: { card: 'summary_large_image', title: `${BRAND.name} in numbers`, description },
}

const MONEY = { demo: ' This is a demo, so all of it is play money.', devnet: ' This site runs on the test network, so all of it is worth nothing.', mainnet: '' }

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ span?: string | string[] }> }) {
  const { span } = await searchParams
  const stats = await siteStats(SPANS.includes(span as Span) ? (span as Span) : '7d')
  const e = env()
  return (
    <Page className="pt-4 sm:pt-6">
      <h1 className="text-[44px] leading-none tracking-[-0.03em] sm:text-6xl">Stats</h1>
      <p className="mb-9 mt-4 max-w-2xl text-lg text-ink-2">All of {BRAND.name} in numbers, from the same books that builds and prizes are paid from.{MONEY[e.CHAIN_MODE as keyof typeof MONEY]}</p>
      <PayoutsPaused on={payoutsPaused()} className="mb-9" />
      {!payoutsOn() && <p className="mb-9 text-[15px] font-medium">Payouts are switched off on this site right now, so no game sends coins to players.</p>}
      <Stats initial={stats} bondsAt={(await chain().launchTerms()).fullCapSol} />
    </Page>
  )
}
