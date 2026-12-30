import { beforeAll, describe, expect, test } from 'vitest'
import planerace from '../games/templates/planerace/manifest.json'
import { Score } from '../games/engine/rules'
import { widestScore } from '../src/lib/bridge'
import { stage } from './planerace-kit'

// What a race is worth, with the real course, planes and rules and no picture. The numbers are those that creators and players are told:
// whoever changes points.js changes what coins are paid for, so the table stands here a second time.

type Press = (e: any, race: any) => number[]
let s: any, course: any
beforeAll(async () => { s = await stage(); course = s.sky() }, 60_000)

/** Clumsy and beginner: keys, everything seen late. normal and perfect: the share of what the plane can do. */
const drivers: Record<string, (seed: number) => Press> = {
  clumsy: (n) => s.novice(new s.Rng(7 + n), { late: 18, sloppy: 1.5 }), beginner: (n) => s.novice(new s.Rng(7 + n)),
  normal: (n) => skilled(0.9, n), perfect: (n) => skilled(1, n), gas: () => () => [1, 0, 0, 0], nothing: () => () => [0, 0, 0, 0], circles: () => () => [1, 0, 1, 0],
}
/** Flown by the brain of the computers, which holds the plane itself and not the keys. */
function skilled(k: number, n: number): Press { let who: any; return (e, race) => { who ??= s.character(new s.Rng(5 + n), 0, k, course.length, race.laps + 1); if (race.t >= 0) s.drive(e.craft, race.plan, who, race.cars.map((q: any) => q.craft)); return [1, 0, 0.1, 0] } }

interface Drive { laps?: number; level?: number; rivals?: number; seed?: number; tier?: number; seconds?: number; together?: boolean; press?: Press; dials?: object }
/** One race the way main.js pays it. log: seconds since green and points at the end of every sector. */
function drive(name: string, { laps = 1, level = 1, rivals = 7, seed = 1, tier = 1, seconds = 400 * laps, together = false, press = drivers[name]!(seed), dials = {} }: Drive = {}) {
  const f = s.field(course, { n: rivals + 1, me: true, level: ['easy', 'normal', 'hard'][level], laps, seed, dials, ctx: s.world(seed, { together }) }), book = new Score(planerace.scoring as never)
  const points = s.createPoints({ ...f.ctx, run: { add: (n: number) => book.add(n, tier, null) } }, f.race, { level, others: rivals }), log: [number, number][] = [], events: unknown[] = []
  f.race.on('sector', (e: any, n: number, t: number, clean: boolean, flown: boolean) => { events.push([n, t, clean, flown]); points.sector(n, t, clean, flown); log.push([f.race.t, book.total]) })
  const laps_: [number, boolean][] = []; f.race.on('lap', (e: any, n: number, _t: number, best: boolean) => { if (e.me) laps_.push([n, best]) })
  f.race.on('home', (e: any) => { if (e.me) { points.finish(); points.place(e.place) } })
  while (!f.race.own.time && !f.race.over && f.race.t < seconds) f.step((e: any, r: any) => { if (e) r.command(...press(e, r)) })
  const own = f.race.own; return { score: book.total, uncut: points.total, time: own.time as number, place: own.place as number, told: laps_, best: own.laps as number[], log, events, race: f.race, book, points }
}
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
/** Mean of three races, and points a minute from Play to the end card. */
const usual = (name: string, o: Drive = {}) => { const all = [1, 2, 3].map((seed) => drive(name, { ...o, seed })); return { score: mean(all.map((x) => x.score)), minute: mean(all.map((x) => (x.score / (x.time + 8)) * 60)), all } }

describe('what a driver earns', () => {
  test.each([['clumsy', 1, 3150], ['beginner', 1, 3600], ['normal', 1, 2760], ['perfect', 1, 3700], ['clumsy', 3, 10_300], ['normal', 3, 8450]] as const)('%s, %i laps: about %i points', (name, laps, points) => {
    const u = usual(name, { laps }); expect(u.all.every((x) => x.time > 0)).toBe(true); expect(Math.abs(u.score / points - 1)).toBeLessThan(0.1)
  }, 60_000)
  // Creators pay for "a lap is finished". It paid one lap of two, and nothing in a race of one lap.
  test.each([1, 2, 3])('%i laps: every lap is told once, the last one too, and the best is named as the best', (laps) => {
    const r = drive('normal', { laps }); expect(r.time).toBeGreaterThan(0); expect(r.told.map(([n]) => n)).toEqual(Array.from({ length: laps }, (_, i) => i + 1))
    r.told.forEach(([, best], i) => expect(best).toBe(r.best.slice(0, i).every((t) => t > r.best[i]!)))
  }, 60_000)
  test('whoever drives better earns more, and the last one at the finish earns too', () => {
    const [a, b, c] = ['normal', 'clumsy', 'perfect'].map((n) => usual(n).score) as [number, number, number]; expect(a).toBeLessThan(b); expect(b).toBeLessThan(c)
    const last = drive('normal', { level: 2 }); expect(last.place).toBeGreaterThan(4); expect(last.score).toBeGreaterThan(1500)
  }, 60_000)
  test.each(['nothing', 'gas'])('%s for three minutes: the help alone earns nothing worth having', (name) => { const x = drive(name, { seconds: 180 }); expect(x.score).toBeLessThan(x.time ? 700 : 1) }, 60_000)
  test('the wheel held to one side for three minutes: it is put back on the road again and again, and what little way that makes is hardly paid', () => { const x = drive('circles', { seconds: 180 }); expect(x.score).toBeLessThan(0.1 * 3150) }, 60_000)
  test('to and fro over the same gates, and the lap backwards: nothing twice', () => {
    // Forward for a while, then back on the brake over the gates that were passed, and forward again.
    const good = drivers.beginner!(1), there = drive('', { seconds: 45, press: good }), again = drive('', { seconds: 200, press: (e, r) => (r.t < 45 ? good(e, r) : Math.floor((r.t - 45) / 12) % 2 ? [1, 0, 0, 0] : [0, 1, 0, 0]) })
    expect(there.score).toBeGreaterThan(500); expect(new Set(again.events.map((x) => (x as number[])[0])).size).toBe(again.events.length)
  }, 60_000)
})

test('the most that a lap can pay is what the manifest tells the server for matches', () => {
  const { home, out } = planerace.match.least.points, f = s.field(course, { n: 8, me: true, level: 'normal', laps: 1, seed: 1, ctx: s.world(1) }); let sum = 0
  const p = s.createPoints({ run: { add: (n: number) => { sum += n; return n } } }, f.race, { level: 2, others: 7 }); for (let i = 0; i < 9; i++) p.sector(i, 0.001, true)
  expect(sum).toBeLessThanOrEqual(out); expect(sum).toBeGreaterThan(out * 0.99); p.finish(); p.place(1); expect(sum).toBeLessThanOrEqual(home); expect(sum).toBeGreaterThan(home * 0.99)
})

describe('no way that pays better than racing', () => {
  test.each(['clumsy', 'normal', 'perfect'])('%s who quits after any sector and starts again earns less a minute', (name) => {
    const u = usual(name), best = mean(u.all.map((x) => Math.max(...x.log.map(([t, p]) => (p / (t + 5.4)) * 60)))); expect(best).toBeLessThan(u.minute * 0.95)
  }, 60_000)
  test.each(['clumsy', 'normal', 'perfect'])('%s: easy, and fewer cars, never pay more a minute than normal with seven', (name) => {
    const full = usual(name).minute; for (const o of [{ level: 0 }, { level: 0, rivals: 0 }, { level: 0, rivals: 3 }, { rivals: 0 }, { rivals: 1 }, { rivals: 3 }] as Drive[]) expect(usual(name, o).minute).toBeLessThan(full)
  }, 120_000)
  test('one lap again and again is worth no more a minute than three, within a tenth', () => { expect(usual('normal').minute).toBeLessThan(usual('normal', { laps: 3 }).minute * 1.1) }, 60_000)
  test('alone, others 0: a place is worth nothing', () => { const a = drive('normal', { rivals: 0 }); expect(a.place).toBe(1); expect(a.score).toBeLessThan(0.8 * 54.3 * 57 + 201) }, 60_000)
  test('the same drive pays the same with others: the table asks for nothing else', () => {
    const a = drive('normal', { seed: 4 }), other = s.createPoints({ run: { add: (n: number) => n } }, a.race, { level: 1, others: 7 }); for (const [n, t, c, f] of a.events as [number, number, boolean, boolean][]) other.sector(n, t, c, f); other.finish(); other.place(a.place); expect(other.total).toBe(a.uncut)
  }, 60_000)
  test('said twice, in another order, in no time or after the finish: nothing comes on top', () => {
    const { race } = drive('nothing', { seconds: 1 }), p = s.createPoints({ run: { add: (n: number) => n } }, race, { level: 1, others: 7 })
    expect(p.place(1)).toBe(0); expect(p.sector(1, 5, true)).toBe(0); expect(p.sector(0, 0, true)).toBe(0); expect(p.sector(0, NaN, true)).toBe(0); const one = p.sector(0, 0.001, true); expect(one).toBeLessThanOrEqual(Math.round(6.8 * 57)); expect(p.sector(0, 14, true)).toBe(0)
    expect(p.finish()).toBe(200); expect(p.finish()).toBe(0); expect(p.place(1)).toBe(800); expect(p.place(1)).toBe(0); expect(p.sector(1, 11, true)).toBe(0)
  })
})

test('limits: a perfect driver with the highest usual tier stays below both, and below the one of matches', () => {
  const { maxPerSecond, maxPerRun, together } = planerace.scoring as { maxPerSecond: number; maxPerRun: number; together?: number }
  expect(together).toBe(85)
  for (const laps of [1, 6]) {
    const x = drive('perfect', { laps, tier: 1.5, rivals: 7 }), way = 54.25 * laps + 4, most = 1.5 * laps * (54.3 * 57 + 200 + 1000)
    expect(x.time).toBeGreaterThan(way * 0.98); expect(most).toBeLessThan(maxPerRun); expect(most / way).toBeLessThan(maxPerSecond); expect(most / 1.5 / way).toBeLessThan(together!)
    expect(x.book.close(x.time + 8, []).score).toBe(x.score); expect(x.score).toBeLessThanOrEqual(widestScore(planerace.scoring as never, [], x.time))
    // On the way too: in no moment is there more than a match believes.
    const plain = drive('perfect', { laps }); for (const [t, p] of plain.log) expect(p / t).toBeLessThan(together!)
  }
}, 120_000)

test('nothing that is bought or worn makes a car faster', () => {
  // The dial is still there for later. main.js gives every car the same table, and no item of this game may touch it.
  const slow = drive('normal'), same = drive('normal', { dials: { speed: 1 } }); expect(same.time).toBe(slow.time); expect(same.score).toBe(slow.score)
}, 60_000)
