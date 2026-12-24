import { createHash } from 'node:crypto'
import { afterEach, beforeAll, describe, expect, it, test, vi } from 'vitest'
import { Rng, settle, stir } from '../games/engine/math'
import { SURE } from '../games/engine/sure'
import type { Seal } from '../src/lib/bridge'
import { behind, PROOF, verdict, without, type Row } from '../src/lib/proofs'
import { unpack } from '../src/lib/tape-form'
import { tell } from '../src/lib/tape-tell'
import { fairKit, playAgainHere } from './fair-kit'
import type { Contest, Economy } from '../src/lib/types'
import { contest, fees, plan, wallet } from './kit'

// A run is proved while it is played: seeds, seals, and the numbers that come back.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const SECOND = 1000, MINUTE = 60_000
afterEach(() => { vi.restoreAllMocks() })

describe('SHA-256 in the game', () => {
  const same = async () => {
    vi.resetModules()
    const { sha256 } = await import('../src/lib/sha256')
    for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 50_001]) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 7919 + n) & 255)
      expect(sha256(b)).toBe(createHash('sha256').update(b).digest('hex'))
    }
  }
  it('is the same as ours', same)
  it('also with the mathematics of the engine, which are not those of the browser', async () => { vi.spyOn(Math, 'cbrt').mockImplementation(SURE.cbrt); await same() })
})

describe('numbers that come in the middle of a run', () => {
  const some = (r: Rng) => Array.from({ length: 5 }, () => r.next())
  it('change all chance from there on, also of numbers a game made for itself before', () => {
    settle()
    const a = new Rng(5), b = new Rng(5), early = new Rng(9), untouched = new Rng(9)
    expect(some(a)).toEqual(some(b))
    stir(77)
    const after = some(a)
    expect(after).toEqual(some(b))
    const c = new Rng(5); some(c)
    expect(after).not.toEqual(some(c))
    expect(early.next()).toBe(untouched.next())
  })
  it('are different for different numbers, and depend on all that came before', () => {
    const run = (...v: number[]) => { settle(); const r = new Rng(5); for (const x of v) { stir(x); r.next() } return r.next() }
    expect(run(1, 2)).toBe(run(1, 2))
    expect(new Set([run(1, 2), run(1, 3), run(2, 2), run(0, 2), run(1, 2, 0)]).size).toBe(5)
  })
  it('do nothing to a new run', () => {
    settle(); const one = some(new Rng(3))
    stir(4); settle()
    expect(some(new Rng(3))).toEqual(one)
  })
})

// ---- Times --------------------------------------------------------------------------------

/** Seals of a run of so many seconds, one every 20, that each take \`way\` milliseconds to us. */
const run = (seconds: number, way: (n: number) => number = () => 80): Row[] => {
  const out: Row[] = []
  for (let n = 1; n * 20 < seconds; n++) out.push({ n, t: n * 20_000, steps: n * 1200, why: 'time', at: n * 20_000 + way(n), luck: n })
  out.push({ n: out.length + 1, t: seconds * 1000, steps: seconds * 60, why: 'end', at: seconds * 1000 + way(out.length + 1), luck: null })
  return out
}
describe('the time in a seal', () => {
  it('is the one on the tape, also when a game waits in a loop for time to pass', async () => {
    const { Tape } = await import('../games/engine/tape'), t = new Tape(), seals: Omit<Seal, 'why'>[] = []
    t.begin(5000, { seed: 1, w: 800, h: 600, dpr: 1, touch: false, fingers: 0, focus: true, quality: 2, scale: 1 })
    t.host({ t: 'seed', seed: 77 }); t.seeded(); t.start(77)
    for (let n = 1; n < 3000; n++) {
      t.tick(5000 + n * 16.7); t.stepped(n)
      if (n % 1000 === 500) for (let i = 0; i < 120_000; i++) (t as unknown as { read(): number }).read()
      if (n % 1000 === 500 || t.due) seals.push(t.seal()!)
    }
    const run = tell(t.cut(9)!).runs[0]!
    expect(seals).toHaveLength(3)
    expect(run.seals.map((r) => Math.round(r.at - run.seedAt))).toEqual(seals.map((r) => r.t))
    expect(run.seals.map((r) => r.steps)).toEqual(seals.map((r) => r.steps))
  })
})
describe('how late a run was', () => {
  const says = (rows: Row[]) => { const b = behind(0, rows); return verdict(b.late, b.early) }
  it('an ordinary one, short or long, also with a slow connection', () => {
    for (const s of [6, 65, 600, 7200]) expect(says(run(s))).toEqual({ ok: true, slept: false })
    expect(says(run(300, () => 9000))).toEqual({ ok: true, slept: false })
  })
  it('a connection that was gone for half a minute is forgiven, but counted', () => expect(says(run(300, (n) => (n === 5 ? 40_000 : 90)))).toEqual({ ok: true, slept: true }))
  it('one that was gone for two minutes is not', () => expect(says(run(300, (n) => (n === 5 ? 120_000 : 90)))).toMatchObject({ ok: false, kind: 'clock' }))
  it('worked out for twelve minutes and handed in at once', () => {
    // The search that found 7,355 points in dash: 727 seconds for 72 seconds of play.
    const rows = run(72).map((r) => ({ ...r, at: 727_000 }))
    expect(says(rows)).toMatchObject({ ok: false, kind: 'clock' })
    // Or handed in one after the other, but later and later.
    expect(says(run(72, (n) => n * 160_000))).toMatchObject({ ok: false, kind: 'clock' })
  })
  it('a phone call of ten minutes: the game stands still, and that takes nothing away', () => {
    for (const clock of [0, 600_000]) {
      const rows: Row[] = [
        { n: 1, t: 20_000, steps: 1200, why: 'time', at: 20_100, luck: 1 }, { n: 2, t: 31_000, steps: 1860, why: 'pause', at: 31_100, luck: null },
        // Its clock went on or stood still, phones do both.
        { n: 3, t: 31_000 + clock, steps: 1860, why: 'resume', at: 631_100, luck: 1 }, { n: 4, t: 51_000 + clock, steps: 3060, why: 'end', at: 651_100, luck: null },
      ]
      expect(says(rows)).toEqual({ ok: true, slept: false })
    }
  })
  it('but nobody stops the clock without stopping the game', () => {
    const rows: Row[] = [{ n: 1, t: 10_000, steps: 600, why: 'pause', at: 10_100, luck: null }, { n: 2, t: 10_100, steps: 700, why: 'resume', at: 300_000, luck: 1 }, { n: 3, t: 20_000, steps: 1200, why: 'end', at: 310_000, luck: null }]
    expect(says(rows)).toMatchObject({ ok: false, kind: 'clock' })
  })
  it('one seal for a whole minute says as little as a late one', () => {
    expect(says([{ n: 1, t: 60_000, steps: 3600, why: 'end', at: 60_100, luck: null }])).toMatchObject({ ok: true, slept: true })
    expect(says([{ n: 1, t: 120_000, steps: 7200, why: 'end', at: 120_100, luck: null }])).toMatchObject({ ok: false, kind: 'clock' })
  })
  it('a clock that goes faster than ours', () => expect(says(run(100).map((r) => ({ ...r, at: r.at / 2 })))).toMatchObject({ ok: false, kind: 'clock' }))
})
describe('how long somebody played on without a number', () => {
  const luck = (rows: Row[], way: number, skip = 0) => rows.filter((r) => r.luck !== null && r.n !== skip).map((r) => ({ n: r.n, v: r.luck!, at: r.t + way }))
  const rows = run(100)
  it('is the time between a seal and its number', () => {
    expect(without(rows, { luck: luck(rows, 300), end: 100_000, seedAt: 0 })).toBe(300)
    expect(without(rows, { luck: luck(rows, 300).map((l) => (l.n === 2 ? { ...l, at: 71_000 } : l)), end: 100_000, seedAt: 0 })).toBe(31_000)
  })
  it('goes on to the end when it never came into the game', () => expect(without(rows, { luck: luck(rows, 300, 2), end: 100_000, seedAt: 0 })).toBe(60_000))
  it('does not count while the game is stopped, and adds up after every stop', () => {
    const stops: Row[] = Array.from({ length: 10 }, (_, i) => [
      { n: i * 2 + 1, t: i * 40_000 + 10_000, steps: (i + 1) * 600, why: 'pause' as const, at: 0, luck: null },
      { n: i * 2 + 2, t: i * 40_000 + 40_000, steps: (i + 1) * 600, why: 'resume' as const, at: 0, luck: 5 },
    ]).flat()
    // Whoever stops all the time could always see a few seconds ahead with all the time in the world.
    expect(without(stops, { luck: luck(stops, 3000), end: 410_000, seedAt: 0 })).toBe(30_000)
  })
})

// ---- With the server ------------------------------------------------------------------------

const k = await fairKit('proofs')
const { awayIn, BEAT, proved, stillHere, takeSeal, tidyProofs } = await import('../src/lib/server/fair/proofs')
beforeAll(() => { k.on() })
const ten = contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 3 })
const paying = (contests: Contest[], more: Partial<Economy> = {}): Partial<Economy> => ({ ...more, treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more.treasury }) })
const game = async () => { const who = wallet(), g = await k.game(paying([ten]), { buyers: [who] }); return { g, who, p: await k.open(g.id, who) } }
/** The visit as our side has it when all tapes are here. */
const told = async (kept: Map<number, Uint8Array>, nth: number) => { const raw = new Uint8Array(Buffer.concat(await Promise.all([...kept.values()].map((b) => unpack(b))))); return { raw, run: tell(raw).runs[nth - 1]! } }

describe('a run and its seals', () => {
  test('played in real time', async () => {
    const { p } = await game(), a = await p.run({ score: 50, seconds: 65 }), b = await p.run({ score: 60, seconds: 9 }), c = await p.run({ score: 70, seconds: 50 })
    for (const [i, r] of [a, b, c].entries()) {
      expect(proved(r.runId)).toEqual({ ok: true, slept: false })
      const t = await told(p.kept, i + 1)
      expect(proved(r.runId, t)).toEqual({ ok: true, slept: false })
      // Or only the piece of this run.
      expect(proved(r.runId, { run: t.run, raw: t.raw.slice(...t.run.bytes) })).toEqual({ ok: true, slept: false })
    }
    expect((await told(p.kept, 1)).run.luck).toHaveLength(3)
  })
  test('without a connection for a moment, for half a minute, for two minutes', async () => {
    const { p } = await game()
    const at = async (ms: number) => { const r = await p.run({ score: 50, seconds: 90 }, { mail: (n) => (n === 2 ? ms : 100) }); return [proved(r.runId), proved(r.runId, await told(p.kept, p.kept.size))] }
    expect(await at(10_000)).toEqual([{ ok: true, slept: false }, { ok: true, slept: false }])
    expect(await at(40_000)).toEqual([{ ok: true, slept: true }, { ok: true, slept: true }])
    expect(await at(130_000)).toEqual([expect.objectContaining({ ok: false, kind: 'clock' }), expect.objectContaining({ ok: false, kind: 'clock' })])
  })
  test('nothing was handed in, or not the end', async () => {
    const { p } = await game()
    expect(proved((await p.run({ score: 50 }, { mail: () => null })).runId)).toMatchObject({ ok: false, kind: 'none' })
    expect(proved((await p.run({ score: 50, seconds: 45 }, { mail: (n) => (n < 3 ? 0 : null) })).runId)).toMatchObject({ ok: false, kind: 'none' })
    expect(proved((await p.run({ score: 50 }, { seed: 12345 })).runId)).toMatchObject({ ok: false, kind: 'none' })
  })
  test('another tape than the one that was played', async () => {
    const { p } = await game(), r = await p.run({ score: 50, seconds: 65 }), t = await told(p.kept, 1), whole = t.raw
    for (const at of [40, whole.length >> 1, whole.length - 1]) {
      const raw = whole.slice(); raw[at]! ^= 1
      expect(proved(r.runId, { raw, run: t.run }), `byte ${at}`).toMatchObject({ ok: false, kind: 'lie' })
    }
    // The numbers are sealed with the piece they stand in, and each has to be the one we gave.
    expect(proved(r.runId, { raw: whole, run: { ...t.run, luck: t.run.luck.map((l) => ({ ...l, v: 1 })) } })).toMatchObject({ kind: 'lie' })
    expect(proved(r.runId, { raw: whole, run: { ...t.run, luck: t.run.luck.slice().reverse() } })).toMatchObject({ kind: 'lie' })
    // 45 seconds without a number that was there: as if the connection had been gone for 30.
    expect(proved(r.runId, { raw: whole, run: { ...t.run, luck: [] } })).toEqual({ ok: true, slept: true })
    expect(proved(r.runId, { raw: whole, run: { ...t.run, seed: 5 } })).toMatchObject({ kind: 'lie' })
    const other = await p.run({ score: 900, seconds: 65 })
    expect(proved(r.runId, await told(new Map([[1, p.kept.get(1)!], [2, p.kept.get(2)!]]), 2))).toMatchObject({ kind: 'lie' })
    expect(proved(other.runId, await told(p.kept, 2))).toMatchObject({ ok: true })
  })
  describe('the last seal goes its own way', () => {
    const three = async () => { const who = [wallet(), wallet(), wallet(), wallet()], g = await k.game(paying([ten]), { buyers: who }); k.rounds.openRounds(g.id); return { g, who, pages: await Promise.all(who.map((w) => k.open(g.id, w))) } }
    const over = (id: string) => { const r = k.get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND status = 'running' ORDER BY ends_at LIMIT 1`, id)!; k.pass(Math.max(0, r.ends_at + 11 * SECOND - Date.now())) }
    const outcome = (id: string) => k.rewards(id).map((r) => [r.wallet, r.status])
    test.each([['before the check looks', 0], ['after it has looked for forty seconds', 8]])('and comes after the end and the tape, %s: the run keeps its place', async (_, looks) => {
      const { g, who, pages } = await three(), best = await pages[0]!.run({ score: 900, seconds: 50 }, { tail: true })
      // The page has the answer to the end, and it sends the tape that was asked for at once.
      expect(best.tape).not.toBeNull(); expect(await pages[0]!.send()).toBe(1)
      for (let i = 0; i < looks; i++) { k.pass(5 * SECOND); await k.work(g.id) }
      best.tail()
      for (const [i, p] of pages.slice(1).entries()) { await p.run({ score: 300 - i }); await p.send() }
      over(g.id); await k.work(g.id)
      expect(outcome(g.id)).toEqual(who.slice(0, 3).map((w) => [w, 'paid']))
      expect(k.get('SELECT again, out FROM fair_runs WHERE run_id = ?', best.runId)).toEqual({ again: 'same', out: null })
    })
    test('but when it never comes the run has no place, everybody behind it is paid within two minutes, and the player reads why', async () => {
      const { g, who, pages } = await three()
      for (const [i, p] of pages.slice(1).entries()) { await p.run({ score: 300 - i }); await p.send() }
      k.pass(9 * MINUTE - 100 * SECOND)
      const best = await pages[0]!.run({ score: 900 }, { tail: true }); await pages[0]!.send()
      over(g.id)
      expect(await k.goes(g.id, 5, () => outcome(g.id).length === 3)).toBeLessThanOrEqual(120)
      expect(outcome(g.id)).toEqual(who.slice(1).map((w) => [w, 'paid']))
      expect(k.get('SELECT out, why FROM fair_runs WHERE run_id = ?', best.runId)).toEqual({ out: 'none', why: 'Its end was never handed in while it was played.' })
      expect(k.view.fairView().doubts.filter((d) => d.game.id === g.id)).toMatchObject([{ wallet: who[0], reasons: ['Its end was never handed in while it was played.'] }])
      expect(k.doubts.doubtsOf(k.row(g.id), who[0]!)[0]!.line).toMatch(/^The connection was gone for too long during this run/)
    })
  })
  describe('our own server was gone, as it is for a moment with every new version of the site', () => {
    // Nobody knows them: they hold nothing and have shown nothing yet. So nothing is forgiven them. gone: seconds after the start of their run.
    const newcomer = async (gone: [from: number, to: number] | null, more: Parameters<Awaited<ReturnType<typeof k.open>>['run']>[1], seconds: number) => {
      k.pass(10 * MINUTE); const g = await k.game(paying([ten]), { buyers: [] }); k.rounds.openRounds(g.id)
      const p = await k.open(g.id, wallet()), t = Date.now()
      for (let at = 0; at < 200; at += BEAT / SECOND) if (!gone || at <= gone[0] || at >= gone[1]) stillHere(t + at * SECOND)
      const r = await p.run({ score: 50, seconds }, more)
      await p.send(); await k.work(g.id)
      return k.get<{ again: string; out: string | null; why: string | null; slept: number }>('SELECT again, out, why, slept FROM fair_runs WHERE run_id = ?', r.runId)
    }
    const FINE = { again: 'same', out: null, why: null, slept: 0 }, OUT = expect.objectContaining({ again: 'other', out: 'clock' })
    test.each([['while they played', [35, 80], FINE], ['but not in this run', [150, 190], OUT], ['but it was there all the time', null, OUT]] as const)('%s', async (_, gone, is) => {
      expect(await newcomer(gone && [...gone], { mail: (n) => (n === 2 ? 40_000 : 100) }, 90)).toEqual(is)
    })
    test.each([['when their run was over, so its end came late', [15, 60], FINE], ['but nobody waits for an end that could be sent', null, OUT]] as const)('%s', async (_, gone, is) => {
      expect(await newcomer(gone && [...gone], { mail: () => 40_000, lasts: 60 }, 20)).toEqual(is)
    })
    test('is written down once, counts only for the time that it took, and for five minutes at most', () => {
      const t = Date.now() + 60 * MINUTE
      for (const at of [0, 5, 10, 15, 45, 50, 55]) stillHere(t + at * SECOND)
      expect(awayIn(t, t + MINUTE)).toBe(30 * SECOND)
      expect(awayIn(t + 30 * SECOND, t + MINUTE)).toBe(15 * SECOND)
      expect(awayIn(t + 46 * SECOND, t + MINUTE)).toBe(0)
      stillHere(t + 60 * MINUTE)
      expect(awayIn(t, t + 60 * MINUTE)).toBe(5 * MINUTE)
    })
  })
  test('a tape that comes days later is still compared with what was handed in while it was played', async () => {
    const who = wallet(), month = contest({ id: 'month', name: 'Month', every: 'week', step: 4, share: 5, winners: 3 }), g = await k.game(paying([month]), { buyers: [who] })
    k.rounds.openRounds(g.id)
    const p = await k.open(g.id, who), good = await p.run({ score: 50, seconds: 65 }), t = await told(p.kept, 1), other = t.raw.slice(); other[other.length - 9]! ^= 1
    const now = [proved(good.runId), proved(good.runId, t), proved(good.runId, { ...t, raw: other })]
    expect(now.map((x) => x!.ok)).toEqual([true, true, false])
    // Nobody wanted its tape so far.
    k.run('UPDATE fair_runs SET asked = 0 WHERE run_id = ?', good.runId)
    k.pass(3 * 24 * 60 * MINUTE); expect(tidyProofs()).toBeGreaterThan(0)
    expect(k.all('SELECT 1 FROM fair_seals s JOIN fair_seeds f ON f.id = s.seed_id WHERE f.run_id = ?', good.runId)).toEqual([])
    expect(proved(good.runId)).toEqual(now[0]); expect(proved(good.runId, t)).toEqual(now[1])
    expect(proved(good.runId, { ...t, raw: other })).toMatchObject({ ok: false, kind: 'lie' })
    // His own search with another number for the luck, and the time he would have liked to have.
    expect(proved(good.runId, { ...t, run: { ...t.run, luck: t.run.luck.map((l) => ({ ...l, v: 1 })) } })).toMatchObject({ ok: false, kind: 'lie' })
  })
  test('what is known about it stays when the seals are gone', async () => {
    const { p } = await game(), good = await p.run({ score: 50, seconds: 65 }), none = await p.run({ score: 50 }, { mail: () => null })
    const was = [proved(good.runId), proved(none.runId)]
    k.run('UPDATE fair_runs SET asked = 0')
    k.pass(3 * 24 * 60 * MINUTE)
    expect(tidyProofs()).toBeGreaterThanOrEqual(2)
    expect(k.all('SELECT * FROM fair_seals')).toEqual([])
    expect([proved(good.runId), proved(none.runId)]).toEqual(was)
    k.pass(50 * 24 * 60 * MINUTE)
    tidyProofs()
    expect(k.all('SELECT * FROM fair_seeds')).toEqual([])
  })
  test('a run from before there were seals is judged as it was', async () => {
    const { p, who, g } = await game()
    k.run(`UPDATE kv SET value = ? WHERE key = 'fair.proofs'`, String(Date.now() + 1000))
    expect(proved((await p.run({ score: 50 }, { seed: 77 })).runId)).toBeNull()
    k.pass(2 * 60 * MINUTE)
    expect(proved((await p.run({ score: 50 }, { seed: 78 })).runId), 'but not for ever').toMatchObject({ kind: 'none' })
    expect(proved((await (await k.open(g.id, who)).run({ score: 50 })).runId)).toMatchObject({ ok: true })
  })
})

describe('the door for seals', () => {
  const sum = (c: string) => c.repeat(64), seal = (n: number, more: Partial<Seal> = {}): Seal => ({ n, t: n * 20_000, steps: n * 1200, sum: sum('a'), why: 'time', ...more })
  test('one after the other, each once, and the same answer for whoever asks again', async () => {
    const { g, p } = await game(), seed = p.play(), take = (s: Seal, id = p.sessionId) => takeSeal(g.id, id, seed, s)
    k.pass(20 * SECOND)
    const first = take(seal(1))
    expect(first.luck).toEqual(expect.any(Number))
    expect(take(seal(1))).toEqual(first)
    expect(() => take(seal(1, { sum: sum('b') }))).toThrow('Another part')
    expect(() => take(seal(3))).toThrow('missing')
    // A second number right after the first would be a choice between two.
    expect(take(seal(2, { t: 21_000 })).luck).toBeNull()
    k.pass(PROOF.luck)
    expect(take(seal(3, { why: 'pause' })).luck, 'not when it stops, or there would be all the time to think').toBeNull()
    expect(take(seal(4, { why: 'resume' })).luck).toEqual(expect.any(Number))
    k.pass(PROOF.luck)
    expect(take(seal(5, { why: 'end' })).luck).toBeNull()
    expect(() => take(seal(6))).toThrow('missing')
    expect(() => take(seal(1), 'other')).toThrow('do not know')
    expect(() => takeSeal('other', p.sessionId, seed, seal(1))).toThrow('do not know')
  })
})
