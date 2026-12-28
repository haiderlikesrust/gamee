'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { compact, sol, usd, useApi } from '@/lib/client'
import type { Count, SiteStats, Span } from '@/lib/server/stats'
import { Ago, useBrowser } from '../game/bits'
import { ChartIcon } from '../game/icons'
import { Nothing } from '../game-card'
import { ButtonLink, cx, Tabs } from '../ui'
import { Bars, ENOUGH } from './bars'
import { FeeParts } from './fee'
import { Ranking } from './ranking'
import { count, EACH, exactUsd, IN, many, sinceTime } from './words'

const OPTIONS: { id: Span; label: ReactNode }[] = [
  { id: '24h', label: <><span className="sm:hidden">24 h</span><span className="max-sm:hidden">24 hours</span></> }, { id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }, { id: 'all', label: 'All' },
]

/** The whole site in numbers. The server works them out once a minute, and everybody gets the same. */
export function Stats({ initial, bondsAt }: { initial: SiteStats; /** Market cap in SOL. */ bondsAt: number }) {
  const [span, setSpan] = useState(initial.span)
  const { data } = useApi<SiteStats>(`/api/stats?span=${span}`, { every: 60_000, initial })
  // The old numbers stay, paler, until the new ones are here.
  const held = useRef(initial)
  if (data) held.current = data
  const s = held.current
  const stale = s.span !== span
  const [table, setTable] = useState(false)
  const choose = (next: Span) => {
    setSpan(next)
    window.history.replaceState(null, '', next === '7d' ? '/stats' : `/stats?span=${next}`)
  }

  if (s.began === null) return (
    <Nothing title="Nothing to count yet" text="These numbers start with the first coin. From then on every trade, every run and every payment is in them." action={<ButtonLink href="/create" tone="ink">Launch the first one</ButtonLink>} />
  )

  // On a young site the chosen time and all of it are the same, so nothing is said twice.
  const all = s.starts[0]! <= s.began
  const time = all ? IN.all : IN[s.span]
  const none = (so: string, yet: string) => (all ? yet : `${so} ${time}.`)
  const nobody = { traded: none('Nobody traded', 'Nobody has traded yet.'), earned: none('No game paid a player', 'No game has paid a player yet.'), played: none('Nobody played', 'Nobody has played yet.') }
  const { traded, earned, players, launched } = s
  // The recording can be younger than the coins. The chart starts with it instead of showing hours that nobody knows.
  const first = traded.since === null ? s.starts.length : Math.max(s.starts.findLastIndex((t) => t <= traded.since!), 0)
  const enough = s.starts.length >= ENOUGH
  const gap = traded.gaps.some((n) => n > 0)
  // The chosen time began before the recording did, so this one number is about less.
  const partly = !all && traded.since !== null && traded.since > s.starts[0]! && traded.early >= 0.01 ? traded.since : null
  const common = { step: s.step, starts: s.starts, table, stale }
  const so = (total: ReactNode) => (all ? time : <>{time}. {total} in all</>)
  const dollars = { exact: exactUsd, short: (n: number) => (n >= 10_000 ? `$${compact(n)}` : usd(n).replace('.00', '')) }
  const numbers = { exact: count, short: compact, whole: true }

  return (
    <>
      <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <Tabs label="Time" value={span} onChange={choose} options={OPTIONS} />
        <div className="flex items-center justify-between gap-5 text-[15px] text-ink-2">
          <p>Updated <Ago ts={s.at} /></p>
          {enough && (
            <button type="button" onClick={() => setTable(!table)} className="-mr-3 flex h-11 items-center gap-2 rounded-control px-3 font-semibold transition hover:bg-sunken hover:text-ink">
              {table ? <ChartIcon className="size-5" /> : <TableIcon />}{table ? 'Show charts' : 'Show tables'}
            </button>
          )}
        </div>
      </div>

      {/* Butter yellow is too pale for thin bars on white, so the coins are a darker gold there. */}
      <div className="grid gap-4 [--stats-bar:#7b8494] [--stats-coin:#b88400] lg:grid-cols-2 dark:[--stats-coin:var(--coin)]" aria-busy={stale}>
        <Bars {...common} {...dollars} title="Traded" starts={s.starts.slice(first)} bars={traded.bars.slice(first)} gaps={traded.gaps.slice(first)}
          value={usd(traded.now)} line={partly ? <Since ts={partly}>{(at) => `since ${at}. ${usd(traded.total)} in all`}</Since> : so(usd(traded.total))} empty={nobody.traded}
          soon={enough ? 'The recording is too young for a chart.' : undefined}
          how={<>
            Every buy and every sell of every coin, in dollars at today’s price of SOL. An hour with more trades than we can read is worked out from a part of them. {traded.early >= 0.01 && traded.since !== null && <Since ts={traded.since}>{(at) => `The hours are recorded since ${at}. ${usd(traded.early)} was traded before that.`}</Since>}
            {gap && ' In the shaded part the recording stood still. What was traded then is in the bar where it went on.'}
          </>} />
        <Bars {...common} {...dollars} title="Earned by players" bars={earned.bars} coin
          value={usd(earned.now)} line={so(usd(earned.total))} empty={nobody.earned}
          how="Coins that games have sent to players’ wallets, at today’s prices. When a coin falls, so does this number." />
        <Bars {...common} {...numbers} title="Players" bars={players.bars}
          value={count(players.now)} line={so(count(players.total))} empty={nobody.played}
          how={`Wallets with at least one run. People without a wallet count once per day, because we do not follow them.${enough ? ' Somebody can be in more than one bar.' : ''}`} />
        <Bars {...common} {...numbers} title="New coins" bars={launched.bars}
          value={count(launched.now)} line={so(count(launched.total))} empty={`No coin was launched ${time}.`}
          how="Coins that came to Ploot." />
      </div>
      <p className="mt-4 px-1 text-[15px] text-ink-2">{enough ? `${EACH[s.step]} The last one is still going.` : 'The first coin is still new. The charts begin in the third hour.'}</p>

      <section className="mt-20 sm:mt-24" aria-labelledby="top">
        <h2 id="top" className="text-4xl sm:text-5xl">Top coins</h2>
        <p className="mt-3 text-lg text-ink-2">By what happened {time}.</p>
        <div className={cx('mt-9 grid gap-x-12 gap-y-12 transition-opacity lg:grid-cols-3', stale && 'opacity-50')}>
          <Ranking kind="traded" title="Most traded" how={partly ? <Since ts={partly}>{(at) => `Buys and sells since ${at}`}</Since> : 'Buys and sells together'} rows={s.top.traded} solUsd={s.solUsd} empty={nobody.traded} />
          <Ranking kind="earned" title="Most earned by players" how="Coins sent to wallets, at today’s price" rows={s.top.earned} solUsd={s.solUsd} empty={nobody.earned} />
          <Ranking kind="played" title="Most played" how="By the number of different players" rows={s.top.played} solUsd={s.solUsd} empty={nobody.played} />
        </div>
      </section>

      <section className="mt-20 sm:mt-24" aria-labelledby="total">
        <h2 id="total" className="text-4xl sm:text-5xl">All together</h2>
        <p className="mt-3 text-lg text-ink-2">Since the first coin{all ? '' : `, and what came ${time}`}.</p>
        <dl className={cx('mt-9 grid grid-cols-2 gap-x-6 gap-y-10 transition-opacity lg:grid-cols-4 lg:gap-x-10', stale && 'opacity-50')}>
          <Total name="In the games’ treasuries" value={usd(s.treasuries.usd)} line="right now" how={`${sol(s.treasuries.quote)} SOL, and the rest in the games’ own coins at today’s prices.`} />
          <Total name="Wallets that were paid" value={count(earned.wallets.total)} line={all ? undefined : `${count(earned.wallets.now)} ${time}`} how="Players who got coins from a game. Each wallet counts once." />
          <Total name="Runs played" of={s.runs} time={time} all={all} how="Every start of a game is one run." />
          <Total name="Coins that bonded" of={s.bonded} time={time} all={all} how={`At a market cap of about ${Math.round(bondsAt)} SOL a coin moves from the curve of pump.fun to PumpSwap, its open market.`} />
          <Total name="Spent on the AI" value={usd(s.ai.total)} line={all ? undefined : `${usd(s.ai.now)} ${time}`} how="What the models charged for building and fixing." />
          <Total name="Versions shipped" of={s.versions} time={time} all={all} how="Built by the AI, tested and published. The game a coin starts with is not counted." />
          <Total name="Bugs fixed" of={s.bugs} time={time} all={all} how="Found by the regular check or reported by players." />
          <Total name="Coins burned" value={compact(Number(BigInt(s.burned.coins.total) / 1_000_000n))} line={all ? undefined : `${compact(Number(BigInt(s.burned.coins.now) / 1_000_000n))} ${time}`} how={`Of all games together, taken out of the supply for good. At today’s prices that is ${usd(s.burned.total)}.`} />
        </dl>
      </section>

      <section className="mt-20 sm:mt-24" aria-labelledby="fee">
        <div className="mb-9 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="fee" className="text-4xl sm:text-5xl">Where the trading fee went</h2>
            <p className="mt-3 max-w-2xl text-lg text-ink-2">Traders have paid {usd((Number(s.fee.total) / 1e9) * s.solUsd)} in fees since the first coin. This is where it went, in dollars at today’s price of SOL. Until the AI has built the first version of a game, all of the game’s part goes to building.</p>
          </div>
          <ButtonLink href="/how#money" className="self-start sm:self-auto">How a fee is split</ButtonLink>
        </div>
        <FeeParts fee={s.fee} solUsd={s.solUsd} />
      </section>
    </>
  )
}

/** A time in the words of the reader's own clock, which the server does not know. */
function Since({ ts, children }: { ts: number; children: (at: string) => string }) {
  const at = useBrowser(() => sinceTime(ts), '')
  return at ? <>{children(at)}</> : null
}

function Total({ name, value, line, how, of, time, all }: { name: string; value?: string; line?: string; how: string; /** Or both numbers, when they are plain ones. */ of?: Count; time?: string; all?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[15px] text-ink-2">{name}</dt>
      <dd>
        <span className="block font-display text-[32px] font-semibold leading-tight tracking-[-0.02em]">{of ? count(of.total) : value}</span>
        {of ? !all && <span className="num block text-[15px]">{count(of.now)} {time}</span> : line && <span className="num block text-[15px]">{line}</span>}
        <span className="mt-1.5 block max-w-[34ch] text-[13px] leading-snug text-ink-3">{how}</span>
      </dd>
    </div>
  )
}

function TableIcon() {
  return <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4.5 4h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM3.5 8h13M3.5 12h13M9 8v8" /></svg>
}
