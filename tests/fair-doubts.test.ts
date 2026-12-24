import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { RUN_LINES } from '../src/lib/fair-wire'
import type { Contest, Economy } from '../src/lib/types'
import { fairKit, machine, playAgainHere, resetMachine } from './fair-kit'
import { contest, DAY, fees, HOUR, plan, rule, UNIT, wallet } from './kit'

// A run that would have won and did not come out the same. Somebody else has its place, nothing is locked, and the owner can
// pay it later out of the same pot: once, never more than it would have got, and never what was promised to somebody else.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const k = await fairKit('doubts')
const { get, all, L } = k
const { demoSend } = await import('../src/lib/server/chain/demo')
const stops = await import('../src/lib/server/stops'), B = await import('../src/lib/server/backups'), { comparePass } = await import('../src/lib/server/reconcile')
const MINUTE = 60_000, SECOND = 1000, OWNER = 'owner'
const ten = (c: Partial<Contest> = {}): Contest => contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 3, ...c })
const day = (c: Partial<Contest> = {}): Contest => contest({ id: 'day', name: 'Best of the day', every: 'day', share: 10, winners: 1, ...c })
const paying = (contests: Contest[], more: Partial<Economy['treasury']> = {}): Partial<Economy> => ({ treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more }) })
const code = async (p: Promise<unknown>) => p.then(() => 'accepted', (e: { code?: string }) => e.code ?? String(e))
const toEnd = (id: string) => { const r = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND status = 'running' ORDER BY ends_at LIMIT 1`, id)!; k.pass(r.ends_at + 11 * SECOND - Date.now()) }
const lines = (id: string) => k.view.fairView().doubts.filter((d) => d.game.id === id)
const line = (id: string) => get<{ state: string; quote: string; coin: string; coins_then: string; got: string }>('SELECT * FROM fair_doubts WHERE id = ?', id)!
const has = (id: string, w: string) => k.chain().coinBalance(w, k.row(id).mint!)
const pay = (id: string) => k.view.fairOrder({ do: 'pay', id }, OWNER)
const paid = (id: string, w: string) => k.rewards(id).filter((r) => r.wallet === w && r.status === 'paid')

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { resetMachine(); vi.restoreAllMocks(); for (const id of stops.STOPS) stops.go(id) })

/** One round is over: the first of four honest players has played a run that our side gets another score for. */
async function odd(contests: Contest[] = [ten()], more: Partial<Economy['treasury']> = {}) {
  k.on()
  const who = Array.from({ length: 4 }, wallet), g = await k.game(paying(contests, more), { buyers: who })
  k.rounds.openRounds(g.id)
  machine.say = (r) => (r.score === 900 ? 899 : r.score)
  const pages = []
  for (const [i, w] of who.entries()) { const p = await k.open(g.id, w); pages.push(p); await p.run({ score: i ? 300 - i : 900 }); await p.send() }
  toEnd(g.id)
  await k.work(g.id, 2)
  expect(k.rewards(g.id).map((r) => [r.wallet, r.status])).toEqual(contests.reduce((n, c) => Math.max(n, c.winners), 0) === 1 ? [[who[1], 'paid']] : who.slice(1).map((w) => [w, 'paid']))
  const [d] = lines(g.id)
  expect(d).toMatchObject({ wallet: who[0], score: 900, ours: 899, reasons: ['Played again on our side it gave 899 points and not 900 points.'] })
  return { g, who, pages, d: d!, odd: who[0]! }
}

describe('the owner says yes', () => {
  test('it is paid once, out of the same pot, and at most what it would have won', async () => {
    const { g, who, d, odd: w } = await odd(), had = await has(g.id, w), first = k.rewards(g.id)
    // What it would have won is more than what the first place got, because it is the same prize.
    const won = Number(BigInt(first[0]!.coin) / UNIT)
    expect(Math.abs(d.coins - won) / won).toBeLessThan(0.01)
    expect(d.now).toBeGreaterThan(0)
    expect((await k.games.playerState(k.row(g.id), w)).back).toMatchObject([{ state: 'open', coins: d.coins, line: RUN_LINES.other.replace('{amount}', `${d.coins.toLocaleString('en-US')} ${k.row(g.id).symbol}`).replace('{went}', 'The prize went to the next places.') }])
    // Also on the page with everything he has earned, where this game has paid him nothing yet.
    expect((await import('../src/lib/server/earn')).earnedBy(w).games).toMatchObject([{ paid: 0, payments: [], back: [{ state: 'open', coins: d.coins }] }])
    expect((await pay(d.id)).done).toEqual({ paid: 1, left: 0 })
    expect(await code(pay(d.id))).toBe('decided')
    expect(await code(k.view.fairOrder({ do: 'no', id: d.id }, OWNER))).toBe('decided')
    await k.work(g.id, 3)
    const got = (await has(g.id, w)) - had
    expect(got).toBeGreaterThan(0n)
    expect(Number(got / UNIT)).toBeLessThanOrEqual(d.coins)
    expect(paid(g.id, w)).toMatchObject([{ id: `${g.id}-p-${d.id}-1`, round: `${g.id}-p-${d.id}`, coin: String(got) }])
    expect(await code(pay(d.id))).toBe('decided')
    await k.work(g.id, 3)
    expect((await has(g.id, w)) - had).toBe(got)
    // Nobody who was paid before has lost anything.
    for (const r of first) expect(k.rewards(g.id).find((x) => x.id === r.id)).toEqual(r)
    expect((await k.games.playerState(k.row(g.id), w)).back).toMatchObject([{ state: 'paid', coins: Number(got / UNIT), line: expect.stringContaining('sent you') }])
    // The page says what it was, and not how many seconds after its own end it was paid.
    expect(k.games.gameDetail(k.row(g.id)).results.filter((r) => r.later)).toMatchObject([{ name: expect.stringContaining('paid later'), winners: [{ wallet: w, paid: true }] }])
    expect(k.games.gameDetail(k.row(g.id)).results.find((r) => r.id === `${g.id}-p-${d.id}`)).toMatchObject({ name: 'Ten minutes, paid later', winners: [{ wallet: w, paid: true }] })
    expect(who).toContain(w)
    await k.walletFits(g.id)
  })

  test('the round that runs now still pays at least what the page showed before', async () => {
    const { g, who, d } = await odd()
    k.rounds.openRounds(g.id)
    for (const [i, w] of who.entries()) { const p = await k.open(g.id, w); await p.run({ score: 100 - i }); await p.send() }
    const shown = k.games.gameDetail(k.row(g.id)).contests[0]!
    await pay(d.id); await k.work(g.id, 2)
    const later = k.games.gameDetail(k.row(g.id)).contests[0]!
    // The coins of the pot were bought with its SOL, and the fee for that is the only difference.
    expect(later.prizeUsd).toBeGreaterThan(shown.prizeUsd * 0.98)
    toEnd(g.id)
    const id = get<{ id: string }>(`SELECT id FROM rounds WHERE game_id = ? AND status = 'running' AND kind = 'contest' ORDER BY ends_at LIMIT 1`, g.id)!.id
    await k.work(g.id, 2)
    const coins = k.rewards(g.id).filter((r) => r.round === id).reduce((n, r) => n + Number(BigInt(r.coin) / UNIT), 0), { priceUsd } = k.games.gameDetail(k.row(g.id)).pool
    expect(coins * priceUsd).toBeGreaterThan(shown.prizeUsd * 0.95)
    await k.walletFits(g.id)
  })

  test('an empty pot: nothing goes out, it says so, and it can be paid when there is something in it again', async () => {
    const { g, d, odd: w } = await odd(), row = k.row(g.id)
    // The owner took everything out by hand, and the books know it.
    const [coin, quote] = [await has(g.id, row.treasury), await k.chain().quoteBalance(row.treasury)]
    demoSend(row.mint!, row.treasury, wallet(), { coin, quote })
    k.pass(HOUR); await comparePass()
    expect(L.pots(g.id).prizes).toEqual({ quote: 0n, coin: 0n })
    expect(lines(g.id)[0]!.now).toBe(0)
    expect(await code(pay(d.id))).toBe('pot_empty')
    await k.work(g.id, 2)
    expect(paid(g.id, w)).toEqual([])
    expect(line(d.id).state).toBe('open')
    // Trades fill it a little: not enough for all of it, and the page says how much.
    let some = lines(g.id)[0]!
    for (let i = 0; i < 20 && !some.now; i++) { await k.trade(g.id, wallet(), 'buy', 1_000_000_000n); await k.syncGame(g.id); await k.claimGameFees(g.id, { force: true }); some = lines(g.id)[0]! }
    expect(some.now).toBeGreaterThan(0)
    expect(some.now).toBeLessThan(d.coins)
    await pay(d.id); await k.work(g.id, 2)
    expect(paid(g.id, w)).toHaveLength(1)
    expect(Number(BigInt(paid(g.id, w)[0]!.coin) / UNIT)).toBeLessThanOrEqual(some.now)
    await k.walletFits(g.id)
  })

  test('two presses at once, and two workers', async () => {
    const { g, d, odd: w } = await odd(), had = await has(g.id, w)
    const answers = await Promise.all([code(pay(d.id)), code(pay(d.id)), code(k.view.fairOrder({ do: 'paySame', game: g.id }, OWNER))])
    expect(answers.filter((a) => a === 'accepted').length).toBeGreaterThanOrEqual(1)
    vi.resetModules()
    const other = { rounds: await import('../src/lib/server/rounds'), treasury: await import('../src/lib/server/treasury') }
    for (let i = 0; i < 3; i++) await Promise.all([k.rounds.finishRounds(g.id), other.rounds.finishRounds(g.id)].map((p) => p.catch(() => {})))
    for (let i = 0; i < 3; i++) await Promise.all([k.treasury.payPending(), other.treasury.payPending()])
    expect(paid(g.id, w)).toHaveLength(1)
    expect((await has(g.id, w)) - had).toBe(BigInt(paid(g.id, w)[0]!.coin))
    await k.walletFits(g.id)
  })

  test('the worker stops in the middle, and goes on with the same payment', async () => {
    const { g, d, odd: w } = await odd(), had = await has(g.id, w)
    await pay(d.id)
    // It has the round, and Solana does not answer for the purchase.
    const buy = vi.spyOn(k.chain(), 'coinBalance').mockRejectedValue(new Error('no answer'))
    await k.rounds.finishRounds(g.id).catch(() => {}); await k.treasury.payPending()
    expect(paid(g.id, w)).toEqual([])
    expect(line(d.id).state).toBe('paid')
    buy.mockRestore()
    k.pass(MINUTE)
    await k.work(g.id, 2); k.pass(5 * MINUTE); await k.work(g.id, 2)
    expect(paid(g.id, w)).toHaveLength(1)
    expect((await has(g.id, w)) - had).toBe(BigInt(paid(g.id, w)[0]!.coin))
    await k.walletFits(g.id)
  })

  test('while payouts are stopped nothing can be paid, and what was pressed before waits', async () => {
    const { g, d, odd: w } = await odd()
    stops.stop('payouts', 'a test')
    expect(await code(pay(d.id))).toBe('payouts_stopped')
    expect(line(d.id).state).toBe('open')
    stops.go('payouts'); await pay(d.id); stops.stop('payouts', 'a test')
    await k.work(g.id, 3)
    expect(paid(g.id, w)).toEqual([])
    stops.go('payouts'); await k.work(g.id, 3)
    expect(paid(g.id, w)).toHaveLength(1)
    await k.walletFits(g.id)
  })
})

describe('the owner says no, or nothing', () => {
  test('no: nothing is paid, and the player reads it for 30 days', async () => {
    const { g, d, odd: w } = await odd(), free = k.treasury.free(g.id, 'prizes')
    await k.view.fairOrder({ do: 'no', id: d.id }, OWNER)
    await k.work(g.id, 2)
    expect(k.treasury.free(g.id, 'prizes')).toEqual(free)
    expect(lines(g.id)).toEqual([])
    expect(k.doubts.doubtsOf(k.row(g.id), w)).toMatchObject([{ state: 'no', line: RUN_LINES.no }])
    expect(get('SELECT decided_by FROM fair_doubts WHERE id = ?', d.id)).toEqual({ decided_by: OWNER })
    k.pass(31 * DAY)
    expect(k.doubts.doubtsOf(k.row(g.id), w)).toEqual([])
  })

  test('nobody looks for 30 days: the line is closed, but not while payouts stand still', async () => {
    const { g, d, odd: w } = await odd()
    k.pass(29 * DAY); k.doubts.endDoubts()
    expect(line(d.id).state).toBe('open')
    stops.stop('payouts', 'a test')
    k.pass(2 * DAY); k.doubts.endDoubts()
    expect(line(d.id).state).toBe('open')
    stops.go('payouts')
    k.pass(HOUR); k.doubts.endDoubts()
    expect(line(d.id).state).toBe('open')
    k.pass(DAY); k.doubts.endDoubts()
    expect(line(d.id).state).toBe('over')
    expect(k.doubts.doubtsOf(k.row(g.id), w)).toMatchObject([{ state: 'over', line: RUN_LINES.over }])
    expect(await code(pay(d.id))).toBe('decided')
  })
})

test('a game at fault is paid with one press, together at most what the round could pay, and one person with many odd runs does not make it one', async () => {
  k.on()
  const who = Array.from({ length: 6 }, wallet), liar = wallet(), silent = wallet()
  const g = await k.game(paying([ten({ winners: 8, step: 20 })]), { buyers: [...who, liar, silent] })
  k.rounds.openRounds(g.id)
  machine.say = (r) => r.score - 1
  for (const w of who) { const p = await k.open(g.id, w); await p.run({ score: 100 }); await p.send() }
  // A game at fault is no way out for these two.
  const bad = await k.open(g.id, liar); await bad.run({ score: 900, tape: { seed: 7 } }); await bad.send()
  await (await k.open(g.id, silent)).run({ score: 800 })
  toEnd(g.id)
  const whole = k.rounds.contestPrizes(g.id, k.treasury.free(g.id, 'prizes')).get(get<{ id: string }>(`SELECT id FROM rounds WHERE game_id = ? AND status = 'running' ORDER BY ends_at LIMIT 1`, g.id)!.id)!
  await k.goes(g.id, 5, () => k.view.fairView().total > 0 && !all(`SELECT 1 FROM rounds WHERE game_id = ? AND status = 'running' AND ends_at < ?`, g.id, Date.now()).length)
  // Fewer than three came out the same, so this short round has passed its prize on.
  expect(k.rewards(g.id)).toEqual([])
  const v = k.view.fairView().games.find((x) => x.game.id === g.id)!
  // Together they would have been enough people, so each has a line. The other two are not a crowd and not the fault of the game.
  expect(v).toMatchObject({ runs: 6, other: 6, players: 6, differing: 6, atFault: true, waiting: 6, others: 2, tested: null })
  expect(whole.quote).toBeGreaterThan(0n)
  expect(k.games.gameDetail(k.row(g.id)).versions[0]).toMatchObject({ byHand: true })
  expect(await code(k.view.fairOrder({ do: 'payGame', game: 'nothing', version: 1 }, OWNER))).toBe('not_at_fault')

  // The same in a contest of a day, where one winner is enough.
  const h = await k.game(paying([day({ winners: 8 })]), { buyers: [...who, liar, silent] })
  k.rounds.openRounds(h.id)
  for (const w of who) { const p = await k.open(h.id, w); await p.run({ score: 100 }); await p.send() }
  await (await k.open(h.id, silent)).run({ score: 800 })
  toEnd(h.id)
  const id = get<{ id: string }>(`SELECT id FROM rounds WHERE game_id = ? AND status = 'running' ORDER BY ends_at LIMIT 1`, h.id)!.id, all_ = k.rounds.contestPrizes(h.id, k.treasury.free(h.id, 'prizes')).get(id)!
  await k.goes(h.id, 5, () => lines(h.id).length > 0)
  const is = k.view.fairView().games.find((x) => x.game.id === h.id)!
  expect(is).toMatchObject({ waiting: 6, others: 1, atFault: true })
  const pot = L.pots(h.id).prizes
  await k.view.fairOrder({ do: 'payGame', game: h.id, version: 1 }, OWNER)
  await k.work(h.id, 2)
  expect(k.rewards(h.id).filter((r) => r.status === 'paid').map((r) => r.wallet).sort()).toEqual([...who].sort())
  // Each could have asked for the first prize. Together they got one prize and not six.
  const left = L.pots(h.id).prizes
  expect(pot.quote - left.quote).toBeLessThanOrEqual((all_.quote * 11n) / 10n)
  expect(k.view.fairView().games.find((x) => x.game.id === h.id)).toMatchObject({ waiting: 0, coins: 0, others: 1 })
  await k.walletFits(h.id)

  // Another game: one player with nine odd runs, five without.
  const i = await k.game(paying([ten({ winners: 6, step: 20, measure: 'total' })]), { buyers: who })
  k.rounds.openRounds(i.id)
  machine.say = (r) => (r.score === 50 ? 49 : r.score)
  for (const [n, w] of who.entries()) { const p = await k.open(i.id, w); for (let x = 0; x < (n ? 1 : 9); x++) await p.run({ score: n ? 60 : 50 }); await p.send() }
  toEnd(i.id)
  await k.goes(i.id, 5, () => k.rewards(i.id).length > 0)
  expect(k.view.fairView().games.find((x) => x.game.id === i.id)).toMatchObject({ other: 9, players: 6, differing: 1, atFault: false, waiting: 1 })
})

test('coins from rules: only those of the odd run are left out, and the owner can pay them later', async () => {
  k.on()
  const [ann, bob] = [wallet(), wallet()], end = rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins: 20_000 }], limit: { times: 5, per: 'day' } })
  const g = await k.game({ rules: [end], ...paying([], { rulePay: { share: 10, minHold: 0, hours: 1 } }) }, { buyers: [ann, bob] })
  k.rounds.openRounds(g.id)
  machine.say = (r) => (r.score === 900 ? 899 : r.score)
  const a = await k.open(g.id, ann), b = await k.open(g.id, bob)
  await a.run({ score: 10, seconds: 40 }); await a.run({ score: 900, seconds: 40 }); await a.send()
  await b.run({ score: 10, seconds: 40 }); await b.send()
  k.pass(61 * MINUTE); k.rounds.openRounds(g.id)
  await k.goes(g.id, 5, () => k.rewards(g.id).some((r) => r.status === 'paid'))
  const coins = (w: string) => paid(g.id, w).map((r) => BigInt(r.coin) / UNIT)
  expect(coins(bob)).toEqual([20_000n])
  expect(coins(ann)).toEqual([20_000n])
  expect(lines(g.id)).toMatchObject([{ wallet: ann, text: 'Coins from rules', coins: 20_000, score: null }])
  expect((await k.games.playerState(k.row(g.id), ann)).back![0]!.line).toContain('left out of the payment')
  await pay(lines(g.id)[0]!.id); await k.work(g.id, 2)
  expect(coins(ann).toSorted()).toEqual([20_000n, 20_000n])
  await k.walletFits(g.id)
})

test('prizes that waited for the owner before the change go back into their pot, and onto the list', async () => {
  k.on()
  const who = Array.from({ length: 3 }, wallet), g = await k.game(paying([ten()]), { buyers: who })
  k.rounds.openRounds(g.id)
  for (const [i, w] of who.entries()) { const p = await k.open(g.id, w); await p.run({ score: 300 - i }); await p.send() }
  toEnd(g.id); while (await k.check.checkTapes()); await k.rounds.finishRounds(g.id)
  // As it was: a reward that is owed, with its coins set aside, and a file that says that somebody looks at it.
  const [r] = k.rewards(g.id), w = r!.wallet, id = r!.id, coin = BigInt(r!.coin)
  expect(r!.status).toBe('pending')
  k.run(`INSERT OR REPLACE INTO fair_prizes(reward_id, game_id, state, version_n, runs, reasons, opened_at, held_at, until) VALUES(?,?,'hand',1,'[]','["There is no tape of this run, so it could not be played again."]',?,?,?)`, id, g.id, Date.now(), Date.now(), Date.now() + 7 * DAY)
  const free = k.treasury.free(g.id, 'prizes').coin
  await k.treasury.payPending()
  expect(k.rewards(g.id).find((x) => x.id === id)!.status).toBe('pending')
  k.doubts.endDoubts(); k.doubts.endDoubts()
  expect(k.rewards(g.id).find((x) => x.id === id)!.status).toBe('back')
  expect(k.treasury.free(g.id, 'prizes').coin).toBe(free + coin)
  const mine = lines(g.id).filter((d) => d.wallet === w)
  expect(mine).toMatchObject([{ coins: Number(coin / UNIT), text: 'Ten minutes, place 1', reasons: ['There is no tape of this run, so it could not be played again.'] }])
  await pay(mine[0]!.id); await k.work(g.id, 2)
  expect(paid(g.id, w)).toHaveLength(1)
  expect(BigInt(paid(g.id, w)[0]!.coin)).toBeLessThanOrEqual(coin)
  expect(BigInt(paid(g.id, w)[0]!.coin)).toBeGreaterThan((coin * 9n) / 10n)
  await k.walletFits(g.id)
})

// ---- The disk dies ---------------------------------------------------------------------------

const PLACE = path.join(k.DATA, 'elsewhere'), CHAIN = ['demo_pools', 'demo_balances', 'demo_txs']
/** The disk is gone, tapes and all, and the newest copy comes back. The chain goes on. */
async function disaster() {
  const kept = CHAIN.map((t) => all<Record<string, string | number>>(`SELECT * FROM ${t}`))
  k.db().close(); delete (globalThis as { __plootDb?: DatabaseSync }).__plootDb
  for (const n of readdirSync(k.DATA)) if (n !== 'elsewhere') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! })
  CHAIN.forEach((t, i) => { k.run(`DELETE FROM ${t}`); for (const r of kept[i]!) k.run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r)) })
  expect(stops.payoutsHeld()).toMatch('put back from a copy')
}
const sentTo = (w: string) => all<{ tx: string }>('SELECT tx FROM demo_txs ORDER BY id').map((t) => JSON.parse(t.tx) as { memo: string | null; signed: boolean; others: { wallet: string }[] }).filter((t) => t.signed && t.memo?.startsWith('reward:') && t.others[0]!.wallet === w).length

test.each(['before the round was over', 'while it was on the list', 'after the press'])('a copy from %s comes back after it was paid later: nobody is paid twice', { timeout: 60_000 }, async (when) => {
  rmSync(PLACE, { recursive: true, force: true })
  k.on()
  const who = Array.from({ length: 4 }, wallet), g = await k.game(paying([ten()]), { buyers: who }), w = who[0]!
  k.rounds.openRounds(g.id)
  machine.say = (r) => (r.score === 900 ? 899 : r.score)
  for (const [i, x] of who.entries()) { const p = await k.open(g.id, x); await p.run({ score: i ? 300 - i : 900 }); await p.send() }
  if (when.startsWith('before')) await B.makeCopy(PLACE, 'hour')
  toEnd(g.id); await k.work(g.id, 2)
  if (when.startsWith('while')) await B.makeCopy(PLACE, 'hour')
  const [d] = lines(g.id)
  await pay(d!.id)
  if (when.startsWith('after')) await B.makeCopy(PLACE, 'hour')
  await k.work(g.id, 2)
  expect(who.map(sentTo)).toEqual([1, 1, 1, 1])
  k.pass(20 * MINUTE)
  await disaster()
  await k.work(g.id, 2)
  await comparePass()
  // This time our side gets the same score for it. It was paid already, so that changes nothing.
  machine.say = (r) => r.score
  await k.goes(g.id, 40, () => false)
  expect(who.map(sentTo)).toEqual([1, 1, 1, 1])
  expect(lines(g.id).filter((x) => x.wallet === w)).toEqual([])
  if (!when.startsWith('before')) expect(line(d!.id).state).toBe('paid')
  await k.walletFits(g.id)
})
