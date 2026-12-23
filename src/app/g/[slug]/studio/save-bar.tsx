'use client'

import { TextButton } from '@/components/rules/fields'
import { Button, Sheet } from '@/components/ui'
import type { Changes } from './changes'

const things = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'}`

/** Slides in as soon as something is different from what players have. */
export function SaveBar({ changes, bad, onSave, onUndo }: { changes: Changes[]; bad: number; onSave: () => void; onUndo: () => void }) {
  const n = changes.reduce((sum, c) => sum + c.lines.length, 0)
  return (
    <div role="region" aria-label="Unsaved changes" className="animate-sheet-in fixed inset-x-0 bottom-0 z-20 flex justify-center px-0 sm:px-6 sm:pb-5">
      {/* Messages appear above the bar, and the end of the page can be scrolled out from under it. */}
      <style>{':root{--dock:calc(5.5rem + env(safe-area-inset-bottom))}'}</style>
      <div className="flex w-full max-w-3xl flex-wrap items-center gap-x-4 gap-y-2 bg-ink px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-3.5 text-bg shadow-float sm:rounded-[24px] sm:py-3 sm:pl-6 sm:pr-3">
        <p className="num min-w-0 flex-1 text-[17px] font-semibold leading-snug">{things(Math.max(n, 1))}, not saved yet{bad > 0 && <span className="block text-[15px] font-normal opacity-80">{bad === 1 ? 'One thing needs' : `${bad} things need`} a fix first</span>}</p>
        <button type="button" onClick={onUndo} className="h-11 rounded-control px-4 font-semibold opacity-80 transition hover:opacity-100 focus-visible:outline-bg">Undo</button>
        <Button size="lg" className="h-12! bg-bg! px-6! text-[17px]! text-ink!" onClick={onSave}>{bad ? 'Show me' : 'Save'}</Button>
      </div>
    </div>
  )
}

/** The last look before it counts: what players will read, sorted by when it starts. */
export function SaveSheet({ open, changes, busy, error, onMeant, onClose, onSave }: { open: boolean; changes: Changes[]; busy: boolean; error: string | null; /** Set when the error is about words that they may mean another way. */ onMeant?: () => void; onClose: () => void; onSave: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="What players will notice" wide calm>
      <p className="-mt-1 text-ink-2">Each of these goes into the public list of changes.</p>
      <div className="mt-6 space-y-6">
        {changes.map((c) => (
          <section key={c.when}>
            <h3 className="font-sans! text-[17px]! tracking-normal!">{c.when}</h3>
            <ul className="num mt-2 space-y-2 border-l-2 border-line pl-4 text-ink-2">{c.lines.map((l, i) => <li key={i} className="[overflow-wrap:anywhere]">{l}</li>)}</ul>
          </section>
        ))}
      </div>
      {error && <p role="alert" className="mt-5 rounded-[18px] bg-down-soft px-4 py-3 text-[15px] text-down">{error}</p>}
      {error && onMeant && <Button className="mt-3 h-11!" disabled={busy} onClick={onMeant}>I mean something else, save it</Button>}
      <div className="sticky -bottom-6 -mx-6 -mb-6 mt-6 flex items-center gap-3 bg-surface px-6 pb-6 pt-3">
        <Button tone="ink" size="lg" busy={busy} className="flex-1" onClick={onSave}>Save</Button>
        <Button size="lg" onClick={onClose}>Not yet</Button>
      </div>
    </Sheet>
  )
}

export function LeaveSheet({ open, onStay, onLeave }: { open: boolean; onStay: () => void; onLeave: () => void }) {
  return (
    <Sheet open={open} onClose={onStay} title="Your changes are not saved">
      <p className="text-ink-2">Players still have the old rules. If you leave now, your changes wait for you in this browser.</p>
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Button tone="ink" size="lg" className="flex-1" onClick={onStay}>Stay here</Button>
        <TextButton onClick={onLeave}>Leave without saving</TextButton>
      </div>
    </Sheet>
  )
}
