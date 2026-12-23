'use client'

import { useConfig, usd } from '@/lib/client'
import { MILESTONES, type MilestoneId } from '@/lib/types'

const PLAIN: Record<MilestoneId, string> = {
  playable: 'Your theme, name and controls on top of the template.',
  core: 'The mechanics you asked for, with a clear way to win and lose.',
  world: 'Levels, props, light and textures that belong to this game.',
  economy: 'The shop, item effects and holder perks, wired to the coin.',
  depth: 'More levels and enemies, a finale, a reason to come back.',
  polish: 'Animation, camera, sound, menus, touch controls, speed.',
  upkeep: 'Kept for bug fixes and the changes the creator asks for.',
}

/** Rounded the way a person would say it, always up, because these are estimates. */
function roughly(n: number) {
  const step = n >= 1000 ? 100 : n >= 100 ? 10 : 1
  return `$${(Math.ceil(n / step) * step).toLocaleString('en-US')}`
}

export function Milestones({ haircutBps }: { haircutBps: number }) {
  const { data } = useConfig()
  if (!data) return <div aria-hidden className="h-[560px] animate-pulse rounded-card bg-sunken" />
  const perDollar = (data.fees.opsBps / 10_000) * (1 - haircutBps / 10_000)
  let before = 0
  const rows = MILESTONES.map((m) => {
    const start = before
    before += m.share
    const earned = (data.targetBudgetUsd * before) / 100
    return { ...m, start, cost: (data.targetBudgetUsd * m.share) / 100, volume: Math.max(0, earned - data.starterBudgetUsd) / perDollar }
  })

  return (
    <>
      <div role="table" aria-label="Build steps, cost and trading needed" className="-my-3">
        <div role="row" className="sr-only md:not-sr-only! md:grid! md:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_80px_150px] md:gap-8 md:pb-1 md:text-sm md:text-ink-3">
          <span role="columnheader">Part of the game</span>
          <span role="columnheader">Share of the budget</span>
          <span role="columnheader" className="text-right">Costs</span>
          <span role="columnheader" className="text-right">Paid for after trades of</span>
        </div>
        {rows.map((m) => (
          <div role="row" key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-8 gap-y-3 py-3.5 md:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_80px_150px]">
            <div role="cell" className="col-span-2 md:col-span-1">
              <p className="font-display text-lg font-semibold">{m.name}</p>
              <p className="text-[15px] text-ink-2">{PLAIN[m.id]}</p>
            </div>
            <div role="cell" className="col-span-2 md:col-span-1">
              <span className="sr-only">{m.share}%</span>
              <div aria-hidden className="relative h-3 rounded-full bg-sunken dark:bg-line/60">
                <div className="absolute inset-y-0 min-w-3 rounded-full bg-coin" style={{ left: `${m.start}%`, width: `${m.share}%` }} />
              </div>
            </div>
            <p role="cell" className="num font-semibold md:text-right"><span className="font-normal text-ink-3 md:hidden">Costs </span>{usd(m.cost)}</p>
            <p role="cell" className="num text-right text-ink-2"><span className="text-ink-3 md:hidden">after trades of </span>{roughly(m.volume)}</p>
          </div>
        ))}
      </div>
      <p className="mt-8 max-w-2xl text-sm text-ink-3">
        Trades are the total bought and sold, in dollars. The estimate counts the {Number((data.fees.opsBps / 100).toFixed(2))}% building share{haircutBps > 0 && ` minus ${Number((haircutBps / 100).toFixed(1))}% of it for card and top-up fees`}. The AI is billed by use, so a part can cost less than planned but never more than the game has.
      </p>
    </>
  )
}

