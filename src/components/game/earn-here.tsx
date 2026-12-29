'use client'

import type { ReactNode } from 'react'
import { Button, cx, Meter } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { coins, usd } from '@/lib/client'
import { howFar, PRIZES_LATER } from '@/lib/prizes'
import type { GameDetail, PlayerState } from '@/lib/types'
import { CoinLogo, StillLeft, TimeLeft } from './bits'
import { restLine, toWin } from './contest-lines'
import { cents, earnTitle, firstOfEach, hadIt, holdLine, pays, ruleIsComing, standingIn, waysOf, type Way } from './earn'
import { CalendarIcon, CheckIcon, PeopleIcon, SparkIcon, TrophyIcon } from './icons'
import { useProblem } from './use-player'

const LOOK = {
  event: { icon: CalendarIcon, tone: 'bg-pot-events text-white' },
  contest: { icon: TrophyIcon, tone: 'bg-pot-prizes text-white' },
  match: { icon: PeopleIcon, tone: 'bg-pot-prizes text-white' },
  rule: { icon: SparkIcon, tone: 'bg-ink text-bg' },
} as const

export function WayIcon({ kind, className }: { kind: Way['kind']; className?: string }) {
  const { icon: Icon, tone } = LOOK[kind]
  return <span aria-hidden className={cx('grid size-7 shrink-0 place-items-center rounded-[10px]', tone, className)}><Icon className="size-4" /></span>
}

/** One way to earn: what for, how much is there now, and how long. */
export function WayLine({ way, game, player }: { way: Way; game: Pick<GameDetail, 'symbol' | 'logo' | 'economy' | 'creator'>; player: PlayerState | null }) {
  const had = hadIt(game, way, player)
  return (
    <div className="flex gap-3">
      <WayIcon kind={way.kind} className="mt-1 size-8" />
      <div className="num min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-3">
          <span className="line-clamp-2 min-w-0 font-semibold leading-snug [overflow-wrap:anywhere]">{way.name}</span>
          <span className="flex shrink-0 items-baseline gap-1 font-display text-[17px] font-semibold">
            {way.coins === null ? usd(cents(way.usd)) : <>{way.coins > 0 && <span className="font-sans text-[13px] font-normal text-ink-2">up to</span>}<CoinLogo src={game.logo} size={18} className="self-center" />{coins(way.coins)}<span className="sr-only"> {game.symbol}</span></>}
          </span>
        </p>
        <p className="flex items-baseline justify-between gap-3 text-[13px] leading-snug text-ink-2">
          <span className="line-clamp-2 min-w-0">{way.who}{had && <>. <span className="font-semibold text-ink">{had}</span></>}</span>
          <span className="shrink-0">{pays(way) ? <>{way.coins !== null && `${usd(cents(way.usd))}, `}{way.endsAt === null ? 'now' : <StillLeft ts={way.endsAt} brief={way.coins !== null} />}</> : way.small ? 'too little to send yet' : 'pot still empty'}</span>
        </p>
        {way.cap && <p className="mt-1 text-[13px] leading-snug text-ink-2">{way.cap.line}</p>}
      </div>
    </div>
  )
}

/** Why nothing can be earned at this moment, in one honest line. */
export function NothingOn({ game, payouts, titled }: { game: GameDetail; payouts: boolean | undefined; /** A title above it says already that there is nothing. */ titled?: boolean }) {
  const start = titled ? '' : 'Nothing right now. '
  if (payouts === false) return <>Payouts are switched off on this site right now, so no game pays coins. Scores still count for the board.</>
  if (!game.hasGame) return <>There is no game for this coin yet, so there is nothing to win.</>
  if (!game.prizes.open) return <>{PRIZES_LATER} {howFar(game.prizes)}</>
  const next = game.contests.filter((c) => c.state === 'waiting').toSorted((a, b) => a.startsAt - b.startsAt)[0]
  if (next) return <>{start}<span className="font-semibold text-ink">{next.name}</span> starts in <TimeLeft ts={next.startsAt} />{toWin(next) >= 0.01 && `, with about ${usd(cents(next.prizeUsd))} in prizes`}.</>
  if (ruleIsComing(game)) return <>{start}A rule that pays {game.symbol} is set, and it works as soon as the AI has built it.</>
  const prize = game.together?.ways.some((w) => w.way === 'versus') && game.economy.treasury.matchPrize
  if (prize) return <>{start}Whoever wins a match against others gets up to {prize.share}% of the prize pot, and there is too little in it now. Every trade fills it.</>
  return <>{start}The creator has not set up a contest, an event or a rule that pays {game.symbol}.</>
}

const LINK = '-my-2 rounded-md py-2 font-semibold text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink'

/** What this visitor still needs to be paid, with the button for it. */
export function Needs({ game, ways, player, onGet, roomy, className }: {
  game: GameDetail; ways: Way[]; player: PlayerState | null; onGet: (wholeCoins: number) => void
  /** Has room for a button of its own to connect. */ roomy?: boolean; className?: string
}) {
  const wallet = useWallet()
  const problem = useProblem()
  const at = standingIn(game, ways, player)
  const hold = holdLine(ways, game.symbol)
  // A new wallet needs a small deposit before it can hold a coin, and a tiny prize is not worth that. See payPending().
  const tiny = ways.some((w) => w.minHold === 0) && !player?.balance && ` A very small prize waits until you hold some ${game.symbol}.`
  const dollars = hold && hold.most * game.pool.priceUsd
  const line = (text: ReactNode, action?: ReactNode) => (
    <div className={cx('num flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-[14px] leading-snug text-ink-2', className)}><p className="min-w-0 max-w-[62ch] flex-1 basis-56">{text}</p>{action}</div>
  )
  switch (at.is) {
    case 'nobody': return line(
      <>Playing is free. To be paid, {roomy ? 'connect a wallet' : <button type="button" disabled={wallet.connecting} onClick={() => wallet.signIn().catch(problem)} className={LINK}>connect a wallet</button>} before the run{hold && <> and hold <span className="font-semibold text-ink">{hold.text}</span>{dollars! >= 0.01 && ` (${hold.text.includes(' to ') ? 'up to ' : ''}${usd(dollars!)})`} until the payout</>}.{tiny}</>,
      roomy && <Button size="sm" tone="ink" className="h-10! shrink-0" busy={wallet.connecting} onClick={() => wallet.signIn().catch(problem)}>Connect wallet</Button>)
    case 'creator': return line('This wallet launched the game, so it cannot earn here.')
    case 'rests': return line(restLine(at.from))
    case 'short': return line(
      <>To be paid you need <span className="font-semibold text-ink">{coins(at.need)} {game.symbol}</span> in your wallet until the payout. You have {coins(player!.balance)}.</>,
      <Button size="sm" tone={roomy ? 'ink' : undefined} className="h-10! shrink-0" onClick={() => onGet(at.more)}>Get {coins(at.more)} more</Button>)
    case 'ready': return line(<><CheckIcon className="mr-1 inline-block size-4 align-[-3px] text-up" />Your runs count.{at.need > 0 && ` Keep ${coins(at.need)} ${game.symbol} in your wallet until the payout.`}{tiny}</>)
  }
}

const SHOWN = 3

/** The one place near the top that says what can be earned here at this moment, and what it takes. */
export function EarnHere({ game, player, payouts, onMore, onGet, className }: {
  game: GameDetail; player: PlayerState | null; payouts: boolean | undefined; onMore: () => void; onGet: (wholeCoins: number) => void; className?: string
}) {
  const ways = firstOfEach(waysOf(game))
  return (
    <section aria-labelledby="earn" className={cx('rounded-card bg-surface p-5 sm:p-6', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="earn" className="text-xl [overflow-wrap:anywhere]">{earnTitle(game)}</h2>
        <button type="button" onClick={onMore} className="-my-2 shrink-0 rounded-md py-2 text-[14px] font-medium text-ink-2 hover:text-ink">{ways.length > SHOWN ? `All ${ways.length} ways` : 'Details'}</button>
      </div>
      {ways.length === 0 ? (
        <>
          <p className="num mt-2 text-[15px] text-ink-2"><NothingOn game={game} payouts={payouts} /></p>
          {payouts !== false && game.hasGame && !game.prizes.open && game.prizes.state === 'waiting' && game.prizes.progress < 1 && <Meter value={game.prizes.progress} label="Money for the first version" className="mt-3" />}
        </>
      ) : (
        <>
          <ul className="mt-3.5 space-y-3">{ways.slice(0, SHOWN).map((w) => <li key={`${w.kind}-${w.id}`}><WayLine way={w} game={game} player={player} /></li>)}</ul>
          <Needs game={game} ways={ways} player={player} onGet={onGet} className="mt-4 border-t border-line pt-3.5" />
        </>
      )}
    </section>
  )
}
