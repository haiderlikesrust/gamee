'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { drop, load, save } from '@/components/rules/draft'
import { useWallet } from '@/components/wallet'
import { briefOf, counts, hasBrief, hear, looseOf, moveOn, offersOf, openQuestions, readOf, readTalk, type Ask, type Brief, type Talk } from '@/lib/brief'
import { api } from '@/lib/client'
import { openIn, type About, type Open } from '@/lib/lock'
import { choiceKey, type MixChoice } from '@/lib/mix'
import type { GamePlan, TemplateId } from '@/lib/types'
import { MIN_PROMPT } from './form'

const KEY = 'ploot:questions'
const NOTHING = JSON.stringify({ name: '', description: '', wishes: [], rules: [] } satisfies About)

export interface TalkView {
  /** Null until a description was read for the first time. */
  talk: Talk | null
  busy: boolean
  /** The description changed since it was read, or the base game they chose. */
  stale: boolean
  /** The server did not answer. */
  failed: boolean
  template: TemplateId
  /** There are questions, or could be, and nobody has answered or skipped one. */
  waits: boolean
  /** What has to be settled before the launch. The server works out the same from the same words. */
  open: Open[]
  /** The AI could ask about this very idea if they were signed in. */
  signIn: (() => Promise<unknown>) | null
  set: (next: Talk) => void
  /** Reads the description as it is now. Nothing happens when that was done already. */
  read: () => void
  /** The same words once more, because the AI could not read them. */
  retry: () => void
}

/**
 * The questions before a launch. They are asked when the creator is done typing. Most of them can be skipped, only
 * what this site cannot do has to be settled, see lock.ts. Without an answer from the server there are no questions
 * here, and the launch says itself what is open.
 */
export function useTalk({ prompt: typed, start, mix, about, aboutWith, loaded, plan, ai }: { prompt: string; /** The rest of the launch, which can ask for something impossible too. */ about: About; /** The same with a plan that has just arrived and is not on the page yet. */ aboutWith?: (plan: GamePlan) => About; start: TemplateId | undefined; /** What they pressed when the description mixes two games. */ mix?: MixChoice; loaded: boolean; plan: { plan: GamePlan | null; finalise: (again?: boolean) => Promise<GamePlan> }; ai: boolean }) {
  const prompt = typed.trim()
  const wallet = useWallet()
  const signed = !!wallet.session
  const [talk, setTalk] = useState<Talk | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const rest = useMemo(() => JSON.stringify(about), [about])
  const now = useRef({ prompt, start, mix, talk, signed, rest, aboutWith })
  now.current = { ...now.current, prompt, start, mix, signed, rest, aboutWith }
  const asked = useRef<{ prompt: string; start: TemplateId | undefined; mix: string; signed: boolean; rest: string } | null>(null)
  /** The rest of the launch as it was read the last time. */
  const readRest = useRef<string | null>(null)
  /** Whether the questions that are shown were asked for by somebody who was signed in. */
  const readSigned = useRef(false)

  const set = useCallback((next: Talk | null) => {
    now.current.talk = next
    setTalk(next)
    if (next) save(KEY, next)
    else drop(KEY)
  }, [])

  // A draft without a description is a new one, and its questions have nothing to do with the last.
  useEffect(() => {
    if (!loaded) return
    set(now.current.prompt ? readTalk(load(KEY)) : null)
  }, [loaded, set])

  const { finalise } = plan
  const look = useCallback((quiet: boolean, again = false) => {
    const { prompt: text, start: base, mix: pick, talk: old, signed: who, rest: more } = now.current, pressed = choiceKey(pick)
    if (text.length < MIN_PROMPT || (!quiet && !again && old?.prompt === text && old.start === base && (old.mix ?? '') === pressed) || (asked.current?.prompt === text && asked.current.start === base && asked.current.mix === pressed && asked.current.signed === who && asked.current.rest === more)) return
    const mine = asked.current = { prompt: text, start: base, mix: pressed, signed: who, rest: more }
    if (!quiet) setBusy(true)
    setFailed(false)
    void (async () => {
      try {
        // Without a plan the questions still say what has to be settled.
        const plan = await finalise(again).catch(() => undefined)
        if (asked.current !== mine) return
        // What the description itself says about a match is known with the plan, and the lock has to hear of it at once.
        const more = mine.rest = plan && now.current.aboutWith ? JSON.stringify(now.current.aboutWith(plan)) : mine.rest
        const { ask } = await api<{ ask: Ask }>('/api/ask', { body: { prompt: text, template: plan?.template, start: base, mix: pick, about: JSON.parse(more) as About } })
        // They typed on, and what was asked about is gone.
        if (asked.current === mine && now.current.prompt === text && now.current.start === base && choiceKey(now.current.mix) === pressed) {
          readSigned.current = who
          readRest.current = more
          set({ ...moveOn(now.current.talk, text, ask, pressed), start: base, mix: pressed || undefined })
        }
      } catch {
        // The launch says what is open as well.
        if (asked.current === mine && !quiet) setFailed(true)
      } finally {
        if (asked.current === mine) { asked.current = null; setBusy(false) }
      }
    })()
  }, [finalise, set])
  const read = useCallback(() => look(false), [look])
  const retry = useCallback(() => look(false, true), [look])
  /** The same words once more, while the page stays as it is. */
  const readAgain = useCallback(() => look(true), [look])
  /** The server refused a launch although nothing looked open here, so an answer in their own words does not count there. Those are asked again. */
  const reopen = useCallback(() => {
    const t = now.current.talk
    if (t && !openIn(t.ask, { start: now.current.start, not: briefOf(t).not }).length) set({ ...t, given: t.given.filter((g) => !g.question.cannot || !g.own) })
    readAgain()
  }, [readAgain, set])

  // Coming back to a description that was not read yet, or another base under the same one. What was not possible
  // the last time may be possible today, so that is asked again.
  const chosen = choiceKey(mix)
  useEffect(() => {
    if (!loaded || !now.current.prompt) return
    const old = now.current.talk
    if (old?.prompt === now.current.prompt && old.start === start && (old.mix ?? '') === chosen && (!old.ask.wishes || old.ask.wishes.length > 0 || old.ask.missing)) readAgain()
    else read()
  }, [loaded, start, chosen, read, readAgain])

  // The name, the text buyers read, a wish for a step and a rule in words are read as well, once they are done typing.
  useEffect(() => {
    const before = readRest.current ?? NOTHING
    if (!loaded || before === rest) return
    // Taking over what a match pays is a press and no typing, and the question about the pot is gone with it.
    const pressed = (JSON.parse(before) as About).matches !== (JSON.parse(rest) as About).matches
    const t = setTimeout(() => { const { talk: old, prompt: text } = now.current; if (old && old.prompt === text) readAgain() }, pressed ? 0 : 900)
    return () => clearTimeout(t)
  }, [loaded, rest, talk?.prompt, readAgain])

  // Somebody who has just signed in gets questions about this idea, unless they answered some already.
  const general = ai && signed && talk?.ask.by === 'words' && talk.given.length === 0 && !talk.skipped
  const again = useRef('')
  useEffect(() => {
    if (!general || readSigned.current || again.current === prompt || !talk || talk.prompt !== prompt) return
    again.current = prompt
    now.current.talk = { ...talk, prompt: '' }
    read()
  }, [general, prompt, talk, read])

  const stale = !!talk && (talk.prompt !== prompt || talk.start !== start || (talk.mix ?? '') !== chosen)
  /** The text as it is now, for somebody who launches right after typing. The words are enough here, so that nobody waits for a model. Null when the server did not answer. */
  const fresh = useCallback(async (): Promise<Talk | null> => {
    const { prompt: text, start: base, mix: pick, rest: more, talk: old } = now.current, pressed = choiceKey(pick)
    if (old?.prompt === text && old.start === base && (old.mix ?? '') === pressed && (readRest.current ?? NOTHING) === more) return old
    try {
      const { ask } = await api<{ ask: Ask }>('/api/ask', { body: { prompt: text, template: plan.plan?.template, start: base, mix: pick, quick: true, about: JSON.parse(more) as About } })
      const t = { ...moveOn(now.current.talk, text, ask, pressed), start: base, mix: pressed || undefined }
      if (now.current.prompt === text && now.current.start === base && choiceKey(now.current.mix) === pressed) { readRest.current = more; set(t) }
      return t
    } catch {
      return null
    }
  }, [plan.plan?.template, set])
  /** What is open in it, before anybody has to sign in. Without an answer the launch says it. */
  const openNow = useCallback(async () => { const t = await fresh(); return t ? openIn(t.ask, { start: t.start, not: briefOf(t).not }) : [] }, [fresh])
  /** For the launch. */
  const settle = useCallback(async (): Promise<Brief | undefined> => {
    const old = now.current.talk
    if (!old || !hasBrief(old)) return undefined
    // Without an answer, what was read from the old text is gone, but the answers and everything written by hand still count. The AI gets the new text anyway.
    const t = await fresh() ?? { ...old, prompt: now.current.prompt, start: now.current.start, mix: choiceKey(now.current.mix) || undefined, ask: { ...old.ask, game: '', must: [], never: [], notes: [] } }
    return briefOf(t)
  }, [fresh])

  const offers = useMemo(() => (talk && !stale ? { ...offersOf(talk), read: readOf(talk), loose: looseOf(talk) } : { offers: [], rules: [], read: [], loose: [] }), [talk, stale])
  const open = useMemo(() => (talk && !stale ? openIn(talk.ask, { start, not: briefOf(talk).not }) : []), [talk, stale, start])
  const view: TalkView = {
    open,
    waits: !failed && (!talk || (!counts(talk) && !talk.skipped && (stale || openQuestions(talk).length > 0))),
    talk, busy, stale, failed, set, read, retry, template: plan.plan?.template ?? start ?? 'runner',
    signIn: ai && !signed ? () => wallet.signIn() : null,
  }
  return { view, settle, openNow, offers, reopen, heard: useCallback((words: string) => { if (now.current.talk) set(hear(now.current.talk, words)) }, [set]), forget: useCallback(() => { asked.current = null; setBusy(false); setFailed(false); set(null) }, [set]) }
}
