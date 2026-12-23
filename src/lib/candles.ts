// What the server and the chart agree on. Nothing in here touches a database or a page, so both can use it.

export type Step = '1m' | '5m' | '15m' | '1h' | '4h' | '1d'

export const STEP_MS: Record<Step, number> = { '1m': 60_000, '5m': 5 * 60_000, '15m': 15 * 60_000, '1h': 3_600_000, '4h': 4 * 3_600_000, '1d': 86_400_000 }
export const STEPS = Object.keys(STEP_MS) as Step[]

/** Start of the candle in ms, open, high, low, close as market cap in SOL, SOL price in dollars at the close, traded volume in SOL. */
export type Candle = [t: number, o: number, h: number, l: number, c: number, solUsd: number, v: number]

/** At most this many candles come in one answer. */
export const MAX_CANDLES = 400

/** GET /api/games/<address>/candles?step=1m[&before=<ms>] */
export interface CandlesAnswer {
  step: Step
  /** Oldest first. A time without trades has no candle: nothing is invented, the chart draws it flat at the last close. */
  candles: Candle[]
  /** Older ones exist. Ask again with before = the start of the oldest one. */
  more: boolean
  /** Before this, the trades are only kept in longer candles. This step knows nothing about that time, and says nothing about it. */
  since?: number
  launchedAt: number
  /** Market cap in SOL at launch. */
  start: number
  /** Market cap in SOL at which it bonds. Null after bonding. */
  bond: number | null
  now: number
  /** The one that is still open. It is not in candles. Without a trade in it, it is flat at the last close. */
  live: Candle
  /** The steps that make sense for the age of this coin. */
  steps: Step[]
  /** Starts of the candles in which not every trade could be read. They come from what the site saw when it looked. */
  rough?: number[]
}

/** Start of the candle that a time belongs to. Days begin at midnight UTC. */
export const startOf = (step: Step, ts: number) => Math.floor(ts / STEP_MS[step]) * STEP_MS[step]
