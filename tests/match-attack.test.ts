import { describe, expect, test } from 'vitest'
import { UNIT } from './kit'
import { MINUTE, pretendStage, type Who } from './match-stage'
import { matchWorld, pot } from './match-prize-cases'

// The holes that five people found who wanted to break it, see docs/MULTIPLAYER.md. Here: somebody with ten wallets who
// wants the pot, and a creator who changes everything while people play.

const k = await matchWorld('match-attack', pretendStage), { all, begin, world, worker, rewards, free, round } = k, play = await import('../src/lib/server/play')
const paid = (id: string) => rewards(id).filter((r) => r.round.startsWith('m-')).map((r) => [r.wallet, Number(BigInt(r.coin) / UNIT)] as const)
/** What the screen of somebody says: seat 0 first, then 1, and so on. */
const says = (...places: number[]) => Array.from({ length: 8 }, (_, i) => places[i] ?? 0)

describe('ten wallets that want the pot', () => {
  test('in a race each says that the other one was better: nobody has won, and nothing of the day is used up', async () => {
    const g = await world(8), was = free(g.id)
    for (const n of [2, 5, 8]) {
      const m = await begin(g.id, g.seats(...Array.from({ length: n }, (_, i) => i)), { as: 'race' }); expect(m.worth(0).prize).toBeGreaterThan(0)
      // Everybody else is first, and he himself comes last.
      await m.end(Array(n).fill(50), { why: 'done', seats: Array.from({ length: n }, (_, me) => ({ says: says(...Array.from({ length: n }, (_, i) => (i === me ? n : 1))) })) })
      await worker(g.id)
      expect(paid(g.id)).toEqual([]); for (let i = 0; i < n; i++) expect(m.got(i)).toMatchObject({ won: false, prize: 0 })
    }
    expect(free(g.id)).toEqual(was); expect(all('SELECT * FROM prize_seats WHERE game_id = ?', g.id)).toEqual([]); expect(all('SELECT * FROM beats WHERE game_id = ?', g.id)).toEqual([])
  })
  test('two pairs who are never in it together with the other pair for 30 seconds: still only one has won', async () => {
    const g = await world(4), m = await begin(g.id, g.seats(0, 1, 2, 3), { as: 'fight' }), all4 = says(1, 3, 2, 4)
    // 0 and 1 come late and 2 and 3 are away then, so 0 has beaten 1, and 2 has beaten 3.
    await m.end([null, null, null, null], { length: 80, why: 'host', seats: [{ says: all4, away: 26_000 }, { says: all4 }, { says: all4, away: 26_000 }, { says: all4 }] })
    await worker(g.id); expect(paid(g.id)).toHaveLength(1); expect(m.got(0).won).toBe(true); expect(m.got(2)).toMatchObject({ won: false })
  })
  test('eight fall in the same second and share: whoever shares a win counts as beaten too, so it brings no more than winning one after the other', async () => {
    const g = await world(9, pot(), 30)
    for (let i = 0; i < 2; i++) { const m = await begin(g.id, g.seats(0, 1, 2 + i)); await m.end([60, 60.4, 40]); await worker(g.id); expect(m.got(0)).toMatchObject({ won: true, why: 'tie' }) }
    // 0 has shared two wins. Nobody gets a prize for beating him any more, like for somebody who has lost twice.
    const m = await begin(g.id, g.seats(0, 7)); expect(m.worth(1)).toMatchObject({ prize: 0, why: 'again' }); expect(m.worth(0)).toMatchObject({ prize: 0, why: 'twice' })
    // Sharing once is one time.
    const once = await begin(g.id, g.seats(4, 5, 6)); await once.end([60, 60.4, 40]); await worker(g.id)
    expect((await begin(g.id, g.seats(4, 8))).worth(1).prize).toBeGreaterThan(0)
  })
  test('tickets from before midnight: the same connection does not get its two prizes twice', async () => {
    const g = await world(8, pot(), 30); k.nextDay(23); k.pass(50 * MINUTE)
    const from = (i: number, who = i): Who => ({ w: g.ws[who]!, from: `30.0.0.${i}` })
    // Two prizes in the evening, over 1 and over 2.
    for (const other of [1, 2]) { const m = await begin(g.id, [from(0), from(other)]); await m.end([null, 40]); await worker(g.id) }
    expect(paid(g.id)).toHaveLength(2)
    // Another wallet behind the same connection has sat down before midnight, and its match begins afterwards.
    const late = await begin(g.id, [from(0, 5), from(6)], { then: () => k.nextDay() })
    expect(late.worth(0)).toMatchObject({ prize: 0, why: 'late' }); expect(late.worth(1).prize).toBeGreaterThan(0); await late.end([null, 40]); await worker(g.id)
    // With a ticket of the new day it is a new day.
    expect((await begin(g.id, [from(0), from(7)])).worth(0).prize).toBeGreaterThan(0)
  })
})

describe('a creator who changes everything while they play', () => {
  const now = (id: string, more: object) => k.run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify({ ...k.games.economyOf(k.row(id)), ...more }), id)
  test('asks for more coins in the middle: whoever had enough at the start gets what he was promised', async () => {
    const g = await world(3), m = await begin(g.id, g.seats(0, 1)), { prize } = m.worth(0); expect(prize).toBeGreaterThan(0)
    await m.end([null, 40], { during: () => now(g.id, pot({ matchPrize: { share: 5, minHold: 900_000_000 } })) }); await worker(g.id)
    expect(m.got(0)).toMatchObject({ prize, won: true, why: null }); expect(paid(g.id)).toEqual([[g.ws[0], prize]])
    // The next one is played by the new number.
    expect((await begin(g.id, g.seats(0, 2))).worth(0)).toMatchObject({ prize: 0, why: 'coins' }); await k.walletFits(g.id)
  })
  test('asks for less in the middle: whoever has sold his coins gets nothing all the same', async () => {
    const g = await world(3, pot({ matchPrize: { share: 5, minHold: 1_000_000 } }), 12), m = await begin(g.id, g.seats(0, 1)); expect(m.worth(0).prize).toBeGreaterThan(0)
    await m.end([null, 40], { during: async () => { await k.trade(g.id, g.ws[0]!, 'sell', await k.held(g.ws[0]!, g.id) - 50_000n * UNIT); await k.syncGame(g.id); now(g.id, pot({ matchPrize: { share: 5, minHold: 10_000 } })) } })
    await worker(g.id); expect(m.got(0)).toMatchObject({ prize: 0, won: true, why: 'sold' }); expect(round(m.id)).toMatchObject({ status: 'done', took_quote: '0' })
  })
  test('the creator has asked for another number of coins around the match: he reads the one that counted, before and after', async () => {
    const g = await world(3, pot({ matchPrize: { share: 5, minHold: 900_000_000 } })), many = await begin(g.id, g.seats(0, 1)); expect(many.worth(0)).toMatchObject({ prize: 0, why: 'coins', need: 900_000_000 })
    await many.end([null, 40], { during: () => now(g.id, pot({ matchPrize: { share: 5, minHold: 10_000 } })) }); await worker(g.id); expect(many.got(0)).toMatchObject({ why: 'coins', need: 900_000_000 })
    // And whoever has sold his coins reads how many he would have needed for this one.
    const m = await begin(g.id, g.seats(0, 1)); expect(m.worth(0).prize).toBeGreaterThan(0); expect(m.worth(0)).not.toHaveProperty('need')
    await m.end([null, 40], { during: async () => { await k.trade(g.id, g.ws[0]!, 'sell', await k.held(g.ws[0]!, g.id) - 5_000n * UNIT); await k.syncGame(g.id); now(g.id, pot({ matchPrize: { share: 5, minHold: 50_000 } })) } })
    await worker(g.id); expect(m.got(0)).toMatchObject({ won: true, prize: 0, why: 'sold', need: 10_000 }); expect(paid(g.id)).toEqual([])
  })
})

describe('an honest player who asks why', () => {
  test('the same points as somebody else: he reads that, and not that the screens did not agree', async () => {
    const g = await world(3), m = await begin(g.id, g.seats(0, 1, 2), { as: 'fight' }), same = says(1, 1, 3)
    await m.end([null, null, null], { length: 60, why: 'host', seats: [{ says: same }, { says: same }, { says: same }] }); await worker(g.id)
    expect([0, 1, 2].map((i) => m.got(i).why)).toEqual(['even', 'even', null]); expect(paid(g.id)).toEqual([])
    const d = await begin(g.id, g.seats(0, 1), { as: 'fight' }); await d.end([null, null], { length: 60, why: 'host', seats: [{ says: says(1, 2) }, { says: says(2, 1) }] })
    expect([0, 1].map((i) => d.got(i).why)).toEqual(['differ', 'differ'])
  })
  test('the other one was there for ten seconds only, or the connections were gone: he reads about the 30 seconds, and not that nobody could win', async () => {
    const g = await world(3), one = says(1, 2)
    const m = await begin(g.id, g.seats(0, 1), { as: 'race' }); expect(m.worth(0).prize).toBeGreaterThan(0)
    await m.end([60, null], { length: 61, why: 'done', seats: [{ says: one }, { out: 10_000 }] }); await worker(g.id); expect(m.got(0)).toMatchObject({ won: false, why: 'apart' }); expect(m.got(1).why).toBe('gone')
    const b = await begin(g.id, g.seats(0, 1), { as: 'race' }); await b.end([60, 61], { why: 'done', seats: [{ says: one, away: 20_000 }, { says: one, away: 15_000 }] }); await worker(g.id)
    expect([0, 1].map((i) => b.got(i).why)).toEqual(['apart', 'apart'])
  })
  test('no other screen could say how it ended: both read that, and nobody that he came in second', async () => {
    const g = await world(3), m = await begin(g.id, g.seats(0, 1), { as: 'race' }); await m.end([60, 61], { why: 'done' }); await worker(g.id)
    for (const i of [0, 1]) expect(m.got(i)).toMatchObject({ won: false, place: null, why: 'silent' })
    // One has said that he came in first, and the other one is silent.
    const one = await begin(g.id, g.seats(0, 1), { as: 'race' }); await one.end([60, 61], { why: 'done', seats: [{ says: says(1, 2) }] }); expect(one.got(0)).toMatchObject({ won: false, place: null, why: 'silent' })
    // The screen of the one who has lost is enough.
    const two = await begin(g.id, g.seats(0, 1), { as: 'race' }); await two.end([60, 61], { why: 'done', seats: [{}, { says: says(1, 2) }] }); expect(two.got(0).won).toBe(true)
    // Behind one connection it is not the connection.
    const home = await begin(g.id, [{ w: g.ws[0]!, from: '9.9.9.9' }, { w: g.ws[2]!, from: '9.9.9.9' }], { as: 'race' }); await home.end([60, 61], { why: 'done', seats: [{ says: says(1, 2) }] }); expect(home.got(0).why).toBe('nobody')
  })
  test('presses Leave and plays alone while the others go on: his points up to then count, as he was told', async () => {
    const g = await world(3), m = await begin(g.id, g.seats(0, 1), { as: 'race' })
    await m.end([null, 80], { length: 81, why: 'done', seats: [{ out: 30_000, score: 40 }, { says: says(0, 1) }], during: async () => { const s = await play.startSession(k.row(g.id), g.ws[0]!, '20.0.0.0'); await play.startRun(k.row(g.id), s.sessionId, g.ws[0]!) } })
    expect(m.got(0)).toMatchObject({ won: false, why: 'gone' }); expect(all('SELECT accepted, score FROM runs WHERE id = ?', m.runs[0]!.runId)).toEqual([{ accepted: 1, score: 40 }])
  })
  test('sits down in another match while the first one goes on: from then on he was not in the first one', async () => {
    const g = await world(4), m = await begin(g.id, g.seats(0, 1), { as: 'race' }), mine = says(1, 2)
    await m.end([80, 81], { why: 'done', seats: [{ says: mine }, { says: mine }], during: async () => { await begin(g.id, g.seats(0, 2), { as: 'race' }) } })
    expect(m.got(0)).toMatchObject({ won: false, why: 'other' }); expect(m.got(1).won).toBe(true)
  })
})
