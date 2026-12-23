'use client'

import { useState } from 'react'
import { STEP_TEXT } from '@/components/game/build-steps'
import { CheckIcon } from '@/components/game/icons'
import { Slider } from '@/components/rules/fields'
import { cx } from '@/components/ui'
import { usd } from '@/lib/client'
import { MILESTONES } from '@/lib/types'

/** Rounded the way a person would say it, always up, because these are estimates. */
function roughly(n: number) {
  const step = n >= 1000 ? 100 : n >= 100 ? 10 : 1
  return `$${(Math.ceil(n / step) * step).toLocaleString('en-US')}`
}

/** The build as something to push along: the more is traded, the more of the game exists. */
export function Milestones({ opsBps, haircutBps, targetUsd, starterUsd }: { opsBps: number; haircutBps: number; targetUsd: number; starterUsd: number }) {
  const perDollar = (opsBps / 10_000) * (1 - haircutBps / 10_000)
  const rows = MILESTONES.map((m, i) => {
    const earned = (targetUsd * MILESTONES.slice(0, i + 1).reduce((n, x) => n + x.share, 0)) / 100
    return { ...m, cost: (targetUsd * m.share) / 100, volume: Math.max(0, earned - starterUsd) / perDollar }
  })
  const most = rows.at(-1)!.volume
  const top = Math.ceil(most / 500) * 500
  const [traded, setTraded] = useState(Math.round((rows[2]!.volume * 1.06) / 50) * 50)
  const done = rows.filter((m) => traded >= m.volume).length
  const following = rows[done]
  const paid = rows.slice(0, done).reduce((n, m) => n + m.cost, 0)

  return (
    <div>
      <div className="rounded-[36px] bg-surface p-5 sm:p-10">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <label htmlFor="traded" className="font-display text-2xl font-semibold sm:text-[28px]">When people have traded <span className="num whitespace-nowrap">${traded.toLocaleString('en-US')}</span></label>
          <p className="num text-ink-2">{done === 0 ? 'The starting game is playable.' : <><span className="font-semibold text-ink">{usd(paid)}</span> of {usd(targetUsd)} paid, {done === rows.length ? 'everything is built' : `${done} of ${rows.length} parts`}</>}</p>
        </div>
        <Slider id="traded" value={traded} onChange={setTraded} min={0} max={top} step={50} className="mt-3" aria-valuetext={`$${traded.toLocaleString('en-US')} traded, ${done} of ${rows.length} parts paid for`} />
        <ol className="mt-5">
          {rows.map((m, i) => {
            const on = i < done
            return (
              <li key={m.id} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-start gap-x-4 py-3">
                <span aria-hidden className={cx('mt-0.5 grid size-7 place-items-center rounded-full transition-colors duration-300', on ? 'bg-up-soft text-up' : 'bg-sunken text-transparent dark:bg-line/60')}><CheckIcon className="size-4" /></span>
                <span className={cx('transition-colors duration-300', !on && 'text-ink-2')}>
                  <span className="block font-display text-lg font-semibold leading-snug">{m.name}{m.id === following?.id && <span className="num font-sans text-[15px] font-normal text-ink-3">, {roughly(m.volume - traded)} to go</span>}</span>
                  <span className="block text-[15px] text-ink-2">{STEP_TEXT[m.id]}</span>
                </span>
                <span className="num text-right"><span className="sr-only">Costs </span><span className="font-semibold">{usd(m.cost)}</span><span className="block text-[13px] text-ink-3">at {roughly(m.volume)} traded</span></span>
              </li>
            )
          })}
        </ol>
        <p className="mt-3 flex items-start justify-between gap-x-4 border-t border-line pt-5 font-display text-xl font-semibold">
          <span>The whole game</span>
          <span className="num text-right">{usd(targetUsd)}<span className="block font-sans text-[13px] font-normal text-ink-3">at {roughly(most)} traded</span></span>
        </p>
      </div>
      <p className="mt-5 max-w-3xl px-1 text-[15px] text-ink-3">
        Bought and sold are added up, in dollars. This is an estimate from the {Number((opsBps / 100).toFixed(2))}% building share{haircutBps > 0 && `, minus ${Number((haircutBps / 100).toFixed(1))}% of it for card and top-up fees`}. A creator can send part of the treasury to building too, and then it goes faster. The AI is billed by use, so a part can cost less than planned but never more than the game has.
      </p>
    </div>
  )
}
