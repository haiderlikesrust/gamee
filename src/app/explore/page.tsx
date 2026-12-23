import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { Explore } from '@/components/explore/explore'
import { PayoutsPaused } from '@/components/game/bits'
import { WIDE } from '@/components/game/wide'
import { Page } from '@/components/shell'
import { LOOK_COOKIE, PAGE, readChoice, readLook, writeChoice } from '@/lib/explore'
import { findGames } from '@/lib/server/explore'
import { payoutsOn, payoutsPaused } from '@/lib/server/games'
import { starters } from '@/lib/server/starters'
import { BRAND } from '@/lib/types'

const description = `Every coin and every game on ${BRAND.name}. Search by name, ticker or address, and sort by players, market cap or what can be earned.`
// No canonical address: phones share that one from their menu, and it would not have the search and the filters in it.
export const metadata: Metadata = {
  title: 'Explore', description, openGraph: { title: `Explore ${BRAND.name}`, description }, twitter: { card: 'summary_large_image', title: `Explore ${BRAND.name}`, description },
}

export default async function ExplorePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const one = (name: string) => [params[name]].flat()[0]
  const choice = readChoice(one)
  const found = findGames({ ...choice, limit: PAGE })
  // Somebody passed on a search with a whole address in it. That can only mean the coin.
  if (found.address) redirect(`/g/${found.address}`)
  const look = readLook((await cookies()).get(LOOK_COOKIE)?.value) ?? 'pictures'
  return (
    <Page className={`${WIDE} pt-4 sm:pt-6`}>
      <PayoutsPaused on={payoutsPaused()} className="mb-6" />
      <Explore initial={{ key: writeChoice(choice), found }} look={look} payouts={payoutsOn()} starts={starters()} />
    </Page>
  )
}
