'use client'

import Image from 'next/image'
import { useState } from 'react'
import { Button, cx, Sheet } from '@/components/ui'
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
      <Button size="sm" className={cx('h-11!', light && 'bg-surface! max-[520px]:w-full')} onClick={() => setOpen(true)}>Change<span className="sr-only"> the game it starts from</span></Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="What should it start from?">
        <div role="radiogroup" aria-label="What should it start from?" className="grid gap-1.5">
          <Row checked={false} onPick={() => { setOpen(false); onStart(undefined) }} name="The closest to my description" blurb="We pick it when you have described your game." />
          {starters.map((s) => <Row key={s.id} checked={s.id === start.id} onPick={() => onStart(s.id)} {...s} />)}
        </div>
        <div className="mt-5 flex justify-end"><Button tone="ink" onClick={() => setOpen(false)}>Done</Button></div>
      </Sheet>
    </>
  )
}

function Row({ checked, onPick, name, blurb, cover }: { checked: boolean; onPick: () => void; name: string; blurb: string; cover?: string }) {
  return (
    <label className="flex min-h-16 cursor-pointer items-center gap-3.5 rounded-[20px] bg-sunken p-2.5 pr-4 outline-ink transition has-checked:outline-[2.5px] has-focus-visible:outline-[2.5px] has-focus-visible:outline-offset-4 dark:bg-line/50">
      <input type="radio" name="start" checked={checked} onChange={onPick} className="ml-1.5 size-5 shrink-0 accent-ink" />
      {cover && <Image src={cover} alt="" width={96} height={60} className="h-[60px] w-24 shrink-0 rounded-[14px] object-cover max-[360px]:hidden" />}
      <span className={cx('min-w-0', !cover && 'py-2')}><span className="block font-semibold leading-snug">{name}</span><span className="block text-[15px] leading-snug text-ink-2">{blurb}</span></span>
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
    <div className="mt-6 rounded-[22px] bg-sunken p-3 dark:bg-line/50">
      <div className="flex min-h-18 items-center gap-x-4 gap-y-3 max-[520px]:flex-wrap sm:gap-x-5 sm:pr-2">
        <Image key={p.start.cover} src={p.start.cover} alt="" width={176} height={99} className="aspect-4/3 w-24 shrink-0 rounded-[14px] object-cover sm:aspect-video sm:w-44" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] text-ink-2">It starts from</p>
          <p className="font-display text-xl font-semibold leading-tight tracking-[-0.015em] sm:text-2xl">{p.start.name}</p>
          <p className="mt-1 text-[15px] leading-snug text-ink-2">You chose this one. The AI turns it into your game.</p>
        </div>
        <Change {...p} light />
      </div>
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
