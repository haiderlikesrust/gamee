import { closesAt, isShort, MATCH_PRIZE, matchTakes, payHours, ruleOpenAt, type Sum, type Taken } from '../limits'
import { USD, type Coming, type Contest, type Earned, type EarnedIn, type Economy, type GameCard, type RulePot, type Treasury } from '../types'
import { forPoints, onSide, partOf, restOf, type MatchFormat } from '../match'
import type { DetailTogether } from '../rooms'
import { waitingRules } from './ai/wiring'
import { all, booksHeld, get, type GameRow, type RoundRow } from './db'
import { doubtsOf, laterGone } from './fair/doubts'
import type { Money } from './ledger'
import { COIN_UNIT, coinPriceUsd, coinValueMicros, economyOf, feeBpsOf, gameById, liveManifest, prizesOpen, utcDay, worthUsd } from './lookup'
import { MINUTE } from './rate'
import { contestPrizes, forEarned, partOfSavings, passedBefore, ruleRound, rulesOf, rulesPart, sharesNow, taken, tooLittle, unpaidRounds, upTo, winnersNow, wonNow, type EventRules, type Plan, type RuleRound, type Settled } from './rounds'

import { comingTo, MATCH_WON } from './rulebook'
import { stopped } from './stops'
import { DUST, free, lamportsOf, least } from './treasury'

// What players can earn in a game right now, and what somebody has earned so far. Contests and events are in games.ts,
// because their boards belong to them. This file only reads.

const whole = (coin: bigint) => Number(coin / COIN_UNIT)

/**
 * What a prize really brings: its coins, and its SOL without the fee for turning it into coins. SOL that is too little for
 * the smallest purchase buys nothing and stays in its pot, so it is not shown as something that can be won. Buying also
 * moves the price a little. That is only known in the moment it happens, and it is small, because rounds.ts buys less when it is not.
 */
export const payable = (row: Pick<GameRow, 'fee_bps'>, { quote, coin }: { quote: bigint; coin: bigint }) =>
  ({ quote: quote >= DUST ? (quote * 10_000n) / BigInt(10_000 + feeBpsOf(row)) : 0n, coin })

// ---- Rounds that are over and not paid yet ------------------------------------------------
//
// rounds.ts pays a round some seconds after its end, and then its money has left the pot. But while the owner has stopped
// payouts, rounds end and wait, for days if it has to be. The pot still holds their money then. It is theirs, so it must not
// be shown a second time to the players of today. It is worked out with the same functions that pay it, limits included.

const without = (pot: Money, part: Money): Money => ({ quote: pot.quote - part.quote, coin: pot.coin - part.coin })

/** What can still change the board of a round that is over: runs that fall out of it, and runs we did not get to. */
const fallen = (row: GameRow) => { const f = get<{ out: number; late: number }>('SELECT (SELECT COALESCE(SUM(rowid), 0) FROM fair_runs WHERE game_id = ?1 AND out IS NOT NULL) out, (SELECT COUNT(*) FROM fair_late WHERE game_id = ?1) late', row.id)!; return `${f.out}/${f.late}` }
/** How many players win a round that is over. After a long stop hundreds of them can wait, and cards of all games ask for it. */
const won = new Map<string, { n: number; at: string }>()
export function winnersOver(row: GameRow, r: RoundRow, now: number, at = fallen(row)): number {
  const known = won.get(r.id)
  if (known?.at === at) return known.n
  const n = winnersNow(row, r)
  if (won.size > 5000) won.clear()
  if (now - r.ends_at > MINUTE) won.set(r.id, { n, at })
  return n
}

/** left: what the rounds that still run find in the prize pot. each: what those that wait take out of it, by the id of the round. */
export interface Waiting { left: Money; each: Map<string, Money>; before: Settled }
/** One answer of the server asks for this several times. */
const known = new WeakMap<GameRow, { key: string; is: Waiting }>()

/** Pays every round that is over and waits, on paper and in the order of finishRounds(). */
export function waiting(row: GameRow, now = Date.now()): Waiting {
  const key = `${now} ${get<{ n: number }>('SELECT total_changes() n')!.n}`
  const had = known.get(row)
  if (had?.key === key) return had.is
  // The prize of a match is set aside while it runs, and nobody has won it before its receipt is there.
  const over = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND status = 'running' AND kind NOT IN ('event','match') AND ends_at <= ? ORDER BY ends_at, created_at, id`, row.id, now)
  const is: Waiting = { left: free(row.id, 'prizes'), each: new Map(), before: { ids: new Set(), took: [], last: new Map() } }
  const { ids, took, last } = is.before
  const open = over.length ? unpaidRounds(row.id) : [], at = over.length ? fallen(row) : ''
  for (const r of over) {
    const rounds = upTo(open, r).filter((x) => !ids.has(x.id))
    const short = r.kind === 'contest' && isShort(rulesOf<Contest>(r))
    let takes: Money | null = null
    if (r.kind === 'rules') {
      const { sum } = get<{ sum: number }>(`SELECT COALESCE(SUM(CAST(coin AS REAL)), 0) sum FROM rule_hits WHERE game_id = ? AND day = ? AND status = 'counted' AND coin <> '0'`, row.id, r.starts_at)!
      if (sum > 0) takes = forEarned(row, rulesPart(row.id, r, is.left, { rounds, before: is.before }), BigInt(Math.round(sum)))
    } else {
      const winners = winnersOver(row, r, now, at)
      const prize = winners ? wonNow(row, r, contestPrizes(row.id, is.left, { rounds, before: is.before }).get(r.id)!) : null
      if (prize && !(short && tooLittle(row, prize, winners))) takes = { quote: prize.quote, coin: prize.coin }
    }
    if (r.contest_id) last.set(r.contest_id, { ends: r.ends_at, passed: short && !takes ? passedBefore(row.id, r.contest_id, r.starts_at, is.before) + 1 : 0 })
    ids.add(r.id)
    if (!takes) continue
    took.push({ ...takes, ends: r.ends_at, settled: now, short, rules: r.kind === 'rules' })
    is.each.set(r.id, takes)
    is.left = without(is.left, takes)
  }
  known.set(row, { key, is })
  return is
}

/**
 * What an event has to give: what was set aside when it started, or what would be set aside now. Events that are due
 * and were not opened yet are first. That also waits while payouts are stopped.
 */
export function eventPrize(row: GameRow, r: RoundRow, now = Date.now()): Money {
  if (r.status !== 'waiting') return { quote: BigInt(r.quote), coin: BigInt(r.coin) }
  const part = (pot: Money, x: RoundRow) => partOfSavings(pot, laterGone(row.id, 'events', x.created_at), rulesOf<EventRules>(x).share)
  const due = all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'event' AND status = 'waiting' AND starts_at <= ? AND starts_at < ? ORDER BY starts_at`, row.id, now, r.starts_at)
  return part(due.reduce((left, x) => without(left, part(left, x)), free(row.id, 'events')), r)
}

/** An amount in coins alone, at the price of now. */
const inCoins = (row: GameRow, { quote, coin }: Money): bigint => coin + (row.price_quote > 0 ? BigInt(Math.floor(Number(quote) / 1e9 / row.price_quote)) * COIN_UNIT : 0n)

/** Contests and events that are over and not booked yet, for a query that has games g and the wallet of a player who has a run in them. */
const PLAYED = `r.game_id = g.id AND r.status IN ('running','waiting','paying') AND r.kind NOT IN ('rules','match') AND r.ends_at <= ?
  AND EXISTS (SELECT 1 FROM runs u WHERE u.game_id = g.id AND u.wallet = ? AND u.accepted = 1 AND u.ended_at >= r.starts_at AND u.ended_at < r.ends_at)`

/**
 * After a restore, until the chain was asked. Rounds that were over by now may have been paid after the copy was made, a
 * short one within the minute. So nobody is told that something of them is on its way: it may be in their wallet already.
 */
export const mayBePaid = () => booksHeld() !== undefined

/** Those of them in which this player has a place that wins. Who holds enough is only looked up when they are paid, so nothing of it is final. */
function wonBy(row: GameRow, wallet: string, now: number): Coming[] {
  if (mayBePaid()) return []
  const over = all<RoundRow>(`SELECT r.* FROM games g JOIN rounds r ON ${PLAYED} WHERE g.id = ? ORDER BY r.ends_at, r.created_at, r.id`, now, wallet, row.id)
  return over.flatMap((r): Coming[] => {
    const { name, minHold } = rulesOf<Contest | EventRules>(r)
    const coming = (place: number, part: bigint, more: Pick<Coming, 'needs'>): Coming[] => (whole(part) < 1 ? [] : [{ text: `${name}, place ${place}`, coins: whole(part), upTo: true, at: r.ends_at, ...more }])
    if (r.status === 'paying') {
      // Who gets it is fixed, and its coins are being bought. When payouts were stopped in that moment, it stays like this.
      const { to } = JSON.parse(r.plan!) as Plan
      const mine = to.find((w) => w.wallet === wallet)
      if (!mine) return []
      const [prize, sum] = [inCoins(row, payable(row, { quote: BigInt(r.quote), coin: BigInt(r.coin) })), to.reduce((n, w) => n + BigInt(w.weight), 0n)]
      return coming(mine.rank, (prize * BigInt(mine.weight)) / sum, {})
    }
    const prize = r.kind === 'event' ? eventPrize(row, r, now) : waiting(row, now).each.get(r.id)
    if (!prize || !winnersOver(row, r, now)) return []
    // What is taken is only the part that was won, so it is divided by the weights alone.
    const mine = sharesNow(row, r, inCoins(row, payable(row, prize)), r.kind !== 'event').find((s) => s.wallet === wallet)
    return mine ? coming(mine.rank, mine.coin, keep(row, minHold)) : []
  })
}

/** Coins are looked up in the moment in which a round is paid, and not before. */
const keep = (row: GameRow, minHold: number): Pick<Coming, 'needs'> => (minHold > 0 ? { needs: `Hold ${minHold.toLocaleString('en-US')} ${row.symbol} until it is paid.` } : {})

// ---- Matches --------------------------------------------------------------------------------

/** `in` lamports buy `out` base units of the coin. most: so many lamports the price can take at once. */
export interface Rate { in: bigint; out: bigint; most: bigint }
/**
 * What the winner of a match gets when he beats so many others: what it takes from the pot, and the coins he is promised for
 * it. Fewer than the SOL buys now, so the price can go up while they play. Null when that is too little to send.
 * matches.ts sets exactly this aside in the countdown, and the pages show the same.
 */
export function prizeOver(row: GameRow, share: number, others: number, pot: Sum, took: Taken, rate: Rate): (Sum & { promise: bigint }) | null {
  const takes = matchTakes(share, others, pot, took), some = least(takes.quote, rate.most), quote = some >= DUST ? some : 0n
  if (Number(quote) + lamportsOf(row, takes.coin) < Number(MATCH_PRIZE.worth)) return null
  return { quote, coin: takes.coin, promise: ((takes.coin + (quote * rate.out * MATCH_PRIZE.promise) / (rate.in * 100n)) / COIN_UNIT) * COIN_UNIT }
}
/** With how many others a match begins to have a prize. Nothing when it has one with the first of them, or never. */
const begins = (most: number, first: number, prize: (others: number) => number) => { for (let n = first; n <= most; n++) if (prize(n) >= 1) return n > first ? n : 0; return 0 }
/** For the page of a game: with everybody there and with one other. With formats also for each of them, for one winner in the first place. Only the start of a match asks the chain what the SOL buys, here it is the last price without the fee. */
export function winNow(row: GameRow, { most, side }: { most: number; side: number }, now = Date.now(), shaped?: readonly MatchFormat[]): DetailTogether['winNow'] {
  const set = economyOf(row).treasury.matchPrize, formats = shaped?.filter((f) => !forPoints(f))
  if ((shaped?.length && !formats!.length) || !set || !prizesOpen(row) || stopped('matches') || !(row.price_quote > 0)) return null
  const { left, before } = waiting(row, now), took = taken(row.id, now, before), sol = 1_000_000_000n
  const rate: Rate = { in: sol, out: BigInt(Math.floor((Number(payable(row, { quote: sol, coin: 0n }).quote) / 1e9 / row.price_quote) * Number(COIN_UNIT))), most: left.quote }
  const all = (others: number) => whole(prizeOver(row, set.share, others, left, took, rate)?.promise ?? 0n), over = (others: number) => Math.floor(all(others) / side)
  if (formats?.length) {
    // The first of several places gets only his part, and everybody on a side the same. The smallest side against all others wins the most.
    const one = (f: MatchFormat, others: number, on: number) => Math.floor((all(others) * partOf(set.places, 1, { sides: 2, on, tied: 1 })) / 1e6)
    const sizes = (f: MatchFormat) => (f.sides.as === 'uneven' ? f.sides.sizes.map((n) => n || restOf(f.sides.as === 'uneven' ? f.sides.sizes : [], f.people.most)) : [onSide(f)])
    const by = Object.fromEntries(formats.map((f) => [f.id, Math.max(...sizes(f).map((n) => one(f, f.people.most - n, n)))])), best = Math.max(...Object.values(by))
    const from = Math.max(...formats.map((f) => { const n = Math.min(...sizes(f)), more = begins(f.people.most - n, 1, (o) => one(f, o, n)); return more && more + n }))
    return best >= 1 ? { most: best, least: Math.min(best, ...formats.map((f) => one(f, 1, Math.max(...sizes(f))))), ...(from && { from }), by } : null
  }
  const more = begins(most - side, 1, over)
  return over(most - side) >= 1 ? { most: over(most - side), least: over(1), ...(more && { from: more + side }) } : null
}

// ---- Rules ----------------------------------------------------------------------------------

/** The part of the prize pot that one payment of coins from rules can use, and how many whole coins that makes. */
function rulePart(row: GameRow, r: RuleRound, now: number) {
  const { left, each, before } = waiting(row, now)
  // One that is over has its part already. When it is being paid, that is written down in it.
  const paying = r.status === 'paying' ? get<{ quote: string; coin: string }>('SELECT quote, coin FROM rounds WHERE id = ?', r.id) : undefined
  const part = payable(row, paying ? { quote: BigInt(paying.quote), coin: BigInt(paying.coin) }
    : r.ends_at <= now ? each.get(r.id!) ?? { quote: 0n, coin: 0n }
      : rulesPart(row.id, r, left, { before }))
  return { part, coins: whole(inCoins(row, part)) }
}

/** What rules can pay in coins with the next payment. Null when no coins can be won here yet, no such rule is on, built and open, or rules get no part of the pot. */
export function rulePot(row: GameRow, economy: Economy = economyOf(row), now = Date.now()): RulePot | null {
  if (!prizesOpen(row)) return null
  const paying = economy.rules.filter((r) => r.on && r.then.some((t) => t.do === 'coins') && ruleOpenAt(r.time, now, row.launched_at))
  if (paying.length === 0) return null
  const waits = new Set(waitingRules(row, economy, liveManifest(row)))
  const rules = paying.filter((r) => !waits.has(r.id)).map((r) => r.id)
  const round = ruleRound(row.id, now, economy.treasury.rulePay)
  const pay = JSON.parse(round.rules) as Treasury['rulePay']
  if (rules.length === 0 || !pay.share || !economy.treasury.rulePay.share) return null
  const { part, coins } = rulePart(row, round, now)
  // Nobody counts for more than there is, the same as when it is paid. See withinReach() in rounds.ts. What is still in a run counts when that ends.
  const promised = all<{ sum: number }>(`SELECT SUM(CAST(coin AS REAL)) sum FROM rule_hits WHERE game_id = ?1 AND ((status = 'counted' AND day = ?2) OR (status = 'waiting' AND day >= ?3)) AND coin <> '0' GROUP BY wallet`, row.id, round.starts_at, utcDay(now))
    .reduce((n, w) => n + (coins >= 1 ? Math.min(w.sum / Number(COIN_UNIT), coins) : w.sum / Number(COIN_UNIT)), 0)
  return {
    rules, coins, usd: worthUsd(row, part), promised: Math.floor(promised),
    minHold: Math.max(pay.minHold, economy.treasury.rulePay.minHold), endsAt: round.ends_at, hours: payHours(pay),
    ...((pay.share !== economy.treasury.rulePay.share || payHours(pay) !== payHours(economy.treasury.rulePay) || pay.minHold > economy.treasury.rulePay.minHold) && { older: true }),
  }
}

/** For a card: the most that one rule pays today. A rule can promise more than there is, so it is never more than what is there. */
export function bestRule(row: GameRow, now = Date.now()): GameCard['rulePay'] {
  const economy = economyOf(row)
  const pot = rulePot(row, economy, now)
  if (!pot) return null
  const [best] = economy.rules.filter((r) => pot.rules.includes(r.id)).map((r) => ({ coins: r.then.reduce((n, t) => n + (t.do === 'coins' ? t.coins : 0), 0), closes: closesAt(r.time, row.launched_at) })).sort((a, b) => b.coins - a.coins || b.closes - a.closes)
  const coins = Math.min(best!.coins, pot.coins)
  return { coins, usd: coins * coinPriceUsd(row), endsAt: Math.min(pot.endsAt, best!.closes) }
}

/**
 * What is on its way to a player. Rules can promise more than one payment can give, so what they gave is never shown as
 * more than what is there for it now, also not when it is added up.
 */
export function comingFor(row: GameRow, wallet: string, now = Date.now()): Coming[] {
  const unsure = mayBePaid()
  const coming = comingTo(row, wallet).filter((c) => !unsure || !c.upTo || c.at > now)
  const { rulePay } = economyOf(row).treasury
  const rounds = new Map<number, { minHold: number; coins: number }>()
  /** The payment that a rule's coins come with. */
  const payment = (at: number) => {
    const r = get<RuleRound>(`SELECT id, starts_at, ends_at, rules, capped, status FROM rounds WHERE game_id = ? AND kind = 'rules' AND contest_id IS NULL AND ends_at = ?`, row.id, at) ?? ruleRound(row.id, now, rulePay)
    const is = { minHold: 0, ...JSON.parse(r.rules) as Partial<Treasury['rulePay']>, coins: rulePart(row, r, now).coins }
    rounds.set(at, is)
    return is
  }
  const fromRules = coming.map((c) => {
    if (!c.upTo) return c
    const { minHold, coins } = rounds.get(c.at) ?? payment(c.at)
    const sum = coming.reduce((n, x) => n + (x.upTo && x.at === c.at ? x.coins : 0), 0)
    return { ...c, ...(sum > coins ? { coins: Math.floor((c.coins / sum) * coins) } : {}), ...(c.at <= now ? keep(row, minHold) : {}) }
  })
  return [...fromRules, ...(prizesOpen(row) ? wonBy(row, wallet, now) : [])]
}

/** Everything a wallet has earned on the site, by game, with what is still on its way. */
export function earnedBy(wallet: string): Earned {
  // One look into the index per game, in this order.
  const ids = new Set([
    ...all<{ id: string }>(`SELECT DISTINCT g.id FROM games g CROSS JOIN rewards r ON r.game_id = g.id AND r.wallet = ?`, wallet).map((r) => r.id),
    ...all<{ id: string }>(`SELECT DISTINCT g.id FROM games g CROSS JOIN rule_hits h ON h.game_id = g.id AND h.wallet = ? WHERE h.status IN ('waiting','counted') AND h.coin <> '0'`, wallet).map((r) => r.id),
    ...all<{ id: string }>(`SELECT DISTINCT g.id FROM games g CROSS JOIN rounds r ON ${PLAYED}`, Date.now(), wallet).map((r) => r.id),
    // Whoever has won nothing here yet, and has a run that a person looks at.
    ...all<{ id: string }>(`SELECT DISTINCT g.id FROM games g CROSS JOIN fair_doubts d ON d.game_id = g.id AND d.wallet = ?`, wallet).map((r) => r.id),
  ])
  const games = [...ids].flatMap((id): (EarnedIn & { last: number })[] => {
    const row = gameById(id)
    if (row?.status !== 'live') return []
    // A prize can wait for days before it is sent, so the time is the one in the books.
    const sent = all<{ coin: string; rank: number; at: number; round: string; kind: string | null; rules: string | null }>(
      `SELECT w.coin, w.rank, COALESCE(l.created_at, w.created_at) at, w.round, r.kind, r.rules FROM rewards w LEFT JOIN rounds r ON r.id = w.round LEFT JOIN ledger l ON l.kind = 'reward' AND l.ref = w.id
       WHERE w.game_id = ? AND w.wallet = ? AND w.status = 'paid' ORDER BY at DESC, w.created_at DESC`, id, wallet)
    const total = sent.reduce((n, r) => n + BigInt(r.coin), 0n)
    const coming = comingFor(row, wallet)
    const back = doubtsOf(row, wallet)
    if (sent.length === 0 && coming.length === 0 && back.length === 0) return []
    const nameOf = (rules: string | null) => (rules ? (JSON.parse(rules) as { name?: string }).name : undefined) ?? 'Best of the day'
    const textOf = (r: { rank: number; kind: string | null; rules: string | null }) => (r.rank === 0 ? 'Coins from rules' : r.kind === 'match' ? MATCH_WON : `${nameOf(r.rules)}, place ${r.rank}`)
    return [{
      game: { slug: row.slug, mint: row.mint!, name: row.name, symbol: row.symbol, logo: row.logo },
      paid: whole(total), paidUsd: coinValueMicros(row, total) / USD,
      payments: sent.slice(0, 5).map((r) => ({ text: textOf(r), coins: whole(BigInt(r.coin)), at: r.at })),
      coming, ...(back.length ? { back } : {}), last: Math.max(sent[0]?.at ?? 0, back[0]?.at ?? 0, coming.length ? Date.now() : 0),
    }]
  }).sort((a, b) => b.last - a.last)
  return { games: games.map(({ last: _, ...g }) => g), paidUsd: games.reduce((n, g) => n + g.paidUsd, 0) }
}
