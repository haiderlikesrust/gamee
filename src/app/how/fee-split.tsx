'use client'

import { Button, cx } from '@/components/ui'
import { useConfig } from '@/lib/client'
import type { PublicConfig } from '@/lib/types'

// A $100 trade, drawn to scale: the thin slice on the first bar is the fee, and
// the second bar is that same slice enlarged. Every number comes from the config.

const TRADE = 100
const money = (n: number) => `$${n.toFixed(2)}`
const percent = (bps: number) => `${Number((bps / 100).toFixed(2))}%`

function parts(fees: PublicConfig['fees']) {
  return [
    { id: 'treasury', bps: fees.treasuryBps, name: 'Game treasury', text: "Pays the best players in the game's coin.", fill: 'bg-coin text-coin-ink' },
    { id: 'ops', bps: fees.opsBps, name: 'Building and fixing', text: 'Pays the AI that makes this game and repairs it.', fill: 'bg-coin-deep text-coin-ink' },
    { id: 'meteora', bps: fees.meteoraBps, name: 'Meteora', text: 'The exchange the coin trades on.', fill: 'bg-line text-ink' },
  ]
}

export function FeeSplit() {
  const { data, error, refresh } = useConfig()
  if (error && !data) {
    return (
      <div className="rounded-card bg-sunken p-6">
        <p className="text-ink-2">The current fees did not load. {error.message}</p>
        <Button tone="ink" className="mt-4" onClick={() => void refresh()}>Try again</Button>
      </div>
    )
  }
  if (!data) return <div aria-hidden className="h-[420px] animate-pulse rounded-card bg-sunken sm:h-[300px]" />

  const { fees } = data
  const fee = (TRADE * fees.totalBps) / 10_000
  const share = (fees.totalBps / 10_000) * 100
  const rows = parts(fees)

  return (
    <figure>
      <figcaption className="sr-only">
        On a {money(TRADE)} trade the fee is {money(fee)}: {rows.map((r) => `${money((TRADE * r.bps) / 10_000)} to ${r.name}`).join(', ')}.
      </figcaption>
      <div aria-hidden>
        <div className="flex h-16 gap-1">
          <div className="flex min-w-0 flex-1 items-center justify-between rounded-[20px] rounded-r-md bg-surface px-5">
            <span className="font-semibold">A {money(TRADE).replace('.00', '')} trade</span>
            <span className="num hidden text-ink-2 sm:inline">{money(TRADE - fee)} stays in the trade</span>
          </div>
          <div className="rounded-md rounded-r-[14px] bg-coin" style={{ width: `${share}%` }} />
        </div>
        <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="block h-12 w-full"><polygon points={`${100 - share},0 100,0 100,10 0,10`} fill="var(--coin-soft)" /></svg>
        <div className="flex h-24 gap-1">
          {rows.map((r, i) => (
            <div key={r.id} style={{ flexGrow: r.bps }} className={cx('num flex min-w-0 basis-0 items-center rounded-md px-3 font-display text-xl font-semibold sm:px-5 sm:text-3xl', r.fill, i === 0 && 'rounded-bl-[24px]', i === rows.length - 1 && 'rounded-br-[24px]')}>
              {money((TRADE * r.bps) / 10_000)}
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:gap-1">
          {rows.map((r) => (
            <div key={r.id} style={{ flexGrow: r.bps }} className="flex min-w-0 basis-0 gap-3 sm:block sm:px-5">
              <span className={cx('mt-1 size-4 shrink-0 rounded-md sm:hidden', r.fill)} />
              <div>
                <p className="font-semibold">{r.name} <span className="num font-normal text-ink-3">{percent(r.bps)}</span></p>
                <p className="text-[15px] text-ink-2">{r.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </figure>
  )
}
