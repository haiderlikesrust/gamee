import { describe, expect, test } from 'vitest'
import { KNOWN, settle, type MatchDraft, type MatchFormat } from '../src/lib/match'
import { judge, partsOf, type Known } from '../src/lib/matches'
import type { Receipt } from '../src/lib/rooms'
import { matchWorld, pot, PRIZE } from './match-prize-cases'
import { pretendStage, SECOND } from './match-stage'

// Money in the formats of a creator: who has won when sides play, what each one gets, and what the walls of the database refuse.

const make = (d: MatchDraft): MatchFormat => settle({ id: 'own', name: 'Own', ...d }).format
const DUOS = make({ sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'last' }, people: { least: 2, most: 4 }, fill: 0 }), SQUADS = make(KNOWN.squads)
const COWS = make({ sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'own', id: 'cows', words: 'Most cows in the own barn' }, people: { least: 2, most: 4 }, fill: 0 })
const TDM = make({ ...KNOWN['team-deathmatch'], sides: { as: 'equal', of: 2, count: 2 }, people: { least: 2, most: 4 } }), BEST3 = make({ ...DUOS, rounds: { of: 3, win: 'best', swap: false } })

// ---- The rules alone ---------------------------------------------------------------------------------------------------

type Row = Partial<Receipt['seats'][number]>
const played = { of: 60, moved: 60 } as never
const receipt = (format: MatchFormat, sides: number[], rows: Row[], more: Partial<Receipt> = {}): Receipt => ({
  id: 'm'.repeat(24), game: 'g', version: 1, way: 'versus', as: format.goal.is === 'last' ? 'last' : 'fight', side: 1, met: 'open', length: 120 * SECOND, why: 'last', format,
  seats: sides.map((side, i) => ({ run: `run${i}`.padEnd(24, '0'), seat: i, side, party: null, role: null, in: 0, out: null, away: 0, done: null, score: 0, says: null, ...rows[i] })), ...more,
} as Receipt)
const people = (n: number, more: Record<number, Partial<Known> | null> = {}): (Known | null)[] => Array.from({ length: n }, (_, i) => (more[i] === null ? null : { wallet: `w${i}`, from: `1.${i}`, holds: true, barred: false, ...more[i] }))
const at = (s: number) => ({ done: s * SECOND })
const says = (l: number[]) => ({ says: [...l, ...Array(24 - l.length).fill(0)] })

describe('who has won', () => {
  test('the last side: also the one who fell on the way, never the other side, and each gets his part of the whole', () => {
    const r = receipt(DUOS, [0, 1, 0, 1], [at(50), at(70), {}, at(80)]), j = judge(r, people(4))
    expect(j.won.toSorted()).toEqual([0, 2]); expect(j.places).toEqual([1, 2, 1, 2])
    expect(partsOf(r, j, undefined)).toEqual([500_000, 0, 500_000, 0])
    expect(j.beats.every((b) => r.seats[b.winner]!.side === 0 && r.seats[b.loser]!.side === 1)).toBe(true)
  })
  test('a guest holds out for his side: it wins, he gets nothing, and his part stays in the pot', () => {
    const r = receipt(DUOS, [0, 1, 0, 1], [at(50), at(70), {}, at(80)]), j = judge(r, people(4, { 2: null }))
    expect(j.won).toEqual([0]); expect(partsOf(r, j, undefined)).toEqual([500_000, 0, 0, 0])
  })
  test('whoever left while he stood has not won, and neither has whoever never sat there', () => {
    const r = receipt(DUOS, [0, 1, 0, 1], [{ out: 40 * SECOND }, at(70), {}, at(80)]), j = judge(r, people(4))
    expect(j.won).toEqual([2]); expect(partsOf(r, j, undefined)).toEqual([0, 0, 500_000, 0])
  })
  test('friends on two sides, or one connection on two sides, never beat each other', () => {
    const r = receipt(DUOS, [0, 1], [{ party: 0 }, { party: 0, ...at(60) }])
    expect(judge(r, people(2)).won).toEqual([])
    expect(judge(receipt(DUOS, [0, 1], [{}, at(60)]), people(2, { 1: { from: '1.0' } })).won).toEqual([])
  })
  test('second and third get a part only when as many sides are behind them, and all parts together are never more than the whole', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const sides = Array.from({ length: n * 4 }, (_, i) => i % n), r = receipt(SQUADS, sides, sides.map((s, i) => (s === 0 ? {} : at(100 - s * 10 - Math.floor(i / n))))), j = judge(r, people(n * 4)), p = partsOf(r, j, [60, 30, 10])
      const of = (s: number) => p.filter((_, i) => sides[i] === s).reduce((a, b) => a + b, 0)
      expect(of(0)).toBeCloseTo(600_000, -1); expect(of(1) > 0).toBe(n >= 4); expect(of(2) > 0).toBe(n >= 6)
      expect(p.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1_000_000)
    }
  })
  test('two sides stand when the time is up: they share the first place', () => {
    const f = make({ ...DUOS, sides: { as: 'equal', of: 2, count: 3 }, people: { least: 2, most: 6 } }), r = receipt(f, [0, 1, 2, 0, 1, 2], [{}, {}, at(60), {}, {}, at(70)], { why: 'time' }), j = judge(r, people(6)), p = partsOf(r, j, undefined)
    expect(j.tie).toBe(true); expect(j.won.toSorted()).toEqual([0, 1, 3, 4]); expect(p).toEqual([250_000, 250_000, 0, 250_000, 250_000, 0])
    expect(judge(receipt(make({ ...f, time: { minutes: 3, up: 'nobody' } }), [0, 1, 2, 0, 1, 2], [{}, {}, at(60), {}, {}, at(70)], { why: 'time' }), people(6)).won).toEqual([])
  })
  test('most points: nobody is a witness for his own side, and when the sides say different things nobody has won', () => {
    const agree = receipt(TDM, [0, 1, 0, 1], [says([1, 2, 1, 2]), says([1, 2, 1, 2]), says([1, 2, 1, 2]), says([1, 2, 1, 2])], { why: 'time' })
    expect(judge(agree, people(4)).won.toSorted()).toEqual([0, 2])
    // The winners say nothing, the losers have seen it.
    expect(judge(receipt(TDM, [0, 1, 0, 1], [{}, says([1, 2, 1, 2]), {}, says([1, 2, 1, 2])], { why: 'time' }), people(4)).won.toSorted()).toEqual([0, 2])
    // Only the winners say it.
    expect(judge(receipt(TDM, [0, 1, 0, 1], [says([1, 2, 1, 2]), {}, says([1, 2, 1, 2]), {}], { why: 'time' }), people(4)).won).toEqual([])
    const lie = judge(receipt(TDM, [0, 1, 0, 1], [says([1, 2, 1, 2]), says([2, 1, 2, 1]), says([1, 2, 1, 2]), says([2, 1, 2, 1])], { why: 'time' }), people(4))
    expect(lie.won).toEqual([]); expect(lie.why).toBe('differ')
    // Everybody is kind to the others.
    expect(judge(receipt(TDM, [0, 1, 0, 1], [says([2, 1, 2, 1]), says([1, 2, 1, 2]), says([2, 1, 2, 1]), says([1, 2, 1, 2])], { why: 'time' }), people(4)).won.length).toBeLessThanOrEqual(2)
  })
  test('a goal of its own without proof: all screens agree, and still nobody has beaten anybody. The same match with a goal of ours has a winner', () => {
    const row = says([1, 2, 1, 2]), four = [row, row, row, row], own = judge(receipt(COWS, [0, 1, 0, 1], four, { why: 'time' }), people(4))
    expect(own).toMatchObject({ won: [], beats: [], why: null }); expect(partsOf(receipt(COWS, [0, 1, 0, 1], four, { why: 'time' }), own, [60, 40])).toEqual([0, 0, 0, 0])
    expect(judge(receipt({ ...COWS, goal: { is: 'most', of: 'points' } }, [0, 1, 0, 1], four, { why: 'time' }), people(4)).won.toSorted()).toEqual([0, 2])
  })
  test('rounds: the site counts them again, and whoever has left has lost', () => {
    const round = (n: number, outs: (number | null)[]) => ({ from: n * 40 * SECOND, to: (n * 40 + 34) * SECOND, time: false, outs: outs.map((o) => (o === null ? null : (n * 40 + o) * SECOND)) })
    const r = receipt(BEST3, [0, 1, 0, 1], [at(110), {}, at(112), {}], { rounds: [round(0, [null, 20, 10, 30]), round(1, [20, null, 30, 10]), round(2, [30, null, 32, null])] })
    expect(judge(r, people(4)).won.toSorted()).toEqual([1, 3])
    expect(judge({ ...r, rounds: r.rounds!.slice(0, 1), seats: r.seats.map((s, i) => (i % 2 ? s : { ...s, done: null, out: 60 * SECOND })) } as Receipt, people(4)).won.toSorted()).toEqual([1, 3])
    expect(judge({ ...r, rounds: [] } as Receipt, people(4)).won).toEqual([])
  })
  test('somebody who cannot be beaten: when enough others say so nobody has won, and whoever says it gains nothing', () => {
    const sides = [0, 1, 2, 3, 4], f = make({ ...KNOWN.solo }), r = receipt(f, sides, [says([1, 1, 1, 1, 1]), ...[90, 80, 70, 60].map((s) => ({ ...at(s), ...says([0, 1, 1, 1, 1]) }))]), j = judge(r, people(5))
    expect(j.won).toEqual([]); expect(j.why).toBe('differ'); expect(j.doubted).toEqual([0])
    expect(judge(receipt(DUOS, [0, 1, 0, 1], [{}, { ...at(70), ...says([0, 1, 0, 1]) }, {}, { ...at(80), ...says([0, 1, 0, 1]) }]), people(4)).won.toSorted()).toEqual([0, 2])
  })
  void played
})

// ---- The real books -------------------------------------------------------------------------------------------------------

const k = await matchWorld('match-sides', pretendStage), { world, begin, worker, rewards, round, get, all, run } = k

describe('the prize', () => {
  test('of duo vs duo: half for each of the two, what each was told before, never more than was set aside', async () => {
    const g = await world(4), m = await begin(g.id, g.seats(0, 1, 2, 3), { format: DUOS, sides: [0, 1, 0, 1], parties: [0, 1, 0, 1] }), told = [0, 1, 2, 3].map((i) => m.worth(i).prize), aside = round(m.id)!
    expect(told.every((n) => n > 0)).toBe(true)
    await m.end([40, 60, null, 70]); await worker(g.id)
    const got = rewards(g.id); expect(got.map((r) => r.wallet).toSorted()).toEqual([g.ws[0], g.ws[2]].toSorted())
    for (const r of got) expect(Math.abs(Number(BigInt(r.coin) / 1_000_000n) - told[0]!)).toBeLessThanOrEqual(1)
    expect(BigInt(round(m.id)!.took_quote)).toBeLessThanOrEqual(BigInt(aside.quote))
    expect([m.got(0), m.got(1), m.got(2)].map((x) => [x.won, x.place, x.prize > 0])).toEqual([[true, 1, true], [false, 2, false], [true, 1, true]])
    expect(get<{ format: string }>('SELECT format FROM matches WHERE id = ?', m.id)!.format).toContain('"equal"')
    await k.balanced(g.id); await k.walletFits(g.id)
  })
  test('split over places: first, second and third side, and the creator can change it only for the next match', async () => {
    const g = await world(12, pot({ matchPrize: { ...PRIZE, places: [60, 30, 10] } })), sides = [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5], f = make({ ...KNOWN.duos, people: { least: 2, most: 12 } })
    const m = await begin(g.id, g.seats(...sides.map((_, i) => i)), { format: f, sides }), aside = round(m.id)!
    await m.end([null, 90, 80, 70, 60, 50, 45, 88, 78, 68, 58, 48]); await worker(g.id)
    const paid = new Map(rewards(g.id).map((r) => [g.ws.indexOf(r.wallet), Number(BigInt(r.coin) / 1_000_000n)]))
    expect([...paid.keys()].toSorted((a, b) => a - b)).toEqual([0, 1, 2, 6, 7, 8])
    expect(paid.get(1)! / paid.get(0)!).toBeCloseTo(0.5, 1); expect(paid.get(2)! / paid.get(0)!).toBeCloseTo(1 / 6, 1)
    expect(BigInt(round(m.id)!.took_quote)).toBeLessThanOrEqual(BigInt(aside.quote))
    expect(m.got(1)).toMatchObject({ won: false, place: 2, prize: paid.get(1), why: null }); expect(m.got(1).lines[0]).toContain('are in your wallet')
    expect(m.got(3)).toMatchObject({ won: false, place: 4, prize: 0 })
    await k.balanced(g.id); await k.walletFits(g.id)
  })
  test('a squad that only had computers against it, and friends by a link: no prize, nothing set aside', async () => {
    const g = await world(4), a = await begin(g.id, g.seats(0, 1), { format: SQUADS, sides: [0, 0], parties: [0, 0] })
    expect(a.worth(0)).toMatchObject({ prize: 0, why: 'nobody' }); expect(round(a.id)).toBeUndefined()
    await a.end([null, null], { length: 60, why: 'host' }); expect(a.got(0)).toMatchObject({ won: false, prize: 0 })
    const b = await begin(g.id, g.seats(0, 1, 2, 3), { format: DUOS, sides: [0, 1, 0, 1], met: 'link' }); expect(b.worth(0)).toMatchObject({ prize: 0, why: 'link' }); expect(round(b.id)).toBeUndefined()
    await b.end([null, 50, null, 60]); await worker(g.id); expect(rewards(g.id)).toEqual([])
  })
  test('a goal of its own, which nobody has proven: no page promises a prize, nothing is set aside, and winning it brings no coins, no place in "players beaten" and no rule', async () => {
    const { winNow } = await import('../src/lib/server/earn'), { coinRule } = await import('./match-prize-cases')
    const g = await world(4, { ...pot(), rules: [coinRule('win', { on: 'won', first: 1 }, 50)] }), was = k.free(g.id), seats = Array.from({ length: 4 }, () => says([1, 2, 1, 2])), size = { most: 4, side: 2 }, row = () => k.row(g.id)
    const m = await begin(g.id, g.seats(0, 1, 2, 3), { format: COWS, sides: [0, 1, 0, 1] })
    for (const i of [0, 1, 2, 3]) expect(m.worth(i)).toEqual({ counts: 'points', prize: 0, why: 'goal' })
    expect(round(m.id)).toBeUndefined(); expect(k.free(g.id)).toEqual(was)
    await m.end([null, null, null, null], { length: 90, why: 'time', seats }); await worker(g.id)
    expect(m.got(0)).toMatchObject({ won: false, prize: 0, lines: [], why: 'goal' }); expect(rewards(g.id)).toEqual([])
    expect(all('SELECT * FROM beats WHERE game_id = ?', g.id)).toEqual([]); expect(all('SELECT * FROM rule_hits WHERE game_id = ?', g.id)).toEqual([])
    // His points count as always.
    expect(get<{ accepted: number }>('SELECT accepted FROM runs WHERE id = ?', m.runs[0]!.runId)!.accepted).toBe(1)
    expect(winNow(row(), size, Date.now(), [COWS])).toBeNull()
    // Next to it a goal of ours is promised as if the other one were not there, and it pays.
    const ours = winNow(row(), size, Date.now(), [TDM])!; expect(ours.most).toBeGreaterThan(0); expect(winNow(row(), size, Date.now(), [COWS, TDM])).toEqual(ours)
    const next = await begin(g.id, g.seats(0, 1, 2, 3), { format: TDM, sides: [0, 1, 0, 1] }); expect(next.worth(0)).toMatchObject({ counts: 'all', why: null }); expect(next.worth(0).prize).toBeGreaterThan(0)
    await next.end([null, null, null, null], { length: 90, why: 'time', seats }); await worker(g.id)
    expect(rewards(g.id).filter((r) => r.round === `m-${next.id}`).map((r) => r.wallet).toSorted()).toEqual([g.ws[0], g.ws[2]].toSorted())
    expect(all('SELECT DISTINCT rule_id FROM rule_hits WHERE game_id = ?', g.id)).toEqual([{ rule_id: 'win' }])
    await k.balanced(g.id); await k.walletFits(g.id)
  })
  test('nobody has won: everything that was set aside is free again', async () => {
    const g = await world(4), was = k.free(g.id), m = await begin(g.id, g.seats(0, 1, 2, 3), { format: TDM, sides: [0, 1, 0, 1] }); expect(k.free(g.id).quote).toBeLessThan(was.quote)
    await m.end([null, null, null, null], { length: 90, why: 'time', seats: [says([1, 2, 1, 2]), says([2, 1, 2, 1]), says([1, 2, 1, 2]), says([2, 1, 2, 1])] }); await worker(g.id)
    expect(k.free(g.id)).toEqual(was); expect(rewards(g.id)).toEqual([]); expect(m.got(0)).toMatchObject({ won: false, why: 'differ' })
  })
})

describe('the walls', () => {
  const refuses = (fn: () => unknown) => { try { fn(); return 'nothing' } catch (e) { return (e as Error).message } }
  test('a side is known, it stays, friends are on one, a mate is nobody\'s rival, and a prize needs a rival behind him', async () => {
    const g = await world(4), m = await begin(g.id, g.seats(0, 1, 2, 3), { format: DUOS, sides: [0, 1, 0, 1], parties: [0, 1, 0, 1] })
    expect(refuses(() => run('UPDATE seats SET side = 1 WHERE run_id = ?', m.runs[0]!.runId))).toContain('written once')
    expect(refuses(() => run('UPDATE seats SET party = NULL WHERE run_id = ?', m.runs[0]!.runId))).toContain('written once')
    expect(refuses(() => run('UPDATE matches SET format = NULL WHERE id = ?', m.id))).toContain('written once')
    const other = await k.M.enterMatch(k.row(g.id), g.ws[0]!, '20.0.0.0', false)
    expect(refuses(() => run('INSERT INTO seats(run_id, match_id) VALUES(?,?)', other.runId, m.id))).toContain('on which side')
    expect(refuses(() => run(`INSERT INTO seats(run_id, match_id, side, party) VALUES(?,?,1,'0')`, other.runId, m.id))).toContain('one side')
    await m.end([40, 60, null, 70])
    const day = get<{ day: number }>('SELECT day FROM prize_seats WHERE match_id = ?', m.id)!.day
    expect(refuses(() => run('INSERT INTO beats(run_id, game_id, winner, loser, loser_from, day, points) VALUES(?,?,?,?,?,?,1)', m.runs[0]!.runId, g.id, g.ws[0]!, g.ws[2]!, 'x', day))).toContain('nobody was beaten')
    const pay = (w: string) => refuses(() => run(`INSERT INTO rewards(id, game_id, wallet, round, rank, coin, status, created_at) VALUES(?,?,?,?,1,'1','pending',1)`, `x-${w}`, g.id, w, `m-${m.id}`))
    expect(pay(g.ws[1]!)).toContain('did not win')
    // Even when somebody has written down that everybody has won.
    run('UPDATE prize_seats SET won = 1, place = 1 WHERE match_id = ?', m.id); expect(pay(g.ws[1]!)).toContain('did not win')
    expect(all('SELECT * FROM rewards WHERE game_id = ? AND id LIKE ?', g.id, 'x-%')).toEqual([])
  })
})
