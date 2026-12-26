'use client'

import Link from 'next/link'
import { useId, useState, type ReactNode } from 'react'
import { errorText, gamePath } from '@/lib/client'
import { DIRECT, FIRST_HOURS, MEASURES, type Action, type Build, type Lock, type Measure } from '@/lib/director'
import type { PlanView, TestView } from '@/lib/plan-view'
import type { Builder, GameDetail } from '@/lib/types'
import { serverNow } from '@/lib/clock'
import { useBrowser, useNow } from '../game/bits'
import { CheckIcon, RightIcon } from '../game/icons'
import { Choice, NumberField, Select, TextButton, TextField, Toggle } from '../rules/fields'
import { BinIcon } from '../rules/icons'
import { Button, cx, Field, Sheet } from '../ui'
import { CareChoice } from './say'
import type { Plan } from './use-plan'
import { BECAME, FORMS, growLine, howLines, lockName, MAKER, money, USUAL_WAY, type HowForm } from './words'

const round = 'grid size-11 shrink-0 place-items-center rounded-full text-ink-3 transition hover:bg-line/60 hover:text-ink'

/** One sentence for every choice, and each opens its form. Who chose nothing reads one sentence. */
export function How({ game, plan, view }: { game: GameDetail; plan: Plan; view: PlanView }) {
  const id = useId(), [open, setOpen] = useState<HowForm | null>(null), [all, setAll] = useState(false)
  const names = Object.fromEntries(game.dials.map((d) => [d.key, d.label])), lines = howLines(view, names)
  const others = (Object.keys(FORMS) as HowForm[]).filter((f) => !lines.some((l) => l.form === f))
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-2xl">How it gets built</h2>
      {!lines.length && <p className="mt-2 text-ink-2">{USUAL_WAY}</p>}
      <ul className="mt-2 divide-y divide-line">
        {lines.map((l) => <li key={l.form}><Row onClick={() => setOpen(l.form)}>{l.line}</Row></li>)}
        {all && others.map((f) => <li key={f}><Row onClick={() => setOpen(f)}><span className="font-semibold text-ink">{FORMS[f].title}</span><span className="block text-[15px]">{FORMS[f].about}</span></Row></li>)}
      </ul>
      <div className="mt-1 flex flex-wrap gap-x-5">
        {others.length > 0 && !all && <TextButton onClick={() => setAll(true)}>{lines.length ? 'More choices' : 'Change how'}</TextButton>}
        <Link href={`${gamePath(game.mint)}/studio/rules#brief`} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-ink-2 underline decoration-line decoration-2 underline-offset-[5px] transition hover:text-ink hover:decoration-ink-3">What must be in it</Link>
      </div>
      <Sheet open={open !== null} onClose={() => setOpen(null)} title={open ? FORMS[open].title : ''} wide>
        {open === 'grow' && <Grow view={view} plan={plan} onDone={() => setOpen(null)} />}
        {open === 'live' && <Live build={view.build} plan={plan} onDone={() => setOpen(null)} />}
        {open === 'ai' && <Ai view={view} plan={plan} onDone={() => setOpen(null)} />}
        {open === 'repair' && <Repair build={view.build} plan={plan} onDone={() => setOpen(null)} />}
        {open === 'locks' && <Locks build={view.build} plan={plan} names={names} />}
        {open === 'tests' && <Tests view={view} plan={plan} />}
      </Sheet>
    </section>
  )
}

const Row = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="group flex w-full items-center gap-4 py-3.5 text-left text-ink-2 transition hover:text-ink"><span className="num min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span><RightIcon className="size-5 shrink-0 text-ink-3 transition group-hover:text-ink" /></button>
)

/** Saves what a form holds. The sheet stays open while something is wrong with it. */
function useSave(plan: Plan, onDone: () => void) {
  const [wrong, setWrong] = useState<string | null>(null)
  return { wrong, save: async (...actions: Action[]) => { const r = await plan.send({ actions }); if (r === true) onDone(); else if (r) setWrong(errorText(r)) } }
}
const End = ({ plan, wrong, onSave }: { plan: Plan; wrong: string | null; onSave: () => void }) => (
  <>{wrong && <p role="alert" className="font-medium text-down">{wrong}</p>}<Button tone="ink" size="lg" className="w-full" busy={plan.busy} onClick={onSave}>Save</Button></>
)

const HOURS: Record<(typeof FIRST_HOURS)[number], string> = { 1: '1 hour', 6: '6 hours', 24: '1 day', 72: '3 days', 168: '1 week' }
function Live({ build, plan, onDone }: { build: Build; plan: Plan; onDone: () => void }) {
  const [first, setFirst] = useState(!!build.first), [hours, setHours] = useState(build.first?.hours ?? 24), [round, setRound] = useState(!!build.live)
  const { wrong, save } = useSave(plan, onDone)
  return (
    <div className="space-y-6">
      <Toggle label="Show me every new version first" note="You play it before anybody else, and nothing counts in it. Repairs go live at once." checked={first} onChange={setFirst} />
      {first && <Choice label="Without an answer it goes live after" value={hours} onChange={setHours} options={FIRST_HOURS.map((h) => ({ id: h, name: HOURS[h] }))} hint="So your game never stands still while you are away." />}
      <Toggle label="Wait until the running contest is over" note="A day at most. Then every run of a contest is played in the same version." checked={round} onChange={setRound} />
      <End plan={plan} wrong={wrong} onSave={() => void save({ do: 'set', first: first ? { hours } : null, live: round ? 'round' : null })} />
    </div>
  )
}

function Ai({ view, plan, onDone }: { view: PlanView; plan: Plan; onDone: () => void }) {
  const { build } = view, [care, setCare] = useState(build.care ?? 'normal'), [by, setBy] = useState<Builder>(build.by ?? view.builder)
  const [limited, setLimited] = useState(build.daily !== undefined), [daily, setDaily] = useState(build.daily === undefined ? NaN : build.daily / 1e6), [checked, setChecked] = useState(false)
  const { wrong, save } = useSave(plan, onDone)
  const bad = !limited || (daily * 1e6 >= DIRECT.least && daily * 1e6 <= DIRECT.most) ? undefined : `Between ${money(DIRECT.least)} and ${money(DIRECT.most)}.`
  return (
    <div className="space-y-6">
      <CareChoice value={care} onChange={setCare} />
      <Choice label="Which AI" value={by} onChange={setBy} options={[{ id: 'claude', name: MAKER.claude }, { id: 'chatgpt', name: MAKER.chatgpt }]} hint="For everything on the plan that says nothing else." />
      <Toggle label="A limit for new things a day" note="Repairs have a limit of their own." checked={limited} onChange={setLimited} />
      {limited && <NumberField label="At most a day" before="$" decimals value={daily} onChange={setDaily} error={bad} checked={checked} />}
      <End plan={plan} wrong={wrong} onSave={() => { setChecked(true); if (!bad) void save({ do: 'set', care: care === 'normal' ? null : care, by: by === view.builder ? null : by, daily: limited ? Math.round(daily * 1e6) : null }) }} />
    </div>
  )
}

function Grow({ view, plan, onDone }: { view: PlanView; plan: Plan; onDone: () => void }) {
  const { grow } = view, [on, setOn] = useState(grow.on), [words, setWords] = useState(grow.words), now = useNow(30_000) ?? serverNow()
  const { wrong, save } = useSave(plan, onDone), said = words.trim(), short = on && said.length > 0 && said.length < 3 ? 'A few more words, please.' : undefined
  return (
    <div className="space-y-6">
      <p className="text-ink-2">When everything on the plan is in the game, the AI looks at how it is played, decides what the world lacks and builds it. It only adds. What is there stays as it is, and a part that fails one test never reaches players.</p>
      <Toggle label="Let the world grow by itself" note="Paid from the building money of your game, at most $6 for each part." checked={on} onChange={setOn} />
      {on && <TextField label="Where should it go? (optional)" rows={3} max={300} value={words} onChange={setWords} error={short} checked={false} placeholder="More snow and mountains. No towns." hint="Leave it empty, and the AI decides alone." />}
      {grow.on && <p role="status" className="num text-[15px] text-ink-2">{growLine(grow, now)}</p>}
      <End plan={plan} wrong={wrong} onSave={() => { if (!short) void save({ do: 'set', grow: on ? (said ? { words: said } : null) : { off: true, ...(said && { words: said }) } }) }} />
      {grow.parts.length > 0 && (
        <section>
          <h3 className="text-lg">What it thought of so far</h3>
          <ul className="mt-2 divide-y divide-line">{grow.parts.map((p) => (
            <li key={p.at} className="py-3.5 [overflow-wrap:anywhere]">
              <p className="flex flex-wrap items-baseline justify-between gap-x-4"><b className="font-semibold">{p.title}</b><span className="num text-[13px] text-ink-3">{BECAME[p.state]}{p.version !== undefined && `, version ${p.version}`}</span></p>
              <p className="mt-0.5 text-[15px] text-ink-2">{p.why}</p>
              {p.seen && <p className="mt-1 text-[13px] text-ink-3">{p.seen}</p>}
            </li>
          ))}</ul>
        </section>
      )}
    </div>
  )
}

const CLOCK = Array.from({ length: 24 }, (_, h) => h)
function Repair({ build, plan, onDone }: { build: Build; plan: Plan; onDone: () => void }) {
  const r = build.repair, zone = useBrowser(() => Intl.DateTimeFormat().resolvedOptions().timeZone, 'UTC')
  const [way, setWay] = useState<'now' | 'ask' | 'hours'>(r?.ask ? 'ask' : r?.hours ? 'hours' : 'now'), [from, setFrom] = useState(r?.hours?.from ?? 1), [to, setTo] = useState(r?.hours?.to ?? 7)
  const [limited, setLimited] = useState(r?.daily !== undefined), [daily, setDaily] = useState(r?.daily === undefined ? NaN : r.daily / 1e6), [checked, setChecked] = useState(false)
  const { wrong, save } = useSave(plan, onDone)
  const cap = limited && way !== 'ask', sum = !cap || (daily >= 0.25 && daily * 1e6 <= DIRECT.most) ? undefined : `Between $0.25 and ${money(DIRECT.most)}.`, same = way === 'hours' && from === to
  const go = () => {
    setChecked(true)
    if (sum || same) return
    const next = { ...(way === 'ask' && { ask: true as const }), ...(way === 'hours' && { hours: { from, to, zone } }), ...(cap && { daily: Math.round(daily * 1e6) }) }
    void save({ do: 'set', repair: Object.keys(next).length ? next : null })
  }
  return (
    <div className="space-y-6">
      <Choice label="Small bugs are repaired" value={way} onChange={setWay} options={[{ id: 'now', name: 'At once' }, { id: 'ask', name: 'Ask me first' }, { id: 'hours', name: 'In these hours' }]} hint="When the game breaks for players, nobody waits and no limit counts." />
      {way === 'hours' && (
        <div>
          <div className="grid grid-cols-2 gap-4">{([['From', from, setFrom], ['Until', to, setTo]] as const).map(([label, value, set]) => <Field key={label} label={label} error={checked && same ? 'Two different hours, please.' : null}>{(p) => <Select {...p} className={cx(p.className, 'h-12')} value={value} onChange={(e) => set(Number(e.target.value))}>{CLOCK.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</Select>}</Field>)}</div>
          <p className="mt-1.5 text-[13px] text-ink-3">Your time, {zone.replaceAll('_', ' ')}.</p>
        </div>
      )}
      {way !== 'ask' && <Toggle label="A limit for repairs a day" checked={limited} onChange={setLimited} />}
      {cap && <NumberField label="At most a day" before="$" decimals value={daily} onChange={setDaily} error={sum} checked={checked} />}
      <p className="text-[15px] text-ink-2">We look for bugs every hour either way. That costs nothing.</p>
      <End plan={plan} wrong={wrong} onSave={go} />
    </div>
  )
}

const THINGS = ['controls', 'colours', 'name', 'points'] as const
const sameLock = (a: Lock, b: Lock) => a.on === b.on && ('key' in a ? a.key.toLowerCase() : '') === ('key' in b ? b.key.toLowerCase() : '')
function Locks({ build, plan, names }: { build: Build; plan: Plan; names: Record<string, string> }) {
  const locks = build.locks ?? [], [own, setOwn] = useState('')
  const toggle = (lock: Lock, on: boolean) => void plan.run({ do: on ? 'lock' : 'unlock', lock })
  const written = locks.filter((l) => l.on === 'words' || l.on === 'file' || (l.on === 'number' && !(l.key in names)))
  return (
    <div className="space-y-6">
      <p className="text-ink-2">The AI leaves these alone when it builds something new. A repair may touch them when nothing else helps, and then you and your players read it.</p>
      <div className="space-y-3">{THINGS.map((on) => <Toggle key={on} label={lockName({ on }).replace(/^./, (c) => c.toUpperCase())} checked={locks.some((l) => l.on === on)} onChange={(x) => toggle({ on }, x)} />)}</div>
      {Object.keys(names).length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Numbers of your game</legend>
          <div className="grid gap-3 sm:grid-cols-2">{Object.entries(names).map(([key, label]) => { const lock = { on: 'number' as const, key }; return <Toggle key={key} label={label} checked={locks.some((l) => sameLock(l, lock))} onChange={(x) => toggle(lock, x)} /> })}</div>
        </fieldset>
      )}
      <form className="border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); const key = own.trim(); if (key) void plan.run({ do: 'lock', lock: { on: 'words', key } }).then((ok) => { if (ok) setOwn('') }) }}>
        <TextField label="Something else, in your words" max={120} value={own} onChange={setOwn} checked={false} placeholder="The music of the first level" hint="Only the AI watches this one. We cannot measure it." />
        <Button type="submit" className="mt-3" busy={plan.busy} disabled={!own.trim() || locks.length >= DIRECT.locks}>Lock it</Button>
      </form>
      {written.length > 0 && <ul aria-label="In your words" className="divide-y divide-line border-t border-line">{written.map((l) => <li key={lockName(l)} className="flex items-center gap-3 py-1.5"><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{lockName(l, names)}</span><button type="button" className={round} aria-label={`The AI may change this again: ${lockName(l)}`} onClick={() => toggle(l, false)}><BinIcon /></button></li>)}</ul>}
    </div>
  )
}

/** How a test went, with a sign and a word, so that nobody depends on the colour. */
export function TestLine({ t, children }: { t: TestView; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      {t.ok === true ? <CheckIcon className="mt-0.5 size-5 shrink-0 text-up" /> : <span aria-hidden className={cx('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold', t.ok === false ? 'bg-down-soft text-down' : 'ring-2 ring-inset ring-line')}>{t.ok === false && '!'}</span>}
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t.text}<span className="num block text-[15px] text-ink-2">{t.ok === null ? '' : t.ok ? 'Holds. ' : 'Does not hold. '}{t.how}</span></div>
      {children}
    </div>
  )
}

const ASK: Record<Measure, { name: string; than: 'least' | 'most'; say: (n: number) => string; unit?: string }> = {
  ready: { name: 'It can be played after at most', than: 'most', say: (n) => `It can be played after ${n} seconds at most`, unit: 'seconds' },
  score: { name: 'Our test player makes at least', than: 'least', say: (n) => `Our test player makes at least ${n.toLocaleString('en-US')} points`, unit: 'points' },
  ends: { name: 'Runs that end in our test, at least', than: 'least', say: (n) => `At least ${n} ${n === 1 ? 'run ends' : 'runs end'} in our test`, unit: 'runs' },
  triangles: { name: 'Triangles in one picture, at most', than: 'most', say: (n) => `At most ${n.toLocaleString('en-US')} triangles in one picture`, unit: '' },
}
function Tests({ view, plan }: { view: PlanView; plan: Plan }) {
  const [own, setOwn] = useState(''), [what, setWhat] = useState<Measure>('ready'), [value, setValue] = useState(NaN), [checked, setChecked] = useState(false)
  const m = MEASURES[what], bad = value >= m.min && value <= m.max ? undefined : `Between ${m.min.toLocaleString('en-US')} and ${m.max.toLocaleString('en-US')}.`, full = view.tests.length >= DIRECT.checks
  return (
    <div className="space-y-6">
      <p className="text-ink-2">Every new version is tried for these. A measured one keeps a version back once it has held. One in your words is tried by the AI, and you read what it says.</p>
      {view.tests.length > 0 && <ul aria-label="Your tests" className="space-y-3">{view.tests.map((t) => <li key={t.id}><TestLine t={t}><button type="button" className={cx(round, '-mt-2')} aria-label={`Take out this test: ${t.text}`} onClick={() => void plan.run({ do: 'uncheck', id: t.id })}><BinIcon /></button></TestLine></li>)}</ul>}
      {full ? <p className="text-ink-3">{DIRECT.checks} tests is the most.</p> : <>
        <form className="border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); const text = own.trim(); if (text) void plan.run({ do: 'check', check: { text } }).then((ok) => { if (ok) setOwn('') }) }}>
          <TextField label="In your words" max={180} value={own} onChange={setOwn} checked={false} placeholder="You can always turn the sound off" />
          <Button type="submit" className="mt-3" busy={plan.busy} disabled={!own.trim()}>Add this test</Button>
        </form>
        <form className="space-y-4 border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); setChecked(true); if (!bad) void plan.run({ do: 'check', check: { text: ASK[what].say(value), measure: { what, than: ASK[what].than, value } } }).then((ok) => { if (ok) { setValue(NaN); setChecked(false) } }) }}>
          <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_170px]">
            <Field label="Measured">{(p) => <Select {...p} className={cx(p.className, 'h-12')} value={what} onChange={(e) => setWhat(e.target.value as Measure)}>{(Object.keys(ASK) as Measure[]).map((k) => <option key={k} value={k}>{ASK[k].name}</option>)}</Select>}</Field>
            <NumberField label="Number" value={value} onChange={setValue} error={bad} checked={checked} unit={ASK[what].unit} />
          </div>
          <Button type="submit" busy={plan.busy}>Add this test</Button>
        </form>
      </>}
    </div>
  )
}
