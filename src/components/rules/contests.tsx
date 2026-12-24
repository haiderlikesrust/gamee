'use client'

import { describeContest } from '@/lib/rules'
import { everyText, isShort, mostShare, mostWinners, SHORT, usualShare } from '@/lib/limits'
import { contestSchema, type Contest } from '@/lib/types'
import { ContestFields } from './contest-fields'
import { ContestTime } from './contest-time'
import { asItRuns, askedNow, useDesk, waysNow } from './context'
import { dryPrizes } from './earn-ways'
import { AddButton, Entry, Example, Examples, Part } from './entry'
import { Stepper, TextButton, TextField } from './fields'
import { PotIcon } from './icons'
import { newId } from './ids'
import { Fixes } from './length'
import { crowdStop } from './lengths'
import { halfToPrizes } from '@/lib/split'

export const MOST_CONTESTS = 4
const make = (c: Partial<Contest> & Pick<Contest, 'name' | 'every' | 'share'>): Contest => contestSchema.parse({ id: newId(), ...c })
const DAY = () => make({ name: 'Best of the day', every: 'day', share: 10 })
const WEEK = () => make({ name: 'Best of the week', every: 'week', share: 30, winners: 3 })
const HALF_HOUR = () => make({ name: 'Best of the half hour', every: 'minute', step: 30, share: 5, winners: 3 })

/** One that came out of the questions about the game: how often and for how many, and how much when they said it. The rest is what our examples start with. */
export const offeredContest = ({ name, every, step, share, winners }: Pick<Contest, 'name' | 'every' | 'step' | 'winners'> & { share?: number }): Contest =>
  make({ name, every, ...(step && { step }), share: Math.min(share ?? usualShare({ every, step }), mostShare({ every, step })), winners: Math.min(winners, mostWinners({ every, step })) })

/** One that the creator starts by hand: no name yet, and no number that they did not type. */
export const blankContest = (every?: Contest['every']): Contest => ({ ...DAY(), id: newId(), name: '', ...(every ? { every } : { every: 'minute', step: NaN }), share: NaN, winners: NaN, minHold: NaN })

const said = (c: Contest, symbol: string, together = false) => describeContest(c, symbol, together).replace(/\bNaN\b/g, '...')
/** Its first sentence: how often, how many, how much. */
export const contestLine = (c: Contest, symbol: string) => `${said(c, symbol).split('. ')[0]}.`

/** "Every 30 minutes" */
const often = (c: Contest) => everyText(c).replace('e', 'E')
/** Not every day or every week. */
const other = (c: Contest) => !!c.step || c.every === 'minute' || c.every === 'hour'

const Cup = ({ c }: { c: Contest }) => <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-pot-prizes text-white" title={often(c)}><PotIcon pot="prizes" className="size-6" /></span>

const sits = (c: Contest) => (other(c) ? 'Rounds' : c.every === 'week' ? 'Weeks' : 'Days')

export function Contests() {
  const desk = useDesk(), { book, change, game, openRow, showNew, problem, checked, row } = desk, asked = askedNow(desk)
  const together = waysNow(desk).length > 0
  const t = book.economy.treasury
  const set = (contests: Contest[]) => change({ treasury: { ...t, contests } })
  const patch = (id: string, next: Partial<Contest>) => set(t.contests.map((c) => (c.id === id ? { ...c, ...next } : c)))
  const add = (c: Contest) => { set([...t.contests, c]); showNew(c.id) }
  const dry = dryPrizes(asItRuns(desk), game.live, 'there is nothing to win')
  // Said inside the contest while it is open. Otherwise here, because no field of a closed one could show it.
  const crowded = t.contests.findLast((c) => crowdStop(c, t.contests.filter((x) => x !== c)))
  return (
    <Part title="Contests" text="The best players win a part of the prize pot, again and again. A round can last from 10 minutes to 4 weeks, and its rules are fixed when it starts.">
      {asked.length > 0 && (
        <div role="status" className="mb-4 rounded-[22px] bg-sunken px-5 py-4 dark:bg-line/50">
          <p className="font-semibold">{asked.length > 1 ? 'Contests' : 'A contest'}, from your description</p>
          <ul className="num mt-1 space-y-0.5">{asked.map((c) => <li key={c.id} className="max-w-[64ch] text-pretty text-ink-2">{contestLine(c, game.symbol)}</li>)}</ul>
          {/* From then on the money is divided by hand, or what is taken out would come back by itself. */}
          <p className="mt-2 text-[15px] text-ink-2">{asked.length > 1 ? 'They run' : 'It runs'} like this. <TextButton className="inline! min-h-0! py-0!" onClick={() => { const { treasury, rules } = asItRuns(desk); change({ treasury, rules }); openRow(asked[0]!.id) }}>Change it</TextButton></p>
        </div>
      )}
      {t.contests.length ? (
        <>
          <ul className="space-y-2">
            {t.contests.map((c) => (
              <Entry key={c.id} id={c.id} at={`contests.${c.id}`} name={c.name} text={contestLine(c, game.symbol)} full={said(c, game.symbol, together)} mark={<Cup c={c} />} removeLabel="Remove this contest" onRemove={() => set(t.contests.filter((x) => x.id !== c.id))}>
                <div className="space-y-7">
                  <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
                    <TextField label="Name" max={32} value={c.name} onChange={(name) => patch(c.id, { name })} error={problem(`contests.${c.id}.name`)} checked={checked} />
                    <ContestTime contest={c} onChange={(next) => patch(c.id, next)} />
                  </div>
                  <ContestFields value={c} onChange={(next) => patch(c.id, next)} at={(f) => problem(`contests.${c.id}.${f}`)} checked={checked} min={0.5} max={mostShare(c)} mostWinners={isShort(c) ? SHORT.winners : 50} pot={{ id: 'prizes', name: 'prize', usd: game.live?.treasury.pots.prizes.usd ?? null }}
                    more={<div><p className="mb-1.5 text-sm font-semibold">{sits(c)} a winner sits out</p><Stepper label={`${sits(c)} a winner sits out`} value={c.sitOut} min={0} max={7} onChange={(sitOut) => patch(c.id, { sitOut })} className="w-full" /></div>} />
                </div>
              </Entry>
            ))}
          </ul>
          {crowded && row !== crowded.id && <Fixes className="mt-3 rounded-[18px] bg-down-soft px-5 py-3" stop={crowdStop(crowded, t.contests.filter((x) => x !== crowded))!} onFix={(next) => patch(crowded.id, next)} />}
          <AddButton full={t.contests.length >= MOST_CONTESTS ? `${MOST_CONTESTS} contests is the most a game can have.` : null} onClick={() => add(blankContest())}>Add a contest</AddButton>
        </>
      ) : (
        <Examples>
          {[HALF_HOUR(), DAY(), WEEK()].map((c) => <Example key={c.name} name={c.name} text={contestLine(c, game.symbol)} mark={<Cup c={c} />} onTake={() => add({ ...c, id: newId() })} />)}
        </Examples>
      )}
      {t.contests.length > 0 && dry && (
        <p role="note" className="mt-3 flex flex-wrap items-center gap-x-4 rounded-[18px] bg-down-soft px-5 py-2.5 text-down">
          {dry}
          <TextButton className="text-down! decoration-current!" onClick={() => change({ treasury: halfToPrizes(t) })}>Give prizes half</TextButton>
        </p>
      )}
    </Part>
  )
}
