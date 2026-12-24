import { describe, expect, test } from 'vitest'
import { createBench, factsOf } from '../rooms/kit/bench'
import { last } from '../rooms/kit/games'
import { parseGameMessage } from '../src/lib/bridge'
import { NOBODY_LINE, PLAYED } from '../src/lib/fair'
import { judge, type Known } from '../src/lib/matches'
import { AFTER_WHY, readToProgram, type Receipt } from '../src/lib/rooms'
import { coinRule, matchWorld, pot } from './match-prize-cases'
import { pretendStage } from './match-stage'
import { ARENA } from './room-games'
import { table, type Chair } from './room-kit'

// A seat in which nobody did anything earns nothing, like a run alone in which nobody did. The engine counts, the rooms
// program keeps it in the receipt, and the site decides with the same line as for a run alone.

const k = await matchWorld('match-idle', pretendStage), { begin, world, worker, all, get } = k
const awake = { acts: 40, minutes: 1, of: 1 }, asleep = { acts: 0, minutes: 0, of: 1 }

describe('what it brings', () => {
  test('stood till the end and did nothing: no prize, no points, no coins from rules, and he reads why. Nobody else has won for that', async () => {
    const g = await world(3, { ...pot(), rules: [coinRule('end', { on: 'end' }, 100), coinRule('win', { on: 'won', first: 1 }, 100)] })
    const m = await begin(g.id, g.seats(0, 1, 2)); expect(m.worth(2).prize).toBeGreaterThan(0)
    await m.end([40, 50, null], { seats: [{ played: awake }, { played: awake }, { played: asleep }] }); await worker(g.id)
    expect(m.got(2)).toMatchObject({ won: false, prize: 0, why: 'idle', lines: [] }); expect(m.got(1)).toMatchObject({ won: false, place: 2, prize: 0, why: null })
    expect(k.rewards(g.id)).toEqual([]); expect(k.round(m.id)).toMatchObject({ status: 'done', took_quote: '0' })
    expect(get('SELECT accepted, reason FROM runs WHERE id = ?', m.runs[2]!.runId)).toEqual({ accepted: 0, reason: AFTER_WHY.idle })
    expect(get('SELECT ms FROM seats WHERE run_id = ?', m.runs[2]!.runId)).toEqual({ ms: 0 })
    // The others were in it, so their match counts, and beating somebody who slept is no crime.
    expect(all(`SELECT wallet FROM rule_hits WHERE game_id = ? AND rule_id = 'end' AND status = 'counted' ORDER BY 1`, g.id).map((r) => r.wallet)).toEqual([g.ws[0]!, g.ws[1]!].toSorted())
    expect(all('SELECT winner FROM beats WHERE game_id = ?', g.id)).toEqual([{ winner: g.ws[1] }])
    await k.walletFits(g.id)
  })
  test('the same match with somebody awake pays him, and so does one from a page that says nothing about it', async () => {
    for (const played of [awake, undefined]) {
      const g = await world(3, pot()), m = await begin(g.id, g.seats(0, 1, 2)), { prize } = m.worth(2)
      await m.end([40, 50, null], { seats: [{}, { played: asleep }, { ...(played && { played }) }] }); await worker(g.id)
      expect(m.got(2)).toMatchObject({ won: true, prize, why: null }); expect(m.got(1)).toMatchObject({ won: false, why: 'idle' })
    }
  })
  test('the words say what the check asks for, the same as after a run alone', () => {
    const ask = `at least ${PLAYED.acts} times, and at least once every ${PLAYED.everyMinutes} minutes.`
    expect(AFTER_WHY.idle).toContain(ask); expect(NOBODY_LINE).toContain(ask)
  })
})

describe('who has won', () => {
  const known = [0, 1, 2].map((i): Known => ({ wallet: `w${i}`, from: `1.${i}`, holds: true, barred: false }))
  const receipt = (as: 'race' | 'last', played: (object | undefined)[], done: (number | null)[]): Receipt => ({
    id: 'm'.repeat(24), game: 'g', version: 1, way: 'versus', as, side: 1, met: 'open', length: 60_000, why: as === 'last' ? 'last' : 'done',
    seats: done.map((d, i) => ({ run: `run${i}`.padEnd(24, '0'), seat: i, side: i, in: 0, out: null, away: 0, done: d, score: 5, says: as === 'last' ? null : [1, 2, 3, 0, 0, 0, 0, 0], ...(played[i] && { played: played[i] }) })) as Receipt['seats'],
  })
  test('in a race the first one who slept has beaten nobody, and whoever came behind him is not the winner', () => {
    expect(judge(receipt('race', [awake, awake, awake], [30_000, 40_000, 50_000]), known).won).toEqual([0])
    const j = judge(receipt('race', [asleep, awake, awake], [30_000, 40_000, 50_000]), known)
    expect(j.won).toEqual([]); expect(j.beats).toEqual([{ winner: 1, loser: 2 }])
  })
  test('in a "last" the same', () => {
    expect(judge(receipt('last', [awake, awake, awake], [null, 40_000, 50_000]), known).won).toEqual([0])
    const j = judge(receipt('last', [asleep, awake, awake], [null, 40_000, 50_000]), known)
    expect(j.won).toEqual([]); expect(j.beats).toEqual([{ winner: 2, loser: 1 }])
  })
})

describe('on its way', () => {
  test('the game says it, the page and the program read it, and what is strange counts as not playing', () => {
    expect(parseGameMessage({ t: 'score', score: 5, played: awake })).toEqual({ t: 'score', score: 5, played: awake })
    expect(parseGameMessage({ t: 'score', score: 5 })).toEqual({ t: 'score', score: 5 })
    for (const strange of [{}, { acts: -1, minutes: 'x', of: 0 }, { acts: 1e9, minutes: 9, of: 1.5 }]) expect(parseGameMessage({ t: 'score', score: 5, played: strange })).toEqual({ t: 'score', score: 5, played: { acts: 0, minutes: 0, of: 1 } })
    expect(parseGameMessage({ t: 'score', score: 5, played: { acts: 7, minutes: 9, of: 2 } })).toMatchObject({ played: { acts: 7, minutes: 2, of: 2 } })
    expect(readToProgram(JSON.stringify({ t: 'result', match: 1, score: 5, says: null, played: awake }))).toEqual({ t: 'result', match: 1, score: 5, says: null, played: awake })
    expect(readToProgram(JSON.stringify({ t: 'score', score: 5, played: { acts: -1, minutes: 0, of: 1 } }))).toBeNull()
  })
  test('the newest word stands in the receipt, and a page that was loaded again adds to what was there', () => {
    const b = createBench({ seed: 5, wire: { ping: 40 } }), facts = factsOf('last', { minutes: 0, side: 1 }), ps = [0, 1, 2].map(() => b.join({ kind: 'last', facts, game: last({ aims: false }) }))
    expect(b.time.until(() => ps.every((p) => p.room?.phase === 'match'), 20_000)).toBe(true)
    const id = ps[0]!.asks[0]!.match, say = (i: number, acts: number, minutes: number, of: number) => { ps[i]!.say({ t: 'score', score: 1, played: { acts, minutes, of } }); b.time.run(200) }
    say(0, 3, 1, 1); say(0, 90, 2, 2)
    say(1, 50, 2, 2); say(1, 0, 0, 1); say(1, 4, 1, 1); say(1, 9, 1, 3)
    for (const p of ps.slice(1)) { p.hands.send('fell'); p.hands.done() }
    b.time.run(5000)
    expect(ps.map((p) => b.receipt(id).seats.find((s) => s.seat === p.seat)!.played)).toEqual([{ acts: 90, minutes: 2, of: 2 }, { acts: 59, minutes: 3, of: 5 }, undefined])
  })
  test('the real engine: one presses keys, one looks on, one is out early and watches', async () => {
    const t = await table(ARENA, { seed: 40, kind: 'last', minutes: 1, bots: false, wire: { ping: 50 } }), [a, b, c] = await t.match(3, { bot: false }) as [Chair, Chair, Chair]
    const press = (x: Chair, code: string) => { x.page!.win.dispatchEvent({ type: 'keydown', code, key: code, isTrusted: true }); x.page!.win.dispatchEvent({ type: 'keyup', code, key: code, isTrusted: true }) }
    // Somebody who is out has played well enough until then, however long he watches. What he presses while he watches does not count.
    for (const x of ['KeyW', 'KeyA', 'KeyW', 'KeyD']) { press(a, x); press(c, x); await t.run(500) }
    c.ctx.player!.hurt(1000); await t.run(300); const id = a.asks[0]!.match
    for (let i = 0; i < 8; i++) { press(c, 'KeyW'); await t.run(300) }
    await t.run(5000); b.ctx.player!.hurt(1000)
    expect(await t.until(() => a.overs.length === 1, 10_000)).toBe(true); await t.run(4000)
    const of = (x: Chair) => t.bench.ask(id)!.receipt!.seats.find((s) => s.seat === x.seat)!
    expect([a, b, c].map((x) => of(x).played)).toEqual([{ acts: 4, minutes: 1, of: 1 }, { acts: 0, minutes: 0, of: 1 }, { acts: 4, minutes: 1, of: 1 }])
    expect(t.errors()).toEqual([]); t.close()
  }, 60_000)
})
