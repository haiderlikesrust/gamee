import type { FeeRate, GameCard, PublicConfig } from './types'

// Two things that every page says the same way: when prizes start, and what a trade brings to a game.

export const PRIZES_LATER = 'Prizes start when the AI has built the first version of this game.'

/** How far the first version is, as a sentence of its own. Null once prizes are open. */
export function howFar(p: GameCard['prizes']): string | null {
  if (p.open) return null
  if (p.state === 'stopped') return 'Building waits. The money is kept for the next try.'
  const part = Math.floor(Math.min(Math.max(p.progress, 0), 1) * 100)
  if (p.state === 'building') return 'The AI is building it now.'
  return part >= 100 ? 'It is paid for, and the AI starts soon.' : `${part}% of the money for it is there.`
}

/** The part of a game's fees that pays the AI once prizes are open, in percent, while the settings of the site are not here yet. */
const HALF = 50

/**
 * Who gets what of a trade, in hundredths of a percent of it. game: what pump.fun pays to the game. Until prizes are open
 * all of that pays the AI. After that it is divided, and the creator decides about the treasury's part.
 */
export interface FeeShares { total: number; game: number; treasury: number; build: number; /** pump.fun itself, and on the open market the people who put money into the pool. */ others: number }
export function feeShares(fee: FeeRate, config: Pick<PublicConfig, 'fees'> | undefined, open = true): FeeShares {
  const build = open ? (fee.creatorBps * (config?.fees.toBuilding ?? HALF)) / 100 : fee.creatorBps
  return { total: fee.totalBps, game: fee.creatorBps, treasury: fee.creatorBps - build, build, others: fee.totalBps - fee.creatorBps }
}

/** What a trade on the curve costs, while the settings of the site are not here yet. pump.fun starts every coin with this. */
const CURVE: FeeRate = { totalBps: 125, creatorBps: 30, protocolBps: 95, lpBps: 0 }
/** The same for a coin that starts now. */
export const newCoinShares = (config: Pick<PublicConfig, 'fees'> | undefined, open = true) => feeShares(config?.fees.curve ?? CURVE, config, open)

/** 30 is "0.3%", 125 is "1.25%", 47.5 is "0.475%". */
export const percentOf = (bps: number) => `${Number((bps / 100).toFixed(3))}%`

// ---- Sums that are only estimates, said the same way everywhere ----

const dollars = (n: number) => `$${n.toLocaleString('en-US')}`
/** For what the price of SOL makes of a sum today: "$61,600". */
export const today = (usd: number) => dollars(Number(usd.toPrecision(3)))
/** For what has to be traded until something is paid for, always up: "$1,900". */
export function roughly(usd: number): string {
  const step = usd >= 1000 ? 100 : usd >= 100 ? 10 : 1
  return dollars(Math.ceil(usd / step) * step)
}
/** Why the AI can spend a little less than its share. */
export const keptBack = (haircutBps: number) => `${Number((haircutBps / 100).toFixed(1))}% of it is kept back for card and top-up fees`
