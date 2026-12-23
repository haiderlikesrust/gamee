'use client'

import type { ReactNode } from 'react'
import { Meter } from '@/components/ui'
import { coins, sol, usd } from '@/lib/client'
import { BRAND, type GameDetail, type PublicConfig } from '@/lib/types'
import { CoinChart } from '../chart/coin-chart'
import { Ago, CopyAddress, GoTo, SectionHead } from './bits'
import { HUNDRED, ofHundred } from './first-day'

const amount = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
const share = (bps: number) => `${Number((bps / 100).toFixed(2))}%`

/** The coin as a thing to trade: its price, what a trade pays for, and the addresses to check it by. */
export function CoinSection({ game, config, onRules, onBuy }: { game: GameDetail; config?: PublicConfig; onRules: () => void; onBuy: () => void }) {
  const { pool, treasury, budget } = game
  const bond = config?.bondCapUsd ?? 30_000
  const traded = game.volumeUsd > 0
  const of = ofHundred(config)
  return (
    <div className="space-y-14">
      <CoinChart mint={game.mint} symbol={game.symbol} launchedAt={game.createdAt} onBuy={onBuy} className="h-[500px] rounded-card bg-surface p-4 sm:h-[600px] sm:p-7" />
      <div className="grid gap-x-16 gap-y-14 lg:grid-cols-2">
        <section>
          <SectionHead title={game.graduated ? 'Bonded' : 'On the way to bonding'}>
            {game.graduated ? 'Trading moved to a Meteora pool. Its liquidity is locked for good, and the same fee keeps paying the game.'
              : `Coins here are launched to bond at a market cap of ${usd(bond)}. The curve counts in SOL, so in dollars that goal moves with the price of SOL. There the money in the curve moves to a Meteora pool and is locked for good. Until then the price follows from how much has been bought.`}
          </SectionHead>
          {!game.graduated && <>
            <Meter value={game.bondProgress} label="On the way to bonding" className="h-3.5!" />
            <p className="num mt-2.5 text-[15px] text-ink-2">{pool.quoteRaised >= 0.01 ? `${amount(pool.quoteRaised)} of ${amount(pool.quoteTarget)} SOL are in the curve.` : `It takes ${amount(pool.quoteTarget)} SOL in the curve to get there.`}</p>
          </>}
        </section>
        <section>
          <SectionHead title={traded ? 'What trading has paid for' : 'What a trade pays for'} aside={<GoTo onClick={onRules}>Where it goes</GoTo>}>
            {config ? `Every trade costs ${share(config.fees.totalBps)}. ${share(config.fees.treasuryBps)} goes to the treasury of this game, ${share(config.fees.opsBps)} to the AI that builds it and ${share(config.fees.meteoraBps)} to Meteora.` : 'A part of every trade goes to this game and to the AI that builds it.'}
          </SectionHead>
          {traded ? (
            <dl className="num divide-y divide-line">
              <Line label="Traded so far">{usd(game.volumeUsd)}</Line>
              <Line label="For the AI" note={`${usd(budget.spentUsd)} of it is spent`}>{usd(budget.earnedUsd)}</Line>
              <Line label="For the treasury" note={`Now ${sol(treasury.quote)} SOL and ${coins(treasury.coin)} ${game.symbol}`}>{usd(treasury.earnedUsd)}</Line>
            </dl>
          ) : (
            <dl className="num divide-y divide-line">
              <Line label={`For the pots of this game, of ${HUNDRED} traded`}>{usd(of.game)}</Line>
              <Line label="For the AI that builds it" note={budget.earnedUsd >= 0.01 ? `Coinop has put in ${usd(budget.earnedUsd)}, so that it can start` : undefined}>{usd(of.ai)}</Line>
              <Line label="For Meteora">{usd(of.meteora)}</Line>
            </dl>
          )}
        </section>
      </div>
      <section>
        <SectionHead title="Check it yourself">Anybody can use the same name. The address of the coin is what counts.</SectionHead>
        <dl className="num grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          {game.mint && <Address label="Coin" value={game.mint} />}
          <Address label="Treasury of the game" value={treasury.address} />
          <Address label="Creator" value={game.creator} />
          {(pool.dammPool ?? pool.address) && <Address label={pool.dammPool ? 'Meteora pool' : 'Meteora curve'} value={(pool.dammPool ?? pool.address)!} />}
        </dl>
        {game.platform && <p className="mt-6 text-[15px] text-ink-2">This is the coin of {BRAND.name} itself. It works like every other coin here, and its price can fall like every other.</p>}
        <p className="mt-6 max-w-[70ch] text-[15px] text-ink-2">Coinop keeps the key of the treasury and uses it only for what the rules say. The creator’s wallet gets nothing from it.</p>
        <p className="mt-3 text-[15px] text-ink-3">Launched <Ago ts={game.createdAt} />. A coin can lose all its value. Only spend what you can afford to lose.</p>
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
