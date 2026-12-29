import type { Ref } from 'react'
import { cx } from '@/components/ui'
import { STEPS, type Step } from './form'

const TITLES: Record<Step, { long: string; short: string }> = { coin: { long: 'Your coin', short: 'Coin' }, game: { long: 'Your game', short: 'Game' }, rules: { long: 'Your rules', short: 'Rules' } }

/** The title of the open step stands large, the others wait next to it. small: in one row with the logo, on the stage. */
export function StepNav({ step, title, onGo, small }: { step: Step; title: Ref<HTMLHeadingElement>; onGo: (s: Step) => void; small?: boolean }) {
  return (
    <nav aria-label="Steps" className={small ? 'min-w-0 max-sm:mx-auto' : 'mb-6 sm:mb-9'}>
      <ol className={cx('flex items-center', small ? 'gap-x-1.5 sm:gap-x-5 lg:gap-x-6.5' : 'justify-between gap-x-3 sm:justify-start sm:gap-x-10')}>
        {STEPS.map((s, i) => {
          const on = s === step
          const label = (
            <>
              <span aria-hidden className={cx('num grid shrink-0 place-items-center rounded-full font-display font-semibold tracking-normal', small ? 'size-7 text-sm sm:size-7.5 sm:text-base' : 'size-8 text-lg sm:size-11 sm:text-xl', on ? 'bg-ink text-bg' : 'bg-sunken text-ink-2 dark:bg-line/60')}>{i + 1}</span>
              <span className={cx(small && !on && 'max-lg:sr-only')}><span className={cx(on ? 'inline' : 'hidden md:inline')}>{TITLES[s].long}</span>{!on && <span className="md:hidden">{TITLES[s].short}</span>}</span>
            </>
          )
          const size = small ? 'whitespace-nowrap text-lg leading-[1.1] tracking-[-0.015em] max-sm:min-w-9 max-sm:justify-center sm:gap-2.5! sm:text-xl' : 'text-xl leading-[1.1] tracking-[-0.02em] min-[380px]:text-[22px] sm:text-4xl lg:text-[44px]'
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
