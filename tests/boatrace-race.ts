import type { Source } from './room-kit'

// The race of games/templates/boatrace without its picture: rules, driving and wire are the real ones, and everybody is driven by
// the same brain as the computers. For tests with many people over the real rooms program.

export const RACE = (net = true): Source => ({
  manifest: {
    engine: 1, template: 'boatrace', look: 'real', title: 'Coast', tagline: 'A race for tests.', controls: [{ keys: 'W A S D', action: 'Drive' }], scoring: { label: 'Points', maxPerSecond: 100, maxPerRun: 20_000 },
    theme: { primary: '#ffcf4a', secondary: '#17191f', accent: '#ffcf4a', sky: '#8b97a6', ground: '#5a574c', fog: '#17191f', time: 'dusk', weather: 'clear' },
    params: { laps: 1, spread: 0.01, level: 0 }, dials: [{ key: 'laps', label: 'Laps', min: 1, max: 5, step: 1 }, { key: 'spread', label: 'Spread', min: 0, max: 0.05, step: 0.001 }], moments: [{ key: 'race-won', label: 'a race is won' }], rooms: [{ way: 'versus', as: 'race', most: 8, line: 'Up to {n} racers on one coast.', bots: true }],
  },
  main: `import { defineGame } from '@ploot/engine'
import manifest from './manifest.json'
import { boatCourse } from '../games/engine-real/race/course.ts'
import { createSea } from '../games/templates/boatrace/sea.js'
import { makeCraft, Craft } from '../games/templates/boatrace/craft.js'
import '../games/templates/boatrace/boat.js'
import { tune } from '../games/templates/boatrace/tune.js'
import { createRace, gridOrder } from '../games/templates/boatrace/race.js'
import { character, drive } from '../games/templates/boatrace/drivers.js'
import { createNet } from '../games/templates/boatrace/net.js'
let course, sea, race, who, out = [0, 0, 0, 0]
export default defineGame({
  manifest,
  setup() { course = boatCourse(undefined, 0) },
  startRun(ctx) {
    sea = createSea(course, 0.4); sea.now = ctx.time.now
    const seats = gridOrder(ctx, ctx.room.fill(8)); race = ctx.race = createRace(ctx, { course, laps: ctx.num('laps'), level: 'easy' }); ctx.lines = []; who = null
    for (const seat of seats) { const car = makeCraft(ctx, 'boat', { course, sea, tune: tune('boat'), player: seat.me }); ctx.room.bind(car, seat, Craft.TRAVELS); ctx.vehicles.push(car); if (seat.me) ctx.player = car; race.add(car, seat) }
    ${net ? 'ctx.net = createNet(ctx, race)' : ''}
    for (const k of ['home', 'back', 'start', 'over', 'late', 'green', 'light', 'miss']) race.on(k, (e, v) => ctx.lines.push([k, ctx.time.now, e?.seat?.n ?? e, v]))
    race.on('knock', (e, s) => ctx.lines.push(['knock', ctx.time.now, e.seat.n, s]))
    const end = () => ctx.time.after(0.6, () => ctx.run.end({ time: race.own.time || undefined }))
    race.on('home', (e) => { if (e.me) end() }); race.on('over', () => { if (!race.own.time) end() })
  },
  update(dt, ctx) { sea.now = ctx.time.now; race.step(dt) },
  bot(ctx) { if (!race?.own) return; who ??= { ...character({ next: () => 0.5, int: () => 0 }, 0, 0.86 + ctx.num('spread') * ctx.room.me.n, course.length), slips: [] }; drive(race.own.craft, race.plan, who, race.cars.map((e) => e.craft), out); race.command(out[0] || (race.t < 0 ? 1 : 0), race.t < 0 ? 0 : out[1], out[2], out[3]) },
})`,
})

export interface P3 { x: number; y: number; z: number; clone(): P3; distanceTo(o: P3): number }
export interface Entry { seat: { n: number; bot: boolean }; place: number; way: number; time: number; me: boolean; laps: number[]; craft: { position: P3; velocity: P3; yaw: number; mine: boolean; late?: number; speed: number; ghost: number; gate: number; lap: number; skid: Float64Array; travel: Float64Array; rpm: number; spot: { s: number; side: number }; model: { object: { position: P3 & { copy(o: P3): void }; quaternion: { angleTo(o: unknown): number; clone(): never } } } } }
export interface Race { t: number; state: string; cars: Entry[]; own: Entry; order(): Entry[]; results: { time: number | null; me: boolean; place: number; seat: { n: number } }[]; left: number | null; lights: number; course: { length: number } }

/**
 * Looks at every picture of one screen. away: how far a car of somebody else is drawn from where its own speed would have
 * brought it since the picture before, in metres. shake: how much the speed that is seen changes from picture to picture, m/s.
 */
export function watcher() {
  const was = new Map<number, { p: P3; t: number; v: P3; q: unknown; ghost: number }>(), out = { away: [] as number[], shake: [] as number[], twist: [] as number[], resets: 0, worst: { away: 0, seat: -1, t: 0 }, big: [] as object[] }
  return { out, sees(ctx: unknown) {
    const { race, room } = ctx as { race?: Race; room: { playing: boolean; mine(s: unknown): boolean } }; if (!race || !room.playing) { was.clear(); return }
    const now = (ctx as { time: { now: number; real: number } }).time.real
    for (const e of race.cars) {
      const c = e.craft, o = c.model.object, w = was.get(e.seat.n), p = o.position.clone(), v = c.velocity.clone()
      if (room.mine(e.seat)) { was.delete(e.seat.n); continue }
      if (w && now > w.t && now - w.t < 0.05) {
        const dt = now - w.t, seen = { x: (p.x - w.p.x) / dt, y: (p.y - w.p.y) / dt, z: (p.z - w.p.z) / dt } as P3, away = Math.hypot(p.x - w.p.x - v.x * dt, p.y - w.p.y - v.y * dt, p.z - w.p.z - v.z * dt)
        // Put back to the buoys: far away and nearly standing. The word for it can come a picture after the place.
        if (away > 6 && (c.ghost > 0 || w.ghost > 0 || (away > 25 && c.speed < 3))) out.resets++
        else { if (away > 1) out.big.push({ away, seat: e.seat.n, t: race.t, from: w.p, to: p, s: c.spot.s, side: c.spot.side, speed: c.speed });
          out.away.push(away); if (away > out.worst.away) out.worst = { away, seat: e.seat.n, t: race.t }; if (w.v) out.shake.push(Math.hypot(seen.x - w.v.x, seen.z - w.v.z)); out.twist.push(o.quaternion.angleTo(w.q) / dt) }
        was.set(e.seat.n, { p, t: now, v: seen, q: o.quaternion.clone(), ghost: c.ghost })
      } else was.set(e.seat.n, { p, t: now, v: null as unknown as P3, q: o.quaternion.clone(), ghost: c.ghost })
    }
  } }
}
export const part = (l: readonly number[], q: number) => l.toSorted((a, b) => a - b)[Math.floor((l.length - 1) * q)] ?? NaN
