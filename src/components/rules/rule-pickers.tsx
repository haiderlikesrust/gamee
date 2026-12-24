'use client'

import { useState } from 'react'
import { Field } from '@/components/ui'
import { usd } from '@/lib/client'
import { payHours } from '@/lib/limits'
import type { Rule, Then, When } from '@/lib/types'
import { stopped, useDesk, waysNow, worth } from './context'
import { WhereItCounts } from './counts'
import { LookPicker } from './feel-parts'
import { Choice, fieldClass, NumberField, Select, Slider, Stepper, TextButton, TextField } from './fields'
import { paidWhen } from './lengths'
import { OptionList, Picker, PickerFields } from './picker'
import { thenOf, thenOptions, whenId, whenOf, whenOptions } from './rule-parts'

// One picker for each part of a rule. What was picked shows its own fields on top.

interface Base { anchor: HTMLElement | null; onClose: () => void }
const usePacks = () => !!useDesk().plugins['collector-crypt']

const WITH_FIELDS: When['on'][] = ['score', 'seconds', 'streak', 'words']

export function WhenPicker({ anchor, onClose, value, onChange, coins, title = 'When does it happen?' }: Base & { value: When | undefined; onChange: (w: When) => void; /** Only moments that can pay coins. */ coins?: boolean; title?: string }) {
  const desk = useDesk(), { game, book: { economy: e } } = desk
  const packs = usePacks()
  const versus = value?.on === 'won' || waysNow(desk).some((w) => w.way === 'versus')
  const pick = (id: string, typed: string) => {
    const next = whenOf(id, value)
    onChange(next.on === 'words' && !next.text ? { on: 'words', text: typed } : next)
    if (!WITH_FIELDS.includes(next.on) && !(next.on === 'buy' && e.items.length > 1)) onClose()
  }
  const fields = value && <WhenFields value={value} onChange={onChange} />
  return (
    <Picker anchor={anchor} title={title} onClose={onClose}>
      {value && (WITH_FIELDS.includes(value.on) || value.on === 'moment' || value.on === 'buy') && <PickerFields onDone={onClose}>{fields}</PickerFields>}
      <OptionList label={title} search="Search moments" options={whenOptions(game, e, packs, versus).filter((o) => !coins || (o.id !== 'buy' && o.id !== 'pack'))} value={whenId(value)} onPick={pick} words="In my own words" />
    </Picker>
  )
}

function WhenFields({ value: w, onChange }: { value: When; onChange: (w: When) => void }) {
  const { book: { economy: e }, game } = useDesk()
  switch (w.on) {
    case 'moment': return (
      <Row label="How often it has to happen"><Stepper label="Every how many times" value={w.nth} min={1} max={100} onChange={(nth) => onChange({ ...w, nth })} className="w-full" />
        <p className="num mt-1.5 text-[13px] text-ink-3">{w.nth > 1 ? `Counts every ${w.nth} times in a run.` : 'Counts every time.'}</p></Row>
    )
    case 'score': return <NumberField label="Points" value={w.points} onChange={(points) => onChange({ ...w, points })} checked={false} />
    case 'seconds': return <Row label="After how many seconds"><Stepper label="Seconds" value={w.seconds} min={5} max={3600} step={15} onChange={(seconds) => onChange({ ...w, seconds })} className="w-full" /></Row>
    case 'streak': return <Row label="Days in a row"><Stepper label="Days in a row" value={w.days} min={2} max={60} onChange={(days) => onChange({ ...w, days })} className="w-full" /></Row>
    case 'buy': return (
      <Field label="Which item">{(p) => (
        <Select {...p} className={fieldClass(p.className)} value={w.item ?? ''} onChange={(ev) => onChange(ev.target.value ? { on: 'buy', item: ev.target.value } : { on: 'buy' })}>
          <option value="">Any item</option>{e.items.map((i) => <option key={i.id} value={i.id}>{i.name || 'No name yet'}</option>)}
        </Select>)}
      </Field>
    )
    case 'words': return <TextField label="When" rows={2} max={200} placeholder={`somebody finds the hidden door${game.live ? '' : ' in the cave'}`} value={w.text} onChange={(text) => onChange({ on: 'words', text })} checked={false} hint="Say what has to happen. The AI adds that moment to your game." />
    default: return null
  }
}

/** Runs alone, matches with others, or both. */
export function WherePicker({ anchor, onClose, rule: r, onChange }: Base & { rule: Rule; onChange: (counts: Rule['counts']) => void }) {
  return (
    <Picker anchor={anchor} title="Where does this rule count?" onClose={onClose} width={400}>
      <PickerFields onDone={onClose}>
        <WhereItCounts label="Where it counts" hideLabel value={r.counts} onChange={onChange} hint="It counts however somebody plays." />
      </PickerFields>
    </Picker>
  )
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => <div><p className="mb-1.5 text-sm font-semibold">{label}</p>{children}</div>

export function WhoPicker({ anchor, onClose, value, coins, onChange }: Base & { value: Rule['who']; /** Coins never go to players picked by hand. */ coins: boolean; onChange: (w: Rule['who']) => void }) {
  const { book: { economy: e }, goTo, game } = useDesk()
  const tiers = e.tiers.slice(1)
  const both = tiers.length > 0 && e.groups.length > 0
  const set = (next: Rule['who']) => { onChange(next); if (!both || (!next.tier && !next.group)) onClose() }
  const drop = (k: 'tier' | 'group') => { const { [k]: _gone, ...rest } = value; return rest }
  const [first, ...others] = [...tiers.map((t, i) => ({ kind: 'tier' as const, id: t.id, name: `${t.name || 'A tier without a name'}${i < tiers.length - 1 ? ' and above' : ''}` })), ...e.groups.map((x) => ({ kind: 'group' as const, id: x.id, name: x.name || 'A group without a name', off: coins && x.who.kind === 'wallets' }))]
  const rows = first ? [first, ...others] : []
  return (
    <Picker anchor={anchor} title="Who is it for?" onClose={onClose} width={360}>
      <div className="px-2.5 pb-3">
        <Pick name="Everyone" on={!value.tier && !value.group} onClick={() => set({})} />
        {rows.map((r, i) => {
          const on = value[r.kind] === r.id
          return (
            <div key={`${r.kind}-${r.id}`}>
              {rows[i - 1]?.kind !== r.kind && <p className="px-3 pb-1 pt-3 text-[13px] font-semibold text-ink-3">{r.kind === 'tier' ? `Who holds enough ${game.symbol}` : 'Groups'}</p>}
              <Pick name={r.name} on={on} off={'off' in r && r.off ? 'Coins cannot go to players you picked by hand.' : undefined} onClick={() => set(on ? drop(r.kind) : { ...value, [r.kind]: r.id })} />
            </div>
          )
        })}
        {!rows.length && <p className="px-3 pt-2 text-[15px] text-ink-2">Make tiers and groups in the chapter Players. Then a rule can be for them only.</p>}
        <div className="px-3 pt-1"><TextButton onClick={() => { onClose(); goTo('players') }}>{rows.length ? 'Change tiers and groups' : 'Go to Players'}</TextButton></div>
      </div>
      {both && <div className="px-5 pb-5"><button type="button" onClick={onClose} className="h-11 w-full rounded-control bg-ink font-semibold text-bg">Done</button></div>}
    </Picker>
  )
}

function Pick({ name, on, off, onClick }: { name: string; on: boolean; off?: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} disabled={!!off} onClick={onClick} className="flex min-h-12 w-full items-center gap-3 rounded-[14px] px-3 py-2 text-left leading-snug hover:bg-sunken disabled:text-ink-3 disabled:hover:bg-transparent dark:hover:bg-line">
      <span className="min-w-0 flex-1">{name}{off && <span className="block text-sm text-ink-3">{off}</span>}</span>
      {on && <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 10.5 3.3 3.3L15 7" /></svg>}
    </button>
  )
}

export function ThenPicker({ anchor, onClose, value, when, onChange, onRemove, title = 'What happens?' }: Base & { value: Then | undefined; when: When | undefined; onChange: (t: Then) => void; onRemove?: () => void; title?: string }) {
  const { book: { economy: e }, game: { without } } = useDesk()
  const packs = usePacks()
  const pick = (id: string, typed: string) => {
    const next = thenOf(id as Then['do'], e, value, without)
    onChange(next.do === 'words' && !next.text ? { do: 'words', text: typed } : next)
    if (next.do === 'pack') onClose()
  }
  return (
    <Picker anchor={anchor} title={title} onClose={onClose} width={value?.do === 'look' ? 520 : 420}>
      {value && value.do !== 'pack' && <PickerFields onDone={onClose}><ThenFields value={value} onChange={onChange} /></PickerFields>}
      <OptionList label={title} search="Search what can happen" options={thenOptions(when, e, packs, without)} value={value?.do ?? null} onPick={pick} words="In my own words"
        footer={onRemove && <div className="px-5 pb-3"><TextButton onClick={() => { onClose(); onRemove() }}>Take this out of the rule</TextButton></div>} />
    </Picker>
  )
}

function ThenFields({ value: t, onChange }: { value: Then; onChange: (t: Then) => void }) {
  const { book: { economy: e }, game } = useDesk()
  const lasts = (v: { seconds: number }) => <Row label="For how many seconds"><Stepper label="Seconds" value={v.seconds} min={5} max={120} step={5} onChange={(seconds) => onChange({ ...t, seconds } as Then)} className="w-full" /></Row>
  switch (t.do) {
    case 'points': return <NumberField label="Points" value={t.points} onChange={(points) => onChange({ ...t, points })} checked={false} />
    case 'score': return <><Row label={`${Math.round((t.times - 1) * 100)}% more score`}><Slider aria-label="How much more score" value={t.times} min={1.1} max={3} step={0.1} onChange={(times) => onChange({ ...t, times: Math.round(times * 10) / 10 })} aria-valuetext={`${Math.round((t.times - 1) * 100)}% more`} /></Row>{lasts(t)}</>
    case 'life': return <Row label="Extra lives"><Stepper label="Extra lives" value={t.lives} min={1} max={3} onChange={(lives) => onChange({ ...t, lives })} className="w-full" /></Row>
    case 'heal': return <Row label={t.percent === 100 ? 'Full health' : `${t.percent}% of their health`}><Slider aria-label="How much health" value={t.percent} min={10} max={100} step={5} onChange={(percent) => onChange({ ...t, percent })} aria-valuetext={`${t.percent}%`} /></Row>
    case 'boost': return (
      <>
        <Choice label="What gets better" value={t.what} options={([{ id: 'speed', name: 'Speed' }, { id: 'damage', name: 'Damage' }] as const).filter((o) => !game.without.includes(o.id))} onChange={(what) => onChange({ ...t, what })} />
        <Row label={`${Math.round((t.times - 1) * 100)}% more ${t.what}`}><Slider aria-label={`How much more ${t.what}`} value={t.times} min={1.05} max={2} step={0.05} onChange={(times) => onChange({ ...t, times: Math.round(times * 100) / 100 })} aria-valuetext={`${Math.round((t.times - 1) * 100)}% more`} /></Row>
        {lasts(t)}
      </>
    )
    case 'say': return <TextField label="What the game says" max={80} placeholder="The keeper is watching you." value={t.text} onChange={(text) => onChange({ ...t, text })} checked={false} />
    case 'look': return <LookPicker without={game.without} value={{ time: t.time, weather: t.weather }} onChange={(look) => onChange({ do: 'look', ...look })} />
    case 'coins': return <NumberField label="Coins for each player" unit={game.symbol} value={t.coins} onChange={(coins) => onChange({ ...t, coins })} checked={false} hint={`${worth(t.coins, game.price, usd)}. Paid from the prize pot ${paidWhen(payHours(e.treasury.rulePay), stopped(game))}.`} />
    case 'item': return (
      <Field label="Which item" hint="For free, and for good if it is not used up.">{(p) => <Select {...p} className={fieldClass(p.className)} value={t.item} onChange={(ev) => onChange({ ...t, item: ev.target.value })}>{e.items.map((i) => <option key={i.id} value={i.id}>{i.name || 'No name yet'}</option>)}</Select>}</Field>
    )
    case 'buyback': return (
      <>
        <NumberField label="Every so many times" value={t.each} onChange={(each) => onChange({ ...t, each })} checked={false} hint="All players are counted together. With 1 it comes every time, but never twice within 10 minutes." />
        <Row label={t.share === 100 ? 'All of the buyback money' : `${t.share}% of the buyback money`}><Slider aria-label="How much of the buyback money it uses" value={t.share} min={5} max={100} step={5} onChange={(share) => onChange({ ...t, share })} /></Row>
      </>
    )
    case 'badge': return <TextField label="The name of the badge" max={24} placeholder="Fog walker" value={t.name} onChange={(name) => onChange({ ...t, name })} checked={false} hint="It stands next to the player on the boards. It can never be bought." />
    case 'words': return <TextField label="Then" rows={2} max={300} placeholder="the whole cave lights up" value={t.text} onChange={(text) => onChange({ ...t, text })} checked={false} hint="Say what should happen. The AI builds it into your game." />
    default: return null
  }
}
