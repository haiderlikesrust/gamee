import { lengthOf, payHours } from '../limits'
import { POT_IDS, USD, type Contest, type PotId } from '../types'
import { chain } from './chain'
import { offerOf, type Seen, type TreasuryTx } from './chain/history'
import { closeIntent, getIntent } from './chain/intents'
import { treasuryAddresses } from './chain/keys'
import { startLate } from './chain/sync'
import { addEvent, all, booksHeld, get, holdBooks, kvGet, kvSet, releaseBooks, run, tx, type BooksHeld, type GameRow, type MoveRow, type RoundRow } from './db'
import { credits, KEY_USED, siteSpendUsd, type KeyUsed } from './ai/openrouter'
import { backupPlaces } from './backup-state'
import { env } from './env'
import { doubtOf, laterOnChain, laterRound, PAID_LATER } from './fair/doubts'
import { bookClaim, bookCollected, budget, divide, isBooked, post, pots, recordSpend, takenByHand, treasury, unsorted, unsortedFees, type Money, type Parts } from './ledger'
import { coinValueMicros, economyOf, gameById, gameRef, isOlder, utcDay, worthUsd } from './lookup'
import { DAY, HOUR, MINUTE, oneAtATime, SECOND } from './rate'
import { openPrizes } from './prizes-open'
import type { Recovered } from './recover'
import { bookRound, finished, freePlace, titleOf, type Plan } from './rounds'
import { recordPurchase } from './shop'
import { gatherSpent, spentLines } from './spent-file'
import { atLeastZero, bookMove, DUST, free, least, MIN_PRIZE, NO_COINS, potOf, wholeCoins } from './treasury'

// Puts the books right from the chain. Every transaction that touches a treasury is either in the ledger already or is
// written down here, so the ledger never says that something still has to be paid that the chain has paid.
//
// That happens when this database came back from a copy, when a crash came between a payment and its entry, and when
// somebody used a treasury's key by hand. Nothing here ever sends anything.
//
//   before every payment   one short question: what has left this wallet since the last look? See treasury.ts, rounds.ts
//   every ten minutes      the worker looks at every game, also at coins that arrived without a word
//   after a restore        the same, and no treasury pays before all of them were compared

/** What a look at the chain found that the books did not have. */
export interface Found {
  prizes: number; moves: number; fees: number; purchases: number; byHand: number; sentIn: number; notes: string[]
  /** What was spent on coins for prizes and what it brought, as long as nobody knows for which round. */
  bought?: Money
}
const nothing = (): Found => ({ prizes: 0, moves: 0, fees: 0, purchases: 0, byHand: 0, sentIn: 0, notes: [] })
export const countOf = (f: Found) => f.prizes + f.moves + f.fees + f.purchases + f.byHand + f.sentIn

// ---- Pots --------------------------------------------------------------------

type Each = Record<PotId, Money>
const none = (): Each => Object.fromEntries(POT_IDS.map((p) => [p, { quote: 0n, coin: 0n }])) as Each
const sumOf = (e: Each, k: keyof Money) => POT_IDS.reduce((n, p) => n + e[p][k], 0n)
const parts = (into: Each, out: Each): { quote: bigint; coin: bigint; to: Parts } => ({
  quote: sumOf(into, 'quote') - sumOf(out, 'quote'), coin: sumOf(into, 'coin') - sumOf(out, 'coin'),
  to: { each: Object.fromEntries(POT_IDS.map((p) => [p, { quote: into[p].quote - out[p].quote, coin: into[p].coin - out[p].coin }])) },
})

/** Least promised first. */
const TAKE: PotId[] = ['burn', 'build', 'events', 'prizes']

/** Which pots lost what has left the wallet: the one it was meant for, then what nobody was promised, then the rest. Never more than they have. */
function takenFrom(gameId: string, gone: Money, meant?: PotId): Each {
  const [has, out] = [pots(gameId), none()]
  for (const k of ['quote', 'coin'] as const) {
    let left = gone[k]
    const from = (p: PotId, upTo: bigint) => { const n = least(left, atLeastZero(upTo - out[p][k])); out[p][k] += n; left -= n }
    if (meant) from(meant, has[meant][k])
    for (const p of TAKE) from(p, free(gameId, p, has[p])[k])
    for (const p of TAKE) from(p, has[p][k])
  }
  return out
}

/** The pot of something that was just sent. When somebody has emptied that by hand in the same moment, the others share it, so no pot ever goes below zero. */
export function chargeTo(gameId: string, pot: PotId, did: Money): PotId | Parts {
  const [gone, has, into] = [abs(minus(did)), pots(gameId)[pot], none()]
  if (gone.quote <= has.quote && gone.coin <= has.coin) return pot
  into[pot] = abs(did)
  const all = parts(into, takenFrom(gameId, gone, pot))
  return all.quote === did.quote && all.coin === did.coin ? all.to : pot
}

/** Where money goes that arrived without a purpose: back to where it was taken out by hand, winners first, and what is more than that by the creator's plan. */
function putInto(row: GameRow, got: Money): Each {
  const [missing, out, plan] = [takenByHand(row.id), none(), economyOf(row).treasury]
  for (const k of ['quote', 'coin'] as const) {
    let left = got[k]
    for (const p of TAKE.toReversed()) { const n = least(left, missing[p][k]); out[p][k] += n; left -= n }
    if (left > 0n) for (const [p, n] of Object.entries(divide(left, k === 'quote' ? plan.fees : plan.shop))) out[p as PotId][k] += n
  }
  return out
}

/** Nothing stays promised that the pots no longer hold. told: say so where players can read it. */
function fitPromises(row: GameRow, told: boolean) {
  const has = pots(row.id)
  let [late, coins] = [0, 0n]
  for (const pot of ['prizes', 'events'] as const) {
    let { quote, coin } = has[pot]
    for (const r of all<{ id: string; coin: string }>(`SELECT id, coin FROM rewards WHERE game_id = ? AND pot = ? AND status = 'pending' ORDER BY created_at, rank`, row.id, pot)) {
      if (BigInt(r.coin) <= coin) { coin -= BigInt(r.coin); continue }
      run('UPDATE rewards SET waits = ? WHERE id = ?', NO_COINS, r.id)
      late++
      coins += BigInt(r.coin)
    }
    for (const r of all<RoundRow>(`SELECT * FROM rounds WHERE game_id = ? AND status IN ('running','paying') ORDER BY ends_at, id`, row.id).filter((x) => potOf(x) === pot)) {
      const now = { quote: least(BigInt(r.quote), quote), coin: least(BigInt(r.coin), coin) }
      quote -= now.quote
      coin -= now.coin
      if (String(now.quote) === r.quote && String(now.coin) === r.coin) continue
      run('UPDATE rounds SET quote = ?, coin = ? WHERE id = ?', String(now.quote), String(now.coin), r.id)
      addEvent(row.id, 'warn', 'by_hand', `The treasury holds less than what was set aside for “${titleOf(r)}”, so its prize is smaller now.`)
    }
  }
  if (told && late) addEvent(row.id, 'warn', 'by_hand', `${late === 1 ? 'One prize' : `${late} prizes`} (${wholeCoins(coins)} ${row.symbol}) cannot be paid right now, because the treasury does not hold enough coins. ${late === 1 ? 'It is' : 'They are'} still owed and paid as soon as there are enough again.`)
}

// ---- One transaction ------------------------------------------------------------

const amount = (row: GameRow, m: Money) => [
  ...(m.quote >= DUST ? [`${(Number(m.quote) / 1e9).toLocaleString('en-US', { maximumFractionDigits: 3 })} SOL`] : []),
  ...(m.coin >= MIN_PRIZE ? [`${wholeCoins(m.coin)} ${row.symbol}`] : []),
].join(' and ')
const valueOf = (row: GameRow, m: Money) => Math.round(worthUsd(row, m) * 1e6)
const abs = (m: Money): Money => ({ quote: atLeastZero(m.quote), coin: atLeastZero(m.coin) })
const minus = (m: Money): Money => ({ quote: -m.quote, coin: -m.coin })

/** The winners as they were paid: somebody who won this place in another order than here has it, and the others move on by one. What a place is worth stays. */
function inOrder(to: Plan['to'], wallet: string, place: number): Plan['to'] {
  if (place < 1 || place > to.length || !to.some((w) => w.wallet === wallet)) return to
  const who = to.map((w) => w.wallet).filter((w) => w !== wallet)
  who.splice(place - 1, 0, wallet)
  return to.map((w, i) => ({ ...w, wallet: who[i]! }))
}

/** The other winners of a round of which one was paid. When the copy knows who they are, they get their part too. */
function closeRound(row: GameRow, id: string, place: number, wallet: string, coin: bigint, at: number, found: Found) {
  const r = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', id)
  if (!r) return addRound(row, id, at)
  if (r.status === 'done' || r.status === 'called_off') return
  // A purchase for it that never arrived is finished later, and then its coins stay in the pot.
  run('UPDATE moves SET round_id = NULL WHERE round_id = ?', id)
  const plan = r.plan ? (JSON.parse(r.plan) as Plan) : null
  // Coins from rules belong to whoever earned them, and those of a contest to the place.
  const to = !plan ? [] : r.kind === 'rules' ? plan.to : inOrder(plan.to, wallet, place)
  const mine = to.find((w) => w.wallet === wallet)
  if (mine) {
    // One part and its weight give the whole prize, to the last unit.
    const [sum, weight] = [to.reduce((n, w) => n + BigInt(w.weight), 0n), BigInt(mine.weight)]
    return bookRound(row, { ...r, plan: JSON.stringify({ ...plan!, to }), coin: String((coin * sum + weight - 1n) / weight) })
  }
  finished(row, r, null)
  found.notes.push(`${row.name}: “${titleOf(r)}” was paid after the copy was made. Only winners who had their coins already are known.`)
}

/** The prize of a match is called 'm-' and the match. All other rounds begin with the id of their game, which has no hyphen. */
const isMatch = (round: string) => round.startsWith('m-')

/**
 * The chain says who won a match that the copy does not know, or knows only as one that goes on. The wall around prizes
 * asks for a winner, so they are written down before the prize is. An open match stays open: the rooms program may still have
 * its receipt. How this winner came is not known, and 'chain' is no visitor. In a match with a format the wall also asks for
 * a place. The chain does not know which one was paid, so it is the first until the receipt says it.
 */
function wonOnChain(row: GameRow, match: string, wallet: string, at: number) {
  run(`INSERT OR IGNORE INTO matches(id, game_id, version_n, way, met, began_at, ended_at, why, created_at) VALUES(?,?,?,'versus','open',?,?,'lost',?)`, match, row.id, row.version_n ?? 1, at, at, at)
  run(`INSERT INTO prize_seats(match_id, game_id, wallet, came, day, won, place) VALUES(?1,?2,?3,'chain',?4,1,(SELECT 1 FROM matches WHERE id = ?1 AND format IS NOT NULL)) ON CONFLICT(match_id, wallet) DO UPDATE SET won = 1, place = COALESCE(place, excluded.place)`, match, row.id, wallet, utcDay(at))
}

/**
 * A round that began and ended after the copy was made. Only its name and its dates are missing in the results. Its id has
 * the day in it, and for one that is not a day or a week long the minute in which it began.
 */
function addRound(row: GameRow, id: string, at: number) {
  if (isMatch(id)) {
    run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, rules, status, starts_at, ends_at, capped, created_at) VALUES(?,?,'match',?,'done',?,?,1,?)`, id, row.id, JSON.stringify({ match: id.slice(2) }), at, at, at)
    return
  }
  const later = laterRound(row.id, id)
  if (later) {
    // The owner has paid a run of an older round. When the copy knows its line, it is known what that was.
    const d = doubtOf(later.doubt), of = d && get<RoundRow>('SELECT * FROM rounds WHERE id = ?', d.round_id), old = of ? JSON.parse(of.rules) as Record<string, unknown> : { name: later.event ? 'Event' : 'Contest', every: 'day' }
    const kind = later.event ? 'event' : d?.kind === 'rules' ? 'rules' : 'contest'
    run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, capped, created_at) VALUES(?1,?2,?3,'${PAID_LATER}',?4,'done',?5,?5,1,?5)`, id, row.id, kind, JSON.stringify(kind === 'rules' ? old : { ...old, name: `${String(old.name)}, paid later` }), at)
    laterOnChain(row.id, id, at)
    return
  }
  const [, what, name, day, clock] = /^-(?:(c)-(.+?)-|[re]-)?(\d{4}-\d\d-\d\d)?(?:T(\d{4}))?$/.exec(id.slice(row.id.length)) ?? []
  const event = id.startsWith(`${row.id}-e-`), { contests, rulePay } = economyOf(row).treasury
  // One that nobody knows any more and that began at some minute was most likely a short one, so it counts towards their limit.
  const contest: Pick<Contest, 'name' | 'every' | 'step'> = contests.find((c) => c.id === name) ?? { name: 'Contest', every: clock ? 'hour' : 'day' }
  const from = day ? Date.parse(clock ? `${day}T${clock.slice(0, 2)}:${clock.slice(2)}Z` : day) : at
  const lasts = what ? lengthOf(contest) : clock ? payHours(rulePay) * HOUR : DAY
  // It was over when it was paid, whatever the creator has set up since then.
  run(`INSERT OR IGNORE INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, created_at) VALUES(?,?,?,?,?,'done',?,?,?)`,
    id, row.id, what ? 'contest' : event ? 'event' : 'rules', what ? name! : null, JSON.stringify(event ? { name: 'Event' } : contest), Math.min(from, at), day ? Math.min(from + lasts, at) : at, at)
}

/**
 * Coins from rules that were too few to send were moved to the next payment of the day, and came with it. The copy may still
 * have them in the round in which they were earned. Whoever was paid has all of that day up to then, so they are not owed again.
 */
function claimed(row: GameRow, round: string, wallet: string) {
  const [, day, clock] = /-r-(\d{4}-\d\d-\d\d)(?:T(\d{4}))?$/.exec(round) ?? []
  if (!day || !clock) return
  run(`UPDATE rule_hits SET status = 'closed' WHERE game_id = ? AND wallet = ? AND status = 'counted' AND coin <> '0' AND day BETWEEN ? AND ?`,
    row.id, wallet, Date.parse(day), Date.parse(`${day}T${clock.slice(0, 2)}:${clock.slice(2)}Z`))
}

/** What a round has paid that was settled after the copy was made. It counts towards what may leave the prize pot in 24 hours, like every other. */
function countTaken(id: string, coin: bigint, at: number, found: Found, already: boolean) {
  const r = get<RoundRow>('SELECT * FROM rounds WHERE id = ?', id)
  if (!r || r.kind === 'event') return
  // Its coins were bought just before, so what has left the pot is the SOL for them.
  const had = found.bought ?? { quote: 0n, coin: 0n }, part = least(coin, had.coin), spent = part ? (had.quote * part) / had.coin : 0n
  found.bought = { quote: had.quote - spent, coin: had.coin - part }
  if (!already) run('UPDATE rounds SET settled_at = COALESCE(settled_at, ?), took_quote = ?, took_coin = ? WHERE id = ?', at, String(BigInt(r.took_quote) + spent), String(BigInt(r.took_coin) + coin - part), id)
}

/** A prize is off the list and in the books. False when they have it already. */
function paid(row: GameRow, id: string, pot: PotId, coin: bigint, signature: string, at: number): boolean {
  if (!post({ gameId: row.id, account: 'treasury', kind: 'reward', usd: -coinValueMicros(row, coin), ...parts(none(), takenFrom(row.id, { quote: 0n, coin }, pot)), ref: id, note: signature, at })) return false
  // Also one that the owner did not want to pay, in a copy from a time in which it was not sent yet.
  run(`UPDATE rewards SET status = 'paid', signature = ?, paid_at = ? WHERE id = ? AND status <> 'paid'`, signature, at, id)
  run(`UPDATE fair_prizes SET state = 'pay' WHERE reward_id = ? AND state = 'back'`, id)
  return true
}

/**
 * The name of a payment has its round and a place in it. After a restore a round can end a second time, with its winners in
 * another order. When a copy from the first time is used after that, somebody else has this place. Whoever got the coins is
 * paid, and the other one is still owed, with a place that nobody was paid for. In a contest the coins belong to the place, so
 * the two change places and no more is owed than was set aside. Coins from rules belong to whoever earned them. What was decided
 * about the runs of a player stays with this player.
 * A match has set aside one prize, when it began. Whoever has it on the chain has won it, and nobody else is owed one for it.
 */
function atItsPlace(row: GameRow, id: string, round: string, wallet: string, coin: bigint, found: Found) {
  type Line = { id: string; wallet: string; rank: number; coin: string }
  const there = get<Line>('SELECT id, wallet, rank, coin FROM rewards WHERE id = ?', id)
  // One that is in the books under this name already is there twice, see record().
  if (!wallet || there?.wallet === wallet || get(`SELECT 1 FROM ledger WHERE kind = 'reward' AND ref = ?`, id)) return
  const mine = get<Line>(`SELECT id, wallet, rank, coin FROM rewards WHERE game_id = ? AND round = ? AND wallet = ? AND status <> 'paid'`, row.id, round, wallet)
  const name = (from: string, to: string) => {
    run('UPDATE rewards SET id = ? WHERE id = ?', to, from)
    run('UPDATE fair_prizes SET reward_id = ? WHERE reward_id = ?', to, from)
  }
  if (there && !mine && isMatch(round)) {
    // Also when our list has several who came in first together: their parts are the same prize.
    for (const wrong of all<Line>(`SELECT id, wallet, rank, coin FROM rewards WHERE round = ? AND status <> 'paid'`, round)) {
      run('DELETE FROM rewards WHERE id = ?', wrong.id)
      run('DELETE FROM fair_prizes WHERE reward_id = ?', wrong.id)
      run('UPDATE prize_seats SET won = 0 WHERE match_id = ? AND wallet = ?', round.slice(2), wrong.wallet)
    }
    return void found.notes.push(`${row.name}: the prize of a match had gone to somebody else than the copy says. It is not paid a second time.`)
  }
  const other = mine?.id ?? freePlace(row.id, round), between = `${id}~`
  if (there) name(id, between)
  if (mine) name(mine.id, id)
  if (there) name(between, other)
  if (!mine) return
  run('UPDATE rewards SET coin = ? WHERE id = ?', String(coin), id)
  if (!there || there.rank < 1) return
  run('UPDATE rewards SET rank = ? WHERE id = ?', there.rank, id)
  run('UPDATE rewards SET rank = ?, coin = ? WHERE id = ?', mine.rank, mine.coin, other)
}

function prize(row: GameRow, t: TreasuryTx, id: string, at: number, found: Found): boolean {
  const wallet = t.others.find((o) => o.coin > 0n)?.wallet ?? ''
  const [, round, place] = /^(.*)-(\d+)$/.exec(id) ?? [id, id, '0']
  atItsPlace(row, id, round!, wallet, -t.coin, found)
  const known = get<{ round: string; pot: PotId }>('SELECT round, pot FROM rewards WHERE id = ?', id)
  const pot = known?.pot ?? (id.startsWith(`${row.id}-e-`) ? 'events' : 'prizes')
  if (!paid(row, id, pot, -t.coin, t.signature, at)) return false
  found.prizes++
  if (known) return true
  // Whoever is paid for a match came in first, also when several share that.
  const later = laterRound(row.id, round!), rank = id.startsWith(`${row.id}-r-`) ? 0 : isMatch(id) ? 1 : later ? doubtOf(later.doubt)?.place ?? 1 : Number(place)
  if (isMatch(id)) wonOnChain(row, round!.slice(2), wallet, at)
  run(`INSERT OR IGNORE INTO rewards(id, game_id, round, pot, wallet, rank, coin, status, signature, created_at, paid_at) VALUES(?,?,?,?,?,?,?,'paid',?,?,?)`,
    id, row.id, round!, pot, wallet, rank, String(-t.coin), t.signature, at, at)
  // While it is being paid, the books have what it took already. A match has set its prize aside when it began, and that counts from then on.
  const was = get<Pick<RoundRow, 'kind' | 'status'>>('SELECT kind, status FROM rounds WHERE id = ?', round!)
  if (id.startsWith(`${row.id}-r-`)) claimed(row, round!, wallet)
  closeRound(row, round!, Number(place), wallet, -t.coin, at, found)
  if (was?.status !== 'paying') countTaken(round!, -t.coin, at, found, was?.kind === 'match')
  return true
}

function move(row: GameRow, t: TreasuryTx, memo: 'buyback' | 'burn' | 'build', id: string, solUsd: number, found: Found): boolean {
  const m = get<MoveRow>('SELECT * FROM moves WHERE id = ?', id)
  // The first word of the id is its pot.
  const pot = m?.pot ?? POT_IDS.find((p) => id.startsWith(`${p}.`)) ?? (memo === 'build' ? 'build' : 'burn')
  const into = none()
  if (memo === 'buyback') into[pot].coin = t.coin
  const did = parts(into, takenFrom(row.id, abs(minus({ quote: t.quote, coin: memo === 'burn' ? t.coin : 0n })), pot))
  if (!bookMove(row, { id, kind: memo === 'buyback' ? 'buy' : memo, pot }, { signature: t.signature, solUsd, ...did })) return false
  found.moves++
  if (memo === 'buyback' && pot === 'prizes' && !m?.round_id) found.bought = { quote: (found.bought?.quote ?? 0n) - t.quote, coin: (found.bought?.coin ?? 0n) + t.coin }
  return true
}

/** Somebody has used the treasury's key past this site. */
function byHand(row: GameRow, t: TreasuryTx, at: number, found: Found) {
  let coin = t.coin
  // While the site was down its owner may have paid winners by hand. Those got what they were owed.
  for (const o of t.others) {
    let left = least(o.coin, -coin)
    for (const r of all<{ id: string; pot: PotId; coin: string }>(`SELECT id, pot, coin FROM rewards WHERE game_id = ? AND wallet = ? AND status = 'pending' ORDER BY created_at, rank`, row.id, o.wallet)) {
      const due = BigInt(r.coin)
      if (due > left || !paid(row, r.id, r.pot, due, t.signature, at)) continue
      left -= due
      coin += due
      found.prizes++
    }
  }
  const rest: Money = { quote: t.quote, coin }
  if (rest.quote === 0n && rest.coin === 0n) return
  const did = parts(putInto(row, abs(rest)), takenFrom(row.id, abs(minus(rest))))
  post({ gameId: row.id, account: 'treasury', kind: 'by_hand', usd: valueOf(row, did), ...did, ref: t.signature })
  found.byHand++
  const [out, back] = [amount(row, abs(minus(rest))), amount(row, abs(rest))]
  if (out) addEvent(row.id, 'warn', 'by_hand', `The owner of this site moved ${out} out of the treasury by hand${back ? `, and ${back} came in for it` : ''}.`)
  else if (back) addEvent(row.id, 'good', 'by_hand', `The owner of this site added ${back} to the treasury by hand.`)
}

function sentIn(row: GameRow, t: TreasuryTx, found: Found) {
  const got: Money = { quote: t.quote >= DUST ? t.quote : 0n, coin: t.coin >= MIN_PRIZE ? t.coin : 0n }
  if (got.quote === 0n && got.coin === 0n) return
  const did = parts(putInto(row, got), none())
  if (!post({ gameId: row.id, account: 'treasury', kind: 'sent_in', usd: valueOf(row, got), ...did, ref: t.signature })) return
  found.sentIn++
  if (worthUsd(row, got) >= 1) addEvent(row.id, 'good', 'sent_in', `Somebody sent ${amount(row, got)} to the treasury.`)
}

/** A claim of ours says in its memo which one it was and whose it is. What it divided was written down before it was sent. */
function ourClaim(row: GameRow, t: TreasuryTx, claim: NonNullable<TreasuryTx['claim']>, at: number, solUsd: number, found: Found) {
  const kept = [`claim-terms:${row.id}`, `claim:${row.id}`].map((key) => kvGet<{ id?: string; income?: string }>(key)).find((k) => k?.id === claim.id && k.income)
  // Without that note, after a restore: half and half means twice the part of the AI, to one lamport.
  const income = kept ? BigInt(kept.income!) : claim.side === 'build' ? t.ops : t.collected > 2n * t.ops ? t.collected : 2n * t.ops
  if (bookClaim(row.id, { signature: t.signature, terms: { ...claim, income, ops: t.ops }, collected: t.collected, ops: t.ops }, solUsd, at)) found.fees++
  // Terms that came back with an old copy must not be sent a second time. One that is under way is closed by the chain part.
  if (!kvGet(`claim:${row.id}`) && kvGet<{ id?: string }>(`claim-terms:${row.id}`)?.id === claim.id) run('DELETE FROM kv WHERE key = ?', `claim-terms:${row.id}`)
}

const boughtIn = (gameId: string, signature: string) => get(`SELECT 1 FROM ledger WHERE game_id = ? AND ref = ? AND kind = 'purchase'`, gameId, signature) !== undefined
/** Everything of it. The shop books only the coins of a purchase, and whoever signs one can have it bring SOL along, such as creator fees. */
const allBooked = (gameId: string, signature: string) => isBooked(gameId, signature) && !(boughtIn(gameId, signature)
  && !get(`SELECT 1 FROM fees_in WHERE signature = ?1 AND game_id = ?2 UNION ALL SELECT 1 FROM ledger WHERE ref = ?1 AND game_id = ?2 AND kind = 'sent_in'`, signature, gameId))

function record(row: GameRow, it: TreasuryTx, at: number, solUsd: number, found: Found) {
  // A copy from before the first version of the game was out. The chain says that coins could be won at this time, and that never ends.
  if (it.claim?.side === 'split' || (it.signed && it.memo?.startsWith('reward:'))) openPrizes(row.id, at)
  if (it.claim) return ourClaim(row, it, it.claim, at, solUsd, found)
  // Creator fees belong to nobody until a claim divides them, whoever made pump.fun pay them out. A registered coin has no
  // claims, so the share that its owner gives the game is like any SOL that is sent to it.
  const ours = row.origin === 'launched'
  if (ours && bookCollected(row.id, { signature: it.signature, quote: it.collected, at })) found.fees++
  const t = { ...it, quote: ours ? it.quote - it.collected : it.quote }
  // The shop has booked the coins already.
  if (boughtIn(row.id, it.signature)) return sentIn(row, { ...t, coin: 0n }, found)
  const [, kind, id] = /^(reward|buyback|burn|build|moved):(.+)$/.exec(t.memo ?? '') ?? []
  // The same money in another wallet of the same game.
  if (kind === 'moved') return
  if (!t.signed && t.quote >= 0n && t.coin >= 0n) {
    const from = t.others.find((o) => o.coin === -t.coin)
    const offer = t.memo && from ? offerOf(t.memo, { mint: row.mint!, wallet: from.wallet, coin: t.coin }) : null
    if (offer && recordPurchase(row, offer.id, offer.wallet, offer.item, offer.coin, t.signature)) {
      if (getIntent(offer.id)?.status === 'open') closeIntent(offer.id, t.signature)
      found.purchases++
      return sentIn(row, { ...t, coin: 0n }, found)
    }
    return sentIn(row, t, found)
  }
  if (t.signed && id) {
    if (kind === 'reward' ? prize(row, t, id, at, found) : move(row, t, kind as 'burn', id, solUsd, found)) return
    // Its entry is there, with another transaction. That must not happen, and it must not be hidden either.
    found.notes.push(`${row.name}: ${kind} ${id} is on the chain twice. The second time is booked as moved by hand.`)
  }
  byHand(row, t, at, found)
}

// ---- One game ----------------------------------------------------------------------

interface Looked extends Seen { /** When the worker last looked at everything. */ at: number }
const lookedAt = (treasuryAddress: string): Looked => {
  const seen = kvGet<Looked>(`chain.seen:${treasuryAddress}`) ?? { wallet: null, coins: null, at: 0 }
  // A look in the future was one with a wrong clock. It must not count as the look after a restore.
  return seen.at > Date.now() ? { ...seen, at: 0 } : seen
}
const AT_ONCE = 40

/**
 * Books whatever this treasury has done since the last look. Throws when the chain does not answer, and then nothing may
 * be paid. deep: also what arrived without naming the wallet. Nothing that leaves needs that.
 */
export async function compareBooks(gameId: string, deep = false): Promise<Found> {
  return oneAtATime(`books:${gameId}`, async () => {
    const found = nothing()
    const row = gameById(gameId)
    if (row?.status !== 'live' || !row.mint || isOlder(row)) return found
    const ref = gameRef(row)
    const seen = lookedAt(row.treasury)
    const save = () => kvSet(`chain.seen:${row.treasury}`, seen)
    const list = await chain().mentions(ref, seen, deep)
    let settled = true
    for (let i = 0; i < list.length; i += AT_ONCE) {
      const some = list.slice(i, i + AT_ONCE)
      const fresh = some.filter((m) => !allBooked(gameId, m.signature))
      const txs = await chain().readTreasury(ref, fresh.map((m) => m.signature))
      const solUsd = txs.some((t) => t.ops > 0n) ? await chain().solUsd() : 0
      tx(() => {
        const [before, byHandBefore, feesBefore] = [countOf(found), found.byHand, found.fees]
        txs.forEach((t, n) => {
          // The site may have booked it while we were reading.
          if (!allBooked(gameId, t.signature)) record(row, t, fresh[n]!.at ?? Date.now(), solUsd, found)
        })
        if (countOf(found) > before) fitPromises(row, found.byHand > byHandBefore)
        if (found.fees > feesBefore) startLate(gameId)
        for (const m of some) {
          // One that could still be undone is looked at again next time.
          settled &&= m.final
          if (settled) for (const l of m.in) seen[l] = m.signature
        }
        save()
      })
    }
    if (deep) {
      await level(row, found)
      seen.at = Date.now()
      save()
    }
    return found
  })
}

/**
 * A game that was made again from the chain alone. An RPC does not always remember everything, so whatever its wallet
 * holds beyond what was found goes into the books too. What the AI has spent is on no chain: everything that was earned
 * before counts as spent, because otherwise all of it would be spent a second time.
 */
async function level(row: GameRow, found: Found) {
  const key = `recovered:${row.id}`
  const again = kvGet<Recovered>(key)
  if (!again || again.levelled) return
  const [quote, coin] = await Promise.all([chain().spendable(gameRef(row)), chain().coinBalance(row.treasury, row.mint!)])
  tx(() => {
    // A claim divided fees whose arrival the chain no longer remembers.
    const forgotten = -unsortedFees(row.id)
    if (forgotten > 0n) bookCollected(row.id, { signature: `opening:${row.id}`, quote: forgotten, at: Date.now() })
    const books = treasury(row.id)
    const more = abs({ quote: quote - unsorted(row.id) - books.quote, coin: coin - books.coin })
    if (more.quote >= DUST || more.coin >= MIN_PRIZE) {
      post({ gameId: row.id, account: 'treasury', kind: 'sent_in', usd: valueOf(row, more), ...parts(putInto(row, more), none()), ref: `opening:${row.id}`, note: 'In the wallet when the game was put back' })
      found.notes.push(`${row.name}: the chain did not remember everything. ${amount(row, more)} more than its history explains ${more.coin ? 'are' : 'is'} in its wallet, and in the books now.`)
    }
    const { available } = budget(row.id)
    if (available > 0) post({ gameId: row.id, account: 'ops', kind: 'ai_spend', usd: -available, ref: `before:${row.id}`, note: 'Earned before the records were lost, so it counts as spent' })
    kvSet(key, { ...again, levelled: true })
  })
}

// ---- All games -------------------------------------------------------------------------

const EVERY = 10 * MINUTE
/** The next pass goes on where this one stopped. */
const PASS_LASTS = 50 * SECOND
/** After this long, games that cannot be compared no longer hold up all the others. They themselves still pay nothing. */
const GIVE_UP_AFTER = HOUR
/** What the old server sent in its last second can still arrive for a minute or two. */
const lastWords = () => (env().CHAIN_MODE === 'demo' ? 0 : 3 * MINUTE)

/** What came out after a restore. The admin page shows the last one. */
export interface Report extends BooksHeld {
  doneAt: number | null; games: number; found: Found; without: string[]
  /** Dollars the AI had cost since the copy was made. unknown: what its key was charged beyond that, null when nobody can tell. */
  ai?: { found: number; unknown: number | null }
}
const REPORT = 'books.report'
type Trouble = Record<string, { since: number; message: string }>
const TROUBLE = 'books.trouble'

const liveGames = () => all<GameRow>(`SELECT * FROM games WHERE status = 'live' AND mint IS NOT NULL AND config IS NULL ORDER BY launched_at`)

/** Books every charge of the AI that this database does not know, from the file beside it, and says how many dollars that was. A second time changes nothing. */
export function replaySpent(): number {
  const to = backupPlaces()
  gatherSpent(to ? [to.dir, ...(to.mirror ? [to.mirror] : [])] : [])
  return tx(() => spentLines().reduce((n, s) => {
    // A game that came back from the chain alone counts all it ever earned as spent, see level().
    if (!gameById(s.gameId) || kvGet(`recovered:${s.gameId}`)) return n
    return recordSpend(s.gameId, s.jobId, s.ref, s.micros / USD, s.note, s.at) ? n + s.micros : n
  }, 0)) / USD
}

async function aiSince(): Promise<Report['ai']> {
  const then = kvGet<KeyUsed>(KEY_USED)
  const found = replaySpent()
  const used = then ? (await credits().catch(() => null))?.usedUsd ?? null : null
  return { found, unknown: used === null ? null : Math.max(0, used - then!.usd - (siteSpendUsd() - then!.booked)) }
}

/** The worker calls it every minute. Compares the games it has not looked at for longest, and lets payouts go on when all are done after a restore. Returns a line for its log. */
export async function comparePass(signal?: AbortSignal): Promise<string | null> {
  const held = booksHeld()
  // Put back while the clock was wrong. Nobody would be paid until that day comes.
  if (held && held.foundAt > Date.now()) return holdBooks(held), null
  const before = held ? held.foundAt + lastWords() : Date.now() - EVERY
  if (held && Date.now() < before) return null
  const open = () => liveGames().map((g) => ({ g, at: lookedAt(g.treasury).at })).filter((x) => x.at < before).sort((a, b) => a.at - b.at).map((x) => x.g)
  let report = held ? kvGet<Report>(REPORT) : undefined
  if (held && report?.foundAt !== held.foundAt) report = { ...held, doneAt: null, games: 0, found: nothing(), without: [] }

  const trouble = kvGet<Trouble>(TROUBLE) ?? {}
  const was = JSON.stringify(trouble)
  const started = performance.now()
  let news = 0
  for (const g of open()) {
    if (signal?.aborted || performance.now() - started > PASS_LASTS) break
    try {
      const f = await compareBooks(g.id, true)
      news += countOf(f)
      delete trouble[g.id]
      if (!report) continue
      const a = report.found
      report.found = { prizes: a.prizes + f.prizes, moves: a.moves + f.moves, fees: a.fees + f.fees, purchases: a.purchases + f.purchases, byHand: a.byHand + f.byHand, sentIn: a.sentIn + f.sentIn, notes: [...a.notes, ...f.notes].slice(0, 50) }
      report.games++
    } catch (e) {
      // An RPC error can carry the address with its key.
      trouble[g.id] = { since: trouble[g.id]?.since ?? Date.now(), message: (e instanceof Error ? e.message : String(e)).split('\n')[0]!.replace(/\bhttps?:\/\/\S+/gi, 'the RPC').slice(0, 200) }
    }
  }
  if (JSON.stringify(trouble) !== was) kvSet(TROUBLE, trouble)
  if (!held || !report) return news ? `found ${news} ${news === 1 ? 'transaction' : 'transactions'} that the books did not have` : null

  const left = open()
  const hopeless = left.length > 0 && report.games > 0 && Date.now() - before > GIVE_UP_AFTER && left.every((g) => trouble[g.id] && Date.now() - trouble[g.id]!.since > GIVE_UP_AFTER)
  const done = left.length === 0 || hopeless
  // Before anything is built again.
  const ai = done ? await aiSince() : undefined
  tx(() => {
    kvSet(REPORT, { ...report, ai, doneAt: done ? Date.now() : null, without: left.map((g) => g.name) } satisfies Report)
    if (done) releaseBooks()
  })
  return done ? `compared ${report.games} games with the chain and booked ${countOf(report.found)} transactions. Payouts go on.` : `compared ${report.games} games, ${left.length} to go. Payouts wait.`
}

// ---- For the admin page --------------------------------------------------------------------

/** Whose seed made this wallet. The answer cannot change while the process runs. */
const owners = new Map<string, 'now' | 'old' | 'unknown'>()
function seedOf({ mint, treasury }: GameRow) {
  const known = owners.get(treasury)
  if (known) return known
  const at = treasuryAddresses(mint!).indexOf(treasury)
  const which = at === 0 ? 'now' : at === 1 ? 'old' : 'unknown'
  owners.set(treasury, which)
  return which
}

export interface BooksView {
  held: BooksHeld | null
  games: number
  /** After a restore: how many of them are compared. */
  compared: number
  report: Report | null
  trouble: { mint: string; name: string; message: string; since: number }[]
  /** Prizes that wait for coins, by game. */
  short: { mint: string; name: string; prizes: number; coins: string }[]
  byHand: { mint: string; name: string; what: string; at: number }[]
  /** Names of games in a wallet of the old seed, which move-treasuries has to move, and of those that no seed here opens. */
  oldSeed: string[]
  noSeed: string[]
}

export function booksView(): BooksView {
  const held = booksHeld() ?? null
  const rows = liveGames()
  const trouble = kvGet<Trouble>(TROUBLE) ?? {}
  const signed = (row: GameRow, m: Money) => [amount(row, abs(minus(m))) && `${amount(row, abs(minus(m)))} out`, amount(row, abs(m)) && `${amount(row, abs(m))} in`].filter(Boolean).join(', ')
  return {
    oldSeed: rows.filter((g) => seedOf(g) === 'old').map((g) => g.name), noSeed: rows.filter((g) => seedOf(g) === 'unknown').map((g) => g.name),
    held, games: rows.length,
    compared: held ? rows.filter((g) => lookedAt(g.treasury).at >= held.foundAt + lastWords()).length : rows.length,
    report: kvGet<Report>(REPORT) ?? null,
    trouble: rows.flatMap((g) => (trouble[g.id] ? [{ mint: g.mint!, name: g.name, ...trouble[g.id]! }] : [])),
    short: rows.flatMap((g) => {
      const due = all<{ coin: string }>(`SELECT coin FROM rewards WHERE game_id = ? AND status = 'pending' AND waits = ?`, g.id, NO_COINS)
      return due.length ? [{ mint: g.mint!, name: g.name, prizes: due.length, coins: `${wholeCoins(due.reduce((n, r) => n + BigInt(r.coin), 0n))} ${g.symbol}` }] : []
    }),
    byHand: all<{ game_id: string; quote: string; coin: string; created_at: number }>(`SELECT game_id, quote, coin, created_at FROM ledger WHERE kind = 'by_hand' ORDER BY id DESC LIMIT 20`)
      .map((l) => ({ row: gameById(l.game_id)!, at: l.created_at, m: { quote: BigInt(l.quote), coin: BigInt(l.coin) } }))
      .flatMap(({ row, at, m }) => { const what = signed(row, m); return what ? [{ mint: row.mint!, name: row.name, what, at }] : [] }).slice(0, 10),
  }
}
