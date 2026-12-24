import { describe, expect, test, vi } from 'vitest'
import { contest, DAY, fees, HOUR, plan, rule, UNIT, wallet } from './kit'
import { ROOMS, ROOMS_URL } from './match-real'
import { freshAddress, MINUTE, pretendStage, SECOND } from './match-stage'
import { coinRule, matchWorld, pot, PRIZE } from './match-prize-cases'
import type { Contest } from '../src/lib/types'

// Around a match: two programs work on it at once, the site is started again in the middle, the owner stops payouts or
// matches, teams and sides share, and what is left of it a month later.

const k = await matchWorld('match-after', pretendStage, { ROOMS_URL }), { all, get, begin, world, worker, M, round, rewards, free, held, stops, rounds, treasury, stage } = k
const play = await import('../src/lib/server/play')
const paid = (id: string) => rewards(id).filter((r) => r.round.startsWith('m-')).map((r) => [r.wallet, Number(BigInt(r.coin) / UNIT), r.status])

/** The same server started a second time: nothing in memory is shared, only the database. */
async function second() {
  vi.resetModules()
  const [m, r, t] = [await import('../src/lib/server/matches'), await import('../src/lib/server/rounds'), await import('../src/lib/server/treasury')]
  m.askWith((stage as ReturnType<typeof pretendStage>).ask)
  expect(m).not.toBe(M)
  return { m, work: async (id: string) => { await m.watchMatches(); await r.finishRounds(id); await t.payPending() } }
}

describe('the website and the worker are two programs', () => {
  test('both begin it, end it and pay it at the same moment: one match, one prize', async () => {
    const other = await second()
    for (let i = 0; i < 6; i++) {
      const g = await world(3), row = k.row(g.id)
      const m = await begin(g.id, g.seats(0, 1, 2), { then: () => Promise.all([M, other.m, M, other.m].map((x) => x.startMatch(row, [...(stage as ReturnType<typeof pretendStage>).program.keys()].at(-1)!))) })
      const { prize } = m.worth(2); expect(prize).toBeGreaterThan(0)
      await m.end([40, 50, null], { ask: false })
      await Promise.all([M.overMatch(row, m.id), other.m.overMatch(row, m.id), other.m.watchMatches(), M.watchMatches()])
      const here = async () => { await rounds.finishRounds(g.id); await treasury.payPending() }
      for (let n = 0; n < 3; n++) await Promise.all([here(), other.work(g.id), other.work(g.id), here()])
      expect(paid(g.id)).toEqual([[g.ws[2], prize, 'paid']])
      expect(all('SELECT * FROM seats WHERE match_id = ?', m.id)).toHaveLength(3); expect(all('SELECT * FROM beats WHERE game_id = ?', g.id)).toHaveLength(3)
      expect(round(m.id)).toMatchObject({ status: 'done', quote: '0' })
      await k.walletFits(g.id)
    }
  })
  test('the site is started again in the middle: the match, its promise and its end are as if nothing had happened', async () => {
    const g = await world(3), m = await begin(g.id, g.seats(0, 1, 2)), was = m.worth(1)
    const after = await second()
    expect(after.m.worthOfMatch(m.id, m.runs[1]!.runId)).toEqual(was)
    await m.end([40, null, 50], { ask: false })
    await after.work(g.id); await after.work(g.id)
    expect(after.m.matchGot(m.id, m.runs[1]!.runId)).toMatchObject({ won: true, prize: was.prize, waits: false, why: null })
    expect(paid(g.id)).toEqual([[g.ws[1], was.prize, 'paid']])
    await k.walletFits(g.id)
  })
})

describe('the owner stops something', () => {
  test('payouts, before the match: the prize is promised as always, he hears that it waits, and gets it afterwards', async () => {
    const g = await world(2); stops.stop('payouts', 'the test')
    const m = await begin(g.id, g.seats(0, 1)), { prize } = m.worth(0); expect(prize).toBeGreaterThan(0)
    const had = await held(g.ws[0]!, g.id)
    await m.end([null, 40]); for (let i = 0; i < 3; i++) { await worker(g.id); k.pass(HOUR) }
    expect(await held(g.ws[0]!, g.id)).toBe(had)
    expect(m.got(0)).toMatchObject({ won: true, waits: false }); expect(m.got(0).lines.join()).toContain('when payouts run again')
    stops.go('payouts'); await worker(g.id); await worker(g.id)
    expect(await held(g.ws[0]!, g.id)).toBe(had + BigInt(prize) * UNIT); expect(m.got(0)).toMatchObject({ prize, why: null })
    await k.walletFits(g.id)
  })
  test('payouts, in the second between buying and sending: nothing leaves until he says go', async () => {
    const g = await world(2), m = await begin(g.id, g.seats(0, 1)), { prize } = m.worth(0), had = await held(g.ws[0]!, g.id)
    await m.end([null, 40]); await rounds.finishRounds(g.id); stops.stop('payouts', 'the test'); await treasury.payPending()
    expect(await held(g.ws[0]!, g.id)).toBe(had)
    stops.go('payouts'); await worker(g.id)
    expect(await held(g.ws[0]!, g.id)).toBe(had + BigInt(prize) * UNIT); await k.walletFits(g.id)
  })
  test('matches, in the middle of one: it brings nothing, its money is free, and runs alone go on', async () => {
    const g = await world(3, { ...pot(), rules: [coinRule('end', { on: 'end' }, 50_000)] }), was = free(g.id), m = await begin(g.id, g.seats(0, 1, 2))
    stops.stop('matches', 'the test'); await m.end([40, 50, null])
    expect(m.got(2)).toMatchObject({ won: false, prize: 0, why: 'rests', lines: [] }); expect(free(g.id)).toEqual(was)
    expect(all('SELECT * FROM runs WHERE game_id = ? AND accepted = 1', g.id)).toEqual([]); expect(all(`SELECT * FROM rule_hits WHERE game_id = ? AND status = 'counted'`, g.id)).toEqual([])
    const next = await begin(g.id, g.seats(0, 1, 2)); expect(next.worth(0)).toMatchObject({ counts: 'none', prize: 0, why: 'rests' }); await next.end([40, 50, null])
    const s = await play.startSession(k.row(g.id), g.ws[0]!, freshAddress()), r = await play.startRun(k.row(g.id), s.sessionId, g.ws[0]!)
    k.pass(MINUTE); expect(await play.endRun(k.row(g.id), s.sessionId, r.runId, { score: 5 })).toMatchObject({ accepted: true })
    stops.go('matches')
    const third = await begin(g.id, g.seats(0, 1, 2)); expect(third.worth(0)).toMatchObject({ counts: 'all', why: null }); expect(third.worth(0).prize).toBeGreaterThan(0)
    await third.end([40, 50, null]); await k.balanced(g.id)
  })
  test('the creator takes the prize away while they play: what was promised is paid', async () => {
    const g = await world(2), m = await begin(g.id, g.seats(0, 1)), { prize } = m.worth(1)
    k.run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify({ ...k.games.economyOf(k.row(g.id)), ...pot({ matchPrize: undefined }) }), g.id)
    await m.end([40, null]); await worker(g.id)
    expect(paid(g.id)).toEqual([[g.ws[1], prize, 'paid']])
    expect((await begin(g.id, g.seats(0, 1))).worth(0)).toMatchObject({ prize: 0, why: null })
  })
})

describe('sides of two in "last"', () => {
  test('each of the winning side gets half of what was promised to a winner, and the half of a guest stays in the pot', async () => {
    const g = await world(4, pot(), 30), full = await begin(g.id, g.seats(0, 1, 2, 3), { side: 2 }), each = full.worth(2).prize
    expect(each).toBeGreaterThan(0); expect(full.worth(3).prize).toBe(each)
    await full.end([40, 50, null, 60]); await worker(g.id)
    expect(paid(g.id).sort()).toEqual([[g.ws[2], each, 'paid'], [g.ws[3], each, 'paid']].sort())
    k.pass(DAY)
    const half = await begin(g.id, [...g.seats(0, 1, 2), { w: null }], { side: 2 }), one = half.worth(2).prize
    await half.end([40, 50, 60, null]); await worker(g.id)
    expect(paid(g.id).slice(2)).toEqual([[g.ws[2], one, 'paid']]); expect(half.got(3)).toMatchObject({ prize: 0, why: 'guest' })
    // The guest's part was never bought.
    expect(BigInt(round(half.id)!.took_quote)).toBeLessThan(BigInt(round(full.id)!.took_quote))
    await k.walletFits(g.id)
  })
})

describe('contests and events with teams', () => {
  const teams = (c: Partial<Contest> = {}) => pot({ matchPrize: undefined, contests: [contest({ id: 'squad', counts: ['team'], share: 20, winners: 4, split: 'even', ...c })] })
  const team = async (id: string, who: { w: string | null; from?: string }[], score: number) => { const m = await begin(id, who, { way: 'team' }); await m.end(who.map(() => null), { length: 60, why: 'host', seats: who.map(() => ({ score })) }); return m }
  const settled = async (id: string) => { k.nextDay(); for (let i = 0; i < 2; i++) await worker(id); return rewards(id).map((r) => [r.wallet, Number(BigInt(r.coin) / UNIT)] as [string, number]) }

  test('a place is a whole team and its people get the same, whoever made the points', async () => {
    const g = await world(4, teams({ split: 'ladder' }), 30); k.publish(g.id, { rooms: ROOMS }); rounds.openRounds(g.id)
    const m = await begin(g.id, g.seats(0, 1), { way: 'team' }); await m.end([null, null], { length: 60, why: 'host', seats: [{ score: 90 }, { score: 10 }] })
    await team(g.id, g.seats(2, 3), 20)
    expect(m.got(0)).toMatchObject({ prize: 0 })
    const got = new Map(await settled(g.id))
    expect(got.get(g.ws[0]!)).toBe(got.get(g.ws[1]!)); expect(got.get(g.ws[2]!)).toBe(got.get(g.ws[3]!))
    // Most for first place: twice as much as the second one.
    expect(got.get(g.ws[0]!)! / got.get(g.ws[2]!)!).toBeCloseTo(2, 2)
    await k.walletFits(g.id)
  })
  test('the part of a guest stays in the pot, so nobody gets more because he brings one', async () => {
    const both = await world(2, teams(), 30); k.publish(both.id, { rooms: ROOMS }); rounds.openRounds(both.id); await team(both.id, both.seats(0, 1), 50)
    const [full] = await settled(both.id)
    const guest = await world(2, teams(), 30); k.publish(guest.id, { rooms: ROOMS }); rounds.openRounds(guest.id); await team(guest.id, [...guest.seats(0), { w: null }], 50)
    const got = await settled(guest.id)
    expect(got).toHaveLength(1); expect(got[0]![1] / full![1]).toBeGreaterThan(0.9); expect(got[0]![1] / full![1]).toBeLessThan(1.1)
    await k.walletFits(guest.id)
  })
  test('ten minutes only for teams: one team alone has beaten nobody, two teams are a contest', async () => {
    const ten = { id: 'squad', every: 'minute', step: 10, share: 5, winners: 4 } as Partial<Contest>
    const paidFor = async (two: boolean) => {
      const g = await world(6, teams(ten), 30); k.publish(g.id, { rooms: ROOMS }); rounds.openRounds(g.id)
      await team(g.id, g.seats(0, 1, 2, 3), 50); if (two) await team(g.id, g.seats(4, 5), 20)
      k.pass(12 * MINUTE); await worker(g.id); await worker(g.id); await k.walletFits(g.id)
      return rewards(g.id).length
    }
    expect(await paidFor(false)).toBe(0); expect(await paidFor(true)).toBeGreaterThanOrEqual(4)
  })
  test('runs alone, teams and matches each have a list, and every one of them gets something', async () => {
    const g = await world(6, pot({ matchPrize: undefined, contests: [contest({ share: 20, winners: 6 })] }), 30)
    k.publish(g.id, { rooms: ROOMS }); k.run(`UPDATE versions SET rooms = 'works' WHERE game_id = ?`, g.id)
    k.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ ...k.games.settingsOf(k.row(g.id)), together: { way: 'both' } }), g.id); rounds.openRounds(g.id)
    // A run alone may last an hour and has a thousand times the points.
    k.played(g.id, g.ws[0]!, 9_000); k.played(g.id, g.ws[1]!, 8_000)
    await team(g.id, g.seats(2, 3), 5)
    const v = await begin(g.id, g.seats(4, 5)); await v.end([40, null], { seats: [{ score: 3 }, { score: 7 }] })
    const got = new Map(await settled(g.id))
    expect([...got.keys()].sort()).toEqual([...g.ws].sort())
    expect(got.get(g.ws[5]!)!).toBeGreaterThan(got.get(g.ws[4]!)!)
    await k.walletFits(g.id)
  })
})

describe('rules', () => {
  test('a moment that means "came in first" pays only whom the receipt says, whatever a game reports', async () => {
    const g = await world(3, { ...pot({ matchPrize: undefined }), rules: [rule({ id: 'top', when: { on: 'moment', key: 'champion', count: 1 } as never, then: [{ do: 'badge', name: 'Champion' }] })] })
    k.publish(g.id, { rooms: ROOMS, moments: [{ key: 'champion', label: 'Champion', place: 1 }] })
    const m = await begin(g.id, g.seats(0, 1, 2))
    await m.end([40, 50, null], { during: async () => { for (const r of m.runs) await play.ruleInRun(k.row(g.id), r.sessionId, r.runId, 'top') } })
    expect(all('SELECT wallet, status FROM rule_hits WHERE game_id = ? ORDER BY id', g.id)).toEqual([{ wallet: g.ws[0], status: 'void' }, { wallet: g.ws[1], status: 'void' }, { wallet: g.ws[2], status: 'counted' }])
    expect(m.got(2).lines).toEqual(['You got the badge Champion.']); expect(m.got(0).lines).toEqual([])
  })
})

describe('what is left afterwards', () => {
  test('nobody ever hears how it ended: after three hours it is closed, and its money was free long before', async () => {
    const g = await world(2), was = free(g.id), m = await begin(g.id, g.seats(0, 1)); stage.down(true)
    k.pass(2 * HOUR + 5 * MINUTE); await worker(g.id); expect(free(g.id)).toEqual(was); expect(m.got(0)).toMatchObject({ waits: true })
    k.pass(HOUR); M.tidyMatches()
    expect(get('SELECT why FROM matches WHERE id = ?', m.id)).toEqual({ why: 'lost' }); expect(m.got(0)).toMatchObject({ waits: false, why: 'broke', prize: 0 })
    // It comes back and still knows: too late, and nothing about it changes.
    stage.down(false); await m.end([null, 40]); await worker(g.id)
    expect(m.got(0)).toMatchObject({ why: 'broke', prize: 0 }); expect(rewards(g.id)).toEqual([]); await k.walletFits(g.id)
  })
  test('a receipt goes after a month, and what everybody had from it stays', async () => {
    const g = await world(2), m = await begin(g.id, g.seats(0, 1)); await m.end([null, 40]); await worker(g.id)
    const was = [m.got(0), m.got(1)]; expect(was[0]!.prize).toBeGreaterThan(0)
    k.pass(29 * DAY); M.tidyMatches(); expect(get<{ receipt: string | null }>('SELECT receipt FROM matches WHERE id = ?', m.id)!.receipt).not.toBeNull()
    k.pass(2 * DAY); M.tidyMatches(); expect(get('SELECT receipt FROM matches WHERE id = ?', m.id)).toEqual({ receipt: null })
    expect([m.got(0), m.got(1)]).toEqual(was)
    await M.overMatch(k.row(g.id), m.id); await worker(g.id); expect(rewards(g.id)).toHaveLength(1)
  })
  test('somebody went in and it never began: what a rule had noted for him is let go', async () => {
    const g = await world(1, { ...pot(), rules: [rule({ id: 'r', when: { on: 'moment', key: 'a', count: 1 } as never, then: [{ do: 'badge', name: 'B' }] })] })
    k.publish(g.id, { moments: [{ key: 'a', label: 'A' }] })
    const e = await M.enterMatch(k.row(g.id), g.ws[0]!, freshAddress(), false)
    k.pass(5 * SECOND); await play.ruleInRun(k.row(g.id), e.session.sessionId, e.runId, 'r')
    k.pass(4 * HOUR); M.tidyMatches()
    expect(all('SELECT status FROM rule_hits WHERE game_id = ?', g.id)).toEqual([{ status: 'void' }])
  })
  test('ten people report the same crash from rooms: no repair is ordered, two from runs alone still do', async () => {
    const g = await world(1), report = (id: string) => play.reportBug(k.row(g.id), id, 'auto', 'TypeError: x is undefined', 'at tick (main.js:10:5)')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (let i = 0; i < 10; i++) report((await M.enterMatch(k.row(g.id), wallet(), freshAddress(), i % 2 === 0)).session.sessionId)
    expect(all('SELECT * FROM bugs WHERE game_id = ?', g.id)).toEqual([]); expect(get('SELECT crashed_sessions n FROM versions WHERE game_id = ?', g.id)).toEqual({ n: 0 })
    report((await play.startSession(k.row(g.id), null, freshAddress())).sessionId); expect(all('SELECT * FROM bugs WHERE game_id = ?', g.id)).toHaveLength(1)
  })
})

test('ten-minute contests and matches share the 20% in 24 hours, whichever comes first, and every promise is kept', async () => {
  const ten = contest({ id: 'ten', name: 'Ten', every: 'minute', step: 10, share: 5, winners: 3 } as Partial<Contest>)
  for (const matchesFirst of [true, false]) {
    const g = await world(8, { treasury: plan({ fees: fees({ prizes: 100 }), contests: [ten], matchPrize: PRIZE }) }, 40), was = k.L.pots(g.id).prizes
    let promised = 0
    const day = k.games.utcDay(Date.now())
    const matches = async () => { for (let i = 0; i < 4; i++) { const m = await begin(g.id, [0, 1, 2, 3].map((x) => ({ w: g.ws[(x + 2 * i) % 8]!, from: `40.0.${i}.${x}` }))), { prize } = m.worth(3); await m.end([40, 41, 42, null]); await worker(g.id); promised += prize; if (prize) expect(m.got(3)).toMatchObject({ prize, why: null }) } }
    const contests = async () => { for (let i = 0; i < 12; i++) { rounds.openRounds(g.id); for (const [n, w] of g.ws.entries()) k.played(g.id, w, 100 + n); k.pass(10 * MINUTE + 15 * SECOND); await worker(g.id) } }
    if (matchesFirst) { await matches(); await contests() } else { await contests(); await matches() }
    expect(k.games.utcDay(Date.now())).toBeLessThanOrEqual(day + DAY)
    const now = k.L.pots(g.id).prizes, left = Number(was.quote - now.quote) / Number(was.quote)
    expect(left).toBeGreaterThan(0.1); expect(left).toBeLessThanOrEqual(0.2 + 1e-9)
    if (matchesFirst) expect(promised).toBeGreaterThan(0)
    await k.walletFits(g.id)
    k.pass(2 * DAY)
  }
})
