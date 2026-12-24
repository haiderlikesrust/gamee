import { randomBytes } from 'node:crypto'
import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { MatchRow, PrizeSeatRow, RoundRow } from '../src/lib/server/db'
import { fees, kit, plan, wallet } from './kit'

// The disk dies, and the chain has paid a match that the copy knows nothing about, or that was still going on in it. The
// matches stand here row by row, the way the walls in the database want them. How they come about is not tested here.

const k = await kit('together-books')
const { all, get, run, treasury } = k
const { comparePass } = await import('../src/lib/server/reconcile')
const { payoutsHeld } = await import('../src/lib/server/stops')
const B = await import('../src/lib/server/backups')
const R = await import('../src/lib/server/recover')
const { finder } = await import('../src/lib/server/chain/find')

const MINUTE = 60_000, PLACE = path.join(k.DATA, 'elsewhere')
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

const sent = () => all<{ tx: string }>('SELECT tx FROM demo_txs ORDER BY id').map((t) => JSON.parse(t.tx) as { memo: string | null; signed: boolean; others: { wallet: string; coin: string }[] })
  .filter((t) => t.signed && t.memo?.startsWith('reward:')).map((t) => ({ id: t.memo!.slice(7), wallet: t.others[0]!.wallet, coin: t.others[0]!.coin }))
const inPot = (id: string) => k.L.pots(id).prizes
const roundOf = (id: string) => get<RoundRow>('SELECT * FROM rounds WHERE id = ?', `m-${id}`)
const matchOf = (id: string) => get<MatchRow>('SELECT * FROM matches WHERE id = ?', id)
const seatsOf = (id: string) => all<PrizeSeatRow>('SELECT * FROM prize_seats WHERE match_id = ? ORDER BY wallet', id)

/** Two strangers begin, and one percent of the pot is set aside for whoever wins. */
function begins(g: string, who: string[]) {
  const id = randomBytes(18).toString('base64url'), now = Date.now(), aside = inPot(g).quote / 100n
  run(`INSERT INTO matches(id, game_id, version_n, way, kind, met, began_at, created_at) VALUES(?,?,1,'versus','last','open',?,?)`, id, g, now, now)
  who.forEach((w, i) => {
    run('INSERT INTO sessions(id, game_id, version_n, wallet, started_at, last_seen, runs, room) VALUES(?,?,1,?,?,?,1,1)', `s-${id}-${i}`, g, w, now, now)
    run('INSERT INTO runs(id, session_id, game_id, wallet, started_at) VALUES(?,?,?,?,?)', `${id}-${i}`, `s-${id}-${i}`, g, w, now)
    run('INSERT INTO seats(run_id, match_id, holds) VALUES(?,?,1)', `${id}-${i}`, id)
    run('INSERT INTO prize_seats(match_id, game_id, wallet, came, day) VALUES(?,?,?,?,?)', id, g, w, `1.${i}`, k.games.utcDay(now))
  })
  run(`INSERT INTO rounds(id, game_id, kind, rules, status, starts_at, ends_at, quote, took_quote, settled_at, capped, created_at) VALUES(?1,?2,'match','{}','running',?3,?4,?5,?5,?3,1,?3)`, `m-${id}`, g, now, now + 10 * MINUTE, String(aside))
  return id
}
/** The receipt is there, and the prize is on its way: the whole of what was set aside, whatever it buys. */
function ends(id: string, winners: string[]) {
  const now = Date.now()
  run(`UPDATE matches SET ended_at = ?, why = 'last', receipt = '{}' WHERE id = ?`, now, id)
  run('UPDATE seats SET ms = 60000 WHERE match_id = ?', id)
  run('UPDATE runs SET ended_at = ?, score = 9, accepted = 1 WHERE id IN (SELECT run_id FROM seats WHERE match_id = ?)', now, id)
  for (const { wallet: w } of seatsOf(id)) run('UPDATE prize_seats SET won = ? WHERE match_id = ? AND wallet = ?', winners.includes(w) ? 1 : 0, id, w)
  const to = winners.map((w) => ({ wallet: w, rank: 1, weight: String(10n ** 15n) }))
  run(`UPDATE rounds SET status = 'paying', plan = ?, ends_at = ? WHERE id = ?`, JSON.stringify({ since: now, to }), now, `m-${id}`)
}
const pays = async (g: string) => { await k.rounds.finishRounds(g); await treasury.payPending() }

const CHAIN = ['demo_pools', 'demo_balances', 'demo_txs']
/** The disk is gone, and the newest copy comes back, if there is one. The chain goes on. */
async function disaster(copy = true) {
  const kept = CHAIN.map((t) => all<Record<string, string | number>>(`SELECT * FROM ${t}`))
  k.db().close()
  delete (globalThis as { __plootDb?: DatabaseSync }).__plootDb
  for (const n of readdirSync(k.DATA)) if (n !== 'elsewhere') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  if (copy) await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! })
  CHAIN.forEach((t, i) => {
    run(`DELETE FROM ${t}`)
    for (const r of kept[i]!) run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r))
  })
  if (copy) expect(payoutsHeld()).toMatch('put back from a copy')
}
const game = (who: string[]) => k.game({ treasury: plan({ fees: fees({ prizes: 100 }) }) }, { buyers: who })
/** What a reader of the books must find after every disaster. */
async function whole(g: string, before: { quote: bigint; coin: bigint }, prizes: ReturnType<typeof sent>) {
  await comparePass()
  expect(payoutsHeld()).toBeNull()
  expect(inPot(g)).toEqual(before)
  await k.walletFits(g)
  k.pass(10 * MINUTE)
  for (let i = 0; i < 3; i++) await pays(g)
  expect(sent()).toEqual(prizes)
  expect(all('PRAGMA foreign_key_check')).toEqual([])
}

test('a copy has every match, every seat and the round with its prize', async () => {
  const who = [wallet(), wallet()], g = await game(who)
  const over = begins(g.id, who)
  ends(over, [who[0]!])
  await pays(g.id)
  expect(sent().map((s) => [s.id, s.wallet])).toEqual([[`m-${over}-1`, who[0]]])
  begins(g.id, who)
  const rows = () => ['matches', 'seats', 'prize_seats', 'beats', 'rounds', 'rewards', 'sessions', 'runs'].map((t) => all(`SELECT * FROM ${t}`))
  run(`INSERT INTO beats(run_id, game_id, winner, loser, loser_from, day, points) VALUES(?,?,?,?,'1.1',1,1)`, `${over}-0`, g.id, who[0]!, who[1]!)
  const before = rows()
  await B.makeCopy(PLACE, 'hour')
  await disaster()
  expect(rows()).toEqual(before)
  // The walls came along, too.
  expect(() => run(`UPDATE sessions SET room = 0 WHERE room = 1`)).toThrow(/what it is/)
  await comparePass()
  rmSync(PLACE, { recursive: true })
})

test('a match that began, ended and was paid after the copy: the books take it, and nobody is paid twice', { timeout: 60_000 }, async () => {
  const who = [wallet(), wallet()], g = await game(who), had = sent().length
  await B.makeCopy(PLACE, 'hour')
  const id = begins(g.id, who)
  k.pass(2 * MINUTE)
  ends(id, [who[0]!])
  await pays(g.id)
  const [before, prizes, took] = [inPot(g.id), sent(), roundOf(id)!]
  expect(prizes).toHaveLength(had + 1)
  k.pass(MINUTE)
  await disaster()
  expect(matchOf(id)).toBeUndefined()
  await whole(g.id, before, prizes)
  // It is there again as far as the chain knows it: that it was, who won, and what it took out of the pot.
  expect(matchOf(id)).toMatchObject({ way: 'versus', met: 'open', why: 'lost', receipt: null })
  expect(seatsOf(id)).toEqual([expect.objectContaining({ wallet: who[0], won: 1, came: 'chain' })])
  expect(roundOf(id)).toMatchObject({ kind: 'match', status: 'done', capped: 1, quote: '0', coin: '0', took_quote: took.took_quote })
  expect(get('SELECT wallet, rank, status FROM rewards WHERE round = ?', `m-${id}`)).toMatchObject({ wallet: who[0], rank: 1, status: 'paid' })
  rmSync(PLACE, { recursive: true })
})

test('a match that was still going on in the copy: its prize is booked once, counts once for the day, and the match can still end', { timeout: 60_000 }, async () => {
  const who = [wallet(), wallet()], g = await game(who)
  const id = begins(g.id, who)
  await B.makeCopy(PLACE, 'hour')
  k.pass(2 * MINUTE)
  ends(id, [who[1]!])
  await pays(g.id)
  const [before, prizes, took] = [inPot(g.id), sent(), roundOf(id)!]
  await disaster()
  expect(roundOf(id)).toMatchObject({ status: 'running' })
  await whole(g.id, before, prizes)
  expect(roundOf(id)).toMatchObject({ status: 'done', quote: '0', took_quote: took.took_quote })
  expect(matchOf(id)).toMatchObject({ ended_at: null })
  expect(seatsOf(id).map((s) => [s.wallet, s.won]).toSorted()).toEqual([[who[0], null], [who[1], 1]].toSorted())
  // The program still has the receipt, so the runs of both can count.
  run(`UPDATE matches SET ended_at = ?, why = 'last', receipt = '{}' WHERE id = ?`, Date.now(), id)
  run('UPDATE seats SET ms = 60000 WHERE match_id = ?', id)
  run('UPDATE runs SET accepted = 1, ended_at = ? WHERE id = ?', Date.now(), `${id}-1`)
  rmSync(PLACE, { recursive: true })
})

test('a match whose winner was fixed in the copy and paid after it: the other winners of his side get theirs', { timeout: 60_000 }, async () => {
  const who = [wallet(), wallet(), wallet(), wallet()], g = await game(who)
  const id = begins(g.id, who)
  ends(id, who.slice(0, 2))
  await B.makeCopy(PLACE, 'hour')
  // The first one is paid, then the power goes.
  await k.rounds.finishRounds(g.id)
  const c = k.chain(), real = c.payReward.bind(c)
  let calls = 0
  vi.spyOn(c, 'payReward').mockImplementation(async (...a) => { if (calls++) throw new Error('the power is gone'); return real(...a) })
  await treasury.payPending()
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const first = sent().filter((s) => s.id.startsWith(`m-${id}`))
  expect(first).toHaveLength(1)
  await disaster()
  await comparePass()
  k.pass(10 * MINUTE)
  for (let i = 0; i < 3; i++) await pays(g.id)
  const mine = sent().filter((s) => s.id.startsWith(`m-${id}`))
  expect(mine.map((s) => s.wallet).toSorted()).toEqual(who.slice(0, 2).toSorted())
  expect(new Set(mine.map((s) => s.id)).size).toBe(2)
  await k.walletFits(g.id)
  rmSync(PLACE, { recursive: true })
})

test('a match id with hyphens and digits in it is read as one', async () => {
  const who = [wallet(), wallet()], g = await game(who)
  await B.makeCopy(PLACE, 'hour')
  const id = 'ab-2026-12-01T1130-c-day-7'
  run(`INSERT INTO matches(id, game_id, version_n, way, kind, met, began_at, created_at) VALUES(?,?,1,'versus','race','open',1,1)`, id, g.id)
  run(`INSERT INTO prize_seats(match_id, game_id, wallet, came, day) VALUES(?,?,?,'1.x',1)`, id, g.id, who[0]!)
  run(`INSERT INTO rounds(id, game_id, kind, rules, status, starts_at, ends_at, quote, capped, created_at) VALUES(?,?,'match','{}','running',1,2,?,1,1)`, `m-${id}`, g.id, String(inPot(g.id).quote / 50n))
  ends(id, [who[0]!])
  await pays(g.id)
  const [before, prizes] = [inPot(g.id), sent()]
  await disaster()
  await whole(g.id, before, prizes)
  expect(roundOf(id)).toMatchObject({ kind: 'match', status: 'done' })
  expect(matchOf(id)).toMatchObject({ why: 'lost' })
  rmSync(PLACE, { recursive: true })
})

test('what a match has paid counts with the short contests for 24 hours, also after a restore', { timeout: 60_000 }, async () => {
  const who = [wallet(), wallet()], g = await game(who)
  await B.makeCopy(PLACE, 'hour')
  const id = begins(g.id, who)
  ends(id, [who[0]!])
  await pays(g.id)
  const day = () => k.rounds.taken(g.id, Date.now())
  const before = day()
  expect(before.short.quote > 0n).toBe(true); expect(before.all).toEqual(before.short); expect(before.rules).toEqual({ quote: 0n, coin: 0n })
  await disaster()
  await comparePass()
  expect(day()).toEqual(before)
  rmSync(PLACE, { recursive: true })
})

// Last, because it takes every game away and makes them again.
test('without any copy: the game comes back from the chain, with the prizes of its matches, and nobody can play it together before it was tested', { timeout: 60_000 }, async () => {
  const who = [wallet(), wallet()], g = await game(who), mint = k.row(g.id).mint!
  const [first, second] = [begins(g.id, who), begins(g.id, who)]
  ends(first, [who[0]!]); ends(second, [who[1]!])
  await pays(g.id)
  const [has, prizes] = [inPot(g.id), sent()]
  expect(prizes.slice(-2).map((s) => s.wallet).toSorted()).toEqual(who.toSorted())
  await disaster(false)
  const chain = await finder()
  await R.putBack((await R.lookOnChain(chain)).ours, chain, async () => null)
  k.pass(MINUTE)
  await comparePass()
  expect(payoutsHeld()).toBeNull()
  const again = get<{ id: string }>('SELECT id FROM games WHERE mint = ?', mint)!.id
  for (const [m, w] of [[first, who[0]!], [second, who[1]!]] as const) {
    expect(matchOf(m)).toMatchObject({ game_id: again, why: 'lost' })
    expect(get('SELECT wallet, status FROM rewards WHERE round = ?', `m-${m}`)).toMatchObject({ wallet: w, status: 'paid' })
  }
  expect(k.L.treasury(again).coin).toBe(has.coin)
  await k.walletFits(again)
  k.pass(10 * MINUTE)
  for (let i = 0; i < 3; i++) await pays(again)
  expect(sent()).toEqual(prizes)
  expect(all('SELECT rooms FROM versions').every((v) => (v as { rooms: string | null }).rooms === null)).toBe(true)
})
