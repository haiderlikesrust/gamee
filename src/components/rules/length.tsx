'use client'

import { useId, useState, type ReactNode } from 'react'
import { cx } from '@/components/ui'
import { UNITS } from '@/lib/limits'
import { Choice, Stepper, TextButton } from './fields'
import { inUnit, lengthFrom, MINUTE, msOf, type Length, type Stop, type Unit } from './lengths'

const NAMES: Record<Unit, string> = { minute: 'minutes', hour: 'hours', day: 'days', week: 'weeks' }

interface LengthProps<P> {
  label: string; value: Length; onChange: (next: Length) => void; units: Unit[]
  /** Milliseconds. */ min: number; max: number
  /** What it comes to, in one sentence. */ says?: ReactNode
  /** Said instead, as long as it does not work. */ stop?: Stop<P> | null
  onFix?: (patch: P) => void
  /** An empty field is only a mistake once everything has been checked. */ checked?: boolean
  /** Why it cannot be shorter. Said when it is as short as it can be. */ minText?: string
}

/**
 * How long something takes: a number between two buttons, and what it is counted in. The same everywhere a time is chosen.
 * Under it stands in words what comes out, or why it does not work and what would.
 */
export function LengthField<P = never>({ label, value, onChange, units, min, max, says, stop, onFix, checked, minText }: LengthProps<P>) {
  const id = useId()
  const { n, unit } = value
  const [least, most] = [Math.max(Math.ceil(min / UNITS[unit]), 1), Math.floor(max / UNITS[unit])]
  const empty = !Number.isFinite(n), ms = msOf(value)
  // The number field only takes what its unit allows, so what is left to say is a number that is still being typed.
  const small = !empty && ms < min
  const wrong = stop?.text ?? (small ? minText ?? 'That is too short.' : null)
  return (
    <div role="group" aria-labelledby={id} className="min-w-0">
      <p id={id} className="mb-1.5 text-sm font-semibold">{label}</p>
      <div className="flex flex-wrap gap-2">
        <Stepper label={`${label}, how many ${NAMES[unit]}`} value={n} min={least} max={most} step={unit === 'minute' ? 5 : 1} onChange={(next) => onChange({ n: next, unit })} className="min-w-[148px] flex-1" aria-describedby={`${id}-says`} aria-invalid={wrong || (empty && checked) ? true : undefined} />
        <Choice label={`${label}, counted in`} hideLabel value={unit} options={units.map((u) => ({ id: u, name: NAMES[u] }))} onChange={(next) => onChange(inUnit(value, next, min, max))} className="min-w-[248px] flex-[1.7]" />
      </div>
      <div id={`${id}-says`} aria-live="polite" className="num mt-1.5 min-h-5 text-pretty text-[14px] leading-snug">
        {wrong ? <Fixes stop={{ text: wrong, fixes: stop?.fixes ?? [] }} onFix={onFix} />
          : empty && checked ? <p className="text-down">Enter a number.</p>
            : <p className="text-ink-2">{says}{minText && ms === min && ` ${minText}`}</p>}
      </div>
    </div>
  )
}

/** Why something does not work, with a button for everything that would. */
export function Fixes<P>({ stop, onFix, className }: { stop: Stop<P>; onFix: ((patch: P) => void) | undefined; className?: string }) {
  return (
    <div data-problem="" tabIndex={-1} className={cx('text-down outline-none', className)}>
      <p>{stop.text}</p>
      {onFix && stop.fixes.length > 0 && <p className="flex flex-wrap gap-x-5">{stop.fixes.map((f) => <TextButton key={f.label} className="text-down! decoration-current!" onClick={() => onFix(f.patch)}>{f.label}</TextButton>)}</p>}
    </div>
  )
}

/** The same for something that is kept in minutes. What it is counted in is only a matter of how it was typed. */
export function MinutesField<P = never>({ value, onChange, units = ['minute', 'hour', 'day'], min, max, ...rest }: Omit<LengthProps<P>, 'value' | 'onChange' | 'units' | 'min' | 'max'> & {
  /** NaN while it is empty. */ value: number; onChange: (minutes: number) => void; units?: Unit[]; /** Minutes. */ min: number; max: number
}) {
  const [unit, setUnit] = useState<Unit>(() => (Number.isFinite(value) ? lengthFrom(value * MINUTE, units).unit : units[0]!))
  const n = (value * MINUTE) / UNITS[unit]
  // Changed from somewhere else, for example by a button that offers what would work.
  const shown: Length = Number.isFinite(n) && !Number.isInteger(n) ? lengthFrom(value * MINUTE, units) : { n, unit }
  return <LengthField {...rest} units={units} min={min * MINUTE} max={max * MINUTE} value={shown} onChange={(next) => { setUnit(next.unit); onChange(Math.round(msOf(next) / MINUTE)) }} />
}
