'use client'

import { useRef, useState, type ReactNode } from 'react'
import { Button, cx } from '@/components/ui'
import { coins, usd } from '@/lib/client'
import { blankEconomy, describeContest, describeSplit, TREASURY_PLANS, type TreasuryPlan } from '@/lib/rules'
import type { PotId, Treasury } from '@/lib/types'
import { Buybacks } from './buybacks'
import { asItRuns, askedNow, itself, useDesk } from './context'
import { Contests } from './contests'
import { Part } from './entry'
import { Events } from './events'
import { TextButton } from './fields'
import { PotIcon, TickIcon } from './icons'
import { MatchPrizePart } from '../together/match-prize'
import { feeShares, newCoinShares, percentOf } from '@/lib/prizes'
import { likeTrades, ofTrades } from '@/lib/split'
import { MiniBar, SplitBar } from './split-bar'

const TRADED = 10_000
const SPENT = 10_000

/** Every cent counts here, so amounts always have two decimals. */
const cents = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function Money() {
  const desk = useDesk(), { book, change, game } = desk
  const t = book.economy.treasury, auto = itself(desk), runs = asItRuns(desk).treasury
  // From the first version on. Until then all of it pays the AI.
  const bps = (game.live ? feeShares(game.live.fees, game.config) : newCoinShares(game.config)).treasury, open = !!game.live?.prizes.open, registered = game.live?.origin === 'registered'
  // Whoever moves anything here has decided, also when everything is saved in the end.
  const set = (next: Partial<Treasury>) => change({ treasury: { ...t, ...next, own: true } })
  const byItself = () => { const { own: _own, ...rest } = t; setOwn({}); change({ treasury: { ...rest, ...pickSplit(blankEconomy().treasury) } }) }
  // Everything into the savings is what a game does when nobody decided. That is no decision to show off.
  const [own, setOwn] = useState<{ fees?: true; shop?: true }>({})
  /** The bar that was just asked for. The button that did it is gone, so the focus goes there. */
  const [asked, setAsked] = useState<'fees' | 'shop' | null>(null)
  const decided = { fees: own.fees || t.own || t.fees.events < 100, shop: own.shop || t.own || t.shop.events < 100 }
  return (
    <>
      <Part title={registered ? 'What should happen with the money in the treasury?' : `Of every trade, ${percentOf(bps)} goes to the treasury of your game. What should happen with it?`}
        text={`${registered ? 'The trading fees of this coin go to your wallet. This divides what you send to the treasury.' : `When people trade ${usd(TRADED)} of ${game.symbol}, that is ${cents((TRADED * bps) / 10_000)}.`}${open || registered ? '' : ' It starts when the AI has built the first version of your game. Until then everything pays the AI.'}${decided.fees ? ' Drag the dividers, or use the buttons.' : ''}`}>
        <Plans current={t} decided={!!decided.fees} onUse={(plan) => { setOwn({ fees: true, shop: true }); set(plan.treasury) }} />
        {auto ? (
          <Undecided pot="burn" text={<>Until you decide, it runs by itself: {describeSplit(runs.fees, 'fees')}{askedNow(desk).length ? ' The contests of your description pay the prizes.' : runs.contests.length > t.contests.length && ' The best players of every day win the prizes.'}</>}>
            <TextButton onClick={() => { change({ treasury: runs, rules: asItRuns(desk).rules }); setAsked('fees') }}>Divide it myself</TextButton>
            <TextButton onClick={() => set({})}>Save all of it for events</TextButton>
          </Undecided>
        ) : !decided.fees ? <Undecided text="Nothing is decided yet. Until then, all of it is saved for events."><TextButton onClick={() => { setOwn({ ...own, fees: true }); setAsked('fees') }}>Divide it myself</TextButton></Undecided>
          : <div className="mt-6"><SplitBar focus={asked === 'fees'} label="Where the treasury’s fees go" parts={t.fees} onChange={(fees) => set({ fees })} column={`of ${usd(TRADED)} traded`} amount={(p) => cents(ofTrades(p, TRADED, bps))} />{!game.live && <TextButton className="mt-2" onClick={byItself}>Let it run by itself instead</TextButton>}</div>}
      </Part>

      <Part title="And the coins from the shop?" text={`Every ${game.symbol} that players spend in the shop comes back to your game. This is where it goes.`}>
        {auto || (!game.live && !decided.shop) ? <Undecided pot="burn" text="These go the same way by themselves, until you decide."><></></Undecided> : !decided.shop ? (
          <Undecided text="Not decided yet either, so these coins are saved for events too.">
            {t.fees.events + t.fees.build < 100 && <TextButton onClick={() => { set({ shop: likeTrades(t.fees) }); setAsked('shop') }}>Same as the trades</TextButton>}
            <TextButton onClick={() => { setOwn({ ...own, shop: true }); setAsked('shop') }}>Divide them myself</TextButton>
          </Undecided>
        ) : <SplitBar small focus={asked === 'shop'} label="Where the coins from the shop go" parts={t.shop} onChange={(shop) => set({ shop })} column={`of ${coins(SPENT)} spent`} amount={(p) => `${coins((SPENT * p) / 100)} ${game.symbol}`} />}
      </Part>

      <Contests />
      <Buybacks />
      <MatchPrizePart />
      <Events />
    </>
  )
}

const pickSplit = ({ fees, shop }: Treasury) => ({ fees, shop })

const Undecided = ({ text, children, pot = 'events' }: { text: ReactNode; children: ReactNode; pot?: PotId }) => (
  <div className="mt-4 grid grid-cols-[40px_minmax(0,1fr)] items-center gap-x-4 rounded-[22px] border-2 border-dashed border-line px-4 py-3 first:mt-0 sm:grid-cols-[40px_minmax(0,1fr)_auto] sm:px-5">
    <span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-sunken text-ink-3 dark:bg-line/60"><PotIcon pot={pot} /></span>
    <p className="num text-pretty">{text}</p>
    <div className="flex flex-wrap gap-x-5 max-sm:col-start-2">{children}</div>
  </div>
)

const same = (a: Treasury, b: Treasury) => JSON.stringify([a.fees, a.shop, a.contests]) === JSON.stringify([b.fees, b.shop, b.contests])

/** Four starting points. A plan is read first, and used only when asked. */
function Plans({ current, decided, onUse }: { current: Treasury; /** Saving everything looks like a plan, but nobody chose it. */ decided: boolean; onUse: (plan: TreasuryPlan) => void }) {
  const { game } = useDesk()
  const [shown, setShown] = useState<TreasuryPlan | null>(null)
  const names = useRef<HTMLDivElement>(null)
  const inUse = (p: TreasuryPlan) => decided && same(current, p.treasury)
  return (
    <div>
      <p className="mb-2 text-[15px] font-semibold text-ink-2" id="plans">Start from a plan</p>
      <div ref={names} role="group" aria-labelledby="plans" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {TREASURY_PLANS.map((p) => {
          const on = shown?.id === p.id, used = inUse(p)
          return (
            <button key={p.id} type="button" aria-expanded={on} onClick={() => setShown(on ? null : p)}
              className={cx('min-w-0 rounded-[18px] px-3 pb-4 pt-3 sm:px-4 text-left transition active:scale-[0.98]', on ? 'bg-ink text-bg' : 'bg-sunken hover:bg-line/80 dark:bg-line/50 dark:hover:bg-line')}>
              <span className="flex items-center gap-1.5 font-semibold max-sm:text-sm max-sm:leading-6"><span className="truncate">{p.name}</span>{used && <TickIcon className="size-4.5 shrink-0" />}</span>
              <MiniBar parts={p.treasury.fees} className="mt-2.5" />
              {used && <span className="sr-only">In use</span>}
            </button>
          )
        })}
      </div>
      {shown && (
        <div key={shown.id} className="animate-unfold mt-2 rounded-[22px] bg-sunken p-5 dark:bg-line/50">
          <p className="max-w-[62ch] text-lg">{shown.text}</p>
          <ul className="num mt-3 space-y-1.5 text-[15px] text-ink-2">
            {[describeSplit(shown.treasury.fees, 'fees'), describeSplit(shown.treasury.shop, 'shop'), ...(shown.treasury.contests.length ? shown.treasury.contests.map((c) => `${c.name}: ${describeContest(c, game.symbol)}`) : ['No contests.'])].map((l) => <li key={l}>{l}</li>)}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            {inUse(shown) ? <p className="font-semibold">This is the plan you have.</p> : <Button tone="ink" onClick={() => { onUse(shown); setShown(null); names.current?.querySelector<HTMLElement>('[aria-expanded=true]')?.focus() }}>Use this plan</Button>}
            {!inUse(shown) && current.contests.length > 0 && <p className="text-[15px] text-ink-2">It takes the place of your contests too.</p>}
          </div>
        </div>
      )}
    </div>
  )
}
