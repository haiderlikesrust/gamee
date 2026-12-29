'use client'

import type { ReactNode } from 'react'
import { cx } from '@/components/ui'
import { coins, parseUnits, sol, usd } from '@/lib/client'
import { buybackRules, buybackWhen, runsByItself } from '@/lib/rules'
import { partText } from '@/lib/step-text'
import { COIN_SUPPLY, MILESTONES, QUOTE_DECIMALS, stepCost, type BuybackSaid, type Contest, type PublicConfig } from '@/lib/types'
import { newCoinShares, percentOf } from '@/lib/prizes'
import { earnPlan, earnSummary } from '@/components/rules/earn-ways'
import { usablePlugins } from '@/components/rules/plugins'
import { meetWords } from '@/components/together/words'
import type { Plays } from '@/lib/match'
import type { Form } from './form'
import { CoinFace } from './logo'

/** What the starter money pays for, in plain words. What a step costs: stepCost(). */
function starterText(c: PublicConfig): string {
  if (c.starterBudgetUsd <= 0) return 'The first AI build begins once trades have paid for it.'
  let sum = 0
  const covered: string[] = []
  for (const m of MILESTONES) {
    sum += stepCost(c.targetBudgetUsd, c.starterBudgetUsd, m.id)
    if (c.starterBudgetUsd < sum) break
    covered.push(partText(m.id))
  }
  const money = usd(c.starterBudgetUsd)
  // Only so many games a day get it at once, see creditStarter().
  const busy = 'On a day with very many launches it comes as soon as your coin has earned its first fees.'
  if (covered.length) return `We add ${money} to start. It covers: ${covered.join(', ')}. ${busy}`
  // The first build runs with whatever is there, see the scheduler.
  return `We add ${money}, so the AI starts on it soon after the launch. Trading fees pay for the rest. ${busy}`
}

function Line({ label, children, sub }: { label: string; children: ReactNode; sub?: boolean }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-4', sub ? 'pl-4 text-sm text-ink-2' : 'text-[15px]')}>
      <dt className={sub ? undefined : 'text-ink-2'}>{label}</dt>
      <dd className={cx('num text-right', !sub && 'font-semibold')}>{children}</dd>
    </div>
  )
}

export function Summary({ form, base, second, plays, written, buyback, asked, config, children }: { /** As it would be launched now. */ form: Form; /** The creator has written rules of their own. */ written: boolean; /** What the description says about buybacks. */ buyback?: BuybackSaid; /** The contests it asks for. */ asked?: Contest[] | undefined; /** Name of the game it starts from. */ base: string | null; /** The other game of a mix. */ second?: string | null; /** How people can play that one together. */ plays: Plays; config: PublicConfig; children: ReactNode }) {
  const buy = parseUnits(form.firstBuy || '0', QUOTE_DECIMALS) ?? 0n
  const cost = BigInt(config.launch.launchCost), { launch } = config
  const inSol = (cap: number) => `${Math.round(cap).toLocaleString('en-US')} SOL, about ${usd(Math.round((cap * config.solUsd) / 100) * 100)}`
  const first = newCoinShares(config, false), later = newCoinShares(config)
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
        <Line label="Market cap at the start">{inSol(launch.startCapSol)}</Line>
        <Line label="Moves to the open market at">{inSol(launch.fullCapSol)}</Line>
        {base && <Line label="Game starts from">{base}</Line>}
        {second && <Line label="With parts of">{second}</Line>}
        {packs && <Line label="Card packs">On</Line>}
        {together && <Line label="Together">{together}</Line>}
        {written && <Line label="Your rules">{set ? `${set} written` : 'Set'}</Line>}
        <Line label={`Ways to earn ${form.symbol || 'the coin'}`}>{earnSummary(earnPlan(runs, null, form.events)) ?? 'None yet'}</Line>
        {fees.burn > 0 && <Line label="Buybacks">{fees.burn}% of the treasury fees, {buybacks?.length ? buybackWhen(buybacks[0]!, form.symbol || 'coins') : own ? 'by your rule' : 'every hour'}{(buybacks?.length ?? 0) > 1 && ' and more'}</Line>}
        <div className="space-y-1.5 pt-1.5">
          <Line label="Fee on every trade">{percentOf(first.total)}</Line>
          <Line sub label="pump.fun">{percentOf(first.others)}</Line>
          <Line sub label="Your game">{percentOf(first.game)}</Line>
        </div>
      </dl>
      <div className="num mt-4 space-y-2 text-sm text-ink-2">
        <p>The coin launches and trades on pump.fun, which sets the fee. Ploot adds none of its own.</p>
        <p>The starting game is playable from the first minute. {starterText(config)}</p>
        <p>Prizes start when the AI has built the first version of your game. Until then your game’s {percentOf(first.game)} pays the AI. After that, {percentOf(later.build)} pays the AI and {percentOf(later.treasury)} goes to the treasury of your game.</p>
      </div>

      <dl className="mt-4 space-y-2.5 rounded-[20px] bg-sunken px-4 py-3.5 dark:bg-line/50">
        <Line label="Dev buy">{buy > 0n ? `${sol(buy)} SOL` : 'None'}</Line>
        <Line label="Launch cost">{real ? `about ${sol(cost)} SOL` : 'Free in demo'}</Line>
        {real && <Line label="You pay about">{sol(buy + cost)} SOL</Line>}
      </dl>
      {buy > 0n && launch.firstSlotTaxBps > 0 && <p className="num mt-2 px-1 text-sm text-ink-2">In the first second pump.fun takes {percentOf(launch.firstSlotTaxBps)} more. So your dev buy pays {percentOf(launch.fees.totalBps + launch.firstSlotTaxBps)}, which is part of the amount above.</p>}
      {children}
    </>
  )
}
