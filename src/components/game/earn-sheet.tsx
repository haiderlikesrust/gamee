'use client'

import Link from 'next/link'
import { cx } from '@/components/ui'
import { coins, usd } from '@/lib/client'
import type { GameDetail, PlayerState } from '@/lib/types'
import { TimeLeft } from './bits'
import { notYet, restLine, toWin } from './contest-lines'
import { CENT, cents, payHoursNow, pays, placeUsd, shareLine, waysOf, winningIn, type RunResult } from './earn'
import { Needs, NothingOn, WayLine } from './earn-here'
import { PrizesList } from './prizes-section'
import { Coming } from './you-card'

/** Over the game: what the last run brought, what the next one can bring, and who leads. */
export function EarnSheet({ game, wallet, player, payouts, last, onGet }: {
  game: GameDetail; wallet: string | null; player: PlayerState | null; payouts: boolean | undefined
  last: RunResult | null; onGet: (wholeCoins: number) => void
}) {
  const ways = waysOf(game)
  const rules = shareLine(game)
  const coming = player?.coming ?? []
  return (
    <div className="space-y-7">
      {last && ways.some(pays) && <LastRun game={game} wallet={wallet} rests={player?.rests} last={last} />}
      {ways.length === 0 ? <p className="num text-ink-2"><NothingOn game={game} payouts={payouts} /></p> : (
        <section aria-label="What is on now">
          <ul className="grid gap-x-10 gap-y-4 sm:grid-cols-2">{ways.map((w) => <li key={`${w.kind}-${w.id}`}><WayLine way={w} game={game} player={player} /></li>)}</ul>
          <Needs roomy game={game} ways={ways} player={player} onGet={onGet} className="mt-5 rounded-[20px] bg-sunken px-4 py-3.5 text-[15px]! dark:bg-bg" />
          {ways.some((w) => w.kind !== 'event') && <p className="num mt-3 text-[14px] text-ink-2">This is what is there now, after the fee for buying the coins. It changes with trading, and what is paid out first leaves less for the rest.{rules && ` ${rules}`}</p>}
        </section>
      )}
      {coming.length > 0 && <Coming coming={coming} game={game} paused={game.payoutsPaused} bare />}
      {wallet && <p><Link href="/earned" className="font-semibold underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">Everything you have earned so far</Link></p>}
      <section aria-label="Best runs" className={cx(ways.length > 0 && 'border-t border-line pt-6')}><PrizesList game={game} wallet={wallet} player={player} /></section>
    </div>
  )
}

/** What the last run is worth right now, what that still depends on, and when it is paid. */
function LastRun({ game, wallet, rests = {}, last }: { game: GameDetail; wallet: string | null; rests?: PlayerState['rests']; last: RunResult }) {
  const { rulePot: pot, symbol, payoutsPaused: paused } = game
  const hours = payHoursNow(game)
  const out = Object.values(rests)
  const places = last.counted ? winningIn(game, wallet) : []
  const fromRules = Math.min(last.coins, pot?.coins ?? last.coins)
  // Green only when it really brings something.
  const good = places.some((p) => notYet(p.contest) === null) || (last.counted && !last.practice && fromRules >= 1)
  return (
    <section aria-labelledby="last" className={cx('rounded-[22px] px-5 py-4', good ? 'bg-up-soft' : 'bg-sunken dark:bg-bg')}>
      <h3 id="last" className="num text-xl">Your last run: {coins(last.score)} points</h3>
      <div className="num mt-1.5 space-y-1.5 text-[15px]">
        {last.practice ? <p>It was played without a wallet, so it earns nothing.</p> : !last.counted ? <p>It did not count, so it earns nothing.</p> : (
          <>
            {places.map(({ contest: c, place }) => (
              <p key={c.id}><b className="font-semibold">Place {place} now in {c.name}.</b> {notYet(c) ?? <>{placeUsd(c, place) >= CENT ? `That is worth about ${usd(cents(placeUsd(c, place)))} now.` : c.prizeUsd >= CENT ? 'That is worth less than a cent now.' : 'Its pot is still empty.'} {paused ? <>The round ends in <TimeLeft ts={c.endsAt} />. If nobody pushes you out, it is paid when payouts run again.</> : <>It is paid when the round ends, in <TimeLeft ts={c.endsAt} />, if nobody pushes you out.</>}</>}</p>
            ))}
            {last.coins > 0 && (fromRules < 1 ? <p>It fulfilled a rule that pays {symbol}, but the pot {hours === 24 && 'for today '}is still empty.</p>
              : <p><b className="font-semibold">Up to {coins(fromRules)} {symbol} from rules.</b> {paused ? 'It is paid when payouts run again. ' : pot && <>It is paid {hours === 24 && 'when the day ends, '}in <TimeLeft ts={pot.endsAt} />. </>}It gets less if all players together earn more than rules can pay {hours === 24 ? 'today' : 'at one time'}.</p>)}
            {places.length === 0 && last.coins === 0 && <p>No coins from this one. {needed(game, rests) ?? (out.length ? restLine(Math.min(...out)) : 'The next run can change that.')}</p>}
          </>
        )}
      </div>
    </section>
  )
}

/** The score that is in the last winning place now, in the contest where that is the least. Not in one that this player sits out. */
function needed(game: GameDetail, rests: Record<string, number>): string | null {
  const last = game.contests.filter((c) => c.state === 'running' && !rests[c.id] && toWin(c) >= 0.01 && c.board.length >= c.winners)
    .map((c) => ({ c, score: c.board[c.winners - 1]!.score })).sort((a, b) => a.score - b.score)[0]
  return last ? `To win something in ${last.c.name} you need more than ${coins(last.score)} points.` : null
}
