'use client'

import { cx } from '@/components/ui'
import { PRIZES_LATER } from '@/lib/prizes'
import type { BuildEvent, GameDetail, PlayerState, PublicConfig } from '@/lib/types'
import { GoTo, SectionHead } from './bits'
import { BuildDigest } from './build-section'
import { Board, ContestPanel } from './contest-panel'
import { toWin } from './contest-lines'
import { FirstDay, isFresh } from './first-day'
import { CENT } from './earn'
import type { SectionId } from './page-nav'
import { activeRules, RulesDigest } from './rules-section'
import { ShopDigest } from './shop'
import { YouCard } from './you-card'

/** What leads the page: the event that is on, as long as it pays something, otherwise the largest prize, otherwise what comes next. */
export function leading(game: GameDetail) {
  if (!game.prizes.open) return undefined
  const running = game.contests.filter((c) => c.state === 'running')
  return running.find((c) => c.every === 'event' && toWin(c) >= CENT) ?? running.toSorted((a, b) => toWin(b) - toWin(a))[0] ?? game.contests.find((c) => c.state === 'waiting')
}

/** The game on one screen: what it is, what can be earned now, and what is in it for the player. */
export function Overview({ game, config, events, wallet, player, payouts, onGo, onGet }: {
  game: GameDetail; config: PublicConfig | undefined; events: BuildEvent[]; wallet: string | null; player: PlayerState | null; payouts: boolean | undefined
  onGo: (to: SectionId) => void; onGet: (wholeCoins: number) => void
}) {
  const lead = leading(game)
  const others = game.contests.length - (lead ? 1 : 0)
  // Nothing set up yet: then how the game grows is what there is to see.
  const young = !lead && game.shop.length === 0 && activeRules(game).length === 0
  const build = <BuildDigest game={game} events={events} onGo={() => onGo('build')} large={young} className={young ? 'order-1' : 'order-5'} />
  const fresh = isFresh(game)
  // On a new game the first board already says that it is empty.
  const runs = !lead && !(fresh && game.leaderboard.length === 0) && (
    <section className={young ? 'order-3' : 'order-1'}>
      <SectionHead title="Best runs of today" aside={<GoTo onClick={() => onGo('prizes')}>More</GoTo>}>
        {game.leaderboard.length === 0 ? 'No score with a wallet yet today. The first one takes the top spot.' : payouts === false ? 'Payouts are switched off on this site right now. Scores still count.' : !game.prizes.open ? `Places win nothing yet. ${PRIZES_LATER}` : 'No contest is on, so places win nothing right now.'}
      </SectionHead>
      {game.leaderboard.length > 0 && <div className="-mx-3"><Board rows={game.leaderboard} wallet={wallet} label={game.scoreLabel} max={5} /></div>}
    </section>
  )
  return (
    // On a small screen the two columns become one list, with what the player has right after what can be won.
    <div className="grid grid-cols-1 gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_380px] max-lg:[&>div]:contents">
      {fresh && <FirstDay game={game} config={config} className="lg:col-span-2" />}
      <div className="min-w-0 lg:space-y-14">
        <About game={game} />
        {lead && (
          <section className="order-1">
            <ContestPanel c={lead} game={game} wallet={wallet} balance={player?.balance ?? null} rests={player?.rests} off={player?.off} rows={5} brief />
            <div className="mt-2 px-2"><GoTo onClick={() => onGo('prizes')}>{others > 0 ? `${others} more ${others === 1 ? 'thing' : 'things'} to win, and who earned before` : 'The rules, and who earned before'}</GoTo></div>
          </section>
        )}
        {young ? build : runs}
        <RulesDigest game={game} onGo={() => onGo('rules')} className="order-3" />
      </div>
      <div className="min-w-0 lg:space-y-12">
        <YouCard game={game} player={player} onGet={onGet} className="order-2" />
        <ShopDigest game={game} player={player} onGo={() => onGo('shop')} className="order-4" />
        {young ? runs : build}
      </div>
    </div>
  )
}

function About({ game }: { game: GameDetail }) {
  const { news } = game.settings
  if (!game.description && !news && game.controls.length === 0) return null
  return (
    // A phone has buttons on the screen instead of keys, so there the list of keys is left out.
    <section aria-label={`About ${game.name}`} className={cx(!game.description && !news && 'max-sm:hidden')}>
      {game.description && <p className="max-w-[58ch] text-xl leading-snug [overflow-wrap:anywhere] sm:text-2xl sm:leading-snug">{game.description}</p>}
      {news && <p className="mt-5 max-w-[70ch] border-l-[3px] border-ink pl-4 [overflow-wrap:anywhere]"><span className="block text-[15px] font-semibold text-ink-2">From the creator</span>{news}</p>}
      {game.controls.length > 0 && (
        <dl className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[15px] max-sm:hidden">
          {game.controls.map((c) => <div key={`${c.keys}${c.action}`} className="flex gap-2"><dt className="font-semibold">{c.keys}</dt><dd className="text-ink-2">{c.action}</dd></div>)}
        </dl>
      )}
    </section>
  )
}
