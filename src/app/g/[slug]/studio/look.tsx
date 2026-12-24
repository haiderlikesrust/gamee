'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { TestLine } from '@/components/direct/how'
import { readyLine } from '@/components/direct/live'
import { usePlan, type Plan } from '@/components/direct/use-plan'
import { money } from '@/components/direct/words'
import { IconButton, useNow } from '@/components/game/bits'
import { useCanFullscreen, useFullscreen } from '@/components/game/game-host'
import { BackIcon, CheckIcon, ExpandIcon, MutedIcon, ShrinkIcon, SoundIcon } from '@/components/game/icons'
import { useGame } from '@/components/game/use-game'
import { NumberField, TextField } from '@/components/rules/fields'
import { useKept } from '@/components/rules/use-kept'
import { Page } from '@/components/shell'
import { useTry } from '@/components/try/use-try'
import { Button, ButtonLink, Sheet, Spinner, Tabs, useToast } from '@/components/ui'
import { api, ApiFailure, errorText, gamePath, useApi } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import { DIRECT } from '@/lib/director'
import type { CompareView, LookView, PlanView, TryoutView } from '@/lib/plan-view'
import type { GameDetail } from '@/lib/types'
import { OnlyCreator, Waiting } from './frame'

const COINS = 1_000_000

/** One version, played by its creator alone. Nothing in it counts, because nothing here ever tells the server about a run. */
export function Look({ initial, what }: { initial: GameDetail; what: 'new' | number }) {
  const { game, changed } = useGame(initial), base = `${gamePath(game.mint)}/studio`
  return (
    <Page className="pt-2">
      <OnlyCreator game={game}>{what === 'new' ? <New game={game} base={base} changed={changed} /> : <Older game={game} base={base} n={what} />}</OnlyCreator>
    </Page>
  )
}

function Head({ title, children, to }: { title: string; children: ReactNode; to: string }) {
  return (
    <header className="pb-4 sm:pb-6">
      <h1 className="flex items-center gap-2 text-[30px] leading-tight sm:text-[44px]"><Link href={to} aria-label="Back" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition hover:bg-sunken hover:text-ink"><BackIcon className="size-6" /></Link>{title}</h1>
      <p className="num mt-1 text-ink-2 sm:pl-11">{children}</p>
    </header>
  )
}
/** The game large on the left, the words on the right. On a phone the game comes first. */
const Sides = ({ frame, children }: { frame: ReactNode; children: ReactNode }) => <div className="grid items-start gap-x-10 gap-y-7 xl:grid-cols-[minmax(0,1fr)_400px]"><div className="min-w-0 max-sm:-mx-5">{frame}</div><div className="min-w-0 space-y-7">{children}</div></div>
const What = ({ title, lines }: { title: string; lines: string[] }) => lines.length ? <section><h2 className="text-2xl">{title}</h2><ul className="num mt-3 list-disc space-y-1.5 pl-5 marker:text-ink-3">{lines.map((l) => <li key={l} className="[overflow-wrap:anywhere]">{l}</li>)}</ul></section> : null

function Older({ game, base, n }: { game: GameDetail; base: string; n: number }) {
  const { data } = useApi<CompareView>(`/api/games/${game.mint}/versions/${n}`), v = game.versions.find((x) => x.n === n)
  return (
    <>
      <Head title={`Version ${n}`} to={`${base}/versions`}>Only you play this, and nothing counts.</Head>
      <Sides frame={<Frame key={n} mint={game.mint} what={n} name={`Version ${n}`} />}>
        {v && <section><h2 className="text-2xl">What was new</h2><p className="mt-3 whitespace-pre-line [overflow-wrap:anywhere]">{v.notes}</p></section>}
        {data && data.with !== null && <What title={`Next to version ${data.with}`} lines={data.changed} />}
        <ButtonLink href={`${base}/versions#v${n}`} size="lg" className="w-full">All versions</ButtonLink>
      </Sides>
    </>
  )
}

function New({ game, base, changed }: { game: GameDetail; base: string; changed: () => void }) {
  const plan = usePlan(game.mint), router = useRouter(), { view } = plan, t = view?.tryout, [which, setWhich] = useState<'new' | 'live'>('new'), now = useNow(30_000) ?? serverNow()
  const seen = useRef<string | null>(null)
  // It was given to the players here or by itself, sent back or thrown away. The plan says how it goes on.
  useEffect(() => { if (t) seen.current = t.id; else if (view && seen.current) { seen.current = null; changed(); router.push(base) } }, [t, view, changed, router, base])
  if (!view) return plan.error ? <p className="py-10 text-down">{plan.error.message}</p> : <Waiting />
  if (!t) return seen.current ? <Waiting /> : <><Head title="Nothing waits for you" to={base}>Players have version {view.live}. When you want to see new versions first, you can choose that on the page Build.</Head><ButtonLink href={base} tone="ink" size="lg">Back to the plan</ButtonLink></>
  const { n } = t
  return (
    <>
      <Head title={`Version ${n} is ready`} to={base}>Only you play this. Nothing counts yet.</Head>
      <Sides frame={
        <>
          <div className="mb-3 max-w-md max-sm:mx-5"><Tabs label="Which version" value={which} onChange={setWhich} options={[{ id: 'new', label: `Version ${n}, new` }, { id: 'live', label: `Version ${view.live}, live` }]} /></div>
          <Frame key={which === 'new' ? t.id : view.live} mint={game.mint} what={which === 'new' ? 'new' : view.live} name={which === 'new' ? `Version ${n}` : `Version ${view.live}`} />
        </>
      }>
        <section><h2 className="text-2xl">What is new</h2><p className="mt-3 whitespace-pre-line [overflow-wrap:anywhere]">{t.notes}</p>{t.changed.length > 0 && <ul className="num mt-3 list-disc space-y-1.5 pl-5 text-ink-2 marker:text-ink-3">{t.changed.map((l) => <li key={l} className="[overflow-wrap:anywhere]">{l}</li>)}</ul>}</section>
        <Passed t={t} />
        <Decide key={t.id} game={game} plan={plan} view={view} t={t} n={n} now={now} />
      </Sides>
    </>
  )
}

function Passed({ t }: { t: TryoutView }) {
  const all = t.tests.every((x) => x.ok)
  return (
    <section aria-label="Tests and cost">
      <p className="flex items-center gap-2.5 font-semibold text-up"><CheckIcon className="size-5 shrink-0" />{!t.tests.length ? 'It passed our tests' : all ? 'All tests passed, yours too' : 'It passed our tests. Yours say:'}</p>
      {!all && <div className="mt-3 space-y-3">{t.tests.filter((x) => !x.ok).map((x) => <TestLine key={x.id} t={x} />)}</div>}
      <p className="num mt-1.5 text-ink-2">It cost {money(t.cost)}.{t.left > 0 ? ` ${money(t.left)} of this card is left.` : ''}</p>
    </section>
  )
}

/** Give it to the players, send it back, or throw it away. Who does nothing gets it live after the time that stands here. */
function Decide({ game, plan, view, t, n, now }: { game: GameDetail; plan: Plan; view: PlanView; t: TryoutView; n: number; now: number }) {
  const toast = useToast(), id = useId(), url = `/api/games/${game.mint}/tryout`
  const [words, setWords] = useKept(`ploot:remarks:${t.id}`, useCallback((raw: unknown) => (typeof raw === 'string' ? raw : null), [])), [open, setOpen] = useState(false), [away, setAway] = useState(false)
  const [add, setAdd] = useState(NaN), [checked, setChecked] = useState(false), [wrong, setWrong] = useState<string | null>(null)
  // Whoever left in the middle of a remark finds it open again.
  useEffect(() => { if (words) setOpen(true) }, [words])
  const said = (words ?? '').trim(), empty = t.left < 250_000, ready = view.money.available, starter = view.rows.some((r) => r.state === 'look' && view.steps.some((s) => s.starter && s.id === r.id))
  const noWords = said.length < 3 ? 'Say what should be different.' : undefined
  const badSum = (Number.isNaN(add) && !empty) || (add * 1e6 >= DIRECT.least && add * 1e6 <= ready) ? undefined : ready < DIRECT.least ? `Your game has only ${money(ready)} ready.` : `Between ${money(DIRECT.least)} and ${money(ready)}.`
  const does = async (body: Record<string, unknown>, done: string) => {
    setWrong(null)
    const r = await plan.send(null, { url, body: { id: t.id, ...body } })
    if (r === true) toast(done, 'good')
    else if (r) setWrong(r instanceof ApiFailure || r instanceof Error ? errorText(r) : null)
    return r === true
  }
  const back = async () => { setChecked(true); if (!noWords && !badSum && await does({ do: 'back', remarks: said, ...(Number.isFinite(add) && { add: Math.round(add * 1e6) }) }, 'The AI has your remarks and goes on with it.')) setWords(null) }
  const running = game.contests.some((c) => c.state === 'running'), blocked = t.stale || !!t.holds
  return (
    <section aria-label="What happens with it" className="rounded-card bg-surface p-5 sm:p-6 max-sm:-mx-5 max-sm:rounded-b-none">
      {t.given ? <p role="status" className="num font-semibold">{readyLine({ tryout: t }, now)}</p> : (
        <>
          <Button tone="ink" size="lg" className="w-full" busy={plan.busy} disabled={blocked} aria-describedby={`${id}-then`} onClick={() => void does({ do: 'take' }, 'Players get it in a moment.')}>Give it to the players</Button>
          <p id={`${id}-then`} className="num mt-2.5 text-center text-[15px] text-ink-2">{readyLine({ tryout: t }, now)}{running && !blocked ? (view.build.live ? ' It waits until the running contest is over.' : ' The contest that runs now goes on with it.') : ''}</p>
        </>
      )}
      {wrong && <p role="alert" className="mt-4 font-medium text-down">{wrong}</p>}
      {!open ? (
        <div className="mt-4 flex gap-3"><Button size="lg" className="flex-1" onClick={() => setOpen(true)}>Send it back</Button>{!starter && <Button tone="ghost" size="lg" onClick={() => setAway(true)}>Throw it away</Button>}</div>
      ) : (
        <form className="mt-5 space-y-4 border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); void back() }}>
          <TextField label="What should be different?" rows={4} max={DIRECT.cardText} value={words ?? ''} onChange={(v) => setWords(v || null)} placeholder="The gate should glow red until it opens." error={noWords} checked={checked} hint={empty ? undefined : `The AI goes on with this version and has ${money(t.left)} for it.`} />
          {empty && <NumberField label="Add" before="$" decimals value={add} onChange={setAdd} error={badSum} checked={checked} hint={`The money of this card is used up. Add at least ${money(DIRECT.least)}, or take it as it is. Your game has ${money(ready)} ready.`} />}
          <div className="flex gap-2"><Button type="submit" tone="ink" className="flex-1" busy={plan.busy}>Send it back</Button><Button tone="ghost" onClick={() => { setOpen(false); setWords(null) }}>Cancel</Button></div>
        </form>
      )}
      <Sheet open={away} onClose={() => setAway(false)} title={`Throw version ${n} away?`}>
        <p className="num text-ink-2">Nobody gets it, and it cannot come back. The {money(t.cost)} it cost stays spent. Its card stays on your plan as left out.</p>
        <div className="mt-6 flex flex-wrap gap-3"><Button tone="danger" size="lg" className="flex-1" busy={plan.busy} onClick={() => { setAway(false); void does({ do: 'away' }, 'It is gone. Players keep the version they have.') }}>Throw it away</Button><Button size="lg" className="flex-1" onClick={() => setAway(false)}>Keep it</Button></div>
      </Sheet>
    </section>
  )
}

// ---- The game -----------------------------------------------------------------------------------

function Frame({ mint, what, name }: { mint: string; what: 'new' | number; name: string }) {
  const [view, setView] = useState<LookView | null>(null), [wrong, setWrong] = useState<string | null>(null), [asked, setAsked] = useState(0)
  // Asked once and not again and again: the address has a ticket in it, and a new one would start the game anew.
  useEffect(() => {
    const stop = new AbortController()
    setWrong(null)
    api<LookView>(`/api/games/${mint}/look/${what}`, { signal: stop.signal }).then(setView, (e: unknown) => { if (!stop.signal.aborted) setWrong(errorText(e)) })
    return () => stop.abort()
  }, [mint, what, asked])
  const box = 'relative isolate h-[64dvh] max-h-[860px] min-h-[380px] overflow-hidden bg-sunken sm:rounded-card xl:h-[min(72dvh,820px)]'
  if (!view) return <div className={box}><div role="status" className="absolute inset-0 grid place-items-center p-6 text-center">{wrong ? <div className="space-y-4"><p>{wrong}</p><Button tone="ink" onClick={() => setAsked(asked + 1)}>Try again</Button></div> : <span className="flex items-center gap-3 font-semibold"><Spinner /> Loading {name}</span>}</div></div>
  return <Playing key={view.src} view={view} name={name} box={box} again={() => setAsked(asked + 1)} />
}

function Playing({ view, name, box, again }: { view: LookView; name: string; box: string; again: () => void }) {
  const root = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null), toast = useToast(), full = useFullscreen(), can = useCanFullscreen()
  const game = useTry(view, frame, {
    paused: false,
    onCoins: useCallback(() => setMore((n) => n + 1), []),
    onBoard: useCallback(() => toast('Nothing counts here, so there is no leaderboard.'), [toast]),
  })
  const [more, setMore] = useState(0), given = useRef(0)
  useEffect(() => {
    if (more === given.current) return
    given.current = more
    game.setPurse({ ...game.purse, balance: game.purse.balance + COINS })
    toast(`${COINS.toLocaleString('en-US')} practice coins for you. They are only here.`)
  }, [more, game, toast])
  const toggle = () => void (full ? document.exitFullscreen() : root.current!.requestFullscreen({ navigationUI: 'hide' })).then(() => frame.current?.focus(), () => toast('This browser does not allow fullscreen here.'))
  const wait = { slow: 'Still loading. It starts by itself once everything is there.', missing: 'This game needs a part of our site that is not there yet.', broken: 'This version did not start.' }
  return (
    <div>
      <div ref={root} className={box} style={{ background: view.behind }}>
        <iframe key={game.load} ref={frame} title={`${name}, only for you`} src={view.src} sandbox="allow-scripts allow-pointer-lock" allow="fullscreen; gamepad; autoplay" className="absolute inset-0 size-full border-0" />
        {game.phase !== 'ready' && (
          <div className="absolute inset-0 grid place-items-center">
            {view.picture && <Image src={view.picture} alt="" fill sizes="100vw" unoptimized className="object-cover" />}
            <div role="status" className="relative mx-4 max-w-sm rounded-3xl bg-surface px-6 py-5 text-center text-ink shadow-float">{game.phase === 'loading' ? <span className="flex items-center gap-3 font-semibold"><Spinner className="shrink-0" /> Loading {name}</span> : <div className="space-y-4"><p>{wait[game.phase]}</p><Button tone="ink" onClick={() => { again(); game.reload() }}>Load it again</Button></div>}</div>
          </div>
        )}
        {full && <IconButton label="Leave fullscreen" onClick={toggle} className="absolute right-3 top-3 bg-surface"><ShrinkIcon /></IconButton>}
      </div>
      <div className="mt-2 flex items-center gap-1 max-sm:px-5">
        <p role="status" className="num min-w-0 flex-1 text-[15px] text-ink-2">{game.last ? `You scored ${game.last.score.toLocaleString('en-US')}. It is not saved anywhere.` : 'You have practice coins to try the shop with.'}</p>
        <IconButton label={game.muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => game.setMuted(!game.muted)}>{game.muted ? <MutedIcon /> : <SoundIcon />}</IconButton>
        {can && <IconButton label="Fullscreen" onClick={toggle}><ExpandIcon /></IconButton>}
      </div>
    </div>
  )
}
