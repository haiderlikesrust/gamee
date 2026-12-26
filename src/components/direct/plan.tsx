'use client'

import { useId, useRef, useState } from 'react'
import type { Action } from '@/lib/director'
import type { PlanView } from '@/lib/plan-view'
import { TextButton } from '../rules/fields'
import { Button, useToast } from '../ui'
import { errorText } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import { useNow } from '../game/bits'
import { CardRow, RepairRow } from './card'
import type { Plan as Hand } from './use-plan'
import { canMove, folded, growLine, money, namesOf, number } from './words'

/** What the AI does now, what comes next, and everything after it, in the order of the creator. */
export function Plan({ plan, view, base }: { plan: Hand; view: PlanView; /** Where the studio is. */ base: string }) {
  const id = useId(), toast = useToast(), [all, setAll] = useState(false)
  const { shown, rest, done } = folded(view), rows = all ? [...shown, ...rest] : shown
  const list = useRef<HTMLOListElement>(null)
  const [drag, setDrag] = useState<{ id: string; before: string | null } | null>(null)
  const paused = !!view.build.paused, now = useNow(30_000) ?? serverNow()

  /** The card the pointer is over, or null below the last one. */
  const spot = (y: number, id: string): string | null => {
    for (const el of list.current?.querySelectorAll<HTMLElement>('[data-card]') ?? []) {
      const box = el.getBoundingClientRect()
      if (el.dataset.card !== id && el.dataset.moves && y < box.top + box.height / 2) return el.dataset.card!
    }
    return null
  }
  const grab = (id: string) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button || plan.busy) return
    const grip = e.currentTarget, at = view.rows.findIndex((r) => r.id === id)
    grip.setPointerCapture(e.pointerId)
    let before: string | null | undefined
    const move = (m: PointerEvent) => { before = spot(m.clientY, id); setDrag({ id, before }) }
    const end = (m: Event) => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', end); grip.removeEventListener('pointercancel', end)
      setDrag(null)
      if (m.type !== 'pointerup' || before === undefined || view.rows[at + 1]?.id === before || (before === null && at === view.rows.length - 1)) return
      // Below the last card that is shown means before the first one that is folded.
      void plan.run({ do: 'move', id, before: before ?? (all ? null : rest[0]?.id ?? null) })
    }
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end)
  }
  const repair = async () => { const r = await plan.send({ repair: true }); if (r !== true && r) toast(errorText(r), 'bad') }

  return (
    <section aria-labelledby={id}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-1 pb-4 sm:px-8">
        <div className="min-w-0 flex-1 sm:contents">
          <h2 id={id} className="text-2xl sm:min-w-0 sm:flex-1 sm:text-[30px]">The plan</h2>
          <p className="num text-[15px] text-ink-2 sm:text-base"><b className="font-semibold text-ink">{money(view.money.available)}</b> ready to spend</p>
        </div>
        <Button onClick={() => void plan.run({ do: paused ? 'go' : 'pause' } as Action)} disabled={plan.busy} aria-pressed={paused}>{paused ? 'Go on' : 'Pause'}</Button>
      </div>
      {paused && <p className="mb-4 px-1 text-[15px] text-ink-2 sm:px-8">Building is paused. Nothing new starts, and repairs go on.</p>}
      <div className="overflow-hidden rounded-card bg-surface">
        {view.back !== null && <p role="status" className="border-b border-line px-5 py-4 text-ink-2 last:border-0 sm:px-8">Version {view.back} is on its way back. Our test player plays it first.</p>}
        <RepairRow view={view} busy={plan.busy} onRepair={() => void repair()} />
        <p id="direct-move" className="sr-only">Press the up and down arrows to move it.</p>
        <ol ref={list} className="divide-y divide-line">
          {rows.map((r) => <CardRow key={r.id} row={r} view={view} plan={plan} base={base} onGrab={canMove(view, r) ? grab(r.id) : undefined} dragged={drag?.id === r.id} above={!!drag && drag.id !== r.id && drag.before === r.id} />)}
        </ol>
        {drag && drag.before === null && <div aria-hidden className="mx-5 h-0.5 rounded-full bg-ink sm:mx-8" />}
        {rest.length > 0 && !all && (
          <div className="flex items-center gap-4 border-t border-line px-5 py-5 first:border-0 sm:gap-5 sm:px-8">
            <span aria-hidden className="size-7 shrink-0 rounded-full ring-2 ring-inset ring-line max-sm:hidden" />
            <div className="min-w-0 flex-1"><p className="font-display text-lg font-semibold leading-snug text-ink-2 sm:text-xl">{namesOf(rest)}</p><p className="mt-0.5 text-[15px] text-ink-2">{number(rest.length)} more steps, later.</p></div>
            <TextButton className="mx-0! shrink-0" onClick={() => setAll(true)}>Show them</TextButton>
          </div>
        )}
        {!rows.length && !rest.length && <p className="px-5 py-6 text-ink-2 sm:px-8">Every step is in the game. What you write above comes next. {growLine(view.grow, now)}</p>}
      </div>
      {done.length > 0 && <p className="px-1 pt-3 text-[15px] text-ink-3 sm:px-8">In the game already: {namesOf(done).replace(/^./, (c) => c.toLowerCase())}.</p>}
    </section>
  )
}
