'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorText } from '@/lib/client'
import { choiceKey, type MixChoice } from '@/lib/mix'
import type { GamePlan, TemplateId } from '@/lib/types'
import { MIN_PROMPT } from './form'
import { useWallet } from '@/components/wallet'

const TYPING_MS = 500

interface Asked { prompt: string; start: TemplateId | undefined; mix: string; final: boolean; /** Only then may a model read it. */ signed: boolean; stop: AbortController; done: Promise<GamePlan> }

/**
 * Asks the server which base fits the prompt, what can be turned and what can happen in it.
 * While typing it only asks for an answer from the words, which is free. `finalise` is for when
 * the creator is done typing: then a small model may be asked if the words do not settle it.
 * start: the base they chose themselves. The server keeps it and never asks a model.
 * mix: what they pressed when the description mixes two of our games.
 */
export function usePlan(typed: string, start?: TemplateId, mix?: MixChoice) {
  const prompt = typed.trim()
  const [answer, setAnswer] = useState<{ prompt: string; start: TemplateId | undefined; plan: GamePlan } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const signed = !!useWallet().session
  const latest = useRef({ text: prompt, start, mix, signed })
  latest.current = { text: prompt, start, mix, signed }
  const asked = useRef<Asked | null>(null)

  const ask = useCallback((final: boolean, again = false): Promise<GamePlan> => {
    const { text, start, mix, signed } = latest.current, pressed = choiceKey(mix)
    const last = asked.current
    if (last?.prompt === text && last.start === start && last.mix === pressed && !again && (!final || (last.final && (last.signed || !signed)))) return last.done
    last?.stop.abort()
    asked.current = null
    setError(null)
    setBusy(text.length >= MIN_PROMPT)
    if (text.length < MIN_PROMPT) return Promise.reject(new Error('Describe your game first, in a few words.'))
    const mine: Asked = { prompt: text, start, mix: pressed, final, signed, stop: new AbortController(), done: Promise.resolve(null as never) }
    asked.current = mine
    mine.done = api<{ plan: GamePlan }>('/api/plan', { body: { prompt: text, final, start, mix }, signal: mine.stop.signal }).then(
      ({ plan }) => {
        if (asked.current === mine) {
          setBusy(false)
          // The prompt moved on while this was on its way. Forget it, so coming back to these words asks again.
          if (latest.current.text === text && latest.current.start === start && choiceKey(latest.current.mix) === pressed) setAnswer({ prompt: text, start, plan })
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

  const chosen = choiceKey(mix), was = useRef(chosen)
  useEffect(() => {
    // A press is no typing, and its answer is waited for.
    const pressed = was.current !== chosen
    was.current = chosen
    const t = setTimeout(() => void ask(false).catch(() => {}), pressed ? 0 : TYPING_MS)
    return () => clearTimeout(t)
  }, [prompt, start, chosen, ask])

  /** again: a model was asked and did not answer. */
  const finalise = useCallback((again?: boolean) => ask(true, again), [ask])
  // While the words change the last answer stays on the page. One for another base would only mislead.
  // Of the two games of a mix either can lead, so the line about them stays while they are changed over.
  const near = answer?.start === start || (!!start && !!answer?.start && !!answer.plan.mix && [answer.plan.mix.main, answer.plan.mix.second].includes(start))
  const plan = prompt.length >= MIN_PROMPT && near ? answer?.plan ?? null : null
  // An answer for these exact words stands even when asking for a better one failed.
  return { plan, busy, error: plan && answer?.prompt === prompt ? null : error, finalise }
}
