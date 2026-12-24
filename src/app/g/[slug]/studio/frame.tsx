'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { BackIcon } from '@/components/game/icons'
import { useGame } from '@/components/game/use-game'
import { Page } from '@/components/shell'
import { Button, ButtonLink, cx } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { gamePath, shortAddress } from '@/lib/client'
import type { GameDetail } from '@/lib/types'

const Studio = createContext<{ game: GameDetail; changed: () => void; /** Where its pages are. */ base: string } | null>(null)
/** The game that the pages of the studio share, kept current by the frame around them. */
export const useStudio = () => useContext(Studio)!

const TABS = [['', 'Build'], ['/rules', 'Rules'], ['/versions', 'Versions'], ['/diary', 'Diary']] as const

/** What stands around the four pages. It stays while somebody goes from one to the next. */
export function StudioFrame({ initial, children }: { initial: GameDetail; children: ReactNode }) {
  const { game, changed, offline } = useGame(initial), base = `${gamePath(game.mint)}/studio`, at = usePathname()
  return (
    <Studio.Provider value={{ game, changed, base }}>
      <Page className="pt-2">
        <header className="flex flex-wrap items-end gap-x-8 gap-y-4 pb-7">
          <div className="min-w-0 flex-1 basis-64">
            <Link href={gamePath(game.mint)} className="-ml-2 inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl px-2 font-medium text-ink-2 transition hover:text-ink"><BackIcon className="size-5 shrink-0" /><Image src={game.logo} alt="" width={48} height={48} className="size-6 rounded-lg object-cover" /><span className="truncate">{game.name}</span></Link>
            <h1 className="text-[40px] leading-tight sm:text-[52px]">Studio</h1>
          </div>
          <nav aria-label="Studio" className="flex gap-1 max-sm:w-full">
            {TABS.map(([path, name]) => <Link key={name} href={base + path} aria-current={at === base + path ? 'page' : undefined} className={cx('flex h-11 items-center justify-center rounded-control px-4 text-[15px] font-semibold transition max-sm:flex-1 max-sm:px-1 sm:px-5', at === base + path ? 'bg-surface text-ink' : 'text-ink-2 hover:text-ink')}>{name}</Link>)}
          </nav>
        </header>
        {offline && <p role="status" className="mb-4 rounded-2xl bg-down-soft px-5 py-3 text-[15px] text-down">Could not refresh this page. The numbers may be a little old, we keep trying.</p>}
        <OnlyCreator game={game}>{children}</OnlyCreator>
      </Page>
    </Studio.Provider>
  )
}

/** Its pages open for the wallet that launched the game. Nobody else gets a private word from the server either. */
export function OnlyCreator({ game, children }: { game: GameDetail; children: ReactNode }) {
  const { ready, session } = useWallet()
  return !ready ? <Waiting /> : session === game.creator ? children : <Closed game={game} />
}

/** Stands in while the wallet is looked up. */
export function Waiting() {
  return (
    <>
      <div role="status" className="sr-only">Loading the studio</div>
      <div aria-hidden className="grid animate-pulse gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-8"><div className="h-72 rounded-card bg-sunken" /><div className="h-80 rounded-card bg-sunken" /></div>
        <div className="aspect-video rounded-card bg-sunken" />
      </div>
    </>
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
      <p className="mt-3 max-w-[56ch] text-lg text-ink-2">Here the creator of {game.name} says what gets built and sets its money, its rules and its shop. It opens for the wallet that launched the game, {shortAddress(game.creator)}.{other && ` You are here with ${shortAddress(address)}.`}</p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Button tone="ink" size="lg" busy={busy} onClick={() => void go(async () => { if (other) await disconnect(); await (other ? connect().then(signIn) : signIn()) })}>{other ? 'Use another wallet' : 'Connect my wallet'}</Button>
        <ButtonLink href={gamePath(game.mint)} size="lg">Back to the game</ButtonLink>
      </div>
    </section>
  )
}
