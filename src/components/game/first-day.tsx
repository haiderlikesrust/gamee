'use client'

import type { ReactNode } from 'react'
import { feeShares, PRIZES_LATER } from '@/lib/prizes'
import { ofTrades } from '@/lib/split'
import { cx } from '@/components/ui'
import { coins, playPath, shortAddress, usd } from '@/lib/client'
import type { GameDetail, PublicConfig } from '@/lib/types'
import { doing } from './build-steps'
import { CENT } from './earn'
import { CoinLogo } from './bits'
import { SparkIcon, TrophyIcon } from './icons'

// A game that nobody has traded yet. Instead of a zero in every pot, the page says what comes first and what it does.

/** Nothing has come in yet. */
export const isFresh = (game: Pick<GameDetail, 'treasury'>) => game.treasury.earnedUsd < CENT

/** What so much trading brings now: for the treasury of the game, for the AI, and for pump.fun. Known before anybody has traded. */
export const HUNDRED = '$100'
export const ofHundred = (game: Pick<GameDetail, 'fees' | 'prizes'>, config: PublicConfig | undefined) => {
  const s = feeShares(game.fees, config, game.prizes.open), of = (bps: number) => ofTrades(100, 100, bps)
  return { treasury: of(s.treasury), ai: of(s.build), others: of(s.others) }
}

export function FirstDay({ game, config, className }: { game: GameDetail; config: PublicConfig | undefined; className?: string }) {
  const [best] = game.leaderboard
  const of = ofHundred(game, config), ours = game.origin === 'launched'
  return (
    <section aria-labelledby="first" className={cx('rounded-card bg-surface p-5 sm:p-7', className)}>
      <h2 id="first" className="text-[26px] sm:text-[30px]">This game is new. What comes first?</h2>
      <ul className="num mt-5 grid gap-x-10 gap-y-6 md:grid-cols-3">
        <First mark={<span className="grid size-10 place-items-center rounded-[14px] bg-pot-prizes text-white"><TrophyIcon /></span>} name={best ? 'Somebody leads' : 'The first score'}>
          {best ? `${shortAddress(best.wallet)} has the best run of today, ${coins(best.score)}.` : 'Nobody with a wallet has a score today. The first one leads the board.'}{' '}
          <a href={playPath(game.mint)} className="whitespace-nowrap font-semibold text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">Play it</a>
        </First>
        <First mark={<CoinLogo src={game.logo} size={40} />} name="The first trade">
          {game.volumeUsd > 0 ? `${usd(game.volumeUsd)} has been traded so far.` : `Nobody has bought ${game.symbol} yet.`} {!ours ? 'Its trading fees go to the wallet that launched it.' : `Of every ${HUNDRED} that people trade, ${game.prizes.open ? `${usd(of.treasury)} goes into the pots of this game.` : `${usd(of.ai)} pays the AI that builds this game.`}`}
        </First>
        <First mark={<span className="grid size-10 place-items-center rounded-[14px] bg-ink text-bg"><SparkIcon /></span>} name="The first build">
          {doing(game)} {!game.prizes.open ? PRIZES_LATER : ours && `After that, ${usd(of.ai)} of every ${HUNDRED} traded pays the AI.`}
        </First>
      </ul>
    </section>
  )
}

const First = ({ mark, name, children }: { mark: ReactNode; name: string; children: ReactNode }) => (
  <li className="flex gap-3.5">
    <span aria-hidden className="shrink-0">{mark}</span>
    <div className="min-w-0"><h3 className="text-lg leading-tight">{name}</h3><p className="mt-1 text-[15px] leading-relaxed text-ink-2">{children}</p></div>
  </li>
)
