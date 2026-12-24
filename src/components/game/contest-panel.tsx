'use client'

import { cx } from '@/components/ui'
import { coins, shortAddress, usd } from '@/lib/client'
import { everyText } from '@/lib/limits'
import { describeContest } from '@/lib/rules'
import type { ContestView, GameDetail, PlayerState, ScoreRow } from '@/lib/types'
import { TimeLeft, useBrowser } from './bits'
import { capLine, neverFills, placeLine, spanLine, toWin, twistLine } from './contest-lines'
import { CalendarIcon, TrophyIcon } from './icons'

export function Board({ rows, wallet, label, prizes = 0, max = 10 }: { rows: ScoreRow[]; wallet: string | null; label: string; /** This many places win something. */ prizes?: number; max?: number }) {
  const mine = rows.findIndex((r) => r.wallet === wallet)
  const shown = rows.slice(0, max).map((r, i) => ({ ...r, place: i + 1 }))
  // Further down than what is shown, but still on the board.
  if (mine >= max) shown.push({ ...rows[mine]!, place: mine + 1 })
  return (
    <div>
      <div aria-hidden className="flex justify-between px-3 text-[13px] text-ink-3"><span>Player</span><span>{label}</span></div>
      <ol className="mt-1">
        {shown.map((r) => {
          const me = r.wallet === wallet
          return (
            <li key={`${r.wallet}-${r.place}`} value={r.place} className={cx('num flex h-11 items-center gap-3 rounded-xl px-3 text-[15px]', me && 'bg-sunken dark:bg-line/60', r.place > max && 'mt-1', !me && r.place > 5 && 'max-sm:hidden')}>
              <span className={cx('grid size-6 shrink-0 place-items-center rounded-full text-[13px] font-semibold', r.place <= prizes ? 'bg-ink text-bg' : 'text-ink-3')}>{r.place}</span>
              <span className={cx('min-w-0 flex-1 truncate', me && 'font-semibold')}>{me ? 'You' : shortAddress(r.wallet)}{r.badge && <span className="ml-2 font-sans text-[13px] font-normal text-ink-3">{r.badge}</span>}</span>
              <span className="truncate text-[13px] text-ink-2 max-sm:hidden">{r.tier}</span>
              <span className="min-w-14 shrink-0 text-right font-display text-[17px] font-semibold">{coins(r.score)}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** One contest or event. The large version leads its section, with the board next to the words where there is room. */
export function ContestPanel({ c, game, wallet, balance, rests, off, rows = 10, brief, large, className }: {
  c: ContestView; game: GameDetail; wallet: string | null; balance: number | null; /** From the player's state. */ rests?: PlayerState['rests']; off?: PlayerState['off']; rows?: number
  /** Leaves out the fine print. */ brief?: boolean; large?: boolean; className?: string
}) {
  const event = c.every === 'event'
  const running = c.state === 'running'
  const twist = twistLine(c, game.dials, game.settings)
  // The server does not know what time it is where the player lives.
  const hours = useBrowser(() => `${spanLine(c.startsAt, c.endsAt)}, your time.`, '')
  const note = c.note && <p className="mt-3 text-[15px] text-ink-2">{c.note}</p>
  const fine = !brief && <p className="num text-[15px] text-ink-2">{describeContest(c, game.symbol, !!game.together?.ways.length)}</p>
  const what = (
    <>
      <p className="flex items-center gap-2 text-[15px] text-ink-2">
        <span className={cx('grid size-7 place-items-center rounded-[10px] text-white', event ? 'bg-pot-events' : 'bg-pot-prizes')}>{event ? <CalendarIcon className="size-4" /> : <TrophyIcon className="size-4" />}</span>
        {event ? (running ? 'Event, on right now' : 'Planned event') : everyText({ every: c.every === 'event' ? 'day' : c.every, step: c.step }).replace('e', 'E')}
      </p>
      <h3 className="mt-3 text-[26px] leading-[1.15] [overflow-wrap:anywhere] sm:text-[30px]">{c.name}</h3>
      {c.line && <p className="mt-2 text-[17px] text-ink-2 [overflow-wrap:anywhere]">{c.line}</p>}
      {twist && <p className="num mt-3 text-[15px]"><span className="font-semibold">Different while it is on. </span>{twist}</p>}
      {note}
    </>
  )
  const numbers = (
    <dl className={cx('num flex gap-x-8', !large && 'sm:text-right')}>
      <div><dt className="text-[13px] text-ink-3">{event && !running ? 'Prize, about' : 'Prize'}</dt><dd className="font-display text-[28px] font-semibold leading-tight">{toWin(c) >= 0.01 ? usd(c.prizeUsd) : <span className="text-xl leading-9">{neverFills(c, game.economy.treasury, game.economy.items.length > 0) ? 'Nothing goes to prizes yet' : 'Fills with trades'}</span>}</dd></div>
      <div><dt className="text-[13px] text-ink-3">{running ? 'Ends in' : 'Starts in'}</dt><dd className="font-display text-[28px] font-semibold leading-tight"><TimeLeft ts={running ? c.endsAt : c.startsAt} /></dd></div>
    </dl>
  )
  const cap = capLine(c) && <p className="num text-[15px] text-ink-2">{capLine(c)}</p>
  const board = running ? (
    <>
      {c.board.length > 0 ? <Board rows={c.board} wallet={wallet} label={game.scoreLabel} prizes={c.winners} max={rows} />
        : <p className="rounded-[18px] bg-sunken px-4 py-4 text-[15px] text-ink-2 dark:bg-bg">Nobody has a score in this round yet. The first run takes the top spot.</p>}
      <p className="num mt-4 text-[15px] font-medium">{placeLine(c, game, wallet, balance, rests, off)}</p>
    </>
  ) : <p className="min-h-[1.5em] text-[15px] text-ink-2">{hours}</p>

  if (large) {
    return (
      <article className={cx('grid grid-cols-1 gap-x-12 gap-y-6 rounded-card bg-surface p-5 sm:p-7 lg:grid-cols-2', className)}>
        <div className="flex flex-col gap-6">
          <div>{what}</div>
          {cap ? <div className="space-y-2">{numbers}{cap}</div> : numbers}
          {fine && <div className="mt-auto">{fine}</div>}
        </div>
        <div>{board}</div>
      </article>
    )
  }
  return (
    <article className={cx('rounded-card bg-surface p-5 sm:p-7', className)}>
      <div className="grid grid-cols-1 items-start gap-x-8 gap-y-4 sm:grid-cols-[minmax(0,1fr)_auto]"><div>{what}</div>{numbers}</div>
      {cap && <div className="mt-3">{cap}</div>}
      <div className="mt-5">{board}</div>
      {fine && <div className="mt-4 border-t border-line pt-4">{fine}</div>}
    </article>
  )
}
