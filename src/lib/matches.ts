import { somebodyPlayed } from './fair'
import { forPoints, judgedBy, partOf, placeSides, rivals, roundWinner, type SideRow } from './match'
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

/**
 * The most points of a seat where the length of the match is known in laps: receipt.least comes from the ticket, so the site has said
 * it. Whoever never came home has no points for the finish and for a place. Infinity: the game or the program says nothing about it.
 */
export function mostPoints(r: Pick<Receipt, 'as' | 'least'>, s: Pick<SeatIn, 'done'>, least: { seconds: number; points?: { home: number; out: number } } | undefined): number {
  return r.as === 'race' && r.least && least?.points ? (s.done === null ? least.points.out : least.points.home) * (r.least / least.seconds) : Infinity
}
/** Whether a moment of a race can have been at all, whatever the browser says: he has finished, and the race was old enough before he was out of it. */
export const couldBe = (r: Receipt, s: SeatIn, m: { home?: true; after?: number }) => r.as !== 'race' || ((!m.home || s.done !== null) && until(r, s) >= (m.after ?? 0) * SECOND)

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
export interface Judged { beats: { winner: number; loser: number }[]; won: number[]; shares: number; places: (number | null)[]; of: number; /** Rows of people whose place against somebody nobody knows for sure: the screens say different things, or nothing. */ open: number[]; /** Why nobody has won, when it is one of these. */ why: Extract<AfterWhy, 'broke' | 'short' | 'differ' | 'silent'> | null; /** Rows the others doubt. */ doubted: number[]; /** Only in a format: more than one side has the first place. */ tie?: boolean }

/** The value for a day changes at midnight, so two of different days say nothing. Then it is the same connection. */
const day = (from: string) => from.split('.', 1)[0]
/** Whether two people can beat each other at all. */
export const elsewhere = (a: Pick<Known, 'wallet' | 'from'>, b: Pick<Known, 'wallet' | 'from'>) => a.wallet !== b.wallet && a.from !== null && b.from !== null && day(a.from) === day(b.from) && a.from !== b.from
/** Whether a match counts for anything at all: points, rules, contests, badges, days. In a private lobby nothing does, whatever is played there. */
export const pointsCount = (r: Pick<Receipt, 'met'>) => r.met !== 'link'
/** How it was until there were private lobbies: a team and a race by link brought points. Only for matches that had begun by then, see privateSince() in server/matches.ts. */
export const countedOnce = (r: Pick<Receipt, 'way' | 'as'>) => r.way === 'team' || r.as === 'race'
/** "won" with first: 1, 2 or 3. Never more than half of those who can win, so nobody is paid for taking part. */
export const inFirst = (j: Judged, i: number, first: number) => j.won.includes(i) || (j.places[i] !== null && j.places[i]! <= Math.min(first, Math.floor(j.of / 2)) && j.beats.some((b) => b.winner === i))

export function judge(r: Receipt, known: readonly (Known | null)[]): Judged {
  const nobody = (why: Judged['why']): Judged => ({ beats: [], won: [], shares: 1, places: r.seats.map(() => null), of: 0, open: [], why, doubted: [] })
  if (r.way !== 'versus' || r.met === 'link' || forPoints(r.format)) return nobody(null)
  // A match that we cut off ourselves has no winner.
  if (r.why === 'restart') return nobody('broke')
  const counts = r.seats.map((_, i) => { const k = known[i]; return k && k.holds && !k.barred ? k : null })
  return r.format ? bySides(r, counts, nobody, known) : r.as === 'last' ? lastStanding(r, counts, nobody) : byPlaces(r, counts)
}

/**
 * He went away and did not come back. Whoever is beaten first and leaves then has not. In "last" the program writes down both for whoever
 * goes while he stands, at the same moment. And whoever went before the last round began was not in the rest of them.
 */
export const leftIt = (r: Receipt, s: SeatIn) => s.out !== null && (s.done === null || (r.as === 'last' && s.done >= s.out) || s.out < (r.rounds?.at(-1)?.from ?? 0))
/**
 * A match in a format of its creator. A SIDE WINS, so a guest who holds out for his side helps it, and nothing is paid for him. Only sides
 * with somebody who can win have a place. Who has won is never said by the winners: in "last" everybody who is beaten has said so
 * himself, in everything else more than half of the people on other sides must have seen it (placeSides). With rounds the site counts them
 * again, from what the program has written down about each one.
 */
function bySides(r: Receipt, counts: (Known | null)[], nobody: (why: Judged['why']) => Judged, known: readonly (Known | null)[]): Judged {
  const f = r.format!, by = judgedBy(f), fallen = by === 'fallen', { seats } = r
  if (by === 'together') return nobody(null)
  if (r.length < MATCH.together) return nobody('short')
  const sides = new Set(seats.flatMap((s, i) => (counts[i] ? [s.side] : []))), inIt = seats.flatMap((s, i) => (sides.has(s.side) ? [i] : []))
  /** The place of each side on his screen. A seat that somebody else took later says what it says about him. */
  const sees = (s: SeatIn): SideRow['says'] => s.says && Object.fromEntries([...sides].map((side) => [side, Math.min(...inIt.filter((i) => seats[i]!.side === side).map((i) => s.says![seats[i]!.seat] || Infinity))]).map(([side, n]) => [side, n === Infinity ? 0 : n]))
  const rows = (outs?: readonly (number | null)[]): SideRow[] => inIt.map((i) => { const s = seats[i]!; return { side: s.side, out: outs ? outs[i] ?? null : s.done ?? s.out, left: leftIt(r, s), says: outs ? null : sees(s), from: counts[i]?.from ?? null } })
  const ends = (timeUp: boolean) => ({ by, timeUp, up: f.time.up })
  let place = new Map<number, number | null>()
  if (f.rounds.of > 1) {
    const gone = (side: number) => inIt.every((i) => seats[i]!.side !== side || leftIt(r, seats[i]!)), wins = new Map([...sides].map((side) => [side, gone(side) ? -1 : 0]))
    for (const x of r.rounds ?? []) { const w = roundWinner(rows(x.outs), ends(x.time)); if (w !== null && wins.get(w)! >= 0) wins.set(w, wins.get(w)! + 1) }
    // Nobody has won a round: then only somebody whose rivals have all left can be the first.
    const none = [...wins.values()].every((n) => n < 1) && [...wins.values()].filter((n) => n === 0).length !== 1
    place = new Map([...wins].map(([side, n]) => [side, none ? null : 1 + [...wins.values()].filter((o) => o > n).length]))
  } else place = placeSides(rows(), ends(r.why === 'time'))
  const first = [...place].filter(([, p]) => p === 1).map(([side]) => side), places = seats.map((s, i) => (counts[i] ? place.get(s.side) ?? null : null))
  // Somebody of the first side should have fallen, the others say. Whoever says so has no win from it either: then nobody has.
  const doubted = !fallen ? [] : inIt.filter((i) => {
    const s = seats[i]!
    if (s.done !== null || s.out !== null || !first.includes(s.side)) return false
    const votes = new Map<string, boolean>()
    seats.forEach((o, j) => { if (counts[j] && o.side !== s.side && (!counts[i] || elsewhere(counts[i]!, counts[j]!))) { const who = o.party == null ? counts[j]!.from! : `party ${o.party}`; votes.set(who, (votes.get(who) ?? true) && o.says?.[s.seat] === 0) } })
    const say = [...votes.values()].filter(Boolean).length
    return say >= DOUBT.others && say * 2 > votes.size
  })
  if (doubted.length) return { ...nobody('differ'), doubted }
  /** He was really in it, to the end or until he was beaten. */
  const there = (i: number) => { const s = seats[i]!; return !idle(s) && !leftIt(r, s) && (fallen ? s.in <= SECOND && s.away * 2 < until(r, s) : playedMs(r, s) >= MATCH.together) }
  const gone = (s: SeatIn) => (s.done !== null ? r.length : s.out ?? r.length), together = (a: SeatIn, b: SeatIn) => Math.min(gone(a), gone(b)) - Math.max(a.in, b.in) - a.away - b.away
  // Whoever left and came back on another side was a mate of both. Nobody has beaten him, and he has beaten nobody of them. The wall beat_rivals says the same.
  const on = new Map<string, Set<number>>(); known.forEach((k, i) => { if (k) on.set(k.wallet, (on.get(k.wallet) ?? new Set()).add(seats[i]!.side)) })
  const mates = (a: number, b: number) => on.get(known[a]!.wallet)!.has(seats[b]!.side) || on.get(known[b]!.wallet)!.has(seats[a]!.side)
  const beats: Judged['beats'] = [], who = (i: number) => ({ side: seats[i]!.side, party: seats[i]!.party ?? null })
  for (const a of inIt) for (const b of inIt) {
    if (!counts[a] || !counts[b] || places[a] === null || places[b] === null || places[a]! >= places[b]! || !there(a) || !rivals(who(a), who(b)) || mates(a, b) || !elsewhere(counts[a]!, counts[b]!)) continue
    if (fallen ? seats[b]!.in <= SECOND : together(seats[a]!, seats[b]!) >= MATCH.together) beats.push({ winner: a, loser: b })
  }
  const won = inIt.filter((i) => places[i] === 1 && beats.some((b) => b.winner === i)), open = fallen ? [] : inIt.filter((i) => counts[i] && places[i] === null)
  const silent = !fallen && !won.length && seats.every((s, i) => !counts[i] || !s.says || leftIt(r, s))
  return { beats, won, shares: Math.max(1, won.length), places, of: sides.size, open, why: won.length ? null : silent ? 'silent' : open.length && sides.size > 1 ? 'differ' : null, doubted: [], tie: first.length > 1 }
}
/**
 * Millionths of the whole prize for each row of a match in a format. split: what the creator gives for each place. A side divides its
 * part by everybody who began on it, and the part of somebody who cannot have it stays in the pot. All together never more than a million.
 * Only a rival who was there from the start makes a place worth something: the prize was worked out with those, and being beaten uses up
 * something of their day. The wall prize_rivals says the same.
 */
export function partsOf(r: Receipt, j: Judged, split: readonly number[] | undefined): number[] {
  const begun = (side: number) => r.seats.filter((s) => s.side === side && s.in <= SECOND).length, at = new Map(r.seats.flatMap((s, i) => (j.places[i] === null ? [] : [[s.side, j.places[i]!] as const])))
  return r.seats.map((s, i) => (s.in <= SECOND && j.beats.some((b) => b.winner === i && r.seats[b.loser]!.in <= SECOND) ? partOf(split, j.places[i]!, { sides: j.of, on: begun(s.side), tied: [...at.values()].filter((p) => p === j.places[i]).length }) : 0))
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
