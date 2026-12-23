'use client'

import { useEffect, useRef, useState } from 'react'
import { CheckIcon, PauseIcon, PlayIcon, SparkIcon } from './game/icons'
import { needsAi, next, optionText, OPTIONS, PARTS, pieces, put, ruleAt, type Part, type Picked } from './rule-options'
import { cx } from './ui'

const START: Picked = { when: 0, who: 1, then: 0, limit: 0 }
const EVERY = 3200
const NAMES: Record<Part, string> = { when: 'When it happens', who: 'Who it is for', then: 'What happens', limit: 'How often' }

/** True while the element is on screen, so nothing moves where nobody looks. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting), { threshold: 0.4 })
    if (ref.current) o.observe(ref.current)
    return () => o.disconnect()
  }, [])
  return [ref, seen] as const
}

/** A rule in one sentence. Every part is a button, and pressing it puts in the next thing that is possible. */
function Sentence({ picked, active, onPick, className }: { picked: Picked; /** The part whose options are open below. */ active?: Part; onPick: (part: Part) => void; className?: string }) {
  const text = pieces(ruleAt(picked)!)
  return (
    <p className={cx('font-display font-semibold tracking-[-0.02em]', className)}>
      {PARTS.map((part) => (
        <span key={part}>
          <button type="button" onClick={() => onPick(part)} aria-label={`${text[part]} ${active === undefined ? 'Change' : 'Choose'}: ${NAMES[part].toLowerCase()}`} aria-expanded={active === undefined ? undefined : active === part}
            className={cx('inline cursor-pointer rounded-lg text-left decoration-[0.08em] underline underline-offset-[0.18em] transition-[text-decoration-color] duration-200 hover:decoration-ink', active === part ? 'decoration-ink' : 'decoration-ink-3/45')}>
            <span key={text[part]} className="animate-swap">{text[part]}</span>
          </button>{' '}
        </span>
      ))}
    </p>
  )
}

function Works({ picked }: { picked: Picked }) {
  const ai = needsAi(ruleAt(picked)!)
  return (
    <p className="flex items-center gap-2.5 text-[17px] text-ink-2">
      <span className={cx('grid size-7 shrink-0 place-items-center rounded-full', ai ? 'bg-sunken text-ink-2 dark:bg-line' : 'bg-up-soft text-up')}>{ai ? <SparkIcon className="size-4" /> : <CheckIcon className="size-4" />}</span>
      {ai ? 'In your own words, so the AI adds it to the game.' : 'Works the moment you save it.'}
    </p>
  )
}

/** For the home page: the sentence changes by itself until somebody takes over. */
export function RuleTeaser() {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const [picked, setPicked] = useState(START)
  const [moving, setMoving] = useState(false)
  const turn = useRef(0)
  useEffect(() => setMoving(!matchMedia('(prefers-reduced-motion: reduce)').matches), [])
  useEffect(() => {
    if (!moving || !seen) return
    const t = setInterval(() => {
      const part = (['then', 'when', 'who'] as const)[turn.current++ % 3]!
      setPicked((p) => next(p, part))
    }, EVERY)
    return () => clearInterval(t)
  }, [moving, seen])

  return (
    <div ref={ref}>
      {/* As tall as the longest sentence, so nothing below moves. */}
      <div className="min-h-[7.2em] text-[30px] leading-[1.2] sm:min-h-[4.8em] sm:text-[44px] lg:min-h-[3.6em] lg:text-[54px]">
        <Sentence picked={picked} onPick={(part) => { setMoving(false); setPicked((p) => next(p, part)) }} />
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <Works picked={picked} />
        <button type="button" onClick={() => setMoving((m) => !m)} className="-mx-3 inline-flex h-11 items-center gap-1.5 rounded-control px-3 text-[15px] font-semibold text-ink-2 transition hover:bg-sunken hover:text-ink dark:hover:bg-line/60">
          {moving ? <PauseIcon className="size-4.5" /> : <PlayIcon className="size-4.5" />}{moving ? 'Hold still' : 'Show me more'}
        </button>
      </div>
      <p role="status" className="sr-only">{moving ? '' : Object.values(pieces(ruleAt(picked)!)).join(' ')}</p>
    </div>
  )
}

/** For How it works: tapping a part opens everything that can stand there. */
export function RuleBuilder() {
  const [picked, setPicked] = useState(START)
  const [part, setPart] = useState<Part>('when')
  return (
    <div className="rounded-[36px] bg-surface p-6 sm:p-10">
      <div className="min-h-[7.2em] text-[26px] leading-[1.25] sm:min-h-[3.75em] sm:text-[36px] lg:text-[42px]">
        <Sentence picked={picked} active={part} onPick={setPart} />
      </div>
      <div className="mt-7 rounded-card bg-sunken p-4 sm:p-5 dark:bg-bg">
        <h3 id="rule-part" className="px-1 text-lg">{NAMES[part]}</h3>
        <div role="group" aria-labelledby="rule-part" className="mt-3 flex min-h-[11.5rem] flex-wrap content-start gap-2 sm:min-h-24">
          {OPTIONS[part].map((_, i) => (
            <button key={`${part}-${i}`} type="button" aria-pressed={picked[part] === i} onClick={() => setPicked((p) => put(p, part, i))}
              className={cx('min-h-11 rounded-[14px] px-4 py-2 text-left text-[15px] font-medium transition active:scale-[0.98]', picked[part] === i ? 'bg-ink text-bg' : 'bg-surface text-ink-2 hover:text-ink')}>
              {optionText(part, i)}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-6"><Works picked={picked} /></div>
      <p role="status" className="sr-only">{Object.values(pieces(ruleAt(picked)!)).join(' ')}</p>
    </div>
  )
}
