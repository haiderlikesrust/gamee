'use client'

import { useState } from 'react'
import { describeSplit } from '@/lib/rules'
import type { PublicConfig, Treasury } from '@/lib/types'
import { ofTrades } from './rules/split'
import { SplitBar } from './rules/split-bar'
import { cx } from './ui'

// Where the money of a trade goes, drawn to scale: the thin slice on the first bar is the fee, and
// the second bar is that slice enlarged. Every number comes from the settings of the site.

type Fees = PublicConfig['fees']
const cents = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const whole = (n: number) => `$${n.toLocaleString('en-US')}`
const percent = (bps: number) => `${Number((bps / 100).toFixed(2))}%`

/** Yellow is the part that turns into the game's coin. Building has the colour it has in every treasury. */
const partsOf = (fees: Fees) => [
  { id: 'treasury', bps: fees.treasuryBps, name: 'The game’s treasury', text: 'The creator decides what it does.', fill: 'bg-coin text-coin-ink' },
  { id: 'ops', bps: fees.opsBps, name: 'Building and fixing', text: 'Pays the AI that makes this game and repairs it.', fill: 'bg-pot-build text-white' },
  { id: 'meteora', bps: fees.meteoraBps, name: 'Meteora', text: 'The exchange the coin trades on.', fill: 'bg-line text-ink' },
]

export function FeeBar({ fees, trade = 100 }: { fees: Fees; trade?: number }) {
  const fee = (trade * fees.totalBps) / 10_000
  const share = fees.totalBps / 100
  const parts = partsOf(fees)
  return (
    <figure>
      <figcaption className="sr-only">On a {whole(trade)} trade the fee is {cents(fee)}: {parts.map((r) => `${cents((trade * r.bps) / 10_000)} to ${r.name}`).join(', ')}.</figcaption>
      <div aria-hidden className="num">
        <div className="flex h-16 gap-0.5">
          <div className="flex min-w-0 flex-1 items-center justify-between rounded-[22px] rounded-r-md bg-surface px-5">
            <span className="font-semibold">A {whole(trade)} trade</span>
            <span className="hidden text-ink-2 sm:inline">{cents(trade - fee)} stays in the trade</span>
          </div>
          <div className="rounded-md rounded-r-[14px] bg-ink" style={{ width: `${share}%` }} />
        </div>
        <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="block h-10 w-full"><polygon points={`${100 - share},0 100,0 100,10 0,10`} fill="var(--line)" opacity="0.6" /></svg>
        <div className="flex h-24 gap-0.5">
          {parts.map((r, i) => (
            <div key={r.id} style={{ flexGrow: r.bps }} className={cx('flex min-w-0 basis-0 items-center rounded-md px-3 font-display text-lg font-semibold sm:px-5 sm:text-3xl', r.fill, i === 0 && 'rounded-bl-[24px]', i === parts.length - 1 && 'rounded-br-[24px]')}>{cents((trade * r.bps) / 10_000)}</div>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:gap-0.5">
          {parts.map((r) => (
            <div key={r.id} style={{ flexGrow: r.bps }} className="flex min-w-0 basis-0 gap-3 sm:block sm:px-5">
              <span className={cx('mt-1 size-4 shrink-0 rounded-md sm:hidden', r.fill)} />
              <div>
                <p className="font-semibold">{r.name} <span className="font-normal text-ink-3">{percent(r.bps)}</span></p>
                <p className="text-[15px] text-ink-2">{r.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </figure>
  )
}

const TRADES = [10, 100, 1000, 10_000]

/** The whole way of a trade, to play with: how much is traded, and what a creator does with the part of the game. */
export function MoneyFlow({ fees }: { fees: Fees }) {
  const [trade, setTrade] = useState(100)
  const [split, setSplit] = useState<Treasury['fees']>({ prizes: 40, events: 20, build: 30, burn: 10 })
  return (
    <div>
      <div role="group" aria-label="Size of the trade" className="mb-5 flex flex-wrap gap-2">
        {TRADES.map((t) => (
          <button key={t} type="button" aria-pressed={trade === t} onClick={() => setTrade(t)}
            className={cx('num h-11 rounded-control px-4.5 text-[15px] font-semibold transition active:scale-[0.98]', trade === t ? 'bg-ink text-bg' : 'bg-surface text-ink-2 hover:text-ink')}>{whole(t)}</button>
        ))}
      </div>
      <FeeBar fees={fees} trade={trade} />
      <div className="mt-10 rounded-[36px] bg-surface p-5 sm:p-10">
        <h3 className="max-w-2xl text-2xl sm:text-[28px]">Now you are the creator. What should your {cents((trade * fees.treasuryBps) / 10_000)} do?</h3>
        <p className="mb-7 mt-2 max-w-2xl text-ink-2">Drag the dividers. A new game saves everything for events until its creator changes it, and a change only counts for new money.</p>
        <SplitBar label="What the treasury does with its part" parts={split} onChange={(next) => setSplit(next)} column={`of a ${whole(trade)} trade`} amount={(p) => cents(ofTrades(p, trade, fees.treasuryBps))} />
        <p role="status" className="mt-6 border-t border-line pt-5 text-[17px] text-ink-2">{describeSplit(split, 'fees')}</p>
      </div>
    </div>
  )
}
