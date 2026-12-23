'use client'

import { useState, type ReactNode } from 'react'
import { Button, cx, Field } from '@/components/ui'
import { coins, usd } from '@/lib/client'
import { COIN_SUPPLY, EFFECTS, UNLOCKS, type Economy, type EffectKey, type Item, type Rewards, type Tier } from '@/lib/types'
import { effectOf, newId, partText, perkText, type Form, type Part, type Problems, type RowId, type Touched } from './form'
import { fieldClass, PartRow, Row, Select, Switch } from './parts'

/** Regroups digits when you leave the field, never while typing. Empty is NaN, never a silent 0. */
function NumberInput({ value, onChange, className, ...rest }: { value: number; onChange: (n: number) => void; className?: string; id?: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) {
  const [text, setText] = useState<string | null>(null)
  const known = typeof value === 'number' && Number.isFinite(value)
  return (
    <input {...rest} className={cx('num', className)} inputMode="decimal" autoComplete="off"
      value={text ?? (known ? value.toLocaleString('en-US', { maximumFractionDigits: 4 }) : '')}
      onBlur={() => setText(null)}
      onChange={(e) => {
        const next = e.target.value.replace(/[^\d.,-]/g, '')
        const plain = next.replace(/,/g, '')
        setText(next)
        onChange(plain === '' ? NaN : Number(plain))
      }} />
  )
}

// ---- The three rows ---------------------------------------------------------

const PARTS: { id: Part; title: string; about: string }[] = [
  { id: 'tiers', title: 'Holder tiers', about: 'What people get for holding the coin. Checked against their wallet when they play.' },
  { id: 'items', title: 'Shop', about: 'Priced in your coin. What players spend goes to the game treasury, and no item may be needed to finish a run.' },
  { id: 'rewards', title: 'Rewards', about: 'Paid from the game treasury to the best scores of the day.' },
]

/** `open` lives in the page, because a failed check has to open the row it is about. `children` are more rows of the same list. */
export function EconomyRows({ form, price, problems, touched, open, onOpen, onChange, onSuggest, note, children }: {
  form: Form; price: number; problems: Problems; touched: Touched; open: RowId | null; onOpen: (p: RowId | null) => void
  onChange: <K extends Part>(part: K, value: Economy[K]) => void
  /** Puts our own suggestion back. Missing while there is none. */
  onSuggest?: (part: Part) => void
  note?: string
  children?: ReactNode
}) {
  const { economy } = form
  return (
    <ul className="-my-2">
      {PARTS.map(({ id, title, about }) => {
        const isOpen = open === id
        const mine = Object.fromEntries(Object.entries(problems).filter(([k]) => k.startsWith(`${id}.`)))
        return (
          <PartRow key={id} id={id} title={title} text={partText(id, form)} bad={Object.keys(mine).length > 0} open={isOpen} onToggle={() => onOpen(isOpen ? null : id)}>
            <p className="mb-4 max-w-xl text-[15px] text-ink-3">{about}</p>
            {id === 'tiers' && <TierEditor tiers={economy.tiers} price={price} problems={mine} onChange={(v) => onChange('tiers', v)} />}
            {id === 'items' && <ItemEditor items={economy.items} price={price} problems={mine} onChange={(v) => onChange('items', v)} />}
            {id === 'rewards' && <RewardsEditor rewards={economy.rewards} price={price} problems={mine} onChange={(v) => onChange('rewards', v)} note={note} />}
            {touched[id] && (
              <p className="mt-5 flex flex-wrap items-center gap-x-3 text-sm text-ink-3">
                You changed this, so a new prompt leaves it alone.
                {onSuggest && <button type="button" onClick={() => onSuggest(id)} className="h-10 font-semibold text-ink-2 underline decoration-line decoration-2 underline-offset-4 hover:text-ink hover:decoration-ink-3">Use our suggestion</button>}
              </p>
            )}
          </PartRow>
        )
      })}
      {children}
    </ul>
  )
}

// ---- Editors ----------------------------------------------------------------

interface Props<T> { price: number; problems: Problems; onChange: (v: T) => void }

const worth = (n: number, price: number) => (Number.isFinite(n) ? `${usd(n * price)} at launch` : 'Enter an amount')
/** The first row with a problem starts open, so the field can take focus. */
const firstBad = (problems: Problems) => Object.keys(problems)[0]?.split('.')[1] ?? null

function TierEditor({ tiers, price, problems, onChange }: Props<Tier[]> & { tiers: Tier[] }) {
  const [open, setOpen] = useState<string | null>(() => firstBad(problems))
  const patch = (id: string, next: Partial<Omit<Tier, 'perks'>> & { perks?: Partial<Tier['perks']> }) =>
    onChange(tiers.map((t) => (t.id === id ? { ...t, ...next, perks: { ...t.perks, ...next.perks } } : t)))
  const add = () => {
    const last = tiers.at(-1)!
    const id = newId()
    onChange([...tiers, {
      id, name: 'New tier', minHold: Math.min(Math.max((Number.isFinite(last.minHold) ? last.minHold : 0) * 2, 500_000), COIN_SUPPLY),
      perks: { ...last.perks, scoreMultiplier: Math.min(3, Math.round((last.perks.scoreMultiplier + 0.1) * 100) / 100) },
    }])
    setOpen(id)
  }

  return (
    <>
      <ul>
        {tiers.map((t, i) => {
          const at = `tiers.${t.id}`
          return (
            <Row key={t.id} title={t.name || 'No name yet'} detail={perkText(t)} amount={i === 0 ? 'Open to all' : coins(Number.isFinite(t.minHold) ? t.minHold : 0)} under={i === 0 ? 'No coins needed' : worth(t.minHold, price)}
              open={open === t.id} onToggle={() => setOpen(open === t.id ? null : t.id)} bad={Object.keys(problems).some((k) => k.startsWith(`${at}.`))}>
              <div className="sm:col-span-3">
                <Field label="Tier name" error={problems[`${at}.name`]}>{(p) => <input {...p} className={fieldClass(p.className)} maxLength={24} value={t.name} onChange={(e) => patch(t.id, { name: e.target.value })} />}</Field>
              </div>
              <div className="sm:col-span-3">
                {i === 0
                  ? <Field label="Coins to hold" hint="The first tier is always free.">{(p) => <input {...p} className={fieldClass(p.className, 'num opacity-60')} value="0" disabled readOnly />}</Field>
                  : <Field label="Coins to hold" hint={worth(t.minHold, price)} error={problems[`${at}.minHold`]}>{(p) => <NumberInput {...p} className={fieldClass(p.className)} value={t.minHold} onChange={(minHold) => patch(t.id, { minHold })} />}</Field>}
              </div>
              <div className="sm:col-span-2">
                <Field label="Score multiplier" hint="1 means no change." error={problems[`${at}.score`]}>{(p) => <NumberInput {...p} className={fieldClass(p.className)} value={t.perks.scoreMultiplier} onChange={(scoreMultiplier) => patch(t.id, { perks: { scoreMultiplier } })} />}</Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Extra lives" error={problems[`${at}.lives`]}>{(p) => <NumberInput {...p} className={fieldClass(p.className)} value={t.perks.extraLives} onChange={(extraLives) => patch(t.id, { perks: { extraLives } })} />}</Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Shop discount, %" error={problems[`${at}.discount`]}>{(p) => <NumberInput {...p} className={fieldClass(p.className)} value={t.perks.discount} onChange={(discount) => patch(t.id, { perks: { discount } })} />}</Field>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-6 sm:col-span-6">
                <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
                  <input type="checkbox" checked={t.perks.unlocks.includes('gold')} onChange={(e) => patch(t.id, { perks: { unlocks: e.target.checked ? ['gold'] : [] } })} className="size-5 shrink-0 accent-ink" />
                  <span>{UNLOCKS.gold}<span className="block text-[13px] font-normal text-ink-3">Their character shines in the game.</span></span>
                </label>
                {i > 0 && <Button size="sm" tone="ghost" className="-mx-3.5 h-10!" onClick={() => { onChange(tiers.filter((x) => x.id !== t.id)); setOpen(null) }}>Remove this tier</Button>}
              </div>
            </Row>
          )
        })}
      </ul>
      {tiers.length < 6 && <Button className="mt-3" onClick={add}>Add a tier</Button>}
    </>
  )
}

const KEPT: Record<Item['kind'], string> = { unlock: 'Bought once, kept for good.', consumable: 'Used up in one run, can be bought again.', cosmetic: 'Bought once, kept for good. No advantage.' }
/** Games only understand an effect with its own kind, so the kind always follows the effect. Also in a draft saved before that was so. */
const withKind = (item: Item): Item => ({ ...item, kind: effectOf(item)?.kind ?? item.kind })

function ItemEditor({ items, price, problems, onChange }: Props<Item[]> & { items: Item[] }) {
  const [open, setOpen] = useState<string | null>(() => firstBad(problems))
  const patch = (id: string, next: Partial<Item>) => onChange(items.map((x) => withKind(x.id === id ? { ...x, ...next } : x)))
  const add = () => {
    const id = newId()
    onChange([...items, { id, name: 'New item', description: '', price: 100_000, kind: EFFECTS.lives.kind, effect: { key: 'lives', value: EFFECTS.lives.start } }])
    setOpen(id)
  }

  return (
    <>
      {items.length === 0 && <p className="text-ink-2">No items. Without a shop the coin only counts for holder tiers and rewards.</p>}
      <ul>
        {items.map((x) => {
          const at = `items.${x.id}`
          const effect = effectOf(x)
          return (
            <Row key={x.id} title={x.name || 'No name yet'} detail={x.description || (effect?.label ?? 'Pick what it does')} amount={coins(Number.isFinite(x.price) ? x.price : 0)} under={worth(x.price, price)}
              open={open === x.id} onToggle={() => setOpen(open === x.id ? null : x.id)} bad={Object.keys(problems).some((k) => k.startsWith(`${at}.`))}>
              <div className="sm:col-span-3">
                <Field label="Item name" error={problems[`${at}.name`]}>{(p) => <input {...p} className={fieldClass(p.className)} maxLength={40} value={x.name} onChange={(e) => patch(x.id, { name: e.target.value })} />}</Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Price in coins" hint={worth(x.price, price)} error={problems[`${at}.price`]}>{(p) => <NumberInput {...p} className={fieldClass(p.className)} value={x.price} onChange={(v) => patch(x.id, { price: v })} />}</Field>
              </div>
              <div className="sm:col-span-6">
                <Field label="What players read" error={problems[`${at}.description`]}>{(p) => <input {...p} className={fieldClass(p.className)} maxLength={140} value={x.description} onChange={(e) => patch(x.id, { description: e.target.value })} />}</Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="What it does" hint={effect && KEPT[effect.kind]} error={problems[`${at}.effect`]}>{(p) => (
                  <Select {...p} className={fieldClass(p.className)} value={effect ? x.effect.key : ''} onChange={(e) => { const key = e.target.value as EffectKey; patch(x.id, { effect: { key, value: EFFECTS[key].start } }) }}>
                    {!effect && <option value="" disabled>Pick one</option>}
                    {Object.entries(EFFECTS).map(([key, e]) => <option key={key} value={key}>{e.label}</option>)}
                  </Select>
                )}</Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Amount" hint={effect?.hint} error={problems[`${at}.value`]}>{(p) => <NumberInput {...p} className={fieldClass(p.className)} value={x.effect.value} onChange={(value) => patch(x.id, { effect: { ...x.effect, value } })} />}</Field>
              </div>
              <div className="sm:col-span-6">
                <Button size="sm" tone="ghost" className="-ml-3.5 h-10!" onClick={() => { onChange(items.filter((y) => y.id !== x.id)); setOpen(null) }}>Remove this item</Button>
              </div>
            </Row>
          )
        })}
      </ul>
      {items.length < 12 && <Button className="mt-3" onClick={add}>Add an item</Button>}
    </>
  )
}

function RewardsEditor({ rewards: r, price, problems, onChange, note }: Props<Rewards> & { rewards: Rewards; note?: string }) {
  const patch = (next: Partial<Rewards>) => onChange({ ...r, ...next })
  return (
    <>
      <label className="flex min-h-11 cursor-pointer items-center gap-4">
        <Switch checked={r.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
        <span className="font-semibold">Pay the best players every day</span>
      </label>
      {r.enabled && (
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <Field label="Treasury paid out, %" hint="Per day, 10 at most." error={problems['rewards.percent']}>{(p) => <NumberInput {...p} className={fieldClass(p.className)} value={r.dailyTreasuryPercent} onChange={(dailyTreasuryPercent) => patch({ dailyTreasuryPercent })} />}</Field>
          <Field label="Winners" hint="Per day, 50 at most." error={problems['rewards.winners']}>{(p) => <NumberInput {...p} className={fieldClass(p.className)} value={r.winners} onChange={(winners) => patch({ winners })} />}</Field>
          <Field label="Coins needed to win" hint={worth(r.minHoldToWin, price)} error={problems['rewards.minHold']}>{(p) => <NumberInput {...p} className={fieldClass(p.className)} value={r.minHoldToWin} onChange={(minHoldToWin) => patch({ minHoldToWin })} />}</Field>
        </div>
      )}
      {note && r.enabled && <p className="mt-4 text-sm text-ink-3">{note}</p>}
    </>
  )
}
