'use client'

import { useState } from 'react'
import { isShort, ROUND_LENGTH } from '@/lib/limits'
import { describePace } from '@/lib/rules'
import type { Contest } from '@/lib/types'
import { useDesk } from './context'
import { Fixes, LengthField } from './length'
import { crowdStop, lengthIn, lengthStop, paysLine, rhythmLine, withLength } from './lengths'

const SAME = (a: Contest, b: Contest) => a.every === b.every && (a.step ?? 1) === (b.step ?? 1)

/** How often a contest runs, when its first round starts, and what that means for the money. */
export function ContestTime({ contest: c, onChange }: { contest: Contest; onChange: (next: Partial<Contest>) => void }) {
  const { book, game, checked } = useDesk()
  /** What had to become smaller when the rounds became shorter. Forgotten as soon as something else is changed. */
  const [lowered, setLowered] = useState<{ text: string; share: number; winners: number } | null>(null)
  const others = book.economy.treasury.contests.filter((x) => x.id !== c.id)
  const saved = game.live?.economy.treasury.contests.find((x) => x.id === c.id)
  const stop = lengthStop(c)
  // One thing at a time: with another length the rest looks different.
  const crowd = stop ? null : crowdStop(c, others)
  const pays = paysLine(c, game.live?.treasury.pots.prizes.usd ?? null, isShort(c) && others.some(isShort))
  const pace = describePace(c)
  const said = lowered && lowered.share === c.share && lowered.winners === c.winners ? lowered.text : null
  return (
    <div>
      <LengthField label="A new round every" value={lengthIn(c)} units={['minute', 'hour', 'day', 'week']} min={ROUND_LENGTH.min} max={ROUND_LENGTH.max} checked={checked} stop={stop} onFix={onChange}
        minText="Rounds cannot be shorter, so that people have time to play."
        says={rhythmLine(c, !game.live ? 'launch' : !saved ? 'new' : SAME(saved, c) ? 'saved' : 'changed')}
        onChange={(length) => {
          const { patch, said } = withLength(c, length)
          onChange(patch)
          if (said) setLowered({ text: said, share: patch.share ?? c.share, winners: patch.winners ?? c.winners })
        }} />
      <div aria-live="polite" className="num space-y-1 text-pretty text-[14px] leading-snug">
        {said && <p className="font-medium">{said}</p>}
        {crowd && <Fixes stop={crowd} onFix={onChange} />}
        {!stop && pays && <p className="font-medium">{pays}</p>}
        {!stop && pace && Number.isFinite(c.share) && Number.isFinite(c.step ?? 1) && <p className="text-ink-2">{pace}</p>}
      </div>
    </div>
  )
}
