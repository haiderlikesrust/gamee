import { useEffect, useState } from 'react'
import { api } from '@/lib/client'
import type { Contest, GamePlan, Moment, Rule } from '@/lib/types'

/** What the description of a game says about rules and contests. Nobody chose it yet: it is only offered. notes, open: as in GamePlan. */
export interface Words { said: Rule[]; notes: Record<string, string>; open: Moment[]; timed: { contests: Contest[]; events: [] }; buyback?: GamePlan['buyback'] }
const NONE: Words = { said: [], notes: {}, open: [], timed: { contests: [], events: [] } }

/**
 * Read from the words alone, so it costs nothing. Events that stood there were counted from the launch, and that is over.
 * moments: what happens in the game as it is now. The words are read for the game it started from, and the AI may have taken something out.
 */
export function useWords(prompt: string, moments: Pick<Moment, 'key'>[]): Words {
  const [words, setWords] = useState(NONE)
  useEffect(() => {
    if (!prompt.trim()) return
    let gone = false
    // Without an answer the studio only offers less.
    api<{ plan: GamePlan }>('/api/plan', { body: { prompt } }).then(({ plan }) => { if (!gone) setWords({ said: plan.said, notes: plan.notes ?? {}, open: plan.open ?? [], timed: { contests: plan.timed?.contests ?? [], events: [] }, buyback: plan.buyback }) }, () => {})
    return () => { gone = true }
  }, [prompt])
  const there = (key: string) => moments.some((m) => m.key === key)
  return { ...words, said: words.said.filter(({ when }) => when.on !== 'moment' || there(when.key)), open: words.open.filter((m) => there(m.key)) }
}
