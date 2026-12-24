import { chain } from './chain'
import { kvGet, kvSet } from './db'
import { env } from './env'

// Whether the clock of this computer is right. Every round of a contest ends by it, and a prize that was paid too early
// cannot be taken back. Solana has a time of its own, so the worker compares the two about once a minute.

const MINUTE = 60_000
/** The time on Solana is a few seconds off by itself. */
const MOST = 2 * MINUTE
/** A clock that jumps makes the last comparison look old or come from the future, so rounds stop in the same moment. */
const OLD = 5 * MINUTE
const KEY = 'clock'

interface Compared { at: number; ahead: number }

/** Only for the worker. */
export async function compareClock(): Promise<string | null> {
  const before = clockOff()
  const there = await chain().time()
  kvSet(KEY, { at: Date.now(), ahead: Date.now() - there } satisfies Compared)
  const now = clockOff()
  return now === before ? null : now ?? 'The clock is right. Rounds go on.'
}

/** Why no round may start or end right now, as a sentence, or null when the clock can be trusted. */
export function clockOff(): string | null {
  const c = kvGet<Compared>(KEY)
  const demo = env().CHAIN_MODE === 'demo'
  if (c && Math.abs(c.ahead) > MOST) return `The clock of this computer is ${Math.round(Math.abs(c.ahead) / MINUTE)} minutes ${c.ahead > 0 ? 'ahead' : 'behind'}.`
  // The demo chain goes by the clock of this computer, and its site also works without a worker.
  if (demo || (c && Math.abs(Date.now() - c.at) <= OLD)) return null
  return 'The clock of this computer has not been compared with Solana for a few minutes.'
}
