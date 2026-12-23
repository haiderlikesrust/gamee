'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { BinIcon, PenIcon, PlusIcon } from '@/components/rules/icons'
import { Button, cx } from '@/components/ui'
import { asSentence } from '@/lib/brief'
import type { Meant, Problem } from './check'

// Lines of the brief that can be read, changed, taken out and added, on the create page and in the studio.

const round = 'grid size-11 shrink-0 place-items-center rounded-full text-ink-3 transition hover:bg-line/60 hover:text-ink'

type Save = (text: string, /** They mean something else by words that sound impossible. */ meant?: Meant[]) => void
type Check = (text: string) => Promise<Problem | null>

/** One field with Save and Cancel. `check` can answer with a sentence about why the line does not work. */
function Write({ label, value = '', max, rows = 1, save, onSave, onCancel, check, placeholder }: {
  label: string; value?: string; max: number; rows?: number; save: string; placeholder?: string
  onSave: Save; onCancel: () => void; check?: Check
}) {
  const id = useId()
  const [text, setText] = useState(value)
  const [wrong, setWrong] = useState<Problem | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const b = box.current; b?.focus(); b?.setSelectionRange(b.value.length, b.value.length) }, [])
  const done = async () => {
    const said = text.replace(/\s+/g, ' ').trim()
    if (said.length < 2 || said === value) return onCancel()
    if (check) {
      setBusy(true)
      const problem = await check(said)
      setBusy(false)
      if (problem) { setWrong(problem); box.current?.focus(); return }
    }
    onSave(asSentence(said))
  }
  return (
    <div className="w-full py-1.5">
      <label htmlFor={id} className="sr-only">{label}</label>
      <textarea ref={box} id={id} rows={rows} maxLength={max} value={text} placeholder={placeholder} aria-invalid={!!wrong} aria-describedby={wrong ? `${id}-note` : undefined}
        onChange={(e) => { setText(e.target.value); setWrong(null) }}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void done() } }}
        className="block min-h-12 w-full resize-y rounded-control bg-surface px-4 py-3 leading-relaxed text-ink outline-2 outline-line outline-solid transition focus-visible:outline-ink aria-invalid:outline-down dark:bg-bg/60" />
      {wrong && <p id={`${id}-note`} role="alert" className="mt-1.5 text-[15px] text-down">{wrong.says}</p>}
      <div className="mt-2 flex flex-wrap gap-2"><Button tone="ink" size="sm" className="h-11!" busy={busy} onClick={() => void done()}>{save}</Button>{wrong?.meant && <Button size="sm" className="h-11! bg-surface!" onClick={() => onSave(asSentence(text), wrong.meant)}>I did not mean it that way</Button>}<Button tone="ghost" size="sm" className="h-11!" onClick={onCancel}>Cancel</Button></div>
    </div>
  )
}

/** Puts the focus back on what opened the field. */
function useReturn(open: boolean) {
  const button = useRef<HTMLButtonElement>(null)
  const was = useRef(open)
  useEffect(() => { if (was.current && !open) button.current?.focus(); was.current = open }, [open])
  return button
}

export function Line({ text, what, max, rows, note, onSave, onRemove, check, big }: {
  text: string; /** For a screen reader: "Change the line". */ what: string; max: number; rows?: number; note?: ReactNode; big?: boolean
  onSave: Save; onRemove?: () => void; check?: Check
}) {
  const [open, setOpen] = useState(false)
  const pen = useReturn(open)
  if (open) return <Write label={what} value={text} max={max} rows={rows} save="Save" check={check} onCancel={() => setOpen(false)} onSave={(t, m) => { setOpen(false); onSave(t, m) }} />
  return (
    <div className="flex items-start gap-1">
      <div className={cx('min-w-0 flex-1 py-2.5 leading-relaxed [overflow-wrap:anywhere]', big && 'text-lg')}>{text}{note && <span className="mt-0.5 block text-[15px] text-ink-2">{note}</span>}</div>
      <button ref={pen} type="button" className={round} aria-label={`Change: ${text.slice(0, 60)}`} onClick={() => setOpen(true)}><PenIcon /></button>
      {onRemove && <button type="button" className={cx(round, '-mr-2')} aria-label={`Take out: ${text.slice(0, 60)}`} onClick={onRemove}><BinIcon /></button>}
    </div>
  )
}

export function AddLine({ children, label, placeholder, max, onAdd, check, full }: {
  children: ReactNode; label: string; placeholder: string; max: number; onAdd: Save; check?: Check; /** Said instead of the button. */ full?: string | null
}) {
  const [open, setOpen] = useState(false)
  const button = useReturn(open)
  if (full) return <p className="py-2.5 text-[15px] text-ink-3">{full}</p>
  if (open) return <Write label={label} max={max} save="Add" placeholder={placeholder} check={check} onCancel={() => setOpen(false)} onSave={(t, m) => { setOpen(false); onAdd(t, m) }} />
  return <button ref={button} type="button" onClick={() => setOpen(true)} className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-full pl-2 pr-4 text-left text-[15px] font-semibold text-ink-2 transition hover:text-ink"><PlusIcon className="size-5 shrink-0" />{children}</button>
}

/** A part of the brief with its lines. */
export function Lines({ title, text, children }: { title: string; text?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="mt-7 first:mt-0">
      <h4 id={id} className="text-balance font-sans! text-[17px] font-semibold leading-snug tracking-normal!">{title}</h4>
      {text && <p className="mt-0.5 text-pretty text-[15px] text-ink-2">{text}</p>}
      <div className="mt-1.5 divide-y divide-line">{children}</div>
    </section>
  )
}
