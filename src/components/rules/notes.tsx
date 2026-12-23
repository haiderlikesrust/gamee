'use client'

import { useState } from 'react'
import { cx } from '@/components/ui'
import { MILESTONES, type MilestoneId } from '@/lib/types'
import { useDesk } from './context'
import { Part } from './entry'
import { countOf, TextField } from './fields'
import { PlusIcon, TickIcon } from './icons'

/** What each step is about, in the words of somebody who asks for something. */
const STEPS: Record<MilestoneId, { about: string; ask: string }> = {
  playable: { about: 'The first version, minutes after the launch.', ask: 'Start in the middle of the action.' },
  core: { about: 'What a player does again and again.', ask: 'Dodging should matter more than shooting.' },
  world: { about: 'Places, light and pictures.', ask: 'Three areas that look completely different.' },
  economy: { about: 'The shop, the tiers and your rules.', ask: 'The shop is a small boat at the pier.' },
  depth: { about: 'More enemies, more levels, an ending.', ask: 'A secret door behind the waterfall.' },
  polish: { about: 'Sound, animation and the last touches.', ask: 'Slow piano while nothing happens, drums in a fight.' },
  upkeep: { about: 'Repairs, and what you ask for later.', ask: 'Fix things that feel unfair first.' },
}
const NEVER = ['Blood.', 'Real brands or real people.', 'Anything too scary for a child.', 'Sudden loud noises.']

export function Notes() {
  const { book: { settings: s }, set, problem, checked } = useDesk()
  const room = 300 - s.never.length
  return (
    <>
      <Part title="A wish for each step" text="The AI builds your game in steps, as the money comes in. Before a step starts, it reads your wish for it.">
        <ol>{MILESTONES.map((m, i) => <Wish key={m.id} id={m.id} name={m.name} n={i + 1} last={i === MILESTONES.length - 1} />)}</ol>
      </Part>
      <Part title="What it must never add" text="The AI reads this before every build, for as long as the game lives.">
        <div className="max-w-2xl">
          <TextField label="Never" rows={3} max={300} value={s.never} onChange={(never) => set({ never })} error={problem('never')} checked={checked} hint={countOf(s.never, 300)} />
          <div className="mt-2 flex flex-wrap gap-2">
            {NEVER.filter((x) => !s.never.includes(x) && x.length < room).map((x) => (
              <button key={x} type="button" onClick={() => set({ never: `${s.never.trim()} ${x}`.trim() })} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border-2 border-dashed border-line px-4 text-[15px] font-medium text-ink-2 transition hover:border-ink-3 hover:text-ink"><PlusIcon className="size-4" />{x.replace(/\.$/, '')}</button>
            ))}
          </div>
        </div>
      </Part>
    </>
  )
}

function Wish({ id, name, n, last }: { id: MilestoneId; name: string; n: number; last: boolean }) {
  const { book: { settings: s }, set, problem, checked, game } = useDesk()
  const text = s.wishes[id] ?? ''
  const [open, setOpen] = useState(false)
  const done = game.live?.milestones.find((m) => m.id === id)?.state === 'done'
  const write = (v: string) => { const { [id]: _old, ...rest } = s.wishes; set({ wishes: v ? { ...rest, [id]: v } : rest }) }
  const writing = open || text !== ''
  return (
    <li className="relative flex gap-4 pb-1 sm:gap-5">
      {!last && <span aria-hidden className="absolute bottom-0 left-[17px] top-10 w-0.5 rounded-full bg-line" />}
      <span aria-hidden className={cx('num z-10 mt-1.5 grid size-9 shrink-0 place-items-center rounded-full font-display font-semibold', done ? 'bg-up-soft text-up' : text ? 'bg-ink text-bg' : 'bg-sunken text-ink-2 dark:bg-line')}>{done ? <TickIcon /> : n}</span>
      {writing ? (
        <div className="min-w-0 flex-1 pb-5 pt-2.5">
          <TextField label={name} rows={2} max={400} value={text} placeholder={STEPS[id].ask} onChange={write} error={problem(`wishes.${id}`)} checked={checked} autoFocus={open && !text}
            hint={done ? 'This step is already built. Ask the AI for a change instead.' : countOf(text, 400) ?? STEPS[id].about} />
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="group -ml-2 flex min-h-14 min-w-0 flex-1 items-center gap-4 rounded-[16px] px-2 pb-4 pt-2.5 text-left">
          <span className="min-w-0 flex-1"><span className="block text-lg font-semibold leading-tight">{name}</span><span className="block text-[15px] text-ink-2">{done ? 'Already built.' : STEPS[id].about}</span></span>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[15px] font-semibold text-ink-3 transition group-hover:text-ink"><PlusIcon className="size-4" /><span className="max-sm:sr-only">Add a wish</span></span>
        </button>
      )}
    </li>
  )
}
