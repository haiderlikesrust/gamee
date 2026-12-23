'use client'

import type { ReactNode } from 'react'
import { cx } from '@/components/ui'
import { coins, parseUnits, sol, usd } from '@/lib/client'
import { COIN_SUPPLY, MILESTONES, QUOTE_DECIMALS, type PublicConfig } from '@/lib/types'
import { usablePlugins, type Form } from './form'
import { CoinFace } from './logo'

const pct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`

/** What the starter money pays for, in plain words. Milestone costs are shares of the target budget. */
function starterText(c: PublicConfig): string {
  if (c.starterBudgetUsd <= 0) return 'The first AI build begins once trades have paid for it.'
  let sum = 0
  const covered: string[] = []
  for (const m of MILESTONES) {
    sum += (c.targetBudgetUsd * m.share) / 100
    if (c.starterBudgetUsd < sum) break
    covered.push(m.name)
  }
  const money = usd(c.starterBudgetUsd)
  if (covered.length) return `We add ${money} to start. It covers: ${covered.join(', ').toLowerCase()}.`
  return `We add ${money} towards the first AI build, which costs ${usd((c.targetBudgetUsd * MILESTONES[0].share) / 100)}.`
}

function Line({ label, children, sub }: { label: string; children: ReactNode; sub?: boolean }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-4', sub ? 'pl-4 text-sm text-ink-2' : 'text-[15px]')}>
      <dt className={sub ? undefined : 'text-ink-2'}>{label}</dt>
      <dd className={cx('num text-right', !sub && 'font-semibold')}>{children}</dd>
    </div>
  )
}

export function Summary({ form, base, config, children }: { form: Form; /** Name of the game it starts from. */ base: string | null; config: PublicConfig; children: ReactNode }) {
  const buy = parseUnits(form.firstBuy || '0', QUOTE_DECIMALS) ?? 0n
  const cost = BigInt(config.launchCost)
  const real = config.chainMode !== 'demo'
  const spots = usablePlugins(form.plugins, config)['collector-crypt']?.spots.length
  return (
    <>
      <div className="flex items-center gap-4">
        <CoinFace logo={form.logo} className="size-16" />
        <div className="min-w-0">
          <h2 className="line-clamp-2 text-2xl wrap-anywhere">{form.name.trim() || 'Your coin'}</h2>
          <p className="num truncate text-ink-2">{form.symbol ? `$${form.symbol}` : 'No ticker yet'}</p>
        </div>
      </div>

      <dl className="mt-6 space-y-2.5">
        <Line label="Supply, fixed forever">{coins(COIN_SUPPLY)}</Line>
        <Line label="Starts at">{usd(config.startCapUsd)} market cap</Line>
        <Line label="Bonds at">{usd(config.bondCapUsd)} market cap</Line>
        {base && <Line label="Game starts from">{base}</Line>}
        {spots && <Line label="Card packs">{spots} {spots === 1 ? 'spot' : 'spots'}</Line>}
        <div className="space-y-1.5 pt-1.5">
          <Line label="Fee on every trade">{pct(config.fees.totalBps)}</Line>
          <Line sub label="Game treasury">{pct(config.fees.treasuryBps)}</Line>
          <Line sub label="Building and fixing">{pct(config.fees.opsBps)}</Line>
          <Line sub label="Meteora">{pct(config.fees.meteoraBps)}</Line>
        </div>
      </dl>
      <p className="mt-4 text-sm text-ink-2">{starterText(config)} The game is playable from the first minute.</p>

      <dl className="mt-4 space-y-2.5 rounded-[20px] bg-sunken px-4 py-3.5 dark:bg-line/50">
        <Line label="Dev buy">{buy > 0n ? `${sol(buy)} SOL` : 'None'}</Line>
        <Line label="Launch cost">{real ? `about ${sol(cost)} SOL` : 'Free in demo'}</Line>
        {real && <Line label="You pay about">{sol(buy + cost)} SOL</Line>}
      </dl>
      {children}
    </>
  )
}
