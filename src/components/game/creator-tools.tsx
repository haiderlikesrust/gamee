'use client'

import { useRef, useState, type ReactNode } from 'react'
import { spotProblems } from '@/app/create/form'
import { PluginsPanel } from '@/components/plugins-panel'
import { Button, Card, cx, Field, Tabs, useToast } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { api, ApiFailure, coins, errorText, usd, useConfig } from '@/lib/client'
import { EFFECTS, economySchema, UNLOCKS, type Economy, type EffectKey, type GameDetail, type Item, type Plugins, type Spot, type Tier } from '@/lib/types'
import { SectionHead } from './bits'
import { DownIcon } from './icons'
import { perksOf } from './players-section'

type Tab = 'ask' | 'items' | 'tiers' | 'rewards' | 'plugins'

/** Only rendered for the wallet that launched the game. The server checks that again on every save. */
export function CreatorTools({ game, onChanged }: { game: GameDetail; onChanged: () => void }) {
  const [tab, setTab] = useState<Tab>('ask')
  const [text, setText] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const askToPlace = (spot: Spot) => {
    setText(`Place the pack spot "${spot.id}" (${spot.title}) in the world, somewhere players walk past but away from the path to the goal.`)
    setTab('ask')
    // The field is hidden until the tab has changed.
    requestAnimationFrame(() => box.current?.focus())
  }
  const part = tab === 'ask' || tab === 'plugins' ? null : tab
  return (
    <section aria-label="Creator tools">
      <SectionHead title="Your controls">Only you see this.</SectionHead>
      <Card>
        <div className="max-w-xl">
          <Tabs label="Creator tools" value={tab} onChange={setTab} options={[{ id: 'ask', label: 'Ask the AI' }, { id: 'items', label: 'Shop' }, { id: 'tiers', label: 'Tiers' }, { id: 'rewards', label: 'Rewards' }, { id: 'plugins', label: 'Plugins' }]} />
        </div>
        <div className="mt-6">
          {/* All stay mounted so switching tabs never throws away what was typed. */}
          <div hidden={tab !== 'ask'}><AskForChange game={game} text={text} setText={setText} box={box} onChanged={onChanged} /></div>
          <div hidden={part === null}><EconomyEditor game={game} part={part} onChanged={onChanged} /></div>
          <div hidden={tab !== 'plugins'}><PluginEditor game={game} onAskAi={askToPlace} onChanged={onChanged} /></div>
        </div>
      </Card>
    </section>
  )
}

// ---- Ask for a change -------------------------------------------------------

const MIN_USD = 0.5

function AskForChange({ game, text, setText, box, onChanged }: { game: GameDetail; text: string; setText: (v: string) => void; box: React.RefObject<HTMLTextAreaElement | null>; onChanged: () => void }) {
  const toast = useToast()
  const { signIn } = useWallet()
  const ready = Math.max(0, Math.floor(game.budget.availableUsd * 100) / 100)
  const [limit, setLimit] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const typed = limit === '' ? Math.min(2, ready) : Number(limit)
  const enough = ready >= MIN_USD

  const send = async () => {
    if (text.trim().length < 8) return setError('Describe the change in a sentence or two.')
    if (!Number.isFinite(typed) || typed < MIN_USD || typed > ready) return setError(`Set a limit between ${usd(MIN_USD)} and ${usd(ready)}.`)
    setBusy(true)
    setError(null)
    try {
      await signIn()
      await api(`/api/games/${game.slug}/requests`, { body: { instructions: text.trim(), budgetUsd: typed } })
      setText('')
      toast('The AI has your request. Follow it under The build.', 'good')
      onChanged()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]" onSubmit={(e) => { e.preventDefault(); void send() }}>
      <Field label="What should change?" error={error} hint="One change at a time works best. It is tested before players get it.">
        {(p) => <textarea {...p} ref={box} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className={cx(p.className, 'min-h-36 resize-y py-3')} placeholder="Make the second boss slower but let it throw rocks" />}
      </Field>
      <div className="flex flex-col gap-5">
        <Field label="Spend at most" hint={`This game has ${usd(ready)} ready. What is not used stays in the game.`}>
          {(p) => (
            <div className="relative">
              <span aria-hidden className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-2">$</span>
              <input {...p} inputMode="decimal" disabled={!enough} value={limit === '' ? typed.toFixed(2) : limit} onChange={(e) => setLimit(e.target.value.replace(/[^\d.]/g, ''))} className={cx(p.className, 'num h-12 pl-8')} />
            </div>
          )}
        </Field>
        <Button type="submit" tone="ink" busy={busy} disabled={!enough}>Ask the AI</Button>
        {!enough && <p className="text-[13px] text-ink-2">A change needs at least {usd(MIN_USD)}. Trading fees fill the budget.</p>}
      </div>
    </form>
  )
}

// ---- Items, tiers and rewards -------------------------------------------------

type Part = 'items' | 'tiers' | 'rewards'

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'new'
function freeId(base: string, taken: string[]) {
  let id = slugify(base)
  for (let n = 2; taken.includes(id); n++) id = `${slugify(base)}-${n}`
  return id
}

const isEffect = (key: string): key is EffectKey => Object.hasOwn(EFFECTS, key)

/** The fields a person can get wrong, by the names used in the form. */
const FIELDS: Record<string, string> = {
  name: 'name', price: 'price', value: 'strength', minHold: 'coins to hold', scoreMultiplier: 'score multiplier', extraLives: 'extra lives', discount: 'item discount',
  dailyTreasuryPercent: 'share of the treasury', winners: 'number of winners', minHoldToWin: 'coins to win',
}

/** The first thing that is empty or out of range, as a sentence that names the row. The server checks the rest. */
function problemIn(e: Economy): string | null {
  const issue = economySchema.safeParse(e).error?.issues[0]
  if (!issue) return null
  const [group, index] = issue.path
  const field = FIELDS[String(issue.path.at(-1))]
  if (issue.code === 'custom' || !field) return `${issue.message}.`
  const row = group === 'rewards' ? 'Rewards' : (typeof index === 'number' && (group === 'items' ? e.items : e.tiers)[index]?.name) || (group === 'items' ? 'An item' : 'A tier')
  if (issue.code === 'too_small') return field === 'name' ? `${row} needs a name.` : `${row}: the ${field} must be ${issue.inclusive ? 'at least' : 'more than'} ${coins(Number(issue.minimum))}.`
  if (issue.code === 'too_big') return `${row}: the ${field} must be at most ${coins(Number(issue.maximum))}.`
  const typed = issue.path.reduce<unknown>((x, key) => (x as Record<PropertyKey, unknown>)[key], e)
  return Number.isNaN(typed) ? `${row}: fill in the ${field}.` : `${row}: the ${field} must be a whole number.`
}

function EconomyEditor({ game, part, onChanged }: { game: GameDetail; part: Part | null; onChanged: () => void }) {
  const toast = useToast()
  const { signIn } = useWallet()
  // Polling keeps replacing `game`, so edits live in their own copy until they are saved.
  const [draft, setDraft] = useState<Economy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const eco = draft ?? game.economy
  const change = (next: Partial<Economy>) => { setError(null); setDraft({ ...eco, ...next }) }

  const save = async () => {
    const wrong = problemIn(eco)
    if (wrong) return setError(wrong)
    setBusy(true)
    setError(null)
    try {
      await signIn()
      await api(`/api/games/${game.slug}/economy`, { method: 'PATCH', body: eco })
      toast('Saved. Players get it the next time they load the game.', 'good')
      onChanged()
      setDraft(null)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      {part === 'items' && <Items eco={eco} change={change} symbol={game.symbol} />}
      {part === 'tiers' && <Tiers eco={eco} change={change} symbol={game.symbol} />}
      {part === 'rewards' && <RewardsForm eco={eco} change={change} game={game} />}
      {error && <p role="alert" className="mt-5 text-[15px] text-down">{error}</p>}
      <div className="mt-6 flex items-center gap-2">
        <Button tone="ink" disabled={!draft} busy={busy} onClick={save}>Save changes</Button>
        {draft && !busy && <Button tone="ghost" onClick={() => { setDraft(null); setError(null) }}>Undo</Button>}
      </div>
    </div>
  )
}

// ---- Plugins ------------------------------------------------------------------

/** The server looked at the plugins and said no. Any other error is about the request. */
const REFUSED = ['brand', 'wording', 'no_plugin', 'no_pack']

function PluginEditor({ game, onAskAi, onChanged }: { game: GameDetail; onAskAi: (spot: Spot) => void; onChanged: () => void }) {
  const toast = useToast()
  const { signIn } = useWallet()
  const { data: config } = useConfig()
  // Like the shop: polling replaces `game`, so edits live in their own copy until they are saved.
  const [draft, setDraft] = useState<Plugins | null>(null)
  const [error, setError] = useState<{ text: string; refused: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const value = draft ?? game.plugins ?? {}
  const saved = game.plugins?.['collector-crypt']?.spots

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await signIn()
      await api(`/api/games/${game.slug}/plugins`, { method: 'PUT', body: value })
      toast('Saved. Players get it the next time they load the game.', 'good')
      onChanged()
      setDraft(null)
    } catch (e) {
      setError({ text: errorText(e), refused: e instanceof ApiFailure && REFUSED.includes(e.code ?? '') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PluginsPanel value={value} config={config} words={[game.name, game.symbol, game.description]} refused={error?.refused ? error.text : null}
        // The AI only knows spots that are saved.
        onAskAi={(spot) => (saved?.some((s) => s.id === spot.id && s.place === 'world') ? onAskAi(spot) : toast('Save this spot first. Then ask the AI to place it.'))}
        onChange={(next) => { setError(null); setDraft(next) }} />
      {error && !error.refused && <p role="alert" className="mt-5 text-[15px] text-down">{error.text}</p>}
      <div className="mt-7 flex items-center gap-2">
        <Button tone="ink" disabled={!draft || Object.keys(spotProblems(value)).length > 0} busy={busy} onClick={save}>Save changes</Button>
        {draft && !busy && <Button tone="ghost" onClick={() => { setDraft(null); setError(null) }}>Undo</Button>}
      </div>
    </div>
  )
}

function Fold({ title, note, open, children }: { title: string; note: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group rounded-[20px] bg-sunken dark:bg-line/40">
      <summary className="flex min-h-14 list-none items-center gap-4 rounded-[20px] px-5 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 truncate font-semibold">{title}</span>
        <span className="num truncate text-[13px] text-ink-2">{note}</span>
        <DownIcon className="size-5 shrink-0 text-ink-2 transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid gap-4 px-5 pb-5 pt-1 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </details>
  )
}

const box = '!bg-surface dark:!bg-bg'
function TextIn({ label, hint, value, max, onChange, className }: { label: string; hint?: string; value: string; max: number; onChange: (v: string) => void; className?: string }) {
  return <div className={className}><Field label={label} hint={hint}>{(p) => <input {...p} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} className={cx(p.className, box, 'h-11')} />}</Field></div>
}
function NumberIn({ label, hint, value, onChange, step = 1, min = 0, max, disabled }: { label: string; hint?: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; disabled?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      {(p) => <input {...p} type="number" step={step} min={min} max={max} disabled={disabled} value={Number.isNaN(value) ? '' : value} onChange={(e) => onChange(e.target.valueAsNumber)} className={cx(p.className, box, 'num h-11 [appearance:textfield] disabled:opacity-60 [&::-webkit-inner-spin-button]:appearance-none')} />}
    </Field>
  )
}

const effectOf = (key: EffectKey): Pick<Item, 'kind' | 'effect'> => ({ kind: EFFECTS[key].kind, effect: { key, value: EFFECTS[key].start } })
const KEPT: Record<Item['kind'], string> = { unlock: 'Bought once, kept for good.', consumable: 'Used up in one run, can be bought again.', cosmetic: 'Bought once, kept for good. No advantage.' }

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 font-semibold">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-5 accent-(--ink)" />
      {label}
    </label>
  )
}

function Items({ eco, change, symbol }: { eco: Economy; change: (e: Partial<Economy>) => void; symbol: string }) {
  const [added, setAdded] = useState<string | null>(null)
  const set = (i: number, next: Partial<Item>) => change({ items: eco.items.map((x, n) => (n === i ? { ...x, ...next } : x)) })
  const add = () => {
    const id = freeId('new item', eco.items.map((x) => x.id))
    setAdded(id)
    change({ items: [...eco.items, { id, name: 'New item', description: '', price: 1000, ...effectOf('damage') }] })
  }
  return (
    <div className="space-y-2">
      <p className="mb-4 max-w-[70ch] text-[15px] text-ink-2">Prices are whole coins and go to the game treasury. Players see a change the next time they load the game.</p>
      {eco.items.map((it, i) => (
        <Fold key={it.id} title={it.name || 'No name'} note={`${coins(it.price || 0)} ${symbol}`} open={it.id === added}>
          <TextIn label="Name" max={40} value={it.name} onChange={(name) => set(i, { name })} />
          <NumberIn label={`Price in ${symbol}`} min={1} value={it.price} onChange={(price) => set(i, { price })} />
          <TextIn label="Description" max={140} value={it.description} onChange={(description) => set(i, { description })} className="sm:col-span-2" />
          <div className="sm:col-span-2">
            <Field label="What it does" hint={isEffect(it.effect.key) ? KEPT[EFFECTS[it.effect.key].kind] : undefined}>
              {(p) => (
                <select {...p} value={isEffect(it.effect.key) ? it.effect.key : ''} onChange={(e) => set(i, effectOf(e.target.value as EffectKey))} className={cx(p.className, box, 'h-11')}>
                  {!isEffect(it.effect.key) && <option value="" disabled>Choose one</option>}
                  {Object.entries(EFFECTS).map(([key, fx]) => <option key={key} value={key}>{fx.label}</option>)}
                </select>
              )}
            </Field>
          </div>
          {isEffect(it.effect.key) && <Strength of={it.effect.key} value={it.effect.value} onChange={(value) => set(i, { effect: { ...it.effect, value } })} />}
          <div className="flex items-end"><Button tone="danger" onClick={() => change({ items: eco.items.filter((_, n) => n !== i) })}>Remove item</Button></div>
        </Fold>
      ))}
      {eco.items.length < 12 && <Button className="mt-2" onClick={add}>Add an item</Button>}
    </div>
  )
}

function Strength({ of, value, onChange }: { of: EffectKey; value: number; onChange: (v: number) => void }) {
  const fx = EFFECTS[of]
  return <NumberIn label="Strength" hint={`${fx.hint}. From ${fx.min} to ${fx.max}.`} step={Number.isInteger(fx.max) ? 1 : 0.05} min={fx.min} max={fx.max} value={value} onChange={onChange} />
}

function Tiers({ eco, change, symbol }: { eco: Economy; change: (e: Partial<Economy>) => void; symbol: string }) {
  const [added, setAdded] = useState<string | null>(null)
  const set = (i: number, next: Partial<Tier>) => change({ tiers: eco.tiers.map((x, n) => (n === i ? { ...x, ...next } : x)) })
  const perks = (i: number, next: Partial<Tier['perks']>) => set(i, { perks: { ...eco.tiers[i]!.perks, ...next } })
  const add = () => {
    const last = eco.tiers.at(-1)!
    const id = freeId('new tier', eco.tiers.map((x) => x.id))
    setAdded(id)
    change({ tiers: [...eco.tiers, { id, name: 'New tier', minHold: Math.max(10_000, last.minHold * 2), perks: { ...last.perks, unlocks: [] } }] })
  }
  return (
    <div className="space-y-2">
      <p className="mb-4 max-w-[70ch] text-[15px] text-ink-2">Players get a tier by holding {symbol}. Nothing is locked or spent. The first tier is always open to everyone.</p>
      {eco.tiers.map((t, i) => (
        <Fold key={t.id} title={t.name || 'No name'} note={i === 0 ? 'Everyone' : `${coins(t.minHold || 0)} ${symbol}`} open={t.id === added}>
          <TextIn label="Name" max={24} value={t.name} onChange={(name) => set(i, { name })} />
          <NumberIn label={`Hold at least, ${symbol}`} value={t.minHold} disabled={i === 0} onChange={(minHold) => set(i, { minHold })} />
          <NumberIn label="Score times" step={0.05} min={1} max={3} value={t.perks.scoreMultiplier} onChange={(scoreMultiplier) => perks(i, { scoreMultiplier })} />
          <NumberIn label="Extra lives" max={5} value={t.perks.extraLives} onChange={(extraLives) => perks(i, { extraLives })} />
          <NumberIn label="Item discount, %" max={90} value={t.perks.discount} onChange={(discount) => perks(i, { discount })} />
          <Unlocks value={t.perks.unlocks} onChange={(unlocks) => perks(i, { unlocks })} />
          {i > 0 && <div className="flex items-end"><Button tone="danger" onClick={() => change({ tiers: eco.tiers.filter((_, n) => n !== i) })}>Remove tier</Button></div>}
          <p className="self-end text-[13px] text-ink-3 sm:col-span-2 lg:col-span-4">Players see: {perksOf(t).join(', ') || 'the full game'}</p>
        </Fold>
      ))}
      {eco.tiers.length < 6 && <Button className="mt-2" onClick={add}>Add a tier</Button>}
    </div>
  )
}

function Unlocks({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold">Also unlocks</legend>
      {Object.entries(UNLOCKS).map(([key, name]) => (
        <Check key={key} label={name} checked={value.includes(key)} onChange={(on) => onChange(on ? [...value, key] : value.filter((x) => x !== key))} />
      ))}
    </fieldset>
  )
}

function RewardsForm({ eco, change, game }: { eco: Economy; change: (e: Partial<Economy>) => void; game: GameDetail }) {
  const r = eco.rewards
  const set = (next: Partial<Economy['rewards']>) => change({ rewards: { ...r, ...next } })
  const pot = (game.treasury.usd * (r.dailyTreasuryPercent || 0)) / 100
  return (
    <div>
      <Check label="Pay the best players every day" checked={r.enabled} onChange={(enabled) => set({ enabled })} />
      <p className="num mt-1 text-[15px] text-ink-2">{r.enabled ? `At today's treasury that is about ${usd(pot)}, shared by up to ${r.winners || 0} players.` : 'Scores are still kept, nobody is paid.'}</p>
      <div className={cx('mt-5 grid gap-4 rounded-[20px] bg-sunken p-5 sm:grid-cols-3 dark:bg-line/40', !r.enabled && 'opacity-50')}>
        <NumberIn label="Share of the treasury, %" step={0.5} max={10} disabled={!r.enabled} value={r.dailyTreasuryPercent} onChange={(dailyTreasuryPercent) => set({ dailyTreasuryPercent })} />
        <NumberIn label="Winners" min={1} max={50} disabled={!r.enabled} value={r.winners} onChange={(winners) => set({ winners })} />
        <NumberIn label={`Must hold, ${game.symbol}`} disabled={!r.enabled} value={r.minHoldToWin} onChange={(minHoldToWin) => set({ minHoldToWin })} hint="Makes it costly to win with many empty wallets." />
      </div>
    </div>
  )
}
