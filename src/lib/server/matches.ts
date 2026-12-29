import { askMatches } from '../../../rooms/ask'
import { widestScore } from '../bridge'
import { forPoints, partOf, rivals } from '../match'
import { leftOf24h, MATCH_PRIZE, NOTHING, type Sum } from '../limits'
import { couldBe, countedOnce, elsewhere, inFirst, inMs, judge, MATCH, mostPoints, partsOf, hereMs, idle, leftIt, playedMs, pointsCount, type Judged, type Known } from '../matches'
import { AFTER_WHY, ASK_MOST, BEFORE_WHY, LEAST_HOLD, sideOf, TIMES, type AfterWhy, type BeforeWhy, type MatchGot, type MatchWorth, type Receipt, type RoomMatch } from '../rooms'
import { listed } from '../rules'
import type { PlaySession, RuleHit } from '../types'
import { chain } from './chain'
import { clockOff } from './clock'
import { all, booksHeld, get, kvGet, run, tx, type GameRow, type RoundRow } from './db'
import { prizeOver, rulePot, type Rate } from './earn'
import { roomsAt } from './env'
import { fail, logError } from './http'
import { cannotWin, COIN_UNIT, coinBalance, economyOf, forgetBalance, gameById, gameRef, payoutsPaused, paysSince, publishedManifest, utcDay } from './lookup'
import { endedMeanwhile, MIN_RUN, NETWORK_SLACK, REPLACED, sameSession, startRun, startSession } from './play'
import { standingOf, streakOf, type Standing } from './players'
import { DAY, HOUR, MINUTE, oneAtATime, SECOND } from './rate'
import { COUNTED_AFTER, openRounds, prizeRound, releaseMatch, taken, type Plan } from './rounds'
import { countsIn, dropHits, noticed, settleHits, type RunRule } from './rulebook'
import { stopped } from './stops'
import { DUST, free, gentle, shortage } from './treasury'

// A match with others is a run for everybody in it, and its prize is a round of the kind 'match'.
//
//   enterMatch    our site opens a run for a player and puts its id into the ticket
//   startMatch    in the countdown: the site asks the program who begins, tells each one his prize and sets the largest aside
//   overMatch     afterwards: the site asks again, ends every run at once and hands the prize to finishRounds()
//   watchMatches  the worker asks about every match that is not over, so nobody has to bring anything, and money that
//                 nobody can win any more is free again
//
// Browsers only say which match it is time to ask about. What a receipt is worth is decided in lib/matches.ts.

// ---- The program ----------------------------------------------------------------------

/** null: no answer, or one that makes no sense. In the list null: the program does not know this match. */
export type Ask = (ids: string[]) => Promise<(RoomMatch | null)[] | null>
const theProgram: Ask = async (ids) => { const at = roomsAt(); return at && askMatches(at, ids) }
let ask = theProgram
/** For tests. Without an argument it is the real one again. */
export const askWith = (a: Ask = theProgram) => { ask = a }
/** The switch of the owner. Runs alone go on as always. */
const resting = () => stopped('matches')
/** Money set aside for a match nobody ever hears of again is free after this. The program should have said so long before. */
const BACKSTOP = 2 * HOUR
/** No match lasts that long, and the program has forgotten it by then. So nobody can say any more how it ended. */
const FORGOTTEN = 3 * HOUR
/** So long a receipt is kept, to answer questions. */
const KEPT = 30 * DAY
/**
 * Since when nothing in a private lobby counts, set once by the migration. What people were told before the start of a match
 * holds, so one that had begun by then ends by the rule it began with. The wall private_counts in schema.ts says the same.
 */
export const privateSince = () => kvGet<number>('private.since') ?? 0
const countsAt = (m: Pick<RoomMatch, 'way' | 'as' | 'met'>, began: number) => pointsCount(m) || (began < privateSince() && countedOnce(m))

// ---- In ----------------------------------------------------------------------------------

/** For every ticket: the run it will end. link: by a code or as "with friends". A new session when anything has changed that a run is measured by. */
export async function enterMatch(row: GameRow, wallet: string | null, address: string | null, link: boolean, sessionId?: string): Promise<{ session: PlaySession; runId: string }> {
  const room = link ? 2 : 1
  const session = (sessionId ? await sameSession(row, sessionId, wallet, address, room) : null) ?? await startSession(row, wallet, address, room)
  return { session, runId: (await startRun(row, session.sessionId, wallet, {}, true)).runId }
}

interface SeatRow { id: string; wallet: string | null; rules: string; started_at: number; ended_at: number | null; reason: string | null; version_n: number; minutes: number; visitor: string | null; room: number; match_id: string | null; holds: number | null }
/** The run of a ticket, when our site has opened it for a match of this sort in this version. */
function seatOf(row: GameRow, m: Pick<RoomMatch, 'id' | 'version' | 'met'>, runId: string): SeatRow | null {
  const x = get<SeatRow>(`SELECT r.*, s.version_n, COALESCE(r.minutes, s.minutes) minutes, s.visitor, s.room, x.match_id, x.holds FROM runs r JOIN sessions s ON s.id = r.session_id LEFT JOIN seats x ON x.run_id = r.id WHERE r.id = ? AND r.game_id = ?`, runId, row.id)
  return x && x.room === (m.met === 'open' ? 1 : 2) && x.version_n === m.version && (x.match_id === null || x.match_id === m.id) ? x : null
}
/** The run with which this session is in the match. A page that was loaded again has a new session, and the wallet is the same. */
export const runIn = (match: string, sessionId: string): string | null =>
  get<{ id: string }>('SELECT r.id FROM seats x JOIN runs r ON r.id = x.run_id WHERE x.match_id = ?1 AND (r.session_id = ?2 OR r.wallet = (SELECT wallet FROM sessions WHERE id = ?2)) ORDER BY r.session_id = ?2 DESC', match, sessionId)?.id ?? null

/** Whether one of his runs stands in the receipt. */
export const playedIn = (match: string, sessionId: string) => get(`SELECT 1 FROM matches m, json_each(m.receipt, '$.seats') s JOIN runs r ON r.id = json_extract(s.value, '$.run')
  WHERE m.id = ?1 AND (r.session_id = ?2 OR r.wallet = (SELECT wallet FROM sessions WHERE id = ?2))`, match, sessionId) !== undefined

/** matches.worth, by run: what each player was told before the start, and what came of it. */
interface Told { before?: MatchWorth; after?: After }
interface After {
  place: number | null; won: boolean; why: MatchGot['why']
  /** Base units that were promised to him for this win. */
  promised: string
  /** What rules gave, and what to know about it. */
  hits: RuleHit[]; news: string[]
}
const toldOf = (id: string) => JSON.parse(get<{ worth: string | null }>('SELECT worth FROM matches WHERE id = ?', id)?.worth ?? '{}') as Record<string, Told>

// ---- Before: what it is worth ------------------------------------------------------------------

const whole = (n: bigint) => Number(n / COIN_UNIT)
const prizeSet = (row: GameRow) => economyOf(row).treasury.matchPrize
/** What somebody needs so that a win over him, or by him, is worth something. */
export const holdToCount = (row: GameRow) => BigInt(Math.max(prizeSet(row)?.minHold ?? 0, LEAST_HOLD)) * COIN_UNIT
/** The rules of a round of the kind 'match'. to: exactly so many base units for this wallet if it wins alone. need: base units that he had to hold at the start, and has to hold at the end. The creator can change that in between for the next match, not for this one. */
interface PrizeRules { match: string; share: number; to: Record<string, string>; need?: string; /** Only in a format: what each place gets. to is the whole prize then, and partsOf() divides it. */ places?: number[] }

/** Balances of all of them at the same moment, so one stack of coins is in one wallet only. Null when Solana does not answer. */
async function balances(row: GameRow, wallets: string[]): Promise<Map<string, bigint> | null> {
  for (const w of wallets) forgetBalance(w, row.mint)
  try {
    const held = await Promise.all(wallets.map((w) => coinBalance(w, row.mint!)))
    return new Map(wallets.map((w, i) => [w, held[i]!]))
  } catch { return null }
}

/**
 * So often today: prizes this player won, and prizes for which he was one of those who were beaten, also in matches that
 * still run. By wallet and by connection. Whoever shares a win counts as beaten too, or eight wallets of one person could
 * fall in the same second and take half as much again. The value of a connection is for one day. A ticket from before
 * midnight still has the old one, and what was used up with that one stays used up.
 */
function counted(gameId: string, day: number, who: Known) {
  const n = (more: string) => get<{ n: number }>(`SELECT COUNT(DISTINCT x.match_id) n FROM prize_seats x WHERE x.game_id = ? AND x.day >= ? AND ((x.wallet = ? AND x.day = ?) OR x.came = ?) AND ${more}`, gameId, day - DAY, who.wallet, day, who.from!)!.n
  return { wins: n('x.won = 1'), beaten: n('(x.won IS NOT 1 OR EXISTS (SELECT 1 FROM prize_seats o WHERE o.match_id = x.match_id AND o.won = 1 AND o.wallet <> x.wallet))') }
}
const beatBefore = (gameId: string, day: number, a: Known, b: Known) => get<{ n: number }>(`SELECT COUNT(DISTINCT x.match_id) n FROM prize_seats x JOIN prize_seats y ON y.match_id = x.match_id
  WHERE x.game_id = ?1 AND x.day >= ?2 AND x.won = 1 AND ((x.wallet = ?3 AND x.day = ?4) OR x.came = ?5) AND y.won = 0 AND ((y.wallet = ?6 AND y.day = ?4) OR y.came = ?7)`, gameId, day - DAY, a.wallet, day, a.from!, b.wallet, b.from!)!.n
/** He finished an earlier match first and went on before it was over. In "last" whoever goes on has lost. */
const stillIn = (gameId: string, wallet: string, id: string) => get(`SELECT 1 FROM prize_seats p JOIN matches m ON m.id = p.match_id WHERE p.game_id = ? AND p.wallet = ? AND p.match_id <> ? AND m.ended_at IS NULL AND m.kind <> 'last'`, gameId, wallet, id) !== undefined

/** Whether this value of a connection is one of this day, see visitorOf in play.ts. */
const isOf = (from: string, day: number) => from.startsWith(`${day / DAY}.`)
const barredIn = (row: GameRow, wallet: string) => cannotWin(row).has(wallet)

/**
 * For every match, in its countdown. Any page may say it, once or eight times. Without an answer of the program nothing is
 * written, and the match counts all the same: only without a prize.
 */
export function startMatch(row: GameRow, id: string): Promise<void> {
  return oneAtATime(`match:${id}`, async () => {
    if (get('SELECT 1 FROM matches WHERE id = ?', id)) return
    const asked = Date.now()
    const m = (await ask([id]))?.[0]
    if (!m || m.game !== row.id || m.phase === 'over') return
    const began = asked + (m.phase === 'countdown' ? m.ms : -m.ms)
    const set = prizeSet(row), points = countsAt(m, began), against = m.way === 'versus' && m.met === 'open', contested = against && !forPoints(m.format)
    const rows = m.runs.map((r) => seatOf(row, m, r))
    const wallets = [...new Set(rows.flatMap((x) => (x?.wallet ? [x.wallet] : [])))]
    const money = Boolean(contested && set && paysSince(row, began) && !resting())
    // While the owner has stopped payouts a prize is promised as always, and paid after "go". After a restore nobody knows yet what is in the pot, and with a wrong clock not what was taken in the last 24 hours.
    const sure = money && !booksHeld() && !clockOff()
    // All of it at once, because the countdown is five seconds.
    const [held, lack, rate] = await Promise.all([contested ? balances(row, wallets) : null, sure ? shortage(row).catch(() => null) : null, sure ? rateOf(row, set!.share).catch(() => null) : null])
    tx(() => {
      const now = Date.now(), need = holdToCount(row), day = utcDay(now)
      if (get('SELECT 1 FROM matches WHERE id = ?', id)) return
      const known = rows.map((x): Known | null => (x?.wallet ? { wallet: x.wallet, from: x.visitor, holds: (held?.get(x.wallet) ?? 0n) >= need, barred: barredIn(row, x.wallet) } : null))
      const can = known.flatMap((k, i) => (k && k.holds && !k.barred && k.from !== null ? [i] : []))
      const used = new Map(can.map((i) => [i, counted(row.id, day, known[i]!)]))
      const side = (i: number) => (m.format ? m.sides?.[i] ?? i : m.as === 'last' ? sideOf(i, m.side) : i), party = (i: number) => m.parties?.[i] ?? null
      const rival = (i: number, j: number) => rivals({ side: side(i), party: party(i) }, { side: side(j), party: party(j) })
      /** People in it whom he can beat, one for each connection, and those of them who count for a prize of his. */
      const others = (i: number) => {
        const seen = new Map<string, boolean>()
        for (const j of can) if (rival(i, j) && elsewhere(known[i]!, known[j]!)) seen.set(known[j]!.from!, (seen.get(known[j]!.from!) ?? true) && used.get(j)!.beaten < MATCH_PRIZE.beaten && beatBefore(row.id, day, known[i]!, known[j]!) < MATCH_PRIZE.pair)
        return { all: seen.size, now: [...seen.values()].filter(Boolean).length }
      }
      const why = (i: number): BeforeWhy | null => {
        const k = known[i]
        // Signing in would change nothing in a private lobby.
        if (!points) return 'link'
        if (!k) return 'guest'
        if (resting()) return 'rests'
        if (against && !contested) return 'goal'
        if (!contested) return null
        if (k.barred) return 'own'
        if (!held) return 'late'
        if (!k.holds) return 'coins'
        const o = others(i)
        if (!o.all) return 'nobody'
        if (!money) return null
        if (stillIn(row.id, k.wallet, id)) return 'before'
        // With a ticket from yesterday nobody can say when the next one is possible, and with the next ticket it is.
        if (used.get(i)!.wins >= MATCH_PRIZE.wins) return isOf(k.from!, day) ? 'twice' : 'late'
        if (!o.now) return 'again'
        return !lack || !rate || now > began + TIMES.slip ? 'late' : null
      }
      const whys = rows.map((_, i) => why(i)), playing = money && lack && rate ? can.filter((i) => whys[i] === null) : []
      const inPot = free(row.id, 'prizes'), took = playing.length ? taken(row.id, now) : NOTHING
      const pot: Sum = { quote: inPot.quote - (lack?.quote ?? 0n), coin: inPot.coin - (lack?.coin ?? 0n) }
      const prizes = new Map(playing.map((i) => [i, prizeOver(row, set!.share, others(i).now, pot, took, rate!)]))
      const largest = [...prizes.values()].reduce((a, b) => (b && (!a || b.promise > a.promise) ? b : a), null)
      /** Nothing for him although he could win: enough was taken in the last 24 hours, or the pot is too small for so few people, or for any match. */
      const nothing = (i: number): BeforeWhy => (prizeOver(row, set!.share, others(i).now, pot, NOTHING, rate!) ? 'spent' : prizeOver(row, set!.share, (m.format?.people.most ?? 8) - 1, pot, took, rate!) ? 'few' : 'empty')
      // A side shares it, and the part of somebody on it who cannot win stays in the pot.
      const places = m.format ? set?.places : undefined, sides = new Set(can.map(side)).size, first = (i: number) => (m.format ? BigInt(partOf(places, 1, { sides, on: rows.filter((_, j) => side(j) === side(i)).length, tied: 1 })) : 1_000_000n / BigInt(m.side))
      const told: Record<string, Told> = {}, friends = m.format ? namesOf(m) : undefined
      rows.forEach((x, i) => {
        if (!x) return
        const prize = m.format ? whole((prizes.get(i)?.promise ?? 0n) * first(i) / 1_000_000n) : whole((prizes.get(i)?.promise ?? 0n) / BigInt(m.side))
        const own = known[i] && !resting() && points, win = own && contested && known[i]!.holds && !known[i]!.barred && others(i).all > 0
        told[x.id] = { before: { counts: win || (own && m.way === 'team') ? 'all' : own ? 'points' : 'none', prize, why: whys[i] ?? (playing.includes(i) && prize === 0 ? nothing(i) : null), ...(whys[i] === 'coins' && { need: whole(need) }) } }
      })
      run(`INSERT INTO matches(id, game_id, version_n, way, kind, met, began_at, worth, created_at, format) VALUES(?,?,?,?,?,?,?,?,?,?)`, id, row.id, m.version, m.way, m.as, m.met, began, JSON.stringify(told), now, m.format ? JSON.stringify(m.format) : null)
      rows.forEach((x, i) => { if (x) run('INSERT INTO seats(run_id, match_id, holds, side, party) VALUES(?,?,?,?,?)', x.id, id, held && known[i] ? (known[i]!.holds ? 1 : 0) : null, m.format ? side(i) : null, friends?.[i] ?? null) })
      if (!largest) return
      const rules: PrizeRules = { match: id, share: set!.share, need: String(need), to: Object.fromEntries([...prizes].flatMap(([i, p]) => (p ? [[known[i]!.wallet, String(p.promise)]] : []))), ...(places && { places }) }
      // From this moment it counts towards what can leave the pot in 24 hours, so a hundred matches at the same time cannot promise more than one after the other.
      run(`INSERT INTO rounds(id, game_id, kind, rules, status, starts_at, ends_at, quote, coin, took_quote, took_coin, settled_at, capped, created_at) VALUES(?1,?2,'match',?3,'running',?4,?5,?6,?7,?6,?7,?8,1,?8)`,
        prizeRound(id), row.id, JSON.stringify(rules), began, now + BACKSTOP, String(largest.quote), String(largest.coin), now)
      for (const i of can) run('INSERT OR IGNORE INTO prize_seats(match_id, game_id, wallet, came, day, side, party) VALUES(?,?,?,?,?,?,?)', id, row.id, known[i]!.wallet, known[i]!.from!, day, m.format ? side(i) : null, friends?.[i] ?? null)
    })
  })
}

/** With whom he came, as it stands in the books: a number that means nothing outside of this match. */
const nameOf = (party: number | null | undefined) => (party == null ? null : String(party))
/**
 * The same for everybody at the start. Too many friends for one side, because the creator has changed the ways to play while they were in
 * the room: then the books do not call them friends, and judge() still does.
 */
const namesOf = (m: Pick<RoomMatch, 'sides' | 'parties'>) => m.parties?.map((p, i) => (p !== null && m.parties!.some((o, j) => o === p && m.sides?.[j] !== m.sides?.[i]) ? null : nameOf(p)))
const NO_SOL: Rate = { in: 1n, out: 0n, most: 0n }
/** How many coins SOL buys now, asked with the largest prize there can be. */
async function rateOf(row: GameRow, share: number): Promise<Rate> {
  const largest = leftOf24h(free(row.id, 'prizes').quote, 0n, share), most = largest < DUST ? 0n : await gentle(row, largest)
  return most < DUST ? NO_SOL : { in: most, out: BigInt((await chain().quote(gameRef(row), 'buy', most, 100)).amountOut), most }
}
/** SOL that buys so many coins now, with a little room. Never more than what was set aside. */
async function costOf(row: GameRow, coins: bigint, most: bigint): Promise<bigint> {
  if (coins <= 0n || most < DUST) return 0n
  const between = (n: bigint) => (n < DUST ? DUST : n > most ? most : n)
  let q = between(BigInt(Math.ceil((Number(coins) / Number(COIN_UNIT)) * row.price_quote * 1.02e9)))
  for (let i = 0; i < 4; i++) {
    const out = BigInt((await chain().quote(gameRef(row), 'buy', q, 100)).amountOut)
    if (q === most || (out * 100n >= coins * 101n && out * 100n <= coins * 104n)) break
    q = between((q * coins * 102n) / (out * 100n || 1n) + 1n)
  }
  return q
}

/** What the page shows a player in the countdown. Nothing was written: the check took too long, or he is a guest in a match we know nothing of yet. */
export function worthOfMatch(id: string, runId: string | null, sessionId?: string): MatchWorth {
  const told = runId ? toldOf(id)[runId]?.before : undefined
  if (!told && sessionId && get<{ room: number }>('SELECT room FROM sessions WHERE id = ?', sessionId)?.room === 2) return { counts: 'none', prize: 0, why: 'link' }
  return told ?? { counts: resting() ? 'none' : 'points', prize: 0, why: resting() ? 'rests' : 'late' }
}

// ---- Afterwards ----------------------------------------------------------------------------------

/** The program does not know it any more. Its runs bring nothing, and nothing is used up. */
function lost(id: string) {
  tx(() => {
    if (run(`UPDATE matches SET ended_at = ?, why = 'lost' WHERE id = ? AND ended_at IS NULL`, Date.now(), id).changes === 0) return
    for (const { run_id } of all<{ run_id: string }>('SELECT run_id FROM seats WHERE match_id = ?', id)) {
      dropHits('ref = ?', run_id)
      run('UPDATE runs SET ended_at = COALESCE(ended_at, ?), reason = ? WHERE id = ? AND accepted = 0', Date.now(), AFTER_WHY.broke, run_id)
    }
    run('UPDATE seats SET ms = 0 WHERE match_id = ? AND ms IS NULL', id)
    releaseMatch(id)
  })
}

/**
 * When the disk died and a copy took its place, or null. reconcile.ts keeps it in its report. The program goes on
 * meanwhile, so it can tell us about a match that we have settled and paid already, and only the copy does not know.
 */
const putBackAt = () => booksHeld()?.foundAt ?? kvGet<{ foundAt: number }>('books.report')?.foundAt ?? null
/** The chain has a payment from rules for this player since then, and it had everything in it that he was owed. */
const rulesPaid = (gameId: string, wallet: string, since: number) =>
  get(`SELECT 1 FROM rewards WHERE game_id = ? AND wallet = ? AND round GLOB ? AND paid_at >= ? LIMIT 1`, gameId, wallet, `${gameId}-r-*`, since) !== undefined

/**
 * Whenever somebody says that this match is over, and every ten seconds from the worker. Repeating it changes nothing.
 * False: not over yet, or no answer. Null: neither the program nor we know it. Throws when Solana does not answer, and then nothing is written.
 */
export function overMatch(row: GameRow, id: string, answer?: RoomMatch | null): Promise<boolean | null> {
  return oneAtATime(`match:${id}`, async () => {
    const before = get<{ ended_at: number | null; game_id: string }>('SELECT ended_at, game_id FROM matches WHERE id = ?', id)
    if (before && before.game_id !== row.id) return false
    if (before && before.ended_at !== null) return true
    const asked = Date.now()
    if (answer === undefined) {
      const list = await ask([id])
      if (!list) return false
      answer = list[0] ?? null
    }
    if (answer === null) { if (before) lost(id); return before ? true : null }
    if (answer.game !== row.id) fail(404, 'no_match', 'This match was in another game.')
    if (answer.phase !== 'over' || !answer.receipt) return false
    const r = answer.receipt, ended = asked - answer.ms, need = holdToCount(row), again = ended < (putBackAt() ?? 0)
    // First the books learn from the chain what was paid for it before the disk died.
    if (again && booksHeld()) return false
    const rows = r.seats.map((s) => seatOf(row, r, s.run)), wallets = [...new Set(rows.flatMap((x) => (x?.wallet ? [x.wallet] : [])))]
    const held = await balances(row, wallets)
    if (!held) fail(503, 'balance_unavailable', AFTER_WHY.waits)
    const who = new Map(await Promise.all(wallets.map(async (w) => [w, await standingOf(row, w)] as const)))
    const round = get<RoundRow>(`SELECT * FROM rounds WHERE id = ? AND status = 'running'`, prizeRound(id)), promise = round ? JSON.parse(round.rules) as PrizeRules : null
    const has = (w: string, least = need) => held!.get(w)! >= least
    // Whoever had the coins at the start counts as beaten, also when he has sold them since. Who came later is asked now.
    const { seen, went, early } = parked(row, r, rows, ended), known = rows.map((x): Known | null => (x?.wallet ? { wallet: x.wallet, from: x.visitor, holds: x.holds === null ? has(x.wallet) : x.holds === 1, barred: barredIn(row, x.wallet) } : null))
    // While matches rest nobody has won anything, like in one that we cut off ourselves.
    const rests = resting(), j = judge(rests ? { ...seen, why: 'restart' } : seen, known)
    const to = promise?.to ?? {}, shares = BigInt(Math.max(r.side, j.shares)), parts = r.format ? partsOf(seen, j, promise?.places) : null
    // In a format second and third can get a part as well. Who has won gets one entry in any case, because he is told why it is nothing.
    const paid = parts ? r.seats.flatMap((_, i) => (parts[i]! > 0 || j.won.includes(i) ? [i] : [])) : j.won, part = (i: number) => { const all = BigInt(to[known[i]!.wallet] ?? 0); return parts ? all * BigInt(parts[i]!) / 1_000_000n : all / shares }
    const wins = new Map(paid.map((i) => [i, { coin: part(i), has: has(known[i]!.wallet, promise?.need ? BigInt(promise.need) : need) }]))
    const sum = [...wins.values()].reduce((n, p) => n + (p.has ? p.coin : 0n), 0n), coin = round ? (BigInt(round.coin) < sum ? BigInt(round.coin) : sum) : 0n
    // Without a price nothing is written either, and the worker comes back.
    const quote = round && sum > coin ? await costOf(row, sum - coin, BigInt(round.quote)) : 0n
    openRounds(row.id)
    tx(() => settle(row, { id, r: seen, went, early, ended, again, rows, known, j, rests, who, wins, coin, quote }))
    return true
  })
}

/**
 * Whoever began something else was not there from then on, unless he was out or had finished before: a run alone, or another
 * match. went: those for whom it ended like that. A new ticket alone says nothing, he may only have lost his connection.
 * early: who says that he is home sooner than anybody can be. He was there until then, has no place, and is believed about nobody.
 */
function parked(row: GameRow, r: Receipt, rows: (SeatRow | null)[], ended: number): { seen: Receipt; went: Set<number>; early: Set<number> } {
  const began = ended - r.length, went = new Set<number>(), early = new Set<number>(), least = r.as === 'race' ? (r.least ?? 0) * SECOND : 0
  const next = (x: SeatRow) => get<{ at: number | null }>(`SELECT MIN(m.began_at) at FROM runs o JOIN seats y ON y.run_id = o.id JOIN matches m ON m.id = y.match_id
    WHERE o.game_id = ? AND o.wallet = ? AND o.started_at > ? AND m.began_at > ? AND m.id <> ?`, row.id, x.wallet, x.started_at - HOUR, began, r.id)!.at
  return { went, early, seen: { ...r, seats: r.seats.map((s, i) => {
    if (s.done !== null && s.done < least) { early.add(i); return { ...s, out: Math.min(s.done, s.out ?? Infinity), done: null, says: null } }
    const x = rows[i], left = x ? Math.min(x.ended_at ?? Infinity, next(x) ?? Infinity) : Infinity, at = Math.max(s.in, left - began)
    if (at >= r.length - SECOND || (s.done !== null && s.done <= at + 5 * SECOND) || (s.out !== null && s.out <= at)) return s
    went.add(i)
    return { ...s, out: at, done: r.as === 'last' ? at : null, says: null }
  }) } }
}

/** wins: what each winner was promised, and whether he still holds the coins he needs. coin, quote: what of it is there, and what the rest costs now. */
interface Settled { id: string; r: Receipt; went: Set<number>; early: Set<number>; ended: number; /** Maybe not for the first time, see putBackAt(). */ again: boolean; rows: (SeatRow | null)[]; known: (Known | null)[]; j: Judged; rests: boolean; who: Map<string, Standing>; wins: Map<number, { coin: bigint; has: boolean }>; coin: bigint; quote: bigint }
function settle(row: GameRow, { id, r, went, early, ended, again, rows, known, j, rests, who, wins, coin, quote }: Settled) {
  const now = Date.now(), was = get<{ ended_at: number | null; began_at: number }>('SELECT ended_at, began_at FROM matches WHERE id = ?', id)
  // The site and the worker are two programs.
  if (was && was.ended_at !== null) return
  // Like endRun: what is known within ten seconds still counts for the round in which the match ended.
  // After a restore only for that one: it was paid, or it is still open.
  const at = Math.min(again ? ended : Math.max(ended, now - COUNTED_AFTER + SECOND), now), began = ended - r.length, day = utcDay(at), fair = countsAt(r, was?.began_at ?? began)
  if (!was) run(`INSERT INTO matches(id, game_id, version_n, way, kind, met, began_at, created_at, format) VALUES(?,?,?,?,?,?,?,?,?)`, id, row.id, r.version, r.way, r.as, r.met, began, now, r.format ? JSON.stringify(r.format) : null)
  run('UPDATE matches SET ended_at = ?, why = ?, receipt = ? WHERE id = ?', ended, r.why, JSON.stringify(r), id)

  // First every run ends, then the wins are written down, because a win needs a run that counts.
  const whys = rows.map((x, i): AfterWhy | 'guest' | 'rests' | 'link' | null => {
    const s = r.seats[i]!
    // The site has opened this run after he says he came in: then the time is not true.
    if (!x || r.why === 'restart' || (x.ended_at !== null && x.reason !== REPLACED) || x.started_at > began + s.in + 5 * SECOND) return 'broke'
    // The one reason for everybody in there, also for whoever did nothing or left at once.
    if (!fair) return 'link'
    if (x.wallet === null) return 'guest'
    if (rests) return 'rests'
    const { scoring, match } = publishedManifest(row.id, x.version_n), ms = inMs(r, s), most = widestScore({ maxPerRun: Math.min(scoring.maxPerRun, mostPoints(r, s, match?.least)), maxPerSecond: scoring.together ?? scoring.maxPerSecond }, JSON.parse(x.rules) as RunRule[], (Math.min(ms, x.minutes ? x.minutes * MINUTE : Infinity) + NETWORK_SLACK) / 1000)
    return early.has(i) ? 'high' : went.has(i) && s.done === null ? 'other' : hereMs(r, s) < MIN_RUN ? 'brief' : idle(s) ? 'idle' : s.score > most ? 'high' : null
  })
  rows.forEach((x, i) => {
    if (!x) return
    const s = r.seats[i]!, bad = whys[i]
    // Whoever came later than his friends can have found their side full. Then the books do not call them friends, and judge() still does.
    const friends = nameOf(s.party), torn = friends !== null && get('SELECT 1 FROM seats WHERE match_id = ? AND party = ? AND side IS NOT ?', id, friends, s.side) !== undefined
    if (x.match_id === null) run('INSERT INTO seats(run_id, match_id, holds, ms, side, party) VALUES(?,?,?,?,?,?)', x.id, id, null, playedMs(r, s), r.format ? s.side : null, r.format && !torn ? friends : null)
    else run('UPDATE seats SET ms = ? WHERE run_id = ?', playedMs(r, s), x.id)
    if (x.ended_at !== null && x.reason !== REPLACED) return
    run('UPDATE runs SET ended_at = ?, score = ?, plain = ?, accepted = ?, reason = ? WHERE id = ?', at, s.score, s.score, bad ? 0 : 1, bad ? reasonOf(bad) : null, x.id)
  })
  // Was there at the start, and the program has no word about him.
  run('UPDATE seats SET ms = 0 WHERE match_id = ? AND ms IS NULL', id)

  const ok = (i: number) => whys[i] === null, pays = new Set<number>()
  for (const b of j.beats) {
    if (!ok(b.winner)) continue
    const w = rows[b.winner]!, l = rows[b.loser]!, from = known[b.loser]!.from!
    // Two people behind one connection are one, also inside this match.
    const times = get<{ n: number }>('SELECT COUNT(DISTINCT run_id) n FROM beats WHERE game_id = ? AND winner = ? AND day >= ? AND ((loser = ? AND day = ?) OR loser_from = ?)', row.id, w.wallet, day - DAY, l.wallet, day, from)!.n
    if (times < MATCH.rule) pays.add(b.winner)
    run('INSERT OR IGNORE INTO beats(run_id, game_id, winner, loser, loser_from, day, points) VALUES(?,?,?,?,?,?,?)', w.id, row.id, w.wallet, l.wallet, from, day, times < MATCH.board ? 1 : 0)
  }

  const told = toldOf(id), { rules } = economyOf(row), { moments } = publishedManifest(row.id, r.version)
  const set = prizeSet(row), prize = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', prizeRound(id))
  rows.forEach((x, i) => {
    if (!x) return
    const s = r.seats[i]!, ms = playedMs(r, s), won = ok(i) && j.won.includes(i), mine = wins.get(i)
    let hits: RuleHit[] = []
    const newest = get<{ id: number }>('SELECT COALESCE(MAX(id), 0) id FROM rule_hits')!.id
    for (const rule of rules) {
      // Which way it is was not known while they played. A rule for another one gives nothing, and uses nothing up.
      const { when } = rule, moment = when.on === 'moment' ? moments.find((m) => m.key === when.key) : undefined
      // Who came in first, and who came home at all, is said by the receipt, and not by a game.
      if (!countsIn(rule, r.way) || (moment && ((moment.place !== undefined && !inFirst(j, i, moment.place)) || !couldBe(r, s, moment)))) dropHits('ref = ? AND rule_id = ?', x.id, rule.id)
    }
    hits.push(...settleHits(row, x.id, ok(i), ms))
    if (ok(i)) {
      const wallet = x.wallet!, me = who.get(wallet)!
      hits.push(...noticed(row, wallet, me, { on: 'end', run: x.id, lasted: ms, way: r.way }), ...noticed(row, wallet, me, { on: 'streak', days: streakOf(row.id, wallet, now), lasted: ms, way: r.way }))
      // Winning pays as often as it does over the same person: three times a day.
      if (pays.has(i)) hits.push(...noticed(row, wallet, me, { on: 'won', run: x.id, lasted: ms, way: r.way, among: (first) => inFirst(j, i, first) }))
    }
    // Things and badges are gone with the disk, so they are given again. Coins are in his wallet.
    const had = again && ok(i) && rulesPaid(row.id, x.wallet!, ended) && hits.some((h) => h.given.some((g) => g.do === 'coins'))
    if (had) {
      run(`UPDATE rule_hits SET status = 'closed' WHERE game_id = ? AND wallet = ? AND status = 'counted' AND coin <> '0' AND (ref = ? OR id > ?)`, row.id, x.wallet, x.id, newest)
      hits = hits.map((h) => ({ ...h, given: h.given.filter((g) => g.do !== 'coins') }))
    }
    const before = told[x.id]?.before, gets = ok(i) && mine !== undefined, promised = gets ? mine.coin : 0n
    const why = ((): MatchGot['why'] => {
      if (whys[i]) return whys[i]!
      if (!won && !(gets && promised > 0n)) return lostWhy(r, j, i, known[i]!.holds && !known[i]!.barred) ?? (firstHere(r, i, j) ? before?.why ?? 'nobody' : null)
      // It was promised, and it is not there any more: given back in the meantime, or the chain has paid somebody else before the disk died.
      if (promised === 0n && before?.prize && !before.why) return get('SELECT 1 FROM prize_seats WHERE match_id = ? AND won = 1 AND wallet <> ?', id, x.wallet) ? 'taken' : 'stuck'
      if (promised === 0n) return before ? before.why : !set || !paysSince(row, was?.began_at ?? began) ? null : s.in > 0 ? 'midway' : 'late'
      if (!mine!.has) return 'sold'
      // Everybody waited too long for the program, or the money has been given back in the meantime.
      return prize?.status !== 'running' ? 'stuck' : (r.format ? won && j.tie : j.shares > r.side) ? 'tie' : null
    })()
    const news = ok(i) ? endedMeanwhile(row, x.wallet!, x.started_at, at).map((n) => (n.next ? `“${n.name}” ended while you played, so this match counts for its next round.` : `“${n.name}” ended before this match did, so it does not count for it.`)) : []
    if (had) news.push('What rules gave you for this match was paid already.')
    told[x.id] = { ...told[x.id], after: { place: j.open.includes(i) ? null : j.places[i] ?? null, won, why, promised: String(promised), hits, news } }
  })
  run('UPDATE matches SET worth = ? WHERE id = ?', JSON.stringify(told), id)

  // After a restore it can be over already, because reconcile.ts has found its payment on the chain. Then nothing about it changes any more.
  if (prize?.status !== 'running') return
  const winners = [...wins].filter(([i, p]) => ok(i) && p.has && p.coin > 0n)
  if (!winners.length) return releaseMatch(id)
  for (const [i] of winners) run('UPDATE prize_seats SET won = 1, place = ? WHERE match_id = ? AND wallet = ?', r.format ? j.places[i]! : null, id, known[i]!.wallet)
  run('UPDATE prize_seats SET won = 0 WHERE match_id = ? AND won IS NULL', id)
  const plan: Plan = { since: now, to: winners.map(([i, p]) => ({ wallet: known[i]!.wallet, rank: r.format ? j.places[i]! : 1, weight: String(p.coin) })) }
  // Only what the promised coins cost now. The rest of what was set aside is free again.
  run(`UPDATE rounds SET status = 'paying', ends_at = ?1, quote = ?2, coin = ?3, took_quote = ?2, took_coin = ?3, settled_at = ?4, plan = ?5 WHERE id = ?6 AND status = 'running'`,
    ended, String(quote), String(coin), now, JSON.stringify(plan), prizeRound(id))
}
/** What stands in his run. */
const reasonOf = (w: AfterWhy | 'guest' | 'rests' | 'link') => (w === 'guest' ? 'Sign in to get on the leaderboard.' : w === 'link' ? BEFORE_WHY.link : w === 'rests' ? BEFORE_WHY.rests : AFTER_WHY[w])

/** On his own screen he came in first, or he was never beaten. */
const firstHere = (r: Receipt, i: number, j?: Judged) => { const s = r.seats[i]!; if (r.format && j?.places[i]) return j.places[i] === 1; return r.way === 'versus' && (r.as === 'last' ? s.done === null : s.says?.[s.seat] === 1) }
/** Why somebody whose points count has not won. Null: somebody else was better, or it is something from before the match. */
function lostWhy(r: Receipt, j: Judged, i: number, can: boolean): MatchGot['why'] {
  const s = r.seats[i]!
  // It counts by the rule from before, see privateSince().
  if (r.met === 'link') return null
  if (r.way === 'versus' && forPoints(r.format)) return 'goal'
  if (r.format ? leftIt(r, s) : s.out !== null && s.done === null) return 'gone'
  if (j.doubted.includes(i)) return 'differ'
  // The own seat has no place among those who can win: nobody of them was in it with him for long enough.
  if (r.format && can && (j.why === 'differ' || j.why === 'silent') && j.places[i] === null) return s.away * 2 >= r.length ? 'away' : j.why
  if (r.way === 'versus' && r.as !== 'last' && j.places[i] === null && can && j.of > 1 && r.length >= MATCH.together) return s.in > SECOND ? 'midway' : 'apart'
  if (j.why === 'silent' && can && (!s.says || firstHere(r, i, j))) return s.away * 2 >= r.length ? 'away' : 'silent'
  if (!firstHere(r, i, j)) return null
  return j.why === 'short' ? 'short' : s.away * 2 >= r.length ? 'away' : j.why === 'differ' ? (r.seats.some((o, n) => n !== i && o.out === null && s.says?.[o.seat] === 1) ? 'even' : 'differ') : null
}

/** Every match that is not over, a page at a time. The worker calls it every ten seconds. */
export async function watchMatches(): Promise<void> {
  const open = all<{ id: string; game_id: string }>('SELECT id, game_id FROM matches WHERE ended_at IS NULL ORDER BY began_at')
  for (let i = 0; i < open.length; i += ASK_MOST) {
    const some = open.slice(i, i + ASK_MOST), list = await ask(some.map((m) => m.id))
    if (!list) return
    for (const [n, m] of some.entries()) {
      const answer = list[n] ?? null
      if (answer === null || answer.phase === 'over') await overMatch(gameById(m.game_id)!, m.id, answer).catch((e: unknown) => logError(`match ${m.id}`, e))
    }
  }
}

/** Closes what nobody will ever hear of again, and forgets receipts that are a month old. */
export function tidyMatches(now = Date.now()): void {
  // The program is gone for good, or this site has none any more. One that begins in an hour was written down while the clock was wrong.
  for (const { id } of all<{ id: string }>('SELECT id FROM matches WHERE ended_at IS NULL AND (began_at < ? OR began_at > ?)', now - FORGOTTEN, now + HOUR)) lost(id)
  // Somebody went in, and it never began.
  dropHits(`created_at < ?1 AND ref IN (SELECT r.id FROM runs r JOIN sessions s ON s.id = r.session_id LEFT JOIN seats x ON x.run_id = r.id LEFT JOIN matches m ON m.id = x.match_id WHERE s.room <> 0 AND r.id = rule_hits.ref AND r.started_at < ?1 AND (m.id IS NULL OR m.ended_at IS NOT NULL))`, now - FORGOTTEN)
  run('UPDATE matches SET receipt = NULL WHERE receipt IS NOT NULL AND ended_at < ?', now - KEPT)
}

/** What a winner of this match had to hold, in whole coins. */
function promisedNeed(id: string): number | undefined {
  const round = get<{ rules: string }>('SELECT rules FROM rounds WHERE id = ?', prizeRound(id)), need = round && (JSON.parse(round.rules) as PrizeRules).need
  return need ? whole(BigInt(need)) : undefined
}
/** What a page shows after a match, whoever has asked first. The one reason is the first that fits. */
export function matchGot(id: string, runId: string | null, played = false): MatchGot {
  const nothing = { place: null, won: false, prize: 0, lines: [] }
  const m = get<{ ended_at: number | null; game_id: string }>('SELECT ended_at, game_id FROM matches WHERE id = ?', id)
  if (!m || m.ended_at === null) return { ...nothing, waits: true, why: 'waits' }
  const after = runId ? toldOf(id)[runId]?.after : undefined, wallet = runId ? get<{ wallet: string | null }>('SELECT wallet FROM runs WHERE id = ?', runId)?.wallet : null
  // He has watched, or came in too late to play. Whoever has played and stands in no list of ours, hears that it brings nothing.
  if (!after) return { ...nothing, waits: false, why: runId || played ? 'broke' : null }
  const row = gameById(m.game_id)!, promised = BigInt(after.promised), n = (coins: number) => `${coins.toLocaleString('en-US')} ${row.symbol}`
  const paid = wallet ? get<{ coin: string; status: string }>('SELECT coin, status FROM rewards WHERE game_id = ? AND round = ? AND wallet = ?', row.id, prizeRound(id), wallet) : undefined
  const prize = paid ? whole(BigInt(paid.coin)) : 0, status = get<{ status: string }>('SELECT status FROM rounds WHERE id = ?', prizeRound(id))?.status
  // He had won, and then the chain said that somebody else has the prize, see atItsPlace() in reconcile.ts.
  const gone = !paid && wallet && promised > 0n && get('SELECT 1 FROM prize_seats WHERE match_id = ? AND wallet = ? AND won = 0', id, wallet) !== undefined
  const why = gone ? 'taken' : paid ? (BigInt(paid.coin) < promised ? 'dear' : after.why === 'tie' ? 'tie' : null)
    // Fixed and not bought yet, or it could not be bought.
    : promised > 0n && (after.why === null || after.why === 'tie') ? (status === 'paying' ? 'waits' : 'stuck') : after.why
  const lines = [
    ...(paid ? [paid.status === 'paid' ? `${n(prize)} are in your wallet.` : `${n(prize)} are on their way to your wallet${payoutsPaused() ? ' and are sent when payouts run again' : ''}.`]
      : why === 'waits' && promised > 0n ? [`Your prize of ${n(whole(promised))} is on its way${payoutsPaused() ? ' and is sent when payouts run again' : ''}.`] : []),
    ...hitLines(row, after.hits), ...after.news,
  ]
  // The number that counted for this match, and not the one for the next.
  const needed = why === 'sold' ? promisedNeed(id) : why === 'coins' ? toldOf(id)[runId!]?.before?.need : undefined
  return { waits: false, place: after.place, won: after.won, prize, lines, why, ...(needed !== undefined && { need: needed }) }
}

/** What rules gave, coins first and added up. Never more than all rules together can pay. */
function hitLines(row: GameRow, hits: RuleHit[]): string[] {
  const given = hits.flatMap((h) => h.given), promised = given.reduce((n, g) => n + (g.do === 'coins' ? g.coins : 0), 0), pot = promised ? rulePot(row) : null
  const coins = Math.min(promised, Math.floor(pot?.coins ?? 0)), hours = economyOf(row).treasury.rulePay.hours ?? 24
  const things = given.flatMap((g) => (g.do === 'item' ? [`${g.name} for free`] : g.do === 'badge' ? [`the badge ${g.name}`] : []))
  const when = payoutsPaused() ? 'when payouts run again' : hours === 24 ? 'when the day ends' : hours === 1 ? 'within the hour' : `within ${hours} hours`
  return [
    ...(coins >= 1 ? [`Rules give you up to ${coins.toLocaleString('en-US')} ${row.symbol}, paid ${when}.`] : promised ? [`Rules would pay ${row.symbol}, but their part of the pot is still empty.`] : []),
    ...(things.length ? [`You got ${listed(things)}.`] : []),
    ...new Set(hits.flatMap((h) => (h.note ? [h.note] : []))),
  ]
}
