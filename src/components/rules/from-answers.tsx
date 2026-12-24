'use client'

import { WayIcon } from '@/components/game/earn-here'
import type { Offer } from '@/lib/brief'
import { describeRule } from '@/lib/rules'
import { lengthOf } from '@/lib/limits'
import { launchCupSchema, type LaunchCup, type Rule } from '@/lib/types'
import { aboutSaid, notTaken } from './chapters'
import { contestLine, MOST_CONTESTS, offeredContest } from './contests'
import { useDesk } from './context'
import { Example, Examples } from './entry'
import { newId, newRuleId } from './ids'
import { launchEventLine, useLaunchEvents } from './launch-events'
import { MOST_RULES } from './rules'
import { withLimit } from './rule-parts'

/** The number of coins is empty until the creator types it. */
export const unpaidRule = (o: { key: string }): Rule =>
  withLimit({ id: newRuleId(), on: true, when: { on: 'moment', key: o.key, nth: 1 }, who: {}, then: [{ do: 'coins', coins: NaN }], limit: { times: 1, per: 'day' } })

/** Null when it does not fit into the limits any more. */
const eventFor = ({ kind: _, ...o }: Extract<Offer, { kind: 'event' }>): LaunchCup | null => launchCupSchema.safeParse(o).data ?? null

/** What the creator said about coins when the AI asked. It is offered like the rules from the description, and does nothing until it is added. */
export function FromAnswers() {
  const { game, book, change, terms, goTo, openRow } = useDesk()
  const { economy: e } = book
  const { offers, rules } = game.answers ?? { offers: [], rules: [] }
  const { contests } = e.treasury
  const { events, add, full } = useLaunchEvents()
  // What the description says with a time is offered on the line of the first hours already.
  const { timed } = game
  const open = offers.filter((o) => (o.kind === 'contest'
    ? contests.length < MOST_CONTESTS && ![...contests, ...(timed?.contests ?? [])].some((c) => lengthOf(c) === lengthOf(o))
    : o.kind === 'event'
    ? !game.live && !full && game.config?.payoutsEnabled !== false && !!eventFor(o) && ![...events, ...(timed?.events ?? [])].some((x) => x.after === o.after)
    : e.rules.length < MOST_RULES && !game.open?.some((m) => m.key === o.key) && game.moments.some((m) => m.key === o.key) && !e.rules.some((r) => r.when.on === 'moment' && r.when.key === o.key && r.then.some((t) => t.do === 'coins'))))
  const written = e.rules.length < MOST_RULES ? notTaken(rules, e.rules, game.said) : []
  if (!open.length && !written.length) return null

  // Its amount is empty, so it opens where that is typed.
  const show = (id: string) => {
    goTo('rules')
    openRow(id)
    setTimeout(() => document.getElementById('chapter-rules')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60)
  }
  const many = open.length + written.length > 1
  return (
    <div className="mt-6">
      <Examples title={`From your answers. ${many ? 'They count once you add them.' : 'It counts once you add it.'}`}>
        {open.map((o) => {
          if (o.kind === 'contest') {
            const c = offeredContest(o)
            return <Example key={`contest-${lengthOf(o)}`} name={c.name} text={contestLine(c, game.symbol)} mark={<WayIcon kind="contest" className="size-11 rounded-[14px]" />} onTake={() => change({ treasury: { ...e.treasury, contests: [...contests, { ...c, id: newId() }] } })} />
          }
          if (o.kind === 'event') {
            const cup = eventFor(o)!
            return <Example key={`event-${o.after}`} name={cup.name} text={launchEventLine(cup, game.symbol)} mark={<WayIcon kind="event" className="size-11 rounded-[14px]" />} onTake={() => add(cup)} />
          }
          const r = unpaidRule(o)
          return <Example key={`rule-${o.key}`} name={describeRule(r, terms).replace(/\bNaN\b/g, '...')} text="You say how many coins." mark={<WayIcon kind="rule" className="size-11 rounded-[14px]" />} onTake={() => { change({ rules: [r, ...e.rules] }); show(r.id) }} />
        })}
        {written.map((r) => <Example key={r.id} name={describeRule(r, terms)} text={aboutSaid(r)} mark={<WayIcon kind="rule" className="size-11 rounded-[14px]" />} onTake={() => change({ rules: [{ ...r, id: newRuleId() }, ...e.rules] })} />)}
      </Examples>
    </div>
  )
}
