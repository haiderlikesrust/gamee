'use client'

import Image from 'next/image'
import { useState } from 'react'
import { TextButton } from '@/components/rules/fields'
import { Button, cx } from '@/components/ui'
import type { Missing } from '@/lib/lock'
import type { TemplateId } from '@/lib/types'
import type { Choice } from './start'
import { box, tile } from './talk'

// In the place where the closest game would stand, when none of ours is the one they described. Nothing is picked
// quietly: they hear what we understood, choose the game that comes closest, or come back when theirs is possible.

const HEAD = { kind: 'Which game comes closest?', unclear: 'Which game do you mean?', nothing: 'What does the player do?' }
const TEXT: Record<Missing['why'], string> = {
  kind: 'The AI starts from it and brings in as much of your idea as it allows.',
  unclear: 'The AI starts from it and turns it into yours.',
  nothing: 'Write one more sentence: what the player does, and what ends a run. Or start from one of these.',
}
const FIRST = 3

/** signIn: they are not signed in, and the AI only reads for somebody who is. onRead: it was asked and did not answer. */
export function KindQuestion({ missing, understood, starters, signIn, onRead, onStart, onWrite }: { missing: Missing; understood?: string; starters: Choice[]; signIn: (() => Promise<unknown>) | null; onRead: () => void; onStart: (id: TemplateId) => void; /** Back into the description. */ onWrite: () => void }) {
  const [all, setAll] = useState(false)
  const { why, unread } = missing
  const close = missing.close.flatMap((id) => starters.find((s) => s.id === id) ?? [])
  // Games that came in since the text was read are at the end.
  const games = [...close, ...starters.filter((s) => !close.includes(s))]
  const [first] = close
  return (
    <section aria-labelledby="kind-question" className={cx(box, 'mt-6!')}>
      {why === 'kind' && understood && (
        <>
          <p className="text-[15px] font-semibold text-ink-2">What the AI understood</p>
          <p className="mb-4 mt-1 text-pretty text-lg leading-relaxed [overflow-wrap:anywhere]">{understood}</p>
        </>
      )}
      <p className="max-w-[62ch] text-pretty text-[17px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{missing.says}</p>
      <h3 id="kind-question" tabIndex={-1} className="mt-1 scroll-mt-28 text-balance text-2xl leading-tight outline-none">{HEAD[why]}</h3>
      <p className="mt-1.5 max-w-[62ch] text-pretty text-ink-2">{!unread ? TEXT[why] : signIn ? 'The AI reads every language, as soon as you are signed in. Or start from one of these.' : 'The AI could not read your text right now. Try again in a moment, or start from one of these.'}</p>
      {unread ? <Button tone="ink" className="mt-4" onClick={() => { if (signIn) void signIn().catch(() => {}); else onRead() }}>{signIn ? 'Sign in and the AI reads it' : 'Try again'}</Button>
        : why === 'nothing' && <Button tone="ink" className="mt-4" onClick={onWrite}>Write a sentence</Button>}
      <ul className="mt-4 grid gap-2">
        {(all ? games : games.slice(0, FIRST)).map((g) => (
          <li key={g.id}>
            <button type="button" onClick={() => onStart(g.id)} className={cx(tile, 'p-2.5! pr-5!')}>
              <Image src={g.cover} alt="" width={96} height={60} className="h-[60px] w-24 shrink-0 rounded-[12px] object-cover max-[360px]:hidden" />
              <span className="min-w-0"><span className="block">{g.name}</span><span className="block text-[15px] font-normal text-ink-2">{g.blurb}</span></span>
            </button>
          </li>
        ))}
        {why !== 'nothing' && first && (
          <li>
            <button type="button" onClick={() => onStart(first.id)} className={cx(tile, 'bg-transparent! text-ink-2 shadow-[inset_0_0_0_2px_var(--color-line)] hover:text-ink')}>
              <span className="min-w-0"><span className="block font-medium">You decide</span><span className="block text-[15px] font-normal">Then it starts from {first.name}.</span></span>
            </button>
          </li>
        )}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-x-4">
        {games.length > FIRST && <TextButton aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Fewer games' : `All ${games.length} games`}</TextButton>}
        {why !== 'nothing' && <TextButton onClick={onWrite}>{why === 'kind' ? 'I meant another kind of game' : 'Say it another way'}</TextButton>}
      </div>
      {why === 'kind' && <p className="mt-2 max-w-[62ch] text-pretty text-[15px] text-ink-2">Or wait until it is possible. Everything you wrote stays in this browser.</p>}
    </section>
  )
}
