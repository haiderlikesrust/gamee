'use client'

import Image from 'next/image'
import { Button, cx } from '@/components/ui'
import { looksDiffer, mixLine, mixName, mixWarning, secondIn, type Mix, type MixChoice } from '@/lib/mix'
import { TEMPLATES, type TemplateId } from '@/lib/types'

/**
 * Under the game it starts from, and only when the description mixes two: what was understood, and one press to put it
 * right. Whoever agrees has nothing to do. onLead: the other one leads. The page decides whether that is a choice about
 * the mix or, when they had picked the base themselves, about the base.
 */
export function MixLine({ mix, busy, onLead, onChoice }: { mix: Mix | undefined; busy?: boolean; onLead: (lead: TemplateId) => void; onChoice: (choice: MixChoice) => void }) {
  if (!mix) return null
  const { main, second } = mix, with2 = secondIn(mix) !== null, warning = mixWarning(mix)
  const [one, two] = [mixName(main), mixName(second)]
  return (
    <section aria-label="Two games in one" className="mt-2 grid animate-unfold grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 rounded-[22px] bg-sunken p-3 max-[360px]:grid-cols-1 sm:gap-x-5 sm:pr-5 dark:bg-line/50">
      <Image src={TEMPLATES[second].cover} alt="" width={176} height={99} className={cx('aspect-4/3 w-24 rounded-[14px] object-cover transition-opacity max-[360px]:hidden sm:row-span-2 sm:aspect-video sm:w-44', !with2 && 'opacity-35 grayscale')} />
      <div aria-live="polite" aria-busy={busy} className={cx('min-w-0 transition-opacity', busy && 'opacity-60')}>
        <p className="text-balance font-display text-lg font-semibold leading-tight tracking-[-0.01em] sm:text-xl">{with2 ? mixLine(mix) : `Only ${one.part}`}</p>
        <p className="mt-1 max-w-[52ch] text-pretty text-[15px] leading-snug text-ink-2">
          {with2 ? <>{mix.turned ? `You put ${one.part} first.` : 'That is how we read your description.'} You start with {one.part}, and the AI adds the other part step by step.{warning && ` ${warning}`}{looksDiffer(main, second) && ` It keeps the look of our ${TEMPLATES[main].name}.`}</>
            : <>The AI leaves {two.part} out, also where your description speaks of it.</>}
        </p>
      </div>
      {/* On a phone they stand under the picture too, or the longer ones do not fit beside it. */}
      <div className="col-span-full mt-3 flex flex-wrap gap-2 sm:col-span-1 sm:col-start-2">
        {with2 ? (
          <>
            <Button size="sm" className="h-11! bg-surface!" onClick={() => onLead(second)}>{two.lead} first</Button>
            <Button size="sm" className="h-11! bg-surface!" onClick={() => onChoice({ lead: main, only: true })}>Only {one.part}</Button>
          </>
        ) : <Button size="sm" className="h-11! bg-surface!" onClick={() => onChoice({ lead: main })}>Bring {two.part} back</Button>}
      </div>
    </section>
  )
}
