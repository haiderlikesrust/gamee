'use client'

import Image from 'next/image'
import { useState } from 'react'
import { Button, cx, Sheet } from '@/components/ui'
import { COMPUTER_LINE, needsComputer } from '@/lib/base-limits'
import type { Starter } from '@/lib/server/starters'
import type { Missing } from '@/lib/lock'
import type { TemplateId } from '@/lib/types'
import type { PlanView } from './game-step'

// Somebody came from a base game and wants to start from that one. The prompt normally decides, so all of this is
// only there after such a choice, and it always has a way back.

export type Choice = Pick<Starter, 'id' | 'name' | 'blurb' | 'cover'>
interface Props { start: Choice; starters: Choice[]; onStart: (id: TemplateId | undefined) => void }

/** On a sunken area the button has to be light to be seen as one. */
function Change({ start, starters, onStart, light }: Props & { light?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" className={cx('h-11!', light && 'bg-surface! w-full @lg:w-auto')} onClick={() => setOpen(true)}>Change<span className="sr-only"> the game it starts from</span></Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="What should it start from?" wide>
        <p className="-mt-2 mb-4 text-ink-2">The AI turns it into your own game.</p>
        {/* A button and not one of the choices: it closes the window, and somebody who walks through the games with the arrow keys must not end up there. */}
        <button type="button" onClick={() => { setOpen(false); onStart(undefined) }} className={cx(CARD, 'mb-2.5 flex w-full items-center gap-4 p-4 text-left sm:mb-3')}>
          <span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">Pick it for me</span><span className="block text-[15px] leading-snug text-ink-2">We take the closest one once you have described your game.</span></span>
          <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-ink-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 3 5 5-5 5" /></svg>
        </button>
        <div role="radiogroup" aria-label="What should it start from?" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
          {starters.map((s) => <Card key={s.id} checked={s.id === start.id} onPick={() => onStart(s.id)} {...s} />)}
        </div>
        {/* It stays in sight, so nobody has to scroll past every game to finish. */}
        <div className="sticky bottom-0 z-10 -mx-6 -mb-6 mt-5 flex items-center justify-between gap-4 border-t border-line bg-surface px-6 py-4">
          <p className="min-w-0 leading-snug" aria-live="polite"><span className="block text-sm text-ink-2">Your game starts from</span><span className="block truncate font-semibold">{start.name}</span></p>
          <Button tone="ink" onClick={() => setOpen(false)}>Done</Button>
        </div>
      </Sheet>
    </>
  )
}

/** The room below is for the bar at the end, which would cover a card that is reached with the arrow keys. */
const CARD = 'group relative cursor-pointer scroll-mb-28 scroll-mt-4 rounded-[22px] bg-sunken outline-ink transition hover:bg-line/70 has-checked:outline-[2.5px] has-focus-visible:outline-[2.5px] has-focus-visible:outline-offset-4 dark:bg-line/50 dark:hover:bg-line'

function Card({ checked, onPick, name, blurb, cover }: Choice & { checked: boolean; onPick: () => void }) {
  return (
    <label className={cx(CARD, 'block p-1.5 pb-3.5')}>
      <input type="radio" name="start" checked={checked} onChange={onPick} className="sr-only" />
      <span className="relative block overflow-hidden rounded-[17px]">
        <Image src={cover} alt="" width={288} height={180} sizes="(min-width: 640px) 190px, 46vw" className="aspect-8/5 w-full object-cover transition duration-300 group-hover:scale-[1.03] motion-reduce:transform-none" />
        {checked && (
          <span className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-ink text-bg ring-2 ring-bg" aria-hidden>
            <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m3 8.5 3.5 3.5L13 4.5" /></svg>
          </span>
        )}
      </span>
      <span className="mt-2.5 block px-2 font-semibold leading-snug">{name}</span>
      <span className="mt-0.5 block px-2 text-sm leading-snug text-ink-2">{blurb}</span>
    </label>
  )
}

/** On the first step, before there is a description. */
export function StartLine(p: Props) {
  return (
    <div className="flex items-center gap-4 rounded-card bg-surface p-3 pr-4 sm:pr-6">
      <Image src={p.start.cover} alt="" width={112} height={70} className="h-[60px] w-20 shrink-0 rounded-[18px] object-cover sm:h-[70px] sm:w-28" />
      <p className="min-w-0 flex-1 leading-snug"><span className="block text-[15px] text-ink-2">Your game starts from</span><span className="font-display text-xl font-semibold tracking-[-0.015em]">{p.start.name}</span></p>
      <Change {...p} />
    </div>
  )
}

/** On the game step, in the place where the closest game would stand. */
export function ChosenBase({ plan: { plan, error, finalise }, missing, ...p }: Props & { plan: PlanView; /** What they described is none of our games. */ missing?: Missing }) {
  const closer = !missing && plan?.closer && p.starters.find((s) => s.id === plan.closer)
  return (
    <div className="rounded-[22px] bg-sunken p-3 dark:bg-line/50">
      <div className="flex min-h-18 flex-wrap items-center gap-x-4 gap-y-3 @lg:flex-nowrap @lg:gap-x-5 @lg:pr-2">
        <Image key={p.start.cover} src={p.start.cover} alt="" width={176} height={99} className="aspect-4/3 w-24 shrink-0 rounded-[14px] object-cover @lg:aspect-video @lg:w-44" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] text-ink-2">It starts from</p>
          <p className="font-display text-xl font-semibold leading-tight tracking-[-0.015em] sm:text-2xl">{p.start.name}</p>
          <p className="mt-1 text-[15px] leading-snug text-ink-2">You chose this one. The AI turns it into your game.</p>
        </div>
        <Change {...p} light />
      </div>
      {needsComputer(p.start.id) && <p className="mt-3 px-1 text-pretty text-[15px] leading-snug">{COMPUTER_LINE}</p>}
      <div aria-live="polite">
        {closer ? (
          <div className="mt-3 flex animate-unfold flex-wrap items-center gap-x-4 gap-y-3 rounded-[16px] bg-surface p-4">
            <p className="flex-1 basis-60 leading-snug"><b className="font-semibold">Your description sounds more like our {closer.name}.</b> You can keep {p.start.name}, but then the AI has more to rebuild.</p>
            <Button size="sm" className="h-11!" onClick={() => p.onStart(closer.id)}>Start from {closer.name}</Button>
          </div>
        ) : missing?.why === 'kind' && <p className="mt-3 px-1 text-[15px] leading-snug text-ink-2 [overflow-wrap:anywhere]">{missing.says} The AI brings in as much of it as {p.start.name} allows.</p>}
        {error && <div className="mt-3 flex flex-wrap items-center gap-3 px-1"><p className="flex-1 basis-48">{error}</p><Button size="sm" className="h-11! bg-surface!" onClick={() => void finalise().catch(() => {})}>Try again</Button></div>}
      </div>
    </div>
  )
}
