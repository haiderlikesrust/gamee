'use client'

import { TickIcon } from '@/components/rules/icons'
import { Button, cx } from '@/components/ui'
import type { ManifestRoom, SaidPart, TogetherSaid } from '@/lib/rooms'
import type { Book } from '@/lib/together'
import { isTaken, notSaid, partText, withPart, worthSaying } from './words'

// What the description says about playing together. Every part stands next to the words it comes from, and says whether it
// is in the game. Before a launch that is so by itself until the creator answers, see asSaid(). After it, a press puts it in.

const Words = ({ children }: { children: string }) => <p className="text-pretty text-[17px] font-semibold leading-snug [overflow-wrap:anywhere]">“{children.replace(/[.!?;,\s]+$/, '')}”</p>

export function FromWords({ said, rooms, book, onTake, onPlan, className }: { said: TogetherSaid | null | undefined; rooms: readonly ManifestRoom[]; book: Book; onTake: (next: Book) => void; /** An event needs a time first. */ onPlan: () => void; className?: string }) {
  const parts = worthSaying(said, book), not = notSaid(said)
  if (!parts.length && !not.length) return null
  // One sentence often says all of it, so its words are only there once.
  const groups = [...new Set([...parts.map((p) => p.said), ...not.map((n) => n.said)])].map((words) => ({ words, parts: parts.filter((p) => p.said === words), not: not.filter((n) => n.said === words) }))
  const open = parts.filter((p) => p.take !== 'big' && !isTaken(p, book))
  return (
    <section aria-label="Playing together, from your description" className={cx('rounded-[22px] bg-sunken px-4 py-5 sm:px-6 dark:bg-line/50', className)}>
      <p className="text-[15px] font-semibold text-ink-2">{parts.length > 0 && !open.length && parts.every((p) => p.take !== 'big') ? 'From your description, and in your game' : 'From your description'}</p>
      <div className="mt-2 space-y-5">
        {groups.map((g) => (
          <div key={g.words}>
            <Words>{g.words}</Words>
            {g.parts.length > 0 && <ul className="mt-3 space-y-2">{g.parts.map((p) => <Part key={`${p.take}-${p.take === 'format' ? p.format.id : ''}-${p.said}`} part={p} rooms={rooms} taken={isTaken(p, book)} onTake={() => (p.take === 'big' ? onPlan() : onTake(withPart(p, book)))} />)}</ul>}
            {g.not.map((n) => <p key={n.text} className="mt-3 max-w-[64ch] text-pretty text-[15px] leading-relaxed text-ink-2">{n.text}</p>)}
          </div>
        ))}
      </div>
      {open.length > 1 && <Button tone="ink" className="mt-4 max-sm:w-full" onClick={() => onTake(open.reduce((b, p) => withPart(p, b), book))}>Use all of it</Button>}
      {parts.length > 0 && open.length === parts.length && <p className="mt-3 text-[15px] text-ink-3">None of this is in your game yet.</p>}
    </section>
  )
}

function Part({ part, rooms, taken, onTake }: { part: SaidPart; rooms: readonly ManifestRoom[]; taken: boolean; onTake: () => void }) {
  const text = partText(part, rooms)
  return (
    <li className="flex items-center gap-3 rounded-[18px] bg-surface py-2.5 pl-4 pr-2.5 sm:pl-5 dark:bg-line">
      <span className="num min-w-0 flex-1 text-pretty leading-snug">{text}</span>
      {taken
        ? <span role="status" className="flex min-h-11 shrink-0 items-center gap-1.5 pr-2 text-[15px] font-semibold text-up"><TickIcon className="size-5" />In</span>
        : <Button size="sm" className="h-11! shrink-0" onClick={onTake} aria-label={`${part.take === 'big' ? 'Plan it' : 'Use it'}: ${text}`}>{part.take === 'big' ? 'Plan it' : 'Use it'}</Button>}
    </li>
  )
}
