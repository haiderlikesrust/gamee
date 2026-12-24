'use client'

import { useRef, useState, type ReactNode } from 'react'
import { cx } from '@/components/ui'
import { describeTime, whereWords } from '@/lib/rules'
import type { Rule } from '@/lib/types'
import { asItRuns, useDesk, waysNow } from './context'
import { ruleLine } from './chapters'
import { Chevron, Switch } from './fields'
import { BinIcon, CloseIcon, CopyIcon, PeopleIcon, PlusIcon, TickIcon, WaitIcon } from './icons'
import { atMost, canSayWhere, limitPart, ruleStatus, thenPart, whenPart, whoPart, withLimit, type PartId } from './rule-parts'
import { ThenPicker, WhenPicker, WherePicker, WhoPicker } from './rule-pickers'
import { LimitPicker, TimePicker } from './rule-time'

/** One rule, as the sentence players read. Every part of it is a button. */
export function RuleRow({ rule: r, fresh, brief, onChange, onCopy, onRemove }: { rule: Rule; /** It was just added. */ fresh: boolean; /** Only its sentence, until somebody opens it. */ brief: boolean; onChange: (r: Rule) => void; onCopy?: () => void; onRemove: () => void }) {
  const desk = useDesk(), { game, terms, plugins, problem, openRow, book: { economy } } = desk
  const ways = waysNow(desk)
  const says = canSayWhere(r.when) && (ways.length > 0 || !!r.counts)
  const [open, setOpen] = useState<PartId | 'more' | null>(null)
  const parts = useRef(new Map<PartId | 'more', HTMLButtonElement>())
  const { fees, shop, rulePay } = asItRuns(desk).treasury
  const status = ruleStatus(r, game, !!plugins['collector-crypt'], fees.prizes + shop.prizes > 0 || (game.live?.treasury.pots.prizes.usd ?? 0) > 0, rulePay.hours, ways)
  const wrong = ['when', 'who', 'then', 'limit', 'time'].map((k) => problem(`rules.${r.id}.${k}`))
  const [badWhen, badWho, badThen, badLimit, badTime] = wrong
  const when = whenPart(r.when, terms)
  const hold = (id: PartId | 'more') => (el: HTMLButtonElement | null) => { if (el) parts.current.set(id, el); else parts.current.delete(id) }
  const chip = (id: PartId | 'more') => ({ ref: hold(id), open: open === id, onClick: () => setOpen(id) })
  const at = (id: PartId | 'more') => ({ anchor: parts.current.get(id) ?? null, onClose: () => setOpen(null) })
  const edit = (next: Partial<Rule>) => onChange(withLimit({ ...r, ...next, ...(next.when && !canSayWhere(next.when) && { counts: undefined }) }))

  if (brief) {
    const bad = wrong.some(Boolean)
    return (
      <li>
        <button type="button" aria-expanded={false} data-problem={bad ? '' : undefined} onClick={() => openRow(r.id)} className="flex min-h-14 w-full items-center gap-3 rounded-[18px] bg-sunken px-4 py-3 text-left transition hover:bg-line/70 sm:px-5 dark:bg-line/40 dark:hover:bg-line/70">
          <span title={status.why} className={cx('shrink-0', status.is === 'works' ? 'text-up' : status.is === 'never' || bad ? 'text-down' : 'text-ink-3')}>{status.is === 'works' && !bad ? <TickIcon /> : status.is === 'waits' && !bad ? <WaitIcon /> : <CloseIcon />}<span className="sr-only">{status.why}</span></span>
          <span className={cx('num min-w-0 flex-1 leading-snug', bad ? 'font-medium text-down' : !r.on && 'text-ink-3')}>{bad ? 'Needs a fix. ' : ''}{ruleLine(r, terms)}</span>
          <Chevron className="size-5 shrink-0 text-ink-3" />
        </button>
      </li>
    )
  }

  return (
    <li className={cx('rounded-[22px] bg-sunken px-4 pb-3 pt-4 transition-colors sm:px-6 sm:pt-4 dark:bg-line/40', fresh && 'animate-unfold')}>
      <p className={cx('text-lg sm:text-xl', !r.on && 'opacity-45')}>
        {when.lead && `${when.lead} `}
        <Chip {...chip('when')} label="When" bad={badWhen} waits={r.when.on === 'words'}>{when.text}</Chip>
        {' for '}
        <Chip {...chip('who')} label="For whom" bad={badWho} after=",">{whoPart(r.who, terms)}</Chip>{' '}
        {r.then.map((t, i) => (
          <span key={i}>
            {i > 0 && i === r.then.length - 1 && 'and '}
            <Chip {...chip(i)} label="What happens" coin={t.do === 'coins'} bad={badThen} waits={t.do === 'words'} after={i === r.then.length - 2 ? '' : ','}>{thenPart(t, terms)}</Chip>{' '}
          </span>
        ))}
        <Chip {...chip('limit')} label="How often" bad={badLimit} after=".">{limitPart(r)}</Chip>
        {says && r.counts && <>{' Only '}<Chip {...chip('where')} label="Where it counts" after=".">{whereWords(r.counts)}</Chip></>}
        {r.time && <>{' Only '}<Chip {...chip('time')} label="From when to when" bad={badTime} after=".">{describeTime(r)?.replace(/\bNaN\b/g, '...')}</Chip></>}
      </p>
      {wrong.some(Boolean) && <p className="mt-1 text-[15px] font-medium text-down">{[...new Set(wrong.filter(Boolean))].join(' ')}</p>}
      {atMost(r) && !badLimit && <p className="num mt-1 text-[15px] text-ink-2">{atMost(r)}</p>}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className={cx('flex min-w-0 flex-1 basis-60 items-start gap-2 text-[15px]', status.is === 'works' ? 'text-up' : status.is === 'never' ? 'text-down' : 'text-ink-2')}>
          {status.is === 'works' ? <TickIcon className="mt-0.5 size-5 shrink-0" /> : status.is === 'waits' ? <WaitIcon className="mt-0.5 size-5 shrink-0" /> : null}
          <span>{status.why}</span>
        </p>
        <div className="-mr-2 flex items-center gap-0.5 max-sm:ml-auto">
          {r.then.length < 3 && <Tool ref={hold('more')} label="Add something else that happens" onClick={() => setOpen('more')}><PlusIcon /></Tool>}
          {says && !r.counts && <Tool ref={hold('where')} label="Only alone, or only with others" onClick={() => setOpen('where')}><PeopleIcon /></Tool>}
          {!r.time && <Tool ref={hold('time')} label="Only for some time" onClick={() => setOpen('time')}><WaitIcon /></Tool>}
          {onCopy && <Tool label="Make a copy" onClick={onCopy}><CopyIcon /></Tool>}
          <Tool label="Remove this rule" onClick={onRemove}><BinIcon /></Tool>
          <label className="grid h-11 cursor-pointer place-items-center px-2"><Switch aria-label="This rule is on" checked={r.on} onChange={(e) => onChange({ ...r, on: e.target.checked })} /></label>
        </div>
      </div>
      {open === 'when' && <WhenPicker {...at('when')} value={r.when} onChange={(w) => edit({ when: w })} />}
      {open === 'who' && <WhoPicker {...at('who')} value={r.who} coins={r.then.some((t) => t.do === 'coins')} onChange={(who) => edit({ who })} />}
      {open === 'where' && <WherePicker {...at('where')} rule={r} onChange={(counts) => { const { counts: _old, ...rest } = r; onChange(counts ? { ...rest, counts } : rest) }} />}
      {open === 'limit' && <LimitPicker {...at('limit')} rule={r} onChange={(limit) => edit({ limit })} />}
      {open === 'time' && <TimePicker {...at('time')} rule={r} onChange={(time) => { const { time: _old, ...rest } = r; onChange(withLimit(time ? { ...rest, time } : rest)) }} />}
      {typeof open === 'number' && r.then[open] && (
        <ThenPicker {...at(open)} value={r.then[open]} when={r.when} onChange={(t) => edit({ then: r.then.map((x, i) => (i === open ? t : x)) })} onRemove={r.then.length > 1 ? () => edit({ then: r.then.filter((_, i) => i !== open) }) : undefined} />
      )}
      {open === 'more' && <ThenPicker {...at('more')} title="What else happens?" value={undefined} when={r.when} onChange={(t) => { edit({ then: [...r.then, t] }); setOpen(r.then.length) }} />}
    </li>
  )
}

function Chip({ ref, label, open, bad, coin, waits, after, onClick, children }: { ref: (el: HTMLButtonElement | null) => void; label: string; open: boolean; bad?: string; /** Butter yellow is for the coin only. */ coin?: boolean; waits?: boolean; /** A comma stays with its part when the line breaks. */ after?: string; onClick: () => void; children: ReactNode }) {
  return (
    <span className="whitespace-nowrap"><button ref={ref} type="button" aria-haspopup="dialog" aria-expanded={open} aria-invalid={bad ? true : undefined} title={label} onClick={onClick}
      className={cx('num my-1 max-w-[calc(100%-0.6em)] whitespace-normal rounded-[12px] px-2.5 py-1.5 text-left max-sm:py-2.5 font-semibold leading-snug transition-colors', coin ? 'bg-coin-soft hover:bg-coin/60' : 'bg-surface hover:bg-line dark:bg-line dark:hover:bg-line/60',
        waits && 'underline decoration-ink-3 decoration-dotted decoration-2 underline-offset-4', open && 'outline-[2.5px] outline-ink', bad && 'outline-2 outline-down')}>
      <span className="sr-only">{label}: </span>{children}
    </button>{after}</span>
  )
}

const Tool = ({ ref, label, onClick, children }: { ref?: (el: HTMLButtonElement | null) => void; label: string; onClick: () => void; children: ReactNode }) => (
  <button ref={ref} type="button" aria-label={label} title={label} onClick={onClick} className="grid size-11 place-items-center rounded-full text-ink-3 transition hover:bg-surface hover:text-ink dark:hover:bg-line">{children}</button>
)
