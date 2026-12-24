import { somebodyPlayed } from './fair'
import { DOUBT, lastOf, type AfterWhy, type Receipt } from './rooms'

// What a receipt is worth. No database and no clock in here, so the server and the tests judge with the same lines. The
// receipt itself stands in rooms.ts, and why it is judged like this in docs/MULTIPLAYER.md, "Money".

const SECOND = 1000
export const MATCH = {
  /** So long two people must have been in it together, or a "last" must have lasted. The same as COIN_RUN_SECONDS for a run alone. */
  together: 30 * SECOND,
  /**
   * How often on one UTC day beating the same person counts, whether he comes with the same wallet or over the same connection:
   * once for "players beaten" in contests and events, three times for a coin rule. With wallets alone eight people could beat
   * each other all day with the same coins in fresh wallets, and take 93% of an event. Prizes from the pot: MATCH_PRIZE.
   */
  board: 1, rule: 3,
} as const

export type SeatIn = Receipt['seats'][number]
/** Until when somebody played: he is beaten, has finished, has left, or it is over. Whoever watches does not play, so the time of his next match can begin. */
const until = (r: Receipt, s: SeatIn) => Math.min(s.done ?? Infinity, s.out ?? Infinity, r.length)
/** From when he came in to when he was out of it, also the time in which a computer played for him. */
export const inMs = (r: Receipt, s: SeatIn) => Math.max(0, until(r, s) - s.in)
/** How long somebody really was in it. */
export const hereMs = (r: Receipt, s: SeatIn) => Math.max(0, inMs(r, s) - s.away)
/** Nobody sat there. The same line as for a run alone. A browser that says nothing about it is not judged by it: whoever changes his own could say anything here. */
export const idle = (s: SeatIn) => s.played !== undefined && !somebodyPlayed(s.played)
/** How long somebody played. An idle seat has no win, no points and no rule from it. */
export const playedMs = (r: Receipt, s: SeatIn) => (idle(s) ? 0 : hereMs(r, s))

/** What the site knows about a seat by itself. Nothing of it comes from the program or a game. */
export interface Known {
  wallet: string
  /** Where he came from: visitorOf in play.ts, "<day>.<hash>". */
  from: string | null
  /** Had the coins when it started, everybody in the match asked at the same moment. Whoever sells while he falls takes nobody's win away. */
  holds: boolean
  /** The creator and the treasury are nobody's competition. */
  barred: boolean
}
/**
 * Rows of receipt.seats. won: who has the first place AMONG THOSE WHO CAN WIN and beat one of them. A guest who stands last
 * takes nobody's prize away. More than one is a side or a tie. shares: people the prize is divided by. places: for the same
 * people, null for everybody else. of: how many there are.
 */
export interface Judged { beats: { winner: number; loser: number }[]; won: number[]; shares: number; places: (number | null)[]; of: number; /** Rows of people whose place against somebody nobody knows for sure: the screens say different things, or nothing. */ open: number[]; /** Why nobody has won, when it is one of these. */ why: Extract<AfterWhy, 'broke' | 'short' | 'differ' | 'silent'> | null; /** Rows the others doubt. */ doubted: number[] }

/** The value for a day changes at midnight, so two of different days say nothing. Then it is the same connection. */
const day = (from: string) => from.split('.', 1)[0]
/** Whether two people can beat each other at all. */
export const elsewhere = (a: Pick<Known, 'wallet' | 'from'>, b: Pick<Known, 'wallet' | 'from'>) => a.wallet !== b.wallet && a.from !== null && b.from !== null && day(a.from) === day(b.from) && a.from !== b.from
/** Whether own points count. By link they do where nobody can hand them to somebody else. */
export const pointsCount = (r: Pick<Receipt, 'way' | 'as' | 'met'>) => r.met !== 'link' || r.way === 'team' || r.as === 'race'
/** "won" with first: 1, 2 or 3. Never more than half of those who can win, so nobody is paid for taking part. */
export const inFirst = (j: Judged, i: number, first: number) => j.won.includes(i) || (j.places[i] !== null && j.places[i]! <= Math.min(first, Math.floor(j.of / 2)) && j.beats.some((b) => b.winner === i))

export function judge(r: Receipt, known: readonly (Known | null)[]): Judged {
  const nobody = (why: Judged['why']): Judged => ({ beats: [], won: [], shares: 1, places: r.seats.map(() => null), of: 0, open: [], why, doubted: [] })
  if (r.way !== 'versus' || r.met === 'link') return nobody(null)
  // A match that we cut off ourselves has no winner.
  if (r.why === 'restart') return nobody('broke')
  const counts = r.seats.map((_, i) => { const k = known[i]; return k && k.holds && !k.barred ? k : null })
  return r.as === 'last' ? lastStanding(r, counts, nobody) : byPlaces(r, counts)
}

/**
 * Last one standing. NOBODY HAS TO BE BELIEVED ABOUT HIS WIN: everybody who was beaten has said so himself, and the program
 * has put its clock on it. Whoever left was out in that moment. Whoever never says it is doubted by the others, see DOUBT.
 */
function lastStanding(r: Receipt, counts: (Known | null)[], nobody: (why: Judged['why']) => Judged): Judged {
  if (r.length < MATCH.together) return nobody('short')
  const doubted = r.seats.flatMap((s, i) => {
    if (s.done !== null || s.out !== null) return []
    const others = r.seats.filter((o, j) => counts[j] && o.seat !== s.seat && (!counts[i] || elsewhere(counts[i]!, counts[j]!)))
    const say = others.filter((o) => o.says?.[s.seat] === 0).length
    return say >= DOUBT.others && say * 2 > others.length ? [i] : []
  })
  const rows = r.seats.map((s, i) => ({ s, i })).filter(({ s, i }) => s.in <= SECOND && counts[i] && !doubted.includes(i))
  const { places } = lastOf(rows.map(({ s }) => ({ side: s.side, out: s.done ?? s.out })))
  const place = new Map(rows.map(({ i }, n) => [i, places[n]!]))
  // Hidden for half of it, or nobody sat there: that was no winner. Whoever came behind him has not won for that.
  const there = (i: number) => !idle(r.seats[i]!) && r.seats[i]!.away * 2 < until(r, r.seats[i]!)
  const beats: Judged['beats'] = []
  for (const { i: a, s: A } of rows) for (const { i: b, s: B } of rows) {
    if (there(a) && A.side !== B.side && place.get(a)! < place.get(b)! && elsewhere(counts[a]!, counts[b]!)) beats.push({ winner: a, loser: b })
  }
  // Whoever is doubted was beaten by everybody else.
  for (const { i: a } of rows) for (const b of doubted) if (there(a) && counts[b] && r.seats[a]!.side !== r.seats[b]!.side && elsewhere(counts[a]!, counts[b]!)) beats.push({ winner: a, loser: b })
  const first = rows.filter(({ i }) => place.get(i) === 1).map(({ i }) => i)
  return { beats, won: first.filter((i) => beats.some((b) => b.winner === i)), shares: Math.max(1, first.length), places: r.seats.map((_, i) => place.get(i) ?? null), of: rows.length, open: [], why: null, doubted }
}

/**
 * Everything else. Nobody is a witness for his own win. Whoever left early has lost against all who stayed. Otherwise more
 * than half of the others who hold the coin must have seen it, and screens behind the winner's connection are not asked.
 * Two who say of each other that he was the better one have not beaten each other: else a whole room could win by being kind.
 */
function byPlaces(r: Receipt, counts: (Known | null)[]): Judged {
  const stayed = (s: SeatIn) => s.out === null || s.done !== null, gone = (s: SeatIn) => (s.done !== null ? r.length : s.out ?? r.length)
  const together = (a: SeatIn, b: SeatIn) => Math.min(gone(a), gone(b)) - Math.max(a.in, b.in) - a.away - b.away
  let differ = false, silent = false
  /** The screens of all others, only not of those who sit behind his connection. */
  const seenBy = (a: number) => r.seats.flatMap((s, i) => (i !== a && counts[i] && elsewhere(counts[a]!, counts[i]!) && stayed(s) && s.says ? [s.says] : []))
  const said = (a: number, b: number): boolean => {
    const [A, B] = [r.seats[a]!, r.seats[b]!]
    if (!stayed(A) || playedMs(r, A) < MATCH.together) return false
    if (!stayed(B)) return true
    const seen = seenBy(a)
    const yes = seen.filter((p) => p[A.seat]! > 0 && (p[B.seat] === 0 || p[A.seat]! < p[B.seat]!)).length
    return yes * 2 > seen.length
  }
  const above = (a: number, b: number) => said(a, b) && !said(b, a)
  const beats: Judged['beats'] = [], won: number[] = [], open: number[] = [], places: (number | null)[] = r.seats.map(() => null)
  const all = r.seats.flatMap((_, i) => (counts[i] ? [i] : [])), othersOf = (a: number) => all.filter((b) => b !== a && r.seats[b]!.seat !== r.seats[a]!.seat && together(r.seats[a]!, r.seats[b]!) >= MATCH.together)
  /** Everybody who could have won. One of them has the first place, also when he was not in it with each of the others for long enough. */
  const could = all.filter((a) => othersOf(a).length > 0)
  for (const a of all) {
    const others = othersOf(a)
    const under = others.filter((b) => above(a, b)), mine = under.filter((b) => elsewhere(counts[a]!, counts[b]!))
    for (const loser of mine) beats.push({ winner: a, loser })
    if (others.length) places[a] = 1 + others.filter((b) => !under.includes(b)).length
    if (mine.length && could.every((b) => r.seats[b]!.seat === r.seats[a]!.seat || above(a, b))) won.push(a)
    if (others.some((b) => !under.includes(b) && !above(b, a))) open.push(a)
    if (under.length === others.length) continue
    // He is first on his own screen or it has said nothing. Then no other screen has said anything, because connections were too slow or gone, or too few of them say the same.
    const own = r.seats[a]!.says?.[r.seats[a]!.seat] ?? null, blind = !seenBy(a).length
    if (blind && (own === null || own === 1)) silent ||= stayed(r.seats[a]!) && others.some((b) => stayed(r.seats[b]!) && elsewhere(counts[a]!, counts[b]!))
    else if (own === 1) differ = true
  }
  return { beats, won, shares: 1, places, of: all.length, open, why: won.length ? null : r.length < MATCH.together ? 'short' : differ ? 'differ' : silent ? 'silent' : null, doubted: [] }
}
