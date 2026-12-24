'use client'

import { limitWindow, LIMIT_WINDOW, UNITS } from '@/lib/limits'
import { describeLimit, describeTime } from '@/lib/rules'
import type { Rule } from '@/lib/types'
import { useDesk } from './context'
import { Choice, Stepper, TimeField, Toggle, zoneName } from './fields'
import { LengthField, MinutesField } from './length'
import { Picker, PickerFields } from './picker'
import { keeps } from './rule-parts'

// The parts of a rule that are about time: how often it counts, and from when to when.

interface Base { anchor: HTMLElement | null; onClose: () => void }
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function LimitPicker({ anchor, onClose, rule: r, onChange }: Base & { rule: Rule; onChange: (l: Rule['limit']) => void }) {
  const kept = keeps(r)
  const outside = ['start', 'end', 'won', 'streak', 'buy', 'pack'].includes(r.when.on)
  const { per, step, times } = r.limit
  const window = limitWindow(r.limit) !== null
  return (
    <Picker anchor={anchor} title="How often can one player get it?" onClose={onClose}>
      <PickerFields onDone={onClose}>
        <Choice label="Counted" hideLabel value={window ? 'window' : per} onChange={(next) => onChange(next === 'window' ? (window ? r.limit : { times, per: 'hour' }) : { times, per: next as Rule['limit']['per'] })}
          options={[...(kept ? [] : [{ id: 'run', name: outside ? 'Every time' : 'Per run' }]), { id: 'window', name: 'In some time' }, { id: 'day', name: 'Per day' }, { id: 'ever', name: 'In all' }]} />
        {window && (
          <LengthField label="In every" units={['minute', 'hour']} min={LIMIT_WINDOW.min} max={LIMIT_WINDOW.max} value={{ n: step ?? 1, unit: per as 'minute' | 'hour' }}
            onChange={({ n, unit }) => onChange({ times, per: unit as 'minute' | 'hour', ...(n !== 1 && { step: n }) })} says={`One player gets it ${describeLimit(r).replace(/\bNaN\b/g, '...')}.`} minText="It cannot be shorter. For that there is “per run”." />
        )}
        {!(outside && per === 'run') && (
          <div><p className="mb-1.5 text-sm font-semibold">Times</p><Stepper label="Times" value={times} min={1} max={kept ? 5 : 100} onChange={(n) => onChange({ ...r.limit, times: n })} className="w-full" /></div>
        )}
        {kept && <p className="text-[15px] text-ink-2">Something a player keeps can be given 5 times a day at most.</p>}
      </PickerFields>
    </Picker>
  )
}

const MONTH = 30 * 24 * 60
/** Only in the first hour after the launch, or only up to a moment. Without either, a rule always counts. */
export function TimePicker({ anchor, onClose, rule: r, onChange }: Base & { rule: Rule; onChange: (t: Rule['time']) => void }) {
  const { game } = useDesk()
  const { first, until } = r.time ?? {}
  const set = (next: NonNullable<Rule['time']>) => onChange(next.first === undefined && next.until === undefined ? undefined : next)
  const says = describeTime(r)?.replace(/\bNaN\b/g, '...')
  return (
    <Picker anchor={anchor} title="When does this rule count?" onClose={onClose}>
      <PickerFields onDone={onClose}>
        <Toggle label="Only in the first hours after the launch" checked={first !== undefined} onChange={(on) => set({ until, first: on ? 60 : undefined })} note={game.live && first !== undefined ? 'Counted from the launch, not from now.' : undefined} />
        {first !== undefined && <MinutesField label="How long after the launch" value={first} min={10} max={MONTH} onChange={(minutes) => set({ until, first: minutes })} />}
        <Toggle label="Only up to a day and a time" checked={until !== undefined} onChange={(on) => set({ first, until: on ? Math.ceil(Date.now() / UNITS.hour) * UNITS.hour + UNITS.day : undefined })} />
        {until !== undefined && <TimeField label="Until" value={until} onChange={(ts) => set({ first, until: ts ?? NaN })} checked={false} hint={`Your time, ${zoneName()}.`} />}
        <p aria-live="polite" className="num text-[15px] text-ink-2">{says ? `${upper(says)}. ` : 'It always counts. '}{says && 'A run counts by the time it started.'}</p>
      </PickerFields>
    </Picker>
  )
}
