'use client'

import Link from 'next/link'
import { Button, cx } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { coins } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import type { PrizeBack } from '@/lib/fair-wire'
import { describePerks, listed } from '@/lib/rules'
import type { Coming as ComingCoins, GameDetail, PlayerState } from '@/lib/types'
import { Ago, CoinAmount, CoinLogo, TimeLeft } from './bits'
import { allDay, pays, waysOf } from './earn'
import { useEarned } from './use-earned'
import { useProblem } from './use-player'

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const total = (rows: { coins: number }[]) => rows.reduce((n, c) => n + c.coins, 0)

/** Everything a player has in this game: coins, tier, groups, badges, and what is on its way. */
export function YouCard({ game, player, onGet, className }: { game: GameDetail; player: PlayerState | null; onGet: (wholeCoins: number) => void; className?: string }) {
  const wallet = useWallet()
  const problem = useProblem()
  const { earned } = useEarned()
  const known = player !== null && player.wallet !== null
  const tiers = game.economy.tiers
  const next = known ? tiers.find((t) => t.minHold > player.balance) : tiers[1]
  const terms = { symbol: game.symbol, economy: game.economy }

  if (!known) {
    return (
      <aside aria-label="You in this game" className={cx('rounded-card bg-surface p-5 sm:p-7', className)}>
        <h2 className="text-2xl">Your place in it</h2>
        <p className="num mt-2 text-ink-2">Play without a wallet as often as you like. With one, your scores are ranked{waysOf(game).some(pays) && `, and you can earn ${game.symbol}`}.{next && ` Holding ${coins(next.minHold)} ${game.symbol} makes you ${next.name}.`}</p>
        <Button tone="ink" className="mt-5" busy={wallet.connecting} onClick={() => wallet.signIn().catch(problem)}>Connect wallet</Button>
      </aside>
    )
  }
  // Everybody is in the first tier, so it says nothing about this player.
  const are = [...(player.tier.minHold > 0 ? [player.tier.name] : []), ...player.groups]
  const paid = earned?.games.find((g) => g.game.mint === game.mint)?.paid ?? 0
  const sent = player.coming, looked = (player.back ?? []).filter((b) => b.state === 'open')
  const owned = game.economy.items.filter((i) => (player.inventory[i.id] ?? 0) > 0)
  return (
    <aside aria-label="You in this game" className={cx('rounded-card bg-surface p-5 sm:p-7', className)}>
      <div className="flex items-center gap-3.5">
        <CoinLogo src={game.logo} size={48} />
        <div className="min-w-0">
          <h2 className="num truncate text-2xl leading-tight!">{coins(player.balance)} {game.symbol}</h2>
          <p className="text-[15px] text-ink-2 [overflow-wrap:anywhere]">{are.length ? `You are ${listed(are)}` : 'In your wallet'}</p>
        </div>
      </div>
      <dl className="mt-5 space-y-3.5 text-[15px]">
        <Row label="You play with">{upper(describePerks(player.tier.perks, terms) === 'no perks' ? 'the full game' : describePerks(player.tier.perks, terms))}</Row>
        {owned.length > 0 && <Row label="You own">{listed(owned.map((i) => (player.inventory[i.id]! > 1 ? `${i.name} (${player.inventory[i.id]})` : i.name)))}</Row>}
        {player.badges.length > 0 && <Row label={player.badges.length === 1 ? 'Badge' : 'Badges'}>{listed(player.badges)}</Row>}
        {paid > 0 && <Row label="You have earned here"><CoinAmount logo={game.logo} amount={coins(paid)} symbol={game.symbol} /></Row>}
        {total(sent) >= 1 && <Row label={game.payoutsPaused ? 'Paid when payouts run again' : 'On its way'}><CoinAmount logo={game.logo} amount={`${sent.some((c) => c.upTo) ? 'up to ' : ''}${coins(total(sent))}`} symbol={game.symbol} /></Row>}
        {looked.length > 0 && <Row label={looked.length === 1 ? 'A person looks at a run of yours' : `A person looks at ${looked.length} runs of yours`}><CoinAmount logo={game.logo} amount={`up to ${coins(total(looked))}`} symbol={game.symbol} /><span className="mt-0.5 block text-ink-2">Under “Earn” you can read why.</span></Row>}
      </dl>
      {earned && earned.games.length > 0 && <Link href="/earned" className="mt-3 inline-flex min-h-10 items-center text-[15px] font-semibold text-ink-2 underline decoration-line decoration-2 underline-offset-4 hover:text-ink">What you earned in all games</Link>}
      {next && (
        <div className="mt-5 border-t border-line pt-5">
          <p className="num text-[15px] text-ink-2"><span className="font-semibold text-ink">{coins(next.minHold - player.balance)} more</span> makes you {next.name}: {describePerks(next.perks, terms)}.</p>
          <Button className="mt-3.5" onClick={() => onGet(next.minHold - player.balance)}>Get {game.symbol}</Button>
        </div>
      )}
    </aside>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="text-[13px] text-ink-3">{label}</dt><dd className="num [overflow-wrap:anywhere]">{children}</dd></div>
}

/** Runs that would have won and did not come out the same when we played them again, with what happened to each. off: one that has only fallen off a board so far. */
export function LookedAt({ runs = [], off, game, bare }: { runs?: PrizeBack[]; off?: PlayerState['off']; game: Pick<GameDetail, 'logo' | 'symbol'>; bare?: boolean }) {
  if (!runs.length && !off) return null
  const title = runs.some((r) => r.state === 'open') ? 'A person looks at your run' : runs.length ? 'Runs we looked at' : 'Your run is on no board right now'
  return (
    <section aria-label={title} className={cx(!bare && 'rounded-card bg-surface p-5 sm:p-7')}>
      <h2 className={bare ? 'text-xl' : 'text-2xl'}>{title}</h2>
      <ul className="mt-3 divide-y divide-line">
        {off && <li className="num py-3"><span className="block">Your run with {coins(off.score)} {off.score === 1 ? 'point' : 'points'}</span><span className="mt-1 block max-w-[62ch] text-[15px] text-ink-2">{off.line}</span></li>}
        {runs.map((r) => (
          <li key={`${r.at}-${r.text}`} className="num py-3">
            <span className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
              <span className="min-w-0 [overflow-wrap:anywhere]">{r.text}</span>
              <span className="flex items-center gap-4"><Ago ts={r.at} className="text-[15px] text-ink-3" /><CoinAmount logo={game.logo} amount={`${r.state === 'open' ? 'up to ' : ''}${coins(r.coins)}`} symbol={game.symbol} /></span>
            </span>
            <span className="mt-1 block max-w-[62ch] text-[15px] text-ink-2">{r.line}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Every payment that is on its way to this player, with the reason and the time. */
export function Coming({ coming, game, paused, bare }: {
  coming: ComingCoins[]; game: Pick<GameDetail, 'logo' | 'symbol'>
  /** Payouts are stopped for a while, so there is no time to name. */ paused: boolean
  /** Inside a sheet or a card there is already a surface. */ bare?: boolean
}) {
  const title = paused ? 'Waits until payouts run again' : 'On its way to you'
  return (
    <section aria-label={title} className={cx(!bare && 'rounded-card bg-surface p-5 sm:p-7')}>
      <h2 className={bare ? 'text-xl' : 'text-2xl'}>{title}</h2>
      <ul className="mt-3 divide-y divide-line">
        {coming.map((c, i) => (
          <li key={i} className="num flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
            <span className="min-w-0 [overflow-wrap:anywhere]">{c.text}</span>
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="text-[15px] text-ink-3">{c.needs ?? (c.at > serverNow() ? <>{paused && (allDay(c.at) ? 'the day ends ' : 'this part ends ')}in <TimeLeft ts={c.at} /></> : !paused && 'any moment')}</span>{c.coins >= 1 ? <CoinAmount logo={game.logo} amount={`${c.upTo ? 'up to ' : ''}${coins(c.coins)}`} symbol={game.symbol} /> : <span>the pot is still empty</span>}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
