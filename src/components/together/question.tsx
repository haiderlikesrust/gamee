'use client'

import { Button } from '@/components/ui'
import type { Plays } from '@/lib/match'
import type { TogetherSaid } from '@/lib/rooms'
import type { Book } from '@/lib/together'
import { ChatChoice } from './chat-choice'
import { TOGETHER_QUESTION, TogetherChoice } from './choice'
import { FromWords } from './said'
import type { Meets } from './words'

// The question on the create page, right after the game it starts from. What the description says comes first, and it counts
// until the creator answers. book: as it would be launched now. own: what the creator has decided.

export function TogetherQuestion({ said, plays, book, own, error, onTake, onPlan }: { said: TogetherSaid | null | undefined; plays: Plays; book: Book; own: Book; error?: string; onTake: (next: Book) => void; onPlan: () => void }) {
  const chosen = book.settings.together, { rooms } = plays
  // A prize that only the description promised goes with the others when the creator wants it for one player.
  const set = ({ together, match }: Meets) => onTake({ ...(together?.way === 'alone' ? own : book), settings: { ...book.settings, together, match } })
  // The description was changed, and the game it starts from now is for one player.
  if (!rooms.length) {
    return !chosen || chosen.way === 'alone' ? null : (
      <div role="note" data-problem={error ? '' : undefined} tabIndex={-1} className="mt-7 flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-down-soft px-5 py-4 text-down">
        <p className="min-w-0 flex-1 basis-60">You wanted people to play it together. The game it starts from now is for one player.</p>
        <Button size="sm" className="h-11! bg-surface! text-ink!" onClick={() => set({ together: { way: 'alone' } })}>One player is fine</Button>
      </div>
    )
  }
  const others = !!said?.parts.some((p) => p.take === 'together' || p.take === 'format')
  return (
    <section id="together" aria-labelledby="together-title" className="mt-9 scroll-mt-6">
      <h3 id="together-title" className="mb-2.5 font-sans! text-sm! font-semibold! tracking-normal!">{TOGETHER_QUESTION}</h3>
      <FromWords className="mb-3" said={said} rooms={rooms} book={book} onTake={onTake} onPlan={onPlan} />
      <TogetherChoice plays={plays} value={book.settings} onChange={set} error={error} />
      {(chosen ? chosen.way !== 'alone' : !!book.settings.match) && <div className="mt-5"><ChatChoice value={book.settings} onChange={({ chat }) => onTake({ ...book, settings: { ...book.settings, chat } })} /></div>}
      {chosen?.way === 'alone' && others && <p className="mt-2.5 text-[15px] text-ink-2">Your description speaks of others. The game stays for one player.</p>}
    </section>
  )
}
