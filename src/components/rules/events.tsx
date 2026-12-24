'use client'

import { useEffect, useRef, useState } from 'react'
import { spanLine, twistLine } from '@/components/game/contest-lines'
import { Button, Pill, useToast } from '@/components/ui'
import { api, ApiFailure, errorText } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import { slotProblem } from '@/lib/limits'
import { describeContest } from '@/lib/rules'
import { cupSchema, CUP_LIMITS, MAX_SHARE, type ContestView, type CupInput, type GameDetail } from '@/lib/types'
import { ContestFields } from './contest-fields'
import { useDesk } from './context'
import { load, reviveCup } from './draft'
import { AddButton, Part } from './entry'
import { Dials, LookPicker } from './feel-parts'
import { EventWhen } from './event-when'
import { More, showProblem, TextButton, TextField } from './fields'
import { PotIcon } from './icons'
import { LaunchEvents } from './launch-events'
import { useKept } from './use-kept'

const DAY = 86_400_000

/** Its day, its length and every number of its prize are for the creator to say. */
const blank = (): CupInput => ({ ...cupSchema.parse({ name: 'x', startsAt: 1, endsAt: 2, share: 50 }), name: '', startsAt: NaN, endsAt: NaN, share: NaN, winners: NaN, minHold: NaN })

/** The same limits the server has, next to the field they are about. */
export function eventProblems(e: CupInput, others: (Pick<ContestView, 'name' | 'startsAt' | 'endsAt'> & { share?: number })[], now = serverNow()): Record<string, string> {
  const p: Record<string, string> = {}
  const say = (k: string, text: string) => { p[k] ??= text }
  if (!e.name.trim()) say('name', 'Name this event, up to 32 characters.')
  if (!Number.isFinite(e.startsAt)) say('startsAt', 'Say when it starts.')
  else if (e.startsAt > now + CUP_LIMITS.aheadDays * DAY) say('startsAt', `Start within the next ${CUP_LIMITS.aheadDays} days.`)
  const length = e.endsAt - e.startsAt
  if (!Number.isFinite(e.endsAt)) say('endsAt', 'Say how long it lasts.')
  else if (length > CUP_LIMITS.maxDays * DAY) say('endsAt', `An event lasts ${CUP_LIMITS.maxDays} days at most.`)
  const wrong = Number.isFinite(length) && slotProblem({ ...e, share: Number.isFinite(e.share) ? e.share : 1 }, others.map((o) => ({ ...o, share: o.share ?? 0 })), e.startsAt - now)
  if (wrong) say(wrong.at, wrong.text)
  for (const i of cupSchema.safeParse(e).error?.issues ?? []) say(String(i.path[0]), i.path[0] === 'share' ? `Between 1% and ${MAX_SHARE.event}%.` : i.path[0] === 'winners' ? 'Between 1 and 50.' : 'Enter a whole number.')
  return p
}

export function Events() {
  const { game } = useDesk()
  return (
    <Part id="part-events" title="Events" text="A contest at a time you choose, with a prize of its own from the event pot. The game can play differently while it runs.">
      {game.live ? <Planner live={game.live} /> : <LaunchEvents />}
    </Part>
  )
}

function Planner({ live }: { live: GameDetail }) {
  const { game, eventWanted, eventStarted } = useDesk()
  const planned = live.contests.filter((c) => c.every === 'event')
  const key = `ploot:event:${live.mint}`
  const [draft, setDraft] = useKept(key, reviveCup)
  const locked = !live.contests.length && !game.config?.payoutsEnabled
  const waiting = planned.filter((e) => e.state === 'waiting').length
  const list = useRef<HTMLUListElement>(null)
  const justPlanned = useRef(false)
  /** Somebody pressed the button just now. A kept draft opens without taking the cursor. */
  const [asked, setAsked] = useState(false)
  // Somebody asked for a new one at the top of the rulebook. What they had begun before is still theirs.
  useEffect(() => {
    if (!eventWanted) return
    eventStarted()
    if (waiting < CUP_LIMITS.waiting && !locked) { setAsked(true); setDraft(reviveCup(load(key)) ?? blank()) }
    // To the empty form. With two events planned already, it is far below the title.
    setTimeout(() => (document.querySelector('[data-new-event]') ?? document.getElementById('part-events'))?.scrollIntoView({ block: 'start' }), 60)
    // Only the wish starts it.
  }, [eventWanted])
  // The planner folds up, and what came out of it is further up the page.
  useEffect(() => {
    if (justPlanned.current) list.current?.scrollIntoView({ block: 'center' })
    justPlanned.current = false
  }, [planned.length])
  return (
    <>
      {planned.length > 0 && <ul ref={list} aria-label="Planned events" className="mb-3 space-y-2">{planned.map((e) => <Planned key={e.id} event={e} live={live} />)}</ul>}
      {draft
        ? <NewEvent fresh={asked} value={draft} onChange={setDraft} others={planned} live={live} onDone={(planned) => { justPlanned.current = planned; setDraft(null) }} />
        : !locked
          ? <AddButton full={waiting >= CUP_LIMITS.waiting ? `${CUP_LIMITS.waiting} events can wait at a time.` : null} onClick={() => { setAsked(true); setDraft(blank()) }}>Plan an event</AddButton>
          : <p className="text-ink-2">Payouts are switched off on this site right now, so there is no prize to plan with.</p>}
    </>
  )
}

function Planned({ event: e, live }: { event: ContestView; live: GameDetail }) {
  const toast = useToast()
  const { reload } = useDesk()
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const twist = twistLine(e, live.dials, live.settings)
  const callOff = async () => {
    setBusy(true)
    try {
      await api(`/api/games/${live.mint}/events/${encodeURIComponent(e.id)}`, { method: 'DELETE' })
      toast('The event is called off. Players see that in the list of changes.')
      await reload()
    } catch (x) {
      toast(errorText(x), 'bad')
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="flex flex-wrap items-start gap-4 rounded-[22px] bg-sunken px-4 py-4 sm:px-5 dark:bg-line/40">
      <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-pot-events text-white"><PotIcon pot="events" className="size-6" /></span>
      <span className="min-w-0 flex-1 basis-56">
        <span className="flex flex-wrap items-center gap-2 text-lg font-semibold leading-snug">{e.name}{e.state === 'running' && <Pill tone="up" className="h-6! px-2.5!">On now</Pill>}</span>
        <span className="num mt-0.5 block text-[15px] leading-relaxed text-ink-2">{spanLine(e.startsAt, e.endsAt)}. {describeContest(e, live.symbol, !!live.together?.ways.length)}{twist && ` ${twist}`}</span>
      </span>
      {e.state === 'waiting' && !asking && <Button tone="ghost" onClick={() => setAsking(true)}>Call it off</Button>}
      {e.state === 'waiting' && asking && (
        <div role="group" aria-label={`Call off ${e.name}`} className="animate-unfold flex w-full flex-wrap items-center gap-2 border-t border-line pt-4">
          <p className="min-w-0 flex-1 basis-56 text-[15px]">Players will read that it is called off. You cannot take that back, only plan a new one.</p>
          <Button autoFocus onClick={() => setAsking(false)}>Keep it</Button>
          <Button tone="ink" busy={busy} onClick={() => void callOff()}>Call it off</Button>
        </div>
      )}
    </li>
  )
}

function NewEvent({ fresh, value: e, onChange, others, live, onDone }: { fresh: boolean; value: CupInput; onChange: (next: CupInput) => void; others: ContestView[]; live: GameDetail; onDone: (planned: boolean) => void }) {
  const toast = useToast()
  const { game, reload } = useDesk()
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  /** It was refused for words they may mean another way. */
  const [canMean, setCanMean] = useState(false)
  const problems = eventProblems(e, others)
  const patch = (next: Partial<CupInput>) => { setSaid(null); setCanMean(false); onChange({ ...e, ...next }) }
  const at = (k: string) => problems[k]
  const plan = async (meant = false) => {
    setChecked(true)
    if (Object.keys(problems).length) return void requestAnimationFrame(() => showProblem('[data-new-event]'))
    setBusy(true)
    try {
      await api(`/api/games/${live.mint}/events${meant ? '?meant=1' : ''}`, { body: e })
      toast(`“${e.name.trim()}” is planned. Players see it on the game page now.`, 'good')
      onDone(true)
      await reload()
    } catch (x) {
      setSaid(x instanceof ApiFailure ? x.message : errorText(x))
      setCanMean(x instanceof ApiFailure && x.code === 'open_line')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div data-new-event="" className="scroll-mt-24 animate-unfold rounded-[22px] bg-bg p-4 sm:p-6 dark:bg-bg/60">
      <div className="space-y-7">
        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
          <TextField autoFocus={fresh && matchMedia('(pointer: fine)').matches} label="Name" max={32} placeholder="Saturday night race" value={e.name} onChange={(name) => patch({ name })} error={at('name')} checked={checked} />
          <TextField label="One line for players" max={120} placeholder="Bring a friend." value={e.line} onChange={(line) => patch({ line })} checked={checked} error={at('line')} />
          <EventWhen value={e} others={others} onChange={patch} onTick={(next) => onChange({ ...e, ...next })} at={at} checked={checked} />
        </div>
        <ContestFields value={e} onChange={patch} at={at} checked={checked} min={1} max={MAX_SHARE.event} pot={{ id: 'events', name: 'event', usd: live.treasury.pots.events.usd }} />
        <More label="A twist while it runs">
          <p className="mb-5 max-w-[60ch] text-ink-2">Only during this event. Afterwards the game is as it was.</p>
          <LookPicker without={game.without} value={e.twist.look} onChange={(look) => patch({ twist: { ...e.twist, look } })} />
          <div className="mt-6"><Dials dials={game.dials} values={e.twist.dials} base={live.settings.dials} onChange={(dials) => patch({ twist: { ...e.twist, dials } })} /></div>
        </More>
      </div>
      <p className="num mt-7 text-[15px] text-ink-2">{describeContest({ ...e, every: 'event', sitOut: 0 }, live.symbol, !!live.together?.ways.length).replace(/\bNaN\b/g, '...')}</p>
      {said && <p role="alert" className="mt-3 font-medium text-down">{said}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button tone="ink" busy={busy} onClick={() => void plan()}>Plan this event</Button>
        {canMean && <Button disabled={busy} onClick={() => void plan(true)}>I mean something else</Button>}
        <TextButton className="ml-2" onClick={() => onDone(false)}>Leave it</TextButton>
      </div>
      <p className="mt-4 text-[13px] text-ink-3">It is announced right away on the page of your game. You can call it off until it starts.</p>
    </div>
  )
}
