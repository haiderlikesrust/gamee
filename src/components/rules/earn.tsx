'use client'

import { useRef, useState, type ReactNode } from 'react'
import { PayoutsPaused } from '@/components/game/bits'
import { spanLine } from '@/components/game/contest-lines'
import { WayIcon } from '@/components/game/earn-here'
import type { Way } from '@/components/game/earn'
import { cx } from '@/components/ui'
import { coins as amount, usd } from '@/lib/client'
import { KEPT_A_DAY, payHours } from '@/lib/limits'
import { LEAST_HOLD } from '@/lib/rooms'
import { blankEconomy, describeRule } from '@/lib/rules'
import type { Loose } from '@/lib/brief'
import type { Rule, When } from '@/lib/types'
import { aboutSaid, notTaken, ruleLine } from './chapters'
import { blankContest, contestLine, MOST_CONTESTS } from './contests'
import { asItRuns, askedNow, stopped, useDesk, waysNow, worth } from './context'
import { earnExample, earnPlan, noNumberYet } from './earn-ways'
import { Example, Examples } from './entry'
import { stillSaid } from './evening'
import { FromAnswers, unpaidRule } from './from-answers'
import { Chevron, NumberField, TextButton } from './fields'
import { PlusIcon } from './icons'
import { newId, newRuleId } from './ids'
import { useLaunchEvents } from './launch-events'
import { LooseLines } from './loose'
import { eventLine, paidWhen } from './lengths'
import { OptionList, Picker, PickerFields } from './picker'
import { MOST_RULES } from './rules'
import { ruleStatus, withLimit } from './rule-parts'
import { WhenPicker } from './rule-pickers'
import { feeShares, newCoinShares, PRIZES_LATER } from '@/lib/prizes'
import { halfToPrizes } from '@/lib/split'

const paysCoins = (r: { then: { do: string }[] }) => r.then.some((t) => t.do === 'coins')

/** The first question of the rulebook, above its chapters: how do players earn this coin? */
export function EarnFirst() {
  const desk = useDesk(), { book, game, change, terms, goTo, openRow, showNew, plugins, startEvent } = desk
  const ways = waysNow(desk)
  const versus = ways.some((w) => w.way === 'versus')
  const { economy: e } = book
  const runs = asItRuns(desk)
  // Listed is what they have set. Whether there is money for it depends on what runs by itself.
  const own = earnPlan(e, game.live, book.events), plan = { ...own, missing: earnPlan(runs, game.live, book.events).missing }
  const launch = useLaunchEvents()
  const rulesFull = e.rules.length >= MOST_RULES
  const said = rulesFull ? [] : notTaken(game.said, e.rules).filter(paysCoins)
  const noNumber = rulesFull ? [] : noNumberYet(game.open ?? [], [...e.rules, ...said])
  // Before the launch the line of the first hours offers these.
  const timed = game.live && e.treasury.contests.length < MOST_CONTESTS ? stillSaid(game.timed, book).contests : []
  const many = said.length + noNumber.length + timed.length
  const ruleButton = useRef<HTMLButtonElement>(null)
  const [writing, setWriting] = useState<{ anchor: HTMLElement | null; /** The words of theirs that it is made from. */ from?: Loose } | null>(null)
  const { loose } = game
  const locked = game.config?.payoutsEnabled === false
  const knows = !!game.template || !!game.live
  const start = blankEconomy().treasury.rulePay
  const ours = e.treasury.rulePay.share === start.share && e.treasury.rulePay.minHold === start.minHold

  const showRule = (id: string) => {
    goTo('rules')
    openRow(id)
    // A row of this chapter does not come into view by itself.
    setTimeout(() => document.getElementById('chapter-rules')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60)
  }
  const startContest = () => {
    const c = blankContest()
    goTo('money')
    change({ treasury: { ...e.treasury, contests: [...e.treasury.contests, c] } })
    showNew(c.id)
  }
  const addRule = (when: When, coins: number, limit: Rule['limit']) => {
    change({ rules: [withLimit({ id: newRuleId(), on: true, when, who: {}, then: [{ do: 'coins', coins }], limit }), ...e.rules] })
    if (writing?.from) loose?.onHeard(writing.from.words)
  }

  const toMatch = () => { goTo('money'); setTimeout(() => document.getElementById('part-match')?.scrollIntoView({ block: 'start' }), 60) }
  const startMatch = () => { change({ treasury: { ...e.treasury, matchPrize: { share: NaN, minHold: LEAST_HOLD } } }); toMatch() }

  const set: { key: string; kind: Way['kind']; text: ReactNode; note?: string; onClick: () => void }[] = [
    ...plan.events.map((c) => ({ key: c.id, kind: 'event' as const, text: c.name, note: `${spanLine(c.startsAt, c.endsAt)}.`, onClick: showEvents })),
    ...plan.launch.map((c) => ({ key: c.id, kind: 'event' as const, text: c.name.trim() || 'An event without a name', note: eventLine(c), onClick: () => { goTo('money'); openRow(c.id) } })),
    ...(plan.match ? [{ key: 'match', kind: 'match' as const, text: 'Winning a match', note: versus ? `The winner gets ${Number.isFinite(plan.match.share) ? `up to ${plan.match.share}% of the prize pot` : 'a part of the prize pot. Say how much'}.` : 'Nobody can play this game against each other now, so this pays nobody.', onClick: toMatch }] : []),
    ...plan.contests.map((c) => ({ key: c.id, kind: 'contest' as const, text: c.name.trim() || 'A contest without a name', note: contestLine(c, game.symbol), onClick: () => { goTo('money'); openRow(c.id) } })),
    ...plan.rules.map((r) => {
      const { is, why } = ruleStatus(r, game, !!plugins['collector-crypt'], true, payHours(e.treasury.rulePay), ways)
      return { key: r.id, kind: 'rule' as const, text: ruleLine(r, terms), note: is === 'works' ? undefined : why, onClick: () => showRule(r.id) }
    }),
  ]
  function showEvents() { goTo('money'); setTimeout(() => document.getElementById('part-events')?.scrollIntoView({ block: 'start' }), 60) }

  return (
    <section aria-labelledby="earn-first" className="mb-4! rounded-card bg-surface px-4 pb-6 pt-6 sm:px-8 sm:pb-8 sm:pt-8">
      <h2 id="earn-first" className="text-[28px] leading-tight sm:text-4xl">How can players earn {game.symbol}?</h2>
      <p className="mt-2 max-w-[62ch] text-pretty text-[17px] leading-relaxed text-ink-2">There are {versus ? 'four' : 'three'} ways. What they pay comes from trading fees and the shop of your game, never from your wallet.</p>

      {many > 0 && (
        <div className="mt-6">
          <Examples title={`From your description. ${many === 1 ? 'It counts' : 'They count'} once you add ${many === 1 ? 'it' : 'them'}.`}>
            {timed.map((c) => <Example key={c.id} name={c.name} text={contestLine(c, game.symbol)} onTake={() => { const mine = { ...c, id: newId() }; goTo('money'); change({ treasury: { ...e.treasury, contests: [...e.treasury.contests, mine] } }); showNew(mine.id) }} />)}
            {said.map((r) => <Example key={r.id} name={describeRule(r, terms)} text={aboutSaid(r, game.notes)} onTake={() => change({ rules: [{ ...r, id: newRuleId() }, ...e.rules] })} />)}
            {noNumber.map((m) => <Example key={m.key} name={describeRule(unpaidRule(m), terms).replace(/\bNaN\b/g, '...')} text="You say how many coins." onTake={() => { const r = unpaidRule(m); change({ rules: [r, ...e.rules] }); showRule(r.id) }} />)}
          </Examples>
        </div>
      )}

      {loose && <LooseLines className="mt-6 border-y border-line" lines={loose.lines} start={loose.start} onNothing={loose.onHeard} full={`${MOST_RULES} rules is the most a game can have.`}
        onMake={rulesFull ? null : (from, anchor) => { loose.onStarted(); setWriting({ from, anchor }) }} />}

      <FromAnswers />

      {set.length > 0 && (
        <ul aria-label="What you have set" className="mt-6 divide-y divide-line border-y border-line">
          {set.map((s) => (
            <li key={s.key}>
              <button type="button" onClick={s.onClick} className="group flex min-h-14 w-full items-center gap-3.5 py-3 text-left">
                <WayIcon kind={s.kind} className="size-9 rounded-[12px]" />
                <span className="num min-w-0 flex-1 leading-snug"><span className="font-semibold [overflow-wrap:anywhere] group-hover:underline group-hover:decoration-line group-hover:decoration-2 group-hover:underline-offset-4">{s.text}</span>{s.note && <span className="mt-0.5 block text-[15px] text-ink-2">{s.note}</span>}</span>
                <Chevron className="size-5 -rotate-90 text-ink-3" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className={cx('mt-6 grid gap-2', versus ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}>
        <Start kind="contest" name={plan.contests.length ? 'Another contest' : 'A contest'} text="The best scores of a round win a part of the prize pot. A round lasts from 10 minutes to 4 weeks." onClick={startContest} off={plan.contests.length >= MOST_CONTESTS ? `${MOST_CONTESTS} contests is the most a game can have.` : undefined} />
        <Start kind="event" name={plan.events.length + plan.launch.length ? 'Another event' : 'An event'} text={game.live ? 'A contest at a time you choose, with a prize of its own.' : 'A contest at a time you choose, like an hour after the launch, with a prize of its own.'} onClick={game.live ? startEvent : () => launch.add()} off={locked && !game.live ? 'Payouts are switched off on this site right now, so there is no prize to plan with.' : game.live ? undefined : launch.full ?? undefined} />
        <Start ref={ruleButton} kind="rule" name={plan.rules.length ? 'Another rule' : 'A rule'} text="You say for what, and how many coins it gives." onClick={() => setWriting({ anchor: ruleButton.current })} off={!knows ? 'It gives coins for something in the game, so describe your game first.' : rulesFull ? `${MOST_RULES} rules is the most a game can have.` : undefined} />
        {versus && <Start kind="match" name="Winning a match" text="Whoever wins against the others gets a part of the prize pot." onClick={startMatch} off={plan.match ? 'You have it already. It stands in the chapter Money.' : undefined} />}
      </div>
      {writing && <NewCoinRule {...writing} onAdd={addRule} onClose={() => setWriting(null)} />}

      <div aria-live="polite" className="mt-5">
        {locked && <p className="mb-2 font-medium">Payouts are switched off on this site right now. What comes in for players is saved until they are on.</p>}
        {/* The studio says it above everything else. */}
        {!game.live && game.config && <PayoutsPaused on={game.config.payoutsEnabled && game.config.paused.payouts} className="mb-4" />}
        {plan.missing === 'money' ? (
          <p role="note" className="flex flex-wrap items-center gap-x-4 rounded-[18px] bg-down-soft px-5 py-2.5 text-down">
            Nothing goes to prizes yet, so nobody can earn anything.
            <TextButton className="text-down! decoration-current!" onClick={() => change({ treasury: halfToPrizes(e.treasury) })}>Give prizes half</TextButton>
          </p>
        ) : plan.missing === 'savings' ? (
          <p role="note" className="flex flex-wrap items-center gap-x-4 rounded-[18px] bg-down-soft px-5 py-2.5 text-down">
            Nothing is saved for events, so what you planned has no prize.
            <TextButton className="text-down! decoration-current!" onClick={() => goTo('money')}>Change the split</TextButton>
          </p>
        ) : plan.missing === 'limit' ? (
          <p role="note" className="flex flex-wrap items-center gap-x-4 rounded-[18px] bg-down-soft px-5 py-2.5 text-down">
            Your rules may pay 0% of the prize pot a day, so they pay nothing.
            <TextButton className="text-down! decoration-current!" onClick={() => showRule(plan.rules[0]!.id)}>Change that</TextButton>
          </p>
        ) : own.missing === 'way' && !plan.missing ? (
          <p className="max-w-[70ch] text-pretty font-semibold">{askedNow(desk).length ? <>From your description: {askedNow(desk).map((c) => contestLine(c, game.symbol)).join(' ')} You can add more ways here.</> : 'Nothing to do here if you like: until you decide, the best players of every day win a part of the prize pot by themselves.'}</p>
        ) : plan.missing === 'way' && (
          <p className="font-semibold">Nobody can earn {game.symbol} yet. {game.live ? 'Your game stays free to play, and players see that there is nothing to earn.' : 'You can launch anyway and decide later.'}</p>
        )}
        {plan.rules.length > 0 && e.treasury.rulePay.share > 0 && (
          // Nobody typed these two, so they are said here, next to the rule they belong to.
          <p className={cx('num mb-3 max-w-[70ch] text-pretty text-[15px]', plan.missing && 'mt-3')}>
            All coin rules together pay {e.treasury.rulePay.share}% of the prize pot a day at most. {e.treasury.rulePay.minHold > 0 ? <>To be paid, a player has to hold {amount(e.treasury.rulePay.minHold)} {game.symbol} ({worth(e.treasury.rulePay.minHold, game.price, usd)}).</> : 'A player does not have to hold any coins to be paid.'}{ours && ' These are our starting numbers.'} <TextButton className="ml-0! mr-0! inline! min-h-0! px-0!" onClick={() => showRule(plan.rules[0]!.id)}>Change them</TextButton>
          </p>
        )}
        <p className={cx('num max-w-[70ch] text-pretty text-[15px] text-ink-2', plan.missing && 'mt-2')}>{(!game.live || !game.live.prizes.open) && `${PRIZES_LATER} What you set here waits until then. `}{game.live?.origin === 'registered' ? 'The trading fees of this coin go to your wallet, so the prizes come from what you send to the treasury.' : <>{earnExample(runs, game.live ? feeShares(game.live.fees, game.config) : newCoinShares(game.config))} Without trading there is nothing to pay out.</>} <TextButton className="ml-0! mr-0! inline! min-h-0! px-0!" onClick={() => goTo('money')}>Change the split</TextButton></p>
      </div>
    </section>
  )
}

/** One way, one press. Nothing is filled in by it. */
function Start({ ref, kind, name, text, off, onClick }: { ref?: React.Ref<HTMLButtonElement>; kind: Way['kind']; name: string; text: string; /** Said instead, when it cannot be started. */ off?: string; onClick: () => void }) {
  const inside = (
    <>
      <span className="flex w-full items-center gap-2.5"><WayIcon kind={kind} className="size-8" /><span className="min-w-0 flex-1 text-lg font-semibold leading-tight">{name}</span>{!off && <PlusIcon className="size-5 text-ink-3 transition group-hover:text-ink" />}</span>
      <span className="mt-2 block text-[15px] leading-snug text-ink-2">{off ?? text}</span>
    </>
  )
  const box = 'flex flex-col items-start rounded-[20px] px-4 py-4 text-left'
  return off ? <div className={cx(box, 'outline-2 -outline-offset-2 outline-line')}>{inside}</div>
    : <button ref={ref} type="button" onClick={onClick} className={cx(box, 'group bg-sunken transition hover:bg-line/80 active:scale-[0.99] dark:bg-line/50 dark:hover:bg-line')}>{inside}</button>
}

const OFTEN: { id: string; name: string; limit: Rule['limit'] }[] = [
  { id: 'most', name: `${KEPT_A_DAY} times a day, that is the most`, limit: { times: KEPT_A_DAY, per: 'day' } }, { id: 'day', name: 'Once a day', limit: { times: 1, per: 'day' } },
  { id: 'hour', name: 'Once an hour', limit: { times: 1, per: 'hour' } }, { id: 'ever', name: 'Only once', limit: { times: 1, per: 'ever' } },
]
const inShort = (s: string) => (s.length > 60 ? `${s.slice(0, 57).replace(/\s+\S*$/, '')}...` : s)

/**
 * First for what, then how many. Both start empty, and without a number there is no rule. from: words of theirs that
 * nothing came from. Then the number in them is filled in, and how often is asked as well, because they may have meant every time.
 */
function NewCoinRule({ anchor, from, onAdd, onClose }: { anchor: HTMLElement | null; from?: Loose; onAdd: (when: When, coins: number, limit: Rule['limit']) => void; onClose: () => void }) {
  const { game, book: { economy: e } } = useDesk()
  const [when, setWhen] = useState<When>()
  const [step, setStep] = useState<'when' | 'coins' | 'often'>('when')
  const [coins, setCoins] = useState(from?.coins ?? NaN)
  const [checked, setChecked] = useState(false)
  // A picker reports and closes in the same moment, so what it reported is read from here.
  const now = useRef<When>(undefined)
  const good = Number.isInteger(coins) && coins >= 1
  if (step === 'when') return <WhenPicker key="when" coins title={from ? `“${inShort(from.words)}”: what is it for?` : 'What do they get coins for?'} anchor={anchor} value={when} onChange={(w) => { now.current = w; setWhen(w) }} onClose={() => { const w = now.current; if (w && (w.on !== 'words' || w.text.trim().length > 3)) setStep('coins'); else onClose() }} />
  if (step === 'often') return (
    <Picker key="often" title="How often can one player get it?" anchor={anchor} onClose={onClose} width={360}>
      <div className="pt-2"><OptionList label="How often can one player get it?" options={OFTEN.map((o) => ({ ...o, group: '' }))} value={null} onPick={(id) => { onAdd(now.current!, coins, OFTEN.find((o) => o.id === id)!.limit); onClose() }} /></div>
    </Picker>
  )
  return (
    <Picker key="coins" title={`How many ${game.symbol} does a player get?`} anchor={anchor} onClose={onClose} width={360}>
      <PickerFields onDone={() => { if (!good) return setChecked(true); if (from) return setStep('often'); onAdd(now.current!, coins, { times: 1, per: 'day' }); onClose() }}>
        <NumberField label="Coins, at most" unit={game.symbol} value={coins} onChange={setCoins} error={good ? undefined : 'Enter a whole number of coins, 1 or more.'} checked={checked} hint={`${Number.isFinite(coins) ? `${worth(coins, game.price, usd)}. ` : ''}Paid from the prize pot ${paidWhen(payHours(e.treasury.rulePay), stopped(game))}.`} />
      </PickerFields>
    </Picker>
  )
}
