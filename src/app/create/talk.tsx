'use client'

import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { lineProblem, readOwn, type Meant } from '@/components/brief/check'
import { AddLine, Line, Lines } from '@/components/brief/lines'
import { PayoutsPaused } from '@/components/game/bits'
import { More, TextButton } from '@/components/rules/fields'
import { LooseLines } from '@/components/rules/loose'
import { borrowedNames } from '@/components/rules/plugins'
import { Button, cx, Spinner } from '@/components/ui'
import { alsoWanted, answer, briefOf, ASK_LIMITS, BRIEF_LIMITS, givenTo, hear, isAboutCoins, isLock, linesOf, looseOf, notesOf, openQuestions, questionsOf, settleSteps, strayEdits, type BuildStep, type Drawn, type Given, type Loose, type Question, type Talk as State, type Told } from '@/lib/brief'
import { settledLine } from '@/lib/lock'
import { MILESTONES, type BuybackSaid, type Contest, type Economy, type PublicConfig } from '@/lib/types'
import { CoinLines, coinsOf } from './coin-lines'
import type { TalkView } from './use-talk'

// The questions after the description, one at a time, and then the brief: what will be built, in lines the creator
// can change. What this site cannot do has to be settled before the launch. Everything else can be skipped.

const NAME = Object.fromEntries(MILESTONES.map((m) => [m.id, m.name])) as Record<BuildStep, string>
export const box = 'mt-3 rounded-[22px] bg-sunken px-4 py-5 @lg:px-6 dark:bg-line/50'
const word = (n: number) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][n] ?? `${n}`

const NO_ANSWER = 'The questions did not load. Try again, or go on. If something has to be settled first, the launch tells you, and it costs nothing.'

/** The rulebook of this launch, for what can be added to it from here. */
interface Money { /** What the description says about buybacks. */ buyback?: BuybackSaid; /** The contests it asks for. */ asked?: Contest[] | undefined; economy: Economy; symbol: string; onEconomy: (next: Economy) => void }

export function Talk({ view, config, typed, held, money, onRule }: { view: TalkView; config: PublicConfig | undefined; /** Enough words to read. */ typed: boolean; /** They wanted to go on without having seen the questions. */ held: boolean; money: Money; /** They want a rule from these words about coins. */ onRule: (words: string) => void }) {
  const { talk, busy, stale, failed, read, set } = view
  /** An answered question that is opened again. */
  const [again, setAgain] = useState<string | null>(null)
  /** Whoever pressed something here is taken along to what comes next. On a page that has just loaded nobody is moved. */
  const moved = useRef(false)
  if (!typed) return null
  if (busy || !talk) {
    return (
      <div role="status" className={cx(box, 'flex min-h-20 items-center gap-4')}>
        {busy && <Spinner />}
        <p className="flex-1 text-ink-2">{busy ? 'Reading your description' : failed ? NO_ANSWER : 'When you are done writing, the AI asks what it still needs to know.'}</p>
        {!busy && <Button size="sm" className="h-11! bg-surface!" onClick={read}>{failed ? 'Try again' : 'I am done'}</Button>}
      </div>
    )
  }
  if (stale) {
    return (
      <div role="status" className={cx(box, 'flex min-h-20 flex-wrap items-center gap-x-4 gap-y-3')}>
        <p className="flex-1 basis-56 text-ink-2">{failed ? NO_ANSWER : 'You changed the description. The AI reads it again when you are done. Your answers stay as long as they fit.'}</p>
        <Button size="sm" className="h-11! bg-surface!" onClick={read}>{failed ? 'Try again' : 'I am done'}</Button>
      </div>
    )
  }
  const all = questionsOf(talk)
  const open = openQuestions(talk)
  const now = again ? all.find((q) => q.id === again) : talk.skipped ? open.find(isLock) : open[0]
  const goTo = (id: string | null) => { moved.current = true; setAgain(id) }
  const loose = { onMake: (l: Loose) => onRule(l.words), onNothing: (words: string) => set(hear(talk, words)) }
  const said = coinsOf(talk)
  /** Who earns coins has one place, at the end of the questions. */
  const coins = said && <Lines title="Coins for players"><CoinLines {...said} {...loose} economy={money.economy} symbol={money.symbol} buyback={money.buyback} asked={money.asked} onChange={money.onEconomy} /><Payouts config={config} className="my-2" /></Lines>
  const give = (g: Given) => { goTo(null); set(answer(talk, g)) }
  return (
    <section aria-label="Questions about your game" className={box}>
      {now
        ? <Ask key={now.id} loose={<LooseLines className="mt-2" lines={looseOf(talk)} {...loose} />} talk={talk} view={view} config={config} q={now} at={all.indexOf(now) + 1} of={all.length} others={open.some((q) => !isLock(q)) && !talk.skipped} first={!again && !talk.given.length} held={held} again={!!again} moved={moved.current} onGive={give}
            onBack={again ? () => goTo(null) : all.indexOf(now) > 0 ? () => goTo(all[all.indexOf(now) - 1]!.id) : undefined}
            onSkip={() => { goTo(null); set({ ...talk, skipped: true }) }} />
        : talk.skipped && !talk.given.length && !talk.extra.length && !Object.keys(talk.edits).length
          ? <Skipped coins={coins} talk={talk} open={open.length} moved={moved.current} onAnswer={() => { goTo(null); set({ ...talk, skipped: false }) }} />
          : <Brief coins={coins} talk={talk} view={view} config={config} open={open.length} moved={moved.current} onAgain={goTo} onAnswer={() => { goTo(null); set({ ...talk, skipped: false }) }} set={set} />}
    </section>
  )
}

/** The heading that takes the place of the one before it. */
function useArrive(moved: boolean) {
  const head = useRef<HTMLHeadingElement>(null)
  const go = useRef(moved)
  useEffect(() => {
    if (!go.current) return
    head.current?.focus({ preventScroll: true })
    head.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [])
  return head
}

/** What was understood, and what is not possible. Shown before the first question. What a question is about it says itself, and somebody else's name is told about right under the description. */
function Understood({ talk, notes, loose, head }: { talk: State; loose?: ReactNode; notes: Told[]; head?: Ref<HTMLHeadingElement> }) {
  return (
    <>
      <h3 ref={head} tabIndex={-1} className="scroll-mt-28 outline-none font-sans! text-[15px] font-semibold tracking-normal! text-ink-2">What the AI understood</h3>
      <p className="mt-1 text-pretty text-lg leading-relaxed [overflow-wrap:anywhere]">{talk.ask.understood}</p>
      <Notes notes={notes} />
      {loose}
    </>
  )
}

function Notes({ notes }: { notes: Told[] }) {
  if (!notes.length) return null
  return (
    <ul className="mt-3 space-y-2.5">
      {notes.map((n) => { const settled = settledLine(n); return <li key={n.says} className="text-[15px] leading-relaxed text-ink-2"><b className="font-semibold text-ink [overflow-wrap:anywhere]">“{n.wish}”</b> {n.says}{settled && <span className="block text-ink [overflow-wrap:anywhere]">{settled}</span>}</li> })}
    </ul>
  )
}

/** What they left to the AI, in one line each, as soon as they did. */
function Decided({ talk }: { talk: State }) {
  const mine = notesOf(talk).filter((n) => n.how === 'you' && n.instead)
  if (!mine.length) return null
  return (
    <ul role="status" className="mb-4 space-y-1.5 rounded-[18px] bg-surface px-4 py-3 text-[15px] leading-relaxed dark:bg-line">
      {mine.map((n) => <li key={n.id} className="[overflow-wrap:anywhere]"><span className="text-ink-2">Instead of “{n.wish}”:</span> {n.instead}</li>)}
    </ul>
  )
}

/** Whoever says who earns coins hears when nothing is paid at the moment. The third step says the same. */
const Payouts = ({ config, className }: { config: PublicConfig | undefined; className?: string }) => (config?.payoutsEnabled === false
  ? <p role="status" className={cx('text-[15px]', className)}><b className="font-semibold">Payouts are switched off on this site right now.</b> What comes in for players is saved until they are on.</p>
  : <PayoutsPaused on={!!config?.paused.payouts} className={cx('bg-surface! dark:bg-line!', className)} />)

export const tile = 'flex min-h-14 w-full items-center gap-3 rounded-[18px] bg-surface px-4 py-3 text-left font-semibold leading-snug transition hover:bg-line/40 dark:bg-line dark:hover:bg-line/70'

function Ask({ talk, loose, view, config, q, at, of, others, first, held, again, moved, onGive, onBack, onSkip }: {
  talk: State; loose: ReactNode; view: TalkView; config: PublicConfig | undefined; q: Question; at: number; of: number; /** There are open questions that can be skipped. */ others: boolean; first: boolean; held: boolean; again: boolean; moved: boolean
  onGive: (g: Given) => void; onBack?: () => void; onSkip: () => void
}) {
  const id = useId()
  const head = useArrive(moved)
  const was = givenTo(talk, q.id)
  const [own, setOwn] = useState(was?.own ?? '')
  const [wrong, setWrong] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  const useOwn = async () => {
    const text = own.replace(/\s+/g, ' ').trim()
    if (!text) return
    setChecking(true)
    const r = await readOwn(text, q.topic, view.template)
    setChecking(false)
    // What takes the place of something impossible has to be possible itself.
    if (r.cannot && (isLock(q) || (!r.rules.length && !r.offers.length))) return setWrong(`${r.quote ? `“${r.quote}”: ` : ''}${r.says} Pick an answer, or say it another way.`)
    onGive({ question: q, own: text, ...(r.says && { says: r.says }), ...(r.rules.length > 0 && { rules: r.rules }), ...(r.offers.length > 0 && { offers: r.offers }) })
  }

  const lock = isLock(q)
  // With nothing possible in its place, there is nothing to decide.
  const decide = !lock || q.answers.length > 1 || isAboutCoins(q)
  return (
    <div>
      {held && first && !view.open.length && <p role="status" className="mb-4 text-pretty font-medium">Before you go on: the AI has {word(of)} {of === 1 ? 'question' : 'short questions'}. Answer what you like, or press the button again to go on without.</p>}
      {!first && <Decided talk={talk} />}
      {first && <><Understood loose={loose} talk={talk} notes={talk.ask.notes.filter((n) => n.id !== 'brands' || !borrowedNames(talk.prompt).length)} /><hr className="my-5 border-line" /></>}
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p className="num text-[15px] text-ink-2">{again && was ? 'Change your answer' : `Question ${at} of ${of}`}</p>
        {onBack && <TextButton className="ml-0! mr-0!" onClick={onBack}>{again ? 'Leave it' : 'Back'}</TextButton>}
      </div>
      {q.says && [{ wish: q.quote, says: q.says }, ...(q.also ?? [])].map((n) => <p key={n.says} className="mt-1 max-w-[62ch] text-pretty text-[17px] leading-relaxed text-ink-2">{n.wish && <b className="font-semibold text-ink [overflow-wrap:anywhere]">“{n.wish}”</b>} {n.says}</p>)}
      {q.where && <p className="mt-1 max-w-[62ch] text-pretty text-[17px] leading-relaxed text-ink-2">{q.where}</p>}
      <h3 ref={head} id={id} tabIndex={-1} className="mt-1 scroll-mt-28 scroll-mb-40 text-balance text-2xl leading-tight outline-none">{q.text}</h3>
      {q.topic === 'coins' && !q.after && <Payouts config={config} className="mt-3" />}
      <div role="group" aria-labelledby={id} className="mt-4 grid gap-2 @sm:grid-cols-2">
        {q.answers.map((a) => (
          <button key={a.id} type="button" aria-pressed={was?.pick === a.id} onClick={() => onGive({ question: q, pick: a.id })} className={cx(tile, was?.pick === a.id && 'outline-[2.5px] outline-ink outline-solid')}>{a.text}</button>
        ))}
        {decide && <button type="button" aria-pressed={!!was?.you} onClick={() => onGive({ question: q, you: true })} className={cx(tile, 'bg-transparent! font-medium! text-ink-2 shadow-[inset_0_0_0_2px_var(--color-line)] hover:text-ink', was?.you && 'outline-[2.5px] outline-ink outline-solid')}>{isAboutCoins(q) ? 'I set that later' : 'You decide'}</button>}
        {lock && <button type="button" aria-pressed={!!was?.meant} onClick={() => onGive({ question: q, meant: true })} className={cx(tile, 'bg-transparent! font-medium! text-ink-2 shadow-[inset_0_0_0_2px_var(--color-line)] hover:text-ink', was?.meant && 'outline-[2.5px] outline-ink outline-solid')}>I did not mean it that way</button>}
      </div>
      <form className="mt-4" onSubmit={(e) => { e.preventDefault(); void useOwn() }}>
        <label htmlFor={`${id}-own`} className="block text-sm font-semibold">Or in your own words</label>
        <div className="mt-1.5 flex gap-2 max-[430px]:flex-col">
          <input id={`${id}-own`} value={own} maxLength={ASK_LIMITS.own} autoComplete="off" aria-invalid={!!wrong} aria-describedby={wrong ? `${id}-wrong` : undefined} onChange={(e) => { setOwn(e.target.value); setWrong(null) }}
            className="h-12 min-w-0 flex-1 rounded-control bg-surface max-[430px]:flex-none px-4 outline-none transition focus-visible:outline-2 focus-visible:outline-ink focus-visible:outline-solid aria-invalid:outline-2 aria-invalid:outline-down aria-invalid:outline-solid dark:bg-bg/60" />
          <Button type="submit" tone="ink" disabled={!own.trim()} busy={checking}>Use this</Button>
        </div>
        {wrong && <p id={`${id}-wrong`} role="alert" className="mt-2 text-[15px] text-down">{wrong}</p>}
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-x-4">
        {lock && <p className="max-w-[62ch] text-pretty text-[15px] text-ink-2">You can launch as soon as this is settled. That way nobody waits for a game that cannot be built.</p>}
        {(!lock || (others && !again)) && <TextButton onClick={onSkip}>{lock ? 'Skip the other questions' : first ? 'Skip the questions' : 'Skip the rest'}</TextButton>}
        {view.signIn && first && <p className="text-[15px] text-ink-2">These are questions for any game of this kind. <TextButton className="ml-0! mr-0! inline! min-h-0! px-0!" onClick={() => void view.signIn!().catch(() => {})}>Sign in</TextButton> and the AI asks about your idea.</p>}
      </div>
    </div>
  )
}

function Skipped({ talk, coins, open, moved, onAnswer }: { talk: State; coins: ReactNode; open: number; moved: boolean; onAnswer: () => void }) {
  const head = useArrive(moved)
  return (
    <div>
      <Understood talk={talk} notes={notesOf(talk).filter((n) => n.id !== 'rule')} head={head} />
      <p className="mt-4 text-pretty text-ink-2">You skipped the questions. The AI decides what your description leaves open. Who earns coins stays up to you{coins ? '' : ', in the next step'}.</p>
      {open > 0 && <Button size="sm" className="mt-3 h-11! bg-surface!" onClick={onAnswer}>Answer {word(open)} {open === 1 ? 'question' : 'questions'}</Button>}
      {coins}
    </div>
  )
}

/** What the answer was, for the list under the brief. */
function saidTo(q: Question, g: Given | undefined) {
  // Coins are never up to the AI.
  if (g?.meant) return 'You did not mean it that way.'
  if (!g && isLock(q)) return 'Open. This has to be settled before the launch.'
  if (!g || g.you) return isAboutCoins(q) ? 'Open. You can set it in the next step.' : g ? 'You left it to the AI.' : 'Not answered. The AI decides.'
  return g.own ?? g.question.answers.find((a) => a.id === g.pick)?.text ?? ''
}

function Brief({ talk, coins, view, config, open, moved, onAgain, onAnswer, set }: { talk: State; coins: ReactNode; view: TalkView; config: PublicConfig | undefined; open: number; moved: boolean; onAgain: (id: string) => void; onAnswer: () => void; set: (next: State) => void }) {
  const head = useArrive(moved)
  const lines = linesOf(talk)
  const before = linesOf({ ...talk, edits: {} })
  const out = before.filter((l) => talk.edits[l.key]?.text === null && talk.edits[l.key]!.of === l.text)
  const game = lines.find((l) => l.side === 'game')
  const must = settleSteps(lines.filter((l) => l.side === 'must')).slice(0, BRIEF_LIMITS.must)
  const never = lines.filter((l) => l.side === 'never').slice(0, BRIEF_LIMITS.never)
  const [first, later] = [must.filter((l) => l.step === 'playable'), must.filter((l) => l.step !== 'playable')]
  const notes = notesOf(talk).filter((n) => n.id !== 'rule')
  const asked = questionsOf(talk)
  const strays = strayEdits(talk)
  const check = lineProblem(view.template, undefined, briefOf(talk).not)

  /** "I did not mean it that way" is remembered beside the line. */
  const meaning = (meant: Meant[] = []) => ({ ...talk, ...(meant.length > 0 && { meant: [...meant, ...(talk.meant ?? [])].slice(0, BRIEF_LIMITS.not) }) })
  const edit = (l: Drawn, text: string | null, meant?: Meant[]) => {
    if (l.key.startsWith('+')) return set({ ...meaning(meant), extra: text === null ? talk.extra.filter((x) => x.key !== l.key) : talk.extra.map((x) => (x.key === l.key ? { ...x, text } : x)) })
    // What it said before the change belongs to it: when an answer changes, the new line counts.
    set({ ...meaning(meant), edits: { ...talk.edits, [l.key]: { of: before.find((x) => x.key === l.key)?.text ?? l.text, text, ...(l.side !== 'game' && { side: l.side }) } } })
  }
  const without = (key: string) => Object.fromEntries(Object.entries(talk.edits).filter(([k]) => k !== key))
  const again = ({ key, side, text }: (typeof strays)[number]) => (side === 'game'
    ? set({ ...talk, edits: { ...talk.edits, game: { of: talk.ask.game, text } } })
    : set({ ...talk, edits: without(key), extra: [...talk.extra, { key: `+${Date.now().toString(36)}`, side, text }] }))
  const add = (side: 'must' | 'never') => (text: string, meant?: Meant[]) => set({ ...meaning(meant), extra: [...talk.extra, { key: `+${Date.now().toString(36)}`, side, text }] })
  const row = (l: Drawn, note?: string) => <Line key={l.key} text={l.text} what="Change this line" max={BRIEF_LIMITS.line} note={note} check={l.side === 'must' ? check : undefined} onSave={(t, meant) => edit(l, t, meant)} onRemove={() => edit(l, null)} />

  return (
    <div>
      <h3 ref={head} tabIndex={-1} className="scroll-mt-28 text-2xl leading-tight outline-none">This is what the AI builds</h3>
      <p className="mt-1.5 max-w-[62ch] text-pretty text-ink-2">Change what does not fit. The AI works from this at every step, and you can change it after the launch as well.</p>
      {open > 0 && <p className="mt-3 flex flex-wrap items-center gap-x-4"><span>{open === 1 ? 'One question is' : `${word(open)[0]!.toUpperCase()}${word(open).slice(1)} questions are`} open.</span><TextButton onClick={onAnswer}>Answer {open === 1 ? 'it' : 'them'}</TextButton></p>}

      <div className="mt-6">
        <Lines title="The game">{game && <Line text={game.text} what="Change what the game is" max={BRIEF_LIMITS.game} rows={4} big check={check} onSave={(t, meant) => edit(game, t, meant)}
          note={game.text === talk.ask.game && game.text.endsWith(' ...') ? 'This is the beginning of your description. The AI gets all of it.' : undefined} />}</Lines>
        <Lines title="With the first build" text={`${config?.paused.building ? 'Building is paused on this site right now, so it starts once that is over.' : 'It starts right after the launch.'} It is small: the names, the light, the numbers and what makes your idea recognisable in the first minute.`}>{first.map((l) => row(l))}</Lines>
        <Lines title="Later, when trading has paid for it" text="Each step starts as soon as the fees cover it. Without trading they do not come.">
          {later.map((l) => row(l, NAME[l.step]))}
          <AddLine label="What must be in the game" placeholder="The hero can climb walls." max={BRIEF_LIMITS.line} check={check} onAdd={add('must')} full={must.length >= BRIEF_LIMITS.must ? `${BRIEF_LIMITS.must} lines is the most.` : null}>Add something it must have</AddLine>
        </Lines>
        <Lines title="Must never be in it" text={never.length ? 'What the starting game has of it goes out in the first steps. A build that brings one in does not go live.' : undefined}>
          {never.map((l) => { const w = alsoWanted(l, lines); return row(l, w ? `“${w}” also stands in what the AI builds. This line counts more.` : undefined) })}
          <AddLine label="What must never be in the game" placeholder="Blood." max={BRIEF_LIMITS.line} onAdd={add('never')} full={never.length >= BRIEF_LIMITS.never ? `${BRIEF_LIMITS.never} lines is the most.` : null}>Add something it must never have</AddLine>
        </Lines>
        {out.length > 0 && <TextButton className="mt-3 ml-0!" onClick={() => set({ ...talk, edits: Object.fromEntries(Object.entries(talk.edits).filter(([k]) => !out.some((l) => l.key === k))) })}>Put back {out.length === 1 ? 'the line' : `the ${word(out.length)} lines`} you took out</TextButton>}
        {strays.length > 0 && (
          <Lines title="You wrote this before you changed the description">
            {strays.map((s) => (
              <div key={s.key} className="flex flex-wrap items-center gap-x-4 py-2.5">
                <p className="min-w-0 flex-1 basis-64 leading-relaxed [overflow-wrap:anywhere]">{s.text}</p>
                <span className="flex gap-x-4"><TextButton className="ml-0!" aria-label={`Use this again: ${s.text.slice(0, 60)}`} onClick={() => again(s)}>Use it again</TextButton><TextButton className="ml-0! mr-0!" aria-label={`Forget this: ${s.text.slice(0, 60)}`} onClick={() => set({ ...talk, edits: without(s.key) })}>Forget it</TextButton></span>
              </div>
            ))}
          </Lines>
        )}
        {notes.length > 0 && <Lines title="Not in it, and why"><div className="pb-1"><Notes notes={notes} /></div></Lines>}
        {coins}
        {asked.length > 0 && (
          <div className="mt-5"><More label="Your answers"><div className="divide-y divide-line">
            {asked.map((q) => (
              <div key={q.id} className="flex items-start gap-3 py-2.5">
                <p className="min-w-0 flex-1 leading-relaxed [overflow-wrap:anywhere]"><span className="block text-[15px] text-ink-2">{q.text}</span><span className={cx(!givenTo(talk, q.id) && 'text-ink-3')}>{saidTo(q, givenTo(talk, q.id))}</span></p>
                <TextButton className="ml-0! mr-0!" aria-label={`Change your answer to: ${q.text}`} onClick={() => onAgain(q.id)}>{givenTo(talk, q.id) ? 'Change' : 'Answer'}</TextButton>
              </div>
            ))}
          </div></More></div>
        )}
      </div>
    </div>
  )
}
