'use client'

import type { ReactNode } from 'react'
import { cx } from '@/components/ui'
import { coins, parseUnits, sol, usd } from '@/lib/client'
import { buybackRules, buybackWhen, runsByItself } from '@/lib/rules'
import { COIN_SUPPLY, MILESTONES, QUOTE_DECIMALS, type BuybackSaid, type Contest, type PublicConfig } from '@/lib/types'
import { earnPlan, earnSummary } from '@/components/rules/earn-ways'
import { usablePlugins } from '@/components/rules/plugins'
import { meetWords } from '@/components/together/words'
import type { Plays } from '@/lib/match'
import type { Form } from './form'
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
  // The first build runs with whatever is there, see the scheduler.
  return `We add ${money}, so the AI starts on it right after the launch. Trading fees pay for the rest.`
}

function Line({ label, children, sub }: { label: string; children: ReactNode; sub?: boolean }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-4', sub ? 'pl-4 text-sm text-ink-2' : 'text-[15px]')}>
      <dt className={sub ? undefined : 'text-ink-2'}>{label}</dt>
      <dd className={cx('num text-right', !sub && 'font-semibold')}>{children}</dd>
    </div>
  )
}

export function Summary({ form, base, plays, written, buyback, asked, config, children }: { /** As it would be launched now. */ form: Form; /** The creator has written rules of their own. */ written: boolean; /** What the description says about buybacks. */ buyback?: BuybackSaid; /** The contests it asks for. */ asked?: Contest[] | undefined; /** Name of the game it starts from. */ base: string | null; /** How people can play that one together. */ plays: Plays; config: PublicConfig; children: ReactNode }) {
  const buy = parseUnits(form.firstBuy || '0', QUOTE_DECIMALS) ?? 0n
  const cost = BigInt(config.launchCost)
  const real = config.chainMode !== 'demo'
  const packs = !!usablePlugins(form.plugins, config)['collector-crypt']
  const set = form.economy.rules.length
  const { together: way } = form.settings
  const runs = runsByItself(form.economy, form.events.length > 0, buyback, asked), { fees, buybacks } = runs.treasury, own = buybackRules(runs).length > 0
  // Only said when something was chosen, because every other game is for one player.
  const together = config.together && way && way.way !== 'alone' ? meetWords(form.settings, plays) : ''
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
        <Line label="Supply, it never grows">{coins(COIN_SUPPLY)}</Line>
        <Line label="Starts at">{usd(config.startCapUsd)} market cap</Line>
        <Line label="Bonds at">{usd(config.bondCapUsd)} market cap</Line>
        {base && <Line label="Game starts from">{base}</Line>}
        {packs && <Line label="Card packs">On</Line>}
        {together && <Line label="Together">{together}</Line>}
        {written && <Line label="Your rules">{set ? `${set} written` : 'Set'}</Line>}
        <Line label={`Ways to earn ${form.symbol || 'the coin'}`}>{earnSummary(earnPlan(runs, null, form.events)) ?? 'None yet'}</Line>
        {fees.burn > 0 && <Line label="Buybacks">{fees.burn}% of the treasury fees, {buybacks?.length ? buybackWhen(buybacks[0]!, form.symbol || 'coins') : own ? 'by your rule' : 'every hour'}{(buybacks?.length ?? 0) > 1 && ' and more'}</Line>}
        <div className="space-y-1.5 pt-1.5">
          <Line label="Fee on every trade">{pct(config.fees.totalBps)}</Line>
          <Line sub label="Game treasury">{pct(config.fees.treasuryBps)}</Line>
          <Line sub label="Building and fixing">{pct(config.fees.opsBps)}</Line>
          <Line sub label="Meteora">{pct(config.fees.meteoraBps)}</Line>
        </div>
      </dl>
      <p className="mt-4 text-sm text-ink-2">The game is playable from the first minute. {starterText(config)}</p>
      <p className="num mt-2 text-sm text-ink-2">Bonding at {usd(config.bondCapUsd)} means that the coin moves to an open market and the money behind it is locked there for good.</p>

      <dl className="mt-4 space-y-2.5 rounded-[20px] bg-sunken px-4 py-3.5 dark:bg-line/50">
        <Line label="Dev buy">{buy > 0n ? `${sol(buy)} SOL` : 'None'}</Line>
        <Line label="Launch cost">{real ? `about ${sol(cost)} SOL` : 'Free in demo'}</Line>
        {real && <Line label="You pay about">{sol(buy + cost)} SOL</Line>}
      </dl>
      {children}
    </>
  )
}
