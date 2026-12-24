'use client'

import { useRef, useState } from 'react'
import { Button, cx } from '@/components/ui'
import type { Treasury } from '@/lib/types'
import { ContestTime } from './contest-time'
import { blankContest, contestLine, MOST_CONTESTS } from './contests'
import { askedNow, useDesk } from './context'
import { Example, Examples } from './entry'
import { firstEvening, lanesOf, markText, scaleOf, stillSaid, type Idea, type Lane } from './evening'
import { Chevron, TextButton } from './fields'
import { BinIcon, PlusIcon, TickIcon } from './icons'
import { newId } from './ids'
import { EventTime, launchEventLine, useLaunchEvents } from './launch-events'

/** What our suggestion put in, so that one press takes exactly that out again. */
interface Taken { contests: string[]; events: string[]; before: Pick<Treasury, 'fees' | 'shop'> | null; after: Pick<Treasury, 'fees' | 'shop'> | null }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Everything that happens after the launch, on one line. A contest repeats along it, an event stands where it starts.
 * Opening one shows its times right there, and the line moves with them.
 */
export function FirstHours() {
  const { book, game, replace, goTo, openRow, showNew, problems } = useDesk()
  const { events, full, patch, remove, add } = useLaunchEvents()
  const [open, setOpen] = useState<string | null>(null)
  const [idea, setIdea] = useState<Idea | 'none' | null>(null)
  const [taken, setTaken] = useState<Taken | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const t = book.economy.treasury
  const setContests = (contests: typeof t.contests) => replace({ ...book, economy: { ...book.economy, treasury: { ...t, contests } } })
  const lanes = lanesOf(book), scale = scaleOf(lanes)
  const asked = askedNow({ game, book }), said = stillSaid(game.timed, book, asked), offers = said.contests.length + said.events.length
  const locked = game.config?.payoutsEnabled === false
  const contestsFull = t.contests.length >= MOST_CONTESTS

  const startContest = () => { const c = blankContest(); goTo('money'); setContests([...t.contests, c]); showNew(c.id) }
  const everything = (id: string) => { goTo('money'); openRow(id) }
  const take = (i: Idea) => {
    replace({ ...book, events: [...events, ...i.events], economy: { ...book.economy, treasury: { ...t, ...i.treasury, contests: [...t.contests, ...i.contests] } } })
    setTaken({ contests: i.contests.map((c) => c.id), events: i.events.map((e) => e.id), before: i.treasury && { fees: t.fees, shop: t.shop }, after: i.treasury })
    setIdea(null)
  }
  const takeOut = (x: Taken) => {
    // A split that was changed by hand since then stays.
    const back = x.before && same({ fees: t.fees, shop: t.shop }, x.after) ? x.before : {}
    replace({ ...book, events: events.filter((e) => !x.events.includes(e.id)), economy: { ...book.economy, treasury: { ...t, ...back, contests: t.contests.filter((c) => !x.contests.includes(c.id)) } } })
    setTaken(null)
  }
  const still = taken && [...t.contests, ...events].some((x) => taken.contests.includes(x.id) || taken.events.includes(x.id))

  return (
    <section aria-labelledby="first-hours" className="mb-4! rounded-card bg-surface px-4 pb-6 pt-6 sm:px-8 sm:pb-8 sm:pt-8">
      <h2 id="first-hours" className="text-[28px] leading-tight sm:text-4xl">The first hours</h2>
      <p className="mt-2 max-w-[62ch] text-pretty text-[17px] leading-relaxed text-ink-2">A new coin is watched most right after its launch. Plan what happens then, down to the minute. Players see when it starts, how long it lasts and who was paid.</p>

      <div className="mt-6">
        <Marks {...scale} quiet={!lanes.length} />
        {lanes.length === 0 ? <p className="num pt-3 text-ink-2">{asked.length ? `From your description: ${asked.map((c) => contestLine(c, game.symbol)).join(' ')}` : 'Nothing is planned yet.'}</p> : (
          <ul aria-label="After the launch, in order">
            {lanes.map((l) => (
              <OnLine key={l.id} lane={l} {...scale} open={open === l.id} bad={problems(`${l.kind}s.${l.id}`).length > 0} onToggle={() => setOpen(open === l.id ? null : l.id)}>
                {l.kind === 'contest'
                  ? t.contests.filter((c) => c.id === l.id).map((c) => <ContestTime key={c.id} contest={c} onChange={(next) => setContests(t.contests.map((x) => (x.id === c.id ? { ...x, ...next } : x)))} />)
                  : events.filter((e) => e.id === l.id).map((e) => <EventTime key={e.id} event={e} onChange={(next) => patch(e.id, next)} />)}
                <div className="mt-2 flex flex-wrap gap-x-5">
                  <TextButton onClick={() => everything(l.id)}>Prize, winners and name</TextButton>
                  <TextButton onClick={() => { setOpen(null); if (l.kind === 'contest') setContests(t.contests.filter((c) => c.id !== l.id)); else remove(l.id) }}><BinIcon />Take it off</TextButton>
                </div>
              </OnLine>
            ))}
          </ul>
        )}
      </div>

      {offers > 0 && (
        <div className="mt-6">
          <Examples title={`From your description. ${offers === 1 ? 'It counts' : 'They count'} once you add ${offers === 1 ? 'it' : 'them'}.`}>
            {!contestsFull && said.contests.map((c) => <Example key={c.id} name={c.name} text={contestLine(c, game.symbol)} onTake={() => { const mine = { ...c, id: newId() }; setContests([...t.contests, mine]); setOpen(mine.id) }} />)}
            {!full && said.events.map((e) => <Example key={`${e.after}-${e.name}`} name={e.name} text={launchEventLine(e, game.symbol)} onTake={() => add(e)} />)}
          </Examples>
        </div>
      )}

      {locked ? <p className="mt-5 font-medium">Payouts are switched off on this site right now. Contests start paying once they are on, and events can be planned then.</p> : null}
      <div className="mt-5 flex flex-wrap gap-2">
        {contestsFull ? null : <Add onClick={startContest}>Add a contest</Add>}
        {full || locked ? null : <Add onClick={() => add()}>Add an event</Add>}
        {!locked && !taken && !idea && <TextButton className="ml-1! min-h-12!" onClick={() => { setIdea(firstEvening(book, game.symbol) ?? 'none'); requestAnimationFrame(() => box.current?.focus({ preventScroll: true })) }}>Suggest a first evening</TextButton>}
      </div>
      {(full || contestsFull) && <p className="mt-2 text-[15px] text-ink-3">{[contestsFull && `${MOST_CONTESTS} contests is the most a game can have.`, full].filter(Boolean).join(' ')}</p>}

      {taken && still && (
        <p role="status" className="mt-3 flex flex-wrap items-center gap-x-4 text-[15px] text-ink-2">
          <span className="flex items-center gap-2"><TickIcon className="size-5 text-up" />Our suggestion is on the line.</span>
          <TextButton onClick={() => takeOut(taken)}>Take it out again</TextButton>
        </p>
      )}
      {idea && (
        <div ref={box} tabIndex={-1} role="group" aria-label="Our suggestion" className="animate-unfold mt-4 rounded-[22px] bg-sunken p-5 outline-none sm:p-6 dark:bg-line/40">
          {idea === 'none' ? (
            <div className="flex flex-wrap items-center justify-between gap-3"><p>We have nothing to add. There is a short contest already, or no room on the line.</p><Button size="sm" className="h-10!" onClick={() => setIdea(null)}>All right</Button></div>
          ) : (
            <>
              <p className="font-semibold">This is what we would add. Nothing is in yet.</p>
              <ul className="num mt-3 space-y-2 text-[15px] text-ink-2">{idea.lines.map((l) => <li key={l} className="flex gap-3"><span aria-hidden className="mt-[9px] size-1.5 shrink-0 rounded-full bg-ink-3" />{l}</li>)}</ul>
              <div className="mt-5 flex flex-wrap gap-2"><Button tone="ink" onClick={() => take(idea)}>Add this</Button><Button tone="ghost" onClick={() => setIdea(null)}>No, thanks</Button></div>
            </>
          )}
        </div>
      )}
    </section>
  )
}

const Add = ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="inline-flex min-h-12 items-center gap-2 rounded-control bg-sunken px-5 font-semibold transition hover:bg-line active:scale-[0.98] dark:bg-line/60 dark:hover:bg-line"><PlusIcon />{children}</button>
)

/** The line itself: the launch on the left, and a mark every so often. */
function Marks({ until, marks, quiet }: { until: number; marks: number[]; quiet: boolean }) {
  return (
    <div aria-hidden className="num relative h-11 text-[13px] text-ink-3">
      <span className={cx('absolute inset-x-0 bottom-[7px] h-0.5 rounded-full', quiet ? 'bg-[repeating-linear-gradient(to_right,var(--line)_0_8px,transparent_8px_16px)]' : 'bg-line')} />
      <span className="absolute bottom-0 left-0 size-4 rounded-full bg-ink" />
      <span className="absolute left-0 top-0 font-semibold text-ink">Launch</span>
      {marks.map((m) => {
        const at = (m / until) * 100
        // The word Launch needs its room on a phone.
        return <span key={m} className={cx('absolute top-0 -translate-x-1/2 whitespace-nowrap', at < 24 && 'max-sm:invisible')} style={{ left: `${at}%` }}>{markText(m)}<span className="absolute -bottom-[11px] left-1/2 h-1.5 w-px bg-ink-3" /></span>
      })}
    </div>
  )
}

const FILL = { contest: 'var(--pot-prizes)', event: 'var(--pot-events)' } as const

/** One thing on the line. Its bar stands under its name, so there is always room for both. */
function OnLine({ lane: l, until, marks, open, bad, onToggle, children }: { lane: Lane; until: number; marks: number[]; open: boolean; bad: boolean; onToggle: () => void; children: React.ReactNode }) {
  const known = Number.isFinite(l.from) && Number.isFinite(l.lasts)
  const width = (l.lasts / until) * 100
  // With rounds too small to tell apart it is one bar.
  const rounds = l.again && width >= 1.6 && width < 100
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={onToggle} className="group -mx-2 block w-[calc(100%+1rem)] rounded-[16px] px-2 pb-3 pt-2.5 text-left transition hover:bg-sunken/70 dark:hover:bg-line/40">
        <span className="flex items-start gap-3">
          <span className="num min-w-0 flex-1 leading-snug"><span className={cx('font-semibold [overflow-wrap:anywhere]', !l.name && 'text-ink-3')}>{l.name || 'No name yet'}</span><span className={cx('block text-[15px]', bad ? 'text-down' : 'text-ink-2')}>{l.when}.{bad && ' It needs a fix.'}</span></span>
          <Chevron open={open} className="mt-1 size-5 text-ink-3" />
        </span>
        <span aria-hidden className="relative mt-2 block h-4">
          {marks.map((m) => <span key={m} className="absolute -inset-y-1 w-px bg-line" style={{ left: `${(m / until) * 100}%` }} />)}
          {known && (l.again
            ? <span className="absolute inset-y-0 left-0 right-0 rounded-[5px]" style={{ background: rounds ? `repeating-linear-gradient(to right, ${FILL.contest} 0 calc(${width}% - 3px), transparent calc(${width}% - 3px) ${width}%)` : FILL.contest }} />
            : <span className="absolute inset-y-0 min-w-2.5 rounded-[5px]" style={{ left: `${(l.from / until) * 100}%`, width: `${width}%`, background: FILL.event }} />)}
        </span>
      </button>
      {open && <div className="animate-unfold rounded-[20px] bg-bg px-4 pb-3 pt-4 sm:px-5 dark:bg-bg/60">{children}</div>}
    </li>
  )
}
