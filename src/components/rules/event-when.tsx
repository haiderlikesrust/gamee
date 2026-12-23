'use client'

import { useEffect, useRef, useState } from 'react'
import { serverNow } from '@/lib/clock'
import { lasting, type Slot } from '@/lib/limits'
import { CUP_LIMITS, type CupInput } from '@/lib/types'
import { Choice, TimeField, zoneName } from './fields'
import { Fixes, MinutesField } from './length'
import { MINUTE, slotStop } from './lengths'

type Times = Pick<CupInput, 'startsAt' | 'endsAt'>

/**
 * When an event of a running game starts: so many minutes from now, or at a day and a time. And how long it lasts.
 * "In 30 minutes" is meant from the moment it is planned, so the time moves along until then.
 */
export function EventWhen({ value: e, others, onChange, onTick, at, checked }: {
  value: CupInput; others: Slot[]; onChange: (next: Partial<CupInput>) => void
  /** The clock moved on, and nobody changed anything. */ onTick: (next: Times) => void
  at: (field: string) => string | undefined; checked: boolean
}) {
  const [how, setHow] = useState<'in' | 'at'>(() => (Number.isFinite(e.startsAt) ? 'at' : 'in'))
  const [wait, setWait] = useState(NaN)
  // Without a start there is still a length, so that it can be said first.
  const [length, setLength] = useState(() => (e.endsAt - e.startsAt) / MINUTE)
  const from = (startsAt: number, minutes = length): Times => ({ startsAt, endsAt: startsAt + minutes * MINUTE })
  const soon = () => Math.round((serverNow() + wait * MINUTE) / 1000) * 1000

  const tick = useRef(() => {})
  tick.current = () => { if (how === 'in' && Number.isFinite(wait)) onTick(from(soon())) }
  useEffect(() => { const t = setInterval(() => tick.current(), 5000); return () => clearInterval(t) }, [])

  const share = Number.isFinite(e.share) ? e.share : 1
  const stop = Number.isFinite(e.startsAt) && Number.isFinite(length) ? slotStop({ name: e.name, startsAt: e.startsAt, endsAt: e.startsAt + length * MINUTE, share }, others, e.startsAt - serverNow()) : null
  const fix = (s: Partial<Slot>) => {
    const startsAt = s.startsAt ?? e.startsAt
    const minutes = s.endsAt === undefined ? length : Math.round((s.endsAt - startsAt) / MINUTE)
    if (s.startsAt !== undefined && how === 'in') setWait(Math.ceil((s.startsAt - serverNow()) / MINUTE))
    setLength(minutes)
    onChange({ ...from(startsAt, minutes), ...(s.share && { share: s.share }) })
  }
  const begins = stop?.at === 'startsAt' ? stop : null
  return (
    <>
      <div className="space-y-4">
        <Choice label="Starts" value={how} options={[{ id: 'in', name: 'Soon' }, { id: 'at', name: 'At a day and a time' }]} onChange={(next) => {
          setHow(next)
          if (next === 'in') { setWait(NaN); onChange({ startsAt: NaN, endsAt: NaN }) }
        }} />
        {how === 'in' ? (
          <MinutesField label="From now, in" value={wait} min={10} max={CUP_LIMITS.aheadDays * 1440} checked={checked} stop={begins} onFix={fix}
            onChange={(minutes) => { setWait(minutes); onChange(from(serverNow() + minutes * MINUTE)) }} minText="Sooner is not possible, so that players hear about it."
            says={Number.isFinite(e.startsAt) && Number.isFinite(wait) ? <>It starts at <span className="font-medium">{clock(e.startsAt)}</span>, your time.</> : 'Counted from the moment you plan it.'} />
        ) : (
          <div>
            <TimeField label="Day and time" value={e.startsAt} onChange={(ts) => onChange(from(ts ?? NaN))} error={begins ? undefined : at('startsAt')} checked={checked} hint={`Your time, ${zoneName()}.`} />
            {begins && <Fixes className="mt-1.5 text-[14px]" stop={begins} onFix={fix} />}
          </div>
        )}
      </div>
      <MinutesField label="Lasts" value={length} min={10} max={CUP_LIMITS.maxDays * 1440} checked={checked} stop={stop && !begins ? stop : null} onFix={fix} minText="Shorter is not possible, so that people have time to play."
        onChange={(minutes) => { setLength(minutes); onChange(from(e.startsAt, minutes)) }}
        says={Number.isFinite(e.startsAt) && Number.isFinite(length) ? `It lasts ${lasting(length * MINUTE)} and ends at ${clock(e.startsAt + length * MINUTE)}, your time.` : 'What it pays is set aside when it starts.'} />
    </>
  )
}

/** "18:30", or with its day when that is not today. Only a browser knows where the creator is. */
const clock = (ts: number) => {
  const d = new Date(ts), time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : `${time} on ${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`
}
