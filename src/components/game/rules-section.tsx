'use client'

import { useState, type ReactNode } from 'react'
import { MiniBar, POT_FILL } from '@/components/rules/split-bar'
import { PotIcon } from '@/components/rules/icons'
import { feeShares, percentOf, PRIZES_LATER } from '@/lib/prizes'
import { ofTrades } from '@/lib/split'
import { TogetherRules } from '@/components/together/page-bits'
import { Button, cx } from '@/components/ui'
import { coins, usd } from '@/lib/client'
import { describeGroup, describePerks, describeRule, describeRulePay, describeSplit } from '@/lib/rules'
import { POT_IDS, POTS, type GameDetail, type PlayerState, type PotId, type PublicConfig } from '@/lib/types'
import { Ago, CoinLogo, GoTo, SectionHead, TimeLeft, together } from './bits'
import { HUNDRED, isFresh } from './first-day'
import { CheckIcon, SparkIcon } from './icons'

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** The rulebook of the game as its players see it. Every sentence comes from src/lib/rules.ts. */
export function RulesSection({ game, config, player, payouts, onGet }: { game: GameDetail; config: PublicConfig | undefined; player: PlayerState | null; payouts: boolean | undefined; onGet: (wholeCoins: number) => void }) {
  const { tiers, groups } = game.economy
  const nothing = activeRules(game).length === 0 && tiers.length === 1 && groups.length === 0
  return (
    <div className="space-y-16">
      <Treasury game={game} config={config} payouts={payouts} />
      <TogetherRules game={game} />
      {nothing ? (
        <section><SectionHead title="No rules yet">The creator has not written a rule, and nobody gets anything extra. Everybody plays the same game. As soon as that changes, you can read it here.</SectionHead></section>
      ) : (
        <>
          <RuleList game={game} payouts={payouts} />
          <Players game={game} player={player} onGet={onGet} />
        </>
      )}
      {(!nothing || game.changes.length > 0) && <Changes game={game} />}
    </div>
  )
}

// ---- Money ------------------------------------------------------------------------

/** What a pot has done so far, or what it is waiting for. */
function didLine(pot: PotId, { treasury: t, symbol, contests }: GameDetail): string {
  switch (pot) {
    case 'prizes': return t.done.prizeCoins > 0 ? `Players have earned ${coins(t.done.prizeCoins)} ${symbol} so far.` : 'Nothing paid out yet.'
    case 'events': {
      const event = contests.find((c) => c.every === 'event')
      return !event ? 'Saved until the creator plans an event.' : event.state === 'running' ? `${event.name} is on now. The rest is saved for the next one.` : `Saved for ${event.name}.`
    }
    case 'build': return t.done.buildUsd >= 0.01 ? `Paid ${usd(t.done.buildUsd)} for building so far.` : 'Nothing paid for building yet.'
    case 'burn': return t.done.burnedCoins > 0 ? `Took ${coins(t.done.burnedCoins)} ${symbol} out of the supply for good.` : 'No buyback yet.'
  }
}

/** The same before there is any money: what the pot is for. */
const willLine = (pot: PotId, game: GameDetail): string => pot === 'events' ? didLine(pot, game)
  : { prizes: `For contests, and for rules that pay ${game.symbol}.`, build: 'Extra money for the AI, so that the game grows faster.', burn: `Buys ${game.symbol} on the market and takes it out of the supply for good.` }[pot]

export function Treasury({ game, config, payouts }: { game: GameDetail; config: PublicConfig | undefined; payouts: boolean | undefined }) {
  const { treasury: t } = game
  const { fees, shop } = game.economy.treasury
  const used = POT_IDS.filter((p) => fees[p] > 0 || (p !== 'build' && shop[p] > 0) || t.pots[p].usd >= 0.01)
  /** What the treasury gets of a trade from the first version on. */
  const bps = feeShares(game.fees, config).treasury, ours = game.origin === 'launched'
  // Before the first trade there would be a zero in every pot. What a trade does is known already.
  const fresh = isFresh(game) && t.usd < 0.01, open = game.prizes.open
  return (
    <section>
      <SectionHead title="Where the money goes" aside={!fresh && <p className="num text-[17px] text-ink-2">Holds <span className="font-display text-2xl font-semibold text-ink">{usd(t.usd)}</span>, earned {usd(t.earnedUsd)}</p>}>
        {!ours ? 'The trading fees of this coin go to the wallet that launched it. The treasury holds what is sent to it and what players spend in the shop, and this is what it is for.'
          : !open ? `Until the AI has built the first version, everything this game gets from trading pays the AI. After that, ${percentOf(bps)} of every trade goes to the treasury of this game. This is what the creator wants to do with it.`
          : fresh ? `Of every ${HUNDRED} that people trade, ${usd(ofTrades(100, 100, bps))} goes to the treasury of this game. This is what the creator wants to do with it.` : 'A part of every trade goes to the treasury of this game, and the creator decides what it is for.'}
      </SectionHead>
      <MiniBar parts={fees} className="h-5!" />
      <ul className={cx('num mt-6 grid gap-x-10 gap-y-6 sm:grid-cols-2', used.length >= 4 ? 'lg:grid-cols-4' : used.length === 3 && 'lg:grid-cols-3')}>
        {used.map((p) => (
          <li key={p} className="flex gap-3.5">
            <span className={cx('grid size-10 shrink-0 place-items-center rounded-[14px] text-white', POT_FILL[p])}><PotIcon pot={p} /></span>
            <div className="min-w-0">
              <h3 className="text-lg leading-tight">{POTS[p].name}{fees[p] > 0 && <span className="font-sans font-normal text-ink-3"> {fees[p]}%</span>}</h3>
              <p className="mt-0.5 font-display text-2xl font-semibold leading-tight">{!fresh ? usd(t.pots[p].usd) : fees[p] > 0 && !ours ? <span className="font-sans text-[17px] font-normal">Empty so far</span> : fees[p] > 0 ? <>{usd(ofTrades(fees[p], 100, bps))} <span className="font-sans text-[15px] font-normal text-ink-2">of {HUNDRED} traded</span></> : <span className="font-sans text-[17px] font-normal">From the shop</span>}</p>
              <p className="mt-1 max-w-[46ch] text-[15px] text-ink-2">{fresh ? willLine(p, game) : didLine(p, game)}</p>
            </div>
          </li>
        ))}
      </ul>
      {!!game.buybacks?.length && (
        <div className="mt-9 border-t border-line pt-6">
          <h3 className="text-lg">When coins are bought back</h3>
          <ul className="mt-4 grid gap-x-12 gap-y-6 sm:grid-cols-2">
            {game.buybacks.map((b) => (
              <li key={b.id} className="num min-w-0">
                <p className="max-w-[52ch] text-pretty [overflow-wrap:anywhere]">{b.text}</p>
                {b.part !== undefined && <div aria-hidden className="mt-2.5 h-2 overflow-hidden rounded-full bg-sunken dark:bg-line"><div className="h-full rounded-full bg-pot-burn transition-[width] duration-700" style={{ width: `${Math.round(Math.min(Math.max(b.part, 0), 1) * 100)}%` }} /></div>}
                {b.next && <p className="mt-1.5 text-[15px] text-ink-3">{b.next}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {game.shop.length > 0 && <p className="num mt-6 max-w-[70ch] text-[15px] text-ink-2">{describeSplit(shop, 'shop')}</p>}
      {payouts === false && <p className="mt-6 text-[15px] font-medium">Payouts are switched off on this site at the moment. Everything stays in the treasury until they are on.</p>}
    </section>
  )
}

// ---- Rules -------------------------------------------------------------------------

/** One rule and whether it works already. */
export function RuleLine({ rule, game, brief }: { rule: GameDetail['economy']['rules'][number]; game: GameDetail; /** Only says so when it does not work yet. */ brief?: boolean }) {
  const over = !!game.closedRules?.includes(rule.id), waits = over || game.waitingRules.includes(rule.id)
  return (
    <li className="flex gap-3.5">
      <span aria-hidden className={cx('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', waits ? 'bg-sunken text-ink-2 dark:bg-line' : 'bg-up-soft text-up')}>{waits ? <SparkIcon className="size-4" /> : <CheckIcon className="size-4" />}</span>
      <div className="min-w-0">
        <p className="num max-w-[60ch] text-lg leading-snug [overflow-wrap:anywhere] sm:text-xl sm:leading-snug">{describeRule(rule, game)}</p>
        {(waits || !brief) && <p className="mt-1 text-[15px] text-ink-3">{over ? 'Its time is over.' : waits ? 'Not in the game yet. It comes with the next build.' : !game.prizes.open && rule.then.some((t) => t.do === 'coins') ? 'Pays coins once the first version is built' : 'Works now'}</p>}
      </div>
    </li>
  )
}

export const activeRules = (game: GameDetail) => game.economy.rules.filter((r) => r.on)

function RuleList({ game, payouts }: { game: GameDetail; payouts: boolean | undefined }) {
  const rules = activeRules(game)
  const pays = rules.some((r) => r.then.some((t) => t.do === 'coins')) ? describeRulePay(game.economy.treasury, game.symbol) : null
  return (
    <section>
      <SectionHead title="What happens when">{rules.length ? undefined : 'The creator has not written a rule for this game yet. It plays the way it was built.'}</SectionHead>
      {rules.length > 0 && <ul className={cx('grid gap-x-12 gap-y-7', rules.length > 3 && 'lg:grid-cols-2')}>{rules.map((r) => <RuleLine key={r.id} rule={r} game={game} />)}</ul>}
      {pays && payouts !== false && <p className="num mt-7 max-w-[70ch] text-[15px] text-ink-2">{!game.prizes.open && `${PRIZES_LATER} Until then no rule pays coins. `}{pays}{game.rulePot?.older && <> This counts from the next payment, in <TimeLeft ts={game.rulePot.endsAt} />.</>}</p>}
    </section>
  )
}

// ---- Who gets what --------------------------------------------------------------------

function Players({ game, player, onGet }: { game: GameDetail; player: PlayerState | null; onGet: (wholeCoins: number) => void }) {
  const { tiers, groups } = game.economy
  const known = player !== null && player.wallet !== null
  const here = known ? tiers.findLastIndex((t) => player.balance >= t.minHold) : -1
  const following = known ? tiers[here + 1] : undefined
  if (tiers.length === 1 && groups.length === 0) {
    return (
      <section>
        <SectionHead title="Who gets what">Everybody plays the same game. The creator has not set up tiers for holders or groups of players.</SectionHead>
      </section>
    )
  }
  return (
    <section>
      <SectionHead title="Who gets what">{tiers.length > 1 ? `Holding ${game.symbol} is enough. Nothing is locked, and a tier goes when the coins do.` : 'Some players get something extra.'}</SectionHead>
      <ol className="space-y-2">
        {tiers.map((t, i) => (
          <Kind key={t.id} name={t.name} mark={here === i ? <CoinLogo src={game.logo} size={36} /> : undefined} here={here === i} on={i <= here}
            who={t.minHold ? `Hold ${coins(t.minHold)} ${game.symbol}` : 'Open to everyone'} gets={describePerks(t.perks, game)}
            aside={following?.id === t.id ? <Button size="sm" className="h-10!" onClick={() => onGet(t.minHold - player!.balance)}>Get {coins(t.minHold - player!.balance)} more</Button> : undefined} />
        ))}
        {groups.map((g) => {
          const mine = known && player.groups.includes(g.name)
          return <Kind key={g.id} name={g.name} here={mine} on={mine} group who={describeGroup(g, game, game.handPicked[g.id])} gets={describePerks(g.perks, game)} />
        })}
      </ol>
    </section>
  )
}

function Kind({ name, who, gets, here, on, group, mark, aside }: { name: string; who: string; gets: string; here: boolean; on: boolean; group?: boolean; mark?: ReactNode; aside?: ReactNode }) {
  return (
    <li aria-current={here || undefined} className={cx('grid grid-cols-[36px_minmax(0,1fr)] items-center gap-x-4 gap-y-1 rounded-[22px] px-4 py-4 sm:grid-cols-[36px_minmax(0,1fr)_minmax(0,1fr)_auto] sm:px-5', here ? 'bg-surface' : 'bg-sunken/70 dark:bg-surface/50')}>
      <span aria-hidden className="grid size-9 place-items-center">{mark ?? <span className={cx('grid size-7 place-items-center rounded-full', on ? 'bg-ink text-bg' : 'bg-line text-transparent')}><CheckIcon className="size-4" /></span>}</span>
      <div className="min-w-0">
        <h3 className="text-xl leading-tight [overflow-wrap:anywhere]">{name}{here && <span className="ml-2 font-sans text-[15px] font-semibold text-up">{group ? 'You are one' : 'You are here'}</span>}</h3>
        <p className="num mt-0.5 text-[15px] text-ink-2">{who}</p>
      </div>
      <p className="num text-[17px] max-sm:col-start-2">{gets === 'no perks' ? <span className="text-ink-2">The full game</span> : upper(gets)}</p>
      {aside && <div className="max-sm:col-start-2 max-sm:mt-2">{aside}</div>}
    </li>
  )
}

// ---- Changes ---------------------------------------------------------------------------

const FIRST = 5
function Changes({ game }: { game: GameDetail }) {
  const [all, setAll] = useState(false)
  const { changes } = game
  return (
    <section>
      <SectionHead title="What changed">{changes.length ? 'Everything the creator changed about the money, the rules, the players and the shop, newest first.' : 'Nothing since the launch. If the creator changes a rule, a price or where the money goes, it is written here.'}</SectionHead>
      <ol className="num">
        {changes.slice(0, all ? undefined : FIRST).map((c, i, list) => (
          <li key={`${c.ts}-${i}`} className={cx('grid gap-x-6 sm:grid-cols-[110px_minmax(0,1fr)]', together(c, list[i - 1]) ? 'pb-3.5' : 'border-t border-line py-3.5')}>
            {!together(c, list[i - 1]) && <Ago ts={c.ts} className="text-[15px] text-ink-3" />}
            <span className="max-w-[75ch] sm:col-start-2 [overflow-wrap:anywhere]">{c.text}</span>
          </li>
        ))}
      </ol>
      {changes.length > FIRST && !all && <Button className="mt-4" onClick={() => setAll(true)}>Show all {changes.length} changes</Button>}
    </section>
  )
}

/** For the overview: the first few rules, or what the game has instead. */
export function RulesDigest({ game, onGo, className }: { game: GameDetail; onGo: () => void; className?: string }) {
  const rules = activeRules(game)
  if (rules.length === 0) return null
  return (
    <section className={className}>
      <SectionHead title="The creator’s rules" aside={<GoTo onClick={onGo}>{rules.length > 3 ? `All ${rules.length} rules` : 'More about the rules'}</GoTo>} />
      <ul className="space-y-5">{rules.slice(0, 3).map((r) => <RuleLine key={r.id} rule={r} game={game} brief />)}</ul>
    </section>
  )
}
