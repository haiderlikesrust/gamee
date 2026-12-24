'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'
import { Ago, PayoutsPaused, together } from '@/components/game/bits'
import { Board } from '@/components/game/contest-panel'
import { BackIcon } from '@/components/game/icons'
import { useGame } from '@/components/game/use-game'
import { ruleStatus } from '@/components/rules/rule-parts'
import { Rulebook } from '@/components/rules/rulebook'
import type { Chapter } from '@/components/rules/problems'
import { useKept } from '@/components/rules/use-kept'
import { Page } from '@/components/shell'
import { Button, ButtonLink, useToast } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { api, gamePath, shortAddress, useConfig } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import { paymentEnds, paysCoins } from '@/lib/limits'
import { BY_HAND_LINE } from '@/lib/fair-wire'
import type { GameDetail, GamePlan } from '@/lib/types'
import { Ask } from './ask'
import { Brief } from './brief'
import { changesOf } from './changes'
import { Waiting } from './loading'
import { Numbers } from './numbers'
import { LeaveSheet, SaveBar, SaveSheet } from './save-bar'
import { useLeave } from './use-leave'
import { useWords } from './use-words'
import { useWork } from './use-work'

export function Studio({ initial }: { initial: GameDetail }) {
  const { game, changed, offline } = useGame(initial)
  const { ready, session } = useWallet()
  return (
    <Page className="pt-2">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-4 pb-7">
        <div className="min-w-0 flex-1">
          <Link href={gamePath(game.mint)} className="-ml-2 inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl px-2 font-medium text-ink-2 transition hover:text-ink"><BackIcon className="size-5 shrink-0" /><Image src={game.logo} alt="" width={48} height={48} className="size-6 rounded-lg object-cover" /><span className="truncate">{game.name}</span></Link>
          <h1 className="text-[40px] leading-tight sm:text-[52px]">Studio</h1>
        </div>
        <ButtonLink href={gamePath(game.mint)} className="max-sm:hidden">See it as a player</ButtonLink>
      </header>
      {offline && <p role="status" className="mb-4 rounded-2xl bg-down-soft px-5 py-3 text-[15px] text-down">Could not refresh this page. The numbers may be a little old, we keep trying.</p>}
      {!ready ? <Waiting /> : session === game.creator ? <Desk game={game} changed={changed} /> : <Closed game={game} />}
    </Page>
  )
}

/** Somebody else, or nobody yet. */
function Closed({ game }: { game: GameDetail }) {
  const { address, signIn, disconnect, connect } = useWallet()
  const [busy, setBusy] = useState(false)
  const other = address !== null && address !== game.creator
  const go = async (what: () => Promise<unknown>) => { setBusy(true); await what().catch(() => {}); setBusy(false) }
  return (
    <section className="rounded-card bg-surface px-6 py-10 sm:px-10 sm:py-14">
      <h2 className="text-3xl">{other ? 'This studio belongs to another wallet' : 'Is this your game?'}</h2>
      <p className="mt-3 max-w-[56ch] text-lg text-ink-2">Here the creator of {game.name} sets its money, its rules and its shop. It opens for the wallet that launched the game, {shortAddress(game.creator)}.{other && ` You are here with ${shortAddress(address)}.`}</p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Button tone="ink" size="lg" busy={busy} onClick={() => void go(async () => { if (other) await disconnect(); await (other ? connect().then(signIn) : signIn()) })}>{other ? 'Use another wallet' : 'Connect my wallet'}</Button>
        <ButtonLink href={gamePath(game.mint)} size="lg">Back to the game</ButtonLink>
      </div>
    </section>
  )
}

const asText = (raw: unknown) => (typeof raw === 'string' ? raw : null)

function Desk({ game, changed }: { game: GameDetail; changed: () => void }) {
  const toast = useToast()
  const { data: config } = useConfig()
  const w = useWork(game, config, changed)
  const [open, setOpen] = useState<Chapter | null>(null)
  const [target, setTarget] = useState<{ key: string } | null>(null)
  const [checked, setChecked] = useState(false)
  const [reading, setReading] = useState(false)
  const [wish, setWish] = useKept(`ploot:ask:${game.mint}`, asText)
  const book = useRef<HTMLDivElement>(null)
  const leave = useLeave(w.dirty)

  // One answer is enough for all chapters: the prompt of a game never changes.
  const asked = useRef<Promise<GamePlan> | null>(null)
  const plan = () => {
    asked.current ??= api<{ plan: GamePlan }>('/api/plan', { body: { prompt: game.prompt, final: true } }).then((r) => r.plan)
    asked.current.catch(() => { asked.current = null })
    return asked.current
  }

  const words = useWords(game.prompt, game.moments)
  const { ready, saved, together: meet } = w
  const changes = useMemo(() => (ready && saved ? changesOf(saved, ready, {
    symbol: game.symbol, moments: game.moments, dials: game.dials, rooms: meet.rooms, ...(paysCoins(saved.economy.rules) && { payEnds: game.rulePot?.endsAt ?? paymentEnds(saved.economy.treasury.rulePay, serverNow()) }), works: (r) => ruleStatus(r, { moments: game.moments, without: game.without, live: game }, !!ready.plugins['collector-crypt'], true).is !== 'waits',
  }) : []), [ready, saved, game, meet.rooms])
  const bad = Object.keys(w.problems)

  const look = () => {
    setChecked(true)
    if (bad[0]) return setTarget({ key: bad[0] })
    setReading(true)
  }
  /** The bar that was pressed is gone, so the focus goes back to where the work was. */
  const back = () => setTimeout(() => book.current?.querySelector<HTMLElement>(open ? `#chapter-${open}` : 'h2')?.focus({ preventScroll: true }), 60)
  const save = async (meant = false) => {
    const { ok, field } = await w.save(meant)
    if (ok) {
      setChecked(false)
      toast('Saved. Players can read what changed on the game page.', 'good')
      back()
    }
    if (ok || field) setReading(false)
    if (field) setTarget({ key: field })
  }

  return (
    <>
      <PayoutsPaused on={game.payoutsPaused} className="mb-6" />
      {game.versions.find((v) => v.n === game.versionN)?.byHand && <p role="status" className="mb-6 rounded-[20px] bg-sunken px-5 py-4 text-[17px] sm:px-8">{BY_HAND_LINE}</p>}
      <Numbers game={game} locked={config?.payoutsEnabled === false} onOpen={() => document.getElementById('earn-first')?.scrollIntoView({ behavior: 'smooth', block: 'center' })} />
      <div className="mt-8 grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div ref={book} className="min-w-0 scroll-mt-4">
          <div className="px-4 pb-3 pt-4 sm:px-8">
            <h2 tabIndex={-1} className="text-[30px] outline-none">The rulebook</h2>
            <p className="mt-1.5 max-w-[60ch] text-[17px] text-ink-2">Change what you like. Nothing counts before you save.</p>
          </div>
          {w.work ? (
            <Rulebook book={w.work} onChange={w.change} checked={checked} problems={w.problems} suggested={w.suggested} onSuggested={w.setSuggested} open={open} onOpen={setOpen} target={target}
              game={{ symbol: game.symbol, prompt: game.prompt, price: game.pool.priceUsd, dials: game.dials, moments: game.moments, without: game.without, rooms: meet.rooms, roomsTested: meet.tested, saidTogether: meet.said, ...words, config, template: game.template, live: game }}
              plan={plan} reload={async () => changed()} plugins={w.work.plugins} onPlugins={(plugins) => w.change({ plugins })} />
          ) : w.read.error ? (
            <div className="px-4 sm:px-8"><p className="text-down">Your rules did not load. {w.read.error.message}</p><Button tone="ink" className="mt-4" onClick={() => void w.read.refresh()}>Try again</Button></div>
          ) : <div role="status" aria-label="Loading your rules" className="space-y-4">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-16 animate-pulse rounded-card bg-sunken" />)}</div>}
        </div>
        <aside aria-label="AI, players and changes" className="grid items-start gap-x-10 gap-y-9 md:grid-cols-2 xl:grid-cols-1">
          <Ask game={game} text={wish ?? ''} onText={(t) => setWish(t || null)} onSent={changed} />
          <Brief game={game} words={words} />
          <div className="space-y-9 px-1 sm:px-2"><Who game={game} /><Told game={game} /></div>
        </aside>
      </div>
      {/* The bar must not hide the end of the page. */}
      {w.dirty && <div aria-hidden className="h-28" />}
      {w.dirty && <SaveBar changes={changes} bad={checked ? bad.length : 0} onSave={look} onUndo={() => { w.undo(); setChecked(false); back() }} />}
      <SaveSheet open={reading} changes={changes} busy={w.busy} error={w.error} onMeant={w.canMean ? () => void save(true) : undefined} onClose={() => setReading(false)} onSave={() => void save()} />
      <LeaveSheet open={leave.asking} onStay={leave.stay} onLeave={leave.leave} />
    </>
  )
}

function Who({ game }: { game: GameDetail }) {
  return (
    <section>
      <h2 className="text-2xl">Who plays</h2>
      {game.leaderboard.length ? <div className="-mx-3 mt-3"><Board rows={game.leaderboard} wallet={null} label={game.scoreLabel} max={5} /></div>
        : <p className="mt-2 text-ink-2">Nobody with a wallet has a score today.</p>}
    </section>
  )
}

const FEW = 5
/** The public list of changes, as players read it on the game page. */
function Told({ game }: { game: GameDetail }) {
  const [all, setAll] = useState(false)
  if (!game.changes.length) return null
  return (
    <section>
      <h2 className="text-2xl">What players were told</h2>
      <ol className="num mt-3 space-y-3 text-[15px]">
        {game.changes.slice(0, all ? undefined : FEW).map((c, i, list) => <li key={`${c.ts}-${i}`} className="[overflow-wrap:anywhere]">{!together(c, list[i - 1]) && <Ago ts={c.ts} className="block text-[13px] text-ink-3" />}{c.text}</li>)}
      </ol>
      {game.changes.length > FEW && !all && <Button size="sm" className="mt-4 h-10!" onClick={() => setAll(true)}>Show all {game.changes.length}</Button>}
    </section>
  )
}
