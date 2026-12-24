import { HOUR } from '../rate'
import type { PlaytestReport } from './playtest'

// How fast a version runs at one place. Without a graphics card nothing else tells whether a build has become slow, so the
// version it began from is played there too. Many new coins begin from the same starting game, and in a rush each minute with a
// browser counts: then what was measured for the coin before is good enough to let a build pass. To refuse one it never is.

export type Speed = Pick<PlaytestReport, 'fps' | 'cost'>
const known = new Map<string, { job: string; since: number; speed: Promise<Speed | null> }>()

/**
 * code: what is played, and where. sure: only what was measured for this job counts.
 * Null when this machine could not say. The next one who asks tries again.
 */
export async function speedOf(code: string, job: string, sure: boolean, measure: () => Promise<Speed>, now = Date.now()): Promise<Speed | null> {
  const kept = known.get(code)
  if (kept && (kept.job === job || (!sure && now - kept.since < HOUR))) {
    const speed = await kept.speed
    if (speed || kept.job === job) return speed
  }
  const mine = { job, since: now, speed: measure().then(({ fps, cost }): Speed => ({ fps, cost }), () => { if (known.get(code) === mine) known.delete(code); return null }) }
  for (const [k, v] of known) if (now - v.since >= HOUR) known.delete(k)
  known.set(code, mine)
  return mine.speed
}
