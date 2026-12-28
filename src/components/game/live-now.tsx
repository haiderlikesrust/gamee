'use client'

import type { ReactNode } from 'react'
import { cx } from '@/components/ui'
import { coins, shortAddress, useConfig, usd } from '@/lib/client'
import { everyText } from '@/lib/limits'
import type { Contest, ContestView, GameDetail, RoundResult } from '@/lib/types'
import { Ago, CoinAmount, GoTo, TimeLeft, useNow } from './bits'
import { againAt, capLine, neverFills } from './contest-lines'
import { CalendarIcon, CheckIcon, TrophyIcon } from './icons'
import { paidIn, paymentLink, tookText, trackRecord } from './paid'

// What runs, what comes, and who was paid. For a new coin the last part is the proof that the first one is true.

const Mark = ({ event, className }: { event: boolean; className?: string }) => (
  <span aria-hidden className={cx('grid size-7 shrink-0 place-items-center rounded-[10px] text-white', event ? 'bg-pot-events' : 'bg-pot-prizes', className)}>{event ? <CalendarIcon className="size-4" /> : <TrophyIcon className="size-4" />}</span>
)
// What is empty and why stands in the note, when there is one.
const prize = (c: ContestView, game: GameDetail) => (neverFills(c, game.economy.treasury, game.economy.items.length > 0) ? 'Nothing goes to prizes yet' : c.pays === false && c.prizeUsd >= 0.01 ? `About ${usd(c.prizeUsd)} so far, too little to send` : c.prizeUsd < 0.01 ? (c.note ? 'Nothing to win yet' : c.every === 'event' && c.state === 'running' ? 'It has no prize' : 'The pot is still empty') : c.every === 'event' && c.state === 'running' ? `${usd(c.prizeUsd)} to win` : `About ${usd(c.prizeUsd)} to win`)

/** Counts down, and says what happens at zero until the server has the news. */
function Countdown({ ts, due }: { ts: number; due: string }) {
  const now = useNow(1000)
  return now !== null && ts <= now ? <>{due}</> : <TimeLeft ts={ts} />
}

/** One contest or event with the time it still has. */
function Line({ c, game, large }: { c: ContestView; game: GameDetail; large?: boolean }) {
  const running = c.state === 'running'
  return (
    <li className="flex gap-3">
      <Mark event={c.every === 'event'} className="mt-0.5" />
      <div className="num min-w-0 flex-1">
        <p className="font-semibold leading-snug [overflow-wrap:anywhere]">{c.name}</p>
        {large && <p className="font-display text-[40px] font-semibold leading-[1.15] tracking-[-0.02em]"><Countdown ts={running ? c.endsAt : c.startsAt} due={running ? 'Ending' : 'Starting'} /></p>}
        <p className="text-[15px] leading-snug text-ink-2">{prize(c, game)}{!large && <>, {running ? <>ends in <Countdown ts={c.endsAt} due="a moment" /></> : <>starts in <Countdown ts={c.startsAt} due="a moment" /></>}</>}</p>
        {capLine(c) && <p className="mt-1 text-[15px] leading-snug text-ink-2">{capLine(c)}</p>}
        {c.note && <p className="mt-1 text-[15px] leading-snug text-ink-2">{c.note}</p>}
      </div>
    </li>
  )
}

/** The round after this one of the same contest. plan: what the creator has set now, which is what the next round goes by. */
const Again = ({ c, plan }: { c: ContestView; plan: Contest }) => (
  <li className="flex gap-3">
    <Mark event={false} className="mt-0.5" />
    <p className="num min-w-0 flex-1 text-[15px] leading-snug text-ink-2"><span className="block text-base font-semibold text-ink [overflow-wrap:anywhere]">{plan.name}, the next round</span>Starts in <Countdown ts={againAt(c, plan)} due="a moment" />{againAt(c, plan) === c.endsAt && ', right after this one'}. A new round {everyText(plan)}.</p>
  </li>
)

const soonest = (a: ContestView, b: ContestView) => Number(b.every === 'event') - Number(a.every === 'event') || a.endsAt - b.endsAt

/** On the game page, right under the game. Shows nothing at all as long as there is nothing true to say. */
export function LiveNow({ game, wallet, onMore }: { game: GameDetail; wallet: string | null; onMore: () => void }) {
  const running = game.contests.filter((c) => c.state === 'running').toSorted(soonest)
  const waiting = game.contests.filter((c) => c.state === 'waiting').toSorted((a, b) => a.startsAt - b.startsAt)
  const planOf = (c: ContestView) => (c.every === 'event' ? undefined : game.economy.treasury.contests.find((p) => p.id === c.id))
  // The round that ends first begins again, unless the creator has taken the contest out.
  const again = running.find(planOf)
  const next = [
    ...waiting.slice(0, 2).map((c, i) => ({ at: c.startsAt, line: <Line key={c.id} c={c} game={game} large={i === 0 && !running.length} /> })),
    ...(again ? [{ at: againAt(again, planOf(again)!), line: <Again key="again" c={again} plan={planOf(again)!} /> }] : []),
  ].toSorted((a, b) => a.at - b.at)
  const past = game.results.length > 0 || (game.counting?.length ?? 0) > 0
  if ((!running.length && !waiting.length && !past) || !game.prizes.open) return null
  return (
    <section aria-label="Contests and events" className="mt-5 grid gap-x-12 gap-y-8 rounded-card bg-surface p-5 sm:p-7 md:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(260px,1fr))]">
      {running.length > 0 && (
        <Cell title="On now">
          <ul className="space-y-4">{running.slice(0, 3).map((c, i) => <Line key={c.id} c={c} game={game} large={i === 0} />)}</ul>
          {running.length > 3 && <GoTo onClick={onMore} className="mt-2">{running.length - 3} more on now</GoTo>}
        </Cell>
      )}
      {next.length > 0 && <Cell title="Next"><ul className="space-y-4">{next.map((n) => n.line)}</ul></Cell>}
      <Cell title={!past ? 'Winners' : lastTitle(game)} className="md:max-lg:col-span-2" aside={past && <GoTo onClick={onMore} className="-my-2">All rounds</GoTo>}>
        <LastPaid game={game} wallet={wallet} />
      </Cell>
    </section>
  )
}

const Cell = ({ title, aside, className, children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) => (
  <div className={cx('min-w-0', className)}>
    <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-xl">{title}</h2>{aside}</div>
    {children}
  </div>
)

/** Nobody wins against others in what a rule pays. */
export const lastTitle = (game: Pick<GameDetail, 'results' | 'counting'>) => (game.results.length && game.results.every((r) => r.rules) && !game.counting?.length ? 'Paid last' : 'Last winners')
/** "Rules paid 12 players", or how many of them still wait. */
const rulesPaid = (r: RoundResult) => { const n = r.waiting ?? r.winners.length + (r.more ?? 0); return `Rules ${r.waiting ? 'still owe coins to' : 'paid'} ${n === 1 ? 'one player' : `${n.toLocaleString('en-US')} players`}` }

/** The last round that somebody won: who, how much, and how long they waited for it. */
export function LastPaid({ game, wallet, most = 3 }: { game: GameDetail; wallet: string | null; most?: number }) {
  const counted = game.counting?.[0]
  // Rules can pay every hour, and the winners of the last round stay to be seen.
  const last = game.results.find((r) => !r.rules && !r.later) ?? game.results.find((r) => !r.rules) ?? game.results[0], rules = last?.rules ? undefined : game.results.find((r) => r.rules)
  const record = trackRecord(game.results)
  return (
    <div className="num space-y-3 text-[15px]">
      {counted && <p role="status" className="flex items-start gap-2.5"><span aria-hidden className="mt-[7px] size-2 shrink-0 animate-pulse rounded-full bg-pot-prizes" /><span><span className="font-semibold [overflow-wrap:anywhere]">{counted.name}</span> is over. {game.payoutsPaused ? 'It is paid when payouts run again.' : counted.checking ? 'We play its best runs again before we pay, and that takes a few minutes.' : 'The scores are being counted.'}</span></p>}
      {last ? (
        <>
          <div>
            <p className="font-semibold leading-snug [overflow-wrap:anywhere]">{last.name}</p>
            <PaidLine r={last} paused={game.payoutsPaused} />
          </div>
          <Winners r={last} game={game} wallet={wallet} most={most} />
          {rules && <p className="text-ink-2">{rulesPaid(rules)}{!rules.waiting && <>, <Ago ts={rules.endedAt} /></>}.</p>}
          {record && <p className="text-ink-2">{record}</p>}
        </>
      ) : !counted && <p className="text-ink-2">Nobody has won here yet. After a round the winners stand here, with the coins they got and how long it took to pay them.</p>}
    </div>
  )
}

/** "Paid 14 seconds after the end". */
export function PaidLine({ r, paused, className }: { r: RoundResult; /** The owner has stopped payouts for a while. */ paused: boolean; className?: string }) {
  const took = paidIn(r), looked = r.looked ? <p className={cx('num text-ink-2', className)}>{!r.winners.length && 'Nobody is paid yet. '}A person looks at {r.looked === 1 ? 'one' : r.looked}{r.winners.length > 0 && ' more'} {r.looked === 1 ? 'run' : 'runs'} that would have won.</p> : null
  if (took !== null) return <><p className={cx('num flex items-start gap-1.5 text-up', className)}><CheckIcon className="mt-0.5 size-4.5 shrink-0" />{r.later ? 'Paid after a person looked at the run' : r.rules ? 'Paid' : `Paid ${tookText(took)} after the end`}</p>{looked}</>
  const open = r.winners.filter((w) => !w.paid)
  if (!open.length && !r.waiting) return looked
  return <><p className={cx('text-ink-2', className)}>{paused ? 'What is still owed is paid when payouts run again.' : open.length > 0 && open.every((w) => w.short) ? 'What is still owed waits for coins.' : 'The coins are on their way.'}</p>{looked}</>
}

/** The first winners of a round. Each payment is a link to the chain, where there is one. */
export function Winners({ r, game, wallet, most }: { r: RoundResult; game: GameDetail; wallet: string | null; most: number }) {
  const { data: config } = useConfig()
  const others = Math.max(0, r.winners.length - most) + (r.more ?? 0)
  return (
    <>
      <ol className="num space-y-1.5 text-[15px]">
        {r.winners.slice(0, most).map((w) => {
          const link = paymentLink(w.signature, config?.chainMode), me = w.wallet === wallet
          const amount = <CoinAmount logo={game.logo} amount={coins(w.coin)} />
          return (
            <li key={`${w.wallet}-${w.rank}`} className="flex items-center gap-3">
              {!r.rules && <span className="w-4 shrink-0 text-ink-3">{w.rank}</span>}
              <span className={cx('min-w-0 flex-1 truncate', me && 'font-semibold')}>{me ? 'You' : shortAddress(w.wallet)}</span>
              {link ? <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`${coins(w.coin)} ${game.symbol} to ${me ? 'you' : shortAddress(w.wallet)}, see the payment`} className="-my-1.5 rounded-md py-1.5 underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">{amount}</a> : amount}
              {!w.paid && <span className="text-[13px] text-ink-3">{w.short ? 'owed, waits for coins' : game.payoutsPaused ? 'owed, waits for payouts' : 'on its way'}</span>}
            </li>
          )
        })}
      </ol>
      {others > 0 && <p className={cx('num mt-2 text-[13px] text-ink-3', !r.rules && 'pl-7')}>and {others.toLocaleString('en-US')} more</p>}
    </>
  )
}
