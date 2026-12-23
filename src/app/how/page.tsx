import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { CoinInGameDetails } from '@/components/coin-in-game'
import { Page } from '@/components/shell'
import { ButtonLink } from '@/components/ui'
import { env } from '@/lib/server/env'
import { payoutsOn } from '@/lib/server/games'
import { siteStates } from '@/lib/server/plugins/settings'
import { GAMES_SHOW_SPOTS } from '@/lib/types'
import { FeeSplit } from './fee-split'
import { Milestones } from './milestones'

export const metadata: Metadata = {
  title: 'How it works',
  description: 'Where the trading fee goes, what each build step costs, how holder tiers and rewards work, and what can go wrong.',
}

const dollars = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`

export default function HowPage() {
  const e = env()
  const packs = GAMES_SHOW_SPOTS ? siteStates()['collector-crypt'].mode : 'off'
  const every = e.AUTOFIX_INTERVAL_MINUTES === 60 ? 'Every hour' : `Every ${e.AUTOFIX_INTERVAL_MINUTES} minutes`
  return (
    <Page className="pt-4">
      <h1 className="max-w-3xl text-5xl tracking-[-0.025em] sm:text-6xl">The coin pays for the game. The game gives the coin a use.</h1>

      <ol className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
        <Step title="Launch the coin">You enter its name, ticker, logo and links, and can buy first yourself. It goes live on Meteora at a {dollars(e.START_CAP_USD)} market cap.</Step>
        <Step title="Describe the game">You write what it is. Coinop picks the closest game from its library to start from, so no budget is spent turning the wrong one around. That version is playable at launch.</Step>
        <Step title="People trade">Every buy and sell pays a small fee. Part of it is set aside for this game only.</Step>
        <Step title="The AI builds">Each time enough has come in, the AI builds the next part, tests it in a real browser and publishes it.</Step>
      </ol>

      <section className="mt-24" aria-labelledby="fee">
        <h2 id="fee" className="text-3xl sm:text-4xl">Where the fee goes</h2>
        <p className="mb-8 mt-3 max-w-2xl text-lg text-ink-2">Meteora&apos;s program splits the fee on-chain, before Coinop touches it. The second bar is the thin slice, enlarged.</p>
        <FeeSplit />
      </section>

      <section className="mt-24" aria-labelledby="build">
        <h2 id="build" className="text-3xl sm:text-4xl">What each part costs</h2>
        <p className="mb-8 mt-3 max-w-2xl text-lg text-ink-2">
          A full build has a budget of {dollars(e.TARGET_BUDGET_USD)}, earned in steps. {e.STARTER_BUDGET_USD > 0 && `Coinop puts in the first ${dollars(e.STARTER_BUDGET_USD)}. `}A coin that never trades keeps its template game and nothing more.
        </p>
        <Milestones haircutBps={e.OPS_HAIRCUT_BPS} />
      </section>

      <div className="mt-24"><CoinInGameDetails payouts={payoutsOn()} /></div>

      <div className="mt-24 grid gap-x-16 gap-y-14 md:grid-cols-2">
        <Topic title="Who makes what">
          <p>Claude or ChatGPT writes the game. The creator chooses which one at launch. The cover and textures come from Higgsfield if the creator asks for it, or from a standard image model. All of it is paid from that coin&apos;s own fees, never from another coin&apos;s.</p>
        </Topic>
        <Topic title={`${every}, a bug check`}>
          <p>Coinop plays the live version with a bot and reads crash reports and bug reports from players. If something is broken and the game can pay for a fix, the AI repairs it. A fix only goes live when it passes the same tests as a build. If a new version crashes more than the old one, the old one comes back.</p>
        </Topic>
        <Topic title={`At ${dollars(e.BOND_CAP_USD)}, the coin bonds`}>
          <p>Until then it trades on a bonding curve, where the price follows from how much has been bought. At a {dollars(e.BOND_CAP_USD)} market cap the money in the curve becomes a regular Meteora pool. That liquidity is locked for good, so nobody can pull it, and the same fee keeps paying the game.</p>
        </Topic>
        <Topic title="Playing without a coin">
          <p>Every game is free to open in a browser, with no wallet. Without one, scores are not ranked and there are no perks. Games can also be installed from the browser and opened like a PC app.</p>
        </Topic>
        {packs !== 'off' && (
          <Topic title="Card packs">
            <p>A creator can add places where players open a card pack. {packs === 'demo' ? 'On this demo site that is play money and invented cards.' : 'The cards are real and graded, and Collector Crypt sells them. Players must be 18 or older, and some countries are left out.'} Packs cost USDC, never the coin of the game. A card can be worth less than the pack. Nobody needs one to finish a game, and neither the creator nor Coinop gets a share.</p>
          </Topic>
        )}
      </div>

      <section className="mt-24 rounded-[36px] bg-surface p-6 sm:p-10" aria-labelledby="risks">
        <h2 id="risks" className="text-3xl sm:text-4xl">What can go wrong</h2>
        <dl className="mt-8 grid gap-x-16 gap-y-7 md:grid-cols-2">
          <Risk title="The coin can go to zero">Most new coins lose most of their value. Early buyers and the creator can sell at any time. Never spend money you need.</Risk>
          <Risk title="A build can fail">The AI sometimes breaks things or runs out of budget. Failed versions are not published, but the money they used is gone.</Risk>
          <Risk title="Scores can be cheated">Games run in the player&apos;s browser. Coinop rejects impossible scores, but not every trick, which is why rewards are capped and need a holding.</Risk>
          <Risk title="A game can stop growing">No trades means no fees, and no fees means no new builds or fixes. The last working version stays online.</Risk>
          <Risk title="Names can be taken down">Coins and games that use somebody else&apos;s name or characters can be removed. The AI builds something original in the same genre.</Risk>
          <Risk title="Code can have holes">Generated games run in a locked box with no access to your wallet. Read what your wallet shows you before you sign, every time.</Risk>
        </dl>
      </section>

      <div className="mt-16 flex flex-wrap items-center gap-3">
        <ButtonLink href="/create" tone="ink" size="lg">Launch a coin</ButtonLink>
        <ButtonLink href="/" tone="ghost" size="lg">See live games</ButtonLink>
      </div>
    </Page>
  )
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <h2 className="text-xl">{title}</h2>
      <p className="mt-2 text-ink-2">{children}</p>
    </li>
  )
}

function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-2xl">{title}</h2>
      <div className="mt-3 max-w-[58ch] space-y-3 text-[17px] text-ink-2">{children}</div>
    </section>
  )
}

function Risk({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <dt className="font-display text-xl font-semibold">{title}</dt>
      <dd className="mt-1.5 max-w-[58ch] text-ink-2">{children}</dd>
    </div>
  )
}
