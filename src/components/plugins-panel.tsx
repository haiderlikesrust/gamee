'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { borrowedNames, pluginState, spotProblems } from '@/app/create/form'
import { Chevron, fieldClass, Row, Select, Switch } from '@/app/create/parts'
import { Button, cx, Field, Pill } from '@/components/ui'
import { coins, usd, useApi } from '@/lib/client'
import { PLUGINS, SPOT_LINES, type PackInfo, type PluginId, type PluginMode, type Plugins, type PluginState, type PublicConfig, type Spot } from '@/lib/types'

// The plugin list, the same in the create flow and in the creator tools.
// A plugin that is present in `value` is on. The server checks everything again.

const PACKS_PATH = '/api/packs'
const MAX_SPOTS = 3

const LABEL: Record<PluginMode, string> = { off: 'Not available', demo: 'Demo', link: 'Official site', live: 'Live' }
/** What the mode of this site means for players, as a second sentence. */
const MEANS: Record<PluginId, Record<Exclude<PluginMode, 'off'>, string>> = {
  'collector-crypt': {
    demo: 'This site is a demo, so players use play money and get invented cards.',
    link: 'Players buy on the official site, which opens in a new tab.',
    live: 'Players pay in USDC from their own wallet and see their card right here.',
  },
  jupiter: {
    demo: 'This site is a demo, so players can swap play money with or without this switch.',
    link: 'Players approve the swap in their own wallet.',
    live: 'Players approve the swap in their own wallet. Without it, only players who already have USDC can open a pack.',
  },
}

const PLACES: Record<Spot['place'], { label: string; hint: string }> = {
  menu: { label: 'In the menu', hint: 'Works right away.' },
  shop: { label: 'In the shop', hint: 'Next to what you sell. Works right away.' },
  world: { label: 'In the world', hint: 'The AI has to build it in, which costs budget. Until then it is in the shop.' },
}
const PLACE_IDS = Object.keys(PLACES) as Spot['place'][]

/** Both have 6 decimals, so coins() prints USDC base units too. Empty when only the official site knows the price. */
const price = (pack: PackInfo) => (pack.usdc === '0' ? '' : `${coins(pack.usdc)} USDC`)
const dollars = (n: number) => (Number.isInteger(n) ? `$${coins(n)}` : usd(n))
const percent = (chance: number) => `${Number((chance * 100).toFixed(chance < 0.01 ? 2 : 1))}%`

export function PluginsPanel({ value, onChange, config, words, refused, onAskAi }: {
  value: Plugins
  onChange: (next: Plugins) => void
  config: PublicConfig | undefined
  /** The name, ticker and description of the game. Card packs are refused when they use somebody else's brand. */
  words: string[]
  /** Why the server said no, in its own words. */
  refused?: string | null
  /** Hands a spot in the world to the AI. Only where a game exists already. */
  onAskAi?: (spot: Spot) => void
}) {
  const packs = pluginState(config, 'collector-crypt')
  const swap = pluginState(config, 'jupiter')
  const list = useApi<{ packs: PackInfo[] }>(packs && packs.mode !== 'off' ? PACKS_PATH : null)
  const on = value['collector-crypt']
  // Switching off by mistake must not throw the wording away.
  const kept = useRef(on)
  if (on) kept.current = on
  const [open, setOpen] = useState<string | null>(() => Object.keys(spotProblems(value))[0]?.split('.')[1] ?? null)

  const setSpots = (spots: Spot[]) => onChange({ ...value, 'collector-crypt': { spots } })
  const newSpot = (spots: Spot[]): Spot => {
    const free = <T,>(all: T[], used: T[]) => all.find((x) => !used.includes(x)) ?? all[0]
    return {
      id: free(Array.from({ length: MAX_SPOTS }, (_, i) => `pack-${i + 1}`), spots.map((s) => s.id))!,
      pack: free(list.data?.packs.map((p) => p.id) ?? [], spots.map((s) => s.pack)) ?? '',
      place: free(PLACE_IDS, spots.map((s) => s.place))!,
      title: 'Card packs', line: SPOT_LINES[0],
    }
  }
  const togglePacks = (yes: boolean) => {
    if (yes) return onChange({ ...value, 'collector-crypt': kept.current ?? { spots: [newSpot([])] } })
    // Nothing is left to swap for.
    const { 'collector-crypt': _packs, jupiter: _swap, ...rest } = value
    onChange(rest)
  }
  const toggleSwap = (yes: boolean) => {
    const { jupiter: _swap, ...rest } = value
    onChange(yes ? { ...rest, jupiter: {} } : rest)
  }

  // Switched on before the packs were loaded: the first pack is filled in as soon as it is known.
  useEffect(() => {
    const first = list.data?.packs[0]?.id
    if (first && on?.spots.some((s) => !s.pack)) setSpots(on.spots.map((s) => (s.pack ? s : { ...s, pack: first })))
  })

  // The button that asked the server is further down, so on a phone the answer would be off the screen.
  const reason = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (refused) reason.current?.scrollIntoView({ block: 'center' }) }, [refused])

  const names = borrowedNames(...words)
  return (
    <div className="space-y-7">
      <Plugin id="collector-crypt" state={packs} on={!!on} onToggle={togglePacks}>
        {refused
          ? <p ref={reason} role="alert" tabIndex={-1} data-problem="" className="mt-4 rounded-[18px] bg-down-soft px-4 py-3 text-[15px] text-down outline-offset-2">{refused}</p>
          : on && packs?.mode !== 'off' && names.length > 0 && (
            <p role="note" className="mt-4 rounded-[18px] bg-sunken px-4 py-3 text-[15px] text-ink-2 dark:bg-line/50">
              <b className="font-semibold text-ink">{names.map((n) => `“${n}”`).join(' and ')} {names.length > 1 ? 'belong' : 'belongs'} to someone else.</b> Card packs are refused for a game with somebody else&apos;s brand in its name, ticker or description.
            </p>
          )}
        {on && packs && packs.mode !== 'off' && (
          <div className="mt-4">
            {list.error && !list.data ? (
              <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px] text-down">The packs did not load. {list.error.message}<Button size="sm" className="h-10!" onClick={() => void list.refresh()}>Try again</Button></p>
            ) : (
              <Spots spots={on.spots} packs={list.data?.packs} demo={packs.mode === 'demo'} open={open} onOpen={setOpen} onChange={setSpots} onAskAi={onAskAi}
                onAdd={() => { const spot = newSpot(on.spots); setSpots([...on.spots, spot]); setOpen(spot.id) }} />
            )}
            <p className="mt-5 max-w-[68ch] text-[13px] text-ink-3">
              Packs cost USDC, never your coin, and nobody may need one to finish your game. The money goes to Collector Crypt. You and Coinop get no share of it.
              Players must be 18 or older, some countries are left out, and every player has a daily limit.
            </p>
          </div>
        )}
      </Plugin>
      <Plugin id="jupiter" state={swap} on={!!value.jupiter} onToggle={toggleSwap} needs={on ? null : 'Switch on card packs first.'} />
    </div>
  )
}

function Plugin({ id, state, on, onToggle, needs, children }: { id: PluginId; state: PluginState | null; on: boolean; onToggle: (on: boolean) => void; /** What has to happen before this one is of any use. */ needs?: string | null; children?: ReactNode }) {
  const key = useId()
  const off = state?.mode === 'off'
  // One that is on can always be switched off again.
  const locked = !on && (!state || off || !!needs)
  return (
    <section aria-labelledby={key}>
      <label className={cx('flex items-start gap-4', locked ? 'cursor-default' : 'cursor-pointer')}>
        <span className="min-w-0 flex-1">
          <span className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1">
            <span id={key} className={cx('text-[17px] font-semibold', off && 'text-ink-2')}>{PLUGINS[id].name}</span>
            {state && <Pill tone={state.mode === 'live' ? 'up' : 'plain'} className="h-6! px-2.5!">{LABEL[state.mode]}</Pill>}
          </span>
          <span id={`${key}-about`} className="mt-1 block max-w-[62ch] text-[15px] text-ink-2">
            {PLUGINS[id].blurb} {!state ? null : state.mode === 'off' ? state.why : needs ?? MEANS[id][state.mode]}
          </span>
        </span>
        <Switch checked={on} disabled={locked} aria-labelledby={key} aria-describedby={`${key}-about`} onChange={(e) => onToggle(e.target.checked)} />
      </label>
      {children}
    </section>
  )
}

// ---- Pack spots -------------------------------------------------------------

function Spots({ spots, packs, demo, open, onOpen, onChange, onAdd, onAskAi }: {
  spots: Spot[]; packs: PackInfo[] | undefined; demo: boolean; open: string | null; onOpen: (id: string | null) => void
  onChange: (next: Spot[]) => void; onAdd: () => void; onAskAi?: (spot: Spot) => void
}) {
  const problems = spotProblems({ 'collector-crypt': { spots } })
  const patch = (id: string, next: Partial<Spot>) => onChange(spots.map((s) => (s.id === id ? { ...s, ...next } : s)))
  return (
    <>
      <ul aria-label="Pack spots">
        {spots.map((s) => {
          const at = `plugins.${s.id}`
          const pack = packs?.find((p) => p.id === s.pack)
          const gone = packs && s.pack && !pack ? 'This pack cannot be picked right now. Choose another one.' : undefined
          return (
            <Row key={s.id} title={s.title || 'No title yet'} detail={[PLACES[s.place].label, pack?.name].filter(Boolean).join(', ')} amount={pack ? price(pack) : ''} under=""
              open={open === s.id} onToggle={() => onOpen(open === s.id ? null : s.id)} bad={!!gone || Object.keys(problems).some((k) => k.startsWith(`${at}.`))}>
              <div className="sm:col-span-3">
                <Field label="Title" hint={`${s.title.length} of 24. Only what this place is called. No brands, prices or promises.`} error={problems[`${at}.title`]}>
                  {(p) => <input {...p} className={fieldClass(p.className)} maxLength={24} autoComplete="off" value={s.title} onChange={(e) => patch(s.id, { title: e.target.value })} />}
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Where" hint={PLACES[s.place].hint}>
                  {(p) => (
                    <Select {...p} className={fieldClass(p.className)} value={s.place} onChange={(e) => patch(s.id, { place: e.target.value as Spot['place'] })}>
                      {PLACE_IDS.map((id) => <option key={id} value={id}>{PLACES[id].label}</option>)}
                    </Select>
                  )}
                </Field>
              </div>
              <div className="sm:col-span-6">
                <Field label="Line under the title" error={problems[`${at}.line`]}>
                  {(p) => (
                    <Select {...p} className={fieldClass(p.className)} value={problems[`${at}.line`] ? '?' : s.line} onChange={(e) => patch(s.id, { line: e.target.value })}>
                      {problems[`${at}.line`] && <option value="?" disabled>Pick one</option>}
                      <option value="">No line</option>
                      {SPOT_LINES.map((line) => <option key={line} value={line}>{line}</option>)}
                    </Select>
                  )}
                </Field>
              </div>
              <div className="sm:col-span-6">
                <Field label="Pack" error={gone ?? problems[`${at}.pack`]}>
                  {(p) => (
                    <Select {...p} className={fieldClass(p.className)} value={pack ? s.pack : ''} disabled={!packs} onChange={(e) => patch(s.id, { pack: e.target.value })}>
                      {!pack && <option value="" disabled>{packs ? 'Pick one' : 'Loading the packs'}</option>}
                      {packs?.map((x) => <option key={x.id} value={x.id}>{[x.name, price(x)].filter(Boolean).join(', ')}</option>)}
                    </Select>
                  )}
                </Field>
                {pack && <Odds pack={pack} demo={demo} />}
              </div>
              {/* The last one goes away with the switch above. */}
              {(spots.length > 1 || (s.place === 'world' && onAskAi)) && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 sm:col-span-6">
                  {s.place === 'world' && onAskAi && <Button size="sm" className="h-10!" onClick={() => onAskAi(s)}>Ask the AI to place it</Button>}
                  {spots.length > 1 && <Button size="sm" tone="ghost" className="-ml-3.5 h-10!" onClick={() => { onChange(spots.filter((x) => x.id !== s.id)); onOpen(null) }}>Remove this spot</Button>}
                </div>
              )}
            </Row>
          )
        })}
      </ul>
      {spots.length < MAX_SPOTS && <Button className="mt-3" disabled={!packs} onClick={onAdd}>Add a spot</Button>}
    </>
  )
}

/** Players see the same numbers before they pay. */
function Odds({ pack, demo }: { pack: PackInfo; demo: boolean }) {
  if (!pack.odds.length) return <p className="mt-1.5 text-[13px] text-ink-3">The official site shows the current price and odds. A card can be worth less than the pack.</p>
  return (
    <div className="mt-3 rounded-[18px] bg-sunken px-4 py-3.5 dark:bg-line/50">
      <dl className="num grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        {pack.odds.map((o) => (
          <div key={o.tier} className="min-w-0">
            <dt className="truncate text-[13px] text-ink-2">{o.tier}</dt>
            <dd className="font-semibold">{percent(o.chance)}<span className="block text-[13px] font-normal text-ink-2">{dollars(o.from)} to {dollars(o.to)}</span></dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[13px] text-ink-3">{demo ? 'Invented odds for the demo.' : 'Chance per pack, and what such a card is worth. Collector Crypt sets both and can change them.'} A card can be worth less than the pack.</p>
    </div>
  )
}
