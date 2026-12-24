import type { GameDetail, PublicConfig, RoundNews, RoundResult } from '@/lib/types'

// How fast winners are paid, and what a player is told when a round ends while they play.

const s = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "14 seconds", "3 minutes", "2 hours". Rounded up, so it never says that somebody was paid sooner than they were. */
export function tookText(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000))
  if (seconds < 100) return s(seconds, 'second')
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 100) return s(minutes, 'minute')
  const hours = Math.ceil(minutes / 60)
  return hours < 48 ? s(hours, 'hour') : s(Math.ceil(hours / 24), 'day')
}

/** How long it took until the last winner had their coins. Null while some are on their way, and for old rounds without a time. */
export const paidIn = (r: RoundResult): number | null => (r.paidAt && !r.waiting && r.winners.every((w) => w.paid) ? Math.max(0, r.paidAt - r.endedAt) : null)

/** "All of the last 6 rounds with winners were paid within 40 seconds." Only from three rounds on, and only when it is true for every one of them: not while somebody still waits. */
export function trackRecord(results: RoundResult[]): string | null {
  const done = results.filter((r) => r.winners.length > 0 && !r.rules && !r.later).map(paidIn)
  if (done.length < 3 || done.some((ms) => ms === null)) return null
  return `All of the last ${done.length} rounds with winners were paid within ${tookText(Math.max(...(done as number[])))}.`
}

/** Where anybody can look at a payment. Null when there is no real one, like in the demo. */
export function paymentLink(signature: string | undefined, mode: PublicConfig['chainMode'] | undefined): string | null {
  if (!signature || !mode || mode === 'demo' || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) return null
  return `https://explorer.solana.com/tx/${signature}${mode === 'devnet' ? '?cluster=devnet' : ''}`
}

/** Whether a run that has just ended still counts for what was on when it began. Null when nothing ended in between. */
export function newsLine(news: RoundNews[] | undefined): string | null {
  if (!news?.length) return null
  return news.slice(0, 2).map((n) => (
    n.next ? `“${n.name}” ended while you played, so this run counts for its next round.`
      : `“${n.name}” ended before your run did, so this run does not count for it.`)).join(' ')
}

/** The next moment at which a round starts or ends, or null. */
export function nextEdge(contests: GameDetail['contests'], now: number): number | null {
  const at = contests.flatMap((c) => [c.startsAt, c.endsAt]).filter((t) => t > now)
  return at.length ? Math.min(...at) : null
}

/** Winners are being worked out or paid at this moment. Something that takes longer than a few minutes is not worth asking for every few seconds. */
export const isPaying = (g: Pick<GameDetail, 'counting' | 'results'>, now: number) =>
  [...(g.counting ?? []), ...g.results.slice(0, 2).filter((r) => r.waiting || r.winners.some((w) => !w.paid))].some((r) => now - r.endedAt < 3 * 60_000)
