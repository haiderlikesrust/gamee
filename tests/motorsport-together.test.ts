import { describe, expect, test } from 'vitest'
import { table, type Chair, type Source } from './room-kit'

// A race of several people over the real rooms program, each with his own window and his own bad line. Only rules and driving,
// without the picture: this small game does what games/templates/motorsport/main.js does.

const RACE: Source = {
  manifest: {
    engine: 1, template: 'motorsport', look: 'soft', title: 'Coast', tagline: 'A race for tests.', controls: [{ keys: 'W A S D', action: 'Drive' }], scoring: { label: 'Points', maxPerSecond: 100, maxPerRun: 20_000 },
    theme: { primary: '#ffcf4a', secondary: '#17191f', accent: '#ffcf4a', sky: '#8b97a6', ground: '#5a574c', fog: '#17191f', time: 'dusk', weather: 'clear' },
    params: { laps: 1 }, dials: [{ key: 'laps', label: 'Laps', min: 1, max: 5, step: 1 }], moments: [{ key: 'race-won', label: 'a race is won' }], rooms: [{ way: 'versus', as: 'race', most: 8, line: 'Up to {n} racers on one coast.', bots: true }],
  },
  main: `import { defineGame } from '@ploot/engine'
import manifest from './manifest.json'
import { roadCourse } from '../games/engine-real/race/course.ts'
import { makeCraft, Craft } from '../games/templates/motorsport/craft.js'
import '../games/templates/motorsport/car.js'
import { tune } from '../games/templates/motorsport/tune.js'
import { createRace, gridOrder } from '../games/templates/motorsport/race.js'
import { character, drive } from '../games/templates/motorsport/drivers.js'
import { createNet } from '../games/templates/motorsport/net.js'
let course, race, who, out = [0, 0, 0, 0]
export default defineGame({
  manifest,
  setup(ctx) { course = roadCourse(undefined, 0); ctx.input.bind('back', { keys: ['KeyR'] }) },
  startRun(ctx) {
    const seats = gridOrder(ctx, ctx.room.fill(8)); race = ctx.race = createRace(ctx, { course, laps: ctx.num('laps'), level: 0 }); ctx.lines = []; who = null
    for (const seat of seats) { const car = makeCraft(ctx, 'car', { course, tune: tune('car'), player: seat.me }); ctx.room.bind(car, seat, Craft.TRAVELS); ctx.vehicles.push(car); if (seat.me) ctx.player = car; race.add(car, seat) }
    createNet(ctx, race)
    for (const k of ['home', 'back', 'start', 'over', 'late']) race.on(k, (e, v) => ctx.lines.push([k, ctx.time.now, e?.seat?.n ?? e, v]))
    race.on('home', (e, time) => { if (e.me) ctx.time.after(0.6, () => ctx.run.end({ time })) })
  },
  update(dt, ctx) { if (ctx.input.pressed('back')) race.back(); race.step(dt) },
  bot(ctx) { if (!race?.own) return; who ??= { ...character({ next: () => 0.5, int: () => 0 }, 0, 0.8 + 0.04 * ctx.room.me.n, course.length), slips: [] }; drive(race.own.craft, race.plan, who, race.cars.map((e) => e.craft), out); race.command(out[0] || (race.t < 0 ? 1 : 0), race.t < 0 ? 0 : out[1], out[2], out[3]) },
})`,
}
interface Entry { seat: { n: number; bot: boolean }; place: number; way: number; time: number; me: boolean; craft: { position: { distanceTo(o: unknown): number }; mine: boolean; late?: number; speed: number; model: { object: { position: { distanceTo(o: unknown): number; clone(): never } } } } }
const race = (c: Chair) => (c.ctx as unknown as { race: { t: number; state: string; cars: Entry[]; own: Entry; order(): Entry[]; results: { time: number | null; me: boolean; place: number }[]; left: number | null } }).race
const lines = (c: Chair) => (c.ctx as unknown as { lines: [string, number, number, unknown][] }).lines
const part = (l: number[], q: number) => l.toSorted((a, b) => a - b)[Math.floor((l.length - 1) * q)]!

describe.each([{ ping: 100, loss: 0.02, n: 3 }])('$n people at $ping ms with $loss lost', ({ ping, loss, n }) => {
  test('the same grid, green at the same moment, the same cars and the same places', async () => {
    const t = await table(RACE, { seed: ping + n, wire: { ping, loss } }), all = await t.match(n)
    await t.run(1500)
    expect(new Set(all.map((c) => race(c).cars.map((e) => e.seat.n).join())).size).toBe(1)
    expect(all.map((c) => race(c).state)).toEqual(all.map(() => 'lights'))
    // far: what the eye sees. rest: what is left of it without the tenth of a second that net.js shows the others late on purpose.
    const far: number[] = [], ways: number[] = [], rest: number[] = []
    while (!all.some((c) => race(c).own.time) && race(all[0]!).t < 250 && !t.errors().length) {
      await t.run(1000); if (race(all[0]!).t < 4) continue
      const [a, b] = [race(all[0]!), race(all[1]!)]
      a.cars.forEach((e, i) => { const o = b.cars[i]!, d = e.craft.position.distanceTo(o.craft.position), lag = Math.abs((e.craft.late ?? 0) * e.craft.speed - (o.craft.late ?? 0) * o.craft.speed); far.push(d); rest.push(Math.abs(d - lag)); ways.push(Math.abs(e.way - b.cars[i]!.way)) })
    }
    console.log(`${n} people, ${ping} ms, ${loss * 100} % lost: a car on two screens, metres apart: half ${part(far, 0.5).toFixed(2)}, 95 % ${part(far, 0.95).toFixed(2)}, worst ${part(far, 1).toFixed(2)}; without the lag meant by net.js: half ${part(rest, 0.5).toFixed(2)}, 95 % ${part(rest, 0.95).toFixed(2)}, worst ${part(rest, 1).toFixed(2)}; way for the places: 95 % ${part(ways, 0.95).toFixed(2)}, worst ${part(ways, 1).toFixed(2)}; first home after ${race(all[0]!).t.toFixed(1)} s; up ${all.map((c) => (c.up.most / 1024).toFixed(1))} KB/s at most, down ${all.map((c) => (c.down.most / 1024).toFixed(1))}`)
    expect(part(far, 1)).toBeLessThan(9); expect(part(rest, 0.95)).toBeLessThan(1); expect(part(ways, 0.95)).toBeLessThan(1.5)
    await t.until(() => all.every((c) => c.overs.length > 0), 90_000); await t.run(1000)
    expect(t.errors()).toEqual([])
    const homes = all.map((c) => lines(c).filter((l) => l[0] === 'home').map((l) => `${l[2]} ${(l[3] as number).toFixed(3)}`).toSorted().join(', '))
    // Whoever came home while a screen was still on is there with the same time on it.
    for (const h of homes) { const own = h.split(', '), first = homes[0]!.split(', '); expect(own.filter((x) => first.includes(x)).length).toBeGreaterThanOrEqual(Math.min(own.length, first.length)) }
    expect(all.map((c) => race(c).own.time > 90)).toEqual(all.map(() => true))
    const says = all.map((c) => c.results[0]?.says); for (const s of says) expect(s).toEqual(says[0])
    console.log('homes', homes[0], '| places', JSON.stringify(says[0]), '| over', JSON.stringify(all.map((c) => c.overs)))
  }, 300_000)
})

test('the host leaves in the middle: his computers are driven on by the next one, and his own car too', async () => {
  const t = await table(RACE, { seed: 5, wire: { ping: 80, loss: 0 } }), all = await t.match(3), host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host)
  await t.run(40_000); const was = race(rest[0]!).cars.map((e) => e.way), left = race(host).own.seat.n; host.leave(); await t.run(20_000)
  race(rest[0]!).cars.forEach((e, i) => { expect(e.way - was[i]!, `seat ${e.seat.n}, left ${left}`).toBeGreaterThan(400) })
  const a = race(rest[0]!), b = race(rest[1]!); a.cars.forEach((e, i) => expect(Math.abs(e.way - b.cars[i]!.way)).toBeLessThan(25))
  expect(t.errors()).toEqual([])
}, 300_000)
