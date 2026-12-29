'use client'

import { useState } from 'react'
import { describeSplit } from '@/lib/rules'
import type { PublicConfig, Treasury } from '@/lib/types'
import { newCoinShares, percentOf as percent } from '@/lib/prizes'
import { ofTrades } from '@/lib/split'
import { SplitBar } from './rules/split-bar'
import { cx } from './ui'

// Where the money of a trade goes, drawn to scale: the thin slice on the first bar is the fee, and
// the second bar is that slice enlarged. Every number comes from what pump.fun has set for new coins.

type Fees = PublicConfig['fees']
const cents = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const whole = (n: number) => `$${n.toLocaleString('en-US')}`

/** Yellow is the part that turns into the game's coin. Building has the colour it has in every treasury. */
function partsOf(fees: Fees, open: boolean) {
  const s = newCoinShares({ fees }, open)
  return [
    { id: 'treasury', bps: s.treasury, name: 'The game’s treasury', text: 'The creator decides what it does.', fill: 'bg-coin text-coin-ink' },
    { id: 'ops', bps: s.build, name: 'Building and fixing', text: 'Pays the AI that makes this game and repairs it.', fill: 'bg-pot-build text-white' },
    { id: 'pump', bps: s.others, name: 'pump.fun', text: 'The coin launches and trades there. Its fee is its own.', fill: 'bg-line text-ink' },
  ].filter((p) => p.bps > 0)
}

/** open: the first version is built, so the treasury gets its part. */
export function FeeBar({ fees, trade = 100, open = true }: { fees: Fees; trade?: number; open?: boolean }) {
  const fee = (trade * fees.curve.totalBps) / 10_000
  const share = fees.curve.totalBps / 100
  const parts = partsOf(fees, open)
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
            <div key={r.id} style={{ flexGrow: r.bps }} className={cx('flex min-w-0 basis-0 items-center overflow-hidden rounded-md px-1.5 font-display text-[13px] font-semibold sm:px-3 sm:text-xl lg:px-5 lg:text-3xl', r.fill, i === 0 && 'rounded-bl-[24px]', i === parts.length - 1 && 'rounded-br-[24px]')}>{cents((trade * r.bps) / 10_000)}</div>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:gap-6">
          {parts.map((r) => (
            <div key={r.id} className="flex min-w-0 flex-1 gap-3 sm:px-1">
              <span className={cx('mt-1 size-4 shrink-0 rounded-md', r.fill)} />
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

const TRADES = [100, 1000, 10_000, 100_000]

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={cx('num h-11 rounded-control px-4.5 text-[15px] font-semibold transition active:scale-[0.98]', on ? 'bg-ink text-bg' : 'bg-surface text-ink-2 hover:text-ink')}>{children}</button>
}

/** The whole way of a trade, to play with: how much is traded, and what a creator does with the part of the game. */
export function MoneyFlow({ fees }: { fees: Fees }) {
  const [trade, setTrade] = useState(1000), [open, setOpen] = useState(false)
  const { treasury } = newCoinShares({ fees })
  const [split, setSplit] = useState<Treasury['fees']>({ prizes: 50, events: 0, build: 0, burn: 50 })
  return (
    <div>
      <div className="mb-5 flex flex-wrap justify-between gap-x-8 gap-y-3">
        <div role="group" aria-label="Size of the trade" className="flex flex-wrap gap-2">
          {TRADES.map((t) => <Choice key={t} on={trade === t} onClick={() => setTrade(t)}>{whole(t)}</Choice>)}
        </div>
        <div role="group" aria-label="How far the game is" className="flex flex-wrap gap-2">
          <Choice on={!open} onClick={() => setOpen(false)}>Before the first version</Choice>
          <Choice on={open} onClick={() => setOpen(true)}>After it</Choice>
        </div>
      </div>
      <FeeBar fees={fees} trade={trade} open={open} />
      <p className="num mt-6 max-w-3xl px-1 text-ink-2">{open ? `The AI has built the first version, so the game’s ${percent(fees.curve.creatorBps)} is divided: one part for the AI, one for the treasury. From here on players can win.` : `Until the AI has built the first version of the game, all of the game’s ${percent(fees.curve.creatorBps)} pays the AI. Nobody can win anything yet.`}</p>
      <div className="mt-10 rounded-[36px] bg-surface p-5 sm:p-10">
        <h3 className="max-w-2xl text-2xl sm:text-[28px]">Now you are the creator. What should your {cents((trade * treasury) / 10_000)} do?</h3>
        <p className="mb-7 mt-2 max-w-2xl text-ink-2">This is the treasury’s part, after the first version is built. Drag the dividers. Until its creator changes it, half goes to prizes and half to buybacks. A change only counts for new money.</p>
        <SplitBar label="What the treasury does with its part" parts={split} onChange={(next) => setSplit(next)} column={`of a ${whole(trade)} trade`} amount={(p) => cents(ofTrades(p, trade, treasury))} />
        <p role="status" className="mt-6 border-t border-line pt-5 text-[17px] text-ink-2">{describeSplit(split, 'fees')}</p>
      </div>
    </div>
  )
}
