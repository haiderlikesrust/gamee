'use client'

import { CalendarIcon } from '@/components/game/icons'
import { describeContest } from '@/lib/rules'
import { CUP_LIMITS, launchCupSchema, MAX_SHARE, type LaunchCup } from '@/lib/types'
import { ContestFields } from './contest-fields'
import { useDesk, waysNow } from './context'
import { AddButton, Entry } from './entry'
import { halfToEvents } from './evening'
import { Dials, LookPicker } from './feel-parts'
import { More, TextButton, TextField } from './fields'
import { newId } from './ids'
import { MinutesField } from './length'
import { eventLine, MINUTE, slotAfterLaunch, slotStop, type PlannedCup } from './lengths'

// Events that are planned together with the coin. They have no day yet, only a time after the launch.

/** Its times and every number of its prize are for the creator to say. */
const blank = (): PlannedCup => ({ ...launchCupSchema.parse({ name: 'x', after: 60, lasts: 60, share: 1 }), id: newId(), name: '', after: NaN, lasts: NaN, share: NaN, winners: NaN, minHold: NaN })

export function useLaunchEvents() {
  const { book, replace, goTo, showNew } = useDesk()
  const events = book.events ?? []
  const set = (next: PlannedCup[]) => replace({ ...book, events: next })
  return {
    events,
    full: events.length >= CUP_LIMITS.waiting ? `${CUP_LIMITS.waiting} events can be planned at a time.` : null,
    patch: (id: string, next: Partial<PlannedCup>) => set(events.map((e) => (e.id === id ? { ...e, ...next } : e))),
    remove: (id: string) => set(events.filter((e) => e.id !== id)),
    /** Opens it too, because everything in it is still to be said. */
    add: (cup?: LaunchCup) => { const e = cup ? { ...cup, id: newId() } : blank(); set([...events, e]); goTo('money'); showNew(e.id) },
  }
}

/** What an event is, in two short sentences: when, and what it pays. */
export const launchEventLine = (e: LaunchCup, symbol: string) => `${eventLine(e)} ${describeContest({ ...e, every: 'event', sitOut: 0 }, symbol).split('. ')[0]}.`

const words = (e: PlannedCup, symbol: string, together: boolean) => describeContest({ ...e, every: 'event', sitOut: 0 }, symbol, together).replace(/\bNaN\b/g, '...')

/** When an event starts after the launch, and how long it lasts. */
export function EventTime({ event: e, onChange }: { event: PlannedCup; onChange: (next: Partial<PlannedCup>) => void }) {
  const { book, checked, problem } = useDesk()
  const slot = slotAfterLaunch(e), all = (book.events ?? []).filter((x) => x.id !== e.id).map(slotAfterLaunch)
  // One that starts later has to fit to this one, not the other way round.
  const stop = Number.isFinite(slot.endsAt) ? slotStop(slot, all.filter((x) => x.startsAt <= slot.startsAt), slot.startsAt) : null
  const fix = (s: Partial<typeof slot>) => {
    const from = s.startsAt ?? slot.startsAt
    onChange({ ...(s.share && { share: s.share }), ...(s.startsAt !== undefined && { after: Math.round(from / MINUTE) }), ...(s.endsAt !== undefined && { lasts: Math.round((s.endsAt - from) / MINUTE) }) })
  }
  return (
    <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
      <MinutesField label="Starts after the launch" value={e.after} min={10} max={CUP_LIMITS.aheadDays * 1440} onChange={(after) => onChange({ after })} checked={checked && !!problem(`events.${e.id}.after`)}
        stop={stop?.at === 'startsAt' ? stop : null} onFix={fix} says={eventLine(e)} minText="Earlier is not possible, so that players hear about it." />
      <MinutesField label="Lasts" value={e.lasts} min={10} max={CUP_LIMITS.maxDays * 1440} onChange={(lasts) => onChange({ lasts })} checked={checked && !!problem(`events.${e.id}.lasts`)}
        stop={stop && stop.at !== 'startsAt' ? stop : null} onFix={fix} says="What it pays is set aside when it starts." minText="Shorter is not possible, so that people have time to play." />
    </div>
  )
}

/** The events of the chapter Money, as long as the coin is not launched. */
export function LaunchEvents() {
  const desk = useDesk(), { game, book: { economy: { treasury: t }, settings }, change, problem, checked } = desk
  const together = waysNow(desk).length > 0
  const { events, full, patch, remove, add } = useLaunchEvents()
  if (game.config?.payoutsEnabled === false) return <p className="text-ink-2">Payouts are switched off on this site right now, so there is no prize to plan with.</p>
  return (
    <>
      {events.length > 0 && (
        <ul className="space-y-2">
          {events.map((e) => {
            const at = (field: string) => problem(`events.${e.id}.${field}`)
            return (
              <Entry key={e.id} id={e.id} at={`events.${e.id}`} name={e.name} text={eventLine(e)} full={`${eventLine(e)} ${words(e, game.symbol, together)}`} removeLabel="Remove this event" onRemove={() => remove(e.id)}
                mark={<span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-pot-events text-white"><CalendarIcon className="size-6" /></span>}>
                <div className="space-y-7">
                  <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
                    <TextField label="Name" max={32} placeholder="First race" value={e.name} onChange={(name) => patch(e.id, { name })} error={at('name')} checked={checked} />
                    <TextField label="One line for players" max={120} placeholder="Bring a friend." value={e.line} onChange={(line) => patch(e.id, { line })} error={at('line')} checked={checked} />
                  </div>
                  <EventTime event={e} onChange={(next) => patch(e.id, next)} />
                  <ContestFields value={e} onChange={(next) => patch(e.id, next)} at={at} checked={checked} min={1} max={MAX_SHARE.event} pot={{ id: 'events', name: 'event', usd: null }} />
                  <More label="A twist while it runs">
                    <p className="mb-5 max-w-[60ch] text-ink-2">Only during this event. Afterwards the game is as it was.</p>
                    <LookPicker without={game.without} value={e.twist.look} onChange={(look) => patch(e.id, { twist: { ...e.twist, look } })} />
                    {game.dials.length > 0 && <div className="mt-6"><Dials dials={game.dials} values={e.twist.dials} base={settings.dials} onChange={(dials) => patch(e.id, { twist: { ...e.twist, dials } })} /></div>}
                  </More>
                </div>
              </Entry>
            )
          })}
        </ul>
      )}
      <AddButton full={full} onClick={() => add()}>Plan an event for the launch</AddButton>
      {events.length > 0 && !t.fees.events && !t.shop.events && (
        <p role="note" className="mt-3 flex flex-wrap items-center gap-x-4 rounded-[18px] bg-down-soft px-5 py-2.5 text-down">
          Nothing is saved for events yet, so there is nothing to win.
          <TextButton className="text-down! decoration-current!" onClick={() => change({ treasury: halfToEvents(t) })}>Save half for events</TextButton>
        </p>
      )}
    </>
  )
}
