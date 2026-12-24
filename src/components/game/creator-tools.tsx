'use client'

import type { ReactNode } from 'react'
import { ButtonLink } from '@/components/ui'
import { coins, gamePath, usd } from '@/lib/client'
import { POT_IDS, type GameDetail } from '@/lib/types'
import { TimeLeft } from './bits'

/** The way into the studio, with the numbers a creator looks at first. Only rendered for the wallet that launched the game. */
export function CreatorTools({ game }: { game: GameDetail }) {
  const next = game.contests.find((c) => c.every === 'event') ?? game.contests[0]
  const waits = game.waitingRules.length
  return (
    <section aria-label="Your studio" className="mb-6 mt-5 flex flex-wrap items-center gap-x-10 gap-y-5 rounded-card bg-surface p-5 sm:px-7 sm:py-6">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="text-2xl">This is your game</h2>
        <p className="mt-1 text-[15px] text-ink-2">{game.tryout ? 'A new version is ready and waits for you. ' : ''}{waits ? `${waits === 1 ? 'One rule waits' : `${waits} rules wait`} for the AI. ` : ''}What gets built, money, rules and events are in your studio. Only you see this.</p>
      </div>
      <dl className="num flex flex-wrap gap-x-8 gap-y-3">
        <Fact name="In the pots">{usd(POT_IDS.reduce((n, p) => n + game.treasury.pots[p].usd, 0))}</Fact>
        <Fact name="Players today">{coins(game.players24h)}</Fact>
        {next && <Fact name={next.state === 'waiting' ? `${next.name} starts in` : `${next.name} ends in`}><TimeLeft ts={next.state === 'waiting' ? next.startsAt : next.endsAt} /></Fact>}
      </dl>
      <ButtonLink href={`${gamePath(game.mint)}/studio`} tone="ink" size="lg" className="max-sm:w-full">Open the studio</ButtonLink>
    </section>
  )
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="min-w-0 max-w-48"><dt className="truncate text-[13px] text-ink-3">{name}</dt><dd className="font-display text-xl font-semibold leading-tight">{children}</dd></div>
)
