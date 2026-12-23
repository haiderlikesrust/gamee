'use client'

import { Card, Meter } from '@/components/ui'
import { coins, shortAddress, sol, usd } from '@/lib/client'
import type { GameDetail, PublicConfig } from '@/lib/types'
import { Copy } from './bits'

function Line({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-[15px] text-ink-2">{label}{note && <span className="block text-[13px] text-ink-3">{note}</span>}</dt>
      <dd className="num font-display text-[17px] font-semibold">{value}</dd>
    </div>
  )
}

export function CoinFacts({ game, config }: { game: GameDetail; config?: PublicConfig }) {
  const bondCap = config?.bondCapUsd ?? 30_000
  const { treasury, budget } = game
  return (
    <Card className="flex flex-col gap-7">
      <div>
        <h3 className="text-xl">{game.graduated ? 'Bonded' : `On the way to ${usd(bondCap)}`}</h3>
        <Meter className="mt-3" value={game.graduated ? 1 : game.bondProgress} label="Bonding progress" />
        <p className="num mt-2 text-[13px] text-ink-2">
          {game.graduated
            ? 'Trading moved to a Meteora pool. Its liquidity is locked for good and the fee still funds the game.'
            : `${game.pool.quoteRaised.toLocaleString('en-US', { maximumFractionDigits: 2 })} of ${game.pool.quoteTarget.toLocaleString('en-US', { maximumFractionDigits: 2 })} SOL raised. At ${usd(bondCap)} trading moves to a Meteora pool with locked liquidity.`}
        </p>
      </div>

      <div>
        <h3 className="text-xl">Game treasury</h3>
        <dl className="mt-3 space-y-2.5">
          <Line label="Balance" value={usd(treasury.usd)} note={`${sol(treasury.quote)} SOL and ${coins(treasury.coin)} ${game.symbol}`} />
          <Line label="Earned from fees" value={usd(treasury.earnedUsd)} />
        </dl>
        <Copy value={treasury.address} label="Treasury address" className="mt-1 text-[13px]">{shortAddress(treasury.address)}</Copy>
      </div>

      <div>
        <h3 className="text-xl">AI budget</h3>
        <dl className="mt-3 space-y-2.5">
          <Line label="Earned" value={usd(budget.earnedUsd)} note={`Goal ${usd(budget.targetUsd)}`} />
          <Line label="Spent" value={usd(budget.spentUsd)} />
          <Line label="Ready to spend" value={usd(budget.availableUsd)} />
        </dl>
      </div>
    </Card>
  )
}
