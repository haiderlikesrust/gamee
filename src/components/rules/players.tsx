'use client'

import { Field } from '@/components/ui'
import { coins, compact, usd, useApi } from '@/lib/client'
import { describeGroup, describePerks } from '@/lib/rules'
import { fitPerks } from '@/lib/base-limits'
import { perksSchema, type GameCard, type Group, type Perks, type Tier, type Who } from '@/lib/types'
import { useDesk, worth } from './context'
import { AddButton, Entry, Example, Examples, Part } from './entry'
import { fieldClass, NumberField, Select, Stepper, TextField } from './fields'
import { newId } from './ids'
import { PerkFields } from './perks'

const TIERS = 6, GROUPS = 6
const perks = (p: Partial<Perks>) => perksSchema.parse(p)
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const TIER_IDEAS: Omit<Tier, 'id'>[] = [
  { name: 'Veteran', minHold: 5_000_000, perks: perks({ scoreMultiplier: 1.25, extraLives: 1 }) },
  { name: 'Regular', minHold: 500_000, perks: perks({ scoreMultiplier: 1.1, discount: 5 }) },
]
const GROUP_IDEAS: Omit<Group, 'id'>[] = [
  { name: 'Loyal players', who: { kind: 'days', days: 5 }, perks: perks({ extraLives: 1 }) },
  { name: 'First hundred', who: { kind: 'early', first: 100 }, perks: perks({ unlocks: ['gold'] }) },
]

export function Players() {
  const { book: { economy: e }, change, showNew, game, terms } = useDesk()
  /** Without what this game does not have. */
  const fits = <T extends { perks: Perks }>(x: T): T => ({ ...x, perks: fitPerks(x.perks, game.template, game.without) })
  const ladder = e.tiers.toReversed()
  const addTier = (t: Omit<Tier, 'id'>) => { const id = newId(); change({ tiers: [...e.tiers, { ...t, id }].toSorted((a, b) => a.minHold - b.minHold) }); showNew(id) }
  const addGroup = (g: Omit<Group, 'id'>) => { const id = newId(); change({ groups: [...e.groups, { ...g, id }] }); showNew(id) }
  const top = e.tiers.at(-1)!.minHold || 0
  return (
    <>
      <Part title={`A ladder for ${game.symbol} holders`} text="Who holds enough coins stands on a higher step and gets what is there, for as long as the coins stay in the wallet.">
        {e.tiers.length === 1 && (
          <div className="mb-2"><Examples>{TIER_IDEAS.map(fits).map((t, i) => <Example key={t.name} name={t.name} mark={<Level part={i ? 0.5 : 1} />} text={`Hold ${coins(t.minHold)} ${game.symbol}. ${upper(describePerks(t.perks, terms))}.`} onTake={() => addTier(t)} />)}</Examples></div>
        )}
        <ul aria-label="Tiers, the highest first" className="space-y-2">
          {ladder.map((t, i) => <TierRow key={t.id} tier={t} level={(ladder.length - 1 - i) / Math.max(ladder.length - 1, 1)} />)}
        </ul>
        <AddButton full={e.tiers.length >= TIERS ? `${TIERS} steps is the most a ladder can have.` : null} onClick={() => addTier({ name: '', minHold: Math.min(Math.max(top * 5, 100_000), 1_000_000_000), perks: perks({}) })}>Add a step</AddButton>
      </Part>

      <Part title="Groups" text="For other kinds of players: those who come back, the first ones, winners, or people you pick by hand. They get what you put there.">
        {e.groups.length
          ? <ul className="space-y-2">{e.groups.map((g) => <GroupRow key={g.id} group={g} />)}</ul>
          : <Examples>{GROUP_IDEAS.map(fits).map((g) => <Example key={g.name} name={g.name} text={`${describeGroup(g, terms)}. They get ${describePerks(g.perks, terms)}.`} onTake={() => addGroup(g)} />)}</Examples>}
        <AddButton full={e.groups.length >= GROUPS ? `${GROUPS} groups is the most a game can have.` : null} onClick={() => addGroup({ name: '', who: { kind: 'days', days: 5 }, perks: perks({}) })}>{e.groups.length ? 'Add a group' : 'Start with an empty one'}</AddButton>
      </Part>
    </>
  )
}

/** How far up the ladder, as a pile of coins. The step for everybody has none. */
const Level = ({ part }: { part: number }) => {
  const pile = part ? Math.max(1, Math.round(part * 4)) : 0
  return (
    <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-line/70 dark:bg-line">
      <svg viewBox="0 0 24 24" className="size-8" strokeWidth="1.4">
        {pile === 0 && <ellipse cx="12" cy="17" rx="7" ry="3" fill="none" className="stroke-ink-3" strokeDasharray="2.5 2.5" />}
        {Array.from({ length: pile }, (_, i) => <path key={i} d={`M5 ${17 - i * 3.6}c0-1.7 3.1-3 7-3s7 1.3 7 3v1.6c0 1.7-3.1 3-7 3s-7-1.3-7-3z`} className="fill-coin stroke-coin-ink" />)}
      </svg>
    </span>
  )
}

function TierRow({ tier: t, level }: { tier: Tier; level: number }) {
  const { book: { economy: e }, change, game, terms, problem, checked } = useDesk()
  const first = t.id === e.tiers[0]!.id
  const at = `tiers.${t.id}`
  const patch = (next: Partial<Tier>) => change({ tiers: e.tiers.map((x) => (x.id === t.id ? { ...x, ...next } : x)) })
  const none = describePerks(t.perks, terms) === 'no perks'
  return (
    <Entry id={t.id} at={at} name={t.name} mark={<Level part={level} />} text={none ? (first ? 'Plays the whole game.' : 'Nothing extra yet.') : `${upper(describePerks(t.perks, terms))}.`}
      aside={<span className="num block text-right"><span className="block font-semibold">{first ? 'Free' : <><span className="max-sm:hidden">{coins(t.minHold || 0)}</span><span className="sm:hidden">{compact(t.minHold || 0)}</span> {game.symbol}</>}</span>{!first && <span className="block text-[15px] text-ink-2">{usd((t.minHold || 0) * game.price)}</span>}</span>}
      onRemove={first ? undefined : () => change({ tiers: e.tiers.filter((x) => x.id !== t.id) })} removeLabel="Remove this step" locked={first ? 'This step is open to everybody, so it stays.' : undefined}>
      <div className="space-y-7">
        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
          <TextField label="Name" max={24} value={t.name} onChange={(name) => patch({ name })} error={problem(`${at}.name`)} checked={checked} placeholder="Veteran" />
          {!first && <NumberField label="Coins to hold" unit={game.symbol} value={t.minHold} onChange={(minHold) => patch({ minHold })} error={problem(`${at}.minHold`)} checked={checked} hint={worth(t.minHold, game.price, usd)} />}
        </div>
        <PerkFields value={t.perks} onChange={(next) => patch({ perks: { ...t.perks, ...next } })} />
      </div>
    </Entry>
  )
}

const KINDS: { id: Who['kind']; name: string; make: Who }[] = [
  { id: 'days', name: 'Players who come back', make: { kind: 'days', days: 5 } },
  { id: 'early', name: 'The first players', make: { kind: 'early', first: 100 } },
  { id: 'won', name: 'Winners', make: { kind: 'won', times: 1 } },
  { id: 'spent', name: 'Players who spent coins in the shop', make: { kind: 'spent', coins: 100_000 } },
  { id: 'holds', name: 'Holders of another coin on this site', make: { kind: 'holds', game: '', coins: 100_000 } },
  { id: 'wallets', name: 'Players I pick by hand', make: { kind: 'wallets', wallets: [] } },
]

function GroupRow({ group: g }: { group: Group }) {
  const { book: { economy: e }, change, terms, problem, checked, game } = useDesk()
  const at = `groups.${g.id}`
  const patch = (next: Partial<Group>) => change({ groups: e.groups.map((x) => (x.id === g.id ? { ...x, ...next } : x)) })
  const perksLine = describePerks(g.perks, terms)
  const who = g.who.kind === 'holds' && !g.who.game ? 'Pick a game' : describeGroup(g, terms, g.who.kind === 'wallets' && !g.who.wallets.length ? game.live?.handPicked[g.id] : undefined).replace(/\bNaN\b/g, '...')
  return (
    <Entry id={g.id} at={at} name={g.name} text={`${who}. ${perksLine === 'no perks' ? 'They get nothing extra yet.' : `They get ${perksLine}.`}`} removeLabel="Remove this group" onRemove={() => change({ groups: e.groups.filter((x) => x.id !== g.id) })}
      mark={<span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-line/70 text-ink-2 dark:bg-line"><svg viewBox="0 0 20 20" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 9.5a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zM2.8 16c0-2.5 2.1-4 4.7-4s4.7 1.5 4.7 4M13.2 9.2a2.2 2.2 0 1 0-.6-4.2M14.5 12c1.7.4 2.8 1.7 2.8 3.6" /></svg></span>}>
      <div className="space-y-7">
        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
          <TextField label="Name" max={24} value={g.name} onChange={(name) => patch({ name })} error={problem(`${at}.name`)} checked={checked} placeholder="Loyal players" />
          <Field label="Who belongs to it">
            {(p) => <Select {...p} className={fieldClass(p.className)} value={g.who.kind} onChange={(ev) => patch({ who: structuredClone(KINDS.find((k) => k.id === ev.target.value)!.make) })}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select>}
          </Field>
          <WhoFields group={g} onChange={(w) => patch({ who: w })} />
        </div>
        <PerkFields value={g.perks} onChange={(next) => patch({ perks: { ...g.perks, ...next } })} />
      </div>
    </Entry>
  )
}

const Step = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => <div><p className="mb-1.5 text-sm font-semibold">{label}</p>{children}{hint && <p className="mt-1.5 text-[13px] text-ink-3">{hint}</p>}</div>

function WhoFields({ group: g, onChange }: { group: Group; onChange: (w: Who) => void }) {
  const { game, problem, checked } = useDesk()
  const at = (f: string) => problem(`groups.${g.id}.${f}`)
  const w = g.who
  switch (w.kind) {
    case 'days': return <Step label="Different days in the last 30"><Stepper label="Days" value={w.days} min={2} max={30} onChange={(days) => onChange({ ...w, days: Math.round(days) })} className="w-full" /></Step>
    case 'early': return <NumberField label="How many" value={w.first} onChange={(first) => onChange({ ...w, first })} error={at('first')} checked={checked} hint="Counted by who finished a run first." />
    case 'won': return <Step label="Contests or events won"><Stepper label="Contests or events won" value={w.times} min={1} max={20} onChange={(times) => onChange({ ...w, times: Math.round(times) })} className="w-full" /></Step>
    case 'spent': return <NumberField label="Coins spent in your shop" unit={game.symbol} value={w.coins} onChange={(n) => onChange({ ...w, coins: n })} error={at('coins')} checked={checked} hint={worth(w.coins, game.price, usd)} />
    case 'holds': return <Holds who={w} onChange={onChange} at={at} checked={checked} />
    case 'wallets': return <Wallets who={w} saved={game.live?.handPicked[g.id] ?? 0} onChange={onChange} error={at('wallets')} checked={checked} />
  }
}

function Holds({ who: w, onChange, at, checked }: { who: Extract<Who, { kind: 'holds' }>; onChange: (w: Who) => void; at: (f: string) => string | undefined; checked: boolean }) {
  const { game } = useDesk()
  const { data } = useApi<{ games: GameCard[] }>('/api/games')
  const games = (data?.games ?? []).filter((x) => x.mint !== game.live?.mint)
  // A group from before pages had the address of the coin knows the short name.
  const picked = games.find((x) => x.mint === w.game || x.slug === w.game)
  return (
    <>
      <Field label="Which game" error={checked ? at('game') : null}>
        {(p) => (
          <Select {...p} className={fieldClass(p.className)} value={picked?.mint ?? w.game} onChange={(ev) => onChange({ ...w, game: ev.target.value, name: games.find((x) => x.mint === ev.target.value)?.name })}>
            <option value="" disabled>{data ? 'Pick a game' : 'Loading'}</option>
            {w.game && !picked && <option value={w.game}>{w.name ?? w.game}</option>}
            {games.map((x) => <option key={x.mint} value={x.mint}>{x.name} ({x.symbol})</option>)}
          </Select>
        )}
      </Field>
      <NumberField label="Coins to hold there" unit={picked?.symbol} value={w.coins} onChange={(n) => onChange({ ...w, coins: n })} error={at('coins')} checked={checked} />
    </>
  )
}

const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
function Wallets({ who: w, saved, onChange, error, checked }: { who: Extract<Who, { kind: 'wallets' }>; saved: number; onChange: (w: Who) => void; error?: string; checked: boolean }) {
  const text = w.wallets.join('\n')
  const good = w.wallets.filter((x) => WALLET.test(x)).length
  const odd = w.wallets.filter((x) => x && !WALLET.test(x))
  return (
    <div className="lg:col-span-2">
      <TextField label="Wallet addresses, one per line" rows={4} max={3000} value={text} checked={checked || odd.length > 0} error={odd.length ? `This is not a wallet address: ${odd[0]!.slice(0, 24)}` : error && !(saved && !w.wallets.length) ? error : undefined}
        onChange={(v) => onChange({ ...w, wallets: v === '' ? [] : v.split(/[\s,;]/).slice(0, 50) })} hint={saved && !w.wallets.length ? `${saved} are saved. Paste new ones to replace them.` : `${good} of 50. Players see how many there are, never which.`} />
    </div>
  )
}
