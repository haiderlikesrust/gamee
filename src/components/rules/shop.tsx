'use client'

import { Field } from '@/components/ui'
import { coins, compact, usd } from '@/lib/client'
import { NO_SHOP_LINE, sellsNothing } from '@/lib/base-limits'
import { describeItem } from '@/lib/rules'
import { EFFECTS, type EffectKey, type Item } from '@/lib/types'
import { useDesk, worth } from './context'
import { AddButton, Entry, Example, Examples } from './entry'
import { Choice, fieldClass, More, NumberField, Select, Slider, Stepper, TextField, TimeField, zoneName } from './fields'
import { newId } from './ids'

const MOST = 12
const KEYS = Object.keys(EFFECTS) as EffectKey[]

const IDEAS: Omit<Item, 'id'>[] = [
  { name: 'Extra life', description: 'One more try in your next run.', price: 25_000, kind: 'consumable', effect: { key: 'lives', value: 1 } },
  { name: 'New colours', description: 'A look that not everybody has.', price: 250_000, kind: 'cosmetic', effect: { key: 'skin', value: 1 } },
]

export function ShopChapter() {
  const { book: { economy: e }, change, showNew, terms, game } = useDesk()
  const add = (i: Omit<Item, 'id'>) => { const id = newId(); change({ items: [...e.items, { ...i, id }] }); showNew(id) }
  const blank: Omit<Item, 'id'> = { name: '', description: '', price: 50_000, kind: 'unlock', effect: { key: 'health', value: EFFECTS.health.start } }
  if (sellsNothing(game.template) && !e.items.length) return <p className="max-w-[60ch] text-pretty text-[17px] text-ink-2">{NO_SHOP_LINE}</p>
  return e.items.length ? (
    <>
      <ul className="space-y-2">{e.items.map((i) => <ItemRow key={i.id} item={i} />)}</ul>
      <AddButton full={sellsNothing(game.template) ? NO_SHOP_LINE : e.items.length >= MOST ? `${MOST} items is the most a shop can have.` : null} onClick={() => add(blank)}>Add an item</AddButton>
    </>
  ) : (
    <>
      <Examples>{IDEAS.map((i) => <Example key={i.name} name={i.name} text={describeItem({ ...i, id: 'x' }, terms)} onTake={() => add(i)} />)}</Examples>
      <AddButton onClick={() => add(blank)}>Start with an empty one</AddButton>
    </>
  )
}

/** What a value means, in words. */
function says(key: EffectKey, v: number): string {
  const more = `${Math.round((v - 1) * 100)}%`
  switch (key) {
    case 'damage': return `${more} more damage, for good`
    case 'speed': return `${more} faster, for good`
    case 'health': return `${v} more health, for good`
    case 'lives': return `${v} more ${v === 1 ? 'life' : 'lives'} in the next run`
    case 'score': return `${more} more score in the next run`
    case 'skin': return `Look number ${v}. It changes nothing else`
  }
}
const STEP: Record<EffectKey, number> = { damage: 0.05, speed: 0.05, health: 5, lives: 1, score: 0.05, skin: 1 }
/** The path of a small picture for each effect. */
const DRAWN: Record<EffectKey, string> = {
  damage: 'm14.5 4.5-7 7M12 4.5h2.5V7M5.5 10.5l4 4M7 13l-2.5 2.5',
  speed: 'm11 3.5-6 7.5h4.5L9 16.5l6-7.5h-4.5z',
  health: 'M10 15.5S4 12 4 7.9A3 3 0 0 1 10 6.7a3 3 0 0 1 6 1.2c0 4.1-6 7.6-6 7.6z',
  lives: 'M10 15.5S4 12 4 7.9A3 3 0 0 1 10 6.7a3 3 0 0 1 6 1.2c0 4.1-6 7.6-6 7.6zM10 8.5v3.5M8.25 10.25h3.5',
  score: 'm10 4 1.8 3.8 4.2.5-3.1 2.9.8 4.1-3.7-2-3.7 2 .8-4.1L4 8.3l4.2-.5z',
  skin: 'M10 4a6 6 0 1 0 0 12c1.2 0 1.3-1 .8-1.7-.6-.9 0-1.8 1-1.8h1.7A2.5 2.5 0 0 0 16 10a6 6 0 0 0-6-6zM7 9h.01M9.5 6.8h.01M12.7 8h.01',
}

function ItemRow({ item: i }: { item: Item }) {
  const { book: { economy: e }, change, game, terms, problem, checked } = useDesk()
  const at = `items.${i.id}`
  const key = (i.effect.key in EFFECTS ? i.effect.key : 'damage') as EffectKey
  const fx = EFFECTS[key]
  const patch = (next: Partial<Item>) => change({ items: e.items.map((x) => (x.id === i.id ? strip({ ...x, ...next }) : x)) })
  const inUsd = (n: number) => patch({ usd: n, ...(n > 0 && { price: Math.max(1, Math.round(n / game.price)) }) })
  const remove = () => {
    const without = <T extends { perks: { items: string[] } }>(rows: T[]) => rows.map((r) => ({ ...r, perks: { ...r.perks, items: r.perks.items.filter((x) => x !== i.id) } }))
    change({ items: e.items.filter((x) => x.id !== i.id), tiers: without(e.tiers), groups: without(e.groups) })
  }
  const live = game.live?.shop.find((x) => x.id === i.id), left = live?.left
  /** How many are gone of those that were for sale. Then their number can only get smaller. */
  const gone = live?.stock && typeof left === 'number' ? live.stock - left : 0
  const text = [`${says(key, i.effect.value).replace(/\bNaN\b/g, '...')}.`, ...(i.stock || i.from || i.until || i.tier ? [describeItem({ ...i, stock: i.stock || undefined }, terms).split('. ')[0]!.split(', ').slice(1).join(', ')] : [])].filter(Boolean).join(' ')
  return (
    <Entry id={i.id} at={at} name={i.name} text={text} onRemove={remove} removeLabel="Remove this item"
      mark={<span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-line/70 text-ink-2 dark:bg-line"><svg viewBox="0 0 20 20" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={DRAWN[key]} /></svg></span>}
      aside={<span className="num inline-flex h-9 items-center rounded-full bg-coin-soft px-3.5 font-semibold">{!((i.usd ?? i.price) > 0) ? 'No price yet' : i.usd !== undefined ? usd(i.usd) : <><span className="max-sm:hidden">{coins(i.price)}</span><span className="sm:hidden">{compact(i.price)}</span>&nbsp;{game.symbol}</>}</span>}>
      <div className="space-y-7">
        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
          <TextField label="Name" max={40} value={i.name} onChange={(name) => patch({ name })} error={problem(`${at}.name`)} checked={checked} placeholder="Storm lantern" />
          <TextField label="What players read about it" max={140} value={i.description} onChange={(description) => patch({ description })} error={problem(`${at}.description`)} checked={checked} placeholder="Lights up the whole pier." />
        </div>
        <Choice label="What it does" value={key} options={KEYS.map((k) => ({ id: k, name: EFFECTS[k].label }))} onChange={(k) => patch({ kind: EFFECTS[k].kind, effect: { key: k, value: EFFECTS[k].start } })} />
        <div>
          <p className="num text-sm font-semibold">{says(key, i.effect.value)}</p>
          <Slider aria-label={`How much: ${fx.label}`} aria-valuetext={says(key, i.effect.value)} value={i.effect.value} min={fx.min} max={fx.max} step={STEP[key]} onChange={(value) => patch({ effect: { key, value: Math.round(value * 100) / 100 } })} />
          {problem(`${at}.value`) && <p className="text-[13px] text-down">{problem(`${at}.value`)}</p>}
        </div>
        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
          <Choice label="Price" value={i.usd !== undefined ? 'usd' : 'coin'} options={[{ id: 'coin', name: `In ${game.symbol}` }, { id: 'usd', name: 'In dollars' }]}
            onChange={(k) => (k === 'usd' ? inUsd(Math.min(Math.max(Math.round((i.price || 1) * game.price * 100) / 100, 0.05), 1000)) : patch({ usd: undefined }))}
            hint={i.usd !== undefined ? `Players always pay in ${game.symbol}. How many follows the price of the coin.` : 'The number of coins stays the same.'} />
          {i.usd !== undefined
            ? <NumberField label="How much" before="$" decimals value={i.usd} onChange={inUsd} error={problem(`${at}.usd`)} checked={checked} hint={Number.isFinite(i.usd) ? `${coins(Math.max(1, Math.round(i.usd / game.price)))} ${game.symbol} right now` : 'Enter an amount.'} />
            : <NumberField label="How much" unit={game.symbol} value={i.price} onChange={(price) => patch({ price })} error={problem(`${at}.price`)} checked={checked} hint={worth(i.price, game.price, usd)} />}
        </div>
        <More label="Limits" open={i.stock !== undefined || !!i.from || !!i.until || !!i.tier}>
          <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
            <div>
              {gone > 0 && i.stock !== undefined ? <p className="text-sm font-semibold">How many there are</p> : <Choice label="How many there are" value={i.stock === undefined ? 'all' : 'some'} options={[{ id: 'all', name: 'As many as wanted' }, { id: 'some', name: 'A limited number' }]} onChange={(v) => patch({ stock: v === 'some' ? 100 : undefined })} />}
              {i.stock !== undefined && <Stepper label="How many there are" value={i.stock} min={Math.max(gone, 1)} max={gone ? live!.stock! : 1_000_000} step={gone ? 1 : 10} onChange={(stock) => patch({ stock: Math.max(1, Math.round(stock)) })} className="mt-2 w-full" />}
              {typeof left === 'number' && i.stock !== undefined && <p className="num mt-1.5 text-[13px] text-ink-3">{coins(left)} left to sell.{gone > 0 && ' Some are sold, so there can only be fewer in all.'}</p>}
            </div>
            <Field label="Who can buy it" error={problem(`${at}.tier`)}>
              {(p) => (
                <Select {...p} className={fieldClass(p.className)} value={i.tier ?? ''} onChange={(ev) => patch({ tier: ev.target.value || undefined })}>
                  <option value="">Everyone</option>
                  {i.tier && !e.tiers.some((t) => t.id === i.tier) && <option value={i.tier}>A step that is gone</option>}
                  {e.tiers.slice(1).map((t, n, all) => <option key={t.id} value={t.id}>{t.name || 'No name yet'}{n < all.length - 1 ? ' and above' : ''}</option>)}
                </Select>
              )}
            </Field>
            <TimeField label="For sale from" optional value={i.from} onChange={(from) => patch({ from })} error={problem(`${at}.from`)} checked={checked} hint={i.from ? `Your time, ${zoneName()}.` : 'Empty is right away.'} />
            <TimeField label="For sale until" optional value={i.until} onChange={(until) => patch({ until })} error={problem(`${at}.until`)} checked={checked} hint={i.until ? undefined : 'Empty is for good.'} />
          </div>
        </More>
      </div>
    </Entry>
  )
}

/** A limit that was taken away is gone, not empty. */
const strip = (i: Item): Item => Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined)) as Item
