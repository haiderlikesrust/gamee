import { describe, expect, test, vi } from 'vitest'
import { createBench, formatFacts } from '../rooms/kit/bench'
import { KNOWN, settle, type MatchFormat } from '../src/lib/match'
import { matchWorld, pot, PRIZE } from './match-prize-cases'
import { pretendStage, SECOND } from './match-stage'

// Places that pay, and people who come into a match that runs. Each was tested alone before.

const k = await matchWorld('cross-places', pretendStage), { world, begin, worker, rewards, round, stage, M } = k
const says = (l: number[]) => ({ says: [...l, ...Array(24 - l.length).fill(0)] })
const FFA: MatchFormat = settle({ id: 'ffa', ...KNOWN['free-for-all'], people: { least: 2, most: 8 } }).format

describe('second place in a free for all', () => {
  /** Four play for all of [60, 30, 10], and only the first `there` of them were there when it began. */
  async function four(there: number) {
    const g = await world(4, pot({ matchPrize: { ...PRIZE, places: [60, 30, 10] } }), 40)
    const m = await begin(g.id, g.seats(0, 1, 2, 3), { format: FFA, sides: [0, 1, 2, 3], quiet: true, then: () => { const x = stage.program.get([...stage.program.keys()].at(-1)!)!; x.m = { ...x.m, runs: x.m.runs.slice(0, there), sides: [0, 1, 2, 3].slice(0, there), parties: [null, null, null, null].slice(0, there) }; return M.startMatch(k.row(g.id), x.m.id) } })
    expect(m.worth(0).prize).toBeGreaterThan(0)
    const all = says([1, 2, 3, 4])
    await m.end([null, null, null, null], { length: 200, why: 'time', seats: [0, 1, 2, 3].map((i) => (i < there ? all : { in: 20 * SECOND, ...all })) })
    await worker(g.id)
    expect(round(m.id)!.status).toBe('done'); await k.balanced(g.id); await k.walletFits(g.id)
    return rewards(g.id).map((r) => g.ws.indexOf(r.wallet)).toSorted()
  }
  // The wall in the database refused the second one, so nobody of this match was ever paid, and no later match of this game either.
  test('only people who came in later are behind the second one: the first one is paid', async () => { expect(await four(2)).toEqual([0]) })
  test('somebody from the start is behind him: both are paid', async () => { expect(await four(3)).toEqual([0, 1]); expect(await four(4)).toEqual([0, 1]) })
})

test('a match whose coins cannot be bought now holds up no other match', async () => {
  const g = await world(4, pot(), 40), a = await begin(g.id, g.seats(0, 1)), b = await begin(g.id, g.seats(2, 3))
  await a.end([40, null]); await b.end([40, null])
  const real = k.chain().buyback, no = vi.spyOn(k.chain(), 'buyback').mockImplementation(async (ref, quote, id) => { const of = k.get<{ round_id: string }>('SELECT round_id FROM moves WHERE id = ?', id)!; if (of.round_id === `m-${a.id}`) throw new Error('no answer'); return real.call(k.chain(), ref, quote, id) })
  await worker(g.id).catch(() => {}); await k.treasury.payPending()
  expect(rewards(g.id).map((r) => [g.ws.indexOf(r.wallet), r.status])).toEqual([[3, 'paid']])
  no.mockRestore(); await worker(g.id)
  expect(rewards(g.id).map((r) => [g.ws.indexOf(r.wallet), r.status]).toSorted()).toEqual([[1, 'paid'], [3, 'paid']])
})

describe('somebody leaves one side and comes back on the other one', () => {
  const TDM: MatchFormat = settle({ id: 'tdm', ...KNOWN['team-deathmatch'], sides: { as: 'equal', of: 2, count: 2 }, people: { least: 2, most: 4 }, fill: 0 }).format
  // The real program lets him: it puts him where fewer people are.
  test('he can', () => {
    const b = createBench({ seed: 21 }), join = (p?: string) => { const x = b.join({ facts: formatFacts([TDM]), ...(p && { p }) }); b.time.run(300); return x }, ps = [join(), join(), join(), join()]
    expect(b.time.until(() => ps.every((p) => p.room?.phase === 'match'), 30_000)).toBe(true); b.time.run(5000)
    const id = ps[0]!.asks[0]!.match, one = ps.filter((p) => ps[0]!.more!.sides![ps[0]!.seats.indexOf(p.seat)] === 1)[0]!, other = ps.filter((p) => ps[0]!.more!.sides![ps[0]!.seats.indexOf(p.seat)] === 0)
    one.leave(); other[0]!.leave(); b.time.run(1000); const back = join(one.p); b.time.run(3000)
    b.lobby.halt(b.time.now()); b.time.run(9000)
    const rows = b.receipt(id).seats; expect(back.seat).toBeGreaterThanOrEqual(0); expect(rows).toHaveLength(5); expect(rows[4]!.side).toBe(0)
  })
  // One wallet on both sides was "beaten by his own side" for the database, so the result of the whole match was refused again and again.
  test('the match ends for everybody, his old side has not beaten him, and the winners are paid', async () => {
    const g = await world(4, pot(), 40), all = says([1, 1, 2, 2, 1])
    const m = await begin(g.id, [...g.seats(0, 1, 2, 3), { w: g.ws[2]!, from: '20.0.0.2' }], { format: TDM, sides: [0, 0, 1, 1, 0], quiet: true, then: () => { const x = stage.program.get([...stage.program.keys()].at(-1)!)!; x.m = { ...x.m, runs: x.m.runs.slice(0, 4), sides: [0, 0, 1, 1], parties: [null, null, null, null] }; return M.startMatch(k.row(g.id), x.m.id) } })
    await m.end([null, null, null, null, null], { length: 200, why: 'host', seats: [all, all, { out: 60 * SECOND }, all, { in: 70 * SECOND, ...all }] })
    await worker(g.id)
    expect(rewards(g.id).map((r) => g.ws.indexOf(r.wallet)).toSorted()).toEqual([0, 1]); expect(m.got(3)).toMatchObject({ waits: false, place: 2 })
    expect(k.all<{ loser: string }>('SELECT loser FROM beats WHERE game_id = ?', g.id).every((b) => b.loser === g.ws[3])).toBe(true)
  })
})

test('friends who are torn apart: the match has its prize all the same, and they have not beaten each other', async () => {
  // The creator has changed the ways to play while three friends were in the room, and now a side takes two.
  const g = await world(4, pot(), 40), DUOS: MatchFormat = settle({ id: 'duos', ...KNOWN.duos, people: { least: 2, most: 4 } }).format
  const m = await begin(g.id, g.seats(0, 1, 2, 3), { format: DUOS, sides: [0, 1, 0, 1], parties: [0, 0, 0, null] })
  expect(m.worth(3).prize).toBeGreaterThan(0)
  await m.end([null, 50, null, 60]); await worker(g.id)
  expect(rewards(g.id).map((r) => g.ws.indexOf(r.wallet)).toSorted()).toEqual([0, 2]); expect(k.all<{ loser: string }>('SELECT loser FROM beats WHERE game_id = ?', g.id).map((b) => g.ws.indexOf(b.loser))).toEqual([3, 3])
})

// While a new release comes up, the worker of the one before still runs. It reads the answer of the program without the format. It used to
// write down winners without a place: the prize was never paid, never free again, and the winners read "on its way" for ever.
test('a match with a format is not ended by the release before: the new one ends it, and the prize is paid', async () => {
  const g = await world(4, pot(), 40), DUOS: MatchFormat = settle({ id: 'duos', ...KNOWN.duos, people: { least: 2, most: 4 } }).format
  const m = await begin(g.id, g.seats(0, 1, 2, 3), { format: DUOS, sides: [0, 1, 0, 1] }), { prize } = m.worth(0); expect(prize).toBeGreaterThan(0)
  await m.end([null, 50, null, 60], { ask: false })
  M.askWith(async (ids) => (await stage.ask(ids))!.map((x) => { if (!x?.receipt) return x; const { format: _, ...receipt } = x.receipt, { format: __, ...rest } = x; return { ...rest, receipt } }))
  await expect(M.overMatch(k.row(g.id), m.id)).rejects.toThrow('this match has a format'); expect(m.got(0)).toMatchObject({ waits: true })
  M.askWith(stage.ask); await worker(g.id)
  expect(rewards(g.id).map((r) => [g.ws.indexOf(r.wallet), Number(BigInt(r.coin) / 1_000_000n), r.status]).toSorted()).toEqual([[0, prize, 'paid'], [2, prize, 'paid']]); await k.walletFits(g.id)
})
