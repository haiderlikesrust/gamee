'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { api, errorText } from '@/lib/client'
import type { Idea } from '@/lib/server/ideas'
import type { GamePlan } from '@/lib/types'
import { RightIcon } from '../game/icons'
import { Button, cx, Spinner } from '../ui'

/** What an idea would start from. loose: we have nothing close, so more of it has to be rebuilt. */
export interface Found extends Idea { loose: boolean }

const SHOWN = 6, SHOWN_PHONE = 4
/** What the create page asks for at least. */
const SHORTEST = 8

/** A game in one sentence: ours to tap, or their own. Both are answered from the words, so nothing is asked of a model. */
export function Ideas({ ideas, picked, onFind }: { ideas: Idea[]; /** The sentence that is on the stage. */ picked?: string; onFind: (f: Found) => void }) {
  const [from, setFrom] = useState(0)
  const [turned, setTurned] = useState(false)
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  const id = useId()
  const shown = Array.from({ length: Math.min(SHOWN, ideas.length) }, (_, i) => ideas[(from + i) % ideas.length]!)

  const find = async (e: FormEvent) => {
    e.preventDefault()
    const text = typed.replace(/\s+/g, ' ').trim()
    if (busy) return
    if (text.length < SHORTEST) {
      setWrong('Say a little more, for example who it is about and what they do.')
      return box.current?.focus()
    }
    setBusy(true)
    try {
      const { plan } = await api<{ plan: GamePlan }>('/api/plan', { body: { prompt: text } })
      onFind({ kind: plan.template, text, loose: !plan.ours })
    } catch (e) {
      setWrong(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby={id} className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.75fr)] xl:gap-x-14">
      <div className="lg:pt-1">
        <h2 id={id} className="text-3xl">Start with one sentence</h2>
        <p className="mt-2.5 text-lg text-ink-2">Tap an idea or type your own. You see which game it would start from, and the AI makes it yours.</p>
        {/* Without JavaScript the sentence goes straight to the create page. */}
        <form action="/create" method="get" noValidate onSubmit={(e) => void find(e)} className="mt-5">
          <div className={cx('flex items-center gap-2 rounded-[24px] bg-surface p-2 outline-ink transition has-[input:focus-visible]:outline-2', wrong && 'outline-2 outline-down!')}>
            <label htmlFor={`${id}-own`} className="block min-w-0 flex-1 cursor-text py-1 pl-3">
              <span className="block text-[13px] font-semibold leading-tight text-ink-2">Your own, in one sentence</span>
              <input ref={box} id={`${id}-own`} name="prompt" value={typed} minLength={SHORTEST} maxLength={200} autoComplete="off" placeholder="A fox robs a night train"
                aria-invalid={!!wrong || undefined} aria-describedby={wrong ? `${id}-wrong` : undefined} onChange={(e) => { setTyped(e.target.value); setWrong('') }}
                className="mt-0.5 block w-full min-w-0 bg-transparent text-[17px] leading-snug outline-none" />
            </label>
            <button type="submit" aria-label="Find its game" aria-busy={busy || undefined} className="grid size-12 shrink-0 place-items-center rounded-[18px] bg-ink text-bg transition duration-200 ease-soft hover:opacity-88 active:scale-[0.96]">{busy ? <Spinner /> : <RightIcon className="size-6" />}</button>
          </div>
          {wrong && <p id={`${id}-wrong`} role="alert" className="mt-2.5 px-3 text-sm font-medium text-down">{wrong}</p>}
        </form>
      </div>
      <div>
        <ul aria-label="Ideas" className="grid gap-2.5 sm:grid-cols-2">
          {shown.map((idea, i) => (
            <li key={idea.text} className={cx(turned && 'animate-swap', i >= SHOWN_PHONE && 'max-sm:hidden') || undefined}>
              <button type="button" aria-pressed={picked === idea.text} onClick={() => onFind({ ...idea, loose: false })}
                className={cx('flex size-full min-h-[76px] items-center rounded-[22px] px-5 py-3.5 text-left text-[17px] leading-snug transition duration-200 ease-soft active:scale-[0.985]', picked === idea.text ? 'bg-ink text-bg' : 'bg-surface hover:bg-sunken')}>
                <span>{idea.text}</span>
              </button>
            </li>
          ))}
        </ul>
        {ideas.length > SHOWN && <div className="mt-2 flex justify-end"><Button tone="ghost" onClick={() => { setTurned(true); setFrom((n) => (n + SHOWN) % ideas.length) }}>Show me others</Button></div>}
      </div>
    </section>
  )
}
