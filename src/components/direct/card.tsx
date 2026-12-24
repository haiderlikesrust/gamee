'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { errorText } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import { CARE, DIRECT, type Action, type Care } from '@/lib/director'
import { startsLine } from '@/lib/in-line'
import type { PlanRow, PlanView } from '@/lib/plan-view'
import type { Builder } from '@/lib/types'
import { useNow } from '../game/bits'
import { Choice, NumberField, TextField } from '../rules/fields'
import { Button, ButtonLink, cx, Meter, Sheet, Spinner, useToast } from '../ui'
import { CareChoice } from './say'
import type { Plan } from './use-plan'
import { canMove, MAKER, money, moveBy, rowLine } from './words'

const Dots = ({ grip }: { grip?: boolean }) => <svg viewBox="0 0 20 20" className="size-5" fill="currentColor" aria-hidden>{(grip ? [[7, 4.5], [13, 4.5], [7, 10], [13, 10], [7, 15.5], [13, 15.5]] : [[4, 10], [10, 10], [16, 10]]).map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />)}</svg>
const round = 'grid size-11 shrink-0 place-items-center rounded-full text-ink-3 transition hover:bg-sunken hover:text-ink aria-expanded:bg-sunken aria-expanded:text-ink dark:hover:bg-line/60 dark:aria-expanded:bg-line/60'

function Mark({ row, next }: { row: PlanRow; next: boolean }) {
  if (row.state === 'now') return <Spinner className="block size-7! shrink-0" />
  if (row.state === 'stuck') return <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-down-soft font-display text-sm font-semibold text-down">!</span>
  return <span aria-hidden className={cx('block size-7 shrink-0 rounded-full ring-2 ring-inset', row.state === 'look' ? 'bg-ink ring-ink' : next ? 'ring-ink' : 'ring-line', row.state === 'out' && 'scale-60')} />
}

/** One card: its name, one line about it, and what can be done with it. Everything works with keys alone. */
export function CardRow({ row, view, plan, base, onGrab, dragged, above }: {
  row: PlanRow; view: PlanView; plan: Plan; base: string; onGrab?: (e: React.PointerEvent<HTMLButtonElement>) => void; dragged: boolean; /** The one that is dragged goes in front of it. */ above: boolean
}) {
  const id = useId(), toast = useToast(), now = useNow(30_000) ?? serverNow()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<'spend' | 'split' | 'words' | null>(null)
  const [stopping, setStopping] = useState(false)
  const dots = useRef<HTMLButtonElement>(null), was = useRef(form)
  // A form that closes gives the focus back to the row it belongs to.
  useEffect(() => { if (was.current && !form) dots.current?.focus(); was.current = form }, [form])
  const next = view.next?.id === row.id, waits = next && row.state !== 'now' && !view.next!.go && view.next!.why === 'money' ? view.next as { missing: number } : null
  const moves = canMove(view, row), step = view.steps.find((s) => s.id === row.id), starter = !!step?.starter
  const does = async (...a: Action[]) => { if (await plan.run(...a)) setForm(null) }
  const hop = (by: 1 | -1) => { const a = moveBy(view, row.id, by); if (a) void plan.run(a) }
  const stop = async () => { const r = await plan.send({ stop: row.id }); setStopping(false); if (r !== true && r) toast(errorText(r), 'bad') }
  const calm = row.state === 'waits' || row.state === 'stuck'

  return (
    <li data-card={row.id} data-moves={moves || undefined} className={cx('relative px-5 py-5 sm:px-8', dragged && 'bg-sunken opacity-60 dark:bg-line/40', above && 'before:absolute before:inset-x-5 before:-top-px before:h-0.5 before:rounded-full before:bg-ink sm:before:inset-x-8')}>
      <div className="flex items-start gap-3 sm:gap-5">
        <span className="block pt-0.5 max-sm:hidden"><Mark row={row} next={next} /></span>
        <div className="min-w-0 flex-1">
          <h3 id={id} className={cx('text-lg leading-snug [overflow-wrap:anywhere] sm:text-xl', (row.state === 'out' || (!row.own && row.state === 'waits' && !next)) && 'text-ink-2')}>{row.state === 'now' && <Spinner className="mr-2.5 inline-block align-[-1px] sm:hidden" />}{row.name}</h3>
          <p className={cx('num mt-0.5 max-w-[62ch] text-[15px]', row.state === 'stuck' ? 'text-ink' : 'text-ink-2')}>{rowLine(row, view, now)}</p>
          {waits && <Meter className="mt-3 max-w-md" value={1 - waits.missing / Math.max(row.most, waits.missing, 1)} label={`Money for ${row.name}`} />}
          <div className="flex flex-wrap gap-2 not-empty:mt-3 sm:hidden"><Quick {...{ row, starter, base, waits: !!waits, onStop: () => setStopping(true), onSmaller: () => setForm('spend'), does }} /></div>
        </div>
        <div className="flex gap-2 max-sm:hidden"><Quick {...{ row, starter, base, waits: !!waits, onStop: () => setStopping(true), onSmaller: () => setForm('spend'), does }} /></div>
        {(calm || row.state === 'out') && !starter && <button ref={dots} type="button" className={cx(round, 'max-sm:-mr-2')} aria-label={`More for: ${row.name}`} aria-expanded={open} onClick={() => { setOpen(!open); setForm(null) }}><Dots /></button>}
        {moves && <button type="button" className={cx(round, '-ml-1 cursor-grab touch-none active:cursor-grabbing max-sm:hidden sm:-mr-3')} aria-label={`Move: ${row.name}`} aria-describedby="direct-move" onPointerDown={onGrab}
          onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); hop(e.key === 'ArrowUp' ? -1 : 1) } }}><Dots grip /></button>}
      </div>
      {open && !form && (
        <div role="group" aria-label={`What to do with: ${row.name}`} className="mt-4 flex flex-wrap gap-2 sm:pl-12">
          {row.state === 'out' ? <Do onClick={() => void does({ do: 'unskip', id: row.id })}>Put it back</Do> : <>
            {!next && <Do onClick={() => void does({ do: 'next', id: row.id })}>Next</Do>}
            {moveBy(view, row.id, -1) && <Do onClick={() => hop(-1)}>Earlier</Do>}
            {moveBy(view, row.id, 1) && <Do onClick={() => hop(1)}>Later</Do>}
            {row.own && <Do onClick={() => setForm('words')}>Change the words</Do>}
            <Do onClick={() => setForm('spend')}>What it may cost</Do>
            {row.most >= 2 * DIRECT.least && <Do onClick={() => setForm('split')}>Split</Do>}
            <Do onClick={() => void does({ do: 'skip', id: row.id })}>Leave out</Do>
          </>}
          {row.own && <Do onClick={() => void does({ do: 'remove', id: row.id })}>Take it off the plan</Do>}
        </div>
      )}
      {form === 'words' && <Words row={row} busy={plan.busy} onClose={() => setForm(null)} onSave={(text) => void does({ do: 'change', id: row.id, text })} />}
      {form === 'spend' && <Spend row={row} view={view} usual={step?.cost} busy={plan.busy} onClose={() => setForm(null)} onSave={(a) => void does({ do: 'change', id: row.id, ...a })} />}
      {form === 'split' && <Split row={row} busy={plan.busy} onClose={() => setForm(null)} onSave={(text, most) => void does({ do: 'split', id: row.id, text, most })} />}
      <Sheet open={stopping} onClose={() => setStopping(false)} title="Stop this work?">
        <p className="num text-ink-2">{view.now?.spent ? <>{money(view.now.spent)} is spent and does not come back. The rest does.</> : 'Nothing is spent yet, so all of it comes back.'} The card stays on the plan as left out, and players keep the version they have.</p>
        <div className="mt-6 flex flex-wrap gap-3"><Button tone="danger" size="lg" busy={plan.busy} className="flex-1" onClick={() => void stop()}>Stop it</Button><Button size="lg" className="flex-1" onClick={() => setStopping(false)}>Let it work</Button></div>
      </Sheet>
    </li>
  )
}

const Do = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <Button size="sm" className="h-11!" onClick={onClick}>{children}</Button>

/** The one thing somebody most likely wants to do with it right now. */
function Quick({ row, starter, base, waits, onStop, onSmaller, does }: { row: PlanRow; starter: boolean; base: string; waits: boolean; onStop: () => void; onSmaller: () => void; does: (...a: Action[]) => Promise<void> }) {
  if (row.state === 'now' && !starter) return <Button onClick={onStop}>Stop</Button>
  if (row.state === 'look') return <ButtonLink href={`${base}/look/new`}>Look at it</ButtonLink>
  if (row.state === 'stuck' && row.own) return <Button onClick={() => void does({ do: 'again', id: row.id })}>Try it again</Button>
  if (waits && !starter && row.most > DIRECT.least) return <Button onClick={onSmaller}>Make it smaller</Button>
  return null
}

/** A form below its row. */
function Small({ label, children, busy, save, onSave, onClose }: { label: string; children: ReactNode; busy: boolean; save: string; onSave: () => void; onClose: () => void }) {
  return (
    <form aria-label={label} className="mt-4 max-w-xl space-y-5 sm:ml-12" onSubmit={(e) => { e.preventDefault(); onSave() }} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      {children}
      <div className="flex gap-2"><Button type="submit" tone="ink" busy={busy}>{save}</Button><Button tone="ghost" onClick={onClose}>Cancel</Button></div>
    </form>
  )
}

function Words({ row, busy, onSave, onClose }: { row: PlanRow; busy: boolean; onSave: (t: string) => void; onClose: () => void }) {
  const [text, setText] = useState(row.text)
  return <Small label={`Change the words of: ${row.name}`} busy={busy} save="Save" onClose={onClose} onSave={() => (text.trim() && text.trim() !== row.text ? onSave(text.trim()) : onClose())}><TextField label="What should change?" rows={3} max={DIRECT.cardText} value={text} onChange={setText} checked={false} autoFocus /></Small>
}

function Spend({ row, view, usual, busy, onSave, onClose }: { row: PlanRow; view: PlanView; /** What this step costs in every game. */ usual?: number; busy: boolean; onSave: (a: { most: number | null; care: Care | null; by: Builder | null }) => void; onClose: () => void }) {
  const [most, setMost] = useState(row.most / 1e6), [care, setCare] = useState<Care>(row.care ?? view.build.care ?? 'normal'), [by, setBy] = useState<Builder>(row.by ?? view.build.by ?? view.builder)
  const [checked, setChecked] = useState(false)
  const least = CARE[care].least / 1e6, error = most >= least && most <= DIRECT.most / 1e6 ? undefined : `Between ${money(CARE[care].least)} and ${money(DIRECT.most)}.`
  const all = care === (view.build.care ?? 'normal'), same = by === (view.build.by ?? view.builder)
  const save = () => {
    setChecked(true)
    if (error) return
    const micros = Math.round(most * 1e6)
    onSave({ most: micros === (usual ?? CARE[care].most) ? null : micros, care: all ? null : care, by: same ? null : by })
  }
  return (
    <Small label={`What this may cost: ${row.name}`} busy={busy} save="Save" onClose={onClose} onSave={save}>
      <NumberField label="Spend at most" before="$" decimals value={most} onChange={setMost} error={error} checked={checked} hint={usual ? `The usual is ${money(usual)}. With less, the AI does less of it.` : 'What is not used stays with your game.'} />
      {/* A new way to work brings its own sum, until somebody has written one. */}
      <CareChoice value={care} onChange={(c) => { setCare(c); if (!usual) setMost(CARE[c].most / 1e6) }} />
      <Choice label="Which AI" value={by} onChange={setBy} options={[{ id: 'claude', name: MAKER.claude }, { id: 'chatgpt', name: MAKER.chatgpt }]} />
    </Small>
  )
}

function Split({ row, busy, onSave, onClose }: { row: PlanRow; busy: boolean; onSave: (text: string, most: number) => void; onClose: () => void }) {
  const [text, setText] = useState(''), [most, setMost] = useState(NaN), [checked, setChecked] = useState(false)
  const top = row.most - DIRECT.least, words = text.trim().length < 3 ? 'Say which part becomes a card of its own.' : undefined, sum = most * 1e6 >= DIRECT.least && most * 1e6 <= top ? undefined : `Between ${money(DIRECT.least)} and ${money(top)}.`
  return (
    <Small label={`Split: ${row.name}`} busy={busy} save="Split it" onClose={onClose} onSave={() => { setChecked(true); if (!words && !sum) onSave(text.trim(), Math.round(most * 1e6)) }}>
      <TextField label="Which part becomes its own card?" rows={2} max={DIRECT.cardText} value={text} onChange={setText} error={words} checked={checked} autoFocus />
      <NumberField label="What it gets" before="$" decimals value={most} onChange={setMost} error={sum} checked={checked} hint={`It comes out of the ${money(row.most)} of this card, so both together cost the same.`} />
    </Small>
  )
}

/** Repairs have no card. They stand on top while they run, or when they wait for a word of the creator. */
export function RepairRow({ view, busy, onRepair }: { view: PlanView; busy: boolean; onRepair: () => void }) {
  const { now, repairs } = view, runs = now && now.id === null
  if (!runs && !repairs.waiting) return null
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-line px-5 py-5 sm:px-8">
      {runs ? <Spinner className="size-7! shrink-0 max-sm:hidden" /> : <span aria-hidden className="size-7 shrink-0 rounded-full ring-2 ring-inset ring-ink max-sm:hidden" />}
      <div className="min-w-0 flex-1 basis-52">
        <h3 className="text-lg sm:text-xl">{runs ? 'A repair' : repairs.waiting === 1 ? 'A small bug' : `${repairs.waiting} small bugs`}</h3>
        <p className="num mt-0.5 text-[15px] text-ink-2">{runs ? (now.queued ? `It ${startsLine(now.line)}.` : `The AI works on it now. ${money(now.spent)} of ${money(now.most)} spent.`) : repairs.why === 'ask' ? `You wanted to be asked first. The repair costs at most ${money(repairs.most)}.` : 'The repair waits for the hours or the sum a day you chose.'}</p>
      </div>
      {!runs && <Button busy={busy} disabled={!!now} onClick={onRepair}>Repair now</Button>}
    </div>
  )
}
