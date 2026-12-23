'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorText } from '@/lib/client'
import type { GamePlan } from '@/lib/types'
import { MIN_PROMPT } from './form'

const TYPING_MS = 500

interface Asked { prompt: string; final: boolean; stop: AbortController; done: Promise<void> }

/**
 * Asks the server which base fits the prompt, and which tiers, shop and rewards it suggests.
 * While typing it only asks for an answer from the words, which is free. `finalise` is for when
 * the creator is done typing: then a small model may be asked if the words do not settle it.
 */
export function usePlan(typed: string, onPlan: (plan: GamePlan) => void) {
  const prompt = typed.trim()
  const [answer, setAnswer] = useState<{ prompt: string; plan: GamePlan } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef({ prompt, onPlan })
  latest.current = { prompt, onPlan }
  const asked = useRef<Asked | null>(null)

  const ask = useCallback((final: boolean): Promise<void> => {
    const text = latest.current.prompt
    const last = asked.current
    if (last?.prompt === text && (last.final || !final)) return last.done
    last?.stop.abort()
    asked.current = null
    setError(null)
    setBusy(text.length >= MIN_PROMPT)
    if (text.length < MIN_PROMPT) return Promise.resolve()
    const mine: Asked = { prompt: text, final, stop: new AbortController(), done: Promise.resolve() }
    asked.current = mine
    mine.done = api<{ plan: GamePlan }>('/api/plan', { body: { prompt: text, final }, signal: mine.stop.signal }).then(
      ({ plan }) => {
        if (asked.current !== mine) return
        setBusy(false)
        // The prompt moved on while this was on its way. Forget it, so coming back to these words asks again.
        if (latest.current.prompt !== text) return void (asked.current = null)
        setAnswer({ prompt: text, plan })
        latest.current.onPlan(plan)
      },
      (e: unknown) => {
        if (asked.current !== mine) return
        asked.current = null
        setBusy(false)
        setError(errorText(e))
      },
    )
    return mine.done
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void ask(false), TYPING_MS)
    return () => clearTimeout(t)
  }, [prompt, ask])

  const finalise = useCallback(() => ask(true), [ask])
  const plan = prompt.length >= MIN_PROMPT ? answer?.plan ?? null : null
  // An answer for these exact words stands even when asking for a better one failed.
  return { plan, busy, error: answer?.prompt === prompt ? null : error, finalise }
}
