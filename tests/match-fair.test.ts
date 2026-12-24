import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Contest, Economy } from '../src/lib/types'
import { fairKit, machine, playAgainHere, resetMachine } from './fair-kit'
import { contest, fees, plan, rule, UNIT, wallet } from './kit'
import { pretendStage, SECOND } from './match-stage'

// Matches and runs alone in the same game, with winners who are played again. A run alone needs that for its place, what
// was won in a match does not, and the books are right either way. The rooms program and the machine that plays runs again are
// pretend ones here.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const k = await fairKit('match-fair', { ROOMS_URL: 'http://localhost:3699' }), { get, all } = k
const M = await import('../src/lib/server/matches'), stops = await import('../src/lib/server/stops')
const stage = pretendStage(k, M)
const B = await import('../src/lib/server/backups'), { comparePass } = await import('../src/lib/server/reconcile')
const MINUTE = 60_000
const both = (c: Partial<Contest> = {}): Contest => contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 3, counts: ['alone', 'versus'], ...c })
const paying = (c: Contest[], more: Partial<Economy['treasury']> = {}): Economy['treasury'] => plan({ fees: fees({ prizes: 100 }), shop: { prizes: 100, events: 0, burn: 0 }, contests: c, ...more })
const awake = { played: { acts: 40, minutes: 1, of: 1 } }, asleep = { played: { acts: 0, minutes: 0, of: 1 } }
const from = (n: number) => `40.0.0.${n}`
const prize = (id: string) => get<{ state: string; runs: string; reasons: string }>('SELECT state, runs, reasons FROM fair_prizes WHERE reward_id = ?', id)!
const paid = (id: string, round: string) => k.rewards(id).filter((r) => r.round.includes(round))
const doubts = (id: string) => k.view.fairView().doubts.filter((d) => d.game.id === id)
const worker = async (id: string, times = 1) => { for (let i = 0; i < times; i++) { await M.watchMatches(); await k.work(id) } }

afterEach(() => { resetMachine(); vi.restoreAllMocks(); for (const id of stops.STOPS) stops.go(id); stage.reset() })

/** A game with so many people who hold the coin, and rounds that have begun. */
async function world(people: number, treasury: Economy['treasury'], more: Partial<Economy> = {}) {
  k.on()
  const ws = Array.from({ length: people }, wallet), g = await k.game({ ...more, treasury }, { buyers: ws })
  await k.syncGame(g.id); await k.claimGameFees(g.id, { force: true })
  k.rounds.openRounds(g.id)
  return { ...g, ws, seat: (i: number) => ({ w: ws[i]!, from: from(i) }) }
}
const toEnd = (id: string) => { const r = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND status = 'running' AND kind <> 'match' ORDER BY ends_at LIMIT 1`, id)!; k.pass(Math.max(0, r.ends_at + 11 * SECOND - Date.now())) }

describe('one contest for runs alone and for matches', () => {
  test('the winner of the matches needs no replay, the honest one alone is paid after it, and the one who made his score up has no place', async () => {
    const g = await world(4, paying([both({ winners: 4 })])), [honest, liar, strong, weak] = g.ws as [string, string, string, string]
    const a = await k.open(g.id, honest), b = await k.open(g.id, liar)
    await a.run({ score: 300 }); await a.send()
    await b.run({ score: 9000, tape: { score: 90 } }); await b.send()
    const m = await stage.begin(g.id, [g.seat(2), g.seat(3)]); await m.end([null, 40], { seats: [{ score: 70, ...awake }, { score: 20, ...awake }] })
    expect(m.got(0)).toMatchObject({ won: true, place: 1 })
    // Nothing of a match is ever kept to be played again.
    expect(all('SELECT DISTINCT f.wallet FROM fair_runs f WHERE f.game_id = ? ORDER BY 1', g.id).map((r) => r.wallet)).toEqual([honest, liar].toSorted())
    expect(get('SELECT COUNT(*) n FROM fair_visits WHERE game_id = ? AND wallet IN (?, ?)', g.id, strong, weak)).toEqual({ n: 0 })
    toEnd(g.id); await k.rounds.finishRounds(g.id); await k.treasury.payPending()
    // Before anything was played again nobody has a place, because it is one contest for all of them.
    expect(k.rewards(g.id)).toEqual([])
    await worker(g.id)
    const by = Object.fromEntries(paid(g.id, '-c-ten').map((r) => [r.wallet, r]))
    expect([by[honest]!.status, by[liar], by[strong]!.status, by[weak]!.status]).toEqual(['paid', undefined, 'paid', 'paid'])
    expect([prize(by[honest]!.id).state, prize(by[strong]!.id)]).toEqual(['ok', { state: 'ok', runs: '[]', reasons: expect.any(String) }])
    await k.walletFits(g.id)
    // The owner can pay the fourth one later, for a run alone that has a list of its own.
    const [d] = doubts(g.id), had = await k.chain().coinBalance(liar, k.row(g.id).mint!)
    expect(d).toMatchObject({ wallet: liar, score: 9000, reasons: ['Run 1 ends with another score than the one that was sent in.'] })
    await k.view.fairOrder({ do: 'pay', id: d!.id }, 'owner'); await worker(g.id, 2)
    expect(Number(((await k.chain().coinBalance(liar, k.row(g.id).mint!)) - had) / UNIT)).toBeGreaterThan(d!.coins * 0.9); await k.walletFits(g.id)
  })

  test('whoever won both ways gets one payment, and for a run alone that is not his he keeps the one of the match', async () => {
    for (const lies of [false, true]) {
      const g = await world(3, paying([both({ winners: 4 })])), [ann, bob] = g.ws as [string, string]
      const m = await stage.begin(g.id, [g.seat(0), g.seat(1), g.seat(2)]); await m.end([null, 50, 40], { seats: [{ score: 70, ...awake }, { score: 20, ...awake }, { score: 10, ...awake }] })
      const p = await k.open(g.id, ann), r = await p.run({ score: 300, ...(lies && { tape: { score: 30 } }) }); await p.send()
      toEnd(g.id); await worker(g.id)
      const mine = paid(g.id, '-c-ten').filter((x) => x.wallet === ann)
      expect(mine.map((x) => x.status)).toEqual(['paid']); expect(JSON.parse(prize(mine[0]!.id).runs)).toEqual(lies ? [] : [r.runId])
      expect(paid(g.id, '-c-ten').filter((x) => x.wallet === bob).map((x) => x.status)).toEqual(['paid'])
      expect(doubts(g.id).map((d) => d.wallet)).toEqual(lies ? [ann] : [])
      await k.walletFits(g.id)
    }
  })

  test('players beaten: nothing to play again, and an idle seat has beaten nobody', async () => {
    const g = await world(5, paying([both({ measure: 'beaten', counts: ['versus'] })]))
    const m = await stage.begin(g.id, [g.seat(0), g.seat(1), g.seat(2), g.seat(3), g.seat(4)]); await m.end([null, 40, 50, 30, 60], { seats: [asleep, awake, awake, awake, awake] })
    toEnd(g.id); await k.rounds.finishRounds(g.id); await k.treasury.payPending()
    expect(paid(g.id, '-c-ten').map((r) => [r.wallet, r.status])).toEqual([[g.ws[4], 'paid'], [g.ws[2], 'paid'], [g.ws[1], 'paid']])
    await k.walletFits(g.id)
  })

  test('with "20 times what you hold", a match counts from its beginning like a run alone', async () => {
    const got: bigint[] = []
    for (const holdCap of [false, true]) {
      const g = await world(3, paying([contest({ holdCap, winners: 1, share: 20, counts: ['versus'] })])), [ann] = g.ws as [string]
      // Ann has next to nothing while she plays, and buys afterwards.
      const has = await k.chain().coinBalance(ann, k.row(g.id).mint!); await k.trade(g.id, ann, 'sell', has - 10_001n * UNIT); await k.syncGame(g.id)
      const m = await stage.begin(g.id, [g.seat(0), g.seat(1)]); expect(m.worth(0)).toMatchObject({ counts: 'all' }); await m.end([null, 40], { seats: [{ score: 70, ...awake }, { score: 20, ...awake }] })
      await k.trade(g.id, ann, 'buy', 3_000_000_000n); await k.syncGame(g.id)
      toEnd(g.id); await k.rounds.finishRounds(g.id); await k.treasury.payPending()
      const [r] = k.rewards(g.id)
      expect(r).toMatchObject({ wallet: ann, status: 'paid' }); got.push(BigInt(r!.coin)); await k.walletFits(g.id)
    }
    expect(got[0]).toBeGreaterThan(20n * 10_001n * UNIT); expect(got[1]).toBeLessThanOrEqual(20n * 10_001n * UNIT); expect(got[1]).toBeGreaterThan(0n)
  })
})

test('coins from rules: those of a match wait for nothing, those of a run alone for the replay, and both come with one payment', async () => {
  const end = rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins: 20_000 }], limit: { times: 5, per: 'day' } })
  const g = await world(2, paying([], { rulePay: { share: 10, minHold: 0, hours: 1 } }), { rules: [end] }), [ann, bob] = g.ws as [string, string]
  const m = await stage.begin(g.id, [g.seat(0), g.seat(1)]); await m.end([null, 40], { seats: [awake, asleep] })
  const p = await k.open(g.id, ann); await p.run({ score: 5, seconds: 40 }); await p.send()
  k.pass(61 * MINUTE); k.rounds.openRounds(g.id); await worker(g.id, 2)
  // Bob did nothing in it, so the rule did not come true for him.
  expect(k.rewards(g.id).map((r) => [r.wallet, BigInt(r.coin) / UNIT, r.status])).toEqual([[ann, 40_000n, 'paid']]); expect(bob).toBeTruthy()
  await k.walletFits(g.id)
})

test('FAIR_PLAY and matches do not know of each other: with payouts stopped both wait, and afterwards both are paid', async () => {
  const g = await world(3, paying([both()], { matchPrize: { share: 5, minHold: 10_000 } })), [ann] = g.ws as [string]
  const p = await k.open(g.id, ann); await p.run({ score: 300 }); await p.send()
  const m = await stage.begin(g.id, [g.seat(1), g.seat(2)]), { prize: told } = m.worth(0); expect(told).toBeGreaterThan(0)
  stops.stop('payouts', 'the test')
  await m.end([null, 40], { seats: [{ score: 70, ...awake }, { score: 20, ...awake }] }); toEnd(g.id); await worker(g.id, 2)
  expect(k.rewards(g.id).filter((r) => r.status === 'paid')).toEqual([])
  stops.go('payouts'); await worker(g.id, 2)
  expect(k.rewards(g.id).map((r) => r.status)).toEqual(k.rewards(g.id).map(() => 'paid')); expect(m.got(0)).toMatchObject({ won: true, prize: told, why: null })
  await k.walletFits(g.id)
})

/** The disk is gone, tapes and all, and a copy comes back. The chain and the rooms program go on. */
const PLACE = path.join(k.DATA, 'elsewhere'), CHAIN = ['demo_pools', 'demo_balances', 'demo_txs']
async function disaster() {
  const kept = CHAIN.map((t) => all<Record<string, string | number>>(`SELECT * FROM ${t}`))
  k.db().close(); delete (globalThis as { __plootDb?: DatabaseSync }).__plootDb
  for (const n of readdirSync(k.DATA)) if (n !== 'elsewhere') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! })
  CHAIN.forEach((t, i) => { k.run(`DELETE FROM ${t}`); for (const r of kept[i]!) k.run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r)) })
  expect(stops.payoutsHeld()).toMatch('put back from a copy')
}
const sent = (who: string[]) => all<{ tx: string }>('SELECT tx FROM demo_txs ORDER BY id').map((t) => JSON.parse(t.tx) as { memo: string | null; signed: boolean; others: { wallet: string; coin: string }[] })
  .filter((t) => t.signed && t.memo?.startsWith('reward:') && who.includes(t.others[0]!.wallet)).map((t) => `${t.memo} ${t.others[0]!.wallet} ${t.others[0]!.coin}`)

test.each(['in the middle of the round', 'when only the made-up score is left'])('the disk dies, and the copy was made %s: nobody is paid twice, for a run alone or for a match', { timeout: 60_000 }, async (when) => {
  vi.spyOn(console, 'error').mockImplementation(() => {}); rmSync(PLACE, { recursive: true, force: true })
  const g = await world(4, paying([both({ winners: 4 })], { matchPrize: { share: 5, minHold: 10_000 } })), [honest, liar] = g.ws as [string, string]
  const a = await k.open(g.id, honest), b = await k.open(g.id, liar)
  await a.run({ score: 300 }); await a.send(); await b.run({ score: 9000, tape: { score: 90 } }); await b.send()
  const m = await stage.begin(g.id, [g.seat(2), g.seat(3)]), { prize: told } = m.worth(0); expect(told).toBeGreaterThan(0)
  if (when.startsWith('in')) await B.makeCopy(PLACE, 'hour')
  await m.end([null, 40], { seats: [{ score: 70, ...awake }, { score: 20, ...awake }] })
  toEnd(g.id); await worker(g.id, 2)
  // Two of a match with a prize of its own, and three with a place.
  const before = sent(g.ws); expect(before).toHaveLength(4); expect(before.join()).not.toContain(liar)
  if (!when.startsWith('in')) await B.makeCopy(PLACE, 'hour')
  k.pass(20 * MINUTE); await disaster()
  await worker(g.id); expect(sent(g.ws)).toEqual(before)
  await comparePass()
  for (let i = 0; i < 3; i++) { await worker(g.id, 2); k.pass(61 * MINUTE); k.rounds.openRounds(g.id) }
  expect(sent(g.ws)).toEqual(before)
  // Whoever is on the list of the owner is still there, where the copy knows of him.
  expect(k.rewards(g.id).filter((r) => r.status !== 'paid')).toEqual([])
  expect(doubts(g.id).map((d) => d.wallet)).toEqual(when.startsWith('in') ? [] : [liar])
  expect(all(`SELECT 1 FROM rounds WHERE kind = 'match' AND status <> 'done'`)).toEqual([])
  await k.walletFits(g.id)
})

// After two restores the name of a payment can belong to another player on the chain than in our list (docs/ARCHITECTURE.md, "A round that ended twice").
test.each(['is still owed it', 'was not to be paid'])('the chain has paid the place of somebody who %s to another winner: the place moves on, and what was decided stays with the player', async (was) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const g = await world(4, paying([both({ winners: 4 })])), [honest, liar, third, last] = g.ws as [string, string, string, string]
  for (const [w, r] of [[honest, { score: 300 }], [liar, { score: 9000, tape: { score: 90 } }], [third, { score: 100 }], [last, { score: 50 }]] as const) { const page = await k.open(g.id, w); await page.run(r); await page.send() }
  const cut = vi.spyOn(k.chain(), 'payReward').mockRejectedValue(new Error('no answer, and nothing was sent'))
  toEnd(g.id); await worker(g.id, 2); cut.mockRestore()
  const list = () => k.rewards(g.id).toSorted((x, y) => x.rank - y.rank).map((r) => ({ id: r.id, wallet: r.wallet, rank: r.rank, coin: r.coin, status: r.status, says: prize(r.id).state }))
  type Line = ReturnType<typeof list>[0]; const [first, second, third_] = list() as [Line, Line, Line]
  // The one with the made-up score has no place in it, only a line for the owner.
  expect([first, second, third_].map((r) => [r.wallet, r.status, r.says])).toEqual([honest, third, last].map((w) => [w, 'pending', 'ok']))
  // From a time in which the owner could give a prize back that had its place already.
  if (was === 'was not to be paid') { k.run(`UPDATE rewards SET status = 'back' WHERE id = ?`, first.id); k.run(`UPDATE fair_prizes SET state = 'back' WHERE reward_id = ?`, first.id) }
  await k.chain().payReward(k.games.gameRef(k.row(g.id)), third, BigInt(first.coin), first.id)
  for (let n = 0; n < 3; n++) { k.pass(MINUTE); await worker(g.id, 2) }
  const [status, says] = was === 'was not to be paid' ? ['back', 'back'] : ['paid', 'ok']
  expect(list()).toEqual([{ ...first, wallet: third, status: 'paid' }, { ...second, wallet: honest, status, says }, { ...third_, status: 'paid' }])
  expect(sent([honest, third]).toSorted()).toEqual([`reward:${first.id} ${third} ${first.coin}`, ...(status === 'paid' ? [`reward:${second.id} ${honest} ${second.coin}`] : [])].toSorted()); await k.walletFits(g.id)
  // Nothing of that has touched the line of the other one, and the owner can still pay it.
  const [d] = doubts(g.id); expect(d).toMatchObject({ wallet: liar, score: 9000 })
  await k.view.fairOrder({ do: 'pay', id: d!.id }, 'owner'); await worker(g.id, 2)
  expect(sent([liar])).toHaveLength(1); await k.walletFits(g.id)
})
test('two who share the prize of a match, and the chain has paid them in the other order: each has one payment', async () => {
  const g = await world(3, paying([], { matchPrize: { share: 5, minHold: 10_000 } })), [ann, bob] = g.ws as [string, string]
  const m = await stage.begin(g.id, [g.seat(0), g.seat(1), g.seat(2)]), cut = vi.spyOn(k.chain(), 'payReward').mockRejectedValue(new Error('no answer, and nothing was sent')); vi.spyOn(console, 'error').mockImplementation(() => {})
  await m.end([null, null, 40], { seats: [{ score: 70, ...awake }, { score: 70, ...awake }, { score: 20, ...awake }] }); await worker(g.id); cut.mockRestore()
  const owed = k.rewards(g.id); expect(owed.map((r) => [r.rank, r.status])).toEqual([[1, 'pending'], [1, 'pending']])
  const [one, two] = owed as [(typeof owed)[0], (typeof owed)[0]]; expect([one.wallet, two.wallet].toSorted()).toEqual([ann, bob].toSorted())
  await k.chain().payReward(k.games.gameRef(k.row(g.id)), two.wallet, BigInt(one.coin), one.id)
  for (let i = 0; i < 3; i++) { k.pass(MINUTE); await worker(g.id, 2) }
  expect(sent(g.ws).toSorted()).toEqual([`reward:${one.id} ${two.wallet} ${one.coin}`, `reward:${two.id} ${one.wallet} ${two.coin}`].toSorted())
  expect(k.rewards(g.id).map((r) => [r.id, r.wallet, r.status]).toSorted()).toEqual([[one.id, two.wallet, 'paid'], [two.id, one.wallet, 'paid']].toSorted()); await k.walletFits(g.id)
})

test.each([1, 2])('our copy has %i who won a match, and the chain has paid somebody else: nobody gets it a second time, and they read why', async (many) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const g = await world(3, paying([], { matchPrize: { share: 5, minHold: 10_000 } })), third = g.ws[2]!
  const m = await stage.begin(g.id, [g.seat(0), g.seat(1), g.seat(2)]), prize = BigInt(m.worth(2).prize) * UNIT, cut = vi.spyOn(k.chain(), 'payReward').mockRejectedValue(new Error('no answer, and nothing was sent'))
  await m.end([null, many === 2 ? null : 35, 40], { seats: [{ score: 70, ...awake }, { score: 70, ...awake }, { score: 20, ...awake }] }); await worker(g.id); cut.mockRestore()
  const owed = k.rewards(g.id); expect(owed.map((r) => r.status)).toEqual(Array(many).fill('pending')); expect(prize).toBeGreaterThan(0n)
  await k.chain().payReward(k.games.gameRef(k.row(g.id)), third, prize, owed[0]!.id)
  for (let i = 0; i < 3; i++) { k.pass(MINUTE); await worker(g.id, 2) }
  expect(sent(g.ws)).toEqual([`reward:${owed[0]!.id} ${third} ${prize}`]); expect(k.rewards(g.id).map((r) => [r.wallet, r.status, BigInt(r.coin)])).toEqual([[third, 'paid', prize]])
  for (let i = 0; i < many; i++) expect(m.got(i)).toMatchObject({ won: true, prize: 0, why: 'taken' })
  await k.walletFits(g.id)
})

/** The same numbers every time, so a failure can be looked at again. */
function dice(seed: number) {
  let a = seed * 0x9e3779b9
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return { chance: (p: number) => next() < p, pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!, upTo: (n: number) => Math.floor(next() * n) + 1 }
}
test.each(Array.from({ length: Number(process.env.MATCH_FAIR_SEEDS ?? 4) }, (_, i) => i + 1))('a bad day with liars, sleepers and matches, number %i', { timeout: 120_000 }, async (seed) => {
  const d = dice(seed), end = rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins: 15_000 }], limit: { times: 5, per: 'day' } })
  const g = await world(6, paying([both({ winners: 3 }), both({ id: 'day', name: 'Day', every: 'day', step: undefined, share: 10, winners: 4, measure: 'total' } as Partial<Contest>)], { rulePay: { share: 10, minHold: 0, hours: 1 }, matchPrize: { share: 5, minHold: 10_000 } }), { rules: [end] })
  const pages = new Map<string, Awaited<ReturnType<typeof k.open>>>(), lies = new Set<string>(), slept = new Set<string>(), inMatch = new Set<string>(), log: string[] = []
  const steps = {
    honest: async () => { const w = d.pick(g.ws); await alone(w, false) },
    lies: async () => { const w = d.pick(g.ws.slice(0, 3)); await alone(w, true) },
    match: async () => {
      const who = [0, 1, 2, 3, 4, 5].filter(() => d.chance(0.6))
      if (who.length < 2) return
      const m = await stage.begin(g.id, who.map(g.seat)), best = d.upTo(who.length) - 1, sleeps = who.map(() => d.chance(0.25))
      for (const w of who) pages.delete(g.ws[w]!)
      await m.end(who.map((_, i) => (i === best ? null : 25 + i)), { seats: who.map((_, i) => ({ score: d.upTo(40), ...(sleeps[i] ? asleep : awake) })) })
      m.runs.forEach((r, i) => { inMatch.add(r.runId); if (sleeps[i]) slept.add(r.runId) })
    },
    work: async () => { await worker(g.id) },
    round: async () => { k.rounds.openRounds(g.id); k.pass(d.upTo(11) * MINUTE); await worker(g.id) },
    hour: async () => { k.pass(61 * MINUTE); k.rounds.openRounds(g.id); await worker(g.id) },
    stop: async () => { stops.stop('payouts', 'the test') }, go: async () => { stops.go('payouts') },
    fees: async () => { await k.trade(g.id, d.pick(g.ws), 'buy', 500_000_000n); await k.syncGame(g.id); await k.claimGameFees(g.id, { force: true }) },
  }
  async function alone(w: string, liar: boolean) {
    const p = pages.get(w) ?? await k.open(g.id, w); pages.set(w, p)
    const score = d.upTo(liar ? 900 : 90), r = await p.run({ score, ...(liar && { tape: { score: Math.floor(score / 2) } }) }, { tape: !liar || d.chance(0.7) })
    if (liar) { lies.add(r.runId); pages.delete(w) }
    if (d.chance(0.9)) await p.send()
  }
  k.rounds.openRounds(g.id)
  const often = ['honest', 'honest', 'honest', 'lies', 'lies', 'match', 'match', 'match', 'work', 'round', 'round', 'hour', 'stop', 'go', 'go', 'fees'] as const
  for (let i = 0; i < 60; i++) { const what = d.pick(often); try { await steps[what](); log.push(what) } catch (e) { log.push(`${what}: ${(e as Error).message}`) } }
  stops.go('payouts'); k.pass(25 * 60 * MINUTE); k.rounds.openRounds(g.id); await worker(g.id, 3)
  // So long the worker waits for a tape that never comes.
  k.pass(2 * MINUTE); await worker(g.id, 2)
  const why = () => log.join('\n')
  const fail = log.filter((l) => l.includes(':')); expect(fail, why()).toEqual([])
  // Nobody is paid for a run alone that was made up, and nobody waits.
  let checked = 0, matches = 0
  for (const r of k.rewards(g.id)) {
    const f = prize(r.id), runs = JSON.parse(f.runs) as string[]
    expect(runs.some((x) => inMatch.has(x)), why()).toBe(false)
    expect(r.status, `${r.round}\n${why()}`).toBe('paid'); expect(runs.filter((x) => lies.has(x)), `${r.round}\n${why()}`).toEqual([]); if (runs.length) checked++; else matches++
    // One payment for a wallet and a round.
    expect(k.rewards(g.id).filter((x) => x.round === r.round && x.wallet === r.wallet)).toHaveLength(1)
  }
  expect(checked + matches, why()).toBeGreaterThan(0)
  // Whoever slept has nothing from that match.
  for (const id of slept) {
    expect(get('SELECT accepted FROM runs WHERE id = ?', id), why()).toEqual({ accepted: 0 })
    expect(all(`SELECT 1 FROM rule_hits WHERE ref = ? AND status = 'counted'`, id)).toEqual([]); expect(all('SELECT 1 FROM beats WHERE run_id = ?', id)).toEqual([])
  }
  expect(slept.size).toBeGreaterThan(0)
  await k.walletFits(g.id)
  // The owner pays all that can be paid of the rest. That takes nothing from anybody.
  const had = k.rewards(g.id), lines = doubts(g.id)
  for (const { id } of lines) await k.view.fairOrder({ do: 'pay', id }, 'owner').catch((e: Error) => expect(e.message).toContain('The pot can pay nothing of this right now'))
  await worker(g.id, 3); await k.walletFits(g.id)
  for (const r of had) expect(k.rewards(g.id).find((x) => x.id === r.id)).toEqual(r)
  for (const d of lines) { const r = k.rewards(g.id).find((x) => x.id === `${g.id}-p-${d.id}-1`); if (r) { expect(r).toMatchObject({ wallet: d.wallet, status: 'paid' }); expect(Number(BigInt(r.coin) / UNIT)).toBeLessThanOrEqual(d.coins) } }
})
