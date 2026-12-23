'use client'

import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { cx, Field } from '@/components/ui'

// The controls every chapter is made of. Large enough for a thumb, and all of them work with the keyboard.

export const fieldClass = (base: string, extra = '') => cx(base, 'h-12', extra)

export function Chevron({ open, className }: { open?: boolean; className?: string }) {
  return <svg viewBox="0 0 16 16" className={cx('size-4 shrink-0 transition-transform duration-200 ease-soft', open && 'rotate-180', className)} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m4 6 4 4 4-4" /></svg>
}

export function Select({ className, ...rest }: ComponentProps<'select'>) {
  return (
    <span className="relative block">
      <select {...rest} className={cx(className, 'cursor-pointer appearance-none truncate pr-10')} />
      <Chevron className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
    </span>
  )
}

/** On or off, right away. The words next to it are the caller's: put it in a label, or name it with aria-labelledby. */
export function Switch({ className, ...rest }: Omit<ComponentProps<'input'>, 'type' | 'role'>) {
  return (
    <input type="checkbox" role="switch" {...rest}
      className={cx('relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-ink-3 transition before:absolute before:left-1 before:top-1 before:size-5 before:rounded-full before:bg-surface before:transition-transform checked:bg-ink checked:before:translate-x-5 disabled:cursor-default disabled:opacity-40', className)} />
  )
}

/** Brings the first field with a problem into view and puts the cursor in it. */
export function showProblem(root = 'main') {
  const el = document.querySelector<HTMLElement>(`${root} [aria-invalid="true"], ${root} [data-problem]`)
  el?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  el?.focus({ preventScroll: true })
}

// ---- Numbers ----------------------------------------------------------------

const TIMES: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 }
/** "25,000", "25k" and "1.5m" are all numbers here. Empty is NaN, never a silent 0. */
export function readNumber(text: string, decimals = false): number {
  const t = text.trim().toLowerCase().replace(/\s/g, '')
  // A comma in front of one or two last digits is how half of Europe writes cents.
  const plain = decimals && /^\d*,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '')
  const m = /^(\d*\.?\d*)([kmb])?$/.exec(plain)
  if (!m || !/\d/.test(m[1]!)) return NaN
  const n = Number(m[1]) * (m[2] ? TIMES[m[2]]! : 1)
  return m[2] ? Math.round(n * 1e6) / 1e6 : n
}
const show = (n: number) => (Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: 6 }) : '')

/** Regroups digits when you leave the field, never while typing. */
export function NumberInput({ value, onChange, decimals, className, onBlur, ...rest }: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & { value: number; onChange: (n: number) => void; decimals?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <input {...rest} className={cx('num', className)} inputMode={decimals ? 'decimal' : 'numeric'} autoComplete="off" value={text ?? show(value)}
      onBlur={(e) => { setText(null); onBlur?.(e) }}
      onChange={(e) => {
        const next = e.target.value.replace(/[^\d.,kmb]/gi, '')
        setText(next)
        onChange(readNumber(next, decimals))
      }} />
  )
}

/** Shows its problem once somebody has left it, or when everything has been checked. */
function useLeft(error: string | undefined, checked: boolean) {
  const [left, setLeft] = useState(false)
  return { error: left || checked ? error : undefined, onBlur: () => setLeft(true) }
}

export function NumberField({ label, hint, error, checked, value, onChange, unit, before, decimals, onFocus }: {
  label: string; hint?: ReactNode; error?: string; checked: boolean; value: number; onChange: (n: number) => void
  /** Stands behind the number, for example the ticker. */ unit?: string; /** Stands in front, for example $. */ before?: string; decimals?: boolean; onFocus?: () => void
}) {
  const seen = useLeft(error, checked)
  return (
    <Field label={label} hint={hint} error={seen.error}>
      {(p) => (
        <span className="relative block">
          {before && <span aria-hidden className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-2">{before}</span>}
          <NumberInput {...p} value={value} decimals={decimals} onChange={onChange} onBlur={seen.onBlur} onFocus={onFocus} className={fieldClass(p.className, cx(before && 'pl-8!', unit && 'pr-20!'))} />
          {unit && <span aria-hidden className="pointer-events-none absolute right-4 top-1/2 max-w-16 -translate-y-1/2 truncate text-sm text-ink-3">{unit}</span>}
        </span>
      )}
    </Field>
  )
}

/** How much room is left, once that matters. */
export const countOf = (text: string, max: number) => (text.length > max * 0.7 ? `${text.length} of ${max}` : undefined)

export function TextField({ label, hint, error, checked, value, onChange, max, placeholder, rows, autoFocus }: { label: string; hint?: ReactNode; error?: string; checked: boolean; value: string; onChange: (v: string) => void; max: number; placeholder?: string; rows?: number; /** It opened because somebody pressed something. */ autoFocus?: boolean }) {
  const seen = useLeft(error, checked)
  return (
    <Field label={label} hint={hint} error={seen.error}>
      {(p) => (rows
        ? <textarea {...p} autoFocus={autoFocus} rows={rows} maxLength={max} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} onBlur={seen.onBlur} className={cx(p.className, 'block resize-y py-3 leading-relaxed')} />
        : <input {...p} autoFocus={autoFocus} maxLength={max} placeholder={placeholder} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} onBlur={seen.onBlur} className={fieldClass(p.className)} />)}
    </Field>
  )
}

/** Runs once on a press, and again and again while it is held down. */
function useHold(act: () => void) {
  const latest = useRef(act)
  latest.current = act
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef(false)
  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button) return
      held.current = false
      const again = (wait: number) => { timer.current = setTimeout(() => { held.current = true; latest.current(); again(70) }, wait) }
      again(420)
    },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => { if (held.current) held.current = false; else latest.current() },
  }
}

const Sign = ({ plus }: { plus?: boolean }) => <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d={plus ? 'M8 3v10M3 8h10' : 'M3 8h10'} /></svg>
const stepClass = 'grid size-11 shrink-0 touch-manipulation place-items-center rounded-[13px] text-ink-2 transition hover:bg-surface hover:text-ink active:scale-95 disabled:pointer-events-none disabled:opacity-30 dark:hover:bg-line'

/** A number between two buttons. The buttons keep going while they are held down. */
export function Stepper({ label, value, onChange, min, max, step = 1, suffix, className, onFocus, decimals, ...rest }: {
  label: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; suffix?: string; className?: string; onFocus?: () => void; decimals?: boolean
  id?: string; 'aria-describedby'?: string; 'aria-invalid'?: true
}) {
  // From an empty field the first press goes to the smallest number.
  const go = (by: number) => onChange(Number.isFinite(value) ? Math.min(Math.max(Math.round((value + by) * 1000) / 1000, min), max) : min)
  /** Whether there was a number when somebody came to the field. One that was left empty stays empty. */
  const had = useRef(false)
  const less = useHold(() => go(-step)), more = useHold(() => go(step))
  return (
    <span className={cx('inline-flex h-12 items-center rounded-control bg-sunken p-0.5 dark:bg-line/50', rest['aria-invalid'] && 'outline-2 outline-down', className)} onFocus={onFocus} onPointerDownCapture={onFocus}>
      <button type="button" aria-label={`Less, ${label}`} disabled={value <= min} className={stepClass} {...less}><Sign /></button>
      <span className="relative flex min-w-0 flex-1 items-center justify-center">
        <NumberInput {...rest} aria-label={label} decimals={decimals} value={value} onChange={(n) => onChange(Number.isFinite(n) ? Math.min(n, max) : n)} onFocus={() => { had.current = Number.isFinite(value) }} onBlur={() => { if (value < min || (had.current && !Number.isFinite(value))) onChange(min) }}
          onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); go((e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1)) } }}
          className={cx('h-11 w-full min-w-0 rounded-[13px] bg-transparent text-center text-[17px] font-semibold outline-none focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink dark:focus-visible:bg-line', suffix && 'pr-3')} />
        {suffix && <span aria-hidden className="pointer-events-none absolute right-1 text-sm text-ink-3">{suffix}</span>}
      </span>
      <button type="button" aria-label={`More, ${label}`} disabled={value >= max} className={stepClass} {...more}><Sign plus /></button>
    </span>
  )
}

/** A slider with a mark where the game itself stands. */
export function Slider({ value, onChange, min, max, step, start, className, ...rest }: { value: number; onChange: (n: number) => void; min: number; max: number; step: number; start?: number; className?: string; id?: string; 'aria-label'?: string; 'aria-describedby'?: string; 'aria-valuetext'?: string }) {
  const at = (n: number) => `calc(${((Math.min(Math.max(n, min), max) - min) / (max - min)) * 100}% + ${12 - ((Math.min(Math.max(n, min), max) - min) / (max - min)) * 24}px)`
  return (
    <span className={cx('relative flex h-11 items-center', className)}>
      <span aria-hidden className="absolute inset-x-0 h-2 rounded-full bg-sunken dark:bg-line" />
      <span aria-hidden className="absolute left-0 h-2 rounded-full bg-ink" style={{ width: at(Number.isFinite(value) ? value : min) }} />
      {start !== undefined && <span aria-hidden className="absolute top-1/2 h-5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-3 ring-2 ring-surface" style={{ left: at(start) }} />}
      <input {...rest} type="range" min={min} max={max} step={step} value={Number.isFinite(value) ? value : min} onChange={(e) => onChange(e.target.valueAsNumber)} className="slider relative w-full" />
    </span>
  )
}

/** One of a few, all of them visible. */
export function Choice<T extends string | number>({ label, value, onChange, options, hint, hideLabel, className }: { label: string; value: T; onChange: (v: T) => void; options: { id: T; name: string; note?: string }[]; hint?: ReactNode; hideLabel?: boolean; className?: string }) {
  const name = useId()
  // Many of them stand in columns on a phone, so that no line ends up with a lonely one.
  const columns = options.length > 4 && (options.some((o) => o.name.length > 9) ? 'max-sm:grid max-sm:grid-cols-2' : 'max-sm:grid max-sm:grid-cols-3')
  return (
    <fieldset className={cx('min-w-0', className)}>
      <legend className={hideLabel ? 'sr-only' : 'mb-1.5 text-sm font-semibold'}>{label}</legend>
      <div className={cx('flex w-full flex-wrap gap-1 rounded-control bg-sunken p-1 dark:bg-line/50', columns)}>
        {options.map((o) => (
          <label key={o.id} className="flex min-h-10 flex-1 cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-[13px] px-2 py-1 text-center text-sm font-semibold text-ink-2 outline-ink transition hover:text-ink has-checked:bg-surface has-checked:text-ink has-focus-visible:outline-[2.5px] dark:has-checked:bg-line">
            <input type="radio" name={name} className="sr-only" checked={o.id === value} onChange={() => onChange(o.id)} />
            {o.name}
          </label>
        ))}
      </div>
      {hint && <p className="mt-1.5 text-[13px] text-ink-3">{hint}</p>}
    </fieldset>
  )
}

/** A switch with its words. note says what it means right now. */
export function Toggle({ label, note, checked, onChange }: { label: string; note?: ReactNode; checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId()
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-4">
      <Switch checked={checked} aria-labelledby={id} aria-describedby={note ? `${id}-note` : undefined} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 pt-0.5"><span id={id} className="block font-semibold">{label}</span>{note && <span id={`${id}-note`} className="block text-[15px] text-ink-2">{note}</span>}</span>
    </label>
  )
}

/** Quiet words that do something. */
export function TextButton({ className, ...rest }: ComponentProps<'button'>) {
  return <button type="button" {...rest} className={cx('-mx-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-left text-[15px] font-semibold text-ink-2 underline decoration-line decoration-2 underline-offset-[5px] transition hover:text-ink hover:decoration-ink-3', className)} />
}

/** Fields most people leave alone. Opens by itself when one of them needs attention. */
export function More({ label = 'More', open: wanted, children }: { label?: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(!!wanted)
  useEffect(() => { if (wanted) setOpen(true) }, [wanted])
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-2 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-[15px] font-semibold text-ink-2 transition hover:text-ink">{label}<Chevron open={open} /></button>
      {open && <div className="animate-unfold pt-3">{children}</div>}
    </div>
  )
}

// ---- Days and times ------------------------------------------------------------

const two = (n: number) => String(n).padStart(2, '0')
/** What a datetime-local field shows, in the time zone of this computer. */
const toLocal = (ts: number | undefined) => {
  if (!ts || !Number.isFinite(ts)) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`
}
export const zoneName = () => Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ')

export function TimeField({ label, hint, error, checked, value, onChange, optional }: { label: string; hint?: ReactNode; error?: string; checked: boolean; value: number | undefined; onChange: (ts: number | undefined) => void; optional?: boolean }) {
  const seen = useLeft(error, checked)
  return (
    <Field label={label} hint={hint} error={seen.error}>
      {(p) => (
        <span className="relative block">
          <input {...p} type="datetime-local" value={toLocal(value)} onBlur={seen.onBlur} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).getTime() : optional ? undefined : NaN)} className={fieldClass(p.className, cx('num scheme-light dark:scheme-dark', optional && value !== undefined && 'pr-12'))} />
          {optional && value !== undefined && <button type="button" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => onChange(undefined)} className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-xl bg-sunken text-ink-3 hover:text-ink dark:bg-transparent"><svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="m3.5 3.5 9 9m0-9-9 9" /></svg></button>}
        </span>
      )}
    </Field>
  )
}
