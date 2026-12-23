'use client'

import Image from 'next/image'
import { Button, Card, cx } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { coins, shortAddress, usd } from '@/lib/client'
import { UNLOCKS, type GameDetail, type PlayerState, type Tier } from '@/lib/types'
import { CoinLogo, Until } from './bits'
import { useProblem } from './use-player'

const unlockName = (id: string) => (Object.hasOwn(UNLOCKS, id) ? UNLOCKS[id as keyof typeof UNLOCKS] : id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' '))

export function perksOf(t: Tier): string[] {
  const p = t.perks
  return [
    ...(p.scoreMultiplier > 1 ? [`${p.scoreMultiplier}x score`] : []),
    ...(p.extraLives > 0 ? [`${p.extraLives} extra ${p.extraLives === 1 ? 'life' : 'lives'}`] : []),
    ...(p.discount > 0 ? [`${p.discount}% off items`] : []),
    ...p.unlocks.map(unlockName),
  ]
}

/** Which tier a balance reaches, and how far along it is towards the next (0 to 1). */
function standing(tiers: Tier[], balance: number) {
  let i = 0
  while (i + 1 < tiers.length && balance >= tiers[i + 1]!.minHold) i++
  const here = tiers[i]!, next = tiers[i + 1] ?? null
  return { i, next, along: next ? (balance - here.minHold) / (next.minHold - here.minHold) : 0.5 }
}

export function Tiers({ game, player, onGet }: { game: GameDetail; player: PlayerState | null; onGet: (wholeCoins: number) => void }) {
  const wallet = useWallet()
  const problem = useProblem()
  const tiers = game.economy.tiers
  const known = player !== null && player.wallet !== null
  const me = known ? standing(tiers, player.balance) : null
  const missing = me?.next ? me.next.minHold - player!.balance : 0

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="num max-w-[60ch] text-[17px]">
          {!known ? <span className="text-ink-2">Connect a wallet to see where you stand. Holding is enough, nothing is locked or spent.</span>
            : me?.next ? <>You hold {coins(player.balance)} {game.symbol}. <strong className="font-semibold">{coins(missing)} more</strong> gets you {me.next.name}.</>
            : <>You hold {coins(player.balance)} {game.symbol}. This is the top tier.</>}
        </p>
        {!known ? <Button onClick={() => wallet.signIn().catch(problem)} busy={wallet.connecting}>Connect wallet</Button>
          : me?.next && <Button onClick={() => onGet(missing)}>Get {coins(missing)} {game.symbol}</Button>}
      </div>

      <div className="mt-8 max-lg:hidden">
        <div aria-hidden className="relative h-9">
          <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-sunken dark:bg-line" />
          {me && <div className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-ink" style={{ width: `${((me.i + me.along) / tiers.length) * 100}%` }} />}
          {tiers.map((t, i) => (
            <span key={t.id} className={cx('absolute top-1/2 size-3 -translate-y-1/2 rounded-full ring-4 ring-surface', me && i <= me.i ? 'bg-ink' : 'bg-line dark:bg-ink-3')} style={{ left: `${(i / tiers.length) * 100}%` }} />
          ))}
          {me && (
            <span className="absolute top-0 -translate-x-1/2 rounded-full ring-4 ring-surface transition-[left] duration-700 ease-soft" style={{ left: `clamp(18px, ${((me.i + me.along) / tiers.length) * 100}%, 100%)` }}>
              <CoinLogo src={game.logo} size={36} />
            </span>
          )}
        </div>
        <ol className="mt-4 grid" style={{ gridTemplateColumns: `repeat(${tiers.length}, minmax(0, 1fr))` }}>
          {tiers.map((t, i) => (
            <li key={t.id} aria-current={me?.i === i || undefined} className="min-w-0 pr-5">
              <TierText tier={t} here={me?.i === i} symbol={game.symbol} />
            </li>
          ))}
        </ol>
      </div>

      <ol className="mt-6 space-y-5 lg:hidden">
        {tiers.map((t, i) => (
          <li key={t.id} aria-current={me?.i === i || undefined} className="flex gap-3">
            <span aria-hidden className="grid h-7 w-6 shrink-0 place-items-center">
              {me?.i === i ? <CoinLogo src={game.logo} size={24} /> : <span className={cx('size-3 rounded-full', me && i < me.i ? 'bg-ink' : 'bg-line dark:bg-ink-3')} />}
            </span>
            <TierText tier={t} here={me?.i === i} symbol={game.symbol} />
          </li>
        ))}
      </ol>
    </Card>
  )
}

function TierText({ tier, here, symbol }: { tier: Tier; here: boolean; symbol: string }) {
  const perks = perksOf(tier)
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-lg">{tier.name}</h3>
        {here && <span className="text-[13px] font-semibold text-ink">You are here</span>}
      </div>
      <p className="num text-[13px] text-ink-2">{tier.minHold === 0 ? 'Everyone' : `Hold ${coins(tier.minHold)} ${symbol}`}</p>
      <p className="mt-1.5 text-[15px] text-ink-2">{perks.length ? perks.join(', ') : 'The full game'}</p>
    </div>
  )
}

export function Leaderboard({ game, wallet, bare }: { game: GameDetail; wallet: string | null; /** Inside a sheet, which brings its own surface and title. */ bare?: boolean }) {
  const { rewards } = game.economy
  const pot = (game.treasury.usd * rewards.dailyTreasuryPercent) / 100
  const Shell = bare ? 'div' : Card

  return (
    <Shell>
      {!bare && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h3 className="text-xl">Today&apos;s leaderboard</h3>
          {game.nextRewardAt && <span className="text-[13px] font-semibold">Rewards <Until ts={game.nextRewardAt} due="in a moment" /></span>}
        </div>
      )}
      <p className="mt-2 text-[15px] text-ink-2">
        {!rewards.enabled || rewards.dailyTreasuryPercent === 0 ? 'The creator has rewards switched off. Scores still count for bragging.'
          : (
            <>
              The top {rewards.winners} share {rewards.dailyTreasuryPercent}% of the treasury{pot >= 0.01 ? `, about ${usd(pot)}` : ''}{bare && game.nextRewardAt ? <>, <Until ts={game.nextRewardAt} due="in a moment" /></> : null}.
              {rewards.minHoldToWin > 0 && ` Winners must hold ${coins(rewards.minHoldToWin)} ${game.symbol}.`}
              {game.nextRewardAt === null && ' Payouts are not switched on yet.'}
            </>
          )}
      </p>
      {game.leaderboard.length === 0 ? (
        <div className="flex flex-col items-center gap-3 pb-2 pt-6 text-center">
          <Image src="/brand/empty.png" alt="" width={98} height={110} />
          <p className="text-[15px] text-ink-2">No ranked runs yet today. The first one takes the top spot.</p>
        </div>
      ) : (
        <>
        <div aria-hidden className="mt-4 flex justify-between text-[13px] text-ink-3"><span>Player</span><span>{game.scoreLabel}</span></div>
        <ol className="-mx-3 mt-1">
          {game.leaderboard.map((r, i) => {
            const mine = r.wallet === wallet
            return (
              <li key={`${r.wallet}-${i}`} className={cx('num flex h-11 items-center gap-3 rounded-xl px-3 text-[15px]', mine && 'bg-sunken dark:bg-line/60')}>
                <span className="w-5 shrink-0 text-ink-3">{i + 1}</span>
                <span className={cx('min-w-0 flex-1 truncate', mine && 'font-semibold')}>{mine ? 'You' : shortAddress(r.wallet)}</span>
                <span className="truncate text-[13px] text-ink-2">{r.tier}</span>
                <span className="min-w-14 shrink-0 text-right font-display text-[17px] font-semibold">{coins(r.score)}</span>
              </li>
            )
          })}
        </ol>
        </>
      )}
    </Shell>
  )
}
