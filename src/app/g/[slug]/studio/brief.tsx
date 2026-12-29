'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { lineProblem, type Meant } from '@/components/brief/check'
import { AddLine, Line, Lines } from '@/components/brief/lines'
import { earnPlan, promisesOpen } from '@/components/rules/earn-ways'
import { TextButton } from '@/components/rules/fields'
import { Button } from '@/components/ui'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { alsoWanted, BRIEF_LIMITS, stepFor, type Brief as BriefData, type BuildStep, type Drawn } from '@/lib/brief'
import { api, errorText, useApi } from '@/lib/client'
import type { BriefView, MustView } from '@/lib/server/brief'
import { MILESTONES, type GameDetail } from '@/lib/types'
import type { Words } from './use-words'

const NAME = Object.fromEntries(MILESTONES.map((m) => [m.id, m.name])) as Record<BuildStep, string>

function stateOf(m: MustView, demo: boolean): string {
  if (m.state === 'in') return `In the game since version ${m.version}.`
  if (demo) return `Planned for: ${NAME[m.comes ?? m.step]}.`
  if (m.state === 'late') return 'All build steps are done. Ask for it as a change.'
  return m.state === 'tried' ? `Not in it yet. ${m.why ?? ''} Tried again with: ${NAME[m.comes!]}.` : `Comes with: ${NAME[m.comes!]}.`
}

/** What the AI is held to at every build. Each change is saved at once and counts from the next build step. */
export function Brief({ game, words }: { game: GameDetail; words: Words }) {
  const id = useId()
  const { signIn } = useWallet()
  const url = `/api/games/${game.mint}/brief`
  const read = useApi<BriefView>(url)
  const [view, setView] = useState<BriefView | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  const [told, setTold] = useState('')
  // A new version can have more of it in the game.
  const { refresh } = read
  const seen = useRef(game.versionN)
  useEffect(() => { if (seen.current !== game.versionN) { seen.current = game.versionN; void refresh() } }, [game.versionN, refresh])
  useEffect(() => { if (read.data) setView(read.data) }, [read.data])

  const save = async (next: BriefData) => {
    setWrong(null)
    try {
      await signIn()
      setView(await api<BriefView>(url, { method: 'PUT', body: next }))
      setTold('Saved. It counts from the next build step.')
    } catch (e) {
      if (!(e instanceof WalletCancelled)) setWrong(errorText(e))
    }
  }
  const b = view?.brief
  /** Nothing pays players yet, or something that the description promises is not among what does. */
  const none = earnPlan(game.economy, game).missing === 'way', open = none || promisesOpen(game.economy, words)
  const check = lineProblem(game.template, view?.look, b?.not ?? [])
  // "I did not mean it that way" is remembered with the brief, so that the AI reads the words another way too.
  const meaning = (meant: Meant[] = []) => ({ ...b!, not: [...meant.map((m) => ({ ...m, how: 'meant' as const })), ...b!.not].slice(0, BRIEF_LIMITS.not) })
  const must = (list: BriefData['must'], meant?: Meant[]) => void save({ ...meaning(meant), must: list })
  const never = (list: string[]) => void save({ ...b!, never: list })
  const wanted: Drawn[] = b ? [{ key: 'game', side: 'game', text: b.game, step: 'playable' }, ...b.must.map((m): Drawn => ({ key: m.id, side: 'must', text: m.text, step: m.step }))] : []
  const clash = (text: string) => {
    const w = alsoWanted({ key: text, side: 'never', text, step: 'core' }, wanted)
    const still = view?.still.find((x) => x.text === text)
    return [still && `Still in version ${still.n}. The next build step takes it out.`, w && `“${w}” also stands in what the AI builds. This line counts more.`].filter(Boolean).join(' ') || undefined
  }

  return (
    <section aria-labelledby={id} className="rounded-card bg-surface p-5 sm:p-7">
      <h2 id={id} className="text-2xl">The brief</h2>
      <p className="mt-2 text-[15px] text-ink-2">The AI reads this at every build step and is checked against it. Only you see it. A change is saved at once and counts from the next build step.</p>
      {!view || !b ? (
        read.error ? <div className="mt-4"><p className="text-down">The brief did not load. {read.error.message}</p><Button size="sm" className="mt-3 h-11!" onClick={() => void read.refresh()}>Try again</Button></div>
          : <div role="status" aria-label="Loading the brief" className="mt-5 h-32 animate-pulse rounded-[20px] bg-sunken" />
      ) : (
        <div className="mt-5">
          {view.fresh && <p className="mb-5 rounded-[18px] bg-sunken px-4 py-3 text-[15px] text-ink-2 dark:bg-line/50">{view.recovered
            ? 'Our records of this game were lost, and the brief with them. This is only the description of the coin. Write down again what the game is and what must be in it.'
            : 'This game was launched without one, so this is only your description. Add what must be in it, and it is saved.'}</p>}
          <Lines title="The game">
            {b.game ? <Line text={b.game} what="Change what the game is" max={BRIEF_LIMITS.game} rows={5} check={check} onSave={(t, m) => void save({ ...meaning(m), game: t })} />
              : <AddLine label="What the game is" placeholder="A shooter in an old arcade at night." max={BRIEF_LIMITS.game} check={check} onAdd={(t, m) => void save({ ...meaning(m), game: t })}>Say what the game is</AddLine>}
          </Lines>
          <Lines title="Must be in it" text={view.demo && b.must.length ? 'The demo builder does not build these.' : undefined}>
            {view.must.map((m, i) => <Line key={m.id} text={m.text} what="Change this line" max={BRIEF_LIMITS.line} note={stateOf(m, view.demo)} check={check} onSave={(text, meant) => must(b.must.map((x, j) => (j === i ? { ...x, text } : x)), meant)} onRemove={() => must(b.must.filter((_, j) => j !== i))} />)}
            <AddLine label="What must be in the game" placeholder="The hero can climb walls." max={BRIEF_LIMITS.line} check={check} onAdd={(text, meant) => must([...b.must, { id: `new-${b.must.length + 1}`, text, step: stepFor(text) }], meant)} full={b.must.length >= BRIEF_LIMITS.must ? `${BRIEF_LIMITS.must} lines is the most.` : null}>Add something it must have</AddLine>
          </Lines>
          <Lines title="Must never be in it" text={b.never.length ? 'What the starting game has of it goes out in the first steps. A build that brings one in does not go live.' : undefined}>
            {b.never.map((text, i) => <Line key={text} text={text} what="Change this line" max={BRIEF_LIMITS.line} note={clash(text)} onSave={(t) => never(b.never.map((x, j) => (j === i ? t : x)))} onRemove={() => never(b.never.filter((_, j) => j !== i))} />)}
            <AddLine label="What must never be in the game" placeholder="Blood." max={BRIEF_LIMITS.line} onAdd={(t) => never([...b.never, t])} full={b.never.length >= BRIEF_LIMITS.never ? `${BRIEF_LIMITS.never} lines is the most.` : null}>Add something it must never have</AddLine>
          </Lines>
          {b.coins.length > 0 && open && (
            <Lines title="Coins for players">
              <p className="py-1 text-[15px] leading-relaxed text-ink-2">You said <b className="font-semibold text-ink [overflow-wrap:anywhere]">“{b.coins.join('”, “')}”</b>. {none ? 'Nobody earns anything for it before you set it in the rulebook and say how much.' : 'We did not find all of it in the rulebook. Nobody earns anything for what is missing.'}</p>
              <TextButton className="ml-0!" onClick={() => document.getElementById('earn-first')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>Set it now</TextButton>
            </Lines>
          )}
          {view.plan && (
            <Lines title="The plan of the AI" text="The AI wrote this before the first build. What you say above counts more.">
              <ul className="space-y-2.5 py-2">{view.plan.lines.map((l) => <li key={l.say} className="text-[15px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]"><b className="font-semibold text-ink">{l.say}.</b> {l.text}</li>)}</ul>
              {view.plan.points !== undefined && <p className="py-1 text-[15px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]"><b className="font-semibold text-ink">{view.plan.points} of 100</b> for being another game than the one it started from. {view.plan.same?.length ? `Still alike: ${view.plan.same.join(' ')}` : ''}</p>}
            </Lines>
          )}
          {view.not.length > 0 && (
            <Lines title="Not in it, and why">
              <ul className="space-y-2.5 py-2">{view.not.map((n) => <li key={n.wish} className="text-[15px] leading-relaxed text-ink-2"><b className="font-semibold text-ink [overflow-wrap:anywhere]">“{n.wish}”</b> {n.says}{n.settled && <span className="block text-ink [overflow-wrap:anywhere]">{n.settled}</span>}</li>)}</ul>
            </Lines>
          )}
        </div>
      )}
      {wrong && <p role="alert" className="mt-4 text-[15px] font-medium text-down">{wrong}</p>}
      <p role="status" className="sr-only">{told}</p>
    </section>
  )
}
