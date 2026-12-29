'use client'

import Link from 'next/link'
import { coins, gamePath, playPath, usd } from '@/lib/client'
import type { EarnedIn } from '@/lib/types'
import { Nothing } from './game-card'
import { Ago, CoinAmount, CoinLogo, PayoutsPaused } from './game/bits'
import { PlayIcon } from './game/icons'
import { useEarned } from './game/use-earned'
import { useProblem } from './game/use-player'
import { Coming, LookedAt } from './game/you-card'
import { Button, ButtonLink, Spinner } from './ui'
import { useWallet } from './wallet'

/** Everything the signed-in player has earned by playing, game by game. */
export function EarnedPage({ payouts, paused }: { payouts: boolean; /** They are on, and stand still for a while. */ paused: boolean }) {
  const { session, ready, connecting, signIn } = useWallet()
  const { earned, error, refresh } = useEarned()
  const problem = useProblem()
  const waits = earned?.games.some((g) => g.coming.some((c) => c.upTo))
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <h1 className="text-4xl sm:text-5xl">What you have earned</h1>
          <p className="mt-3 max-w-xl text-lg text-ink-2">Coins that games have paid you for playing. They went straight to your wallet, and what you did with them since is not counted here.</p>
          {session && <p className="mt-3 text-[15px]"><Link href="/me" className="font-semibold underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">Show your games and wins on a page of your own</Link></p>}
        </div>
        {earned && earned.games.length > 0 && <p className="num sm:text-right"><span className="block font-display text-4xl font-semibold leading-tight">{usd(earned.paidUsd)}</span><span className="text-[15px] text-ink-2">paid so far, at the prices of today</span></p>}
      </div>
      {!payouts && <p className="mt-6 text-[15px] font-medium">Payouts are switched off on this site right now. What is on its way is sent when they are on again.</p>}
      <PayoutsPaused on={paused} className="mt-8" />
      <div className="mt-10">
        {!ready || (session && !earned && !error) ? <p role="status" className="flex items-center gap-3 text-ink-2"><Spinner /> Loading</p>
          : !session ? <Nothing title="Connect the wallet you play with" text="Everything that contests, events and rules have paid it is listed here, and what is still on its way." action={<Button tone="ink" busy={connecting} onClick={() => signIn().catch(problem)}>Connect wallet</Button>} />
          : !earned ? <Nothing title="This did not load" text={error!.message} action={<Button tone="ink" onClick={() => void refresh()}>Try again</Button>} />
          : earned.games.length === 0 ? <Nothing title="Nothing yet" text="Games pay for places in contests and events, and for what their rules ask. Every game says what can be earned in it right now." action={<ButtonLink href="/" tone="ink">Find a game</ButtonLink>} />
          : <ul className="space-y-4">{earned.games.map((g) => <li key={g.game.mint}><InGame {...g} paused={paused} /></li>)}</ul>}
        {waits && <p className="mt-6 max-w-[70ch] text-[15px] text-ink-2">“Up to” means that the amount is not final. A prize follows its pot until it is paid. When all players of a game earn more from rules than its pot can pay at one time, everybody gets the same part of theirs.</p>}
      </div>
    </>
  )
}

function InGame({ game, paid, paidUsd, payments, coming, back = [], paused }: EarnedIn & { paused: boolean }) {
  return (
    <article className="rounded-card bg-surface p-5 sm:p-7">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <CoinLogo src={game.logo} size={48} />
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="truncate text-2xl leading-tight!"><Link href={gamePath(game.mint)} className="rounded-md hover:underline hover:decoration-line hover:decoration-2 hover:underline-offset-4">{game.name}</Link></h2>
          <p className="num text-[15px] text-ink-2">{paid > 0 ? <><span className="font-semibold text-ink">{coins(paid)} {game.symbol}</span>, worth {usd(paidUsd)} now</> : 'Nothing paid yet'}</p>
        </div>
        <a href={playPath(game.mint)} aria-label={`Play ${game.name}`} className="inline-flex h-11 items-center gap-1.5 rounded-control bg-sunken pl-3.5 pr-5 font-semibold transition hover:bg-line dark:bg-line/50 dark:hover:bg-line"><PlayIcon />Play</a>
      </div>
      {(coming.length > 0 || payments.length > 0 || back.length > 0) && (
        <div className="mt-5 grid gap-x-14 gap-y-6 border-t border-line pt-5 lg:grid-cols-2">
          {coming.length > 0 && <Coming bare coming={coming} game={game} paused={paused} />}
          {payments.length > 0 && (
            <section>
              <h3 className="text-xl">Paid to you</h3>
              <ul className="mt-3 divide-y divide-line">
                {payments.map((p) => (
                  <li key={`${p.at}-${p.text}`} className="num flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{p.text}</span>
                    <span className="flex items-center gap-4"><Ago ts={p.at} className="text-[15px] text-ink-3" /><CoinAmount logo={game.logo} amount={coins(p.coins)} symbol={game.symbol} /></span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {back.length > 0 && <LookedAt bare runs={back} game={game} />}
        </div>
      )}
    </article>
  )
}
