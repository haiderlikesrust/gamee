'use client'

import { useState } from 'react'
import { Button, cx } from '@/components/ui'
import { coins, usd } from '@/lib/client'
import { everyText } from '@/lib/limits'
import type { GameDetail, PlayerState, PublicConfig, RoundResult } from '@/lib/types'
import { Ago, SectionHead, TimeLeft } from './bits'
import { Board, ContestPanel } from './contest-panel'
import { payHoursNow, shareLine, waysOf } from './earn'
import { NothingOn, WayLine } from './earn-here'
import { HUNDRED, ofHundred } from './first-day'
import { feeShares, percentOf } from '@/lib/prizes'
import { LastPaid, lastTitle, PaidLine, Winners } from './live-now'
import { Coming, LookedAt } from './you-card'

/** Everything that pays coins: contests and events with their boards, rules, what is on its way, and who won before. */
export function PrizesSection({ game, config, wallet, player, payouts }: { game: GameDetail; config: PublicConfig | undefined; wallet: string | null; player: PlayerState | null; /** False: treasuries are locked on this site. */ payouts: boolean | undefined }) {
  const contests = game.prizes.open ? game.contests : []
  const running = contests.filter((c) => c.state === 'running').sort((a, b) => Number(b.every === 'event') - Number(a.every === 'event'))
  const waiting = contests.filter((c) => c.state === 'waiting')
  const balance = player?.balance ?? null
  const coming = player?.coming ?? []
  const rules = waysOf(game).filter((w) => w.kind === 'rule')
  const hours = payHoursNow(game)
  return (
    <div className="space-y-14">
      {coming.length > 0 && <Coming coming={coming} game={game} paused={game.payoutsPaused} />}
      {(player?.back || player?.off) && <LookedAt runs={player.back} off={player.off} game={game} />}

      <section>
        <SectionHead title={running.length ? 'To win right now' : rules.length ? 'No contest right now' : `No ${game.symbol} to earn right now`}>
          {running.length ? undefined : rules.length ? `Rules pay ${game.symbol} in the meantime, see below. Scores count for the board of the day.` : <><NothingOn titled game={game} payouts={payouts} />{payouts !== false && ' Scores still count for the board of the day.'}</>}
        </SectionHead>
        {running.length > 0 && (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            {/* An odd one would leave a hole, so the first gets the whole width. */}
            {running.map((c, i) => <ContestPanel key={c.id} c={c} game={game} wallet={wallet} balance={balance} rests={player?.rests} off={player?.off} rows={8} large={i === 0 && running.length % 2 === 1} className={cx(i === 0 && running.length % 2 === 1 && 'lg:col-span-2')} />)}
          </div>
        )}
        {running.length === 0 && <div className="grid items-start gap-5 lg:grid-cols-2"><Today game={game} wallet={wallet} /><Source game={game} config={config} /></div>}
      </section>

      {rules.length > 0 && (
        <section>
          <SectionHead title="To earn from rules">Do what a rule says in a run that counts, and it pays. {shareLine(game)}</SectionHead>
          <ul className={cx('grid gap-x-12 gap-y-5 rounded-card bg-surface p-5 sm:p-7', rules.length > 1 ? 'lg:grid-cols-2' : 'max-w-2xl')}>{rules.map((w) => <li key={w.id}><WayLine way={w} game={game} player={player} /></li>)}</ul>
          <p className="num mt-4 max-w-[70ch] text-[15px] text-ink-2">{hours === 24 ? (game.payoutsPaused ? 'The day ends at midnight UTC, and it is paid when payouts run again.' : 'It is paid when the day ends, at midnight UTC.')
            : game.payoutsPaused ? 'It is paid when payouts run again.' : <>It is paid {everyText({ every: 'hour', step: hours })}{game.rulePot && <>, the next time in <TimeLeft ts={game.rulePot.endsAt} /></>}.</>} {game.rulePot && game.rulePot.minHold > 0 && `You need ${coins(game.rulePot.minHold)} ${game.symbol} in your wallet, in the run and when ${game.payoutsPaused || hours < 24 ? 'it is paid' : 'the day ends'}.`}</p>
        </section>
      )}

      {waiting.length > 0 && (
        <section>
          <SectionHead title="Coming up" />
          <div className={cx('grid grid-cols-1 items-start gap-5', waiting.length > 1 && 'lg:grid-cols-2')}>
            {waiting.map((c) => <ContestPanel key={c.id} c={c} game={game} wallet={wallet} balance={balance} />)}
          </div>
        </section>
      )}

      {(game.results.length > 0 || running.length > 0 || rules.length > 0) && (
        <section>
          <SectionHead title="Who earned before">{game.results.length ? undefined : 'Nobody yet. Every round and every rule that pays somebody is listed here, with the wallets and the amounts.'}</SectionHead>
          {game.results.length > 0 && <Results results={game.results} game={game} wallet={wallet} />}
        </section>
      )}
    </div>
  )
}

/** In a sheet over the game: every contest and event with its board, or the best runs of the day. */
export function PrizesList({ game, wallet, player }: { game: GameDetail; wallet: string | null; player: PlayerState | null }) {
  const contests = (game.prizes.open ? [...game.contests] : []).sort((a, b) => Number(a.state === 'waiting') - Number(b.state === 'waiting') || Number(b.every === 'event') - Number(a.every === 'event'))
  const past = (game.results.length > 0 || !!game.counting?.length) && <section className="pb-6"><h3 className="mb-3 text-xl">{lastTitle(game)}</h3><LastPaid game={game} wallet={wallet} /></section>
  if (contests.length === 0) {
    return (
      <>
        {past}
        <h3 className="mb-3 text-xl">Best runs of today</h3>
        {game.leaderboard.length > 0 ? <div className="-mx-3"><Board rows={game.leaderboard} wallet={wallet} label={game.scoreLabel} /></div> : <p>No score with a wallet yet today. The first one takes the top spot.</p>}
      </>
    )
  }
  return <div className="divide-y divide-line">{past}{contests.map((c) => <ContestPanel key={c.id} c={c} game={game} wallet={wallet} balance={player?.balance ?? null} rests={player?.rests} off={player?.off} rows={5} brief className={`rounded-none! px-0! py-6!${past ? '' : ' first:pt-0!'} last:pb-0!`} />)}</div>
}

/** While nothing is on: what there is for players already, and where more would come from. */
function Source({ game, config }: { game: GameDetail; config: PublicConfig | undefined }) {
  const { prizes, events } = game.treasury.pots
  const saved = prizes.usd + events.usd, of = ofHundred(game, config), later = feeShares(game.fees, config)
  return (
    <div className="num rounded-card bg-surface p-5 sm:p-7">
      <h3 className="mb-3 text-xl">Where {game.symbol} for players comes from</h3>
      <p className="text-ink-2">{game.origin === 'registered' ? 'The trading fees of this coin go to the wallet that launched it, not to this game. Prizes come from what somebody sends to the treasury.'
        : game.prizes.open ? `Of every ${HUNDRED} that people trade, ${usd(of.treasury)} goes to the treasury of this game. The creator decides how much of that is for contests, events and rules that pay players. The creator’s wallet gets nothing from it.`
        : `Until the first version is built, everything the game gets from trading pays the AI. After that, ${percentOf(later.treasury)} of every trade goes to the treasury of this game, and the creator decides how much of that is for players. The creator’s wallet gets nothing from it.`}</p>
      <p className="mt-3 font-semibold">{saved >= 0.01 ? `${usd(saved)} is saved for players so far.` : game.prizes.open ? 'Nothing is saved yet. It starts with the next trades.' : 'Nothing is saved for players yet.'}</p>
    </div>
  )
}

function Today({ game, wallet }: { game: GameDetail; wallet: string | null }) {
  return (
    <div className="rounded-card bg-surface p-5 sm:p-7">
      <h3 className="mb-3 text-xl">Best runs of today</h3>
      {game.leaderboard.length > 0 ? <Board rows={game.leaderboard} wallet={wallet} label={game.scoreLabel} />
        : <p className="text-ink-2">No score with a wallet yet today. The first one takes the top spot.</p>}
    </div>
  )
}

const FIRST = 6
function Results({ results, game, wallet }: { results: RoundResult[]; game: GameDetail; wallet: string | null }) {
  const [all, setAll] = useState(false)
  return (
    <>
      <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {results.slice(0, all ? undefined : FIRST).map((r) => (
          <li key={r.id} className="min-w-0 border-t border-line pt-4">
            <div className="flex items-baseline justify-between gap-3"><h3 className="truncate text-lg">{r.name}</h3><Ago ts={r.endedAt} className="shrink-0 text-[13px] text-ink-3" /></div>
            <PaidLine r={r} paused={game.payoutsPaused} className="text-[15px]" />
            <div className="mt-2.5"><Winners r={r} game={game} wallet={wallet} most={3} /></div>
          </li>
        ))}
      </ul>
      {results.length > FIRST && !all && <Button className="mt-8" onClick={() => setAll(true)}>Show all {results.length}</Button>}
    </>
  )
}
