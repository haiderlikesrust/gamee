'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, errorText, gamePath } from '@/lib/client'
import { addressesIn, EVERYTHING, flip, LONGEST, LOOK_COOKIE, MARKS, PAGE, readChoice, readLook, SORTS, writeChoice, type Choice, type Found, type Limit, type Look, type Mark, type Sort } from '@/lib/explore'
import type { Starter } from '@/lib/server/starters'
import { TEMPLATES, type TemplateId } from '@/lib/types'
import { GameCard, GameCardSkeleton, Nothing } from '../game-card'
import { DownIcon, PicturesIcon, RowsIcon, SearchIcon } from '../game/icons'
import { StartGrid } from '../home/start-games'
import { Button, cx, Spinner, Tabs, useToast } from '../ui'
import { Rows } from './rows'
import { forget, useCoins } from './use-coins'

const GRID = 'grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 min-[87.5rem]:grid-cols-4'
const number = (n: number) => n.toLocaleString('en-US')
const coinsText = (n: number) => `${number(n)} ${n === 1 ? 'coin' : 'coins'}`

/** Every coin of the site. What somebody picks stands in the address of the page, so it can be passed on and gone back to. */
export function Explore({ initial, look: remembered, payouts, starts }: { initial: { key: string; found: Found }; look: Look; /** Whether treasuries pay players at all. Without it there is nothing to sort and to filter by. */ payouts: boolean; /** What stands here before the first coin. */ starts: Starter[] }) {
  const params = useSearchParams()
  const choice = useMemo(() => readChoice((name) => params.get(name)), [params])
  const key = writeChoice(choice)
  const [chosen, setChosen] = useState(remembered)
  const look = readLook(params.get('look')) ?? chosen
  const box = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLHeadingElement>(null)
  const { found, from, error, stale, moved, adding, more, reload } = useCoins(key, initial, box)
  const toast = useToast()

  const show = (choice: Choice, look: Look | null, step: 'push' | 'replace') => {
    const query = [writeChoice(choice), look && `look=${look}`].filter(Boolean).join('&')
    history[step === 'push' ? 'pushState' : 'replaceState'](null, '', `/explore${query && `?${query}`}`)
  }
  const go = (next: Partial<Choice>, step: 'push' | 'replace' = 'push') => {
    const to = { ...choice, ...next }, toKey = writeChoice(to)
    // Pressing the one that is on already means: again, with the order of now.
    if (toKey === key) return void reload()
    forget(toKey)
    show(to, readLook(params.get('look')), step)
  }
  const change = (next: Look) => {
    setChosen(next)
    document.cookie = `${LOOK_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`
    show(choice, next, 'replace')
  }
  /** For buttons that are gone once they were pressed. Whoever uses the keyboard goes on at the number of coins, right above the list. */
  const settle = () => head.current?.focus({ preventScroll: true })
  const clear = () => { go({ ...EVERYTHING, sort: choice.sort }); settle() }

  const next = async (key: boolean) => {
    try {
      const { first, last } = await more()
      // With a key the way goes on at the first new coin, and so it does when the button is gone after the last page.
      if (first && (last || key)) requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-mint="${first}"] a`)?.focus({ preventScroll: !key }))
    } catch (e) {
      toast(errorText(e), 'bad')
    }
  }

  const counts = found?.counts
  const games = found?.games ?? []
  const narrowed = !!choice.q || !!choice.kind || choice.is.length > 0
  const sorts = SORTS.filter((s) => payouts || s.id !== 'earn').map((s) => ({ ...s }))
  const sortName = SORTS.find((s) => s.id === choice.sort)!.label
  /** Nobody has launched anything yet, so there is nothing to search or to sort. */
  const empty = !!counts && counts.all === 0

  return (
    <>
      <div className="flex flex-col gap-x-12 gap-y-5 md:flex-row md:items-end md:justify-between">
        <h1 className="text-[44px] leading-none tracking-[-0.03em] sm:text-6xl">Explore</h1>
        {!empty && <Search choice={choice} onFind={(q, step) => go({ q }, step)} />}
      </div>

      {!empty && (
        <div className="mt-6 space-y-3 sm:mt-8">
          <div className="flex items-center justify-between gap-3">
            <div className="max-lg:hidden"><Tabs label="Sort coins" value={choice.sort} onChange={(sort) => go({ sort })} options={sorts} /></div>
            <Pick label="Sort coins" value={choice.sort} onChange={(sort) => go({ sort: sort as Sort })} className="min-w-0 max-lg:flex max-sm:flex-1 lg:hidden">
              {sorts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Pick>
            <LookSwitch look={look} onChange={change} />
          </div>
          <div role="group" aria-label="Only some coins" className="swipe -mx-5 items-center gap-2 scroll-px-5 px-5 py-1 sm:-mx-8 sm:scroll-px-8 sm:px-8 lg:mx-0 lg:flex-wrap lg:px-0">
            <Pick label="Kind of game" value={choice.kind ?? ''} onChange={(kind) => go({ kind: (kind || null) as TemplateId | null })} on={!!choice.kind} className="shrink-0">
              <option value="">All kinds of games</option>
              {(counts?.kinds ?? []).filter((k) => k.id in TEMPLATES).sort((a, b) => TEMPLATES[a.id].name.localeCompare(TEMPLATES[b.id].name)).map((k) => <option key={k.id} value={k.id}>{TEMPLATES[k.id].name} ({number(k.n)})</option>)}
            </Pick>
            {MARKS.filter((m) => payouts || (m.id !== 'earn' && m.id !== 'event')).map((m) => {
              const on = choice.is.includes(m.id)
              return (
                <button key={m.id} type="button" aria-pressed={on} onClick={() => go({ is: flip(choice.is, m.id) })}
                  className={cx('num flex h-11 shrink-0 items-center gap-2 rounded-[16px] px-4 text-sm font-semibold transition duration-200 ease-soft active:scale-[0.98]', on ? 'bg-ink text-bg' : 'bg-surface text-ink hover:bg-sunken dark:hover:bg-line/60')}>
                  {m.label}{counts && !on && <span className="font-normal text-ink-3">{number(counts.marks[m.id])}</span>}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* The line keeps its height, so nothing moves when it has more to say. */}
      {!empty && (
        <div className="mb-5 mt-6 flex min-h-10 flex-wrap items-center justify-between gap-x-6">
          <h2 ref={head} tabIndex={-1} className="font-sans text-[17px] font-normal tracking-normal text-ink-2 outline-none">
            {found && !error ? <span className={cx('num transition-opacity', stale && 'opacity-50')}>{/(^|&)(q|kind|is)=/.test(from) ? <><span className="font-semibold text-ink">{number(found.total)}</span> of {coinsText(found.counts.all)}</> : coinsText(found.total)}</span> : 'Coins'}
            {narrowed && found?.total !== 0 && <button type="button" onClick={clear} className="ml-3 py-2 font-semibold text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">Show all</button>}
          </h2>
          {moved && !stale && <Button size="sm" onClick={() => { void reload(); settle() }} className="animate-swap">{moved.fresh > 0 && choice.sort === 'new' ? `${number(moved.fresh)} new ${moved.fresh === 1 ? 'coin' : 'coins'}. Show` : 'The order has changed. Sort again'}</Button>}
        </div>
      )}
      <p role="status" className="sr-only">{found && !stale && !error && `${coinsText(found.total)}, sorted by ${sortName}`}</p>

      <div ref={box} aria-busy={stale || !found} className={cx('transition-opacity duration-200', empty && 'mt-8', stale && found && 'opacity-50')}>
        {error ? (
          <Nothing title="The list did not load" text={error} action={<Button tone="ink" onClick={() => void reload()}>Try again</Button>} />
        ) : !found ? (
          <div className={GRID} role="status" aria-label="Loading coins">{Array.from({ length: 8 }, (_, i) => <GameCardSkeleton key={i} />)}</div>
        ) : empty ? (
          <>
            <p className="mb-8 max-w-2xl text-lg text-ink-2">There is no coin yet. The first one appears here the moment it launches. These are the games it can start from, and you can play them now.</p>
            <StartGrid games={starts} />
          </>
        ) : games.length === 0 ? (
          <NothingFits choice={choice} found={found} onGo={(c) => { go(c); settle() }} onClear={clear} />
        ) : look === 'list' ? (
          <Rows games={games} sort={choice.sort} onSort={(sort) => go({ sort })} label={`Coins, sorted by ${sortName}`} />
        ) : (
          <div className={GRID}>{games.map((g) => <div key={g.id} data-mint={g.mint}><GameCard game={g} /></div>)}</div>
        )}
      </div>

      {found && !error && !stale && games.length > 0 && (found.next || games.length > PAGE) && (
        <div className="mt-10 flex flex-col items-center gap-3">
          {found.next && <Button size="lg" onClick={(e) => void next(e.detail === 0)} aria-disabled={adding}>{adding && <Spinner />}Show more</Button>}
          <p className="num text-[15px] text-ink-2">{number(games.length)} of {coinsText(found.total)}</p>
        </div>
      )}
    </>
  )
}

// ---- The search -----------------------------------------------------------

function Search({ choice, onFind }: { choice: Choice; onFind: (q: string, step: 'push' | 'replace') => void }) {
  const router = useRouter()
  const [text, setText] = useState(choice.q)
  const [opening, setOpening] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  /** What this field asked for last. Everything else came from somewhere else, for example from the back button. */
  const asked = useRef(choice.q)

  useEffect(() => {
    if (choice.q !== asked.current) { asked.current = choice.q; setText(choice.q) }
  }, [choice.q])

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      box.current?.focus()
      box.current?.select()
    }
    document.addEventListener('keydown', press)
    return () => document.removeEventListener('keydown', press)
  }, [])

  const find = async (typed: string) => {
    const q = typed.trim()
    if (q === asked.current) return
    // The first letter is a step to go back from, the ones after it are the same step.
    const step = asked.current ? 'replace' : 'push'
    asked.current = q
    if (addressesIn(q).length > 0 || addressesIn(q.replace(/\s+/g, '')).length > 0) {
      setOpening(true)
      try {
        const { address } = await api<Found>(`/api/games?${new URLSearchParams({ q, limit: '1' })}`)
        if (asked.current !== q) return
        if (address) return router.push(gamePath(address))
      } catch {
        // The list asks the same again and says what is wrong.
      } finally {
        setOpening(false)
      }
    }
    onFind(q, step)
  }
  const latest = useRef(find)
  latest.current = find
  useEffect(() => {
    const t = setTimeout(() => void latest.current(text), 250)
    return () => clearTimeout(t)
  }, [text])

  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); void find(text) }} className="relative md:w-[min(460px,55%)]">
      <label>
        <span className="sr-only">Search coins by name, ticker or address</span>
        <SearchIcon className="pointer-events-none absolute left-4.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
        <input ref={box} type="search" value={text} maxLength={LONGEST} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-keyshortcuts="/" enterKeyHint="search"
          onChange={(e) => setText(e.target.value)} placeholder="Name, ticker or address"
          className="h-14 w-full rounded-[20px] bg-surface pl-13 pr-5 text-[17px] transition focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ink md:not-focus:placeholder-shown:pr-14" />
      </label>
      {opening ? <span role="status" aria-label="Looking for this address" className="absolute right-5 top-1/2 -translate-y-1/2"><Spinner /></span>
        : !text && <kbd aria-hidden className="pointer-events-none absolute right-4 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg bg-sunken font-sans text-sm font-semibold text-ink-3 max-md:hidden dark:bg-line/70">/</kbd>}
    </form>
  )
}

// ---- Small parts ----------------------------------------------------------

/** One of several, with the wheel that phones have for it. */
function Pick({ label, value, onChange, on, className, children }: { label: string; value: string; onChange: (v: string) => void; on?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={cx('relative inline-flex', className)}>
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className={cx('h-11 w-full cursor-pointer appearance-none truncate rounded-[16px] pl-4 pr-10 text-sm font-semibold transition focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-ink [&_option]:bg-surface [&_option]:text-ink', on ? 'bg-ink text-bg' : 'bg-surface text-ink hover:bg-sunken dark:hover:bg-line/60')}>
        {children}
      </select>
      <DownIcon className={cx('pointer-events-none absolute right-3 top-1/2 size-4.5 -translate-y-1/2', on ? 'text-bg' : 'text-ink-3')} />
    </label>
  )
}

function LookSwitch({ look, onChange }: { look: Look; onChange: (l: Look) => void }) {
  const options = [{ id: 'pictures', label: 'Pictures', Icon: PicturesIcon }, { id: 'list', label: 'List', Icon: RowsIcon }] as const
  return (
    <div role="group" aria-label="How the coins look" className="flex shrink-0 gap-1 rounded-[18px] bg-sunken p-1 dark:bg-line/50">
      {options.map(({ id, label, Icon }) => (
        <button key={id} type="button" aria-pressed={look === id} aria-label={label} title={label} onClick={() => onChange(id)}
          className={cx('grid h-10 w-11 place-items-center rounded-[14px] transition', look === id ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-line dark:shadow-none' : 'text-ink-2 hover:text-ink')}><Icon /></button>
      ))}
    </div>
  )
}

/** Says what was asked for, and offers the ways that lead to something. */
function NothingFits({ choice, found, onGo, onClear }: { choice: Choice; found: Found; onGo: (c: Partial<Choice>) => void; onClear: () => void }) {
  if (found.address === null) return <Nothing title="No coin here has this address" text="Every coin that was launched on Ploot is in this list. Look for a missing letter, or for the name." action={<Button tone="ink" onClick={onClear}>Show all coins</Button>} />
  const without = (limit: Limit): Partial<Choice> => (limit === 'q' ? { q: '' } : limit === 'kind' ? { kind: null } : { is: choice.is.filter((m) => m !== limit && !(limit === 'bonded' && m === 'unbonded')) })
  const names: Record<Limit, string> = {
    q: `“${choice.q}”`, kind: choice.kind ? TEMPLATES[choice.kind].name : '', bonded: '', earn: '', event: '', building: '',
    ...Object.fromEntries(choice.is.map((m: Mark) => [m === 'unbonded' ? 'bonded' : m, MARKS.find((x) => x.id === m)!.label])),
  }
  const used = Object.keys(found.counts.without) as Limit[]
  const ways = used.filter((l) => found.counts.without[l]! > 0)
  const alone = used.length === 1
  const [title, text] = alone && choice.q ? [`Nothing called ${names.q}`, 'Check the spelling, or paste the address of the coin.']
    : alone && choice.is[0] === 'earn' ? ['Nothing to earn right now', 'Prizes start when the AI has built the first version of a game, and they come out of what its coin earned from trading.']
    : alone && choice.is[0] === 'event' ? ['No event is on right now', 'Creators plan them, and each one shows here while it runs.']
    : alone && choice.is[0] === 'building' ? ['Nothing is being built right now', 'The AI starts on the next part of a game once trading has paid for it.']
    : alone && choice.is[0] === 'bonded' ? ['No coin has bonded yet', 'A coin bonds when enough has been bought. Then it moves from the curve of pump.fun to PumpSwap, its open market. “Close to bonding” shows who is next.']
    : alone && choice.is[0] === 'unbonded' ? ['Every coin has bonded', 'New ones start again from the beginning.']
    : ['Nothing fits all of this', `You asked for ${new Intl.ListFormat('en').format(used.map((l) => (l === 'q' || l === 'kind' ? names[l] : names[l].toLowerCase())))}.`]
  return (
    <Nothing title={title} text={text} action={
      <div className="flex flex-wrap gap-2 max-sm:justify-center">
        {!alone && ways.map((l) => <Button key={l} onClick={() => onGo(without(l))}>Without {names[l]}<span className="num font-normal text-ink-2">{number(found.counts.without[l]!)}</span></Button>)}
        <Button tone="ink" onClick={onClear}>Show all coins</Button>
      </div>} />
  )
}
