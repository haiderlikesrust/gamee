'use client'

import { useEffect, useRef, useState } from 'react'
import { Button, cx } from '@/components/ui'
import { usd } from '@/lib/client'
import { PAY_HOURS, paidAtOnce, payHours, type PayHours } from '@/lib/limits'
import { COIN_RULES_A_DAY, COIN_RUN_SECONDS, describeRule } from '@/lib/rules'
import type { Rule, Then, Treasury, When } from '@/lib/types'
import { aboutSaid, notTaken } from './chapters'
import { dryPrizes } from './earn-ways'
import { asItRuns, useDesk, waysNow, worth } from './context'
import { Example, Examples, Part } from './entry'
import { Choice, NumberField, Slider, TextButton } from './fields'
import { drop, load, ruleKey } from './draft'
import { newRuleId } from './ids'
import { paidWhen } from './lengths'
import { RuleLine } from './rule-line'
import { ruleStatus, withLimit } from './rule-parts'
import { ThenPicker, WhenPicker } from './rule-pickers'
import { RuleRow } from './rule-row'
import { halfToPrizes } from '@/lib/split'

export const MOST_RULES = 20
/** With more rules than this, only the one that is open has its parts. */
const MANY = 4

export function Rules() {
  const desk = useDesk(), { book: { economy: e }, change, game, terms, goTo, row, openRow, plugins } = desk
  const [text, setText] = useState('')
  // Written into the box of the page "Build", which has found out that it is a rule.
  const mint = game.live?.mint
  useEffect(() => {
    const said = mint && load(ruleKey(mint))
    if (typeof said !== 'string') return
    drop(ruleKey(mint!)); setText(said.slice(0, 300))
    // The numbers and the first question stand above it.
    setTimeout(() => document.getElementById('chapter-rules')?.scrollIntoView({ block: 'start' }), 250)
  }, [mint])
  const [fresh, setFresh] = useState<string | null>(null)
  const full = e.rules.length >= MOST_RULES
  const set = (rules: Rule[]) => change({ rules })
  // The newest one comes first, right under the line it was written in.
  const add = (r: Rule) => { set([r, ...e.rules]); setFresh(r.id); openRow(r.id) }
  const ways = waysNow(desk)
  const states = e.rules.map((r) => ruleStatus(r, game, !!plugins['collector-crypt'], true, undefined, ways).is)
  const [works, waits] = [states.filter((s) => s === 'works').length, states.filter((s) => s === 'waits').length]
  const countLine = [`${e.rules.length} rules.`, ...(works ? [`${works} ${works === 1 ? 'works' : 'work'} ${game.live ? 'already' : 'from the first run'}.`] : []), ...(waits ? [`${waits} ${waits === 1 ? 'waits' : 'wait'} for the AI.`] : [])].join(' ')
  const said = notTaken(game.said, e.rules)
  const paysCoins = e.rules.some((r) => r.then.some((t) => t.do === 'coins'))

  if (!game.template && !game.live) return <p className="text-[17px] text-ink-2">Describe your game first. Then the rules know what can happen in it.</p>
  return (
    <>
      {full ? <p className="rounded-[18px] bg-sunken px-5 py-4 dark:bg-line/50">{MOST_RULES} rules is the most a game can have. Remove one to write another.</p> : (
        <>
          <RuleLine text={text} onText={setText} onAdd={add} />
          <FromParts onAdd={add} />
        </>
      )}

      {said.length > 0 && !full && (
        <div className="mt-6">
          <Examples title={`From your description. ${said.length === 1 ? 'It counts' : 'They count'} once you add ${said.length === 1 ? 'it' : 'them'}.`}>{said.map((r) => <Example key={r.id} name={describeRule(r, terms)} text={aboutSaid(r, game.notes)} onTake={() => add({ ...r, id: newRuleId() })} />)}</Examples>
        </div>
      )}

      {e.rules.length ? (
        <>
        {e.rules.length > MANY && <p className="num mt-6 text-[15px] text-ink-2">{countLine}</p>}
        <ul aria-label="Your rules" className={cx('space-y-2', e.rules.length > MANY ? 'mt-3' : 'mt-6')}>
          {e.rules.map((r) => (
            <RuleRow key={r.id} rule={r} fresh={fresh === r.id} brief={e.rules.length > MANY && row !== r.id} onChange={(next) => set(e.rules.map((x) => (x.id === r.id ? next : x)))} onRemove={() => set(e.rules.filter((x) => x.id !== r.id))}
              onCopy={full ? undefined : () => { const copy = { ...structuredClone(r), id: newRuleId() }; set(e.rules.flatMap((x) => (x.id === r.id ? [x, copy] : [x]))); setFresh(copy.id); openRow(copy.id) }} />
          ))}
        </ul>
        </>
      ) : (
        <div className="mt-6">
          <Examples title="Or take one of these">
            {examples(game.moments).map((r) => <Example key={r.id} name={describeRule(r, terms)} text="Works from the first run." onTake={() => add({ ...r, id: newRuleId() })} />)}
            <Example name="When somebody finds a hidden door, the lights go out for ten seconds." text="Your own idea. The AI builds it into the game." onTake={() => setText('When somebody finds a hidden door, the lights go out for ten seconds')} />
          </Examples>
        </div>
      )}

      {paysCoins && <RulePay />}
      {!paysCoins && e.rules.length > 0 && <p className="mt-6 text-[15px] text-ink-3">Rules can use your tiers and groups too. <TextButton className="ml-0! inline! min-h-0! px-0! font-semibold" onClick={() => goTo('players')}>Go to Players</TextButton></p>}
    </>
  )
}

/** Two that work in every game, with a moment of this one. */
function examples(moments: { key: string }[]): Rule[] {
  const [first] = moments
  return [
    { id: 'one', on: true, when: first ? { on: 'moment', key: first.key, nth: 1 } : { on: 'score', points: 1000 }, who: {}, then: [{ do: 'score', times: 2, seconds: 10 }], limit: { times: 3, per: 'run' } },
    { id: 'two', on: true, when: { on: 'streak', days: 3 }, who: {}, then: [{ do: 'badge', name: 'Regular' }], limit: { times: 1, per: 'ever' } },
  ]
}

/** For everybody who would rather tap than write: first the moment, then what happens. */
function FromParts({ onAdd }: { onAdd: (r: Rule) => void }) {
  const button = useRef<HTMLButtonElement>(null)
  const [step, setStep] = useState<'when' | 'then' | null>(null)
  const [parts, setParts] = useState<{ when?: When; then?: Then }>({})
  // A picker reports and closes in the same moment, so what it reported is read from here.
  const now = useRef(parts)
  const put = (next: { when?: When; then?: Then }) => { now.current = next; setParts(next) }
  const stop = () => { setStep(null); put({}) }
  const { when, then } = parts
  return (
    <div>
      <TextButton ref={button} onClick={() => setStep('when')}>Put it together from parts</TextButton>
      {step === 'when' && <WhenPicker key="when" title="First, when does it happen?" anchor={button.current} value={when} onChange={(w) => put({ when: w })} onClose={() => { const w = now.current.when; if (w && (w.on !== 'words' || w.text.trim().length > 3)) setStep('then'); else stop() }} />}
      {step === 'then' && when && (
        <ThenPicker key="then" title="And what happens then?" anchor={button.current} value={then} when={when} onChange={(t) => put({ when, then: t })}
          onClose={() => { const t = now.current.then; if (t) onAdd(withLimit({ id: newRuleId(), on: true, when, who: {}, then: [t], limit: { times: 1, per: 'run' } })); stop() }} />
      )}
    </div>
  )
}

/** The honest limit of everything rules can pay. */
function RulePay() {
  const desk = useDesk(), { book: { economy: e }, change, game, problem, checked } = desk
  const t = e.treasury
  const set = (next: Partial<Treasury['rulePay']>) => change({ treasury: { ...t, rulePay: { ...t.rulePay, ...next } } })
  const pot = game.live?.treasury.pots.prizes.usd ?? 0
  const holds = pot >= 1 ? pot : 100
  const dry = dryPrizes(asItRuns(desk), game.live, 'these rules have nothing to pay with')
  const hours = payHours(t.rulePay)
  return (
    <Part title="What your rules may pay" text="Coins come from the prize pot, so there is a limit for all rules together. If players earn more than that, everybody gets the same part.">
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
        <div>
          <p className="num text-sm font-semibold">{t.rulePay.share ? `${t.rulePay.share}% of the prize pot a day` : 'Nothing at all'}</p>
          <Slider aria-label="Most that rules pay a day, as a share of the prize pot" aria-valuetext={`${t.rulePay.share}%`} value={t.rulePay.share} min={0} max={20} step={1} onChange={(share) => set({ share })} />
          <p className="num text-[13px] text-ink-3">{pot >= 1 ? `The prize pot has ${usd(pot)} now, so that is` : 'If the prize pot holds $100, that is'} {usd((holds * t.rulePay.share) / 100)} a day at most{hours < 24 && `, and ${usd((holds * paidAtOnce(t.rulePay)) / 100)} at one time`}.</p>
        </div>
        <NumberField label="Coins a player must hold to be paid" unit={game.symbol} value={t.rulePay.minHold} onChange={(minHold) => set({ minHold })} error={problem('rulePay.minHold')} checked={checked} hint={t.rulePay.minHold > 0 ? worth(t.rulePay.minHold, game.price, usd) : 'Anybody is paid, also many new wallets of one person.'} />
      </div>
      <Choice className="mt-6" label="How often they are paid" value={hours} options={PAY_HOURS.map((h) => ({ id: h as number, name: h === 24 ? 'Once a day' : h === 1 ? 'Every hour' : `${h} hours` }))} onChange={(h) => { const { hours: _old, ...rest } = t.rulePay; change({ treasury: { ...t, rulePay: h === 24 ? rest : { ...rest, hours: h as PayHours } } }) }}
        hint={hours === 24 ? 'When the day is over, at 00:00 UTC. With a shorter time, players see their coins sooner.' : `Paid ${paidWhen(hours)}, counted from 00:00 UTC. Very small amounts wait for the end of the day.`} />
      <p className="num mt-5 text-[15px] text-ink-2">One player gets coins from rules {COIN_RULES_A_DAY} times a day at most. A run has to last {COIN_RUN_SECONDS} seconds before it can pay any.</p>
      {dry && (
        <div role="note" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-down-soft px-5 py-3 text-down">
          {dry}
          <Button size="sm" className="h-10!" onClick={() => change({ treasury: halfToPrizes(t) })}>Give prizes half</Button>
        </div>
      )}
    </Part>
  )
}
