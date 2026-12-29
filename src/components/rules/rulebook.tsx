'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, cx, Spinner } from '@/components/ui'
import { errorText } from '@/lib/client'
import type { Terms } from '@/lib/rules'
import type { GamePlan, Plugins } from '@/lib/types'
import { chapterLine, CHAPTERS, NOTHING, notTaken, type ChapterText } from './chapters'
import { asItRuns, DeskProvider, itself, type Desk, type Game } from './context'
import { EarnFirst } from './earn'
import { Feel } from './feel'
import { FirstHours } from './first-hours'
import { Chevron, showProblem, TextButton } from './fields'
import { TickIcon } from './icons'
import { Money } from './money'
import { Notes } from './notes'
import { Packs } from './packs'
import { Players } from './players'
import { chapterOf, rowOf, type Book, type Chapter, type Problems } from './problems'
import { Rules } from './rules'
import { ShopChapter } from './shop'
import { TogetherChapter } from '../together/chapter'
import { suggestion, withoutSuggested, type Suggested, type Suggestion } from './suggest'
import { useKeptFocus } from './use-kept-focus'

const BODY: Record<Chapter, () => React.ReactNode> = { money: Money, rules: Rules, players: Players, together: TogetherChapter, shop: ShopChapter, feel: Feel, notes: Notes, packs: Packs }

interface RulebookProps {
  game: Game
  book: Book
  onChange: (next: Book) => void
  suggested: Suggested
  onSuggested: (next: Suggested) => void
  problems: Problems
  /** Everything was looked at once, for example because somebody pressed Launch. From then on every mistake is shown. */
  checked: boolean
  open: Chapter | null
  onOpen: (chapter: Chapter | null) => void
  /** The key of a problem to go to. A new object goes there again. */
  target: { key: string } | null
  plan: () => Promise<GamePlan>
  /** Only in the studio, where some things happen right away. */
  reload?: () => Promise<void>
  plugins: Plugins
  onPlugins: (next: Plugins) => void
  /** Where it is used. The create page asks about card packs next to the prompt. */
  chapters?: Chapter[]
}

const nothing = async () => {}

/** The rulebook: a page of contents where one chapter at a time is open. */
export function Rulebook({ game, book, onChange, suggested, onSuggested, problems, checked, open, onOpen, target, plan, reload = nothing, plugins, onPlugins, chapters }: RulebookProps) {
  const [{ row, added }, setRows] = useState<{ row: string | null; added: string | null }>({ row: null, added: null })
  const setRow = useCallback((id: string | null) => setRows({ row: id, added: null }), [])
  const [eventWanted, setEventWanted] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useKeptFocus(root)
  const latest = useRef(book)
  latest.current = book
  // A game that cannot be played together says nothing about it, unless somebody chose it while it could.
  const list = CHAPTERS.filter((c) => (chapters ? chapters.includes(c.id) : c.id !== 'together' || game.rooms.length > 0 || (!!game.config?.together && (book.settings.together?.way ?? 'alone') !== 'alone')))

  const replace = useCallback((next: Book) => { latest.current = next; onChange(next) }, [onChange])
  const go = useCallback((c: Chapter | null) => { setRow(null); onOpen(c) }, [onOpen, setRow])
  const waiting = notTaken(game.said, book.economy.rules).length
  const terms = useMemo<Terms>(() => ({ symbol: game.symbol, economy: book.economy, moments: game.moments, without: game.without }), [game.symbol, game.moments, game.without, book.economy])

  // To a mistake: open its chapter and its row, and once they are there, the field.
  useEffect(() => {
    if (!target) return
    onOpen(chapterOf(target.key))
    setRow(rowOf(target.key))
    const t = setTimeout(() => showProblem('[data-rulebook]'), 60)
    return () => clearTimeout(t)
    // Only a new target moves the page.
  }, [target])

  const desk: Desk = {
    game, book, terms, checked, row, added, openRow: setRow, showNew: (id) => setRows({ row: id, added: id }), plugins, plan, reload, goTo: go, replace, startEvent: () => { setEventWanted(true); go('money') }, eventWanted, eventStarted: useCallback(() => setEventWanted(false), []), setPlugins: onPlugins,
    change: (next) => replace({ ...latest.current, economy: { ...latest.current.economy, ...next } }),
    set: (next) => replace({ ...latest.current, settings: { ...latest.current.settings, ...next } }),
    problem: (key) => problems[key],
    problems: (start) => Object.entries(problems).flatMap(([k, v]) => (k === start || k.startsWith(`${start}.`) ? [v] : [])),
  }

  return (
    <DeskProvider value={desk}>
      <div ref={root} data-rulebook="" className="space-y-1">
        <EarnFirst />
        {!game.live && <FirstHours />}
        {list.map((c) => (
          <Leaf key={c.id} chapter={c} open={open === c.id} onToggle={() => go(open === c.id ? null : c.id)}
            line={c.id === 'money' && itself(desk) ? `Runs by itself until you decide. ${chapterLine(c.id, { ...book, economy: asItRuns(desk) }, terms, game.dials, plugins, game.rooms, game.match)}` : chapterLine(c.id, book, terms, game.dials, plugins, game.rooms, game.match)} bad={Object.keys(problems).filter((k) => chapterOf(k) === c.id).length}
            hint={c.id === 'rules' && waiting ? `Your description has ${waiting === 1 ? 'a rule' : `${waiting} rules`} in it. Open this to add ${waiting === 1 ? 'it' : 'them'}.` : null}
            suggest={c.id === 'packs' || c.id === 'together' ? null : (
              <Suggest chapter={c.id} desk={desk} mark={suggested[c.id]}
                onAdd={(s) => { replace(s.book); onSuggested({ ...suggested, [c.id]: s.mark }) }}
                onRemove={() => { replace(withoutSuggested(latest.current, suggested[c.id]!)); const { [c.id]: _gone, ...rest } = suggested; onSuggested(rest) }} />
            )} />
        ))}
      </div>
    </DeskProvider>
  )
}

/** One chapter. Closed it is a line on the page, open it is the only sheet of paper. */
function Leaf({ chapter: c, line, bad, hint, open, onToggle, suggest }: { chapter: ChapterText; line: string | null; bad: number; /** Something that waits for the creator here. */ hint: string | null; open: boolean; onToggle: () => void; suggest: React.ReactNode }) {
  const head = useRef<HTMLButtonElement>(null)
  const was = useRef<number | null>(null)
  // Another chapter above may close in the same moment. What was pressed stays under the finger.
  useLayoutEffect(() => {
    if (was.current === null || !head.current) return
    const moved = head.current.getBoundingClientRect().top - was.current
    was.current = null
    if (Math.abs(moved) > 2) window.scrollBy({ top: moved, behavior: 'instant' })
  }, [open])
  const Body = BODY[c.id]
  return (
    <section aria-labelledby={`chapter-${c.id}`} className={cx('scroll-mt-4 rounded-card transition-colors duration-200', open ? 'my-3! bg-surface' : 'hover:bg-sunken/70 dark:hover:bg-surface/60')}>
      <h2 className="font-sans! tracking-normal!">
        <button ref={head} type="button" id={`chapter-${c.id}`} aria-expanded={open} aria-controls={open ? `chapter-${c.id}-body` : undefined} data-problem={bad && !open ? '' : undefined}
          onClick={() => { was.current = head.current!.getBoundingClientRect().top; onToggle() }}
          className={cx('grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-5 gap-y-1 rounded-card px-4 text-left leading-normal sm:px-8', open ? 'pb-1 pt-6 sm:pt-8' : 'py-5 md:grid-cols-[176px_minmax(0,1fr)_auto]')}>
          <span className={cx('font-display font-semibold tracking-[-0.02em] transition-[font-size] duration-200 ease-soft', open ? 'text-[32px] leading-tight sm:text-4xl' : 'text-2xl leading-8')}>{c.name}</span>
          {!open && (
            <span className={cx('num text-pretty text-[17px] font-normal leading-7 max-md:col-start-1 max-md:row-start-2', bad ? 'font-medium! text-down' : line ? 'line-clamp-4 text-ink' : hint ? 'text-ink' : 'text-ink-3')}>
              {bad ? `${bad === 1 ? 'One thing needs' : `${bad} things need`} a fix.` : line ?? hint ?? NOTHING[c.id]}
              {!bad && line && hint && <span className="mt-1 block text-[15px] text-ink-2">{hint}</span>}
            </span>
          )}
          <span className={cx('flex h-8 items-center gap-2 text-ink-3 max-md:col-start-2 max-md:row-start-1', open && 'mt-1')}>
            {open && <span aria-hidden className="text-[15px] font-semibold max-sm:hidden">Close</span>}
            <Chevron open={open} className="size-5" />
          </span>
        </button>
      </h2>
      {open && (
        <div id={`chapter-${c.id}-body`} className="animate-unfold px-4 pb-6 sm:px-8 sm:pb-9">
          <p className="max-w-[64ch] text-pretty text-[17px] leading-relaxed text-ink-2">{c.can}</p>
          {suggest}
          <div className="mt-7"><Body /></div>
        </div>
      )}
    </section>
  )
}

/** First says what it would add. After that, one press takes all of it away again. */
function Suggest({ chapter, desk, mark, onAdd, onRemove }: { chapter: Chapter; desk: Desk; mark: Suggested[Chapter]; onAdd: (s: Suggestion) => void; onRemove: () => void }) {
  const [shown, setShown] = useState<{ busy: boolean; error?: string; plan?: GamePlan } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const { book, game } = desk
  const idea = shown?.plan ? suggestion(chapter, book, { economy: shown.plan.economy, said: shown.plan.said, template: game.template, moments: game.moments.length ? game.moments : shown.plan.moments, without: game.moments.length ? game.without : shown.plan.without }, game.prompt, game.symbol) : null

  const ask = async () => {
    setShown({ busy: true })
    try {
      const plan = await desk.plan()
      setShown({ busy: false, plan })
      requestAnimationFrame(() => box.current?.focus({ preventScroll: true }))
    } catch (e) {
      setShown({ busy: false, error: errorText(e) })
    }
  }

  if (mark) {
    return (
      <p role="status" className="mt-3 flex flex-wrap items-center gap-x-4 text-[15px] text-ink-2">
        <span className="flex items-center gap-2"><TickIcon className="size-5 text-up" />Our suggestion is in here.</span>
        <TextButton onClick={onRemove}>Take it out again</TextButton>
      </p>
    )
  }
  if (!shown?.plan) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-x-4">
        <TextButton aria-disabled={shown?.busy} onClick={() => { if (!shown?.busy) void ask() }}>{shown?.busy && <Spinner />}Suggest something for my game</TextButton>
        {shown?.error && <p role="alert" className="text-[15px] text-down">{shown.error}</p>}
      </div>
    )
  }
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label="Our suggestion" className="animate-unfold mt-4 rounded-[22px] bg-sunken p-5 outline-none sm:p-6 dark:bg-line/40">
      {idea ? (
        <>
          <p className="font-semibold">This is what we would add. Nothing is in yet.</p>
          <ul className="num mt-3 space-y-2 text-[15px] text-ink-2">{idea.lines.map((l) => <li key={l} className="flex gap-3"><span aria-hidden className="mt-[9px] size-1.5 shrink-0 rounded-full bg-ink-3" />{l}</li>)}</ul>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button tone="ink" onClick={() => { onAdd(idea); setShown(null) }}>Add this</Button>
            <Button tone="ghost" onClick={() => setShown(null)}>No, thanks</Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3"><p>We have nothing to add. It is all here already, or this chapter is full.</p><Button size="sm" className="h-10!" onClick={() => setShown(null)}>All right</Button></div>
      )}
    </div>
  )
}
