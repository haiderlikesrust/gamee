import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SHORT } from '../src/lib/limits'
import type { Contest, Economy } from '../src/lib/types'
import { contest, fees, HOUR, kit, plan, rule, UNIT, wallet } from './kit'

// Copies are made every hour, and a round lasts ten minutes. So whatever copy comes back, rounds have begun, ended and
// been paid that it knows nothing about. The demo chain stands for the real one: it goes on, and it never forgets.

const k = await kit('hours-restore')
const { all, rounds, treasury, games } = k
const { comparePass } = await import('../src/lib/server/reconcile')
const { payoutsHeld } = await import('../src/lib/server/stops')
const { comingFor } = await import('../src/lib/server/earn')
const { noticed } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')
const creator = await import('../src/lib/server/creator')
const B = await import('../src/lib/server/backups')

const MINUTE = 60_000
const PLACE = path.join(k.DATA, 'elsewhere')
const ten = (c: Partial<Contest> = {}): Contest => contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 2, ...c })
const paying = (contests: Contest[], more: Partial<Economy> = {}): Partial<Economy> => ({ ...more, treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more.treasury }) })

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

interface Sent { memo: string | null; signed: boolean; others: { wallet: string; coin: string }[] }
/** What the chain remembers of prizes: the round, who, and how many coins. */
const sent = () => all<{ tx: string }>('SELECT tx FROM demo_txs ORDER BY id').map((t) => JSON.parse(t.tx) as Sent).filter((t) => t.signed && t.memo?.startsWith('reward:'))
  .map((t) => ({ id: t.memo!.slice('reward:'.length), round: t.memo!.slice('reward:'.length).replace(/-\d+$/, ''), wallet: t.others[0]!.wallet, coin: BigInt(t.others[0]!.coin) }))
const got = (who: string) => sent().filter((s) => s.wallet === who).reduce((n, s) => n + s.coin, 0n)
/** Neither under its own name nor to the same winner of the same round. */
function nobodyTwice() {
  expect(new Set(sent().map((s) => s.id)).size).toBe(sent().length)
  expect(new Set(sent().map((s) => `${s.round} ${s.wallet}`)).size).toBe(sent().length)
}
const TABLES = ['demo_pools', 'demo_balances', 'demo_txs']
/** The disk is gone, and the newest copy comes back. */
async function disaster() {
  const kept = TABLES.map((t) => all<Record<string, string | number>>(`SELECT * FROM ${t}`))
  k.db().close()
  delete (globalThis as { __coinopDb?: DatabaseSync }).__coinopDb
  for (const n of readdirSync(k.DATA)) if (n !== 'elsewhere') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! })
  TABLES.forEach((t, i) => {
    k.run(`DELETE FROM ${t}`)
    for (const r of kept[i]!) k.run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r))
  })
  expect(payoutsHeld()).toMatch('put back from a copy')
}
const work = async (id: string) => { await rounds.finishRounds(id); await treasury.payPending() }
const inPot = (id: string) => k.L.pots(id).prizes.quote
const detail = (id: string) => games.gameDetail(k.row(id))
/** Everything this player is told is on its way, contests and rules. */
const told = (id: string, who: string) => comingFor(k.row(id), who).map((c) => c.text)
/** Ten minutes in which these play, and the seconds until the worker has paid. */
async function tenMinutes(id: string, who: string[]) {
  k.pass(MINUTE)
  who.forEach((w, i) => k.played(id, w, 1000 - i))
  k.pass(9 * MINUTE + 15_000)
  await work(id)
}

test('rounds of ten minutes that ran, ended, began and were paid after the copy: nobody is paid twice, and no prize is shown that is gone', { timeout: 60_000 }, async () => {
  const who = [wallet(), wallet(), wallet(), wallet()]
  const g = await k.game(paying([ten({ share: 2 })]), { buyers: who })
  rounds.openRounds(g.id)
  await tenMinutes(g.id, who)
  expect(sent()).toHaveLength(2)

  // The copy is made in the middle of a round that already has players.
  k.pass(MINUTE)
  who.forEach((w, i) => k.played(g.id, w, 1000 - i))
  k.pass(MINUTE)
  const running = all<{ id: string }>(`SELECT id FROM rounds WHERE status = 'running'`)[0]!.id
  await B.makeCopy(PLACE, 'hour')

  // That round ends and is paid, and three more, with others in front.
  k.pass(8 * MINUTE)
  await work(g.id)
  for (let i = 0; i < 3; i++) await tenMinutes(g.id, who.toReversed())
  expect(sent()).toHaveLength(10)
  expect(sent().filter((s) => s.round === running)).toHaveLength(2)
  // One of these payments was sent, and nobody could write it down any more.
  const before = { sent: sent(), pot: inPot(g.id), results: detail(g.id).results.map((r) => ({ id: r.id, winners: r.winners.map((w) => [w.wallet, w.coin, w.paid]) })) }

  k.pass(20 * MINUTE)
  await disaster()
  // The copy says that this round still has to be paid. Nobody hears of it before the chain was asked.
  rounds.openRounds(g.id)
  expect(detail(g.id)).toMatchObject({ payoutsPaused: true, counting: [] })
  expect(who.map((w) => told(g.id, w))).toEqual([[], [], [], []])
  await work(g.id)
  expect(sent()).toHaveLength(10)

  await comparePass()
  expect(payoutsHeld()).toBeNull()
  await k.walletFits(g.id)
  expect(inPot(g.id)).toBe(before.pot)
  expect(detail(g.id).counting).toEqual([])
  expect(who.map((w) => told(g.id, w))).toEqual([[], [], [], []])
  // The results are the same as before, with every winner, and with the names and the times of rounds the copy never saw.
  expect(detail(g.id).results.map((r) => ({ id: r.id, winners: r.winners.map((w) => [w.wallet, w.coin, w.paid]) }))).toEqual(before.results)
  expect(detail(g.id).results.map((r) => r.name)).toEqual(Array(5).fill('Ten minutes'))
  for (const r of all<{ starts_at: number; ends_at: number }>(`SELECT * FROM rounds WHERE status = 'done'`)) expect(r.ends_at - r.starts_at).toBe(10 * MINUTE)

  for (let i = 0; i < 3; i++) await work(g.id)
  expect(sent()).toEqual(before.sent)
  // And the contest goes on.
  await tenMinutes(g.id, who)
  expect(sent()).toHaveLength(12)
  nobodyTwice()
  await k.walletFits(g.id)
})

test('one winner of a short round had their coins when the disk died, the other one had not: only the second one is paid', { timeout: 60_000 }, async () => {
  const who = [wallet(), wallet(), wallet()]
  const g = await k.game(paying([ten()]), { buyers: who })
  rounds.openRounds(g.id)
  k.pass(MINUTE)
  who.forEach((w, i) => k.played(g.id, w, 1000 - i))
  k.pass(9 * MINUTE + 15_000)
  await rounds.finishRounds(g.id)
  await B.makeCopy(PLACE, 'hour')
  const c = k.chain(), real = c.payReward.bind(c)
  let calls = 0
  vi.spyOn(c, 'payReward').mockImplementation(async (...a) => { if (calls++) throw new Error('the power is gone'); return real(...a) })
  await treasury.payPending()
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const first = sent().filter((s) => who.includes(s.wallet))
  expect(first).toHaveLength(1)

  await disaster()
  await comparePass()
  k.pass(HOUR)
  for (let i = 0; i < 3; i++) await work(g.id)
  const mine = sent().filter((s) => who.includes(s.wallet))
  expect(mine).toHaveLength(2)
  expect(new Set(mine.map((s) => s.wallet)).size).toBe(2)
  nobodyTwice()
  await k.walletFits(g.id)
})

test('what short rounds have paid after the copy still counts for the 24 hours', { timeout: 60_000 }, async () => {
  const who = [wallet(), wallet(), wallet()]
  const g = await k.game(paying([ten({ winners: 1 })]), { buyers: who })
  rounds.openRounds(g.id)
  const full = inPot(g.id)
  await tenMinutes(g.id, who)
  await B.makeCopy(PLACE, 'hour')
  // Until the limit is reached. New money has not come in.
  for (let i = 0; i < 8; i++) await tenMinutes(g.id, who)
  const left = inPot(g.id)
  expect(Number(full - left) / Number(full)).toBeCloseTo(SHORT.aDay / 100, 2)
  await disaster()
  await comparePass()
  expect(inPot(g.id)).toBe(left)
  for (let i = 0; i < 12; i++) await tenMinutes(g.id, who)
  expect(Number(full - inPot(g.id)) / Number(full)).toBeLessThanOrEqual(SHORT.aDay / 100 + 1e-6)
  nobodyTwice()
  await k.walletFits(g.id)
})

test('a contest that was added after the copy is unknown to it, and what it paid counts as that of a short one', { timeout: 60_000 }, async () => {
  const who = [wallet(), wallet(), wallet()]
  const g = await k.game(paying([contest({ share: 5 })]), { buyers: who })
  rounds.openRounds(g.id)
  await B.makeCopy(PLACE, 'hour')
  const full = inPot(g.id)
  creator.updateEconomy(k.row(g.id), g.creator, { ...games.economyOf(k.row(g.id)), ...paying([contest({ share: 5 }), ten({ winners: 1 })]) })
  rounds.openRounds(g.id)
  for (let i = 0; i < 8; i++) await tenMinutes(g.id, who)
  const paid = sent().filter((s) => s.round.startsWith(`${g.id}-c-ten-`)).length
  expect(paid).toBeGreaterThan(2)
  await disaster()
  await comparePass()
  await k.walletFits(g.id)
  const back = detail(g.id).results.filter((r) => r.id.includes('-c-ten-'))
  expect(back).toHaveLength(paid)
  for (const r of back) expect(r.endedAt).toBeLessThanOrEqual(Date.now())
  // The creator adds it again, and it does not get another 20 percent.
  creator.updateEconomy(k.row(g.id), g.creator, { ...games.economyOf(k.row(g.id)), ...paying([contest({ share: 5 }), ten({ winners: 1 })]) })
  rounds.openRounds(g.id)
  for (let i = 0; i < 8; i++) await tenMinutes(g.id, who)
  expect(Number(full - inPot(g.id)) / Number(full)).toBeLessThanOrEqual(SHORT.aDay / 100 + 1e-6)
  nobodyTwice()
  await k.walletFits(g.id)
})

test('coins from rules that wait for the next hour are paid with it, and not once more after a copy comes back that still has them in their old one', { timeout: 60_000 }, async () => {
  const [ann, bob] = [wallet(), wallet()]
  const pays = (coins: number): Partial<Economy> => ({ rules: [rule({ id: `run${coins}`, when: { on: 'end' }, then: [{ do: 'coins', coins }] })], treasury: plan({ fees: fees({ prizes: 100 }), contests: [], rulePay: { share: 20, minHold: 0, hours: 1 } }) })
  const g = await k.game(pays(1), { buyers: [ann, bob] })
  rounds.openRounds(g.id)
  const earn = async (who: string, run: string) => { expect(noticed(k.row(g.id), who, await standingOf(k.row(g.id), who), { on: 'end', run, lasted: MINUTE })).toHaveLength(1) }
  // Half an hour after noon. One coin is far too little to send.
  k.pass(HOUR)
  await work(g.id)
  await earn(ann, 'one')
  await B.makeCopy(PLACE, 'hour')
  k.pass(HOUR)
  await work(g.id)
  expect(got(ann)).toBe(0n)
  expect(told(g.id, ann)).toHaveLength(1)
  // With what comes now it is enough.
  const enough = Math.ceil(0.0012 / k.row(g.id).price_quote)
  creator.updateEconomy(k.row(g.id), g.creator, { ...games.economyOf(k.row(g.id)), ...pays(enough) })
  await earn(ann, 'two')
  k.pass(HOUR)
  await work(g.id)
  const paid = got(ann)
  expect(paid).toBe(BigInt(enough + 1) * UNIT)
  expect(told(g.id, ann)).toEqual([])

  await disaster()
  // The copy still has one coin that is due. She has it already.
  expect(told(g.id, ann)).toEqual([])
  await comparePass()
  expect(told(g.id, ann)).toEqual([])
  expect(detail(g.id).rulePot?.promised ?? 0).toBe(0)
  for (let i = 0; i < 14; i++) { await work(g.id); k.pass(HOUR) }
  expect(got(ann)).toBe(paid)
  nobodyTwice()
  await k.walletFits(g.id)
})
