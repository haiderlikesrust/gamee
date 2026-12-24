'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorText } from '@/lib/client'
import type { GamePlan, TemplateId } from '@/lib/types'
import { MIN_PROMPT } from './form'
import { useWallet } from '@/components/wallet'

const TYPING_MS = 500

interface Asked { prompt: string; start: TemplateId | undefined; final: boolean; /** Only then may a model read it. */ signed: boolean; stop: AbortController; done: Promise<GamePlan> }

/**
 * Asks the server which base fits the prompt, what can be turned and what can happen in it.
 * While typing it only asks for an answer from the words, which is free. `finalise` is for when
 * the creator is done typing: then a small model may be asked if the words do not settle it.
 * start: the base they chose themselves. The server keeps it and never asks a model.
 */
export function usePlan(typed: string, start?: TemplateId) {
  const prompt = typed.trim()
  const [answer, setAnswer] = useState<{ prompt: string; start: TemplateId | undefined; plan: GamePlan } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const signed = !!useWallet().session
  const latest = useRef({ text: prompt, start, signed })
  latest.current = { text: prompt, start, signed }
  const asked = useRef<Asked | null>(null)

  const ask = useCallback((final: boolean, again = false): Promise<GamePlan> => {
    const { text, start, signed } = latest.current
    const last = asked.current
    if (last?.prompt === text && last.start === start && !again && (!final || (last.final && (last.signed || !signed)))) return last.done
    last?.stop.abort()
    asked.current = null
    setError(null)
    setBusy(text.length >= MIN_PROMPT)
    if (text.length < MIN_PROMPT) return Promise.reject(new Error('Describe your game first, in a few words.'))
    const mine: Asked = { prompt: text, start, final, signed, stop: new AbortController(), done: Promise.resolve(null as never) }
    asked.current = mine
    mine.done = api<{ plan: GamePlan }>('/api/plan', { body: { prompt: text, final, start }, signal: mine.stop.signal }).then(
      ({ plan }) => {
        if (asked.current === mine) {
          setBusy(false)
          // The prompt moved on while this was on its way. Forget it, so coming back to these words asks again.
          if (latest.current.text === text && latest.current.start === start) setAnswer({ prompt: text, start, plan })
          else asked.current = null
        }
        return plan
      },
      (e: unknown) => {
        if (asked.current === mine) {
          asked.current = null
          setBusy(false)
          setError(errorText(e))
        }
        throw e
      },
    )
    // Whoever waits for the answer hears about a failure. Everybody else sees it on the page.
    mine.done.catch(() => {})
    return mine.done
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void ask(false).catch(() => {}), TYPING_MS)
    return () => clearTimeout(t)
  }, [prompt, start, ask])

  /** again: a model was asked and did not answer. */
  const finalise = useCallback((again?: boolean) => ask(true, again), [ask])
  // While the words change the last answer stays on the page. One for another base would only mislead.
  const plan = prompt.length >= MIN_PROMPT && answer?.start === start ? answer?.plan ?? null : null
  // An answer for these exact words stands even when asking for a better one failed.
  return { plan, busy, error: plan && answer?.prompt === prompt ? null : error, finalise }
}
