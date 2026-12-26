'use client'

import { BRAND } from '@/lib/types'
import Link from 'next/link'
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react'

// Every page is built from these. Add variants here instead of restyling in place.

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

type Tone = 'coin' | 'ink' | 'quiet' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

const TONES: Record<Tone, string> = {
  // coin = puts a coin in: launch, buy, pay. One per view.
  coin: 'bg-coin text-coin-ink hover:bg-coin-deep',
  ink: 'bg-ink text-bg hover:opacity-88',
  quiet: 'bg-sunken text-ink hover:bg-line dark:bg-line/60 dark:hover:bg-line',
  ghost: 'text-ink-2 hover:text-ink hover:bg-sunken dark:hover:bg-line/60',
  danger: 'bg-down-soft text-down hover:opacity-88',
}
const SIZES: Record<Size, string> = {
  sm: 'h-9 px-3.5 text-sm rounded-xl gap-1.5',
  md: 'h-11 px-5 text-[15px] rounded-control gap-2',
  lg: 'h-14 px-7 text-lg rounded-[20px] gap-2.5',
}
export const buttonClass = (tone: Tone, size: Size, className?: string) =>
  cx('inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-semibold transition duration-200 ease-soft active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45', TONES[tone], SIZES[size], className)

export function Button({ tone = 'quiet', size = 'md', busy, className, children, disabled, type = 'button', ...rest }: ComponentProps<'button'> & { tone?: Tone; size?: Size; busy?: boolean }) {
  return (
    <button type={type} className={buttonClass(tone, size, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy && <Spinner />}
      {children}
    </button>
  )
}

export function ButtonLink({ tone = 'quiet', size = 'md', className, ...rest }: ComponentProps<typeof Link> & { tone?: Tone; size?: Size }) {
  return <Link className={buttonClass(tone, size, className)} {...rest} />
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx('size-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)} />
}

export function Card({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cx('rounded-card bg-surface p-5 sm:p-6', className)} {...rest} />
}

/** Small status label. Use tone for meaning, never for decoration. */
export function Pill({ tone = 'plain', className, children }: { tone?: 'plain' | 'coin' | 'up' | 'down'; className?: string; children: ReactNode }) {
  const tones = { plain: 'bg-sunken text-ink-2 dark:bg-line/70', coin: 'bg-coin-soft text-ink', up: 'bg-up-soft text-up', down: 'bg-down-soft text-down' }
  return <span className={cx('inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold', tones[tone], className)}>{children}</span>
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[13px] text-ink-3">{label}</div>
      <div className="num truncate font-display text-xl font-semibold">{value}</div>
      {hint && <div className="num text-[13px] text-ink-2">{hint}</div>}
    </div>
  )
}

/** Funding and bonding progress. Filled with coin because it is money going in. */
export function Meter({ value, label, className }: { value: number; label: string; className?: string }) {
  const pct = Math.round(Math.min(Math.max(value, 0), 1) * 1000) / 10
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className={cx('h-2.5 overflow-hidden rounded-full bg-sunken dark:bg-line/70', className)}>
      <div className="h-full rounded-full bg-coin transition-[width] duration-700 ease-soft" style={{ width: `${pct === 0 ? 0 : Math.max(pct, 3)}%` }} />
    </div>
  )
}

const inputClass = 'w-full rounded-control bg-sunken px-4 text-ink outline-none transition focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-0 focus-visible:outline-ink aria-invalid:outline-2 aria-invalid:outline-solid aria-invalid:outline-down dark:bg-line/50'

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true; className: string }) => ReactNode }) {
  const id = useId()
  const note = error ?? hint
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
      {children({ id, 'aria-describedby': note ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined, className: inputClass })}
      {note && <p id={`${id}-note`} className={cx('text-[13px]', error ? 'text-down' : 'text-ink-3')}>{note}</p>}
    </div>
  )
}

export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { id: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full gap-1 overflow-x-auto rounded-[18px] bg-sunken p-1 dark:bg-line/50">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}
          className={cx('h-10 flex-1 whitespace-nowrap rounded-[14px] px-3.5 text-sm font-semibold transition', o.id === value ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-line dark:shadow-none' : 'text-ink-2 hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Modal panel. Bottom sheet on phones, centred on larger screens. Uses the native dialog for focus and Escape. */
export function Sheet({ open, onClose, title, children, wide, calm }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; /** Starts on the title instead of the first button, for a sheet that comes up while somebody is pressing keys. */ calm?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) { d.showModal(); if (calm) heading.current?.focus({ preventScroll: true }) }
    if (!open && d.open) d.close()
  }, [open, calm])
  return (
    // The browser reports a close a moment later. Then another sheet may already be open, and that one stays.
    <dialog ref={ref} aria-label={title} onClose={() => { if (open) onClose() }} onClick={(e) => e.target === ref.current && onClose()}
      className={cx('slim-scroll m-0 mt-auto max-h-[88dvh] w-full max-w-none rounded-t-[32px] bg-surface p-0 text-ink shadow-float backdrop:bg-ink/30 backdrop:backdrop-blur-[2px] open:animate-sheet-in sm:m-auto sm:rounded-[32px] dark:backdrop:bg-black/60', wide ? 'sm:w-[640px]' : 'sm:w-[440px]')}>
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 ref={heading} tabIndex={calm ? -1 : undefined} className="text-2xl outline-none">{title}</h2>
            <button type="button" aria-label="Close" onClick={onClose} className="-mr-2 -mt-1 grid size-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-sunken hover:text-ink dark:hover:bg-line/60">
              <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="m3.5 3.5 9 9m0-9-9 9" /></svg>
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  )
}

// ---- Toasts ---------------------------------------------------------------

type Toast = { id: number; tone: 'plain' | 'good' | 'bad'; text: string }
const ToastContext = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const next = useRef(1)
  const show = useCallback((text: string, tone: Toast['tone'] = 'plain') => {
    const id = next.current++
    setItems((x) => [...x.slice(-2), { id, tone, text }])
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'bad' ? 7000 : 4000)
  }, [])
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(1.25rem+var(--dock,0px))] z-50 flex flex-col items-center gap-2 px-4">
        {items.map((t) => (
          <div key={t.id} className={cx('animate-sheet-in max-w-[min(28rem,100%)] rounded-2xl px-5 py-3 text-[15px] font-medium shadow-float wrap-anywhere', t.tone === 'bad' ? 'bg-down-soft text-down' : 'bg-ink text-bg')}>{t.text}</div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

// ---- Brand ----------------------------------------------------------------

/** The name as it is drawn: both o are coins with eyes, and they look at what comes next. Inside a `group` they look back when it is pointed at. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 311 135" className={className} role="img" aria-label={BRAND.name}>
      <g fill="none" stroke="currentColor" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 65V123M91 12V90M279 18V73Q279 90 296 90H299M267 41H299" />
        <circle cx="37" cy="65" r="25" />
      </g>
      {[143, 218].map((x) => (
        <g key={x}>
          <circle cx={x} cy="65" r="36" fill="var(--coin)" />
          <circle cx={x + 11} cy="68" r="15.5" fill="var(--coin-ink)" className="transition-transform duration-300 ease-soft group-hover:-translate-x-[22px] motion-reduce:transition-none" />
        </g>
      ))}
    </svg>
  )
}

/** The coin, wherever one is shown or counted. The logo is `Wordmark`. */
export function CoinMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <circle cx="16" cy="16" r="15" fill="var(--coin)" />
      <rect x="13.25" y="7.5" width="5.5" height="17" rx="2.75" fill="var(--coin-ink)" />
    </svg>
  )
}
