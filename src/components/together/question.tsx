'use client'

import { Button } from '@/components/ui'
import type { ManifestRoom, TogetherSaid } from '@/lib/rooms'
import type { Economy, Settings } from '@/lib/types'
import { TOGETHER_QUESTION, TogetherChoice } from './choice'
import { FromWords } from './said'

// The question on the create page, right after the game it starts from. What the description says comes first.

interface Book { economy: Economy; settings: Settings }

export function TogetherQuestion({ said, rooms, book, error, onTake, onPlan }: { said: TogetherSaid | null | undefined; rooms: readonly ManifestRoom[]; book: Book; error?: string; onTake: (next: Book) => void; onPlan: () => void }) {
  const chosen = book.settings.together
  const set = (together: Settings['together']) => onTake({ ...book, settings: { ...book.settings, together } })
  // The description was changed, and the game it starts from now is for one player.
  if (!rooms.length) {
    return !chosen || chosen.way === 'alone' ? null : (
      <div role="note" data-problem={error ? '' : undefined} tabIndex={-1} className="mt-7 flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-down-soft px-5 py-4 text-down">
        <p className="min-w-0 flex-1 basis-60">You wanted people to play it together. The game it starts from now is for one player.</p>
        <Button size="sm" className="h-11! bg-surface! text-ink!" onClick={() => set(undefined)}>One player is fine</Button>
      </div>
    )
  }
  const others = !!said?.parts.some((p) => p.take === 'together')
  return (
    <section id="together" aria-labelledby="together-title" className="mt-9 scroll-mt-6">
      <h3 id="together-title" className="mb-2.5 font-sans! text-sm! font-semibold! tracking-normal!">{TOGETHER_QUESTION}</h3>
      <FromWords className="mb-3" said={said} rooms={rooms} book={book} onTake={onTake} onPlan={onPlan} />
      <TogetherChoice rooms={rooms} value={chosen} onChange={set} error={error} />
      {chosen?.way === 'alone' && others && <p className="mt-2.5 text-[15px] text-ink-2">Your description speaks of others. The game stays for one player.</p>}
    </section>
  )
}
