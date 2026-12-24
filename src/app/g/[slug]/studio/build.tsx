'use client'

import { useEffect, useRef } from 'react'
import { How } from '@/components/direct/how'
import { LiveVersion, Ready } from '@/components/direct/live'
import { Plan } from '@/components/direct/plan'
import { Say } from '@/components/direct/say'
import { usePlan } from '@/components/direct/use-plan'
import { PayoutsPaused } from '@/components/game/bits'
import { Button } from '@/components/ui'
import { TextButton } from '@/components/rules/fields'
import { ruleLine } from '@/components/rules/chapters'
import { sumOf, money } from '@/components/direct/words'
import type { Plan as Hand } from '@/components/direct/use-plan'
import type { PlanView } from '@/lib/plan-view'
import type { GameDetail } from '@/lib/types'
import { useStudio, Waiting } from './frame'

const BUILD_RULES = 'Build the rules that still wait, exactly as they are written in the rulebook.'
/** Rules in the creator's own words work once the AI has built them. That comes with the next version, or right away for a sum. */
export function WaitingRules({ game, plan, view }: { game: GameDetail; plan: Hand; view: PlanView }) {
  const waits = game.economy.rules.filter((r) => r.on && game.waitingRules.includes(r.id)), one = waits.length === 1
  if (!waits.length || view.rows.some((r) => r.text === BUILD_RULES)) return null
  return (
    <section className="mt-7 px-1 sm:px-8">
      <h2 className="text-xl">{one ? 'One rule waits' : `${waits.length} rules wait`} for the AI</h2>
      <ul className="num mt-2 space-y-1.5 text-ink-2">{waits.slice(0, 3).map((r) => <li key={r.id} className="[overflow-wrap:anywhere]">{ruleLine(r, { symbol: game.symbol, economy: game.economy, moments: game.moments })}</li>)}</ul>
      <p className="mt-2 text-[15px] text-ink-2">{one ? 'It comes with the next version by itself.' : 'They come with the next version by themselves.'}</p>
      <TextButton disabled={plan.busy} onClick={() => void plan.run({ do: 'add', text: BUILD_RULES, next: true })}>Build {one ? 'it' : 'them'} next, for at most {money(sumOf(view, {}).most)}</TextButton>
    </section>
  )
}

/** The first page of the studio: one box, the plan, and how it gets built. */
export function Build() {
  const { game, changed, base } = useStudio(), plan = usePlan(game.mint), { view } = plan
  // The plan is asked for more often than the game, so it hears of a new version first.
  const live = view?.live, seen = useRef(live)
  useEffect(() => { if (seen.current !== undefined && live !== seen.current) changed(); seen.current = live }, [live, changed])
  if (!view) return plan.error ? <section className="rounded-card bg-surface p-6 sm:p-8"><p className="text-down">Your plan did not load. {plan.error.message}</p><Button className="mt-4" onClick={() => void plan.refresh()}>Try again</Button></section> : <Waiting />
  return (
    <>
      <PayoutsPaused on={game.payoutsPaused} className="mb-6" />
      <Ready view={view} base={base} />
      <div className="grid items-start gap-x-10 gap-y-9 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-9">
          <Say game={game} plan={plan} view={view} />
          <div>
            <Plan plan={plan} view={view} base={base} />
            <WaitingRules game={game} plan={plan} view={view} />
          </div>
        </div>
        <aside aria-label="How it gets built and what is live" className="flex min-w-0 flex-col gap-9 max-xl:px-1 xl:flex-col-reverse">
          <How game={game} plan={plan} view={view} />
          <LiveVersion game={game} base={base} />
        </aside>
      </div>
    </>
  )
}
