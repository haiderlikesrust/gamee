import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { contest, HOUR, UNIT } from './kit'
import { KNOWN, settle } from '../src/lib/match'
import type { Contest } from '../src/lib/types'
import { MINUTE, pretendStage } from './match-stage'
import { coinRule, matchWorld, pot } from './match-prize-cases'

// The disk dies around a match, and an older copy comes back. The rooms program and the chain go on, so the program may tell
// the site a second time how a match ended that it has settled before. Nobody is paid twice for it, neither the prize nor by a rule.

const k = await matchWorld('match-restore', pretendStage), { all, begin, worker, M, round } = k
const B = await import('../src/lib/server/backups'), { comparePass } = await import('../src/lib/server/reconcile'), { payoutsHeld } = await import('../src/lib/server/stops')
const PLACE = path.join(k.DATA, 'elsewhere'), CHAIN = ['demo_pools', 'demo_balances', 'demo_txs']
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); rmSync(PLACE, { recursive: true, force: true }) })

const sent = (kind: RegExp) => all<{ tx: string }>('SELECT tx FROM demo_txs ORDER BY id').map((t) => JSON.parse(t.tx) as { memo: string | null; signed: boolean; others: { wallet: string; coin: string }[] })
  .filter((t) => t.signed && t.memo && kind.test(t.memo)).map((t) => ({ id: t.memo!.slice(7), wallet: t.others[0]!.wallet, coin: Number(BigInt(t.others[0]!.coin) / UNIT) }))
async function disaster() {
  const kept = CHAIN.map((t) => all<Record<string, string | number>>(`SELECT * FROM ${t}`))
  k.db().close()
  delete (globalThis as { __plootDb?: DatabaseSync }).__plootDb
  for (const n of readdirSync(k.DATA)) if (n !== 'elsewhere') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! })
  CHAIN.forEach((t, i) => { k.run(`DELETE FROM ${t}`); for (const r of kept[i]!) k.run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r)) })
  expect(payoutsHeld()).toMatch('put back from a copy')
}
const COINS = 60_000
const hourly = () => ({ ...pot({ rulePay: { share: 20, minHold: 0, hours: 1 } }), rules: [coinRule('end', { on: 'end' }, COINS)] })
const hours = async (id: string, n: number) => { for (let i = 0; i < n; i++) { k.pass(HOUR); await worker(id) } }

describe('the copy was made in the middle of a match', () => {
  test('its prize and what a rule gave were paid already: neither comes again', async () => {
    const g = await k.world(3, hourly(), 30), m = await begin(g.id, g.seats(0, 1, 2)), { prize } = m.worth(2)
    expect(prize).toBeGreaterThan(0)
    await B.makeCopy(PLACE, 'hour')
    await m.end([40, 50, null]); await worker(g.id); await hours(g.id, 1)
    const prizes = sent(/^reward:m-/), rules = sent(/-r-\d{4}/)
    expect(prizes.map((p) => [p.wallet, p.coin])).toEqual([[g.ws[2], prize]])
    expect(rules.map((p) => [p.wallet, p.coin]).sort()).toEqual(g.ws.map((w) => [w, COINS]).sort())
    k.pass(20 * MINUTE)
    await disaster(); await comparePass()
    for (let i = 0; i < 3; i++) await M.overMatch(k.row(g.id), m.id)
    await worker(g.id); await hours(g.id, 3)
    expect(sent(/^reward:m-/)).toEqual(prizes)
    expect(sent(/-r-\d{4}/)).toEqual(rules)
    expect(round(m.id)!.status).toBe('done')
    await k.walletFits(g.id)
    expect(m.got(0).lines).toEqual(['What rules gave you for this match was paid already.'])
  })
  test('what a rule gave was not paid yet: it comes once', async () => {
    const g = await k.world(2, hourly(), 30), had = sent(/-r-\d{4}/).length, m = await begin(g.id, g.seats(0, 1))
    await B.makeCopy(PLACE, 'hour')
    await m.end([40, null]); await worker(g.id)
    k.pass(MINUTE)
    await disaster()
    // Until the books are compared nobody says how it ended, because nobody knows what was paid.
    await M.overMatch(k.row(g.id), m.id)
    expect(m.got(1)).toMatchObject({ waits: true })
    await comparePass(); await worker(g.id); await hours(g.id, 3)
    expect(sent(/-r-\d{4}/).slice(had).map((p) => [p.wallet, p.coin]).sort()).toEqual(g.ws.map((w) => [w, COINS]).sort())
    expect(m.got(1)).toMatchObject({ won: true, waits: false })
    await k.walletFits(g.id)
  })
  test('a run counts in the ten minutes in which it ended, and not in those after the restore as well', async () => {
    const ten = contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 2, counts: ['versus'] } as Partial<Contest>)
    const g = await k.world(4, pot({ contests: [ten], matchPrize: undefined }), 30); k.rounds.openRounds(g.id)
    const m = await begin(g.id, g.seats(0, 1, 2, 3))
    await B.makeCopy(PLACE, 'hour')
    await m.end([40, 50, 60, null]); k.pass(11 * MINUTE); await worker(g.id)
    const paid = sent(/-c-ten-/); expect(paid.length).toBeGreaterThan(0)
    await disaster(); await comparePass()
    for (let i = 0; i < 3; i++) { await worker(g.id); k.pass(10 * MINUTE + 15_000) }
    expect(sent(/-c-ten-/)).toEqual(paid)
    await k.walletFits(g.id)
  })
})

// The chain says who was paid, and not in which place. The wall around prizes asks for a place in a match with a format, so the books
// could not take in what was paid, and no payment of the whole site went out any more.
describe('the copy was made in the middle of a match with a format', () => {
  const DUOS = settle({ id: 'duos', ...KNOWN.duos, people: { least: 2, most: 4 } }).format, FFA = settle({ id: 'ffa', ...KNOWN['free-for-all'], people: { least: 2, most: 4 } }).format
  test.each([['duos', DUOS, [0, 1, 0, 1], undefined], ['places', FFA, [0, 1, 2, 3], [60, 30, 10]]] as const)('%s: what was paid is booked, nobody is paid twice, and payments go on', async (_, format, sides, places) => {
    const g = await k.world(4, pot({ matchPrize: { share: 5, minHold: 10_000, ...(places && { places: [...places] }) } }), 40), had = sent(/^reward:m-/).length, m = await begin(g.id, g.seats(0, 1, 2, 3), { format, sides: [...sides] })
    await B.makeCopy(PLACE, 'hour')
    const said = [...(format === FFA ? [1, 2, 3, 4] : sides.map((s) => s + 1)), ...Array(20).fill(0)]
    await m.end(format === FFA ? [null, null, null, null] : [null, 40, null, 50], { length: 200, why: format === FFA ? 'time' : 'last', seats: sides.map(() => ({ says: said })) }); await worker(g.id)
    const prizes = sent(/^reward:m-/).slice(had); expect(prizes).toHaveLength(2)
    k.pass(20 * MINUTE)
    await disaster(); await comparePass()
    expect(payoutsHeld()).toBeNull()
    for (let i = 0; i < 3; i++) { await M.overMatch(k.row(g.id), m.id); await worker(g.id) }
    expect(sent(/^reward:m-/).slice(had)).toEqual(prizes); expect(round(m.id)!.status).toBe('done')
    expect(k.rewards(g.id).filter((r) => r.round === `m-${m.id}`).map((r) => [r.wallet, r.status]).toSorted()).toEqual(prizes.map((p) => [p.wallet, 'paid']).toSorted())
    await k.walletFits(g.id)
  })
})

describe('the copy was made at another moment', () => {
  test('after the end and before the payment: one prize', async () => {
    const g = await k.world(3, pot(), 30), had = sent(/^reward:m-/).length, m = await begin(g.id, g.seats(0, 1, 2)), { prize } = m.worth(2)
    await m.end([40, 50, null]); await B.makeCopy(PLACE, 'hour'); await worker(g.id)
    await disaster(); await comparePass(); await M.overMatch(k.row(g.id), m.id); await worker(g.id); await hours(g.id, 1)
    expect(sent(/^reward:m-/).slice(had).map((p) => [p.wallet, p.coin])).toEqual([[g.ws[2], prize]])
    await k.walletFits(g.id)
  })
  test('before the match, when they had their tickets: the prize came from the chain and nothing else is won with it', async () => {
    const g = await k.world(2, hourly(), 30), had = sent(/^reward:m-/).length, rules = sent(/-r-\d{4}/).length
    const m = await begin(g.id, g.seats(0, 1), { then: () => B.makeCopy(PLACE, 'hour') }), { prize } = m.worth(1)
    await m.end([40, null]); await worker(g.id); await hours(g.id, 1)
    k.pass(MINUTE); await disaster(); await comparePass()
    for (let i = 0; i < 2; i++) await M.overMatch(k.row(g.id), m.id)
    await worker(g.id); await hours(g.id, 2)
    expect(sent(/^reward:m-/).slice(had).map((p) => [p.wallet, p.coin])).toEqual([[g.ws[1], prize]])
    expect(sent(/-r-\d{4}/)).toHaveLength(rules + 2)
    await k.walletFits(g.id)
  })
  test('long before: nobody knows these runs, and asking about the match brings nothing', async () => {
    const g = await k.world(2, hourly(), 30), had = sent(/^reward:/).length
    await B.makeCopy(PLACE, 'hour')
    const m = await begin(g.id, g.seats(0, 1)); await m.end([40, null], { ask: false })
    await disaster(); await comparePass()
    await M.overMatch(k.row(g.id), m.id); await worker(g.id); await hours(g.id, 2)
    expect(sent(/^reward:/)).toHaveLength(had)
    expect(m.got(1)).toMatchObject({ waits: false, prize: 0, why: 'broke' })
    await k.walletFits(g.id)
  })
  test('a match after the restore has a prize again, as soon as the books are compared', async () => {
    const g = await k.world(2, pot(), 30)
    await B.makeCopy(PLACE, 'hour'); await disaster()
    const early = await begin(g.id, g.seats(0, 1)); expect(early.worth(0)).toMatchObject({ prize: 0, why: 'late' })
    await early.end([40, null]); expect(early.got(1)).toMatchObject({ won: true, prize: 0, why: 'late' })
    await comparePass()
    const m = await begin(g.id, g.seats(0, 1)); expect(m.worth(0).prize).toBeGreaterThan(0)
    await m.end([null, 40]); await worker(g.id)
    expect(m.got(0)).toMatchObject({ prize: m.worth(0).prize, why: null })
  })
})
