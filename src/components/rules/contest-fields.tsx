'use client'

import { useId } from 'react'
import { cx } from '@/components/ui'
import { usd } from '@/lib/client'
import { HOLD_OPTION } from '@/lib/fair-wire'
import type { Contest, SplitId } from '@/lib/types'
import { useDesk, waysNow, worth } from './context'
import { LISTS, WhereItCounts } from './counts'
import { Choice, More, NumberField, Slider, Stepper, Toggle } from './fields'
import { places } from '@/lib/split'
import { POT_FILL } from './split-bar'

// What a contest and an event have in common: how much, for whom, and what counts.

type Contestlike = Pick<Contest, 'name' | 'measure' | 'counts' | 'boosts' | 'winners' | 'split' | 'minHold' | 'minScore' | 'share' | 'holdCap'>

const SPLIT_NAMES: { id: SplitId; name: string }[] = [{ id: 'ladder', name: 'Gentle' }, { id: 'steep', name: 'Steep' }, { id: 'even', name: 'Equal' }]

export function ContestFields<T extends Contestlike>({ value: c, onChange, at, checked, min, max, mostWinners = 50, pot, more }: {
  value: T; onChange: (next: Partial<Contestlike>) => void; at: (field: string) => string | undefined; checked: boolean
  min: number; max: number; mostWinners?: number
  /** Which pot pays, and what is in it now if there is a game already. */ pot: { id: 'prizes' | 'events'; name: string; usd: number | null }
  more?: React.ReactNode
}) {
  const desk = useDesk(), { game } = desk
  const id = useId()
  const versus = waysNow(desk).some((w) => w.way === 'versus')
  const beaten = c.measure === 'beaten'
  /** Beating somebody only happens against each other, so the two always go together. */
  const measured = (measure: Contest['measure']) => onChange({ measure, ...(measure === 'beaten' ? { counts: ['versus'], minScore: 0 } : beaten && { counts: undefined }) })
  const parts = places(c.split, c.winners)
  const holds = pot.usd && pot.usd >= 1 ? pot.usd : 100
  const prize = Number.isFinite(c.share) ? (holds * c.share) / 100 : 0
  return (
    <div className="space-y-7">
      <div>
        <div className="flex items-end justify-between gap-4">
          <label htmlFor={id} className="text-sm font-semibold">How much of the {pot.name} pot is paid out</label>
          <Stepper label="Share of the pot, percent" value={c.share} min={min} max={max} step={1} decimals suffix="%" onChange={(share) => onChange({ share })} className="w-[156px] shrink-0" aria-invalid={at('share') && checked ? true : undefined} />
        </div>
        <Slider id={id} aria-label={`Share of the ${pot.name} pot`} aria-valuetext={`${c.share}%`} value={c.share} min={min} max={max} step={min < 1 ? 0.5 : 1} onChange={(share) => onChange({ share })} />
        {at('share') && checked && <p className="text-[13px] text-down">{at('share')}</p>}
      </div>

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <div>
          <p className="mb-1.5 text-sm font-semibold">Winners</p>
          <Stepper label="Winners" value={c.winners} min={1} max={mostWinners} onChange={(winners) => onChange({ winners })} className="w-full" aria-invalid={at('winners') && checked ? true : undefined} />
          {at('winners') && checked && <p className="mt-1.5 text-[13px] text-down">{at('winners')}</p>}
        </div>
        <Choice label="How they share it" value={c.split} options={SPLIT_NAMES} onChange={(split) => onChange({ split })} />
      </div>
      <Places parts={parts} fill={POT_FILL[pot.id]} prize={prize} line={!Number.isFinite(c.share) || !Number.isFinite(c.winners) ? 'Say how much is paid out and to how many, and this shows what each place gets.' : `${pot.usd && pot.usd >= 1 ? `The ${pot.name} pot has ${usd(holds)} now, so this would pay about` : `If the ${pot.name} pot holds $100, this pays about`} ${usd(prize)}${c.winners > 1 ? ', like this.' : '.'}`} />

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <Choice label="What counts" value={c.measure} options={[{ id: 'best', name: 'The best run' }, { id: 'total', name: 'All runs together' }, ...(versus || beaten ? [{ id: 'beaten' as const, name: 'Players beaten' }] : [])]} onChange={measured}
          hint={beaten ? 'Every other player somebody beats in a match is one point. The same person counts once a day.' : undefined} />
        <NumberField label={`Coins a winner must hold`} unit={game.symbol} value={c.minHold} onChange={(minHold) => onChange({ minHold })} error={at('minHold')} checked={checked}
          hint={c.minHold > 0 ? worth(c.minHold, game.price, usd) : `${c.minHold === 0 ? 'Anybody' : 'With 0, anybody'} can win, also with many new wallets.`} />
      </div>
      {beaten ? !versus && <WhereItCounts value={['versus']} onChange={() => measured('best')} /> : <WhereItCounts value={c.counts} onChange={(counts) => onChange({ counts })} hint={LISTS} />}
      {beaten && pot.id === 'events' && c.share >= 20 && <p role="note" className="max-w-[64ch] text-pretty text-[15px] text-ink-2">Keep this small until many people play here. With few players, one person with several wallets can take a good part of it.</p>}
      <More label="More rules" open={checked && !!at('minScore')}>
        <div className="space-y-6">
          <Toggle label={HOLD_OPTION.title} checked={!!c.holdCap} onChange={(on) => onChange({ holdCap: on || undefined })} note={c.holdCap ? HOLD_OPTION.line : undefined} />
          <Toggle label="Score boosts count" checked={c.boosts} onChange={(boosts) => onChange({ boosts })} note={c.boosts ? 'Holders with a boost have it easier.' : 'Everybody is ranked by the plain score.'} />
          <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
            <NumberField label={beaten ? 'Fewest points that can win' : 'Lowest score that can win'} value={c.minScore} onChange={(minScore) => onChange({ minScore })} error={at('minScore')} checked={checked} hint="0 is no limit." />
            {more}
          </div>
        </div>
      </More>
    </div>
  )
}

/** Who gets how much, as steps. */
function Places({ parts, fill, prize, line }: { parts: number[]; fill: string; prize: number; line: string }) {
  const shown = parts.slice(0, 10)
  const top = shown[0]!
  return (
    <div className="rounded-[18px] bg-surface px-4 pb-4 pt-4">
      <p className="num text-[15px] text-ink-2">{line}</p>
      {parts.length > 1 && prize > 0 && (
        <ol aria-label="What each place gets" className="num mt-4 flex h-24 items-end gap-1">
          {shown.map((p, i) => {
            const said = i < 3 || i === shown.length - 1
            return (
              <li key={i} className="flex h-full min-w-0 flex-1 flex-col justify-end text-center" aria-label={`Place ${i + 1}: ${usd(prize * p)}`}>
                <span aria-hidden className={cx('mb-1 text-[13px] font-semibold', !said && 'invisible', i > 0 && shown.length > 4 && 'max-sm:invisible')}>{usd(prize * p)}</span>
                <span aria-hidden className={cx('mx-auto w-full max-w-14 rounded-b-[3px] rounded-t-[8px] transition-[height] duration-300 ease-soft', fill)} style={{ height: `${Math.max((p / top) * 100, 3) * 0.72}%` }} />
              </li>
            )
          })}
        </ol>
      )}
      {parts.length > 10 && prize > 0 && <p className="num mt-2 text-[13px] text-ink-3">And {parts.length - 10} more places, down to {usd(prize * parts.at(-1)!)}.</p>}
    </div>
  )
}
