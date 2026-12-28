'use client'

import { useId, useState, type ReactNode } from 'react'
import { AddButton, Example } from '@/components/rules/entry'
import { Chevron, Choice, More, Stepper, TextButton, TextField, Toggle } from '@/components/rules/fields'
import { BinIcon } from '@/components/rules/icons'
import { Button, cx } from '@/components/ui'
import { byGoals, FIT, linesOf, missing, mostOf, readyFor, reshape, settle, type Goal, type ManifestMatch, type MatchDraft, type MatchFormat, type Role, type Sides } from '@/lib/match'
import { withFormat, withFormats, type Meets } from './words'

// Ways to play that a creator shapes: a ready-made one with one press, or their own from two questions. Every part of one can
// be changed after that, and only what this game can do is ever offered. Nothing is in the game before somebody presses it.

const lines = (f: MatchFormat) => linesOf(f).join(' ')

export function Formats({ has, value, onChange }: { has: ManifestMatch; value: Meets; onChange: (next: Meets) => void }) {
  const formats = (value.match?.formats ?? []) as MatchFormat[], full = formats.length >= FIT.formats
  const [open, setOpen] = useState<string | null>(null), [adding, setAdding] = useState(false), [shaping, setShaping] = useState(false)
  const add = (f: MatchFormat, show = false) => {
    const next = withFormat(value, f)
    onChange(next); setAdding(false); setShaping(false)
    if (show) setOpen(next.match?.formats.at(-1)?.id ?? null)
  }
  const left = readyFor(has).filter((r) => !formats.some((f) => lines(f) === lines(r) && (f.variant ?? has.variants?.[0]?.id) === r.variant))
  return (
    <div className="mt-5 space-y-5">
      {formats.length > 0 && (
        <ul className="space-y-2" aria-label="Ways to play in your game">
          {formats.map((f) => (
            <Card key={f.id} f={f} has={has} open={open === f.id} onOpen={() => setOpen(open === f.id ? null : f.id)} names={formats.filter((x) => x.id !== f.id).map((x) => x.name)}
              onChange={(next) => onChange(withFormats(value, formats.map((x) => (x.id === f.id ? next : x))))} onRemove={() => { setOpen(null); onChange(withFormats(value, formats.filter((x) => x.id !== f.id))) }} />
          ))}
        </ul>
      )}
      {formats.length > 0 && !adding ? <AddButton full={full ? `${FIT.formats} ways to play are the most a player can choose from.` : null} onClick={() => setAdding(true)}>Add another way to play</AddButton> : !full && (
        <div>
          <p className="mb-2.5 text-[15px] font-semibold text-ink-2">{formats.length ? 'Tap one to add it.' : 'Tap one to add it. None of this is in your game yet.'}</p>
          <div className="space-y-2">{left.map((r) => <Example key={r.id} name={r.name} text={lines(r)} onTake={() => add(r)} />)}</div>
          {shaping ? <Shape has={has} onAdd={(f) => add(f, true)} /> : <AddButton onClick={() => setShaping(true)}>Shape your own</AddButton>}
          {formats.length > 0 && <div className="mt-3"><TextButton onClick={() => { setAdding(false); setShaping(false) }}>Not now</TextButton></div>}
        </div>
      )}
    </div>
  )
}

// ---- The two questions that make a match -----------------------------------------------------------

type Who = 'each' | 'two' | 'many' | 'uneven' | 'together'
const alone = (has: ManifestMatch) => !has.goals.some((g) => g.is !== 'game')
/** Goals of a ball decide it, so there are two sides. */
const ball = (has: ManifestMatch) => has.has.includes('goals')
const WHO: Record<Who, { name: string; can: (m: ManifestMatch) => boolean; sides: (m: ManifestMatch) => Sides }> = {
  each: { name: 'Everybody for himself', can: (m) => !alone(m) && !ball(m), sides: () => ({ as: 'each' }) },
  two: { name: 'Two sides', can: (m) => !alone(m) && m.most >= 2, sides: (m) => ({ as: 'equal', of: Math.min(4, m.side, Math.floor(m.most / 2)), count: 2 }) },
  many: { name: 'Many small sides', can: (m) => !alone(m) && !ball(m) && m.side >= 2 && m.most >= 6, sides: () => ({ as: 'equal', of: 2 }) },
  uneven: { name: 'One against all', can: (m) => !alone(m) && !ball(m) && m.has.includes('uneven'), sides: () => ({ as: 'uneven', sizes: [1, 0] }) },
  together: { name: 'Together, against the computer', can: (m) => m.goals.some((g) => g.is === 'game'), sides: () => ({ as: 'together' }) },
}
type Win = 'last' | 'points' | 'beaten' | 'first' | 'finish' | 'all'
const WIN: Record<Win, { name: string; goal: Goal }> = {
  last: { name: 'The last one that is left', goal: { is: 'last' } }, points: { name: 'Most points', goal: { is: 'most', of: 'points' } }, beaten: { name: 'Most beaten rivals', goal: { is: 'most', of: 'beaten' } },
  first: { name: 'First to a number', goal: { is: 'first', of: 'beaten', to: 20 } }, finish: { name: 'First at the finish', goal: { is: 'finish', counts: 'first' } }, all: { name: 'The places of the whole side', goal: { is: 'finish', counts: 'all' } },
}
const winOf = (g: Goal): Win => (g.is === 'most' ? (g.of === 'beaten' ? 'beaten' : 'points') : g.is === 'finish' ? (g.counts === 'all' ? 'all' : 'finish') : g.is === 'first' ? 'first' : 'last')
const sided = (s: Sides) => s.as === 'uneven' || (s.as === 'equal' && s.of > 1)
const winsFor = (has: ManifestMatch, sides: Sides) => (Object.keys(WIN) as Win[]).filter((w) => has.goals.some((g) => g.is === WIN[w].goal.is) && (w !== 'all' || (sided(sides) && has.has.includes('all')))).filter((w) => !ball(has) || w !== 'beaten').map((id) => ({ id, name: !ball(has) ? WIN[id].name : id === 'points' ? 'Most goals when the time is up' : 'First to a number of goals' }))

function Shape({ has, onAdd }: { has: ManifestMatch; onAdd: (f: MatchFormat) => void }) {
  const [who, setWho] = useState<Who | null>(null), [win, setWin] = useState<Win | null>(null)
  const sides = who && WHO[who].sides(has), goals = sides && who !== 'together' ? winsFor(has, sides) : [], goal = win && goals.some((g) => g.id === win) ? WIN[win].goal : null
  const ready = sides && (who === 'together' ? ({ is: 'game' } as const) : goal)
  return (
    <div className="animate-unfold mt-4 space-y-5 rounded-[22px] bg-sunken px-4 py-5 sm:px-5 dark:bg-line/40">
      <Pick label="Who plays with whom?" value={who} onChange={setWho} options={(Object.keys(WHO) as Who[]).filter((w) => WHO[w].can(has)).map((id) => ({ id, name: WHO[id].name }))} />
      {goals.length > 0 && <Pick label="What wins the match?" value={win} onChange={setWin} options={goals} />}
      {ready && <Button tone="ink" className="max-sm:w-full" onClick={() => onAdd(reshape(settle({ sides: sides!, goal: ready }, mostOf({ sides: sides! }, has)).format, {}, has))}>Add it, then change the details</Button>}
    </div>
  )
}

/** One of a few, below each other. Nothing is marked before somebody answers. */
function Pick<T extends string>({ label, value, onChange, options }: { label: string; value: T | null; onChange: (v: T) => void; options: { id: T; name: string }[] }) {
  const name = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-semibold">{label}</legend>
      <div className="grid gap-1.5 min-[420px]:grid-cols-2">
        {options.map((o) => (
          <label key={o.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-[16px] bg-surface px-4 py-2 outline-ink has-checked:outline-[2.5px] has-focus-visible:outline-[2.5px] has-focus-visible:outline-offset-4 dark:bg-line">
            <input type="radio" name={name} checked={value === o.id} onChange={() => onChange(o.id)} className="size-5 shrink-0 accent-ink" /><span className="min-w-0 font-semibold leading-snug">{o.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

// ---- One way to play, and everything that can be changed about it ------------------------------------------------

function Card({ f, has, open, names, onOpen, onChange, onRemove }: { f: MatchFormat; has: ManifestMatch; open: boolean; names: string[]; onOpen: () => void; onChange: (f: MatchFormat) => void; onRemove: () => void }) {
  const gone = missing(f, has).length > 0
  return (
    <li className={cx('rounded-[22px] transition-colors', open ? 'bg-bg dark:bg-bg/60' : 'bg-sunken dark:bg-line/40')}>
      <button type="button" aria-expanded={open} onClick={onOpen} className="flex w-full items-center gap-4 rounded-[22px] px-4 py-4 text-left sm:px-5">
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{f.name}</span>
          <span className={cx('num mt-0.5 block text-pretty text-[15px] leading-relaxed', gone ? 'font-medium text-down' : 'text-ink-2')}>{gone ? 'Your game cannot be played like that now. Nobody sees it until it can.' : lines(f)}</span>
        </span>
        <Chevron open={open} className="size-5 text-ink-3" />
      </button>
      {open && (
        <div className="animate-unfold px-4 pb-5 pt-1 sm:px-5 sm:pb-6">
          <Fields f={f} has={has} names={names} onChange={onChange} />
          <TextButton className="mt-5" onClick={onRemove}><BinIcon />Take it out</TextButton>
        </div>
      )}
    </li>
  )
}

const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div>
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><p className="min-w-0 text-sm font-semibold">{label}</p>{children}</div>
    {hint && <p className="mt-1.5 text-[13px] text-ink-3">{hint}</p>}
  </div>
)
/** A second one against all is a team of hunters, so the name and the strength are up to the creator. */
const STRONG: Role = { name: 'Juggernaut', side: 0, count: 1, given: 'turns', health: 6, strength: 1.5, speed: 0.8 }

function Fields({ f, has, names, onChange }: { f: MatchFormat; has: ManifestMatch; names: string[]; onChange: (f: MatchFormat) => void }) {
  const set = (d: MatchDraft) => onChange(reshape(f, d, has)), can = (x: ManifestMatch['has'][number]) => has.has.includes(x)
  const [name, setName] = useState(f.name), taken = names.some((n) => n.trim().toLowerCase() === name.trim().toLowerCase())
  const { sides, goal, beaten, rounds, people, time } = f, most = mostOf(f, has), together = sides.as === 'together', last = goal.is === 'last', fights = !together && goal.is !== 'finish', role = f.roles[0]
  const who: Who = sides.as === 'equal' ? (sides.count === undefined ? 'many' : 'two') : sides.as, of = sides.as === 'equal' ? sides.of : 1
  const counts = byGoals(f) ? [2] : [2, 3, 4, 5, 6].filter((n) => n * of <= has.most), side = sided(sides), step = sides.as === 'equal' ? of : 1, setRole = (r: Partial<Role>) => set({ roles: [{ ...role!, ...r }] })
  const least = sides.as === 'equal' ? of * 2 : sides.as === 'uneven' ? sides.sizes[0]! + 1 : 2
  return (
    <div className="space-y-6">
      <TextField label="Name" value={name} max={24} checked={name !== f.name} error={!name.trim() ? 'Give it a name. Players choose by it.' : taken ? 'Another way to play has this name.' : undefined}
        onChange={(n) => { setName(n); if (n.trim() && !names.some((x) => x.trim().toLowerCase() === n.trim().toLowerCase())) onChange({ ...f, name: n.trim() }) }} />
      {(has.variants?.length ?? 0) > 1 && <Pick label="What it is played with" value={f.variant ?? has.variants![0]!.id} onChange={(variant) => set({ variant })} options={has.variants!} />}
      <Pick label="Who plays with whom?" value={who} onChange={(w) => { if (w !== who) set({ sides: WHO[w].sides(has), ...((w === 'together') !== together && { goal: w === 'together' ? { is: 'game' } : WIN[winsFor(has, { as: 'each' })[0]!.id].goal }) }) }}
        options={(Object.keys(WHO) as Who[]).filter((w) => WHO[w].can(has)).map((id) => ({ id, name: WHO[id].name }))} />
      {sides.as === 'equal' && (
        <Row label="People on each side"><Stepper label="People on each side" value={of} min={who === 'many' ? 2 : 1} max={Math.min(has.side, Math.floor(has.most / 2))} className="w-[160px]"
          onChange={(n) => { if (n >= 1) set({ sides: { ...sides, of: n, ...(sides.count && { count: Math.max(2, Math.min(sides.count, Math.floor(has.most / n))) }) } }) }} /></Row>
      )}
      {sides.as === 'equal' && sides.count !== undefined && counts.length > 1 && <Choice label="How many sides" value={sides.count} options={counts.map((n) => ({ id: n, name: String(n) }))} onChange={(count) => set({ sides: { ...sides, count } })} />}
      {sides.as === 'uneven' && <Row label="How many stand against all others"><Stepper label="How many stand against all others" value={sides.sizes[0]!} min={1} max={Math.min(4, has.side)} className="w-[160px]" onChange={(n) => { if (n >= 1) set({ sides: { as: 'uneven', sizes: [n, 0] }, ...(role && { roles: [{ ...role, count: n }] }) }) }} /></Row>}
      {!together && winsFor(has, sides).length > 1 && <Pick label="What wins the match?" value={winOf(goal)} options={winsFor(has, sides)} onChange={(w) => { if (w !== winOf(goal)) set({ goal: WIN[w].goal }) }} />}
      {goal.is === 'first' && (
        <>
          {!byGoals(f) && <Choice label="What counts" value={goal.of} options={[{ id: 'beaten', name: 'Beaten rivals' }, { id: 'points', name: 'Points' }]} onChange={(x) => set({ goal: { is: 'first', of: x, to: x === 'points' ? 1000 : 20 } })} />}
          <Row label="How many it takes"><Stepper label="How many it takes" value={goal.to} min={1} max={byGoals(f) ? 15 : 1000} step={byGoals(f) ? 1 : goal.of === 'points' ? 100 : 5} className="w-[160px]" onChange={(to) => { if (to >= 1) set({ goal: { ...goal, to: Math.round(to) } }) }} /></Row>
        </>
      )}
      {(sides.as !== 'equal' || sides.count === undefined) && most > least && (
        <Row label="Most people in one match"><Stepper label="Most people in one match" value={people.most} min={Math.max(least, people.least)} max={most - (most % step)} step={step} className="w-[160px]" onChange={(n) => { if (n >= least) set({ people: { least: Math.min(people.least, n), most: n } }) }} /></Row>
      )}
      {last && can('rounds') && <Choice label="Rounds" value={rounds.of} options={[1, 3, 5, 7].map((n) => ({ id: n, name: n === 1 ? 'One' : `Best of ${n}` }))} onChange={(n) => set({ rounds: { of: n, win: 'best', swap: false }, time: { ...time, minutes: n > 1 ? time.minutes || 3 : time.minutes } })} />}
      <More label="More to change">
        <div className="space-y-6">
          {fights && last && has.beaten.includes('back') && <Choice label="Whoever is beaten" value={beaten.lives ? 'lives' : 'out'} options={[{ id: 'out', name: 'Is out' }, { id: 'lives', name: 'Has several lives' }]} onChange={(x) => set({ beaten: x === 'out' ? { then: 'out', help: beaten.help } : { then: 'back', lives: 3, after: 3, help: beaten.help } })} />}
          {beaten.lives !== undefined && <Row label="Lives"><Stepper label="Lives" value={beaten.lives} min={2} max={20} className="w-[160px]" onChange={(lives) => { if (lives >= 2) set({ beaten: { ...beaten, lives } }) }} /></Row>}
          {fights && !byGoals(f) && beaten.then === 'back' && <Row label="Seconds until somebody is back"><Stepper label="Seconds until somebody is back" value={beaten.after ?? 3} min={1} max={30} className="w-[160px]" onChange={(after) => { if (after >= 1) set({ beaten: { ...beaten, after } }) }} /></Row>}
          {fights && last && side && can('help') && <Toggle label="Friends can help each other up" checked={beaten.help} onChange={(help) => set({ beaten: { ...beaten, help } })} />}
          {last && can('ring') && <Choice label="A ring that closes" value={f.ring ?? 'none'} options={[{ id: 'none', name: 'None' }, { id: 'slow', name: 'Late' }, { id: 'normal', name: 'Normal' }, { id: 'fast', name: 'Fast' }]} onChange={(r) => set({ ring: r === 'none' ? null : r })} />}
          {!together && <Row label={rounds.of > 1 ? 'Minutes for one round' : 'Minutes for one match'} hint={last ? '0: it goes on until somebody has won.' : undefined}><Stepper label="Minutes" value={time.minutes} min={last || goal.is === 'finish' ? 0 : 1} max={15} className="w-[160px]" onChange={(minutes) => { if (minutes >= (last || goal.is === 'finish' ? 0 : 1)) set({ time: { ...time, minutes } }) }} /></Row>}
          {byGoals(f) && <Toggle label="Two halves" note="A short break after half of the time." checked={!!time.halves} onChange={(halves) => set({ time: { ...time, halves } })} />}
          {byGoals(f) && <Toggle label="Overtime" note={time.extra === false ? 'A draw stays a draw, and nobody has won.' : 'After a draw the next goal wins.'} checked={time.extra !== false} onChange={(extra) => set({ time: { ...time, extra } })} />}
          {can('bots') && <Toggle label="Computers stand in empty places" note={f.fill ? 'They never win a prize.' : 'A match waits until enough people are there.'} checked={f.fill > 0} onChange={(on) => set({ fill: on ? Math.min(8, people.most) : 0 })} />}
          {can('bots') && f.fill > 0 && people.most > 2 && <Row label="Until so many are in the match"><Stepper label="Until so many are in the match" value={f.fill} min={2} max={people.most} className="w-[160px]" onChange={(fill) => { if (fill >= 2) set({ fill }) }} /></Row>}
          {fights && (can('find') || can('climb')) && <Choice label="Weapons" value={f.kit.climb ? 'climb' : f.kit.find ? 'find' : 'own'} options={[{ id: 'own', name: 'Their own' }, ...(can('find') ? [{ id: 'find' as const, name: 'More to find' }] : []), ...(can('climb') ? [{ id: 'climb' as const, name: 'A new one for each win' }] : [])]} onChange={(k) => set({ kit: { find: k === 'find', climb: k === 'climb' } })} />}
          {side && fights && !byGoals(f) && <Toggle label="You can hurt your own side" checked={f.friendlyFire} onChange={(friendlyFire) => set({ friendlyFire })} />}
          {sides.as === 'uneven' && can('roles') && <Toggle label={sides.sizes[0] === 1 ? 'The one is stronger' : 'The few are stronger'} checked={!!role} onChange={(on) => set({ roles: on ? [{ ...STRONG, count: sides.sizes[0]! }] : [] })} />}
          {role && (
            <div className="space-y-5 rounded-[18px] bg-sunken px-4 py-4 dark:bg-line/40">
              <RoleName key={f.id} value={role.name} onChange={(n) => setRole({ name: n })} />
              <Row label="Times as much health"><Stepper label="Times as much health" decimals value={role.health ?? 1} min={0.5} max={20} step={0.5} className="w-[160px]" onChange={(health) => { if (health >= 0.5) setRole({ health }) }} /></Row>
              <Row label="Hits so many times as hard"><Stepper label="Hits so many times as hard" decimals value={role.strength ?? 1} min={0.5} max={10} step={0.5} className="w-[160px]" onChange={(strength) => { if (strength >= 0.5) setRole({ strength }) }} /></Row>
              <Row label="Speed, 1 is normal"><Stepper label="Speed" decimals value={role.speed ?? 1} min={0.5} max={2} step={0.1} className="w-[160px]" onChange={(speed) => { if (speed >= 0.5) setRole({ speed }) }} /></Row>
              <Choice label="Who gets to be it" value={role.given} options={[{ id: 'turns', name: 'Everybody in turn' }, { id: 'chance', name: 'By chance' }, { id: 'best', name: 'The last winner' }]} onChange={(given) => setRole({ given })} />
            </div>
          )}
        </div>
      </More>
    </div>
  )
}
function RoleName({ value, onChange }: { value: string; onChange: (n: string) => void }) {
  const [name, setName] = useState(value)
  return <TextField label="What it is called" value={name} max={24} checked={name !== value} error={name.trim() ? undefined : 'Give it a name.'} onChange={(n) => { setName(n); if (n.trim()) onChange(n.trim()) }} />
}
