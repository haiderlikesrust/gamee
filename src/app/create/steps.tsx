import type { Ref } from 'react'
import { cx } from '@/components/ui'
import { STEPS, type Step } from './form'

const TITLES: Record<Step, { long: string; short: string }> = { coin: { long: 'Your coin', short: 'Coin' }, game: { long: 'Your game', short: 'Game' }, rules: { long: 'Your rules', short: 'Rules' } }

/** The title of the open step stands large, the others wait next to it. */
export function StepNav({ step, title, onGo }: { step: Step; title: Ref<HTMLHeadingElement>; onGo: (s: Step) => void }) {
  return (
    <nav aria-label="Steps" className="mb-6 sm:mb-9">
      <ol className="flex items-center justify-between gap-x-3 sm:justify-start sm:gap-x-10">
        {STEPS.map((s, i) => {
          const on = s === step
          const label = (
            <>
              <span aria-hidden className={cx('num grid size-8 shrink-0 place-items-center rounded-full font-display text-lg font-semibold tracking-normal sm:size-11 sm:text-xl', on ? 'bg-ink text-bg' : 'bg-sunken text-ink-2 dark:bg-line/60')}>{i + 1}</span>
              <span><span className={cx(on ? 'inline' : 'hidden md:inline')}>{TITLES[s].long}</span>{!on && <span className="md:hidden">{TITLES[s].short}</span>}</span>
            </>
          )
          const size = 'text-xl leading-[1.1] tracking-[-0.02em] min-[380px]:text-[22px] sm:text-4xl lg:text-[44px]'
          return (
            <li key={s}>
              {on ? <h1 ref={title} id="step-title" tabIndex={-1} aria-current="step" className={cx('flex min-h-11 items-center gap-2 rounded-xl sm:gap-3.5', size)}>{label}</h1>
                : <button type="button" onClick={() => onGo(s)} className={cx('flex min-h-11 items-center gap-2 rounded-xl font-display font-semibold text-ink-3 transition hover:text-ink sm:gap-3.5', size)}>{label}</button>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
