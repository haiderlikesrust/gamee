'use client'

import type { ReactNode } from 'react'
import { TimeLeft } from '@/components/game/bits'
import { toWin } from '@/components/game/contest-lines'
import { payHoursNow, waysOf } from '@/components/game/earn'
import { SparkIcon } from '@/components/game/icons'
import { PotIcon } from '@/components/rules/icons'
import { MiniBar, POT_FILL } from '@/components/rules/split-bar'
import { TextButton } from '@/components/rules/fields'
import { cx } from '@/components/ui'
import { coins, shortAddress, usd, wholeCents } from '@/lib/client'
import { POT_IDS, POTS, type ContestView, type GameDetail, type PotId } from '@/lib/types'

/** What the money did so far, one short line for each pot. */
function did(pot: PotId, g: GameDetail): string {
  const { done } = g.treasury
  switch (pot) {
    case 'prizes': return done.prizeCoins ? `${coins(done.prizeCoins)} ${g.symbol} paid to players so far` : 'Nobody has been paid yet'
    case 'events': return g.contests.some((c) => c.every === 'event') ? 'Pays for the events you planned' : 'Waits until you plan an event'
    case 'build': return done.buildUsd ? `${usd(done.buildUsd)} went to the AI` : 'Goes on to the AI by itself'
    case 'burn': return done.burnedCoins ? `${coins(done.burnedCoins)} ${g.symbol} out of the supply for good` : (g.buybacks?.map((b) => b.next).find(Boolean) ?? 'Buys back by itself when there is enough')
  }
}

/** The money of the game and who is there, right now. */
export function Numbers({ game, locked, onOpen }: { game: GameDetail; /** Treasuries on this site do not pay yet. */ locked: boolean; onOpen: () => void }) {
  const { pots } = game.treasury
  const total = POT_IDS.reduce((n, p) => n + pots[p].usd, 0)
  const running = game.contests.filter((c) => c.state !== 'waiting')
  const next = game.contests.filter((c) => c.state === 'waiting')
  const rules = waysOf(game).filter((w) => w.kind === 'rule')
  const pot = game.rulePot
  const since = payHoursNow(game) === 24 ? 'today' : 'since the last payment'
  return (
    <section aria-label="Right now" className="rounded-card bg-surface px-5 pb-7 pt-6 sm:px-8 sm:pb-9 sm:pt-8">
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-5">
        <div>
          <h2 className="font-sans! text-[17px]! font-normal! tracking-normal! text-ink-2">In the pots of your game</h2>
          <p className="num mt-1 font-display text-[44px] font-semibold leading-none tracking-[-0.02em] sm:text-[56px]">{usd(total)}</p>
        </div>
        <dl className="num flex gap-x-6 sm:gap-x-12">
          <Fact name="Players today">{coins(game.players24h)}</Fact>
          <Fact name="Traded so far">{usd(game.volumeUsd)}</Fact>
          <Fact name="Ready for the AI">{usd(wholeCents(game.budget.availableUsd))}</Fact>
        </dl>
      </div>
      <MiniBar className="mt-6 h-4! sm:mt-7" parts={total > 0 ? Object.fromEntries(POT_IDS.map((p) => [p, (pots[p].usd / total) * 100])) : {}} />
      <dl className="num mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
        {POT_IDS.map((p) => (
          <div key={p} className="flex min-w-0 items-start gap-3">
            <span className={cx('grid size-10 shrink-0 place-items-center rounded-[14px]', pots[p].usd > 0 ? `${POT_FILL[p]} text-white` : 'bg-sunken text-ink-3 dark:bg-line/60')}><PotIcon pot={p} /></span>
            <div className="min-w-0 max-sm:flex max-sm:flex-1 max-sm:flex-wrap max-sm:justify-between max-sm:gap-x-4">
              <dt className="text-[15px] text-ink-2 max-sm:self-center max-sm:text-[17px] max-sm:text-ink">{POTS[p].name}</dt>
              <dd className="font-display text-2xl font-semibold leading-tight">{usd(pots[p].usd)}</dd>
              <dd className="mt-0.5 text-[15px] leading-snug text-ink-2 max-sm:w-full">{did(p, game)}</dd>
            </div>
          </div>
        ))}
      </dl>

      <div className="mt-8 border-t border-line pt-6">
        <h3 className="text-xl">What players can earn, now and next</h3>
        {locked ? <p className="mt-2 text-ink-2">Nothing right now. Payouts are switched off on this site, and what comes in is saved until they are on.</p>
          : running.length + next.length + rules.length === 0 ? <p className="mt-2 flex flex-wrap items-center gap-x-4 text-ink-2">Nothing yet. Players see that they cannot earn {game.symbol} here.<TextButton onClick={onOpen}>Give them a way</TextButton></p>
          : (
            <ul className="mt-2 divide-y divide-line">
              {[...running, ...next].map((c) => <Round key={c.id} c={c} game={game} />)}
              {pot && rules.length > 0 && (
                <Row mark={<span className="grid size-10 place-items-center rounded-[14px] bg-ink text-bg max-sm:row-span-2"><SparkIcon /></span>} name={rules.length === 1 ? rules[0]!.name : `${rules.length} rules that pay coins`}
                  said={pot.promised >= 1 ? `${coins(pot.promised)} ${game.symbol} earned ${since}` : `Nobody has earned any ${since}`} time={game.payoutsPaused ? 'waits for payouts' : <>paid in <TimeLeft ts={pot.endsAt} /></>} sum={pot.usd >= 0.01 ? <><span className="font-sans text-[15px] font-normal text-ink-2">up to </span>{usd(pot.usd)}</> : null} game={game} />
              )}
            </ul>
          )}
      </div>
    </section>
  )
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div><dt className="text-[13px] text-ink-2 sm:text-[15px]">{name}</dt><dd className="font-display text-xl font-semibold leading-tight sm:text-2xl">{children}</dd></div>
)

const at = (ts: number) => new Date(ts).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function Round({ c, game }: { c: ContestView; game: GameDetail }) {
  const event = c.every === 'event'
  const waiting = c.state === 'waiting'
  const [best] = c.board
  return (
    <Row mark={<span className={cx('grid size-10 place-items-center rounded-[14px] max-sm:row-span-2', waiting ? 'bg-sunken text-ink-2 dark:bg-line/60' : `${event ? 'bg-pot-events' : 'bg-pot-prizes'} text-white`)}><PotIcon pot={event ? 'events' : 'prizes'} /></span>} name={c.name}
      said={waiting ? <><span className="sm:hidden">Starts </span>{at(c.startsAt)}</> : <><span className="sm:hidden"><TimeLeft ts={c.endsAt} /> left. </span>{best ? `${shortAddress(best.wallet)} leads with ${coins(best.score)}` : 'No score in this round yet'}</>}
      time={<>{waiting ? 'in ' : 'ends in '}<TimeLeft ts={waiting ? c.startsAt : c.endsAt} /></>} sum={toWin(c) >= 0.01 ? usd(c.prizeUsd) : null} game={game} />
  )
}

const Row = ({ mark, name, said, time, sum, game }: { mark: ReactNode; name: string; said: ReactNode; time: ReactNode; /** Null when there is no money yet. */ sum: ReactNode; game: GameDetail }) => (
  <li className="num grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-3.5 sm:grid-cols-[40px_minmax(0,1.2fr)_minmax(0,1fr)_120px_120px] sm:gap-x-5">
    {mark}
    <span className="min-w-0 truncate text-[17px] font-semibold">{name}</span>
    <span className="order-last min-w-0 truncate text-[15px] text-ink-2 max-sm:col-span-2 max-sm:col-start-2 sm:order-none">{said}</span>
    <span className="text-[15px] text-ink-2 max-sm:hidden">{time}</span>
    <span className="text-right font-display text-xl font-semibold"><span className="sr-only">Prize </span>{sum ?? <span className="font-sans text-[15px] font-normal text-ink-3">{game.treasury.usd > 0 ? 'Nothing in it yet' : 'Waits for trades'}</span>}</span>
  </li>
)
