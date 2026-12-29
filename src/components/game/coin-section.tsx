'use client'

import type { ReactNode } from 'react'
import { Meter } from '@/components/ui'
import { coins, sol, usd } from '@/lib/client'
import { BRAND, type GameDetail, type PublicConfig } from '@/lib/types'
import { CoinChart } from '../chart/coin-chart'
import { Ago, CopyAddress, GoTo, SectionHead } from './bits'
import { HUNDRED, ofHundred } from './first-day'
import { feeShares, percentOf } from '@/lib/prizes'

const amount = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })

/** The coin as a thing to trade: its price, what a trade pays for, and the addresses to check it by. */
export function CoinSection({ game, config, onRules, onBuy, noChart }: { game: GameDetail; /** The chart stands above it already. */ noChart?: boolean; config?: PublicConfig; onRules: () => void; onBuy: () => void }) {
  const { pool, treasury, budget } = game
  // A coin without a game has no treasury to speak of, so its page only says what a trade costs.
  const traded = game.volumeUsd > 0, paid = traded && game.hasGame, of = ofHundred(game, config), s = feeShares(game.fees, config, game.prizes.open)
  const ours = game.origin === 'launched', { place } = pool
  // Market cap in SOL at which the curve is full, from what this coin costs in SOL and in dollars now.
  const full = config ? ` That is at a market cap of ${Math.round(config.launch.fullCapSol)} SOL, about ${usd(Number((config.launch.fullCapSol * config.solUsd).toPrecision(3)))} today.` : ''
  return (
    <div className="space-y-14">
      {!noChart && <CoinChart mint={game.mint} symbol={game.symbol} launchedAt={game.createdAt} onBuy={onBuy} className="h-[500px] rounded-card bg-surface p-4 sm:h-[600px] sm:p-7" />}
      <div className="grid gap-x-16 gap-y-14 lg:grid-cols-2">
        <section>
          <SectionHead title={place === 'moving' ? 'Moving to the open market' : place === 'pool' ? 'Bonded' : 'On the way to bonding'}>
            {place === 'pool' ? 'This coin trades on PumpSwap, the open market of pump.fun. The money that was collected on the way there is in its pool, and nobody can take it out. The fee now depends on the market cap.'
              : place === 'moving' ? 'The curve is full, and pump.fun is moving the coin to PumpSwap. This usually takes a moment. Nobody can trade until it is done.'
              : `On pump.fun the price follows from how much has been bought. When enough has been, the coin moves to PumpSwap, its open market.${full}`}
          </SectionHead>
          {place !== 'pool' && <>
            <Meter value={game.bondProgress} label="On the way to bonding" className="h-3.5!" />
            <p className="num mt-2.5 text-[15px] text-ink-2">{pool.quoteRaised >= 0.01 ? `${amount(pool.quoteRaised)} of ${amount(pool.quoteTarget)} SOL are in the curve.` : `It takes ${amount(pool.quoteTarget)} SOL in the curve to get there.`}</p>
          </>}
        </section>
        <section>
          <SectionHead title={paid ? 'What trading has paid for' : 'What a trade pays for'} aside={game.hasGame && <GoTo onClick={onRules}>Where it goes</GoTo>}>
            {`pump.fun takes ${percentOf(s.total)} of every trade. Ploot adds no fee of its own. `}{!ours ? `The creator’s part of it, ${percentOf(s.game)}, goes to the wallet that launched this coin and not to ${game.hasGame ? 'this' : 'a'} game.`
              : game.prizes.open ? `Of each trade ${percentOf(s.treasury)} goes to the treasury of this game and ${percentOf(s.build)} to the AI that builds it.`
              : `Of each trade ${percentOf(s.game)} goes to this game. All of that pays the AI until the first version is built, and then half of it goes to the treasury.`}
          </SectionHead>
          {paid ? (
            <dl className="num divide-y divide-line">
              <Line label={ours ? 'Traded so far' : 'Traded since it is on Ploot'}>{usd(game.volumeUsd)}</Line>
              {ours && <Line label="For the AI">{usd(budget.earnedUsd - budget.starterUsd)}</Line>}
              {ours && budget.starterUsd > 0 && <Line label="Starter money from Ploot">{usd(budget.starterUsd)}</Line>}
              {ours && <Line label="Spent by the AI so far">{usd(budget.spentUsd)}</Line>}
              <Line label="For the treasury" note={`Now ${sol(treasury.quote)} SOL and ${coins(treasury.coin)} ${game.symbol}`}>{usd(treasury.earnedUsd)}</Line>
            </dl>
          ) : (
            <dl className="num divide-y divide-line">
              {traded && <Line label="Traded since it is on Ploot">{usd(game.volumeUsd)}</Line>}
              {ours ? <>
                <Line label={`For the AI that builds it, of ${HUNDRED} traded`} note={budget.starterUsd >= 0.01 ? `Ploot has put in ${usd(budget.starterUsd)}, so that it can start` : undefined}>{usd(of.ai)}</Line>
                <Line label="For the treasury of this game" note={game.prizes.open ? undefined : 'From the first version on it gets its part'}>{usd(of.treasury)}</Line>
              </> : <Line label={`For the wallet that launched it, of ${HUNDRED} traded`}>{usd(s.game / 100)}</Line>}
              <Line label="For pump.fun">{usd(of.others)}</Line>
            </dl>
          )}
        </section>
      </div>
      <section>
        <SectionHead title="Check it yourself">Anybody can use the same name. The address of the coin is what counts.</SectionHead>
        <dl className="num grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          {game.mint && <Address label="Coin" value={game.mint} />}
          {game.hasGame && <Address label="Treasury of the game" value={treasury.address} />}
          <Address label="Creator" value={game.creator} />
          {(pool.ammPool ?? pool.address) && <Address label={pool.ammPool ? 'PumpSwap pool' : 'Curve on pump.fun'} value={(pool.ammPool ?? pool.address)!} />}
        </dl>
        {config?.chainMode === 'mainnet' && game.mint && <p className="mt-6"><a href={`https://pump.fun/coin/${game.mint}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">See this coin on pump.fun</a></p>}
        {game.platform && <p className="mt-6 text-[15px] text-ink-2">This is the coin of {BRAND.name} itself. Its price can fall like that of every other coin.</p>}
        {game.hasGame && <p className="mt-6 max-w-[70ch] text-[15px] text-ink-2">Ploot keeps the key of the treasury and uses it only for what the rules say. The creator’s wallet gets nothing from it.</p>}
        <p className="mt-3 max-w-[70ch] text-[15px] text-ink-2">Nobody at Ploot can change the coin or make more of it. It trades on pump.fun, which is another company and not a partner of Ploot. By its own rules pump.fun can change its fees or hand the fees of a coin to somebody else.</p>
        <p className="mt-3 text-[15px] text-ink-3">{ours && <>Launched <Ago ts={game.createdAt} />. </>} A coin can lose all its value. Only spend what you can afford to lose.</p>
      </section>
    </div>
  )
}

function Line({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 py-3">
      <dt>{label}{note && <span className="block text-[15px] text-ink-3">{note}</span>}</dt>
      <dd className="font-display text-xl font-semibold">{children}</dd>
    </div>
  )
}

const Address = ({ label, value }: { label: string; value: string }) => <div><dt className="text-[15px] text-ink-3">{label}</dt><dd><CopyAddress value={value} label={`${label} address`} /></dd></div>
