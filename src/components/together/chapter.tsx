'use client'

import type { ReactNode } from 'react'
import { useDesk, waysNow } from '@/components/rules/context'
import { Part } from '@/components/rules/entry'
import { Chevron, TextButton } from '@/components/rules/fields'
import { TickIcon, WaitIcon } from '@/components/rules/icons'
import { ruleLine } from '@/components/rules/chapters'
import { cx } from '@/components/ui'
import { meetOf, type Plays } from '@/lib/match'
import type { RoomsTested } from '@/lib/rooms'
import type { GameDetail } from '@/lib/types'
import { ChatChoice } from './chat-choice'
import { TOGETHER_QUESTION, TogetherChoice } from './choice'
import { FromWords } from './said'
import type { Meets } from './words'

// The chapter "Playing together" in the studio.

type State = { is: 'works' | 'waits' | 'alone'; text: string }

/** Whether people can really play it together now, and if not, what it waits for. */
export function togetherState(s: Meets, plays: Plays, tested: RoomsTested, live: Pick<GameDetail, 'together' | 'settings'> | null): State {
  const { together: t, match } = s
  if (!t || t.way === 'alone') return { is: 'alone', text: 'Your game is for one player.' }
  const { ways, waits, rests } = meetOf(s, plays, tested)
  if (rests === 'fault') return { is: 'waits', text: tested === 'broken' ? 'Our test found a problem with playing together in this version of your game. Until it is fixed, everybody plays alone.' : 'We have not tested playing together in this version of your game yet. Until then, everybody plays alone.' }
  if (!ways.length) return { is: 'waits', text: 'This version of your game cannot be played like that. Until it can, everybody plays alone.' }
  const saved = JSON.stringify([live?.settings.together, live?.settings.match]) === JSON.stringify([t, match])
  if (saved && live?.together?.rests === 'away') return { is: 'waits', text: 'Matches cannot start on this site at the moment. Everybody plays alone until they can.' }
  return { is: 'works', text: `${saved ? 'Works now.' : 'Works for every match after you save.'}${waits.length ? ' A part of what you chose waits until your game can do it.' : ''}` }
}

export function TogetherChapter() {
  const desk = useDesk(), { game, book, set, replace, goTo, openRow, startEvent } = desk
  const { together } = book.settings
  const t = book.economy.treasury
  const state = togetherState(book.settings, game, game.roomsTested ?? null, game.live)
  const ways = waysNow(desk).map((w) => w.way)
  const counts = (c: readonly string[] | undefined) => !c || ways.some((w) => c.includes(w))
  const versus = ways.includes('versus')
  const open = (chapter: 'money' | 'rules', id: string) => () => { goTo(chapter); openRow(id) }
  const lines: { key: string; text: string; onClick: () => void }[] = !ways.length ? [] : [
    ...(versus && t.matchPrize ? [{ key: 'prize', text: 'The prize for winning a match', onClick: () => goTo('money') }] : []),
    ...t.contests.filter((c) => counts(c.counts)).map((c) => ({ key: c.id, text: `The contest “${c.name.trim() || 'without a name'}”`, onClick: open('money', c.id) })),
    ...book.economy.rules.filter((r) => r.on && (r.when.on === 'won' ? versus : counts(r.counts)) && r.then.some((x) => x.do === 'coins')).map((r) => ({ key: r.id, text: ruleLine(r, desk.terms), onClick: open('rules', r.id) })),
  ]
  return (
    <>
      <FromWords className="mb-8" said={game.saidTogether} rooms={game.rooms} book={book} onTake={(next) => replace({ ...book, ...next })} onPlan={startEvent} />
      <Part title={TOGETHER_QUESTION}>
        <TogetherChoice plays={game} value={book.settings} onChange={({ together, match }) => set({ together, match })} />
        {together && (
          <p role="status" className={cx('mt-5 flex items-start gap-2 text-[15px]', state.is === 'works' ? 'text-up' : 'text-ink-2')}>
            {state.is === 'works' ? <TickIcon className="mt-0.5 size-5 shrink-0" /> : state.is === 'waits' ? <WaitIcon className="mt-0.5 size-5 shrink-0" /> : null}<span>{state.text}</span>
          </p>
        )}
        {ways.length > 0 && <div className="mt-6"><ChatChoice value={book.settings} onChange={set} /></div>}
      </Part>
      {ways.length > 0 && (
        <Part title={`What a match can earn`} text={lines.length ? 'All of this counts in matches with others too, from the next round on. A round that is running keeps the rules it started with. Tap one to change where it counts.' : 'Nothing pays for matches yet, so they are for fun. People can still play them.'}>
          {lines.length > 0 && <ul className="divide-y divide-line border-y border-line">{lines.map((l) => <Line key={l.key} onClick={l.onClick}>{l.text}</Line>)}</ul>}
          <div className="mt-2 flex flex-wrap gap-x-5">
            {versus && !t.matchPrize && <TextButton onClick={() => { goTo('money'); setTimeout(() => document.getElementById('part-match')?.scrollIntoView({ block: 'start' }), 60) }}>Pay the winner of a match</TextButton>}
            {!lines.length && <TextButton onClick={() => goTo('money')}>Make a contest</TextButton>}
          </div>
        </Part>
      )}
    </>
  )
}

const Line = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <li><button type="button" onClick={onClick} className="group flex min-h-12 w-full items-center gap-3 py-2.5 text-left"><span className="num min-w-0 flex-1 leading-snug [overflow-wrap:anywhere] group-hover:underline group-hover:decoration-line group-hover:decoration-2 group-hover:underline-offset-4">{children}</span><Chevron className="size-5 -rotate-90 text-ink-3" /></button></li>
)

