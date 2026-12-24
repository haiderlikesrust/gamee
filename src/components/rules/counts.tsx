'use client'

import { COUNTS, WAY_NAMES, type Counts, type RoomWay } from '@/lib/rooms'
import { useDesk, waysNow } from './context'
import { Choice, TextButton } from './fields'

// Where a contest, an event or a rule counts: in runs alone, as a team, against each other. Without a word about it,
// everything counts. Only shown when people can play this game together.

const NAMES: Record<Counts, string> = { alone: 'Alone', ...WAY_NAMES }
export const LISTS = 'Runs alone and matches with others have a list each. The prize is divided by how many people played each way.'
const inOrder = (c: Counts[]) => COUNTS.filter((x) => c.includes(x))


export function WhereItCounts({ value, onChange, hint, label = 'Where it counts', hideLabel }: { value: Counts[] | undefined; onChange: (c: Counts[] | undefined) => void; /** What it means when both count. */ hint?: string; label?: string; hideLabel?: boolean }) {
  const desk = useDesk()
  const ways = waysNow(desk).map((w) => w.way)
  const all: Counts[] = ['alone', ...ways]
  const on = value ? inOrder(value).filter((c) => all.includes(c)) : all
  if (!ways.length && (!value || on.length)) return null
  if (!on.length) {
    // It was chosen while people could play like that. The choice is still there, so it is said and can be taken back.
    return (
      <p role="note" className="rounded-[18px] bg-down-soft px-5 py-3 text-[15px] text-down">
        Only matches {value!.length > 1 ? 'with others' : value![0] === 'team' ? 'as a team' : 'against each other'} count here, and nobody can play like that now. So it pays nobody.{' '}
        <TextButton className="ml-0! mr-0! inline! min-h-0! px-0! text-down! decoration-current!" onClick={() => onChange(undefined)}>Count every run</TextButton>
      </p>
    )
  }
  const set = (next: Counts[]) => onChange(next.length === all.length ? undefined : inOrder(next))
  if (ways.length === 1) {
    const [way] = ways as [RoomWay]
    const now = on.length === 1 ? (on[0] === 'alone' ? 'alone' : 'others') : 'both'
    return <Choice label={label} hideLabel={hideLabel} value={now} options={[{ id: 'both', name: 'Both' }, { id: 'alone', name: 'Alone' }, { id: 'others', name: 'With others' }]} onChange={(id) => set(id === 'both' ? all : id === 'alone' ? ['alone'] : [way])} hint={now === 'both' ? hint : now === 'alone' ? 'Matches with others do not count.' : 'Runs alone do not count.'} />
  }
  return (
    <fieldset className="min-w-0">
      <legend className={hideLabel ? 'sr-only' : 'mb-1.5 text-sm font-semibold'}>{label}</legend>
      <div className="flex w-full flex-wrap gap-1 rounded-control bg-sunken p-1 dark:bg-line/50">
        {all.map((c) => {
          const last = on.length === 1 && on[0] === c
          return (
            <label key={c} title={last ? 'One of them has to stay.' : undefined} className="flex min-h-10 flex-1 cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-[13px] px-2 py-1 text-center text-sm font-semibold text-ink-3 outline-ink transition hover:text-ink has-checked:bg-surface has-checked:text-ink has-focus-visible:outline-[2.5px] dark:has-checked:bg-line">
              <input type="checkbox" className="sr-only" checked={on.includes(c)} aria-disabled={last || undefined} onChange={(e) => { if (e.target.checked) set([...on, c]); else if (!last) set(on.filter((x) => x !== c)) }} />
              {NAMES[c]}
            </label>
          )
        })}
      </div>
      <p className="mt-1.5 text-[13px] text-ink-3">{on.length === all.length ? hint ?? 'Tap one to leave it out.' : on.length > 1 ? hint : `Only ${on[0] === 'alone' ? 'runs alone' : on[0] === 'team' ? 'matches as a team' : 'matches against each other'} count.`}</p>
    </fieldset>
  )
}
